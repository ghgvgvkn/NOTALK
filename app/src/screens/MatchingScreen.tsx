// Where is my chauffeur — and where is he taking me.
//
// The map answers the first question: his car moves along the road he still
// has to drive, with your own trip drawn faintly behind it so the whole
// journey is on screen at once. The sheet answers the second: three stops,
// his position, yours, and where you're going, with the live leg lit.

import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { radius, space } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import {
  Badge, Button, Card, Divider, MapCanvas, Row, Sheet, Stack, Text, useTheme,
} from '../components/index.ts';

const ARRIVES_IN = 200; // seconds, for the demo countdown

/** Amman distances read badly in raw metres past a kilometre. */
const distance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

export function MatchingScreen({ onBack, onStart, onMessage, onShare }: {
  onBack: () => void; onStart: () => void;
  onMessage: () => void; onShare: () => void;
}) {
  const { c } = useTheme();
  const [matched, setMatched] = useState(false);
  const [left, setLeft] = useState(ARRIVES_IN);
  const [scanned, setScanned] = useState(0);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setMatched(true), 2200);
    const s = setInterval(() => setScanned(n => Math.min(n + 7, 34)), 180);
    return () => { clearTimeout(t); clearInterval(s); };
  }, []);

  useEffect(() => {
    if (!matched || left <= 0) return;   // stop the timer once he is here
    const i = setInterval(() => setLeft(v => Math.max(0, v - 1)), 1000);
    return () => clearInterval(i);
  }, [matched, left <= 0]);

  const progress = 1 - left / ARRIVES_IN;
  const mins = Math.floor(left / 60);
  const secs = String(left % 60).padStart(2, '0');
  const here = left <= 0;
  const metres = Math.max(0, Math.round((1 - progress) * 2100));

  return (
    <View style={{ flex: 1 }}>
      <MapCanvas
        style={{ flex: 1 }}
        approach={matched ? progress : 0}
        pins={[{ x: 20, y: 64, label: 'YOUR PICKUP' }, { x: 58, y: 22, label: 'ABDALI' }]}
      />

      <View style={{ position: 'absolute', top: space[9], left: space[5], right: space[5] }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Button label="Back" intent="secondary" size="sm" full={false} icon="arrowLeft" onPress={onBack} />
          {matched ? (
            <Badge label={here ? 'Omar is here' : `${distance(metres)} away`} tone="positive" />
          ) : null}
        </Row>
      </View>

      <Sheet
        expanded={expanded}
        onToggle={() => setExpanded(e => !e)}
        hint={
          expanded ? (matched ? 'Your chauffeur' : 'Finding your chauffeur')
            : matched ? `Omar · ${here ? 'here now' : `${mins}:${secs} away`} — swipe up`
              : 'Finding your chauffeur'
        }
      >
        {!matched ? (
          <Stack gap={space[5]}>
            <View style={{ alignItems: 'center', paddingTop: space[5], gap: space[3] }}>
              <View style={{
                width: 72, height: 72, borderRadius: 36, backgroundColor: c.accentSoft,
                alignItems: 'center', justifyContent: 'center',
              }}>
                <Icon name="wave" size={30} color={c.accent} />
              </View>
              <Text role="heading">Offering your ride</Text>
              <Text role="callout" tone="secondary" center>
                Going to the nearest silent chauffeurs, quietest score first.
              </Text>
            </View>
            <Card padded={false}>
              <View style={{ paddingHorizontal: space[4] }}>
                <TrackRow icon="car" label="Chauffeurs in range" value={`${scanned}`} />
                <Divider />
                <TrackRow icon="shield" label="Voice print on file" value="required" />
                <Divider />
                <TrackRow icon="clock" label="Typical wait here" value="3 min" last />
              </View>
            </Card>
            <Button label="Cancel the request" intent="secondary" onPress={onBack} />
            <Text role="caption" tone="tertiary" center>
              You can still cancel — until a chauffeur accepts.
            </Text>
          </Stack>
        ) : (
          <Stack gap={space[5]}>
            {/* the number that matters */}
            <View style={{ alignItems: 'center', gap: space[2] }}>
              <Text role="micro" upper weight="semibold" tone="accent">
                {here ? 'At your pickup' : 'Arriving in'}
              </Text>
              <Text role="display" mono weight="medium" style={{ fontSize: 46, lineHeight: 52 }}>
                {here ? 'Now' : `${mins}:${secs}`}
              </Text>
              <View style={{
                height: 4, borderRadius: 2, backgroundColor: c.border,
                overflow: 'hidden', alignSelf: 'stretch', marginTop: space[2],
              }}>
                <View style={{
                  width: `${Math.min(100, progress * 100)}%`, height: '100%',
                  backgroundColor: c.accent,
                }} />
              </View>
            </View>

            {/* where he is, and where he's taking you */}
            <Card padded={false}>
              <View style={{ paddingHorizontal: space[4], paddingVertical: space[2] }}>
                <Stop
                  state="live" title="Omar is on Rainbow St"
                  meta={here ? 'Pulling in now' : `${distance(metres)} · moving toward you`} />
                <Stop
                  state="next" title="Your pickup — Abdoun Circle"
                  meta={here ? 'He is waiting at Gate 2' : `Gate 2 · in ${mins}:${secs}`} />
                <Stop
                  state="later" title="The Boulevard, Abdali"
                  meta="7.2 km · about 18 min once you're moving" last />
              </View>
            </Card>

            {/* who is driving */}
            <Card>
              <Row gap={space[3]}>
                <View style={{
                  width: 52, height: 52, borderRadius: radius.md, backgroundColor: c.accentSoft,
                  alignItems: 'center', justifyContent: 'center',
                }}>
                  <Text role="heading" display tone="accent">O</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text role="body" weight="semibold">Omar K.</Text>
                  <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                    BMW X5 · Graphite
                  </Text>
                </View>
                <View style={{
                  paddingHorizontal: space[3], paddingVertical: space[2],
                  borderRadius: radius.sm, borderWidth: 1, borderColor: c.borderStrong,
                }}>
                  <Text role="callout" mono>22-41368</Text>
                  <Text role="micro" upper tone="tertiary" center style={{ marginTop: 2 }}>Plate</Text>
                </View>
              </Row>

              <Divider />

              <Row style={{ marginTop: space[3] }}>
                <Metric value="4.97" label="Driving" tone={c.accent} />
                <Metric value="99.2%" label="Silent" tone={c.positive} />
                <Metric value="1,204" label="Rides" tone={c.textSecondary} />
                <Metric value="41" label="Streak" tone={c.textSecondary} />
              </Row>
            </Card>

            <Row gap={space[3]} style={{
              backgroundColor: c.positiveSoft, borderRadius: radius.md,
              borderWidth: 1, borderColor: c.positive + '44',
              paddingHorizontal: space[4], paddingVertical: space[3],
            }}>
              <Icon name="shield" size={18} color={c.positive} />
              <Text role="caption" tone="secondary" style={{ flex: 1 }}>
                Voice print verified at pickup — the monitor knows his voice from the radio.
              </Text>
            </Row>

            <Text role="micro" mono tone="tertiary" center>
              GPS ±3 M · PING 34 MS · ETA SYNC 1.2 S
            </Text>

            <Row gap={space[2]}>
              <Button label="Message" intent="secondary" icon="message" full={false}
                style={{ flex: 1 }} onPress={onMessage} />
              <Button label="Share trip" intent="secondary" icon="share" full={false}
                style={{ flex: 1 }} onPress={onShare} />
            </Row>

            <Button label="Meet Omar — start the ride" size="lg" onPress={onStart} />
            <Text role="caption" tone="tertiary" center>
              Calling is emergency-only. Only Omar can cancel now.
            </Text>
          </Stack>
        )}
      </Sheet>
    </View>
  );
}

/** One stop on the journey. The rail down the left is the trip itself. */
function Stop({ state, title, meta, last }: {
  state: 'live' | 'next' | 'later'; title: string; meta: string; last?: boolean;
}) {
  const { c } = useTheme();
  const color = state === 'live' ? c.accent : state === 'next' ? c.info : c.textTertiary;
  return (
    <Row gap={space[3]} style={{ alignItems: 'flex-start' }}>
      <View style={{ alignItems: 'center', width: 18, paddingTop: space[4] }}>
        {state === 'live' ? (
          <>
            <View style={{
              position: 'absolute', top: space[4] - 5, width: 18, height: 18,
              borderRadius: 9, backgroundColor: color, opacity: 0.22,
            }} />
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
          </>
        ) : (
          <View style={{
            width: 8, height: 8, borderRadius: 4,
            borderWidth: 2, borderColor: color, backgroundColor: 'transparent',
          }} />
        )}
        {!last ? <View style={{ width: 2, flex: 1, minHeight: 26, backgroundColor: c.divider, marginTop: 4 }} /> : null}
      </View>
      <View style={{ flex: 1, paddingVertical: space[3] }}>
        <Text role="callout" weight={state === 'live' ? 'medium' : 'regular'}
          style={state === 'later' ? { color: c.textSecondary } : undefined}>{title}</Text>
        <Text role="caption" tone="tertiary" style={{ marginTop: 2 }}>{meta}</Text>
      </View>
    </Row>
  );
}

function Metric({ value, label, tone }: { value: string; label: string; tone: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text role="callout" mono weight="medium" style={{ color: tone }}>{value}</Text>
      <Text role="micro" upper tone="tertiary" style={{ marginTop: 2 }}>{label}</Text>
    </View>
  );
}

function TrackRow({ icon, label, value, last }: {
  icon: IconName; label: string; value: string; last?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
      <Icon name={icon} size={18} color={c.textTertiary} />
      <Text role="callout" tone="secondary" style={{ flex: 1 }}>{label}</Text>
      <Text role="callout" mono>{value}</Text>
    </Row>
  );
}
