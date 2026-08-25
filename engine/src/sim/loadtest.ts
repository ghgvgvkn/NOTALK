// LOAD TEST — does dispatch hold up at city scale?
//
//   node src/sim/loadtest.ts [drivers] [requests]
//
// Measures what actually matters: how long one dispatch takes, and how many
// drivers it had to look at. If the spatial index works, the second number
// stays flat as the fleet grows — that is the whole point of the index.

import { MockBackend } from '../api/mock.ts';
import { DriverSpatialIndex } from '../dispatch/spatial.ts';
import type { LatLng } from '../domain/types.ts';

const DRIVERS = Number(process.argv[2] ?? 5000);
const REQUESTS = Number(process.argv[3] ?? 500);
const CENTER = { lat: 31.951, lng: 35.910 };

function scatter(n: number, spreadDeg: number): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      lat: CENTER.lat + (Math.random() - 0.5) * spreadDeg,
      lng: CENTER.lng + (Math.random() - 0.5) * spreadDeg,
    });
  }
  return out;
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[i] * 1000) / 1000;
}

console.log(`\n— no.talk dispatch load test —\n${DRIVERS} drivers · ${REQUESTS} ride requests\n`);

// 1 · raw index throughput
const idx = new DriverSpatialIndex();
const positions = scatter(DRIVERS, 0.6);
const tIndex = performance.now();
positions.forEach((p, i) => idx.upsert(`d${i}`, p));
const indexMs = performance.now() - tIndex;
console.log(`index build       ${indexMs.toFixed(1)} ms for ${DRIVERS} drivers ` +
  `(${(indexMs / DRIVERS * 1000).toFixed(2)} µs each)`);

const lookups: number[] = [];
const scanned: number[] = [];
for (const pickup of scatter(REQUESTS, 0.4)) {
  const t = performance.now();
  const found = idx.candidates(pickup, { want: 16, radiusM: 8000 });
  lookups.push(performance.now() - t);
  scanned.push(found.length);
}
lookups.sort((a, b) => a - b);
const avgScanned = scanned.reduce((a, b) => a + b, 0) / scanned.length;
console.log(`candidate lookup  p50 ${pct(lookups, 50)} ms · p95 ${pct(lookups, 95)} ms · p99 ${pct(lookups, 99)} ms`);
console.log(`drivers examined  ${avgScanned.toFixed(1)} of ${DRIVERS} on average ` +
  `(${(avgScanned / DRIVERS * 100).toFixed(2)}% of the fleet)`);

// 2 · end-to-end dispatch through the real backend
const backend = new MockBackend();
const rider = await backend.signUp({ fullName: 'Load Rider' });
await backend.verifyPhoneOtp(rider.id, '+962790000000');

const fleetSize = Math.min(DRIVERS, 1500);
const near = scatter(fleetSize, 0.25);
for (let i = 0; i < fleetSize; i++) {
  const d = await backend.signUp({ fullName: `D${i}` });
  const app = await backend.submitDriverApplication(d.id, {
    fullName: `D${i}`, carMake: 'Toyota', carModel: 'RAV4', carYear: 2023,
    plate: `22-${i}`, services: ['silent'],
  });
  await backend.approveDriverApplication(app);
  await backend.setDriverPresence(d.id, true, near[i]);
}

const dispatches: number[] = [];
const examined: number[] = [];
let matched = 0;
for (const pickup of scatter(Math.min(REQUESTS, 300), 0.2)) {
  const t = performance.now();
  const { offers } = await backend.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup, pickupLabel: 'Load test',
    openRide: true,
  });
  dispatches.push(performance.now() - t);
  examined.push(backend.lastDispatchScanned);
  if (offers.length > 0) matched += 1;
}
dispatches.sort((a, b) => a - b);
console.log(`\nfull dispatch     p50 ${pct(dispatches, 50)} ms · p95 ${pct(dispatches, 95)} ms · p99 ${pct(dispatches, 99)} ms`);
console.log(`  (request → eligibility → ETA ranking → offers written, ${fleetSize} online)`);
console.log(`scan per dispatch ${(examined.reduce((a, b) => a + b, 0) / examined.length).toFixed(1)} drivers`);
console.log(`match rate        ${Math.round((matched / dispatches.length) * 100)}% of requests got an offer`);

const p95 = pct(dispatches, 95);
console.log(`\nverdict: ${p95 < 50 ? 'PASS' : 'INVESTIGATE'} — p95 dispatch ${p95} ms ` +
  `(a rider should never wait more than ~50 ms for the offer to go out)\n`);
