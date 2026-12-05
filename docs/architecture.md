# PUG Shuttle architecture

## Purpose and scope

PUG Shuttle is a campus transport prototype for Presbyterian University,
Ghana, Okwahu Campus in Abetifi. It is not connected to university dispatch or
identity systems. Seed users and initial trip data are synthetic; coordinates
outside the campus anchor are estimates pending on-site survey. The supplied
HTML blueprint and the limits of its REA inspection are documented in
[rea-investigation-report.md](./rea-investigation-report.md).

The monorepo contains:

- `server/`: strict TypeScript, Express REST API, `ws` telemetry, and a
  persistent SQLite store with entity tables.
- `mobile/`: Expo Router, strict TypeScript, native Android/iOS maps and
  location, plus a browser Leaflet map.

## Runtime shape

```text
Expo Android / iOS / Web
   | REST JSON: login, profile, routes, pickups, fleet operations
   | WebSocket: telemetry, waiting counts, route and service alerts
   v
Express + ws (`HOST`, `PORT`; LAN default `0.0.0.0:4000`)
   | transactional persistence and event-driven broadcasts
   v
server/data/pug-shuttle.db (SQLite)
```

`SQLITE_DB_PATH` selects the SQLite database; `TRANSIT_DATA_FILE` is retained
as a legacy alias. `HOST` and `PORT` select the listener. `JWT_SECRET`,
`TELEMETRY_API_KEY`, and `INITIAL_ACCOUNT_PIN` must be configured for production.
The default local API is `http://127.0.0.1:4000`. Expo Web on local
`localhost`/`127.0.0.1` uses that loopback address; Expo Go on a phone must use
the development computer's LAN IPv4 address in `mobile/.env`. See the root
[README](../README.md) for setup.

Do not expose the service to the public Internet without institutional security
review, TLS, production identity, rate limits, monitoring, and a backup plan.

## Backend behavior

- First boot seeds student `OK3902/23`, staff `PUG-1042`, drivers `DRV-01..03`,
  admin `ADMIN-01`, shuttles `PUG 01..03`, eight stops, an A* graph, eight
  synthetic trips, and four notifications. Seed credentials use the configured
  `INITIAL_ACCOUNT_PIN`.
- Entity collections persist in SQLite tables; mutations update the state and
  relevant normalized tables within a transaction.
- A two-second timer broadcasts current bus positions, speeds, stop ETAs,
  capacity, route geometry, and pickup waiting counts.
- Each shuttle can use `LIVE_DRIVER_GPS`, `HARDWARE_TRACKER`, or
  `SIMULATED_DEMO`. A fresh live driver shift suppresses simulation. Ending a
  shift clears the driver fix; stale fixes are not presented as live.
- Hardware fixes are accepted only with the configured per-vehicle ingest
  secret, and expire after a bounded freshness window.
- Pickups move through `waiting`, `arrived`, `boarded`, `cancelled`, or
  `picked_up`. Waiting counts are derived from active requests and broadcast
  across rider and driver views. A stop geofence marks waiting pickups arrived
  and generates user-scoped arrival notifications.
- Rider check-in creates an `in_progress` personal `TripRecord` and increments
  the shuttle's occupied seats. Reaching the route terminal or ending the
  driver's shift completes those rider records, updates pickup status, and
  releases their seats. `/api/trips?scope=my` excludes campus-run records;
  `scope=campus` returns only today's completed runs and omits rider IDs.
- Stop arrival predictions combine fresh live vehicle ETAs with an approximate
  15-minute timetable from 07:00 through 20:00 Africa/Accra time. The 19:30
  last-service warning and timetable are prototype estimates, not an official
  dispatch schedule.
- Ride-share links use random, persisted tokens that expire after two hours.
  Their public view returns only active shuttle position, route direction,
  next stop, ETA, and route progress; it returns no rider identity and stops
  updating when the ride ends.
- Crowding reports, post-ride star ratings/tags, and student/staff support
  tickets are persisted in SQLite. Admins can view and resolve tickets.
  Profile photos and campus IDs are stored as randomized PNG/JPEG/WebP files
  under `server/data/uploads/`, with metadata and verification status persisted
  in the user/profile payload. Uploads are capped at 3 MB and verified against
  image MIME type and file signatures; ID approval/rejection is admin-only.
  Configure `TRANSPORT_OFFICE_PHONE` with a complete E.164 number before
  enabling Call/WhatsApp actions; invalid or incomplete values are omitted.
- Route recommendations use A* over the seeded Abetifi junction graph. The
  graph uses geodesic distances from stop coordinates and distinguishes the
  through-town connections from the Presby Univ / Pepease alternate. A
  congested edge has a 2x traversal cost; a blocked edge is excluded. The
  alternative path is found by excluding an edge in the recommended path.
- Haversine distance and speed-bounded ETA are calculated from current GPS
  fixes to upcoming stops. The exact campus anchor is `6.6763, -0.7446`.
  The Assembly point uses the public [OpenStreetMap Assembly
  node](https://www.openstreetmap.org/node/13094352617); APSEC and Station use
  nearby [Presby SHS](https://www.openstreetmap.org/way/951290342) and [Post
  Office](https://www.openstreetmap.org/node/10779585668) reference features,
  not surveyed junctions. Other initial junction coordinates are estimates,
  and graph edge lengths are geodesic estimates rather than road-snapped
  distances.
  Every seeded stop is labeled `approximate` until an admin saves a field
  capture. Do not use the initial graph for operational dispatch.

## REST endpoints

All successful responses use `{ "data": ... }`; errors use `{ "error":
{ "code": ..., "message": ... } }`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health and service name |
| `GET` | `/api/institution` | University, campus, and transport office |
| `POST` | `/api/auth/login` | Student/Staff ID+PIN, Driver/Admin demo account, mock SSO |
| `POST` | `/api/auth/register` | Register a Student or Staff account |
| `POST` | `/api/auth/guest` | Create a visitor session |
| `POST` | `/api/auth/forgot-pin` | Create a Transport Office reset ticket without disclosing account existence |
| `POST` | `/api/admin/reset-pin` | Admin approval of a reset ticket |
| `GET` | `/api/routes` | Route details and active path |
| `GET` | `/api/route-graph` | Campus road graph and edge conditions |
| `GET` | `/api/routes/optimize?origin=...&destination=...` | A* route and alternative |
| `POST` | `/api/routes/reroute` | Admin-style road condition update and reroute |
| `GET` | `/api/stops` | Stops, live ETAs, bus seats, and waiting counts |
| `GET` | `/api/stops/:id/arrivals` | Live and scheduled arrivals, plus last-bus warning |
| `POST` | `/api/stops` | Admin creates a surveyed stop/junction and connects its graph node |
| `PATCH` | `/api/stops/:id` | Admin updates stop identity, coordinates, order, and route geometry |
| `DELETE` | `/api/stops/:id` | Admin removes an unused non-terminal stop without active pickups |
| `GET` | `/api/shuttles` | Current telemetry for the fleet |
| `GET` | `/api/gtfs-rt/vehicles` | GTFS-Realtime v2 JSON vehicle-position feed with occupancy |
| `GET` | `/api/shuttles/:id` | Current telemetry for one shuttle |
| `PATCH` | `/api/shuttles/:id` | Demo fleet status and seat capacity |
| `GET` | `/api/trips?range=all\|week\|month` | Trip history and range KPIs |
| `GET` | `/api/trips?range=all&scope=my\|campus` | Personal ride history or today's privacy-filtered campus runs |
| `POST` | `/api/trips/share` | Create a two-hour public live-ride link for an active rider trip |
| `GET` | `/api/public/share/:token` | Read-only active ride progress; no authentication or rider PII |
| `GET` | `/api/ratings?shuttleId=...` | Current user's ratings and fleet aggregates |
| `POST` | `/api/ratings` | Rate one of the authenticated user's completed rides |
| `POST` | `/api/shuttles/:id/crowding` | Submit a Light, Moderate, or Full rider crowding report |
| `POST` | `/api/support/tickets` | Student/Staff Lost Item or Service Issue report |
| `GET` | `/api/admin/support/tickets` | Admin list of submitted support tickets |
| `PATCH` | `/api/admin/support/tickets/:id` | Admin resolves or reopens a support ticket |
| `GET` | `/api/notifications?userId=...` | User-scoped notification list |
| `PATCH` | `/api/notifications/read-all` | Mark all notifications read |
| `PATCH` | `/api/notifications/:id/read` | Mark one notification read |
| `DELETE` | `/api/notifications/:id` | Dismiss one notification |
| `GET` | `/api/profile?userId=...` | Demo profile and preferences |
| `PATCH` | `/api/profile` | Assignment, alerts, theme, text size, motion, and alert threshold |
| `GET` | `/api/driver/shift?driverId=...` | Driver shift state |
| `POST` | `/api/driver/shift` | Start/end/update shift, GPS, boarding count, direction, or break state |
| `POST` | `/api/driver/location` | Authenticated active-shift location fix |
| `POST` | `/api/telemetry/ingest` | Hardware GPS ingest using `x-vehicle-key` |
| `GET` | `/api/driver/pickups` | Active waiting queue for the driver's shuttle |
| `POST` | `/api/driver/pickups/:id/boarded` | Mark a queued passenger boarded |
| `POST` | `/api/pickups/:id/board` | Rider check-in or assigned-driver confirmation; starts a personal trip and increments occupancy |
| `POST` | `/api/pickups` | Create one pending student/staff pickup |
| `DELETE` | `/api/pickups/:id` | Cancel a waiting pickup |
| `POST` | `/api/push/register` | Register the authenticated user's Expo device token |
| `DELETE` | `/api/push/register` | Disable one or all tokens for the authenticated user |
| `PATCH` | `/api/shuttles/:id/simulation` | Admin simulation control |
| `GET` | `/api/admin/reset-tickets` | List pending Transport Office reset tickets |
| `POST` | `/api/admin/alerts` | Broadcast a service alert |
| `POST` | `/api/admin/push-test` | Send a push test to the admin or selected user |

The configured initial PIN is shared by seeded accounts on first boot and must
be replaced before deployment. `POST /api/auth/login` returns an HMAC-signed
JWT; protected REST endpoints check the authenticated user and role.

## WebSocket

Connect to `/ws?token=<signed-jwt>`. A new connection first receives a
`telemetry` snapshot and then updates every two seconds. Telemetry includes
bus latitude/longitude, source/mode, speed, route, stop ETAs, seats, and
per-stop waiting counts. Notifications are sent only to the token's user.

## Mobile behavior

- Expo Router provides Home, Map, Stops, History, and Profile tabs plus Login
  and Notifications routes.
- Login supports Student/Staff registration, all seeded roles, visitor mode,
  forgot-PIN ticket creation, and mock SSO. AsyncStorage stores the session and
  appearance/accessibility settings.
- Android/iOS resolve `ShuttleMap.native.tsx`, which uses `react-native-maps`.
  `PROVIDER_GOOGLE` is selected when `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is set,
  with the platform default provider as a clean keyless fallback.
- Web resolves `ShuttleMap.web.tsx`, which uses Leaflet and OpenStreetMap tiles
  and avoids importing the native map package into Metro Web. It offers Street,
  Satellite, and Satellite Hybrid (roads/place labels), zoom buttons, Campus,
  Town/Fit All, and device My Location. Tile layers cap native resolution at
  their source zoom and upscale above it rather than requesting unavailable
  high-zoom tiles.
- The Map tab's admin survey mode supports tapping the map, dragging an
  existing stop marker, and capturing device GPS. Stop coordinates, landmark,
  survey status, graph edge weights, A* path, and route polyline persist in
  SQLite and are broadcast to connected clients. The schema migration keeps
  existing legacy stop IDs and pickup/profile references while renaming the
  generic junctions and appending the new Abetifi stops.
- Native location uses `expo-location`; Web uses the browser geolocation API
  through a platform-specific module. Native shifts request foreground then
  background permission and register the top-level `PUG_DRIVER_BG_GPS` task.
  The task reads the persisted active-shift flag, API URL, and JWT before
  sending; transient failures retain only the latest 20 fixes. If background
  permission or task startup is unavailable, foreground GPS remains active
  with an explicit status. End Shift and Sign Out disable sharing before
  stopping updates. Web remains foreground-only.
- Native notifications use `expo-notifications` and register Expo Push tokens
  against the authenticated account. The server batches sends in groups of up
  to 100, filters by alert preferences, and disables tokens Expo reports as
  `DeviceNotRegistered`. Notification taps deep-link to Map, Stops, or
  Notifications. Web continues to use browser notifications and WebSocket
  updates, not Expo remote push.
- Native background location and remote Expo Push require an EAS
  Development/production Build and correctly configured APNs/FCM credentials.
  Expo Go is a foreground/local-notification fallback; a missing EAS project
  ID is reported without crashing. The dev-client package and development
  build profile are configured in `mobile/`.
- History export creates a CSV and opens the native share sheet on Android/iOS;
  Web downloads the CSV with a browser Blob.
- Stops and Home provide direction-aware arrival estimates, optional on-device
  walking-time estimates, QR check-in, crowding reports, and shareable active
  ride links. The History view separates My Trips from today's Campus Runs and
  lets riders rate completed trips. Profile and Stops provide support-ticket
  and Transport Office actions; tickets are visible in the Admin dashboard.
- Theme, text-size, and reduce-motion settings persist locally and synchronize
  to the user's demo profile when the API is reachable.
- Desktop Web is centered in a maximum-width 430 px phone frame.

## Data and production limits

Seeded IDs, sample trips, initial locations, schedule, and telemetry are
fabricated implementation data. The server implements PIN hashing,
role-protected JWT sessions, SQLite persistence, background-location ingest,
and Expo push dispatch, but these do not replace institutional identity
management, enrollment verification, rate limiting, transport-office reset
delivery, audit trails, verified APNs/FCM credentials, database backup/restore,
dispatch failover, or operational monitoring. A production launch requires
field survey, institutional privacy/security review, and deployment-specific
controls.
