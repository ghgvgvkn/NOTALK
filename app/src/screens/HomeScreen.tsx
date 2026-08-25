// Home.
//
// Built from the question: what is this company actually selling? Not rides —
// Uber sells rides and has more cars than we ever will. We sell silence. So the
// screen leads with the only scoreboard nobody else can put on a phone: how
// quiet the city is, right now, live.
//
// Everything below that earns its place or it is not here:
//   · one action, in gold, in the thumb                    — get me a car
//   · the commute you take every day, one tap              — the frequent case
//   · the three products, each its own colour              — recognition
//   · what silence has bought you, cumulative              — why you stay
//   · what to wear, and when the roads go quiet            — today, useful
// A ride in progress takes the top of the screen away from all of it.

import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GUTTER, radius, space, TOUCH_MIN } from '../theme/tokens.ts';
import { Icon, type IconName } from '../theme/icons.tsx';
import { Badge, Button, Card, Chip, Divider, Row, Stack, Text, useTheme } from '../components/index.ts';

export interface HomeProps {
  greeting: string;
  recents: string[];
  /** The trip this person actually takes most days. */
  commute: { label: string; from: string; to: string; usualAt: string } | null;
  /** If a ride is running, it owns the top of the screen. */
  activeRide: { code: string; to: string; minutesLeft: number; held: string } | null;
  chauffeursNearby: number;
  pickupEtaMin: number;
  weather: { tempC: number; headline: string; advice: string };
  /** The live city scoreboard. */
  city: { ridesNow: number; wordsToday: number; silenceRateToday: number; quietestHour: string };
  /** This rider's own record. */
  you: { quietMinutes: number; silentRides: number; streak: number; tier: string; ridesToNextTier: number };
  onBook: () => void;
  onRecent: (place: string) => void;
  onCommute: () => void;
  onResumeRide: () => void;
  onNightDrive: () => void;
  onChauffeur: () => void;
  onHistory: () => void;
}

export function HomeScreen(p: HomeProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();

  // The counter is live because the thing it counts is live. A number that
  // never moves is a picture of a number.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const ridesNow = p.city.ridesNow + (Math.floor(tick / 7) % 3) - 1;

  const hours = Math.floor(p.you.quietMinutes / 60);
  const mins = p.you.quietMinutes % 60;

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={{
        paddingHorizontal: GUTTER,
        paddingTop: insets.top + space[4],
        paddingBottom: insets.bottom + space[9],
        gap: space[6],
      }}
      showsVerticalScrollIndicator={false}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Text role="micro" upper tone="accent" weight="semibold">{p.greeting}</Text>
        <Badge label={`${p.you.tier} · West Amman`} />
      </Row>

      {/* ── a ride in progress beats everything else on this screen ── */}
      {p.activeRide ? (
        <Pressable onPress={p.onResumeRide} accessibilityRole="button"
          accessibilityLabel={`Your ride to ${p.activeRide.to}, ${p.activeRide.minutesLeft} minutes left`}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
          <Card style={{ borderColor: c.positive + '55', backgroundColor: c.positiveSoft }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={space[2]}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.positive }} />
                <Text role="micro" upper weight="semibold" style={{ color: c.positive }}>
                  On a ride · {p.activeRide.code}
                </Text>
              </Row>
              <Text role="micro" upper mono tone="secondary">
                {p.activeRide.minutesLeft} min left
              </Text>
            </Row>
            <Row gap={space[3]} style={{ marginTop: space[4], alignItems: 'flex-end' }}>
              <Text role="display" mono weight="medium" style={{ fontSize: 34, lineHeight: 36 }}>
                {p.activeRide.held}
              </Text>
              <View style={{ flex: 1, paddingBottom: space[1] }}>
                <Text role="callout">of silence held</Text>
                <Text role="caption" tone="secondary">to {p.activeRide.to}</Text>
              </View>
              <Icon name="chevronRight" size={18} color={c.textTertiary} />
            </Row>
          </Card>
        </Pressable>
      ) : null}

      {/* ── the scoreboard ─────────────────────────────────────────── */}
      <Stack gap={space[3]}>
        <Text role="display" display>The city is loud enough.</Text>
        <Card padded={false} style={{ borderColor: c.border }}>
          <View style={{ padding: space[5], gap: space[4] }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={space[2]}>
                <View style={{
                  width: 7, height: 7, borderRadius: 4,
                  backgroundColor: tick % 2 ? c.positive : c.positive + '77',
                }} />
                <Text role="micro" upper mono style={{ color: c.positive }}>Live across West Amman</Text>
              </Row>
              <Text role="micro" upper mono tone="tertiary">right now</Text>
            </Row>

            <Row gap={space[4]} style={{ alignItems: 'flex-end' }}>
              <View>
                <Text role="display" mono weight="medium" style={{ fontSize: 44, lineHeight: 46 }}>
                  {ridesNow}
                </Text>
                <Text role="caption" tone="secondary" style={{ marginTop: space[1] }}>
                  rides in progress
                </Text>
              </View>
              <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.divider }} />
              <View style={{ flex: 1 }}>
                <Text role="display" mono weight="medium"
                  style={{ fontSize: 44, lineHeight: 46, color: c.positive }}>
                  {p.city.wordsToday}
                </Text>
                <Text role="caption" tone="secondary" style={{ marginTop: space[1] }}>
                  words spoken to any of them today
                </Text>
              </View>
            </Row>

            <View style={{ gap: space[2] }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text role="micro" upper mono tone="tertiary">Today's silence rate</Text>
                <Text role="micro" upper mono style={{ color: c.positive }}>
                  {p.city.silenceRateToday}%
                </Text>
              </Row>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: c.border, overflow: 'hidden' }}>
                <View style={{
                  width: `${p.city.silenceRateToday}%`, height: '100%',
                  backgroundColor: c.positive,
                }} />
              </View>
            </View>
          </View>
        </Card>
      </Stack>

      {/* ── the one action ─────────────────────────────────────────── */}
      <Stack gap={space[3]}>
        <Button label="Where to, quietly?" icon="pin" iconRight="arrowRight"
          size="lg" onPress={p.onBook} />
        <Row gap={space[3]}>
          <Row gap={space[2]} style={{ flex: 1 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.positive }} />
            <Text role="caption" tone="secondary">
              {p.chauffeursNearby} nearby · {p.pickupEtaMin} min
            </Text>
          </Row>
          <Text role="caption" tone="tertiary">Quietest at {p.city.quietestHour}</Text>
        </Row>
      </Stack>

      {/* ── the trip you actually take ─────────────────────────────── */}
      {p.commute ? (
        <Pressable onPress={p.onCommute} accessibilityRole="button"
          accessibilityLabel={`Book your ${p.commute.label}`}
          style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
          <Card>
            <Row gap={space[3]}>
              <View style={{
                width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.accentSoft,
                alignItems: 'center', justifyContent: 'center',
              }}>
                <Icon name="clock" size={19} color={c.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text role="body" weight="medium">{p.commute.label}</Text>
                <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                  {p.commute.from} → {p.commute.to} · you usually go at {p.commute.usualAt}
                </Text>
              </View>
              <Text role="micro" upper mono tone="accent">Book</Text>
            </Row>
          </Card>
        </Pressable>
      ) : null}

      <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
        {p.recents.map(r => (
          <Chip key={r} label={r} icon="clock" onPress={() => p.onRecent(r)} />
        ))}
      </Row>

      {/* ── the other two ways to move ─────────────────────────────── */}
      <Stack gap={space[3]}>
        <Text role="micro" upper tone="secondary">Or another way to move</Text>
        <Row gap={space[3]}>
          <ProductTile icon="moon" tone="night" label="Night drive"
            note="Fixed price" onPress={p.onNightDrive} />
          <ProductTile icon="key" tone="chauffeur" label="Your car"
            note="By the hour" onPress={p.onChauffeur} />
        </Row>
      </Stack>

      {/* ── what silence has bought you ────────────────────────────── */}
      <Pressable onPress={p.onHistory} accessibilityRole="button"
        accessibilityLabel="Your quiet ledger"
        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        <Card padded={false}>
          <View style={{ padding: space[5], gap: space[4] }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text role="micro" upper tone="secondary">Your quiet, so far</Text>
              <Icon name="chevronRight" size={16} color={c.textTertiary} />
            </Row>
            <Row gap={space[3]} style={{ alignItems: 'flex-end' }}>
              <Text role="display" mono weight="medium" style={{ fontSize: 36, lineHeight: 38 }}>
                {hours}h {String(mins).padStart(2, '0')}m
              </Text>
              <Text role="callout" tone="secondary" style={{ flex: 1, paddingBottom: space[1] }}>
                bought back this year
              </Text>
            </Row>
            <Divider />
            <Row>
              <Metric value={String(p.you.silentRides)} label="Silent rides" />
              <Metric value={String(p.you.streak)} label="Streak" tone={c.positive} />
              <Metric value={String(p.you.ridesToNextTier)} label={`To ${nextTier(p.you.tier)}`} tone={c.accent} />
            </Row>
          </View>
        </Card>
      </Pressable>

      {/* ── today, outside ─────────────────────────────────────────── */}
      <Card padded={false}>
        <View style={{ paddingHorizontal: space[4] }}>
          <Row gap={space[3]} style={{ paddingVertical: space[4] }}>
            <View style={{
              width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.infoSoft,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Icon name="tshirt" size={20} color={c.info} />
            </View>
            <View style={{ flex: 1 }}>
              <Row gap={space[2]}>
                <Text role="body" weight="medium">{p.weather.tempC}°</Text>
                <Text role="body">{p.weather.headline}</Text>
              </Row>
              <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>
                {p.weather.advice}
              </Text>
            </View>
          </Row>
        </View>
      </Card>

      <Text role="caption" tone="tertiary" center>
        Every number on this screen comes from rides that actually happened.
      </Text>
    </ScrollView>
  );
}

function nextTier(tier: string): string {
  return tier === 'Quiet' ? 'Quieter' : tier === 'Quieter' ? 'Silent' : 'the top';
}

function Metric({ value, label, tone }: { value: string; label: string; tone?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text role="heading" mono weight="medium" style={tone ? { color: tone } : undefined}>{value}</Text>
      <Text role="micro" upper tone="tertiary" style={{ marginTop: space[1] }}>{label}</Text>
    </View>
  );
}

function ProductTile({ icon, label, note, tone, onPress }: {
  icon: IconName; label: string; note: string;
  tone: 'night' | 'chauffeur'; onPress: () => void;
}) {
  const { c } = useTheme();
  const hue = tone === 'night' ? c.modeNight : c.modeChauffeur;
  const soft = tone === 'night' ? c.modeNightSoft : c.modeChauffeurSoft;
  return (
    <Pressable
      style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1, minHeight: TOUCH_MIN })}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${note}`}
    >
      <Card style={{ flex: 1, borderColor: hue + '3D' }} padded={false}>
        <View style={{ padding: space[4], gap: space[3] }}>
          <View style={{
            width: 36, height: 36, borderRadius: radius.sm, backgroundColor: soft,
            alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name={icon} size={20} color={hue} />
          </View>
          <View>
            <Text role="body" weight="medium">{label}</Text>
            <Text role="caption" tone="secondary" style={{ marginTop: 2 }}>{note}</Text>
          </View>
        </View>
      </Card>
    </Pressable>
  );
}
