// Game side. Opens a room, hands out slots 1-6, answers each phone's WebRTC offer,
// and merges input arriving over WebRTC or the relay into one Player object per slot.
import { BUTTONS, MAX_MSG, MAX_PLAYERS, SLOT_COLORS, makeRoomCode, parseLayout, parsePad, type Button, type HostMsg, type Layout, type PadMsg, type Quat, type Vec3 } from './protocol.ts';
import { steerOf } from './quat.ts';

export type Path = 'direct' | 'turn' | 'relay';

export interface Player {
  slot: number; // 1-6
  id: string;
  connected: boolean;
  steer: number; // -1 (left) .. 1 (right)
  gas: boolean;
  brake: boolean;
  action: boolean;
  drift: boolean;
  item: boolean;
  camera: boolean;
  flick: boolean; // the phone was just jabbed (held for a moment)
  quaternion: Quat; // phone rotation since its last recenter, [x, y, z, w]
  /** World up in the recentered pose's screen axes (x right, y up, z towards you), when the phone sends it. */
  up?: Vec3;
  path: Path;
  rtt: number; // ms round trip, game -> phone -> game; NaN until measured
}

export { SLOT_COLORS };

type Peer = { pc?: RTCPeerConnection; dc?: RTCDataChannel; ts: number; b: number; seen: number };

/** A phone we haven't heard from (not even a pong to the 1 Hz ping) for this long has gone,
 *  even if its socket never closed cleanly (Wi-Fi blip, iOS suspending Safari). */
const STALE_MS = 3000;

export interface HostOptions {
  /** Worker URL, e.g. wss://wii-phone-server.you.workers.dev */
  server: string;
  /** Controller page URL, e.g. https://wii-phone.pages.dev/ */
  controller: string;
  /** This game's own controller layout and sounds, sent to every phone as it joins. Omit for the default layout. */
  layout?: Layout;
}

export class Host {
  readonly room = makeRoomCode();
  /** Index 0-5 = slot 1-6. Undefined = never joined. */
  readonly players: (Player | undefined)[] = Array(MAX_PLAYERS).fill(undefined);
  onjoin?: (p: Player) => void;
  onleave?: (p: Player) => void;
  onpress?: (p: Player, button: Button) => void;

  private ws!: WebSocket;
  private ice: RTCIceServer[] = [];
  private peers = new Map<string, Peer>();

  private opts: HostOptions;

  constructor(opts: HostOptions) {
    this.opts = opts;
    if (opts.layout && !parseLayout(opts.layout)) throw new Error('bad controller layout');
    this.connect();
    setInterval(() => this.tick(), 1000);
  }

  /** What the QR code encodes: controller page + room + server. */
  get joinUrl(): string {
    const u = new URL(this.opts.controller);
    u.searchParams.set('r', this.room);
    u.searchParams.set('s', this.opts.server);
    return u.href;
  }

  private connect() {
    const ws = (this.ws = new WebSocket(`${this.opts.server}/room/${this.room}?role=host`));
    ws.onmessage = (e) => this.fromServer(e.data);
    ws.onclose = () => setTimeout(() => this.connect(), 1000); // same room; phones on WebRTC never notice
  }

  private fromServer(data: unknown) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return;
    let raw: any;
    try { raw = JSON.parse(data); } catch { return; }
    if (raw?.t === 'ice' && Array.isArray(raw.servers)) this.ice = raw.servers;
    else if (raw?.t === 'gone' && typeof raw.from === 'string') this.gone(raw.from);
    else if (typeof raw?.from === 'string') {
      const m = parsePad(raw);
      if (m) this.handle(raw.from, m);
    }
  }

  private send(m: HostMsg, viaRtc = false) {
    const dc = this.peers.get(m.to)?.dc;
    if (viaRtc && dc?.readyState === 'open') dc.send(JSON.stringify(m));
    else if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private player(id: string) {
    return this.players.find((p) => p?.id === id);
  }

  private handle(id: string, m: PadMsg) {
    if (m.t === 'hello') return this.hello(id);
    const p = this.player(id);
    const peer = this.peers.get(id);
    if (!p || !peer) return;
    peer.seen = performance.now();
    if (!p.connected) { p.connected = true; this.onjoin?.(p); } // back after going quiet
    switch (m.t) {
      case 'offer': return void this.answer(id, peer, m.sdp);
      case 'cand': return void peer.pc?.addIceCandidate(m.c ?? undefined).catch(() => {});
      case 'pong': p.rtt = Math.round(performance.now() - m.ts); return;
      case 'in': {
        if (m.ts <= peer.ts) return; // stale: arrived late on the unordered channel or the relay
        peer.ts = m.ts;
        const pressed = m.b & ~peer.b;
        peer.b = m.b;
        if (m.g) p.up = m.g;
        Object.assign(p, { quaternion: m.q, steer: steerOf(m.q), gas: !!(m.b & 1), brake: !!(m.b & 2), action: !!(m.b & 4), drift: !!(m.b & 8), item: !!(m.b & 16), camera: !!(m.b & 32), flick: !!(m.b & 64) });
        for (const [name, bit] of Object.entries(BUTTONS)) if (pressed & bit) this.onpress?.(p, name as Button);
      }
    }
  }

  private hello(id: string) {
    // Rejoin keeps the slot. New phones take a free slot, else one whose phone has left.
    let p = this.player(id);
    if (!p) {
      let i = this.players.findIndex((x) => !x);
      if (i < 0) i = this.players.findIndex((x) => !x!.connected);
      if (i < 0) return this.send({ to: id, t: 'full' });
      const old = this.players[i];
      if (old) this.drop(old.id);
      p = this.players[i] = {
        slot: i + 1, id, connected: false, steer: 0, gas: false, brake: false, action: false, drift: false, item: false, camera: false, flick: false,
        quaternion: [0, 0, 0, 1], path: 'relay', rtt: NaN,
      };
    }
    this.drop(id);
    this.peers.set(id, { ts: -Infinity, b: 0, seen: performance.now() });
    this.send({ to: id, t: 'slot', slot: p.slot });
    if (this.opts.layout) this.send({ to: id, t: 'layout', layout: this.opts.layout });
    if (!p.connected) { p.connected = true; this.onjoin?.(p); }
  }

  private async answer(id: string, peer: Peer, sdp: string) {
    peer.pc?.close();
    const pc = (peer.pc = new RTCPeerConnection({ iceServers: this.ice }));
    pc.onicecandidate = (e) => this.send({ to: id, t: 'cand', c: e.candidate?.toJSON() as any ?? null });
    pc.ondatachannel = (e) => {
      peer.dc = e.channel;
      e.channel.onmessage = (ev) => {
        if (typeof ev.data !== 'string' || ev.data.length > MAX_MSG) return;
        let raw: unknown;
        try { raw = JSON.parse(ev.data); } catch { return; }
        const m = parsePad(raw);
        if (m && (m.t === 'in' || m.t === 'pong')) this.handle(id, m);
      };
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      this.send({ to: id, t: 'answer', sdp: pc.localDescription!.sdp });
    } catch {
      pc.close(); // phone stays on the relay
    }
  }

  private gone(id: string) {
    const p = this.player(id);
    this.drop(id);
    if (p?.connected) this.lose(p);
  }

  /** Mark a phone as gone and let go of its buttons, so nothing is held down (or fires) when it comes back. */
  private lose(p: Player) {
    Object.assign(p, { connected: false, steer: 0, gas: false, brake: false, action: false, drift: false, item: false, camera: false, flick: false });
    const peer = this.peers.get(p.id);
    if (peer) peer.b = 0;
    this.onleave?.(p);
  }

  /** Play one of the layout's sounds on player `slot`'s phone (fast path when there is one; dropped if the phone is away). */
  sfx(slot: number, name: string) {
    const p = this.players[slot - 1];
    if (p?.connected) this.send({ to: p.id, t: 'sfx', name }, true);
  }

  /** Set the steady tone on player `slot`'s phone: f Hz (0-2000), gain 0-0.5 (0 = silent). Call at a few Hz at most. */
  hum(slot: number, f: number, g: number) {
    const p = this.players[slot - 1];
    if (p?.connected) this.send({ to: p.id, t: 'hum', f: Math.max(0, Math.min(2000, f)), g: Math.max(0, Math.min(0.5, g)) }, true);
  }

  private drop(id: string) {
    this.peers.get(id)?.pc?.close();
    this.peers.delete(id);
  }

  /** Once a second: ping each phone on its live path, work out which path that is, and drop
   *  phones that have gone quiet. A quiet phone keeps its peer, so its next message brings it back. */
  private async tick() {
    for (const p of this.players) {
      const peer = p && this.peers.get(p.id);
      if (p?.connected && peer && performance.now() - peer.seen > STALE_MS) this.lose(p);
      if (!p || !peer) continue;
      const rtcOpen = peer?.dc?.readyState === 'open';
      this.send({ to: p.id, t: 'ping', ts: performance.now() }, true);
      p.path = rtcOpen ? await rtcPath(peer!.pc!) : 'relay';
    }
  }
}

/** 'turn' if the selected ICE pair goes through a TURN server, else 'direct'. */
async function rtcPath(pc: RTCPeerConnection): Promise<Path> {
  const stats = await pc.getStats();
  let pairId: string | undefined;
  stats.forEach((s) => { if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId; });
  stats.forEach((s) => { if (!pairId && s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pairId = s.id; });
  const pair = pairId ? stats.get(pairId) : undefined;
  const types = [stats.get(pair?.localCandidateId)?.candidateType, stats.get(pair?.remoteCandidateId)?.candidateType];
  return types.includes('relay') ? 'turn' : 'direct';
}
