import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  detailLine,
  glyphFor,
  parseForecast,
  skyFor,
  type Weather,
} from './weather.ts';

// Captured verbatim from api.weather.gov for Fort Lauderdale.
const REAL = {
  startTime: '2026-09-21T15:00:00-04:00',
  isDaytime: true,
  temperature: 82,
  temperatureUnit: 'F',
  probabilityOfPrecipitation: { unitCode: 'wmoUnit:percent', value: 79 },
  relativeHumidity: { unitCode: 'wmoUnit:percent', value: 88 },
  windSpeed: '8 mph',
  windDirection: 'S',
  shortForecast: 'Showers And Thunderstorms',
};

test('parses a real NWS period', () => {
  const w = parseForecast(REAL, 'Fort Lauderdale');
  assert.equal(w?.temperature, 82);
  assert.equal(w?.conditions, 'Showers And Thunderstorms');
  assert.equal(w?.precipChance, 79);
  assert.equal(w?.city, 'Fort Lauderdale');
});

test('unwraps the {unitCode, value} envelope, including null', () => {
  // NWS nulls probabilityOfPrecipitation.value routinely; it must not become NaN.
  const w = parseForecast(
    { ...REAL, probabilityOfPrecipitation: { value: null } },
    'X'
  );
  assert.equal(w?.precipChance, null);
  assert.equal(
    parseForecast({ ...REAL, probabilityOfPrecipitation: null }, 'X')
      ?.precipChance,
    null
  );
});

test('unusable periods yield null rather than throwing', () => {
  assert.equal(parseForecast(null, 'X'), null);
  assert.equal(parseForecast({}, 'X'), null);
  assert.equal(parseForecast({ temperature: 'warm' }, 'X'), null);
});

test('missing optional strings degrade to empty, not undefined', () => {
  const w = parseForecast({ temperature: 70 }, '');
  assert.equal(w?.conditions, '');
  assert.equal(w?.unit, 'F');
});

test('glyph picks the most specific match', () => {
  // The ordering bug this guards: "Showers And Thunderstorms" contains
  // "shower", so a rain-first check would draw an umbrella for a storm.
  assert.equal(glyphFor('Showers And Thunderstorms', true), 'ϟ');
  assert.equal(glyphFor('Slight Chance Rain Showers', true), '☂');
  assert.equal(glyphFor('Mostly Cloudy', true), '☁');
  assert.equal(glyphFor('Patchy Fog', true), '≈');
  assert.equal(glyphFor('Snow', true), '❄');
});

test('glyph is day/night aware only when clear', () => {
  assert.equal(glyphFor('Sunny', true), '☀');
  assert.equal(glyphFor('Clear', false), '☾');
  assert.equal(glyphFor('Mostly Cloudy', false), '☁');
});

test('unknown conditions get a neutral glyph, never a crash', () => {
  assert.equal(glyphFor('Volcanic Ash', true), '·');
  assert.equal(glyphFor('', true), '·');
});

const w = (over: Partial<Weather> = {}): Weather => ({
  temperature: 82,
  unit: 'F',
  conditions: 'Sunny',
  windSpeed: '8 mph',
  windDirection: 'S',
  precipChance: 79,
  isDaytime: true,
  city: 'Fort Lauderdale',
  ...over,
});

test('detail line omits trivial rain chance', () => {
  // In Florida a 10% chance is the default state; printing it every hour
  // trains you to stop reading the line.
  assert.ok(detailLine(w({ precipChance: 79 })).includes('79% rain'));
  assert.ok(!detailLine(w({ precipChance: 10 })).includes('rain'));
  assert.ok(!detailLine(w({ precipChance: null })).includes('rain'));
});

test('detail line skips missing parts without stray separators', () => {
  assert.equal(
    detailLine(w({ windSpeed: '', precipChance: null })),
    'Fort Lauderdale'
  );
  assert.equal(
    detailLine(w({ windSpeed: '', precipChance: null, city: '' })),
    ''
  );
  assert.equal(
    detailLine(w({ windDirection: '', precipChance: null })),
    'wind 8 mph · Fort Lauderdale'
  );
});

test('skyFor: storms beat rain, snow beats rain, chance of rain is still rain', () => {
  assert.equal(skyFor('Showers And Thunderstorms'), 'storm');
  assert.equal(skyFor('Rain And Snow'), 'snow');
  assert.equal(skyFor('Slight Chance Light Rain'), 'rain');
  assert.equal(skyFor('Mostly Cloudy'), 'cloud');
  assert.equal(skyFor('Sunny'), 'clear');
});
