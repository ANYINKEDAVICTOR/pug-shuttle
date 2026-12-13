import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Trip } from './types';
import { tripsToCsv } from './csv';

export { tripsToCsv } from './csv';

export async function shareTripsCsv(trips: Trip[], routeNames: Record<string, string>): Promise<void> {
  if (trips.length === 0) throw new Error('There are no trips in this range to export.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  const file = new File(Paths.cache, `pug-shuttle-trips-${new Date().toISOString().slice(0, 10)}.csv`);
  await file.write(tripsToCsv(trips, routeNames));
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    UTI: 'public.comma-separated-values-text',
    dialogTitle: 'Share shuttle trip history',
  });
}
