# Changelog

## Phase 1

- Added a shared ETA selector with live/scheduled source semantics.
- Added landmark-based stop descriptions and removed raw coordinates from stop cards.
- Improved selected chip and history tab state contrast and selected indicators.
- Added bottom-nav-safe page padding and offline/last-known-data banners.
- Added title-case display names, last-shuttle messaging, and expanded report categories.
- Hid development demo labels behind the demo feature flag.
- Added utility tests for ETA selection, name formatting, bearing, heading smoothing,
  and last-shuttle timing.

## Phase 2

- Added top-down bus markers, stale-position state, route progress, map follow,
  heading-up controls, fading web trails, and multi-bus rendering.

## Phases 3-6

- Added last-shuttle, favorite stop, trip planner, dismissible alerts, and SOS
  location scaffolds; offline transit caching, SMS parsing, locale keys, and role
  guards are implemented with unit tests.
- Existing dark mode, ride ratings, crowding reports, push alerts, driver/admin
  controls, QR history, role protections, and CSV export remain integrated.
- Payment, SMS transport, alerts and demo services are feature/config
  controlled for later backend connections.

## Phases 3-6 completion

- Added explicit Home and Class favorite shortcuts, a feature-flagged mock
  payment flow, and enforced the service-alert mock flag.
- Added AA contrast and accessibility control improvements, centralized stale
  signal detection, and expanded the mobile suite to 49 tests: 40
  behavior-focused tests and nine source-level route smoke checks.
- Added boundary coverage for Ghana service hours, ETA selection, heading wrap,
  stale telemetry, SMS parsing, role authorization, and crowd-report limits.
- Live trip planning, service-alert delivery, payment processing, SMS gateway
  delivery, camera QR scanning, full Twi localization, and runtime-rendered
  screen smoke tests remain documented stubs; see [mobile/AUDIT.md](./mobile/AUDIT.md).

## P0–P3 review follow-up

- Reordered Home around the scheduled next-shuttle state and added independent,
  persistent Home/Class shortcut slots with a stop picker.
- Fixed narrow-screen trip-planner chip overflow; stop options now wrap, retain
  44px targets, expose full accessible names, and use selected-state colors
  that preserve white-on-green contrast in dark mode.
- Prevented a shortcut-picker click from bubbling through to the underlying
  Home/Class action, and added a rendered regression assertion.
- Added a React Native Web patch to prevent native-only `collapsable` props from
  producing a warning toast over the bottom navigation.
- Added a Playwright render suite and 390×844 light/dark captures for Home, Map,
  Stops, History and Profile.
- Restricted ID-document reads to the owner or admin and added server
  verification for anonymous, other-user, owner and admin access.
- Added current verification and security findings in
  [VERIFICATION.md](./VERIFICATION.md) and [SECURITY_FINDINGS.md](./SECURITY_FINDINGS.md).
- Pickup lifecycle, Timetable, directions, onboarding, Help, account deletion,
  quick missed-bus reporting, full localization and broad runtime/bundle audits
  remain unimplemented or unverified; see [mobile/AUDIT.md](./mobile/AUDIT.md).
