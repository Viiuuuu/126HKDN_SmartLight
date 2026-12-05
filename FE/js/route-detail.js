/**
 * SmartLight Municipal IoT - Route Detail Logic (route-detail.html)
 * Hiển thị thông tin tuyến và danh sách điểm đèn thuộc tuyến từ API.
 */

const routeParams = new URLSearchParams(window.location.search);
let currentRouteId = (routeParams.get('id') || '').trim();

const routeState = {
  route: null,
  cabinets: [],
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
      <tr class="hover:bg-slate-50/90 transition-colors cursor-pointer" onclick="window.location.href='light-detail.html?id=${encodeURIComponent(id)}'">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(id)}</td>
        <td class="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(name)}</td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(loc)}</td>
        <td class="py-3 px-4 text-center">${escapeHtml(type)}${Number.isFinite(power) ? ` • ${power}W` : ''}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim}%</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(v) && v > 0 ? `${fmtNumber(v, 1)}V / ${fmtNumber(a, 2)}A` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(temp) && temp > 0 ? `${fmtNumber(temp, 1)} °C` : '—'}</td>
        <td class="py-3 px-4 text-center">${lampStatusBadge(st)}</td>
        <td class="py-3 px-4 text-center" onclick="event.stopPropagation()">
          <a href="light-detail.html?id=${encodeURIComponent(id)}" class="text-primary font-semibold hover:underline">Xem đèn</a>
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

    const routeLamps = (Array.isArray(allLights) ? allLights : [])
      .filter((l) => !apiField(l, 'daXoa', 'DaXoa') && String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim() === currentRouteId);
    routeState.lamps = routeLamps;

    const lampIds = new Set(routeLamps.map((l) => String(apiField(l, 'maDen', 'MaDen') || '').trim()));
    const hasOpenAlert = (Array.isArray(allAlerts) ? allAlerts : []).some((a) => {
      if (Number(apiField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) === 2) return false;
      const aTuyen = String(apiField(a, 'maTuyen', 'MaTuyen') || '').trim();
      const aDen = String(apiField(a, 'maDen', 'MaDen') || '').trim();
      return aTuyen === currentRouteId || (aDen && lampIds.has(aDen));
    });

    const routeName = String(apiField(route, 'tenTuyen', 'TenTuyen') || currentRouteId);
    const rawSt = Number(apiField(route, 'trangThaiHoatDong', 'TrangThaiHoatDong') ?? 0);
    const lampsFault = routeLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3).length;
    const isFault = rawSt === 3 || lampsFault > 0 || hasOpenAlert;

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

    const badge = document.getElementById('dispRouteStatusBadge');
    if (badge) {
      if (isFault) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
        badge.textContent = 'Sự cố / Cảnh báo';
      } else if (rawSt === 1) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
        badge.textContent = 'Hoạt động';
      } else if (rawSt === 2) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200';
        badge.textContent = 'Đang tắt';
      } else {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200';
        badge.textContent = 'Chưa xác định';
      }
    }

    const onCount = routeLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length;
    const offCount = routeLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2).length;
    const dim = apiField(route, 'mucSangHienTai', 'MucSangHienTai') ?? 0;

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
  const rbac = typeof window.getCurrentRbacSession === 'function' ? window.getCurrentRbacSession() : null;
  const editBtn = document.getElementById('btnEditRoute');
  if (editBtn && rbac && !rbac.role?.canWriteDevices) editBtn.style.display = 'none';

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

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadRouteDetails();
});
