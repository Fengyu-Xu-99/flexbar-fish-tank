// Copied from claude-code-flexbar so the two plugins agree. Reads the session state that claude-code-mac-notify's hooks write to
// ~/.claude/menubar/<session_id>.json. We are a SECOND consumer of that
// directory; the notify repo owns it and we never write to it.
//
// The derive/rank rules below are a faithful port of ClaudeWatchMenu.swift
// (loadRows at :72-106, rank at :31-43) so the Flexbar and the menu bar always
// agree about what a session is doing.

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** A "working" session goes quiet after this and shows as idle. */
export const IDLE_SECS = 90;
/** Files untouched this long belong to a session that is gone. */
export const STALE_SECS = 4 * 3600;

export type Effective = 'waiting' | 'review' | 'working' | 'idle';

/** Exactly the 7 fields menubar.sh writes. All required, like the Swift decoder. */
export type Session = {
  session: string;
  project: string;
  cwd: string;
  name: string;
  status: string;
  label: string;
  ts: number; // unix SECONDS, not millis
  /**
   * A name the user typed in the menu bar app's Rename. Optional, and stored
   * separately from `name` because menubar.sh rewrites `name` from the
   * conversation title on every low-frequency event.
   */
  customName?: string;
};

/** What a tile shows: your name, else the conversation title, else the folder. */
export function displayName(s: Session): string {
  return s.customName || s.name || s.project;
}

export type Row = {
  s: Session;
  effective: Effective;
  age: number;
  /** Transcript size in bytes, when known. Drives the fish's size. */
  bytes?: number;
};

/** Things that need you float left. */
const RANK: Record<Effective, number> = {
  waiting: 0,
  review: 1,
  working: 2,
  idle: 3,
};

function stateDir(): string {
  // FlexDesigner is an Electron GUI app and does not inherit a login shell, so
  // this env var is usually unset in practice. The default is what matters.
  return (
    process.env.CLAUDE_MENUBAR_DIR || join(homedir(), '.claude', 'menubar')
  );
}

/**
 * Is the hook script that writes our input actually installed? It ships in
 * claude-code-mac-notify behind a SEPARATE optional installer (install-menu.sh),
 * so its absence is a real and common case, not an error. Used only to pick
 * which empty-state message to show.
 */
/**
 * "waiting" and "review" are STICKY: they never age out, they sit until you act.
 * Only "working" (and any unknown status) ages to idle.
 */
export function derive(status: string, age: number): Effective {
  switch (status) {
    case 'waiting':
      return 'waiting';
    case 'review':
      return 'review';
    case 'idle':
    case 'reviewed':
      return 'idle';
    default:
      return age > IDLE_SECS ? 'idle' : 'working';
  }
}

export function formatAge(seconds: number): string {
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function isSession(v: any): v is Session {
  return (
    !!v &&
    typeof v === 'object' &&
    typeof v.session === 'string' &&
    typeof v.project === 'string' &&
    typeof v.cwd === 'string' &&
    typeof v.name === 'string' &&
    typeof v.status === 'string' &&
    typeof v.label === 'string' &&
    typeof v.ts === 'number'
  );
}

/**
 * Every live session, most urgent first. `now` is injected so this is testable.
 *
 * Deliberately tolerant: no locking exists anywhere in this design, so a torn
 * read, a file deleted between readdir and readFile, or a missing directory are
 * all normal and just mean "skip it, try again next tick".
 */
export function readSessions(dir = stateDir(), now = Date.now() / 1000): Row[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return []; // no directory yet is normal, not an error
  }

  const rows: Row[] = [];
  for (const entry of entries) {
    // Exactly the Swift's hasSuffix(".json"): keeps out the .{sid}.{pid}.tmp
    // files menubar.sh writes and the zero-byte sound.off mute flag.
    if (!entry.endsWith('.json')) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, entry), 'utf8'));
    } catch {
      continue;
    }
    if (!isSession(parsed)) continue;

    const age = now - parsed.ts;
    // Filter, never unlink. ClaudeWatchMenu owns staleness GC and we won't race it.
    if (age > STALE_SECS) continue;

    rows.push({ s: parsed, effective: derive(parsed.status, age), age });
  }

  return rows.sort((a, b) =>
    RANK[a.effective] !== RANK[b.effective]
      ? RANK[a.effective] - RANK[b.effective]
      : b.s.ts - a.s.ts
  );
}
