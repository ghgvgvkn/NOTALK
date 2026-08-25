# no.talk

A premium silent-ride service for West Amman. The chauffeur does not speak —
and that promise is enforced on the phone, not left to good manners.

## What is in here

| Folder | What it is | Language |
|---|---|---|
| `app/` | The rider and chauffeur app | TypeScript · React Native (Expo SDK 54) |
| `engine/` | Dispatch, pricing, money, and the silence detector | TypeScript, zero dependencies |
| `supabase/migrations/` | The database — 15 migrations, RLS on every table | PostgreSQL |
| `notalk-console.html` | The control room: live ops, chauffeurs, the books, accounting | HTML + vanilla JS, no build step |
| `screens/` | Screenshots of every screen, captured on a real simulator | PNG |

The engine has no dependencies on purpose: the same code runs on a phone, on a
server, and in a test, so a fare or a silence verdict cannot differ between them.

## Running it

```bash
# the app
cd app && npm install && npx expo start        # scan the QR with Expo Go

# the engine's tests — 125 of them
cd engine && node --test test/*.test.ts

# the control room
open notalk-console.html                        # no server needed
```

Regenerate the Expo QR when your LAN address changes:

```bash
swift make-qr.swift
```

## The state of it, honestly

Built and tested: the ride lifecycle, dispatch with a spatial index and ETA
ranking, surge, wallets and payouts, fraud and compliance, the ops console, the
full books, and the silence engine's decision logic.

Not built yet, and each one is a gate:

1. **The database has never been run.** The app talks to an in-memory mock.
2. **The detector's native modules do not exist** — mic capture, VAD, the music
   gate and the voice-print embedder are adapter slots, not code. Nothing has
   caught a real chauffeur in a moving car.
3. **No live payment processor.** Stripe does not serve Jordan; the PSP module
   is an adapter so HyperPay or Telr drops in.
4. **JoFotara e-invoicing is not implemented** and has been mandatory in Jordan
   since 1 April 2025.
5. **No in-app account deletion** — Apple rejects for this.

See `BLUEPRINT-AUDIT.html` for the full gap analysis against an Uber-scale
architecture, including which parts of that architecture are deliberately
premature at this size.

## Documents

- `BLUEPRINT-AUDIT.html` — what we have, what is missing, what is premature
- `DESIGN-SPEC.md` — the visual system
- `UBER-GAP-ANALYSIS.md` — feature parity notes
- `RESEARCH-KIT.md` — market and legal research
- `notalk-screens.html` — every screen, on one page
