// Where the rides are.
//
// The engine has computed this since July — hot, busy and quiet cells with a
// "drive here" suggestion — and until now the chauffeur had no way to see it.
// One screen against code that already runs.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { radius, space } from '../../theme/tokens.ts';
import { Icon } from '../../theme/icons.tsx';
import {
  Badge, Button, Card, Divider, Header, Row, Screen, Stack, Stat, Text, useTheme,
} from '../../components/index.ts';

type Heat = 'hot' | 'busy' | 'quiet';

interface Zone {
  name: string;
  heat: Heat;
  /** Ride requests per online chauffeur — the number the colour encodes. */
  ratio: number;
  waiting: number;
  chauffeurs: number;
  driveMin: number;
  surge: number;
}

const ZONES: Zone[] = [
  { name: 'Abdali · The Boulevard', heat: 'hot', ratio: 3.4, waiting: 17, chauffeurs: 5, driveMin: 6, surge: 1.5 },
  { name: 'Rainbow St · Jabal Amman', heat: 'hot', ratio: 2.6, waiting: 13, chauffeurs: 5, driveMin: 11, surge: 1.2 },
  { name: 'Sweifieh', heat: 'busy', ratio: 1.4, waiting: 8, chauffeurs: 6, driveMin: 4, surge: 1.0 },
  { name: 'Abdoun', heat: 'busy', ratio: 1.2, waiting: 6, chauffeurs: 5, driveMin: 2, surge: 1.0 },
  { name: 'Khalda · Tla al-Ali', heat: 'quiet', ratio: 0.4, waiting: 2, chauffeurs: 5, driveMin: 9, surge: 1.0 },
  { name: 'QAIA airport queue', heat: 'quiet', ratio: 0.3, waiting: 3, chauffeurs: 11, driveMin: 34, surge: 1.0 },
];

export function HeatmapScreen({ onBack }: { onBack: () => void }) {
  const { c } = useTheme();
  const [picked, setPicked] = useState<string | null>(null);

  const hue = (h: Heat) => (h === 'hot' ? c.danger : h === 'busy' ? c.accent : c.textTertiary);
  const soft = (h: Heat) => (h === 'hot' ? c.dangerSoft : h === 'busy' ? c.accentSoft : c.surfaceAlt);

  // The suggestion is the best trade of demand against how far he has to drive
  // to reach it — not simply the hottest cell on the map.
  const best = [...ZONES].sort(
    (a, b) => (b.ratio - b.driveMin / 12) - (a.ratio - a.driveMin / 12),
  )[0];

  return (
    <Screen>
      <Header onBack={onBack} title="Where the rides are."
        subtitle="Updated every minute from live requests. Nothing here is a promise — it is where people are asking right now." />

      <Row gap={space[3]}>
        <Stat value={String(ZONES.filter(z => z.heat === 'hot').length)} label="Hot zones" tone="danger" />
        <Stat value={String(ZONES.reduce((n, z) => n + z.waiting, 0))} label="Riders waiting" />
        <Stat value="1.5×" label="Best surge" tone="accent" />
      </Row>

      <Card style={{ borderColor: c.accent, backgroundColor: c.accentSoft }}>
        <Row gap={space[3]}>
          <View style={{
            width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.background + '55',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name="navigation" size={22} color={c.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text role="micro" upper weight="semibold" tone="accent">Worth the drive</Text>
            <Text role="body" weight="medium" style={{ marginTop: space[1] }}>{best.name}</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              {best.waiting} waiting · {best.chauffeurs} chauffeurs there · {best.driveMin} min from you
            </Text>
          </View>
        </Row>
        <Button label={`Drive to ${best.name.split(' · ')[0]}`} icon="navigation"
          style={{ marginTop: space[4] }} onPress={() => setPicked(best.name)} />
      </Card>

      <Stack gap={space[3]}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text role="micro" upper tone="secondary">Every zone</Text>
          <Text role="micro" upper mono tone="tertiary">riders per chauffeur</Text>
        </Row>

        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            {ZONES.map((z, i) => (
              <View key={z.name}>
                <Pressable onPress={() => setPicked(z.name === picked ? null : z.name)}
                  accessibilityRole="button"
                  accessibilityLabel={`${z.name}, ${z.waiting} riders waiting`}
                  style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                  <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
                    <View style={{
                      width: 34, height: 34, borderRadius: radius.sm, backgroundColor: soft(z.heat),
                      alignItems: 'center', justifyContent: 'center',
                    }}>
                      <Icon name="pin" size={16} color={hue(z.heat)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text role="callout" weight={z.heat === 'hot' ? 'medium' : 'regular'}>{z.name}</Text>
                      <Text role="caption" tone="tertiary" style={{ marginTop: 2 }}>
                        {z.waiting} waiting · {z.driveMin} min away
                        {z.surge > 1 ? ` · ${z.surge}× surge` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: space[1] }}>
                      <Text role="callout" mono style={{ color: hue(z.heat) }}>
                        {z.ratio.toFixed(1)}
                      </Text>
                      {/* the bar is the same number, so the eye can sort without reading */}
                      <View style={{
                        width: 46, height: 4, borderRadius: 2,
                        backgroundColor: c.border, overflow: 'hidden',
                      }}>
                        <View style={{
                          width: `${Math.min(100, (z.ratio / 3.4) * 100)}%`,
                          height: '100%', backgroundColor: hue(z.heat),
                        }} />
                      </View>
                    </View>
                  </Row>
                </Pressable>
                {picked === z.name ? (
                  <View style={{ paddingBottom: space[4] }}>
                    <Button label={`Navigate to ${z.name.split(' · ')[0]}`}
                      intent="secondary" icon="navigation"
                      onPress={() => setPicked(null)} />
                  </View>
                ) : null}
                {i < ZONES.length - 1 ? <Divider /> : null}
              </View>
            ))}
          </View>
        </Card>
      </Stack>

      <Row gap={space[4]}>
        <Legend color={c.danger} label="hot" />
        <Legend color={c.accent} label="busy" />
        <Legend color={c.textTertiary} label="quiet" />
      </Row>

      <Text role="caption" tone="tertiary" center>
        Surge is capped at 2× by house rule, and never applies to night drives or your-car bookings.
      </Text>
    </Screen>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Row gap={space[2]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text role="micro" upper tone="tertiary">{label}</Text>
    </Row>
  );
}
