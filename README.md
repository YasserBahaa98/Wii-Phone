# Wii-Phone

Turn iPhones into Wii-remote-style controllers for browser games. Scan a QR code, tap Start, tilt to steer. Nothing to install on the phone.

> **Status:** planning. No code yet. The v1 build brief is in [docs/GOAL.md](docs/GOAL.md).

## The idea

One laptop runs the game in a browser. Up to 4 friends scan a QR code on the screen, and their iPhones become controllers: tilt to steer, thumbs on on-screen buttons. The first target is a 4-player split-screen racing game, but the package is meant to drop into any game.

## How it works

```
iPhone Safari (controller page)            Laptop browser (your game)
  tilt + buttons, ~20–30 Hz      ──────▶     remote-three adapter
                                             per-player: steer, buttons, quaternion
        connection, tried in order:
        1. direct WebRTC DataChannel   (same home Wi-Fi, lowest lag)
        2. Cloudflare TURN             (phones on mobile data)
        3. WebSocket relay             (fallback when nothing else opens)

Pairing, relay and TURN credentials: one Cloudflare Worker + Durable Object (free tier)
```

## Where it's meant to work

| Scenario | Path | Feel |
|---|---|---|
| At home, everyone on the same Wi-Fi (main case) | Direct WebRTC | Low lag |
| Guest/mesh Wi-Fi that isolates devices | Relay | Slightly laggier |
| Out: laptop on a Personal Hotspot, phones on mobile data | TURN or relay | Playable, noticeably laggier |

An iPhone Personal Hotspot does not let connected devices talk to each other, so the out-of-house case always goes through the internet.

## Constraints

- **iPhone only**, via Safari. No native app.
- **$0**: Cloudflare free tier only.
- **ThreeJS first**, Godot later. The phone page and message format stay engine-neutral.
- **v1 inputs**: tilt and buttons. Pointing/aiming and haptics come later.

## Planned layout

```
packages/
  remote-core/         transport interface, rooms, message schema
  remote-controller/   the iPhone page
  remote-three/        ThreeJS adapter
worker/                Cloudflare Worker + Durable Object
demo/                  2×2 split-screen demo, one cube per phone
```

## Requirements

- Node 20+ and npm
- A free Cloudflare account (for the Worker, Pages and TURN)
- iPhone on iOS 18.4+ recommended (screen wake lock). On older iOS, set Auto-Lock to Never while playing.

## iPhone notes

- Motion access needs a tap on a top-level HTTPS page, so the controller always starts with a "Tap to start" screen.
- Safari can't lock screen orientation; the page handles the sideways grip itself.
- Low Power Mode can throttle updates and force the screen to lock. Turn it off while playing.
