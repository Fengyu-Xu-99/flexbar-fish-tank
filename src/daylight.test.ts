import assert from 'node:assert/strict';
import { test } from 'node:test';

import { daylight, pickTheme } from './daylight.ts';

const at = (h: number, m = 0) => new Date(2026, 5, 1, h, m);

test('daylight: night, dawn ramp, day, dusk ramp', () => {
  assert.equal(daylight(at(3)), 0);
  assert.equal(daylight(at(6, 30)), 0.5);
  assert.equal(daylight(at(12)), 1);
  assert.equal(daylight(at(18, 30)), 0.5);
  assert.equal(daylight(at(23)), 0);
});

test('auto theme: classic before noon, cyber from noon; fixed choices never change', () => {
  assert.equal(pickTheme('auto', at(9)), 'classic');
  assert.equal(pickTheme('auto', at(11, 59)), 'classic');
  assert.equal(pickTheme('auto', at(12)), 'cyber');
  assert.equal(pickTheme('auto', at(16)), 'cyber');
  assert.equal(pickTheme('classic', at(16)), 'classic');
});
