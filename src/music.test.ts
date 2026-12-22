import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseMusic } from './music.ts';

test('parseMusic: playing with and without a tagged bpm, paused, not running', () => {
  assert.deepEqual(parseMusic('playing|128\n'), { playing: true, bpm: 128 });
  assert.deepEqual(parseMusic('playing|0'), { playing: true, bpm: 110 });
  assert.deepEqual(parseMusic('paused'), { playing: false, bpm: 0 });
  assert.deepEqual(parseMusic('notrunning'), { playing: false, bpm: 0 });
  assert.deepEqual(parseMusic(''), { playing: false, bpm: 0 });
});
