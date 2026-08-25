// THE CONTROL ROOM — everything you and your staff need to run no.talk.
//
// Watch every live ride, see where each car is, catch security incidents the
// moment they fire, take support calls and follow them up, rank chauffeurs
// best-to-worst, count the fleet, find the busiest places, and change pricing
// without a deploy. Staff act under roles, and every change is audited.

import type {
  DriverInfo, LatLng, Ride, RideMode, Violation,
} from '../domain/types.ts';
import type { CellSurge, SurgeEngine } from '../pricing/surge.ts';
import type { TierPricing } from '../domain/pricing.ts';
import { haversineM, newId, round3 } from '../domain/util.ts';

// ── staff & permissions ────────────────────────────────────────────
export type StaffRole = 'owner' | 'ops_manager' | 'dispatcher' | 'support_agent' | 'finance' | 'viewer';

export type Permission =
  | 'view_live' | 'view_finance' | 'edit_pricing' | 'edit_surge'
  | 'refund' | 'suspend_driver' | 'reassign_ride' | 'cancel_ride'
  | 'resolve_incident' | 'manage_staff' | 'export_data';

const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  owner: ['view_live','view_finance','edit_pricing','edit_surge','refund','suspend_driver','reassign_ride','cancel_ride','resolve_incident','manage_staff','export_data'],
  ops_manager: ['view_live','view_finance','edit_pricing','edit_surge','refund','suspend_driver','reassign_ride','cancel_ride','resolve_incident','export_data'],
  dispatcher: ['view_live','reassign_ride','cancel_ride','resolve_incident'],
  support_agent: ['view_live','refund','resolve_incident'],
  finance: ['view_finance','refund','export_data'],
  viewer: ['view_live'],
};

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  active: boolean;
}

export class PermissionError extends Error {
  constructor(perm: Permission) {
    super(`PERMISSION_DENIED: ${perm}`);
    this.name = 'PermissionError';
  }
}

export function permissionsFor(role: StaffRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

// ── incidents & support ────────────────────────────────────────────
export type IncidentKind = 'sos' | 'route_deviation' | 'silence_violation' | 'accident' | 'dispute' | 'other';
export type IncidentSeverity = 'critical' | 'high' | 'normal';
export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';

export interface Incident {
  id: string;
  rideId: string | null;
  rideCode: string | null;
  kind: IncidentKind;
  severity: IncidentSeverity;
  status: IncidentStatus;
  summary: string;
  assignedTo: string | null;
  createdAtMs: number;
  resolvedAtMs: number | null;
  notes: Array<{ byStaff: string; text: string; atMs: number }>;
}

export type TicketChannel = 'chat' | 'phone' | 'email';
export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  rideCode: string | null;
  channel: TicketChannel;
  subject: string;
  status: 'open' | 'pending_customer' | 'resolved';
  /** Set when a call needs a call-back; the queue sorts by this. */
  followUpAtMs: number | null;
  assignedTo: string | null;
  createdAtMs: number;
  notes: Array<{ byStaff: string; text: string; atMs: number }>;
}

// ── dashboard shapes ───────────────────────────────────────────────
export interface LiveRideView {
  rideId: string;
  code: string;
  status: string;
  mode: RideMode;
  riderName: string;
  driverName: string | null;
  driverId: string | null;
  pickupLabel: string;
  dropoffLabel: string | null;
  /** Where the car is right now. */
  driverLocation: LatLng | null;
  etaMinutes: number | null;
  fare: number | null;
  silenceEvents: number;
  hasIncident: boolean;
  startedAtMs: number | null;
}

export interface DriverRanking {
  driverId: string;
  name: string;
  silenceScore: number;
  silenceStreak: number;
  totalRides: number;
  ratingDriving: number;
  violations: number;
  cancellations: number;
  online: boolean;
  /** Composite standing 0..100 — what "top" and "worst" are sorted by. */
  standing: number;
}

export interface FleetSummary {
  totalDrivers: number;
  onlineNow: number;
  onRideNow: number;
  idleNow: number;
  suspended: number;
  byService: Record<string, number>;
  documentsExpiringSoon: number;
}

export interface PlaceStat {
  label: string;
  pickups: number;
  dropoffs: number;
  total: number;
  revenue: number;
}

export interface OpsOverview {
  ridesToday: number;
  activeNow: number;
  completedToday: number;
  cancelledToday: number;
  revenueToday: number;
  perfectlySilentPct: number;
  openIncidents: number;
  criticalIncidents: number;
  openTickets: number;
  callsToReturn: number;
  onlineDrivers: number;
  avgPickupEtaMin: number;
  surgeCellsActive: number;
}

export interface AdminDataSource {
  rides(): Ride[];
  drivers(): DriverInfo[];
  nameOf(userId: string): string;
  violations(): Violation[];
  driverLocation(driverId: string): LatLng | null;
  surge(): SurgeEngine | null;
  pricing(): Record<string, TierPricing>;
}

export interface AuditEntry {
  id: string;
  staffId: string;
  action: string;
  target: string;
  detail: string;
  atMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class AdminConsole {
  private readonly src: AdminDataSource;
  private readonly nowMs: () => number;
  private staff = new Map<string, StaffMember>();
  private incidentList: Incident[] = [];
  private ticketList: SupportTicket[] = [];
  private auditTrail: AuditEntry[] = [];
  private suspended = new Set<string>();
  private cancellationsByDriver = new Map<string, number>();

  constructor(src: AdminDataSource, opts?: { nowMs?: () => number }) {
    this.src = src;
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  // ── staff ────────────────────────────────────────────────────────
  addStaff(name: string, role: StaffRole): StaffMember {
    const member: StaffMember = { id: newId('stf'), name, role, active: true };
    this.staff.set(member.id, member);
    return { ...member };
  }
  setStaffRole(actorId: string, staffId: string, role: StaffRole): StaffMember {
    this.require(actorId, 'manage_staff');
    const m = this.staff.get(staffId);
    if (!m) throw new Error('STAFF_NOT_FOUND');
    m.role = role;
    this.audit(actorId, 'staff.role', staffId, `role → ${role}`);
    return { ...m };
  }
  deactivateStaff(actorId: string, staffId: string): void {
    this.require(actorId, 'manage_staff');
    const m = this.staff.get(staffId);
    if (m) { m.active = false; this.audit(actorId, 'staff.deactivate', staffId, 'access revoked'); }
  }
  staffList(): StaffMember[] { return [...this.staff.values()].map(s => ({ ...s })); }

  can(staffId: string, perm: Permission): boolean {
    const m = this.staff.get(staffId);
    if (!m || !m.active) return false;
    return ROLE_PERMISSIONS[m.role].includes(perm);
  }
  private require(staffId: string, perm: Permission): void {
    if (!this.can(staffId, perm)) throw new PermissionError(perm);
  }

  // ── the live board ───────────────────────────────────────────────
  liveRides(staffId: string): LiveRideView[] {
    this.require(staffId, 'view_live');
    const active = new Set(['accepted', 'arrived', 'in_progress']);
    const viol = this.src.violations();
    const incidentRides = new Set(this.incidentList.filter(i => i.status !== 'resolved').map(i => i.rideId));
    return this.src.rides()
      .filter(r => active.has(r.status))
      .map(r => ({
        rideId: r.id,
        code: r.code,
        status: r.status,
        mode: r.mode,
        riderName: this.src.nameOf(r.riderId),
        driverName: r.driverId ? this.src.nameOf(r.driverId) : null,
        driverId: r.driverId,
        pickupLabel: r.pickupLabel,
        dropoffLabel: r.dropoffLabel,
        driverLocation: r.driverId ? this.src.driverLocation(r.driverId) : null,
        etaMinutes: this.etaFor(r),
        fare: r.fare?.total ?? r.quote?.total ?? null,
        silenceEvents: viol.filter(v => v.rideId === r.id && !v.isWarning).length,
        hasIncident: incidentRides.has(r.id),
        startedAtMs: r.startedAtMs,
      }))
      .sort((a, b) => Number(b.hasIncident) - Number(a.hasIncident));
  }

  private etaFor(r: Ride): number | null {
    if (!r.driverId) return null;
    const loc = this.src.driverLocation(r.driverId);
    if (!loc) return null;
    const target = r.status === 'in_progress' ? (r.dropoff ?? r.pickup) : r.pickup;
    const m = haversineM(loc, target) * 1.35;
    return Math.max(1, Math.ceil((m / 1000 / 28) * 60));
  }

  /** One ride, everything known — what support opens when a customer calls. */
  rideDetail(staffId: string, codeOrId: string): (LiveRideView & {
    incidents: Incident[]; tickets: SupportTicket[];
  }) | null {
    this.require(staffId, 'view_live');
    const ride = this.src.rides().find(r => r.code === codeOrId || r.id === codeOrId);
    if (!ride) return null;
    const live = this.liveRides(staffId).find(l => l.rideId === ride.id);
    const base: LiveRideView = live ?? {
      rideId: ride.id, code: ride.code, status: ride.status, mode: ride.mode,
      riderName: this.src.nameOf(ride.riderId),
      driverName: ride.driverId ? this.src.nameOf(ride.driverId) : null,
      driverId: ride.driverId, pickupLabel: ride.pickupLabel, dropoffLabel: ride.dropoffLabel,
      driverLocation: ride.driverId ? this.src.driverLocation(ride.driverId) : null,
      etaMinutes: null, fare: ride.fare?.total ?? null,
      silenceEvents: this.src.violations().filter(v => v.rideId === ride.id && !v.isWarning).length,
      hasIncident: false, startedAtMs: ride.startedAtMs,
    };
    return {
      ...base,
      incidents: this.incidentList.filter(i => i.rideId === ride.id),
      tickets: this.ticketList.filter(t => t.rideCode === ride.code),
    };
  }

  // ── incidents ────────────────────────────────────────────────────
  raiseIncident(input: {
    rideId?: string | null; rideCode?: string | null;
    kind: IncidentKind; severity?: IncidentSeverity; summary: string;
  }): Incident {
    const severity: IncidentSeverity = input.severity
      ?? (input.kind === 'sos' || input.kind === 'accident' ? 'critical'
        : input.kind === 'route_deviation' ? 'high' : 'normal');
    const inc: Incident = {
      id: newId('inc'),
      rideId: input.rideId ?? null,
      rideCode: input.rideCode ?? null,
      kind: input.kind,
      severity,
      status: 'open',
      summary: input.summary,
      assignedTo: null,
      createdAtMs: this.nowMs(),
      resolvedAtMs: null,
      notes: [],
    };
    this.incidentList.unshift(inc);
    return { ...inc };
  }

  incidents(staffId: string, opts?: { openOnly?: boolean }): Incident[] {
    this.require(staffId, 'view_live');
    const rank: Record<IncidentSeverity, number> = { critical: 0, high: 1, normal: 2 };
    return this.incidentList
      .filter(i => !opts?.openOnly || i.status !== 'resolved')
      .sort((a, b) => rank[a.severity] - rank[b.severity] || b.createdAtMs - a.createdAtMs)
      .map(i => ({ ...i }));
  }

  acknowledgeIncident(staffId: string, incidentId: string): Incident {
    this.require(staffId, 'resolve_incident');
    const inc = this.incidentList.find(i => i.id === incidentId);
    if (!inc) throw new Error('INCIDENT_NOT_FOUND');
    inc.status = 'acknowledged';
    inc.assignedTo = staffId;
    this.audit(staffId, 'incident.ack', incidentId, inc.summary);
    return { ...inc };
  }

  resolveIncident(staffId: string, incidentId: string, note: string): Incident {
    this.require(staffId, 'resolve_incident');
    const inc = this.incidentList.find(i => i.id === incidentId);
    if (!inc) throw new Error('INCIDENT_NOT_FOUND');
    inc.status = 'resolved';
    inc.resolvedAtMs = this.nowMs();
    inc.notes.push({ byStaff: staffId, text: note, atMs: this.nowMs() });
    this.audit(staffId, 'incident.resolve', incidentId, note);
    return { ...inc };
  }

  // ── support desk ─────────────────────────────────────────────────
  openTicket(input: {
    userId: string; userName: string; rideCode?: string | null;
    channel: TicketChannel; subject: string; followUpAtMs?: number | null;
  }): SupportTicket {
    const t: SupportTicket = {
      id: newId('tkt'),
      userId: input.userId,
      userName: input.userName,
      rideCode: input.rideCode ?? null,
      channel: input.channel,
      subject: input.subject,
      status: 'open',
      followUpAtMs: input.followUpAtMs ?? null,
      assignedTo: null,
      createdAtMs: this.nowMs(),
      notes: [],
    };
    this.ticketList.unshift(t);
    return { ...t };
  }

  /** The queue staff work from: call-backs due first, then oldest open. */
  supportQueue(staffId: string): SupportTicket[] {
    this.require(staffId, 'view_live');
    const now = this.nowMs();
    return this.ticketList
      .filter(t => t.status !== 'resolved')
      .sort((a, b) => {
        const aDue = a.followUpAtMs != null && a.followUpAtMs <= now ? 0 : 1;
        const bDue = b.followUpAtMs != null && b.followUpAtMs <= now ? 0 : 1;
        return aDue - bDue || a.createdAtMs - b.createdAtMs;
      })
      .map(t => ({ ...t }));
  }

  assignTicket(staffId: string, ticketId: string, toStaffId: string): SupportTicket {
    this.require(staffId, 'view_live');
    const t = this.ticketList.find(x => x.id === ticketId);
    if (!t) throw new Error('TICKET_NOT_FOUND');
    t.assignedTo = toStaffId;
    this.audit(staffId, 'ticket.assign', ticketId, `→ ${toStaffId}`);
    return { ...t };
  }

  addTicketNote(staffId: string, ticketId: string, text: string, followUpAtMs?: number | null): SupportTicket {
    this.require(staffId, 'view_live');
    const t = this.ticketList.find(x => x.id === ticketId);
    if (!t) throw new Error('TICKET_NOT_FOUND');
    t.notes.push({ byStaff: staffId, text, atMs: this.nowMs() });
    if (followUpAtMs !== undefined) t.followUpAtMs = followUpAtMs;
    return { ...t };
  }

  resolveTicket(staffId: string, ticketId: string, note: string): SupportTicket {
    this.require(staffId, 'resolve_incident');
    const t = this.ticketList.find(x => x.id === ticketId);
    if (!t) throw new Error('TICKET_NOT_FOUND');
    t.status = 'resolved';
    t.followUpAtMs = null;
    t.notes.push({ byStaff: staffId, text: note, atMs: this.nowMs() });
    this.audit(staffId, 'ticket.resolve', ticketId, note);
    return { ...t };
  }

  // ── people & fleet ───────────────────────────────────────────────
  driverRankings(staffId: string): { top: DriverRanking[]; worst: DriverRanking[]; all: DriverRanking[] } {
    this.require(staffId, 'view_live');
    const viol = this.src.violations();
    const all = this.src.drivers().map(d => {
      const violations = viol.filter(v =>
        v.driverId === d.userId && !v.isWarning &&
        (v.status === 'confirmed' || v.status === 'auto_confirmed')).length;
      const cancellations = this.cancellationsByDriver.get(d.userId) ?? 0;
      const standing = round3(Math.max(0, Math.min(100,
        d.silenceScore * 0.5 +
        (d.ratingDriving / 5) * 100 * 0.3 +
        Math.min(d.totalRides, 100) * 0.2 -
        violations * 4 - cancellations * 2)));
      return {
        driverId: d.userId,
        name: this.src.nameOf(d.userId),
        silenceScore: d.silenceScore,
        silenceStreak: d.silenceStreak,
        totalRides: d.totalRides,
        ratingDriving: d.ratingDriving,
        violations,
        cancellations,
        online: d.online,
        standing,
      };
    }).sort((a, b) => b.standing - a.standing);
    return { top: all.slice(0, 10), worst: [...all].reverse().slice(0, 10), all };
  }

  fleet(staffId: string): FleetSummary {
    this.require(staffId, 'view_live');
    const drivers = this.src.drivers();
    const active = new Set(['accepted', 'arrived', 'in_progress']);
    const onRide = new Set(this.src.rides().filter(r => active.has(r.status)).map(r => r.driverId));
    const byService: Record<string, number> = {};
    for (const d of drivers) for (const s of d.services) byService[s] = (byService[s] ?? 0) + 1;
    const onlineNow = drivers.filter(d => d.online).length;
    return {
      totalDrivers: drivers.length,
      onlineNow,
      onRideNow: drivers.filter(d => onRide.has(d.userId)).length,
      idleNow: Math.max(0, onlineNow - drivers.filter(d => onRide.has(d.userId)).length),
      suspended: this.suspended.size,
      byService,
      documentsExpiringSoon: 0,
    };
  }

  suspendDriver(staffId: string, driverId: string, reason: string): void {
    this.require(staffId, 'suspend_driver');
    this.suspended.add(driverId);
    this.audit(staffId, 'driver.suspend', driverId, reason);
  }
  reinstateDriver(staffId: string, driverId: string): void {
    this.require(staffId, 'suspend_driver');
    this.suspended.delete(driverId);
    this.audit(staffId, 'driver.reinstate', driverId, 'access restored');
  }
  isSuspended(driverId: string): boolean { return this.suspended.has(driverId); }
  noteCancellation(driverId: string): void {
    this.cancellationsByDriver.set(driverId, (this.cancellationsByDriver.get(driverId) ?? 0) + 1);
  }

  // ── places ───────────────────────────────────────────────────────
  topPlaces(staffId: string, limit = 10): PlaceStat[] {
    this.require(staffId, 'view_live');
    const map = new Map<string, PlaceStat>();
    const touch = (label: string): PlaceStat => {
      let s = map.get(label);
      if (!s) { s = { label, pickups: 0, dropoffs: 0, total: 0, revenue: 0 }; map.set(label, s); }
      return s;
    };
    for (const r of this.src.rides()) {
      const p = touch(r.pickupLabel);
      p.pickups += 1; p.total += 1; p.revenue = round3(p.revenue + (r.fare?.total ?? 0));
      if (r.dropoffLabel) {
        const d = touch(r.dropoffLabel);
        d.dropoffs += 1; d.total += 1;
      }
    }
    return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
  }

  // ── pricing controls ─────────────────────────────────────────────
  pricing(staffId: string): Record<string, TierPricing> {
    this.require(staffId, 'view_finance');
    return JSON.parse(JSON.stringify(this.src.pricing()));
  }

  updatePricing(staffId: string, tier: string, patch: Partial<TierPricing>): TierPricing {
    this.require(staffId, 'edit_pricing');
    const table = this.src.pricing();
    const row = table[tier];
    if (!row) throw new Error('UNKNOWN_TIER');
    Object.assign(row, patch);
    this.audit(staffId, 'pricing.update', tier, JSON.stringify(patch));
    return { ...row };
  }

  surgeBoard(staffId: string): CellSurge[] {
    this.require(staffId, 'view_live');
    return this.src.surge()?.snapshot() ?? [];
  }

  setSurgeOverride(staffId: string, cell: string, multiplier: number | null): void {
    this.require(staffId, 'edit_surge');
    this.src.surge()?.setOverride(cell, multiplier);
    this.audit(staffId, 'surge.override', cell, multiplier == null ? 'cleared' : `${multiplier}x`);
  }

  setSurgeEnabled(staffId: string, enabled: boolean): void {
    this.require(staffId, 'edit_surge');
    this.src.surge()?.updateConfig({ enabled });
    this.audit(staffId, 'surge.enabled', 'global', String(enabled));
  }

  // ── the headline numbers ─────────────────────────────────────────
  overview(staffId: string): OpsOverview {
    this.require(staffId, 'view_live');
    const now = this.nowMs();
    const rides = this.src.rides();
    const today = rides.filter(r => now - r.requestedAtMs < DAY_MS);
    const completed = today.filter(r => r.status === 'completed');
    const monitored = completed.filter(r => r.silentMode && !r.chatAllowed);
    const dirty = new Set(this.src.violations()
      .filter(v => !v.isWarning && (v.status === 'confirmed' || v.status === 'auto_confirmed'))
      .map(v => v.rideId));
    const live = rides.filter(r => ['accepted','arrived','in_progress'].includes(r.status));
    const etas = live.map(r => this.etaFor(r)).filter((n): n is number => n != null);
    const openInc = this.incidentList.filter(i => i.status !== 'resolved');
    return {
      ridesToday: today.length,
      activeNow: live.length,
      completedToday: completed.length,
      cancelledToday: today.filter(r => r.status === 'cancelled_by_driver').length,
      revenueToday: round3(completed.reduce((s, r) => s + (r.fare?.total ?? 0), 0)),
      perfectlySilentPct: monitored.length === 0 ? 100
        : Math.round((monitored.filter(r => !dirty.has(r.id)).length / monitored.length) * 100),
      openIncidents: openInc.length,
      criticalIncidents: openInc.filter(i => i.severity === 'critical').length,
      openTickets: this.ticketList.filter(t => t.status !== 'resolved').length,
      callsToReturn: this.ticketList.filter(t =>
        t.status !== 'resolved' && t.followUpAtMs != null && t.followUpAtMs <= now).length,
      onlineDrivers: this.src.drivers().filter(d => d.online).length,
      avgPickupEtaMin: etas.length === 0 ? 0
        : Math.round((etas.reduce((a, b) => a + b, 0) / etas.length) * 10) / 10,
      surgeCellsActive: (this.src.surge()?.snapshot() ?? []).filter(c => c.multiplier > 1).length,
    };
  }

  // ── audit ────────────────────────────────────────────────────────
  private audit(staffId: string, action: string, target: string, detail: string): void {
    this.auditTrail.unshift({
      id: newId('aud'), staffId, action, target, detail, atMs: this.nowMs(),
    });
  }
  audit_log(staffId: string, limit = 100): AuditEntry[] {
    this.require(staffId, 'view_live');
    return this.auditTrail.slice(0, limit).map(a => ({ ...a }));
  }
}
