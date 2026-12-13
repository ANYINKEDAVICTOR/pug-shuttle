import assert from 'node:assert/strict';
import test from 'node:test';

import { parseSmsKeyword, formatSmsArrival } from '../src/smsFallback.ts';
import { canAccessRole, canUseAdminAnalytics, canUseDriverControls } from '../src/roleGuard.ts';
import { translate } from '../src/i18n.ts';
import { canSubmitCrowdingReport, crowdingCooldownRemaining, formatReportAge } from '../src/crowding.ts';
import { isSlowConnection, retryDelayMs } from '../src/network.ts';
import { parsePickupCode } from '../src/driverCheckin.ts';
import { adminAnalyticsToCsv, mockAdminAnalytics } from '../src/adminAnalytics.ts';
import { arrivalNotificationTiming, shouldScheduleLocalNotice } from '../src/notificationSchedule.ts';
import { mockPayment } from '../src/payment.ts';

test('SMS keyword parser accepts PUG1 and optional stop', () => {
  assert.deepEqual(parseSmsKeyword(' pug1  main campus '), { keyword: 'PUG1', stopName: 'MAIN CAMPUS' });
  assert.equal(parseSmsKeyword('HELLO'), null);
  assert.equal(formatSmsArrival('Main Campus', 'PUG 01', 6), 'PUG: PUG 01 to Main Campus in 6 min.');
});

test('SMS parser accepts the keyword alone and normalizes whitespace and case', () => {
  assert.deepEqual(parseSmsKeyword('PUG1'), { keyword: 'PUG1', stopName: null });
  assert.deepEqual(parseSmsKeyword('  pug1   north   gate  '), { keyword: 'PUG1', stopName: 'NORTH GATE' });
});

test('SMS parser rejects empty input and keyword lookalikes', () => {
  assert.equal(parseSmsKeyword(''), null);
  assert.equal(parseSmsKeyword('PUG10 Main Campus'), null);
  assert.equal(parseSmsKeyword('PUG1x'), null);
});

test('SMS arrival reply clamps negative ETA to zero', () => {
  assert.equal(formatSmsArrival('Main Campus', 'PUG 01', -4), 'PUG: PUG 01 to Main Campus in 0 min.');
});

test('role guards keep driver and admin actions isolated', () => {
  assert.equal(canUseDriverControls('driver'), true);
  assert.equal(canUseDriverControls('student'), false);
  assert.equal(canUseAdminAnalytics('admin'), true);
  assert.equal(canAccessRole('staff', ['student', 'staff']), true);
});

test('driver controls are denied to every non-driver role', () => {
  for (const role of ['student', 'staff', 'admin']) {
    assert.equal(canUseDriverControls(role), false, `${role} must not use driver controls`);
  }
});

test('admin analytics is denied to every non-admin role', () => {
  for (const role of ['student', 'staff', 'driver']) {
    assert.equal(canUseAdminAnalytics(role), false, `${role} must not access admin analytics`);
  }
});

test('role route guard allows only explicitly listed roles', () => {
  assert.equal(canAccessRole('driver', ['driver']), true);
  assert.equal(canAccessRole('admin', ['driver']), false);
  assert.equal(canAccessRole('student', []), false);
});

test('English and Twi locale keys are available', () => {
  assert.equal(translate('en', 'nextShuttle'), 'Next shuttle');
  assert.equal(translate('tw', 'nextShuttle'), 'Boda a edi so');
});

test('slow-connection hints recognize constrained mobile connections', () => {
  assert.equal(isSlowConnection('2g'), true);
  assert.equal(isSlowConnection('3G'), true);
  assert.equal(isSlowConnection('4g', 0.6), true);
  assert.equal(isSlowConnection('4g', 4), false);
  assert.equal(isSlowConnection(undefined, undefined), false);
});

test('retry delays grow exponentially and cap at one minute', () => {
  assert.deepEqual([0, 1, 2, 3].map((attempt) => retryDelayMs(attempt)), [2_000, 4_000, 8_000, 16_000]);
  assert.equal(retryDelayMs(20), 60_000);
  assert.equal(retryDelayMs(-1), 2_000);
  assert.equal(retryDelayMs(Number.NaN), 2_000);
});

test('driver check-in accepts a QR payload or pickup ID and rejects other links', () => {
  assert.equal(parsePickupCode(' pugshuttle://board/pickup-123-abcd '), 'pickup-123-abcd');
  assert.equal(parsePickupCode('pickup-123-abcd'), 'pickup-123-abcd');
  assert.equal(parsePickupCode('https://example.test/board/pickup-123'), null);
  assert.equal(parsePickupCode(''), null);
});

test('admin analytics CSV includes demand, wait, ratings, and escaped report labels', () => {
  const csv = adminAnalyticsToCsv({
    ...mockAdminAnalytics,
    demandByStopHour: [{ stopId: 'stop-1', stopName: 'Main, Campus', hour: 7, count: 12 }],
  });
  assert.match(csv, /"Average wait minutes","8"/);
  assert.match(csv, /"Main, Campus","07:00","12"/);
  assert.match(csv, /"driver_issue","2"/);
});

test('payment scaffold returns an explicitly mock approval for each provider', async () => {
  for (const provider of ['MTN_MOMO', 'TELECEL_CASH']) {
    const result = await mockPayment(provider);
    assert.equal(result.status, 'mock_approved');
    assert.equal(result.provider, provider);
    assert.match(result.reference, new RegExp(`^PUG-MOCK-${provider}-\\d+$`));
  }
});

test('arrival reminder fires at the selected lead time, immediately when ETA is shorter', () => {
  assert.deepEqual(arrivalNotificationTiming(8, 3), { leadMinutes: 3, delaySeconds: 300 });
  assert.deepEqual(arrivalNotificationTiming(2, 5), { leadMinutes: 2, delaySeconds: 0 });
  assert.throws(() => arrivalNotificationTiming(-1, 3), RangeError);
});

test('local notices respect the separately enabled arrival and route alert preferences', () => {
  const prefs = { busArrivalAlerts: true, delayNotifications: false };
  assert.equal(shouldScheduleLocalNotice('arrival', prefs), true);
  assert.equal(shouldScheduleLocalNotice('route', prefs), false);
  assert.equal(shouldScheduleLocalNotice('schedule', prefs), false);
});

test('crowding cooldown is scoped to the same user and shuttle', () => {
  const now = Date.parse('2026-12-05T20:00:00.000Z');
  const reports = [{ userId: 'student-a', shuttleId: 'PUG 01', createdAt: new Date(now - 30_000).toISOString() }];
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 01', now), false);
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 02', now), true);
  assert.equal(canSubmitCrowdingReport(reports, 'student-b', 'PUG 01', now), true);
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 01', now + 120_000), true);
});

test('crowding cooldown remaining and report age are bounded and readable', () => {
  const now = Date.parse('2026-12-05T20:00:00.000Z');
  const last = new Date(now - 30_000).toISOString();
  assert.equal(crowdingCooldownRemaining(last, now), 90);
  assert.equal(crowdingCooldownRemaining(last, now + 120_000), 0);
  assert.equal(crowdingCooldownRemaining('invalid', now), 0);
  assert.equal(formatReportAge(last, now), 'reported just now');
  assert.equal(formatReportAge(new Date(now - 4 * 60_000).toISOString(), now), 'reported 4 min ago');
});

test('crowding rate limit blocks reports until the full two-minute boundary', () => {
  const now = Date.parse('2026-12-05T20:00:00.000Z');
  const reports = [{ userId: 'student-a', shuttleId: 'PUG 01', createdAt: new Date(now - 120_000).toISOString() }];
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 01', now - 1), false);
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 01', now), true);
  assert.equal(crowdingCooldownRemaining(reports[0].createdAt, now - 1), 1);
});

test('crowding reports on another bus do not consume this bus cooldown', () => {
  const now = Date.parse('2026-12-05T20:00:00.000Z');
  const reports = [{ userId: 'student-a', shuttleId: 'PUG 02', createdAt: new Date(now - 30_000).toISOString() }];
  assert.equal(canSubmitCrowdingReport(reports, 'student-a', 'PUG 01', now), true);
});
