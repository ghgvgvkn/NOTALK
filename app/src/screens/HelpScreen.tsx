// Help. Silent chat is the default channel — voice exists only for emergencies.

import React from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Button, Card, Field, Header, ListRow, Screen, Stack, Text,
} from '../components/index.ts';

const TOPICS = [
  { icon: 'shield' as const, title: 'How monitoring works', sub: 'On-device · zero recordings · your consent' },
  { icon: 'pin' as const, title: 'I left something in the car' },
  { icon: 'card' as const, title: 'Fare or payment issue' },
  { icon: 'alert' as const, title: 'Report a chauffeur', sub: 'Including "the chauffeur spoke" disputes' },
  { icon: 'user' as const, title: 'Safety centre', sub: 'Trusted contacts · trip sharing' },
];

export function HelpScreen({ onEmergency, onChat }: {
  onEmergency: () => void; onChat?: () => void;
}) {
  return (
    <Screen>
      <Header title="How can we help — silently?" />
      <Field placeholder="Search help — fares, chauffeurs, monitoring…" icon="help" />

      <Card padded={false}>
        <View style={{ paddingHorizontal: space[4] }}>
          {TOPICS.map((t, i) => (
            <ListRow key={t.title} icon={t.icon} title={t.title} subtitle={t.sub}
              onPress={() => {}} last={i === TOPICS.length - 1} />
          ))}
        </View>
      </Card>

      <Stack gap={space[3]}>
        <Button label="Start a silent chat — 24/7" onPress={onChat} size="lg" icon="message" />
        <Text role="caption" tone="tertiary" center>
          Humans reply in chat. We never call you — unless you ask us to.
        </Text>
        <Button label="Emergency line — voice, when it matters"
          intent="danger" icon="phone" onPress={onEmergency} />
      </Stack>
    </Screen>
  );
}
