import assert from 'node:assert/strict';
import test from 'node:test';

import { palette } from '../constants/Colors.ts';

function luminance(hex) {
  const values = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255);
  const linear = values.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort((left, right) => right - left);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('theme text and semantic foreground tokens meet WCAG AA contrast', () => {
  const pairs = [
    [palette.light.text, palette.light.background],
    [palette.light.text, palette.light.surface],
    [palette.light.muted, palette.light.background],
    [palette.light.muted, palette.light.surfaceAlt],
    [palette.light.primary, palette.light.primarySoft],
    [palette.light.orange, palette.light.orangeSoft],
    [palette.light.red, palette.light.redSoft],
    [palette.light.onPrimary, palette.light.primary],
    [palette.light.onPrimarySelected, palette.light.primarySelected],
    [palette.light.onDanger, palette.light.red],
    [palette.dark.text, palette.dark.background],
    [palette.dark.text, palette.dark.surface],
    [palette.dark.muted, palette.dark.surfaceAlt],
    [palette.dark.primary, palette.dark.primarySoft],
    [palette.dark.orange, palette.dark.orangeSoft],
    [palette.dark.red, palette.dark.redSoft],
    [palette.dark.onPrimary, palette.dark.primary],
    [palette.dark.onPrimarySelected, palette.dark.primarySelected],
    [palette.dark.onDanger, palette.dark.red],
  ];

  for (const [foreground, background] of pairs) {
    assert.ok(
      contrastRatio(foreground, background) >= 4.5,
      `${foreground} on ${background} must meet 4.5:1`,
    );
  }
});
