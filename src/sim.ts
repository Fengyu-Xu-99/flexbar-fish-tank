// Pure simulation of the tank. No canvas, no clock: `step(world, dt)` advances
// it, so it runs in node --test and renders identically on the device and in
// the preview. Deterministic from a seed.

import { displayName, type Effective, type Row } from './state.ts';
import type { Sky } from './weather.ts';

export type Fish = {
  x: number;
  y: number;
  vx: number; // px/s, sign is facing direction
  size: number; // body length in px
  name?: string; // session fish only: shown on tap
  kind: number; // body style index, see BODIES in render.ts
  hue: number; // index into the theme palette
  phase: number; // wobble / tail offset
  targetY: number;
  /** Set on fish that stand for a Claude Code session. */
  session?: string;
  status?: Effective;
  leaving?: boolean; // session ended: swim off the edge, then removed
};
export type Bubble = {
  x: number;
  y: number;
  speed: number;
  r: number;
  phase: number;
};
type Plant = { x: number; h: number; phase: number };
export type VisitorKind = 'shark' | 'sub' | 'crab';
export type Visitor = { kind: VisitorKind; x: number; y: number; vx: number };

export type World = {
  w: number;
  h: number;
  t: number;
  fish: Fish[];
  bubbles: Bubble[];
  plants: Plant[];
  visitors: Visitor[];
  sky: Sky; // set from the forecast; render-only, fish do not care
  bpm: number; // 0 when nothing is playing; fish and bubbles move to it
  labelsUntil: number; // world.t until which session names are drawn (tap)
  rnd: () => number;
};

export const FLOOR_Y = 53; // sand / grid starts here
const SWIM_TOP = 10;
const SWIM_BOTTOM = FLOOR_Y - 6;
// ponytail: one visitor at a time, random timing so you never know when.
// Mean gap between visits, seconds. Lower it to see them more often.
const VISIT_MEAN_SECS = 15 * 60;
const SHARK_SCARE = 320; // px; fish closer than this flee

/** Small LCG so the preview and tests get the same tank every run. */
export function makeRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function createWorld(
  w: number,
  h: number,
  seed = 7,
  fishCount = 13
): World {
  const rnd = makeRandom(seed);
  const fish: Fish[] = Array.from({ length: fishCount }, (_, i) => {
    const hero = i < 2; // two big slow ones
    const size = hero ? 20 + rnd() * 4 : 10 + rnd() * 7;
    const y = SWIM_TOP + rnd() * (SWIM_BOTTOM - SWIM_TOP);
    return {
      x: rnd() * w,
      y,
      vx: (hero ? 14 + rnd() * 8 : 20 + rnd() * 30) * (rnd() < 0.5 ? -1 : 1),
      size,
      kind: i % 8,
      hue: i % 6,
      phase: rnd() * Math.PI * 2,
      targetY: y,
    };
  });
  const bubbles: Bubble[] = Array.from({ length: 16 }, () => ({
    x: rnd() * w,
    y: rnd() * FLOOR_Y,
    speed: 8 + rnd() * 10,
    r: 1 + rnd() * 1.5,
    phase: rnd() * 9,
  }));
  const plants: Plant[] = Array.from({ length: 10 }, () => ({
    x: rnd() * w,
    h: 14 + rnd() * 22,
    phase: rnd() * Math.PI * 2,
  }));
  return {
    w,
    h,
    t: 0,
    fish,
    bubbles,
    plants,
    visitors: [],
    sky: 'clear',
    bpm: 0,
    labelsUntil: 0,
    rnd,
  };
}

/** What each session status does to its fish: speed, and where it hangs. */
const STATUS: Record<Effective, { speed: number; depth: [number, number] }> = {
  waiting: { speed: 55, depth: [SWIM_TOP, 30] }, // up front, quick, hard to miss
  working: { speed: 24, depth: [SWIM_TOP, SWIM_BOTTOM] },
  review: { speed: 10, depth: [SWIM_TOP, 38] }, // slow drift
  idle: { speed: 5, depth: [SWIM_BOTTOM - 2, SWIM_BOTTOM] }, // sits on the sand
};

/**
 * One fish per Claude Code session. New sessions swim in from the left,
 * ended ones swim off, status changes retune the fish in place.
 */
/**
 * Fish size from how much has been said: transcript bytes on a log scale.
 * A fresh chat is 18 px, 5 MB about 30 px, 25 MB and up the full 40 px.
 */
export function sizeFor(bytes: number | undefined): number {
  const mb = Math.max(0, (bytes ?? 0) / 1048576);
  return Math.round(18 + 22 * Math.min(1, Math.log10(1 + mb) / Math.log10(26)));
}

/** Normal swimming speed: status speed times a per-fish pace of 0.8x to 1.2x,
 *  so five review fish spread out instead of swimming as one convoy. */
function cruise(f: Fish): number {
  return STATUS[f.status ?? 'working'].speed * (0.8 + (f.hue % 5) * 0.1);
}

export function syncSessions(world: World, rows: Row[]): void {
  const seen = new Set<string>();
  for (const r of rows) {
    const id = r.s.session;
    seen.add(id);
    let f = world.fish.find(x => x.session === id);
    if (!f) {
      let h = 0;
      for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      f = {
        // New sessions enter from whichever edge, staggered so a restart
        // with five sessions does not march them in as a convoy.
        // ponytail: drop in anywhere along the strip; no entrance animation.
        x: world.rnd() * world.w,
        y: 20,
        vx: 30,
        size: sizeFor(r.bytes),
        kind: h % 8,
        hue: h % 1000, // variant seed: shade and pace
        phase: (h % 100) / 16,
        targetY: 20,
        session: id,
      };
      if (world.rnd() < 0.5) f.vx = -30;
      world.fish.push(f);
    }
    if (f.status !== r.effective) {
      f.status = r.effective;
      const { depth } = STATUS[r.effective];
      // Same status, slightly different pace (0.8x to 1.2x), so five review
      // fish spread out instead of swimming as one overlapping convoy.
      f.vx = Math.sign(f.vx || 1) * cruise(f);
      f.targetY = depth[0] + world.rnd() * (depth[1] - depth[0]);
    }
    if (r.bytes !== undefined) f.size = sizeFor(r.bytes); // grows as the chat grows
    f.name = displayName(r.s);
    f.leaving = false;
  }
  for (const f of world.fish)
    if (f.session && !seen.has(f.session) && !f.leaving) {
      f.leaving = true;
      f.vx = Math.sign(f.vx || 1) * 70;
      f.targetY = 20;
    }
}

/** Send a visitor across the tank from a random side. */
export function spawnVisitor(world: World, kind: VisitorKind): void {
  const fromLeft = world.rnd() < 0.5;
  const speed = { shark: 85, sub: 22, crab: 9 }[kind];
  const y = { shark: 26, sub: 26, crab: FLOOR_Y - 4 }[kind];
  world.visitors.push({
    kind,
    x: fromLeft ? -120 : world.w + 120,
    y,
    vx: fromLeft ? speed : -speed,
  });
}

/** Drop food at x. Fish nearby will steer to it. */
/** Advance by dt seconds. Mutates and returns the world. */
export function step(world: World, dt: number): World {
  world.t += dt;
  const { w } = world;

  for (const f of world.fish) {
    // Occasionally pick a new depth; always drift toward the current target.
    if (!f.leaving && world.rnd() < dt * 0.15) {
      const [lo, hi] = f.status
        ? STATUS[f.status].depth
        : [SWIM_TOP, SWIM_BOTTOM];
      f.targetY = lo + world.rnd() * (hi - lo);
    }
    const shark = world.visitors.find(v => v.kind === 'shark');
    if (shark && Math.abs(shark.x - f.x) < SHARK_SCARE && !f.leaving) {
      // Bolt away from the shark, keeping the status speed as a floor.
      f.vx = Math.sign(f.x - shark.x || 1) * Math.max(Math.abs(f.vx), 75);
      f.targetY = f.y < 26 ? SWIM_TOP : SWIM_BOTTOM;
    }
    // A session fish still outside the glass swims in at a brisk pace whatever
    // its status, so an idle one does not take a minute to appear.
    const outside = f.session && !f.leaving && (f.x < 0 || f.x > w);
    if (f.session && !f.leaving && !outside) {
      // A scare leaves the fish fast; ease back to cruising speed once calm.
      const want = cruise(f);
      if (Math.abs(f.vx) > want)
        f.vx = Math.sign(f.vx) * Math.max(want, Math.abs(f.vx) - 20 * dt);
      // Turn around now and then mid-tank, so fish do not all shuttle glass
      // to glass as one pack. ponytail: random walk, no flocking model.
      if (world.rnd() < dt * 0.05) f.vx = -f.vx;
      // Two session fish on top of each other: the one on top moves up, the
      // other down, within its status band.
      const [lo, hi] = STATUS[f.status ?? 'working'].depth;
      for (const g of world.fish) {
        if (g === f || !g.session || g.leaving) continue;
        if (
          Math.abs(g.x - f.x) < (f.size + g.size) * 0.6 &&
          Math.abs(g.y - f.y) < 10
        )
          f.targetY = Math.min(hi, Math.max(lo, f.y + (f.y <= g.y ? -14 : 14)));
      }
    }
    // Music: everyone swims faster, more so for a fast track.
    const tempo = world.bpm ? 1.2 + Math.min(0.6, world.bpm / 300) : 1;
    f.x +=
      (outside ? Math.sign(f.vx) * Math.max(Math.abs(f.vx), 40) : f.vx) *
      tempo *
      dt;
    f.y += (f.targetY - f.y) * Math.min(1, dt * 0.8);
    // Turn around past the edges, re-entering from off-screen.
    if (f.leaving) continue; // keeps going, dropped below
    if (f.x > w + f.size && f.vx > 0) f.vx = -Math.abs(f.vx);
    if (f.x < -f.size && f.vx < 0) f.vx = Math.abs(f.vx);
  }

  world.fish = world.fish.filter(
    f => !f.leaving || (f.x > -40 && f.x < w + 40)
  );

  if (world.visitors.length === 0 && world.rnd() < dt / VISIT_MEAN_SECS) {
    const kinds: VisitorKind[] = ['shark', 'sub', 'crab'];
    spawnVisitor(world, kinds[Math.floor(world.rnd() * kinds.length)]);
  }
  for (const v of world.visitors) {
    // The crab scuttles: short bursts with pauses.
    const go = v.kind !== 'crab' || Math.sin(world.t * 1.3) > -0.2;
    if (go) v.x += v.vx * dt;
  }
  world.visitors = world.visitors.filter(v => v.x > -160 && v.x < w + 160);

  for (const b of world.bubbles) {
    b.y -= b.speed * dt;
    if (b.y < -2) {
      b.y = FLOOR_Y;
      b.x = world.rnd() * w;
    }
  }

  return world;
}
