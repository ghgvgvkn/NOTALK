// Typography component. You pick a ROLE, not a font size — which is how the
// type ramp actually stays a ramp.

import React from 'react';
import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { font, type, weight, type TypeRole } from '../theme/tokens.ts';
import { useTheme } from './Theme.tsx';

type Tone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'positive' | 'danger' | 'onAccent';

interface Props extends Omit<TextProps, 'role'> {
  role?: TypeRole;
  tone?: Tone;
  weight?: keyof typeof weight;
  /** Numbers that must line up in columns — fares, timers, plates. */
  mono?: boolean;
  /** The brand serif. One per screen at most. */
  display?: boolean;
  center?: boolean;
  upper?: boolean;
}

/**
 * Accessibility text scaling is respected, but capped. iOS goes to 310%, and
 * at that size a 44pt row, a tab bar and a fare column all collapse into each
 * other. 1.3 keeps large-text users readable without breaking the layout —
 * the same compromise the big ride apps make.
 */
const MAX_FONT_SCALE = 1.3;

export function Text({
  role = 'body', tone = 'primary', weight: w = 'regular',
  mono, display, center, upper, style, ...rest
}: Props) {
  const { c, rtl } = useTheme();
  const color = {
    primary: c.textPrimary, secondary: c.textSecondary, tertiary: c.textTertiary,
    accent: c.accent, positive: c.positive, danger: c.danger, onAccent: c.textOnAccent,
  }[tone];

  const s: TextStyle = {
    ...type[role],
    color,
    fontWeight: weight[w],
    fontFamily: mono ? font.mono : display ? font.display : font.sans,
    textAlign: center ? 'center' : rtl ? 'right' : 'left',
    writingDirection: rtl ? 'rtl' : 'ltr',
    ...(upper ? { textTransform: 'uppercase' } : null),
    ...(mono ? { fontVariant: ['tabular-nums'] } : null),
  };
  // Placed before {...rest} so a caller can still opt out deliberately.
  return <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={[s, style]} {...rest} />;
}
