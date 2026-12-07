/**
 * SmartLight Municipal IoT - User Management (users.html)
 * Kết nối 100% Backend API /NguoiDung và /KhuVuc; hỗ trợ cấp & đặt lại mật khẩu.
 */

document.addEventListener("DOMContentLoaded", () => {
  let usersList = [];
  let areasList = [];
  let activeUserId = null;
  let currentPage = 1;
  const pageSize = 10;

  const usersTableBody = document.getElementById("usersTableBody");
  const usersEmptyState = document.getElementById("usersEmptyState");
  const userTableSearchInput = document.getElementById("userTableSearchInput");
  const filterRoleSelect = document.getElementById("filterRoleSelect");
  const filterAreaSelect = document.getElementById("filterAreaSelect");
  const filterStatusSelect = document.getElementById("filterStatusSelect");
  const showingRangeText = document.getElementById("showingRangeText");
  const totalUsersCountText = document.getElementById("totalUsersCountText");
  const usersPagination = document.getElementById("usersPagination");
  const selectAllUsersCheckbox = document.getElementById("selectAllUsersCheckbox");

  const btnExportUsers = document.getElementById("btnExportUsers");
  const btnOpenAddUserModal = document.getElementById("btnOpenAddUserModal");
  const btnBulkUnlockUsers = document.getElementById("btnBulkUnlockUsers");
  const bulkUnlockBtnText = document.getElementById("bulkUnlockBtnText");
  const btnBulkLockUsers = document.getElementById("btnBulkLockUsers");
  const bulkLockBtnText = document.getElementById("bulkLockBtnText");

  const userDetailDrawer = document.getElementById("userDetailDrawer");
  const userDetailBackdrop = document.getElementById("userDetailBackdrop");
  const btnCloseUserDrawer = document.getElementById("btnCloseUserDrawer");
  const drawerFullName = document.getElementById("drawerFullName");
  const drawerRoleBadgeWrap = document.getElementById("drawerRoleBadgeWrap");
  const drawerUidText = document.getElementById("drawerUidText");
  const drawerStatusText = document.getElementById("drawerStatusText");
  const drawerUsername = document.getElementById("drawerUsername");
  const drawerAreaText = document.getElementById("drawerAreaText");
  const drawerPhone = document.getElementById("drawerPhone");
  const drawerEmail = document.getElementById("drawerEmail");
  const drawerCreatedAt = document.getElementById("drawerCreatedAt");
  const drawerLastLoginText = document.getElementById("drawerLastLoginText");
  const btnDrawerEditUser = document.getElementById("btnDrawerEditUser");
  const btnDrawerToggleLock = document.getElementById("btnDrawerToggleLock");
  const drawerLockIcon = document.getElementById("drawerLockIcon");
  const drawerLockText = document.getElementById("drawerLockText");

  const userFormModal = document.getElementById("userFormModal");
  const userModalTitle = document.getElementById("userModalTitle");
  const userModalIcon = document.getElementById("userModalIcon");
  const btnCloseUserModal = document.getElementById("btnCloseUserModal");
  const btnCancelUserModal = document.getElementById("btnCancelUserModal");
  const userAccountForm = document.getElementById("userAccountForm");
  const formUserId = document.getElementById("formUserId");
  const formUsername = document.getElementById("formUsername");
  const formUsernameHint = document.getElementById("formUsernameHint");
  const formFullName = document.getElementById("formFullName");
  const formPassword = document.getElementById("formPassword");
  const formPasswordLabel = document.getElementById("formPasswordLabel");
  const formPasswordHint = document.getElementById("formPasswordHint");
  const btnCopyPassword = document.getElementById("btnCopyPassword");
  const btnTogglePassword = document.getElementById("btnTogglePassword");
  const togglePasswordIcon = document.getElementById("togglePasswordIcon");
  const btnGenPassword = document.getElementById("btnGenPassword");
  const formPhone = document.getElementById("formPhone");
  const formEmail = document.getElementById("formEmail");
  const formRole = document.getElementById("formRole");
  const formKhuVuc = document.getElementById("formKhuVuc");
  const formAreaHint = document.getElementById("formAreaHint");
  const formStatus = document.getElementById("formStatus");
  const btnSubmitUserForm = document.getElementById("btnSubmitUserForm");

  const topSearchInput = document.getElementById("topSearchInput");
  const topbarLiveClock = document.getElementById("topbarLiveClock");
  const sidebar = document.getElementById("sidebar");
  const btnToggleMobileSidebar = document.getElementById("btnToggleMobileSidebar");
  const btnCloseSidebar = document.getElementById("btnCloseSidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const toastContainer = document.getElementById("toastContainer");

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function showToast(message, type = "success") {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, 4500);
  }

  function formatDateVi(val, withTime = false) {
    if (!val) return "—";
    const str = String(val);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00`) : new Date(str);
    if (Number.isNaN(d.getTime())) return "—";
    return withTime
      ? `${d.toLocaleDateString("vi-VN")} ${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
      : d.toLocaleDateString("vi-VN");
  }

  function roleBadgeHtml(role) {
    if (role === "Quản trị viên") {
      return '<span class="inline-flex items-center px-2.5 py-1 rounded-md bg-orange-50 text-orange-700 border border-orange-200/80 text-[11px] font-bold whitespace-nowrap">Quản trị viên</span>';
    }
    if (role === "Nhân viên vận hành") {
      return '<span class="inline-flex items-center px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-bold whitespace-nowrap">Nhân viên vận hành</span>';
    }
    return '<span class="inline-flex items-center px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-bold whitespace-nowrap">Nhân viên kỹ thuật</span>';
  }

  function statusBadgeHtml(status) {
    if (status === "Hoạt động") {
      return '<span class="inline-flex items-center px-2.5 py-1 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80 text-[11px] font-bold whitespace-nowrap">Hoạt động</span>';
    }
    return '<span class="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 text-amber-700 border border-amber-200/80 text-[11px] font-bold whitespace-nowrap">Tạm khóa</span>';
  }

  function populateAreaOptions() {
    if (formKhuVuc) {
      formKhuVuc.replaceChildren(new Option("Toàn hệ thống", ""));
      areasList.forEach((a) => {
        const id = String(a.maKhuVuc ?? a.MaKhuVuc ?? "").trim();
        const name = String(a.tenPhuongXa ?? a.TenPhuongXa ?? id);
        if (id) formKhuVuc.add(new Option(`${id} – ${name}`, id));
      });
    }

    if (filterAreaSelect) {
      const prevVal = filterAreaSelect.value || "all";
      filterAreaSelect.replaceChildren(
        new Option("Tất cả khu vực", "all"),
        new Option("Toàn hệ thống", "__GLOBAL__")
      );
      areasList.forEach((a) => {
        const id = String(a.maKhuVuc ?? a.MaKhuVuc ?? "").trim();
        const name = String(a.tenPhuongXa ?? a.TenPhuongXa ?? id);
        if (id) filterAreaSelect.add(new Option(`${id} – ${name}`, id));
      });
      if ([...filterAreaSelect.options].some((o) => o.value === prevVal)) {
        filterAreaSelect.value = prevVal;
      }
    }
  }

  function syncRoleAreaConstraint() {
    if (!formRole || !formKhuVuc) return;
    const isAdmin = formRole.value === "Quản trị viên";
    if (isAdmin) {
      formKhuVuc.value = "";
      formKhuVuc.disabled = true;
      formAreaHint?.classList.remove("hidden");
    } else {
      formKhuVuc.disabled = false;
      formAreaHint?.classList.add("hidden");
    }
  }

  async function loadUsersFromApi() {
    if (!window.api) {
      if (usersTableBody) {
        usersTableBody.innerHTML = '<tr><td colspan="11" class="py-10 text-center text-rose-600 text-xs">Chưa nạp API client.</td></tr>';
      }
      return;
    }

    try {
      const [usersData, areasData] = await Promise.all([
        window.api.get("/NguoiDung"),
        window.api.get("/KhuVuc").catch(() => [])
      ]);

      areasList = (Array.isArray(areasData) ? areasData : []).filter((a) => !(a.daXoa ?? a.DaXoa));
      const areaMap = new Map(areasList.map((a) => [
        String(a.maKhuVuc ?? a.MaKhuVuc ?? "").trim(),
        String(a.tenPhuongXa ?? a.TenPhuongXa ?? "").trim()
      ]));
      populateAreaOptions();

      const roleMap = { 1: "Quản trị viên", 2: "Nhân viên vận hành", 3: "Nhân viên kỹ thuật" };

      usersList = (Array.isArray(usersData) ? usersData : []).map((u) => {
        const id = String(u.maNguoiDung || "").trim();
        const maVaiTro = Number(u.maVaiTro || 2);
        const role = u.tenVaiTro || roleMap[maVaiTro] || "Nhân viên vận hành";
        const areaId = String(u.maKhuVuc || "").trim();
        const areaLabel = areaId ? (areaMap.get(areaId) || areaId) : "Toàn hệ thống";
        const areaName = areaId ? `${areaId} – ${areaLabel}` : "Toàn hệ thống";

        return {
          id,
          username: u.tenDangNhap || "",
          fullName: u.hoTen || "",
          role,
          maVaiTro,
          areaId,
          areaLabel,
          areaName,
          phone: u.soDienThoai || "",
          email: u.email || "",
          status: Number(u.trangThaiTaiKhoan) === 1 ? "Hoạt động" : "Tạm khóa",
          createdDate: formatDateVi(u.ngayTao, false),
          createdDateTime: formatDateVi(u.ngayTao, true),
          lastLoginText: u.lanDangNhapCuoi ? formatDateVi(u.lanDangNhapCuoi, true) : "Chưa đăng nhập",
          selected: false
        };
      });

      if (!activeUserId && usersList.length) activeUserId = usersList[0].id;
      renderUsersTable();
      if (activeUserId) {
        const active = usersList.find((u) => u.id === activeUserId);
        if (active) populateUserDrawer(active);
      }
    } catch (err) {
      if (usersTableBody) {
        usersTableBody.innerHTML = `<tr><td colspan="11" class="py-10 text-center text-rose-600 text-xs">Không tải được danh sách người dùng: ${escapeHtml(err.message)}</td></tr>`;
      }
      showToast(`Không tải được danh sách người dùng: ${err.message}`, "warning");
    }
  }

  function getFilteredUsers() {
    const q1 = (userTableSearchInput?.value || "").trim().toLowerCase();
    const q2 = (topSearchInput?.value || "").trim().toLowerCase();
    const query = q1 || q2;
    const roleFilter = filterRoleSelect?.value || "all";
    const areaFilter = filterAreaSelect?.value || "all";
    const statusFilter = filterStatusSelect?.value || "all";

    return usersList.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (areaFilter === "__GLOBAL__" && u.areaId) return false;
      if (areaFilter !== "all" && areaFilter !== "__GLOBAL__" && u.areaId !== areaFilter) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!query) return true;
      return `${u.id} ${u.username} ${u.fullName} ${u.phone} ${u.email} ${u.role} ${u.areaName}`.toLowerCase().includes(query);
    });
  }

  function renderPagination(totalPages) {
    if (!usersPagination) return;
    if (totalPages <= 1) {
      usersPagination.innerHTML = "";
      return;
    }
    const buttons = [];
    for (let p = 1; p <= totalPages; p++) {
      const cls = p === currentPage
        ? "page-btn w-8 h-8 rounded-lg bg-primary-container text-white font-bold text-xs flex items-center justify-center"
        : "page-btn w-8 h-8 rounded-lg border border-surface-container-high bg-white text-on-surface-variant hover:bg-surface-container-low font-semibold text-xs flex items-center justify-center";
      buttons.push(`<button type="button" data-page="${p}" class="${cls}">${p}</button>`);
    }
    usersPagination.innerHTML = buttons.join("");
  }

  function getCurrentPageItems() {
    const filtered = getFilteredUsers();
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    const startIdx = (currentPage - 1) * pageSize;
    return { filtered, totalPages, startIdx, pageItems: filtered.slice(startIdx, startIdx + pageSize) };
  }

  function syncSelectAllCheckbox(pageItems) {
    if (!selectAllUsersCheckbox) return;
    if (!pageItems.length) {
      selectAllUsersCheckbox.checked = false;
      selectAllUsersCheckbox.indeterminate = false;
      return;
    }
    const checkedCount = pageItems.filter((u) => u.selected).length;
    selectAllUsersCheckbox.checked = checkedCount === pageItems.length;
    selectAllUsersCheckbox.indeterminate = checkedCount > 0 && checkedCount < pageItems.length;
  }

  function renderUsersTable() {
    if (!usersTableBody) return;
    const { filtered, totalPages, startIdx, pageItems } = getCurrentPageItems();

    if (filtered.length === 0) {
      usersTableBody.innerHTML = "";
      usersEmptyState?.classList.remove("hidden");
      if (showingRangeText) showingRangeText.textContent = "0 - 0";
      if (totalUsersCountText) totalUsersCountText.textContent = "0";
      renderPagination(0);
      syncSelectAllCheckbox([]);
      updateBulkLockButtonLabel();
      return;
    }

    usersEmptyState?.classList.add("hidden");
    if (showingRangeText) showingRangeText.textContent = `${startIdx + 1} - ${startIdx + pageItems.length}`;
    if (totalUsersCountText) totalUsersCountText.textContent = String(filtered.length);
    renderPagination(totalPages);

    usersTableBody.innerHTML = pageItems.map((u, idx) => {
      const stt = startIdx + idx + 1;
      const isActiveRow = u.id === activeUserId;
      const areaBadge = u.areaId
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold whitespace-nowrap">${escapeHtml(u.areaLabel)}</span>`
        : `<span class="text-outline text-[11px] font-medium whitespace-nowrap">Toàn hệ thống</span>`;
      return `
        <tr class="user-table-row hover:bg-surface-container-low/80 ${isActiveRow ? "is-active" : ""}" data-user-id="${escapeHtml(u.id)}">
          <td class="py-3.5 px-4 text-center font-semibold text-outline">${stt}</td>
          <td class="py-3.5 px-4 font-mono font-bold text-on-surface whitespace-nowrap">${escapeHtml(u.username)}</td>
          <td class="py-3.5 px-4">
            <div class="flex flex-col min-w-0">
              <span class="font-bold text-on-surface leading-snug whitespace-nowrap">${escapeHtml(u.fullName)}</span>
              <span class="font-mono text-[10.5px] text-outline mt-0.5">${escapeHtml(u.id)}</span>
            </div>
          </td>
          <td class="py-3.5 px-4">${roleBadgeHtml(u.role)}</td>
          <td class="py-3.5 px-4">${areaBadge}</td>
          <td class="py-3.5 px-4 font-mono text-on-surface-variant font-medium whitespace-nowrap">${escapeHtml(u.phone)}</td>
          <td class="py-3.5 px-4 text-on-surface-variant">${escapeHtml(u.email)}</td>
          <td class="py-3.5 px-4 text-center">${statusBadgeHtml(u.status)}</td>
          <td class="py-3.5 px-4 text-center font-mono text-outline whitespace-nowrap">${escapeHtml(u.createdDate)}</td>
          <td class="py-3.5 px-4 text-center" data-stop-drawer="true">
            <input type="checkbox" class="user-row-checkbox w-4 h-4 rounded border-outline-variant cursor-pointer" data-user-id="${escapeHtml(u.id)}" ${u.selected ? "checked" : ""} aria-label="Chọn ${escapeHtml(u.fullName)}">
          </td>
          <td class="py-3.5 px-4 text-center">
            <button type="button" class="btn-view-user w-8 h-8 rounded-lg text-outline hover:text-primary hover:bg-primary-fixed/50 inline-flex items-center justify-center transition" data-user-id="${escapeHtml(u.id)}" title="Xem chi tiết">
              <span class="material-symbols-outlined text-[18px]">visibility</span>
            </button>
          </td>
        </tr>
      `;
    }).join("");

    syncSelectAllCheckbox(pageItems);
    updateBulkLockButtonLabel();
  }

  function updateBulkLockButtonLabel() {
    const selected = usersList.filter((u) => u.selected);
    const lockableCount = selected.filter((u) => u.status === "Hoạt động" && !isCurrentAdminSelf(u)).length;
    const unlockableCount = selected.filter((u) => u.status !== "Hoạt động").length;

    if (bulkLockBtnText) {
      bulkLockBtnText.textContent = lockableCount > 0 ? `Khóa tài khoản (${lockableCount})` : "Khóa tài khoản";
    }
    if (btnBulkUnlockUsers && bulkUnlockBtnText) {
      if (unlockableCount > 0) {
        btnBulkUnlockUsers.classList.remove("hidden");
        bulkUnlockBtnText.textContent = `Mở khóa (${unlockableCount})`;
      } else {
        btnBulkUnlockUsers.classList.add("hidden");
        bulkUnlockBtnText.textContent = "Mở khóa";
      }
    }
  }

  function populateUserDrawer(user) {
    if (!user) return;
    if (drawerFullName) drawerFullName.textContent = user.fullName;
    if (drawerRoleBadgeWrap) drawerRoleBadgeWrap.innerHTML = roleBadgeHtml(user.role);
    if (drawerUidText) drawerUidText.textContent = `Mã: ${user.id}`;
    if (drawerStatusText) {
      drawerStatusText.innerHTML = statusBadgeHtml(user.status);
    }
    if (drawerUsername) drawerUsername.textContent = user.username;
    if (drawerAreaText) drawerAreaText.textContent = user.areaName;
    if (drawerPhone) drawerPhone.textContent = user.phone;
    if (drawerEmail) drawerEmail.textContent = user.email;
    if (drawerCreatedAt) drawerCreatedAt.textContent = user.createdDateTime;
    if (drawerLastLoginText) drawerLastLoginText.textContent = user.lastLoginText;

    if (btnDrawerToggleLock && drawerLockIcon && drawerLockText) {
      if (user.status === "Hoạt động") {
        btnDrawerToggleLock.className = "w-full py-2.5 px-4 rounded-xl bg-orange-50 border border-orange-200/80 text-orange-800 hover:bg-orange-100 text-xs font-bold flex items-center justify-center gap-2 transition-all";
        drawerLockIcon.textContent = "lock";
        drawerLockText.textContent = "Khóa tài khoản";
      } else {
        btnDrawerToggleLock.className = "w-full py-2.5 px-4 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 hover:bg-emerald-100 text-xs font-bold flex items-center justify-center gap-2 transition-all";
        drawerLockIcon.textContent = "lock_open";
        drawerLockText.textContent = "Mở khóa tài khoản";
      }
    }
  }

  function openUserDrawer(userId) {
    const user = usersList.find((u) => u.id === userId);
    if (!user) return;
    activeUserId = user.id;
    renderUsersTable();
    populateUserDrawer(user);
    userDetailBackdrop?.classList.remove("hidden");
    userDetailDrawer?.classList.add("is-open");
  }

  function closeUserDrawer() {
    userDetailDrawer?.classList.remove("is-open");
    userDetailBackdrop?.classList.add("hidden");
  }

  btnCloseUserDrawer?.addEventListener("click", closeUserDrawer);
  userDetailBackdrop?.addEventListener("click", closeUserDrawer);

  usersTableBody?.addEventListener("click", (event) => {
    if (event.target.closest("[data-stop-drawer]")) return;
    const row = event.target.closest("tr[data-user-id]");
    if (!row) return;
    openUserDrawer(row.getAttribute("data-user-id"));
  });

  usersTableBody?.addEventListener("change", (event) => {
    const cb = event.target.closest("input.user-row-checkbox");
    if (!cb) return;
    const user = usersList.find((u) => u.id === cb.getAttribute("data-user-id"));
    if (user) {
      user.selected = cb.checked;
      const { pageItems } = getCurrentPageItems();
      syncSelectAllCheckbox(pageItems);
      updateBulkLockButtonLabel();
    }
  });

  selectAllUsersCheckbox?.addEventListener("change", () => {
    const { pageItems } = getCurrentPageItems();
    const targetChecked = selectAllUsersCheckbox.checked;
    pageItems.forEach((u) => {
      u.selected = targetChecked;
    });
    renderUsersTable();
  });

  function isCurrentAdminSelf(user) {
    if (!user) return false;
    try {
      const s = JSON.parse(sessionStorage.getItem("smartlight_user_session") || "{}");
      if (s.maNguoiDung && s.maNguoiDung.trim() === user.id) return true;
      if (s.username && s.username.toLowerCase() === user.username.toLowerCase()) return true;
    } catch (_) {}
    return false;
  }

  function mapRoleNameToId(roleName) {
    if (roleName === "Quản trị viên") return 1;
    if (roleName === "Nhân viên kỹ thuật") return 3;
    return 2;
  }

  btnDrawerToggleLock?.addEventListener("click", async () => {
    const user = usersList.find((u) => u.id === activeUserId);
    if (!user) return;
    if (user.status === "Hoạt động" && isCurrentAdminSelf(user)) {
      showToast("Không được phép tự khóa tài khoản đang đăng nhập.", "warning");
      return;
    }

    const nextStatusCode = user.status === "Hoạt động" ? 2 : 1;
    const confirmMsg = nextStatusCode === 2
      ? `Xác nhận tạm khóa tài khoản "${user.username}" (${user.fullName})?\nPhiên đăng nhập hiện tại của người dùng này sẽ bị thu hồi ngay.`
      : `Xác nhận mở khóa tài khoản "${user.username}" (${user.fullName})?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await window.api.put(`/NguoiDung/${encodeURIComponent(user.id)}/trang-thai`, {
        trangThaiTaiKhoan: nextStatusCode
      });
      showToast(nextStatusCode === 2 ? `Đã tạm khóa "${user.username}".` : `Đã mở khóa "${user.username}".`, nextStatusCode === 2 ? "warning" : "success");
      await loadUsersFromApi();
    } catch (err) {
      showToast(err.message || "Không thể thay đổi trạng thái tài khoản.", "warning");
    }
  });

  btnDrawerEditUser?.addEventListener("click", () => {
    const user = usersList.find((u) => u.id === activeUserId);
    if (user) openUserFormModal(user);
  });

  function generateRandomPassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$";
    let pw = "SL@";
    for (let i = 0; i < 7; i++) {
      pw += chars[Math.floor(Math.random() * chars.length)];
    }
    return pw;
  }

  function openUserFormModal(editUser = null) {
    if (!userFormModal) return;

    if (formPassword) {
      formPassword.type = "password";
      if (togglePasswordIcon) togglePasswordIcon.textContent = "visibility";
    }

    if (editUser) {
      const isSelf = isCurrentAdminSelf(editUser);
      if (userModalTitle) userModalTitle.textContent = `Cập nhật người dùng ${editUser.id}`;
      if (userModalIcon) userModalIcon.textContent = "edit_square";
      if (formUserId) formUserId.value = editUser.id;
      if (formUsername) {
        formUsername.value = editUser.username;
        formUsername.disabled = true;
      }
      formUsernameHint?.classList.remove("hidden");
      if (formFullName) formFullName.value = editUser.fullName;
      if (formPhone) formPhone.value = editUser.phone;
      if (formEmail) formEmail.value = editUser.email;
      if (formRole) {
        formRole.value = editUser.role;
        formRole.disabled = isSelf;
      }
      if (formKhuVuc) formKhuVuc.value = editUser.areaId || "";
      if (formStatus) {
        formStatus.value = editUser.status;
        formStatus.disabled = isSelf;
      }
      if (formPassword) {
        formPassword.value = "";
        formPassword.required = false;
        formPassword.placeholder = "Để trống nếu giữ mật khẩu hiện tại";
      }
      if (formPasswordLabel) formPasswordLabel.textContent = "Đặt lại mật khẩu mới (tùy chọn)";
      if (formPasswordHint) formPasswordHint.textContent = "Chỉ nhập nếu bạn muốn cấp lại mật khẩu mới cho người dùng.";
    } else {
      if (userModalTitle) userModalTitle.textContent = "Thêm người dùng mới";
      if (userModalIcon) userModalIcon.textContent = "person_add";
      userAccountForm?.reset();
      if (formUserId) formUserId.value = "";
      if (formUsername) formUsername.disabled = false;
      formUsernameHint?.classList.add("hidden");
      if (formRole) formRole.disabled = false;
      if (formStatus) formStatus.disabled = false;
      if (formPassword) {
        formPassword.required = true;
        formPassword.placeholder = "Nhập mật khẩu cấp cho tài khoản (tối thiểu 6 ký tự)";
      }
      if (formPasswordLabel) formPasswordLabel.textContent = "Mật khẩu cấp cho tài khoản *";
      if (formPasswordHint) formPasswordHint.textContent = "Bắt buộc nhập để người dùng có thể đăng nhập vào hệ thống.";
    }

    syncRoleAreaConstraint();
    userFormModal.classList.remove("hidden");
    userFormModal.classList.add("flex");
    (editUser ? formFullName : formUsername)?.focus();
  }

  function closeUserFormModal() {
    userFormModal?.classList.add("hidden");
    userFormModal?.classList.remove("flex");
  }

  formRole?.addEventListener("change", syncRoleAreaConstraint);

  btnCopyPassword?.addEventListener("click", async () => {
    const val = (formPassword?.value || "").trim();
    if (!val) {
      showToast("Chưa có mật khẩu để sao chép.", "warning");
      return;
    }
    try {
      await navigator.clipboard.writeText(val);
      showToast("Đã sao chép mật khẩu vào bộ nhớ tạm.", "success");
    } catch (_) {
      showToast("Trình duyệt không cho phép sao chép tự động.", "warning");
    }
  });

  btnTogglePassword?.addEventListener("click", () => {
    if (!formPassword) return;
    const isHidden = formPassword.type === "password";
    formPassword.type = isHidden ? "text" : "password";
    if (togglePasswordIcon) togglePasswordIcon.textContent = isHidden ? "visibility_off" : "visibility";
  });

  btnGenPassword?.addEventListener("click", () => {
    if (!formPassword) return;
    formPassword.value = generateRandomPassword();
    formPassword.type = "text";
    if (togglePasswordIcon) togglePasswordIcon.textContent = "visibility_off";
  });

  btnOpenAddUserModal?.addEventListener("click", () => openUserFormModal(null));
  btnCloseUserModal?.addEventListener("click", closeUserFormModal);
  btnCancelUserModal?.addEventListener("click", closeUserFormModal);
  userFormModal?.addEventListener("click", (e) => {
    if (e.target === userFormModal) closeUserFormModal();
  });

  userAccountForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const idVal = (formUserId?.value || "").trim();
    const usernameVal = (formUsername?.value || "").trim();
    const fullNameVal = (formFullName?.value || "").trim();
    const passwordVal = (formPassword?.value || "").trim();
    const phoneVal = (formPhone?.value || "").replace(/\D/g, "");
    const emailVal = (formEmail?.value || "").trim();
    const roleVal = formRole?.value || "Nhân viên vận hành";
    const areaVal = roleVal === "Quản trị viên" ? "" : (formKhuVuc?.value || "");
    const statusVal = formStatus?.value || "Hoạt động";

    if (!usernameVal || !fullNameVal || !emailVal || !phoneVal) {
      showToast("Vui lòng nhập đầy đủ tên đăng nhập, họ tên, SĐT và email.", "warning");
      return;
    }
    if (!idVal && !/^[a-zA-Z0-9._-]{3,50}$/.test(usernameVal)) {
      showToast("Tên đăng nhập dài 3–50 ký tự, chỉ gồm chữ không dấu, số và ký tự (., _, -).", "warning");
      formUsername?.focus();
      return;
    }
    if (!/^0\d{9,10}$/.test(phoneVal)) {
      showToast("Số điện thoại phải gồm 10–11 chữ số và bắt đầu bằng số 0.", "warning");
      formPhone?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      showToast("Địa chỉ email không đúng định dạng hợp lệ.", "warning");
      formEmail?.focus();
      return;
    }
    if (!idVal && passwordVal.length < 6) {
      showToast("Khi tạo tài khoản mới phải nhập mật khẩu tối thiểu 6 ký tự.", "warning");
      formPassword?.focus();
      return;
    }
    if (idVal && passwordVal && passwordVal.length < 6) {
      showToast("Mật khẩu mới phải có ít nhất 6 ký tự.", "warning");
      formPassword?.focus();
      return;
    }

    const maVaiTro = mapRoleNameToId(roleVal);
    const trangThaiTaiKhoan = statusVal === "Hoạt động" ? 1 : 2;

    if (btnSubmitUserForm) btnSubmitUserForm.disabled = true;
    try {
      if (idVal) {
        const existing = usersList.find((u) => u.id === idVal);
        const isSelf = existing && isCurrentAdminSelf(existing);
        if (isSelf) {
          if (roleVal !== "Quản trị viên") {
            showToast("Quản trị viên không được tự hạ vai trò của chính mình.", "warning");
            return;
          }
          if (statusVal !== "Hoạt động") {
            showToast("Quản trị viên không được tự khóa tài khoản đang đăng nhập.", "warning");
            return;
          }
        }

        const body = {
          hoTen: fullNameVal,
          soDienThoai: phoneVal,
          email: emailVal,
          maVaiTro,
          tenVaiTro: roleVal,
          trangThaiTaiKhoan,
          maKhuVuc: areaVal
        };
        if (passwordVal) body.matKhau = passwordVal;

        await window.api.put(`/NguoiDung/${encodeURIComponent(idVal)}`, body);

        if (isSelf) {
          try {
            const rawSession = sessionStorage.getItem("smartlight_user_session");
            if (rawSession) {
              const s = JSON.parse(rawSession);
              s.fullName = fullNameVal;
              s.email = emailVal;
              sessionStorage.setItem("smartlight_user_session", JSON.stringify(s));
              window.syncHeaderUserInfo?.();
            }
          } catch (_) {}
        }

        closeUserFormModal();
        showToast(
          passwordVal
            ? `Đã cập nhật "${fullNameVal}" và đặt lại mật khẩu mới.`
            : `Đã cập nhật thông tin "${fullNameVal}".`,
          "success"
        );
        await loadUsersFromApi();
        openUserDrawer(idVal);
      } else {
        const created = await window.api.post("/NguoiDung", {
          tenDangNhap: usernameVal,
          matKhau: passwordVal,
          hoTen: fullNameVal,
          soDienThoai: phoneVal,
          email: emailVal,
          maVaiTro,
          tenVaiTro: roleVal,
          trangThaiTaiKhoan,
          maKhuVuc: areaVal || null
        });

        const newId = String(created?.maNguoiDung || "").trim();
        closeUserFormModal();
        await loadUsersFromApi();
        if (newId) openUserDrawer(newId);
        showToast(`Đã tạo tài khoản "${usernameVal}" thành công.`, "success");
      }
    } catch (err) {
      showToast(err.message || "Không thể lưu thông tin người dùng.", "warning");
    } finally {
      if (btnSubmitUserForm) btnSubmitUserForm.disabled = false;
    }
  });

  async function applyBulkAccountStatus(targetStatusCode) {
    const selected = usersList.filter((u) => u.selected);
    if (!selected.length) {
      showToast("Vui lòng chọn ít nhất 1 tài khoản trong cột Chọn.", "warning");
      return;
    }

    const targets = targetStatusCode === 2
      ? selected.filter((u) => u.status === "Hoạt động" && !isCurrentAdminSelf(u))
      : selected.filter((u) => u.status !== "Hoạt động");

    if (!targets.length) {
      showToast(
        targetStatusCode === 2
          ? "Không có tài khoản hợp lệ để khóa (bỏ qua tài khoản đang đăng nhập hoặc đã khóa)."
          : "Các tài khoản đã chọn đều đang ở trạng thái Hoạt động.",
        "warning"
      );
      return;
    }

    const actionWord = targetStatusCode === 2 ? "tạm khóa" : "mở khóa";
    const namesPreview = targets.slice(0, 4).map((u) => u.username).join(", ") + (targets.length > 4 ? ` (+${targets.length - 4})` : "");
    if (!window.confirm(`Xác nhận ${actionWord} ${targets.length} tài khoản (${namesPreview})?`)) {
      return;
    }

    let okCount = 0;
    let firstErr = "";
    for (const u of targets) {
      try {
        await window.api.put(`/NguoiDung/${encodeURIComponent(u.id)}/trang-thai`, { trangThaiTaiKhoan: targetStatusCode });
        okCount++;
      } catch (err) {
        if (!firstErr) firstErr = err.message || "";
      }
    }

    if (okCount > 0) {
      showToast(`Đã ${actionWord} ${okCount}/${targets.length} tài khoản.`, targetStatusCode === 2 ? "warning" : "success");
    } else if (firstErr) {
      showToast(firstErr, "warning");
    }
    await loadUsersFromApi();
  }

  btnBulkLockUsers?.addEventListener("click", () => applyBulkAccountStatus(2));
  btnBulkUnlockUsers?.addEventListener("click", () => applyBulkAccountStatus(1));

  btnExportUsers?.addEventListener("click", () => {
    const filtered = getFilteredUsers();
    const headers = ["STT", "Mã", "Tên đăng nhập", "Họ tên", "Vai trò", "Khu vực", "Số điện thoại", "Email", "Trạng thái", "Ngày tạo"];
    const rows = filtered.map((u, i) => [
      i + 1, u.id, u.username, `"${u.fullName}"`, `"${u.role}"`, `"${u.areaName}"`, `"${u.phone}"`, u.email, `"${u.status}"`, u.createdDate
    ]);
    const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Danh_sach_nguoi_dung_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  [userTableSearchInput, topSearchInput].forEach((el) => {
    el?.addEventListener("input", () => { currentPage = 1; renderUsersTable(); });
  });
  [filterRoleSelect, filterAreaSelect, filterStatusSelect].forEach((el) => {
    el?.addEventListener("change", () => { currentPage = 1; renderUsersTable(); });
  });

  usersPagination?.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-page]");
    if (!btn) return;
    currentPage = parseInt(btn.getAttribute("data-page"), 10) || 1;
    renderUsersTable();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeUserFormModal();
      closeUserDrawer();
    }
  });

  const openMobile = () => { sidebar?.classList.add("open"); sidebarBackdrop?.classList.add("active"); };
  const closeMobile = () => { sidebar?.classList.remove("open"); sidebarBackdrop?.classList.remove("active"); };
  btnToggleMobileSidebar?.addEventListener("click", openMobile);
  btnCloseSidebar?.addEventListener("click", closeMobile);
  sidebarBackdrop?.addEventListener("click", closeMobile);

  if (topbarLiveClock) {
    const days = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    const tick = () => {
      const now = new Date();
      topbarLiveClock.textContent = `${days[now.getDay()]}, ${now.toLocaleDateString("vi-VN")} ${now.toLocaleTimeString("vi-VN")}`;
    };
    tick();
    setInterval(tick, 1000);
  }

  loadUsersFromApi();
});
