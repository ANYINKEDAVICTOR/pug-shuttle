# PUG Shuttle mobile

Expo SDK 58 React Native app for the synthetic campus shuttle demo.

## Local API

Set `EXPO_PUBLIC_API_URL` in `mobile/.env` to the server's reachable LAN URL,
for example `http://192.168.1.25:4000`. Do not use `localhost` from a physical
phone. If the API URL is unset or unreachable, the app clearly labels its
synthetic demo data.

## Android maps

For standalone Android builds, set `GOOGLE_MAPS_ANDROID_API_KEY` in the local
build environment or EAS environment. `app.config.js` passes it to the
`react-native-maps` config plugin. Restrict the key to the Android Maps SDK
and this app's package/signing certificate. iOS uses Apple Maps.

## Checks

```powershell
npm install
npx tsc --noEmit
npm test
npx expo lint
npx expo config --json
npx expo-doctor
```

EAS build profiles are in `eas.json`. Link the app to an EAS project before
building; no project ID or signing credentials are included in this demo.
