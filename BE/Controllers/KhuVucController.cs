using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

public class CreateKhuVucRequest
{
    public string? MaKhuVuc { get; set; }
    public string TenPhuongXa { get; set; } = string.Empty;
    public string? MoTa { get; set; }
}

public class BulkDeleteKhuVucRequest
{
    public List<string> Ids { get; set; } = new();
}

[ApiController]
[Route("api/[controller]")]
public class KhuVucController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public KhuVucController(SmartLightDbContext context)
    {
        _context = context;
    }

    private async Task<string> GenerateNextAreaCodeAsync()
    {
        var existingCodes = await _context.KhuVuc.AsNoTracking()
            .Select(x => x.MaKhuVuc)
            .ToListAsync();

        var maxNum = 0;
        foreach (var raw in existingCodes)
        {
            var code = (raw ?? string.Empty).Trim();
            if (code.StartsWith("KV", StringComparison.OrdinalIgnoreCase) &&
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
            candidate = $"KV{maxNum:D3}";
        } while (existingCodes.Any(x => string.Equals((x ?? string.Empty).Trim(), candidate, StringComparison.OrdinalIgnoreCase)));

        return candidate;
    }

    // GET: api/KhuVuc
    [HttpGet]
    public async Task<ActionResult<IEnumerable<KhuVuc>>> GetAll()
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.KhuVuc.AsNoTracking().Where(x => !x.DaXoa);
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x => x.MaKhuVuc == scopedArea);
        }

        return await query.ToListAsync();
    }

    // GET: api/KhuVuc/next-code
    [HttpGet("next-code")]
    public async Task<ActionResult<object>> GetNextCode()
    {
        var nextCode = await GenerateNextAreaCodeAsync();
        return Ok(new { code = nextCode });
    }

    // GET: api/KhuVuc/KV001
    [HttpGet("{id}")]
    public async Task<ActionResult<KhuVuc>> GetById(string id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_AREAS, requireUpdate: false, $"Xem chi tiết khu vực {id}");
        if (forbidden != null) return forbidden;

        var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, id, $"khu vực {id}");
        if (areaForbidden != null) return areaForbidden;

        var item = await _context.KhuVuc.AsNoTracking().FirstOrDefaultAsync(x => x.MaKhuVuc == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy khu vực với mã: {id}" });
        }
        return Ok(item);
    }

    // POST: api/KhuVuc
    [HttpPost]
    public async Task<ActionResult<KhuVuc>> Create([FromBody] CreateKhuVucRequest req)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_AREAS, requireUpdate: true, "Thêm mới khu vực chiếu sáng");
        if (forbidden != null) return forbidden;

        if (string.IsNullOrWhiteSpace(req.TenPhuongXa))
        {
            return BadRequest(new { message = "Tên phường / xã không được để trống." });
        }

        var maKhuVuc = string.IsNullOrWhiteSpace(req.MaKhuVuc)
            ? await GenerateNextAreaCodeAsync()
            : req.MaKhuVuc.Trim();

        if (maKhuVuc.Length > 5)
        {
            return BadRequest(new { message = "Mã khu vực tối đa 5 ký tự." });
        }

        var exists = await _context.KhuVuc.AnyAsync(x => x.MaKhuVuc == maKhuVuc);
        if (exists)
        {
            if (string.IsNullOrWhiteSpace(req.MaKhuVuc))
            {
                maKhuVuc = await GenerateNextAreaCodeAsync();
            }
            else
            {
                return Conflict(new { message = $"Mã khu vực đã tồn tại: {maKhuVuc}" });
            }
        }

        var model = new KhuVuc
        {
            MaKhuVuc = maKhuVuc,
            TenPhuongXa = req.TenPhuongXa.Trim(),
            MoTa = string.IsNullOrWhiteSpace(req.MoTa) ? null : req.MoTa.Trim(),
            DaXoa = false,
            NgayTao = DateTime.Now,
            NgayCapNhat = null
        };

        _context.KhuVuc.Add(model);
        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THEM_KHU_VUC", "KhuVuc", model.MaKhuVuc,
            $"Thêm mới khu vực chiếu sáng: {model.TenPhuongXa} ({model.MaKhuVuc}).");

        return CreatedAtAction(nameof(GetById), new { id = model.MaKhuVuc }, model);
    }

    // PUT: api/KhuVuc/KV001
    [HttpPut("{id}")]
    public async Task<ActionResult<KhuVuc>> Update(string id, [FromBody] KhuVuc model)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_AREAS, requireUpdate: true, "Cập nhật thông tin khu vực chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.KhuVuc.FirstOrDefaultAsync(x => x.MaKhuVuc == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy khu vực với mã: {id}" });
        }

        item.TenPhuongXa = string.IsNullOrWhiteSpace(model.TenPhuongXa)
            ? item.TenPhuongXa
            : model.TenPhuongXa.Trim();
        item.MoTa = model.MoTa;
        item.NgayCapNhat = DateTime.Now;

        await _context.SaveChangesAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "CAP_NHAT_KHU_VUC", "KhuVuc", item.MaKhuVuc,
            $"Cập nhật khu vực chiếu sáng: {item.TenPhuongXa} ({item.MaKhuVuc}).");

        return Ok(item);
    }

    private async Task<(int Cabinets, int Routes, int Lamps)> SoftDeleteAreasCascadeAsync(List<KhuVuc> areas)
    {
        var now = DateTime.Now;
        var areaIds = areas.Select(a => a.MaKhuVuc.Trim()).ToList();

        var cabinets = await _context.TuChieuSang
            .Where(c => !c.DaXoa && areaIds.Contains(c.MaKhuVuc.Trim()))
            .ToListAsync();
        var cabIds = cabinets.Select(c => c.MaTu.Trim()).ToList();

        var routes = cabIds.Count == 0
            ? new List<TuyenChieuSang>()
            : await _context.TuyenChieuSang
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

        foreach (var area in areas)
        {
            area.DaXoa = true;
            area.NgayCapNhat = now;
        }

        await _context.SaveChangesAsync();
        return (cabinets.Count, routes.Count, lamps.Count);
    }

    // POST: api/KhuVuc/xoa-nhieu
    [HttpPost("xoa-nhieu")]
    public async Task<IActionResult> DeleteMultiple([FromBody] BulkDeleteKhuVucRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_AREAS, requireUpdate: true, "Xóa nhiều khu vực chiếu sáng");
        if (forbidden != null) return forbidden;

        var ids = (request?.Ids ?? new List<string>())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (ids.Count == 0)
        {
            return BadRequest(new { message = "Vui lòng chọn ít nhất một khu vực để xóa." });
        }

        var areas = await _context.KhuVuc
            .Where(x => !x.DaXoa && ids.Contains(x.MaKhuVuc.Trim()))
            .ToListAsync();

        if (areas.Count == 0)
        {
            return NotFound(new { message = "Không tìm thấy khu vực hợp lệ để xóa." });
        }

        var (cabCount, routeCount, lampCount) = await SoftDeleteAreasCascadeAsync(areas);
        var deletedCodes = areas.Select(a => a.MaKhuVuc.Trim()).ToList();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_NHIEU_KHU_VUC", "KhuVuc", string.Join(",", deletedCodes),
            $"Xóa mềm {areas.Count} khu vực ({string.Join(", ", deletedCodes)}) cùng {cabCount} tủ, {routeCount} tuyến, {lampCount} điểm đèn.");

        return Ok(new
        {
            message = $"Đã xóa mềm {areas.Count} khu vực ({cabCount} tủ, {routeCount} tuyến, {lampCount} đèn).",
            deletedAreasCount = areas.Count,
            deletedCabinetsCount = cabCount,
            deletedRoutesCount = routeCount,
            deletedLampsCount = lampCount
        });
    }

    // DELETE: api/KhuVuc/KV001
    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_AREAS, requireUpdate: true, "Xóa khu vực chiếu sáng");
        if (forbidden != null) return forbidden;

        var item = await _context.KhuVuc.FirstOrDefaultAsync(x => x.MaKhuVuc == id && !x.DaXoa);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy khu vực với mã: {id}" });
        }

        var (cabCount, routeCount, lampCount) = await SoftDeleteAreasCascadeAsync(new List<KhuVuc> { item });

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_KHU_VUC", "KhuVuc", id,
            $"Xóa mềm khu vực {item.TenPhuongXa} ({id}) cùng {cabCount} tủ, {routeCount} tuyến, {lampCount} điểm đèn.");

        return Ok(new
        {
            message = $"Đã xóa mềm khu vực {id} ({cabCount} tủ, {routeCount} tuyến, {lampCount} đèn).",
            deletedCabinetsCount = cabCount,
            deletedRoutesCount = routeCount,
            deletedLampsCount = lampCount
        });
    }
}
