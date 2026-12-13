# Decisions

- No new runtime dependencies were added for the P0/P1 changes. Playwright and
  patch-package are development dependencies used for rendered verification and
  the narrow React Native Web compatibility patch.
- **DEMO_MODE** defaults to true only for Expo development builds and false
  for production unless `EXPO_PUBLIC_DEMO_MODE=true` is explicitly set.
- ETA values use live GPS first. If live telemetry is unavailable, stop arrival
  data remains scheduled and is visibly labeled in its source.
- Service hours are centralized in `mobile/src/config.ts` and use
  `Africa/Accra`.
- Initial stop coordinates remain approximate until field survey. The UI uses
  landmark descriptions instead of raw coordinates.
- Multi-bus and feature scaffolds use existing REST/WebSocket data where
  available. External provider integrations remain disabled without a backend
  contract.
- SMS keyword parsing and Twi locale strings are implemented; Twi copy requires
  native-speaker review and SMS delivery requires Transport Office backend.
- Payment UI/providers remain mock-only while `EXPO_PUBLIC_PAYMENTS` is false.
- Offline cache stores only stops, routes, graph and the latest bus snapshot.
- Home/Class shortcuts are local-only: the first saved stop is Home and the
  second is Class. Further saved stops remain ordinary favorites.
- Payment UI is hidden unless `EXPO_PUBLIC_PAYMENTS=true`; when enabled it uses
  mock approvals only and never charges. Production checkout requires server
  endpoints and a verified provider webhook.
- Service alerts use the mock only when `EXPO_PUBLIC_ALERTS_MOCK` is enabled;
  live alert delivery requires `GET /api/service-alerts`.
- Live trip-time estimates require a route-planning endpoint. The current
  planner shows local wait/ride/walk estimates; ride and walk durations are
  not provider-backed.
- Driver check-in retains manual pickup-code entry until a camera dependency,
  permission flow, and device scan tests are added. The existing server boarding
  endpoint remains the source of trip/History updates.
- Screen smoke coverage currently parses each route module and checks its
  default export and primary UI marker; it does not claim to mount/render native
  screens. Accessibility contrast is automated, while screen-reader validation
  remains a physical-device check.
- Twi translation currently covers a small shared-key set only. Full screen
  localization and native-speaker review remain required before claiming
  complete bilingual UI.
- The Home and Class shortcut slots are independent local preferences; the
  first two legacy favorites are used as a one-time migration source.
- Trip-planner route choices wrap in two columns rather than horizontally
  scrolling, so full stop names remain readable at 390px.
- REA's local Chromium scenario was used for the student-demo Home DOM and
  accessibility capture. Since its scenario default viewport differed from
  the required phone viewport and no network/event families were retained, the
  390×844 light/dark visual checks use local Playwright captures; no REA
  runtime-network or production-bundle claims are made.
- Help, timetable, onboarding, account deletion, missed-bus reporting, and the
  expanded pickup lifecycle are recorded as stubs rather than simulated as
  completed behavior.
- No commits were created in this pass: the nested mobile worktree already
  contained broad modified/deleted/untracked project files, including an
  untracked `.env`. To avoid committing pre-existing or secret-bearing changes,
  this work remains in the working tree for selective feature-group staging.
