using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

public class CreateTuyenChieuSangRequest
{
    public string? MaTuyen { get; set; }
    public string TenTuyen { get; set; } = string.Empty;
    public string ViTri { get; set; } = string.Empty;
    public string? MoTa { get; set; }
    public int? ChieuDai { get; set; }
    public string? HinhDangGeoJson { get; set; }
    public string MaTu { get; set; } = string.Empty;
}

public class UpdateTuyenChieuSangRequest
{
    public string? TenTuyen { get; set; }
    public string? ViTri { get; set; }
    public byte? TrangThaiHoatDong { get; set; }
    public string? MoTa { get; set; }
    public int? ChieuDai { get; set; }
    public string? HinhDangGeoJson { get; set; }
    public byte? MucSangHienTai { get; set; }
    public string? MaTu { get; set; }
}

public class BulkDeleteTuyenChieuSangRequest
{
    public List<string> Ids { get; set; } = new();
}

[ApiController]
[Route("api/[controller]")]
public class TuyenChieuSangController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public TuyenChieuSangController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/TuyenChieuSang
    [HttpGet]
    public async Task<ActionResult<IEnumerable<TuyenChieuSang>>> GetAll([FromQuery] string? maTu)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.TuyenChieuSang.AsNoTracking().Where(x => !x.DaXoa);
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x => _context.TuChieuSang.Any(c => c.MaTu == x.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea));
        }

        if (!string.IsNullOrEmpty(maTu))
        {
            query = query.Where(x => x.MaTu == maTu);
        }
        return await query.ToListAsync();
    }

    // GET: api/TuyenChieuSang/next-code
    [HttpGet("next-code")]
    public async Task<ActionResult<object>> GetNextCode()
    {
        var nextCode = await GenerateNextRouteCodeAsync();
        return Ok(new { code = nextCode });
    }

    // GET: api/TuyenChieuSang/TCS00001
    [HttpGet("{id}")]
    public async Task<ActionResult<TuyenChieuSang>> GetById(string id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.TuyenChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTuyen == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tuyến chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureCabinetAccessAsync(_context, caller, item.MaTu, $"tuyến chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        return Ok(item);
    }

    private static void NormalizeRouteState(TuyenChieuSang model)
    {
        if (model.TrangThaiHoatDong > 2)
        {
            model.TrangThaiHoatDong = 2;
        }

        if (model.ChieuDai.HasValue && model.ChieuDai.Value <= 0)
        {
            model.ChieuDai = null;
        }

        if (model.MucSangHienTai.HasValue)
        {
            model.MucSangHienTai = (byte)Math.Clamp((int)model.MucSangHienTai.Value, 0, 100);
        }
    }

    private static bool IsCabinetGridReady(TuChieuSang? cabinet) =>
        cabinet is not null && cabinet.TrangThaiHoatDong && cabinet.NguonChinh && cabinet.NguonPhu == 0;

    private static bool IsValidRouteGeometry(string? geoJson)
    {
        if (string.IsNullOrWhiteSpace(geoJson)) return true;

        try
        {
            using var document = JsonDocument.Parse(geoJson);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("type", out var type) ||
                type.ValueKind != JsonValueKind.String ||
                type.GetString() != "LineString" ||
                !root.TryGetProperty("coordinates", out var coordinates) ||
                coordinates.ValueKind != JsonValueKind.Array || coordinates.GetArrayLength() < 2)
            {
                return false;
            }

            foreach (var point in coordinates.EnumerateArray())
            {
                if (point.ValueKind != JsonValueKind.Array || point.GetArrayLength() < 2) return false;
                var values = point.EnumerateArray().ToArray();
                if (!values[0].TryGetDouble(out var longitude) ||
                    !values[1].TryGetDouble(out var latitude) ||
                    longitude is < -180 or > 180 || latitude is < -90 or > 90)
                {
                    return false;
                }
            }

            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private async Task<string> GenerateNextRouteCodeAsync()
    {
        var existingCodes = await _context.TuyenChieuSang.AsNoTracking()
            .Select(x => x.MaTuyen)
            .ToListAsync();

        var maxNum = 0;
        foreach (var raw in existingCodes)
        {
            var code = (raw ?? string.Empty).Trim();
            if (code.StartsWith("TCS", StringComparison.OrdinalIgnoreCase) &&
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
            candidate = $"TCS{maxNum:D5}";
        } while (existingCodes.Any(x => string.Equals((x ?? string.Empty).Trim(), candidate, StringComparison.OrdinalIgnoreCase)));

        return candidate;
    }

    // POST: api/TuyenChieuSang
    [HttpPost]
    public async Task<ActionResult<TuyenChieuSang>> Create([FromBody] CreateTuyenChieuSangRequest req)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_ROUTES, requireUpdate: true, "Thêm mới tuyến chiếu sáng");
        if (forbidden != null) return forbidden;

        if (string.IsNullOrWhiteSpace(req.MaTu))
        {
            return BadRequest(new { message = "Mã tủ không được để trống." });
        }

        if (string.IsNullOrWhiteSpace(req.TenTuyen) || string.IsNullOrWhiteSpace(req.ViTri))
        {
            return BadRequest(new { message = "Tên tuyến và vị trí không được để trống." });
        }
        if (!IsValidRouteGeometry(req.HinhDangGeoJson))
        {
            return BadRequest(new { message = "Hình học tuyến phải là GeoJSON LineString hợp lệ với ít nhất 2 tọa độ [kinh độ, vĩ độ]." });
        }

        var maTuyen = string.IsNullOrWhiteSpace(req.MaTuyen)
            ? await GenerateNextRouteCodeAsync()
            : req.MaTuyen.Trim();

        var model = new TuyenChieuSang
        {
            MaTuyen = maTuyen,
            TenTuyen = req.TenTuyen.Trim(),
            ViTri = req.ViTri.Trim(),
            TrangThaiHoatDong = 0, // Mặc định chưa hoạt động khi mới tạo
            MoTa = string.IsNullOrWhiteSpace(req.MoTa) ? null : req.MoTa.Trim(),
            ChieuDai = req.ChieuDai,
            HinhDangGeoJson = string.IsNullOrWhiteSpace(req.HinhDangGeoJson) ? null : req.HinhDangGeoJson.Trim(),
            MucSangHienTai = 0,
            DaXoa = false,
            NgayTao = DateTime.Now,
            NgayCapNhat = null,
            MaTu = req.MaTu.Trim()
        };
        NormalizeRouteState(model);

        var exists = await _context.TuyenChieuSang.AnyAsync(x => x.MaTuyen == model.MaTuyen);
        if (exists)
        {
            if (string.IsNullOrWhiteSpace(req.MaTuyen))
            {
                model.MaTuyen = await GenerateNextRouteCodeAsync();
            }
            else
            {
                return Conflict(new { message = $"Mã tuyến đã tồn tại: {model.MaTuyen}" });
            }
        }

        var ownerCabinet = await _context.TuChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTu == model.MaTu && !x.DaXoa);
        if (ownerCabinet == null)
        {
            return BadRequest(new { message = $"Không tìm thấy tủ chiếu sáng: {model.MaTu}" });
        }

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, ownerCabinet.MaKhuVuc, $"tạo tuyến chiếu sáng thuộc tủ {model.MaTu}");
        if (areaForbidden != null) return areaForbidden;

        _context.TuyenChieuSang.Add(model);
        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THEM_TUYEN_CHIEU_SANG", "TuyenChieuSang", model.MaTuyen,
            $"Thêm mới tuyến chiếu sáng: {model.TenTuyen} ({model.MaTuyen}).");

        return CreatedAtAction(nameof(GetById), new { id = model.MaTuyen }, model);
    }

    // PUT: api/TuyenChieuSang/TCS00001
    [HttpPut("{id}")]
    public async Task<ActionResult<TuyenChieuSang>> Update(string id, [FromBody] UpdateTuyenChieuSangRequest model)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_ROUTES, requireUpdate: true, "Cập nhật thông tin tuyến chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.TuyenChieuSang.FirstOrDefaultAsync(x => x.MaTuyen == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tuyến chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureCabinetAccessAsync(_context, caller, item.MaTu, $"cập nhật tuyến chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        if (!string.IsNullOrWhiteSpace(model.TenTuyen)) item.TenTuyen = model.TenTuyen.Trim();
        if (!string.IsNullOrWhiteSpace(model.ViTri)) item.ViTri = model.ViTri.Trim();
        if (model.HinhDangGeoJson != null)
        {
            if (!IsValidRouteGeometry(model.HinhDangGeoJson))
            {
                return BadRequest(new { message = "Hình học tuyến phải là GeoJSON LineString hợp lệ với ít nhất 2 tọa độ [kinh độ, vĩ độ]." });
            }
            item.HinhDangGeoJson = string.IsNullOrWhiteSpace(model.HinhDangGeoJson)
                ? null
                : model.HinhDangGeoJson.Trim();
        }
        if (!string.IsNullOrWhiteSpace(model.MaTu))
        {
            var cabCode = model.MaTu.Trim();
            var targetAreaForbidden = await RbacHelper.EnsureCabinetAccessAsync(_context, caller, cabCode, $"chuyển tuyến {id} sang tủ {cabCode}");
            if (targetAreaForbidden != null) return targetAreaForbidden;

            var cabExists = await _context.TuChieuSang.AnyAsync(x => x.MaTu == cabCode);
            if (cabExists)
            {
                item.MaTu = cabCode;
            }
        }
        if (model.TrangThaiHoatDong.HasValue)
        {
            item.TrangThaiHoatDong = model.TrangThaiHoatDong.Value > 2 ? (byte)2 : model.TrangThaiHoatDong.Value;
        }
        if (model.ChieuDai.HasValue) item.ChieuDai = model.ChieuDai;
        if (model.MucSangHienTai.HasValue)
        {
            item.MucSangHienTai = (byte)Math.Clamp((int)model.MucSangHienTai.Value, 0, 100);
        }

        var ownerCabinet = await _context.TuChieuSang.AsNoTracking().FirstOrDefaultAsync(x => x.MaTu == item.MaTu && !x.DaXoa);
        if (!IsCabinetGridReady(ownerCabinet) && (item.TrangThaiHoatDong == 1 || (item.MucSangHienTai ?? 0) > 0))
        {
            return BadRequest(new { message = $"Tủ {item.MaTu} hiện không ở trạng thái Online điện lưới (1,1,0) nên tuyến không thể hoạt động." });
        }
        if (model.MoTa != null) item.MoTa = model.MoTa.Trim();
        item.NgayCapNhat = DateTime.Now;

        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "CAP_NHAT_TUYEN_CHIEU_SANG", "TuyenChieuSang", item.MaTuyen,
            $"Cập nhật thông tin tuyến chiếu sáng: {item.TenTuyen} ({item.MaTuyen}).");

        return Ok(item);
    }

    private async Task<int> SoftDeleteRoutesAndLampsAsync(List<TuyenChieuSang> routes)
    {
        var routeIds = routes.Select(r => r.MaTuyen.Trim()).ToList();
        var now = DateTime.Now;
        var childLamps = await _context.DiemDen
            .Where(x => !x.DaXoa && routeIds.Contains(x.MaTuyen.Trim()))
            .ToListAsync();

        foreach (var lamp in childLamps)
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

        await _context.SaveChangesAsync();
        return childLamps.Count;
    }

    // POST: api/TuyenChieuSang/xoa-nhieu
    [HttpPost("xoa-nhieu")]
    public async Task<IActionResult> DeleteMultiple([FromBody] BulkDeleteTuyenChieuSangRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_ROUTES, requireUpdate: true, "Xóa nhiều tuyến chiếu sáng");
        if (forbidden != null) return forbidden;

        var ids = (request?.Ids ?? new List<string>())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (ids.Count == 0)
        {
            return BadRequest(new { message = "Vui lòng chọn ít nhất một tuyến chiếu sáng để xóa." });
        }

        var routes = await _context.TuyenChieuSang
            .Where(x => !x.DaXoa && ids.Contains(x.MaTuyen.Trim()))
            .ToListAsync();

        if (routes.Count == 0)
        {
            return NotFound(new { message = "Không tìm thấy tuyến chiếu sáng hợp lệ để xóa." });
        }

        foreach (var route in routes)
        {
            var areaForbidden = await RbacHelper.EnsureCabinetAccessAsync(_context, caller, route.MaTu, $"xóa tuyến chiếu sáng {route.MaTuyen}");
            if (areaForbidden != null) return areaForbidden;
        }

        var deletedLampsCount = await SoftDeleteRoutesAndLampsAsync(routes);
        var deletedRouteCodes = routes.Select(r => r.MaTuyen.Trim()).ToList();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_NHIEU_TUYEN_CHIEU_SANG", "TuyenChieuSang", string.Join(",", deletedRouteCodes),
            $"Xóa mềm {routes.Count} tuyến ({string.Join(", ", deletedRouteCodes)}) cùng {deletedLampsCount} điểm đèn trực thuộc.");

        return Ok(new
        {
            message = deletedLampsCount > 0
                ? $"Đã xóa mềm {routes.Count} tuyến và {deletedLampsCount} điểm đèn trực thuộc."
                : $"Đã xóa mềm {routes.Count} tuyến chiếu sáng.",
            deletedRoutesCount = routes.Count,
            deletedLampsCount
        });
    }

    // DELETE: api/TuyenChieuSang/TCS00001
    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_ROUTES, requireUpdate: true, "Xóa tuyến chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.TuyenChieuSang.FirstOrDefaultAsync(x => x.MaTuyen == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy tuyến chiếu sáng với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureCabinetAccessAsync(_context, caller, item.MaTu, $"xóa tuyến chiếu sáng {id}");
        if (areaForbidden != null) return areaForbidden;

        var deletedLampsCount = await SoftDeleteRoutesAndLampsAsync(new List<TuyenChieuSang> { item });

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_TUYEN_CHIEU_SANG", "TuyenChieuSang", id,
            $"Xóa mềm tuyến chiếu sáng {item.TenTuyen} ({id}) cùng {deletedLampsCount} điểm đèn trực thuộc.");

        return Ok(new
        {
            message = deletedLampsCount > 0
                ? $"Đã xóa mềm tuyến {id} và {deletedLampsCount} điểm đèn trực thuộc."
                : $"Đã xóa mềm tuyến {id}.",
            deletedLampsCount
        });
    }
}
