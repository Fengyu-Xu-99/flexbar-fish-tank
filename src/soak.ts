// Soak: hammer sim + render + PNG encode with every feature on, many seeds.
// A native panic in @napi-rs/canvas kills the process, so this is the check
// for "the bar froze after N minutes". Run: node src/soak.ts [frames]
import { newCanvas, renderFrame, type Theme } from './render.ts';
import {
  createWorld,
  step,
  spawnVisitor,
  syncSessions,
  type World,
} from './sim.ts';
import type { Row } from './state.ts';
import type { Sky } from './weather.ts';

const FRAMES = Number(process.argv[2] ?? 100_000);
const SKIES: Sky[] = ['clear', 'cloud', 'rain', 'snow', 'storm'];
const STATUSES = ['waiting', 'working', 'review', 'idle'] as const;
const canvas = newCanvas(2170, 60);
let frames = 0;
let encodes = 0;
const t0 = Date.now();
for (let seed = 1; frames < FRAMES; seed++) {
  const world: World = createWorld(2170, 60, seed, 6);
  const rnd = world.rnd;
  const theme: Theme = seed % 2 ? 'classic' : 'cyber';
  const rows: Row[] = [];
  const last = { frame: 0, sky: 'clear', vis: '', rows: 0 };
  for (let i = 0; i < 20_000 && frames < FRAMES; i++, frames++) {
    const dt = rnd() < 0.02 ? 0.25 : 1 / 12;
    if (i % 150 === 0) {
      // churn sessions: add, drop, retune
      if (rnd() < 0.5 && rows.length < 8)
        rows.push({
          s: { session: `s${seed}-${i}` } as Row['s'],
          effective: STATUSES[i % 4],
          age: 0,
        });
      if (rnd() < 0.3 && rows.length)
        rows.splice(Math.floor(rnd() * rows.length), 1);
      for (const r of rows)
        if (rnd() < 0.3) r.effective = STATUSES[Math.floor(rnd() * 4)];
      syncSessions(world, rows);
      last.rows = rows.length;
    }
    if (i % 400 === 0 && world.visitors.length === 0) {
      const kind = (['shark', 'sub', 'crab'] as const)[Math.floor(rnd() * 3)];
      spawnVisitor(world, kind);
      last.vis = kind;
    }
    if (i % 500 === 0) {
      world.sky = SKIES[Math.floor(rnd() * SKIES.length)];
      world.bpm = [0, 110, 180, 40, 239][Math.floor(rnd() * 5)];
      last.sky = world.sky;
    }
    last.frame = i;
    step(world, dt);
    renderFrame(canvas, world, theme, rnd());
    if (i % 3 === 0) {
      canvas.toDataURL('image/png');
      encodes++;
    }
    if (frames % 10_000 === 0) {
      const m = process.memoryUsage();
      console.log(
        `${frames} frames ${encodes} encodes seed=${seed} ${theme} ` +
          `rss=${(m.rss / 1e6).toFixed(0)}MB ext=${(m.external / 1e6).toFixed(0)}MB ` +
          `${((Date.now() - t0) / 1000).toFixed(0)}s`
      );
    }
    // Keep a breadcrumb so a native abort still tells us the state.
    process.title = JSON.stringify(last);
  }
}
console.log(
  `OK ${frames} frames, ${encodes} encodes, ${((Date.now() - t0) / 1000).toFixed(0)}s`
);
