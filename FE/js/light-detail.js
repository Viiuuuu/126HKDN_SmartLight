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
const selectedLampIds = new Set();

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
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('lights.manage');
  }
  return true;
}

function canControlLamps() {
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('control.execute');
  }
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.policy?.canControlLights);
  }
  return true;
}

function generateNextLampCode() {
  let maxNum = 0;
  lampsData.forEach((l) => {
    const match = /^DEN(\d+)$/i.exec(String(l.id || '').trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  let candidate = '';
  do {
    maxNum += 1;
    candidate = `DEN${String(maxNum).padStart(5, '0')}`;
  } while (lampsData.some((l) => l.id.toUpperCase() === candidate));
  return candidate;
}

function suggestCoordsForRoute(routeId) {
  const cleanRouteId = String(routeId || '').trim();
  if (!cleanRouteId) return null;

  const route = routesList.find((r) => String(readField(r, 'maTuyen', 'MaTuyen') || '').trim() === cleanRouteId);
  const existingOnRoute = lampsData.filter((l) => l.routeId === cleanRouteId);
  const count = existingOnRoute.length;

  let linePts = [];
  if (route) {
    const rawGeo = readField(route, 'hinhDangGeoJson', 'HinhDangGeoJson');
    if (rawGeo) {
      try {
        const geo = typeof rawGeo === 'string' ? JSON.parse(rawGeo) : rawGeo;
        if (geo?.type === 'LineString' && Array.isArray(geo.coordinates)) {
          linePts = geo.coordinates
            .map((c) => (Array.isArray(c) && c.length >= 2 ? [Number(c[1]), Number(c[0])] : null))
            .filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
        }
      } catch (_) {
        linePts = [];
      }
    }
  }

  let lat = null;
  let lng = null;
  if (linePts.length >= 2) {
    // Nội suy vị trí theo các đỉnh trên tuyến để các đèn mới không trùng đè lên nhau
    const segCount = linePts.length - 1;
    const frac = ((count + 1) % (segCount + 3)) / (segCount + 3);
    const pos = Math.min(segCount - 0.0001, Math.max(0, frac * segCount));
    const idx = Math.floor(pos);
    const t = pos - idx;
    const p1 = linePts[idx];
    const p2 = linePts[idx + 1] || p1;
    lat = p1[0] + (p2[0] - p1[0]) * t + ((count % 2 === 0 ? 1 : -1) * 0.00004);
    lng = p1[1] + (p2[1] - p1[1]) * t + (count * 0.00005);
  } else if (existingOnRoute.length > 0 && Number.isFinite(Number(existingOnRoute[0].viDo)) && Number.isFinite(Number(existingOnRoute[0].kinhDo))) {
    const base = existingOnRoute[existingOnRoute.length - 1];
    lat = Number(base.viDo) + 0.00018;
    lng = Number(base.kinhDo) + 0.00015;
  } else if (route) {
    const cabId = String(readField(route, 'maTu', 'MaTu') || '').trim();
    const cab = cabinetsList.find((c) => String(readField(c, 'maTu', 'MaTu') || '').trim() === cabId);
    const cabLat = Number(readField(cab, 'viDo', 'ViDo'));
    const cabLng = Number(readField(cab, 'kinhDo', 'KinhDo'));
    if (Number.isFinite(cabLat) && Number.isFinite(cabLng)) {
      lat = cabLat + (count + 1) * 0.00022;
      lng = cabLng + (count + 1) * 0.00018;
    }
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    lat = 16.0544 + (count + 1) * 0.0002;
    lng = 108.2022 + (count + 1) * 0.0002;
  }

  return {
    lat: Number(lat.toFixed(7)),
    lng: Number(lng.toFixed(7))
  };
}

function lampStatusBadge(status) {
  const st = Number(status);
  if (st === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Hoạt động</span>';
  }
  if (st === 2) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10.5px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Không hoạt động</span>';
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
  document.getElementById('statOffLamps').textContent = String(lampsData.filter((l) => l.status === 0).length);
  document.getElementById('statFaultLamps').textContent = String(lampsData.filter((l) => l.status === 2).length);
}

function showSelectedLampDetail(lampId) {
  const modal = document.getElementById('modalLampDetail');
  if (!modal) return;

  const lamp = lampsData.find((l) => l.id === lampId);
  if (!lamp) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    return;
  }

  selectedLampId = lamp.id;
  document.getElementById('detailLampCode').textContent = lamp.id;
  const imeiEl = document.getElementById('detailLampImei');
  if (imeiEl) imeiEl.textContent = lamp.imei ? `IMEI: ${lamp.imei}` : 'Chưa gán IMEI';

  const editable = canEditLamps();
  const controllable = canControlLamps();
  const controlBtn = document.getElementById('btnDetailControlLamp');
  if (controlBtn) {
    controlBtn.href = `control.html?type=DEN&code=${encodeURIComponent(lamp.id)}`;
    controlBtn.classList.toggle('hidden', !controllable);
  }
  document.getElementById('btnReplaceLampImeiDetail')?.classList.toggle('hidden', !editable);
  document.getElementById('btnDetailEditLamp')?.classList.toggle('hidden', !editable);
  document.getElementById('btnDetailDeleteLamp')?.classList.toggle('hidden', !editable);

  document.getElementById('detailLampTitle').textContent = `${lamp.name} (${lamp.type})`;
  document.getElementById('detailLampStatusBadge').innerHTML = lampStatusBadge(lamp.status);

  document.getElementById('detailLampDim').textContent = `${lamp.dim}%`;
  document.getElementById('detailLampVoltage').textContent = lamp.voltage > 0 ? `${fmtNumber(lamp.voltage, 1)} V` : '--';
  document.getElementById('detailLampCurrent').textContent = lamp.current > 0 ? `${fmtNumber(lamp.current, 2)} A` : '--';
  document.getElementById('detailLampPower').textContent = `${lamp.actualPower > 0 ? `${fmtNumber(lamp.actualPower, 1)}W` : '--'} / ${lamp.ratedPower ? `${lamp.ratedPower}W` : '--'}`;
  document.getElementById('detailLampTemp').textContent = lamp.temp > 0 ? `${fmtNumber(lamp.temp, 1)} °C` : '--';
  document.getElementById('detailLampLastMeasure').textContent = fmtDateTime(lamp.lastMeasure);
  document.getElementById('detailLampLocation').textContent = lamp.location || '—';

  const typeEl = document.getElementById('detailLampType');
  if (typeEl) typeEl.textContent = lamp.type || 'LED';

  const coordsEl = document.getElementById('detailLampCoords');
  if (coordsEl) {
    const hasCoords = lamp.viDo !== null && lamp.viDo !== undefined && lamp.kinhDo !== null && lamp.kinhDo !== undefined && lamp.viDo !== '' && lamp.kinhDo !== '';
    coordsEl.textContent = hasCoords ? `${Number(lamp.viDo).toFixed(6)}, ${Number(lamp.kinhDo).toFixed(6)}` : 'Chưa có tọa độ';
  }

  const descEl = document.getElementById('detailLampDescription');
  if (descEl) descEl.textContent = lamp.description || 'Không có mô tả';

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

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const url = new URL(window.location);
  url.searchParams.set('id', lamp.id);
  window.history.replaceState({}, '', url);
}

function closeSelectedLampDetail() {
  selectedLampId = '';
  const modal = document.getElementById('modalLampDetail');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  const url = new URL(window.location);
  url.searchParams.delete('id');
  window.history.replaceState({}, '', url);
  renderLampsTable();
}

function getFilteredLamps() {
  const query = (document.getElementById('searchLampInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const cabFilter = document.getElementById('filterCabinetSelect')?.value || 'all';
  const routeFilter = document.getElementById('filterRouteSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  return lampsData.filter((l) => {
    if (areaFilter !== 'all' && l.areaId !== areaFilter) return false;
    if (cabFilter !== 'all' && l.cabinetId !== cabFilter) return false;
    if (routeFilter !== 'all' && l.routeId !== routeFilter) return false;
    if (statusFilter !== 'all' && String(l.status) !== statusFilter) return false;
    if (!query) return true;
    return (
      l.id.toLowerCase().includes(query) ||
      (l.imei || '').toLowerCase().includes(query) ||
      l.name.toLowerCase().includes(query) ||
      l.location.toLowerCase().includes(query) ||
      l.routeName.toLowerCase().includes(query) ||
      l.cabinetName.toLowerCase().includes(query) ||
      l.areaName.toLowerCase().includes(query)
    );
  });
}

function updateBulkDeleteLampsUi(filtered = null) {
  const validIds = new Set(lampsData.map((l) => l.id));
  [...selectedLampIds].forEach((id) => {
    if (!validIds.has(id)) selectedLampIds.delete(id);
  });

  const editable = canEditLamps();
  const bulkBtn = document.getElementById('btnBulkDeleteLamps');
  const bulkLabel = document.getElementById('bulkDeleteLampsLabel');
  const thSelectAll = document.getElementById('thSelectAllLamps');
  const selectAllCb = document.getElementById('selectAllLampsCheckbox');

  if (thSelectAll) thSelectAll.style.display = editable ? '' : 'none';
  if (bulkBtn) {
    bulkBtn.style.display = editable ? '' : 'none';
    bulkBtn.disabled = selectedLampIds.size === 0;
  }
  if (bulkLabel) {
    bulkLabel.textContent = selectedLampIds.size > 0
      ? `Xóa đã chọn (${selectedLampIds.size})`
      : 'Xóa đã chọn';
  }

  if (selectAllCb) {
    const visibleList = filtered ?? getFilteredLamps();
    const visibleSelectedCount = visibleList.filter((l) => selectedLampIds.has(l.id)).length;
    selectAllCb.disabled = !editable || visibleList.length === 0;
    selectAllCb.checked = visibleList.length > 0 && visibleSelectedCount === visibleList.length;
    selectAllCb.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleList.length;
  }
}

function renderLampsTable() {
  const tbody = document.getElementById('lampsTableBody');
  if (!tbody) return;

  const filtered = getFilteredLamps();
  const editable = canEditLamps();

  const countLabel = document.getElementById('lampCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${lampsData.length} điểm đèn`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${editable ? 12 : 11}" class="py-10 text-center text-slate-400">
          ${lampsData.length ? 'Không có điểm đèn nào khớp điều kiện lọc.' : 'Chưa có điểm đèn nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    updateBulkDeleteLampsUi(filtered);
    return;
  }

  tbody.innerHTML = filtered.map((l) => {
    const isSelected = selectedLampId && l.id === selectedLampId;
    const isChecked = selectedLampIds.has(l.id);
    const rowHighlight = isChecked ? 'bg-rose-50/40' : (isSelected ? 'bg-blue-50/70' : '');
    const checkboxCell = editable
      ? `
        <td class="py-3 px-3 text-center" onclick="event.stopPropagation()">
          <input type="checkbox" class="lamp-select-checkbox w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer" data-lamp-id="${escapeHtml(l.id)}" ${isChecked ? 'checked' : ''} aria-label="Chọn điểm đèn ${escapeHtml(l.id)}">
        </td>
      `
      : '';

    return `
      <tr class="lamp-row hover:bg-slate-50/90 transition-colors cursor-pointer ${rowHighlight}" data-lamp-id="${escapeHtml(l.id)}">
        ${checkboxCell}
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(l.id)}</td>
        <td class="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">${escapeHtml(l.imei || '—')}</td>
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
      </tr>
    `;
  }).join('');

  updateBulkDeleteLampsUi(filtered);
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
        imei: String(readField(l, 'maIMEI', 'MaIMEI') || '').trim(),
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
    if (tbody) tbody.innerHTML = `<tr><td colspan="12" class="py-10 text-center text-rose-600">Không tải được danh sách điểm đèn: ${escapeHtml(error.message)}</td></tr>`;
    showToast(`Không tải được danh sách điểm đèn: ${error.message}`, 'error');
  }
}

function openLampModal(lamp = null) {
  const modal = document.getElementById('modalLampForm');
  const form = document.getElementById('formLamp');
  const title = document.getElementById('lampModalTitle');
  const subtitle = document.getElementById('lampModalSubtitle');
  const submit = document.getElementById('lampSubmitButton');
  const codeInput = document.getElementById('lampCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingLampId = lamp?.id || null;
  if (title) title.textContent = lamp ? `Chỉnh sửa điểm đèn ${lamp.id}` : 'Thêm điểm đèn mới';
  if (subtitle) {
    subtitle.textContent = lamp
      ? 'Chỉnh sửa thông tin điểm đèn và tọa độ hiển thị trên bản đồ.'
      : 'Mã đèn tự động tăng; đèn mới tạo mặc định ở trạng thái chưa hoạt động.';
  }
  if (submit) submit.textContent = lamp ? 'Lưu thay đổi' : 'Tạo điểm đèn';
  if (codeInput) codeInput.readOnly = true;

  if (lamp) {
    codeInput.value = lamp.id;
    document.getElementById('lampRouteInput').value = lamp.routeId;
    document.getElementById('lampNameInput').value = lamp.name;
    document.getElementById('lampTypeInput').value = lamp.type || 'LED';
    document.getElementById('lampImeiInput').value = lamp.imei || '';
    document.getElementById('lampLocationInput').value = lamp.location;
    document.getElementById('lampPowerInput').value = lamp.ratedPower || 120;
    document.getElementById('lampLatInput').value = lamp.viDo ?? '';
    document.getElementById('lampLngInput').value = lamp.kinhDo ?? '';
    document.getElementById('lampDescInput').value = lamp.description || '';
  } else {
    codeInput.value = generateNextLampCode();
    if (window.api) {
      window.api.get('/DiemDen/next-code').then((res) => {
        if (!editingLampId && res?.code && codeInput) {
          codeInput.value = String(res.code).trim();
        }
      }).catch(() => {});
    }
    const activeRouteFilter = document.getElementById('filterRouteSelect')?.value;
    const routeSelect = document.getElementById('lampRouteInput');
    if (routeSelect && activeRouteFilter && activeRouteFilter !== 'all') {
      routeSelect.value = activeRouteFilter;
      routeSelect.dispatchEvent(new Event('change'));
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeLampModal() {
  const modal = document.getElementById('modalLampForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  editingLampId = null;
}

async function deleteLamp(id) {
  const lamp = lampsData.find((l) => l.id === id);
  if (!lamp) return;
  if (!confirm(`Bạn có chắc muốn xóa điểm đèn ${id} (${lamp.name})?`)) return;

  try {
    const res = await window.api.delete(`/DiemDen/${encodeURIComponent(id)}`);
    selectedLampIds.delete(id);
    if (selectedLampId === id) closeSelectedLampDetail();
    showToast(res?.message || `Đã xóa mềm điểm đèn ${id}.`);
    await loadLampsFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được điểm đèn ${id}.`, 'error');
  }
}

async function deleteSelectedLamps() {
  const ids = [...selectedLampIds];
  if (!ids.length) {
    showToast('Vui lòng chọn ít nhất một điểm đèn để xóa.', 'error');
    return;
  }

  if (!confirm(`Bạn có chắc muốn xóa mềm ${ids.length} điểm đèn đã chọn (${ids.join(', ')})?`)) return;

  const bulkBtn = document.getElementById('btnBulkDeleteLamps');
  if (bulkBtn) bulkBtn.disabled = true;

  try {
    let resultMsg = '';
    try {
      const res = await window.api.post('/DiemDen/xoa-nhieu', { ids });
      resultMsg = res?.message || `Đã xóa mềm ${ids.length} điểm đèn.`;
    } catch (bulkErr) {
      if (bulkErr?.status === 404 || bulkErr?.status === 405) {
        let deleted = 0;
        for (const id of ids) {
          await window.api.delete(`/DiemDen/${encodeURIComponent(id)}`);
          deleted++;
        }
        resultMsg = `Đã xóa mềm ${deleted} điểm đèn.`;
      } else {
        throw bulkErr;
      }
    }

    if (selectedLampId && selectedLampIds.has(selectedLampId)) {
      closeSelectedLampDetail();
    }
    selectedLampIds.clear();
    showToast(resultMsg);
    await loadLampsFromApi();
  } catch (error) {
    showToast(error.message || 'Không xóa được các điểm đèn đã chọn.', 'error');
    updateBulkDeleteLampsUi();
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
  const bulkDeleteBtn = document.getElementById('btnBulkDeleteLamps');
  if (bulkDeleteBtn && !canEditLamps()) bulkDeleteBtn.style.display = 'none';

  let replacingLampId = null;
  const openReplaceLampModal = (lamp) => {
    if (!lamp) return;
    replacingLampId = lamp.id;
    document.getElementById('replaceLampCodeLabel').textContent = lamp.id;
    document.getElementById('replaceLampOldImei').textContent = lamp.imei || 'Chưa gán IMEI';
    document.getElementById('replaceLampNewImei').value = '';
    document.getElementById('replaceLampNote').value = '';
    document.getElementById('replaceLampResetState').checked = true;
    const modal = document.getElementById('modalReplaceLampImei');
    modal?.classList.remove('hidden');
    modal?.classList.add('flex');
  };
  const closeReplaceLampModal = () => {
    const modal = document.getElementById('modalReplaceLampImei');
    modal?.classList.add('hidden');
    modal?.classList.remove('flex');
    replacingLampId = null;
  };

  addBtn?.addEventListener('click', () => openLampModal());
  bulkDeleteBtn?.addEventListener('click', deleteSelectedLamps);
  document.getElementById('btnRefreshLights')?.addEventListener('click', loadLampsFromApi);
  document.getElementById('btnCloseDetailPanel')?.addEventListener('click', closeSelectedLampDetail);
  document.getElementById('btnCloseDetailFooter')?.addEventListener('click', closeSelectedLampDetail);
  document.getElementById('btnReplaceLampImeiDetail')?.addEventListener('click', () => {
    const lamp = lampsData.find((l) => l.id === selectedLampId);
    if (!lamp) return;
    document.getElementById('modalLampDetail')?.classList.add('hidden');
    document.getElementById('modalLampDetail')?.classList.remove('flex');
    openReplaceLampModal(lamp);
  });
  document.getElementById('btnDetailEditLamp')?.addEventListener('click', () => {
    const lamp = lampsData.find((l) => l.id === selectedLampId);
    if (!lamp) return;
    document.getElementById('modalLampDetail')?.classList.add('hidden');
    document.getElementById('modalLampDetail')?.classList.remove('flex');
    openLampModal(lamp);
  });
  document.getElementById('btnDetailDeleteLamp')?.addEventListener('click', () => {
    if (selectedLampId) deleteLamp(selectedLampId);
  });

  ['btnCloseLampModal', 'btnCancelLampModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeLampModal);
  });
  ['btnCloseReplaceLampModal', 'btnCancelReplaceLampModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeReplaceLampModal);
  });

  document.getElementById('modalLampDetail')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalLampDetail') closeSelectedLampDetail();
  });
  document.getElementById('modalLampForm')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalLampForm') closeLampModal();
  });
  document.getElementById('modalReplaceLampImei')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalReplaceLampImei') closeReplaceLampModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('modalReplaceLampImei')?.classList.contains('hidden')) {
      closeReplaceLampModal();
    } else if (!document.getElementById('modalLampForm')?.classList.contains('hidden')) {
      closeLampModal();
    } else if (!document.getElementById('modalLampDetail')?.classList.contains('hidden')) {
      closeSelectedLampDetail();
    }
  });

  document.getElementById('btnSuggestLampCoords')?.addEventListener('click', () => {
    const routeId = document.getElementById('lampRouteInput')?.value.trim();
    if (!routeId) {
      showToast('Hãy chọn tuyến chiếu sáng trước để gợi ý tọa độ.', 'error');
      return;
    }
    const coords = suggestCoordsForRoute(routeId);
    if (coords) {
      document.getElementById('lampLatInput').value = coords.lat;
      document.getElementById('lampLngInput').value = coords.lng;
    }
  });

  document.getElementById('lampRouteInput')?.addEventListener('change', (e) => {
    if (editingLampId) return;
    const routeId = String(e.target.value || '').trim();
    if (!routeId) return;
    const route = routesList.find((r) => String(readField(r, 'maTuyen', 'MaTuyen') || '').trim() === routeId);
    const locInput = document.getElementById('lampLocationInput');
    if (locInput && (!locInput.value.trim() || locInput.dataset.autoFilled === '1') && route) {
      locInput.value = String(readField(route, 'viTri', 'ViTri') || '').trim();
      locInput.dataset.autoFilled = '1';
    }
    const latInput = document.getElementById('lampLatInput');
    const lngInput = document.getElementById('lampLngInput');
    const isCoordsAuto = (!latInput.value.trim() && !lngInput.value.trim()) || latInput.dataset.autoFilled === '1';
    if (isCoordsAuto) {
      const coords = suggestCoordsForRoute(routeId);
      if (coords) {
        latInput.value = coords.lat;
        lngInput.value = coords.lng;
        latInput.dataset.autoFilled = '1';
      }
    }
  });

  document.getElementById('lampLocationInput')?.addEventListener('input', (e) => {
    delete e.target.dataset.autoFilled;
  });
  ['lampLatInput', 'lampLngInput'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      const latEl = document.getElementById('lampLatInput');
      if (latEl) delete latEl.dataset.autoFilled;
    });
  });

  document.getElementById('formReplaceLampImei')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!replacingLampId) return;
    const newImei = document.getElementById('replaceLampNewImei').value.trim();
    const note = document.getElementById('replaceLampNote').value.trim();
    const resetState = document.getElementById('replaceLampResetState').checked;
    const confirmBtn = document.getElementById('btnConfirmReplaceLampImei');
    if (!newImei) {
      showToast('Vui lòng nhập mã IMEI mới.', 'error');
      return;
    }
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      await window.api.put(`/DiemDen/${encodeURIComponent(replacingLampId)}/thay-thiet-bi`, {
        maIMEIMoi: newImei,
        datLaiTrangThai: resetState,
        ghiChu: note || null
      });
      const targetId = replacingLampId;
      closeReplaceLampModal();
      showToast(`Đã đổi IMEI điểm đèn ${targetId} sang ${newImei}.`);
      await loadLampsFromApi();
    } catch (error) {
      showToast(error.message || 'Không đổi được IMEI điểm đèn.', 'error');
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  });

  document.getElementById('formLamp')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('lampSubmitButton');
    const code = document.getElementById('lampCodeInput').value.trim() || generateNextLampCode();
    const routeId = document.getElementById('lampRouteInput').value.trim();
    const name = document.getElementById('lampNameInput').value.trim();
    const type = document.getElementById('lampTypeInput').value.trim() || 'LED';
    const imei = document.getElementById('lampImeiInput').value.trim();
    const location = document.getElementById('lampLocationInput').value.trim();
    const powerRaw = document.getElementById('lampPowerInput').value.trim();
    const latRaw = document.getElementById('lampLatInput').value.trim();
    const lngRaw = document.getElementById('lampLngInput').value.trim();
    const desc = document.getElementById('lampDescInput').value.trim();

    if (!routeId || !name || !location) {
      showToast('Vui lòng chọn tuyến, nhập tên điểm đèn và vị trí lắp đặt.', 'error');
      return;
    }

    let viDo = latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    let kinhDo = lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
    if ((viDo === null) !== (kinhDo === null)) {
      showToast('Nếu nhập tọa độ GPS phải nhập cả Vĩ độ và Kinh độ.', 'error');
      return;
    }

    if (!editingLampId && viDo === null && kinhDo === null) {
      const autoCoords = suggestCoordsForRoute(routeId);
      if (autoCoords) {
        viDo = autoCoords.lat;
        kinhDo = autoCoords.lng;
      }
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
          maIMEI: imei,
          viTri: location,
          maTuyen: routeId,
          congSuat,
          viDo,
          kinhDo,
          moTa: desc || null
        });
        showToast(`Đã cập nhật điểm đèn ${editingLampId}.`);
      } else {
        const created = await window.api.post('/DiemDen', {
          maDen: code,
          tenDen: name,
          loaiBongDen: type,
          maIMEI: imei || null,
          viTri: location,
          maTuyen: routeId,
          congSuat,
          viDo,
          kinhDo,
          moTa: desc || null,
          doSang: 0,
          trangThaiHoatDong: 0
        });
        const createdId = String(readField(created, 'maDen', 'MaDen') || code).trim();
        showToast(`Đã thêm điểm đèn ${createdId} (mặc định chưa hoạt động).`);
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

  document.getElementById('selectAllLampsCheckbox')?.addEventListener('change', (e) => {
    const filtered = getFilteredLamps();
    if (e.target.checked) {
      filtered.forEach((l) => selectedLampIds.add(l.id));
    } else {
      filtered.forEach((l) => selectedLampIds.delete(l.id));
    }
    renderLampsTable();
  });

  document.getElementById('lampsTableBody')?.addEventListener('change', (event) => {
    const cb = event.target.closest('input.lamp-select-checkbox');
    if (!cb) return;
    const id = cb.dataset.lampId;
    if (!id) return;
    if (cb.checked) selectedLampIds.add(id);
    else selectedLampIds.delete(id);
    const row = cb.closest('tr.lamp-row');
    if (row) row.classList.toggle('bg-rose-50/40', cb.checked);
    updateBulkDeleteLampsUi();
  });

  document.getElementById('lampsTableBody')?.addEventListener('click', (event) => {
    if (event.target.closest('input.lamp-select-checkbox')) return;
    const row = event.target.closest('tr.lamp-row');
    if (row && !event.target.closest('a, button')) {
      showSelectedLampDetail(row.dataset.lampId);
      renderLampsTable();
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
