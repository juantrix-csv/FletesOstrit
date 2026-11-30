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
