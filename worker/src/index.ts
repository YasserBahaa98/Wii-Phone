// One Durable Object per room. It is a dumb, validating router:
//  - game socket (tag "host") <-> phone sockets (tag = player id)
//  - carries WebRTC signaling, and is the relay when WebRTC can't connect
//  - hands every socket ICE servers (STUN, plus short-lived TURN creds if configured)
import { DurableObject } from 'cloudflare:workers';
import { ID_RE, MAX_MSG, MAX_PLAYERS, ROOM_RE, parseHost, parsePad } from '../../packages/remote-core/src/protocol.ts';

interface Env {
  ROOM: DurableObjectNamespace<Room>;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const room = url.pathname.match(/^\/room\/([A-Z]{4})$/)?.[1];
    if (!room || !ROOM_RE.test(room)) return new Response('Wii-Phone server', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const role = url.searchParams.get('role');
    const id = url.searchParams.get('id') ?? '';
    if (role !== 'host' && !(role === 'pad' && ID_RE.test(id))) return new Response('bad role', { status: 400 });
    return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req);
  },
} satisfies ExportedHandler<Env>;

const OPEN = 1;

export class Room extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const tag = url.searchParams.get('role') === 'host' ? 'host' : url.searchParams.get('id')!;
    if (tag !== 'host' && !this.host()) return new Response('no game in this room', { status: 404 });
    // shortcut: caps sockets, not phones per IP; anyone with the room code can join, fine for a party.
    if (this.ctx.getWebSockets().length > MAX_PLAYERS * 3) return new Response('room busy', { status: 429 });

    for (const old of this.ctx.getWebSockets(tag)) old.close(4000, 'replaced'); // reload / reconnect wins
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [tag]);
    server.send(JSON.stringify({ t: 'ice', servers: await iceServers(this.env) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return;
    let raw: unknown;
    try { raw = JSON.parse(data); } catch { return; }
    const [tag] = this.ctx.getTags(ws);
    if (tag === 'host') {
      const m = parseHost(raw);
      if (m) this.open(m.to)?.send(JSON.stringify(m));
    } else {
      const m = parsePad(raw);
      if (m) this.host()?.send(JSON.stringify({ ...m, from: tag }));
    }
  }

  webSocketClose(ws: WebSocket, code: number) {
    const [tag] = this.ctx.getTags(ws);
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {}
    // Only report a phone gone if it didn't already reconnect on a new socket.
    if (tag !== 'host' && !this.open(tag)) this.host()?.send(JSON.stringify({ t: 'gone', from: tag }));
  }

  private open(tag: string) {
    return this.ctx.getWebSockets(tag).find((s) => s.readyState === OPEN);
  }
  private host() {
    return this.open('host');
  }
}

const STUN = { urls: 'stun:stun.cloudflare.com:3478' };

async function iceServers(env: Env): Promise<unknown[]> {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return [STUN];
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 }),
    });
    if (!r.ok) return [STUN];
    const { iceServers } = (await r.json()) as { iceServers: { urls: string | string[] }[] };
    // Browsers block port 53; drop those URLs so ICE doesn't wait on them. (Not :5349.)
    return iceServers.map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }));
  } catch {
    return [STUN];
  }
}
