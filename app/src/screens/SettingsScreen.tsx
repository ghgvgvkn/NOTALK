// Settings. Appearance, music, money, riding, safety, language, sign out —
// and an honest line about which backend the app is talking to.

import React from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import { backendLabel } from '../lib/backend.ts';
import {
  Badge, Button, Card, Header, IconBadge, ListRow, Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';

export function SettingsScreen({ onSignOut, onWallet, onHelp, onDrive }: {
  onSignOut: () => void; onWallet: () => void;
  onHelp: () => void; onDrive: () => void;
}) {
  const { c, name, toggle, rtl, setRtl } = useTheme();

  return (
    <Screen>
      <Header title="Settings" />

      <Card>
        <Row gap={space[3]}>
          <IconBadge name="user" size={48} />
          <View style={{ flex: 1 }}>
            <Text role="heading">Ahmed</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
              +962 79 ··· 340 · ahmed@…
            </Text>
          </View>
        </Row>
      </Card>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Appearance & language</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            <ListRow icon={name === 'night' ? 'moon' : 'sun'} title="Night & morning"
              subtitle="Morning turns the whole app light — same gold"
              value={name === 'night' ? 'Night' : 'Morning'} onPress={toggle} />
            <ListRow icon="message" title="Language"
              subtitle="Modern Standard Arabic — never colloquial"
              value={rtl ? 'العربية' : 'English'} onPress={() => setRtl(!rtl)} last />
          </View>
        </Card>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Music & payments</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            <ListRow icon="music" title="Spotify"
              subtitle="Playlists appear on every Extra Premium ride" value="Connected" />
            <ListRow icon="wallet" title="Wallet & payment methods"
              subtitle="Apple Pay · Visa ··4821 · CliQ" value="JD 18.50" onPress={onWallet} last />
          </View>
        </Card>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Riding & safety</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            <ListRow icon="home" title="Saved places" subtitle="Home · University · Gym" onPress={() => {}} />
            <ListRow icon="user" title="Riders I book for"
              subtitle="Mom · Sara — they get a live tracking link" value="2" onPress={() => {}} />
            <ListRow icon="calendar" title="Calendar"
              subtitle="Suggest rides from my schedule" value="On" onPress={() => {}} />
            <ListRow icon="shield" title="Trusted contacts"
              subtitle="Auto-share every trip with Mom" value="1" onPress={() => {}} />
            <ListRow icon="mic" title="How monitoring works"
              subtitle="On-device analysis · zero recordings" onPress={() => {}} />
            <ListRow icon="alert" title="Help & safety"
              subtitle="24/7 — we answer in under a minute" onPress={onHelp} last />
          </View>
        </Card>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Drive with us</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            <ListRow icon="car" title="Become a chauffeur"
              subtitle="Silence pays a bonus on every ride" onPress={onDrive} last />
          </View>
        </Card>
      </Stack>

      <Row gap={space[2]}>
        <Badge label={backendLabel} tone={backendLabel.startsWith('Live') ? 'positive' : 'neutral'} />
      </Row>

      <Button label="Sign out" intent="danger" onPress={onSignOut} />
    </Screen>
  );
}
