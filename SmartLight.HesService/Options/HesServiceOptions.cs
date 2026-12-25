using SmartLight.Security;

namespace SmartLight.HesService.Options;

/// <summary>
/// Runtime configuration for the HES MQTT/TCP Broker, AES-256-GCM Payload Security, Command Dispatcher, and Ring Buffer.
/// Thread-safe getters/setters allow live adjustments from the HES SCADA configuration endpoint.
/// </summary>
public sealed class HesServiceOptions
{
    private readonly object _sync = new();

    private int _tcpPort = 1883;
    private int _httpPort = 5088;
    private int _commandPollIntervalMs = 500;
    private int _commandTimeoutSeconds = 15;
    private int _heartbeatTimeoutSeconds = 45;
    private int _ringBufferCapacity = 4096;
    private string _timeZoneId = "SE Asia Standard Time";

    public string ConnectionString { get; set; } = string.Empty;
    public HesSecurityOptions Security { get; set; } = new();

    public string TimeZoneId
    {
        get { lock (_sync) return _timeZoneId; }
        set { lock (_sync) _timeZoneId = string.IsNullOrWhiteSpace(value) ? "SE Asia Standard Time" : value.Trim(); }
    }

    public DateTime LocalNow() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, ResolveTimeZone(TimeZoneId));

    public DateTime ToLocalTime(DateTime value)
    {
        if (value == default) return LocalNow();
        var tz = ResolveTimeZone(TimeZoneId);
        return value.Kind switch
        {
            DateTimeKind.Utc => TimeZoneInfo.ConvertTimeFromUtc(value, tz),
            DateTimeKind.Local => TimeZoneInfo.ConvertTime(value, tz),
            _ => value
        };
    }

    public static TimeZoneInfo ResolveTimeZone(string? preferredId)
    {
        foreach (var candidate in new[] { preferredId, "SE Asia Standard Time", "Asia/Ho_Chi_Minh" })
        {
            if (string.IsNullOrWhiteSpace(candidate)) continue;
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(candidate.Trim());
            }
            catch
            {
                // Try next identifier across Windows/Linux hosts
            }
        }
        return TimeZoneInfo.CreateCustomTimeZone("ICT", TimeSpan.FromHours(7), "Vietnam (UTC+7)", "Vietnam Standard Time");
    }

    public int TcpPort
    {
        get { lock (_sync) return _tcpPort; }
        set { lock (_sync) _tcpPort = Math.Clamp(value, 1024, 65535); }
    }

    public int HttpPort
    {
        get { lock (_sync) return _httpPort; }
        set { lock (_sync) _httpPort = Math.Clamp(value, 1024, 65535); }
    }

    public int CommandPollIntervalMs
    {
        get { lock (_sync) return _commandPollIntervalMs; }
        set { lock (_sync) _commandPollIntervalMs = Math.Clamp(value, 100, 10000); }
    }

    public int CommandTimeoutSeconds
    {
        get { lock (_sync) return _commandTimeoutSeconds; }
        set { lock (_sync) _commandTimeoutSeconds = Math.Clamp(value, 3, 300); }
    }

    public int HeartbeatTimeoutSeconds
    {
        get { lock (_sync) return _heartbeatTimeoutSeconds; }
        set { lock (_sync) _heartbeatTimeoutSeconds = Math.Clamp(value, 10, 600); }
    }

    public int RingBufferCapacity
    {
        get { lock (_sync) return _ringBufferCapacity; }
        set { lock (_sync) _ringBufferCapacity = Math.Clamp(value, 128, 16384); }
    }

    public static HesServiceOptions FromConfiguration(IConfiguration config)
    {
        var section = config.GetSection("Hes");
        var opts = new HesServiceOptions
        {
            ConnectionString = config.GetConnectionString("DefaultConnection") ?? string.Empty
        };

        if (int.TryParse(section["MqttPort"], out var mqttPort)) opts.TcpPort = mqttPort;
        else if (int.TryParse(section["TcpPort"], out var tcpPort)) opts.TcpPort = tcpPort;

        if (int.TryParse(section["HttpPort"], out var httpPort)) opts.HttpPort = httpPort;
        if (int.TryParse(section["CommandPollIntervalMs"], out var pollMs)) opts.CommandPollIntervalMs = pollMs;
        if (int.TryParse(section["CommandTimeoutSeconds"], out var cmdTimeout)) opts.CommandTimeoutSeconds = cmdTimeout;
        if (int.TryParse(section["HeartbeatTimeoutSeconds"], out var hbTimeout)) opts.HeartbeatTimeoutSeconds = hbTimeout;
        if (int.TryParse(section["RingBufferCapacity"], out var cap)) opts.RingBufferCapacity = cap;
        if (!string.IsNullOrWhiteSpace(section["TimeZoneId"])) opts.TimeZoneId = section["TimeZoneId"]!;

        var secSection = section.GetSection("Security");
        if (secSection.Exists())
        {
            if (bool.TryParse(secSection["EncryptionEnabled"], out var encEnabled))
            {
                opts.Security.EncryptionEnabled = encEnabled;
            }
            if (bool.TryParse(secSection["RequireEncryptedInbound"], out var reqEnc))
            {
                opts.Security.RequireEncryptedInbound = reqEnc;
            }
            var masterKey = secSection["MasterKeyBase64"];
            if (!string.IsNullOrWhiteSpace(masterKey))
            {
                opts.Security.MasterKeyBase64 = masterKey.Trim();
            }
            var perDevice = secSection.GetSection("PerDeviceKeys");
            foreach (var child in perDevice.GetChildren())
            {
                if (!string.IsNullOrWhiteSpace(child.Key) && !string.IsNullOrWhiteSpace(child.Value))
                {
                    opts.Security.PerDeviceKeys[child.Key.Trim()] = child.Value.Trim();
                }
            }
        }

        return opts;
    }

    public HesRuntimeConfigDto ToDto()
    {
        lock (_sync)
        {
            return new HesRuntimeConfigDto(
                _tcpPort,
                _httpPort,
                _commandPollIntervalMs,
                _commandTimeoutSeconds,
                _heartbeatTimeoutSeconds,
                _ringBufferCapacity,
                "MQTT v3.1.1",
                Security.EncryptionEnabled ? "AES-256-GCM" : "PLAIN");
        }
    }
}

public sealed record HesRuntimeConfigDto(
    int TcpPort,
    int HttpPort,
    int CommandPollIntervalMs,
    int CommandTimeoutSeconds,
    int HeartbeatTimeoutSeconds,
    int RingBufferCapacity,
    string Protocol,
    string Encryption);
