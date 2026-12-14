import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import toast from 'react-hot-toast';
import { Flag, MapPin, MoreVertical, UserRound } from 'lucide-react';
import AddressAutocomplete from '../components/AddressAutocomplete';
import MapLocationPicker from '../components/MapLocationPicker';
import DriversOverviewMap from '../components/DriversOverviewMap';
import DriverRouteMap from '../components/DriverRouteMap';
import JobRoutePreviewMap from '../components/JobRoutePreviewMap';
import LocationAccessFields from '../components/LocationAccessFields';
import AdminLeads from '../components/AdminLeads';
import AssistantPaySettingsPanel from '../components/AssistantPaySettingsPanel';
import type { Driver, DriverLocation, DriverUnavailability, Job, JobPaymentMethod, JobStatus, LocationData, Vehicle, VehicleOwnershipType } from '../lib/types';
import {
  createDriver,
  createDriverUnavailability,
  createJob,
  createVehicle,
  deleteDriver,
  deleteDriverUnavailability,
  deleteJob,
  deleteVehicle,
  downloadJobsHistory,
  driverLocationsListQueryKey,
  driversListQueryKey,
  getAdvertisingMonthlyCost,
  getAdvertisingMonthlyCosts,
  getFixedMonthlyCost,
  getHelperHourlyRate,
  getHourlyRate,
  getDriverVehicleDriverShare,
  jobsListQueryKey,
  getOwnerVehicleDriverShare,
  getOperationsBaseLocation,
  getTripCostPerHour,
  getTripCostPerKm,
  listDriverLocations,
  listDriverUnavailability,
  listDrivers,
  listJobs,
  listVehicles,
  setAdvertisingMonthlyCost,
  setAdvertisingMonthlyCosts,
  setFixedMonthlyCost,
  setDriverVehicleDriverShare,
  setHelperHourlyRate,
  setHourlyRate,
  setOwnerVehicleDriverShare,
  setOperationsBaseLocation as saveOperationsBaseLocation,
  setTripCostPerHour,
  setTripCostPerKm,
  updateDriver,
  updateVehicle,
  updateJob,
  vehiclesListQueryKey,
} from '../lib/api';
import type { AdvertisingMonthlyCosts } from '../lib/api';
import { calculateDistance, cn, formatDuration, getScheduledAtMs } from '../lib/utils';
import { getDriverColors } from '../lib/driverColors';
import { reorderList } from '../lib/reorder';
import { getAdminSession } from '../lib/adminSession';
import { canAccessAdminTab } from '../lib/adminAccess';
import { getCachedQueryEntry, refreshCachedQuery, subscribeCachedQuery } from '../lib/queryCache';
import { getRouteEstimate } from '../lib/routeEstimate';
import { getBilledHoursFromDurationMs, getBilledHoursFromMinutes } from '../lib/billing';
import { getCompletedCalendarOwnerShare } from '../lib/calendarPricing';
import { formatAssistantPayBreakdown, getWeeklyAssistantPay } from '../lib/assistantPay';
import { useAssistantPaySettings } from '../hooks/useAssistantPaySettings';
import { formatJobAccessSummary, formatLocationAccess, normalizeLocationAccess } from '../lib/locationAccess';
import {
  fetchWeatherForecast,
  formatWeatherSummary,
  getCachedWeather,
  getForecastForDate,
  type WeatherForecast,
} from '../lib/weather';

const buildDriverCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const currencyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const formatCurrencyTick = (value: number) => currencyFormatter.format(Math.round(value)).replace(/\u00A0/g, ' ');
const percentFormatter = new Intl.NumberFormat('es-AR', { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 1 });
const decimalFormatter = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const monthFormatter = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' });
const monthShortFormatter = new Intl.DateTimeFormat('es-AR', { month: 'short' });
const dayFormatter = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: '2-digit', month: 'short' });
const dayLongFormatter = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' });
const calendarStartHour = 6;
const calendarEndHour = 22;
const calendarHourHeight = 56;
const calendarHours = Array.from({ length: calendarEndHour - calendarStartHour }, (_, index) => calendarStartHour + index);
const expensePieColors = ['#2563eb', '#059669', '#7c3aed', '#f59e0b', '#475569', '#e11d48', '#0891b2'];
const describePieSlice = (startRatio: number, endRatio: number) => {
  const cx = 50;
  const cy = 50;
  const radius = 42;
  const startAngle = startRatio * Math.PI * 2 - Math.PI / 2;
  const endAngle = endRatio * Math.PI * 2 - Math.PI / 2;
  const startX = cx + radius * Math.cos(startAngle);
  const startY = cy + radius * Math.sin(startAngle);
  const endX = cx + radius * Math.cos(endAngle);
  const endY = cy + radius * Math.sin(endAngle);
  const largeArcFlag = endRatio - startRatio > 0.5 ? 1 : 0;
  return [
    `M ${cx} ${cy}`,
    `L ${startX} ${startY}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${endX} ${endY}`,
    'Z',
  ].join(' ');
};
const vehicleSizeLabels: Record<'chico' | 'mediano' | 'grande', string> = {
  chico: 'Chico',
  mediano: 'Mediano',
  grande: 'Grande',
};
const vehicleOwnershipLabels: Record<VehicleOwnershipType, string> = {
  owner: 'Del dueno',
  driver: 'Del chofer',
};
const OWNER_ACCOUNT_DRIVER_CODE = '6666';
const DRIVER_OWNED_VEHICLE_COMPANY_HOURLY_MARGIN = 10000;
const SCHEDULING_ASSISTANT_COST_PER_JOB = 4000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
const startOfWeek = (date: Date) => {
  const base = startOfDay(date);
  const weekday = base.getDay();
  const diff = (weekday + 6) % 7;
  return addDays(base, -diff);
};
const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const buildDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const buildMonthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const buildRecentMonthOptions = (date: Date, count: number) => (
  Array.from({ length: count }, (_, index) => {
    const monthDate = new Date(date.getFullYear(), date.getMonth() - (count - 1 - index), 1);
    return {
      key: buildMonthKey(monthDate),
      label: monthFormatter.format(monthDate),
    };
  })
);
const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const isSameMonth = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
const getDayOverlapRange = (start: Date, end: Date, day: Date) => {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const rangeStart = start > dayStart ? start : dayStart;
  const rangeEnd = end < dayEnd ? end : dayEnd;
  if (rangeEnd <= rangeStart) return null;
  return { rangeStart, rangeEnd };
};
const getHourSlotsForDay = (start: Date, end: Date, day: Date) => {
  const overlap = getDayOverlapRange(start, end, day);
  if (!overlap) return [];
  const slots: number[] = [];
  let cursor = new Date(overlap.rangeStart);
  cursor.setMinutes(0, 0, 0);
  while (cursor < overlap.rangeEnd) {
    slots.push(cursor.getHours());
    cursor = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate(),
      cursor.getHours() + 1,
      0,
      0,
      0,
    );
  }
  return slots;
};

const parseTimeToMinutes = (time: string) => {
  const [hourPart, minutePart] = time.split(':').map(Number);
  return (Number.isFinite(hourPart) ? hourPart : 0) * 60 + (Number.isFinite(minutePart) ? minutePart : 0);
};

const getUnavailabilityTop = (startTime: string) => {
  const minutes = parseTimeToMinutes(startTime) - calendarStartHour * 60;
  return Math.max(0, (minutes / 60) * calendarHourHeight);
};

const getUnavailabilityHeight = (startTime: string, endTime: string) => {
  const startMinutes = parseTimeToMinutes(startTime);
  const endMinutes = parseTimeToMinutes(endTime);
  return Math.max(calendarHourHeight * 0.5, ((endMinutes - startMinutes) / 60) * calendarHourHeight);
};
const formatJobRangeForDay = (start: Date, end: Date, day: Date) => {
  const overlap = getDayOverlapRange(start, end, day);
  if (!overlap) return '';
  return `${timeFormatter.format(overlap.rangeStart)}-${timeFormatter.format(overlap.rangeEnd)}`;
};
const clampNumber = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const getEventBlockStyle = (start: Date, end: Date, day: Date) => {
  const overlap = getDayOverlapRange(start, end, day);
  if (!overlap) return null;
  const dayStart = startOfDay(day);
  const startMinutes = (overlap.rangeStart.getTime() - dayStart.getTime()) / 60000;
  const endMinutes = (overlap.rangeEnd.getTime() - dayStart.getTime()) / 60000;
  const minMinutes = calendarStartHour * 60;
  const maxMinutes = calendarEndHour * 60;
  const clampedStart = clampNumber(startMinutes, minMinutes, maxMinutes);
  const clampedEnd = clampNumber(endMinutes, minMinutes, maxMinutes);
  if (clampedEnd <= clampedStart) return null;
  const top = ((clampedStart - minMinutes) / 60) * calendarHourHeight;
  const height = Math.max(24, ((clampedEnd - clampedStart) / 60) * calendarHourHeight);
  return { top, height };
};
const calendarEventGutter = 4;
const buildDayLayout = (items: CalendarJob[], day: Date) => {
  const layout = new Map<string, { column: number; columns: number }>();
  const events = items
    .map((item) => {
      const overlap = getDayOverlapRange(item.start, item.end, day);
      if (!overlap) return null;
      return {
        key: item.job.id,
        startMs: overlap.rangeStart.getTime(),
        endMs: overlap.rangeEnd.getTime(),
      };
    })
    .filter((event): event is { key: string; startMs: number; endMs: number } => event != null)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  let group: typeof events = [];
  let groupEnd = Number.NEGATIVE_INFINITY;
  const flushGroup = () => {
    if (group.length === 0) return;
    const columnEnds: number[] = [];
    group.forEach((event) => {
      let columnIndex = columnEnds.findIndex((end) => event.startMs >= end);
      if (columnIndex === -1) {
        columnIndex = columnEnds.length;
        columnEnds.push(event.endMs);
      } else {
        columnEnds[columnIndex] = event.endMs;
      }
      layout.set(event.key, { column: columnIndex, columns: 1 });
    });
    const columns = columnEnds.length;
    group.forEach((event) => {
      const entry = layout.get(event.key);
      if (entry) entry.columns = columns;
    });
    group = [];
  };
  events.forEach((event) => {
    if (group.length === 0) {
      group = [event];
      groupEnd = event.endMs;
      return;
    }
    if (event.startMs < groupEnd) {
      group.push(event);
      groupEnd = Math.max(groupEnd, event.endMs);
      return;
    }
    flushGroup();
    group = [event];
    groupEnd = event.endMs;
  });
  flushGroup();
  return layout;
};
const getEventColumnStyle = (layoutEntry?: { column: number; columns: number }) => {
  const column = layoutEntry?.column ?? 0;
  const columns = layoutEntry?.columns ?? 1;
  const gutter = columns > 2 ? 2 : calendarEventGutter;
  const columnWidth = 100 / columns;
  const left = columnWidth * column;
  const right = columnWidth * (columns - column - 1);
  const leftValue = `calc(${left}% + ${gutter}px)`;
  const rightValue = `calc(${right}% + ${gutter}px)`;
  const expandsFromRight = column >= columns / 2;
  const hoverAvailableWidth = expandsFromRight
    ? `calc(100% - (${rightValue}) - ${gutter}px)`
    : `calc(100% - (${leftValue}) - ${gutter}px)`;
  return {
    left: leftValue,
    right: rightValue,
    '--calendar-event-hover-left': expandsFromRight ? 'auto' : leftValue,
    '--calendar-event-hover-right': expandsFromRight ? rightValue : 'auto',
    '--calendar-event-hover-width': `min(260px, ${hoverAvailableWidth})`,
  };
};

const parseHourlyRate = (value: string) => {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
};

const parseMoneyInput = (value: string) => parseHourlyRate(value);
const parseDurationHours = (value: string) => {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
};
const parsePercentageInput = (value: string) => {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return null;
  return parsed;
};
const formatRatioAsPercentInput = (ratio: number) => {
  const percent = ratio * 100;
  if (!Number.isFinite(percent)) return '';
  return percent.toFixed(2).replace(/\.?0+$/, '');
};
const clampRatio = (value: number) => Math.min(1, Math.max(0, value));
const roundMoney = (value: number) => Number(value.toFixed(2));

type PaymentMethodView = JobPaymentMethod | 'unassigned' | 'none';
type PaymentDraft = {
  method: JobPaymentMethod;
  cashAmount: string;
  transferAmount: string;
};
type DurationCorrectionDrafts = Record<string, string>;
type PaymentStatusView = 'paid' | 'pending';

const toStoredMoney = (value?: number | null) => (Number.isFinite(value) ? Number(value) : null);

const getJobCollectedPayment = (job: Job) => {
  const cashAmount = toStoredMoney(job.cashAmount);
  const transferAmount = toStoredMoney(job.transferAmount);
  const hasBreakdown = cashAmount != null || transferAmount != null;
  const chargedAmount = toStoredMoney(job.chargedAmount);
  const cashPositive = cashAmount != null && cashAmount > 0;
  const transferPositive = transferAmount != null && transferAmount > 0;
  let method: PaymentMethodView = 'none';

  if (hasBreakdown) {
    if (cashPositive && transferPositive) method = 'mixed';
    else if (cashPositive) method = 'cash';
    else if (transferPositive) method = 'transfer';
    else if (cashAmount != null && transferAmount != null) method = 'mixed';
    else if (cashAmount != null) method = 'cash';
    else if (transferAmount != null) method = 'transfer';
  } else if (chargedAmount != null) {
    method = 'unassigned';
  }

  return {
    cashAmount,
    transferAmount,
    chargedAmount,
    unassignedAmount: hasBreakdown ? null : chargedAmount,
    total: hasBreakdown ? roundMoney((cashAmount ?? 0) + (transferAmount ?? 0)) : chargedAmount,
    method,
  };
};

const getPaymentMethodLabel = (method: PaymentMethodView) => {
  switch (method) {
    case 'cash':
      return 'Efectivo';
    case 'transfer':
      return 'Transferencia';
    case 'mixed':
      return 'Combinado';
    case 'unassigned':
      return 'Sin definir';
    default:
      return 'Sin cargar';
  }
};

const getPaymentStatusMeta = (payment?: ReturnType<typeof getJobCollectedPayment> | null) => {
  const status: PaymentStatusView = payment?.total != null ? 'paid' : 'pending';
  if (status === 'paid') {
    return {
      status,
      label: 'Cobrado',
      className: 'bg-emerald-100 text-emerald-700',
      helperText: 'El cobro ya quedo registrado y analiticas lo toma automaticamente.',
    };
  }
  return {
    status,
    label: 'Pendiente',
    className: 'bg-amber-100 text-amber-700',
    helperText: 'Todavia no figura como cobrado en analiticas.',
  };
};

const buildPaymentDraft = (job: Job): PaymentDraft => {
  const payment = getJobCollectedPayment(job);
  if (payment.method === 'transfer') {
    return {
      method: 'transfer',
      cashAmount: '',
      transferAmount: payment.transferAmount != null ? String(payment.transferAmount) : '',
    };
  }
  if (payment.method === 'mixed') {
    return {
      method: 'mixed',
      cashAmount: payment.cashAmount != null ? String(payment.cashAmount) : '',
      transferAmount: payment.transferAmount != null ? String(payment.transferAmount) : '',
    };
  }
  return {
    method: 'cash',
    cashAmount: payment.cashAmount != null
      ? String(payment.cashAmount)
      : payment.unassignedAmount != null
        ? String(payment.unassignedAmount)
        : '',
    transferAmount: '',
  };
};

const parseTimestampMs = (value?: string) => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
};

const getJobStartMs = (job: Job) =>
  parseTimestampMs(job.timestamps.startLoadingAt)
  ?? parseTimestampMs(job.timestamps.startJobAt)
  ?? parseTimestampMs(job.timestamps.startTripAt)
  ?? parseTimestampMs(job.timestamps.startUnloadingAt)
  ?? null;

const getJobEndMs = (job: Job) =>
  parseTimestampMs(job.timestamps.endUnloadingAt)
  ?? parseTimestampMs(job.timestamps.endTripAt)
  ?? null;

const formatDurationMs = (ms: number) => {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${minutes} min`;
};

const getBilledHours = (ms: number | null) => {
  return getBilledHoursFromDurationMs(ms);
};

type CalendarJob = {
  job: Job;
  start: Date;
  end: Date;
  scheduledAt: number;
  durationMinutes: number;
};

type AdminTab = 'jobs' | 'leads' | 'drivers' | 'calendar' | 'analytics' | 'settings';
type MapSelectionTarget = 'pickup' | 'dropoff' | 'extra';

interface MapTargetSelectorProps {
  value: MapSelectionTarget;
  onChange: (target: MapSelectionTarget) => void;
  size?: 'xs' | 'sm';
  className?: string;
}

function MapTargetSelector({ value, onChange, size = 'sm', className }: MapTargetSelectorProps) {
  const buttonClassName = size === 'xs' ? 'px-2 py-1 text-[10px]' : 'px-2 py-1 text-xs';

  return (
    <div className={cn('grid w-full gap-2 sm:w-auto sm:grid-cols-3 sm:gap-2 md:flex md:flex-wrap md:items-center', className)}>
      <button
        type="button"
        onClick={() => onChange('pickup')}
        className={cn(
          'rounded border',
          buttonClassName,
          value === 'pickup' ? 'border-green-600 bg-green-600 text-white' : 'bg-white text-gray-600'
        )}
      >
        Origen
      </button>
      <button
        type="button"
        onClick={() => onChange('dropoff')}
        className={cn(
          'rounded border',
          buttonClassName,
          value === 'dropoff' ? 'border-red-600 bg-red-600 text-white' : 'bg-white text-gray-600'
        )}
      >
        Destino
      </button>
      <button
        type="button"
        onClick={() => onChange('extra')}
        className={cn(
          'rounded border',
          buttonClassName,
          value === 'extra' ? 'border-amber-500 bg-amber-500 text-white' : 'bg-white text-gray-600'
        )}
      >
        Parada
      </button>
    </div>
  );
}

const resolveAdminTab = (value?: string | null): AdminTab | null => {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  switch (normalized) {
    case 'jobs':
    case 'job':
    case 'fletes':
      return 'jobs';
    case 'drivers':
    case 'driver':
    case 'conductores':
      return 'drivers';
    case 'leads':
    case 'lead':
      return 'leads';
    case 'calendar':
    case 'calendario':
      return 'calendar';
    case 'analytics':
    case 'analiticas':
    case 'analitica':
      return 'analytics';
    case 'settings':
    case 'config':
    case 'configuracion':
      return 'settings';
    default:
      return null;
  }
};

type EditJobDraft = {
  clientName: string;
  clientPhone: string;
  description: string;
  scheduledDate: string;
  scheduledTime: string;
  estimatedDurationHours: string;
  helpersCount: string;
  driverId: string;
  vehicleId: string;
  isLongDistance: boolean;
  manualPrice: string;
};

const emptyEditDraft: EditJobDraft = {
  clientName: '',
  clientPhone: '',
  description: '',
  scheduledDate: '',
  scheduledTime: '',
  estimatedDurationHours: '',
  helpersCount: '',
  driverId: '',
  vehicleId: '',
  isLongDistance: false,
  manualPrice: '',
};

type NewJobPricePreview =
  | { ready: false; message: string }
  | {
    ready: true;
    mode: 'long-distance';
    total: number;
    distanceKm: number;
    pricePerKm: number;
  }
  | {
    ready: true;
    mode: 'hourly';
    total: number;
    baseAmount: number;
    helpersAmount: number;
    billedHours: number;
    hourlyRate: number;
    distantBaseExtraMinutes: number;
  };

const getEstimatedDurationMinutes = (job: Job) => {
  if (Number.isFinite(job.estimatedDurationMinutes) && (job.estimatedDurationMinutes as number) > 0) {
    return job.estimatedDurationMinutes as number;
  }
  return 60;
};

const formatDurationHours = (minutes?: number | null) => {
  if (!Number.isFinite(minutes) || (minutes as number) <= 0) return '1';
  const hours = (minutes as number) / 60;
  return hours.toFixed(2).replace(/\.?0+$/, '');
};

const isValidLocation = (loc?: LocationData | null) =>
  !!loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng);

const getJobDistanceKm = (job: Job) => {
  if (Number.isFinite(job.distanceKm)) return job.distanceKm as number;
  if (Number.isFinite(job.distanceMeters)) return (job.distanceMeters as number) / 1000;
  const points = [job.pickup, ...(job.extraStops ?? []), job.dropoff].filter(isValidLocation);
  if (points.length < 2) return null;
  let meters = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    meters += calculateDistance(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
  }
  if (!Number.isFinite(meters)) return null;
  return meters / 1000;
};

const getJobPlannedDistanceKm = (job: Job) => {
  if (Number.isFinite(job.distanceKm)) return job.distanceKm as number;
  if (Number.isFinite(job.distanceMeters)) return (job.distanceMeters as number) / 1000;
  const points = [job.pickup, ...(job.extraStops ?? []), job.dropoff].filter(isValidLocation);
  if (points.length >= 2) {
    let meters = 0;
    for (let i = 0; i < points.length - 1; i += 1) {
      meters += calculateDistance(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
    }
    if (Number.isFinite(meters)) return meters / 1000;
  }
  return null;
};

const getStatusBadge = (status: JobStatus) => {
  if (status === 'DONE') {
    return { label: 'Completado', className: 'bg-emerald-100 text-emerald-700' };
  }
  if (status === 'PENDING') {
    return { label: 'Pendiente', className: 'bg-amber-100 text-amber-700' };
  }
  return { label: 'En curso', className: 'bg-blue-100 text-blue-700' };
};

export default function AdminJobs() {
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const [searchParams] = useSearchParams();
  const adminRole = getAdminSession()?.role ?? null;
  const isOwner = adminRole === 'owner';
  const assistantPaySettingsQuery = useAssistantPaySettings(isOwner);
  const canSeeMoney = isOwner;
  const resolvedTab = useMemo<AdminTab>(() => (
    resolveAdminTab(searchParams.get('tab')) ?? resolveAdminTab(section) ?? 'jobs'
  ), [searchParams, section]);
  const tab = useMemo<AdminTab>(() => {
    if (!canAccessAdminTab(adminRole, resolvedTab)) {
      return 'jobs';
    }
    return resolvedTab;
  }, [adminRole, resolvedTab]);
  const jobsCacheKey = jobsListQueryKey();
  const driversCacheKey = driversListQueryKey();
  const vehiclesCacheKey = vehiclesListQueryKey();
  const locationsCacheKey = driverLocationsListQueryKey();
  const jobsCacheEntry = getCachedQueryEntry<Job[]>(jobsCacheKey);
  const driversCacheEntry = getCachedQueryEntry<Driver[]>(driversCacheKey);
  const vehiclesCacheEntry = getCachedQueryEntry<Vehicle[]>(vehiclesCacheKey);
  const locationsCacheEntry = getCachedQueryEntry<DriverLocation[]>(locationsCacheKey);
  useEffect(() => {
    if (!adminRole) {
      navigate('/admin/login', { replace: true });
    }
  }, [adminRole, navigate]);
  useEffect(() => {
    if (!canAccessAdminTab(adminRole, resolvedTab)) {
      navigate('/admin?tab=jobs', { replace: true });
    }
  }, [adminRole, navigate, resolvedTab]);
  const [calendarView, setCalendarView] = useState<'day' | 'week' | 'month'>('week');
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [unavailabilityDriverId, setUnavailabilityDriverId] = useState('');
  const [unavailabilityMarking, setUnavailabilityMarking] = useState(false);
  const calendarDayScrollRef = useRef<HTMLDivElement>(null);
  const calendarWeekScrollRef = useRef<HTMLDivElement>(null);
  const [calendarScrollLeft, setCalendarScrollLeft] = useState(0);
  const [calendarScrollMax, setCalendarScrollMax] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [jobs, setJobs] = useState<Job[]>(() => jobsCacheEntry?.data ?? []);
  const [drivers, setDrivers] = useState<Driver[]>(() => driversCacheEntry?.data ?? []);
  const [vehicles, setVehicles] = useState<Vehicle[]>(() => vehiclesCacheEntry?.data ?? []);
  const [driverUnavailability, setDriverUnavailability] = useState<DriverUnavailability[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(() => !jobsCacheEntry);
  const [loadingDrivers, setLoadingDrivers] = useState(() => !driversCacheEntry);
  const [loadingVehicles, setLoadingVehicles] = useState(() => !vehiclesCacheEntry);
  const [loadingLocations, setLoadingLocations] = useState(() => !locationsCacheEntry);
  const [savingJob, setSavingJob] = useState(false);
  const [open, setOpen] = useState(false);
  const [newJobDriverId, setNewJobDriverId] = useState('');
  const [newJobVehicleId, setNewJobVehicleId] = useState('');
  const [newJobIsLongDistance, setNewJobIsLongDistance] = useState(false);
  const [newJobEstimatedDurationHours, setNewJobEstimatedDurationHours] = useState('');
  const [newJobHelpersCount, setNewJobHelpersCount] = useState('');
  const [newJobManualPrice, setNewJobManualPrice] = useState('');
  const [pickup, setPickup] = useState<LocationData | null>(null);
  const [dropoff, setDropoff] = useState<LocationData | null>(null);
  const [extraStops, setExtraStops] = useState<LocationData[]>([]);
  const [extraStopDraft, setExtraStopDraft] = useState<LocationData | null>(null);
  const [extraStopKey, setExtraStopKey] = useState(0);
  const [draggedStopIndex, setDraggedStopIndex] = useState<number | null>(null);
  const [mapTarget, setMapTarget] = useState<MapSelectionTarget>('pickup');
  const [editPickup, setEditPickup] = useState<LocationData | null>(null);
  const [editDropoff, setEditDropoff] = useState<LocationData | null>(null);
  const [editExtraStops, setEditExtraStops] = useState<LocationData[]>([]);
  const [editExtraStopDraft, setEditExtraStopDraft] = useState<LocationData | null>(null);
  const [editExtraStopKey, setEditExtraStopKey] = useState(0);
  const [editDraggedStopIndex, setEditDraggedStopIndex] = useState<number | null>(null);
  const [editMapTarget, setEditMapTarget] = useState<MapSelectionTarget>('pickup');
  const [driverName, setDriverName] = useState('');
  const [driverCode, setDriverCode] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [savingDriver, setSavingDriver] = useState(false);
  const [settlingDriverId, setSettlingDriverId] = useState<string | null>(null);
  const [driverDebtDrafts, setDriverDebtDrafts] = useState<Record<string, string>>({});
  const [vehicleName, setVehicleName] = useState('');
  const [vehicleSize, setVehicleSize] = useState<'chico' | 'mediano' | 'grande'>('mediano');
  const [vehicleOwnershipType, setVehicleOwnershipType] = useState<VehicleOwnershipType>('owner');
  const [vehicleHourlyRateInput, setVehicleHourlyRateInput] = useState('');
  const [vehicleCompanyHourlyMarginInput, setVehicleCompanyHourlyMarginInput] = useState('');
  const [vehicleCostPerKmInput, setVehicleCostPerKmInput] = useState('');
  const [vehiclePricePerLongDistanceKmInput, setVehiclePricePerLongDistanceKmInput] = useState('');
  const [vehicleFixedMonthlyInput, setVehicleFixedMonthlyInput] = useState('');
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [driverLocations, setDriverLocations] = useState<DriverLocation[]>(() => locationsCacheEntry?.data ?? []);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [expandedDriverHistoryId, setExpandedDriverHistoryId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [selectedMapJobId, setSelectedMapJobId] = useState<string | null>(null);
  const [openJobMenuId, setOpenJobMenuId] = useState<string | null>(null);
  const [mapSearchLocation, setMapSearchLocation] = useState<LocationData | null>(null);
  const [hourlyRateInput, setHourlyRateInput] = useState('');
  const [helperHourlyRateInput, setHelperHourlyRateInput] = useState('');
  const [ownerVehicleDriverShareInput, setOwnerVehicleDriverShareInput] = useState('');
  const [driverVehicleDriverShareInput, setDriverVehicleDriverShareInput] = useState('');
  const [fixedMonthlyCostInput, setFixedMonthlyCostInput] = useState('');
  const [advertisingMonthlyCostInput, setAdvertisingMonthlyCostInput] = useState('');
  const [advertisingMonthlyCosts, setAdvertisingMonthlyCostsState] = useState<AdvertisingMonthlyCosts>({});
  const [advertisingMonthlyCostDrafts, setAdvertisingMonthlyCostDrafts] = useState<Record<string, string>>({});
  const [tripCostPerHourInput, setTripCostPerHourInput] = useState('');
  const [tripCostPerKmInput, setTripCostPerKmInput] = useState('');
  const [operationsBaseLocation, setOperationsBaseLocation] = useState<LocationData | null>(null);
  const [operationsBaseLocationDraft, setOperationsBaseLocationDraft] = useState<LocationData | null>(null);
  const [operationsBaseLocationKey, setOperationsBaseLocationKey] = useState(0);
  const [isDriversMapVisible, setIsDriversMapVisible] = useState(false);
  const [isDocumentVisible, setIsDocumentVisible] = useState(
    () => (typeof document === 'undefined' ? true : document.visibilityState === 'visible')
  );
  const [savingHourlyRate, setSavingHourlyRate] = useState(false);
  const [savingHelperHourlyRate, setSavingHelperHourlyRate] = useState(false);
  const [savingOwnerVehicleDriverShare, setSavingOwnerVehicleDriverShare] = useState(false);
  const [savingDriverVehicleDriverShare, setSavingDriverVehicleDriverShare] = useState(false);
  const [savingFixedMonthlyCost, setSavingFixedMonthlyCost] = useState(false);
  const [savingAdvertisingMonthlyCost, setSavingAdvertisingMonthlyCost] = useState(false);
  const [savingAdvertisingMonthlyCosts, setSavingAdvertisingMonthlyCosts] = useState(false);
  const [savingTripCostPerHour, setSavingTripCostPerHour] = useState(false);
  const [savingTripCostPerKm, setSavingTripCostPerKm] = useState(false);
  const [savingOperationsBaseLocation, setSavingOperationsBaseLocation] = useState(false);
  const [weatherForecast, setWeatherForecast] = useState<WeatherForecast | null>(null);
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentDraft>>({});
  const [savingPaymentJobId, setSavingPaymentJobId] = useState<string | null>(null);
  const [durationCorrectionDrafts, setDurationCorrectionDrafts] = useState<DurationCorrectionDrafts>({});
  const [savingDurationJobId, setSavingDurationJobId] = useState<string | null>(null);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditJobDraft>(emptyEditDraft);
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [assignedFilter, setAssignedFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [driverFilter, setDriverFilter] = useState('');
  const [baseTravelEstimate, setBaseTravelEstimate] = useState<{
    tripMinutes: number | null;
    tripKm: number | null;
    pickupMinutes: number | null;
    pickupKm: number | null;
    dropoffMinutes: number | null;
    dropoffKm: number | null;
    farthestPoint: 'pickup' | 'dropoff';
    farthestMinutes: number | null;
    farthestKm: number | null;
  } | null>(null);
  const [loadingBaseTravelEstimate, setLoadingBaseTravelEstimate] = useState(false);
  const [selectedJobRouteEstimate, setSelectedJobRouteEstimate] = useState<{
    distanceMeters: number;
    durationSeconds: number;
  } | null>(null);
  const [loadingSelectedJobRouteEstimate, setLoadingSelectedJobRouteEstimate] = useState(false);
  const locationsLoadedRef = useRef(false);
  const driversMapContainerRef = useRef<HTMLDivElement | null>(null);

  const driversById = useMemo(() => {
    const map = new Map<string, Driver>();
    drivers.forEach((driver) => map.set(driver.id, driver));
    return map;
  }, [drivers]);
  const vehiclesById = useMemo(() => {
    const map = new Map<string, Vehicle>();
    vehicles.forEach((vehicle) => map.set(vehicle.id, vehicle));
    return map;
  }, [vehicles]);
  const hourlyRateValue = useMemo(() => parseHourlyRate(hourlyRateInput), [hourlyRateInput]);
  const helperHourlyRateValue = useMemo(() => parseHourlyRate(helperHourlyRateInput), [helperHourlyRateInput]);
  const ownerVehicleDriverSharePercentValue = useMemo(
    () => parsePercentageInput(ownerVehicleDriverShareInput),
    [ownerVehicleDriverShareInput],
  );
  const driverVehicleDriverSharePercentValue = useMemo(
    () => parsePercentageInput(driverVehicleDriverShareInput),
    [driverVehicleDriverShareInput],
  );
  const ownerVehicleDriverShareRatio = ownerVehicleDriverSharePercentValue != null
    ? clampRatio(ownerVehicleDriverSharePercentValue / 100)
    : (1 / 3);
  const driverVehicleDriverShareRatio = driverVehicleDriverSharePercentValue != null
    ? clampRatio(driverVehicleDriverSharePercentValue / 100)
    : (2 / 3);
  const getVehicleCompanyHourlyMargin = (vehicle: Vehicle | null) => (
    Number.isFinite(vehicle?.companyHourlyMargin)
      ? Number(vehicle?.companyHourlyMargin)
      : DRIVER_OWNED_VEHICLE_COMPANY_HOURLY_MARGIN
  );
  const fixedMonthlyCostValue = useMemo(() => parseHourlyRate(fixedMonthlyCostInput), [fixedMonthlyCostInput]);
  const advertisingMonthlyCostValue = useMemo(() => parseHourlyRate(advertisingMonthlyCostInput), [advertisingMonthlyCostInput]);
  const tripCostPerHourValue = useMemo(() => parseHourlyRate(tripCostPerHourInput), [tripCostPerHourInput]);
  const tripCostPerKmValue = useMemo(() => parseHourlyRate(tripCostPerKmInput), [tripCostPerKmInput]);
  const hasVehicleHourlyRates = useMemo(
    () => vehicles.some((vehicle) => Number.isFinite(vehicle.hourlyRate)),
    [vehicles],
  );
  const getDriverDefaultVehicleId = (driverId?: string | null) => {
    if (!driverId) return '';
    return driversById.get(driverId)?.vehicleId ?? '';
  };
  const getJobVehicle = (job: Pick<Job, 'vehicleId' | 'driverId'>) => {
    if (job.vehicleId) return vehiclesById.get(job.vehicleId) ?? null;
    const driverVehicleId = getDriverDefaultVehicleId(job.driverId);
    return driverVehicleId ? vehiclesById.get(driverVehicleId) ?? null : null;
  };
  const getJobHourlyRateValue = (job: Pick<Job, 'vehicleId' | 'driverId' | 'hourlyRateSnapshot'>) => {
    if (Number.isFinite(job.hourlyRateSnapshot)) return Number(job.hourlyRateSnapshot);
    const vehicle = getJobVehicle(job);
    return Number.isFinite(vehicle?.hourlyRate) ? Number(vehicle?.hourlyRate) : hourlyRateValue;
  };
  const getJobCostPerKmValue = (job: Pick<Job, 'vehicleId' | 'driverId'>) => {
    const vehicle = getJobVehicle(job);
    return Number.isFinite(vehicle?.costPerKm) ? Number(vehicle?.costPerKm) : tripCostPerKmValue;
  };
  const getJobLongDistancePricePerKmValue = (job: Pick<Job, 'vehicleId' | 'driverId'>) => {
    const vehicle = getJobVehicle(job);
    return Number.isFinite(vehicle?.pricePerLongDistanceKm) ? Number(vehicle?.pricePerLongDistanceKm) : null;
  };
  const getJobLongDistanceCalculatedTotal = (job: Job) => {
    if (job.isLongDistance !== true) return null;
    const distanceKm = jobDistanceKmById.get(job.id) ?? getJobDistanceKm(job);
    const pricePerKm = Number.isFinite(job.pricePerLongDistanceKmSnapshot)
      ? Number(job.pricePerLongDistanceKmSnapshot)
      : getJobLongDistancePricePerKmValue(job);
    return distanceKm != null && pricePerKm != null && pricePerKm > 0
      ? roundMoney(distanceKm * pricePerKm)
      : null;
  };

  const loadJobs = async (options?: { silent?: boolean }) => {
    try {
      if (!getCachedQueryEntry<Job[]>(jobsCacheKey)) {
        setLoadingJobs(true);
      }
      const data = await refreshCachedQuery(jobsCacheKey, () => listJobs());
      setJobs(data);
    } catch {
      if (!options?.silent) {
        toast.error('No se pudieron cargar los fletes');
      }
    } finally {
      setLoadingJobs(false);
    }
  };

  const loadDrivers = async () => {
    try {
      if (!getCachedQueryEntry<Driver[]>(driversCacheKey)) {
        setLoadingDrivers(true);
      }
      const data = await refreshCachedQuery(driversCacheKey, () => listDrivers());
      setDrivers(data);
    } catch {
      toast.error('No se pudieron cargar los conductores');
    } finally {
      setLoadingDrivers(false);
    }
  };

  const loadVehicles = async () => {
    try {
      if (!getCachedQueryEntry<Vehicle[]>(vehiclesCacheKey)) {
        setLoadingVehicles(true);
      }
      const data = await refreshCachedQuery(vehiclesCacheKey, () => listVehicles());
      setVehicles(data);
    } catch {
      toast.error('No se pudieron cargar los vehiculos');
    } finally {
      setLoadingVehicles(false);
    }
  };

  const loadDriverUnavailability = async () => {
    try {
      const data = await listDriverUnavailability();
      setDriverUnavailability(data);
    } catch {
      // Non-blocking: unavailability is optional.
    }
  };

  const getUnavailabilityForDate = (driverId: string, dateKey: string) => (
    driverUnavailability.filter((slot) => slot.driverId === driverId && slot.date === dateKey)
  );

  const toggleUnavailabilityHour = async (driverId: string, dateKey: string, hour: number) => {
    if (!driverId) return;
    const startTime = `${String(hour).padStart(2, '0')}:00`;
    const endTime = `${String(hour + 1).padStart(2, '0')}:00`;
    const existing = driverUnavailability.find(
      (slot) => slot.driverId === driverId && slot.date === dateKey && slot.startTime === startTime,
    );
    if (existing) {
      try {
        await deleteDriverUnavailability(existing.id);
        setDriverUnavailability((prev) => prev.filter((slot) => slot.id !== existing.id));
      } catch {
        toast.error('No se pudo quitar el bloqueo');
      }
      return;
    }
    try {
      const created = await createDriverUnavailability({ driverId, date: dateKey, startTime, endTime });
      setDriverUnavailability((prev) => [...prev, created]);
    } catch {
      toast.error('No se pudo marcar el bloqueo');
    }
  };

  const removeUnavailability = async (id: string) => {
    try {
      await deleteDriverUnavailability(id);
      setDriverUnavailability((prev) => prev.filter((slot) => slot.id !== id));
    } catch {
      toast.error('No se pudo quitar el bloqueo');
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsDocumentVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    if (tab !== 'drivers') {
      setIsDriversMapVisible(false);
      return;
    }
    const element = driversMapContainerRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsDriversMapVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsDriversMapVisible(entry.isIntersecting),
      { threshold: 0.2 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [tab]);

  useEffect(() => {
    const unsubscribeJobs = subscribeCachedQuery(jobsCacheKey, () => {
      const entry = getCachedQueryEntry<Job[]>(jobsCacheKey);
      if (entry) {
        setJobs(entry.data);
      }
      setLoadingJobs(false);
    });
    const unsubscribeDrivers = subscribeCachedQuery(driversCacheKey, () => {
      const entry = getCachedQueryEntry<Driver[]>(driversCacheKey);
      if (entry) {
        setDrivers(entry.data);
      }
      setLoadingDrivers(false);
    });
    const unsubscribeVehicles = subscribeCachedQuery(vehiclesCacheKey, () => {
      const entry = getCachedQueryEntry<Vehicle[]>(vehiclesCacheKey);
      if (entry) {
        setVehicles(entry.data);
      }
      setLoadingVehicles(false);
    });
    const unsubscribeLocations = subscribeCachedQuery(locationsCacheKey, () => {
      const entry = getCachedQueryEntry<DriverLocation[]>(locationsCacheKey);
      if (entry) {
        setDriverLocations(entry.data);
      }
      setLoadingLocations(false);
    });

    return () => {
      unsubscribeJobs();
      unsubscribeDrivers();
      unsubscribeVehicles();
      unsubscribeLocations();
    };
  }, [driversCacheKey, jobsCacheKey, locationsCacheKey, vehiclesCacheKey]);


  useEffect(() => {
    if (!openJobMenuId) return;
    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('[data-job-menu]')) return;
      setOpenJobMenuId(null);
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [openJobMenuId]);

  const loadDriverLocations = async () => {
    try {
      if (!locationsLoadedRef.current && !getCachedQueryEntry<DriverLocation[]>(locationsCacheKey)) {
        setLoadingLocations(true);
      }
      const data = await refreshCachedQuery(locationsCacheKey, () => listDriverLocations());
      setDriverLocations(data);
    } catch {
      // Keep last known positions on transient errors.
    } finally {
      if (!locationsLoadedRef.current) {
        locationsLoadedRef.current = true;
        setLoadingLocations(false);
      }
    }
  };

  const loadHourlyRate = async () => {
    try {
      const data = await getHourlyRate();
      setHourlyRateInput(data.hourlyRate != null ? String(data.hourlyRate) : '');
    } catch {
      toast.error('No se pudo cargar el precio hora');
    }
  };

  const loadHelperHourlyRate = async () => {
    try {
      const data = await getHelperHourlyRate();
      setHelperHourlyRateInput(data.hourlyRate != null ? String(data.hourlyRate) : '');
    } catch {
      toast.error('No se pudo cargar el precio hora del ayudante');
    }
  };

  const loadOwnerVehicleDriverShare = async () => {
    try {
      const data = await getOwnerVehicleDriverShare();
      setOwnerVehicleDriverShareInput(
        data.value != null ? formatRatioAsPercentInput(data.value) : '',
      );
    } catch {
      toast.error('No se pudo cargar el reparto (vehiculo del dueno)');
    }
  };

  const loadDriverVehicleDriverShare = async () => {
    try {
      const data = await getDriverVehicleDriverShare();
      setDriverVehicleDriverShareInput(
        data.value != null ? formatRatioAsPercentInput(data.value) : '',
      );
    } catch {
      toast.error('No se pudo cargar el reparto (vehiculo del chofer)');
    }
  };

  const loadFixedMonthlyCost = async () => {
    try {
      const data = await getFixedMonthlyCost();
      setFixedMonthlyCostInput(data.value != null ? String(data.value) : '');
    } catch {
      toast.error('No se pudo cargar el costo fijo mensual');
    }
  };

  const loadAdvertisingMonthlyCost = async () => {
    try {
      const data = await getAdvertisingMonthlyCost();
      setAdvertisingMonthlyCostInput(data.value != null ? String(data.value) : '');
    } catch {
      toast.error('No se pudo cargar el costo mensual de publicidad');
    }
  };

  const loadAdvertisingMonthlyCosts = async () => {
    try {
      const data = await getAdvertisingMonthlyCosts();
      const costs = data.costs ?? {};
      setAdvertisingMonthlyCostsState(costs);
      const recentMonths = buildRecentMonthOptions(new Date(), 12);
      setAdvertisingMonthlyCostDrafts(
        Object.fromEntries(recentMonths.map((month) => [
          month.key,
          costs[month.key] != null ? String(costs[month.key]) : '',
        ])),
      );
    } catch {
      toast.error('No se pudo cargar el historial de publicidad');
    }
  };

  const loadTripCostPerHour = async () => {
    try {
      const data = await getTripCostPerHour();
      setTripCostPerHourInput(data.value != null ? String(data.value) : '');
    } catch {
      toast.error('No se pudo cargar el costo por hora');
    }
  };

  const loadTripCostPerKm = async () => {
    try {
      const data = await getTripCostPerKm();
      setTripCostPerKmInput(data.value != null ? String(data.value) : '');
    } catch {
      toast.error('No se pudo cargar el costo por km');
    }
  };

  const loadOperationsBaseLocation = async () => {
    try {
      const data = await getOperationsBaseLocation();
      setOperationsBaseLocation(data.location ?? null);
      setOperationsBaseLocationDraft(data.location ?? null);
    } catch {
      toast.error('No se pudo cargar la base operativa');
    }
  };

  const addExtraStop = (location: LocationData | null) => {
    if (!location) return;
    setExtraStops((prev) => [...prev, normalizeLocationAccess(location)]);
    setExtraStopDraft(null);
    setExtraStopKey((prev) => prev + 1);
  };

  const removeExtraStop = (index: number) => {
    setExtraStops((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleReorderStop = (targetIndex: number) => {
    if (draggedStopIndex == null || draggedStopIndex === targetIndex) return;
    setExtraStops((prev) => reorderList(prev, draggedStopIndex, targetIndex));
    setDraggedStopIndex(null);
  };

  const handleCreateMapSelect = (kind: MapSelectionTarget, location: LocationData) => {
    if (kind === 'pickup') {
      setPickup(normalizeLocationAccess(location));
      return;
    }
    if (kind === 'dropoff') {
      setDropoff(normalizeLocationAccess(location));
      return;
    }
    setExtraStops((prev) => [...prev, normalizeLocationAccess(location)]);
    setExtraStopDraft(null);
    setExtraStopKey((prev) => prev + 1);
  };

  const addEditExtraStop = (location: LocationData | null) => {
    if (!location) return;
    setEditExtraStops((prev) => [...prev, normalizeLocationAccess(location)]);
    setEditExtraStopDraft(null);
    setEditExtraStopKey((prev) => prev + 1);
  };

  const removeEditExtraStop = (index: number) => {
    setEditExtraStops((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleReorderEditStop = (targetIndex: number) => {
    if (editDraggedStopIndex == null || editDraggedStopIndex === targetIndex) return;
    setEditExtraStops((prev) => reorderList(prev, editDraggedStopIndex, targetIndex));
    setEditDraggedStopIndex(null);
  };

  const handleEditMapSelect = (kind: MapSelectionTarget, location: LocationData) => {
    if (kind === 'pickup') {
      setEditPickup(normalizeLocationAccess(location));
      return;
    }
    if (kind === 'dropoff') {
      setEditDropoff(normalizeLocationAccess(location));
      return;
    }
    setEditExtraStops((prev) => [...prev, normalizeLocationAccess(location)]);
    setEditExtraStopDraft(null);
    setEditExtraStopKey((prev) => prev + 1);
  };

  useEffect(() => {
    let active = true;
    if (!open || !pickup || !dropoff) {
      setBaseTravelEstimate(null);
      setLoadingBaseTravelEstimate(false);
      return () => {
        active = false;
      };
    }

    setLoadingBaseTravelEstimate(true);
    (async () => {
      const tripRoutePromise = getRouteEstimate(pickup, dropoff);
      const pickupRoutePromise = operationsBaseLocation
        ? getRouteEstimate(operationsBaseLocation, pickup)
        : Promise.resolve(null);
      const dropoffRoutePromise = operationsBaseLocation
        ? getRouteEstimate(operationsBaseLocation, dropoff)
        : Promise.resolve(null);
      const [tripRoute, pickupRoute, dropoffRoute] = await Promise.all([
        tripRoutePromise,
        pickupRoutePromise,
        dropoffRoutePromise,
      ]);
      if (!active) return;

      if (!tripRoute && !pickupRoute && !dropoffRoute) {
        setBaseTravelEstimate(null);
        setLoadingBaseTravelEstimate(false);
        return;
      }

      const tripMinutes = tripRoute ? Math.max(1, Math.round(tripRoute.durationSeconds / 60)) : null;
      const tripKm = tripRoute ? tripRoute.distanceMeters / 1000 : null;
      const pickupMinutes = pickupRoute ? Math.max(1, Math.round(pickupRoute.durationSeconds / 60)) : null;
      const pickupKm = pickupRoute ? pickupRoute.distanceMeters / 1000 : null;
      const dropoffMinutes = dropoffRoute ? Math.max(1, Math.round(dropoffRoute.durationSeconds / 60)) : null;
      const dropoffKm = dropoffRoute ? dropoffRoute.distanceMeters / 1000 : null;
      const farthestPoint = (pickupRoute?.durationSeconds ?? 0) >= (dropoffRoute?.durationSeconds ?? 0)
        ? 'pickup'
        : 'dropoff';

      setBaseTravelEstimate({
        tripMinutes,
        tripKm,
        pickupMinutes,
        pickupKm,
        dropoffMinutes,
        dropoffKm,
        farthestPoint,
        farthestMinutes: farthestPoint === 'pickup' ? pickupMinutes : dropoffMinutes,
        farthestKm: farthestPoint === 'pickup' ? pickupKm : dropoffKm,
      });
      setLoadingBaseTravelEstimate(false);
    })();

    return () => {
      active = false;
    };
  }, [dropoff, open, operationsBaseLocation, pickup]);

  useEffect(() => {
    loadJobs();
    loadDrivers();
    loadVehicles();
    loadDriverLocations();
    loadDriverUnavailability();
    loadHourlyRate();
    loadHelperHourlyRate();
    loadOwnerVehicleDriverShare();
    loadDriverVehicleDriverShare();
    loadFixedMonthlyCost();
    loadAdvertisingMonthlyCost();
    loadAdvertisingMonthlyCosts();
    loadTripCostPerHour();
    loadTripCostPerKm();
    loadOperationsBaseLocation();
  }, []);

  const isDriversMapRealtimeActive = tab === 'drivers' && isDriversMapVisible && isDocumentVisible;

  useEffect(() => {
    const refreshRealtimeMap = () => {
      void loadDriverLocations();
      if (isDriversMapRealtimeActive) {
        void loadJobs({ silent: true });
      }
    };

    refreshRealtimeMap();
    const id = window.setInterval(
      refreshRealtimeMap,
      isDriversMapRealtimeActive ? 2000 : 12000,
    );
    return () => clearInterval(id);
  }, [isDriversMapRealtimeActive]);

  const addJob = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pickup || !dropoff) {
      toast.error('Selecciona origen y destino (lista o mapa)');
      return;
    }
    const fd = new FormData(e.currentTarget);
    const scheduledDate = String(fd.get('scheduledDate') || '');
    const scheduledTime = String(fd.get('scheduledTime') || '');
    const clientPhone = String(fd.get('clientPhone') || '').trim();
    const description = String(fd.get('description') || '').trim();
    const estimatedDurationRaw = newJobEstimatedDurationHours.trim();
    const estimatedHours = parseDurationHours(estimatedDurationRaw);
    const helpersCountRaw = newJobHelpersCount.trim();
    const helpersCount = helpersCountRaw ? Number.parseInt(helpersCountRaw, 10) : undefined;
    if (helpersCountRaw && (!Number.isInteger(helpersCount) || (helpersCount ?? 0) < 0)) {
      toast.error('Cantidad de ayudantes invalida');
      return;
    }
    if (estimatedHours == null) {
      toast.error('Duracion estimada invalida');
      return;
    }
    const estimatedDurationMinutes = Math.max(1, Math.round(estimatedHours * 60));
    const manualPriceRaw = newJobManualPrice.trim();
    const manualPrice = manualPriceRaw ? Number(manualPriceRaw) : undefined;
    if (newJobIsLongDistance && !manualPriceRaw) {
      toast.error('El precio final al cliente es obligatorio para larga distancia');
      return;
    }
    if (manualPriceRaw && (!Number.isFinite(manualPrice) || (manualPrice ?? 0) <= 0)) {
      toast.error('Precio manual invalido');
      return;
    }
    const scheduledAt = getScheduledAtMs(scheduledDate, scheduledTime);
    const driverIdValue = newJobDriverId.trim();
    const vehicleIdValue = newJobVehicleId.trim();
    try {
      setSavingJob(true);
      await createJob({
        id: uuidv4(),
        clientName: String(fd.get('cn') || ''),
        clientPhone: clientPhone || undefined,
        description: description || undefined,
        estimatedDurationMinutes,
        scheduledDate,
        scheduledTime,
        scheduledAt: scheduledAt ?? undefined,
        pickup,
        dropoff,
        extraStops,
        helpersCount,
        manualPrice,
        driverId: driverIdValue || undefined,
        vehicleId: vehicleIdValue || undefined,
        isLongDistance: newJobIsLongDistance,
        status: 'PENDING',
        flags: { nearPickupSent: false, arrivedPickupSent: false, nearDropoffSent: false, arrivedDropoffSent: false },
        timestamps: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      toast.success('Creado');
      setOpen(false);
      setNewJobDriverId('');
      setNewJobVehicleId('');
      setNewJobIsLongDistance(false);
      setPickup(null);
      setDropoff(null);
      setExtraStops([]);
      setExtraStopDraft(null);
      setExtraStopKey((prev) => prev + 1);
      setMapTarget('pickup');
      await loadJobs();
    } catch {
      toast.error('No se pudo crear el flete');
    } finally {
      setSavingJob(false);
    }
  };

  const handleDeleteJob = async (id: string) => {
    try {
      await deleteJob(id);
      setJobs((prev) => prev.filter((job) => job.id !== id));
    } catch {
      toast.error('No se pudo eliminar el flete');
    }
  };

  const handleAssignJob = async (job: Job, driverId: string) => {
    const vehicleId = driverId ? getDriverDefaultVehicleId(driverId) || null : null;
    try {
      const updated = await updateJob(job.id, { driverId: driverId || null, vehicleId });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      toast.success('Asignacion guardada');
    } catch {
      toast.error('No se pudo asignar el conductor');
    }
  };

  const handleAssignJobVehicle = async (job: Job, vehicleId: string) => {
    try {
      const updated = await updateJob(job.id, { vehicleId: vehicleId || null });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      toast.success('Vehiculo guardado');
    } catch {
      toast.error('No se pudo asignar el vehiculo');
    }
  };

  const startEditJob = (job: Job) => {
    setEditingJobId(job.id);
    setEditDraft({
      clientName: job.clientName ?? '',
      clientPhone: job.clientPhone ?? '',
      description: job.description ?? '',
      scheduledDate: job.scheduledDate ?? '',
      scheduledTime: job.scheduledTime ?? '',
      estimatedDurationHours: formatDurationHours(job.estimatedDurationMinutes),
      helpersCount: Number.isFinite(job.helpersCount) ? String(job.helpersCount) : '',
      driverId: job.driverId ?? '',
      vehicleId: job.vehicleId ?? getDriverDefaultVehicleId(job.driverId),
      isLongDistance: job.isLongDistance ?? false,
      manualPrice: Number.isFinite(job.manualPrice) ? String(job.manualPrice) : '',
    });
    setEditPickup(job.pickup ?? null);
    setEditDropoff(job.dropoff ?? null);
    setEditExtraStops(job.extraStops ?? []);
    setEditExtraStopDraft(null);
    setEditExtraStopKey((prev) => prev + 1);
    setEditDraggedStopIndex(null);
    setEditMapTarget('pickup');
  };

  const cancelEditJob = () => {
    setEditingJobId(null);
    setEditDraft(emptyEditDraft);
    setEditPickup(null);
    setEditDropoff(null);
    setEditExtraStops([]);
    setEditExtraStopDraft(null);
    setEditExtraStopKey((prev) => prev + 1);
    setEditDraggedStopIndex(null);
    setEditMapTarget('pickup');
  };

  const handleSaveEditJob = async (job: Job) => {
    const clientName = editDraft.clientName.trim();
    if (!clientName) {
      toast.error('Nombre del cliente requerido');
      return;
    }
    if (!editPickup || !editDropoff) {
      toast.error('Selecciona origen y destino (lista o mapa)');
      return;
    }
    if (!editDraft.scheduledDate || !editDraft.scheduledTime) {
      toast.error('Fecha y hora requeridas');
      return;
    }
    const estimatedHours = parseDurationHours(editDraft.estimatedDurationHours);
    if (estimatedHours == null) {
      toast.error('Duracion estimada invalida');
      return;
    }
    const helpersCountRaw = editDraft.helpersCount.trim();
    const helpersCount = helpersCountRaw ? Number.parseInt(helpersCountRaw, 10) : undefined;
    if (helpersCountRaw && (!Number.isInteger(helpersCount) || (helpersCount ?? 0) < 0)) {
      toast.error('Cantidad de ayudantes invalida');
      return;
    }
    const clientPhone = editDraft.clientPhone.trim();
    const manualPriceRaw = editDraft.manualPrice.trim();
    const manualPrice = manualPriceRaw ? Number(manualPriceRaw) : undefined;
    if (editDraft.isLongDistance) {
      if (!manualPriceRaw) {
        toast.error('El precio final al cliente es obligatorio para larga distancia');
        return;
      }
      if (!Number.isFinite(manualPrice) || (manualPrice ?? 0) <= 0) {
        toast.error('Precio manual invalido');
        return;
      }
    }
    if (manualPriceRaw && (!Number.isFinite(manualPrice) || (manualPrice ?? 0) <= 0)) {
      toast.error('Precio manual invalido');
      return;
    }
    try {
      setSavingEditId(job.id);
      const wasLongDistance = job.isLongDistance === true;
      const isNowLongDistance = editDraft.isLongDistance === true;
      const manualPricePatch: number | null | undefined = isNowLongDistance
        ? manualPrice
        : wasLongDistance
          ? null
          : undefined;
      const updated = await updateJob(job.id, {
        clientName,
        clientPhone: clientPhone || null,
        description: editDraft.description.trim() || undefined,
        scheduledDate: editDraft.scheduledDate,
        scheduledTime: editDraft.scheduledTime,
        pickup: editPickup,
        dropoff: editDropoff,
        extraStops: editExtraStops.length > 0 ? editExtraStops : [],
        estimatedDurationMinutes: Math.max(1, Math.round(estimatedHours * 60)),
        helpersCount: helpersCountRaw ? helpersCount : undefined,
        driverId: editDraft.driverId ? editDraft.driverId : null,
        vehicleId: editDraft.vehicleId ? editDraft.vehicleId : null,
        isLongDistance: editDraft.isLongDistance,
        ...(manualPricePatch !== undefined ? { manualPrice: manualPricePatch } : {}),
      });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      toast.success('Flete actualizado');
      cancelEditJob();
    } catch {
      toast.error('No se pudo actualizar el flete');
    } finally {
      setSavingEditId(null);
    }
  };

  const handleCreateDriver = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!driverName.trim() || !driverCode.trim()) {
      toast.error('Nombre y codigo son obligatorios');
      return;
    }
    try {
      setSavingDriver(true);
      const created = await createDriver({
        id: uuidv4(),
        name: driverName.trim(),
        code: driverCode.trim().toUpperCase(),
        phone: driverPhone.trim() || undefined,
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setDrivers((prev) => [created, ...prev]);
      setDriverName('');
      setDriverCode('');
      setDriverPhone('');
      setDriverModalOpen(false);
      toast.success('Conductor creado');
    } catch {
      toast.error('No se pudo crear el conductor');
    } finally {
      setSavingDriver(false);
    }
  };

  const resetVehicleForm = () => {
    setVehicleName('');
    setVehicleSize('mediano');
    setVehicleOwnershipType('owner');
    setVehicleHourlyRateInput('');
    setVehicleCompanyHourlyMarginInput('');
    setVehicleCostPerKmInput('');
    setVehiclePricePerLongDistanceKmInput('');
    setVehicleFixedMonthlyInput('');
    setVehiclePricePerLongDistanceKmInput('');
    setEditingVehicleId(null);
  };

  const handleEditVehicle = (vehicle: Vehicle) => {
    setEditingVehicleId(vehicle.id);
    setVehicleName(vehicle.name);
    setVehicleSize(vehicle.size);
    setVehicleOwnershipType(vehicle.ownershipType);
    setVehicleHourlyRateInput(Number.isFinite(vehicle.hourlyRate) ? String(vehicle.hourlyRate) : '');
    setVehicleCompanyHourlyMarginInput(Number.isFinite(vehicle.companyHourlyMargin) ? String(vehicle.companyHourlyMargin) : '');
    setVehicleCostPerKmInput(String(vehicle.costPerKm));
    setVehiclePricePerLongDistanceKmInput(Number.isFinite(vehicle.pricePerLongDistanceKm) ? String(vehicle.pricePerLongDistanceKm) : '');
    setVehicleFixedMonthlyInput(String(vehicle.fixedMonthlyCost));
    setVehiclePricePerLongDistanceKmInput(Number.isFinite(vehicle.pricePerLongDistanceKm) ? String(vehicle.pricePerLongDistanceKm) : '');
  };

  const handleSaveVehicle = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!vehicleName.trim()) {
      toast.error('Nombre del vehiculo obligatorio');
      return;
    }
    const hourlyRate = parseMoneyInput(vehicleHourlyRateInput);
    if (vehicleHourlyRateInput.trim() && hourlyRate == null) {
      toast.error('Precio por hora invalido');
      return;
    }
    const companyHourlyMargin = parseMoneyInput(vehicleCompanyHourlyMarginInput);
    if (vehicleCompanyHourlyMarginInput.trim() && companyHourlyMargin == null) {
      toast.error('Margen del dueno invalido');
      return;
    }
    const costPerKm = parseMoneyInput(vehicleCostPerKmInput);
    if (vehicleCostPerKmInput.trim() && costPerKm == null) {
      toast.error('Gasto por km invalido');
      return;
    }
    if (!vehicleCostPerKmInput.trim()) {
      toast.error('Gasto por km obligatorio');
      return;
    }
    const pricePerLongDistanceKm = parseMoneyInput(vehiclePricePerLongDistanceKmInput);
    if (vehiclePricePerLongDistanceKmInput.trim() && pricePerLongDistanceKm == null) {
      toast.error('Precio km larga distancia invalido');
      return;
    }
    const fixedMonthlyCost = parseMoneyInput(vehicleFixedMonthlyInput);
    if (vehicleFixedMonthlyInput.trim() && fixedMonthlyCost == null) {
      toast.error('Gasto fijo mensual invalido');
      return;
    }
    if (!vehicleFixedMonthlyInput.trim()) {
      toast.error('Gasto fijo mensual obligatorio');
      return;
    }
    try {
      setSavingVehicle(true);
      const now = new Date().toISOString();
      const payload = {
        name: vehicleName.trim(),
        size: vehicleSize,
        ownershipType: vehicleOwnershipType,
        hourlyRate,
        companyHourlyMargin: vehicleOwnershipType === 'driver' ? companyHourlyMargin : null,
        costPerKm: costPerKm as number,
        pricePerLongDistanceKm: vehiclePricePerLongDistanceKmInput.trim() ? pricePerLongDistanceKm : null,
        fixedMonthlyCost: fixedMonthlyCost as number,
        updatedAt: now,
      };
      if (editingVehicleId) {
        const updated = await updateVehicle(editingVehicleId, payload);
        setVehicles((prev) => prev.map((vehicle) => (vehicle.id === updated.id ? updated : vehicle)));
        toast.success('Vehiculo actualizado');
      } else {
        const created = await createVehicle({
          id: uuidv4(),
          ...payload,
          createdAt: now,
        });
        setVehicles((prev) => [created, ...prev]);
        toast.success('Vehiculo creado');
      }
      resetVehicleForm();
    } catch {
      toast.error(editingVehicleId ? 'No se pudo actualizar el vehiculo' : 'No se pudo crear el vehiculo');
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleToggleDriver = async (driver: Driver) => {
    try {
      const updated = await updateDriver(driver.id, { active: !driver.active });
      setDrivers((prev) => prev.map((item) => (item.id === driver.id ? updated : item)));
    } catch {
      toast.error('No se pudo actualizar el conductor');
    }
  };

  const handleSettleDriverDebt = async (driver: Driver) => {
    const draftValue = (driverDebtDrafts[driver.id] ?? '').trim();
    const parsedAmount = parseMoneyInput(draftValue);
    if (!draftValue || parsedAmount == null || parsedAmount <= 0) {
      toast.error('Carga un monto valido para liquidar');
      return;
    }

    const debtSummary = driverDebtSummaryById.get(driver.id);
    const outstandingDebt = debtSummary?.outstandingDebt ?? 0;
    if (parsedAmount > outstandingDebt + 0.01) {
      toast.error('El monto supera la deuda pendiente');
      return;
    }

    try {
      setSettlingDriverId(driver.id);
      const currentSettledAmount = Number.isFinite(driver.ownerDebtSettledAmount) ? Number(driver.ownerDebtSettledAmount) : 0;
      const updated = await updateDriver(driver.id, {
        ownerDebtSettledAmount: roundMoney(currentSettledAmount + parsedAmount),
        ownerDebtSettledAt: new Date().toISOString(),
      });
      setDrivers((prev) => prev.map((item) => (item.id === driver.id ? updated : item)));
      setDriverDebtDrafts((prev) => {
        const next = { ...prev };
        delete next[driver.id];
        return next;
      });
      toast.success('Liquidacion registrada');
    } catch {
      toast.error('No se pudo registrar la liquidacion');
    } finally {
      setSettlingDriverId(null);
    }
  };

  const handleDeleteDriver = async (id: string) => {
    try {
      await deleteDriver(id);
      setDrivers((prev) => prev.filter((driver) => driver.id !== id));
      await loadJobs();
    } catch {
      toast.error('No se pudo eliminar el conductor');
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    try {
      await deleteVehicle(id);
      setVehicles((prev) => prev.filter((vehicle) => vehicle.id !== id));
      setDrivers((prev) => prev.map((driver) => (driver.vehicleId === id ? { ...driver, vehicleId: null } : driver)));
      setJobs((prev) => prev.map((job) => (job.vehicleId === id ? { ...job, vehicleId: null } : job)));
      if (editingVehicleId === id) {
        resetVehicleForm();
      }
      toast.success('Vehiculo eliminado');
    } catch {
      toast.error('No se pudo eliminar el vehiculo');
    }
  };

  const handleAssignVehicle = async (driver: Driver, vehicleId: string) => {
    const nextVehicleId = vehicleId || null;
    try {
      const updated = await updateDriver(driver.id, { vehicleId: nextVehicleId });
      setDrivers((prev) => prev.map((item) => (item.id === driver.id ? updated : item)));
    } catch {
      toast.error('No se pudo asignar el vehiculo');
    }
  };

  const handleSelectDriverMap = (driverId: string) => {
    setSelectedDriverId(driverId);
    loadDriverLocations();
  };

  const handleSaveHourlyRate = async () => {
    const parsed = parseHourlyRate(hourlyRateInput);
    if (hourlyRateInput.trim() && parsed == null) {
      toast.error('Precio hora invalido');
      return;
    }
    try {
      setSavingHourlyRate(true);
      const saved = await setHourlyRate(parsed);
      setHourlyRateInput(saved.hourlyRate != null ? String(saved.hourlyRate) : '');
      toast.success('Precio hora actualizado');
    } catch {
      toast.error('No se pudo guardar el precio hora');
    } finally {
      setSavingHourlyRate(false);
    }
  };

  const handleSaveHelperHourlyRate = async () => {
    const parsed = parseHourlyRate(helperHourlyRateInput);
    if (helperHourlyRateInput.trim() && parsed == null) {
      toast.error('Precio hora ayudante invalido');
      return;
    }
    try {
      setSavingHelperHourlyRate(true);
      const saved = await setHelperHourlyRate(parsed);
      setHelperHourlyRateInput(saved.hourlyRate != null ? String(saved.hourlyRate) : '');
      toast.success('Precio hora ayudante actualizado');
    } catch {
      toast.error('No se pudo guardar el precio hora ayudante');
    } finally {
      setSavingHelperHourlyRate(false);
    }
  };

  const handleSaveOwnerVehicleDriverShare = async () => {
    const parsedPercent = parsePercentageInput(ownerVehicleDriverShareInput);
    if (ownerVehicleDriverShareInput.trim() && parsedPercent == null) {
      toast.error('El reparto debe estar entre 0 y 100');
      return;
    }
    const ratio = parsedPercent != null ? parsedPercent / 100 : null;
    try {
      setSavingOwnerVehicleDriverShare(true);
      const saved = await setOwnerVehicleDriverShare(ratio);
      setOwnerVehicleDriverShareInput(
        saved.value != null ? formatRatioAsPercentInput(saved.value) : '',
      );
      toast.success('Reparto de vehiculo del dueno actualizado');
    } catch {
      toast.error('No se pudo guardar el reparto de vehiculo del dueno');
    } finally {
      setSavingOwnerVehicleDriverShare(false);
    }
  };

  const handleSaveDriverVehicleDriverShare = async () => {
    const parsedPercent = parsePercentageInput(driverVehicleDriverShareInput);
    if (driverVehicleDriverShareInput.trim() && parsedPercent == null) {
      toast.error('El reparto debe estar entre 0 y 100');
      return;
    }
    const ratio = parsedPercent != null ? parsedPercent / 100 : null;
    try {
      setSavingDriverVehicleDriverShare(true);
      const saved = await setDriverVehicleDriverShare(ratio);
      setDriverVehicleDriverShareInput(
        saved.value != null ? formatRatioAsPercentInput(saved.value) : '',
      );
      toast.success('Reparto de vehiculo del chofer actualizado');
    } catch {
      toast.error('No se pudo guardar el reparto de vehiculo del chofer');
    } finally {
      setSavingDriverVehicleDriverShare(false);
    }
  };

  const handleSaveFixedMonthlyCost = async () => {
    const parsed = parseHourlyRate(fixedMonthlyCostInput);
    if (fixedMonthlyCostInput.trim() && parsed == null) {
      toast.error('Costo fijo mensual invalido');
      return;
    }
    try {
      setSavingFixedMonthlyCost(true);
      const saved = await setFixedMonthlyCost(parsed);
      setFixedMonthlyCostInput(saved.value != null ? String(saved.value) : '');
      toast.success('Costo fijo mensual actualizado');
    } catch {
      toast.error('No se pudo guardar el costo fijo');
    } finally {
      setSavingFixedMonthlyCost(false);
    }
  };

  const handleSaveAdvertisingMonthlyCost = async () => {
    const parsed = parseHourlyRate(advertisingMonthlyCostInput);
    if (advertisingMonthlyCostInput.trim() && parsed == null) {
      toast.error('Costo mensual de publicidad invalido');
      return;
    }
    try {
      setSavingAdvertisingMonthlyCost(true);
      const monthKey = buildMonthKey(new Date());
      const nextCosts = { ...advertisingMonthlyCosts };
      if (parsed == null) {
        delete nextCosts[monthKey];
      } else {
        nextCosts[monthKey] = parsed;
      }
      const [saved, savedCosts] = await Promise.all([
        setAdvertisingMonthlyCost(parsed),
        setAdvertisingMonthlyCosts(nextCosts),
      ]);
      setAdvertisingMonthlyCostInput(saved.value != null ? String(saved.value) : '');
      setAdvertisingMonthlyCostsState(savedCosts.costs ?? {});
      setAdvertisingMonthlyCostDrafts((prev) => ({
        ...prev,
        [monthKey]: parsed != null ? String(parsed) : '',
      }));
      toast.success('Costo mensual de publicidad actualizado');
    } catch {
      toast.error('No se pudo guardar el costo mensual de publicidad');
    } finally {
      setSavingAdvertisingMonthlyCost(false);
    }
  };

  const handleSaveAdvertisingMonthlyCosts = async () => {
    const recentMonths = buildRecentMonthOptions(new Date(), 12);
    const nextCosts = { ...advertisingMonthlyCosts };
    for (const month of recentMonths) {
      const rawValue = (advertisingMonthlyCostDrafts[month.key] ?? '').trim();
      const parsed = parseHourlyRate(rawValue);
      if (rawValue && parsed == null) {
        toast.error(`Costo de publicidad invalido en ${month.label}`);
        return;
      }
      if (parsed == null) {
        delete nextCosts[month.key];
      } else {
        nextCosts[month.key] = parsed;
      }
    }

    try {
      setSavingAdvertisingMonthlyCosts(true);
      const currentMonthKey = buildMonthKey(new Date());
      const currentMonthCost = nextCosts[currentMonthKey] ?? null;
      const [savedCosts, savedCurrentCost] = await Promise.all([
        setAdvertisingMonthlyCosts(nextCosts),
        setAdvertisingMonthlyCost(currentMonthCost),
      ]);
      const costs = savedCosts.costs ?? {};
      setAdvertisingMonthlyCostsState(costs);
      setAdvertisingMonthlyCostInput(savedCurrentCost.value != null ? String(savedCurrentCost.value) : '');
      setAdvertisingMonthlyCostDrafts((prev) => ({
        ...prev,
        ...Object.fromEntries(recentMonths.map((month) => [
          month.key,
          costs[month.key] != null ? String(costs[month.key]) : '',
        ])),
      }));
      toast.success('Historial de publicidad actualizado');
    } catch {
      toast.error('No se pudo guardar el historial de publicidad');
    } finally {
      setSavingAdvertisingMonthlyCosts(false);
    }
  };

  const handleSaveTripCostPerHour = async () => {
    const parsed = parseHourlyRate(tripCostPerHourInput);
    if (tripCostPerHourInput.trim() && parsed == null) {
      toast.error('Costo por hora invalido');
      return;
    }
    try {
      setSavingTripCostPerHour(true);
      const saved = await setTripCostPerHour(parsed);
      setTripCostPerHourInput(saved.value != null ? String(saved.value) : '');
      toast.success('Costo por hora actualizado');
    } catch {
      toast.error('No se pudo guardar el costo por hora');
    } finally {
      setSavingTripCostPerHour(false);
    }
  };

  const handleSaveTripCostPerKm = async () => {
    const parsed = parseHourlyRate(tripCostPerKmInput);
    if (tripCostPerKmInput.trim() && parsed == null) {
      toast.error('Costo por km invalido');
      return;
    }
    try {
      setSavingTripCostPerKm(true);
      const saved = await setTripCostPerKm(parsed);
      setTripCostPerKmInput(saved.value != null ? String(saved.value) : '');
      toast.success('Costo por km actualizado');
    } catch {
      toast.error('No se pudo guardar el costo por km');
    } finally {
      setSavingTripCostPerKm(false);
    }
  };

  const handleSaveOperationsBaseLocation = async () => {
    try {
      setSavingOperationsBaseLocation(true);
      const saved = await saveOperationsBaseLocation(operationsBaseLocationDraft);
      setOperationsBaseLocation(saved.location ?? null);
      setOperationsBaseLocationDraft(saved.location ?? null);
      toast.success(operationsBaseLocationDraft ? 'Base operativa actualizada' : 'Base operativa eliminada');
    } catch {
      toast.error('No se pudo guardar la base operativa');
    } finally {
      setSavingOperationsBaseLocation(false);
    }
  };

  const handleSavePayment = async (job: Job) => {
    const draft = paymentDrafts[job.id] ?? buildPaymentDraft(job);
    const parsedCashAmount = parseMoneyInput(draft.cashAmount);
    const parsedTransferAmount = parseMoneyInput(draft.transferAmount);

    if (draft.cashAmount.trim() && parsedCashAmount == null) {
      toast.error('Monto en efectivo invalido');
      return;
    }
    if (draft.transferAmount.trim() && parsedTransferAmount == null) {
      toast.error('Monto en transferencia invalido');
      return;
    }

    const cashAmount = draft.method === 'transfer' ? null : (draft.cashAmount.trim() ? parsedCashAmount : null);
    const transferAmount = draft.method === 'cash' ? null : (draft.transferAmount.trim() ? parsedTransferAmount : null);
    const total = cashAmount != null || transferAmount != null
      ? roundMoney((cashAmount ?? 0) + (transferAmount ?? 0))
      : null;

    if (draft.method === 'mixed' && total == null) {
      toast.error('Carga al menos un monto para el cobro combinado');
      return;
    }

    try {
      setSavingPaymentJobId(job.id);
      const updated = await updateJob(job.id, {
        chargedAmount: total,
        cashAmount,
        transferAmount,
      });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      setPaymentDrafts((prev) => {
        const next = { ...prev };
        if (total != null) {
          next[job.id] = buildPaymentDraft(updated);
        } else {
          delete next[job.id];
        }
        return next;
      });
      toast.success('Cobro actualizado');
    } catch {
      toast.error('No se pudo actualizar el cobro');
    } finally {
      setSavingPaymentJobId(null);
    }
  };

  const handleClearPayment = async (job: Job) => {
    try {
      setSavingPaymentJobId(job.id);
      const updated = await updateJob(job.id, {
        chargedAmount: null,
        cashAmount: null,
        transferAmount: null,
      });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      setPaymentDrafts((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      toast.success('Cobro eliminado');
    } catch {
      toast.error('No se pudo eliminar el cobro');
    } finally {
      setSavingPaymentJobId(null);
    }
  };

  const handleSaveDurationCorrection = async (job: Job, currentDurationMs: number | null) => {
    const startMs = getJobStartMs(job);
    if (startMs == null) {
      toast.error('Este flete no tiene inicio registrado');
      return;
    }

    const fallbackHours = currentDurationMs != null ? String(Number((currentDurationMs / 3600000).toFixed(2))) : '';
    const draft = (durationCorrectionDrafts[job.id] ?? fallbackHours).trim();
    const hours = parseDurationHours(draft);
    if (hours == null) {
      toast.error('Duracion invalida');
      return;
    }

    const durationMinutes = Math.max(1, Math.round(hours * 60));
    const endUnloadingAt = new Date(startMs + durationMinutes * 60000).toISOString();

    try {
      setSavingDurationJobId(job.id);
      const updated = await updateJob(job.id, {
        timestamps: {
          endUnloadingAt,
        },
      });
      setJobs((prev) => prev.map((item) => (item.id === job.id ? updated : item)));
      setDurationCorrectionDrafts((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      toast.success('Duracion actualizada');
    } catch {
      toast.error('No se pudo actualizar la duracion');
    } finally {
      setSavingDurationJobId(null);
    }
  };

  const handleDownloadHistory = async () => {
    try {
      const blob = await downloadJobsHistory();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'historial-fletes.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('No se pudo descargar el historial');
    }
  };

  const completedHistory = useMemo(() => {
    const entries = jobs
      .filter((job) => job.status === 'DONE')
      .map((job) => {
        const startMs = getJobStartMs(job);
        const endMs = getJobEndMs(job);
        const durationMs = startMs != null && endMs != null ? Math.max(0, endMs - startMs) : null;
        return { job, startMs, endMs, durationMs };
      });
    entries.sort((a, b) => (b.endMs ?? 0) - (a.endMs ?? 0));
    return entries;
  }, [jobs]);
  const jobDistanceKmById = useMemo(() => {
    const map = new Map<string, number>();
    jobs.forEach((job) => {
      const km = getJobDistanceKm(job);
      if (km != null && Number.isFinite(km)) {
        map.set(job.id, km);
      }
    });
    return map;
  }, [jobs]);
  const hasChargeOverrides = useMemo(
    () => completedHistory.some((entry) => getJobCollectedPayment(entry.job).total != null),
    [completedHistory],
  );
  const getEntryBilledHours = (entry: { job: Job; durationMs: number | null }) => {
    if (entry.durationMs != null) return getBilledHours(entry.durationMs);
    if (Number.isFinite(entry.job.estimatedDurationMinutes)) return getBilledHoursFromMinutes(entry.job.estimatedDurationMinutes as number);
    if (Number.isFinite(entry.job.hourlyBilledHours)) return entry.job.hourlyBilledHours as number;
    return null;
  };
  const getJobLongDistanceValue = (job: Job) => {
    if (!job.isLongDistance) return null;
    const pricePerKm = Number.isFinite(job.pricePerLongDistanceKmSnapshot)
      ? Number(job.pricePerLongDistanceKmSnapshot)
      : getJobLongDistancePricePerKmValue(job);
    if (pricePerKm == null) return null;
    const distanceKm = getJobDistanceKm(job);
    if (distanceKm == null || !Number.isFinite(distanceKm)) return null;
    return Math.round(distanceKm * pricePerKm);
  };
  const getEntryHourlyValue = (entry: { job: Job; durationMs: number | null }) => {
    if (entry.job.isLongDistance) {
      const longDistanceValue = getJobLongDistanceValue(entry.job);
      if (longDistanceValue != null) return longDistanceValue;
    }
    const billedHours = getEntryBilledHours(entry);
    if (entry.job.status === 'DONE' && Number.isFinite(entry.job.hourlyBaseAmount)) {
      return entry.job.hourlyBaseAmount as number;
    }
    const jobHourlyRate = getJobHourlyRateValue(entry.job);
    if (jobHourlyRate != null && billedHours != null) {
      return billedHours * jobHourlyRate;
    }
    if (Number.isFinite(entry.job.hourlyBaseAmount)) {
      return entry.job.hourlyBaseAmount as number;
    }
    return null;
  };
  const getEntryTotal = (entry: { job: Job; durationMs: number | null }) => {
    if (Number.isFinite(entry.job.manualPrice)) return Number(entry.job.manualPrice);
    if (entry.job.isLongDistance === true) {
      return getJobLongDistanceCalculatedTotal(entry.job);
    }
    const collectedPayment = getJobCollectedPayment(entry.job);
    if (collectedPayment.total != null) return collectedPayment.total;
    if (entry.job.isLongDistance) {
      return getJobLongDistanceValue(entry.job);
    }
    const billedHours = getEntryBilledHours(entry);
    if (billedHours == null) return null;
    const baseValue = getEntryHourlyValue(entry);
    if (baseValue == null) return null;
    const helpersCount = entry.job.helpersCount ?? 0;
    const effectiveHelperRate = entry.job.helperHourlyRateSnapshot ?? helperHourlyRateValue;
    const helpersValue = effectiveHelperRate != null && helpersCount > 0
      ? billedHours * effectiveHelperRate * helpersCount
      : 0;
    return baseValue + helpersValue;
  };
  const getEntryVehicle = (entry: { job: Job }) => {
    return getJobVehicle(entry.job);
  };
  const isOwnerAccountDriver = (driver: Driver | null) => String(driver?.code ?? '').trim() === OWNER_ACCOUNT_DRIVER_CODE;
  const isExternalDriver = (driver: Driver | null) => !!driver && !isOwnerAccountDriver(driver);
  const getDriverShareRatioByVehicle = (vehicle: Vehicle | null, driver: Driver | null) => {
    if (isOwnerAccountDriver(driver)) return 0;
    if (vehicle?.ownershipType === 'driver') return driverVehicleDriverShareRatio;
    return ownerVehicleDriverShareRatio;
  };
  const getEntryCompanyHourlyMargin = (
    entry: { job: Job; durationMs: number | null },
    hourlyValue: number,
    driver: Driver | null,
    vehicle: Vehicle | null,
  ) => {
    if (!isExternalDriver(driver)) return hourlyValue;
    const billedHours = getEntryBilledHours(entry);
    if (vehicle?.ownershipType === 'driver' && billedHours != null && !entry.job.isLongDistance) {
      return roundMoney(Math.min(hourlyValue, billedHours * getVehicleCompanyHourlyMargin(vehicle)));
    }
    const driverShareRatio = getDriverShareRatioByVehicle(vehicle, driver);
    return roundMoney(hourlyValue - (hourlyValue * driverShareRatio));
  };
  const getSchedulingAssistantCost = () => SCHEDULING_ASSISTANT_COST_PER_JOB;
  const getPaidHelpersCountForOwner = (helpersCount: number) => {
    if (helpersCount <= 0) return 0;
    return helpersCount >= 2 ? helpersCount - 1 : helpersCount;
  };
  const getEntryHourDistribution = (entry: { job: Job; durationMs: number | null }) => {
    const hourlyValue = getEntryHourlyValue(entry);
    if (hourlyValue == null) return null;
    const driver = entry.job.driverId ? driversById.get(entry.job.driverId) ?? null : null;
    const vehicle = getEntryVehicle(entry);
    if (isExternalDriver(driver)) {
      const ownerShare = getEntryCompanyHourlyMargin(entry, hourlyValue, driver, vehicle);
      const driverShare = roundMoney(Math.max(0, hourlyValue - ownerShare));
      return {
        hourlyValue,
        driverShare,
        ownerShare,
        driverShareRatio: hourlyValue > 0 ? driverShare / hourlyValue : 0,
        vehicle,
      };
    }
    const canUseStoredShareAmounts = Number.isFinite(entry.job.driverShareAmount)
      && Number.isFinite(entry.job.companyShareAmount)
      && Number.isFinite(entry.job.hourlyBaseAmount)
      && Math.abs((entry.job.hourlyBaseAmount as number) - hourlyValue) < 0.01;
    if (canUseStoredShareAmounts) {
      const storedDriverShare = entry.job.driverShareAmount as number;
      const storedOwnerShare = entry.job.companyShareAmount as number;
      const storedRatio = Number.isFinite(entry.job.driverShareRatio)
        ? (entry.job.driverShareRatio as number)
        : hourlyValue > 0
          ? storedDriverShare / hourlyValue
          : 0;
      return {
        hourlyValue,
        driverShare: storedDriverShare,
        ownerShare: storedOwnerShare,
        driverShareRatio: storedRatio,
        vehicle,
      };
    }
    const driverShareRatio = getDriverShareRatioByVehicle(vehicle, driver);
    const driverShare = hourlyValue * driverShareRatio;
    return {
      hourlyValue,
      driverShare,
      ownerShare: hourlyValue - driverShare,
      driverShareRatio,
      vehicle,
    };
  };
  const getEntryCompanyRevenue = (entry: { job: Job; durationMs: number | null }) => {
    const revenue = getEntryTotal(entry);
    if (revenue == null) return null;
    const driver = entry.job.driverId ? driversById.get(entry.job.driverId) ?? null : null;
    if (!isExternalDriver(driver)) return revenue;
    if (entry.job.isLongDistance) return roundMoney(revenue * 0.3);

    const hourlyDistribution = getEntryHourDistribution(entry);
    const baseValue = getEntryHourlyValue(entry);
    const companyHourlyRevenue = hourlyDistribution?.ownerShare ?? baseValue ?? revenue;
    return Math.max(0, Math.min(revenue, companyHourlyRevenue));
  };
  const getEntryExternalHelperRevenue = (entry: { job: Job; durationMs: number | null }, driver: Driver | null) => {
    if (!isExternalDriver(driver)) return 0;
    const revenue = getEntryTotal(entry);
    const baseValue = getEntryHourlyValue(entry);
    return revenue != null && baseValue != null ? Math.max(0, revenue - baseValue) : 0;
  };
  const getEntryDriverDebt = (entry: { job: Job; durationMs: number | null }, driver: Driver | null) => {
    if (entry.job.isLongDistance && isExternalDriver(driver)) {
      const finalPrice = getEntryTotal(entry);
      const collectedTotal = getJobCollectedPayment(entry.job).total;
      const ownerDebt = finalPrice != null ? roundMoney(finalPrice * 0.3) : null;
      return {
        collectedTotal,
        driverKept: collectedTotal != null && ownerDebt != null ? roundMoney(Math.max(0, collectedTotal - ownerDebt)) : null,
        ownerDebt,
      };
    }
    const payment = getJobCollectedPayment(entry.job);
    const collectedTotal = payment.total;
    if (collectedTotal == null) {
      return {
        collectedTotal: null,
        driverKept: null,
        ownerDebt: null,
      };
    }
    if (!isExternalDriver(driver)) {
      return {
        collectedTotal,
        driverKept: collectedTotal,
        ownerDebt: 0,
      };
    }
    const hourlyDistribution = getEntryHourDistribution(entry);
    const driverShare = Math.max(0, hourlyDistribution?.driverShare ?? 0);
    const helperRevenue = getEntryExternalHelperRevenue(entry, driver);
    const driverKept = roundMoney(Math.min(collectedTotal, driverShare + helperRevenue));
    const ownerDebt = roundMoney(Math.max(0, collectedTotal - driverKept));
    return {
      collectedTotal,
      driverKept,
      ownerDebt,
    };
  };
  const getEntryExpenseBreakdown = (entry: { job: Job; durationMs: number | null }) => {
    const billedHours = getEntryBilledHours(entry);
    const driver = entry.job.driverId ? driversById.get(entry.job.driverId) ?? null : null;
    if (entry.job.isLongDistance && isExternalDriver(driver)) {
      return {
        driverShare: 0,
        helpersCost: 0,
        timeCost: 0,
        fuelCost: 0,
        schedulingCost: 0,
        total: 0,
        missingTimeCost: false,
        missingFuelCost: false,
      };
    }
    const helpersCount = entry.job.helpersCount ?? 0;
    const durationHours = entry.durationMs != null
      ? entry.durationMs / 3600000
      : Number.isFinite(entry.job.estimatedDurationMinutes)
        ? (entry.job.estimatedDurationMinutes as number) / 60
        : null;
    const distanceKm = jobDistanceKmById.get(entry.job.id) ?? null;
    const hourlyDistribution = getEntryHourDistribution(entry);
    const driverShare = isExternalDriver(driver) ? 0 : (hourlyDistribution?.driverShare ?? 0);
    const ownerPaysHelpers = isOwnerAccountDriver(driver);
    const paidHelpersCount = ownerPaysHelpers ? getPaidHelpersCountForOwner(helpersCount) : 0;
    const effectiveEntryHelperRate = entry.job.helperHourlyRateSnapshot ?? helperHourlyRateValue;
    const helpersCost = effectiveEntryHelperRate != null && paidHelpersCount > 0 && billedHours != null
      ? billedHours * effectiveEntryHelperRate * paidHelpersCount
      : 0;
    const timeCost = tripCostPerHourValue != null && durationHours != null && Number.isFinite(durationHours)
      ? durationHours * tripCostPerHourValue
      : 0;
    const costPerKm = getJobCostPerKmValue(entry.job);
    const fuelCost = !isExternalDriver(driver) && costPerKm != null && distanceKm != null && Number.isFinite(distanceKm)
      ? distanceKm * costPerKm
      : 0;
    const schedulingCost = getSchedulingAssistantCost();

    return {
      driverShare,
      helpersCost,
      timeCost,
      fuelCost,
      schedulingCost,
      total: driverShare + helpersCost + timeCost + fuelCost + schedulingCost,
      missingTimeCost: tripCostPerHourValue != null && (durationHours == null || !Number.isFinite(durationHours)),
      missingFuelCost: costPerKm != null && !isExternalDriver(driver) && (distanceKm == null || !Number.isFinite(distanceKm)),
    };
  };
  const getEntryNetTotal = (entry: { job: Job; durationMs: number | null }) => {
    const companyRevenue = getEntryCompanyRevenue(entry);
    if (companyRevenue == null) return null;
    const expenses = getEntryExpenseBreakdown(entry);
    return companyRevenue - expenses.total;
  };
  const getJobEstimatedTotal = (job: Job) => {
    if (Number.isFinite(job.manualPrice)) return Number(job.manualPrice);
    if (job.isLongDistance === true) {
      return getJobLongDistanceCalculatedTotal(job);
    }
    const collectedPayment = getJobCollectedPayment(job);
    if (collectedPayment.total != null) return collectedPayment.total;
    if (job.isLongDistance) {
      return getJobLongDistanceValue(job);
    }
    const billedHours = getBilledHoursFromMinutes(getEstimatedDurationMinutes(job));
    const jobHourlyRate = getJobHourlyRateValue(job);
    if (jobHourlyRate == null || billedHours == null) return null;
    const helpersCount = job.helpersCount ?? 0;
    const effectiveHelperRate = job.helperHourlyRateSnapshot ?? helperHourlyRateValue;
    const helpersValue = effectiveHelperRate != null && helpersCount > 0
      ? billedHours * effectiveHelperRate * helpersCount
      : 0;
    return billedHours * jobHourlyRate + helpersValue;
  };
  const getCalendarCardAmount = (item: CalendarJob) => {
    const driver = item.job.driverId ? driversById.get(item.job.driverId) ?? null : null;
    if (isExternalDriver(driver) && item.job.status === 'DONE' && !item.job.isLongDistance) {
      const storedShare = getCompletedCalendarOwnerShare(item.job);
      if (storedShare != null) return storedShare;
      const startMs = getJobStartMs(item.job);
      const endMs = getJobEndMs(item.job);
      const durationMs = startMs != null && endMs != null ? Math.max(0, endMs - startMs) : null;
      const actualShare = getEntryCompanyRevenue({ job: item.job, durationMs });
      if (actualShare != null) return roundMoney(actualShare);
    }
    const estimate = getJobEstimatedTotal(item.job);
    if (estimate == null) return null;
    if (!isExternalDriver(driver)) return estimate;
    if (item.job.isLongDistance) return roundMoney(estimate * 0.3);
    const vehicle = getJobVehicle(item.job);
    const billedHours = getBilledHoursFromMinutes(item.durationMinutes);
    const jobHourlyRate = getJobHourlyRateValue(item.job);
    const hourlyBase = billedHours != null && jobHourlyRate != null ? billedHours * jobHourlyRate : null;
    if (vehicle?.ownershipType === 'driver' && billedHours != null) {
      return roundMoney(Math.min(hourlyBase ?? estimate, billedHours * getVehicleCompanyHourlyMargin(vehicle)));
    }
    return roundMoney(hourlyBase != null
      ? hourlyBase * (1 - getDriverShareRatioByVehicle(vehicle, driver))
      : estimate);
  };
  const getCalendarCardLabel = (item: CalendarJob) => {
    const amount = getCalendarCardAmount(item);
    return amount != null ? currencyFormatter.format(amount) : null;
  };
  const getCalendarLongDistanceDetails = (job: Job) => {
    if (!job.isLongDistance) return null;
    const distanceKm = getJobPlannedDistanceKm(job);
    const total = getJobEstimatedTotal(job);
    const vehicle = getJobVehicle(job);
    let ownerLabel = null;
    if (total != null && job.driverId) {
      const ownerRatio = vehicle?.ownershipType === 'driver'
        ? (1 - driverVehicleDriverShareRatio)
        : (1 - ownerVehicleDriverShareRatio);
      ownerLabel = currencyFormatter.format(Math.round(total * ownerRatio));
    }
    return {
      distanceLabel: distanceKm != null && Number.isFinite(distanceKm)
        ? `${decimalFormatter.format(distanceKm)} km`
        : 'Km N/D',
      totalLabel: total != null ? currencyFormatter.format(total) : 'Precio N/D',
      ownerLabel,
    };
  };
  const hourlyRateLabel = hourlyRateValue != null ? currencyFormatter.format(hourlyRateValue) : '--';
  const helperHourlyRateLabel = helperHourlyRateValue != null ? currencyFormatter.format(helperHourlyRateValue) : '--';
  const ownerVehicleDriverShareLabel = percentFormatter.format(ownerVehicleDriverShareRatio);
  const driverOwnedVehicleCompanyMarginLabel = currencyFormatter.format(DRIVER_OWNED_VEHICLE_COMPANY_HOURLY_MARGIN);
  const now = new Date();
  const currentMonthLabel = monthFormatter.format(now);
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const currentMonthKey = buildMonthKey(now);
  const daysElapsedInMonth = Math.max(1, now.getDate());
  const recentAdvertisingMonths = useMemo(
    () => buildRecentMonthOptions(now, 12),
    [currentMonth, currentYear],
  );
  const advertisingCostByMonth = useMemo(() => ({
    ...advertisingMonthlyCosts,
    ...(advertisingMonthlyCostValue != null ? { [currentMonthKey]: advertisingMonthlyCostValue } : {}),
  }), [advertisingMonthlyCosts, advertisingMonthlyCostValue, currentMonthKey]);
  const completedThisMonth = useMemo(() => (
    completedHistory.filter((entry) => {
      if (entry.endMs == null) return false;
      const endDate = new Date(entry.endMs);
      return endDate.getMonth() === currentMonth && endDate.getFullYear() === currentYear;
    })
  ), [completedHistory, currentMonth, currentYear]);
  const advertisingBillingDays = Math.min(30, Math.ceil(daysElapsedInMonth / 7) * 7);
  const currentAdvertisingMonthlyCost = advertisingCostByMonth[currentMonthKey] ?? null;
  const advertisingCostToDate = currentAdvertisingMonthlyCost != null
    ? (currentAdvertisingMonthlyCost / 30) * advertisingBillingDays
    : null;
  const advertisingCostPerClient = advertisingCostToDate != null && completedThisMonth.length > 0
    ? advertisingCostToDate / completedThisMonth.length
    : null;
  const distanceStats = useMemo(() => {
    let total = 0;
    let count = 0;
    let realCount = 0;
    completedThisMonth.forEach((entry) => {
      const km = jobDistanceKmById.get(entry.job.id);
      if (km == null || !Number.isFinite(km)) return;
      total += km;
      count += 1;
      if (Number.isFinite(entry.job.distanceKm) || Number.isFinite(entry.job.distanceMeters)) {
        realCount += 1;
      }
    });
    const average = count > 0 ? total / count : null;
    return { total: count > 0 ? total : null, average, count, realCount };
  }, [completedThisMonth, jobDistanceKmById]);
  const tripsToday = useMemo(() => {
    const today = startOfDay(now);
    return completedHistory.filter((entry) => entry.endMs != null && isSameDay(new Date(entry.endMs), today)).length;
  }, [completedHistory, now]);
  const tripsPerDayAvg = completedThisMonth.length / daysElapsedInMonth;
  const monthlyOverheadCostPerTrip = completedThisMonth.length > 0
    ? ((fixedMonthlyCostValue ?? 0) + (advertisingCostToDate ?? 0)) / completedThisMonth.length
    : 0;
  const realHourlyStats = useMemo(() => {
    let revenueTotal = 0;
    let hoursTotal = 0;
    let trips = 0;
    completedHistory.forEach((entry) => {
      const revenue = getEntryCompanyRevenue(entry);
      if (revenue == null || entry.durationMs == null) return;
      const hours = entry.durationMs / 3600000;
      if (!Number.isFinite(hours) || hours <= 0) return;
      revenueTotal += revenue;
      hoursTotal += hours;
      trips += 1;
    });
    const value = hoursTotal > 0 ? revenueTotal / hoursTotal : null;
    return { value, hoursTotal, trips };
  }, [completedHistory, hourlyRateValue, helperHourlyRateValue, vehiclesById, driversById]);
  const netMarginStats = useMemo(() => {
    let total = 0;
    let count = 0;
    completedThisMonth.forEach((entry) => {
      const netBeforeOverhead = getEntryNetTotal(entry);
      if (netBeforeOverhead == null) return;
      const net = netBeforeOverhead - monthlyOverheadCostPerTrip;
      total += net;
      count += 1;
    });
    return { average: count > 0 ? total / count : null, count };
  }, [
    completedThisMonth,
    monthlyOverheadCostPerTrip,
    jobDistanceKmById,
    tripCostPerHourValue,
    tripCostPerKmValue,
    hourlyRateValue,
    helperHourlyRateValue,
    vehiclesById,
    driversById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const recurringClientStats = useMemo(() => {
    const counts = new Map<string, number>();
    completedHistory.forEach((entry) => {
      const rawPhone = entry.job.clientPhone?.trim();
      if (!rawPhone) return;
      const normalized = rawPhone.replace(/\D/g, '');
      const key = normalized || rawPhone;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    const total = counts.size;
    let recurring = 0;
    counts.forEach((count) => {
      if (count > 1) recurring += 1;
    });
    const percent = total > 0 ? recurring / total : null;
    return { percent, total, recurring };
  }, [completedHistory]);
  const realHourlyLabel = realHourlyStats.value != null ? `${currencyFormatter.format(realHourlyStats.value)}/h` : 'N/D';
  const netMarginLabel = netMarginStats.average != null ? currencyFormatter.format(netMarginStats.average) : 'N/D';
  const tripsPerDayLabel = Number.isFinite(tripsPerDayAvg) ? decimalFormatter.format(tripsPerDayAvg) : 'N/D';
  const distanceTotalLabel = distanceStats.total != null ? `${decimalFormatter.format(distanceStats.total)} km` : 'N/D';
  const distanceAvgLabel = distanceStats.average != null ? `${decimalFormatter.format(distanceStats.average)} km/viaje` : 'N/D';
  const recurringPercentLabel = recurringClientStats.percent != null
    ? percentFormatter.format(recurringClientStats.percent)
    : 'N/D';
  const fixedMonthlyCostLabel = fixedMonthlyCostValue != null
    ? currencyFormatter.format(fixedMonthlyCostValue)
    : 'Sin configurar';
  const advertisingMonthlyCostLabel = currentAdvertisingMonthlyCost != null
    ? currencyFormatter.format(currentAdvertisingMonthlyCost)
    : 'Sin configurar';
  const advertisingCostPerClientLabel = currentAdvertisingMonthlyCost == null
    ? 'Sin configurar'
    : advertisingCostPerClient != null
      ? currencyFormatter.format(advertisingCostPerClient)
      : 'N/D';
  const operationsBaseLocationLabel = operationsBaseLocation?.address ?? 'Sin configurar';
  const costPerHourLabel = tripCostPerHourValue != null ? `${currencyFormatter.format(tripCostPerHourValue)}/h` : null;
  const costPerKmLabel = tripCostPerKmValue != null ? `${currencyFormatter.format(tripCostPerKmValue)}/km` : null;
  const variableCostLabel = [costPerHourLabel, costPerKmLabel].filter(Boolean).join(' + ');
  const farthestPointLabel = baseTravelEstimate?.farthestPoint === 'pickup' ? 'Origen' : 'Destino';
  const farthestBaseTravelLabel = baseTravelEstimate?.farthestMinutes != null
    ? `${baseTravelEstimate.farthestMinutes} min`
    : 'No disponible';
  const farthestBaseTravelDistanceLabel = baseTravelEstimate?.farthestKm != null
    ? `${decimalFormatter.format(baseTravelEstimate.farthestKm)} km`
    : 'N/D';
  const pickupBaseTravelLabel = baseTravelEstimate?.pickupMinutes != null
    ? `${baseTravelEstimate.pickupMinutes} min`
    : 'N/D';
  const dropoffBaseTravelLabel = baseTravelEstimate?.dropoffMinutes != null
    ? `${baseTravelEstimate.dropoffMinutes} min`
    : 'N/D';
  const tripTravelLabel = baseTravelEstimate?.tripMinutes != null
    ? `${baseTravelEstimate.tripMinutes} min`
    : 'N/D';
  const tripTravelDistanceLabel = baseTravelEstimate?.tripKm != null
    ? `${decimalFormatter.format(baseTravelEstimate.tripKm)} km`
    : 'N/D';
  const newJobSelectedVehicle = newJobVehicleId ? vehiclesById.get(newJobVehicleId) ?? null : null;
  const newJobEstimatedHoursValue = parseDurationHours(newJobEstimatedDurationHours.trim());
  const newJobEstimatedMinutes = newJobEstimatedHoursValue != null
    ? Math.max(1, Math.round(newJobEstimatedHoursValue * 60))
    : null;
  const newJobHelpersCountValue = newJobHelpersCount.trim()
    ? Number.parseInt(newJobHelpersCount.trim(), 10)
    : 0;
  const newJobHelpersCountValid = Number.isInteger(newJobHelpersCountValue) && newJobHelpersCountValue >= 0;
  const newJobDistanceKm = pickup && dropoff
    ? baseTravelEstimate?.tripKm
      ?? getJobDistanceKm({
        id: 'preview',
        clientName: '',
        pickup,
        dropoff,
        extraStops,
        status: 'PENDING',
        flags: { nearPickupSent: false, arrivedPickupSent: false, nearDropoffSent: false, arrivedDropoffSent: false },
        timestamps: {},
        createdAt: '',
        updatedAt: '',
      } as Job)
    : null;
  const newJobDistantBaseExtraMinutes = baseTravelEstimate?.farthestMinutes != null && baseTravelEstimate.farthestMinutes > 15
    ? baseTravelEstimate.farthestMinutes
    : 0;
  const newJobPreview: NewJobPricePreview | null = (() => {
    if (!pickup || !dropoff || !newJobSelectedVehicle) return null;
    if (!newJobHelpersCountValid) {
      return { ready: false, message: 'Cantidad de ayudantes invalida.' };
    }
    if (newJobIsLongDistance) {
      const pricePerKm = Number.isFinite(newJobSelectedVehicle.pricePerLongDistanceKm)
        ? Number(newJobSelectedVehicle.pricePerLongDistanceKm)
        : null;
      if (newJobDistanceKm == null || pricePerKm == null) {
        return { ready: false, message: 'Falta distancia o precio por km larga distancia del vehiculo.' };
      }
      return {
        ready: true,
        mode: 'long-distance' as const,
        total: roundMoney(newJobDistanceKm * pricePerKm),
        distanceKm: newJobDistanceKm,
        pricePerKm,
      };
    }
    if (newJobEstimatedMinutes == null) {
      return { ready: false, message: 'Ingresa una duracion estimada valida.' };
    }
    const hourlyRate = Number.isFinite(newJobSelectedVehicle.hourlyRate)
      ? Number(newJobSelectedVehicle.hourlyRate)
      : hourlyRateValue;
    if (hourlyRate == null) {
      return { ready: false, message: 'Falta precio por hora del vehiculo o precio global.' };
    }
    const chargeableMinutes = newJobEstimatedMinutes + newJobDistantBaseExtraMinutes;
    const billedHours = getBilledHoursFromMinutes(chargeableMinutes);
    if (billedHours == null) {
      return { ready: false, message: 'No se pudo calcular las horas facturables.' };
    }
    const helpersAmount = helperHourlyRateValue != null && newJobHelpersCountValue > 0
      ? billedHours * helperHourlyRateValue * newJobHelpersCountValue
      : 0;
    const baseAmount = billedHours * hourlyRate;
    return {
      ready: true,
      mode: 'hourly' as const,
      total: roundMoney(baseAmount + helpersAmount),
      baseAmount: roundMoney(baseAmount),
      helpersAmount: roundMoney(helpersAmount),
      billedHours,
      hourlyRate,
      distantBaseExtraMinutes: newJobDistantBaseExtraMinutes,
    };
  })();
  const realHourlyMeta = realHourlyStats.trips > 0
    ? `Basado en ${realHourlyStats.trips} viajes y ${decimalFormatter.format(realHourlyStats.hoursTotal)} h.`
    : 'Sin tiempos suficientes.';
  const netMarginMeta = netMarginStats.count > 0
    ? `Promedio ${currentMonthLabel}, ${netMarginStats.count} viajes.`
    : 'Sin datos para calcular margen.';
  const tripsPerDayMeta = `Promedio ${currentMonthLabel}. Hoy: ${tripsToday}.`;
  const distanceMeta = distanceStats.count > 0 && distanceStats.average != null
    ? `Promedio ${currentMonthLabel}: ${distanceAvgLabel}${distanceStats.realCount < distanceStats.count ? ` (${distanceStats.realCount} con GPS)` : ''}`
    : `Sin datos de distancia ${currentMonthLabel}.`;
  const advertisingCostPerClientMeta = currentAdvertisingMonthlyCost == null
    ? 'Carga el costo mensual de publicidad.'
    : completedThisMonth.length > 0
      ? `${completedThisMonth.length} fletes en ${currentMonthLabel}; ${advertisingBillingDays}/30 dias de publicidad.`
      : `Sin fletes completados en ${currentMonthLabel}.`;
  const recurringMeta = recurringClientStats.total > 0
    ? `${recurringClientStats.recurring} de ${recurringClientStats.total} con telefono.`
    : 'Sin telefonos cargados.';
  const monthlyGrossTotal = useMemo(() => {
    if (hourlyRateValue == null && !hasVehicleHourlyRates && !hasChargeOverrides) return null;
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    return completedHistory.reduce((sum, entry) => {
      if (entry.endMs == null) return sum;
      const endDate = new Date(entry.endMs);
      if (endDate.getMonth() !== month || endDate.getFullYear() !== year) return sum;
      const total = getEntryCompanyRevenue(entry);
      return total != null ? sum + total : sum;
    }, 0);
  }, [
    completedHistory,
    hourlyRateValue,
    helperHourlyRateValue,
    hasVehicleHourlyRates,
    hasChargeOverrides,
    vehiclesById,
    driversById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const monthlyGrossLabel = monthlyGrossTotal != null
    ? currencyFormatter.format(monthlyGrossTotal)
    : 'Configura el precio';
  const monthlyExpenseBreakdown = useMemo(() => {
    const summary = {
      gross: 0,
      driverShare: 0,
      helpersCost: 0,
      timeCost: 0,
      fuelCost: 0,
      schedulingCost: 0,
      fixedCost: fixedMonthlyCostValue ?? 0,
      advertisingCost: advertisingCostToDate ?? 0,
      trips: 0,
      missingTimeCost: 0,
      missingFuelCost: 0,
    };

    completedThisMonth.forEach((entry) => {
      const revenue = getEntryCompanyRevenue(entry);
      if (revenue == null) return;
      const expenses = getEntryExpenseBreakdown(entry);
      summary.gross += revenue;
      summary.driverShare += expenses.driverShare;
      summary.helpersCost += expenses.helpersCost;
      summary.timeCost += expenses.timeCost;
      summary.fuelCost += expenses.fuelCost;
      summary.schedulingCost += expenses.schedulingCost;
      summary.trips += 1;
      if (expenses.missingTimeCost) summary.missingTimeCost += 1;
      if (expenses.missingFuelCost) summary.missingFuelCost += 1;
    });

    const variableExpenses = summary.driverShare
      + summary.helpersCost
      + summary.timeCost
      + summary.fuelCost
      + summary.schedulingCost;
    const totalExpenses = variableExpenses + summary.fixedCost + summary.advertisingCost;
    const net = summary.gross - totalExpenses;
    const percentOfGross = (value: number) => (summary.gross > 0 ? value / summary.gross : null);
    const rows = [
      { key: 'driver', label: 'Choferes y reparto', value: summary.driverShare, color: expensePieColors[0] },
      { key: 'helpers', label: 'Ayudantes', value: summary.helpersCost, color: expensePieColors[1] },
      { key: 'time', label: 'Costo por hora', value: summary.timeCost, color: expensePieColors[2] },
      { key: 'fuel', label: 'Costo por km', value: summary.fuelCost, color: expensePieColors[3] },
      { key: 'scheduling', label: 'Gestion de agenda', value: summary.schedulingCost, color: expensePieColors[4] },
      { key: 'fixed', label: 'Costo fijo mensual', value: summary.fixedCost, color: expensePieColors[5] },
      { key: 'advertising', label: 'Publicidad', value: summary.advertisingCost, color: expensePieColors[6] },
    ].map((row) => {
      const ratio = percentOfGross(row.value);
      return {
        ...row,
        amountLabel: currencyFormatter.format(roundMoney(row.value)),
        percentLabel: ratio != null ? percentFormatter.format(ratio) : 'N/D',
        width: `${Math.min(100, Math.max(0, (ratio ?? 0) * 100))}%`,
      };
    });
    let pieCursor = 0;
    const pieRows = rows
      .filter((row) => row.value > 0 && totalExpenses > 0)
      .map((row) => {
        const start = pieCursor;
        const end = pieCursor + row.value / totalExpenses;
        pieCursor = end;
        return {
          ...row,
          path: describePieSlice(start, end),
          expensePercentLabel: percentFormatter.format(row.value / totalExpenses),
        };
      });

    return {
      ...summary,
      variableExpenses: roundMoney(variableExpenses),
      totalExpenses: roundMoney(totalExpenses),
      net: roundMoney(net),
      expenseRatio: percentOfGross(totalExpenses),
      netRatio: percentOfGross(net),
      rows,
      pieRows,
    };
  }, [
    completedThisMonth,
    fixedMonthlyCostValue,
    advertisingCostToDate,
    hourlyRateValue,
    helperHourlyRateValue,
    tripCostPerHourValue,
    tripCostPerKmValue,
    jobDistanceKmById,
    vehiclesById,
    driversById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const monthlyExpenseGrossLabel = currencyFormatter.format(roundMoney(monthlyExpenseBreakdown.gross));
  const monthlyExpenseTotalLabel = currencyFormatter.format(monthlyExpenseBreakdown.totalExpenses);
  const monthlyExpenseNetLabel = currencyFormatter.format(monthlyExpenseBreakdown.net);
  const monthlyExpenseRatioLabel = monthlyExpenseBreakdown.expenseRatio != null
    ? percentFormatter.format(monthlyExpenseBreakdown.expenseRatio)
    : 'N/D';
  const monthlyExpenseNetRatioLabel = monthlyExpenseBreakdown.netRatio != null
    ? percentFormatter.format(monthlyExpenseBreakdown.netRatio)
    : 'N/D';
  const monthlyExpenseMeta = monthlyExpenseBreakdown.trips > 0
    ? `${monthlyExpenseBreakdown.trips} fletes cerrados en ${currentMonthLabel}.`
    : `Sin fletes cerrados en ${currentMonthLabel}.`;
  const dailyRevenueSeries = useMemo(() => {
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const series = Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return { key, day, total: 0, net: 0 };
    });
    const byKey = new Map(series.map((item) => [item.key, item]));
    completedHistory.forEach((entry) => {
      if (entry.endMs == null) return;
      const endDate = new Date(entry.endMs);
      if (endDate.getMonth() !== month || endDate.getFullYear() !== year) return;
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
      const target = byKey.get(key);
      if (!target) return;
      const total = getEntryCompanyRevenue(entry);
      if (total == null) return;
      target.total += total;
      const net = getEntryNetTotal(entry);
      if (net != null) {
        target.net += net - monthlyOverheadCostPerTrip;
      }
    });
    let runningTotal = 0;
    let runningNet = 0;
    return series.map((item) => {
      runningTotal += item.total;
      runningNet += item.net;
      return { ...item, total: runningTotal, net: runningNet };
    });
  }, [
    completedHistory,
    hourlyRateValue,
    helperHourlyRateValue,
    tripCostPerKmValue,
    jobDistanceKmById,
    vehiclesById,
    driversById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
    tripCostPerHourValue,
    monthlyOverheadCostPerTrip,
  ]);
  const dailyRevenueMaxValue = useMemo(() => {
    const maxValue = Math.max(0, ...dailyRevenueSeries.map((item) => Math.max(item.total, item.net)));
    return maxValue;
  }, [dailyRevenueSeries]);
  const dailyTotalLabel = dailyRevenueSeries.length > 0
    ? currencyFormatter.format(dailyRevenueSeries[dailyRevenueSeries.length - 1].total)
    : currencyFormatter.format(0);
  const dailyNetLabel = dailyRevenueSeries.length > 0
    ? currencyFormatter.format(dailyRevenueSeries[dailyRevenueSeries.length - 1].net)
    : currencyFormatter.format(0);
  const dailyRevenueScaleMax = dailyRevenueMaxValue > 0 ? dailyRevenueMaxValue : 1;
  const dailyRevenueTicks = useMemo(() => {
    const steps = 4;
    const maxValue = dailyRevenueMaxValue;
    return Array.from({ length: steps + 1 }, (_, index) => {
      const value = maxValue > 0 ? (maxValue * (steps - index)) / steps : 0;
      return { value, label: formatCurrencyTick(value) };
    });
  }, [dailyRevenueMaxValue]);
  const weeklyAdvertisingSeries = useMemo(() => {
    const currentWeekStart = startOfWeek(now);
    const rangeEnd = addDays(startOfDay(now), 1);
    const weekStarts = Array.from({ length: 52 }, (_, index) => addDays(currentWeekStart, -7 * (51 - index)));
    return weekStarts.map((weekStart) => {
      const weekEnd = addDays(weekStart, 7);
      const effectiveEnd = weekEnd < rangeEnd ? weekEnd : rangeEnd;
      const count = completedHistory.filter((entry) => (
        entry.endMs != null &&
        entry.endMs >= weekStart.getTime() &&
        entry.endMs < effectiveEnd.getTime()
      )).length;
      let advertisingCost = 0;
      let missingCost = false;
      for (let cursor = startOfDay(weekStart); cursor < effectiveEnd; cursor = addDays(cursor, 1)) {
        const monthCost = advertisingCostByMonth[buildMonthKey(cursor)];
        if (monthCost == null) {
          missingCost = true;
        } else {
          advertisingCost += monthCost / 30;
        }
      }
      const value = !missingCost && count > 0 ? advertisingCost / count : null;
      return {
        key: buildDateKey(weekStart),
        weekStart,
        weekEnd,
        label: `${String(weekStart.getDate()).padStart(2, '0')} ${monthShortFormatter.format(weekStart)}`,
        count,
        advertisingCost,
        missingCost,
        value,
      };
    });
  }, [advertisingCostByMonth, completedHistory, now]);
  const weeklyAdvertisingMaxValue = useMemo(() => {
    const values = weeklyAdvertisingSeries
      .map((item) => item.value)
      .filter((value): value is number => value != null && Number.isFinite(value));
    return Math.max(0, ...values);
  }, [weeklyAdvertisingSeries]);
  const weeklyAdvertisingScaleMax = weeklyAdvertisingMaxValue > 0 ? weeklyAdvertisingMaxValue : 1;
  const weeklyAdvertisingTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, index) => {
      const value = weeklyAdvertisingMaxValue > 0 ? (weeklyAdvertisingMaxValue * (steps - index)) / steps : 0;
      return { value, label: formatCurrencyTick(value) };
    });
  }, [weeklyAdvertisingMaxValue]);
  const weeklyAdvertisingSegments = useMemo(() => {
    const segments: Array<Array<{ item: typeof weeklyAdvertisingSeries[number]; index: number }>> = [];
    let currentSegment: Array<{ item: typeof weeklyAdvertisingSeries[number]; index: number }> = [];
    weeklyAdvertisingSeries.forEach((item, index) => {
      if (item.value == null) {
        if (currentSegment.length > 0) {
          segments.push(currentSegment);
          currentSegment = [];
        }
        return;
      }
      currentSegment.push({ item, index });
    });
    if (currentSegment.length > 0) segments.push(currentSegment);
    return segments;
  }, [weeklyAdvertisingSeries]);
  const latestWeeklyAdvertisingPoint = [...weeklyAdvertisingSeries].reverse().find((item) => item.value != null) ?? null;
  const weeklyAdvertisingLatestLabel = latestWeeklyAdvertisingPoint?.value != null
    ? currencyFormatter.format(latestWeeklyAdvertisingPoint.value)
    : 'N/D';
  const weeklyAdvertisingMeta = latestWeeklyAdvertisingPoint != null
    ? `${latestWeeklyAdvertisingPoint.count} fletes en la semana del ${latestWeeklyAdvertisingPoint.label}.`
    : 'Carga costos mensuales de publicidad y fletes completados.';
  const monthlyRevenueSeries = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (11 - index), 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const label = `${monthShortFormatter.format(date)} ${String(date.getFullYear()).slice(-2)}`;
      return { key, label, total: 0, net: 0 };
    });
    const byKey = new Map(months.map((item) => [item.key, item]));
    completedHistory.forEach((entry) => {
      if (entry.endMs == null) return;
      const endDate = new Date(entry.endMs);
      const key = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}`;
      const target = byKey.get(key);
      if (!target) return;
      const total = getEntryCompanyRevenue(entry);
      if (total == null) return;
      target.total += total;
      const net = getEntryNetTotal(entry);
      if (net != null) {
        target.net += net;
      }
    });
    return months.map((item) => {
      if (item.total <= 0) return item;
      const monthlyAdvertisingCost = advertisingCostByMonth[item.key] ?? 0;
      return {
        ...item,
        net: item.net - (fixedMonthlyCostValue ?? 0) - monthlyAdvertisingCost,
      };
    });
  }, [
    completedHistory,
    hourlyRateValue,
    helperHourlyRateValue,
    fixedMonthlyCostValue,
    advertisingCostByMonth,
    tripCostPerHourValue,
    tripCostPerKmValue,
    jobDistanceKmById,
    vehiclesById,
    driversById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const monthlyRevenueMaxValue = useMemo(() => {
    const maxValue = Math.max(0, ...monthlyRevenueSeries.map((item) => Math.max(item.total, item.net)));
    return maxValue;
  }, [monthlyRevenueSeries]);
  const yearlyTotalLabel = monthlyRevenueSeries.length > 0
    ? currencyFormatter.format(monthlyRevenueSeries.reduce((sum, item) => sum + item.total, 0))
    : currencyFormatter.format(0);
  const monthlyRevenueScaleMax = monthlyRevenueMaxValue > 0 ? monthlyRevenueMaxValue : 1;
  const monthlyRevenueTicks = useMemo(() => {
    const steps = 4;
    const maxValue = monthlyRevenueMaxValue;
    return Array.from({ length: steps + 1 }, (_, index) => {
      const value = maxValue > 0 ? (maxValue * (steps - index)) / steps : 0;
      return { value, label: formatCurrencyTick(value) };
    });
  }, [monthlyRevenueMaxValue]);
  const monthlyPaymentBreakdown = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (11 - index), 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const label = `${monthShortFormatter.format(date)} ${String(date.getFullYear()).slice(-2)}`;
      return { key, label, cash: 0, transfer: 0, unassigned: 0, total: 0, count: 0 };
    });
    const byKey = new Map(months.map((item) => [item.key, item]));
    completedHistory.forEach((entry) => {
      if (entry.endMs == null) return;
      const payment = getJobCollectedPayment(entry.job);
      if (payment.total == null) return;
      const endDate = new Date(entry.endMs);
      const key = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}`;
      const target = byKey.get(key);
      if (!target) return;
      target.cash += payment.cashAmount ?? 0;
      target.transfer += payment.transferAmount ?? 0;
      target.unassigned += payment.unassignedAmount ?? 0;
      target.total += payment.total;
      target.count += 1;
    });
    return months.map((item) => ({
      ...item,
      cash: roundMoney(item.cash),
      transfer: roundMoney(item.transfer),
      unassigned: roundMoney(item.unassigned),
      total: roundMoney(item.total),
    }));
  }, [completedHistory]);
  const currentMonthPaymentBreakdown = monthlyPaymentBreakdown[monthlyPaymentBreakdown.length - 1] ?? null;
  const paymentBreakdownHasData = monthlyPaymentBreakdown.some((item) => item.total > 0);
  const currentMonthCashLabel = currentMonthPaymentBreakdown != null
    ? currencyFormatter.format(currentMonthPaymentBreakdown.cash)
    : currencyFormatter.format(0);
  const currentMonthTransferLabel = currentMonthPaymentBreakdown != null
    ? currencyFormatter.format(currentMonthPaymentBreakdown.transfer)
    : currencyFormatter.format(0);
  const currentMonthUnassignedLabel = currentMonthPaymentBreakdown != null
    ? currencyFormatter.format(currentMonthPaymentBreakdown.unassigned)
    : currencyFormatter.format(0);
  const currentMonthCollectedLabel = currentMonthPaymentBreakdown != null
    ? currencyFormatter.format(currentMonthPaymentBreakdown.total)
    : currencyFormatter.format(0);
  const hasMonthlyPricing = hourlyRateValue != null || hasVehicleHourlyRates || helperHourlyRateValue != null || hasChargeOverrides;
  const driverLocationsById = useMemo(() => {
    const map = new Map<string, DriverLocation>();
    driverLocations.forEach((loc) => map.set(loc.driverId, loc));
    return map;
  }, [driverLocations]);
  const filteredJobs = useMemo(() => {
    let result = jobs;
    if (assignedFilter === 'assigned') {
      result = result.filter((job) => job.driverId);
    } else if (assignedFilter === 'unassigned') {
      result = result.filter((job) => !job.driverId);
    }
    if (statusFilter === 'pending') {
      result = result.filter((job) => job.status === 'PENDING');
    }
    if (dateFilter) {
      result = result.filter((job) => job.scheduledDate === dateFilter);
    }
    if (driverFilter) {
      result = result.filter((job) => job.driverId === driverFilter);
    }
    return result;
  }, [jobs, assignedFilter, statusFilter, dateFilter, driverFilter]);
  const hasFilters = assignedFilter !== 'all' || statusFilter !== 'all' || dateFilter !== '' || driverFilter !== '';
  const selectedMapJob = useMemo(() => {
    if (selectedMapJobId) {
      return filteredJobs.find((job) => job.id === selectedMapJobId) ?? null;
    }
    return filteredJobs[0] ?? null;
  }, [filteredJobs, selectedMapJobId]);

  useEffect(() => {
    if (!selectedMapJobId) return;
    if (filteredJobs.some((job) => job.id === selectedMapJobId)) return;
    setSelectedMapJobId(filteredJobs[0]?.id ?? null);
  }, [filteredJobs, selectedMapJobId]);
  const selectedDriver = selectedDriverId ? driversById.get(selectedDriverId) : null;
  const selectedLocation = selectedDriverId ? driverLocationsById.get(selectedDriverId) ?? null : null;
  const driverDebtSummaryById = useMemo(() => {
    const summary = new Map<string, {
      collectedTrips: number;
      collectedTotal: number;
      driverKept: number;
      grossOwnerDebt: number;
      settledAmount: number;
      outstandingDebt: number;
    }>();

    completedHistory.forEach((entry) => {
      const driverId = entry.job.driverId;
      if (!driverId) return;
      const payment = getJobCollectedPayment(entry.job);
      if (payment.total == null && !entry.job.isLongDistance) return;

      const driver = driversById.get(driverId) ?? null;
      const debt = getEntryDriverDebt(entry, driver);
      const ownerDebt = debt.ownerDebt ?? 0;
      const driverKept = debt.driverKept ?? 0;
      const current = summary.get(driverId) ?? {
        collectedTrips: 0,
        collectedTotal: 0,
        driverKept: 0,
        grossOwnerDebt: 0,
        settledAmount: 0,
        outstandingDebt: 0,
      };

      if (payment.total != null) current.collectedTrips += 1;
      current.collectedTotal += payment.total ?? 0;
      current.driverKept += driverKept;
      current.grossOwnerDebt += ownerDebt;
      summary.set(driverId, current);
    });

    drivers.forEach((driver) => {
      const current = summary.get(driver.id) ?? {
        collectedTrips: 0,
        collectedTotal: 0,
        driverKept: 0,
        grossOwnerDebt: 0,
        settledAmount: 0,
        outstandingDebt: 0,
      };
      const settledAmount = Number.isFinite(driver.ownerDebtSettledAmount) ? Number(driver.ownerDebtSettledAmount) : 0;
      const storedGrossDebt = Number.isFinite(driver.ownerDebtGrossAmount) ? Number(driver.ownerDebtGrossAmount) : null;
      const storedOutstandingDebt = Number.isFinite(driver.ownerDebtAmount) ? Number(driver.ownerDebtAmount) : null;
      current.settledAmount = settledAmount;
      if (storedGrossDebt != null) {
        current.grossOwnerDebt = storedGrossDebt;
      }
      current.outstandingDebt = storedOutstandingDebt ?? Math.max(0, current.grossOwnerDebt - settledAmount);
      summary.set(driver.id, current);
    });

    return new Map(Array.from(summary.entries()).map(([driverId, item]) => ([
      driverId,
      {
        collectedTrips: item.collectedTrips,
        collectedTotal: roundMoney(item.collectedTotal),
        driverKept: roundMoney(item.driverKept),
        grossOwnerDebt: roundMoney(item.grossOwnerDebt),
        settledAmount: roundMoney(item.settledAmount),
        outstandingDebt: roundMoney(item.outstandingDebt),
      },
    ])));
  }, [
    completedHistory,
    drivers,
    driversById,
    vehiclesById,
    hourlyRateValue,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const selectedDriverJob = useMemo(() => {
    if (!selectedDriverId) return null;
    if (selectedLocation?.jobId) {
      return jobs.find((job) => job.id === selectedLocation.jobId) ?? null;
    }
    const driverJobs = jobs.filter((job) => job.driverId === selectedDriverId);
    const active = driverJobs.find((job) => job.status !== 'DONE' && job.status !== 'PENDING');
    if (active) return active;
    return driverJobs
      .slice()
      .sort((a, b) => {
        const aKey = a.scheduledAt ?? Number.NEGATIVE_INFINITY;
        const bKey = b.scheduledAt ?? Number.NEGATIVE_INFINITY;
        if (aKey !== bKey) return aKey - bKey;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      })[0] ?? null;
  }, [jobs, selectedDriverId, selectedLocation?.jobId]);
  const selectedJobDetail = useMemo(() => {
    if (!selectedJobId) return null;
    return jobs.find((job) => job.id === selectedJobId) ?? null;
  }, [jobs, selectedJobId]);
  const selectedJobDriver = selectedJobDetail?.driverId ? driversById.get(selectedJobDetail.driverId) : null;
  const selectedJobVehicle = selectedJobDetail ? getJobVehicle(selectedJobDetail) : null;
  const mapTargetLabel = mapTarget === 'pickup' ? 'origen' : mapTarget === 'dropoff' ? 'destino' : 'parada extra';
  const editMapTargetLabel = editMapTarget === 'pickup' ? 'origen' : editMapTarget === 'dropoff' ? 'destino' : 'parada extra';
  useEffect(() => {
    if (!selectedJobDetail || selectedJobDetail.isLongDistance !== true) {
      setSelectedJobRouteEstimate(null);
      setLoadingSelectedJobRouteEstimate(false);
      return;
    }

    const routePoints = [
      selectedJobDetail.pickup,
      ...(selectedJobDetail.extraStops ?? []),
      selectedJobDetail.dropoff,
    ].filter(isValidLocation);

    if (routePoints.length < 2) {
      setSelectedJobRouteEstimate(null);
      setLoadingSelectedJobRouteEstimate(false);
      return;
    }

    let active = true;
    setLoadingSelectedJobRouteEstimate(true);
    (async () => {
      const legs = await Promise.all(
        routePoints.slice(0, -1).map((point, index) => getRouteEstimate(point, routePoints[index + 1]))
      );
      if (!active) return;

      const validLegs = legs.filter((leg): leg is { distanceMeters: number; durationSeconds: number } => !!leg);
      if (validLegs.length === 0) {
        setSelectedJobRouteEstimate(null);
      } else {
        setSelectedJobRouteEstimate({
          distanceMeters: validLegs.reduce((sum, leg) => sum + leg.distanceMeters, 0),
          durationSeconds: validLegs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
        });
      }
      setLoadingSelectedJobRouteEstimate(false);
    })();

    return () => {
      active = false;
    };
  }, [selectedJobDetail]);
  const selectedJobDurations = useMemo(() => {
    if (!selectedJobDetail) return null;
    const tripStart = selectedJobDetail.timestamps.startTripAt ?? selectedJobDetail.timestamps.endLoadingAt;
    const tripEnd = selectedJobDetail.timestamps.endTripAt ?? selectedJobDetail.timestamps.startUnloadingAt;
    return {
      loading: formatDuration(selectedJobDetail.timestamps.startLoadingAt, selectedJobDetail.timestamps.endLoadingAt),
      trip: formatDuration(tripStart, tripEnd),
      unloading: formatDuration(selectedJobDetail.timestamps.startUnloadingAt, selectedJobDetail.timestamps.endUnloadingAt),
      total: formatDuration(selectedJobDetail.timestamps.startLoadingAt, selectedJobDetail.timestamps.endUnloadingAt),
    };
  }, [selectedJobDetail]);
  const selectedJobEstimateLabel = selectedJobDetail && Number.isFinite(selectedJobDetail.estimatedDurationMinutes)
    ? formatDurationMs((selectedJobDetail.estimatedDurationMinutes as number) * 60000)
    : 'N/D';
  const selectedJobPayment = selectedJobDetail ? getJobCollectedPayment(selectedJobDetail) : null;
  const selectedJobPaymentStatus = getPaymentStatusMeta(selectedJobPayment);
  const selectedJobChargedLabel = selectedJobPayment?.total != null
    ? currencyFormatter.format(selectedJobPayment.total)
    : 'Sin cargar';
  const selectedJobPaymentMethodLabel = getPaymentMethodLabel(selectedJobPayment?.method ?? 'none');
  const selectedJobLongDistanceDistanceKm = selectedJobDetail?.isLongDistance === true
    ? selectedJobRouteEstimate?.distanceMeters != null
      ? selectedJobRouteEstimate.distanceMeters / 1000
      : jobDistanceKmById.get(selectedJobDetail.id) ?? getJobDistanceKm(selectedJobDetail)
    : null;
  const selectedJobLongDistanceDurationLabel = selectedJobDetail?.isLongDistance === true
    ? selectedJobRouteEstimate?.durationSeconds != null
      ? formatDurationMs(selectedJobRouteEstimate.durationSeconds * 1000)
      : selectedJobDetail.estimatedDurationMinutes != null && Number.isFinite(selectedJobDetail.estimatedDurationMinutes)
        ? `${formatDurationMs((selectedJobDetail.estimatedDurationMinutes as number) * 60000)} aprox.`
        : 'N/D'
    : null;
  const selectedJobLongDistancePricePerKm = selectedJobDetail?.isLongDistance === true
    ? getJobLongDistancePricePerKmValue(selectedJobDetail)
    : null;
  const selectedJobLongDistanceCalculatedTotal = selectedJobDetail?.isLongDistance === true
    && selectedJobLongDistanceDistanceKm != null
    && selectedJobLongDistancePricePerKm != null
    && selectedJobLongDistancePricePerKm > 0
      ? roundMoney(selectedJobLongDistanceDistanceKm * selectedJobLongDistancePricePerKm)
      : null;
  const selectedJobLongDistanceMissingPrice = selectedJobDetail?.isLongDistance === true
    && (selectedJobLongDistancePricePerKm == null || selectedJobLongDistancePricePerKm <= 0);
  const scheduledJobs = useMemo(() => {
    return jobs
      .map((job) => {
        const scheduledAt = getScheduledAtMs(job.scheduledDate, job.scheduledTime, job.scheduledAt);
        if (scheduledAt == null) return null;
        const durationMinutes = getEstimatedDurationMinutes(job);
        const start = new Date(scheduledAt);
        const end = new Date(scheduledAt + durationMinutes * 60000);
        return { job, start, end, scheduledAt, durationMinutes };
      })
      .filter((item): item is CalendarJob => item != null)
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
  }, [jobs]);
  const scheduledJobsByDay = useMemo(() => {
    const map = new Map<string, CalendarJob[]>();
    scheduledJobs.forEach((item) => {
      const endInclusive = new Date(item.end.getTime() - 1);
      if (endInclusive < item.start) return;
      let cursor = startOfDay(item.start);
      const lastDay = startOfDay(endInclusive);
      while (cursor <= lastDay) {
        const key = buildDateKey(cursor);
        const bucket = map.get(key);
        if (bucket) {
          bucket.push(item);
        } else {
          map.set(key, [item]);
        }
        cursor = addDays(cursor, 1);
      }
    });
    map.forEach((items) => items.sort((a, b) => a.scheduledAt - b.scheduledAt));
    return map;
  }, [scheduledJobs]);
  const getDayJobs = (date: Date) => scheduledJobsByDay.get(buildDateKey(date)) ?? [];

  const weatherCoords = useMemo(() => {
    for (const { job } of scheduledJobs) {
      if (isValidLocation(job.pickup)) {
        return { lat: job.pickup.lat, lng: job.pickup.lng };
      }
    }
    if (operationsBaseLocation && isValidLocation(operationsBaseLocation)) {
      return { lat: operationsBaseLocation.lat, lng: operationsBaseLocation.lng };
    }
    return null;
  }, [scheduledJobs, operationsBaseLocation]);

  useEffect(() => {
    // Clear any prior forecast so stale data from a previous location is never shown.
    setWeatherForecast(null);

    if (!weatherCoords || tab !== 'calendar') return;

    const { lat, lng } = weatherCoords;
    const cached = getCachedWeather(lat, lng);
    if (cached) {
      setWeatherForecast(cached);
      return;
    }

    let active = true;
    fetchWeatherForecast(lat, lng)
      .then((data) => {
        if (active) setWeatherForecast(data);
      })
      .catch(() => {
        // Weather is non-critical; silently ignore failures.
      });

    return () => { active = false; };
  }, [weatherCoords, tab]);
  const calendarToday = startOfDay(new Date());
  const weekStart = startOfWeek(calendarDate);
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const assistantWeekSummary = useMemo(() => getWeeklyAssistantPay(
    scheduledJobs,
    driversById,
    weekStart.getTime(),
    addDays(weekStart, 7).getTime(),
    assistantPaySettingsQuery.data ?? undefined,
  ), [scheduledJobs, driversById, calendarDate, assistantPaySettingsQuery.data]);
  const monthStart = startOfMonth(calendarDate);
  const monthGridStart = startOfWeek(monthStart);
  const monthDays = Array.from({ length: 42 }, (_, index) => addDays(monthGridStart, index));
  const calendarRangeLabel = calendarView === 'day'
    ? dayLongFormatter.format(calendarDate)
    : calendarView === 'week'
      ? `${dayFormatter.format(weekDays[0])} - ${dayFormatter.format(weekDays[6])}`
      : monthFormatter.format(calendarDate);
  const getCalendarJobAmounts = (item: CalendarJob) => {
    const estimate = getJobEstimatedTotal(item.job);
    if (estimate == null) return null;
    const driver = item.job.driverId ? driversById.get(item.job.driverId) ?? null : null;
    if (isExternalDriver(driver)) {
      const ownerAmount = getCalendarCardAmount(item);
      return ownerAmount != null ? { total: ownerAmount, net: ownerAmount } : null;
    }

    const isLongDistance = item.job.isLongDistance === true;
    const vehicle = getJobVehicle(item.job);
    const billedHours = getBilledHoursFromMinutes(item.durationMinutes);
    const hourlyRate = getJobHourlyRateValue(item.job);
    const baseValue = isLongDistance
      ? estimate
      : hourlyRate != null && billedHours != null ? billedHours * hourlyRate : null;
    const companyHourlyMargin = isLongDistance
      ? estimate
      : baseValue != null
        ? baseValue * (1 - getDriverShareRatioByVehicle(vehicle, driver))
        : estimate;
    const helpersCount = item.job.helpersCount ?? 0;
    const paidHelpersCount = isOwnerAccountDriver(driver) ? getPaidHelpersCountForOwner(helpersCount) : 0;
    const helperRate = item.job.helperHourlyRateSnapshot ?? helperHourlyRateValue;
    const helpersCost = !isLongDistance && helperRate != null && billedHours != null
      ? billedHours * helperRate * paidHelpersCount
      : 0;
    const helperRevenue = !isLongDistance && baseValue != null ? Math.max(0, estimate - baseValue) : 0;
    const distanceKm = jobDistanceKmById.get(item.job.id) ?? null;
    const costPerKm = getJobCostPerKmValue(item.job);
    const fuelCost = costPerKm != null && distanceKm != null ? distanceKm * costPerKm : 0;
    const timeCost = tripCostPerHourValue != null ? item.durationMinutes / 60 * tripCostPerHourValue : 0;

    return {
      total: estimate,
      net: companyHourlyMargin + helperRevenue - helpersCost - fuelCost - timeCost - getSchedulingAssistantCost(),
    };
  };
  const calendarEstimateSummary = useMemo(() => {
    const rangeStart = calendarView === 'day'
      ? startOfDay(calendarDate)
      : calendarView === 'week'
        ? startOfWeek(calendarDate)
        : startOfMonth(calendarDate);
    const rangeEnd = calendarView === 'day'
      ? addDays(rangeStart, 1)
      : calendarView === 'week'
        ? addDays(rangeStart, 7)
        : new Date(rangeStart.getFullYear(), rangeStart.getMonth() + 1, 1);
    const startMs = rangeStart.getTime();
    const endMs = rangeEnd.getTime();
    let total = 0;
    let missing = 0;
    let count = 0;
    let totalMinutes = 0;
    let netTotal = 0;
    scheduledJobs.forEach((item) => {
      if (item.scheduledAt < startMs || item.scheduledAt >= endMs) return;
      count += 1;
      totalMinutes += item.durationMinutes;
      const amounts = getCalendarJobAmounts(item);
      if (amounts == null) {
        missing += 1;
        return;
      }
      total += amounts.total;
      netTotal += amounts.net;
    });
    return { total, netTotal, missing, count, totalMinutes };
  }, [
    calendarView,
    calendarDate,
    scheduledJobs,
    hourlyRateValue,
    helperHourlyRateValue,
    tripCostPerHourValue,
    tripCostPerKmValue,
    jobDistanceKmById,
    driversById,
    vehiclesById,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const weeklyNetByDay = new Map<string, { net: number; missing: number }>(
    weekDays.map((day) => [buildDateKey(day), { net: 0, missing: 0 }]),
  );
  scheduledJobs.forEach((item) => {
    const daySummary = weeklyNetByDay.get(buildDateKey(item.start));
    if (!daySummary) return;
    const amounts = getCalendarJobAmounts(item);
    if (amounts == null) {
      daySummary.missing += 1;
    } else {
      daySummary.net += amounts.net;
    }
  });
  const driverJobHistoryById = useMemo(() => {
    const map = new Map<string, Array<{
      entry: typeof completedHistory[number];
      payment: ReturnType<typeof getJobCollectedPayment>;
      vehicle: Vehicle | null;
      billedHours: number | null;
      hourlyValue: number | null;
      totalValue: number | null;
      hourlyDistribution: ReturnType<typeof getEntryHourDistribution>;
      debt: ReturnType<typeof getEntryDriverDebt>;
    }>>();

    completedHistory.forEach((entry) => {
      const driverId = entry.job.driverId;
      if (!driverId) return;
      const driver = driversById.get(driverId) ?? null;
      const items = map.get(driverId) ?? [];
      items.push({
        entry,
        payment: getJobCollectedPayment(entry.job),
        vehicle: getEntryVehicle(entry),
        billedHours: getEntryBilledHours(entry),
        hourlyValue: getEntryHourlyValue(entry),
        totalValue: getEntryTotal(entry),
        hourlyDistribution: getEntryHourDistribution(entry),
        debt: getEntryDriverDebt(entry, driver),
      });
      map.set(driverId, items);
    });

    return map;
  }, [
    completedHistory,
    driversById,
    vehiclesById,
    hourlyRateValue,
    helperHourlyRateValue,
    ownerVehicleDriverShareRatio,
    driverVehicleDriverShareRatio,
  ]);
  const handleCalendarToday = () => setCalendarDate(new Date());
  const moveCalendar = (direction: -1 | 1) => {
    setCalendarDate((prev) => {
      if (calendarView === 'day') return addDays(prev, direction);
      if (calendarView === 'week') return addDays(prev, direction * 7);
      return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
    });
  };
  const openJobDetail = (jobId: string) => setSelectedJobId(jobId);
  const dayJobs = getDayJobs(calendarDate);
  const dayLayout = useMemo(() => buildDayLayout(dayJobs, calendarDate), [dayJobs, calendarDate]);
  const dayUnavailabilityBlocks = unavailabilityDriverId
    ? getUnavailabilityForDate(unavailabilityDriverId, buildDateKey(calendarDate))
    : [];
  const dayBlockedHours = new Set<number>();
  dayJobs.forEach((item) => {
    const hours = getHourSlotsForDay(item.start, item.end, calendarDate);
    hours.forEach((hour) => {
      if (hour < calendarStartHour || hour >= calendarEndHour) return;
      dayBlockedHours.add(hour);
    });
  });
  const dayFreeHours = calendarHours.filter((hour) => !dayBlockedHours.has(hour));
  const calendarGridHeight = calendarHours.length * calendarHourHeight;
  const nowDate = new Date(nowTick);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const calendarStartMinutes = calendarStartHour * 60;
  const calendarEndMinutes = calendarEndHour * 60;
  const nowWithinCalendar = nowMinutes >= calendarStartMinutes && nowMinutes <= calendarEndMinutes;
  const nowTop = nowWithinCalendar ? ((nowMinutes - calendarStartMinutes) / 60) * calendarHourHeight : null;
  const nowTimeLabel = timeFormatter.format(nowDate);
  const calendarEstimateLabel = calendarEstimateSummary.count === 0
    ? currencyFormatter.format(0)
    : calendarEstimateSummary.missing > 0
      ? 'Configura precios'
      : currencyFormatter.format(calendarEstimateSummary.total);
  const calendarEstimateTone = calendarEstimateSummary.missing > 0
    ? 'border-amber-200 bg-amber-50 text-amber-700'
    : 'border-emerald-200 bg-emerald-50 text-emerald-700';
  const calendarNetLabel = calendarEstimateSummary.count === 0
    ? currencyFormatter.format(0)
    : calendarEstimateSummary.missing > 0
      ? 'Configura precios'
      : currencyFormatter.format(calendarEstimateSummary.netTotal);
  const calendarNetTone = calendarEstimateSummary.missing > 0
    ? 'border-amber-200 bg-amber-50 text-amber-700'
    : 'border-sky-200 bg-sky-50 text-sky-700';
  const calendarJobsLabel = calendarEstimateSummary.count === 1
    ? '1 flete'
    : `${calendarEstimateSummary.count} fletes`;
  const calendarTotalHoursLabel = `${decimalFormatter.format(calendarEstimateSummary.totalMinutes / 60)} h`;
  const getCalendarScrollElement = () => {
    if (calendarView === 'day') return calendarDayScrollRef.current;
    if (calendarView === 'week') return calendarWeekScrollRef.current;
    return null;
  };
  const syncCalendarScrollState = (element: HTMLDivElement | null = getCalendarScrollElement()) => {
    if (!element) {
      setCalendarScrollLeft(0);
      setCalendarScrollMax(0);
      return;
    }
    const max = Math.max(0, element.scrollWidth - element.clientWidth);
    setCalendarScrollMax(max);
    setCalendarScrollLeft(Math.min(max, element.scrollLeft));
  };
  const handleCalendarScrollRange = (value: string) => {
    const nextLeft = Number(value);
    const element = getCalendarScrollElement();
    if (!element || !Number.isFinite(nextLeft)) return;
    element.scrollLeft = nextLeft;
    syncCalendarScrollState(element);
  };

  useEffect(() => {
    if (calendarView === 'month') {
      syncCalendarScrollState(null);
      return;
    }
    const frame = window.requestAnimationFrame(() => syncCalendarScrollState());
    const handleResize = () => syncCalendarScrollState();
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', handleResize);
    };
  }, [calendarView, calendarDate, calendarGridHeight, scheduledJobs.length]);

  const calendarHorizontalRange = calendarView !== 'month' && (
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      <input
        type="range"
        min="0"
        max={Math.max(0, Math.round(calendarScrollMax))}
        step="1"
        value={Math.min(Math.round(calendarScrollLeft), Math.round(calendarScrollMax))}
        onChange={(event) => handleCalendarScrollRange(event.target.value)}
        disabled={calendarScrollMax <= 0}
        aria-label="Mover calendario horizontalmente"
        className="calendar-horizontal-range"
      />
    </div>
  );

  if (!adminRole) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6">
      <section className="space-y-4">
          {tab === 'jobs' && (
              <div className="grid min-w-0 gap-4 overflow-x-hidden xl:grid-cols-[420px_1fr] xl:h-[calc(100dvh-4rem)]">
                <div className="flex min-h-[70vh] min-w-0 flex-col gap-3 xl:min-h-0 xl:h-full">
                <button onClick={() => setOpen(!open)} className="w-full rounded bg-blue-600 p-3 text-white">
                  {open ? 'Cerrar' : 'Nuevo Flete'}
                </button>
                  {open && (
                    <form onSubmit={addJob} className="space-y-4 rounded bg-white p-3 shadow sm:p-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs text-gray-500">
                          Cliente
                          <input
                            name="cn"
                            placeholder="Nombre del cliente"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                            required
                          />
                        </label>
                        <label className="text-xs text-gray-500">
                          Telefono
                          <input
                            name="clientPhone"
                            type="tel"
                            placeholder="Telefono del cliente"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          />
                        </label>
                      </div>
                      <label className="text-xs text-gray-500">
                        Descripcion
                        <textarea
                          name="description"
                          placeholder="Descripcion del flete"
                          className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          rows={2}
                        />
                      </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-gray-500">
                        Ayudantes
                        <input
                          name="helpersCount"
                          type="number"
                          min="0"
                          step="1"
                          placeholder="Ayudantes requeridos"
                          value={newJobHelpersCount}
                          onChange={(event) => setNewJobHelpersCount(event.target.value)}
                          className="mt-1 w-full rounded border px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs text-gray-500">
                        Duracion estimada (horas)
                        <input
                          name="estimatedDurationHours"
                          type="number"
                          min="0.5"
                          step="0.5"
                          placeholder="Ej: 2.5"
                          value={newJobEstimatedDurationHours}
                          onChange={(event) => setNewJobEstimatedDurationHours(event.target.value)}
                          className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          required
                        />
                      </label>
                    </div>
                    <label className="text-xs text-gray-500">
                      {newJobIsLongDistance ? 'Precio final al cliente' : 'Precio manual (opcional)'}
                      {newJobIsLongDistance && <span className="ml-1 text-red-500">*</span>}
                      {newJobPreview?.ready && newJobIsLongDistance && newJobPreview.mode === 'long-distance' && (
                        <span className="ml-2 text-[10px] text-blue-600">
                          (Estimado automatico: {currencyFormatter.format(newJobPreview.total)})
                        </span>
                      )}
                      <input
                        name="manualPrice"
                        type="number"
                        min="1"
                        step="1"
                        placeholder={newJobIsLongDistance ? 'Cobro final al cliente' : 'Ej: 45000'}
                        value={newJobManualPrice}
                        onChange={(event) => setNewJobManualPrice(event.target.value)}
                        className="mt-1 w-full rounded border px-3 py-2 text-sm"
                        required={newJobIsLongDistance}
                      />
                      {newJobIsLongDistance && (
                        <p className="mt-1 text-[10px] text-gray-400">
                          El precio manual es lo que se cobra al cliente. El calculo automatico por km solo es referencia y base para liquidaciones internas.
                        </p>
                      )}
                    </label>
                    <label className="flex items-center gap-2 text-xs text-gray-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newJobIsLongDistance}
                        onChange={(event) => setNewJobIsLongDistance(event.target.checked)}
                        className="rounded border-gray-300"
                      />
                      Larga distancia (cobro por km)
                    </label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs text-gray-500">
                          Fecha
                          <input
                            name="scheduledDate"
                            type="date"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                            required
                          />
                        </label>
                        <label className="text-xs text-gray-500">
                          Hora
                          <input
                            name="scheduledTime"
                            type="time"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                            required
                          />
                        </label>
                      </div>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <div className="min-w-0">
                          <AddressAutocomplete
                            label="Origen"
                            placeholder="Buscar origen"
                            onSelect={(location) => setPickup(location ? normalizeLocationAccess(location) : null)}
                            selected={pickup}
                          />
                          <LocationAccessFields value={pickup} onChange={setPickup} />
                        </div>
                        <div className="min-w-0">
                          <AddressAutocomplete
                            label="Destino"
                            placeholder="Buscar destino"
                            onSelect={(location) => setDropoff(location ? normalizeLocationAccess(location) : null)}
                            selected={dropoff}
                          />
                          <LocationAccessFields value={dropoff} onChange={setDropoff} />
                        </div>
                      </div>
                      <div className="space-y-2 rounded border bg-gray-50 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium">Paradas extra</p>
                          <span className="text-xs text-gray-400">{extraStops.length} agregadas</span>
                        </div>
                        <AddressAutocomplete
                          key={extraStopKey}
                          label="Agregar parada"
                          placeholder="Buscar parada extra"
                          onSelect={(location) => setExtraStopDraft(location ? normalizeLocationAccess(location) : null)}
                          selected={extraStopDraft}
                        />
                        <LocationAccessFields value={extraStopDraft} onChange={setExtraStopDraft} compact />
                        <button
                          type="button"
                          onClick={() => addExtraStop(extraStopDraft)}
                          disabled={!extraStopDraft}
                          className="w-full rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Agregar parada
                        </button>
                        {extraStops.length === 0 ? (
                          <p className="text-xs text-gray-500">Sin paradas extra.</p>
                        ) : (
                          <div className="space-y-1">
                            <p className="text-[11px] text-gray-400">Arrastra para reordenar.</p>
                            {extraStops.map((stop, index) => (
                            <div
                              key={`${stop.lat}-${stop.lng}-${index}`}
                              draggable
                              onDragStart={() => setDraggedStopIndex(index)}
                              onDragOver={(event) => event.preventDefault()}
                              onDrop={() => handleReorderStop(index)}
                              onDragEnd={() => setDraggedStopIndex(null)}
                              className={cn(
                                "space-y-2 rounded bg-white px-2 py-2 text-xs text-gray-600",
                                draggedStopIndex === index ? "opacity-60" : "cursor-grab"
                              )}
                            >
                              <div className="flex min-w-0 items-center justify-between gap-2">
                                <span className="min-w-0 flex-1 truncate">{stop.address}</span>
                                <button
                                  type="button"
                                  onClick={() => removeExtraStop(index)}
                                  className="text-amber-600"
                                >
                                  Quitar
                                </button>
                              </div>
                              <LocationAccessFields
                                value={stop}
                                onChange={(updated) => setExtraStops((prev) => prev.map((item, stopIndex) => stopIndex === index ? updated : item))}
                                compact
                              />
                            </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs text-gray-500">
                          Conductor
                          <select
                            name="driverId"
                            value={newJobDriverId}
                            onChange={(event) => {
                              const driverId = event.target.value;
                              setNewJobDriverId(driverId);
                              setNewJobVehicleId(getDriverDefaultVehicleId(driverId));
                            }}
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          >
                            <option value="">Sin asignar</option>
                            {drivers.map((driver) => (
                              <option key={driver.id} value={driver.id}>
                                {driver.name} ({driver.code})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs text-gray-500">
                          Vehiculo
                          <select
                            name="vehicleId"
                            value={newJobVehicleId}
                            onChange={(event) => setNewJobVehicleId(event.target.value)}
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          >
                            <option value="">Sin vehiculo especifico</option>
                            {vehicles.map((vehicle) => (
                              <option key={vehicle.id} value={vehicle.id}>
                                {vehicle.name}
                                {Number.isFinite(vehicle.hourlyRate) ? ` - ${currencyFormatter.format(Number(vehicle.hourlyRate))}/h` : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="flex items-center gap-2 rounded border bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-800">
                        <input
                          type="checkbox"
                          checked={newJobIsLongDistance}
                          onChange={(event) => setNewJobIsLongDistance(event.target.checked)}
                          className="rounded border-amber-300"
                        />
                        Flete de larga distancia
                      </label>
                      <div className="space-y-2 rounded border bg-gray-50 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium">Seleccion en mapa</p>
                          <MapTargetSelector value={mapTarget} onChange={setMapTarget} />
                        </div>
                        <p className="text-xs text-gray-500">Click en el mapa para asignar {mapTargetLabel}.</p>
                        <MapLocationPicker
                          pickup={pickup}
                          dropoff={dropoff}
                          extraStops={extraStops}
                          active={mapTarget}
                          onSelect={handleCreateMapSelect}
                        />
                      </div>
                      <div className="rounded border bg-blue-50/70 p-3 text-sm">
                        <p className="font-semibold text-blue-900">Tiempos estimados del flete</p>
                        {(!pickup || !dropoff) && (
                          <p className="mt-1 text-blue-800">
                            Completa origen y destino para estimar el tiempo entre ambos puntos.
                          </p>
                        )}
                        {pickup && dropoff && loadingBaseTravelEstimate && (
                          <p className="mt-1 text-blue-800">Calculando tiempo estimado...</p>
                        )}
                        {pickup && dropoff && !loadingBaseTravelEstimate && baseTravelEstimate && (
                          <div className="mt-2 space-y-1 text-blue-900">
                            <p className="font-semibold">
                              Origen {'->'} Destino: {tripTravelLabel} | {tripTravelDistanceLabel}
                            </p>
                            {operationsBaseLocation && (
                              <>
                                <p className="mt-2 font-medium text-blue-800">
                                  Referencia desde base operativa
                                </p>
                                <p>
                                  <span className="font-medium">Origen:</span> {pickupBaseTravelLabel}
                                </p>
                                <p>
                                  <span className="font-medium">Destino:</span> {dropoffBaseTravelLabel}
                                </p>
                                <p className="font-semibold">
                                  Punto mas lejano: {farthestPointLabel} ({farthestBaseTravelLabel} | {farthestBaseTravelDistanceLabel})
                                </p>
                              </>
                            )}
                            {!operationsBaseLocation && (
                              <p className="text-xs text-blue-700">
                                Si configuras la base operativa en Configuracion, tambien vas a ver la ida o vuelta al punto mas lejano.
                              </p>
                            )}
                            <p>
                              <span className="font-medium">Uso:</span>{' '}
                              <span className="text-xs text-blue-700">
                              Si el punto mas lejano supera 15 min desde la base, ese tiempo se suma al cobro final.
                              </span>
                            </p>
                          </div>
                        )}
                        {pickup && dropoff && !loadingBaseTravelEstimate && !baseTravelEstimate && (
                          <p className="mt-1 text-blue-800">
                            No se pudo estimar el tiempo para este recorrido.
                          </p>
                        )}
                      </div>
                      {newJobIsLongDistance && pickup && dropoff && newJobVehicleId && (() => {
                        const selectedVehicle = vehiclesById.get(newJobVehicleId);
                        const distanceKm = getJobDistanceKm({
                          pickup, dropoff, extraStops,
                          status: 'PENDING',
                          flags: { nearPickupSent: false, arrivedPickupSent: false, nearDropoffSent: false, arrivedDropoffSent: false },
                          timestamps: {}, createdAt: '', updatedAt: '',
                        } as Job);
                        const pricePerKm = selectedVehicle?.pricePerLongDistanceKm;
                        if (!distanceKm || !Number.isFinite(distanceKm) || !Number.isFinite(pricePerKm)) return null;
                        const estimatedCost = Math.round(distanceKm * Number(pricePerKm));
                        return (
                          <div className="rounded border bg-amber-50/70 p-3 text-sm">
                            <p className="font-semibold text-amber-900">Costo estimado larga distancia</p>
                            <p className="text-amber-800">Distancia total: {decimalFormatter.format(distanceKm)} km</p>
                            <p className="text-amber-800">Precio por km: {currencyFormatter.format(Number(pricePerKm))}</p>
                            <p className="mt-1 font-semibold text-amber-900">Total estimado: {currencyFormatter.format(estimatedCost)}</p>
                          </div>
                        );
                      })()}
                      <button
                        type="submit"
                        disabled={savingJob}
                        className="w-full rounded bg-green-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {savingJob ? 'Guardando...' : 'Guardar'}
                      </button>
                    </form>
                  )}

                {!loadingJobs && (
                  <div className="rounded-2xl border bg-white p-3 shadow-sm space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs uppercase tracking-wide text-gray-400">Filtros</p>
                      {hasFilters && (
                        <button
                          type="button"
                          onClick={() => {
                            setAssignedFilter('all');
                            setStatusFilter('all');
                            setDateFilter('');
                            setDriverFilter('');
                          }}
                          className="text-xs font-semibold text-blue-600"
                        >
                          Limpiar filtros
                        </button>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-2">
                      <label className="text-xs text-gray-500">
                        Asignacion
                        <select
                          value={assignedFilter}
                          onChange={(event) => setAssignedFilter(event.target.value as typeof assignedFilter)}
                          className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                        >
                          <option value="all">Todos</option>
                          <option value="assigned">Asignados</option>
                          <option value="unassigned">Sin asignar</option>
                        </select>
                      </label>
                      <label className="text-xs text-gray-500">
                        Estado
                        <select
                          value={statusFilter}
                          onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
                          className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                        >
                          <option value="all">Todos</option>
                          <option value="pending">Pendientes</option>
                        </select>
                      </label>
                      <label className="text-xs text-gray-500">
                        Fecha
                        <input
                          type="date"
                          value={dateFilter}
                          onChange={(event) => setDateFilter(event.target.value)}
                          className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                        />
                      </label>
                      <label className="text-xs text-gray-500">
                        Conductor
                        <select
                          value={driverFilter}
                          onChange={(event) => setDriverFilter(event.target.value)}
                          disabled={assignedFilter === 'unassigned'}
                          className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700 disabled:cursor-not-allowed disabled:bg-gray-100"
                        >
                          <option value="">Todos</option>
                          {drivers.map((driver) => (
                            <option key={driver.id} value={driver.id}>
                              {driver.name} ({driver.code})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                )}

                <div className="flex-1 min-h-0 space-y-2 overflow-x-hidden overflow-y-auto pr-1">
                  {loadingJobs && <p className="text-sm text-gray-500">Cargando fletes...</p>}
                  {!loadingJobs && jobs?.length === 0 && <p className="text-sm text-gray-500">No hay fletes cargados.</p>}
                  {!loadingJobs && jobs?.length > 0 && filteredJobs.length === 0 && (
                    <p className="text-sm text-gray-500">No hay fletes para los filtros seleccionados.</p>
                  )}
                  {!loadingJobs && filteredJobs?.map((job) => {
                    const tripStart = job.timestamps.startTripAt ?? job.timestamps.endLoadingAt;
                    const tripEnd = job.timestamps.endTripAt ?? job.timestamps.startUnloadingAt;
                    const loading = formatDuration(job.timestamps.startLoadingAt, job.timestamps.endLoadingAt);
                    const trip = formatDuration(tripStart, tripEnd);
                    const unloading = formatDuration(job.timestamps.startUnloadingAt, job.timestamps.endUnloadingAt);
                    const total = formatDuration(job.timestamps.startLoadingAt, job.timestamps.endUnloadingAt);
                    const estimatedLabel = Number.isFinite(job.estimatedDurationMinutes)
                      ? formatDurationMs((job.estimatedDurationMinutes as number) * 60000)
                      : 'N/D';
                    const distanceKm = getJobDistanceKm(job);
                    const hasRealDistance = Number.isFinite(job.distanceKm) || Number.isFinite(job.distanceMeters);
                    const distanceLabel = distanceKm != null ? `${decimalFormatter.format(distanceKm)} km` : 'N/D';
                    const driver = job.driverId ? driversById.get(job.driverId) : null;
                    const jobVehicle = getJobVehicle(job);
                    const isEditing = editingJobId === job.id;
                    const statusBadge = getStatusBadge(job.status);
                    const isMapActive = selectedMapJob?.id === job.id;
                    return (
                      <div
                        key={job.id}
                        onClick={() => setSelectedMapJobId(job.id)}
                        className={cn(
                          "space-y-2 rounded border bg-white p-3 shadow-sm transition",
                          isMapActive ? "border-blue-400 ring-1 ring-blue-200" : "border-gray-100 hover:border-blue-200"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <p className="min-w-0 flex-1 truncate font-semibold text-gray-900">{job.clientName}</p>
                              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase", statusBadge.className)}>
                                {statusBadge.label}
                              </span>
                              {job.isLongDistance && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-700">
                                  Larga Dist.
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500">Fecha: {job.scheduledDate || 'Sin fecha'} | Hora: {job.scheduledTime || 'Sin hora'}</p>
                            {job.description && (
                              <p className="text-xs text-gray-600">Descripcion: {job.description}</p>
                            )}
                            <div className="mt-1 space-y-1">
                              <div className="flex min-w-0 items-start gap-2 text-xs text-gray-600">
                                <MapPin size={12} className="mt-0.5 text-emerald-600" />
                                <span className="min-w-0 flex-1 truncate">{job.pickup.address}</span>
                              </div>
                              <div className="flex min-w-0 items-start gap-2 text-xs text-gray-600">
                                <Flag size={12} className="mt-0.5 text-rose-600" />
                                <span className="min-w-0 flex-1 truncate">{job.dropoff.address}</span>
                              </div>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-gray-500">
                              <span>Estimado: {estimatedLabel}</span>
                              <span>Ayudantes: {job.helpersCount ?? 0}</span>
                              {job.extraStops && job.extraStops.length > 0 && (
                                <span>Paradas: {job.extraStops.length}</span>
                              )}
                              {distanceKm != null && (
                                <span>{hasRealDistance ? 'Km reales' : 'Km estimados'}: {distanceLabel}</span>
                              )}
                              <span>Carga: {loading}</span>
                              <span>Viaje: {trip}</span>
                              <span>Descarga: {unloading}</span>
                              <span>Total: {total}</span>
                            </div>
                          </div>
                          <div className="relative" data-job-menu>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenJobMenuId((prev) => (prev === job.id ? null : job.id));
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-100"
                            >
                              <MoreVertical size={16} />
                            </button>
                            {openJobMenuId === job.id && (
                              <div className="absolute right-0 mt-2 w-32 rounded-lg border bg-white py-1 text-xs shadow" data-job-menu>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedJobId(job.id);
                                    setOpenJobMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-gray-700 hover:bg-gray-100"
                                >
                                  Detalle
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if (isEditing) cancelEditJob();
                                    else startEditJob(job);
                                    setOpenJobMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-gray-700 hover:bg-gray-100"
                                >
                                  {isEditing ? 'Cancelar' : 'Editar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleDeleteJob(job.id);
                                    setOpenJobMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50"
                                >
                                  Eliminar
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        {!isEditing && (
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <label className="text-xs text-gray-500">Conductor:</label>
                            <select
                              value={job.driverId ?? ''}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => handleAssignJob(job, event.target.value)}
                              className="w-full max-w-full rounded border px-2 py-1 text-xs sm:w-auto"
                            >
                              <option value="">Sin asignar</option>
                              {drivers.map((driver) => (
                                <option key={driver.id} value={driver.id}>
                                  {driver.name} ({driver.code})
                                </option>
                              ))}
                            </select>
                            {driver && <span className="text-xs text-gray-500">Activo: {driver.active ? 'Si' : 'No'}</span>}
                            <label className="text-xs text-gray-500">Vehiculo:</label>
                            <select
                              value={job.vehicleId ?? ''}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => handleAssignJobVehicle(job, event.target.value)}
                              className="w-full max-w-full rounded border px-2 py-1 text-xs sm:w-auto"
                            >
                              <option value="">Predeterminado del conductor</option>
                              {vehicles.map((vehicle) => (
                                <option key={vehicle.id} value={vehicle.id}>
                                  {vehicle.name}
                                  {Number.isFinite(vehicle.hourlyRate) ? ` - ${currencyFormatter.format(Number(vehicle.hourlyRate))}/h` : ''}
                                </option>
                              ))}
                            </select>
                            {jobVehicle && (
                              <span className="text-xs text-gray-500">
                                Usa: {jobVehicle.name}
                                {Number.isFinite(jobVehicle.hourlyRate) ? ` (${currencyFormatter.format(Number(jobVehicle.hourlyRate))}/h)` : ''}
                              </span>
                            )}
                          </div>
                        )}
                        {isEditing && (
                          <div className="rounded border bg-gray-50 p-3" onClick={(event) => event.stopPropagation()}>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <label className="text-xs text-gray-500">
                                  Cliente
                                  <input
                                    type="text"
                                    value={editDraft.clientName}
                                    onChange={(event) => setEditDraft((prev) => ({ ...prev, clientName: event.target.value }))}
                                    className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                  />
                                </label>
                                <label className="text-xs text-gray-500">
                                  Telefono
                                  <input
                                    type="tel"
                                    value={editDraft.clientPhone}
                                    onChange={(event) => setEditDraft((prev) => ({ ...prev, clientPhone: event.target.value }))}
                                    className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                  />
                                </label>
                                <label className="text-xs text-gray-500">
                                  Fecha
                                  <input
                                    type="date"
                                    value={editDraft.scheduledDate}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, scheduledDate: event.target.value }))}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                />
                              </label>
                              <label className="text-xs text-gray-500">
                                Hora
                                <input
                                  type="time"
                                  value={editDraft.scheduledTime}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, scheduledTime: event.target.value }))}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                />
                              </label>
                              <label className="text-xs text-gray-500">
                                Duracion estimada (horas)
                                <input
                                  type="number"
                                  min="0.5"
                                  step="0.5"
                                  value={editDraft.estimatedDurationHours}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, estimatedDurationHours: event.target.value }))}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                />
                              </label>
                              <label className="text-xs text-gray-500">
                                Ayudantes
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={editDraft.helpersCount}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, helpersCount: event.target.value }))}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                />
                              </label>
                              <label className="text-xs text-gray-500">
                                Conductor
                                <select
                                  value={editDraft.driverId}
                                  onChange={(event) => {
                                    const driverId = event.target.value;
                                    setEditDraft((prev) => ({
                                      ...prev,
                                      driverId,
                                      vehicleId: getDriverDefaultVehicleId(driverId),
                                    }));
                                  }}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                >
                                  <option value="">Sin asignar</option>
                                  {drivers.map((driver) => (
                                    <option key={driver.id} value={driver.id}>
                                      {driver.name} ({driver.code})
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="text-xs text-gray-500">
                                Vehiculo
                                <select
                                  value={editDraft.vehicleId}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, vehicleId: event.target.value }))}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                >
                                  <option value="">Predeterminado del conductor</option>
                                  {vehicles.map((vehicle) => (
                                    <option key={vehicle.id} value={vehicle.id}>
                                      {vehicle.name}
                                      {Number.isFinite(vehicle.hourlyRate) ? ` - ${currencyFormatter.format(Number(vehicle.hourlyRate))}/h` : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                              <label className="flex items-center gap-2 mt-2 text-xs text-gray-500 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editDraft.isLongDistance}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, isLongDistance: event.target.checked }))}
                                  className="rounded border-gray-300"
                                />
                                Larga distancia (cobro por km)
                              </label>
                              {editDraft.isLongDistance && (
                                <label className="mt-2 block text-xs text-gray-500">
                                  Precio final al cliente
                                  <span className="ml-1 text-red-500">*</span>
                                  {(() => {
                                    const ldEstimate = getJobLongDistanceCalculatedTotal(job);
                                    return ldEstimate != null ? (
                                      <span className="ml-2 text-[10px] text-blue-600">
                                        (Estimado automatico: {currencyFormatter.format(ldEstimate)})
                                      </span>
                                    ) : null;
                                  })()}
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    placeholder="Cobro final al cliente"
                                    value={editDraft.manualPrice}
                                    onChange={(event) => setEditDraft((prev) => ({ ...prev, manualPrice: event.target.value }))}
                                    className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                    required
                                  />
                                  <p className="mt-1 text-[10px] text-gray-400">
                                    El precio manual es lo que se cobra al cliente. El calculo automatico por km solo es referencia y base para liquidaciones internas.
                                  </p>
                                </label>
                              )}
                              <label className="mt-2 block text-xs text-gray-500">
                                Descripcion
                                <textarea
                                  value={editDraft.description}
                                  onChange={(event) => setEditDraft((prev) => ({ ...prev, description: event.target.value }))}
                                  rows={2}
                                  className="mt-1 w-full rounded border px-2 py-1 text-xs text-gray-700"
                                />
                              </label>
                              <div className="mt-3 space-y-2">
                                <AddressAutocomplete
                                  label="Origen"
                                  placeholder="Buscar origen"
                                  onSelect={(location) => setEditPickup(location ? normalizeLocationAccess(location) : null)}
                                  selected={editPickup}
                                />
                                <LocationAccessFields value={editPickup} onChange={setEditPickup} compact />
                                <AddressAutocomplete
                                  label="Destino"
                                  placeholder="Buscar destino"
                                  onSelect={(location) => setEditDropoff(location ? normalizeLocationAccess(location) : null)}
                                  selected={editDropoff}
                                />
                                <LocationAccessFields value={editDropoff} onChange={setEditDropoff} compact />
                                <div className="rounded border bg-white p-2 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-medium">Paradas extra</p>
                                    <span className="text-[10px] text-gray-400">{editExtraStops.length} agregadas</span>
                                  </div>
                                  <AddressAutocomplete
                                    key={editExtraStopKey}
                                    label="Agregar parada"
                                    placeholder="Buscar parada extra"
                                    onSelect={(location) => setEditExtraStopDraft(location ? normalizeLocationAccess(location) : null)}
                                    selected={editExtraStopDraft}
                                  />
                                  <LocationAccessFields value={editExtraStopDraft} onChange={setEditExtraStopDraft} compact />
                                  <button
                                    type="button"
                                    onClick={() => addEditExtraStop(editExtraStopDraft)}
                                    disabled={!editExtraStopDraft}
                                    className="w-full rounded border border-amber-300 bg-amber-50 px-3 py-1 text-[10px] font-semibold text-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    Agregar parada
                                  </button>
                                  {editExtraStops.length === 0 ? (
                                    <p className="text-[10px] text-gray-500">Sin paradas extra.</p>
                                  ) : (
                                    <div className="space-y-1">
                                      <p className="text-[10px] text-gray-400">Arrastra para reordenar.</p>
                                      {editExtraStops.map((stop, index) => (
                                        <div
                                          key={`${stop.lat}-${stop.lng}-${index}`}
                                          draggable
                                          onDragStart={() => setEditDraggedStopIndex(index)}
                                          onDragOver={(event) => event.preventDefault()}
                                          onDrop={() => handleReorderEditStop(index)}
                                          onDragEnd={() => setEditDraggedStopIndex(null)}
                                          className={cn(
                                            "space-y-2 rounded bg-white px-2 py-2 text-[10px] text-gray-600",
                                            editDraggedStopIndex === index ? "opacity-60" : "cursor-grab"
                                          )}
                                        >
                                          <div className="flex min-w-0 items-center justify-between gap-2">
                                            <span className="min-w-0 flex-1 truncate">{stop.address}</span>
                                            <button
                                              type="button"
                                              onClick={() => removeEditExtraStop(index)}
                                              className="text-amber-600"
                                            >
                                              Quitar
                                            </button>
                                          </div>
                                          <LocationAccessFields
                                            value={stop}
                                            onChange={(updated) => setEditExtraStops((prev) => prev.map((item, stopIndex) => stopIndex === index ? updated : item))}
                                            compact
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="rounded border bg-white p-2 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-medium">Seleccion en mapa</p>
                                    <MapTargetSelector value={editMapTarget} onChange={setEditMapTarget} size="xs" />
                                  </div>
                                  <p className="text-[10px] text-gray-500">Click en el mapa para asignar {editMapTargetLabel}.</p>
                                  <MapLocationPicker
                                    pickup={editPickup}
                                    dropoff={editDropoff}
                                    extraStops={editExtraStops}
                                    active={editMapTarget}
                                    onSelect={handleEditMapSelect}
                                  />
                                </div>
                              </div>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditJob(job)}
                                disabled={savingEditId === job.id}
                                className="rounded border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {savingEditId === job.id ? 'Guardando...' : 'Guardar cambios'}
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditJob}
                                className="rounded border border-gray-200 px-3 py-1 text-xs font-semibold text-gray-600"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="relative min-h-[70vh] min-w-0 rounded-2xl border bg-white shadow-sm xl:h-full xl:sticky xl:top-8">
                <div className="absolute left-4 right-4 top-4 z-10 space-y-3">
                  <div className="rounded-xl bg-white/95 p-3 shadow">
                    <AddressAutocomplete
                      label="Buscar direccion"
                      placeholder="Buscar direccion"
                      onSelect={setMapSearchLocation}
                      selected={mapSearchLocation}
                    />
                  </div>
                  {editingJobId && (
                    <div className="rounded-xl bg-white/95 p-3 shadow">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-gray-700">Mapa de edicion</p>
                        <MapTargetSelector value={editMapTarget} onChange={setEditMapTarget} />
                      </div>
                      <p className="mt-2 text-xs text-gray-500">Click en el mapa para asignar {editMapTargetLabel}.</p>
                    </div>
                  )}
                  {!editingJobId && open && (
                    <div className="rounded-xl bg-white/95 p-3 shadow">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-gray-700">Mapa de carga</p>
                        <MapTargetSelector value={mapTarget} onChange={setMapTarget} />
                      </div>
                      <p className="mt-2 text-xs text-gray-500">Click en el mapa para asignar {mapTargetLabel}.</p>
                    </div>
                  )}
                </div>
                {editingJobId ? (
                  <MapLocationPicker
                    pickup={editPickup}
                    dropoff={editDropoff}
                    extraStops={editExtraStops}
                    active={editMapTarget}
                    onSelect={handleEditMapSelect}
                    focusLocation={mapSearchLocation}
                    className="h-full min-h-[70vh] xl:min-h-0"
                  />
                ) : open ? (
                  <MapLocationPicker
                    pickup={pickup}
                    dropoff={dropoff}
                    extraStops={extraStops}
                    active={mapTarget}
                    onSelect={handleCreateMapSelect}
                    focusLocation={mapSearchLocation}
                    className="h-full min-h-[70vh] xl:min-h-0"
                  />
                ) : selectedMapJob ? (
                  <JobRoutePreviewMap
                    job={selectedMapJob}
                    focusLocation={mapSearchLocation}
                    className="h-full min-h-[70vh] xl:min-h-0"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-gray-500">
                    No hay fletes para mostrar.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'calendar' && (
            <div className="space-y-4">
              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-gray-400">Calendario</p>
                    <h2 className="text-lg font-semibold text-gray-900">Agenda de fletes</h2>
                    <p className="text-xs text-gray-500">Visualiza huecos disponibles para agendar.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCalendarToday}
                      className="rounded-full border px-3 py-1 text-xs font-semibold text-gray-600"
                    >
                      Hoy
                    </button>
                    <button
                      type="button"
                      onClick={() => moveCalendar(-1)}
                      className="rounded-full border px-3 py-1 text-xs font-semibold text-gray-600"
                    >
                      Anterior
                    </button>
                    <button
                      type="button"
                      onClick={() => moveCalendar(1)}
                      className="rounded-full border px-3 py-1 text-xs font-semibold text-gray-600"
                    >
                      Siguiente
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm font-semibold text-gray-700">{calendarRangeLabel}</p>
                    {canSeeMoney && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] uppercase tracking-wide text-gray-400">Total estimado</span>
                        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", calendarEstimateTone)}>
                          {calendarEstimateLabel}
                        </span>
                      </div>
                    )}
                    {canSeeMoney && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] uppercase tracking-wide text-gray-400">Neto estimado</span>
                        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", calendarNetTone)}>
                          {calendarNetLabel}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] uppercase tracking-wide text-gray-400">Fletes agendados</span>
                      <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-semibold text-gray-700">
                        {calendarJobsLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] uppercase tracking-wide text-gray-400">Horas totales</span>
                      <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-semibold text-gray-700">
                        {calendarTotalHoursLabel}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-amber-200 bg-amber-50/60 p-2">
                    <span className="text-[11px] uppercase tracking-wide text-gray-500">Chofer no disponible</span>
                    <select
                      value={unavailabilityDriverId}
                      onChange={(event) => {
                        setUnavailabilityDriverId(event.target.value);
                        setUnavailabilityMarking(false);
                      }}
                      className="rounded border px-2 py-1 text-xs"
                    >
                      <option value="">Elegir chofer</option>
                      {drivers.filter((driver) => driver.active).map((driver) => (
                        <option key={driver.id} value={driver.id}>{driver.name}</option>
                      ))}
                    </select>
                    {unavailabilityDriverId && (
                      <button
                        type="button"
                        onClick={() => setUnavailabilityMarking((prev) => !prev)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-semibold",
                          unavailabilityMarking ? "border-red-600 bg-red-600 text-white" : "bg-white text-gray-600"
                        )}
                      >
                        {unavailabilityMarking ? 'Listo' : 'Bloquear horas'}
                      </button>
                    )}
                    {unavailabilityMarking && (
                      <span className="text-[11px] text-amber-700">
                        Ahora hace clic en las horas (en Dia o Semana) para bloquearlas o desbloquearlas. Cuando termines, clic en "Listo".
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setCalendarView('day')}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold",
                        calendarView === 'day' ? "border-blue-600 bg-blue-600 text-white" : "bg-white text-gray-600"
                      )}
                    >
                      Dia
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarView('week')}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold",
                        calendarView === 'week' ? "border-blue-600 bg-blue-600 text-white" : "bg-white text-gray-600"
                      )}
                    >
                      Semana
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarView('month')}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold",
                        calendarView === 'month' ? "border-blue-600 bg-blue-600 text-white" : "bg-white text-gray-600"
                      )}
                    >
                      Mes
                    </button>
                  </div>
                </div>

                {isOwner && (
                  <section aria-label="Pago semanal de la asistente" className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-indigo-950">Pago semanal de la asistente</h3>
                        <p className="text-xs text-indigo-700">{dayFormatter.format(weekDays[0])} - {dayFormatter.format(weekDays[6])} · Solo fletes completados</p>
                      </div>
                      <p className="text-lg font-bold text-indigo-950">
                        {assistantWeekSummary.pendingCount > 0 && <span className="mr-2 text-xs font-normal">Subtotal calculable</span>}
                        {currencyFormatter.format(assistantWeekSummary.total)}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-indigo-900">
                      {formatAssistantPayBreakdown(assistantWeekSummary, assistantPaySettingsQuery.data ?? undefined)}
                    </p>
                    {assistantWeekSummary.pendingCount > 0 && <p className="mt-1 text-xs font-medium text-amber-800">{assistantWeekSummary.pendingCount} por calcular: falta precio fijo o conductor.</p>}
                    <p className="mt-1 text-[11px] text-indigo-700">Cálculo informativo por fecha del servicio; no modifica ganancias ni liquidaciones.</p>
                  </section>
                )}

                {calendarView === 'day' && (
                  <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
                    <div className="min-w-0">
                      <div
                        ref={calendarDayScrollRef}
                        onScroll={(event) => syncCalendarScrollState(event.currentTarget)}
                        className="calendar-horizontal-scroll overflow-x-auto rounded-2xl border bg-white p-3 pb-4"
                      >
                        <div className="grid min-w-[760px] grid-cols-[56px_1fr]">
                        <div className="flex flex-col" style={{ height: calendarGridHeight }}>
                          {calendarHours.map((hour) => (
                            <div
                              key={hour}
                              className="pr-2 text-right text-[11px] text-gray-400"
                              style={{ height: calendarHourHeight }}
                            >
                              <div className="pt-0.5">{String(hour).padStart(2, '0')}:00</div>
                            </div>
                          ))}
                        </div>
                        <div className="relative border-l border-gray-100" style={{ height: calendarGridHeight }}>
                          <div
                            className="absolute inset-0 grid"
                            style={{ gridTemplateRows: `repeat(${calendarHours.length}, ${calendarHourHeight}px)` }}
                          >
                            {calendarHours.map((hour) => (
                              <div
                                key={hour}
                                className={cn(
                                  "border-t border-gray-100",
                                  unavailabilityMarking && "bg-red-50/40",
                                )}
                              />
                            ))}
                          </div>
                          {unavailabilityDriverId && dayUnavailabilityBlocks.map((slot) => (
                            <div
                              key={slot.id}
                              title={`${slot.startTime} - ${slot.endTime}`}
                              className="absolute left-0 right-0 z-10 pointer-events-none rounded bg-red-100/70 border border-red-300"
                              style={{
                                top: getUnavailabilityTop(slot.startTime),
                                height: getUnavailabilityHeight(slot.startTime, slot.endTime),
                              }}
                            >
                              <span className="px-1 text-[10px] font-semibold text-red-700">
                                {slot.startTime} - {slot.endTime}
                              </span>
                            </div>
                          ))}
                          {unavailabilityMarking && (
                            <div
                              className="absolute inset-0 z-30 grid"
                              style={{ gridTemplateRows: `repeat(${calendarHours.length}, ${calendarHourHeight}px)` }}
                            >
                              {calendarHours.map((hour) => {
                                const dateKey = buildDateKey(calendarDate);
                                const startTime = `${String(hour).padStart(2, '0')}:00`;
                                const isBlocked = dayUnavailabilityBlocks.some((slot) => slot.startTime === startTime);
                                return (
                                  <button
                                    key={hour}
                                    type="button"
                                    onClick={() => toggleUnavailabilityHour(unavailabilityDriverId, dateKey, hour)}
                                    className={cn(
                                      "w-full cursor-pointer border-t border-gray-100 text-left transition",
                                      isBlocked ? "bg-red-200/70 hover:bg-red-300/70" : "hover:bg-red-100/60",
                                    )}
                                  >
                                    <span className="px-1 text-[10px] font-semibold text-red-700">
                                      {isBlocked ? 'Bloqueado' : 'Disponible'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {isSameDay(calendarDate, calendarToday) && nowTop != null && (
                            <div className="absolute left-0 right-0 z-20" style={{ top: nowTop }}>
                              <div className="relative">
                                <div className="h-0.5 bg-rose-500" />
                                <div className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-rose-500" />
                                <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white px-1.5 text-[10px] font-semibold text-rose-500 shadow">
                                  {nowTimeLabel}
                                </span>
                              </div>
                            </div>
                          )}
                          {dayJobs.map((item) => {
                            const style = getEventBlockStyle(item.start, item.end, calendarDate);
                            const longDistanceDetails = getCalendarLongDistanceDetails(item.job);
                            const estimateLabel = getCalendarCardLabel(item);
                            const estimateMode = item.job.isLongDistance ? 'long-distance' : 'hourly';
                            const driver = item.job.driverId ? driversById.get(item.job.driverId) : null;
                            const driverLabel = driver?.name ?? 'Sin asignar';
                            const vehicle = getJobVehicle(item.job);
                            const calendarOwnerLabel = vehicle ? `${driverLabel} | ${vehicle.name}` : driverLabel;
                            const driverColors = getDriverColors(item.job.driverId);
                            const layoutEntry = dayLayout.get(item.job.id);
                            const columnStyle = getEventColumnStyle(layoutEntry);
                            const overlapColumns = layoutEntry?.columns ?? 1;
                            const isOverlapped = overlapColumns > 1;
                            const isDense = overlapColumns > 2;
                            const eventTitle = `${calendarOwnerLabel}\n${item.job.clientName}\n${formatJobRangeForDay(item.start, item.end, calendarDate)}${estimateLabel ? `\n${isExternalDriver(driver ?? null) ? 'Neto' : 'Total'} ${estimateLabel}` : ''}\n${item.job.helpersCount ?? 0} ayudantes\n${formatJobAccessSummary(item.job)}`;
                            if (!style) return null;
                            return (
                              <div
                                key={item.job.id}
                                onClick={() => openJobDetail(item.job.id)}
                                title={eventTitle}
                                className={cn(
                                  "calendar-event absolute cursor-pointer rounded-lg border py-1 shadow-sm transition hover:shadow overflow-hidden",
                                  isOverlapped && "calendar-event--overlapped",
                                  isDense ? "pl-1 pr-1 text-[10px]" : "pl-2 pr-12 text-[11px]"
                                )}
                                style={{
                                  top: style.top,
                                  height: style.height,
                                  '--calendar-event-height': `${style.height}px`,
                                  ...columnStyle,
                                  backgroundColor: driverColors.background,
                                  borderColor: driverColors.border,
                                  color: driverColors.text,
                                } as CSSProperties}
                              >
                                {!isDense && estimateLabel && (
                                  <span className={cn(
                                    "absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap",
                                    estimateMode === 'long-distance' ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"
                                  )}>
                                    {estimateLabel}
                                  </span>
                                )}
                                <div className={cn("calendar-event__line font-semibold uppercase tracking-wide", isDense ? "text-[9px]" : "text-[10px]")} style={{ color: driverColors.accent }}>
                                  {calendarOwnerLabel}
                                </div>
                                <div className="calendar-event__line font-semibold">{item.job.clientName}</div>
                                {isDense && estimateLabel && <div className="calendar-event__line font-semibold">{estimateLabel}</div>}
                                <div className="calendar-event__line flex items-center gap-1 truncate text-[9px]">
                                  <UserRound size={10} aria-label="Ayudantes" /> {item.job.helpersCount ?? 0} · {formatJobAccessSummary(item.job)}
                                </div>
                                <div className={cn("calendar-event__line", isDense ? "text-[9px]" : "text-[10px]")} style={{ color: driverColors.accent }}>
                                  {longDistanceDetails ? `LD ${longDistanceDetails.distanceLabel}` : formatJobRangeForDay(item.start, item.end, calendarDate)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        </div>
                      </div>
                      {calendarHorizontalRange}
                    </div>
                    <div className="space-y-3">
                      {(() => {
                        const dayWeather = getForecastForDate(weatherForecast, buildDateKey(calendarDate));
                        if (!dayWeather) return null;
                        const emoji = formatWeatherSummary(dayWeather);
                        return (
                          <div className="rounded-2xl border bg-gradient-to-b from-sky-100 to-white p-4 text-center">
                            {emoji ? <div className="text-6xl leading-none mb-2">{emoji.split(' ')[0]}</div> : null}
                            <p className="text-lg font-bold text-gray-800">
                              {dayWeather.temperatureMin != null && dayWeather.temperatureMax != null
                                ? `${Math.round(dayWeather.temperatureMin)}\u00B0 / ${Math.round(dayWeather.temperatureMax)}\u00B0`
                                : dayWeather.temperatureMin != null
                                  ? `${Math.round(dayWeather.temperatureMin)}\u00B0 / --\u00B0`
                                  : dayWeather.temperatureMax != null
                                    ? `--\u00B0 / ${Math.round(dayWeather.temperatureMax)}\u00B0`
                                    : '--\u00B0 / --\u00B0'}
                            </p>
                            {dayWeather.precipitationProbability != null && dayWeather.precipitationProbability > 0 && (
                              <p className="mt-1 text-sm text-blue-600 font-medium">
                                {String.fromCodePoint(0x1F4A7)} {Math.round(dayWeather.precipitationProbability)}%
                              </p>
                            )}
                            {dayWeather.precipitationProbability != null && dayWeather.precipitationProbability === 0 && (
                              <p className="mt-1 text-sm text-gray-400">Sin lluvia</p>
                            )}
                          </div>
                        );
                      })()}
                      <div className="rounded-2xl border bg-gray-50 p-3 text-xs">
                        <p className="text-[11px] uppercase tracking-wide text-gray-400">Huecos disponibles</p>
                        {dayFreeHours.length === 0 ? (
                          <p className="mt-2 text-xs text-gray-500">No hay huecos libres para este dia.</p>
                        ) : (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {dayFreeHours.map((hour) => (
                              <span
                                key={hour}
                                className="rounded-full border border-emerald-200 bg-white px-2 py-1 text-[11px] text-emerald-700"
                              >
                                {String(hour).padStart(2, '0')}:00
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {calendarView === 'week' && (
                  <div className="mt-4 rounded-2xl border bg-white p-3">
                    <div
                      ref={calendarWeekScrollRef}
                      onScroll={(event) => syncCalendarScrollState(event.currentTarget)}
                      className="calendar-horizontal-scroll overflow-x-auto pb-4"
                    >
                      <div className="min-w-[1280px]">
                        <div className="grid grid-cols-[56px_repeat(7,1fr)] text-[11px] text-gray-500">
                          <div />
                          {weekDays.map((day) => {
                            const isToday = isSameDay(day, calendarToday);
                            const dayKey = buildDateKey(day);
                            const dayWeather = getForecastForDate(weatherForecast, dayKey);
                            const weatherSummary = formatWeatherSummary(dayWeather);
                            const weatherEmoji = weatherSummary ? weatherSummary.split(' ')[0] : null;
                            const dayNet = weeklyNetByDay.get(dayKey);
                            return (
                              <div
                                key={dayKey}
                                className={cn(
                                  "px-1 py-1 text-center",
                                  isToday ? "text-blue-600" : "text-gray-600"
                                )}
                              >
                                <div className="text-[11px] font-semibold">{dayFormatter.format(day)}</div>
                                {dayWeather && (
                                  <div className="mt-0.5">
                                    <div className="text-2xl leading-none">{weatherEmoji}</div>
                                    <div className="text-[10px] leading-tight text-gray-500">
                                      {dayWeather.temperatureMin != null ? Math.round(dayWeather.temperatureMin) : '--'}{String.fromCharCode(176)}/{dayWeather.temperatureMax != null ? Math.round(dayWeather.temperatureMax) : '--'}{String.fromCharCode(176)}
                                      {dayWeather.precipitationProbability != null && dayWeather.precipitationProbability > 0 ? ` ${Math.round(dayWeather.precipitationProbability)}%` : ''}
                                    </div>
                                  </div>
                                )}
                                {canSeeMoney && dayNet && (
                                  <div
                                    className={cn(
                                      "mt-1 rounded-md px-1 py-0.5 text-[10px] font-semibold",
                                      dayNet.missing > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700",
                                    )}
                                    title={dayNet.missing > 0 ? `${dayNet.missing} flete(s) sin precio: neto parcial` : 'Neto del día'}
                                  >
                                    {dayNet.missing > 0 ? 'Neto parcial' : 'Neto'} {currencyFormatter.format(roundMoney(dayNet.net))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-2 grid grid-cols-[56px_repeat(7,1fr)]">
                          <div className="flex flex-col" style={{ height: calendarGridHeight }}>
                            {calendarHours.map((hour) => (
                              <div
                                key={hour}
                                className="pr-2 text-right text-[11px] text-gray-400"
                                style={{ height: calendarHourHeight }}
                              >
                                <div className="pt-0.5">{String(hour).padStart(2, '0')}:00</div>
                              </div>
                            ))}
                          </div>
                          {weekDays.map((day) => {
                            const items = getDayJobs(day);
                            const dayLayoutWeek = buildDayLayout(items, day);
                            const isToday = isSameDay(day, calendarToday);
                            return (
                              <div
                                key={buildDateKey(day)}
                                className={cn(
                                  "relative border-l border-gray-100",
                                  isToday ? "bg-blue-50/40" : "bg-white"
                                )}
                                style={{ height: calendarGridHeight }}
                              >
                                <div
                                  className="absolute inset-0 grid"
                                  style={{ gridTemplateRows: `repeat(${calendarHours.length}, ${calendarHourHeight}px)` }}
                                >
                                  {calendarHours.map((hour) => (
                                    <div key={hour} className="border-t border-gray-100" />
                                  ))}
                                </div>
                                {unavailabilityDriverId && getUnavailabilityForDate(unavailabilityDriverId, buildDateKey(day)).map((slot) => (
                                  <div
                                    key={slot.id}
                                    title={`${slot.startTime} - ${slot.endTime}`}
                                    className="absolute left-0 right-0 z-10 pointer-events-none rounded bg-red-100/70 border border-red-300"
                                    style={{
                                      top: getUnavailabilityTop(slot.startTime),
                                      height: getUnavailabilityHeight(slot.startTime, slot.endTime),
                                    }}
                                  />
                                ))}
                                {isToday && nowTop != null && (
                                  <div className="absolute left-0 right-0 z-20" style={{ top: nowTop }}>
                                    <div className="h-0.5 bg-rose-500" />
                                  </div>
                                )}
                                {items.map((item) => {
                                  const style = getEventBlockStyle(item.start, item.end, day);
                                  const longDistanceDetails = getCalendarLongDistanceDetails(item.job);
                                  const estimateLabel = getCalendarCardLabel(item);
                                  const estimateMode = item.job.isLongDistance ? 'long-distance' : 'hourly';
                                  const driver = item.job.driverId ? driversById.get(item.job.driverId) : null;
                                  const driverLabel = driver?.name ?? 'Sin asignar';
                                  const vehicle = getJobVehicle(item.job);
                                  const calendarOwnerLabel = vehicle ? `${driverLabel} | ${vehicle.name}` : driverLabel;
                                  const driverColors = getDriverColors(item.job.driverId);
                                  const layoutEntry = dayLayoutWeek.get(item.job.id);
                                  const columnStyle = getEventColumnStyle(layoutEntry);
                                  const overlapColumns = layoutEntry?.columns ?? 1;
                                  const isOverlapped = overlapColumns > 1;
                                  const isDense = overlapColumns > 2;
                                  const eventTitle = `${calendarOwnerLabel}\n${item.job.clientName}\n${formatJobRangeForDay(item.start, item.end, day)}${estimateLabel ? `\n${isExternalDriver(driver ?? null) ? 'Neto' : 'Total'} ${estimateLabel}` : ''}\n${item.job.helpersCount ?? 0} ayudantes\n${formatJobAccessSummary(item.job)}`;
                                  if (!style) return null;
                                  return (
                                    <div
                                      key={item.job.id}
                                      onClick={() => openJobDetail(item.job.id)}
                                      title={eventTitle}
                                      className={cn(
                                        "calendar-event absolute cursor-pointer rounded-md border py-1 shadow-sm transition hover:shadow overflow-hidden",
                                        isOverlapped && "calendar-event--overlapped",
                                        isDense ? "pl-1 pr-1 text-[9px]" : "pl-1.5 pr-11 text-[10px]"
                                      )}
                                      style={{
                                        top: style.top,
                                        height: style.height,
                                        '--calendar-event-height': `${style.height}px`,
                                        ...columnStyle,
                                        backgroundColor: driverColors.background,
                                        borderColor: driverColors.border,
                                        color: driverColors.text,
                                      } as CSSProperties}
                                    >
                                      {!isDense && estimateLabel && (
                                        <span className={cn(
                                          "absolute right-0.5 top-0.5 rounded-full px-1.5 py-0.5 text-[8px] font-semibold whitespace-nowrap",
                                          estimateMode === 'long-distance' ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"
                                        )}>
                                          {estimateLabel}
                                        </span>
                                      )}
                                      <div className={cn("calendar-event__line font-semibold uppercase tracking-wide", isDense ? "text-[8px]" : "text-[9px]")} style={{ color: driverColors.accent }}>
                                        {calendarOwnerLabel}
                                      </div>
                                      <div className="calendar-event__line font-semibold">{item.job.clientName}</div>
                                      {isDense && estimateLabel && <div className="calendar-event__line font-semibold">{estimateLabel}</div>}
                                      <div className="calendar-event__line flex items-center gap-1 truncate text-[8px]">
                                        <UserRound size={9} aria-label="Ayudantes" /> {item.job.helpersCount ?? 0} · {formatJobAccessSummary(item.job)}
                                      </div>
                                      <div className={cn("calendar-event__line", isDense ? "text-[8px]" : "text-[9px]")} style={{ color: driverColors.accent }}>
                                        {longDistanceDetails ? `LD ${longDistanceDetails.distanceLabel}` : formatJobRangeForDay(item.start, item.end, day)}
                                      </div>
                                    </div>
                                  );
                                })}
                                {unavailabilityMarking && (
                                  <div
                                    className="absolute inset-0 z-30 grid"
                                    style={{ gridTemplateRows: `repeat(${calendarHours.length}, ${calendarHourHeight}px)` }}
                                  >
                                    {calendarHours.map((hour) => {
                                      const dateKey = buildDateKey(day);
                                      const startTime = `${String(hour).padStart(2, '0')}:00`;
                                      const isBlocked = getUnavailabilityForDate(unavailabilityDriverId, dateKey).some((slot) => slot.startTime === startTime);
                                      return (
                                        <button
                                          key={hour}
                                          type="button"
                                          onClick={() => toggleUnavailabilityHour(unavailabilityDriverId, dateKey, hour)}
                                          className={cn(
                                            "w-full cursor-pointer border-t border-gray-100",
                                            isBlocked ? "bg-red-200/70 hover:bg-red-300/70" : "hover:bg-red-100/60",
                                          )}
                                        />
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {calendarHorizontalRange}
                  </div>
                )}

                {calendarView === 'month' && (
                  <div className="mt-4">
                    <div className="grid grid-cols-7 gap-2 text-[11px] uppercase tracking-wide text-gray-400">
                      <span>Lun</span>
                      <span>Mar</span>
                      <span>Mie</span>
                      <span>Jue</span>
                      <span>Vie</span>
                      <span>Sab</span>
                      <span>Dom</span>
                    </div>
                    <div className="mt-2 grid grid-cols-7 gap-2">
                      {monthDays.map((day) => {
                        const items = getDayJobs(day);
                        const isCurrentMonth = isSameMonth(day, calendarDate);
                        const isToday = isSameDay(day, calendarToday);
                        const dayKey = buildDateKey(day);
                        const dayWeather = getForecastForDate(weatherForecast, dayKey);
                        const weatherSummary = formatWeatherSummary(dayWeather);
                        const weatherEmoji = weatherSummary ? weatherSummary.split(' ')[0] : null;
                        return (
                          <div
                            key={dayKey}
                            className={cn(
                              "min-h-[90px] rounded-2xl border p-2 text-[11px]",
                              isCurrentMonth ? "border-gray-100 bg-white" : "border-gray-100 bg-gray-50 text-gray-400"
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <span className={cn("text-xs font-semibold", isToday ? "text-blue-600" : "text-gray-700")}>
                                  {day.getDate()}
                                </span>
                                {dayWeather && (
                                  <span className="ml-1 text-lg leading-none align-middle">{weatherEmoji}</span>
                                )}
                              </div>
                              {items.length > 0 && (
                                <span className="rounded-full bg-blue-50 px-2 py-[2px] text-[10px] text-blue-600">
                                  {items.length} {items.length === 1 ? 'flete' : 'fletes'}
                                </span>
                              )}
                            </div>
                            <div className="mt-2 space-y-1">
                              {items.slice(0, 3).map((item) => {
                                const longDistanceDetails = getCalendarLongDistanceDetails(item.job);
                                const estimateLabel = getCalendarCardLabel(item);
                                const estimateMode = item.job.isLongDistance ? 'long-distance' : 'hourly';
                                const driver = item.job.driverId ? driversById.get(item.job.driverId) : null;
                                const driverLabel = driver?.name ?? 'Sin asignar';
                                const vehicle = getJobVehicle(item.job);
                                const calendarOwnerLabel = vehicle ? `${driverLabel} | ${vehicle.name}` : driverLabel;
                                const driverColors = getDriverColors(item.job.driverId);
                                return (
                                  <div
                                    key={item.job.id}
                                    onClick={() => openJobDetail(item.job.id)}
                                    className="relative rounded border px-2 py-1 text-[9px] leading-tight cursor-pointer hover:shadow"
                                    style={{
                                      backgroundColor: driverColors.background,
                                      borderColor: driverColors.border,
                                      color: driverColors.text,
                                    }}
                                    title={`${isExternalDriver(driver ?? null) ? 'Neto' : 'Total'} ${estimateLabel ?? 'N/D'} · ${item.job.helpersCount ?? 0} ayudantes`}
                                  >
                                    {estimateLabel && (
                                      <span className={cn(
                                        "absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[8px] font-semibold whitespace-nowrap",
                                        estimateMode === 'long-distance' ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"
                                      )}>
                                        {estimateLabel}
                                      </span>
                                    )}
                                    <div className="truncate font-semibold" style={{ color: driverColors.accent }}>
                                      {calendarOwnerLabel}
                                    </div>
                                    <div className="truncate">
                                      <UserRound size={9} className="inline" aria-label="Ayudantes" /> {item.job.helpersCount ?? 0} · {formatJobAccessSummary(item.job)} - {longDistanceDetails ? `LD ${longDistanceDetails.distanceLabel}` : formatJobRangeForDay(item.start, item.end, day)} {item.job.clientName}
                                    </div>
                                  </div>
                                );
                              })}
                              {items.length > 3 && (
                                <p className="text-[10px] text-gray-400">+{items.length - 3} mas</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="mt-4 text-[11px] text-gray-400">
                  Huecos estimados por bloques de 1 hora entre {String(calendarStartHour).padStart(2, '0')}:00 y {String(calendarEndHour - 1).padStart(2, '0')}:00,
                  segun la duracion estimada de cada flete. Solo se muestran fletes con fecha y hora definida.
                </p>
              </div>
            </div>
          )}

          {tab === 'leads' && (
            <AdminLeads canDelete={isOwner} />
          )}

          {tab === 'drivers' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-400">Conductores</p>
                  <h2 className="text-lg font-semibold text-gray-900">Gestion de conductores</h2>
                  {canSeeMoney && (
                    <p className="text-xs text-gray-500">La deuda con el dueno se calcula sobre fletes cobrados y es acumulada hasta registrar una liquidacion manual.</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDriverModalOpen(true)}
                  className="rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-blue-700"
                >
                  Agregar Conductor
                </button>
              </div>

              <div className="rounded-2xl border bg-white p-3 shadow-sm space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-900">Mapa general</p>
                  <span className="text-xs text-gray-400">
                    {isDriversMapRealtimeActive ? 'Actualiza cada 2s' : 'Actualiza cada 12s'}
                  </span>
                </div>
                <div ref={driversMapContainerRef} className="relative">
                  <DriversOverviewMap locations={driverLocations} drivers={drivers} jobs={jobs} />
                  {loadingLocations && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/70 text-xs text-gray-500">
                      Cargando ubicaciones...
                    </div>
                  )}
                </div>
                <p className="text-xs text-gray-400">
                  Mientras el mapa este visible, refresca ubicaciones y estados en tiempo real cada 2 segundos.
                </p>
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-gray-400">Vehiculos</p>
                    <p className="text-sm font-semibold text-gray-900">Carga y costos</p>
                  </div>
                  <span className="text-xs text-gray-400">{vehicles.length} registrados</span>
                </div>
                <form onSubmit={handleSaveVehicle} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_1fr_1fr_auto]">
                  <div>
                    <label className="text-xs text-gray-500">Nombre</label>
                    <input
                      value={vehicleName}
                      onChange={(event) => setVehicleName(event.target.value)}
                      placeholder="Nombre del vehiculo"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Tamano</label>
                    <select
                      value={vehicleSize}
                      onChange={(event) => setVehicleSize(event.target.value as 'chico' | 'mediano' | 'grande')}
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                    >
                      <option value="chico">Chico</option>
                      <option value="mediano">Mediano</option>
                      <option value="grande">Grande</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Propiedad</label>
                    <select
                      value={vehicleOwnershipType}
                      onChange={(event) => setVehicleOwnershipType(event.target.value as VehicleOwnershipType)}
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                    >
                      <option value="owner">Del dueno</option>
                      <option value="driver">Del chofer</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Precio hora</label>
                    <input
                      value={vehicleHourlyRateInput}
                      onChange={(event) => setVehicleHourlyRateInput(event.target.value)}
                      placeholder="Ej: 45000"
                      type="number"
                      min="0"
                      step="0.01"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Margen dueno</label>
                    <input
                      value={vehicleCompanyHourlyMarginInput}
                      onChange={(event) => setVehicleCompanyHourlyMarginInput(event.target.value)}
                      placeholder="Ej: 10000"
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={vehicleOwnershipType !== 'driver'}
                      className="mt-1 w-full rounded border px-3 py-2 text-sm disabled:bg-gray-100 disabled:text-gray-400"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Gasto por km</label>
                    <input
                      value={vehicleCostPerKmInput}
                      onChange={(event) => setVehicleCostPerKmInput(event.target.value)}
                      placeholder="0.00"
                      type="number"
                      min="0"
                      step="0.01"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Precio km larga dist.</label>
                    <input
                      value={vehiclePricePerLongDistanceKmInput}
                      onChange={(event) => setVehiclePricePerLongDistanceKmInput(event.target.value)}
                      placeholder="0.00"
                      type="number"
                      min="0"
                      step="0.01"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Gasto fijo mensual</label>
                    <input
                      value={vehicleFixedMonthlyInput}
                      onChange={(event) => setVehicleFixedMonthlyInput(event.target.value)}
                      placeholder="0.00"
                      type="number"
                      min="0"
                      step="0.01"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">Precio km larga dist.</label>
                    <input
                      value={vehiclePricePerLongDistanceKmInput}
                      onChange={(event) => setVehiclePricePerLongDistanceKmInput(event.target.value)}
                      placeholder="Ej: 800"
                      type="number"
                      min="0"
                      step="0.01"
                      className="mt-1 w-full rounded border px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-end">
                    <div className="flex w-full gap-2">
                      <button
                        type="submit"
                        disabled={savingVehicle}
                        className="flex-1 rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {savingVehicle ? 'Guardando...' : editingVehicleId ? 'Guardar' : 'Agregar'}
                      </button>
                      {editingVehicleId && (
                        <button
                          type="button"
                          onClick={resetVehicleForm}
                          className="rounded border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600"
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  </div>
                </form>
                <div className="space-y-2">
                  {loadingVehicles && <p className="text-sm text-gray-500">Cargando vehiculos...</p>}
                  {!loadingVehicles && vehicles.length === 0 && (
                    <p className="text-sm text-gray-500">No hay vehiculos cargados.</p>
                  )}
                  {!loadingVehicles && vehicles.length > 0 && (
                    <div className="space-y-2">
                      {vehicles.map((vehicle) => (
                        <div key={vehicle.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-sm">
                          <div>
                            <p className="font-semibold text-gray-900">{vehicle.name}</p>
                            <p className="text-xs text-gray-500">
                              {vehicleSizeLabels[vehicle.size]} | {vehicleOwnershipLabels[vehicle.ownershipType]}
                            </p>
                          </div>
                          <div className="text-xs text-gray-600">
                            <span className="font-semibold text-gray-800">{currencyFormatter.format(vehicle.costPerKm)}</span> / km
                          </div>
                          <div className="text-xs text-gray-600">
                            <span className="font-semibold text-gray-800">
                              {Number.isFinite(vehicle.pricePerLongDistanceKm)
                                ? currencyFormatter.format(Number(vehicle.pricePerLongDistanceKm))
                                : 'Sin precio'}
                            </span> / km LD
                          </div>
                          <div className="text-xs text-gray-600">
                            <span className="font-semibold text-gray-800">
                              {Number.isFinite(vehicle.hourlyRate) ? currencyFormatter.format(Number(vehicle.hourlyRate)) : 'Usa precio global'}
                            </span> / h
                          </div>
                          {vehicle.ownershipType === 'driver' && (
                            <div className="text-xs text-gray-600">
                              <span className="font-semibold text-gray-800">{currencyFormatter.format(getVehicleCompanyHourlyMargin(vehicle))}</span> margen
                            </div>
                          )}
                          <div className="text-xs text-gray-600">
                            <span className="font-semibold text-gray-800">{currencyFormatter.format(vehicle.fixedMonthlyCost)}</span> mensual
                          </div>
                          {Number.isFinite(vehicle.pricePerLongDistanceKm) && (
                            <div className="text-xs text-gray-600">
                              <span className="font-semibold text-gray-800">{currencyFormatter.format(Number(vehicle.pricePerLongDistanceKm))}</span> / km LD
                            </div>
                          )}
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleEditVehicle(vehicle)}
                              className="rounded border border-gray-200 px-2 py-1 text-xs font-semibold text-gray-600"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVehicle(vehicle.id)}
                              className="rounded border border-red-200 px-2 py-1 text-xs font-semibold text-red-500"
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {loadingDrivers && <p className="text-sm text-gray-500">Cargando conductores...</p>}
              {!loadingDrivers && drivers.length === 0 && <p className="text-sm text-gray-500">No hay conductores registrados.</p>}
              {!loadingDrivers && drivers.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {drivers.map((driver) => {
                    const isActive = driver.active;
                    const assignedVehicle = driver.vehicleId ? vehiclesById.get(driver.vehicleId) : null;
                    const driverColors = getDriverColors(driver.id);
                    const debtSummary = driverDebtSummaryById.get(driver.id) ?? {
                      collectedTrips: 0,
                      collectedTotal: 0,
                      driverKept: 0,
                      grossOwnerDebt: 0,
                      settledAmount: 0,
                      outstandingDebt: 0,
                    };
                    const debtDraft = driverDebtDrafts[driver.id] ?? '';
                    const isSettlingDebt = settlingDriverId === driver.id;
                    const driverHistory = driverJobHistoryById.get(driver.id) ?? [];
                    const isHistoryExpanded = expandedDriverHistoryId === driver.id;
                    return (
                      <div
                        key={driver.id}
                        className={cn(
                          "flex h-full flex-col justify-between rounded-xl border bg-white p-4 shadow-sm",
                          isHistoryExpanded ? "sm:col-span-2 lg:col-span-3" : ""
                        )}
                        style={{ borderColor: driverColors.border }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: driverColors.accent }} />
                              <p className="text-base font-semibold text-gray-900">{driver.name}</p>
                            </div>
                            <p className="text-sm font-semibold text-gray-800">
                              Codigo: <span className="font-mono">{driver.code}</span>
                            </p>
                            <p className="text-xs text-gray-500">{driver.phone || 'Sin telefono'}</p>
                            <p className="text-xs text-gray-400">
                              Ubicacion: {driverLocationsById.has(driver.id) ? 'Disponible' : 'Sin datos'}
                            </p>
                            {canSeeMoney && (
                              <div className="mt-2 rounded-lg border border-amber-100 bg-amber-50 px-2.5 py-2">
                                <p className="text-[11px] uppercase tracking-wide text-amber-700">Deuda con el dueno</p>
                                <p className="text-base font-semibold text-amber-900">{currencyFormatter.format(debtSummary.outstandingDebt)}</p>
                                <p className="text-[11px] text-amber-800">
                                  {debtSummary.collectedTrips} cobrados | Liquidado {currencyFormatter.format(debtSummary.settledAmount)}
                                </p>
                                <p className="text-[11px] text-amber-800">
                                  Total a favor del dueno {currencyFormatter.format(debtSummary.grossOwnerDebt)}
                                </p>
                                <div className="mt-2 flex flex-wrap items-end gap-2">
                                  <label className="min-w-[140px] flex-1">
                                    <span className="text-[11px] uppercase tracking-wide text-amber-700">Monto cobrado</span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      min="0"
                                      step="0.01"
                                      placeholder={debtSummary.outstandingDebt > 0 ? String(debtSummary.outstandingDebt) : '0'}
                                      value={debtDraft}
                                      onChange={(event) => {
                                        const value = event.target.value;
                                        setDriverDebtDrafts((prev) => ({ ...prev, [driver.id]: value }));
                                      }}
                                      className="mt-1 w-full rounded border border-amber-200 bg-white px-2 py-1 text-xs text-gray-700"
                                      disabled={isSettlingDebt || debtSummary.outstandingDebt <= 0}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleSettleDriverDebt(driver)}
                                    disabled={isSettlingDebt || debtSummary.outstandingDebt <= 0}
                                    className="rounded border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {isSettlingDebt ? 'Liquidando...' : 'Liquidar deuda'}
                                  </button>
                                </div>
                              </div>
                            )}
                            <div className="mt-2">
                              <label className="text-[11px] uppercase tracking-wide text-gray-400">Vehiculo</label>
                              <select
                                value={driver.vehicleId ?? ''}
                                onChange={(event) => handleAssignVehicle(driver, event.target.value)}
                                className="mt-1 w-full rounded border px-2 py-1 text-xs"
                              >
                                <option value="">Sin asignar</option>
                                {vehicles.map((vehicle) => (
                                  <option key={vehicle.id} value={vehicle.id}>
                                    {vehicle.name} ({vehicleSizeLabels[vehicle.size]}, {vehicleOwnershipLabels[vehicle.ownershipType]})
                                  </option>
                                ))}
                              </select>
                              {assignedVehicle && (
                                <p className="mt-1 text-[11px] text-gray-500">
                                  {currencyFormatter.format(assignedVehicle.costPerKm)} / km
                                  {Number.isFinite(assignedVehicle.pricePerLongDistanceKm)
                                    ? ` | LD ${currencyFormatter.format(Number(assignedVehicle.pricePerLongDistanceKm))} / km`
                                    : ''}
                                  {Number.isFinite(assignedVehicle.hourlyRate)
                                    ? ` | ${currencyFormatter.format(Number(assignedVehicle.hourlyRate))} / h`
                                    : ''}
                                  {Number.isFinite(assignedVehicle.pricePerLongDistanceKm)
                                    ? ` | LD ${currencyFormatter.format(Number(assignedVehicle.pricePerLongDistanceKm))} / km`
                                    : ''}
                                  {assignedVehicle.ownershipType === 'driver'
                                    ? ` | Margen dueno ${currencyFormatter.format(getVehicleCompanyHourlyMargin(assignedVehicle))} / h`
                                    : ''}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isActive}
                              onClick={() => handleToggleDriver(driver)}
                              className={cn(
                                "relative inline-flex h-6 w-11 items-center rounded-full transition",
                                isActive ? "bg-emerald-500" : "bg-gray-300"
                              )}
                            >
                              <span
                                className={cn(
                                  "inline-block h-5 w-5 transform rounded-full bg-white shadow transition",
                                  isActive ? "translate-x-5" : "translate-x-1"
                                )}
                              />
                            </button>
                            <span className={cn("text-[11px] font-semibold", isActive ? "text-emerald-600" : "text-gray-500")}>
                              {isActive ? 'Activo' : 'Inactivo'}
                            </span>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectDriverMap(driver.id)}
                            className="rounded border px-2 py-1 text-xs font-semibold text-blue-600"
                          >
                            Ver mapa
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedDriverHistoryId((current) => (current === driver.id ? null : driver.id))}
                            className="rounded border px-2 py-1 text-xs font-semibold text-gray-700"
                          >
                            {isHistoryExpanded ? 'Ocultar historial' : `Ver historial (${driverHistory.length})`}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDriver(driver.id)}
                            className="rounded border border-red-200 px-2 py-1 text-xs font-semibold text-red-500"
                          >
                            Eliminar
                          </button>
                        </div>
                        {isHistoryExpanded && (
                          <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs uppercase tracking-wide text-gray-400">Historial de trabajos</p>
                                <p className="text-sm text-gray-600">
                                  {driverHistory.length > 0
                                    ? `${driverHistory.length} fletes completados asignados a este conductor.`
                                    : 'Sin fletes completados asignados.'}
                                </p>
                              </div>
                              {canSeeMoney && (
                                <div className="text-right text-xs text-gray-600">
                                  <p>Cobrado: <span className="font-semibold text-gray-900">{currencyFormatter.format(debtSummary.collectedTotal)}</span></p>
                                  <p>Conductor: <span className="font-semibold text-gray-900">{currencyFormatter.format(debtSummary.driverKept)}</span></p>
                                </div>
                              )}
                            </div>
                            {driverHistory.length > 0 && (
                              <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                                {driverHistory.map((item) => {
                                  const { entry, payment, vehicle, billedHours, hourlyValue, totalValue, hourlyDistribution, debt } = item;
                                  const job = entry.job;
                                  const statusMeta = getStatusBadge(job.status);
                                  const completedAt = entry.endMs != null
                                    ? new Date(entry.endMs).toLocaleString('es-AR')
                                    : job.scheduledAt != null
                                      ? new Date(job.scheduledAt).toLocaleString('es-AR')
                                      : job.scheduledDate ?? 'Sin fecha';
                                  const distanceKm = jobDistanceKmById.get(job.id) ?? null;
                                  const billedHoursLabel = billedHours != null ? `${billedHours.toFixed(2).replace(/\.?0+$/, '')} h` : 'N/D';
                                  return (
                                    <div key={job.id} className="rounded-lg border bg-white p-3">
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                          <div className="flex flex-wrap items-center gap-2">
                                            <p className="font-semibold text-gray-900">{job.clientName}</p>
                                            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", statusMeta.className)}>
                                              {statusMeta.label}
                                            </span>
                                            {job.isLongDistance && (
                                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                                                Larga Dist.
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-xs text-gray-500">{completedAt}</p>
                                          <p className="mt-1 text-xs text-gray-600">
                                            {job.pickup?.address || 'Origen sin direccion'} {'->'} {job.dropoff?.address || 'Destino sin direccion'}
                                             <span className="mt-1 block text-[11px] text-gray-500">{formatJobAccessSummary(job)}</span>
                                          </p>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => setSelectedJobId(job.id)}
                                          className="rounded border px-2 py-1 text-xs font-semibold text-blue-600"
                                        >
                                          Ver detalle
                                        </button>
                                      </div>
                                      <div className="mt-3 grid gap-2 text-xs text-gray-600 sm:grid-cols-2 lg:grid-cols-4">
                                        <p><span className="font-semibold text-gray-800">Vehiculo:</span> {vehicle?.name ?? 'Sin vehiculo'}</p>
                                        <p><span className="font-semibold text-gray-800">Horas:</span> {billedHoursLabel}</p>
                                        <p><span className="font-semibold text-gray-800">Distancia:</span> {distanceKm != null ? `${decimalFormatter.format(distanceKm)} km` : 'N/D'}</p>
                                        <p><span className="font-semibold text-gray-800">Pago:</span> {getPaymentMethodLabel(payment.method)}</p>
                                        {canSeeMoney && (
                                          <>
                                            <p><span className="font-semibold text-gray-800">Cobrado:</span> {payment.total != null ? currencyFormatter.format(payment.total) : 'Sin cargar'}</p>
                                            <p><span className="font-semibold text-gray-800">Estimado:</span> {totalValue != null ? currencyFormatter.format(totalValue) : 'N/D'}</p>
                                            <p><span className="font-semibold text-gray-800">Base:</span> {hourlyValue != null ? currencyFormatter.format(hourlyValue) : 'N/D'}</p>
                                            <p><span className="font-semibold text-gray-800">Conductor:</span> {hourlyDistribution?.driverShare != null ? currencyFormatter.format(hourlyDistribution.driverShare) : 'N/D'}</p>
                                            <p><span className="font-semibold text-gray-800">Dueno:</span> {hourlyDistribution?.ownerShare != null ? currencyFormatter.format(hourlyDistribution.ownerShare) : 'N/D'}</p>
                                            <p><span className="font-semibold text-gray-800">Deuda generada:</span> {debt.ownerDebt != null ? currencyFormatter.format(debt.ownerDebt) : 'Sin cobro'}</p>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {driverModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                  <div className="w-full max-w-lg rounded-2xl bg-white p-4 shadow-xl">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-blue-500">Nuevo conductor</p>
                        <h3 className="text-lg font-semibold text-gray-900">Agregar Conductor</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDriverModalOpen(false)}
                        className="rounded border px-3 py-1 text-xs text-gray-600"
                      >
                        Cerrar
                      </button>
                    </div>
                    <form onSubmit={handleCreateDriver} className="mt-4 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label className="text-xs text-gray-500">Nombre</label>
                          <input
                            value={driverName}
                            onChange={(e) => setDriverName(e.target.value)}
                            placeholder="Nombre del conductor"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                            required
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-xs text-gray-500">Codigo</label>
                          <div className="mt-1 flex gap-2">
                            <input
                              value={driverCode}
                              onChange={(e) => setDriverCode(e.target.value.toUpperCase())}
                              placeholder="Codigo"
                              className="w-full rounded border px-3 py-2 text-sm"
                              required
                            />
                            <button
                              type="button"
                              onClick={() => setDriverCode(buildDriverCode())}
                              className="rounded border px-3 text-xs"
                            >
                              Generar
                            </button>
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-xs text-gray-500">Telefono (opcional)</label>
                          <input
                            value={driverPhone}
                            onChange={(e) => setDriverPhone(e.target.value)}
                            placeholder="Telefono (opcional)"
                            className="mt-1 w-full rounded border px-3 py-2 text-sm"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDriverModalOpen(false)}
                          className="rounded border px-3 py-2 text-xs text-gray-600"
                        >
                          Cancelar
                        </button>
                        <button
                          disabled={savingDriver}
                          className="rounded bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                        >
                          {savingDriver ? 'Guardando...' : 'Guardar conductor'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'analytics' && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Ingreso por hora real</p>
                  <p className="text-3xl font-semibold text-gray-900">{realHourlyLabel}</p>
                  <p className="text-sm text-gray-500">{realHourlyMeta}</p>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Margen neto por viaje</p>
                  <p className="text-3xl font-semibold text-gray-900">{netMarginLabel}</p>
                  <p className="text-sm text-gray-500">{netMarginMeta}</p>
                  {variableCostLabel && (
                    <p className="text-sm text-gray-400">Costos: {variableCostLabel}</p>
                  )}
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Viajes por dia</p>
                  <p className="text-3xl font-semibold text-gray-900">{tripsPerDayLabel}</p>
                  <p className="text-sm text-gray-500">{tripsPerDayMeta}</p>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Km reales del mes</p>
                  <p className="text-3xl font-semibold text-gray-900">{distanceTotalLabel}</p>
                  <p className="text-sm text-gray-500">{distanceMeta}</p>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Clientes recurrentes</p>
                  <p className="text-3xl font-semibold text-gray-900">{recurringPercentLabel}</p>
                  <p className="text-sm text-gray-500">{recurringMeta}</p>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Costo por cliente promedio</p>
                  <p className="text-3xl font-semibold text-gray-900">{advertisingCostPerClientLabel}</p>
                  <p className="text-sm text-gray-500">{advertisingCostPerClientMeta}</p>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-sm uppercase tracking-wide text-gray-400">Costo fijo mensual</p>
                  <p className="text-3xl font-semibold text-gray-900">{fixedMonthlyCostLabel}</p>
                  <p className="text-sm text-gray-500">Se prorratea en el margen.</p>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Gastos sobre bruto</p>
                    <p className="text-xl font-semibold text-gray-900">Desglose de {currentMonthLabel}</p>
                    <p className="text-sm text-gray-500">{monthlyExpenseMeta}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs uppercase tracking-wide text-gray-400">Bruto mensual</p>
                    <p className="text-2xl font-semibold text-gray-900">{monthlyExpenseGrossLabel}</p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-sky-100 bg-sky-50 p-3">
                    <p className="text-xs uppercase tracking-wide text-sky-700">Bruto</p>
                    <p className="mt-1 text-2xl font-semibold text-sky-700">{monthlyExpenseGrossLabel}</p>
                  </div>
                  <div className="rounded-xl border border-red-100 bg-red-50 p-3">
                    <p className="text-xs uppercase tracking-wide text-red-700">Gastos</p>
                    <p className="mt-1 text-2xl font-semibold text-red-700">{monthlyExpenseTotalLabel}</p>
                    <p className="text-sm text-red-700/80">{monthlyExpenseRatioLabel} del bruto</p>
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                    <p className="text-xs uppercase tracking-wide text-emerald-700">Neto</p>
                    <p className="mt-1 text-2xl font-semibold text-emerald-700">{monthlyExpenseNetLabel}</p>
                    <p className="text-sm text-emerald-700/80">{monthlyExpenseNetRatioLabel} del bruto</p>
                  </div>
                </div>
                <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(220px,320px)_1fr]">
                  <div className="flex items-center justify-center">
                    <div className="relative h-64 w-64">
                      <svg viewBox="0 0 100 100" className="h-full w-full">
                        {monthlyExpenseBreakdown.pieRows.length > 0 ? (
                          monthlyExpenseBreakdown.pieRows.map((row) => (
                            <path
                              key={row.key}
                              d={row.path}
                              fill={row.color}
                              stroke="#ffffff"
                              strokeWidth="1.4"
                            />
                          ))
                        ) : (
                          <circle cx="50" cy="50" r="42" fill="#e5e7eb" />
                        )}
                        <circle cx="50" cy="50" r="22" fill="#ffffff" />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-xs uppercase tracking-wide text-gray-400">Gastos</span>
                        <span className="text-lg font-semibold text-gray-900">{monthlyExpenseTotalLabel}</span>
                        <span className="text-sm text-gray-500">{monthlyExpenseRatioLabel}</span>
                      </div>
                    </div>
                  </div>
                  <div className="grid content-center gap-3 sm:grid-cols-2">
                    {monthlyExpenseBreakdown.rows.map((row) => (
                      <div key={row.key} className="flex items-start gap-3 rounded-lg border border-gray-100 p-3">
                        <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                        <div className="min-w-0">
                          <p className="font-medium text-gray-800">{row.label}</p>
                          <p className="text-sm text-gray-500">{row.amountLabel} | {row.percentLabel} del bruto</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {(monthlyExpenseBreakdown.missingTimeCost > 0 || monthlyExpenseBreakdown.missingFuelCost > 0) && (
                  <p className="mt-3 text-sm text-amber-700">
                    Hay gastos sin calcular por falta de datos:
                    {monthlyExpenseBreakdown.missingTimeCost > 0 ? ` ${monthlyExpenseBreakdown.missingTimeCost} sin tiempo` : ''}
                    {monthlyExpenseBreakdown.missingFuelCost > 0 ? ` ${monthlyExpenseBreakdown.missingFuelCost} sin km` : ''}.
                  </p>
                )}
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Ingresos diarios acumulados</p>
                    <p className="text-xl font-semibold text-gray-900">Progreso del mes: {currentMonthLabel}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {!hasMonthlyPricing && (
                      <span className="text-sm text-amber-600">Configura precios para ver montos</span>
                    )}
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3 w-3 rounded-full bg-sky-600" />
                        Facturacion tuya
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3 w-3 rounded-full bg-orange-500" />
                        Neto
                      </span>
                    </div>
                  </div>
                </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-gray-400">Facturacion tuya</p>
                      <p className="text-3xl font-semibold text-sky-600">{dailyTotalLabel}</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-wide text-gray-400">Neto acumulado</p>
                      <p className="text-3xl font-semibold text-orange-600">{dailyNetLabel}</p>
                    </div>
                  </div>
                <div className="mt-4">
                  <svg viewBox="0 0 720 240" className="h-56 w-full">
                    <defs>
                      <linearGradient id="daily-line" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.05" />
                      </linearGradient>
                    </defs>
                    {dailyRevenueTicks.map((tick, index) => {
                      const y = 20 + (150 * index) / (dailyRevenueTicks.length - 1);
                      return (
                        <g key={tick.value}>
                          <line x1={90} y1={y} x2={700} y2={y} stroke="#e5e7eb" strokeDasharray="4 6" />
                          <text x={78} y={y + 4} fontSize="12" textAnchor="end" fill="#6b7280">
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}
                    <polyline
                      fill="url(#daily-line)"
                      stroke="none"
                      points={[
                        `90,170`,
                        ...dailyRevenueSeries.map((item, index) => {
                          const x = 90 + (610 * (dailyRevenueSeries.length === 1 ? 0.5 : index / (dailyRevenueSeries.length - 1)));
                          const y = 20 + (150 * (1 - item.total / dailyRevenueScaleMax));
                          return `${x},${y}`;
                        }),
                        `700,170`,
                      ].join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={dailyRevenueSeries.map((item, index) => {
                        const x = 90 + (610 * (dailyRevenueSeries.length === 1 ? 0.5 : index / (dailyRevenueSeries.length - 1)));
                        const y = 20 + (150 * (1 - item.total / dailyRevenueScaleMax));
                        return `${x},${y}`;
                      }).join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#f97316"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={dailyRevenueSeries.map((item, index) => {
                        const x = 90 + (610 * (dailyRevenueSeries.length === 1 ? 0.5 : index / (dailyRevenueSeries.length - 1)));
                        const netValue = Math.max(0, item.net);
                        const y = 20 + (150 * (1 - netValue / dailyRevenueScaleMax));
                        return `${x},${y}`;
                      }).join(' ')}
                    />
                    {dailyRevenueSeries.map((item, index) => {
                      const x = 90 + (610 * (dailyRevenueSeries.length === 1 ? 0.5 : index / (dailyRevenueSeries.length - 1)));
                      const y = 20 + (150 * (1 - item.total / dailyRevenueScaleMax));
                      const showLabel = item.day === 1 || item.day % 5 === 0 || index === dailyRevenueSeries.length - 1;
                      return (
                        <g key={item.key}>
                          <circle cx={x} cy={y} r="4.5" fill="#0284c7" />
                          {showLabel && (
                            <text x={x} y="208" textAnchor="middle" fontSize="11" fill="#6b7280">
                              {item.day}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    {dailyRevenueSeries.map((item, index) => {
                      const x = 90 + (610 * (dailyRevenueSeries.length === 1 ? 0.5 : index / (dailyRevenueSeries.length - 1)));
                      const netValue = Math.max(0, item.net);
                      const y = 20 + (150 * (1 - netValue / dailyRevenueScaleMax));
                      return (
                        <circle key={`${item.key}-net`} cx={x} cy={y} r="3.5" fill="#f97316" />
                      );
                    })}
                  </svg>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Costo por cliente por semana</p>
                    <p className="text-xl font-semibold text-gray-900">Ultimas 52 semanas</p>
                    <p className="text-sm text-gray-500">Publicidad asignada a la semana dividida por fletes completados esa semana.</p>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-semibold text-rose-700">{weeklyAdvertisingLatestLabel}</p>
                    <p className="text-sm text-gray-500">{weeklyAdvertisingMeta}</p>
                  </div>
                </div>
                <div className="mt-4">
                  <svg viewBox="0 0 720 240" className="h-56 w-full">
                    {weeklyAdvertisingTicks.map((tick, index) => {
                      const y = 20 + (150 * index) / (weeklyAdvertisingTicks.length - 1);
                      return (
                        <g key={tick.value}>
                          <line x1={90} y1={y} x2={700} y2={y} stroke="#e5e7eb" strokeDasharray="4 6" />
                          <text x={78} y={y + 4} fontSize="12" textAnchor="end" fill="#6b7280">
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}
                    {weeklyAdvertisingSegments.map((segment, segmentIndex) => (
                      <polyline
                        key={`weekly-ad-segment-${segmentIndex}`}
                        fill="none"
                        stroke="#be123c"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={segment.map(({ item, index }) => {
                          const x = 90 + (610 * (weeklyAdvertisingSeries.length === 1 ? 0.5 : index / (weeklyAdvertisingSeries.length - 1)));
                          const y = 20 + (150 * (1 - ((item.value ?? 0) / weeklyAdvertisingScaleMax)));
                          return `${x},${y}`;
                        }).join(' ')}
                      />
                    ))}
                    {weeklyAdvertisingSeries.map((item, index) => {
                      const x = 90 + (610 * (weeklyAdvertisingSeries.length === 1 ? 0.5 : index / (weeklyAdvertisingSeries.length - 1)));
                      const value = item.value ?? 0;
                      const y = 20 + (150 * (1 - value / weeklyAdvertisingScaleMax));
                      const showLabel = index === 0 || index === weeklyAdvertisingSeries.length - 1 || index % 8 === 0;
                      return (
                        <g key={item.key}>
                          {item.value != null ? (
                            <circle cx={x} cy={y} r="4.5" fill="#be123c" />
                          ) : (
                            <circle cx={x} cy={170} r="2.5" fill="#d1d5db" />
                          )}
                          {showLabel && (
                            <text x={x} y="208" textAnchor="middle" fontSize="11" fill="#6b7280">
                              {item.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Ingresos por mes</p>
                    <p className="text-xl font-semibold text-gray-900">Progreso de los ultimos 12 meses</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {!hasMonthlyPricing && (
                      <span className="text-sm text-amber-600">Configura precios para ver montos</span>
                    )}
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3 w-3 rounded-full bg-emerald-600" />
                        Facturacion tuya
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3 w-3 rounded-full bg-orange-500" />
                        Neto
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-3 text-4xl font-semibold text-emerald-600">
                  {yearlyTotalLabel}
                </div>
                <div className="mt-4">
                  <svg viewBox="0 0 600 220" className="h-56 w-full">
                    <defs>
                      <linearGradient id="monthly-line" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.45" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.05" />
                      </linearGradient>
                    </defs>
                    {monthlyRevenueTicks.map((tick, index) => {
                      const y = 20 + (140 * index) / (monthlyRevenueTicks.length - 1);
                      return (
                        <g key={tick.value}>
                          <line x1={90} y1={y} x2={590} y2={y} stroke="#e5e7eb" strokeDasharray="4 6" />
                          <text x={78} y={y + 4} fontSize="12" textAnchor="end" fill="#6b7280">
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}
                    <polyline
                      fill="url(#monthly-line)"
                      stroke="none"
                      points={[
                        `90,160`,
                        ...monthlyRevenueSeries.map((item, index) => {
                          const x = 90 + (500 * (monthlyRevenueSeries.length === 1 ? 0.5 : index / (monthlyRevenueSeries.length - 1)));
                          const y = 20 + (140 * (1 - item.total / monthlyRevenueScaleMax));
                          return `${x},${y}`;
                        }),
                        `590,160`,
                      ].join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#059669"
                      strokeWidth="3"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={monthlyRevenueSeries.map((item, index) => {
                        const x = 90 + (500 * (monthlyRevenueSeries.length === 1 ? 0.5 : index / (monthlyRevenueSeries.length - 1)));
                        const y = 20 + (140 * (1 - item.total / monthlyRevenueScaleMax));
                        return `${x},${y}`;
                      }).join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#f97316"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={monthlyRevenueSeries.map((item, index) => {
                        const x = 90 + (500 * (monthlyRevenueSeries.length === 1 ? 0.5 : index / (monthlyRevenueSeries.length - 1)));
                        const netValue = Math.max(0, item.net);
                        const y = 20 + (140 * (1 - netValue / monthlyRevenueScaleMax));
                        return `${x},${y}`;
                      }).join(' ')}
                    />
                    {monthlyRevenueSeries.map((item, index) => {
                      const x = 90 + (500 * (monthlyRevenueSeries.length === 1 ? 0.5 : index / (monthlyRevenueSeries.length - 1)));
                      const y = 20 + (140 * (1 - item.total / monthlyRevenueScaleMax));
                      return (
                        <g key={item.key}>
                          <circle cx={x} cy={y} r="6" fill="#059669" />
                          <text x={x} y="198" textAnchor="middle" fontSize="12" fill="#6b7280">
                            {item.label}
                          </text>
                        </g>
                      );
                    })}
                    {monthlyRevenueSeries.map((item, index) => {
                      const x = 90 + (500 * (monthlyRevenueSeries.length === 1 ? 0.5 : index / (monthlyRevenueSeries.length - 1)));
                      const netValue = Math.max(0, item.net);
                      const y = 20 + (140 * (1 - netValue / monthlyRevenueScaleMax));
                      return (
                        <circle key={`${item.key}-net`} cx={x} cy={y} r="4" fill="#f97316" />
                      );
                    })}
                  </svg>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Metodos de pago</p>
                    <p className="text-xl font-semibold text-gray-900">Ingresos por efectivo y transferencia</p>
                    <p className="text-sm text-gray-500">Desglose de los ultimos 12 meses segun lo cargado en cada flete.</p>
                  </div>
                  <div className="text-sm text-gray-500">
                    {paymentBreakdownHasData
                      ? `${currentMonthPaymentBreakdown?.count ?? 0} cobros cargados en ${currentMonthLabel}`
                      : 'Sin cobros cargados por metodo'}
                  </div>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-4">
                  <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
                    <p className="text-xs uppercase tracking-wide text-emerald-700">Efectivo</p>
                    <p className="mt-2 text-2xl font-semibold text-emerald-700">{currentMonthCashLabel}</p>
                    <p className="text-sm text-emerald-700/80">{currentMonthLabel}</p>
                  </div>
                  <div className="rounded-2xl border border-sky-100 bg-sky-50 p-4">
                    <p className="text-xs uppercase tracking-wide text-sky-700">Transferencia</p>
                    <p className="mt-2 text-2xl font-semibold text-sky-700">{currentMonthTransferLabel}</p>
                    <p className="text-sm text-sky-700/80">{currentMonthLabel}</p>
                  </div>
                  <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4">
                    <p className="text-xs uppercase tracking-wide text-amber-700">Sin definir</p>
                    <p className="mt-2 text-2xl font-semibold text-amber-700">{currentMonthUnassignedLabel}</p>
                    <p className="text-sm text-amber-700/80">Fletes viejos o sin metodo</p>
                  </div>
                  <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                    <p className="text-xs uppercase tracking-wide text-gray-500">Total cobrado</p>
                    <p className="mt-2 text-2xl font-semibold text-gray-900">{currentMonthCollectedLabel}</p>
                    <p className="text-sm text-gray-500">{currentMonthLabel}</p>
                  </div>
                </div>
                {paymentBreakdownHasData ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-400">
                          <th className="pb-2 pr-4 font-medium">Mes</th>
                          <th className="pb-2 pr-4 font-medium">Efectivo</th>
                          <th className="pb-2 pr-4 font-medium">Transferencia</th>
                          <th className="pb-2 pr-4 font-medium">Sin definir</th>
                          <th className="pb-2 pr-4 font-medium">Total</th>
                          <th className="pb-2 font-medium">Cobros</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyPaymentBreakdown.map((item) => {
                          const total = item.total > 0 ? item.total : 1;
                          const cashWidth = `${(item.cash / total) * 100}%`;
                          const transferWidth = `${(item.transfer / total) * 100}%`;
                          const unassignedWidth = `${(item.unassigned / total) * 100}%`;
                          return (
                            <tr key={item.key} className="border-b border-gray-100 align-top text-gray-700">
                              <td className="py-3 pr-4 font-medium text-gray-900">{item.label}</td>
                              <td className="py-3 pr-4">{currencyFormatter.format(item.cash)}</td>
                              <td className="py-3 pr-4">{currencyFormatter.format(item.transfer)}</td>
                              <td className="py-3 pr-4">{currencyFormatter.format(item.unassigned)}</td>
                              <td className="py-3 pr-4">
                                <p className="font-semibold text-gray-900">{currencyFormatter.format(item.total)}</p>
                                <div className="mt-2 h-2 w-40 overflow-hidden rounded-full bg-gray-100">
                                  <div className="flex h-full w-full">
                                    <div className="bg-emerald-500" style={{ width: cashWidth }} />
                                    <div className="bg-sky-500" style={{ width: transferWidth }} />
                                    <div className="bg-amber-400" style={{ width: unassignedWidth }} />
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 text-gray-500">{item.count}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-gray-500">Cuando cargues el metodo de pago en los fletes completados, aca vas a ver el desglose mensual.</p>
                )}
              </div>

              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm uppercase tracking-wide text-gray-400">Historial</p>
                    <p className="text-xl font-semibold text-gray-900">Fletes realizados</p>
                    <p className="text-sm text-gray-500">Facturacion tuya {currentMonthLabel}: {monthlyGrossLabel}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-500">{completedHistory.length} completados</span>
                    <button
                      type="button"
                      onClick={handleDownloadHistory}
                      className="rounded border border-emerald-200 px-3 py-1.5 text-sm font-semibold text-emerald-700"
                    >
                      Descargar Excel
                    </button>
                  </div>
                </div>
                {completedHistory.length === 0 ? (
                  <p className="mt-3 text-sm text-gray-500">No hay fletes completados aun.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {completedHistory.map((entry) => {
                      const driver = entry.job.driverId ? driversById.get(entry.job.driverId) : null;
                      const vehicle = getJobVehicle(entry.job);
                      const hourlyDistribution = getEntryHourDistribution(entry);
                      const durationLabel = entry.durationMs != null ? formatDurationMs(entry.durationMs) : 'Sin tiempos';
                      const helpersCount = entry.job.helpersCount ?? 0;
                      const billedHours = getEntryBilledHours(entry);
                      const jobHourlyRate = getJobHourlyRateValue(entry.job);
                      const jobValue = getEntryHourlyValue(entry);
                      const helpersValue = helperHourlyRateValue != null && billedHours != null && helpersCount > 0
                        ? billedHours * helperHourlyRateValue * helpersCount
                        : null;
                      const totalValue = jobValue != null || helpersValue != null
                        ? (jobValue ?? 0) + (helpersValue ?? 0)
                        : null;
                      const paymentSummary = getJobCollectedPayment(entry.job);
                      const paymentStatus = getPaymentStatusMeta(paymentSummary);
                      const paymentTotal = paymentSummary.total;
                      const paymentTotalLabel = paymentTotal != null ? currencyFormatter.format(paymentTotal) : null;
                      const paymentMethodLabel = getPaymentMethodLabel(paymentSummary.method);
                      const jobValueLabel = jobValue != null
                        ? currencyFormatter.format(jobValue)
                        : jobHourlyRate == null
                          ? 'Defini precio hora'
                          : 'Sin tiempos';
                      const helpersValueLabel = helpersValue != null
                        ? currencyFormatter.format(helpersValue)
                        : helperHourlyRateValue == null
                          ? 'Defini precio ayudante'
                          : helpersCount > 0
                            ? 'Sin tiempos'
                            : 'Sin ayudantes';
                      const computedTotalLabel = totalValue != null ? currencyFormatter.format(totalValue) : 'N/D';
                      const displayTotalLabel = paymentTotalLabel ?? computedTotalLabel;
                      const driverHourShareLabel = hourlyDistribution != null
                        ? currencyFormatter.format(hourlyDistribution.driverShare)
                        : jobHourlyRate == null
                          ? 'Defini precio hora'
                          : 'Sin base horaria';
                      const ownerHourShareLabel = hourlyDistribution != null
                        ? currencyFormatter.format(hourlyDistribution.ownerShare)
                        : jobHourlyRate == null
                          ? 'Defini precio hora'
                          : 'Sin base horaria';
                      const shareRuleLabel = hourlyDistribution != null
                        ? percentFormatter.format(hourlyDistribution.driverShareRatio)
                        : '--';
                      const endLabel = entry.endMs != null ? new Date(entry.endMs).toLocaleString() : 'Sin datos';
                      const paymentDraft = paymentDrafts[entry.job.id] ?? buildPaymentDraft(entry.job);
                      const isSavingCharge = savingPaymentJobId === entry.job.id;
                      const durationDraft = durationCorrectionDrafts[entry.job.id]
                        ?? (entry.durationMs != null ? String(Number((entry.durationMs / 3600000).toFixed(2))) : '');
                      const isSavingDuration = savingDurationJobId === entry.job.id;
                      return (
                        <div key={entry.job.id} className="rounded border border-gray-100 bg-gray-50 px-3 py-2">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold text-gray-900">{entry.job.clientName}</p>
                              {entry.job.description && (
                                <p className="text-sm text-gray-500">Descripcion: {entry.job.description}</p>
                              )}
                              <p className="text-sm text-gray-500">Conductor: {driver ? driver.name : 'Sin asignar'}</p>
                              <p className="text-sm text-gray-500">
                                Vehiculo: {vehicle
                                  ? `${vehicle.name} (${vehicleOwnershipLabels[vehicle.ownershipType]}${Number.isFinite(vehicle.hourlyRate) ? `, ${currencyFormatter.format(Number(vehicle.hourlyRate))}/h` : ''})`
                                  : 'Sin vehiculo asignado (regla del dueno)'}
                              </p>
                              <p className="text-sm text-gray-500">Ayudantes: {helpersCount}</p>
                              <p className="text-sm text-gray-500">Finalizado: {endLabel}</p>
                            </div>
                            <div className="text-right">
                              <div className="mb-1 flex items-center justify-end gap-2">
                                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${paymentStatus.className}`}>
                                  {paymentStatus.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openJobDetail(entry.job.id)}
                                  className="rounded border px-2 py-1 text-sm font-semibold text-blue-600"
                                >
                                  Detalle
                                </button>
                              </div>
                              <p className="text-base font-semibold text-gray-900">{displayTotalLabel}</p>
                              {paymentTotalLabel && (
                                <p className="text-sm text-emerald-600">{paymentMethodLabel}</p>
                              )}
                              {paymentTotalLabel && totalValue != null && (
                                <p className="text-sm text-gray-500">Estimado: {computedTotalLabel}</p>
                              )}
                              {paymentSummary.cashAmount != null && (
                                <p className="text-sm text-gray-500">Efectivo: {currencyFormatter.format(paymentSummary.cashAmount)}</p>
                              )}
                              {paymentSummary.transferAmount != null && (
                                <p className="text-sm text-gray-500">Transferencia: {currencyFormatter.format(paymentSummary.transferAmount)}</p>
                              )}
                              {paymentSummary.unassignedAmount != null && (
                                <p className="text-sm text-gray-500">Cobro sin metodo: {currencyFormatter.format(paymentSummary.unassignedAmount)}</p>
                              )}
                              <p className="text-sm text-gray-500">Flete: {jobValueLabel}</p>
                              <p className="text-sm text-gray-500">Chofer (hora): {driverHourShareLabel}</p>
                              <p className="text-sm text-gray-500">Empresa (hora): {ownerHourShareLabel}</p>
                              <p className="text-sm text-gray-500">Regla reparto: {shareRuleLabel}</p>
                              <p className="text-sm text-gray-500">Ayudantes: {helpersValueLabel}</p>
                              <p className="text-sm text-gray-500">Duracion: {durationLabel}</p>
                            </div>
                          </div>
                          <div className="mt-3 rounded-xl border border-white bg-white p-3">
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="min-w-[180px] flex-1">
                                <span className="text-xs uppercase tracking-wide text-gray-400">Corregir duracion real (horas)</span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0.01"
                                  step="0.25"
                                  placeholder="2.5"
                                  value={durationDraft}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    setDurationCorrectionDrafts((prev) => ({ ...prev, [entry.job.id]: value }));
                                  }}
                                  className="mt-1 w-full rounded border px-2 py-1 text-sm"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSaveDurationCorrection(entry.job, entry.durationMs)}
                                disabled={isSavingDuration || entry.startMs == null}
                                className="rounded border border-indigo-200 px-3 py-2 text-sm font-semibold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {isSavingDuration ? 'Guardando...' : 'Guardar duracion'}
                              </button>
                            </div>
                          </div>
                          <div className="mt-3 rounded-xl border border-white bg-white p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs uppercase tracking-wide text-gray-400">Estado de cobro</p>
                                <p className="text-sm text-gray-500">{paymentStatus.helperText}</p>
                              </div>
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${paymentStatus.className}`}>
                                {paymentStatus.label}
                              </span>
                            </div>
                            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-[180px_1fr_1fr_auto_auto] sm:items-end">
                            <div>
                              <span className="text-xs uppercase tracking-wide text-gray-400">Metodo de pago</span>
                              <select
                                value={paymentDraft.method}
                                onChange={(event) => {
                                  const nextMethod = event.target.value as JobPaymentMethod;
                                  setPaymentDrafts((prev) => {
                                    const current = prev[entry.job.id] ?? buildPaymentDraft(entry.job);
                                    return {
                                      ...prev,
                                      [entry.job.id]: {
                                        method: nextMethod,
                                        cashAmount: nextMethod === 'transfer' ? '' : current.cashAmount,
                                        transferAmount: nextMethod === 'cash' ? '' : current.transferAmount,
                                      },
                                    };
                                  });
                                }}
                                className="mt-1 w-full rounded border px-2 py-1 text-sm"
                              >
                                <option value="cash">Efectivo</option>
                                <option value="transfer">Transferencia</option>
                                <option value="mixed">Combinado</option>
                              </select>
                            </div>
                            <div>
                              <span className="text-xs uppercase tracking-wide text-gray-400">Efectivo</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                placeholder="Ej: 30000"
                                value={paymentDraft.cashAmount}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setPaymentDrafts((prev) => {
                                    const current = prev[entry.job.id] ?? buildPaymentDraft(entry.job);
                                    return { ...prev, [entry.job.id]: { ...current, cashAmount: value } };
                                  });
                                }}
                                disabled={paymentDraft.method === 'transfer'}
                                className="mt-1 w-full rounded border px-2 py-1 text-sm disabled:cursor-not-allowed disabled:bg-gray-100"
                              />
                            </div>
                            <div>
                              <span className="text-xs uppercase tracking-wide text-gray-400">Transferencia</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                placeholder="Ej: 15000"
                                value={paymentDraft.transferAmount}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setPaymentDrafts((prev) => {
                                    const current = prev[entry.job.id] ?? buildPaymentDraft(entry.job);
                                    return { ...prev, [entry.job.id]: { ...current, transferAmount: value } };
                                  });
                                }}
                                disabled={paymentDraft.method === 'cash'}
                                className="mt-1 w-full rounded border px-2 py-1 text-sm disabled:cursor-not-allowed disabled:bg-gray-100"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSavePayment(entry.job)}
                              disabled={isSavingCharge}
                              className="rounded border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isSavingCharge ? 'Guardando...' : paymentStatus.status === 'paid' ? 'Actualizar cobro' : 'Marcar cobrado'}
                            </button>
                            {paymentTotal != null && (
                              <button
                                type="button"
                                onClick={() => handleClearPayment(entry.job)}
                                disabled={isSavingCharge}
                                className="rounded border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Limpiar
                              </button>
                            )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === 'settings' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-400">Configuracion</p>
                  <h2 className="text-lg font-semibold text-gray-900">Parametros del sistema</h2>
                  <p className="text-xs text-gray-500">Precios, costos y repartos que impactan en analiticas.</p>
                </div>
              </div>
              <AssistantPaySettingsPanel classic />
              <div className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-gray-400">Base operativa</p>
                    <h3 className="text-lg font-semibold text-gray-900">Sede central</h3>
                    <p className="text-xs text-gray-500">
                      Se usa para calcular la lejania y marcar la referencia sin extra.
                    </p>
                  </div>
                  <p className="text-sm text-gray-500">Actual: {operationsBaseLocationLabel}</p>
                </div>
                <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                  <div>
                    <AddressAutocomplete
                      key={operationsBaseLocationKey}
                      label="Ubicacion de la sede"
                      placeholder="Buscar sede central o base operativa"
                      onSelect={setOperationsBaseLocationDraft}
                      selected={operationsBaseLocationDraft}
                    />
                  </div>
                  <div className="rounded-xl border bg-gray-50 p-3 text-sm text-gray-600">
                    <p className="font-semibold text-gray-900">Como se muestra en el alta de fletes</p>
                    <p className="mt-2">
                      Cuando completes origen y destino, el sistema muestra el tiempo estimado desde esta base al punto mas lejano.
                    </p>
                    <p className="mt-2 text-xs text-gray-500">
                      El area verde marca una referencia de 15 min desde la base. El cobro final usa el tiempo estimado al punto mas lejano.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  {operationsBaseLocationDraft && (
                    <button
                      type="button"
                      onClick={() => {
                        setOperationsBaseLocationDraft(null);
                        setOperationsBaseLocationKey((prev) => prev + 1);
                      }}
                      disabled={savingOperationsBaseLocation}
                      className="rounded border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Limpiar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveOperationsBaseLocation}
                    disabled={savingOperationsBaseLocation}
                    className="rounded border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingOperationsBaseLocation ? 'Guardando...' : 'Guardar base operativa'}
                  </button>
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-xs uppercase tracking-wide text-gray-400">Tarifas</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">Precio hora</p>
                      <p className="text-xs text-gray-500">Actual: {hourlyRateLabel}</p>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Ej: 15000"
                        value={hourlyRateInput}
                        onChange={(event) => setHourlyRateInput(event.target.value)}
                        className="mt-2 w-full rounded border px-2 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleSaveHourlyRate}
                        disabled={savingHourlyRate}
                        className="mt-2 w-full rounded border border-blue-200 px-2 py-1 text-xs font-semibold text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingHourlyRate ? 'Guardando...' : 'Guardar precio hora'}
                      </button>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-900">Precio ayudante</p>
                      <p className="text-xs text-gray-500">Actual: {helperHourlyRateLabel}</p>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Ej: 8000"
                        value={helperHourlyRateInput}
                        onChange={(event) => setHelperHourlyRateInput(event.target.value)}
                        className="mt-2 w-full rounded border px-2 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleSaveHelperHourlyRate}
                        disabled={savingHelperHourlyRate}
                        className="mt-2 w-full rounded border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingHelperHourlyRate ? 'Guardando...' : 'Guardar precio ayudante'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-gray-100 pt-4">
                    <p className="text-sm font-semibold text-gray-900">Reparto del valor hora (chofer)</p>
                    <p className="text-xs text-gray-500">
                      Vehiculo del dueno: {ownerVehicleDriverShareLabel} para chofer. El margen de vehiculo del chofer se define en cada vehiculo.
                    </p>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Vehiculo del dueno (%)</p>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max="100"
                          step="0.01"
                          placeholder="Ej: 33.33"
                          value={ownerVehicleDriverShareInput}
                          onChange={(event) => setOwnerVehicleDriverShareInput(event.target.value)}
                          className="mt-2 w-full rounded border px-2 py-1 text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleSaveOwnerVehicleDriverShare}
                          disabled={savingOwnerVehicleDriverShare}
                          className="mt-2 w-full rounded border border-indigo-200 px-2 py-1 text-xs font-semibold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {savingOwnerVehicleDriverShare ? 'Guardando...' : 'Guardar reparto dueno'}
                        </button>
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Vehiculo del chofer</p>
                        <p className="mt-2 rounded border border-cyan-100 bg-cyan-50 px-2 py-1 text-xs text-cyan-800">
                          Cargalo en la tarjeta Vehiculos, campo Margen dueno. Si queda vacio usa {driverOwnedVehicleCompanyMarginLabel}/h.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border bg-white p-4 shadow-sm">
                  <p className="text-xs uppercase tracking-wide text-gray-400">Costos</p>
                  <div className="mt-3 space-y-4">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">Costo fijo mensual</p>
                      <p className="text-xs text-gray-500">Actual: {fixedMonthlyCostLabel}</p>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Ej: 450000"
                        value={fixedMonthlyCostInput}
                        onChange={(event) => setFixedMonthlyCostInput(event.target.value)}
                        className="mt-2 w-full rounded border px-2 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleSaveFixedMonthlyCost}
                        disabled={savingFixedMonthlyCost}
                        className="mt-2 w-full rounded border border-sky-200 px-2 py-1 text-xs font-semibold text-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingFixedMonthlyCost ? 'Guardando...' : 'Guardar costo fijo'}
                      </button>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-900">Costo mensual de publicidad</p>
                      <p className="text-xs text-gray-500">Actual: {advertisingMonthlyCostLabel}</p>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Ej: 300000"
                        value={advertisingMonthlyCostInput}
                        onChange={(event) => setAdvertisingMonthlyCostInput(event.target.value)}
                        className="mt-2 w-full rounded border px-2 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleSaveAdvertisingMonthlyCost}
                        disabled={savingAdvertisingMonthlyCost}
                        className="mt-2 w-full rounded border border-emerald-200 px-2 py-1 text-xs font-semibold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingAdvertisingMonthlyCost ? 'Guardando...' : 'Guardar publicidad'}
                      </button>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">Historial mensual de publicidad</p>
                          <p className="text-xs text-gray-500">Se usa para calcular el costo por cliente semanal del ultimo ano.</p>
                        </div>
                        <button
                          type="button"
                          onClick={handleSaveAdvertisingMonthlyCosts}
                          disabled={savingAdvertisingMonthlyCosts}
                          className="rounded border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {savingAdvertisingMonthlyCosts ? 'Guardando...' : 'Guardar historial'}
                        </button>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {recentAdvertisingMonths.map((month) => (
                          <label key={month.key} className="block">
                            <span className="text-xs text-gray-500">{month.label}</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              placeholder="Sin cargar"
                              value={advertisingMonthlyCostDrafts[month.key] ?? ''}
                              onChange={(event) => {
                                const value = event.target.value;
                                setAdvertisingMonthlyCostDrafts((prev) => ({ ...prev, [month.key]: value }));
                              }}
                              className="mt-1 w-full rounded border bg-white px-2 py-1 text-sm"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Costo por hora</p>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          placeholder="Ej: 9000"
                          value={tripCostPerHourInput}
                          onChange={(event) => setTripCostPerHourInput(event.target.value)}
                          className="mt-2 w-full rounded border px-2 py-1 text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleSaveTripCostPerHour}
                          disabled={savingTripCostPerHour}
                          className="mt-2 w-full rounded border border-violet-200 px-2 py-1 text-xs font-semibold text-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {savingTripCostPerHour ? 'Guardando...' : 'Guardar costo hora'}
                        </button>
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Costo por km</p>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          placeholder="Ej: 120"
                          value={tripCostPerKmInput}
                          onChange={(event) => setTripCostPerKmInput(event.target.value)}
                          className="mt-2 w-full rounded border px-2 py-1 text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleSaveTripCostPerKm}
                          disabled={savingTripCostPerKm}
                          className="mt-2 w-full rounded border border-amber-200 px-2 py-1 text-xs font-semibold text-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {savingTripCostPerKm ? 'Guardando...' : 'Guardar costo km'}
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500">
                      Estos costos se usan para calcular el margen neto por viaje.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
      </section>

      {selectedJobId && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="my-3 w-full max-w-5xl max-h-[calc(100vh-1.5rem)] space-y-4 overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:my-4 sm:max-h-[calc(100vh-2rem)] sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-blue-500">Detalle del flete</p>
                <h2 className="text-lg font-semibold text-gray-900">{selectedJobDetail?.clientName ?? 'Flete'}</h2>
                {selectedJobDetail && (
                  <p className="text-xs text-gray-500">Estado: {selectedJobDetail.status}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedJobId(null)}
                className="rounded border px-3 py-1 text-xs text-gray-600"
              >
                Cerrar
              </button>
            </div>
            {!selectedJobDetail && (
              <p className="text-sm text-gray-500">No se encontro el flete.</p>
            )}
            {selectedJobDetail && (
              <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                <JobRoutePreviewMap job={selectedJobDetail} />
                <div className="space-y-3">
                  <div className="rounded-xl border bg-gray-50 p-3">
                    <p className="text-xs uppercase tracking-wide text-gray-400">Resumen</p>
                    <div className="mt-2 space-y-1 text-sm text-gray-700">
                      <p>
                        <span className="font-medium text-gray-900">Programado:</span>{' '}
                        {selectedJobDetail.scheduledDate || 'Sin fecha'} | {selectedJobDetail.scheduledTime || 'Sin hora'}
                      </p>
                      <p>
                        <span className="font-medium text-gray-900">Conductor:</span>{' '}
                        {selectedJobDriver ? `${selectedJobDriver.name} (${selectedJobDriver.code})` : 'Sin asignar'}
                      </p>
                      <p>
                        <span className="font-medium text-gray-900">Vehiculo:</span>{' '}
                        {selectedJobVehicle
                          ? `${selectedJobVehicle.name}${selectedJobDetail.isLongDistance === true
                            ? selectedJobLongDistancePricePerKm != null && selectedJobLongDistancePricePerKm > 0
                              ? ` (${currencyFormatter.format(selectedJobLongDistancePricePerKm)}/km LD)`
                              : ' (sin precio/km LD)'
                            : Number.isFinite(selectedJobVehicle.hourlyRate)
                              ? ` (${currencyFormatter.format(Number(selectedJobVehicle.hourlyRate))}/h)`
                              : ''}`
                          : 'Sin vehiculo'}
                      </p>
                      {selectedJobDetail.isLongDistance === true && (
                        <>
                          <p>
                            <span className="font-medium text-gray-900">Tipo:</span>{' '}
                            <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                              Larga distancia
                            </span>
                          </p>
                          <p>
                            <span className="font-medium text-gray-900">Distancia del viaje:</span>{' '}
                            {selectedJobLongDistanceDistanceKm != null
                              ? `${decimalFormatter.format(selectedJobLongDistanceDistanceKm)} km`
                              : 'N/D'}
                          </p>
                          <p>
                            <span className="font-medium text-gray-900">Tiempo aprox. por ruta:</span>{' '}
                            {loadingSelectedJobRouteEstimate ? 'Calculando...' : selectedJobLongDistanceDurationLabel ?? 'N/D'}
                          </p>
                          {canSeeMoney && (
                            <>
                              <p>
                                <span className="font-medium text-gray-900">Estimado automatico:</span>{' '}
                                {selectedJobLongDistanceCalculatedTotal != null
                                  ? currencyFormatter.format(selectedJobLongDistanceCalculatedTotal)
                                  : selectedJobLongDistanceMissingPrice
                                    ? 'Falta precio/km larga distancia del vehiculo'
                                    : 'N/D'}
                              </p>
                              {selectedJobLongDistanceDistanceKm != null && selectedJobLongDistancePricePerKm != null && selectedJobLongDistancePricePerKm > 0 && (
                                <p className="text-xs text-gray-500">
                                  {decimalFormatter.format(selectedJobLongDistanceDistanceKm)} km x {currencyFormatter.format(selectedJobLongDistancePricePerKm)}/km
                                </p>
                              )}
                              <p>
                                <span className="font-medium text-gray-900">Precio final al cliente:</span>{' '}
                                {selectedJobDetail.manualPrice != null && Number.isFinite(selectedJobDetail.manualPrice)
                                  ? currencyFormatter.format(Number(selectedJobDetail.manualPrice))
                                  : 'Sin cargar'}
                              </p>
                            </>
                          )}
                          {canSeeMoney && selectedJobDetail.isLongDistance && selectedJobDetail.driverId && !isOwnerAccountDriver(driversById.get(selectedJobDetail.driverId) ?? null) && getJobEstimatedTotal(selectedJobDetail) != null && (
                            <p>
                              <span className="font-medium text-gray-900">Parte del dueño:</span>{' '}
                              {currencyFormatter.format(roundMoney((getJobEstimatedTotal(selectedJobDetail) as number) * 0.3))}
                            </p>
                          )}
                        </>
                      )}
                      <p>
                        <span className="font-medium text-gray-900">Ayudantes:</span> {selectedJobDetail.helpersCount ?? 0}
                      </p>
                      {selectedJobDetail.isLongDistance !== true && (
                        <p>
                          <span className="font-medium text-gray-900">Duracion estimada:</span> {selectedJobEstimateLabel}
                        </p>
                      )}
                      {canSeeMoney && (
                        <>
                          <p>
                            <span className="font-medium text-gray-900">Estado de cobro:</span>{' '}
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${selectedJobPaymentStatus.className}`}>
                              {selectedJobPaymentStatus.label}
                            </span>
                          </p>
                          <p>
                            <span className="font-medium text-gray-900">Cobrado:</span> {selectedJobChargedLabel}
                          </p>
                          <p>
                            <span className="font-medium text-gray-900">Metodo de pago:</span> {selectedJobPaymentMethodLabel}
                          </p>
                          {selectedJobPayment?.cashAmount != null && (
                            <p>
                              <span className="font-medium text-gray-900">Efectivo:</span> {currencyFormatter.format(selectedJobPayment.cashAmount)}
                            </p>
                          )}
                          {selectedJobPayment?.transferAmount != null && (
                            <p>
                              <span className="font-medium text-gray-900">Transferencia:</span> {currencyFormatter.format(selectedJobPayment.transferAmount)}
                            </p>
                          )}
                        </>
                      )}
                      {selectedJobDetail.clientPhone && (
                        <p>
                          <span className="font-medium text-gray-900">Contacto:</span> {selectedJobDetail.clientPhone}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border bg-white p-3">
                    <p className="text-xs uppercase tracking-wide text-gray-400">Direcciones</p>
                    <div className="mt-2 space-y-2 text-sm text-gray-700">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-gray-400">Origen</p>
                        <p>{selectedJobDetail.pickup.address}</p>
                        <p className="text-xs font-medium text-blue-700">{formatLocationAccess(selectedJobDetail.pickup)}</p>
                      </div>
                      {selectedJobDetail.extraStops && selectedJobDetail.extraStops.length > 0 && (
                        <div>
                          <p className="text-xs uppercase tracking-wide text-gray-400">Paradas extra</p>
                          <ul className="mt-1 space-y-1">
                            {selectedJobDetail.extraStops.map((stop, index) => (
                              <li key={`${stop.lat}-${stop.lng}-${index}`} className="text-sm text-gray-700">
                                {stop.address}
                                <span className="ml-2 text-xs font-medium text-blue-700">{formatLocationAccess(stop)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div>
                        <p className="text-xs uppercase tracking-wide text-gray-400">Destino</p>
                        <p>{selectedJobDetail.dropoff.address}</p>
                        <p className="text-xs font-medium text-blue-700">{formatLocationAccess(selectedJobDetail.dropoff)}</p>
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border bg-white p-3">
                    <p className="text-xs uppercase tracking-wide text-gray-400">
                      {selectedJobDetail.isLongDistance === true ? 'Tiempos y distancia' : 'Tiempos'}
                    </p>
                    <div className="mt-2 space-y-1 text-sm text-gray-700">
                      {selectedJobDetail.isLongDistance === true ? (
                        <>
                          <p>Distancia: {selectedJobLongDistanceDistanceKm != null ? `${decimalFormatter.format(selectedJobLongDistanceDistanceKm)} km` : 'N/D'}</p>
                          <p>Viaje aprox.: {loadingSelectedJobRouteEstimate ? 'Calculando...' : selectedJobLongDistanceDurationLabel ?? 'N/D'}</p>
                          <p>Duracion cargada: {selectedJobEstimateLabel}</p>
                        </>
                      ) : (
                        <>
                          <p>Carga: {selectedJobDurations?.loading ?? 'N/A'}</p>
                          <p>Viaje: {selectedJobDurations?.trip ?? 'N/A'}</p>
                          <p>Descarga: {selectedJobDurations?.unloading ?? 'N/A'}</p>
                          <p>Total: {selectedJobDurations?.total ?? 'N/A'}</p>
                        </>
                      )}
                    </div>
                  </div>
                  {(selectedJobDetail.description || selectedJobDetail.notes) && (
                    <div className="rounded-xl border bg-white p-3">
                      <p className="text-xs uppercase tracking-wide text-gray-400">Detalles</p>
                      {selectedJobDetail.description && (
                        <p className="mt-2 text-sm text-gray-700">Descripcion: {selectedJobDetail.description}</p>
                      )}
                      {selectedJobDetail.notes && (
                        <p className="mt-2 text-sm text-gray-700">Notas: {selectedJobDetail.notes}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedDriverId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-4xl space-y-3 rounded-2xl bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-blue-500">Mapa del conductor</p>
                <h2 className="text-lg font-semibold text-gray-900">{selectedDriver?.name ?? 'Conductor'}</h2>
                {selectedLocation && (
                  <p className="text-xs text-gray-500">Actualizado: {new Date(selectedLocation.updatedAt).toLocaleString()}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedDriverId(null)}
                className="rounded border px-3 py-1 text-xs text-gray-600"
              >
                Cerrar
              </button>
            </div>
            {!selectedLocation && (
              <p className="text-sm text-gray-500">No hay ubicacion reportada por este conductor.</p>
            )}
            {selectedLocation && (
              <DriverRouteMap location={selectedLocation} job={selectedDriverJob} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
