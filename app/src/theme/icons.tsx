// The icon set. Every glyph is drawn on the same 24×24 grid with the same
// 1.75 stroke, round caps and round joins — which is why they look like a
// family instead of a pile of symbols pasted from a character map.
//
// Unicode characters (⌂ ◷ ◈ ⚙ ⌁) were the single most "unfinished" thing in
// the old prototype: different weights, different optical sizes, different
// vertical alignment on every platform. These fix that.

import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

export type IconName =
  | 'home' | 'history' | 'wallet' | 'help' | 'settings'
  | 'car' | 'moon' | 'key'
  | 'arrowRight' | 'arrowLeft' | 'chevronRight' | 'close' | 'check'
  | 'pin' | 'navigation' | 'clock' | 'calendar'
  | 'shield' | 'mic' | 'wave' | 'bell'
  | 'star' | 'phone' | 'message' | 'share'
  | 'plus' | 'alert' | 'user' | 'card' | 'music' | 'sun' | 'tshirt';

interface Props {
  name: IconName;
  size?: number;
  color?: string;
  /** Filled icons are used only for the selected tab. */
  strokeWidth?: number;
}

const PATHS: Record<IconName, React.ReactNode> = {
  home: <Path d="M3.6 10.2 12 3.8l8.4 6.4V20a1 1 0 0 1-1 1h-4.6v-6.2H9.2V21H4.6a1 1 0 0 1-1-1Z" />,
  history: <>
    <Circle cx="12" cy="12" r="8.4" />
    <Path d="M12 7.4V12l3.2 2" />
  </>,
  wallet: <>
    <Rect x="3.2" y="6.2" width="17.6" height="12.6" rx="3" />
    <Path d="M3.2 10.4h17.6M16.4 14.6h1.6" />
  </>,
  help: <>
    <Circle cx="12" cy="12" r="8.4" />
    <Path d="M9.6 9.6a2.5 2.5 0 1 1 3.2 2.4c-.5.2-.8.7-.8 1.2v.6" />
    <Path d="M12 16.8h.01" />
  </>,
  settings: <>
    <Circle cx="12" cy="12" r="2.9" />
    <Path d="M19.1 14.4a1.5 1.5 0 0 0 .3 1.7l.1.1a1.9 1.9 0 1 1-2.6 2.6l-.1-.1a1.5 1.5 0 0 0-2.5 1v.2a1.9 1.9 0 1 1-3.7 0v-.1a1.5 1.5 0 0 0-2.6-1l-.1.1a1.9 1.9 0 1 1-2.6-2.6l.1-.1a1.5 1.5 0 0 0-1-2.5h-.2a1.9 1.9 0 0 1 0-3.7h.1a1.5 1.5 0 0 0 1-2.6l-.1-.1A1.9 1.9 0 1 1 7.7 4.6l.1.1a1.5 1.5 0 0 0 1.7.3h.1a1.5 1.5 0 0 0 .9-1.4v-.2a1.9 1.9 0 1 1 3.7 0v.1a1.5 1.5 0 0 0 2.5 1l.1-.1a1.9 1.9 0 1 1 2.6 2.6l-.1.1a1.5 1.5 0 0 0-.3 1.7v.1a1.5 1.5 0 0 0 1.4.9h.2a1.9 1.9 0 1 1 0 3.7h-.1a1.5 1.5 0 0 0-1.4.9Z" />
  </>,
  car: <>
    <Path d="M3 15.6v-2.2c0-.6.3-1.2.8-1.5l1.4-.9 1.6-3.4A2.4 2.4 0 0 1 9 6.2h6a2.4 2.4 0 0 1 2.2 1.4l1.6 3.4 1.4.9c.5.3.8.9.8 1.5v2.2a1 1 0 0 1-1 1h-1" />
    <Path d="M6 16.6H4M20 16.6h-2M5.2 11h13.6" />
    <Circle cx="7.6" cy="16.8" r="1.8" />
    <Circle cx="16.4" cy="16.8" r="1.8" />
  </>,
  moon: <Path d="M20 14.2A8.4 8.4 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" />,
  key: <>
    <Circle cx="7.2" cy="16.8" r="4" />
    <Path d="M10 14 19.5 4.5M15.6 8.4l2.6 2.6M13 11l2.2 2.2" />
  </>,
  arrowRight: <Path d="M4.6 12h14.8M13.4 6l6 6-6 6" />,
  arrowLeft: <Path d="M19.4 12H4.6M10.6 6l-6 6 6 6" />,
  chevronRight: <Path d="M9.4 5.6 15.8 12l-6.4 6.4" />,
  close: <Path d="M6 6l12 12M18 6 6 18" />,
  check: <Path d="M4.8 12.6 9.6 17.4 19.2 6.6" />,
  pin: <>
    <Path d="M18.6 10.2c0 4.8-6.6 10.4-6.6 10.4S5.4 15 5.4 10.2a6.6 6.6 0 0 1 13.2 0Z" />
    <Circle cx="12" cy="10.2" r="2.4" />
  </>,
  navigation: <Path d="M20.4 3.6 3.6 10.5l7.3 2.6 2.6 7.3Z" />,
  clock: <>
    <Circle cx="12" cy="12" r="8.4" />
    <Path d="M12 7.2V12l3.4 2" />
  </>,
  calendar: <>
    <Rect x="3.6" y="5.4" width="16.8" height="15" rx="2.6" />
    <Path d="M3.6 10.2h16.8M8.4 3.6v3.4M15.6 3.6v3.4" />
  </>,
  shield: <>
    <Path d="M12 3.2 5.2 6v5.4c0 4.3 2.9 8.3 6.8 9.4 3.9-1.1 6.8-5.1 6.8-9.4V6Z" />
    <Path d="M9.4 12.2l1.9 1.9 3.5-3.9" />
  </>,
  mic: <>
    <Rect x="9.2" y="3.2" width="5.6" height="10.4" rx="2.8" />
    <Path d="M5.8 11.4a6.2 6.2 0 0 0 12.4 0M12 17.6v3.2" />
  </>,
  wave: <Path d="M3.4 12h2.2M8.2 7.4v9.2M12 4.4v15.2M15.8 8.6v6.8M19.6 10.8v2.4" />,
  bell: <>
    <Path d="M18 9.6a6 6 0 1 0-12 0c0 5-2.2 6.4-2.2 6.4h16.4S18 14.6 18 9.6Z" />
    <Path d="M13.8 19.6a2 2 0 0 1-3.6 0" />
  </>,
  star: <Path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8Z" />,
  phone: <Path d="M20.4 16.9v2.4a1.6 1.6 0 0 1-1.8 1.6 15.8 15.8 0 0 1-6.9-2.5 15.6 15.6 0 0 1-4.8-4.8A15.8 15.8 0 0 1 4.4 6.6 1.6 1.6 0 0 1 6 4.8h2.4a1.6 1.6 0 0 1 1.6 1.4c.1.8.3 1.6.6 2.3a1.6 1.6 0 0 1-.4 1.7l-1 1a12.8 12.8 0 0 0 4.8 4.8l1-1a1.6 1.6 0 0 1 1.7-.4c.7.3 1.5.5 2.3.6a1.6 1.6 0 0 1 1.4 1.7Z" />,
  message: <Path d="M20.4 12.6a6.9 6.9 0 0 1-7.4 6.9 7.9 7.9 0 0 1-2.2-.3l-4.9 1.4 1.4-4.4a7 7 0 0 1-.9-3.5A6.9 6.9 0 0 1 13.4 5.7h.6a6.9 6.9 0 0 1 6.4 6.4Z" />,
  share: <>
    <Circle cx="17.4" cy="5.8" r="2.6" /><Circle cx="6.6" cy="12" r="2.6" /><Circle cx="17.4" cy="18.2" r="2.6" />
    <Path d="M8.9 10.7 15.1 7.1M8.9 13.3l6.2 3.6" />
  </>,
  plus: <Path d="M12 5.4v13.2M5.4 12h13.2" />,
  alert: <>
    <Path d="M10.7 4.2 2.9 17.4a1.5 1.5 0 0 0 1.3 2.3h15.6a1.5 1.5 0 0 0 1.3-2.3L13.3 4.2a1.5 1.5 0 0 0-2.6 0Z" />
    <Path d="M12 9.4v4M12 16.6h.01" />
  </>,
  user: <>
    <Circle cx="12" cy="8.2" r="3.8" />
    <Path d="M4.8 20.4a7.2 7.2 0 0 1 14.4 0" />
  </>,
  card: <>
    <Rect x="2.8" y="5.6" width="18.4" height="12.8" rx="2.6" />
    <Path d="M2.8 10h18.4M6.6 14.4h3.2" />
  </>,
  music: <>
    <Path d="M9.4 18V5.6l10-1.8V16" />
    <Circle cx="6.8" cy="18" r="2.6" /><Circle cx="16.8" cy="16" r="2.6" />
  </>,
  sun: <>
    <Circle cx="12" cy="12" r="4.2" />
    <Path d="M12 2.6v2.2M12 19.2v2.2M4.4 12H2.2M21.8 12h-2.2M6.6 6.6 5 5M19 19l-1.6-1.6M6.6 17.4 5 19M19 5l-1.6 1.6" />
  </>,
  tshirt: <Path d="M8.4 3.6 4 6.4l1.8 3.4 2-1.1V20.4h8.4V8.7l2 1.1L20 6.4l-4.4-2.8a3.6 3.6 0 0 1-7.2 0Z" />,
};

export function Icon({ name, size = 24, color = '#F5F1E8', strokeWidth = 1.75 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </Svg>
  );
}

/** Raw path data, so the same icons can be rendered outside React Native. */
export const ICON_SOURCE = PATHS;
