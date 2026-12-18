# Wii-Phone

Turn iPhones into Wii-remote-style controllers for browser games. Scan a QR code, tap Start, tilt to steer. Nothing to install on the phone, and it runs on Cloudflare's free tier.

> **Status:** v1. Tilt + buttons, 1–4 players. Pointing/aiming and haptics come later.

## Use it in a game (ThreeJS)

```ts
import { ThreeRemote } from 'remote-three';
const remote = new ThreeRemote({ server: 'wss://wii-phone-server.YOU.workers.dev', controller: 'https://wii-phone.YOU.workers.dev/' });
document.body.append(remote.qr()); // QR code + room code; players scan it
```

Then read players in your game loop:

```ts
const p = remote.players[0];          // slot 1; players[0..3], undefined until someone joins
if (p?.connected) {
  car.steer = p.steer;                // -1 left .. 1 right
  car.throttle = p.gas ? 1 : p.brake ? -1 : 0;
  remote.quaternion(1, mesh.quaternion); // phone rotation since recenter
}
remote.onjoin = (p) => {};            // also onleave, onpress(p, 'gas' | 'brake' | 'action')
```

Each `Player` has `slot`, `connected`, `steer`, `gas`, `brake`, `action`, `drift`, `item`, `camera`, `flick` (the phone was just jabbed forward), `quaternion` (`[x, y, z, w]`), `up` (world up in the recentered pose's axes, so a game can tell yaw from roll however the phone is held; undefined on an older controller), `path` (`'direct' | 'turn' | 'relay'`) and `rtt` (ms).

### Your own buttons and phone sounds (optional)

Games that pass no `layout` get the default controller. Pass one to choose your own buttons (positions and sizes in % of the sideways phone screen, at most 8) and named sounds, synthesised on the phone (no audio files):

```ts
const remote = new ThreeRemote({ server, controller, layout: {
  buttons: [
    { b: 'gas', label: 'Gas', x: 68, y: 4, w: 30, h: 60 },
    { b: 'brake', label: 'Brake', x: 68, y: 68, w: 30, h: 28, color: '#5a3a3a' },
    { b: 'recenter', label: 'Recenter', x: 37, y: 64, w: 26, h: 16 }, // handled on the phone
  ],
  sounds: { hit: [{ wave: 'noise', f0: 900, f1: 150, ms: 380, gain: 0.7 }] }, // up to 4 parts each, `delay` in ms
}});
remote.sfx(1, 'hit');        // play a sound on player 1's phone
remote.hum(1, 110, 0.04);    // steady tone (Hz, gain 0..0.5), e.g. an engine; 0 gain stops it
```

Sounds whose name starts with `buzz` also buzz the phone (`buzz-big` and other names ending in `-big` buzz longer). Android uses the Vibration API; iPhone Safari (iOS 18+) gets a system haptic tick from a hidden native switch control, the only haptic a web page can reach there. A `buzz` name doesn't need a sound in the layout: `remote.sfx(1, 'buzz-hit')` just buzzes.

Buttons react when a thumb slides onto them, and several can be held at once. The layout is checked when the game starts and again on the phone; anything invalid is refused.

To pull the package into another game until it's on npm, point at this repo's folders:

```json
"dependencies": {
  "remote-core": "file:../Wii-Phone/packages/remote-core",
  "remote-three": "file:../Wii-Phone/packages/remote-three",
  "three": "^0.187.0"
}
```

## How it works

```
iPhone Safari (controller page)            Laptop browser (your game)
  tilt + buttons, ~30 Hz          ──────▶    Host / ThreeRemote
                                             per-player steer, buttons, quaternion
  Input goes over the relay at once, then switches to WebRTC when it opens:
    1. direct WebRTC DataChannel   (same home Wi-Fi, lowest lag)
    2. via Cloudflare TURN         (phones on mobile data)
    3. WebSocket relay             (when WebRTC can't connect at all)

Pairing, relay and TURN credentials: one Cloudflare Worker + Durable Object per room.
```

| Scenario | Path | Feel |
|---|---|---|
| At home, everyone on the same Wi-Fi (main case) | direct | Low lag |
| Guest/mesh Wi-Fi that isolates devices | TURN or relay | Slightly laggier |
| Out: laptop on a Personal Hotspot, phones on mobile data | TURN or relay | Playable, noticeably laggier |

An iPhone Personal Hotspot doesn't let connected devices reach each other, so the out-of-house case always goes through the internet.

## Repo layout

```
packages/remote-core/        protocol + validation, quaternion maths, Host (game side), Pad (phone side)
packages/remote-controller/  the iPhone page (Vite, ~5 kB)
packages/remote-three/       ThreeJS adapter: ThreeRemote, QR join card
worker/                      Cloudflare Worker + Durable Object
demo/                        2x2 split screen, one cube per phone, shows path + latency
```

## Run it locally (no phone, no deploy)

```sh
npm install
npm run dev:worker       # ws://localhost:8787
npm run dev:controller   # http://localhost:5174
npm run dev:demo         # http://localhost:5173
```

Open the demo, then click the QR card to open a controller in a new tab. Add `&relay` to a controller URL to force it onto the relay. Desktop browsers have no motion sensors, so only the buttons do anything. A real iPhone needs the deployed (HTTPS) version.

```sh
npm test          # protocol + steering maths
npm run typecheck
```

## Deploy (Cloudflare free tier)

1. **Log in once:** `npx wrangler login` and approve in the browser.
2. **Worker:** `npm run deploy:worker`. Note the URL it prints, e.g. `https://wii-phone-server.YOU.workers.dev`. Your `server` value is the same with `wss://`.
3. **Controller page:** `npm run deploy:controller`. It builds the page and deploys it as a static-assets Worker named `wii-phone`. Cloudflare now steers new static sites to Workers instead of Pages; it is free either way. Note the `https://wii-phone.YOU.workers.dev` URL it prints. That's your `controller` value.
4. **TURN (optional, for mobile data; skip it to stay at $0):** Cloudflare asks for a payment card on file before enabling Realtime/TURN. Without it, phones on mobile data use the relay instead, which works but is laggier. If you do add one, in the Cloudflare dashboard go to **Realtime → TURN → Create**, then store the key ID and API token as Worker secrets. Paste them into wrangler's prompt, never into code or chat:
   ```sh
   cd worker
   npx wrangler secret put TURN_KEY_ID
   npx wrangler secret put TURN_KEY_API_TOKEN
   ```
   Without them the Worker hands out STUN only. Home Wi-Fi and the relay still work.
5. **Demo:** create `demo/.env.local` (git-ignored):
   ```
   VITE_SERVER=wss://wii-phone-server.YOU.workers.dev
   VITE_CONTROLLER=https://wii-phone.YOU.workers.dev/
   ```
   Then either run it locally (`npm run dev:demo`, open http://localhost:5173), or host it:
   `npm run deploy:demo` builds it with those URLs and deploys a static-assets Worker named `wii-phone-demo`.
   After that, just open `https://wii-phone-demo.YOU.workers.dev` on the laptop. No terminal is needed on game night.

### Free-tier limits

- **Durable Objects:** 100,000 requests/day. Relay traffic counts as 1 request per 20 incoming messages. 4 phones on the relay at 30 Hz use the daily cap in about 4.5 hours. Phones on WebRTC (direct or TURN) don't touch it.
- **TURN:** 1,000 GB/month free. A controller uses roughly 15 MB/hour.
- **Controller and demo pages:** static assets on Workers are free and unlimited.

## iPhone notes

- Safari only. The controller must be opened from the QR code (top-level HTTPS page). Motion access is asked on the "Tap to start" button.
- If motion access was denied, quit Safari and open the link again.
- The screen is kept awake (Wake Lock, iOS 18.4+). On older iOS, set Auto-Lock to Never while playing.
- Locking the phone or switching apps drops the connection. Coming back rejoins the same slot automatically.
- Low Power Mode can throttle updates. Turn it off while playing.
- Safari can't lock orientation. If iOS flips to portrait while you steer, the controller rotates itself back to sideways (it follows gravity, not iOS). For the smoothest feel, turn on **Portrait Orientation Lock** in Control Center: the controller then stays sideways and iOS never flips it.
- Hold the phone sideways like a wheel. Steering is the twist about the screen's axis, so it doesn't matter which way round it's held. Press **Recenter** to set "straight".
