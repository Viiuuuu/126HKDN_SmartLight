using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;
using BE.Data;
using BE.Models;
using BE.Security;

namespace BE.Controllers;

[ApiController]
[Route("api/[controller]")]
public class LichVanHanhController : ControllerBase
{
    private readonly SmartLightDbContext _context;

    public LichVanHanhController(SmartLightDbContext context)
    {
        _context = context;
    }

    // GET: api/LichVanHanh
    [HttpGet]
    public async Task<ActionResult<IEnumerable<LichVanHanh>>> GetAll(
        [FromQuery] string? maTu,
        [FromQuery] string? maTuyen,
        [FromQuery] string? maDen,
        [FromQuery] bool? dangApDung)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var query = _context.LichVanHanh.AsNoTracking().AsQueryable();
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

        if (dangApDung.HasValue)
        {
            query = query.Where(x => x.DangApDung == dangApDung.Value);
        }

        return await query.OrderByDescending(x => x.NgayTao).ToListAsync();
    }

    // GET: api/LichVanHanh/1
    [HttpGet("{id}")]
    public async Task<ActionResult<LichVanHanh>> GetById(int id)
    {
        var caller = await RbacHelper.ResolveCallerAsync(_context, Request);
        if (caller.ErrorResult != null) return caller.ErrorResult;

        var item = await _context.LichVanHanh.AsNoTracking().FirstOrDefaultAsync(x => x.MaLich == id);
        if (item == null)
        {
            return NotFound(new { message = $"Không tìm thấy lịch vận hành với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, item.MaTu, item.MaTuyen, item.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"lịch vận hành #{id}");
            if (areaForbidden != null) return areaForbidden;
        }

        return Ok(item);
    }

    // POST: api/LichVanHanh
    [HttpPost]
    public async Task<ActionResult<LichVanHanh>> Create([FromBody] SaveLichVanHanhRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_SCHEDULES, requireUpdate: true, "Thiết lập lịch vận hành tự động");
        if (forbidden != null) return forbidden;

        NormalizeTargets(request);
        var error = await ValidateRequest(request);
        if (error is not null) return BadRequest(new { message = error });

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, request.MaTu, request.MaTuyen, request.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, "tạo lịch vận hành");
            if (areaForbidden != null) return areaForbidden;
        }

        var conflicts = await FindConflictingActiveSchedulesAsync(request, excludeMaLich: null);
        if (conflicts.Count > 0 && !request.ThayTheLichCu)
        {
            return BuildScheduleConflictResult(conflicts);
        }

        var schedule = new LichVanHanh
        {
            TenLich = request.TenLich.Trim(),
            NgayBatDau = request.NgayBatDau,
            NgayKetThuc = request.NgayKetThuc,
            DangApDung = request.DangApDung,
            MaTu = request.MaTu,
            MaTuyen = request.MaTuyen,
            MaDen = request.MaDen,
            MaNguoiTao = request.MaNguoiTao ?? caller.User?.MaNguoiDung,
            NgayTao = RbacHelper.VietnamNow
        };

        var replacedIds = new List<int>();
        await using var transaction = await _context.Database.BeginTransactionAsync();
        if (conflicts.Count > 0 && request.ThayTheLichCu)
        {
            replacedIds = DeactivateConflictingSchedules(conflicts);
        }
        _context.LichVanHanh.Add(schedule);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();

        var replaceNote = replacedIds.Count > 0
            ? $" (đã tạm dừng thay thế lịch cũ #{string.Join(", #", replacedIds)})"
            : string.Empty;
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "THEM_LICH_VAN_HANH", "LichVanHanh", schedule.MaLich.ToString(),
            $"Thiết lập lịch vận hành: {schedule.TenLich}{replaceNote}.");

        return CreatedAtAction(nameof(GetById), new { id = schedule.MaLich }, schedule);
    }

    // PUT: api/LichVanHanh/1
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] SaveLichVanHanhRequest request)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_SCHEDULES, requireUpdate: true, "Cập nhật lịch vận hành tự động");
        if (forbidden != null) return forbidden;

        var schedule = await _context.LichVanHanh.FirstOrDefaultAsync(item => item.MaLich == id);
        if (schedule is null)
        {
            return NotFound(new { message = $"Không tìm thấy lịch vận hành với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var existingArea = await RbacHelper.ResolveTargetAreaAsync(_context, schedule.MaTu, schedule.MaTuyen, schedule.MaDen);
            var existingForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, existingArea, $"cập nhật lịch vận hành #{id}");
            if (existingForbidden != null) return existingForbidden;
        }

        NormalizeTargets(request);
        var error = await ValidateRequest(request);
        if (error is not null) return BadRequest(new { message = error });

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, request.MaTu, request.MaTuyen, request.MaDen);
            var targetForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"cập nhật lịch vận hành #{id}");
            if (targetForbidden != null) return targetForbidden;
        }

        var conflicts = await FindConflictingActiveSchedulesAsync(request, excludeMaLich: id);
        if (conflicts.Count > 0 && !request.ThayTheLichCu)
        {
            return BuildScheduleConflictResult(conflicts);
        }

        var replacedIds = new List<int>();
        await using var transaction = await _context.Database.BeginTransactionAsync();
        if (conflicts.Count > 0 && request.ThayTheLichCu)
        {
            replacedIds = DeactivateConflictingSchedules(conflicts);
        }

        schedule.TenLich = request.TenLich.Trim();
        schedule.NgayBatDau = request.NgayBatDau;
        schedule.NgayKetThuc = request.NgayKetThuc;
        schedule.DangApDung = request.DangApDung;
        schedule.MaTu = request.MaTu;
        schedule.MaTuyen = request.MaTuyen;
        schedule.MaDen = request.MaDen;
        schedule.NgayCapNhat = RbacHelper.VietnamNow;

        await _context.SaveChangesAsync();
        await transaction.CommitAsync();

        var replaceNote = replacedIds.Count > 0
            ? $" (đã tạm dừng thay thế lịch cũ #{string.Join(", #", replacedIds)})"
            : string.Empty;
        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "CAP_NHAT_LICH_VAN_HANH", "LichVanHanh", id.ToString(),
            $"Cập nhật lịch vận hành: {schedule.TenLich}{replaceNote}.");

        return NoContent();
    }

    // DELETE: api/LichVanHanh/1
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var (caller, forbidden) = await RbacHelper.EnforcePermissionAsync(
            _context, Request, RbacHelper.PERM_SCHEDULES, requireUpdate: true, "Xóa lịch vận hành tự động");
        if (forbidden != null) return forbidden;

        var schedule = await _context.LichVanHanh.FirstOrDefaultAsync(item => item.MaLich == id);
        if (schedule is null)
        {
            return NotFound(new { message = $"Không tìm thấy lịch vận hành với mã: {id}" });
        }

        if (RbacHelper.GetScopedAreaId(caller) != null)
        {
            var targetArea = await RbacHelper.ResolveTargetAreaAsync(_context, schedule.MaTu, schedule.MaTuyen, schedule.MaDen);
            var areaForbidden = await RbacHelper.EnsureAreaAccessAsync(_context, caller, targetArea, $"xóa lịch vận hành #{id}");
            if (areaForbidden != null) return areaForbidden;
        }

        if (await _context.LenhDieuKhien.AnyAsync(command => command.MaLich == id))
        {
            return Conflict(new { message = "Không thể xóa lịch đã phát sinh lệnh điều khiển; hãy tạm dừng lịch để lưu lịch sử." });
        }

        await using var transaction = await _context.Database.BeginTransactionAsync();
        var details = await _context.ChiTietLichVanHanh.Where(item => item.MaLich == id).ToListAsync();
        _context.ChiTietLichVanHanh.RemoveRange(details);
        _context.LichVanHanh.Remove(schedule);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();

        await RbacHelper.LogActivityAsync(
            _context, caller.User?.MaNguoiDung, "XOA_LICH_VAN_HANH", "LichVanHanh", id.ToString(),
            $"Xóa lịch vận hành: {schedule.TenLich}.");

        return NoContent();
    }

    private async Task<string?> ValidateRequest(SaveLichVanHanhRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.TenLich) || request.TenLich.Trim().Length > 100)
        {
            return "Tên lịch là bắt buộc và không được vượt quá 100 ký tự.";
        }

        if (request.NgayBatDau == default ||
            (request.NgayKetThuc.HasValue && request.NgayKetThuc.Value < request.NgayBatDau))
        {
            return "Ngày bắt đầu không hợp lệ hoặc ngày kết thúc sớm hơn ngày bắt đầu.";
        }

        var targetCount = new[] { request.MaTu, request.MaTuyen, request.MaDen }
            .Count(value => !string.IsNullOrWhiteSpace(value));
        if (targetCount != 1)
        {
            return "Lịch phải áp dụng cho đúng một tủ, tuyến hoặc điểm đèn.";
        }

        if (request.MaTu is not null)
        {
            return "Tủ chiếu sáng vận hành liên tục 24/7; chỉ được phép gán lịch vận hành cho Tuyến chiếu sáng hoặc Điểm đèn.";
        }

        if (request.MaTuyen is not null &&
            !await _context.TuyenChieuSang.AnyAsync(item => item.MaTuyen == request.MaTuyen && !item.DaXoa))
        {
            return $"Không tìm thấy tuyến chiếu sáng '{request.MaTuyen}'.";
        }

        if (request.MaDen is not null &&
            !await _context.DiemDen.AnyAsync(item => item.MaDen == request.MaDen && !item.DaXoa))
        {
            return $"Không tìm thấy điểm đèn '{request.MaDen}'.";
        }

        if (request.MaNguoiTao is not null &&
            !await _context.NguoiDung.AnyAsync(user => user.MaNguoiDung == request.MaNguoiTao && !user.DaXoa))
        {
            return "Mã người tạo lịch không hợp lệ.";
        }

        return null;
    }

    private static void NormalizeTargets(SaveLichVanHanhRequest request)
    {
        request.MaTu = string.IsNullOrWhiteSpace(request.MaTu) ? null : request.MaTu.Trim();
        request.MaTuyen = string.IsNullOrWhiteSpace(request.MaTuyen) ? null : request.MaTuyen.Trim();
        request.MaDen = string.IsNullOrWhiteSpace(request.MaDen) ? null : request.MaDen.Trim();
        request.MaNguoiTao = string.IsNullOrWhiteSpace(request.MaNguoiTao) ? null : request.MaNguoiTao.Trim();
    }

    private async Task<List<LichVanHanh>> FindConflictingActiveSchedulesAsync(
        SaveLichVanHanhRequest request,
        int? excludeMaLich)
    {
        if (!request.DangApDung) return new List<LichVanHanh>();

        var query = _context.LichVanHanh.Where(x => x.DangApDung);

        if (excludeMaLich.HasValue)
        {
            query = query.Where(x => x.MaLich != excludeMaLich.Value);
        }

        if (!string.IsNullOrEmpty(request.MaTuyen))
        {
            var tuyen = request.MaTuyen;
            query = query.Where(x => x.MaTuyen != null && x.MaTuyen.Trim() == tuyen);
        }
        else if (!string.IsNullOrEmpty(request.MaDen))
        {
            var den = request.MaDen;
            query = query.Where(x => x.MaDen != null && x.MaDen.Trim() == den);
        }
        else
        {
            return new List<LichVanHanh>();
        }

        if (request.NgayKetThuc.HasValue)
        {
            var end = request.NgayKetThuc.Value;
            query = query.Where(x => x.NgayBatDau <= end);
        }

        var start = request.NgayBatDau;
        query = query.Where(x => x.NgayKetThuc == null || x.NgayKetThuc.Value >= start);

        return await query.OrderBy(x => x.MaLich).ToListAsync();
    }

    private static List<int> DeactivateConflictingSchedules(List<LichVanHanh> conflicts)
    {
        var now = RbacHelper.VietnamNow;
        var ids = new List<int>(conflicts.Count);
        foreach (var oldSchedule in conflicts)
        {
            oldSchedule.DangApDung = false;
            oldSchedule.NgayCapNhat = now;
            ids.Add(oldSchedule.MaLich);
        }
        return ids;
    }

    private ConflictObjectResult BuildScheduleConflictResult(List<LichVanHanh> conflicts)
    {
        var summary = string.Join(", ", conflicts.Select(c => $"#{c.MaLich}: {c.TenLich}"));
        return Conflict(new
        {
            requiresReplacement = true,
            message = $"Thiết bị đã có lịch đang áp dụng trùng thời gian ({summary}). Không thể áp dụng cùng lúc 2 lịch; vui lòng tạm dừng lịch cũ hoặc chọn thay thế lịch cũ.",
            conflicts = conflicts.Select(c => new
            {
                maLich = c.MaLich,
                tenLich = c.TenLich,
                ngayBatDau = c.NgayBatDau.ToString("yyyy-MM-dd"),
                ngayKetThuc = c.NgayKetThuc?.ToString("yyyy-MM-dd")
            }).ToList()
        });
    }
}

public sealed class SaveLichVanHanhRequest
{
    [Required]
    [MaxLength(100)]
    public string TenLich { get; set; } = string.Empty;

    public DateOnly NgayBatDau { get; set; }
    public DateOnly? NgayKetThuc { get; set; }
    public bool DangApDung { get; set; }
    public string? MaTu { get; set; }
    public string? MaTuyen { get; set; }
    public string? MaDen { get; set; }
    public string? MaNguoiTao { get; set; }
    public bool ThayTheLichCu { get; set; }
}
