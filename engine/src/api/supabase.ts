// SupabaseBackend — thin adapter mapping the NoTalkBackend contract onto the
// SQL RPCs shipped in notalk/supabase/migrations. Wire it later:
//
//   import { createClient } from '@supabase/supabase-js';
//   const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
//   const backend = new SupabaseBackend(supabase);
//
// Auth (sign-up, email/phone OTP) goes through supabase-js Auth directly —
// the DB trigger creates the rider profile and mirrors phone verification.
// Table reads use PostgREST via the same client. Until Supabase is provisioned,
// use MockBackend — identical contract.

import type { DetectorConfig } from '../detector/config.ts';
import { DEFAULT_DETECTOR_CONFIG } from '../detector/config.ts';
import type { Embedding } from '../detector/speaker.ts';
import type {
  AppNotification, CancelReason, DriverInfo, FareBreakdown, FareQuote, LatLng,
  Offer, Profile, Ride, RideMode, RideRequestParams, RideTier, Verdict, Violation,
} from '../domain/types.ts';
import {
  NoTalkError,
  type DriverApplicationInput, type IngestEventInput, type NoTalkBackend,
  type SignUpInput, type WalletView,
} from './backend.ts';

/** The slice of a supabase-js client this adapter needs. */
export interface SupabaseLike {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  // PostgREST query builder — typed loosely on purpose; supabase-js satisfies it.
  from?(table: string): any;
}

export class SupabaseBackend implements NoTalkBackend {
  private readonly sb: SupabaseLike;

  constructor(client: SupabaseLike) {
    this.sb = client;
  }

  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new NoTalkError(error.message.split(':')[0] ?? 'RPC_ERROR', error.message);
    return data as T;
  }

  private table(name: string): any {
    if (!this.sb.from) {
      throw new NoTalkError('READS_NEED_POSTGREST',
        `Reading ${name} needs the full supabase-js client (from()).`);
    }
    return this.sb.from(name);
  }

  // ── auth & profiles — via supabase-js Auth, not RPCs ─────────────
  async signUp(_input: SignUpInput): Promise<Profile> {
    throw new NoTalkError('USE_SUPABASE_AUTH',
      'Call supabase.auth.signUp / signInWithOtp — the DB trigger creates the rider profile.');
  }

  async verifyPhoneOtp(_userId: string, _phone: string): Promise<Profile> {
    throw new NoTalkError('USE_SUPABASE_AUTH',
      'Call supabase.auth.verifyOtp — the DB trigger mirrors phone_verified into profiles.');
  }

  async getProfile(userId: string): Promise<Profile> {
    const { data, error } = await this.table('profiles')
      .select('id, role, full_name, email, phone, phone_verified')
      .eq('id', userId).single();
    if (error) throw new NoTalkError('PROFILE_NOT_FOUND', error.message);
    return {
      id: data.id, role: data.role, fullName: data.full_name ?? '',
      email: data.email, phone: data.phone, phoneVerified: !!data.phone_verified,
    };
  }

  // ── driver onboarding ────────────────────────────────────────────
  async submitDriverApplication(userId: string, input: DriverApplicationInput): Promise<string> {
    const { data, error } = await this.table('driver_applications').insert({
      user_id: userId, full_name: input.fullName,
      car_make: input.carMake, car_model: input.carModel, car_year: input.carYear,
      plate: input.plate, services: input.services,
    }).select('id').single();
    if (error) throw new NoTalkError('APPLICATION_FAILED', error.message);
    return data.id;
  }

  async bookApprovalMeeting(applicationId: string, atMs: number, mode: 'in_person' | 'video'): Promise<string> {
    return this.rpc<string>('book_approval_meeting', {
      p_application: applicationId, p_at: new Date(atMs).toISOString(), p_mode: mode,
    });
  }

  async approveDriverApplication(applicationId: string): Promise<void> {
    await this.rpc('approve_driver_application', { p_application: applicationId });
  }

  async enrollVoicePrint(driverId: string, embedding: Embedding, meta: { sampleSeconds: number; quality: number; modelVersion: string }, opts?: { reenroll?: boolean }): Promise<void> {
    if (opts?.reenroll) {
      throw new NoTalkError('RE_ENROLLMENT_REQUIRES_SUPPORT',
        'Voice-print updates are service-role only (0007 policy) — route through support tooling.');
    }
    const { error } = await this.table('driver_voiceprints').insert({
      driver_id: driverId, embedding: [...embedding],
      model_version: meta.modelVersion, sample_seconds: meta.sampleSeconds, quality: meta.quality,
    });
    if (error) throw new NoTalkError('ENROLLMENT_FAILED', error.message);
  }

  // ── presence & dispatch ──────────────────────────────────────────
  async setDriverPresence(driverId: string, online: boolean, location?: LatLng): Promise<void> {
    const { error } = await this.table('drivers').update({ online }).eq('user_id', driverId);
    if (error) throw new NoTalkError('PRESENCE_FAILED', error.message);
    if (location) await this.publishLocation(driverId, location);
  }

  async publishLocation(_driverId: string, location: LatLng): Promise<void> {
    await this.rpc('publish_location', { p_lat: location.lat, p_lng: location.lng });
  }

  async getDriver(driverId: string): Promise<DriverInfo> {
    const { data, error } = await this.table('drivers').select('*').eq('user_id', driverId).single();
    if (error) throw new NoTalkError('DRIVER_NOT_FOUND', error.message);
    return {
      userId: data.user_id, code: data.code ?? '', carMake: data.car_make, carModel: data.car_model,
      carYear: data.car_year, plate: data.plate, services: data.services,
      online: data.online, silenceScore: Number(data.silence_score),
      silenceStreak: data.silence_streak, totalRides: data.total_rides,
      ratingDriving: Number(data.rating_driving ?? 5),
      ratingSilence: Number(data.rating_silence ?? 5),
      location: null,
    };
  }

  // ── rides ────────────────────────────────────────────────────────
  async quoteFare(
    mode: RideMode, tier: RideTier | null, distanceM: number | null, durationS: number | null,
    music: boolean, durationMinutes: number | null, openRide: boolean,
  ): Promise<FareQuote> {
    return this.rpc<FareQuote>('quote_fare', {
      p_mode: mode, p_tier: tier, p_distance_m: distanceM, p_duration_s: durationS,
      p_music: music, p_duration_minutes: durationMinutes, p_open_ride: openRide,
    });
  }

  async requestRide(_riderId: string, p: RideRequestParams): Promise<{ ride: Ride; offers: Offer[] }> {
    const rideId = await this.rpc<string>('request_ride', {
      p_mode: p.mode,
      p_pickup_lat: p.pickup.lat, p_pickup_lng: p.pickup.lng, p_pickup_label: p.pickupLabel,
      p_tier: p.tier ?? null,
      p_dropoff_lat: p.dropoff?.lat ?? null, p_dropoff_lng: p.dropoff?.lng ?? null,
      p_dropoff_label: p.dropoffLabel ?? null,
      p_open_ride: !!p.openRide,
      p_duration_minutes: p.durationMinutes ?? null,
      p_playlist_url: p.playlistUrl ?? null,
      p_chat_allowed: !!p.chatAllowed,
      p_silent_mode: p.silentMode ?? true,
      p_booked_for_name: p.bookedForName ?? null,
      p_booked_for_phone: p.bookedForPhone ?? null,
      p_payment: p.payment ?? 'apple_pay',
      p_est_distance_m: p.estDistanceM ?? null,
      p_est_duration_s: p.estDurationS ?? null,
    });
    const ride = await this.getRide(rideId);
    return { ride, offers: [] }; // offers stream to drivers via Realtime (ride_offers)
  }

  async offersForDriver(driverId: string): Promise<Offer[]> {
    const { data, error } = await this.table('ride_offers')
      .select('id, ride_id, driver_id, status, distance_km, expires_at')
      .eq('driver_id', driverId).eq('status', 'pending');
    if (error) throw new NoTalkError('OFFERS_READ_FAILED', error.message);
    return (data as any[]).map(o => ({
      id: o.id, rideId: o.ride_id, driverId: o.driver_id, status: o.status,
      distanceKm: Number(o.distance_km),
      etaMinutes: o.eta_minutes ?? Math.max(1, Math.ceil((Number(o.distance_km) / 28) * 60)),
      pickupLabel: o.pickup_label ?? '',
      expiresAtMs: Date.parse(o.expires_at),
    }));
  }

  async acceptOffer(_driverId: string, offerId: string): Promise<Ride> {
    const rideId = await this.rpc<string>('accept_offer', { p_offer: offerId });
    return this.getRide(rideId);
  }

  async passOffer(_driverId: string, offerId: string): Promise<void> {
    await this.rpc('pass_offer', { p_offer: offerId });
  }

  async riderAbandonRequest(_riderId: string, rideId: string): Promise<void> {
    await this.rpc('rider_abandon_request', { p_ride: rideId });
  }

  async driverCancelRide(_driverId: string, rideId: string, reason: CancelReason): Promise<void> {
    await this.rpc('driver_cancel_ride', { p_ride: rideId, p_reason: reason });
  }

  async markArrived(_driverId: string, rideId: string): Promise<void> {
    await this.rpc('mark_arrived', { p_ride: rideId });
  }

  async startRide(_driverId: string, rideId: string): Promise<Ride> {
    await this.rpc('start_ride', { p_ride: rideId });
    return this.getRide(rideId);
  }

  async completeRide(
    _driverId: string, rideId: string,
    actuals: { distanceM: number; durationS: number; waitingS: number },
  ): Promise<FareBreakdown> {
    const data = await this.rpc<any>('complete_ride', {
      p_ride: rideId, p_distance_m: actuals.distanceM,
      p_duration_s: actuals.durationS, p_waiting_s: actuals.waitingS,
    });
    return {
      base: Number(data.base), distance: Number(data.distance), time: Number(data.time),
      waiting: Number(data.waiting), music: Number(data.music), total: Number(data.total),
      currency: 'JOD',
    };
  }

  async getRide(rideId: string): Promise<Ride> {
    const { data, error } = await this.table('rides').select('*').eq('id', rideId).single();
    if (error) throw new NoTalkError('RIDE_NOT_FOUND', error.message);
    return {
      id: data.id, code: data.code ?? '', riderId: data.rider_id, driverId: data.driver_id,
      mode: data.mode, tier: data.tier, status: data.status, openRide: data.open_ride,
      pickup: { lat: 0, lng: 0 }, pickupLabel: data.pickup_label,
      dropoff: null, dropoffLabel: data.dropoff_label,
      playlistUrl: data.playlist_url, chatAllowed: data.chat_allowed, silentMode: data.silent_mode,
      durationMinutes: data.duration_minutes, payment: data.payment_method,
      quote: data.quote, fare: data.fare_total == null ? null : {
        base: Number(data.fare_base), distance: Number(data.fare_distance),
        time: Number(data.fare_time), waiting: Number(data.fare_waiting),
        music: Number(data.fare_music), total: Number(data.fare_total), currency: 'JOD',
      },
      cancelReason: data.cancel_reason,
      scheduledForMs: data.scheduled_for ? Date.parse(data.scheduled_for) : null,
      stops: Array.isArray(data.stops) ? data.stops : [],
      promoCode: data.promo_code ?? null,
      discountPct: Number(data.discount_pct ?? 0),
      requestedAtMs: Date.parse(data.requested_at),
      acceptedAtMs: data.accepted_at ? Date.parse(data.accepted_at) : null,
      startedAtMs: data.started_at ? Date.parse(data.started_at) : null,
      completedAtMs: data.completed_at ? Date.parse(data.completed_at) : null,
    };
  }

  // ── the silence monitor ──────────────────────────────────────────
  async getDetectorConfig(driverId: string | null): Promise<DetectorConfig> {
    const { data, error } = await this.table('silence_detector_config')
      .select('*').is('driver_id', driverId).maybeSingle();
    if (error || !data) return { ...DEFAULT_DETECTOR_CONFIG };
    return {
      ...DEFAULT_DETECTOR_CONFIG,
      vadEngine: data.vad_engine, vadSensitivity: Number(data.vad_sensitivity),
      minSpeechMs: data.min_speech_ms,
      musicGateEnabled: data.music_gate_enabled, musicProbThreshold: Number(data.music_prob_threshold),
      singingSuppression: data.singing_suppression, playlistBoost: data.playlist_boost,
      speakerMatchThreshold: Number(data.speaker_match_threshold),
      speakerWindowMs: data.speaker_window_ms,
      consecutiveWindowsRequired: data.consecutive_windows_required,
      decisionCooldownS: data.decision_cooldown_s,
      ignorePassengerSpeech: data.ignore_passenger_speech,
      driverPhoneCallPolicy: data.driver_phone_call_policy,
      askToSpeakWindowS: data.ask_to_speak_window_s,
      startGraceS: data.start_grace_s, endGraceS: data.end_grace_s,
      endGraceRadiusM: data.end_grace_radius_m,
      driverWarningFirst: data.driver_warning_first,
      notifyRiderOnViolation: data.notify_rider_on_violation,
      riderConfirmationRequired: data.rider_confirmation_required,
      autoConfirmConfidence: Number(data.auto_confirm_confidence),
      emergencyAutoUnmute: data.emergency_auto_unmute,
      emergencyKeywords: data.emergency_keywords,
      sampleRateHz: data.sample_rate_hz,
      maxBatteryDrainPctPerHr: Number(data.max_battery_drain_pct_per_hr),
    };
  }

  async startMonitorSession(_userId: string, rideId: string, device: 'driver' | 'rider'): Promise<string> {
    return this.rpc<string>('start_monitor_session', { p_ride: rideId, p_device: device });
  }

  async ingestAudioEvent(_userId: string, input: IngestEventInput): Promise<{ eventId: string; verdict: Verdict }> {
    const data = await this.rpc<any>('ingest_audio_event', {
      p_ride: input.rideId, p_session: input.sessionId, p_offset_ms: input.atOffsetMs,
      p_kind: input.kind, p_confidence: input.confidence ?? null,
      p_similarity: input.speakerSimilarity ?? null, p_windows: input.windows ?? 1,
      p_device: input.device ?? 'driver', p_phase: input.phase ?? 'riding',
    });
    return { eventId: data.event_id, verdict: data.verdict };
  }

  async respondViolation(_riderId: string, violationId: string, confirm: boolean): Promise<void> {
    await this.rpc('respond_violation', { p_violation: violationId, p_confirm: confirm });
  }

  async askToSpeak(_driverId: string, rideId: string, reason?: string): Promise<void> {
    await this.rpc('ask_to_speak', { p_ride: rideId, p_reason: reason ?? null });
  }

  async respondSpeakRequest(_riderId: string, rideId: string, allow: boolean): Promise<void> {
    await this.rpc('respond_speak_request', { p_ride: rideId, p_allow: allow });
  }

  async emergencyUnmute(_userId: string, rideId: string): Promise<void> {
    await this.rpc('emergency_unmute', { p_ride: rideId });
  }

  async violationsForRide(rideId: string): Promise<Violation[]> {
    const { data, error } = await this.table('silence_violations').select('*').eq('ride_id', rideId);
    if (error) throw new NoTalkError('VIOLATIONS_READ_FAILED', error.message);
    return (data as any[]).map(v => ({
      id: v.id, rideId: v.ride_id, driverId: v.driver_id, status: v.status,
      isWarning: v.is_warning, bonusForfeited: v.bonus_forfeited,
      createdAtMs: Date.parse(v.created_at),
    }));
  }

  // ── money ────────────────────────────────────────────────────────
  async wallet(userId: string): Promise<WalletView> {
    const [{ data: w }, { data: txs, error }] = await Promise.all([
      this.table('wallets').select('balance').eq('user_id', userId).maybeSingle(),
      this.table('wallet_transactions').select('*').eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(100),
    ]);
    if (error) throw new NoTalkError('WALLET_READ_FAILED', error.message);
    return {
      balance: Number(w?.balance ?? 0),
      ledger: (txs as any[]).map(t => ({
        id: t.id, atMs: t.created_at ? Date.parse(t.created_at) : 0,
        userId: t.user_id, rideId: t.ride_id, type: t.type, method: t.method,
        amount: Number(t.amount), balanceAfter: t.balance_after == null ? null : Number(t.balance_after),
        note: t.note ?? '',
      })),
    };
  }

  async topupWallet(_userId: string, amount: number, method: 'apple_pay' | 'card'): Promise<number> {
    return this.rpc<number>('topup_wallet', { p_amount: amount, p_method: method });
  }

  async requestPayout(_driverId: string, amount: number, instant: boolean, iban?: string): Promise<string> {
    return this.rpc<string>('request_payout', {
      p_amount: amount, p_instant: instant, p_iban: iban ?? null,
    });
  }

  // ── parity with the international apps ───────────────────────────
  async applyPromo(_riderId: string, code: string): Promise<number> {
    return this.rpc<number>('redeem_promo', { p_code: code });
  }

  async tipDriver(_riderId: string, rideId: string, amount: number): Promise<void> {
    await this.rpc('tip_driver', { p_ride: rideId, p_amount: amount });
  }

  async rateRider(_driverId: string, rideId: string, stars: number): Promise<void> {
    await this.rpc('rate_rider', { p_ride: rideId, p_stars: stars });
  }

  async reportRideLocation(): Promise<void> {
    // Deviation detection runs on-device (safety.ts); the driver's GPS already
    // streams via publish_location. Nothing extra to send.
  }

  async activateDueRides(): Promise<number> {
    return 0; // a pg_cron job dispatches scheduled rides server-side
  }

  // ── notifications ────────────────────────────────────────────────
  async notifications(userId: string): Promise<AppNotification[]> {
    const { data, error } = await this.table('notifications').select('*')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
    if (error) throw new NoTalkError('NOTIFICATIONS_READ_FAILED', error.message);
    return (data as any[]).map(n => ({
      userId: n.user_id, kind: n.kind, title: n.title, body: n.body ?? '', rideId: n.ride_id,
    }));
  }

  // ── ops ──────────────────────────────────────────────────────────
  async dashboard(): Promise<import('./backend.ts').OpsDashboard> {
    return this.rpc<import('./backend.ts').OpsDashboard>('ops_dashboard');
  }

  // ── roster + onboarding review ───────────────────────────────────
  // These land on SQL RPCs that are not written yet. They throw rather than
  // return an empty roster, because "you have no chauffeurs" is a far more
  // dangerous lie than an error.
  async declineDriverApplication(): Promise<void> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
  async pendingApplications(): Promise<never> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
  async reviewDocument(): Promise<void> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
  async driverRoster(): Promise<never> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
  async findDriver(): Promise<never> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
  async driverIncomeStatement(): Promise<never> { throw new NoTalkError('NOT_IMPLEMENTED_IN_SUPABASE'); }
}
