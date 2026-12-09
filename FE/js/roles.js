/**
 * ============================================================================
 * SmartLight Municipal IoT - Role-Based Access Control (RBAC) Logic
 * File: js/roles.js
 * Đồng bộ trực tiếp với CSDL qua /api/VaiTroQuyenHan/ma-tran và /api/NguoiDung
 * ============================================================================
 */

const ROLE_META = {
  1: { icon: "admin_panel_settings", levelLabel: "Toàn quyền hệ thống", tag: "Quản trị" },
  2: { icon: "engineering", levelLabel: "Cấp tác nghiệp", tag: "Vận hành" },
  3: { icon: "handyman", levelLabel: "Hiện trường & Bảo trì", tag: "Hiện trường" }
};

// Cấu hình mặc định khớp seed dbSmartLight.sql (so khớp theo tên quyền để không phụ thuộc ID)
const DB_SEED_DEFAULTS = {
  2: {
    view: [
      "Quản lý khu vực",
      "Quản lý tủ chiếu sáng",
      "Quản lý tuyến chiếu sáng",
      "Quản lý điểm đèn",
      "Giám sát và cảnh báo",
      "Lịch vận hành",
      "Báo cáo thống kê",
      "Điều khiển thiết bị"
    ],
    update: [
      "Quản lý tủ chiếu sáng",
      "Quản lý tuyến chiếu sáng",
      "Quản lý điểm đèn",
      "Giám sát và cảnh báo",
      "Lịch vận hành",
      "Báo cáo thống kê",
      "Điều khiển thiết bị"
    ]
  },
  3: {
    view: [
      "Quản lý tủ chiếu sáng",
      "Quản lý tuyến chiếu sáng",
      "Quản lý điểm đèn",
      "Giám sát và cảnh báo"
    ],
    update: []
  }
};

function cloneDeep(obj) {
  return JSON.parse(JSON.stringify(obj));
}

document.addEventListener("DOMContentLoaded", () => {
  let rolesList = [];
  let savedRolesSnapshot = [];
  let usersList = [];
  let activeMaVaiTro = 2;

  const roleTabsContainer = document.getElementById("roleTabsContainer");
  const permTableBody = document.getElementById("permissionTableBody");
  const treeRoleBadge = document.getElementById("treeRoleBadge");
  const detailRoleBadge = document.getElementById("detailRoleBadge");
  const detailRoleLevel = document.getElementById("detailRoleLevel");
  const detailRoleDesc = document.getElementById("detailRoleDesc");
  const statGranted = document.getElementById("statGranted");
  const statRevoked = document.getElementById("statRevoked");
  const statTotal = document.getElementById("statTotal");
  const personnelCountBadge = document.getElementById("personnelCountBadge");
  const personnelListEl = document.getElementById("personnelList");

  const btnSelectAll = document.getElementById("btnSelectAll");
  const btnViewOnly = document.getElementById("btnViewOnly");
  const btnRestoreDefault = document.getElementById("btnRestoreDefault");
  const btnResetChanges = document.getElementById("btnResetChanges");
  const btnSaveChanges = document.getElementById("btnSaveChanges");
  const btnAddPersonnel = document.getElementById("btnAddPersonnel");

  const addPersonnelModal = document.getElementById("addPersonnelModal");
  const btnClosePersonnelModal = document.getElementById("btnClosePersonnelModal");
  const btnCancelPersonnelModal = document.getElementById("btnCancelPersonnelModal");
  const formAddPersonnel = document.getElementById("formAddPersonnel");
  const selectExistingUser = document.getElementById("selectExistingUser");
  const modalRoleNameLabel = document.getElementById("modalRoleNameLabel");

  const topSearchInput = document.getElementById("topSearchInput");
  const topbarLiveClock = document.getElementById("topbarLiveClock");
  const btnMarkAllRead = document.getElementById("btnMarkAllRead");
  const sidebar = document.getElementById("sidebar");
  const btnToggleMobileSidebar = document.getElementById("btnToggleMobileSidebar");
  const btnCloseSidebar = document.getElementById("btnCloseSidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const toastContainer = document.getElementById("toastContainer");

  function getActiveRole() {
    return rolesList.find((r) => r.maVaiTro === activeMaVaiTro) || rolesList[0] || null;
  }

  function getUsersByRole(maVaiTro) {
    return usersList.filter((u) => Number(u.maVaiTro) === Number(maVaiTro));
  }

  function getRoleMeta(maVaiTro) {
    return ROLE_META[Number(maVaiTro)] || { icon: "badge", levelLabel: "Vai trò hệ thống", tag: "Vai trò" };
  }

  function calculateRoleStats(role) {
    const list = Array.isArray(role?.quyenHan) ? role.quyenHan : [];
    const total = list.length;
    const granted = list.filter((q) => !!q.duocXem).length;
    return { granted, revoked: Math.max(0, total - granted), total };
  }

  async function loadRolesAndUsersFromApi() {
    if (!window.api || typeof window.api.get !== "function") {
      renderOfflineState("Chưa nạp cấu hình API để kết nối cơ sở dữ liệu.");
      return;
    }

    try {
      const [matrixData, usersData] = await Promise.all([
        window.api.get("/VaiTroQuyenHan/ma-tran"),
        window.api.get("/NguoiDung").catch(() => [])
      ]);

      if (!Array.isArray(matrixData) || matrixData.length === 0) {
        renderOfflineState("Cơ sở dữ liệu chưa có danh mục vai trò hoặc quyền hạn.");
        return;
      }

      usersList = Array.isArray(usersData) ? usersData : [];
      rolesList = matrixData
        .map((r) => ({
          maVaiTro: Number(r.maVaiTro),
          tenVaiTro: r.tenVaiTro || `Vai trò #${r.maVaiTro}`,
          moTa: r.moTa || "",
          soTaiKhoan: Number(r.soTaiKhoan || 0),
          quyenHan: (Array.isArray(r.quyenHan) ? r.quyenHan : []).map((q) => ({
            maQuyenHan: Number(q.maQuyenHan),
            tenQuyenHan: q.tenQuyenHan || "",
            moTa: q.moTa || "",
            duocXem: !!q.duocXem,
            duocCapNhat: !!q.duocCapNhat
          }))
        }))
        .sort((a, b) => a.maVaiTro - b.maVaiTro);

      savedRolesSnapshot = cloneDeep(rolesList);

      if (!rolesList.some((r) => r.maVaiTro === activeMaVaiTro)) {
        const op = rolesList.find((r) => r.maVaiTro === 2);
        activeMaVaiTro = op ? op.maVaiTro : rolesList[0].maVaiTro;
      }

      refreshAllUI();
    } catch (err) {
      console.error("[RBAC] Lỗi tải dữ liệu phân quyền từ API:", err);
      renderOfflineState(err?.message || "Không thể kết nối máy chủ Backend để tải dữ liệu phân quyền.");
    }
  }

  function renderOfflineState(message) {
    if (roleTabsContainer) {
      roleTabsContainer.innerHTML = `
        <div class="col-span-full p-5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 text-center font-medium">
          ${escapeHtml(message)}
        </div>
      `;
    }
    if (permTableBody) {
      permTableBody.innerHTML = `
        <tr>
          <td colspan="3" class="py-8 px-5 text-center text-xs text-rose-600">
            ${escapeHtml(message)}
          </td>
        </tr>
      `;
    }
    if (personnelListEl) {
      personnelListEl.innerHTML = `
        <div class="p-4 rounded-xl bg-surface-container-low text-center text-xs text-outline">
          Chưa tải được danh sách tài khoản từ CSDL.
        </div>
      `;
    }
  }

  function renderRoleTabs() {
    if (!roleTabsContainer) return;

    roleTabsContainer.innerHTML = rolesList
      .map((role) => {
        const isActive = role.maVaiTro === activeMaVaiTro;
        const stats = calculateRoleStats(role);
        const meta = getRoleMeta(role.maVaiTro);
        const roleUsers = getUsersByRole(role.maVaiTro);
        const userCount = usersList.length > 0 ? roleUsers.length : role.soTaiKhoan;

        const cardCls = isActive
          ? "role-tab-card cursor-pointer relative overflow-hidden bg-primary-fixed/40 border-2 border-primary-container rounded-2xl p-5 shadow-sm transition-all flex items-start justify-between"
          : "role-tab-card cursor-pointer relative overflow-hidden bg-surface-container-lowest border border-surface-container-high hover:border-primary/40 hover:bg-surface-container-low rounded-2xl p-5 shadow-xs transition-all flex items-start justify-between";
        const iconCls = isActive
          ? "w-12 h-12 rounded-xl bg-primary-container text-white flex items-center justify-center shadow-md shadow-primary-container/25 shrink-0"
          : "w-12 h-12 rounded-xl bg-surface-container text-on-surface-variant flex items-center justify-center shrink-0";
        const badgeCls = isActive
          ? "px-2.5 py-0.5 rounded-full bg-primary-container text-white text-[11px] font-bold tracking-wide"
          : "px-2.5 py-0.5 rounded-full bg-surface-container text-outline text-[11px] font-semibold";
        const badgeText = isActive ? "Đang xem" : meta.tag;
        const permWrapCls = isActive ? "text-primary flex items-center gap-1.5" : "text-outline flex items-center gap-1.5";
        const checkCls = isActive
          ? "w-6 h-6 rounded-full bg-primary-container text-white flex items-center justify-center shrink-0"
          : "w-6 h-6 rounded-full bg-surface-container text-transparent flex items-center justify-center shrink-0";

        return `
          <div class="${cardCls}" data-role-id="${role.maVaiTro}">
            <div class="flex items-start gap-4 min-w-0">
              <div class="${iconCls}">
                <span class="material-symbols-outlined text-[26px]">${meta.icon}</span>
              </div>
              <div class="flex flex-col min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-base font-bold text-on-surface">${escapeHtml(role.tenVaiTro)}</span>
                  <span class="${badgeCls}">${escapeHtml(badgeText)}</span>
                </div>
                <p class="text-xs text-on-surface-variant mt-1 line-clamp-2">${escapeHtml(role.moTa || meta.levelLabel)}</p>
                <div class="flex items-center gap-3 mt-3.5 text-xs font-semibold flex-wrap">
                  <span class="${permWrapCls}">
                    <span class="material-symbols-outlined text-[16px]">checklist</span>
                    <span>${stats.granted}/${stats.total} Quyền kích hoạt</span>
                  </span>
                  <span class="text-outline-variant font-bold">•</span>
                  <span class="text-on-surface-variant flex items-center gap-1.5">
                    <span class="material-symbols-outlined text-[16px]">group</span>
                    <span>${userCount} Tài khoản</span>
                  </span>
                </div>
              </div>
            </div>
            <div class="${checkCls}">
              <span class="material-symbols-outlined text-[16px] font-bold">check</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function canEditPermissions() {
    return typeof window.hasPermission === "function" ? window.hasPermission("users.manage") : true;
  }

  function renderPermissionTable() {
    const currentRole = getActiveRole();
    if (!currentRole || !permTableBody) return;

    const isAdmin = currentRole.maVaiTro === 1;
    const canManage = canEditPermissions();
    const isReadOnly = isAdmin || !canManage;
    if (treeRoleBadge) treeRoleBadge.textContent = currentRole.tenVaiTro;

    const query = (topSearchInput?.value || "").trim().toLowerCase();
    const list = currentRole.quyenHan.filter((q) => {
      if (!query) return true;
      return `${q.tenQuyenHan} ${q.moTa} ${q.maQuyenHan}`.toLowerCase().includes(query);
    });

    if (list.length === 0) {
      permTableBody.innerHTML = `
        <tr>
          <td colspan="3" class="py-8 px-5 text-center text-xs text-outline">
            Không tìm thấy quyền hạn phù hợp.
          </td>
        </tr>
      `;
    } else {
      permTableBody.innerHTML = list
        .map((q) => {
          const isEnabled = !!q.duocXem;
          const rowDimCls = isEnabled ? "" : "opacity-55 bg-slate-50/60";
          const iconCls = isEnabled ? "text-primary" : "text-outline";
          const titleCls = isEnabled ? "text-on-surface font-semibold" : "text-outline font-medium";
          const disabledAttr = isReadOnly ? "disabled" : "";
          const cbCursor = isReadOnly ? "cursor-not-allowed opacity-60" : "cursor-pointer";
          const updateCbExtra = !isEnabled && !isReadOnly ? "opacity-50" : "";

          return `
            <tr data-perm-id="${q.maQuyenHan}" class="hover:bg-surface-container-low transition-colors ${rowDimCls}">
              <td class="py-3 px-5">
                <div class="flex items-start gap-2.5">
                  <span class="material-symbols-outlined text-[18px] mt-0.5 ${iconCls}">verified_user</span>
                  <div class="flex flex-col">
                    <span class="text-xs ${titleCls}">${escapeHtml(q.tenQuyenHan)}</span>
                    <span class="text-[11px] text-outline mt-0.5">${escapeHtml(q.moTa || "")}</span>
                  </div>
                </div>
              </td>
              <td class="py-3 px-4 text-center">
                <input data-col="view" ${q.duocXem ? "checked" : ""} ${disabledAttr}
                  class="perm-checkbox w-4 h-4 rounded text-primary-container focus:ring-primary-container/20 border-outline-variant ${cbCursor}" type="checkbox">
              </td>
              <td class="py-3 px-4 text-center">
                <input data-col="update" ${q.duocCapNhat ? "checked" : ""} ${disabledAttr}
                  class="perm-checkbox w-4 h-4 rounded text-primary-container focus:ring-primary-container/20 border-outline-variant ${cbCursor} ${updateCbExtra}" type="checkbox">
              </td>
            </tr>
          `;
        })
        .join("");
    }

    [btnSelectAll, btnViewOnly, btnRestoreDefault, btnResetChanges, btnSaveChanges].forEach((btn) => {
      if (!btn) return;
      btn.disabled = isReadOnly;
      btn.classList.toggle("opacity-50", isReadOnly);
      btn.classList.toggle("cursor-not-allowed", isReadOnly);
    });
    if (btnAddPersonnel) {
      btnAddPersonnel.disabled = !canManage;
      btnAddPersonnel.classList.toggle("opacity-50", !canManage);
      btnAddPersonnel.classList.toggle("cursor-not-allowed", !canManage);
    }
  }

  function renderRightPanel() {
    const currentRole = getActiveRole();
    if (!currentRole) return;

    const meta = getRoleMeta(currentRole.maVaiTro);
    const stats = calculateRoleStats(currentRole);
    const roleUsers = getUsersByRole(currentRole.maVaiTro);

    if (detailRoleBadge) detailRoleBadge.textContent = currentRole.tenVaiTro;
    if (detailRoleLevel) detailRoleLevel.textContent = meta.levelLabel;
    if (detailRoleDesc) {
      detailRoleDesc.textContent =
        currentRole.maVaiTro === 1
          ? `${currentRole.moTa || "Quản trị viên"} — Vai trò Quản trị viên luôn giữ toàn quyền hệ thống mặc định (không thu hồi).`
          : (currentRole.moTa || meta.levelLabel);
    }

    if (statGranted) statGranted.textContent = stats.granted;
    if (statRevoked) statRevoked.textContent = stats.revoked;
    if (statTotal) statTotal.textContent = stats.total;
    if (personnelCountBadge) {
      personnelCountBadge.textContent = usersList.length > 0 ? roleUsers.length : currentRole.soTaiKhoan;
    }

    renderPersonnelList(roleUsers);
  }

  function renderPersonnelList(roleUsers) {
    if (!personnelListEl) return;

    if (!roleUsers || roleUsers.length === 0) {
      personnelListEl.innerHTML = `
        <div class="p-4 rounded-xl bg-surface-container-low text-center text-xs text-outline">
          Chưa có tài khoản nào thuộc vai trò này trong CSDL.
        </div>
      `;
      return;
    }

    const session = typeof window.getCurrentRbacSession === "function" ? window.getCurrentRbacSession().session : null;
    const selfId = String(session?.maNguoiDung || "").trim().toUpperCase();
    const avatarPalette = [
      "bg-primary-container text-white",
      "bg-primary-fixed text-primary",
      "bg-secondary-container text-on-secondary-container",
      "bg-surface-container text-on-surface-variant"
    ];

    personnelListEl.innerHTML = roleUsers
      .map((u, idx) => {
        const uid = String(u.maNguoiDung || "").trim();
        const hoTen = u.hoTen || u.tenDangNhap || uid;
        const username = u.tenDangNhap || "";
        const email = u.email || "";
        const active = Number(u.trangThaiTaiKhoan) === 1;
        const locked = Number(u.trangThaiTaiKhoan) === 2;
        const statusText = active ? "Hoạt động" : locked ? "Tạm khóa" : "Nghỉ";
        const dotClass = active ? "bg-emerald-500" : "bg-outline-variant";
        const statusBadgeClass = active
          ? "bg-emerald-50 text-emerald-700 font-bold"
          : locked
            ? "bg-rose-50 text-rose-600 font-bold"
            : "bg-surface-container text-outline font-semibold";
        const words = hoTen.split(/\s+/).filter(Boolean);
        const initials =
          words.length >= 2
            ? (words[words.length - 2][0] + words[words.length - 1][0]).toUpperCase()
            : hoTen.slice(0, 2).toUpperCase();
        const avatarCls = avatarPalette[idx % avatarPalette.length];
        const isSelfAdmin = selfId && uid.toUpperCase() === selfId && Number(u.maVaiTro) === 1;
        const disableRoleSelect = isSelfAdmin || !canEditPermissions();

        const roleOptions = rolesList
          .map((r) => `<option value="${r.maVaiTro}" ${Number(r.maVaiTro) === Number(u.maVaiTro) ? "selected" : ""}>${escapeHtml(r.tenVaiTro)}</option>`)
          .join("");

        return `
          <div class="flex flex-col gap-2.5 p-3 rounded-xl bg-surface-container-low border border-surface-container-high/60 hover:bg-surface-container/60 transition-colors" data-user-id="${escapeHtml(uid)}">
            <div class="flex items-start gap-3 min-w-0">
              <div class="relative shrink-0 mt-0.5">
                <div class="w-9 h-9 rounded-full ${avatarCls} flex items-center justify-center font-bold text-xs ring-2 ring-white shadow-xs">
                  ${escapeHtml(initials)}
                </div>
                <span class="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ${dotClass} ring-2 ring-white"></span>
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold text-on-surface truncate leading-tight" title="${escapeHtml(hoTen)}">${escapeHtml(hoTen)}</span>
                  <span class="px-2 py-0.5 rounded-md ${statusBadgeClass} text-[10px] leading-none whitespace-nowrap shrink-0">${escapeHtml(statusText)}</span>
                </div>
                <span class="text-[11px] text-primary font-mono font-semibold truncate block mt-1" title="${escapeHtml(username)} (${escapeHtml(uid)})">${escapeHtml(username)} (${escapeHtml(uid)})</span>
                ${email ? `<span class="text-[11px] text-outline truncate block mt-0.5" title="${escapeHtml(email)}">${escapeHtml(email)}</span>` : ""}
              </div>
            </div>
            <div class="flex items-center justify-between gap-2 pt-2 border-t border-surface-container-high/60">
              <span class="text-[11px] font-medium text-outline whitespace-nowrap shrink-0">Vai trò</span>
              <select
                class="js-user-role-select min-w-0 max-w-full rounded-lg border border-surface-container-high bg-white text-[11px] font-semibold text-on-surface ${disableRoleSelect ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}"
                data-user-id="${escapeHtml(uid)}"
                title="${isSelfAdmin ? "Không thể tự hạ vai trò tài khoản đang đăng nhập" : disableRoleSelect ? "Chế độ Chỉ xem — Không có quyền đổi vai trò" : "Đổi vai trò trong CSDL"}"
                ${disableRoleSelect ? "disabled" : ""}
              >
                ${roleOptions}
              </select>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function refreshAllUI() {
    renderRoleTabs();
    renderPermissionTable();
    renderRightPanel();
  }

  if (roleTabsContainer) {
    roleTabsContainer.addEventListener("click", (event) => {
      const card = event.target.closest("[data-role-id]");
      if (!card) return;
      const roleId = Number(card.getAttribute("data-role-id"));
      if (roleId && roleId !== activeMaVaiTro) {
        activeMaVaiTro = roleId;
        refreshAllUI();
      }
    });
  }

  if (permTableBody) {
    permTableBody.addEventListener("change", (event) => {
      const target = event.target;
      if (!target || target.tagName !== "INPUT" || target.type !== "checkbox") return;

      const currentRole = getActiveRole();
      if (!currentRole || currentRole.maVaiTro === 1) return;

      const row = target.closest("tr[data-perm-id]");
      const col = target.getAttribute("data-col");
      if (!row || !col) return;

      const permId = Number(row.getAttribute("data-perm-id"));
      const perm = currentRole.quyenHan.find((q) => q.maQuyenHan === permId);
      if (!perm) return;

      if (col === "view") {
        perm.duocXem = target.checked;
        if (!perm.duocXem) perm.duocCapNhat = false;
      } else if (col === "update") {
        perm.duocCapNhat = target.checked;
        if (perm.duocCapNhat) perm.duocXem = true;
      }

      refreshAllUI();
    });
  }

  if (btnSelectAll) {
    btnSelectAll.addEventListener("click", () => {
      const currentRole = getActiveRole();
      if (!currentRole || currentRole.maVaiTro === 1) return;
      currentRole.quyenHan.forEach((q) => {
        q.duocXem = true;
        q.duocCapNhat = true;
      });
      refreshAllUI();
      showToast(`Đã chọn tất cả ${currentRole.quyenHan.length} quyền cho vai trò ${currentRole.tenVaiTro}. Bấm "Lưu thay đổi" để cập nhật CSDL.`, "success");
    });
  }

  if (btnViewOnly) {
    btnViewOnly.addEventListener("click", () => {
      const currentRole = getActiveRole();
      if (!currentRole || currentRole.maVaiTro === 1) return;
      currentRole.quyenHan.forEach((q) => {
        q.duocXem = true;
        q.duocCapNhat = false;
      });
      refreshAllUI();
      showToast(`Đã thiết lập chế độ "Chỉ quyền xem" cho ${currentRole.tenVaiTro}. Bấm "Lưu thay đổi" để cập nhật CSDL.`, "success");
    });
  }

  if (btnRestoreDefault) {
    btnRestoreDefault.addEventListener("click", () => {
      const currentRole = getActiveRole();
      if (!currentRole || currentRole.maVaiTro === 1) return;
      const preset = DB_SEED_DEFAULTS[currentRole.maVaiTro];
      if (preset) {
        currentRole.quyenHan.forEach((q) => {
          const name = (q.tenQuyenHan || "").trim();
          q.duocXem = preset.view.includes(name);
          q.duocCapNhat = preset.update.includes(name);
        });
        refreshAllUI();
        showToast(`Đã đặt lại cấu hình mặc định cho ${currentRole.tenVaiTro}. Bấm "Lưu thay đổi" để ghi vào CSDL.`, "success");
      }
    });
  }

  if (btnResetChanges) {
    btnResetChanges.addEventListener("click", () => {
      const currentRole = getActiveRole();
      const snap = savedRolesSnapshot.find((r) => r.maVaiTro === currentRole?.maVaiTro);
      if (currentRole && snap) {
        currentRole.quyenHan = cloneDeep(snap.quyenHan);
        refreshAllUI();
        showToast(`Đã hoàn tác các thay đổi chưa lưu của ${currentRole.tenVaiTro}.`, "success");
      }
    });
  }

  if (btnSaveChanges) {
    btnSaveChanges.addEventListener("click", async () => {
      const currentRole = getActiveRole();
      if (!currentRole) return;
      if (currentRole.maVaiTro === 1) {
        showToast("Vai trò Quản trị viên luôn có toàn quyền hệ thống mặc định.", "warning");
        return;
      }

      const danhSachQuyen = currentRole.quyenHan
        .filter((q) => q.duocXem || q.duocCapNhat)
        .map((q) => ({
          maQuyenHan: q.maQuyenHan,
          tenQuyenHan: q.tenQuyenHan,
          duocXem: true,
          duocCapNhat: !!q.duocCapNhat
        }));

      btnSaveChanges.disabled = true;
      try {
        const res = await window.api.put(`/VaiTroQuyenHan/vai-tro/${currentRole.maVaiTro}`, { danhSachQuyen });
        showToast(res?.message || `Đã lưu phân quyền cho "${currentRole.tenVaiTro}" vào CSDL.`, "success");
        await loadRolesAndUsersFromApi();
      } catch (err) {
        showToast(err?.message || "Không thể lưu thay đổi phân quyền lên máy chủ.", "warning");
      } finally {
        btnSaveChanges.disabled = currentRole.maVaiTro === 1;
      }
    });
  }

  if (personnelListEl) {
    personnelListEl.addEventListener("change", async (event) => {
      const select = event.target.closest(".js-user-role-select");
      if (!select) return;
      const uid = select.getAttribute("data-user-id");
      const newRoleId = Number(select.value);
      if (!uid || !newRoleId) return;

      select.disabled = true;
      try {
        const res = await window.api.put(`/NguoiDung/${encodeURIComponent(uid)}/vai-tro`, { maVaiTro: newRoleId });
        showToast(res?.message || `Đã chuyển vai trò cho tài khoản ${uid}.`, "success");
        await loadRolesAndUsersFromApi();
      } catch (err) {
        showToast(err?.message || "Không thể đổi vai trò người dùng.", "warning");
        refreshAllUI();
      }
    });
  }

  function openAddPersonnelModal() {
    const currentRole = getActiveRole();
    if (!addPersonnelModal || !currentRole) return;
    if (modalRoleNameLabel) modalRoleNameLabel.textContent = currentRole.tenVaiTro;

    if (selectExistingUser) {
      const candidates = usersList.filter((u) => Number(u.maVaiTro) !== currentRole.maVaiTro);
      if (candidates.length === 0) {
        selectExistingUser.innerHTML = '<option value="">Tất cả tài khoản hiện có đã thuộc vai trò này</option>';
      } else {
        selectExistingUser.innerHTML = candidates
          .map((u) => `<option value="${escapeHtml(u.maNguoiDung)}">${escapeHtml(u.tenDangNhap)} — ${escapeHtml(u.hoTen)} (${escapeHtml(u.tenVaiTro || "")})</option>`)
          .join("");
      }
    }

    addPersonnelModal.classList.remove("hidden");
    addPersonnelModal.classList.add("flex");
  }

  function closeAddPersonnelModal() {
    if (!addPersonnelModal) return;
    addPersonnelModal.classList.add("hidden");
    addPersonnelModal.classList.remove("flex");
  }

  if (btnAddPersonnel) btnAddPersonnel.addEventListener("click", openAddPersonnelModal);
  if (btnClosePersonnelModal) btnClosePersonnelModal.addEventListener("click", closeAddPersonnelModal);
  if (btnCancelPersonnelModal) btnCancelPersonnelModal.addEventListener("click", closeAddPersonnelModal);
  if (addPersonnelModal) {
    addPersonnelModal.addEventListener("click", (event) => {
      if (event.target === addPersonnelModal) closeAddPersonnelModal();
    });
  }

  if (formAddPersonnel) {
    formAddPersonnel.addEventListener("submit", async (event) => {
      event.preventDefault();
      const currentRole = getActiveRole();
      const uid = selectExistingUser?.value;
      if (!currentRole || !uid) {
        closeAddPersonnelModal();
        return;
      }

      try {
        const res = await window.api.put(`/NguoiDung/${encodeURIComponent(uid)}/vai-tro`, { maVaiTro: currentRole.maVaiTro });
        showToast(res?.message || `Đã gán tài khoản ${uid} vào vai trò ${currentRole.tenVaiTro}.`, "success");
        closeAddPersonnelModal();
        await loadRolesAndUsersFromApi();
      } catch (err) {
        showToast(err?.message || "Không thể cập nhật vai trò cho tài khoản.", "warning");
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (topSearchInput) {
        topSearchInput.focus();
        topSearchInput.select();
      }
    } else if (event.key === "Escape") {
      closeAddPersonnelModal();
    }
  });

  if (topSearchInput) {
    topSearchInput.addEventListener("input", renderPermissionTable);
  }

  if (btnMarkAllRead) {
    btnMarkAllRead.addEventListener("click", (e) => {
      e.stopPropagation();
      const dot = document.querySelector(".notification-badge-dot");
      if (dot) dot.style.display = "none";
      document.querySelectorAll(".notification-item.unread").forEach((i) => i.classList.remove("unread"));
      const headerTitle = document.querySelector(".dropdown-header strong");
      if (headerTitle) headerTitle.textContent = "Thông báo mới (0)";
      showToast("Đã đánh dấu đọc tất cả thông báo", "success");
    });
  }

  function openMobileSidebar() {
    if (sidebar) sidebar.classList.add("open");
    if (sidebarBackdrop) sidebarBackdrop.classList.add("active");
  }

  function closeMobileSidebar() {
    if (sidebar) sidebar.classList.remove("open");
    if (sidebarBackdrop) sidebarBackdrop.classList.remove("active");
  }

  if (btnToggleMobileSidebar) btnToggleMobileSidebar.addEventListener("click", openMobileSidebar);
  if (btnCloseSidebar) btnCloseSidebar.addEventListener("click", closeMobileSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener("click", closeMobileSidebar);

  function startLiveClock() {
    if (!topbarLiveClock) return;
    const days = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    function tick() {
      const now = new Date();
      const dd = String(now.getDate()).padStart(2, "0");
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      topbarLiveClock.textContent = `${days[now.getDay()]}, ${dd}/${mm}/${now.getFullYear()}`;
    }
    tick();
    setInterval(tick, 1000);
  }

  function showToast(message, type = "success") {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    const iconSvg =
      type === "success"
        ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`
        : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
    toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
    toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
    );
  }

  startLiveClock();
  loadRolesAndUsersFromApi();
});
