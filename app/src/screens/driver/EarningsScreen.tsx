// Chauffeur money. Payout on CliQ, silence bonuses as real ledger lines, and
// cash rides reconciled honestly.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../../theme/tokens.ts';
import {
  Button, Card, Header, KeyValue, ListRow, Row, Screen, Stack, Stat, Text, useTheme,
} from '../../components/index.ts';

const WEEK = [
  { title: 'Silent ride · Abdali', meta: 'Tonight · Apple Pay rider', amount: '+ 4.45' },
  { title: 'Silence bonus', meta: '42-ride streak', amount: '+ 0.60' },
  { title: 'Cash ride commission', meta: 'You collected JD 6.40 cash', amount: '− 1.60' },
  { title: 'Weekly silence bonus', meta: 'Top 10% quietest chauffeurs', amount: '+ 12.00' },
];

export function EarningsScreen({ onBack }: { onBack: () => void }) {
  const { c } = useTheme();
  const [requested, setRequested] = useState(false);
  return (
    <Screen>
      <Header onBack={onBack} title="Earnings" />

      <Card>
        <Text role="micro" upper tone="secondary" center>Available to pay out</Text>
        <Text role="display" mono weight="medium" center
          style={{ fontSize: 40, lineHeight: 44, marginTop: space[3] }}>
          JD 128.40
        </Text>
      </Card>

      <Button label={requested ? "Payout on its way — CliQ" : "Request payout — CliQ"}
        size="lg" icon={requested ? "check" : "wallet"} disabled={requested}
        onPress={() => setRequested(true)} />
      <Text role="caption" tone="tertiary" center>
        Daily to your CliQ alias — free. Instant transfer, JD 0.50.
      </Text>

      <Row gap={space[3]}>
        <Stat value="98.7%" label="Silence score" tone="positive" />
        <Stat value="41" label="Streak" />
        <Stat value="4.97★" label="Rating" tone="accent" />
      </Row>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">This week</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            {WEEK.map((w, i) => (
              <ListRow key={w.title} title={w.title} subtitle={w.meta}
                value={w.amount} last={i === WEEK.length - 1} />
            ))}
          </View>
        </Card>
      </Stack>

      <Card>
        <KeyValue label="Cash collected this week" value="JD 34.00" />
        <KeyValue label="Commission auto-deducted" value="from payouts" mono={false} />
      </Card>

      <Text role="caption" tone="tertiary" center>
        Payouts, cash and card — one ledger, no surprises.
      </Text>
    </Screen>
  );
}
