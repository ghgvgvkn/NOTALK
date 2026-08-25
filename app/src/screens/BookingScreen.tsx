// Map first, then the sheet. The map owns the screen; the sheet peeks until
// you're ready to type. Open rides skip the drop-off entirely.

import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Button, Chip, Field, MapCanvas, Row, Sheet, Stack, Text,
} from '../components/index.ts';

const SAVED = ['Home — Khalda', 'University', 'The Boulevard', 'Dead Sea', 'QAIA Airport'];
const RIDERS = ['Me', 'Mom', 'Sara'];
const PAY = [
  { key: 'apple', label: 'Apple Pay' },
  { key: 'visa', label: 'Visa ·· 4821' },
  { key: 'cliq', label: 'CliQ' },
];

export function BookingScreen({ onQuote }: { onQuote: () => void }) {
  const [expanded, setExpanded] = useState(true);
  const [dropoff, setDropoff] = useState('The Boulevard, Abdali');
  const [open, setOpen] = useState(false);
  const [rider, setRider] = useState('Me');
  const [pay, setPay] = useState('apple');
  const [when, setWhen] = useState('Now');

  return (
    <View style={{ flex: 1 }}>
      <MapCanvas
        style={{ flex: 1 }}
        pins={[{ x: 22, y: 62, label: 'ABDOUN CIRCLE' }, { x: 52, y: 20, label: 'THE BOULEVARD' }]}
      />
      <Sheet expanded={expanded} onToggle={() => setExpanded(e => !e)}
        hint={expanded ? 'Where to?' : 'Swipe up — where to?'}>
        <Field label="Pickup" value="Abdoun Circle" icon="pin" />
        <Field label="Drop-off" value={open ? 'Open ride — metered as you go' : dropoff}
          onChangeText={setDropoff} editable={!open} icon="navigation" />
        <Chip label="Open ride — no drop-off, pay for what you drive"
          tone="info" selected={open} onPress={() => setOpen(o => !o)} />

        <Stack gap={space[2]}>
          <Text role="micro" upper tone="secondary">Saved places</Text>
          <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
            {SAVED.map(s => <Chip key={s} label={s} onPress={() => setDropoff(s)} />)}
          </Row>
        </Stack>

        <Stack gap={space[2]}>
          <Text role="micro" upper tone="secondary">Who's riding?</Text>
          <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
            {RIDERS.map(r => (
              <Chip key={r} label={r} tone="info" selected={rider === r} onPress={() => setRider(r)} />
            ))}
            <Chip label="+ Someone new" tone="info" />
          </Row>
        </Stack>

        <Stack gap={space[2]}>
          <Text role="micro" upper tone="secondary">Pay with</Text>
          <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
            {PAY.map(p => (
              <Chip key={p.key} label={p.label} selected={pay === p.key} onPress={() => setPay(p.key)} />
            ))}
          </Row>
          <Text role="caption" tone="tertiary">
            Your chauffeur never sees how you pay — no "cash or card?" call, ever.
          </Text>
        </Stack>

        <Stack gap={space[2]}>
          <Text role="micro" upper tone="secondary">When?</Text>
          <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
            {['Now', 'In 30 min', 'Tonight 22:00'].map(w => (
              <Chip key={w} label={w} selected={when === w} onPress={() => setWhen(w)} />
            ))}
          </Row>
        </Stack>

        <Button label="See prices for this route" size="lg" iconRight="arrowRight" onPress={onQuote} />
      </Sheet>
    </View>
  );
}
