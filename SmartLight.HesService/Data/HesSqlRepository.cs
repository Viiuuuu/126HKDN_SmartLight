using System.Data;
using System.Globalization;
using Microsoft.Data.SqlClient;
using SmartLight.Battery;
using SmartLight.HesService.Options;
using SmartLight.HesService.Protocol;

namespace SmartLight.HesService.Data;

public sealed record ResolvedCabinetIdentity(string MaTu, string MaIMEI);

public sealed record ClaimedCommand(
    long MaLenh,
    string TargetType,
    string TargetCode,
    string OwnerMaTu,
    string OwnerMaIMEI,
    string HanhDong,
    byte? MucSang,
    bool TargetValid,
    bool OwnerOnline,
    bool OwnerNguonChinh,
    byte OwnerNguonPhu,
    string? RouteCode = null,
    decimal? RatedPower = null);

public sealed record CommandDispatchOutcome(
    bool Sent,
    DateTime TimestampLocal,
    string? ErrorMessage);

public sealed record ExecutedCommandInfo(
    long MaLenh,
    string? MaTu,
    string? MaTuyen,
    string? MaDen,
    string HanhDong,
    byte? MucSang);

public interface IHesRepository
{
    Task<ResolvedCabinetIdentity?> ResolveCabinetAsync(string? maIMEI, string? maTu, CancellationToken ct);
    Task EnsureRequiredAlertConfigsAsync(CancellationToken ct);
    Task ResetAllCabinetsOfflineAsync(CancellationToken ct);
    Task ReconcileDisconnectedCabinetsAsync(IReadOnlyCollection<string> activeMaTus, DateTime nowLocal, CancellationToken ct);
    Task SetCabinetConnectionStateAsync(string maTu, bool isOnline, DateTime timestampLocal, CancellationToken ct, bool raiseOfflineAlert = true);
    Task SaveTelemetryAsync(string maTu, TelemetryMessage telemetry, DateTime measuredAtLocal, CancellationToken ct);
    Task<IReadOnlyList<(ClaimedCommand Command, CommandDispatchOutcome Outcome)>> DispatchPendingCommandsAsync(
        Func<ClaimedCommand, CancellationToken, Task<CommandDispatchOutcome>> sendAsync,
        CancellationToken ct);
    Task<bool> ApplyCommandAckAsync(long maLenh, bool success, string? responseMessage, DateTime responseAtLocal, CancellationToken ct);
    Task<int> TimeoutExpiredCommandsAsync(int timeoutSeconds, DateTime nowLocal, CancellationToken ct);
    Task<int> DispatchDueScheduleEventsAsync(DateTime nowLocal, CancellationToken ct);
    Task<long?> EnqueueCommandAsync(string? maTu, string? maTuyen, string? maDen, string hanhDong, byte? mucSang, byte nguonLenh, string? maNguoiDung, CancellationToken ct);
}

public sealed class HesSqlRepository : IHesRepository
{
    private readonly HesServiceOptions _options;
    private readonly ILogger<HesSqlRepository> _logger;

    public HesSqlRepository(HesServiceOptions options, ILogger<HesSqlRepository> logger)
    {
        _options = options;
        _logger = logger;
    }

    private async Task<SqlConnection> OpenConnectionAsync(CancellationToken ct)
    {
        var conn = new SqlConnection(_options.ConnectionString);
        await conn.OpenAsync(ct);
        return conn;
    }

    public async Task<ResolvedCabinetIdentity?> ResolveCabinetAsync(string? maIMEI, string? maTu, CancellationToken ct)
    {
        var cleanImei = maIMEI?.Trim();
        var cleanTu = maTu?.Trim();
        if (string.IsNullOrEmpty(cleanImei) && string.IsNullOrEmpty(cleanTu)) return null;

        await using var conn = await OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT TOP (1) RTRIM(maTu) AS maTu, RTRIM(ISNULL(maIMEI, '')) AS maIMEI
            FROM dbo.TuChieuSang
            WHERE daXoa = 0
              AND (
                    (@maIMEI IS NOT NULL AND RTRIM(maIMEI) = @maIMEI)
                 OR (@maTu IS NOT NULL AND RTRIM(maTu) = @maTu)
              )
            ORDER BY CASE WHEN @maIMEI IS NOT NULL AND RTRIM(maIMEI) = @maIMEI THEN 0 ELSE 1 END;
            """;
        cmd.Parameters.AddWithValue("@maIMEI", (object?)cleanImei ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@maTu", (object?)cleanTu ?? DBNull.Value);

        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;

        return new ResolvedCabinetIdentity(reader.GetString(0), reader.GetString(1));
    }

    public async Task EnsureRequiredAlertConfigsAsync(CancellationToken ct)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            IF NOT EXISTS (SELECT 1 FROM dbo.CauHinhCanhBao WHERE loaiCanhBao = 'SUT_AP')
            BEGIN
                DECLARE @ckName SYSNAME;
                SELECT TOP (1) @ckName = cc.name
                FROM sys.check_constraints cc
                INNER JOIN sys.columns col
                    ON col.object_id = cc.parent_object_id
                   AND col.column_id = cc.parent_column_id
                WHERE cc.parent_object_id = OBJECT_ID('dbo.CauHinhCanhBao')
                  AND col.name = 'loaiCanhBao'
                  AND cc.definition NOT LIKE '%SUT_AP%';

                IF @ckName IS NOT NULL
                BEGIN
                    DECLARE @dropSql NVARCHAR(400) = N'ALTER TABLE dbo.CauHinhCanhBao DROP CONSTRAINT ' + QUOTENAME(@ckName) + N';';
                    EXEC sp_executesql @dropSql;
                    ALTER TABLE dbo.CauHinhCanhBao
                    ADD CONSTRAINT CK_CauHinhCanhBao_LoaiCanhBao
                    CHECK (loaiCanhBao IN ('MAT_KET_NOI', 'KHONG_PHAN_HOI', 'QUA_NHIET', 'MAT_DIEN_LUOI', 'AC_QUY_SAP_CAN', 'SUT_AP'));
                END

                INSERT INTO dbo.CauHinhCanhBao (tenCanhBao, loaiCanhBao, nguongGiaTri, mucDo, dangBat)
                VALUES (N'Điện áp cấp cho tủ xuống thấp dưới 185V (Sụt áp)', 'SUT_AP', 185.00, 2, 1);
            END
            """;
        await cmd.ExecuteNonQueryAsync(ct);

        await EnsureBatterySchemaAsync(conn, ct);
    }

    /// <summary>
    /// Tự bổ sung cột giám sát ắc quy cho DB cũ (tương đương migrate_ac_quy.sql) và chuyển ngưỡng
    /// AC_QUY_SAP_CAN cũ (1.00, không có đơn vị) sang 11.50V. Không ghi đè ngưỡng người dùng đã chỉnh.
    /// </summary>
    private static async Task EnsureBatterySchemaAsync(SqlConnection conn, CancellationToken ct)
    {
        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = """
                IF COL_LENGTH('dbo.TuChieuSang', 'dungLuongAcQuy') IS NULL
                    EXEC(N'ALTER TABLE dbo.TuChieuSang ADD dungLuongAcQuy TINYINT NULL CONSTRAINT CK_Tu_DungLuongAcQuy CHECK (dungLuongAcQuy BETWEEN 0 AND 100);');

                IF COL_LENGTH('dbo.DuLieuGiamSatTu', 'dienApAcQuy') IS NULL
                    EXEC(N'ALTER TABLE dbo.DuLieuGiamSatTu ADD dienApAcQuy DECIMAL(5,2) NULL CONSTRAINT CK_DuLieuGiamSatTu_DienApAcQuy CHECK (dienApAcQuy >= 0);');
                """;
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = """
                UPDATE dbo.CauHinhCanhBao
                SET nguongGiaTri = @nguong, ngayCapNhat = GETDATE()
                WHERE loaiCanhBao = 'AC_QUY_SAP_CAN'
                  AND (nguongGiaTri IS NULL OR nguongGiaTri < 5);
                """;
            AddDecimalParam(cmd, "@nguong", BatteryLevel.DefaultLowThresholdVolts, 10, 2);
            await cmd.ExecuteNonQueryAsync(ct);
        }
    }

    public async Task ResetAllCabinetsOfflineAsync(CancellationToken ct)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            UPDATE dbo.TuChieuSang
            SET trangThaiHoatDong = 0
            WHERE daXoa = 0 AND trangThaiHoatDong = 1;

            UPDATE ty
            SET ty.trangThaiHoatDong = CASE WHEN ty.trangThaiHoatDong = 2 THEN 2 ELSE 0 END,
                ty.mucSangHienTai = 0
            FROM dbo.TuyenChieuSang ty
            INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
            WHERE ty.daXoa = 0 AND tu.daXoa = 0 AND tu.trangThaiHoatDong = 0;

            UPDATE d
            SET d.trangThaiHoatDong = CASE WHEN d.trangThaiHoatDong = 2 THEN 2 ELSE 0 END,
                d.doSang = 0,
                d.dienAp = 0,
                d.dongDien = 0,
                d.congSuatThucTe = 0
            FROM dbo.DiemDen d
            INNER JOIN dbo.TuyenChieuSang ty ON d.maTuyen = ty.maTuyen
            INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
            WHERE d.daXoa = 0 AND ty.daXoa = 0 AND tu.daXoa = 0 AND tu.trangThaiHoatDong = 0;
            """;
        var affected = await cmd.ExecuteNonQueryAsync(ct);
        if (affected > 0)
        {
            _logger.LogInformation("Reset {Count} cabinet/load row(s) to offline state on HES startup.", affected);
        }
    }

    public async Task ReconcileDisconnectedCabinetsAsync(IReadOnlyCollection<string> activeMaTus, DateTime nowLocal, CancellationToken ct)
    {
        var activeSet = new HashSet<string>(
            activeMaTus.Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x.Trim()),
            StringComparer.OrdinalIgnoreCase);

        var staleOnlineCabinets = new List<string>();
        await using (var conn = await OpenConnectionAsync(ct))
        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = """
                SELECT RTRIM(maTu)
                FROM dbo.TuChieuSang
                WHERE daXoa = 0
                  AND trangThaiHoatDong = 1
                  AND (lanKetNoiCuoi IS NULL OR lanKetNoiCuoi <= DATEADD(SECOND, -12, @now));
                """;
            cmd.Parameters.AddWithValue("@now", nowLocal);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var maTu = reader.GetString(0).Trim();
                if (!activeSet.Contains(maTu))
                {
                    staleOnlineCabinets.Add(maTu);
                }
            }
        }

        foreach (var maTu in staleOnlineCabinets)
        {
            await SetCabinetConnectionStateAsync(maTu, false, nowLocal, ct, raiseOfflineAlert: true);
            _logger.LogInformation("Reconciled disconnected cabinet to offline: {MaTu}", maTu);
        }
    }

    public async Task SetCabinetConnectionStateAsync(string maTu, bool isOnline, DateTime timestampLocal, CancellationToken ct, bool raiseOfflineAlert = true)
    {
        if (string.IsNullOrWhiteSpace(maTu)) return;
        var cleanTu = maTu.Trim();

        const int maxAttempts = 4;
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await SetCabinetConnectionStateOnceAsync(cleanTu, isOnline, timestampLocal, raiseOfflineAlert, ct);
                return;
            }
            catch (SqlException ex) when (ex.Number == 1205 && attempt < maxAttempts)
            {
                var delay = TimeSpan.FromMilliseconds(80 * attempt + Random.Shared.Next(30, 110));
                _logger.LogWarning(ex,
                    "SQL deadlock while updating connection state for {MaTu}; retrying attempt {Attempt}/{MaxAttempts}.",
                    cleanTu, attempt + 1, maxAttempts);
                await Task.Delay(delay, ct);
            }
        }
    }

    private async Task SetCabinetConnectionStateOnceAsync(string cleanTu, bool isOnline, DateTime timestampLocal, bool raiseOfflineAlert, CancellationToken ct)
    {
        await using var conn = await OpenConnectionAsync(ct);
        if (isOnline)
        {
            await using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = """
                    UPDATE dbo.TuChieuSang
                    SET trangThaiHoatDong = 1, lanKetNoiCuoi = @ts
                    WHERE RTRIM(maTu) = @maTu AND daXoa = 0;

                    UPDATE ty
                    SET ty.trangThaiHoatDong = CASE WHEN ty.trangThaiHoatDong = 2 THEN 2 ELSE 1 END
                    FROM dbo.TuyenChieuSang ty
                    INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
                    WHERE RTRIM(ty.maTu) = @maTu AND ty.daXoa = 0 AND tu.daXoa = 0 AND tu.nguonChinh = 1 AND tu.nguonPhu = 0;
                    """;
                cmd.Parameters.AddWithValue("@maTu", cleanTu);
                cmd.Parameters.AddWithValue("@ts", timestampLocal);
                await cmd.ExecuteNonQueryAsync(ct);
            }

            await ResolveOpenAlertsAsync(
                conn,
                null,
                cleanTu,
                null,
                AlertResolutionScope.ReconnectOnline,
                timestampLocal,
                "Tự động đóng khi tủ kết nối lại Online.",
                ct);
            return;
        }

        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);
        bool lastNguonChinh = true;
        byte lastNguonPhu = 0;

        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            cmd.CommandText = """
                UPDATE dbo.TuChieuSang
                SET trangThaiHoatDong = 0
                OUTPUT inserted.nguonChinh, inserted.nguonPhu
                WHERE RTRIM(maTu) = @maTu AND daXoa = 0;
                """;
            cmd.Parameters.AddWithValue("@maTu", cleanTu);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct))
            {
                lastNguonChinh = reader.GetBoolean(0);
                lastNguonPhu = reader.GetByte(1);
            }
        }

        await ForceDeactivateCabinetLoadsAsync(conn, tx, cleanTu, ct);

        if (raiseOfflineAlert)
        {
            int? offlineCfgId = null;
            var offlineEnabled = true;
            await using (var cfgCmd = conn.CreateCommand())
            {
                cfgCmd.Transaction = tx;
                cfgCmd.CommandText = """
                    SELECT TOP (1) maCauHinh, dangBat
                    FROM dbo.CauHinhCanhBao
                    WHERE loaiCanhBao = 'MAT_KET_NOI'
                    ORDER BY CASE WHEN dangBat = 1 THEN 0 ELSE 1 END, maCauHinh ASC;
                    """;
                await using var r = await cfgCmd.ExecuteReaderAsync(ct);
                if (await r.ReadAsync(ct))
                {
                    offlineCfgId = r.GetInt32(0);
                    offlineEnabled = r.GetBoolean(1);
                }
            }

            if (offlineEnabled)
            {
                if (!lastNguonChinh && lastNguonPhu == 2)
                {
                    await RaiseOpenAlertIfAbsentAsync(
                        conn, tx, offlineCfgId, 3, cleanTu, null, null,
                        $"Tủ {cleanTu} Offline sau khi ắc quy sắp cạn (0,0,2) - nghi hết điện ắc quy.",
                        timestampLocal, ct);
                }
                else if (!lastNguonChinh && lastNguonPhu == 1)
                {
                    await RaiseOpenAlertIfAbsentAsync(
                        conn, tx, offlineCfgId, 2, cleanTu, null, null,
                        $"Tủ {cleanTu} Offline trong quá trình sử dụng ắc quy (0,0,1).",
                        timestampLocal, ct);
                }
                else
                {
                    await RaiseOpenAlertIfAbsentAsync(
                        conn, tx, offlineCfgId, 3, cleanTu, null, null,
                        $"Tủ {cleanTu} Offline khi nguồn điện lưới đang cấp (0,1,0) - nghi hỏng thiết bị bên trong tủ.",
                        timestampLocal, ct);
                }
            }
        }

        await tx.CommitAsync(ct);
    }

    public async Task SaveTelemetryAsync(string maTu, TelemetryMessage telemetry, DateTime measuredAtLocal, CancellationToken ct)
    {
        const int maxAttempts = 4;

        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await SaveTelemetryOnceAsync(maTu, telemetry, measuredAtLocal, ct);
                return;
            }
            catch (SqlException ex) when (ex.Number == 1205 && attempt < maxAttempts)
            {
                var delay = TimeSpan.FromMilliseconds(100 * attempt + Random.Shared.Next(40, 140));
                _logger.LogWarning(ex,
                    "SQL deadlock while saving telemetry for {MaTu}; retrying attempt {Attempt}/{MaxAttempts} after {DelayMs} ms.",
                    maTu, attempt + 1, maxAttempts, delay.TotalMilliseconds);
                await Task.Delay(delay, ct);
            }
        }
    }

    private async Task SaveTelemetryOnceAsync(string maTu, TelemetryMessage telemetry, DateTime measuredAtLocal, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(maTu)) return;
        var cleanTu = maTu.Trim();

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var canRunLoads = true;
        if (telemetry.Tu is not null)
        {
            var nguonChinh = telemetry.Tu.NguonChinh;
            var nguonPhu = NormalizeAuxiliarySource(nguonChinh, telemetry.Tu.NguonPhu);
            canRunLoads = nguonChinh && nguonPhu == 0;

            var u1 = ClampDecimal(telemetry.Tu.DienApPha1, 0m, 9999.99m, 2);
            var u2 = ClampDecimal(telemetry.Tu.DienApPha2, 0m, 9999.99m, 2);
            var u3 = ClampDecimal(telemetry.Tu.DienApPha3, 0m, 9999.99m, 2);
            var i1 = ClampDecimal(telemetry.Tu.DongDienPha1, 0m, 99999.99m, 2);
            var i2 = ClampDecimal(telemetry.Tu.DongDienPha2, 0m, 99999.99m, 2);
            var i3 = ClampDecimal(telemetry.Tu.DongDienPha3, 0m, 99999.99m, 2);
            var p = ClampDecimal(telemetry.Tu.CongSuat, 0m, 9999999.999m, 3);
            var e = ClampDecimal(telemetry.Tu.DienNang, 0m, 999999999999.999m, 3);
            // Ắc quy: gói cũ / thiết bị không có cảm biến -> null, khi đó giữ nguyên snapshot % hiện có.
            decimal? ubat = telemetry.Tu.DienApAcQuy.HasValue
                ? ClampDecimal(telemetry.Tu.DienApAcQuy.Value, 0m, 999.99m, 2)
                : null;
            byte? batteryPercent = ubat.HasValue ? BatteryLevel.ToPercent(ubat.Value) : null;

            await using var cmdTuState = conn.CreateCommand();
            cmdTuState.Transaction = tx;
            cmdTuState.CommandText = """
                UPDATE dbo.TuChieuSang
                SET trangThaiHoatDong = 1,
                    lanKetNoiCuoi = @ts,
                    nguonChinh = @nguonChinh,
                    nguonPhu = @nguonPhu,
                    dungLuongAcQuy = COALESCE(@dungLuongAcQuy, dungLuongAcQuy)
                WHERE RTRIM(maTu) = @maTu AND daXoa = 0;
                """;
            cmdTuState.Parameters.AddWithValue("@ts", measuredAtLocal);
            cmdTuState.Parameters.AddWithValue("@nguonChinh", nguonChinh);
            cmdTuState.Parameters.AddWithValue("@nguonPhu", nguonPhu);
            cmdTuState.Parameters.Add("@dungLuongAcQuy", SqlDbType.TinyInt).Value =
                batteryPercent.HasValue ? batteryPercent.Value : DBNull.Value;
            cmdTuState.Parameters.AddWithValue("@maTu", cleanTu);
            await cmdTuState.ExecuteNonQueryAsync(ct);

            await using var cmdInsertTu = conn.CreateCommand();
            cmdInsertTu.Transaction = tx;
            cmdInsertTu.CommandText = """
                IF EXISTS (SELECT 1 FROM dbo.TuChieuSang WHERE RTRIM(maTu) = @maTu AND daXoa = 0)
                BEGIN
                    INSERT INTO dbo.DuLieuGiamSatTu
                        (maTu, dienApPha1, dienApPha2, dienApPha3, dongDienPha1, dongDienPha2, dongDienPha3, congSuat, dienNang, dienApAcQuy, thoiGianDo)
                    SELECT TOP (1) maTu, @u1, @u2, @u3, @i1, @i2, @i3, @p, @e, @ubat, @ts
                    FROM dbo.TuChieuSang
                    WHERE RTRIM(maTu) = @maTu AND daXoa = 0;
                END
                """;
            cmdInsertTu.Parameters.AddWithValue("@maTu", cleanTu);
            AddDecimalParam(cmdInsertTu, "@u1", u1, 6, 2);
            AddDecimalParam(cmdInsertTu, "@u2", u2, 6, 2);
            AddDecimalParam(cmdInsertTu, "@u3", u3, 6, 2);
            AddDecimalParam(cmdInsertTu, "@i1", i1, 7, 2);
            AddDecimalParam(cmdInsertTu, "@i2", i2, 7, 2);
            AddDecimalParam(cmdInsertTu, "@i3", i3, 7, 2);
            AddDecimalParam(cmdInsertTu, "@p", p, 10, 3);
            AddDecimalParam(cmdInsertTu, "@e", e, 15, 3);
            var ubatParam = cmdInsertTu.Parameters.Add("@ubat", SqlDbType.Decimal);
            ubatParam.Precision = 5;
            ubatParam.Scale = 2;
            ubatParam.Value = ubat.HasValue ? ubat.Value : DBNull.Value;
            cmdInsertTu.Parameters.AddWithValue("@ts", measuredAtLocal);
            await cmdInsertTu.ExecuteNonQueryAsync(ct);
        }

        foreach (var tuyen in telemetry.Tuyen)
        {
            if (string.IsNullOrWhiteSpace(tuyen.MaTuyen)) continue;

            var rawRouteStatus = Math.Clamp(tuyen.TrangThaiHoatDong, (byte)0, (byte)2);
            var routeStatus = canRunLoads
                ? rawRouteStatus
                : (rawRouteStatus == 2 ? (byte)2 : (byte)0);
            var routeDim = canRunLoads
                ? Math.Clamp(tuyen.MucSangHienTai, (byte)0, (byte)100)
                : (byte)0;

            await using var cmdTuyen = conn.CreateCommand();
            cmdTuyen.Transaction = tx;
            cmdTuyen.CommandText = """
                UPDATE dbo.TuyenChieuSang
                SET trangThaiHoatDong = @tt,
                    mucSangHienTai = @muc
                WHERE RTRIM(maTuyen) = @maTuyen AND RTRIM(maTu) = @maTu AND daXoa = 0;
                """;
            cmdTuyen.Parameters.AddWithValue("@tt", routeStatus);
            cmdTuyen.Parameters.AddWithValue("@muc", routeDim);
            cmdTuyen.Parameters.AddWithValue("@maTuyen", tuyen.MaTuyen.Trim());
            cmdTuyen.Parameters.AddWithValue("@maTu", cleanTu);
            await cmdTuyen.ExecuteNonQueryAsync(ct);
        }

        foreach (var den in telemetry.Den)
        {
            var cleanDen = (den.MaDen ?? string.Empty).Trim();
            var cleanLampImei = string.IsNullOrWhiteSpace(den.MaIMEI) ? null : den.MaIMEI.Trim();
            if (string.IsNullOrEmpty(cleanDen) && string.IsNullOrEmpty(cleanLampImei)) continue;

            var u = canRunLoads ? ClampDecimal(den.DienAp, 0m, 9999.99m, 2) : 0m;
            var i = canRunLoads ? ClampDecimal(den.DongDien, 0m, 9999.999m, 3) : 0m;
            var p = canRunLoads ? ClampDecimal(den.CongSuatThucTe, 0m, 999999.99m, 2) : 0m;
            var temp = ClampDecimal(den.NhietDoLed, -40m, 150m, 2);
            var doSang = canRunLoads ? Math.Clamp(den.DoSang, (byte)0, (byte)100) : (byte)0;
            var rawActive = Math.Clamp(den.TrangThaiHoatDong, (byte)0, (byte)2);
            var active = canRunLoads
                ? rawActive
                : (rawActive == 2 ? (byte)2 : (byte)0);

            await using var cmdDen = conn.CreateCommand();
            cmdDen.Transaction = tx;
            cmdDen.CommandText = """
                DECLARE @exactMaDen CHAR(10);
                SELECT TOP (1) @exactMaDen = d.maDen
                FROM dbo.DiemDen d
                INNER JOIN dbo.TuyenChieuSang ty ON d.maTuyen = ty.maTuyen
                WHERE RTRIM(ty.maTu) = @maTu
                  AND d.daXoa = 0
                  AND ty.daXoa = 0
                  AND (
                        (@maIMEI IS NOT NULL AND RTRIM(d.maIMEI) = @maIMEI)
                     OR (@maDen <> '' AND RTRIM(d.maDen) = @maDen)
                  )
                ORDER BY CASE WHEN @maIMEI IS NOT NULL AND RTRIM(d.maIMEI) = @maIMEI THEN 0 ELSE 1 END;

                IF @exactMaDen IS NOT NULL
                BEGIN
                    UPDATE dbo.DiemDen
                    SET dienAp = @u,
                        dongDien = @i,
                        congSuatThucTe = @p,
                        nhietDoLed = @temp,
                        lanDoCuoi = @ts,
                        doSang = @doSang,
                        trangThaiHoatDong = @tt
                    WHERE maDen = @exactMaDen;

                    INSERT INTO dbo.DuLieuGiamSatDen
                        (maDen, dienAp, dongDien, congSuatThucTe, nhietDoLed, doSang, thoiGianDo)
                    VALUES
                        (@exactMaDen, @u, @i, @p, @temp, @doSang, @ts);
                END
                """;
            cmdDen.Parameters.AddWithValue("@maDen", cleanDen);
            cmdDen.Parameters.AddWithValue("@maIMEI", (object?)cleanLampImei ?? DBNull.Value);
            cmdDen.Parameters.AddWithValue("@maTu", cleanTu);
            AddDecimalParam(cmdDen, "@u", u, 6, 2);
            AddDecimalParam(cmdDen, "@i", i, 7, 3);
            AddDecimalParam(cmdDen, "@p", p, 8, 2);
            AddDecimalParam(cmdDen, "@temp", temp, 5, 2);
            cmdDen.Parameters.AddWithValue("@doSang", doSang);
            cmdDen.Parameters.AddWithValue("@tt", active);
            cmdDen.Parameters.AddWithValue("@ts", measuredAtLocal);
            await cmdDen.ExecuteNonQueryAsync(ct);
        }

        await EvaluateTelemetryAlertsAsync(conn, tx, cleanTu, telemetry, measuredAtLocal, ct);

        await tx.CommitAsync(ct);
    }

    public async Task<IReadOnlyList<(ClaimedCommand Command, CommandDispatchOutcome Outcome)>> DispatchPendingCommandsAsync(
        Func<ClaimedCommand, CancellationToken, Task<CommandDispatchOutcome>> sendAsync,
        CancellationToken ct)
    {
        var results = new List<(ClaimedCommand, CommandDispatchOutcome)>();

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var claimed = new List<ClaimedCommand>();
        await using (var selectCmd = conn.CreateCommand())
        {
            selectCmd.Transaction = tx;
            selectCmd.CommandText = """
                SELECT TOP (20)
                    l.maLenh,
                    RTRIM(ISNULL(l.maTu, '')),
                    RTRIM(ISNULL(l.maTuyen, '')),
                    RTRIM(ISNULL(l.maDen, '')),
                    UPPER(RTRIM(l.hanhDong)),
                    l.mucSang,
                    RTRIM(COALESCE(tuDirect.maTu, tuViaTuyen.maTu, tuViaDen.maTu, '')),
                    RTRIM(COALESCE(tuDirect.maIMEI, tuViaTuyen.maIMEI, tuViaDen.maIMEI, '')),
                    CASE
                        WHEN l.maTu IS NOT NULL THEN CASE WHEN tuDirect.maTu IS NOT NULL AND tuDirect.daXoa = 0 THEN 1 ELSE 0 END
                        WHEN l.maTuyen IS NOT NULL THEN CASE WHEN ty.maTuyen IS NOT NULL AND ty.daXoa = 0 AND tuViaTuyen.maTu IS NOT NULL AND tuViaTuyen.daXoa = 0 THEN 1 ELSE 0 END
                        WHEN l.maDen IS NOT NULL THEN CASE WHEN d.maDen IS NOT NULL AND d.daXoa = 0 AND tyViaDen.maTuyen IS NOT NULL AND tyViaDen.daXoa = 0 AND tuViaDen.maTu IS NOT NULL AND tuViaDen.daXoa = 0 THEN 1 ELSE 0 END
                        ELSE 0
                    END,
                    COALESCE(tuDirect.trangThaiHoatDong, tuViaTuyen.trangThaiHoatDong, tuViaDen.trangThaiHoatDong, CAST(0 AS BIT)),
                    COALESCE(tuDirect.nguonChinh, tuViaTuyen.nguonChinh, tuViaDen.nguonChinh, CAST(0 AS BIT)),
                    COALESCE(tuDirect.nguonPhu, tuViaTuyen.nguonPhu, tuViaDen.nguonPhu, CAST(0 AS TINYINT)),
                    RTRIM(COALESCE(tyViaDen.maTuyen, l.maTuyen, '')),
                    d.congSuat
                FROM dbo.LenhDieuKhien l WITH (UPDLOCK, READPAST, ROWLOCK)
                LEFT JOIN dbo.TuChieuSang tuDirect ON l.maTu IS NOT NULL AND tuDirect.maTu = l.maTu
                LEFT JOIN dbo.TuyenChieuSang ty ON l.maTuyen IS NOT NULL AND ty.maTuyen = l.maTuyen
                LEFT JOIN dbo.TuChieuSang tuViaTuyen ON ty.maTu = tuViaTuyen.maTu
                LEFT JOIN dbo.DiemDen d ON l.maDen IS NOT NULL AND d.maDen = l.maDen
                LEFT JOIN dbo.TuyenChieuSang tyViaDen ON d.maTuyen = tyViaDen.maTuyen
                LEFT JOIN dbo.TuChieuSang tuViaDen ON tyViaDen.maTu = tuViaDen.maTu
                WHERE l.trangThaiLenh = 0
                ORDER BY l.maLenh ASC;
                """;

            await using var reader = await selectCmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var maLenh = reader.GetInt64(0);
                var maTu = reader.GetString(1);
                var maTuyen = reader.GetString(2);
                var maDen = reader.GetString(3);
                var hanhDong = reader.GetString(4);
                byte? mucSang = await reader.IsDBNullAsync(5, ct) ? null : reader.GetByte(5);
                var ownerMaTu = reader.GetString(6);
                var ownerMaIMEI = reader.GetString(7);
                var valid = reader.GetInt32(8) == 1;
                var ownerOnline = reader.GetBoolean(9);
                var ownerNguonChinh = reader.GetBoolean(10);
                var ownerNguonPhu = reader.GetByte(11);
                var routeCode = await reader.IsDBNullAsync(12, ct) ? null : reader.GetString(12);
                decimal? ratedPower = await reader.IsDBNullAsync(13, ct) ? null : reader.GetDecimal(13);

                var (targetType, targetCode) = !string.IsNullOrEmpty(maTu)
                    ? ("TU", maTu)
                    : !string.IsNullOrEmpty(maTuyen)
                        ? ("TUYEN", maTuyen)
                        : ("DEN", maDen);

                claimed.Add(new ClaimedCommand(
                    maLenh, targetType, targetCode, ownerMaTu, ownerMaIMEI,
                    hanhDong, mucSang, valid, ownerOnline, ownerNguonChinh, ownerNguonPhu,
                    string.IsNullOrWhiteSpace(routeCode) ? null : routeCode,
                    ratedPower));
            }
        }

        if (claimed.Count == 0)
        {
            await tx.CommitAsync(ct);
            return results;
        }

        foreach (var cmdInfo in claimed)
        {
            CommandDispatchOutcome outcome;
            if (cmdInfo.TargetType == "TU" && cmdInfo.HanhDong != "DIM")
            {
                outcome = new CommandDispatchOutcome(false, _options.LocalNow(),
                    $"Không được phép bật/tắt nguồn tủ {cmdInfo.TargetCode} trên phần mềm (tủ vận hành 24/7).");
            }
            else if (!cmdInfo.TargetValid || string.IsNullOrEmpty(cmdInfo.OwnerMaTu))
            {
                outcome = new CommandDispatchOutcome(false, _options.LocalNow(),
                    $"Không tìm thấy thiết bị đích ({cmdInfo.TargetType}: {cmdInfo.TargetCode}) hoặc thiết bị đã bị xóa.");
            }
            else if (!cmdInfo.OwnerOnline || !cmdInfo.OwnerNguonChinh || cmdInfo.OwnerNguonPhu != 0)
            {
                outcome = new CommandDispatchOutcome(false, _options.LocalNow(),
                    $"Tủ {cmdInfo.OwnerMaTu} không ở trạng thái Online điện lưới (1,1,0) nên {cmdInfo.TargetType} {cmdInfo.TargetCode} không thể vận hành.");
            }
            else
            {
                outcome = await sendAsync(cmdInfo, ct);
            }

            await using var updateCmd = conn.CreateCommand();
            updateCmd.Transaction = tx;
            if (outcome.Sent)
            {
                updateCmd.CommandText = """
                    UPDATE dbo.LenhDieuKhien
                    SET trangThaiLenh = 1,
                        thoiGianGui = @ts,
                        noiDungPhanHoi = @msg
                    WHERE maLenh = @maLenh AND trangThaiLenh = 0;
                    """;
                updateCmd.Parameters.AddWithValue("@ts", outcome.TimestampLocal);
                updateCmd.Parameters.AddWithValue("@msg", TruncateText($"Đã gửi xuống tủ {cmdInfo.OwnerMaTu}, đang chờ ACK...", 250));
            }
            else
            {
                updateCmd.CommandText = """
                    UPDATE dbo.LenhDieuKhien
                    SET trangThaiLenh = 3,
                        thoiGianGui = ISNULL(thoiGianGui, @ts),
                        thoiGianPhanHoi = @ts,
                        noiDungPhanHoi = @msg
                    WHERE maLenh = @maLenh AND trangThaiLenh = 0;
                    """;
                updateCmd.Parameters.AddWithValue("@ts", outcome.TimestampLocal);
                updateCmd.Parameters.AddWithValue("@msg", TruncateText(outcome.ErrorMessage ?? "Gửi lệnh thất bại.", 250));
            }

            updateCmd.Parameters.AddWithValue("@maLenh", cmdInfo.MaLenh);
            await updateCmd.ExecuteNonQueryAsync(ct);

            results.Add((cmdInfo, outcome));
        }

        await tx.CommitAsync(ct);
        return results;
    }

    public async Task<bool> ApplyCommandAckAsync(long maLenh, bool success, string? responseMessage, DateTime responseAtLocal, CancellationToken ct)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        ExecutedCommandInfo? cmdInfo = null;
        await using (var updateCmd = conn.CreateCommand())
        {
            updateCmd.Transaction = tx;
            updateCmd.CommandText = """
                UPDATE dbo.LenhDieuKhien
                SET trangThaiLenh = @newStatus,
                    thoiGianPhanHoi = @ts,
                    noiDungPhanHoi = @msg
                OUTPUT RTRIM(deleted.maTu), RTRIM(deleted.maTuyen), RTRIM(deleted.maDen), UPPER(RTRIM(deleted.hanhDong)), deleted.mucSang
                WHERE maLenh = @maLenh AND trangThaiLenh = 1;
                """;
            updateCmd.Parameters.AddWithValue("@newStatus", success ? (byte)2 : (byte)3);
            updateCmd.Parameters.AddWithValue("@ts", responseAtLocal);
            updateCmd.Parameters.AddWithValue("@msg", TruncateText(
                string.IsNullOrWhiteSpace(responseMessage)
                    ? (success ? "Thiết bị xác nhận thực thi thành công." : "Thiết bị báo lỗi thực thi.")
                    : responseMessage,
                250));
            updateCmd.Parameters.AddWithValue("@maLenh", maLenh);

            await using var reader = await updateCmd.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct))
            {
                cmdInfo = new ExecutedCommandInfo(
                    maLenh,
                    await reader.IsDBNullAsync(0, ct) ? null : reader.GetString(0),
                    await reader.IsDBNullAsync(1, ct) ? null : reader.GetString(1),
                    await reader.IsDBNullAsync(2, ct) ? null : reader.GetString(2),
                    reader.GetString(3),
                    await reader.IsDBNullAsync(4, ct) ? null : reader.GetByte(4));
            }
        }

        if (cmdInfo is null)
        {
            await tx.RollbackAsync(ct);
            return false;
        }

        if (success)
        {
            await SyncExecutedDeviceStateAsync(conn, tx, cmdInfo, ct);
        }

        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<int> TimeoutExpiredCommandsAsync(int timeoutSeconds, DateTime nowLocal, CancellationToken ct)
    {
        var cutoff = nowLocal.AddSeconds(-Math.Max(3, timeoutSeconds));

        await using var conn = await OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            UPDATE dbo.LenhDieuKhien
            SET trangThaiLenh = 4,
                thoiGianPhanHoi = @now,
                noiDungPhanHoi = @msg
            WHERE trangThaiLenh = 1
              AND thoiGianGui IS NOT NULL
              AND thoiGianGui <= @cutoff;
            """;
        cmd.Parameters.AddWithValue("@now", nowLocal);
        cmd.Parameters.AddWithValue("@cutoff", cutoff);
        cmd.Parameters.AddWithValue("@msg", $"Quá hạn phản hồi ACK từ thiết bị (>{timeoutSeconds}s).");
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<int> DispatchDueScheduleEventsAsync(DateTime nowLocal, CancellationToken ct)
    {
        var currentMinute = new DateTime(nowLocal.Year, nowLocal.Month, nowLocal.Day, nowLocal.Hour, nowLocal.Minute, 0);
        var dedupWindowEnd = currentMinute.AddMinutes(1);

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var dueList = new List<(int MaLich, string? MaTu, string? MaTuyen, string? MaDen, string HanhDong, byte? MucSang)>();

        // Đánh giá cửa sổ [now - 2 phút .. now] theo thứ tự cũ -> mới để không bị lỡ mốc nếu tủ vừa kết nối lại hoặc poll lệch giây
        for (int offset = 2; offset >= 0; offset--)
        {
            var slot = currentMinute.AddMinutes(-offset);
            var slotDate = slot.Date;
            var slotEnd = slot.AddMinutes(1);
            byte sqlDayOfWeek = slot.DayOfWeek == DayOfWeek.Sunday ? (byte)7 : (byte)slot.DayOfWeek;

            await using var selectCmd = conn.CreateCommand();
            selectCmd.Transaction = tx;
            selectCmd.CommandText = """
                SELECT DISTINCT
                    l.maLich,
                    RTRIM(l.maTu),
                    RTRIM(l.maTuyen),
                    RTRIM(l.maDen),
                    UPPER(RTRIM(ct.hanhDong)),
                    ct.mucSang
                FROM dbo.ChiTietLichVanHanh ct
                INNER JOIN dbo.LichVanHanh l ON ct.maLich = l.maLich
                WHERE l.dangApDung = 1
                  AND l.ngayBatDau <= @today
                  AND (l.ngayKetThuc IS NULL OR l.ngayKetThuc >= @today)
                  AND (ct.thuTrongTuan IS NULL OR ct.thuTrongTuan = @dayOfWeek)
                  AND DATEPART(HOUR, ct.gioThucHien) = @hour
                  AND DATEPART(MINUTE, ct.gioThucHien) = @minute
                  AND (@isCatchUp = 0 OR ISNULL(l.ngayCapNhat, l.ngayTao) < @slotEnd)
                  AND (
                        (l.maTuyen IS NOT NULL AND EXISTS (
                            SELECT 1 FROM dbo.TuyenChieuSang ty
                            INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
                            WHERE ty.maTuyen = l.maTuyen AND ty.daXoa = 0 AND tu.daXoa = 0
                              AND tu.trangThaiHoatDong = 1 AND tu.nguonChinh = 1 AND tu.nguonPhu = 0))
                     OR (l.maDen IS NOT NULL AND EXISTS (
                            SELECT 1 FROM dbo.DiemDen dm
                            INNER JOIN dbo.TuyenChieuSang ty ON dm.maTuyen = ty.maTuyen
                            INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
                            WHERE dm.maDen = l.maDen AND dm.daXoa = 0 AND ty.daXoa = 0 AND tu.daXoa = 0
                              AND tu.trangThaiHoatDong = 1 AND tu.nguonChinh = 1 AND tu.nguonPhu = 0))
                  )
                  AND NOT EXISTS (
                        SELECT 1
                        FROM dbo.LenhDieuKhien existing WITH (UPDLOCK, HOLDLOCK)
                        WHERE existing.nguonLenh = 2
                          AND existing.maLich = l.maLich
                          AND existing.hanhDong = UPPER(RTRIM(ct.hanhDong))
                          AND (
                                (existing.mucSang IS NULL AND ct.mucSang IS NULL)
                             OR (existing.mucSang = ct.mucSang)
                          )
                          AND existing.thoiGianTao >= @slotStart
                          AND existing.thoiGianTao < @dedupWindowEnd
                  );
                """;
            selectCmd.Parameters.AddWithValue("@today", slotDate);
            selectCmd.Parameters.AddWithValue("@dayOfWeek", sqlDayOfWeek);
            selectCmd.Parameters.AddWithValue("@hour", slot.Hour);
            selectCmd.Parameters.AddWithValue("@minute", slot.Minute);
            selectCmd.Parameters.AddWithValue("@isCatchUp", offset > 0 ? 1 : 0);
            selectCmd.Parameters.AddWithValue("@slotStart", slot);
            selectCmd.Parameters.AddWithValue("@slotEnd", slotEnd);
            selectCmd.Parameters.AddWithValue("@dedupWindowEnd", dedupWindowEnd);

            await using var reader = await selectCmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var maLich = reader.GetInt32(0);
                var maTu = await reader.IsDBNullAsync(1, ct) ? null : reader.GetString(1);
                var maTuyen = await reader.IsDBNullAsync(2, ct) ? null : reader.GetString(2);
                var maDen = await reader.IsDBNullAsync(3, ct) ? null : reader.GetString(3);
                var hanhDong = reader.GetString(4);
                byte? mucSang = await reader.IsDBNullAsync(5, ct) ? null : reader.GetByte(5);

                if (!dueList.Any(x => x.MaLich == maLich && x.HanhDong == hanhDong && x.MucSang == mucSang))
                {
                    dueList.Add((maLich, maTu, maTuyen, maDen, hanhDong, mucSang));
                }
            }
        }

        if (dueList.Count == 0)
        {
            await tx.CommitAsync(ct);
            return 0;
        }

        foreach (var item in dueList)
        {
            byte? effectiveMucSang = item.HanhDong == "DIM"
                ? Math.Clamp(item.MucSang ?? (byte)100, (byte)0, (byte)100)
                : null;

            await using var insertCmd = conn.CreateCommand();
            insertCmd.Transaction = tx;
            insertCmd.CommandText = """
                INSERT INTO dbo.LenhDieuKhien
                    (maTu, maTuyen, maDen, hanhDong, mucSang, nguonLenh, trangThaiLenh, thoiGianTao, maNguoiDung, maLich)
                VALUES
                    (@maTu, @maTuyen, @maDen, @hanhDong, @mucSang, 2, 0, @now, NULL, @maLich);
                """;
            insertCmd.Parameters.AddWithValue("@maTu", string.IsNullOrWhiteSpace(item.MaTu) ? DBNull.Value : item.MaTu);
            insertCmd.Parameters.AddWithValue("@maTuyen", string.IsNullOrWhiteSpace(item.MaTuyen) ? DBNull.Value : item.MaTuyen);
            insertCmd.Parameters.AddWithValue("@maDen", string.IsNullOrWhiteSpace(item.MaDen) ? DBNull.Value : item.MaDen);
            insertCmd.Parameters.AddWithValue("@hanhDong", item.HanhDong);
            insertCmd.Parameters.AddWithValue("@mucSang", effectiveMucSang.HasValue ? effectiveMucSang.Value : DBNull.Value);
            insertCmd.Parameters.AddWithValue("@now", nowLocal);
            insertCmd.Parameters.AddWithValue("@maLich", item.MaLich);
            await insertCmd.ExecuteNonQueryAsync(ct);
        }

        await tx.CommitAsync(ct);
        return dueList.Count;
    }

    public async Task<long?> EnqueueCommandAsync(
        string? maTu,
        string? maTuyen,
        string? maDen,
        string hanhDong,
        byte? mucSang,
        byte nguonLenh,
        string? maNguoiDung,
        CancellationToken ct)
    {
        var normalizedAction = hanhDong.Trim().ToUpperInvariant();
        byte? effectiveDim = normalizedAction == "DIM"
            ? Math.Clamp(mucSang ?? (byte)100, (byte)0, (byte)100)
            : null; // Bắt buộc là NULL với lệnh BAT và TAT theo ràng buộc CK_Lenh_MucSang

        string? targetTu = null;
        string? targetTuyen = null;
        string? targetDen = null;

        if (!string.IsNullOrWhiteSpace(maDen))
        {
            targetDen = maDen.Trim();
        }
        else if (!string.IsNullOrWhiteSpace(maTuyen))
        {
            targetTuyen = maTuyen.Trim();
        }
        else if (!string.IsNullOrWhiteSpace(maTu))
        {
            targetTu = maTu.Trim();
        }

        await using var conn = await OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            DECLARE @resolvedUser CHAR(10) = @maNguoiDung;
            IF @nguonLenh = 1 AND (@resolvedUser IS NULL OR LTRIM(RTRIM(@resolvedUser)) = '')
            BEGIN
                SELECT TOP (1) @resolvedUser = maNguoiDung
                FROM dbo.NguoiDung
                WHERE daXoa = 0
                ORDER BY CASE WHEN maVaiTro = 1 THEN 0 ELSE 1 END, maNguoiDung ASC;
            END

            INSERT INTO dbo.LenhDieuKhien
                (maTu, maTuyen, maDen, hanhDong, mucSang, nguonLenh, trangThaiLenh, thoiGianTao, maNguoiDung)
            OUTPUT INSERTED.maLenh
            VALUES
                (@maTu, @maTuyen, @maDen, @hanhDong, @mucSang, @nguonLenh, 0, @now, @resolvedUser);
            """;
        cmd.Parameters.AddWithValue("@maTu", string.IsNullOrWhiteSpace(targetTu) ? DBNull.Value : targetTu);
        cmd.Parameters.AddWithValue("@maTuyen", string.IsNullOrWhiteSpace(targetTuyen) ? DBNull.Value : targetTuyen);
        cmd.Parameters.AddWithValue("@maDen", string.IsNullOrWhiteSpace(targetDen) ? DBNull.Value : targetDen);
        cmd.Parameters.AddWithValue("@hanhDong", normalizedAction);
        cmd.Parameters.AddWithValue("@mucSang", effectiveDim.HasValue ? effectiveDim.Value : DBNull.Value);
        cmd.Parameters.AddWithValue("@nguonLenh", nguonLenh);
        cmd.Parameters.AddWithValue("@now", _options.LocalNow());
        cmd.Parameters.AddWithValue("@maNguoiDung", string.IsNullOrWhiteSpace(maNguoiDung) ? DBNull.Value : maNguoiDung.Trim());

        var obj = await cmd.ExecuteScalarAsync(ct);
        return obj is long id ? id : Convert.ToInt64(obj);
    }

    private static async Task SyncExecutedDeviceStateAsync(
        SqlConnection conn,
        SqlTransaction tx,
        ExecutedCommandInfo info,
        CancellationToken ct)
    {
        var dimValue = info.MucSang.HasValue ? Math.Clamp(info.MucSang.Value, (byte)0, (byte)100) : (byte)100;
        var turnOn = info.HanhDong == "BAT" || (info.HanhDong == "DIM" && dimValue > 0);
        var activeFlag = turnOn ? (byte)1 : (byte)0; // 1 = Hoat dong, 0 = Khong hoat dong

        if (!string.IsNullOrEmpty(info.MaTu) && info.HanhDong == "DIM")
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                UPDATE ty
                SET ty.trangThaiHoatDong = CASE
                        WHEN ty.trangThaiHoatDong = 2 THEN 2
                        WHEN tu.trangThaiHoatDong = 1 AND tu.nguonChinh = 1 AND tu.nguonPhu = 0 THEN 1
                        ELSE 0
                    END,
                    ty.mucSangHienTai = @dim
                FROM dbo.TuyenChieuSang ty
                INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
                WHERE RTRIM(ty.maTu) = @maTu AND ty.daXoa = 0 AND tu.daXoa = 0;

                UPDATE d
                SET d.trangThaiHoatDong = @active,
                    d.doSang = @dim
                FROM dbo.DiemDen d
                INNER JOIN dbo.TuyenChieuSang ty ON d.maTuyen = ty.maTuyen
                WHERE RTRIM(ty.maTu) = @maTu AND d.daXoa = 0 AND ty.daXoa = 0;
                """;
            cmd.Parameters.AddWithValue("@active", activeFlag);
            cmd.Parameters.AddWithValue("@dim", turnOn ? dimValue : (byte)0);
            cmd.Parameters.AddWithValue("@maTu", info.MaTu);
            await cmd.ExecuteNonQueryAsync(ct);
        }
        else if (!string.IsNullOrEmpty(info.MaTuyen))
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                UPDATE ty
                SET ty.trangThaiHoatDong = CASE
                        WHEN ty.trangThaiHoatDong = 2 THEN 2
                        WHEN tu.trangThaiHoatDong = 1 AND tu.nguonChinh = 1 AND tu.nguonPhu = 0 THEN 1
                        ELSE 0
                    END,
                    ty.mucSangHienTai = @dim
                FROM dbo.TuyenChieuSang ty
                INNER JOIN dbo.TuChieuSang tu ON ty.maTu = tu.maTu
                WHERE RTRIM(ty.maTuyen) = @maTuyen AND ty.daXoa = 0 AND tu.daXoa = 0;

                UPDATE d
                SET d.trangThaiHoatDong = @active,
                    d.doSang = @dim
                FROM dbo.DiemDen d
                INNER JOIN dbo.TuyenChieuSang ty ON d.maTuyen = ty.maTuyen
                WHERE RTRIM(ty.maTuyen) = @maTuyen AND d.daXoa = 0 AND ty.daXoa = 0;
                """;
            cmd.Parameters.AddWithValue("@active", activeFlag);
            cmd.Parameters.AddWithValue("@dim", turnOn ? dimValue : (byte)0);
            cmd.Parameters.AddWithValue("@maTuyen", info.MaTuyen);
            await cmd.ExecuteNonQueryAsync(ct);
        }
        else if (!string.IsNullOrEmpty(info.MaDen))
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = """
                UPDATE dbo.DiemDen
                SET trangThaiHoatDong = @active,
                    doSang = @dim
                WHERE RTRIM(maDen) = @maDen AND daXoa = 0;
                """;
            cmd.Parameters.AddWithValue("@active", activeFlag);
            cmd.Parameters.AddWithValue("@dim", turnOn ? dimValue : (byte)0);
            cmd.Parameters.AddWithValue("@maDen", info.MaDen);
            await cmd.ExecuteNonQueryAsync(ct);
        }
    }

    private static async Task EvaluateTelemetryAlertsAsync(
        SqlConnection conn,
        SqlTransaction tx,
        string cleanTu,
        TelemetryMessage telemetry,
        DateTime measuredAtLocal,
        CancellationToken ct)
    {
        if (telemetry.Tu is not null)
        {
            var nguonChinh = telemetry.Tu.NguonChinh;
            var nguonPhu = NormalizeAuxiliarySource(nguonChinh, telemetry.Tu.NguonPhu);

            if (nguonChinh && nguonPhu == 0)
            {
                // Khi điện lưới ổn định trở lại (1,1,0), tự động đóng các cảnh báo mất kết nối/mất điện lưới/ắc quy trước đó của tủ.
                await ResolveOpenAlertsAsync(
                    conn,
                    tx,
                    cleanTu,
                    null,
                    AlertResolutionScope.GridRestored,
                    measuredAtLocal,
                    "Tự động đóng khi tủ khôi phục nguồn điện lưới bình thường (1,1,0).",
                    ct);
            }

            decimal underVoltThreshold = 185m;
            int? underVoltConfigId = null;
            byte underVoltSeverity = 2;
            var underVoltEnabled = true;

            await using (var cfgCmd = conn.CreateCommand())
            {
                cfgCmd.Transaction = tx;
                cfgCmd.CommandText = """
                    SELECT TOP (1) maCauHinh, nguongGiaTri, mucDo, dangBat
                    FROM dbo.CauHinhCanhBao
                    WHERE loaiCanhBao IN ('SUT_AP', 'DIEN_AP', 'CANH_BAO_DIEN')
                    ORDER BY CASE WHEN dangBat = 1 THEN 0 ELSE 1 END, maCauHinh ASC;
                    """;
                await using var r = await cfgCmd.ExecuteReaderAsync(ct);
                if (await r.ReadAsync(ct))
                {
                    underVoltConfigId = r.GetInt32(0);
                    underVoltThreshold = r.GetDecimal(1);
                    underVoltSeverity = r.GetByte(2);
                    underVoltEnabled = r.GetBoolean(3);
                }
            }

            if (nguonChinh && nguonPhu == 0 && underVoltEnabled)
            {
                var weakPhases = new List<string>(3);
                if (telemetry.Tu.DienApPha1 < underVoltThreshold)
                    weakPhases.Add(string.Create(CultureInfo.InvariantCulture, $"Pha A còn {telemetry.Tu.DienApPha1:0.0}V"));
                if (telemetry.Tu.DienApPha2 < underVoltThreshold)
                    weakPhases.Add(string.Create(CultureInfo.InvariantCulture, $"Pha B còn {telemetry.Tu.DienApPha2:0.0}V"));
                if (telemetry.Tu.DienApPha3 < underVoltThreshold)
                    weakPhases.Add(string.Create(CultureInfo.InvariantCulture, $"Pha C còn {telemetry.Tu.DienApPha3:0.0}V"));

                if (weakPhases.Count > 0)
                {
                    var detail = string.Join(", ", weakPhases);
                    var msg = string.Create(CultureInfo.InvariantCulture,
                        $"Tủ {cleanTu} bị yếu điện: {detail} (mức tối thiểu {underVoltThreshold:0.0}V).");
                    await RaiseOpenAlertIfAbsentAsync(
                        conn,
                        tx,
                        underVoltConfigId,
                        underVoltSeverity,
                        cleanTu,
                        null,
                        null,
                        msg,
                        measuredAtLocal,
                        ct);
                }
                else
                {
                    // Điện áp cả 3 pha đã ổn định lại -> tự động đóng cảnh báo sụt áp (KV001 -> ND0003/ND003, khu vực khác -> NULL).
                    await ResolveOpenAlertsAsync(
                        conn,
                        tx,
                        cleanTu,
                        null,
                        AlertResolutionScope.VoltageRestored,
                        measuredAtLocal,
                        "Đã khắc phục sự cố sụt áp, điện áp tủ ổn định trở lại.",
                        ct);
                }
            }
            else if (!nguonChinh)
            {
                // Ắc quy sắp cạn: thiết bị báo (1,0,2) HOẶC điện áp đo được ≤ ngưỡng AC_QUY_SAP_CAN (V).
                // Simulator đọc cùng ngưỡng này nên 2 điều kiện luôn khớp nhau.
                int? lowBatCfgId = null;
                byte lowBatSeverity = 3;
                var lowBatThreshold = BatteryLevel.DefaultLowThresholdVolts;
                var lowBatEnabled = true;
                await using (var cfgCmd = conn.CreateCommand())
                {
                    cfgCmd.Transaction = tx;
                    cfgCmd.CommandText = """
                        SELECT TOP (1) maCauHinh, mucDo, nguongGiaTri, dangBat
                        FROM dbo.CauHinhCanhBao
                        WHERE loaiCanhBao = 'AC_QUY_SAP_CAN'
                        ORDER BY CASE WHEN dangBat = 1 THEN 0 ELSE 1 END, maCauHinh ASC;
                        """;
                    await using var r = await cfgCmd.ExecuteReaderAsync(ct);
                    if (await r.ReadAsync(ct))
                    {
                        lowBatEnabled = r.GetBoolean(3);
                        if (lowBatEnabled)
                        {
                            lowBatCfgId = r.GetInt32(0);
                            lowBatSeverity = r.GetByte(1);
                        }
                        if (!r.IsDBNull(2) && r.GetDecimal(2) > BatteryLevel.DepletedVolts)
                        {
                            lowBatThreshold = r.GetDecimal(2);
                        }
                    }
                }

                var ubat = telemetry.Tu.DienApAcQuy;
                var lowByVoltage = lowBatEnabled && ubat.HasValue && ubat.Value <= lowBatThreshold;

                if (nguonPhu == 2 || lowByVoltage)
                {
                    var batteryDetail = ubat.HasValue
                        ? string.Create(CultureInfo.InvariantCulture,
                            $" Điện áp {ubat.Value:0.00}V (~{BatteryLevel.ToPercent(ubat.Value)}%), ngưỡng {lowBatThreshold:0.00}V.")
                        : string.Empty;
                    await RaiseOpenAlertIfAbsentAsync(
                        conn, tx, lowBatCfgId, lowBatSeverity, cleanTu, null, null,
                        $"Cảnh báo khẩn: Tủ {cleanTu} mất điện lưới và ắc quy dự phòng sắp cạn (1,0,2).{batteryDetail}",
                        measuredAtLocal, ct);
                }
                else
                {
                    int? gridLossCfgId = null;
                    byte gridLossSeverity = 2;
                    await using (var cfgCmd = conn.CreateCommand())
                    {
                        cfgCmd.Transaction = tx;
                        cfgCmd.CommandText = "SELECT TOP (1) maCauHinh, mucDo FROM dbo.CauHinhCanhBao WHERE loaiCanhBao = 'MAT_DIEN_LUOI' AND dangBat = 1 ORDER BY maCauHinh ASC;";
                        await using var r = await cfgCmd.ExecuteReaderAsync(ct);
                        if (await r.ReadAsync(ct))
                        {
                            gridLossCfgId = r.GetInt32(0);
                            gridLossSeverity = r.GetByte(1);
                        }
                    }

                    await RaiseOpenAlertIfAbsentAsync(
                        conn, tx, gridLossCfgId, gridLossSeverity, cleanTu, null, null,
                        $"Tủ {cleanTu} mất điện lưới, đang hoạt động bằng ắc quy (1,0,1).",
                        measuredAtLocal, ct);
                }
            }
        }

        if (telemetry.Den.Count == 0) return;

        int? heatConfigId = null;
        decimal heatThreshold = 75m;
        byte heatSeverity = 3;

        await using (var cfgCmd = conn.CreateCommand())
        {
            cfgCmd.Transaction = tx;
            cfgCmd.CommandText = """
                SELECT TOP (1) maCauHinh, nguongGiaTri, mucDo
                FROM dbo.CauHinhCanhBao
                WHERE loaiCanhBao = 'QUA_NHIET' AND dangBat = 1
                ORDER BY maCauHinh ASC;
                """;
            await using var r = await cfgCmd.ExecuteReaderAsync(ct);
            if (!await r.ReadAsync(ct)) return;
            heatConfigId = r.GetInt32(0);
            heatThreshold = r.GetDecimal(1);
            heatSeverity = r.GetByte(2);
        }

        foreach (var den in telemetry.Den)
        {
            if (string.IsNullOrWhiteSpace(den.MaDen)) continue;
            var cleanDen = den.MaDen.Trim();
            if (den.NhietDoLed >= heatThreshold)
            {
                var msg = string.Create(CultureInfo.InvariantCulture,
                    $"Đèn {cleanDen} nóng bất thường: {den.NhietDoLed:0.0}°C (mức an toàn {heatThreshold:0.0}°C).");
                await RaiseOpenAlertIfAbsentAsync(
                    conn,
                    tx,
                    heatConfigId,
                    heatSeverity,
                    null,
                    null,
                    cleanDen,
                    msg,
                    measuredAtLocal,
                    ct);
            }
            else
            {
                // Nhiệt độ LED đã trở về mức an toàn -> tự động đóng cảnh báo quá nhiệt (KV001 -> ND0003/ND003, khu vực khác -> NULL).
                await ResolveOpenAlertsAsync(
                    conn,
                    tx,
                    cleanTu,
                    cleanDen,
                    AlertResolutionScope.LampTempRestored,
                    measuredAtLocal,
                    "Đã khắc phục sự cố quá nhiệt, nhiệt độ đèn trở lại bình thường.",
                    ct);
            }
        }
    }

    private enum AlertResolutionScope
    {
        ReconnectOnline,
        GridRestored,
        VoltageRestored,
        LampTempRestored
    }

    private static async Task ResolveOpenAlertsAsync(
        SqlConnection conn,
        SqlTransaction? tx,
        string cleanTu,
        string? cleanDen,
        AlertResolutionScope scope,
        DateTime resolvedAtLocal,
        string note,
        CancellationToken ct)
    {
        var filterClause = scope switch
        {
            AlertResolutionScope.ReconnectOnline => """
                AND RTRIM(cb.maTu) = @maTu
                AND cb.maTuyen IS NULL
                AND cb.maDen IS NULL
                AND (
                      cfg.loaiCanhBao = 'MAT_KET_NOI'
                   OR (cb.maCauHinh IS NULL AND cb.noiDung LIKE N'Tủ % Offline%')
                )
                """,
            AlertResolutionScope.GridRestored => """
                AND RTRIM(cb.maTu) = @maTu
                AND cb.maTuyen IS NULL
                AND cb.maDen IS NULL
                AND (
                      cfg.loaiCanhBao IN ('MAT_DIEN_LUOI', 'AC_QUY_SAP_CAN', 'MAT_KET_NOI')
                   OR (cb.maCauHinh IS NULL AND cb.noiDung LIKE N'Tủ % Offline%')
                )
                """,
            AlertResolutionScope.VoltageRestored => """
                AND RTRIM(cb.maTu) = @maTu
                AND cb.maTuyen IS NULL
                AND cb.maDen IS NULL
                AND (
                      cfg.loaiCanhBao IN ('SUT_AP', 'DIEN_AP', 'CANH_BAO_DIEN')
                   OR (cb.maCauHinh IS NULL AND (cb.noiDung LIKE N'Tủ % yếu điện%' OR cb.noiDung LIKE N'Tủ % sụt áp%'))
                )
                """,
            AlertResolutionScope.LampTempRestored => """
                AND RTRIM(cb.maDen) = @maDen
                AND cfg.loaiCanhBao = 'QUA_NHIET'
                """,
            _ => throw new ArgumentOutOfRangeException(nameof(scope))
        };

        await using var cmd = conn.CreateCommand();
        if (tx is not null) cmd.Transaction = tx;
        cmd.CommandText = $"""
            UPDATE cb
            SET cb.trangThaiXuLy = 1,
                cb.thoiGianXuLy = CASE WHEN @ts >= cb.thoiGianPhatSinh THEN @ts ELSE cb.thoiGianPhatSinh END,
                cb.ghiChuXuLy = ISNULL(cb.ghiChuXuLy, @note)
            FROM dbo.CanhBao cb
            LEFT JOIN dbo.CauHinhCanhBao cfg ON cb.maCauHinh = cfg.maCauHinh
            WHERE cb.trangThaiXuLy = 0
            {filterClause};
            """;
        cmd.Parameters.AddWithValue("@maTu", cleanTu);
        cmd.Parameters.AddWithValue("@maDen", string.IsNullOrWhiteSpace(cleanDen) ? DBNull.Value : cleanDen);
        cmd.Parameters.AddWithValue("@ts", resolvedAtLocal);
        cmd.Parameters.AddWithValue("@note", note);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task RaiseOpenAlertIfAbsentAsync(
        SqlConnection conn,
        SqlTransaction tx,
        int? maCauHinh,
        byte mucDo,
        string? maTu,
        string? maTuyen,
        string? maDen,
        string noiDung,
        DateTime occurredAtLocal,
        CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            IF NOT EXISTS (
                SELECT 1
                FROM dbo.CanhBao
                WHERE trangThaiXuLy = 0
                  AND ((@maTu IS NOT NULL AND RTRIM(maTu) = @maTu)
                    OR (@maTuyen IS NOT NULL AND RTRIM(maTuyen) = @maTuyen)
                    OR (@maDen IS NOT NULL AND RTRIM(maDen) = @maDen))
                  AND ((@maCauHinh IS NOT NULL AND maCauHinh = @maCauHinh)
                    OR (@maCauHinh IS NULL AND maCauHinh IS NULL AND LEFT(noiDung, 20) = LEFT(@noiDung, 20)))
            )
            BEGIN
                DECLARE @exactTu CHAR(10) = NULL;
                DECLARE @exactTuyen CHAR(10) = NULL;
                DECLARE @exactDen CHAR(10) = NULL;

                IF @maDen IS NOT NULL
                    SELECT TOP (1) @exactDen = maDen FROM dbo.DiemDen WHERE RTRIM(maDen) = @maDen AND daXoa = 0;
                ELSE IF @maTuyen IS NOT NULL
                    SELECT TOP (1) @exactTuyen = maTuyen FROM dbo.TuyenChieuSang WHERE RTRIM(maTuyen) = @maTuyen AND daXoa = 0;
                ELSE IF @maTu IS NOT NULL
                    SELECT TOP (1) @exactTu = maTu FROM dbo.TuChieuSang WHERE RTRIM(maTu) = @maTu AND daXoa = 0;

                IF @exactTu IS NOT NULL OR @exactTuyen IS NOT NULL OR @exactDen IS NOT NULL
                BEGIN
                    INSERT INTO dbo.CanhBao (maCauHinh, maTu, maTuyen, maDen, noiDung, mucDo, trangThaiXuLy, thoiGianPhatSinh)
                    VALUES (@maCauHinh, @exactTu, @exactTuyen, @exactDen, @noiDung, @mucDo, 0, @ts);
                END
            END
            """;
        cmd.Parameters.AddWithValue("@maCauHinh", maCauHinh.HasValue ? maCauHinh.Value : DBNull.Value);
        cmd.Parameters.AddWithValue("@mucDo", Math.Clamp(mucDo, (byte)1, (byte)3));
        cmd.Parameters.AddWithValue("@maTu", string.IsNullOrWhiteSpace(maTu) ? DBNull.Value : maTu.Trim());
        cmd.Parameters.AddWithValue("@maTuyen", string.IsNullOrWhiteSpace(maTuyen) ? DBNull.Value : maTuyen.Trim());
        cmd.Parameters.AddWithValue("@maDen", string.IsNullOrWhiteSpace(maDen) ? DBNull.Value : maDen.Trim());
        cmd.Parameters.AddWithValue("@noiDung", TruncateText(noiDung, 250));
        cmd.Parameters.AddWithValue("@ts", occurredAtLocal);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task ForceDeactivateCabinetLoadsAsync(
        SqlConnection conn,
        SqlTransaction tx,
        string cleanTu,
        CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            UPDATE dbo.TuyenChieuSang
            SET trangThaiHoatDong = CASE WHEN trangThaiHoatDong = 2 THEN 2 ELSE 0 END,
                mucSangHienTai = 0
            WHERE RTRIM(maTu) = @maTu AND daXoa = 0;

            UPDATE d
            SET d.trangThaiHoatDong = CASE WHEN d.trangThaiHoatDong = 2 THEN 2 ELSE 0 END,
                d.doSang = 0,
                d.dienAp = 0,
                d.dongDien = 0,
                d.congSuatThucTe = 0
            FROM dbo.DiemDen d
            INNER JOIN dbo.TuyenChieuSang ty ON d.maTuyen = ty.maTuyen
            WHERE RTRIM(ty.maTu) = @maTu AND d.daXoa = 0 AND ty.daXoa = 0;
            """;
        cmd.Parameters.AddWithValue("@maTu", cleanTu);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static byte NormalizeAuxiliarySource(bool nguonChinh, byte rawNguonPhu)
    {
        if (nguonChinh) return 0;
        return rawNguonPhu is 1 or 2 ? rawNguonPhu : (byte)1;
    }

    private static decimal ClampDecimal(decimal value, decimal min, decimal max, int scale)
        => Math.Round(Math.Clamp(value, min, max), scale, MidpointRounding.AwayFromZero);

    private static void AddDecimalParam(SqlCommand cmd, string name, decimal value, byte precision, byte scale)
    {
        var p = cmd.Parameters.Add(name, SqlDbType.Decimal);
        p.Precision = precision;
        p.Scale = scale;
        p.Value = value;
    }

    private static string TruncateText(string value, int maxLength)
        => value.Length <= maxLength ? value : value[..maxLength];
}
