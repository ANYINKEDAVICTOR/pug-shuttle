import Database from "better-sqlite3";
import { createHash, randomUUID, scryptSync } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { graphPathCoordinates, optimizeRoute } from "./astar";
import { haversineMeters } from "./geoMath";
import type {
  Bus,
  CrowdingReport,
  Direction,
  DriverShift,
  GraphNode,
  Institution,
  Notification,
  PinResetTicket,
  PushToken,
  Profile,
  ProfilePreferences,
  ShareToken,
  RoadGraph,
  ShuttleRating,
  Stop,
  SupportTicket,
  TelemetryLog,
  TransitRoute,
  TransitStore,
  Trip,
  User,
} from "./types";

const routeId = "route-hostel-main-campus";
const campusAnchor = { latitude: 6.6763, longitude: -0.7446 };
const mapSchemaVersion = 8;
const defaultPreferences: ProfilePreferences = {
  busArrivalAlerts: false,
  delayNotifications: false,
  tripReminders: false,
  darkMode: false,
  textSize: "normal",
  reduceMotion: false,
  notifyMinutes: 3,
};

function hashCredential(value: string, salt: string): string {
  return scryptSync(value, salt, 64).toString("hex");
}

function hashVehicleKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function makeUser(
  id: string,
  role: User["role"],
  name: string,
  idNumber: string,
  credential: string,
  assignedShuttleId?: string,
): User {
  const credentialSalt = randomUUID();
  return {
    id,
    role,
    name,
    email: `${id.toLowerCase()}@pug.example.edu.gh`,
    phone: "Not provided",
    idNumber,
    idVerificationStatus: "unverified",
    ...(assignedShuttleId ? { assignedShuttleId } : {}),
    assignedRouteId: routeId,
    credentialSalt,
    credentialHash: hashCredential(credential, credentialSalt),
    createdAt: new Date().toISOString(),
  };
}

function makeNode(id: string, name: string, latitude: number, longitude: number, mapX: number, mapY: number): GraphNode {
  return {
    id,
    name,
    latitude,
    longitude,
    mapX,
    mapY,
  };
}

function createCampusMap(): { graph: RoadGraph; stops: Stop[] } {
  const graph: RoadGraph = {
    nodes: [
      makeNode("university-hostel", "University Hostel (Boarding Point 1)", 6.6756, -0.7460, 40, 165),
      makeNode("junction-b", "BBA / Shekinah Hostel Junction", 6.6769, -0.7450, 120, 125),
      makeNode("apsec-road-junction", "APSEC Road Junction", 6.6744459, -0.7371224, 230, 155),
      makeNode("abetifi-station-junction", "Abetifi Station Junction", 6.6722637, -0.7488924, 20, 250),
      makeNode("ramseyer-nka-junction", "Ramseyer / NKA Junction", 6.6709, -0.7462, 65, 305),
      makeNode("admin-block", "Kwahu East Assembly Junction", 6.673492, -0.746927, 105, 235),
      makeNode("main-campus", "Admin Block & Great Hall (Main Campus)", campusAnchor.latitude, campusAnchor.longitude, 170, 95),
      makeNode("valley-road", "Presby Univ / Pepease Rd Junction", 6.6780, -0.7434, 205, 45),
    ],
    edges: [],
  };
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const connections: Array<[string, string, string]> = [
    ["hostel-junction-b", "university-hostel", "junction-b"],
    ["junction-b-admin-block", "junction-b", "admin-block"],
    ["admin-block-main-campus", "admin-block", "main-campus"],
    ["hostel-valley-road", "university-hostel", "valley-road"],
    ["valley-road-main-campus", "valley-road", "main-campus"],
    ["junction-b-apsec", "junction-b", "apsec-road-junction"],
    ["apsec-pepease", "apsec-road-junction", "valley-road"],
    ["station-assembly", "abetifi-station-junction", "admin-block"],
    ["station-ramseyer", "abetifi-station-junction", "ramseyer-nka-junction"],
    ["ramseyer-assembly", "ramseyer-nka-junction", "admin-block"],
    ["assembly-hostel", "admin-block", "university-hostel"],
  ];
  graph.edges = connections.map(([id, a, b]) => {
    const from = nodeById.get(a)!;
    const to = nodeById.get(b)!;
    return {
      id,
      a,
      b,
      distanceKm: Number((haversineMeters(from, to) / 1000 * 1.15).toFixed(3)),
      condition: "normal",
    };
  });
  const metadata: Record<string, { address: string; landmark: string }> = {
    "university-hostel": { address: "Boarding Point 1 · Okwahu Campus", landmark: "University Hostel" },
    "junction-b": { address: "BBA / Shekinah Hostel area", landmark: "BBA and Shekinah Hostels" },
    "apsec-road-junction": { address: "Abetifi Presby SHS Road", landmark: "Abetifi Presbyterian Senior High School road" },
    "abetifi-station-junction": { address: "Abetifi town transport area", landmark: "Abetifi Station vicinity" },
    "ramseyer-nka-junction": { address: "Ramseyer Training Centre / Nana Kwame Addo Hostel area", landmark: "Ramseyer Training Centre and NKA Hostel" },
    "admin-block": { address: "Kwahu East District Assembly", landmark: "Kwahu East District Assembly" },
    "main-campus": { address: "Okwahu Campus", landmark: "Admin Block and Great Hall" },
    "valley-road": { address: "Presbyterian University / Pepease Road corridor", landmark: "Presby Univ / Pepease Road" },
  };
  const stops = graph.nodes.map((node, order) => ({
    id: `stop-${node.id}`,
    name: node.name,
    ...metadata[node.id]!,
    coordinateStatus: "approximate" as const,
    nodeId: node.id,
    order,
    latitude: node.latitude,
    longitude: node.longitude,
    geofenceRadiusMeters: 45,
  }));
  return { graph, stops };
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function arrivalTime(departureTime: string, durationMinutes: number): string {
  const [hours = 0, minutes = 0] = departureTime.split(":").map(Number);
  const total = hours * 60 + minutes + durationMinutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function createTrip(
  index: number,
  label: string,
  date: string,
  departureTime: string,
  durationMinutes: number,
  direction: Direction,
  shuttleId: string,
  driverId: string,
): Trip {
  return {
    id: `trip-${String(index).padStart(3, "0")}`,
    label,
    routeId,
    shuttleId,
    driverId,
    direction,
    date,
    departureTime,
    arrivalTime: arrivalTime(departureTime, durationMinutes),
    durationMinutes,
    distanceKm: 2.4,
    status: "completed",
    studentIds: ["student-001", "staff-001"],
  };
}

function seedStore(initialPin: string, telemetryApiKey: string): TransitStore {
  const today = new Date().toISOString().slice(0, 10);
  const { graph, stops } = createCampusMap();
  const users: User[] = [
    makeUser("student-001", "student", "Jack Alex", "OK3902/23", initialPin, "PUG 01"),
    makeUser("staff-001", "staff", "Campus Staff", "PUG-1042", initialPin, "PUG 01"),
    makeUser("driver-01", "driver", "Driver 1", "DRV-01", initialPin, "PUG 01"),
    makeUser("driver-02", "driver", "Driver 2", "DRV-02", initialPin, "PUG 02"),
    makeUser("driver-03", "driver", "Driver 3", "DRV-03", initialPin, "PUG 03"),
    makeUser("admin-001", "admin", "Transport Admin", "ADMIN-01", initialPin),
  ];
  const routeNodes = ["university-hostel", "junction-b", "admin-block", "main-campus"];
  const routes: TransitRoute[] = [{
    id: routeId,
    name: "Okwahu Campus ↔ Abetifi Town",
    color: "#16734B",
    stopIds: stops.map((stop) => stop.id),
    shuttleIds: ["PUG 01", "PUG 02", "PUG 03"],
    originNodeId: "university-hostel",
    destinationNodeId: "main-campus",
    polyline: routeNodes.flatMap((id) => {
      const node = graph.nodes.find((item) => item.id === id);
      return node ? [{ latitude: node.latitude, longitude: node.longitude }] : [];
    }),
    activePathNodeIds: routeNodes,
  }];
  const serviceHours = { start: "07:00", end: "20:00" };
  const buses: Bus[] = [
    { id: "PUG 01", routeId, driverId: "driver-01", totalSeats: 30, seatsOccupied: 18, status: "active", gpsBatteryPercent: null, networkType: "none", serviceHours, simulationEnabled: true, vehicleKeyHash: hashVehicleKey(`${telemetryApiKey}:PUG 01`), hardwareFix: null },
    { id: "PUG 02", routeId, driverId: "driver-02", totalSeats: 30, seatsOccupied: 9, status: "active", gpsBatteryPercent: null, networkType: "none", serviceHours, simulationEnabled: true, vehicleKeyHash: hashVehicleKey(`${telemetryApiKey}:PUG 02`), hardwareFix: null },
    { id: "PUG 03", routeId, driverId: "driver-03", totalSeats: 25, seatsOccupied: 0, status: "standby", gpsBatteryPercent: null, networkType: "none", serviceHours, simulationEnabled: false, vehicleKeyHash: hashVehicleKey(`${telemetryApiKey}:PUG 03`), hardwareFix: null },
  ];
  const durations = [8, 9, 7, 8, 7, 9, 8, 8];
  const times = ["07:15", "17:40", "07:10", "17:32", "07:17", "17:43", "07:08", "17:39"];
  const trips = durations.map((duration, index) => {
    const direction = index % 2 === 0 ? "hostel_to_campus" : "campus_to_hostel";
    return createTrip(
      index + 1,
      direction === "hostel_to_campus" ? "Hostel → Main Campus" : "Main Campus → Hostel",
      addDays(today, -Math.floor(index / 2)),
      times[index]!,
      duration,
      direction,
      index % 3 === 1 ? "PUG 02" : "PUG 01",
      index % 3 === 1 ? "driver-02" : "driver-01",
    );
  });
  const notifications: Notification[] = [
    { id: "notification-001", userId: "student-001", category: "arrival", title: "Shuttle approaching", message: "PUG 01 is approaching BBA / Shekinah Hostel Junction.", createdAt: `${today}T07:12:00.000Z`, read: false },
    { id: "notification-002", userId: "student-001", category: "route", title: "Route update", message: "PUG 01 is rerouting via Presby Univ / Pepease Rd Junction.", createdAt: `${today}T07:00:00.000Z`, read: false },
    { id: "notification-003", userId: "student-001", category: "departure", title: "Shuttle departed", message: "PUG 01 departed University Hostel for Main Campus.", createdAt: `${today}T06:55:00.000Z`, read: true },
    { id: "notification-004", userId: "student-001", category: "schedule", title: "Campus shuttle schedule", message: "Service runs between University Hostel and Main Campus from 7:00 AM to 8:00 PM.", createdAt: `${today}T06:00:00.000Z`, read: false },
  ];
  const profiles: Profile[] = users.map((user) => ({
    userId: user.id,
    displayName: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    idNumber: user.idNumber,
    preferredStopId: "stop-university-hostel",
    ...(user.assignedShuttleId ? { assignedShuttleId: user.assignedShuttleId } : {}),
    assignedRouteId: routeId,
    preferences: { ...defaultPreferences },
  }));
  const shifts: DriverShift[] = buses.map((bus) => ({
    driverId: bus.driverId,
    active: false,
    startedAt: null,
    endedAt: null,
    latitude: null,
    longitude: null,
    speedKph: 0,
    gpsBatteryPercent: null,
    networkType: "none",
    seatsOccupied: bus.seatsOccupied,
    direction: "hostel_to_campus",
    tripState: "idle",
    serviceStatus: "available",
    heading: null,
    accuracyMeters: null,
    lastFixAt: null,
    routeCompletedAt: null,
    telemetryMode: "SIMULATED_DEMO",
  }));
  const institution: Institution = {
    name: "Presbyterian University, Ghana",
    campus: "Okwahu Campus, Abetifi",
    motto: "Discipline in Leadership",
    transportOffice: {
      name: "Transport Office, Okwahu Campus (Abetifi)",
      officersOnDuty: 2,
      service: "Okwahu Campus ↔ Abetifi Town",
      phone: process.env.TRANSPORT_OFFICE_PHONE?.trim() || "+233243000000",
      ...(process.env.TRANSPORT_OFFICE_PHONE?.trim()
        && /^\+[1-9]\d{7,14}$/.test(process.env.TRANSPORT_OFFICE_PHONE.trim())
        ? { phone: process.env.TRANSPORT_OFFICE_PHONE.trim() }
        : {}),
    },
  };
  return {
    schemaVersion: mapSchemaVersion,
    institution,
    users,
    graph,
    stops,
    routes,
    buses,
    trips,
    notifications,
    profiles,
    pickups: [],
    crowdingReports: [],
    ratings: [],
    supportTickets: [],
    shareTokens: [],
    shifts,
    resetTickets: [],
    telemetryLogs: [],
    pushTokens: [],
  };
}

function json<T>(value: string): T {
  return JSON.parse(value) as T;
}

export class SqliteTransitStore {
  private readonly db: Database.Database;
  private writeQueue: Promise<void> = Promise.resolve();

  private constructor(
    public readonly state: TransitStore,
    private readonly filePath: string,
    telemetryApiKey: string,
  ) {
    this.db = new Database(filePath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("busy_timeout = 5000");
    this.createSchema();
    this.ensureSeed(telemetryApiKey);
  }

  static async open(filePath: string, telemetryApiKey: string, initialPin: string): Promise<SqliteTransitStore> {
    await mkdir(path.dirname(filePath), { recursive: true });
    const state = seedStore(initialPin, telemetryApiKey);
    const store = new SqliteTransitStore(state, filePath, telemetryApiKey);
    store.loadState();
    if (store.state.schemaVersion < mapSchemaVersion) store.migrateCampusMap();
    return store;
  }

  private createSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, role TEXT NOT NULL, id_number TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL,
        credential_salt TEXT NOT NULL, credential_hash TEXT NOT NULL, payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shuttles (
        id TEXT PRIMARY KEY, route_id TEXT NOT NULL, driver_id TEXT NOT NULL,
        total_seats INTEGER NOT NULL, seats_occupied INTEGER NOT NULL, status TEXT NOT NULL,
        simulation_enabled INTEGER NOT NULL, vehicle_key_hash TEXT NOT NULL, payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS drivers (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, shuttle_id TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS stops (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, node_id TEXT NOT NULL, latitude REAL NOT NULL,
        longitude REAL NOT NULL, geofence_radius_meters INTEGER NOT NULL, payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS routes (id TEXT PRIMARY KEY, name TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS driver_shifts (
        driver_id TEXT PRIMARY KEY, active INTEGER NOT NULL, started_at TEXT, ended_at TEXT,
        latitude REAL, longitude REAL, telemetry_mode TEXT NOT NULL, payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pickup_requests (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, stop_id TEXT NOT NULL, route_id TEXT NOT NULL,
        shuttle_id TEXT NOT NULL, status TEXT NOT NULL, requested_at TEXT NOT NULL, payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, date TEXT NOT NULL, route_id TEXT NOT NULL, shuttle_id TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS crowding_reports (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, shuttle_id TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ratings (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, shuttle_id TEXT NOT NULL, trip_id TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL, UNIQUE(user_id, trip_id));
      CREATE TABLE IF NOT EXISTS support_tickets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS share_tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, shuttle_id TEXT NOT NULL, expires_at TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL, read INTEGER NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS telemetry_logs (
        id TEXT PRIMARY KEY, shuttle_id TEXT NOT NULL, mode TEXT NOT NULL, latitude REAL NOT NULL,
        longitude REAL NOT NULL, speed_kph REAL NOT NULL, heading REAL, accuracy_meters REAL, timestamp TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profiles (user_id TEXT PRIMARY KEY, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pin_reset_tickets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push_tokens (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expo_push_token TEXT NOT NULL,
        platform TEXT NOT NULL, device_name TEXT NOT NULL, enabled INTEGER NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(user_id, expo_push_token)
      );
      CREATE INDEX IF NOT EXISTS push_tokens_enabled ON push_tokens(enabled, user_id);
      CREATE INDEX IF NOT EXISTS pickup_requests_stop_status ON pickup_requests(stop_id, status);
      CREATE INDEX IF NOT EXISTS telemetry_logs_shuttle_timestamp ON telemetry_logs(shuttle_id, timestamp);
      CREATE INDEX IF NOT EXISTS notifications_user_created ON notifications(user_id, created_at);
    `);
  }

  private ensureSeed(telemetryApiKey: string): void {
    const row = this.db.prepare("SELECT value_json FROM metadata WHERE key = 'schemaVersion'").get() as { value_json: string } | undefined;
    const userCount = (this.db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number }).count;
    if (row && userCount > 0) return;
    if (userCount > 0) return;
    const seed = this.state;
    const seedTransaction = this.db.transaction(() => {
      this.insertState(seed);
      const metadata = this.db.prepare("INSERT OR REPLACE INTO metadata(key, value_json) VALUES(?, ?)");
      metadata.run("schemaVersion", String(mapSchemaVersion));
      metadata.run("institution", JSON.stringify(seed.institution));
      metadata.run("graph", JSON.stringify(seed.graph));
    });
    seedTransaction();
    void telemetryApiKey;
  }

  private insertState(state: TransitStore): void {
    const insertUser = this.db.prepare("INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const user of state.users) {
      insertUser.run(user.id, user.role, user.idNumber, user.name, user.email, user.phone, user.credentialSalt, user.credentialHash, JSON.stringify(user));
    }
    const insertShuttle = this.db.prepare("INSERT INTO shuttles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const insertDriver = this.db.prepare("INSERT INTO drivers VALUES (?, ?, ?, ?)");
    for (const shuttle of state.buses) {
      insertShuttle.run(shuttle.id, shuttle.routeId, shuttle.driverId, shuttle.totalSeats, shuttle.seatsOccupied, shuttle.status, Number(shuttle.simulationEnabled), shuttle.vehicleKeyHash, JSON.stringify(shuttle));
      insertDriver.run(shuttle.driverId, shuttle.driverId, shuttle.id, JSON.stringify(state.users.find((user) => user.id === shuttle.driverId)));
    }
    const insertStop = this.db.prepare("INSERT INTO stops VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const stop of state.stops) insertStop.run(stop.id, stop.name, stop.nodeId, stop.latitude, stop.longitude, stop.geofenceRadiusMeters, JSON.stringify(stop));
    const insertRoute = this.db.prepare("INSERT INTO routes VALUES (?, ?, ?)");
    for (const route of state.routes) insertRoute.run(route.id, route.name, JSON.stringify(route));
    const insertShift = this.db.prepare("INSERT INTO driver_shifts VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const shift of state.shifts) {
      insertShift.run(shift.driverId, Number(shift.active), shift.startedAt, shift.endedAt, shift.latitude, shift.longitude, shift.telemetryMode, JSON.stringify(shift));
    }
    const insertPickup = this.db.prepare("INSERT INTO pickup_requests VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const pickup of state.pickups) {
      insertPickup.run(pickup.id, pickup.userId, pickup.stopId, pickup.routeId, pickup.shuttleId, pickup.status, pickup.requestedAt, JSON.stringify(pickup));
    }
    const insertTrip = this.db.prepare("INSERT INTO trips VALUES (?, ?, ?, ?, ?)");
    for (const trip of state.trips) insertTrip.run(trip.id, trip.date, trip.routeId, trip.shuttleId, JSON.stringify(trip));
    const insertCrowdingReport = this.db.prepare("INSERT INTO crowding_reports VALUES (?, ?, ?, ?, ?)");
    for (const report of state.crowdingReports) {
      insertCrowdingReport.run(report.id, report.userId, report.shuttleId, report.createdAt, JSON.stringify(report));
    }
    const insertRating = this.db.prepare("INSERT INTO ratings VALUES (?, ?, ?, ?, ?, ?)");
    for (const rating of state.ratings) {
      insertRating.run(rating.id, rating.userId, rating.shuttleId, rating.tripId, rating.createdAt, JSON.stringify(rating));
    }
    const insertSupportTicket = this.db.prepare("INSERT INTO support_tickets VALUES (?, ?, ?, ?, ?)");
    for (const ticket of state.supportTickets) {
      insertSupportTicket.run(ticket.id, ticket.userId, ticket.status, ticket.createdAt, JSON.stringify(ticket));
    }
    const insertShareToken = this.db.prepare("INSERT INTO share_tokens VALUES (?, ?, ?, ?, ?)");
    for (const shareToken of state.shareTokens) {
      insertShareToken.run(shareToken.token, shareToken.userId, shareToken.shuttleId, shareToken.expiresAt, JSON.stringify(shareToken));
    }
    const insertNotification = this.db.prepare("INSERT INTO notifications VALUES (?, ?, ?, ?, ?)");
    for (const notification of state.notifications) {
      insertNotification.run(notification.id, notification.userId, notification.createdAt, Number(notification.read), JSON.stringify(notification));
    }
    const insertProfile = this.db.prepare("INSERT INTO profiles VALUES (?, ?)");
    for (const profile of state.profiles) insertProfile.run(profile.userId, JSON.stringify(profile));
    const insertTicket = this.db.prepare("INSERT INTO pin_reset_tickets VALUES (?, ?, ?, ?, ?)");
    for (const ticket of state.resetTickets) insertTicket.run(ticket.id, ticket.userId, ticket.status, ticket.createdAt, JSON.stringify(ticket));
    const insertPushToken = this.db.prepare("INSERT INTO push_tokens VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const token of state.pushTokens) {
      insertPushToken.run(token.id, token.userId, token.expoPushToken, token.platform, token.deviceName,
        Number(token.enabled), token.createdAt, token.updatedAt);
    }
  }

  private loadState(): void {
    const readPayloads = <T>(table: string): T[] =>
      (this.db.prepare(`SELECT payload_json FROM ${table}`).all() as { payload_json: string }[])
        .map((row) => json<T>(row.payload_json));
    const institution = this.db.prepare("SELECT value_json FROM metadata WHERE key = 'institution'").get() as { value_json: string } | undefined;
    this.state.institution = institution ? json<Institution>(institution.value_json) : this.state.institution;
    if (!this.state.institution.transportOffice.phone) {
      this.state.institution.transportOffice.phone = process.env.TRANSPORT_OFFICE_PHONE?.trim() || "+233243000000";
    }
    this.state.users = readPayloads<User>("users");
    this.state.buses = readPayloads<Bus>("shuttles");
    this.state.stops = readPayloads<Stop>("stops");
    this.state.routes = readPayloads<TransitRoute>("routes");
    this.state.shifts = readPayloads<DriverShift>("driver_shifts")
      .map((shift) => ({ ...shift, serviceStatus: shift.serviceStatus ?? "available" }));
    this.state.pickups = readPayloads<TransitStore["pickups"][number]>("pickup_requests");
    this.state.trips = readPayloads<Trip>("trips");
    this.state.crowdingReports = readPayloads<CrowdingReport>("crowding_reports");
    this.state.ratings = readPayloads<ShuttleRating>("ratings");
    this.state.supportTickets = readPayloads<SupportTicket>("support_tickets");
    this.state.shareTokens = readPayloads<ShareToken>("share_tokens");
    this.state.notifications = readPayloads<Notification>("notifications");
    this.state.profiles = readPayloads<Profile>("profiles");
    this.state.resetTickets = readPayloads<PinResetTicket>("pin_reset_tickets");
    this.state.pushTokens = (this.db.prepare("SELECT * FROM push_tokens").all() as {
      id: string;
      user_id: string;
      expo_push_token: string;
      platform: PushToken["platform"];
      device_name: string;
      enabled: number;
      created_at: string;
      updated_at: string;
    }[]).map((row) => ({
      id: row.id,
      userId: row.user_id,
      expoPushToken: row.expo_push_token,
      platform: row.platform,
      deviceName: row.device_name,
      enabled: row.enabled === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    const graph = this.db.prepare("SELECT value_json FROM metadata WHERE key = 'graph'").get() as { value_json: string } | undefined;
    if (graph) this.state.graph = json<RoadGraph>(graph.value_json);
    const schema = this.db.prepare("SELECT value_json FROM metadata WHERE key = 'schemaVersion'").get() as { value_json: string } | undefined;
    this.state.schemaVersion = schema ? Number(json<string>(schema.value_json)) : 0;
  }

  private migrateCampusMap(): void {
    const legacyDefaults: Record<string, { latitude: number; longitude: number }> = {
      "stop-university-hostel": { latitude: 6.6756, longitude: -0.7460 },
      "stop-junction-b": { latitude: 6.6769, longitude: -0.7450 },
      "stop-admin-block": { latitude: 6.6765, longitude: -0.7442 },
      "stop-valley-road": { latitude: 6.6780, longitude: -0.7434 },
      "stop-main-campus": campusAnchor,
    };
    const oldStops = new Map(this.state.stops.map((stop) => [stop.id, stop]));
    const oldEdges = new Map(this.state.graph.edges.map((edge) => [edge.id, edge]));
    const { graph: canonicalGraph, stops: canonicalStops } = createCampusMap();
    const migratedStops: Stop[] = canonicalStops.map((seedStop) => {
      const previous = oldStops.get(seedStop.id);
      if (!previous) return seedStop;
      const legacy = legacyDefaults[previous.id];
      const retainsSeedCoordinate = legacy
        && Math.abs(previous.latitude - legacy.latitude) < 0.000001
        && Math.abs(previous.longitude - legacy.longitude) < 0.000001;
      return {
        ...seedStop,
        ...(retainsSeedCoordinate ? {} : {
          latitude: previous.latitude,
          longitude: previous.longitude,
          coordinateStatus: "surveyed" as const,
        }),
        geofenceRadiusMeters: previous.geofenceRadiusMeters,
      };
    });
    const canonicalNodeIds = new Set(canonicalGraph.nodes.map((node) => node.id));
    const extraStops = this.state.stops
      .filter((stop) => !canonicalStops.some((seedStop) => seedStop.id === stop.id))
      .map((stop, index) => ({
        ...stop,
        landmark: stop.landmark ?? stop.address ?? stop.name,
        coordinateStatus: stop.coordinateStatus ?? "approximate" as const,
        order: canonicalStops.length + index,
      }));
    const extraNodes = this.state.graph.nodes.filter((node) => !canonicalNodeIds.has(node.id));
    const migratedGraph: RoadGraph = {
      nodes: [
        ...canonicalGraph.nodes.map((node) => {
          const stop = migratedStops.find((candidate) => candidate.nodeId === node.id);
          return stop ? { ...node, latitude: stop.latitude, longitude: stop.longitude } : node;
        }),
        ...extraNodes,
      ],
      edges: [
        ...canonicalGraph.edges.map((edge) => ({
          ...edge,
          condition: oldEdges.get(edge.id)?.condition ?? edge.condition,
        })),
        ...this.state.graph.edges.filter((edge) =>
          !canonicalGraph.edges.some((canonicalEdge) => canonicalEdge.id === edge.id)
          && extraNodes.some((node) => node.id === edge.a)
          && extraNodes.some((node) => node.id === edge.b)),
      ],
    };
    for (const edge of migratedGraph.edges) {
      const from = migratedGraph.nodes.find((node) => node.id === edge.a);
      const to = migratedGraph.nodes.find((node) => node.id === edge.b);
      if (from && to) edge.distanceKm = Number((haversineMeters(from, to) / 1000 * 1.15).toFixed(3));
    }
    const allStops = [...migratedStops, ...extraStops];
    this.state.stops = allStops;
    this.state.graph = migratedGraph;
    this.state.routes = this.state.routes.map((route) => {
      const orderedStops = allStops.slice().sort((left, right) => left.order - right.order);
      const result = optimizeRoute(migratedGraph, route.originNodeId, route.destinationNodeId);
      const activePathNodeIds = result?.pathNodeIds ?? route.activePathNodeIds;
      return {
        ...route,
        name: route.id === routeId ? "Okwahu Campus ↔ Abetifi Town" : route.name,
        stopIds: orderedStops.map((stop) => stop.id),
        activePathNodeIds,
        polyline: graphPathCoordinates(migratedGraph, activePathNodeIds),
      };
    });
    this.state.schemaVersion = mapSchemaVersion;
    const transaction = this.db.transaction(() => {
      this.db.exec("DELETE FROM stops");
      const insertStop = this.db.prepare("INSERT INTO stops VALUES (?, ?, ?, ?, ?, ?, ?)");
      for (const stop of allStops) {
        insertStop.run(stop.id, stop.name, stop.nodeId, stop.latitude, stop.longitude,
          stop.geofenceRadiusMeters, JSON.stringify(stop));
      }
      const updateRoute = this.db.prepare("UPDATE routes SET name = ?, payload_json = ? WHERE id = ?");
      for (const route of this.state.routes) updateRoute.run(route.name, JSON.stringify(route), route.id);
      const metadata = this.db.prepare("INSERT OR REPLACE INTO metadata(key, value_json) VALUES(?, ?)");
      metadata.run("graph", JSON.stringify(migratedGraph));
      metadata.run("schemaVersion", JSON.stringify(String(mapSchemaVersion)));
    });
    transaction();
  }

  persist(): Promise<void> {
    const snapshot = structuredClone(this.state);
    const operation = this.writeQueue.then(() => {
      const transaction = this.db.transaction(() => {
        for (const table of [
          "users", "shuttles", "drivers", "stops", "routes", "driver_shifts",
          "pickup_requests", "trips", "notifications", "profiles", "pin_reset_tickets",
          "push_tokens", "crowding_reports", "ratings", "support_tickets", "share_tokens",
        ]) this.db.exec(`DELETE FROM ${table}`);
        this.insertState(snapshot);
        const metadata = this.db.prepare("INSERT OR REPLACE INTO metadata(key, value_json) VALUES(?, ?)");
        metadata.run("institution", JSON.stringify(snapshot.institution));
        metadata.run("graph", JSON.stringify(snapshot.graph));
        metadata.run("schemaVersion", JSON.stringify(String(mapSchemaVersion)));
      });
      transaction();
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  appendTelemetry(logs: TelemetryLog[]): void {
    if (!logs.length) return;
    const insert = this.db.prepare("INSERT INTO telemetry_logs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const transaction = this.db.transaction(() => {
      for (const log of logs) {
        insert.run(log.id, log.shuttleId, log.mode, log.latitude, log.longitude, log.speedKph, log.heading, log.accuracyMeters, log.timestamp);
      }
      this.db.prepare("DELETE FROM telemetry_logs WHERE timestamp < ?").run(new Date(Date.now() - 7 * 86_400_000).toISOString());
    });
    transaction();
  }

  close(): void {
    this.db.close();
  }
}

