// Screen scaffolding + the few composite pieces the screens share:
// Screen (safe-area aware), Header, SegmentedControl, Sheet, MapCanvas, Toast.

import React from 'react';
import { Modal, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GUTTER, elevation, layout, radius, space, TOUCH_MIN } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import { useTheme } from './Theme.tsx';
import { Text } from './Text.tsx';

/** Every screen starts here — handles the notch, the gutter and the scroll. */
export function Screen({ children, scroll = true, padded = true, footer }: {
  children: React.ReactNode; scroll?: boolean; padded?: boolean; footer?: React.ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const pad = {
    paddingHorizontal: padded ? GUTTER : 0,
    paddingTop: insets.top + space[3],
    paddingBottom: footer ? space[4] : insets.bottom + space[8],
    gap: space[5],
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {scroll
        ? <ScrollView contentContainerStyle={pad} showsVerticalScrollIndicator={false}>{children}</ScrollView>
        : <View style={[{ flex: 1 }, pad]}>{children}</View>}
      {footer ? (
        <View style={{
          paddingHorizontal: GUTTER,
          paddingTop: space[3],
          paddingBottom: insets.bottom + space[3],
          borderTopWidth: 1, borderTopColor: c.divider,
          backgroundColor: c.background,
          gap: space[2],
        }}>{footer}</View>
      ) : null}
    </View>
  );
}

export function Header({ title, subtitle, onBack, right }: {
  title?: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      {(onBack || right) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH_MIN }}>
          {onBack ? (
            <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back"
              hitSlop={12} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
              <Icon name="arrowLeft" size={22} color={c.textSecondary} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }} />
          {right}
        </View>
      ) : null}
      {title ? <Text role="title" display>{title}</Text> : null}
      {subtitle ? <Text role="callout" tone="secondary">{subtitle}</Text> : null}
    </View>
  );
}

/** Two-or-three way switch. Used for sign-in/up and hero variants. */
export function SegmentedControl({ options, value, onChange }: {
  options: Array<{ key: string; label: string }>; value: string; onChange: (k: string) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={{
      flexDirection: 'row', gap: space[1], padding: space[1],
      backgroundColor: c.surface, borderRadius: radius.md,
      borderWidth: 1, borderColor: c.border,
    }}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} onPress={() => onChange(o.key)}
            accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{
              flex: 1, minHeight: TOUCH_MIN - 8, alignItems: 'center', justifyContent: 'center',
              borderRadius: radius.sm, backgroundColor: on ? c.accentSoft : 'transparent',
            }}>
            <Text role="callout" weight={on ? 'semibold' : 'regular'}
              style={{ color: on ? c.accent : c.textSecondary }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Bottom sheet that sits over a map. Peeks, then expands. */
export function Sheet({ children, expanded, onToggle, hint }: {
  children: React.ReactNode; expanded: boolean; onToggle: () => void; hint: string;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{
      position: 'absolute', left: 0, right: 0, bottom: 0,
      backgroundColor: c.backgroundElevated,
      borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
      borderTopWidth: 1, borderColor: c.border,
      paddingHorizontal: GUTTER,
      paddingBottom: insets.bottom + space[4],
      maxHeight: expanded ? '82%' : layout.sheetPeek,
      ...elevation.overlay,
    }}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={hint}
        style={{ alignItems: 'center', paddingVertical: space[3], gap: space[2] }}>
        <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.border }} />
        <Text role="micro" upper tone="tertiary">{hint}</Text>
      </Pressable>
      {expanded
        ? <ScrollView showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: space[4], paddingBottom: space[4] }}>{children}</ScrollView>
        : null}
    </View>
  );
}

/* ── the map ─────────────────────────────────────────────────────────────
 *
 * Stylised, but geometrically honest: the route and the car marker are drawn
 * from ONE set of curves, so the car actually travels the road instead of
 * floating across the chord of it. Google Maps replaces the rendering in the
 * dev build — these props are already the ones MapView needs.
 */

type Seg = readonly [number, number, number, number, number, number, number, number];

/** Chauffeur's leg: wherever he is now → your pickup. */
const APPROACH: Seg[] = [
  [332, 512, 300, 450, 262, 440, 224, 424],
  [224, 424, 182, 406, 142, 396, 118, 362],
];
/** Your leg: pickup → destination. */
const TRIP: Seg[] = [
  [118, 362, 148, 308, 156, 270, 196, 228],
  [196, 228, 236, 186, 268, 152, 288, 74],
];

const PICKUP = { x: 118, y: 362 };
const DEST = { x: 288, y: 74 };

function cubic(s: Seg, t: number) {
  const [x0, y0, ax, ay, bx, by, x1, y1] = s;
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
  return { x: a * x0 + b * ax + cc * bx + d * x1, y: a * y0 + b * ay + cc * by + d * y1 };
}

function samples(segs: Seg[], n = 72) {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= n; i++) {
    const g = Math.min((i / n) * segs.length, segs.length - 1e-6);
    const si = Math.floor(g);
    pts.push(cubic(segs[si], g - si));
  }
  return pts;
}

const poly = (pts: Array<{ x: number; y: number }>) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

const APPROACH_PTS = samples(APPROACH);
const TRIP_PTS = samples(TRIP);

export interface MapCanvasProps {
  style?: ViewStyle;
  /** Draw the pickup → destination leg. */
  trip?: boolean;
  /** The chauffeur coming to you. 0 = just accepted, 1 = at your door. */
  approach?: number | null;
  /** On the ride: how far along the trip you are. */
  travelled?: number | null;
  pins?: Array<{ x: number; y: number; label: string }>;
}

export function MapCanvas({ style, trip = true, approach = null, travelled = null, pins = [] }: MapCanvasProps) {
  const { c } = useTheme();

  // While the chauffeur is still coming, your own leg is context, not the point.
  const tripIsContext = approach != null;
  const at = (pts: typeof TRIP_PTS, p: number) =>
    pts[Math.max(0, Math.min(pts.length - 1, Math.round(p * (pts.length - 1))))];

  const car = approach != null ? at(APPROACH_PTS, approach)
    : travelled != null ? at(TRIP_PTS, travelled) : null;
  const carPrev = approach != null ? at(APPROACH_PTS, Math.max(0, approach - 0.04))
    : travelled != null ? at(TRIP_PTS, Math.max(0, travelled - 0.04)) : null;
  const heading = car && carPrev
    ? (Math.atan2(car.y - carPrev.y, car.x - carPrev.x) * 180) / Math.PI : 0;

  const cut = (pts: typeof TRIP_PTS, p: number) =>
    Math.max(1, Math.min(pts.length, Math.round(p * (pts.length - 1)) + 1));

  return (
    <View style={[{ backgroundColor: c.mapBase, overflow: 'hidden' }, style]}>
      <Svg width="100%" height="100%" viewBox="0 0 390 700" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="route" x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor={c.accent} />
            <Stop offset="1" stopColor={c.info} />
          </LinearGradient>
        </Defs>

        {/* the city underneath */}
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
          <Path key={`h${i}`} d={`M-20 ${i * 96 + 40} H410`} stroke={c.mapGrid} strokeWidth={1} />
        ))}
        {[0, 1, 2, 3, 4].map(i => (
          <Path key={`v${i}`} d={`M${i * 96 + 30} -20 V720`} stroke={c.mapGrid} strokeWidth={1} />
        ))}
        <Path d="M-20 404 C 90 354 160 444 260 384 S 400 284 430 314"
          stroke={c.mapGrid} strokeWidth={14} fill="none" />
        <Path d="M120 700 C 140 470 110 250 190 10"
          stroke={c.mapGrid} strokeWidth={11} fill="none" />

        {/* your leg */}
        {trip ? (
          <>
            <Path d={poly(TRIP_PTS)} fill="none" strokeLinecap="round"
              stroke={tripIsContext ? c.mapGrid : 'url(#route)'}
              strokeWidth={tripIsContext ? 4 : 3.5}
              strokeDasharray={tripIsContext ? undefined : '6 7'} />
            {travelled != null ? (
              <Path d={poly(TRIP_PTS.slice(0, cut(TRIP_PTS, travelled)))} fill="none"
                stroke="url(#route)" strokeWidth={4} strokeLinecap="round" />
            ) : null}
          </>
        ) : null}

        {/* the chauffeur's leg — solid for the road he still has to drive */}
        {approach != null ? (
          <>
            <Path d={poly(APPROACH_PTS)} fill="none" stroke={c.mapGrid} strokeWidth={4} strokeLinecap="round" />
            <Path d={poly(APPROACH_PTS.slice(cut(APPROACH_PTS, approach) - 1))} fill="none"
              stroke={c.accent} strokeWidth={4} strokeLinecap="round" />
          </>
        ) : null}

        {/* pickup and destination */}
        <Circle cx={PICKUP.x} cy={PICKUP.y} r={11} fill={c.accent} opacity={0.16} />
        <Circle cx={PICKUP.x} cy={PICKUP.y} r={6} fill={c.accent} />
        {trip ? (
          <>
            <Circle cx={DEST.x} cy={DEST.y} r={11} fill={c.info} opacity={0.14} />
            <Circle cx={DEST.x} cy={DEST.y} r={6.5} fill="none" stroke={c.info} strokeWidth={3} />
          </>
        ) : null}

        {/* the car */}
        {car ? (
          <G>
            <Circle cx={car.x} cy={car.y} r={20} fill={c.accent} opacity={0.13} />
            <Circle cx={car.x} cy={car.y} r={11} fill={c.accent} />
            <G transform={`rotate(${heading.toFixed(1)} ${car.x.toFixed(1)} ${car.y.toFixed(1)})`}>
              <Path d={`M${car.x - 3.4} ${car.y - 4.4} L${car.x + 4.2} ${car.y} L${car.x - 3.4} ${car.y + 4.4}`}
                fill="none" stroke={c.textOnAccent} strokeWidth={2}
                strokeLinecap="round" strokeLinejoin="round" />
            </G>
          </G>
        ) : null}
      </Svg>

      {pins.map(p => (
        <View key={p.label} style={{
          position: 'absolute', left: `${p.x}%`, top: `${p.y}%`,
          backgroundColor: c.background + 'E6',
          borderWidth: 1, borderColor: c.borderStrong,
          borderRadius: radius.sm, paddingHorizontal: space[2], paddingVertical: space[1],
        }}>
          <Text role="micro" mono>{p.label}</Text>
        </View>
      ))}
    </View>
  );
}

export function Toast({ message, tone = 'positive', onHide }: {
  message: string | null; tone?: 'positive' | 'info' | 'danger' | 'accent'; onHide?: () => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  if (!message) return null;
  const color = { positive: c.positive, info: c.info, danger: c.danger, accent: c.accent }[tone];
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onHide}>
      <Pressable style={{ flex: 1 }} onPress={onHide}>
        <View style={{
          position: 'absolute', left: GUTTER, right: GUTTER, bottom: insets.bottom + space[8],
          flexDirection: 'row', alignItems: 'center', gap: space[3],
          backgroundColor: c.surfaceAlt, borderRadius: radius.md,
          borderWidth: 1, borderColor: c.border,
          paddingHorizontal: space[4], paddingVertical: space[4],
          ...elevation.overlay,
        }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
          <Text role="callout" style={{ flex: 1 }}>{message}</Text>
        </View>
      </Pressable>
    </Modal>
  );
}

/** Small labelled block used on receipts and detail panes. */
export function KeyValue({ label, value, tone, mono = true, strong }: {
  label: string; value: string; tone?: 'positive' | 'danger' | 'accent'; mono?: boolean; strong?: boolean;
}) {
  const { c, rtl } = useTheme();
  const color = tone ? { positive: c.positive, danger: c.danger, accent: c.accent }[tone] : undefined;
  return (
    <View style={{
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between', alignItems: 'center',
      paddingVertical: space[2] + 2, gap: space[4],
    }}>
      <Text role={strong ? 'body' : 'callout'} tone={strong ? 'primary' : 'secondary'}
        weight={strong ? 'semibold' : 'regular'}>{label}</Text>
      <Text role={strong ? 'heading' : 'callout'} mono={mono} weight={strong ? 'medium' : 'regular'}
        style={color ? { color } : undefined}>{value}</Text>
    </View>
  );
}

export function IconBadge({ name, tone = 'accent', size = 40 }: {
  name: IconName; tone?: 'accent' | 'positive' | 'info' | 'danger'; size?: number;
}) {
  const { c } = useTheme();
  const color = { accent: c.accent, positive: c.positive, info: c.info, danger: c.danger }[tone];
  const soft = { accent: c.accentSoft, positive: c.positiveSoft, info: c.infoSoft, danger: c.dangerSoft }[tone];
  return (
    <View style={{
      width: size, height: size, borderRadius: radius.md, backgroundColor: soft,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <Icon name={name} size={size * 0.5} color={color} />
    </View>
  );
}
