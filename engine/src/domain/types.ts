// no.talk engine · shared domain types — mirror of the SQL schema (notalk/supabase/migrations).
// Only erasable TypeScript here (no enums): this package runs directly under Node's
// type-stripping AND compiles for React Native.

export type UserRole = 'rider' | 'driver' | 'admin';
export type RideMode = 'silent' | 'night_drive' | 'chauffeur';
export type RideTier = 'standard' | 'premium' | 'extra_premium';
export type RideStatus =
  | 'scheduled' | 'requested' | 'offering' | 'accepted' | 'arrived' | 'in_progress'
  | 'completed' | 'cancelled_by_driver' | 'abandoned_by_rider' | 'expired';
export type OfferStatus = 'pending' | 'accepted' | 'passed' | 'expired';
export type TxType =
  | 'topup' | 'ride_charge' | 'ride_earning' | 'silence_bonus' | 'weekly_bonus'
  | 'payout' | 'payout_fee' | 'commission' | 'cash_collected' | 'refund' | 'adjustment' | 'tip';
export type TxMethod = 'balance' | 'card' | 'apple_pay' | 'cash' | 'bank';
export type AudioEventKind =
  | 'driver_speech' | 'unknown_speech' | 'music_vocals' | 'rider_speech_ignored'
  | 'rider_call_started' | 'rider_call_ended'
  | 'overlap_ignored' | 'low_quality_ignored' | 'print_adapted'
  | 'ask_to_speak' | 'speak_approved' | 'speak_denied' | 'emergency_unmute'
  | 'monitor_started' | 'monitor_gap' | 'monitor_ended'
  | 'voiceprint_verified' | 'voiceprint_mismatch';
export type ViolationStatus =
  | 'pending_rider_confirmation' | 'confirmed' | 'auto_confirmed' | 'dismissed' | 'overturned';
export type CancelReason =
  | 'rider_no_show' | 'wrong_pickup' | 'safety_concern' | 'car_issue' | 'other';
export type RidePhase = 'pickup_grace' | 'riding' | 'dropoff_grace';

/** Verdicts returned by the referee for a driver_speech observation. */
export type Verdict =
  | 'logged'                        // not an enforced-silence context
  | 'exempt_grace_period'           // first/last minute of the ride
  | 'exempt_speak_approved'         // rider allowed a speaking window
  | 'exempt_rider_initiated'        // the RIDER spoke first — the driver may answer
  | 'exempt_rider_on_call'          // the rider is on the phone — we stop judging
  | 'exempt_emergency'              // emergency unmute active
  | 'below_threshold'               // not confident it was really the driver speaking
  | 'inconclusive'                  // overlap or poor audio — we refuse to guess
  | 'cooldown'                      // too soon after the previous decision
  | 'driver_warned'                 // driver spoke FIRST — the alarm
  | 'pending_rider_confirmation'    // rider is asked "did your driver speak?"
  | 'auto_confirmed';               // beyond doubt — counts immediately

export interface LatLng { lat: number; lng: number }

export interface Profile {
  id: string;
  role: UserRole;
  fullName: string;
  email: string | null;
  phone: string | null;
  phoneVerified: boolean;
}

export interface DriverInfo {
  userId: string;
  /**
   * Permanent reference for this chauffeur — NT-D-1042. Assigned once, at
   * approval, and never reused. It is what support quotes on the phone, what
   * an incident report cites, and what the founder reads out when he calls
   * someone. Names collide; this does not.
   */
  code: string;
  carMake: string;
  carModel: string;
  carYear: number;
  plate: string;
  services: RideMode[];
  online: boolean;
  silenceScore: number;
  silenceStreak: number;
  totalRides: number;
  /** Two-way ratings — the driving and the silence are scored separately. */
  ratingDriving: number;
  ratingSilence: number;
  location: LatLng | null;
}

export interface RideRequestParams {
  mode: RideMode;
  tier?: RideTier;
  pickup: LatLng;
  pickupLabel: string;
  dropoff?: LatLng | null;
  dropoffLabel?: string | null;
  openRide?: boolean;
  durationMinutes?: number;
  playlistUrl?: string | null;
  chatAllowed?: boolean;
  silentMode?: boolean;
  bookedForName?: string | null;
  bookedForPhone?: string | null;
  payment?: TxMethod;
  estDistanceM?: number;
  estDurationS?: number;
  /** Uber-Reserve-style scheduled ride: dispatch when this time arrives. */
  scheduledForMs?: number | null;
  /** Multi-stop rides. */
  stops?: LatLng[];
}

export interface Ride {
  id: string;
  /** Human ride ID — the same number the rider, the driver and support all see (NT-1042). */
  code: string;
  riderId: string;
  driverId: string | null;
  mode: RideMode;
  tier: RideTier | null;
  status: RideStatus;
  openRide: boolean;
  pickup: LatLng;
  pickupLabel: string;
  dropoff: LatLng | null;
  dropoffLabel: string | null;
  playlistUrl: string | null;
  chatAllowed: boolean;
  silentMode: boolean;
  durationMinutes: number | null;
  payment: TxMethod;
  quote: FareQuote | null;
  fare: FareBreakdown | null;
  cancelReason: CancelReason | null;
  scheduledForMs: number | null;
  stops: LatLng[];
  promoCode: string | null;
  discountPct: number;
  requestedAtMs: number;
  acceptedAtMs: number | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
}

export interface Offer {
  id: string;
  rideId: string;
  driverId: string;
  status: OfferStatus;
  distanceKm: number;      // how far the customer is
  etaMinutes: number;      // how long to reach them
  pickupLabel: string;     // exactly where to meet them
  expiresAtMs: number;
}

export interface FareQuote {
  metered: boolean;
  fixed?: boolean;
  base?: number;
  distance?: number;
  time?: number;
  musicFee?: number;
  total?: number;
  perKm?: number;
  perMin?: number;
  waitingFreeMin: number;
  waitingPerMin: number;
  currency: 'JOD';
}

export interface FareBreakdown {
  base: number; distance: number; time: number;
  waiting: number; music: number; total: number; currency: 'JOD';
}

export interface WalletTx {
  id: string;
  /** When it happened — without this, income cannot be reported by period. */
  atMs: number;
  userId: string;
  rideId: string | null;
  type: TxType;
  method: TxMethod;
  amount: number;          // signed: + in, − out
  balanceAfter: number | null;
  note: string;
}

export interface Violation {
  id: string;
  rideId: string;
  driverId: string;
  status: ViolationStatus;
  isWarning: boolean;
  bonusForfeited: boolean;
  createdAtMs: number;
}

export interface AudioEventRecord {
  id: string;
  rideId: string;
  atOffsetMs: number;
  kind: AudioEventKind;
  confidence: number | null;
  speakerSimilarity: number | null;
  windows: number;
  sourceDevice: 'driver' | 'rider';
  createdAtMs: number;
}

export interface AppNotification {
  userId: string;
  kind: string;
  title: string;
  body: string;
  rideId?: string | null;
}

/* ── the chauffeur roster ────────────────────────────────────────────────── */

export type DriverStanding = 'excellent' | 'good' | 'watch' | 'suspended';

export interface RosterEntry {
  userId: string;
  code: string;
  name: string;
  phone: string | null;
  car: string;
  plate: string;
  online: boolean;
  onRide: boolean;
  totalRides: number;
  silenceScore: number;
  ratingDriving: number;
  standing: DriverStanding;
  joinedAtMs: number;
}

export interface DriverRoster {
  total: number;
  online: number;
  onRide: number;
  suspended: number;
  drivers: RosterEntry[];
}

/* ── applications waiting on a human ─────────────────────────────────────── */

export type IdCheckState = 'not_run' | 'pending' | 'passed' | 'failed';

export interface ApplicationDocument {
  kind: 'licence' | 'registration' | 'insurance' | 'police_clearance';
  received: boolean;
  /**
   * Filled by an identity-verification provider when one is connected. Until
   * then it stays 'not_run' and a person decides — which is the honest state,
   * rather than a green tick nobody earned.
   */
  check: IdCheckState;
}

export interface ApplicationReview {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  car: string;
  plate: string;
  services: RideMode[];
  status: 'submitted' | 'meeting_booked' | 'approved' | 'declined';
  submittedAtMs: number;
  meetingAtMs: number | null;
  documents: ApplicationDocument[];
  /** True only when every document is present AND machine-checked. */
  identityVerified: boolean;
  voicePrintEnrolled: boolean;
  declineReason: string | null;
}

/* ── what a chauffeur earned ─────────────────────────────────────────────── */

export interface IncomeStatement {
  driverId: string;
  code: string;
  name: string;
  fromMs: number;
  toMs: number;
  rides: number;
  grossFares: number;
  commission: number;
  silenceBonus: number;
  tips: number;
  cashCollected: number;
  payouts: number;
  payoutFees: number;
  /** What the chauffeur actually earned before any payout was taken. */
  netEarned: number;
}
