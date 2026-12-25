import test from 'node:test';
import assert from 'node:assert/strict';
import { nextKothSlots } from '../public/assets/koth-calendar.js';

function slots(now) {
  return nextKothSlots(new Date(now)).map(row => [row.title, row.date.toISOString()]);
}
const normal = 'King of the Hill · WinterFell';
const blitz = 'Weekend Blitz · WinterFell';

test('King of the Hill runs once a day at 3 PM Eastern from Monday to Thursday', () => {
  assert.deepEqual(slots('2026-12-21T06:00Z'), [
    [normal, '2026-12-21T20:00:00.000Z'], [blitz, '2026-12-25T20:00:00.000Z']
  ]);
  assert.deepEqual(slots('2026-12-21T20:00Z')[0], [normal, '2026-12-22T20:00:00.000Z']);
});
test('Weekend Blitz replaces it from Friday to Sunday', () => {
  for (const day of [25, 26, 27]) {
    assert.deepEqual(slots(`2026-12-${day}T19:59Z`)[0], [blitz, `2026-12-${day}T20:00:00.000Z`]);
  }
  assert.deepEqual(slots('2026-12-27T20:00Z')[0], [normal, '2026-12-28T20:00:00.000Z']);
});
test('3 PM follows the Eastern daylight saving transition', () => {
  assert.deepEqual(slots('2027-03-13T20:00Z')[0], [blitz, '2027-03-14T19:00:00.000Z']);
  assert.deepEqual(slots('2027-11-06T19:00Z')[0], [blitz, '2027-11-07T20:00:00.000Z']);
});
