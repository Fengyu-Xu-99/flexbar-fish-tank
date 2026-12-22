// An animated fish tank across the whole Flexbar.
//
// One full-width (2170 px) ordinary key. Frames go out through the host's
// push-draw (plugin.draw) at ~12 fps, which composites with other keys on the
// page and delivers taps. directDraw was tried first: it paints the whole
// strip, swallows every tap on the page, and its diff updates are broken in
// FlexDesigner 2.2.5, so it is gone.
//
// Theme (classic / cyber / auto) is picked in the key's panel (ui/tank.vue)
// and arrives in key.data on the next plugin.alive. A tap shows every
// session's name for a few seconds.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { logger, plugin } from '@eniac/flexdesigner';

import { mergeRows, readAppSessions } from './app.ts';
import { CHOICES, daylight, pickTheme, type ThemeChoice } from './daylight.ts';
import { MUSIC_SCRIPT, parseMusic } from './music.ts';
import { newCanvas, renderFrame } from './render.ts';
import { createWorld, step, syncSessions, type World } from './sim.ts';
import { readSessions } from './state.ts';
import { fetchWeather, skyFor } from './weather.ts';

const CID = 'com.fengyu.fish_tank.tank';
const TANK_W = 2170; // matches manifest style.width; the page may narrow it
const H = 60;
const TICK_MS = 16; // simulation step and draw gate check
// ponytail: fixed 12 fps. Measured 9 ms per frame at full width, no tearing;
// memory flat at ~140-200 MB. Lower it if the 5 s stats show avgLat near it.
const FRAME_MS = 83;
let lastPush = 0;
const MAX_DT = 0.25;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Key = any;

const aliveKeys = new Map<string, Key[]>();
let canvas = newCanvas(TANK_W, H);
// 6 ambient fish; every Claude Code session adds one more (see syncSessions).
const world: World = createWorld(TANK_W, H, Date.now() & 0xffff, 6);
const SESSIONS_MS = 2000;
const WEATHER_MS = 30 * 60 * 1000; // NWS updates hourly
const MUSIC_MS = 3000; // an osascript costs ~300 ms, so not per frame
let theme: ThemeChoice = 'auto';
let lastTick = Date.now();
let inflight = false;
// The bar sleeps after its idle timeout and every draw is rejected "not alive".
// There is no wake event, so while dozing we try one frame every 2 s; the
// first one that lands means the bar is awake.
let dozing = false;
let lastDozeTry = 0;
const DOZE_RETRY_MS = 2000;

// Instrumentation. Cheap, and the only way to see what the device sustains.
let sent = 0;
let failed = 0;
let latSum = 0;
let latMax = 0;
let lastReport = Date.now();

async function tick(): Promise<void> {
  const now = Date.now();
  const dt = Math.min(MAX_DT, (now - lastTick) / 1000);
  lastTick = now;
  if (aliveKeys.size === 0) return; // nobody is looking: no simulation, no encode
  step(world, dt);
  if (inflight) return; // the device is still chewing the last frame; skip this one
  if (dozing) {
    if (now - lastDozeTry < DOZE_RETRY_MS) return;
    lastDozeTry = now;
  }
  // The gate is forgiving by half a tick so it never skips a whole tick.
  if (now - lastPush < FRAME_MS - TICK_MS / 2) return;
  lastPush = now;
  const clock = new Date();
  renderFrame(canvas, world, pickTheme(theme, clock), daylight(clock));
  const img = canvas.toDataURL('image/png');

  for (const [serialNumber, keys] of aliveKeys) {
    for (const key of keys) {
      inflight = true;
      const t0 = Date.now();
      try {
        await plugin.draw(serialNumber, key, 'base64', img);
        const lat = Date.now() - t0;
        if (dozing) logger?.info('[tank] bar awake, resuming');
        dozing = false;
        sent++;
        latSum += lat;
        latMax = Math.max(latMax, lat);
      } catch (error) {
        failed++;
        const message = String((error as Error)?.message ?? error);
        if (message.includes('not alive')) {
          if (!dozing) logger?.info('[tank] bar asleep, dozing');
          dozing = true;
        } else if (failed <= 3) {
          logger?.error('[tank] draw failed:', error);
        }
      } finally {
        inflight = false;
      }
    }
  }

  if (now - lastReport > 5000) {
    lastReport = now;
    logger?.info(
      `[tank] 5s: sent=${sent} failed=${failed} avgLat=${sent ? (latSum / sent).toFixed(1) : '-'}ms maxLat=${latMax}ms png=${Math.round(img.length * 0.75)}B rss=${Math.round(process.memoryUsage().rss / 1e6)}MB theme=${theme}`
    );
    latMax = 0;
  }
}

// plugin.alive fires on page load, page switch and when the key's panel data
// changes. An empty key list means the page went away.
plugin.on('plugin.alive', payload => {
  const list = payload.keys as Key[];
  const tank = list.find(k => k.cid === CID);
  if (!tank) {
    aliveKeys.delete(payload.serialNumber);
    return;
  }
  aliveKeys.set(payload.serialNumber, [tank]);
  const width = Number(tank.width ?? tank.style?.width ?? TANK_W);
  if (width !== world.w) {
    world.w = width;
    canvas = newCanvas(width, H);
  }
  logger?.info(
    `[tank] alive: width ${width}, data ${JSON.stringify(tank.data)}`
  );
  const picked = tank.data?.theme;
  if ((CHOICES as string[]).includes(picked) && picked !== theme) {
    theme = picked as ThemeChoice;
    logger?.info(`[tank] theme: ${theme}`);
  }
  lastTick = Date.now();
});

// A tap anywhere on the tank shows every session's name for a few seconds.
// (Taps carry no position, so there is no "tap this fish".)
plugin.on('plugin.data', payload => {
  if (payload.data?.key?.cid !== CID) return;
  world.labelsUntil = world.t + 4;
});

plugin.on('plugin.dead', payload => {
  aliveKeys.delete(payload.serialNumber);
});

process.on('unhandledRejection', reason =>
  logger?.error('[tank] unhandled rejection:', reason)
);

setTimeout(() => {
  if (aliveKeys.size === 0)
    logger?.info(
      '[tank] no plugin.alive since startup: drag "Fish Tank" onto an empty page'
    );
}, 15_000);

setInterval(() => void tick(), TICK_MS);

// Weather sets the surface. A failed fetch keeps the last sky; the first
// failure is logged, later ones are not worth the noise.
let weatherWarned = false;
async function updateWeather(): Promise<void> {
  try {
    const wx = await fetchWeather();
    const sky = skyFor(wx.conditions);
    if (sky !== world.sky)
      logger?.info(`[tank] sky: ${sky} (${wx.conditions})`);
    world.sky = sky;
  } catch (error) {
    if (!weatherWarned) logger?.warn(`[tank] weather failed: ${String(error)}`);
    weatherWarned = true;
  }
}
void updateWeather();
setInterval(() => void updateWeather(), WEATHER_MS);

const execFileAsync = promisify(execFile);
setInterval(() => {
  if (!aliveKeys.size) return;
  execFileAsync('/usr/bin/osascript', ['-e', MUSIC_SCRIPT], { timeout: 2000 })
    .then(({ stdout }) => {
      const { bpm } = parseMusic(stdout);
      if (bpm > 0 !== world.bpm > 0)
        logger?.info(`[tank] music: ${bpm ? bpm + ' bpm' : 'off'}`);
      world.bpm = bpm;
    })
    .catch(() => {
      world.bpm = 0; // Music busy or gone: treat as silence, retry next poll
    });
}, MUSIC_MS);

// ponytail: polling the state dir, not fs.watch; 2 s is plenty for a fish.
// Transcript lives at ~/.claude/projects/<any project dir>/<session>.jsonl.
// Found once per session and cached; one stat per session per poll after that.
// Unknown ids are re-searched every poll, one readdir of ~/.claude/projects.
const transcriptPath = new Map<string, string>();
const PROJECTS_DIR = join(homedir(), '.claude', 'projects');
function transcriptBytes(session: string): number | undefined {
  let p = transcriptPath.get(session);
  if (!p) {
    try {
      for (const dir of readdirSync(PROJECTS_DIR)) {
        const candidate = join(PROJECTS_DIR, dir, `${session}.jsonl`);
        if (existsSync(candidate)) {
          p = candidate;
          transcriptPath.set(session, p);
          break;
        }
      }
    } catch {
      return undefined;
    }
    if (!p) return undefined;
  }
  try {
    return statSync(p).size;
  } catch {
    transcriptPath.delete(session);
    return undefined;
  }
}

setInterval(() => {
  if (!aliveKeys.size) return;
  const rows = mergeRows(readSessions(), readAppSessions());
  for (const r of rows) r.bytes = transcriptBytes(r.s.session);
  syncSessions(world, rows);
}, SESSIONS_MS);
plugin.start();
