using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

[ApiController]
[Route("api/[controller]")]
public class CanhBaoController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public CanhBaoController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/CanhBao
    [HttpGet]
    public async Task<ActionResult<IEnumerable<CanhBao>>> GetAll(
        [FromQuery] byte? trangThaiXuLy,
        [FromQuery] byte? mucDo,
        [FromQuery] string? maTu,
        [FromQuery] string? maTuyen,
        [FromQuery] string? maDen,
        [FromQuery] int? limit)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.CanhBao.AsNoTracking().AsQueryable();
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

        if (trangThaiXuLy.HasValue)
        {
            query = query.Where(x => x.TrangThaiXuLy == trangThaiXuLy.Value);
        }

        if (mucDo.HasValue)
        {
            query = query.Where(x => x.MucDo == mucDo.Value);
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

        query = query.OrderByDescending(x => x.ThoiGianPhatSinh);

        if (limit.HasValue && limit.Value > 0)
        {
            query = query.Take(limit.Value);
        }

        return await query.ToListAsync();
    }

    // GET: api/CanhBao/1
    [HttpGet("{id}")]
    public async Task<ActionResult<CanhBao>> GetById(long id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.CanhBao.AsNoTracking().FirstOrDefaultAsync(x => x.MaCanhBao == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy cảnh báo với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, item.MaTu, item.MaTuyen, item.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"cảnh báo #{id}");
            if (areaForbidden != null) return areaForbidden;
        }

        return Ok(item);
    }

    // PUT: api/CanhBao/1
    [HttpPut("{id}")]
    public async Task<IActionResult> Update(long id, [FromBody] CanhBaoUpdateDto dto)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_ALERTS, requireUpdate: true, "Cập nhật trạng thái xử lý cảnh báo");
        if (forbidden != null) return forbidden;

        var item = await _context.CanhBao.FirstOrDefaultAsync(x => x.MaCanhBao == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy cảnh báo với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, item.MaTu, item.MaTuyen, item.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"cập nhật cảnh báo #{id}");
            if (areaForbidden != null) return areaForbidden;
        }

        if (dto.TrangThaiXuLy.HasValue)
        {
            if (dto.TrangThaiXuLy.Value != 0 && dto.TrangThaiXuLy.Value != 1)
            {
                return BadRequest(new { message = "Trạng thái xử lý chỉ hỗ trợ 0 (Chưa xử lý) hoặc 1 (Đã xử lý)." });
            }

            item.TrangThaiXuLy = dto.TrangThaiXuLy.Value;
            if (item.TrangThaiXuLy == 1)
            {
                item.ThoiGianXuLy = DateTime.Now;
            }
            else
            {
                item.ThoiGianXuLy = null;
            }
        }

        if (dto.GhiChuXuLy != null)
        {
            item.GhiChuXuLy = dto.GhiChuXuLy;
        }

        await _context.SaveChangesAsync();
        return Ok(item);
    }
}

public class CanhBaoUpdateDto
{
    public byte? TrangThaiXuLy { get; set; }
    public string? GhiChuXuLy { get; set; }
}
