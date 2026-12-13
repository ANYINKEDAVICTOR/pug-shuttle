# Phases 3–6 completion audit

Statuses below describe the current working UI and services. A stub is called
out explicitly rather than presented as completed live integration.

| Item | Status | Evidence |
|---|---|---|
| Last-shuttle banner | DONE | [src/serviceTime.ts](./src/serviceTime.ts) calculates service status in `Africa/Accra`; [app/(tabs)/index.tsx](./app/(tabs)/index.tsx) displays it. Boundary tests cover before 07:00, 07:00, 19:15, 20:00, and offset timestamps in [tests/transit-utils.test.mjs](./tests/transit-utils.test.mjs). |
| Favorites (Home/Class shortcuts) | DONE | [app/(tabs)/index.tsx](./app/(tabs)/index.tsx), [src/favorites.ts](./src/favorites.ts), and [src/favoriteShortcuts.ts](./src/favoriteShortcuts.ts): persisted local favorites; the first is Home and the second is Class. |
| Trip planner | STUBBED — the UI works with live/scheduled wait data but ride and walk durations are estimates. Live routing needs `GET /api/trips/plan?fromStopId=…&toStopId=…`. | [components/TripPlannerCard.tsx](./components/TripPlannerCard.tsx) |
| Service alerts banner | STUBBED — dismissible banner works against the flagged mock; live campus alerts need `GET /api/service-alerts`. | [src/alertsService.ts](./src/alertsService.ts), [app/(tabs)/index.tsx](./app/(tabs)/index.tsx) |
| Pull-to-refresh | DONE | Refresh controls call the transit refresh flow on Home, Map, and Stops: [app/(tabs)/index.tsx](./app/(tabs)/index.tsx), [app/(tabs)/map.tsx](./app/(tabs)/map.tsx), [app/(tabs)/stops.tsx](./app/(tabs)/stops.tsx). |
| Last-updated indicator | DONE | [components/ui.tsx](./components/ui.tsx) refreshes the “Last updated Ns ago” label; [src/useTransit.ts](./src/useTransit.ts) supplies the cache/live timestamp. |
| SOS hold button | DONE | [components/SafetyButton.tsx](./components/SafetyButton.tsx) requires a two-second hold, requests location, and opens WhatsApp or SMS with a location message. The user confirms sending in the external app. |
| Report-a-problem categories | DONE | [components/SupportTicketForm.tsx](./components/SupportTicketForm.tsx) offers all five categories and attaches bus ID/time; [src/api.ts](./src/api.ts) submits them. |
| Rate-this-ride | DONE | [app/(tabs)/history.tsx](./app/(tabs)/history.tsx) offers quick and detailed ratings after completed rides. |
| Dark mode (including map) | DONE | [src/settings.tsx](./src/settings.tsx), [app/(tabs)/profile.tsx](./app/(tabs)/profile.tsx), [constants/Colors.ts](./constants/Colors.ts), and native/web map renderers support system/manual themes and dark map styling. |
| Seat bar, crowd aggregation, and rate limit | DONE | Home displays occupancy and Light/Moderate/Full reports, aggregation counts/age, and the two-minute per-user/per-bus cooldown. Client logic: [src/crowding.ts](./src/crowding.ts); server enforcement and aggregation: [../server/src/server.ts](../server/src/server.ts). |
| Data-saver mode | DONE | Profile toggle and slow-connection suggestion: [app/(tabs)/profile.tsx](./app/(tabs)/profile.tsx), [src/network.ts](./src/network.ts); polling, animation, and map behavior adapt in [src/useTransit.ts](./src/useTransit.ts), [app/(tabs)/stops.tsx](./app/(tabs)/stops.tsx), and the map components. |
| Offline cache and banner | DONE | [src/useTransit.ts](./src/useTransit.ts) caches routes, stops, graph, bus telemetry, and last update time, then retries with exponential backoff; [components/ui.tsx](./components/ui.tsx) displays the offline banner. |
| SMS fallback parser | DONE — parser/formatter are implemented and tested. | [src/smsFallback.ts](./src/smsFallback.ts), [tests/phases345.test.mjs](./tests/phases345.test.mjs). Carrier delivery/arrival replies remain stubbed and need `POST /api/sms/arrival` plus a Ghana SMS gateway. |
| i18n (English + Twi) | STUBBED — English/Twi key translations exist, but most screen copy is not localized and there is no locale selector. No backend endpoint is needed; complete translation coverage and native-speaker review remain. | [src/i18n.ts](./src/i18n.ts) |
| Payments scaffold | DONE — when `EXPO_PUBLIC_PAYMENTS=true`, Profile exposes a mock-only MTN MoMo/Telecel Cash flow and clearly states that no charge is made. | [app/(tabs)/profile.tsx](./app/(tabs)/profile.tsx), [src/payment.ts](./src/payment.ts) |
| Live payment processing | STUBBED — provider authorization and verified status need `POST /api/payments/checkout`, a provider callback/webhook, and `GET /api/payments/:reference`. | [src/payment.ts](./src/payment.ts) |
| Push/arrival alerts | DONE | Preferences are opt-in after an explanation; selected arrival lead times and route-delay notices schedule local notifications: [app/(tabs)/profile.tsx](./app/(tabs)/profile.tsx), [app/(tabs)/stops.tsx](./app/(tabs)/stops.tsx), [app/notifications.tsx](./app/notifications.tsx). |
| Driver controls | DONE | Driver-only shift, break, full, delayed, and check-in actions are in [app/(tabs)/index.tsx](./app/(tabs)/index.tsx); role and server action guards are exercised by the application and server verification. |
| QR/manual check-in feeding History | STUBBED — manual pickup-code and QR-payload entry create boarded trips and History entries; live camera scanning is not installed because the project has no camera dependency/device-permission setup. The existing boarding endpoint is `POST /api/pickups/:id/board`; scanning itself needs no new backend endpoint. | [src/driverCheckin.ts](./src/driverCheckin.ts), [app/(tabs)/index.tsx](./app/(tabs)/index.tsx), [app/(tabs)/history.tsx](./app/(tabs)/history.tsx) |
| Admin analytics + CSV | DONE | Analytics include demand by stop/hour, wait, ratings, and reports; admin UI exports CSV: [app/(tabs)/index.tsx](./app/(tabs)/index.tsx), [src/adminAnalytics.ts](./src/adminAnalytics.ts), [server/src/server.ts](../server/src/server.ts). |
| Role guards | DONE | Client routes/actions use [src/roleGuard.ts](./src/roleGuard.ts); server endpoints enforce role authorization in [server/src/server.ts](../server/src/server.ts). |
| Accessibility | DONE for implemented source requirements | Icon controls have labels/44px targets, semantic theme pairs are AA-tested, and text-scale/layout behavior is implemented in [components/ui.tsx](./components/ui.tsx), screens, and [tests/accessibility.test.mjs](./tests/accessibility.test.mjs). Physical-device screen-reader review is not automated. |
| Per-screen smoke tests | STUBBED — nine route tests validate TSX parsing, default screen exports, and primary UI markers. Manual browser navigation also loaded Login, Home, Map, Stops, History, Profile, Notifications, shared ride, and not-found routes; automated screen mounting/runtime assertions still need a rendering harness. | [tests/screen-smoke.test.mjs](./tests/screen-smoke.test.mjs) |

## Verification

The existing mobile suite contains 51 passing unit/source tests. The browser
render suite is reported separately because it runs in Playwright. Typecheck and
uncached lint passed in the last recorded run.

## P0–P3 review follow-up

This section supersedes earlier completion claims where visual/runtime evidence
is now required. Screenshots below are 390×844 Playwright captures from the
local app, signed in as the student demo. `light` and `dark` were both checked
at the top, middle, and bottom of Home, Map, Stops, History, and Profile.

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Arrival-preference failure fallback | DONE | A rendered test aborts the profile-preferences request in light and dark mode and confirms no raw preference error appears; see [stops-light-arrival-fallback.png](../verification/stops-light-arrival-fallback.png) and [stops-dark-arrival-fallback.png](../verification/stops-dark-arrival-fallback.png). |
| Failed-arrival error presentation, full message and Retry | UNVERIFIED | A failed-arrivals diagnostic capture showed the raw backend error inline in `WalkToStopCard` (and, before removing the `console.error` in Stops, an Expo warning toast). The toast logging was removed from Stops; the inline raw message remains in the component. See [stops-light-raw-arrival-error-unfixed.png](../verification/stops-light-raw-arrival-error-unfixed.png). |
| Chip/segmented-control selected and unselected states | DONE | Selected/unselected styles and selected check are asserted by [render.spec.mjs](./tests/render.spec.mjs); see [history-light-top.png](../verification/history-light-top.png), [stops-light-top.png](../verification/stops-light-top.png), and their dark captures. |
| SOS on Home and Profile, two-second hold protection | UNVERIFIED | The rendered test checks Home visibility, explanatory copy, 44px target and changing hold-ring progress; Profile placement is visible in [profile-light-middle.png](../verification/profile-light-middle.png) and [profile-dark-middle.png](../verification/profile-dark-middle.png). Full two-second activation was not triggered during browser verification. |
| After-hours Home/Map scheduled state and Accra time | DONE | Unit boundary coverage is in [transit-utils.test.mjs](./tests/transit-utils.test.mjs); after-hours Home and Map captures show Scheduled/Next shuttle without live labels: [home-light-top.png](../verification/home-light-top.png), [map-light-middle.png](../verification/map-light-middle.png), and dark equivalents. |
| Map overlays, one marker per bus, stop collisions, native heading-up | UNVERIFIED | Web controls and scheduled-state map are visible in [map-light-middle.png](../verification/map-light-middle.png) and [map-dark-middle.png](../verification/map-dark-middle.png). Native rotation and collision behavior were not visually tested on a device. |
| Direction-aware progress and two-line stop names | UNVERIFIED | No capture in this run shows an active trip with a next stop; see [map-light-middle.png](../verification/map-light-middle.png). |
| Remove confusing labels, one ID upload action, arrival-alert CTA | UNVERIFIED | Profile shows the SOS, notifications and current upload controls in [profile-light-middle.png](../verification/profile-light-middle.png); the alert CTA and duplicate-control absence were not separately asserted. |
| Reduced-motion/data-saver animation behavior | UNVERIFIED | Not exercised in the browser run. |
| Home order, ETA visibility, Home/Class shortcut slots | DONE | [home-light-top.png](../verification/home-light-top.png) shows the scheduled card before the shortcuts; [home-light-shortcut-filled.png](../verification/home-light-shortcut-filled.png) and [home-dark-shortcut-filled.png](../verification/home-dark-shortcut-filled.png) show the filled Home slot. |
| Pickup request lifecycle | STUBBED — mock/server lifecycle states and transition tests are not implemented. | Existing `POST /api/pickups`/`DELETE /api/pickups/:id` need lifecycle support plus `PATCH /api/pickups/:id/status` for acknowledged, on-the-way, picked-up, and expired transitions. |
| Timetable (today and schedule variants) | STUBBED — no Timetable route/screen is present. | Needs timetable config or `GET /api/timetable?date=...`; cache persistence is also needed. |
| Directions to stop and walking line | STUBBED — no deep-link directions action/walking route is connected. | Deep-link support is client-only; walking-line routing needs a provider or `GET /api/directions/walking?origin=...&destination=...`. |
| First-run onboarding and explained permission requests | STUBBED — no onboarding route/first-run gate is present. | No backend required; local persistence and permission-explanation screens are missing. |
| Help screen and contacts | STUBBED — no Help route is present. | No backend required if contacts/hours are supplied through app config. |
| Account basics, privacy note, delete-account flow | STUBBED — requested profile flows are not implemented. | Needs authenticated `PATCH /api/account`, `DELETE /api/account`, and `POST /api/account/pin` contracts. |
| One-tap “Bus didn't come” report | STUBBED — no stop-card quick-report action. | Extend `POST /api/support/tickets` to accept a structured missed-bus report (stop, scheduled departure, time, and bus ID), or add `POST /api/reports/missed-bus`. |
| New-control accessibility, 130% scale and complete localization | UNVERIFIED | Render checks cover core screens at 390×844 and SOS touch size; no 130% scale run or full screen-reader audit was captured. Existing Twi strings remain incomplete and require native review. |
| Rendered screen smoke coverage | UNVERIFIED | One Playwright test mounts five core screens in both themes and writes 30 top/middle/bottom captures, two filled-shortcut captures, and two preference-failure captures. Login, Notifications, Help, Timetable and Onboarding were not captured at 390×844 in this run. |

### Verification evidence

| Check | Evidence |
|---|---|
| Home ordering, next-shuttle visibility, empty/filled shortcuts | [home-light-top.png](../verification/home-light-top.png), [home-light-shortcut-filled.png](../verification/home-light-shortcut-filled.png), [home-dark-shortcut-filled.png](../verification/home-dark-shortcut-filled.png) |
| Map controls and dark tile rendering | [map-light-middle.png](../verification/map-light-middle.png), [map-dark-middle.png](../verification/map-dark-middle.png) |
| Stops filters and cards | [stops-light-top.png](../verification/stops-light-top.png), [stops-dark-top.png](../verification/stops-dark-top.png) |
| History selection and completed rides | [history-light-top.png](../verification/history-light-top.png), [history-dark-top.png](../verification/history-dark-top.png) |
| SOS/notification/profile controls | [profile-light-middle.png](../verification/profile-light-middle.png), [profile-dark-middle.png](../verification/profile-dark-middle.png) |
| Automated browser interactions and responsive overflow | [render.spec.mjs](./tests/render.spec.mjs) |

The REA tool catalog is inventoried in [MCP_TOOLS.md](../MCP_TOOLS.md). A
controlled REA scenario captured the signed-in student's Home DOM and
accessibility tree, but at REA's default viewport and without network/event
families. Request rates, the failed preference response payload/status, the
production bundle, full endpoint authorization matrix, keyboard focus order,
and 130% text scaling remain UNVERIFIED. ID-document authorization and
server-side image type/size checks were reviewed and are covered by server
verification; see [SECURITY_FINDINGS.md](../SECURITY_FINDINGS.md).

The final evidence directory contains 36 screenshots: 34 generated by the
passing render suite and two diagnostic captures of the failed-arrival state.
