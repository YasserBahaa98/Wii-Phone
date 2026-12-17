import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromEuler, relative, steerOf, toScreen, mul, conj, sidewaysRot } from '../src/quat.ts';
import { shouldSend } from '../src/pace.ts';
import { parsePad, parseHost, makeRoomCode, ROOM_RE, MAX_PLAYERS, BUTTONS, SLOT_COLORS } from '../src/protocol.ts';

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
    { t: 'in', q: [0, 0, 0, 1], b: 128, ts: 1 },
    { t: 'in', q: [0, 0, 0, 1], b: 1.5, ts: 1 },
    { t: 'in', q: [0, 0, 0, NaN], b: 0, ts: 1 },
    { t: 'offer', sdp: '' },
    { t: 'cand', c: { candidate: 5 } },
  ]) assert.equal(parsePad(bad), null, JSON.stringify(bad));
});

test('parseHost checks the target id and slot range', () => {
  assert.deepEqual(parseHost({ to: 'abcdef12', t: 'slot', slot: 6 }), { to: 'abcdef12', t: 'slot', slot: 6 });
  assert.equal(parseHost({ to: 'abcdef12', t: 'slot', slot: 7 }), null);
  assert.equal(parseHost({ to: 'abcdef12', t: 'slot', slot: 0 }), null);
  assert.equal(parseHost({ to: 'ABC', t: 'full' }), null);
  assert.equal(parseHost({ t: 'full' }), null);
});

test('room codes match the room pattern', () => {
  for (let i = 0; i < 200; i++) assert.match(makeRoomCode(), ROOM_RE);
});

test('6 players, 7 buttons (camera and the flick gesture added; old 5-button phones still parse)', () => {
  assert.equal(MAX_PLAYERS, 6);
  assert.equal(SLOT_COLORS.length, 6);
  assert.deepEqual(BUTTONS, { gas: 1, brake: 2, action: 4, drift: 8, item: 16, camera: 32, flick: 64 });
  assert.equal(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 31, ts: 1 })?.t, 'in');
  assert.equal(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 127, ts: 1 })?.t, 'in');
  assert.equal(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 128, ts: 1 }), null);
  assert.equal(parseHost({ to: 'abcdefgh', t: 'slot', slot: 6 })?.t, 'slot');
  assert.equal(parseHost({ to: 'abcdefgh', t: 'slot', slot: 7 }), null);
});

test('shouldSend paces 30 Hz direct, 15 Hz relay, buttons immediately', () => {
  const q: Quat = [0, 0, 0, 1];
  const last = { q, b: 0, t: 1000 };
  assert.equal(shouldSend(undefined, q, 0, 0, true), true);
  assert.equal(shouldSend(last, q, 1, 1001, false), true); // button change: now
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1020, true), false); // < 33 ms
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1034, true), true);
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1050, false), false); // relay < 66 ms
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1067, false), true);
  assert.equal(shouldSend(last, [0, 0, 0.001, 1], 0, 1100, false), false); // relay, < 0.5° change
  assert.equal(shouldSend(last, [0, 0, 0.001, 1], 0, 1100, true), true); // direct: no deadband
});

const to = 'abcdefgh';
const gasBtn = { b: 'gas', label: 'Gas', x: 68, y: 4, w: 30, h: 58, color: '#e63946' };

test('parseHost: a game layout of up to 8 known buttons, kept on screen, with optional sounds', () => {
  const layout = { buttons: [gasBtn, { b: 'recenter', label: 'Recenter', x: 37, y: 62, w: 12, h: 14 }], sounds: { hit: [{ wave: 'noise', f0: 800, f1: 200, ms: 200, gain: 0.5 }] } };
  const m = parseHost({ to, t: 'layout', layout, extra: 1 });
  assert.deepEqual(m, { to, t: 'layout', layout });
  const lay = (patch: object) => parseHost({ to, t: 'layout', layout: { buttons: [{ ...gasBtn, ...patch }] } });
  assert.equal(lay({ b: 'fire' }), null, 'unknown button');
  assert.equal(lay({ x: 80 }), null, 'off the right edge');
  assert.equal(lay({ y: -1 }), null, 'off the top');
  assert.equal(lay({ w: 0 }), null, 'zero size');
  assert.equal(lay({ color: 'red;background:url(x)' }), null, 'colour must be #rrggbb');
  assert.equal(lay({ label: 'x'.repeat(40) }), null, 'label too long');
  assert.equal(parseHost({ to, t: 'layout', layout: { buttons: Array(9).fill(gasBtn) } }), null, 'at most 8');
  assert.equal(parseHost({ to, t: 'layout', layout: { buttons: [] } }), null, 'at least 1');
  assert.equal(parseHost({ to, t: 'layout', layout: { buttons: [gasBtn], sounds: { 'Bad Name': [] } } }), null);
  assert.equal(parseHost({ to, t: 'layout', layout: { buttons: [gasBtn], sounds: { hit: [{ wave: 'sine', f0: 1e6, f1: 1, ms: 1, gain: 9 }] } } }), null);
});

test('parseHost: sound cues and the engine hum', () => {
  assert.deepEqual(parseHost({ to, t: 'sfx', name: 'boost-3' }), { to, t: 'sfx', name: 'boost-3' });
  assert.equal(parseHost({ to, t: 'sfx', name: '<script>' }), null);
  assert.deepEqual(parseHost({ to, t: 'hum', f: 120, g: 0.1 }), { to, t: 'hum', f: 120, g: 0.1 });
  assert.equal(parseHost({ to, t: 'hum', f: 120, g: 2 }), null);
  assert.equal(parseHost({ to, t: 'hum', f: -5, g: 0 }), null);
});

test('flick: a sharp pitch of the phone fires once; steering and slow tilts never do', async () => {
  const { Flick, pitchOf } = await import('../src/quat.ts');
  const pitch = (rad: number): Quat => [Math.sin(rad / 2), 0, 0, Math.cos(rad / 2)];
  near(pitchOf(pitch(0.3)), 0.3);
  near(pitchOf(zRot(40)), 0); // a wheel turn isn't a pitch
  const f = new Flick();
  let fired = 0;
  // Steady steering at 60 Hz, then a slow tilt over a second: nothing.
  for (let i = 0; i < 60; i++) fired += +f.feed(mul(zRot(i), pitch(0)), i * 16);
  for (let i = 0; i < 60; i++) fired += +f.feed(pitch(i * 0.01), 1000 + i * 16);
  assert.equal(fired, 0);
  // A jab: 0.6 rad in 80 ms, and back. Fires once.
  for (let i = 0; i <= 10; i++) fired += +f.feed(pitch(0.6 + (i < 5 ? i : 10 - i) * 0.12), 2000 + i * 16);
  assert.equal(fired, 1);
});

test('parsePad keeps a valid up vector and drops a bad one', () => {
  assert.deepEqual(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1, g: [0, 1, 0] }), { t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1, g: [0, 1, 0] });
  assert.deepEqual(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1, g: [0, 2, 0] }), { t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1 });
  assert.deepEqual(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1, g: 'up' }), { t: 'in', q: [0, 0, 0, 1], b: 0, ts: 1 });
});
