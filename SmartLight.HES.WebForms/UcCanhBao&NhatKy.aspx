<%@ Page Title="Cảnh báo & Nhật ký hệ thống" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="UcCanhBao&NhatKy.aspx.cs" Inherits="SmartLight.HES.WebForms.UcCanhBao_NhatKy" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <!-- ==========================================================================
         A. THANH TIÊU ĐỀ TRANG CẢNH BÁO & NHẬT KÝ
         ========================================================================== -->
    <div class="hes-dash-header" style="margin-bottom: 18px;">
        <div class="hes-dash-title-group">
            <div class="hes-alarm-icon-box">
                <svg viewBox="0 0 24 24">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
            </div>
            <div>
                <h1 class="hes-dash-title" style="font-size: 17px; text-transform: uppercase;">CẢNH BÁO &amp; NHẬT KÝ HỆ THỐNG</h1>
            </div>
        </div>

        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <!-- Xuất Excel / PDF -->
            <button type="button" class="hes-btn-filter" onclick="alert('Đang trích xuất toàn bộ dữ liệu cảnh báo ra file Excel / PDF...')">
                <svg viewBox="0 0 24 24">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="7 10 12 15 17 10"></polyline>
                    <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
                <span>Xuất Excel / PDF</span>
            </button>

            <!-- Xác nhận tất cả (Ack All) -->
            <button type="button" class="hes-btn-ack-all" onclick="ackAllAlerts()">
                <svg viewBox="0 0 24 24">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>Xác nhận tất cả (Ack All)</span>
            </button>

            <!-- Làm mới (Refresh) -->
            <button type="button" class="hes-btn-refresh" onclick="refreshAlerts()">
                <svg viewBox="0 0 24 24">
                    <polyline points="23 4 23 10 17 10"></polyline>
                    <polyline points="1 20 1 14 7 14"></polyline>
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                </svg>
                <span>Làm mới (Refresh)</span>
            </button>
        </div>
    </div>

    <!-- ==========================================================================
         B. HÀNG 1: BỐN CARD THỐNG KÊ CẢNH BÁO (KPI CARDS)
         ========================================================================== -->
    <div class="hes-tracking-kpi-grid">
        <!-- Card 1: CẢNH BÁO NGHIÊM TRỌNG -->
        <div class="hes-tracking-kpi-card kpi-accent-red" onclick="openAlertCatalogModal('critical')" style="cursor: pointer;" title="Bấm để xem danh sách các lỗi nghiêm trọng">
            <div>
                <div class="hes-kpi-title">CẢNH BÁO NGHIÊM TRỌNG</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">0</span>
                        <span class="hes-kpi-badge badge-kpi-red">Chưa xử lý</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Card 2: CẢNH BÁO VỪA & NHẸ -->
        <div class="hes-tracking-kpi-card kpi-accent-blue" onclick="openAlertCatalogModal('warning')" style="cursor: pointer;" title="Bấm để xem danh sách các cảnh báo vừa và nhẹ">
            <div>
                <div class="hes-kpi-title">CẢNH BÁO VỪA &amp; NHẸ</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">0</span>
                        <span class="hes-kpi-badge badge-kpi-blue">Cần kiểm tra</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Card 3: ĐÃ KHẮC PHỤC / XÁC NHẬN -->
        <div class="hes-tracking-kpi-card kpi-accent-green">
            <div>
                <div class="hes-kpi-title">ĐÃ KHẮC PHỤC / XÁC NHẬN</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">0</span>
                        <span class="hes-kpi-badge badge-kpi-green">Hôm nay</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Card 4: TỔNG SỰ KIỆN GHI NHẬN -->
        <div class="hes-tracking-kpi-card" style="border-left: 4px solid #2563EB;">
            <div>
                <div class="hes-kpi-title">TỔNG SỰ KIỆN GHI NHẬN</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">0</span>
                        <span class="hes-kpi-badge badge-kpi-blue">24h qua</span>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- ==========================================================================
         C. HÀNG 2: BỘ LỌC DỮ LIỆU & TRUY VẤN CẢNH BÁO
         ========================================================================== -->
    <div class="hes-filter-builder-card">
        <div class="hes-filter-builder-header">
            <div class="hes-filter-builder-title">
                <svg viewBox="0 0 24 24">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
                </svg>
                <span>BỘ LỌC DỮ LIỆU &amp; TRUY VẤN CẢNH BÁO</span>
            </div>
        </div>

        <div class="hes-filter-grid" style="grid-template-columns: 1.2fr 1.2fr 1.2fr 1.1fr 1.1fr auto;">
            <!-- 1. Mức độ cảnh báo -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Mức độ cảnh báo</label>
                <select class="hes-filter-select" id="filterAlertLevel">
                    <option value="">Tất cả mức độ</option>
                    <option value="NGHIÊM TRỌNG">Nghiêm trọng (Critical)</option>
                    <option value="CẢNH BÁO">Cảnh báo (Warning)</option>
                    <option value="THÔNG TIN">Thông tin (Info)</option>
                </select>
            </div>

            <!-- 2. Nhóm thiết bị -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Nhóm thiết bị</label>
                <select class="hes-filter-select" id="filterAlertDevice" onchange="if(window.applyAlertFilter) window.applyAlertFilter();">
                    <option value="">Tất cả thiết bị</option>
                    <option value="TC">Tủ điều khiển (TC-*)</option>
                    <option value="TCS">Tuyến chiếu sáng (TCS-*)</option>
                    <option value="DEN">Điểm đèn (DEN-*)</option>
                </select>
            </div>

            <!-- 3. Trạng thái xử lý -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Trạng thái xử lý</label>
                <select class="hes-filter-select" id="filterAlertStatus">
                    <option value="">Tất cả trạng thái</option>
                    <option value="Chờ xác nhận">Chờ xác nhận</option>
                    <option value="Đang xử lý">Đang xử lý</option>
                    <option value="Đã xác nhận">Đã xác nhận</option>
                    <option value="Hoàn tất">Hoàn tất</option>
                </select>
            </div>

            <!-- 4. Từ thời điểm -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Từ thời điểm</label>
                <input type="text" class="hes-filter-input" value="24/10/2024 00:00" />
            </div>

            <!-- 5. Đến thời điểm -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Đến thời điểm</label>
                <input type="text" class="hes-filter-input" value="24/10/2024 23:59" />
            </div>

            <!-- Nút Truy vấn -->
            <button type="button" class="hes-btn-filter-search" onclick="applyAlertFilter()">
                <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <span>Truy vấn</span>
            </button>
        </div>
    </div>

    <!-- ==========================================================================
         D. HÀNG 3: BẢNG DANH SÁCH CHI TIẾT CẢNH BÁO
         ========================================================================== -->
    <div class="hes-table-card">
        <div class="hes-table-toolbar">
            <div class="hes-table-title-group">
                <h3 class="hes-card-title" style="font-size: 14px;">DANH SÁCH CHI TIẾT CẢNH BÁO</h3>
                <span class="hes-badge-primary-top" id="alarmRecordCountBadge" style="background-color: #2563EB; color: #FFFFFF; border: none;">0 cảnh báo</span>
            </div>
            <div style="display: flex; align-items: center; gap: 14px; font-size: 12px; font-weight: 600;">
                <span style="display: inline-flex; align-items: center; gap: 4px; color: #DC2626;">
                    <span style="width: 7px; height: 7px; border-radius: 50%; background-color: #DC2626;"></span> Khẩn cấp (<span id="alarmCountCrit">0</span>)
                </span>
                <span style="display: inline-flex; align-items: center; gap: 4px; color: #2563EB;">
                    <span style="width: 7px; height: 7px; border-radius: 50%; background-color: #2563EB;"></span> Cảnh báo (<span id="alarmCountWarn">0</span>)
                </span>
                <span style="display: inline-flex; align-items: center; gap: 4px; color: #16A34A;">
                    <span style="width: 7px; height: 7px; border-radius: 50%; background-color: #16A34A;"></span> Thông tin (<span id="alarmCountInfo">0</span>)
                </span>
            </div>
        </div>

        <div class="hes-table-responsive" style="overflow-x: auto; width: 100%; -webkit-overflow-scrolling: touch;">
            <table class="hes-data-table hes-table-fit" id="alarmTable">
                <thead>
                    <tr>
                        <th style="width: 35px; text-align: center;">STT</th>
                        <th style="width: 95px;">THỜI GIAN</th>
                        <th style="width: 135px;">MÃ CẢNH BÁO</th>
                        <th style="width: 105px; text-align: center;">MỨC ĐỘ</th>
                        <th style="width: 150px;">THIẾT BỊ PHÁT SINH</th>
                        <th>THÔNG SỐ ĐO &amp; NGUYÊN NHÂN SỰ CỐ</th>
                        <th style="width: 105px; text-align: center;">TRẠNG THÁI</th>
                        <th style="width: 110px; text-align: center;">TÁC VỤ</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td colspan="8" style="text-align: center; color: #94A3B8; padding: 24px;">Đang tải danh sách cảnh báo từ dbSmartLight...</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div class="hes-table-footer-row">
            <div class="hes-footer-info" id="alarmFooterInfo">
                Đang đồng bộ danh sách cảnh báo...
            </div>
            <div class="hes-pagination" id="alarmPagination"></div>
        </div>
    </div>

    <!-- ==========================================================================
         E. HÀNG 4: CHI TIẾT CẢNH BÁO ĐANG CHỌN (CHỈ HIỆN KHI NGƯỜI DÙNG CHỌN 1 DÒNG)
         ========================================================================== -->
    <div class="hes-cmd-detail-card" id="alarmDetailCard" style="display: none;">
        <div class="hes-cmd-detail-header">
            <div class="hes-cmd-detail-title-group">
                <svg viewBox="0 0 24 24">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
                <h3 class="hes-cmd-detail-title">
                    CHI TIẾT CẢNH BÁO: <span class="badge-sev-crit" id="detailAlarmCode">--</span>
                    <span style="font-weight: 500; font-size: 12px; color: #64748B; margin-left: 6px;" id="detailNodeId">--</span>
                </h3>
            </div>
            <div style="display: flex; align-items: center; gap: 10px;">
                <span id="detailAlarmStatusBadge" class="badge-status-waiting">--</span>
                <button type="button" class="hes-btn-comm-action" onclick="closeAlertDetail()" style="padding: 4px 10px;">Đóng</button>
            </div>
        </div>

        <div class="hes-alarm-detail-grid">
            <!-- Cột trái: Thông tin sự cố & thông số đo gần nhất -->
            <div>
                <div class="hes-alarm-sub-card">
                    <div class="hes-alarm-sub-title">THÔNG TIN CẢNH BÁO</div>
                    <div class="hes-comm-kv-grid">
                        <div class="hes-comm-kv-item">
                            <span>Đối tượng / Tủ liên quan</span>
                            <strong id="detailSubstationName">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Thời gian phát sinh</span>
                            <strong id="detailOccurredAt">--</strong>
                        </div>
                        <div class="hes-comm-kv-item" style="grid-column: 1 / -1;">
                            <span>Nội dung cảnh báo</span>
                            <strong id="detailContent">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Trạng thái &amp; Thời gian xử lý</span>
                            <strong id="detailEta">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Ghi chú xử lý hiện tại</span>
                            <strong id="detailSim">--</strong>
                        </div>
                    </div>
                </div>

                <div class="hes-alarm-sub-card" style="margin-bottom: 0;">
                    <div class="hes-alarm-sub-title">THÔNG SỐ ĐO GẦN NHẤT TỪ THIẾT BỊ</div>
                    <div class="hes-comm-kv-grid">
                        <div class="hes-comm-kv-item">
                            <span>Điện áp Pha A (Ua)</span>
                            <strong id="valDetailUa">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Điện áp Pha B (Ub)</span>
                            <strong id="valDetailUb">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Điện áp Pha C (Uc)</span>
                            <strong id="valDetailUc">--</strong>
                        </div>
                        <div class="hes-comm-kv-item">
                            <span>Nhiệt độ LED</span>
                            <strong id="valDetailIn">--</strong>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Cột phải: Ghi nhận xử lý lưu dbo.CanhBao -->
            <div>
                <div class="hes-audit-form-box" style="margin-top: 0;">
                    <div class="hes-audit-form-title">CẬP NHẬT TRẠNG THÁI &amp; GHI CHÚ XỬ LÝ</div>

                    <div style="font-size: 11.5px; font-weight: 600; color: #475569; margin-bottom: 4px;">Trạng thái mới:</div>
                    <select class="hes-filter-select" id="auditActionSelect" style="margin-bottom: 10px;">
                        <option value="2">Đã xử lý (Hoàn tất)</option>
                        <option value="1">Đang xử lý</option>
                    </select>

                    <div style="font-size: 11.5px; font-weight: 600; color: #475569; margin-bottom: 4px;">Ghi chú xử lý:</div>
                    <textarea class="hes-audit-textarea" id="auditNotes" placeholder="Nhập ghi chú xử lý sự cố để lưu vào dbo.CanhBao..."></textarea>

                    <div class="hes-audit-footer-actions">
                        <span style="font-size: 11px; color: #64748B;">Lưu trực tiếp vào bảng <code>dbo.CanhBao</code></span>
                        <button type="button" class="hes-btn-save-audit" onclick="saveAuditLog()">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
                            <span>Lưu xử lý</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- ==========================================================================
         F. MODAL DANH SÁCH LỖI THEO MỨC ĐỘ (KHI CLICK VÀO THẺ NGHIÊM TRỌNG / VỪA & NHẸ)
         ========================================================================== -->
    <div class="hes-modal-backdrop" id="alertCatalogModalBackdrop" onclick="if (event.target === this) closeAlertCatalogModal()">
        <div class="hes-modal-dialog" style="max-width: 560px;">
            <div class="hes-modal-header">
                <svg viewBox="0 0 24 24" id="catalogModalIcon">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
                <h4 class="hes-modal-title" id="catalogModalTitle">DANH SÁCH CÁC LỖI</h4>
            </div>
            <div class="hes-modal-body">
                <div id="catalogModalDesc" style="margin-bottom: 10px; color: #475569; font-size: 13px;"></div>
                <ul id="catalogModalList" style="margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; color: #0F172A; font-size: 13px; line-height: 1.5;"></ul>
            </div>
            <div class="hes-modal-footer" style="display: flex; justify-content: flex-end; gap: 8px;">
                <button type="button" class="hes-btn-comm-action" onclick="filterByCatalogSeverity()">Lọc danh sách theo nhóm này</button>
                <button type="button" class="hes-btn-modal-confirm" onclick="closeAlertCatalogModal()">Đóng</button>
            </div>
        </div>
    </div>
</asp:Content>

