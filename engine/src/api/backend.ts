// The backend contract — every operation the no.talk apps need.
// Two implementations ship in this package:
//   · MockBackend (mock.ts)      — in-memory, full business rules, runs today
//   · SupabaseBackend (supabase.ts) — thin adapter over the SQL RPCs, wire later
// Same interface, so the app is written once and Supabase plugs in when ready.

import type {
  ApplicationDocument, ApplicationReview, DriverRoster, IdCheckState,
  IncomeStatement, RosterEntry,
  AppNotification, CancelReason, DriverInfo, FareBreakdown, FareQuote, LatLng,
  Offer, Profile, Ride, RideMode, RideRequestParams, RideTier, Verdict, Violation, WalletTx,
} from '../domain/types.ts';
import type { DetectorConfig } from '../detector/config.ts';
import type { Embedding } from '../detector/speaker.ts';
import type { RidePhase, AudioEventKind } from '../domain/types.ts';

export class NoTalkError extends Error {
  readonly code: string;
  constructor(code: string, hint?: string) {
    super(hint ? `${code}: ${hint}` : code);
    this.code = code;
    this.name = 'NoTalkError';
  }
}

export interface SignUpInput {
  fullName: string;
  email?: string | null;
  phone?: string | null;
}

export interface DriverApplicationInput {
  fullName: string;
  carMake: string;
  carModel: string;
  carYear: number;
  plate: string;
  services: RideMode[];
  /** How to reach them while the application is being reviewed. */
  phone?: string;
  email?: string;
}

export interface IngestEventInput {
  rideId: string;
  sessionId: string | null;
  atOffsetMs: number;
  kind: AudioEventKind;
  confidence?: number | null;
  speakerSimilarity?: number | null;
  windows?: number;
  device?: 'driver' | 'rider';
  phase?: RidePhase;
  /** The window carried overlapping voices or unusable audio — do not judge it. */
  inconclusive?: boolean;
}

export interface WalletView {
  balance: number;
  ledger: WalletTx[];
}

/** One row on the ops dashboard — every ride, one shared ID. */
export interface OpsRideSummary {
  rideId: string;
  code: string;              // NT-1042 — rider, driver and support all see this
  route: string;             // "Abdoun → Abdali"
  riderName: string;
  driverName: string | null;
  mode: RideMode;
  status: string;
  total: number | null;
}

export interface OpsDashboard {
  totalRides: number;
  activeNow: number;
  completedRides: number;
  scheduledRides: number;
  cancelledByDriver: number;
  perfectlySilentPct: number;   // completed enforced-silence rides with zero confirmed violations
  revenueTotal: number;
  onlineDrivers: number;
  confirmedViolations: number;
  recentRides: OpsRideSummary[];
}

export interface NoTalkBackend {
  // ── auth & profiles ──────────────────────────────────────────────
  /** Sign-up is ALWAYS a customer (rider). Driver only via approved application. */
  signUp(input: SignUpInput): Promise<Profile>;
  /** OTP completion — until this succeeds, request_ride refuses to run. */
  verifyPhoneOtp(userId: string, phone: string): Promise<Profile>;
  getProfile(userId: string): Promise<Profile>;

  // ── driver onboarding ────────────────────────────────────────────
  submitDriverApplication(userId: string, input: DriverApplicationInput): Promise<string>;
  bookApprovalMeeting(applicationId: string, atMs: number, mode: 'in_person' | 'video'): Promise<string>;
  approveDriverApplication(applicationId: string): Promise<void>; // admin
  /** Turn one down, with a reason the applicant can be told. */
  declineDriverApplication(applicationId: string, reason: string): Promise<void>;
  /** Everyone waiting on a human, oldest first. */
  pendingApplications(): Promise<ApplicationReview[]>;
  /** Mark a document received, and record who or what checked it. */
  reviewDocument(
    applicationId: string,
    kind: ApplicationDocument['kind'],
    received: boolean,
    check: IdCheckState,
  ): Promise<void>;
  /** Every chauffeur, with the reference code support quotes on the phone. */
  driverRoster(): Promise<DriverRoster>;
  /** Look one up by their code — NT-D-1042 — or by name. */
  findDriver(query: string): Promise<RosterEntry | null>;
  /** What a chauffeur earned over a period, for their records and for tax. */
  driverIncomeStatement(driverId: string, fromMs: number, toMs: number): Promise<IncomeStatement>;
  /**
   * The driver's voice upload — the 20-second print the whole detector keys on.
   * One print per driver; re-enrollment goes through support (`opts.reenroll`)
   * so a driver can't quietly swap in someone else's voice to dodge detection.
   */
  enrollVoicePrint(driverId: string, embedding: Embedding, meta: { sampleSeconds: number; quality: number; modelVersion: string }, opts?: { reenroll?: boolean }): Promise<void>;

  // ── presence & dispatch ──────────────────────────────────────────
  setDriverPresence(driverId: string, online: boolean, location?: LatLng): Promise<void>;
  publishLocation(driverId: string, location: LatLng): Promise<void>;
  getDriver(driverId: string): Promise<DriverInfo>;

  // ── rides ────────────────────────────────────────────────────────
  quoteFare(mode: RideMode, tier: RideTier | null, distanceM: number | null, durationS: number | null, music: boolean, durationMinutes: number | null, openRide: boolean): Promise<FareQuote>;
  requestRide(riderId: string, params: RideRequestParams): Promise<{ ride: Ride; offers: Offer[] }>;
  offersForDriver(driverId: string): Promise<Offer[]>;
  acceptOffer(driverId: string, offerId: string): Promise<Ride>;
  passOffer(driverId: string, offerId: string): Promise<void>;
  riderAbandonRequest(riderId: string, rideId: string): Promise<void>;
  driverCancelRide(driverId: string, rideId: string, reason: CancelReason): Promise<void>;
  markArrived(driverId: string, rideId: string): Promise<void>;
  startRide(driverId: string, rideId: string): Promise<Ride>;
  completeRide(driverId: string, rideId: string, actuals: { distanceM: number; durationS: number; waitingS: number }): Promise<FareBreakdown>;
  getRide(rideId: string): Promise<Ride>;

  // ── the silence monitor ──────────────────────────────────────────
  getDetectorConfig(driverId: string | null): Promise<DetectorConfig>;
  startMonitorSession(userId: string, rideId: string, device: 'driver' | 'rider'): Promise<string>;
  ingestAudioEvent(userId: string, input: IngestEventInput): Promise<{ eventId: string; verdict: Verdict }>;
  respondViolation(riderId: string, violationId: string, confirm: boolean): Promise<void>;
  askToSpeak(driverId: string, rideId: string, reason?: string): Promise<void>;
  respondSpeakRequest(riderId: string, rideId: string, allow: boolean): Promise<void>;
  emergencyUnmute(userId: string, rideId: string): Promise<void>;
  violationsForRide(rideId: string): Promise<Violation[]>;

  // ── money ────────────────────────────────────────────────────────
  wallet(userId: string): Promise<WalletView>;
  topupWallet(userId: string, amount: number, method: 'apple_pay' | 'card'): Promise<number>;
  requestPayout(driverId: string, amount: number, instant: boolean, iban?: string): Promise<string>;

  // ── parity with the international apps (Uber / Careem / Bolt) ────
  /** Redeem a promo code for the rider's next ride. Returns the discount (0..1). */
  applyPromo(riderId: string, code: string): Promise<number>;
  /** Tip the driver after a completed ride — silently, of course. */
  tipDriver(riderId: string, rideId: string, amount: number): Promise<void>;
  /** Ratings go both ways: the driver rates the rider too. */
  rateRider(driverId: string, rideId: string, stars: number): Promise<void>;
  /** Live GPS during a ride — powers the route-deviation safety alert. */
  reportRideLocation(userId: string, rideId: string, location: LatLng): Promise<void>;
  /** Scheduled rides whose time arrived get dispatched (server cron in prod). */
  activateDueRides(): Promise<number>;

  // ── notifications ────────────────────────────────────────────────
  notifications(userId: string): Promise<AppNotification[]>;

  // ── ops ──────────────────────────────────────────────────────────
  /** The main dashboard: ride counts, revenue, silence rate, live rides with their IDs. */
  dashboard(): Promise<OpsDashboard>;
}
