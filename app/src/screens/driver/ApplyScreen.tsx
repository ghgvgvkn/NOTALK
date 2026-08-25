// Chauffeur application. The voice print is the important part — framed as
// protection for the driver, not surveillance of them.

import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { radius, space } from '../../theme/tokens.ts';
import {
  Button, Card, Chip, Field, Header, IconBadge, Row, Screen, Stack, Text, useTheme,
} from '../../components/index.ts';

const DOCS = ['Licence', 'Registration', 'Insurance', 'Police clearance'];
const SERVICES = ['Silent rides', 'Night drives', 'Your-car chauffeur'];

export function ApplyScreen({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { c } = useTheme();
  const [done, setDone] = useState<string[]>(['Licence', 'Registration']);
  const [services, setServices] = useState<string[]>(['Silent rides']);
  const [rec, setRec] = useState<'idle' | 'recording' | 'done'>('idle');
  const [secs, setSecs] = useState(0);

  useEffect(() => {
    if (rec !== 'recording') return;
    const i = setInterval(() => {
      setSecs(s => {
        if (s >= 20) { clearInterval(i); setRec('done'); return 20; }
        return s + 1;
      });
    }, 120);
    return () => clearInterval(i);
  }, [rec]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) =>
    set(list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  return (
    <Screen footer={
      <Button label="Book my approval meeting" size="lg"
        disabled={rec !== 'done'} onPress={onNext} />
    }>
      <Header onBack={onBack} title="The quietest job in Amman."
        subtitle="Silence isn't a rule here — it's the product. Silent chauffeurs earn a bonus on every quiet ride." />

      <Field label="Full name" placeholder="As on your licence" icon="user" />
      <Field label="Car" placeholder="Make · model · year — e.g. BMW X5 2024" icon="car" />
      <Field label="Plate" placeholder="22-XXXXX" />

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">Documents</Text>
        <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
          {DOCS.map(d => (
            <Chip key={d} label={d} tone="positive" icon={done.includes(d) ? 'check' : 'plus'}
              selected={done.includes(d)} onPress={() => toggle(done, setDone, d)} />
          ))}
        </Row>
      </Stack>

      <Stack gap={space[2]}>
        <Text role="micro" upper tone="secondary">I want to offer</Text>
        <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
          {SERVICES.map(s => (
            <Chip key={s} label={s} selected={services.includes(s)}
              onPress={() => toggle(services, setServices, s)} />
          ))}
        </Row>
      </Stack>

      <Card style={rec === 'done'
        ? { borderColor: c.positive + '55', backgroundColor: c.positiveSoft } : undefined}>
        <Row gap={space[3]}>
          <IconBadge name={rec === 'done' ? 'check' : 'mic'}
            tone={rec === 'done' ? 'positive' : 'accent'} size={48} />
          <View style={{ flex: 1 }}>
            {rec === 'idle' ? (
              <>
                <Text role="body" weight="medium">Record your voice print</Text>
                <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                  20 seconds, once. This is how the detector tells your voice from the radio,
                  the song and the passenger — and how it protects you from false complaints.
                </Text>
              </>
            ) : rec === 'recording' ? (
              <>
                <Text role="body" weight="medium">Recording — {secs}s / 20s</Text>
                <View style={{
                  height: 4, borderRadius: 2, backgroundColor: c.border,
                  overflow: 'hidden', marginTop: space[2],
                }}>
                  <View style={{ width: `${(secs / 20) * 100}%`, height: '100%', backgroundColor: c.accent }} />
                </View>
                <Text role="caption" tone="secondary" style={{ marginTop: space[2] }}>
                  Read aloud: "The quietest ride of your life starts with me saying nothing."
                </Text>
              </>
            ) : (
              <>
                <Text role="body" weight="medium">Voice print enrolled — quality 94%</Text>
                <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                  Locked. Only support can re-enroll it — no quiet swaps.
                </Text>
              </>
            )}
          </View>
        </Row>
        {rec === 'idle' ? (
          <Button label="Start recording" intent="secondary" icon="mic"
            style={{ marginTop: space[4] }} onPress={() => setRec('recording')} />
        ) : null}
      </Card>
    </Screen>
  );
}
