// No instant approvals — every chauffeur is met in person or on video.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { space } from '../../theme/tokens.ts';
import {
  Button, Card, Header, Row, Screen, Stack, Text, useTheme,
} from '../../components/index.ts';

const DAYS = [['6', 'Mon'], ['7', 'Tue'], ['8', 'Wed'], ['9', 'Thu'], ['12', 'Sun']];
const TIMES = ['10:00', '12:30', '16:00'];

export function MeetingScreen({ onBack, onConfirm }: { onBack: () => void; onConfirm: () => void }) {
  const { c } = useTheme();
  const [day, setDay] = useState('7');
  const [time, setTime] = useState('12:30');
  const [inPerson, setInPerson] = useState(true);

  return (
    <Screen footer={
      <>
        <Button label={`Confirm — ${day} July, ${time}`} size="lg" onPress={onConfirm} />
        <Text role="caption" tone="tertiary" center>
          You'll hear back within 24 hours of the meeting.
        </Text>
      </>
    }>
      <Header onBack={onBack} title="Meet us before you drive."
        subtitle="Every chauffeur is interviewed. We check the car, the documents — and the temperament." />

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">July 2026</Text>
        <Row gap={space[2]}>
          {DAYS.map(([d, n]) => {
            const on = day === d;
            return (
              <Pressable key={d} style={{ flex: 1 }} onPress={() => setDay(d)}
                accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Card style={{ borderColor: on ? c.accent : c.border,
                  backgroundColor: on ? c.accentSoft : c.surface }} padded={false}>
                  <View style={{ paddingVertical: space[3], alignItems: 'center' }}>
                    <Text role="body" mono weight="medium">{d}</Text>
                    <Text role="micro" upper tone="secondary" style={{ marginTop: space[1] }}>{n}</Text>
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </Row>
      </Stack>

      <Row gap={space[2]}>
        {TIMES.map(t => {
          const on = time === t;
          return (
            <Pressable key={t} style={{ flex: 1 }} onPress={() => setTime(t)}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Card style={{ borderColor: on ? c.accent : c.border,
                backgroundColor: on ? c.accentSoft : c.surface }} padded={false}>
                <View style={{ paddingVertical: space[3], alignItems: 'center' }}>
                  <Text role="callout" mono style={{ color: on ? c.accent : c.textSecondary }}>{t}</Text>
                </View>
              </Card>
            </Pressable>
          );
        })}
      </Row>

      <Card>
        <Row gap={space[3]}>
          <View style={{ flex: 1 }}>
            <Text role="body" weight="medium">In person — Abdali office</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              Switch off for a video meeting
            </Text>
          </View>
          <Pressable onPress={() => setInPerson(v => !v)} accessibilityRole="switch"
            accessibilityState={{ checked: inPerson }}
            style={{
              width: 48, height: 28, borderRadius: 14, padding: 3,
              backgroundColor: inPerson ? c.positiveSoft : c.surfaceAlt,
              borderWidth: 1, borderColor: inPerson ? c.positive : c.border,
              alignItems: inPerson ? 'flex-end' : 'flex-start',
            }}>
            <View style={{ width: 20, height: 20, borderRadius: 10,
              backgroundColor: inPerson ? c.positive : c.textTertiary }} />
          </Pressable>
        </Row>
      </Card>
    </Screen>
  );
}
