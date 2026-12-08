using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using SmartLight.Battery;
using SmartLight.HesService.Data;
using SmartLight.HesService.Options;
using SmartLight.HesService.Protocol;
using SmartLight.Mqtt;
using SmartLight.Security;

namespace SmartLight.HesService.Services;

public sealed record HesSessionDto(
    long SessionId,
    string MaTu,
    string MaIMEI,
    string RemoteEndPoint,
    DateTime ConnectedAtUtc,
    DateTime LastSeenUtc,
    DateTime? LastTelemetryUtc,
    long RxFrames,
    long TxFrames);

public sealed class CabinetSession : IDisposable
{
    private readonly object _subLock = new();
    private readonly List<string> _subscriptions = [];
    private long _rxFrames;
    private long _txFrames;
    private long _txSeq;
    private long _lastRxSeq;
    private int _nextPacketId;
    private long _lastSeenTicks = DateTime.UtcNow.Ticks;
    private long _lastTelemetryTicks;

    public CabinetSession(long sessionId, TcpClient client, string remoteEndPoint)
    {
        SessionId = sessionId;
        Client = client;
        Stream = client.GetStream();
        RemoteEndPoint = remoteEndPoint;
        ConnectedAtUtc = DateTime.UtcNow;
    }

    public long SessionId { get; }
    public TcpClient Client { get; }
    public NetworkStream Stream { get; }
    public string RemoteEndPoint { get; }
    public DateTime ConnectedAtUtc { get; }
    public SemaphoreSlim WriteLock { get; } = new(1, 1);
    public string ClientId { get; set; } = string.Empty;
    public string MaTu { get; set; } = string.Empty;
    public string MaIMEI { get; set; } = string.Empty;
    public bool AuthenticatedHello { get; set; }
    public bool CleanDisconnect { get; set; }
    public string? WillTopic { get; set; }
    public byte[]? WillPayload { get; set; }

    public DateTime LastSeenUtc
    {
        get => new(Interlocked.Read(ref _lastSeenTicks), DateTimeKind.Utc);
        set => Interlocked.Exchange(ref _lastSeenTicks, value.Ticks);
    }

    public DateTime? LastTelemetryUtc
    {
        get
        {
            var ticks = Interlocked.Read(ref _lastTelemetryTicks);
            return ticks == 0 ? null : new DateTime(ticks, DateTimeKind.Utc);
        }
        set => Interlocked.Exchange(ref _lastTelemetryTicks, value?.Ticks ?? 0);
    }

    public long RxFrames => Interlocked.Read(ref _rxFrames);
    public long TxFrames => Interlocked.Read(ref _txFrames);

    public void IncrementRx() => Interlocked.Increment(ref _rxFrames);
    public void IncrementTx() => Interlocked.Increment(ref _txFrames);
    public long NextTxSeq() => Interlocked.Increment(ref _txSeq);

    public ushort NextPacketId()
    {
        var val = Interlocked.Increment(ref _nextPacketId) & 0xFFFF;
        return val == 0 ? (ushort)1 : (ushort)val;
    }

    public bool TryAcceptRxSeq(long seq)
    {
        if (seq <= 0) return true;
        while (true)
        {
            var current = Interlocked.Read(ref _lastRxSeq);
            if (seq <= current) return false;
            if (Interlocked.CompareExchange(ref _lastRxSeq, seq, current) == current) return true;
        }
    }

    public void AddSubscriptions(IEnumerable<string> filters)
    {
        lock (_subLock)
        {
            foreach (var f in filters)
            {
                if (!string.IsNullOrWhiteSpace(f) && !_subscriptions.Contains(f, StringComparer.Ordinal))
                {
                    _subscriptions.Add(f);
                }
            }
        }
    }

    public void RemoveSubscriptions(IEnumerable<string> filters)
    {
        lock (_subLock)
        {
            foreach (var f in filters)
            {
                _subscriptions.RemoveAll(x => string.Equals(x, f, StringComparison.Ordinal));
            }
        }
    }

    public bool IsSubscribedTo(string topic)
    {
        lock (_subLock)
        {
            foreach (var filter in _subscriptions)
            {
                if (MqttWireCodec.TopicMatches(filter, topic)) return true;
            }
            return false;
        }
    }

    public HesSessionDto ToDto() => new(
        SessionId,
        MaTu,
        MaIMEI,
        RemoteEndPoint,
        ConnectedAtUtc,
        LastSeenUtc,
        LastTelemetryUtc,
        RxFrames,
        TxFrames);

    public void Dispose()
    {
        try { Stream.Dispose(); } catch { }
        try { Client.Dispose(); } catch { }
        WriteLock.Dispose();
    }
}

/// <summary>
/// Embedded MQTT v3.1.1 Broker + AES-256-GCM Encrypted JSON Gateway for SmartLight HES.
/// </summary>
public sealed class TcpGatewayHostedService : BackgroundService
{
    private readonly HesServiceOptions _options;
    private readonly HesPayloadCrypto _crypto;
    private readonly IHesRepository _repository;
    private readonly RuntimeFrameBuffer _frameBuffer;
    private readonly PendingDispatchCoordinator _dispatchCoordinator;
    private readonly ILogger<TcpGatewayHostedService> _logger;

    private readonly ConcurrentDictionary<string, CabinetSession> _sessionsByMaTu = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<long, CabinetSession> _sessionsById = new();
    private readonly SemaphoreSlim _listenerLifecycleLock = new(1, 1);

    private long _sessionSeq;
    private TcpListener? _listener;
    private CancellationTokenSource? _acceptLoopCts;
    private volatile bool _isListening;
    private volatile int _listeningPort;

    public TcpGatewayHostedService(
        HesServiceOptions options,
        HesPayloadCrypto crypto,
        IHesRepository repository,
        RuntimeFrameBuffer frameBuffer,
        PendingDispatchCoordinator dispatchCoordinator,
        ILogger<TcpGatewayHostedService> logger)
    {
        _options = options;
        _crypto = crypto;
        _repository = repository;
        _frameBuffer = frameBuffer;
        _dispatchCoordinator = dispatchCoordinator;
        _logger = logger;
    }

    public DateTime StartedAtUtc { get; } = DateTime.UtcNow;
    public bool IsListening => _isListening;
    public int ListeningPort => _listeningPort;

    public IReadOnlyList<HesSessionDto> GetActiveSessions()
        => _sessionsByMaTu.Values.OrderBy(s => s.MaTu, StringComparer.OrdinalIgnoreCase).Select(s => s.ToDto()).ToList();

    public bool TryGetSession(string maTu, out CabinetSession? session)
    {
        if (string.IsNullOrWhiteSpace(maTu))
        {
            session = null;
            return false;
        }
        return _sessionsByMaTu.TryGetValue(maTu.Trim(), out session);
    }

    public async Task<CommandDispatchOutcome> SendCommandAsync(ClaimedCommand cmd, CancellationToken ct)
    {
        if (!TryGetSession(cmd.OwnerMaTu, out var session) || session is null || !session.Client.Connected)
        {
            return new CommandDispatchOutcome(false, DateTime.Now,
                $"Tủ {cmd.OwnerMaTu} ({cmd.OwnerMaIMEI}) chưa kết nối MQTT với HES.");
        }

        var message = new CommandMessage
        {
            Type = HesMessageTypes.Command,
            MaLenh = cmd.MaLenh,
            TargetType = cmd.TargetType,
            TargetCode = cmd.TargetCode,
            HanhDong = cmd.HanhDong,
            MucSang = cmd.MucSang,
            RouteCode = cmd.RouteCode,
            RatedPower = cmd.RatedPower,
            Timestamp = DateTime.UtcNow
        };

        var innerJson = HesJson.Serialize(message);
        var imei = !string.IsNullOrWhiteSpace(session.MaIMEI) ? session.MaIMEI : cmd.OwnerMaIMEI;
        var topic = MqttTopics.ForDevice(imei, "cmd");

        string wireJson;
        bool encrypted;
        string cryptoStatus;
        if (_crypto.EncryptionEnabled)
        {
            var seq = session.NextTxSeq();
            wireJson = _crypto.EncryptToEnvelopeJson(topic, imei, seq, innerJson);
            encrypted = true;
            cryptoStatus = $"AES-256-GCM • Tag OK (Seq #{seq})";
        }
        else
        {
            wireJson = innerJson;
            encrypted = false;
            cryptoStatus = "Plaintext JSON";
        }

        var packetBytes = MqttWireCodec.BuildPublish(
            topic,
            HesJson.Utf8NoBom.GetBytes(wireJson),
            qos: 1,
            packetId: session.NextPacketId());

        try
        {
            await SendRawPacketAsync(session, packetBytes, ct);

            session.IncrementTx();
            _frameBuffer.IncrementCommandSent();
            _frameBuffer.Record(
                "TX",
                HesMessageTypes.Command,
                cmd.OwnerMaTu,
                imei,
                session.RemoteEndPoint,
                $"MQTT CMD #{cmd.MaLenh}: {cmd.HanhDong} {cmd.TargetType}={cmd.TargetCode}" +
                (cmd.MucSang.HasValue ? $" ({cmd.MucSang}%)" : string.Empty),
                wireJson,
                topic,
                innerJson,
                encrypted,
                cryptoStatus);

            _logger.LogInformation("[MQTT TX CMD] #{MaLenh} -> {Topic} ({Action} {Dim}, {Crypto})",
                cmd.MaLenh, topic, cmd.HanhDong, cmd.MucSang, cryptoStatus);

            return new CommandDispatchOutcome(true, DateTime.Now, null);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Failed to publish MQTT command #{MaLenh} to {MaTu}", cmd.MaLenh, cmd.OwnerMaTu);
            return new CommandDispatchOutcome(false, DateTime.Now, $"Lỗi truyền MQTT xuống tủ {cmd.OwnerMaTu}: {ex.Message}");
        }
    }

    public async Task RestartListenerAsync()
    {
        await _listenerLifecycleLock.WaitAsync();
        try
        {
            _isListening = false;
            try { _acceptLoopCts?.Cancel(); } catch { }
            try { _listener?.Stop(); } catch { }
        }
        finally
        {
            _listenerLifecycleLock.Release();
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await _repository.EnsureRequiredAlertConfigsAsync(stoppingToken);
            await _repository.ResetAllCabinetsOfflineAsync(stoppingToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not reset cabinet connection flags on startup (will retry on incoming traffic).");
        }

        var reaperTask = MonitorHeartbeatTimeoutsAsync(stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            var port = _options.TcpPort;
            CancellationTokenSource loopCts;
            TcpListener listener;

            await _listenerLifecycleLock.WaitAsync(stoppingToken);
            try
            {
                _acceptLoopCts?.Dispose();
                _acceptLoopCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                loopCts = _acceptLoopCts;

                listener = new TcpListener(IPAddress.Any, port);
                listener.Start();
                _listener = listener;
                _listeningPort = port;
                _isListening = true;
                _logger.LogInformation("HES MQTT Broker (AES-256-GCM={Enc}) listening on 0.0.0.0:{Port}",
                    _crypto.EncryptionEnabled, port);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _isListening = false;
                _logger.LogError(ex, "Unable to bind HES MQTT Broker on port {Port}. Retrying in 5s...", port);
                _listenerLifecycleLock.Release();
                await Task.Delay(5000, stoppingToken);
                continue;
            }
            _listenerLifecycleLock.Release();

            try
            {
                while (!loopCts.Token.IsCancellationRequested)
                {
                    var client = await listener.AcceptTcpClientAsync(loopCts.Token);
                    _ = Task.Run(() => HandleClientAsync(client, stoppingToken), stoppingToken);
                }
            }
            catch (OperationCanceledException)
            {
                // Listener stopped cleanly for restart or shutdown
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "MQTT Accept loop interrupted on port {Port}", port);
            }
            finally
            {
                _isListening = false;
                try { listener.Stop(); } catch { }
            }

            if (!stoppingToken.IsCancellationRequested)
            {
                await Task.Delay(500, stoppingToken);
            }
        }

        await reaperTask;
    }

    private async Task HandleClientAsync(TcpClient client, CancellationToken stoppingToken)
    {
        var remote = client.Client.RemoteEndPoint?.ToString() ?? "unknown";
        var sessionId = Interlocked.Increment(ref _sessionSeq);
        using var session = new CabinetSession(sessionId, client, remote);
        _sessionsById[sessionId] = session;

        _logger.LogInformation("MQTT TCP connected: #{SessionId} from {Remote}", sessionId, remote);

        try
        {
            client.NoDelay = true;
            var connectedMqtt = false;

            while (!stoppingToken.IsCancellationRequested && client.Connected)
            {
                var packet = await MqttWireCodec.ReadPacketAsync(session.Stream, stoppingToken);
                if (packet is null) break;

                session.LastSeenUtc = DateTime.UtcNow;

                if (!connectedMqtt)
                {
                    if (packet.PacketType != MqttPacketTypes.Connect)
                    {
                        _logger.LogWarning("Rejected non-CONNECT first packet ({Type}) from {Remote}", packet.PacketType, remote);
                        break;
                    }

                    var connectData = MqttWireCodec.ParseConnect(packet.Body);
                    session.ClientId = connectData.ClientId;
                    session.WillTopic = connectData.WillTopic;
                    session.WillPayload = connectData.WillPayload;
                    connectedMqtt = true;

                    await SendRawPacketAsync(session, MqttWireCodec.BuildConnAck(sessionPresent: false, returnCode: 0x00), stoppingToken);
                    _logger.LogInformation("[MQTT CONNECT] ClientId={ClientId} from {Remote}", session.ClientId, remote);
                    continue;
                }

                switch (packet.PacketType)
                {
                    case MqttPacketTypes.Publish:
                        await HandleMqttPublishAsync(session, packet, stoppingToken);
                        break;

                    case MqttPacketTypes.Subscribe:
                        await HandleMqttSubscribeAsync(session, packet, stoppingToken);
                        break;

                    case MqttPacketTypes.Unsubscribe:
                        await HandleMqttUnsubscribeAsync(session, packet, stoppingToken);
                        break;

                    case MqttPacketTypes.PingReq:
                        await SendRawPacketAsync(session, MqttWireCodec.BuildPingResp(), stoppingToken);
                        break;

                    case MqttPacketTypes.PubAck:
                        // QoS 1 acknowledgement received from device
                        break;

                    case MqttPacketTypes.Disconnect:
                        session.CleanDisconnect = true;
                        return;
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Shutdown
        }
        catch (Exception ex) when (ex is IOException or EndOfStreamException)
        {
            _logger.LogInformation("MQTT socket closed/EOF: {Remote} ({MaTu})", remote, session.MaTu);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "MQTT session error for {Remote} ({MaTu})", remote, session.MaTu);
        }
        finally
        {
            _sessionsById.TryRemove(sessionId, out _);

            if (!session.CleanDisconnect && !string.IsNullOrWhiteSpace(session.WillTopic))
            {
                var lwtText = session.WillPayload is { Length: > 0 }
                    ? HesJson.Utf8NoBom.GetString(session.WillPayload)
                    : "{\"status\":\"OFFLINE\"}";
                _frameBuffer.Record(
                    "RX",
                    "LWT",
                    session.MaTu,
                    session.MaIMEI,
                    session.RemoteEndPoint,
                    $"MQTT LWT mất kết nối đột ngột từ {session.MaTu} ({session.MaIMEI})",
                    lwtText,
                    session.WillTopic,
                    lwtText,
                    encrypted: false,
                    cryptoStatus: "MQTT LWT");
            }

            if (!string.IsNullOrEmpty(session.MaTu) &&
                _sessionsByMaTu.TryGetValue(session.MaTu, out var registered) &&
                ReferenceEquals(registered, session))
            {
                _sessionsByMaTu.TryRemove(new KeyValuePair<string, CabinetSession>(session.MaTu, session));
                try
                {
                    var raiseAlert = !stoppingToken.IsCancellationRequested;
                    await _repository.SetCabinetConnectionStateAsync(session.MaTu, false, DateTime.Now, CancellationToken.None, raiseAlert);
                    _logger.LogInformation("Cabinet offline: {MaTu} ({MaIMEI}) (raiseAlert={RaiseAlert})", session.MaTu, session.MaIMEI, raiseAlert);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to update offline state in SQL for {MaTu}", session.MaTu);
                }
            }
        }
    }

    private async Task HandleMqttSubscribeAsync(CabinetSession session, MqttWirePacket packet, CancellationToken ct)
    {
        var (packetId, filters) = MqttWireCodec.ParseSubscribe(packet.Body);
        session.AddSubscriptions(filters.Select(f => f.TopicFilter));

        var granted = filters.Select(f => f.RequestedQoS > 1 ? (byte)1 : f.RequestedQoS).ToArray();
        await SendRawPacketAsync(session, MqttWireCodec.BuildSubAck(packetId, granted), ct);
    }

    private async Task HandleMqttUnsubscribeAsync(CabinetSession session, MqttWirePacket packet, CancellationToken ct)
    {
        var (packetId, filters) = MqttWireCodec.ParseUnsubscribe(packet.Body);
        session.RemoveSubscriptions(filters);
        await SendRawPacketAsync(session, MqttWireCodec.BuildUnsubAck(packetId), ct);
    }

    private async Task HandleMqttPublishAsync(CabinetSession session, MqttWirePacket packet, CancellationToken ct)
    {
        var pub = MqttWireCodec.ParsePublish(packet.Flags, packet.Body);
        if (pub.QoS == 1 && pub.PacketId != 0)
        {
            await SendRawPacketAsync(session, MqttWireCodec.BuildPubAck(pub.PacketId), ct);
        }

        session.IncrementRx();
        var rawPayload = HesJson.Utf8NoBom.GetString(pub.Payload);

        if (MqttTopics.TryParseDeviceTopic(pub.Topic, out var topicImei, out var channel))
        {
            if (string.Equals(channel, "lwt", StringComparison.OrdinalIgnoreCase))
            {
                _frameBuffer.Record("RX", "LWT", session.MaTu, topicImei, session.RemoteEndPoint,
                    $"LWT từ {topicImei}", rawPayload, pub.Topic, rawPayload, false, "MQTT LWT");
                return;
            }

            var imeiHint = !string.IsNullOrEmpty(session.MaIMEI) ? session.MaIMEI : topicImei;
            var outcome = _crypto.TryDecryptPayload(pub.Topic, rawPayload, imeiHint);
            if (!outcome.Success)
            {
                _logger.LogWarning("[AES-256-GCM FAIL] Topic={Topic} Remote={Remote}: {Error}",
                    pub.Topic, session.RemoteEndPoint, outcome.ErrorMessage);
                _frameBuffer.Record(
                    "RX",
                    "DECRYPT_ERR",
                    session.MaTu,
                    imeiHint,
                    session.RemoteEndPoint,
                    outcome.ErrorMessage ?? "Giải mã AES-256-GCM thất bại",
                    rawPayload,
                    pub.Topic,
                    string.Empty,
                    outcome.WasEncrypted,
                    outcome.CryptoStatus);
                return;
            }

            if (outcome.WasEncrypted && outcome.Envelope is not null && !session.TryAcceptRxSeq(outcome.Envelope.Seq))
            {
                _logger.LogWarning("[REPLAY BLOCKED] Topic={Topic} Seq={Seq} Remote={Remote}",
                    pub.Topic, outcome.Envelope.Seq, session.RemoteEndPoint);
                _frameBuffer.Record(
                    "RX",
                    "REPLAY_ERR",
                    session.MaTu,
                    imeiHint,
                    session.RemoteEndPoint,
                    $"Từ chối gói tin trùng/lặp Seq #{outcome.Envelope.Seq}",
                    rawPayload,
                    pub.Topic,
                    string.Empty,
                    true,
                    $"AES-256-GCM • Replay Seq #{outcome.Envelope.Seq}");
                return;
            }

            await ProcessDecryptedFrameAsync(session, pub.Topic, rawPayload, outcome, ct);
        }

        await ForwardToSubscribersAsync(session, pub, ct);
    }

    private async Task ForwardToSubscribersAsync(CabinetSession sender, MqttPublishData pub, CancellationToken ct)
    {
        foreach (var target in _sessionsById.Values)
        {
            if (ReferenceEquals(target, sender) || !target.Client.Connected) continue;
            if (!target.IsSubscribedTo(pub.Topic)) continue;

            var fwdBytes = MqttWireCodec.BuildPublish(
                pub.Topic,
                pub.Payload,
                pub.QoS > 1 ? (byte)1 : pub.QoS,
                pub.QoS > 0 ? target.NextPacketId() : (ushort)0);
            try
            {
                await SendRawPacketAsync(target, fwdBytes, ct);
            }
            catch
            {
                // Ignore transient errors forwarding to external observers
            }
        }
    }

    private async Task ProcessDecryptedFrameAsync(
        CabinetSession session,
        string topic,
        string rawWirePayload,
        DecryptionOutcome cryptoOutcome,
        CancellationToken ct)
    {
        HesEnvelope? envelope;
        try
        {
            envelope = HesJson.Deserialize<HesEnvelope>(cryptoOutcome.DecryptedJson);
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Malformed inner JSON from {Remote}: {Raw}", session.RemoteEndPoint, cryptoOutcome.DecryptedJson);
            _frameBuffer.Record("RX", "INVALID", session.MaTu, session.MaIMEI, session.RemoteEndPoint,
                $"JSON lỗi: {ex.Message}", rawWirePayload, topic, cryptoOutcome.DecryptedJson,
                cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);
            return;
        }

        var msgType = (envelope?.Type ?? string.Empty).Trim().ToUpperInvariant();
        switch (msgType)
        {
            case HesMessageTypes.Hello:
                await HandleHelloAsync(session, topic, rawWirePayload, cryptoOutcome, ct);
                break;

            case HesMessageTypes.Heartbeat:
                await HandleHeartbeatAsync(session, topic, rawWirePayload, cryptoOutcome, ct);
                break;

            case HesMessageTypes.Ack:
                await HandleAckAsync(session, topic, rawWirePayload, cryptoOutcome, ct);
                break;

            case HesMessageTypes.Telemetry:
                await HandleTelemetryAsync(session, topic, rawWirePayload, cryptoOutcome, ct);
                break;

            default:
                _frameBuffer.Record("RX", msgType.Length == 0 ? "UNKNOWN" : msgType,
                    session.MaTu, session.MaIMEI, session.RemoteEndPoint, $"Loại gói không hỗ trợ: {msgType}",
                    rawWirePayload, topic, cryptoOutcome.DecryptedJson,
                    cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);
                break;
        }
    }

    private async Task HandleHelloAsync(
        CabinetSession session,
        string topic,
        string rawWirePayload,
        DecryptionOutcome cryptoOutcome,
        CancellationToken ct)
    {
        var msg = HesJson.Deserialize<HelloMessage>(cryptoOutcome.DecryptedJson);
        if (msg is null) return;

        var resolved = await ResolveCabinetSafeAsync(msg.MaIMEI, msg.MaTu, ct);
        var maTu = resolved?.MaTu ?? msg.MaTu.Trim();
        var maIMEI = resolved?.MaIMEI ?? msg.MaIMEI.Trim();

        session.MaTu = maTu;
        session.MaIMEI = maIMEI;
        session.AuthenticatedHello = true;

        if (!string.IsNullOrEmpty(maTu))
        {
            _sessionsByMaTu.AddOrUpdate(maTu, session, (_, existing) =>
            {
                if (!ReferenceEquals(existing, session))
                {
                    _logger.LogInformation("Replacing previous MQTT session for {MaTu} ({OldRemote} -> {NewRemote})",
                        maTu, existing.RemoteEndPoint, session.RemoteEndPoint);
                    try { existing.Client.Close(); } catch { }
                }
                return session;
            });

            try
            {
                await _repository.SetCabinetConnectionStateAsync(maTu, true, DateTime.Now, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Transient SQL error updating Online state on HELLO for {MaTu}", maTu);
            }
        }

        var summary = resolved is null
            ? $"MQTT HELLO từ thiết bị chưa khai báo DB: {maIMEI} ({maTu})"
            : $"MQTT HELLO xác thực tủ {maTu} ({maIMEI}) thành công";

        _frameBuffer.Record("RX", HesMessageTypes.Hello, maTu, maIMEI, session.RemoteEndPoint, summary,
            rawWirePayload, topic, cryptoOutcome.DecryptedJson, cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);
        _logger.LogInformation("[MQTT RX HELLO] {MaTu} ({MaIMEI}) from {Remote} [{Crypto}]",
            maTu, maIMEI, session.RemoteEndPoint, cryptoOutcome.CryptoStatus);
    }

    private async Task HandleHeartbeatAsync(
        CabinetSession session,
        string topic,
        string rawWirePayload,
        DecryptionOutcome cryptoOutcome,
        CancellationToken ct)
    {
        var msg = HesJson.Deserialize<HeartbeatMessage>(cryptoOutcome.DecryptedJson);
        var maIMEI = string.IsNullOrEmpty(session.MaIMEI) ? (msg?.MaIMEI ?? string.Empty).Trim() : session.MaIMEI;
        var maTu = session.MaTu;

        if (string.IsNullOrEmpty(maTu) && !string.IsNullOrEmpty(maIMEI))
        {
            var resolved = await ResolveCabinetSafeAsync(maIMEI, null, ct);
            if (resolved is not null)
            {
                maTu = resolved.MaTu;
                session.MaTu = resolved.MaTu;
                session.MaIMEI = resolved.MaIMEI;
                _sessionsByMaTu[maTu] = session;
            }
        }

        if (!string.IsNullOrEmpty(maTu))
        {
            try
            {
                await _repository.SetCabinetConnectionStateAsync(maTu, true, DateTime.Now, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Transient SQL error updating Online state on HEARTBEAT for {MaTu}", maTu);
            }
        }

        _frameBuffer.Record("RX", HesMessageTypes.Heartbeat, maTu, maIMEI, session.RemoteEndPoint,
            $"MQTT HEARTBEAT OK từ {maTu} ({maIMEI})",
            rawWirePayload, topic, cryptoOutcome.DecryptedJson, cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);
    }

    private async Task HandleAckAsync(
        CabinetSession session,
        string topic,
        string rawWirePayload,
        DecryptionOutcome cryptoOutcome,
        CancellationToken ct)
    {
        var ack = HesJson.Deserialize<AckMessage>(cryptoOutcome.DecryptedJson);
        if (ack is null) return;

        var maTu = session.MaTu;
        var maIMEI = string.IsNullOrEmpty(session.MaIMEI) ? ack.MaIMEI.Trim() : session.MaIMEI;
        var resultLabel = ack.Success ? "OK" : "ERR";

        _frameBuffer.Record("RX", HesMessageTypes.Ack, maTu, maIMEI, session.RemoteEndPoint,
            $"MQTT ACK #{ack.MaLenh} [{resultLabel}]: {ack.Message}",
            rawWirePayload, topic, cryptoOutcome.DecryptedJson, cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);

        try
        {
            await _dispatchCoordinator.WaitIfDispatchingAsync(ack.MaLenh, ct);
            var applied = await _repository.ApplyCommandAckAsync(ack.MaLenh, ack.Success, ack.Message, DateTime.Now, ct);
            if (applied)
            {
                if (ack.Success) _frameBuffer.IncrementCommandSuccess();
                else _frameBuffer.IncrementCommandFailed();
            }
            _logger.LogInformation("[MQTT RX ACK] #{MaLenh} Success={Success} Applied={Applied} [{Crypto}]",
                ack.MaLenh, ack.Success, applied, cryptoOutcome.CryptoStatus);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Error applying ACK for command #{MaLenh}", ack.MaLenh);
        }
    }

    private async Task HandleTelemetryAsync(
        CabinetSession session,
        string topic,
        string rawWirePayload,
        DecryptionOutcome cryptoOutcome,
        CancellationToken ct)
    {
        var msg = HesJson.Deserialize<TelemetryMessage>(cryptoOutcome.DecryptedJson);
        if (msg is null) return;

        var resolved = string.IsNullOrEmpty(session.MaTu)
            ? await ResolveCabinetSafeAsync(msg.MaIMEI, msg.MaTu, ct)
            : null;

        var maTu = !string.IsNullOrEmpty(session.MaTu)
            ? session.MaTu
            : (resolved?.MaTu ?? msg.MaTu.Trim());
        var maIMEI = !string.IsNullOrEmpty(session.MaIMEI)
            ? session.MaIMEI
            : (resolved?.MaIMEI ?? msg.MaIMEI.Trim());

        if (string.IsNullOrEmpty(session.MaTu) && !string.IsNullOrEmpty(maTu))
        {
            session.MaTu = maTu;
            session.MaIMEI = maIMEI;
            _sessionsByMaTu[maTu] = session;
        }

        session.LastTelemetryUtc = DateTime.UtcNow;

        var powerText = msg.Tu is null
            ? "?"
            : msg.Tu.NguonChinh
                ? $"Lưới(1,0) P={msg.Tu.CongSuat:0.000}kW"
                : $"Ắc quy(0,{msg.Tu.NguonPhu}) P={msg.Tu.CongSuat:0.000}kW";
        if (msg.Tu?.DienApAcQuy is decimal ubat)
        {
            powerText += string.Create(CultureInfo.InvariantCulture,
                $" Ubat={ubat:0.00}V ({BatteryLevel.ToPercent(ubat)}%)");
        }
        _frameBuffer.Record("RX", HesMessageTypes.Telemetry, maTu, maIMEI, session.RemoteEndPoint,
            $"MQTT TELEMETRY {maTu}: {powerText}, {msg.Tuyen.Count} tuyến, {msg.Den.Count} đèn",
            rawWirePayload, topic, cryptoOutcome.DecryptedJson, cryptoOutcome.WasEncrypted, cryptoOutcome.CryptoStatus);

        if (string.IsNullOrEmpty(maTu)) return;

        var measuredAtLocal = msg.ThoiGianDo == default
            ? DateTime.Now
            : msg.ThoiGianDo.Kind == DateTimeKind.Utc
                ? msg.ThoiGianDo.ToLocalTime()
                : msg.ThoiGianDo;

        try
        {
            await _repository.SaveTelemetryAsync(maTu, msg, measuredAtLocal, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Error saving TELEMETRY for {MaTu}", maTu);
        }
    }

    private async Task<ResolvedCabinetIdentity?> ResolveCabinetSafeAsync(string? maIMEI, string? maTu, CancellationToken ct)
    {
        try
        {
            return await _repository.ResolveCabinetAsync(maIMEI, maTu, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Transient SQL error resolving cabinet {MaIMEI}/{MaTu}", maIMEI, maTu);
            return null;
        }
    }

    private static async Task SendRawPacketAsync(CabinetSession session, byte[] bytes, CancellationToken ct)
    {
        await session.WriteLock.WaitAsync(ct);
        try
        {
            await session.Stream.WriteAsync(bytes, ct);
            await session.Stream.FlushAsync(ct);
        }
        finally
        {
            session.WriteLock.Release();
        }
    }

    private async Task MonitorHeartbeatTimeoutsAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(5000, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }

            var timeout = TimeSpan.FromSeconds(_options.HeartbeatTimeoutSeconds);
            var cutoffUtc = DateTime.UtcNow - timeout;

            foreach (var session in _sessionsById.Values)
            {
                if (session.LastSeenUtc < cutoffUtc)
                {
                    _logger.LogWarning("Closing timed-out MQTT session #{SessionId} ({MaTu}, last seen {LastSeen:u})",
                        session.SessionId, session.MaTu, session.LastSeenUtc);
                    try { session.Client.Close(); } catch { }
                }
            }

            try
            {
                var activeMaTus = _sessionsByMaTu
                    .Where(kv => kv.Value.Client.Connected)
                    .Select(kv => kv.Key)
                    .ToList();
                await _repository.ReconcileDisconnectedCabinetsAsync(activeMaTus, DateTime.Now, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to reconcile disconnected cabinet states.");
            }
        }
    }
}
