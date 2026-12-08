/**
 * SmartLight Municipal IoT - Điều khiển thiết bị (FE/js/control.js)
 * Bố cục và luồng vận hành đồng bộ với HES (UcDieuKhienThietBi.aspx),
 * kết nối trực tiếp REST API Backend (/TuChieuSang, /TuyenChieuSang, /DiemDen,
 * /CanhBao, /DuLieuGiamSatTu, /DuLieuGiamSatDen, /LenhDieuKhien).
 */
document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);

  const topSearchInput = $('#topSearchInput');
  const topbarLiveClock = $('#topbarLiveClock');
  const toastContainer = $('#toastContainer');
  const notiDropdownHeader = $('#notiDropdownHeader');
  const notificationList = $('#notificationList');
  const notiBadgeDot = $('.notification-badge-dot');
  const btnMarkAllRead = $('#btnMarkAllRead');

  const ctrlOpRoleBadge = $('#ctrlOpRoleBadge');
  const ctrlTcpDot = $('#ctrlTcpDot');
  const ctrlTcpBadge = $('#ctrlTcpBadge');
  const ctrlPanelRoleTag = $('#ctrlPanelRoleTag');
  const btnRefreshTree = $('#btnRefreshTree');

  const treeSummaryBadge = $('#treeSummaryBadge');
  const treeSearchInput = $('#treeSearchInput');
  const deviceTreeRoot = $('#deviceTreeRoot');
  const treeSelectedTypeText = $('#treeSelectedTypeText');

  const detailTargetBadge = $('#detailTargetBadge');
  const detailHeroBox = $('#detailHeroBox');
  const detailHeroStatusLabel = $('#detailHeroStatusLabel');
  const detailLampStatus = $('#detailLampStatus');
  const detailDimVal = $('#detailDimVal');
  const attrCode = $('#attrCode');
  const attrName = $('#attrName');
  const attrType = $('#attrType');
  const attrPower = $('#attrPower');
  const attrTemp = $('#attrTemp');
  const attrLastSeen = $('#attrLastSeen');
  const attrBattery = $('#attrBattery');
  const gaugePercentText = $('#gaugePercentText');
  const gaugeFillBar = $('#gaugeFillBar');

  const ctrlTargetNotice = $('#ctrlTargetNotice');
  const ctrlOfflineWarning = $('#ctrlOfflineWarning');
  const ctrlTargetLabel = $('#ctrlTargetLabel');
  const btnPowerOn = $('#btnPowerOn');
  const btnPowerOff = $('#btnPowerOff');
  const btnPowerOnText = $('#btnPowerOnText');
  const btnPowerOffText = $('#btnPowerOffText');
  const dimNumberInput = $('#dimNumberInput');
  const dimRangeSlider = $('#dimRangeSlider');
  const btnSendDim = $('#btnSendDim');
  const btnSendDimLabel = $('#btnSendDimLabel');
  const dimTickButtons = [...document.querySelectorAll('.hes-slider-ticks button[data-dim-level]')];

  const filterTargetLog = $('#filterTargetLog');
  const btnExportCmdCsv = $('#btnExportCmdCsv');
  const cmdLogTableBody = $('#cmdLogTableBody');

  const safetyModalBackdrop = $('#safetyModalBackdrop');
  const modalTargetCode = $('#modalTargetCode');
  const modalCmdType = $('#modalCmdType');
  const modalOfflineWarning = $('#modalOfflineWarning');
  const btnModalCancel = $('#btnModalCancel');
  const btnModalConfirm = $('#btnModalConfirm');

  const valOf = (obj, camel, pascal) => obj?.[camel] ?? obj?.[pascal];
  const strOf = (obj, camel, pascal) => String(valOf(obj, camel, pascal) ?? '').trim();

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
    );
  }

  function fmtNum(value, digits = 1) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(digits) : '--';
  }

  function fmtDateTime(value) {
    if (!value) return '--';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('vi-VN');
  }

  function showToast(message, type = 'success') {
    if (!toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const span = document.createElement('span');
    span.textContent = message;
    toast.appendChild(span);
    toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 3600);
  }

  // State
  const urlParams = new URLSearchParams(window.location.search);
  const initialReqType = (urlParams.get('type') || '').trim().toUpperCase();
  const initialReqCode = (urlParams.get('code') || urlParams.get('id') || '').trim();
  let shouldScrollActive = Boolean(initialReqCode);

  const expanded = {};
  let stateData = {
    cabinets: [],
    routes: [],
    lamps: [],
    alerts: [],
    commands: [],
    cabReadings: new Map(),
    lampReadings: new Map()
  };
  let selected = null; // { type: 'TU'|'TUYEN'|'DEN', code }
  let currentDimLevel = 70;
  let pendingCommand = null;
  let fastPollUntil = 0;
  let pollTimer = null;

  function applySessionRoleBadges() {
    if (typeof window.getCurrentRbacSession === 'function') {
      const rbac = window.getCurrentRbacSession();
      const roleLabel = rbac?.roleLabel || 'Quản trị viên';
      if (ctrlOpRoleBadge) {
        ctrlOpRoleBadge.innerHTML = `CHẾ ĐỘ VẬN HÀNH: <strong>THỦ CÔNG (${esc(roleLabel.toUpperCase())})</strong>`;
      }
      if (ctrlPanelRoleTag) {
        ctrlPanelRoleTag.textContent = rbac?.roleKey === 'admin' ? 'ADMIN' : 'VẬN HÀNH';
      }
    }
  }

  function setDimValue(val) {
    let v = Number(val);
    if (!Number.isFinite(v)) v = 70;
    v = Math.max(0, Math.min(100, Math.round(v)));
    currentDimLevel = v;

    if (dimNumberInput) dimNumberInput.value = String(v);
    if (dimRangeSlider) {
      dimRangeSlider.value = String(v);
      dimRangeSlider.style.setProperty('--dim-level', `${v}%`);
    }
    if (btnSendDimLabel) btnSendDimLabel.textContent = `GỬI LỆNH DIM (${v}%)`;
    dimTickButtons.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-dim-level')) === v);
    });
  }

  function checkCabinetHasFault(maTu) {
    const cabRoutes = stateData.routes.filter((r) => strOf(r, 'maTu', 'MaTu') === maTu);
    const routeIds = new Set(cabRoutes.map((r) => strOf(r, 'maTuyen', 'MaTuyen')));
    const cabLamps = stateData.lamps.filter((l) => routeIds.has(strOf(l, 'maTuyen', 'MaTuyen')));
    const lampIds = new Set(cabLamps.map((l) => strOf(l, 'maDen', 'MaDen')));

    const hasOpenAlert = stateData.alerts.some((a) => {
      if (Number(valOf(a, 'trangThaiXuLy', 'TrangThaiXuLy')) === 1) return false;
      const aTu = strOf(a, 'maTu', 'MaTu');
      const aTuyen = strOf(a, 'maTuyen', 'MaTuyen');
      const aDen = strOf(a, 'maDen', 'MaDen');
      return aTu === maTu || (aTuyen && routeIds.has(aTuyen)) || (aDen && lampIds.has(aDen));
    });
    const hasRouteFault = cabRoutes.some((r) => Number(valOf(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2);
    const hasLampFault = cabLamps.some((l) => Number(valOf(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 2);
    return hasOpenAlert || hasRouteFault || hasLampFault;
  }

  function buildTargetNode(type, code) {
    if (!code) return null;

    if (type === 'TU') {
      const tu = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === code);
      if (!tu) return null;
      const cabInfo = window.getCabinetStateInfo(tu);
      const hasFault = checkCabinetHasFault(code) || cabInfo.tone === 'danger';
      const reading = stateData.cabReadings.get(code) || null;

      const cabRoutes = stateData.routes.filter((r) => strOf(r, 'maTu', 'MaTu') === code);
      const routeIds = new Set(cabRoutes.map((r) => strOf(r, 'maTuyen', 'MaTuyen')));
      const cabLamps = stateData.lamps.filter((l) => routeIds.has(strOf(l, 'maTuyen', 'MaTuyen')));
      const validLamps = cabLamps.filter((l) => valOf(l, 'doSang', 'DoSang') !== null && valOf(l, 'doSang', 'DoSang') !== undefined);

      let dimVal = 0;
      if (cabInfo.canRunLoads) {
        if (validLamps.length > 0) {
          dimVal = Math.round(validLamps.reduce((s, l) => s + Number(valOf(l, 'doSang', 'DoSang')), 0) / validLamps.length);
        } else if (cabRoutes.length > 0) {
          const validRoutes = cabRoutes.filter((r) => valOf(r, 'mucSangHienTai', 'MucSangHienTai') !== null && valOf(r, 'mucSangHienTai', 'MucSangHienTai') !== undefined);
          if (validRoutes.length > 0) {
            dimVal = Math.round(validRoutes.reduce((s, r) => s + Number(valOf(r, 'mucSangHienTai', 'MucSangHienTai')), 0) / validRoutes.length);
          }
        }
      }

      const pwrVal = reading ? valOf(reading, 'congSuat', 'CongSuat') : null;
      const u1Val = reading ? valOf(reading, 'dienApPha1', 'DienApPha1') : null;
      const thietBi = strOf(tu, 'maIMEI', 'MaIMEI');

      return {
        type: 'TU',
        code,
        name: strOf(tu, 'tenTu', 'TenTu') || code,
        ownerMaTu: code,
        cabInfo,
        sub: `${cabInfo.powerDetail}${thietBi ? ' | ' + thietBi : ''}`,
        power: pwrVal !== null && pwrVal !== undefined ? `${fmtNum(pwrVal, 3)} kW` : '--',
        temp: u1Val !== null && u1Val !== undefined ? `Ua = ${fmtNum(u1Val, 1)} V` : '--',
        dim: dimVal,
        active: cabInfo.canRunLoads,
        hasFault,
        lastSeen: fmtDateTime(valOf(tu, 'lanKetNoiCuoi', 'LanKetNoiCuoi'))
      };
    }

    if (type === 'TUYEN') {
      const ty = stateData.routes.find((r) => strOf(r, 'maTuyen', 'MaTuyen') === code);
      if (!ty) return null;
      const ownerMaTu = strOf(ty, 'maTu', 'MaTu');
      const ownerCab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === ownerMaTu);
      const cabInfo = ownerCab ? window.getCabinetStateInfo(ownerCab) : { canRunLoads: false, powerDetail: '' };
      const rawSt = Number(valOf(ty, 'trangThaiHoatDong', 'TrangThaiHoatDong'));
      const active = cabInfo.canRunLoads && rawSt === 1;

      const rLamps = stateData.lamps.filter((l) => strOf(l, 'maTuyen', 'MaTuyen') === code);
      const activeLampsCount = cabInfo.canRunLoads
        ? rLamps.filter((l) => Number(valOf(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 1).length
        : 0;
      const stTxt = rawSt === 2
        ? 'SỰ CỐ'
        : active
          ? (rLamps.length === 0 ? 'HOẠT ĐỘNG (Chưa có đèn)' : activeLampsCount === 0 ? 'HOẠT ĐỘNG (0 đèn bật)' : 'HOẠT ĐỘNG')
          : 'KHÔNG HOẠT ĐỘNG';

      let dimVal = cabInfo.canRunLoads ? Number(valOf(ty, 'mucSangHienTai', 'MucSangHienTai')) : 0;
      if (cabInfo.canRunLoads && (!Number.isFinite(dimVal) || dimVal === 0)) {
        const valid = rLamps.filter((l) => valOf(l, 'doSang', 'DoSang') !== null && valOf(l, 'doSang', 'DoSang') !== undefined);
        if (valid.length > 0) {
          dimVal = Math.round(valid.reduce((s, l) => s + Number(valOf(l, 'doSang', 'DoSang')), 0) / valid.length);
        } else {
          dimVal = 0;
        }
      }

      return {
        type: 'TUYEN',
        code,
        name: strOf(ty, 'tenTuyen', 'TenTuyen') || code,
        ownerMaTu,
        cabInfo,
        sub: `Tuyến chiếu sáng (Tủ ${ownerMaTu || '--'}) - ${stTxt}`,
        power: '--',
        temp: strOf(ty, 'viTri', 'ViTri') || '--',
        dim: dimVal,
        active,
        hasFault: rawSt === 2,
        lastSeen: '--'
      };
    }

    const l = stateData.lamps.find((d) => strOf(d, 'maDen', 'MaDen') === code);
    if (!l) return null;
    const maTuyen = strOf(l, 'maTuyen', 'MaTuyen');
    const rOwner = stateData.routes.find((r) => strOf(r, 'maTuyen', 'MaTuyen') === maTuyen);
    const ownerMaTu = rOwner ? strOf(rOwner, 'maTu', 'MaTu') : '';
    const ownerCab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === ownerMaTu);
    const cabInfo = ownerCab ? window.getCabinetStateInfo(ownerCab) : { canRunLoads: false, powerDetail: '' };
    const rawSt = Number(valOf(l, 'trangThaiHoatDong', 'TrangThaiHoatDong'));
    const active = cabInfo.canRunLoads && rawSt === 1;
    const stTxt = rawSt === 2 ? 'SỰ CỐ' : active ? 'HOẠT ĐỘNG' : 'KHÔNG HOẠT ĐỘNG';

    const reading = stateData.lampReadings.get(code) || null;
    const rawDim = valOf(l, 'doSang', 'DoSang') ?? (reading ? valOf(reading, 'doSang', 'DoSang') : null);
    let dimVal = !cabInfo.canRunLoads ? 0 : (rawDim !== null && rawDim !== undefined ? Number(rawDim) : (active ? 100 : 0));
    if (dimVal === 0 && active) dimVal = 100;

    const pwrVal = reading ? valOf(reading, 'congSuatThucTe', 'CongSuatThucTe') : valOf(l, 'congSuat', 'CongSuat');
    const tempVal = valOf(l, 'nhietDoLed', 'NhietDoLed') ?? (reading ? valOf(reading, 'nhietDoLed', 'NhietDoLed') : null);
    const lastSeen = valOf(l, 'lanDoCuoi', 'LanDoCuoi') ?? (reading ? valOf(reading, 'thoiGianDo', 'ThoiGianDo') : null);

    return {
      type: 'DEN',
      code,
      name: strOf(l, 'tenDen', 'TenDen') || code,
      ownerMaTu,
      cabInfo,
      sub: `Điểm đèn (Tuyến ${maTuyen}${ownerMaTu ? ', Tủ ' + ownerMaTu : ''}) - ${stTxt}`,
      power: pwrVal !== null && pwrVal !== undefined ? `${fmtNum(pwrVal, 1)} W` : '--',
      temp: tempVal !== null && tempVal !== undefined ? `${fmtNum(tempVal, 1)} °C` : '--',
      dim: dimVal,
      active,
      hasFault: rawSt === 2,
      lastSeen: fmtDateTime(lastSeen)
    };
  }

  function resolveInitialSelection(reqType, reqCode) {
    if (!reqCode) return null;
    const upperCode = reqCode.toUpperCase();

    const expandBranch = (targetTu, targetRoute) => {
      stateData.cabinets.forEach((c) => {
        const maTu = strOf(c, 'maTu', 'MaTu');
        expanded[maTu] = maTu === targetTu;
      });
      if (targetRoute) {
        stateData.routes.forEach((r) => {
          const maTuyen = strOf(r, 'maTuyen', 'MaTuyen');
          if (strOf(r, 'maTu', 'MaTu') === targetTu) {
            expanded[maTuyen] = maTuyen === targetRoute;
          }
        });
      }
    };

    if (!reqType || reqType === 'TU') {
      const cab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu').toUpperCase() === upperCode);
      if (cab) {
        const maTu = strOf(cab, 'maTu', 'MaTu');
        expandBranch(maTu, null);
        return buildTargetNode('TU', maTu);
      }
    }

    if (!reqType || reqType === 'TUYEN') {
      const route = stateData.routes.find((r) => strOf(r, 'maTuyen', 'MaTuyen').toUpperCase() === upperCode);
      if (route) {
        const maTuyen = strOf(route, 'maTuyen', 'MaTuyen');
        expandBranch(strOf(route, 'maTu', 'MaTu'), maTuyen);
        return buildTargetNode('TUYEN', maTuyen);
      }
    }

    if (!reqType || reqType === 'DEN') {
      const lamp = stateData.lamps.find((l) => strOf(l, 'maDen', 'MaDen').toUpperCase() === upperCode);
      if (lamp) {
        const maDen = strOf(lamp, 'maDen', 'MaDen');
        const maTuyen = strOf(lamp, 'maTuyen', 'MaTuyen');
        const route = stateData.routes.find((r) => strOf(r, 'maTuyen', 'MaTuyen') === maTuyen);
        const ownerTu = route ? strOf(route, 'maTu', 'MaTu') : '';
        expandBranch(ownerTu, maTuyen);
        return buildTargetNode('DEN', maDen);
      }
    }

    return null;
  }

  function renderTree() {
    if (!deviceTreeRoot) return;
    const filter = (treeSearchInput?.value || '').trim().toUpperCase();
    const cabs = stateData.cabinets;
    const routes = stateData.routes;
    const lamps = stateData.lamps;

    if (treeSummaryBadge) {
      treeSummaryBadge.textContent = `${cabs.length} Tủ / ${routes.length} Tuyến / ${lamps.length} Đèn`;
    }

    const html = cabs.map((c, idx) => {
      const maTu = strOf(c, 'maTu', 'MaTu');
      const tenTu = strOf(c, 'tenTu', 'TenTu') || maTu;
      const cRoutes = routes.filter((r) => strOf(r, 'maTu', 'MaTu') === maTu);
      const isExp = expanded[maTu] !== undefined ? expanded[maTu] : idx === 0;
      const cabInfo = window.getCabinetStateInfo(c);
      const hasFault = checkCabinetHasFault(maTu);

      const badgeCls = cabInfo.canRunLoads
        ? 'badge-on'
        : (cabInfo.tone === 'danger' ? 'badge-fault' : (cabInfo.tone === 'warning' ? 'badge-warn' : 'badge-off'));
      const badgeTxt = cabInfo.isOnline ? (cabInfo.canRunLoads ? 'LƯỚI (1,1,0)' : (cabInfo.auxState === 2 ? 'ẮC QUY CẠN' : 'ẮC QUY')) : 'OFFLINE';
      const faultHtml = hasFault ? '<span class="hes-tree-badge badge-fault">SỰ CỐ</span>' : '';
      const batteryHtml = typeof window.getBatteryInfo === 'function'
        ? window.getBatteryInfo(c, stateData.cabReadings.get(maTu) || null).chipHtml
        : '';
      const isSelTu = selected && selected.type === 'TU' && selected.code === maTu;

      const routeHtml = cRoutes.map((r, rIdx) => {
        const maTuyen = strOf(r, 'maTuyen', 'MaTuyen');
        const tenTuyen = strOf(r, 'tenTuyen', 'TenTuyen') || maTuyen;
        const rLamps = lamps.filter((l) => strOf(l, 'maTuyen', 'MaTuyen') === maTuyen);
        const isRExp = expanded[maTuyen] !== undefined ? expanded[maTuyen] : (idx === 0 && rIdx === 0);
        const isSelTy = selected && selected.type === 'TUYEN' && selected.code === maTuyen;
        const rSt = Number(valOf(r, 'trangThaiHoatDong', 'TrangThaiHoatDong'));
        const rFaultBadge = rSt === 2 ? '<span class="hes-tree-badge badge-fault">SỰ CỐ</span>' : '';

        const lampHtml = rLamps.filter((l) => {
          if (!filter) return true;
          const hay = `${strOf(l, 'maDen', 'MaDen')} ${strOf(l, 'tenDen', 'TenDen')} ${maTu} ${maTuyen}`.toUpperCase();
          return hay.includes(filter);
        }).map((l) => {
          const maDen = strOf(l, 'maDen', 'MaDen');
          const tenDen = strOf(l, 'tenDen', 'TenDen') || maDen;
          const isSelDen = selected && selected.type === 'DEN' && selected.code === maDen;
          const bri = cabInfo.canRunLoads ? (valOf(l, 'doSang', 'DoSang') ?? 0) : 0;
          const dSt = Number(valOf(l, 'trangThaiHoatDong', 'TrangThaiHoatDong'));
          const dIcon = dSt === 2
            ? '<span style="color:#EF4444;font-weight:bold;">&#9650;</span>'
            : (cabInfo.canRunLoads && dSt === 1)
              ? '<span style="color:#10B981;font-weight:bold;">&#9679;</span>'
              : '<span style="color:#94A3B8;">&#9675;</span>';
          return `
            <div class="hes-tree-row ${isSelDen ? 'active' : ''} js-tree-select" data-type="DEN" data-code="${esc(maDen)}">
              <div class="hes-tree-row-left">${dIcon}<span>${esc(maDen + ': ' + tenDen + ' (' + bri + '%)')}</span></div>
            </div>
          `;
        }).join('');

        if (filter && !lampHtml && (`${maTuyen} ${tenTuyen}`).toUpperCase().indexOf(filter) < 0) return '';

        return `
          <div class="hes-tree-node">
            <div class="hes-tree-row ${isSelTy ? 'active' : ''} js-tree-select" data-type="TUYEN" data-code="${esc(maTuyen)}">
              <div class="hes-tree-row-left">
                <span class="hes-tree-arrow js-tree-toggle ${isRExp ? 'expanded' : ''}" data-expand="${esc(maTuyen)}">&#9654;</span>
                <span>Tuyến ${esc(maTuyen + ': ' + tenTuyen)}</span>
              </div>
              <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                ${rFaultBadge}
                <span style="font-size:11px;color:#64748B;">(${rLamps.length})</span>
              </div>
            </div>
            <div class="hes-tree-sub-sub" style="display:${(isRExp || filter) ? 'block' : 'none'};">${lampHtml}</div>
          </div>
        `;
      }).join('');

      if (filter && !routeHtml && (`${maTu} ${tenTu}`).toUpperCase().indexOf(filter) < 0) return '';

      return `
        <div class="hes-tree-node">
          <div class="hes-tree-row ${isSelTu ? 'active' : ''} js-tree-select" data-type="TU" data-code="${esc(maTu)}">
            <div class="hes-tree-row-left">
              <span class="hes-tree-arrow js-tree-toggle ${isExp ? 'expanded' : ''}" data-expand="${esc(maTu)}">&#9654;</span>
              <span>Tủ ${esc(maTu + ': ' + tenTu)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
              ${batteryHtml}
              ${faultHtml}
              <span class="hes-tree-badge ${badgeCls}">${badgeTxt}</span>
            </div>
          </div>
          <div class="hes-tree-sub" style="display:${(isExp || filter) ? 'block' : 'none'};">${routeHtml}</div>
        </div>
      `;
    }).join('');

    deviceTreeRoot.innerHTML = html || '<div style="padding:16px;color:#94A3B8;text-align:center;">Không có thiết bị phù hợp.</div>';
  }

  function updateDetailAndControlPanels() {
    if (!selected) return;

    const prefix = selected.type === 'TU' ? 'TỦ: ' : selected.type === 'TUYEN' ? 'TUYẾN: ' : 'ĐÈN: ';
    if (detailTargetBadge) detailTargetBadge.textContent = prefix + selected.code;
    if (treeSelectedTypeText) treeSelectedTypeText.textContent = `${selected.code} (${selected.type === 'TU' ? 'Tủ' : selected.type === 'TUYEN' ? 'Tuyến' : 'Đèn'})`;
    if (attrCode) attrCode.textContent = selected.code;
    if (attrName) attrName.textContent = selected.name;
    if (attrType) attrType.textContent = selected.sub;
    if (attrPower) attrPower.textContent = selected.power;
    if (attrTemp) attrTemp.textContent = selected.temp;
    if (attrLastSeen) attrLastSeen.textContent = selected.lastSeen;
    if (detailDimVal) detailDimVal.textContent = `${selected.dim} %`;

    const pctVal = selected.type === 'TU'
      ? (selected.active ? selected.dim : 0)
      : (selected.active ? (selected.dim > 0 ? selected.dim : 100) : 0);
    if (gaugeTextSafe()) gaugePercentText.textContent = `${pctVal}%`;
    if (gaugeFillBar) gaugeFillBar.style.width = `${pctVal}%`;

    if (detailHeroStatusLabel) {
      detailHeroStatusLabel.textContent = selected.type === 'TU'
        ? 'TRẠNG THÁI NGUỒN TỦ'
        : selected.type === 'TUYEN'
          ? 'TRẠNG THÁI HOẠT ĐỘNG TUYẾN'
          : 'TRẠNG THÁI PHÁT QUANG';
    }

    const ownerCab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === selected.ownerMaTu);
    const cabInfo = ownerCab ? window.getCabinetStateInfo(ownerCab) : { canRunLoads: false, isOnline: false, powerDetail: '' };

    if (attrBattery) {
      if (ownerCab && typeof window.getBatteryInfo === 'function') {
        const bat = window.getBatteryInfo(ownerCab, stateData.cabReadings.get(selected.ownerMaTu) || null);
        attrBattery.innerHTML = `${bat.chipHtml}${bat.volts !== null ? ` <span style="color:#64748B;font-weight:500;">${esc(bat.voltsText)}</span>` : ''}`;
        attrBattery.title = bat.title;
      } else {
        attrBattery.textContent = '--';
        attrBattery.removeAttribute('title');
      }
    }
    const allowPowerControl = selected.type !== 'TU' && cabInfo.canRunLoads;
    const allowDimControl = cabInfo.canRunLoads;

    if (detailHeroBox) {
      detailHeroBox.classList.toggle('is-fault', !!selected.hasFault);
      detailHeroBox.classList.toggle('is-off', !selected.hasFault && !selected.active);
    }

    if (detailLampStatus) {
      if (selected.type === 'TU') {
        const dotClr = cabInfo.tone === 'normal' ? '#16A34A' : (cabInfo.tone === 'warning' ? '#D97706' : '#DC2626');
        detailLampStatus.innerHTML = `<span class="hes-status-dot-inline" style="background-color:${dotClr};"></span><span>${esc(cabInfo.powerShort.toUpperCase())} ${esc(cabInfo.code)}</span>`;
        detailLampStatus.style.color = dotClr;
      } else {
        const typeTxt = selected.type === 'TUYEN' ? 'TUYẾN' : 'ĐÈN';
        if (selected.hasFault) {
          detailLampStatus.innerHTML = `<span class="hes-status-dot-inline" style="background-color:#DC2626;"></span><span>SỰ CỐ (${typeTxt})</span>`;
          detailLampStatus.style.color = '#DC2626';
        } else if (selected.active) {
          detailLampStatus.innerHTML = `<span class="hes-status-dot-inline" style="background-color:#16A34A;"></span><span>HOẠT ĐỘNG (${typeTxt})</span>`;
          detailLampStatus.style.color = '#15803D';
        } else {
          detailLampStatus.innerHTML = `<span class="hes-status-dot-inline" style="background-color:#64748B;"></span><span>KHÔNG HOẠT ĐỘNG (${typeTxt})</span>`;
          detailLampStatus.style.color = '#475569';
        }
      }
    }

    if (btnPowerOn) btnPowerOn.disabled = !allowPowerControl || selected.active;
    if (btnPowerOff) btnPowerOff.disabled = !allowPowerControl || !selected.active;
    if (btnSendDim) btnSendDim.disabled = !allowDimControl;
    if (dimRangeSlider) dimRangeSlider.disabled = !allowDimControl;
    if (dimNumberInput) dimNumberInput.disabled = !allowDimControl;
    dimTickButtons.forEach((b) => { b.disabled = !allowDimControl; });

    const typeHeader = selected.type === 'TU' ? 'TỦ CHIẾU SÁNG' : selected.type === 'TUYEN' ? 'TUYẾN CHIẾU SÁNG' : 'ĐIỂM ĐÈN';
    if (ctrlTargetLabel) ctrlTargetLabel.textContent = `[${typeHeader}] ${selected.code} – ${selected.name}`;

    if (selected.type === 'TU') {
      if (btnPowerOnText) btnPowerOnText.textContent = 'TỦ VẬN HÀNH 24/7';
      if (btnPowerOffText) btnPowerOffText.textContent = 'KHÔNG ĐƯỢC TẮT TỦ';
      if (ctrlTargetNotice) ctrlTargetNotice.innerHTML = `<strong>Tủ duy trì hoạt động 24/7:</strong> Không cho phép bật/tắt nguồn tủ trên phần mềm, nhưng có thể <strong>DIM độ sáng</strong> cho toàn bộ các tuyến/đèn thuộc tủ <strong>${esc(selected.code)}</strong>.`;
    } else if (selected.type === 'TUYEN') {
      if (btnPowerOnText) btnPowerOnText.textContent = `BẬT TUYẾN ${selected.code}`;
      if (btnPowerOffText) btnPowerOffText.textContent = `TẮT TUYẾN ${selected.code}`;
      if (ctrlTargetNotice) ctrlTargetNotice.innerHTML = `Lệnh sẽ điều khiển <strong>tất cả đèn thuộc Tuyến ${esc(selected.code)} (Tủ ${esc(selected.ownerMaTu || '--')})</strong>.`;
    } else {
      if (btnPowerOnText) btnPowerOnText.textContent = `BẬT ĐÈN ${selected.code}`;
      if (btnPowerOffText) btnPowerOffText.textContent = `TẮT ĐÈN ${selected.code}`;
      if (ctrlTargetNotice) ctrlTargetNotice.innerHTML = `Lệnh sẽ điều khiển <strong>điểm đèn đơn lẻ ${esc(selected.code)}</strong>.`;
    }

    if (ctrlOfflineWarning) {
      if (ownerCab && !cabInfo.canRunLoads) {
        ctrlOfflineWarning.style.display = 'block';
        ctrlOfflineWarning.innerHTML = `⚠️ <strong>Khóa điều khiển:</strong> ${esc(cabInfo.powerDetail)}. Tủ, Tuyến và Điểm đèn chỉ được phép điều khiển khi Tủ ở trạng thái điện lưới bình thường (1,1,0).`;
      } else {
        ctrlOfflineWarning.style.display = 'none';
      }
    }
  }

  function gaugeTextSafe() {
    return gaugePercentText;
  }

  function actionBadgeHtml(action) {
    const a = String(action || '').toUpperCase();
    if (a === 'BAT') return '<span class="badge-act-bat">BẬT</span>';
    if (a === 'TAT') return '<span class="badge-act-tat">TẮT</span>';
    return '<span class="badge-act-dim">DIM</span>';
  }

  function statusBadgeHtml(st) {
    if (st === 0) return '<span class="badge-status-queue">Đang chờ</span>';
    if (st === 1) return '<span class="badge-status-pending">Đã gửi</span>';
    if (st === 2) return '<span class="badge-status-ack">Hoàn thành</span>';
    if (st === 3) return '<span class="badge-status-failed">Thất bại</span>';
    if (st === 4) return '<span class="badge-status-expired">Hết hạn</span>';
    return `<span class="badge-status-expired">Mã ${st}</span>`;
  }

  function getFilteredCommands() {
    const devFilter = filterTargetLog ? filterTargetLog.value : 'ALL';
    return (stateData.commands || []).filter((c) => {
      if (!devFilter || devFilter === 'ALL') return true;
      const maTu = strOf(c, 'maTu', 'MaTu');
      const maTuyen = strOf(c, 'maTuyen', 'MaTuyen');
      const maDen = strOf(c, 'maDen', 'MaDen');
      return maTu === devFilter || maTuyen === devFilter || maDen === devFilter;
    });
  }

  function renderCommandLog() {
    if (!cmdLogTableBody) return;
    const rows = getFilteredCommands();

    if (rows.length === 0) {
      cmdLogTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94A3B8;padding:20px;">Chưa có lệnh điều khiển nào.</td></tr>';
      return;
    }

    cmdLogTableBody.innerHTML = rows.map((c) => {
      const maLenh = valOf(c, 'maLenh', 'MaLenh');
      const maTu = strOf(c, 'maTu', 'MaTu');
      const maTuyen = strOf(c, 'maTuyen', 'MaTuyen');
      const maDen = strOf(c, 'maDen', 'MaDen');
      const target = maDen || maTuyen || maTu || '--';
      const action = strOf(c, 'hanhDong', 'HanhDong');
      const mucSang = valOf(c, 'mucSang', 'MucSang');
      const dim = mucSang !== null && mucSang !== undefined ? `${mucSang} %` : (action === 'BAT' ? '100 %' : '0 %');
      const sentAt = valOf(c, 'thoiGianGui', 'ThoiGianGui') || valOf(c, 'thoiGianTao', 'ThoiGianTao');
      const st = Number(valOf(c, 'trangThaiLenh', 'TrangThaiLenh'));
      const feedback = strOf(c, 'noiDungPhanHoi', 'NoiDungPhanHoi') || (valOf(c, 'thoiGianPhanHoi', 'ThoiGianPhanHoi') ? fmtDateTime(valOf(c, 'thoiGianPhanHoi', 'ThoiGianPhanHoi')) : 'Đang xử lý...');
      const sender = strOf(c, 'tenNguoiDung', 'TenNguoiDung') || strOf(c, 'maNguoiDung', 'MaNguoiDung') || 'Hệ thống';

      return `
        <tr>
          <td class="hes-col-code">#${esc(maLenh)}</td>
          <td style="font-weight: 600;">${esc(target)}</td>
          <td style="text-align: center;">${actionBadgeHtml(action)}</td>
          <td style="text-align: center;"><strong>${esc(dim)}</strong></td>
          <td style="text-align: center;">${esc(fmtDateTime(sentAt))}</td>
          <td style="text-align: center;">${statusBadgeHtml(st)}</td>
          <td>${esc(feedback)}</td>
          <td>${esc(sender)}</td>
        </tr>
      `;
    }).join('');
  }

  function populateLogFilterOptions() {
    if (!filterTargetLog) return;
    const prev = filterTargetLog.value || 'ALL';
    const opts = ['<option value="ALL">Tất cả thiết bị</option>'];
    stateData.cabinets.forEach((c) => {
      const id = strOf(c, 'maTu', 'MaTu');
      opts.push(`<option value="${esc(id)}">Tủ ${esc(id)}</option>`);
    });
    stateData.routes.forEach((r) => {
      const id = strOf(r, 'maTuyen', 'MaTuyen');
      opts.push(`<option value="${esc(id)}">Tuyến ${esc(id)}</option>`);
    });
    stateData.lamps.forEach((l) => {
      const id = strOf(l, 'maDen', 'MaDen');
      opts.push(`<option value="${esc(id)}">Đèn ${esc(id)}</option>`);
    });
    filterTargetLog.innerHTML = opts.join('');
    if ([...filterTargetLog.options].some((o) => o.value === prev)) {
      filterTargetLog.value = prev;
    }
  }

  function renderNotifications(alerts) {
    const openAlerts = (alerts || []).filter((a) => Number(valOf(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 1);
    if (notiDropdownHeader) notiDropdownHeader.textContent = `Thông báo mới (${openAlerts.length})`;
    if (notiBadgeDot) notiBadgeDot.style.display = openAlerts.length > 0 ? 'block' : 'none';
    if (!notificationList) return;
    if (!openAlerts.length) {
      notificationList.innerHTML = '<li class="notification-item"><div><p class="noti-title">Không có cảnh báo cần xử lý</p></div></li>';
      return;
    }
    notificationList.innerHTML = openAlerts.slice(0, 5).map((a) => {
      const mucDo = Number(valOf(a, 'mucDo', 'MucDo'));
      const cls = mucDo >= 3 ? 'danger' : mucDo === 2 ? 'warning' : 'info';
      const target = strOf(a, 'maDen', 'MaDen') || strOf(a, 'maTuyen', 'MaTuyen') || strOf(a, 'maTu', 'MaTu') || 'Hệ thống';
      return `
        <li class="notification-item unread" style="cursor:pointer;" onclick="location.href='alert-detail.html?id=${encodeURIComponent(valOf(a, 'maCanhBao', 'MaCanhBao'))}'">
          <span class="noti-indicator ${cls}"></span>
          <div>
            <p class="noti-title">${esc(target)}: ${esc(valOf(a, 'noiDung', 'NoiDung'))}</p>
            <small class="noti-time">${esc(fmtDateTime(valOf(a, 'thoiGianPhatSinh', 'ThoiGianPhatSinh')))}</small>
          </div>
        </li>
      `;
    }).join('');
  }

  async function fetchWithRetry(fn, retries = 2) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const isClientErr = err?.status && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
        if (isClientErr || attempt === retries) break;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  async function refreshAllData(showNotify = false) {
    if (!window.api) return;
    try {
      const [cabs, routes, lamps, alerts, cabReads, lampReads, cmds] = await Promise.all([
        fetchWithRetry(() => window.api.get('/TuChieuSang')),
        fetchWithRetry(() => window.api.get('/TuyenChieuSang')),
        fetchWithRetry(() => window.api.get('/DiemDen')),
        window.api.get('/CanhBao').catch(() => []),
        window.api.get('/DuLieuGiamSatTu', { limit: 200 }).catch(() => []),
        window.api.get('/DuLieuGiamSatDen', { limit: 500 }).catch(() => []),
        window.api.get('/LenhDieuKhien', { limit: 50 }).catch(() => [])
      ]);

      stateData.cabinets = Array.isArray(cabs) ? cabs.filter((x) => !valOf(x, 'daXoa', 'DaXoa')) : [];
      stateData.routes = Array.isArray(routes) ? routes.filter((x) => !valOf(x, 'daXoa', 'DaXoa')) : [];
      stateData.lamps = Array.isArray(lamps) ? lamps.filter((x) => !valOf(x, 'daXoa', 'DaXoa')) : [];
      stateData.alerts = Array.isArray(alerts) ? alerts : [];
      stateData.commands = Array.isArray(cmds) ? cmds : [];

      const cabMap = new Map();
      (Array.isArray(cabReads) ? cabReads : []).forEach((r) => {
        const k = strOf(r, 'maTu', 'MaTu');
        if (k && !cabMap.has(k)) cabMap.set(k, r);
      });
      stateData.cabReadings = cabMap;

      const lampMap = new Map();
      (Array.isArray(lampReads) ? lampReads : []).forEach((r) => {
        const k = strOf(r, 'maDen', 'MaDen');
        if (k && !lampMap.has(k)) lampMap.set(k, r);
      });
      stateData.lampReadings = lampMap;

      const onlineCount = stateData.cabinets.filter((c) => window.getCabinetStateInfo(c).isOnline).length;
      if (ctrlTcpBadge) {
        ctrlTcpBadge.textContent = `SCADA Sync (${onlineCount}/${stateData.cabinets.length} Tủ Online)`;
      }
      if (ctrlTcpDot) {
        ctrlTcpDot.style.backgroundColor = onlineCount > 0 ? '#10B981' : '#F59E0B';
      }

      if (!selected) {
        const preselected = resolveInitialSelection(initialReqType, initialReqCode);
        if (preselected) {
          selected = preselected;
        } else {
          const firstLamp = stateData.lamps[0];
          const firstCab = stateData.cabinets[0];
          if (firstLamp) {
            selected = buildTargetNode('DEN', strOf(firstLamp, 'maDen', 'MaDen'));
          } else if (firstCab) {
            selected = buildTargetNode('TU', strOf(firstCab, 'maTu', 'MaTu'));
          }
        }
        if (selected) {
          setDimValue(selected.dim !== undefined ? selected.dim : (selected.active ? 100 : 0));
        }
      } else {
        const rebuilt = buildTargetNode(selected.type, selected.code);
        if (rebuilt) selected = rebuilt;
      }

      populateLogFilterOptions();
      renderTree();
      if (shouldScrollActive && deviceTreeRoot) {
        shouldScrollActive = false;
        const activeRow = deviceTreeRoot.querySelector('.hes-tree-row.active');
        if (activeRow) activeRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      updateDetailAndControlPanels();
      renderCommandLog();
      renderNotifications(stateData.alerts);

      if (showNotify) showToast('Đã làm mới cây thiết bị và nhật ký lệnh.', 'success');

      const hasPending = stateData.commands.some((c) => {
        const st = Number(valOf(c, 'trangThaiLenh', 'TrangThaiLenh'));
        return st === 0 || st === 1;
      });
      if (pollTimer) clearTimeout(pollTimer);
      if (hasPending || Date.now() < fastPollUntil) {
        pollTimer = setTimeout(() => refreshAllData(false), 900);
      }
    } catch (err) {
      console.error('[Control] Lỗi tải dữ liệu:', err);
      if (!stateData.cabinets.length && deviceTreeRoot) {
        deviceTreeRoot.innerHTML = `
          <div style="padding:20px;text-align:center;color:#64748B;">
            <p style="margin:0 0 10px;font-size:13px;">Không thể tải cây thiết bị từ máy chủ.</p>
            <button type="button" id="btnRetryTreeLoad" class="btn-secondary" style="padding:6px 14px;font-size:12px;">Thử tải lại</button>
          </div>
        `;
        const retryBtn = $('#btnRetryTreeLoad');
        if (retryBtn) retryBtn.addEventListener('click', () => refreshAllData(true));
      }
      showToast(`Không tải được dữ liệu thiết bị: ${err?.message || 'Lỗi mạng'}`, 'error');
    }
  }

  function openSafetyModal(action, displayVal) {
    if (!selected) {
      showToast('Vui lòng chọn một đối tượng trong cây thiết bị trước.', 'error');
      return;
    }
    if (selected.type === 'TU' && action !== 'DIM') {
      showToast('Tủ chiếu sáng vận hành liên tục 24/7; không được phép bật/tắt nguồn tủ trên phần mềm.', 'error');
      return;
    }
    const checkCab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === selected.ownerMaTu);
    const checkInfo = checkCab ? window.getCabinetStateInfo(checkCab) : { canRunLoads: false, powerDetail: 'Không rõ trạng thái tủ' };
    if (!checkInfo.canRunLoads) {
      showToast(`Không thể gửi lệnh: ${checkInfo.powerDetail}`, 'error');
      return;
    }

    pendingCommand = {
      type: selected.type,
      code: selected.code,
      action,
      mucSang: action === 'DIM' ? currentDimLevel : null
    };

    const actionText = action === 'BAT'
      ? 'BẬT NGUỒN / CHIẾU SÁNG (100%)'
      : action === 'TAT'
        ? 'TẮT NGUỒN / CẮT TẢI (0%)'
        : `ĐIỀU CHỈNH ĐỘ SÁNG DIM (${displayVal})`;

    if (modalTargetCode) modalTargetCode.textContent = `[${selected.type}] ${selected.code} – ${selected.name}`;
    if (modalCmdType) {
      modalCmdType.textContent = actionText;
      modalCmdType.style.color = action === 'TAT' ? '#DC2626' : '#2563EB';
    }
    if (btnModalConfirm) {
      btnModalConfirm.classList.toggle('danger', action === 'TAT');
      btnModalConfirm.disabled = false;
      btnModalConfirm.textContent = 'Xác nhận phát lệnh';
    }

    const ownerCab = stateData.cabinets.find((c) => strOf(c, 'maTu', 'MaTu') === selected.ownerMaTu);
    const isOwnerOnline = ownerCab ? window.getCabinetStateInfo(ownerCab).canRunLoads : true;
    if (modalOfflineWarning) {
      modalOfflineWarning.style.display = (ownerCab && !isOwnerOnline) ? 'block' : 'none';
    }

    if (safetyModalBackdrop) safetyModalBackdrop.classList.add('open');
  }

  function closeSafetyModal() {
    if (safetyModalBackdrop) safetyModalBackdrop.classList.remove('open');
    pendingCommand = null;
  }

  async function executeConfirmedCommand() {
    if (!pendingCommand) return;

    let user = {};
    try {
      user = JSON.parse(sessionStorage.getItem('smartlight_user_session') || '{}');
    } catch (_) { /* ignore */ }
    if (!user.maNguoiDung && typeof window.getCurrentRbacSession === 'function') {
      user = window.getCurrentRbacSession()?.session || {};
    }

    const payload = {
      maTu: pendingCommand.type === 'TU' ? pendingCommand.code : null,
      maTuyen: pendingCommand.type === 'TUYEN' ? pendingCommand.code : null,
      maDen: pendingCommand.type === 'DEN' ? pendingCommand.code : null,
      hanhDong: pendingCommand.action,
      mucSang: pendingCommand.mucSang,
      nguonLenh: 1,
      maNguoiDung: user.maNguoiDung || null
    };

    if (btnModalConfirm) {
      btnModalConfirm.disabled = true;
      btnModalConfirm.textContent = 'Đang gửi...';
    }

    try {
      await window.api.post('/LenhDieuKhien', payload);
      closeSafetyModal();
      fastPollUntil = Date.now() + 12000;
      showToast('Đã phát lệnh điều khiển thành công. Đang chờ phản hồi thiết bị...', 'success');
      await refreshAllData(false);
    } catch (err) {
      showToast(`Không gửi được lệnh: ${err?.message || 'Lỗi máy chủ'}`, 'error');
      if (btnModalConfirm) {
        btnModalConfirm.disabled = false;
        btnModalConfirm.textContent = 'Xác nhận phát lệnh';
      }
    }
  }

  // Event Listeners
  if (deviceTreeRoot) {
    deviceTreeRoot.addEventListener('click', (e) => {
      const toggle = e.target.closest('.js-tree-toggle');
      if (toggle) {
        e.stopPropagation();
        const key = toggle.getAttribute('data-expand');
        expanded[key] = !toggle.classList.contains('expanded');
        renderTree();
        return;
      }

      const row = e.target.closest('.js-tree-select');
      if (row) {
        const type = row.getAttribute('data-type');
        const code = row.getAttribute('data-code');
        const built = buildTargetNode(type, code);
        if (built) {
          selected = built;
          setDimValue(selected.dim !== undefined ? selected.dim : (selected.active ? 100 : 0));
          renderTree();
          updateDetailAndControlPanels();
          if (window.history && window.history.replaceState) {
            const nextUrl = `${window.location.pathname}?type=${encodeURIComponent(built.type)}&code=${encodeURIComponent(built.code)}`;
            window.history.replaceState(null, '', nextUrl);
          }
        }
      }
    });
  }

  if (treeSearchInput) {
    treeSearchInput.addEventListener('input', () => {
      if (topSearchInput && topSearchInput.value !== treeSearchInput.value) {
        topSearchInput.value = treeSearchInput.value;
      }
      renderTree();
    });
  }

  if (topSearchInput) {
    topSearchInput.addEventListener('input', () => {
      if (treeSearchInput) treeSearchInput.value = topSearchInput.value;
      renderTree();
    });
  }

  if (btnRefreshTree) btnRefreshTree.addEventListener('click', () => refreshAllData(true));
  if (btnPowerOn) btnPowerOn.addEventListener('click', () => openSafetyModal('BAT', '100%'));
  if (btnPowerOff) btnPowerOff.addEventListener('click', () => openSafetyModal('TAT', '0%'));
  if (btnSendDim) btnSendDim.addEventListener('click', () => openSafetyModal('DIM', `${currentDimLevel}%`));

  if (dimRangeSlider) {
    dimRangeSlider.addEventListener('input', (e) => setDimValue(e.target.value));
  }
  if (dimNumberInput) {
    dimNumberInput.addEventListener('change', (e) => setDimValue(e.target.value));
  }
  dimTickButtons.forEach((btn) => {
    btn.addEventListener('click', () => setDimValue(btn.getAttribute('data-dim-level')));
  });

  if (filterTargetLog) filterTargetLog.addEventListener('change', renderCommandLog);

  if (btnExportCmdCsv) {
    btnExportCmdCsv.addEventListener('click', () => {
      const rows = getFilteredCommands();
      if (!rows.length) {
        showToast('Không có dữ liệu lệnh để xuất CSV.', 'warning');
        return;
      }
      const header = ['MaLenh', 'ThietBiDich', 'HanhDong', 'MucSang', 'ThoiGianGui', 'TrangThai', 'PhanHoi', 'NguoiGui'];
      const lines = [header.join(',')];
      rows.forEach((c) => {
        const maDen = strOf(c, 'maDen', 'MaDen');
        const maTuyen = strOf(c, 'maTuyen', 'MaTuyen');
        const maTu = strOf(c, 'maTu', 'MaTu');
        const target = maDen || maTuyen || maTu;
        const action = strOf(c, 'hanhDong', 'HanhDong');
        const mucSang = valOf(c, 'mucSang', 'MucSang');
        const dim = mucSang !== null && mucSang !== undefined ? `${mucSang}%` : (action === 'BAT' ? '100%' : '0%');
        const sentAt = fmtDateTime(valOf(c, 'thoiGianGui', 'ThoiGianGui') || valOf(c, 'thoiGianTao', 'ThoiGianTao'));
        const st = Number(valOf(c, 'trangThaiLenh', 'TrangThaiLenh'));
        const stTxt = st === 0 ? 'Đang chờ' : st === 1 ? 'Đã gửi' : st === 2 ? 'Hoàn thành' : st === 3 ? 'Thất bại' : 'Hết hạn';
        const fb = strOf(c, 'noiDungPhanHoi', 'NoiDungPhanHoi');
        const sender = strOf(c, 'tenNguoiDung', 'TenNguoiDung') || strOf(c, 'maNguoiDung', 'MaNguoiDung');
        lines.push([valOf(c, 'maLenh', 'MaLenh'), target, action, dim, sentAt, stTxt, fb, sender]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      });
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nhat-ky-lenh-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  if (btnModalCancel) btnModalCancel.addEventListener('click', closeSafetyModal);
  if (btnModalConfirm) btnModalConfirm.addEventListener('click', executeConfirmedCommand);
  if (safetyModalBackdrop) {
    safetyModalBackdrop.addEventListener('click', (e) => {
      if (e.target === safetyModalBackdrop) closeSafetyModal();
    });
  }

  if (btnMarkAllRead) {
    btnMarkAllRead.addEventListener('click', (e) => {
      e.stopPropagation();
      if (notiBadgeDot) notiBadgeDot.style.display = 'none';
      document.querySelectorAll('.notification-item.unread').forEach((i) => i.classList.remove('unread'));
      if (notiDropdownHeader) notiDropdownHeader.textContent = 'Thông báo mới (0)';
    });
  }

  // Mobile Sidebar & Clock
  const sidebar = $('#sidebar');
  const backdrop = $('#sidebarBackdrop');
  const closeSidebar = () => {
    sidebar?.classList.remove('open');
    backdrop?.classList.remove('active');
  };
  $('#btnToggleMobileSidebar')?.addEventListener('click', () => {
    sidebar?.classList.add('open');
    backdrop?.classList.add('active');
  });
  $('#btnCloseSidebar')?.addEventListener('click', closeSidebar);
  backdrop?.addEventListener('click', closeSidebar);

  function updateClock() {
    if (!topbarLiveClock) return;
    const now = new Date();
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    topbarLiveClock.textContent = `${days[now.getDay()]}, ${now.toLocaleDateString('vi-VN')}`;
  }

  updateClock();
  setInterval(updateClock, 1000);
  applySessionRoleBadges();
  setDimValue(70);
  refreshAllData(false);
});
