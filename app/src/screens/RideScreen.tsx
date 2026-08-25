// The silent ride — the screen the whole product exists for.
//
// One number owns it: how long the silence has held. Below that, the monitor
// in plain language, and the requests — grouped, and multi-select, because
// "warmer AND music down AND one stop" is one thought, not three errands.

import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GUTTER, radius, space, TOUCH_MIN } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import { Badge, Button, Card, Divider, Row, Stack, Text, useTheme } from '../components/index.ts';

interface Props {
  from: string;
  to: string;
  minutesLeft: number;
  silenceHeld: string;
  playlist?: string | null;
  speechEvents: number;
  riderMaySpeak: boolean;
  onRequest: (labels: string[]) => void;
  onEmergency: () => void;
  onArrive?: () => void;
}

const GROUPS: Array<{ group: string; items: Array<{ icon: IconName; label: string }> }> = [
  {
    group: 'Comfort',
    items: [
      { icon: 'sun', label: 'Warmer' },
      { icon: 'wave', label: 'Cooler' },
      { icon: 'wave', label: 'Fan down' },
      { icon: 'car', label: 'Windows up' },
    ],
  },
  {
    group: 'Music',
    items: [
      { icon: 'music', label: 'Music down' },
      { icon: 'music', label: 'Music up' },
      { icon: 'music', label: 'Next track' },
      { icon: 'close', label: 'No music' },
    ],
  },
  {
    group: 'Route',
    items: [
      { icon: 'navigation', label: 'Add a stop' },
      { icon: 'navigation', label: 'Fastest road' },
      { icon: 'pin', label: 'Pull over safely' },
    ],
  },
  {
    group: 'Pace',
    items: [
      { icon: 'clock', label: 'No rush' },
      { icon: 'arrowRight', label: 'A bit quicker' },
    ],
  },
];

export function RideScreen(p: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<string[]>([]);

  const toggle = (label: string) =>
    setPicked(v => (v.includes(label) ? v.filter(x => x !== label) : [...v, label]));

  const send = () => {
    p.onRequest(picked);
    setSent(v => [...picked.filter(x => !v.includes(x)), ...v]);
    setPicked([]);
  };

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={{
        paddingHorizontal: GUTTER,
        paddingTop: insets.top + space[4],
        paddingBottom: insets.bottom + space[8],
        gap: space[6],
      }}
      showsVerticalScrollIndicator={false}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Text role="callout" tone="secondary">{p.from}</Text>
        <Badge label={`${p.minutesLeft} min left`} tone="info" />
        <Text role="callout" tone="secondary">{p.to}</Text>
      </Row>

      {/* The hero. Mono, tabular, unmissable — and honest about what it is. */}
      <View style={{ alignItems: 'center', paddingVertical: space[6] }}>
        <Row gap={space[2]}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.positive }} />
          <Text role="micro" upper weight="semibold" style={{ color: c.positive }}>
            Silence held
          </Text>
        </Row>
        <Text role="display" mono weight="medium"
          style={{ fontSize: 56, lineHeight: 62, marginTop: space[3] }}>
          {p.silenceHeld}
        </Text>
        <Text role="caption" tone="tertiary" center style={{ marginTop: space[3] }}>
          analysed on this phone · never recorded · never uploaded
        </Text>
      </View>

      {/* What the detector is doing, in plain language. */}
      <Card padded={false}>
        <View style={{ paddingHorizontal: space[4] }}>
          <MonitorRow icon="shield" tone={c.positive}
            title="Privacy lock" value="0 B uploaded" />
          <Divider />
          <MonitorRow icon="mic" tone={c.positive}
            title="Chauffeur voice" value={`${p.speechEvents} events`} />
          {p.playlist ? (<>
            <Divider />
            <MonitorRow icon="music" tone={c.accent} title={p.playlist} value="Track 4" />
          </>) : null}
          {p.riderMaySpeak ? (<>
            <Divider />
            <MonitorRow icon="message" tone={c.info}
              title="You may speak first" value="reply window 30s" last />
          </>) : null}
        </View>
      </Card>

      {/* Ask without a word — pick as many as you mean. */}
      <Stack gap={space[4]}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text role="micro" upper tone="secondary">Ask without a word</Text>
          <Text role="micro" upper mono tone="tertiary">silent · instant</Text>
        </Row>

        {GROUPS.map(g => (
          <Stack key={g.group} gap={space[2]}>
            <Text role="micro" upper tone="tertiary">{g.group}</Text>
            <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
              {g.items.map(item => {
                const on = picked.includes(item.label);
                const already = sent.includes(item.label);
                return (
                  <Pressable key={item.label} onPress={() => toggle(item.label)}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                    style={{
                      flexDirection: 'row', alignItems: 'center', gap: space[2],
                      minHeight: TOUCH_MIN - 8,
                      paddingHorizontal: space[3], borderRadius: radius.pill,
                      borderWidth: 1,
                      borderColor: on ? c.accent : already ? c.positive + '55' : c.border,
                      backgroundColor: on ? c.accentSoft : already ? c.positiveSoft : 'transparent',
                    }}>
                    <Icon name={on ? 'check' : item.icon} size={15}
                      color={on ? c.accent : already ? c.positive : c.textTertiary} />
                    <Text role="callout"
                      style={{ color: on ? c.accent : already ? c.positive : c.textPrimary }}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </Row>
          </Stack>
        ))}

        {picked.length > 0 ? (
          <Button
            label={picked.length === 1 ? `Send "${picked[0]}"` : `Send ${picked.length} requests`}
            icon="message" onPress={send} />
        ) : (
          <Text role="caption" tone="tertiary">
            Pick as many as you like — they arrive on your chauffeur's screen as text,
            together, and none of them breaks your streak.
          </Text>
        )}

        {sent.length > 0 ? (
          <Card padded={false}>
            <View style={{ paddingHorizontal: space[4] }}>
              {sent.map((s, i) => (
                <Row key={s} gap={space[3]} style={{ paddingVertical: space[3] }}>
                  <Icon name="check" size={16} color={c.positive} />
                  <Text role="callout" style={{ flex: 1 }}>{s}</Text>
                  <Text role="micro" upper mono tone="tertiary">
                    {i === 0 ? 'sent' : 'done'}
                  </Text>
                </Row>
              ))}
            </View>
          </Card>
        ) : null}
      </Stack>

      {p.onArrive ? (
        <Button label="Arrived — see the silence report" intent="secondary"
          icon="check" onPress={p.onArrive} />
      ) : null}

      <Button label="Emergency — unmute the cabin" intent="danger"
        icon="alert" onPress={p.onEmergency} />
    </ScrollView>
  );
}

function MonitorRow({ icon, title, value, tone, last }: {
  icon: IconName; title: string; value: string; tone: string; last?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
      <View style={{
        width: 32, height: 32, borderRadius: radius.sm,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: tone + '22',
      }}>
        <Icon name={icon} size={16} color={tone} />
      </View>
      <Text role="callout" style={{ flex: 1 }}>{title}</Text>
      <Text role="caption" mono tone="secondary">{value}</Text>
    </Row>
  );
}
