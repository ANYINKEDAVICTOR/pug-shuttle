import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import type { DriverLocationInput } from './types';
import {
  ACTIVE_DRIVER_SHIFT_KEY,
  API_BASE_URL_KEY,
  DRIVER_GPS_BUFFER_KEY,
  SESSION_KEY,
} from './storageKeys';

export const DRIVER_BACKGROUND_LOCATION_TASK = 'PUG_DRIVER_BG_GPS';

type StoredSession = { token?: unknown };
type SendResult = 'sent' | 'retry' | 'unauthorized' | 'discard';

function isFix(value: unknown): value is DriverLocationInput {
  if (typeof value !== 'object' || value === null) return false;
  const fix = value as Record<string, unknown>;
  return typeof fix.latitude === 'number' && typeof fix.longitude === 'number'
    && typeof fix.speedKph === 'number' && typeof fix.timestamp === 'string';
}

function isLocation(value: unknown): value is Location.LocationObject {
  if (typeof value !== 'object' || value === null) return false;
  const location = value as Record<string, unknown>;
  const coords = location.coords;
  return typeof location.timestamp === 'number'
    && typeof coords === 'object' && coords !== null
    && typeof (coords as Record<string, unknown>).latitude === 'number'
    && typeof (coords as Record<string, unknown>).longitude === 'number';
}

function sortFixes(fixes: DriverLocationInput[]): DriverLocationInput[] {
  return [...fixes].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}

async function loadBufferedFixes(): Promise<DriverLocationInput[]> {
  const value = await AsyncStorage.getItem(DRIVER_GPS_BUFFER_KEY);
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) throw new Error('Stored GPS buffer is not an array.');
    return sortFixes(parsed.filter(isFix).slice(-20));
  } catch (error) {
    console.error('Unable to read buffered driver GPS fixes:', error);
    return [];
  }
}

async function storeBufferedFixes(fixes: DriverLocationInput[]): Promise<void> {
  const buffer = sortFixes(fixes).slice(-20);
  if (buffer.length === 0) {
    await AsyncStorage.removeItem(DRIVER_GPS_BUFFER_KEY);
    return;
  }
  await AsyncStorage.setItem(DRIVER_GPS_BUFFER_KEY, JSON.stringify(buffer));
}

async function postFix(baseUrl: string, token: string, fix: DriverLocationInput): Promise<SendResult> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/driver/location`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(fix),
    });
    if (response.ok) return 'sent';
    if (response.status === 401 || response.status === 403) {
      console.error(`Background driver GPS was rejected with HTTP ${response.status}.`);
      return 'unauthorized';
    }
    if (response.status >= 500 || response.status === 429) return 'retry';
    console.error(`Background driver GPS was rejected with HTTP ${response.status}.`);
    return 'discard';
  } catch (error) {
    console.warn('Background driver GPS is temporarily offline:', error);
    return 'retry';
  }
}

async function transmitWithBuffer(baseUrl: string, token: string, fix: DriverLocationInput): Promise<void> {
  const queued = sortFixes([...(await loadBufferedFixes()), fix]);
  for (let index = 0; index < queued.length; index += 1) {
    const result = await postFix(baseUrl, token, queued[index]!);
    if (result === 'retry') {
      await storeBufferedFixes(queued.slice(index));
      return;
    }
    if (result === 'unauthorized') {
      await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'false');
      await storeBufferedFixes([]);
      return;
    }
  }
  await storeBufferedFixes([]);
}

TaskManager.defineTask(DRIVER_BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error('Background driver location task failed:', error);
    return;
  }
  if (await AsyncStorage.getItem(ACTIVE_DRIVER_SHIFT_KEY) !== 'true') return;
  const [baseUrl, sessionValue] = await Promise.all([
    AsyncStorage.getItem(API_BASE_URL_KEY),
    AsyncStorage.getItem(SESSION_KEY),
  ]);
  if (!baseUrl || !sessionValue) return;
  let session: StoredSession;
  try {
    session = JSON.parse(sessionValue) as StoredSession;
  } catch (parseError) {
    console.error('Unable to read the persisted driver session:', parseError);
    return;
  }
  if (typeof session.token !== 'string' || !session.token) return;
  if (typeof data !== 'object' || data === null || !('locations' in data)
    || !Array.isArray(data.locations) || data.locations.length === 0) return;
  const locations = sortLocations(data.locations.filter(isLocation));
  if (locations.length === 0) return;
  const battery = await Battery.getBatteryLevelAsync().catch((batteryError: unknown) => {
    console.warn('Background battery level is unavailable:', batteryError);
    return -1;
  });
  for (const location of locations) {
    const fix: DriverLocationInput = {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      speedKph: Math.max(0, (location.coords.speed ?? 0) * 3.6),
      heading: location.coords.heading,
      accuracyMeters: location.coords.accuracy,
      batteryLevel: battery >= 0 ? battery * 100 : null,
      timestamp: new Date(location.timestamp).toISOString(),
    };
    await transmitWithBuffer(baseUrl, session.token, fix);
  }
});

function sortLocations(locations: Location.LocationObject[]): Location.LocationObject[] {
  return [...locations].sort((left, right) => left.timestamp - right.timestamp);
}
