import type {
  BusTelemetry,
  GraphNode,
  NotificationItem,
  Profile,
  ProfilePreferences,
  RoadGraph,
  Stop,
  TransitRoute,
  Trip,
  User,
} from './types';

export const demoRouteId = 'route-hostel-main-campus';

export const demoInstitution = {
  name: 'Presbyterian University, Ghana',
  campus: 'Okwahu Campus, Abetifi',
  motto: 'Discipline in Leadership',
  transportOffice: 'Transport Office, Okwahu Campus (Abetifi)',
};

export const demoUsers: User[] = [
  {
    id: 'student-001',
    role: 'student',
    name: 'Jack Alex',
    email: 'student-001@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'OK3902/23',
    assignedShuttleId: 'PUG 01',
    assignedRouteId: demoRouteId,
  },
  {
    id: 'staff-001',
    role: 'staff',
    name: 'Campus Staff',
    email: 'staff-001@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'PUG-1042',
    assignedShuttleId: 'PUG 01',
    assignedRouteId: demoRouteId,
  },
  {
    id: 'driver-01',
    role: 'driver',
    name: 'Driver 1',
    email: 'driver-01@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'DRV-01',
    assignedShuttleId: 'PUG 01',
    assignedRouteId: demoRouteId,
  },
  {
    id: 'driver-02',
    role: 'driver',
    name: 'Driver 2',
    email: 'driver-02@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'DRV-02',
    assignedShuttleId: 'PUG 02',
    assignedRouteId: demoRouteId,
  },
  {
    id: 'driver-03',
    role: 'driver',
    name: 'Driver 3',
    email: 'driver-03@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'DRV-03',
    assignedShuttleId: 'PUG 03',
    assignedRouteId: demoRouteId,
  },
  {
    id: 'admin-001',
    role: 'admin',
    name: 'Transport Admin',
    email: 'admin-001@pug-shuttle.example.test',
    phone: 'Not provided',
    idNumber: 'ADMIN-01',
    assignedRouteId: demoRouteId,
  },
];

export const demoGraphNodes: GraphNode[] = [
  { id: 'university-hostel', name: 'University Hostel (Boarding Point 1)', mapX: 40, mapY: 165, latitude: 6.6756, longitude: -0.746 },
  { id: 'junction-b', name: 'BBA / Shekinah Hostel Junction', mapX: 120, mapY: 125, latitude: 6.6769, longitude: -0.745 },
  { id: 'apsec-road-junction', name: 'APSEC Road Junction', mapX: 230, mapY: 155, latitude: 6.6744459, longitude: -0.7371224 },
  { id: 'valley-road', name: 'Presby Univ / Pepease Rd Junction', mapX: 205, mapY: 45, latitude: 6.678, longitude: -0.7434 },
  { id: 'main-campus', name: 'Admin Block & Great Hall (Main Campus)', mapX: 170, mapY: 95, latitude: 6.6763, longitude: -0.7446 },
  { id: 'admin-block', name: 'Kwahu East Assembly Junction', mapX: 105, mapY: 235, latitude: 6.673492, longitude: -0.746927 },
  { id: 'ramseyer-nka-junction', name: 'Ramseyer / NKA Junction', mapX: 65, mapY: 305, latitude: 6.6709, longitude: -0.7462 },
  { id: 'abetifi-station-junction', name: 'Abetifi Station Junction', mapX: 20, mapY: 250, latitude: 6.6722637, longitude: -0.7488924 },
];

export const demoRoadGraph: RoadGraph = {
  nodes: demoGraphNodes,
  edges: [
    { id: 'hostel-junction-b', a: 'university-hostel', b: 'junction-b', distanceKm: 0.2, condition: 'normal' },
    { id: 'junction-b-admin-block', a: 'junction-b', b: 'admin-block', distanceKm: 0.5, condition: 'normal' },
    { id: 'admin-block-main-campus', a: 'admin-block', b: 'main-campus', distanceKm: 0.5, condition: 'normal' },
    { id: 'hostel-valley-road', a: 'university-hostel', b: 'valley-road', distanceKm: 0.5, condition: 'normal' },
    { id: 'valley-road-main-campus', a: 'valley-road', b: 'main-campus', distanceKm: 0.3, condition: 'normal' },
    { id: 'junction-b-apsec', a: 'junction-b', b: 'apsec-road-junction', distanceKm: 0.9, condition: 'normal' },
    { id: 'apsec-pepease', a: 'apsec-road-junction', b: 'valley-road', distanceKm: 0.6, condition: 'normal' },
    { id: 'station-assembly', a: 'abetifi-station-junction', b: 'admin-block', distanceKm: 0.4, condition: 'normal' },
    { id: 'station-ramseyer', a: 'abetifi-station-junction', b: 'ramseyer-nka-junction', distanceKm: 0.3, condition: 'normal' },
    { id: 'ramseyer-assembly', a: 'ramseyer-nka-junction', b: 'admin-block', distanceKm: 0.4, condition: 'normal' },
    { id: 'assembly-hostel', a: 'admin-block', b: 'university-hostel', distanceKm: 0.4, condition: 'normal' },
  ],
};

const stopDetails: Record<string, { address: string; landmark: string }> = {
  'university-hostel': { address: 'Boarding Point 1 · Okwahu Campus', landmark: 'University Hostel' },
  'junction-b': { address: 'BBA / Shekinah Hostel area', landmark: 'BBA and Shekinah Hostels' },
  'apsec-road-junction': { address: 'Abetifi Presby SHS Road', landmark: 'Abetifi Presbyterian Senior High School road' },
  'abetifi-station-junction': { address: 'Abetifi town transport area', landmark: 'Abetifi Station vicinity' },
  'ramseyer-nka-junction': { address: 'Ramseyer Training Centre / Nana Kwame Addo Hostel area', landmark: 'Ramseyer Training Centre and NKA Hostel' },
  'admin-block': { address: 'Kwahu East District Assembly', landmark: 'Kwahu East District Assembly' },
  'main-campus': { address: 'Okwahu Campus', landmark: 'Admin Block and Great Hall' },
  'valley-road': { address: 'Presbyterian University / Pepease Road corridor', landmark: 'Presby Univ / Pepease Road' },
};

export const demoStops: Stop[] = demoGraphNodes.map((node, order) => ({
  id: `stop-${node.id}`,
  name: node.name,
  ...stopDetails[node.id]!,
  coordinateStatus: 'approximate',
  nodeId: node.id,
  order,
  latitude: node.latitude,
  longitude: node.longitude,
  waitingCount: [3, 2, 1, 0, 0, 0, 0, 0][order] ?? 0,
}));

const defaultPath = demoStops.map((stop) => stop.nodeId);

export const demoRoutes: TransitRoute[] = [
  {
    id: demoRouteId,
    name: 'Okwahu Campus ↔ Abetifi Town',
    color: '#16734B',
    stopIds: demoStops.map((stop) => stop.id),
    shuttleIds: ['PUG 01', 'PUG 02', 'PUG 03'],
    originNodeId: 'university-hostel',
    destinationNodeId: 'main-campus',
    polyline: demoStops.map(({ latitude, longitude }) => ({ latitude, longitude })),
    activePathNodeIds: defaultPath,
  },
];

export const demoServiceHours = { start: '07:00', end: '20:00' };

export const demoTelemetry: BusTelemetry = {
  busId: 'PUG 01',
  routeId: demoRouteId,
  routeName: demoRoutes[0]!.name,
  driverId: 'driver-01',
  driverName: 'Driver 1',
  latitude: 6.6708,
  longitude: -0.7484,
  driverLocation: null,
  driverShiftActive: false,
  locationSharing: false,
  speedKph: 0,
  currentStopId: 'stop-junction-b',
  nextStopId: 'stop-admin-block',
  etaMinutes: 4,
  distanceRemainingKm: 1.5,
  direction: 'hostel_to_campus',
  tripState: 'idle',
  status: 'active',
  seatsOccupied: 18,
  seatsAvailable: 12,
  totalSeats: 30,
  loadStatus: 'Moderate',
  gpsBatteryPercent: 82,
  networkType: '4G',
  updatedAt: new Date().toISOString(),
  stops: demoStops.map((stop, index) => ({
    stopId: stop.id,
    etaMinutes: [null, 0, 4, 7, 11][index] ?? null,
    waitingCount: stop.waitingCount ?? 0,
  })),
  activePathNodeIds: defaultPath,
  serviceHours: demoServiceHours,
  waitingCount: 6,
  telemetryMode: 'SIMULATED_DEMO',
  recentPath: [],
  accuracyMeters: null,
  heading: null,
  simulationEnabled: true,
};

export const demoFleet: BusTelemetry[] = [
  demoTelemetry,
  {
    ...demoTelemetry,
    busId: 'PUG 02',
    driverId: 'driver-02',
    driverName: 'Driver 2',
    latitude: 6.6716,
    longitude: -0.747,
    seatsOccupied: 9,
    seatsAvailable: 21,
    totalSeats: 30,
    loadStatus: 'Light',
    gpsBatteryPercent: 64,
    waitingCount: 2,
  },
  {
    ...demoTelemetry,
    busId: 'PUG 03',
    driverId: 'driver-03',
    driverName: 'Driver 3',
    latitude: 6.67,
    longitude: -0.75,
    status: 'standby',
    tripState: 'idle',
    seatsOccupied: 0,
    seatsAvailable: 25,
    totalSeats: 25,
    loadStatus: 'Light',
    gpsBatteryPercent: null,
    networkType: 'none',
    waitingCount: 0,
  },
];

const tripDurations = [8, 9, 7, 8, 7, 9, 8, 8];
const tripTimes = ['07:15', '17:40', '07:10', '17:32', '07:17', '17:43', '07:08', '17:39'];

export const demoTrips: Trip[] = tripDurations.map((durationMinutes, index) => {
  const date = new Date();
  date.setDate(date.getDate() - Math.floor(index / 2));
  const dateString = date.toISOString().slice(0, 10);
  const departureTime = tripTimes[index]!;
  const [hours = 0, minutes = 0] = departureTime.split(':').map(Number);
  const arrival = hours * 60 + minutes + durationMinutes;
  const direction = index % 2 === 0 ? 'hostel_to_campus' : 'campus_to_hostel';
  return {
    id: `trip-${String(index + 1).padStart(3, '0')}`,
    label: direction === 'hostel_to_campus' ? 'Hostel → Main Campus' : 'Main Campus → Hostel',
    routeId: demoRouteId,
    shuttleId: index % 3 === 1 ? 'PUG 02' : 'PUG 01',
    driverId: index % 3 === 1 ? 'driver-02' : 'driver-01',
    direction,
    date: dateString,
    departureTime,
    arrivalTime: `${String(Math.floor(arrival / 60) % 24).padStart(2, '0')}:${String(arrival % 60).padStart(2, '0')}`,
    durationMinutes,
    distanceKm: 2.4,
    status: 'completed',
    studentIds: ['student-001', 'staff-001'],
  };
});

export const demoNotifications: NotificationItem[] = [
  {
    id: 'notification-001',
    userId: 'student-001',
    category: 'arrival',
    title: 'Shuttle approaching',
    message: 'PUG 01 is approaching BBA / Shekinah Hostel Junction. Choose a 3, 5 or 10 minute alert.',
    createdAt: new Date().toISOString(),
    read: false,
  },
  {
    id: 'notification-002',
    userId: 'student-001',
    category: 'route',
    title: 'Route update',
    message: 'PUG 01 is rerouting via Presby Univ / Pepease Rd Junction while BBA / Shekinah Hostel Junction is blocked.',
    createdAt: new Date(Date.now() - 3_600_000).toISOString(),
    read: false,
  },
  {
    id: 'notification-003',
    userId: 'student-001',
    category: 'departure',
    title: 'Shuttle departed',
    message: 'PUG 01 departed University Hostel for Main Campus.',
    createdAt: new Date(Date.now() - 7_200_000).toISOString(),
    read: true,
  },
  {
    id: 'notification-004',
    userId: 'student-001',
    category: 'schedule',
    title: 'Campus shuttle schedule',
    message: 'Service runs between University Hostel and Main Campus from 7:00 AM to 8:00 PM.',
    createdAt: new Date(Date.now() - 10_800_000).toISOString(),
    read: false,
  },
];

export const defaultProfilePreferences: ProfilePreferences = {
  busArrivalAlerts: true,
  delayNotifications: true,
  tripReminders: true,
  darkMode: false,
  textSize: 'normal',
  reduceMotion: false,
  notifyMinutes: 3,
};

export function getDemoProfile(userId: string): Profile {
  const user = demoUsers.find((candidate) => candidate.id === userId) ?? demoUsers[0]!;
  return {
    userId: user.id,
    displayName: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    idNumber: user.idNumber,
    preferredStopId: 'stop-university-hostel',
    ...(user.assignedShuttleId ? { assignedShuttleId: user.assignedShuttleId } : {}),
    assignedRouteId: user.assignedRouteId,
    preferences: { ...defaultProfilePreferences },
  };
}
