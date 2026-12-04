# Tilt Rally: phone package update + playable slice, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the phone package to 6 players and 5 buttons, then build a playable slice of Tilt Rally (one track, 2 vehicles, 3 items, drifting, 1–6 player split screen, lobby → race → results) for the first iPhone playtest.

**Architecture:** A new `game/` Vite workspace consumes `remote-three`. A pure simulation in `game/src/sim/` (no scene objects, fixed 60 Hz tick, plain serialisable state) is unit tested with node. `game/src/render/` draws it through one WebGLRenderer with scissored viewports and interpolates between ticks. `game/src/main.ts` runs a small screen state machine (lobby, race, results).

**Tech Stack:** TypeScript 7, Vite 8, three 0.187, node's built-in test runner (`--experimental-strip-types`), Cloudflare static-assets Worker for hosting.

**Spec:** `docs/superpowers/specs/2026-12-04-tilt-rally-design.md`

**Scope:** This plan covers delivery steps 1–2 of the spec (package changes and the playable slice). Steps 3–5 (Blender art and the look pass, the remaining content, the group playtest) get their own plans after the phone playtest, because what the playtest shows about steering feel will shape them.

## Global Constraints

- $0 only. Cloudflare free tier. No paid assets. No downloads without the user's OK (file, source, size).
- Repo is public: no secrets or personal data in commits. `.env.local` stays git-ignored.
- Git: feature branches, push freely, PRs with a short why/what/risks. Don't merge unless the user asks. Ask before every deploy.
- Ponytail: smallest complete change, no speculative code, small tests for non-trivial logic.
- Validate every incoming phone message at the Worker and in the game (existing `parsePad`/`parseHost`).
- Everything original: no names, characters, items or designs from existing games.
- `MAX_PLAYERS = 6`. Buttons: `gas 1, brake 2, action 4, drift 8, item 16`.
- Sim runs at a fixed 60 Hz. The sim never imports from `game/src/render/` and holds no three.js scene objects (three's math classes are allowed).
- Performance bar (spec): Low holds 60 fps at native 1080p with 6 views on the Intel UHD 770, frames ≈12 ms or less.
- Relay pacing: 15 Hz on the relay, 30 Hz on WebRTC, immediate on button change.
- Imports between local `.ts` files use explicit `.ts` extensions (repo convention, `allowImportingTsExtensions`).
- Test phone: iPhone 13, iOS 26.6.1. Every user test ends with exact steps and what to report back.

## Review Focus

1. **A phone drops mid-race** (screen lock, app switch, Wi-Fi blip). Its kart should coast to a slow roll, never crash the race, and get control back on rejoin. Tested in Task 6 (`fromPlayer` neutral input) and Task 7 (race steps with a missing input).
2. **Driving backwards over the start line, then forwards again.** No free lap. Tested in Task 7.
3. **A kart ends up outside the track** (pushed through a wall by a bump, NaN from a bad dt). It should be put back on the road, never lost. Tested in Task 5 (respawn rule).
4. **The tab is backgrounded or stalls** (TV input switch, laptop sleep). On return the loop must not run hundreds of catch-up ticks. Tested in Task 9 (`ticksToRun` cap).
5. **Lobby churn:** phones joining, leaving and rejoining while others are ready, a 7th phone, and readying up with nobody else joined. Seats must stay stable and start only when everyone joined is ready. Tested in Task 10 (lobby reducer).

---

## File structure

```
packages/remote-core/src/protocol.ts     MAX_PLAYERS 6, BUTTONS +drift +item, b 0..31
packages/remote-core/src/host.ts         SLOT_COLORS x6, Player.drift/.item
packages/remote-core/src/pace.ts         NEW shouldSend(): 30/15 Hz + relay deadband
packages/remote-core/src/pad.ts          'down' status after repeated failed connects
packages/remote-controller/index.html    new layout (Drift, Item, Look back)
packages/remote-controller/src/main.ts   uses shouldSend, 6-player + 'down' messages
demo/src/main.ts, demo/index.html        3x2 grid so 6 players show
game/                                    NEW workspace
  package.json, index.html, wrangler.jsonc
  src/main.ts                            boot, loop, screen state machine
  src/sim/rng.ts                         seeded RNG
  src/sim/track.ts                       TrackDef -> Track (samples, project)
  src/sim/vehicles.ts                    VehicleId, stats
  src/sim/kart.ts                        KartState, stepKart
  src/sim/items.ts                       item kinds, odds, projectiles, mines, boxes
  src/sim/race.ts                        Race: countdown, laps, places, events
  src/sim/input.ts                       Input, fromPlayer, SteerFilter, keyboard, autopilot
  src/sim/loop.ts                        ticksToRun
  src/lobby.ts                           lobby reducer (seats, vehicles, ready)
  src/tracks/sunset.ts                   Sunset Coast TrackDef
  src/render/layout.ts                   layout(n, w, h)
  src/render/world.ts                    road, walls, ground, sea, sky, props
  src/render/karts.ts                    placeholder kart + robot meshes, interpolation
  src/render/camera.ts                   chase camera, look back, FOV kick
  src/render/fx.ts                       drift sparks, boost flame, item meshes
  src/render/hud.ts                      per-view DOM HUD
  src/screens.ts                         lobby + results DOM screens
  test/*.test.ts                         node tests for sim, lobby, layout, loop
```

---

### Task 1: Package: 6 players and 5 buttons

**Files:**
- Modify: `packages/remote-core/src/protocol.ts` (`BUTTONS`, `MAX_PLAYERS`, `parsePad` b range)
- Modify: `packages/remote-core/src/host.ts` (`Player`, `SLOT_COLORS`, input mapping, slot comments 1-6)
- Modify: `packages/remote-controller/src/main.ts:95` ("The game is full (6 players).")
- Test: `packages/remote-core/test/core.test.ts`

**Interfaces:**
- Produces: `BUTTONS = { gas: 1, brake: 2, action: 4, drift: 8, item: 16 }`, `MAX_PLAYERS = 6`, `SLOT_COLORS = ['#e63946', '#2a9df4', '#2bb673', '#f4b400', '#9b5de5', '#ff5fa2']`. `Player` gains `drift: boolean; item: boolean`. `onpress` fires for `'drift'` and `'item'`.
- Worker needs no edit: it imports `MAX_PLAYERS`, so its socket cap becomes 18.

- [ ] **Step 1: Branch.** `git checkout main && git pull && git checkout -b feat/remote-6p`
- [ ] **Step 2: Write failing tests** in `core.test.ts`:

```ts
test('6 players, 5 buttons', () => {
  assert.equal(MAX_PLAYERS, 6);
  assert.equal(SLOT_COLORS.length, 6);
  assert.deepEqual(BUTTONS, { gas: 1, brake: 2, action: 4, drift: 8, item: 16 });
  assert.equal(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 31, ts: 1 })?.t, 'in');
  assert.equal(parsePad({ t: 'in', q: [0, 0, 0, 1], b: 32, ts: 1 }), null);
  assert.equal(parseHost({ to: 'abcdefgh', t: 'slot', slot: 6 })?.t, 'slot');
  assert.equal(parseHost({ to: 'abcdefgh', t: 'slot', slot: 7 }), null);
});
```
(`SLOT_COLORS` is imported from `../src/host.ts`.)
- [ ] **Step 3: Run** `npm test`. Expected: the new test FAILS (MAX_PLAYERS 4).
- [ ] **Step 4: Implement.**
  - `parsePad`'s b bound becomes `<= 31`.
  - `handle('in')` sets `drift: !!(m.b & 8)` and `item: !!(m.b & 16)`.
  - `hello` initialises `drift: false, item: false`.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: all pass. Typecheck flags `demo` if it relies on 4. Fix in Task 2.
- [ ] **Step 6: Commit** `feat(remote): 6 players and drift/item buttons`

### Task 2: Controller layout, relay pacing, demo 3×2

**Files:**
- Create: `packages/remote-core/src/pace.ts` (export from `index.ts`)
- Modify: `packages/remote-core/src/pad.ts` (add `{ kind: 'down' }` to `PadStatus`)
- Modify: `packages/remote-controller/index.html`, `packages/remote-controller/src/main.ts`
- Modify: `demo/src/main.ts`, `demo/index.html`
- Test: `packages/remote-core/test/core.test.ts`

**Interfaces:**
- Produces: `shouldSend(last: Sent | undefined, q: Quat, b: number, t: number, fast: boolean): boolean`, with `type Sent = { q: Quat; b: number; t: number }`. Constants: `FAST_MS = 33`, `RELAY_MS = 66`, `RELAY_DEADBAND_DEG = 0.5`.
- Produces: `PadStatus` gains `{ kind: 'down' }`. It's emitted when 3 WebSocket connects in a row close before ever receiving `ice`.

- [ ] **Step 1: Write failing tests:**

```ts
test('shouldSend paces 30 Hz direct, 15 Hz relay, buttons immediately', () => {
  const q: Quat = [0, 0, 0, 1];
  const last = { q, b: 0, t: 1000 };
  assert.equal(shouldSend(undefined, q, 0, 0, true), true);
  assert.equal(shouldSend(last, q, 1, 1001, false), true);           // button change: now
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1020, true), false); // < 33 ms
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1034, true), true);
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1050, false), false); // relay < 66 ms
  assert.equal(shouldSend(last, [0, 0, 0.1, 0.995], 0, 1067, false), true);
  assert.equal(shouldSend(last, [0, 0, 0.001, 1], 0, 1100, false), false);   // relay, < 0.5° change
  assert.equal(shouldSend(last, [0, 0, 0.001, 1], 0, 1100, true), true);     // direct: no deadband
});
```
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, `shouldSend` not exported.
- [ ] **Step 3: Implement `shouldSend`.** The angle between quats is `2·acos(|dot|)`, in degrees.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Controller.**
  - Layout per the spec sketch. Two rows:
    - Left column: `#drift` (top) and `#brake` (bottom).
    - Middle: badge, status, `#action` labelled "Look back", and `#recenter`.
    - Right column: `#item` (top) and `#gas` (bottom).
  - Item and Gas are the slot colour; Drift and Brake are grey.
  - Button ids must equal the `BUTTONS` keys (the existing loop wires them).
  - `sendInput` keeps `last: Sent` and a `fast` flag from the latest `joined` status, and calls `shouldSend`. Button handlers still force-send.
  - `render`:
    - `full` shows "The game is full (6 players)."
    - `down` shows "Can't reach the game server. If you've played for several hours today, the free daily limit may be used up (it resets at midnight UTC)."
- [ ] **Step 6: Demo.** Change the grid to 3 columns × 2 rows for 6 views (view i: column `i % 3`, row `i < 3 ? top : bottom`). The `.hud` width becomes `33.333%`. The join card stays centred.
- [ ] **Step 7: Verify locally.**
  - Run `npm run dev:worker`, `dev:controller` and `dev:demo`.
  - Open the demo, then open 6 controller tabs (the QR link plus `&relay` on some). A 7th tab should say the game is full.
  - Drift and Item light up in the demo HUD. Extend its button list text with `DRIFT` and `ITEM`.
  - Screenshot the controller at 844×390.
- [ ] **Step 8: Run** `npm test && npm run typecheck`, then **commit** `feat(controller): drift and item buttons, relay pacing, 6-player demo`.
- [ ] **Step 9: Push and open a PR** (`feat(remote): 6 players, drift/item buttons, relay pacing`) with a controller screenshot. **Ask the user before deploying** the Worker and the controller. Both need redeploying for phones to get the new layout.

### Task 3: Game workspace, seeded RNG, track geometry

**Files:**
- Create: `game/package.json` (name `game`; deps `remote-three: "*"`, `three: ^0.187.0`; dev `@types/three`; scripts `dev: vite --port 5175 --strictPort`, `build: vite build`, `deploy: vite build && wrangler deploy`)
- Create: `game/index.html` (full-window canvas, `#ui` overlay root, module script `/src/main.ts`)
- Create: `game/wrangler.jsonc` (`name: "tilt-rally"`, `compatibility_date: "2026-06-01"`, `assets.directory: "./dist"`)
- Modify: root `package.json`:
  - workspaces `+ "game"`
  - scripts `dev:game`, `deploy:game`
  - the `test` glob adds `"game/test/*.test.ts"`
- Modify: root `tsconfig.json`: include `game/src` and `game/test`
- Create: `game/src/sim/rng.ts`, `game/src/sim/track.ts`, `game/src/tracks/sunset.ts`
- Test: `game/test/track.test.ts`

**Interfaces:**
- Produces: `makeRng(seed: number): () => number`. mulberry32, returns values in [0, 1).
- Produces:
```ts
export interface TrackDef {
  id: string; name: string; laps: number;
  points: [x: number, y: number, z: number][]; // closed loop of control points, metres, y = height
  width: number;      // road width
  shoulder: number;   // drivable off-road strip beyond each road edge, before the wall
  itemRows: number[]; // fractions of lap length (0..1) where a row of item cubes sits
  props: { kind: 'palm' | 'rock' | 'hut'; every: number; offset: number }[]; // instanced along both sides
}
export interface Sample { x: number; y: number; z: number; tx: number; tz: number; s: number } // (tx,tz) unit tangent
export interface Projection { i: number; s: number; lateral: number; y: number } // lateral: + = right of travel
export interface Track { def: TrackDef; samples: Sample[]; length: number; halfWidth: number; wall: number;
  project(x: number, z: number, hint?: number): Projection; at(s: number): Sample }
export function buildTrack(def: TrackDef): Track;
```
- Samples are taken every 1 m along a closed centripetal Catmull-Rom curve (`THREE.CatmullRomCurve3`, `closed: true`, `'centripetal'`).
- `wall = halfWidth + shoulder`.
- `project` searches samples within ±40 of `hint` (whole loop when no hint) and interpolates between neighbours. "Right of travel" is `(−tz, tx)` dotted with the offset (y-up, right-handed).

- [ ] **Step 1: Scaffold** the files above and run `npm install`. Expected: `game` linked into the workspaces.
- [ ] **Step 2: Write failing tests** (`track.test.ts`) using a circle TrackDef with radius 50 and 16 points:
  - `makeRng(1)` is deterministic (same 3 values twice) and in [0, 1).
  - `length` is within 1% of 2π·50.
  - `project` of a point on the centre line gives `|lateral| < 0.1`.
  - A point 3 m outside the circle on a counter-clockwise loop gives `lateral ≈ +3` (±0.2). This pins the sign convention.
  - `project(x, z, hint)` returns the same `i` as the no-hint search for a point near `hint`.
  - `at(length + 5).s ≈ 5` (wraps).
- [ ] **Step 3: Run** `npm test`. Expected: FAIL.
- [ ] **Step 4: Implement** `rng.ts` and `track.ts`.
- [ ] **Step 5: Write `tracks/sunset.ts`.**
  - A ~1.1 km loop: a long seaside straight, a hairpin, an S-bend on the cliff and a rise with a crest that sends karts airborne (the crest is a height bump in `points`).
  - `width: 14`, `shoulder: 6`, `laps: 3`, `itemRows: [0.18, 0.52, 0.8]`.
  - Palms and rocks along the sides.
  - Add one test that it builds and has length between 900 and 1400.
- [ ] **Step 6: Run** `npm test`. Expected: PASS. **Commit** `feat(game): workspace, seeded rng, track geometry, Sunset Coast layout`.

### Task 4: Vehicles and kart physics

**Files:**
- Create: `game/src/sim/vehicles.ts`, `game/src/sim/kart.ts`
- Test: `game/test/kart.test.ts`

**Interfaces:**
- Consumes: `Track`, `Projection` (Task 3), `Input` (defined here, re-exported by `input.ts` in Task 6).
- Produces:
```ts
export type VehicleId = 'buggy' | 'hotrod';
export interface VehicleStats { name: string; top: number; accel: number; turn: number; weight: number; drift: number }
export const VEHICLES: Record<VehicleId, VehicleStats>; // buggy {top 28, accel 14, turn 2.2, weight 1, drift 1}; hotrod {top 31, accel 11, turn 1.8, weight 1.1, drift 0.9} (starting values, tune by feel)
export interface Input { steer: number; gas: boolean; brake: boolean; drift: boolean; item: boolean; back: boolean }
export const NEUTRAL: Input;
export interface KartState { x: number; y: number; z: number; heading: number; speed: number; slip: number; vy: number;
  air: boolean; driftDir: -1 | 0 | 1; driftCharge: number; boost: number; spin: number; i: number; s: number; lateral: number;
  offroad: boolean; safeS: number }
export const DT = 1 / 60;
export const DRIFT_TIERS = [0.6, 1.3, 2.2];        // seconds of drift charge for tier 1/2/3
export const TIER_BOOST = [0, 0.5, 0.9, 1.4];      // boost seconds by tier on release
export function driftTier(charge: number): 0 | 1 | 2 | 3;
export function spawnKart(track: Track, s: number, lateral: number): KartState;
export function stepKart(k: KartState, input: Input, v: VehicleStats, track: Track): void; // mutates, one DT
```
- Heading 0 faces +z. Forward is `(sin h, cos h)`.
- **Algorithm** (the tests pin behaviour; this pins the model):
  - **Spin:** while `spin > 0`, there is no control, `speed *= 0.96`, the heading rotates, and `spin -= DT`.
  - **Speed:**
    - Gas accelerates towards `top × (offroad ? 0.45 : 1) × (boost > 0 ? 1.35 : 1)`, with acceleration `accel × (1 − speed/topNow)`.
    - Brake slows at 30 m/s², then reverses to −8 m/s.
    - With neither pressed, drag is 6 m/s².
    - Boost counts down.
  - **Turn rate:** `turn × steer × min(1, |speed|/8) × sign(speed)`.
  - **Drift:**
    - Starts when `drift` is pressed, `|steer| > 0.2`, `speed > 10` and the kart is on the ground. Then `driftDir = sign(steer)`.
    - While drifting, the effective steer is `driftDir × (0.55 + 0.45 × steer × driftDir)`, multiplied by 1.25 and by `v.drift`. Slip pushes outward.
    - Charge builds at `DT × (1 + 0.5 × |steer|)`.
    - On release, `boost = max(boost, TIER_BOOST[tier])`.
    - The drift ends with no boost if `speed < 6` or the kart hits a wall.
  - **Movement:** position moves by forward × speed + right × slip. Slip decays ×0.85 per tick.
  - **Track position:** project onto the track with hint `i`. `offroad = |lateral| > halfWidth`.
  - **Wall:** at `|lateral| > wall`, clamp back to the wall, `speed *= 0.7`, cancel the drift, and set `slip = 0`.
  - **Respawn:** if `|lateral| > wall + 5`, or y is more than 10 below the ground, or any field is NaN, put the kart back at `track.at(safeS)` facing the tangent, at speed 0. `safeS` is updated whenever the kart is on the road and on the ground.
  - **Height:** on the ground, if the new ground is more than 0.05 below y and the kart is rising faster than the ground falls, it takes off (`air`, keeping `vy`). Otherwise y snaps to the ground and `vy = Δground/DT`. In the air, `vy −= 30 × DT`, and the kart lands when `y ≤ ground`. There is no steering in the air.

- [ ] **Step 1: Write failing tests** on the 50 m circle track from Task 3 (export a `circleTrack()` helper in `game/test/helpers.ts`):
  - Gas for 10 s: speed ends within 3% of `top`, and never above `top × 1.01`.
  - Gas then brake: speed reaches ≤ 0 within 2 s of braking.
  - Steer 1 at speed: heading changes in the positive direction. Steer −1: negative.
  - Drift held 2.5 s while turning, then released: `boost ≥ TIER_BOOST[3] − DT`. Held 0.3 s: `boost === 0`.
  - `driftTier(0.59) === 0`, `driftTier(0.6) === 1`, `driftTier(2.2) === 3`.
  - Off-road top speed (kart held at lateral = halfWidth + 3) is less than 0.5 × top.
  - A kart driven straight at the wall never ends a tick with `|lateral| > wall + 0.01`.
  - **Review focus 3:** a kart set to `x = 1e4`, and a kart with `speed = NaN`, both end the next step on the road, at `|lateral| ≤ halfWidth` and with finite values.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `vehicles.ts` and `kart.ts`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. **Commit** `feat(game): arcade kart physics with drift mini-turbo`.

### Task 5: Items (slice: Nitro, Bounce Orb, Sticky Mine) and item cubes

**Files:**
- Create: `game/src/sim/items.ts`
- Test: `game/test/items.test.ts`

**Interfaces:**
- Consumes: `KartState`, `Track`, `makeRng`.
- Produces:
```ts
export type ItemKind = 'nitro' | 'orb' | 'mine';
export const ODDS: Record<'front' | 'mid' | 'back', Record<ItemKind, number>>;
  // front {nitro 2, orb 3, mine 5}; mid {nitro 3, orb 4, mine 3}; back {nitro 6, orb 3, mine 1}
export function bucket(place: number, count: number): 'front' | 'mid' | 'back'; // place 1 = front; last third (ceil) = back; 1 player = mid
export function rollItem(place: number, count: number, rng: () => number): { kind: ItemKind; uses: number }; // nitro uses 3 in 'back', else 1
export interface Box { x: number; z: number; y: number; hidden: number }   // hidden = ticks until it reappears
export function placeBoxes(track: Track): Box[];   // 5 across the road width at each itemRows fraction
export interface Shot { kind: 'orb' | 'mine'; owner: number; x: number; z: number; y: number; dx: number; dz: number; age: number; i: number }
export const HIT_SPIN = 1.0;         // seconds of spin when hit
export const BOX_RESPAWN = 180;      // ticks
export function fire(kind: ItemKind, k: KartState, owner: number, backward: boolean, track: Track): Shot | null; // nitro: sets k.boost = max(k.boost, 1.2), returns null
export function stepShots(shots: Shot[], karts: KartState[], track: Track): { hit: number; by: number; kind: Shot['kind'] }[]; // mutates; removes spent shots; applies spin + speed *= 0.3 to hit karts
```
- **Orb:** speed is the kart's speed + 30 m/s along heading (or reversed when `backward`). It reflects off walls by mirroring the lateral component against the tangent, dies at 6 s (360 ticks), and hits within 1.6 m. It ignores its owner for 20 ticks.
- **Mine:** placed 3 m behind the kart, armed after 30 ticks, hit radius 1.8 m. It hits anyone once armed, owner included. It never expires in the slice.
- Shots ride at the track height.

- [ ] **Step 1: Write failing tests:**
  - `bucket(1, 6) === 'front'`, `bucket(6, 6) === 'back'`, `bucket(5, 6) === 'back'`, `bucket(3, 6) === 'mid'`, `bucket(1, 1) === 'mid'`.
  - 10,000 rolls for `back` with `makeRng(7)` give a nitro share within ±3% of 6/10. The same seed gives the same sequence.
  - `rollItem` for last place with kind nitro gives `uses === 3`.
  - `placeBoxes(sunset).length === 15`.
  - An orb fired at a kart 10 m ahead hits it within 1 s. The hit kart has `spin === HIT_SPIN` and reduced speed.
  - An orb fired straight at a wall (heading across the track) is still on the track 1 s later (it reflected), with `|lateral| ≤ wall`.
  - A mine doesn't hit its owner in its first 30 ticks, and hits a kart driven over it afterwards.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(game): nitro, bounce orb, sticky mine, item cubes`

### Task 6: Input: phone mapping, steering filter, keyboard, autopilot

**Files:**
- Create: `game/src/sim/input.ts` (re-exports `Input` and `NEUTRAL` from `kart.ts`)
- Test: `game/test/input.test.ts`

**Interfaces:**
- Consumes: `Player` from `remote-three`, `Track`, `KartState`.
- Produces:
```ts
export function fromPlayer(p: Player | undefined): Input; // gas = p.gas || p.item; back = p.action; disconnected/undefined -> NEUTRAL
export class SteerFilter { next(raw: number): number }   // per tick: deadzone 0.04, exponential smoothing with 50 ms time constant
export const KEYSETS: { left: string; right: string; gas: string; brake: string; drift: string; item: string; back: string }[];
  // [0] ArrowLeft/ArrowRight/ArrowUp/ArrowDown/ShiftRight/Enter/Slash ; [1] KeyA/KeyD/KeyW/KeyS/KeyQ/KeyE/KeyR  (KeyboardEvent.code)
export function fromKeys(down: ReadonlySet<string>, set: number): Input;
export function autopilot(k: KartState, track: Track): Input; // dev only (?dummies=N): steer towards track.at(k.s + 12), gas on
```
- **Review focus 1:** a disconnected phone gives `NEUTRAL`, so the kart coasts on drag.

- [ ] **Step 1: Write failing tests:**
  - `fromPlayer(undefined)` deep-equals `NEUTRAL`.
  - A connected player with `item: true, gas: false` gives `gas: true, item: true`.
  - A player with `connected: false` and `gas: true` gives `NEUTRAL`.
  - `SteerFilter`: input 0.03 gives 0 (deadzone). A step from 0 to 1 is ≥ 0.6 after 3 ticks and ≥ 0.98 after 15.
  - `fromKeys(new Set(['ArrowLeft', 'ArrowUp']), 0)` gives `steer: -1, gas: true`.
  - `autopilot` on the circle track keeps a kart within the walls for 20 s of simulation.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS. **Commit** `feat(game): input mapping, steering filter, keyboard and dev autopilot`.

### Task 7: Race: countdown, laps, places, events

**Files:**
- Create: `game/src/sim/race.ts`
- Test: `game/test/race.test.ts`

**Interfaces:**
- Consumes: Tasks 3–6.
- Produces:
```ts
export interface Entry { seat: number; vehicle: VehicleId }
export type Phase = 'countdown' | 'racing' | 'done';
export interface Racer { seat: number; vehicle: VehicleId; k: KartState; lap: number; lapMax: number; place: number;
  finish: number | null; item: { kind: ItemKind; uses: number } | null; itemHeld: boolean }
export type RaceEvent = { t: 'go' } | { t: 'lap'; seat: number; lap: number } | { t: 'finish'; seat: number; place: number }
  | { t: 'pickup'; seat: number } | { t: 'fire'; seat: number; kind: ItemKind } | { t: 'hit'; seat: number; by: number }
  | { t: 'boost'; seat: number; tier: number } | { t: 'wall'; seat: number };
export const COUNTDOWN = 180; export const FINISH_GRACE = 30 * 60; // ticks
export class Race {
  tick: number; phase: Phase; racers: Racer[]; shots: Shot[]; boxes: Box[]; events: RaceEvent[];
  constructor(track: Track, entries: Entry[], seed: number);
  step(inputs: (Input | undefined)[]): void; // indexed like racers; undefined -> NEUTRAL; clears and refills `events`
  standings(): Racer[];                       // finished by finish tick, then by progress
}
```
- **Grid:** two columns 3 m apart, rows 6 m apart, behind s = 0, in entry order.
- **Countdown:** inputs are ignored. `go` fires at tick 180.
- **Progress:** `lap × length + s`.
- **Laps:**
  - A lap counts when s wraps from > 0.9·L to < 0.1·L and `lapMax` on this lap reached > 0.5·L.
  - Wrapping the other way (backwards over the line) decrements the lap.
  - `lap` starts at 0, and the kart finishes at `lap === laps`.
- **Items:**
  - A pickup happens within 2 m of a visible box, only if `item === null`. The roll uses the current place and the seeded RNG.
  - Item use is the rising edge of `input.item` (track `itemHeld`). `back` held means fire backward.
- **Bumps:** karts closer than 1.8 m are pushed apart by the overlap, split by the inverse of `weight`.
- **Phase `done`:** when every racer has finished, or `FINISH_GRACE` after the first finish.

- [ ] **Step 1: Write failing tests** on the circle track:
  - Nobody moves during the countdown even with gas held. `go` fires exactly once.
  - Autopilot racers complete 3 laps and `phase === 'done'`. `finish` events are in place order.
  - **Review focus 2:** a kart reversed over the start line and then driven forward over it ends with `lap === 0` (no free lap).
  - **Review focus 1:** `step([input, undefined])` for 600 ticks doesn't throw, and racer 2 coasts (speed is non-increasing after `go`).
  - Two karts placed at the same point are ≥ 1.79 m apart after one step. The heavier kart moved less.
  - `new Race(t, e, 5)` and a second `Race(t, e, 5)` given identical inputs produce identical racer states after 1200 ticks (needed for the online milestone and for tests).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS. **Commit** `feat(game): race rules, laps, places, events`.

### Task 8: World and kart rendering (placeholder art)

**Files:**
- Create: `game/src/render/world.ts`, `game/src/render/karts.ts`, `game/src/render/fx.ts`

**Interfaces:**
- Consumes: `Track`, `Race`, `Racer`, `Box`, `Shot`, `SLOT_COLORS`.
- Produces:
```ts
export function buildWorld(track: Track, scene: THREE.Scene): { update(race: Race, alpha: number): void }; // road, walls, ground, sea, sky, instanced props + boxes
export function buildKarts(race: Race, scene: THREE.Scene, colors: string[]): { update(race: Race, prev: KartState[], alpha: number): void };
export function buildFx(scene: THREE.Scene): { update(race: Race, alpha: number): void };       // drift sparks per tier, boost flame, shot meshes
```
- **Materials:** ≤ 8 for the whole world. Use vertex colours or one shared palette `DataTexture`, `MeshLambertMaterial` (cheap on integrated GPUs) and `FogExp2`.
- **Road:** one `BufferGeometry` ribbon from `track.samples`, with kerb stripes in vertex colour and walls as a second ribbon.
- **Props, item cubes, sparks and shots:** each is one `InstancedMesh`.
- **Kart placeholder:** a body box in the slot colour, 4 wheel cylinders and a robot head (a box with an emissive face plane). It's built once per racer from shared geometry.
- **Interpolation:** `lerp(prev, current, alpha)` for position and heading (shortest-arc lerp for the angle). Karts lean into turns and drifts (visual roll only).
- **Drift sparks:** colours per tier: tier 1 `#4cc9f0`, tier 2 `#ff9f1c`, tier 3 `#c77dff`.

- [ ] **Step 1: Implement** the three modules.
- [ ] **Step 2: Wire a temporary view** in `main.ts`: one full-screen chase camera on seat 0, keyboard set 0, plus `?dummies=5` autopilots.
- [ ] **Step 3: Verify in the browser pane** (`npm run dev:game`, open `?dummies=5`). Take screenshots of:
  - the start grid
  - the straight
  - a drift with sparks
  - a crest jump
  - an orb and a mine on track

  Expected: no console errors, and all 6 karts visible and moving.
- [ ] **Step 4: Check draw calls.** `renderer.info.render.calls` for one view, logged once: **≤ 60**.
- [ ] **Step 5: Commit** `feat(game): Sunset Coast world, placeholder karts, drift and item effects`.

### Task 9: Split screen, cameras, fixed-tick loop

**Files:**
- Create: `game/src/render/layout.ts`, `game/src/render/camera.ts`, `game/src/sim/loop.ts`
- Modify: `game/src/main.ts`
- Test: `game/test/layout.test.ts`

**Interfaces:**
- Produces:
```ts
export interface Rect { x: number; y: number; w: number; h: number } // CSS px, top-left origin
export function layout(n: number, w: number, h: number): Rect[]; // 1 full; 2 top/bottom halves; 3-4 2x2 (row-major); 5-6 3x2 (row-major)
export function ticksToRun(accMs: number): { ticks: number; accMs: number }; // 1000/60 per tick, at most 5 ticks; leftover beyond the cap is dropped
export class ChaseCam { camera: THREE.PerspectiveCamera; update(k: KartState, interp: { x: number; y: number; z: number; heading: number }, back: boolean, dt: number): void }
  // 6 m behind, 2.5 m up, looks 4 m ahead; damped follow; FOV 70 + 12 × boost factor; back = camera in front looking back
```
- **Render loop:** read inputs, run `ticksToRun` steps of `race.step`, then per view set the viewport and scissor (WebGL y flipped from `Rect`) and render with that seat's `ChaseCam`. Keep `prev` kart states for interpolation.
- Pixel ratio is `min(devicePixelRatio, 1)` (internal 1080p on a 1080p TV). Antialias is off on Low.

- [ ] **Step 1: Write failing tests:**
  - `layout(1, 1920, 1080)` is `[{0, 0, 1920, 1080}]`.
  - `layout(2, …)` gives two 1920×540 rects.
  - `layout(3, …)` gives three 960×540 rects in a 2×2 (row-major).
  - `layout(6, …)` gives six 640×540 rects.
  - The sum of rect areas never exceeds w·h.
  - **Review focus 4:** `ticksToRun(16.7)` gives 1 tick. `ticksToRun(10_000)` gives 5 ticks and `accMs < 1000/60`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Verify in the pane** with `?dummies=5`:
  - 6 views at 1920×1080, each following its own kart.
  - Layouts for 1, 2, 4 and 6 seats via `?dummies=0..5`.
  - Look back with the keyboard.
  - Screenshots.
- [ ] **Step 6: Commit** `feat(game): split screen for 1-6, chase cameras, fixed 60 Hz loop`.

### Task 10: Lobby, results, HUD and the phone flow

**Files:**
- Create: `game/src/lobby.ts`, `game/src/screens.ts`, `game/src/render/hud.ts`
- Modify: `game/src/main.ts`
- Test: `game/test/lobby.test.ts`

**Interfaces:**
- Consumes: `ThreeRemote` (`players`, `onjoin`, `onleave`, `onpress`, `qr()`), `Race`, `layout`.
- Produces:
```ts
export interface Seat { slot: number; vehicle: VehicleId; ready: boolean; connected: boolean } // slot = phone slot 1-6, or 101/102 for keyboard seats; Race Entry.seat = Seat.slot
export interface Lobby { seats: Seat[]; startAt: number | null }   // startAt = performance.now() ms when the 3 s auto-start fires
export type LobbyAction = { t: 'join'; slot: number } | { t: 'leave'; slot: number } | { t: 'next' | 'prev' | 'ready'; slot: number } | { t: 'tick'; now: number };
export function lobbyReduce(l: Lobby, a: LobbyAction): Lobby; // pure
export function mountLobby(root: HTMLElement, qr: HTMLElement): { render(l: Lobby): void; destroy(): void };
export function mountResults(root: HTMLElement): { render(standings: Racer[]): void; destroy(): void };
export function mountHud(root: HTMLElement): { update(race: Race, rects: Rect[], players: (Player | undefined)[]): void };
```
- **Lobby rules:**
  - `join` adds a seat (or marks an existing seat connected), sorted by slot. The default vehicle is `'buggy'`.
  - `leave` marks the seat not connected and not ready. The seat is kept, so a rejoin restores the vehicle.
  - `next`/`prev` cycle the vehicle and clear ready.
  - `ready` toggles.
  - On `tick`:
    - If at least one connected seat exists and all connected seats are ready, `startAt ??= now + 3000`.
    - Otherwise `startAt = null`.
    - Any other action that breaks the condition clears `startAt` immediately.
  - Seat colour: phone seats use `SLOT_COLORS[slot - 1]`. Keyboard seats use `#ffffff` and `#9aa0a6`.
  - Disconnected seats are dropped at race start.
- **Phone mapping in the lobby:**
  - Tilt past ±0.5 means next/prev, repeating every 350 ms while held (debounced in `main.ts`).
  - The Gas press is `ready`.
  - The 7th phone is already refused by the package.
- **Race to results:** when `phase === 'done'`, show results. A Gas press from anyone after 3 s goes back to the lobby, with ready cleared and vehicles kept.
- **HUD per view:**
  - Place (large, e.g. "2nd"), `Lap 2/3`, an item slot (text glyph placeholder plus uses) and a drift-tier pip in the tier colour.
  - A "RELAY" tag when `player.path === 'relay'`.
  - A "P3 reconnecting…" banner when not connected.
  - Countdown numbers and "GO!" centred per view.
  - Font size scales with the rect height (place ≈ 12% of the view height) so it's readable from a sofa.
- **Keyboard seats:** `?keys=1|2` seats keyboard players as slots 101/102 so they never clash with phones. Same lobby, with Left/Right/Up keys.

- [ ] **Step 1: Write failing tests** for `lobbyReduce`:
  - **Review focus 5:**
    1. Join 1, join 2, ready 1, `tick(0)`: `startAt` is null.
    2. Ready 2, `tick(0)`: `startAt === 3000`.
    3. Leave 2: `startAt` is null, and seat 2 is kept as not connected.
    4. `tick(100)`: `startAt === 3100`, because the only connected seat is ready.
    5. Join 2 again: its vehicle is unchanged, it isn't ready, and `startAt` is null.
  - `next` from `'buggy'` gives `'hotrod'`, and again gives `'buggy'`. `next` clears ready.
  - Ready plus `tick` with only one seat joined sets `startAt` (solo is allowed).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement** `lobby.ts`. **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Implement** the screens, the HUD and the `main.ts` state machine (`'lobby' | 'race' | 'results'`).
- [ ] **Step 6: Verify end to end locally** with the worker, the controller and the game:
  1. 2 controller tabs plus `?keys=1` join and pick vehicles.
  2. Everyone readies and the race starts.
  3. Close one tab mid-race: the banner shows and the kart coasts.
  4. Reopen the tab: the same seat gets control back.
  5. Finish, see the results, go back to the lobby.

  Take screenshots of each screen.
- [ ] **Step 7: Commit** `feat(game): lobby, results, HUD and phone flow`.

### Task 11: Performance check, deploy and iPhone playtest

**Files:**
- Modify: `game/src/main.ts` (`?stats`: overlay with frame ms (avg and 99th percentile over 5 s), draw calls and triangles per frame)
- Modify: `README.md` (a Tilt Rally section: run, deploy, keys); `.gitignore` already covers `game/.env.local`
- Create: `docs/PLAYTEST-1.md` (steps and results table)

- [ ] **Step 1: Measure** on the Intel UHD 770, run in Chrome with `--force_low_power_gpu` in a separate profile directory, at 1920×1080, with `?dummies=5&stats` on Sunset Coast for 60 s.
  - Pass: average ≤ 12 ms and 99th percentile ≤ 16.7 ms.
  - On a fail, cut prop density and far plane first. Record the numbers in the PR.
- [ ] **Step 2: Fix** whatever the measurement shows, re-measure, then **commit** `perf(game): …` (only if changes were needed).
- [ ] **Step 3: Write `docs/PLAYTEST-1.md`** (steps for the user's iPhone 13). Report back on each item:
  - Join from the TV QR code.
  - Can your thumbs reach Drift and Item while holding Gas?
  - Steering feel: lag, twitchiness, deadzone.
  - A drift to tier 3.
  - Firing an orb forward and backward.
  - Dropping a mine.
  - Lock and unlock mid-race.
  - Relay mode via mobile data.
  - Results back to the lobby.
- [ ] **Step 4: Push** `feat/tilt-rally-slice` and **open a PR** with screenshots and the perf table.
- [ ] **Step 5: Ask the user** before deploying the Worker, the controller and the game (`game/.env.local` holds `VITE_SERVER` and `VITE_CONTROLLER`, mirroring `demo/.env.local`). After their OK, run `npm run deploy:worker && npm run deploy:controller && npm run deploy:game`, and give them the game URL and the playtest doc.
