import type { BusTelemetry } from './types';

export interface StopEtaResult {
  stopId: string;
  etaMinutes: number | null;
  source: 'live' | 'scheduled';
  busId: string;
}

export function selectNextBus(buses: BusTelemetry[], preferredBusId?: string): BusTelemetry | null {
  const preferred = preferredBusId ? buses.find((bus) => bus.busId === preferredBusId) : undefined;
  const candidates = preferred ? [preferred, ...buses.filter((bus) => bus.busId !== preferred.busId)] : buses;
  return [...candidates]
    .sort((a, b) => (a.etaMinutes ?? Number.MAX_SAFE_INTEGER) - (b.etaMinutes ?? Number.MAX_SAFE_INTEGER))[0] ?? null;
}

export function selectStopEta(stopId: string, buses: BusTelemetry[]): StopEtaResult[] {
  return buses
    .map((bus) => {
      const stop = bus.stops.find((item) => item.stopId === stopId);
      const eta = stop?.etaMinutes ?? (bus.nextStopId === stopId ? bus.etaMinutes : null);
      return {
        stopId,
        etaMinutes: eta,
        source: bus.telemetryMode === 'LIVE_DRIVER_GPS' || bus.telemetryMode === 'HARDWARE_TRACKER' ? 'live' as const : 'scheduled' as const,
        busId: bus.busId,
      };
    })
    .filter((item) => item.etaMinutes !== null)
    .sort((a, b) => (a.etaMinutes ?? 0) - (b.etaMinutes ?? 0));
}

export function formatNameTitleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word ? `${word.charAt(0).toUpperCase()}${word.slice(1).toLocaleLowerCase()}` : word)
    .join(' ');
}
