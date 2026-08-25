// no.talk design system — the rules everything else obeys.
//
// The old prototype had 14 font sizes, spacing values like 13px and 9.5px, and
// a gradient on every surface. That is what makes an app read as "thrown
// together". A designed app has a small number of decisions, applied everywhere.
//
// THE RULES
//   · Spacing is an 8-point rhythm. Nothing sits at 13 or 17.
//   · Seven type sizes, each with one job. If a new size is tempting, the
//     hierarchy is wrong, not the scale.
//   · Elevation has three levels. Not "a shadow that felt right here".
//   · Gradient is reserved for ONE thing: the primary action. Everything else
//     is a flat surface, separated by a hairline.
//   · Every tappable thing is at least 44pt. No exceptions on a phone.

/** 8-point rhythm. `space[3]` is 12, `space[4]` is 16 — index, never a raw number. */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 32,
  8: 40,
  9: 48,
  10: 64,
} as const;

/** Screen gutter — one value, used on every screen edge. */
export const GUTTER = space[5];

/**
 * Seven sizes, seven jobs. `lineHeight` is baked in so vertical rhythm never
 * depends on someone remembering to set it.
 */
export const type = {
  display: { fontSize: 34, lineHeight: 38, letterSpacing: 0.2 },
  title:   { fontSize: 24, lineHeight: 30, letterSpacing: 0.1 },
  heading: { fontSize: 18, lineHeight: 24, letterSpacing: 0 },
  body:    { fontSize: 15, lineHeight: 22, letterSpacing: 0 },
  callout: { fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  caption: { fontSize: 11, lineHeight: 15, letterSpacing: 0.2 },
  micro:   { fontSize: 9,  lineHeight: 12, letterSpacing: 1.2 },
} as const;

export type TypeRole = keyof typeof type;

export const weight = {
  regular: '400',
  medium: '500',
  semibold: '600',
} as const;

/** Families. Serif is the brand voice — used for the wordmark and one number per screen, never for UI. */
export const font = {
  display: 'BodoniModa',
  sans: 'Jost',
  mono: 'JetBrainsMono',
  arabicDisplay: 'Amiri',
  arabicSans: 'NotoKufiArabic',
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

/** Three levels. Level 0 is flat — most surfaces are flat. */
export const elevation = {
  flat: {
    shadowColor: 'transparent', shadowOpacity: 0,
    shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0,
  },
  raised: {
    shadowColor: '#000', shadowOpacity: 0.28,
    shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  overlay: {
    shadowColor: '#000', shadowOpacity: 0.42,
    shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
} as const;

/** Apple's minimum, and it is a minimum, not a target. */
export const TOUCH_MIN = 44;

export const control = {
  height: { sm: 36, md: 44, lg: 52 },
  paddingX: { sm: space[3], md: space[4], lg: space[5] },
} as const;

export const motion = {
  /** Instant feedback on touch. */
  fast: 120,
  /** Standard state change. */
  base: 220,
  /** Sheets and screen transitions. */
  slow: 320,
  easing: { standard: [0.2, 0, 0, 1] as const, decel: [0, 0, 0, 1] as const },
} as const;

export const hairline = 1;

/** Layout constants that would otherwise be magic numbers in screens. */
export const layout = {
  tabBarHeight: 56,
  headerHeight: 52,
  sheetPeek: 180,
  mapMinHeight: 320,
} as const;
