# Decisions

- **No new heavy dependencies** were added in this upgrade.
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
