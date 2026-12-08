using System.Text;
using SmartLight.DeviceSimulator.Models;
using SmartLight.DeviceSimulator.Services;
using SmartLight.Security;

Console.OutputEncoding = Encoding.UTF8;
Console.InputEncoding = Encoding.UTF8;

var options = SimulatorOptions.Parse(args);
if (options.ShowHelp)
{
    SimulatorOptions.PrintHelp();
    return 0;
}

var logLock = new object();
void Log(string message)
{
    lock (logLock)
    {
        Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] {message}");
    }
}

using var appCts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) =>
{
    e.Cancel = true;
    appCts.Cancel();
};

var isAllMode = options.DeviceId.Equals("ALL", StringComparison.OrdinalIgnoreCase);
var dbRepo = options.NoDb ? null : new SimulatorDbRepository(options.ConnectionString);
var runtime = new SimulatorRuntimeManager(options, Log, appCts.Token);

var dbAvailableAtStartup = false;
IReadOnlyList<SimulatedCabinet> initialCabinets = [];

if (dbRepo is not null)
{
    try
    {
        initialCabinets = await dbRepo.LoadActiveCabinetsAsync(appCts.Token);
        dbAvailableAtStartup = true;
        await RefreshBatteryThresholdAsync(dbRepo, appCts.Token);
    }
    catch (Exception ex)
    {
        Log($"[DB] Không đọc được SQL Server ({ex.Message}). Chuyển sang cấu hình mẫu SimulatorCatalog.");
    }
}

if (isAllMode)
{
    if (dbAvailableAtStartup)
    {
        foreach (var cab in initialCabinets)
        {
            runtime.AddCabinet(cab, logJoin: false);
        }
    }
    else
    {
        foreach (var dId in SimulatorCatalog.SupportedDeviceIds)
        {
            runtime.AddCabinet(SimulatorCatalog.CreateByDeviceId(dId), logJoin: false);
        }
    }

    Console.WriteLine("=================================================================");
    Console.WriteLine("  SMARTLIGHT - GIẢ LẬP ĐỒNG THỜI TOÀN BỘ TỦ CHIẾU SÁNG (ALL)");
    Console.WriteLine("=================================================================");
    Console.WriteLine($"  MQTT Broker  : {options.Host}:{options.Port}");
    Console.WriteLine($"  Bảo mật      : {(options.PlainMode ? "Plaintext (--plain)" : "AES-256-GCM (Mã hóa payload JSON)")}");
    Console.WriteLine($"  Đồng bộ DB   : {(options.NoDb ? "Tắt (--no-db)" : "Bật (tự nhận tủ mới / xóa mềm mỗi 5s)")}");
    var snapshot = runtime.GetSummarySnapshot();
    Console.WriteLine($"  Số tủ chạy   : {snapshot.Count} tủ ({(snapshot.Count == 0 ? "chưa có" : string.Join(", ", snapshot))})");
    Console.WriteLine("  Tất cả tủ có maIMEI sẽ tự động kết nối MQTT và duy trì Online đồng thời!");
    Console.WriteLine("=================================================================");
    runtime.TryGetActive(out var firstEngine, out _, out var activeCount);
    PrintMenuGuide(firstEngine, activeCount > 1);
}
else
{
    SimulatedCabinet? singleCabinet = null;
    if (dbAvailableAtStartup)
    {
        singleCabinet = initialCabinets.FirstOrDefault(c =>
            string.Equals(c.MaIMEI, options.DeviceId, StringComparison.OrdinalIgnoreCase)
            || string.Equals(c.MaTu, options.DeviceId, StringComparison.OrdinalIgnoreCase));
    }

    if (singleCabinet is null && !SimulatorCatalog.TryCreateByDeviceId(options.DeviceId, out singleCabinet))
    {
        Console.Error.WriteLine($"Lỗi: Không tìm thấy tủ '{options.DeviceId}' trong DB hoặc SimulatorCatalog.");
        return 1;
    }

    var firstEntry = runtime.AddCabinet(singleCabinet!, logJoin: false);
    PrintBanner(firstEntry.Engine, options);
    PrintMenuGuide(firstEntry.Engine, false);
}

if (!options.Headless && !Console.IsInputRedirected)
{
    _ = Task.Run(async () => await RunConsoleMenuAsync(runtime, appCts), appCts.Token);
}

if (dbRepo is not null)
{
    var consecutiveDbFailure = !dbAvailableAtStartup;
    while (!appCts.IsCancellationRequested)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(5), appCts.Token);
        }
        catch (OperationCanceledException)
        {
            break;
        }

        try
        {
            var latestCabinets = await dbRepo.LoadActiveCabinetsAsync(appCts.Token);
            await RefreshBatteryThresholdAsync(dbRepo, appCts.Token);
            if (consecutiveDbFailure)
            {
                consecutiveDbFailure = false;
                Log("[DB] Đã kết nối lại SQL Server, tiếp tục đồng bộ cấu hình tủ/tuyến/đèn.");
            }

            if (isAllMode)
            {
                runtime.ReconcileFromDb(latestCabinets);
            }
            else
            {
                var target = latestCabinets.FirstOrDefault(c =>
                    string.Equals(c.MaIMEI, options.DeviceId, StringComparison.OrdinalIgnoreCase)
                    || string.Equals(c.MaTu, options.DeviceId, StringComparison.OrdinalIgnoreCase));
                if (target is not null)
                {
                    runtime.SyncSingleCabinetTopology(target);
                }
            }
        }
        catch (OperationCanceledException) when (appCts.IsCancellationRequested)
        {
            break;
        }
        catch (Exception ex)
        {
            if (!consecutiveDbFailure)
            {
                consecutiveDbFailure = true;
                Log($"[DB] Mất kết nối đồng bộ SQL Server ({ex.Message}). Tiếp tục giữ các tủ hiện tại...");
            }
        }
    }
}
else
{
    try
    {
        await Task.Delay(Timeout.Infinite, appCts.Token);
    }
    catch (OperationCanceledException)
    {
        // Thoát êm khi nhấn Ctrl+C hoặc Q
    }
}

await runtime.WaitAllAsync();
Log("Simulator đã dừng.");
return 0;

static async Task RefreshBatteryThresholdAsync(SimulatorDbRepository repo, CancellationToken ct)
{
    var threshold = await repo.LoadLowBatteryThresholdAsync(ct);
    if (threshold.HasValue && threshold.Value != CabinetSimulationEngine.LowBatteryThresholdVolts)
    {
        var before = CabinetSimulationEngine.LowBatteryThresholdVolts;
        CabinetSimulationEngine.LowBatteryThresholdVolts = threshold.Value;
        if (CabinetSimulationEngine.LowBatteryThresholdVolts != before)
        {
            Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [DB] Ngưỡng ắc quy sắp cạn (AC_QUY_SAP_CAN) = {CabinetSimulationEngine.LowBatteryThresholdVolts:0.00}V.");
        }
    }
}

static void PrintBanner(CabinetSimulationEngine engine, SimulatorOptions opt)
{
    Console.WriteLine("=================================================================");
    Console.WriteLine("  SMARTLIGHT - TỦ CHIẾU SÁNG GIẢ LẬP (MQTT + AES-256-GCM)");
    Console.WriteLine("=================================================================");
    Console.WriteLine($"  Thiết bị     : {engine.MaIMEI} ({engine.MaTu} - {engine.TenTu})");
    Console.WriteLine($"  MQTT Broker  : {opt.Host}:{opt.Port}");
    Console.WriteLine($"  Bảo mật      : {(opt.PlainMode ? "Plaintext (--plain)" : "AES-256-GCM (Mã hóa payload JSON)")}");
    Console.WriteLine($"  Heartbeat    : mỗi {opt.HeartbeatSeconds}s | Telemetry: mỗi {opt.TelemetrySeconds}s");
    Console.WriteLine("=================================================================");
}

static void PrintMenuGuide(CabinetSimulationEngine? activeEngine, bool hasMultipleCabinets)
{
    Console.WriteLine("-----------------------------------------------------------------");
    Console.WriteLine(activeEngine is null
        ? "  Tủ đang chọn : (Chưa có tủ hoạt động - đang chờ từ DB)"
        : $"  Tủ đang chọn : {activeEngine.MaIMEI} ({activeEngine.MaTu} - {activeEngine.TenTu})");
    if (hasMultipleCabinets)
    {
        Console.WriteLine("  [T] Đổi tủ đang điều khiển (xoay vòng qua tất cả tủ đang chạy)");
    }
    Console.WriteLine("  --- CHỌN NHANH 6 TRẠNG THÁI TỦ (1 PHÍM BẤM) ---");
    Console.WriteLine("  [A] (1,1,0) Online  - Điện lưới bình thường (cho phép bật/DIM tuyến & đèn)");
    Console.WriteLine("  [B] (1,0,1) Online  - Mất điện lưới, đang chạy ắc quy (áp tụt dần -> tự sang C -> cạn 10.5V thì Offline)");
    Console.WriteLine("  [C] (1,0,2) Online  - Đang chạy ắc quy, ắc quy sắp cạn");
    Console.WriteLine("  [D] (0,1,0) Offline - Mất kết nối khi còn điện lưới");
    Console.WriteLine("  [E] (0,0,1) Offline - Mất kết nối khi đang chạy ắc quy");
    Console.WriteLine("  [F] (0,0,2) Offline - Mất kết nối sau cảnh báo ắc quy sắp cạn");
    Console.WriteLine("  --- CHẾ ĐỘ KIỂM THỬ & LỆNH ---");
    Console.WriteLine("  [1] Normal (ACK OK)   [2] ForceError (ACK lỗi)   [3] SilentTimeout");
    Console.WriteLine("  [4] Bật/Tắt TCP thủ công   [5] Xem trạng thái tủ   [6] Bật/Tắt sự cố đèn");
    Console.WriteLine("  [7] Gửi Telemetry ngay     [H] Hiện lại menu       [Q] Thoát");
    Console.WriteLine("-----------------------------------------------------------------");
}

static async Task RunConsoleMenuAsync(
    SimulatorRuntimeManager runtime,
    CancellationTokenSource appCts)
{
    while (!appCts.IsCancellationRequested)
    {
        if (!Console.KeyAvailable)
        {
            await Task.Delay(120, appCts.Token);
            continue;
        }

        var key = Console.ReadKey(intercept: true).Key;
        if (key == ConsoleKey.Q)
        {
            await appCts.CancelAsync();
            break;
        }

        if (!runtime.TryGetActive(out var engine, out var worker, out var count)
            || engine is null
            || worker is null)
        {
            if (key == ConsoleKey.H)
            {
                PrintMenuGuide(null, false);
            }
            continue;
        }

        switch (key)
        {
            case ConsoleKey.T:
                if (runtime.TryCycleActive(out var nextEngine) && nextEngine is not null)
                {
                    Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [TARGET] Đã chuyển sang điều khiển: {nextEngine.MaIMEI} ({nextEngine.MaTu} - {nextEngine.TenTu}).");
                }
                break;

            case ConsoleKey.H:
                PrintMenuGuide(engine, count > 1);
                break;

            case ConsoleKey.A:
                await worker.ApplyCabinetStatePresetAsync(true, true, 0, appCts.Token);
                break;

            case ConsoleKey.B:
                await worker.ApplyCabinetStatePresetAsync(true, false, 1, appCts.Token);
                break;

            case ConsoleKey.C:
                await worker.ApplyCabinetStatePresetAsync(true, false, 2, appCts.Token);
                break;

            case ConsoleKey.D:
                await worker.ApplyCabinetStatePresetAsync(false, true, 0, appCts.Token);
                break;

            case ConsoleKey.E:
                await worker.ApplyCabinetStatePresetAsync(false, false, 1, appCts.Token);
                break;

            case ConsoleKey.F:
                await worker.ApplyCabinetStatePresetAsync(false, false, 2, appCts.Token);
                break;

            case ConsoleKey.D1:
            case ConsoleKey.NumPad1:
                engine.ResponseMode = CommandResponseMode.Normal;
                Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [MODE] [{engine.MaTu}] Bình thường (ACK thành công).");
                break;

            case ConsoleKey.D2:
            case ConsoleKey.NumPad2:
                engine.ResponseMode = CommandResponseMode.ForceError;
                Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [MODE] [{engine.MaTu}] Báo lỗi (ACK thất bại).");
                break;

            case ConsoleKey.D3:
            case ConsoleKey.NumPad3:
                engine.ResponseMode = CommandResponseMode.SilentTimeout;
                Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [MODE] [{engine.MaTu}] Im lặng (Không trả ACK để test Timeout).");
                break;

            case ConsoleKey.D4:
            case ConsoleKey.NumPad4:
                worker.ToggleOfflineMode();
                break;

            case ConsoleKey.D5:
            case ConsoleKey.NumPad5:
                Console.WriteLine();
                Console.WriteLine(engine.BuildStateSummary());
                break;

            case ConsoleKey.D6:
            case ConsoleKey.NumPad6:
                engine.FaultInjectionEnabled = !engine.FaultInjectionEnabled;
                Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] [FAULT] [{engine.MaTu}] Giả lập sự cố đo lường: {(engine.FaultInjectionEnabled ? "ĐANG BẬT" : "ĐÃ TẮT")}.");
                await worker.SendTelemetryNowAsync(appCts.Token);
                break;

            case ConsoleKey.D7:
            case ConsoleKey.NumPad7:
                await worker.SendTelemetryNowAsync(appCts.Token);
                break;
        }
    }
}

internal sealed class ManagedCabinetEntry
{
    public required string MaTu { get; init; }
    public required string MaIMEI { get; init; }
    public required CabinetSimulationEngine Engine { get; init; }
    public required HesTcpClientWorker Worker { get; init; }
    public required CancellationTokenSource Cts { get; init; }
    public required Task RunTask { get; init; }
}

internal sealed class SimulatorRuntimeManager
{
    private readonly SimulatorOptions _options;
    private readonly Action<string> _log;
    private readonly CancellationToken _appToken;
    private readonly HesPayloadCrypto _crypto;
    private readonly object _sync = new();
    private readonly List<ManagedCabinetEntry> _entries = [];
    private int _activeIndex;

    public SimulatorRuntimeManager(SimulatorOptions options, Action<string> log, CancellationToken appToken)
    {
        _options = options;
        _log = log;
        _appToken = appToken;
        _crypto = new HesPayloadCrypto(new HesSecurityOptions
        {
            EncryptionEnabled = !options.PlainMode,
            RequireEncryptedInbound = !options.PlainMode,
            MasterKeyBase64 = string.IsNullOrWhiteSpace(options.PskBase64)
                ? HesSecurityOptions.DefaultMasterKeyBase64
                : options.PskBase64
        });
    }

    public ManagedCabinetEntry AddCabinet(SimulatedCabinet cabinet, bool logJoin)
    {
        var engine = new CabinetSimulationEngine(cabinet);
        var worker = new HesTcpClientWorker(
            engine,
            _options.Host,
            _options.Port,
            TimeSpan.FromSeconds(_options.HeartbeatSeconds),
            TimeSpan.FromSeconds(_options.TelemetrySeconds),
            _log,
            _crypto);

        var entryCts = CancellationTokenSource.CreateLinkedTokenSource(_appToken);
        var runTask = Task.Run(async () =>
        {
            try
            {
                await worker.RunAsync(entryCts.Token);
            }
            catch (OperationCanceledException) when (entryCts.IsCancellationRequested)
            {
                // Dừng tủ theo yêu cầu hoặc xóa mềm
            }
            catch (Exception ex)
            {
                _log($"[SIM] [{cabinet.MaIMEI} ({cabinet.MaTu})] Dừng bất thường: {ex.Message}");
            }
        });

        var entry = new ManagedCabinetEntry
        {
            MaTu = cabinet.MaTu,
            MaIMEI = cabinet.MaIMEI,
            Engine = engine,
            Worker = worker,
            Cts = entryCts,
            RunTask = runTask
        };

        lock (_sync)
        {
            _entries.Add(entry);
            if (_activeIndex >= _entries.Count)
            {
                _activeIndex = 0;
            }
        }

        if (logJoin)
        {
            _log($"[SYNC] Phát hiện tủ mới từ DB: {cabinet.MaTu} - {cabinet.TenTu} (IMEI: {cabinet.MaIMEI}, {cabinet.Routes.Count} tuyến, {cabinet.AllLamps.Count()} đèn) -> đang kết nối HES...");
        }

        return entry;
    }

    public void ReconcileFromDb(IReadOnlyList<SimulatedCabinet> dbCabinets)
    {
        var toCancel = new List<ManagedCabinetEntry>();
        var toAdd = new List<SimulatedCabinet>();

        lock (_sync)
        {
            for (var i = _entries.Count - 1; i >= 0; i--)
            {
                var current = _entries[i];
                var match = dbCabinets.FirstOrDefault(c =>
                    string.Equals(c.MaTu, current.MaTu, StringComparison.OrdinalIgnoreCase)
                    && string.Equals(c.MaIMEI, current.MaIMEI, StringComparison.OrdinalIgnoreCase));

                if (match is null)
                {
                    _entries.RemoveAt(i);
                    toCancel.Add(current);
                }
                else if (current.Engine.SyncTopologyFromDb(match))
                {
                    _log($"[SYNC] Cập nhật cây tuyến/đèn cho tủ {match.MaTu} ({match.Routes.Count} tuyến, {match.AllLamps.Count()} đèn).");
                }
            }

            foreach (var dbCab in dbCabinets)
            {
                var exists = _entries.Any(e =>
                    string.Equals(e.MaTu, dbCab.MaTu, StringComparison.OrdinalIgnoreCase)
                    && string.Equals(e.MaIMEI, dbCab.MaIMEI, StringComparison.OrdinalIgnoreCase));
                if (!exists)
                {
                    toAdd.Add(dbCab);
                }
            }

            if (_entries.Count == 0)
            {
                _activeIndex = 0;
            }
            else if (_activeIndex >= _entries.Count)
            {
                _activeIndex = _entries.Count - 1;
            }
        }

        foreach (var removed in toCancel)
        {
            _log($"[SYNC] Tủ {removed.MaTu} ({removed.MaIMEI}) đã xóa mềm hoặc thay đổi IMEI -> ngắt kết nối simulator.");
            try
            {
                removed.Cts.Cancel();
            }
            catch
            {
                // ignore
            }
            _ = removed.RunTask.ContinueWith(_ => removed.Cts.Dispose(), TaskScheduler.Default);
        }

        foreach (var added in toAdd)
        {
            AddCabinet(added, logJoin: true);
        }
    }

    public void SyncSingleCabinetTopology(SimulatedCabinet dbCabinet)
    {
        ManagedCabinetEntry? entry;
        lock (_sync)
        {
            entry = _entries.FirstOrDefault(e =>
                string.Equals(e.MaTu, dbCabinet.MaTu, StringComparison.OrdinalIgnoreCase));
        }

        if (entry is not null && entry.Engine.SyncTopologyFromDb(dbCabinet))
        {
            _log($"[SYNC] Cập nhật cây tuyến/đèn cho tủ {dbCabinet.MaTu} ({dbCabinet.Routes.Count} tuyến, {dbCabinet.AllLamps.Count()} đèn).");
        }
    }

    public bool TryGetActive(
        out CabinetSimulationEngine? engine,
        out HesTcpClientWorker? worker,
        out int totalCount)
    {
        lock (_sync)
        {
            totalCount = _entries.Count;
            if (_entries.Count == 0)
            {
                engine = null;
                worker = null;
                return false;
            }

            if (_activeIndex < 0 || _activeIndex >= _entries.Count)
            {
                _activeIndex = 0;
            }

            var current = _entries[_activeIndex];
            engine = current.Engine;
            worker = current.Worker;
            return true;
        }
    }

    public bool TryCycleActive(out CabinetSimulationEngine? nextEngine)
    {
        lock (_sync)
        {
            if (_entries.Count <= 1)
            {
                nextEngine = _entries.Count == 1 ? _entries[0].Engine : null;
                return false;
            }

            _activeIndex = (_activeIndex + 1) % _entries.Count;
            nextEngine = _entries[_activeIndex].Engine;
            return true;
        }
    }

    public List<string> GetSummarySnapshot()
    {
        lock (_sync)
        {
            return _entries.Select(e => e.MaTu).ToList();
        }
    }

    public async Task WaitAllAsync()
    {
        List<ManagedCabinetEntry> snapshot;
        lock (_sync)
        {
            snapshot = [.. _entries];
        }

        foreach (var entry in snapshot)
        {
            try
            {
                await entry.RunTask;
            }
            catch
            {
                // Đã log bên trong task
            }
            finally
            {
                entry.Cts.Dispose();
            }
        }
    }
}

internal sealed record SimulatorOptions(
    string DeviceId,
    string Host,
    int Port,
    int HeartbeatSeconds,
    int TelemetrySeconds,
    string ConnectionString,
    string? PskBase64,
    bool PlainMode,
    bool NoDb,
    bool Headless,
    bool ShowHelp)
{
    public static SimulatorOptions Parse(string[] args)
    {
        var deviceId = "ALL"; // Mặc định chạy đồng thời toàn bộ tủ từ DB (hoặc 4 tủ mẫu)
        var host = "127.0.0.1";
        var port = 1883;
        var hbSec = 10;
        var teleSec = 5;
        var connStr = SimulatorDbRepository.DefaultConnectionString;
        string? pskBase64 = null;
        var plainMode = false;
        var noDb = false;
        var headless = false;
        var help = false;

        for (var i = 0; i < args.Length; i++)
        {
            var arg = args[i];
            switch (arg.ToLowerInvariant())
            {
                case "--help":
                case "-h":
                    help = true;
                    break;
                case "--all":
                case "-a":
                    deviceId = "ALL";
                    break;
                case "--plain":
                    plainMode = true;
                    break;
                case "--psk":
                    if (i + 1 < args.Length) pskBase64 = args[++i];
                    break;
                case "--no-db":
                    noDb = true;
                    break;
                case "--headless":
                    headless = true;
                    break;
                case "--device":
                case "-d":
                    if (i + 1 < args.Length) deviceId = args[++i];
                    break;
                case "--host":
                    if (i + 1 < args.Length) host = args[++i];
                    break;
                case "--port":
                case "-p":
                    if (i + 1 < args.Length && int.TryParse(args[++i], out var parsedPort) && parsedPort > 0)
                        port = parsedPort;
                    break;
                case "--heartbeat-sec":
                    if (i + 1 < args.Length && int.TryParse(args[++i], out var parsedHb) && parsedHb > 0)
                        hbSec = parsedHb;
                    break;
                case "--telemetry-sec":
                    if (i + 1 < args.Length && int.TryParse(args[++i], out var parsedTele) && parsedTele > 0)
                        teleSec = parsedTele;
                    break;
                case "--connection":
                case "-c":
                    if (i + 1 < args.Length) connStr = args[++i];
                    break;
            }
        }

        return new SimulatorOptions(deviceId, host, port, hbSec, teleSec, connStr, pskBase64, plainMode, noDb, headless, help);
    }

    public static void PrintHelp()
    {
        Console.WriteLine("Cách dùng: dotnet run --project SmartLight.DeviceSimulator -- [tùy chọn]");
        Console.WriteLine("  -a, --all                  Chạy đồng thời TẤT CẢ tủ có maIMEI từ DB (hoặc 4 tủ mẫu)");
        Console.WriteLine("  -d, --device <maIMEI>      Mã IMEI tủ (vd SIM-TU-001, SIM-TU-005 hoặc ALL, mặc định: ALL)");
        Console.WriteLine("      --host <ip>            IP của HES MQTT Broker (mặc định: 127.0.0.1)");
        Console.WriteLine("  -p, --port <port>          Cổng MQTT của HES Broker (mặc định: 1883)");
        Console.WriteLine("      --psk <base64>         Master Key Base64 dùng dẫn xuất khóa AES-256-GCM");
        Console.WriteLine("      --plain                Tắt mã hóa AES-256-GCM (chỉ dùng để test từ chối plaintext)");
        Console.WriteLine("      --heartbeat-sec <s>    Chu kỳ gửi HEARTBEAT tính bằng giây (mặc định: 10)");
        Console.WriteLine("      --telemetry-sec <s>    Chu kỳ gửi TELEMETRY tính bằng giây (mặc định: 5)");
        Console.WriteLine("  -c, --connection <str>     Chuỗi kết nối SQL Server (mặc định: localhost/dbSmartLight)");
        Console.WriteLine("      --no-db                Không đọc SQL Server, chỉ chạy 4 tủ mẫu cứng SimulatorCatalog");
        Console.WriteLine("      --headless             Chạy không menu phím (phù hợp chạy nền/CI)");
    }
}
