/**
 * SmartLight Municipal IoT - Cabinets Management Logic (cabinets.html)
 * Hiển thị danh sách tất cả tủ chiếu sáng hiện có từ API (trình bày gọn giống Khu vực).
 */

let cabinetsData = [];
let areasList = [];
let editingCabinetId = null;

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
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.role?.canWriteDevices);
  }
  return true;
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
  const submit = document.getElementById('cabSubmitButton');
  const codeInput = document.getElementById('cabCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingCabinetId = cab?.id || null;
  if (title) title.textContent = cab ? `Chỉnh sửa tủ ${cab.id}` : 'Thêm tủ chiếu sáng mới';
  if (submit) submit.textContent = cab ? 'Lưu thay đổi' : 'Tạo tủ';
  if (codeInput) codeInput.readOnly = Boolean(cab);

  if (cab) {
    document.getElementById('cabCodeInput').value = cab.id;
    document.getElementById('cabAreaInput').value = cab.areaId;
    document.getElementById('cabNameInput').value = cab.name;
    document.getElementById('cabAddressInput').value = cab.address;
    document.getElementById('cabDeviceIdInput').value = cab.deviceId || '';
    document.getElementById('cabLatInput').value = cab.viDo ?? '';
    document.getElementById('cabLngInput').value = cab.kinhDo ?? '';
    document.getElementById('cabDescInput').value = cab.description || '';
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeCabinetModal() {
  const modal = document.getElementById('modalCabinetForm');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  const codeInput = document.getElementById('cabCodeInput');
  if (codeInput) codeInput.readOnly = false;
  editingCabinetId = null;
}

function renderCabinetsTable() {
  const tbody = document.getElementById('cabinetsTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchCabinetInput')?.value || '').trim().toLowerCase();
  const areaFilter = document.getElementById('filterAreaSelect')?.value || 'all';
  const statusFilter = document.getElementById('filterStatusSelect')?.value || 'all';

  const filtered = cabinetsData.filter((item) => {
    if (areaFilter !== 'all' && item.areaId !== areaFilter) return false;
    if (statusFilter === 'online' && !item.connected) return false;
    if (statusFilter === 'offline' && item.connected) return false;
    if (statusFilter === 'fault' && !item.hasFault) return false;
    if (!query) return true;
    return (
      item.id.toLowerCase().includes(query) ||
      item.name.toLowerCase().includes(query) ||
      item.address.toLowerCase().includes(query) ||
      item.areaName.toLowerCase().includes(query)
    );
  });

  const countLabel = document.getElementById('cabinetCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${cabinetsData.length} tủ`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="py-10 text-center text-slate-400">
          ${cabinetsData.length ? 'Không có tủ chiếu sáng nào phù hợp bộ lọc.' : 'Chưa có tủ chiếu sáng nào trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    return;
  }

  const editable = canEditCabinets();

  tbody.innerHTML = filtered.map((item) => {
    const connBadge = item.hasFault
      ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold border border-rose-200"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>Sự cố</span>'
      : item.connected
        ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Online</span>'
        : '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold border border-slate-200"><span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>Offline</span>';

    const powerText = item.powerState === 'ON'
      ? '<span class="font-mono font-bold text-emerald-600">ON</span>'
      : item.powerState === 'OFF'
        ? '<span class="font-mono font-bold text-slate-500">OFF</span>'
        : '<span class="font-mono text-amber-600">UNKNOWN</span>';

    const alertBadge = item.openAlerts > 0
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">${item.openAlerts}</span>`
      : '<span class="text-slate-400 font-mono">0</span>';

    const editBtns = editable
      ? `
        <button type="button" data-action="edit" data-cabinet-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Chỉnh sửa">
          <span class="material-symbols-outlined text-[17px]">edit</span>
        </button>
        <button type="button" data-action="delete" data-cabinet-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition" title="Xóa tủ">
          <span class="material-symbols-outlined text-[17px]">delete</span>
        </button>
      `
      : '';

    return `
      <tr class="cabinet-row hover:bg-slate-50/90 transition-colors cursor-pointer" data-cabinet-id="${escapeHtml(item.id)}">
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${escapeHtml(item.areaName)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.address)}">${escapeHtml(item.address || '—')}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap">${connBadge}</td>
        <td class="py-3.5 px-4 text-center">${powerText}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.routesCount}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.lampsCount}</td>
        <td class="py-3.5 px-4 text-center">${alertBadge}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap" onclick="event.stopPropagation()">
          <a href="cabinets-detail.html?id=${encodeURIComponent(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Xem tuyến & điểm đèn thuộc tủ">
            <span class="material-symbols-outlined text-[17px]">visibility</span>
          </a>
          ${editBtns}
        </td>
      </tr>
    `;
  }).join('');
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
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 2);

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

      const hasRouteFault = cabRoutes.some((r) => Number(readField(r, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3);
      const hasLampFault = cabLamps.some((l) => Number(readField(l, 'trangThaiHoatDong', 'TrangThaiHoatDong')) === 3);

      return {
        id,
        name: String(readField(c, 'tenTu', 'TenTu') || id),
        areaId,
        areaName: areaMap.get(areaId) || areaId || '—',
        address: String(readField(c, 'diaChi', 'DiaChi') || ''),
        deviceId: String(readField(c, 'maThietBi', 'MaThietBi') || ''),
        viDo: readField(c, 'viDo', 'ViDo'),
        kinhDo: readField(c, 'kinhDo', 'KinhDo'),
        description: String(readField(c, 'moTa', 'MoTa') || ''),
        connected: Boolean(readField(c, 'trangThaiKetNoi', 'TrangThaiKetNoi')),
        powerState: String(readField(c, 'trangThaiNguon', 'TrangThaiNguon') || 'UNKNOWN').toUpperCase(),
        routesCount: cabRoutes.length,
        lampsCount: cabLamps.length,
        openAlerts: cabOpenAlerts.length,
        hasFault: cabOpenAlerts.length > 0 || hasRouteFault || hasLampFault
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

async function deleteCabinet(id) {
  const cab = cabinetsData.find((c) => c.id === id);
  if (!cab) return;
  if (!confirm(`Bạn có chắc muốn xóa tủ ${id} (${cab.name})?`)) return;

  try {
    await window.api.delete(`/TuChieuSang/${encodeURIComponent(id)}`);
    showToast(`Đã xóa tủ ${id}.`);
    await loadCabinetsFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được tủ ${id}.`, 'error');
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

  addBtn?.addEventListener('click', () => openCabinetModal());
  document.getElementById('btnRefreshCabinets')?.addEventListener('click', loadCabinetsFromApi);
  ['btnCloseCabinetModal', 'btnCancelCabinetModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeCabinetModal);
  });

  document.getElementById('formCabinet')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('cabSubmitButton');
    const code = document.getElementById('cabCodeInput').value.trim();
    const areaId = document.getElementById('cabAreaInput').value.trim();
    const name = document.getElementById('cabNameInput').value.trim();
    const address = document.getElementById('cabAddressInput').value.trim();
    const deviceId = document.getElementById('cabDeviceIdInput').value.trim();
    const latRaw = document.getElementById('cabLatInput').value.trim();
    const lngRaw = document.getElementById('cabLngInput').value.trim();
    const desc = document.getElementById('cabDescInput').value.trim();

    if (!code || !areaId || !name || !address) {
      showToast('Vui lòng nhập đầy đủ mã tủ, khu vực, tên tủ và địa chỉ.', 'error');
      return;
    }

    const viDo = latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const kinhDo = lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
    if ((viDo === null) !== (kinhDo === null)) {
      showToast('Nếu nhập tọa độ GPS phải nhập cả Vĩ độ và Kinh độ.', 'error');
      return;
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
          maThietBi: deviceId || null,
          viDo,
          kinhDo,
          moTa: desc || null
        });
        showToast(`Đã cập nhật tủ ${editingCabinetId}.`);
      } else {
        await window.api.post('/TuChieuSang', {
          maTu: code,
          tenTu: name,
          diaChi: address,
          maKhuVuc: areaId,
          maThietBi: deviceId || null,
          viDo,
          kinhDo,
          moTa: desc || null,
          trangThaiKetNoi: false,
          trangThaiNguon: 'UNKNOWN',
          cheDoVanHanh: 0
        });
        showToast(`Đã thêm tủ ${code}.`);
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

  document.getElementById('cabinetsTableBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      event.stopPropagation();
      const { action, cabinetId } = btn.dataset;
      if (action === 'edit') {
        const cab = cabinetsData.find((c) => c.id === cabinetId);
        if (cab) openCabinetModal(cab);
      } else if (action === 'delete') {
        deleteCabinet(cabinetId);
      }
      return;
    }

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
