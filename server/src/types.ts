export type UserRole = "student" | "staff" | "driver" | "admin" | "visitor";
export type Direction = "hostel_to_campus" | "campus_to_hostel";
export type RoadCondition = "normal" | "congested" | "blocked";
export type ShuttleStatus = "active" | "standby" | "offline";
export type TripState = "idle" | "moving" | "stopped" | "completed";
export type TelemetryMode = "LIVE_DRIVER_GPS" | "HARDWARE_TRACKER" | "SIMULATED_DEMO" | "NO_FIX";
export type LoadStatus = "Light" | "Moderate" | "Full";
export type TextSize = "normal" | "large" | "extraLarge";
export type TripRange = "all" | "week" | "month";

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface GraphNode extends Coordinate {
  id: string;
  name: string;
  mapX: number;
  mapY: number;
}

export interface GraphEdge {
  id: string;
  a: string;
  b: string;
  distanceKm: number;
  condition: RoadCondition;
}

export interface RoadGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface User {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  phone: string;
  idNumber: string;
  avatarUrl?: string;
  idDocumentUrl?: string;
  idVerificationStatus?: "unverified" | "pending" | "verified";
  idSubmittedAt?: string;
  assignedShuttleId?: string;
  assignedRouteId: string;
  credentialSalt: string;
  credentialHash: string;
  createdAt: string;
}

export type PublicUser = Omit<User, "credentialSalt" | "credentialHash">;

export interface Stop extends Coordinate {
  id: string;
  name: string;
  address: string;
  landmark: string;
  coordinateStatus: "surveyed" | "approximate";
  nodeId: string;
  order: number;
  geofenceRadiusMeters: number;
}

export interface TransitRoute {
  id: string;
  name: string;
  color: string;
  stopIds: string[];
  shuttleIds: string[];
  originNodeId: string;
  destinationNodeId: string;
  polyline: Coordinate[];
  activePathNodeIds: string[];
}

export interface ServiceHours {
  start: string;
  end: string;
}

export interface Bus {
  id: string;
  routeId: string;
  driverId: string;
  totalSeats: number;
  seatsOccupied: number;
  status: ShuttleStatus;
  gpsBatteryPercent: number | null;
  networkType: "4G" | "none";
  serviceHours: ServiceHours;
  simulationEnabled: boolean;
  vehicleKeyHash: string;
  hardwareFix: TelemetryFix | null;
}

export interface TelemetryFix extends Coordinate {
  speedKph: number;
  heading: number | null;
  accuracyMeters: number | null;
  batteryLevel: number | null;
  timestamp: string;
}

export interface AlertPreferences {
  busArrivalAlerts: boolean;
  delayNotifications: boolean;
  tripReminders: boolean;
}

export interface ProfilePreferences extends AlertPreferences {
  darkMode: boolean;
  textSize: TextSize;
  reduceMotion: boolean;
  notifyMinutes: 3 | 5 | 10;
}

export interface Profile {
  userId: string;
  displayName: string;
  email: string;
  phone: string;
  role: UserRole;
  idNumber: string;
  avatarUrl?: string;
  idDocumentUrl?: string;
  idVerificationStatus?: "unverified" | "pending" | "verified";
  idSubmittedAt?: string;
  preferredStopId: string;
  assignedShuttleId?: string;
  assignedRouteId: string;
  preferences: ProfilePreferences;
}

export interface Trip {
  id: string;
  label: string;
  routeId: string;
  shuttleId: string;
  driverId: string;
  direction: Direction;
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  distanceKm: number;
  status: "in_progress" | "completed";
  kind?: "rider" | "campus_run";
  pickupId?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  studentIds: string[];
}

export interface CrowdingReport {
  id: string;
  userId: string;
  shuttleId: string;
  level: LoadStatus;
  createdAt: string;
}

export interface ShuttleRating {
  id: string;
  userId: string;
  shuttleId: string;
  tripId: string;
  stars: number;
  tags: ("On Time" | "Safe Driving" | "Clean" | "Crowded")[];
  comment?: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  category: "lost_item" | "bus_late" | "overcrowded" | "driver_issue" | "other";
  description: string;
  createdAt: string;
  status: "open" | "resolved";
}

export interface ShareToken {
  token: string;
  userId: string;
  shuttleId: string;
  createdAt: string;
  expiresAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  category: "arrival" | "route" | "departure" | "schedule" | "stale" | "trip";
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface PickupRequest {
  id: string;
  userId: string;
  stopId: string;
  routeId: string;
  shuttleId: string;
  requestedAt: string;
  boardedAt?: string;
  status: "waiting" | "arrived" | "boarded" | "cancelled" | "picked_up";
}

export interface DriverShift {
  driverId: string;
  active: boolean;
  startedAt: string | null;
  endedAt: string | null;
  latitude: number | null;
  longitude: number | null;
  speedKph: number;
  gpsBatteryPercent: number | null;
  networkType: "4G" | "none";
  seatsOccupied: number;
  direction: Direction;
  tripState: TripState;
  serviceStatus: "available" | "full" | "break" | "delayed";
  heading: number | null;
  accuracyMeters: number | null;
  lastFixAt: string | null;
  routeCompletedAt: string | null;
  telemetryMode: TelemetryMode;
  recentPath?: Coordinate[];
  tripDistanceKm?: number;
}

export interface AdminAnalytics {
  demandByStopHour: { stopId: string; stopName: string; hour: number; count: number }[];
  averageWaitMinutes: number | null;
  averageRating: number | null;
  ratingCount: number;
  reportsByCategory: { category: SupportTicket["category"]; count: number }[];
  totalReports: number;
  generatedAt: string;
}

export interface GuestIdentity extends PublicUser {
  role: "visitor";
}

export interface PinResetTicket {
  id: string;
  userId: string;
  createdAt: string;
  status: "pending" | "approved" | "rejected";
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface TelemetryLog {
  id: string;
  shuttleId: string;
  mode: TelemetryMode;
  latitude: number;
  longitude: number;
  speedKph: number;
  heading: number | null;
  accuracyMeters: number | null;
  timestamp: string;
}

export interface PushToken {
  id: string;
  userId: string;
  expoPushToken: string;
  platform: "ios" | "android";
  deviceName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TransitOffice {
  name: string;
  officersOnDuty: number;
  service: string;
  phone?: string;
}

export interface Institution {
  name: string;
  campus: string;
  motto: string;
  transportOffice: TransitOffice;
}

export interface TransitStore {
  schemaVersion: number;
  institution: Institution;
  users: User[];
  graph: RoadGraph;
  stops: Stop[];
  routes: TransitRoute[];
  buses: Bus[];
  trips: Trip[];
  notifications: Notification[];
  profiles: Profile[];
  pickups: PickupRequest[];
  crowdingReports: CrowdingReport[];
  ratings: ShuttleRating[];
  supportTickets: SupportTicket[];
  shareTokens: ShareToken[];
  shifts: DriverShift[];
  resetTickets: PinResetTicket[];
  telemetryLogs: TelemetryLog[];
  pushTokens: PushToken[];
}

export interface StopEta {
  stopId: string;
  etaMinutes: number | null;
  waitingCount: number;
}

export interface BusTelemetry {
  busId: string;
  routeId: string;
  routeName: string;
  driverId: string;
  driverName: string;
  latitude: number;
  longitude: number;
  driverLocation: Coordinate | null;
  driverShiftActive: boolean;
  locationSharing: boolean;
  speedKph: number;
  currentStopId: string | null;
  nextStopId: string | null;
  etaMinutes: number;
  distanceRemainingKm: number;
  direction: Direction;
  tripState: TripState;
  status: ShuttleStatus;
  seatsOccupied: number;
  seatsAvailable: number;
  totalSeats: number;
  loadStatus: LoadStatus;
  gpsBatteryPercent: number | null;
  networkType: "4G" | "none";
  updatedAt: string;
  stops: StopEta[];
  activePathNodeIds: string[];
  serviceHours: ServiceHours;
  waitingCount: number;
  telemetryMode: TelemetryMode;
  recentPath: Coordinate[];
  accuracyMeters: number | null;
  heading: number | null;
  simulationEnabled: boolean;
  crowdingLevel: LoadStatus | null;
  crowdingSummary: {
    counts: Record<LoadStatus, number>;
    totalReports: number;
    latestLevel: LoadStatus | null;
    latestAt: string | null;
  };
  ratingAverage: number | null;
  ratingCount: number;
}

export interface RouteGeometry {
  routeId: string;
  pathNodeIds: string[];
  polyline: Coordinate[];
}

export interface TelemetryMessage {
  type: "telemetry";
  timestamp: string;
  buses: BusTelemetry[];
  routeUpdates: RouteGeometry[];
  graph: RoadGraph;
  tripUpdates?: Trip[];
}

export interface NotificationMessage {
  type: "notification";
  notification: Notification;
}

export type RealtimeMessage = TelemetryMessage | NotificationMessage | {
  type: "service_alert";
  notification: Notification;
};

export interface ApiResponse<T> {
  data: T;
}

export interface DemoLoginRequest {
  role?: unknown;
  identifier?: unknown;
  pin?: unknown;
  driverId?: unknown;
  userId?: unknown;
  provider?: unknown;
  sso?: unknown;
  email?: unknown;
  name?: unknown;
  phone?: unknown;
}

export interface DriverLocationInput {
  latitude?: unknown;
  longitude?: unknown;
  speedKph?: unknown;
  heading?: unknown;
  accuracyMeters?: unknown;
  batteryLevel?: unknown;
  timestamp?: unknown;
}

export interface ProfilePatchRequest {
  userId?: unknown;
  preferredStopId?: unknown;
  assignedShuttleId?: unknown;
  assignedRouteId?: unknown;
  preferences?: unknown;
  [key: string]: unknown;
}
