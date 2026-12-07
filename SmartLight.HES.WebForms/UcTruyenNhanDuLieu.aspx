<%@ Page Title="Truyền nhận dữ liệu HES" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="UcTruyenNhanDuLieu.aspx.cs" Inherits="SmartLight.HES.WebForms.UcTruyenNhanDuLieu" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <!-- ==========================================================================
         A. THANH LỌC & ĐIỀU KHIỂN LUỒNG GÓI TIN (RX / TX)
         ========================================================================== -->
    <div class="hes-comm-card-toolbar" id="commFilterToolbar" data-initial-matu="<%= HttpUtility.HtmlAttributeEncode((Request.QueryString["maTu"] ?? string.Empty).Trim()) %>">
        <!-- Hàng 1: Chọn tủ & Chiều truyền (Tất cả / RX / TX) -->
        <div class="hes-comm-filter-row">
            <div class="hes-comm-select-wrapper">
                <span class="hes-comm-select-label">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#073B63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="4" y="2" width="16" height="20" rx="2"></rect>
                        <line x1="9" y1="6" x2="15" y2="6"></line>
                        <line x1="9" y1="10" x2="15" y2="10"></line>
                        <circle cx="12" cy="16" r="1.5"></circle>
                    </svg>
                    TỦ CHIẾU SÁNG:
                </span>
                <select class="hes-comm-select" id="selectTuDieuKhien">
                    <option value="ALL" selected="selected">Tất cả các tủ</option>
                </select>
            </div>

            <div class="hes-comm-dir-tabs" id="commDirTabs">
                <button type="button" class="hes-comm-dir-tab active" data-dir="ALL">Tất cả</button>
                <button type="button" class="hes-comm-dir-tab" data-dir="RX">
                    <span class="hes-comm-dir-dot rx"></span> RX (Tủ gửi lên)
                </button>
                <button type="button" class="hes-comm-dir-tab" data-dir="TX">
                    <span class="hes-comm-dir-dot tx"></span> TX (HES gửi xuống)
                </button>
            </div>
        </div>

        <!-- Hàng 2: Lọc loại gói tin & Nút thao tác -->
        <div class="hes-comm-filter-row hes-comm-row-align">
            <div class="hes-comm-select-wrapper hes-comm-select-type-lg">
                <span class="hes-comm-select-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#21517D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
                    </svg>
                    LOẠI GÓI:
                </span>
                <select class="hes-comm-select" id="selectLoaiGoi">
                    <option value="ALL" selected="selected">Tất cả loại gói tin</option>
                    <option value="TELEMETRY">TELEMETRY (Đo lường điện năng)</option>
                    <option value="CMD">CMD (Lệnh điều khiển từ HES)</option>
                    <option value="ACK">ACK (Phản hồi thực thi từ tủ)</option>
                    <option value="HEARTBEAT">HEARTBEAT (Tín hiệu duy trì kết nối)</option>
                    <option value="HELLO">HELLO (Đăng ký kết nối ban đầu)</option>
                </select>
            </div>

            <div class="hes-comm-actions-row">
                <button type="button" class="hes-btn-comm-action" id="btnPauseScroll">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="6" y="4" width="4" height="16"></rect>
                        <rect x="14" y="4" width="4" height="16"></rect>
                    </svg>
                    <span>Tạm dừng</span>
                </button>
                <button type="button" class="hes-btn-comm-action" id="btnClearStream">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                    </svg>
                    <span>Xóa log</span>
                </button>
                <button type="button" class="hes-btn-comm-refresh" id="btnRefreshStream">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="23 4 23 10 17 10"></polyline>
                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
                    </svg>
                    <span>Làm mới</span>
                </button>
            </div>
        </div>

        <!-- Hàng 3: Thông số luồng thực tế từ HES Service -->
        <div class="hes-comm-buffer-banner">
            <div class="hes-comm-buffer-text">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
                <span>Luồng gói tin MQTT v3.1.1 từ <strong>SmartLight.HesService</strong> (Payload mã hóa <strong>AES-256-GCM</strong>).</span>
            </div>
            <div class="hes-comm-buffer-stats">
                <span class="hes-comm-buffer-stat-item">Nhận (RX): <strong id="statRxRate">0 gói/s</strong></span>
                <span class="hes-comm-buffer-stat-item">Gửi (TX): <strong id="statTxRate">0 gói/s</strong></span>
                <span class="hes-comm-buffer-stat-item">Bộ đệm: <strong id="statBufferCount">0 / 4096</strong></span>
                <span class="hes-comm-buffer-stat-item">Cổng MQTT: <strong id="statTcpPort">1883</strong></span>
            </div>
        </div>
    </div>

    <!-- ==========================================================================
         B. BẢNG THEO DÕI GÓI TIN GIAO TIẾP TCP/IP
         ========================================================================== -->
    <div class="hes-comm-log-card">
        <div class="hes-comm-table-header">
            <div class="hes-comm-table-title">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#073B63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                </svg>
                <span>DANH SÁCH GÓI TIN TRUYỀN NHẬN (RX / TX)</span>
            </div>
            <span id="commFrameCountBadge" style="font-size: 12px; font-weight: 600; color: #64748B;">Đang đồng bộ...</span>
        </div>

        <div class="hes-comm-table-responsive">
            <table class="hes-comm-table" id="commStreamTable">
                <thead>
                    <tr>
                        <th style="width: 65px;">STT</th>
                        <th style="width: 115px;">THỜI GIAN</th>
                        <th style="width: 105px;">MÃ TỦ</th>
                        <th style="width: 85px;">CHIỀU</th>
                        <th style="width: 115px;">LOẠI GÓI</th>
                        <th style="width: 130px;">TRẠNG THÁI</th>
                        <th>NỘI DUNG TÓM TẮT</th>
                        <th style="width: 70px; text-align: center;">XEM</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td colspan="8" style="text-align: center; color: #94A3B8; padding: 24px;">Đang tải luồng gói tin từ HES Service...</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div class="hes-table-footer-row">
            <div class="hes-footer-info" id="commFooterInfo">
                Đang đồng bộ gói tin từ HES Service...
            </div>
            <div class="hes-pagination" id="commPagination">
                <!-- Nút phân trang tự động sinh từ hes-live.js -->
            </div>
        </div>
    </div>

    <!-- ==========================================================================
         C. CHI TIẾT GÓI TIN ĐANG CHỌN: NỘI DUNG GỐC (JSON) & THÔNG TIN GIẢI MÃ
         ========================================================================== -->
    <div class="hes-comm-detail-grid">
        <!-- 1. GÓI TIN GỐC (JSON PAYLOAD) -->
        <div class="hes-comm-detail-card">
            <div class="hes-comm-detail-header">
                <div class="hes-comm-detail-title">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#073B63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="16 18 22 12 16 6"></polyline>
                        <polyline points="8 6 2 12 8 18"></polyline>
                    </svg>
                    <span>DỮ LIỆU GÓI TIN ĐÓNG GÓI MQTT (AES-256-GCM)</span>
                </div>
                <div class="hes-comm-detail-header-actions">
                    <span class="hes-proto-tag" id="commFrameByteBadge" style="background: #E2E8F0; color: #475569; font-weight: 700;">0 BYTES</span>
                    <button type="button" class="hes-btn-copy-hex" id="btnCopyJson">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                        Sao chép JSON
                    </button>
                </div>
            </div>

            <div class="hes-comm-specs-footer" style="margin-top: 0; margin-bottom: 12px; padding-top: 0; border-top: none;">
                <div class="hes-comm-spec-item">
                    <span class="hes-comm-spec-label">CHIỀU / TOPIC:</span>
                    <span class="hes-comm-spec-value" id="commDetailType">--</span>
                </div>
                <div class="hes-comm-spec-item">
                    <span class="hes-comm-spec-label">THIẾT BỊ:</span>
                    <span class="hes-comm-spec-value" id="commDetailDevice">--</span>
                </div>
                <div class="hes-comm-spec-item">
                    <span class="hes-comm-spec-label">ĐỊA CHỈ TCP:</span>
                    <span class="hes-comm-spec-value" id="commDetailEndpoint">--</span>
                </div>
            </div>

            <pre class="hes-comm-json-box" id="commRawJsonBox">Chọn một dòng ở bảng trên để xem nội dung gói tin.</pre>
        </div>

        <!-- 2. THÔNG TIN GIẢI MÃ DỄ HIỂU -->
        <div class="hes-comm-detail-card">
            <div class="hes-comm-detail-header">
                <div class="hes-comm-detail-title">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#073B63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="6" y1="3" x2="6" y2="15"></line>
                        <circle cx="18" cy="6" r="3"></circle>
                        <circle cx="6" cy="18" r="3"></circle>
                        <path d="M18 9a9 9 0 0 1-9 9"></path>
                    </svg>
                    <span>CHI TIẾT NỘI DUNG ĐÃ GIẢI MÃ</span>
                </div>
                <div class="hes-comm-detail-header-actions">
                    <span id="commParsedStatus" style="font-size: 11px; font-weight: 700; color: #64748B;">--</span>
                </div>
            </div>

            <div class="hes-parsed-station-info">
                <div class="hes-parsed-station-name" id="commParsedHeader">
                    TỦ CHIẾU SÁNG: <strong>--</strong>
                </div>
                <div class="hes-parsed-badges">
                    <span class="hes-parsed-badge-report" id="commParsedTime">--</span>
                </div>
            </div>

            <div id="commParsedBody">
                <div style="padding: 18px; text-align: center; color: #94A3B8; font-size: 12.5px;">
                    Chọn một gói tin ở bảng trên để xem chi tiết.
                </div>
            </div>
        </div>
    </div>
</asp:Content>
