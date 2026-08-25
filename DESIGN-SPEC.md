# no.talk — UI Design Specification v3 · "Precision Quiet"

Principal-level spec combining the West Amman market research (2026-07-07) with
cognitive-psychology directives. Implemented and verified in
`notalk-prototype.html` (19 screens, EN + MSA Arabic RTL, night + morning).

---

## 1. Design position

A photorealistic, OS-grade instrument — not a decorated app. The interface is
built from **data, typography, and functional layout**: telemetry blocks, mono
numerics, micro-bordered cards. No human avatars, no faces, no personas, no
mascots (typographic monograms only). Silence is presented as a **standard**
("Your cabin is a quiet zone"), never as a preference toggle — Wheely/Blacklane
posture, not Uber's.

## 2. Color system — exact tokens

> **GOLD RESTORED (founder call, 2026-07-07).** The teal experiment was reverted;
> the brand is **champagne gold on warm obsidian**. The psychology structure is
> unchanged — gold is now the single isolated luminous accent (Von Restorff),
> secondaries stay quiet slate. Live values below; `notalk-prototype.html` is the
> source of truth.

**Night:** ground `#0B0B0F→#131019`, cards `#17171E`/`#20202A`, line
`rgba(230,196,132,.30)`, ink `#F3EEE3`, muted `#9C9484`, **primary gold `#E4C078`**
(hi `#F6DFA6`, deep `#C69A46`), CTA fill `linear-gradient(135deg,#FBEBBE,#F0D48F,#E4C078,#C69A46)`,
CTA text `#241806`, positive mint `#57E6A9`, info `#7CC0FF`, alert `#FF8A6B`.
**Morning:** ivory `#FBF7EF`, gold deepened to `#9A741F`/`#7E5D12` for AA on white.

### Night (default)

| Token | Value | Role |
|---|---|---|
| `--bg` | `#0B1121` | app ground (deep ink-navy obsidian) |
| `--bg-2` | `#080D1A` | map / recessed surfaces |
| `--card` | `#141F36` | module cards (Miller chunking units) |
| `--card-2` | `#1B2946` | raised card gradient stop |
| `--line` | `#2C3A54` | crisp micro-borders (secondary affordance) |
| `--faint` | `rgba(141,162,192,.16)` | hairlines, dividers |
| `--ink` | `#EAF0FA` | body text |
| `--ink-hi` | `#FFFFFF` | display / critical metrics |
| `--muted` | `#8DA2C0` | secondary text (blue-grey, hue-tied to ground) |
| **`--gold`** (primary) | **`#2DD4A7`** | THE action color — hush teal |
| `--gold-hi` | `#5CE8C2` | primary hover / highlights |
| `--gold-deep` | `#17B48B` | primary gradient depth |
| `--mint` (positive) | `#5CE8C2` | silence-held, money-in, verified |
| `--ice` (info) | `#7DB8FF` | ETAs, telemetry, informational |
| `--alert` | `#FF8578` | danger / cancel / emergency only |
| `--btn-grad` | `linear-gradient(135deg,#5CE8C2 0%,#2DD4A7 52%,#17B48B 100%)` | primary CTA fill |
| `--gold-glow` | `rgba(45,212,167,.32)` | CTA elevation shadow |
| app background | `radial(teal .10) + radial(azure .07) + linear-gradient(160deg,#0B1121,#16203A)` | obsidian→slate depth |
| CTA text | `#03271D` | dark-on-luminous, AA+ |

### Morning (light variant)

Ground `#F6F9FC→#E3EBF3`, cards `#FFFFFF`, borders `#C9D6E4`, ink `#0E1B2C`,
muted `#5C7089`, primary deepened for AA on white: `#0FA381` / `#0B8A6D` /
`#087159`, info `#2470D6`, alert `#D6483B`.

### Color rules
1. **One luminous element per viewport** — the primary CTA. Nothing else may use
   the primary at full saturation (Von Restorff isolation).
2. Secondary/tertiary actions: transparent fill, `--line` border, `--ink` text —
   muted slate, present but never competing (prevents choice paralysis, Hick).
3. Semantic colors (positive/info/alert) appear only as dots, chips, and small
   mono labels — never large fills.
4. Alert red is reserved for irreversible acts: emergency, cancel, sign out.

## 3. Typography

| Role | Face | Usage |
|---|---|---|
| Display | Bodoni Moda (Didone) | screen headlines + wordmark only — the single luxury signifier |
| UI | Jost (geometric humanist) | labels, body, buttons |
| Data | JetBrains Mono, `tabular-nums` | ALL numerics: timers, fares, ETAs, plates, telemetry, ride codes |
| Arabic display | Amiri (high-contrast, pairs with Didone) | AR headlines |
| Arabic UI | Noto Kufi Arabic | AR labels/body (production: license 29LT Zarid Serif + a 29LT sans) |

Arabic is **Modern Standard** — formal register, "سائق" not "كابتن",
"تأكيد الحجز" not "يلا". Full RTL mirroring via `dir` switch.

## 4. Psychology → layout mapping

| Principle | Implementation |
|---|---|
| **Fitts's law** | Every primary CTA is full-width, 48–52px tall, anchored at the viewport bottom in the thumb zone; bottom tab bar (Home·History·Wallet·Help·Settings) on all hub screens. Nothing critical lives at the top. |
| **Von Restorff** | Exactly one hush-teal element per screen (the CTA); ghost buttons demoted to slate outlines; even the tab bar's active state is the only lit item in its row. |
| **F-pattern** | Status strip (route · phase · code) on the top line → key metric block (timer/price) left-aligned below → actions bottom. Eye lands on state, then value, then act. |
| **Miller's law (chunking)** | Everything is a bordered module card: weather, tiers, monitor rows, telemetry, ledger. 3–5 chunks per screen, never more. |
| **Hick's law** | Booking asks one question per band (where → who → pay → when); tiers reduced to two cards; payment reduced to three digital chips. |
| **Peak-end rule** | The receipt leads with the Silence Report (the brand's win) before the money. |
| **Trust framing** | Vocabulary bans "record/listen/mic/store" as positive verbs. The ride screen carries a persistent **PRIVACY LOCK · PROCESSED ON THIS PHONE ONLY** badge + telemetry line (`GPS ±3 M · PING 34 MS · ACOUSTIC 16 KHZ · UPLINK 0 B`) — the "uplink 0 bytes" figure is the proof statement. |

## 5. Component inventory (as implemented)

- **Primary CTA** — btn-grad fill, `#03271D` text, `box-shadow: 0 10px 30px var(--gold-glow), inset 0 1px 0 rgba(255,255,255,.6)` (elevation + tactile bevel).
- **Secondary button** — transparent, `1px --line` border, `--ink` text.
- **Danger button** — transparent, alert-tinted border, alert text.
- **Module card** — `linear-gradient(180deg,--card-2,--card)`, `1px --faint` border, radius 16.
- **Telemetry block** — mono 8.5–10.5px, letter-spaced, muted; right-aligned metadata on every monitor row.
- **Chips** — 999px radius; selected = color-tinted border + 10% fill; unselected = faint border + muted text.
- **Privacy Lock badge** — mint pill + pulsing dot; on rider ride screen and (as "Acoustic shield") the driver ride screen.
- **Stat tile** — mono value + uppercase micro-label; semantic-tinted variant for the one KPI that matters.
- **Radius scale** 8/12/16/20/26 · spacing base 4px · borders 1px always.

## 6. Research carry-overs (all still in force)

Quiet-zone standard copy (Wheely posture) · rider-speaks-first rule with alarm ·
digital-only payments (Apple Pay / Visa / **CliQ** — cash removed; "your
chauffeur never sees how you pay") · CliQ daily driver payouts · WhatsApp OTP
sign-in · fleet truth: RAV4 Hybrid / BYD Destroyer 05 (Premium), BMW X5 class
(Extra Premium) · long-range fixed quotes (Dead Sea · Aqaba · QAIA) · West Amman
geofence badge · venue-true night drives (The Boulevard, Rainbow Street, rooftop
circuit) · tips 1/2/5 JD flat · today-only outfit advice with icons · ride codes
(NT-####) shared by rider, chauffeur, support, ops.

**Excluded by direction:** female-chauffeur feature (removed from UI, engine and
SQL) · human avatars/faces/personas · chat bubbles (telemetry blocks instead) ·
colloquial Arabic · gold/champagne palette (retired).

## 7. Files

- `notalk-prototype.html` — the living spec: 19 interactive screens, both themes, EN/AR.
- `engine/` — 48/48 tests; backend enforces what the UI promises.
- `supabase/migrations/0001–0009` — schema for every feature above.
