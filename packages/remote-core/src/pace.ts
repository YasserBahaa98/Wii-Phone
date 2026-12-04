// How often the phone sends input. WebRTC is cheap: ~30 Hz. The relay costs Durable Object
// requests (free tier: 100k/day), so it sends ~15 Hz and skips tilts too small to matter.
import type { Quat } from './protocol.ts';

export const FAST_MS = 33;
export const RELAY_MS = 66;
export const RELAY_DEADBAND_DEG = 0.5;

export type Sent = { q: Quat; b: number; t: number };

/** Should input (q, b) at time t (ms) go out now? Button changes always do. */
export function shouldSend(last: Sent | undefined, q: Quat, b: number, t: number, fast: boolean): boolean {
  if (!last || b !== last.b) return true;
  if (t - last.t < (fast ? FAST_MS : RELAY_MS)) return false;
  if (fast) return true;
  const dot = Math.abs(q[0] * last.q[0] + q[1] * last.q[1] + q[2] * last.q[2] + q[3] * last.q[3]);
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI >= RELAY_DEADBAND_DEG;
}
