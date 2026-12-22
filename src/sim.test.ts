import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createWorld,
  FLOOR_Y,
  sizeFor,
  spawnVisitor,
  step,
  syncSessions,
} from './sim.ts';

const W = 2170;

test('deterministic from the seed', () => {
  const a = createWorld(W, 60, 42);
  const b = createWorld(W, 60, 42);
  for (let i = 0; i < 200; i++) {
    step(a, 1 / 15);
    step(b, 1 / 15);
  }
  assert.deepEqual(
    a.fish.map(f => [f.x, f.y]),
    b.fish.map(f => [f.x, f.y])
  );
});

test('fish stay in the water column and turn at the edges', () => {
  const w = createWorld(W, 60, 1);
  for (let i = 0; i < 15 * 120; i++) step(w, 1 / 15); // two minutes
  for (const f of w.fish) {
    assert.ok(f.y >= 8 && f.y <= FLOOR_Y, `fish y ${f.y}`);
    assert.ok(f.x > -f.size - 1 && f.x < W + f.size + 1, `fish x ${f.x}`);
    assert.notEqual(f.vx, 0);
  }
});

test('bubbles rise and wrap to the floor', () => {
  const w = createWorld(W, 60, 3);
  const before = w.bubbles.map(b => b.y);
  step(w, 1);
  w.bubbles.forEach((b, i) => assert.ok(b.y < before[i] || b.y === FLOOR_Y));
});

test('session fish: arrive per session, retune on status, leave when gone', () => {
  const w = createWorld(2170, 60, 1, 0);
  const row = (session: string, effective: 'waiting' | 'working' | 'idle') => ({
    s: {
      session,
      project: 'p',
      cwd: '/',
      name: 'n',
      status: effective,
      label: '',
      ts: 0,
    },
    effective,
    age: 0,
  });
  syncSessions(w, [row('a', 'working'), row('b', 'waiting')]);
  assert.equal(w.fish.length, 2);
  const b = w.fish.find(f => f.session === 'b')!;
  // waiting speed 55, times the per-fish pace factor 0.8..1.2
  assert.ok(Math.abs(b.vx) >= 44 && Math.abs(b.vx) <= 66);
  syncSessions(w, [row('a', 'idle')]);
  const a = w.fish.find(f => f.session === 'a')!;
  assert.equal(Math.abs(a.vx), 5);
  assert.ok(a.targetY > 40, 'idle sinks');
  assert.equal(b.leaving, true);
  for (let i = 0; i < 60 * 60; i++) step(w, 1 / 60);
  assert.deepEqual(
    w.fish.map(f => f.session),
    ['a']
  );
});

test('a shark scatters nearby fish, then leaves the tank', () => {
  const w = createWorld(2170, 60, 3, 4);
  for (const f of w.fish) f.x = 1000; // park them mid-tank
  spawnVisitor(w, 'shark');
  const shark = w.visitors[0];
  shark.x = 900;
  step(w, 1 / 15);
  for (const f of w.fish) {
    assert.ok(f.vx > 0, 'fish flee away from a shark on their left');
    assert.ok(Math.abs(f.vx) >= 75);
  }
  for (let i = 0; i < 60 * 15; i++) step(w, 1 / 15); // 60 s
  assert.equal(w.visitors.length, 0, 'shark has crossed and gone');
});

test('a crab stays on the sand and crosses slowly', () => {
  const w = createWorld(2170, 60, 3, 0);
  spawnVisitor(w, 'crab');
  for (let i = 0; i < 15 * 30; i++) step(w, 1 / 15);
  const c = w.visitors[0];
  assert.ok(
    c && c.kind === 'crab' && c.y === FLOOR_Y - 4,
    'still crossing, on the floor'
  );
});

test('fish size follows transcript bytes on a log scale, and updates live', () => {
  assert.equal(sizeFor(undefined), 18);
  assert.equal(sizeFor(0), 18);
  assert.ok(sizeFor(5 * 1048576) >= 29 && sizeFor(5 * 1048576) <= 31);
  assert.equal(sizeFor(25 * 1048576), 40);
  assert.equal(sizeFor(500 * 1048576), 40);
  const w = createWorld(400, 60, 1, 0);
  const row = (bytes: number) =>
    [{ s: { session: 'a' }, effective: 'working', age: 0, bytes }] as never;
  syncSessions(w, row(0));
  assert.equal(w.fish[0].size, 18);
  syncSessions(w, row(25 * 1048576));
  assert.equal(w.fish[0].size, 40);
});

test('stacked session fish spread out instead of shuttling as a pack', () => {
  const w = createWorld(2170, 60, 1, 3);
  const row = (session: string) => ({
    s: {
      session,
      project: 'p',
      cwd: '/',
      name: 'n',
      status: 'review',
      label: '',
      ts: 0,
    },
    effective: 'review' as const,
    age: 0,
  });
  syncSessions(w, ['a', 'b', 'c', 'd', 'e'].map(row));
  for (const f of w.fish) {
    f.x = 1000;
    f.y = 20;
    f.targetY = 20;
    f.vx = 10;
  }
  for (let i = 0; i < 60 * 30; i++) step(w, 1 / 30);
  const fish = w.fish.filter(f => f.session);
  const xs = fish.map(f => f.x);
  const ys = fish.map(f => f.y);
  assert.ok(
    Math.max(...xs) - Math.min(...xs) > 150,
    `x spread ${Math.max(...xs) - Math.min(...xs)}`
  );
  assert.ok(
    Math.max(...ys) - Math.min(...ys) > 8,
    `y spread ${Math.max(...ys) - Math.min(...ys)}`
  );
  assert.ok(
    fish.some(f => f.vx < 0) && fish.some(f => f.vx > 0),
    'both directions'
  );
});

test('after a shark scare, fish settle back to cruising speed', () => {
  const w = createWorld(2170, 60, 1, 5);
  syncSessions(w, [
    {
      s: {
        session: 'a',
        project: 'p',
        cwd: '/',
        name: 'n',
        status: 'review',
        label: '',
        ts: 0,
      },
      effective: 'review' as const,
      age: 0,
    },
  ]);
  const f = w.fish.find(x => x.session === 'a')!;
  f.x = 1000;
  spawnVisitor(w, 'shark');
  w.visitors[0].x = 1100;
  step(w, 1 / 30);
  assert.ok(Math.abs(f.vx) > 60, 'bolts');
  w.visitors = [];
  for (let i = 0; i < 30 * 20; i++) step(w, 1 / 30);
  assert.ok(Math.abs(f.vx) <= 12, `settled to ${f.vx}`);
});

test('session fish carry their display name for the tap label', () => {
  const w = createWorld(2170, 60, 1, 0);
  syncSessions(w, [
    {
      s: {
        session: 'a',
        project: 'proj',
        cwd: '/',
        name: 'Fix the tank',
        status: 'working',
        label: '',
        ts: 0,
      },
      effective: 'working' as const,
      age: 0,
    },
  ]);
  assert.equal(w.fish[0].name, 'Fix the tank');
  assert.equal(w.labelsUntil, 0);
});
