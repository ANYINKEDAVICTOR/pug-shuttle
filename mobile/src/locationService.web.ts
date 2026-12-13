import type { Coordinate, DriverLocationInput } from './types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DRIVER_GPS_BUFFER_KEY, DRIVER_GPS_STATUS_KEY, ACTIVE_DRIVER_SHIFT_KEY } from './storageKeys';

export type DriverTrackingMode = 'background' | 'foreground';
export interface DriverTrackingHandle {
  mode: DriverTrackingMode;
  remove: () => Promise<void>;
}

function geolocation(): Geolocation {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Location is not available in this browser.');
  }
  return navigator.geolocation;
}

function readPosition(): Promise<Coordinate & { accuracyMeters: number | null }> {
  return new Promise((resolve, reject) => {
    geolocation().getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
      }),
      (error) => reject(new Error(error.message || 'The browser could not read your location.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export async function requestLocationPermission(): Promise<boolean> {
  await readPosition();
  return true;
}

export async function getCurrentLocation(): Promise<Coordinate & { accuracyMeters: number | null }> {
  return readPosition();
}

export async function watchLocation(
  onLocation: (fix: DriverLocationInput) => void,
): Promise<{ remove: () => void }> {
  const browser = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number }>;
  };
  const id = geolocation().watchPosition(
    (position) => {
      void browser.getBattery?.().then((battery) => battery.level * 100).catch(() => null).then((batteryLevel) => {
        onLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          speedKph: Math.max(0, (position.coords.speed ?? 0) * 3.6),
          heading: position.coords.heading,
          accuracyMeters: position.coords.accuracy,
          batteryLevel: batteryLevel ?? null,
          timestamp: new Date(position.timestamp).toISOString(),
        });
      });
    },
    (error) => console.warn('Browser location watch failed:', error.message),
    { enableHighAccuracy: false, maximumAge: 30000 },
  );
  return { remove: () => geolocation().clearWatch(id) };
}

export async function startDriverLocationTracking(
  onLocation: (fix: DriverLocationInput) => void,
): Promise<DriverTrackingHandle> {
  if (!(await requestLocationPermission())) {
    throw new Error('Browser location permission is required to start a driver shift.');
  }
  const watcher = await watchLocation(onLocation);
  await AsyncStorage.setItem(DRIVER_GPS_STATUS_KEY, 'foreground');
  return {
    mode: 'foreground',
    remove: async () => watcher.remove(),
  };
}

export async function stopDriverLocationTracking(): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'false');
  await AsyncStorage.multiRemove([DRIVER_GPS_BUFFER_KEY]);
  await AsyncStorage.setItem(DRIVER_GPS_STATUS_KEY, 'idle');
}
