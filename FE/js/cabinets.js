/**
 * SmartLight Municipal IoT - Cabinets Management Logic (cabinets.html)
 * Hiển thị danh sách tất cả tủ chiếu sáng hiện có từ API (trình bày gọn giống Khu vực).
 */

let cabinetsData = [];
let areasList = [];
let editingCabinetId = null;
const selectedCabinetIds = new Set();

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

function canEditCabinets() {
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('cabinets.manage');
  }
  return true;
}

function generateNextCabinetCode() {
  let maxNum = 0;
  cabinetsData.forEach((c) => {
    const match = /^TC(\d+)$/i.exec(String(c.id || '').trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  let candidate = '';
  do {
    maxNum += 1;
    candidate = `TC${String(maxNum).padStart(5, '0')}`;
  } while (cabinetsData.some((c) => c.id.toUpperCase() === candidate));
  return candidate;
}

function suggestCoordsForArea(areaId) {
  const cleanArea = String(areaId || '').trim();
  const inArea = cabinetsData.filter((c) => c.areaId === cleanArea && Number.isFinite(Number(c.viDo)) && Number.isFinite(Number(c.kinhDo)));
  const countInArea = cabinetsData.filter((c) => c.areaId === cleanArea).length;
  const countAll = cabinetsData.length;

  let baseLat = 16.0544;
  let baseLng = 108.2022;
  if (inArea.length > 0) {
    const last = inArea[inArea.length - 1];
    baseLat = Number(last.viDo);
    baseLng = Number(last.kinhDo);
  }
  const offset = (countInArea + 1) * 0.0012 + (countAll % 3) * 0.0003;
  return {
    lat: Number((baseLat + offset).toFixed(7)),
    lng: Number((baseLng + offset * 0.8).toFixed(7))
  };
}

function populateAreaControls() {
  const filterSelect = document.getElementById('filterAreaSelect');
  const modalSelect = document.getElementById('cabAreaInput');

  if (filterSelect) {
    const prev = filterSelect.value || 'all';
    filterSelect.replaceChildren(new Option('Tất cả khu vực', 'all'));
    areasList.forEach((a) => {
      const id = String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const name = String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
      filterSelect.add(new Option(`${id} – ${name}`, id));
    });
    if ([...filterSelect.options].some((o) => o.value === prev)) {
      filterSelect.value = prev;
    }
  }

  if (modalSelect) {
    modalSelect.replaceChildren(new Option('Chọn khu vực...', ''));
    areasList.forEach((a) => {
      const id = String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const name = String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
      modalSelect.add(new Option(`${id} – ${name}`, id));
    });
  }
}

function updateSummaryStats() {
  const total = cabinetsData.length;
  const online = cabinetsData.filter((c) => c.connected).length;
  const offline = total - online;
  const fault = cabinetsData.filter((c) => c.hasFault).length;

  document.getElementById('statTotalCabinets').textContent = String(total);
  document.getElementById('statOnlineCabinets').textContent = String(online);
  document.getElementById('statOfflineCabinets').textContent = String(offline);
  document.getElementById('statFaultCabinets').textContent = String(fault);
}

function openCabinetModal(cab = null) {
  const modal = document.getElementById('modalCabinetForm');
  const form = document.getElementById('formCabinet');
  const title = document.getElementById('cabinetModalTitle');
  const subtitle = document.getElementById('cabinetModalSubtitle');
  const submit = document.getElementById('cabSubmitButton');
  const codeInput = document.getElementById('cabCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingCabinetId = cab?.id || null;
  if (title) title.textContent = cab ? `Chỉnh sửa tủ ${cab.id}` : 'Thêm tủ chiếu sáng mới';
  if (subtitle) {
    subtitle.textContent = cab
      ? 'Chỉnh sửa thông tin tủ chiếu sáng và tọa độ hiển thị trên bản đồ.'
      : 'Mã tủ tự động tăng; tủ mới tạo mặc định ở trạng thái Offline.';
  }
  if (submit) submit.textContent = cab ? 'Lưu thay đổi' : 'Tạo tủ';
  if (codeInput) codeInput.readOnly = true;

  if (cab) {
    codeInput.value = cab.id;
    document.getElementById('cabAreaInput').value = cab.areaId;
    document.getElementById('cabNameInput').value = cab.name;
    document.getElementById('cabAddressInput').value = cab.address;
    document.getElementById('cabDeviceIdInput').value = cab.imei || '';
    document.getElementById('cabLatInput').value = cab.viDo ?? '';
    document.getElementById('cabLngInput').value = cab.kinhDo ?? '';
    document.getElementById('cabDescInput').value = cab.description || '';
  } else {
    codeInput.value = generateNextCabinetCode();
    if (window.api) {
      window.api.get('/TuChieuSang/next-code').then((res) => {
        if (!editingCabinetId && res?.code && codeInput) {
          codeInput.value = String(res.code).trim();
        }
      }).catch(() => {});
    }
    const activeArea = document.getElementById('filterAreaSelect')?.value;
    const areaSelect = document.getElementById('cabAreaInput');
    if (areaSelect && activeArea && activeArea !== 'all') {
      areaSelect.value = activeArea;
      areaSelect.dispatchEvent(new Event('change'));
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeCabinetModal() {
  const modal = document.getElementById('modalCabinetForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  editingCabinetId = null;
}

function getFilteredCabinets() {
  const query = (document.getElementById('searchCabinetInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  return cabinetsData.filter((item) => {
    if (areaFilter !== 'all' && item.areaId !== areaFilter) return false;
    if (statusFilter === 'online' && !item.connected) return false;
    if (statusFilter === 'offline' && item.connected) return false;
    if (statusFilter === 'fault' && !item.hasFault) return false;
    if (!query) return true;
    return (
      item.id.toLowerCase().includes(query) ||
      (item.imei || '').toLowerCase().includes(query) ||
      item.name.toLowerCase().includes(query) ||
      item.address.toLowerCase().includes(query) ||
      item.areaName.toLowerCase().includes(query)
    );
  });
}

function updateBulkDeleteCabinetsUi(filtered = null) {
  const validIds = new Set(cabinetsData.map((c) => c.id));
  [...selectedCabinetIds].forEach((id) => {
    if (!validIds.has(id)) selectedCabinetIds.delete(id);
  });

  const editable = canEditCabinets();
  const bulkBtn = document.getElementById('btnBulkDeleteCabinets');
  const bulkLabel = document.getElementById('bulkDeleteCabinetsLabel');
  const thSelectAll = document.getElementById('thSelectAllCabinets');
  const selectAllCb = document.getElementById('selectAllCabinetsCheckbox');

  if (thSelectAll) thSelectAll.style.display = editable ? '' : 'none';
  if (bulkBtn) {
    bulkBtn.style.display = editable ? '' : 'none';
    bulkBtn.disabled = selectedCabinetIds.size === 0;
  }
  if (bulkLabel) {
    bulkLabel.textContent = selectedCabinetIds.size > 0
      ? `Xóa đã chọn (${selectedCabinetIds.size})`
      : 'Xóa đã chọn';
  }

  if (selectAllCb) {
    const visibleList = filtered ?? getFilteredCabinets();
    const visibleSelectedCount = visibleList.filter((c) => selectedCabinetIds.has(c.id)).length;
    selectAllCb.disabled = !editable || visibleList.length === 0;
    selectAllCb.checked = visibleList.length > 0 && visibleSelectedCount === visibleList.length;
    selectAllCb.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleList.length;
  }
}

function renderCabinetsTable() {
  const tbody = document.getElementById('cabinetsTableBody');
  if (!tbody) return;

  const filtered = getFilteredCabinets();
  const editable = canEditCabinets();

  const countLabel = document.getElementById('cabinetCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${cabinetsData.length} tủ`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${editable ? 11 : 10}" class="py-10 text-center text-slate-400">
          ${cabinetsData.length ? 'Không có tủ chiếu sáng nào phù hợp bộ lọc.' : 'Chưa có tủ chiếu sáng nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    updateBulkDeleteCabinetsUi(filtered);
    return;
  }

  tbody.innerHTML = filtered.map((item) => {
    const isChecked = selectedCabinetIds.has(item.id);
    const checkboxCell = editable
      ? `
        <td class="py-3.5 px-3 text-center" onclick="event.stopPropagation()">
          <input type="checkbox" class="cabinet-select-checkbox w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer" data-cabinet-id="${escapeHtml(item.id)}" ${isChecked ? 'checked' : ''} aria-label="Chọn tủ ${escapeHtml(item.id)}">
        </td>
      `
      : '';

    const connBadge = item.hasFault || item.cabInfo.tone === 'danger'
      ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>${item.connected ? 'Online · Sự cố' : 'Offline'}</span>`
      : item.connected
        ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Online</span>'
        : '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Offline</span>';

    const powerText = item.cabInfo.tone === 'normal'
      ? `<span class="font-semibold text-emerald-600" title="${escapeHtml(item.cabInfo.powerDetail)}">${escapeHtml(item.cabInfo.powerShort)}</span>`
      : item.cabInfo.tone === 'warning'
        ? `<span class="font-semibold text-amber-600" title="${escapeHtml(item.cabInfo.powerDetail)}">${escapeHtml(item.cabInfo.powerShort)}</span>`
        : `<span class="font-semibold text-rose-600" title="${escapeHtml(item.cabInfo.powerDetail)}">${escapeHtml(item.cabInfo.powerShort)}</span>`;

    const alertBadge = item.openAlerts > 0
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">${item.openAlerts}</span>`
      : '<span class="text-slate-400 font-mono">0</span>';

    return `
      <tr class="cabinet-row ${isChecked ? 'bg-rose-50/40' : ''} hover:bg-slate-50/90 transition-colors cursor-pointer" data-cabinet-id="${escapeHtml(item.id)}">
        ${checkboxCell}
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">${escapeHtml(item.imei || '—')}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.areaName)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.address)}">${escapeHtml(item.address || '—')}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap">${connBadge}</td>
        <td class="py-3.5 px-4 text-center">${powerText}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.routesCount}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.lampsCount}</td>
        <td class="py-3.5 px-4 text-center">${alertBadge}</td>
      </tr>
    `;
  }).join('');

  updateBulkDeleteCabinetsUi(filtered);
}

async function loadCabinetsFromApi() {
  const tbody = document.getElementById('cabinetsTableBody');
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
    const areaMap = new Map(areasList.map((a) => [
      String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim(),
      String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || '').trim()
    ]));

    const cabinets = (Array.isArray(apiCabinets) ? apiCabinets : []).filter((c) => !readField(c, 'daXoa', 'DaXoa'));
    const routes = (Array.isArray(apiRoutes) ? apiRoutes : []).filter((r) => !readField(r, 'daXoa', 'DaXoa'));
    const lights = (Array.isArray(apiLights) ? apiLights : []).filter((l) => !readField(l, 'daXoa', 'DaXoa'));
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 1);

    cabinetsData = cabinets.map((c) => {
      const id = String(readField(c, 'maTu', 'MaTu') || '').trim();
      const areaId = String(readField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const cabRoutes = routes.filter((r) => String(readField(r, 'maTu', 'MaTu') || '').trim() === id);
      const routeIds = new Set(cabRoutes.map((r) => String(readField(r, 'maTuyen', 'MaTuyen') || '').trim()));
      const cabLamps = lights.filter((l) => routeIds.has(String(readField(l, 'maTuyen', 'MaTuyen') || '').trim()));
      const lampIds = new Set(cabLamps.map((l) => String(readField(l, 'maDen', 'MaDen') || '').trim()));

      const cabOpenAlerts = openAlerts.filter((a) => {
        const aTu = String(readField(a, 'maTu', 'MaTu') || '').trim();
        const aTuyen = String(readField(a, 'maTuyen', 'MaTuyen') || '').trim();
        const aDen = String(readField(a, 'maDen', 'MaDen') || '').trim();
        return aTu === id || (aTuyen && routeIds.has(aTuyen)) || (aDen && lampIds.has(aDen));
      });

      const hasRouteFault = cabRoutes.some((r) => Number(readField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2);
      const hasLampFault = cabLamps.some((l) => Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2);
      const cabInfo = window.getCabinetStateInfo(c);

      return {
        id,
        name: String(readField(c, 'tenTu', 'TenTu') || id),
        areaId,
        areaName: areaMap.get(areaId) || areaId || '—',
        address: String(readField(c, 'diaChi', 'DiaChi') || ''),
        imei: String(readField(c, 'maIMEI', 'MaIMEI') || ''),
        viDo: readField(c, 'viDo', 'ViDo'),
        kinhDo: readField(c, 'kinhDo', 'KinhDo'),
        description: String(readField(c, 'moTa', 'MoTa') || ''),
        connected: cabInfo.isOnline,
        cabInfo,
        routesCount: cabRoutes.length,
        lampsCount: cabLamps.length,
        openAlerts: cabOpenAlerts.length,
        hasFault: cabOpenAlerts.length > 0 || hasRouteFault || hasLampFault || cabInfo.tone === 'danger'
      };
    });

    populateAreaControls();
    updateSummaryStats();
    renderCabinetsTable();
  } catch (error) {
    console.error('Lỗi tải danh sách tủ:', error);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="10" class="py-10 text-center text-rose-600">Không tải được dữ liệu tủ: ${escapeHtml(error.message)}</td></tr>`;
    }
    showToast(`Không tải được dữ liệu tủ: ${error.message}`, 'error');
  }
}

async function deleteSelectedCabinets() {
  const ids = [...selectedCabinetIds];
  if (!ids.length) {
    showToast('Vui lòng chọn ít nhất một tủ để xóa.', 'error');
    return;
  }

  const selectedCabs = cabinetsData.filter((c) => selectedCabinetIds.has(c.id));
  const totalRoutes = selectedCabs.reduce((sum, c) => sum + (c.routesCount || 0), 0);
  const totalLamps = selectedCabs.reduce((sum, c) => sum + (c.lampsCount || 0), 0);
  const hasChildren = totalRoutes > 0 || totalLamps > 0;
  const cascadeMsg = hasChildren
    ? `\n\nLưu ý: Tất cả ${totalRoutes} tuyến và ${totalLamps} điểm đèn thuộc các tủ này cũng sẽ bị xóa mềm theo.`
    : '';

  if (!confirm(`Bạn có chắc muốn xóa mềm ${ids.length} tủ đã chọn (${ids.join(', ')})?${cascadeMsg}`)) return;

  const bulkBtn = document.getElementById('btnBulkDeleteCabinets');
  if (bulkBtn) bulkBtn.disabled = true;

  try {
    let resultMsg = '';
    try {
      const res = await window.api.post('/TuChieuSang/xoa-nhieu', { ids });
      resultMsg = res?.message || `Đã xóa mềm ${ids.length} tủ chiếu sáng.`;
    } catch (bulkErr) {
      if (bulkErr?.status === 404 || bulkErr?.status === 405) {
        let deleted = 0;
        for (const id of ids) {
          await window.api.delete(`/TuChieuSang/${encodeURIComponent(id)}`);
          deleted++;
        }
        resultMsg = `Đã xóa mềm ${deleted} tủ chiếu sáng.`;
      } else {
        throw bulkErr;
      }
    }

    selectedCabinetIds.clear();
    showToast(resultMsg);
    await loadCabinetsFromApi();
  } catch (error) {
    showToast(error.message || 'Không xóa được các tủ đã chọn.', 'error');
    updateBulkDeleteCabinetsUi();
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
  const addBtn = document.getElementById('btnOpenAddCabinetModal');
  if (addBtn && !canEditCabinets()) {
    addBtn.style.display = 'none';
  }
  const bulkDeleteBtn = document.getElementById('btnBulkDeleteCabinets');
  if (bulkDeleteBtn && !canEditCabinets()) {
    bulkDeleteBtn.style.display = 'none';
  }

  addBtn?.addEventListener('click', () => openCabinetModal());
  bulkDeleteBtn?.addEventListener('click', deleteSelectedCabinets);
  document.getElementById('btnRefreshCabinets')?.addEventListener('click', loadCabinetsFromApi);
  ['btnCloseCabinetModal', 'btnCancelCabinetModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeCabinetModal);
  });
  document.getElementById('modalCabinetForm')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalCabinetForm') closeCabinetModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('modalCabinetForm')?.classList.contains('hidden')) {
      closeCabinetModal();
    }
  });

  document.getElementById('btnSuggestCabCoords')?.addEventListener('click', () => {
    const areaId = document.getElementById('cabAreaInput')?.value.trim();
    const coords = suggestCoordsForArea(areaId);
    document.getElementById('cabLatInput').value = coords.lat;
    document.getElementById('cabLngInput').value = coords.lng;
  });

  document.getElementById('cabAreaInput')?.addEventListener('change', (e) => {
    if (editingCabinetId) return;
    const areaId = String(e.target.value || '').trim();
    if (!areaId) return;
    const latInput = document.getElementById('cabLatInput');
    const lngInput = document.getElementById('cabLngInput');
    const isAuto = (!latInput.value.trim() && !lngInput.value.trim()) || latInput.dataset.autoFilled === '1';
    if (isAuto) {
      const coords = suggestCoordsForArea(areaId);
      latInput.value = coords.lat;
      lngInput.value = coords.lng;
      latInput.dataset.autoFilled = '1';
    }
  });

  ['cabLatInput', 'cabLngInput'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      const latEl = document.getElementById('cabLatInput');
      if (latEl) delete latEl.dataset.autoFilled;
    });
  });

  document.getElementById('formCabinet')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('cabSubmitButton');
    const code = document.getElementById('cabCodeInput').value.trim() || generateNextCabinetCode();
    const areaId = document.getElementById('cabAreaInput').value.trim();
    const name = document.getElementById('cabNameInput').value.trim();
    const address = document.getElementById('cabAddressInput').value.trim();
    const deviceId = document.getElementById('cabDeviceIdInput').value.trim();
    const latRaw = document.getElementById('cabLatInput').value.trim();
    const lngRaw = document.getElementById('cabLngInput').value.trim();
    const desc = document.getElementById('cabDescInput').value.trim();

    if (!areaId || !name || !address) {
      showToast('Vui lòng chọn khu vực, nhập tên tủ và địa chỉ lắp đặt.', 'error');
      return;
    }

    let viDo = latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    let kinhDo = lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
    if ((viDo === null) !== (kinhDo === null)) {
      showToast('Nếu nhập tọa độ GPS phải nhập cả Vĩ độ và Kinh độ.', 'error');
      return;
    }

    if (!editingCabinetId && viDo === null && kinhDo === null) {
      const coords = suggestCoordsForArea(areaId);
      viDo = coords.lat;
      kinhDo = coords.lng;
    }

    const prevText = submitBtn?.textContent;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang lưu...';
    }

    try {
      if (editingCabinetId) {
        await window.api.put(`/TuChieuSang/${encodeURIComponent(editingCabinetId)}`, {
          tenTu: name,
          diaChi: address,
          maKhuVuc: areaId,
          maIMEI: deviceId,
          viDo,
          kinhDo,
          moTa: desc || null
        });
        showToast(`Đã cập nhật tủ ${editingCabinetId}.`);
      } else {
        const created = await window.api.post('/TuChieuSang', {
          maTu: code,
          tenTu: name,
          diaChi: address,
          maKhuVuc: areaId,
          maIMEI: deviceId || null,
          viDo,
          kinhDo,
          moTa: desc || null,
          trangThaiHoatDong: false,
          nguonChinh: true,
          nguonPhu: 0,
          cheDoVanHanh: 0
        });
        const createdId = String(readField(created, 'maTu', 'MaTu') || code).trim();
        showToast(`Đã thêm tủ ${createdId} (mặc định Offline).`);
      }
      closeCabinetModal();
      await loadCabinetsFromApi();
    } catch (error) {
      showToast(error.message || 'Không lưu được tủ chiếu sáng.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  });

  ['searchCabinetInput', 'filterAreaSelect', 'filterStatusSelect'].forEach((id) => {
    const el = document.getElementById(id);
    el?.addEventListener(id === 'searchCabinetInput' ? 'input' : 'change', renderCabinetsTable);
  });

  document.getElementById('selectAllCabinetsCheckbox')?.addEventListener('change', (e) => {
    const filtered = getFilteredCabinets();
    if (e.target.checked) {
      filtered.forEach((c) => selectedCabinetIds.add(c.id));
    } else {
      filtered.forEach((c) => selectedCabinetIds.delete(c.id));
    }
    renderCabinetsTable();
  });

  document.getElementById('cabinetsTableBody')?.addEventListener('change', (event) => {
    const cb = event.target.closest('input.cabinet-select-checkbox');
    if (!cb) return;
    const id = cb.dataset.cabinetId;
    if (!id) return;
    if (cb.checked) selectedCabinetIds.add(id);
    else selectedCabinetIds.delete(id);
    const row = cb.closest('tr.cabinet-row');
    if (row) row.classList.toggle('bg-rose-50/40', cb.checked);
    updateBulkDeleteCabinetsUi();
  });

  document.getElementById('cabinetsTableBody')?.addEventListener('click', (event) => {
    if (event.target.closest('input.cabinet-select-checkbox')) return;
    const row = event.target.closest('tr.cabinet-row');
    if (row && !event.target.closest('a, button')) {
      window.location.href = `cabinets-detail.html?id=${encodeURIComponent(row.dataset.cabinetId)}`;
    }
  });

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadCabinetsFromApi();
});
