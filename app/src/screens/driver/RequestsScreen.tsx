// The chauffeur's day. Earnings, the silence bonus made visible, and incoming
// requests with a decision timer — distance, ETA and exactly where to meet.

import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '../../theme/tokens.ts';
import {
  Badge, Button, Card, Header, KeyValue, Row, Screen, Stack, Stat, Text, useTheme,
} from '../../components/index.ts';

export function RequestsScreen({ onAccept, onEarnings, onHeatmap }: {
  onAccept: () => void; onEarnings: () => void; onHeatmap: () => void;
}) {
  const { c } = useTheme();
  const [secs, setSecs] = useState(14);
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setSecs(s => (s > 0 ? s - 1 : 20)), 1000);
    return () => clearInterval(i);
  }, []);

  return (
    <Screen>
      <Header title="Good evening, Omar"
        right={<Badge label="Approved" tone="positive" />} />

      <Row gap={space[3]}>
        <Stat value="JD 34.50" label="Today" />
        <Stat value="JD 12.00" label="Bonus · wk" tone="positive" />
        <Stat value="9" label="Rides" />
      </Row>

      <Row gap={space[3]}>
        <Text role="micro" mono tone="secondary" style={{ flex: 1 }}>
          SILENCE 98.7% · STREAK 41
        </Text>
        <Button label="Where the rides are" intent="secondary" size="sm" icon="navigation"
          full={false} onPress={onHeatmap} />
        <Button label="Payout JD 128" intent="secondary" size="sm" full={false} onPress={onEarnings} />
      </Row>

      <Card style={{ borderColor: c.accent }}>
        <Row style={{ justifyContent: 'space-between', marginBottom: space[3] }}>
          <Text role="micro" upper weight="semibold" tone="accent">Silent ride · Premium</Text>
          <Badge label={`0:${String(secs).padStart(2, '0')}`} tone="accent" />
        </Row>

        <Text role="body">Abdoun Circle → The Boulevard, Abdali</Text>
        <Text role="caption" tone="secondary" style={{ marginTop: space[1] }}>
          Customer is 1.1 km · ≈ 4 min from you
        </Text>
        <Text role="caption" style={{ marginTop: space[1], color: c.info }}>
          Meet at Abdoun Circle — Gate 2 · rider playlist ready
        </Text>

        <View style={{ height: 1, backgroundColor: c.divider, marginVertical: space[4] }} />

        <KeyValue label="Fare" value="JD 5.95" />
        <KeyValue label="You keep" value="JD 4.45" tone="positive" />
        <KeyValue label="Silence bonus" value="+ JD 0.60" tone="positive" />

        <Row gap={space[2]} style={{ marginTop: space[4] }}>
          <Button label="Pass" intent="secondary" full={false} style={{ flex: 1 }} onPress={() => setPassed(p => p + 1)} />
          <Button label="Accept" full={false} style={{ flex: 2 }} onPress={onAccept} />
        </Row>
      </Card>

      <Text role="caption" tone="tertiary" center>
        {3 - passed > 0 ? `${3 - passed} passes left today` : 'No passes left today'}, no penalty.
        Your silence score decides who sees premium requests first.
      </Text>

      <Card style={{ borderColor: c.positive + '44' }}>
        <Text role="micro" upper weight="semibold" style={{ color: c.positive, marginBottom: space[2] }}>
          Your monitor, this week
        </Text>
        <KeyValue label="Speech events" value='1 — "ask to speak", allowed' mono={false} />
        <KeyValue label="Violations" value="0" tone="positive" />
      </Card>
    </Screen>
  );
}
