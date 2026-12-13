import { Platform } from 'react-native';
import type {
  BusTelemetry,
  DemoSession,
  AdminAccount,
  AdminSupportTicket,
  AdminAnalytics,
  DriverShift,
  DriverLocationInput,
  DriverShiftResponse,
  DriverShiftUpdate,
  LoginCredentials,
  Institution,
  NotificationItem,
  PickupRequest,
  PublicRideShare,
  Profile,
  ProfilePreferences,
  RatingResponse,
  RideShareLink,
  LoadStatus,
  RoadGraph,
  RouteOptimization,
  ShuttleUpdate,
  ShuttleUpdateResponse,
  Stop,
  StopArrivalsResponse,
  SupportTicket,
  ShuttleRating,
  TelemetryMessage,
  TransitRoute,
  TripHistoryResponse,
  TripRange,
  UserRole,
} from './types';
import { retryDelayMs } from './network';

const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const configuredWebSocketUrl = process.env.EXPO_PUBLIC_WS_URL?.trim();
const hasBrowserWindow = Platform.OS === 'web' && typeof window !== 'undefined';
const browserHostname = hasBrowserWindow
  ? window.location.hostname
  : '';
const isLocalBrowser = Platform.OS === 'web'
  && ['localhost', '127.0.0.1', '::1'].includes(browserHostname);
const localBrowserApiUrl = isLocalBrowser ? 'http://127.0.0.1:4000' : undefined;
const localBrowserWebSocketUrl = isLocalBrowser ? 'ws://127.0.0.1:4000/ws' : undefined;
const browserApiUrl = hasBrowserWindow
  ? `http://${browserHostname}:4000`
  : undefined;
let sessionToken: string | null = null;
let sessionRole: UserRole | null = null;
let sessionName = '';
let visitorRenewal: Promise<DemoSession> | null = null;
let expiryHandling: Promise<void> | null = null;
type AuthHandlers = {
  onSessionUpdated: (session: DemoSession) => Promise<void>;
  onSessionExpired: () => Promise<void>;
};
let authHandlers: AuthHandlers | null = null;

export const apiBaseUrl = (
  localBrowserApiUrl
  || configuredUrl
  || browserApiUrl
  || 'http://localhost:4000'
).replace(/\/+$/, '');
export const webSocketUrl = (localBrowserWebSocketUrl
  || configuredWebSocketUrl
  || `${apiBaseUrl.replace(/^http/i, 'ws')}/ws`).replace(/\/+$/, '');
export const apiConfigured = Boolean(configuredUrl || browserApiUrl);

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export function isAuthRequiredError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'AUTH_REQUIRED';
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof NetworkError
    || error instanceof TypeError
    || (error instanceof Error && error.name === 'AbortError');
}

async function renewVisitorSession(): Promise<DemoSession> {
  if (!visitorRenewal) {
    visitorRenewal = request<DemoSession>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ name: sessionName || undefined }),
    }, false).then(async (session) => {
      sessionToken = session.token;
      sessionRole = session.user.role;
      sessionName = session.user.name;
      expiryHandling = null;
      await authHandlers?.onSessionUpdated(session);
      return session;
    }).finally(() => {
      visitorRenewal = null;
    });
  }
  return visitorRenewal;
}

async function expireSession(): Promise<void> {
  if (!expiryHandling) {
    sessionToken = null;
    sessionRole = null;
    sessionName = '';
    expiryHandling = authHandlers?.onSessionExpired() ?? Promise.resolve();
  }
  await expiryHandling;
}

async function request<T>(path: string, init?: RequestInit, handleAuth = true): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    const detail = error instanceof Error && error.message !== 'Failed to fetch'
      ? ` (${error.message})`
      : '';
    throw new NetworkError(
      `Unable to reach PUG Shuttle server at ${apiBaseUrl}. Ensure the backend on port 4000 is running.${detail}`,
    );
  }
  const payload: unknown = await response.json();
  if (!response.ok) {
    const errorPayload = payload as ApiErrorBody;
    const apiError = new ApiError(
      errorPayload.error?.message ?? `Request failed (${response.status})`,
      errorPayload.error?.code,
    );
    if (handleAuth && response.status === 401 && isAuthRequiredError(apiError)) {
      if (sessionToken && sessionRole === 'visitor') {
        await renewVisitorSession();
        return request<T>(path, init, false);
      }
      if (sessionToken && sessionRole && sessionRole !== 'visitor') await expireSession();
    }
    throw apiError;
  }
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

export const api = {
  setSessionToken: (token: string | null, role: UserRole | null = null, name = '') => {
    sessionToken = token;
    sessionRole = token ? role : null;
    sessionName = token ? name : '';
    if (token) expiryHandling = null;
  },
  setAuthHandlers: (handlers: AuthHandlers | null) => { authHandlers = handlers; },
  get hasSession() { return Boolean(sessionToken); },
  health: () => request<{ status: string; service: string }>('/api/health'),
  login: (credentials: LoginCredentials) =>
    request<DemoSession>('/api/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  registerPushToken: (details: { expoPushToken: string; platform: 'ios' | 'android'; deviceName: string }) =>
    request<{ registered: boolean; platform: string }>('/api/push/register', {
      method: 'POST',
      body: JSON.stringify(details),
    }),
  unregisterPushToken: (expoPushToken?: string) =>
    request<{ disabled: number }>('/api/push/register', {
      method: 'DELETE',
      body: JSON.stringify(expoPushToken ? { expoPushToken } : {}),
    }),
  pushTest: (targetUserId?: string) =>
    request<{ targetUserId: string; sent: number; failed: number; errors: string[]; disabledTokens: number }>(
      '/api/admin/push-test',
      { method: 'POST', body: JSON.stringify(targetUserId ? { targetUserId } : {}) },
    ),
  register: (details: { role: 'student' | 'staff'; identifier: string; name: string; email: string; phone?: string; pin: string }) =>
    request<DemoSession>('/api/auth/register', { method: 'POST', body: JSON.stringify(details) }),
  guest: (name?: string, email?: string) =>
    request<DemoSession>('/api/auth/guest', { method: 'POST', body: JSON.stringify({ name, email }) }),
  forgotPin: (identifier: string) =>
    request<{ accepted: boolean; message: string; ticketId?: string }>('/api/auth/forgot-pin', {
      method: 'POST',
      body: JSON.stringify({ identifier }),
    }),
  routes: () => request<TransitRoute[]>('/api/routes'),
  routeGraph: () => request<RoadGraph>('/api/route-graph'),
  optimizeRoute: (origin: string, destination: string, avoidBlocked = true, via?: string) => {
    const params = new URLSearchParams({ origin, destination, avoidBlocked: String(avoidBlocked) });
    if (via) params.set('via', via);
    return request<RouteOptimization>(`/api/routes/optimize?${params.toString()}`);
  },
  reroute: (edgeId: string, condition: 'normal' | 'congested' | 'blocked') =>
    request<{ edge: RoadGraph['edges'][number]; route: unknown; telemetry: TelemetryMessage }>('/api/routes/reroute', {
      method: 'POST',
      body: JSON.stringify({ edgeId, condition }),
    }),
  adminAlert: (title: string, message: string) =>
    request<{ sent: number; notifications: NotificationItem[] }>('/api/admin/alerts', {
      method: 'POST',
      body: JSON.stringify({ title, message }),
    }),
  stops: (routeId?: string) =>
    request<Stop[]>(`/api/stops${routeId ? `?routeId=${encodeURIComponent(routeId)}` : ''}`),
  createStop: (stop: {
    name: string;
    landmark: string;
    latitude: number;
    longitude: number;
    routeOrder: number;
    routeId?: string;
  }) => request<Stop>('/api/stops', { method: 'POST', body: JSON.stringify(stop) }),
  updateStop: (stopId: string, update: {
    name?: string;
    landmark?: string;
    latitude?: number;
    longitude?: number;
    routeOrder?: number;
  }) => request<Stop>(`/api/stops/${encodeURIComponent(stopId)}`, {
    method: 'PATCH',
    body: JSON.stringify(update),
  }),
  deleteStop: (stopId: string) =>
    request<{ deleted: boolean; stopId: string }>(`/api/stops/${encodeURIComponent(stopId)}`, { method: 'DELETE' }),
  shuttles: () => request<TelemetryMessage>('/api/shuttles'),
  shuttle: (shuttleId: string) => request<BusTelemetry>(`/api/shuttles/${encodeURIComponent(shuttleId)}`),
  updateShuttle: (shuttleId: string, update: ShuttleUpdate) =>
    request<ShuttleUpdateResponse>(`/api/shuttles/${encodeURIComponent(shuttleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(update),
    }),
  trips: (range: TripRange, userId?: string, scope: 'my' | 'campus' = 'my') => {
    const params = new URLSearchParams({ range, scope });
    if (userId) params.set('userId', userId);
    return request<TripHistoryResponse>(`/api/trips?${params.toString()}`);
  },
  stopArrivals: (stopId: string) =>
    request<StopArrivalsResponse>(`/api/stops/${encodeURIComponent(stopId)}/arrivals`),
  institution: () => request<Institution>('/api/institution'),
  ratings: (shuttleId?: string) => request<RatingResponse>(
    `/api/ratings${shuttleId ? `?shuttleId=${encodeURIComponent(shuttleId)}` : ''}`,
  ),
  rateTrip: (tripId: string, stars: number, tags: ShuttleRating['tags'], comment?: string) =>
    request<{ rating: ShuttleRating; average: number | null; count: number }>('/api/ratings', {
      method: 'POST',
      body: JSON.stringify({ tripId, stars, tags, ...(comment?.trim() ? { comment: comment.trim() } : {}) }),
    }),
  reportCrowding: (shuttleId: string, level: LoadStatus) =>
    request<{ report: { level: LoadStatus }; telemetry: TelemetryMessage }>(
      `/api/shuttles/${encodeURIComponent(shuttleId)}/crowding`,
      { method: 'POST', body: JSON.stringify({ level }) },
    ),
  createSupportTicket: (category: SupportTicket['category'], description: string) =>
    request<SupportTicket>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({ category, description }),
    }),
  adminSupportTickets: () => request<AdminSupportTicket[]>('/api/admin/support/tickets'),
  adminAnalytics: () => request<AdminAnalytics>('/api/admin/analytics'),
  updateSupportTicket: (ticketId: string, status: SupportTicket['status']) =>
    request<AdminSupportTicket>(`/api/admin/support/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  createRideShare: () => request<RideShareLink>('/api/trips/share', { method: 'POST' }),
  publicRideShare: (token: string) =>
    request<PublicRideShare>(`/api/public/share/${encodeURIComponent(token)}`),
  notifications: (userId: string) =>
    request<NotificationItem[]>(`/api/notifications?userId=${encodeURIComponent(userId)}`),
  markNotificationRead: (notificationId: string) =>
    request<NotificationItem>(`/api/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' }),
  markAllRead: (userId: string) =>
    request<{ updated: number }>('/api/notifications/read-all', {
      method: 'PATCH',
      body: JSON.stringify({ userId }),
    }),
  deleteNotification: (notificationId: string) =>
    request<NotificationItem>(`/api/notifications/${encodeURIComponent(notificationId)}`, { method: 'DELETE' }),
  profile: (userId: string) =>
    request<Profile>(`/api/profile?userId=${encodeURIComponent(userId)}`),
  updateProfilePreferences: (userId: string, preferences: ProfilePreferences) =>
    request<Profile>('/api/profile', { method: 'PATCH', body: JSON.stringify({ userId, preferences }) }),
  updateProfile: (profile: Partial<Profile> & { userId: string }) =>
    request<Profile>('/api/profile', { method: 'PATCH', body: JSON.stringify(profile) }),
  uploadProfileMedia: (kind: 'avatar' | 'id_document', dataUrl: string) =>
    request<{ url: string; kind: 'avatar' | 'id_document'; idVerificationStatus?: string }>('/api/profile/media', {
      method: 'POST',
      body: JSON.stringify({ kind, dataUrl }),
    }),
  adminSettings: () => request<Institution>('/api/admin/settings'),
  updateAdminSettings: (transportOffice: Institution['transportOffice']) =>
    request<Institution>('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ transportOffice }) }),
  verifyIdDocument: (userId: string, status: 'verified' | 'rejected' | 'unverified') =>
    request<{ user: AdminAccount; idVerificationStatus: string }>(
      `/api/admin/users/${encodeURIComponent(userId)}/verify-id`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
    ),
  shift: (driverId: string) =>
    request<DriverShift>(`/api/driver/shift?driverId=${encodeURIComponent(driverId)}`),
  driverPickups: () => request<PickupRequest[]>('/api/driver/pickups'),
  setShift: (update: DriverShiftUpdate) =>
    request<DriverShiftResponse>('/api/driver/shift', { method: 'POST', body: JSON.stringify(update) }),
  updateDriverLocation: (fix: DriverLocationInput) =>
    request<{ accepted: boolean; accuracyMeters: number | null }>('/api/driver/location', {
      method: 'POST',
      body: JSON.stringify(fix),
    }),
  markPickupBoarded: (pickupId: string) =>
    request<{ pickup: PickupRequest; trip: TripHistoryResponse['trips'][number]; telemetry: TelemetryMessage }>(
      `/api/driver/pickups/${encodeURIComponent(pickupId)}/boarded`,
      { method: 'POST' },
    ),
  boardPickup: (pickupId: string) =>
    request<{ pickup: PickupRequest; trip: TripHistoryResponse['trips'][number]; telemetry: TelemetryMessage }>(
      `/api/pickups/${encodeURIComponent(pickupId)}/board`,
      { method: 'POST' },
    ),
  setSimulation: (shuttleId: string, enabled: boolean) =>
    request<{ shuttleId: string; simulationEnabled: boolean }>(`/api/shuttles/${encodeURIComponent(shuttleId)}/simulation`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  updateStopCoordinates: (stopId: string, latitude: number, longitude: number) =>
    api.updateStop(stopId, { latitude, longitude }),
  resetTickets: () => request<{ id: string; userId: string; status: string; createdAt: string }[]>('/api/admin/reset-tickets'),
  adminUsers: () => request<AdminAccount[]>('/api/admin/users'),
  deleteAdminUser: (userId: string) =>
    request<{ deleted: boolean; userId: string }>(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  resetPin: (ticketId: string, newPin: string) =>
    request<{ userId: string }>('/api/admin/reset-pin', {
      method: 'POST',
      body: JSON.stringify({ ticketId, newPin }),
    }),
  requestPickup: (userId: string, stopId: string, routeId: string, shuttleId?: string) =>
    request<PickupRequest>('/api/pickups', {
      method: 'POST',
      body: JSON.stringify({ userId, stopId, routeId, ...(shuttleId ? { shuttleId } : {}) }),
    }),
  cancelPickup: (pickupId: string) =>
    request<PickupRequest>(`/api/pickups/${encodeURIComponent(pickupId)}`, { method: 'DELETE' }),
  myPickups: () => request<PickupRequest[]>('/api/pickups'),
};

export function openTelemetrySocket(
  onTelemetry: (message: TelemetryMessage) => void,
  onStatus: (connected: boolean) => void,
  onNotification?: (message: NotificationItem) => void,
  userId?: string,
): () => void {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let reconnectAttempt = 0;
  const reconnect = () => {
    if (disposed) return;
    timer = setTimeout(connect, retryDelayMs(reconnectAttempt));
    reconnectAttempt += 1;
  };
  const connect = () => {
    if (disposed || !apiConfigured) return;
    const url = `${webSocketUrl}?token=${encodeURIComponent(sessionToken ?? '')}`;
    try {
      socket = new WebSocket(url);
      socket.onopen = () => {
        reconnectAttempt = 0;
        onStatus(true);
      };
      socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(event.data) as {
            type?: string;
            timestamp?: string;
            buses?: TelemetryMessage['buses'];
            routeUpdates?: TelemetryMessage['routeUpdates'];
            graph?: RoadGraph;
            tripUpdates?: TelemetryMessage['tripUpdates'];
            notification?: NotificationItem;
            data?: NotificationItem;
          };
          if (parsed.type === 'telemetry' && Array.isArray(parsed.buses)) {
            onTelemetry({
              type: 'telemetry',
              timestamp: parsed.timestamp ?? new Date().toISOString(),
              buses: parsed.buses,
              routeUpdates: parsed.routeUpdates ?? [],
              graph: parsed.graph ?? { nodes: [], edges: [] },
              ...(parsed.tripUpdates ? { tripUpdates: parsed.tripUpdates } : {}),
            });
          }
          if (parsed.type === 'notification' || parsed.type === 'service_alert') {
            const notice = parsed.notification ?? parsed.data;
            if (notice && (!userId || notice.userId === userId)) onNotification?.(notice);
          }
        } catch {
          onStatus(false);
        }
      };
      socket.onerror = () => onStatus(false);
      socket.onclose = () => {
        onStatus(false);
        reconnect();
      };
    } catch {
      onStatus(false);
      reconnect();
    }
  };
  connect();
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    socket?.close();
  };
}

export function demoLoginRole(role: UserRole): LoginCredentials {
  if (role === 'driver' || role === 'admin') {
    const identifier = role === 'driver' ? 'DRV-01' : 'ADMIN-01';
    return { role, identifier, pin: '123456' };
  }
  if (role === 'visitor') return { role: 'student', identifier: 'OK3902/23', pin: '123456' };
  return { role, identifier: role === 'student' ? 'OK3902/23' : 'PUG-1042', pin: '123456' };
}
