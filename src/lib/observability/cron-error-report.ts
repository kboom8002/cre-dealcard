/**
 * @file src/lib/observability/cron-error-report.ts
 * @description Non-blocking cron 500 error reporter backed by `system_error_logs` via `reportClientOrServerError`.
 */

import { reportClientOrServerError } from '@/lib/observability/error-reporter';

export async function reportCronError(
  cronName: string,
  error: unknown,
  req?: Request,
): Promise<void> {
  try {
    await reportClientOrServerError(error, {
      boundary: `cron:${cronName}`,
      url: req?.url,
    });
  } catch {
    // Non-blocking: never mask the original cron error response.
  }
}
