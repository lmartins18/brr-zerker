# Brr-zerker

A first-person snowball-fighting arena game that runs in your browser, built with [Three.js](https://threejs.org/)
for the PVD Code & Coffee Winter Hackathon 2026.

### ▶ [Play the game](https://lmartins18.github.io/brr-zerker/) · 🎞 [View the presentation](https://lmartins18.github.io/brr-zerker/presentation/)

- **Game:** https://lmartins18.github.io/brr-zerker/ (press **Quick match** to join whoever is playing, or share
  the URL including its `#room`). On a phone, use **Add to Home Screen** to install it as an app.
- **Presentation:** https://lmartins18.github.io/brr-zerker/presentation/ (arrow keys to navigate, **N** for speaker
  notes, **F** for fullscreen)

Made by **Luis Martins** and **Andre Savage**. Contributions welcome: fork the repo and open a pull request against
`main`.

## What's in it

- **Quake / Unreal Tournament movement:** strafe-jumping, bunny hopping, dodges and wall dodges, slides, ice, jump
  pads, snow-jumps off your own blasts
- **Online play with no server:** peer-to-peer rooms, a lobby with **Quick match** and a **Matches** list, invite links
- **Matches:** first to 10 freezes or 5:00, a countdown, a winner screen with a podium, then the next round
- **Six fighters** (Penguin, Polar Bear, Snowman and three fur trappers) with their own health and speed, skins, hats,
  neck items and jackets in the **Locker**; the Snowman's **Pack It On** buff, Penguin **Belly Slide** and Bear
  **Ground Slam**
- **Weapons and pickups:** Snowball, Slushgun, Flurry, Icicle Lance, Avalanche Launcher (exploding shells), Snow Bomb,
  plus a **Mitten Smack** melee; health, armor and power-ups (**Brr-zerk** ×3 damage, Whiteout, Sugar Rush)
- **Winter juice:** freeze-streak splashes (DOUBLE FREEZE, BRR-ZERK!), a Santa announcer, a crying Santa when you get
  frozen, synthesized sound effects, snow splats and shockwaves
- **Phones and tablets:** on-screen touch controls, a phone HUD, installable **PWA** that opens offline into solo play

## Getting started

```bash
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

## Scripts

| Command           | What it does                          |
| ----------------- | ------------------------------------- |
| `npm run dev`     | Start the dev server with hot reload  |
| `npm run build`   | Type-check and build to `dist/`       |
| `npm run preview` | Serve the production build locally    |
| `npm test`        | Run the client tests (movement, physics, accounts) |
| `cd server && npm test` | Run the accounts/coins API tests |

## Project layout

```
index.html               Page shell, HUD and click-to-play overlay
src/main.ts              Wires everything together; fixed 60 Hz simulation loop
src/sim/                 Gameplay simulation (no rendering, no DOM)
  pmove.ts               Quake-style movement math (friction, accel, air strafing)
  player.ts              Player body on Rapier's character controller (jump, dodge, slide)
  arena.ts               Rapier collision world built from map data
  snowballs.ts           Snowballs in flight (ray-cast so they can't tunnel)
src/content/maps/        Map data (Igloo Yard greybox)
src/render/              Three.js views: arena, sky + snowfall, snowballs, players
  characters/            Character models from primitives: penguin, bear, snowman, trappers, wearables
src/net/                 Peer-to-peer session, wire protocol, smoothed remote players
src/input/               Keyboard + pointer-locked mouse, or on-screen touch controls -> input frames
src/ui/                  HTML HUD, menus (start screen, Locker, Matches), minimap, splashes, frozen screen
src/audio/               Synthesized sound effects and the announcer
src/account/             Optional login (Auth0) + coins: overlay panel, HUD counter, API client
server/                  Accounts + coins API (Node, Hono, node:sqlite); own package.json and Dockerfile
docs/SPEC.md             Game spec
docs/AUTH.md             Accounts setup: Auth0, env vars, running and deploying the API
docs/MULTIPLAYER.md      How multiplayer and matchmaking work
public/                  PWA manifest, service worker, icons, announcer clips
presentation/            Hackathon slides (served at /presentation/)
```

## Multiplayer

Peer-to-peer over WebRTC (Trystero), no game server. **Quick match** joins the busiest open match (or starts
one), and **Matches** lists live matches to join; matches are advertised in a shared lobby room. The URL hash is
always the current match, so **Invite** copies a link that drops friends into your room.

How it all works, from signaling to host election and its limits: **[docs/MULTIPLAYER.md](docs/MULTIPLAYER.md)**.

- Needs a secure context (https, or `localhost`). To test from a phone or another computer on your network, run
  `npx vite --host`: it serves **https** with a self-signed certificate (accept the browser warning once), e.g.
  `https://192.168.1.20:5173/#test`. Over plain `http://` the game still runs, but solo.
- Players behind strict NAT need a TURN relay: copy `.env.example` to `.env.local` and fill in `VITE_TURN_*`.
- Two windows on one machine work for testing (e.g. two Safari windows on `http://localhost:5173/`, Quick match in each).

## Accounts

Login is optional: **Quick play** works without an account. Guests earn coins (+1 per snowball hit on another
player) that stay in their browser. **Log in to save progress** (Auth0) stores coins in a small SQLite-backed API in
`server/`, and the first login carries the guest coins over.

To enable it, fill in `.env.local` from `.env.example` and run the API (`cd server && npm install && npm run dev`).
Without those settings, the login button stays hidden. Setup, including the Auth0 dashboard steps and homelab
deploy, is in [docs/AUTH.md](docs/AUTH.md).

## Controls

**Desktop:** WASD move · mouse look · click to throw (hold for automatic weapons) · Space jump (hold to bunny hop) ·
double-tap a direction or Shift to dodge (also off walls) · C crouch / slide · **E** ability · **Q** or middle click
Mitten Smack · 1–6 or mouse wheel to pick a weapon, **X** for the previous one · **M** mute · Esc releases the mouse

**Touch** (phones and tablets, landscape): left thumb moves (floating stick) · drag on the right half to look ·
Fire (hold to keep throwing, drag to aim) · Jump (hold to bunny hop) · Dodge (the way you move) ·
Crouch (tap to toggle, hold to slide) · Ability · Smack · Swap weapon · ❚❚ pauses

## Stack

- Three.js
- Rapier (WASM collision)
- Trystero (WebRTC peer-to-peer, Nostr relays for signaling)
- Web Audio (synthesized sound effects) + pre-generated edge-tts announcer clips
- PWA: web app manifest + service worker
- TypeScript, Vite, Vitest; GitHub Actions deploys to GitHub Pages
- Auth0 (optional login) + a Node/Hono/SQLite coins API

## Future features

Not built yet; planned for after the hackathon. The full design is in the [game spec](docs/SPEC.md).

**Gameplay**
- Bots for solo practice and to fill empty matches
- More maps (Frozen Lake, Ski Lodge, Glacier Fortress) and modes (Team Freeze, Capture the Carrot, King of the Igloo)
- Abilities for the fur trappers (Flint, Pelt, Ridge)
- Per-character hitboxes (all fighters share one capsule today)
- Settings screen: mouse sensitivity, FOV, volume, invert Y, key rebinding
- Damage direction indicator and a full Tab scoreboard
- Music and gamepad support

**Online**
- A TURN relay so players on strict networks (some mobile carriers, locked-down Wi-Fi) can always connect
- Switch on accounts: an Auth0 tenant plus the coins API deployed (steps in [docs/AUTH.md](docs/AUTH.md))

**Progression**
- XP, levels and challenges
- A cosmetics shop for the coins players earn

**Polish**
- The heading-up radar minimap (open PR #9) as an alternative to the north-up one
- A smaller first-person weapon on phones, clear of the touch buttons
