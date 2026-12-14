import { describe, expect, it } from 'vitest';
import type { Job } from './types';
import { getAssistantBilledHours, getCompletedAssistantPay, getWeeklyAssistantPay } from './assistantPay';

const juan = { name: 'Juan', code: '6666' };
const external = { name: 'Valentín', code: '7743' };
const completed = { status: 'DONE', isLongDistance: false, timestamps: {} } as Job;

describe('assistant payment', () => {
  it('uses 4.5% of the fixed kilometer price without helper charges', () => {
    const job = { ...completed, isLongDistance: true, manualPrice: 350000, chargedAmount: 395000, helpersCount: 1 };
    expect(getCompletedAssistantPay(job, external)).toEqual({ kind: 'longDistance', amount: 15750 });
  });

  it('marks a legacy long-distance job without fixed price as pending', () => {
    const job = { ...completed, isLongDistance: true, chargedAmount: 352000, helpersCount: 2 };
    expect(getCompletedAssistantPay(job, external)).toEqual({ kind: 'pending', amount: null });
    expect(getCompletedAssistantPay({ ...job, manualPrice: 0 }, external)).toEqual({ kind: 'pending', amount: null });
  });

  it('uses billed hours and prioritizes a valid correction for Juan', () => {
    const job = { ...completed, hourlyBilledHours: 2.5, billedHoursOverride: 3 };
    expect(getAssistantBilledHours(job)).toBe(3);
    expect(getCompletedAssistantPay(job, juan)).toEqual({ kind: 'juan', amount: 8000 });
    expect(getCompletedAssistantPay({ ...job, billedHoursOverride: null }, juan)).toEqual({ kind: 'standard', amount: 4000 });
  });

  it('pays a standard completed trip and excludes an unfinished trip', () => {
    expect(getCompletedAssistantPay(completed, external)).toEqual({ kind: 'standard', amount: 4000 });
    expect(getCompletedAssistantPay({ ...completed, status: 'PENDING' }, external)).toEqual({ kind: 'excluded', amount: 0 });
  });

  it('uses separately configured Juan, other-driver, and long-distance amounts', () => {
    const settings = { juanJobPay: 6000, otherDriverJobPay: 5000, longDistanceRate: 0.06 };
    expect(getCompletedAssistantPay({ ...completed, hourlyBilledHours: 1 }, juan, settings)).toEqual({ kind: 'juan', amount: 6000 });
    expect(getCompletedAssistantPay({ ...completed, hourlyBilledHours: 4 }, juan, settings)).toEqual({ kind: 'juan', amount: 6000 });
    expect(getCompletedAssistantPay(completed, external, settings)).toEqual({ kind: 'standard', amount: 5000 });
    expect(getCompletedAssistantPay({ ...completed, isLongDistance: true, manualPrice: 100000, chargedAmount: 140000 }, external, settings)).toEqual({ kind: 'longDistance', amount: 6000 });
  });

  it('keeps the prior Juan tier until a Juan value is configured', () => {
    expect(getCompletedAssistantPay({ ...completed, hourlyBilledHours: 2 }, juan)).toEqual({ kind: 'standard', amount: 4000 });
    expect(getCompletedAssistantPay({ ...completed, hourlyBilledHours: 3 }, juan)).toEqual({ kind: 'juan', amount: 8000 });
  });

  it('reports separately configured categories in the weekly total', () => {
    const monday = new Date(2026, 10, 23).getTime();
    const settings = { juanJobPay: 6000, otherDriverJobPay: 5000, longDistanceRate: 0.06 };
    const jobs = [
      { job: { ...completed, driverId: 'juan', hourlyBilledHours: 1 }, scheduledAt: monday },
      { job: { ...completed, driverId: 'other' }, scheduledAt: monday },
      { job: { ...completed, driverId: 'other', isLongDistance: true, manualPrice: 100000 }, scheduledAt: monday },
    ];
    expect(getWeeklyAssistantPay(jobs, new Map([['juan', juan], ['other', external]]), monday, monday + 7 * 86400000, settings)).toMatchObject({
      total: 17000, configuredJuanCount: 1, otherDriverCount: 1, longDistanceCount: 1, pendingCount: 0,
    });
  });

  it('groups completed trips by scheduled week and reports missing prices', () => {
    const monday = new Date(2026, 10, 23).getTime();
    const nextMonday = new Date(2026, 10, 30).getTime();
    const jobs = [
      { job: { ...completed, driverId: 'external' }, scheduledAt: monday },
      { job: { ...completed, driverId: 'external', isLongDistance: true, manualPrice: 100000 }, scheduledAt: monday + 86400000 },
      { job: { ...completed, driverId: 'external', isLongDistance: true }, scheduledAt: monday + 2 * 86400000 },
      { job: { ...completed, driverId: 'external' }, scheduledAt: nextMonday },
    ];
    expect(getWeeklyAssistantPay(jobs, new Map([['external', external]]), monday, nextMonday)).toMatchObject({
      total: 8500, standardCount: 1, longDistanceCount: 1, pendingCount: 1, completedCount: 3,
    });
  });
});
