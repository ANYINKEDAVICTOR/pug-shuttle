export type UserRole = 'student' | 'staff' | 'driver' | 'admin' | 'visitor';
export type Direction = 'hostel_to_campus' | 'campus_to_hostel';
export type RoadCondition = 'normal' | 'congested' | 'blocked';
export type ShuttleStatus = 'active' | 'standby' | 'offline';
export type TripState = 'idle' | 'moving' | 'stopped' | 'completed';
export type DriverServiceStatus = 'available' | 'full' | 'break' | 'delayed';
export type LoadStatus = 'Light' | 'Moderate' | 'Full';
export type TextSize = 'normal' | 'large' | 'extraLarge';
export type TripRange = 'week' | 'month' | 'all';
export type TelemetryMode = 'LIVE_DRIVER_GPS' | 'HARDWARE_TRACKER' | 'SIMULATED_DEMO' | 'NO_FIX';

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
  idVerificationStatus?: 'unverified' | 'pending' | 'verified';
  idSubmittedAt?: string;
  assignedShuttleId?: string;
  assignedRouteId: string;
}

export interface AdminAccount extends User {
  canDelete: boolean;
}

export interface ShuttleStopEta {
  shuttleId: string;
  etaMinutes: number | null;
  seatsOccupied: number;
  totalSeats: number;
  loadStatus: LoadStatus;
  status: ShuttleStatus;
}

export interface Stop extends Coordinate {
  id: string;
  name: string;
  address: string;
  landmark: string;
  coordinateStatus: 'surveyed' | 'approximate';
  nodeId: string;
  order: number;
  waitingCount?: number;
  shuttles?: ShuttleStopEta[];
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
  status: 'in_progress' | 'completed';
  kind?: 'rider' | 'campus_run';
  pickupId?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  studentIds: string[];
}

export interface TripHistoryResponse {
  trips: Trip[];
  totalTrips: number;
  averageDurationMinutes: number;
}

export interface StopArrival {
  shuttleId: string;
  direction: Direction;
  arrivalTime: string;
  minutesAway: number;
  source: 'live' | 'scheduled';
  lastBusWarning: boolean;
}

export interface StopArrivalsResponse {
  stopId: string;
  scheduleTimeZone: string;
  arrivals: StopArrival[];
  lastBusWarning: boolean;
}

export interface ShuttleRating {
  id: string;
  userId: string;
  shuttleId: string;
  tripId: string;
  stars: number;
  tags: ('On Time' | 'Safe Driving' | 'Clean' | 'Crowded')[];
  comment?: string;
  createdAt: string;
}

export interface RatingResponse {
  ratings: ShuttleRating[];
  summaries: { shuttleId: string; average: number | null; count: number }[];
}

export interface SupportTicket {
  id: string;
  userId: string;
  category: 'lost_item' | 'bus_late' | 'overcrowded' | 'driver_issue' | 'other';
  description: string;
  createdAt: string;
  status: 'open' | 'resolved';
}

export interface AdminSupportTicket extends SupportTicket {
  userName: string;
  idNumber: string;
}

export interface RideShareLink {
  token: string;
  expiresAt: string;
}

export interface PublicRideShare {
  shuttleId: string;
  routeName: string;
  direction: Direction;
  latitude: number;
  longitude: number;
  nextStop: string | null;
  etaMinutes: number;
  distanceRemainingKm: number;
  routeProgress: number;
  updatedAt: string;
  expiresAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  category: 'arrival' | 'route' | 'departure' | 'schedule' | 'stale' | 'trip';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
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
  idVerificationStatus?: 'unverified' | 'pending' | 'verified';
  idSubmittedAt?: string;
  preferredStopId: string;
  assignedShuttleId?: string;
  assignedRouteId: string;
  preferences: ProfilePreferences;
}

export interface PickupRequest {
  id: string;
  userId: string;
  stopId: string;
  routeId: string;
  shuttleId: string;
  requestedAt: string;
  boardedAt?: string;
  status: 'waiting' | 'arrived' | 'boarded' | 'cancelled' | 'picked_up';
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
  networkType: '4G' | 'none';
  seatsOccupied: number;
  direction: Direction;
  tripState: TripState;
  serviceStatus: DriverServiceStatus;
  heading: number | null;
  accuracyMeters: number | null;
  lastFixAt: string | null;
  routeCompletedAt: string | null;
  telemetryMode: TelemetryMode;
  recentPath?: Coordinate[];
  tripDistanceKm?: number;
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
  networkType: '4G' | 'none';
  updatedAt: string;
  stops: StopEta[];
  activePathNodeIds: string[];
  serviceHours: ServiceHours;
  waitingCount: number;
  telemetryMode: TelemetryMode;
  recentPath?: Coordinate[];
  accuracyMeters: number | null;
  heading: number | null;
  simulationEnabled: boolean;
  crowdingLevel?: LoadStatus | null;
  crowdingSummary?: {
    counts: Record<LoadStatus, number>;
    totalReports: number;
    latestLevel: LoadStatus | null;
    latestAt: string | null;
  };
  ratingAverage?: number | null;
  ratingCount?: number;
}

export interface ShuttleUpdate {
  status?: ShuttleStatus;
  totalSeats?: number;
  seatsOccupied?: number;
}

export interface ShuttleUpdateResponse {
  shuttle: {
    id: string;
    status: ShuttleStatus;
    totalSeats: number;
    seatsOccupied: number;
  };
  telemetry: TelemetryMessage;
}

export interface RouteGeometry {
  routeId: string;
  pathNodeIds: string[];
  polyline: Coordinate[];
}

export interface TelemetryMessage {
  type: 'telemetry';
  timestamp: string;
  buses: BusTelemetry[];
  routeUpdates: RouteGeometry[];
  graph: RoadGraph;
  tripUpdates?: Trip[];
}

export interface DemoSession {
  token: string;
  user: User;
  authentication: 'password' | 'mock-sso' | 'guest';
}

export interface RouteResult {
  pathNodeIds: string[];
  path: string[];
  distanceKm: number;
  cost: number;
  etaMinutes: number;
  steps: { nodeId: string; name: string; g: number; h: number; f: number }[];
}

export interface RouteOptimization {
  origin: GraphNode;
  destination: GraphNode;
  recommended: RouteResult | null;
  alternative: RouteResult | null;
}

export interface Institution {
  name: string;
  campus: string;
  motto: string;
  transportOffice: {
    name: string;
    officersOnDuty: number;
    service: string;
    phone?: string;
  };
}

export interface LoginCredentials {
  role: UserRole;
  identifier?: string;
  pin?: string;
  driverId?: string;
  userId?: string;
  provider?: 'campus-sso';
}

export interface DriverShiftUpdate {
  driverId: string;
  action: 'start' | 'end' | 'update';
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number | null;
  seatsOccupied?: number;
  direction?: Direction;
  tripState?: TripState;
  serviceStatus?: DriverServiceStatus;
  speedKph?: number;
  gpsBatteryPercent?: number;
  networkType?: '4G' | 'none';
}

export interface AdminAnalytics {
  demandByStopHour: { stopId: string; stopName: string; hour: number; count: number }[];
  averageWaitMinutes: number | null;
  averageRating: number | null;
  ratingCount: number;
  reportsByCategory: { category: SupportTicket['category']; count: number }[];
  totalReports: number;
  generatedAt: string;
}

export interface DriverLocationInput extends Coordinate {
  speedKph: number;
  heading: number | null;
  accuracyMeters: number | null;
  batteryLevel: number | null;
  timestamp: string;
}

export interface DriverShiftResponse {
  shift: DriverShift;
  completedTrip?: Trip;
}

export interface ApiEnvelope<T> {
  data: T;
}
