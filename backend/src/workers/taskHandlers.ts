type ProgressReporter = (progress: number) => void;
type CancellationChecker = () => boolean;
type TaskHandler = (
  payload: Record<string, any>,
  reportProgress: ProgressReporter,
  isCancelled: CancellationChecker
) => Promise<Record<string, any>>;

class CancellationError extends Error {
  constructor() {
    super('Task was cancelled');
    this.name = 'CancellationError';
  }
}

function simulateWork(
  durationMs: number,
  reportProgress: ProgressReporter,
  isCancelled: CancellationChecker
): Promise<void> {
  return new Promise((resolve, reject) => {
    const steps = 10;
    const stepDuration = durationMs / steps;
    let currentStep = 0;

    const interval = setInterval(() => {
      if (isCancelled()) {
        clearInterval(interval);
        reject(new CancellationError());
        return;
      }

      currentStep++;
      reportProgress(Math.round((currentStep / steps) * 100));

      if (currentStep >= steps) {
        clearInterval(interval);
        resolve();
      }
    }, stepDuration);
  });
}

export const taskHandlers: Record<string, TaskHandler> = {
  data_processing: async (payload, reportProgress, isCancelled) => {
    const duration = 10000 + Math.random() * 20000; // 10-30s
    await simulateWork(duration, reportProgress, isCancelled);
    if (Math.random() < 0.05) throw new Error('Data processing failed: corrupt input');
    return {
      processed_records: payload.record_count || 1000,
      duration_ms: Math.round(duration),
    };
  },

  report_generation: async (payload, reportProgress, isCancelled) => {
    const duration = 8000 + Math.random() * 22000; // 8-30s
    await simulateWork(duration, reportProgress, isCancelled);
    return {
      report_url: `/reports/${Date.now()}.pdf`,
      pages: Math.floor(Math.random() * 50) + 1,
      report_type: payload.report_type || 'general',
    };
  },

  email_send: async (payload, reportProgress, isCancelled) => {
    const duration = 5000 + Math.random() * 10000; // 5-15s
    await simulateWork(duration, reportProgress, isCancelled);
    if (Math.random() < 0.03) throw new Error('SMTP connection refused');
    return {
      sent_to: payload.recipients || 1,
      message_id: `msg-${Date.now()}`,
    };
  },

  image_resize: async (payload, reportProgress, isCancelled) => {
    const duration = 7000 + Math.random() * 23000; // 7-30s
    await simulateWork(duration, reportProgress, isCancelled);
    return {
      output_size: `${payload.width || 800}x${payload.height || 600}`,
      format: 'webp',
    };
  },

  cleanup: async (payload, reportProgress, isCancelled) => {
    const duration = 5000 + Math.random() * 15000; // 5-20s
    await simulateWork(duration, reportProgress, isCancelled);
    return {
      files_removed: Math.floor(Math.random() * 200),
      space_freed_mb: Math.floor(Math.random() * 500),
      target: payload.target || '/tmp',
    };
  },
};

export { CancellationError };
