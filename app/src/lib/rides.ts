// Demo ride records. Shaped like what the engine's `Ride` + silence report
// actually carry, so wiring Supabase later is a swap, not a rewrite.

export type Tone = 'positive' | 'info' | 'danger';

export interface SilenceEvent {
  at: string;
  what: string;
  verdict: string;
  tone: Tone;
}

export interface RideRecord {
  id: string;
  mode: 'Silent' | 'Night' | 'Chauffeur';
  route: string;
  when: string;
  tier: string;
  price: string;
  verdict: string;
  tone: Tone;
  km: string;
  minutes: number;
  waiting: string;
  chauffeur: string;
  car: string;
  plate: string;
  /** Share of the ride that held silence, after grace windows. */
  silencePct: number;
  /** Cosine match against the chauffeur's enrolled voice print at pickup. */
  voiceMatch: string;
  wordsToYou: number;
  events: SilenceEvent[];
  fare: Array<[string, string]>;
  paidWith: string;
  ratedDriving: number;
  ratedSilence: number;
}

export const RIDES: RideRecord[] = [
  {
    id: 'NT-1042', mode: 'Silent', route: 'Abdoun → Abdali',
    when: 'Tonight · 21:32', tier: 'Premium', price: 'JD 7.10',
    verdict: '0 words', tone: 'positive',
    km: '7.2 km', minutes: 18, waiting: '0:40',
    chauffeur: 'Omar K.', car: 'BMW X5 · Graphite', plate: '22-41368',
    silencePct: 100, voiceMatch: '0.97', wordsToYou: 0,
    events: [
      { at: '00:00', what: 'Voice print matched at pickup', verdict: 'It was really Omar', tone: 'positive' },
      { at: '00:00–01:00', what: 'Opening grace window', verdict: 'Monitor off by design', tone: 'info' },
      { at: '04:12', what: 'Music detected — "Midnight in Amman"', verdict: 'Music, not a voice', tone: 'info' },
      { at: '17:00–18:00', what: 'Closing grace window', verdict: 'Monitor off by design', tone: 'info' },
    ],
    fare: [['Base', 'JD 1.80'], ['7.2 km', 'JD 4.60'], ['Waiting 0:40', 'JD 0.00'], ['Playlist', 'JD 1.50'], ['Tip', 'JD 0.00']],
    paidWith: 'Apple Pay', ratedDriving: 5, ratedSilence: 5,
  },
  {
    id: 'NT-1027', mode: 'Night', route: 'Night drive · open ride',
    when: 'Wed · 23:10', tier: '60 minutes', price: 'JD 12.00',
    verdict: 'Chat on', tone: 'info',
    km: '31.4 km', minutes: 60, waiting: '—',
    chauffeur: 'Yousef A.', car: 'RAV4 Hybrid · White', plate: '19-77204',
    silencePct: 0, voiceMatch: '0.95', wordsToYou: 0,
    events: [
      { at: '00:00', what: 'Voice print matched at pickup', verdict: 'It was really Yousef', tone: 'positive' },
      { at: '00:00', what: 'You allowed conversation', verdict: 'Monitor off for this ride', tone: 'info' },
    ],
    fare: [['60 minutes, fixed', 'JD 12.00'], ['Tip', 'JD 0.00']],
    paidWith: 'Visa ·· 4821', ratedDriving: 5, ratedSilence: 0,
  },
  {
    id: 'NT-0998', mode: 'Chauffeur', route: 'Chauffeur · your BMW X5',
    when: 'Tue · 16:05', tier: '2 hours', price: 'JD 10.00',
    verdict: 'Silent', tone: 'positive',
    km: '22.0 km', minutes: 120, waiting: '14:20',
    chauffeur: 'Rami S.', car: 'Your car', plate: 'Your plate',
    silencePct: 100, voiceMatch: '0.96', wordsToYou: 0,
    events: [
      { at: '00:00', what: 'Voice print matched at start', verdict: 'It was really Rami', tone: 'positive' },
      { at: '46:30', what: 'You spoke first — directions', verdict: 'You may start; he may answer', tone: 'info' },
      { at: '46:38', what: 'He answered inside the 30s window', verdict: 'Allowed — not a violation', tone: 'positive' },
    ],
    fare: [['2 hours', 'JD 10.00'], ['Waiting', 'included'], ['Tip', 'JD 0.00']],
    paidWith: 'CliQ', ratedDriving: 5, ratedSilence: 5,
  },
  {
    id: 'NT-0961', mode: 'Silent', route: 'University → Home',
    when: 'Sun · 14:48', tier: 'Standard · booked for Sara', price: 'JD 4.10',
    verdict: '1 event', tone: 'danger',
    km: '5.1 km', minutes: 14, waiting: '2:10',
    chauffeur: 'Bilal H.', car: 'Corolla · Silver', plate: '31-55810',
    silencePct: 93, voiceMatch: '0.94', wordsToYou: 6,
    events: [
      { at: '00:00', what: 'Voice print matched at pickup', verdict: 'It was really Bilal', tone: 'positive' },
      { at: '06:21', what: 'He spoke first — about the traffic', verdict: 'Warning sent to him', tone: 'danger' },
      { at: '06:54', what: 'Silence resumed', verdict: 'Held for the rest', tone: 'positive' },
    ],
    fare: [['Base', 'JD 1.80'], ['5.1 km', 'JD 2.30'], ['Waiting 2:10', 'JD 0.00'], ['Silence credit', '− JD 0.00']],
    paidWith: 'Apple Pay', ratedDriving: 4, ratedSilence: 3,
  },
  {
    id: 'NT-0930', mode: 'Silent', route: 'Home → The Boulevard',
    when: 'Sat · 20:02', tier: 'Extra Premium', price: 'JD 8.70',
    verdict: '0 words', tone: 'positive',
    km: '9.6 km', minutes: 21, waiting: '0:15',
    chauffeur: 'Omar K.', car: 'BMW X5 · Graphite', plate: '22-41368',
    silencePct: 100, voiceMatch: '0.98', wordsToYou: 0,
    events: [
      { at: '00:00', what: 'Voice print matched at pickup', verdict: 'It was really Omar', tone: 'positive' },
      { at: '02:40', what: 'Your playlist started', verdict: 'Music, not a voice', tone: 'info' },
    ],
    fare: [['Base', 'JD 1.80'], ['9.6 km', 'JD 5.40'], ['Playlist', 'JD 1.50']],
    paidWith: 'Apple Pay', ratedDriving: 5, ratedSilence: 5,
  },
];

export const PROBLEMS = [
  'He spoke to me',
  'He was late',
  'The car was not as described',
  'Driving felt unsafe',
  'Wrong route or a detour',
  'Charged the wrong amount',
  'Something else',
];

/**
 * Look up one ride by its code. Returns undefined for anything we don't have —
 * deliberately, because the caller must render a "not found" state rather than
 * fall back to another ride. A deep link from a stale push notification is
 * enough to reach this, and showing the wrong ride would show one person
 * another person's silence report and fare.
 */
export function findRide(id: string | undefined): RideRecord | undefined {
  if (!id) return undefined;
  return RIDES.find(r => r.id === id.toUpperCase());
}
