/**
 * SmartLight Municipal IoT - Areas Management Logic (areas.html)
 * Nguồn dữ liệu 100% từ API: /KhuVuc, /TuChieuSang, /TuyenChieuSang, /DiemDen, /CanhBao
 */

let areasData = [];
let editingAreaId = null;
const selectedAreaIds = new Set();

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

function canEditAreas() {
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('areas.manage');
  }
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.policy?.canWriteAreas);
  }
  return true;
}

function generateNextAreaCode() {
  let maxNum = 0;
  areasData.forEach((a) => {
    const match = /^KV(\d+)$/i.exec(String(a.id || '').trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  let candidate = '';
  do {
    maxNum += 1;
    candidate = `KV${String(maxNum).padStart(3, '0')}`;
  } while (areasData.some((a) => a.id.toUpperCase() === candidate));
  return candidate;
}

function updateSummaryStats() {
  const sum = (key) => areasData.reduce((acc, item) => acc + Number(item[key] || 0), 0);
  document.getElementById('statTotalAreas').textContent = String(areasData.length);
  document.getElementById('statTotalCabinets').textContent = sum('cabinets').toLocaleString('vi-VN');
  document.getElementById('statTotalRoutes').textContent = sum('routes').toLocaleString('vi-VN');
  document.getElementById('statTotalLamps').textContent = sum('lamps').toLocaleString('vi-VN');
}

function openAreaModal(area = null) {
  if (!canEditAreas()) {
    showToast('Vai trò của bạn chỉ có quyền xem khu vực, không được thêm hoặc chỉnh sửa.', 'error');
    return;
  }
  const modal = document.getElementById('modalAddArea');
  const form = document.getElementById('formAddArea');
  const title = document.getElementById('areaModalTitle');
  const subtitle = document.getElementById('areaModalSubtitle');
  const submit = document.getElementById('areaSubmitButton');
  const codeInput = document.getElementById('areaCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingAreaId = area?.id || null;
  if (title) title.textContent = area ? `Chỉnh sửa khu vực ${area.id}` : 'Thêm khu vực chiếu sáng';
  if (subtitle) {
    subtitle.textContent = area
      ? 'Cập nhật tên phường/xã và mô tả khu vực.'
      : 'Mã khu vực tự động tăng.';
  }
  if (submit) submit.textContent = area ? 'Lưu thay đổi' : 'Tạo khu vực';
  if (codeInput) codeInput.readOnly = true;

  if (area) {
    codeInput.value = area.id;
    document.getElementById('areaNameInput').value = area.name;
    document.getElementById('areaDescInput').value = area.description || '';
  } else {
    codeInput.value = generateNextAreaCode();
    if (window.api) {
      window.api.get('/KhuVuc/next-code').then((res) => {
        if (!editingAreaId && res?.code && codeInput) {
          codeInput.value = String(res.code).trim();
        }
      }).catch(() => {});
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAreaModal() {
  const modal = document.getElementById('modalAddArea');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  editingAreaId = null;
}

function getFilteredAreas() {
  const query = (document.getElementById('searchAreaInput')?.value || '').trim().toLowerCase();
  return areasData.filter((item) => {
    if (!query) return true;
    return (
      item.id.toLowerCase().includes(query) ||
      item.name.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query)
    );
  });
}

function updateBulkDeleteAreasUi(filtered = null) {
  const validIds = new Set(areasData.map((a) => a.id));
  [...selectedAreaIds].forEach((id) => {
    if (!validIds.has(id)) selectedAreaIds.delete(id);
  });

  const editable = canEditAreas();
  const bulkBtn = document.getElementById('btnBulkDeleteAreas');
  const bulkLabel = document.getElementById('bulkDeleteAreasLabel');
  const thSelectAll = document.getElementById('thSelectAllAreas');
  const selectAllCb = document.getElementById('selectAllAreasCheckbox');

  if (thSelectAll) thSelectAll.style.display = editable ? '' : 'none';
  if (bulkBtn) {
    bulkBtn.style.display = editable ? '' : 'none';
    bulkBtn.disabled = selectedAreaIds.size === 0;
  }
  if (bulkLabel) {
    bulkLabel.textContent = selectedAreaIds.size > 0
      ? `Xóa đã chọn (${selectedAreaIds.size})`
      : 'Xóa đã chọn';
  }

  if (selectAllCb) {
    const visibleList = filtered ?? getFilteredAreas();
    const visibleSelectedCount = visibleList.filter((a) => selectedAreaIds.has(a.id)).length;
    selectAllCb.disabled = !editable || visibleList.length === 0;
    selectAllCb.checked = visibleList.length > 0 && visibleSelectedCount === visibleList.length;
    selectAllCb.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleList.length;
  }
}

function renderAreasTable() {
  const tbody = document.getElementById('areasTableBody');
  if (!tbody) return;

  const filtered = getFilteredAreas();
  const editable = canEditAreas();

  const countLabel = document.getElementById('areaCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${areasData.length} khu vực`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${editable ? 9 : 8}" class="py-10 text-center text-slate-400">
          ${areasData.length ? 'Không có khu vực nào khớp từ khóa tìm kiếm.' : 'Chưa có dữ liệu khu vực trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    updateBulkDeleteAreasUi(filtered);
    return;
  }

  tbody.innerHTML = filtered.map((item) => {
    const isChecked = selectedAreaIds.has(item.id);
    const checkboxCell = editable
      ? `
        <td class="py-3.5 px-3 text-center" onclick="event.stopPropagation()">
          <input type="checkbox" class="area-select-checkbox w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer" data-area-id="${escapeHtml(item.id)}" ${isChecked ? 'checked' : ''} aria-label="Chọn khu vực ${escapeHtml(item.id)}">
        </td>
      `
      : '';

    const cabBadge = item.cabinets === 0
      ? '<span class="text-slate-400 font-mono">0</span>'
      : `<span class="font-mono font-semibold text-slate-800"><span class="${item.onlineCabinets > 0 ? 'text-emerald-600' : 'text-slate-500'}">${item.onlineCabinets}</span>/${item.cabinets}</span>`;

    const alertBadge = item.alerts > 0
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">${item.alerts}</span>`
      : '<span class="text-slate-400 font-mono">0</span>';

    return `
      <tr class="area-row ${isChecked ? 'bg-rose-50/40' : ''} hover:bg-slate-50/90 transition-colors cursor-pointer" data-area-id="${escapeHtml(item.id)}">
        ${checkboxCell}
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.description)}">${escapeHtml(item.description || '—')}</td>
        <td class="py-3.5 px-4 text-center">${cabBadge}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.routes}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.lamps}</td>
        <td class="py-3.5 px-4 text-center">${alertBadge}</td>
        <td class="py-3.5 px-4 text-center font-mono text-[11px] text-slate-500 whitespace-nowrap">${escapeHtml(item.updated)}</td>
      </tr>
    `;
  }).join('');

  updateBulkDeleteAreasUi(filtered);
}

async function loadAreasFromApi() {
  const tbody = document.getElementById('areasTableBody');
  if (!window.api) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="py-10 text-center text-rose-600">Chưa nạp API client.</td></tr>';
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

    const areas = (Array.isArray(apiAreas) ? apiAreas : []).filter((x) => !readField(x, 'daXoa', 'DaXoa'));
    const cabinets = (Array.isArray(apiCabinets) ? apiCabinets : []).filter((x) => !readField(x, 'daXoa', 'DaXoa'));
    const routes = (Array.isArray(apiRoutes) ? apiRoutes : []).filter((x) => !readField(x, 'daXoa', 'DaXoa'));
    const lights = (Array.isArray(apiLights) ? apiLights : []).filter((x) => !readField(x, 'daXoa', 'DaXoa'));
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 1);

    areasData = areas.map((area) => {
      const id = String(readField(area, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const areaCabinets = cabinets.filter((c) => String(readField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim() === id);
      const cabIds = new Set(areaCabinets.map((c) => String(readField(c, 'maTu', 'MaTu') || '').trim()));

      const areaRoutes = routes.filter((r) => cabIds.has(String(readField(r, 'maTu', 'MaTu') || '').trim()));
      const routeIds = new Set(areaRoutes.map((r) => String(readField(r, 'maTuyen', 'MaTuyen') || '').trim()));

      const areaLights = lights.filter((l) => routeIds.has(String(readField(l, 'maTuyen', 'MaTuyen') || '').trim()));
      const lightIds = new Set(areaLights.map((l) => String(readField(l, 'maDen', 'MaDen') || '').trim()));

      const areaAlertCount = openAlerts.filter((a) => {
        const aTu = String(readField(a, 'maTu', 'MaTu') || '').trim();
        const aTuyen = String(readField(a, 'maTuyen', 'MaTuyen') || '').trim();
        const aDen = String(readField(a, 'maDen', 'MaDen') || '').trim();
        return (aTu && cabIds.has(aTu)) || (aTuyen && routeIds.has(aTuyen)) || (aDen && lightIds.has(aDen));
      }).length;

      const onlineCabinets = areaCabinets.filter((c) => Boolean(readField(c, 'trangThaiHoatDong', 'TrangThaiHoatDong'))).length;
      const updatedRaw = readField(area, 'ngayCapNhat', 'NgayCapNhat') || readField(area, 'ngayTao', 'NgayTao');

      return {
        id,
        name: String(readField(area, 'tenPhuongXa', 'TenPhuongXa') || id),
        description: String(readField(area, 'moTa', 'MoTa') || ''),
        cabinets: areaCabinets.length,
        onlineCabinets,
        routes: areaRoutes.length,
        lamps: areaLights.length,
        alerts: areaAlertCount,
        updated: updatedRaw ? new Date(updatedRaw).toLocaleDateString('vi-VN') : '—'
      };
    });

    renderAreasTable();
    updateSummaryStats();

    const requestedEdit = new URLSearchParams(window.location.search).get('edit');
    if (requestedEdit && canEditAreas()) {
      const target = areasData.find((x) => x.id === requestedEdit);
      if (target) openAreaModal(target);
    }
  } catch (error) {
    console.error('Lỗi tải dữ liệu khu vực:', error);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-10 text-center text-rose-600">Không tải được dữ liệu khu vực: ${escapeHtml(error.message)}</td></tr>`;
    }
    showToast(`Không tải được dữ liệu khu vực: ${error.message}`, 'error');
  }
}

async function deleteSelectedAreas() {
  if (!canEditAreas()) {
    showToast('Vai trò của bạn chỉ có quyền xem khu vực, không được xóa.', 'error');
    return;
  }
  const ids = [...selectedAreaIds];
  if (!ids.length) {
    showToast('Vui lòng chọn ít nhất một khu vực để xóa.', 'error');
    return;
  }

  const selectedAreas = areasData.filter((a) => selectedAreaIds.has(a.id));
  const totalCabs = selectedAreas.reduce((sum, a) => sum + (a.cabinets || 0), 0);
  const totalRoutes = selectedAreas.reduce((sum, a) => sum + (a.routes || 0), 0);
  const totalLamps = selectedAreas.reduce((sum, a) => sum + (a.lamps || 0), 0);
  const hasChildren = totalCabs > 0 || totalRoutes > 0 || totalLamps > 0;
  const cascadeMsg = hasChildren
    ? `\n\nLưu ý: Tất cả thành phần trực thuộc (${totalCabs} tủ, ${totalRoutes} tuyến, ${totalLamps} điểm đèn) cũng sẽ bị xóa mềm theo.`
    : '';

  if (!confirm(`Bạn có chắc muốn xóa mềm ${ids.length} khu vực đã chọn (${ids.join(', ')})?${cascadeMsg}`)) return;

  const bulkBtn = document.getElementById('btnBulkDeleteAreas');
  if (bulkBtn) bulkBtn.disabled = true;

  try {
    let resultMsg = '';
    try {
      const res = await window.api.post('/KhuVuc/xoa-nhieu', { ids });
      resultMsg = res?.message || `Đã xóa mềm ${ids.length} khu vực.`;
    } catch (bulkErr) {
      if (bulkErr?.status === 404 || bulkErr?.status === 405) {
        let deleted = 0;
        for (const id of ids) {
          await window.api.delete(`/KhuVuc/${encodeURIComponent(id)}`);
          deleted++;
        }
        resultMsg = `Đã xóa mềm ${deleted} khu vực.`;
      } else {
        throw bulkErr;
      }
    }

    selectedAreaIds.clear();
    showToast(resultMsg);
    await loadAreasFromApi();
  } catch (error) {
    showToast(error.message || 'Không xóa được các khu vực đã chọn.', 'error');
    updateBulkDeleteAreasUi();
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
  const addBtn = document.getElementById('btnOpenAddAreaModal');
  if (addBtn && !canEditAreas()) {
    addBtn.disabled = true;
    addBtn.classList.add('rbac-action-disabled');
    addBtn.title = 'Vai trò của bạn chỉ có quyền xem khu vực';
  }
  const bulkDeleteBtn = document.getElementById('btnBulkDeleteAreas');
  if (bulkDeleteBtn && !canEditAreas()) {
    bulkDeleteBtn.disabled = true;
    bulkDeleteBtn.classList.add('rbac-action-disabled');
  }

  addBtn?.addEventListener('click', () => openAreaModal());
  bulkDeleteBtn?.addEventListener('click', deleteSelectedAreas);
  document.getElementById('btnRefreshAreas')?.addEventListener('click', loadAreasFromApi);
  ['btnCloseAddAreaModal', 'btnCancelAddAreaModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeAreaModal);
  });
  document.getElementById('modalAddArea')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalAddArea') closeAreaModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('modalAddArea')?.classList.contains('hidden')) {
      closeAreaModal();
    }
  });

  document.getElementById('formAddArea')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canEditAreas()) {
      showToast('Vai trò của bạn chỉ có quyền xem khu vực, không được chỉnh sửa.', 'error');
      return;
    }
    const submitBtn = document.getElementById('areaSubmitButton');
    const id = document.getElementById('areaCodeInput').value.trim() || generateNextAreaCode();
    const name = document.getElementById('areaNameInput').value.trim();
    const description = document.getElementById('areaDescInput').value.trim();

    if (!name) {
      showToast('Tên phường/xã không được để trống.', 'error');
      return;
    }

    const prevText = submitBtn?.textContent;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang lưu...';
    }

    try {
      if (editingAreaId) {
        await window.api.put(`/KhuVuc/${encodeURIComponent(editingAreaId)}`, {
          maKhuVuc: editingAreaId,
          tenPhuongXa: name,
          moTa: description || null
        });
        showToast(`Đã cập nhật khu vực ${editingAreaId}.`);
      } else {
        const created = await window.api.post('/KhuVuc', {
          maKhuVuc: id,
          tenPhuongXa: name,
          moTa: description || null
        });
        const createdId = String(readField(created, 'maKhuVuc', 'MaKhuVuc') || id).trim();
        showToast(`Đã thêm khu vực ${createdId}.`);
      }
      closeAreaModal();
      await loadAreasFromApi();
    } catch (error) {
      showToast(error.message || 'Không lưu được khu vực.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  });

  document.getElementById('searchAreaInput')?.addEventListener('input', renderAreasTable);

  document.getElementById('selectAllAreasCheckbox')?.addEventListener('change', (e) => {
    const filtered = getFilteredAreas();
    if (e.target.checked) {
      filtered.forEach((a) => selectedAreaIds.add(a.id));
    } else {
      filtered.forEach((a) => selectedAreaIds.delete(a.id));
    }
    renderAreasTable();
  });

  document.getElementById('areasTableBody')?.addEventListener('change', (event) => {
    const cb = event.target.closest('input.area-select-checkbox');
    if (!cb) return;
    const id = cb.dataset.areaId;
    if (!id) return;
    if (cb.checked) selectedAreaIds.add(id);
    else selectedAreaIds.delete(id);
    const row = cb.closest('tr.area-row');
    if (row) row.classList.toggle('bg-rose-50/40', cb.checked);
    updateBulkDeleteAreasUi();
  });

  document.getElementById('areasTableBody')?.addEventListener('click', (event) => {
    if (event.target.closest('input.area-select-checkbox')) return;
    const row = event.target.closest('tr.area-row');
    if (row && !event.target.closest('a, button')) {
      window.location.href = `area-detail.html?id=${encodeURIComponent(row.dataset.areaId)}`;
    }
  });

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadAreasFromApi();
});
