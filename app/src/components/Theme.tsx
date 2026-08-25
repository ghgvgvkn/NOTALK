// Theme context. Components call `useTheme()` and get the palette plus the
// tokens — they never import a colour directly, which is what makes the
// night/morning switch total rather than "mostly".

import React, { createContext, useContext, useMemo, useState } from 'react';
import { palettes, themeForHour, type Palette, type ThemeName } from '../theme/colors.ts';

interface ThemeValue {
  name: ThemeName;
  c: Palette;
  setTheme: (n: ThemeName) => void;
  toggle: () => void;
  /** Arabic flips the whole layout; components read this instead of guessing. */
  rtl: boolean;
  setRtl: (v: boolean) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children, initial = 'night' }: {
  children: React.ReactNode;
  /** 'auto' follows the clock — morning in daylight, night after dark. */
  initial?: ThemeName | 'auto';
}) {
  const [name, setName] = useState<ThemeName>(
    initial === 'auto' ? themeForHour(new Date().getHours()) : initial,
  );
  const [rtl, setRtl] = useState(false);
  const value = useMemo<ThemeValue>(() => ({
    name,
    c: palettes[name],
    setTheme: setName,
    toggle: () => setName(n => (n === 'night' ? 'morning' : 'night')),
    rtl,
    setRtl,
  }), [name, rtl]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const v = useContext(ThemeContext);
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>');
  return v;
}
