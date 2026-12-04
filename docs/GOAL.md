# v1 build brief

Paste the block below as the goal when starting the v1 build. It is kept short on purpose (under 4,000 characters).

```markdown
JOB: Build v1 of Wii-Phone in this repo (F:\Github Repos\Wii Remote, GitHub YasserBahaa98/Wii-Phone). It's a reusable package that turns iPhones into Wii-style controllers for my browser games. The first target is a 4-player split-screen racing game on a laptop. Build the package plus a tiny ThreeJS demo, not the game. Read README.md first.

FIXED DECISIONS (don't revisit)
- Phone: a page in iPhone Safari, no native app. iPhone only.
- $0: Cloudflare free tier only. If anything needs payment or a card, stop and tell me.
- ThreeJS first. Keep the phone page and message format engine-neutral for Godot later.
- 1-4 players. Each phone gets a slot 1-4 with a colour, shown on the phone.
- Join: the laptop shows a QR code (URL + room code), then the player scans and taps Start.
- Transport, tried in order, invisible to the game:
  1. direct WebRTC DataChannel (unordered, maxRetransmits 0)
  2. Cloudflare TURN (free STUN too)
  3. WebSocket relay after a few seconds without a connection
- One Cloudflare Worker + Durable Object for signaling, relay, and short-lived TURN credentials. Phone page on Cloudflare Pages.
- Main case: everyone on home Wi-Fi. Secondary: laptop on a Personal Hotspot, phones on mobile data (hotspot clients can't reach each other, so TURN/relay).

V1 SCOPE
- Phone held sideways like a Wii Wheel. Roll gives steer -1..1. Buttons: Gas, Brake, Action, Recenter.
- Quaternions, not Euler angles. Recenter stores a zero point.
- Send at 20-30 Hz from sensor events, not animation frames. Message = orientation, buttons, timestamp.
- Tap-to-start calls DeviceMotionEvent.requestPermission() directly in the tap handler, on a top-level HTTPS page.
- Wake Lock, plus an "Auto-Lock: Never" hint on iOS < 18.4. Handle landscape without orientation lock.
- After a lock or app switch, rejoin the same slot via a stored player ID, with no rescan.
- ThreeJS API: per player steer, buttons, quaternion, connected; join/leave/press events.
- Out of scope: pointing, haptics, Godot.

LAYOUT: packages/remote-core, packages/remote-controller, packages/remote-three, worker/, demo/ (2x2 split screen, one cube per phone). Vite + TypeScript, qrcode, wrangler. No frameworks, minimal dependencies.

RULES
- Use the ponytail skill (/ponytail): smallest complete change, no speculative code, and a small test for non-trivial logic.
- Validate every incoming message (schema, slot range, room code) at the Worker and in the game.
- Check APIs against current iOS Safari.
- Cloudflare: my account exists. When needed, tell me to run `npx wrangler login` and to create a TURN key under Realtime > TURN. Store keys as Wrangler secrets, never in code. Never ask me to paste a token. Ask before each deploy.
- The repo is public: no secrets or personal data in commits.
- Git: commit and push freely on feature branches, and open PRs with a short why / what / risks description. Don't merge.
- I test on my iPhone 13, iOS 26.6.1. Give me exact steps and tell me what to report back.

DONE
- 4 iPhones on home Wi-Fi join via QR, and each steers its own cube.
- Still works with one phone on mobile data or forced onto the relay.
- Lock and unlock rejoins the same slot.
- The demo shows each player's path (direct/TURN/relay) and round-trip latency.
- README: setup, free Cloudflare deploy, and a 3-line integration for a new game.
- Report: what was tested on a real iPhone, what wasn't, and any free-tier limits hit.
```
