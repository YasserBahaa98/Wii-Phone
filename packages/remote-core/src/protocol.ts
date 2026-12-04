// Wire format shared by the phone, the Worker and the game. JSON, one object per message.
// Kept free of DOM types so the Worker can import it too.

export type Quat = [x: number, y: number, z: number, w: number];
export type Cand = { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null };

export const BUTTONS = { gas: 1, brake: 2, action: 4, drift: 8, item: 16 } as const;
export type Button = keyof typeof BUTTONS;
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
  | { t: 'in'; q: Quat; b: number; ts: number }
  | { t: 'pong'; ts: number };

/** Game -> phone. `to` is the phone's player id; the Worker routes on it. */
export type HostMsg =
  | { to: string; t: 'slot'; slot: number }
  | { to: string; t: 'full' }
  | { to: string; t: 'answer'; sdp: string }
  | { to: string; t: 'cand'; c: Cand | null }
  | { to: string; t: 'ping'; ts: number };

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
      const okB = Number.isInteger(v.b) && (v.b as number) >= 0 && (v.b as number) <= 31;
      return okQ && okB && isNum(v.ts) ? { t: 'in', q: q as Quat, b: v.b as number, ts: v.ts } : null;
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
  }
  return null;
}

export function makeRoomCode(): string {
  const abc = 'BCDFGHJKLMNPQRSTVWXZ';
  const r = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(r, (n) => abc[n % abc.length]).join('');
}
