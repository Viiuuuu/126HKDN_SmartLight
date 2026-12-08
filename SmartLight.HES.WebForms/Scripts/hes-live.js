(function () {
    'use strict';

    var scriptEl = document.currentScript || document.querySelector('script[src*="hes-live.js"]');
    var apiBase = scriptEl ? scriptEl.src.replace(/Scripts\/hes-live\.js.*$/i, 'HesApi.ashx') : '/HesApi.ashx';

    function esc(val) {
        if (val === null || val === undefined) return '';
        return String(val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function num(val, digits) {
        if (val === null || val === undefined || isNaN(Number(val))) return '--';
        return Number(val).toFixed(digits === undefined ? 1 : digits);
    }

    // Bảng tra V -> % giống SmartLight.HesService/Protocol/BatteryLevel.cs (ắc quy chì-axit 12V).
    // Chỉ dùng cho khung giải mã gói TELEMETRY (gói tin chỉ mang V); các màn khác đọc % đã lưu trong DB.
    var BATTERY_CURVE = [[12.70, 100], [12.50, 90], [12.20, 60], [12.00, 40], [11.80, 25], [11.50, 15], [11.10, 5], [10.50, 0]];
    function batteryPercentFromVolts(volts) {
        var v = Number(volts);
        if (isNaN(v)) return null;
        if (v >= BATTERY_CURVE[0][0]) return 100;
        if (v <= BATTERY_CURVE[BATTERY_CURVE.length - 1][0]) return 0;
        for (var i = 0; i < BATTERY_CURVE.length - 1; i++) {
            var hi = BATTERY_CURVE[i], lo = BATTERY_CURVE[i + 1];
            if (v <= hi[0] && v >= lo[0]) {
                return Math.round(lo[1] + (v - lo[0]) / (hi[0] - lo[0]) * (hi[1] - lo[1]));
            }
        }
        return 0;
    }

    // Ắc quy dự phòng: % từ TuChieuSang.dungLuongAcQuy (HES tự tính), V từ DuLieuGiamSatTu.dienApAcQuy.
    // Tủ Offline -> làm mờ vì chỉ là giá trị đo cuối cùng.
    function batteryHtml(pctRaw, voltsRaw, isOnline, lastSeen) {
        var hasPct = pctRaw !== null && pctRaw !== undefined && pctRaw !== '' && !isNaN(Number(pctRaw));
        var hasV = voltsRaw !== null && voltsRaw !== undefined && voltsRaw !== '' && !isNaN(Number(voltsRaw));
        if (!hasPct && !hasV) return '<span style="color:#94A3B8;">—</span>';
        var pct = hasPct ? Math.max(0, Math.min(100, Math.round(Number(pctRaw)))) : null;
        var color = pct === null ? '#94A3B8' : (pct >= 50 ? '#16A34A' : (pct >= 20 ? '#D97706' : '#DC2626'));
        var stale = !isOnline;
        var title = 'Ắc quy dự phòng: ' + (pct === null ? '--' : pct + '%') + (hasV ? ' (' + num(voltsRaw, 2) + ' V)' : '') +
            (stale ? ' – Tủ Offline, giá trị đo cuối' + (lastSeen ? ' lúc ' + fmtDateTime(lastSeen) : '') : '');
        return '<span title="' + esc(title) + '" style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-weight:700;color:' + color + ';' +
            (stale ? 'opacity:.5;filter:grayscale(.6);' : '') + '">' +
            '<span style="position:relative;display:inline-block;width:26px;height:11px;border:1.5px solid currentColor;border-radius:3px;padding:1px;box-sizing:border-box;">' +
            '<span style="display:block;height:100%;width:' + (pct === null ? 0 : pct) + '%;background:currentColor;border-radius:1px;"></span></span>' +
            '<span>' + (pct === null ? '--' : pct + '%') + '</span>' +
            (hasV ? '<span style="color:#64748B;font-weight:500;">' + num(voltsRaw, 2) + 'V</span>' : '') +
            '</span>';
    }

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function parseDt(v) {
        if (!v) return null;
        var d = new Date(v);
        return isNaN(d.getTime()) ? null : d;
    }

    function fmtTime(v) {
        var d = parseDt(v);
        if (!d) return '--';
        return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }

    function fmtDateTime(v) {
        var d = parseDt(v);
        if (!d) return '--';
        return fmtTime(d) + ' ' + pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
    }

    function buildUrl(action, params) {
        var q = ['action=' + encodeURIComponent(action)];
        if (params) {
            Object.keys(params).forEach(function (k) {
                if (params[k] !== null && params[k] !== undefined && params[k] !== '') {
                    q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
                }
            });
        }
        q.push('_t=' + Date.now());
        return apiBase + '?' + q.join('&');
    }

    function apiGet(action, params) {
        return fetch(buildUrl(action, params), { cache: 'no-store' })
            .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            });
    }

    function apiPost(action, body) {
        return fetch(buildUrl(action), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(body || {})
        }).then(function (r) {
            return r.json().then(function (data) {
                if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
                return data;
            });
        });
    }

    function renderSystemChrome(sys) {
        if (!sys) return;

        var sideTelemetry = document.querySelector('.hes-telemetry-box');
        if (sideTelemetry) {
            var rowSpan = sideTelemetry.querySelector('.hes-telemetry-row span:last-child');
            if (rowSpan) {
                rowSpan.textContent = sys.hesRunning ? 'Core Telemetry: Active' : 'Core Telemetry: Stopped';
            }
            var meta = sideTelemetry.querySelector('.hes-telemetry-meta');
            if (meta) {
                meta.innerHTML = '<span>RTU MQTT: ' + (sys.activeSessionCount || 0) + ' online</span> &nbsp;&bull;&nbsp; <span>Port ' + (sys.tcpPort || 1883) + '</span>';
            }
        }
    }

    function sendScadaCommand(targetType, targetCode, action, mucSang) {
        return apiPost('sendCommand', {
            targetType: targetType,
            targetCode: targetCode,
            hanhDong: action,
            mucSang: mucSang
        });
    }

    function statusBadgeHtml(trangThai) {
        if (trangThai === 2) {
            return '<span class="badge-status-success"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg> Thành công</span>';
        }
        if (trangThai === 1) {
            return '<span class="badge-status-sent">Đã gửi</span>';
        }
        if (trangThai === 0) {
            return '<span class="badge-status-waiting">Chờ gửi</span>';
        }
        if (trangThai === 4) {
            return '<span class="badge-status-timeout">Quá hạn</span>';
        }
        return '<span class="badge-status-fail">Thất bại</span>';
    }

    function actionBadgeHtml(act) {
        var a = (act || '').toUpperCase();
        if (a === 'BAT') return '<span class="badge-act-bat">BAT</span>';
        if (a === 'TAT') return '<span class="badge-act-tat">TAT</span>';
        return '<span class="badge-act-dim">DIM</span>';
    }

    function renderScadaPagination(opts) {
        var pagContainer = document.getElementById(opts.pagContainerId);
        var fInfo = document.getElementById(opts.footerInfoId);
        var curPage = opts.curPage;
        var totalP = opts.totalPages;
        var totalR = opts.totalRecords;
        var pSize = opts.pageSize;

        var startIdx = totalR > 0 ? ((curPage - 1) * pSize + 1) : 0;
        var endIdx = Math.min(totalR, curPage * pSize);

        if (fInfo) {
            var badge = opts.isFollowingLatest
                ? ' <span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:2px 8px;border-radius:10px;background:#DCFCE7;color:#15803D;font-weight:600;font-size:10.5px;"><span style="width:5px;height:5px;border-radius:50%;background:#15803D;"></span>Trang mới nhất</span>'
                : ' <span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:2px 8px;border-radius:10px;background:#FEF3C7;color:#B45309;font-weight:600;font-size:10.5px;">Xem lịch sử cũ</span>';
            fInfo.innerHTML = 'Trang ' + curPage + ' / ' + totalP + ' (' + opts.unitLabel + ' ' + startIdx + ' - ' + endIdx + ' / ' + totalR + ' ' + opts.sourceLabel + ')' + badge;
        }

        if (!pagContainer) return;

        var btnFirstDisabled = curPage <= 1 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : '';
        var btnPrevDisabled = curPage <= 1 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : '';
        var btnNextDisabled = curPage >= totalP ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : '';
        var btnLastDisabled = curPage >= totalP ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : '';

        var firstTitle = opts.latestIsFirstPage ? 'Trang 1 (Mới nhất)' : 'Trang 1 (Cũ nhất)';
        var lastTitle = opts.latestIsFirstPage ? ('Trang cuối (' + totalP + ' - Cũ nhất)') : ('Trang cuối (' + totalP + ' - Mới nhất)');

        var html = '<button type="button" class="hes-page-nav" data-page="1" ' + btnFirstDisabled + ' title="' + firstTitle + '">|&lt;</button>' +
            '<button type="button" class="hes-page-nav" data-page="' + (curPage - 1) + '" ' + btnPrevDisabled + ' title="Trang trước">&lt;</button>';

        var pages = [];
        if (totalP <= 7) {
            for (var i = 1; i <= totalP; i++) pages.push(i);
        } else if (curPage <= 4) {
            pages = [1, 2, 3, 4, 5, '...', totalP];
        } else if (curPage >= totalP - 3) {
            pages = [1, '...', totalP - 4, totalP - 3, totalP - 2, totalP - 1, totalP];
        } else {
            pages = [1, '...', curPage - 1, curPage, curPage + 1, '...', totalP];
        }

        pages.forEach(function (p) {
            if (p === '...') {
                html += '<span class="hes-page-dots" style="padding:0 5px;color:#94A3B8;user-select:none;">...</span>';
            } else {
                var activeClass = p === curPage ? ' active' : '';
                html += '<button type="button" class="hes-page-num' + activeClass + '" data-page="' + p + '">' + p + '</button>';
            }
        });

        html += '<button type="button" class="hes-page-nav" data-page="' + (curPage + 1) + '" ' + btnNextDisabled + ' title="Trang sau">&gt;</button>' +
            '<button type="button" class="hes-page-nav" data-page="' + totalP + '" ' + btnLastDisabled + ' title="' + lastTitle + '">&gt;|</button>';

        pagContainer.innerHTML = html;
    }

    // =========================================================================
    // 1. TỔNG QUAN HỆ THỐNG (UcTongQuan.aspx)
    // =========================================================================
    function initOverviewPage() {
        var searchInput = document.getElementById('hesCabinetSearch');
        var filterBtn = document.getElementById('hesBtnFilter');
        var alertPage = 1;
        var alertPageSize = 6;
        var alertTotalPages = 1;
        var loading = false;

        function refresh() {
            if (loading) return;
            loading = true;
            var kw = searchInput ? searchInput.value.trim() : '';
            apiGet('overview', { keyword: kw, alertPage: alertPage, alertPageSize: alertPageSize }).then(function (data) {
                renderSystemChrome(data.systemStatus);
                var kpi = data.kpi || {};
                var total = kpi.totalCabinets || 0;
                var online = kpi.onlineCabinets || 0;
                var offline = kpi.offlineCabinets || 0;
                var totalRoutes = kpi.totalRoutes !== undefined ? kpi.totalRoutes : 0;
                var activeRoutes = kpi.activeRoutes !== undefined ? kpi.activeRoutes : 0;
                var totalLamps = kpi.totalLamps !== undefined ? kpi.totalLamps : 0;
                var activeLamps = kpi.activeLamps !== undefined ? kpi.activeLamps : 0;
                var onlinePct = total > 0 ? Math.round((online * 100) / total) : 0;
                var offlinePct = total > 0 ? (100 - onlinePct) : 0;
                var powerKw = kpi.totalPowerKw || 0;

                // Cập nhật thanh thống kê 1 hàng
                var elTotalTu = document.getElementById('hesStatTotalTu');
                var elPowerKw = document.getElementById('hesStatPowerKw');
                var elOnlineTu = document.getElementById('hesStatOnlineTu');
                var elOnlineSub = document.getElementById('hesStatOnlineSub');
                var elOfflineBadge = document.getElementById('hesStatOfflineBadge');
                var elTotalTuyen = document.getElementById('hesStatTotalTuyen');
                var elActiveTuyen = document.getElementById('hesStatActiveTuyen');
                var elTotalDen = document.getElementById('hesStatTotalDen');
                var elActiveDen = document.getElementById('hesStatActiveDen');

                if (elTotalTu) elTotalTu.textContent = String(total);
                if (elPowerKw) elPowerKw.innerHTML = '(Tải: <strong>' + num(powerKw, 2) + ' kW</strong>)';
                if (elOnlineTu) elOnlineTu.textContent = String(online);
                if (elOnlineSub) elOnlineSub.textContent = '/ ' + total + ' tủ';
                if (elOfflineBadge) {
                    if (offline > 0) {
                        elOfflineBadge.style.display = 'inline-flex';
                        elOfflineBadge.textContent = offline + ' Tủ Offline';
                    } else {
                        elOfflineBadge.style.display = 'none';
                    }
                }
                if (elTotalTuyen) elTotalTuyen.textContent = String(totalRoutes);
                if (elActiveTuyen) elActiveTuyen.textContent = '(' + activeRoutes + ' hoạt động)';
                if (elTotalDen) elTotalDen.textContent = String(totalLamps);
                if (elActiveDen) elActiveDen.textContent = '(' + activeLamps + ' hoạt động)';

                // Fallback nếu còn dùng .hes-stats-grid cũ
                var statCards = document.querySelectorAll('.hes-stats-grid .hes-stat-card');
                if (statCards.length >= 4) {
                    var setStat = function (card, val, sub, foot) {
                        var n = card.querySelector('.hes-stat-number');
                        var s = card.querySelector('.hes-stat-subtext');
                        var f = card.querySelector('.hes-stat-footer');
                        if (n) n.textContent = String(val);
                        if (s && sub !== undefined) s.textContent = sub;
                        if (f && foot !== undefined) f.innerHTML = foot;
                    };
                    setStat(statCards[0], total, 'tủ điều khiển', 'Tổng công suất tải ON: <strong>' + num(powerKw, 2) + ' kW</strong>');
                    setStat(statCards[1], online, '/ ' + total + ' tủ (' + onlinePct + '% Online)', 'Socket TCP Port ' + ((data.systemStatus && data.systemStatus.tcpPort) || 8088));
                    setStat(statCards[2], totalRoutes, 'tuyến (' + activeRoutes + ' đang bật)', 'Toàn bộ tuyến thuộc ' + total + ' tủ');
                    setStat(statCards[3], totalLamps, 'điểm đèn (' + activeLamps + ' đang bật)', 'Tổng số bóng đèn trên các tuyến');
                }

                var circ = 238.76;
                var greenLen = total > 0 ? (circ * online / total) : 0;
                var redLen = circ - greenLen;
                var donutCircles = document.querySelectorAll('.hes-donut-svg circle');
                if (donutCircles.length >= 3) {
                    donutCircles[1].setAttribute('stroke-dasharray', greenLen.toFixed(2) + ' ' + circ);
                    donutCircles[2].setAttribute('stroke-dasharray', redLen.toFixed(2) + ' ' + circ);
                    donutCircles[2].setAttribute('stroke-dashoffset', (-greenLen).toFixed(2));
                }
                var donutNum = document.querySelector('.hes-donut-number');
                if (donutNum) donutNum.textContent = String(total);
                var onCntEl = document.querySelector('.hes-legend-count.online');
                var offCntEl = document.querySelector('.hes-legend-count.offline');
                var pctEls = document.querySelectorAll('.hes-legend-percent');
                if (onCntEl) onCntEl.textContent = online + ' tủ';
                if (offCntEl) offCntEl.textContent = offline + ' tủ';
                if (pctEls.length >= 2) {
                    pctEls[0].textContent = (total > 0 ? ((online * 100 / total).toFixed(1)) : '0.0') + '%';
                    pctEls[1].textContent = (total > 0 ? ((offline * 100 / total).toFixed(1)) : '0.0') + '%';
                }

                var countBadge = document.getElementById('hesCabinetCountBadge');
                var cabs = data.cabinets || [];
                if (countBadge) countBadge.textContent = cabs.length + ' THIẾT BỊ';

                var tbody = document.querySelector('#hesCabinetTable tbody');
                if (tbody) {
                    if (cabs.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#94A3B8;padding:24px;">Không tìm thấy tủ chiếu sáng nào phù hợp.</td></tr>';
                    } else {
                        tbody.innerHTML = cabs.map(function (c) {
                            var isOn = Number(c.trangThaiHoatDong) === 1;
                            var gridOn = Number(c.nguonChinh) === 1;
                            var auxState = Number(c.nguonPhu || 0);
                            var hasFault = Number(c.coSuCo) === 1;
                            var u1 = c.dienApPha1 !== null && c.dienApPha1 !== undefined ? num(c.dienApPha1, 1) + 'V' : '--';
                            var pwrText;
                            var pwrCls;
                            if (gridOn && auxState === 0) {
                                pwrText = isOn ? ('Nguồn chính (' + u1 + ')') : 'Nguồn chính';
                                pwrCls = 'hes-power-normal';
                            } else if (!gridOn && auxState === 1) {
                                pwrText = 'Nguồn phụ (Ắc quy)';
                                pwrCls = 'hes-power-lost';
                            } else {
                                pwrText = 'Nguồn phụ (Ắc quy sắp cạn)';
                                pwrCls = 'hes-power-fault';
                            }
                            var faultBadge = hasFault ? ' <span class="hes-badge-pill hes-badge-fault">SỰ CỐ</span>' : '';
                            return '<tr class="hes-ov-cab-row" data-tu="' + esc(c.maTu) + '" style="cursor:pointer;" title="Nhấn để xem truyền nhận dữ liệu của tủ ' + esc(c.maTu) + '">' +
                                '<td class="hes-col-code">' + esc(c.maTu) + '</td>' +
                                '<td><div class="hes-cabinet-name"><span>' + esc(c.tenTu) + '</span></div></td>' +
                                '<td><div class="hes-col-area"><svg viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg><span>' + esc(c.tenKhuVuc || c.diaChi) + '</span></div></td>' +
                                '<td><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><span class="hes-badge-pill ' + (isOn ? 'hes-badge-online' : 'hes-badge-offline') + '"><span class="hes-status-dot" style="width:6px;height:6px;"></span> ' + (isOn ? 'Online' : 'Offline') + '</span>' + faultBadge + '</div></td>' +
                                '<td><span class="hes-power-pill ' + pwrCls + '"><svg viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg><span>' + esc(pwrText) + '</span></span></td>' +
                                '<td>' + batteryHtml(c.dungLuongAcQuy, c.dienApAcQuy, isOn, c.lanKetNoiCuoi) + '</td>' +
                                '<td><div class="hes-last-seen"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>' + esc(fmtDateTime(c.lanKetNoiCuoi)) + '</span></div></td>' +
                                '</tr>';
                        }).join('');
                    }
                }

                var alertList = document.querySelector('.hes-alerts-list');
                var alertMeta = document.querySelector('.hes-alerts-card .hes-header-meta');
                var alerts = data.recentAlerts || [];
                var alertPag = data.alertPagination || {};
                alertPage = alertPag.page || 1;
                alertTotalPages = alertPag.totalPages || 1;
                alertPageSize = alertPag.pageSize || 6;
                var alertTotal = alertPag.totalRecords !== undefined ? alertPag.totalRecords : alerts.length;
                if (alertMeta) alertMeta.textContent = 'Bảng tin: CanhBao Tủ (' + alertTotal + ' sự kiện)';
                if (alertList) {
                    if (alerts.length === 0) {
                        alertList.innerHTML = '<div style="padding:18px;text-align:center;color:#94A3B8;">Chưa có cảnh báo phát sinh đối với tủ chiếu sáng.</div>';
                    } else {
                        alertList.innerHTML = alerts.map(function (a) {
                            var isCrit = Number(a.mucDo) >= 3;
                            var isResolved = Number(a.trangThaiXuLy) === 1;
                            var target = a.maTu || a.maTuyen || a.maDen || 'Hệ thống';
                            var rowCls = isResolved ? 'hes-alert-resolved' : (isCrit ? 'hes-alert-danger' : 'hes-alert-warning');
                            var iconSvg = isResolved
                                ? '<svg viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
                                : '<svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';
                            var timeParts = [];
                            if (a.thoiGianPhatSinh) timeParts.push('Phát sinh ' + fmtTime(a.thoiGianPhatSinh));
                            if (isResolved && a.thoiGianXuLy) timeParts.push('Xử lý ' + fmtTime(a.thoiGianXuLy));
                            var timeHtml = timeParts.length > 0
                                ? '<span class="' + (isResolved ? 'hes-alert-resolved-meta' : 'hes-alert-time') + '">' + esc(timeParts.join(' • ')) + '</span>'
                                : '';
                            var badgeHtml = isResolved
                                ? '<span class="hes-badge-resolved">ĐÃ XỬ LÝ</span>'
                                : '<span class="' + (isCrit ? 'hes-badge-danger' : 'hes-badge-warning') + '">' + (isCrit ? 'NGHIÊM TRỌNG' : 'CẢNH GIÁC') + '</span>';
                            return '<div class="hes-alert-item ' + rowCls + '">' +
                                '<div class="hes-alert-content-group">' +
                                '<span class="hes-alert-icon">' + iconSvg + '</span>' +
                                '<span class="hes-alert-text"><strong>' + esc(target) + ':</strong> ' + esc(a.noiDung) + '</span>' +
                                '</div>' +
                                '<div class="hes-alert-actions">' + timeHtml + badgeHtml + '</div></div>';
                        }).join('');
                    }
                }

                renderScadaPagination({
                    pagContainerId: 'overviewAlertPagination',
                    footerInfoId: 'overviewAlertFooterInfo',
                    curPage: alertPage,
                    totalPages: alertTotalPages,
                    totalRecords: alertTotal,
                    pageSize: alertPageSize,
                    isFollowingLatest: alertPage === 1,
                    latestIsFirstPage: true,
                    unitLabel: 'Cảnh báo',
                    sourceLabel: 'cảnh báo tủ'
                });
            }).catch(function (err) {
                console.error('Overview load error:', err);
            }).finally(function () {
                loading = false;
            });
        }

        var debounceTimer = null;
        if (searchInput) {
            searchInput.addEventListener('input', function () {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(refresh, 250);
            });
        }
        if (filterBtn) filterBtn.addEventListener('click', refresh);

        var cabTbody = document.querySelector('#hesCabinetTable tbody');
        if (cabTbody) {
            cabTbody.addEventListener('click', function (e) {
                var row = e.target.closest('tr.hes-ov-cab-row');
                if (!row) return;
                var maTu = (row.getAttribute('data-tu') || '').trim();
                if (maTu) {
                    try { sessionStorage.setItem('hes_comm_filter_tu', maTu); } catch (err) { }
                    window.location.href = 'UcTruyenNhanDuLieu?maTu=' + encodeURIComponent(maTu);
                }
            });
        }

        var btnRefresh = document.getElementById('hesBtnRefresh');
        if (btnRefresh) btnRefresh.addEventListener('click', refresh);

        var alertPagEl = document.getElementById('overviewAlertPagination');
        if (alertPagEl) {
            alertPagEl.addEventListener('click', function (e) {
                var btn = e.target.closest('button[data-page]');
                if (!btn || btn.hasAttribute('disabled')) return;
                var p = parseInt(btn.getAttribute('data-page'), 10);
                if (isNaN(p) || p < 1 || p > alertTotalPages || p === alertPage) return;
                alertPage = p;
                refresh();
            });
        }

        refresh();
        setInterval(refresh, 3000);
    }

    // =========================================================================
    // 2. GIÁM SÁT THÔNG SỐ ĐIỆN (UcGiamSatThongSoDien.aspx)
    // =========================================================================
    function initTelemetryPage() {
        var mode = 'cabinet';
        var selectedCode = '';
        var currentPage = null;
        var isFollowingLatest = true;
        var totalPages = 1;
        var totalRecords = 0;
        var pageSize = 10;
        var intervalMs = 5000;
        var timerId = null;

        function restartTimer() {
            if (timerId) clearInterval(timerId);
            timerId = setInterval(refresh, intervalMs);
        }

        function renderChartSvg(series) {
            var wrap = document.querySelector('.hes-dual-chart-svg-wrap');
            if (!wrap) return;
            var svg = wrap.querySelector('svg');
            if (!svg) return;
            if (!series || series.length === 0) return;

            var ns = 'http://www.w3.org/2000/svg';
            svg.innerHTML = '';
            var padX = 30, padY = 20, w = 940, h = 195;

            for (var g = 0; g <= 4; g++) {
                var y = padY + (h * g / 4);
                var grid = document.createElementNS(ns, 'line');
                grid.setAttribute('x1', String(padX));
                grid.setAttribute('x2', String(padX + w));
                grid.setAttribute('y1', y.toFixed(1));
                grid.setAttribute('y2', y.toFixed(1));
                grid.setAttribute('stroke', '#E2E8F0');
                grid.setAttribute('stroke-dasharray', '4 4');
                svg.appendChild(grid);
            }

            var buildPts = function (vals, minV, maxV) {
                var span = Math.max(1, maxV - minV);
                return vals.map(function (val, idx) {
                    var x = series.length === 1 ? padX + w / 2 : padX + (w * idx / (series.length - 1));
                    var norm = Math.max(0, Math.min(1, (val - minV) / span));
                    var y = padY + h - (norm * h);
                    return x.toFixed(1) + ',' + y.toFixed(1);
                }).join(' ');
            };

            var drawLine = function (vals, minV, maxV, color, dashed) {
                var pl = document.createElementNS(ns, 'polyline');
                pl.setAttribute('fill', 'none');
                pl.setAttribute('stroke', color);
                pl.setAttribute('stroke-width', '2.5');
                if (dashed) pl.setAttribute('stroke-dasharray', '6 4');
                pl.setAttribute('points', buildPts(vals, minV, maxV));
                svg.appendChild(pl);
            };

            if (mode === 'cabinet') {
                var ua = series.map(function (s) { return Number(s.dienApPha1 || 0); });
                var ub = series.map(function (s) { return Number(s.dienApPha2 || 0); });
                var uc = series.map(function (s) { return Number(s.dienApPha3 || 0); });
                var pw = series.map(function (s) { return Number(s.congSuat || 0); });
                var maxP = Math.max(1, Math.max.apply(null, pw) * 1.25);
                drawLine(ua, 180, 260, '#EAB308', false);
                drawLine(ub, 180, 260, '#10B981', false);
                drawLine(uc, 180, 260, '#F97316', false);
                drawLine(pw, 0, maxP, '#2563EB', true);
            } else {
                var du = series.map(function (s) { return Number(s.dienAp || 0); });
                var dt = series.map(function (s) { return Number(s.nhietDoLed || 0); });
                drawLine(du, 180, 260, '#EAB308', false);
                drawLine(dt, 20, 100, '#EF4444', true);
            }
        }

        function renderLampCardsHtml(lampsInRoute) {
            if (!lampsInRoute || lampsInRoute.length === 0) {
                return '<div style="padding:12px;text-align:center;color:#94A3B8;font-size:12px;">Chưa có điểm đèn nào thuộc tuyến này.</div>';
            }
            var cardsHtml = '<div class="hes-lamps-subgrid">';
            lampsInRoute.forEach(function (lamp) {
                var lampCode = lamp.code || lamp.maDen;
                var lampName = lamp.name || lamp.tenDen || lampCode;
                var stVal = Number(lamp.trangThaiHoatDong);
                var isLampOn = stVal === 1;
                var isLampFault = stVal === 3;
                var statusChipClass = isLampOn ? 'hes-lamp-status-on' : (isLampFault ? 'hes-lamp-status-fault' : 'hes-lamp-status-off');
                var statusChipText = isLampOn ? 'BẬT' : (isLampFault ? 'SỰ CỐ' : 'TẮT');
                var bri = (lamp.doSang !== null && lamp.doSang !== undefined) ? lamp.doSang : (isLampOn ? 100 : 0);
                var uVal = num(lamp.dienAp, 1);
                var iVal = num(lamp.dongDien, 3);
                var pVal = num(lamp.congSuatThucTe, 1);
                var tVal = num(lamp.nhietDoLed, 1);
                var lastSeen = lamp.lanDoCuoi ? fmtTime(lamp.lanDoCuoi) : '--';

                cardsHtml += '<div class="hes-lamp-item-card">' +
                    '<div class="hes-lamp-card-top">' +
                        '<span class="hes-lamp-code-badge">' + esc(lampCode) + '</span>' +
                        '<span class="hes-lamp-status-chip ' + statusChipClass + '">' +
                            '<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:currentColor;"></span>' +
                            statusChipText +
                        '</span>' +
                    '</div>' +
                    '<div style="font-size:12px;font-weight:600;color:#1E293B;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + esc(lampName) + '">' +
                        esc(lampName) +
                    '</div>' +
                    '<div style="margin-bottom:6px;">' +
                        '<div style="display:flex;justify-content:space-between;font-size:10.5px;color:#64748B;margin-bottom:2px;">' +
                            '<span>Độ sáng</span><strong>' + bri + '%</strong>' +
                        '</div>' +
                        '<div style="height:4px;background:#E2E8F0;border-radius:2px;overflow:hidden;">' +
                            '<div style="height:100%;width:' + bri + '%;background:' + (isLampOn ? '#10B981' : '#94A3B8') + ';border-radius:2px;"></div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="hes-lamp-metrics-row">' +
                        '<div class="hes-lamp-metric-col"><strong>' + uVal + '</strong><span>Điện áp (V)</span></div>' +
                        '<div class="hes-lamp-metric-col"><strong>' + iVal + '</strong><span>Dòng (A)</span></div>' +
                        '<div class="hes-lamp-metric-col"><strong>' + pVal + '</strong><span>Công suất (W)</span></div>' +
                        '<div class="hes-lamp-metric-col"><strong>' + tVal + '&deg;</strong><span>Nhiệt LED</span></div>' +
                    '</div>' +
                    '<div class="hes-lamp-footer-row">' +
                        '<span>Vị trí: ' + esc(lamp.viTri || 'Đoạn đường') + '</span>' +
                        '<span>' + esc(lastSeen) + '</span>' +
                    '</div>' +
                '</div>';
            });
            cardsHtml += '</div>';
            return cardsHtml;
        }

        function renderCabinetDevices(data) {
            var container = document.getElementById('hesCabinetDevicesContainer');
            if (!container) return;

            if (mode === 'cabinet') {
                var rList = data.routes || [];
                var lList = data.lamps || [];
                if (rList.length === 0 && lList.length === 0) {
                    container.innerHTML = '<div class="hes-cabinet-routes-wrap"><div style="padding:24px;text-align:center;color:#94A3B8;">Tủ ' + esc(selectedCode) + ' hiện chưa có tuyến hoặc điểm đèn nào trong hệ thống.</div></div>';
                    return;
                }

                var html = '<div class="hes-cabinet-routes-wrap">' +
                    '<div class="hes-routes-main-header">' +
                        '<h3 class="hes-routes-main-title">' +
                            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>' +
                            '<span>GIÁM SÁT TOÀN BỘ TUYẾN &amp; ĐIỂM ĐÈN THUỘC TỦ: ' + esc(selectedCode) + '</span>' +
                        '</h3>' +
                        '<span class="hes-routes-main-badge">' + rList.length + ' TUYẾN &bull; ' + lList.length + ' ĐIỂM ĐÈN</span>' +
                    '</div>';

                if (rList.length === 0) {
                    var onCount = lList.filter(function (l) { return Number(l.trangThaiHoatDong) === 1; }).length;
                    html += '<div class="hes-route-group-block">' +
                        '<div class="hes-route-block-header">' +
                            '<div class="hes-route-title">' +
                                '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#0284C7" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>' +
                                '<span>Tuyến Trực Tiếp</span>' +
                            '</div>' +
                            '<div class="hes-route-meta">' +
                                '<span class="hes-badge-tag tag-normal">' + onCount + '/' + lList.length + ' Đèn Đang Bật</span>' +
                            '</div>' +
                        '</div>' +
                        renderLampCardsHtml(lList) +
                    '</div>';
                } else {
                    rList.forEach(function (route) {
                        var routeCode = route.code || route.maTuyen;
                        var routeName = route.name || route.tenTuyen || routeCode;
                        var routeViTri = route.viTri || '';
                        var routeMucSang = (route.mucSangHienTai !== null && route.mucSangHienTai !== undefined) ? route.mucSangHienTai : 100;
                        var lampsInRoute = lList.filter(function (l) {
                            return String(l.maTuyen || '').trim().toUpperCase() === String(routeCode).trim().toUpperCase();
                        });
                        var onCount = lampsInRoute.filter(function (l) { return Number(l.trangThaiHoatDong) === 1; }).length;

                        html += '<div class="hes-route-group-block">' +
                            '<div class="hes-route-block-header">' +
                                '<div class="hes-route-title">' +
                                    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#0284C7" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>' +
                                    '<span>' + esc(routeName) + ' (' + esc(routeCode) + ')' + (routeViTri ? ' - <span style="font-weight:normal;color:#64748B;">' + esc(routeViTri) + '</span>' : '') + '</span>' +
                                '</div>' +
                                '<div class="hes-route-meta">' +
                                    '<span style="color:#0369A1;font-weight:600;">Độ sáng tuyến: ' + routeMucSang + '%</span>' +
                                    '<span class="hes-badge-tag tag-normal" style="margin-left:8px;">' + onCount + '/' + lampsInRoute.length + ' Đèn Đang Bật</span>' +
                                '</div>' +
                            '</div>' +
                            renderLampCardsHtml(lampsInRoute) +
                        '</div>';
                    });
                }
                html += '</div>';
                container.innerHTML = html;
            } else {
                var lamp = data.sampleLamp;
                if (lamp) {
                    var lampStatusVal = Number(lamp.trangThaiHoatDong);
                    var lampStatusTxt = lampStatusVal === 1 ? 'BẬT' : (lampStatusVal === 2 ? 'TẮT' : (lampStatusVal === 3 ? 'SỰ CỐ' : 'CHƯA RÕ'));
                    var bri = (lamp.doSang !== null && lamp.doSang !== undefined) ? lamp.doSang : 0;
                    var isLampOn = lampStatusVal === 1;

                    container.innerHTML = '<div class="hes-cabinet-routes-wrap">' +
                        '<div class="hes-routes-main-header">' +
                            '<h3 class="hes-routes-main-title">' +
                                '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line></svg>' +
                                '<span>CHI TIẾT ĐIỂM ĐÈN GIÁM SÁT: ' + esc(lamp.code || lamp.maDen) + ' (' + esc(lamp.name || lamp.tenDen) + ')</span>' +
                            '</h3>' +
                            '<span class="hes-routes-main-badge">Tủ: ' + esc(lamp.maTu || '--') + ' &bull; Tuyến: ' + esc(lamp.maTuyen || '--') + '</span>' +
                        '</div>' +
                        '<div class="hes-measure-card" style="margin-top:10px;">' +
                            '<div class="hes-measure-card-header">' +
                                '<span class="hes-card-header-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line></svg></span>' +
                                '<h3 class="hes-measure-title">Thông Số Kỹ Thuật Tức Thời</h3>' +
                                '<span style="margin-left:auto;font-size:11.5px;color:#64748B;">Đo gần nhất: ' + esc(fmtDateTime(lamp.lanDoCuoi)) + '</span>' +
                            '</div>' +
                            '<div class="hes-lamp-tiles-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;margin-top:12px;">' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">ĐIỆN ÁP (U)</div><div class="hes-tile-val">' + num(lamp.dienAp, 1) + ' <span class="hes-tile-unit">V</span></div></div>' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">DÒNG ĐIỆN (I)</div><div class="hes-tile-val">' + num(lamp.dongDien, 3) + ' <span class="hes-tile-unit">A</span></div></div>' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">CÔNG SUẤT (P)</div><div class="hes-tile-val">' + num(lamp.congSuatThucTe, 1) + ' <span class="hes-tile-unit">W</span></div></div>' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">NHIỆT ĐỘ LED</div><div class="hes-tile-val">' + num(lamp.nhietDoLed, 1) + ' <span class="hes-tile-unit">&deg;C</span></div></div>' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">ĐỘ SÁNG DIMMING</div><div class="hes-tile-val">' + bri + ' <span class="hes-tile-unit">%</span></div><div class="hes-tile-bar-wrap" style="height:4px;background:#E2E8F0;border-radius:2px;margin-top:4px;"><div style="height:100%;width:' + bri + '%;background:' + (isLampOn ? '#10B981' : '#94A3B8') + ';border-radius:2px;"></div></div></div>' +
                                '<div class="hes-lamp-tile"><div class="hes-tile-label">TRẠNG THÁI LED</div><div class="hes-tile-val">' + lampStatusTxt + ' <span class="hes-tile-unit">LED</span></div></div>' +
                            '</div>' +
                        '</div>' +
                    '</div>';
                } else {
                    container.innerHTML = '<div class="hes-cabinet-routes-wrap"><div style="padding:24px;text-align:center;color:#94A3B8;">Chưa có thông số điểm đèn ' + esc(selectedCode) + '.</div></div>';
                }
            }
        }

        function renderTelemetryPagination(curPage, totalP, totalR, pSize) {
            renderScadaPagination({
                pagContainerId: 'telemetryPagination',
                footerInfoId: 'telemetryFooterInfo',
                curPage: curPage,
                totalPages: totalP,
                totalRecords: totalR,
                pageSize: pSize,
                isFollowingLatest: isFollowingLatest,
                unitLabel: 'Bản ghi',
                sourceLabel: 'bản ghi thật trong dbSmartLight'
            });
        }

        function refresh() {
            var params = {
                mode: mode,
                code: selectedCode,
                pageSize: pageSize
            };
            if (!isFollowingLatest && currentPage !== null) {
                params.page = currentPage;
            }

            apiGet('telemetry', params).then(function (data) {
                if (data.selectedCode) selectedCode = data.selectedCode;
                currentPage = data.page || 1;
                totalPages = data.totalPages || 1;
                totalRecords = data.totalRecords || 0;
                pageSize = data.pageSize || 10;

                if (currentPage >= totalPages) {
                    isFollowingLatest = true;
                }

                var select = document.getElementById('hesSelectDevice');
                var items = mode === 'cabinet' ? (data.cabinets || []) : (data.lamps || []);
                if (select && items.length > 0) {
                    var currentOptSignature = items.map(function (x) { return x.code + ':' + (x.online || ''); }).join('|');
                    if (select.getAttribute('data-sig') !== currentOptSignature) {
                        select.setAttribute('data-sig', currentOptSignature);
                        select.innerHTML = items.map(function (x) {
                            var label = mode === 'cabinet'
                                ? (x.code + ' - ' + x.name + (x.area ? ' (' + x.area + ')' : '') + ' [' + (Number(x.online) === 1 ? 'Online' : 'Offline') + ']')
                                : (x.code + ' - ' + x.name + ' (' + x.maTu + ')');
                            return '<option value="' + esc(x.code) + '">' + esc(label) + '</option>';
                        }).join('');
                    }
                    select.value = selectedCode;
                }

                var latest = data.latest;
                if (mode === 'cabinet' && latest) {
                    var ua = Number(latest.dienApPha1 || 0);
                    var ub = Number(latest.dienApPha2 || 0);
                    var uc = Number(latest.dienApPha3 || 0);

                    document.getElementById('valUa').textContent = num(latest.dienApPha1, 1);
                    document.getElementById('valUb').textContent = num(latest.dienApPha2, 1);
                    document.getElementById('valUc').textContent = num(latest.dienApPha3, 1);
                    document.getElementById('valIa').textContent = num(latest.dongDienPha1, 2);
                    document.getElementById('valIb').textContent = num(latest.dongDienPha2, 2);
                    document.getElementById('valIc').textContent = num(latest.dongDienPha3, 2);
                    document.getElementById('valTotalP').textContent = num(latest.congSuat, 3);
                    document.getElementById('valTotalEnergy').textContent = Number(latest.dienNang || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    var dt = parseDt(latest.thoiGianDo);
                    if (dt) {
                        document.getElementById('hesLiveTime').textContent = fmtTime(dt);
                        document.getElementById('hesLiveDate').textContent = pad2(dt.getDate()) + '/' + pad2(dt.getMonth() + 1) + '/' + dt.getFullYear();
                    }

                    // Tính độ lệch pha thực tế và cập nhật nhãn trạng thái điện áp
                    var uavg = (ua + ub + uc) / 3;
                    var maxDev = Math.max(Math.abs(ua - uavg), Math.abs(ub - uavg), Math.abs(uc - uavg));
                    var unbalancePct = uavg > 0 ? ((maxDev / uavg) * 100) : 0;

                    var elUnbalance = document.getElementById('valPhaseUnbalance');
                    var elUnbalanceTag = document.getElementById('valPhaseUnbalanceTag');
                    if (elUnbalance) elUnbalance.textContent = unbalancePct.toFixed(2) + '%';
                    if (elUnbalanceTag) {
                        if (unbalancePct <= 2.0) {
                            elUnbalanceTag.textContent = '(Tối ưu)';
                            elUnbalanceTag.style.color = '#10B981';
                        } else if (unbalancePct <= 5.0) {
                            elUnbalanceTag.textContent = '(Chấp nhận)';
                            elUnbalanceTag.style.color = '#F59E0B';
                        } else {
                            elUnbalanceTag.textContent = '(LỆCH PHA)';
                            elUnbalanceTag.style.color = '#EF4444';
                        }
                    }

                    function updatePhaseBadge(badgeId, val) {
                        var el = document.getElementById(badgeId);
                        if (!el) return;
                        if (val <= 0) {
                            el.textContent = 'Mất áp';
                            el.style.backgroundColor = '#FEE2E2';
                            el.style.color = '#DC2626';
                        } else if (val < 200) {
                            el.textContent = 'Sụt áp';
                            el.style.backgroundColor = '#FEF3C7';
                            el.style.color = '#D97706';
                        } else if (val > 245) {
                            el.textContent = 'Quá áp';
                            el.style.backgroundColor = '#FEE2E2';
                            el.style.color = '#DC2626';
                        } else {
                            el.textContent = 'Chuẩn';
                            el.style.backgroundColor = '#DCFCE7';
                            el.style.color = '#15803D';
                        }
                    }
                    updatePhaseBadge('badgeUa', ua);
                    updatePhaseBadge('badgeUb', ub);
                    updatePhaseBadge('badgeUc', uc);
                } else if (mode === 'cabinet') {
                    ['valUa', 'valUb', 'valUc', 'valIa', 'valIb', 'valIc', 'valTotalP', 'valTotalEnergy'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.textContent = '--';
                    });
                    var elUnbal = document.getElementById('valPhaseUnbalance');
                    if (elUnbal) elUnbal.textContent = '0.00%';
                }

                // Render toàn bộ Tuyến & Điểm đèn của Tủ
                renderCabinetDevices(data);

                // Render Biểu đồ SVG
                renderChartSvg(data.chartSeries || []);

                // Render Bảng nhật ký dữ liệu
                var tbody = document.querySelector('#hesLogTable tbody');
                var thead = document.querySelector('#hesLogTable thead tr');
                var rows = data.history || [];
                if (thead && tbody) {
                    if (mode === 'cabinet') {
                        thead.innerHTML = '<th>MÃ BẢN GHI</th><th>THỜI GIAN ĐO</th><th>UA (V)</th><th>UB (V)</th><th>UC (V)</th><th>IA (A)</th><th>IB (A)</th><th>IC (A)</th><th>P_TỔNG (kW)</th><th>ĐIỆN NĂNG (kWh)</th><th>TÌNH TRẠNG</th>';
                        tbody.innerHTML = rows.length === 0
                            ? '<tr><td colspan="11" style="text-align:center;color:#94A3B8;padding:20px;">Chưa có dữ liệu đo lường tủ ' + esc(selectedCode) + '.</td></tr>'
                            : rows.map(function (r) {
                                var lowV = Number(r.dienApPha1) < 195 || Number(r.dienApPha2) < 195 || Number(r.dienApPha3) < 195;
                                return '<tr>' +
                                    '<td class="hes-col-code">DLT_' + esc(r.maDuLieu) + '</td>' +
                                    '<td>' + esc(fmtDateTime(r.thoiGianDo)) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dienApPha1, 1) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dienApPha2, 1) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dienApPha3, 1) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dongDienPha1, 2) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dongDienPha2, 2) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dongDienPha3, 2) + '</td>' +
                                    '<td style="text-align:right;"><strong style="color:var(--hes-primary);">' + num(r.congSuat, 3) + '</strong></td>' +
                                    '<td style="text-align:right;">' + num(r.dienNang, 3) + '</td>' +
                                    '<td style="text-align:center;"><span class="hes-badge-tag ' + (lowV ? 'tag-peak' : 'tag-normal') + '">&bull; ' + (lowV ? 'Sụt áp' : 'Chuẩn tải') + '</span></td>' +
                                    '</tr>';
                            }).join('');
                    } else {
                        thead.innerHTML = '<th>MÃ BẢN GHI</th><th>ĐIỂM ĐÈN</th><th>THỜI GIAN ĐO</th><th>ĐIỆN ÁP (V)</th><th>DÒNG (A)</th><th>CÔNG SUẤT (W)</th><th>NHIỆT ĐỘ LED</th><th>ĐỘ SÁNG</th><th>TÌNH TRẠNG</th>';
                        tbody.innerHTML = rows.length === 0
                            ? '<tr><td colspan="9" style="text-align:center;color:#94A3B8;padding:20px;">Chưa có dữ liệu đo lường điểm đèn ' + esc(selectedCode) + '.</td></tr>'
                            : rows.map(function (r) {
                                var hot = Number(r.nhietDoLed) >= 75;
                                return '<tr>' +
                                    '<td class="hes-col-code">DLD_' + esc(r.maDuLieu) + '</td>' +
                                    '<td><strong>' + esc(r.maDen) + '</strong></td>' +
                                    '<td>' + esc(fmtDateTime(r.thoiGianDo)) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dienAp, 1) + '</td>' +
                                    '<td style="text-align:center;">' + num(r.dongDien, 3) + '</td>' +
                                    '<td style="text-align:right;"><strong>' + num(r.congSuatThucTe, 2) + '</strong></td>' +
                                    '<td style="text-align:center;">' + num(r.nhietDoLed, 1) + ' &deg;C</td>' +
                                    '<td style="text-align:center;">' + esc(r.doSang) + '%</td>' +
                                    '<td style="text-align:center;"><span class="hes-badge-tag ' + (hot ? 'tag-peak' : 'tag-normal') + '">&bull; ' + (hot ? 'Quá nhiệt' : 'Bình thường') + '</span></td>' +
                                    '</tr>';
                            }).join('');
                    }
                }

                // Render Phân trang động & Footer Info
                renderTelemetryPagination(currentPage, totalPages, totalRecords, pageSize);

            }).catch(function (err) {
                console.error('Telemetry load error:', err);
            });
        }

        // Gán sự kiện click cho phân trang
        var pagContainer = document.getElementById('telemetryPagination');
        if (pagContainer) {
            pagContainer.addEventListener('click', function (e) {
                var btn = e.target.closest('button[data-page]');
                if (!btn || btn.hasAttribute('disabled')) return;
                var p = parseInt(btn.getAttribute('data-page'), 10);
                if (isNaN(p) || p < 1 || p > totalPages) return;
                currentPage = p;
                if (currentPage >= totalPages) {
                    isFollowingLatest = true;
                } else {
                    isFollowingLatest = false;
                }
                refresh();
            });
        }

        window.toggleMonitorMode = function (newMode) {
            mode = newMode === 'lamp' ? 'lamp' : 'cabinet';
            selectedCode = '';
            currentPage = null;
            isFollowingLatest = true;
            var lblCabinet = document.getElementById('lblModeCabinet');
            var lblLamp = document.getElementById('lblModeLamp');
            if (lblCabinet && lblLamp) {
                lblCabinet.classList.toggle('active', mode === 'cabinet');
                lblLamp.classList.toggle('active', mode === 'lamp');
            }
            refresh();
        };

        window.onDeviceChanged = function (val) {
            selectedCode = val;
            currentPage = null;
            isFollowingLatest = true;
            refresh();
        };

        window.triggerInstantRead = function () {
            var icon = document.getElementById('iconLightning');
            var btnText = document.getElementById('btnInstantText');
            if (icon && btnText) {
                btnText.innerText = 'Đang đọc...';
                icon.style.transform = 'scale(1.2) rotate(15deg)';
                setTimeout(function () {
                    btnText.innerText = 'Lấy dữ liệu tức thời';
                    icon.style.transform = 'none';
                }, 500);
            }
            refresh();
        };

        window.exportDataExcel = function () {
            window.open(buildUrl('exportTelemetry', { mode: mode, code: selectedCode }), '_blank');
        };

        window.toggleAutoInterval = function () {
            var steps = [
                { label: 'Tự động: 5s', ms: 5000 },
                { label: 'Tự động: 10s', ms: 10000 },
                { label: 'Tự động: 30s', ms: 30000 },
                { label: 'Tự động: 60s', ms: 60000 }
            ];
            var curIdx = steps.findIndex(function (s) { return s.ms === intervalMs; });
            var next = steps[(curIdx + 1) % steps.length];
            intervalMs = next.ms;
            var txt = document.getElementById('autoIntervalText');
            if (txt) txt.textContent = next.label;
            restartTimer();
        };

        apiGet('status').then(renderSystemChrome);
        refresh();
        restartTimer();
    }

    // =========================================================================
    // 3. ĐIỀU KHIỂN THIẾT BỊ (UcDieuKhienThietBi.aspx)
    // =========================================================================
    function initControlPage() {
        var selected = { type: 'DEN', code: '', name: '', sub: '', ownerMaTu: '', power: '--', temp: '--', dim: 0, active: false, lastSeen: '--' };
        var treeData = null;
        var expanded = {};
        var fastPollUntil = 0;

        window.currentDimLevel = 70;

        function syncDimSliderVisual(n) {
            var slider = document.getElementById('dimRangeSlider');
            if (slider) slider.style.setProperty('--dim-level', n + '%');
        }

        function syncDimPresetState(n) {
            var presets = document.querySelectorAll('.hes-slider-ticks [data-dim-level]');
            Array.prototype.forEach.call(presets, function (preset) {
                var isSelected = Number(preset.getAttribute('data-dim-level')) === n;
                preset.classList.toggle('active', isSelected);
                preset.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
            });
        }

        function setDimControlValue(val) {
            var n = parseInt(val);
            if (isNaN(n)) n = 0;
            if (n < 0) n = 0;
            if (n > 100) n = 100;
            window.currentDimLevel = n;
            syncDimPresetState(n);
            var slider = document.getElementById('dimRangeSlider');
            if (slider) {
                slider.value = n;
                syncDimSliderVisual(n);
            }
            var numInput = document.getElementById('dimNumberInput');
            if (numInput) numInput.value = n;
            var label = document.getElementById('btnSendDimLabel');
            if (label) {
                var prefix = selected.type === 'TU' ? 'DIM TOÀN BỘ TỦ' : (selected.type === 'TUYEN' ? 'DIM TOÀN TUYẾN' : 'DIM ĐÈN');
                label.textContent = prefix + ' (' + n + '%)';
            }
        }

        window.onDimSliderInput = function (val) {
            window.currentDimLevel = parseInt(val) || 0;
            syncDimPresetState(window.currentDimLevel);
            var numInput = document.getElementById('dimNumberInput');
            if (numInput) numInput.value = window.currentDimLevel;
            syncDimSliderVisual(window.currentDimLevel);
            var label = document.getElementById('btnSendDimLabel');
            if (label) {
                var prefix = selected.type === 'TU' ? 'DIM TOÀN BỘ TỦ' : (selected.type === 'TUYEN' ? 'DIM TOÀN TUYẾN' : 'DIM ĐÈN');
                label.textContent = prefix + ' (' + window.currentDimLevel + '%)';
            }
        };

        window.onDimNumberChange = function (val) {
            var n = parseInt(val);
            if (isNaN(n)) n = 0;
            if (n < 0) n = 0;
            if (n > 100) n = 100;
            window.currentDimLevel = n;
            syncDimPresetState(n);
            var slider = document.getElementById('dimRangeSlider');
            if (slider) slider.value = n;
            var numInput = document.getElementById('dimNumberInput');
            if (numInput) numInput.value = n;
            syncDimSliderVisual(n);
            var label = document.getElementById('btnSendDimLabel');
            if (label) {
                var prefix = selected.type === 'TU' ? 'DIM TOÀN BỘ TỦ' : (selected.type === 'TUYEN' ? 'DIM TOÀN TUYẾN' : 'DIM ĐÈN');
                label.textContent = prefix + ' (' + n + '%)';
            }
        };

        // Khởi tạo visual slider chuẩn ngay khi tải trang
        syncDimSliderVisual(window.currentDimLevel);

        window.closeSafetyModal = function () {
            var modal = document.getElementById('safetyModalBackdrop');
            if (modal) modal.classList.remove('open');
        };

        var searchInput = document.getElementById('treeSearchInput');
        if (searchInput && searchInput.value === 'DD_01') searchInput.value = '';

        function updateDetailCard() {
            var badge = document.getElementById('detailTargetBadge');
            var statusEl = document.getElementById('detailLampStatus');
            var heroLabel = document.getElementById('detailHeroStatusLabel');
            var dimEl = document.getElementById('detailDimVal');
            var attrCode = document.getElementById('attrCode');
            var attrName = document.getElementById('attrName');
            var attrType = document.getElementById('attrType');
            var attrPower = document.getElementById('attrPower');
            var attrTemp = document.getElementById('attrTemp');
            var attrLastSeen = document.getElementById('attrLastSeen');
            var gaugeText = document.getElementById('gaugePercentText');
            var gaugeBar = document.getElementById('gaugeFillBar');

            if (badge) badge.textContent = (selected.type === 'TU' ? 'TỦ: ' : (selected.type === 'TUYEN' ? 'TUYẾN: ' : 'ĐÈN: ')) + selected.code;
            if (attrCode) attrCode.textContent = selected.code;
            if (attrName) attrName.textContent = selected.name;
            if (attrType) attrType.textContent = selected.sub;
            if (attrPower) attrPower.textContent = selected.power;
            if (attrTemp) attrTemp.textContent = selected.temp;
            if (attrLastSeen) attrLastSeen.textContent = selected.lastSeen;
            if (dimEl) dimEl.textContent = selected.dim + ' %';

            var pctVal = selected.active ? (selected.dim > 0 ? selected.dim : 100) : 0;
            if (gaugeText) gaugeText.textContent = pctVal + '%';
            if (gaugeBar) gaugeBar.style.width = pctVal + '%';

            if (heroLabel) {
                heroLabel.textContent = selected.type === 'TU' ? 'TRẠNG THÁI NGUỒN TỦ' : (selected.type === 'TUYEN' ? 'TRẠNG THÁI HOẠT ĐỘNG TUYẾN' : 'TRẠNG THÁI PHÁT QUANG');
            }

            if (statusEl) {
                var typeTxt = selected.type === 'TU' ? 'TỦ' : (selected.type === 'TUYEN' ? 'TUYẾN' : 'ĐÈN');
                if (selected.hasFault) {
                    statusEl.innerHTML = '<span class="hes-status-dot-inline" style="background-color:#DC2626;"></span><span>SỰ CỐ (' + typeTxt + (selected.active ? ' - ĐANG BẬT' : ' - ĐANG TẮT') + ')</span>';
                    statusEl.style.color = '#DC2626';
                } else {
                    statusEl.innerHTML = selected.active
                        ? '<span class="hes-status-dot-inline" style="background-color:#16A34A;"></span><span>ĐANG BẬT (' + typeTxt + ')</span>'
                        : '<span class="hes-status-dot-inline" style="background-color:#EF4444;"></span><span>ĐANG TẮT (' + typeTxt + ')</span>';
                    statusEl.style.color = selected.active ? '#15803D' : '#DC2626';
                }
            }

            // Cập nhật nhãn và ngữ cảnh điều khiển theo đối tượng chọn (Tủ / Tuyến / Đèn)
            var btnOn = document.getElementById('btnPowerOnText');
            var btnOff = document.getElementById('btnPowerOffText');
            var btnOnControl = document.getElementById('btnPowerOn');
            var btnOffControl = document.getElementById('btnPowerOff');
            var btnDim = document.getElementById('btnSendDimLabel');
            var ctrlNotice = document.getElementById('ctrlTargetNotice');
            var targetSummary = document.getElementById('ctrlTargetLabel');
            var dimLvl = (typeof window.currentDimLevel === 'number') ? window.currentDimLevel : 70;

            if (btnOnControl) btnOnControl.disabled = selected.active;
            if (btnOffControl) btnOffControl.disabled = !selected.active;

            if (targetSummary) {
                var typeHeader = selected.type === 'TU' ? 'TỦ CHIẾU SÁNG' : (selected.type === 'TUYEN' ? 'TUYẾN CHIẾU SÁNG' : 'ĐIỂM ĐÈN');
                targetSummary.textContent = '[' + typeHeader + '] ' + selected.code + ' – ' + selected.name;
            }

            if (selected.type === 'TU') {
                if (btnOn) btnOn.textContent = 'BẬT TỦ (BẬT TẤT CẢ TUYẾN)';
                if (btnOff) btnOff.textContent = 'TẮT TỦ (CẮT TOÀN BỘ TẢI)';
                if (btnDim) btnDim.textContent = 'DIM TOÀN BỘ TỦ (' + dimLvl + '%)';
                if (ctrlNotice) ctrlNotice.innerHTML = 'Lệnh sẽ phát sóng điều khiển <strong>toàn bộ tuyến và đèn thuộc Tủ ' + esc(selected.code) + '</strong> qua SCADA TCP.';
            } else if (selected.type === 'TUYEN') {
                if (btnOn) btnOn.textContent = 'BẬT TUYẾN ' + esc(selected.code);
                if (btnOff) btnOff.textContent = 'TẮT TUYẾN ' + esc(selected.code);
                if (btnDim) btnDim.textContent = 'DIM TOÀN TUYẾN (' + dimLvl + '%)';
                if (ctrlNotice) ctrlNotice.innerHTML = 'Lệnh sẽ điều khiển <strong>tất cả đèn thuộc Tuyến ' + esc(selected.code) + ' (Tủ ' + esc(selected.ownerMaTu) + ')</strong>.';
            } else {
                if (btnOn) btnOn.textContent = 'BẬT ĐÈN ' + esc(selected.code);
                if (btnOff) btnOff.textContent = 'TẮT ĐÈN ' + esc(selected.code);
                if (btnDim) btnDim.textContent = 'DIM ĐÈN (' + dimLvl + '%)';
                if (ctrlNotice) ctrlNotice.innerHTML = 'Lệnh sẽ điều khiển <strong>điểm đèn đơn lẻ ' + esc(selected.code) + '</strong>.';
            }

            // Kiểm tra trạng thái Online của Tủ quản lý
            var ownerCab = (treeData && treeData.cabinets || []).find(function (c) { return c.maTu === selected.ownerMaTu; });
            var isOwnerOnline = ownerCab && Number(ownerCab.trangThaiKetNoi) === 1;
            var warnBox = document.getElementById('ctrlOfflineWarning');
            if (warnBox) {
                if (ownerCab && !isOwnerOnline) {
                    warnBox.style.display = 'block';
                    warnBox.innerHTML = '⚠️ <strong>Cảnh báo:</strong> Tủ điều khiển <strong>' + esc(selected.ownerMaTu) + '</strong> hiện đang <strong>Mất kết nối TCP (Offline)</strong>. Lệnh SCADA sẽ được lưu vào hàng đợi SQL và tự động phát khi tủ kết nối lại.';
                } else {
                    warnBox.style.display = 'none';
                }
            }

            // Cập nhật chân trang đồng bộ
            var syncEl = document.getElementById('hesBottomSyncTime');
            if (syncEl) syncEl.textContent = 'Đồng bộ: ' + fmtTime(new Date()) + ' Hôm nay';
            var tcpEl = document.getElementById('hesBottomTcpInfo');
            if (tcpEl && treeData && treeData.systemStatus) {
                tcpEl.textContent = 'MQTT Broker: Port ' + (treeData.systemStatus.tcpPort || 1883) + ' (' + (treeData.systemStatus.activeSessionCount || 0) + ' Tủ Online)';
            }

            window.currentSelectedLamp = selected.code;
        }

        function buildTargetNode(type, code, data) {
            if (type === 'TU') {
                var tu = (data.cabinets || []).find(function (c) { return c.maTu === code; });
                if (!tu) return null;
                var isOn = String(tu.trangThaiNguon || '').toUpperCase() === 'ON';
                var tuLamps = (data.lamps || []).filter(function (l) { return l.maTu === tu.maTu; });
                var tuRoutes = (data.routes || []).filter(function (r) { return r.maTu === tu.maTu; });
                var dimVal = 0;
                var validLamps = tuLamps.filter(function (l) { return l.doSang !== null && l.doSang !== undefined; });
                if (validLamps.length > 0) {
                    dimVal = Math.round(validLamps.reduce(function (sum, l) { return sum + Number(l.doSang); }, 0) / validLamps.length);
                } else if (tuRoutes.length > 0) {
                    var validRoutes = tuRoutes.filter(function (r) { return r.mucSangHienTai !== null && r.mucSangHienTai !== undefined; });
                    if (validRoutes.length > 0) {
                        dimVal = Math.round(validRoutes.reduce(function (sum, r) { return sum + Number(r.mucSangHienTai); }, 0) / validRoutes.length);
                    } else {
                        dimVal = isOn ? 100 : 0;
                    }
                } else {
                    dimVal = isOn ? 100 : 0;
                }
                if (dimVal === 0 && isOn) dimVal = 100;
                var hasFaultTu = Number(tu.coSuCo) === 1;
                return {
                    type: 'TU',
                    code: tu.maTu,
                    name: tu.tenTu,
                    ownerMaTu: tu.maTu,
                    sub: 'Tủ điều khiển (' + (Number(tu.trangThaiKetNoi) === 1 ? 'Online TCP' : 'Offline') + (hasFaultTu ? ' | SỰ CỐ' : '') + (tu.maIMEI ? ' | ' + tu.maIMEI : '') + ')',
                    power: tu.congSuat !== null && tu.congSuat !== undefined ? num(tu.congSuat, 3) + ' kW' : '--',
                    temp: tu.dienApPha1 !== null && tu.dienApPha1 !== undefined ? 'Ua=' + num(tu.dienApPha1, 1) + ' V' : '--',
                    dim: dimVal,
                    active: isOn,
                    hasFault: hasFaultTu,
                    lastSeen: fmtDateTime(tu.lanKetNoiCuoi)
                };
            }
            if (type === 'TUYEN') {
                var ty = (data.routes || []).find(function (r) { return r.maTuyen === code; });
                if (!ty) return null;
                var rawTyStatus = Number(ty.trangThaiHoatDong);
                var activeTy = rawTyStatus === 1;
                var tyStatusTxt = rawTyStatus === 1 ? 'HOẠT ĐỘNG' : rawTyStatus === 2 ? 'DỪNG' : rawTyStatus === 3 ? 'SỰ CỐ' : 'CHƯA XÁC ĐỊNH';
                var rLamps = (data.lamps || []).filter(function (l) { return l.maTuyen === ty.maTuyen; });
                var tyDim = 0;
                if (ty.mucSangHienTai !== null && ty.mucSangHienTai !== undefined && Number(ty.mucSangHienTai) > 0) {
                    tyDim = Number(ty.mucSangHienTai);
                } else if (rLamps.length > 0) {
                    var validRLamps = rLamps.filter(function (l) { return l.doSang !== null && l.doSang !== undefined; });
                    if (validRLamps.length > 0) {
                        tyDim = Math.round(validRLamps.reduce(function (sum, l) { return sum + Number(l.doSang); }, 0) / validRLamps.length);
                    } else {
                        tyDim = activeTy ? 100 : 0;
                    }
                } else {
                    tyDim = activeTy ? 100 : 0;
                }
                if (tyDim === 0 && activeTy) tyDim = 100;
                return {
                    type: 'TUYEN',
                    code: ty.maTuyen,
                    name: ty.tenTuyen,
                    ownerMaTu: ty.maTu,
                    sub: 'Tuyến chiếu sáng (Thuộc Tủ ' + ty.maTu + ') - ' + tyStatusTxt,
                    power: '--',
                    temp: ty.viTri || '--',
                    dim: tyDim,
                    active: activeTy,
                    hasFault: rawTyStatus === 3,
                    lastSeen: '--'
                };
            }
            var l = (data.lamps || []).find(function (d) { return d.maDen === code; });
            if (!l) return null;
            var rawDenStatus = Number(l.trangThaiHoatDong);
            var activeDen = rawDenStatus === 1;
            var denStatusTxt = rawDenStatus === 1 ? 'BẬT' : rawDenStatus === 2 ? 'TẮT' : rawDenStatus === 3 ? 'SỰ CỐ' : 'CHƯA XÁC ĐỊNH';
            var parentTu = l.maTu || '';
            if (!parentTu) {
                var rOwner = (data.routes || []).find(function (r) { return r.maTuyen === l.maTuyen; });
                if (rOwner) parentTu = rOwner.maTu;
            }
            var dDim = (l.doSang !== null && l.doSang !== undefined) ? Number(l.doSang) : (activeDen ? 100 : 0);
            if (dDim === 0 && activeDen) dDim = 100;
            return {
                type: 'DEN',
                code: l.maDen,
                name: l.tenDen,
                ownerMaTu: parentTu,
                sub: 'Điểm đèn (Tuyến ' + l.maTuyen + (parentTu ? ', Tủ ' + parentTu : '') + ') - ' + denStatusTxt,
                power: l.congSuatThucTe !== null && l.congSuatThucTe !== undefined ? num(l.congSuatThucTe, 1) + ' W' : '--',
                temp: l.nhietDoLed !== null && l.nhietDoLed !== undefined ? num(l.nhietDoLed, 1) + ' °C' : '--',
                dim: dDim,
                active: activeDen,
                hasFault: rawDenStatus === 3,
                lastSeen: fmtDateTime(l.lanDoCuoi)
            };
        }

        function renderTree(data) {
            var root = document.getElementById('deviceTreeRoot');
            if (!root) return;
            var filter = searchInput ? searchInput.value.trim().toUpperCase() : '';
            var cabs = data.cabinets || [];
            var routes = data.routes || [];
            var lamps = data.lamps || [];

            var summaryBadge = document.querySelector('.hes-ctrl-card .hes-badge-primary-top');
            if (summaryBadge) summaryBadge.textContent = cabs.length + ' Tủ / ' + routes.length + ' Tuyến / ' + lamps.length + ' Đèn';

            var html = cabs.map(function (c, idx) {
                var cRoutes = routes.filter(function (r) { return r.maTu === c.maTu; });
                var isExp = expanded[c.maTu] !== undefined ? expanded[c.maTu] : idx === 0;
                var isOnline = Number(c.trangThaiKetNoi) === 1;
                var hasFault = Number(c.coSuCo) === 1;
                var badgeCls = !isOnline ? 'badge-warn' : (String(c.trangThaiNguon || '').toUpperCase() === 'ON' ? 'badge-on' : 'badge-off');
                var badgeTxt = !isOnline ? 'OFFLINE' : (String(c.trangThaiNguon || '').toUpperCase() === 'ON' ? 'ON' : 'OFF');
                var faultBadgeHtml = hasFault ? '<span class="hes-tree-badge badge-fault">SỰ CỐ</span>' : '';
                var isSelTu = selected.type === 'TU' && selected.code === c.maTu;

                var routeHtml = cRoutes.map(function (r, rIdx) {
                    var rLamps = lamps.filter(function (l) { return l.maTuyen === r.maTuyen; });
                    var isRExp = expanded[r.maTuyen] !== undefined ? expanded[r.maTuyen] : (idx === 0 && rIdx === 0);
                    var isSelTy = selected.type === 'TUYEN' && selected.code === r.maTuyen;

                    var lampHtml = rLamps.filter(function (l) {
                        if (!filter) return true;
                        return (l.maDen + ' ' + l.tenDen + ' ' + c.maTu + ' ' + r.maTuyen).toUpperCase().indexOf(filter) >= 0;
                    }).map(function (l) {
                        var isSelDen = selected.type === 'DEN' && selected.code === l.maDen;
                        var bri = l.doSang !== null && l.doSang !== undefined ? l.doSang : 0;
                        var dSt = Number(l.trangThaiHoatDong);
                        var dIcon = dSt === 1
                            ? '<span style="color:#10B981;font-weight:bold;">&#9679;</span>'
                            : dSt === 2
                                ? '<span style="color:#94A3B8;">&#9675;</span>'
                                : dSt === 3
                                    ? '<span style="color:#EF4444;font-weight:bold;">&#9650;</span>'
                                    : '<span style="color:#CBD5E1;">&#9676;</span>';
                        return '<div class="hes-tree-row ' + (isSelDen ? 'active' : '') + ' js-tree-select" data-type="DEN" data-code="' + esc(l.maDen) + '">' +
                            '<div class="hes-tree-row-left">' + dIcon + '<span>' + esc(l.maDen + ': ' + l.tenDen + ' (' + bri + '%)') + '</span></div>' +
                            '</div>';
                    }).join('');

                    if (filter && !lampHtml && (r.maTuyen + ' ' + r.tenTuyen).toUpperCase().indexOf(filter) < 0) return '';

                    return '<div class="hes-tree-node">' +
                        '<div class="hes-tree-row ' + (isSelTy ? 'active' : '') + ' js-tree-select" data-type="TUYEN" data-code="' + esc(r.maTuyen) + '">' +
                        '<div class="hes-tree-row-left"><span class="hes-tree-arrow js-tree-toggle ' + (isRExp ? 'expanded' : '') + '" data-expand="' + esc(r.maTuyen) + '">&#9654;</span>' +
                        '<span>Tuyến ' + esc(r.maTuyen + ': ' + r.tenTuyen) + '</span></div>' +
                        '<span style="font-size:11px;color:#64748B;">(' + rLamps.length + ')</span></div>' +
                        '<div class="hes-tree-sub-sub" style="display:' + ((isRExp || filter) ? 'block' : 'none') + ';">' + lampHtml + '</div>' +
                        '</div>';
                }).join('');

                if (filter && !routeHtml && (c.maTu + ' ' + c.tenTu).toUpperCase().indexOf(filter) < 0) return '';

                return '<div class="hes-tree-node">' +
                    '<div class="hes-tree-row ' + (isSelTu ? 'active' : '') + ' js-tree-select" data-type="TU" data-code="' + esc(c.maTu) + '">' +
                    '<div class="hes-tree-row-left"><span class="hes-tree-arrow js-tree-toggle ' + (isExp ? 'expanded' : '') + '" data-expand="' + esc(c.maTu) + '">&#9654;</span>' +
                    '<span>Tủ ' + esc(c.maTu + ': ' + c.tenTu) + '</span></div>' +
                    '<div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">' + faultBadgeHtml + '<span class="hes-tree-badge ' + badgeCls + '">' + badgeTxt + '</span></div></div>' +
                    '<div class="hes-tree-sub" style="display:' + ((isExp || filter) ? 'block' : 'none') + ';">' + routeHtml + '</div>' +
                    '</div>';
            }).join('');

            root.innerHTML = html || '<div style="padding:16px;color:#94A3B8;text-align:center;">Không có thiết bị phù hợp.</div>';
        }

        function renderCommandLog(commands) {
            var tbody = document.getElementById('cmdLogTableBody');
            if (!tbody) return;
            var filterSelect = document.getElementById('filterTargetLog');
            var devFilter = filterSelect ? filterSelect.value : 'ALL';
            var rows = (commands || []).filter(function (c) {
                if (!devFilter || devFilter === 'ALL') return true;
                return c.maTu === devFilter || c.maTuyen === devFilter || c.maDen === devFilter || c.ownerMaTu === devFilter;
            });

            if (rows.length === 0) {
                tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94A3B8;padding:20px;">Chưa có lệnh điều khiển nào.</td></tr>';
                return;
            }

            tbody.innerHTML = rows.map(function (c) {
                var target = c.maDen || c.maTuyen || c.maTu;
                var sub = c.ownerMaTu && c.ownerMaTu !== target ? ' (' + c.ownerMaTu + ')' : '';
                var dim = c.mucSang !== null && c.mucSang !== undefined ? c.mucSang + ' %' : (c.hanhDong === 'BAT' ? '100 %' : '0 %');
                return '<tr>' +
                    '<td class="hes-col-code">#' + esc(c.maLenh) + '</td>' +
                    '<td style="font-weight:600;">' + esc(target + sub) + '</td>' +
                    '<td style="text-align:center;">' + actionBadgeHtml(c.hanhDong) + '</td>' +
                    '<td style="text-align:center;"><strong>' + esc(dim) + '</strong></td>' +
                    '<td style="text-align:center;">' + esc(fmtDateTime(c.thoiGianGui || c.thoiGianTao)) + '</td>' +
                    '<td style="text-align:center;">' + statusBadgeHtml(Number(c.trangThaiLenh)) + '</td>' +
                    '<td>' + esc(c.thoiGianPhanHoi ? fmtTime(c.thoiGianPhanHoi) : (c.noiDungPhanHoi || 'Đang xử lý...')) + '</td>' +
                    '<td>' + esc(c.nguoiThucHien || 'Admin') + '</td>' +
                    '</tr>';
            }).join('');
        }

        function refresh() {
            apiGet('devicetree').then(function (data) {
                treeData = data;
                renderSystemChrome(data.systemStatus);

                if (!selected.code) {
                    var defaultCode = (data.lamps && data.lamps[0] && data.lamps[0].maDen) || (data.cabinets && data.cabinets[0] && data.cabinets[0].maTu) || '';
                    var defaultType = (data.lamps && data.lamps[0]) ? 'DEN' : 'TU';
                    var built = buildTargetNode(defaultType, defaultCode, data);
                    if (built) {
                        selected = built;
                        var initDim = (selected.dim !== undefined && selected.dim !== null) ? Number(selected.dim) : (selected.active ? 100 : 0);
                        setDimControlValue(initDim);
                    }
                } else {
                    var refreshedNode = buildTargetNode(selected.type, selected.code, data);
                    if (refreshedNode) selected = refreshedNode;
                }

                var tcpBadge = document.querySelector('.hes-ctrl-badge-tcp span:last-child');
                if (tcpBadge && data.systemStatus) {
                    tcpBadge.textContent = (data.systemStatus.tcpListening ? 'MQTT Broker Ready' : 'HES Service Offline') + ' (' + (data.systemStatus.activeSessionCount || 0) + ' Tủ Online)';
                }

                var filterSel = document.getElementById('filterTargetLog');
                if (filterSel && !filterSel.getAttribute('data-loaded')) {
                    filterSel.setAttribute('data-loaded', '1');
                    var opts = ['<option value="ALL">Tất cả thiết bị</option>'];
                    (data.cabinets || []).forEach(function (c) { opts.push('<option value="' + esc(c.maTu) + '">Tủ ' + esc(c.maTu) + '</option>'); });
                    (data.routes || []).forEach(function (r) { opts.push('<option value="' + esc(r.maTuyen) + '">Tuyến ' + esc(r.maTuyen) + '</option>'); });
                    (data.lamps || []).forEach(function (l) { opts.push('<option value="' + esc(l.maDen) + '">Đèn ' + esc(l.maDen) + '</option>'); });
                    filterSel.innerHTML = opts.join('');
                }

                renderTree(data);
                updateDetailCard();
                renderCommandLog(data.recentCommands || []);

                var hasPending = (data.recentCommands || []).some(function (c) { return Number(c.trangThaiLenh) === 0 || Number(c.trangThaiLenh) === 1; });
                if (hasPending || Date.now() < fastPollUntil) {
                    setTimeout(refresh, 700);
                }
            }).catch(function (err) {
                console.error('Control load error:', err);
            });
        }

        document.addEventListener('click', function (e) {
            var toggle = e.target.closest('.js-tree-toggle');
            if (toggle) {
                e.stopPropagation();
                var key = toggle.getAttribute('data-expand');
                expanded[key] = !toggle.classList.contains('expanded');
                if (treeData) renderTree(treeData);
                return;
            }
            var row = e.target.closest('.js-tree-select');
            if (row && treeData) {
                var built = buildTargetNode(row.getAttribute('data-type'), row.getAttribute('data-code'), treeData);
                if (built) {
                    selected = built;
                    var targetDim = (selected.dim !== undefined && selected.dim !== null) ? Number(selected.dim) : (selected.active ? 100 : 0);
                    setDimControlValue(targetDim);
                    updateDetailCard();
                    renderTree(treeData);
                }
            }
        });

        window.openSafetyModal = function (action, value) {
            if (!selected.code) {
                alert('Vui lòng chọn một Tủ, Tuyến hoặc Điểm đèn trong cây thiết bị!');
                return;
            }
            window.pendingAction = action;
            if (action === 'DIM') {
                var dimVal = (typeof window.currentDimLevel === 'number') ? window.currentDimLevel : 70;
                window.pendingVal = dimVal + '%';
            } else {
                window.pendingVal = value;
            }
            var modal = document.getElementById('safetyModalBackdrop');
            var targetCodeEl = document.getElementById('modalTargetCode');
            var cmdTypeEl = document.getElementById('modalCmdType');
            var confirmBtn = document.getElementById('btnModalConfirm');
            var modalWarn = document.getElementById('modalOfflineWarning');

            var typeTxt = selected.type === 'TU' ? 'TỦ CHIẾU SÁNG' : (selected.type === 'TUYEN' ? 'TUYẾN CHIẾU SÁNG' : 'ĐIỂM ĐÈN');
            var impactTxt = selected.type === 'TU' ? ' (Tác động đồng loạt toàn bộ các tuyến và điểm đèn thuộc tủ)' :
                            selected.type === 'TUYEN' ? ' (Tác động toàn bộ điểm đèn thuộc tuyến này)' :
                            ' (Tác động điểm đèn đơn lẻ)';

            targetCodeEl.innerHTML = '<strong style="color:var(--hes-primary);">' + esc(selected.code) + '</strong> – ' + esc(selected.name) + '<br><small style="color:#64748B;">' + typeTxt + impactTxt + '</small>';

            var ownerCab = (treeData && treeData.cabinets || []).find(function (c) { return c.maTu === selected.ownerMaTu; });
            var isOwnerOnline = ownerCab && Number(ownerCab.trangThaiKetNoi) === 1;
            if (modalWarn) {
                modalWarn.style.display = (ownerCab && !isOwnerOnline) ? 'block' : 'none';
            }

            if (action === 'BAT') {
                var batLabel = selected.type === 'TU' ? 'BẬT TOÀN BỘ TỦ (100%)' : (selected.type === 'TUYEN' ? 'BẬT TOÀN TUYẾN (100%)' : 'BẬT NGUỒN ĐÈN (100%)');
                cmdTypeEl.textContent = batLabel;
                cmdTypeEl.style.color = '#059669';
                confirmBtn.className = 'hes-btn-modal-confirm success';
                confirmBtn.textContent = 'Xác nhận BẬT';
            } else if (action === 'TAT') {
                var tatLabel = selected.type === 'TU' ? 'TẮT TOÀN BỘ TỦ (CẮT TẢI)' : (selected.type === 'TUYEN' ? 'TẮT TOÀN TUYẾN' : 'CẮT NGUỒN (TẮT ĐÈN)');
                cmdTypeEl.textContent = tatLabel;
                cmdTypeEl.style.color = '#DC2626';
                confirmBtn.className = 'hes-btn-modal-confirm danger';
                confirmBtn.textContent = 'Xác nhận TẮT';
            } else {
                cmdTypeEl.textContent = 'ĐIỀU CHỈNH TIẾT GIẢM (DIM: ' + value + ')';
                cmdTypeEl.style.color = '#2563EB';
                confirmBtn.className = 'hes-btn-modal-confirm';
                confirmBtn.textContent = 'Xác nhận GỬI LỆNH DIM';
            }
            modal.classList.add('open');
        };

        window.executeConfirmedCommand = function () {
            window.closeSafetyModal();
            var dimVal = window.pendingAction === 'DIM' ? Number(window.currentDimLevel || 0) : null;
            sendScadaCommand(selected.type, selected.code, window.pendingAction, dimVal).then(function (res) {
                fastPollUntil = Date.now() + 8000;
                refresh();
                alert('Lệnh SCADA #' + res.maLenh + ' [' + window.pendingAction + ' ' + selected.type + ':' + selected.code + '] đã được ghi nhận vào hàng đợi HES Service và truyền qua socket TCP!');
            }).catch(function (err) {
                alert('Không gửi được lệnh: ' + err.message);
            });
        };

        window.filterDeviceTree = function () { if (treeData) renderTree(treeData); };
        window.filterLogByDevice = function () { if (treeData) renderCommandLog(treeData.recentCommands || []); };
        window.refreshTree = refresh;

        refresh();
        setInterval(refresh, 4000);
    }

    // =========================================================================
    // 4. THEO DÕI LỆNH ĐIỀU KHIỂN (UcTheoDoiLenh.aspx)
    // =========================================================================
    function initTrackingPage() {
        var dateInputs = document.querySelectorAll('.hes-filter-input');
        dateInputs.forEach(function (inp) {
            if (inp.value === '24/10/2024') inp.value = '';
        });

        var selectedCmdId = null;
        var currentPage = 1;
        var pageSize = 10;
        var totalPages = 1;

        function hideDetail() {
            selectedCmdId = null;
            var card = document.getElementById('cmdDetailCard');
            if (card) card.style.display = 'none';
            var ind = document.getElementById('selectedRowIndicator');
            var dot = document.getElementById('selectedRowDot');
            if (ind) ind.textContent = 'Chưa chọn lệnh nào (bấm vào 1 dòng để xem chi tiết)';
            if (dot) dot.style.backgroundColor = '#94A3B8';
            document.querySelectorAll('#trackingCmdTable tbody tr').forEach(function (r) { r.classList.remove('selected-row'); });
        }

        function bindDetail(c, rowEl) {
            if (!c) {
                hideDetail();
                return;
            }
            selectedCmdId = c.maLenh;
            document.querySelectorAll('#trackingCmdTable tbody tr').forEach(function (r) { r.classList.remove('selected-row'); });
            if (rowEl) rowEl.classList.add('selected-row');

            var card = document.getElementById('cmdDetailCard');
            if (card) card.style.display = 'block';

            var target = c.maDen || c.maTuyen || c.maTu;
            var owner = c.ownerMaTu || target;
            var st = Number(c.trangThaiLenh);
            var stLabel = st === 2 ? 'Thành công' : (st === 1 ? 'Đã gửi (Chờ ACK)' : (st === 0 ? 'Chờ gửi' : (st === 4 ? 'Quá hạn' : 'Thất bại')));
            var latency = '--';
            var ds = parseDt(c.thoiGianGui), dr = parseDt(c.thoiGianPhanHoi);
            if (ds && dr) latency = ((dr.getTime() - ds.getTime()) / 1000).toFixed(2) + 's';

            var ind = document.getElementById('selectedRowIndicator');
            var dot = document.getElementById('selectedRowDot');
            if (ind) ind.textContent = 'Đang chọn lệnh: #' + c.maLenh;
            if (dot) dot.style.backgroundColor = '#2563EB';

            var titleEl = document.getElementById('detailBoxTitle');
            if (titleEl) titleEl.textContent = 'CHI TIẾT LỆNH #' + c.maLenh + ' — ' + target;

            var statusEl = document.getElementById('detailProcessStatus');
            if (statusEl) {
                statusEl.textContent = stLabel;
                statusEl.className = st === 2 ? 'badge-status-success' : (st === 1 ? 'badge-status-sent' : (st === 0 ? 'badge-status-waiting' : (st === 4 ? 'badge-status-timeout' : 'badge-status-fail')));
            }

            var dim = c.mucSang !== null && c.mucSang !== undefined ? c.mucSang + '%' : (c.hanhDong === 'BAT' ? '100%' : '0%');
            var elTarget = document.getElementById('cmdDetailTarget');
            var elAction = document.getElementById('cmdDetailAction');
            var elSource = document.getElementById('cmdDetailSource');
            var elCreated = document.getElementById('cmdDetailCreatedAt');
            var elSent = document.getElementById('cmdDetailSentAt');
            var elAck = document.getElementById('cmdDetailAckAt');
            var elNote = document.getElementById('cmdDetailNote');
            var elRaw = document.getElementById('rawFrameText');

            if (elTarget) elTarget.textContent = target + (owner && owner !== target ? ' (Thuộc tủ ' + owner + ')' : '');
            if (elAction) elAction.textContent = c.hanhDong + ' (' + dim + ')';
            if (elSource) elSource.textContent = Number(c.nguonLenh) === 2 ? 'Lịch vận hành' : ('Thủ công (' + (c.nguoiThucHien || 'Admin') + ')');
            if (elCreated) elCreated.textContent = fmtDateTime(c.thoiGianTao);
            if (elSent) elSent.textContent = c.thoiGianGui ? fmtDateTime(c.thoiGianGui) : 'Chưa gửi';
            if (elAck) elAck.textContent = c.thoiGianPhanHoi ? (fmtDateTime(c.thoiGianPhanHoi) + ' (' + latency + ')') : 'Chưa có';
            if (elNote) elNote.textContent = c.noiDungPhanHoi || 'Đang chờ xử lý...';
            if (elRaw) elRaw.textContent = JSON.stringify({ type: 'CMD', maLenh: c.maLenh, target: target, hanhDong: c.hanhDong, mucSang: c.mucSang });
        }

        function refresh() {
            var dev = document.getElementById('filterDeviceCode') ? document.getElementById('filterDeviceCode').value.trim() : '';
            var act = document.getElementById('filterAction') ? document.getElementById('filterAction').value : '';
            var stRaw = document.getElementById('filterStatus') ? document.getElementById('filterStatus').value : '';
            var stMap = { 'Thành công': '2', 'Đã gửi': '1', 'Chờ gửi': '0', 'Quá hạn': '4', 'Thất bại': '3' };
            var st = stMap[stRaw] !== undefined ? stMap[stRaw] : stRaw;

            apiGet('commands', { device: dev, cmdAction: act, status: st }).then(function (data) {
                renderSystemChrome(data.systemStatus);
                var s = data.stats || {};
                var cards = document.querySelectorAll('.hes-tracking-kpi-card .hes-kpi-big-num');
                if (cards.length >= 4) {
                    var totalAll = Number(s.totalAll || 0);
                    var succRate = totalAll > 0 ? Math.round(Number(s.totalSuccess || 0) * 100 / totalAll) + '%' : '0%';
                    cards[0].textContent = String(s.totalToday || 0);
                    cards[1].textContent = String(s.inFlight || 0);
                    cards[2].textContent = succRate;
                    cards[3].textContent = String(s.totalFailOrTimeout || 0);
                }

                var allCmds = data.commands || [];
                var totalRecords = allCmds.length;
                totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
                if (currentPage > totalPages) currentPage = totalPages;
                var startIdx = (currentPage - 1) * pageSize;
                var cmds = allCmds.slice(startIdx, startIdx + pageSize);

                var tbody = document.querySelector('#trackingCmdTable tbody');
                var countBadge = document.querySelector('.hes-table-card .hes-badge-count');
                if (countBadge) countBadge.textContent = totalRecords + ' lệnh hiển thị / ' + (s.totalAll || totalRecords) + ' tổng';

                if (tbody) {
                    if (cmds.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;color:#94A3B8;padding:24px;">Không có lệnh điều khiển nào khớp bộ lọc.</td></tr>';
                        hideDetail();
                    } else {
                        tbody.innerHTML = cmds.map(function (c, i) {
                            var target = c.maDen || c.maTuyen || c.maTu;
                            var dim = c.mucSang !== null && c.mucSang !== undefined ? c.mucSang + ' %' : (c.hanhDong === 'BAT' ? '100 %' : '0 %');
                            var isSel = selectedCmdId !== null && c.maLenh === selectedCmdId;
                            return '<tr class="' + (isSel ? 'selected-row' : '') + ' js-cmd-row" data-idx="' + i + '">' +
                                '<td style="text-align:center;font-weight:600;">' + (startIdx + i + 1) + '</td>' +
                                '<td class="hes-col-code" style="color:#2563EB;">#' + esc(c.maLenh) + '</td>' +
                                '<td><strong>' + esc(target) + '</strong> <span style="font-size:11px;color:#64748B;">(' + esc(c.ownerMaTu) + ')</span></td>' +
                                '<td style="text-align:center;">' + actionBadgeHtml(c.hanhDong) + '</td>' +
                                '<td style="text-align:center;"><strong>' + esc(dim) + '</strong></td>' +
                                '<td>' + (Number(c.nguonLenh) === 2 ? 'Lịch vận hành' : 'Thủ công (' + esc(c.nguoiThucHien) + ')') + '</td>' +
                                '<td style="text-align:center;">' + statusBadgeHtml(Number(c.trangThaiLenh)) + '</td>' +
                                '<td style="text-align:center;">' + esc(fmtTime(c.thoiGianTao)) + '</td>' +
                                '<td style="text-align:center;">' + esc(c.thoiGianGui ? fmtTime(c.thoiGianGui) : '--') + '</td>' +
                                '<td>' + esc(c.thoiGianPhanHoi ? fmtTime(c.thoiGianPhanHoi) : (c.noiDungPhanHoi || '--')) + '</td>' +
                                '<td style="text-align:center;"><button type="button" class="hes-btn-view-text">Xem</button></td>' +
                                '</tr>';
                        }).join('');

                        tbody.querySelectorAll('.js-cmd-row').forEach(function (tr) {
                            var cmd = cmds[Number(tr.getAttribute('data-idx'))];
                            tr.addEventListener('click', function () { bindDetail(cmd, tr); });
                        });

                        if (selectedCmdId !== null) {
                            var activeCmd = cmds.find(function (c) { return c.maLenh === selectedCmdId; });
                            if (activeCmd) {
                                var activeTr = tbody.querySelector('.selected-row');
                                bindDetail(activeCmd, activeTr);
                            } else {
                                hideDetail();
                            }
                        } else {
                            hideDetail();
                        }
                    }
                }

                renderScadaPagination({
                    pagContainerId: 'trackingPagination',
                    footerInfoId: 'trackingFooterInfo',
                    curPage: currentPage,
                    totalPages: totalPages,
                    totalRecords: totalRecords,
                    pageSize: pageSize,
                    isFollowingLatest: currentPage === 1,
                    unitLabel: 'Lệnh',
                    sourceLabel: 'lệnh trong dbo.LenhDieuKhien'
                });
            }).catch(function (err) {
                console.error('Tracking load error:', err);
            });
        }

        var trackPag = document.getElementById('trackingPagination');
        if (trackPag) {
            trackPag.addEventListener('click', function (e) {
                var btn = e.target.closest('button[data-page]');
                if (!btn || btn.hasAttribute('disabled')) return;
                var p = parseInt(btn.getAttribute('data-page'), 10);
                if (isNaN(p) || p < 1 || p > totalPages) return;
                currentPage = p;
                selectedCmdId = null;
                refresh();
            });
        }

        window.closeCommandDetail = hideDetail;
        window.applySearchFilter = function () { currentPage = 1; selectedCmdId = null; refresh(); };
        window.resetSearchFilter = function () {
            if (document.getElementById('filterDeviceCode')) document.getElementById('filterDeviceCode').value = '';
            if (document.getElementById('filterAction')) document.getElementById('filterAction').value = '';
            if (document.getElementById('filterStatus')) document.getElementById('filterStatus').value = '';
            currentPage = 1;
            selectedCmdId = null;
            refresh();
        };

        refresh();
        setInterval(refresh, 2500);
    }

    // =========================================================================
    // 5. GIÁM SÁT TRUYỀN NHẬN DỮ LIỆU (UcTruyenNhanDuLieu.aspx)
    // =========================================================================
    function initCommStreamPage() {
        var dirFilter = 'ALL';
        var typeFilter = 'ALL';
        var selectedSeq = null;
        var currentPage = null;
        var isFollowingLatest = true;
        var totalPages = 1;
        var totalRecords = 0;
        var pageSize = 10;
        var isPaused = false;
        var lastRawJson = '';
        var toolbarEl = document.getElementById('commFilterToolbar');
        var queryMaTu = (new URLSearchParams(window.location.search).get('maTu') || '').trim();
        var attrMaTu = (toolbarEl ? (toolbarEl.getAttribute('data-initial-matu') || '') : '').trim();
        var storedMaTu = '';
        try {
            storedMaTu = (sessionStorage.getItem('hes_comm_filter_tu') || '').trim();
            sessionStorage.removeItem('hes_comm_filter_tu');
        } catch (err) { }
        var selectedMaTuFilter = queryMaTu || attrMaTu || storedMaTu;

        var initialSelCab = document.getElementById('selectTuDieuKhien');
        if (initialSelCab && selectedMaTuFilter) {
            initialSelCab.innerHTML = '<option value="ALL">Tất cả các tủ</option>' +
                '<option value="' + esc(selectedMaTuFilter) + '">' + esc(selectedMaTuFilter) + ' (Đang lọc...)</option>';
            initialSelCab.value = selectedMaTuFilter;
        }

        function renderParsedPayload(f) {
            var parsedStatusEl = document.getElementById('commParsedStatus');
            var parsedHeaderEl = document.getElementById('commParsedHeader');
            var parsedTimeEl = document.getElementById('commParsedTime');
            var parsedBodyEl = document.getElementById('commParsedBody');
            if (!parsedBodyEl) return;

            var cabLabel = (f.maTu || '--') + (f.maIMEI ? ' (' + f.maIMEI + ')' : '');
            if (parsedHeaderEl) parsedHeaderEl.innerHTML = 'TỦ CHIẾU SÁNG: <strong>' + esc(cabLabel) + '</strong>';
            if (parsedTimeEl) parsedTimeEl.textContent = (f.direction === 'TX' ? 'TX • ' : 'RX • ') + (f.frameType || '--') + ' • ' + (f.timestampLocalText || '--');

            var fType = String(f.frameType || '').toUpperCase();
            if (fType === 'DECRYPT_ERR' || fType === 'REPLAY_ERR') {
                if (parsedStatusEl) {
                    parsedStatusEl.textContent = f.cryptoStatus || 'Giải mã AES-256-GCM thất bại';
                    parsedStatusEl.style.color = '#DC2626';
                }
                parsedBodyEl.innerHTML = '<div style="padding:14px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#B91C1C;font-size:12.5px;"><strong>Chặn gói tin không hợp lệ:</strong> ' + esc(f.summary || 'Sai khóa AES-256-GCM hoặc gói tin bị giả mạo.') + '</div>';
                return;
            }

            var parsed = null;
            var payloadToParse = (f.decryptedJson && String(f.decryptedJson).trim()) ? f.decryptedJson : f.rawJson;
            try {
                parsed = JSON.parse(payloadToParse || '{}');
            } catch (e) {
                if (parsedStatusEl) {
                    parsedStatusEl.textContent = 'Lỗi đọc JSON';
                    parsedStatusEl.style.color = '#DC2626';
                }
                parsedBodyEl.innerHTML = '<div style="padding:14px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#B91C1C;font-size:12.5px;">Gói tin không đúng định dạng JSON hợp lệ.</div>';
                return;
            }

            if (parsedStatusEl) {
                var secBadge = f.cryptoStatus ? (' (' + f.cryptoStatus + ')') : '';
                parsedStatusEl.textContent = (f.direction === 'TX' ? 'HES đã mã hóa & phát xuống tủ' : 'Giải mã thành công') + secBadge;
                parsedStatusEl.style.color = f.direction === 'TX' ? '#4F46E5' : '#10B981';
            }

            fType = String(f.frameType || parsed.type || '').toUpperCase();

            if (fType === 'TELEMETRY' && parsed.tu) {
                var tu = parsed.tu;
                var tuyenList = Array.isArray(parsed.tuyen) ? parsed.tuyen : [];
                var denList = Array.isArray(parsed.den) ? parsed.den : [];
                var tuPowerText = tu.nguonChinh === true
                    ? 'Điện lưới (1,0)'
                    : (Number(tu.nguonPhu) === 2 ? 'Ắc quy sắp cạn (0,2)' : (tu.nguonChinh === false ? 'Ắc quy (0,1)' : (tu.trangThaiNguon || '--')));

                var html = '<div class="hes-parsed-block">' +
                    '<div class="hes-parsed-block-title-row">' +
                        '<span class="hes-parsed-block-title">1. THÔNG SỐ ĐIỆN TỦ (' + esc(tuPowerText) + ')</span>' +
                        '<span class="hes-parsed-cosphi">E = ' + num(tu.dienNang, 3) + ' kWh</span>' +
                    '</div>' +
                    '<div class="hes-parsed-3phase-grid">' +
                        '<div class="hes-parsed-phase-item"><div class="hes-parsed-phase-name">PHA A</div><div class="hes-parsed-phase-values"><span class="hes-parsed-volt">' + num(tu.dienApPha1, 1) + ' V</span><span class="hes-parsed-amp">' + num(tu.dongDienPha1, 2) + ' A</span></div></div>' +
                        '<div class="hes-parsed-phase-item"><div class="hes-parsed-phase-name">PHA B</div><div class="hes-parsed-phase-values"><span class="hes-parsed-volt">' + num(tu.dienApPha2, 1) + ' V</span><span class="hes-parsed-amp">' + num(tu.dongDienPha2, 2) + ' A</span></div></div>' +
                        '<div class="hes-parsed-phase-item"><div class="hes-parsed-phase-name">PHA C</div><div class="hes-parsed-phase-values"><span class="hes-parsed-volt">' + num(tu.dienApPha3, 1) + ' V</span><span class="hes-parsed-amp">' + num(tu.dongDienPha3, 2) + ' A</span></div></div>' +
                    '</div>' +
                    '<div class="hes-parsed-total-power"><span>Tổng công suất tải (P):</span><strong>' + num(tu.congSuat, 3) + ' kW</strong></div>' +
                    (tu.dienApAcQuy !== null && tu.dienApAcQuy !== undefined
                        ? '<div class="hes-parsed-total-power"><span>Ắc quy dự phòng (Ubat):</span><strong>' +
                            batteryHtml(batteryPercentFromVolts(tu.dienApAcQuy), tu.dienApAcQuy, true, null) + '</strong></div>'
                        : '') +
                '</div>';

                if (tuyenList.length > 0) {
                    html += '<div class="hes-parsed-block" style="margin-bottom:10px;">' +
                        '<div class="hes-parsed-block-title-row" style="margin-bottom:8px;"><span class="hes-parsed-block-title">2. TRẠNG THÁI TUYẾN (' + tuyenList.length + ')</span></div>' +
                        '<div class="hes-contactor-grid">' +
                        tuyenList.map(function (c) {
                            var st = Number(c.trangThaiHoatDong);
                            var cls = st === 1 ? 'on' : st === 2 ? 'badge-warn' : 'off';
                            var txt = st === 1 ? '&bull; HOẠT ĐỘNG (' + (c.mucSangHienTai || 0) + '%)' : st === 2 ? 'SỰ CỐ' : 'KHÔNG HOẠT ĐỘNG (0%)';
                            return '<div class="hes-contactor-item">' +
                                '<div class="hes-contactor-info"><div class="hes-contactor-title">' + esc(c.maTuyen) + '</div><div>Độ sáng: ' + (c.mucSangHienTai || 0) + '%</div></div>' +
                                '<span class="hes-contactor-badge ' + cls + '">' + txt + '</span>' +
                            '</div>';
                        }).join('') +
                        '</div></div>';
                }

                if (denList.length > 0) {
                    html += '<div class="hes-parsed-block" style="margin-bottom:0;">' +
                        '<div class="hes-parsed-block-title-row" style="margin-bottom:8px;"><span class="hes-parsed-block-title">3. ĐIỂM ĐÈN TRONG GÓI (' + denList.length + ')</span></div>' +
                        '<div class="hes-comm-kv-grid">' +
                        denList.map(function (d) {
                            var st = Number(d.trangThaiHoatDong);
                            var stText = st === 1 ? 'HOẠT ĐỘNG' : st === 2 ? 'SỰ CỐ' : 'KHÔNG HOẠT ĐỘNG';
                            return '<div class="hes-comm-kv-item"><span>' + esc(d.maDen) + ' (' + stText + ')</span><strong>' + (d.doSang || 0) + '% &bull; ' + num(d.congSuatThucTe, 1) + 'W &bull; ' + num(d.nhietDoLed, 1) + '&deg;C</strong></div>';
                        }).join('') +
                        '</div></div>';
                }

                parsedBodyEl.innerHTML = html;
                return;
            }

            if (fType === 'CMD') {
                parsedBodyEl.innerHTML = '<div class="hes-parsed-block" style="margin-bottom:0;">' +
                    '<div class="hes-parsed-block-title-row" style="margin-bottom:10px;"><span class="hes-parsed-block-title">LỆNH ĐIỀU KHIỂN GỬI XUỐNG TỦ</span></div>' +
                    '<div class="hes-comm-kv-grid">' +
                        '<div class="hes-comm-kv-item"><span>Mã lệnh</span><strong>#' + esc(parsed.maLenh || '--') + '</strong></div>' +
                        '<div class="hes-comm-kv-item"><span>Đối tượng</span><strong>' + esc((parsed.targetType || '') + ': ' + (parsed.targetCode || '')) + '</strong></div>' +
                        '<div class="hes-comm-kv-item"><span>Hành động</span><strong>' + esc(parsed.hanhDong || '--') + '</strong></div>' +
                        '<div class="hes-comm-kv-item"><span>Mức sáng (Dim)</span><strong>' + (parsed.mucSang !== undefined && parsed.mucSang !== null ? parsed.mucSang + '%' : 'Mặc định') + '</strong></div>' +
                    '</div></div>';
                return;
            }

            if (fType === 'ACK') {
                var ok = Boolean(parsed.success);
                parsedBodyEl.innerHTML = '<div class="hes-parsed-block" style="margin-bottom:0;">' +
                    '<div class="hes-parsed-block-title-row" style="margin-bottom:10px;"><span class="hes-parsed-block-title">PHẢN HỒI THỰC THI TỪ TỦ</span></div>' +
                    '<div class="hes-comm-kv-grid">' +
                        '<div class="hes-comm-kv-item"><span>Mã lệnh</span><strong>#' + esc(parsed.maLenh || '--') + '</strong></div>' +
                        '<div class="hes-comm-kv-item"><span>Kết quả</span><strong style="color:' + (ok ? '#15803D' : '#DC2626') + ';">' + (ok ? 'Thành công' : 'Thất bại') + '</strong></div>' +
                        '<div class="hes-comm-kv-item" style="grid-column:1 / -1;"><span>Thông điệp từ tủ</span><strong>' + esc(parsed.message || '--') + '</strong></div>' +
                    '</div></div>';
                return;
            }

            parsedBodyEl.innerHTML = '<div class="hes-parsed-block" style="margin-bottom:0;">' +
                '<div class="hes-parsed-block-title-row" style="margin-bottom:10px;"><span class="hes-parsed-block-title">THÔNG TIN KẾT NỐI (' + esc(fType || 'FRAME') + ')</span></div>' +
                '<div class="hes-comm-kv-grid">' +
                    '<div class="hes-comm-kv-item"><span>Mã tủ</span><strong>' + esc(f.maTu || parsed.maTu || '--') + '</strong></div>' +
                    '<div class="hes-comm-kv-item"><span>Mã IMEI</span><strong>' + esc(f.maIMEI || parsed.maIMEI || '--') + '</strong></div>' +
                    '<div class="hes-comm-kv-item" style="grid-column:1 / -1;"><span>Tóm tắt</span><strong>' + esc(f.summary || '--') + '</strong></div>' +
                '</div></div>';
        }

        function inspectFrame(f) {
            if (!f) return;
            selectedSeq = f.seq;

            var byteBadge = document.getElementById('commFrameByteBadge');
            var detType = document.getElementById('commDetailType');
            var detDev = document.getElementById('commDetailDevice');
            var detEp = document.getElementById('commDetailEndpoint');
            var jsonBox = document.getElementById('commRawJsonBox');

            if (byteBadge) byteBadge.textContent = (f.bytes || 0) + ' BYTES';
            if (detType) detType.textContent = (f.direction || '--') + ' / ' + (f.frameType || '--') + (f.topic ? ' • ' + f.topic : '');
            if (detDev) detDev.textContent = (f.maTu || '--') + (f.maIMEI ? ' (' + f.maIMEI + ')' : '');
            if (detEp) detEp.textContent = f.remoteEndPoint || '--';

            lastRawJson = f.rawJson || '';
            if (jsonBox) {
                try {
                    jsonBox.textContent = JSON.stringify(JSON.parse(lastRawJson), null, 2);
                } catch (e) {
                    jsonBox.textContent = lastRawJson;
                }
            }

            renderParsedPayload(f);
        }

        function refresh() {
            if (isPaused) return;

            var selCab = document.getElementById('selectTuDieuKhien');
            var selType = document.getElementById('selectLoaiGoi');
            var maTu = selectedMaTuFilter || ((selCab && selCab.value && selCab.value !== 'ALL') ? selCab.value : '');
            typeFilter = (selType && selType.value) ? selType.value : 'ALL';

            var params = { direction: dirFilter, type: typeFilter, maTu: maTu, pageSize: pageSize };
            if (!isFollowingLatest && currentPage !== null) {
                params.page = currentPage;
            }

            apiGet('frames', params).then(function (data) {
                renderSystemChrome(data.systemStatus);
                currentPage = data.page || 1;
                totalPages = data.totalPages || 1;
                totalRecords = data.totalRecords || 0;
                pageSize = data.pageSize || 10;
                if (currentPage >= totalPages) {
                    isFollowingLatest = true;
                }

                var cabs = data.cabinets || [];
                if (selCab && cabs.length > 0) {
                    var currentVal = selectedMaTuFilter || selCab.value || 'ALL';
                    var sig = cabs.map(function (c) { return c.maTu + ':' + c.trangThaiHoatDong; }).join('|');
                    if (selCab.getAttribute('data-sig') !== sig) {
                        selCab.setAttribute('data-sig', sig);
                        selCab.innerHTML = '<option value="ALL">Tất cả các tủ (' + cabs.length + ')</option>' +
                            cabs.map(function (c) {
                                var st = Number(c.trangThaiHoatDong) === 1 ? 'Online' : 'Offline';
                                return '<option value="' + esc(c.maTu) + '">' + esc(c.maTu + ' - ' + c.tenTu + ' [' + st + ']') + '</option>';
                            }).join('');
                    }
                    var matchedCab = currentVal === 'ALL'
                        ? null
                        : cabs.find(function (c) { return String(c.maTu || '').trim().toUpperCase() === currentVal.trim().toUpperCase(); });
                    var targetOptionVal = matchedCab ? matchedCab.maTu : 'ALL';
                    if (selCab.value !== targetOptionVal) {
                        selCab.value = targetOptionVal;
                    }
                    if (selectedMaTuFilter && matchedCab) {
                        selectedMaTuFilter = matchedCab.maTu;
                    }
                }

                var snap = data.snapshot || {};
                var sys = data.systemStatus || {};
                var frames = data.frames || [];

                var statRx = document.getElementById('statRxRate');
                var statTx = document.getElementById('statTxRate');
                var statBuf = document.getElementById('statBufferCount');
                var statPort = document.getElementById('statTcpPort');
                if (statRx) statRx.textContent = (snap.rxPerSec || 0) + ' gói/s';
                if (statTx) statTx.textContent = (snap.txPerSec || 0) + ' gói/s';
                if (statBuf) statBuf.textContent = (snap.bufferedCount || 0) + ' / ' + (snap.capacity || 4096);
                if (statPort) statPort.textContent = String(sys.tcpPort || 1883);

                var countBadge = document.getElementById('commFrameCountBadge');
                if (countBadge) countBadge.textContent = totalRecords + ' gói tin (Trang ' + currentPage + '/' + totalPages + ')';

                var tbody = document.querySelector('#commStreamTable tbody');
                if (!tbody) return;

                if (!data.hesOnline) {
                    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#DC2626;padding:24px;">SmartLight.HesService (Port 5088/1883) chưa chạy. Hãy khởi chạy SmartLight.HesService để thu nhận gói tin MQTT.</td></tr>';
                    renderScadaPagination({
                        pagContainerId: 'commPagination',
                        footerInfoId: 'commFooterInfo',
                        curPage: 1,
                        totalPages: 1,
                        totalRecords: 0,
                        pageSize: pageSize,
                        isFollowingLatest: true,
                        unitLabel: 'Gói tin',
                        sourceLabel: 'gói tin trong HES Buffer'
                    });
                    return;
                }

                if (frames.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94A3B8;padding:24px;">Chưa có gói tin nào khớp bộ lọc trên Port ' + (sys.tcpPort || 1883) + '.</td></tr>';
                } else {
                    tbody.innerHTML = frames.map(function (f, i) {
                        var isTx = f.direction === 'TX';
                        var upperType = String(f.frameType || '').toUpperCase();
                        var isErr = upperType === 'INVALID' || upperType === 'DECRYPT_ERR' || upperType === 'REPLAY_ERR';
                        var isSel = selectedSeq ? (f.seq === selectedSeq) : (i === 0);
                        var statusClass = isErr ? 'error' : (isTx ? 'sent' : 'valid');
                        var statusLabel = upperType === 'DECRYPT_ERR' ? 'Lỗi AES' : (upperType === 'REPLAY_ERR' ? 'Chặn Replay' : (isErr ? 'Lỗi JSON' : (isTx ? 'Đã mã hóa & gửi' : 'Đã giải mã')));
                        return '<tr class="' + (isSel ? 'hes-comm-row-selected ' : '') + (isErr ? 'hes-comm-row-error ' : '') + 'js-frame-row" data-idx="' + i + '">' +
                            '<td><strong>#' + esc(f.seq) + '</strong></td>' +
                            '<td style="font-family:Consolas,monospace;color:#334155;">' + esc(f.timestampLocalText) + '</td>' +
                            '<td><span class="hes-station-badge">' + esc(f.maTu || f.maIMEI || '--') + '</span></td>' +
                            '<td><span class="hes-dir-badge ' + (isTx ? 'tx' : 'rx') + '">' + (isTx ? '&uarr; TX' : '&darr; RX') + '</span></td>' +
                            '<td style="font-weight:700;">' + esc(f.frameType) + '</td>' +
                            '<td><span class="hes-status-badge ' + statusClass + '">' + statusLabel + '</span></td>' +
                            '<td style="font-family:Consolas,monospace;font-size:11.5px;">' + esc(f.summary) + '</td>' +
                            '<td style="text-align:center;"><button type="button" class="hes-btn-view-frame ' + (isSel ? 'active' : '') + '">Xem</button></td>' +
                            '</tr>';
                    }).join('');

                    tbody.querySelectorAll('.js-frame-row').forEach(function (tr) {
                        var f = frames[Number(tr.getAttribute('data-idx'))];
                        tr.addEventListener('click', function () {
                            tbody.querySelectorAll('tr').forEach(function (r) {
                                r.classList.remove('hes-comm-row-selected');
                                var b = r.querySelector('.hes-btn-view-frame');
                                if (b) b.classList.remove('active');
                            });
                            tr.classList.add('hes-comm-row-selected');
                            var curB = tr.querySelector('.hes-btn-view-frame');
                            if (curB) curB.classList.add('active');
                            inspectFrame(f);
                        });
                    });

                    var active = frames.find(function (f) { return f.seq === selectedSeq; }) || frames[0];
                    if (active) inspectFrame(active);
                }

                renderScadaPagination({
                    pagContainerId: 'commPagination',
                    footerInfoId: 'commFooterInfo',
                    curPage: currentPage,
                    totalPages: totalPages,
                    totalRecords: totalRecords,
                    pageSize: pageSize,
                    isFollowingLatest: isFollowingLatest,
                    unitLabel: 'Gói tin',
                    sourceLabel: 'gói tin trong HES Buffer'
                });
            }).catch(function (err) {
                console.error('Frames load error:', err);
            });
        }

        var commPagContainer = document.getElementById('commPagination');
        if (commPagContainer) {
            commPagContainer.addEventListener('click', function (e) {
                var btn = e.target.closest('button[data-page]');
                if (!btn || btn.hasAttribute('disabled')) return;
                var p = parseInt(btn.getAttribute('data-page'), 10);
                if (isNaN(p) || p < 1 || p > totalPages) return;
                currentPage = p;
                isFollowingLatest = (currentPage >= totalPages);
                selectedSeq = null;
                refresh();
            });
        }

        function resetAndRefresh() {
            currentPage = null;
            isFollowingLatest = true;
            selectedSeq = null;
            refresh();
        }

        document.querySelectorAll('#commDirTabs .hes-comm-dir-tab').forEach(function (tab) {
            tab.addEventListener('click', function () {
                document.querySelectorAll('#commDirTabs .hes-comm-dir-tab').forEach(function (t) { t.classList.remove('active'); });
                tab.classList.add('active');
                dirFilter = tab.getAttribute('data-dir') || 'ALL';
                resetAndRefresh();
            });
        });

        var selCabEl = document.getElementById('selectTuDieuKhien');
        if (selCabEl) selCabEl.addEventListener('change', function () {
            selectedMaTuFilter = (selCabEl.value && selCabEl.value !== 'ALL') ? selCabEl.value : '';
            resetAndRefresh();
        });

        var selTypeEl = document.getElementById('selectLoaiGoi');
        if (selTypeEl) selTypeEl.addEventListener('change', resetAndRefresh);

        var btnPause = document.getElementById('btnPauseScroll');
        if (btnPause) {
            btnPause.addEventListener('click', function () {
                isPaused = !isPaused;
                btnPause.style.backgroundColor = isPaused ? '#FEF2F2' : '';
                btnPause.style.color = isPaused ? '#DC2626' : '';
                btnPause.style.borderColor = isPaused ? '#FCA5A5' : '';
                var span = btnPause.querySelector('span');
                if (span) span.textContent = isPaused ? 'Tiếp tục' : 'Tạm dừng';
                if (!isPaused) refresh();
            });
        }

        var btnClear = document.getElementById('btnClearStream');
        if (btnClear) {
            btnClear.addEventListener('click', function () {
                selectedSeq = null;
                currentPage = null;
                isFollowingLatest = true;
                apiPost('clearFrames', {}).then(refresh);
            });
        }

        var btnRefresh = document.getElementById('btnRefreshStream');
        if (btnRefresh) {
            btnRefresh.addEventListener('click', function () {
                if (isPaused) {
                    isPaused = false;
                    if (btnPause) {
                        btnPause.style.backgroundColor = '';
                        btnPause.style.color = '';
                        btnPause.style.borderColor = '';
                        var span = btnPause.querySelector('span');
                        if (span) span.textContent = 'Tạm dừng';
                    }
                }
                refresh();
            });
        }

        var btnCopy = document.getElementById('btnCopyJson');
        if (btnCopy) {
            btnCopy.addEventListener('click', function () {
                if (!lastRawJson) return;
                navigator.clipboard.writeText(lastRawJson).then(function () {
                    btnCopy.textContent = 'Đã sao chép';
                    setTimeout(function () { btnCopy.textContent = 'Sao chép JSON'; }, 1500);
                });
            });
        }

        refresh();
        setInterval(refresh, 2000);
    }

    // =========================================================================
    // 6. CẢNH BÁO & NHẬT KÝ (UcCanhBao&NhatKy.aspx)
    // =========================================================================
    function initAlertsPage() {
        var selectedAlert = null;
        var currentPage = 1;
        var pageSize = 10;
        var totalPages = 1;

        function hideAlertDetail() {
            selectedAlert = null;
            var card = document.getElementById('alarmDetailCard');
            if (card) card.style.display = 'none';
            document.querySelectorAll('#alarmTable tbody tr').forEach(function (r) { r.classList.remove('selected-row'); });
        }

        function bindAlertDetail(a, trEl) {
            if (!a) {
                hideAlertDetail();
                return;
            }
            selectedAlert = a;
            document.querySelectorAll('#alarmTable tbody tr').forEach(function (r) { r.classList.remove('selected-row'); });
            if (trEl) trEl.classList.add('selected-row');

            var card = document.getElementById('alarmDetailCard');
            if (card) card.style.display = 'block';

            var target = a.maDen || a.maTuyen || a.maTu || 'SYS';
            var stNum = Number(a.trangThaiXuLy);
            var statusBadge = document.getElementById('detailAlarmStatusBadge');
            if (statusBadge) {
                statusBadge.textContent = stNum === 1 ? 'Đã xử lý' : 'Chưa xử lý';
                statusBadge.className = stNum === 1 ? 'badge-status-ack' : 'badge-status-waiting';
            }

            document.getElementById('detailAlarmCode').textContent = 'CB_' + a.maCanhBao;
            document.getElementById('detailNodeId').textContent = target;
            document.getElementById('valDetailUa').textContent = a.dienApPha1 !== null && a.dienApPha1 !== undefined ? num(a.dienApPha1, 1) + ' V' : '--';
            document.getElementById('valDetailUb').textContent = a.dienApPha2 !== null && a.dienApPha2 !== undefined ? num(a.dienApPha2, 1) + ' V' : '--';
            document.getElementById('valDetailUc').textContent = a.dienApPha3 !== null && a.dienApPha3 !== undefined ? num(a.dienApPha3, 1) + ' V' : '--';
            document.getElementById('valDetailIn').textContent = a.nhietDoLed !== null && a.nhietDoLed !== undefined ? (num(a.nhietDoLed, 1) + ' °C') : '--';
            document.getElementById('detailSubstationName').textContent = (a.tenTu || a.targetDisplay || 'Hệ thống') + ' (' + target + ')';

            var elOccurred = document.getElementById('detailOccurredAt');
            var elContent = document.getElementById('detailContent');
            if (elOccurred) elOccurred.textContent = fmtDateTime(a.thoiGianPhatSinh);
            if (elContent) elContent.textContent = a.noiDung || '--';

            document.getElementById('detailSim').textContent = a.ghiChuXuLy || 'Chưa có ghi chú xử lý';
            document.getElementById('detailEta').textContent = a.thoiGianXuLy ? ('Đã xử lý lúc ' + fmtDateTime(a.thoiGianXuLy)) : 'Chưa hoàn tất';
        }

        function refresh() {
            var lvlSel = document.getElementById('filterAlertLevel');
            var devInp = document.getElementById('filterAlertDevice');
            var stSel = document.getElementById('filterAlertStatus');
            var lvlRaw = lvlSel ? lvlSel.value : '';
            var stRaw = stSel ? stSel.value : '';
            var lvlMap = { 'NGHIÊM TRỌNG': '3', 'CẢNH BÁO': '2', 'THÔNG TIN': '1' };
            var stMap = { 'Chưa xử lý': '0', 'Chờ xác nhận': '0', 'Đã xử lý': '1', 'Đã xác nhận': '1', 'Hoàn tất': '1' };
            var mucDo = lvlMap[lvlRaw] !== undefined ? lvlMap[lvlRaw] : lvlRaw;
            var kw = devInp ? devInp.value.trim() : '';
            var st = stMap[stRaw] !== undefined ? stMap[stRaw] : stRaw;

            apiGet('alerts', { mucDo: mucDo, keyword: kw, trangThai: st, page: currentPage, pageSize: pageSize }).then(function (data) {
                renderSystemChrome(data.systemStatus);
                var k = data.kpi || {};
                var cards = document.querySelectorAll('.hes-tracking-kpi-card .hes-kpi-big-num');
                if (cards.length >= 4) {
                    cards[0].textContent = String(k.criticalOpen || 0);
                    cards[1].textContent = String(k.warnInfoOpen || 0);
                    cards[2].textContent = String(k.resolvedToday || 0);
                    cards[3].textContent = String(k.totalAll || 0);
                }

                var totalFiltered = Number(data.totalFiltered || 0);
                totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
                if (currentPage > totalPages) currentPage = totalPages;

                var recBadge = document.getElementById('alarmRecordCountBadge');
                var elCrit = document.getElementById('alarmCountCrit');
                var elWarn = document.getElementById('alarmCountWarn');
                var elInfo = document.getElementById('alarmCountInfo');
                if (recBadge) recBadge.textContent = totalFiltered + ' cảnh báo';
                if (elCrit) elCrit.textContent = String(k.totalCritical || 0);
                if (elWarn) elWarn.textContent = String(k.totalWarn || 0);
                if (elInfo) elInfo.textContent = String(k.totalInfo || 0);

                var alerts = data.alerts || [];
                var tbody = document.querySelector('#alarmTable tbody');
                var startIdx = (currentPage - 1) * pageSize;
                if (tbody) {
                    if (alerts.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94A3B8;padding:24px;">Không có cảnh báo nào phù hợp.</td></tr>';
                        hideAlertDetail();
                    } else {
                        tbody.innerHTML = alerts.map(function (a, i) {
                            var target = a.maDen || a.maTuyen || a.maTu || 'Hệ thống';
                            var sevHtml = Number(a.mucDo) === 3 ? '<span class="badge-sev-crit">NGHIÊM TRỌNG</span>'
                                : (Number(a.mucDo) === 2 ? '<span class="badge-sev-warn">&bull; CẢNH BÁO</span>' : '<span class="badge-sev-info">&bull; THÔNG TIN</span>');
                            var stNum = Number(a.trangThaiXuLy);
                            var stHtml = stNum === 1
                                ? '<span class="badge-status-ack" style="background-color:#ECFDF5;color:#059669;">Đã xử lý</span>'
                                : '<span class="badge-status-waiting">Chưa xử lý</span>';
                            var isSel = selectedAlert !== null && a.maCanhBao === selectedAlert.maCanhBao;
                            return '<tr class="' + (isSel ? 'selected-row' : '') + ' js-alert-row" data-idx="' + i + '">' +
                                '<td style="text-align:center;font-weight:600;">' + (startIdx + i + 1) + '</td>' +
                                '<td><div style="font-weight:700;">' + esc(fmtTime(a.thoiGianPhatSinh)) + '</div><div style="font-size:11px;color:#64748B;">' + esc(fmtDateTime(a.thoiGianPhatSinh).split(' ')[1] || '') + '</div></td>' +
                                '<td class="hes-col-code" style="color:#2563EB;">CB_' + esc(a.maCanhBao) + '</td>' +
                                '<td style="text-align:center;">' + sevHtml + '</td>' +
                                '<td><div style="font-weight:700;">' + esc(target) + '</div><div style="font-size:11px;color:#64748B;">' + esc(a.targetDisplay) + '</div></td>' +
                                '<td><div style="font-weight:600;">' + esc(a.noiDung) + '</div><div style="font-size:11.5px;color:#64748B;">' + esc(a.ghiChuXuLy) + '</div></td>' +
                                '<td style="text-align:center;">' + stHtml + '</td>' +
                                '<td style="text-align:center;"><button type="button" class="hes-btn-action-fix js-ack-one" data-id="' + esc(a.maCanhBao) + '">Xác nhận</button></td>' +
                                '</tr>';
                        }).join('');

                        tbody.querySelectorAll('.js-alert-row').forEach(function (tr) {
                            var a = alerts[Number(tr.getAttribute('data-idx'))];
                            tr.addEventListener('click', function () { bindAlertDetail(a, tr); });
                        });

                        tbody.querySelectorAll('.js-ack-one').forEach(function (btn) {
                            btn.addEventListener('click', function (e) {
                                e.stopPropagation();
                                apiPost('ackalert', { maCanhBao: Number(btn.getAttribute('data-id')), trangThaiXuLy: 1, ghiChu: 'Đã xác nhận xử lý từ HES SCADA' })
                                    .then(refresh);
                            });
                        });

                        if (selectedAlert !== null) {
                            var active = alerts.find(function (a) { return a.maCanhBao === selectedAlert.maCanhBao; });
                            if (active) {
                                var activeTr = tbody.querySelector('.selected-row');
                                bindAlertDetail(active, activeTr);
                            } else {
                                hideAlertDetail();
                            }
                        } else {
                            hideAlertDetail();
                        }
                    }
                }

                renderScadaPagination({
                    pagContainerId: 'alarmPagination',
                    footerInfoId: 'alarmFooterInfo',
                    curPage: currentPage,
                    totalPages: totalPages,
                    totalRecords: totalFiltered,
                    pageSize: pageSize,
                    isFollowingLatest: currentPage === 1,
                    unitLabel: 'Cảnh báo',
                    sourceLabel: 'cảnh báo trong dbo.CanhBao'
                });
            }).catch(function (err) {
                console.error('Alerts load error:', err);
            });
        }

        var alarmPag = document.getElementById('alarmPagination');
        if (alarmPag) {
            alarmPag.addEventListener('click', function (e) {
                var btn = e.target.closest('button[data-page]');
                if (!btn || btn.hasAttribute('disabled')) return;
                var p = parseInt(btn.getAttribute('data-page'), 10);
                if (isNaN(p) || p < 1 || p > totalPages) return;
                currentPage = p;
                selectedAlert = null;
                refresh();
            });
        }

        var currentCatalogGroup = 'critical';
        var ALERT_CATALOG = {
            critical: {
                title: 'DANH SÁCH CÁC LỖI CẢNH BÁO NGHIÊM TRỌNG (MỨC ĐỘ 3 - PRIORITY 1)',
                desc: 'Các sự cố làm gián đoạn cấp điện, mất an toàn thiết bị hoặc hư hỏng phần cứng cần xử lý ngay lập tức:',
                filterValue: 'NGHIÊM TRỌNG',
                items: [
                    'Mất nguồn điện AC ngõ vào tại tủ chiếu sáng (điện áp cả 3 pha bằng 0 V)',
                    'Đứt dây cáp nguồn hoặc ngắn mạch gây tác động ngắt cầu dao bảo vệ (CB)',
                    'Mất pha nguồn cấp điện tại tủ (điện áp pha A, pha B hoặc pha C giảm về 0 V)',
                    'Nhiệt độ chip LED hoặc bộ nguồn Driver vượt ngưỡng an toàn 75 độ C',
                    'Điểm đèn bị hỏng hở mạch (đèn đang ở trạng thái bật nhưng công suất bằng 0 W và dòng điện bằng 0 A)',
                    'Rò rỉ điện tiếp địa hoặc quá dòng điện vượt ngưỡng chịu tải bảo vệ của tủ'
                ]
            },
            warning: {
                title: 'DANH SÁCH CÁC LỖI CẢNH BÁO VỪA VÀ NHẸ (MỨC ĐỘ 2 VÀ 1 - PRIORITY 2)',
                desc: 'Các cảnh báo bất thường về truyền thông, chất lượng điện năng hoặc sự kiện vận hành cần kiểm tra:',
                filterValue: 'CẢNH BÁO',
                items: [
                    'Tủ chiếu sáng mất kết nối truyền thông TCP với máy chủ HES vượt quá 5 phút',
                    'Thiết bị không phản hồi xác nhận thực thi lệnh điều khiển sau 30 giây (quá hạn Timeout)',
                    'Sụt áp lưới điện dưới 185 V hoặc quá áp vượt 245 V trong lúc tủ đang bật nguồn',
                    'Mất cân bằng tải giữa 3 pha vượt mức cho phép trên 5 phần trăm',
                    'Tủ phản hồi thực thi lệnh điều khiển thất bại do lỗi đóng cắt hoặc mất đồng bộ trạng thái',
                    'Thông báo nhật ký thực thi lịch vận hành tự động và đồng bộ trạng thái thiết bị'
                ]
            }
        };

        window.openAlertCatalogModal = function (group) {
            currentCatalogGroup = group === 'warning' ? 'warning' : 'critical';
            var info = ALERT_CATALOG[currentCatalogGroup];
            var backdrop = document.getElementById('alertCatalogModalBackdrop');
            var titleEl = document.getElementById('catalogModalTitle');
            var descEl = document.getElementById('catalogModalDesc');
            var listEl = document.getElementById('catalogModalList');
            if (titleEl) titleEl.textContent = info.title;
            if (descEl) descEl.textContent = info.desc;
            if (listEl) {
                listEl.innerHTML = info.items.map(function (txt) {
                    return '<li>' + esc(txt) + '</li>';
                }).join('');
            }
            if (backdrop) backdrop.classList.add('open');
        };

        window.closeAlertCatalogModal = function () {
            var backdrop = document.getElementById('alertCatalogModalBackdrop');
            if (backdrop) backdrop.classList.remove('open');
        };

        window.filterByCatalogSeverity = function () {
            var info = ALERT_CATALOG[currentCatalogGroup];
            var lvlSel = document.getElementById('filterAlertLevel');
            if (lvlSel && info) lvlSel.value = info.filterValue;
            window.closeAlertCatalogModal();
            currentPage = 1;
            selectedAlert = null;
            refresh();
        };

        window.closeAlertDetail = hideAlertDetail;
        window.applyAlertFilter = function () { currentPage = 1; selectedAlert = null; refresh(); };
        window.refreshAlerts = refresh;
        window.ackAllAlerts = function () {
            if (!confirm('Xác nhận tất cả cảnh báo đang mở?')) return;
            apiPost('ackallalerts', {}).then(function (r) {
                alert('Đã xác nhận ' + (r.updated || 0) + ' cảnh báo!');
                refresh();
            });
        };
        window.saveAuditLog = function () {
            if (!selectedAlert) {
                alert('Vui lòng chọn 1 cảnh báo trong bảng trước!');
                return;
            }
            var statusVal = document.getElementById('auditActionSelect') ? Number(document.getElementById('auditActionSelect').value) : 2;
            var note = document.getElementById('auditNotes') ? document.getElementById('auditNotes').value.trim() : '';
            if (!note) {
                alert('Vui lòng nhập ghi chú xử lý!');
                return;
            }
            apiPost('ackalert', { maCanhBao: selectedAlert.maCanhBao, trangThaiXuLy: statusVal, ghiChu: note }).then(function () {
                document.getElementById('auditNotes').value = '';
                alert('Đã lưu xử lý vào dbo.CanhBao!');
                refresh();
            });
        };

        refresh();
        setInterval(refresh, 4000);
    }

    document.addEventListener('DOMContentLoaded', function () {
        if (document.getElementById('hesCabinetTable')) {
            initOverviewPage();
        } else if (document.getElementById('hesLogTable')) {
            initTelemetryPage();
        } else if (document.getElementById('deviceTreeRoot')) {
            initControlPage();
        } else if (document.getElementById('trackingCmdTable')) {
            initTrackingPage();
        } else if (document.getElementById('commStreamTable')) {
            initCommStreamPage();
        } else if (document.getElementById('alarmTable')) {
            initAlertsPage();
        } else {
            apiGet('status').then(renderSystemChrome);
        }
    });
})();
