using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

[ApiController]
[Route("api/[controller]")]
public class DuLieuGiamSatDenController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public DuLieuGiamSatDenController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/DuLieuGiamSatDen
    [HttpGet]
    public async Task<ActionResult<IEnumerable<DuLieuGiamSatDen>>> GetAll(
        [FromQuery] string? maDen,
        [FromQuery] int? limit)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.DuLieuGiamSatDen.AsNoTracking().AsQueryable();
        var scopedArea = RbacHelper.GetScopedAreaId(caller);
        if (scopedArea != null)
        {
            query = query.Where(x => _context.DiemDen.Any(d =>
                d.MaDen == x.MaDen && !d.DaXoa &&
                _context.TuyenChieuSang.Any(tr =>
                    tr.MaTuyen == d.MaTuyen && !tr.DaXoa &&
                    _context.TuChieuSang.Any(c => c.MaTu == tr.MaTu && !c.DaXoa && c.MaKhuVuc == scopedArea))));
        }

        if (!string.IsNullOrEmpty(maDen))
        {
            query = query.Where(x => x.MaDen == maDen);
        }

        query = query.OrderByDescending(x => x.ThoiGianDo);

        if (limit.HasValue && limit.Value > 0)
        {
            query = query.Take(limit.Value);
        }

        return await query.ToListAsync();
    }

    // GET: api/DuLieuGiamSatDen/1
    [HttpGet("{id}")]
    public async Task<ActionResult<DuLieuGiamSatDen>> GetById(long id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.DuLieuGiamSatDen.AsNoTracking().FirstOrDefaultAsync(x => x.MaDuLieu == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy dữ liệu giám sát đèn với mã: {id}" });
        }

        var areaForbidden = await RbacHelper.EnsureLampAccessAsync(_context, caller, item.MaDen, $"dữ liệu giám sát đèn {item.MaDen}");
        if (areaForbidden != null) return areaForbidden;

        return Ok(item);
    }
}
