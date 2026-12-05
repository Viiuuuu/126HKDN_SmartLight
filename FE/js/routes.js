/**
 * SmartLight Municipal IoT - Routes Management Logic (routes.html)
 * Hiển thị danh sách tuyến chiếu sáng từ API (gọn giống Khu vực / Tủ chiếu sáng).
 */

let routesData = [];
let areasList = [];
let cabinetsList = [];
let editingRouteId = null;
const selectedRouteIds = new Set();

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
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('routes.manage');
  }
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.policy?.canWriteDevices);
  }
  return true;
}

function generateNextRouteCode() {
  let maxNum = 0;
  routesData.forEach((r) => {
    const match = /^TCS(\d+)$/i.exec(String(r.id || '').trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  let candidate = '';
  do {
    maxNum += 1;
    candidate = `TCS${String(maxNum).padStart(5, '0')}`;
  } while (routesData.some((r) => r.id.toUpperCase() === candidate));
  return candidate;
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
  document.getElementById('statStoppedRoutes').textContent = String(routesData.filter((r) => r.status === 0).length);
  document.getElementById('statFaultRoutes').textContent = String(routesData.filter((r) => r.status === 2 || r.hasFault).length);
}

function openRouteModal(route = null) {
  const modal = document.getElementById('modalRouteForm');
  const form = document.getElementById('formRoute');
  const title = document.getElementById('routeModalTitle');
  const subtitle = document.getElementById('routeModalSubtitle');
  const submit = document.getElementById('routeSubmitButton');
  const codeInput = document.getElementById('routeCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingRouteId = route?.id || null;
  if (title) title.textContent = route ? `Chỉnh sửa tuyến ${route.id}` : 'Thêm tuyến chiếu sáng mới';
  if (subtitle) {
    subtitle.textContent = route
      ? 'Chỉnh sửa thông tin tuyến chiếu sáng và tủ quản lý.'
      : 'Mã tuyến tự động tăng; tuyến mới tạo mặc định ở trạng thái chưa hoạt động.';
  }
  if (submit) submit.textContent = route ? 'Lưu thay đổi' : 'Tạo tuyến';
  if (codeInput) codeInput.readOnly = true;

  if (route) {
    codeInput.value = route.id;
    document.getElementById('routeCabinetInput').value = route.cabinetId;
    document.getElementById('routeNameInput').value = route.name;
    document.getElementById('routeLocationInput').value = route.location;
    document.getElementById('routeLengthInput').value = route.length || '';
    document.getElementById('routeDescInput').value = route.description || '';
  } else {
    codeInput.value = generateNextRouteCode();
    if (window.api) {
      window.api.get('/TuyenChieuSang/next-code').then((res) => {
        if (!editingRouteId && res?.code && codeInput) {
          codeInput.value = String(res.code).trim();
        }
      }).catch(() => {});
    }
    const activeCab = document.getElementById('filterCabinetSelect')?.value;
    if (activeCab && activeCab !== 'all') {
      document.getElementById('routeCabinetInput').value = activeCab;
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeRouteModal() {
  const modal = document.getElementById('modalRouteForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  editingRouteId = null;
}

function statusBadge(status, hasFault) {
  if (status === 2 || hasFault) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  if (status === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Hoạt động</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Không hoạt động</span>';
}

function getFilteredRoutes() {
  const query = (document.getElementById('searchRouteInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabFilter = document.getElementById('filterCabinetSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  return routesData.filter((r) => {
    if (areaFilter !== 'all' && r.areaId !== areaFilter) return false;
    if (cabFilter !== 'all' && r.cabinetId !== cabFilter) return false;
    if (statusFilter !== 'all') {
      const effectiveStatus = (r.status === 2 || r.hasFault) ? 2 : r.status;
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
}

function updateBulkDeleteUi(filtered = null) {
  const validIds = new Set(routesData.map((r) => r.id));
  [...selectedRouteIds].forEach((id) => {
    if (!validIds.has(id)) selectedRouteIds.delete(id);
  });

  const editable = canEditRoutes();
  const bulkBtn = document.getElementById('btnBulkDeleteRoutes');
  const bulkLabel = document.getElementById('bulkDeleteRoutesLabel');
  const thSelectAll = document.getElementById('thSelectAllRoutes');
  const selectAllCb = document.getElementById('selectAllRoutesCheckbox');

  if (thSelectAll) thSelectAll.style.display = editable ? '' : 'none';
  if (bulkBtn) {
    bulkBtn.style.display = editable ? '' : 'none';
    bulkBtn.disabled = selectedRouteIds.size === 0;
  }
  if (bulkLabel) {
    bulkLabel.textContent = selectedRouteIds.size > 0
      ? `Xóa đã chọn (${selectedRouteIds.size})`
      : 'Xóa đã chọn';
  }

  if (selectAllCb) {
    const visibleList = filtered ?? getFilteredRoutes();
    const visibleSelectedCount = visibleList.filter((r) => selectedRouteIds.has(r.id)).length;
    selectAllCb.disabled = !editable || visibleList.length === 0;
    selectAllCb.checked = visibleList.length > 0 && visibleSelectedCount === visibleList.length;
    selectAllCb.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleList.length;
  }
}

function renderRoutesTable() {
  const tbody = document.getElementById('routesTableBody');
  if (!tbody) return;

  const filtered = getFilteredRoutes();
  const editable = canEditRoutes();

  const countLabel = document.getElementById('routeCountLabel');
  if (countLabel) countLabel.textContent = `Hiển thị ${filtered.length}/${routesData.length} tuyến`;

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${editable ? 10 : 9}" class="py-10 text-center text-slate-400">
          ${routesData.length ? 'Không có tuyến chiếu sáng nào phù hợp bộ lọc.' : 'Chưa có tuyến chiếu sáng nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    updateBulkDeleteUi(filtered);
    return;
  }

  tbody.innerHTML = filtered.map((item) => {
    const isChecked = selectedRouteIds.has(item.id);
    const checkboxCell = editable
      ? `
        <td class="py-3.5 px-3 text-center" onclick="event.stopPropagation()">
          <input type="checkbox" class="route-select-checkbox w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer" data-route-id="${escapeHtml(item.id)}" ${isChecked ? 'checked' : ''} aria-label="Chọn tuyến ${escapeHtml(item.id)}">
        </td>
      `
      : '';

    return `
      <tr class="route-row ${isChecked ? 'bg-rose-50/40' : ''} hover:bg-slate-50/90 transition-colors cursor-pointer" data-route-id="${escapeHtml(item.id)}">
        ${checkboxCell}
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.cabinetName)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.areaName)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.location)}">${escapeHtml(item.location || '—')}</td>
        <td class="py-3.5 px-4 text-center font-mono">${item.length ? `${item.length} m` : '—'}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold">${item.dim ?? 0}%</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">${item.lampsCount === 0 ? '0 <span class="text-[10px] font-normal text-slate-400">(Chưa có đèn)</span>' : `${item.lampsCount} <span class="text-[10px] font-normal ${item.activeLampsCount > 0 ? 'text-emerald-600' : 'text-slate-400'}">(${item.activeLampsCount} bật)</span>`}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap">${statusBadge(item.status, item.hasFault)}</td>
      </tr>
    `;
  }).join('');

  updateBulkDeleteUi(filtered);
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
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 1);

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
      const hasLampFault = routeLamps.some((l) => Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2);
      const cabInfo = cab && typeof window.getCabinetStateInfo === 'function'
        ? window.getCabinetStateInfo(cab)
        : { canRunLoads: false };
      const activeLampsCount = cabInfo.canRunLoads
        ? routeLamps.filter((l) => Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length
        : 0;
      const rawStatus = Number(readField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);
      const status = rawStatus === 2 ? 2 : (cabInfo.canRunLoads ? rawStatus : (cab ? 0 : rawStatus));

      return {
        id,
        name: String(readField(r, 'tenTuyen', 'TenTuyen') || id),
        cabinetId,
        cabinetName: cab ? String(readField(cab, 'tenTu', 'TenTu') || cabinetId) : (cabinetId || '—'),
        areaId,
        areaName: areaMap.get(areaId) || areaId || '—',
        location: String(readField(r, 'viTri', 'ViTri') || ''),
        length: readField(r, 'chieuDai', 'ChieuDai'),
        dim: cabInfo.canRunLoads ? (readField(r, 'mucSangHienTai', 'MucSangHienTai') ?? 0) : 0,
        status,
        description: String(readField(r, 'moTa', 'MoTa') || ''),
        lampsCount: routeLamps.length,
        activeLampsCount,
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
  const cascadeMsg = route.lampsCount > 0
    ? `\n\nLưu ý: Tất cả ${route.lampsCount} điểm đèn thuộc tuyến này cũng sẽ bị xóa mềm theo.`
    : '';
  if (!confirm(`Bạn có chắc muốn xóa tuyến ${id} (${route.name})?${cascadeMsg}`)) return;

  try {
    const res = await window.api.delete(`/TuyenChieuSang/${encodeURIComponent(id)}`);
    selectedRouteIds.delete(id);
    showToast(res?.message || (route.lampsCount > 0
      ? `Đã xóa mềm tuyến ${id} và ${route.lampsCount} điểm đèn trực thuộc.`
      : `Đã xóa mềm tuyến ${id}.`));
    await loadRoutesFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được tuyến ${id}.`, 'error');
  }
}

async function deleteSelectedRoutes() {
  const ids = [...selectedRouteIds];
  if (!ids.length) {
    showToast('Vui lòng chọn ít nhất một tuyến để xóa.', 'error');
    return;
  }

  const selectedRoutes = routesData.filter((r) => selectedRouteIds.has(r.id));
  const totalLamps = selectedRoutes.reduce((sum, r) => sum + (r.lampsCount || 0), 0);
  const cascadeMsg = totalLamps > 0
    ? `\n\nLưu ý: Tất cả ${totalLamps} điểm đèn thuộc các tuyến này cũng sẽ bị xóa mềm theo.`
    : '';
  if (!confirm(`Bạn có chắc muốn xóa mềm ${ids.length} tuyến đã chọn (${ids.join(', ')})?${cascadeMsg}`)) return;

  const bulkBtn = document.getElementById('btnBulkDeleteRoutes');
  if (bulkBtn) bulkBtn.disabled = true;

  try {
    let resultMsg = '';
    try {
      const res = await window.api.post('/TuyenChieuSang/xoa-nhieu', { ids });
      resultMsg = res?.message || `Đã xóa mềm ${ids.length} tuyến chiếu sáng.`;
    } catch (bulkErr) {
      if (bulkErr?.status === 404 || bulkErr?.status === 405) {
        let deleted = 0;
        for (const id of ids) {
          await window.api.delete(`/TuyenChieuSang/${encodeURIComponent(id)}`);
          deleted++;
        }
        resultMsg = totalLamps > 0
          ? `Đã xóa mềm ${deleted} tuyến và ${totalLamps} điểm đèn trực thuộc.`
          : `Đã xóa mềm ${deleted} tuyến chiếu sáng.`;
      } else {
        throw bulkErr;
      }
    }
    selectedRouteIds.clear();
    showToast(resultMsg);
    await loadRoutesFromApi();
  } catch (error) {
    showToast(error.message || 'Không xóa được các tuyến đã chọn.', 'error');
    updateBulkDeleteUi();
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
  const bulkDeleteBtn = document.getElementById('btnBulkDeleteRoutes');
  if (bulkDeleteBtn && !canEditRoutes()) bulkDeleteBtn.style.display = 'none';

  addBtn?.addEventListener('click', () => openRouteModal());
  bulkDeleteBtn?.addEventListener('click', deleteSelectedRoutes);
  document.getElementById('btnRefreshRoutes')?.addEventListener('click', loadRoutesFromApi);
  ['btnCloseRouteModal', 'btnCancelRouteModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeRouteModal);
  });
  document.getElementById('modalRouteForm')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalRouteForm') closeRouteModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('modalRouteForm')?.classList.contains('hidden')) {
      closeRouteModal();
    }
  });

  document.getElementById('formRoute')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('routeSubmitButton');
    const code = document.getElementById('routeCodeInput').value.trim() || generateNextRouteCode();
    const cabinetId = document.getElementById('routeCabinetInput').value.trim();
    const name = document.getElementById('routeNameInput').value.trim();
    const location = document.getElementById('routeLocationInput').value.trim();
    const lenRaw = document.getElementById('routeLengthInput').value.trim();
    const desc = document.getElementById('routeDescInput').value.trim();

    if (!cabinetId || !name || !location) {
      showToast('Vui lòng chọn tủ, nhập tên tuyến và vị trí.', 'error');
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
        const created = await window.api.post('/TuyenChieuSang', {
          maTuyen: code,
          tenTuyen: name,
          viTri: location,
          maTu: cabinetId,
          chieuDai,
          moTa: desc || null,
          trangThaiHoatDong: 0,
          mucSangHienTai: 0
        });
        const createdId = String(readField(created, 'maTuyen', 'MaTuyen') || code).trim();
        showToast(`Đã thêm tuyến ${createdId} (mặc định chưa hoạt động).`);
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

  document.getElementById('selectAllRoutesCheckbox')?.addEventListener('change', (e) => {
    const filtered = getFilteredRoutes();
    if (e.target.checked) {
      filtered.forEach((r) => selectedRouteIds.add(r.id));
    } else {
      filtered.forEach((r) => selectedRouteIds.delete(r.id));
    }
    renderRoutesTable();
  });

  document.getElementById('routesTableBody')?.addEventListener('change', (event) => {
    const cb = event.target.closest('input.route-select-checkbox');
    if (!cb) return;
    const id = cb.dataset.routeId;
    if (!id) return;
    if (cb.checked) selectedRouteIds.add(id);
    else selectedRouteIds.delete(id);
    const row = cb.closest('tr.route-row');
    if (row) row.classList.toggle('bg-rose-50/40', cb.checked);
    updateBulkDeleteUi();
  });

  document.getElementById('routesTableBody')?.addEventListener('click', (event) => {
    if (event.target.closest('input.route-select-checkbox')) return;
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
