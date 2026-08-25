# no.talk vs Uber — what we have, what's missing

Audit date 2026-07-07. ✅ built & tested · 🟡 partial · ❌ missing.

---

## The order → driver pipeline (what you asked about)

| Stage | Uber does | no.talk | Where |
|---|---|---|---|
| **Geospatial index** | H3 hexagons, res 8–9 | ✅ **cell index + ring expansion** — `GridIndex`/`DriverSpatialIndex`, same interface as H3 so h3-js drops in unchanged | `engine/src/dispatch/spatial.ts` |
| **Candidate lookup** | read pickup cell + k-rings | ✅ rings expand until enough candidates; **501-driver test scans <100** | `dispatch.test.ts` |
| **Postgres equivalent** | — | ✅ GIST + KNN `<->` + partial online index + `cell` column & trigger | `0010_h3_dispatch_index.sql` |
| **Eligibility filter** | service, state, capacity | ✅ mode offered, not on a ride, in radius, not self | `mock.dispatchOffers` |
| **ETA-based ranking** | road ETA to pickup, not straight line | ✅ `rankCandidates` — ETA + detour factor, **+ silence-score edge** (brand signal) | `dispatch/matching.ts` |
| **Batched matching** | global assignment, not greedy | ✅ `batchMatch` — minimizes total wait, never double-books | `dispatch/matching.ts` |
| **Offer TTL / pass** | ~15–20 s, then next driver | ✅ 20 s TTL, accept/pass, one accept wins | `acceptOffer` |
| **Re-sweep when nobody accepts** | expand radius, retry | ✅ `resweep_unmatched_rides()` (pg_cron) | `0010` |
| **Live driver location** | streaming | ✅ `publishLocation` keeps the index live; Realtime publication set | `0006` |
| **Surge / dynamic pricing** | supply-demand multiplier per cell | ✅ **built** — per-cell ratio, human steps (1.0–2.0), hard cap, smoothing, pre-booking disclosure, ops override | `pricing/surge.ts`, `0011` |
| **Venue / airport FIFO** | separate queue mode at airports | ✅ **built** — geofenced join, FIFO order, decline→back, stale sweep | `dispatch/queue.ts`, `0015` |
| **Load tested** | — | ✅ **5,000 drivers: 0.41% of fleet scanned, p95 dispatch 0.05 ms** | `src/sim/loadtest.ts` |
| **Driver acceptance-rate signal** | feeds ranking | ❌ tracked (`passes`) but not yet in the score | — |
| **Destination-aware / chaining** | back-to-back trips near drop-off | ❌ missing (v2) | — |

---

## Everything else, honestly

### ✅ Already Uber-grade
Auth + OTP gate · rider/driver/admin roles · driver onboarding with vetting meeting ·
ride lifecycle (requested→offering→accepted→arrived→in_progress→completed +
cancel/abandon) · **driver-only cancel** · fares (base/km/min/min-fare/waiting +
promo discounts) · fixed-price modes · route calculation (Google Routes + fallback
estimator) · wallets both sides with signed ledger · payouts (CliQ, instant fee) ·
cash-commission reconciliation · tips · two-way ratings · scheduled rides ·
multi-stop · ride codes (NT-####) · SOS/emergency · route-deviation alerts ·
trusted contacts · 24/7 help threads · ops dashboard · **the silence engine**
(3-stage detector, referee, voice-print enrollment + ride-start verification,
anti-framing, grace periods, rider-first rule).

### ✅ Shipped in the platform round (2026-07-07)
- **Surge pricing** — `pricing/surge.ts` + `0011`; capped at 2.0x by brand rule, disclosed before booking.
- **PSP / real money** — `payments/psp.ts` + `0012`: authorize (buffered hold) → capture (true fare, never above the hold) → void → refund, idempotency keys, webhook reconciliation. Adapter interface; HyperPay/Stripe drop in.
- **Push notifications** — `notify/push.ts` + `0011`: device registry, bilingual templates, time-critical priority for ride offers with 25s TTL and deep links, dead-token pruning, mute that safety overrides. DB trigger enqueues every notification.
- **Driver supply tools** — `ops/supply.ts`: demand heatmap with hot/busy/quiet cells + "drive here" suggestion, and a quest engine (targets, rewards, pay-once claims).
- **Support tooling + control room** — `ops/admin.ts` + `0013` + `notalk-console.html`.

### 🟡 Partial — works, needs production hardening
- **PSP**: the full lifecycle is implemented and tested against a mock; a real HyperPay/Telr/Stripe adapter + webhook endpoint is the remaining wiring.
- **Push**: Expo adapter written; needs credentials and an Edge Function to drain `push_deliveries`.
- **Realtime**: tables are published; the app must subscribe.
- **Detector models**: pipeline + thresholds are real and tested; the native VAD/YAMNet/ECAPA adapters are stubs (documented in `engine/README.md`).
- **Maps**: routing/pricing done; no in-app turn-by-turn (deep-link to Google Maps for v1).

### ✅ Shipped in the hardening round (2026-07-07)
- **Fraud & abuse** — `safety/fraud.ts` + `0014`: GPS spoofing (teleport physics, mock-provider flag, fabricated accuracy, frozen fixes), collusion (repeat pairs, bonus farming on impossible-length rides, cancel-after-arrival), payment abuse (card testing, card velocity), fake accounts (device farms, IP velocity). A `RiskEngine` scores signals into one case — **one anomaly opens a review, corroborating signals block, nothing is ever auto-banned.**
- **Compliance & insurance** — `ops/compliance.ts` + `0014`: document registry with expiry states, a hard dispatch gate (expired/missing paperwork or a >5-year vehicle = cannot drive), per-trip insurance stamped automatically at ride start, LTRC report + CSV export.
- **Airport / venue queues** — `dispatch/queue.ts` + `0015`: geofenced FIFO for QAIA, heartbeats, decline→back of line, stale sweep, rider-facing position/ETA.
- **Analytics** — `analytics/metrics.ts`: conversion funnel with worst-leak detection, weekly cohort retention, **unit economics that flag an underwater ride**, daily rides/revenue/silence series.
- **Load testing** — `src/sim/loadtest.ts`: 5,000 drivers → index build 2.2 ms, candidate lookup p95 **0.016 ms**, full dispatch p95 **0.053 ms**, only **0.41%** of the fleet examined. The index does what it was built to do.

### ❌ Remaining
1. **Native detector adapters** — mic capture, Silero VAD, music classifier, ECAPA voice-print. **The single biggest technical risk: the core promise is unproven until one real phone catches one real driver in a moving car.**
2. **Mobile app** — the prototype is HTML; it needs to become an Expo app against the existing engine.
3. **Deploy** — Supabase is still un-provisioned by choice.
4. Driver acceptance-rate in ranking · destination-aware chaining · chaos/failover testing.

---

## The control room (`notalk-console.html`)

Nine screens, role-gated, all verified: **Live ops** (fleet map, every active ride, ETA, incident feed, live surge) · **Incidents** (SOS/deviation/dispute, criticals first, ack→resolve) · **Customer care** (call-backs due first, ride lookup, refund, close) · **Chauffeurs** (top ↔ worst by standing, suspend/reinstate) · **Fleet & supply** (car counts, online/idle, quests) · **Top places** (traffic + revenue) · **Pricing & surge** (edit every number live, pin multipliers, kill surge globally) · **Team & access** (6 roles, live permission switching) · **Audit log**.
