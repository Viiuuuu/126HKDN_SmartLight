using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

public class CreateDiemDenRequest
{
    public string? MaDen { get; set; }
    public string TenDen { get; set; } = string.Empty;
    public string? LoaiBongDen { get; set; }
    public string ViTri { get; set; } = string.Empty;
    public decimal? ViDo { get; set; }
    public decimal? KinhDo { get; set; }
    public decimal? CongSuat { get; set; }
    public string? MaIMEI { get; set; }
    public string? MoTa { get; set; }
    public string MaTuyen { get; set; } = string.Empty;
}

public class BulkDeleteDiemDenRequest
{
    public List<string> Ids { get; set; } = new();
}

public class UpdateDiemDenRequest
{
    public string? TenDen { get; set; }
    public string? LoaiBongDen { get; set; }
    public string? ViTri { get; set; }
    public decimal? ViDo { get; set; }
    public decimal? KinhDo { get; set; }
    public decimal? CongSuat { get; set; }
    public decimal? DienAp { get; set; }
    public decimal? DongDien { get; set; }
    public decimal? CongSuatThucTe { get; set; }
    public decimal? NhietDoLed { get; set; }
    public DateTime? LanDoCuoi { get; set; }
    public byte? DoSang { get; set; }
    public byte? TrangThaiHoatDong { get; set; }
    public string? MaIMEI { get; set; }
    public string? MoTa { get; set; }
    public string? MaTuyen { get; set; }
}

[ApiController]
[Route("api/[controller]")]
public class DiemDenController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public DiemDenController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/DiemDen
    [HttpGet]
    public async Task<ActionResult<IEnumerable<DiemDen>>> GetAll([FromQuery] string? maTuyen)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.DiemDen.AsNoTracking().Where(x => !x.DaXoa);
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x => _context.TuyenChieuSang.Any(tr =>
                tr.MaTuyen == x.MaTuyen && !tr.DaXoa &&
                _context.TuChieuSang.Any(c => c.MaTu == tr.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea)));
        }

        if (!string.IsNullOrEmpty(maTuyen))
        {
            query = query.Where(x => x.MaTuyen == maTuyen);
        }
        return await query.ToListAsync();
    }

    // GET: api/DiemDen/dieu-khien?maTu=... | ?maTuyen=... | ?maDen=...
    [HttpGet("dieu-khien")]
    public async Task<ActionResult<IEnumerable<DiemDenControlDto>>> GetForControl(
        [FromQuery] string? maTu,
        [FromQuery] string? maTuyen,
        [FromQuery] string? maDen)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var targetCount = new[] { maTu, maTuyen, maDen }.Count(value => !string.IsNullOrWhiteSpace(value));
        if (targetCount != 1)
        {
            return BadRequest(new { message = "Cần chọn đúng một tủ, tuyến hoặc điểm đèn để tải dữ liệu điều khiển." });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, maTu, maTuyen, maDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, "dữ liệu điều khiển thiết bị");
            if (areaForbidden != null) return areaForbidden;
        }

        var query = _context.DiemDen.AsNoTracking().Where(light => !light.DaXoa);
        if (!string.IsNullOrWhiteSpace(maTu))
        {
            query = query.Where(light => _context.TuyenChieuSang.Any(route =>
                route.MaTuyen == light.MaTuyen && route.MaTu == maTu && !route.DaXoa));
        }
        else if (!string.IsNullOrWhiteSpace(maTuyen))
        {
            query = query.Where(light => light.MaTuyen == maTuyen);
        }
        else
        {
            query = query.Where(light => light.MaDen == maDen);
        }

        var monitoring = _context.DuLieuGiamSatDen.AsNoTracking();
        var result = await query
            .OrderBy(light => light.MaDen)
            .Select(light => new DiemDenControlDto
            {
                MaDen = light.MaDen,
                TenDen = light.TenDen,
                ViTri = light.ViTri,
                MaTuyen = light.MaTuyen,
                MaIMEI = light.MaIMEI,
                TrangThaiHoatDong = light.TrangThaiHoatDong,
                DoSang = monitoring
                    .Where(data => data.MaDen == light.MaDen)
                    .OrderByDescending(data => data.ThoiGianDo)
                    .Select(data => (byte?)data.DoSang)
                    .FirstOrDefault() ?? light.DoSang,
                ThoiGianDo = monitoring
                    .Where(data => data.MaDen == light.MaDen)
                    .OrderByDescending(data => data.ThoiGianDo)
                    .Select(data => (DateTime?)data.ThoiGianDo)
                    .FirstOrDefault()
            })
            .ToListAsync();

        return Ok(result);
    }

    // GET: api/DiemDen/next-code
    [HttpGet("next-code")]
    public async Task<ActionResult<object>> GetNextCode()
    {
        var nextCode = await GenerateNextLampCodeAsync();
        return Ok(new { code = nextCode });
    }

    // GET: api/DiemDen/DEN00001
    [HttpGet("{id}")]
    public async Task<ActionResult<DiemDen>> GetById(string id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.DiemDen.AsNoTracking().FirstOrDefaultAsync(x => x.MaDen == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy điểm đèn với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, item.MaTuyen, $"điểm đèn {id}");
        if (areaForbidden != null) return areaForbidden;

        return Ok(item);
    }

    private static void NormalizeLampState(DiemDen model)
    {
        if (model.TrangThaiHoatDong > 2)
        {
            model.TrangThaiHoatDong = 2;
        }

        if (model.DoSang.HasValue)
        {
            model.DoSang = (byte)Math.Clamp((int)model.DoSang.Value, 0, 100);
        }

        if (model.CongSuat.HasValue && model.CongSuat.Value <= 0)
        {
            model.CongSuat = null;
        }

        if (model.ViDo.HasValue != model.KinhDo.HasValue)
        {
            model.ViDo = null;
            model.KinhDo = null;
        }
    }

    private async Task<(bool Ready, string? Reason)> CheckParentRouteAndCabinetReadyAsync(string maTuyen)
    {
        var route = await _context.TuyenChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTuyen == maTuyen && !x.DaXoa);
        if (route == null) return (false, $"Không tìm thấy tuyến chiếu sáng: {maTuyen}");
        if (route.TrangThaiHoatDong == 2) return (false, $"Tuyến {maTuyen} đang gặp sự cố.");

        var cabinet = await _context.TuChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTu == route.MaTu && !x.DaXoa);
        if (cabinet == null || !cabinet.TrangThaiHoatDong || !cabinet.NguonChinh || cabinet.NguonPhu != 0)
        {
            return (false, $"Tủ {route.MaTu} hiện không ở trạng thái Online điện lưới (1,1,0) nên tuyến và điểm đèn không thể hoạt động.");
        }
        return (true, null);
    }

    private async Task<string> GenerateNextLampCodeAsync()
    {
        var existingCodes = await _context.DiemDen.AsNoTracking()
            .Select(x => x.MaDen)
            .ToListAsync();

        var maxNum = 0;
        foreach (var raw in existingCodes)
        {
            var code = (raw ?? string.Empty).Trim();
            if (code.StartsWith("DEN", StringComparison.OrdinalIgnoreCase) &&
                int.TryParse(code.AsSpan(3), out var num) &&
                num > maxNum)
            {
                maxNum = num;
            }
        }

        string candidate;
        do
        {
            maxNum++;
            candidate = $"DEN{maxNum:D5}";
        } while (existingCodes.Any(x => string.Equals((x ?? string.Empty).Trim(), candidate, StringComparison.OrdinalIgnoreCase)));

        return candidate;
    }

    // POST: api/DiemDen
    [HttpPost]
    public async Task<ActionResult<DiemDen>> Create([FromBody] CreateDiemDenRequest req)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_LIGHTS, requireUpdate: true, "Thêm mới điểm đèn");
        if (forbidden != null) return forbidden;

        if (string.IsNullOrWhiteSpace(req.MaTuyen))
        {
            return BadRequest(new { message = "Mã tuyến chiếu sáng không được để trống." });
        }

        if (string.IsNullOrWhiteSpace(req.TenDen) || string.IsNullOrWhiteSpace(req.ViTri))
        {
            return BadRequest(new { message = "Tên điểm đèn và vị trí không được để trống." });
        }

        var maDen = string.IsNullOrWhiteSpace(req.MaDen)
            ? await GenerateNextLampCodeAsync()
            : req.MaDen.Trim();

        var model = new DiemDen
        {
            MaDen = maDen,
            TenDen = req.TenDen.Trim(),
            LoaiBongDen = string.IsNullOrWhiteSpace(req.LoaiBongDen) ? "LED" : req.LoaiBongDen.Trim(),
            ViTri = req.ViTri.Trim(),
            ViDo = req.ViDo,
            KinhDo = req.KinhDo,
            CongSuat = req.CongSuat,
            DienAp = 0m,
            DongDien = 0m,
            CongSuatThucTe = 0m,
            NhietDoLed = null,
            LanDoCuoi = null,
            DoSang = 0,
            TrangThaiHoatDong = 0, // Mặc định chưa hoạt động khi mới tạo
            MaIMEI = string.IsNullOrWhiteSpace(req.MaIMEI) ? null : req.MaIMEI.Trim(),
            MoTa = string.IsNullOrWhiteSpace(req.MoTa) ? null : req.MoTa.Trim(),
            DaXoa = false,
            NgayTao = DateTime.Now,
            NgayCapNhat = null,
            MaTuyen = req.MaTuyen.Trim()
        };
        NormalizeLampState(model);

        var exists = await _context.DiemDen.AnyAsync(x => x.MaDen == model.MaDen);
        if (exists)
        {
            if (string.IsNullOrWhiteSpace(req.MaDen))
            {
                model.MaDen = await GenerateNextLampCodeAsync();
            }
            else
            {
                return Conflict(new { message = $"Mã điểm đèn đã tồn tại: {model.MaDen}" });
            }
        }

        if (model.MaIMEI != null && await _context.DiemDen.AnyAsync(x => x.MaIMEI == model.MaIMEI))
        {
            return Conflict(new { message = $"Mã IMEI '{model.MaIMEI}' đã được gán cho điểm đèn khác." });
        }

        var routeExists = await _context.TuyenChieuSang.AnyAsync(x => x.MaTuyen == model.MaTuyen && !x.DaXoa);
        if (!routeExists)
        {
            return BadRequest(new { message = $"Không tìm thấy tuyến chiếu sáng: {model.MaTuyen}" });
        }

        var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, model.MaTuyen, $"tạo điểm đèn thuộc tuyến {model.MaTuyen}");
        if (areaForbidden != null) return areaForbidden;

        _context.DiemDen.Add(model);
        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THEM_DIEM_DEN", "DiemDen", model.MaDen,
            $"Thêm mới điểm đèn: {model.TenDen} ({model.MaDen}).");

        return CreatedAtAction(nameof(GetById), new { id = model.MaDen }, model);
    }

    // PUT: api/DiemDen/DEN00001
    [HttpPut("{id}")]
    public async Task<ActionResult<DiemDen>> Update(string id, [FromBody] UpdateDiemDenRequest model)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_LIGHTS, requireUpdate: true, "Cập nhật thông tin điểm đèn");
        if (forbidden != null) return forbidden;

        var item = await _context.DiemDen.FirstOrDefaultAsync(x => x.MaDen == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy điểm đèn với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, item.MaTuyen, $"cập nhật điểm đèn {id}");
        if (areaForbidden != null) return areaForbidden;

        if (!string.IsNullOrWhiteSpace(model.TenDen)) item.TenDen = model.TenDen.Trim();
        if (!string.IsNullOrWhiteSpace(model.LoaiBongDen)) item.LoaiBongDen = model.LoaiBongDen.Trim();
        if (!string.IsNullOrWhiteSpace(model.ViTri)) item.ViTri = model.ViTri.Trim();
        if (!string.IsNullOrWhiteSpace(model.MaTuyen))
        {
            var routeCode = model.MaTuyen.Trim();
            var targetAreaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, routeCode, $"chuyển điểm đèn {id} sang tuyến {routeCode}");
            if (targetAreaForbidden != null) return targetAreaForbidden;

            var routeExists = await _context.TuyenChieuSang.AnyAsync(x => x.MaTuyen == routeCode);
            if (routeExists)
            {
                item.MaTuyen = routeCode;
            }
        }
        if (model.ViDo.HasValue) item.ViDo = model.ViDo;
        if (model.KinhDo.HasValue) item.KinhDo = model.KinhDo;
        if (model.CongSuat.HasValue) item.CongSuat = model.CongSuat > 0 ? model.CongSuat : null;
        if (model.DienAp.HasValue) item.DienAp = model.DienAp;
        if (model.DongDien.HasValue) item.DongDien = model.DongDien;
        if (model.CongSuatThucTe.HasValue) item.CongSuatThucTe = model.CongSuatThucTe;
        if (model.NhietDoLed.HasValue) item.NhietDoLed = model.NhietDoLed;
        if (model.DoSang.HasValue) item.DoSang = (byte)Math.Clamp((int)model.DoSang.Value, 0, 100);
        if (model.TrangThaiHoatDong.HasValue)
        {
            item.TrangThaiHoatDong = model.TrangThaiHoatDong.Value > 2 ? (byte)2 : model.TrangThaiHoatDong.Value;
        }

        if (item.TrangThaiHoatDong == 1 || (item.DoSang ?? 0) > 0)
        {
            var (ready, reason) = await CheckParentRouteAndCabinetReadyAsync(item.MaTuyen);
            if (!ready) return BadRequest(new { message = reason });
        }
        if (model.LanDoCuoi.HasValue) item.LanDoCuoi = model.LanDoCuoi;
        var oldImei = item.MaIMEI;
        if (model.MaIMEI != null)
        {
            var newImei = string.IsNullOrWhiteSpace(model.MaIMEI) ? null : model.MaIMEI.Trim();
            if (newImei != null && await _context.DiemDen.AnyAsync(x => x.MaDen != id && x.MaIMEI == newImei))
            {
                return Conflict(new { message = $"Mã IMEI '{newImei}' đã được gán cho điểm đèn khác." });
            }
            item.MaIMEI = newImei;
        }
        if (model.MoTa != null) item.MoTa = model.MoTa.Trim();
        item.NgayCapNhat = DateTime.Now;

        await _context.SaveChangesAsync();

        var imeiChanged = !string.Equals(oldImei ?? "", item.MaIMEI ?? "", StringComparison.Ordinal);
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung,
            imeiChanged ? "THAY_THIET_BI" : "CAP_NHAT_DIEM_DEN",
            "DiemDen",
            item.MaDen,
            imeiChanged
                ? $"Cập nhật điểm đèn {item.TenDen} ({item.MaDen}) & đổi IMEI: [{oldImei ?? "Trống"}] -> [{item.MaIMEI ?? "Trống"}]."
                : $"Cập nhật thông tin điểm đèn: {item.TenDen} ({item.MaDen}).");

        return Ok(item);
    }

    // PUT: api/DiemDen/DEN00001/thay-thiet-bi
    [HttpPut("{id}/thay-thiet-bi")]
    public async Task<ActionResult<DiemDen>> ReplaceDevice(string id, [FromBody] ReplaceDeviceImeiRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_LIGHTS, requireUpdate: true, "Thay thế thiết bị điểm đèn (đổi IMEI)");
        if (forbidden != null) return forbidden;

        var item = await _context.DiemDen.FirstOrDefaultAsync(x => x.MaDen == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy điểm đèn với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, item.MaTuyen, $"thay thiết bị điểm đèn {id}");
        if (areaForbidden != null) return areaForbidden;

        var newImei = (request.MaIMEIMoi ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(newImei))
        {
            return BadRequest(new { message = "Mã IMEI mới không được để trống." });
        }

        if (await _context.DiemDen.AnyAsync(x => x.MaDen != id && x.MaIMEI == newImei))
        {
            return Conflict(new { message = $"Mã IMEI '{newImei}' đã được gán cho điểm đèn khác." });
        }

        var oldImei = item.MaIMEI;
        item.MaIMEI = newImei;
        if (request.DatLaiTrangThai && item.TrangThaiHoatDong == 2)
        {
            item.TrangThaiHoatDong = 0; // Reset tu Su co ve Khong hoat dong sau khi thay thiet bi moi
            item.DoSang = 0;
        }
        item.NgayCapNhat = DateTime.Now;
        await _context.SaveChangesAsync();

        var note = string.IsNullOrWhiteSpace(request.GhiChu) ? string.Empty : $" | Ghi chú: {request.GhiChu.Trim()}";
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THAY_THIET_BI", "DiemDen", item.MaDen,
            $"Thay thiết bị điểm đèn {item.TenDen} ({item.MaDen}): IMEI [{oldImei ?? "Trống"}] -> [{newImei}]{note}");

        return Ok(item);
    }

    private async Task SoftDeleteLampsAsync(IEnumerable<DiemDen> lamps)
    {
        var now = DateTime.Now;
        foreach (var item in lamps)
        {
            item.DaXoa = true;
            item.MaIMEI = null;
            item.TrangThaiHoatDong = 0;
            item.DoSang = 0;
            item.DienAp = 0;
            item.DongDien = 0;
            item.CongSuatThucTe = 0;
            item.NgayCapNhat = now;
        }
        await _context.SaveChangesAsync();
    }

    // POST: api/DiemDen/xoa-nhieu
    [HttpPost("xoa-nhieu")]
    public async Task<IActionResult> DeleteMultiple([FromBody] BulkDeleteDiemDenRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_LIGHTS, requireUpdate: true, "Xóa nhiều điểm đèn");
        if (forbidden != null) return forbidden;

        var ids = (request?.Ids ?? new List<string>())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (ids.Count == 0)
        {
            return BadRequest(new { message = "Vui lòng chọn ít nhất một điểm đèn để xóa." });
        }

        var lamps = await _context.DiemDen
            .Where(x => !x.DaXoa && ids.Contains(x.MaDen.Trim()))
            .ToListAsync();

        if (lamps.Count == 0)
        {
            return NotFound(new { message = "Không tìm thấy điểm đèn hợp lệ để xóa." });
        }

        foreach (var lamp in lamps)
        {
            var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, lamp.MaTuyen, $"xóa điểm đèn {lamp.MaDen}");
            if (areaForbidden != null) return areaForbidden;
        }

        await SoftDeleteLampsAsync(lamps);
        var deletedCodes = lamps.Select(l => l.MaDen.Trim()).ToList();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_NHIEU_DIEM_DEN", "DiemDen", string.Join(",", deletedCodes),
            $"Xóa mềm {lamps.Count} điểm đèn: {string.Join(", ", deletedCodes)}.");

        return Ok(new
        {
            message = $"Đã xóa mềm {lamps.Count} điểm đèn.",
            deletedCount = lamps.Count
        });
    }

    // DELETE: api/DiemDen/DEN00001
    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_LIGHTS, requireUpdate: true, "Xóa điểm đèn");
        if (forbidden != null) return forbidden;

        var item = await _context.DiemDen.FirstOrDefaultAsync(x => x.MaDen == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy điểm đèn với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureRouteAccessAsync(_context, caller, item.MaTuyen, $"xóa điểm đèn {id}");
        if (areaForbidden != null) return areaForbidden;

        await SoftDeleteLampsAsync(new[] { item });

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_DIEM_DEN", "DiemDen", id,
            $"Xóa mềm điểm đèn: {item.TenDen} ({id}).");

        return Ok(new { message = $"Đã xóa mềm điểm đèn {id}." });
    }
}

public sealed class DiemDenControlDto
{
    public string MaDen { get; set; } = string.Empty;
    public string TenDen { get; set; } = string.Empty;
    public string ViTri { get; set; } = string.Empty;
    public string MaTuyen { get; set; } = string.Empty;
    public string? MaIMEI { get; set; }
    public byte TrangThaiHoatDong { get; set; }
    public byte? DoSang { get; set; }
    public DateTime? ThoiGianDo { get; set; }
}
