document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const value = (item, pascal, camel) => item?.[pascal] ?? item?.[camel] ?? '';
  const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const showToast = (message, type = 'success') => {
    const container = $('#toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold bg-slate-900 text-white ${type === 'success' ? 'border-slate-800' : 'border-rose-800'}`;
    toast.textContent = message;
    container.append(toast);
    setTimeout(() => toast.remove(), 4000);
  };
  const modalCreate = $('#modalCreateSchedule');
  const tbody = $('#scheduleTableBody');
  if (tbody) tbody.innerHTML = '<tr><td class="py-6 px-4 text-center text-slate-500" colspan="9">Đang tải lịch vận hành...</td></tr>';
  $('#inlineDetailSection')?.classList.add('hidden');
  ['#metricTotal', '#metricActive', '#metricPaused', '#metricExpiring', '#tableTotalCount', '#tableShowingCount']
    .forEach((selector) => { if ($(selector)) $(selector).textContent = '—'; });
  let schedules = [];
  let scheduleDetails = [];
  let areas = [];
  let cabinets = [];
  let routes = [];
  let lights = [];
  let currentPage = 1;
  let pageSize = Number($('#pageSizeSelect')?.value) || 10;

  const isDeleted = (item) => Boolean(item?.DaXoa ?? item?.daXoa);
  const trimId = (val) => String(val ?? '').trim();

  const detailsFor = (id) => scheduleDetails.filter((detail) => Number(value(detail, 'MaLich', 'maLich')) === Number(id));
  const targetFor = (schedule) => {
    const target = trimId(value(schedule, 'MaTu', 'maTu') || value(schedule, 'MaTuyen', 'maTuyen') || value(schedule, 'MaDen', 'maDen'));
    const collection = value(schedule, 'MaTu', 'maTu') ? cabinets
      : value(schedule, 'MaTuyen', 'maTuyen') ? routes : lights;
    const idKey = value(schedule, 'MaTu', 'maTu') ? 'MaTu'
      : value(schedule, 'MaTuyen', 'maTuyen') ? 'MaTuyen' : 'MaDen';
    const nameKey = value(schedule, 'MaTu', 'maTu') ? 'TenTu'
      : value(schedule, 'MaTuyen', 'maTuyen') ? 'TenTuyen' : 'TenDen';
    const found = collection.find((item) => trimId(value(item, idKey, idKey[0].toLowerCase() + idKey.slice(1))) === target);
    return found
      ? `${value(found, nameKey, nameKey[0].toLowerCase() + nameKey.slice(1))} (${target})`
      : target || 'Chưa gán thiết bị';
  };
  const areaFor = (schedule) => {
    let cabinetId = trimId(value(schedule, 'MaTu', 'maTu'));
    let routeId = trimId(value(schedule, 'MaTuyen', 'maTuyen'));
    const lampId = trimId(value(schedule, 'MaDen', 'maDen'));

    if (!routeId && lampId) {
      const lamp = lights.find((item) => trimId(value(item, 'MaDen', 'maDen')) === lampId);
      routeId = trimId(value(lamp, 'MaTuyen', 'maTuyen'));
    }
    if (!cabinetId && routeId) {
      const route = routes.find((item) => trimId(value(item, 'MaTuyen', 'maTuyen')) === routeId);
      cabinetId = trimId(value(route, 'MaTu', 'maTu'));
    }
    if (!cabinetId) return { maKhuVuc: '', tenKhuVuc: '' };

    const cabinet = cabinets.find((item) => trimId(value(item, 'MaTu', 'maTu')) === cabinetId);
    const areaId = trimId(value(cabinet, 'MaKhuVuc', 'maKhuVuc'));
    if (!areaId) return { maKhuVuc: '', tenKhuVuc: '' };

    const areaObj = areas.find((item) => trimId(value(item, 'MaKhuVuc', 'maKhuVuc')) === areaId);
    const areaName = trimId(value(areaObj, 'TenPhuongXa', 'tenPhuongXa')) || areaId;
    return { maKhuVuc: areaId, tenKhuVuc: areaName };
  };
  const populateAreaFilter = () => {
    const filterArea = $('#filterArea');
    if (!filterArea) return;
    const prevVal = filterArea.value || 'all';
    filterArea.replaceChildren(new Option('Tất cả khu vực', 'all'));
    areas.filter((a) => !isDeleted(a)).forEach((a) => {
      const id = trimId(value(a, 'MaKhuVuc', 'maKhuVuc'));
      const name = trimId(value(a, 'TenPhuongXa', 'tenPhuongXa')) || id;
      if (id) filterArea.add(new Option(name, id));
    });
    if ([...filterArea.options].some((o) => o.value === prevVal)) {
      filterArea.value = prevVal;
    }
  };
  const typeFor = (schedule) => value(schedule, 'MaTu', 'maTu') ? 'Tủ chiếu sáng'
    : value(schedule, 'MaTuyen', 'maTuyen') ? 'Tuyến' : value(schedule, 'MaDen', 'maDen') ? 'Điểm đèn' : 'Chưa gán';
  const statusFor = (schedule) => {
    if (!Boolean(value(schedule, 'DangApDung', 'dangApDung'))) return 'Tạm dừng';
    const endDate = value(schedule, 'NgayKetThuc', 'ngayKetThuc');
    if (endDate) {
      const remainingDays = (new Date(`${String(endDate).slice(0, 10)}T00:00:00`) - new Date(new Date().toDateString())) / 86400000;
      if (remainingDays < 0) return 'Đã hết hiệu lực';
      if (remainingDays <= 7) return 'Sắp hết hiệu lực';
    }
    return 'Đang hoạt động';
  };
  const dateForDisplay = (date) => date ? new Date(`${String(date).slice(0, 10)}T00:00:00`).toLocaleDateString('vi-VN') : 'Không giới hạn';
  const eventSummary = (id) => {
    const events = detailsFor(id);
    if (!events.length) return 'Chưa cấu hình mốc';
    const times = [...new Set(
      events.map((event) => String(value(event, 'GioThucHien', 'gioThucHien')).slice(0, 5)).filter(Boolean)
    )].sort();
    if (!times.length) return 'Chưa cấu hình mốc';
    if (times.length === 1) return times[0];
    if (times.length <= 3) return times.join(' → ');
    return `${times[0]} – ${times[times.length - 1]} (${times.length} mốc)`;
  };
  const weekdaysSummary = (id) => {
    const events = detailsFor(id);
    if (!events.length) return 'Chưa cấu hình ngày';
    const hasDaily = events.some((event) => {
      const raw = event?.ThuTrongTuan ?? event?.thuTrongTuan;
      return raw === null || raw === undefined || raw === '';
    });
    if (hasDaily) return 'Hằng ngày';

    const names = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const days = [...new Set(events.map((event) => Number(value(event, 'ThuTrongTuan', 'thuTrongTuan'))))]
      .filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
    if (!days.length) return 'Chưa cấu hình ngày';
    if (days.length === 7) return 'Hằng ngày';
    return days.map((day) => names[day - 1]).join(', ');
  };
  const getFilteredSchedules = () => {
    const query = ($('#searchInput')?.value || '').trim().toLocaleLowerCase('vi');
    const area = $('#filterArea')?.value || 'all';
    const type = $('#filterType')?.value || 'all';
    const status = $('#filterStatus')?.value || 'all';

    return schedules.filter((schedule) => {
      const id = value(schedule, 'MaLich', 'maLich');
      const statusText = statusFor(schedule);
      const typeText = typeFor(schedule);
      const areaInfo = areaFor(schedule);

      if (area !== 'all' && areaInfo.maKhuVuc !== area) return false;
      if (type !== 'all' && typeText !== type) return false;
      if (status !== 'all' && statusText !== status) return false;
      if (!query) return true;

      const haystack = `#${id} ${value(schedule, 'TenLich', 'tenLich')} ${targetFor(schedule)} ${areaInfo.tenKhuVuc} ${typeText} ${eventSummary(id)} ${weekdaysSummary(id)} ${statusText}`.toLocaleLowerCase('vi');
      return haystack.includes(query);
    });
  };
  const updateMetrics = () => {
    const activeCount = schedules.filter((item) => statusFor(item) === 'Đang hoạt động').length;
    const pausedCount = schedules.filter((item) => statusFor(item) === 'Tạm dừng').length;
    const expiringCount = schedules.filter((item) => statusFor(item) === 'Sắp hết hiệu lực').length;
    if ($('#metricTotal')) $('#metricTotal').textContent = String(schedules.length);
    if ($('#metricActive')) $('#metricActive').textContent = String(activeCount);
    if ($('#metricPaused')) $('#metricPaused').textContent = String(pausedCount);
    if ($('#metricExpiring')) $('#metricExpiring').textContent = String(expiringCount);
  };
  const renderPagination = (totalPages) => {
    const container = $('#paginationContainer');
    if (!container) return;
    if (totalPages <= 1) {
      container.innerHTML = '';
      return;
    }

    const parts = [];
    const prevDisabled = currentPage <= 1;
    parts.push(
      `<button type="button" data-page="${currentPage - 1}" ${prevDisabled ? 'disabled' : ''} class="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white ${prevDisabled ? 'text-slate-300 cursor-not-allowed' : 'text-slate-600 hover:bg-slate-50 shadow-sm transition'}" aria-label="Trang trước"><svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" stroke-linecap="round" stroke-linejoin="round"></path></svg></button>`
    );

    const pages = [];
    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1) {
        pages.push(p);
      } else if (pages[pages.length - 1] !== '...') {
        pages.push('...');
      }
    }

    pages.forEach((p) => {
      if (p === '...') {
        parts.push('<span class="text-slate-400 px-1 text-xs font-bold">...</span>');
      } else if (p === currentPage) {
        parts.push(`<button type="button" data-page="${p}" class="w-8 h-8 flex items-center justify-center rounded-lg text-[#0f2442] text-xs font-bold shadow-sm" style="background-color: rgb(186, 209, 230); border: 1px solid rgb(159, 189, 214);">${p}</button>`);
      } else {
        parts.push(`<button type="button" data-page="${p}" class="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-semibold transition">${p}</button>`);
      }
    });

    const nextDisabled = currentPage >= totalPages;
    parts.push(
      `<button type="button" data-page="${currentPage + 1}" ${nextDisabled ? 'disabled' : ''} class="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white ${nextDisabled ? 'text-slate-300 cursor-not-allowed' : 'text-slate-600 hover:bg-slate-50 shadow-sm transition'}" aria-label="Trang sau"><svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round"></path></svg></button>`
    );

    container.innerHTML = parts.join('');
  };
  const syncSelectAllState = () => {
    const selectAll = $('#selectAllCheckbox');
    if (!selectAll) return;
    const boxes = $$('#scheduleTableBody .row-checkbox');
    if (!boxes.length) {
      selectAll.checked = false;
      selectAll.indeterminate = false;
      return;
    }
    const checkedCount = boxes.filter((b) => b.checked).length;
    selectAll.checked = checkedCount === boxes.length;
    selectAll.indeterminate = checkedCount > 0 && checkedCount < boxes.length;
  };
  const renderSchedules = () => {
    if (!tbody) return;
    $('#inlineDetailSection')?.classList.add('hidden');
    updateMetrics();

    const filtered = getFilteredSchedules();
    const totalCountEl = $('#tableTotalCount');
    const showingEl = $('#tableShowingCount');
    if (totalCountEl) totalCountEl.textContent = String(filtered.length);

    tbody.replaceChildren();
    if (!filtered.length) {
      const row = document.createElement('tr');
      row.innerHTML = `<td class="py-6 px-4 text-center text-slate-500" colspan="9">${schedules.length ? 'Không tìm thấy lịch vận hành phù hợp với bộ lọc.' : 'Chưa có lịch vận hành.'}</td>`;
      tbody.append(row);
      if (showingEl) showingEl.textContent = '0';
      renderPagination(0);
      syncSelectAllState();
      updateBatchBar();
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + pageSize);

    if (showingEl) showingEl.textContent = `${startIdx + 1} - ${startIdx + pageItems.length}`;
    renderPagination(totalPages);

    pageItems.forEach((schedule) => {
      const id = value(schedule, 'MaLich', 'maLich');
      const statusText = statusFor(schedule);
      const areaInfo = areaFor(schedule);
      const enabled = statusText === 'Đang hoạt động';
      const statusClass = enabled ? 'bg-emerald-50 text-emerald-700'
        : statusText === 'Tạm dừng' ? 'bg-amber-50 text-amber-700'
          : statusText === 'Sắp hết hiệu lực' ? 'bg-orange-50 text-orange-700' : 'bg-slate-100 text-slate-600';
      const areaSubHtml = areaInfo.tenKhuVuc
        ? `<div class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(areaInfo.tenKhuVuc)}</div>`
        : '';
      const row = document.createElement('tr');
      row.className = 'transition-colors cursor-pointer row-schedule hover:bg-slate-50/70';
      row.dataset.id = id;
      row.dataset.status = statusText;
      row.dataset.type = typeFor(schedule);
      row.dataset.areaId = areaInfo.maKhuVuc;
      row.innerHTML = `
        <td class="py-3.5 px-4 text-center"><input class="rounded border-slate-300 text-brand-600 w-4 h-4 cursor-pointer row-checkbox" type="checkbox" value="${escapeHtml(id)}" aria-label="Chọn lịch ${escapeHtml(id)}"></td>
        <td class="py-3.5 px-3 font-mono font-bold text-brand-600">#${escapeHtml(id)}</td>
        <td class="py-3.5 px-4 font-bold text-slate-900">${escapeHtml(value(schedule, 'TenLich', 'tenLich'))}</td>
        <td class="py-3.5 px-4 text-slate-700"><div>${escapeHtml(targetFor(schedule))}</div>${areaSubHtml}</td>
        <td class="py-3.5 px-3">${escapeHtml(typeFor(schedule))}</td>
        <td class="py-3.5 px-3 text-center font-mono text-slate-600">${escapeHtml(eventSummary(id))}</td>
        <td class="py-3.5 px-3 text-slate-600">${escapeHtml(weekdaysSummary(id))}</td>
        <td class="py-3.5 px-4 text-center"><span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${statusClass}">${statusText}</span></td>
        <td class="py-3.5 px-4 text-center"><button type="button" class="p-1 text-brand-600 hover:text-brand-800 btn-view-detail" data-id="${escapeHtml(id)}" aria-label="Xem chi tiết lịch ${escapeHtml(id)}">Chi tiết</button></td>`;
      tbody.append(row);
    });
    syncSelectAllState();
    updateBatchBar();
  };
  const updateBatchBar = () => {
    const checked = $$('#scheduleTableBody .row-checkbox:checked');
    const bar = $('#batchActionBar');
    const count = $('#selectedCount');
    if (bar) bar.classList.toggle('hidden', checked.length === 0);
    if (count) count.textContent = String(checked.length);
  };
  const setModal = (modal, visible) => {
    if (!modal) return;
    modal.classList.toggle('hidden', !visible);
    modal.classList.toggle('flex', visible);
  };
  const targetType = $('#newScheduleType');
  const targetSelect = $('#newScheduleTarget');
  const fillTargets = () => {
    if (!targetSelect) return;
    const activeCabinetIds = new Set(cabinets.filter((c) => !isDeleted(c)).map((c) => trimId(value(c, 'MaTu', 'maTu'))));
    const activeRoutes = routes.filter((r) => !isDeleted(r) && activeCabinetIds.has(trimId(value(r, 'MaTu', 'maTu'))));
    const activeRouteIds = new Set(activeRoutes.map((r) => trimId(value(r, 'MaTuyen', 'maTuyen'))));
    const activeLights = lights.filter((l) => !isDeleted(l) && activeRouteIds.has(trimId(value(l, 'MaTuyen', 'maTuyen'))));

    const items = targetType?.value === 'light' ? activeLights : activeRoutes;
    const idKey = targetType?.value === 'light' ? 'MaDen' : 'MaTuyen';
    const nameKey = targetType?.value === 'light' ? 'TenDen' : 'TenTuyen';
    targetSelect.replaceChildren(new Option('Chọn đối tượng áp dụng', ''));
    items.forEach((item) => {
      const id = trimId(value(item, idKey, idKey[0].toLowerCase() + idKey.slice(1)));
      const name = value(item, nameKey, nameKey[0].toLowerCase() + nameKey.slice(1));
      targetSelect.add(new Option(`${name} (${id})`, id));
    });
  };
  const schedulePayload = (schedule, active = value(schedule, 'DangApDung', 'dangApDung'), replaceOld = false) => {
    const rawEnd = value(schedule, 'NgayKetThuc', 'ngayKetThuc');
    return {
      tenLich: value(schedule, 'TenLich', 'tenLich'),
      ngayBatDau: String(value(schedule, 'NgayBatDau', 'ngayBatDau')).slice(0, 10),
      ngayKetThuc: rawEnd ? String(rawEnd).slice(0, 10) : null,
      dangApDung: Boolean(active),
      maTu: value(schedule, 'MaTu', 'maTu') || null,
      maTuyen: value(schedule, 'MaTuyen', 'maTuyen') || null,
      maDen: value(schedule, 'MaDen', 'maDen') || null,
      maNguoiTao: value(schedule, 'MaNguoiTao', 'maNguoiTao') || null,
      thayTheLichCu: Boolean(replaceOld)
    };
  };
  const formatConflictConfirm = (conflicts = [], subjectName = 'Thiết bị này') => {
    const lines = (Array.isArray(conflicts) ? conflicts : []).map((c) => {
      const start = dateForDisplay(c.ngayBatDau);
      const end = c.ngayKetThuc ? dateForDisplay(c.ngayKetThuc) : 'Vô thời hạn';
      return `- #${c.maLich}: ${c.tenLich} (${start} – ${end})`;
    }).join('\n');
    return `${subjectName} đã có lịch đang áp dụng trùng thời gian:\n${lines || '- Lịch khác đang hoạt động'}\n\nKhông thể áp dụng cùng lúc 2 lịch. Bạn có muốn TẠM DỪNG lịch cũ và ÁP DỤNG lịch mới thay thế không?`;
  };
  const updateOne = async (schedule, active) => {
    try {
      await api.put(`/LichVanHanh/${value(schedule, 'MaLich', 'maLich')}`, schedulePayload(schedule, active, false));
      return 'updated';
    } catch (error) {
      if (active && error.status === 409 && error.data?.requiresReplacement) {
        const subject = `#${value(schedule, 'MaLich', 'maLich')} (${targetFor(schedule)})`;
        if (!confirm(formatConflictConfirm(error.data.conflicts, subject))) {
          return 'cancelled';
        }
        await api.put(`/LichVanHanh/${value(schedule, 'MaLich', 'maLich')}`, schedulePayload(schedule, active, true));
        return 'replaced';
      }
      throw error;
    }
  };

  $('#btnCreateSchedule')?.addEventListener('click', () => {
    const startDate = $('#newScheduleStartDate');
    if (startDate && !startDate.value) {
      const now = new Date();
      startDate.value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }
    setModal(modalCreate, true);
  });
  targetType?.addEventListener('change', fillTargets);
  [$('#btnCloseCreateModal'), $('#btnCancelCreateModal')].forEach((button) => button?.addEventListener('click', () => setModal(modalCreate, false)));
  $('#formCreateSchedule')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const selectedTarget = targetSelect?.value;
    const selectedDays = $$('.schedule-weekday:checked').map((checkbox) => Number(checkbox.value));
    if (!selectedTarget || selectedDays.length === 0) {
      showToast('Chọn thiết bị áp dụng và ít nhất một ngày trong tuần.', 'error');
      return;
    }
    const startDate = $('#newScheduleStartDate')?.value;
    const endDate = $('#newScheduleEndDate')?.value || null;
    if (endDate && endDate < startDate) {
      showToast('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.', 'error');
      return;
    }
    const startTime = String($('#newScheduleStart').value || '').trim().slice(0, 5);
    const endTime = String($('#newScheduleEnd').value || '').trim().slice(0, 5);
    if (!startTime || !endTime) {
      showToast('Vui lòng nhập đầy đủ giờ bật và giờ tắt.', 'error');
      return;
    }
    if (startTime === endTime) {
      showToast('Giờ bật và giờ tắt không được trùng nhau.', 'error');
      return;
    }
    if (endDate && startDate && endDate === startDate && endTime <= startTime) {
      showToast(`Lịch qua đêm (${startTime} → ${endTime}) sẽ tắt vào sáng hôm sau; hãy chọn Ngày kết thúc từ ngày hôm sau hoặc để trống.`, 'error');
      return;
    }
    const newSchedule = {
      tenLich: $('#newScheduleName').value.trim(),
      ngayBatDau: startDate,
      ngayKetThuc: endDate,
      dangApDung: $('#newScheduleActive')?.checked ?? true,
      maTu: targetType.value === 'cabinet' ? selectedTarget : null,
      maTuyen: targetType.value === 'route' ? selectedTarget : null,
      maDen: targetType.value === 'light' ? selectedTarget : null
    };
    const saveButton = form.querySelector('[type="submit"]');
    saveButton.disabled = true;
    try {
      let created;
      let replacedOld = false;
      try {
        created = await api.post('/LichVanHanh', newSchedule);
      } catch (postErr) {
        if (postErr.status === 409 && postErr.data?.requiresReplacement) {
          const subject = targetSelect?.selectedOptions?.[0]?.textContent || 'Thiết bị này';
          if (!confirm(formatConflictConfirm(postErr.data.conflicts, subject))) {
            showToast('Đã giữ nguyên lịch cũ (có thể bỏ tick "Kích hoạt lịch sau khi tạo" để lưu tạm dừng).', 'error');
            return;
          }
          created = await api.post('/LichVanHanh', { ...newSchedule, thayTheLichCu: true });
          replacedOld = true;
        } else {
          throw postErr;
        }
      }

      const scheduleId = value(created, 'MaLich', 'maLich');
      if (!scheduleId) throw new Error('Lịch đã gửi nhưng máy chủ không trả về mã lịch; chưa thể lưu các mốc bật/tắt.');
      const startTimeHms = `${startTime}:00`;
      const endTimeHms = `${endTime}:00`;
      let events;
      if (selectedDays.length === 7) {
        events = [
          { maLich: scheduleId, thuTrongTuan: null, gioThucHien: startTimeHms, hanhDong: 'BAT', mucSang: null },
          { maLich: scheduleId, thuTrongTuan: null, gioThucHien: endTimeHms, hanhDong: 'TAT', mucSang: null }
        ];
      } else {
        const isOvernight = endTime <= startTime;
        const eventMap = new Map();
        selectedDays.forEach((day) => {
          const offDay = isOvernight ? (day === 7 ? 1 : day + 1) : day;
          const onKey = `${day}|${startTimeHms}|BAT`;
          const offKey = `${offDay}|${endTimeHms}|TAT`;
          if (!eventMap.has(onKey)) {
            eventMap.set(onKey, { maLich: scheduleId, thuTrongTuan: day, gioThucHien: startTimeHms, hanhDong: 'BAT', mucSang: null });
          }
          if (!eventMap.has(offKey)) {
            eventMap.set(offKey, { maLich: scheduleId, thuTrongTuan: offDay, gioThucHien: endTimeHms, hanhDong: 'TAT', mucSang: null });
          }
        });
        events = [...eventMap.values()];
      }
      const results = await Promise.allSettled(events.map((detail) => api.post('/ChiTietLichVanHanh', detail)));
      const failed = results.filter((result) => result.status === 'rejected');
      if (failed.length) {
        showToast(`Đã tạo lịch #${scheduleId}, nhưng ${failed.length}/${events.length} mốc chưa lưu: ${failed[0].reason.message}`, 'error');
      } else {
        showToast(
          replacedOld
            ? `Đã tạo lịch #${scheduleId} (${events.length} mốc) và tạm dừng thay thế lịch cũ.`
            : `Đã tạo lịch #${scheduleId} và lưu ${events.length} mốc bật/tắt.`
        );
      }
      setModal(modalCreate, false);
      form.reset();
      await loadData();
    } catch (error) {
      showToast(`Không thể tạo lịch: ${error.message}`, 'error');
    } finally {
      saveButton.disabled = false;
    }
  });

  const search = $('#searchInput');
  [search, $('#filterArea'), $('#filterType'), $('#filterStatus')].forEach((element) => {
    element?.addEventListener(element === search ? 'input' : 'change', () => {
      currentPage = 1;
      renderSchedules();
    });
  });
  $('#pageSizeSelect')?.addEventListener('change', (event) => {
    pageSize = Number(event.target.value) || 10;
    currentPage = 1;
    renderSchedules();
  });
  $('#paginationContainer')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    const targetPage = Number(btn.dataset.page);
    if (Number.isFinite(targetPage) && targetPage >= 1 && targetPage !== currentPage) {
      currentPage = targetPage;
      renderSchedules();
    }
  });
  tbody?.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-id]');
    if (!row || event.target.closest('input[type="checkbox"]')) return;
    location.href = `schedule-detail.html?id=${encodeURIComponent(row.dataset.id)}`;
  });
  tbody?.addEventListener('change', (event) => {
    if (event.target.matches('.row-checkbox')) {
      syncSelectAllState();
      updateBatchBar();
    }
  });
  $('#selectAllCheckbox')?.addEventListener('change', (event) => {
    $$('#scheduleTableBody .row-checkbox').forEach((checkbox) => { checkbox.checked = event.target.checked; });
    syncSelectAllState();
    updateBatchBar();
  });
  $('#btnBatchDeselect')?.addEventListener('click', () => {
    $$('#scheduleTableBody .row-checkbox').forEach((checkbox) => { checkbox.checked = false; });
    syncSelectAllState();
    updateBatchBar();
  });
  $('#btnBatchActivate')?.addEventListener('click', async () => {
    await updateSelected(true);
  });
  $('#btnBatchPause')?.addEventListener('click', async () => {
    await updateSelected(false);
  });
  const updateSelected = async (active) => {
    const selectedIds = new Set($$('#scheduleTableBody .row-checkbox:checked').map((checkbox) => Number(checkbox.value)));
    const selected = schedules.filter((item) => selectedIds.has(Number(value(item, 'MaLich', 'maLich'))));
    if (!selected.length) return;
    let updatedCount = 0;
    let cancelledCount = 0;
    let firstError = '';
    for (const item of selected) {
      try {
        const res = await updateOne(item, active);
        if (res === 'cancelled') cancelledCount++;
        else updatedCount++;
      } catch (err) {
        if (!firstError) firstError = err.message;
      }
    }
    if (firstError) {
      showToast(`${updatedCount}/${selected.length} lịch đã cập nhật; lỗi: ${firstError}`, 'error');
    } else if (updatedCount === 0 && cancelledCount > 0) {
      showToast('Đã giữ nguyên các lịch đang áp dụng trước đó.', 'error');
    } else {
      showToast(`Đã ${active ? 'kích hoạt' : 'tạm dừng'} ${updatedCount} lịch.`);
    }
    await loadData();
  };
  $('#btnBatchDelete')?.addEventListener('click', async () => {
    const ids = $$('#scheduleTableBody .row-checkbox:checked').map((checkbox) => checkbox.value);
    if (!ids.length || !confirm(`Bạn có chắc muốn xóa ${ids.length} lịch đã chọn?`)) return;
    const results = await Promise.allSettled(ids.map((id) => api.delete(`/LichVanHanh/${encodeURIComponent(id)}`)));
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) showToast(`Xóa thành công ${ids.length - failed.length}/${ids.length}; lỗi: ${failed[0].reason.message}`, 'error');
    else showToast(`Đã xóa ${ids.length} lịch.`);
    await loadData();
  });

  async function loadData() {
    try {
      const data = await Promise.all([
        api.get('/LichVanHanh'),
        api.get('/ChiTietLichVanHanh'),
        api.get('/TuChieuSang'),
        api.get('/TuyenChieuSang'),
        api.get('/DiemDen'),
        api.get('/KhuVuc').catch(() => [])
      ]);
      if (!data.slice(0, 5).every(Array.isArray)) throw new Error('Backend trả về dữ liệu không đúng định dạng.');
      [schedules, scheduleDetails, cabinets, routes, lights] = data;
      areas = Array.isArray(data[5]) ? data[5] : [];
      populateAreaFilter();
      renderSchedules();
      fillTargets();
    } catch (error) {
      ['#metricTotal', '#metricActive', '#metricPaused', '#metricExpiring', '#tableTotalCount', '#tableShowingCount']
        .forEach((selector) => { if ($(selector)) $(selector).textContent = '—'; });
      if (tbody) tbody.innerHTML = `<tr><td class="py-6 px-4 text-center text-rose-600" colspan="9">Không tải được lịch vận hành: ${escapeHtml(error.message)}</td></tr>`;
      showToast(`Không tải được dữ liệu lịch: ${error.message}`, 'error');
    }
  }

  const sidebar = $('#sidebar');
  $('#btnToggleMobileSidebar')?.addEventListener('click', () => sidebar?.classList.add('open'));
  $('#btnCloseSidebar')?.addEventListener('click', () => sidebar?.classList.remove('open'));
  $('#sidebarBackdrop')?.addEventListener('click', () => sidebar?.classList.remove('open'));
  loadData();
});
