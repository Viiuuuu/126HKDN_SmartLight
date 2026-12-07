using System.Buffers.Binary;
using System.Text;

namespace SmartLight.Mqtt;

public static class MqttPacketTypes
{
    public const byte Connect = 1;
    public const byte ConnAck = 2;
    public const byte Publish = 3;
    public const byte PubAck = 4;
    public const byte Subscribe = 8;
    public const byte SubAck = 9;
    public const byte Unsubscribe = 10;
    public const byte UnsubAck = 11;
    public const byte PingReq = 12;
    public const byte PingResp = 13;
    public const byte Disconnect = 14;
}

public static class MqttTopics
{
    public const string Prefix = "smartlight/devices";

    public static string ForDevice(string maIMEI, string channel)
        => $"{Prefix}/{maIMEI.Trim()}/{channel.Trim()}";

    public static bool TryParseDeviceTopic(string topic, out string maIMEI, out string channel)
    {
        maIMEI = string.Empty;
        channel = string.Empty;
        if (string.IsNullOrWhiteSpace(topic)) return false;

        var parts = topic.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 4 ||
            !string.Equals(parts[0], "smartlight", StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(parts[1], "devices", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        maIMEI = parts[2].Trim();
        channel = parts[3].Trim().ToLowerInvariant();
        return !string.IsNullOrEmpty(maIMEI) && !string.IsNullOrEmpty(channel);
    }
}

public sealed record MqttWirePacket(byte PacketType, byte Flags, byte[] Body);

public sealed record MqttConnectData(
    string ClientId,
    ushort KeepAliveSeconds,
    bool CleanSession,
    string? WillTopic,
    byte[]? WillPayload,
    byte WillQoS,
    bool WillRetain,
    string? Username,
    string? Password);

public sealed record MqttPublishData(
    string Topic,
    byte QoS,
    bool Dup,
    bool Retain,
    ushort PacketId,
    byte[] Payload);

public sealed record MqttSubscribeFilter(string TopicFilter, byte RequestedQoS);

/// <summary>
/// Standard MQTT v3.1.1 wire codec (CONNECT, CONNACK, PUBLISH QoS 0/1, PUBACK, SUBSCRIBE, SUBACK, PINGREQ/RESP, DISCONNECT).
/// </summary>
public static class MqttWireCodec
{
    private const int MaxPacketBytes = 2 * 1024 * 1024;
    private static readonly byte[] PingReqPacket = [0xC0, 0x00];
    private static readonly byte[] PingRespPacket = [0xD0, 0x00];
    private static readonly byte[] DisconnectPacket = [0xE0, 0x00];

    public static byte[] BuildPingReq() => PingReqPacket;
    public static byte[] BuildPingResp() => PingRespPacket;
    public static byte[] BuildDisconnect() => DisconnectPacket;

    public static async Task<MqttWirePacket?> ReadPacketAsync(Stream stream, CancellationToken ct)
    {
        var headerBuf = new byte[1];
        var read = await stream.ReadAsync(headerBuf.AsMemory(0, 1), ct);
        if (read == 0) return null;

        var firstByte = headerBuf[0];
        var packetType = (byte)(firstByte >> 4);
        var flags = (byte)(firstByte & 0x0F);

        var remainingLength = await ReadRemainingLengthAsync(stream, ct);
        if (remainingLength < 0) return null;
        if (remainingLength > MaxPacketBytes)
        {
            throw new InvalidDataException($"MQTT packet too large ({remainingLength} bytes).");
        }

        var body = new byte[remainingLength];
        if (remainingLength > 0)
        {
            await ReadExactAsync(stream, body, ct);
        }

        return new MqttWirePacket(packetType, flags, body);
    }

    public static byte[] BuildConnect(
        string clientId,
        ushort keepAliveSeconds = 30,
        bool cleanSession = true,
        string? willTopic = null,
        byte[]? willPayload = null,
        byte willQoS = 1,
        bool willRetain = false,
        string? username = null,
        string? password = null)
    {
        using var body = new MemoryStream();
        WriteMqttString(body, "MQTT");
        body.WriteByte(0x04); // MQTT 3.1.1

        byte flags = 0;
        if (cleanSession) flags |= 0x02;
        if (!string.IsNullOrEmpty(willTopic))
        {
            flags |= 0x04;
            flags |= (byte)((willQoS & 0x03) << 3);
            if (willRetain) flags |= 0x20;
        }
        if (!string.IsNullOrEmpty(username)) flags |= 0x80;
        if (!string.IsNullOrEmpty(password)) flags |= 0x40;

        body.WriteByte(flags);
        WriteUInt16(body, keepAliveSeconds);

        WriteMqttString(body, clientId);
        if (!string.IsNullOrEmpty(willTopic))
        {
            WriteMqttString(body, willTopic);
            WriteBinary(body, willPayload ?? Array.Empty<byte>());
        }
        if (!string.IsNullOrEmpty(username)) WriteMqttString(body, username);
        if (!string.IsNullOrEmpty(password)) WriteMqttString(body, password);

        return FramePacket(MqttPacketTypes.Connect, 0x00, body.ToArray());
    }

    public static MqttConnectData ParseConnect(byte[] body)
    {
        var offset = 0;
        var proto = ReadMqttString(body, ref offset);
        if (!string.Equals(proto, "MQTT", StringComparison.Ordinal) &&
            !string.Equals(proto, "MQIsdp", StringComparison.Ordinal))
        {
            throw new InvalidDataException($"Unsupported MQTT protocol name: {proto}");
        }

        var level = body[offset++];
        if (level is not (3 or 4))
        {
            throw new InvalidDataException($"Unsupported MQTT protocol level: {level}");
        }

        var flags = body[offset++];
        var cleanSession = (flags & 0x02) != 0;
        var willFlag = (flags & 0x04) != 0;
        var willQoS = (byte)((flags >> 3) & 0x03);
        var willRetain = (flags & 0x20) != 0;
        var hasPassword = (flags & 0x40) != 0;
        var hasUsername = (flags & 0x80) != 0;

        var keepAlive = ReadUInt16(body, ref offset);
        var clientId = ReadMqttString(body, ref offset);

        string? willTopic = null;
        byte[]? willPayload = null;
        if (willFlag)
        {
            willTopic = ReadMqttString(body, ref offset);
            willPayload = ReadBinary(body, ref offset);
        }

        var username = hasUsername ? ReadMqttString(body, ref offset) : null;
        var password = hasPassword ? ReadMqttString(body, ref offset) : null;

        return new MqttConnectData(clientId, keepAlive, cleanSession, willTopic, willPayload, willQoS, willRetain, username, password);
    }

    public static byte[] BuildConnAck(bool sessionPresent, byte returnCode)
        => FramePacket(MqttPacketTypes.ConnAck, 0x00, [(byte)(sessionPresent ? 1 : 0), returnCode]);

    public static byte ParseConnAckReturnCode(byte[] body)
    {
        if (body.Length < 2) throw new InvalidDataException("Invalid CONNACK packet.");
        return body[1];
    }

    public static byte[] BuildPublish(
        string topic,
        byte[] payload,
        byte qos = 1,
        ushort packetId = 0,
        bool dup = false,
        bool retain = false)
    {
        using var body = new MemoryStream();
        WriteMqttString(body, topic);
        if (qos > 0)
        {
            WriteUInt16(body, packetId == 0 ? (ushort)1 : packetId);
        }
        body.Write(payload, 0, payload.Length);

        byte flags = 0;
        if (dup) flags |= 0x08;
        flags |= (byte)((qos & 0x03) << 1);
        if (retain) flags |= 0x01;

        return FramePacket(MqttPacketTypes.Publish, flags, body.ToArray());
    }

    public static MqttPublishData ParsePublish(byte flags, byte[] body)
    {
        var dup = (flags & 0x08) != 0;
        var qos = (byte)((flags >> 1) & 0x03);
        var retain = (flags & 0x01) != 0;

        var offset = 0;
        var topic = ReadMqttString(body, ref offset);
        ushort packetId = 0;
        if (qos > 0)
        {
            packetId = ReadUInt16(body, ref offset);
        }

        var payloadLen = body.Length - offset;
        var payload = new byte[payloadLen];
        if (payloadLen > 0)
        {
            Buffer.BlockCopy(body, offset, payload, 0, payloadLen);
        }

        return new MqttPublishData(topic, qos, dup, retain, packetId, payload);
    }

    public static byte[] BuildPubAck(ushort packetId)
    {
        var body = new byte[2];
        BinaryPrimitives.WriteUInt16BigEndian(body, packetId);
        return FramePacket(MqttPacketTypes.PubAck, 0x00, body);
    }

    public static ushort ParsePacketId(byte[] body)
    {
        if (body.Length < 2) throw new InvalidDataException("Missing packet identifier.");
        return BinaryPrimitives.ReadUInt16BigEndian(body);
    }

    public static byte[] BuildSubscribe(ushort packetId, params (string TopicFilter, byte QoS)[] filters)
    {
        using var body = new MemoryStream();
        WriteUInt16(body, packetId);
        foreach (var (filter, qos) in filters)
        {
            WriteMqttString(body, filter);
            body.WriteByte((byte)(qos & 0x03));
        }
        return FramePacket(MqttPacketTypes.Subscribe, 0x02, body.ToArray());
    }

    public static (ushort PacketId, List<MqttSubscribeFilter> Filters) ParseSubscribe(byte[] body)
    {
        var offset = 0;
        var packetId = ReadUInt16(body, ref offset);
        var filters = new List<MqttSubscribeFilter>();
        while (offset < body.Length)
        {
            var filter = ReadMqttString(body, ref offset);
            var qos = body[offset++];
            filters.Add(new MqttSubscribeFilter(filter, qos));
        }
        return (packetId, filters);
    }

    public static byte[] BuildSubAck(ushort packetId, byte[] grantedQoS)
    {
        using var body = new MemoryStream();
        WriteUInt16(body, packetId);
        body.Write(grantedQoS, 0, grantedQoS.Length);
        return FramePacket(MqttPacketTypes.SubAck, 0x00, body.ToArray());
    }

    public static (ushort PacketId, List<string> Filters) ParseUnsubscribe(byte[] body)
    {
        var offset = 0;
        var packetId = ReadUInt16(body, ref offset);
        var filters = new List<string>();
        while (offset < body.Length)
        {
            filters.Add(ReadMqttString(body, ref offset));
        }
        return (packetId, filters);
    }

    public static byte[] BuildUnsubAck(ushort packetId)
    {
        var body = new byte[2];
        BinaryPrimitives.WriteUInt16BigEndian(body, packetId);
        return FramePacket(MqttPacketTypes.UnsubAck, 0x00, body);
    }

    public static bool TopicMatches(string filter, string topic)
    {
        if (string.IsNullOrEmpty(filter) || string.IsNullOrEmpty(topic)) return false;
        if (filter == "#") return true;
        if (filter == topic) return true;

        var filterParts = filter.Split('/');
        var topicParts = topic.Split('/');

        for (var i = 0; i < filterParts.Length; i++)
        {
            var f = filterParts[i];
            if (f == "#")
            {
                return i == filterParts.Length - 1;
            }
            if (i >= topicParts.Length) return false;
            if (f != "+" && !string.Equals(f, topicParts[i], StringComparison.Ordinal))
            {
                return false;
            }
        }

        return filterParts.Length == topicParts.Length;
    }

    private static byte[] FramePacket(byte packetType, byte flags, byte[] body)
    {
        var remLen = body.Length;
        Span<byte> lenBytes = stackalloc byte[4];
        var lenCount = 0;
        var x = remLen;
        do
        {
            var encoded = (byte)(x % 128);
            x /= 128;
            if (x > 0) encoded |= 0x80;
            lenBytes[lenCount++] = encoded;
        } while (x > 0);

        var frame = new byte[1 + lenCount + remLen];
        frame[0] = (byte)((packetType << 4) | (flags & 0x0F));
        lenBytes[..lenCount].CopyTo(frame.AsSpan(1));
        if (remLen > 0)
        {
            Buffer.BlockCopy(body, 0, frame, 1 + lenCount, remLen);
        }
        return frame;
    }

    private static async Task<int> ReadRemainingLengthAsync(Stream stream, CancellationToken ct)
    {
        var multiplier = 1;
        var value = 0;
        var buf = new byte[1];
        for (var i = 0; i < 4; i++)
        {
            var read = await stream.ReadAsync(buf.AsMemory(0, 1), ct);
            if (read == 0) return -1;
            var encodedByte = buf[0];
            value += (encodedByte & 127) * multiplier;
            if ((encodedByte & 128) == 0) return value;
            multiplier *= 128;
        }
        throw new InvalidDataException("Malformed MQTT remaining length.");
    }

    private static async Task ReadExactAsync(Stream stream, byte[] buffer, CancellationToken ct)
    {
        var total = 0;
        while (total < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(total, buffer.Length - total), ct);
            if (read == 0) throw new EndOfStreamException("Unexpected EOF while reading MQTT packet body.");
            total += read;
        }
    }

    private static void WriteUInt16(Stream s, ushort value)
    {
        Span<byte> buf = stackalloc byte[2];
        BinaryPrimitives.WriteUInt16BigEndian(buf, value);
        s.Write(buf);
    }

    private static ushort ReadUInt16(byte[] data, ref int offset)
    {
        if (offset + 2 > data.Length) throw new InvalidDataException("Unexpected end of MQTT packet.");
        var val = BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(offset, 2));
        offset += 2;
        return val;
    }

    private static void WriteMqttString(Stream s, string value)
        => WriteBinary(s, Encoding.UTF8.GetBytes(value ?? string.Empty));

    private static void WriteBinary(Stream s, byte[] bytes)
    {
        WriteUInt16(s, checked((ushort)bytes.Length));
        if (bytes.Length > 0) s.Write(bytes, 0, bytes.Length);
    }

    private static string ReadMqttString(byte[] data, ref int offset)
        => Encoding.UTF8.GetString(ReadBinary(data, ref offset));

    private static byte[] ReadBinary(byte[] data, ref int offset)
    {
        var len = ReadUInt16(data, ref offset);
        if (offset + len > data.Length) throw new InvalidDataException("Invalid MQTT string/binary length.");
        var result = new byte[len];
        if (len > 0) Buffer.BlockCopy(data, offset, result, 0, len);
        offset += len;
        return result;
    }
}
