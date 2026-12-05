/**
 * SmartLight Municipal IoT - Light Management & Detail Logic (light-detail.html)
 * Hiển thị danh sách tất cả điểm đèn đang có, lọc liên hoàn theo Khu vực / Tủ / Tuyến / Trạng thái,
 * và xem chi tiết thông số từng điểm đèn khi chọn hoặc truy cập kèm ?id=...
 */

let lampsData = [];
let areasList = [];
let cabinetsList = [];
let routesList = [];
let editingLampId = null;
let selectedLampId = (new URLSearchParams(window.location.search).get('id') || '').trim();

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

function fmtNumber(val, digits = 1) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '--';
}

function fmtDateTime(val) {
  if (!val) return 'Chưa có dữ liệu';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? 'Chưa có dữ liệu' : d.toLocaleString('vi-VN');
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

function canEditLamps() {
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.role?.canWriteDevices);
  }
  return true;
}

function lampStatusBadge(status) {
  const st = Number(status);
  if (st === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Đang bật</span>';
  }
  if (st === 2) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Đang tắt</span>';
  }
  if (st === 3) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10.5px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10.5px] font-semibold border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Chưa xác định</span>';
}

function populateModalRoutes() {
  const modalSelect = document.getElementById('lampRouteInput');
  if (!modalSelect) return;
  modalSelect.replaceChildren(new Option('Chọn tuyến...', ''));
  routesList.forEach((r) => {
    const id = String(readField(r, 'maTuyen', 'MaTuyen') || '').trim();
    const name = String(readField(r, 'tenTuyen', 'TenTuyen') || id);
    modalSelect.add(new Option(`${id} – ${name}`, id));
  });
}

function populateAreaFilter() {
  const areaSelect = document.getElementById('filterAreaSelect');
  if (!areaSelect) return;
  const prev = areaSelect.value || 'all';
  areaSelect.replaceChildren(new Option('Tất cả khu vực', 'all'));
  areasList.forEach((a) => {
    const id = String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
    const name = String(readField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
    areaSelect.add(new Option(`${id} – ${name}`, id));
  });
  areaSelect.value = [...areaSelect.options].some((o) => o.value === prev) ? prev : 'all';
}

function refreshCabinetFilter() {
  const areaVal = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabSelect = document.getElementById('filterCabinetSelect');
  if (!cabSelect) return;
  const prev = cabSelect.value || 'all';
  cabSelect.replaceChildren(new Option('Tất cả tủ chiếu sáng', 'all'));
  cabinetsList
    .filter((c) => areaVal === 'all' || String(readField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim() === areaVal)
    .forEach((c) => {
      const id = String(readField(c, 'maTu', 'MaTu') || '').trim();
      const name = String(readField(c, 'tenTu', 'TenTu') || id);
      cabSelect.add(new Option(`${id} – ${name}`, id));
    });
  cabSelect.value = [...cabSelect.options].some((o) => o.value === prev) ? prev : 'all';
}

function refreshRouteFilter() {
  const areaVal = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabVal = document.getElementById('filterCabinetSelect')?.value || 'all';
  const routeSelect = document.getElementById('filterRouteSelect');
  if (!routeSelect) return;

  const cabAreaMap = new Map(cabinetsList.map((c) => [
    String(readField(c, 'maTu', 'MaTu') || '').trim(),
    String(readField(c, 'maKhuVuc', 'MaKhuVuc') || '').trim()
  ]));

  const prev = routeSelect.value || 'all';
  routeSelect.replaceChildren(new Option('Tất cả tuyến chiếu sáng', 'all'));
  routesList
    .filter((r) => {
      const rCab = String(readField(r, 'maTu', 'MaTu') || '').trim();
      const rArea = cabAreaMap.get(rCab) || '';
      if (areaVal !== 'all' && rArea !== areaVal) return false;
      if (cabVal !== 'all' && rCab !== cabVal) return false;
      return true;
    })
    .forEach((r) => {
      const id = String(readField(r, 'maTuyen', 'MaTuyen') || '').trim();
      const name = String(readField(r, 'tenTuyen', 'TenTuyen') || id);
      routeSelect.add(new Option(`${id} – ${name}`, id));
    });
  routeSelect.value = [...routeSelect.options].some((o) => o.value === prev) ? prev : 'all';
}

function updateSummaryStats() {
  document.getElementById('statTotalLamps').textContent = String(lampsData.length);
  document.getElementById('statOnLamps').textContent = String(lampsData.filter((l) => l.status === 1).length);
  document.getElementById('statOffLamps').textContent = String(lampsData.filter((l) => l.status === 2).length);
  document.getElementById('statFaultLamps').textContent = String(lampsData.filter((l) => l.status === 3).length);
}

function showSelectedLampDetail(lampId) {
  const panel = document.getElementById('selectedLampPanel');
  if (!panel) return;

  const lamp = lampsData.find((l) => l.id === lampId);
  if (!lamp) {
    panel.classList.add('hidden');
    return;
  }

  selectedLampId = lamp.id;
  document.getElementById('detailLampCode').textContent = lamp.id;
  document.getElementById('detailLampTitle').textContent = `${lamp.name} (${lamp.type})`;
  document.getElementById('detailLampStatusBadge').innerHTML = lampStatusBadge(lamp.status);

  document.getElementById('detailLampDim').textContent = `${lamp.dim}%`;
  document.getElementById('detailLampVoltage').textContent = lamp.voltage > 0 ? `${fmtNumber(lamp.voltage, 1)} V` : '--';
  document.getElementById('detailLampCurrent').textContent = lamp.current > 0 ? `${fmtNumber(lamp.current, 2)} A` : '--';
  document.getElementById('detailLampPower').textContent = `${lamp.actualPower > 0 ? `${fmtNumber(lamp.actualPower, 1)}W` : '--'} / ${lamp.ratedPower ? `${lamp.ratedPower}W` : '--'}`;
  document.getElementById('detailLampTemp').textContent = lamp.temp > 0 ? `${fmtNumber(lamp.temp, 1)} °C` : '--';
  document.getElementById('detailLampLastMeasure').textContent = fmtDateTime(lamp.lastMeasure);
  document.getElementById('detailLampLocation').textContent = lamp.location || '—';

  const routeLink = document.getElementById('detailLampRouteLink');
  if (routeLink) {
    routeLink.textContent = lamp.routeId ? `${lamp.routeId} – ${lamp.routeName}` : '—';
    routeLink.href = lamp.routeId ? `route-detail.html?id=${encodeURIComponent(lamp.routeId)}` : 'routes.html';
  }
  const cabLink = document.getElementById('detailLampCabinetLink');
  if (cabLink) {
    cabLink.textContent = lamp.cabinetId ? `${lamp.cabinetId} – ${lamp.cabinetName}` : '—';
    cabLink.href = lamp.cabinetId ? `cabinets-detail.html?id=${encodeURIComponent(lamp.cabinetId)}` : 'cabinets.html';
  }
  const areaLink = document.getElementById('detailLampAreaLink');
  if (areaLink) {
    areaLink.textContent = lamp.areaId ? `${lamp.areaId} – ${lamp.areaName}` : '—';
    areaLink.href = lamp.areaId ? `area-detail.html?id=${encodeURIComponent(lamp.areaId)}` : 'areas.html';
  }

  panel.classList.remove('hidden');

  const url = new URL(window.location);
  url.searchParams.set('id', lamp.id);
  window.history.replaceState({}, '', url);
}

function closeSelectedLampDetail() {
  selectedLampId = '';
  document.getElementById('selectedLampPanel')?.classList.add('hidden');
  const url = new URL(window.location);
  url.searchParams.delete('id');
  window.history.replaceState({}, '', url);
  renderLampsTable();
}

function renderLampsTable() {
  const tbody = document.getElementById('lampsTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchLampInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabFilter = document.getElementById('filterCabinetSelect')?.value || 'all';
  const routeFilter = document.getElementById('filterRouteSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  const filtered = lampsData.filter((l) => {
    if (areaFilter !== 'all' && l.areaId !== areaFilter) return false;
    if (cabFilter !== 'all' && l.cabinetId !== cabFilter) return false;
    if (routeFilter !== 'all' && l.routeId !== routeFilter) return false;
    if (statusFilter !== 'all' && String(l.status) !== statusFilter) return false;
    if (!query) return true;
    return (
      l.id.toLowerCase().includes(query) ||
      l.name.toLowerCase().includes(query) ||
      l.location.toLowerCase().includes(query) ||
      l.routeName.toLowerCase().includes(query) ||
      l.cabinetName.toLowerCase().includes(query) ||
      l.areaName.toLowerCase().includes(query)
    );
  });

  const countLabel = document.getElementById('lampCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${lampsData.length} điểm đèn`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="11" class="py-10 text-center text-slate-400">
          ${lampsData.length ? 'Không có điểm đèn nào khớp điều kiện lọc.' : 'Chưa có điểm đèn nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    return;
  }

  const editable = canEditLamps();

  tbody.innerHTML = filtered.map((l) => {
    const isSelected = selectedLampId && l.id === selectedLampId;
    const rowHighlight = isSelected ? 'bg-blue-50/70' : '';
    const editBtns = editable
      ? `
        <button type="button" data-action="edit" data-lamp-id="${escapeHtml(l.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Chỉnh sửa">
          <span class="material-symbols-outlined text-[17px]">edit</span>
        </button>
        <button type="button" data-action="delete" data-lamp-id="${escapeHtml(l.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition" title="Xóa điểm đèn">
          <span class="material-symbols-outlined text-[17px]">delete</span>
        </button>
      `
      : '';

    return `
      <tr class="lamp-row hover:bg-slate-50/90 transition-colors cursor-pointer ${rowHighlight}" data-lamp-id="${escapeHtml(l.id)}">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(l.id)}</td>
        <td class="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(l.name)}</td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">
          <a href="route-detail.html?id=${encodeURIComponent(l.routeId)}" onclick="event.stopPropagation()" class="hover:text-primary hover:underline">${escapeHtml(l.routeName)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">
          <a href="cabinets-detail.html?id=${encodeURIComponent(l.cabinetId)}" onclick="event.stopPropagation()" class="hover:text-primary hover:underline">${escapeHtml(l.cabinetName)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">
          <a href="area-detail.html?id=${encodeURIComponent(l.areaId)}" onclick="event.stopPropagation()" class="hover:text-primary hover:underline">${escapeHtml(l.areaName)}</a>
        </td>
        <td class="py-3 px-4 text-center font-mono">${l.ratedPower ? `${l.ratedPower} W` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${l.dim}%</td>
        <td class="py-3 px-4 text-center font-mono">${l.temp > 0 ? `${fmtNumber(l.temp, 1)} °C` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono">${l.voltage > 0 ? `${fmtNumber(l.voltage, 1)}V / ${fmtNumber(l.current, 2)}A` : '—'}</td>
        <td class="py-3 px-4 text-center">${lampStatusBadge(l.status)}</td>
        <td class="py-3 px-4 text-center whitespace-nowrap" onclick="event.stopPropagation()">
          <button type="button" data-action="view" data-lamp-id="${escapeHtml(l.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Xem chi tiết">
            <span class="material-symbols-outlined text-[17px]">visibility</span>
          </button>
          ${editBtns}
        </td>
      </tr>
    `;
  }).join('');
}

async function loadLampsFromApi() {
  const tbody = document.getElementById('lampsTableBody');
  if (!window.api) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="11" class="py-10 text-center text-rose-600">Chưa nạp API client.</td></tr>';
    return;
  }

  try {
    const [apiAreas, apiCabinets, apiRoutes, apiLights] = await Promise.all([
      window.api.get('/KhuVuc'),
      window.api.get('/TuChieuSang'),
      window.api.get('/TuyenChieuSang'),
      window.api.get('/DiemDen')
    ]);

    areasList = (Array.isArray(apiAreas) ? apiAreas : []).filter((a) => !readField(a, 'daXoa', 'DaXoa'));
    cabinetsList = (Array.isArray(apiCabinets) ? apiCabinets : []).filter((c) => !readField(c, 'daXoa', 'DaXoa'));
    routesList = (Array.isArray(apiRoutes) ? apiRoutes : []).filter((r) => !readField(r, 'daXoa', 'DaXoa'));
    const lights = (Array.isArray(apiLights) ? apiLights : []).filter((l) => !readField(l, 'daXoa', 'DaXoa'));

    const areaMap = new Map(areasList.map((a) => [String(readField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim(), a]));
    const cabMap = new Map(cabinetsList.map((c) => [String(readField(c, 'maTu', 'MaTu') || '').trim(), c]));
    const routeMap = new Map(routesList.map((r) => [String(readField(r, 'maTuyen', 'MaTuyen') || '').trim(), r]));

    lampsData = lights.map((l) => {
      const id = String(readField(l, 'maDen', 'MaDen') || '').trim();
      const routeId = String(readField(l, 'maTuyen', 'MaTuyen') || '').trim();
      const route = routeMap.get(routeId);
      const cabinetId = route ? String(readField(route, 'maTu', 'MaTu') || '').trim() : '';
      const cab = cabMap.get(cabinetId);
      const areaId = cab ? String(readField(cab, 'maKhuVuc', 'MaKhuVuc') || '').trim() : '';
      const area = areaMap.get(areaId);

      return {
        id,
        name: String(readField(l, 'tenDen', 'TenDen') || id),
        type: String(readField(l, 'loaiBongDen', 'LoaiBongDen') || 'LED'),
        location: String(readField(l, 'viTri', 'ViTri') || ''),
        routeId,
        routeName: route ? String(readField(route, 'tenTuyen', 'TenTuyen') || routeId) : (routeId || '—'),
        cabinetId,
        cabinetName: cab ? String(readField(cab, 'tenTu', 'TenTu') || cabinetId) : (cabinetId || '—'),
        areaId,
        areaName: area ? String(readField(area, 'tenPhuongXa', 'TenPhuongXa') || areaId) : (areaId || '—'),
        ratedPower: Number(readField(l, 'congSuat', 'CongSuat') ?? 0),
        actualPower: Number(readField(l, 'congSuatThucTe', 'CongSuatThucTe') ?? 0),
        voltage: Number(readField(l, 'dienAp', 'DienAp') ?? 0),
        current: Number(readField(l, 'dongDien', 'DongDien') ?? 0),
        temp: Number(readField(l, 'nhietDoLed', 'NhietDoLed') ?? 0),
        dim: Number(readField(l, 'doSang', 'DoSang') ?? 0),
        status: Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0),
        lastMeasure: readField(l, 'lanDoCuoi', 'LanDoCuoi'),
        viDo: readField(l, 'viDo', 'ViDo'),
        kinhDo: readField(l, 'kinhDo', 'KinhDo'),
        description: String(readField(l, 'moTa', 'MoTa') || '')
      };
    });

    populateAreaFilter();
    refreshCabinetFilter();
    refreshRouteFilter();
    populateModalRoutes();
    updateSummaryStats();
    renderLampsTable();

    if (selectedLampId) {
      showSelectedLampDetail(selectedLampId);
    }
  } catch (error) {
    console.error('Lỗi tải danh sách điểm đèn:', error);
    if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="py-10 text-center text-rose-600">Không tải được danh sách điểm đèn: ${escapeHtml(error.message)}</td></tr>`;
    showToast(`Không tải được danh sách điểm đèn: ${error.message}`, 'error');
  }
}

function openLampModal(lamp = null) {
  const modal = document.getElementById('modalLampForm');
  const form = document.getElementById('formLamp');
  const title = document.getElementById('lampModalTitle');
  const submit = document.getElementById('lampSubmitButton');
  const codeInput = document.getElementById('lampCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingLampId = lamp?.id || null;
  if (title) title.textContent = lamp ? `Chỉnh sửa điểm đèn ${lamp.id}` : 'Thêm điểm đèn mới';
  if (submit) submit.textContent = lamp ? 'Lưu thay đổi' : 'Tạo điểm đèn';
  if (codeInput) codeInput.readOnly = Boolean(lamp);

  if (lamp) {
    document.getElementById('lampCodeInput').value = lamp.id;
    document.getElementById('lampRouteInput').value = lamp.routeId;
    document.getElementById('lampNameInput').value = lamp.name;
    document.getElementById('lampTypeInput').value = lamp.type || 'LED';
    document.getElementById('lampLocationInput').value = lamp.location;
    document.getElementById('lampPowerInput').value = lamp.ratedPower || 120;
    document.getElementById('lampLatInput').value = lamp.viDo ?? '';
    document.getElementById('lampLngInput').value = lamp.kinhDo ?? '';
    document.getElementById('lampDescInput').value = lamp.description || '';
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeLampModal() {
  const modal = document.getElementById('modalLampForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  const codeInput = document.getElementById('lampCodeInput');
  if (codeInput) codeInput.readOnly = false;
  editingLampId = null;
}

async function deleteLamp(id) {
  const lamp = lampsData.find((l) => l.id === id);
  if (!lamp) return;
  if (!confirm(`Bạn có chắc muốn xóa điểm đèn ${id} (${lamp.name})?`)) return;

  try {
    await window.api.delete(`/DiemDen/${encodeURIComponent(id)}`);
    if (selectedLampId === id) closeSelectedLampDetail();
    showToast(`Đã xóa điểm đèn ${id}.`);
    await loadLampsFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được điểm đèn ${id}.`, 'error');
  }
}

const daysClock = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
function updateClock() {
  const now = new Date();
  const el = document.getElementById('liveClockDisplay');
  if (el) el.textContent = `${daysClock[now.getDay()]}, ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN')}`;
}

document.addEventListener('DOMContentLoaded', () => {
  const addBtn = document.getElementById('btnOpenAddLampModal');
  if (addBtn && !canEditLamps()) addBtn.style.display = 'none';

  addBtn?.addEventListener('click', () => openLampModal());
  document.getElementById('btnRefreshLights')?.addEventListener('click', loadLampsFromApi);
  document.getElementById('btnCloseDetailPanel')?.addEventListener('click', closeSelectedLampDetail);
  ['btnCloseLampModal', 'btnCancelLampModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeLampModal);
  });

  document.getElementById('formLamp')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('lampSubmitButton');
    const code = document.getElementById('lampCodeInput').value.trim();
    const routeId = document.getElementById('lampRouteInput').value.trim();
    const name = document.getElementById('lampNameInput').value.trim();
    const type = document.getElementById('lampTypeInput').value.trim() || 'LED';
    const location = document.getElementById('lampLocationInput').value.trim();
    const powerRaw = document.getElementById('lampPowerInput').value.trim();
    const latRaw = document.getElementById('lampLatInput').value.trim();
    const lngRaw = document.getElementById('lampLngInput').value.trim();
    const desc = document.getElementById('lampDescInput').value.trim();

    if (!code || !routeId || !name || !location) {
      showToast('Vui lòng nhập đầy đủ mã đèn, tuyến, tên đèn và vị trí.', 'error');
      return;
    }

    const viDo = latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const kinhDo = lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
    if ((viDo === null) !== (kinhDo === null)) {
      showToast('Nếu nhập tọa độ GPS phải nhập cả Vĩ độ và Kinh độ.', 'error');
      return;
    }

    const congSuat = powerRaw !== '' && Number(powerRaw) > 0 ? Number(powerRaw) : null;
    const prevText = submitBtn?.textContent;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang lưu...';
    }

    try {
      if (editingLampId) {
        await window.api.put(`/DiemDen/${encodeURIComponent(editingLampId)}`, {
          tenDen: name,
          loaiBongDen: type,
          viTri: location,
          maTuyen: routeId,
          congSuat,
          viDo,
          kinhDo,
          moTa: desc || null
        });
        showToast(`Đã cập nhật điểm đèn ${editingLampId}.`);
      } else {
        await window.api.post('/DiemDen', {
          maDen: code,
          tenDen: name,
          loaiBongDen: type,
          viTri: location,
          maTuyen: routeId,
          congSuat,
          viDo,
          kinhDo,
          moTa: desc || null,
          doSang: 0,
          trangThaiHoatDong: 0
        });
        showToast(`Đã thêm điểm đèn ${code}.`);
      }
      closeLampModal();
      await loadLampsFromApi();
    } catch (error) {
      showToast(error.message || 'Không lưu được điểm đèn.', 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  });

  document.getElementById('searchLampInput')?.addEventListener('input', renderLampsTable);
  document.getElementById('filterAreaSelect')?.addEventListener('change', () => {
    refreshCabinetFilter();
    refreshRouteFilter();
    renderLampsTable();
  });
  document.getElementById('filterCabinetSelect')?.addEventListener('change', () => {
    refreshRouteFilter();
    renderLampsTable();
  });
  document.getElementById('filterRouteSelect')?.addEventListener('change', renderLampsTable);
  document.getElementById('filterStatusSelect')?.addEventListener('change', renderLampsTable);

  document.getElementById('btnResetFilters')?.addEventListener('click', () => {
    document.getElementById('searchLampInput').value = '';
    document.getElementById('filterAreaSelect').value = 'all';
    refreshCabinetFilter();
    document.getElementById('filterCabinetSelect').value = 'all';
    refreshRouteFilter();
    document.getElementById('filterRouteSelect').value = 'all';
    document.getElementById('filterStatusSelect').value = 'all';
    renderLampsTable();
  });

  document.getElementById('lampsTableBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      event.stopPropagation();
      const { action, lampId } = btn.dataset;
      if (action === 'view') {
        showSelectedLampDetail(lampId);
        renderLampsTable();
        document.getElementById('selectedLampPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else if (action === 'edit') {
        const lamp = lampsData.find((l) => l.id === lampId);
        if (lamp) openLampModal(lamp);
      } else if (action === 'delete') {
        deleteLamp(lampId);
      }
      return;
    }

    const row = event.target.closest('tr.lamp-row');
    if (row && !event.target.closest('a, button')) {
      showSelectedLampDetail(row.dataset.lampId);
      renderLampsTable();
      document.getElementById('selectedLampPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadLampsFromApi();
});
