import type { Quat } from './protocol.ts';

// Quaternions are [x, y, z, w]. Device axes (W3C): x right, y top of phone, z out of the screen.

const RAD = Math.PI / 180;
const axis = (x: number, y: number, z: number, deg: number): Quat => {
  const s = Math.sin((deg * RAD) / 2);
  return [x * s, y * s, z * s, Math.cos((deg * RAD) / 2)];
};

export function mul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export const conj = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];

/** deviceorientation alpha/beta/gamma (degrees, intrinsic Z-X'-Y'') -> device-to-earth quaternion. */
export const fromEuler = (alpha: number, beta: number, gamma: number): Quat =>
  mul(mul(axis(0, 0, 1, alpha), axis(1, 0, 0, beta)), axis(0, 1, 0, gamma));

/** Rotation from the zero pose to now, in the zero pose's own axes. */
export const relative = (zero: Quat, now: Quat): Quat => mul(conj(zero), now);

/** Re-express a device-frame rotation in screen axes, given screen.orientation.angle. */
export const toScreen = (q: Quat, screenAngle: number): Quat => {
  const r = axis(0, 0, 1, screenAngle);
  return mul(mul(r, q), conj(r));
};

/**
 * Which way the phone is held sideways, from gravity alone (no iOS screen-orientation quirks).
 * 90 = right edge up (top of phone to the left), -90 = left edge up. This is the clockwise
 * rotation of the "sideways" UI relative to the phone's portrait axes.
 * Keeps `prev` unless one edge is clearly up, so steering never flips it.
 */
export function sidewaysRot(q: Quat, prev: 90 | -90): 90 | -90 {
  const upX = mul(mul(conj(q), [0, 0, 1, 0]), q)[0]; // world up, in device axes: x component
  return upX > 0.5 ? 90 : upX < -0.5 ? -90 : prev;
}

export const STEER_MAX_DEG = 45;

/**
 * Wheel steering: the twist of `q` about the screen-normal (z) axis, as -1..1.
 * Turning the phone clockwise (as you look at it) steers right = positive.
 */
export function steerOf(q: Quat, maxDeg = STEER_MAX_DEG): number {
  let a = 2 * Math.atan2(q[2], q[3]); // twist about z, -2π..2π
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return Math.max(-1, Math.min(1, -a / (maxDeg * RAD)));
}

/** Tilt of the phone's top edge towards (+) or away from (-) you, in screen axes (x right, y up, z towards you). Ignores wheel turns. */
export function pitchOf(q: Quat): number {
  const up = mul(mul(q, [0, 1, 0, 0]), conj(q)); // screen-up, rotated
  return Math.asin(Math.max(-1, Math.min(1, up[2])));
}

/** A flick: the phone jabbed (pitched) faster than 5 rad/s. Fires once, then rests 500 ms. */
export class Flick {
  private last?: { p: number; t: number };
  private restUntil = 0;
  /** Feed every orientation reading (screen-axis quaternion, ms). True on the reading that completes a flick. */
  feed(q: Quat, t: number): boolean {
    const p = pitchOf(q), prev = this.last;
    this.last = { p, t };
    if (!prev || t <= prev.t || t - prev.t > 100 || t < this.restUntil) return false;
    if (Math.abs(p - prev.p) / ((t - prev.t) / 1000) < 5) return false;
    this.restUntil = t + 500;
    return true;
  }
}
