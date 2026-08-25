# no.talk — Research Kit for the Redesign

**How to use this:** work through Parts 1–6 (one week is enough). Bring back photos,
voice notes, or rough written notes — messy is fine, I'll do the synthesis. Parts
marked ⭐ change the redesign the most; do those first if time is short.

**What you'll get back:** a full redesign — information architecture, every flow
reworked, visual identity v2, all ~19 screens in both themes, English + Arabic/RTL
copy, and a component system — every decision traceable to something in this research.

---

## Part 1 ⭐ — Usability test of the CURRENT prototype (the single most valuable thing)

**Who:** 5 people who have never seen the app. Mix: 2 women, 1 daily Careem/Uber user,
1 student, 1 person 40+. NOT friends who will be polite — people who will struggle honestly.

**How:** open `notalk-prototype.html` on your laptop (or phone). Say ONLY this:
*"This is a taxi app. Think out loud. I can't help you."* Then give one task at a time:

1. "Book a ride from Abdoun to Abdali." *(do they find Silent Ride? understand tiers?)*
2. "Make your own music play during the ride." *(do they discover Extra Premium + Spotify?)*
3. "Book a ride for your mother." *(who's-riding chips — do they see them?)*
4. "You're in the ride and you're cold — do something about it." *(silent request chips)*
5. "Sign up as a driver." *(application + voice print — what do they think the voice recording is FOR?)*
6. Show them the ride screen and ask: *"What is this app promising you?"*

**Capture, per person:** where they hesitated >5 seconds, every word they misread
("what does open ride mean?"), anything they tapped that did nothing they expected,
and their answer to task 6 verbatim. Phone-record the sessions if they allow it.

**Unlocks:** navigation order, which features get buried vs promoted, every confusing label.

---

## Part 2 ⭐ — Rider interviews (the demand side)

**Who:** 6–8 people who take taxis/Careem/Uber in Amman weekly. Must include:
2–3 women who ride alone, 1 parent who books rides for family, 1 daily commuter.

**Ask (15 min each, record voice notes):**
1. Tell me about your last 3 rides. What annoyed you?
2. Has a driver ever talked too much? What did you do? How did it feel?
3. *(women especially)* What do you check before getting in? What makes you feel safe or unsafe?
4. **The monitoring question — ask it exactly like this:** *"Imagine the app listens
   live during the ride to check the driver stays silent — it never records, never
   stores audio, only notes 'driver spoke at minute 4'. First reaction?"*
   Then: *"Does 'never recorded' change how you feel?"*
5. Would you pay 20% more than Careem for a guaranteed-silent ride? 50% more? For
   which trips (work? night? with family?) — and for which trips never?
6. Do you play your own music in taxis today? How?
7. Would you let your younger sister/daughter use this alone? What would it need?
8. Arabic or English on your phone? Which do you *read faster*?
9. Cash, card, or wallet — how do you actually pay today?
10. If this app existed tomorrow, what would make you open it *instead of* Careem?

**Unlocks:** how loudly the design leads with monitoring (headline vs footnote),
safety-feature prominence, pricing presentation, Arabic-first decision, payment order.

---

## Part 3 ⭐ — Driver interviews (the supply side — they can kill this product)

**Who:** 4–5 current Careem/Uber/Jeeny drivers (airport queues and mall pickup lines
are the easy place to find them — pay for their time, 5–10 JD).

**Ask:**
1. Walk me through your day on the app. Which screen do you look at most?
2. What makes you accept or skip a request? (distance? fare? area? rider rating?)
3. **The rule test — exactly:** *"An app where you never speak first — the rider may
   talk to you and you may answer, but if you start talking, you get a warning on
   your screen. Silent rides pay a bonus. Would you drive for it?"* Watch the face.
4. *"The app listens live to enforce that — never records, your voice only."* Deal-breaker or fine?
5. What would the bonus need to be, per ride, to make silence worth it?
6. Cash rides vs app payouts — what do you prefer and why? When do you cash out?
7. What's the most unfair thing the current apps do to you? (This tells us what
   NOT to copy.)
8. Would you record a 20-second voice sample at sign-up if it protects you from
   false complaints? *(frame it as protection — see if they buy it)*

**Unlocks:** the driver app's whole tone (partner vs policed), warning-screen design,
bonus prominence, earnings screen layout, whether the voice print needs reframing.

---

## Part 4 — Competitor walkthroughs (screenshots, not opinions)

Screenshot EVERY screen of a real booking (you can cancel before pickup) in Jordan:
- **Careem** — the local benchmark. Home, booking, tiers, on-trip, receipt, wallet.
- **Uber Jordan** — same set, PLUS: find **Quiet Mode** under Uber Black preferences
  if available — screenshot how they word it. That's our direct competitor feature.
- **Jeeny** — the Arabic-first local player. Note what feels *local* that the big apps miss.
- **Bolt** (any country, via a friend abroad or screenshots online) — cheapest-fastest flow.
- **Wheely** (App Store screenshots are enough) — THE luxury benchmark. This is the
  visual class no.talk plays in. Also **Blacklane**.
- Bonus: **Careem's driver app** if any driver will show you their screen for 2 minutes.

**Unlocks:** which patterns riders' thumbs already know (don't fight those), and
exactly where no.talk should look deliberately different.

---

## Part 5 — Your taste (so I design YOUR brand, not my guess)

1. Send 5–10 pictures of things that feel like no.talk to you — apps, hotel lobbies,
   watches, car interiors, menus, anything. Don't overthink; gut picks.
2. Three words a rider should FEEL at the end of a ride. (e.g. "respected · calm · rich")
3. Anything you HATE in apps (animations? popups? bright colors? emoji?).
4. Is the name locked as **no.talk**? Wordmark stays lowercase-with-dot?
5. One competitor screen you wish no.talk had — and one you never want to see in it.

---

## Part 6 — Decisions only you can make (one line each)

| # | Decision | Options |
|---|---|---|
| 1 | Launch language | Arabic-first / English-first / true 50-50 |
| 2 | Arabic tone | Jordanian colloquial (كيفك) / clean MSA (مرحباً) |
| 3 | Default theme | Night (black+gold) / Morning (white+gold) / follow phone |
| 4 | Cheapest phone that must run it smoothly | e.g. "iPhone 11 / Samsung A32" |
| 5 | Launch area | all Amman / West Amman first (Abdoun–Sweifieh–Abdali) |
| 6 | Hero direction for the ride screen | Wave / Orb / Minimal (screen 06 tabs) |
| 7 | Rider sees driver's silence score before pickup? | yes / no |
| 8 | Tier names | Standard–Premium–Extra Premium / or rename (e.g. Silent–First–Signature) |

---

## Part 7 — Optional but cheap (do if easy)

- **Pricing poll:** Google Form to ~50 students/colleagues: "Careem costs 3 JD for
  your usual trip. Guaranteed-silent, monitored, premium car: what's the max you'd
  pay?" (options 3.5 / 4 / 4.5 / 5+ JD, plus "never"). Split answers by gender/age.
- **Trust-line A/B:** show 10 people two lines — A: *"Monitored for silence — analyzed
  live, never recorded."* B: *"Your driver stays silent. Guaranteed."* Which makes
  them feel better? Which makes them nervous?
- **Device reality:** ask 10 target users what phone they hold. If half are mid-range
  Androids, the redesign budget for glow/blur changes.

---

## What I do NOT need

- Generic UX articles or "top 10 taxi app designs" links — I have the patterns.
- Paid market reports — the interviews above beat them for our stage.
- Perfect notes — voice memos and photos of people using the prototype are gold.

## Handing it back

Dump everything (voice notes, screenshots, the form results, your Part 5/6 answers)
into a folder or a single long message. I'll synthesize → present the findings that
change the design → then rebuild the app around them.
