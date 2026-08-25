// The quiet ledger. Leads with the emotional number — words NOT spoken to you —
// then the month at a glance, then every ride, each one openable for the full
// silence report.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { radius, space } from '../theme/tokens.ts';
import { Icon } from '../theme/icons.tsx';
import {
  Badge, Card, Chip, Header, Row, Screen, Stack, Stat, Text, useTheme,
} from '../components/index.ts';
import { RIDES, type RideRecord } from '../lib/rides.ts';

const FILTERS = ['All', 'Silent', 'Night', 'Chauffeur'];
/** Silence rate per ride, oldest → newest. The shape of your month. */
const MONTH = [88, 100, 100, 93, 100, 100, 76, 100, 100, 100, 93, 100, 100, 100];

// Every headline number is derived, so the hero can never claim something the
// bars below it contradict.
const PERFECT = MONTH.filter(v => v === 100).length;
const NEAR = MONTH.filter(v => v >= 90 && v < 100).length;
const SPOKE = MONTH.filter(v => v < 90).length;
const RATE = Math.round(MONTH.reduce((a, b) => a + b, 0) / MONTH.length);
const STREAK = (() => {
  let n = 0;
  for (let i = MONTH.length - 1; i >= 0 && MONTH[i] === 100; i--) n++;
  return n;
})();

export function HistoryScreen({ onOpen }: { onOpen: (r: RideRecord) => void }) {
  const { c } = useTheme();
  const [filter, setFilter] = useState('All');
  const rides = filter === 'All' ? RIDES : RIDES.filter(r => r.mode === filter);

  return (
    <Screen>
      <Header title="Your quiet ledger." />

      <Card style={{ borderColor: c.positive + '44', backgroundColor: c.positiveSoft }}>
        <Row gap={space[3]} style={{ alignItems: 'flex-end' }}>
          <Text role="display" display style={{ fontSize: 48, lineHeight: 52 }}>{PERFECT}</Text>
          <View style={{ flex: 1, paddingBottom: space[1] }}>
            <Text role="body" weight="semibold">rides where nobody said a word</Text>
            <Text role="caption" tone="secondary">out of {MONTH.length} in July</Text>
          </View>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: space[4], marginBottom: space[2] }}>
          <Text role="micro" upper mono tone="secondary">Silence rate</Text>
          <Text role="micro" upper mono style={{ color: c.positive }}>
            {RATE}% · {STREAK}-ride streak
          </Text>
        </Row>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
          <View style={{ width: `${RATE}%`, height: '100%', backgroundColor: c.positive }} />
        </View>
      </Card>

      <Row gap={space[3]}>
        <Stat value={String(MONTH.length)} label="Rides" />
        <Stat value="84.60" label="JD spent" />
        <Stat value="4.9★" label="You gave" tone="accent" />
      </Row>

      {/* the month, ride by ride */}
      <Stack gap={space[3]}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text role="micro" upper tone="secondary">Every ride this month</Text>
          <Text role="micro" upper mono tone="tertiary">silence rate</Text>
        </Row>
        <Row gap={4} style={{ alignItems: 'flex-end', height: 56 }}>
          {MONTH.map((v, i) => (
            <View key={i} style={{
              flex: 1, height: `${v}%`, borderRadius: 2,
              backgroundColor: v === 100 ? c.positive : v >= 90 ? c.accent : c.danger,
              opacity: v === 100 ? 0.9 : 1,
            }} />
          ))}
        </Row>
        <Row gap={space[4]}>
          <Legend color={c.positive} label={`perfectly silent · ${PERFECT}`} />
          <Legend color={c.accent} label={`near · ${NEAR}`} />
          <Legend color={c.danger} label={`he spoke · ${SPOKE}`} />
        </Row>
      </Stack>

      <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
        {FILTERS.map(f => (
          <Chip key={f} label={f} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </Row>

      <Stack gap={space[3]}>
        {rides.map(r => (
          <Pressable key={r.id} onPress={() => onOpen(r)}
            accessibilityRole="button" accessibilityLabel={`${r.route}, ${r.verdict}`}
            style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
            <Card>
              <Row gap={space[3]}>
                <ModeBadge mode={r.mode} />
                <View style={{ flex: 1 }}>
                  <Text role="body">{r.route}</Text>
                  <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                    {r.when} · {r.tier}
                  </Text>
                  <Row gap={space[3]} style={{ marginTop: space[2] }}>
                    <Text role="micro" mono tone="tertiary">{r.id}</Text>
                    <Text role="micro" mono tone="tertiary">{r.km} · {r.minutes} min</Text>
                  </Row>
                </View>
                <View style={{ alignItems: 'flex-end', gap: space[2] }}>
                  <Badge label={r.verdict} tone={r.tone} />
                  <Text role="callout" mono>{r.price}</Text>
                  <Icon name="chevronRight" size={16} color={c.textTertiary} />
                </View>
              </Row>
            </Card>
          </Pressable>
        ))}
        {rides.length === 0 ? (
          <Text role="callout" tone="tertiary" center>No rides in this filter yet.</Text>
        ) : null}
      </Stack>

      <Text role="caption" tone="tertiary" center>
        Open any ride for its silence report — or to report a problem.
      </Text>
    </Screen>
  );
}

/** The service, as a colour you recognise before you read the row. */
function ModeBadge({ mode }: { mode: RideRecord['mode'] }) {
  const { c } = useTheme();
  const map = {
    Silent: { icon: 'car' as const, hue: c.modeSilent, soft: c.modeSilentSoft },
    Night: { icon: 'moon' as const, hue: c.modeNight, soft: c.modeNightSoft },
    Chauffeur: { icon: 'key' as const, hue: c.modeChauffeur, soft: c.modeChauffeurSoft },
  };
  const m = map[mode];
  return (
    <View style={{
      width: 40, height: 40, borderRadius: radius.md, backgroundColor: m.soft,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <Icon name={m.icon} size={20} color={m.hue} />
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Row gap={space[2]}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Text role="micro" upper tone="tertiary">{label}</Text>
    </Row>
  );
}
