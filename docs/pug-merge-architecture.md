# PUG Shuttle clean-room merge architecture

## Source boundary

The implementation was mapped from the supplied local HTML prototype and
user-requested product behavior, not copied from a deployed application.
REA's standalone-HTML analyzer did not accept the file; the browser capture
retained only a URL. The evidence boundary and unverified assumptions are
recorded in [rea-investigation-report.md](./rea-investigation-report.md).

## Product and role mapping

| Prototype concept | Independent implementation |
|---|---|
| Student / Staff | Demo ID+PIN login, live shuttle view, stop pickup, alerts, profile and trip history |
| Driver | Active shift, shift-scoped location publication, boarding count, stop waiting totals, trip break/resume |
| Transport Admin | Fleet status/capacity controls, road condition/reroute endpoint, student/staff service alert |
| Campus login / SSO | Local demo credential validation and explicitly mocked SSO response |
| Route and stop map | A* route graph, platform-specific map rendering, simulated shuttle telemetry |

These are demo workflows; role selectors and IDs are not institutional
authentication. Server-side authorization, audit logging, and organization
management must be designed before production.

## Screens

- **Login:** Student and Staff enter their seeded index/ID and demo PIN; Driver
  and Admin select seeded demo accounts. The SSO button uses the same demo
  validation and does not contact an identity provider.
- **Home:** route, shuttle, ETA, capacity, service hours, rider pickup, and
  connection status. Driver accounts get shift, boarding, break, and waiting
  rider controls. Admin accounts get fleet controls and service-alert compose.
- **Map:** Android/iOS `react-native-maps` and browser SVG share route,
  stop, and telemetry contracts. The bus and ETAs update from `/ws`.
- **Stops:** searchable stop list with ETA, waiting count, and opt-in
  device/browser reminder.
- **History:** date range filters, computed trip count/average duration, and
  CSV share (native) or download (Web).
- **Notifications:** user-scoped feed, read state, mark-all-read, dismissal,
  and permission-gated local notifications.
- **Profile:** assignment, alert switches, dark mode, text size, reduce motion,
  demo role switch, mock SSO, and sign out.

## Graph and A* model

Nodes are University Hostel, Junction B, Admin Block, Valley Road, and Main
Campus. The default 2.4 km route uses Hostel–Junction B–Admin Block–Main Campus.
The 3.1 km alternate uses Hostel–Valley Road–Main Campus. A* orders candidate
nodes by `f = g + h`; congestion multiplies edge traversal cost by two and
blocked edges are excluded. The alternate route is calculated by excluding a
recommended path edge.

The prototype map's pixel coordinates are converted to display coordinates to
support map markers and simulated motion only. They are not actual geospatial
measurements, and route recommendations are not suitable for operational
dispatch until the graph and coordinates are surveyed and validated.

## State and privacy rules

| Entity | Demo state/fields | Rule |
|---|---|---|
| Driver shift | active, start/end time, coordinate, speed, direction, trip state, seats occupied | Only an active shift publishes driver coordinates; ending clears coordinate and speed |
| Pickup | waiting, cancelled, picked_up | Only waiting pickups count toward stop queues; repeated cancellation is rejected |
| Road edge | normal, congested, blocked | Condition change persists and the route is recalculated |
| Notification | user, category, title/message, timestamp, read | WebSocket delivery targets matching demo `userId`; REST supports read and delete |
| Shuttle | driver, route, status, total/occupied seats | Occupancy must not exceed configured capacity |
| Telemetry | moving synthetic position, speed, stop ETAs, seats, per-stop queue | Broadcast every two seconds; simulated bus position is distinct from driver GPS |

`userId` in the WebSocket URL only scopes demo notifications. It does not
authenticate a connection. Local profile settings are kept in AsyncStorage and
sent to the demo profile API when available.

## Project boundaries

- `server/src/astar.ts`: route search, alternatives, path geometry.
- `server/src/store.ts`: schema-v4 seed, atomic JSON persistence, v3 demo data
  replacement.
- `server/src/server.ts`: REST validation, WebSocket broadcast, telemetry
  simulator, role demo, shift privacy, pickup/notification transitions.
- `mobile/src/api.ts`: typed REST requests and WebSocket parser.
- `mobile/src/useTransit.ts`: initial snapshots plus live updates.
- `mobile/src/locationService.native.ts` / `.web.ts`: native location and
  browser geolocation split.
- `mobile/components/ShuttleMap.native.tsx` / `.web.tsx`: native map and
  browser-safe SVG split.
- `mobile/src/exportTrips.native.ts` / `.web.ts`: share sheet and browser
  download split.

## Production prerequisites

Before real campus use, replace demo accounts and local JSON storage with
institution-owned identity, role-based authorization, secure transport,
managed persistence, audit logs, retention controls, abuse limits, and backups.
Validate route graph, surveyed coordinates, bus capacity, operating hours,
driver consent, and student privacy with the university. Add push delivery,
dispatch failover, and monitoring only as separately reviewed services.
