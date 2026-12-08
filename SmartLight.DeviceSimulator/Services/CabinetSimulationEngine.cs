using System.Globalization;
using System.Text;
using SmartLight.Battery;
using SmartLight.DeviceSimulator.Models;
using SmartLight.DeviceSimulator.Protocol;

namespace SmartLight.DeviceSimulator.Services;

public enum CommandResponseMode
{
    Normal = 1,
    ForceError = 2,
    SilentTimeout = 3
}

/// <summary>
/// Quản lý trạng thái nội bộ Tủ -> Tuyến -> Đèn, xử lý lệnh điều khiển và sinh dữ liệu đo lường giả lập.
/// </summary>
public sealed class CabinetSimulationEngine
{
    // Điện áp sạc nổi khi có điện lưới (1,1,0)
    private const decimal FloatChargeVolts = 13.40m;
    // Điện áp ắc quy đầy khi vừa mất điện lưới và bắt đầu xả (1,0,1)
    private const decimal FullRestVolts = 12.60m;

    private static readonly object ThresholdSync = new();
    private static decimal _lowBatteryThresholdVolts = BatteryLevel.DefaultLowThresholdVolts;

    /// <summary>
    /// Ngưỡng "sắp cạn" (V), đọc từ CauHinhCanhBao.AC_QUY_SAP_CAN để khớp với ngưỡng HES dùng sinh cảnh báo.
    /// </summary>
    public static decimal LowBatteryThresholdVolts
    {
        get { lock (ThresholdSync) return _lowBatteryThresholdVolts; }
        set
        {
            // Chỉ nhận ngưỡng hợp lệ nằm giữa mức cạn kiệt và mức đầy.
            if (value <= BatteryLevel.DepletedVolts || value >= FullRestVolts) return;
            lock (ThresholdSync) _lowBatteryThresholdVolts = value;
        }
    }

    private readonly object _sync = new();
    private readonly SimulatedCabinet _cabinet;
    private readonly Random _random;
    private DateTime _lastEnergySampleUtc = DateTime.UtcNow;
    private bool _faultInjectionEnabled;
    private decimal _batteryVolts;
    private bool _batteryDepletedPending;

    /// <summary>Tốc độ sụt áp ắc quy khi xả (V/giây). Mặc định 0.01 V/s để demo: ~2 phút từ đầy xuống sắp cạn.</summary>
    public decimal BatteryDrainVoltsPerSecond { get; set; } = 0.01m;

    /// <summary>Tốc độ hồi áp khi có điện lưới sạc lại (V/giây).</summary>
    public decimal BatteryChargeVoltsPerSecond { get; set; } = 0.02m;

    public CommandResponseMode ResponseMode { get; set; } = CommandResponseMode.Normal;
    public bool FaultInjectionEnabled
    {
        get { lock (_sync) return _faultInjectionEnabled; }
        set
        {
            lock (_sync)
            {
                _faultInjectionEnabled = value;
                if (!value)
                {
                    foreach (var lamp in _cabinet.AllLamps)
                    {
                        lamp.NhietDoLed = (!lamp.IsOn || lamp.DoSang == 0)
                            ? 29.00m
                            : Round2(30.0m + (0.16m * lamp.DoSang) + Jitter(-0.4m, 0.4m));
                    }
                }
            }
        }
    }
    public TimeSpan SimulatedCommandDelay { get; set; } = TimeSpan.FromMilliseconds(250);

    public string MaTu => _cabinet.MaTu;
    public string TenTu => _cabinet.TenTu;
    public string MaIMEI => _cabinet.MaIMEI;

    public CabinetSimulationEngine(SimulatedCabinet cabinet, int? randomSeed = null)
    {
        _cabinet = cabinet;
        _random = randomSeed.HasValue ? new Random(randomSeed.Value) : Random.Shared;
        _batteryVolts = cabinet.DienApAcQuy ?? InitialBatteryVoltsForState();
        RefreshElectricalReadings(TimeSpan.Zero);
    }

    public decimal BatteryVolts
    {
        get { lock (_sync) return Round2(_batteryVolts); }
    }

    /// <summary>
    /// Trả về true đúng 1 lần khi ắc quy vừa xả cạn kiệt (≤ 10.5V): worker sẽ ngắt kết nối để mô phỏng tủ sập nguồn (0,0,2).
    /// </summary>
    public bool TryConsumeBatteryDepleted()
    {
        lock (_sync)
        {
            if (!_batteryDepletedPending) return false;
            _batteryDepletedPending = false;
            return true;
        }
    }

    public HelloMessage CreateHelloMessage()
    {
        lock (_sync)
        {
            return new HelloMessage(_cabinet.MaIMEI, _cabinet.MaTu, DateTime.Now);
        }
    }

    public HeartbeatMessage CreateHeartbeatMessage()
    {
        lock (_sync)
        {
            return new HeartbeatMessage(_cabinet.MaIMEI, DateTime.Now);
        }
    }

    /// <summary>
    /// Thực thi lệnh điều khiển theo chế độ kiểm thử hiện tại. Trả về null nếu đang ở chế độ SilentTimeout.
    /// </summary>
    public AckMessage? ProcessCommand(CommandMessage command)
    {
        lock (_sync)
        {
            var action = (command.HanhDong ?? string.Empty).Trim().ToUpperInvariant();
            var targetType = (command.TargetType ?? string.Empty).Trim().ToUpperInvariant();
            var targetCode = (command.TargetCode ?? string.Empty).Trim().ToUpperInvariant();

            if (ResponseMode == CommandResponseMode.SilentTimeout)
            {
                return null;
            }

            if (ResponseMode == CommandResponseMode.ForceError)
            {
                return new AckMessage(
                    command.MaLenh,
                    _cabinet.MaIMEI,
                    Success: false,
                    $"[SIM] Giả lập thiết bị báo lỗi khi thực thi {action} trên {targetType} {targetCode}.",
                    DateTime.Now);
            }

            if (action is not ("BAT" or "TAT" or "DIM"))
            {
                return CreateFailureAck(command.MaLenh, $"Hành động '{command.HanhDong}' không hợp lệ.");
            }

            if (action == "DIM" && command.MucSang is null or > 100)
            {
                return CreateFailureAck(command.MaLenh, "Lệnh DIM yêu cầu mucSang trong khoảng 0..100.");
            }

            string resultDescription;
            switch (targetType)
            {
                case "TU":
                    if (action != "DIM")
                    {
                        return CreateFailureAck(command.MaLenh,
                            $"Không được phép bật/tắt nguồn tủ {_cabinet.MaTu} trên phần mềm (tủ vận hành liên tục 24/7).");
                    }
                    if (!_cabinet.NguonChinh || _cabinet.NguonPhu != 0)
                    {
                        return CreateFailureAck(command.MaLenh,
                            $"Tủ {_cabinet.MaTu} đang mất điện lưới (chạy ắc quy), không thể DIM các tuyến/đèn thuộc tủ.");
                    }
                    foreach (var lamp in _cabinet.AllLamps)
                    {
                        ApplyActionToLamp(lamp, action, command.MucSang);
                    }
                    resultDescription = $"Đã thực thi {FormatAction(action, command.MucSang)} toàn bộ tủ {_cabinet.MaTu} ({_cabinet.Routes.Count} tuyến, {_cabinet.AllLamps.Count()} đèn).";
                    break;

                case "TUYEN":
                    if (!_cabinet.NguonChinh || _cabinet.NguonPhu != 0)
                    {
                        return CreateFailureAck(command.MaLenh,
                            $"Tủ {_cabinet.MaTu} đang mất điện lưới (chạy ắc quy), tuyến {targetCode} không thể vận hành.");
                    }
                    var route = _cabinet.Routes.FirstOrDefault(r =>
                        r.MaTuyen.Equals(targetCode, StringComparison.OrdinalIgnoreCase));
                    if (route is null)
                    {
                        route = new SimulatedRoute
                        {
                            MaTuyen = targetCode,
                            TenTuyen = $"Tuyến {targetCode}",
                            IsOn = true,
                            MucSangHienTai = 0
                        };
                        _cabinet.Routes.Add(route);
                    }
                    foreach (var lamp in route.Lamps)
                    {
                        ApplyActionToLamp(lamp, action, command.MucSang);
                    }
                    resultDescription = $"Đã thực thi {FormatAction(action, command.MucSang)} tuyến {route.MaTuyen} ({route.Lamps.Count} đèn).";
                    break;

                case "DEN":
                    if (!_cabinet.NguonChinh || _cabinet.NguonPhu != 0)
                    {
                        return CreateFailureAck(command.MaLenh,
                            $"Tủ {_cabinet.MaTu} đang mất điện lưới (chạy ắc quy), điểm đèn {targetCode} không thể vận hành.");
                    }
                    var singleLamp = _cabinet.AllLamps.FirstOrDefault(d =>
                        d.MaDen.Equals(targetCode, StringComparison.OrdinalIgnoreCase));
                    if (singleLamp is null)
                    {
                        var ownerRoute = (!string.IsNullOrWhiteSpace(command.RouteCode)
                            ? _cabinet.Routes.FirstOrDefault(r => r.MaTuyen.Equals(command.RouteCode.Trim(), StringComparison.OrdinalIgnoreCase))
                            : null) ?? _cabinet.Routes.FirstOrDefault();

                        if (ownerRoute is null)
                        {
                            return CreateFailureAck(command.MaLenh, $"Không tìm thấy tuyến phù hợp cho điểm đèn '{targetCode}' thuộc tủ {_cabinet.MaTu}.");
                        }

                        singleLamp = new SimulatedLamp
                        {
                            MaDen = targetCode,
                            TenDen = $"Đèn {targetCode}",
                            MaTuyen = ownerRoute.MaTuyen,
                            CongSuatDinhMuc = command.RatedPower is > 0 ? command.RatedPower.Value : 120m,
                            IsOn = false,
                            DoSang = 0,
                            NhietDoLed = 29.00m
                        };
                        ownerRoute.Lamps.Add(singleLamp);
                    }
                    ApplyActionToLamp(singleLamp, action, command.MucSang);
                    resultDescription = $"Đã thực thi {FormatAction(action, command.MucSang)} điểm đèn {singleLamp.MaDen}.";
                    break;

                default:
                    return CreateFailureAck(command.MaLenh, $"Loại đối tượng '{command.TargetType}' không được hỗ trợ.");
            }

            RefreshRouteAndCabinetAggregates();
            RefreshElectricalReadings(TimeSpan.Zero);

            return new AckMessage(command.MaLenh, _cabinet.MaIMEI, Success: true, resultDescription, DateTime.Now);
        }
    }

    /// <summary>
    /// Sinh gói dữ liệu đo lường mới nhất cho tủ, các tuyến và từng điểm đèn.
    /// </summary>
    public TelemetryMessage SampleTelemetry()
    {
        lock (_sync)
        {
            var nowUtc = DateTime.UtcNow;
            var elapsed = nowUtc - _lastEnergySampleUtc;
            if (elapsed < TimeSpan.Zero || elapsed > TimeSpan.FromMinutes(10))
            {
                elapsed = TimeSpan.Zero;
            }
            _lastEnergySampleUtc = nowUtc;

            var cabinetData = RefreshElectricalReadings(elapsed);
            var allLamps = _cabinet.AllLamps.ToList();
            var faultTargetLamp = allLamps.FirstOrDefault();

            byte ResolveLampStatus(SimulatedLamp lamp, int index)
            {
                if (FaultInjectionEnabled && index == 0) return 2; // 2: Sự cố (Quá nhiệt / hở mạch)
                if (_cabinet.NguonChinh && _cabinet.NguonPhu == 0 && lamp.IsOn && lamp.DoSang > 0) return 1; // 1: Hoạt động
                return 0; // 0: Không hoạt động
            }

            var routeSnapshots = _cabinet.Routes
                .Select(r => new RouteTelemetrySnapshot(r.MaTuyen, ResolveRouteStatus(r, faultTargetLamp), r.MucSangHienTai))
                .ToList();
            var lampData = allLamps
                .Select((d, idx) => new LampTelemetryData(
                    d.MaDen,
                    d.MaIMEI,
                    d.DienAp,
                    d.DongDien,
                    d.CongSuatThucTe,
                    d.NhietDoLed,
                    d.DoSang,
                    ResolveLampStatus(d, idx)))
                .ToList();

            return new TelemetryMessage(
                _cabinet.MaIMEI,
                _cabinet.MaTu,
                DateTime.Now,
                cabinetData,
                routeSnapshots,
                lampData);
        }
    }

    public string BuildStateSummary()
    {
        lock (_sync)
        {
            var telemetry = RefreshElectricalReadings(TimeSpan.Zero);
            var allLamps = _cabinet.AllLamps.ToList();
            var faultTargetLamp = allLamps.FirstOrDefault();

            byte ResolveLampStatus(SimulatedLamp lamp, int index)
            {
                if (FaultInjectionEnabled && index == 0) return 2;
                if (_cabinet.NguonChinh && _cabinet.NguonPhu == 0 && lamp.IsOn && lamp.DoSang > 0) return 1;
                return 0;
            }

            var powerLabel = _cabinet.NguonChinh
                ? "Điện lưới (1,1,0)"
                : _cabinet.NguonPhu == 2
                    ? "Ắc quy sắp cạn (1,0,2)"
                    : "Ắc quy (1,0,1)";

            var sb = new StringBuilder();
            sb.AppendLine($"=== TRẠNG THÁI TỦ {_cabinet.MaTu} ({_cabinet.TenTu}) | {_cabinet.MaIMEI} ===");
            sb.AppendLine(string.Create(CultureInfo.InvariantCulture,
                $"Nguồn: {powerLabel} | U=({telemetry.DienApPha1:F2}, {telemetry.DienApPha2:F2}, {telemetry.DienApPha3:F2})V | I=({telemetry.DongDienPha1:F2}, {telemetry.DongDienPha2:F2}, {telemetry.DongDienPha3:F2})A | P={telemetry.CongSuat:F3}kW | E={telemetry.DienNang:F3}kWh"));
            var ubat = telemetry.DienApAcQuy ?? 0m;
            sb.AppendLine(string.Create(CultureInfo.InvariantCulture,
                $"Ắc quy: {ubat:F2}V (~{BatteryLevel.ToPercent(ubat)}%) | Ngưỡng sắp cạn={LowBatteryThresholdVolts:F2}V | Cạn kiệt={BatteryLevel.DepletedVolts:F2}V"));

            foreach (var route in _cabinet.Routes)
            {
                var routeStatusText = ResolveRouteStatus(route, faultTargetLamp) switch
                {
                    1 => "HOẠT ĐỘNG",
                    2 => "SỰ CỐ",
                    _ => "KHÔNG HOẠT ĐỘNG"
                };
                var activeLampCount = route.Lamps.Count(l => _cabinet.NguonChinh && _cabinet.NguonPhu == 0 && l.IsOn && l.DoSang > 0);
                sb.AppendLine($"  [Tuyến {route.MaTuyen}] {route.TenTuyen} -> {routeStatusText} ({route.MucSangHienTai}% | {activeLampCount}/{route.Lamps.Count} đèn bật)");
                for (var i = 0; i < route.Lamps.Count; i++)
                {
                    var lamp = route.Lamps[i];
                    var lampIdx = allLamps.IndexOf(lamp);
                    var lampStatusText = ResolveLampStatus(lamp, lampIdx) switch
                    {
                        1 => "HOẠT ĐỘNG",
                        2 => "SỰ CỐ",
                        _ => "KHÔNG HOẠT ĐỘNG"
                    };
                    sb.AppendLine(string.Create(CultureInfo.InvariantCulture,
                        $"     - {lamp.MaDen} ({lamp.TenDen}): {lampStatusText} | Sáng={lamp.DoSang}% | U={lamp.DienAp:F1}V | I={lamp.DongDien:F3}A | P={lamp.CongSuatThucTe:F2}W | LED={lamp.NhietDoLed:F1}°C"));
                }
            }
            return sb.ToString();
        }
    }

    private AckMessage CreateFailureAck(long maLenh, string message) =>
        new(maLenh, _cabinet.MaIMEI, Success: false, message, DateTime.Now);

    private static string FormatAction(string action, byte? mucSang) =>
        action == "DIM" ? $"DIM {mucSang}%" : action;

    private static void ApplyActionToLamp(SimulatedLamp lamp, string action, byte? mucSang)
    {
        switch (action)
        {
            case "BAT":
                lamp.IsOn = true;
                lamp.DoSang = 100;
                break;
            case "TAT":
                lamp.IsOn = false;
                lamp.DoSang = 0;
                break;
            case "DIM":
                var brightness = mucSang ?? 0;
                lamp.DoSang = brightness;
                lamp.IsOn = brightness > 0;
                break;
        }
    }

    public string SetPowerSource(bool nguonChinh, byte nguonPhu)
    {
        lock (_sync)
        {
            _cabinet.NguonChinh = nguonChinh;
            _cabinet.NguonPhu = nguonChinh ? (byte)0 : (nguonPhu == 2 ? (byte)2 : (byte)1);
            AlignBatteryVoltsToPreset();

            if (!_cabinet.NguonChinh)
            {
                foreach (var lamp in _cabinet.AllLamps)
                {
                    lamp.IsOn = false;
                    lamp.DoSang = 0;
                }
            }

            RefreshRouteAndCabinetAggregates();
            RefreshElectricalReadings(TimeSpan.Zero);

            return _cabinet.NguonChinh
                ? "Điện lưới bình thường (1,1,0)"
                : _cabinet.NguonPhu == 2
                    ? "Mất điện lưới - Ắc quy sắp cạn (1,0,2)"
                    : "Mất điện lưới - Đang chạy ắc quy (1,0,1)";
        }
    }

    public string CyclePowerSourceMode()
    {
        lock (_sync)
        {
            if (_cabinet.NguonChinh)
            {
                _cabinet.NguonChinh = false;
                _cabinet.NguonPhu = 1;
            }
            else if (_cabinet.NguonPhu == 1)
            {
                _cabinet.NguonChinh = false;
                _cabinet.NguonPhu = 2;
            }
            else
            {
                _cabinet.NguonChinh = true;
                _cabinet.NguonPhu = 0;
            }
            AlignBatteryVoltsToPreset();

            if (!_cabinet.NguonChinh)
            {
                foreach (var lamp in _cabinet.AllLamps)
                {
                    lamp.IsOn = false;
                    lamp.DoSang = 0;
                }
            }

            RefreshRouteAndCabinetAggregates();
            RefreshElectricalReadings(TimeSpan.Zero);

            return _cabinet.NguonChinh
                ? "Điện lưới bình thường (1, 1, 0)"
                : _cabinet.NguonPhu == 2
                    ? "Mất điện lưới - Ắc quy sắp cạn (1, 0, 2)"
                    : "Mất điện lưới - Đang chạy ắc quy (1, 0, 1)";
        }
    }

    /// <summary>
    /// Đồng bộ cây Tuyến/Đèn mới thêm hoặc đã xóa mềm từ DB mà vẫn giữ nguyên trạng thái đang mô phỏng của các thiết bị hiện có.
    /// </summary>
    public bool SyncTopologyFromDb(SimulatedCabinet dbCabinet)
    {
        lock (_sync)
        {
            var changed = false;

            var dbRouteIds = dbCabinet.Routes
                .Select(r => r.MaTuyen)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            if (_cabinet.Routes.RemoveAll(r => !dbRouteIds.Contains(r.MaTuyen)) > 0)
            {
                changed = true;
            }

            foreach (var dbRoute in dbCabinet.Routes)
            {
                var existingRoute = _cabinet.Routes.FirstOrDefault(r =>
                    string.Equals(r.MaTuyen, dbRoute.MaTuyen, StringComparison.OrdinalIgnoreCase));

                if (existingRoute is null)
                {
                    var addedRoute = new SimulatedRoute
                    {
                        MaTuyen = dbRoute.MaTuyen,
                        TenTuyen = dbRoute.TenTuyen,
                        IsOn = _cabinet.NguonChinh && _cabinet.NguonPhu == 0,
                        MucSangHienTai = 0
                    };
                    foreach (var dbLamp in dbRoute.Lamps)
                    {
                        addedRoute.Lamps.Add(dbLamp);
                    }
                    _cabinet.Routes.Add(addedRoute);
                    changed = true;
                    continue;
                }

                var dbLampIds = dbRoute.Lamps
                    .Select(l => l.MaDen)
                    .ToHashSet(StringComparer.OrdinalIgnoreCase);

                if (existingRoute.Lamps.RemoveAll(l => !dbLampIds.Contains(l.MaDen)) > 0)
                {
                    changed = true;
                }

                foreach (var dbLamp in dbRoute.Lamps)
                {
                    var existingLamp = existingRoute.Lamps.FirstOrDefault(l =>
                        string.Equals(l.MaDen, dbLamp.MaDen, StringComparison.OrdinalIgnoreCase));
                    if (existingLamp is null)
                    {
                        existingRoute.Lamps.Add(dbLamp);
                        changed = true;
                    }
                    else if (!string.Equals(existingLamp.MaIMEI, dbLamp.MaIMEI, StringComparison.OrdinalIgnoreCase))
                    {
                        existingLamp.MaIMEI = dbLamp.MaIMEI;
                    }
                }
            }

            if (changed)
            {
                RefreshRouteAndCabinetAggregates();
                RefreshElectricalReadings(TimeSpan.Zero);
            }

            return changed;
        }
    }

    private byte ResolveRouteStatus(SimulatedRoute route, SimulatedLamp? faultTargetLamp)
    {
        if (FaultInjectionEnabled && faultTargetLamp is not null && route.Lamps.Contains(faultTargetLamp))
        {
            return 2; // 2: Tuyến có đèn sự cố
        }
        // Khi tủ vẫn vận hành bình thường (Online + điện lưới), tuyến luôn ở trạng thái Hoạt động (1)
        // ngay cả khi chưa gắn đèn hoặc tất cả đèn thuộc tuyến đang tắt.
        return (_cabinet.NguonChinh && _cabinet.NguonPhu == 0) ? (byte)1 : (byte)0;
    }

    private void RefreshRouteAndCabinetAggregates()
    {
        foreach (var route in _cabinet.Routes)
        {
            if (!_cabinet.NguonChinh || _cabinet.NguonPhu != 0)
            {
                route.IsOn = false;
                route.MucSangHienTai = 0;
                continue;
            }
            route.IsOn = true;
            route.MucSangHienTai = route.Lamps.Count == 0
                ? (byte)0
                : (byte)Math.Round(route.Lamps.Average(d => d.IsOn ? d.DoSang : 0));
        }
    }

    private decimal InitialBatteryVoltsForState()
    {
        if (_cabinet.NguonChinh) return FloatChargeVolts;
        return _cabinet.NguonPhu == 2
            ? LowBatteryThresholdVolts - 0.05m
            : FullRestVolts;
    }

    /// <summary>
    /// Khi chọn nhanh trạng thái nguồn, đưa điện áp ắc quy về vùng khớp với trạng thái đó.
    /// Điện lưới (1,1,0): giữ nguyên, ắc quy sẽ được sạc dần lên mức sạc nổi.
    /// </summary>
    private void AlignBatteryVoltsToPreset()
    {
        _batteryDepletedPending = false;
        if (_cabinet.NguonChinh) return;

        var threshold = LowBatteryThresholdVolts;
        if (_cabinet.NguonPhu == 1)
        {
            // (1,0,1): ắc quy phải còn trên ngưỡng sắp cạn; nếu đang sạc nổi thì về mức nghỉ 12.6V.
            if (_batteryVolts > FullRestVolts || _batteryVolts <= threshold)
            {
                _batteryVolts = FullRestVolts;
            }
        }
        else if (_batteryVolts >= threshold || _batteryVolts <= BatteryLevel.DepletedVolts + 0.20m)
        {
            // (1,0,2): đưa vào vùng sắp cạn, ngay dưới ngưỡng cấu hình.
            _batteryVolts = threshold - 0.05m;
        }
    }

    /// <summary>
    /// Mô phỏng điện áp ắc quy theo thời gian thực: sạc khi có điện lưới, xả dần khi mất điện lưới.
    /// Tự chuyển (1,0,1) -> (1,0,2) khi chạm ngưỡng và báo cạn kiệt khi xuống 10.5V.
    /// </summary>
    private decimal UpdateBatteryVolts(TimeSpan elapsed)
    {
        var seconds = (decimal)Math.Max(0d, elapsed.TotalSeconds);
        var gridActive = _cabinet.NguonChinh && _cabinet.NguonPhu == 0;

        if (gridActive)
        {
            _batteryVolts = seconds > 0m
                ? MoveToward(_batteryVolts, FloatChargeVolts, BatteryChargeVoltsPerSecond * seconds)
                : _batteryVolts;
            return _batteryVolts >= FloatChargeVolts - 0.10m
                ? Round2(_batteryVolts + Jitter(-0.10m, 0.10m))
                : Round2(_batteryVolts);
        }

        if (seconds > 0m)
        {
            _batteryVolts = Math.Max(BatteryLevel.DepletedVolts, _batteryVolts - BatteryDrainVoltsPerSecond * seconds);
        }

        if (_cabinet.NguonPhu == 1 && _batteryVolts <= LowBatteryThresholdVolts)
        {
            _cabinet.NguonPhu = 2; // Tự chuyển sang (1,0,2) – ắc quy sắp cạn
        }

        if (seconds > 0m && _batteryVolts <= BatteryLevel.DepletedVolts)
        {
            _batteryDepletedPending = true;
        }

        return Round2(_batteryVolts);
    }

    private CabinetTelemetryData RefreshElectricalReadings(TimeSpan elapsed)
    {
        var batteryVolts = UpdateBatteryVolts(elapsed);
        var gridActive = _cabinet.NguonChinh && _cabinet.NguonPhu == 0;
        var basePhase1 = gridActive ? Round2(222.0m + Jitter(-2.5m, 2.5m)) : 0.00m;
        var basePhase2 = gridActive ? (FaultInjectionEnabled ? Round2(174.5m + Jitter(-1.5m, 1.5m)) : Round2(223.0m + Jitter(-2.5m, 2.5m))) : 0.00m;
        var basePhase3 = gridActive ? Round2(221.5m + Jitter(-2.5m, 2.5m)) : 0.00m;

        var lamps = _cabinet.AllLamps.ToList();
        for (var i = 0; i < lamps.Count; i++)
        {
            var lamp = lamps[i];
            var isFaultedFirstLamp = FaultInjectionEnabled && i == 0;

            if (!gridActive)
            {
                lamp.IsOn = false;
                lamp.DoSang = 0;
            }

            if (!lamp.IsOn || lamp.DoSang == 0)
            {
                lamp.DienAp = 0.00m;
                lamp.CongSuatThucTe = 0.00m;
                lamp.DongDien = 0.000m;
                lamp.NhietDoLed = MoveToward(lamp.NhietDoLed, 29.00m, 0.80m);
                continue;
            }

            var phaseVoltage = (i % 3) switch
            {
                0 => basePhase1,
                1 => basePhase2,
                _ => basePhase3
            };

            if (isFaultedFirstLamp)
            {
                // Giả lập sự cố hở mạch / quá nhiệt đèn để kiểm thử cảnh báo thiết bị
                lamp.DienAp = phaseVoltage;
                lamp.CongSuatThucTe = 0.00m;
                lamp.DongDien = 0.000m;
                lamp.NhietDoLed = Round2(Math.Clamp(86.50m + Jitter(-0.5m, 1.0m), -40m, 150m));
                continue;
            }

            var loadFactor = lamp.DoSang / 100.0m;
            var actualWatts = Math.Max(0m, lamp.CongSuatDinhMuc * loadFactor * (1m + Jitter(-0.02m, 0.02m)));
            var currentAmp = phaseVoltage > 0m ? actualWatts / (phaseVoltage * 0.95m) : 0m;
            var targetTemp = 30.0m + (0.16m * lamp.DoSang) + Jitter(-0.4m, 0.4m);

            lamp.DienAp = phaseVoltage;
            lamp.CongSuatThucTe = Round2(actualWatts);
            lamp.DongDien = Math.Round(Math.Max(0m, currentAmp), 3, MidpointRounding.AwayFromZero);
            lamp.NhietDoLed = Round2(Math.Clamp(MoveToward(lamp.NhietDoLed, targetTemp, 1.20m), -40m, 150m));
        }

        decimal p1Watts = 0m, p2Watts = 0m, p3Watts = 0m;
        for (var i = 0; i < lamps.Count; i++)
        {
            switch (i % 3)
            {
                case 0: p1Watts += lamps[i].CongSuatThucTe; break;
                case 1: p2Watts += lamps[i].CongSuatThucTe; break;
                default: p3Watts += lamps[i].CongSuatThucTe; break;
            }
        }

        var totalKw = Math.Round((p1Watts + p2Watts + p3Watts) / 1000.0m, 3, MidpointRounding.AwayFromZero);
        if (elapsed > TimeSpan.Zero && totalKw > 0m)
        {
            _cabinet.DienNangTichLuyKwh = Math.Round(
                _cabinet.DienNangTichLuyKwh + totalKw * (decimal)elapsed.TotalHours,
                3,
                MidpointRounding.AwayFromZero);
        }

        var i1 = basePhase1 > 0m ? Round2(p1Watts / (basePhase1 * 0.95m)) : 0.00m;
        var i2 = basePhase2 > 0m ? Round2(p2Watts / (basePhase2 * 0.95m)) : 0.00m;
        var i3 = basePhase3 > 0m ? Round2(p3Watts / (basePhase3 * 0.95m)) : 0.00m;

        return new CabinetTelemetryData(
            _cabinet.NguonChinh,
            _cabinet.NguonPhu,
            basePhase1,
            basePhase2,
            basePhase3,
            i1,
            i2,
            i3,
            totalKw,
            _cabinet.DienNangTichLuyKwh,
            batteryVolts);
    }

    private decimal Jitter(decimal min, decimal max)
    {
        var t = (decimal)_random.NextDouble();
        return min + (max - min) * t;
    }

    private static decimal MoveToward(decimal current, decimal target, decimal maxStep)
    {
        if (Math.Abs(target - current) <= maxStep) return target;
        return current < target ? current + maxStep : current - maxStep;
    }

    private static decimal Round2(decimal value) =>
        Math.Round(Math.Max(0m, value), 2, MidpointRounding.AwayFromZero);
}

