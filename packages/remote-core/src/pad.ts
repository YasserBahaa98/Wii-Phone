// Phone side. Talks to the room over the Worker socket straight away (that's the relay),
// tries WebRTC in parallel, and switches input to the DataChannel the moment it opens.
import { ID_RE, parseHost, type HostMsg, type Layout, type PadMsg } from './protocol.ts';

export type PadStatus =
  | { kind: 'connecting' }
  | { kind: 'joined'; slot: number; fast: boolean } // fast = on WebRTC, not the relay
  | { kind: 'full' }
  | { kind: 'lost' } // can't reach the game
  | { kind: 'down' }; // 3 connects in a row refused: game closed, or the free daily limit is used up

const RTC_RETRY_MS = 8000; // long enough for a slow TURN connect to finish first

export class Pad {
  onstatus?: (s: PadStatus) => void;
  /** The game's own layout and sounds (arrives after joining; never for games that use the default). */
  onlayout?: (l: Layout) => void;
  onsfx?: (name: string) => void;
  onhum?: (f: number, g: number) => void;
  slot = 0;
  private ws?: WebSocket;
  private pc?: RTCPeerConnection;
  private dc?: RTCDataChannel;
  private ice: RTCIceServer[] = [];
  private stopped = false;
  private retry?: ReturnType<typeof setTimeout>;
  private lastPing = 0;
  private rtcAt = 0;
  private fails = 0; // sockets in a row that closed before the server said anything
  private rejoinAt = 0;

  private server: string;
  private room: string;
  readonly id: string;
  private relayOnly: boolean;

  constructor(server: string, room: string, id: string, relayOnly = false) {
    this.server = server; this.room = room; this.id = id; this.relayOnly = relayOnly;
    if (!ID_RE.test(id)) throw new Error('bad player id');
    setInterval(() => {
      const t = performance.now();
      if (this.slot && t - this.lastPing > 4000) {
        this.onstatus?.({ kind: 'lost' });
        // No ping for 4 s but the socket never closed (half-open after a network change): start over.
        if (t - this.rejoinAt > 4000) { this.rejoinAt = t; this.reconnect(); }
      }
      // On the relay? Keep retrying WebRTC: the network may have changed (e.g. back on Wi-Fi after mobile data).
      const onRelay = this.dc?.readyState !== 'open' && this.ws?.readyState === WebSocket.OPEN;
      if (this.slot && !this.relayOnly && onRelay && t - this.rtcAt > RTC_RETRY_MS) this.startRtc();
    }, 1000);
    this.connect();
  }

  /** Drop everything and rejoin (same id, so same slot). Call when the page becomes visible again. */
  reconnect() {
    clearTimeout(this.retry);
    this.ws?.close();
  }

  /** Input goes over WebRTC when open, otherwise over the relay. */
  send(m: PadMsg) {
    const s = JSON.stringify(m);
    if (this.dc?.readyState === 'open') this.dc.send(s);
    else if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(s);
  }

  private sendWs(m: PadMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private status() {
    this.onstatus?.({ kind: 'joined', slot: this.slot, fast: this.dc?.readyState === 'open' });
  }

  private connect() {
    this.onstatus?.({ kind: 'connecting' });
    const ws = (this.ws = new WebSocket(`${this.server}/room/${this.room}?role=pad&id=${this.id}`));
    let reached = false;
    ws.onmessage = (e) => {
      reached = true;
      this.fails = 0;
      try { this.onMsg(JSON.parse(e.data), 'ws'); } catch {}
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.pc?.close();
      this.pc = this.dc = undefined;
      if (this.stopped) return;
      this.onstatus?.(!reached && ++this.fails >= 3 ? { kind: 'down' } : { kind: 'lost' });
      this.retry = setTimeout(() => this.connect(), 1500);
    };
  }

  private onMsg(raw: any, via: 'ws' | 'rtc') {
    if (raw?.t === 'ice') {
      this.ice = Array.isArray(raw.servers) ? raw.servers : [];
      return this.sendWs({ t: 'hello' });
    }
    // Everything from the game is checked here too (the fast path doesn't pass the Worker).
    const m = parseHost({ ...raw, to: this.id });
    if (!m) return;
    switch (m.t) {
      case 'layout': return this.onlayout?.(m.layout);
      case 'sfx': return this.onsfx?.(m.name);
      case 'hum': return this.onhum?.(m.f, m.g);
      case 'slot':
        this.slot = m.slot;
        this.lastPing = performance.now();
        this.status();
        if (!this.relayOnly) this.startRtc();
        return;
      case 'full':
        this.stopped = true;
        this.onstatus?.({ kind: 'full' });
        return this.ws?.close();
      case 'answer':
        return void this.pc?.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => {});
      case 'cand':
        return void this.pc?.addIceCandidate(m.c ?? undefined).catch(() => {});
      case 'ping': {
        this.lastPing = performance.now();
        const pong = JSON.stringify({ t: 'pong', ts: m.ts });
        // Answer on the path the ping came in on, so the game measures that path.
        if (via === 'rtc' && this.dc?.readyState === 'open') this.dc.send(pong);
        else this.ws?.send(pong);
        return this.status();
      }
    }
  }

  private async startRtc() {
    this.rtcAt = performance.now();
    this.pc?.close();
    const pc = (this.pc = new RTCPeerConnection({ iceServers: this.ice }));
    const dc = pc.createDataChannel('in', { ordered: false, maxRetransmits: 0 });
    dc.onopen = () => { this.dc = dc; this.status(); };
    dc.onclose = () => { if (this.dc === dc) this.dc = undefined; this.status(); };
    dc.onmessage = (e) => { try { this.onMsg(JSON.parse(e.data), 'rtc'); } catch {} };
    pc.onicecandidate = (e) => this.sendWs({ t: 'cand', c: (e.candidate?.toJSON() as any) ?? null });
    try {
      await pc.setLocalDescription(await pc.createOffer());
      this.sendWs({ t: 'offer', sdp: pc.localDescription!.sdp });
    } catch {
      pc.close(); // stay on the relay
    }
  }
}
