using SmartLight.HesService.Data;
using SmartLight.HesService.Options;

namespace SmartLight.HesService.Services;

/// <summary>
/// Periodically evaluates active operating schedules (LichVanHanh + ChiTietLichVanHanh)
/// and queues due commands (nguonLenh = 2, trangThaiLenh = 0) for CommandDispatcherHostedService.
/// </summary>
public sealed class ScheduleExecutorHostedService : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(5);

    private readonly IHesRepository _repository;
    private readonly HesServiceOptions _options;
    private readonly ILogger<ScheduleExecutorHostedService> _logger;

    public ScheduleExecutorHostedService(
        IHesRepository repository,
        HesServiceOptions options,
        ILogger<ScheduleExecutorHostedService> logger)
    {
        _repository = repository;
        _options = options;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var now = _options.LocalNow();
        _logger.LogInformation(
            "HES Schedule Executor started (poll={PollSeconds}s, tz={TimeZone}, localNow={LocalNow:yyyy-MM-dd HH:mm:ss}).",
            PollInterval.TotalSeconds,
            _options.TimeZoneId,
            now);

        try
        {
            await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var queued = await _repository.DispatchDueScheduleEventsAsync(_options.LocalNow(), stoppingToken);
                if (queued > 0)
                {
                    _logger.LogInformation("[SCHEDULE] Queued {Count} scheduled command(s) into LenhDieuKhien.", queued);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error evaluating active operating schedules.");
            }

            try
            {
                await Task.Delay(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}
