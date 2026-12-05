/**
 * SmartLight Municipal IoT - Areas Management Logic (areas.html)
 * Nguồn dữ liệu 100% từ API: /KhuVuc, /TuChieuSang, /TuyenChieuSang, /DiemDen, /CanhBao
 */

let areasData = [];
let editingAreaId = null;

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
  if (typeof window.getCurrentRbacSession === 'function') {
    const rbac = window.getCurrentRbacSession();
    return Boolean(rbac?.role?.canWriteAreas);
  }
  return true;
}

function updateSummaryStats() {
  const sum = (key) => areasData.reduce((acc, item) => acc + Number(item[key] || 0), 0);
  document.getElementById('statTotalAreas').textContent = String(areasData.length);
  document.getElementById('statTotalCabinets').textContent = sum('cabinets').toLocaleString('vi-VN');
  document.getElementById('statTotalRoutes').textContent = sum('routes').toLocaleString('vi-VN');
  document.getElementById('statTotalLamps').textContent = sum('lamps').toLocaleString('vi-VN');
}

function openAreaModal(area = null) {
  const modal = document.getElementById('modalAddArea');
  const form = document.getElementById('formAddArea');
  const title = document.getElementById('areaModalTitle');
  const submit = document.getElementById('areaSubmitButton');
  const codeInput = document.getElementById('areaCodeInput');
  if (!modal || !form) return;

  form.reset();
  editingAreaId = area?.id || null;
  if (title) title.textContent = area ? `Chỉnh sửa khu vực ${area.id}` : 'Thêm khu vực chiếu sáng';
  if (submit) submit.textContent = area ? 'Lưu thay đổi' : 'Tạo khu vực';
  if (codeInput) codeInput.readOnly = Boolean(area);

  if (area) {
    document.getElementById('areaCodeInput').value = area.id;
    document.getElementById('areaNameInput').value = area.name;
    document.getElementById('areaDescInput').value = area.description || '';
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAreaModal() {
  const modal = document.getElementById('modalAddArea');
  modal?.classList.add('hidden');
  modal?.classList.remove('flex');
  const codeInput = document.getElementById('areaCodeInput');
  if (codeInput) codeInput.readOnly = false;
  editingAreaId = null;
}

function renderAreasTable() {
  const tbody = document.getElementById('areasTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchAreaInput')?.value || '').trim().toLowerCase();
  const filtered = areasData.filter((item) => {
    if (!query) return true;
    return (
      item.id.toLowerCase().includes(query) ||
      item.name.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query)
    );
  });

  const countLabel = document.getElementById('areaCountLabel');
  if (countLabel) {
    countLabel.textContent = `Hiển thị ${filtered.length}/${areasData.length} khu vực`;
  }

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" class="py-10 text-center text-slate-400">
          ${areasData.length ? 'Không có khu vực nào khớp từ khóa tìm kiếm.' : 'Chưa có dữ liệu khu vực trong cơ sở dữ liệu.'}
        </td>
      </tr>
    `;
    return;
  }

  const editable = canEditAreas();

  tbody.innerHTML = filtered.map((item) => {
    const cabBadge = item.cabinets === 0
      ? '<span class="text-slate-400 font-mono">0</span>'
      : `<span class="font-mono font-semibold text-slate-800"><span class="${item.onlineCabinets > 0 ? 'text-emerald-600' : 'text-slate-500'}">${item.onlineCabinets}</span>/${item.cabinets}</span>`;

    const alertBadge = item.alerts > 0
      ? `<span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">${item.alerts}</span>`
      : '<span class="text-slate-400 font-mono">0</span>';

    const editBtns = editable
      ? `
        <button type="button" data-action="edit" data-area-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Chỉnh sửa">
          <span class="material-symbols-outlined text-[17px]">edit</span>
        </button>
        <button type="button" data-action="delete" data-area-id="${escapeHtml(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition" title="Xóa khu vực">
          <span class="material-symbols-outlined text-[17px]">delete</span>
        </button>
      `
      : '';

    return `
      <tr class="area-row hover:bg-slate-50/90 transition-colors cursor-pointer" data-area-id="${escapeHtml(item.id)}">
        <td class="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">${escapeHtml(item.id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(item.name)}</td>
        <td class="py-3.5 px-4 text-slate-500 max-w-xs truncate" title="${escapeHtml(item.description)}">${escapeHtml(item.description || '—')}</td>
        <td class="py-3.5 px-4 text-center">${cabBadge}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.routes}</td>
        <td class="py-3.5 px-4 text-center font-mono font-semibold text-slate-800">${item.lamps}</td>
        <td class="py-3.5 px-4 text-center">${alertBadge}</td>
        <td class="py-3.5 px-4 text-center font-mono text-[11px] text-slate-500 whitespace-nowrap">${escapeHtml(item.updated)}</td>
        <td class="py-3.5 px-4 text-center whitespace-nowrap" onclick="event.stopPropagation()">
          <a href="area-detail.html?id=${encodeURIComponent(item.id)}" class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-primary hover:bg-slate-100 transition" title="Xem thiết bị thuộc khu vực">
            <span class="material-symbols-outlined text-[17px]">visibility</span>
          </a>
          ${editBtns}
        </td>
      </tr>
    `;
  }).join('');
}

async function loadAreasFromApi() {
  const tbody = document.getElementById('areasTableBody');
  if (!window.api) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="py-10 text-center text-rose-600">Chưa nạp API client.</td></tr>';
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
    const openAlerts = (Array.isArray(apiAlerts) ? apiAlerts : []).filter((a) => Number(readField(a, 'trangThaiXuLy', 'TrangThaiXuLy')) !== 2);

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

      const onlineCabinets = areaCabinets.filter((c) => Boolean(readField(c, 'trangThaiKetNoi', 'TrangThaiKetNoi'))).length;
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
      tbody.innerHTML = `<tr><td colspan="9" class="py-10 text-center text-rose-600">Không tải được dữ liệu khu vực: ${escapeHtml(error.message)}</td></tr>`;
    }
    showToast(`Không tải được dữ liệu khu vực: ${error.message}`, 'error');
  }
}

async function deleteArea(id) {
  const area = areasData.find((item) => item.id === id);
  if (!area) return;
  if (!confirm(`Bạn có chắc muốn xóa khu vực ${id} (${area.name})?`)) return;

  try {
    await window.api.delete(`/KhuVuc/${encodeURIComponent(id)}`);
    showToast(`Đã xóa khu vực ${id}.`);
    await loadAreasFromApi();
  } catch (error) {
    showToast(error.message || `Không xóa được khu vực ${id}.`, 'error');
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
    addBtn.style.display = 'none';
  }

  addBtn?.addEventListener('click', () => openAreaModal());
  document.getElementById('btnRefreshAreas')?.addEventListener('click', loadAreasFromApi);
  ['btnCloseAddAreaModal', 'btnCancelAddAreaModal'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', closeAreaModal);
  });

  document.getElementById('formAddArea')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('areaSubmitButton');
    const id = document.getElementById('areaCodeInput').value.trim();
    const name = document.getElementById('areaNameInput').value.trim();
    const description = document.getElementById('areaDescInput').value.trim();

    if (!id || !name) {
      showToast('Mã khu vực và tên phường/xã không được để trống.', 'error');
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
        await window.api.post('/KhuVuc', {
          maKhuVuc: id,
          tenPhuongXa: name,
          moTa: description || null
        });
        showToast(`Đã thêm khu vực ${id}.`);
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

  document.getElementById('areasTableBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      event.stopPropagation();
      const { action, areaId } = btn.dataset;
      if (action === 'edit') {
        const area = areasData.find((x) => x.id === areaId);
        if (area) openAreaModal(area);
      } else if (action === 'delete') {
        deleteArea(areaId);
      }
      return;
    }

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
