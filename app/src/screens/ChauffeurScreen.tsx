// Your car, our chauffeur. Hourly, and the verification block matters more
// than the price here — you are handing over your own keys.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Button, Card, Chip, Field, Header, KeyValue, Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';

const HOURS = [
  { key: '1', label: '1', unit: 'hour', price: 'JD 6' },
  { key: '2', label: '2', unit: 'hours', price: 'JD 10' },
  { key: 'half', label: '½', unit: 'day', price: 'JD 22' },
];

export function ChauffeurScreen({ onBack, onFind }: { onBack: () => void; onFind: () => void }) {
  const { c } = useTheme();
  const [dur, setDur] = useState('2');
  const [silent, setSilent] = useState(true);
  const [open, setOpen] = useState(false);

  return (
    <Screen footer={<Button label="Find my chauffeur" size="lg" onPress={onFind} />}>
      <Header onBack={onBack} title="Long day? Hand over the keys."
        subtitle="A vetted chauffeur drives your own car, then hands the keys back." />

      <Field label="Pickup — where's your car?" value="Home — Khalda" icon="pin" />
      <Field label="Drop-off — optional" value={open ? 'Open — errands, by the hour' : ''}
        placeholder="A destination — or keep it open" editable={!open} icon="navigation" />
      <Chip label="Open booking — errands around town" tone="info"
        selected={open} onPress={() => setOpen(o => !o)} />

      <Row gap={space[3]}>
        {HOURS.map(h => {
          const on = dur === h.key;
          return (
            <Pressable key={h.key} style={{ flex: 1 }} onPress={() => setDur(h.key)}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Card style={{ borderColor: on ? c.modeChauffeur : c.border,
                backgroundColor: on ? c.modeChauffeurSoft : c.surface }}>
                <Text role="title" mono center weight="medium">{h.label}</Text>
                <Text role="micro" upper tone="secondary" center style={{ marginTop: space[1] }}>{h.unit}</Text>
                <Text role="callout" mono center tone="accent" style={{ marginTop: space[2] }}>{h.price}</Text>
              </Card>
            </Pressable>
          );
        })}
      </Row>

      <Card>
        <Row gap={space[3]}>
          <View style={{ flex: 1 }}>
            <Text role="body" weight="medium">Silent mode</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              Same monitoring as a Silent Ride — optional here
            </Text>
          </View>
          <Pressable onPress={() => setSilent(v => !v)} accessibilityRole="switch"
            accessibilityState={{ checked: silent }}
            style={{
              width: 48, height: 28, borderRadius: 14, padding: 3,
              backgroundColor: silent ? c.positiveSoft : c.surfaceAlt,
              borderWidth: 1, borderColor: silent ? c.positive : c.border,
              alignItems: silent ? 'flex-end' : 'flex-start',
            }}>
            <View style={{
              width: 20, height: 20, borderRadius: 10,
              backgroundColor: silent ? c.positive : c.textTertiary,
            }} />
          </Pressable>
        </Row>
      </Card>

      <Card>
        <Text role="micro" upper tone="secondary" style={{ marginBottom: space[2] }}>
          Before your chauffeur arrives
        </Text>
        <KeyValue label="Car insurance on file" value="VERIFIED" tone="positive" />
        <KeyValue label="Chauffeur licence class" value="CHECKED" tone="positive" />
        <KeyValue label="Trip fully GPS-logged" value="ALWAYS" tone="accent" />
      </Card>
    </Screen>
  );
}
