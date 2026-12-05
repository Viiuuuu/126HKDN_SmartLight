/**
 * SmartLight Municipal IoT - Cabinet Detail Logic (cabinets-detail.html)
 * Hiển thị thông số tủ, danh sách Tuyến chiếu sáng & Điểm đèn thuộc tủ từ API.
 */

const cabParams = new URLSearchParams(window.location.search);
let currentCabinetId = (cabParams.get('id') || cabParams.get('code') || '').trim();
let activeTab = 'all';

const cabState = {
  cabinet: null,
  areas: [],
  routes: [],
  lamps: [],
  routeById: new Map(),
  activityRows: []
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

function statusBadge(status) {
  const st = Number(status);
  if (st === 1) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10.5px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Hoạt động</span>';
  }
  if (st === 2) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Tắt</span>';
  }
  if (st === 3) {
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10.5px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>';
  }
  return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10.5px] font-semibold border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Chưa xác định</span>';
}

function matchesQuery(fields, query) {
  if (!query) return true;
  return fields.some((f) => String(f || '').toLowerCase().includes(query));
}

function renderRoutesTable(query) {
  const tbody = document.getElementById('cabinetRoutesTableBody');
  if (!tbody) return;

  const filtered = cabState.routes.filter((r) => {
    const id = String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim();
    const name = apiField(r, 'tenTuyen', 'TenTuyen');
    const loc = apiField(r, 'viTri', 'ViTri');
    return matchesQuery([id, name, loc], query);
  });

  setText('hdrCabRoutesCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">Tủ này chưa có tuyến chiếu sáng nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r) => {
    const id = String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim();
    const name = String(apiField(r, 'tenTuyen', 'TenTuyen') || id);
    const loc = String(apiField(r, 'viTri', 'ViTri') || '—');
    const len = Number(apiField(r, 'chieuDai', 'ChieuDai'));
    const dim = apiField(r, 'mucSangHienTai', 'MucSangHienTai');
    const lampCount = cabState.lamps.filter((l) => String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim() === id).length;

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">
          <a href="route-detail.html?id=${encodeURIComponent(id)}" class="hover:underline">${escapeHtml(id)}</a>
        </td>
        <td class="py-3 px-4 font-bold text-slate-900">
          <a href="route-detail.html?id=${encodeURIComponent(id)}" class="hover:text-primary">${escapeHtml(name)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600">${escapeHtml(loc)}</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(len) && len > 0 ? `${len} m` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim ?? 0}%</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${lampCount}</td>
        <td class="py-3 px-4 text-center">${statusBadge(apiField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong'))}</td>
      </tr>
    `;
  }).join('');
}

function renderLampsTable(query) {
  const tbody = document.getElementById('cabinetLampsTableBody');
  if (!tbody) return;

  const filtered = cabState.lamps.filter((l) => {
    const id = String(apiField(l, 'maDen', 'MaDen') || '').trim();
    const name = apiField(l, 'tenDen', 'TenDen');
    const routeId = String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim();
    const routeName = apiField(cabState.routeById.get(routeId), 'tenTuyen', 'TenTuyen') || routeId;
    return matchesQuery([id, name, routeId, routeName], query);
  });

  setText('hdrCabLampsCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">Tủ này chưa có điểm đèn nào phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((l) => {
    const id = String(apiField(l, 'maDen', 'MaDen') || '').trim();
    const name = String(apiField(l, 'tenDen', 'TenDen') || id);
    const routeId = String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim();
    const routeName = String(apiField(cabState.routeById.get(routeId), 'tenTuyen', 'TenTuyen') || routeId || '—');
    const power = Number(apiField(l, 'congSuat', 'CongSuat'));
    const dim = apiField(l, 'doSang', 'DoSang');
    const temp = Number(apiField(l, 'nhietDoLed', 'NhietDoLed'));

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3 px-4 font-mono font-bold text-primary whitespace-nowrap">
          <a href="light-detail.html?id=${encodeURIComponent(id)}" class="hover:underline">${escapeHtml(id)}</a>
        </td>
        <td class="py-3 px-4 font-bold text-slate-900">
          <a href="light-detail.html?id=${encodeURIComponent(id)}" class="hover:text-primary">${escapeHtml(name)}</a>
        </td>
        <td class="py-3 px-4 text-slate-600 whitespace-nowrap">
          <a href="route-detail.html?id=${encodeURIComponent(routeId)}" class="hover:underline">${escapeHtml(routeName)}</a>
        </td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(power) ? `${power} W` : '—'}</td>
        <td class="py-3 px-4 text-center font-mono font-semibold">${dim ?? 0}%</td>
        <td class="py-3 px-4 text-center font-mono">${Number.isFinite(temp) && temp > 0 ? `${temp.toFixed(1)} °C` : '—'}</td>
        <td class="py-3 px-4 text-center">${statusBadge(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong'))}</td>
      </tr>
    `;
  }).join('');
}

function renderLogsTable(query) {
  const tbody = document.getElementById('cabinetLogsTableBody');
  if (!tbody) return;

  const filtered = cabState.activityRows.filter((row) =>
    matchesQuery([row.kind, row.target, row.statusText, row.content], query)
  );

  setText('hdrCabLogsCount', String(filtered.length));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400">Chưa có cảnh báo hoặc lệnh điều khiển nào cho tủ này.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((row) => `
    <tr class="hover:bg-slate-50/80 transition-colors">
      <td class="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">${escapeHtml(row.time)}</td>
      <td class="py-3 px-4 font-semibold">${escapeHtml(row.kind)}</td>
      <td class="py-3 px-4 font-mono font-bold text-primary">${escapeHtml(row.target)}</td>
      <td class="py-3 px-4">${row.badgeHtml}</td>
      <td class="py-3 px-4 text-slate-700">${escapeHtml(row.content)}</td>
    </tr>
  `).join('');
}

function renderAllSections() {
  const query = (document.getElementById('searchChildInput')?.value || '').trim().toLowerCase();
  renderRoutesTable(query);
  renderLampsTable(query);
  renderLogsTable(query);

  document.getElementById('sectionCabRoutes')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'routes');
  document.getElementById('sectionCabLamps')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'lamps');
  document.getElementById('sectionCabLogs')?.classList.toggle('hidden', activeTab !== 'all' && activeTab !== 'alerts');
}

function applyTelemetry(reading) {
  if (!reading) {
    ['dispL1V', 'dispL1A', 'dispL2V', 'dispL2A', 'dispL3V', 'dispL3A'].forEach((id) => setText(id, '--'));
    setText('dispTotalP', '—');
    setText('dispTotalE', '—');
    setText('dispTelemetryTime', 'Chưa có dữ liệu đo');
    return;
  }

  setText('dispL1V', fmtNumber(apiField(reading, 'dienApPha1', 'DienApPha1'), 1));
  setText('dispL1A', fmtNumber(apiField(reading, 'dongDienPha1', 'DongDienPha1'), 1));
  setText('dispL2V', fmtNumber(apiField(reading, 'dienApPha2', 'DienApPha2'), 1));
  setText('dispL2A', fmtNumber(apiField(reading, 'dongDienPha2', 'DongDienPha2'), 1));
  setText('dispL3V', fmtNumber(apiField(reading, 'dienApPha3', 'DienApPha3'), 1));
  setText('dispL3A', fmtNumber(apiField(reading, 'dongDienPha3', 'DongDienPha3'), 1));

  const p = Number(apiField(reading, 'congSuat', 'CongSuat'));
  const e = Number(apiField(reading, 'dienNang', 'DienNang'));
  setText('dispTotalP', Number.isFinite(p) ? `${fmtNumber(p, 2)} kW` : '—');
  setText('dispTotalE', Number.isFinite(e) ? `${fmtNumber(e, 2)} kWh` : '—');
  setText('dispTelemetryTime', `Đo lúc: ${fmtDateTime(apiField(reading, 'thoiGianDo', 'ThoiGianDo'))}`);
}

async function loadCabinetDetailsFromApi() {
  if (!window.api) {
    showToast('Chưa nạp API client.', 'error');
    return;
  }

  try {
    const [allCabinets, allAreas, allRoutes, allLights, allAlerts, allCmds] = await Promise.all([
      window.api.get('/TuChieuSang'),
      window.api.get('/KhuVuc'),
      window.api.get('/TuyenChieuSang'),
      window.api.get('/DiemDen'),
      window.api.get('/CanhBao').catch(() => []),
      window.api.get('/LenhDieuKhien', { limit: 60 }).catch(() => [])
    ]);

    const cabinets = (Array.isArray(allCabinets) ? allCabinets : []).filter((c) => !apiField(c, 'daXoa', 'DaXoa'));
    if (!cabinets.length) {
      setText('dispCabinetName', 'Chưa có tủ chiếu sáng nào');
      return;
    }

    if (!currentCabinetId || !cabinets.some((c) => String(apiField(c, 'maTu', 'MaTu') || '').trim() === currentCabinetId)) {
      currentCabinetId = String(apiField(cabinets[0], 'maTu', 'MaTu') || '').trim();
    }

    const cabinet = cabinets.find((c) => String(apiField(c, 'maTu', 'MaTu') || '').trim() === currentCabinetId);
    const areas = (Array.isArray(allAreas) ? allAreas : []).filter((a) => !apiField(a, 'daXoa', 'DaXoa'));
    cabState.cabinet = cabinet;
    cabState.areas = areas;

    const quickSelect = document.getElementById('quickCabinetSelect');
    if (quickSelect) {
      quickSelect.replaceChildren();
      cabinets.forEach((c) => {
        const id = String(apiField(c, 'maTu', 'MaTu') || '').trim();
        const name = String(apiField(c, 'tenTu', 'TenTu') || id);
        quickSelect.add(new Option(`${id} – ${name}`, id));
      });
      quickSelect.value = currentCabinetId;
    }

    const cabName = String(apiField(cabinet, 'tenTu', 'TenTu') || currentCabinetId);
    const areaId = String(apiField(cabinet, 'maKhuVuc', 'MaKhuVuc') || '').trim();
    const area = areas.find((a) => String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim() === areaId);
    const areaName = area ? String(apiField(area, 'tenPhuongXa', 'TenPhuongXa') || areaId) : (areaId || '—');

    const cabRoutes = (Array.isArray(allRoutes) ? allRoutes : [])
      .filter((r) => !apiField(r, 'daXoa', 'DaXoa') && String(apiField(r, 'maTu', 'MaTu') || '').trim() === currentCabinetId);
    const routeIds = new Set(cabRoutes.map((r) => String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim()));

    const cabLamps = (Array.isArray(allLights) ? allLights : [])
      .filter((l) => !apiField(l, 'daXoa', 'DaXoa') && routeIds.has(String(apiField(l, 'maTuyen', 'MaTuyen') || '').trim()));
    const lampIds = new Set(cabLamps.map((l) => String(apiField(l, 'maDen', 'MaDen') || '').trim()));

    cabState.routes = cabRoutes;
    cabState.lamps = cabLamps;
    cabState.routeById = new Map(cabRoutes.map((r) => [String(apiField(r, 'maTuyen', 'MaTuyen') || '').trim(), r]));

    const cabAlerts = (Array.isArray(allAlerts) ? allAlerts : []).filter((a) => {
      const aTu = String(apiField(a, 'maTu', 'MaTu') || '').trim();
      const aTuyen = String(apiField(a, 'maTuyen', 'MaTuyen') || '').trim();
      const aDen = String(apiField(a, 'maDen', 'MaDen') || '').trim();
      return aTu === currentCabinetId || (aTuyen && routeIds.has(aTuyen)) || (aDen && lampIds.has(aDen));
    });
    const openAlerts = cabAlerts.filter((a) => Number(apiField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 2);

    const cabCmds = (Array.isArray(allCmds) ? allCmds : []).filter((cmd) => {
      const cTu = String(apiField(cmd, 'maTu', 'MaTu') || '').trim();
      const cTuyen = String(apiField(cmd, 'maTuyen', 'MaTuyen') || '').trim();
      const cDen = String(apiField(cmd, 'maDen', 'MaDen') || '').trim();
      return cTu === currentCabinetId || (cTuyen && routeIds.has(cTuyen)) || (cDen && lampIds.has(cDen));
    });

    const connected = Boolean(apiField(cabinet, 'trangThaiKetNoi', 'TrangThaiKetNoi'));
    const hasRouteFault = cabRoutes.some((r) => Number(apiField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3);
    const hasLampFault = cabLamps.some((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3);
    const hasFault = openAlerts.length > 0 || hasRouteFault || hasLampFault;

    document.title = `Tủ ${currentCabinetId} - ${cabName} | SmartLight`;
    setText('breadCabinetName', `${currentCabinetId} – ${cabName}`);
    setText('dispCabinetName', `${currentCabinetId} – ${cabName}`);
    setText('dispCabinetDevice', String(apiField(cabinet, 'maThietBi', 'MaThietBi') || 'Chưa gán thiết bị'));
    setText('dispCabinetAddress', String(apiField(cabinet, 'diaChi', 'DiaChi') || '—'));
    setText('dispCabinetPower', String(apiField(cabinet, 'trangThaiNguon', 'TrangThaiNguon') || 'UNKNOWN').toUpperCase());
    setText('dispCabinetLastSeen', fmtDateTime(apiField(cabinet, 'lanKetNoiCuoi', 'LanKetNoiCuoi')));

    const areaLink = document.getElementById('dispCabinetAreaLink');
    if (areaLink) {
      areaLink.textContent = `${areaId} – ${areaName}`;
      areaLink.href = `area-detail.html?id=${encodeURIComponent(areaId)}`;
    }

    const badge = document.getElementById('dispCabinetStatusBadge');
    if (badge) {
      if (hasFault) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
        badge.textContent = connected ? 'Sự cố (Đang kết nối)' : 'Sự cố (Offline)';
      } else if (connected) {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
        badge.textContent = 'Online';
      } else {
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200';
        badge.textContent = 'Offline';
      }
    }

    const activeRoutes = cabRoutes.filter((r) => Number(apiField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length;
    const lampsOn = cabLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length;
    const lampsFault = cabLamps.filter((l) => Number(apiField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3).length;

    setText('cabStatRoutes', String(cabRoutes.length));
    setText('cabStatRoutesActive', String(activeRoutes));
    setText('cabStatRoutesOther', `${cabRoutes.length - activeRoutes} Dừng/Khác`);
    setText('cabStatLamps', String(cabLamps.length));
    setText('cabStatLampsOn', String(lampsOn));
    setText('cabStatLampsFault', String(lampsFault));
    setText('cabStatAlerts', String(openAlerts.length));
    setText('cabStatAlertsSub', openAlerts.length ? `Có ${openAlerts.length} cảnh báo mở` : 'Không có cảnh báo mở');

    const cmdStatusLabel = (st) => (
      st === 0 ? 'Chờ gửi' : st === 1 ? 'Đã gửi' : st === 2 ? 'Hoàn thành' : st === 3 ? 'Thất bại' : st === 4 ? 'Quá hạn' : String(st)
    );

    const alertActivity = cabAlerts.slice(0, 20).map((a) => {
      const target = String(apiField(a, 'maDen', 'MaDen') || apiField(a, 'maTuyen', 'MaTuyen') || apiField(a, 'maTu', 'MaTu') || currentCabinetId).trim();
      const proc = Number(apiField(a, 'trangThaiXuLy', 'TrangThaiXuLy'));
      const statusTxt = proc === 2 ? 'Đã xử lý' : proc === 1 ? 'Đang xử lý' : 'Mới';
      const cls = proc === 2 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200';
      return {
        rawTime: new Date(apiField(a, 'thoiGianPhatSinh', 'ThoiGianPhatSinh') || 0).getTime(),
        time: fmtDateTime(apiField(a, 'thoiGianPhatSinh', 'ThoiGianPhatSinh')),
        kind: 'Cảnh báo',
        target,
        statusText: statusTxt,
        badgeHtml: `<span class="px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${cls}">${statusTxt}</span>`,
        content: String(apiField(a, 'noiDung', 'NoiDung') || '—')
      };
    });

    const cmdActivity = cabCmds.slice(0, 20).map((cmd) => {
      const target = String(apiField(cmd, 'maDen', 'MaDen') || apiField(cmd, 'maTuyen', 'MaTuyen') || apiField(cmd, 'maTu', 'MaTu') || currentCabinetId).trim();
      const st = Number(apiField(cmd, 'trangThaiLenh', 'TrangThaiLenh'));
      const act = String(apiField(cmd, 'hanhDong', 'HanhDong') || '');
      const dim = apiField(cmd, 'mucSang', 'MucSang');
      const statusTxt = cmdStatusLabel(st);
      const cls = st === 2 ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : (st === 3 || st === 4) ? 'bg-rose-50 text-rose-700 border-rose-200'
          : 'bg-blue-50 text-blue-700 border-blue-200';
      return {
        rawTime: new Date(apiField(cmd, 'thoiGianTao', 'ThoiGianTao') || 0).getTime(),
        time: fmtDateTime(apiField(cmd, 'thoiGianTao', 'ThoiGianTao')),
        kind: `Lệnh ${act}${dim !== null && dim !== undefined ? ` ${dim}%` : ''}`,
        target,
        statusText: statusTxt,
        badgeHtml: `<span class="px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${cls}">${statusTxt}</span>`,
        content: String(apiField(cmd, 'noiDungPhanHoi', 'NoiDungPhanHoi') || 'Đã đưa vào hàng đợi điều khiển')
      };
    });

    cabState.activityRows = [...alertActivity, ...cmdActivity].sort((a, b) => b.rawTime - a.rawTime);

    setText('tabCountRoutes', String(cabRoutes.length));
    setText('tabCountLamps', String(cabLamps.length));
    setText('tabCountLogs', String(cabState.activityRows.length));

    renderAllSections();

    const readings = await window.api.get('/DuLieuGiamSatTu', { maTu: currentCabinetId, limit: 1 }).catch(() => []);
    applyTelemetry(Array.isArray(readings) ? readings[0] : null);
  } catch (error) {
    console.error('Lỗi tải chi tiết tủ:', error);
    showToast(`Không tải được dữ liệu tủ: ${error.message}`, 'error');
  }
}

function openEditCabinetModal() {
  const cab = cabState.cabinet;
  if (!cab) return;
  const modal = document.getElementById('modalEdit');
  const areaSelect = document.getElementById('editCabinetAreaId');
  if (areaSelect) {
    areaSelect.replaceChildren();
    cabState.areas.forEach((a) => {
      const id = String(apiField(a, 'maKhuVuc', 'MaKhuVuc') || '').trim();
      const name = String(apiField(a, 'tenPhuongXa', 'TenPhuongXa') || id);
      areaSelect.add(new Option(`${id} – ${name}`, id));
    });
    areaSelect.value = String(apiField(cab, 'maKhuVuc', 'MaKhuVuc') || '').trim();
  }

  document.getElementById('editCabinetCode').value = currentCabinetId;
  document.getElementById('editCabinetName').value = String(apiField(cab, 'tenTu', 'TenTu') || '');
  document.getElementById('editCabinetAddress').value = String(apiField(cab, 'diaChi', 'DiaChi') || '');
  document.getElementById('editCabinetDeviceId').value = String(apiField(cab, 'maThietBi', 'MaThietBi') || '');
  document.getElementById('editCabinetDesc').value = String(apiField(cab, 'moTa', 'MoTa') || '');
  const lat = apiField(cab, 'viDo', 'ViDo');
  const lng = apiField(cab, 'kinhDo', 'KinhDo');
  document.getElementById('editCabinetGps').value = (lat !== null && lat !== undefined && lng !== null && lng !== undefined)
    ? `${lat}, ${lng}` : '';

  modal?.classList.remove('hidden');
  modal?.classList.add('flex');
}

function closeEditCabinetModal() {
  const modal = document.getElementById('modalEdit');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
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
  const rbac = typeof window.getCurrentRbacSession === 'function' ? window.getCurrentRbacSession() : null;
  const editBtn = document.getElementById('btnEditCabinet');
  if (editBtn && rbac && !rbac.role?.canWriteDevices) {
    editBtn.style.display = 'none';
  }

  document.getElementById('quickCabinetSelect')?.addEventListener('change', (e) => {
    if (e.target.value) {
      window.location.href = `cabinets-detail.html?id=${encodeURIComponent(e.target.value)}`;
    }
  });

  document.getElementById('btnRefreshCabinet')?.addEventListener('click', loadCabinetDetailsFromApi);
  editBtn?.addEventListener('click', openEditCabinetModal);
  ['btnCloseEditCabModal', 'btnCancelEditCabModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeEditCabinetModal);
  });

  document.getElementById('formEditCabinet')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('btnSaveEditCabinet');
    const name = document.getElementById('editCabinetName').value.trim();
    const address = document.getElementById('editCabinetAddress').value.trim();
    const areaId = document.getElementById('editCabinetAreaId').value.trim();
    const deviceId = document.getElementById('editCabinetDeviceId').value.trim();
    const desc = document.getElementById('editCabinetDesc').value.trim();
    const gpsRaw = document.getElementById('editCabinetGps').value.trim();

    let viDo = null;
    let kinhDo = null;
    if (gpsRaw) {
      const parts = gpsRaw.split(',').map((s) => Number(s.trim()));
      if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
        showToast('Tọa độ GPS phải có dạng "Vĩ độ, Kinh độ".', 'error');
        return;
      }
      [viDo, kinhDo] = parts;
    }

    if (saveBtn) saveBtn.disabled = true;
    try {
      await window.api.put(`/TuChieuSang/${encodeURIComponent(currentCabinetId)}`, {
        tenTu: name,
        diaChi: address,
        maKhuVuc: areaId,
        maThietBi: deviceId || null,
        viDo,
        kinhDo,
        moTa: desc || null
      });
      closeEditCabinetModal();
      showToast(`Đã cập nhật tủ ${currentCabinetId}.`);
      await loadCabinetDetailsFromApi();
    } catch (error) {
      showToast(error.message || 'Không cập nhật được tủ.', 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  document.getElementById('cabEntityTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    document.querySelectorAll('.cab-tab-btn').forEach((item) => {
      const selected = item === btn;
      item.className = selected
        ? 'cab-tab-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-primary text-white'
        : 'cab-tab-btn px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200';
    });
    renderAllSections();
  });

  document.getElementById('searchChildInput')?.addEventListener('input', renderAllSections);

  const sidebar = document.getElementById('sidebar');
  const closeSidebar = () => sidebar?.classList.remove('open');
  document.getElementById('btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  document.getElementById('btnCloseSidebar')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  updateClock();
  setInterval(updateClock, 1000);
  loadCabinetDetailsFromApi();
});
