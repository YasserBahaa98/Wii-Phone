import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromEuler, relative, steerOf, toScreen, mul, conj, sidewaysRot } from '../src/quat.ts';
import { parsePad, parseHost, makeRoomCode, ROOM_RE } from '../src/protocol.ts';
import type { Quat } from '../src/protocol.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const zRot = (deg: number): Quat => [0, 0, Math.sin((deg * Math.PI) / 360), Math.cos((deg * Math.PI) / 360)];

test('steer: clockwise turn (negative z twist) steers right', () => {
  near(steerOf(zRot(0)), 0);
  near(steerOf(zRot(-45)), 1);
  near(steerOf(zRot(22.5)), -0.5);
  near(steerOf(zRot(-170)), 1); // clamps
  near(steerOf(zRot(-45).map((n) => -n) as Quat), 1); // q and -q are the same rotation
});

test('steer ignores tilting forward/back (swing about x)', () => {
  const tilt: Quat = [Math.sin(0.3), 0, 0, Math.cos(0.3)];
  near(steerOf(tilt), 0);
});

test('recenter: relative to a sideways zero pose, a wheel turn reads as steering', () => {
  // Phone held landscape and upright, then turned 30° clockwise about its screen normal.
  const zero = fromEuler(10, 5, 80);
  const now = mul(zero, zRot(-30));
  near(steerOf(relative(zero, now)), 30 / 45);
  near(steerOf(relative(zero, zero)), 0);
});

test('sidewaysRot: which edge is up, steady while steering', () => {
  const upright = fromEuler(0, 90, 0); // portrait, standing up, screen facing you
  assert.equal(sidewaysRot(mul(upright, zRot(90)), -90), 90); // turned CCW: top left, right edge up
  assert.equal(sidewaysRot(mul(upright, zRot(-90)), 90), -90); // turned CW: left edge up
  assert.equal(sidewaysRot(mul(upright, zRot(90 - 40)), 90), 90); // steering 40° stays put
  assert.equal(sidewaysRot(upright, -90), -90); // plain portrait: keep previous
  assert.equal(sidewaysRot(fromEuler(0, 0, 0), 90), 90); // flat on a table: keep previous
});

test('fromEuler matches single-axis rotations', () => {
  const q = fromEuler(90, 0, 0);
  near(q[2], Math.SQRT1_2);
  near(q[3], Math.SQRT1_2);
});

test('toScreen keeps the wheel twist, whatever the screen angle', () => {
  const q = mul(zRot(-20), [0.1, 0.2, 0, Math.sqrt(1 - 0.05)]);
  for (const a of [0, 90, 180, 270]) near(steerOf(toScreen(q, a)), steerOf(q));
  const back = toScreen(toScreen(q, 90), -90);
  q.forEach((n, i) => near(back[i], n));
  near(conj(q)[0], -q[0]);
});

test('parsePad accepts good messages and strips extras', () => {
  assert.deepEqual(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 5, ts: 12, evil: 1 }), { t: 'in', q: [0, 0, 0, 1], b: 5, ts: 12 });
  assert.deepEqual(parsePad({ t: 'hello', from: 'x' }), { t: 'hello' });
  assert.deepEqual(parsePad({ t: 'cand', c: null }), { t: 'cand', c: null });
});

test('parsePad rejects bad input', () => {
  for (const bad of [
    null, 'hi', [], { t: 'nope' },
    { t: 'in', q: [0, 0, 1], b: 0, ts: 1 },
    { t: 'in', q: [0, 0, 0, 2], b: 0, ts: 1 },
    { t: 'in', q: [0, 0, 0, 1], b: 8, ts: 1 },
    { t: 'in', q: [0, 0, 0, NaN], b: 0, ts: 1 },
    { t: 'offer', sdp: '' },
    { t: 'cand', c: { candidate: 5 } },
  ]) assert.equal(parsePad(bad), null, JSON.stringify(bad));
});

test('parseHost checks the target id and slot range', () => {
  assert.deepEqual(parseHost({ to: 'abcdef12', t: 'slot', slot: 4 }), { to: 'abcdef12', t: 'slot', slot: 4 });
  assert.equal(parseHost({ to: 'abcdef12', t: 'slot', slot: 5 }), null);
  assert.equal(parseHost({ to: 'ABC', t: 'full' }), null);
  assert.equal(parseHost({ t: 'full' }), null);
});

test('room codes match the room pattern', () => {
  for (let i = 0; i < 200; i++) assert.match(makeRoomCode(), ROOM_RE);
});
