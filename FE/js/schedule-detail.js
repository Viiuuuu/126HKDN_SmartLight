document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const value = (item, pascal, camel) => item?.[pascal] ?? item?.[camel] ?? '';

  const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const toast = (message, type = 'success') => {
    const container = $('#toastContainer');
    if (!container) return;
    const item = document.createElement('div');
    item.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${type === 'success' ? 'bg-slate-900 text-white border-slate-800' : 'bg-rose-900 text-white border-rose-800'
      }`;
    item.textContent = message;
    container.append(item);
    setTimeout(() => item.remove(), 4000);
  };

  const modalEdit = $('#modalEditSchedule');
  let scheduleId = Number(new URLSearchParams(location.search).get('id'));
  let schedule = null;
  let events = [];
  let schedules = [];
  let targetName = '';

  const dateValue = (date) => (date ? String(date).slice(0, 10) : '');
  const formatDateVi = (date) => {
    const d = dateValue(date);
    return d ? new Date(`${d}T00:00:00`).toLocaleDateString('vi-VN') : 'Không giới hạn';
  };
  const targetId = (item) => value(item, 'MaTu', 'maTu') || value(item, 'MaTuyen', 'maTuyen') || value(item, 'MaDen', 'maDen');
  const targetLabel = (item) => value(item, 'MaTu', 'maTu') ? 'Tủ chiếu sáng'
    : value(item, 'MaTuyen', 'maTuyen') ? 'Tuyến chiếu sáng'
      : value(item, 'MaDen', 'maDen') ? 'Điểm đèn' : 'Chưa gán';

  const eventTime = (item) => String(value(item, 'GioThucHien', 'gioThucHien') || '').slice(0, 5);
  const eventAction = (item) => String(value(item, 'HanhDong', 'hanhDong') || '').toUpperCase();
  const eventBrightness = (item) => {
    const raw = item?.MucSang ?? item?.mucSang;
    return raw === null || raw === undefined || raw === '' ? null : Number(raw);
  };
  const rawDayOf = (item) => {
    const raw = item?.ThuTrongTuan ?? item?.thuTrongTuan;
    return raw === null || raw === undefined || raw === '' ? null : Number(raw);
  };

  const weekdayNameMap = {
    1: 'Thứ Hai',
    2: 'Thứ Ba',
    3: 'Thứ Tư',
    4: 'Thứ Năm',
    5: 'Thứ Sáu',
    6: 'Thứ Bảy',
    7: 'Chủ Nhật'
  };
  const dayDisplay = (day) => (day === null || day === undefined ? 'Hằng ngày' : (weekdayNameMap[Number(day)] || 'Không rõ'));

  const dayOptions = [
    '<option value="">Hằng ngày</option>',
    ...[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}">${d === 7 ? 'CN' : `T${d + 1}`}</option>`)
  ].join('');

  const actionText = (action, dim) => (
    action === 'DIM' ? `Dimming ${dim ?? 0}%`
      : action === 'BAT' ? 'Bật đèn'
        : action === 'TAT' ? 'Tắt đèn'
          : action || '—'
  );

  const stageStyleFor = (action) => {
    if (action === 'BAT') return 'bg-blue-50/70 border-blue-200 text-blue-900';
    if (action === 'DIM') return 'bg-amber-50/70 border-amber-200 text-amber-900';
    return 'bg-slate-100/80 border-slate-200 text-slate-700';
  };

  const cmdStatusText = (status) => {
    const st = Number(status);
    if (st === 0) return 'Chờ gửi';
    if (st === 1) return 'Đã gửi (chờ ACK)';
    if (st === 2) return 'Hoàn thành';
    if (st === 3) return 'Thất bại';
    if (st === 4) return 'Quá hạn';
    return `Trạng thái ${status}`;
  };

  const setModal = (modal, visible) => {
    if (!modal) return;
    modal.classList.toggle('hidden', !visible);
    modal.classList.toggle('flex', visible);
  };

  const getScheduleStatus = (item) => {
    if (!Boolean(value(item, 'DangApDung', 'dangApDung'))) {
      return { text: 'Tạm dừng', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    }
    const endDate = dateValue(value(item, 'NgayKetThuc', 'ngayKetThuc'));
    if (endDate) {
      const remainingDays = (new Date(`${endDate}T00:00:00`) - new Date(new Date().toDateString())) / 86400000;
      if (remainingDays < 0) return { text: 'Hết hiệu lực', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
      if (remainingDays <= 7) return { text: 'Sắp hết hạn', cls: 'bg-orange-50 text-orange-700 border-orange-200' };
    }
    return { text: 'Đang hoạt động', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const renderWeekdaysCard = (ordered) => {
    const badge = $('#weekdaySummaryBadge');
    const note = $('#weekdayNote');
    const dayChips = $$('#weekdayBadgesRow [data-day]');

    const hasDaily = ordered.some((ev) => rawDayOf(ev) === null);
    const activeDays = new Set(ordered.map(rawDayOf).filter((d) => d !== null));

    dayChips.forEach((chip) => {
      const d = Number(chip.dataset.day);
      const active = hasDaily || activeDays.has(d);
      chip.className = active
        ? 'h-9 rounded-lg flex items-center justify-center text-xs font-bold bg-[#1b3252] text-white shadow-sm'
        : 'h-9 rounded-lg flex items-center justify-center text-xs font-bold bg-slate-100 text-slate-400 border border-slate-200';
    });

    if (!ordered.length) {
      if (badge) badge.textContent = 'Chưa có mốc';
      if (note) note.textContent = 'Lịch chưa có mốc giờ nào được cấu hình.';
      return;
    }

    if (hasDaily || activeDays.size === 7) {
      if (badge) badge.textContent = 'Hằng ngày';
      if (note) note.textContent = 'Áp dụng cho tất cả các ngày trong tuần (Thứ 2 – Chủ Nhật).';
    } else {
      if (badge) badge.textContent = `${activeDays.size} ngày/tuần`;
      const labels = [...activeDays].sort((a, b) => a - b).map((d) => weekdayNameMap[d]).join(', ');
      if (note) note.textContent = `Chỉ chạy vào: ${labels}.`;
    }
  };

  const renderStages = () => {
    const grid = $('#timelineStagesGrid');
    const table = $('#scheduleStagesTableBody');
    if (!grid || !table) return;

    const ordered = [...events].sort((a, b) =>
      eventTime(a).localeCompare(eventTime(b)) ||
      (rawDayOf(a) ?? 0) - (rawDayOf(b) ?? 0)
    );

    if ($('#scheduleStageCount')) $('#scheduleStageCount').textContent = String(ordered.length);
    if ($('#scheduleStageSub')) {
      $('#scheduleStageSub').textContent = ordered.length ? `${ordered.length} mốc lệnh tự động` : 'Chưa cấu hình mốc';
    }

    grid.replaceChildren();
    table.replaceChildren();

    if (!ordered.length) {
      grid.innerHTML = '<p class="col-span-full text-sm text-slate-500">Lịch này chưa có mốc bật/tắt/dimming nào.</p>';
      table.innerHTML = '<tr><td class="py-4 px-4 text-slate-500" colspan="5">Chưa cấu hình mốc.</td></tr>';
      renderWeekdaysCard([]);
      return;
    }

    ordered.forEach((stage, index) => {
      const time = eventTime(stage) || '--:--';
      const action = eventAction(stage);
      const dim = eventBrightness(stage);
      const dayText = dayDisplay(rawDayOf(stage));
      const mainVal = action === 'DIM' ? `${dim ?? 0}%` : action === 'BAT' ? '100%' : '0%';
      const brightnessLabel = action === 'DIM' ? `${dim ?? 0}%` : action === 'BAT' ? '100% (Bật)' : '0% (Tắt)';

      const card = document.createElement('div');
      card.className = `rounded-xl p-3.5 text-center flex flex-col justify-between border ${stageStyleFor(action)}`;
      card.innerHTML = `
        <span class="text-xs font-mono font-bold">${escapeHtml(time)}</span>
        <strong class="my-1.5 text-xl font-black">${escapeHtml(mainVal)}</strong>
        <span class="text-[11px] font-semibold opacity-90">${escapeHtml(actionText(action, dim))}</span>
        <span class="text-[10px] opacity-75 mt-1">${escapeHtml(dayText)}</span>
      `;
      grid.append(card);

      const row = document.createElement('tr');
      row.className = 'hover:bg-slate-50/70';
      row.innerHTML = `
        <td class="py-3 px-4 font-bold text-brand-600">Mốc ${index + 1}</td>
        <td class="py-3 px-4 text-slate-700">${escapeHtml(dayText)}</td>
        <td class="py-3 px-4 font-mono font-bold text-slate-900">${escapeHtml(time)}</td>
        <td class="py-3 px-4 font-semibold">${escapeHtml(actionText(action, dim))}</td>
        <td class="py-3 px-4 font-mono">${escapeHtml(brightnessLabel)}</td>
      `;
      table.append(row);
    });

    renderWeekdaysCard(ordered);
  };

  const renderEditStages = () => {
    const container = $('#editScheduleStages');
    if (!container) return;
    container.innerHTML = '';
    if (!events.length) {
      addEditorRow('', '18:00', 'BAT', 100, '');
      return;
    }
    events.forEach((stage) => {
      const rawDay = rawDayOf(stage);
      addEditorRow(
        rawDay === null ? '' : String(rawDay),
        eventTime(stage) || '18:00',
        eventAction(stage) || 'BAT',
        eventBrightness(stage) ?? 100,
        value(stage, 'MaChiTiet', 'maChiTiet') || ''
      );
    });
  };

  const renderHeader = () => {
    const id = value(schedule, 'MaLich', 'maLich');
    const title = value(schedule, 'TenLich', 'tenLich');
    const heading = `Lịch #${id}: ${title}`;
    const code = targetId(schedule);
    const typeText = targetLabel(schedule);
    const status = Boolean(value(schedule, 'DangApDung', 'dangApDung'));
    const statusInfo = getScheduleStatus(schedule);

    document.title = `${heading} - SmartLight`;
    if ($('#scheduleBreadcrumb')) $('#scheduleBreadcrumb').textContent = heading;
    if ($('#scheduleHeading')) $('#scheduleHeading').textContent = heading;
    if ($('#editScheduleHeading')) $('#editScheduleHeading').textContent = `Chỉnh sửa ${heading}`;

    const badge = $('#scheduleActiveBadge');
    if (badge) {
      badge.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusInfo.cls}`;
      const labelSpan = badge.querySelector('span:last-child');
      if (labelSpan) labelSpan.textContent = statusInfo.text;
    }

    const pauseBtn = $('#btnPauseSchedule');
    const pauseText = $('#pauseBtnText');
    if (pauseText) pauseText.textContent = status ? 'Tạm dừng' : 'Kích hoạt';
    if (pauseBtn) {
      pauseBtn.className = status
        ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 transition'
        : 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition';
    }

    const sortedTimes = events.map(eventTime).filter(Boolean).sort();
    const timeRange = sortedTimes.length
      ? (sortedTimes.length > 1 ? `${sortedTimes[0]} – ${sortedTimes[sortedTimes.length - 1]}` : sortedTimes[0])
      : 'Chưa có mốc';
    if ($('#scheduleTimeRange')) $('#scheduleTimeRange').textContent = timeRange;

    if ($('#scheduleDimmingRange')) {
      const sortedEvents = [...events].sort((a, b) => eventTime(a).localeCompare(eventTime(b)));
      const levels = [...new Set(sortedEvents.map((item) => {
        const act = eventAction(item);
        return act === 'DIM' ? `${eventBrightness(item) ?? 0}%` : act === 'BAT' ? '100%' : '0%';
      }))];
      $('#scheduleDimmingRange').textContent = levels.length ? levels.join(' → ') : 'Chưa có mốc';
    }

    if ($('#scheduleTarget')) $('#scheduleTarget').textContent = code ? `${targetName} (${code})` : targetName;
    if ($('#scheduleTargetType')) $('#scheduleTargetType').textContent = typeText;

    const start = value(schedule, 'NgayBatDau', 'ngayBatDau');
    const end = value(schedule, 'NgayKetThuc', 'ngayKetThuc');
    const createdAt = value(schedule, 'NgayTao', 'ngayTao');
    const updatedAt = value(schedule, 'NgayCapNhat', 'ngayCapNhat');

    if ($('#scheduleValidityText')) {
      $('#scheduleValidityText').textContent = `${formatDateVi(start)} – ${end ? formatDateVi(end) : 'Vô thời hạn'}`;
    }
    if ($('#scheduleCreatedMeta')) {
      $('#scheduleCreatedMeta').textContent = updatedAt
        ? `Cập nhật: ${new Date(updatedAt).toLocaleDateString('vi-VN')}`
        : (createdAt ? `Tạo ngày: ${new Date(createdAt).toLocaleDateString('vi-VN')}` : '—');
    }

    if ($('#infoScheduleId')) $('#infoScheduleId').textContent = `#${id}`;
    if ($('#infoScheduleTargetDetail')) $('#infoScheduleTargetDetail').textContent = `${typeText}${code ? `: ${targetName} (${code})` : ''}`;
    if ($('#infoStartDate')) $('#infoStartDate').textContent = formatDateVi(start);
    if ($('#infoEndDate')) $('#infoEndDate').textContent = end ? formatDateVi(end) : 'Không giới hạn';
    if ($('#infoCreator')) $('#infoCreator').textContent = value(schedule, 'MaNguoiTao', 'maNguoiTao') || '—';

    const quickLinkWrap = $('#targetQuickLinkWrap');
    const quickLink = $('#targetQuickLink');
    if (quickLinkWrap && quickLink) {
      let href = '';
      if (value(schedule, 'MaTu', 'maTu')) href = `cabinets-detail.html?id=${encodeURIComponent(code)}`;
      else if (value(schedule, 'MaTuyen', 'maTuyen')) href = `route-detail.html?id=${encodeURIComponent(code)}`;
      else if (value(schedule, 'MaDen', 'maDen')) href = `light-detail.html?id=${encodeURIComponent(code)}`;
      if (href) {
        quickLink.href = href;
        quickLinkWrap.style.display = 'block';
      } else {
        quickLinkWrap.style.display = 'none';
      }
    }

    if ($('#editScheduleName')) $('#editScheduleName').value = title || '';
    if ($('#editScheduleStartDate')) $('#editScheduleStartDate').value = dateValue(start);
    if ($('#editScheduleEndDate')) $('#editScheduleEndDate').value = dateValue(end);
    if ($('#editScheduleActive')) $('#editScheduleActive').checked = status;

    renderStages();
  };

  const fullPayload = (item, active = value(item, 'DangApDung', 'dangApDung'), replaceOld = false) => ({
    tenLich: value(item, 'TenLich', 'tenLich'),
    ngayBatDau: dateValue(value(item, 'NgayBatDau', 'ngayBatDau')),
    ngayKetThuc: dateValue(value(item, 'NgayKetThuc', 'ngayKetThuc')) || null,
    dangApDung: Boolean(active),
    maTu: value(item, 'MaTu', 'maTu') || null,
    maTuyen: value(item, 'MaTuyen', 'maTuyen') || null,
    maDen: value(item, 'MaDen', 'maDen') || null,
    maNguoiTao: value(item, 'MaNguoiTao', 'maNguoiTao') || null,
    thayTheLichCu: Boolean(replaceOld)
  });

  const formatConflictConfirm = (conflicts = []) => {
    const lines = (Array.isArray(conflicts) ? conflicts : []).map((c) => {
      const start = formatDateVi(c.ngayBatDau);
      const end = c.ngayKetThuc ? formatDateVi(c.ngayKetThuc) : 'Vô thời hạn';
      return `- #${c.maLich}: ${c.tenLich} (${start} – ${end})`;
    }).join('\n');
    return `Thiết bị này đã có lịch đang áp dụng trùng thời gian:\n${lines || '- Lịch khác đang hoạt động'}\n\nKhông thể áp dụng cùng lúc 2 lịch. Bạn có muốn TẠM DỪNG lịch cũ và ÁP DỤNG lịch này thay thế không?`;
  };

  const putScheduleWithReplacePrompt = async (payload) => {
    try {
      await api.put(`/LichVanHanh/${scheduleId}`, payload);
      return { saved: true, replaced: false };
    } catch (error) {
      if (payload.dangApDung && error.status === 409 && error.data?.requiresReplacement) {
        if (!confirm(formatConflictConfirm(error.data.conflicts))) {
          return { saved: false, cancelled: true };
        }
        await api.put(`/LichVanHanh/${scheduleId}`, { ...payload, thayTheLichCu: true });
        return { saved: true, replaced: true };
      }
      throw error;
    }
  };

  const loadLogs = async () => {
    const container = $('#executionLogs');
    if (!container) return;
    try {
      const result = await api.get('/LenhDieuKhien', { limit: 100 });
      if (!Array.isArray(result)) throw new Error('Dữ liệu lệnh không hợp lệ.');
      const matching = result.filter((item) => Number(value(item, 'MaLich', 'maLich')) === scheduleId);
      container.replaceChildren();
      if (!matching.length) {
        container.innerHTML = '<div class="text-slate-500 font-sans">Chưa có lệnh nào được phát sinh tự động từ lịch này.</div>';
        return;
      }
      matching.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'flex items-center justify-between gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-100 flex-wrap';
        const left = document.createElement('div');
        left.className = 'flex items-center gap-3';
        const time = document.createElement('span');
        time.className = 'text-brand-600 font-bold';
        time.textContent = value(item, 'ThoiGianTao', 'thoiGianTao')
          ? new Date(value(item, 'ThoiGianTao', 'thoiGianTao')).toLocaleString('vi-VN') : '—';
        const text = document.createElement('span');
        text.className = 'text-slate-700';
        const act = eventAction(item);
        const dim = eventBrightness(item);
        text.textContent = `${actionText(act, dim)} • ${cmdStatusText(value(item, 'TrangThaiLenh', 'trangThaiLenh'))}`;
        left.append(time, text);

        const right = document.createElement('span');
        right.className = 'text-slate-400 text-[11px] font-sans';
        right.textContent = value(item, 'NoiDungPhanHoi', 'noiDungPhanHoi') || '';
        row.append(left, right);
        container.append(row);
      });
    } catch (error) {
      container.textContent = `Không tải được nhật ký: ${error.message}`;
    }
  };

  const loadSchedule = async () => {
    const list = await api.get('/LichVanHanh');
    if (!Array.isArray(list)) throw new Error('Dữ liệu danh sách lịch từ máy chủ không hợp lệ.');
    schedules = list;

    if (!Number.isInteger(scheduleId) || scheduleId < 1) {
      if (!schedules.length) {
        throw new Error('Hệ thống chưa có lịch vận hành nào.');
      }
      scheduleId = Number(value(schedules[0], 'MaLich', 'maLich'));
    }

    const [item, detailRows] = await Promise.all([
      api.get(`/LichVanHanh/${scheduleId}`),
      api.get('/ChiTietLichVanHanh', { maLich: scheduleId })
    ]);
    if (!item || !Array.isArray(detailRows)) throw new Error('Dữ liệu lịch từ máy chủ không hợp lệ.');

    schedule = item;
    events = detailRows;

    const key = value(schedule, 'MaTu', 'maTu') ? 'TuChieuSang'
      : value(schedule, 'MaTuyen', 'maTuyen') ? 'TuyenChieuSang' : 'DiemDen';
    const id = targetId(schedule);
    const target = id ? await api.get(`/${key}/${encodeURIComponent(id)}`).catch(() => null) : null;
    targetName = target
      ? (value(target, 'TenTu', 'tenTu') || value(target, 'TenTuyen', 'tenTuyen') || value(target, 'TenDen', 'tenDen') || id)
      : (id || 'Chưa gán thiết bị');

    renderHeader();

    const quick = $('#quickScheduleSelect');
    if (quick) {
      quick.replaceChildren();
      schedules.forEach((entry) => {
        const entryId = value(entry, 'MaLich', 'maLich');
        quick.add(new Option(`#${entryId}: ${value(entry, 'TenLich', 'tenLich')}`, entryId));
      });
      quick.value = String(scheduleId);
    }

    await loadLogs();
  };

  const addEditorRow = (day = '', time = '18:00', action = 'BAT', brightness = 100, id = '') => {
    const container = $('#editScheduleStages');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'grid grid-cols-1 sm:grid-cols-5 gap-2 items-center';
    row.dataset.eventId = id;
    row.innerHTML = `
      <select class="edit-stage-day text-xs border-slate-200 rounded-lg px-2 py-2">${dayOptions}</select>
      <input type="time" required value="${escapeHtml(time)}" class="edit-stage-time text-xs border-slate-200 rounded-lg px-2 py-2">
      <select class="edit-stage-action text-xs border-slate-200 rounded-lg px-2 py-2">
        <option value="BAT">Bật (100%)</option>
        <option value="DIM">Dimming</option>
        <option value="TAT">Tắt (0%)</option>
      </select>
      <input type="number" min="0" max="100" value="${escapeHtml(brightness)}" placeholder="%" class="edit-stage-brightness text-xs border-slate-200 rounded-lg px-2 py-2">
      <button type="button" class="remove-stage text-xs font-semibold text-rose-600 hover:underline text-left sm:text-center">Xóa mốc</button>
    `;
    row.querySelector('.edit-stage-day').value = day === null || day === undefined ? '' : String(day);
    row.querySelector('.edit-stage-action').value = action;
    row.querySelector('.edit-stage-brightness').disabled = action !== 'DIM';
    row.querySelector('.edit-stage-action').addEventListener('change', (event) => {
      row.querySelector('.edit-stage-brightness').disabled = event.target.value !== 'DIM';
    });
    row.querySelector('.remove-stage').addEventListener('click', () => row.remove());
    container.append(row);
  };

  $('#quickScheduleSelect')?.addEventListener('change', (event) => {
    if (event.target.value) location.href = `schedule-detail.html?id=${encodeURIComponent(event.target.value)}`;
  });

  $('#btnEditSchedule')?.addEventListener('click', () => {
    renderEditStages();
    setModal(modalEdit, true);
  });

  $('#btnAddDimmingStage')?.addEventListener('click', () => {
    renderEditStages();
    setModal(modalEdit, true);
  });

  $('#btnAddScheduleStage')?.addEventListener('click', () => addEditorRow('', '22:00', 'DIM', 70, ''));
  [$('#btnCloseEditModal'), $('#btnCancelEditModal')].forEach((button) => {
    button?.addEventListener('click', () => setModal(modalEdit, false));
  });

  $('#formEditSchedule')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!schedule) return;

    const startDate = $('#editScheduleStartDate').value;
    const endDate = $('#editScheduleEndDate').value || null;
    if (endDate && endDate < startDate) {
      toast('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.', 'error');
      return;
    }

    const rows = $$('#editScheduleStages > div');
    if (!rows.length) {
      toast('Lịch phải có ít nhất một mốc vận hành.', 'error');
      return;
    }

    let newEvents;
    try {
      newEvents = rows.map((row) => {
        const action = row.querySelector('.edit-stage-action').value;
        const brightness = row.querySelector('.edit-stage-brightness').value;
        const dayVal = row.querySelector('.edit-stage-day').value;
        if (action === 'DIM' && (brightness === '' || Number(brightness) < 0 || Number(brightness) > 100)) {
          throw new Error('Mức dimming phải từ 0 đến 100%.');
        }
        const timeRaw = String(row.querySelector('.edit-stage-time').value || '').trim().slice(0, 5);
        if (!timeRaw) {
          throw new Error('Vui lòng nhập đầy đủ giờ thực hiện cho tất cả các mốc.');
        }
        return {
          id: row.dataset.eventId ? Number(row.dataset.eventId) : null,
          maLich: scheduleId,
          thuTrongTuan: dayVal === '' ? null : Number(dayVal),
          gioThucHien: `${timeRaw}:00`,
          hanhDong: action,
          mucSang: action === 'DIM' ? Number(brightness) : null
        };
      });
    } catch (validationErr) {
      toast(validationErr.message, 'error');
      return;
    }

    const submit = event.currentTarget.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const saveOutcome = await putScheduleWithReplacePrompt({
        ...fullPayload(schedule, $('#editScheduleActive').checked),
        tenLich: $('#editScheduleName').value.trim(),
        ngayBatDau: startDate,
        ngayKetThuc: endDate
      });
      if (!saveOutcome.saved) {
        toast('Đã giữ nguyên lịch cũ (có thể bỏ tick kích hoạt nếu chỉ muốn sửa thông tin).', 'error');
        return;
      }

      const existing = new Map(events.map((item) => [Number(value(item, 'MaChiTiet', 'maChiTiet')), item]));
      const retained = new Set(newEvents.filter((item) => item.id).map((item) => item.id));
      const operations = [
        ...newEvents.map((item) => (
          item.id
            ? api.put(`/ChiTietLichVanHanh/${item.id}`, {
              maChiTiet: item.id,
              maLich: item.maLich,
              thuTrongTuan: item.thuTrongTuan,
              gioThucHien: item.gioThucHien,
              hanhDong: item.hanhDong,
              mucSang: item.mucSang
            })
            : api.post('/ChiTietLichVanHanh', {
              maLich: item.maLich,
              thuTrongTuan: item.thuTrongTuan,
              gioThucHien: item.gioThucHien,
              hanhDong: item.hanhDong,
              mucSang: item.mucSang
            })
        )),
        ...[...existing.keys()].filter((id) => !retained.has(id)).map((id) => api.delete(`/ChiTietLichVanHanh/${id}`))
      ];

      const results = await Promise.allSettled(operations);
      const failed = results.filter((result) => result.status === 'rejected');
      if (failed.length) {
        toast(`Đã cập nhật lịch, nhưng ${failed.length} thao tác mốc lỗi: ${failed[0].reason.message}`, 'error');
      } else {
        toast(saveOutcome.replaced ? 'Đã lưu thay đổi và tạm dừng thay thế lịch cũ.' : 'Đã lưu thay đổi lịch và các mốc vận hành.');
      }
      setModal(modalEdit, false);
      await loadSchedule();
    } catch (error) {
      toast(`Không thể lưu thay đổi: ${error.message}`, 'error');
    } finally {
      submit.disabled = false;
    }
  });

  $('#btnPauseSchedule')?.addEventListener('click', async () => {
    if (!schedule) return;
    try {
      const nextActive = !Boolean(value(schedule, 'DangApDung', 'dangApDung'));
      const saveOutcome = await putScheduleWithReplacePrompt(fullPayload(schedule, nextActive));
      if (!saveOutcome.saved) {
        toast('Đã giữ nguyên lịch cũ.', 'error');
        return;
      }
      toast(saveOutcome.replaced ? 'Đã kích hoạt lịch này và tạm dừng thay thế lịch cũ.' : 'Đã cập nhật trạng thái áp dụng lịch.');
      await loadSchedule();
    } catch (error) {
      toast(`Không thể đổi trạng thái lịch: ${error.message}`, 'error');
    }
  });

  $('#btnDuplicateSchedule')?.addEventListener('click', async () => {
    if (!schedule) return;
    try {
      const copy = await api.post('/LichVanHanh', {
        ...fullPayload(schedule, false),
        tenLich: `${value(schedule, 'TenLich', 'tenLich')} (bản sao)`
      });
      const newId = value(copy, 'MaLich', 'maLich');
      if (!newId) throw new Error('Máy chủ chưa trả về mã lịch mới.');

      const results = await Promise.allSettled(events.map((item) => api.post('/ChiTietLichVanHanh', {
        maLich: newId,
        thuTrongTuan: rawDayOf(item),
        gioThucHien: value(item, 'GioThucHien', 'gioThucHien'),
        hanhDong: eventAction(item),
        mucSang: eventBrightness(item)
      })));

      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw new Error(`Đã tạo lịch #${newId}, nhưng không sao chép đủ mốc: ${failed.reason.message}`);
      toast(`Đã tạo bản sao lịch #${newId}.`);
      location.href = `schedule-detail.html?id=${encodeURIComponent(newId)}`;
    } catch (error) {
      toast(`Không thể nhân bản lịch: ${error.message}`, 'error');
    }
  });

  $('#btnRefreshLogs')?.addEventListener('click', loadLogs);

  const closeSidebar = () => $('#sidebar')?.classList.remove('open');
  $('#btnToggleMobileSidebar')?.addEventListener('click', () => $('#sidebar')?.classList.add('open'));
  $('#btnCloseSidebar')?.addEventListener('click', closeSidebar);
  $('#sidebarBackdrop')?.addEventListener('click', closeSidebar);

  const dayNamesClock = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const updateClock = () => {
    const now = new Date();
    const clock = $('#liveClockDisplay');
    if (clock) {
      clock.textContent = `${dayNamesClock[now.getDay()]}, ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN')}`;
    }
  };
  updateClock();
  setInterval(updateClock, 1000);

  loadSchedule().catch((error) => {
    document.title = 'Không tải được lịch vận hành - SmartLight';
    if ($('#scheduleHeading')) $('#scheduleHeading').textContent = `Không tải được lịch: ${error.message}`;
    if ($('#timelineStagesGrid')) $('#timelineStagesGrid').innerHTML = `<p class="col-span-full text-sm text-rose-600">${escapeHtml(error.message)}</p>`;
    if ($('#scheduleStagesTableBody')) $('#scheduleStagesTableBody').innerHTML = `<tr><td class="py-4 px-4 text-rose-600" colspan="5">${escapeHtml(error.message)}</td></tr>`;
    if ($('#executionLogs')) $('#executionLogs').textContent = 'Nhật ký không khả dụng khi chưa tải được lịch.';
    toast(`Không tải được lịch vận hành: ${error.message}`, 'error');
  });
});
