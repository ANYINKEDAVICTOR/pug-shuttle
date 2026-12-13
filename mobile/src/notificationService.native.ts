import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { AndroidImportance } from 'expo-notifications';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';
import { EXPO_PUSH_TOKEN_KEY, PUSH_REGISTRATION_STATUS_KEY } from './storageKeys';

export type RemotePushStatus =
  | 'registered'
  | 'expo-go-local-only'
  | 'simulator'
  | 'denied'
  | 'requires-dev-build'
  | 'web'
  | 'error'
  | 'unregistered';

export interface LocalNotification {
  title: string;
  body: string;
  data?: Record<string, string>;
  delaySeconds?: number;
}

export async function getNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

export async function requestNotificationPermission(): Promise<boolean> {
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function registerRemotePushNotifications(enabled = true): Promise<RemotePushStatus> {
  if (!enabled) {
    await unregisterRemotePushNotifications();
    return 'unregistered';
  }
  if (!Device.isDevice) {
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'simulator');
    return 'simulator';
  }
  const permissions = await Notifications.getPermissionsAsync();
  const granted = permissions.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) {
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'denied');
    return 'denied';
  }
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'expo-go-local-only');
    return 'expo-go-local-only';
  }
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) {
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'requires-dev-build');
    return 'requires-dev-build';
  }
  try {
    await Notifications.setNotificationChannelAsync('shuttle-alerts', {
      name: 'Shuttle alerts',
      importance: AndroidImportance.HIGH,
      lightColor: '#116B43',
      sound: 'default',
    });
    const result = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.registerPushToken({
      expoPushToken: result.data,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      deviceName: Device.deviceName ?? 'Unknown device',
    });
    await AsyncStorage.setItem(EXPO_PUSH_TOKEN_KEY, result.data);
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'registered');
    return 'registered';
  } catch (error) {
    console.error('Remote push registration failed:', error);
    await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'error');
    return 'error';
  }
}

export async function unregisterRemotePushNotifications(): Promise<void> {
  const token = await AsyncStorage.getItem(EXPO_PUSH_TOKEN_KEY);
  if (token) await api.unregisterPushToken(token);
  await AsyncStorage.multiRemove([EXPO_PUSH_TOKEN_KEY]);
  await AsyncStorage.setItem(PUSH_REGISTRATION_STATUS_KEY, 'unregistered');
}

export async function getRemotePushStatus(): Promise<RemotePushStatus> {
  return (await AsyncStorage.getItem(PUSH_REGISTRATION_STATUS_KEY) as RemotePushStatus | null) ?? 'unregistered';
}

export function scheduleLocalNotification(notification: LocalNotification): Promise<string> {
  return Notifications.scheduleNotificationAsync({
    content: {
      title: notification.title,
      body: notification.body,
      ...(notification.data ? { data: notification.data } : {}),
    },
    trigger: notification.delaySeconds
      ? {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: notification.delaySeconds,
        }
      : null,
  });
}

export function cancelLocalNotification(identifier: string): Promise<void> {
  return Notifications.cancelScheduledNotificationAsync(identifier);
}

export function setNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export function addNotificationResponseListener(
  onResponse: (data: Record<string, unknown>) => void,
): { remove: () => void } {
  const listener = Notifications.addNotificationResponseReceivedListener((response) => {
    onResponse(response.notification.request.content.data ?? {});
  });
  return { remove: () => listener.remove() };
}
