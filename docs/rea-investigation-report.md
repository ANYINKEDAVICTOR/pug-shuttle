# PUG Shuttle investigation report

## Scope and evidence boundaries

The target supplied for this project pivot was the local blueprint
`PUG_SHUTTLE_Modern_UI.html` in the user's Downloads folder. It is an HTML
prototype, not a shipped mobile app or production backend.

The REA JavaScript-application analyzer rejected the standalone HTML file
because that workflow accepts an application directory or `.asar`, not a
single HTML document. A controlled REA browser capture loaded the local
blueprint URL, but retained only the URL rather than a DOM or screenshot.
Capture reference: `ev_34961ea15cef75b5fef0a9101ef4ec5bf906980ec74ab5277220a13229d13d6d`.
That capture does **not** establish runtime behavior.

The prototype findings below come from direct, read-only inspection of the
user-supplied HTML source (629 lines; embedded CSS and image data are on line 4;
interactive logic begins around line 111; screen/workbench markup begins around
line 279). They are not represented as REA analyzer output. Two embedded JPEG
photos were extracted to `mobile/assets/images/okwahu-campus-1.jpg` and
`mobile/assets/images/okwahu-campus-2.jpg`. The referenced external
`assets/pug-crest.png` was not present; the inline SVG crest is the available
fallback.

The blueprint is a design reference, not authority for actual road geometry,
campus coordinates, identity data, or operational service behavior.

## Findings confirmed by source inspection

### Product, visual system, and flows

- The prototype brands the product for Presbyterian University, Ghana,
  Okwahu Campus, Abetifi, and uses the motto “Discipline in Leadership.”
- Its principal roles are Student, Staff, Driver, and Transport Admin.
- The visual system uses emerald `#16734B`, navy `#153B67`, red `#D94A52`,
  gold `#E8B94F`, background `#F3F6F8`, and dark text `#14251F`, with
  corresponding dark-surface styles and gradient accents.
- The screens/flows include campus login, student/staff shuttle information,
  live route/stop map, trip history, driver shift/boarding/break controls, and
  admin fleet/road-condition operations.
- The source embeds two JPEG campus images. A separate crest file was
  referenced but unavailable in the supplied Downloads folder.

### Graph and route behavior

The prototype's map model contains these nodes:

1. University Hostel
2. Junction B
3. Admin Block
4. Valley Road
5. Main Campus

The modeled edges are:

| Edge | Distance |
|---|---:|
| Hostel – Junction B | 0.9 km |
| Junction B – Admin Block | 0.8 km |
| Admin Block – Main Campus | 0.7 km |
| Hostel – Valley Road | 1.3 km |
| Valley Road – Main Campus | 1.8 km |

This yields a 2.4 km default path through Junction B and Admin Block, and a
3.1 km alternative through Valley Road. The prototype presents congestion as a
2x traversal-cost multiplier and a blocked edge as unavailable. Its route
workbench uses the A* `f = g + h` model and shows a Junction B example with
`g=0.9`, `h≈1.45`, `f≈2.35`; the heuristic is based on the drawing's map
coordinates, not real distance.

### Data and operational state

- The prototype seed demonstrates three shuttles, student/staff accounts,
  drivers, an admin, sample trip rows, stop-level pickup/waiting information,
  and service alerts.
- The intended state transitions include Driver shift start/end; active-shift
  driver location sharing; rider pickup requests and cancellation; road
  condition updates followed by route recalculation; and shuttle status/capacity
  updates.
- The prototype explicitly treats its Okwahu map coordinates as simulated and
  calls for surveyed campus locations before real operation.

The API schema, persistence guarantees, notification delivery, exact demo
credentials, WebSocket cadence, and detailed transition validation in this
repository are implementation choices. They are not recovered source
protocols.

## Clean-room implementation mapping

The local implementation uses a separately designed Node/TypeScript REST and
WebSocket service with synthetic JSON state, an A* graph, demo Student/Staff/
Driver/Admin roles, and a two-second telemetry simulator. The browser map uses
an SVG schematic; Android/iOS use `react-native-maps`. Driver coordinates are
published only for an active shift. See [architecture.md](./architecture.md)
for the endpoint and data contracts.

The implementation preserves the prototype route's node/edge labels,
distances, congestion multiplier, blocked-edge behavior, and example map
geometry. The generated latitude/longitude values are only a conversion from
the prototype drawing; they are not validated campus coordinates.

## Not inspected / unresolved

- No authorized Android APK, iOS IPA, production JavaScript bundle, or HAR
  traffic capture was supplied for the PUG shuttle product.
- No production PUG Shuttle backend, API, database, authentication provider,
  fleet device, or push-notification service was available for inspection.
- REA did not retain DOM, screenshot, or interaction evidence from the local
  HTML browser capture; direct source reading is the only evidence for the
  prototype findings above.
- The external crest image was absent; the implementation uses the inline SVG
  fallback rather than claiming to have extracted the PNG.
- Campus stop coordinates, road connectivity, actual shuttle capacities,
  schedules, identities, and service policies require confirmation by the
  university before anything beyond synthetic demonstration.

No finding in this report should be interpreted as runtime observation of a
deployed shuttle service or as access to private product internals.
