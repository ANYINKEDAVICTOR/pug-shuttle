# PUG Shuttle architecture notes

## Stack

- **Mobile/web:** Expo 58, Expo Router, React Native 0.88 / React 19, strict
  TypeScript. Native uses `react-native-maps`; web uses Leaflet and
  OpenStreetMap/Esri tiles.
- **Backend:** Express, `ws`, strict TypeScript, SQLite. REST and WebSocket
  endpoints provide authentication, telemetry, stops, routes, trips, ratings,
  support, profiles, notifications, and driver operations.
- **State:** AsyncStorage persists sessions and preferences. `useSettings`
  owns theme, text scale, reduced motion, account, and offline state.
  `useTransit` owns the fleet, stops, routes, road graph, connection state,
  and REST/WebSocket refresh. Screen state is local React state.

## Screens

- Login: password/mock-SSO/guest registration and role selection.
- Home: role-aware dashboard, live next stop/ETA, pickup, trip and fleet
  controls, and admin/driver operations.
- Map: Live route and stop visualization, map type controls, stop survey tools,
  and vehicle progress.
- Stops: stop search, direction filtering, arrival alerts, walking estimates,
  boarding, and support actions.
- History: personal/campus trips, range metrics, CSV export, and ride ratings.
- Profile: account, identity/media, preferences, notification and Transport
  Office actions.
- Notifications and public ride-share are supporting routes.

## Data flow

The Home/Map/Stops screens consume `useTransit`. The initial fleet and stop
data come from `mockData`; REST refreshes routes, stops, graph and telemetry,
and the WebSocket broadcasts telemetry every two seconds. Stop waiting counts
and vehicle positions are merged into local state.

The server provides stop ETAs and 15-minute prototype schedule predictions.
Timetable values are approximate and must not be used for dispatch without an
official Ghana timetable. Map geometry is estimate-only until field survey.

## Upgrade additions

The app now centralizes feature flags and ETA/heading utilities, caches the
latest transit snapshot for offline reuse, and exposes favorites, alerts,
trip planning, SMS parsing, role guards, and locale/payment scaffolds. Native
and web maps share bus/stops data but keep platform-specific rendering.

## Role surfaces

- Student/Staff: tracking, pickups, trip history, support and profile.
- Driver: shift controls, boarding queue, GPS, capacity and status.
- Admin: stop survey, fleet/simulation controls, accounts, alerts, reset tickets,
  support and CSV-related operations.
