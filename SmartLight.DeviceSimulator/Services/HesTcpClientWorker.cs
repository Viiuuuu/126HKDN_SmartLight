using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using SmartLight.Battery;
using SmartLight.DeviceSimulator.Protocol;
using SmartLight.Mqtt;
using SmartLight.Security;

namespace SmartLight.DeviceSimulator.Services;

/// <summary>
/// MQTT v3.1.1 Client (kèm mã hóa AES-256-GCM payload JSON) kết nối tới HES MQTT Broker,
/// duy trì PINGREQ + heartbeat, publish telemetry định kỳ và thực thi gói CMD.
/// </summary>
public sealed class HesTcpClientWorker
{
    private readonly CabinetSimulationEngine _engine;
    private readonly string _host;
    private readonly int _port;
    private readonly TimeSpan _heartbeatInterval;
    private readonly TimeSpan _telemetryInterval;
    private readonly TimeSpan _reconnectDelay;
    private readonly Action<string> _log;
    private readonly HesPayloadCrypto _crypto;

    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private volatile bool _manualOffline;
    private volatile bool _isConnected;
    private CancellationTokenSource? _sessionCts;
    private TcpClient? _activeClient;
    private NetworkStream? _activeStream;
    private long _txSeq;
    private long _lastRxSeq;
    private int _nextPacketId;

    public bool IsConnected => _isConnected;
    public bool IsManualOffline => _manualOffline;
    private string DeviceTag => $"{_engine.MaIMEI} ({_engine.MaTu})";

    public HesTcpClientWorker(
        CabinetSimulationEngine engine,
        string host,
        int port,
        TimeSpan heartbeatInterval,
        TimeSpan telemetryInterval,
        Action<string> log,
        HesPayloadCrypto? crypto = null,
        TimeSpan? reconnectDelay = null)
    {
        _engine = engine;
        _host = host;
        _port = port;
        _heartbeatInterval = heartbeatInterval;
        _telemetryInterval = telemetryInterval;
        _log = log;
        _crypto = crypto ?? new HesPayloadCrypto(new HesSecurityOptions());
        _reconnectDelay = reconnectDelay ?? TimeSpan.FromSeconds(4);
    }

    public async Task RunAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            if (_manualOffline)
            {
                await DelayQuietlyAsync(TimeSpan.FromMilliseconds(500), stoppingToken);
                continue;
            }

            try
            {
                await RunSingleSessionAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _log($"[MQTT] [{DeviceTag}] Kết nối gián đoạn: {ex.Message}");
            }
            finally
            {
                CleanupActiveSession();
            }

            if (!stoppingToken.IsCancellationRequested && !_manualOffline)
            {
                _log($"[MQTT] [{DeviceTag}] Thử kết nối lại tới {_host}:{_port} sau {_reconnectDelay.TotalSeconds:0.#}s...");
                await DelayQuietlyAsync(_reconnectDelay, stoppingToken);
            }
        }
    }

    public void ToggleOfflineMode()
    {
        _manualOffline = !_manualOffline;
        if (_manualOffline)
        {
            _log($"[MQTT] [{DeviceTag}] Đã chuyển sang chế độ OFFLINE chủ động (ngắt kết nối MQTT).");
            CancelActiveSession();
        }
        else
        {
            _log($"[MQTT] [{DeviceTag}] Đã bật lại ONLINE, đang kết nối tới HES MQTT Broker...");
        }
    }

    /// <summary>
    /// Chuyển trực tiếp tủ sang 1 trong 6 trạng thái (Online/Offline, NguonChinh, NguonPhu) chỉ với 1 thao tác.
    /// </summary>
    public async Task ApplyCabinetStatePresetAsync(
        bool targetOnline,
        bool nguonChinh,
        byte nguonPhu,
        CancellationToken cancellationToken = default)
    {
        _engine.SetPowerSource(nguonChinh, nguonPhu);
        var stateTuple = $"({(targetOnline ? 1 : 0)},{(nguonChinh ? 1 : 0)},{(nguonChinh ? 0 : (nguonPhu == 2 ? 2 : 1))})";

        if (targetOnline)
        {
            if (_manualOffline || !_isConnected)
            {
                _manualOffline = false;
                _log($"[PRESET -> {stateTuple}] [{DeviceTag}] Đang kết nối lại MQTT và gửi trạng thái mới...");
                var waited = 0;
                while (!_isConnected && waited < 5000 && !cancellationToken.IsCancellationRequested)
                {
                    await DelayQuietlyAsync(TimeSpan.FromMilliseconds(100), cancellationToken);
                    waited += 100;
                }
            }
            else
            {
                await SendTelemetryNowAsync(cancellationToken);
            }

            _log($"[PRESET -> {stateTuple}] [{DeviceTag}] Đã chuyển hoàn tất.");
            return;
        }

        if (_manualOffline || !_isConnected)
        {
            _manualOffline = false;
            var waited = 0;
            while (!_isConnected && waited < 5000 && !cancellationToken.IsCancellationRequested)
            {
                await DelayQuietlyAsync(TimeSpan.FromMilliseconds(100), cancellationToken);
                waited += 100;
            }
        }
        else
        {
            await SendTelemetryNowAsync(cancellationToken);
        }

        if (_isConnected)
        {
            await DelayQuietlyAsync(TimeSpan.FromMilliseconds(250), cancellationToken);
        }

        _manualOffline = true;
        CancelActiveSession();
        _log($"[PRESET -> {stateTuple}] [{DeviceTag}] Đã chốt nguồn lên HES và ngắt MQTT sang Offline.");
    }

    public async Task<bool> SendTelemetryNowAsync(CancellationToken cancellationToken = default)
    {
        if (!_isConnected || _activeStream is null)
        {
            _log($"[TELEMETRY] [{DeviceTag}] Chưa kết nối tới HES MQTT Broker, không thể gửi bản tin.");
            return false;
        }

        var packet = _engine.SampleTelemetry();
        var topic = MqttTopics.ForDevice(_engine.MaIMEI, "telemetry");
        await PublishEncryptedJsonAsync(topic, packet, qos: 1, cancellationToken);
        var lampCodes = string.Join(", ", packet.Den.Select(d => d.MaDen));
        var ubat = packet.Tu.DienApAcQuy ?? 0m;
        var stateTuple = $"(1,{(packet.Tu.NguonChinh ? 1 : 0)},{packet.Tu.NguonPhu})";
        _log($"[MQTT TELEMETRY -> HES] {DeviceTag} {stateTuple} | P={packet.Tu.CongSuat:F3}kW | E={packet.Tu.DienNang:F3}kWh | Ubat={ubat:F2}V (~{BatteryLevel.ToPercent(ubat)}%) | Đèn={packet.Den.Count} ({lampCodes})");

        if (_engine.TryConsumeBatteryDepleted())
        {
            // Ắc quy xả cạn kiệt -> tủ sập nguồn, không thể gửi thêm gói nào (HES sẽ ghi nhận Offline (0,0,2)).
            _manualOffline = true;
            _log($"[BATTERY] [{DeviceTag}] Ắc quy cạn kiệt ({ubat:F2}V) -> tủ sập nguồn, ngắt MQTT (0,0,2). Chọn [A] để cấp lại điện lưới.");
            CancelActiveSession();
        }
        return true;
    }

    private async Task RunSingleSessionAsync(CancellationToken stoppingToken)
    {
        using var client = new TcpClient();
        using var sessionCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        _sessionCts = sessionCts;
        _activeClient = client;
        Interlocked.Exchange(ref _txSeq, 0);
        Interlocked.Exchange(ref _lastRxSeq, 0);

        _log($"[MQTT] [{DeviceTag}] Đang kết nối tới Broker {_host}:{_port}...");
        await client.ConnectAsync(_host, _port, sessionCts.Token);
        client.NoDelay = true;

        using var stream = client.GetStream();
        _activeStream = stream;

        var keepAliveSec = (ushort)Math.Clamp((int)_heartbeatInterval.TotalSeconds * 3, 15, 120);
        var lwtTopic = MqttTopics.ForDevice(_engine.MaIMEI, "lwt");
        var lwtPayload = Encoding.UTF8.GetBytes($"{{\"maIMEI\":\"{_engine.MaIMEI}\",\"maTu\":\"{_engine.MaTu}\",\"status\":\"OFFLINE\"}}");
        var connectPacket = MqttWireCodec.BuildConnect(
            clientId: $"sim-{_engine.MaIMEI}",
            keepAliveSeconds: keepAliveSec,
            cleanSession: true,
            willTopic: lwtTopic,
            willPayload: lwtPayload,
            willQoS: 1);
        await SendBytesAsync(connectPacket, sessionCts.Token);

        var connAck = await MqttWireCodec.ReadPacketAsync(stream, sessionCts.Token)
            ?? throw new EndOfStreamException("Broker đóng kết nối trước khi trả CONNACK.");
        if (connAck.PacketType != MqttPacketTypes.ConnAck || MqttWireCodec.ParseConnAckReturnCode(connAck.Body) != 0)
        {
            throw new IOException("MQTT Broker từ chối kết nối (CONNACK != 0).");
        }

        var cmdTopic = MqttTopics.ForDevice(_engine.MaIMEI, "cmd");
        var subPacket = MqttWireCodec.BuildSubscribe(NextPacketId(), (cmdTopic, 1));
        await SendBytesAsync(subPacket, sessionCts.Token);

        _isConnected = true;
        var encLabel = _crypto.EncryptionEnabled ? "AES-256-GCM" : "PLAIN";
        _log($"[MQTT] [{DeviceTag}] Đã kết nối & subscribe '{cmdTopic}' ({encLabel}).");

        var hello = _engine.CreateHelloMessage();
        await PublishEncryptedJsonAsync(MqttTopics.ForDevice(_engine.MaIMEI, "hello"), hello, qos: 1, sessionCts.Token);
        _log($"[MQTT HELLO -> HES] {hello.MaIMEI} ({hello.MaTu}) [{encLabel}]");

        await SendTelemetryNowAsync(sessionCts.Token);

        var readTask = ReadLoopAsync(stream, sessionCts.Token);
        var heartbeatTask = HeartbeatLoopAsync(sessionCts.Token);
        var telemetryTask = TelemetryLoopAsync(sessionCts.Token);

        var completedTask = await Task.WhenAny(readTask, heartbeatTask, telemetryTask);
        await sessionCts.CancelAsync();

        try
        {
            await Task.WhenAll(readTask, heartbeatTask, telemetryTask);
        }
        catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
        {
            // Ignore parallel task cancellation on session end
        }

        if (completedTask.IsFaulted && completedTask.Exception is not null)
        {
            throw completedTask.Exception.InnerException ?? completedTask.Exception;
        }
    }

    private async Task ReadLoopAsync(NetworkStream stream, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var packet = await MqttWireCodec.ReadPacketAsync(stream, ct);
            if (packet is null)
            {
                _log($"[MQTT] [{DeviceTag}] Broker đã đóng kết nối.");
                break;
            }

            switch (packet.PacketType)
            {
                case MqttPacketTypes.Publish:
                    var pub = MqttWireCodec.ParsePublish(packet.Flags, packet.Body);
                    if (pub.QoS == 1 && pub.PacketId != 0)
                    {
                        await SendBytesAsync(MqttWireCodec.BuildPubAck(pub.PacketId), ct);
                    }
                    await HandleIncomingPublishAsync(pub, ct);
                    break;

                case MqttPacketTypes.SubAck:
                case MqttPacketTypes.PubAck:
                case MqttPacketTypes.PingResp:
                    break;
            }
        }
    }

    private async Task HandleIncomingPublishAsync(MqttPublishData pub, CancellationToken ct)
    {
        var rawPayload = Encoding.UTF8.GetString(pub.Payload);
        var outcome = _crypto.TryDecryptPayload(pub.Topic, rawPayload, _engine.MaIMEI);
        if (!outcome.Success)
        {
            _log($"[AES-256-GCM ERR] [{DeviceTag}] Từ chối gói '{pub.Topic}': {outcome.ErrorMessage}");
            return;
        }

        if (outcome.WasEncrypted && outcome.Envelope is not null && !TryAcceptRxSeq(outcome.Envelope.Seq))
        {
            _log($"[REPLAY ERR] [{DeviceTag}] Từ chối gói trùng Seq #{outcome.Envelope.Seq}");
            return;
        }

        try
        {
            using var doc = JsonDocument.Parse(outcome.DecryptedJson);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp))
            {
                _log($"[MQTT <- HES] [{DeviceTag}] Gói tin thiếu trường 'type': {outcome.DecryptedJson}");
                return;
            }

            var msgType = (typeProp.GetString() ?? string.Empty).Trim().ToUpperInvariant();
            if (msgType != HesMessageTypes.Command)
            {
                _log($"[MQTT <- HES] [{DeviceTag}] Nhận gói '{msgType}': {outcome.DecryptedJson}");
                return;
            }

            var cmd = JsonSerializer.Deserialize<CommandMessage>(outcome.DecryptedJson, HesJson.Options);
            if (cmd is null) return;

            _log($"[MQTT CMD <- HES] {DeviceTag} | MaLenh=#{cmd.MaLenh} | {cmd.TargetType}:{cmd.TargetCode} | {cmd.HanhDong}" +
                 (cmd.MucSang.HasValue ? $" ({cmd.MucSang}%)" : string.Empty) +
                 $" [{outcome.CryptoStatus}]");

            if (_engine.SimulatedCommandDelay > TimeSpan.Zero)
            {
                await Task.Delay(_engine.SimulatedCommandDelay, ct);
            }

            var ack = _engine.ProcessCommand(cmd);
            if (ack is null)
            {
                _log($"[SILENT] {DeviceTag} | Chế độ SilentTimeout đang bật -> KHÔNG gửi ACK cho lệnh #{cmd.MaLenh}.");
                return;
            }

            await PublishEncryptedJsonAsync(MqttTopics.ForDevice(_engine.MaIMEI, "ack"), ack, qos: 1, ct);
            _log($"[MQTT ACK -> HES] {DeviceTag} | MaLenh=#{ack.MaLenh} | Success={ack.Success} | {ack.Message}");
        }
        catch (JsonException ex)
        {
            _log($"[PARSE ERR] [{DeviceTag}] JSON không hợp lệ: {ex.Message}");
        }
    }

    private async Task HeartbeatLoopAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(_heartbeatInterval);
        while (await timer.WaitForNextTickAsync(ct))
        {
            await SendBytesAsync(MqttWireCodec.BuildPingReq(), ct);
            var hb = _engine.CreateHeartbeatMessage();
            await PublishEncryptedJsonAsync(MqttTopics.ForDevice(_engine.MaIMEI, "heartbeat"), hb, qos: 0, ct);
            _log($"[MQTT HEARTBEAT -> HES] {DeviceTag}");
        }
    }

    private async Task TelemetryLoopAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(_telemetryInterval);
        while (await timer.WaitForNextTickAsync(ct))
        {
            await SendTelemetryNowAsync(ct);
        }
    }

    private async Task PublishEncryptedJsonAsync<T>(string topic, T payload, byte qos, CancellationToken ct)
    {
        var innerJson = JsonSerializer.Serialize(payload, HesJson.Options);
        string wirePayload;
        if (_crypto.EncryptionEnabled)
        {
            var seq = Interlocked.Increment(ref _txSeq);
            wirePayload = _crypto.EncryptToEnvelopeJson(topic, _engine.MaIMEI, seq, innerJson);
        }
        else
        {
            wirePayload = innerJson;
        }

        var packetId = qos > 0 ? NextPacketId() : (ushort)0;
        var bytes = MqttWireCodec.BuildPublish(topic, Encoding.UTF8.GetBytes(wirePayload), qos, packetId);
        await SendBytesAsync(bytes, ct);
    }

    private async Task SendBytesAsync(byte[] bytes, CancellationToken ct)
    {
        await _sendLock.WaitAsync(ct);
        try
        {
            if (_activeStream is null)
            {
                throw new IOException("MQTT stream không khả dụng.");
            }
            await _activeStream.WriteAsync(bytes, ct);
            await _activeStream.FlushAsync(ct);
        }
        finally
        {
            _sendLock.Release();
        }
    }

    private ushort NextPacketId()
    {
        var val = Interlocked.Increment(ref _nextPacketId) & 0xFFFF;
        return val == 0 ? (ushort)1 : (ushort)val;
    }

    private bool TryAcceptRxSeq(long seq)
    {
        if (seq <= 0) return true;
        while (true)
        {
            var current = Interlocked.Read(ref _lastRxSeq);
            if (seq <= current) return false;
            if (Interlocked.CompareExchange(ref _lastRxSeq, seq, current) == current) return true;
        }
    }

    private void CancelActiveSession()
    {
        try
        {
            _sessionCts?.Cancel();
            _activeClient?.Close();
        }
        catch
        {
            // Ignore socket close error
        }
    }

    private void CleanupActiveSession()
    {
        _isConnected = false;
        _activeStream = null;
        _activeClient = null;
        _sessionCts?.Dispose();
        _sessionCts = null;
    }

    private static async Task DelayQuietlyAsync(TimeSpan delay, CancellationToken ct)
    {
        try
        {
            await Task.Delay(delay, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Ignore shutdown delay cancellation
        }
    }
}
