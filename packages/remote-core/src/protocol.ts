// Wire format shared by the phone, the Worker and the game. JSON, one object per message.
// Kept free of DOM types so the Worker can import it too.

export type Quat = [x: number, y: number, z: number, w: number];
export type Vec3 = [x: number, y: number, z: number];
export type Cand = { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null };

/** camera: a plain button. flick: a gesture, held for a moment when the phone is jabbed (games choose what it does). */
export const BUTTONS = { gas: 1, brake: 2, action: 4, drift: 8, item: 16, camera: 32, flick: 64 } as const;
export type Button = keyof typeof BUTTONS;
const ALL_BITS = Object.values(BUTTONS).reduce((a, b) => a | b, 0);

/** A game's own controller layout. Positions and sizes are % of the sideways screen. 'recenter' is handled on the phone. */
export interface LayoutButton { b: Button | 'recenter'; label: string; x: number; y: number; w: number; h: number; color?: string }
/** One part of a synthesised sound: a sweep from f0 to f1 Hz (noise: a band-pass sweep), ms long, starting delay ms in. */
export interface Synth { wave: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise'; f0: number; f1: number; ms: number; gain: number; delay?: number }
export interface Layout { buttons: LayoutButton[]; sounds?: Record<string, Synth[]> }
export const MAX_LAYOUT_BUTTONS = 8;
export const MAX_PLAYERS = 6;
/** One colour per slot, distinct on a TV from a sofa. */
export const SLOT_COLORS = ['#e63946', '#2a9df4', '#2bb673', '#f4b400', '#9b5de5', '#ff5fa2'];

export const ROOM_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/; // no vowels, so no rude words
export const ID_RE = /^[a-z0-9]{8,32}$/;
export const MAX_MSG = 16_384;

/** Phone -> game. The Worker adds `from` when it relays one. */
export type PadMsg =
  | { t: 'hello' }
  | { t: 'offer'; sdp: string }
  | { t: 'cand'; c: Cand | null }
  /** g (optional): world up, as a unit vector in the screen axes of the recentered pose. Lets games tell yaw from roll however the phone is held. */
  | { t: 'in'; q: Quat; b: number; ts: number; g?: Vec3 }
  | { t: 'pong'; ts: number };

/** Game -> phone. `to` is the phone's player id; the Worker routes on it. */
export type HostMsg =
  | { to: string; t: 'slot'; slot: number }
  | { to: string; t: 'full' }
  | { to: string; t: 'answer'; sdp: string }
  | { to: string; t: 'cand'; c: Cand | null }
  | { to: string; t: 'ping'; ts: number }
  | { to: string; t: 'layout'; layout: Layout }
  | { to: string; t: 'sfx'; name: string } // play one of the layout's sounds
  | { to: string; t: 'hum'; f: number; g: number }; // a steady tone (an engine): f Hz, gain 0-0.5; g 0 = silent

/** Worker -> anyone: ICE servers on connect. Worker -> game: a phone's socket closed. */
export type ServerMsg = { t: 'ice'; servers: unknown[] } | { t: 'gone'; from: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isSdp = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < MAX_MSG;
const isCand = (v: unknown): v is Cand | null =>
  v === null || (isObj(v) && typeof v.candidate === 'string' && v.candidate.length < 2048);

/** Returns a clean PadMsg, or null if `v` is not one. Extra fields are dropped. */
export function parsePad(v: unknown): PadMsg | null {
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'hello': return { t: 'hello' };
    case 'offer': return isSdp(v.sdp) ? { t: 'offer', sdp: v.sdp } : null;
    case 'cand': return isCand(v.c) ? { t: 'cand', c: v.c } : null;
    case 'pong': return isNum(v.ts) ? { t: 'pong', ts: v.ts } : null;
    case 'in': {
      const q = v.q;
      const okQ = Array.isArray(q) && q.length === 4 && q.every((n) => isNum(n) && Math.abs(n) <= 1.0001);
      const okB = Number.isInteger(v.b) && (v.b as number) >= 0 && ((v.b as number) & ~ALL_BITS) === 0;
      if (!(okQ && okB && isNum(v.ts))) return null;
      const g = v.g;
      const okG = Array.isArray(g) && g.length === 3 && g.every((n) => isNum(n) && Math.abs(n) <= 1.0001);
      return okG ? { t: 'in', q: q as Quat, b: v.b as number, ts: v.ts, g: g as Vec3 } : { t: 'in', q: q as Quat, b: v.b as number, ts: v.ts };
    }
  }
  return null;
}

/** Returns a clean HostMsg, or null if `v` is not one. */
export function parseHost(v: unknown): HostMsg | null {
  if (!isObj(v) || typeof v.to !== 'string' || !ID_RE.test(v.to)) return null;
  const to = v.to;
  switch (v.t) {
    case 'full': return { to, t: 'full' };
    case 'slot': return Number.isInteger(v.slot) && (v.slot as number) >= 1 && (v.slot as number) <= MAX_PLAYERS ? { to, t: 'slot', slot: v.slot as number } : null;
    case 'answer': return isSdp(v.sdp) ? { to, t: 'answer', sdp: v.sdp } : null;
    case 'cand': return isCand(v.c) ? { to, t: 'cand', c: v.c } : null;
    case 'ping': return isNum(v.ts) ? { to, t: 'ping', ts: v.ts } : null;
    case 'layout': { const layout = parseLayout(v.layout); return layout ? { to, t: 'layout', layout } : null; }
    case 'sfx': return typeof v.name === 'string' && SOUND_RE.test(v.name) ? { to, t: 'sfx', name: v.name } : null;
    case 'hum': return isNum(v.f) && v.f >= 0 && v.f <= 2000 && isNum(v.g) && v.g >= 0 && v.g <= 0.5 ? { to, t: 'hum', f: v.f, g: v.g } : null;
  }
  return null;
}

const SOUND_RE = /^[a-z0-9-]{1,16}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const WAVES = ['sine', 'square', 'sawtooth', 'triangle', 'noise'];
const inRange = (v: unknown, lo: number, hi: number): v is number => isNum(v) && v >= lo && v <= hi;

/** A clean copy of a game layout, or null: known buttons only, 1-8 of them, all on screen, simple labels and colours. */
export function parseLayout(v: unknown): Layout | null {
  if (!isObj(v) || !Array.isArray(v.buttons) || v.buttons.length < 1 || v.buttons.length > MAX_LAYOUT_BUTTONS) return null;
  const buttons: LayoutButton[] = [];
  for (const b of v.buttons) {
    if (!isObj(b) || !(b.b === 'recenter' || (typeof b.b === 'string' && b.b in BUTTONS))) return null;
    if (typeof b.label !== 'string' || b.label.length > 16) return null;
    if (!inRange(b.x, 0, 100) || !inRange(b.y, 0, 100) || !inRange(b.w, 1, 100) || !inRange(b.h, 1, 100) || b.x + b.w > 100 || b.y + b.h > 100) return null;
    if (b.color !== undefined && (typeof b.color !== 'string' || !COLOR_RE.test(b.color))) return null;
    buttons.push({ b: b.b as LayoutButton['b'], label: b.label, x: b.x, y: b.y, w: b.w, h: b.h, ...(b.color ? { color: b.color as string } : {}) });
  }
  if (v.sounds === undefined) return { buttons };
  if (!isObj(v.sounds) || Object.keys(v.sounds).length > 24) return null;
  const sounds: Record<string, Synth[]> = {};
  for (const [name, parts] of Object.entries(v.sounds)) {
    if (!SOUND_RE.test(name) || !Array.isArray(parts) || parts.length < 1 || parts.length > 4) return null;
    const clean: Synth[] = [];
    for (const p of parts) {
      if (!isObj(p) || !WAVES.includes(p.wave as string) || !inRange(p.f0, 20, 8000) || !inRange(p.f1, 20, 8000) || !inRange(p.ms, 10, 2000) || !inRange(p.gain, 0, 1)) return null;
      if (p.delay !== undefined && !inRange(p.delay, 0, 2000)) return null;
      clean.push({ wave: p.wave as Synth['wave'], f0: p.f0, f1: p.f1, ms: p.ms, gain: p.gain, ...(p.delay !== undefined ? { delay: p.delay as number } : {}) });
    }
    sounds[name] = clean;
  }
  return { buttons, sounds };
}

export function makeRoomCode(): string {
  const abc = 'BCDFGHJKLMNPQRSTVWXZ';
  const r = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(r, (n) => abc[n % abc.length]).join('');
}
