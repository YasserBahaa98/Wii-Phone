import { BUTTONS, Flick, conj, mul, Pad, ROOM_RE, SLOT_COLORS, fromEuler, relative, shouldSend, sidewaysRot, toScreen, type Button, type Layout, type PadStatus, type Quat, type Sent } from 'remote-core';
import { play, setHum, unlock } from './sound.ts';
import { buzz } from './haptic.ts';

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const room = params.get('r') ?? '';
const server = params.get('s') ?? '';
// Only a real wss:// server, or ws:// on this machine for local dev.
const okServer = /^wss:\/\/[\w.-]+(:\d+)?$/.test(server) || /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(server);

function show(id: 'intro' | 'msg' | 'game') {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
  if (id === 'game') fitLabels(); // labels can only be measured while the buttons are on screen
}
function message(text: string) {
  $('msgText').textContent = text;
  show('msg');
}

// One id per Safari tab: survives screen lock, app switch and reload, so you rejoin your slot.
function playerId(): string {
  const make = () => crypto.randomUUID().replaceAll('-', '');
  try {
    let id = sessionStorage.getItem('wii-phone-id');
    if (!id) sessionStorage.setItem('wii-phone-id', (id = make()));
    return id;
  } catch {
    return make();
  }
}

async function wake() {
  try { await navigator.wakeLock.request('screen'); } catch {}
}

if (!('wakeLock' in navigator)) $('hint').hidden = false;
if (!ROOM_RE.test(room) || !okServer) message('This link is broken. Scan the QR code on the game screen again.');

let pad: Pad | undefined;
let zero: Quat | undefined;
let now: Quat | undefined;
let bits = 0;
let last: Sent | undefined;
let fast = false; // on WebRTC (not the relay)

$('start').onclick = () => {
  unlock();
  // iOS only shows the motion prompt if this is called right here, inside the tap.
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission?.();
  (ask ?? Promise.resolve('granted')).then(
    (r) => (r === 'granted' ? begin() : message('Motion access was denied. Quit Safari, open the link again and tap Allow.')),
    () => message('Motion access failed. Make sure this page is open in Safari, then scan the QR code again.'),
  );
};

function begin() {
  show('game');
  wake();
  pad = new Pad(server, room, playerId(), params.has('relay'));
  pad.onstatus = render;
  pad.onlayout = applyLayout;
  pad.onsfx = (name) => {
    const s = sounds[name];
    if (s) play(s);
    // Sounds named buzz* also buzz the phone: buzz-hit, buzz-big (a longer buzz when the name ends in -big)
    if (name.startsWith('buzz')) buzz(name.endsWith('-big') ? 80 : 20);
  };
  pad.onhum = setHum;
  addEventListener('deviceorientation', (e) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    now = fromEuler(e.alpha, e.beta, e.gamma);
    zero ??= now;
    const r = sidewaysRot(now, rot);
    if (r !== rot) { document.documentElement.style.setProperty('--rot', `${(rot = r)}deg`); flick = new Flick(); } // the screen axes just jumped: not a jab
    const t = performance.now();
    if (flick.feed(toScreen(relative(zero, now), rot), t)) {
      // A jab of the phone: holds the flick button for a moment so the game can't miss it.
      flickUntil = t + 120;
      refresh();
      setTimeout(refresh, 130);
    }
    sendInput(false);
  });
}

// Safari can't lock orientation, so when iOS flips to portrait mid-steer we rotate the
// controller ourselves (CSS, portrait only). `rot` follows gravity, not iOS, so it never flips while steering.
let rot: 90 | -90 = 90;

function sendInput(force: boolean) {
  const t = performance.now();
  const q: Quat = now && zero ? toScreen(relative(zero, now), rot) : [0, 0, 0, 1];
  if (!force && !shouldSend(last, q, bits, t, fast)) return; // ~30 Hz direct, ~15 Hz relay, paced by sensor events
  last = { q, b: bits, t };
  pad?.send(now && zero ? { t: 'in', q, b: bits, ts: t, g: upIn(zero, rot) } : { t: 'in', q, b: bits, ts: t });
}

/** World up (earth z) in the zero pose's screen axes. */
function upIn(z: Quat, r: number): [number, number, number] {
  const v = toScreen(mul(mul(conj(z), [0, 0, 1, 0]), z), r);
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

// Buttons follow the thumb: each finger holds whichever button is under it now, so sliding
// from Gas onto Item presses Item. Recenter is local and only acts on a fresh tap.
let flick = new Flick();
let flickUntil = 0;
let sounds: Layout['sounds'] & {} = {};
const held = new Map<number, string>(); // pointer id -> button name ('' = none)
const game = $('game');
const nameAt = (x: number, y: number) => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-b]');
  return el && game.contains(el) ? el.dataset.b! : '';
};
function refresh() {
  const names = new Set(held.values());
  let b = performance.now() < flickUntil ? BUTTONS.flick : 0;
  for (const n of names) b |= BUTTONS[n as Button] ?? 0;
  for (const el of game.querySelectorAll<HTMLElement>('[data-b]')) el.classList.toggle('down', names.has(el.dataset.b!));
  if (b !== bits) { bits = b; sendInput(true); }
}
game.onpointerdown = (e) => {
  unlock();
  const n = nameAt(e.clientX, e.clientY);
  held.set(e.pointerId, n);
  if (n === 'recenter') { zero = now; flick = new Flick(); sendInput(true); } // re-zeroing jumps the pitch: not a jab
  refresh();
};
game.onpointermove = (e) => {
  if (!held.has(e.pointerId)) return;
  const n = nameAt(e.clientX, e.clientY);
  if (n === held.get(e.pointerId)) return;
  held.set(e.pointerId, n);
  refresh();
};
game.onpointerup = game.onpointercancel = (e) => {
  held.delete(e.pointerId);
  refresh();
};

/** The game's own layout replaces the default buttons. Already validated (parseHost). */
function applyLayout(l: Layout) {
  game.querySelectorAll('.lb').forEach((el) => el.remove());
  game.classList.add('custom');
  game.append($('top'));
  for (const b of l.buttons) {
    const el = document.createElement('button');
    el.className = 'lb';
    el.dataset.b = b.b;
    el.textContent = b.label;
    Object.assign(el.style, { left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, background: b.color ?? (b.b === 'gas' ? 'var(--c)' : '#444') });
    game.append(el);
  }
  sounds = l.sounds ?? {};
  fitLabels();
  refresh(); // fingers already down keep their buttons (a rejoin mid-race sends the layout again)
}

/** Shrink each layout button's label until it fits inside the button (small buttons, long words). */
function fitLabels() {
  for (const el of game.querySelectorAll<HTMLElement>('.lb')) {
    let size = 30;
    el.style.fontSize = `${size}px`;
    while (size > 9 && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)) el.style.fontSize = `${--size}px`;
  }
}
addEventListener('resize', fitLabels); // turning the phone changes the button sizes

function render(s: PadStatus) {
  if (s.kind !== 'joined') setHum(0, 0); // the game is gone: don't leave its engine droning
  if (s.kind === 'full') return message('The game is full (6 players).');
  if (s.kind === 'down')
    return message("Can't reach the game. Check it's still open on the laptop. If you've played for several hours today, the free daily limit may be used up (it resets at midnight UTC).");
  if (s.kind === 'joined') {
    fast = s.fast;
    show('game');
    document.documentElement.style.setProperty('--c', SLOT_COLORS[s.slot - 1]);
    $('badge').textContent = `P${s.slot}`;
  }
  $('status').textContent =
    s.kind === 'joined' ? (s.fast ? 'Connected' : 'Connected (relay)') : s.kind === 'lost' ? "Can't reach the game…" : 'Connecting…';
}

// Back from lock screen or another app: rejoin the same slot and keep the screen awake again.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && pad) {
    pad.reconnect();
    wake();
  }
});
