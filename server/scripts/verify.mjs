import assert from "node:assert/strict";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import WebSocket from "ws";
import { createTransitServer } from "../dist/server.js";
import { ExpoPushDispatcher } from "../dist/pushDispatcher.js";
import { SqliteTransitStore } from "../dist/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const database = path.join(os.tmpdir(), `pug-shuttle-verify-${process.pid}.db`);
const vehicleKey = "verify-vehicle-key-which-is-long-enough";
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "verify-jwt-secret-that-is-long-enough-for-hmac";
process.env.TELEMETRY_API_KEY = vehicleKey;
process.env.INITIAL_ACCOUNT_PIN = "123456";
process.env.PUSH_DISPATCH_DRY_RUN = "true";

const pushMessages = [];
let invalidPushToken = "";
const pushDispatcher = new ExpoPushDispatcher({
  transport: async (messages) => {
    pushMessages.push(...messages);
    return messages.map((message) => message.to === invalidPushToken
      ? { status: "error", message: "Device is not registered.", details: { error: "DeviceNotRegistered" } }
      : { status: "ok" });
  },
});

const pushFixture = (index) => ({
  to: `ExponentPushToken[test-${index}]`,
  title: "Test",
  body: "Test body",
  sound: "default",
  priority: "high",
  channelId: "shuttle-alerts",
  data: { route: "/map", shuttleId: "PUG 01", stopId: "stop-main-campus" },
});

const dryRunDispatcher = new ExpoPushDispatcher({
  dryRun: true,
  transport: async () => { throw new Error("Dry-run must not invoke transport."); },
});
assert.equal((await dryRunDispatcher.send([pushFixture(0)])).sent, 1);
const batches = [];
const batchingDispatcher = new ExpoPushDispatcher({
  transport: async (messages) => {
    batches.push(messages.length);
    return messages.map(() => ({ status: "ok" }));
  },
});
assert.equal((await batchingDispatcher.send(Array.from({ length: 205 }, (_, index) => pushFixture(index)))).sent, 205);
assert.deepEqual(batches, [100, 100, 5]);
const offlineDispatcher = new ExpoPushDispatcher({
  transport: async () => { throw new Error("offline"); },
});
const offlineResult = await offlineDispatcher.send([pushFixture("offline")]);
assert.equal(offlineResult.failed, 1);
assert.deepEqual(offlineResult.errors, ["offline"]);

async function startService(databaseFile = database) {
  const service = await createTransitServer(databaseFile, { pushDispatcher });
  service.server.listen(0, "127.0.0.1");
  await once(service.server, "listening");
  const address = service.server.address();
  assert.ok(address && typeof address !== "string");
  return {
    ...service,
    baseUrl: `http://127.0.0.1:${address.port}`,
    port: address.port,
  };
}

async function stopService(service, sockets = []) {
  for (const socket of sockets) {
    if (socket.readyState !== WebSocket.CLOSED) socket.close();
  }
  await Promise.all(sockets.map((socket) => socket.readyState === WebSocket.CLOSED
    ? Promise.resolve()
    : once(socket, "close").then(() => undefined)));
  await new Promise((resolve, reject) => service.server.close((error) => error ? reject(error) : resolve()));
}

async function request(baseUrl, endpoint, options = {}, token) {
  const headers = {
    ...(options.body ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };
  const response = await fetch(`${baseUrl}${endpoint}`, { ...options, headers });
  const payload = response.status === 204 || !response.headers.get("content-type")?.includes("application/json")
    ? null
    : await response.json();
  return { response, payload };
}

function json(method, value, headers = {}) {
  return { method, headers, body: JSON.stringify(value) };
}

function socketMessage(socket, expectedType = "telemetry", timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for WebSocket ${expectedType}.`)), timeoutMs);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      if (message.type !== expectedType) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

function matchingSocketMessage(socket, predicate, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("message", onMessage);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for the expected live GPS WebSocket message."));
    }, timeoutMs);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      if (!predicate(message)) return;
      cleanup();
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

async function verifyTwoDeviceGps() {
  const twoDeviceDatabase = path.join(os.tmpdir(), `pug-shuttle-two-device-${process.pid}.db`);
  const twoDeviceService = await startService(twoDeviceDatabase);
  let studentSocket;
  try {
    const driverLogin = await request(twoDeviceService.baseUrl, "/api/auth/login", json("POST", {
      role: "driver", identifier: "DRV-01", pin: "123456",
    }));
    const studentLogin = await request(twoDeviceService.baseUrl, "/api/auth/login", json("POST", {
      role: "student", identifier: "OK3902/23", pin: "123456",
    }));
    assert.equal(driverLogin.response.status, 200);
    assert.equal(studentLogin.response.status, 200);
    const driverToken = driverLogin.payload.data.token;
    const studentToken = studentLogin.payload.data.token;

    studentSocket = new WebSocket(
      `ws://127.0.0.1:${twoDeviceService.port}/ws?token=${encodeURIComponent(studentToken)}`,
    );
    await once(studentSocket, "open");
    await socketMessage(studentSocket);

    const startedTelemetry = matchingSocketMessage(studentSocket, (message) =>
      message.type === "telemetry"
      && message.buses.some((bus) => bus.busId === "PUG 01" && bus.driverShiftActive));
    const started = await request(twoDeviceService.baseUrl, "/api/driver/shift", json("POST", {
      action: "start",
      direction: "hostel_to_campus",
    }), driverToken);
    assert.equal(started.response.status, 200);
    assert.equal((await startedTelemetry).buses.find((bus) => bus.busId === "PUG 01").simulationEnabled, false);

    const positions = [
      { latitude: 6.6756, longitude: -0.7460 },
      { latitude: 6.6759, longitude: -0.7455 },
      { latitude: 6.6761, longitude: -0.7450 },
      { latitude: 6.6763, longitude: -0.7446 },
    ];
    const firstTimestamp = Date.now() - 2_000;
    let newestTimestamp;
    for (const [index, position] of positions.entries()) {
      const timestamp = new Date(firstTimestamp + index * 500).toISOString();
      const update = matchingSocketMessage(studentSocket, (message) =>
        message.type === "telemetry"
        && message.buses.some((bus) =>
          bus.busId === "PUG 01"
          && bus.latitude === position.latitude
          && bus.longitude === position.longitude));
      const location = await request(twoDeviceService.baseUrl, "/api/driver/location", json("POST", {
        ...position,
        speedKph: 12 + index,
        heading: 90,
        accuracyMeters: 5,
        timestamp,
      }), driverToken);
      assert.equal(location.response.status, 202);
      const telemetry = await update;
      const bus = telemetry.buses.find((item) => item.busId === "PUG 01");
      assert.equal(bus.latitude, position.latitude);
      assert.equal(bus.longitude, position.longitude);
      assert.equal(bus.telemetryMode, "LIVE_DRIVER_GPS");
      assert.equal(bus.simulationEnabled, false);
      newestTimestamp = timestamp;
    }

    const delayedFix = {
      latitude: 6.6748,
      longitude: -0.7470,
      speedKph: 4,
      heading: 270,
      accuracyMeters: 15,
      timestamp: new Date(Date.parse(newestTimestamp) - 30_000).toISOString(),
    };
    const delayedUpdate = matchingSocketMessage(studentSocket, (message) =>
      message.type === "telemetry"
      && message.buses.some((bus) =>
        bus.busId === "PUG 01"
        && bus.latitude === positions.at(-1).latitude
        && bus.longitude === positions.at(-1).longitude));
    const delayedResponse = await request(twoDeviceService.baseUrl, "/api/driver/location",
      json("POST", delayedFix), driverToken);
    assert.equal(delayedResponse.response.status, 202);
    const delayedTelemetry = await delayedUpdate;
    const currentBus = delayedTelemetry.buses.find((item) => item.busId === "PUG 01");
    assert.equal(currentBus.latitude, positions.at(-1).latitude);
    assert.equal(currentBus.longitude, positions.at(-1).longitude);
    const telemetryDatabase = new Database(twoDeviceDatabase, { readonly: true });
    try {
      const loggedFix = telemetryDatabase.prepare(
        "SELECT latitude, longitude FROM telemetry_logs WHERE shuttle_id = ? AND timestamp = ?",
      ).get("PUG 01", delayedFix.timestamp);
      assert.deepEqual(loggedFix, { latitude: delayedFix.latitude, longitude: delayedFix.longitude });
    } finally {
      telemetryDatabase.close();
    }

    const endedTelemetry = matchingSocketMessage(studentSocket, (message) =>
      message.type === "telemetry"
      && message.tripUpdates?.some((trip) => trip.shuttleId === "PUG 01" && trip.status === "completed")
      && message.buses.some((bus) =>
        bus.busId === "PUG 01"
        && !bus.driverShiftActive
        && bus.telemetryMode === "NO_FIX"));
    const ended = await request(twoDeviceService.baseUrl, "/api/driver/shift", json("POST", {
      action: "end",
    }), driverToken);
    assert.equal(ended.response.status, 200);
    const endMessage = await endedTelemetry;
    const completedTrip = ended.payload.data.completedTrip;
    assert.ok(completedTrip);
    assert.equal(endMessage.tripUpdates.some((trip) => trip.id === completedTrip.id), true);
    assert.ok(completedTrip.startedAt);
    assert.ok(completedTrip.endedAt);
    assert.ok(completedTrip.durationSeconds >= 0);
    assert.ok(completedTrip.distanceKm > 0);
    const finalBus = endMessage.buses.find((item) => item.busId === "PUG 01");
    assert.equal(finalBus.simulationEnabled, false);
    assert.equal(finalBus.telemetryMode, "NO_FIX");
    assert.equal(finalBus.locationSharing, false);
    assert.equal(twoDeviceService.store.state.trips.some((trip) => trip.id === completedTrip.id), true);
    const tripDatabase = new Database(twoDeviceDatabase, { readonly: true });
    try {
      const storedTrip = tripDatabase.prepare("SELECT payload_json FROM trips WHERE id = ?").get(completedTrip.id);
      assert.deepEqual(JSON.parse(storedTrip.payload_json), completedTrip);
    } finally {
      tripDatabase.close();
    }
    console.log("Two-device GPS verification passed: separate driver/student JWTs, live WebSocket movement, stale buffered-fix logging without position rollback, and GPS-idle trip completion.");
  } finally {
    await stopService(twoDeviceService, studentSocket ? [studentSocket] : []);
    for (const suffix of ["", "-shm", "-wal"]) await rm(`${twoDeviceDatabase}${suffix}`, { force: true });
  }
}

await verifyTwoDeviceGps();

let service = await startService();
let sockets = [];
try {
  const health = await request(service.baseUrl, "/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.payload.data.service, "pug-shuttle-api");
  assert.equal((await request(service.baseUrl, "/api/routes")).response.status, 401);

  const studentLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK3902/23", pin: "123456",
  }));
  const driverLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "driver", identifier: "DRV-01", pin: "123456",
  }));
  const staffLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "staff", identifier: "PUG-1042", pin: "123456",
  }));
  const adminLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "admin", identifier: "ADMIN-01", pin: "123456",
  }));
  const student = studentLogin.payload.data;
  const driver = driverLogin.payload.data;
  const staff = staffLogin.payload.data;
  const admin = adminLogin.payload.data;
  assert.equal(student.user.name, "Jack Alex");
  assert.equal(student.user.idNumber, "OK3902/23");
  assert.equal("credentialHash" in student.user, false);
  assert.equal(driver.user.idNumber, "DRV-01");
  assert.equal(admin.user.idNumber, "ADMIN-01");
  assert.equal(staff.user.idNumber, "PUG-1042");
  const uploadedIdDocument = await request(service.baseUrl, "/api/profile/media", json("POST", {
    kind: "id_document",
    dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  }), student.token);
  assert.equal(uploadedIdDocument.response.status, 201);
  const idDocumentUrl = uploadedIdDocument.payload.data.url;
  const idDocumentFile = path.resolve(process.cwd(), "data", "uploads", path.basename(idDocumentUrl));
  try {
    assert.equal((await request(service.baseUrl, idDocumentUrl)).response.status, 404);
    assert.equal((await request(service.baseUrl, idDocumentUrl, {}, staff.token)).response.status, 404);
    assert.equal((await request(service.baseUrl, idDocumentUrl, {}, student.token)).response.status, 200);
    assert.equal((await request(service.baseUrl, idDocumentUrl, {}, admin.token)).response.status, 200);
  } finally {
    await rm(idDocumentFile, { force: true });
  }
  assert.equal((await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK3902/23", pin: "incorrect",
  }))).response.status, 401);

  const sso = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK3902/23", provider: "campus-sso",
  }));
  assert.equal(sso.payload.data.authentication, "mock-sso");

  const unauthorized = await request(service.baseUrl, "/api/profile?userId=student-001", {}, driver.token);
  assert.equal(unauthorized.response.status, 403);
  const institution = (await request(service.baseUrl, "/api/institution")).payload.data;
  assert.equal(institution.campus, "Okwahu Campus, Abetifi");

  const vehiclesFeed = await request(service.baseUrl, "/api/gtfs-rt/vehicles");
  assert.equal(vehiclesFeed.response.status, 200);
  assert.equal(vehiclesFeed.payload.header.gtfsRealtimeVersion, "2.0");
  assert.equal(vehiclesFeed.payload.entity.length, 3);
  assert.ok(vehiclesFeed.payload.entity.every((entity) =>
    entity.id && entity.vehicle.vehicle.id && entity.vehicle.trip.routeId
    && Number.isFinite(entity.vehicle.position.latitude)
    && Number.isFinite(entity.vehicle.position.longitude)
    && Number.isFinite(entity.vehicle.position.speed)
    && ["MANY_SEATS_AVAILABLE", "FEW_SEATS_AVAILABLE", "FULL"].includes(entity.vehicle.occupancyStatus)));
  const stopArrivals = await request(service.baseUrl, "/api/stops/stop-main-campus/arrivals", {}, student.token);
  assert.equal(stopArrivals.payload.data.scheduleTimeZone, "Africa/Accra");
  assert.ok(stopArrivals.payload.data.arrivals.length <= 6);
  assert.ok(stopArrivals.payload.data.arrivals.every((arrival) =>
    ["live", "scheduled"].includes(arrival.source) && Number.isFinite(arrival.minutesAway)));

  const supportTicket = await request(service.baseUrl, "/api/support/tickets", json("POST", {
    category: "driver_issue", description: "Bus: PUG 01 · Reported: 2026-12-05T20:00:00.000Z\nTest report details.",
  }), student.token);
  assert.equal(supportTicket.response.status, 201);
  assert.equal(supportTicket.payload.data.category, "driver_issue");
  assert.match(supportTicket.payload.data.description, /Bus: PUG 01.*Reported:/);
  assert.equal((await request(service.baseUrl, "/api/admin/support/tickets", {}, admin.token)).payload.data
    .some((ticket) => ticket.id === supportTicket.payload.data.id), true);
  assert.equal((await request(service.baseUrl, "/api/admin/support/tickets", {}, student.token)).response.status, 403);
  const resolvedTicket = await request(service.baseUrl, `/api/admin/support/tickets/${supportTicket.payload.data.id}`,
    json("PATCH", { status: "resolved" }), admin.token);
  assert.equal(resolvedTicket.payload.data.status, "resolved");
  const crowdingReport = await request(service.baseUrl, "/api/shuttles/PUG%2001/crowding", json("POST", {
    level: "Moderate",
  }), student.token);
  assert.equal(crowdingReport.response.status, 201);
  assert.equal(crowdingReport.payload.data.report.level, "Moderate");
  assert.equal(crowdingReport.payload.data.telemetry.buses.find((bus) => bus.busId === "PUG 01")
    .crowdingSummary.counts.Moderate, 1);
  assert.equal((await request(service.baseUrl, "/api/shuttles/PUG%2001/crowding", json("POST", {
    level: "Full",
  }), student.token)).response.status, 429);
  assert.equal((await request(service.baseUrl, "/api/shuttles/PUG%2002/crowding", json("POST", {
    level: "Light",
  }), student.token)).response.status, 201);
  assert.equal((await request(service.baseUrl, "/api/shuttles/PUG%2001/crowding", json("POST", {
    level: "Light",
  }), staff.token)).response.status, 201);

  const invalidPushRegistration = await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: "not-an-expo-token",
    platform: "android",
    deviceName: "Verification",
  }), student.token);
  assert.equal(invalidPushRegistration.response.status, 400);
  const studentPushToken = "ExponentPushToken[test-device-student]";
  const staffPushToken = "ExpoPushToken[test-device-staff]";
  assert.equal((await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: studentPushToken, platform: "android", deviceName: "Student phone",
  }), student.token)).response.status, 201);
  assert.equal((await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: studentPushToken, platform: "ios", deviceName: "Student phone updated",
  }), student.token)).response.status, 200);
  assert.equal((await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: staffPushToken, platform: "ios", deviceName: "Staff phone",
  }), staff.token)).response.status, 201);
  assert.equal((await request(service.baseUrl, "/api/admin/push-test", json("POST", {}), student.token))
    .response.status, 403);
  const pushTest = await request(service.baseUrl, "/api/admin/push-test", json("POST", {
    targetUserId: student.user.id,
  }), admin.token);
  assert.equal(pushTest.response.status, 200);
  assert.equal(pushTest.payload.data.sent, 1);
  assert.equal(pushMessages.at(-1).data.route, "/notifications");
  const deadPushToken = "ExponentPushToken[test-device-gone]";
  assert.equal((await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: deadPushToken, platform: "android", deviceName: "Expired phone",
  }), student.token)).response.status, 201);
  invalidPushToken = deadPushToken;
  const invalidPushDelivery = await request(service.baseUrl, "/api/admin/push-test", json("POST", {
    targetUserId: student.user.id,
  }), admin.token);
  assert.equal(invalidPushDelivery.payload.data.sent, 1);
  assert.equal(invalidPushDelivery.payload.data.failed, 1);
  assert.equal(invalidPushDelivery.payload.data.disabledTokens, 1);
  assert.equal(service.store.state.pushTokens.find((item) => item.expoPushToken === deadPushToken).enabled, false);
  invalidPushToken = "";
  const unregistered = await request(service.baseUrl, "/api/push/register",
    { method: "DELETE", body: JSON.stringify({ expoPushToken: studentPushToken }), headers: { "content-type": "application/json" } },
    student.token);
  assert.equal(unregistered.payload.data.disabled, 1);
  assert.equal((await request(service.baseUrl, "/api/push/register", json("POST", {
    expoPushToken: studentPushToken, platform: "android", deviceName: "Student phone",
  }), student.token)).response.status, 200);

  const registered = await request(service.baseUrl, "/api/auth/register", json("POST", {
    role: "student",
    identifier: "OK1234/25",
    name: "Registered Rider",
    email: `rider-${process.pid}@example.test`,
    pin: "secure-pin-6789",
  }));
  assert.equal(registered.response.status, 201);
  assert.equal(registered.payload.data.user.name, "Registered Rider");
  assert.equal(registered.payload.data.user.idNumber, "OK1234/25");
  const registeredProfile = await request(service.baseUrl, "/api/profile", {}, registered.payload.data.token);
  assert.equal(registeredProfile.response.status, 200);
  assert.equal(registeredProfile.payload.data.idNumber, "OK1234/25");
  assert.equal((await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK1234/25", pin: "secure-pin-6789",
  }))).response.status, 200);
  const duplicateId = await request(service.baseUrl, "/api/auth/register", json("POST", {
    role: "student", identifier: "OK1234/25", name: "Duplicate", email: "other@example.test", pin: "secure-pin-6789",
  }));
  assert.equal(duplicateId.response.status, 409);
  assert.equal(duplicateId.payload.error.code, "ACCOUNT_ID_EXISTS");
  assert.equal(duplicateId.payload.error.message,
    "Student/Staff ID OK1234/25 is already registered. Sign in with your PIN or use Forgot PIN.");
  const duplicateEmail = await request(service.baseUrl, "/api/auth/register", json("POST", {
    role: "student", identifier: "OK1235-25", name: "Duplicate Email",
    email: `rider-${process.pid}@example.test`, pin: "secure-pin-6789",
  }));
  assert.equal(duplicateEmail.response.status, 409);
  assert.equal(duplicateEmail.payload.error.code, "EMAIL_ALREADY_REGISTERED");
  assert.equal(duplicateEmail.payload.error.message,
    "That email is already linked to another account. Use a different email or sign in.");
  const duplicateSeedAlias = await request(service.baseUrl, "/api/auth/register", json("POST", {
    role: "student", identifier: " OK/3902/23 ", name: "Seed Alias",
    email: "seed-alias@example.test", pin: "secure-pin-6789",
  }));
  assert.equal(duplicateSeedAlias.response.status, 409);
  assert.equal(duplicateSeedAlias.payload.error.code, "ACCOUNT_ID_EXISTS");
  assert.match(duplicateSeedAlias.payload.error.message, /ID OK3902\/23 is already registered/);

  const flexibleAccountInputs = [
    { identifier: " ok/2345/24 ", expected: "OK2345/24" },
    { identifier: "ok2346-24", expected: "OK2346/24" },
    { identifier: "abc-123456/2023", expected: "ABC123456/2023" },
  ];
  const flexibleAccounts = [];
  for (const [index, account] of flexibleAccountInputs.entries()) {
    const response = await request(service.baseUrl, "/api/auth/register", json("POST", {
      role: "student",
      identifier: account.identifier,
      name: `Flexible Index ${index}`,
      email: `flexible-${process.pid}-${index}@example.test`,
      pin: "secure-pin-6789",
    }));
    assert.equal(response.response.status, 201);
    assert.equal(response.payload.data.user.idNumber, account.expected);
    flexibleAccounts.push(response.payload.data);
  }
  const flexibleLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: " ABC/123456-2023 ", pin: "secure-pin-6789",
  }));
  assert.equal(flexibleLogin.response.status, 200);
  assert.equal(flexibleLogin.payload.data.user.idNumber, "ABC123456/2023");

  const registeredAccounts = await request(service.baseUrl, "/api/admin/users", {}, admin.token);
  assert.equal(registeredAccounts.response.status, 200);
  assert.equal((await request(service.baseUrl, "/api/admin/users", {}, student.token)).response.status, 403);
  const seededAccountIds = ["student-001", "staff-001", "driver-01", "driver-02", "driver-03", "admin-001"];
  const seededAccounts = registeredAccounts.payload.data.filter((item) => seededAccountIds.includes(item.id));
  assert.equal(seededAccounts.length, seededAccountIds.length);
  assert.ok(seededAccounts.every((item) => item.canDelete === false));
  const protectedAdmin = registeredAccounts.payload.data.find((item) => item.id === admin.user.id);
  assert.equal(protectedAdmin.canDelete, false);
  assert.equal("credentialHash" in protectedAdmin, false);
  const protectedDelete = await request(service.baseUrl, `/api/admin/users/${admin.user.id}`,
    { method: "DELETE" }, admin.token);
  assert.equal(protectedDelete.response.status, 403);
  assert.equal(protectedDelete.payload.error.code, "PROTECTED_ACCOUNT");
  const removableAccountId = flexibleAccounts[0].user.id;
  const removedAccount = await request(service.baseUrl, `/api/admin/users/${removableAccountId}`,
    { method: "DELETE" }, admin.token);
  assert.equal(removedAccount.response.status, 200);
  assert.equal(removedAccount.payload.data.deleted, true);
  assert.equal(service.store.state.profiles.some((item) => item.userId === removableAccountId), false);
  assert.equal((await request(service.baseUrl, "/api/admin/users", {}, admin.token))
    .payload.data.some((item) => item.id === removableAccountId), false);

  const guestResponse = await request(service.baseUrl, "/api/auth/guest", json("POST", { name: "Campus Guest" }));
  const guest = guestResponse.payload.data;
  assert.equal(guest.user.role, "visitor");
  assert.equal((await request(service.baseUrl, "/api/routes", {}, guest.token)).response.status, 200);
  assert.equal((await request(service.baseUrl, "/api/pickups", json("POST", {
    stopId: "stop-university-hostel", routeId: "route-hostel-main-campus",
  }), guest.token)).response.status, 403);

  const routes = (await request(service.baseUrl, "/api/routes", {}, student.token)).payload.data;
  assert.equal(routes[0].name, "Okwahu Campus ↔ Abetifi Town");
  assert.ok(routes[0].polyline.length >= 8);
  assert.ok(routes[0].polyline.every((point) =>
    Number.isFinite(point.latitude) && Number.isFinite(point.longitude)));
  const stops = (await request(service.baseUrl, "/api/stops", {}, student.token)).payload.data;
  assert.deepEqual(stops.map((stop) => stop.name), [
    "University Hostel (Boarding Point 1)",
    "BBA / Shekinah Hostel Junction",
    "APSEC Road Junction",
    "Presby Univ / Pepease Rd Junction",
    "Admin Block & Great Hall (Main Campus)",
    "Kwahu East Assembly Junction",
    "Ramseyer / NKA Junction",
    "Abetifi Station Junction",
  ]);
  assert.ok(stops.every((stop) => Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)));
  assert.ok(stops.every((stop) => stop.coordinateStatus === "approximate" && stop.landmark));
  assert.deepEqual(service.store.state.routes[0].polyline, service.store.state.routes[0].stopIds.map((stopId) => {
    const stop = service.store.state.stops.find((item) => item.id === stopId);
    return { latitude: stop.latitude, longitude: stop.longitude };
  }));
  assert.deepEqual(service.store.state.routes[0].activePathNodeIds, [
    "university-hostel",
    "junction-b",
    "apsec-road-junction",
    "valley-road",
    "main-campus",
    "admin-block",
    "ramseyer-nka-junction",
    "abetifi-station-junction",
  ]);
  const mapAnchor = stops.find((stop) => stop.id === "stop-main-campus");
  assert.equal(mapAnchor.latitude, 6.6763);
  assert.equal(mapAnchor.longitude, -0.7446);
  const assembly = stops.find((stop) => stop.id === "stop-admin-block");
  assert.equal(assembly.latitude, 6.673492);
  assert.equal(assembly.longitude, -0.746927);

  const viaValley = await request(service.baseUrl,
    "/api/routes/optimize?origin=university-hostel&destination=main-campus&via=valley-road",
    {}, student.token);
  assert.deepEqual(viaValley.payload.data.recommended.path, [
    "University Hostel (Boarding Point 1)",
    "Presby Univ / Pepease Rd Junction",
    "Admin Block & Great Hall (Main Campus)",
  ]);
  assert.ok(viaValley.payload.data.recommended.distanceKm > 0.6
    && viaValley.payload.data.recommended.distanceKm < 0.9);
  assert.equal((await request(service.baseUrl, "/api/routes/reroute", json("POST", {
    edgeId: "junction-b-admin-block", condition: "blocked",
  }), student.token)).response.status, 403);
  assert.equal((await request(service.baseUrl, "/api/stops", json("POST", {
    name: "Unauthorized Junction",
    landmark: "Test",
    latitude: 6.6763,
    longitude: -0.7446,
    routeOrder: 8,
  }), student.token)).response.status, 403);

  await request(service.baseUrl, "/api/profile", json("PATCH", {
    userId: student.user.id,
    preferences: { busArrivalAlerts: true, delayNotifications: false, notifyMinutes: 10 },
  }), student.token);
  await request(service.baseUrl, "/api/profile", json("PATCH", {
    userId: staff.user.id,
    preferences: { delayNotifications: true, busArrivalAlerts: false },
  }), staff.token);
  pushMessages.length = 0;
  const campusAlert = await request(service.baseUrl, "/api/admin/alerts", json("POST", {
    title: "Push preference check", message: "Route status changed.",
  }), admin.token);
  assert.equal(campusAlert.response.status, 201);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(pushMessages.map((message) => message.to), [staffPushToken]);

  const beforeShift = (await request(service.baseUrl, "/api/shuttles", {}, student.token)).payload.data;
  assert.equal(beforeShift.buses.length, 3);
  assert.equal(beforeShift.buses[0].telemetryMode, "SIMULATED_DEMO");
  assert.equal((await request(service.baseUrl, "/api/driver/location", json("POST", {
    latitude: 6.6763, longitude: -0.7446, speedKph: 0,
  }), driver.token)).response.status, 409);

  const pickup = await request(service.baseUrl, "/api/pickups", json("POST", {
    userId: student.user.id,
    stopId: "stop-main-campus",
    routeId: "route-hostel-main-campus",
    shuttleId: "PUG 01",
  }), student.token);
  assert.equal(pickup.response.status, 201);
  assert.equal((await request(service.baseUrl, "/api/stops", {}, student.token)).payload.data
    .find((stop) => stop.id === "stop-main-campus").waitingCount, 1);
  assert.equal((await request(service.baseUrl, "/api/pickups", {}, student.token)).payload.data.length, 1);
  assert.equal((await request(service.baseUrl, "/api/pickups", json("POST", {
    stopId: "stop-main-campus", routeId: "route-hostel-main-campus",
  }), student.token)).response.status, 200);
  const staffPickup = await request(service.baseUrl, "/api/pickups", json("POST", {
    userId: staff.user.id,
    stopId: "stop-main-campus",
    routeId: "route-hostel-main-campus",
    shuttleId: "PUG 01",
  }), staff.token);
  assert.equal(staffPickup.response.status, 201);

  const started = await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id,
    action: "start",
    latitude: 6.6756,
    longitude: -0.746,
    direction: "hostel_to_campus",
  }), driver.token);
  assert.equal(started.response.status, 200);
  assert.equal(started.payload.data.shift.active, true);
  assert.equal(started.payload.data.shift.serviceStatus, "available");
  assert.equal((await request(service.baseUrl, `/api/driver/shift?driverId=${driver.user.id}`, {}, student.token)).response.status, 403);
  const delayedShift = await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id, action: "update", serviceStatus: "delayed",
  }), driver.token);
  assert.equal(delayedShift.payload.data.shift.serviceStatus, "delayed");
  const fullShift = await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id, action: "update", serviceStatus: "full",
  }), driver.token);
  assert.equal(fullShift.payload.data.shift.serviceStatus, "full");
  assert.equal(fullShift.payload.data.shift.seatsOccupied, started.payload.data.shift.seatsOccupied);
  await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id, action: "update", serviceStatus: "available",
  }), driver.token);
  const breakShift = await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id, action: "update", serviceStatus: "break",
  }), driver.token);
  assert.equal(breakShift.payload.data.shift.tripState, "stopped");
  assert.equal((await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id, action: "update", serviceStatus: "available", tripState: "moving",
  }), driver.token)).payload.data.shift.serviceStatus, "available");

  const socket = new WebSocket(`ws://127.0.0.1:${service.port}/ws?token=${encodeURIComponent(student.token)}`);
  sockets.push(socket);
  await once(socket, "open");
  const initialTelemetry = await socketMessage(socket);
  assert.equal(initialTelemetry.type, "telemetry");

  const addStopTelemetry = socketMessage(socket);
  const addedStopResponse = await request(service.baseUrl, "/api/stops", json("POST", {
    name: "Verified Survey Junction",
    landmark: "Map capture test point",
    latitude: 6.6748,
    longitude: -0.7455,
    routeOrder: 8,
    routeId: routes[0].id,
  }), admin.token);
  assert.equal(addedStopResponse.response.status, 201);
  const addedStop = addedStopResponse.payload.data;
  assert.equal(addedStop.coordinateStatus, "surveyed");
  assert.ok(addedStop.nodeId);
  const addedMap = await addStopTelemetry;
  assert.ok(addedMap.graph.nodes.some((node) => node.id === addedStop.nodeId));
  assert.ok(addedMap.routeUpdates[0].polyline.length > 1);

  const updateStopTelemetry = socketMessage(socket);
  const updatedStopResponse = await request(service.baseUrl, `/api/stops/${addedStop.id}`, json("PATCH", {
    name: "Updated Survey Junction",
    landmark: "Updated map test point",
    latitude: 6.6749,
    longitude: -0.7454,
    routeOrder: 7,
  }), admin.token);
  assert.equal(updatedStopResponse.response.status, 200);
  assert.equal(updatedStopResponse.payload.data.coordinateStatus, "surveyed");
  const updatedMap = await updateStopTelemetry;
  assert.equal(updatedMap.graph.nodes.find((node) => node.id === addedStop.nodeId).latitude, 6.6749);
  assert.ok(updatedMap.routeUpdates[0].polyline.length > 1);

  const deleteStopTelemetry = socketMessage(socket);
  const deletedStop = await request(service.baseUrl, `/api/stops/${addedStop.id}`, { method: "DELETE" }, admin.token);
  assert.equal(deletedStop.response.status, 200);
  assert.equal(deletedStop.payload.data.deleted, true);
  const deletedMap = await deleteStopTelemetry;
  assert.equal(deletedMap.graph.nodes.some((node) => node.id === addedStop.nodeId), false);

  for (let index = 0; index < 20; index += 1) {
    const bufferedFix = await request(service.baseUrl, "/api/driver/location", json("POST", {
      latitude: 6.6756,
      longitude: -0.746,
      speedKph: 8,
      heading: 90,
      accuracyMeters: 6,
      batteryLevel: 82,
      timestamp: new Date().toISOString(),
    }), driver.token);
    assert.equal(bufferedFix.response.status, 202);
  }
  await new Promise((resolve) => setTimeout(resolve, 2_200));
  assert.equal((await request(service.baseUrl, "/api/notifications?userId=student-001", {}, student.token))
    .payload.data.filter((notice) => notice.id === `notification-${pickup.payload.data.id}-approach`).length, 1);
  const approachPushCount = pushMessages.filter((message) => message.to === studentPushToken
    && message.title === "Shuttle approaching").length;
  await new Promise((resolve) => setTimeout(resolve, 2_200));
  assert.equal(pushMessages.filter((message) => message.to === studentPushToken
    && message.title === "Shuttle approaching").length, approachPushCount);
  assert.equal((await request(service.baseUrl, "/api/notifications?userId=student-001", {}, student.token))
    .payload.data.filter((notice) => notice.id === `notification-${pickup.payload.data.id}-approach`).length, 1);

  const liveFix = {
    latitude: 6.6763,
    longitude: -0.7446,
    speedKph: 0,
    heading: 90,
    accuracyMeters: 4.7,
    batteryLevel: 82,
    timestamp: new Date().toISOString(),
  };
  const liveUpdatePromise = socketMessage(socket);
  const location = await request(service.baseUrl, "/api/driver/location", json("POST", liveFix), driver.token);
  assert.equal(location.response.status, 202);
  assert.equal(location.payload.data.accuracyMeters, 4.7);
  const liveUpdate = await liveUpdatePromise;
  const liveBus = liveUpdate.buses.find((bus) => bus.busId === "PUG 01");
  assert.equal(liveBus.telemetryMode, "LIVE_DRIVER_GPS");
  assert.equal(liveBus.latitude, liveFix.latitude);
  assert.equal(liveBus.longitude, liveFix.longitude);
  assert.equal(liveBus.accuracyMeters, 4.7);
  assert.equal(liveBus.locationSharing, true);

  await new Promise((resolve) => setTimeout(resolve, 2_200));
  assert.equal((await request(service.baseUrl, "/api/driver/pickups", {}, driver.token)).payload.data[0].status, "arrived");
  assert.equal((await request(service.baseUrl, "/api/notifications?userId=student-001", {}, student.token)).payload.data
    .some((notice) => notice.title === "Shuttle has arrived"), true);
  assert.equal(pushMessages.some((message) => message.to === studentPushToken
    && message.title === "Shuttle has arrived"), true);
  assert.equal(pushMessages.some((message) => message.to === staffPushToken
    && message.title === "Shuttle has arrived"), false);
  assert.equal((await request(service.baseUrl, "/api/driver/pickups", {}, driver.token)).payload.data
    .find((item) => item.id === staffPickup.payload.data.id).status, "arrived");
  const cancelledArrived = await request(service.baseUrl, `/api/pickups/${pickup.payload.data.id}`,
    { method: "DELETE" }, student.token);
  assert.equal(cancelledArrived.response.status, 200);
  assert.equal(cancelledArrived.payload.data.status, "cancelled");
  const requeuedPickup = await request(service.baseUrl, "/api/pickups", json("POST", {
    userId: student.user.id,
    stopId: "stop-main-campus",
    routeId: "route-hostel-main-campus",
  }), student.token);
  assert.equal(requeuedPickup.response.status, 201);
  await new Promise((resolve) => setTimeout(resolve, 2_200));
  assert.equal((await request(service.baseUrl, "/api/driver/pickups", {}, driver.token)).payload.data[0].status, "arrived");
  const occupancyBeforeBoarding = (await request(service.baseUrl, "/api/shuttles", {}, student.token))
    .payload.data.buses.find((bus) => bus.busId === "PUG 01").seatsOccupied;
  const boarded = await request(service.baseUrl, `/api/pickups/${requeuedPickup.payload.data.id}/board`,
    json("POST", {}), student.token);
  assert.equal(boarded.response.status, 200);
  assert.equal(boarded.payload.data.pickup.status, "boarded");
  assert.equal(boarded.payload.data.trip.status, "in_progress");
  assert.equal(boarded.payload.data.trip.kind, "rider");
  assert.equal((await request(service.baseUrl, "/api/shuttles", {}, student.token)).payload.data.buses
    .find((bus) => bus.busId === "PUG 01").seatsOccupied, occupancyBeforeBoarding + 1);
  const createdShare = await request(service.baseUrl, "/api/trips/share", json("POST", {}), student.token);
  assert.equal(createdShare.response.status, 201);
  const shareExpiryMs = Date.parse(createdShare.payload.data.expiresAt) - Date.now();
  assert.ok(shareExpiryMs > 7_190_000 && shareExpiryMs <= 7_200_000);
  const publicShare = await request(service.baseUrl, `/api/public/share/${createdShare.payload.data.token}`);
  assert.equal(publicShare.response.status, 200);
  assert.equal(publicShare.payload.data.shuttleId, "PUG 01");
  assert.equal("userId" in publicShare.payload.data, false);
  assert.equal("studentIds" in publicShare.payload.data, false);
  assert.equal("email" in publicShare.payload.data, false);
  assert.equal("name" in publicShare.payload.data, false);
  const shareRecord = service.store.state.shareTokens.find((item) => item.token === createdShare.payload.data.token);
  assert.ok(shareRecord);
  shareRecord.expiresAt = new Date(Date.now() - 1_000).toISOString();
  assert.equal((await request(service.baseUrl, `/api/public/share/${createdShare.payload.data.token}`)).response.status, 410);
  assert.equal((await request(service.baseUrl, `/api/driver/pickups/${staffPickup.payload.data.id}/boarded`,
    json("POST", {}), driver.token)).response.status, 200);
  assert.equal((await request(service.baseUrl, "/api/stops", {}, student.token)).payload.data
    .find((stop) => stop.id === "stop-main-campus").waitingCount, 0);

  const ended = await request(service.baseUrl, "/api/driver/shift", json("POST", {
    driverId: driver.user.id,
    action: "end",
  }), driver.token);
  assert.equal(ended.response.status, 200);
  assert.ok(ended.payload.data.completedTrip);
  const personalHistory = await request(service.baseUrl, "/api/trips?range=all&scope=my", {}, student.token);
  const completedRiderTrip = personalHistory.payload.data.trips.find((trip) => trip.id === boarded.payload.data.trip.id);
  assert.equal(completedRiderTrip.status, "completed");
  assert.equal(completedRiderTrip.kind, "rider");
  assert.equal((await request(service.baseUrl, "/api/trips?range=all&scope=campus", {}, student.token))
    .payload.data.trips.some((trip) => trip.kind === "campus_run" && trip.status === "completed"), true);
  assert.equal((await request(service.baseUrl, `/api/public/share/${createdShare.payload.data.token}`)).response.status, 410);
  const tripRating = await request(service.baseUrl, "/api/ratings", json("POST", {
    tripId: completedRiderTrip.id, stars: 5, tags: ["On Time", "Safe Driving"],
  }), student.token);
  assert.equal(tripRating.response.status, 201);
  assert.equal(tripRating.payload.data.rating.stars, 5);
  assert.equal(tripRating.payload.data.average, 5);
  assert.equal((await request(service.baseUrl, "/api/ratings", {}, student.token)).payload.data.ratings
    .some((rating) => rating.tripId === completedRiderTrip.id), true);
  const analytics = await request(service.baseUrl, "/api/admin/analytics", {}, admin.token);
  assert.equal(analytics.response.status, 200);
  assert.ok(analytics.payload.data.demandByStopHour.some((item) => item.stopId === staffPickup.payload.data.stopId));
  assert.ok(analytics.payload.data.averageWaitMinutes >= 0);
  assert.equal(analytics.payload.data.averageRating, 5);
  assert.equal(analytics.payload.data.ratingCount, 1);
  assert.equal((await request(service.baseUrl, "/api/admin/analytics", {}, student.token)).response.status, 403);
  const afterEnd = (await request(service.baseUrl, "/api/shuttles", {}, student.token)).payload.data
    .buses.find((bus) => bus.busId === "PUG 01");
  assert.equal(afterEnd.seatsOccupied, occupancyBeforeBoarding);
  assert.equal(afterEnd.locationSharing, false);
  assert.equal(afterEnd.driverLocation, null);
  assert.equal(afterEnd.telemetryMode, "NO_FIX");
  assert.equal(afterEnd.simulationEnabled, false);

  pushMessages.length = 0;
  const rerouted = await request(service.baseUrl, "/api/routes/reroute", json("POST", {
    edgeId: "junction-b-admin-block", condition: "blocked",
  }), admin.token);
  assert.equal(rerouted.response.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(pushMessages.map((message) => message.to), [staffPushToken]);

  const badTracker = await request(service.baseUrl, "/api/telemetry/ingest", json("POST", {
    vehicleId: "PUG 02", lat: 6.676, lng: -0.744, speed: 11,
  }));
  assert.equal(badTracker.response.status, 401);
  const hardware = await request(service.baseUrl, "/api/telemetry/ingest", json("POST", {
    vehicleId: "PUG 02",
    lat: 6.6761,
    lng: -0.7442,
    speed: 11,
    heading: 180,
    timestamp: new Date().toISOString(),
  }, { "x-vehicle-key": vehicleKey }));
  assert.equal(hardware.response.status, 202);
  assert.equal(hardware.payload.data.telemetry.buses.find((bus) => bus.busId === "PUG 02").telemetryMode, "HARDWARE_TRACKER");

  assert.equal((await request(service.baseUrl, "/api/shuttles/PUG%2003/simulation", json("PATCH", {
    enabled: false,
  }), admin.token)).response.status, 200);
  assert.equal((await request(service.baseUrl, "/api/shuttles", {}, student.token)).payload.data.buses
    .find((bus) => bus.busId === "PUG 03").telemetryMode, "NO_FIX");
  const calibrated = await request(service.baseUrl, "/api/stops/stop-admin-block", json("PATCH", {
    latitude: 6.67651, longitude: -0.74421,
  }), admin.token);
  assert.equal(calibrated.response.status, 200);
  assert.equal(calibrated.payload.data.latitude, 6.67651);

  const preferences = await request(service.baseUrl, "/api/profile", json("PATCH", {
    userId: student.user.id,
    preferences: { darkMode: true, textSize: "large", reduceMotion: true },
  }), student.token);
  assert.equal(preferences.payload.data.preferences.darkMode, true);
  assert.equal((await request(service.baseUrl, "/api/profile?userId=student-001", {}, student.token)).response.status, 200);

  await request(service.baseUrl, "/api/auth/forgot-pin", json("POST", { identifier: "OK3902/23" }));
  const tickets = await request(service.baseUrl, "/api/admin/reset-tickets", {}, admin.token);
  const ticket = tickets.payload.data.find((item) => item.userId === student.user.id && item.status === "pending");
  assert.ok(ticket);
  const reset = await request(service.baseUrl, "/api/admin/reset-pin", json("POST", {
    ticketId: ticket.id, newPin: "new-secure-pin-9876",
  }), admin.token);
  assert.equal(reset.response.status, 200);
  const resetLogin = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK3902/23", pin: "new-secure-pin-9876",
  }));
  assert.equal(resetLogin.response.status, 200);

  const readAll = await request(service.baseUrl, "/api/notifications/read-all",
    json("PATCH", { userId: student.user.id }), student.token);
  assert.equal(readAll.response.status, 200);
  assert.ok(readAll.payload.data.updated >= 4);
  const remove = await request(service.baseUrl, "/api/notifications/notification-004",
    { method: "DELETE" }, student.token);
  assert.equal(remove.response.status, 200);

  const tripHistory = await request(service.baseUrl, "/api/trips?range=all", {}, student.token);
  assert.ok(tripHistory.payload.data.trips.some((trip) => trip.id === completedRiderTrip.id));
  assert.equal(tripHistory.payload.data.trips.find((trip) => trip.id === completedRiderTrip.id).shuttleId, "PUG 01");
  const healthBeforeRestart = await request(service.baseUrl, "/api/health");
  assert.equal(healthBeforeRestart.response.status, 200);

  await stopService(service, sockets);
  sockets = [];
  service = await startService();
  const restored = await request(service.baseUrl, "/api/auth/login", json("POST", {
    role: "student", identifier: "OK3902/23", pin: "new-secure-pin-9876",
  }));
  assert.equal(restored.response.status, 200);
  const restoredProfile = await request(service.baseUrl, "/api/profile", {}, restored.payload.data.token);
  assert.equal(restoredProfile.payload.data.preferences.darkMode, true);
  assert.ok(service.store.state.ratings.some((rating) => rating.tripId === completedRiderTrip.id));
  assert.ok(service.store.state.supportTickets.some((ticket) => ticket.id === supportTicket.payload.data.id
    && ticket.status === "resolved"));
  assert.ok(service.store.state.crowdingReports.some((report) => report.id === crowdingReport.payload.data.report.id));
  assert.equal((await request(service.baseUrl, `/api/public/share/${createdShare.payload.data.token}`)).response.status, 410);
  assert.equal((await request(service.baseUrl, "/api/stops", {}, restored.payload.data.token)).payload.data
    .find((stop) => stop.id === "stop-admin-block").latitude, 6.67651);
  assert.ok((await request(service.baseUrl, "/api/trips?range=all", {}, restored.payload.data.token))
    .payload.data.trips.some((trip) => trip.id === completedRiderTrip.id));
  assert.equal(service.store.state.pushTokens.find((item) => item.expoPushToken === studentPushToken).enabled, true);
  assert.equal(service.store.state.pushTokens.find((item) => item.expoPushToken === deadPushToken).enabled, false);

  const migrationDatabase = path.join(os.tmpdir(), `pug-shuttle-migration-${process.pid}.db`);
  const migrationSeed = await SqliteTransitStore.open(migrationDatabase, vehicleKey, "123456");
  migrationSeed.close();
  const legacyDb = new Database(migrationDatabase);
  const legacyCoordinates = {
    "university-hostel": { latitude: 6.6756, longitude: -0.7460, name: "University Hostel" },
    "junction-b": { latitude: 6.6769, longitude: -0.7450, name: "Junction B" },
    "admin-block": { latitude: 6.6740, longitude: -0.7470, name: "Admin Block" },
    "valley-road": { latitude: 6.6780, longitude: -0.7434, name: "Valley Road" },
    "main-campus": { latitude: 6.6763, longitude: -0.7446, name: "Main Campus" },
  };
  const legacyNodeIds = Object.keys(legacyCoordinates);
  const legacyGraphRow = legacyDb.prepare("SELECT value_json FROM metadata WHERE key = 'graph'").get();
  const legacyGraph = JSON.parse(legacyGraphRow.value_json);
  legacyGraph.nodes = legacyGraph.nodes.filter((node) => legacyNodeIds.includes(node.id)).map((node) => ({
    ...node,
    ...legacyCoordinates[node.id],
  }));
  const oldDistances = {
    "hostel-junction-b": 0.9,
    "junction-b-admin-block": 0.8,
    "admin-block-main-campus": 0.7,
    "hostel-valley-road": 1.3,
    "valley-road-main-campus": 1.8,
  };
  legacyGraph.edges = Object.entries(oldDistances).map(([id, distanceKm]) => {
    const edge = legacyGraph.edges.find((item) => item.id === id);
    return { ...edge, distanceKm };
  });
  legacyDb.prepare("UPDATE metadata SET value_json = ? WHERE key = 'graph'").run(JSON.stringify(legacyGraph));
  const legacyStops = legacyDb.prepare("SELECT id, payload_json FROM stops").all();
  const retainedLegacyStopIds = new Set(legacyNodeIds.map((id) => `stop-${id}`));
  for (const row of legacyStops) {
    if (!retainedLegacyStopIds.has(row.id)) {
      legacyDb.prepare("DELETE FROM stops WHERE id = ?").run(row.id);
      continue;
    }
    const nodeId = row.id.slice("stop-".length);
    const coordinate = legacyCoordinates[nodeId];
    const payload = JSON.parse(row.payload_json);
    Object.assign(payload, {
      name: coordinate.name,
      address: coordinate.name,
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
    });
    legacyDb.prepare("UPDATE stops SET name = ?, latitude = ?, longitude = ?, payload_json = ? WHERE id = ?")
      .run(coordinate.name, coordinate.latitude, coordinate.longitude, JSON.stringify(payload), row.id);
  }
  const legacyRouteRow = legacyDb.prepare("SELECT id, payload_json FROM routes").get();
  const legacyRoute = JSON.parse(legacyRouteRow.payload_json);
  legacyRoute.name = "Hostel ↔ Main Campus";
  legacyRoute.stopIds = legacyNodeIds.map((id) => `stop-${id}`);
  legacyRoute.activePathNodeIds = ["university-hostel", "junction-b", "admin-block", "main-campus"];
  legacyRoute.polyline = legacyRoute.activePathNodeIds.map((id) => {
    const node = legacyGraph.nodes.find((item) => item.id === id);
    return { latitude: node.latitude, longitude: node.longitude };
  });
  legacyDb.prepare("UPDATE routes SET name = ?, payload_json = ? WHERE id = ?")
    .run(legacyRoute.name, JSON.stringify(legacyRoute), legacyRouteRow.id);
  const migrationPickup = {
    id: "legacy-pickup",
    userId: "student-001",
    stopId: "stop-junction-b",
    routeId: "route-hostel-main-campus",
    shuttleId: "PUG 01",
    requestedAt: new Date().toISOString(),
    status: "waiting",
  };
  legacyDb.prepare("INSERT INTO pickup_requests VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(migrationPickup.id, migrationPickup.userId, migrationPickup.stopId, migrationPickup.routeId,
      migrationPickup.shuttleId, migrationPickup.status, migrationPickup.requestedAt, JSON.stringify(migrationPickup));
  legacyDb.prepare("UPDATE metadata SET value_json = '7' WHERE key = 'schemaVersion'").run();
  legacyDb.close();

  const migratedStore = await SqliteTransitStore.open(migrationDatabase, vehicleKey, "123456");
  assert.equal(migratedStore.state.schemaVersion, 10);
  assert.equal(migratedStore.state.stops.length, 8);
  assert.equal(migratedStore.state.stops.find((stop) => stop.id === "stop-junction-b").name, "BBA / Shekinah Hostel Junction");
  assert.equal(migratedStore.state.stops.find((stop) => stop.id === "stop-admin-block").latitude, 6.674);
  assert.equal(migratedStore.state.stops.find((stop) => stop.id === "stop-admin-block").coordinateStatus, "surveyed");
  assert.equal(migratedStore.state.pickups[0].stopId, "stop-junction-b");
  assert.equal(migratedStore.state.routes[0].stopIds.length, 8);
  migratedStore.close();
  for (const suffix of ["", "-shm", "-wal"]) await rm(`${migrationDatabase}${suffix}`, { force: true });

  const jwtDatabase = path.join(os.tmpdir(), `pug-shuttle-jwt-${process.pid}.db`);
  const jwtSecretFile = path.join(path.dirname(jwtDatabase), ".jwt-secret");
  const previousNodeEnv = process.env.NODE_ENV;
  const previousJwtSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRET;
    await assert.rejects(createTransitServer(jwtDatabase), /Production requires JWT_SECRET/);
    process.env.JWT_SECRET = "local-development-jwt-secret-change-before-deploy";
    await assert.rejects(createTransitServer(jwtDatabase), /configured value is missing or insecure/);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.JWT_SECRET = previousJwtSecret;
  }
  const configuredSecret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  let jwtService;
  try {
    for (const suffix of ["", "-shm", "-wal"]) await rm(`${jwtDatabase}${suffix}`, { force: true });
    await rm(jwtSecretFile, { force: true });
    jwtService = await startService(jwtDatabase);
    const persistentLogin = await request(jwtService.baseUrl, "/api/auth/login", json("POST", {
      role: "student", identifier: "OK3902/23", pin: "123456",
    }));
    assert.equal(persistentLogin.response.status, 200);
    const persistentToken = persistentLogin.payload.data.token;
    await stopService(jwtService);
    jwtService = await startService(jwtDatabase);
    assert.equal((await request(jwtService.baseUrl, "/api/stops", {}, persistentToken)).response.status, 200);
  } finally {
    if (jwtService?.server.listening) await stopService(jwtService);
    if (configuredSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = configuredSecret;
    for (const suffix of ["", "-shm", "-wal"]) await rm(`${jwtDatabase}${suffix}`, { force: true });
    await rm(jwtSecretFile, { force: true });
  }

  console.log("Server verification passed: SQLite migration and persistence, stable development JWTs, authentication, registration, schedule and GTFS-RT feeds, rider boarding and seat counts, personal/campus trip history, ratings, crowding reports, support tickets, expiring private ride shares, GPS and pickup flows, admin operations, Expo push, and WebSocket telemetry.");
} finally {
  await stopService(service, sockets);
  for (const suffix of ["", "-shm", "-wal"]) await rm(`${database}${suffix}`, { force: true });
}
