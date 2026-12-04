# iPhone test checklist (v1)

Run after both Workers are deployed and `demo/.env.local` is set. Laptop: `npm run dev:demo`, open http://localhost:5173 in Chrome.

## 1. One phone on home Wi-Fi
1. Laptop and iPhone on the same home Wi-Fi.
2. Open the Camera app, scan the QR code on the laptop, and tap the link. It must open in **Safari**.
3. Tap **Tap to start** and then **Allow** on the motion prompt.
4. Turn the phone sideways and hold it like a steering wheel.

Report back:
- Did the motion prompt appear? What did it say?
- The phone shows `P1` in red, plus `Connected` or `Connected (relay)`. Which one?
- The laptop HUD for P1 shows a path and RTT. Write down both (e.g. `direct 8 ms`).
- Turn the phone like a wheel to the right. Does `steer` go positive and the red cube turn clockwise?
- Tilt the phone towards and away from you. Does the cube tilt the same way, or is it mirrored?
- Press Gas, Brake and Action. Does each one show in the HUD?
- Press Recenter while turned. Does steer return to about 0?

## 2. Lock and unlock
1. With P1 joined, press the side button to lock the phone. Wait 10 s.
2. Unlock. Safari should still show the controller.

Report back: is it still `P1` (same slot), and how many seconds until the HUD updates again?

## 3. Screen stays awake
Leave the phone untouched on the controller for longer than your Auto-Lock time.

Report back: did the screen stay on?

## 4. Forced relay
Edit the URL in Safari: add `&relay` at the end and reload. Tap Start again.

Report back: does it show `Connected (relay)`, and what RTT does the laptop show?

## 5. Mobile data (needs the TURN key set)
Turn Wi-Fi off on the phone, so it uses mobile data, and reload the controller.

Report back: what path (`turn` or `relay`) and RTT does the laptop show?

## 6. Four phones
Friends scan the same QR code. Each phone should get its own number and colour (P1 red, P2 blue, P3 green, P4 yellow).

Report back: did all of them join and steer their own cube? Write down the path and RTT for each.

## Results

| Test | Result | Notes |
|---|---|---|
| 1. One phone, Wi-Fi | Pass | All four buttons work; turning clockwise turns the cube clockwise. iPhone 13, iOS 26.6.1. Motion prompt shown, P1 connected over Wi-Fi (direct). UI now stays sideways when iOS flips to portrait. |
| 2. Lock / unlock | Pass | Rejoined as P1. |
| 3. Screen awake | Pass | Stayed on past Auto-Lock (Wake Lock). |
| 4. Forced relay | Pass | Turning off Wi-Fi moved the phone to the relay; still playable. |
| 5. Mobile data | Pass (relay) | Works over the relay. TURN skipped: Cloudflare asks for a payment card to enable Realtime, which breaks the $0 rule. Back on Wi-Fi it now returns to direct (fixed retry bug). |
| 6. Four phones | | |
