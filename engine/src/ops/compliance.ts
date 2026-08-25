// COMPLIANCE & INSURANCE — the paperwork that keeps the licence.
//
// Three jobs:
//   1. DOCUMENT REGISTRY — licence, registration, insurance, police clearance
//      and the vehicle's age. Anything expired takes the chauffeur offline
//      automatically; anything expiring soon nags before it bites.
//   2. PER-TRIP INSURANCE — a record attached to every ride, so a claim months
//      later can prove exactly who was covered under which policy.
//   3. LTRC REPORTING — Jordan's regulator wants periodic fleet and trip
//      numbers. This produces that file instead of someone counting by hand.

import { round3 } from '../domain/util.ts';

export type DocKind = 'licence' | 'registration' | 'insurance' | 'police_clearance' | 'ltrc_permit';
export type DocStatus = 'valid' | 'expiring' | 'expired' | 'missing';

export interface ComplianceDoc {
  driverId: string;
  kind: DocKind;
  reference: string;
  expiresAtMs: number | null;
  verifiedAtMs: number | null;
}

export interface DocState extends ComplianceDoc {
  status: DocStatus;
  daysLeft: number | null;
}

/** Jordan's 2025 ride-hailing rules: vehicles must be 5 years old or newer. */
export const MAX_VEHICLE_AGE_YEARS = 5;
export const REQUIRED_DOCS: DocKind[] = ['licence', 'registration', 'insurance', 'police_clearance'];
export const EXPIRY_WARNING_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;

export class ComplianceRegistry {
  private docs = new Map<string, ComplianceDoc[]>();
  private readonly nowMs: () => number;

  constructor(opts?: { nowMs?: () => number }) {
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  upsert(doc: ComplianceDoc): void {
    const list = (this.docs.get(doc.driverId) ?? []).filter(d => d.kind !== doc.kind);
    list.push(doc);
    this.docs.set(doc.driverId, list);
  }

  private stateOf(doc: ComplianceDoc): DocState {
    if (doc.expiresAtMs == null) {
      return { ...doc, status: doc.verifiedAtMs ? 'valid' : 'missing', daysLeft: null };
    }
    const daysLeft = Math.floor((doc.expiresAtMs - this.nowMs()) / DAY);
    const status: DocStatus = daysLeft < 0 ? 'expired'
      : daysLeft <= EXPIRY_WARNING_DAYS ? 'expiring' : 'valid';
    return { ...doc, status, daysLeft };
  }

  /** Every required document for one chauffeur, including the ones never uploaded. */
  forDriver(driverId: string): DocState[] {
    const held = this.docs.get(driverId) ?? [];
    return REQUIRED_DOCS.map(kind => {
      const doc = held.find(d => d.kind === kind);
      return doc ? this.stateOf(doc)
        : { driverId, kind, reference: '', expiresAtMs: null, verifiedAtMs: null,
            status: 'missing' as DocStatus, daysLeft: null };
    });
  }

  /** Hard gate: an expired or missing document means no dispatch. */
  canDrive(driverId: string, vehicleYear?: number): { ok: boolean; reasons: string[] } {
    const reasons: string[] = [];
    for (const d of this.forDriver(driverId)) {
      if (d.status === 'expired') reasons.push(`${d.kind.replace('_', ' ')} expired`);
      if (d.status === 'missing') reasons.push(`${d.kind.replace('_', ' ')} missing`);
    }
    if (vehicleYear != null) {
      const age = new Date(this.nowMs()).getUTCFullYear() - vehicleYear;
      if (age > MAX_VEHICLE_AGE_YEARS) {
        reasons.push(`vehicle is ${age} years old — limit is ${MAX_VEHICLE_AGE_YEARS}`);
      }
    }
    return { ok: reasons.length === 0, reasons };
  }

  expiringSoon(days = EXPIRY_WARNING_DAYS): DocState[] {
    const out: DocState[] = [];
    for (const driverId of this.docs.keys()) {
      for (const d of this.forDriver(driverId)) {
        if (d.status === 'expiring' && (d.daysLeft ?? 0) <= days) out.push(d);
        if (d.status === 'expired') out.push(d);
      }
    }
    return out.sort((a, b) => (a.daysLeft ?? -999) - (b.daysLeft ?? -999));
  }
}

// ── per-trip insurance ─────────────────────────────────────────────
export interface TripInsuranceRecord {
  rideId: string;
  rideCode: string;
  driverId: string;
  policyRef: string;
  insurer: string;
  coverageJod: number;
  startedAtMs: number;
  endedAtMs: number | null;
}

export class TripInsurance {
  private records = new Map<string, TripInsuranceRecord>();

  /** Stamped when a ride starts — proves cover was live at that moment. */
  attach(rec: Omit<TripInsuranceRecord, 'endedAtMs'>): TripInsuranceRecord {
    const full: TripInsuranceRecord = { ...rec, endedAtMs: null };
    this.records.set(rec.rideId, full);
    return { ...full };
  }

  close(rideId: string, atMs: number): TripInsuranceRecord | null {
    const r = this.records.get(rideId);
    if (!r) return null;
    r.endedAtMs = atMs;
    return { ...r };
  }

  forRide(rideId: string): TripInsuranceRecord | null {
    const r = this.records.get(rideId);
    return r ? { ...r } : null;
  }

  /** Any completed ride with no insurance record is a compliance hole. */
  uninsured(completedRideIds: string[]): string[] {
    return completedRideIds.filter(id => !this.records.has(id));
  }
}

// ── LTRC reporting ─────────────────────────────────────────────────
export interface LtrcReport {
  periodStartMs: number;
  periodEndMs: number;
  licenceNumber: string;
  totalRides: number;
  completedRides: number;
  cancelledRides: number;
  activeVehicles: number;
  activeDrivers: number;
  totalDistanceKm: number;
  grossRevenueJod: number;
  platformCommissionJod: number;
  incidentsReported: number;
}

export function buildLtrcReport(input: {
  licenceNumber: string;
  periodStartMs: number;
  periodEndMs: number;
  rides: Array<{ status: string; distanceM: number; fare: number; completedAtMs: number | null }>;
  activeVehicles: number;
  activeDrivers: number;
  incidents: number;
  takeRate: number;
}): LtrcReport {
  const inPeriod = input.rides.filter(r =>
    r.completedAtMs != null &&
    r.completedAtMs >= input.periodStartMs &&
    r.completedAtMs <= input.periodEndMs);
  const completed = inPeriod.filter(r => r.status === 'completed');
  const gross = round3(completed.reduce((s, r) => s + r.fare, 0));
  return {
    periodStartMs: input.periodStartMs,
    periodEndMs: input.periodEndMs,
    licenceNumber: input.licenceNumber,
    totalRides: inPeriod.length,
    completedRides: completed.length,
    cancelledRides: inPeriod.filter(r => r.status.startsWith('cancelled')).length,
    activeVehicles: input.activeVehicles,
    activeDrivers: input.activeDrivers,
    totalDistanceKm: round3(completed.reduce((s, r) => s + r.distanceM, 0) / 1000),
    grossRevenueJod: gross,
    platformCommissionJod: round3(gross * input.takeRate),
    incidentsReported: input.incidents,
  };
}

/** CSV the regulator can open directly. */
export function ltrcReportCsv(r: LtrcReport): string {
  const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const rows: Array<[string, string | number]> = [
    ['licence_number', r.licenceNumber],
    ['period_start', d(r.periodStartMs)],
    ['period_end', d(r.periodEndMs)],
    ['total_rides', r.totalRides],
    ['completed_rides', r.completedRides],
    ['cancelled_rides', r.cancelledRides],
    ['active_vehicles', r.activeVehicles],
    ['active_drivers', r.activeDrivers],
    ['total_distance_km', r.totalDistanceKm],
    ['gross_revenue_jod', r.grossRevenueJod],
    ['platform_commission_jod', r.platformCommissionJod],
    ['incidents_reported', r.incidentsReported],
  ];
  return 'field,value\n' + rows.map(([k, v]) => `${k},${v}`).join('\n');
}
