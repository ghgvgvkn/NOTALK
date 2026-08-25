# @notalk/engine — the backend brain

The no.talk backend as portable, dependency-free TypeScript: the **voice-detector
pipeline**, the **referee** that decides what counts as a violation, and the
**complete API layer** with two interchangeable backends. Runs today with zero
infrastructure; Supabase plugs in later without touching app code.

```
verify:  node --test test/*.test.ts     → 30/30 pass
watch:   node src/sim/simulate.ts       → full ride story, end to end
types:   npx -p typescript tsc --noEmit → strict, clean
```

## Layout

```
src/
  domain/    types.ts · pricing.ts (fare math = SQL mirror) · util.ts (haversine, JOD rounding)
  detector/  THE VOICE DETECTOR
    config.ts     25+ knobs — mirror of silence_detector_config (SQL defaults)
    vad.ts        stage A · "is anyone speaking?"  (EnergyVad works today; Silero adapter slot)
    musicGate.ts  stage B · "is it just the song?" (playlistBoost raises the bar during playlists)
    speaker.ts    stage C · "is it THE driver?"    (cosine match vs the enrolled voice print)
    decision.ts   THE REFEREE — pure function, mirror of ingest_audio_event() in SQL:
                  grace periods → speak-approval → emergency → thresholds → cooldown
                  → warning first → "check with the rider" → auto-confirm beyond doubt
    pipeline.ts   SilenceMonitor: frames in → events out; consecutive-window streaks,
                  time-gap resets, passenger/phone-call speech ignored, no audio stored
    enrollment.ts the 20-second voice print (length/level/clipping quality checks)
    reporter.ts   offline-safe event batching to the backend
  api/
    backend.ts    the NoTalkBackend contract (every operation both apps need)
    mock.ts       in-memory backend with ALL business rules — the app runs on this today
    supabase.ts   thin adapter → the SQL RPCs in ../supabase/migrations (wire later)
  sim/simulate.ts scripted end-to-end story (OTP gate → dispatch → monitoring → money)
```

## The founder rules, enforced and tested

| Rule | Where | Test |
|---|---|---|
| Sign-up = Customer by default | `mock.signUp` (role hardcoded) · SQL trigger | mock.test |
| No ride without verified phone (OTP) | `requestRide` → `PHONE_VERIFICATION_REQUIRED` | mock.test |
| Nearest drivers, accept/pass, one accept wins | `dispatchOffers` / `acceptOffer` | mock.test |
| Only the driver cancels after accept | `riderAbandonRequest` → `CANNOT_CANCEL_AFTER_ACCEPT` | mock.test |
| Detector OFF first minute + last minute, ON between | `decision.ts` grace + `ridePhase()` (GPS radius) | decision/pipeline.test |
| Songs with lyrics don't count | `musicGate` before speaker match | pipeline.test |
| Rider's phone call never accuses the driver | stage C voice-print mismatch → ignored | pipeline.test |
| Talk → notify driver, then check with the rider | warning-first → `pending_rider_confirmation` | mock.test |
| Beyond doubt counts immediately | `autoConfirmConfidence` (0.92) | decision.test |
| Ask-to-speak windows + emergency always allowed | `speak_approved` window / emergency unmute | mock.test |
| Silence bonus, forfeited on confirmed violation | `finalizeRideSilence` | mock.test |
| 75% driver take · cash commission · instant payout fee | `settleRide` / `requestPayout` | mock.test |
| Fixed night/chauffeur prices · min-fare floor · waiting meter | `pricing.ts` | pricing.test |

## Wiring it into the Expo app (next step)

```ts
import { MockBackend } from '@notalk/engine/src/api/mock.ts';        // today
import { SupabaseBackend } from '@notalk/engine/src/api/supabase.ts'; // later:
// const backend = new SupabaseBackend(createClient(SUPABASE_URL, ANON_KEY));

const backend: NoTalkBackend = new MockBackend();
```

Auth note for the Supabase path: sign-up/OTP go through `supabase.auth`
(`signUp`, `signInWithOtp`, `verifyOtp`) — the DB trigger creates the rider
profile and mirrors `phone_verified`. Everything else is the same interface.

## Native adapters still needed (the only non-TypeScript work)

The pipeline is engine-complete; production accuracy comes from swapping the
built-in fallbacks for real models via these three interfaces:

1. **Mic frames** — `react-native-voice-processor` (or `@dr.pogodin/react-native-audio`)
   in an Android `FOREGROUND_SERVICE_MICROPHONE` / iOS audio-background session,
   feeding 16 kHz PCM windows to `SilenceMonitor.pushFrame`.
2. **`VadEngine`** — Silero VAD via ONNX Runtime (`SileroVadAdapter` slot ready).
3. **`MusicGate` probs** — MediaPipe AudioClassifier (Android) / Apple SoundAnalysis
   (iOS) supplying `musicProb`/`singingProb` per frame.
4. **`SpeakerEmbedder`** — ECAPA-TDNN (192-dim) via TFLite/ONNX for enrollment
   and per-window embeddings.

Until those land, `EnergyVad` + classifier-prob passthrough keep the whole
system running (and honest: it logs, it never falsely accuses — thresholds
require the speaker match, which only a real embedder can produce).

## Privacy by construction

Frames go in; only events come out. Nothing in this package can persist audio —
there is no buffer longer than one analysis window, and the SQL table that
receives events CHECK-constrains `audio_stored = false`.
