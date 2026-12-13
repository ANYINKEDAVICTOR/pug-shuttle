# PUG Shuttle deployment guide

## 1. Deploy the API with persistent storage

1. Push the repository to GitHub and create a Render web service from its
   `render.yaml` blueprint. The service uses `server/`, builds with `npm ci &&
   npm run build`, starts with `npm run start:prod`, and checks
   `GET /api/health`.
2. Attach the persistent disk at `/var/data`. Keep one API instance while using
   SQLite. The service stores its database at `/var/data/pug-shuttle.db` and
   uploaded images at `/var/data/uploads`.
3. Configure these service variables before deploying:
   - `JWT_SECRET`: a private random value of at least 32 characters. Render
     generates one for the blueprint; keep it unchanged between deployments.
   - `TELEMETRY_API_KEY`: a private random vehicle-ingest key of at least 24
     characters. Render generates one for the blueprint.
   - `INITIAL_ACCOUNT_PIN`: set a temporary PIN of at least 6 characters and
     change seeded account credentials after first sign-in.
   - `CORS_ORIGIN`: the exact HTTPS origin of any browser client, without a
     trailing slash. Native Android/iOS builds do not need a browser origin.
   - `SQLITE_DB_PATH=/var/data/pug-shuttle.db` and
     `NODE_ENV=production` (already set in the blueprint).
4. After the health check succeeds, use the Render HTTPS hostname for
   `EXPO_PUBLIC_API_URL` and its secure WebSocket endpoint for
   `EXPO_PUBLIC_WS_URL`, for example `https://pug-shuttle-api.onrender.com` and
   `wss://pug-shuttle-api.onrender.com/ws`. Keep the hostname and WSS scheme
   consistent, and do not put server secrets in Expo variables.

## 2. Build and install Android/iOS apps

From `mobile/`, configure the EAS build environment or update the API URL
placeholders in `eas.json` to the deployed HTTPS/WSS URLs. Then run:

```powershell
npx eas-cli build --platform android --profile preview
npx eas-cli build --platform ios --profile preview
```

The preview Android build is an installable `.apk`; the iOS internal build is
an `.ipa` distributed through its EAS installation link. iOS internal
distribution requires an Apple Developer account and registered device
provisioning. For store-ready builds, use `--profile production` for the
desired platform. Install the Android APK on a test device, and install the iOS
IPA from the EAS link on a provisioned device. Confirm sign-in, map loading,
push permission, and background GPS behavior on physical devices before
releasing.

## 3. Survey Okwahu Campus GPS stops

1. Sign in to the app with an Admin account and open **Map**. Use the map's
   Admin stop-survey controls to select an existing stop.
2. Stand at the actual boarding point and use **Capture GPS** with location
   permission enabled, or tap/drag the stop marker to the correct location.
   Review its stop name, landmark, and route order. Walk/drive the route in
   order and repeat for each stop; do not rely on the current approximate
   coordinates.
3. Save each surveyed stop, confirm its coordinate status changes to
   **surveyed**, then reload the map and verify the stop markers and snapped
   route follow the real road sequence. Record any unsafe or inaccessible
   boarding point for the Transport Office rather than moving it to an
   unverified road position.

## Local development

Run the API from `server/` with `npm run dev`. When `JWT_SECRET` is not set,
the server creates and reuses `server/data/.jwt-secret`; do not delete that
file while local sessions need to remain valid. Copy only the `EXPO_PUBLIC_*`
settings from `.env.example` to `mobile/.env` for local Expo development.
