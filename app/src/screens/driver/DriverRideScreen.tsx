// On the ride. The mic is live and honest about it; the rider's silent
// requests land here; and cancelling belongs to the chauffeur alone.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../../theme/tokens.ts';
import {
  Badge, Button, Card, Chip, Divider, IconBadge, Row, Screen, Stack, Text, useTheme,
} from '../../components/index.ts';

const REASONS = ['Rider no-show', 'Wrong pickup', 'Safety concern', 'Car issue'];

export function DriverRideScreen({ onComplete, onCancel }: {
  onComplete: () => void; onCancel: () => void;
}) {
  const { c } = useTheme();
  const [reason, setReason] = useState<string | null>(null);
  const [acked, setAcked] = useState(false);
  const [asked, setAsked] = useState(false);

  return (
    <Screen footer={<Button label="Complete ride — JD 5.95 secured" size="lg" onPress={onComplete} />}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text role="callout" tone="secondary">Rider A.</Text>
        <Badge label="NT-1042 · on ride" tone="positive" />
        <Text role="callout" tone="secondary">Abdali</Text>
      </Row>

      <Card style={{ borderColor: c.positive + '44', backgroundColor: c.positiveSoft }}>
        <Row gap={space[3]}>
          <IconBadge name="mic" tone="positive" />
          <View style={{ flex: 1 }}>
            <Text role="body" weight="medium">Acoustic shield active</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              Processed on this phone only — nothing recorded, nothing uploaded.
              It defends you against false complaints too.
            </Text>
          </View>
        </Row>
        <Divider />
        <Row gap={space[2]} style={{ marginTop: space[3] }}>
          <Text role="callout" style={{ flex: 1 }}>Stay quiet — the bonus is yours</Text>
          <Text role="body" mono weight="medium" style={{ color: c.positive }}>+ JD 0.60</Text>
        </Row>
      </Card>

      <Card padded={false}>
        <View style={{ paddingHorizontal: space[4] }}>
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <IconBadge name="shield" tone="positive" size={32} />
            <Text role="callout" style={{ flex: 1 }}>Voice check passed — it's really you</Text>
            <Text role="caption" mono tone="secondary">0.97</Text>
          </Row>
          <Divider />
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <IconBadge name="message" tone="info" size={32} />
            <Text role="callout" style={{ flex: 1 }}>Rider spoke — you may answer</Text>
            <Text role="caption" mono tone="secondary">30s</Text>
          </Row>
          <Divider />
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <IconBadge name="wave" tone="info" size={32} />
            <Text role="callout" style={{ flex: 1 }}>Rider asks: Cooler</Text>
            <Button label={acked ? "Sent" : "Done"} intent="secondary" size="sm" full={false} onPress={() => setAcked(true)} />
          </Row>
        </View>
      </Card>

      <Button label={asked ? "Asked — waiting for the rider" : "Ask to speak — rider must allow it"}
        intent="secondary" icon="message" disabled={asked} onPress={() => setAsked(true)} />

      <Stack gap={space[2]}>
        <Text role="micro" upper style={{ color: c.danger }}>Cancel this ride — chauffeurs only</Text>
        <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
          {REASONS.map(r => (
            <Chip key={r} label={r} tone="danger" selected={reason === r} onPress={() => setReason(r)} />
          ))}
        </Row>
        <Button label="Cancel ride" intent="danger" disabled={!reason} onPress={onCancel} />
        <Text role="caption" tone="tertiary">
          Riders can't cancel after you accept. Reasons are reviewed — no-shows never count against you.
        </Text>
      </Stack>
    </Screen>
  );
}
