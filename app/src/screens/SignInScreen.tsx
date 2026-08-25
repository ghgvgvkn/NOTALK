// Sign in / sign up. One screen, two modes. Sign-up is always a Customer —
// the chauffeur path routes into the application flow instead.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Button, Field, Screen, SegmentedControl, Stack, Text, useTheme,
} from '../components/index.ts';

export function SignInScreen({ onSignIn, onDriverSignIn, onApply }: {
  onSignIn: () => void; onDriverSignIn: () => void; onApply: () => void;
}) {
  const { c } = useTheme();
  const [mode, setMode] = useState('in');
  const [intent, setIntent] = useState('ride');

  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingVertical: space[8], gap: space[3] }}>
        <Text role="display" display>no.talk</Text>
        <View style={{ width: 40, height: 1, backgroundColor: c.accent, opacity: 0.6 }} />
        <Text role="callout" tone="secondary" center>
          Silence, guaranteed. Your cabin is a quiet zone.
        </Text>
      </View>

      <SegmentedControl
        value={mode}
        onChange={setMode}
        options={[{ key: 'in', label: 'Sign in' }, { key: 'up', label: 'Sign up' }]}
      />

      {mode === 'in' ? (
        <Stack gap={space[4]}>
          <Field label="Email or phone" placeholder="you@example.com · +962 7X" icon="user" />
          <Field label="Password" placeholder="••••••••" secure />
          <Button label="Sign in" size="lg" onPress={onSignIn} />
          <Button label="Chauffeur sign-in" intent="secondary" onPress={onDriverSignIn} />
          <Text role="caption" tone="tertiary" center>
            Your code arrives on WhatsApp — instant, no SMS delays.{'\n'}
            A verified number is required before your first ride.
          </Text>
        </Stack>
      ) : (
        <Stack gap={space[4]}>
          <Field label="Full name" placeholder="Your name" icon="user" />
          <Field label="Phone · code arrives on WhatsApp" placeholder="+962 7X XXX XXXX"
            icon="phone" keyboardType="phone-pad" />
          <Stack gap={space[2]}>
            <Text role="micro" upper tone="secondary">I'm joining to</Text>
            <SegmentedControl
              value={intent}
              onChange={setIntent}
              options={[{ key: 'ride', label: 'Ride quietly' }, { key: 'drive', label: 'Drive' }]}
            />
          </Stack>
          <Button
            label={intent === 'drive' ? 'Continue to application' : 'Create my account'}
            size="lg"
            onPress={intent === 'drive' ? onApply : onSignIn}
          />
          <Text role="caption" tone="tertiary" center>
            On-device acoustic analysis keeps every cabin a quiet zone —
            never recorded, never uploaded.
          </Text>
        </Stack>
      )}
    </Screen>
  );
}
