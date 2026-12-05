<%@ Page Title="Theo dõi tiến trình lệnh điều khiển" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="UcTheoDoiLenh.aspx.cs" Inherits="SmartLight.HES.WebForms.UcTheoDoiLenh" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <!-- ==========================================================================
         A. THANH TIÊU ĐỀ TRANG THEO DÕI LỆNH
         ========================================================================== -->
    <div class="hes-dash-header" style="margin-bottom: 18px;">
        <div class="hes-dash-title-group">
            <div class="hes-dash-icon-box" style="width: 36px; height: 36px;">
                <svg viewBox="0 0 24 24" style="width: 20px; height: 20px;">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                    <line x1="16" y1="13" x2="8" y2="13"></line>
                    <line x1="16" y1="17" x2="8" y2="17"></line>
                    <polyline points="10 9 9 9 8 9"></polyline>
                </svg>
            </div>
            <div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <h1 class="hes-dash-title" style="font-size: 17px; text-transform: uppercase;">THEO DÕI TIẾN TRÌNH LỆNH ĐIỀU KHIỂN</h1>
                </div>
            </div>
        </div>

        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <div class="hes-sync-badge" style="background-color: #ECFDF5; color: #059669; border: 1px solid #A7F3D0;">
                <span class="hes-status-dot-inline" style="background-color: #10B981;"></span>
                <span>Polling: 1000ms</span>
            </div>

            <button type="button" class="hes-btn-filter" onclick="alert('Đang xuất nhật ký lệnh điều khiển ra Excel...')">
                <svg viewBox="0 0 24 24">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="7 10 12 15 17 10"></polyline>
                    <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
                <span>Xuất Excel</span>
            </button>
        </div>
    </div>

    <!-- ==========================================================================
         B. HÀNG 1: BỐN CARD THỐNG KÊ LỆNH (KPI CARDS)
         ========================================================================== -->
    <div class="hes-tracking-kpi-grid">
        <!-- Card 1: LỆNH CHỜ GỬI -->
        <div class="hes-tracking-kpi-card kpi-accent-amber">
            <div>
                <div class="hes-kpi-title">LỆNH CHỜ GỬI</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">1</span>
                        <span class="hes-kpi-badge badge-kpi-gray">Hàng đợi TCP</span>
                    </div>
                </div>
            </div>
            <div class="hes-kpi-footer">Sẵn sàng xuất socket</div>
        </div>

        <!-- Card 2: LỆNH ĐÃ GỬI (CHỜ ACK) -->
        <div class="hes-tracking-kpi-card kpi-accent-blue">
            <div>
                <div class="hes-kpi-title">LỆNH ĐÃ GỬI (CHỜ ACK)</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">2</span>
                        <span class="hes-kpi-badge badge-kpi-blue">Socket In-flight</span>
                    </div>
                </div>
            </div>
            <div class="hes-kpi-footer">Chờ khung phản hồi</div>
        </div>

        <!-- Card 3: LỆNH THÀNH CÔNG -->
        <div class="hes-tracking-kpi-card kpi-accent-green">
            <div>
                <div class="hes-kpi-title">LỆNH THÀNH CÔNG</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">48</span>
                        <span class="hes-kpi-badge badge-kpi-green">94.1% Tỉ lệ</span>
                    </div>
                </div>
            </div>
            <div class="hes-kpi-footer">Khung ACK hợp lệ</div>
        </div>

        <!-- Card 4: THẤT BẠI / QUÁ HẠN -->
        <div class="hes-tracking-kpi-card kpi-accent-red">
            <div>
                <div class="hes-kpi-title">THẤT BẠI / QUÁ HẠN</div>
                <div class="hes-kpi-val-row">
                    <div class="hes-kpi-number-wrap">
                        <span class="hes-kpi-big-num">3</span>
                        <span class="hes-kpi-badge badge-kpi-red">Timeout &amp; NACK</span>
                    </div>
                </div>
            </div>
            <div class="hes-kpi-footer">Mất kết nối tủ hoặc lỗi</div>
        </div>
    </div>

    <!-- ==========================================================================
         C. HÀNG 2: BỘ LỌC TÌM KIẾM DỮ LIỆU LỆNH (SQL QUERY BUILDER)
         ========================================================================== -->
    <div class="hes-filter-builder-card">
        <div class="hes-filter-builder-header">
            <div class="hes-filter-builder-title">
                <svg viewBox="0 0 24 24">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
                </svg>
                <span>BỘ LỌC TÌM KIẾM DỮ LIỆU LỆNH (SQL QUERY BUILDER)</span>
            </div>
            <span style="font-size: 11px; color: #94A3B8; font-family: monospace;">HES_SESSION: 24-10-2024</span>
        </div>

        <div class="hes-filter-grid">
            <!-- 1. Mã thiết bị -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Mã thiết bị (TU_*, DD_*)</label>
                <input type="text" class="hes-filter-input" id="filterDeviceCode" placeholder="VD: TU_01, DD_01..." />
            </div>

            <!-- 2. Hành động -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Hành động</label>
                <select class="hes-filter-select" id="filterAction">
                    <option value="">Tất cả hành động</option>
                    <option value="BAT">BẬT ĐÈN (BAT)</option>
                    <option value="TAT">TẮT ĐÈN (TAT)</option>
                    <option value="DIM">DIMMING (DIM)</option>
                </select>
            </div>

            <!-- 3. Trạng thái lệnh -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Trạng thái lệnh</label>
                <select class="hes-filter-select" id="filterStatus">
                    <option value="">Tất cả trạng thái</option>
                    <option value="Thành công">Thành công (ACK)</option>
                    <option value="Đã gửi">Đã gửi / Chờ phản hồi</option>
                    <option value="Chờ gửi">Chờ gửi (Queue)</option>
                    <option value="Quá hạn">Quá hạn (Expired)</option>
                    <option value="Thất bại">Thất bại (Socket closed)</option>
                </select>
            </div>

            <!-- 4. Từ ngày -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Từ ngày</label>
                <input type="text" class="hes-filter-input" value="24/10/2024" />
            </div>

            <!-- 5. Đến ngày -->
            <div class="hes-filter-field">
                <label class="hes-filter-lbl">Đến ngày</label>
                <input type="text" class="hes-filter-input" value="24/10/2024" />
            </div>

            <!-- Nút Tìm kiếm -->
            <button type="button" class="hes-btn-filter-search" onclick="applySearchFilter()">
                <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <span>Tìm kiếm</span>
            </button>

            <!-- Nút Làm mới -->
            <button type="button" class="hes-btn-filter-reset" onclick="resetSearchFilter()">
                <svg viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
                <span>Làm mới</span>
            </button>
        </div>
    </div>

    <!-- ==========================================================================
         D. HÀNG 3: DANH SÁCH LỆNH ĐIỀU KHIỂN TCP
         ========================================================================== -->
    <div class="hes-table-card">
        <div class="hes-table-toolbar">
            <div class="hes-table-title-group">
                <h3 class="hes-card-title" style="font-size: 14px;">DANH SÁCH LỆNH ĐIỀU KHIỂN TCP</h3>
                <span class="hes-badge-count" style="background-color: #F1F5F9; color: #475569; border: 1px solid #CBD5E1;">5 mục hiển thị / 54 tổng</span>
            </div>
            <div style="font-size: 12px; color: #64748B; font-weight: 600;">
                <span class="hes-status-dot-inline" style="background-color: #94A3B8;" id="selectedRowDot"></span>
                <span id="selectedRowIndicator">Chưa chọn lệnh nào (bấm vào 1 dòng để xem chi tiết)</span>
            </div>
        </div>

        <div class="hes-table-responsive" style="overflow-x: auto; width: 100%; -webkit-overflow-scrolling: touch;">
            <table class="hes-data-table hes-table-fit" id="trackingCmdTable">
                <thead>
                    <tr>
                        <th style="width: 35px; text-align: center;">STT</th>
                        <th style="width: 85px;">MÃ LỆNH</th>
                        <th style="width: 130px;">ĐỐI TƯỢNG</th>
                        <th style="width: 65px; text-align: center;">HÀNH ĐỘNG</th>
                        <th style="width: 65px; text-align: center;">MỨC SÁNG</th>
                        <th style="min-width: 145px;">NGUỒN PHÁT LỆNH</th>
                        <th style="width: 95px; text-align: center;">TRẠNG THÁI</th>
                        <th style="width: 75px; text-align: center;">THỜI GIAN TẠO</th>
                        <th style="width: 75px; text-align: center;">THỜI GIAN GỬI</th>
                        <th style="width: 110px;">THỜI GIAN PHẢN HỒI</th>
                        <th style="width: 50px; text-align: center;">CHI TIẾT</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td colspan="11" style="text-align: center; color: #94A3B8; padding: 24px;">Đang tải danh sách lệnh điều khiển...</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div class="hes-table-footer-row">
            <div class="hes-footer-info" id="trackingFooterInfo">
                Đang đồng bộ danh sách lệnh từ <code>dbo.LenhDieuKhien</code>...
            </div>
            <div class="hes-pagination" id="trackingPagination"></div>
        </div>
    </div>

    <!-- ==========================================================================
         E. HÀNG 4: CHI TIẾT LỆNH ĐANG CHỌN (CHỈ HIỆN KHI NGƯỜI DÙNG CHỌN 1 LỆNH)
         ========================================================================== -->
    <div class="hes-cmd-detail-card" id="cmdDetailCard" style="display: none;">
        <div class="hes-cmd-detail-header">
            <div class="hes-cmd-detail-title-group">
                <svg viewBox="0 0 24 24">
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                </svg>
                <h3 class="hes-cmd-detail-title" id="detailBoxTitle">CHI TIẾT LỆNH</h3>
            </div>
            <div style="display: flex; align-items: center; gap: 10px;">
                <span class="badge-status-waiting" id="detailProcessStatus" style="font-size: 12px; padding: 3px 10px;">--</span>
                <button type="button" class="hes-btn-comm-action" onclick="closeCommandDetail()" style="padding: 4px 10px;">Đóng</button>
            </div>
        </div>

        <div class="hes-comm-kv-grid" style="margin-bottom: 12px;">
            <div class="hes-comm-kv-item">
                <span>Thiết bị / Tủ điều khiển</span>
                <strong id="cmdDetailTarget">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Hành động &amp; Mức sáng</span>
                <strong id="cmdDetailAction">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Nguồn lệnh / Người thực hiện</span>
                <strong id="cmdDetailSource">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Thời gian tạo lệnh</span>
                <strong id="cmdDetailCreatedAt">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Thời gian gửi TCP</span>
                <strong id="cmdDetailSentAt">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Thời gian phản hồi (Độ trễ)</span>
                <strong id="cmdDetailAckAt">--</strong>
            </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="hes-comm-kv-item">
                <span>Kết quả / Phản hồi từ tủ</span>
                <strong id="cmdDetailNote" style="font-weight: 600;">--</strong>
            </div>
            <div class="hes-comm-kv-item">
                <span>Gói lệnh JSON gửi xuống tủ</span>
                <code id="rawFrameText" style="font-size: 11.5px; color: #0F172A; word-break: break-all;">--</code>
            </div>
        </div>
    </div>
</asp:Content>

