/**
 * SmartLight Municipal IoT - Route Detail Logic (route-detail.html)
 * Hiển thị thông tin tuyến và danh sách điểm đèn thuộc tuyến từ API.
 */

const routeParams = new URLSearchParams(window.location.search);
let currentRouteId = (routeParams.get('id') || '').trim();

const routeState = {
  route: null,
  cabinet: null,
  area: null,
  cabinets: [],
  areas: [],
  lamps: []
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

function fmtNumber(val, digits = 1) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '--';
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

function canControlRoutes() {
  if (typeof window.hasPermission === 'function') {
    return window.hasPermission('control.execute');
  }
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.policy?.canControlLights);
  }
  return true;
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

function fmtDateTime(val) {
  if (!val) return 'Chưa có dữ liệu';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? 'Chưa có dữ liệu' : d.toLocaleString('vi-VN');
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

function renderLampsTable() {
  const tbody = document.getElementById('routeLampsTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchLampInput')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('filterLampStatus')?.value || 'all';

  const filtered = routeState.lamps.filter((l) => {
    const st = Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);
    if (statusFilter !== 'all' && String(st) !== statusFilter) return false;
    if (!query) return true;
    const id = String(apiField(l, 'maDen', 'MaDen') || '').toLowerCase();
    const name = String(apiField(l, 'tenDen', 'TenDen') || '').toLowerCase();
    const loc = String(apiField(l, 'viTri', 'ViTri') || '').toLowerCase();
    return id.includes(query) || name.includes(query) || loc.includes(query);
  });

  setText('routeLampCountLabel', `Hiển thị ${filtered.length}/${routeState.lamps.length} điểm đèn`);

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" class="py-10 text-center text-slate-400">
          ${routeState.lamps.length ? 'Không có điểm đèn nào khớp bộ lọc.' : 'Tuyến này chưa có điểm đèn nào.'}
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered.map((l) => {
    const id = String(apiField(l, 'maDen', 'MaDen') || '').trim();
    const name = String(apiField(l, 'tenDen', 'TenDen') || id);
    const loc = String(apiField(l, 'viTri', 'ViTri') || '—');
    const type = String(apiField(l, 'loaiBongDen', 'LoaiBongDen') || 'LED');
    const power = Number(apiField(l, 'congSuat', 'CongSuat'));
    const dim = apiField(l, 'doSang', 'DoSang') ?? 0;
    const v = Number(apiField(l, 'dienAp', 'DienAp'));
    const a = Number(apiField(l, 'dongDien', 'DongDien'));
    const temp = Number(apiField(l, 'nhietDoLed', 'NhietDoLed'));
    const st = Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);

    return `
      <tr class="route-lamp-row hover:bg-slate-50/90 transition-colors cursor-pointer" data-lamp-id="${escapeHtml(id)}">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(id)}</td>
        <td class="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(name)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(loc)}</td>
        <td class="py-3 px-4 text-center">${escapeHtml(type)}${Number.isFinite(power) ? ` • ${power}W` : ''}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim}%</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(v) && v > 0 ? `${fmtNumber(v, 1)}V / ${fmtNumber(a, 2)}A` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(temp) && temp > 0 ? `${fmtNumber(temp, 1)} °C` : '—'}</td>
        <td class="py-3 px-4 text-center">${lampStatusBadge(st)}</td>
        <td class="py-3 px-4 text-center" onclick="event.stopPropagation()">
          <button type="button" data-action="view-lamp" data-lamp-id="${escapeHtml(id)}" class="text-primary font-semibold hover:underline">Xem chi tiết</button>
        </td>
      </tr>
    `;
  }).join('');
}

async function loadRouteDetails() {
  if (!window.api) {
    showToast('Chưa nạp API client.', 'error');
    return;
  }

  try {
    const [allRoutes, allCabinets, allAreas, allLights, allAlerts] = await Promise.all([
      window.api.get('/TuyenChieuSang'),
      window.api.get('/TuChieuSang'),
      window.api.get('/KhuVuc'),
      window.api.get('/DiemDen'),
      window.api.get('/CanhBao').catch(() => [])
    ]);

    const routes = (Array.isArray(allRoutes) ? allRoutes : []).filter((r) => !apiField(r, 'daXoa', 'DaXoa'));
    const cabinets = (Array.isArray(allCabinets) ? allCabinets : []).filter((c) => !apiField(c, 'daXoa', 'DaXoa'));
    const areas = (Array.isArray(allAreas) ? allAreas : []).filter((a) => !apiField(a, 'daXoa', 'DaXoa'));

    if (!routes.length) {
      setText('dispRouteName', 'Chưa có tuyến chiếu sáng nào');
      return;
    }

    if (!currentRouteId || !routes.some((r) => String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim() === currentRouteId)) {
      currentRouteId = String(apiField(routes[0], 'maTuyen', 'MaTuyen') || '').trim();
    }

    const route = routes.find((r) => String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim() === currentRouteId);
    routeState.route = route;
    routeState.cabinets = cabinets;
    routeState.areas = areas;

    const quickSelect = document.getElementById('quickRouteSelect');
    if (quickSelect) {
      quickSelect.replaceChildren();
      routes.forEach((r) => {
        const id = String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim();
        const name = String(apiField(r, 'tenTuyen', 'TenTuyen') || id);
        quickSelect.add(new Option(`${id} – ${name}`, id));
      });
      quickSelect.value = currentRouteId;
    }

    const cabId = String(apiField(route, 'maTu', 'MaTu') || '').trim();
    const cab = cabinets.find((c) => String(apiField(c, 'maTu', 'MaTu') || '').trim() === cabId);
    const areaId = cab ? String(apiField(cab, 'maKhuVuc', 'MaKhuVuc') || '').trim() : '';
    const area = areas.find((a) => String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim() === areaId);
    routeState.cabinet = cab || null;
    routeState.area = area || null;

    const btnControlRoute = document.getElementById('btnControlRoute');
    if (btnControlRoute) {
      btnControlRoute.href = `control.html?type=TUYEN&code=${encodeURIComponent(currentRouteId)}`;
      btnControlRoute.classList.toggle('hidden', !canControlRoutes());
    }

    const routeLamps = (Array.isArray(allLights) ? allLights : [])
      .filter((l) => !apiField(l, 'daXoa', 'DaXoa') && String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim() === currentRouteId);
    routeState.lamps = routeLamps;

    const lampIds = new Set(routeLamps.map((l) => String(apiField(l, 'maDen', 'MaDen') || '').trim()));
    const hasOpenAlert = (Array.isArray(allAlerts) ? allAlerts : []).some((a) => {
      if (Number(apiField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) === 1) return false;
      const aTuyen = String(apiField(a, 'maTuyen', 'MaTuyen') || '').trim();
      const aDen = String(apiField(a, 'maDen', 'MaDen') || '').trim();
      return aTuyen === currentRouteId || (aDen && lampIds.has(aDen));
    });

    const routeName = String(apiField(route, 'tenTuyen', 'TenTuyen') || currentRouteId);
    const rawSt = Number(apiField(route, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);
    const lampsFault = routeLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2).length;
    const isFault = rawSt === 2 || lampsFault > 0 || hasOpenAlert;

    document.title = `Tuyến ${currentRouteId} - ${routeName} | SmartLight`;
    setText('breadRouteName', `${currentRouteId} – ${routeName}`);
    setText('dispRouteName', `${currentRouteId} – ${routeName}`);
    setText('dispRouteLocation', String(apiField(route, 'viTri', 'ViTri') || '—'));
    const len = Number(apiField(route, 'chieuDai', 'ChieuDai'));
    setText('dispRouteLength', Number.isFinite(len) && len > 0 ? `${len} m` : '—');

    const cabLink = document.getElementById('dispRouteCabLink');
    if (cabLink) {
      cabLink.textContent = cab ? `${cabId} – ${apiField(cab, 'tenTu', 'TenTu')}` : (cabId || '—');
      cabLink.href = cabId ? `cabinets-detail.html?id=${encodeURIComponent(cabId)}` : 'cabinets.html';
    }

    const areaLink = document.getElementById('dispRouteAreaLink');
    if (areaLink) {
      areaLink.textContent = area ? `${areaId} – ${apiField(area, 'tenPhuongXa', 'TenPhuongXa')}` : (areaId || '—');
      areaLink.href = areaId ? `area-detail.html?id=${encodeURIComponent(areaId)}` : 'areas.html';
    }

    const cabInfo = cab && typeof window.getCabinetStateInfo === 'function'
      ? window.getCabinetStateInfo(cab)
      : { canRunLoads: false };
    const onCount = cabInfo.canRunLoads
      ? routeLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length
      : 0;
    const offCount = routeLamps.length - onCount;
    const dim = cabInfo.canRunLoads ? (apiField(route, 'mucSangHienTai', 'MucSangHienTai') ?? 0) : 0;

    const badge = document.getElementById('dispRouteStatusBadge');
    if (badge) {
      if (isFault) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
        badge.textContent = 'Sự cố / Cảnh báo';
      } else if (rawSt === 1 && (cabInfo.canRunLoads || !cab)) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
        badge.textContent = routeLamps.length === 0
          ? 'Hoạt động (Chưa có đèn)'
          : onCount === 0
            ? 'Hoạt động (0 đèn bật)'
            : 'Hoạt động';
      } else {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200';
        badge.textContent = 'Không hoạt động';
      }
    }

    setText('routeStatLamps', String(routeLamps.length));
    setText('routeStatLampsOn', String(onCount));
    setText('routeStatLampsOff', String(offCount));
    setText('routeStatDim', `${dim}%${lampsFault ? ` (${lampsFault} sự cố)` : ''}`);

    renderLampsTable();
  } catch (error) {
    console.error('Lỗi tải chi tiết tuyến:', error);
    showToast(`Không tải được dữ liệu tuyến: ${error.message}`, 'error');
  }
}

function closeRouteLampDetail() {
  const modal = document.getElementById('modalRouteLampDetail');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
}

function openRouteLampDetail(lampId) {
  const modal = document.getElementById('modalRouteLampDetail');
  const lamp = routeState.lamps.find((l) => String(apiField(l, 'maDen', 'MaDen') || '').trim() === lampId);
  if (!modal || !lamp) return;

  const id = String(apiField(lamp, 'maDen', 'MaDen') || '').trim();
  const imei = String(apiField(lamp, 'maIMEI', 'MaIMEI') || '').trim();
  const name = String(apiField(lamp, 'tenDen', 'TenDen') || id);
  const type = String(apiField(lamp, 'loaiBongDen', 'LoaiBongDen') || 'LED');
  const loc = String(apiField(lamp, 'viTri', 'ViTri') || '—');
  const st = Number(apiField(lamp, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);
  const dim = Number(apiField(lamp, 'doSang', 'DoSang') ?? 0);
  const v = Number(apiField(lamp, 'dienAp', 'DienAp') ?? 0);
  const a = Number(apiField(lamp, 'dongDien', 'DongDien') ?? 0);
  const actualP = Number(apiField(lamp, 'congSuatThucTe', 'CongSuatThucTe') ?? 0);
  const ratedP = Number(apiField(lamp, 'congSuat', 'CongSuat') ?? 0);
  const temp = Number(apiField(lamp, 'nhietDoLed', 'NhietDoLed') ?? 0);
  const lastMeasure = apiField(lamp, 'lanDoCuoi', 'LanDoCuoi');
  const lat = apiField(lamp, 'viDo', 'ViDo');
  const lng = apiField(lamp, 'kinhDo', 'KinhDo');
  const desc = String(apiField(lamp, 'moTa', 'MoTa') || '').trim();

  setText('rlDetailCode', id);
  setText('rlDetailImei', imei ? `IMEI: ${imei}` : 'Chưa gán IMEI');
  setText('rlDetailTitle', `${name} (${type})`);
  const badgeEl = document.getElementById('rlDetailStatusBadge');
  if (badgeEl) badgeEl.innerHTML = lampStatusBadge(st);

  setText('rlDetailDim', `${dim}%`);
  setText('rlDetailVoltage', v > 0 ? `${fmtNumber(v, 1)} V` : '--');
  setText('rlDetailCurrent', a > 0 ? `${fmtNumber(a, 2)} A` : '--');
  setText('rlDetailPower', `${actualP > 0 ? `${fmtNumber(actualP, 1)}W` : '--'} / ${ratedP > 0 ? `${ratedP}W` : '--'}`);
  setText('rlDetailTemp', temp > 0 ? `${fmtNumber(temp, 1)} °C` : '--');
  setText('rlDetailLastMeasure', fmtDateTime(lastMeasure));

  const routeName = routeState.route ? String(apiField(routeState.route, 'tenTuyen', 'TenTuyen') || currentRouteId) : currentRouteId;
  setText('rlDetailRoute', `${currentRouteId} – ${routeName}`);

  const cab = routeState.cabinet;
  const cabId = cab ? String(apiField(cab, 'maTu', 'MaTu') || '').trim() : '';
  const cabName = cab ? String(apiField(cab, 'tenTu', 'TenTu') || cabId) : '';
  const cabLink = document.getElementById('rlDetailCabinetLink');
  if (cabLink) {
    cabLink.textContent = cabId ? `${cabId} – ${cabName}` : '—';
    cabLink.href = cabId ? `cabinets-detail.html?id=${encodeURIComponent(cabId)}` : 'cabinets.html';
  }

  const area = routeState.area;
  const areaId = area ? String(apiField(area, 'maKhuVuc', 'MaKhuVuc') || '').trim() : '';
  const areaName = area ? String(apiField(area, 'tenPhuongXa', 'TenPhuongXa') || areaId) : '';
  const areaLink = document.getElementById('rlDetailAreaLink');
  if (areaLink) {
    areaLink.textContent = areaId ? `${areaId} – ${areaName}` : '—';
    areaLink.href = areaId ? `area-detail.html?id=${encodeURIComponent(areaId)}` : 'areas.html';
  }

  setText('rlDetailType', type);
  setText('rlDetailLocation', loc);
  const hasCoords = lat !== null && lat !== undefined && lng !== null && lng !== undefined && lat !== '' && lng !== '';
  setText('rlDetailCoords', hasCoords ? `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}` : 'Chưa có tọa độ');
  setText('rlDetailDesc', desc || 'Không có mô tả');

  const controllable = canControlRoutes();
  const btnModalLamp = document.getElementById('btnModalControlLamp');
  if (btnModalLamp) {
    btnModalLamp.href = `control.html?type=DEN&code=${encodeURIComponent(id)}`;
    btnModalLamp.classList.toggle('hidden', !controllable);
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function openEditRouteModal() {
  const r = routeState.route;
  if (!r) return;
  const cabSelect = document.getElementById('editRouteCabinet');
  if (cabSelect) {
    cabSelect.replaceChildren();
    routeState.cabinets.forEach((c) => {
      const id = String(apiField(c, 'maTu', 'MaTu') || '').trim();
      const name = String(apiField(c, 'tenTu', 'TenTu') || id);
      cabSelect.add(new Option(`${id} – ${name}`, id));
    });
    cabSelect.value = String(apiField(r, 'maTu', 'MaTu') || '').trim();
  }

  document.getElementById('editRouteCode').value = currentRouteId;
  document.getElementById('editRouteName').value = String(apiField(r, 'tenTuyen', 'TenTuyen') || '');
  document.getElementById('editRouteLocation').value = String(apiField(r, 'viTri', 'ViTri') || '');
  document.getElementById('editRouteLength').value = apiField(r, 'chieuDai', 'ChieuDai') ?? '';
  document.getElementById('editRouteDesc').value = String(apiField(r, 'moTa', 'MoTa') || '');

  const modal = document.getElementById('modalEditRoute');
  modal?.classList.remove('hidden');
  modal?.classList.add('flex');
}

function closeEditRouteModal() {
  const modal = document.getElementById('modalEditRoute');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
}

const daysClock = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
function updateClock() {
  const now = new Date();
  const el = document.getElementById('liveClockDisplay');
  if (el) el.textContent = `${daysClock[now.getDay()]}, ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN')}`;
}

document.addEventListener('DOMContentLoaded', () => {
  const editBtn = document.getElementById('btnEditRoute');
  if (editBtn && !canEditRoutes()) editBtn.style.display = 'none';

  document.getElementById('quickRouteSelect')?.addEventListener('change', (e) => {
    if (e.target.value) window.location.href = `route-detail.html?id=${encodeURIComponent(e.target.value)}`;
  });
  document.getElementById('btnRefreshRoute')?.addEventListener('click', loadRouteDetails);
  editBtn?.addEventListener('click', openEditRouteModal);
  ['btnCloseEditRouteModal', 'btnCancelEditRouteModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeEditRouteModal);
  });

  document.getElementById('formEditRoute')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnSaveEditRoute');
    const lenRaw = document.getElementById('editRouteLength').value.trim();
    const chieuDai = lenRaw !== '' && Number(lenRaw) > 0 ? Math.round(Number(lenRaw)) : null;

    if (btn) btn.disabled = true;
    try {
      await window.api.put(`/TuyenChieuSang/${encodeURIComponent(currentRouteId)}`, {
        tenTuyen: document.getElementById('editRouteName').value.trim(),
        viTri: document.getElementById('editRouteLocation').value.trim(),
        maTu: document.getElementById('editRouteCabinet').value.trim(),
        chieuDai,
        moTa: document.getElementById('editRouteDesc').value.trim() || null
      });
      closeEditRouteModal();
      showToast(`Đã cập nhật tuyến ${currentRouteId}.`);
      await loadRouteDetails();
    } catch (error) {
      showToast(error.message || 'Không cập nhật được tuyến.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('searchLampInput')?.addEventListener('input', renderLampsTable);
  document.getElementById('filterLampStatus')?.addEventListener('change', renderLampsTable);

  document.getElementById('routeLampsTableBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action="view-lamp"]');
    if (btn) {
      event.stopPropagation();
      openRouteLampDetail(btn.dataset.lampId);
      return;
    }
    const row = event.target.closest('tr.route-lamp-row');
    if (row) {
      openRouteLampDetail(row.dataset.lampId);
    }
  });

  ['btnCloseRouteLampModal', 'btnCloseRouteLampModalFooter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeRouteLampDetail);
  });
  document.getElementById('modalRouteLampDetail')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalRouteLampDetail') closeRouteLampDetail();
  });
  document.getElementById('modalEditRoute')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalEditRoute') closeEditRouteModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('modalEditRoute')?.classList.contains('hidden')) {
      closeEditRouteModal();
    } else if (!document.getElementById('modalRouteLampDetail')?.classList.contains('hidden')) {
      closeRouteLampDetail();
    }
  });

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadRouteDetails();
});
