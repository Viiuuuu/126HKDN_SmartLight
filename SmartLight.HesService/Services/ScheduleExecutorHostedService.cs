using SmartLight.HesService.Data;

namespace SmartLight.HesService.Services;

/// <summary>
/// Periodically evaluates active operating schedules (LichVanHanh + ChiTietLichVanHanh)
/// and queues due commands (nguonLenh = 2, trangThaiLenh = 0) for CommandDispatcherHostedService.
/// </summary>
public sealed class ScheduleExecutorHostedService : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(5);

    private readonly IHesRepository _repository;
    private readonly ILogger<ScheduleExecutorHostedService> _logger;

    public ScheduleExecutorHostedService(
        IHesRepository repository,
        ILogger<ScheduleExecutorHostedService> logger)
    {
        _repository = repository;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("HES Schedule Executor started (poll={PollSeconds}s).", PollInterval.TotalSeconds);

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
                var queued = await _repository.DispatchDueScheduleEventsAsync(DateTime.Now, stoppingToken);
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
