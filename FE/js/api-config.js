/**
 * ==============================================================================
 * SMARTLIGHT IOT SYSTEM - API BASE CONFIGURATION & RBAC ACCESS CONTROL
 * ==============================================================================
 * Tệp nền tảng dùng chung cho tất cả các trang Frontend SmartLight:
 * 1. Kết nối REST API tự động phát hiện cổng (HTTPS 7274 / HTTP 5203).
 * 2. Gắn kèm Token phiên đăng nhập (Authorization Bearer) & X-User-Id.
 * 3. Hệ thống Phân quyền theo vai trò (RBAC) cho 3 nhóm người dùng:
 *    - Quản trị viên (Admin - maVaiTro = 1)
 *    - Nhân viên vận hành (Operator - maVaiTro = 2)
 *    - Nhân viên kỹ thuật (Technician - maVaiTro = 3)
 * ==============================================================================
 */

const IS_LOCAL_HOST =
  ['localhost', '127.0.0.1', ''].includes(window.location.hostname) ||
  window.location.protocol === 'file:';

const ORIGIN_API_URL =
  window.location.origin && window.location.origin !== 'null'
    ? `${window.location.origin.replace(/\/+$/, '')}/api`
    : '';

const KNOWN_API_URLS = (function () {
  if (!IS_LOCAL_HOST && ORIGIN_API_URL) {
    return [ORIGIN_API_URL];
  }
  const urls = ['http://localhost:5203/api', 'https://localhost:7274/api'];
  if (ORIGIN_API_URL && (window.location.port === '5203' || window.location.port === '7274')) {
    return [ORIGIN_API_URL, ...urls.filter(u => u !== ORIGIN_API_URL)];
  }
  return urls;
})();

const DEFAULT_API_URL = (function () {
  const customUrl = localStorage.getItem('SMARTLIGHT_API_BASE_URL');
  if (customUrl && customUrl.trim() !== '') {
    return customUrl.trim().replace(/\/+$/, '');
  }
  if (!IS_LOCAL_HOST && ORIGIN_API_URL) {
    return ORIGIN_API_URL;
  }
  if (ORIGIN_API_URL && (window.location.port === '5203' || window.location.port === '7274')) {
    return ORIGIN_API_URL;
  }
  return 'http://localhost:5203/api';
})();

const API_CONFIG = {
  BASE_URL: DEFAULT_API_URL,
  TIMEOUT_MS: 15000,
  DEFAULT_HEADERS: {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  }
};

// ==============================================================================
// 1. ĐỊNH NGHĨA MA TRẬN PHÂN QUYỀN RBAC CHO 3 VAI TRÒ
// ==============================================================================
const RBAC_ROLES = {
  ADMIN: {
    key: 'admin',
    maVaiTro: 1,
    label: 'Quản trị viên',
    badgeColor: '#074476',
    allowedPages: ['*'],
    hiddenNavHrefs: [],
    canWriteDevices: true,
    canWriteAreas: true,
    canControlLights: true,
    canManageSchedules: true,
    canConfigAlerts: true,
    canUpdateAlertStatus: true,
    canViewReports: true,
    canManageUsers: true,
    canManageRoles: true,
    canViewSystemLogs: true,
    canViewPersonalLogs: true
  },
  OPERATOR: {
    key: 'operator',
    maVaiTro: 2,
    label: 'Nhân viên vận hành',
    badgeColor: '#0284c7',
    allowedPages: [
      'index.html',
      'map.html',
      'control.html',
      'schedules.html',
      'schedule-detail.html',
      'schedule.html',
      'alerts.html',
      'alert-detail.html',
      'areas.html',
      'area-detail.html',
      'cabinets.html',
      'cabinets-detail.html',
      'cabinet-detail.html',
      'device-detail.html',
      'routes.html',
      'route-detail.html',
      'lights.html',
      'light-detail.html',
      'reports.html',
      'activity-log.html',
      'login.html'
    ],
    hiddenNavHrefs: [
      'users.html',
      'roles.html'
    ],
    canWriteDevices: true,
    canWriteAreas: false,
    canControlLights: true,
    canManageSchedules: true,
    canConfigAlerts: true,
    canUpdateAlertStatus: true,
    canViewReports: true,
    canManageUsers: false,
    canManageRoles: false,
    canViewSystemLogs: false,
    canViewPersonalLogs: true
  },
  TECHNICIAN: {
    key: 'technician',
    maVaiTro: 3,
    label: 'Nhân viên kỹ thuật',
    badgeColor: '#d97706',
    allowedPages: [
      'index.html',
      'map.html',
      'alerts.html',
      'alert-detail.html',
      'cabinets.html',
      'cabinets-detail.html',
      'cabinet-detail.html',
      'device-detail.html',
      'routes.html',
      'route-detail.html',
      'lights.html',
      'light-detail.html',
      'login.html'
    ],
    hiddenNavHrefs: [
      'control.html',
      'schedules.html',
      'schedule-detail.html',
      'schedule.html',
      'areas.html',
      'area-detail.html',
      'users.html',
      'roles.html',
      'reports.html',
      'activity-log.html',
      '#logs'
    ],
    canWriteDevices: false,
    canWriteAreas: false,
    canControlLights: false,
    canManageSchedules: false,
    canConfigAlerts: false,
    canUpdateAlertStatus: false,
    canViewReports: false,
    canManageUsers: false,
    canManageRoles: false,
    canViewSystemLogs: false,
    canViewPersonalLogs: false
  }
};

/**
 * Chuẩn hóa tên vai trò hiển thị trên giao diện theo danh mục SmartLight
 * @param {string|number} role
 * @returns {string} Tên vai trò tiếng Việt chuẩn
 */
function formatRoleName(role) {
  if (role === 2 || role === '2') return 'Nhân viên vận hành';
  if (role === 3 || role === '3') return 'Nhân viên kỹ thuật';
  if (role === 1 || role === '1') return 'Quản trị viên';
  if (!role || typeof role !== 'string') return 'Quản trị viên';
  const r = role.trim().toLowerCase();

  if (r.includes('vận hành') || r.includes('van hanh') || r.includes('vanhanh') || r === 'operator') {
    return 'Nhân viên vận hành';
  }
  if (r.includes('kỹ thuật') || r.includes('ky thuat') || r.includes('kythuat') || r.includes('tech') || r === 'technician') {
    return 'Nhân viên kỹ thuật';
  }
  if (r.includes('quản trị') || r.includes('quan tri') || r.includes('admin')) {
    return 'Quản trị viên';
  }
  return role;
}

/**
 * Lấy thông tin phiên đăng nhập và cấu hình quyền RBAC hiện tại
 */
function getCurrentRbacSession() {
  try {
    const raw = sessionStorage.getItem('smartlight_user_session');
    if (raw) {
      const session = JSON.parse(raw);
      if (session && typeof session === 'object') {
        const roleLabel = formatRoleName(session.maVaiTro || session.role || session.vaiTro);
        let policy = RBAC_ROLES.ADMIN;
        if (roleLabel === 'Nhân viên vận hành') policy = RBAC_ROLES.OPERATOR;
        else if (roleLabel === 'Nhân viên kỹ thuật') policy = RBAC_ROLES.TECHNICIAN;

        return {
          isAuthenticated: true,
          session,
          roleKey: policy.key,
          maVaiTro: policy.maVaiTro,
          roleLabel: policy.label,
          policy
        };
      }
    }
  } catch (err) {
    console.warn('[RBAC] Không thể đọc session:', err);
  }

  // Fallback mặc định khi mở trực tiếp file dev chưa qua trang login (khớp dbSmartLight.sql)
  return {
    isAuthenticated: false,
    session: {
      maNguoiDung: 'ND0001',
      username: 'admin_demo',
      tenDangNhap: 'admin_demo',
      fullName: 'QTV Demo',
      email: 'admin.demo@smartlight.example',
      role: 'Quản trị viên',
      maVaiTro: 1
    },
    roleKey: RBAC_ROLES.ADMIN.key,
    maVaiTro: RBAC_ROLES.ADMIN.maVaiTro,
    roleLabel: RBAC_ROLES.ADMIN.label,
    policy: RBAC_ROLES.ADMIN
  };
}

const PERMISSION_NAMES = {
  AREAS: 'Quản lý khu vực',
  CABINETS: 'Quản lý tủ chiếu sáng',
  ROUTES: 'Quản lý tuyến chiếu sáng',
  LIGHTS: 'Quản lý điểm đèn',
  USERS: 'Quản lý người dùng',
  ALERTS: 'Giám sát và cảnh báo',
  SCHEDULES: 'Lịch vận hành',
  REPORTS: 'Báo cáo thống kê',
  CONTROL: 'Điều khiển thiết bị'
};

function normalizePermissionKey(name) {
  return String(name || '').trim().toLowerCase();
}

function getDynamicPermissionMap(session) {
  if (!session || !Array.isArray(session.danhSachQuyen)) return null;
  const map = new Map();
  session.danhSachQuyen.forEach(item => {
    const key = normalizePermissionKey(item?.tenQuyenHan || item?.TenQuyenHan);
    if (!key) return;
    map.set(key, {
      view: item?.duocXem !== false,
      update: !!(item?.duocCapNhat ?? item?.DuocCapNhat)
    });
  });
  return map;
}

function checkDbPermission(permMap, permName, requireUpdate = false) {
  const entry = permMap.get(normalizePermissionKey(permName));
  if (!entry) return false;
  return requireUpdate ? !!entry.update : !!entry.view;
}

/**
 * Kiểm tra quyền thực hiện một hành động cụ thể trên Frontend (ưu tiên ma trận VaiTro_QuyenHan từ CSDL)
 * @param {string} permissionCode - Ví dụ: 'users.manage', 'lights.manage', 'schedules.manage', 'control.execute'
 * @returns {boolean}
 */
function hasPermission(permissionCode) {
  const { policy, session } = getCurrentRbacSession();
  if (policy.key === 'admin') return true;

  const permMap = getDynamicPermissionMap(session);
  if (permMap !== null) {
    switch (permissionCode) {
      case 'areas.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.AREAS, false);
      case 'areas.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.AREAS, true);
      case 'cabinets.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.CABINETS, false);
      case 'cabinets.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.CABINETS, true);
      case 'routes.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.ROUTES, false);
      case 'routes.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.ROUTES, true);
      case 'lights.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.LIGHTS, false);
      case 'lights.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.LIGHTS, true);
      case 'devices.write':
        return (
          checkDbPermission(permMap, PERMISSION_NAMES.CABINETS, true) ||
          checkDbPermission(permMap, PERMISSION_NAMES.ROUTES, true) ||
          checkDbPermission(permMap, PERMISSION_NAMES.LIGHTS, true)
        );
      case 'control.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.CONTROL, false);
      case 'control.execute':
        return checkDbPermission(permMap, PERMISSION_NAMES.CONTROL, true);
      case 'schedules.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.SCHEDULES, false);
      case 'schedules.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.SCHEDULES, true);
      case 'alerts.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.ALERTS, false);
      case 'alerts.config':
      case 'alerts.update':
        return checkDbPermission(permMap, PERMISSION_NAMES.ALERTS, true);
      case 'reports.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.REPORTS, false);
      case 'reports.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.REPORTS, true);
      case 'users.view':
      case 'roles.view':
        return checkDbPermission(permMap, PERMISSION_NAMES.USERS, false);
      case 'users.manage':
      case 'roles.manage':
        return checkDbPermission(permMap, PERMISSION_NAMES.USERS, true);
      case 'logs.system':
        return checkDbPermission(permMap, PERMISSION_NAMES.USERS, false);
      case 'logs.personal':
        return policy.key === 'operator' || checkDbPermission(permMap, PERMISSION_NAMES.USERS, false);
      default:
        return true;
    }
  }

  switch (permissionCode) {
    case 'areas.view':
      return policy.key === 'operator';
    case 'users.view':
    case 'users.manage':
    case 'roles.view':
    case 'roles.manage':
    case 'areas.manage':
    case 'logs.system':
      return false;
    case 'cabinets.view':
    case 'routes.view':
    case 'lights.view':
    case 'alerts.view':
      return true;
    case 'devices.write':
    case 'cabinets.manage':
    case 'routes.manage':
    case 'lights.manage':
      return policy.canWriteDevices;
    case 'control.view':
    case 'control.execute':
      return policy.canControlLights;
    case 'schedules.view':
    case 'schedules.manage':
      return policy.canManageSchedules;
    case 'alerts.config':
      return policy.canConfigAlerts;
    case 'alerts.update':
      return policy.canUpdateAlertStatus;
    case 'reports.view':
    case 'reports.manage':
      return policy.canViewReports;
    case 'logs.personal':
      return policy.canViewPersonalLogs;
    default:
      return true;
  }
}

/**
 * Kiểm tra quyền và hiển thị cảnh báo nếu không được phép thực hiện thao tác
 */
function checkActionPermission(permissionCode, actionLabel = 'thực hiện thao tác này') {
  if (hasPermission(permissionCode)) return true;
  const { roleLabel } = getCurrentRbacSession();
  alert(`Phân quyền hệ thống (RBAC):\nVai trò [${roleLabel}] không có quyền ${actionLabel}.`);
  return false;
}

// ==============================================================================
// 2. BẢO VỆ TRUY CẬP TRANG TRỰC TIẾP QUA URL & LỌC MENU / NÚT THAO TÁC
// ==============================================================================
function getCurrentPageFilename() {
  const path = window.location.pathname || '';
  const segments = path.split('/').filter(Boolean);
  const last = (segments[segments.length - 1] || 'index.html').toLowerCase();
  return last.endsWith('.html') ? last : `${last}.html`;
}

function canAccessPage(filename) {
  const page = String(filename || 'index.html').split('?')[0].trim().toLowerCase();
  if (!page || page === 'index.html' || page === 'login.html') return true;

  const { policy, session } = getCurrentRbacSession();
  if (policy.key === 'admin') return true;

  if (getDynamicPermissionMap(session) === null) {
    return policy.allowedPages.includes('*') || policy.allowedPages.some(p => p.toLowerCase() === page);
  }

  switch (page) {
    case 'areas.html':
    case 'area-detail.html':
      return hasPermission('areas.view');
    case 'cabinets.html':
    case 'cabinets-detail.html':
    case 'cabinet-detail.html':
      return hasPermission('cabinets.view');
    case 'routes.html':
    case 'route-detail.html':
      return hasPermission('routes.view');
    case 'lights.html':
    case 'light-detail.html':
      return hasPermission('lights.view');
    case 'device-detail.html':
      return hasPermission('cabinets.view') || hasPermission('routes.view') || hasPermission('lights.view');
    case 'control.html':
      return hasPermission('control.view');
    case 'schedules.html':
    case 'schedule-detail.html':
    case 'schedule.html':
      return hasPermission('schedules.view');
    case 'alerts.html':
    case 'alert-detail.html':
      return hasPermission('alerts.view');
    case 'map.html':
      return (
        hasPermission('alerts.view') ||
        hasPermission('cabinets.view') ||
        hasPermission('routes.view') ||
        hasPermission('lights.view')
      );
    case 'reports.html':
      return hasPermission('reports.view');
    case 'users.html':
    case 'roles.html':
      return hasPermission('users.view');
    case 'activity-log.html':
      return hasPermission('logs.system') || hasPermission('logs.personal');
    default:
      return true;
  }
}

/**
 * Ngăn chặn người dùng gõ trực tiếp URL của trang không thuộc quyền hạn
 */
function enforcePageUrlAccessGuard() {
  const currentPage = getCurrentPageFilename();
  if (currentPage === 'login.html') return true;

  if (!canAccessPage(currentPage)) {
    const { roleLabel } = getCurrentRbacSession();
    console.warn(`[RBAC Guard] Chặn vai trò ${roleLabel} truy cập trang ${currentPage}`);
    sessionStorage.setItem(
      'smartlight_rbac_notice',
      `Vai trò [${roleLabel}] không có quyền truy cập trang "${currentPage}". Hệ thống đã chuyển về trang Tổng quan.`
    );
    window.location.replace('index.html');
    return false;
  }
  return true;
}

function refreshRbacInstantStyle() {
  if (!document.head) return;
  let styleEl = document.getElementById('smartlight-rbac-instant-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'smartlight-rbac-instant-style';
    document.head.appendChild(styleEl);
  }

  const navRules = [
    { page: 'map.html', navs: ['map'], hrefs: ['map.html'] },
    { page: 'control.html', navs: ['control'], hrefs: ['control.html'] },
    { page: 'schedules.html', navs: ['schedule', 'schedules'], hrefs: ['schedules.html', 'schedule-detail.html', 'schedule.html'] },
    { page: 'alerts.html', navs: ['alerts'], hrefs: ['alerts.html', 'alert-detail.html'] },
    { page: 'areas.html', navs: ['areas'], hrefs: ['areas.html', 'area-detail.html'] },
    { page: 'cabinets.html', navs: ['cabinets'], hrefs: ['cabinets.html', 'cabinets-detail.html', 'cabinet-detail.html'] },
    { page: 'routes.html', navs: ['routes'], hrefs: ['routes.html', 'route-detail.html'] },
    { page: 'light-detail.html', navs: ['lights'], hrefs: ['light-detail.html', 'lights.html', '#lights'] },
    { page: 'reports.html', navs: ['reports'], hrefs: ['reports.html'] },
    { page: 'users.html', navs: ['users'], hrefs: ['users.html'] },
    { page: 'roles.html', navs: ['roles'], hrefs: ['roles.html'] },
    { page: 'activity-log.html', navs: ['logs'], hrefs: ['activity-log.html', '#logs'] }
  ];

  const disabledNavSelectors = [];
  navRules.forEach(rule => {
    if (!canAccessPage(rule.page)) {
      rule.navs.forEach(n => disabledNavSelectors.push(`.sidebar-nav a.nav-link[data-nav="${n}"]`));
      rule.hrefs.forEach(h => disabledNavSelectors.push(`.sidebar-nav a.nav-link[href*="${h}"]`));
    }
  });

  const dimNavCss = disabledNavSelectors.length
    ? `${disabledNavSelectors.join(',\n      ')} { opacity: 0.42 !important; filter: grayscale(0.7); cursor: not-allowed !important; color: #94a3b8 !important; background-color: transparent !important; }`
    : '';

  styleEl.textContent = `
    html { scrollbar-gutter: stable; }
    .rbac-nav-disabled { opacity: 0.42 !important; filter: grayscale(0.7); cursor: not-allowed !important; color: #94a3b8 !important; background-color: transparent !important; }
    .rbac-action-disabled { opacity: 0.42 !important; filter: grayscale(0.6); cursor: not-allowed !important; }
    ${dimNavCss}
  `;
}

// Chạy kiểm tra URL và gắn thuộc tính data-rbac-role ngay lập tức trước khi trang render
(function applyImmediateRbacRootState() {
  const { policy } = getCurrentRbacSession();
  document.documentElement.setAttribute('data-rbac-role', policy.key);
  refreshRbacInstantStyle();
})();

enforcePageUrlAccessGuard();

/**
 * Chuẩn hóa đồng bộ thanh Sidebar và Topbar dùng chung trên mọi trang để không bị nhảy layout
 */
function normalizeSharedNavbar() {
  const currentPage = getCurrentPageFilename();

  // 1. Đồng bộ các đường dẫn và nhãn trên Sidebar
  document.querySelectorAll('.sidebar-nav a.nav-link').forEach(link => {
    const href = (link.getAttribute('href') || '').trim();
    const navAttr = (link.getAttribute('data-nav') || '').trim();
    const labelEl = link.querySelector('.nav-label');

    // Chuyển mọi link #lights sang trang Điểm đèn đã phát triển (light-detail.html)
    if (navAttr === 'lights' || href === '#lights') {
      link.setAttribute('href', 'light-detail.html');
      if (currentPage === 'light-detail.html' || currentPage === 'lights.html') {
        link.classList.add('active');
      }
    }

    // Đồng bộ tên mục Bản đồ giám sát (tránh nhảy chữ "Bản đồ giám sát GIS" ở trang tủ)
    if (navAttr === 'map' && labelEl && labelEl.textContent.trim() !== 'Bản đồ giám sát') {
      labelEl.textContent = 'Bản đồ giám sát';
    }
  });

  // Ẩn khối .sidebar-footer hoặc cổng IoT rời rạc ở chân sidebar (nếu trang có trang không) để chiều cao menu cố định
  document.querySelectorAll('.sidebar > .sidebar-footer, .sidebar > .p-4.border-t').forEach(footer => {
    footer.style.display = 'none';
  });

  // 2. Đồng bộ thanh Header Topbar chuẩn index.html (nếu trang đang dùng topbar kiểu cũ thiếu dropdown)
  const topbar = document.querySelector('header.topbar, header[data-purpose="topbar"]');
  if (topbar && !topbar.querySelector('#userDropdown')) {
    topbar.className = 'topbar';
    topbar.innerHTML = `
      <div class="topbar-left">
        <button class="mobile-menu-btn" id="btnToggleMobileSidebar" aria-label="Mở menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
        <div class="search-box">
          <span class="search-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
          </span>
          <input type="text" class="search-input" id="topSearchInput" placeholder="Tìm nhanh tủ điện, điểm đèn, sự cố..." autocomplete="off">
        </div>
      </div>

      <div class="topbar-right">
        <div class="system-time-display">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          <span id="topbarLiveClock">Thứ Năm, 22/10/2026</span>
        </div>

        <div class="notification-wrapper">
          <button class="btn-icon-topbar" id="btnNotifications" aria-label="Thông báo hệ thống" title="Thông báo hệ thống">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
            </svg>
            <span class="notification-badge-dot"></span>
          </button>

          <div class="notification-dropdown" id="notificationDropdown">
            <div class="dropdown-header">
              <strong>Thông báo mới (3)</strong>
              <button class="btn-text-subtle" id="btnMarkAllRead">Đọc tất cả</button>
            </div>
            <ul class="dropdown-list">
              <li class="notification-item unread">
                <span class="noti-indicator danger"></span>
                <div>
                  <p class="noti-title">Sự cố điện áp Tuyến TL - 05</p>
                  <small class="noti-time">12 phút trước</small>
                </div>
              </li>
              <li class="notification-item unread">
                <span class="noti-indicator warning"></span>
                <div>
                  <p class="noti-title">Tủ CS - 07 cảnh báo mở cửa</p>
                  <small class="noti-time">45 phút trước</small>
                </div>
              </li>
              <li class="notification-item">
                <span class="noti-indicator info"></span>
                <div>
                  <p class="noti-title">Đồng bộ dữ liệu IoT Gateway thành công</p>
                  <small class="noti-time">2 giờ trước</small>
                </div>
              </li>
            </ul>
          </div>
        </div>

        <div class="user-profile-wrapper">
          <button class="user-profile-btn" id="btnUserProfile" aria-label="Hồ sơ người dùng">
            <div class="user-avatar">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </div>
            <div class="user-meta">
              <span class="user-name">Nguyễn Văn Minh</span>
              <span class="user-role">Quản trị viên</span>
            </div>
            <span class="user-action-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                <polyline points="16 17 21 12 16 7"></polyline>
                <line x1="21" y1="12" x2="9" y2="12"></line>
              </svg>
            </span>
          </button>

          <div class="user-dropdown" id="userDropdown">
            <div class="user-dropdown-info">
              <strong>Nguyễn Văn Minh</strong>
              <small>quantri@smartlight.evncpc.vn</small>
            </div>
            <hr class="dropdown-divider">
            <a href="#profile" class="user-menu-item">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <span>Hồ sơ cá nhân</span>
            </a>
            <hr class="dropdown-divider">
            <a href="login.html" class="user-menu-item logout-link" id="linkLogout">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                <polyline points="16 17 21 12 16 7"></polyline>
                <line x1="21" y1="12" x2="9" y2="12"></line>
              </svg>
              <span>Đăng xuất</span>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  // Đảm bảo đồng hồ và dropdown trên Topbar hoạt động trên mọi trang
  const clockEl = document.getElementById('topbarLiveClock');
  if (clockEl) {
    const now = new Date();
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = now.getFullYear();
    clockEl.textContent = `${days[now.getDay()]}, ${d}/${m}/${y}`;
  }

  const btnNotifications = document.getElementById('btnNotifications');
  const notificationDropdown = document.getElementById('notificationDropdown');
  const btnUserProfile = document.getElementById('btnUserProfile');
  const userDropdown = document.getElementById('userDropdown');

  if (btnNotifications && notificationDropdown && !btnNotifications.dataset.boundTopbar) {
    btnNotifications.dataset.boundTopbar = 'true';
    btnNotifications.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = notificationDropdown.classList.contains('active');
      notificationDropdown.classList.remove('active');
      if (userDropdown) userDropdown.classList.remove('active');
      if (!isOpen) notificationDropdown.classList.add('active');
    });
  }

  if (btnUserProfile && userDropdown && !btnUserProfile.dataset.boundTopbar) {
    btnUserProfile.dataset.boundTopbar = 'true';
    btnUserProfile.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = userDropdown.classList.contains('active');
      if (notificationDropdown) notificationDropdown.classList.remove('active');
      userDropdown.classList.remove('active');
      if (!isOpen) userDropdown.classList.add('active');
    });
  }

  if (!document.documentElement.dataset.boundTopbarOutsideClick) {
    document.documentElement.dataset.boundTopbarOutsideClick = 'true';
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.notification-wrapper') && !e.target.closest('.user-profile-wrapper')) {
        document.getElementById('notificationDropdown')?.classList.remove('active');
        document.getElementById('userDropdown')?.classList.remove('active');
      }
    });
  }
}

/**
 * Lọc động các mục trên thanh điều hướng Sidebar theo quyền thực tế (VaiTro_QuyenHan)
 */
function applySidebarMenuRbac() {
  const { policy, roleLabel } = getCurrentRbacSession();
  document.documentElement.setAttribute('data-rbac-role', policy.key);
  refreshRbacInstantStyle();

  const navPageMap = {
    dashboard: 'index.html',
    map: 'map.html',
    control: 'control.html',
    schedule: 'schedules.html',
    schedules: 'schedules.html',
    alerts: 'alerts.html',
    areas: 'areas.html',
    cabinets: 'cabinets.html',
    routes: 'routes.html',
    lights: 'light-detail.html',
    reports: 'reports.html',
    users: 'users.html',
    roles: 'roles.html',
    logs: 'activity-log.html'
  };

  // 1. Giữ nguyên tất cả nhóm menu trên giao diện để người dùng quen bố cục
  document.querySelectorAll('.sidebar-nav .nav-group').forEach(group => {
    group.style.display = '';
  });

  // 2. Cập nhật đường dẫn/nhãn và làm mờ + khóa các mục chưa được cấp quyền (không xóa/ẩn khỏi giao diện)
  document.querySelectorAll('.sidebar-nav a.nav-link').forEach(link => {
    const rawHref = (link.getAttribute('href') || '').trim();
    const cleanHref = rawHref.split('?')[0].trim().toLowerCase();
    const navAttr = (link.getAttribute('data-nav') || '').trim().toLowerCase();
    const labelEl = link.querySelector('.nav-label');

    if (navAttr === 'lights' || rawHref === '#lights') {
      link.setAttribute('href', 'light-detail.html');
    }

    if (navAttr === 'logs' || rawHref === '#logs' || cleanHref === 'activity-log.html') {
      link.setAttribute('href', 'activity-log.html');
      if (labelEl) {
        labelEl.textContent = hasPermission('logs.system') ? 'Nhật ký hệ thống' : 'Nhật ký hoạt động';
      }
    }

    const mappedPage = navPageMap[navAttr] || cleanHref;
    const isAllowed = policy.key === 'admin' ? true : canAccessPage(mappedPage);

    const li = link.closest('li');
    if (li) {
      li.style.display = '';
      li.classList.toggle('rbac-nav-item-disabled', !isAllowed);
    }
    link.style.display = '';

    if (!isAllowed) {
      if (!link.dataset.rbacOriginalTitle && link.title) {
        link.dataset.rbacOriginalTitle = link.title;
      }
      link.classList.add('rbac-nav-disabled');
      link.setAttribute('aria-disabled', 'true');
      link.title = `Vai trò [${roleLabel}] chưa được cấp quyền truy cập chức năng này`;

      if (!link.querySelector('.rbac-lock-icon')) {
        const lockSpan = document.createElement('span');
        lockSpan.className = 'rbac-lock-icon';
        lockSpan.setAttribute('aria-hidden', 'true');
        lockSpan.innerHTML =
          '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
          '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>' +
          '<path d="M7 11V7a5 5 0 0 1 10 0v4"></path>' +
          '</svg>';
        link.appendChild(lockSpan);
      }
    } else {
      link.classList.remove('rbac-nav-disabled');
      link.removeAttribute('aria-disabled');
      if (link.dataset.rbacOriginalTitle !== undefined) {
        link.title = link.dataset.rbacOriginalTitle;
        delete link.dataset.rbacOriginalTitle;
      } else {
        link.removeAttribute('title');
      }
      link.querySelector('.rbac-lock-icon')?.remove();
    }
  });
}

function setElementRbacDisabled(el, locked, roleLabel, attrKey = 'rbacLocked') {
  if (!el) return;
  const supportsDisabled =
    el.tagName === 'BUTTON' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA';

  if (locked) {
    if (!el.dataset.rbacOriginalTitle && el.title) {
      el.dataset.rbacOriginalTitle = el.title;
    }
    el.dataset[attrKey] = '1';
    el.classList.add('rbac-action-disabled');
    el.setAttribute('aria-disabled', 'true');
    el.title = `Chế độ Chỉ xem (${roleLabel}) — Chức năng tạm khóa theo phân quyền`;
    if (supportsDisabled) {
      el.disabled = true;
    }
    if (el.style.display === 'none') {
      el.style.display = '';
    }
  } else if (el.dataset[attrKey] === '1') {
    delete el.dataset[attrKey];
    el.classList.remove('rbac-action-disabled');
    el.removeAttribute('aria-disabled');
    if (supportsDisabled) {
      el.disabled = false;
    }
    el.title = el.dataset.rbacOriginalTitle || '';
  }
}

function setRbacElementsLocked(selectors, locked, roleLabel) {
  selectors.forEach(selector => {
    document.querySelectorAll(selector).forEach(el => {
      setElementRbacDisabled(el, locked, roleLabel, 'rbacLocked');
    });
  });
}

function isCurrentPageWriteAllowed() {
  const page = getCurrentPageFilename();
  switch (page) {
    case 'areas.html':
    case 'area-detail.html':
      return hasPermission('areas.manage');
    case 'cabinets.html':
    case 'cabinets-detail.html':
    case 'cabinet-detail.html':
      return hasPermission('cabinets.manage');
    case 'routes.html':
    case 'route-detail.html':
      return hasPermission('routes.manage');
    case 'lights.html':
    case 'light-detail.html':
    case 'device-detail.html':
      return hasPermission('lights.manage');
    case 'control.html':
      return hasPermission('control.execute');
    case 'schedules.html':
    case 'schedule-detail.html':
    case 'schedule.html':
      return hasPermission('schedules.manage');
    case 'alerts.html':
    case 'alert-detail.html':
      return hasPermission('alerts.update');
    case 'reports.html':
      return hasPermission('reports.manage');
    case 'users.html':
    case 'roles.html':
      return hasPermission('users.manage');
    default:
      return true;
  }
}

/**
 * Ẩn/vô hiệu hóa các nút Thêm, Sửa, Xóa, Cấu hình, Điều khiển theo từng nhóm quyền trên trang hiện tại
 */
function applyActionButtonsRbac() {
  const { policy, roleLabel } = getCurrentRbacSession();

  // Hiển thị thông báo nếu vừa bị chặn chuyển hướng từ URL trái phép
  const pendingNotice = sessionStorage.getItem('smartlight_rbac_notice');
  if (pendingNotice) {
    sessionStorage.removeItem('smartlight_rbac_notice');
    setTimeout(() => {
      showRbacBannerNotice(pendingNotice);
    }, 250);
  }

  if (policy.key === 'admin') return;

  const page = getCurrentPageFilename();
  document.documentElement.classList.toggle('rbac-readonly-technician', !isCurrentPageWriteAllowed());

  // 1. Khu vực chiếu sáng
  setRbacElementsLocked(
    [
      '#btnOpenAddAreaModal',
      '#btnBulkDeleteAreas',
      '#btnEditArea',
      '#areaFormModal button[type="submit"]',
      '[data-action="add-area"]',
      '[data-action="edit-area"]',
      '[data-action="delete-area"]'
    ],
    !hasPermission('areas.manage'),
    roleLabel
  );

  // 2. Tủ chiếu sáng
  setRbacElementsLocked(
    [
      '#btnOpenAddCabinetModal',
      '#btnAddCabinet',
      '#btnEditCabinet',
      '#btnDeleteCabinet',
      '#btnSaveCabinet',
      '#btnSaveEditCabinet',
      '#modalAddCabinet button[type="submit"]',
      '#cabinetFormModal button[type="submit"]',
      '[data-action="add-cabinet"]',
      '[data-action="edit-cabinet"]',
      '[data-action="delete-cabinet"]',
      '[onclick*="editCabinet"]',
      '[onclick*="deleteCabinet"]',
      '[onclick*="openAddCabinet"]'
    ],
    !hasPermission('cabinets.manage'),
    roleLabel
  );

  // 3. Tuyến chiếu sáng
  setRbacElementsLocked(
    [
      '#btnOpenAddRouteModal',
      '#btnAddRoute',
      '#btnOpenEditModal',
      '#btnEditRoute',
      '#btnOpenCalibrateModal',
      '#btnDeleteRoute',
      '#btnSaveRoute',
      '#btnSaveEditRoute',
      '#editRouteModal button[type="submit"]',
      '#calibrateModal button[type="submit"]',
      '#routeFormModal button[type="submit"]',
      '[onclick*="editRoute"]',
      '[onclick*="deleteRoute"]'
    ],
    !hasPermission('routes.manage'),
    roleLabel
  );

  // 4. Điểm đèn
  setRbacElementsLocked(
    [
      '#btnOpenAddLightModal',
      '#btnOpenAddLampModal',
      '#btnAddLight',
      '#btnEditLight',
      '#btnDeleteLight',
      '#lampFormModal button[type="submit"]'
    ],
    !hasPermission('lights.manage'),
    roleLabel
  );

  // Nút data-action dùng chung theo ngữ cảnh trang thiết bị
  if (
    page === 'cabinets.html' || page === 'cabinets-detail.html' || page === 'cabinet-detail.html' ||
    page === 'routes.html' || page === 'route-detail.html' ||
    page === 'lights.html' || page === 'light-detail.html' || page === 'device-detail.html'
  ) {
    setRbacElementsLocked(
      ['button[data-action="edit"]', 'button[data-action="delete"]'],
      !isCurrentPageWriteAllowed(),
      roleLabel
    );
  }

  // 5. Điều khiển thiết bị
  setRbacElementsLocked(
    [
      '#btnPowerOn',
      '#btnPowerOff',
      '#btnSendDim',
      '#btnModalConfirm',
      '#btnQuickControl',
      '#dimming-range',
      'button[onclick*="setQuickDim"]',
      'button[onclick*="sendLightCommand"]',
      '#btnApplyDimming',
      '#btnToggleLightPower'
    ],
    !hasPermission('control.execute'),
    roleLabel
  );

  // 6. Lịch vận hành
  setRbacElementsLocked(
    [
      '#btnCreateSchedule',
      '#btnImportSchedule',
      '#btnConfirmImport',
      '#btnEditScheduleInline',
      '#btnPauseScheduleInline',
      '#btnDuplicateScheduleInline',
      '#btnBatchActivate',
      '#btnBatchPause',
      '#btnBatchDelete',
      '#btnEditSchedule',
      '#btnPauseSchedule',
      '#btnDuplicateSchedule',
      '#btnAddDimmingStage',
      '#btnAddScheduleStage'
    ],
    !hasPermission('schedules.manage'),
    roleLabel
  );

  // 7. Giám sát & Cảnh báo
  setRbacElementsLocked(
    [
      '#btnOpenConfigModal',
      '#btnConfigAlerts',
      '#btnSaveAlertConfig',
      '#btnUpdateAlertStatus',
      '#btnSaveStatus',
      '#btnSaveResolution',
      '#btnSaveDispatch',
      '#btnAcceptDispatch',
      '#btnCloseIncident',
      '#btnConfirmCloseModal',
      '#btnConfirmResolve',
      '#btnAssignTech',
      '#statusSelect',
      '#resolutionNote',
      'button[onclick*="openStatusModal"]',
      'button[onclick*="openConfigModal"]',
      'button[onclick*="updateAlertStatus"]'
    ],
    !hasPermission('alerts.update'),
    roleLabel
  );

  // 8. Báo cáo thống kê (tạo mới)
  setRbacElementsLocked(['#btnCreateReport'], !hasPermission('reports.manage'), roleLabel);

  // 9. Quản lý người dùng & Phân quyền
  setRbacElementsLocked(
    [
      '#btnOpenAddUserModal',
      '#btnBulkLockUsers',
      '#btnSaveChanges',
      '#btnSelectAll',
      '#btnViewOnly',
      '#btnRestoreDefault',
      '#btnResetChanges',
      '#btnAddPersonnel',
      '.js-user-role-select',
      '.perm-checkbox',
      '[data-action="edit-user"]',
      '[data-action="toggle-lock"]'
    ],
    !hasPermission('users.manage'),
    roleLabel
  );

  // 10. Làm mờ & khóa các nút text động (vd trong bảng render bằng JS) khi trang hiện tại ở chế độ Chỉ xem
  const pageAllowWrite = isCurrentPageWriteAllowed();
  const forbiddenKeywords = [
    'thêm tủ', 'thêm tuyến', 'thêm điểm đèn', 'thêm khu vực', 'thêm mới', 'tạo mới',
    'chỉnh sửa', 'sửa thông tin', 'cập nhật trạng thái', 'xóa tủ', 'xóa tuyến', 'xóa đèn',
    'cấu hình cảnh báo', 'cài đặt ngưỡng', 'lưu thay đổi', 'gửi lệnh', 'đóng cắt', 'bật toàn bộ', 'tắt toàn bộ'
  ];

  document.querySelectorAll('button, a.btn').forEach(btn => {
    if (btn.id === 'linkLogout' || btn.id === 'btnLogout' || btn.classList.contains('logout-link')) return;
    const text = (btn.textContent || '').trim().toLowerCase();
    if (!pageAllowWrite && forbiddenKeywords.some(kw => text.includes(kw))) {
      setElementRbacDisabled(btn, true, roleLabel, 'rbacTextLocked');
    } else if (btn.dataset.rbacTextLocked === '1') {
      setElementRbacDisabled(btn, false, roleLabel, 'rbacTextLocked');
    }
  });
}

/**
 * Hiển thị thanh thông báo phân quyền trực quan trên giao diện
 */
function showRbacBannerNotice(message) {
  const existing = document.getElementById('rbacToastNotice');
  if (existing) existing.remove();

  const notice = document.createElement('div');
  notice.id = 'rbacToastNotice';
  notice.style.cssText =
    'position:fixed;top:76px;right:24px;z-index:9999;max-width:420px;background:#1e293b;color:#fff;' +
    'padding:12px 16px;border-radius:12px;border-left:4px solid #f59e0b;box-shadow:0 10px 25px rgba(0,0,0,0.2);' +
    'font-family:"Plus Jakarta Sans",sans-serif;font-size:12.5px;font-weight:600;line-height:1.5;display:flex;align-items:center;gap:10px;';
  notice.innerHTML = `
    <span style="color:#fbbf24;font-size:18px;">⚠</span>
    <span style="flex:1;">${message}</span>
    <button type="button" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:16px;font-weight:bold;" onclick="this.parentElement.remove()">×</button>
  `;
  document.body.appendChild(notice);
  setTimeout(() => {
    if (notice.parentElement) notice.remove();
  }, 5000);
}

// ==============================================================================
// 3. KẾT NỐI REST API CLIENT & KIỂM TRA QUYỀN TRƯỚC KHI GỬI REQUEST GHI
// ==============================================================================
function getAuthHeaders() {
  const headers = { ...API_CONFIG.DEFAULT_HEADERS };
  try {
    const sessionRaw = sessionStorage.getItem('smartlight_user_session');
    if (sessionRaw) {
      const session = JSON.parse(sessionRaw);
      if (session.token) {
        headers['Authorization'] = `Bearer ${session.token}`;
      }
      if (session.maNguoiDung || session.username) {
        headers['X-User-Id'] = session.maNguoiDung || session.username;
      }
    } else if (typeof getCurrentRbacSession === 'function') {
      const rbac = getCurrentRbacSession();
      const fallbackUser = rbac?.session?.maNguoiDung || rbac?.session?.username;
      if (fallbackUser) {
        headers['X-User-Id'] = fallbackUser;
      }
    }
  } catch (err) {
    console.warn('[api-config] Không thể đọc session người dùng:', err);
  }
  return headers;
}

function buildApiUrl(endpoint, params = null, baseUrl = null) {
  const root = baseUrl || API_CONFIG.BASE_URL;
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = new URL(`${root}${cleanEndpoint}`);

  if (params && typeof params === 'object') {
    Object.keys(params).forEach(key => {
      const val = params[key];
      if (val !== null && val !== undefined && val !== '') {
        url.searchParams.append(key, val);
      }
    });
  }
  return url.toString();
}

/**
 * Kiểm tra phân quyền RBAC ngay trước khi gửi request POST / PUT / PATCH / DELETE
 */
function verifyClientApiWritePermission(endpoint, method) {
  const upperMethod = (method || 'GET').toUpperCase();
  if (upperMethod === 'GET') return;

  const cleanEndpoint = (endpoint || '').toLowerCase().split('?')[0];
  if (cleanEndpoint.includes('/phiendangnhap/dang-nhap') || cleanEndpoint.includes('/phiendangnhap/dang-xuat')) {
    return;
  }

  const { policy, roleLabel } = getCurrentRbacSession();
  if (policy.key === 'admin') return;

  const endpointPermMap = [
    { prefix: '/nguoidung', code: 'users.manage', label: 'Quản lý người dùng' },
    { prefix: '/vaitroquyenhan', code: 'users.manage', label: 'Quản lý người dùng' },
    { prefix: '/vaitro', code: 'users.manage', label: 'Quản lý người dùng' },
    { prefix: '/quyenhan', code: 'users.manage', label: 'Quản lý người dùng' },
    { prefix: '/khuvuc', code: 'areas.manage', label: 'Quản lý khu vực' },
    { prefix: '/tuchieusang', code: 'cabinets.manage', label: 'Quản lý tủ chiếu sáng' },
    { prefix: '/tuyenchieusang', code: 'routes.manage', label: 'Quản lý tuyến chiếu sáng' },
    { prefix: '/diemden', code: 'lights.manage', label: 'Quản lý điểm đèn' },
    { prefix: '/lenhdieukhien', code: 'control.execute', label: 'Điều khiển thiết bị' },
    { prefix: '/chitietlichvanhanh', code: 'schedules.manage', label: 'Lịch vận hành' },
    { prefix: '/lichvanhanh', code: 'schedules.manage', label: 'Lịch vận hành' },
    { prefix: '/cauhinhcanhbao', code: 'alerts.config', label: 'Giám sát và cảnh báo' },
    { prefix: '/canhbao', code: 'alerts.update', label: 'Giám sát và cảnh báo' },
    { prefix: '/baocao', code: 'reports.manage', label: 'Báo cáo thống kê' }
  ];

  const matched = endpointPermMap.find(item => cleanEndpoint.includes(item.prefix));
  if (matched && !hasPermission(matched.code)) {
    const msg = `Vai trò [${roleLabel}] không có quyền cập nhật/thực hiện [${matched.label}] (${upperMethod} ${endpoint}).`;
    showRbacBannerNotice(msg);
    const err = new Error(msg);
    err.status = 403;
    throw err;
  }
}

async function apiFetch(endpoint, options = {}) {
  const { params, timeout = API_CONFIG.TIMEOUT_MS, ...fetchOptions } = options;

  // Chặn thao tác ghi trái phép theo vai trò trước khi gửi lên Server
  verifyClientApiWritePermission(endpoint, fetchOptions.method || 'GET');

  fetchOptions.headers = {
    ...getAuthHeaders(),
    ...(fetchOptions.headers || {})
  };

  const candidateBases = [
    API_CONFIG.BASE_URL,
    ...KNOWN_API_URLS.filter(u => u !== API_CONFIG.BASE_URL)
  ];

  let lastError = null;

  for (let i = 0; i < candidateBases.length; i++) {
    const currentBase = candidateBases[i];
    const fullUrl = buildApiUrl(endpoint, params, currentBase);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    fetchOptions.signal = controller.signal;

    try {
      const response = await fetch(fullUrl, fetchOptions);
      clearTimeout(timeoutId);

      if (currentBase !== API_CONFIG.BASE_URL) {
        API_CONFIG.BASE_URL = currentBase;
      }

      if (!response.ok) {
        let errorMessage = `Yêu cầu thất bại với mã trạng thái ${response.status}`;
        let errorData = null;
        const responseText = await response.text();
        const contentType = response.headers.get('content-type') || '';

        if (responseText && contentType.includes('application/json')) {
          try {
            errorData = JSON.parse(responseText);
            errorMessage = errorData.message || errorData.title || errorData.detail || errorMessage;
          } catch (_) {
            // Keep the HTTP status message if the server returned invalid JSON.
          }
        } else if (responseText && !contentType.includes('text/html')) {
          errorMessage = responseText.slice(0, 300);
        }
        const err = new Error(errorMessage);
        err.status = response.status;
        err.data = errorData;
        throw err;
      }

      if (response.status === 204) {
        return null;
      }

      return await response.json();
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if (error.status) {
        throw error;
      }

      if (i < candidateBases.length - 1) {
        console.warn(`[api-config] Không kết nối được ${fullUrl}, đang thử cổng tiếp theo...`);
      }
    }
  }

  if (lastError && lastError.name === 'AbortError') {
    throw new Error(`Kết nối máy chủ quá thời gian (${timeout / 1000}s). Vui lòng kiểm tra Backend.`);
  }

  throw lastError || new Error('Không thể kết nối đến máy chủ Backend.');
}

const api = {
  get(endpoint, params = null) {
    return apiFetch(endpoint, { method: 'GET', params });
  },
  post(endpoint, body = {}) {
    return apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
  },
  put(endpoint, body = {}) {
    return apiFetch(endpoint, { method: 'PUT', body: JSON.stringify(body) });
  },
  patch(endpoint, body = {}) {
    return apiFetch(endpoint, { method: 'PATCH', body: JSON.stringify(body) });
  },
  delete(endpoint) {
    return apiFetch(endpoint, { method: 'DELETE' });
  },
  getConfig() {
    return { ...API_CONFIG };
  },
  setBaseUrl(newBaseUrl) {
    if (newBaseUrl) {
      API_CONFIG.BASE_URL = newBaseUrl.replace(/\/+$/, '');
      localStorage.setItem('SMARTLIGHT_API_BASE_URL', API_CONFIG.BASE_URL);
      console.log('[api-config] Đã cập nhật BASE_URL thành:', API_CONFIG.BASE_URL);
    }
  }
};

/**
 * Tự động đồng bộ thông tin tài khoản và vai trò người dùng lên thanh Header
 */
function syncHeaderUserInfo() {
  try {
    const rbac = getCurrentRbacSession();
    const user = rbac && rbac.session;
    if (!user || typeof user !== 'object') return;

    const rawRole = user.maVaiTro || user.role || user.vaiTro || '';
    const displayRole = formatRoleName(rawRole);
    const displayName = user.tenDangNhap || user.username || user.fullName || user.hoTen || 'Người dùng';
    const displayEmail = user.email || '';

    document.querySelectorAll('.user-name, #topbarUserName, #alertUserName, #userName').forEach(el => {
      if (el.children.length === 0) {
        el.textContent = displayName;
      } else if (el.childNodes && el.childNodes[0] && el.childNodes[0].nodeType === Node.TEXT_NODE) {
        el.childNodes[0].textContent = displayName;
      }
    });

    document.querySelectorAll('.user-role, #topbarUserRole, #alertUserRole, #userRole').forEach(el => {
      el.textContent = displayRole;
      el.setAttribute('data-role', displayRole);
      if (displayRole === 'Nhân viên vận hành') {
        el.style.color = '#0284c7';
      } else if (displayRole === 'Nhân viên kỹ thuật') {
        el.style.color = '#f59e0b';
      } else {
        el.style.color = '#64748b';
      }
    });

    document.querySelectorAll('.user-dropdown-info strong, #dropdownUserName').forEach(el => {
      el.textContent = displayName;
    });

    document.querySelectorAll('.user-dropdown-info small, #dropdownUserEmail').forEach(el => {
      if (displayEmail) el.textContent = displayEmail;
    });
  } catch (err) {
    console.warn('[api-config] Lỗi đồng bộ thông tin Header người dùng:', err);
  }
}

let __profileSyncedFromDb = false;
async function syncHeaderProfileFromDb() {
  if (__profileSyncedFromDb || getCurrentPageFilename() === 'login.html') return;
  __profileSyncedFromDb = true;

  try {
    const rbac = getCurrentRbacSession();
    const maNguoiDung = rbac?.session?.maNguoiDung;
    if (!maNguoiDung) return;

    const dbUser = await api.get(`/NguoiDung/${encodeURIComponent(maNguoiDung)}`);
    if (!dbUser || typeof dbUser !== 'object') return;

    const updatedFields = {
      maNguoiDung: dbUser.maNguoiDung || maNguoiDung,
      username: dbUser.tenDangNhap || rbac.session.username,
      tenDangNhap: dbUser.tenDangNhap || rbac.session.tenDangNhap || rbac.session.username,
      fullName: dbUser.hoTen || rbac.session.fullName,
      email: dbUser.email || rbac.session.email,
      maVaiTro: dbUser.maVaiTro ?? rbac.session.maVaiTro,
      maKhuVuc: dbUser.maKhuVuc !== undefined ? dbUser.maKhuVuc : (rbac.session.maKhuVuc ?? null),
      role: dbUser.tenVaiTro ? formatRoleName(dbUser.tenVaiTro) : rbac.session.role,
      danhSachQuyen: Array.isArray(dbUser.danhSachQuyen) ? dbUser.danhSachQuyen : rbac.session.danhSachQuyen
    };

    const sessionRaw = sessionStorage.getItem('smartlight_user_session');
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw);
      sessionStorage.setItem('smartlight_user_session', JSON.stringify({ ...parsed, ...updatedFields }));
    } else {
      Object.assign(rbac.session, updatedFields);
    }

    syncHeaderUserInfo();
    if (enforcePageUrlAccessGuard()) {
      applySidebarMenuRbac();
      applyActionButtonsRbac();
    }
  } catch (err) {
    console.warn('[api-config] Không thể đồng bộ profile từ CSDL:', err);
  }
}

/**
 * Thực hiện đăng xuất hệ thống an toàn, xóa sạch session và quyền truy cập
 */
async function handleLogout(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }

  try {
    const sessionRaw = sessionStorage.getItem('smartlight_user_session');
    if (sessionRaw) {
      const user = JSON.parse(sessionRaw);
      const token = user.token || user.Token;
      const maNguoiDung = user.maNguoiDung || user.username;

      if (token || maNguoiDung) {
        await api.post('/PhienDangNhap/dang-xuat', {
          token: token || null,
          maNguoiDung: maNguoiDung || null
        }).catch(err => {
          console.warn('[Logout] Lỗi khi gọi API đăng xuất:', err);
        });
      }
    }
  } catch (err) {
    console.warn('[Logout] Lỗi xử lý đăng xuất:', err);
  } finally {
    sessionStorage.removeItem('smartlight_user_session');
    sessionStorage.removeItem('smartlight_rbac_notice');
    window.location.href = 'login.html';
  }
}

function attachLogoutListeners() {
  document.querySelectorAll('#linkLogout, #btnLogout, .logout-link, [data-action="logout"]').forEach(el => {
    el.removeEventListener('click', handleLogout);
    el.addEventListener('click', handleLogout);
  });
}

function initUserHeaderAndAuth() {
  if (!enforcePageUrlAccessGuard()) return;
  normalizeSharedNavbar();
  syncHeaderUserInfo();
  applySidebarMenuRbac();
  applyActionButtonsRbac();
  attachLogoutListeners();
  syncHeaderProfileFromDb();
}

// Chạy đồng bộ ngay lập tức ngay khi script nạp (vì sidebar/topbar đã có trong DOM phía trên script)
initUserHeaderAndAuth();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initUserHeaderAndAuth();
    setTimeout(applyActionButtonsRbac, 400);
    setTimeout(applyActionButtonsRbac, 1200);
  });
} else {
  setTimeout(applyActionButtonsRbac, 400);
  setTimeout(applyActionButtonsRbac, 1200);
}

/**
 * Xử lý thống nhất Thông báo / Menu người dùng / Đăng xuất cho MỌI trang.
 * Dùng ủy quyền sự kiện ở pha capture trên document nên:
 *  - hoạt động kể cả khi topbar được chèn động sau khi trang nạp;
 *  - chặn các handler riêng của từng trang (tránh bật rồi tắt 2 lần).
 */
(function bindGlobalTopbarActions() {
  if (window.__smartlightTopbarBound) return;
  window.__smartlightTopbarBound = true;

  const closeAll = () => {
    document.getElementById('notificationDropdown')?.classList.remove('active');
    document.getElementById('userDropdown')?.classList.remove('active');
  };

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const disabledNav = target.closest('.rbac-nav-disabled');
    if (disabledNav) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const { roleLabel } = getCurrentRbacSession();
      const label = disabledNav.querySelector('.nav-label')?.textContent?.trim() || 'chức năng này';
      showRbacBannerNotice(`Vai trò [${roleLabel}] chưa được cấp quyền truy cập "${label}".`);
      return;
    }

    const disabledAction = target.closest('.rbac-action-disabled');
    if (disabledAction) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const { roleLabel } = getCurrentRbacSession();
      showRbacBannerNotice(`Chế độ Chỉ xem: Vai trò [${roleLabel}] không có quyền thực hiện thao tác này.`);
      return;
    }

    const logout = target.closest('#linkLogout, #btnLogout, .logout-link, [data-action="logout"]');
    if (logout) {
      e.preventDefault();
      e.stopImmediatePropagation();
      handleLogout(e);
      return;
    }

    const userBtn = target.closest('#btnUserProfile');
    const notiBtn = target.closest('#btnNotifications');
    if (userBtn || notiBtn) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const dropdown = document.getElementById(userBtn ? 'userDropdown' : 'notificationDropdown');
      if (!dropdown) return;
      const wasOpen = dropdown.classList.contains('active');
      closeAll();
      if (!wasOpen) dropdown.classList.add('active');
      return;
    }

    if (!target.closest('.notification-dropdown, .user-dropdown')) closeAll();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
  });
})();

function getCabinetStateInfo(cab) {
  const rawAct = cab?.trangThaiHoatDong ?? cab?.TrangThaiHoatDong;
  const isOnline = Boolean(rawAct);
  const rawGrid = cab?.nguonChinh ?? cab?.NguonChinh;
  const gridOn = rawGrid === undefined || rawGrid === null ? true : Boolean(Number(rawGrid) !== 0 && rawGrid !== false);
  const rawAux = Number(cab?.nguonPhu ?? cab?.NguonPhu ?? 0);
  const auxState = gridOn ? 0 : (rawAux === 1 || rawAux === 2 ? rawAux : 1);
  const canRunLoads = isOnline && gridOn && auxState === 0;
  const code = `(${isOnline ? 1 : 0},${gridOn ? 1 : 0},${auxState})`;

  let powerShort = 'Nguồn chính';
  let powerDetail = 'Hoạt động bình thường bằng nguồn điện lưới';
  let tone = 'normal';
  const powerTone = (gridOn && auxState === 0) ? 'normal' : (auxState === 2 ? 'danger' : 'warning');

  if (gridOn && auxState === 0) {
    powerShort = 'Nguồn chính';
  } else if (!gridOn && auxState === 1) {
    powerShort = 'Nguồn phụ (Ắc quy)';
  } else {
    powerShort = 'Nguồn phụ (Ắc quy sắp cạn)';
  }

  if (isOnline && gridOn && auxState === 0) {
    powerDetail = 'Tủ hoạt động bình thường bằng nguồn điện lưới (1,1,0)';
    tone = 'normal';
  } else if (isOnline && !gridOn && auxState === 1) {
    powerDetail = 'Tủ mất điện lưới, đang duy trì bằng ắc quy (1,0,1)';
    tone = 'warning';
  } else if (isOnline && !gridOn && auxState === 2) {
    powerDetail = 'Tủ đang chạy ắc quy nhưng sắp cạn (1,0,2)';
    tone = 'danger';
  } else if (!isOnline && gridOn) {
    powerDetail = 'Tủ Offline khi nguồn điện lưới vẫn đang cấp — nghi hỏng thiết bị (0,1,0)';
    tone = 'danger';
  } else if (!isOnline && !gridOn && auxState === 1) {
    powerDetail = 'Tủ Offline trong quá trình sử dụng ắc quy (0,0,1)';
    tone = 'warning';
  } else {
    powerDetail = 'Tủ Offline sau cảnh báo ắc quy sắp cạn — nghi hết ắc quy (0,0,2)';
    tone = 'danger';
  }

  return { isOnline, gridOn, auxState, canRunLoads, code, connText: isOnline ? 'Online' : 'Offline', powerShort, powerDetail, tone, powerTone };
}

/**
 * Thông tin ắc quy dự phòng của tủ.
 * - % lấy từ snapshot TuChieuSang.dungLuongAcQuy (HES tự tính từ điện áp, không nhập tay).
 * - V lấy từ bản ghi DuLieuGiamSatTu gần nhất (dienApAcQuy), có thể không truyền.
 * Khi tủ Offline, giá trị chỉ là lần đo cuối cùng -> stale = true để giao diện làm mờ.
 */
function getBatteryInfo(cab, reading) {
  const rawPct = cab?.dungLuongAcQuy ?? cab?.DungLuongAcQuy;
  const pctNum = rawPct === null || rawPct === undefined || rawPct === '' ? NaN : Number(rawPct);
  const pct = Number.isFinite(pctNum) ? Math.max(0, Math.min(100, Math.round(pctNum))) : null;

  const rawVolts = reading?.dienApAcQuy ?? reading?.DienApAcQuy;
  const voltsNum = rawVolts === null || rawVolts === undefined || rawVolts === '' ? NaN : Number(rawVolts);
  const volts = Number.isFinite(voltsNum) ? voltsNum : null;

  const isOnline = Boolean(cab?.trangThaiHoatDong ?? cab?.TrangThaiHoatDong);
  const lastSeen = cab?.lanKetNoiCuoi ?? cab?.LanKetNoiCuoi ?? null;

  let level = 'unknown';
  let label = 'Chưa có dữ liệu';
  let color = '#94a3b8';
  let icon = 'battery_unknown';
  if (pct !== null) {
    if (pct >= 50) { level = 'good'; label = 'Tốt'; color = '#16a34a'; icon = pct >= 90 ? 'battery_full' : 'battery_5_bar'; }
    else if (pct >= 20) { level = 'warning'; label = 'Trung bình'; color = '#f59e0b'; icon = 'battery_3_bar'; }
    else { level = 'danger'; label = 'Sắp cạn'; color = '#dc2626'; icon = pct <= 5 ? 'battery_alert' : 'battery_1_bar'; }
  }

  const stale = pct !== null && !isOnline;
  const pctText = pct === null ? '—' : `${pct}%`;
  const voltsText = volts === null ? '—' : `${volts.toFixed(2)} V`;
  let lastSeenText = '';
  if (lastSeen) {
    const d = new Date(lastSeen);
    if (!Number.isNaN(d.getTime())) {
      lastSeenText = d.toLocaleString('vi-VN', { hour12: false });
    }
  }
  const note = pct === null
    ? 'Chưa nhận dữ liệu ắc quy từ tủ'
    : stale
      ? `Tủ Offline – giá trị đo cuối${lastSeenText ? ` lúc ${lastSeenText}` : ''}`
      : label;

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const title = `Ắc quy dự phòng: ${pctText}${volts !== null ? ` (${voltsText})` : ''} – ${note}`;
  const chipHtml = `<span class="battery-chip battery-${level}${stale ? ' battery-stale' : ''}" title="${esc(title)}">`
    + `<span class="battery-chip-bar"><span style="width:${pct ?? 0}%;background:${color}"></span></span>`
    + `<span class="battery-chip-text">${esc(pctText)}</span></span>`;

  return { pct, volts, level, label, color, icon, stale, isOnline, lastSeen, pctText, voltsText, note, title, chipHtml };
}

function getLoadStatusInfo(rawStatus) {
  const st = Number(rawStatus);
  if (st === 1) return { code: 1, label: 'Hoạt động', tone: 'on' };
  if (st === 2) return { code: 2, label: 'Sự cố', tone: 'fault' };
  return { code: 0, label: 'Không hoạt động', tone: 'off' };
}

// Đưa ra phạm vi toàn cục window
window.api = api;
window.API_CONFIG = API_CONFIG;
window.getCabinetStateInfo = getCabinetStateInfo;
window.getBatteryInfo = getBatteryInfo;
window.getLoadStatusInfo = getLoadStatusInfo;
window.RBAC_ROLES = RBAC_ROLES;
window.getCurrentRbacSession = getCurrentRbacSession;
window.hasPermission = hasPermission;
window.checkActionPermission = checkActionPermission;
window.normalizeSharedNavbar = normalizeSharedNavbar;
window.applySidebarMenuRbac = applySidebarMenuRbac;
window.applyActionButtonsRbac = applyActionButtonsRbac;
window.syncHeaderUserInfo = syncHeaderUserInfo;
window.formatRoleName = formatRoleName;
window.handleLogout = handleLogout;
window.attachLogoutListeners = attachLogoutListeners;

async function syncSidebarAlertCount() {
  const currentPage = getCurrentPageFilename();
  if (currentPage === 'index.html' || currentPage === 'alerts.html') return;

  const badges = document.querySelectorAll(
    '#sidebarAlertCount, .sidebar-nav a[data-nav="alerts"] .nav-badge, .sidebar-nav a[href*="alerts.html"] .nav-badge'
  );
  if (!badges.length) return;

  badges.forEach(badge => { badge.textContent = ''; });

  try {
    const alerts = await api.get('/CanhBao');
    if (!Array.isArray(alerts)) {
      throw new TypeError('Dữ liệu cảnh báo từ máy chủ không hợp lệ.');
    }

    const activeCount = alerts.filter(alert => Number(alert.trangThaiXuLy) !== 1).length;
    badges.forEach(badge => { badge.textContent = String(activeCount); });
  } catch (err) {
    console.error('[api-config] Lỗi đồng bộ số cảnh báo trên Sidebar:', err);
  }
}

syncSidebarAlertCount();
