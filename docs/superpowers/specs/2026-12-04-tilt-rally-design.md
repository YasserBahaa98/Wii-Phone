# Tilt Rally: design (milestone 1, local split screen)

## Intent

An original kart racer with items, built in Three.js, that 1–6 friends play together in split screen on one laptop (usually plugged into a TV), using their iPhones as steering wheels through this repo's phone-remote package. The point is a fun night out with a mixed group of gamers and non-gamers. It has to feel polished and fast in the way big-studio kart racers do, and it has to run smoothly on a modest laptop.

**Milestone 1 (this design):** local split screen, humans only.
**Milestone 2 (later, not built now):** online multiplayer, where each player has their own screen and still steers with their phone. Computer drivers are a candidate for milestone 2.

## Goals

- 1–6 human players, split screen on one display, phones as the controllers.
- Feels fast and satisfying: speed, drifting, boosts, hits and sound all have strong feedback.
- Fun for a mixed group: skill is rewarded, and beginners still have a chance and a good time.
- 6 vehicles, 4 themed tracks, 8 items, quick races and cups.
- Steady 60 fps at 1080p with 6 players on integrated laptop graphics.
- Runs from a URL with nothing to install, so any laptop (or Mac) on the night works.

## Non-goals (milestone 1)

- Online play, computer drivers, battle mode.
- Pointing/aiming with the phone, phone haptics.
- Keyboard or gamepad as a main way to play (a keyboard fallback for development is fine).
- Mobile browser as the game screen.
- Tuning for Mac (it should run, it won't be optimised).

## Anti-goals (failure even if it technically works)

- Stutter or frame drops with 5–6 players on a TV. Performance is a top priority for the user.
- Steering that feels laggy, twitchy or unfair on the phone.
- Looking or feeling like a cheap prototype: flat lighting, no feedback, placeholder menus, silence.
- A copy of an existing game. Everything (name, characters, items, tracks, look) is original. Genre mechanics are fine; names, characters and designs from existing games are not.
- Anything that costs money. $0 only.

## Constraints

- **Three.js** in the browser (user's decision, after weighing Godot).
- **Built around the remote package** in `packages/` (`remote-core`, `remote-three`, `remote-controller`, `worker`). The game is a consumer of it, like `demo/`.
- **Target hardware:** a laptop weaker than the dev PC (dev PC: RTX 4060 plus Intel UHD 770 integrated). Usually output to a TV over HDMI, sometimes the laptop's own screen. TV is the priority. Assume integrated graphics as the worst case.
- **$0:** Cloudflare free tier for hosting. Only CC0 (or equally free, no-attribution-required) third-party assets, with each licence checked and recorded.
- **Downloads need the user's OK** (file, source, size) before each one, per the session's safety rules. This applies to CC0 music, sounds, fonts and props.
- **Blender** (through its MCP add-on) is approved for the hero models. Blender must be running with the add-on connected while modelling.
- **The repo is public:** no secrets or personal data in commits.
- **Git:** feature branches, push freely, PRs with a short why/what/risks. Don't merge without being asked. Ask before each deploy.
- **Code style:** the ponytail approach (smallest complete change, no speculative code), plus small tests for non-trivial logic.
- **iPhone 13, iOS 26.6.1** is the test phone. Give exact test steps and what to report back.
- **The phone controller is a web page in Safari.** It sends orientation and button bits at about 30 Hz over WebRTC (relay fallback). It can't vibrate, and Safari can't lock orientation (already handled).

## Approaches considered (3D art)

| | Approach | Trade-off |
|---|---|---|
| A | Everything built in code (shapes and curves) | Tiny, all code, fast to change. Karts and robots look geometric, and charm is hard. |
| **B** | **Blender for hero models (karts, robot driver, items), code for tracks** | **Best quality where players look most and a consistent style. Needs Blender running, and models are files that are slower to change.** |
| C | CC0 asset packs for karts and props, code for tracks | Fastest start. Generic look, clashing styles, limited by what packs have. |

**Picked: B** (user's choice, on my recommendation). The kart is in front of every camera for the whole race, so that's where modelling effort pays off.

## Decided by the user

- Local split screen first; online multiplayer later.
- 1–6 players.
- Humans only for now.
- Multiple vehicles to choose from; at least 4 tracks with different themes.
- Quick races and cups; battle mode later.
- Two extra buttons on the phone: one above Gas, one above Brake.
- Mixed-skill group (some gamers, some not).
- Must feel fast and visually satisfying, at "big-studio" polish.
- Three.js, not Godot.
- 3D art approach B, using Blender.
- A catch-up item that hits everyone except the user, making them smaller and slower for a few seconds.
- A dropped trap item that fits the theme (instead of an oil slick).
- Creative freedom over theme, models, items and everything else.

## The game (proposed by me, accepted by the user)

### Theme

Working title **Tilt Rally**. A bright, chunky, toy-like world: low-poly, bold colours, strong per-track lighting. The drivers are small robots with screen faces (emissive displays) that react: a grin when they hit someone, dizzy spirals when hit, a smirk while drifting, static when shocked. Faces are texture swaps on the screen, not rigged animation.

### Vehicles (6, one clear trade-off each)

| Vehicle | Strength | Weakness |
|---|---|---|
| Buggy | All-rounder | Nothing stands out |
| Hot Rod | Top speed | Wide turns |
| Zip (mini) | Acceleration | Gets knocked around |
| Hover | Long, smooth drifts | Floaty grip |
| Brick (truck) | Shoves others aside | Slow to get going |
| Moto | Sharp handling | Fragile |

Each vehicle has stats for speed, acceleration, handling, weight (who wins a bump) and drift. Every player can pick a different one. Players pick on the TV using tilt to browse and Gas to confirm.

### Tracks (4, each with its own trick)

1. **Sunset Coast:** cliffs, palms, boardwalk. The easy opener. A sand jump is an optional shortcut.
2. **Neon Rain:** a city at night, wet glowing streets, moving traffic to dodge.
3. **Frost Peak:** ice patches with less grip, rolling snowballs.
4. **Foundry:** lava gaps to jump, conveyor belts that boost, pistons that slam down.

Races are 3 laps.

### Items (8), from glowing item cubes on the track

| Item | What it does | Who mostly gets it |
|---|---|---|
| Nitro | Speed burst (×3 for players further back) | Everyone |
| Homing Drone | Chases and hits the kart just ahead | Middle |
| Bounce Orb | Fired forward or backward, ricochets off walls | Everyone |
| Sticky Mine | Dropped behind; blinks red once armed; small blast and spin-out on touch | Front, middle |
| Shield | Blocks one hit | Leaders |
| EMP | Slows every kart near you | Middle, back |
| Magnet | Pulls you towards the kart ahead | Back |
| Power Surge | Static hits every other kart: they shrink into "low-power mode", slow down and show static on their faces for a few seconds | Back of the pack only |

Item odds depend on your race position (leaders get defensive items, the back gets catch-up items).

### Modes and flow

- **Quick race:** pick a track, race, results, pick again.
- **Cup:** the 4 tracks in a row, points per finishing place, standings between races, a podium at the end.

### Help for a mixed group

- **Assist toggle per player** on the vehicle-select screen. It gives gentle steering help that keeps you off walls, and it can't match the top speed of skilled driving.
- **Easy to start, hard to master drifting:** anyone can tap Drift and slide. Holding it longer charges a 3-tier mini-turbo (sparks change colour), which is where the skill is.
- Position-based item odds (above).

### Phone controller (changes to the package)

```
┌──────────────────────────────────────────────┐
│ [  DRIFT  ]      P3 ●  direct      [  ITEM   ] │
│                                                │
│                  [ Look back ]                 │
│ [  BRAKE  ]      [ Recenter  ]     [   GAS   ] │
└──────────────────────────────────────────────┘
```

- **Drift** above Brake (left thumb holds it while the right thumb stays on Gas).
- **Item** above Gas. Pressing Item also counts as gas, so moving the thumb up to fire doesn't cost speed.
- The middle **Action** button becomes **Look back** during races and **Pause/Back** in menus (the meaning lives in the game; the phone just sends the bit).
- Tilt steers, as today. Recenter stays.

### Feel and polish

- **Camera:** FOV widens and pulls back on boosts; small shake on landings and hits; smooth follow with a little lag on turns.
- **Speed effects:** speed lines and a radial blur at the screen edges at high speed; dense roadside props close to the track; streaking ground textures.
- **Drift and boost:** coloured sparks per mini-turbo tier, tyre smoke, boost flames, dust.
- **Hits:** squash and stretch, spin-outs, screen-face reactions, impact flashes.
- **Sound:** engine pitch follows speed; whoosh on boosts; item, hit and UI sounds; one music track per course. Engine and effect sounds made in code (Web Audio) where they sound good; CC0 files otherwise.
- **Menus and HUD:** animated, readable from a sofa. Per-player HUD shows place, lap, item slot and drift charge in large, high-contrast type. A countdown, a finish sequence, results and a podium.
- **Mid-race disconnect:** that player's kart coasts and slows, a "P3 reconnecting" banner shows, and rejoining (the package already keeps the slot) gives control back.

## Technical design

### Where it lives

A new workspace `game/` in this repo, set up like `demo/` (Vite + TypeScript, depends on `remote-three` and `three`). It's hosted the same free way as the demo: a static-assets Worker. Deploy only with the user's OK.

### Package changes (one PR, before or alongside the game)

- `MAX_PLAYERS` 4 → 6. `SLOT_COLORS` gets 6 colours that are distinct from each other on a TV. `Host.players` has 6 slots. The Worker socket cap follows (`MAX_PLAYERS * 3`). The controller's "game is full" message says 6.
- `BUTTONS` grows to five bits: `gas`, `brake`, `action`, `drift`, `item`. `parsePad` accepts `b` from 0 to 31. Tests updated.
- Controller layout as sketched above.
- `Player` exposes `drift` and `item` like the other buttons, and `onpress` fires for them.
- Keep the package generic: it knows button names, not what the game does with them.
- **Relay budget (my call).** Home Wi-Fi (direct WebRTC) is the main case. Out of the house (laptop on a hotspot, phones on mobile data) is the secondary case the user wants covered, and with no TURN it runs on the relay. At today's ~30 Hz, 6 phones on the relay would use the free Durable Object cap in about 3 hours.
  - On the relay, the phone sends at 15 Hz, and also right away when a button changes. Tilt changes smaller than a small threshold are skipped. That gives roughly 6+ hours with 6 phones, which is enough for a night.
  - The game smooths steering, so 15 Hz still feels fine.
  - The game shows a small "relay" marker per player, as the demo does today. If the cap is hit, the phones get a clear message instead of failing silently.
- `demo/` keeps working (update it to show up to 6 players, or leave it on 4; builder's call).

### Architecture

- **Simulation separate from rendering.** The race (karts, physics, items, laps, positions) runs at a fixed tick (60 Hz) with no Three.js scene objects inside it. Rendering reads the sim state and interpolates. Input arrives as a plain per-player object (steer, gas, brake, drift, item, lookBack) built from the phone, or from the keyboard during development. This is ordinary structure that lets milestone 2 add networking without a rewrite; no networking code is written now.
- **Custom arcade kart physics, no physics engine.** Karts follow the track surface (raycast or height lookup against the track), with tuned grip, drift and boost behaviour. Kart-to-kart bumps use simple spheres, with weight deciding the shove. Walls push back along the track edge.
- **Milestone 2 network model (my call): one host, sending snapshots.** The laptop that runs the race is in charge and sends race state to the other screens. That matches how the package already works, with phones talking to one host. So milestone 1 needs only the fixed tick and the separate input objects above. No lockstep or rollback, and no strict determinism. One cheap exception: use a seeded random generator for item odds and hazards, which also makes them testable.
- **Steering input smoothing.** The phone sends about 30 updates a second with a variable delay. The sim smooths steer so it feels responsive without jitter (the exact filter is the builder's call, tuned by feel on the iPhone).
- **Tracks are data.** Each track is a closed centre-line curve with width, height and banking, plus placed features (item cube rows, boost pads, hazards, shortcuts, start grid). Code generates the road, walls and progress markers from it. Props (palms, buildings, pines, machines) are instanced along the track. Race position comes from progress along the curve, plus lap count.

### Performance plan (the bar: 60 fps, 1080p, 6 players, integrated graphics)

- **Layout by player count:** 1 = full screen, 2 = halves, 3–4 = 2×2, 5–6 = 3×2.
- **One renderer, scissored viewports**, one scene shared by all views.
- **Post effects once for the whole screen:** render all views into one target, then a single composite pass does bloom, vignette and per-view speed effects (each view's rect and speed passed to the shader). Never one post-processing chain per view.
- **Few materials and textures:** models use a shared colour-palette texture (or vertex colours), so most of the world shares a handful of materials. Emissive bits on the same palette drive bloom.
- **Instancing** for repeated props, item cubes and particles. Particles on the GPU (instanced quads), not one object per particle.
- **No real-time shadow maps by default.** Baked lighting in vertex colours or textures for tracks, and a soft blob shadow under each kart. High quality may add one small shadow map if it fits the budget.
- **Distance culling and lower detail** for props, stronger with 5–6 views.
- **Quality setting:** Low and High, plus automatic resolution scaling if frame time stays over budget.
- **Small downloads:** compressed glTF (meshopt or Draco) for models.
- **Measure, don't guess:** frame time with 6 views on the dev PC's Intel UHD 770 (forcing the browser onto the integrated GPU) is the acceptance test. Track draw calls and triangles per view.
- **Acceptance bar (my call, since the party laptop is unknown):**
  - The test is the Intel UHD 770, in Chrome or Edge on Windows, on the busiest track with 6 players.
  - **Low** must hold 60 fps at native 1080p, with frames around 12 ms or less. That leaves headroom for an older laptop chip, which can be about half as fast and throttle when hot.
  - **High** must hold 60 fps on the UHD 770 with automatic resolution scaling allowed to go no lower than 75%.
  - The game starts on Low and steps up to High if frame time allows.
  - Safari on Mac must run, but isn't tuned for. Firefox isn't a target.
  - These numbers set the art budget before any Blender work starts.

### Art pipeline (Blender)

- Blender, through its MCP add-on, models the 6 karts, the robot driver (separate parts so code can lean, bob and turn the head; the face is a screen texture with expression frames), the item models and the item cube.
- Hero track props come from Blender where they define a track's look; filler props may come from CC0 packs (each download approved by the user).
- Export to compressed glTF in the game's public assets. Keep a consistent low-poly style, the shared palette and a sensible triangle budget per kart.
- Ask the user before starting Blender work (they asked to be told first).

### Testing

- Small unit tests (node test runner, like the rest of the repo) for non-trivial logic: physics step behaviour, race progress and positions, lap counting, item odds by position, cup points, and input mapping from the phone.
- A keyboard fallback for 1–2 players to test without phones.
- Visual checks in the browser pane with screenshots, and frame-time checks on the integrated GPU.
- iPhone test steps for the user: steering feel, button layout and reach, drift and item with thumbs, menus by tilt, then a 4–6 phone session with friends.

## Delivery order (my call)

Build a playable slice first, then widen. The user wants to "test it out", and how the game feels on real phones is the biggest unknown.

1. **Package changes:** 6 players, 5 buttons, the new controller layout, and the relay rate.
2. **Playable slice:**
   - Sunset Coast
   - 2 vehicles
   - Nitro, Bounce Orb and Sticky Mine
   - Drifting with mini-turbo
   - Split screen for 1–6 players
   - The lobby, a race and results
   - Placeholder art where Blender models aren't ready yet
   - Then a phone playtest with the user for steering feel and button reach.
3. **Look and feel pass on the slice:**
   - The Blender kart and robot pipeline
   - The composite post effect
   - Speed effects, sound and the HUD
   - Measured against the performance bar.
4. **Widen:**
   - The remaining vehicles, tracks and items
   - Cups and podium
   - The assist toggle
   - Menu polish
5. **Group playtest** with 4–6 phones, then tuning.

If time runs short, cut or simplify in this order: Hover and Moto, then the Magnet and EMP items, then the per-track hazards (keep each track's look). Never cut performance or steering feel.

## Done means (milestone 1)

- 1–6 friends can join by QR code and race in split screen on one laptop and a TV, with their phones as the controllers.
- 6 vehicles, 4 themed tracks, 8 items, quick races and cups, assists for beginners.
- It feels fast, polished and satisfying, with strong feedback and sound, readable from a sofa.
- Steady 60 fps at 1080p with 6 players on integrated graphics.
- It's fun with the user's friends.

## Left to the builder

- Exact physics model, tuning numbers and input smoothing (tune by feel on the iPhone).
- Track layouts and lengths, prop sets, item cube placement.
- Points table, item odds table, effect durations.
- File and module structure inside `game/`.
- Which CC0 sources to use (asking before each download).
- Shader and post-processing details, within the performance plan.
- Whether `demo/` grows to 6 players.
