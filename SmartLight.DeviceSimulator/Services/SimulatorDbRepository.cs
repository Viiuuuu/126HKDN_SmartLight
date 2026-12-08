using Microsoft.Data.SqlClient;
using SmartLight.DeviceSimulator.Models;

namespace SmartLight.DeviceSimulator.Services;

/// <summary>
/// Đọc cấu hình cây Tủ -> Tuyến -> Đèn đang hoạt động (daXoa = 0) từ SQL Server
/// để Simulator tự động nhận tủ/tuyến/đèn mới tạo hoặc ngắt tủ đã xóa mềm (Phương án A).
/// </summary>
public sealed class SimulatorDbRepository
{
    public const string DefaultConnectionString =
        "Server=localhost;Database=dbSmartLight;Trusted_Connection=True;TrustServerCertificate=True;";

    private readonly string _connectionString;

    public SimulatorDbRepository(string connectionString)
    {
        _connectionString = string.IsNullOrWhiteSpace(connectionString)
            ? DefaultConnectionString
            : connectionString;
    }

    /// <summary>
    /// Đọc ngưỡng "ắc quy sắp cạn" (V) từ CauHinhCanhBao.AC_QUY_SAP_CAN – cùng nguồn HES dùng để sinh cảnh báo.
    /// </summary>
    public async Task<decimal?> LoadLowBatteryThresholdAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = new SqlConnection(_connectionString);
        await conn.OpenAsync(cancellationToken);

        const string sql = """
            SELECT TOP (1) nguongGiaTri
            FROM CauHinhCanhBao
            WHERE loaiCanhBao = 'AC_QUY_SAP_CAN'
            ORDER BY CASE WHEN dangBat = 1 THEN 0 ELSE 1 END, maCauHinh ASC;
            """;
        await using var cmd = new SqlCommand(sql, conn);
        var value = await cmd.ExecuteScalarAsync(cancellationToken);
        return value is decimal d ? d : null;
    }

    public async Task<IReadOnlyList<SimulatedCabinet>> LoadActiveCabinetsAsync(CancellationToken cancellationToken = default)
    {
        await using var conn = new SqlConnection(_connectionString);
        await conn.OpenAsync(cancellationToken);

        var cabinets = new List<SimulatedCabinet>();
        var cabinetMap = new Dictionary<string, SimulatedCabinet>(StringComparer.OrdinalIgnoreCase);
        var cabinetHasHistory = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);

        const string cabinetSql = """
            SELECT
                t.maTu,
                t.tenTu,
                t.maIMEI,
                t.nguonChinh,
                t.nguonPhu,
                t.lanKetNoiCuoi,
                ISNULL(latest.dienNang, 0) AS dienNangTichLuy
            FROM TuChieuSang t
            OUTER APPLY (
                SELECT TOP 1 d.dienNang
                FROM DuLieuGiamSatTu d
                WHERE d.maTu = t.maTu
                ORDER BY d.thoiGianDo DESC, d.maDuLieu DESC
            ) latest
            WHERE t.daXoa = 0
              AND t.maIMEI IS NOT NULL
              AND LTRIM(RTRIM(t.maIMEI)) <> ''
            ORDER BY t.maTu;
            """;

        await using (var cmd = new SqlCommand(cabinetSql, conn))
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var maTu = reader.GetString(0).Trim();
                var tenTu = reader.GetString(1).Trim();
                var maImei = reader.GetString(2).Trim();
                var nguonChinh = reader.GetBoolean(3);
                var nguonPhu = reader.GetByte(4);
                var hasConnectedBefore = !reader.IsDBNull(5);
                var dienNang = reader.GetDecimal(6);

                var seedDefaults = SimulatorCatalog.TryCreateByDeviceId(maImei, out var catalogCab) ? catalogCab : null;
                if (!hasConnectedBefore && dienNang <= 0m && seedDefaults is not null)
                {
                    dienNang = seedDefaults.DienNangTichLuyKwh;
                }

                var cab = new SimulatedCabinet
                {
                    MaTu = maTu,
                    TenTu = tenTu,
                    MaIMEI = maImei,
                    NguonChinh = nguonChinh,
                    NguonPhu = nguonPhu,
                    DienNangTichLuyKwh = dienNang
                };

                cabinets.Add(cab);
                cabinetMap[maTu] = cab;
                cabinetHasHistory[maTu] = hasConnectedBefore;
            }
        }

        if (cabinets.Count == 0)
        {
            return cabinets;
        }

        var routeMap = new Dictionary<string, SimulatedRoute>(StringComparer.OrdinalIgnoreCase);
        var routeCabinetMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        const string routeSql = """
            SELECT
                r.maTuyen,
                r.tenTuyen,
                r.maTu,
                r.trangThaiHoatDong,
                ISNULL(r.mucSangHienTai, 0) AS mucSangHienTai
            FROM TuyenChieuSang r
            WHERE r.daXoa = 0
            ORDER BY r.maTuyen;
            """;

        await using (var cmd = new SqlCommand(routeSql, conn))
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var maTuyen = reader.GetString(0).Trim();
                var tenTuyen = reader.GetString(1).Trim();
                var maTu = reader.GetString(2).Trim();
                var trangThai = reader.GetByte(3);
                var mucSang = reader.GetByte(4);

                if (!cabinetMap.TryGetValue(maTu, out var cab))
                {
                    continue;
                }

                var route = new SimulatedRoute
                {
                    MaTuyen = maTuyen,
                    TenTuyen = tenTuyen,
                    IsOn = cab.NguonChinh && cab.NguonPhu == 0 && trangThai != 0,
                    MucSangHienTai = mucSang
                };

                cab.Routes.Add(route);
                routeMap[maTuyen] = route;
                routeCabinetMap[maTuyen] = maTu;
            }
        }

        const string lampSql = """
            SELECT
                d.maDen,
                d.maIMEI,
                d.tenDen,
                d.maTuyen,
                ISNULL(d.congSuat, 100.00) AS congSuat,
                ISNULL(d.doSang, 0) AS doSang,
                d.trangThaiHoatDong,
                ISNULL(d.nhietDoLed, 30.00) AS nhietDoLed,
                d.lanDoCuoi
            FROM DiemDen d
            WHERE d.daXoa = 0
            ORDER BY d.maDen;
            """;

        await using (var cmd = new SqlCommand(lampSql, conn))
        await using (var reader = await cmd.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var maDen = reader.GetString(0).Trim();
                var maImei = reader.IsDBNull(1) ? null : reader.GetString(1).Trim();
                var tenDen = reader.GetString(2).Trim();
                var maTuyen = reader.GetString(3).Trim();
                var congSuat = reader.GetDecimal(4);
                var doSang = reader.GetByte(5);
                var trangThai = reader.GetByte(6);
                var nhietDo = reader.GetDecimal(7);
                var hasMeasuredBefore = !reader.IsDBNull(8);

                if (!routeMap.TryGetValue(maTuyen, out var route))
                {
                    continue;
                }

                var isOn = trangThai == 1 && doSang > 0;

                // Nếu DB vừa được reset mới hoàn toàn và đây là 4 tủ mẫu gốc, áp dụng mức sáng khởi tạo demo.
                if (!hasMeasuredBefore
                    && doSang == 0
                    && routeCabinetMap.TryGetValue(maTuyen, out var maTu)
                    && cabinetMap.TryGetValue(maTu, out var cab)
                    && !cabinetHasHistory[maTu]
                    && SimulatorCatalog.TryCreateByDeviceId(cab.MaIMEI, out var catalogCab)
                    && catalogCab is not null)
                {
                    var catalogLamp = catalogCab.AllLamps.FirstOrDefault(l =>
                        string.Equals(l.MaDen, maDen, StringComparison.OrdinalIgnoreCase));
                    if (catalogLamp is not null)
                    {
                        isOn = catalogLamp.IsOn;
                        doSang = catalogLamp.DoSang;
                        nhietDo = catalogLamp.NhietDoLed;
                    }
                }

                route.Lamps.Add(new SimulatedLamp
                {
                    MaDen = maDen,
                    MaIMEI = string.IsNullOrWhiteSpace(maImei) ? null : maImei,
                    TenDen = tenDen,
                    MaTuyen = maTuyen,
                    CongSuatDinhMuc = congSuat,
                    IsOn = isOn,
                    DoSang = doSang,
                    NhietDoLed = nhietDo
                });
            }
        }

        return cabinets;
    }
}
