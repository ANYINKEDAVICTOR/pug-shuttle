import * as Location from 'expo-location';
import * as Battery from 'expo-battery';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import {
  DRIVER_BACKGROUND_LOCATION_TASK,
} from './backgroundLocationTask';
import {
  ACTIVE_DRIVER_SHIFT_KEY,
  DRIVER_GPS_BUFFER_KEY,
  DRIVER_GPS_STATUS_KEY,
} from './storageKeys';
import type { Coordinate, DriverLocationInput } from './types';

export type DriverTrackingMode = 'background' | 'foreground';
export interface DriverTrackingHandle {
  mode: DriverTrackingMode;
  remove: () => Promise<void>;
}

export async function requestLocationPermission(): Promise<boolean> {
  const permission = await Location.requestForegroundPermissionsAsync();
  return permission.granted;
}

export async function getCurrentLocation(): Promise<Coordinate & { accuracyMeters: number | null }> {
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: position.coords.accuracy,
  };
}

export async function watchLocation(
  onLocation: (fix: DriverLocationInput) => void,
): Promise<{ remove: () => void }> {
  return Location.watchPositionAsync(
    { accuracy: Location.Accuracy.Highest, distanceInterval: 0, timeInterval: 2500 },
    (position) => {
      void Battery.getBatteryLevelAsync().then((level) => onLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        speedKph: Math.max(0, (position.coords.speed ?? 0) * 3.6),
        heading: position.coords.heading,
        accuracyMeters: position.coords.accuracy,
        batteryLevel: level >= 0 ? level * 100 : null,
        timestamp: new Date(position.timestamp).toISOString(),
      })).catch((error: unknown) => {
        console.warn('Battery level unavailable while sending GPS:', error);
        onLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          speedKph: Math.max(0, (position.coords.speed ?? 0) * 3.6),
          heading: position.coords.heading,
          accuracyMeters: position.coords.accuracy,
          batteryLevel: null,
          timestamp: new Date(position.timestamp).toISOString(),
        });
      });
    },
  );
}

export async function startDriverLocationTracking(
  onLocation: (fix: DriverLocationInput) => void,
): Promise<DriverTrackingHandle> {
  if (!(await requestLocationPermission())) {
    throw new Error('Foreground location permission is required to start a driver shift.');
  }
  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  let backgroundGranted = false;
  if (!isExpoGo) {
    try {
      backgroundGranted = (await Location.requestBackgroundPermissionsAsync()).granted;
    } catch (error) {
      console.warn('Background location permission is unavailable; using foreground GPS:', error);
    }
  }
  if (backgroundGranted) {
    try {
      const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(DRIVER_BACKGROUND_LOCATION_TASK);
      if (!alreadyStarted) {
        await Location.startLocationUpdatesAsync(DRIVER_BACKGROUND_LOCATION_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 3000,
          distanceInterval: 5,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'PUG SHUTTLE Driver Shift Active',
            notificationBody: 'PUG SHUTTLE is sharing live campus location',
            notificationColor: '#116B43',
          },
        });
      }
      await AsyncStorage.setItem(DRIVER_GPS_STATUS_KEY, 'background');
      return {
        mode: 'background',
        remove: () => stopDriverLocationTracking(false),
      };
    } catch (error) {
      console.warn('Background GPS is unavailable; using foreground GPS:', error);
    }
  }
  const watcher = await watchLocation(onLocation);
  await AsyncStorage.setItem(DRIVER_GPS_STATUS_KEY, 'foreground');
  return {
    mode: 'foreground',
    remove: async () => {
      watcher.remove();
      await stopDriverLocationTracking(false);
    },
  };
}

export async function stopDriverLocationTracking(clearBufferedFixes = true): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'false');
  if (await Location.hasStartedLocationUpdatesAsync(DRIVER_BACKGROUND_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(DRIVER_BACKGROUND_LOCATION_TASK);
  }
  if (clearBufferedFixes) await AsyncStorage.removeItem(DRIVER_GPS_BUFFER_KEY);
  await AsyncStorage.setItem(DRIVER_GPS_STATUS_KEY, 'idle');
}
