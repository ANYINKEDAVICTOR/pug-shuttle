import assert from 'node:assert/strict';
import test from 'node:test';
import { tripsToCsv } from '../src/csv.ts';

const sampleTrip = {
  id: 'trip-001',
  label: 'Hostel, "West" → Main Campus',
  routeId: 'route-1',
  shuttleId: 'PUG 01',
  driverId: 'driver-01',
  direction: 'hostel_to_campus',
  date: '2026-11-30',
  departureTime: '08:00',
  arrivalTime: '08:08',
  durationMinutes: 8,
  distanceKm: 2.4,
  status: 'completed',
  studentIds: ['student-001'],
};

test('CSV export includes shuttle fields and escapes commas and quotes', () => {
  const csv = tripsToCsv([sampleTrip], { 'route-1': 'Hostel, "West" → Campus' });

  assert.equal(csv, [
    '"Trip ID","Date","Route","Shuttle","Departure","Arrival","Duration (min)","Status"',
    '"trip-001","2026-11-30","Hostel, ""West"" → Campus","PUG 01","08:00","08:08","8","completed"',
  ].join('\r\n'));
});

test('CSV export returns just the header for an empty range', () => {
  assert.equal(
    tripsToCsv([], {}),
    '"Trip ID","Date","Route","Shuttle","Departure","Arrival","Duration (min)","Status"',
  );
});
