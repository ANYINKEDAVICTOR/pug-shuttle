import { APP_CONFIG } from './config';

export function parseClockMinutes(clock: string): number {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

export function getGhanaClockMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_CONFIG.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

export function isWithinServiceHours(date = new Date()): boolean {
  const now = getGhanaClockMinutes(date);
  return now >= parseClockMinutes(APP_CONFIG.serviceHours.start)
    && now < parseClockMinutes(APP_CONFIG.serviceHours.end);
}

export function formatAccraTime(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat('en-GH', {
    timeZone: APP_CONFIG.timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '12';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  const period = parts.find((part) => part.type === 'dayPeriod')?.value.toUpperCase() ?? 'AM';
  return `${hour}:${minute} ${period}`;
}

export function formatAccraDateTime(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const dateLabel = new Intl.DateTimeFormat('en-GH', {
    timeZone: APP_CONFIG.timezone,
    dateStyle: 'medium',
  }).format(date);
  return `${dateLabel} · ${formatAccraTime(date)}`;
}

export function formatAccraDate(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-GH', {
    timeZone: APP_CONFIG.timezone,
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatServiceClock(clock: string): string {
  const minutes = parseClockMinutes(clock);
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

export function getNextShuttleCountdown(date = new Date()): { minutesUntil: number; timeLabel: string } {
  const now = getGhanaClockMinutes(date);
  const start = parseClockMinutes(APP_CONFIG.serviceHours.start);
  return {
    minutesUntil: now < start ? start - now : 24 * 60 - now + start,
    timeLabel: formatServiceClock(APP_CONFIG.serviceHours.start),
  };
}

export function formatCountdown(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return hours > 0 ? `${hours}h ${remainingMinutes}m` : `${remainingMinutes}m`;
}

export function getLastShuttleState(date = new Date()): { minutesRemaining: number | null; ended: boolean; label: string } {
  const now = getGhanaClockMinutes(date);
  const start = parseClockMinutes(APP_CONFIG.serviceHours.start);
  const end = parseClockMinutes(APP_CONFIG.serviceHours.end);
  if (now < start) return { minutesRemaining: null, ended: false, label: `Service starts at ${APP_CONFIG.serviceHours.start}` };
  if (now >= end) return { minutesRemaining: null, ended: true, label: `Service ended - next shuttle ${APP_CONFIG.serviceHours.start}` };
  const remaining = end - now;
  return { minutesRemaining: remaining, ended: false, label: remaining <= 45 ? `Last shuttle in ${remaining} min` : '' };
}
