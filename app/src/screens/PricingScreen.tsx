// Prices, over the route they belong to. Same shape as "Where to?" — the map
// owns the screen and the sheet carries the decision, so collapsing it still
// leaves the price visible in the peek.

import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { space } from '../theme/tokens.ts';
import {
  Badge, Button, Card, Chip, Field, MapCanvas, Row, Sheet, Stack, Text, useTheme,
} from '../components/index.ts';

const TIERS = [
  {
    key: 'std', name: 'Standard', tag: null,
    fleet: 'Everyday cars · silent chauffeur',
    price: 'JD 4.25', eta: '4 min', silence: '96%',
  },
  {
    key: 'prm', name: 'Premium', tag: 'Most booked',
    fleet: 'RAV4 Hybrid · BYD Destroyer 05 class',
    price: 'JD 5.95', eta: '3 min', silence: '98%',
  },
  {
    key: 'xpr', name: 'Extra Premium', tag: 'Your playlist',
    fleet: 'BMW X5 class · cabin tuned for quiet',
    price: 'JD 7.20', eta: '6 min', silence: '99%',
  },
];
const PLAYLISTS = ['Midnight in Amman', 'Slow Nights', 'Arabic Classics'];

export function PricingScreen({ onBack, onRequest }: { onBack: () => void; onRequest: () => void }) {
  const { c } = useTheme();
  const [expanded, setExpanded] = useState(true);
  const [tier, setTier] = useState('prm');
  const [playlist, setPlaylist] = useState(PLAYLISTS[0]);
  const sel = TIERS.find(t => t.key === tier) ?? TIERS[1];

  return (
    <View style={{ flex: 1 }}>
      <MapCanvas
        style={{ flex: 1 }}
        pins={[{ x: 20, y: 64, label: 'ABDOUN CIRCLE' }, { x: 58, y: 22, label: 'THE BOULEVARD' }]}
      />

      <View style={{ position: 'absolute', top: space[9], left: space[5], right: space[5], gap: space[3] }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Button label="Back" intent="secondary" size="sm" full={false} icon="arrowLeft" onPress={onBack} />
          <Badge label="7.2 km · 18 min" tone="info" />
        </Row>
      </View>

      <Sheet
        expanded={expanded}
        onToggle={() => setExpanded(e => !e)}
        hint={expanded ? 'Your price' : `${sel.price} · ${sel.name} · ${sel.eta} away`}
      >
        <Stack gap={space[2]}>
          <Text role="title" display>Your price, your car.</Text>
          <Text role="callout" tone="secondary">
            Every class is silent. The difference is the car — and the soundtrack.
          </Text>
        </Stack>

        <Stack gap={space[3]}>
          {TIERS.map(t => {
            const on = tier === t.key;
            return (
              <Pressable key={t.key} onPress={() => setTier(t.key)}
                accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Card style={{
                  borderColor: on ? c.accent : c.border,
                  backgroundColor: on ? c.accentSoft : c.surface,
                }}>
                  <Row gap={space[3]} style={{ alignItems: 'flex-start' }}>
                    <View style={{ flex: 1, gap: space[1] }}>
                      <Row gap={space[2]}>
                        <Text role="body" weight="semibold">{t.name}</Text>
                        {t.tag ? <Badge label={t.tag} tone={on ? 'accent' : 'neutral'} /> : null}
                      </Row>
                      <Text role="caption" tone="secondary">{t.fleet}</Text>
                      <Row gap={space[3]} style={{ marginTop: space[1] }}>
                        <Text role="micro" mono tone="tertiary">{t.eta.toUpperCase()} AWAY</Text>
                        <Text role="micro" mono style={{ color: c.positive }}>
                          {t.silence} PERFECTLY SILENT
                        </Text>
                      </Row>
                    </View>
                    <Text role="heading" mono weight="medium"
                      style={{ color: on ? c.accent : c.textPrimary }}>{t.price}</Text>
                  </Row>
                </Card>
              </Pressable>
            );
          })}
        </Stack>

        {tier === 'xpr' ? (
          <Card>
            <Stack gap={space[3]}>
              <Row gap={space[2]}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.positive }} />
                <Text role="callout" tone="secondary" style={{ flex: 1 }}>
                  Spotify connected — pick tonight's playlist · + JD 1.50
                </Text>
              </Row>
              <Row gap={space[2]} style={{ flexWrap: 'wrap' }}>
                {PLAYLISTS.map(p => (
                  <Chip key={p} label={p} tone="positive" icon="music"
                    selected={playlist === p} onPress={() => setPlaylist(p)} />
                ))}
              </Row>
              <Field placeholder="…or paste any link — Spotify, Anghami, YouTube" icon="music" />
            </Stack>
          </Card>
        ) : null}

        <Card padded={false}>
          <View style={{ paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text role="caption" tone="secondary">Fare for this route</Text>
              <Text role="caption" mono>{sel.price}</Text>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text role="caption" tone="secondary">Waiting after 5 min</Text>
              <Text role="caption" mono tone="secondary">JD 0.10 / min</Text>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text role="caption" tone="secondary">Surge tonight</Text>
              <Text role="caption" mono style={{ color: c.positive }}>None</Text>
            </Row>
          </View>
        </Card>

        <Button label={`Request your chauffeur — ${sel.price}`} size="lg" onPress={onRequest} />
        <Text role="caption" tone="tertiary" center>
          Price is fixed now. Only a stop you add changes it.
        </Text>
      </Sheet>
    </View>
  );
}
