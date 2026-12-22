// Draws one frame of the world onto a canvas. Two themes, same simulation.
// Everything here is cosmetic; nothing in it changes where the fish are.

import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';

import {
  FLOOR_Y,
  makeRandom,
  type Fish,
  type Visitor,
  type World,
} from './sim.ts';

export type Theme = 'classic' | 'cyber';
export const THEMES: Theme[] = ['classic', 'cyber'];

/** Session fish are coloured by what the session is doing, not by theme. */
const STATUS_COLOR: Record<string, string> = {
  waiting: '#ffd23f',
  working: '#3ddc84',
  review: '#4fa3ff',
  idle: '#8a8f98',
};

/** Sand speckle positions are fixed per width so they do not shimmer frame to frame. */
const speckleCache = new Map<number, Array<[number, number]>>();
function speckles(w: number): Array<[number, number]> {
  let s = speckleCache.get(w);
  if (!s) {
    const rnd = makeRandom(3);
    s = Array.from({ length: Math.round(w / 5) }, () => [
      rnd() * w,
      FLOOR_Y + rnd() * (60 - FLOOR_Y),
    ]);
    speckleCache.set(w, s);
  }
  return s;
}

function background(
  ctx: SKRSContext2D,
  world: World,
  theme: Theme,
  light: number
): void {
  const { w, h, t } = world;
  if (theme === 'cyber') {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 30, 0, FLOOR_Y);
    g.addColorStop(0, 'rgba(0,240,255,0)');
    g.addColorStop(1, 'rgba(0,240,255,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 30, w, FLOOR_Y - 30);
    // Perspective grid floor, scrolling slowly so it reads as alive.
    ctx.strokeStyle = 'rgba(255,43,214,0.4)';
    ctx.lineWidth = 1;
    const shift = (t * 12) % 60;
    for (let gx = -200 - shift; gx < w + 200; gx += 60) {
      ctx.beginPath();
      ctx.moveTo(gx, h);
      ctx.lineTo(gx + 20, FLOOR_Y - 9);
      ctx.stroke();
    }
    for (const gy of [FLOOR_Y - 9, FLOOR_Y - 5, FLOOR_Y, h - 1]) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0b3d6b');
  g.addColorStop(1, '#041a33');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (light < 1) {
    // Night: the same water, darkened, with a moon and a few stars.
    ctx.fillStyle = `rgba(1,4,14,${0.65 * (1 - light)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(235,240,255,${1 - light})`;
    for (const [x, y] of speckles(w).slice(0, 60))
      ctx.fillRect(((x * 7) % w) + 1, (y * 3) % 12, 1, 1);
    ctx.beginPath();
    ctx.arc(w - 160, 11, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b3d6b';
    ctx.globalAlpha = 1 - light;
    ctx.beginPath();
    ctx.arc(w - 164, 9, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = `rgba(120,200,255,${0.07 * light})`;
  for (let x = -100; x < w; x += 230) {
    const o = Math.sin(t * 0.4 + x) * 6;
    ctx.beginPath();
    ctx.moveTo(x + o, 0);
    ctx.lineTo(x + 40 + o, 0);
    ctx.lineTo(x + 90 + o, h);
    ctx.lineTo(x + 20 + o, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#c9a86a';
  ctx.fillRect(0, FLOOR_Y, w, h - FLOOR_Y);
  ctx.fillStyle = '#e3c88f';
  for (const [x, y] of speckles(w)) ctx.fillRect(x, y, 1, 1);
}

function plants(ctx: SKRSContext2D, world: World, theme: Theme): void {
  const cyber = theme === 'cyber';
  ctx.strokeStyle = cyber ? '#b3ff00' : '#2e9e4f';
  ctx.lineWidth = 2;
  if (cyber) {
    ctx.shadowColor = '#b3ff00';
    ctx.shadowBlur = 5;
  }
  for (const p of world.plants) {
    for (const dx of [-4, 0, 4]) {
      const sw = Math.sin(world.t * 1.2 + p.phase + dx) * 4;
      ctx.beginPath();
      ctx.moveTo(p.x + dx, FLOOR_Y + 3);
      ctx.quadraticCurveTo(
        p.x + dx + sw,
        FLOOR_Y - p.h * 0.5,
        p.x + dx + sw * 1.8,
        FLOOR_Y - p.h * (0.8 + dx * 0.02)
      );
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
}

/** Mix a #rrggbb colour toward white (amt > 0) or black (amt < 0). */
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (c: number) =>
    Math.round(amt > 0 ? c + (255 - c) * amt : c * (1 + amt));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

type P = { cyber: boolean; detail: boolean; dark: string; light: string };
type Body = (ctx: SKRSContext2D, s: number, tail: number, p: P) => void;
type C = SKRSContext2D;

// Every part is filled, and outlined in cyber. Detail lines, eyes, gills and
// scales are drawn only for session fish; ambient fish stay plain silhouettes.
function part(ctx: C, p: P, draw: () => void) {
  ctx.beginPath();
  draw();
  ctx.closePath();
  ctx.fill();
  if (p.cyber) ctx.stroke();
}
function line(ctx: C, p: P, draw: () => void, width = 1) {
  if (!p.detail) return;
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = p.cyber ? p.light : p.dark;
  ctx.lineWidth = width;
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.restore();
}
/** Smooth body: a rounded head at +x tapering to the tail root at -x. */
function body(ctx: C, p: P, s: number, len: number, h: number, nose = 0.5) {
  part(ctx, p, () => {
    ctx.moveTo(-len * s, 0);
    ctx.bezierCurveTo(
      -len * s * 0.4,
      -h * s * 1.35,
      nose * s * 0.6,
      -h * s * 1.3,
      nose * s,
      0
    );
    ctx.bezierCurveTo(
      nose * s * 0.6,
      h * s * 1.3,
      -len * s * 0.4,
      h * s * 1.35,
      -len * s,
      0
    );
  });
}
/** Forked tail with curved lobes: root at x0, lobes reach x1. */
function forkTail(
  ctx: C,
  p: P,
  s: number,
  x0: number,
  x1: number,
  spread: number,
  tail: number
) {
  part(ctx, p, () => {
    ctx.moveTo(x0 * s, 0);
    ctx.quadraticCurveTo(
      (x0 + x1) * 0.5 * s,
      -s * 0.05,
      x1 * s,
      -s * (spread + tail)
    );
    ctx.quadraticCurveTo((x1 + 0.12) * s, 0, x1 * s, s * (spread - tail));
    ctx.quadraticCurveTo((x0 + x1) * 0.5 * s, s * 0.05, x0 * s, 0);
  });
}
/** Rounded fin: a hump from (x0,y0) to (x1,y0) bulging to yTip. */
function fin(
  ctx: C,
  p: P,
  s: number,
  x0: number,
  x1: number,
  y0: number,
  yTip: number,
  lean = 0
) {
  part(ctx, p, () => {
    ctx.moveTo(x0 * s, y0 * s);
    ctx.quadraticCurveTo((x0 + lean) * s, yTip * s, x1 * s, y0 * s);
  });
}
function eye(ctx: C, p: P, s: number, x: number, y: number, r: number) {
  if (!p.detail) return;
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = p.cyber ? '#ffffff' : '#111111';
  ctx.beginPath();
  ctx.arc(x * s, y * s, Math.max(1, r * s), 0, Math.PI * 2);
  ctx.fill();
  if (!p.cyber && s >= 22) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(
      (x + r * 0.4) * s,
      (y - r * 0.4) * s,
      Math.max(0.6, r * s * 0.35),
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  ctx.restore();
}
function gill(ctx: C, p: P, s: number, x: number, h: number) {
  line(ctx, p, () => {
    ctx.moveTo(x * s, -h * s);
    ctx.quadraticCurveTo((x - 0.1) * s, 0, x * s, h * s);
  });
}
function scales(ctx: C, p: P, s: number, x0: number, x1: number, h: number) {
  if (s < 26) return;
  line(
    ctx,
    p,
    () => {
      for (let x = x0; x < x1; x += 0.13)
        for (const y of [-h * 0.5, h * 0.5, 0]) {
          const xx = x + (y === 0 ? 0.065 : 0);
          ctx.moveTo((xx + 0.06) * s, y * s);
          ctx.arc(xx * s, y * s, 0.06 * s, 0, Math.PI, false);
        }
    },
    0.6
  );
}

/** Eight body styles, picked per fish by hash: teardrop, goldfish, clownfish,
 *  angelfish, betta, tang, guppy, tetra. All face +x; the caller flips. */
const BODIES: Body[] = [
  (ctx, s, t, p) => {
    forkTail(ctx, p, s, -0.42, -0.78, 0.26, t);
    fin(ctx, p, s, -0.2, 0.15, -0.2, -0.46, 0.05);
    body(ctx, p, s, 0.48, 0.24, 0.5);
    fin(ctx, p, s, -0.05, 0.18, 0.08, 0.3, 0.02);
    gill(ctx, p, s, 0.22, 0.14);
    scales(ctx, p, s, -0.3, 0.1, 0.2);
    eye(ctx, p, s, 0.33, -0.06, 0.055);
  },
  (ctx, s, t, p) => {
    part(ctx, p, () => {
      ctx.moveTo(-0.3 * s, 0);
      ctx.bezierCurveTo(
        -0.55 * s,
        -0.1 * s,
        -0.75 * s,
        -(0.5 + t) * s,
        -0.98 * s,
        -(0.36 + t) * s
      );
      ctx.quadraticCurveTo(-0.7 * s, -0.12 * s, -0.62 * s, 0);
      ctx.quadraticCurveTo(-0.7 * s, 0.12 * s, -0.98 * s, (0.36 - t) * s);
      ctx.bezierCurveTo(
        -0.75 * s,
        (0.5 - t) * s,
        -0.55 * s,
        0.1 * s,
        -0.3 * s,
        0
      );
    });
    fin(ctx, p, s, -0.15, 0.1, -0.26, -0.5, 0.0);
    body(ctx, p, s, 0.35, 0.3, 0.42);
    fin(ctx, p, s, -0.1, 0.1, 0.22, 0.42, 0.0);
    gill(ctx, p, s, 0.16, 0.16);
    scales(ctx, p, s, -0.2, 0.05, 0.26);
    eye(ctx, p, s, 0.26, -0.08, 0.06);
  },
  (ctx, s, t, p) => {
    part(ctx, p, () => {
      ctx.moveTo(-0.42 * s, 0);
      ctx.quadraticCurveTo(
        -0.6 * s,
        -(0.34 + t) * s,
        -0.78 * s,
        -(0.26 + t) * s
      );
      ctx.quadraticCurveTo(-0.68 * s, 0, -0.78 * s, (0.26 - t) * s);
      ctx.quadraticCurveTo(-0.6 * s, (0.34 - t) * s, -0.42 * s, 0);
    });
    fin(ctx, p, s, -0.3, 0.2, -0.22, -0.42, 0.0);
    fin(ctx, p, s, -0.3, 0.1, 0.22, 0.4, 0.0);
    body(ctx, p, s, 0.5, 0.25, 0.5);
    if (p.detail) {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.cyber
        ? 'rgba(255,255,255,0.35)'
        : 'rgba(255,255,255,0.85)';
      for (const x of [0.12, -0.2]) {
        ctx.beginPath();
        ctx.moveTo((x - 0.05) * s, -0.3 * s);
        ctx.quadraticCurveTo((x + 0.02) * s, 0, (x - 0.05) * s, 0.3 * s);
        ctx.lineTo((x + 0.05) * s, 0.3 * s);
        ctx.quadraticCurveTo((x + 0.12) * s, 0, (x + 0.05) * s, -0.3 * s);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    eye(ctx, p, s, 0.34, -0.06, 0.055);
  },
  (ctx, s, t, p) => {
    part(ctx, p, () => {
      ctx.moveTo(0.1 * s, -0.2 * s);
      ctx.quadraticCurveTo(-0.15 * s, -0.5 * s, -0.5 * s, -0.52 * s);
      ctx.quadraticCurveTo(-0.3 * s, -0.32 * s, -0.3 * s, -0.1 * s);
    });
    part(ctx, p, () => {
      ctx.moveTo(0.1 * s, 0.2 * s);
      ctx.quadraticCurveTo(-0.15 * s, 0.5 * s, -0.5 * s, 0.52 * s);
      ctx.quadraticCurveTo(-0.3 * s, 0.32 * s, -0.3 * s, 0.1 * s);
    });
    forkTail(ctx, p, s, -0.3, -0.58, 0.2, t);
    body(ctx, p, s, 0.32, 0.3, 0.38);
    line(
      ctx,
      p,
      () => {
        for (const x of [0.05, -0.15]) {
          ctx.moveTo(x * s, -0.32 * s);
          ctx.quadraticCurveTo((x - 0.04) * s, 0, x * s, 0.32 * s);
        }
      },
      1.4
    );
    eye(ctx, p, s, 0.24, -0.08, 0.055);
  },
  (ctx, s, t, p) => {
    part(ctx, p, () => {
      ctx.moveTo(-0.3 * s, 0);
      ctx.bezierCurveTo(
        -0.5 * s,
        -0.5 * s,
        -1.05 * s,
        -(0.45 + t) * s,
        -1.0 * s,
        0
      );
      ctx.bezierCurveTo(
        -1.05 * s,
        (0.45 - t) * s,
        -0.5 * s,
        0.5 * s,
        -0.3 * s,
        0
      );
    });
    part(ctx, p, () => {
      ctx.moveTo(0.15 * s, -0.18 * s);
      ctx.quadraticCurveTo(-0.3 * s, -0.75 * s, -0.5 * s, -0.3 * s);
      ctx.lineTo(-0.3 * s, -0.1 * s);
    });
    part(ctx, p, () => {
      ctx.moveTo(0.1 * s, 0.18 * s);
      ctx.quadraticCurveTo(-0.3 * s, 0.75 * s, -0.5 * s, 0.3 * s);
      ctx.lineTo(-0.3 * s, 0.1 * s);
    });
    body(ctx, p, s, 0.4, 0.2, 0.45);
    line(
      ctx,
      p,
      () => {
        for (let i = 0; i < 4; i++) {
          ctx.moveTo(-0.35 * s, 0);
          ctx.quadraticCurveTo(
            -0.6 * s,
            (i - 1.5) * 0.18 * s,
            -0.95 * s,
            (i - 1.5) * 0.26 * s
          );
        }
      },
      0.6
    );
    gill(ctx, p, s, 0.2, 0.12);
    eye(ctx, p, s, 0.3, -0.05, 0.05);
  },
  (ctx, s, t, p) => {
    forkTail(ctx, p, s, -0.38, -0.66, 0.2, t);
    part(ctx, p, () => {
      ctx.moveTo(0.2 * s, -0.22 * s);
      ctx.quadraticCurveTo(-0.1 * s, -0.55 * s, -0.42 * s, -0.12 * s);
    });
    part(ctx, p, () => {
      ctx.moveTo(0.1 * s, 0.24 * s);
      ctx.quadraticCurveTo(-0.15 * s, 0.52 * s, -0.42 * s, 0.1 * s);
    });
    body(ctx, p, s, 0.42, 0.32, 0.42);
    line(
      ctx,
      p,
      () => {
        ctx.moveTo(0.1 * s, -0.12 * s);
        ctx.quadraticCurveTo(-0.15 * s, -0.05 * s, -0.4 * s, 0.02 * s);
      },
      1.2
    );
    eye(ctx, p, s, 0.26, -0.1, 0.055);
  },
  (ctx, s, t, p) => {
    part(ctx, p, () => {
      ctx.moveTo(-0.25 * s, 0);
      ctx.quadraticCurveTo(
        -0.55 * s,
        -(0.55 + t) * s,
        -0.9 * s,
        -(0.3 + t) * s
      );
      ctx.quadraticCurveTo(-0.95 * s, 0, -0.9 * s, (0.3 - t) * s);
      ctx.quadraticCurveTo(-0.55 * s, (0.55 - t) * s, -0.25 * s, 0);
    });
    if (p.detail) {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.cyber ? p.light : p.dark;
      for (const [x, y] of [
        [-0.55, -0.15],
        [-0.7, 0.05],
        [-0.5, 0.15],
        [-0.75, -0.2],
      ]) {
        ctx.beginPath();
        ctx.arc(x * s, y * s, 0.04 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    fin(ctx, p, s, -0.15, 0.05, -0.17, -0.4, -0.05);
    body(ctx, p, s, 0.3, 0.18, 0.4);
    gill(ctx, p, s, 0.18, 0.1);
    eye(ctx, p, s, 0.27, -0.05, 0.05);
  },
  (ctx, s, t, p) => {
    forkTail(ctx, p, s, -0.5, -0.82, 0.22, t);
    fin(ctx, p, s, -0.15, 0.05, -0.15, -0.34, 0.0);
    fin(ctx, p, s, -0.2, 0.0, 0.14, 0.3, 0.0);
    body(ctx, p, s, 0.55, 0.16, 0.5);
    if (p.detail) {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = p.cyber ? p.light : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(1, s * 0.05);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.45 * s, 0);
      ctx.quadraticCurveTo(0, -0.04 * s, 0.35 * s, -0.02 * s);
      ctx.stroke();
      ctx.restore();
    }
    gill(ctx, p, s, 0.28, 0.1);
    eye(ctx, p, s, 0.38, -0.04, 0.045);
  },
];

function fish(ctx: SKRSContext2D, f: Fish, t: number, theme: Theme): void {
  const cyber = theme === 'cyber';
  // Only session fish get colour. Ambient fish are dim background shapes so
  // the two are never confused.
  // Session fish differ: body style (kind), a shade of the status colour and
  // pace, all from the session hash. Status stays readable: hue never changes.
  const v = f.hue;
  const color = f.status
    ? shade(STATUS_COLOR[f.status], ((v % 5) - 2) * 0.09)
    : cyber
      ? 'rgba(0,240,255,0.28)'
      : 'rgba(4,22,52,0.85)';
  const dir = Math.sign(f.vx) || 1;
  const s = f.size;
  // Tail beats faster for faster fish; bob is a gentle sine on the body.
  const tail = Math.sin(t * (6 + Math.abs(f.vx) / 8) + f.phase) * 0.25;
  const bob = Math.sin(t * 1.5 + f.phase) * 1.5;
  ctx.save();
  ctx.translate(f.x, f.y + bob);
  ctx.scale(dir, 1);
  if (cyber && f.status) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
  } else if (cyber) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
  } else {
    ctx.fillStyle = color;
  }
  if (cyber) ctx.lineJoin = 'round';
  BODIES[f.kind % BODIES.length](ctx, s, tail, {
    cyber,
    detail: !!f.status, // ambient fish stay plain silhouettes
    dark: 'rgba(0,0,0,0.35)',
    light: 'rgba(255,255,255,0.45)',
  });
  ctx.restore();
  // A session that needs you gets a blinking "!" over the fish.
  if (f.status === 'waiting' && Math.sin(t * 6) > -0.3) {
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', f.x, f.y + bob - s * 0.5);
  }
}

function visitor(
  ctx: SKRSContext2D,
  v: Visitor,
  t: number,
  theme: Theme
): void {
  const cyber = theme === 'cyber';
  const dir = Math.sign(v.vx) || 1;
  ctx.save();
  ctx.translate(v.x, v.y);
  ctx.scale(dir, 1);
  const outline = (color: string, fill: string, glow: string) => {
    ctx.strokeStyle = cyber ? glow : color;
    ctx.fillStyle = cyber ? 'rgba(0,0,0,0.6)' : fill;
    ctx.lineWidth = 1.5;
    if (cyber) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = 7;
    }
  };
  const shape = (draw: () => void) => {
    ctx.beginPath();
    draw();
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  if (v.kind === 'shark') {
    outline('#5a6b7a', '#7d8f9e', '#ff3b3b');
    const tail = Math.sin(t * 7) * 0.2;
    shape(() => ctx.ellipse(0, 0, 44, 11, 0, 0, Math.PI * 2));
    shape(() => {
      // tall dorsal fin
      ctx.moveTo(-4, -8);
      ctx.lineTo(8, -24);
      ctx.lineTo(16, -8);
    });
    shape(() => {
      ctx.moveTo(-40, 0);
      ctx.lineTo(-62, -16 - tail * 20);
      ctx.lineTo(-56, 0);
      ctx.lineTo(-62, 12 + tail * 20);
    });
    ctx.shadowBlur = 0;
    ctx.fillStyle = cyber ? '#ff3b3b' : '#111';
    ctx.beginPath();
    ctx.arc(28, -3, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (v.kind === 'sub') {
    outline('#8a7a2a', '#d9c04a', '#00f0ff');
    shape(() => ctx.ellipse(0, 0, 40, 9, 0, 0, Math.PI * 2));
    shape(() => ctx.rect(-10, -16, 18, 8)); // conning tower
    shape(() => ctx.rect(-4, -24, 2, 9)); // periscope
    shape(() => ctx.rect(-4, -24, 7, 2));
    ctx.shadowBlur = 0;
    ctx.fillStyle = cyber ? '#00f0ff' : '#1d3a5a';
    for (const px of [-18, -4, 10]) {
      ctx.beginPath();
      ctx.arc(px, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // propeller wash
    ctx.strokeStyle = cyber ? 'rgba(0,240,255,0.6)' : 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(-46 - i * 6 - ((t * 30) % 6), (i - 1) * 3, 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    outline('#a3421a', '#e0612a', '#ffb300');
    const leg = Math.sin(t * 10) * 2;
    shape(() => ctx.ellipse(0, 0, 8, 5, 0, 0, Math.PI * 2));
    ctx.lineWidth = 1.2;
    for (const sx of [-1, 1])
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(sx * 5, -1 + i * 2);
        ctx.lineTo(sx * (11 + i), 2 + i * 1.5 + (i % 2 ? leg : -leg));
        ctx.stroke();
      }
    // claws
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(sx * 10, -5, 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#111';
    ctx.fillRect(-3, -6, 1.5, 2);
    ctx.fillRect(2, -6, 1.5, 2);
  }
  ctx.restore();
}

/** Session names over their fish, after a tap. Fades out over the last second. */
function names(ctx: SKRSContext2D, world: World, theme: Theme): void {
  const cyber = theme === 'cyber';
  ctx.save();
  ctx.globalAlpha = Math.min(1, world.labelsUntil - world.t);
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of world.fish) {
    if (!f.name || f.x < 0 || f.x > world.w) continue;
    const text = f.name.slice(0, 28);
    const tw = ctx.measureText(text).width;
    const x = Math.min(world.w - tw / 2 - 4, Math.max(tw / 2 + 4, f.x));
    // above the fish, or below it when it swims near the surface
    const above = f.y - f.size * 0.5 - 9;
    const y = above > 9 ? above : f.y + f.size * 0.5 + 9;
    // dark pill behind the text so it reads over anything
    ctx.fillStyle = cyber ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(x - tw / 2 - 4, y - 8, tw + 8, 16, 4);
    ctx.fill();
    ctx.fillStyle = cyber ? '#9ff' : '#fff';
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

/** Rain, storm and snow at the surface. Everything is a function of t, no state. */
function weather(ctx: SKRSContext2D, world: World, theme: Theme): void {
  const { w, t, sky } = world;
  if (sky === 'clear') return;
  const cyber = theme === 'cyber';
  const rnd = makeRandom(99);
  const seeds = Array.from({ length: 140 }, () => [rnd(), rnd()] as const);
  if (sky === 'cloud') {
    ctx.fillStyle = cyber ? 'rgba(0,0,0,0.18)' : 'rgba(10,20,40,0.22)';
    ctx.fillRect(0, 0, w, FLOOR_Y);
    return;
  }
  if (sky === 'snow') {
    ctx.fillStyle = cyber ? 'rgba(200,250,255,0.9)' : 'rgba(255,255,255,0.9)';
    for (const [sx, sy] of seeds) {
      const y = (sy * 40 + t * 6) % 40; // falls, then "dissolves" at 40 px
      const x = (sx * w + Math.sin(t + sy * 9) * 8 + w) % w;
      ctx.globalAlpha = 1 - y / 40;
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
    return;
  }
  // rain and storm
  if (sky === 'storm') {
    ctx.fillStyle = 'rgba(0,0,10,0.35)';
    ctx.fillRect(0, 0, w, FLOOR_Y);
    // lightning: a small zigzag bolt at the surface, a new random spot each
    // strike, main flash then a fainter flicker. ponytail: strike timing is a
    // function of t (period 9-15 s from the strike index), no state.
    const strike = Math.floor(t / 12);
    const sr = makeRandom(strike * 7919 + 1);
    const period = 9 + sr() * 6;
    const phase = (t - strike * 12) % period;
    const flash = phase < 0.2 ? 1 : phase > 0.35 && phase < 0.5 ? 0.5 : 0;
    if (flash) {
      const bx = 40 + sr() * (w - 80);
      const glow = cyber ? '0,240,255' : '255,250,200';
      // local brightening, not the whole strip
      const g = ctx.createRadialGradient(bx, 0, 0, bx, 0, 150);
      g.addColorStop(0, `rgba(${glow},${0.18 * flash})`);
      g.addColorStop(1, `rgba(${glow},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(bx - 150, 0, 300, FLOOR_Y);
      ctx.save();
      ctx.strokeStyle = `rgba(${glow},${0.95 * flash})`;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.shadowColor = `rgb(${glow})`;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx - 3, 4);
      ctx.lineTo(bx + 2, 6);
      ctx.lineTo(bx - 2, 10);
      ctx.lineTo(bx + 1, 13);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.strokeStyle = cyber ? 'rgba(0,240,255,0.7)' : 'rgba(200,225,255,0.65)';
  ctx.lineWidth = 1;
  const speed = sky === 'storm' ? 90 : 55;
  const n = sky === 'storm' ? 140 : 70;
  for (let i = 0; i < n; i++) {
    const [sx, sy] = seeds[i];
    const y = (sy * 14 + t * speed) % 14; // streaks in the top 14 px
    const x = (sx * w + (sky === 'storm' ? t * 20 : 0)) % w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 2, y + 5);
    ctx.stroke();
  }
  // ripples where the drops land
  ctx.strokeStyle = cyber ? 'rgba(0,240,255,0.35)' : 'rgba(255,255,255,0.3)';
  for (let i = 0; i < 24; i++) {
    const [sx, sy] = seeds[i + 100];
    const r = ((t * 2 + sy * 3) % 3) * 3;
    ctx.beginPath();
    ctx.ellipse((sx * w + i * 90) % w, 15, r, r * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Draw the whole frame onto `canvas` (sized world.w x world.h). */
export function renderFrame(
  canvas: Canvas,
  world: World,
  theme: Theme,
  light = 1 // 0 night .. 1 day, classic only; cyber is always night
): void {
  const ctx = canvas.getContext('2d');
  background(ctx, world, theme, light);
  plants(ctx, world, theme);
  // Big fish behind small ones, so the hero fish read as further back.
  for (const f of [...world.fish].sort((a, b) => b.size - a.size))
    fish(ctx, f, world.t, theme);
  for (const v of world.visitors) visitor(ctx, v, world.t, theme);
  if (world.t < world.labelsUntil) names(ctx, world, theme);
  weather(ctx, world, theme);
  ctx.strokeStyle =
    theme === 'cyber' ? 'rgba(0,240,255,0.8)' : 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1;
  // Bubbles pulse on the beat when music plays.
  const beat = world.bpm
    ? 1 + 0.5 * Math.max(0, Math.sin((world.t * world.bpm * Math.PI) / 30))
    : 1;
  for (const b of world.bubbles) {
    ctx.beginPath();
    ctx.arc(
      b.x + Math.sin(world.t * 2 + b.phase) * 2,
      b.y,
      b.r * beat,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }
  ctx.fillStyle = theme === 'cyber' ? '#ffb300' : '#f5e6b0';
}

export function newCanvas(w: number, h: number): Canvas {
  return createCanvas(w, h);
}
