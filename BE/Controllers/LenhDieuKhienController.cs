using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

[ApiController]
[Route("api/[controller]")]
public class LenhDieuKhienController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public LenhDieuKhienController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/LenhDieuKhien
    [HttpGet]
    public async Task<ActionResult<IEnumerable<LenhDieuKhien>>> GetAll(
        [FromQuery] string? maTu,
        [FromQuery] string? maTuyen,
        [FromQuery] string? maDen,
        [FromQuery] byte? trangThaiLenh,
        [FromQuery] int? limit)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.LenhDieuKhien.AsNoTracking().AsQueryable();
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x =>
                (x.MaTu != null && _context.TuChieuSang.Any(c => c.MaTu == x.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea)) ||
                (x.MaTuyen != null && _context.TuyenChieuSang.Any(tr =>
                    tr.MaTuyen == x.MaTuyen && !tr.DaXoa &&
                    _context.TuChieuSang.Any(c => c.MaTu == tr.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea))) ||
                (x.MaDen != null && _context.DiemDen.Any(d =>
                    d.MaDen == x.MaDen && !d.DaXoa &&
                    _context.TuyenChieuSang.Any(tr =>
                        tr.MaTuyen == d.MaTuyen && !tr.DaXoa &&
                        _context.TuChieuSang.Any(c => c.MaTu == tr.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea)))));
        }

        if (!string.IsNullOrEmpty(maTu))
        {
            query = query.Where(x => x.MaTu == maTu);
        }

        if (!string.IsNullOrEmpty(maTuyen))
        {
            query = query.Where(x => x.MaTuyen == maTuyen);
        }

        if (!string.IsNullOrEmpty(maDen))
        {
            query = query.Where(x => x.MaDen == maDen);
        }

        if (trangThaiLenh.HasValue)
        {
            query = query.Where(x => x.TrangThaiLenh == trangThaiLenh.Value);
        }

        query = query.OrderByDescending(x => x.ThoiGianTao);

        if (limit.HasValue && limit.Value > 0)
        {
            query = query.Take(limit.Value);
        }

        return await query.ToListAsync();
    }

    // GET: api/LenhDieuKhien/1
    [HttpGet("{id}")]
    public async Task<ActionResult<LenhDieuKhien>> GetById(long id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.LenhDieuKhien.AsNoTracking().FirstOrDefaultAsync(x => x.MaLenh == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy lệnh điều khiển với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, item.MaTu, item.MaTuyen, item.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"lệnh điều khiển #{id}");
            if (areaForbidden != null) return areaForbidden;
        }

        return Ok(item);
    }

    // POST: api/LenhDieuKhien
    [HttpPost]
    public async Task<ActionResult<LenhDieuKhien>> Create([FromBody] CreateLenhDieuKhienRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CONTROL, requireUpdate: true, "Gửi lệnh điều khiển chiếu sáng");
        if (forbidden != null) return forbidden;

        var targetCount = new[] { request.MaTu, request.MaTuyen, request.MaDen }.Count(value => !string.IsNullOrWhiteSpace(value));
        if (targetCount != 1)
        {
            return BadRequest(new { message = "Lệnh phải áp dụng cho đúng một tủ, tuyến hoặc điểm đèn." });
        }

        var action = request.HanhDong.Trim().ToUpperInvariant();
        if (action is not ("BAT" or "TAT" or "DIM"))
        {
            return BadRequest(new { message = "Hành động chỉ được là BAT, TAT hoặc DIM." });
        }

        if ((action == "DIM" && request.MucSang is null) ||
            (action != "DIM" && request.MucSang is not null) ||
            request.MucSang > 100)
        {
            return BadRequest(new { message = "Lệnh DIM cần mức sáng từ 0 đến 100; lệnh BAT/TAT không nhận mức sáng." });
        }

        if (request.NguonLenh != 1)
        {
            return BadRequest(new { message = "Chỉ nhận lệnh thủ công tại endpoint này; lệnh từ lịch được tạo bởi bộ lập lịch." });
        }

        if (request.MaLich is not null)
        {
            return BadRequest(new { message = "Lệnh thủ công không được gắn với lịch vận hành." });
        }

        var userIdentifier = request.MaNguoiDung;
        if (string.IsNullOrWhiteSpace(userIdentifier))
        {
            userIdentifier = Request.Headers["X-User-Id"].FirstOrDefault();
        }

        var normalizedId = RbacHelper.NormalizeUsernameAlias(userIdentifier ?? "");
        var userId = caller.User?.MaNguoiDung ?? await _context.NguoiDung
            .Where(user => user.TrangThaiTaiKhoan == 1 && !user.DaXoa &&
                (user.MaNguoiDung == userIdentifier || user.TenDangNhap == userIdentifier || user.TenDangNhap == normalizedId))
            .Select(user => user.MaNguoiDung)
            .FirstOrDefaultAsync();
        if (userId is null)
        {
            return BadRequest(new { message = "Không xác định được người dùng đang đăng nhập; hãy đăng nhập lại bằng tài khoản hợp lệ." });
        }

        var maTu = string.IsNullOrWhiteSpace(request.MaTu) ? null : request.MaTu.Trim();
        var maTuyen = string.IsNullOrWhiteSpace(request.MaTuyen) ? null : request.MaTuyen.Trim();
        var maDen = string.IsNullOrWhiteSpace(request.MaDen) ? null : request.MaDen.Trim();

        if (maTu is not null && action != "DIM")
        {
            return BadRequest(new { message = "Tủ chiếu sáng vận hành liên tục 24/7; không cho phép bật/tắt nguồn tủ trên phần mềm. Chỉ cho phép lệnh DIM hoặc điều khiển ở cấp Tuyến / Điểm đèn." });
        }

        TuChieuSang? ownerCabinet = null;
        if (maTu is not null)
        {
            ownerCabinet = await _context.TuChieuSang.AsNoTracking()
                .FirstOrDefaultAsync(item => item.MaTu == maTu && !item.DaXoa);
            if (ownerCabinet is null)
            {
                return BadRequest(new { message = $"Không tìm thấy tủ chiếu sáng '{maTu}'." });
            }
        }
        if (maTuyen is not null)
        {
            var route = await _context.TuyenChieuSang.AsNoTracking()
                .FirstOrDefaultAsync(item => item.MaTuyen == maTuyen && !item.DaXoa);
            if (route is null)
            {
                return BadRequest(new { message = $"Không tìm thấy tuyến chiếu sáng '{maTuyen}'." });
            }
            ownerCabinet = await _context.TuChieuSang.AsNoTracking()
                .FirstOrDefaultAsync(item => item.MaTu == route.MaTu && !item.DaXoa);
        }

        if (maDen is not null)
        {
            var lamp = await _context.DiemDen.AsNoTracking()
                .FirstOrDefaultAsync(item => item.MaDen == maDen && !item.DaXoa);
            if (lamp is null)
            {
                return BadRequest(new { message = $"Không tìm thấy điểm đèn '{maDen}'." });
            }
            var route = await _context.TuyenChieuSang.AsNoTracking()
                .FirstOrDefaultAsync(item => item.MaTuyen == lamp.MaTuyen && !item.DaXoa);
            if (route is not null)
            {
                ownerCabinet = await _context.TuChieuSang.AsNoTracking()
                    .FirstOrDefaultAsync(item => item.MaTu == route.MaTu && !item.DaXoa);
            }
        }

        if (ownerCabinet is null)
        {
            return BadRequest(new { message = "Không xác định được tủ chiếu sáng chủ quản của thiết bị." });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, ownerCabinet.MaKhuVuc, $"điều khiển tủ {ownerCabinet.MaTu}");
        if (areaForbidden != null) return areaForbidden;

        if (!ownerCabinet.TrangThaiHoatDong || !ownerCabinet.NguonChinh || ownerCabinet.NguonPhu != 0)
        {
            return BadRequest(new { message = DescribeCabinetBlockReason(ownerCabinet) });
        }

        var command = new LenhDieuKhien
        {
            MaTu = maTu,
            MaTuyen = maTuyen,
            MaDen = maDen,
            HanhDong = action,
            MucSang = request.MucSang,
            NguonLenh = 1,
            TrangThaiLenh = 0, // 0: Cho SmartLight.HesService gui qua TCP xuong thiet bi
            ThoiGianTao = RbacHelper.VietnamNow,
            ThoiGianGui = null,
            MaNguoiDung = userId
        };

        _context.LenhDieuKhien.Add(command);
        await _context.SaveChangesAsync();

        var targetCode = maTu ?? maTuyen ?? maDen;
        await RbacHelper.LogActivityAsync(
            _context, userId, "DIEU_KHIEN_CHIEU_SANG", "LenhDieuKhien", targetCode,
            $"Gửi lệnh điều khiển [{action}{(request.MucSang.HasValue ? $" {request.MucSang}%" : "")}] tới thiết bị {targetCode}.");

        return CreatedAtAction(nameof(GetById), new { id = command.MaLenh }, command);
    }

    private static string DescribeCabinetBlockReason(TuChieuSang cab)
    {
        var ma = cab.MaTu.Trim();
        if (cab.TrangThaiHoatDong && !cab.NguonChinh && cab.NguonPhu == 1)
            return $"Tủ {ma} đang mất điện lưới và hoạt động bằng ắc quy (1,0,1); tuyến và đèn không thể vận hành.";
        if (cab.TrangThaiHoatDong && !cab.NguonChinh && cab.NguonPhu == 2)
            return $"Tủ {ma} đang chạy ắc quy sắp cạn (1,0,2); tuyến và đèn không thể vận hành.";
        if (!cab.TrangThaiHoatDong && cab.NguonChinh)
            return $"Tủ {ma} đang Offline dù điện lưới được ghi nhận đang cấp (0,1,0); tuyến và đèn không thể vận hành.";
        if (!cab.TrangThaiHoatDong && !cab.NguonChinh && cab.NguonPhu == 1)
            return $"Tủ {ma} đang Offline trong quá trình chạy ắc quy (0,0,1); tuyến và đèn không thể vận hành.";
        if (!cab.TrangThaiHoatDong && !cab.NguonChinh && cab.NguonPhu == 2)
            return $"Tủ {ma} đang Offline sau cảnh báo ắc quy sắp cạn (0,0,2); tuyến và đèn không thể vận hành.";
        return $"Tủ {ma} hiện không ở trạng thái Online điện lưới (1,1,0); tuyến và đèn không thể vận hành.";
    }
}

public sealed class CreateLenhDieuKhienRequest
{
    public string? MaTu { get; set; }
    public string? MaTuyen { get; set; }
    public string? MaDen { get; set; }

    [Required]
    [MaxLength(10)]
    public string HanhDong { get; set; } = string.Empty;

    [Range(0, 100)]
    public byte? MucSang { get; set; }

    public byte NguonLenh { get; set; } = 1;
    public string? MaNguoiDung { get; set; }
    public int? MaLich { get; set; }
}
