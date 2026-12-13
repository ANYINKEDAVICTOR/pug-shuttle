export const SESSION_KEY = 'pug-shuttle.session.v1';
export const API_BASE_URL_KEY = 'pug-shuttle.api-base-url.v1';
export const ACTIVE_DRIVER_SHIFT_KEY = 'pug-shuttle.driver-shift-active.v1';
export const DRIVER_GPS_BUFFER_KEY = 'pug-shuttle.driver-gps-buffer.v1';
export const DRIVER_GPS_STATUS_KEY = 'pug-shuttle.driver-gps-status.v1';
export const EXPO_PUSH_TOKEN_KEY = 'pug-shuttle.expo-push-token.v1';
export const PUSH_REGISTRATION_STATUS_KEY = 'pug-shuttle.push-registration-status.v1';
export const selectedBoardingStopKey = (userId: string) => `pug-shuttle.boarding-stop.v1.${userId}`;
