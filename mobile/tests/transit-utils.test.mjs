import assert from 'node:assert/strict';
import test from 'node:test';

import { bearing, shortestAngleDelta, smoothHeading, webMarkerRotation } from '../src/geo.ts';
import { isSignalStale } from '../src/config.ts';
import { favoriteShortcutLabel } from '../src/favoriteShortcuts.ts';
import { demoRoutes, demoStops } from '../src/mockData.ts';
import { formatNameTitleCase, selectNextBus, selectStopEta } from '../src/transitSelectors.ts';
import { formatAccraDateTime, formatAccraTime, formatCountdown, formatServiceClock, getLastShuttleState, getNextShuttleCountdown, isWithinServiceHours, parseClockMinutes } from '../src/serviceTime.ts';

test('bearing points north and wraps direction cleanly', () => {
  assert.equal(Math.round(bearing(6.67, -0.74, 6.68, -0.74)), 0);
  assert.equal(shortestAngleDelta(359, 1), 2);
  assert.ok(Math.abs(shortestAngleDelta(1, 359)) === 2);
});

test('heading smoothing follows the shortest angular path', () => {
  assert.equal(Math.round(smoothHeading(359, 1, 0.5)), 0);
  assert.equal(Math.round(smoothHeading(1, 359, 0.5)), 0);
  assert.equal(webMarkerRotation(359, false), 359);
  assert.equal(webMarkerRotation(359, true), 0);
});

test('name formatting is title case without mutating stored value', () => {
  assert.equal(formatNameTitleCase('aNYINKEDA victor'), 'Anyinkeda Victor');
});

test('Abetifi stops follow a continuous campus-to-town route order', () => {
  assert.deepEqual(demoStops.map((stop) => stop.name), [
    'University Hostel (Boarding Point 1)',
    'BBA / Shekinah Hostel Junction',
    'APSEC Road Junction',
    'Presby Univ / Pepease Rd Junction',
    'Admin Block & Great Hall (Main Campus)',
    'Kwahu East Assembly Junction',
    'Ramseyer / NKA Junction',
    'Abetifi Station Junction',
  ]);
  assert.deepEqual(demoRoutes[0].polyline, demoStops.map(({ latitude, longitude }) => ({ latitude, longitude })));
});

test('favorite stop order assigns Home and Class shortcuts and supports additional favorites', () => {
  const favorites = ['home-stop', 'class-stop', 'extra-stop'];
  assert.equal(favoriteShortcutLabel(favorites, 'home-stop'), 'Home');
  assert.equal(favoriteShortcutLabel(favorites, 'class-stop'), 'Class');
  assert.equal(favoriteShortcutLabel(favorites, 'extra-stop'), 'Favorite');
  assert.equal(favoriteShortcutLabel(favorites, 'other-stop'), null);
});

test('single stop selector prefers the lowest live ETA', () => {
  const results = selectStopEta('stop-a', [
    { busId: 'PUG 01', nextStopId: 'stop-a', etaMinutes: 5, telemetryMode: 'LIVE_DRIVER_GPS', stops: [] },
    { busId: 'PUG 02', nextStopId: 'stop-a', etaMinutes: 12, telemetryMode: 'SIMULATED_DEMO', stops: [] },
  ]);
  assert.equal(results[0].busId, 'PUG 01');
  assert.equal(results[0].etaMinutes, 5);
  assert.equal(results[1].source, 'scheduled');
});

test('next bus selection handles empty data and prefers the chosen bus when ETAs tie', () => {
  assert.equal(selectNextBus([]), null);
  const buses = [
    { busId: 'PUG 01', etaMinutes: 5 },
    { busId: 'PUG 02', etaMinutes: 5 },
  ];
  assert.equal(selectNextBus(buses, 'PUG 02')?.busId, 'PUG 02');
});

test('next bus still selects the shortest ETA when the preferred bus is slower', () => {
  const buses = [
    { busId: 'PUG 01', etaMinutes: 12 },
    { busId: 'PUG 02', etaMinutes: 4 },
  ];
  assert.equal(selectNextBus(buses, 'PUG 01')?.busId, 'PUG 02');
});

test('stop ETA selector drops unrelated buses and uses a stop-specific ETA', () => {
  const results = selectStopEta('stop-a', [
    { busId: 'PUG 01', nextStopId: 'stop-a', etaMinutes: 9, telemetryMode: 'LIVE_DRIVER_GPS', stops: [] },
    { busId: 'PUG 02', nextStopId: 'stop-b', etaMinutes: 2, telemetryMode: 'SIMULATED_DEMO', stops: [{ stopId: 'stop-a', etaMinutes: 4 }] },
    { busId: 'PUG 03', nextStopId: 'stop-c', etaMinutes: 1, telemetryMode: 'HARDWARE_TRACKER', stops: [] },
  ]);
  assert.deepEqual(results.map(({ busId, etaMinutes, source }) => ({ busId, etaMinutes, source })), [
    { busId: 'PUG 02', etaMinutes: 4, source: 'scheduled' },
    { busId: 'PUG 01', etaMinutes: 9, source: 'live' },
  ]);
});

test('stop ETA selector marks hardware tracker readings as live', () => {
  const results = selectStopEta('stop-a', [
    { busId: 'PUG 01', nextStopId: 'stop-a', etaMinutes: 3, telemetryMode: 'HARDWARE_TRACKER', stops: [] },
  ]);
  assert.equal(results[0].source, 'live');
});

test('last shuttle config handles before, during and after service', () => {
  assert.equal(parseClockMinutes('07:00'), 420);
  assert.equal(getLastShuttleState(new Date('2026-12-05T06:59:00Z')).label, 'Service starts at 07:00');
  assert.equal(getLastShuttleState(new Date('2026-12-05T07:00:00Z')).label, '');
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:15:00Z')).label, 'Last shuttle in 45 min');
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:30:00Z')).label, 'Last shuttle in 30 min');
  assert.match(getLastShuttleState(new Date('2026-12-05T20:30:00Z')).label, /Service ended/);
});

test('last shuttle starts at 07:00 in Africa/Accra and is not announced earlier', () => {
  assert.deepEqual(getLastShuttleState(new Date('2026-12-05T06:59:00Z')), {
    minutesRemaining: null,
    ended: false,
    label: 'Service starts at 07:00',
  });
  assert.deepEqual(getLastShuttleState(new Date('2026-12-05T07:00:00Z')), {
    minutesRemaining: 780,
    ended: false,
    label: '',
  });
});

test('last-shuttle banner boundary is inclusive at 19:15 Africa/Accra', () => {
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:14:00Z')).label, '');
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:15:00Z')).label, 'Last shuttle in 45 min');
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:59:00Z')).label, 'Last shuttle in 1 min');
});

test('last shuttle service ends at 20:00 Africa/Accra', () => {
  assert.deepEqual(getLastShuttleState(new Date('2026-12-05T20:00:00Z')), {
    minutesRemaining: null,
    ended: true,
    label: 'Service ended - next shuttle 07:00',
  });
});

test('service clock converts input timestamps to Africa/Accra before selecting a banner', () => {
  assert.equal(getLastShuttleState(new Date('2026-12-05T19:15:00+02:00')).label, '');
});

test('next shuttle countdown uses today before service and tomorrow after service', () => {
  assert.deepEqual(getNextShuttleCountdown(new Date('2026-12-05T06:59:00Z')), {
    minutesUntil: 1,
    timeLabel: '7:00 AM',
  });
  assert.deepEqual(getNextShuttleCountdown(new Date('2026-12-05T19:15:00Z')), {
    minutesUntil: 705,
    timeLabel: '7:00 AM',
  });
  assert.equal(getNextShuttleCountdown(new Date('2026-12-05T20:00:00Z')).minutesUntil, 660);
  assert.equal(formatCountdown(705), '11h 45m');
  assert.equal(formatCountdown(5), '5m');
});

test('service clock exposes Africa/Accra 12-hour time and service-hours edges', () => {
  assert.equal(formatServiceClock('07:00'), '7:00 AM');
  assert.equal(formatServiceClock('20:00'), '8:00 PM');
  assert.equal(formatAccraTime('2026-12-05T19:00:00Z'), '7:00 PM');
  assert.match(formatAccraDateTime('2026-12-05T19:00:00Z'), /7:00 PM$/);
  assert.equal(isWithinServiceHours(new Date('2026-12-05T06:59:00Z')), false);
  assert.equal(isWithinServiceHours(new Date('2026-12-05T07:00:00Z')), true);
  assert.equal(isWithinServiceHours(new Date('2026-12-05T20:00:00Z')), false);
});

test('heading wrap chooses the one-degree path across north', () => {
  assert.equal(shortestAngleDelta(359, 0), 1);
  assert.equal(shortestAngleDelta(0, 359), -1);
  assert.equal(smoothHeading(359, 0, 1), 0);
});

test('signal freshness uses the configured strict 60-second threshold', () => {
  const now = Date.parse('2026-12-05T20:00:00.000Z');
  assert.equal(isSignalStale(new Date(now - 60_000).toISOString(), now), false);
  assert.equal(isSignalStale(new Date(now - 60_001).toISOString(), now), true);
});

test('invalid signal timestamps are treated as stale', () => {
  assert.equal(isSignalStale('not-a-timestamp', Date.now()), true);
});
