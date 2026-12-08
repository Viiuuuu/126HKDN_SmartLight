using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace BE.Models;

[Table("TuChieuSang")]
public class TuChieuSang
{
    [Key]
    [Column("maTu", TypeName = "char(10)")]
    public string MaTu { get; set; } = null!;

    [Required]
    [MaxLength(100)]
    [Column("tenTu")]
    public string TenTu { get; set; } = null!;

    [Required]
    [MaxLength(255)]
    [Column("diaChi")]
    public string DiaChi { get; set; } = null!;

    [Column("viDo", TypeName = "decimal(10,7)")]
    public decimal? ViDo { get; set; }

    [Column("kinhDo", TypeName = "decimal(10,7)")]
    public decimal? KinhDo { get; set; }

    [Column("trangThaiHoatDong")]
    public bool TrangThaiHoatDong { get; set; } = false;

    [Column("nguonChinh")]
    public bool NguonChinh { get; set; } = true;

    [Column("nguonPhu")]
    public byte NguonPhu { get; set; } = 0;

    /// <summary>
    /// % ắc quy dự phòng còn lại (0-100), snapshot mới nhất do HES tự tính từ điện áp ắc quy.
    /// Chỉ đọc: không có trong DTO tạo/sửa tủ.
    /// </summary>
    [Range(0, 100)]
    [Column("dungLuongAcQuy")]
    public byte? DungLuongAcQuy { get; set; }

    [Column("lanKetNoiCuoi")]
    public DateTime? LanKetNoiCuoi { get; set; }

    [Column("cheDoVanHanh")]
    public byte CheDoVanHanh { get; set; } = 0;

    [MaxLength(50)]
    [Column("maIMEI")]
    public string? MaIMEI { get; set; }

    [MaxLength(255)]
    [Column("moTa")]
    public string? MoTa { get; set; }

    [Column("daXoa")]
    public bool DaXoa { get; set; } = false;

    [Column("ngayTao")]
    public DateTime NgayTao { get; set; } = DateTime.Now;

    [Column("ngayCapNhat")]
    public DateTime? NgayCapNhat { get; set; }

    [Required]
    [Column("maKhuVuc", TypeName = "char(5)")]
    public string MaKhuVuc { get; set; } = null!;
}
