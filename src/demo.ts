// Writes docs/demo.gif for the README: both themes side by side in time, the
// same sessions, 9 s at 10 fps. The world is 600 px wide so every fish stays in
// frame, drawn at 1.5x.
// Swim, then a tap shows the names, then a shark. Not shipped.   npm run demo
import { writeFileSync } from 'node:fs';

import gifenc from 'gifenc';

import { newCanvas, renderFrame, THEMES } from './render.ts';
import { createWorld, spawnVisitor, step, syncSessions } from './sim.ts';

const { applyPalette, GIFEncoder, quantize } = gifenc;

const W = 600;
const H = 60;
const Z = 1.5;
const GAP = 6;
const FPS = 10;
const SECS = 9;

const rows = (['waiting', 'working', 'review', 'idle', 'working'] as const).map(
  (e, i) => ({
    s: {
      session: `session-${i}-${e}`,
      project: '',
      cwd: '',
      name: [
        'Fix the tank',
        'Weekly report',
        'QBO sync',
        'Old chat',
        'Deck',
        'Dup leads',
      ][i],
      status: e,
      label: '',
      ts: 0,
    },
    effective: e,
    age: 0,
    bytes: [0, 2, 5, 12, 25][i] * 1048576,
  })
);

const worlds = THEMES.map(() => {
  const world = createWorld(W, H, 7, 3);
  syncSessions(world, rows);
  for (let i = 0; i < 15 * 14; i++) step(world, 1 / 15); // let the fish settle in
  return world;
});

const strip = newCanvas(W, H);
const out = newCanvas(W * Z, (H * Z + GAP) * THEMES.length - GAP);
const octx = out.getContext('2d');
octx.imageSmoothingEnabled = false;
const gif = GIFEncoder();

for (let i = 0; i < FPS * SECS; i++) {
  octx.fillStyle = '#000';
  octx.fillRect(0, 0, out.width, out.height);
  for (const [k, theme] of THEMES.entries()) {
    const world = worlds[k];
    if (i === FPS * 2.5) world.labelsUntil = world.t + 3;
    if (i === FPS * 5) spawnVisitor(world, 'shark');
    step(world, 1 / FPS);
    renderFrame(strip, world, theme);
    // ponytail: canvas-to-canvas drawImage leaks ~0.4 MB per call; fine for 180 frames in a one-shot script.
    octx.drawImage(strip, 0, 0, W, H, 0, k * (H * Z + GAP), W * Z, H * Z);
  }
  const { data } = octx.getImageData(0, 0, out.width, out.height);
  const palette = quantize(data, 256);
  gif.writeFrame(applyPalette(data, palette), out.width, out.height, {
    palette,
    delay: 1000 / FPS,
  });
}
gif.finish();
writeFileSync('docs/demo.gif', gif.bytes());
console.log(
  `docs/demo.gif ${out.width}x${out.height}, ${FPS * SECS} frames, ${(gif.bytes().length / 1048576).toFixed(2)} MB`
);
