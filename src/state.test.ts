// The only runnable check in the project: the state reader and the one text
// helper. Everything else is either copied from a proven reference plugin or
// verified by looking at the bar.
//
//   npm run check

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  derive,
  displayName,
  formatAge,
  readSessions,
  type Session,
} from './state.ts';

const NOW = 1_700_000_000;

function session(over: Partial<Session> = {}): Session {
  return {
    session: 'sid',
    project: 'code',
    cwd: '/tmp/code',
    name: 'code',
    status: 'working',
    label: 'working',
    ts: NOW,
    ...over,
  };
}

/** A throwaway state dir. Never point the tests at the real ~/.claude/menubar. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'ccfb-'));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

function dirOf(sessions: Session[]): string {
  return fixture(
    Object.fromEntries(
      sessions.map(s => [`${s.session}.json`, JSON.stringify(s)])
    )
  );
}

test('working ages to idle at IDLE_SECS, not before', () => {
  assert.equal(derive('working', 89), 'working');
  assert.equal(derive('working', 91), 'idle');
});

test('waiting and review are sticky: they never age out', () => {
  assert.equal(derive('waiting', 10_000), 'waiting');
  assert.equal(derive('review', 10_000), 'review');
});

test('idle and reviewed both read as idle', () => {
  assert.equal(derive('idle', 0), 'idle');
  assert.equal(derive('reviewed', 0), 'idle');
});

test('an unknown status behaves like working', () => {
  assert.equal(derive('something-new', 10), 'working');
  assert.equal(derive('something-new', 999), 'idle');
});

test('rows sort waiting, review, working, idle, newest first within a rank', () => {
  const dir = dirOf([
    session({ session: 'a', project: 'idle-one', status: 'reviewed' }),
    session({ session: 'b', project: 'working-old', ts: NOW - 10 }),
    session({ session: 'c', project: 'review-one', status: 'review' }),
    session({ session: 'd', project: 'working-new', ts: NOW - 5 }),
    session({ session: 'e', project: 'waiting-one', status: 'waiting' }),
  ]);
  assert.deepEqual(
    readSessions(dir, NOW).map(r => r.s.project),
    ['waiting-one', 'review-one', 'working-new', 'working-old', 'idle-one']
  );
});

test('a session older than STALE_SECS is absent, and is NOT deleted', () => {
  const stale = session({ session: 'old', ts: NOW - 5 * 3600 });
  const dir = dirOf([stale, session({ session: 'live' })]);
  assert.deepEqual(
    readSessions(dir, NOW).map(r => r.s.session),
    ['live']
  );
  // ClaudeWatchMenu owns staleness GC; racing it is how you lose a file.
  assert.deepEqual(readSessions(dir, NOW - 5 * 3600).length, 2);
});

test('malformed and incomplete files are skipped, siblings still returned', () => {
  const dir = fixture({
    'good.json': JSON.stringify(session({ session: 'good' })),
    'torn.json': '{"session":"torn","proj', // caught mid-write
    'partial.json': JSON.stringify({ session: 'partial', project: 'x' }), // missing fields
  });
  assert.deepEqual(
    readSessions(dir, NOW).map(r => r.s.session),
    ['good']
  );
});

test('sound.off and .tmp files are ignored', () => {
  const dir = fixture({
    'live.json': JSON.stringify(session({ session: 'live' })),
    'sound.off': '',
    '.live.4242.tmp': JSON.stringify(session({ session: 'nope' })),
  });
  assert.deepEqual(
    readSessions(dir, NOW).map(r => r.s.session),
    ['live']
  );
});

test('a missing state directory is normal, not an error', () => {
  assert.deepEqual(readSessions('/nonexistent/menubar', NOW), []);
});

test('formatAge buckets', () => {
  assert.equal(formatAge(0), 'now');
  assert.equal(formatAge(59), 'now');
  assert.equal(formatAge(60), '1m');
  assert.equal(formatAge(3599), '59m');
  assert.equal(formatAge(3600), '1h');
});

// Budget below is the real one: a 360px tile minus padding and the dot. The age
// no longer sits on the title line, so the title gets 314px instead of 280px.
test('displayName prefers a rename, then the generated title, then the folder', () => {
  const base = session({ project: 'code', name: 'Flexbar Apple Music plugin' });
  assert.equal(displayName({ ...base, customName: 'Music bar' }), 'Music bar');
  assert.equal(displayName(base), 'Flexbar Apple Music plugin');
  assert.equal(displayName({ ...base, name: '' }), 'code');
  // An empty rename must not win, or clearing the field would blank the tile.
  assert.equal(
    displayName({ ...base, customName: '' }),
    'Flexbar Apple Music plugin'
  );
});

test('a customName in the state file survives the reader', () => {
  const s = session({ session: 'named' });
  const dir = fixture({
    'named.json': JSON.stringify({ ...s, customName: 'Music bar' }),
  });
  assert.equal(readSessions(dir, NOW)[0].s.customName, 'Music bar');
});
