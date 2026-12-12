import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import './style.css';
import { account } from './account'; // [account] first: restores the #room hash after an Auth0 redirect
import { iglooYard } from './content/maps/iglooYard';
import type { InputDevice } from './input/device';
import { KeyboardMouse } from './input/keyboardMouse';
import { isTouchDevice, TouchControls } from './input/touch';
import { decodeState, encodeState } from './net/protocol';
import { RemotePlayer } from './net/remotePlayer';
import { bestMatch, Lobby, lobbyRole, MAX_PLAYERS, shouldMerge, type Listing } from './net/lobby';
import { Session } from './net/session';
import { buildArenaView } from './render/arenaView';
import { PlayerView } from './render/playerView';
import { createSky } from './render/sky';
import { SnowballView } from './render/snowballView';
import { Arena } from './sim/arena';
import { COMBAT, Combat, hitDamage } from './sim/combat'; // [abilities] hitDamage
import { getCharacter } from './content/characters'; // [abilities]
import { ABILITY, abilityFor, slamHit } from './sim/abilities'; // [abilities]
import { TICK } from './sim/constants';
import { Player } from './sim/player';
import { Snowballs } from './sim/snowballs';
import { Hud } from './ui/hud';
import { lookFromLoadout, parseLook } from './content/look';
import { newRoomId, roomFromUrl, setRoomInUrl } from './ui/identity';
import { loadLoadout } from './ui/loadout';
import { createMenus, type MatchChoice } from './ui/menus';
import { loadName, saveName } from './ui/playerName';
import { Footsteps } from './audio/footsteps'; // [fx]
import { sfx } from './audio/sfx'; // [fx]
import { SplatView } from './render/splatView'; // [fx]
import { ME, Streaks } from './sim/streaks'; // [streaks]
import { SplashView } from './ui/splash'; // [streaks]
import { Minimap } from './ui/minimap'; // [minimap]

const HORIZONTAL_FOV = 100;
const MAX_FRAME_TIME = 0.25;
/** Send movement every other tick (30 Hz). */
const STATE_SEND_INTERVAL = 2;
/** Quick match listens to the lobby this long (from when it started listening) before creating a new match. */
const QUICK_MATCH_WAIT_MS = 4000;
/** A player who joined a listed match but still sees nobody after this long may be moved to a live one. */
const JOINED_ALONE_GRACE_MS = 10000;
/** Leave the lobby once it has not been needed for this long (avoids churn when pausing briefly). */
const LOBBY_LINGER_MS = 5000;
/** The standby host starts advertising once the host has missed this long, before WebRTC notices it left. */
const STANDBY_TAKEOVER_MS = 3500;

await RAPIER.init();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.querySelector('#app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 300);
camera.rotation.order = 'YXZ';

const sky = createSky(scene);
scene.add(buildArenaView(iglooYard));
const snowballView = new SnowballView(scene);
const splats = new SplatView(scene); // [fx]

const arena = new Arena(iglooYard);
const randomSpawn = () => iglooYard.spawns[Math.floor(Math.random() * iglooYard.spawns.length)];
const player = new Player(arena, randomSpawn());
const snowballs = new Snowballs(arena);
const combat = new Combat();

const hud = new Hud();
const minimap = new Minimap(iglooYard); // [minimap] top-left radar; minimap.setMarkers() takes pickups
const footsteps = new Footsteps(sfx); // [fx]
sfx.onMuteChange = (muted) => hud.feed(muted ? 'Sound off (M)' : 'Sound on (M)'); // [fx]
account.init(); // [account] coin counter + optional login (hidden without VITE_AUTH0_* config)
// Input device: on-screen touch controls on phones and tablets, keyboard + mouse everywhere else
const input: InputDevice = isTouchDevice() ? new TouchControls(renderer.domElement) : new KeyboardMouse(renderer.domElement);
input.yaw = player.yaw;
let inputActive = false;
input.onActiveChange = (active) => (inputActive = active);

// Multiplayer: a match is a peer-to-peer room. Quick match or the match list picks one (see net/lobby.ts);
// an invite link (#room) joins that room directly.
// Name and loadout come from the start screen and locker; these are the saved ones until Play is pressed
let name = loadName();
// Save a first-visit random name so the start screen shows the same one
saveName(name);
let look = lookFromLoadout(loadLoadout());
/** Room from an invite link (or the Invite button), joined when the player presses Play. */
let pendingRoom = roomFromUrl();
hud.showRoom(pendingRoom ?? 'none yet', location.href);
/** The match we're in; created when the player joins one, not at startup. */
let session: Session | null = null;
/** How we got into the current match: Quick match's matches may merge into a busier one while we're alone. */
let matchInfo = { quick: false, joinedAt: 0, created: false };

const remotes = new Map<string, { remote: RemotePlayer; view: PlayerView }>();
const colliderOwners = new Map<number, string>();
/** Freezes per player, counted by every client from freeze events. The local player is keyed 'me'. */
const scores = new Map<string, number>([['me', 0]]);

function addFreeze(byPeerId: string) {
  const key = byPeerId === session?.selfId ? 'me' : byPeerId;
  scores.set(key, (scores.get(key) ?? 0) + 1);
  showScores();
}

/** Players we've heard from recently, plus us. Silent ones (crashed, dropped, backgrounded) don't count. */
function activePlayerCount(now = performance.now()) {
  let count = 1;
  for (const { remote } of remotes.values()) if (remote.isActive(now)) count++;
  return count;
}

function showScores() {
  const now = performance.now();
  const visible = [...scores].filter(([key]) => key === 'me' || (remotes.get(key)?.remote.isActive(now) ?? false));
  const rows = visible.map(([key, score]) => ({
    name: key === 'me' ? name : (remotes.get(key)?.remote.name ?? 'Someone'),
    score,
    me: key === 'me',
  }));
  hud.setScores(rows.sort((a, b) => b.score - a.score));
}
/** Peers whose first hello we've seen; later hellos are character changes. */
const greeted = new Set<string>();

function remoteFor(peerId: string) {
  let entry = remotes.get(peerId);
  if (!entry) {
    const remote = new RemotePlayer(peerId, 'Player', arena);
    const view = new PlayerView(remote.name, parseLook(null));
    scene.add(view.group);
    colliderOwners.set(remote.collider.handle, peerId);
    remotes.set(peerId, (entry = { remote, view }));
  }
  return entry;
}

/** [fx] Snow flying off whatever a snowball hit, and the sound of it. */
function splatFx(collider: RAPIER.Collider, point: THREE.Vector3, normal: THREE.Vector3) {
  sfx.splat(point);
  if (collider === player.collider) return; // hit us: the hurt sound and HUD flash cover it
  if (colliderOwners.has(collider.handle)) splats.puff(point, normal);
  else splats.impact(point, normal);
}

const nameOf = (peerId: string) => (peerId === session?.selfId ? 'you' : (remotes.get(peerId)?.remote.name ?? 'Someone'));

// [streaks] Multi-freezes, sprees and First Frost: splashes with a stinger and the announcer
const streaks = new Streaks();
const splash = new SplashView(document.querySelector<HTMLElement>('#hud')!);
splash.onShow = (s) => {
  sfx.stinger(s.level);
  if (s.say) sfx.announce(s.say);
};
splash.onCut = () => sfx.cancelAnnounce();
/** [streaks] A freeze anywhere in the match (by / victim: a peer id, or ME). */
function streakFreeze(by: string, victim: string) {
  const nameFor = (id: string) => (id === ME ? name : (remotes.get(id)?.remote.name ?? 'Someone'));
  splash.show(streaks.freeze({ by, victim, byName: nameFor(by), victimName: nameFor(victim), now: performance.now() / 1000 }));
}

if (!window.isSecureContext) {
  hud.feed('Multiplayer needs https: open the https:// address (or localhost) to play with others');
}

function removeRemote(peerId: string) {
  const entry = remotes.get(peerId);
  if (!entry) return;
  scene.remove(entry.view.group);
  colliderOwners.delete(entry.remote.collider.handle);
  entry.remote.dispose(arena);
  for (const ball of snowballs.active) if (ball.owner === entry.remote.collider) ball.owner = null;
  remotes.delete(peerId);
  scores.delete(peerId);
  greeted.delete(peerId);
  return entry;
}

let presenceKey = '';
/** Once a second: if anyone went quiet or came back, refresh the scoreboard and player count. */
setInterval(() => {
  const now = performance.now();
  const key = [...remotes].map(([id, { remote }]) => `${id}:${remote.isActive(now) ? 1 : 0}`).join(',');
  if (key === presenceKey) return;
  presenceKey = key;
  showScores();
  if (session) hud.setPlayerCount(activePlayerCount(now));
}, 1000);

/** Opens a match; the handlers keep the game in sync with the other players in it. */
function openSession(room: string) {
  return new Session(room, { name, look }, {
    onPeerJoin(peerId) {
      remoteFor(peerId);
      hud.setPlayerCount(activePlayerCount());
    },
    onPeerLeave(peerId) {
      const entry = removeRemote(peerId);
      if (!entry) return;
      hud.feed(`${entry.remote.name} left`);
      showScores();
      hud.setPlayerCount(activePlayerCount());
    },
    onHello(peerId, hello) {
      const { remote, view } = remoteFor(peerId);
      remote.name = hello.name.slice(0, 20);
      view.setName(remote.name);
      view.setLook(parseLook(hello.look));
      // Later hellos are name or loadout changes, not new arrivals
      if (!greeted.has(peerId)) hud.feed(`${remote.name} joined`);
      if (!greeted.has(peerId)) sfx.joined(); // [fx]
      greeted.add(peerId);
      if (!scores.has(peerId)) scores.set(peerId, 0);
      showScores();
    },
    onState(peerId, data) {
      const state = decodeState(data);
      if (state) remoteFor(peerId).remote.receive(state, performance.now());
    },
    onThrow(peerId, event) {
      const owner = remotes.get(peerId)?.remote.collider ?? null;
      snowballs.throw(new THREE.Vector3(...event.origin), new THREE.Vector3(...event.aim), owner, false);
      sfx.throw({ x: event.origin[0], y: event.origin[1], z: event.origin[2] }); // [fx]
    },
    onHit(peerId, event) {
      if (event.target !== session?.selfId) return;
      const result = combat.takeHit(hitDamage(event.damage)); // [abilities] thrower's damage, clamped; 20 from older clients
      if (result === 'ignored') return;
      hud.hurt();
      sfx.hurt(); // [fx]
      player.knockback(new THREE.Vector3(...event.direction), COMBAT.knockbackSpeed, COMBAT.knockbackLift);
      hud.setHealth(combat.health);
      if (result === 'frozen') {
        session?.sendFreeze({ by: peerId });
        addFreeze(peerId);
        streakFreeze(peerId, ME); // [streaks] our spree and multi-freeze end
        hud.feed(`${nameOf(peerId)} froze you!`);
        hud.showFrozen(nameOf(peerId));
        sfx.frozen(); // [fx]
      }
    },
    onFreeze(peerId, event) {
      addFreeze(event.by);
      streakFreeze(event.by === session?.selfId ? ME : event.by, peerId); // [streaks]
      const by = event.by === session?.selfId ? 'You' : nameOf(event.by);
      hud.feed(`${by} froze ${nameOf(peerId)}`);
      sfx.otherFrozen(remotes.get(peerId)?.remote.position); // [fx]
    },
  });
}

/** Leaves the current match and clears everything that belonged to it. */
function leaveMatch() {
  if (!session) return;
  session.leave();
  session = null;
  for (const peerId of [...remotes.keys()]) removeRemote(peerId);
  // Other players' snowballs still in the air belong to the old match
  for (let i = snowballs.active.length - 1; i >= 0; i--) if (!snowballs.active[i].mine) snowballs.active.splice(i, 1);
  scores.clear();
  scores.set('me', 0);
  streaks.reset(); // [streaks]
  splash.clear(); // [streaks]
  showScores();
  hud.setPlayerCount(1);
}

/** Joins a match (leaving any other one), and points the URL and Invite at it. */
function joinMatch(room: string, how: { quick?: boolean; created?: boolean } = {}) {
  clearTimeout(searchTimer);
  searchTimer = undefined;
  pendingRoom = null;
  if (session?.roomId === room) {
    session.sendHello({ name, look });
    return;
  }
  leaveMatch();
  session = openSession(room);
  matchInfo = { quick: !!how.quick, created: !!how.created, joinedAt: performance.now() };
  setRoomInUrl(room);
  hud.showRoom(room, location.href);
  hud.feed(!how.created ? `Joined match ${room}` : how.quick ? 'No open matches yet: started a new one' : 'Started a new match');
}

// Lobby: lists live matches. Joined while in the menus or searching; in a match only the host (who advertises it)
// and the standby host stay in it
let lobby: Lobby | null = new Lobby();
let lobbyIdleSince = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

function currentListing(): Listing | null {
  if (!session) return null;
  return { room: session.roomId, players: activePlayerCount(), hostName: name, map: iglooYard.name, max: MAX_PLAYERS };
}

/** Quick match: join the fullest open match; if none shows up within a few seconds, start one. */
function quickMatch() {
  clearTimeout(searchTimer);
  lobby ??= new Lobby();
  const deadline = Math.max(lobby.startedAt + QUICK_MATCH_WAIT_MS, performance.now() + 500);
  hud.feed('Looking for a match…');
  const attempt = () => {
    const best = lobby && bestMatch(lobby.live(), session?.roomId);
    if (best) joinMatch(best.room, { quick: true });
    else if (performance.now() >= deadline) joinMatch(newRoomId(), { quick: true, created: true });
    else searchTimer = setTimeout(attempt, 250);
  };
  attempt();
}

function tickLobby() {
  const now = performance.now();
  const role = session ? lobbyRole(session.selfId, session.peerIds) : 'none';
  if (!session || menus.open || searchTimer !== undefined || role !== 'none') {
    lobbyIdleSince = 0;
    lobby ??= new Lobby();
  } else if (lobby) {
    lobbyIdleSince ||= now;
    if (now - lobbyIdleSince > LOBBY_LINGER_MS) {
      lobby.leave();
      lobby = null;
    }
  }
  // Someone who just joined a listed match sees nobody for a moment and would wrongly advertise it as 1 player.
  // The standby also covers for a host that vanished without saying goodbye, so the listing never lapses
  const settled = matchInfo.created || (session?.peerCount ?? 0) > 0 || now - matchInfo.joinedAt > JOINED_ALONE_GRACE_MS;
  const covering =
    role === 'standby' &&
    !!session &&
    !!lobby &&
    now - lobby.startedAt > STANDBY_TAKEOVER_MS * 2 && // give a fresh lobby connection time to hear the host
    lobby.silentFor(session.roomId) > STANDBY_TAKEOVER_MS;
  lobby?.advertise((role === 'host' && settled) || covering ? currentListing : null);

  // Alone in a Quick match match while a busier one exists (e.g. two players searched at the same moment): move
  const mine = currentListing();
  const graceOver = matchInfo.created || now - matchInfo.joinedAt > JOINED_ALONE_GRACE_MS;
  if (lobby && mine && matchInfo.quick && mine.players === 1 && graceOver) {
    const other = bestMatch(lobby.live(), mine.room);
    if (other && shouldMerge(mine, other)) {
      hud.feed(`Moving to ${other.hostName}'s match`);
      joinMatch(other.room, { quick: true });
    }
  }
}
setInterval(tickLobby, 1000);
// Say goodbye when the tab closes, so the others (and the lobby) hear it now instead of after a WebRTC timeout
window.addEventListener('pagehide', () => {
  session?.leave();
  lobby?.leave();
});
// Coming back via the back/forward cache would find those rooms closed: start fresh
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

hud.setHealth(combat.health);
showScores();
const menus = createMenus({
  onPlay(chosenName, loadout, choice: MatchChoice) {
    name = chosenName;
    look = lookFromLoadout(loadout);
    // [abilities] per-character max health and run speed; the Snowman gets Pack It On
    const character = getCharacter(loadout.character);
    combat.setCharacter(character.health, character.id === 'snowman');
    player.speedScale = character.speed;
    player.ability = abilityFor(character.id);
    hud.setHealth(combat.health, combat.maxHealth);
    if (choice.kind === 'join') joinMatch(choice.room);
    else if (choice.kind === 'create') joinMatch(newRoomId(), { created: true });
    else if (session) session.sendHello({ name, look });
    else if (pendingRoom) joinMatch(pendingRoom);
    else quickMatch();
    showScores();
    sfx.unlock(); // [fx] the Ready click is the user gesture Safari needs before audio can start
    // Called from the Ready click/tap, so pointer lock and fullscreen are allowed
    input.activate();
  },
  onParty(button) {
    // Inviting before joining a match picks the room now, so the link works and Play takes us there
    if (!session && !pendingRoom) {
      pendingRoom = newRoomId();
      setRoomInUrl(pendingRoom);
      hud.showRoom(pendingRoom, location.href);
      menus.refresh();
    }
    void hud.copyInvite(button);
  },
  matches: () => ({
    listings: lobby?.live() ?? [],
    searching: !lobby || performance.now() - lobby.startedAt < QUICK_MATCH_WAIT_MS,
    current: session?.roomId ?? null,
  }),
  playLabel: () => (session || pendingRoom ? 'Play' : 'Quick match'),
});

// Lets automated browser tests inspect the multiplayer state; stripped from production builds
// [visualfix] input lets test scripts turn the local player (dev builds only)
if (import.meta.env.DEV) {
  Object.assign(window, {
    brr: {
      remotes,
      player,
      combat,
      input,
      streaks, // [streaks]
      splash, // [streaks]
      streakFreeze, // [streaks]
      remoteFor, // [minimap] lets tests add a remote player
      minimap, // [minimap]
      get session() {
        return session;
      },
      get lobby() {
        return lobby;
      },
    },
  });
}
if (import.meta.env.DEV) Object.assign(window, { brrFx: { sfx, splats, snowballs, input } }); // [fx]

function fitToWindow() {
  camera.aspect = window.innerWidth / window.innerHeight;
  // Keep the horizontal FOV fixed, as arena shooters do, so wider screens see more instead of zooming in
  const halfWidth = Math.tan(THREE.MathUtils.degToRad(HORIZONTAL_FOV) / 2);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / camera.aspect));
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
fitToWindow();
window.addEventListener('resize', fitToWindow);

const eye = player.eye(new THREE.Vector3());
const previousEye = eye.clone();
const aim = new THREE.Vector3();
let hits = 0;
let tickCount = 0;

function aimDirection(yaw: number, pitch: number) {
  const cos = Math.cos(pitch);
  return aim.set(-Math.sin(yaw) * cos, Math.sin(pitch), -Math.cos(yaw) * cos);
}

const ORBIT_RADIUS = 22;
const ORBIT_SPEED = 0.08;
let orbitAngle = 0;

const timer = new THREE.Timer();
timer.connect(document);
let accumulator = 0;

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const frameTime = Math.min(timer.getDelta(), MAX_FRAME_TIME);

  // Fixed-rate simulation, decoupled from the display's frame rate
  accumulator += frameTime;
  while (accumulator >= TICK) {
    const now = performance.now();
    for (const { remote } of remotes.values()) remote.sample(now);

    // Frozen players can still look around, but can't move or throw
    const sampled = input.sample();
    const frame = combat.frozen
      ? { ...sampled, moveX: 0, moveZ: 0, jump: false, crouch: false, dodge: null, fire: false, ability: false } // [abilities] ability
      : sampled;
    if (combat.tick(TICK)) {
      player.respawn(randomSpawn());
      input.yaw = player.yaw;
      input.pitch = 0;
      player.eye(eye);
      hud.setHealth(combat.health);
      hud.hideFrozen();
      sfx.respawn(); // [fx]
    }
    previousEye.copy(eye);
    player.tick(frame, TICK);
    player.eye(eye);
    // [abilities] Bear Ground Slam: hit everyone near the landing point
    if (player.consumeSlam()) {
      for (const { remote } of remotes.values()) {
        const direction = remote.frozen ? null : slamHit(player.position, remote.position);
        if (!direction) continue;
        session?.sendHit({ target: remote.id, direction, damage: ABILITY.slam.damage });
        hud.hitConfirmed(++hits);
      }
    }
    sfx.movement(player.events); // [fx]
    footsteps.tickLocal(player.velocity, player.grounded && !player.sliding, arena.isOnIce(player.position), TICK); // [fx]
    footsteps.tickRemotes(remotes.values(), TICK); // [fx]
    if (frame.fire) {
      combat.onFire();
      aimDirection(frame.yaw, frame.pitch);
      snowballs.throw(eye, aim, player.collider, true);
      sfx.throw(); // [fx]
      session?.sendThrow({ origin: [eye.x, eye.y, eye.z], aim: [aim.x, aim.y, aim.z] });
    }
    snowballs.tick(TICK, (ball, collider, point, normal) => {
      splatFx(collider, point, normal); // [fx]
      const target = colliderOwners.get(collider.handle);
      if (!ball.mine || !target || remotes.get(target)?.remote.frozen) return;
      const { x, y, z } = ball.velocity;
      session?.sendHit({ target, direction: [x, y, z], damage: combat.throwDamage }); // [abilities] damage incl. Snowpack bonus
      hud.hitConfirmed(++hits);
      sfx.hitConfirm(); // [fx]
      account.awardCoins(1, 'snowball-hit'); // [account] +1 coin per hit on another player
    });
    arena.step();

    if (++tickCount % STATE_SEND_INTERVAL === 0 && session) {
      session.sendState(
        encodeState(
          now,
          player.position,
          player.velocity,
          player.yaw,
          player.pitch,
          player.crouching,
          combat.frozen,
          combat.health,
          combat.snowpack.stacks, // [abilities]
        ),
      );
    }
    accumulator -= TICK;
  }

  const alpha = accumulator / TICK;
  hud.setLocked(inputActive || menus.open);
  hud.setVisible(!menus.open);
  if (menus.open) {
    // Slow orbit over the arena behind the start screen and locker
    orbitAngle += ORBIT_SPEED * frameTime;
    camera.position.set(Math.sin(orbitAngle) * ORBIT_RADIUS, 9, Math.cos(orbitAngle) * ORBIT_RADIUS);
    camera.lookAt(0, 1.5, 0);
  } else {
    camera.position.lerpVectors(previousEye, eye, alpha);
    // Look uses the latest mouse input rather than the last tick, so aiming never lags
    camera.rotation.set(input.pitch, input.yaw, 0);
  }
  const now = performance.now();
  for (const { remote, view } of remotes.values()) {
    remote.sample(now);
    view.update(remote);
  }
  sky.update(frameTime);
  sfx.setListener(camera.position, camera.rotation.y); // [fx]
  splats.update(frameTime); // [fx]
  snowballView.sync(snowballs.active, alpha * TICK);
  hud.update(frameTime, Math.hypot(player.velocity.x, player.velocity.z));
  hud.setHealth(combat.health, combat.maxHealth); // [abilities] catches Snowpack expiry; no-op when unchanged
  hud.setPack(combat.snowpack.stacks, combat.snowpack.fraction); // [abilities]
  hud.setAbility(player.ability && ABILITY[player.ability].name, player.abilityCooldown); // [abilities]
  minimap.update(player, remotes, now, input.yaw); // [minimap] input.yaw: same look the camera uses this frame
  renderer.render(scene, camera);
});
