// MockBackend — the whole no.talk backend, in memory, with the SAME business
// rules as the SQL (0001–0006). This is what lets the app run end-to-end TODAY,
// before Supabase is provisioned. Every rule the founder set is enforced here:
//   · sign-up is Customer by default — driver only via approved application
//   · no ride without a verified phone number
//   · offers go to the nearest online drivers; accept/pass; 1 accept wins
//   · only the driver cancels after accept
//   · the referee (decision.ts) arbitrates driver-speech events: warning first,
//     then "check with the rider", auto-confirm beyond doubt, grace periods
//   · settlement: 75% driver take, cash-commission reconciliation, silence bonus

import {
  DEFAULT_DETECTOR_CONFIG, type DetectorConfig,
} from '../detector/config.ts';
import { decideDriverSpeech } from '../detector/decision.ts';
import type { Embedding } from '../detector/speaker.ts';
import {
  DISPATCH_CONFIG, PAYMENTS_CONFIG, computeFinalFare, quoteFare,
} from '../domain/pricing.ts';
import type {
  AppNotification, ApplicationDocument, ApplicationReview, CancelReason, DriverInfo,
  DriverRoster, DriverStanding, FareBreakdown, FareQuote, IdCheckState, IncomeStatement,
  LatLng, Offer, Profile, Ride, RideMode, RideRequestParams, RideTier, RosterEntry,
  TxMethod, TxType, Verdict, Violation, WalletTx,
} from '../domain/types.ts';
import { DriverSpatialIndex } from '../dispatch/spatial.ts';
import { rankCandidates } from '../dispatch/matching.ts';
import { pickupEta } from '../domain/routes.ts';
import { ROUTE_DEVIATION_ALERT_M, corridorDeviationM } from '../domain/safety.ts';
import { haversineM, newId, round3 } from '../domain/util.ts';
import {
  NoTalkError,
  type DriverApplicationInput, type IngestEventInput, type NoTalkBackend,
  type SignUpInput, type WalletView,
} from './backend.ts';

interface StoredApplication extends DriverApplicationInput {
  id: string;
  userId: string;
  status: 'submitted' | 'meeting_booked' | 'approved' | 'declined';
  submittedAtMs: number;
  meetingAtMs: number | null;
  documents: ApplicationDocument[];
  voicePrintEnrolled: boolean;
  declineReason: string | null;
}

const REQUIRED_DOCUMENTS: ApplicationDocument['kind'][] =
  ['licence', 'registration', 'insurance', 'police_clearance'];

const CANCEL_REASONS: CancelReason[] = [
  'rider_no_show', 'wrong_pickup', 'safety_concern', 'car_issue', 'other',
];

export class MockBackend implements NoTalkBackend {
  private readonly nowMs: () => number;
  private profiles = new Map<string, Profile>();
  private applications = new Map<string, StoredApplication>();
  private drivers = new Map<string, DriverInfo>();
  private voicePrints = new Map<string, Embedding>();
  private rides = new Map<string, Ride>();
  private offers = new Map<string, Offer>();
  private balances = new Map<string, number>();
  private ledger: WalletTx[] = [];
  private violationList: Violation[] = [];
  private notificationList: AppNotification[] = [];
  private speakApprovedAt = new Map<string, number>();   // rideId → ms
  private riderSpokeAt = new Map<string, number>();      // rideId → ms (rider opened the conversation)
  private riderCallUntil = new Map<string, number>();    // rideId → ms the rider's phone call is exempt until
  private emergencyRides = new Set<string>();
  private deviationAlerted = new Set<string>();
  private promoCodes = new Map<string, { pct: number; active: boolean; oncePerRider: boolean }>([
    ['QUIET10', { pct: 0.10, active: true, oncePerRider: true }],
  ]);
  private promoRedemptions = new Map<string, { code: string; pct: number }>(); // riderId → next-ride promo
  /** Codes each rider has already SPENT. Without this a code is farmable forever. */
  private promoSpent = new Map<string, Set<string>>();
  private riderRatings: Array<{ rideId: string; riderId: string; stars: number }> = [];
  private rideSeq = 1041;                                 // NT-1042 is the first ride
  private driverSeq = 1000;                               // NT-D-1001 is the first chauffeur
  private joinedAt = new Map<string, number>();           // driverId → approved-at ms
  private suspended = new Set<string>();
  /** Geospatial index of ONLINE drivers — dispatch never scans the whole fleet. */
  private geo = new DriverSpatialIndex();
  /** Instrumentation: how many drivers the last dispatch actually examined. */
  lastDispatchScanned = 0;
  private detectorConfig: DetectorConfig = { ...DEFAULT_DETECTOR_CONFIG };

  constructor(opts?: { nowMs?: () => number }) {
    this.nowMs = opts?.nowMs ?? (() => Date.now());
  }

  // ── auth & profiles ──────────────────────────────────────────────
  async signUp(input: SignUpInput): Promise<Profile> {
    const profile: Profile = {
      id: newId('usr'),
      role: 'rider',                       // ALWAYS customer by default
      fullName: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      phoneVerified: false,
    };
    this.profiles.set(profile.id, profile);
    return { ...profile };
  }

  async verifyPhoneOtp(userId: string, phone: string): Promise<Profile> {
    const p = this.mustProfile(userId);
    p.phone = phone;
    p.phoneVerified = true;
    return { ...p };
  }

  async getProfile(userId: string): Promise<Profile> {
    return { ...this.mustProfile(userId) };
  }

  // ── driver onboarding ────────────────────────────────────────────
  async submitDriverApplication(userId: string, input: DriverApplicationInput): Promise<string> {
    this.mustProfile(userId);
    const app: StoredApplication = {
      ...input, id: newId('app'), userId, status: 'submitted',
      submittedAtMs: this.nowMs(),
      meetingAtMs: null,
      // Every document starts unreceived and unchecked. Nothing here goes green
      // until either a person or a provider says so.
      documents: REQUIRED_DOCUMENTS.map(kind => ({ kind, received: false, check: 'not_run' as const })),
      voicePrintEnrolled: false,
      declineReason: null,
    };
    this.applications.set(app.id, app);
    return app.id;
  }

  async bookApprovalMeeting(applicationId: string, atMs?: number, _mode?: 'in_person' | 'video'): Promise<string> {
    const app = this.applications.get(applicationId);
    if (!app) throw new NoTalkError('APPLICATION_NOT_FOUND');
    app.status = 'meeting_booked';
    app.meetingAtMs = atMs ?? null;
    return newId('mtg');
  }

  async approveDriverApplication(applicationId: string): Promise<void> {
    const app = this.applications.get(applicationId);
    if (!app) throw new NoTalkError('APPLICATION_NOT_FOUND');
    app.status = 'approved';
    const profile = this.mustProfile(app.userId);
    profile.role = 'driver';
    this.driverSeq += 1;
    this.joinedAt.set(app.userId, this.nowMs());
    this.drivers.set(app.userId, {
      userId: app.userId,
      code: `NT-D-${this.driverSeq}`,
      carMake: app.carMake, carModel: app.carModel, carYear: app.carYear, plate: app.plate,
      services: app.services,
      online: false,
      silenceScore: 100,
      silenceStreak: 0,
      totalRides: 0,
      ratingDriving: 5,
      ratingSilence: 5,
      location: null,
    });
    this.notify(app.userId, 'system', 'Approved — welcome to no.talk',
      'Sign in to see ride requests. Stay quiet, earn more.');
  }

  async enrollVoicePrint(driverId: string, embedding: Embedding, _meta?: { sampleSeconds: number; quality: number; modelVersion: string }, opts?: { reenroll?: boolean }): Promise<void> {
    this.mustDriver(driverId);
    if (this.voicePrints.has(driverId) && !opts?.reenroll) {
      throw new NoTalkError('RE_ENROLLMENT_REQUIRES_SUPPORT',
        'A voice print already exists. Re-enrollment goes through support so prints can\'t be quietly swapped.');
    }
    this.voicePrints.set(driverId, embedding);
  }

  // ── presence & dispatch ──────────────────────────────────────────
  async setDriverPresence(driverId: string, online: boolean, location?: LatLng): Promise<void> {
    const d = this.mustDriver(driverId);
    d.online = online;
    if (location) d.location = location;
    if (online && d.location) this.geo.upsert(driverId, d.location);
    else this.geo.remove(driverId);
  }

  async publishLocation(driverId: string, location: LatLng): Promise<void> {
    const d = this.mustDriver(driverId);
    d.location = location;
    if (d.online) this.geo.upsert(driverId, location);   // keep the index live
  }

  async getDriver(driverId: string): Promise<DriverInfo> {
    return { ...this.mustDriver(driverId) };
  }

  // ── rides ────────────────────────────────────────────────────────
  async quoteFare(
    mode: RideMode, tier: RideTier | null, distanceM: number | null, durationS: number | null,
    music: boolean, durationMinutes: number | null, openRide: boolean,
  ): Promise<FareQuote> {
    return quoteFare(mode, tier, distanceM, durationS, music, durationMinutes, openRide);
  }

  async requestRide(riderId: string, params: RideRequestParams): Promise<{ ride: Ride; offers: Offer[] }> {
    const rider = this.mustProfile(riderId);
    if (!rider.phone || !rider.phoneVerified) {
      throw new NoTalkError('PHONE_VERIFICATION_REQUIRED',
        'Add and verify a phone number (OTP) before ordering a ride.');
    }
    if (params.mode === 'silent' && !params.tier) throw new NoTalkError('TIER_REQUIRED');
    if (params.mode !== 'silent' && params.durationMinutes == null) throw new NoTalkError('DURATION_REQUIRED');
    if (params.mode === 'silent' && !params.openRide && !params.dropoff) {
      throw new NoTalkError('DROPOFF_OR_OPEN_RIDE_REQUIRED');
    }
    if (params.playlistUrl && params.mode === 'silent' && params.tier !== 'extra_premium') {
      throw new NoTalkError('PLAYLIST_NEEDS_EXTRA_PREMIUM');
    }
    const quote = quoteFare(
      params.mode, params.tier ?? null, params.estDistanceM ?? null, params.estDurationS ?? null,
      !!params.playlistUrl, params.durationMinutes ?? null, !!params.openRide,
    );
    const promo = this.promoRedemptions.get(riderId) ?? null;
    if (promo) this.promoRedemptions.delete(riderId);
    const scheduled = params.scheduledForMs != null && params.scheduledForMs > this.nowMs();
    this.rideSeq += 1;
    const ride: Ride = {
      id: newId('ride'),
      code: `NT-${this.rideSeq}`,
      riderId,
      driverId: null,
      mode: params.mode,
      tier: params.tier ?? null,
      status: scheduled ? 'scheduled' : 'requested',
      openRide: !!params.openRide,
      pickup: params.pickup,
      pickupLabel: params.pickupLabel,
      dropoff: params.dropoff ?? null,
      dropoffLabel: params.dropoffLabel ?? null,
      playlistUrl: params.playlistUrl ?? null,
      chatAllowed: params.mode === 'night_drive' ? !!params.chatAllowed : false,
      silentMode: params.mode === 'chauffeur' ? (params.silentMode ?? true)
        : params.mode === 'night_drive' ? !params.chatAllowed : true,
      durationMinutes: params.durationMinutes ?? null,
      payment: params.payment ?? 'apple_pay',
      quote,
      fare: null,
      cancelReason: null,
      scheduledForMs: params.scheduledForMs ?? null,
      stops: params.stops ?? [],
      promoCode: promo?.code ?? null,
      discountPct: promo?.pct ?? 0,
      requestedAtMs: this.nowMs(),
      acceptedAtMs: null, startedAtMs: null, completedAtMs: null,
    };
    this.rides.set(ride.id, ride);
    const offers = scheduled ? [] : this.dispatchOffers(ride);
    return { ride: { ...ride }, offers };
  }

  /** Scheduled rides whose time arrived get dispatched (a cron does this in prod). */
  async activateDueRides(): Promise<number> {
    let activated = 0;
    for (const ride of this.rides.values()) {
      if (ride.status === 'scheduled' && (ride.scheduledForMs ?? 0) <= this.nowMs()) {
        ride.status = 'requested';
        this.dispatchOffers(ride);
        activated += 1;
      }
    }
    return activated;
  }

  private dispatchOffers(ride: Ride): Offer[] {
    // 1 · SPATIAL LOOKUP — expand cell rings from the pickup instead of
    //     scanning the fleet. Over-fetch so eligibility filtering still leaves
    //     enough candidates to rank.
    const nearbyIds = this.geo.candidates(ride.pickup, {
      want: DISPATCH_CONFIG.nearestDrivers * 4,
      radiusM: DISPATCH_CONFIG.searchRadiusM,
    });
    this.lastDispatchScanned = nearbyIds.length;

    // 2 · ELIGIBILITY — service offered, not already on a ride, inside radius.
    const eligible = nearbyIds
      .map(id => this.drivers.get(id))
      .filter((d): d is DriverInfo =>
        d != null &&
        d.online &&
        d.location != null &&
        d.services.includes(ride.mode) &&
        d.userId !== ride.riderId &&
        !this.driverOnActiveRide(d.userId) &&
        haversineM(d.location, ride.pickup) <= DISPATCH_CONFIG.searchRadiusM);

    // 3 · RANK by ETA-to-pickup, with a small edge for the quietest chauffeurs.
    const ranked = rankCandidates(
      ride.pickup,
      eligible.map(d => ({ userId: d.userId, location: d.location as LatLng, silenceScore: d.silenceScore })),
    ).slice(0, DISPATCH_CONFIG.nearestDrivers);

    const made: Offer[] = [];
    for (const c of ranked) {
      // Driver-facing: how far the customer is, how long to reach them, where to meet.
      const offer: Offer = {
        id: newId('off'),
        rideId: ride.id,
        driverId: c.driverId,
        status: 'pending',
        distanceKm: c.distanceKm,
        etaMinutes: c.etaMinutes,
        pickupLabel: ride.pickupLabel,
        expiresAtMs: this.nowMs() + DISPATCH_CONFIG.offerTtlSeconds * 1000,
      };
      this.offers.set(offer.id, offer);
      made.push({ ...offer });
    }
    if (made.length > 0) ride.status = 'offering';
    return made;
  }

  private driverOnActiveRide(driverId: string): boolean {
    for (const r of this.rides.values()) {
      if (r.driverId === driverId && (r.status === 'accepted' || r.status === 'arrived' || r.status === 'in_progress')) {
        return true;
      }
    }
    return false;
  }

  async offersForDriver(driverId: string): Promise<Offer[]> {
    return [...this.offers.values()]
      .filter(o => o.driverId === driverId && o.status === 'pending' && o.expiresAtMs >= this.nowMs())
      .map(o => ({ ...o }));
  }

  async acceptOffer(driverId: string, offerId: string): Promise<Ride> {
    const offer = this.offers.get(offerId);
    if (!offer || offer.driverId !== driverId) throw new NoTalkError('OFFER_NOT_FOUND');
    if (offer.status !== 'pending' || offer.expiresAtMs < this.nowMs()) throw new NoTalkError('OFFER_EXPIRED');
    const ride = this.mustRide(offer.rideId);
    if (ride.status !== 'requested' && ride.status !== 'offering') throw new NoTalkError('RIDE_ALREADY_TAKEN');
    ride.driverId = driverId;
    ride.status = 'accepted';
    ride.acceptedAtMs = this.nowMs();
    offer.status = 'accepted';
    for (const o of this.offers.values()) {
      if (o.rideId === ride.id && o.id !== offer.id && o.status === 'pending') o.status = 'expired';
    }
    this.notify(ride.riderId, 'ride', 'Driver on the way',
      'Your driver accepted and is heading to you — silently.', ride.id);
    return { ...ride };
  }

  async passOffer(driverId: string, offerId: string): Promise<void> {
    const offer = this.offers.get(offerId);
    if (!offer || offer.driverId !== driverId) throw new NoTalkError('OFFER_NOT_FOUND');
    if (offer.status === 'pending') offer.status = 'passed';
  }

  async riderAbandonRequest(riderId: string, rideId: string): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.riderId !== riderId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (ride.status !== 'requested' && ride.status !== 'offering') {
      throw new NoTalkError('CANNOT_CANCEL_AFTER_ACCEPT',
        'Once a driver accepts, only the driver can cancel.');
    }
    ride.status = 'abandoned_by_rider';
    for (const o of this.offers.values()) {
      if (o.rideId === ride.id && o.status === 'pending') o.status = 'expired';
    }
  }

  async driverCancelRide(driverId: string, rideId: string, reason: CancelReason): Promise<void> {
    if (!CANCEL_REASONS.includes(reason)) throw new NoTalkError('INVALID_CANCEL_REASON');
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (ride.status !== 'accepted' && ride.status !== 'arrived' && ride.status !== 'in_progress') {
      throw new NoTalkError('RIDE_NOT_CANCELLABLE');
    }
    ride.status = 'cancelled_by_driver';
    ride.cancelReason = reason;
    this.notify(ride.riderId, 'ride', 'Your driver cancelled',
      `Reason: ${reason.replace(/_/g, ' ')}. We are finding you a new driver.`, ride.id);
  }

  async markArrived(driverId: string, rideId: string): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId || ride.status !== 'accepted') {
      throw new NoTalkError('RIDE_NOT_IN_ACCEPTED_STATE');
    }
    ride.status = 'arrived';
  }

  async startRide(driverId: string, rideId: string): Promise<Ride> {
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId || (ride.status !== 'accepted' && ride.status !== 'arrived')) {
      throw new NoTalkError('RIDE_NOT_READY_TO_START');
    }
    ride.status = 'in_progress';
    ride.startedAtMs = this.nowMs();
    return { ...ride };
  }

  async completeRide(
    driverId: string, rideId: string,
    actuals: { distanceM: number; durationS: number; waitingS: number },
  ): Promise<FareBreakdown> {
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (ride.status !== 'accepted' && ride.status !== 'arrived' && ride.status !== 'in_progress') {
      throw new NoTalkError('RIDE_NOT_ACTIVE');
    }
    const fare = computeFinalFare({
      mode: ride.mode, tier: ride.tier,
      distanceM: actuals.distanceM, durationS: actuals.durationS, waitingS: actuals.waitingS,
      hasPlaylist: ride.playlistUrl != null, durationMinutes: ride.durationMinutes,
    });
    if (ride.discountPct > 0) {
      fare.total = round3(fare.total * (1 - ride.discountPct));   // promo applied
      if (ride.promoCode) {
        // Spent at completion, not at booking: a ride that never happened must
        // not burn the rider's code.
        const spent = this.promoSpent.get(ride.riderId) ?? new Set<string>();
        spent.add(ride.promoCode);
        this.promoSpent.set(ride.riderId, spent);
      }
    }
    ride.fare = fare;
    ride.status = 'completed';
    ride.completedAtMs = this.nowMs();
    this.settleRide(ride);
    this.finalizeRideSilence(ride);
    const d = this.mustDriver(driverId);
    d.totalRides += 1;
    this.notify(ride.riderId, 'ride', 'Ride complete',
      `Total ${fare.total} JOD. Your silence report is ready.`, ride.id);
    return fare;
  }

  private settleRide(ride: Ride): void {
    const fare = ride.fare as FareBreakdown;
    const earning = round3(fare.total * PAYMENTS_CONFIG.driverTakeRate);
    const commission = round3(fare.total - earning);
    // rider side
    if (ride.payment === 'balance') {
      this.walletApply(ride.riderId, 'ride_charge', 'balance', -fare.total, ride.id, 'Ride fare', true);
    } else if (ride.payment === 'cash') {
      this.walletApply(ride.riderId, 'ride_charge', 'cash', -fare.total, ride.id, 'Paid in cash to driver', false);
    } else {
      this.walletApply(ride.riderId, 'ride_charge', ride.payment, -fare.total, ride.id, 'Card capture handled by PSP', false);
    }
    // driver side
    const driverId = ride.driverId as string;
    if (ride.payment === 'cash') {
      this.walletApply(driverId, 'cash_collected', 'cash', fare.total, ride.id, 'Cash collected from rider', false);
      this.walletApply(driverId, 'commission', 'balance', -commission, ride.id, 'Platform commission on cash ride', true);
    } else {
      this.walletApply(driverId, 'ride_earning', 'balance', earning, ride.id, 'Your share of the fare', true);
    }
  }

  private finalizeRideSilence(ride: Ride): void {
    if (!ride.driverId) return;
    if (!(ride.silentMode && !ride.chatAllowed)) return;
    const dirty = this.violationList.some(v =>
      v.rideId === ride.id && !v.isWarning &&
      (v.status === 'confirmed' || v.status === 'auto_confirmed' || v.status === 'pending_rider_confirmation'));
    const d = this.mustDriver(ride.driverId);
    if (dirty) {
      d.silenceStreak = 0;
    } else {
      this.walletApply(ride.driverId, 'silence_bonus', 'balance',
        PAYMENTS_CONFIG.silenceBonus, ride.id, 'Silent ride bonus', true);
      d.silenceStreak += 1;
    }
  }

  async getRide(rideId: string): Promise<Ride> {
    return { ...this.mustRide(rideId) };
  }

  // ── the silence monitor ──────────────────────────────────────────
  async getDetectorConfig(): Promise<DetectorConfig> {
    return { ...this.detectorConfig };
  }

  async startMonitorSession(userId: string, rideId: string): Promise<string> {
    const ride = this.mustRide(rideId);
    this.mustParticipant(ride, userId);
    if (ride.status !== 'accepted' && ride.status !== 'arrived' && ride.status !== 'in_progress') {
      throw new NoTalkError('RIDE_NOT_ACTIVE');
    }
    return newId('mon');
  }

  async ingestAudioEvent(userId: string, input: IngestEventInput): Promise<{ eventId: string; verdict: Verdict }> {
    const ride = this.mustRide(input.rideId);
    this.mustParticipant(ride, userId);
    if (ride.status !== 'accepted' && ride.status !== 'arrived' && ride.status !== 'in_progress') {
      throw new NoTalkError('RIDE_NOT_ACTIVE');
    }
    const eventId = newId('evt');
    let verdict: Verdict = 'logged';
    // The rider picking up the phone suspends judgement — and, deliberately,
    // does NOT open the driver's reply window: they are talking to someone else.
    if (input.kind === 'rider_call_started') {
      this.riderCallUntil.set(ride.id, Number.POSITIVE_INFINITY);
      return { eventId, verdict: 'exempt_rider_on_call' };
    }
    if (input.kind === 'rider_call_ended') {
      this.riderCallUntil.set(ride.id, this.nowMs() + this.detectorConfig.riderCallTailS * 1000);
      return { eventId, verdict: 'exempt_rider_on_call' };
    }
    // The rider opening the conversation is how the driver's reply window opens
    // — unless they are on a call, in which case it is not aimed at him.
    const onCall = (this.riderCallUntil.get(ride.id) ?? -1) >= this.nowMs();
    if (
      (input.kind === 'rider_speech_ignored' || input.kind === 'unknown_speech') &&
      (!onCall || this.detectorConfig.riderCallOpensReplyWindow)
    ) {
      this.riderSpokeAt.set(ride.id, this.nowMs());
    }
    // SECURITY (anti-framing): only the DRIVER's own device can accuse the
    // driver. A rider submitting "driver_speech" is recorded as unknown speech
    // and can never create a violation.
    if (input.kind === 'driver_speech' && userId !== ride.driverId) {
      if (!onCall || this.detectorConfig.riderCallOpensReplyWindow) {
        this.riderSpokeAt.set(ride.id, this.nowMs());
      }
      return { eventId, verdict: 'logged' };
    }
    if (input.kind === 'driver_speech') {
      const prior = this.violationList.filter(v => v.rideId === ride.id);
      const lastDecisionAtMs = prior.length > 0 ? Math.max(...prior.map(v => v.createdAtMs)) : null;
      verdict = decideDriverSpeech(this.detectorConfig, {
        nowMs: this.nowMs(),
        rideStatus: ride.status,
        rideStartedAtMs: ride.startedAtMs,
        phase: input.phase ?? 'riding',
        chatAllowed: ride.chatAllowed,
        silentMode: ride.silentMode,
        lastDecisionAtMs,
        priorDecisions: prior.length,
        speakApprovedAtMs: this.speakApprovedAt.get(ride.id) ?? null,
        lastRiderSpeechAtMs: this.riderSpokeAt.get(ride.id) ?? null,
        riderCallActiveUntilMs: this.riderCallUntil.get(ride.id) ?? null,
        emergencyActive: this.emergencyRides.has(ride.id),
      }, {
        confidence: input.confidence ?? 0,
        speakerSimilarity: input.speakerSimilarity ?? 0,
        windows: input.windows ?? 1,
        inconclusive: input.inconclusive,
      });
      const driverId = ride.driverId as string;
      if (verdict === 'driver_warned') {
        this.violationList.push(this.violation(ride.id, driverId, 'dismissed', true, false));
        this.notify(driverId, 'driver_warning', 'Voice detected',
          'Stay silent — the next event costs your ride bonus.', ride.id);
      } else if (verdict === 'pending_rider_confirmation') {
        this.violationList.push(this.violation(ride.id, driverId, 'pending_rider_confirmation', false, false));
        this.notify(ride.riderId, 'violation_check', 'Did your driver speak?',
          'We detected the driver\'s voice. Confirm or dismiss — your call.', ride.id);
        this.notify(driverId, 'driver_warning', 'Voice detected',
          'This event was sent to the rider to confirm.', ride.id);
      } else if (verdict === 'auto_confirmed') {
        this.violationList.push(this.violation(ride.id, driverId, 'auto_confirmed', false, true));
        this.notify(driverId, 'driver_warning', 'Silence violation recorded',
          'High-confidence voice match. This ride\'s bonus is forfeited.', ride.id);
        this.notify(ride.riderId, 'violation_check', 'Driver spoke',
          'A high-confidence violation was recorded on your ride.', ride.id);
      }
    }
    return { eventId, verdict };
  }

  async respondViolation(riderId: string, violationId: string, confirm: boolean): Promise<void> {
    const v = this.violationList.find(x => x.id === violationId);
    if (!v) throw new NoTalkError('VIOLATION_NOT_FOUND');
    const ride = this.mustRide(v.rideId);
    if (ride.riderId !== riderId) throw new NoTalkError('NOT_YOUR_VIOLATION');
    if (v.status !== 'pending_rider_confirmation') throw new NoTalkError('ALREADY_RESOLVED');
    v.status = confirm ? 'confirmed' : 'dismissed';
    v.bonusForfeited = confirm;
    this.notify(v.driverId, confirm ? 'driver_warning' : 'system',
      confirm ? 'Rider confirmed the violation' : 'Rider dismissed the event',
      confirm ? 'This counts on your silence score.' : 'No harm done. Stay quiet out there.', v.rideId);
  }

  async askToSpeak(driverId: string, rideId: string, reason?: string): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId) throw new NoTalkError('NOT_YOUR_RIDE');
    this.notify(ride.riderId, 'speak_request', 'Your driver asks to speak',
      `${reason ?? 'No reason given.'} — allow it?`, ride.id);
  }

  async respondSpeakRequest(riderId: string, rideId: string, allow: boolean): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.riderId !== riderId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (allow) this.speakApprovedAt.set(ride.id, this.nowMs());
    this.notify(ride.driverId as string, 'speak_request',
      allow ? 'You may speak' : 'Please stay silent',
      allow ? 'The rider allowed a short window.' : 'The rider declined.', ride.id);
  }

  async emergencyUnmute(userId: string, rideId: string): Promise<void> {
    const ride = this.mustRide(rideId);
    this.mustParticipant(ride, userId);
    this.emergencyRides.add(ride.id);
    this.notify(ride.riderId, 'system', 'Emergency — cabin unmuted',
      'Talking is allowed. Support has been alerted.', ride.id);
    if (ride.driverId) {
      this.notify(ride.driverId, 'system', 'Emergency — cabin unmuted',
        'Talking is allowed. Support has been alerted.', ride.id);
    }
  }

  async violationsForRide(rideId: string): Promise<Violation[]> {
    return this.violationList.filter(v => v.rideId === rideId).map(v => ({ ...v }));
  }


  // ── the roster, and the people waiting to join it ─────────────────

  async declineDriverApplication(applicationId: string, reason: string): Promise<void> {
    const app = this.applications.get(applicationId);
    if (!app) throw new NoTalkError('APPLICATION_NOT_FOUND');
    if (app.status === 'approved') throw new NoTalkError('ALREADY_APPROVED');
    if (!reason.trim()) throw new NoTalkError('DECLINE_REASON_REQUIRED');
    app.status = 'declined';
    app.declineReason = reason.trim();
    this.notify(app.userId, 'system', 'About your application',
      'We could not approve it this time. Tap for the reason and what to fix.');
  }

  async reviewDocument(
    applicationId: string,
    kind: ApplicationDocument['kind'],
    received: boolean,
    check: IdCheckState,
  ): Promise<void> {
    const app = this.applications.get(applicationId);
    if (!app) throw new NoTalkError('APPLICATION_NOT_FOUND');
    const doc = app.documents.find(d => d.kind === kind);
    if (!doc) throw new NoTalkError('UNKNOWN_DOCUMENT');
    doc.received = received;
    doc.check = check;
  }

  async pendingApplications(): Promise<ApplicationReview[]> {
    return [...this.applications.values()]
      .filter(a => a.status === 'submitted' || a.status === 'meeting_booked')
      .sort((a, b) => a.submittedAtMs - b.submittedAtMs)   // longest wait first
      .map(a => this.toReview(a));
  }

  private toReview(a: StoredApplication): ApplicationReview {
    const profile = this.profiles.get(a.userId);
    return {
      id: a.id,
      userId: a.userId,
      fullName: a.fullName,
      phone: a.phone ?? profile?.phone ?? null,
      email: a.email ?? profile?.email ?? null,
      car: `${a.carMake} ${a.carModel} ${a.carYear}`,
      plate: a.plate,
      services: a.services,
      status: a.status,
      submittedAtMs: a.submittedAtMs,
      meetingAtMs: a.meetingAtMs,
      documents: a.documents.map(d => ({ ...d })),
      // Only true when a machine checked every document. A human ticking boxes
      // is a review, not a verification, and the roster must not pretend
      // otherwise — that distinction is the whole point of the field.
      identityVerified: a.documents.every(d => d.received && d.check === 'passed'),
      voicePrintEnrolled: a.voicePrintEnrolled,
      declineReason: a.declineReason,
    };
  }

  async driverRoster(): Promise<DriverRoster> {
    const onRide = new Set(
      [...this.rides.values()]
        .filter(r => r.status === 'accepted' || r.status === 'arrived' || r.status === 'in_progress')
        .map(r => r.driverId)
        .filter((id): id is string => id != null),
    );
    const drivers: RosterEntry[] = [...this.drivers.values()].map(d => {
      const profile = this.profiles.get(d.userId);
      return {
        userId: d.userId,
        code: d.code,
        name: profile?.fullName ?? 'Unknown',
        phone: profile?.phone ?? null,
        car: `${d.carMake} ${d.carModel} ${d.carYear}`,
        plate: d.plate,
        online: d.online,
        onRide: onRide.has(d.userId),
        totalRides: d.totalRides,
        silenceScore: d.silenceScore,
        ratingDriving: d.ratingDriving,
        standing: this.standingOf(d.userId, d.silenceScore, d.ratingDriving),
        joinedAtMs: this.joinedAt.get(d.userId) ?? 0,
      };
    });
    drivers.sort((a, b) => a.code.localeCompare(b.code));
    return {
      total: drivers.length,
      online: drivers.filter(d => d.online).length,
      onRide: drivers.filter(d => d.onRide).length,
      suspended: drivers.filter(d => d.standing === 'suspended').length,
      drivers,
    };
  }

  private standingOf(userId: string, silence: number, rating: number): DriverStanding {
    if (this.suspended.has(userId)) return 'suspended';
    if (silence >= 98 && rating >= 4.8) return 'excellent';
    if (silence >= 92 && rating >= 4.4) return 'good';
    return 'watch';
  }

  async findDriver(query: string): Promise<RosterEntry | null> {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const roster = await this.driverRoster();
    return roster.drivers.find(d =>
      d.code.toLowerCase() === q ||
      d.plate.toLowerCase() === q ||
      d.name.toLowerCase().includes(q)) ?? null;
  }

  async driverIncomeStatement(driverId: string, fromMs: number, toMs: number): Promise<IncomeStatement> {
    const driver = this.drivers.get(driverId);
    if (!driver) throw new NoTalkError('DRIVER_NOT_FOUND');
    const profile = this.profiles.get(driverId);

    // Gross and commission come from the RIDES, not the ledger. The ledger is a
    // record of money moving; on a card ride the platform's share never moves,
    // it simply never arrives, so there is no row for it. An income statement
    // has to show what the ride was worth and what was taken out of it.
    const rides = [...this.rides.values()].filter(r =>
      r.driverId === driverId && r.status === 'completed' && r.fare != null &&
      r.completedAtMs != null && r.completedAtMs >= fromMs && r.completedAtMs <= toMs);

    let grossFares = 0, commission = 0, cashCollected = 0;
    for (const r of rides) {
      const total = (r.fare as FareBreakdown).total;
      const earning = round3(total * PAYMENTS_CONFIG.driverTakeRate);
      grossFares = round3(grossFares + total);
      commission = round3(commission + round3(total - earning));
      if (r.payment === 'cash') cashCollected = round3(cashCollected + total);
    }

    // Bonuses, tips and payouts are only ever ledger movements.
    const rows = this.ledger.filter(t =>
      t.userId === driverId && t.atMs >= fromMs && t.atMs <= toMs);
    const sum = (...types: TxType[]) =>
      round3(rows.filter(t => types.includes(t.type)).reduce((a, t) => a + t.amount, 0));

    const silenceBonus = sum('silence_bonus', 'weekly_bonus');
    const tips = sum('tip');
    const payouts = Math.abs(sum('payout'));
    const payoutFees = Math.abs(sum('payout_fee'));

    return {
      driverId,
      code: driver.code,
      name: profile?.fullName ?? 'Unknown',
      fromMs,
      toMs,
      rides: rides.length,
      grossFares,
      commission,
      silenceBonus,
      tips,
      cashCollected,
      payouts,
      payoutFees,
      // What he earned, before any of it was moved to his bank.
      netEarned: round3(grossFares - commission + silenceBonus + tips),
    };
  }

  // ── money ────────────────────────────────────────────────────────
  async wallet(userId: string): Promise<WalletView> {
    return {
      balance: round3(this.balances.get(userId) ?? 0),
      ledger: this.ledger.filter(t => t.userId === userId).map(t => ({ ...t })),
    };
  }

  async topupWallet(userId: string, amount: number, method: 'apple_pay' | 'card'): Promise<number> {
    if (!(amount > 0) || amount > 500) throw new NoTalkError('INVALID_TOPUP_AMOUNT');
    this.mustProfile(userId);
    this.walletApply(userId, 'topup', method, amount, null, 'Wallet top-up', true);
    return round3(this.balances.get(userId) ?? 0);
  }

  async requestPayout(driverId: string, amount: number, instant: boolean): Promise<string> {
    this.mustDriver(driverId);
    if (!(amount > 0)) throw new NoTalkError('INVALID_AMOUNT');
    const fee = instant ? PAYMENTS_CONFIG.instantPayoutFee : 0;
    const balance = this.balances.get(driverId) ?? 0;
    if (balance < amount + fee) throw new NoTalkError('INSUFFICIENT_BALANCE');
    this.walletApply(driverId, 'payout', 'bank', -amount, null, 'Payout to bank', true);
    if (fee > 0) this.walletApply(driverId, 'payout_fee', 'balance', -fee, null, 'Instant payout fee', true);
    this.notify(driverId, 'wallet', 'Payout requested',
      `${amount} JOD ${instant ? '(instant)' : '(Monday batch)'}`);
    return newId('po');
  }

  // ── parity with the international apps ───────────────────────────
  async applyPromo(riderId: string, code: string): Promise<number> {
    this.mustProfile(riderId);
    const key = code.toUpperCase();
    const promo = this.promoCodes.get(key);
    if (!promo || !promo.active) throw new NoTalkError('INVALID_PROMO');
    // A single-use code is single-use per rider. Without this check the same
    // code discounts every ride the rider ever takes.
    if (promo.oncePerRider && this.promoSpent.get(riderId)?.has(key)) {
      throw new NoTalkError('PROMO_ALREADY_USED');
    }
    // A discount is a fraction of the fare; anything outside 0..1 would invert
    // the fare and pay the rider to travel.
    const pct = Math.max(0, Math.min(0.95, promo.pct));
    this.promoRedemptions.set(riderId, { code: key, pct });
    return pct;
  }

  async tipDriver(riderId: string, rideId: string, amount: number): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.riderId !== riderId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (ride.status !== 'completed' || !ride.driverId) throw new NoTalkError('RIDE_NOT_COMPLETED');
    if (!(amount > 0) || amount > 10) throw new NoTalkError('INVALID_TIP_AMOUNT');
    const balance = this.balances.get(riderId) ?? 0;
    if (balance < amount) throw new NoTalkError('INSUFFICIENT_BALANCE');
    this.walletApply(riderId, 'tip', 'balance', -amount, ride.id, 'Tip for a silent ride', true);
    this.walletApply(ride.driverId, 'tip', 'balance', amount, ride.id, 'Rider tip — perfectly silent', true);
    this.notify(ride.driverId, 'wallet', 'You were tipped',
      `${amount} JOD — for a perfectly silent ride.`, ride.id);
  }

  async rateRider(driverId: string, rideId: string, stars: number): Promise<void> {
    const ride = this.mustRide(rideId);
    if (ride.driverId !== driverId) throw new NoTalkError('NOT_YOUR_RIDE');
    if (ride.status !== 'completed') throw new NoTalkError('RIDE_NOT_COMPLETED');
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new NoTalkError('INVALID_RATING');
    const existing = this.riderRatings.find(r => r.rideId === rideId);
    if (existing) existing.stars = stars;
    else this.riderRatings.push({ rideId, riderId: ride.riderId, stars });
  }

  async reportRideLocation(userId: string, rideId: string, location: LatLng): Promise<void> {
    const ride = this.mustRide(rideId);
    this.mustParticipant(ride, userId);
    if (ride.status !== 'in_progress' || !ride.dropoff) return;
    if (this.deviationAlerted.has(ride.id)) return;
    const deviation = corridorDeviationM(ride.pickup, ride.dropoff, location);
    if (deviation > ROUTE_DEVIATION_ALERT_M) {
      this.deviationAlerted.add(ride.id);
      this.notify(ride.riderId, 'safety', 'Route deviation detected',
        `The car is ${Math.round(deviation)} m off the expected route. Trusted contacts can see your live trip.`,
        ride.id);
    }
  }

  // ── notifications ────────────────────────────────────────────────
  async notifications(userId: string): Promise<AppNotification[]> {
    return this.notificationList.filter(n => n.userId === userId).map(n => ({ ...n }));
  }

  // ── the main dashboard ───────────────────────────────────────────
  async dashboard(): Promise<import('./backend.ts').OpsDashboard> {
    const rides = [...this.rides.values()];
    const active = rides.filter(r => r.status === 'accepted' || r.status === 'arrived' || r.status === 'in_progress');
    const completed = rides.filter(r => r.status === 'completed');
    const monitored = completed.filter(r => r.silentMode && !r.chatAllowed);
    const dirtyRideIds = new Set(
      this.violationList
        .filter(v => !v.isWarning && (v.status === 'confirmed' || v.status === 'auto_confirmed'))
        .map(v => v.rideId),
    );
    const silent = monitored.filter(r => !dirtyRideIds.has(r.id));
    const name = (id: string | null) => id ? (this.profiles.get(id)?.fullName ?? '—') : null;
    return {
      totalRides: rides.length,
      activeNow: active.length,
      completedRides: completed.length,
      scheduledRides: rides.filter(r => r.status === 'scheduled').length,
      cancelledByDriver: rides.filter(r => r.status === 'cancelled_by_driver').length,
      perfectlySilentPct: monitored.length === 0 ? 100
        : Math.round((silent.length / monitored.length) * 100),
      revenueTotal: round3(completed.reduce((s, r) => s + (r.fare?.total ?? 0), 0)),
      onlineDrivers: [...this.drivers.values()].filter(d => d.online).length,
      confirmedViolations: dirtyRideIds.size,
      recentRides: rides
        .sort((a, b) => b.requestedAtMs - a.requestedAtMs)
        .slice(0, 20)
        .map(r => ({
          rideId: r.id,
          code: r.code,
          route: `${r.pickupLabel} → ${r.dropoffLabel ?? (r.openRide ? 'open ride' : '—')}`,
          riderName: name(r.riderId) ?? '—',
          driverName: name(r.driverId),
          mode: r.mode,
          status: r.status,
          total: r.fare?.total ?? null,
        })),
    };
  }

  // ── internals ────────────────────────────────────────────────────
  private walletApply(
    userId: string, type: TxType, method: TxMethod, amount: number,
    rideId: string | null, note: string, affectsBalance: boolean,
  ): void {
    let balanceAfter: number | null = null;
    if (affectsBalance) {
      const next = round3((this.balances.get(userId) ?? 0) + amount);
      this.balances.set(userId, next);
      balanceAfter = next;
    }
    this.ledger.push({
      id: newId('tx'), atMs: this.nowMs(), userId, rideId, type, method,
      amount: round3(amount), balanceAfter, note,
    });
  }

  private violation(
    rideId: string, driverId: string, status: Violation['status'],
    isWarning: boolean, bonusForfeited: boolean,
  ): Violation {
    return {
      id: newId('vio'), rideId, driverId, status, isWarning, bonusForfeited,
      createdAtMs: this.nowMs(),
    };
  }

  private notify(userId: string, kind: string, title: string, body: string, rideId?: string): void {
    this.notificationList.push({ userId, kind, title, body, rideId: rideId ?? null });
  }

  private mustProfile(userId: string): Profile {
    const p = this.profiles.get(userId);
    if (!p) throw new NoTalkError('PROFILE_NOT_FOUND');
    return p;
  }

  private mustDriver(driverId: string): DriverInfo {
    const d = this.drivers.get(driverId);
    if (!d) throw new NoTalkError('DRIVERS_ONLY');
    return d;
  }

  private mustRide(rideId: string): Ride {
    const r = this.rides.get(rideId);
    if (!r) throw new NoTalkError('RIDE_NOT_FOUND');
    return r;
  }

  private mustParticipant(ride: Ride, userId: string): void {
    if (ride.riderId !== userId && ride.driverId !== userId) {
      throw new NoTalkError('NOT_YOUR_RIDE');
    }
  }
}
