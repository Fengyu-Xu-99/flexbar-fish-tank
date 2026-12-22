// Writes preview.png: both themes, frames half a second apart, a tap, the
// visitors, weather, dusk and night, and a 2x zoom. Not shipped.   npm run preview

import { writeFileSync } from 'node:fs';

import { loadImage } from '@napi-rs/canvas';

import { newCanvas, renderFrame, THEMES } from './render.ts';
import {
  createWorld,
  spawnVisitor,
  step,
  syncSessions,
  type VisitorKind,
} from './sim.ts';

const W = 2170;
const H = 60;
const GAP = 6;
const ZX = 300;
const ZW = 700;

const rows: Array<{ label: string; img: Buffer }> = [];
for (const theme of THEMES) {
  const world = createWorld(W, H, 7, 6);
  // One fish per session status, so the preview shows every colour.
  syncSessions(
    world,
    // One fish per status plus four more review fish, to judge how
    // distinguishable same-colour fish are.
    (
      [
        'waiting',
        'working',
        'review',
        'idle',
        'review',
        'review',
        'review',
        'review',
      ] as const
    ).map((e, i) => ({
      s: {
        session: `session-${i}-${e}`,
        project: '',
        cwd: '',
        name: [
          'Fix the tank',
          'Weekly report',
          'QBO sync',
          'Old chat',
          'Flow review',
          'Dup leads',
          'Deck',
          'Long one',
        ][i],
        status: e,
        label: '',
        ts: 0,
      },
      effective: e,
      age: 0,
      bytes: [0, 2, 5, 12, 25, 1, 8, 40][i] * 1048576,
    }))
  );
  for (let i = 0; i < 15 * 14; i++) step(world, 1 / 15); // settle 14 s, session fish enter from up to 330 px out
  const canvas = newCanvas(W, H);
  for (let i = 0; i < 3; i++) {
    renderFrame(canvas, world, theme);
    rows.push({
      label: `${theme} t+${i * 0.5}s`,
      img: canvas.toBuffer('image/png'),
    });
    for (let k = 0; k < 7; k++) step(world, 1 / 15);
  }
  for (const kind of ['shark', 'sub', 'crab'] as VisitorKind[]) {
    world.visitors = [];
    spawnVisitor(world, kind);
    world.visitors[0].x = 700;
    world.visitors[0].vx = Math.abs(world.visitors[0].vx);
    for (let k = 0; k < 15; k++) step(world, 1 / 15);
    renderFrame(canvas, world, theme);
    rows.push({
      label: `${theme} visitor: ${kind}`,
      img: canvas.toBuffer('image/png'),
    });
  }
  world.labelsUntil = world.t + 4;
  step(world, 1 / 15);
  renderFrame(canvas, world, theme);
  rows.push({
    label: `${theme} after a tap: names`,
    img: canvas.toBuffer('image/png'),
  });
  world.labelsUntil = 0;
  world.visitors = [];
  for (const sky of ['rain', 'storm', 'snow'] as const) {
    world.sky = sky;
    step(world, 1 / 15);
    if (sky === 'storm') world.t = Math.floor(world.t / 12) * 12 + 0.1; // mid-strike
    renderFrame(canvas, world, theme);
    rows.push({
      label: `${theme} weather: ${sky}`,
      img: canvas.toBuffer('image/png'),
    });
  }
  world.sky = 'clear';
  if (theme === 'classic')
    for (const [label, light] of [
      ['dusk', 0.5],
      ['night', 0],
    ] as const) {
      renderFrame(canvas, world, theme, light);
      rows.push({
        label: `classic ${label}`,
        img: canvas.toBuffer('image/png'),
      });
    }
}

const sheet = newCanvas(
  W,
  rows.length * (H + GAP) + THEMES.length * (2 * H + GAP)
);
const ctx = sheet.getContext('2d');
ctx.fillStyle = '#000';
ctx.fillRect(0, 0, sheet.width, sheet.height);
let y = 0;
for (const row of rows) {
  ctx.drawImage(await loadImage(row.img), 0, y);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '11px Arial';
  ctx.fillText(row.label, 6, y + 10);
  y += H + GAP;
}
ctx.imageSmoothingEnabled = false;
for (const [i, theme] of THEMES.entries()) {
  const first = rows.findIndex(r => r.label.startsWith(theme));
  ctx.drawImage(
    await loadImage(rows[first + 3].img),
    ZX,
    0,
    ZW,
    H,
    0,
    y,
    ZW * 2,
    H * 2
  );
  ctx.fillStyle = '#888';
  ctx.font = '14px Arial';
  ctx.fillText(
    `${theme}: 2x zoom of x=${ZX}..${ZX + ZW}, last frame`,
    ZW * 2 + 20,
    y + 30
  );
  y += 2 * H + GAP;
  void i;
}
writeFileSync('preview.png', sheet.toBuffer('image/png'));
console.log(`preview.png ${sheet.width}x${sheet.height}`);
