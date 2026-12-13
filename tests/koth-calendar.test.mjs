import test from 'node:test';
import assert from 'node:assert/strict';
import { nextKothSlots } from '../public/assets/koth-calendar.js';

function slots(now) {
  return nextKothSlots(new Date(now)).map(row => [row.title, row.date.toISOString()]);
}
const normal = 'King of the Hill · WinterFell';
const blitz = 'Weekend Blitz · WinterFell';

test('WinterFell starts Sunday afternoon and Friday morning is still normal', () => {
  assert.equal(slots('2026-12-01T00:00Z').length, 0);
  assert.deepEqual(slots('2026-12-13T06:00Z'), [
    [normal, '2026-12-13T18:00:00.000Z'], [blitz, '2026-12-18T18:00:00.000Z']
  ]);
  assert.deepEqual(slots('2026-12-18T09:59Z'), [
    [normal, '2026-12-18T10:00:00.000Z'], [blitz, '2026-12-18T18:00:00.000Z']
  ]);
});
test('Blitz replaces regular slots through Sunday evening in Eastern time', () => {
  assert.deepEqual(slots('2026-12-21T01:59Z'), [
    [blitz, '2026-12-21T02:00:00.000Z'], [normal, '2026-12-21T10:00:00.000Z']
  ]);
  assert.deepEqual(slots('2026-12-21T02:00Z')[0], [normal, '2026-12-21T10:00:00.000Z']);
});
test('local 5 AM follows the Eastern daylight saving transition', () => {
  assert.deepEqual(slots('2027-03-14T08:10Z')[0], [blitz, '2027-03-14T09:00:00.000Z']);
});
