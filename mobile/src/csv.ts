import type { Trip } from './types';

function escapeCsv(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function tripsToCsv(trips: Trip[], routeNames: Record<string, string>): string {
  const rows = [
    ['Trip ID', 'Date', 'Route', 'Shuttle', 'Departure', 'Arrival', 'Duration (min)', 'Status'],
    ...trips.map((trip) => [
      trip.id,
      trip.date,
      routeNames[trip.routeId] ?? trip.label,
      trip.shuttleId,
      trip.departureTime,
      trip.arrivalTime,
      String(trip.durationMinutes),
      trip.status.replace('_', ' '),
    ]),
  ];
  return rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
}
