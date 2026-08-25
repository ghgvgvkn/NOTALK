// The design system's own tests. A system that isn't enforced becomes a
// suggestion, and then it becomes 14 font sizes again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { control, elevation, space, TOUCH_MIN, type } from '../src/theme/tokens.ts';
import {
  greetingForHour, morning, night, palettes, themeForHour, type Palette,
} from '../src/theme/colors.ts';

test('spacing stays an 8-point rhythm', () => {
  const values = Object.values(space);
  assert.ok(values.every(v => v === 0 || v % 4 === 0), 'every step is a multiple of 4');
  for (const odd of [9.5, 11, 13, 17, 21]) {
    assert.ok(!values.includes(odd as never), `${odd} is not a spacing value`);
  }
});

test('the type ramp is seven roles, descending, with baked line-heights', () => {
  const roles = Object.keys(type);
  assert.equal(roles.length, 7, 'a new size means the hierarchy is wrong, not the scale');
  const sizes = Object.values(type).map(t => t.fontSize);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a), 'strictly descending');
  assert.ok(Object.values(type).every(t => t.lineHeight > t.fontSize));
});

test('touch targets meet the platform minimum', () => {
  assert.equal(TOUCH_MIN, 44);
  assert.ok(control.height.md >= TOUCH_MIN, 'the default control clears 44pt');
  assert.ok(control.height.lg > control.height.md);
});

test('elevation has exactly three levels and flat really is flat', () => {
  assert.equal(Object.keys(elevation).length, 3);
  assert.equal(elevation.flat.shadowOpacity, 0);
  assert.ok(elevation.overlay.shadowRadius > elevation.raised.shadowRadius);
});

test('both themes expose the identical set of roles', () => {
  const a = Object.keys(night).sort();
  const b = Object.keys(morning).sort();
  assert.deepEqual(a, b, 'a role missing from one theme is a hole in the switch');
  assert.deepEqual(Object.keys(palettes), ['night', 'morning']);
  for (const p of [night, morning]) {
    for (const [role, value] of Object.entries(p)) {
      assert.ok(value != null && value !== '', `${role} has a value`);
    }
    assert.equal(p.accentGradient.length, 3, 'the one gradient is a 3-stop tuple');
  }
});

/** Relative luminance per WCAG 2.1. */
function luminance(hex: string): number {
  const m = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4]
    .map(i => parseInt(m.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('text passes WCAG AA against its own background, in both themes', () => {
  const cases: Array<[string, Palette]> = [['night', night], ['morning', morning]];
  for (const [name, p] of cases) {
    assert.ok(contrast(p.textPrimary, p.background) >= 4.5,
      `${name} primary text is readable`);
    assert.ok(contrast(p.textSecondary, p.background) >= 4.5,
      `${name} secondary text is readable — this is the one that usually fails`);
    assert.ok(contrast(p.textOnAccent, p.accent) >= 4.5,
      `${name} label on the primary button is readable`);
  }
});

test('every product hue stays legible on its own theme', () => {
  // The three services are told apart by colour, so each hue has to survive
  // its own ground. 3:1 is the WCAG bar for large text and UI components —
  // these are icon tints and short labels, never body copy.
  const cases: Array<[string, typeof night, string]> = [
    ['night.modeSilent', night, night.modeSilent],
    ['night.modeNight', night, night.modeNight],
    ['night.modeChauffeur', night, night.modeChauffeur],
    ['morning.modeSilent', morning, morning.modeSilent],
    ['morning.modeNight', morning, morning.modeNight],
    ['morning.modeChauffeur', morning, morning.modeChauffeur],
  ];
  for (const [name, palette, hue] of cases) {
    const ratio = contrast(hue, palette.background);
    assert.ok(ratio >= 3, `${name} scores ${ratio.toFixed(2)}:1 — needs 3:1`);
  }
});

test('the three services are actually distinguishable from each other', () => {
  // Same-looking hues would defeat the point of colouring them at all.
  for (const palette of [night, morning]) {
    const hues = [palette.modeSilent, palette.modeNight, palette.modeChauffeur];
    for (let i = 0; i < hues.length; i++) {
      for (let j = i + 1; j < hues.length; j++) {
        assert.notEqual(hues[i], hues[j], 'two services share a colour');
        assert.ok(
          hueDistance(hues[i], hues[j]) > 60,
          `${hues[i]} and ${hues[j]} are too close to tell apart`,
        );
      }
    }
  }
});

test('the clock picks the theme you would expect', () => {
  assert.equal(themeForHour(8), 'morning');
  assert.equal(themeForHour(13), 'morning');
  assert.equal(themeForHour(17), 'morning');
  assert.equal(themeForHour(18), 'night');
  assert.equal(themeForHour(23), 'night');
  assert.equal(themeForHour(3), 'night');
  assert.equal(themeForHour(5), 'night');
  assert.equal(themeForHour(6), 'morning');
});

/** Straight-line distance in RGB — crude, but enough to catch "these are twins". */
function hueDistance(a: string, b: string): number {
  const bytes = (hex: string) =>
    [0, 2, 4].map(i => parseInt(hex.replace('#', '').slice(i, i + 2), 16));
  const [r1, g1, b1] = bytes(a);
  const [r2, g2, b2] = bytes(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

test('the greeting matches the actual time of day', () => {
  assert.equal(greetingForHour(2), 'Still up');
  assert.equal(greetingForHour(8), 'Good morning');
  assert.equal(greetingForHour(11), 'Good morning');   // was "Good evening" on screen
  assert.equal(greetingForHour(14), 'Good afternoon');
  assert.equal(greetingForHour(19), 'Good evening');
  assert.equal(greetingForHour(23), 'Good evening');
});
