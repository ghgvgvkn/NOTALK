// Regressions for bugs that reached the running app.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRide, RIDES } from '../src/lib/rides.ts';

test('a deep link to an unknown ride resolves to nothing, not to another ride', () => {
  // The bug: `RIDES.find(...) ?? RIDES[0]`. A stale push link — notalk://ride/NT-9999
  // — silently opened a DIFFERENT ride, showing one rider another rider's
  // silence report, route and fare. Not-found has to stay not-found.
  assert.equal(findRide('NT-9999'), undefined);
  assert.equal(findRide(''), undefined);
  assert.equal(findRide(undefined), undefined);
  assert.notEqual(findRide('NT-9999'), RIDES[0]);
});

test('a known ride resolves, whatever case the link arrives in', () => {
  assert.equal(findRide('NT-1042')?.id, 'NT-1042');
  assert.equal(findRide('nt-1042')?.id, 'NT-1042');
});

test('every ride record is internally consistent', () => {
  for (const r of RIDES) {
    assert.match(r.id, /^NT-\d{4}$/, `${r.id} is not a ride code`);
    assert.ok(r.silencePct >= 0 && r.silencePct <= 100, `${r.id} silence out of range`);
    assert.ok(r.minutes > 0, `${r.id} has no duration`);
    assert.ok(r.events.length > 0, `${r.id} has an empty monitor log`);
    assert.ok(r.fare.length > 0, `${r.id} has no fare breakdown`);
    assert.ok(r.ratedDriving >= 0 && r.ratedDriving <= 5, `${r.id} driving rating out of range`);
    assert.ok(r.ratedSilence >= 0 && r.ratedSilence <= 5, `${r.id} silence rating out of range`);
    // A ride with words spoken cannot also claim a perfect silence rate.
    if (r.wordsToYou > 0) {
      assert.ok(r.silencePct < 100, `${r.id} claims 100% silence but logs ${r.wordsToYou} words`);
    }
  }
});
