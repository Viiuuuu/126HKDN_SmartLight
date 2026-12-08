namespace SmartLight.Battery;

/// <summary>
/// Quy đổi điện áp ắc quy chì-axit 12V (V) sang % dung lượng còn lại.
/// Đường xả không tuyến tính nên dùng bảng tra từng đoạn, nội suy tuyến tính giữa 2 mốc liền kề.
/// File này được dùng chung (link) giữa HES Service và Device Simulator.
/// </summary>
public static class BatteryLevel
{
    /// <summary>Ngưỡng "sắp cạn" mặc định khi chưa đọc được CauHinhCanhBao.AC_QUY_SAP_CAN.</summary>
    public const decimal DefaultLowThresholdVolts = 11.50m;

    /// <summary>Điện áp cạn kiệt (0%), tủ tự ngắt để bảo vệ ắc quy.</summary>
    public const decimal DepletedVolts = 10.50m;

    // (Điện áp V, % còn lại) – sắp xếp giảm dần theo điện áp.
    private static readonly (decimal Volts, decimal Percent)[] Curve =
    [
        (12.70m, 100m),
        (12.50m, 90m),
        (12.20m, 60m),
        (12.00m, 40m),
        (11.80m, 25m),
        (11.50m, 15m),
        (11.10m, 5m),
        (10.50m, 0m)
    ];

    public static byte ToPercent(decimal volts)
    {
        if (volts >= Curve[0].Volts) return 100;
        if (volts <= Curve[^1].Volts) return 0;

        for (var i = 0; i < Curve.Length - 1; i++)
        {
            var hi = Curve[i];
            var lo = Curve[i + 1];
            if (volts <= hi.Volts && volts >= lo.Volts)
            {
                var t = (volts - lo.Volts) / (hi.Volts - lo.Volts);
                var pct = lo.Percent + t * (hi.Percent - lo.Percent);
                return (byte)Math.Clamp(Math.Round(pct, 0, MidpointRounding.AwayFromZero), 0m, 100m);
            }
        }

        return 0;
    }
}
