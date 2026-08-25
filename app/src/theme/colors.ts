// Semantic colour roles — components never reference a hex value or a
// "gold" variable. They ask for the role: `c.textPrimary`, `c.surface`,
// `c.accent`. That is what lets the whole app switch theme, and what stops
// a stray colour from creeping in.
//
// WHAT EACH COLOUR MEANS, AND WHY IT IS THAT COLOUR
//
//   gold    worth, reward, the thing you paid for. Reserved for the brand and
//           for the ONE action that matters on a screen. Spending it anywhere
//           else is what makes an interface feel cheap.
//   green   all-clear. Held exclusively for silence — the promise being kept.
//           Never used for generic success, or it stops meaning silence.
//   blue    information you can trust and then stop thinking about: ETA,
//           destination, "you may speak first". It recedes, which is the point.
//   indigo  dusk, rest, permission to talk. The night-drive product.
//   teal    custody — someone else has your keys and will hand them back.
//           The your-car-our-driver product.
//   amber   attention without alarm.
//   red     rationed. Only real problems, so it keeps its force.
//
// Each of the three services carries its own hue so it is recognisable before
// it is read. On the MORNING theme those hues are deeper and more saturated:
// a light ground drains colour, and a pastel on cream reads as grey — which is
// exactly how a light theme ends up feeling flat and unfinished.

export interface Palette {
  // grounds
  background: string;
  backgroundElevated: string;
  surface: string;
  surfaceAlt: string;
  // lines
  border: string;
  borderStrong: string;
  divider: string;
  // text
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textOnAccent: string;
  // the one accent
  accent: string;
  accentBright: string;
  accentDeep: string;
  accentSoft: string;
  accentGradient: readonly [string, string, string];
  // semantic feedback
  positive: string;
  positiveSoft: string;
  info: string;
  infoSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  // product identity — one hue per service, so it reads before it is read
  modeSilent: string;
  modeSilentSoft: string;
  modeNight: string;
  modeNightSoft: string;
  modeChauffeur: string;
  modeChauffeurSoft: string;
  // map
  mapBase: string;
  mapGrid: string;
  mapRoute: string;
}

export const night: Palette = {
  background: '#0B0B0F',
  backgroundElevated: '#121218',
  surface: '#17171E',
  surfaceAlt: '#1E1E26',
  border: 'rgba(243, 238, 227, 0.10)',
  borderStrong: 'rgba(228, 192, 120, 0.32)',
  divider: 'rgba(243, 238, 227, 0.06)',
  textPrimary: '#F5F1E8',
  textSecondary: '#A79E8C',
  textTertiary: '#6F6959',
  textOnAccent: '#241806',
  accent: '#E4C078',
  accentBright: '#F6DFA6',
  accentDeep: '#C69A46',
  accentSoft: 'rgba(228, 192, 120, 0.12)',
  accentGradient: ['#F6DFA6', '#E4C078', '#C69A46'] as const,
  positive: '#4FD1A0',
  positiveSoft: 'rgba(79, 209, 160, 0.14)',
  info: '#79B8F5',
  infoSoft: 'rgba(121, 184, 245, 0.14)',
  warning: '#F0C05A',
  warningSoft: 'rgba(240, 192, 90, 0.14)',
  danger: '#F2836C',
  dangerSoft: 'rgba(242, 131, 108, 0.14)',
  modeSilent: '#E4C078',
  modeSilentSoft: 'rgba(228, 192, 120, 0.14)',
  modeNight: '#9B8CF0',
  modeNightSoft: 'rgba(155, 140, 240, 0.16)',
  modeChauffeur: '#5FD3D6',
  modeChauffeurSoft: 'rgba(95, 211, 214, 0.15)',
  mapBase: '#0E0E13',
  mapGrid: 'rgba(243, 238, 227, 0.05)',
  mapRoute: '#E4C078',
};

export const morning: Palette = {
  background: '#FBF8F2',
  backgroundElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F4EFE4',
  border: 'rgba(36, 24, 6, 0.10)',
  borderStrong: 'rgba(154, 116, 31, 0.34)',
  divider: 'rgba(36, 24, 6, 0.07)',
  textPrimary: '#221B0F',
  textSecondary: '#6B6353',
  textTertiary: '#9A917E',
  textOnAccent: '#FFFFFF',
  accent: '#8A6414',
  accentBright: '#6E4F0E',
  accentDeep: '#543C08',
  accentSoft: 'rgba(138, 100, 20, 0.13)',
  accentGradient: ['#C99A3E', '#A87A22', '#8A6414'] as const,
  positive: '#0E8F5C',
  positiveSoft: 'rgba(14, 143, 92, 0.15)',
  info: '#1F6FC4',
  infoSoft: 'rgba(31, 111, 196, 0.14)',
  warning: '#A97908',
  warningSoft: 'rgba(169, 121, 8, 0.15)',
  danger: '#C4472F',
  dangerSoft: 'rgba(196, 71, 47, 0.14)',
  modeSilent: '#8A6414',
  modeSilentSoft: 'rgba(138, 100, 20, 0.13)',
  modeNight: '#4B3BA8',
  modeNightSoft: 'rgba(75, 59, 168, 0.14)',
  modeChauffeur: '#0F6E72',
  modeChauffeurSoft: 'rgba(15, 110, 114, 0.14)',
  mapBase: '#EFE9DC',
  mapGrid: 'rgba(36, 24, 6, 0.06)',
  mapRoute: '#8A6414',
};

export type ThemeName = 'night' | 'morning';
export const palettes: Record<ThemeName, Palette> = { night, morning };

/**
 * Which theme the clock asks for. Opening the app at 8am and being handed a
 * near-black screen is the wrong first impression — daylight wants the light
 * theme. Settings still overrides this; it only decides where you START.
 */
export function themeForHour(hour: number): ThemeName {
  return hour >= 6 && hour < 18 ? 'morning' : 'night';
}

/** "Good evening" at eleven in the morning is the kind of detail people notice. */
export function greetingForHour(hour: number): string {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
