using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

public class CreateTuChieuSangRequest
{
    public string? MaTu { get; set; }
    public string TenTu { get; set; } = string.Empty;
    public string DiaChi { get; set; } = string.Empty;
    public decimal? ViDo { get; set; }
    public decimal? KinhDo { get; set; }
    public string? MaIMEI { get; set; }
    public string? MoTa { get; set; }
    public string MaKhuVuc { get; set; } = string.Empty;
}

public class BulkDeleteTuChieuSangRequest
{
    public List<string> Ids { get; set; } = new();
}

public class UpdateTuChieuSangRequest
{
    public string? TenTu { get; set; }
    public string? DiaChi { get; set; }
    public decimal? ViDo { get; set; }
    public decimal? KinhDo { get; set; }
    public bool? TrangThaiHoatDong { get; set; }
    public bool? NguonChinh { get; set; }
    public byte? NguonPhu { get; set; }
    public DateTime? LanKetNoiCuoi { get; set; }
    public byte? CheDoVanHanh { get; set; }
    public string? MaIMEI { get; set; }
    public string? MoTa { get; set; }
    public string? MaKhuVuc { get; set; }
}

public class ReplaceDeviceImeiRequest
{
    public string MaIMEIMoi { get; set; } = string.Empty;
    public bool DatLaiTrangThai { get; set; } = true;
    public string? GhiChu { get; set; }
}

[ApiController]
[Route("api/[controller]")]
public class TuChieuSangController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public TuChieuSangController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/TuChieuSang
    [HttpGet]
    public async Task<ActionResult<IEnumerable<TuChieuSang>>> GetAll([FromQuery] string? maKhuVuc)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.TuChieuSang.AsNoTracking().Where(x => !x.DaXoa);
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x => x.MaKhuVuc == scopedArea);
        }

        if (!string.IsNullOrEmpty(maKhuVuc))
        {
            query = query.Where(x => x.MaKhuVuc == maKhuVuc);
        }
        return await query.ToListAsync();
    }

    private async Task<string> GenerateNextCabinetCodeAsync()
    {
        var existingCodes = await _context.TuChieuSang.AsNoTracking()
            .Select(x => x.MaTu)
            .ToListAsync();

        var maxNum = 0;
        foreach (var raw in existingCodes)
        {
            var code = (raw ?? string.Empty).Trim();
            if (code.StartsWith("TC", StringComparison.OrdinalIgnoreCase) &&
                int.TryParse(code.AsSpan(2), out var num) &&
                num > maxNum)
            {
                maxNum = num;
            }
        }

        string candidate;
        do
        {
            maxNum++;
            candidate = $"TC{maxNum:D5}";
        } while (existingCodes.Any(x => string.Equals((x ?? string.Empty).Trim(), candidate, StringComparison.OrdinalIgnoreCase)));

        return candidate;
    }

    // GET: api/TuChieuSang/next-code
    [HttpGet("next-code")]
    public async Task<ActionResult<object>> GetNextCode()
    {
        var nextCode = await GenerateNextCabinetCodeAsync();
        return Ok(new { code = nextCode });
    }

    // GET: api/TuChieuSang/TC00001
    [HttpGet("{id}")]
    public async Task<ActionResult<TuChieuSang>> GetById(string id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.TuChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTu == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tủ chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, item.MaKhuVuc, $"tủ chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        return Ok(item);
    }

    /// <summary>
    /// DB chỉ chấp nhận 6 tổ hợp (trangThaiHoatDong, nguonChinh, nguonPhu) hợp lệ:
    /// khi nguonChinh=true thì nguonPhu=0; khi nguonChinh=false thì nguonPhu ∈ {1,2}.
    /// </summary>
    private static void NormalizeCabinetState(TuChieuSang model)
    {
        if (model.NguonChinh)
        {
            model.NguonPhu = 0;
        }
        else if (model.NguonPhu is not (1 or 2))
        {
            model.NguonPhu = 1;
        }

        if (model.CheDoVanHanh > 2)
        {
            model.CheDoVanHanh = 2;
        }
    }

    // POST: api/TuChieuSang
    [HttpPost]
    public async Task<ActionResult<TuChieuSang>> Create([FromBody] CreateTuChieuSangRequest req)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CABINETS, requireUpdate: true, "Thêm mới tủ chiếu sáng");
        if (forbidden != null) return forbidden;

        if (string.IsNullOrWhiteSpace(req.MaKhuVuc))
        {
            return BadRequest(new { message = "Mã khu vực không được để trống." });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, req.MaKhuVuc, "tạo mới tủ chiếu sáng");
        if (areaForbidden != null) return areaForbidden;

        if (string.IsNullOrWhiteSpace(req.TenTu) || string.IsNullOrWhiteSpace(req.DiaChi))
        {
            return BadRequest(new { message = "Tên tủ và địa chỉ không được để trống." });
        }

        var maTu = string.IsNullOrWhiteSpace(req.MaTu)
            ? await GenerateNextCabinetCodeAsync()
            : req.MaTu.Trim();

        var model = new TuChieuSang
        {
            MaTu = maTu,
            TenTu = req.TenTu.Trim(),
            DiaChi = req.DiaChi.Trim(),
            ViDo = req.ViDo,
            KinhDo = req.KinhDo,
            TrangThaiHoatDong = false, // Mặc định Offline khi mới tạo
            NguonChinh = true,
            NguonPhu = 0,
            LanKetNoiCuoi = null,
            CheDoVanHanh = 0,
            MaIMEI = string.IsNullOrWhiteSpace(req.MaIMEI) ? null : req.MaIMEI.Trim(),
            MoTa = string.IsNullOrWhiteSpace(req.MoTa) ? null : req.MoTa.Trim(),
            DaXoa = false,
            NgayTao = DateTime.Now,
            NgayCapNhat = null,
            MaKhuVuc = req.MaKhuVuc.Trim()
        };
        NormalizeCabinetState(model);

        var exists = await _context.TuChieuSang.AnyAsync(x => x.MaTu == model.MaTu);
        if (exists)
        {
            if (string.IsNullOrWhiteSpace(req.MaTu))
            {
                model.MaTu = await GenerateNextCabinetCodeAsync();
            }
            else
            {
                return Conflict(new { message = $"Mã tủ đã tồn tại: {model.MaTu}" });
            }
        }

        if (model.MaIMEI != null && await _context.TuChieuSang.AnyAsync(x => x.MaIMEI == model.MaIMEI && !x.DaXoa))
        {
            return Conflict(new { message = $"Mã IMEI '{model.MaIMEI}' đã được gán cho tủ chiếu sáng khác." });
        }

        var areaExists = await _context.KhuVuc.AnyAsync(x => x.MaKhuVuc == model.MaKhuVuc && !x.DaXoa);
        if (!areaExists)
        {
            return BadRequest(new { message = $"Không tìm thấy khu vực: {model.MaKhuVuc}" });
        }

        _context.TuChieuSang.Add(model);
        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THEM_TU_CHIEU_SANG", "TuChieuSang", model.MaTu,
            $"Thêm mới tủ chiếu sáng: {model.TenTu} ({model.MaTu}).");

        return CreatedAtAction(nameof(GetById), new { id = model.MaTu }, model);
    }

    // PUT: api/TuChieuSang/TC00001
    [HttpPut("{id}")]
    public async Task<ActionResult<TuChieuSang>> Update(string id, [FromBody] UpdateTuChieuSangRequest model)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CABINETS, requireUpdate: true, "Cập nhật thông tin tủ chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.TuChieuSang.FirstOrDefaultAsync(x => x.MaTu == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tủ chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, item.MaKhuVuc, $"cập nhật tủ chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        if (!string.IsNullOrWhiteSpace(model.TenTu)) item.TenTu = model.TenTu.Trim();
        if (!string.IsNullOrWhiteSpace(model.DiaChi)) item.DiaChi = model.DiaChi.Trim();
        if (!string.IsNullOrWhiteSpace(model.MaKhuVuc))
        {
            var areaCode = model.MaKhuVuc.Trim();
            var targetAreaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, areaCode, $"chuyển khu vực tủ {id}");
            if (targetAreaForbidden != null) return targetAreaForbidden;

            var areaExists = await _context.KhuVuc.AnyAsync(x => x.MaKhuVuc == areaCode);
            if (areaExists)
            {
                item.MaKhuVuc = areaCode;
            }
        }

        if (model.ViDo.HasValue) item.ViDo = model.ViDo;
        if (model.KinhDo.HasValue) item.KinhDo = model.KinhDo;
        if (model.TrangThaiHoatDong.HasValue) item.TrangThaiHoatDong = model.TrangThaiHoatDong.Value;
        if (model.NguonChinh.HasValue) item.NguonChinh = model.NguonChinh.Value;
        if (model.NguonPhu.HasValue) item.NguonPhu = model.NguonPhu.Value;
        NormalizeCabinetState(item);
        if (model.LanKetNoiCuoi.HasValue) item.LanKetNoiCuoi = model.LanKetNoiCuoi;
        if (model.CheDoVanHanh.HasValue)
        {
            item.CheDoVanHanh = model.CheDoVanHanh.Value > 2 ? (byte)2 : model.CheDoVanHanh.Value;
        }
        var oldImei = item.MaIMEI;
        if (model.MaIMEI != null)
        {
            var newImei = string.IsNullOrWhiteSpace(model.MaIMEI) ? null : model.MaIMEI.Trim();
            if (newImei != null && await _context.TuChieuSang.AnyAsync(x => x.MaTu != id && x.MaIMEI == newImei))
            {
                return Conflict(new { message = $"Mã IMEI '{newImei}' đã được gán cho tủ chiếu sáng khác." });
            }
            item.MaIMEI = newImei;
        }
        if (model.MoTa != null) item.MoTa = model.MoTa.Trim();
        item.NgayCapNhat = DateTime.Now;

        await _context.SaveChangesAsync();

        var imeiChanged = !string.Equals(oldImei ?? "", item.MaIMEI ?? "", StringComparison.Ordinal);
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung,
            imeiChanged ? "THAY_THIET_BI" : "CAP_NHAT_TU_CHIEU_SANG",
            "TuChieuSang",
            item.MaTu,
            imeiChanged
                ? $"Cập nhật tủ {item.TenTu} ({item.MaTu}) & đổi IMEI: [{oldImei ?? "Trống"}] -> [{item.MaIMEI ?? "Trống"}]."
                : $"Cập nhật thông tin tủ chiếu sáng: {item.TenTu} ({item.MaTu}).");

        return Ok(item);
    }

    // PUT: api/TuChieuSang/TC00001/thay-thiet-bi
    [HttpPut("{id}/thay-thiet-bi")]
    public async Task<ActionResult<TuChieuSang>> ReplaceDevice(string id, [FromBody] ReplaceDeviceImeiRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CABINETS, requireUpdate: true, "Thay thế thiết bị tủ chiếu sáng (đổi IMEI)");
        if (forbidden != null) return forbidden;

        var item = await _context.TuChieuSang.FirstOrDefaultAsync(x => x.MaTu == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tủ chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, item.MaKhuVuc, $"thay thiết bị tủ chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        var newImei = (request.MaIMEIMoi ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(newImei))
        {
            return BadRequest(new { message = "Mã IMEI mới không được để trống." });
        }

        if (await _context.TuChieuSang.AnyAsync(x => x.MaTu != id && x.MaIMEI == newImei))
        {
            return Conflict(new { message = $"Mã IMEI '{newImei}' đã được gán cho tủ chiếu sáng khác." });
        }

        var oldImei = item.MaIMEI;
        item.MaIMEI = newImei;
        if (request.DatLaiTrangThai)
        {
            item.TrangThaiHoatDong = false;
            item.NguonChinh = true;
            item.NguonPhu = 0;
            item.DungLuongAcQuy = null; // Thiết bị mới: chờ HES cập nhật từ gói TELEMETRY đầu tiên
        }
        item.NgayCapNhat = DateTime.Now;
        await _context.SaveChangesAsync();

        var note = string.IsNullOrWhiteSpace(request.GhiChu) ? string.Empty : $" | Ghi chú: {request.GhiChu.Trim()}";
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THAY_THIET_BI", "TuChieuSang", item.MaTu,
            $"Thay thiết bị tủ {item.TenTu} ({item.MaTu}): IMEI [{oldImei ?? "Trống"}] -> [{newImei}]{note}");

        return Ok(item);
    }

    private async Task<(int Routes, int Lamps)> SoftDeleteCabinetsCascadeAsync(List<TuChieuSang> cabinets)
    {
        var now = DateTime.Now;
        var cabIds = cabinets.Select(c => c.MaTu.Trim()).ToList();

        var routes = await _context.TuyenChieuSang
            .Where(r => !r.DaXoa && cabIds.Contains(r.MaTu.Trim()))
            .ToListAsync();
        var routeIds = routes.Select(r => r.MaTuyen.Trim()).ToList();

        var lamps = routeIds.Count == 0
            ? new List<DiemDen>()
            : await _context.DiemDen
                .Where(l => !l.DaXoa && routeIds.Contains(l.MaTuyen.Trim()))
                .ToListAsync();

        foreach (var lamp in lamps)
        {
            lamp.DaXoa = true;
            lamp.MaIMEI = null;
            lamp.TrangThaiHoatDong = 0;
            lamp.DoSang = 0;
            lamp.DienAp = 0;
            lamp.DongDien = 0;
            lamp.CongSuatThucTe = 0;
            lamp.NgayCapNhat = now;
        }

        foreach (var route in routes)
        {
            route.DaXoa = true;
            route.TrangThaiHoatDong = 0;
            route.MucSangHienTai = 0;
            route.NgayCapNhat = now;
        }

        foreach (var cab in cabinets)
        {
            cab.DaXoa = true;
            cab.MaIMEI = null;
            cab.TrangThaiHoatDong = false;
            cab.NgayCapNhat = now;
        }

        await _context.SaveChangesAsync();
        return (routes.Count, lamps.Count);
    }

    // POST: api/TuChieuSang/xoa-nhieu
    [HttpPost("xoa-nhieu")]
    public async Task<IActionResult> DeleteMultiple([FromBody] BulkDeleteTuChieuSangRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CABINETS, requireUpdate: true, "Xóa nhiều tủ chiếu sáng");
        if (forbidden != null) return forbidden;

        var ids = (request?.Ids ?? new List<string>())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (ids.Count == 0)
        {
            return BadRequest(new { message = "Vui lòng chọn ít nhất một tủ chiếu sáng để xóa." });
        }

        var cabinets = await _context.TuChieuSang
            .Where(x => !x.DaXoa && ids.Contains(x.MaTu.Trim()))
            .ToListAsync();

        if (cabinets.Count == 0)
        {
            return NotFound(new { message = "Không tìm thấy tủ chiếu sáng hợp lệ để xóa." });
        }

        foreach (var cab in cabinets)
        {
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, cab.MaKhuVuc, $"xóa tủ chiếu sáng {cab.MaTu}");
            if (areaForbidden != null) return areaForbidden;
        }

        var (routeCount, lampCount) = await SoftDeleteCabinetsCascadeAsync(cabinets);
        var deletedCodes = cabinets.Select(c => c.MaTu.Trim()).ToList();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_NHIEU_TU_CHIEU_SANG", "TuChieuSang", string.Join(",", deletedCodes),
            $"Xóa mềm {cabinets.Count} tủ ({string.Join(", ", deletedCodes)}) cùng {routeCount} tuyến, {lampCount} điểm đèn.");

        return Ok(new
        {
            message = $"Đã xóa mềm {cabinets.Count} tủ ({routeCount} tuyến, {lampCount} đèn).",
            deletedCabinetsCount = cabinets.Count,
            deletedRoutesCount = routeCount,
            deletedLampsCount = lampCount
        });
    }

    // DELETE: api/TuChieuSang/TC00001
    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_CABINETS, requireUpdate: true, "Xóa tủ chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.TuChieuSang.FirstOrDefaultAsync(x => x.MaTu == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tủ chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, item.MaKhuVuc, $"xóa tủ chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        var (routeCount, lampCount) = await SoftDeleteCabinetsCascadeAsync(new List<TuChieuSang> { item });

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_TU_CHIEU_SANG", "TuChieuSang", id,
            $"Xóa mềm tủ chiếu sáng {item.TenTu} ({id}) cùng {routeCount} tuyến, {lampCount} điểm đèn.");

        return Ok(new
        {
            message = $"Đã xóa mềm tủ {id} ({routeCount} tuyến, {lampCount} đèn).",
            deletedRoutesCount = routeCount,
            deletedLampsCount = lampCount
        });
    }
}
