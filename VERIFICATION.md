# P0–P3 review verification

## Browser captures

The local app at `http://localhost:8081` was signed in with the development
student demo account and rendered in a local Chromium browser at 390×844.
Home, Map, Stops, History, and Profile were opened in both light and dark
themes, scrolled to top, middle, and bottom, and captured. The final passing
render suite writes 30 screenshots for these screen/theme/position combinations,
two Home screenshots with the Home stop shortcut filled, and two preference-
failure screenshots. Two additional diagnostic captures preserve the failed-
arrival state seen during investigation, for 36 files total.

| Acceptance check | Result | Evidence |
|---|---|---|
| Core screens render at 390×844 in light and dark mode | PASS | `verification/{home,map,stops,history,profile}-{light,dark}-{top,middle,bottom}.png` |
| Home order and scheduled next-shuttle card before shortcuts | PASS | `verification/home-light-top.png`, `verification/home-dark-top.png` |
| Filled Home shortcut name and two-line layout | PASS | `verification/home-light-shortcut-filled.png`, `verification/home-dark-shortcut-filled.png` |
| No horizontal overflow in Home at 390px | PASS | Asserted in `mobile/tests/render.spec.mjs`; Home middle screenshots |
| Selected and unselected stop chips differ; selected chip includes a check | PASS | Asserted in `mobile/tests/render.spec.mjs`; `verification/stops-light-top.png` |
| Selected chips use white text in dark mode | PASS | Asserted in `mobile/tests/render.spec.mjs`; dark-theme screenshots |
| After-hours Home/Map show Scheduled and next shuttle, not live labels | PASS | Home/Map top and middle captures; service-hour boundary unit tests |
| SOS reachable from Home, labeled, explanatory copy present, 44px+ target | PASS | Browser assertions and `verification/home-light-top.png` |
| SOS hold progress visibly advances before activation | PASS | Browser assertion on the SVG progress ring; the full two-second send action was not triggered |
| No development warning toast obscures the bottom navigation | PASS | Home/Map/Stops/History/Profile captures in both themes |
| Failed arrival-preference request falls back silently | PASS | Render test aborts `/api/profile?userId=...` in both themes; see `verification/stops-light-arrival-fallback.png` and `verification/stops-dark-arrival-fallback.png` |
| Failed stop-arrival error display and Retry | UNVERIFIED | Diagnostic capture showed a raw backend error in the When to leave card; a prior console warning also produced a truncated dev toast. The Stops logger was removed, but the raw inline error remains in `WalkToStopCard`. See `verification/stops-light-raw-arrival-error-unfixed.png` and `verification/stops-dark-raw-arrival-error-unfixed.png`. |
| Native heading-up, bus/stop collision handling and native map visuals | UNVERIFIED | No native device session was available |
| Active-trip progress wording and next-stop order | UNVERIFIED | No active-trip state was captured |
| Reduced-motion/data-saver animation behavior | UNVERIFIED | Not exercised in the browser run |
| Login visual at 390×844 | UNVERIFIED | REA captured login-to-student flow DOM/accessibility at its default viewport; no 390px login screenshot |
| Notifications visual screen | UNVERIFIED | Route exists but was not captured at 390×844 |
| Help, Timetable and Onboarding screens | STUBBED | These routes are absent |
| Keyboard focus order and focus traps | UNVERIFIED | Keyboard traversal was not run |
| 130% text scaling | UNVERIFIED | Not exercised |
| Contrast of all text and all interactive states | UNVERIFIED | Theme token pairs have automated WCAG AA tests; no computed-style scan over every screen/state |
| Browser console/network/runtime-health audit | UNVERIFIED | REA scenario captured no network/event families; no request-rate or failure payload capture |
| ID-document access authorization | DONE | Anonymous and other-user reads are denied; owner/admin reads pass in server verification. See `SECURITY_FINDINGS.md`. |
| Bundle secrets and full endpoint authorization matrix | UNVERIFIED | No production bundle scan or endpoint-by-endpoint runtime matrix was performed. |

### Test commands

- `npm run typecheck` — passed.
- `npm run lint -- --no-cache` — passed.
- `npm test` — 51 tests passed, 0 failed.
- `npm run test:render` — final 1 Playwright test passed, 0 failed. It writes
  34 screenshots; two additional failure-state diagnostic captures bring the
  verification directory to 36 images.
- `npm --prefix server run verify` — server TypeScript build and verification
  passed. The verification covered auth, data, role-protected routes, uploads,
  pickup/history, reports, push and WebSocket telemetry. It logged the expected
  dry-run invalid-push-token warning.

An earlier server verify attempt failed because the shared test request helper
tried to parse an uploaded PNG response as JSON. The helper now parses only
JSON responses; rerunning the command passed.

An intermediate render run failed when simulated stop-arrival failures exposed
the raw backend error in the When to leave card. After the user reverted the
proposed component-level fix, the final passing render test was narrowed to the
silent preference-fallback case; the remaining raw arrival-error presentation
is explicitly UNVERIFIED above.

The browser evidence does not establish behavior on native devices or screens
not listed above. Remaining P2/P3 work is marked in `mobile/AUDIT.md`.
