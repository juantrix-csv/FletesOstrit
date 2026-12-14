import type { Driver, DriverLocation, DriverUnavailability, Job, Lead, LocationData, Vehicle } from './types';
import type { AssistantPaySettings } from './assistantPay';
import { invalidateCachedQueries, setCachedQueryData, updateMatchingCachedQueries } from './queryCache';

const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1';
export type AdvertisingMonthlyCosts = Record<string, number>;

type ApiActivitySnapshot = {
  pendingRequests: number;
  pendingMutations: number;
};

type RequestMeta = {
  blockUi?: boolean;
};

const activityListeners = new Set<() => void>();
const inflightMutations = new Map<string, Promise<unknown>>();
let activitySnapshot: ApiActivitySnapshot = {
  pendingRequests: 0,
  pendingMutations: 0,
};

const notifyActivity = () => {
  activityListeners.forEach((listener) => listener());
};

const updateActivity = (delta: 1 | -1, trackBlockingMutation: boolean) => {
  activitySnapshot = {
    pendingRequests: Math.max(0, activitySnapshot.pendingRequests + delta),
    pendingMutations: Math.max(0, activitySnapshot.pendingMutations + (trackBlockingMutation ? delta : 0)),
  };
  notifyActivity();
};

const toMutationKey = (path: string, options?: RequestInit) => {
  const method = (options?.method ?? 'GET').toUpperCase();
  return `${method}:${path}:${options?.body ?? ''}`;
};

const runRequest = async <T>(path: string, options?: RequestInit, meta?: RequestMeta): Promise<T> => {
  const method = (options?.method ?? 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD';
  const trackBlockingMutation = isMutation && meta?.blockUi !== false;
  const mutationKey = isMutation ? toMutationKey(path, options) : null;
  if (mutationKey) {
    const existing = inflightMutations.get(mutationKey) as Promise<T> | undefined;
    if (existing) return existing;
  }

  const request = (async () => {
    updateActivity(1, trackBlockingMutation);
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      if (res.status === 204) {
        return undefined as T;
      }
      return res.json() as Promise<T>;
    } finally {
      updateActivity(-1, trackBlockingMutation);
      if (mutationKey) {
        inflightMutations.delete(mutationKey);
      }
    }
  })();

  if (mutationKey) {
    inflightMutations.set(mutationKey, request);
  }

  return request;
};

const fetchJson = async <T>(path: string, options?: RequestInit, meta?: RequestMeta): Promise<T> => runRequest<T>(path, options, meta);

const fetchBlob = async (path: string, options?: RequestInit, meta?: RequestMeta) => {
  const method = (options?.method ?? 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD';
  const trackBlockingMutation = isMutation && meta?.blockUi !== false;
  updateActivity(1, trackBlockingMutation);
  try {
    const res = await fetch(`${API_BASE}${path}`, options);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }
    return res.blob();
  } finally {
    updateActivity(-1, trackBlockingMutation);
  }
};

const toQueryString = (opts?: { driverId?: string; driverCode?: string }) => {
  const params = new URLSearchParams();
  if (opts?.driverId) params.set('driverId', opts.driverId);
  if (opts?.driverCode) params.set('driverCode', opts.driverCode);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

const patchJobInList = (jobs: Job[], updatedJob: Job, cacheKey: string) => {
  const queryString = cacheKey.includes('?') ? cacheKey.slice(cacheKey.indexOf('?') + 1) : '';
  const params = new URLSearchParams(queryString);
  const driverId = params.get('driverId');
  const driverCode = params.get('driverCode');
  if (driverCode) {
    return jobs;
  }

  const shouldInclude = !driverId || updatedJob.driverId === driverId;
  const withoutJob = jobs.filter((job) => job.id !== updatedJob.id);
  if (!shouldInclude) return withoutJob;
  const previousIndex = jobs.findIndex((job) => job.id === updatedJob.id);
  if (previousIndex === -1) return [updatedJob, ...withoutJob];
  const next = [...withoutJob];
  next.splice(previousIndex, 0, updatedJob);
  return next;
};

const removeJobFromList = (jobs: Job[], removedJobId: string) => jobs.filter((job) => job.id !== removedJobId);

const invalidateJobHistoryDownload = () => {
  invalidateCachedQueries((key) => key.startsWith('jobs-history:'));
};

const syncUpdatedJobCaches = (job: Job) => {
  updateMatchingCachedQueries<Job[]>(
    (key) => key.startsWith('jobs:list'),
    (jobs, cacheKey) => patchJobInList(jobs, job, cacheKey),
  );
  updateMatchingCachedQueries<Job>(
    (key) => key === `job:detail:${job.id}` || key.startsWith(`job:detail:${job.id}?`),
    () => job,
  );
  invalidateJobHistoryDownload();
};

const syncDeletedJobCaches = (jobId: string) => {
  updateMatchingCachedQueries<Job[]>(
    (key) => key.startsWith('jobs:list'),
    (jobs) => removeJobFromList(jobs, jobId),
  );
  invalidateCachedQueries((key) => key === `job:detail:${jobId}` || key.startsWith(`job:detail:${jobId}?`));
  invalidateJobHistoryDownload();
};

const invalidateDriverCaches = () => {
  invalidateCachedQueries((key) => key.startsWith('drivers:list') || key.startsWith('driver:code:'));
};

const invalidateVehicleCaches = () => {
  invalidateCachedQueries((key) => key.startsWith('vehicles:list'));
};

const invalidateJobCaches = () => {
  invalidateCachedQueries((key) => key.startsWith('jobs:list') || key.startsWith('job:detail:'));
};

const syncUpdatedLeadCaches = (lead: Lead) => {
  updateMatchingCachedQueries<Lead[]>(
    (key) => key.startsWith('leads:list'),
    (leads) => {
      const withoutLead = leads.filter((item) => item.id !== lead.id);
      const previousIndex = leads.findIndex((item) => item.id === lead.id);
      if (previousIndex === -1) return [lead, ...withoutLead];
      const next = [...withoutLead];
      next.splice(previousIndex, 0, lead);
      return next;
    },
  );
};

const syncDeletedLeadCaches = (leadId: string) => {
  updateMatchingCachedQueries<Lead[]>(
    (key) => key.startsWith('leads:list'),
    (leads) => leads.filter((lead) => lead.id !== leadId),
  );
};

const patchLocationInList = (locations: DriverLocation[], updatedLocation: DriverLocation) => {
  const withoutCurrent = locations.filter((location) => location.driverId !== updatedLocation.driverId);
  return [updatedLocation, ...withoutCurrent].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
};

export const subscribeApiActivity = (listener: () => void) => {
  activityListeners.add(listener);
  return () => {
    activityListeners.delete(listener);
  };
};

export const getApiActivitySnapshot = () => activitySnapshot;

export const jobsListQueryKey = (opts?: { driverId?: string; driverCode?: string }) => `jobs:list${toQueryString(opts)}`;
export const jobDetailQueryKey = (id: string, opts?: { driverId?: string; driverCode?: string }) => `job:detail:${id}${toQueryString(opts)}`;
export const driversListQueryKey = () => 'drivers:list';
export const driverByCodeQueryKey = (code: string) => `driver:code:${code.trim().toUpperCase()}`;
export const vehiclesListQueryKey = () => 'vehicles:list';
export const driverLocationsListQueryKey = () => 'driver-locations:list';
export const operationsBaseLocationQueryKey = () => 'settings:operations-base-location';
export const leadsListQueryKey = () => 'leads:list';
export const assistantPaySettingsQueryKey = () => 'settings:assistant-pay';

export const listJobs = (opts?: { driverId?: string; driverCode?: string }) => {
  const qs = toQueryString(opts);
  return fetchJson<Job[]>(`/jobs${qs}`);
};

export const getJob = (id: string, opts?: { driverId?: string; driverCode?: string }) => {
  const qs = toQueryString(opts);
  return fetchJson<Job>(`/jobs/${id}${qs}`);
};

export const createJob = async (job: Job) => {
  const created = await fetchJson<Job>('/jobs', { method: 'POST', body: JSON.stringify(job) });
  invalidateCachedQueries((key) => key.startsWith('jobs:list'));
  invalidateJobHistoryDownload();
  return created;
};

export const updateJob = async (id: string, patch: Partial<Job>) => {
  const updated = await fetchJson<Job>(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  syncUpdatedJobCaches(updated);
  return updated;
};

export const deleteJob = async (id: string) => {
  await runRequest<void>(`/jobs/${id}`, { method: 'DELETE' });
  syncDeletedJobCaches(id);
};

export const listDrivers = () => fetchJson<Driver[]>('/drivers');

export const getDriverByCode = (code: string) => {
  const normalized = code.trim().toUpperCase();
  return fetchJson<Driver>(`/drivers?code=${encodeURIComponent(normalized)}`);
};

export const createDriver = async (driver: Driver) => {
  const created = await fetchJson<Driver>('/drivers', { method: 'POST', body: JSON.stringify(driver) });
  invalidateDriverCaches();
  return created;
};

export const updateDriver = async (id: string, patch: Partial<Driver>) => {
  const isDebtSettlement = Object.keys(patch).every((key) => (
    key === 'ownerDebtSettledAmount' || key === 'ownerDebtSettledAt'
  ));
  const updated = await fetchJson<Driver>(
    `/drivers/${id}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
    isDebtSettlement ? { blockUi: false } : undefined,
  );
  invalidateDriverCaches();
  invalidateCachedQueries((key) => key.startsWith('jobs:list'));
  return updated;
};

export const deleteDriver = async (id: string) => {
  await runRequest<void>(`/drivers/${id}`, { method: 'DELETE' });
  invalidateDriverCaches();
  invalidateCachedQueries((key) => key.startsWith('jobs:list'));
};

export const driverUnavailabilityListQueryKey = () => 'driver-unavailability:list';

export const listDriverUnavailability = (driverId?: string) => {
  const query = driverId ? `?driverId=${encodeURIComponent(driverId)}` : '';
  return fetchJson<DriverUnavailability[]>(`/driver-unavailability${query}`);
};

export const createDriverUnavailability = async (slot: {
  driverId: string;
  date: string;
  startTime: string;
  endTime: string;
}) => {
  const created = await fetchJson<DriverUnavailability>(
    '/driver-unavailability',
    { method: 'POST', body: JSON.stringify(slot) },
  );
  invalidateCachedQueries((key) => key === driverUnavailabilityListQueryKey());
  return created;
};

export const deleteDriverUnavailability = async (id: string) => {
  await runRequest<void>(`/driver-unavailability/${id}`, { method: 'DELETE' });
  invalidateCachedQueries((key) => key === driverUnavailabilityListQueryKey());
};

export const listVehicles = () => fetchJson<Vehicle[]>('/vehicles');

export const createVehicle = async (vehicle: Vehicle) => {
  const created = await fetchJson<Vehicle>('/vehicles', { method: 'POST', body: JSON.stringify(vehicle) });
  invalidateVehicleCaches();
  invalidateJobCaches();
  return created;
};

export const updateVehicle = async (id: string, patch: Partial<Vehicle>) => {
  const updated = await fetchJson<Vehicle>(`/vehicles/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  invalidateVehicleCaches();
  invalidateJobCaches();
  return updated;
};

export const deleteVehicle = async (id: string) => {
  await runRequest<void>(`/vehicles/${id}`, { method: 'DELETE' });
  invalidateVehicleCaches();
  invalidateDriverCaches();
  invalidateJobCaches();
};

export const listLeads = () => fetchJson<Lead[]>('/leads');

export const createLead = async (lead: Lead) => {
  const created = await fetchJson<Lead>('/leads', { method: 'POST', body: JSON.stringify(lead) });
  invalidateCachedQueries((key) => key.startsWith('leads:list'));
  return created;
};

export const updateLead = async (id: string, patch: Partial<Lead> & { historyNote?: string | null }) => {
  const updated = await fetchJson<Lead>(`/leads/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  syncUpdatedLeadCaches(updated);
  return updated;
};

export const deleteLead = async (id: string) => {
  await runRequest<void>(`/leads/${id}`, { method: 'DELETE' });
  syncDeletedLeadCaches(id);
};

export const listDriverLocations = () => fetchJson<DriverLocation[]>('/driver-locations');

export const updateDriverLocation = async (payload: Omit<DriverLocation, 'updatedAt'> & { driverCode?: string }) => {
  const updated = await fetchJson<DriverLocation>(
    '/driver-locations',
    { method: 'POST', body: JSON.stringify(payload) },
    { blockUi: false },
  );
  updateMatchingCachedQueries<DriverLocation[]>(
    (key) => key.startsWith('driver-locations:list'),
    (locations) => patchLocationInList(locations, updated),
  );
  return updated;
};

export const getHourlyRate = () => fetchJson<{ hourlyRate: number | null }>('/settings/hourly-rate');

export const setHourlyRate = (hourlyRate: number | null) =>
  fetchJson<{ hourlyRate: number | null }>('/settings/hourly-rate', {
    method: 'PUT',
    body: JSON.stringify({ hourlyRate }),
  });

export const getHelperHourlyRate = () => fetchJson<{ hourlyRate: number | null }>('/settings/helper-hourly-rate');

export const setHelperHourlyRate = (hourlyRate: number | null) =>
  fetchJson<{ hourlyRate: number | null }>('/settings/helper-hourly-rate', {
    method: 'PUT',
    body: JSON.stringify({ hourlyRate }),
  });

export const getOwnerVehicleDriverShare = () => fetchJson<{ value: number | null }>('/settings/owner-vehicle-driver-share');

export const setOwnerVehicleDriverShare = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/owner-vehicle-driver-share', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getDriverVehicleDriverShare = () => fetchJson<{ value: number | null }>('/settings/driver-vehicle-driver-share');

export const setDriverVehicleDriverShare = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/driver-vehicle-driver-share', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getDriverVehicleCompanyHourlyMargin = () => fetchJson<{ value: number | null }>('/settings/driver-vehicle-company-hourly-margin');

export const setDriverVehicleCompanyHourlyMargin = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/driver-vehicle-company-hourly-margin', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getAssistantPaySettings = async (): Promise<AssistantPaySettings> => {
  const [juan, otherDriver, longDistance] = await Promise.all([
    fetchJson<{ value: number | null }>('/settings/assistant-juan-job-pay'),
    fetchJson<{ value: number | null }>('/settings/assistant-other-driver-job-pay'),
    fetchJson<{ value: number | null }>('/settings/assistant-long-distance-rate'),
  ]);
  return {
    juanJobPay: juan.value,
    otherDriverJobPay: otherDriver.value,
    longDistanceRate: longDistance.value,
  };
};

const setAssistantNumericSetting = async (path: string, value: number | null) => {
  const saved = await fetchJson<{ value: number | null }>(path, { method: 'PUT', body: JSON.stringify({ value }) });
  invalidateCachedQueries((key) => key === assistantPaySettingsQueryKey());
  return saved;
};

export const setAssistantJuanJobPay = (value: number | null) => setAssistantNumericSetting('/settings/assistant-juan-job-pay', value);
export const setAssistantOtherDriverJobPay = (value: number | null) => setAssistantNumericSetting('/settings/assistant-other-driver-job-pay', value);
export const setAssistantLongDistanceRate = (value: number | null) => setAssistantNumericSetting('/settings/assistant-long-distance-rate', value);

export const getFixedMonthlyCost = () => fetchJson<{ value: number | null }>('/settings/fixed-monthly-cost');

export const setFixedMonthlyCost = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/fixed-monthly-cost', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getAdvertisingMonthlyCost = () => fetchJson<{ value: number | null }>('/settings/advertising-monthly-cost');

export const setAdvertisingMonthlyCost = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/advertising-monthly-cost', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getAdvertisingMonthlyCosts = () => fetchJson<{ costs: AdvertisingMonthlyCosts }>('/settings/advertising-monthly-costs');

export const setAdvertisingMonthlyCosts = (costs: AdvertisingMonthlyCosts) =>
  fetchJson<{ costs: AdvertisingMonthlyCosts }>('/settings/advertising-monthly-costs', {
    method: 'PUT',
    body: JSON.stringify({ costs }),
  });

export const getTripCostPerHour = () => fetchJson<{ value: number | null }>('/settings/trip-cost-per-hour');

export const setTripCostPerHour = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/trip-cost-per-hour', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getTripCostPerKm = () => fetchJson<{ value: number | null }>('/settings/trip-cost-per-km');

export const setTripCostPerKm = (value: number | null) =>
  fetchJson<{ value: number | null }>('/settings/trip-cost-per-km', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getOperationsBaseLocation = () =>
  fetchJson<{ location: LocationData | null }>('/settings/operations-base-location');

export const setOperationsBaseLocation = async (location: LocationData | null) => {
  const saved = await fetchJson<{ location: LocationData | null }>('/settings/operations-base-location', {
    method: 'PUT',
    body: JSON.stringify({ location }),
  });
  setCachedQueryData(operationsBaseLocationQueryKey(), saved);
  return saved;
};

export const downloadJobsHistory = async () => {
  return fetchBlob('/jobs/history/export');
};
