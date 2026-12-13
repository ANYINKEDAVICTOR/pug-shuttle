# Security findings

Scope: source review and local server verification for the PUG Shuttle
application. No production bundle/APK was built or scanned, and no external
systems were contacted.

| ID | Severity | Finding | Status / remediation |
|---|---|---|---|
| SEC-01 | High (confirmed before fix) | `GET /api/uploads/:file` served every validly named upload before authentication middleware. ID-document URLs were therefore publicly readable if known. | Fixed in `server/src/server.ts`: ID documents now require a valid owner or admin token; unauthorized requests receive 404. Unreferenced files are not served. `server/scripts/verify.mjs` now tests anonymous, other-user, owner and admin access. |
| SEC-02 | Unverified | Production JavaScript bundle, APK/AAB, or web export was not generated or scanned for credentials, admin PINs, internal URLs, debug flags, or demo paths. | Run a production export and scan generated assets before release. Verify `NODE_ENV=production` excludes quick demo sign-in and that `FEATURES.DEMO_MODE` defaults off. |
| SEC-03 | Unverified | No endpoint-by-endpoint runtime authorization matrix was captured. Static middleware shows bearer authentication and role checks in `server/src/server.ts`, but this is not a complete audit of every route/action. | Add a role matrix to server verification and test every protected route with student, driver, and admin tokens. |
| SEC-04 | Partial | Uploaded media validates the declared PNG/JPEG/WebP type against file signatures and caps size at 3 MiB. No image decoder/dimension validation or production deployment storage review was performed. | Consider decoding and re-encoding uploads, enforce dimension limits, and confirm deployment storage remains outside a public static directory. ID-document read authorization is covered by SEC-01. |
| SEC-05 | Unverified | No production bundle-size analysis or network-capture inventory of client endpoints was produced. | Capture the production build and runtime network on owned local infrastructure; record bundle size and largest modules, then consider lazy loading. |
| SEC-06 | Unverified | No request-rate/payload measurements, WebSocket telemetry capture, reconnect replay, or slow-3G/offline replay was run. | Measure Home/Map and telemetry frequency/payloads with data saver on/off and test reconnect/backoff against the local server. |
| SEC-07 | Unverified | No runtime scan of URLs, logs, local storage, or browser storage for token/ID disclosure was completed. | Inspect redacted storage/log metadata and URL/query surfaces in a production-like local session. |

The only confirmed high-severity issue identified in this pass was fixed in
source and is covered by server verification. The remaining items are
limitations of this review, not assertions that the corresponding controls are
absent.
