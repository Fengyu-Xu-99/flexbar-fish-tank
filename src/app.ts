// Second source of fish: the Claude desktop app's own Code sessions. The app
// writes one JSON per session and keeps sidebar groups in its config. We read
// both, never write. Shape matches state.ts so the simulation has one input.
//
// What counts: every session in a sidebar group named "In Progress", plus any
// session with a turn open right now. Status: turn open = working, the app's
// own "needs you" box = waiting, otherwise a parked session = review.

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { IDLE_SECS, type Effective, type Row } from './state.ts';

const APP = join(homedir(), 'Library', 'Application Support', 'Claude');
const CONFIG_PATH = join(APP, 'claude_desktop_config.json');
const SESSIONS_DIR = join(APP, 'claude-code-sessions');
const GROUP_NAME = 'in progress';

/* eslint-disable @typescript-eslint/no-explicit-any */
function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** Session ids (code:local_...) filed under an "In Progress" sidebar group. */
function inProgressIds(configPath = CONFIG_PATH): Set<string> {
  const ids = new Set<string>();
  const scopes =
    readJson(configPath)?.preferences?.epitaxyPrefs?.['dframe-group-scopes'];
  for (const users of Object.values(scopes ?? {}) as any[]) {
    for (const val of Object.values(users ?? {}) as any[]) {
      if (!Array.isArray(val)) continue;
      const wanted = new Set(
        val
          .filter(g => String(g?.name).toLowerCase() === GROUP_NAME)
          .map(g => g.id)
      );
      for (const other of Object.values(users) as any[]) {
        if (Array.isArray(other) || typeof other !== 'object') continue;
        for (const [sid, gid] of Object.entries(other))
          if (wanted.has(gid) && sid.startsWith('code:')) ids.add(sid.slice(5));
      }
    }
  }
  return ids;
}

export function readAppSessions(
  configPath = CONFIG_PATH,
  dir = SESSIONS_DIR,
  now = Date.now() / 1000
): Row[] {
  const parked = inProgressIds(configPath);
  const rows: Row[] = [];
  let files: string[] = [];
  try {
    // <dir>/<org>/<user>/local_*.json
    for (const org of readdirSync(dir))
      for (const user of readdirSync(join(dir, org)))
        for (const f of readdirSync(join(dir, org, user)))
          if (f.startsWith('local_') && f.endsWith('.json'))
            files.push(join(dir, org, user, f));
  } catch {
    files = [];
  }
  for (const f of files) {
    const s = readJson(f);
    if (!s || s.isArchived) continue;
    const open = !!s.turnOpenAt;
    const age = now - Number(s.lastActivityAt || 0) / 1000;
    if (!open && !parked.has(s.sessionId)) continue;
    let effective: Effective = 'review';
    if (s.turnWrapUp?.needsUser) effective = 'waiting';
    else if (open || age < IDLE_SECS) effective = 'working';
    rows.push({
      s: {
        // Same id the CLI hooks use, so one session is one fish.
        session: s.cliSessionId || s.sessionId,
        project: '',
        cwd: String(s.cwd ?? ''),
        name: String(s.title ?? ''),
        status: effective,
        label: '',
        ts: Number(s.lastActivityAt || 0) / 1000,
      },
      effective,
      age,
    });
  }
  return rows;
}

/** CLI hook rows win on status (they see permission prompts), app rows fill the rest. */
export function mergeRows(hooks: Row[], app: Row[]): Row[] {
  const byId = new Map(app.map(r => [r.s.session, r]));
  for (const h of hooks) {
    const a = byId.get(h.s.session);
    if (a && a.effective === 'waiting' && h.effective !== 'waiting') continue;
    byId.set(h.s.session, h);
  }
  return [...byId.values()];
}
