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

// Safari on iPhone ignores user-scalable=no and, often, touch-action: two thumbs on two
// buttons read as a pinch, and two quick taps on one button read as a double-tap. Either
// one zooms the page in and cancels the held buttons. The pad only uses pointer events,
// so the browser's own touch handling is switched off here, where the page can still
// refuse it. Pointer events fire before touch events, so buttons keep working.
const noZoom = (e: Event) => e.preventDefault();
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, noZoom, { passive: false });
game.addEventListener('touchstart', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
game.addEventListener('touchmove', noZoom, { passive: false });
game.addEventListener('touchend', noZoom, { passive: false }); // no double-tap zoom
document.addEventListener('dblclick', noZoom, { passive: false });

/** Shown until the game sends its own: the classic kart layout. Positions are % of the pad (the sideways screen minus the notch). */
const DEFAULT_LAYOUT: Layout = {
  buttons: [
    { b: 'drift', label: 'Drift', x: 2, y: 4, w: 30, h: 36, color: '#444444' },
    { b: 'brake', label: 'Brake', x: 2, y: 44, w: 30, h: 52, color: '#444444' },
    { b: 'action', label: 'Look back', x: 36, y: 44, w: 28, h: 24, color: '#666666' },
    { b: 'recenter', label: 'Recenter', x: 36, y: 72, w: 28, h: 24, color: '#333333' },
    { b: 'item', label: 'Item', x: 68, y: 4, w: 30, h: 36 },
    { b: 'gas', label: 'Gas', x: 68, y: 44, w: 30, h: 52 },
  ],
};
let layout: Layout = DEFAULT_LAYOUT;
const pad$ = $('pad');

/** The game's own layout replaces the default buttons. Already validated (parseHost). */
function applyLayout(l: Layout) {
  layout = l;
  pad$.querySelectorAll('.lb').forEach((el) => el.remove());
  for (const b of l.buttons) {
    const el = document.createElement('button');
    el.className = 'lb';
    el.dataset.b = b.b;
    el.dataset.size = `${b.w}x${b.h}`;
    const t = document.createElement('span');
    t.textContent = b.label;
    el.append(t);
    const bg = b.color ?? (b.b === 'gas' ? 'var(--c)' : b.b === 'item' ? 'color-mix(in srgb, var(--c) 70%, #000)' : '#444');
    Object.assign(el.style, { left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, background: bg });
    pad$.append(el);
  }
  sounds = l.sounds ?? {};
  fitLabels();
  refresh(); // fingers already down keep their buttons (a rejoin mid-race sends the layout again)
}
applyLayout(DEFAULT_LAYOUT);

// Label sizes in CSS px. Never below MIN_PX (readable at arm's length), never above MAX_PX (shouty on big buttons).
const MIN_PX = 13;
const MAX_PX = 34;
const WRAP_BELOW_PX = 16; // a one-line label smaller than this may use two lines instead
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Does the label fit inside its button's padding at this font size? Uses layout sizes, so the portrait rotation doesn't matter. */
function fits(el: HTMLElement, t: HTMLElement, px: number, wrap: boolean): boolean {
  el.style.fontSize = `${px}px`;
  el.classList.toggle('wrap', wrap);
  const cs = getComputedStyle(el);
  const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = el.clientHeight * 0.86; // keep a little air above and below
  return t.offsetWidth <= w + 0.5 && t.offsetHeight <= h + 0.5 && t.scrollWidth <= t.offsetWidth + 0.5;
}

/** Largest whole px size from lo to hi that fits, or 0 if not even lo does. */
function largest(el: HTMLElement, t: HTMLElement, lo: number, hi: number, wrap: boolean): number {
  if (!fits(el, t, lo, wrap)) return 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(el, t, mid, wrap)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Size every label: aim for about a third of the button's height (so big buttons read bigger), shrink to fit on one line,
 * and only if that would get small, let a label with a space take two lines instead. Buttons of the same size share one size,
 * so pairs like Reload / Swap match.
 */
function fitLabels() {
  const els = [...pad$.querySelectorAll<HTMLElement>('.lb')];
  if (!els.length || !pad$.clientWidth) return; // only measurable while on screen
  const want = new Map<HTMLElement, { px: number; wrap: boolean }>();
  for (const el of els) {
    const t = el.firstElementChild as HTMLElement;
    const target = clamp(Math.round(Math.min(el.clientHeight * 0.34, el.clientWidth * 0.3)), MIN_PX, MAX_PX);
    const one = largest(el, t, MIN_PX, target, false);
    const two = /\s/.test(t.textContent ?? '') && one < WRAP_BELOW_PX ? largest(el, t, MIN_PX, target, true) : 0;
    const pick = two > one ? { px: two, wrap: true } : { px: Math.max(one, MIN_PX), wrap: false };
    want.set(el, pick);
  }
  const shared = new Map<string, number>();
  for (const el of els) shared.set(el.dataset.size!, Math.min(shared.get(el.dataset.size!) ?? Infinity, want.get(el)!.px));
  for (const el of els) {
    el.style.fontSize = `${shared.get(el.dataset.size!)}px`;
    el.classList.toggle('wrap', want.get(el)!.wrap);
  }
  placeTop();
}

/** Put the player badge in the widest free stretch of the top edge, nearest the middle, so it never covers a button. */
function placeTop() {
  const top = $('top');
  const band = 22; // % of the pad height the badge needs
  const blocked = layout.buttons.filter((b) => b.y < band).map((b) => [b.x, b.x + b.w] as const).sort((p, q) => p[0] - q[0]);
  const gaps: [number, number][] = [];
  let at = 0;
  for (const [x0, x1] of blocked) { if (x0 > at) gaps.push([at, x0]); at = Math.max(at, x1); }
  if (at < 100) gaps.push([at, 100]);
  const score = ([a, b]: [number, number]) => (b - a) - Math.abs((a + b) / 2 - 50) * 0.5;
  const best = gaps.sort((p, q) => score(q) - score(p))[0] ?? [34, 66];
  const pad = 1;
  Object.assign(top.style, { left: `${best[0] + pad}%`, width: `${Math.max(best[1] - best[0] - 2 * pad, 8)}%` });
  // The status line shrinks (then hides) rather than spilling over a button.
  const s = $('status');
  s.style.fontSize = '';
  s.hidden = false;
  let px = parseFloat(getComputedStyle(s).fontSize);
  while (px > 9 && s.scrollWidth > top.clientWidth) s.style.fontSize = `${--px}px`;
  s.hidden = s.scrollWidth > top.clientWidth;
}
addEventListener('resize', fitLabels); // turning the phone changes the button sizes
document.fonts?.ready.then(fitLabels);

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
  placeTop(); // the status text changed length
}

// Back from lock screen or another app: rejoin the same slot and keep the screen awake again.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && pad) {
    pad.reconnect();
    wake();
  }
});
