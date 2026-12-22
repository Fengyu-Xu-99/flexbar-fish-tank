import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { mergeRows, readAppSessions } from './app.ts';

test('app sessions: parked group, open turn, needsUser, archived', () => {
  const root = mkdtempSync(join(tmpdir(), 'tank-app-'));
  const cfg = join(root, 'config.json');
  const dir = join(root, 'sessions', 'org', 'user');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    cfg,
    JSON.stringify({
      preferences: {
        epitaxyPrefs: {
          'dframe-group-scopes': {
            org: {
              a: [
                { id: 'g1', name: 'In Progress' },
                { id: 'g2', name: 'Complete' },
              ],
              b: {
                'code:local_p': 'g1',
                'code:local_c': 'g2',
                'cowork:local_x': 'g1',
              },
            },
          },
        },
      },
    })
  );
  const now = 1_000_000;
  const file = (id: string, extra: object) =>
    writeFileSync(
      join(dir, `${id}.json`),
      JSON.stringify({
        sessionId: id,
        title: id,
        lastActivityAt: (now - 3600) * 1000,
        ...extra,
      })
    );
  file('local_p', { cliSessionId: 'cli-p' }); // parked, quiet
  file('local_c', {}); // complete: not shown
  file('local_o', { turnOpenAt: 5 }); // turn open, not in a group
  file('local_w', { turnWrapUp: { needsUser: true }, turnOpenAt: 5 });
  file('local_a', { turnOpenAt: 5, isArchived: true });
  const rows = readAppSessions(cfg, join(root, 'sessions'), now);
  const by = Object.fromEntries(rows.map(r => [r.s.session, r.effective]));
  assert.deepEqual(by, {
    'cli-p': 'review',
    local_o: 'working',
    local_w: 'waiting',
  });

  const merged = mergeRows(
    [
      {
        s: { ...rows[0].s, session: 'cli-p', status: 'working' },
        effective: 'working',
        age: 0,
      },
    ],
    rows
  );
  assert.equal(merged.find(r => r.s.session === 'cli-p')?.effective, 'working');
  assert.equal(merged.length, 3);
});
