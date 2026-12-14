import type { Job } from './types';
import { getBilledHoursFromDurationMs } from './billing';
import { getJobDurationMs, isJuanDriver } from './jobPricing';

type DriverIdentity = NonNullable<Parameters<typeof isJuanDriver>[0]>;
type PayKind = 'standard' | 'juan' | 'longDistance' | 'pending' | 'excluded';
export type AssistantPaySettings = {
  juanJobPay: number | null;
  otherDriverJobPay: number | null;
  longDistanceRate: number | null;
};
export const DEFAULT_ASSISTANT_PAY_SETTINGS: AssistantPaySettings = {
  juanJobPay: null,
  otherDriverJobPay: null,
  longDistanceRate: null,
};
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
  settings: AssistantPaySettings = DEFAULT_ASSISTANT_PAY_SETTINGS,
): { kind: PayKind; amount: number | null } => {
  if (job.status !== 'DONE') return { kind: 'excluded', amount: 0 };
  if (job.isLongDistance) {
    // The assistant's commission is on the fixed kilometer price, excluding helpers.
    return positive(job.manualPrice)
      ? { kind: 'longDistance', amount: money(job.manualPrice * (settings.longDistanceRate ?? 0.045)) }
      : { kind: 'pending', amount: null };
  }
  if (!driver) return { kind: 'pending', amount: null };
  if (!isJuanDriver(driver)) return { kind: 'standard', amount: settings.otherDriverJobPay ?? 4000 };
  if (settings.juanJobPay != null) return { kind: 'juan', amount: settings.juanJobPay };
  const hours = getAssistantBilledHours(job);
  if (hours == null) return { kind: 'pending', amount: null };
  return hours >= 3 ? { kind: 'juan', amount: 8000 } : { kind: 'standard', amount: 4000 };
};

export const getWeeklyAssistantPay = (
  scheduledJobs: ReadonlyArray<{ job: Job; scheduledAt: number }>,
  driversById: ReadonlyMap<string, DriverIdentity>,
  startMs: number,
  endMs: number,
  settings: AssistantPaySettings = DEFAULT_ASSISTANT_PAY_SETTINGS,
) => {
  const summary = { total: 0, standardCount: 0, juanCount: 0, longDistanceCount: 0, pendingCount: 0, completedCount: 0, otherDriverCount: 0, juanShortCount: 0, juanLongCount: 0, configuredJuanCount: 0 };
  for (const { job, scheduledAt } of scheduledJobs) {
    if (!Number.isFinite(scheduledAt) || scheduledAt < startMs || scheduledAt >= endMs) continue;
    const driver = job.driverId ? driversById.get(job.driverId) : null;
    const pay = getCompletedAssistantPay(job, driver, settings);
    if (pay.kind === 'excluded') continue;
    summary.completedCount += 1;
    if (pay.kind === 'pending') { summary.pendingCount += 1; continue; }
    summary[`${pay.kind}Count`] += 1;
    if (pay.kind === 'standard') {
      if (isJuanDriver(driver)) summary.juanShortCount += 1;
      else summary.otherDriverCount += 1;
    } else if (pay.kind === 'juan') {
      if (settings.juanJobPay != null) summary.configuredJuanCount += 1;
      else summary.juanLongCount += 1;
    }
    summary.total += pay.amount ?? 0;
  }
  summary.total = money(summary.total);
  return summary;
};

export const formatAssistantPayBreakdown = (
  summary: ReturnType<typeof getWeeklyAssistantPay>,
  settings: AssistantPaySettings = DEFAULT_ASSISTANT_PAY_SETTINGS,
) => {
  const currency = (amount: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(amount);
  const parts = [`${summary.otherDriverCount} de otros choferes × ${currency(settings.otherDriverJobPay ?? 4000)}`];
  if (settings.juanJobPay != null) {
    parts.push(`${summary.configuredJuanCount} de Juan × ${currency(settings.juanJobPay)}`);
  } else {
    parts.push(`${summary.juanShortCount} de Juan < 3 h × $4.000`);
    parts.push(`${summary.juanLongCount} de Juan ≥ 3 h × $8.000`);
  }
  const rate = ((settings.longDistanceRate ?? 0.045) * 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  parts.push(`${summary.longDistanceCount} de larga distancia al ${rate}% del precio fijo por km`);
  return parts.join(' · ');
};
