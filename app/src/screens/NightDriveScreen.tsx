// Night drive — a fixed-price joyride. Drop-off optional, chat allowed.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Button, Card, Chip, Field, Header, Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';

const DURATIONS = [
  { key: '30', mins: '30', price: 'JD 7' },
  { key: '60', mins: '60', price: 'JD 12' },
  { key: '120', mins: '120', price: 'JD 21' },
];
const ROUTES = ['The Boulevard loop', 'Rainbow Street', 'Rooftop circuit', 'Surprise me'];

export function NightDriveScreen({ onBack, onStart }: { onBack: () => void; onStart: () => void }) {
  const { c } = useTheme();
  const [dur, setDur] = useState('60');
  const [route, setRoute] = useState(ROUTES[0]);
  const [chat, setChat] = useState(true);
  const [open, setOpen] = useState(true);

  return (
    <Screen footer={<Button label="Start tonight's drive" size="lg" onPress={onStart} />}>
      <Header onBack={onBack} title="No destination. Just the city."
        subtitle="A fixed price, your soundtrack, and streets at night." />

      <Field label="Pickup" value="Rainbow Street" icon="pin" />
      <Field label="Drop-off — optional"
        value={open ? 'Open — wander freely, end where you started' : ''}
        placeholder="End somewhere? Type it here" editable={!open} icon="navigation" />
      <Chip label="Open ride — loop the city" tone="info" selected={open} onPress={() => setOpen(o => !o)} />

      <Row gap={space[3]}>
        {DURATIONS.map(d => {
          const on = dur === d.key;
          return (
            <Pressable key={d.key} style={{ flex: 1 }} onPress={() => setDur(d.key)}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Card style={{ borderColor: on ? c.modeNight : c.border,
                backgroundColor: on ? c.modeNightSoft : c.surface }}>
                <Text role="title" mono center weight="medium">{d.mins}</Text>
                <Text role="micro" upper tone="secondary" center style={{ marginTop: space[1] }}>minutes</Text>
                <Text role="callout" mono center tone="accent" style={{ marginTop: space[2] }}>{d.price}</Text>
              </Card>
            </Pressable>
          );
        })}
      </Row>

      <Card>
        <Row gap={space[3]}>
          <View style={{ flex: 1 }}>
            <Text role="body" weight="medium">Chat with the chauffeur</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              Off, and night-drive rules become silent-ride rules
            </Text>
          </View>
          <Pressable onPress={() => setChat(v => !v)} accessibilityRole="switch"
            accessibilityState={{ checked: chat }}
            style={{
              width: 48, height: 28, borderRadius: 14, padding: 3,
              backgroundColor: chat ? c.positiveSoft : c.surfaceAlt,
              borderWidth: 1, borderColor: chat ? c.positive : c.border,
              alignItems: chat ? 'flex-end' : 'flex-start',
            }}>
            <View style={{
              width: 20, height: 20, borderRadius: 10,
              backgroundColor: chat ? c.positive : c.textTertiary,
            }} />
          </Pressable>
        </Row>
      </Card>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Tonight's routes</Text>
        <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
          {ROUTES.map(r => (
            <Chip key={r} label={r} selected={route === r} onPress={() => setRoute(r)} />
          ))}
        </Row>
      </Stack>
    </Screen>
  );
}
