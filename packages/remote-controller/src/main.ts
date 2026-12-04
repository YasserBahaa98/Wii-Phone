import { BUTTONS, Pad, ROOM_RE, SLOT_COLORS, fromEuler, relative, shouldSend, sidewaysRot, toScreen, type PadStatus, type Quat, type Sent } from 'remote-core';

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const room = params.get('r') ?? '';
const server = params.get('s') ?? '';
// Only a real wss:// server, or ws:// on this machine for local dev.
const okServer = /^wss:\/\/[\w.-]+(:\d+)?$/.test(server) || /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(server);

function show(id: 'intro' | 'msg' | 'game') {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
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
  addEventListener('deviceorientation', (e) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    now = fromEuler(e.alpha, e.beta, e.gamma);
    zero ??= now;
    const r = sidewaysRot(now, rot);
    if (r !== rot) document.documentElement.style.setProperty('--rot', `${(rot = r)}deg`);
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
  pad?.send({ t: 'in', q, b: bits, ts: t });
}

for (const [name, bit] of Object.entries(BUTTONS)) {
  const el = $(name);
  const set = (down: boolean) => {
    bits = down ? bits | bit : bits & ~bit;
    el.classList.toggle('down', down);
    sendInput(true);
  };
  el.onpointerdown = () => set(true);
  el.onpointerup = el.onpointercancel = () => set(false);
}
$('recenter').onclick = () => {
  zero = now;
  sendInput(true);
};

function render(s: PadStatus) {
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
