/**
 * SmartLight Municipal IoT - Area Detail Logic (area-detail.html)
 * Hiển thị danh sách Tủ chiếu sáng, Tuyến chiếu sáng và Điểm đèn thuộc khu vực từ API.
 */

const areaParams = new URLSearchParams(window.location.search);
let currentAreaId = (areaParams.get('id') || '').trim();
let activeTab = 'all';

const areaState = {
  area: null,
  cabinets: [],
  routes: [],
  lamps: [],
  alerts: [],
  cabinetById: new Map(),
  routeById: new Map()
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

function apiField(record, camel, pascal) {
  return record?.[camel] ?? record?.[pascal];
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${
    type === 'success'
      ? 'bg-slate-900 text-white border-slate-800'
      : 'bg-rose-900 text-white border-rose-800'
  }`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function lampRouteStatusBadge(status) {
  const st = Number(status);
  if (st === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Hoạt động</span>';
  }
  if (st === 2) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Tắt</span>';
  }
  if (st === 3) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10.5px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10.5px] font-semibold border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Chưa xác định</span>';
}

function matchesSearch(fields, query) {
  if (!query) return true;
  return fields.some((f) => String(f || '').toLowerCase().includes(query));
}

function renderCabinetsTable(query) {
  const tbody = document.getElementById('areaCabinetsTableBody');
  if (!tbody) return;

  const filtered = areaState.cabinets.filter((cab) => {
    const id = String(apiField(cab, 'maTu', 'MaTu') || '').trim();
    const name = apiField(cab, 'tenTu', 'TenTu');
    const addr = apiField(cab, 'diaChi', 'DiaChi');
    return matchesSearch([id, name, addr], query);
  });

  setText('hdrCabinetsCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">Không có tủ chiếu sáng nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((cab) => {
    const id = String(apiField(cab, 'maTu', 'MaTu') || '').trim();
    const name = String(apiField(cab, 'tenTu', 'TenTu') || id);
    const addr = String(apiField(cab, 'diaChi', 'DiaChi') || '—');
    const isOnline = Boolean(apiField(cab, 'trangThaiKetNoi', 'TrangThaiKetNoi'));
    const power = String(apiField(cab, 'trangThaiNguon', 'TrangThaiNguon') || 'UNKNOWN').toUpperCase();
    const routeCount = areaState.routes.filter((r) => String(apiField(r, 'maTu', 'MaTu') || '').trim() === id).length;

    const connBadge = isOnline
      ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Online</span>'
      : '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Offline</span>';

    const powerBadge = power === 'ON'
      ? '<span class="font-mono font-bold text-emerald-600">ON</span>'
      : power === 'OFF'
        ? '<span class="font-mono font-bold text-slate-500">OFF</span>'
        : '<span class="font-mono text-amber-600">UNKNOWN</span>';

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">
          <a href="cabinets-detail.html?id=${encodeURIComponent(id)}" class="hover:underline">${escapeHtml(id)}</a>
        </td>
        <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(name)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(addr)}</td>
        <td class="py-3 px-4 text-center">${connBadge}</td>
        <td class="py-3 px-4 text-center">${powerBadge}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${routeCount}</td>
        <td class="py-3 px-4 text-center">
          <a href="cabinets-detail.html?id=${encodeURIComponent(id)}" class="text-primary font-semibold hover:underline">Xem tủ</a>
        </td>
      </tr>
    `;
  }).join('');
}

function renderRoutesTable(query) {
  const tbody = document.getElementById('areaRoutesTableBody');
  if (!tbody) return;

  const filtered = areaState.routes.filter((route) => {
    const id = String(apiField(route, 'maTuyen', 'MaTuyen') || '').trim();
    const name = apiField(route, 'tenTuyen', 'TenTuyen');
    const loc = apiField(route, 'viTri', 'ViTri');
    const cabId = String(apiField(route, 'maTu', 'MaTu') || '').trim();
    const cabName = apiField(areaState.cabinetById.get(cabId), 'tenTu', 'TenTu') || cabId;
    return matchesSearch([id, name, loc, cabId, cabName], query);
  });

  setText('hdrRoutesCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">Không có tuyến chiếu sáng nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((route) => {
    const id = String(apiField(route, 'maTuyen', 'MaTuyen') || '').trim();
    const name = String(apiField(route, 'tenTuyen', 'TenTuyen') || id);
    const cabId = String(apiField(route, 'maTu', 'MaTu') || '').trim();
    const cabName = String(apiField(areaState.cabinetById.get(cabId), 'tenTu', 'TenTu') || cabId || '—');
    const loc = String(apiField(route, 'viTri', 'ViTri') || '—');
    const dim = apiField(route, 'mucSangHienTai', 'MucSangHienTai');
    const lampCount = areaState.lamps.filter((l) => String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim() === id).length;

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">
          <a href="route-detail.html?id=${encodeURIComponent(id)}" class="hover:underline">${escapeHtml(id)}</a>
        </td>
        <td class="py-3 px-4 font-bold text-slate-900">
          <a href="route-detail.html?id=${encodeURIComponent(id)}" class="hover:text-primary">${escapeHtml(name)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(cabName)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(loc)}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim ?? 0}%</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${lampCount}</td>
        <td class="py-3 px-4 text-center">${lampRouteStatusBadge(apiField(route, 'trangThaiHoatDong', 'TrangThaiHoatDong'))}</td>
      </tr>
    `;
  }).join('');
}

function renderLampsTable(query) {
  const tbody = document.getElementById('areaLampsTableBody');
  if (!tbody) return;

  const filtered = areaState.lamps.filter((lamp) => {
    const id = String(apiField(lamp, 'maDen', 'MaDen') || '').trim();
    const name = apiField(lamp, 'tenDen', 'TenDen');
    const routeId = String(apiField(lamp, 'maTuyen', 'MaTuyen') || '').trim();
    const routeName = apiField(areaState.routeById.get(routeId), 'tenTuyen', 'TenTuyen') || routeId;
    return matchesSearch([id, name, routeId, routeName], query);
  });

  setText('hdrLampsCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">Không có điểm đèn nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((lamp) => {
    const id = String(apiField(lamp, 'maDen', 'MaDen') || '').trim();
    const name = String(apiField(lamp, 'tenDen', 'TenDen') || id);
    const routeId = String(apiField(lamp, 'maTuyen', 'MaTuyen') || '').trim();
    const routeName = String(apiField(areaState.routeById.get(routeId), 'tenTuyen', 'TenTuyen') || routeId || '—');
    const power = Number(apiField(lamp, 'congSuat', 'CongSuat'));
    const dim = apiField(lamp, 'doSang', 'DoSang');
    const temp = Number(apiField(lamp, 'nhietDoLed', 'NhietDoLed'));

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">
          <a href="light-detail.html?id=${encodeURIComponent(id)}" class="hover:underline">${escapeHtml(id)}</a>
        </td>
        <td class="py-3 px-4 font-bold text-slate-900">
          <a href="light-detail.html?id=${encodeURIComponent(id)}" class="hover:text-primary">${escapeHtml(name)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(routeName)}</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(power) ? `${power} W` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim ?? 0}%</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(temp) && temp > 0 ? `${temp.toFixed(1)} °C` : '—'}</td>
        <td class="py-3 px-4 text-center">${lampRouteStatusBadge(apiField(lamp, 'trangThaiHoatDong', 'TrangThaiHoatDong'))}</td>
      </tr>
    `;
  }).join('');
}

function renderFilteredTables() {
  const query = (document.getElementById('searchDeviceInput')?.value || '').trim().toLowerCase();
  renderCabinetsTable(query);
  renderRoutesTable(query);
  renderLampsTable(query);

  document.getElementById('sectionCabinets')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'cabinets');
  document.getElementById('sectionRoutes')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'routes');
  document.getElementById('sectionLamps')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'lamps');
}

async function loadAreaDetails() {
  if (!window.api) {
    showToast('Chưa nạp API client.', 'error');
    return;
  }

  try {
    const [allAreas, allCabinets, allRoutes, allLights, allAlerts] = await Promise.all([
      window.api.get('/KhuVuc'),
      window.api.get('/TuChieuSang'),
      window.api.get('/TuyenChieuSang'),
      window.api.get('/DiemDen'),
      window.api.get('/CanhBao').catch(() => [])
    ]);

    const areas = (Array.isArray(allAreas) ? allAreas : []).filter((a) => !apiField(a, 'daXoa', 'DaXoa'));
    if (!areas.length) {
      setText('areaDetailTitle', 'Chưa có khu vực nào trong hệ thống');
      return;
    }

    if (!currentAreaId || !areas.some((a) => String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim() === currentAreaId)) {
      currentAreaId = String(apiField(areas[0], 'maKhuVuc', 'MaKhuVuc') || '').trim();
    }

    const area = areas.find((a) => String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim() === currentAreaId);
    const areaName = String(apiField(area, 'tenPhuongXa', 'TenPhuongXa') || currentAreaId);
    const areaDesc = String(apiField(area, 'moTa', 'MoTa') || '').trim();

    const quickSelect = document.getElementById('quickAreaSelect');
    if (quickSelect) {
      quickSelect.replaceChildren();
      areas.forEach((a) => {
        const id = String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
        const name = String(apiField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
        quickSelect.add(new Option(`${id} – ${name}`, id));
      });
      quickSelect.value = currentAreaId;
    }

    const cabinets = (Array.isArray(allCabinets) ? allCabinets : [])
      .filter((c) => !apiField(c, 'daXoa', 'DaXoa') && String(apiField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim() === currentAreaId);
    const cabIds = new Set(cabinets.map((c) => String(apiField(c, 'maTu', 'MaTu') || '').trim()));

    const routes = (Array.isArray(allRoutes) ? allRoutes : [])
      .filter((r) => !apiField(r, 'daXoa', 'DaXoa') && cabIds.has(String(apiField(r, 'maTu', 'MaTu') || '').trim()));
    const routeIds = new Set(routes.map((r) => String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim()));

    const lamps = (Array.isArray(allLights) ? allLights : [])
      .filter((l) => !apiField(l, 'daXoa', 'DaXoa') && routeIds.has(String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim()));
    const lampIds = new Set(lamps.map((l) => String(apiField(l, 'maDen', 'MaDen') || '').trim()));

    const alerts = (Array.isArray(allAlerts) ? allAlerts : []).filter((a) => {
      if (Number(apiField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) === 2) return false;
      const aTu = String(apiField(a, 'maTu', 'MaTu') || '').trim();
      const aTuyen = String(apiField(a, 'maTuyen', 'MaTuyen') || '').trim();
      const aDen = String(apiField(a, 'maDen', 'MaDen') || '').trim();
      return (aTu && cabIds.has(aTu)) || (aTuyen && routeIds.has(aTuyen)) || (aDen && lampIds.has(aDen));
    });

    areaState.area = area;
    areaState.cabinets = cabinets;
    areaState.routes = routes;
    areaState.lamps = lamps;
    areaState.alerts = alerts;
    areaState.cabinetById = new Map(cabinets.map((c) => [String(apiField(c, 'maTu', 'MaTu') || '').trim(), c]));
    areaState.routeById = new Map(routes.map((r) => [String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim(), r]));

    document.title = `Khu vực ${currentAreaId} - ${areaName} | SmartLight`;
    setText('areaDetailBreadcrumb', `${currentAreaId} – ${areaName}`);
    setText('areaDetailTitle', `${currentAreaId} – ${areaName}`);
    setText('areaDetailSummary', areaDesc || `Quản lý ${cabinets.length} tủ, ${routes.length} tuyến và ${lamps.length} điểm đèn.`);

    const onlineCabs = cabinets.filter((c) => Boolean(apiField(c, 'trangThaiKetNoi', 'TrangThaiKetNoi'))).length;
    const activeRoutes = routes.filter((r) => Number(apiField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length;
    const lampsOn = lamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length;
    const lampsFault = lamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3).length;

    const statusBadge = document.getElementById('areaStatusBadge');
    if (statusBadge) {
      if (alerts.length > 0 || lampsFault > 0) {
        statusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
        statusBadge.textContent = `${alerts.length} cảnh báo mở`;
      } else if (onlineCabs > 0) {
        statusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
        statusBadge.textContent = `${onlineCabs}/${cabinets.length} tủ Online`;
      } else {
        statusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200';
        statusBadge.textContent = cabinets.length ? 'Các tủ đang Offline' : 'Chưa có tủ';
      }
    }

    setText('areaStatCabinets', String(cabinets.length));
    setText('areaStatCabinetsOnline', String(onlineCabs));
    setText('areaStatCabinetsOffline', String(cabinets.length - onlineCabs));
    setText('areaStatRoutes', String(routes.length));
    setText('areaStatRoutesActive', String(activeRoutes));
    setText('areaStatRoutesInactive', String(routes.length - activeRoutes));
    setText('areaStatLamps', String(lamps.length));
    setText('areaStatLampsOn', String(lampsOn));
    setText('areaStatLampsFault', String(lampsFault));
    setText('areaStatAlerts', String(alerts.length));
    setText('areaStatAlertsSub', alerts.length ? `Có ${alerts.length} cảnh báo chưa xử lý` : 'Không có cảnh báo mở');

    setText('tabCountCabinets', String(cabinets.length));
    setText('tabCountRoutes', String(routes.length));
    setText('tabCountLamps', String(lamps.length));

    renderFilteredTables();
  } catch (error) {
    console.error('Lỗi tải chi tiết khu vực:', error);
    showToast(`Không tải được dữ liệu khu vực: ${error.message}`, 'error');
  }
}

const daysClock = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
function updateClock() {
  const now = new Date();
  const el = document.getElementById('liveClockDisplay');
  if (el) {
    el.textContent = `${daysClock[now.getDay()]}, ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN')}`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const rbac = typeof window.getCurrentRbacSession === 'function' ? window.getCurrentRbacSession() : null;
  const editBtn = document.getElementById('btnEditArea');
  if (editBtn && rbac && !rbac.role?.canWriteAreas) {
    editBtn.style.display = 'none';
  }

  document.getElementById('quickAreaSelect')?.addEventListener('change', (e) => {
    if (e.target.value) {
      window.location.href = `area-detail.html?id=${encodeURIComponent(e.target.value)}`;
    }
  });

  document.getElementById('btnRefreshAreaDetail')?.addEventListener('click', loadAreaDetails);

  editBtn?.addEventListener('click', () => {
    window.location.href = `areas.html?edit=${encodeURIComponent(currentAreaId)}`;
  });

  document.getElementById('btnExportReport')?.addEventListener('click', () => {
    const quote = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = [...document.querySelectorAll('main table')].flatMap((table) =>
      [...table.rows].map((row) => [...row.cells].map((cell) => quote(cell.textContent.trim())).join(','))
    );
    if (!rows.length) {
      showToast('Không có dữ liệu bảng để xuất.', 'error');
      return;
    }
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob(['\uFEFF', rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    link.href = url;
    link.download = `khu-vuc-${currentAreaId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Đã tải tệp CSV danh sách thiết bị khu vực.');
  });

  document.getElementById('areaEntityTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    document.querySelectorAll('.area-tab-btn').forEach((item) => {
      const selected = item === btn;
      item.className = selected
        ? 'area-tab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-primary text-white'
        : 'area-tab-btn px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200';
    });
    renderFilteredTables();
  });

  document.getElementById('searchDeviceInput')?.addEventListener('input', renderFilteredTables);

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadAreaDetails();
});
