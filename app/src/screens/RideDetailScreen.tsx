// One ride, fully accounted for.
//
// The silence report comes first, because it is what you paid for: whether he
// spoke, whether the voice the monitor heard was really his, and where the
// grace windows sat. Then the trip data, the fare, your ratings — and the way
// to say something went wrong.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { radius, space, TOUCH_MIN } from '../theme/tokens.ts';
import { Icon } from '../theme/icons.tsx';
import {
  Badge, Button, Card, Chip, Divider, Field, Header, KeyValue,
  Row, Screen, Stack, Text, useTheme,
} from '../components/index.ts';
import { PROBLEMS, type RideRecord } from '../lib/rides.ts';

export function RideDetailScreen({ ride, onBack, onRideAgain }: {
  ride: RideRecord; onBack: () => void; onRideAgain?: () => void;
}) {
  const { c } = useTheme();
  const [reporting, setReporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [filed, setFiled] = useState(false);
  const [emailed, setEmailed] = useState(false);

  const perfect = ride.silencePct === 100 && ride.wordsToYou === 0;
  const chat = ride.mode === 'Night' && ride.verdict === 'Chat on';
  const tone = (t: 'positive' | 'info' | 'danger') =>
    ({ positive: c.positive, info: c.info, danger: c.danger }[t]);

  return (
    <Screen>
      <Header onBack={onBack} right={<Badge label={ride.id} />} />

      <Stack gap={space[1]}>
        <Text role="title" display>{ride.route}</Text>
        <Text role="callout" tone="secondary">
          {ride.when} · {ride.tier} · {ride.chauffeur}
        </Text>
      </Stack>

      {/* ── the silence report ─────────────────────────────────────────── */}
      <Card style={{
        borderColor: (perfect ? c.positive : chat ? c.info : c.danger) + '44',
        backgroundColor: perfect ? c.positiveSoft : chat ? c.infoSoft : c.dangerSoft,
      }}>
        <Row gap={space[3]} style={{ alignItems: 'flex-end' }}>
          <Text role="display" display style={{ fontSize: 44, lineHeight: 48 }}>
            {chat ? '—' : ride.wordsToYou}
          </Text>
          <View style={{ flex: 1, paddingBottom: space[1] }}>
            <Text role="body" weight="semibold">
              {chat ? 'Conversation was allowed' : 'words spoken to you'}
            </Text>
            <Text role="caption" tone="secondary">
              {chat
                ? 'You turned the monitor off for this night drive.'
                : `Silence held for ${ride.silencePct}% of the ride`}
            </Text>
          </View>
        </Row>

        {!chat ? (
          <View style={{ marginTop: space[4], gap: space[2] }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
              <View style={{
                width: `${ride.silencePct}%`, height: '100%',
                backgroundColor: perfect ? c.positive : c.accent,
              }} />
            </View>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text role="micro" upper mono tone="tertiary">Pickup</Text>
              <Text role="micro" upper mono tone="tertiary">Drop-off</Text>
            </Row>
          </View>
        ) : null}
      </Card>

      {/* was it really him */}
      <Card padded={false}>
        <View style={{ paddingHorizontal: space[4] }}>
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <View style={{
              width: 34, height: 34, borderRadius: radius.sm, backgroundColor: c.positiveSoft,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Icon name="shield" size={17} color={c.positive} />
            </View>
            <View style={{ flex: 1 }}>
              <Text role="callout" weight="medium">His voice, verified</Text>
              <Text role="caption" tone="tertiary" style={{ marginTop: 2 }}>
                Matched his enrolled print at pickup — no quiet swap
              </Text>
            </View>
            <Text role="callout" mono style={{ color: c.positive }}>{ride.voiceMatch}</Text>
          </Row>
          <Divider />
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <View style={{
              width: 34, height: 34, borderRadius: radius.sm, backgroundColor: c.accentSoft,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Icon name="mic" size={17} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text role="callout" weight="medium">Nothing was recorded</Text>
              <Text role="caption" tone="tertiary" style={{ marginTop: 2 }}>
                Analysed on his phone · 0 B of audio left the car
              </Text>
            </View>
          </Row>
        </View>
      </Card>

      {/* minute by minute */}
      <Stack gap={space[3]}>
        <Text role="micro" upper tone="secondary">What the monitor logged</Text>
        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4] }}>
            {ride.events.map(e => (
              <Row key={e.at + e.what} gap={space[3]}
                style={{ paddingVertical: space[4], alignItems: 'flex-start' }}>
                <Text role="micro" mono tone="tertiary" style={{ width: 62, paddingTop: 2 }}>{e.at}</Text>
                <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: tone(e.tone) }} />
                <View style={{ flex: 1 }}>
                  <Text role="callout">{e.what}</Text>
                  <Text role="caption" style={{ marginTop: 2, color: tone(e.tone) }}>{e.verdict}</Text>
                </View>
              </Row>
            ))}
          </View>
        </Card>
        <Text role="caption" tone="tertiary">
          Grace windows are deliberate — the first minute after pickup and the last before
          drop-off, so "here you go" and "have a good night" never cost anyone their score.
        </Text>
      </Stack>

      {/* ── the trip ───────────────────────────────────────────────────── */}
      <Stack gap={space[3]}>
        <Text role="micro" upper tone="secondary">The trip</Text>
        <Card>
          <KeyValue label="Distance" value={ride.km} />
          <KeyValue label="Time in the car" value={`${ride.minutes} min`} />
          <KeyValue label="Waiting" value={ride.waiting} />
          <KeyValue label="Car" value={ride.car} mono={false} />
          <KeyValue label="Plate" value={ride.plate} />
        </Card>
      </Stack>

      <Stack gap={space[3]}>
        <Text role="micro" upper tone="secondary">What you paid</Text>
        <Card>
          {ride.fare.map(([k, v]) => <KeyValue key={k} label={k} value={v} />)}
          <Divider />
          <KeyValue label="Total" value={ride.price} strong />
          <KeyValue label="Paid with" value={ride.paidWith} mono={false} />
        </Card>
        <Row gap={space[2]}>
          <Button label={emailed ? 'Receipt sent' : 'Email receipt'}
            intent="secondary" icon={emailed ? 'check' : 'share'} full={false}
            style={{ flex: 1 }} onPress={() => setEmailed(true)} />
          <Button label="Ride again" intent="secondary" icon="car" full={false}
            style={{ flex: 1 }} onPress={onRideAgain} />
        </Row>
      </Stack>

      {/* ── your verdict ───────────────────────────────────────────────── */}
      <Stack gap={space[3]}>
        <Text role="micro" upper tone="secondary">What you said about it</Text>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text role="callout" tone="secondary">Driving</Text>
            <Stars n={ride.ratedDriving} />
          </Row>
          <Divider />
          <Row style={{ justifyContent: 'space-between', marginTop: space[3] }}>
            <Text role="callout" tone="secondary">Silence</Text>
            {ride.ratedSilence ? <Stars n={ride.ratedSilence} /> : (
              <Text role="caption" tone="tertiary">not rated — chat was on</Text>
            )}
          </Row>
        </Card>
      </Stack>

      {/* ── report a problem ───────────────────────────────────────────── */}
      {filed ? (
        <Card style={{ borderColor: c.positive + '55', backgroundColor: c.positiveSoft }}>
          <Row gap={space[3]}>
            <Icon name="check" size={20} color={c.positive} />
            <View style={{ flex: 1 }}>
              <Text role="body" weight="medium">Reported — case {ride.id}-R</Text>
              <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                Support has the silence log attached. You'll hear back within an hour.
              </Text>
            </View>
          </Row>
        </Card>
      ) : !reporting ? (
        <Button label="Report a problem with this ride" intent="secondary" icon="alert"
          onPress={() => setReporting(true)} />
      ) : (
        <Card>
          <Stack gap={space[4]}>
            <View>
              <Text role="body" weight="semibold">What went wrong?</Text>
              <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                The silence log for {ride.id} goes with your report — you don't have to prove anything.
              </Text>
            </View>
            <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
              {PROBLEMS.map(pr => (
                <Chip key={pr} label={pr} tone="danger"
                  selected={problem === pr} onPress={() => setProblem(pr)} />
              ))}
            </Row>
            <Field label="In your words" placeholder="What happened? (optional)"
              value={note} onChangeText={setNote} multiline />
            <Row gap={space[2]}>
              <Button label="Cancel" intent="secondary" full={false} style={{ flex: 1 }}
                onPress={() => { setReporting(false); setProblem(null); }} />
              <Button label="Send report" intent="danger" full={false} style={{ flex: 2 }}
                disabled={!problem} onPress={() => setFiled(true)} />
            </Row>
          </Stack>
        </Card>
      )}

      <Text role="caption" tone="tertiary" center>
        Reports are read by a person, not a bot. A confirmed violation refunds your silence fee.
      </Text>
    </Screen>
  );
}

function Stars({ n }: { n: number }) {
  const { c } = useTheme();
  return (
    <Row gap={space[1]}>
      {[1, 2, 3, 4, 5].map(i => (
        <Icon key={i} name="star" size={16} color={i <= n ? c.accent : c.border} />
      ))}
    </Row>
  );
}

/**
 * A ride we cannot find. Reached by a stale deep link — a push notification
 * for a ride that was since removed, or a link shared after the fact. Showing
 * a different ride here would hand someone another person's silence report.
 */
export function RideNotFoundScreen({ id, onBack }: { id?: string; onBack: () => void }) {
  const { c } = useTheme();
  return (
    <Screen>
      <Header onBack={onBack} />
      <View style={{ alignItems: 'center', paddingVertical: space[9], gap: space[4] }}>
        <View style={{
          width: 64, height: 64, borderRadius: radius.lg, backgroundColor: c.surfaceAlt,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon name="history" size={28} color={c.textTertiary} />
        </View>
        <Text role="heading" center>We can't find that ride</Text>
        <Text role="callout" tone="secondary" center>
          {id ? `Nothing here matches ${id}.` : 'That link is missing a ride.'} It may have been
          removed, or the link may be out of date.
        </Text>
      </View>
      <Button label="Back to your rides" onPress={onBack} />
    </Screen>
  );
}
