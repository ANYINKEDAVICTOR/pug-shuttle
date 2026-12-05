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
