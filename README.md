# PUG Shuttle

PUG Shuttle is a cross-platform campus shuttle tracking system for
Presbyterian University, Ghana — Okwahu Campus, Abetifi. The monorepo contains
a TypeScript/Express/WebSocket API backed by SQLite and an Expo Router
application for Android, iOS, and Web.

The project has working authentication, role-protected operations, driver and
hardware GPS ingestion, pickup queues, route estimation, geofenced arrivals,
and live telemetry. It is not yet a production deployment: the campus road
graph and most stop coordinates are estimates pending on-site survey; mobile
push delivery, institutional identity integration, deployment TLS, operational
monitoring, and production security controls still need to be supplied. Do not
use seeded accounts or estimated coordinates for real dispatch.

Read [the architecture](docs/architecture.md), the [merge and rollout
notes](docs/pug-merge-architecture.md), and the [REA evidence limits](docs/rea-investigation-report.md).

## Requirements

- Node.js 22+ and npm
- Android Studio / Android emulator or Expo Go on Android
- Xcode / iOS Simulator on macOS, or Expo Go on iOS
- Modern browser for Expo Web

## Start the full app from the root

Install dependencies once in each project directory:

```powershell
npm install
npm ci --prefix server
npm ci --prefix mobile
```

Configure the server environment as described below, then start both the API
and Expo Web from the repository root:

```powershell
npm run dev
```

The API listens on port 4000 and Expo Web on port 8081. For testing on a phone
connected to the same trusted Wi-Fi, set `EXPO_PUBLIC_API_URL` and
`EXPO_PUBLIC_WS_URL` in `mobile/.env` to the computer's private LAN IP as
described below, then run:

```powershell
npm run dev:lan
```

This starts Expo in LAN mode alongside the API. Allow inbound TCP port 4000
through Windows Firewall on the **Private** network profile if needed; do not
port-forward or expose the development server to the public Internet.

## Start the API

The root `npm run dev` command starts the API with the default host and port.
To configure its environment, copy the root `.env.example` to `server/.env`
and replace the secrets, or set the values in PowerShell before starting. The
server loads `server/.env` when started from that directory. For example:

```powershell
$env:JWT_SECRET = "replace-with-a-random-secret-at-least-32-characters"
$env:TELEMETRY_API_KEY = "replace-with-a-random-vehicle-ingest-key-at-least-24-chars"
$env:INITIAL_ACCOUNT_PIN = "replace-with-a-unique-seed-pin"
```

`SQLITE_DB_PATH` takes precedence; `TRANSIT_DATA_FILE` remains supported as a
legacy path alias. SQLite files and their WAL companions are ignored by Git.
Check `http://127.0.0.1:4000/api/health`.

Seeded accounts are initialized with `INITIAL_ACCOUNT_PIN`; the same configured
PIN is applied to seeded users on first database creation. Local development
defaults to `123456` only when the variable is unset; production startup
requires it. Change it before deployment and require users to change
credentials through an approved account provisioning process. Registration is
currently open for valid Student and Staff identifiers; production should
connect this to the university identity directory or add an institutional
approval workflow.

## LAN setup and Expo

1. Connect the development computer and phone to the same trusted Wi-Fi.
2. Find the computer's private IPv4 address (Windows: `ipconfig`; macOS:
   `ipconfig getifaddr en0`; Linux: `ip -4 addr`).
3. Copy the root `.env.example` to `mobile/.env`, keep only the
   `EXPO_PUBLIC_*` entries, and set both URLs to the computer's LAN IP, e.g.
   `http://192.168.1.25:4000` and `ws://192.168.1.25:4000/ws`. Do not use
   localhost from a physical phone.
4. If the phone cannot reach the API, allow Node.js / inbound TCP port 4000
   through Windows Firewall on the **Private** network profile. Do not
   port-forward the service or expose it to the public Internet.
5. From the repository root, start both the API and Expo in LAN mode:

   ```powershell
   npm run dev:lan
   ```

6. Scan Metro's QR code with Expo Go on Android or the iOS Camera app.

For browser development on the same computer, local `localhost` and
`127.0.0.1` automatically use `http://127.0.0.1:4000` and
`ws://127.0.0.1:4000/ws`; use the root `npm run dev` command above.

The Web map uses Leaflet with OpenStreetMap Street tiles plus Esri Satellite
and Hybrid (satellite imagery with roads/places labels); native Android/iOS
builds use `react-native-maps` with Street, Satellite, and Hybrid modes. Both
maps include zoom, Campus, Town/Fit All, and My Location controls. Tile access
requires an Internet connection.

Set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` to enable Google Maps on Android/iOS and
to prepare Google-based web builds. Without a key, Web uses CARTO Voyager plus
Esri imagery and remains fully functional. Set `TRANSPORT_OFFICE_PHONE` to a
valid international format for the configurable Transport Office Call and
WhatsApp actions.

The map is seeded with University Hostel, BBA / Shekinah Hostel, APSEC Road,
Abetifi Station, Ramseyer / NKA, Kwahu East Assembly, the Main Campus, and
Presby Univ / Pepease Road stops. The campus anchor is `6.6763, -0.7446`.
The Assembly coordinate is sourced from its public
[OpenStreetMap point](https://www.openstreetmap.org/node/13094352617); the
APSEC-area coordinate uses the mapped [Abetifi Presbyterian SHS
geometry](https://www.openstreetmap.org/way/951290342), and the Abetifi
Station point uses the nearby mapped [Abetifi Post Office
point](https://www.openstreetmap.org/node/10779585668) as a vicinity reference.
These are not surveyed road junctions. Other junction positions are
approximate, and graph edge lengths are geodesic estimates rather than
road-snapped distances. All initial stops are therefore marked
**Approximate** until the transport team captures their actual positions.
Admins can open **Edit / Capture Stops** on the Map tab, select or add a stop,
tap/drag a pin or use the device GPS, then save the surveyed location. Saving
updates SQLite, the route graph/polyline, and live WebSocket clients. Do not
rely on these route coordinates for dispatch until they have been field
surveyed.

## Driver background GPS and remote push

Native driver shifts request foreground location first, then background
location. A supported Android/iOS development or production build runs the
`PUG_DRIVER_BG_GPS` task using the Android foreground service / iOS background
location mode; if background permission or task startup is unavailable, the
app falls back to foreground GPS and reports that status. The native task reads
the persisted shift and session before sending fixes and buffers at most the
last 20 fixes while the API is temporarily unavailable. Ending a shift or
signing out disables the task before clearing the session. Web uses browser
geolocation only while the page is active.

Remote push uses Expo Push Service. Set an EAS project ID with `EAS_PROJECT_ID`
in the EAS build environment, configure the Expo project and its APNs/FCM
credentials, and register physical devices. Expo Go supports foreground GPS
and local notifications for development, but not the complete native
background-location and remote-push path. Build and launch a development
client for device testing:

```powershell
cd mobile
eas build --profile development --platform android
eas build --profile development --platform ios
npx expo start --dev-client
```

Set `PUSH_DISPATCH_DRY_RUN=true` in the server environment for automated tests
or safe notification previews; it reports the messages as accepted without
calling Expo. The verifier also injects a fake transport to test batching,
preference filtering, delivery errors, and invalid-token pruning without
contacting Expo.

## Authentication and telemetry

- `POST /api/auth/register`, `/login`, `/guest`, and `/forgot-pin` provide
  account registration, signed JWT sessions, visitor access, and persistent
  Transport Office reset tickets. Student indices accept common slash/hyphen
  variants and are normalized when saved. Admins can review registered
  accounts and remove non-seeded accounts from the Home dashboard; seeded
  system accounts are protected. `POST /api/admin/reset-pin` reviews tickets.
- Driver GPS is accepted only from an authenticated driver with an active
  shift. Hardware trackers post to `/api/telemetry/ingest` with the
  `x-vehicle-key` header. Set a private key with `TELEMETRY_API_KEY`.
- Synthetic movement can be toggled per shuttle by an Admin. A live driver
  shift suppresses simulation for that vehicle; when the shift ends, the
  driver fix is cleared. Hardware tracker fixes expire after a bounded
  freshness window.
- Telemetry and pickup counts are broadcast over `/ws` every two seconds.
  Arrival geofences use the configured stop coordinates and radius.

## Docker

Build and run the API with a persistent data volume:

```powershell
docker build -t pug-shuttle-server ./server
docker run --name pug-shuttle-server -p 4000:4000 `
  -e HOST=0.0.0.0 -e PORT=4000 `
  -e SQLITE_DB_PATH=/app/data/pug-shuttle.db `
  -e JWT_SECRET="replace-with-a-random-secret-at-least-32-characters" `
  -e TELEMETRY_API_KEY="replace-with-a-random-vehicle-ingest-key-at-least-24-chars" `
  -e INITIAL_ACCOUNT_PIN="replace-with-a-unique-seed-pin" `
  -v pug-shuttle-data:/app/data pug-shuttle-server
```

Terminate TLS at a trusted reverse proxy, restrict CORS to the deployed app
origin, protect and back up the SQLite volume, rotate secrets, and add
monitoring and rate limits before any public deployment.

## Verification

```powershell
cd server
npx tsc --noEmit
npm run verify

cd ..\mobile
npx tsc --noEmit
npm run lint
npm test
npm run config:check
```

The API verifier exercises SQLite persistence and map-schema migration,
registration/login, role authorization, GPS and hardware ingest, pickup
count/geofence behavior, real-junction route optimization, stop create/update/
delete and WebSocket route broadcasts, admin operations, push token lifecycle
and dispatch behavior, and authenticated WebSocket telemetry.

## Known production gaps

- Coordinates other than the campus anchor are initial estimates; field survey
  and map validation are mandatory.
- Remote push and background tracking require a configured EAS project,
  APNs/FCM credentials, an EAS Development Build, and explicit driver consent.
  Expo Go and Web fall back to foreground-only location/local notifications.
- There is no real SSO provider, email/SMS reset delivery, account approval,
  rate limiting, audit trail, production database backup/restore process, or
  deployment TLS configuration in this repository.
- Treat the current auth and operational workflows as a deployable prototype
  foundation, not a completed institutional security review.
