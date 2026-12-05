/**
 * SmartLight Municipal IoT - Routes Management Logic (routes.html)
 * Hiển thị danh sách tuyến chiếu sáng từ API (gọn giống Khu vực / Tủ chiếu sáng).
 */

let routesData = [];
let areasList = [];
let cabinetsList = [];
let editingRouteId = null;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

function readField(item, camel, pascal) {
  return item?.[camel] ?? item?.[pascal];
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

function canEditRoutes() {
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.role?.canWriteDevices);
  }
  return true;
}

function populateSelectOptions() {
  const areaSelect = document.getElementById('filterAreaSelect');
  const cabFilterSelect = document.getElementById('filterCabinetSelect');
  const cabModalSelect = document.getElementById('routeCabinetInput');

  if (areaSelect) {
    const prev = areaSelect.value || 'all';
    areaSelect.replaceChildren(new Option('Tất cả khu vực', 'all'));
    areasList.forEach((a) => {
      const id = String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const name = String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
      areaSelect.add(new Option(`${id} – ${name}`, id));
    });
    if ([...areaSelect.options].some((o) => o.value === prev)) areaSelect.value = prev;
  }

  refreshCabinetFilterOptions();

  if (cabModalSelect) {
    cabModalSelect.replaceChildren(new Option('Chọn tủ...', ''));
    cabinetsList.forEach((c) => {
      const id = String(readField(c, 'maTu', 'MaTu') || '').trim();
      const name = String(readField(c, 'tenTu', 'TenTu') || id);
      cabModalSelect.add(new Option(`${id} – ${name}`, id));
    });
  }
}

function refreshCabinetFilterOptions() {
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabFilterSelect = document.getElementById('filterCabinetSelect');
  if (!cabFilterSelect) return;
  const prev = cabFilterSelect.value || 'all';
  cabFilterSelect.replaceChildren(new Option('Tất cả tủ', 'all'));
  cabinetsList
    .filter((c) => areaFilter === 'all' || String(readField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim() === areaFilter)
    .forEach((c) => {
      const id = String(readField(c, 'maTu', 'MaTu') || '').trim();
      const name = String(readField(c, 'tenTu', 'TenTu') || id);
      cabFilterSelect.add(new Option(`${id} – ${name}`, id));
    });
  cabFilterSelect.value = [...cabFilterSelect.options].some((o) => o.value === prev) ? prev : 'all';
}

function updateSummaryStats() {
  document.getElementById('statTotalRoutes').textContent = String(routesData.length);
  document.getElementById('statActiveRoutes').textContent = String(routesData.filter((r) => r.status === 1).length);
  document.getElementById('statStoppedRoutes').textContent = String(routesData.filter((r) => r.status === 2).length);
  document.getElementById('statFaultRoutes').textContent = String(routesData.filter((r) => r.status === 3 || r.hasFault).length);
}

function openRouteModal(route = null) {
  const modal = document.getElementById('modalRouteForm');
  const form = document.getElementById('formRoute');
  const title = document.getElementById('routeModalTitle');
  const submit = document.getElementById('routeSubmitButton');
  const codeInput = document.getElementById('routeCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingRouteId = route?.id || null;
  if (title) title.textContent = route ? `Chỉnh sửa tuyến ${route.id}` : 'Thêm tuyến chiếu sáng mới';
  if (submit) submit.textContent = route ? 'Lưu thay đổi' : 'Tạo tuyến';
  if (codeInput) codeInput.readOnly = Boolean(route);

  if (route) {
    document.getElementById('routeCodeInput').value = route.id;
    document.getElementById('routeCabinetInput').value = route.cabinetId;
    document.getElementById('routeNameInput').value = route.name;
    document.getElementById('routeLocationInput').value = route.location;
    document.getElementById('routeLengthInput').value = route.length || '';
    document.getElementById('routeDescInput').value = route.description || '';
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeRouteModal() {
  const modal = document.getElementById('modalRouteForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  const codeInput = document.getElementById('routeCodeInput');
  if (codeInput) codeInput.readOnly = false;
  editingRouteId = null;
}

function statusBadge(status, hasFault) {
  if (status === 3 || hasFault) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  if (status === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Hoạt động</span>';
  }
  if (status === 2) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Đang tắt</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Chưa xác định</span>';
}

function renderRoutesTable() {
  const tbody = document.getElementById('routesTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchRouteInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabFilter = document.getElementById('filterCabinetSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  const filtered = routesData.filter((r) => {
    if (areaFilter !== 'all' && r.areaId !== areaFilter) return false;
    if (cabFilter !== 'all' && r.cabinetId !== cabFilter) return false;
    if (statusFilter !== 'all') {
      const effectiveStatus = (r.status === 3 || r.hasFault) ? 3 : r.status;
      if (String(effectiveStatus) !== statusFilter) return false;
    }
    if (!query) return true;
    return (
      r.id.toLowerCase().includes(query) ||
      r.name.toLowerCase().includes(query) ||
      r.location.toLowerCase().includes(query) ||
      r.cabinetName.toLowerCase().includes(query) ||
      r.areaName.toLowerCase().includes(query)
    );
  });

  const countLabel = document.getElementById('routeCountLabel');
  if (countLabel) countLabel.textContent = `Hiển thị ${filtered.length}/${routesData.length} tuyến`;

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="py-10 text-center text-slate-400">
          ${routesData.length ? 'Không có tuyến chiếu sáng nào phù hợp bộ lọc.' : 'Chưa có tuyến chiếu sáng nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    return;
  }

  const editable = canEditRoutes();

  tbody.innerHTML = filtered.map((item) => {
    const editBtns = editable
      ? `
        <button type="button" data-action="edit" data-route-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Chỉnh sửa">
          <span class="material-symbols-outlined text-[17px]">edit</span>
        </button>
        <button type="button" data-action="delete" data-route-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition" title="Xóa tuyến">
          <span class="material-symbols-outlined text-[17px]">delete</span>
        </button>
      `
      : '';

    return `
      <tr class="route-row hover:bg-slate-50/90 transition-colors cursor-pointer" data-route-id="${escapeHtml(item.id)}">
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.cabinetName)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.areaName)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.location)}">${escapeHtml(item.location || '—')}</td>
        <td class="py-3.5 px-4 text-center font-mono">${item.length ? `${item.length} m` : '—'}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold">${item.dim ?? 0}%</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.lampsCount}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap">${statusBadge(item.status, item.hasFault)}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap" onclick="event.stopPropagation()">
          <a href="route-detail.html?id=${encodeURIComponent(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Xem điểm đèn thuộc tuyến">
            <span class="material-symbols-outlined text-[17px]">visibility</span>
          </a>
          ${editBtns}
        </td>
      </tr>
    `;
  }).join('');
}

async function loadRoutesFromApi() {
  const tbody = document.getElementById('routesTableBody');
  if (!window.api) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="10" class="py-10 text-center text-rose-600">Chưa nạp API client.</td></tr>';
    return;
  }

  try {
    const [apiAreas, apiCabinets, apiRoutes, apiLights, apiAlerts] = await Promise.all([
      window.api.get('/KhuVuc'),
      window.api.get('/TuChieuSang'),
      window.api.get('/TuyenChieuSang'),
      window.api.get('/DiemDen'),
      window.api.get('/CanhBao').catch(() => [])
    ]);

    areasList = (Array.isArray(apiAreas) ? apiAreas : []).filter((a) => !readField(a, 'daXoa', 'DaXoa'));
    cabinetsList = (Array.isArray(apiCabinets) ? apiCabinets : []).filter((c) => !readField(c, 'daXoa', 'DaXoa'));
    const routes = (Array.isArray(apiRoutes) ? apiRoutes : []).filter((r) => !readField(r, 'daXoa', 'DaXoa'));
    const lights = (Array.isArray(apiLights) ? apiLights : []).filter((l) => !readField(l, 'daXoa', 'DaXoa'));
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 2);

    const areaMap = new Map(areasList.map((a) => [
      String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim(),
      String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || '').trim()
    ]));
    const cabMap = new Map(cabinetsList.map((c) => [String(readField(c, 'maTu', 'MaTu') || '').trim(), c]));

    routesData = routes.map((r) => {
      const id = String(readField(r, 'maTuyen', 'MaTuyen') || '').trim();
      const cabinetId = String(readField(r, 'maTu', 'MaTu') || '').trim();
      const cab = cabMap.get(cabinetId);
      const areaId = cab ? String(readField(cab, 'maKhuVuc', 'MaKhuVuc') || '').trim() : '';
      const routeLamps = lights.filter((l) => String(readField(l, 'maTuyen', 'MaTuyen') || '').trim() === id);
      const lampIds = new Set(routeLamps.map((l) => String(readField(l, 'maDen', 'MaDen') || '').trim()));

      const hasOpenAlert = openAlerts.some((a) => {
        const aTuyen = String(readField(a, 'maTuyen', 'MaTuyen') || '').trim();
        const aDen = String(readField(a, 'maDen', 'MaDen') || '').trim();
        return aTuyen === id || (aDen && lampIds.has(aDen));
      });
      const hasLampFault = routeLamps.some((l) => Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3);

      return {
        id,
        name: String(readField(r, 'tenTuyen', 'TenTuyen') || id),
        cabinetId,
        cabinetName: cab ? String(readField(cab, 'tenTu', 'TenTu') || cabinetId) : (cabinetId || '—'),
        areaId,
        areaName: areaMap.get(areaId) || areaId || '—',
        location: String(readField(r, 'viTri', 'ViTri') || ''),
        length: readField(r, 'chieuDai', 'ChieuDai'),
        dim: readField(r, 'mucSangHienTai', 'MucSangHienTai') ?? 0,
        status: Number(readField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0),
        description: String(readField(r, 'moTa', 'MoTa') || ''),
        lampsCount: routeLamps.length,
        hasFault: hasOpenAlert || hasLampFault
      };
    });

    populateSelectOptions();
    updateSummaryStats();
    renderRoutesTable();
  } catch (error) {
    console.error('Lỗi tải tuyến chiếu sáng:', error);
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="py-10 text-center text-rose-600">Không tải được dữ liệu tuyến: ${escapeHtml(error.message)}</td></tr>`;
    showToast(`Không tải được dữ liệu tuyến: ${error.message}`, 'error');
  }
}

async function deleteRoute(id) {
  const route = routesData.find((r) => r.id === id);
  if (!route) return;
  if (!confirm(`Bạn có chắc muốn xóa tuyến ${id} (${route.name})?`)) return;

  try {
    await window.api.delete(`/TuyenChieuSang/${encodeURIComponent(id)}`);
    showToast(`Đã xóa tuyến ${id}.`);
    await loadRoutesFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được tuyến ${id}.`, 'error');
  }
}

const daysClock = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
function updateClock() {
  const now = new Date();
  const el = document.getElementById('liveClockDisplay');
  if (el) el.textContent = `${daysClock[now.getDay()]}, ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN')}`;
}

document.addEventListener('DOMContentLoaded', () => {
  const addBtn = document.getElementById('btnOpenAddRouteModal');
  if (addBtn && !canEditRoutes()) addBtn.style.display = 'none';

  addBtn?.addEventListener('click', () => openRouteModal());
  document.getElementById('btnRefreshRoutes')?.addEventListener('click', loadRoutesFromApi);
  ['btnCloseRouteModal', 'btnCancelRouteModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeRouteModal);
  });

  document.getElementById('formRoute')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('routeSubmitButton');
    const code = document.getElementById('routeCodeInput').value.trim();
    const cabinetId = document.getElementById('routeCabinetInput').value.trim();
    const name = document.getElementById('routeNameInput').value.trim();
    const location = document.getElementById('routeLocationInput').value.trim();
    const lenRaw = document.getElementById('routeLengthInput').value.trim();
    const desc = document.getElementById('routeDescInput').value.trim();

    if (!code || !cabinetId || !name || !location) {
      showToast('Vui lòng nhập đầy đủ mã tuyến, tủ, tên tuyến và vị trí.', 'error');
      return;
    }

    const chieuDai = lenRaw !== '' && Number(lenRaw) > 0 ? Math.round(Number(lenRaw)) : null;
    const prevText = submitBtn?.textContent;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang lưu...';
    }

    try {
      if (editingRouteId) {
        await window.api.put(`/TuyenChieuSang/${encodeURIComponent(editingRouteId)}`, {
          tenTuyen: name,
          viTri: location,
          maTu: cabinetId,
          chieuDai,
          moTa: desc || null
        });
        showToast(`Đã cập nhật tuyến ${editingRouteId}.`);
      } else {
        await window.api.post('/TuyenChieuSang', {
          maTuyen: code,
          tenTuyen: name,
          viTri: location,
          maTu: cabinetId,
          chieuDai,
          moTa: desc || null,
          trangThaiHoatDong: 0,
          mucSangHienTai: 0
        });
        showToast(`Đã thêm tuyến ${code}.`);
      }
      closeRouteModal();
      await loadRoutesFromApi();
    } catch (error) {
      showToast(error.message || 'Không lưu được tuyến chiếu sáng.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  });

  document.getElementById('searchRouteInput')?.addEventListener('input', renderRoutesTable);
  document.getElementById('filterAreaSelect')?.addEventListener('change', () => {
    refreshCabinetFilterOptions();
    renderRoutesTable();
  });
  document.getElementById('filterCabinetSelect')?.addEventListener('change', renderRoutesTable);
  document.getElementById('filterStatusSelect')?.addEventListener('change', renderRoutesTable);

  document.getElementById('routesTableBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      event.stopPropagation();
      const { action, routeId } = btn.dataset;
      if (action === 'edit') {
        const route = routesData.find((r) => r.id === routeId);
        if (route) openRouteModal(route);
      } else if (action === 'delete') {
        deleteRoute(routeId);
      }
      return;
    }

    const row = event.target.closest('tr.route-row');
    if (row && !event.target.closest('a, button')) {
      window.location.href = `route-detail.html?id=${encodeURIComponent(row.dataset.routeId)}`;
    }
  });

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadRoutesFromApi();
});
