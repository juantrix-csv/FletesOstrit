import type { Job } from './types';
import { getBilledHoursFromDurationMs } from './billing';
import { getJobDurationMs, isJuanDriver } from './jobPricing';

type DriverIdentity = NonNullable<Parameters<typeof isJuanDriver>[0]>;
type PayKind = 'standard' | 'juan' | 'longDistance' | 'pending' | 'excluded';
const money = (value: number) => Number(value.toFixed(2));
const nonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const positive = (value: unknown): value is number => nonNegative(value) && value > 0;

export const getAssistantBilledHours = (job: Job): number | null => {
  if (job.billedHoursOverride != null) return nonNegative(job.billedHoursOverride) && job.billedHoursOverride > 0 ? job.billedHoursOverride : null;
  if (job.hourlyBilledHours != null) return nonNegative(job.hourlyBilledHours) ? job.hourlyBilledHours : null;
  const durationMs = getJobDurationMs(job);
  if (durationMs == null) return null;
  return getBilledHoursFromDurationMs(durationMs + (job.baseTravelMinutesSnapshot ?? 0) * 60000);
};

export const getCompletedAssistantPay = (
  job: Job,
  driver?: DriverIdentity | null,
): { kind: PayKind; amount: number | null } => {
  if (job.status !== 'DONE') return { kind: 'excluded', amount: 0 };
  if (job.isLongDistance) {
    // The assistant's commission is on the fixed kilometer price, excluding helpers.
    return positive(job.manualPrice)
      ? { kind: 'longDistance', amount: money(job.manualPrice * 0.045) }
      : { kind: 'pending', amount: null };
  }
  if (!driver) return { kind: 'pending', amount: null };
  if (!isJuanDriver(driver)) return { kind: 'standard', amount: 4000 };
  const hours = getAssistantBilledHours(job);
  if (hours == null) return { kind: 'pending', amount: null };
  return hours >= 3 ? { kind: 'juan', amount: 8000 } : { kind: 'standard', amount: 4000 };
};

export const getWeeklyAssistantPay = (
  scheduledJobs: ReadonlyArray<{ job: Job; scheduledAt: number }>,
  driversById: ReadonlyMap<string, DriverIdentity>,
  startMs: number,
  endMs: number,
) => {
  const summary = { total: 0, standardCount: 0, juanCount: 0, longDistanceCount: 0, pendingCount: 0, completedCount: 0 };
  for (const { job, scheduledAt } of scheduledJobs) {
    if (!Number.isFinite(scheduledAt) || scheduledAt < startMs || scheduledAt >= endMs) continue;
    const pay = getCompletedAssistantPay(job, job.driverId ? driversById.get(job.driverId) : null);
    if (pay.kind === 'excluded') continue;
    summary.completedCount += 1;
    if (pay.kind === 'pending') { summary.pendingCount += 1; continue; }
    summary[`${pay.kind}Count`] += 1;
    summary.total += pay.amount ?? 0;
  }
  summary.total = money(summary.total);
  return summary;
};
