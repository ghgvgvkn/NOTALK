// Safety math — route-deviation detection (an Uber-style safety feature).
// The ride corridor is the straight pickup→drop-off segment (plus stops later);
// straying beyond the alert radius notifies the rider and trusted contacts.

import type { LatLng } from './types.ts';

export const ROUTE_DEVIATION_ALERT_M = 400;

/** Meters from `current` to the pickup→dropoff segment (equirectangular approx — fine at city scale). */
export function corridorDeviationM(pickup: LatLng, dropoff: LatLng, current: LatLng): number {
  const lat0 = ((pickup.lat + dropoff.lat) / 2) * (Math.PI / 180);
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * Math.cos(lat0);
  const toXY = (p: LatLng) => ({ x: p.lng * mPerDegLng, y: p.lat * mPerDegLat });
  const a = toXY(pickup);
  const b = toXY(dropoff);
  const c = toXY(current);
  const abx = b.x - a.x, aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  let t = len2 === 0 ? 0 : ((c.x - a.x) * abx + (c.y - a.y) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * abx, py = a.y + t * aby;
  return Math.hypot(c.x - px, c.y - py);
}
