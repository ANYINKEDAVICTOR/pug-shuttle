import type { Trip } from './types';
import { tripsToCsv } from './csv';

export { tripsToCsv } from './csv';

export async function shareTripsCsv(trips: Trip[], routeNames: Record<string, string>): Promise<void> {
  if (trips.length === 0) throw new Error('There are no trips in this range to export.');
  const blob = new Blob([tripsToCsv(trips, routeNames)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `pug-shuttle-trips-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
