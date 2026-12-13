import express, { type NextFunction, type Request, type Response } from "express";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { graphPathCoordinates, optimizeRoute, optimizeWithAlternative } from "./astar";
import { snapRouteWithFallback } from "./routing/roadGeometry";
import { ExpoPushDispatcher, type PushDispatchResult, type PushMessage, type PushRoute } from "./pushDispatcher";
import { SqliteTransitStore } from "./store";
import { estimatedEtaMinutes, haversineMeters, remainingRouteDistanceKm } from "./geo";
import type {
  ApiResponse,
  AdminAnalytics,
  Bus,
  BusTelemetry,
  Coordinate,
  CrowdingReport,
  DemoLoginRequest,
  Direction,
  DriverShift,
  GraphEdge,
  Notification,
  PickupRequest,
  Profile,
  ProfilePreferences,
  ProfilePatchRequest,
  PublicUser,
  PushToken,
  ShareToken,
  RoadCondition,
  ShuttleRating,
  Stop,
  SupportTicket,
  TelemetryMessage,
  TransitRoute,
  TransitStore,
  TelemetryFix,
  Trip,
  TripRange,
  TripState,
  User,
  UserRole,
} from "./types";

const roles: UserRole[] = ["student", "staff", "driver", "admin", "visitor"];
const identifierPatterns: Record<"student" | "staff", RegExp> = {
  student: /^[A-Z]{2,6}[/-]?\d{2,6}(?:[/-]\d{2,4})?$/i,
  staff: /^(PUG|STF)[-/]?\d{3,5}$/i,
};
const seededUserIds = new Set([
  "student-001",
  "staff-001",
  "driver-01",
  "driver-02",
  "driver-03",
  "admin-001",
]);
const preferenceKeys = [
  "busArrivalAlerts",
  "delayNotifications",
  "tripReminders",
  "darkMode",
  "textSize",
  "reduceMotion",
  "notifyMinutes",
] as const;
const booleanPreferenceKeys = [
  "busArrivalAlerts",
  "delayNotifications",
  "tripReminders",
  "darkMode",
  "reduceMotion",
] as const;

interface Context {
  store: SqliteTransitStore;
  getTelemetry: () => TelemetryMessage;
  onStateChange: (tripUpdates?: Trip[]) => void;
  publishNotification: (notification: Notification) => void;
  dispatchPushMessages: (messages: PushMessage[]) => Promise<PushDispatchResult>;
  jwtSecret: string;
  uploadDirectory: string;
}

interface TokenClaims {
  sub: string;
  role: UserRole;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  auth?: TokenClaims;
}

interface ApiErrorBody {
  error?: { code?: string; message?: string };
}

function loadEnvFile(): void {
  const file = path.resolve(process.cwd(), ".env");
  let contents: string;
  try {
    contents = readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function ok<T>(response: Response<ApiResponse<T>>, data: T, status = 200): void {
  response.status(status).json({ data });
}

function fail(response: Response, status: number, code: string, message: string): void {
  response.status(status).json({ error: { code, message } });
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeAccountIdentifier(role: unknown, value: string): string {
  const identifier = value.trim().toUpperCase();
  if (role === "student") {
    const match = /^([A-Z]{2,6})[/-]?(\d{2,6})(?:[/-](\d{2,4}))?$/.exec(identifier);
    if (match) return `${match[1]}${match[2]}${match[3] ? `/${match[3]}` : ""}`;
  }
  if (role === "staff") {
    const match = /^(PUG|STF)[/-]?(\d{3,5})$/.exec(identifier);
    if (match) return `${match[1]}-${match[2]}`;
  }
  return identifier;
}

function getUser(state: TransitStore, userId: string): User | undefined {
  return state.users.find((user) => user.id === userId);
}

function getPublicUser(user: User): PublicUser {
  const { credentialSalt: _credentialSalt, credentialHash: _credentialHash, ...publicUser } = user;
  return publicUser;
}

function getProfile(state: TransitStore, userId: string): Profile | undefined {
  return state.profiles.find((profile) => profile.userId === userId);
}

function getBus(state: TransitStore, busId: string): Bus | undefined {
  return state.buses.find((bus) => bus.id === busId);
}

function getShift(state: TransitStore, driverId: string): DriverShift | undefined {
  return state.shifts.find((shift) => shift.driverId === driverId);
}

function getWaitingCount(state: TransitStore, stopId: string): number {
  return state.pickups.filter((pickup) =>
    pickup.stopId === stopId && (pickup.status === "waiting" || pickup.status === "arrived")).length;
}

function getCrowdingLevel(state: TransitStore, shuttleId: string): CrowdingReport["level"] | null {
  return getCrowdingSummary(state, shuttleId).latestLevel;
}

function getCrowdingSummary(state: TransitStore, shuttleId: string): {
  counts: Record<CrowdingReport["level"], number>;
  totalReports: number;
  latestLevel: CrowdingReport["level"] | null;
  latestAt: string | null;
} {
  const recent = state.crowdingReports
    .filter((report) => report.shuttleId === shuttleId && Date.now() - new Date(report.createdAt).getTime() <= 30 * 60_000)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const counts: Record<CrowdingReport["level"], number> = { Light: 0, Moderate: 0, Full: 0 };
  for (const report of recent) counts[report.level] += 1;
  return {
    counts,
    totalReports: recent.length,
    latestLevel: recent[0]?.level ?? null,
    latestAt: recent[0]?.createdAt ?? null,
  };
}

function isSupportCategory(value: unknown): value is SupportTicket["category"] {
  return value === "lost_item" || value === "bus_late" || value === "overcrowded"
    || value === "driver_issue" || value === "other";
}

function getRatingSummary(state: TransitStore, shuttleId: string): { average: number | null; count: number } {
  const ratings = state.ratings.filter((rating) => rating.shuttleId === shuttleId);
  return {
    average: ratings.length
      ? Math.round(ratings.reduce((total, rating) => total + rating.stars, 0) / ratings.length * 10) / 10
      : null,
    count: ratings.length,
  };
}

function pushForNotification(state: TransitStore, notification: Notification): PushMessage[] {
  const profile = getProfile(state, notification.userId);
  if (!profile) return [];
  if (notification.category === "arrival" && !profile.preferences.busArrivalAlerts) return [];
  if ((notification.category === "route" || notification.category === "schedule")
    && !profile.preferences.delayNotifications) return [];
  if (notification.category === "trip" && !profile.preferences.tripReminders) return [];
  const route: PushRoute = notification.category === "arrival"
    ? "/stops"
    : notification.category === "route" ? "/map" : "/notifications";
  const pickup = notification.category === "arrival"
    ? state.pickups.find((item) => item.userId === notification.userId
      && (item.status === "waiting" || item.status === "arrived"))
    : undefined;
  const shuttleId = pickup?.shuttleId ?? profile.assignedShuttleId ?? state.buses[0]?.id ?? "";
  const stopId = pickup?.stopId ?? profile.preferredStopId;
  return state.pushTokens.filter((token) => token.userId === notification.userId && token.enabled)
    .map((token) => ({
      to: token.expoPushToken,
      title: notification.title,
      body: notification.message,
      sound: "default",
      priority: "high",
      channelId: "shuttle-alerts",
      data: { route, shuttleId, stopId },
    }));
}

function signToken(user: User, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
  } satisfies TokenClaims)).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

function verifyToken(token: string, secret: string): TokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts as [string, string, string];
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenClaims;
    if (typeof claims.sub !== "string" || !roles.includes(claims.role) || claims.exp <= Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

function verifyCredential(user: User, credential: string): boolean {
  const expected = Buffer.from(user.credentialHash, "hex");
  const actual = scryptSync(credential, user.credentialSalt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function getLoadStatus(occupied: number): BusTelemetry["loadStatus"] {
  if (occupied < 10) return "Light";
  if (occupied < 24) return "Moderate";
  return "Full";
}

function findEdge(graph: TransitStore["graph"], a: string, b: string): GraphEdge | undefined {
  return graph.edges.find((edge) =>
    (edge.a === a && edge.b === b) || (edge.b === a && edge.a === b));
}

function routeForDirection(state: TransitStore, direction: Direction) {
  const route = state.routes[0];
  if (!route) throw new Error("The transit store has no configured route.");
  const startId = direction === "hostel_to_campus" ? route.originNodeId : route.destinationNodeId;
  const goalId = direction === "hostel_to_campus" ? route.destinationNodeId : route.originNodeId;
  return { route, startId, goalId, ...optimizeWithAlternative(state.graph, startId, goalId) };
}

function routeDistance(state: TransitStore, pathNodeIds: string[]): number {
  let distance = 0;
  for (let index = 1; index < pathNodeIds.length; index += 1) {
    distance += findEdge(state.graph, pathNodeIds[index - 1]!, pathNodeIds[index]!)?.distanceKm ?? 0;
  }
  return distance;
}

function rebuildRouteGeometry(state: TransitStore): void {
  for (const edge of state.graph.edges) {
    const from = state.graph.nodes.find((node) => node.id === edge.a);
    const to = state.graph.nodes.find((node) => node.id === edge.b);
    if (from && to) edge.distanceKm = Number((haversineMeters(from, to) / 1000 * 1.15).toFixed(3));
  }
  for (const route of state.routes) {
    const result = optimizeRoute(state.graph, route.originNodeId, route.destinationNodeId);
    route.activePathNodeIds = result?.pathNodeIds ?? [];
    route.polyline = graphPathCoordinates(state.graph, route.activePathNodeIds);
  }
}

function updateRouteStopOrder(state: TransitStore, route: TransitRoute): void {
  const orderedStops = route.stopIds
    .map((stopId) => state.stops.find((stop) => stop.id === stopId))
    .filter((stop): stop is Stop => Boolean(stop));
  route.stopIds = orderedStops.map((stop) => stop.id);
  orderedStops.forEach((stop, index) => { stop.order = index; });
}

function isValidCoordinate(latitude: unknown, longitude: unknown): latitude is number {
  return typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

function completeRiderTrips(state: TransitStore, shuttleId: string, completedAt: Date): Trip[] {
  const activeTrips = state.trips.filter((trip) =>
    trip.shuttleId === shuttleId && trip.kind === "rider" && trip.status === "in_progress");
  for (const trip of activeTrips) {
    const startedAt = trip.startedAt ? new Date(trip.startedAt) : completedAt;
    trip.status = "completed";
    trip.arrivalTime = completedAt.toISOString().slice(11, 16);
    trip.durationMinutes = Math.max(1, Math.round((completedAt.getTime() - startedAt.getTime()) / 60_000));
    const pickup = trip.pickupId
      ? state.pickups.find((item) => item.id === trip.pickupId)
      : undefined;
    if (pickup?.status === "boarded") pickup.status = "picked_up";
  }
  if (activeTrips.length) {
    const bus = getBus(state, shuttleId);
    if (bus) {
      bus.seatsOccupied = Math.max(0, bus.seatsOccupied - activeTrips.length);
      const shift = getShift(state, bus.driverId);
      if (shift) shift.seatsOccupied = bus.seatsOccupied;
    }
  }
  return activeTrips;
}

function boardRider(state: TransitStore, pickup: PickupRequest, direction: Direction, now: Date): Trip {
  const bus = getBus(state, pickup.shuttleId);
  const route = state.routes.find((item) => item.id === pickup.routeId);
  if (!bus || !route) throw new Error("The pickup's shuttle or route is no longer available.");
  const departureTime = now.toISOString().slice(11, 16);
  const trip: Trip = {
    id: `trip-${randomUUID()}`,
    label: direction === "hostel_to_campus" ? "Hostel → Main Campus" : "Main Campus → Hostel",
    routeId: route.id,
    shuttleId: bus.id,
    driverId: bus.driverId,
    direction,
    date: now.toISOString().slice(0, 10),
    departureTime,
    arrivalTime: departureTime,
    durationMinutes: 0,
    distanceKm: routeDistance(state, route.activePathNodeIds),
    status: "in_progress",
    kind: "rider",
    pickupId: pickup.id,
    startedAt: now.toISOString(),
    studentIds: [pickup.userId],
  };
  pickup.boardedAt = now.toISOString();
  pickup.status = "boarded";
  bus.seatsOccupied += 1;
  const shift = getShift(state, bus.driverId);
  if (shift) shift.seatsOccupied = bus.seatsOccupied;
  state.trips.unshift(trip);
  return trip;
}

function pointAtProgress(
  state: TransitStore,
  pathNodeIds: string[],
  progress: number,
): { coordinate: Coordinate; segmentIndex: number; distanceTravelled: number; totalDistance: number } {
  const nodeById = new Map(state.graph.nodes.map((node) => [node.id, node]));
  const totalDistance = routeDistance(state, pathNodeIds);
  if (pathNodeIds.length === 0 || totalDistance === 0) {
    const fallback = state.graph.nodes[0];
    return {
      coordinate: fallback ? { latitude: fallback.latitude, longitude: fallback.longitude } : { latitude: 0, longitude: 0 },
      segmentIndex: 0,
      distanceTravelled: 0,
      totalDistance: 0,
    };
  }

  const distanceTravelled = totalDistance * Math.max(0, Math.min(1, progress));
  let passed = 0;
  for (let index = 1; index < pathNodeIds.length; index += 1) {
    const from = nodeById.get(pathNodeIds[index - 1]!);
    const to = nodeById.get(pathNodeIds[index]!);
    if (!from || !to) continue;
    const edgeDistance = findEdge(state.graph, from.id, to.id)?.distanceKm ?? 0;
    if (distanceTravelled <= passed + edgeDistance || index === pathNodeIds.length - 1) {
      const ratio = edgeDistance === 0 ? 0 : (distanceTravelled - passed) / edgeDistance;
      return {
        coordinate: {
          latitude: from.latitude + (to.latitude - from.latitude) * ratio,
          longitude: from.longitude + (to.longitude - from.longitude) * ratio,
        },
        segmentIndex: index - 1,
        distanceTravelled,
        totalDistance,
      };
    }
    passed += edgeDistance;
  }
  const last = nodeById.get(pathNodeIds[pathNodeIds.length - 1]!);
  return {
    coordinate: last ? { latitude: last.latitude, longitude: last.longitude } : { latitude: 0, longitude: 0 },
    segmentIndex: Math.max(0, pathNodeIds.length - 2),
    distanceTravelled,
    totalDistance,
  };
}

function createTelemetry(state: TransitStore, elapsedSeconds: number, tripUpdates: Trip[] = []): TelemetryMessage {
  const timestamp = new Date().toISOString();
  const routeUpdates: TelemetryMessage["routeUpdates"] = [];
  const buses: BusTelemetry[] = state.buses.map((bus) => {
    const shift = getShift(state, bus.driverId);
    const direction = shift?.active
      ? shift.direction
      : bus.id === "PUG 02" ? "campus_to_hostel" : "hostel_to_campus";
    const { route, recommended } = routeForDirection(state, direction);
    const pathNodeIds = recommended?.pathNodeIds ?? [];
    if (!routeUpdates.some((update) => update.routeId === route.id && update.pathNodeIds.join(",") === pathNodeIds.join(","))) {
      routeUpdates.push({
        routeId: route.id,
        pathNodeIds,
        polyline: route.polyline,
      });
    }

    const progress = bus.status === "active"
      ? ((elapsedSeconds / 45) + (bus.id === "PUG 02" ? 0.42 : 0)) % 1
      : 0;
    const simulated = pointAtProgress(state, pathNodeIds, progress);
    const driverHasFix = shift?.active === true && shift.latitude !== null && shift.longitude !== null
      && shift.lastFixAt !== null && Date.now() - new Date(shift.lastFixAt).getTime() <= 30_000;
    const hardwareIsFresh = bus.hardwareFix !== null
      && Date.now() - new Date(bus.hardwareFix.timestamp).getTime() <= 120_000;
    const driverLocation = driverHasFix
      ? { latitude: shift.latitude!, longitude: shift.longitude! }
      : null;
    const hardwareLocation = !shift?.active && hardwareIsFresh ? bus.hardwareFix : null;
    const simulatedEnabled = !shift?.active && !hardwareLocation && bus.simulationEnabled;
    const noFix = Boolean(shift?.active && !driverHasFix)
      || Boolean(!shift?.active && !hardwareLocation && !bus.simulationEnabled);
    const fallbackNode = state.graph.nodes.find((node) => node.id === route.originNodeId);
    const coordinate: Coordinate = driverLocation
      ?? hardwareLocation
      ?? (simulatedEnabled ? simulated.coordinate : fallbackNode
        ? { latitude: fallbackNode.latitude, longitude: fallbackNode.longitude }
        : { latitude: 6.6763, longitude: -0.7446 });
    const telemetryMode = noFix
      ? "NO_FIX" as const
      : driverHasFix
      ? "LIVE_DRIVER_GPS" as const
      : hardwareLocation
        ? "HARDWARE_TRACKER" as const
        : "SIMULATED_DEMO" as const;
    const speedKph = driverHasFix
      ? shift!.speedKph
      : hardwareLocation
        ? hardwareLocation.speedKph
        : simulatedEnabled && bus.status === "active" ? 22 + (Math.floor(elapsedSeconds) % 7) : 0;
    const geofencedStop = state.stops.find((stop) =>
      haversineMeters(coordinate, stop) <= stop.geofenceRadiusMeters);
    const routeStops = pathNodeIds.flatMap((nodeId) => {
      const stop = state.stops.find((item) => item.nodeId === nodeId);
      return stop ? [stop] : [];
    });
    const closestPathIndex = pathNodeIds.reduce((closest, nodeId, index) => {
      const node = state.graph.nodes.find((item) => item.id === nodeId);
      const closestNode = state.graph.nodes.find((item) => item.id === pathNodeIds[closest]);
      return node && closestNode && haversineMeters(coordinate, node) < haversineMeters(coordinate, closestNode)
        ? index
        : closest;
    }, 0);
    const currentStop = geofencedStop
      ?? (simulatedEnabled ? routeStops[Math.min(simulated.segmentIndex, routeStops.length - 1)] : undefined);
    const nextStop = routeStops.find((stop) => pathNodeIds.indexOf(stop.nodeId) > closestPathIndex);
    const stops = state.stops.map((stop) => {
      const distance = remainingRouteDistanceKm(coordinate, stop, state.graph);
      return {
        stopId: stop.id,
        etaMinutes: distance === null ? null : estimatedEtaMinutes(distance, speedKph),
        waitingCount: getWaitingCount(state, stop.id),
      };
    });
    const occupied = shift?.active ? shift.seatsOccupied : bus.seatsOccupied;
    const waitingCount = route.stopIds.reduce((total, stopId) => total + getWaitingCount(state, stopId), 0);
    const terminalNodeId = direction === "hostel_to_campus" ? route.destinationNodeId : route.originNodeId;
    const terminalStop = state.stops.find((stop) => stop.nodeId === terminalNodeId);
    const distanceRemainingKm = terminalStop
      ? remainingRouteDistanceKm(coordinate, terminalStop, state.graph) ?? 0
      : 0;
    const ratingSummary = getRatingSummary(state, bus.id);

    return {
      busId: bus.id,
      routeId: bus.routeId,
      routeName: route.name,
      driverId: bus.driverId,
      driverName: getUser(state, bus.driverId)?.name ?? "Assigned Driver",
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
      driverLocation,
      driverShiftActive: shift?.active ?? false,
      locationSharing: driverHasFix || Boolean(hardwareLocation) || simulatedEnabled,
      speedKph,
      currentStopId: currentStop?.id ?? (simulatedEnabled ? state.stops.find((stop) => stop.nodeId === pathNodeIds[simulated.segmentIndex])?.id ?? null : null),
      nextStopId: nextStop?.id ?? null,
      etaMinutes: estimatedEtaMinutes(distanceRemainingKm, speedKph),
      distanceRemainingKm,
      direction,
      tripState: shift?.active ? shift.tripState : bus.status === "active" ? "moving" : "idle",
      status: bus.status,
      seatsOccupied: occupied,
      seatsAvailable: Math.max(0, bus.totalSeats - occupied),
      totalSeats: bus.totalSeats,
      loadStatus: getLoadStatus(occupied),
      gpsBatteryPercent: driverHasFix ? shift!.gpsBatteryPercent : hardwareLocation?.batteryLevel ?? bus.gpsBatteryPercent,
      networkType: shift?.active ? shift.networkType : hardwareLocation ? "4G" : bus.networkType,
      updatedAt: driverHasFix ? shift!.lastFixAt! : hardwareLocation?.timestamp ?? timestamp,
      stops,
      activePathNodeIds: pathNodeIds,
      serviceHours: bus.serviceHours,
      waitingCount,
      telemetryMode,
      recentPath: shift?.recentPath ?? [],
      accuracyMeters: driverHasFix ? shift!.accuracyMeters : hardwareLocation?.accuracyMeters ?? null,
      heading: driverHasFix ? shift!.heading : hardwareLocation?.heading ?? null,
      simulationEnabled: bus.simulationEnabled,
      crowdingLevel: getCrowdingLevel(state, bus.id),
      crowdingSummary: getCrowdingSummary(state, bus.id),
      ratingAverage: ratingSummary.average,
      ratingCount: ratingSummary.count,
    };
  });
  return {
    type: "telemetry",
    timestamp,
    buses,
    routeUpdates,
    graph: state.graph,
    ...(tripUpdates.length ? { tripUpdates } : {}),
  };
}

function campusClock(now: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
  };
}

function getStopArrivals(
  state: TransitStore,
  telemetry: TelemetryMessage,
  stopId: string,
  now = new Date(),
): { arrivals: { shuttleId: string; direction: Direction; arrivalTime: string; minutesAway: number; source: "live" | "scheduled" }[]; lastBusWarning: boolean } {
  const stop = state.stops.find((item) => item.id === stopId);
  if (!stop) return { arrivals: [], lastBusWarning: false };
  const clock = campusClock(now);
  const currentMinutes = clock.hour * 60 + clock.minute;
  const lastBusWarning = currentMinutes >= 19 * 60 + 30;
  const candidates: {
    shuttleId: string;
    direction: Direction;
    arrivalTime: string;
    minutesAway: number;
    source: "live" | "scheduled";
  }[] = [];

  for (const bus of telemetry.buses) {
    if (!bus.locationSharing || (bus.telemetryMode !== "LIVE_DRIVER_GPS" && bus.telemetryMode !== "HARDWARE_TRACKER")) continue;
    const eta = bus.stops.find((item) => item.stopId === stopId)?.etaMinutes;
    if (eta === null || eta === undefined) continue;
    const arrival = new Date(now.getTime() + eta * 60_000);
    candidates.push({
      shuttleId: bus.busId,
      direction: bus.direction,
      arrivalTime: arrival.toISOString(),
      minutesAway: Math.max(0, Math.ceil((arrival.getTime() - now.getTime()) / 60_000)),
      source: "live",
    });
  }

  for (const route of state.routes.filter((item) => item.stopIds.includes(stopId))) {
    for (const direction of ["hostel_to_campus", "campus_to_hostel"] as const) {
      const orderedStopIds = direction === "hostel_to_campus" ? route.stopIds : [...route.stopIds].reverse();
      const stopIndex = orderedStopIds.indexOf(stopId);
      if (stopIndex < 0) continue;
      const travelOffsetMinutes = stopIndex * 3;
      for (let departureMinutes = 7 * 60; departureMinutes <= 20 * 60; departureMinutes += 15) {
        const arrivalMinutes = departureMinutes + travelOffsetMinutes;
        if (arrivalMinutes < currentMinutes) continue;
        const arrival = new Date(Date.UTC(
          clock.year,
          clock.month - 1,
          clock.day,
          Math.floor(arrivalMinutes / 60),
          arrivalMinutes % 60,
        ));
        if (arrival.getTime() < now.getTime()) continue;
        candidates.push({
          shuttleId: "SCHEDULED",
          direction,
          arrivalTime: arrival.toISOString(),
          minutesAway: Math.max(0, Math.ceil((arrival.getTime() - now.getTime()) / 60_000)),
          source: "scheduled",
        });
      }
    }
  }

  candidates.sort((left, right) => left.arrivalTime.localeCompare(right.arrivalTime));
  const directionCounts: Record<Direction, number> = {
    hostel_to_campus: 0,
    campus_to_hostel: 0,
  };
  const arrivals = candidates.filter((arrival) => {
    if (directionCounts[arrival.direction] >= 3) return false;
    directionCounts[arrival.direction] += 1;
    return true;
  });
  return { arrivals, lastBusWarning };
}

function findArrivalNotifications(state: TransitStore, telemetry: TelemetryMessage): Notification[] {
  const notifications: Notification[] = [];
  for (const pickup of state.pickups) {
    if (pickup.status !== "waiting" && pickup.status !== "arrived") continue;
    const bus = telemetry.buses.find((item) => item.busId === pickup.shuttleId);
    const profile = getProfile(state, pickup.userId);
    if (!bus || !bus.locationSharing) continue;
    const stop = state.stops.find((item) => item.id === pickup.stopId);
    const eta = bus.stops.find((item) => item.stopId === pickup.stopId)?.etaMinutes;
    const hasArrived = stop !== undefined
      && haversineMeters(bus, stop) <= stop.geofenceRadiusMeters;
    if (pickup.status === "waiting" && hasArrived) pickup.status = "arrived";
    if (profile?.preferences.busArrivalAlerts === false) continue;
    const hasApproachAlert = state.notifications.some((item) =>
      item.id === `notification-${pickup.id}-approach`);
    if (!hasArrived && pickup.status === "waiting" && eta !== null && eta !== undefined
      && eta <= (profile?.preferences.notifyMinutes ?? 3) && !hasApproachAlert) {
      const notification: Notification = {
        id: `notification-${pickup.id}-approach`,
        userId: pickup.userId,
        category: "arrival",
        title: "Shuttle approaching",
        message: `${bus.busId} is about ${eta} minutes from ${stop?.name ?? "your boarding point"}.`,
        createdAt: new Date().toISOString(),
        read: false,
      };
      state.notifications.unshift(notification);
      notifications.push(notification);
    }
    if (pickup.status === "arrived" && hasArrived
      && !state.notifications.some((item) => item.id === `notification-${pickup.id}-arrival`)) {
      const notification: Notification = {
        id: `notification-${pickup.id}-arrival`,
        userId: pickup.userId,
        category: "arrival",
        title: "Shuttle has arrived",
        message: `${bus.busId} has arrived at ${stop?.name ?? "your boarding point"}.`,
        createdAt: new Date().toISOString(),
        read: false,
      };
      state.notifications.unshift(notification);
      notifications.push(notification);
    }
  }
  return notifications;
}

function createApp(context: Context): express.Express {
  const app = express();
  app.disable("x-powered-by");
  const allowedOrigins = new Set([
    "http://localhost:8081",
    "http://127.0.0.1:8081",
    ...(process.env.CORS_ORIGIN ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
  ]);
  app.use((request, response, next) => {
    const origin = request.get("origin");
    if (origin && allowedOrigins.has(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Accept,Content-Type,Authorization,x-vehicle-key");
    }
    if (request.method === "OPTIONS") {
      response.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: "5mb" }));

  const persist = async (
    next: NextFunction,
    action: () => void,
    complete: () => void,
    tripUpdates: () => Trip[] = () => [],
  ): Promise<void> => {
    const snapshot = JSON.stringify(context.store.state);
    action();
    try {
      await context.store.persist();
      context.onStateChange(tripUpdates());
      complete();
    } catch (error) {
      Object.assign(context.store.state, JSON.parse(snapshot) as TransitStore);
      next(error);
    }
  };

  app.get("/api/health", (_request, response) => {
    ok(response, { status: "ok", service: "pug-shuttle-api" });
  });

  app.get("/api/institution", (_request, response) => {
    ok(response, context.store.state.institution);
  });

  app.get("/api/uploads/:file", (request, response) => {
    const fileName = path.basename(request.params.file);
    if (!/^[a-f0-9-]+\.(png|jpe?g|webp)$/i.test(fileName)) {
      fail(response, 404, "UPLOAD_NOT_FOUND", "The requested upload was not found.");
      return;
    }
    const url = `/api/uploads/${fileName}`;
    const users = context.store.state.users;
    const profiles = context.store.state.profiles;
    const idDocumentOwners = new Set([
      ...users.filter((user) => user.idDocumentUrl === url).map((user) => user.id),
      ...profiles.filter((profile) => profile.idDocumentUrl === url).map((profile) => profile.userId),
    ]);
    const isAvatar = users.some((user) => user.avatarUrl === url)
      || profiles.some((profile) => profile.avatarUrl === url);
    if (idDocumentOwners.size > 0) {
      const authorization = request.get("authorization") ?? "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      const claims = verifyToken(token, context.jwtSecret);
      if (!claims || !getUser(context.store.state, claims.sub)
        || (claims.role !== "admin" && !idDocumentOwners.has(claims.sub))) {
        fail(response, 404, "UPLOAD_NOT_FOUND", "The requested upload was not found.");
        return;
      }
    } else if (!isAvatar) {
      fail(response, 404, "UPLOAD_NOT_FOUND", "The requested upload was not found.");
      return;
    }
    const uploadPath = path.resolve(context.uploadDirectory, fileName);
    if (!uploadPath.startsWith(context.uploadDirectory + path.sep)) {
      fail(response, 404, "UPLOAD_NOT_FOUND", "The requested upload was not found.");
      return;
    }
    response.sendFile(uploadPath, (error) => {
      if (error) fail(response, 404, "UPLOAD_NOT_FOUND", "The requested upload was not found.");
    });
  });

  app.post("/api/auth/login", (request: Request<Record<string, string>, unknown, DemoLoginRequest>, response) => {
    const body = record(request.body) ?? {};
    const roleValue = body.role;
    if (typeof roleValue !== "string" || !roles.includes(roleValue as UserRole) || roleValue === "visitor") {
      fail(response, 400, "VALIDATION_ERROR", "role must be Student, Staff, Driver, or Admin.");
      return;
    }
    const role = roleValue as UserRole;
    const identifierInput = nonEmpty(body.identifier) ? body.identifier
      : nonEmpty(body.userId) ? body.userId
        : nonEmpty(body.driverId) ? body.driverId : "";
    const identifier = normalizeAccountIdentifier(roleValue, identifierInput);
    const pin = nonEmpty(body.pin) ? body.pin : "";
    const mockSso = process.env.NODE_ENV !== "production"
      && (body.sso === true || body.provider === "campus-sso");
    if ((role === "student" || role === "staff") && !identifierPatterns[role].test(identifier)) {
      fail(response, 400, "INVALID_IDENTIFIER", role === "student"
        ? "Student index must match OK0000/00."
        : "Staff ID must match PUG-1042 or STF/2031.");
      return;
    }
    const user = context.store.state.users.find((candidate) =>
      candidate.role === role
      && (candidate.idNumber.toUpperCase() === identifier || candidate.id.toUpperCase() === identifier));
    if (!user || (!mockSso && !verifyCredential(user, pin))) {
      fail(response, 401, "INVALID_CREDENTIALS", "The account ID or PIN is not valid.");
      return;
    }
    ok(response, {
      token: signToken(user, context.jwtSecret),
      user: getPublicUser(user),
      authentication: mockSso ? "mock-sso" : "password",
    });
  });

  app.post("/api/auth/register", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const role = body.role;
    const idNumber = nonEmpty(body.identifier) ? normalizeAccountIdentifier(role, body.identifier) : "";
    const name = nonEmpty(body.name) ? body.name.trim().slice(0, 100) : "";
    const email = nonEmpty(body.email) ? body.email.trim().toLowerCase() : "";
    const pin = nonEmpty(body.pin) ? body.pin : "";
    if ((role !== "student" && role !== "staff")
      || !identifierPatterns[role].test(idNumber)
      || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || pin.length < 6 || pin.length > 128) {
      fail(response, 400, "VALIDATION_ERROR", "Provide a valid Student/Staff ID, name, email, and a PIN of at least 6 characters.");
      return;
    }
    if (context.store.state.users.some((user) =>
      user.idNumber.toUpperCase() === idNumber)) {
      fail(response, 409, "ACCOUNT_ID_EXISTS",
        `Student/Staff ID ${idNumber} is already registered. Sign in with your PIN or use Forgot PIN.`);
      return;
    }
    if (context.store.state.users.some((user) => user.email.toLowerCase() === email)) {
      fail(response, 409, "EMAIL_ALREADY_REGISTERED",
        "That email is already linked to another account. Use a different email or sign in.");
      return;
    }
    const salt = randomBytes(16).toString("hex");
    const user: User = {
      id: `user-${randomUUID()}`,
      role,
      name,
      email,
      phone: nonEmpty(body.phone) ? body.phone.trim().slice(0, 32) : "",
      idNumber,
      ...(context.store.state.buses[0] ? { assignedShuttleId: context.store.state.buses[0].id } : {}),
      assignedRouteId: context.store.state.routes[0]?.id ?? "",
      credentialSalt: salt,
      credentialHash: scryptSync(pin, salt, 64).toString("hex"),
      createdAt: new Date().toISOString(),
    };
    const template = context.store.state.profiles[0];
    if (!template) {
      fail(response, 500, "PROFILE_TEMPLATE_MISSING", "The account profile template is unavailable.");
      return;
    }
    const { assignedShuttleId: _templateShuttleId, ...templateWithoutShuttle } = template;
    const profile: Profile = {
      ...templateWithoutShuttle,
      userId: user.id,
      displayName: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      idNumber: user.idNumber,
      ...(user.assignedShuttleId ? { assignedShuttleId: user.assignedShuttleId } : {}),
      preferences: { ...template.preferences },
    };
    await persist(next, () => {
      context.store.state.users.push(user);
      context.store.state.profiles.push(profile);
    }, () => ok(response, {
      token: signToken(user, context.jwtSecret),
      user: getPublicUser(user),
      authentication: "password",
    }, 201));
  });

  app.post("/api/auth/guest", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const name = nonEmpty(body.name) ? body.name.trim().slice(0, 100) : "Campus Visitor";
    const email = nonEmpty(body.email) ? body.email.trim().toLowerCase()
      : `visitor-${randomUUID()}@guest.pug.example.edu.gh`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fail(response, 400, "VALIDATION_ERROR", "email must be valid.");
      return;
    }
    if (context.store.state.users.some((user) => user.email.toLowerCase() === email)) {
      fail(response, 409, "ACCOUNT_EXISTS", "That email is already associated with an account.");
      return;
    }
    const template = context.store.state.profiles[0];
    if (!template) {
      fail(response, 500, "PROFILE_TEMPLATE_MISSING", "The account profile template is unavailable.");
      return;
    }
    const user: User = {
      id: `visitor-${randomUUID()}`,
      role: "visitor",
      name,
      email,
      phone: "",
      idNumber: `VIS-${randomUUID().slice(0, 8).toUpperCase()}`,
      assignedRouteId: context.store.state.routes[0]?.id ?? "",
      credentialSalt: "",
      credentialHash: "",
      createdAt: new Date().toISOString(),
    };
    const profile: Profile = {
      ...template,
      userId: user.id,
      displayName: user.name,
      email: user.email,
      phone: "",
      role: "visitor",
      idNumber: user.idNumber,
      preferences: { ...template.preferences },
    };
    await persist(next, () => {
      context.store.state.users.push(user);
      context.store.state.profiles.push(profile);
    }, () => ok(response, {
      token: signToken(user, context.jwtSecret),
      user: getPublicUser(user),
      authentication: "guest",
    }, 201));
  });

  app.post("/api/auth/forgot-pin", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const identifier = nonEmpty(body.identifier) ? body.identifier.trim().toUpperCase() : "";
    const studentIdentifier = normalizeAccountIdentifier("student", identifier);
    const user = context.store.state.users.find((candidate) =>
      candidate.idNumber.toUpperCase() === identifier
      || candidate.idNumber.toUpperCase() === studentIdentifier
      || candidate.email.toUpperCase() === identifier);
    if (!user || user.role === "visitor") {
      ok(response, { accepted: true, message: "If the account exists, a Transport Office reset ticket has been created." }, 202);
      return;
    }
    const ticket = {
      id: `reset-${randomUUID()}`,
      userId: user.id,
      createdAt: new Date().toISOString(),
      status: "pending" as const,
    };
    await persist(next, () => { context.store.state.resetTickets.unshift(ticket); }, () =>
      ok(response, { accepted: true, message: "If the account exists, a Transport Office reset ticket has been created." }, 202));
  });

  app.post("/api/telemetry/ingest", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const vehicleId = nonEmpty(body.vehicleId) ? body.vehicleId : "";
    const bus = getBus(context.store.state, vehicleId);
    const suppliedKey = request.get("x-vehicle-key") ?? "";
    const suppliedHash = createHash("sha256").update(`${suppliedKey}:${vehicleId}`).digest();
    const expectedHash = bus ? Buffer.from(bus.vehicleKeyHash, "hex") : Buffer.alloc(0);
    if (!bus || expectedHash.length !== suppliedHash.length || !timingSafeEqual(expectedHash, suppliedHash)) {
      fail(response, 401, "INVALID_VEHICLE_KEY", "A valid vehicle key is required.");
      return;
    }
    const latitude = Number(body.lat);
    const longitude = Number(body.lng);
    const speedKph = Number(body.speed);
    const heading = body.heading === undefined ? null : Number(body.heading);
    const date = new Date(body.timestamp === undefined ? Date.now() : String(body.timestamp));
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
      || !Number.isFinite(longitude) || Math.abs(longitude) > 180
      || !Number.isFinite(speedKph) || speedKph < 0 || speedKph > 160
      || (heading !== null && (!Number.isFinite(heading) || heading < 0 || heading > 360))
      || Number.isNaN(date.getTime()) || Math.abs(Date.now() - date.getTime()) > 10 * 60_000) {
      fail(response, 400, "VALIDATION_ERROR", "GPS coordinates, speed, heading, or timestamp are invalid.");
      return;
    }
    const fix: TelemetryFix = {
      latitude, longitude, speedKph, heading, accuracyMeters: null, batteryLevel: null,
      timestamp: date.toISOString(),
    };
    const log = {
      id: `telemetry-${randomUUID()}`,
      shuttleId: bus.id,
      mode: "HARDWARE_TRACKER" as const,
      ...fix,
    };
    await persist(next, () => {
      bus.hardwareFix = fix;
      bus.networkType = "4G";
      bus.gpsBatteryPercent = null;
    }, () => {
      context.store.appendTelemetry([log]);
      ok(response, { accepted: true, telemetry: context.getTelemetry() }, 202);
    });
  });

  app.use("/api", (request: AuthenticatedRequest, response, next) => {
    const pathName = request.path;
    if (pathName === "/health" || pathName === "/auth/login" || pathName === "/auth/register"
      || pathName === "/auth/guest" || pathName === "/auth/forgot-pin"
      || pathName === "/telemetry/ingest" || pathName === "/gtfs-rt/vehicles"
      || pathName.startsWith("/public/share/")) {
      next();
      return;
    }
    const authorization = request.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const claims = verifyToken(token, context.jwtSecret);
    if (!claims || !getUser(context.store.state, claims.sub)) {
      fail(response, 401, "AUTH_REQUIRED", "A valid Bearer session token is required.");
      return;
    }
    request.auth = claims;
    if ((pathName.startsWith("/admin") || pathName === "/routes/reroute"
      || (pathName.startsWith("/shuttles/") && request.method === "PATCH")
      || (pathName === "/stops" && request.method !== "GET")
      || (pathName.startsWith("/stops/")
        && !(request.method === "GET" && /^\/stops\/[^/]+\/arrivals$/.test(pathName)))
      || pathName.endsWith("/simulation"))
      && claims.role !== "admin") {
      fail(response, 403, "FORBIDDEN", "Administrator access is required.");
      return;
    }
    if (pathName.startsWith("/driver/") && claims.role !== "driver" && claims.role !== "admin") {
      fail(response, 403, "FORBIDDEN", "Driver access is required.");
      return;
    }
    if (pathName.startsWith("/pickups")
      && claims.role !== "student" && claims.role !== "staff" && claims.role !== "driver" && claims.role !== "admin") {
      fail(response, 403, "FORBIDDEN", "A signed-in campus account is required for pickup requests.");
      return;
    }
    const body = record(request.body);
    const requestedUserId = typeof request.query.userId === "string" ? request.query.userId
      : nonEmpty(body?.userId) ? body.userId : undefined;
    if (claims.role !== "admin" && requestedUserId && requestedUserId !== claims.sub) {
      fail(response, 403, "FORBIDDEN", "You can only access your own account data.");
      return;
    }
    if (pathName.startsWith("/notifications/") || pathName.startsWith("/pickups/")) {
      const pathSegments = pathName.split("/");
      const id = pathName.startsWith("/pickups/") ? pathSegments[2] : pathSegments.pop();
      const notification = context.store.state.notifications.find((item) => item.id === id);
      const pickup = context.store.state.pickups.find((item) => item.id === id);
      if (notification && notification.userId !== claims.sub && claims.role !== "admin") {
        fail(response, 403, "FORBIDDEN", "You can only modify your own notifications.");
        return;
      }
      if (pickup && pickup.userId !== claims.sub && claims.role !== "admin") {
        fail(response, 403, "FORBIDDEN", "You can only modify your own pickup request.");
        return;
      }
    }
    next();
  });

  app.get("/api/admin/settings", (_request, response) => {
    ok(response, context.store.state.institution);
  });

  app.patch("/api/admin/settings", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const transportOffice = record(body.transportOffice) ?? {};
    const phone = typeof transportOffice.phone === "string" ? transportOffice.phone.trim() : undefined;
    if (phone !== undefined && phone !== "" && !/^\+[1-9]\d{7,14}$/.test(phone)) {
      fail(response, 400, "VALIDATION_ERROR", "Transport Office phone must use international format.");
      return;
    }
    await persist(next, () => {
      if (typeof transportOffice.name === "string" && transportOffice.name.trim()) {
        context.store.state.institution.transportOffice.name = transportOffice.name.trim();
      }
      if (typeof transportOffice.service === "string" && transportOffice.service.trim()) {
        context.store.state.institution.transportOffice.service = transportOffice.service.trim();
      }
      if (typeof transportOffice.officersOnDuty === "number" && transportOffice.officersOnDuty >= 0) {
        context.store.state.institution.transportOffice.officersOnDuty = Math.floor(transportOffice.officersOnDuty);
      }
      if (phone !== undefined) {
        if (phone) context.store.state.institution.transportOffice.phone = phone;
        else delete context.store.state.institution.transportOffice.phone;
      }
    }, () => ok(response, context.store.state.institution));
  });

  app.patch("/api/admin/users/:id/verify-id", async (request, response, next) => {
    const user = getUser(context.store.state, request.params.id);
    if (!user) {
      fail(response, 404, "USER_NOT_FOUND", "User was not found.");
      return;
    }
    const body = record(request.body) ?? {};
    if (body.status !== "verified" && body.status !== "rejected" && body.status !== "unverified") {
      fail(response, 400, "VALIDATION_ERROR", "status must be verified, rejected, or unverified.");
      return;
    }
    const nextStatus: "unverified" | "pending" | "verified" =
      body.status === "rejected" ? "unverified" : body.status;
    await persist(next, () => {
      user.idVerificationStatus = nextStatus;
      const profile = getProfile(context.store.state, user.id);
      if (profile) profile.idVerificationStatus = user.idVerificationStatus ?? "unverified";
    }, () => ok(response, { user: getPublicUser(user), idVerificationStatus: user.idVerificationStatus }));
  });

  app.get("/api/admin/reset-tickets", (_request, response) => {
    ok(response, context.store.state.resetTickets);
  });

  app.get("/api/admin/users", (_request, response) => {
    const users = context.store.state.users
      .slice()
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map((user) => ({
        ...getPublicUser(user),
        canDelete: !seededUserIds.has(user.id),
      }));
    ok(response, users);
  });

  app.delete("/api/admin/users/:id", async (request, response, next) => {
    const user = getUser(context.store.state, request.params.id);
    if (!user) {
      fail(response, 404, "USER_NOT_FOUND", "Account was not found.");
      return;
    }
    if (seededUserIds.has(user.id)) {
      fail(response, 403, "PROTECTED_ACCOUNT", "Seeded system accounts cannot be removed.");
      return;
    }
    await persist(next, () => {
      context.store.state.users = context.store.state.users.filter((item) => item.id !== user.id);
      context.store.state.profiles = context.store.state.profiles.filter((item) => item.userId !== user.id);
      context.store.state.notifications = context.store.state.notifications.filter((item) => item.userId !== user.id);
      context.store.state.pickups = context.store.state.pickups.filter((item) => item.userId !== user.id);
      context.store.state.resetTickets = context.store.state.resetTickets.filter((item) => item.userId !== user.id);
      context.store.state.pushTokens = context.store.state.pushTokens.filter((item) => item.userId !== user.id);
      context.store.state.crowdingReports = context.store.state.crowdingReports.filter((item) => item.userId !== user.id);
      context.store.state.ratings = context.store.state.ratings.filter((item) => item.userId !== user.id);
      context.store.state.supportTickets = context.store.state.supportTickets.filter((item) => item.userId !== user.id);
      context.store.state.shareTokens = context.store.state.shareTokens.filter((item) => item.userId !== user.id);
      for (const trip of context.store.state.trips) {
        trip.studentIds = trip.studentIds.filter((studentId) => studentId !== user.id);
      }
      context.store.state.trips = context.store.state.trips.filter((trip) =>
        trip.kind !== "rider" || trip.studentIds.length > 0);
    }, () => ok(response, { deleted: true, userId: user.id }));
  });

  app.post("/api/admin/reset-pin", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const ticketId = nonEmpty(body.ticketId) ? body.ticketId : "";
    const newPin = nonEmpty(body.newPin) ? body.newPin : "";
    const ticket = context.store.state.resetTickets.find((item) => item.id === ticketId && item.status === "pending");
    const user = ticket ? getUser(context.store.state, ticket.userId) : undefined;
    if (!ticket || !user || newPin.length < 6 || newPin.length > 128) {
      fail(response, 400, "VALIDATION_ERROR", "A pending reset ticket and a new PIN of at least 6 characters are required.");
      return;
    }
    const salt = randomBytes(16).toString("hex");
    await persist(next, () => {
      user.credentialSalt = salt;
      user.credentialHash = scryptSync(newPin, salt, 64).toString("hex");
      ticket.status = "approved";
      const reviewer = (request as AuthenticatedRequest).auth?.sub;
      if (reviewer) ticket.reviewedBy = reviewer;
      ticket.reviewedAt = new Date().toISOString();
    }, () => ok(response, { ticket, userId: user.id }));
  });

  app.post("/api/push/register", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const tokenValue = nonEmpty(body.expoPushToken) ? body.expoPushToken.trim() : "";
    const platform = body.platform;
    const deviceName = nonEmpty(body.deviceName) ? body.deviceName.trim().slice(0, 100) : "Unknown device";
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]\s]+\]$/.test(tokenValue)
      || (platform !== "ios" && platform !== "android")) {
      fail(response, 400, "VALIDATION_ERROR", "A valid Expo push token and ios/android platform are required.");
      return;
    }
    const auth = (request as AuthenticatedRequest).auth;
    if (!auth) {
      fail(response, 401, "AUTH_REQUIRED", "A valid Bearer session token is required.");
      return;
    }
    const current = context.store.state.pushTokens.find((item) =>
      item.userId === auth.sub && item.expoPushToken === tokenValue);
    const now = new Date().toISOString();
    const token: PushToken = current ?? {
      id: `push-${randomUUID()}`,
      userId: auth.sub,
      expoPushToken: tokenValue,
      platform,
      deviceName,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    await persist(next, () => {
      for (const previous of context.store.state.pushTokens) {
        if (previous.expoPushToken === tokenValue && previous.userId !== auth.sub) {
          previous.enabled = false;
          previous.updatedAt = now;
        }
      }
      token.platform = platform;
      token.deviceName = deviceName;
      token.enabled = true;
      token.updatedAt = now;
      if (!current) context.store.state.pushTokens.push(token);
    }, () => ok(response, { registered: true, platform }, current ? 200 : 201));
  });

  app.delete("/api/push/register", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    if (!auth) {
      fail(response, 401, "AUTH_REQUIRED", "A valid Bearer session token is required.");
      return;
    }
    const body = record(request.body) ?? {};
    const tokenValue = nonEmpty(body.expoPushToken) ? body.expoPushToken.trim() : undefined;
    const matches = context.store.state.pushTokens.filter((item) =>
      item.userId === auth.sub && item.enabled
      && (!tokenValue || item.expoPushToken === tokenValue));
    if (matches.length === 0) {
      ok(response, { disabled: 0 });
      return;
    }
    const now = new Date().toISOString();
    await persist(next, () => {
      for (const token of matches) {
        token.enabled = false;
        token.updatedAt = now;
      }
    }, () => ok(response, { disabled: matches.length }));
  });

  app.post("/api/admin/push-test", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const body = record(request.body) ?? {};
    const targetUserId = nonEmpty(body.targetUserId) ? body.targetUserId : auth?.sub ?? "";
    const target = getUser(context.store.state, targetUserId);
    const profile = getProfile(context.store.state, targetUserId);
    if (!target || !profile) {
      fail(response, 404, "USER_NOT_FOUND", "The push test recipient was not found.");
      return;
    }
    const messages: PushMessage[] = context.store.state.pushTokens
      .filter((token) => token.userId === targetUserId && token.enabled)
      .map((token) => ({
        to: token.expoPushToken,
        title: "PUG SHUTTLE test alert",
        body: "Remote push delivery is configured for this device.",
        sound: "default",
        priority: "high",
        channelId: "shuttle-alerts",
        data: {
          route: "/notifications",
          shuttleId: profile.assignedShuttleId ?? "",
          stopId: profile.preferredStopId,
        },
      }));
    const delivery = await context.dispatchPushMessages(messages);
    ok(response, {
      targetUserId,
      ...delivery,
      disabledTokens: delivery.disabledTokens.length,
    });
  });

  app.patch("/api/shuttles/:id/simulation", async (request, response, next) => {
    const bus = getBus(context.store.state, request.params.id ?? "");
    const enabled = record(request.body)?.enabled;
    if (!bus) {
      fail(response, 404, "SHUTTLE_NOT_FOUND", "Shuttle was not found.");
      return;
    }
    if (typeof enabled !== "boolean") {
      fail(response, 400, "VALIDATION_ERROR", "enabled must be a boolean.");
      return;
    }
    if (enabled && getShift(context.store.state, bus.driverId)?.active) {
      fail(response, 409, "ACTIVE_SHIFT", "Simulation cannot be enabled while a driver shift is active.");
      return;
    }
    await persist(next, () => { bus.simulationEnabled = enabled; }, () =>
      ok(response, { shuttleId: bus.id, simulationEnabled: bus.simulationEnabled }));
  });

  app.post("/api/stops", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const name = nonEmpty(body.name) ? body.name.trim() : "";
    const landmark = nonEmpty(body.landmark) ? body.landmark.trim() : "";
    const routeOrder = body.routeOrder;
    if (!name || name.length > 120 || !landmark || landmark.length > 160
      || !isValidCoordinate(body.latitude, body.longitude)
      || typeof routeOrder !== "number" || !Number.isInteger(routeOrder) || routeOrder < 0) {
      fail(response, 400, "VALIDATION_ERROR", "name, landmark, valid coordinates, and a non-negative integer routeOrder are required.");
      return;
    }
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const routeId = nonEmpty(body.routeId) ? body.routeId : context.store.state.routes[0]?.id;
    const route = context.store.state.routes.find((item) => item.id === routeId);
    if (!route) {
      fail(response, 404, "ROUTE_NOT_FOUND", "Route was not found.");
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    const suffix = randomUUID().slice(0, 8);
    const nodeId = `junction-${slug}-${suffix}`;
    const stop: Stop = {
      id: `stop-${slug}-${suffix}`,
      name,
      landmark,
      address: landmark,
      coordinateStatus: "surveyed",
      nodeId,
      order: Math.min(routeOrder, route.stopIds.length),
      latitude,
      longitude,
      geofenceRadiusMeters: 45,
    };
    const mapX = (longitude + 0.7446) * 111_320 * Math.cos(latitude * Math.PI / 180);
    const mapY = (6.6763 - latitude) * 111_320;
    await persist(next, () => {
      context.store.state.stops.push(stop);
      context.store.state.graph.nodes.push({ id: nodeId, name, latitude: stop.latitude, longitude: stop.longitude, mapX, mapY });
      const nearestNodes = context.store.state.graph.nodes
        .filter((node) => node.id !== nodeId)
        .sort((left, right) => haversineMeters(stop, left) - haversineMeters(stop, right))
        .slice(0, 2);
      for (const neighbor of nearestNodes) {
        context.store.state.graph.edges.push({
          id: `${nodeId}-${neighbor.id}`,
          a: nodeId,
          b: neighbor.id,
          distanceKm: Number((haversineMeters(stop, neighbor) / 1000 * 1.15).toFixed(3)),
          condition: "normal",
        });
      }
      route.stopIds.splice(stop.order, 0, stop.id);
      updateRouteStopOrder(context.store.state, route);
      rebuildRouteGeometry(context.store.state);
    }, () => ok(response, stop, 201));
  });

  app.patch("/api/stops/:id", async (request, response, next) => {
    const stop = context.store.state.stops.find((item) => item.id === request.params.id);
    const body = record(request.body) ?? {};
    if (!stop) {
      fail(response, 404, "STOP_NOT_FOUND", "Stop was not found.");
      return;
    }
    const coordinateChanged = body.latitude !== undefined || body.longitude !== undefined;
    const latitude = body.latitude;
    const longitude = body.longitude;
    if (coordinateChanged && !isValidCoordinate(latitude, longitude)) {
      fail(response, 400, "VALIDATION_ERROR", "Latitude and longitude must be valid coordinates.");
      return;
    }
    const name = body.name === undefined ? stop.name : nonEmpty(body.name) ? body.name.trim() : "";
    const landmark = body.landmark === undefined ? stop.landmark : nonEmpty(body.landmark) ? body.landmark.trim() : "";
    if (!name || name.length > 120 || !landmark || landmark.length > 160) {
      fail(response, 400, "VALIDATION_ERROR", "Stop name and landmark must be non-empty and within their length limits.");
      return;
    }
    if (body.routeOrder !== undefined
      && (typeof body.routeOrder !== "number" || !Number.isInteger(body.routeOrder) || body.routeOrder < 0)) {
      fail(response, 400, "VALIDATION_ERROR", "routeOrder must be a non-negative integer.");
      return;
    }
    await persist(next, () => {
      stop.name = name;
      stop.landmark = landmark;
      stop.address = landmark;
      if (coordinateChanged) {
        stop.latitude = Number(latitude);
        stop.longitude = Number(longitude);
        stop.coordinateStatus = "surveyed";
      }
      const node = context.store.state.graph.nodes.find((item) => item.id === stop.nodeId);
      if (node) {
        node.name = name;
        node.latitude = stop.latitude;
        node.longitude = stop.longitude;
      }
      if (typeof body.routeOrder === "number") {
        const route = context.store.state.routes.find((item) => item.stopIds.includes(stop.id));
        if (route) {
          route.stopIds = route.stopIds.filter((stopId) => stopId !== stop.id);
          route.stopIds.splice(Math.min(body.routeOrder, route.stopIds.length), 0, stop.id);
          updateRouteStopOrder(context.store.state, route);
        }
      }
      rebuildRouteGeometry(context.store.state);
    }, () => ok(response, stop));
  });

  app.delete("/api/stops/:id", async (request, response, next) => {
    const stop = context.store.state.stops.find((item) => item.id === request.params.id);
    if (!stop) {
      fail(response, 404, "STOP_NOT_FOUND", "Stop was not found.");
      return;
    }
    const route = context.store.state.routes.find((item) => item.stopIds.includes(stop.id));
    if (route && (route.originNodeId === stop.nodeId || route.destinationNodeId === stop.nodeId)) {
      fail(response, 409, "TERMINAL_STOP", "A route's origin or destination stop cannot be removed.");
      return;
    }
    if (context.store.state.pickups.some((pickup) => pickup.stopId === stop.id
      && (pickup.status === "waiting" || pickup.status === "arrived"))) {
      fail(response, 409, "ACTIVE_PICKUPS", "Resolve active pickup requests before removing this stop.");
      return;
    }
    await persist(next, () => {
      context.store.state.stops = context.store.state.stops.filter((item) => item.id !== stop.id);
      context.store.state.graph.nodes = context.store.state.graph.nodes.filter((node) => node.id !== stop.nodeId);
      context.store.state.graph.edges = context.store.state.graph.edges.filter((edge) =>
        edge.a !== stop.nodeId && edge.b !== stop.nodeId);
      for (const currentRoute of context.store.state.routes) {
        currentRoute.stopIds = currentRoute.stopIds.filter((stopId) => stopId !== stop.id);
        updateRouteStopOrder(context.store.state, currentRoute);
      }
      for (const profile of context.store.state.profiles) {
        if (profile.preferredStopId === stop.id) {
          profile.preferredStopId = context.store.state.routes[0]?.stopIds[0] ?? "";
        }
      }
      rebuildRouteGeometry(context.store.state);
    }, () => ok(response, { deleted: true, stopId: stop.id }));
  });

  app.get("/api/routes", async (_request, response) => {
    const routes = await Promise.all(context.store.state.routes.map(async (route) => ({
      ...route,
      polyline: await snapRouteWithFallback(route.polyline),
    })));
    ok(response, routes);
  });

  app.get("/api/route-graph", (_request, response) => {
    ok(response, context.store.state.graph);
  });

  app.get("/api/routes/optimize", (request, response) => {
    const origin = typeof request.query.origin === "string" ? request.query.origin.trim() : "";
    const destination = typeof request.query.destination === "string" ? request.query.destination.trim() : "";
    const avoidValue = request.query.avoidBlocked;
    const viaValue = typeof request.query.via === "string" ? request.query.via.trim() : "";
    if (!origin || !destination) {
      fail(response, 400, "VALIDATION_ERROR", "origin and destination are required.");
      return;
    }
    if (avoidValue !== undefined && avoidValue !== "true" && avoidValue !== "false") {
      fail(response, 400, "VALIDATION_ERROR", "avoidBlocked must be true or false.");
      return;
    }
    const nodeFor = (value: string) => context.store.state.graph.nodes.find((node) =>
      node.id.toLowerCase() === value.toLowerCase()
      || node.name.toLowerCase() === value.toLowerCase());
    const start = nodeFor(origin);
    const end = nodeFor(destination);
    if (!start || !end) {
      fail(response, 404, "ROUTE_NODE_NOT_FOUND", "origin or destination was not found in the Okwahu campus graph.");
      return;
    }
    if (start.id === end.id) {
      fail(response, 400, "VALIDATION_ERROR", "origin and destination must be different.");
      return;
    }
    const via = viaValue ? nodeFor(viaValue) : undefined;
    if (viaValue && !via) {
      fail(response, 404, "ROUTE_NODE_NOT_FOUND", "via was not found in the Okwahu campus graph.");
      return;
    }
    const avoidBlocked = avoidValue !== "false";
    const result = via
      ? (() => {
        const first = optimizeRoute(context.store.state.graph, start.id, via.id, [], avoidBlocked);
        const second = optimizeRoute(context.store.state.graph, via.id, end.id, [], avoidBlocked);
        if (!first || !second) return { recommended: null, alternative: null };
        return {
          recommended: {
            pathNodeIds: [...first.pathNodeIds, ...second.pathNodeIds.slice(1)],
            path: [...first.path, ...second.path.slice(1)],
            distanceKm: first.distanceKm + second.distanceKm,
            cost: first.cost + second.cost,
            etaMinutes: first.etaMinutes + second.etaMinutes,
            steps: [...first.steps, ...second.steps.slice(1)],
          },
          alternative: null,
        };
      })()
      : optimizeWithAlternative(context.store.state.graph, start.id, end.id, avoidBlocked);
    ok(response, { origin: start, destination: end, ...result });
  });

  app.post("/api/routes/reroute", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const edgeId = nonEmpty(body.edgeId) ? body.edgeId : "junction-b-admin-block";
    const condition = body.condition;
    if (condition !== "normal" && condition !== "congested" && condition !== "blocked") {
      fail(response, 400, "VALIDATION_ERROR", "condition must be normal, congested, or blocked.");
      return;
    }
    const edge = context.store.state.graph.edges.find((item) => item.id === edgeId);
    if (!edge) {
      fail(response, 404, "ROAD_NOT_FOUND", "Road edge was not found.");
      return;
    }
    const route = context.store.state.routes[0]!;
    let routeResult = optimizeRoute(
      context.store.state.graph,
      route.originNodeId,
      route.destinationNodeId,
    );
    if (!routeResult) {
      fail(response, 409, "NO_OPEN_ROUTE", "No open route connects University Hostel and Main Campus.");
      return;
    }
    let routeNotifications: Notification[] = [];
    const recipients = context.store.state.users.filter((user) => user.role === "student" || user.role === "staff");
    await persist(next, () => {
      edge.condition = condition as RoadCondition;
      routeResult = optimizeRoute(
        context.store.state.graph,
        route.originNodeId,
        route.destinationNodeId,
      );
      route.activePathNodeIds = routeResult?.pathNodeIds ?? [];
      route.polyline = routeResult
        ? graphPathCoordinates(context.store.state.graph, routeResult.pathNodeIds)
        : [];
      routeNotifications = recipients.map((user) => ({
          id: `notification-${randomUUID()}`,
          userId: user.id,
          category: "route",
          title: "Campus route updated",
          message: routeResult
            ? `PUG 01 route: ${routeResult.path.join(" → ")} (${routeResult.distanceKm.toFixed(1)} km).`
            : "No open shuttle route is available. Contact the Transport Office.",
          createdAt: new Date().toISOString(),
          read: false,
        }));
      context.store.state.notifications.unshift(...routeNotifications);
    }, () => {
      for (const notification of routeNotifications) context.publishNotification(notification);
      ok(response, {
        edge,
        route: routeResult,
        notifications: routeNotifications,
        telemetry: context.getTelemetry(),
      });
    });
  });

  app.post("/api/admin/alerts", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const title = nonEmpty(body.title) ? body.title.trim().slice(0, 100) : "Campus shuttle service alert";
    const message = nonEmpty(body.message) ? body.message.trim().slice(0, 500) : "";
    if (!message) {
      fail(response, 400, "VALIDATION_ERROR", "message is required.");
      return;
    }
    const notices: Notification[] = context.store.state.users
      .filter((user) => user.role === "student" || user.role === "staff")
      .map((user) => ({
        id: `notification-${randomUUID()}`,
        userId: user.id,
        category: "schedule",
        title,
        message,
        createdAt: new Date().toISOString(),
        read: false,
      }));
    await persist(next, () => {
      context.store.state.notifications.unshift(...notices);
    }, () => {
      for (const notification of notices) context.publishNotification(notification);
      ok(response, { sent: notices.length, notifications: notices }, 201);
    });
  });

  app.get("/api/stops", (request, response) => {
    const routeId = typeof request.query.routeId === "string" ? request.query.routeId : undefined;
    if (routeId && !context.store.state.routes.some((route) => route.id === routeId)) {
      fail(response, 404, "ROUTE_NOT_FOUND", "Route was not found.");
      return;
    }
    const telemetry = context.getTelemetry();
    const stops = context.store.state.stops.map((stop) => ({
      ...stop,
      waitingCount: getWaitingCount(context.store.state, stop.id),
      shuttles: telemetry.buses.map((bus) => ({
        shuttleId: bus.busId,
        etaMinutes: bus.stops.find((item) => item.stopId === stop.id)?.etaMinutes ?? null,
        seatsOccupied: bus.seatsOccupied,
        totalSeats: bus.totalSeats,
        loadStatus: bus.loadStatus,
        status: bus.status,
      })),
    }));
    ok(response, stops);
  });

  app.get("/api/stops/:id/arrivals", (request, response) => {
    const stop = context.store.state.stops.find((item) => item.id === request.params.id);
    if (!stop) {
      fail(response, 404, "STOP_NOT_FOUND", "Stop was not found.");
      return;
    }
    const result = getStopArrivals(context.store.state, context.getTelemetry(), stop.id);
    ok(response, {
      stopId: stop.id,
      scheduleTimeZone: "Africa/Accra",
      arrivals: result.arrivals.map((arrival) => ({
        ...arrival,
        lastBusWarning: result.lastBusWarning,
      })),
      lastBusWarning: result.lastBusWarning,
    });
  });

  app.get("/api/shuttles", (_request, response) => {
    ok(response, context.getTelemetry());
  });

  app.get("/api/gtfs-rt/vehicles", (_request, response) => {
    const telemetry = context.getTelemetry();
    response.json({
      header: {
        gtfsRealtimeVersion: "2.0",
        incrementality: "FULL_DATASET",
        timestamp: Math.floor(Date.now() / 1000),
      },
      entity: telemetry.buses.map((bus) => ({
        id: bus.busId,
        vehicle: {
          trip: {
            tripId: `${bus.busId}-${telemetry.timestamp.slice(0, 10)}`,
            routeId: bus.routeId,
            directionId: bus.direction === "hostel_to_campus" ? 0 : 1,
          },
          vehicle: { id: bus.busId, label: bus.busId },
          position: {
            latitude: bus.latitude,
            longitude: bus.longitude,
            bearing: bus.heading ?? 0,
            speed: bus.speedKph / 3.6,
          },
          currentStatus: bus.tripState === "moving" ? "IN_TRANSIT_TO" : "STOPPED_AT",
          timestamp: Math.floor(new Date(bus.updatedAt).getTime() / 1000),
          occupancyStatus: bus.loadStatus === "Light"
            ? "MANY_SEATS_AVAILABLE"
            : bus.loadStatus === "Moderate" ? "FEW_SEATS_AVAILABLE" : "FULL",
        },
      })),
    });
  });

  app.patch("/api/shuttles/:id", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const bus = getBus(context.store.state, request.params.id ?? "");
    if (!bus) {
      fail(response, 404, "SHUTTLE_NOT_FOUND", "Shuttle was not found.");
      return;
    }
    const status = body.status;
    if (status !== undefined && status !== "active" && status !== "standby" && status !== "offline") {
      fail(response, 400, "VALIDATION_ERROR", "status must be active, standby, or offline.");
      return;
    }
    const totalSeats = body.totalSeats === undefined ? bus.totalSeats : Number(body.totalSeats);
    const seatsOccupied = body.seatsOccupied === undefined ? bus.seatsOccupied : Number(body.seatsOccupied);
    if (!Number.isInteger(totalSeats) || totalSeats < 1 || totalSeats > 100) {
      fail(response, 400, "VALIDATION_ERROR", "totalSeats must be an integer between 1 and 100.");
      return;
    }
    if (!Number.isInteger(seatsOccupied) || seatsOccupied < 0 || seatsOccupied > totalSeats) {
      fail(response, 400, "VALIDATION_ERROR", "seatsOccupied must be within shuttle capacity.");
      return;
    }
    const shift = getShift(context.store.state, bus.driverId);
    if (shift?.active && status !== undefined && status !== "active") {
      fail(response, 409, "ACTIVE_SHIFT", "End the driver's active shift before taking this shuttle out of service.");
      return;
    }
    await persist(next, () => {
      if (status) bus.status = status;
      bus.totalSeats = totalSeats;
      bus.seatsOccupied = seatsOccupied;
      if (shift) shift.seatsOccupied = seatsOccupied;
    }, () => ok(response, { shuttle: bus, telemetry: context.getTelemetry() }));
  });

  app.get("/api/shuttles/:id", (request, response) => {
    const shuttle = context.getTelemetry().buses.find((bus) => bus.busId === request.params.id);
    if (!shuttle) {
      fail(response, 404, "SHUTTLE_NOT_FOUND", "Shuttle was not found.");
      return;
    }
    ok(response, shuttle);
  });

  app.get("/api/trips", (request, response) => {
    const rangeValue = typeof request.query.range === "string" ? request.query.range : "all";
    if (!["all", "week", "month"].includes(rangeValue)) {
      fail(response, 400, "VALIDATION_ERROR", "range must be all, week, or month.");
      return;
    }
    const range = rangeValue as TripRange;
    const auth = (request as AuthenticatedRequest).auth;
    const scope = typeof request.query.scope === "string" ? request.query.scope : "my";
    if (scope !== "my" && scope !== "campus") {
      fail(response, 400, "VALIDATION_ERROR", "scope must be my or campus.");
      return;
    }
    const userId = typeof request.query.userId === "string" ? request.query.userId
      : auth?.role === "admin" ? undefined : auth?.sub;
    const today = new Date().toISOString().slice(0, 10);
    const rangeStart = new Date(`${today}T00:00:00.000Z`);
    if (range === "week") rangeStart.setUTCDate(rangeStart.getUTCDate() - 6);
    if (range === "month") rangeStart.setUTCDate(rangeStart.getUTCDate() - 29);
    const startDate = range === "all" ? undefined : rangeStart.toISOString().slice(0, 10);
    const matchingTrips = context.store.state.trips.filter((trip) => scope === "campus"
      ? trip.kind === "campus_run" && trip.status === "completed" && trip.date === today
      : trip.kind !== "campus_run"
        && (!userId || trip.studentIds.includes(userId) || trip.driverId === userId)
        && (!startDate || trip.date >= startDate)
        && trip.date <= today);
    const trips = scope === "campus"
      ? matchingTrips.map((trip) => ({ ...trip, studentIds: [] }))
      : matchingTrips;
    const completedTrips = trips.filter((trip) => trip.status === "completed");
    const averageDurationMinutes = completedTrips.length
      ? Math.round(completedTrips.reduce((total, trip) => total + trip.durationMinutes, 0) / completedTrips.length)
      : 0;
    ok(response, { trips, totalTrips: trips.length, averageDurationMinutes });
  });

  app.get("/api/ratings", (request, response) => {
    const auth = (request as AuthenticatedRequest).auth;
    const shuttleId = typeof request.query.shuttleId === "string" ? request.query.shuttleId : undefined;
    const ratings = context.store.state.ratings.filter((rating) =>
      (!shuttleId || rating.shuttleId === shuttleId)
      && (auth?.role === "admin" || rating.userId === auth?.sub));
    const summaries = context.store.state.buses.map((bus) => ({
      shuttleId: bus.id,
      ...getRatingSummary(context.store.state, bus.id),
    }));
    ok(response, { ratings, summaries });
  });

  app.post("/api/ratings", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const body = record(request.body) ?? {};
    const tripId = nonEmpty(body.tripId) ? body.tripId : "";
    const stars = Number(body.stars);
    const allowedTags = ["On Time", "Safe Driving", "Clean", "Crowded"] as const;
    const tags = Array.isArray(body.tags) ? body.tags : [];
    const comment = typeof body.comment === "string" ? body.comment.trim() : "";
    if (!auth || (auth.role !== "student" && auth.role !== "staff")
      || !Number.isInteger(stars) || stars < 1 || stars > 5
      || tags.some((tag) => typeof tag !== "string" || !allowedTags.includes(tag as typeof allowedTags[number]))
      || (body.comment !== undefined && typeof body.comment !== "string")
      || comment.length > 300) {
      fail(response, 400, "VALIDATION_ERROR", "A completed trip, a 1–5 star rating, and valid feedback tags are required.");
      return;
    }
    const trip = context.store.state.trips.find((item) =>
      item.id === tripId && item.status === "completed" && item.kind === "rider" && item.studentIds.includes(auth.sub));
    if (!trip) {
      fail(response, 404, "TRIP_NOT_FOUND", "Only your completed shuttle trips can be rated.");
      return;
    }
    if (context.store.state.ratings.some((rating) => rating.tripId === trip.id && rating.userId === auth.sub)) {
      fail(response, 409, "TRIP_ALREADY_RATED", "You have already rated this trip.");
      return;
    }
    const rating: ShuttleRating = {
      id: `rating-${randomUUID()}`,
      userId: auth.sub,
      shuttleId: trip.shuttleId,
      tripId: trip.id,
      stars,
      tags: tags as ShuttleRating["tags"],
      ...(comment ? { comment } : {}),
      createdAt: new Date().toISOString(),
    };
    await persist(next, () => { context.store.state.ratings.unshift(rating); }, () =>
      ok(response, { rating, ...getRatingSummary(context.store.state, trip.shuttleId) }, 201));
  });

  app.post("/api/shuttles/:id/crowding", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const body = record(request.body) ?? {};
    const level = body.level;
    const shuttle = context.store.state.buses.find((bus) => bus.id === request.params.id);
    if (!auth || (auth.role !== "student" && auth.role !== "staff")) {
      fail(response, 403, "FORBIDDEN", "Student or Staff access is required to report shuttle crowding.");
      return;
    }
    if (!shuttle || (level !== "Light" && level !== "Moderate" && level !== "Full")) {
      fail(response, 400, "VALIDATION_ERROR", "Choose a shuttle and a Light, Moderate, or Full crowding level.");
      return;
    }
    const lastReport = context.store.state.crowdingReports.find((report) =>
      report.userId === auth.sub && report.shuttleId === shuttle.id);
    if (lastReport && Date.now() - new Date(lastReport.createdAt).getTime() < 120_000) {
      fail(response, 429, "CROWDING_RATE_LIMIT", "You can report crowding for this shuttle once every 2 minutes.");
      return;
    }
    const report: CrowdingReport = {
      id: `crowding-${randomUUID()}`,
      userId: auth.sub,
      shuttleId: shuttle.id,
      level,
      createdAt: new Date().toISOString(),
    };
    await persist(next, () => { context.store.state.crowdingReports.unshift(report); }, () =>
      ok(response, { report, telemetry: context.getTelemetry() }, 201));
  });

  app.post("/api/support/tickets", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const body = record(request.body) ?? {};
    const category = body.category;
    const description = nonEmpty(body.description) ? body.description.trim() : "";
    if (!auth || (auth.role !== "student" && auth.role !== "staff")
      || !isSupportCategory(category)
      || !description || description.length > 500) {
      fail(response, 400, "VALIDATION_ERROR", "Students and Staff must provide a lost-item or service-issue description up to 500 characters.");
      return;
    }
    const ticket: SupportTicket = {
      id: `support-${randomUUID()}`,
      userId: auth.sub,
      category,
      description,
      createdAt: new Date().toISOString(),
      status: "open",
    };
    await persist(next, () => { context.store.state.supportTickets.unshift(ticket); }, () =>
      ok(response, ticket, 201));
  });

  app.get("/api/admin/support/tickets", (_request, response) => {
    const tickets = context.store.state.supportTickets.map((ticket) => {
      const user = getUser(context.store.state, ticket.userId);
      return { ...ticket, userName: user?.name ?? "Removed account", idNumber: user?.idNumber ?? "" };
    });
    ok(response, tickets);
  });

  app.get("/api/admin/analytics", (_request, response) => {
    const demand = new Map<string, AdminAnalytics["demandByStopHour"][number]>();
    for (const pickup of context.store.state.pickups) {
      const requestedAt = new Date(pickup.requestedAt);
      if (!Number.isFinite(requestedAt.getTime())) continue;
      const hour = Number(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Accra",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(requestedAt));
      const stop = context.store.state.stops.find((item) => item.id === pickup.stopId);
      const stopName = stop?.name ?? "Removed stop";
      const key = `${pickup.stopId}:${hour}`;
      const current = demand.get(key);
      demand.set(key, current
        ? { ...current, count: current.count + 1 }
        : { stopId: pickup.stopId, stopName, hour, count: 1 });
    }
    const waits = context.store.state.pickups.flatMap((pickup) => {
      if (!pickup.boardedAt) return [];
      const requested = Date.parse(pickup.requestedAt);
      const boarded = Date.parse(pickup.boardedAt);
      return Number.isFinite(requested) && Number.isFinite(boarded) && boarded >= requested
        ? [(boarded - requested) / 60_000]
        : [];
    });
    const ratings = context.store.state.ratings;
    const reportCategories: SupportTicket["category"][] = [
      "bus_late", "overcrowded", "driver_issue", "lost_item", "other",
    ];
    const analytics: AdminAnalytics = {
      demandByStopHour: [...demand.values()].sort((left, right) =>
        right.count - left.count || left.stopName.localeCompare(right.stopName) || left.hour - right.hour),
      averageWaitMinutes: waits.length
        ? Math.round(waits.reduce((total, wait) => total + wait, 0) / waits.length)
        : null,
      averageRating: ratings.length
        ? Number((ratings.reduce((total, rating) => total + rating.stars, 0) / ratings.length).toFixed(1))
        : null,
      ratingCount: ratings.length,
      reportsByCategory: reportCategories.map((category) => ({
        category,
        count: context.store.state.supportTickets.filter((ticket) => ticket.category === category).length,
      })),
      totalReports: context.store.state.supportTickets.length,
      generatedAt: new Date().toISOString(),
    };
    ok(response, analytics);
  });

  app.patch("/api/admin/support/tickets/:id", async (request, response, next) => {
    const ticket = context.store.state.supportTickets.find((item) => item.id === request.params.id);
    const status = record(request.body)?.status;
    if (!ticket) {
      fail(response, 404, "TICKET_NOT_FOUND", "Support ticket was not found.");
      return;
    }
    if (status !== "open" && status !== "resolved") {
      fail(response, 400, "VALIDATION_ERROR", "status must be open or resolved.");
      return;
    }
    await persist(next, () => { ticket.status = status; }, () => {
      const user = getUser(context.store.state, ticket.userId);
      ok(response, { ...ticket, userName: user?.name ?? "Removed account", idNumber: user?.idNumber ?? "" });
    });
  });

  app.post("/api/trips/share", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    if (!auth || (auth.role !== "student" && auth.role !== "staff")) {
      fail(response, 403, "FORBIDDEN", "Student or Staff access is required to share a ride.");
      return;
    }
    const trip = context.store.state.trips.find((item) =>
      item.kind === "rider" && item.status === "in_progress" && item.studentIds.includes(auth.sub));
    if (!trip) {
      fail(response, 409, "NO_ACTIVE_RIDE", "Board a shuttle before sharing live ride progress.");
      return;
    }
    const now = new Date();
    const shareToken: ShareToken = {
      token: randomBytes(32).toString("base64url"),
      userId: auth.sub,
      shuttleId: trip.shuttleId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 2 * 60 * 60_000).toISOString(),
    };
    await persist(next, () => { context.store.state.shareTokens.unshift(shareToken); }, () =>
      ok(response, { token: shareToken.token, expiresAt: shareToken.expiresAt }, 201));
  });

  app.get("/api/public/share/:token", (request, response) => {
    const shareToken = context.store.state.shareTokens.find((item) => item.token === request.params.token);
    if (!shareToken || new Date(shareToken.expiresAt).getTime() <= Date.now()) {
      fail(response, 410, "SHARE_LINK_EXPIRED", "This ride link has expired.");
      return;
    }
    const activeTrip = context.store.state.trips.find((trip) =>
      trip.kind === "rider" && trip.status === "in_progress"
      && trip.shuttleId === shareToken.shuttleId && trip.studentIds.includes(shareToken.userId));
    if (!activeTrip) {
      fail(response, 410, "RIDE_ENDED", "This shuttle ride has ended.");
      return;
    }
    const bus = context.getTelemetry().buses.find((item) => item.busId === shareToken.shuttleId);
    if (!bus) {
      fail(response, 404, "SHUTTLE_NOT_FOUND", "The shared shuttle is no longer available.");
      return;
    }
    const totalRouteKm = routeDistance(context.store.state, bus.activePathNodeIds);
    const routeProgress = totalRouteKm > 0
      ? Math.max(0, Math.min(1, 1 - bus.distanceRemainingKm / totalRouteKm))
      : 0;
    ok(response, {
      shuttleId: bus.busId,
      routeName: bus.routeName,
      direction: bus.direction,
      latitude: bus.latitude,
      longitude: bus.longitude,
      nextStop: context.store.state.stops.find((stop) => stop.id === bus.nextStopId)?.name ?? null,
      etaMinutes: bus.etaMinutes,
      distanceRemainingKm: bus.distanceRemainingKm,
      routeProgress,
      updatedAt: bus.updatedAt,
      expiresAt: shareToken.expiresAt,
    });
  });

  app.get("/api/notifications", (request, response) => {
    const userId = typeof request.query.userId === "string"
      ? request.query.userId
      : (request as AuthenticatedRequest).auth?.sub ?? "";
    if (!getUser(context.store.state, userId)) {
      fail(response, 404, "USER_NOT_FOUND", "User was not found.");
      return;
    }
    ok(response, context.store.state.notifications.filter((notice) => notice.userId === userId));
  });

  app.patch("/api/notifications/read-all", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const userId = nonEmpty(body.userId) ? body.userId : (request as AuthenticatedRequest).auth?.sub ?? "";
    if (!getUser(context.store.state, userId)) {
      fail(response, 404, "USER_NOT_FOUND", "User was not found.");
      return;
    }
    const notices = context.store.state.notifications.filter((notice) => notice.userId === userId);
    await persist(next, () => {
      for (const notice of notices) notice.read = true;
    }, () => ok(response, { updated: notices.length }));
  });

  app.patch("/api/notifications/:id/read", async (request, response, next) => {
    const notice = context.store.state.notifications.find((item) => item.id === request.params.id);
    if (!notice) {
      fail(response, 404, "NOTIFICATION_NOT_FOUND", "Notification was not found.");
      return;
    }
    await persist(next, () => { notice.read = true; }, () => ok(response, notice));
  });

  app.delete("/api/notifications/:id", async (request, response, next) => {
    const index = context.store.state.notifications.findIndex((item) => item.id === request.params.id);
    if (index < 0) {
      fail(response, 404, "NOTIFICATION_NOT_FOUND", "Notification was not found.");
      return;
    }
    let removed: Notification | undefined;
    await persist(next, () => {
      removed = context.store.state.notifications.splice(index, 1)[0];
    }, () => {
      if (removed) ok(response, removed);
    });
  });

  app.get("/api/profile", (request, response) => {
    const userId = typeof request.query.userId === "string"
      ? request.query.userId
      : (request as AuthenticatedRequest).auth?.sub ?? "";
    const profile = getProfile(context.store.state, userId);
    if (!profile) {
      fail(response, 404, "PROFILE_NOT_FOUND", "Profile was not found.");
      return;
    }
    ok(response, profile);
  });

  app.patch("/api/profile", async (
    request: Request<Record<string, string>, unknown, ProfilePatchRequest>,
    response,
    next,
  ) => {
    const body = record(request.body) ?? {};
    const userId = nonEmpty(body.userId) ? body.userId : (request as AuthenticatedRequest).auth?.sub ?? "";
    const profile = getProfile(context.store.state, userId);
    if (!profile) {
      fail(response, 404, "PROFILE_NOT_FOUND", "Profile was not found.");
      return;
    }
    const updates = record(body.preferences) ?? {};
    for (const key of preferenceKeys) {
      if (key in body) updates[key] = body[key];
    }
    for (const key of booleanPreferenceKeys) {
      if (key in updates && typeof updates[key] !== "boolean") {
        fail(response, 400, "VALIDATION_ERROR", `${key} must be a boolean.`);
        return;
      }
    }
    if ("textSize" in updates && !["normal", "large", "extraLarge"].includes(String(updates.textSize))) {
      fail(response, 400, "VALIDATION_ERROR", "textSize must be normal, large, or extraLarge.");
      return;
    }
    if ("notifyMinutes" in updates && ![3, 5, 10].includes(Number(updates.notifyMinutes))) {
      fail(response, 400, "VALIDATION_ERROR", "notifyMinutes must be 3, 5, or 10.");
      return;
    }
    const assignedShuttleId = body.assignedShuttleId;
    if (assignedShuttleId !== undefined && (!nonEmpty(assignedShuttleId)
      || !context.store.state.buses.some((bus) => bus.id === assignedShuttleId))) {
      fail(response, 400, "VALIDATION_ERROR", "assignedShuttleId must match a known shuttle.");
      return;
    }
    const assignedRouteId = body.assignedRouteId;
    if (assignedRouteId !== undefined && (!nonEmpty(assignedRouteId)
      || !context.store.state.routes.some((route) => route.id === assignedRouteId))) {
      fail(response, 400, "VALIDATION_ERROR", "assignedRouteId must match a known route.");
      return;
    }
    await persist(next, () => {
      for (const key of booleanPreferenceKeys) {
        const value = updates[key];
        if (typeof value === "boolean") profile.preferences[key] = value;
      }
      if (typeof updates.textSize === "string") {
        profile.preferences.textSize = updates.textSize as ProfilePreferences["textSize"];
      }
      if (updates.notifyMinutes === 3 || updates.notifyMinutes === 5 || updates.notifyMinutes === 10) {
        profile.preferences.notifyMinutes = updates.notifyMinutes;
      }
      if (typeof body.preferredStopId === "string") profile.preferredStopId = body.preferredStopId;
      if (typeof assignedShuttleId === "string") profile.assignedShuttleId = assignedShuttleId;
      if (typeof assignedRouteId === "string") profile.assignedRouteId = assignedRouteId;
    }, () => ok(response, profile));
  });

  app.post("/api/profile/media", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const body = record(request.body) ?? {};
    const kind = body.kind;
    const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(dataUrl);
    if (!auth || (kind !== "avatar" && kind !== "id_document") || !match) {
      fail(response, 400, "VALIDATION_ERROR", "kind must be avatar or id_document and dataUrl must be a PNG, JPEG, or WebP image.");
      return;
    }
    const bytes = Buffer.from(match[2]!, "base64");
    if (bytes.length === 0 || bytes.length > 3 * 1024 * 1024) {
      fail(response, 400, "VALIDATION_ERROR", "Image must be no larger than 3 MB.");
      return;
    }
    const mime = match[1];
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
    if (!isPng && !isJpeg && !isWebp) {
      fail(response, 400, "VALIDATION_ERROR", "The uploaded bytes do not match a valid PNG, JPEG, or WebP image.");
      return;
    }
    const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const fileName = `${randomUUID()}.${extension}`;
    const uploadDir = context.uploadDirectory;
    const uploadPath = path.join(uploadDir, fileName);
    await mkdir(uploadDir, { recursive: true });
    await writeFile(uploadPath, bytes, { mode: 0o600 });
    const url = `/api/uploads/${fileName}`;
    await persist(next, () => {
      const user = getUser(context.store.state, auth.sub);
      const profile = getProfile(context.store.state, auth.sub);
      if (kind === "avatar") {
        if (user) user.avatarUrl = url;
        if (profile) profile.avatarUrl = url;
      } else {
        if (user) {
          user.idDocumentUrl = url;
          user.idVerificationStatus = "pending";
          user.idSubmittedAt = new Date().toISOString();
        }
        if (profile) {
          profile.idDocumentUrl = url;
          profile.idVerificationStatus = "pending";
          if (user?.idSubmittedAt) profile.idSubmittedAt = user.idSubmittedAt;
        }
      }
    }, () => ok(response, {
      url,
      kind,
      idVerificationStatus: kind === "id_document" ? "pending" : undefined,
    }, 201));
  });

  app.get("/api/driver/shift", (request, response) => {
    const driverId = typeof request.query.driverId === "string"
      ? request.query.driverId
      : (request as AuthenticatedRequest).auth?.sub ?? "";
    const claims = (request as AuthenticatedRequest).auth;
    if (claims?.role === "driver" && claims.sub !== driverId) {
      fail(response, 403, "FORBIDDEN", "Drivers can only view their own shift.");
      return;
    }
    const shift = getShift(context.store.state, driverId);
    if (!shift) {
      fail(response, 404, "SHIFT_NOT_FOUND", "Driver shift was not found.");
      return;
    }
    ok(response, shift);
  });

  app.get("/api/driver/pickups", (request, response) => {
    const claims = (request as AuthenticatedRequest).auth;
    if (!claims || (claims.role !== "driver" && claims.role !== "admin")) {
      fail(response, 403, "FORBIDDEN", "Driver access is required.");
      return;
    }
    const assignedBusIds = claims.role === "admin"
      ? context.store.state.buses.map((bus) => bus.id)
      : context.store.state.buses.filter((bus) => bus.driverId === claims.sub).map((bus) => bus.id);
    ok(response, context.store.state.pickups.filter((pickup) =>
      assignedBusIds.includes(pickup.shuttleId) && (pickup.status === "waiting" || pickup.status === "arrived")));
  });

  app.post("/api/driver/shift", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const authenticated = (request as AuthenticatedRequest).auth;
    const driverId = nonEmpty(body.driverId) ? body.driverId : authenticated?.sub ?? "";
    if (authenticated?.role === "driver" && driverId !== authenticated.sub) {
      fail(response, 403, "FORBIDDEN", "Drivers can only manage their own shift.");
      return;
    }
    const user = context.store.state.users.find((candidate) =>
      candidate.role === "driver" && (candidate.id === driverId || candidate.idNumber === driverId));
    if (!user) {
      fail(response, 404, "DRIVER_NOT_FOUND", "Choose a seeded driver ID such as DRV-01.");
      return;
    }
    const action = body.action;
    if (action !== "start" && action !== "end" && action !== "update") {
      fail(response, 400, "VALIDATION_ERROR", "action must be start, end, or update.");
      return;
    }
    const shift = getShift(context.store.state, user.id);
    const bus = context.store.state.buses.find((candidate) => candidate.driverId === user.id);
    if (!shift || !bus) {
      fail(response, 404, "SHIFT_NOT_FOUND", "The selected driver has no assigned shuttle.");
      return;
    }
    if ((action === "start" && shift.active) || (action !== "start" && !shift.active)) {
      fail(response, 409, "SHIFT_STATE_CONFLICT", `Cannot ${action} a shift in its current state.`);
      return;
    }
    const latitudeValue = body.latitude;
    const longitudeValue = body.longitude;
    if ((latitudeValue === undefined) !== (longitudeValue === undefined)) {
      fail(response, 400, "VALIDATION_ERROR", "latitude and longitude must be provided together.");
      return;
    }
    const coordinate = latitudeValue === undefined
      ? null
      : { latitude: Number(latitudeValue), longitude: Number(longitudeValue) };
    if (coordinate && (!Number.isFinite(coordinate.latitude) || !Number.isFinite(coordinate.longitude)
      || Math.abs(coordinate.latitude) > 90 || Math.abs(coordinate.longitude) > 180)) {
      fail(response, 400, "VALIDATION_ERROR", "Driver coordinates are invalid.");
      return;
    }
    const accuracyMeters = body.accuracyMeters === undefined || body.accuracyMeters === null
      ? null
      : Number(body.accuracyMeters);
    if (accuracyMeters !== null && (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 10_000)) {
      fail(response, 400, "VALIDATION_ERROR", "accuracyMeters must be between 0 and 10000.");
      return;
    }
    const seatsOccupied = body.seatsOccupied === undefined ? undefined : Number(body.seatsOccupied);
    if (seatsOccupied !== undefined && (!Number.isInteger(seatsOccupied) || seatsOccupied < 0 || seatsOccupied > bus.totalSeats)) {
      fail(response, 400, "VALIDATION_ERROR", "seatsOccupied must be within shuttle capacity.");
      return;
    }
    const direction = body.direction === undefined ? shift.direction : body.direction;
    if (direction !== "hostel_to_campus" && direction !== "campus_to_hostel") {
      fail(response, 400, "VALIDATION_ERROR", "direction must be hostel_to_campus or campus_to_hostel.");
      return;
    }
    const tripState = body.tripState === undefined
      ? action === "start" ? "moving" : action === "end" ? "completed" : shift.tripState
      : body.tripState;
    if (tripState !== "idle" && tripState !== "moving" && tripState !== "stopped" && tripState !== "completed") {
      fail(response, 400, "VALIDATION_ERROR", "tripState must be idle, moving, stopped, or completed.");
      return;
    }
    const serviceStatus = body.serviceStatus;
    if (serviceStatus !== undefined
      && serviceStatus !== "available" && serviceStatus !== "full"
      && serviceStatus !== "break" && serviceStatus !== "delayed") {
      fail(response, 400, "VALIDATION_ERROR", "serviceStatus must be available, full, break, or delayed.");
      return;
    }
    const speedKph = body.speedKph === undefined ? shift.speedKph : Number(body.speedKph);
    if (!Number.isFinite(speedKph) || speedKph < 0 || speedKph > 160) {
      fail(response, 400, "VALIDATION_ERROR", "speedKph must be between 0 and 160.");
      return;
    }
    const gpsBatteryPercent = body.gpsBatteryPercent === undefined
      ? shift.gpsBatteryPercent
      : Number(body.gpsBatteryPercent);
    if (gpsBatteryPercent !== null && gpsBatteryPercent !== undefined
      && (!Number.isInteger(gpsBatteryPercent) || gpsBatteryPercent < 0 || gpsBatteryPercent > 100)) {
      fail(response, 400, "VALIDATION_ERROR", "gpsBatteryPercent must be between 0 and 100.");
      return;
    }
    const now = new Date();
    let completedTrip: Trip | undefined;
    await persist(next, () => {
      if (action === "start") {
        shift.active = true;
        shift.startedAt = now.toISOString();
        shift.endedAt = null;
        shift.routeCompletedAt = null;
        shift.latitude = coordinate?.latitude ?? null;
        shift.longitude = coordinate?.longitude ?? null;
        shift.speedKph = 0;
        shift.gpsBatteryPercent = null;
        shift.networkType = coordinate ? "4G" : "none";
        shift.heading = null;
        shift.accuracyMeters = accuracyMeters;
        shift.lastFixAt = coordinate ? now.toISOString() : null;
        shift.recentPath = coordinate ? [coordinate] : [];
        shift.tripDistanceKm = 0;
        shift.telemetryMode = coordinate ? "LIVE_DRIVER_GPS" : "NO_FIX";
        shift.direction = direction as Direction;
        shift.tripState = tripState as TripState;
        shift.serviceStatus = "available";
        bus.simulationEnabled = false;
        bus.hardwareFix = null;
      }
      if (action === "end") {
        shift.active = false;
        shift.endedAt = now.toISOString();
        const completedRiderTrips = completeRiderTrips(context.store.state, bus.id, now);
        if (shift.startedAt) {
          const startedAt = new Date(shift.startedAt);
          const durationSeconds = Math.max(0, Math.round((now.getTime() - startedAt.getTime()) / 1000));
          const durationMinutes = Math.round(durationSeconds / 60);
          const route = context.store.state.routes.find((item) => item.id === bus.routeId);
          const directionName = direction === "hostel_to_campus"
            ? "Hostel → Main Campus"
            : "Main Campus → Hostel";
          completedTrip = {
            id: `trip-${randomUUID()}`,
            label: directionName,
            routeId: bus.routeId,
            shuttleId: bus.id,
            driverId: user.id,
            direction: direction as Direction,
            date: startedAt.toISOString().slice(0, 10),
            departureTime: startedAt.toISOString().slice(11, 16),
            arrivalTime: now.toISOString().slice(11, 16),
            durationMinutes,
            durationSeconds,
            distanceKm: Number((shift.tripDistanceKm ?? 0).toFixed(3)),
            status: "completed",
            kind: "campus_run",
            startedAt: startedAt.toISOString(),
            endedAt: now.toISOString(),
            studentIds: [...new Set(completedRiderTrips.flatMap((trip) => trip.studentIds))],
          };
          context.store.state.trips.unshift(completedTrip);
        }
        shift.latitude = null;
        shift.longitude = null;
        shift.speedKph = 0;
        shift.gpsBatteryPercent = null;
        shift.accuracyMeters = null;
        shift.heading = null;
        shift.lastFixAt = null;
        shift.networkType = "none";
        shift.telemetryMode = "NO_FIX";
        shift.tripState = "completed";
        shift.serviceStatus = "available";
        bus.simulationEnabled = false;
        bus.hardwareFix = null;
      } else if (action === "update") {
        if (coordinate) {
          shift.latitude = coordinate.latitude;
          shift.longitude = coordinate.longitude;
          shift.lastFixAt = new Date().toISOString();
        }
        if (shift.direction !== direction) shift.routeCompletedAt = null;
        shift.direction = direction as Direction;
        shift.tripState = tripState as TripState;
        const wasOnBreak = shift.serviceStatus === "break";
        if (serviceStatus !== undefined) shift.serviceStatus = serviceStatus;
        if (serviceStatus === "break") shift.tripState = "stopped";
        if (serviceStatus === "available" && wasOnBreak) shift.tripState = "moving";
        shift.speedKph = speedKph;
        if (gpsBatteryPercent !== undefined) shift.gpsBatteryPercent = gpsBatteryPercent;
        if (seatsOccupied !== undefined) shift.seatsOccupied = seatsOccupied;
        if (body.networkType === "4G" || body.networkType === "none") shift.networkType = body.networkType;
      }
      if (seatsOccupied !== undefined && action !== "end") {
        shift.seatsOccupied = seatsOccupied;
        bus.seatsOccupied = seatsOccupied;
        if (seatsOccupied < bus.totalSeats && serviceStatus === undefined && shift.serviceStatus === "full") {
          shift.serviceStatus = "available";
        }
      }
    }, () => ok(response, { shift, ...(completedTrip ? { completedTrip } : {}) }),
    () => completedTrip ? [completedTrip] : []);
  });

  app.post("/api/driver/location", async (request, response, next) => {
    const claims = (request as AuthenticatedRequest).auth;
    if (!claims || claims.role !== "driver") {
      fail(response, 403, "FORBIDDEN", "Driver access is required.");
      return;
    }
    const body = record(request.body) ?? {};
    const shift = getShift(context.store.state, claims.sub);
    const bus = context.store.state.buses.find((item) => item.driverId === claims.sub);
    if (!shift || !bus || !shift.active) {
      fail(response, 409, "SHIFT_NOT_ACTIVE", "Start your assigned shuttle shift before sharing GPS.");
      return;
    }
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const speedKph = Number(body.speedKph ?? 0);
    const heading = body.heading === undefined || body.heading === null ? null : Number(body.heading);
    const accuracyMeters = body.accuracyMeters === undefined || body.accuracyMeters === null
      ? null
      : Number(body.accuracyMeters);
    const batteryLevel = body.batteryLevel === undefined || body.batteryLevel === null
      ? null
      : Number(body.batteryLevel);
    const fixDate = new Date(body.timestamp === undefined ? Date.now() : String(body.timestamp));
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
      || !Number.isFinite(longitude) || Math.abs(longitude) > 180
      || !Number.isFinite(speedKph) || speedKph < 0 || speedKph > 160
      || (heading !== null && (!Number.isFinite(heading) || heading < 0 || heading > 360))
      || (accuracyMeters !== null && (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 10_000))
      || (batteryLevel !== null && (!Number.isFinite(batteryLevel) || batteryLevel < 0 || batteryLevel > 100))
      || Number.isNaN(fixDate.getTime())
      || fixDate.getTime() > Date.now() + 60_000
      || Date.now() - fixDate.getTime() > 24 * 60 * 60_000) {
      fail(response, 400, "VALIDATION_ERROR", "GPS coordinates, accuracy, heading, battery, speed, or timestamp are invalid.");
      return;
    }
    const fix: TelemetryFix = {
      latitude, longitude, speedKph, heading, accuracyMeters, batteryLevel,
      timestamp: fixDate.toISOString(),
    };
    const log = { id: `telemetry-${randomUUID()}`, shuttleId: bus.id, mode: "LIVE_DRIVER_GPS" as const, ...fix };
    await persist(next, () => {
      if (!shift.lastFixAt || fix.timestamp >= shift.lastFixAt) {
        if (shift.latitude !== null && shift.longitude !== null) {
          shift.tripDistanceKm = (shift.tripDistanceKm ?? 0)
            + haversineMeters({ latitude: shift.latitude, longitude: shift.longitude }, fix) / 1000;
        }
        shift.latitude = latitude;
        shift.longitude = longitude;
        shift.speedKph = speedKph;
        shift.heading = heading;
        shift.accuracyMeters = accuracyMeters;
        shift.gpsBatteryPercent = batteryLevel === null ? null : Math.round(batteryLevel);
        shift.networkType = "4G";
        shift.lastFixAt = fix.timestamp;
        shift.telemetryMode = "LIVE_DRIVER_GPS";
        shift.recentPath = [...(shift.recentPath ?? []), { latitude, longitude }].slice(-120);
        const route = context.store.state.routes.find((item) => item.id === bus.routeId);
        const terminalId = shift.direction === "hostel_to_campus"
          ? route?.destinationNodeId
          : route?.originNodeId;
        const terminal = context.store.state.graph.nodes.find((node) => node.id === terminalId);
        if (terminal && haversineMeters(fix, terminal) <= 45) {
          shift.routeCompletedAt = fix.timestamp;
          completeRiderTrips(context.store.state, bus.id, fixDate);
        }
      }
    }, () => {
      context.store.appendTelemetry([log]);
      ok(response, { accepted: true, accuracyMeters, telemetry: context.getTelemetry() }, 202);
    });
  });

  app.post("/api/driver/pickups/:id/boarded", async (request, response, next) => {
    const claims = (request as AuthenticatedRequest).auth;
    const pickup = context.store.state.pickups.find((item) => item.id === request.params.id);
    if (!claims || (claims.role !== "driver" && claims.role !== "admin")) {
      fail(response, 403, "FORBIDDEN", "Driver access is required.");
      return;
    }
    if (!pickup || (pickup.status !== "waiting" && pickup.status !== "arrived")) {
      fail(response, 409, "PICKUP_STATE_CONFLICT", "The pickup request is not waiting to board.");
      return;
    }
    const bus = getBus(context.store.state, pickup.shuttleId);
    const shift = bus ? getShift(context.store.state, bus.driverId) : undefined;
    if (!bus || !shift || (claims.role === "driver" && claims.sub !== bus.driverId)
      || (claims.role === "driver" && !shift.active)) {
      fail(response, 403, "FORBIDDEN", "Only the assigned on-shift driver can mark this rider boarded.");
      return;
    }
    if (bus.seatsOccupied >= bus.totalSeats) {
      fail(response, 409, "SHUTTLE_FULL", "There are no available seats on this shuttle.");
      return;
    }
    const telemetryBus = context.getTelemetry().buses.find((item) => item.busId === bus.id);
    let trip: Trip | undefined;
    await persist(next, () => {
      trip = boardRider(context.store.state, pickup, shift.active ? shift.direction : telemetryBus?.direction ?? "hostel_to_campus", new Date());
    }, () => ok(response, { pickup, trip, telemetry: context.getTelemetry() }));
  });

  app.post("/api/pickups/:id/board", async (request, response, next) => {
    const auth = (request as AuthenticatedRequest).auth;
    const pickup = context.store.state.pickups.find((item) => item.id === request.params.id);
    const bus = pickup ? getBus(context.store.state, pickup.shuttleId) : undefined;
    const shift = bus ? getShift(context.store.state, bus.driverId) : undefined;
    const isRider = Boolean(auth && (auth.role === "student" || auth.role === "staff")
      && pickup?.userId === auth.sub);
    const isAssignedDriver = Boolean(auth?.role === "driver" && bus?.driverId === auth.sub && shift?.active);
    const isAdmin = auth?.role === "admin";
    if (!auth || !pickup || (!isRider && !isAssignedDriver && !isAdmin)) {
      fail(response, 404, "PICKUP_NOT_FOUND", "Your pickup request was not found.");
      return;
    }
    if (pickup.status !== "waiting" && pickup.status !== "arrived") {
      fail(response, 409, "PICKUP_STATE_CONFLICT", "This pickup request cannot be checked in.");
      return;
    }
    if (!bus || bus.status !== "active") {
      fail(response, 409, "SHUTTLE_UNAVAILABLE", "This shuttle is not currently available for boarding.");
      return;
    }
    if (bus.seatsOccupied >= bus.totalSeats) {
      fail(response, 409, "SHUTTLE_FULL", "There are no available seats on this shuttle.");
      return;
    }
    const telemetryBus = context.getTelemetry().buses.find((item) => item.busId === bus.id);
    let trip: Trip | undefined;
    await persist(next, () => {
      const direction = shift?.active ? shift.direction : telemetryBus?.direction ?? "hostel_to_campus";
      trip = boardRider(context.store.state, pickup, direction, new Date());
    }, () => ok(response, { pickup, trip, telemetry: context.getTelemetry() }));
  });

  app.get("/api/pickups", (request, response) => {
    const userId = (request as AuthenticatedRequest).auth?.sub ?? "";
    ok(response, context.store.state.pickups.filter((pickup) =>
      pickup.userId === userId && (pickup.status === "waiting" || pickup.status === "arrived" || pickup.status === "boarded")));
  });

  app.post("/api/pickups", async (request, response, next) => {
    const body = record(request.body) ?? {};
    const userId = nonEmpty(body.userId) ? body.userId : (request as AuthenticatedRequest).auth?.sub ?? "";
    const stopId = body.stopId;
    const routeId = body.routeId;
    const user = getUser(context.store.state, userId);
    if (!user || (user.role !== "student" && user.role !== "staff")) {
      fail(response, 404, "USER_NOT_FOUND", "A Student or Staff demo account is required.");
      return;
    }
    if (context.store.state.trips.some((trip) => trip.kind === "rider"
      && trip.status === "in_progress" && trip.studentIds.includes(userId))) {
      fail(response, 409, "ACTIVE_TRIP", "Complete your current shuttle ride before requesting another pickup.");
      return;
    }
    if (!nonEmpty(stopId) || !nonEmpty(routeId)) {
      fail(response, 400, "VALIDATION_ERROR", "stopId and routeId are required.");
      return;
    }
    const stop = context.store.state.stops.find((item) => item.id === stopId);
    const route = context.store.state.routes.find((item) =>
      item.id === routeId && item.stopIds.includes(stopId));
    const assignedBus = user.assignedShuttleId ?? route?.shuttleIds[0];
    if (!stop || !route || !assignedBus || !getBus(context.store.state, assignedBus)) {
      fail(response, 400, "VALIDATION_ERROR", "stopId and routeId must refer to a served boarding point.");
      return;
    }
    const existing = context.store.state.pickups.find((item) =>
      item.userId === userId && item.status !== "cancelled" && item.status !== "boarded"
      && item.status !== "picked_up");
    if (existing) {
      ok(response, existing);
      return;
    }
    const pickup: PickupRequest = {
      id: `pickup-${Date.now()}-${randomUUID().slice(0, 8)}`,
      userId,
      stopId,
      routeId: route.id,
      shuttleId: nonEmpty(body.shuttleId) && route.shuttleIds.includes(body.shuttleId) ? body.shuttleId : assignedBus,
      requestedAt: new Date().toISOString(),
      status: "waiting",
    };
    await persist(next, () => { context.store.state.pickups.push(pickup); }, () => {
      ok(response, pickup, 201);
    });
  });

  app.delete("/api/pickups/:id", async (request, response, next) => {
    const pickup = context.store.state.pickups.find((item) => item.id === request.params.id);
    if (!pickup) {
      fail(response, 404, "PICKUP_NOT_FOUND", "Pickup request was not found.");
      return;
    }
    if (pickup.status !== "waiting" && pickup.status !== "arrived") {
      fail(response, 409, "PICKUP_STATE_CONFLICT", "Only a waiting or arrived request may be cancelled.");
      return;
    }
    await persist(next, () => { pickup.status = "cancelled"; }, () => ok(response, pickup));
  });

  app.use((_request, response) => fail(response, 404, "NOT_FOUND", "Endpoint was not found."));
  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof SyntaxError) {
      fail(response, 400, "INVALID_JSON", "Request body must contain valid JSON.");
      return;
    }
    console.error("Request failed", error);
    fail(response, 500, "INTERNAL_ERROR", "An unexpected server error occurred.");
  });
  return app;
}

export async function createTransitServer(
  dataFile = process.env.SQLITE_DB_PATH ?? process.env.TRANSIT_DATA_FILE ?? path.join(process.cwd(), "data", "pug-shuttle.db"),
  options: { pushDispatcher?: ExpoPushDispatcher } = {},
): Promise<{ server: HttpServer; webSocketServer: WebSocketServer; store: SqliteTransitStore }> {
  const isProduction = process.env.NODE_ENV === "production";
  const resolvedDataFile = path.resolve(dataFile);
  const dataDirectory = path.dirname(resolvedDataFile);
  const configuredJwtSecret = process.env.JWT_SECRET;
  const developmentSecret = "local-development-jwt-secret-change-before-deploy";
  const insecureJwtSecret = (secret: string) => {
    const normalized = secret.trim().toLowerCase();
    return normalized.length < 32
      || normalized === developmentSecret
      || /^(local[-_ ]?development|change[-_ ]?me|replace[-_ ]?with|example|test|secret|password)/.test(normalized);
  };
  let jwtSecret: string;
  if (configuredJwtSecret !== undefined) {
    if (insecureJwtSecret(configuredJwtSecret)) {
      throw new Error(isProduction
        ? "Production requires a strong JWT_SECRET of at least 32 characters; the configured value is missing or insecure."
        : "JWT_SECRET must be a secure value of at least 32 characters.");
    }
    jwtSecret = configuredJwtSecret;
  } else if (isProduction) {
    throw new Error("Production requires JWT_SECRET to be set to a secure value of at least 32 characters.");
  } else {
    const secretFile = path.join(dataDirectory, ".jwt-secret");
    try {
      jwtSecret = (await readFile(secretFile, "utf8")).trim();
      if (insecureJwtSecret(jwtSecret)) {
        throw new Error(`The persisted JWT secret at ${secretFile} is invalid; refusing to replace it.`);
      }
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      jwtSecret = randomBytes(48).toString("base64url");
      await mkdir(dataDirectory, { recursive: true });
      try {
        await writeFile(secretFile, `${jwtSecret}\n`, { flag: "wx", mode: 0o600 });
      } catch (writeError) {
        if (!(writeError instanceof Error && "code" in writeError && writeError.code === "EEXIST")) {
          throw writeError;
        }
        jwtSecret = (await readFile(secretFile, "utf8")).trim();
        if (insecureJwtSecret(jwtSecret)) {
          throw new Error(`The persisted JWT secret at ${secretFile} is invalid; refusing to replace it.`);
        }
      }
    }
  }
  const telemetryApiKey = process.env.TELEMETRY_API_KEY ?? (isProduction ? "" : "local-development-vehicle-key");
  const initialPin = process.env.INITIAL_ACCOUNT_PIN ?? (isProduction ? "" : "123456");
  if (telemetryApiKey.length < 24) throw new Error("TELEMETRY_API_KEY must be set to at least 24 characters.");
  if (initialPin.length < 6) throw new Error("INITIAL_ACCOUNT_PIN must be set to at least 6 characters.");
  const store = await SqliteTransitStore.open(resolvedDataFile, telemetryApiKey, initialPin);
  const pushDispatcher = options.pushDispatcher ?? new ExpoPushDispatcher({
    dryRun: process.env.PUSH_DISPATCH_DRY_RUN === "true",
  });
  const startedAt = Date.now();
  let webSocketServer: WebSocketServer;
  const socketUsers = new WeakMap<WebSocket, string>();
  const activeJwtSecret = jwtSecret;
  const getTelemetry = () => createTelemetry(store.state, (Date.now() - startedAt) / 1000);
  const broadcastTelemetry = (tripUpdates: Trip[] = []) => {
    if (!webSocketServer) return;
    const message = JSON.stringify(createTelemetry(store.state, (Date.now() - startedAt) / 1000, tripUpdates));
    for (const socket of webSocketServer.clients) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
  };
  const dispatchPushMessages = async (messages: PushMessage[]): Promise<PushDispatchResult> => {
    const result = await pushDispatcher.send(messages);
    if (result.disabledTokens.length > 0) {
      const disabled = new Set(result.disabledTokens);
      const changed = store.state.pushTokens.filter((token) =>
        token.enabled && disabled.has(token.expoPushToken));
      const previousUpdatedAt = changed.map((token) => token.updatedAt);
      for (const token of changed) {
        token.enabled = false;
        token.updatedAt = new Date().toISOString();
      }
      if (changed.length > 0) {
        try {
          await store.persist();
        } catch (error) {
          changed.forEach((token, index) => {
            token.enabled = true;
            token.updatedAt = previousUpdatedAt[index]!;
          });
          result.errors.push(error instanceof Error
            ? `Unable to persist disabled push tokens: ${error.message}`
            : "Unable to persist disabled push tokens.");
          console.error("Unable to persist disabled Expo push tokens", error);
        }
      }
    }
    if (result.errors.length > 0 && !result.dryRun) {
      console.error("Expo push delivery reported errors", result.errors);
    }
    return result;
  };
  const publishNotification = (notification: Notification) => {
    if (webSocketServer) {
      const message = JSON.stringify({ type: "notification", notification });
      for (const socket of webSocketServer.clients) {
        if (socket.readyState === WebSocket.OPEN && socketUsers.get(socket) === notification.userId) {
          socket.send(message);
        }
      }
    }
    void dispatchPushMessages(pushForNotification(store.state, notification));
  };
  const server = createServer(createApp({
    store,
    getTelemetry,
    onStateChange: broadcastTelemetry,
    publishNotification,
    dispatchPushMessages,
    jwtSecret,
    uploadDirectory: path.join(dataDirectory, "uploads"),
  }));
  webSocketServer = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const claims = verifyToken(url.searchParams.get("token") ?? "", activeJwtSecret);
    if (url.pathname !== "/ws" || !claims || !getUser(store.state, claims.sub)) {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    webSocketServer.handleUpgrade(request, socket, head, (client) => {
      webSocketServer.emit("connection", client, request);
    });
  });

  const interval = setInterval(() => {
    const telemetry = getTelemetry();
    const pickupsBefore = JSON.stringify(store.state.pickups);
    const notifications = findArrivalNotifications(store.state, telemetry);
    const pickupsChanged = pickupsBefore !== JSON.stringify(store.state.pickups);
    if (notifications.length === 0 && !pickupsChanged) {
      broadcastTelemetry();
      return;
    }
    void store.persist().then(() => {
      for (const notification of notifications) publishNotification(notification);
      broadcastTelemetry();
    }).catch((error: unknown) => {
      console.error("Unable to persist pickup arrival notifications", error);
    });
  }, 2_000);
  interval.unref();
  webSocketServer.on("connection", (client, request) => {
    const token = new URL(request.url ?? "/", "http://localhost").searchParams.get("token") ?? "";
    const claims = verifyToken(token, activeJwtSecret);
    if (claims) socketUsers.set(client, claims.sub);
    client.on("error", (error) => console.error("WebSocket client error", error));
    client.send(JSON.stringify(getTelemetry()));
  });
  server.on("close", () => {
    clearInterval(interval);
    webSocketServer.close();
    store.close();
  });
  return { server, webSocketServer, store };
}

async function main(): Promise<void> {
  loadEnvFile();
  const host = process.env.HOST ?? "0.0.0.0";
  const port = Number(process.env.PORT ?? "4000");
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("PORT must be an integer between 0 and 65535.");
  }
  const dataFile = process.env.SQLITE_DB_PATH
    ?? process.env.TRANSIT_DATA_FILE
    ?? path.join(process.cwd(), "data", "pug-shuttle.db");
  const { server } = await createTransitServer(dataFile);
  server.listen(port, host, () => {
    const address = server.address();
    const boundPort = typeof address === "object" && address ? address.port : port;
    console.log(`PUG Shuttle API listening on ${host}:${boundPort}`);
  });
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error("Unable to start PUG Shuttle API", error);
    process.exitCode = 1;
  });
}
