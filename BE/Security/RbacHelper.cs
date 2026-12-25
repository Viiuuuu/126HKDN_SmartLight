using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;

namespace BE.Security;

/// <summary>
/// Bộ kiểm tra phân quyền người dùng theo vai trò (RBAC) phía Backend.
/// Xác thực danh tính và vai trò trực tiếp từ SQL Server thông qua Token phiên đăng nhập
/// hoặc định danh người dùng (X-User-Id), tuyệt đối không tin tưởng dữ liệu vai trò do Client tự gửi.
/// </summary>
public static class RbacHelper
{
    public const int ROLE_ADMIN = 1;      // Quản trị viên
    public const int ROLE_OPERATOR = 2;   // Nhân viên vận hành
    public const int ROLE_TECHNICIAN = 3; // Nhân viên kỹ thuật

    // Tên quyền chuẩn khớp cột QuyenHan.tenQuyenHan trong CSDL
    public const string PERM_AREAS = "Quản lý khu vực";
    public const string PERM_CABINETS = "Quản lý tủ chiếu sáng";
    public const string PERM_ROUTES = "Quản lý tuyến chiếu sáng";
    public const string PERM_LIGHTS = "Quản lý điểm đèn";
    public const string PERM_USERS = "Quản lý người dùng";
    public const string PERM_ALERTS = "Giám sát và cảnh báo";
    public const string PERM_SCHEDULES = "Lịch vận hành";
    public const string PERM_REPORTS = "Báo cáo thống kê";
    public const string PERM_CONTROL = "Điều khiển thiết bị";

    private static readonly SemaphoreSlim ControlSeedLock = new(1, 1);
    private static readonly TimeZoneInfo VietnamTimeZone = ResolveVietnamTimeZone();

    public static DateTime VietnamNow => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, VietnamTimeZone);

    private static TimeZoneInfo ResolveVietnamTimeZone()
    {
        foreach (var id in new[] { "SE Asia Standard Time", "Asia/Ho_Chi_Minh" })
        {
            try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
            catch { }
        }
        return TimeZoneInfo.CreateCustomTimeZone("ICT", TimeSpan.FromHours(7), "Vietnam (UTC+7)", "Vietnam Standard Time");
    }

    public sealed class RolePermissionRecord
    {
        public int MaQuyenHan { get; init; }
        public string TenQuyenHan { get; init; } = string.Empty;
        public string? MoTa { get; init; }
        public bool DuocXem { get; init; }
        public bool DuocCapNhat { get; init; }
    }

    public sealed class CallerContext
    {
        public NguoiDung? User { get; init; }
        public int MaVaiTro => User?.MaVaiTro ?? 0;
        public string RoleName { get; init; } = string.Empty;
        public bool IsAuthenticated => User != null;
        public bool IsAdmin => MaVaiTro == ROLE_ADMIN;
        public bool IsOperator => MaVaiTro == ROLE_OPERATOR;
        public bool IsTechnician => MaVaiTro == ROLE_TECHNICIAN;
        public ActionResult? ErrorResult { get; init; }
    }

    /// <summary>
    /// Phân giải người dùng hiện tại từ Authorization Bearer Token hoặc X-User-Id header.
    /// </summary>
    public static async Task<CallerContext> ResolveCallerAsync(
        SmartLightDbContext db,
        HttpRequest request,
        bool requireAuthentication = false)
    {
        string? token = null;
        if (request.Headers.TryGetValue("Authorization", out var authHeader))
        {
            var rawAuth = authHeader.ToString().Trim();
            if (rawAuth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                token = rawAuth.Substring(7).Trim();
            }
        }

        string? userHeader = null;
        if (request.Headers.TryGetValue("X-User-Id", out var rawUserHeader))
        {
            userHeader = rawUserHeader.ToString().Trim();
        }

        NguoiDung? user = null;

        // 1. Ưu tiên tra cứu từ PhienDangNhap qua Token hợp lệ (nếu không phải demo-token)
        if (!string.IsNullOrEmpty(token) && !token.StartsWith("demo-token-", StringComparison.OrdinalIgnoreCase))
        {
            var session = await db.PhienDangNhap
                .AsNoTracking()
                .Where(s => s.MaRefreshToken == token && !s.DaThuHoi && s.ThoiGianHetHan > DateTime.Now)
                .OrderByDescending(s => s.ThoiGianDangNhap)
                .FirstOrDefaultAsync();

            if (session != null)
            {
                user = await db.NguoiDung
                    .AsNoTracking()
                    .FirstOrDefaultAsync(u => u.MaNguoiDung == session.MaNguoiDung && !u.DaXoa);
            }
        }

        // 2. Tra cứu qua X-User-Id (hỗ trợ cả mã NDxxxx, tên đăng nhập hoặc bí danh demo)
        if (user == null && !string.IsNullOrEmpty(userHeader))
        {
            var normalized = NormalizeUsernameAlias(userHeader);
            user = await db.NguoiDung
                .AsNoTracking()
                .FirstOrDefaultAsync(u => !u.DaXoa &&
                    (u.MaNguoiDung == userHeader || u.TenDangNhap == userHeader || u.TenDangNhap == normalized));
        }

        if (user == null)
        {
            if (requireAuthentication)
            {
                return new CallerContext
                {
                    ErrorResult = new ObjectResult(new
                    {
                        message = "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại."
                    })
                    {
                        StatusCode = StatusCodes.Status401Unauthorized
                    }
                };
            }

            return new CallerContext();
        }

        // 3. Kiểm tra trạng thái khóa tài khoản (1 = Hoạt động; 0 = Nghỉ; 2 = Tạm khóa)
        if (user.TrangThaiTaiKhoan != 1)
        {
            return new CallerContext
            {
                User = user,
                ErrorResult = new ObjectResult(new
                {
                    message = "Tài khoản của bạn hiện đang bị khóa hoặc ngừng hoạt động bởi Quản trị viên."
                })
                {
                    StatusCode = StatusCodes.Status403Forbidden
                }
            };
        }

        var roleName = await db.VaiTro
            .AsNoTracking()
            .Where(r => r.MaVaiTro == user.MaVaiTro)
            .Select(r => r.TenVaiTro)
            .FirstOrDefaultAsync() ?? GetDefaultRoleName(user.MaVaiTro);

        return new CallerContext
        {
            User = user,
            RoleName = roleName
        };
    }

    /// <summary>
    /// Kiểm tra người gọi có nằm trong danh sách vai trò được phép hay không.
    /// Nếu request có định danh người dùng (X-User-Id hoặc Token), bắt buộc đúng vai trò.
    /// Nếu requireAuth = true, bắt buộc phải đăng nhập.
    /// </summary>
    public static async Task<(CallerContext Caller, ActionResult? ForbiddenResult)> EnforceRolesAsync(
        SmartLightDbContext db,
        HttpRequest request,
        int[] allowedRoles,
        string actionDescription,
        bool requireAuth = false)
    {
        var caller = await ResolveCallerAsync(db, request, requireAuth);
        if (caller.ErrorResult != null)
        {
            return (caller, caller.ErrorResult);
        }

        if (caller.User != null && !allowedRoles.Contains(caller.MaVaiTro))
        {
            await LogActivityAsync(
                db,
                caller.User.MaNguoiDung,
                "TRUY_CAP_TRAI_PHEP",
                actionDescription,
                caller.User.MaNguoiDung,
                $"Từ chối quyền thực hiện [{actionDescription}] đối với vai trò {caller.RoleName}.",
                0);

            var forbidden = new ObjectResult(new
            {
                message = $"Vai trò [{caller.RoleName}] không có quyền thực hiện thao tác: {actionDescription}."
            })
            {
                StatusCode = StatusCodes.Status403Forbidden
            };
            return (caller, forbidden);
        }

        return (caller, null);
    }

    /// <summary>
    /// Đảm bảo quyền "Điều khiển thiết bị" tồn tại trong QuyenHan nếu CSDL được khởi tạo từ seed cũ.
    /// Chỉ chèn 1 lần duy nhất khi dòng quyền chưa tồn tại, không ghi đè cấu hình Admin đã chỉnh sau đó.
    /// </summary>
    public static async Task EnsureControlPermissionSeededAsync(SmartLightDbContext db)
    {
        if (await db.QuyenHan.AsNoTracking().AnyAsync(q => q.TenQuyenHan == PERM_CONTROL && !q.DaXoa))
        {
            return;
        }

        await ControlSeedLock.WaitAsync();
        try
        {
            if (await db.QuyenHan.AsNoTracking().AnyAsync(q => q.TenQuyenHan == PERM_CONTROL && !q.DaXoa))
            {
                return;
            }

            var existingDeleted = await db.QuyenHan.FirstOrDefaultAsync(q => q.TenQuyenHan == PERM_CONTROL);
            QuyenHan controlPerm;
            if (existingDeleted != null)
            {
                existingDeleted.DaXoa = false;
                existingDeleted.NgayCapNhat = DateTime.Now;
                controlPerm = existingDeleted;
            }
            else
            {
                controlPerm = new QuyenHan
                {
                    TenQuyenHan = PERM_CONTROL,
                    MoTa = "Gửi lệnh bật, tắt, điều chỉnh độ sáng (DIM) tức thời tới tủ, tuyến, điểm đèn",
                    DaXoa = false,
                    NgayTao = DateTime.Now
                };
                db.QuyenHan.Add(controlPerm);
            }

            await db.SaveChangesAsync();

            var defaultRoles = new[] { ROLE_ADMIN, ROLE_OPERATOR };
            var existingRoleIds = await db.VaiTro.AsNoTracking()
                .Where(r => !r.DaXoa && defaultRoles.Contains(r.MaVaiTro))
                .Select(r => r.MaVaiTro)
                .ToListAsync();

            foreach (var roleId in existingRoleIds)
            {
                var hasMap = await db.VaiTroQuyenHan.AsNoTracking()
                    .AnyAsync(vq => vq.MaVaiTro == roleId && vq.MaQuyenHan == controlPerm.MaQuyenHan);
                if (!hasMap)
                {
                    db.VaiTroQuyenHan.Add(new VaiTroQuyenHan
                    {
                        MaVaiTro = roleId,
                        MaQuyenHan = controlPerm.MaQuyenHan,
                        DuocCapNhat = true
                    });
                }
            }

            await db.SaveChangesAsync();
        }
        finally
        {
            ControlSeedLock.Release();
        }
    }

    private static readonly SemaphoreSlim OperatorAreaSeedLock = new(1, 1);

    /// <summary>
    /// Đảm bảo vai trò Nhân viên vận hành được cấp quyền Xem "Quản lý khu vực" (chỉ xem, không cập nhật)
    /// nếu CSDL được khởi tạo từ seed cũ trước khi bổ sung quyền này.
    /// Chỉ seed 1 lần duy nhất và tôn trọng thay đổi của Quản trị viên về sau.
    /// </summary>
    public static async Task EnsureOperatorAreaViewPermissionSeededAsync(SmartLightDbContext db)
    {
        var areaPerm = await db.QuyenHan.AsNoTracking()
            .FirstOrDefaultAsync(q => q.TenQuyenHan == PERM_AREAS && !q.DaXoa);
        if (areaPerm == null) return;

        var alreadyMapped = await db.VaiTroQuyenHan.AsNoTracking()
            .AnyAsync(vq => vq.MaVaiTro == ROLE_OPERATOR && vq.MaQuyenHan == areaPerm.MaQuyenHan);
        if (alreadyMapped) return;

        if (await db.NhatKyHeThong.AsNoTracking().AnyAsync(n => n.HanhDong == "SEED_OPERATOR_AREA_VIEW"))
        {
            return;
        }

        await OperatorAreaSeedLock.WaitAsync();
        try
        {
            if (await db.VaiTroQuyenHan.AsNoTracking()
                    .AnyAsync(vq => vq.MaVaiTro == ROLE_OPERATOR && vq.MaQuyenHan == areaPerm.MaQuyenHan))
            {
                return;
            }

            if (await db.NhatKyHeThong.AsNoTracking().AnyAsync(n => n.HanhDong == "SEED_OPERATOR_AREA_VIEW"))
            {
                return;
            }

            var operatorExists = await db.VaiTro.AsNoTracking()
                .AnyAsync(r => r.MaVaiTro == ROLE_OPERATOR && !r.DaXoa);
            if (!operatorExists) return;

            db.VaiTroQuyenHan.Add(new VaiTroQuyenHan
            {
                MaVaiTro = ROLE_OPERATOR,
                MaQuyenHan = areaPerm.MaQuyenHan,
                DuocCapNhat = false
            });
            await db.SaveChangesAsync();

            await LogActivityAsync(
                db,
                null,
                "SEED_OPERATOR_AREA_VIEW",
                "VaiTro_QuyenHan",
                ROLE_OPERATOR.ToString(),
                "Tự động bổ sung quyền xem (chỉ đọc) Quản lý khu vực cho Nhân viên vận hành.");
        }
        finally
        {
            OperatorAreaSeedLock.Release();
        }
    }

    /// <summary>
    /// Lấy danh sách quyền thực tế của một vai trò từ CSDL (Quản trị viên luôn có toàn quyền).
    /// </summary>
    public static async Task<List<RolePermissionRecord>> GetRolePermissionsAsync(SmartLightDbContext db, int maVaiTro)
    {
        await EnsureControlPermissionSeededAsync(db);
        await EnsureOperatorAreaViewPermissionSeededAsync(db);

        if (maVaiTro == ROLE_ADMIN)
        {
            return await db.QuyenHan.AsNoTracking()
                .Where(q => !q.DaXoa)
                .OrderBy(q => q.MaQuyenHan)
                .Select(q => new RolePermissionRecord
                {
                    MaQuyenHan = q.MaQuyenHan,
                    TenQuyenHan = q.TenQuyenHan,
                    MoTa = q.MoTa,
                    DuocXem = true,
                    DuocCapNhat = true
                })
                .ToListAsync();
        }

        return await (
            from vq in db.VaiTroQuyenHan.AsNoTracking()
            join q in db.QuyenHan.AsNoTracking() on vq.MaQuyenHan equals q.MaQuyenHan
            where vq.MaVaiTro == maVaiTro && !q.DaXoa
            orderby q.MaQuyenHan
            select new RolePermissionRecord
            {
                MaQuyenHan = q.MaQuyenHan,
                TenQuyenHan = q.TenQuyenHan,
                MoTa = q.MoTa,
                DuocXem = true,
                DuocCapNhat = vq.DuocCapNhat
            }
        ).ToListAsync();
    }

    /// <summary>
    /// Kiểm tra một vai trò có quyền Xem hoặc Cập nhật đối với tên quyền hạn trong VaiTro_QuyenHan hay không.
    /// </summary>
    public static async Task<bool> HasPermissionAsync(
        SmartLightDbContext db,
        int maVaiTro,
        string permissionName,
        bool requireUpdate = false)
    {
        if (maVaiTro == ROLE_ADMIN) return true;
        if (maVaiTro <= 0 || string.IsNullOrWhiteSpace(permissionName)) return false;

        if (string.Equals(permissionName, PERM_CONTROL, StringComparison.OrdinalIgnoreCase))
        {
            await EnsureControlPermissionSeededAsync(db);
        }
        else if (string.Equals(permissionName, PERM_AREAS, StringComparison.OrdinalIgnoreCase))
        {
            await EnsureOperatorAreaViewPermissionSeededAsync(db);
        }

        var mapping = await (
            from vq in db.VaiTroQuyenHan.AsNoTracking()
            join q in db.QuyenHan.AsNoTracking() on vq.MaQuyenHan equals q.MaQuyenHan
            where vq.MaVaiTro == maVaiTro && !q.DaXoa && q.TenQuyenHan == permissionName
            select new { vq.DuocCapNhat }
        ).FirstOrDefaultAsync();

        if (mapping == null) return false;
        return !requireUpdate || mapping.DuocCapNhat;
    }

    /// <summary>
    /// Kiểm tra phân quyền chi tiết dựa trên bảng VaiTro_QuyenHan (Xem / Được cập nhật).
    /// Quản trị viên luôn được phép toàn quyền.
    /// </summary>
    public static async Task<(CallerContext Caller, ActionResult? ForbiddenResult)> EnforcePermissionAsync(
        SmartLightDbContext db,
        HttpRequest request,
        string permissionName,
        bool requireUpdate,
        string actionDescription,
        bool requireAuth = false)
    {
        var caller = await ResolveCallerAsync(db, request, requireAuth);
        if (caller.ErrorResult != null)
        {
            return (caller, caller.ErrorResult);
        }

        if (caller.User == null || caller.IsAdmin)
        {
            return (caller, null);
        }

        var allowed = await HasPermissionAsync(db, caller.MaVaiTro, permissionName, requireUpdate);
        if (!allowed)
        {
            var levelLabel = requireUpdate ? "cập nhật/thực hiện" : "xem";
            await LogActivityAsync(
                db,
                caller.User.MaNguoiDung,
                "TRUY_CAP_TRAI_PHEP",
                actionDescription,
                caller.User.MaNguoiDung,
                $"Từ chối quyền {levelLabel} [{permissionName}] ({actionDescription}) đối với vai trò {caller.RoleName}.",
                0);

            var forbidden = new ObjectResult(new
            {
                message = $"Vai trò [{caller.RoleName}] không có quyền {levelLabel} [{permissionName}] cho thao tác: {actionDescription}."
            })
            {
                StatusCode = StatusCodes.Status403Forbidden
            };
            return (caller, forbidden);
        }

        return (caller, null);
    }

    /// <summary>
    /// Trả về mã khu vực phụ trách đối với Nhân viên vận hành / Nhân viên kỹ thuật có gán khu vực;
    /// trả về null nếu là Quản trị viên hoặc tài khoản toàn hệ thống.
    /// </summary>
    public static string? GetScopedAreaId(CallerContext caller)
    {
        if (caller.User == null || caller.IsAdmin) return null;
        var area = caller.User.MaKhuVuc?.Trim();
        return string.IsNullOrWhiteSpace(area) ? null : area;
    }

    public static async Task<string?> ResolveTargetAreaAsync(
        SmartLightDbContext db,
        string? maTu,
        string? maTuyen = null,
        string? maDen = null)
    {
        if (!string.IsNullOrWhiteSpace(maTu))
        {
            var tuId = maTu.Trim();
            return await db.TuChieuSang.AsNoTracking()
                .Where(t => t.MaTu == tuId)
                .Select(t => t.MaKhuVuc)
                .FirstOrDefaultAsync();
        }

        if (!string.IsNullOrWhiteSpace(maTuyen))
        {
            var tuyenId = maTuyen.Trim();
            return await (
                from tr in db.TuyenChieuSang.AsNoTracking()
                join cab in db.TuChieuSang.AsNoTracking() on tr.MaTu equals cab.MaTu
                where tr.MaTuyen == tuyenId
                select cab.MaKhuVuc
            ).FirstOrDefaultAsync();
        }

        if (!string.IsNullOrWhiteSpace(maDen))
        {
            var denId = maDen.Trim();
            return await (
                from l in db.DiemDen.AsNoTracking()
                join tr in db.TuyenChieuSang.AsNoTracking() on l.MaTuyen equals tr.MaTuyen
                join cab in db.TuChieuSang.AsNoTracking() on tr.MaTu equals cab.MaTu
                where l.MaDen == denId
                select cab.MaKhuVuc
            ).FirstOrDefaultAsync();
        }

        return null;
    }

    public static async Task<ActionResult?> EnsureAreaAccessAsync(
        SmartLightDbContext db,
        CallerContext caller,
        string? targetAreaId,
        string resourceDescription)
    {
        var scopedArea = GetScopedAreaId(caller);
        if (scopedArea == null) return null;

        var normalizedTarget = string.IsNullOrWhiteSpace(targetAreaId) ? null : targetAreaId.Trim();
        if (string.Equals(scopedArea, normalizedTarget, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        await LogActivityAsync(
            db,
            caller.User?.MaNguoiDung,
            "TRUY_CAP_TRAI_PHEP",
            resourceDescription,
            normalizedTarget ?? caller.User?.MaNguoiDung,
            $"Từ chối truy cập {resourceDescription} thuộc khu vực [{normalizedTarget ?? "Trống"}] ngoài phạm vi phụ trách [{scopedArea}].",
            0);

        return new ObjectResult(new
        {
            message = $"Tài khoản [{caller.User?.TenDangNhap ?? caller.RoleName}] chỉ phụ trách khu vực [{scopedArea}], không có quyền truy cập hoặc tác động {resourceDescription} thuộc khu vực [{normalizedTarget ?? "Khác"}]."
        })
        {
            StatusCode = StatusCodes.Status403Forbidden
        };
    }

    public static async Task<ActionResult?> EnsureCabinetAccessAsync(
        SmartLightDbContext db,
        CallerContext caller,
        string? maTu,
        string resourceDescription)
    {
        if (GetScopedAreaId(caller) == null) return null;
        var areaId = await ResolveTargetAreaAsync(db, maTu);
        return await EnsureAreaAccessAsync(db, caller, areaId, resourceDescription);
    }

    public static async Task<ActionResult?> EnsureRouteAccessAsync(
        SmartLightDbContext db,
        CallerContext caller,
        string? maTuyen,
        string resourceDescription)
    {
        if (GetScopedAreaId(caller) == null) return null;
        var areaId = await ResolveTargetAreaAsync(db, null, maTuyen);
        return await EnsureAreaAccessAsync(db, caller, areaId, resourceDescription);
    }

    public static async Task<ActionResult?> EnsureLampAccessAsync(
        SmartLightDbContext db,
        CallerContext caller,
        string? maDen,
        string resourceDescription)
    {
        if (GetScopedAreaId(caller) == null) return null;
        var areaId = await ResolveTargetAreaAsync(db, null, null, maDen);
        return await EnsureAreaAccessAsync(db, caller, areaId, resourceDescription);
    }

    /// <summary>
    /// Ghi nhận nhật ký hoạt động vào bảng NhatKyHeThong
    /// </summary>
    public static async Task LogActivityAsync(
        SmartLightDbContext db,
        string? maNguoiDung,
        string hanhDong,
        string? doiTuong,
        string? maDoiTuong,
        string noiDung,
        byte ketQua = 1)
    {
        try
        {
            string? validUserId = null;
            if (!string.IsNullOrWhiteSpace(maNguoiDung))
            {
                var trimmed = maNguoiDung.Trim();
                var exists = await db.NguoiDung.AsNoTracking().AnyAsync(u => u.MaNguoiDung == trimmed);
                if (exists) validUserId = trimmed;
            }

            db.NhatKyHeThong.Add(new NhatKyHeThong
            {
                MaNguoiDung = validUserId,
                HanhDong = hanhDong.Length > 100 ? hanhDong.Substring(0, 100) : hanhDong,
                DoiTuong = doiTuong != null && doiTuong.Length > 100 ? doiTuong.Substring(0, 100) : doiTuong,
                MaDoiTuong = maDoiTuong != null && maDoiTuong.Length > 20 ? maDoiTuong.Substring(0, 20) : maDoiTuong,
                NoiDung = noiDung.Length > 500 ? noiDung.Substring(0, 500) : noiDung,
                KetQua = ketQua,
                ThoiGian = VietnamNow
            });
            await db.SaveChangesAsync();
        }
        catch
        {
            // Tránh làm gián đoạn luồng chính nếu lỗi ghi log phụ
        }
    }

    public static string NormalizeUsernameAlias(string rawUsername)
    {
        var trimmed = (rawUsername ?? string.Empty).Trim();
        var lower = trimmed.ToLowerInvariant();
        if (lower == "admin") return "admin_demo";
        if (lower == "operator" || lower == "vanhanh") return "vanhanh_demo";
        if (lower == "technician" || lower == "kythuat") return "kythuat_demo";
        return trimmed;
    }

    public static string GetDefaultRoleName(int maVaiTro) => maVaiTro switch
    {
        ROLE_ADMIN => "Quản trị viên",
        ROLE_OPERATOR => "Nhân viên vận hành",
        ROLE_TECHNICIAN => "Nhân viên kỹ thuật",
        _ => "Người dùng"
    };
}

