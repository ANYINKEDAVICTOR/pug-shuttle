declare const __DEV__: boolean;
const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : false;

export const FEATURES = {
  DEMO_MODE: process.env.EXPO_PUBLIC_DEMO_MODE
    ? process.env.EXPO_PUBLIC_DEMO_MODE === 'true'
    : isDev,
  ALERTS_MOCK: process.env.EXPO_PUBLIC_ALERTS_MOCK !== 'false',
  PAYMENTS: process.env.EXPO_PUBLIC_PAYMENTS === 'true',
  SMS_FALLBACK: process.env.EXPO_PUBLIC_SMS_FALLBACK !== 'false',
  DATA_SAVER: process.env.EXPO_PUBLIC_DATA_SAVER !== 'false',
  DRIVER_CHECKIN: process.env.EXPO_PUBLIC_DRIVER_CHECKIN !== 'false',
  ADMIN_ANALYTICS: process.env.EXPO_PUBLIC_ADMIN_ANALYTICS !== 'false',
  ADMIN_ANALYTICS_MOCK: process.env.EXPO_PUBLIC_ADMIN_ANALYTICS_MOCK === 'true',
};

export const APP_CONFIG = {
  timezone: 'Africa/Accra',
  serviceHours: { start: '07:00', end: '20:00' },
  transportOfficePhone: process.env.EXPO_PUBLIC_TRANSPORT_OFFICE_PHONE?.trim() || '',
  stalePositionSeconds: 60,
  maxTrailPositions: 30,
};

export function isSignalStale(updatedAt: string, now = Date.now()): boolean {
  const timestamp = Date.parse(updatedAt);
  return !Number.isFinite(timestamp) || now - timestamp > APP_CONFIG.stalePositionSeconds * 1000;
}
