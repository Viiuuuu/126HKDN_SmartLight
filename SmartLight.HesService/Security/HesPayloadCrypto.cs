using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace SmartLight.Security;

/// <summary>
/// Configuration for AES-256-GCM JSON payload encryption over MQTT.
/// </summary>
public sealed class HesSecurityOptions
{
    public const string DefaultMasterKeyBase64 = "U21hcnRMaWdodC1BRVMtMjU2LUdDTS1LZXktMjAyNiE="; // 32 bytes

    private static readonly byte[] Salt = Encoding.UTF8.GetBytes("SmartLight-AES256-GCM-v1");

    public bool EncryptionEnabled { get; set; } = true;
    public bool RequireEncryptedInbound { get; set; } = true;
    public string MasterKeyBase64 { get; set; } = DefaultMasterKeyBase64;
    public Dictionary<string, string> PerDeviceKeys { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public byte[] ResolveDeviceKey(string? maIMEI)
    {
        var cleanImei = (maIMEI ?? string.Empty).Trim().ToUpperInvariant();
        if (!string.IsNullOrEmpty(cleanImei) &&
            PerDeviceKeys.TryGetValue(cleanImei, out var overrideKey) &&
            TryDecode32ByteKey(overrideKey, out var exactKey))
        {
            return exactKey;
        }

        if (!TryDecode32ByteKey(MasterKeyBase64, out var masterKey))
        {
            masterKey = Convert.FromBase64String(DefaultMasterKeyBase64);
        }

        var info = Encoding.UTF8.GetBytes(string.IsNullOrEmpty(cleanImei) ? "DEFAULT-DEVICE" : cleanImei);
        return HKDF.DeriveKey(HashAlgorithmName.SHA256, masterKey, 32, Salt, info);
    }

    private static bool TryDecode32ByteKey(string? base64, out byte[] key)
    {
        key = Array.Empty<byte>();
        if (string.IsNullOrWhiteSpace(base64)) return false;
        try
        {
            var raw = Convert.FromBase64String(base64.Trim());
            if (raw.Length == 32)
            {
                key = raw;
                return true;
            }
            if (raw.Length > 0)
            {
                key = SHA256.HashData(raw);
                return true;
            }
            return false;
        }
        catch (FormatException)
        {
            return false;
        }
    }
}

/// <summary>
/// JSON wrapper transmitted as the MQTT PUBLISH payload when AES-256-GCM is active.
/// </summary>
public sealed class EncryptedMqttEnvelope
{
    [JsonPropertyName("ver")]
    public int Ver { get; set; } = 1;

    [JsonPropertyName("alg")]
    public string Alg { get; set; } = "AES-256-GCM";

    [JsonPropertyName("maIMEI")]
    public string MaIMEI { get; set; } = string.Empty;

    [JsonPropertyName("seq")]
    public long Seq { get; set; }

    [JsonPropertyName("iv")]
    public string Iv { get; set; } = string.Empty;

    [JsonPropertyName("ct")]
    public string Ct { get; set; } = string.Empty;

    [JsonPropertyName("tag")]
    public string Tag { get; set; } = string.Empty;
}

public sealed record DecryptionOutcome(
    bool Success,
    bool WasEncrypted,
    string DecryptedJson,
    EncryptedMqttEnvelope? Envelope,
    string CryptoStatus,
    string? ErrorMessage);

/// <summary>
/// Encrypts and decrypts SmartLight JSON payloads using AES-256-GCM with per-device HKDF keys and topic-bound AAD.
/// </summary>
public sealed class HesPayloadCrypto
{
    public const int NonceSizeBytes = 12;
    public const int TagSizeBytes = 16;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private readonly HesSecurityOptions _options;

    public HesPayloadCrypto(HesSecurityOptions? options = null)
    {
        _options = options ?? new HesSecurityOptions();
    }

    public bool EncryptionEnabled => _options.EncryptionEnabled;

    public string EncryptToEnvelopeJson(string topic, string maIMEI, long seq, string innerJson)
    {
        var cleanImei = (maIMEI ?? string.Empty).Trim();
        var key = _options.ResolveDeviceKey(cleanImei);
        var plaintext = Encoding.UTF8.GetBytes(innerJson);
        var nonce = new byte[NonceSizeBytes];
        RandomNumberGenerator.Fill(nonce);

        var ciphertext = new byte[plaintext.Length];
        var tag = new byte[TagSizeBytes];
        var aad = BuildAad(topic, cleanImei, seq);

        using (var aes = new AesGcm(key, TagSizeBytes))
        {
            aes.Encrypt(nonce, plaintext, ciphertext, tag, aad);
        }

        var envelope = new EncryptedMqttEnvelope
        {
            Ver = 1,
            Alg = "AES-256-GCM",
            MaIMEI = cleanImei,
            Seq = seq,
            Iv = Convert.ToBase64String(nonce),
            Ct = Convert.ToBase64String(ciphertext),
            Tag = Convert.ToBase64String(tag)
        };

        return JsonSerializer.Serialize(envelope, JsonOpts);
    }

    public DecryptionOutcome TryDecryptPayload(string topic, string rawPayload, string? fallbackMaIMEI = null)
    {
        if (string.IsNullOrWhiteSpace(rawPayload))
        {
            return new DecryptionOutcome(false, false, string.Empty, null, "Gói tin rỗng", "Payload rỗng.");
        }

        EncryptedMqttEnvelope? envelope;
        try
        {
            envelope = JsonSerializer.Deserialize<EncryptedMqttEnvelope>(rawPayload, JsonOpts);
        }
        catch (JsonException ex)
        {
            return new DecryptionOutcome(false, false, string.Empty, null, "JSON lỗi", $"Payload không phải JSON hợp lệ: {ex.Message}");
        }

        var looksEncrypted = envelope is not null
            && (!string.IsNullOrWhiteSpace(envelope.Ct) || !string.IsNullOrWhiteSpace(envelope.Iv) || !string.IsNullOrWhiteSpace(envelope.Tag));

        if (!looksEncrypted)
        {
            if (_options.EncryptionEnabled && _options.RequireEncryptedInbound)
            {
                return new DecryptionOutcome(
                    false,
                    false,
                    string.Empty,
                    null,
                    "Từ chối gói không mã hóa",
                    "Chính sách HES yêu cầu gói tin mã hóa AES-256-GCM.");
            }

            return new DecryptionOutcome(true, false, rawPayload, null, "Plaintext JSON (Không mã hóa)", null);
        }

        if (!string.Equals(envelope!.Alg, "AES-256-GCM", StringComparison.OrdinalIgnoreCase))
        {
            return new DecryptionOutcome(false, true, string.Empty, envelope, "Thuật toán không hỗ trợ",
                $"Thuật toán '{envelope.Alg}' không phải AES-256-GCM.");
        }

        byte[] nonce, ciphertext, tag;
        try
        {
            nonce = Convert.FromBase64String(envelope.Iv);
            ciphertext = Convert.FromBase64String(envelope.Ct);
            tag = Convert.FromBase64String(envelope.Tag);
        }
        catch (FormatException ex)
        {
            return new DecryptionOutcome(false, true, string.Empty, envelope, "Base64 không hợp lệ", ex.Message);
        }

        if (nonce.Length != NonceSizeBytes || tag.Length != TagSizeBytes)
        {
            return new DecryptionOutcome(
                false,
                true,
                string.Empty,
                envelope,
                "Sai kích thước IV/Tag",
                $"Yêu cầu IV={NonceSizeBytes}B, Tag={TagSizeBytes}B.");
        }

        var imei = !string.IsNullOrWhiteSpace(envelope.MaIMEI) ? envelope.MaIMEI.Trim() : (fallbackMaIMEI ?? string.Empty).Trim();
        var key = _options.ResolveDeviceKey(imei);
        var plaintext = new byte[ciphertext.Length];
        var aad = BuildAad(topic, imei, envelope.Seq);

        try
        {
            using var aes = new AesGcm(key, TagSizeBytes);
            aes.Decrypt(nonce, ciphertext, tag, plaintext, aad);
        }
        catch (CryptographicException)
        {
            return new DecryptionOutcome(
                false,
                true,
                string.Empty,
                envelope,
                "AES-256-GCM • Xác thực Tag thất bại",
                "Sai khóa thiết bị hoặc gói tin đã bị chỉnh sửa trên đường truyền.");
        }

        var decryptedJson = Encoding.UTF8.GetString(plaintext);
        return new DecryptionOutcome(
            true,
            true,
            decryptedJson,
            envelope,
            $"AES-256-GCM • Tag OK (Seq #{envelope.Seq})",
            null);
    }

    private static byte[] BuildAad(string topic, string maIMEI, long seq)
        => Encoding.UTF8.GetBytes($"{topic.Trim()}|{maIMEI.Trim().ToUpperInvariant()}|{seq}");
}
