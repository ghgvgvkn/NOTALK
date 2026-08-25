// Research-round test: payment invisibility — the platform never exposes how
// the rider pays to the driver, killing Amman's #1 rider pain (the "cash or
// visa?" phone call) at the type-system level.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockBackend } from '../src/api/mock.ts';

const PICKUP = { lat: 31.951, lng: 35.910 };
const DROPOFF = { lat: 31.962, lng: 35.905 };

test('payment invisibility: offers carry no payment method — the chauffeur never sees how you pay', async () => {
  let t = 0;
  const b = new MockBackend({ nowMs: () => t });
  const rider = await b.signUp({ fullName: 'Lina' });
  await b.verifyPhoneOtp(rider.id, '+962790000341');
  const omar = await b.signUp({ fullName: 'Omar' });
  const app = await b.submitDriverApplication(omar.id, {
    fullName: 'Omar', carMake: 'BMW', carModel: 'X5', carYear: 2024,
    plate: '22-7', services: ['silent'],
  });
  await b.approveDriverApplication(app);
  await b.setDriverPresence(omar.id, true, { lat: 31.9512, lng: 35.9102 });

  t = 1000;
  const { offers } = await b.requestRide(rider.id, {
    mode: 'silent', tier: 'premium', pickup: PICKUP, pickupLabel: 'Abdoun',
    dropoff: DROPOFF, payment: 'apple_pay',
  });
  assert.equal(offers.length, 1);
  assert.ok(!('payment' in offers[0]));
  assert.ok(!('paymentMethod' in offers[0]));
});
