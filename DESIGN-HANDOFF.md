# no.talk — Design Upgrade Handoff

**What this is:** everything we've designed and built for **no.talk**, a luxury silent-taxi app,
packaged so a designer (human or AI) can take the current prototype and level it up — without
losing the idea. Send this file **together with `notalk-prototype.html`** (open it in a browser:
it's a clickable 18-screen phone walkthrough, with a **Night / Morning** theme toggle at the top).

---

## 📋 THE PROMPT — copy/paste this to the designer

> You are a senior product designer at a studio known for luxury, restraint, and craft. I'm
> handing you a working prototype of **no.talk** — a high-end ride-hailing app whose entire
> product is **silence**: the driver never talks, and the app verifies it. Think Uber, but the
> promise is peace and privacy, priced as a premium.
>
> **Open the attached `notalk-prototype.html`** in a browser first. It's a clickable prototype of
> all 18 screens (tap through the phone; toggle Night/Morning at the top-right). The written brief
> below explains every screen, the brand, and the rules. The backend is already built, so the
> design must map to real states — don't invent flows that can't be powered.
>
> **Your job: upgrade the visual design to a world-class, ship-ready level** while keeping the
> soul intact. Specifically:
> 1. Keep the **black + gold at night, white + gold in the morning** identity. Push the gold from
>    "nice" to *jewelry-grade*. Add tasteful brightness and life (the founder finds it a touch
>    flat) — but never at the cost of the luxury feel. One or two bright accents, used with
>    discipline, not a rainbow.
> 2. Make **silence visually ownable** — a signature moment/motion the brand can be recognized by
>    (today it's a live waveform that flattens when silence holds; make it iconic).
> 3. Design a proper **system**: color tokens for both themes, a type scale, spacing, a real
>    component library, and a **custom icon set** (including the three tier car icons and the
>    silence/monitor iconography).
> 4. Elevate the **hero screens**: the live silent ride, the map + swipe-up sheet, the price/tier
>    selector, and the receipt "silence report."
> 5. Add the polish a top-10 app has: empty states, loading, micro-interactions, haptic-worthy
>    moments, success/error toasts.
>
> **Hard constraints:** native mobile app (iOS + Android — respect notches/safe areas); fully
> **bilingual English + العربية with RTL**; must work in **both light and dark**; accessible
> (WCAG AA contrast, visible focus, reduced-motion). Market is **Amman, Jordan**.
>
> **Deliver back:** upgraded high-fidelity screens for all 18 flows, a design-system file
> (tokens + components + icons for both themes), and short motion/interaction notes. Figma
> preferred. Show 2–3 bold directions for the hero screen before committing.

---

## 1. What no.talk is

A premium ride-hailing app for **Amman, Jordan** (Arab market first). The core promise: **the
driver never speaks to you.** Not "please be quiet" — *verified* silence, monitored on-device
every ride. It's for people who find chatty drivers exhausting, for women and younger riders who
want a calmer, safer trip, and for anyone who'd pay a little more for a genuinely peaceful ride.

**Positioning:** Uber has a "Quiet Mode" preference that drivers can ignore. no.talk's difference
is one word — **enforced.** "Uber asks. We guarantee."

**One-liner:** *Silence, guaranteed. Every ride, monitored.*

---

## 2. The one thing that must survive any redesign

**Silence is the product.** Every screen should feel calm, quiet, and confident. The signature
interface moment is the **live silent ride**: a large timer counting how long silence has held, a
waveform that sits flat (calm) and only stirs when there's sound, and the reassurance that audio
is *analyzed live, never recorded.* If the redesign nails one thing, it's making silence feel
luxurious and trustworthy.

Also non-negotiable in the flows:
- **The driver cancels, never the rider** (after a driver accepts).
- Riders **"talk" through silent request chips** (Cooler / Slower / Add a stop / Music down).
- **Emergency always unmutes** the cabin — safety beats silence.

---

## 3. The three modes

| # | Mode | What it is | Talking? | Price |
|---|---|---|---|---|
| I | **Silent Ride** | Normal A→B ride. Classes: Standard / Premium / Extra Premium | Never (enforced) | Metered |
| II | **Night Drive** | 30 / 60 / 120-min joyride, curated city routes, your playlist | Optional (toggle) | Fixed (7/12/21 JD) |
| III | **Your Car, Our Driver** | A vetted chauffeur drives *your own* car, by the hour (errands, long days) | Silence optional | Hourly (6/10/22 JD) |

**Extra Premium** unlocks the rider's **own Spotify playlist in the cabin** (+1.50 JD). Music can
also be a **pasted link** (Spotify / Anghami / YouTube).

**Open ride:** in all three modes the rider can skip the drop-off — pickup only, "pay for what you
drive."

---

## 4. Every screen (the 18 in the prototype)

**Rider — Silent Ride**
1. **Sign in / Sign up** — one screen, toggle between them. Sign-up defaults to *Customer*; a
   "Drive for no.talk" choice routes to the driver application. (Auth uses OTP — see §8.)
2. **Home** — greeting, a **weather → outfit** card ("light jacket tonight"), the three modes, and
   a **bottom tab bar** (Home · History · Wallet · Help · Settings).
3. **Map & route** — **full-screen map**; a **bottom sheet swipes up** to type pickup + drop-off,
   pick who's riding, and choose payment. Includes the **Open ride** option.
4. **Prices & music** — price **per class for the actual route**, each with a **car icon** and live
   ETA. Extra Premium reveals saved Spotify playlists **and a paste-a-link field**.
5. **Finding your driver** — radar animation; offer goes to the nearest drivers; the chosen driver
   card shows a rating **and a measured "Silence" score**.
6. **The silent ride (HERO)** — big silence timer, live waveform, monitor rows ("Driver voice —
   none · 0 events"), silent request chips, and an emergency unmute button.
7. **Receipt & silence report** — a "silence report" (0 words, minutes monitored, driver's streak)
   above the fare breakdown; paid silently; rate **the driving and the silence separately.**

**Other modes**
8. **Night Drive** — pickup + optional drop-off (open by default), 30/60/120 fixed prices, a **chat
   toggle** (this mode may allow talk), route vibes, playlist.
9. **Your Car, Our Driver** — pickup (where your car is) + optional drop-off, hourly options, silent
   mode optional, insurance/licence/GPS verification card.

**Account**
10. **History** — "how many rides do I take": the month at a glance, then each ride with its price
    and a **silence verdict** badge (0 words / chat on / 1 event).
11. **Wallet (rider)** — balance, one-tap top-ups, methods (Apple Pay / Visa / Cash), in/out ledger.
12. **Help** — searchable topics, "how monitoring works," lost items, fare disputes, report a
    driver — and a **24/7 silent chat**. Voice only for emergencies.
13. **Settings** — **Appearance (Night / Morning)**, Spotify + playlist links, wallet, saved
    places, riders you book for, calendar + weather tips, trusted contacts, monitoring explainer,
    language (EN / العربية), sign out.

**Driver side**
14. **Apply to drive** — name, car, plate, document uploads, choose which of the 3 services to
    offer, and record a **20-second voice print** (the key to detection).
15. **Approval meeting** — pick a date/time; in-person or video; no instant approvals.
16. **Requests (driver home)** — earnings + a visible **silence bonus**, payout balance, incoming
    requests with a decision timer, and the driver's own monitor stats.
17. **On ride + cancel** — the driver's ride view; **cancel lives here, driver-only**, with audited
    reasons; "ask to speak — rider must allow it."
18. **Earnings & payout** — payout balance, free weekly / instant (0.50 JD) payouts, silence
    bonuses as ledger lines, cash rides reconciled with auto-deducted commission.

---

## 5. Current visual system (what exists today — the starting point)

**Concept:** cinematic, quiet luxury. Near-black cabin at night; warm white by morning; gold as
the one precious accent. Serif display for elegance, clean sans for UI, mono for data.

**Type**
- **Display / serif:** Didot / Bodoni family — wordmark, headings, the silence timer, wallet
  balance, the mode roman numerals. (Swap to a licensed high-contrast serif — e.g. a Didone.)
- **UI / sans:** Avenir Next / Futura — geometric, clean.
- **Data / mono:** SF Mono — prices, ETAs, timestamps, ledger.

**Color — Night (dark) mode**
| Token | Hex | Use |
|---|---|---|
| Ground | `#0A0A0D` | app background |
| Card | `#15151B` → `#1E1E26` | surfaces |
| Gold | `#E2BC7B` / bright `#F8E3AC` | the accent — buttons, highlights |
| Text | `#FBF8F1` / pure `#FFFFFF` | body / emphasis |
| Muted | `#A59C88` | secondary text |
| Mint | `#57E6A9` | silence held, money-in, bonuses (positive) |
| Ice | `#7CCBFF` | ETAs, info |
| Alert | `#FF8A6B` | emergency, cancel |

**Color — Morning (light) mode** — background goes **white** (`#F6F2E9` / `#FDFBF6`), cards pure
white, gold deepens for contrast (`#A87A22` / `#8A6210`), text near-black (`#241E12` / `#171006`),
mint `#0E9E63`, ice `#0B7FBF`. Toggle in Settings → Appearance (and top-right in the prototype).

**Signature elements to keep:** the gold-gradient wordmark, the flat/active waveform, the roman
numerals on the three modes, the "silence report" card, the dual (driving + silence) rating.

---

## 6. What to upgrade (the brief, expanded)

The founder's words: *"it feels a little flat — add some brightness and life, two colors, white and
gold, keep it premium."* Directions to explore:

- **Gold as material, not just color** — subtle metallic gradients, light catching edges, a thin
  gold hairline system. Make it feel expensive.
- **Brightness with discipline** — introduce warmth/energy through *one or two* bright accents
  (the mint/ice are a start) used only for meaning (positive / info), never decoration.
- **Own the silence moment** — the hero ride screen should be unmistakably no.talk. Consider
  ambient motion, a breathing/calming rhythm, the waveform as a brand asset.
- **Custom iconography** — the three tier cars, the monitor/mic/voice-print marks, the mode icons,
  the tab bar. A cohesive set, not system glyphs.
- **The map & sheet** — make the full-screen map + swipe-up sheet feel native and premium (it's
  currently a stylized placeholder; final uses Google Maps).
- **Depth & finish** — spacing rhythm, elevation, empty/loading/success states, micro-interactions,
  toasts, haptic-worthy moments (driver accepts, silence bonus earned, payout sent).
- **Both themes, first-class** — Morning mode should feel like a designed light theme, not an
  inverted dark one.

---

## 7. Hard constraints

- **Native mobile app** (iOS + Android). Not a web page. Respect notches, safe areas, gesture bars.
  Bottom navigation, not top.
- **Bilingual EN + العربية, full RTL.** Arabic is first-class, not an afterthought — mirrored
  layouts, Arabic display + UI type.
- **Both light (Morning) and dark (Night) themes.**
- **Accessible:** WCAG AA contrast (mind gold-on-white), visible focus, `reduced-motion` support.
- **Market:** Amman, Jordan. Landmark-based addresses, JD currency, local sensibilities.
- **Tech reality:** built in React Native (Expo) + Supabase + Google Maps. Design in components
  that translate cleanly.

---

## 8. It's backed by a real database — design to real states

The full backend is already built (Supabase / Postgres, 6 migrations — see `/supabase/migrations`
and `README.md`). Design against these **real rules and states** so nothing is fiction:

- **Auth:** sign-up = **Customer by default** (never driver). **OTP verification** on email or
  phone. **A ride cannot be ordered without a verified phone number** — design that gate (a
  "verify your number" step/state).
- **Ride states:** requested → offering → accepted → arrived → in progress → completed, plus
  *cancelled-by-driver* and *abandoned-by-rider-before-accept*. (Rider can't cancel after accept.)
- **The voice detector** (the heart): on-device 3-stage pipeline — detect speech → reject music &
  song lyrics → match the driver's enrolled **voice print** (so a passenger's phone call never
  triggers). **Grace periods:** monitoring is **OFF the first minute after pickup and the last
  minute before drop-off, ON the whole ride in between.** On a detection: **warn the driver, then
  ask the rider "did your driver speak?"** — the rider's answer decides. Confirmed events cost the
  driver's silence bonus and lower their **silence score**; perfect rides pay a bonus and extend a
  streak. Design the driver warning, the rider confirmation prompt, and the silence-score surfaces.
- **Wallets both sides:** rider (top-up, Apple Pay / card / cash) and driver (payouts weekly-free /
  instant-fee, silence bonuses, cash-commission reconciliation).
- **Extras with real tables:** saved places, "riders I book for" (Mom/Sara get a tracking link),
  playlists, trusted contacts, 24/7 help chat, dual ratings.

---

## 9. What to deliver back

1. **Upgraded high-fidelity screens** for all 18 flows, in **both Night and Morning**, EN + a
   representative Arabic/RTL screen.
2. **A design system:** color tokens (both themes), type scale, spacing, components, and the custom
   **icon set**.
3. **2–3 bold directions for the hero** (the live silent ride) before converging.
4. **Short motion & interaction notes** for the signature moments.
5. Figma (or equivalent) — organized, tokenized, developer-ready.

---

*Attached: `notalk-prototype.html` — the clickable 18-screen prototype (Night/Morning toggle
top-right). It is the visual source of truth for the current state.*
