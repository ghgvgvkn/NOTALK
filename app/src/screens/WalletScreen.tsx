// Money in, money out. Balance, top-ups, methods, and a plain ledger.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Badge, Button, Card, Header, ListRow, Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';

const LEDGER = [
  { title: 'Silent ride · Abdali', meta: 'Tonight 21:32 · Apple Pay', amount: '− 7.10', positive: false },
  { title: 'Top-up', meta: 'Yesterday · Apple Pay', amount: '+ 20.00', positive: true },
  { title: 'Night drive · 60 min', meta: 'Wednesday · balance', amount: '− 12.00', positive: false },
];

export function WalletScreen() {
  const [topUp, setTopUp] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { c } = useTheme();
  return (
    <Screen>
      <Header title="Wallet" />

      <Card>
        <Text role="micro" upper tone="secondary" center>no.talk balance</Text>
        <Text role="display" mono weight="medium" center
          style={{ fontSize: 44, lineHeight: 48, marginTop: space[3] }}>
          JD 18.50
        </Text>
      </Card>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Add money</Text>
        <Row gap={space[2]}>
          {['10', '20', '50'].map(a => (
            <Button key={a} label={`+ JD ${a}`}
              intent={topUp === a ? 'primary' : 'secondary'} full={false}
              style={{ flex: 1 }} onPress={() => setTopUp(topUp === a ? null : a)} />
          ))}
        </Row>
        {topUp ? (
          <>
            <Button label={`Add JD ${topUp} with Apple Pay`} icon="wallet"
              onPress={() => { setAdded(topUp); setTopUp(null); }} />
            <Text role="caption" tone="tertiary" center>
              Your balance is only ever spent on rides — never shown to a chauffeur.
            </Text>
          </>
        ) : null}
        {added ? (
          <Card style={{ borderColor: c.positive + '55', backgroundColor: c.positiveSoft }}>
            <Text role="callout">Added JD {added}. New balance JD {(18.5 + Number(added)).toFixed(2)}.</Text>
          </Card>
        ) : null}
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Payment methods</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            <ListRow icon="card" title="Apple Pay" value="Default" />
            <ListRow icon="card" title="Visa ·· 4821" onPress={() => {}} />
            <ListRow icon="wallet" title="CliQ"
              subtitle="Instant from your bank — Jordan's payment rail" onPress={() => {}} last />
          </View>
        </Card>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Activity</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            {LEDGER.map((l, i) => (
              <ListRow key={l.title} title={l.title} subtitle={l.meta}
                value={l.amount} last={i === LEDGER.length - 1} />
            ))}
          </View>
        </Card>
      </Stack>

      <Row gap={space[2]}>
        <Badge label="Chauffeur never sees your method" tone="positive" />
      </Row>
      <Button label={adding ? 'Card form opens here' : 'Add a card'}
        intent="secondary" icon="plus" onPress={() => setAdding(a => !a)} />
      {adding ? (
        <Text role="caption" tone="tertiary" center>
          Card details are entered in the payment provider's own sheet — no.talk never sees them.
        </Text>
      ) : null}
    </Screen>
  );
}
