// The receipt leads with the promise kept, then the money. Peak-end rule:
// the last thing you see should be the reason you chose this app.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Badge, Button, Card, Chip, Divider, Header, KeyValue, Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';

export function ReceiptScreen({ onDone }: { onDone: () => void }) {
  const { c } = useTheme();
  const [tip, setTip] = useState<string | null>(null);

  return (
    <Screen footer={<Button label="Book another" size="lg" onPress={onDone} />}>
      <Header title="A perfectly silent ride." subtitle="Ride complete · NT-1042" />

      <Card style={{ borderColor: c.positive + '55', backgroundColor: c.positiveSoft }}>
        <Row style={{ justifyContent: 'space-between', marginBottom: space[3] }}>
          <Text role="micro" upper weight="semibold" style={{ color: c.positive }}>Silence report</Text>
          <Badge label="0 words" tone="positive" />
        </Row>
        <KeyValue label="Chauffeur words spoken" value="0" tone="positive" />
        <KeyValue label="Monitored" value="24 min · on-device" />
        <KeyValue label="Omar's silence streak" value="42 rides" />
      </Card>

      <Card>
        <KeyValue label="Base" value="JD 1.70" />
        <KeyValue label="Distance · 7.2 km" value="JD 2.60" />
        <KeyValue label="Time · 18 min" value="JD 1.00" />
        <KeyValue label="Waiting · 3 min" value="JD 0.30" />
        <KeyValue label="Your playlist" value="JD 1.50" />
        <Divider />
        <KeyValue label="Total" value="JD 7.10" tone="accent" strong />
        <Row gap={space[2]} style={{ marginTop: space[2] }}>
          <Text role="caption" tone="tertiary">Paid without a word —</Text>
          <Badge label="Apple Pay" tone="info" />
        </Row>
      </Card>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Tip Omar — for a perfectly silent ride</Text>
        <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
          {['JD 1', 'JD 2', 'JD 5', 'No tip'].map(t => (
            <Chip key={t} label={t} selected={tip === t} onPress={() => setTip(t)} />
          ))}
        </Row>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Rate this ride</Text>
        <Row gap={space[3]}>
          <Card style={{ flex: 1 }}>
            <Text role="body" center tone="accent">★★★★★</Text>
            <Text role="micro" upper tone="secondary" center style={{ marginTop: space[2] }}>
              The driving
            </Text>
          </Card>
          <Card style={{ flex: 1 }}>
            <Text role="body" center tone="accent">★★★★★</Text>
            <Text role="micro" upper tone="secondary" center style={{ marginTop: space[2] }}>
              The silence
            </Text>
          </Card>
        </Row>
      </Stack>
    </Screen>
  );
}
