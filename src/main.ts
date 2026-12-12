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
import { Pickups } from './sim/pickups'; // [pickups]
import { Buffs, applyItem } from './sim/buffs'; // [powerups]
import { BuffBar } from './ui/buffBar'; // [powerups]
import { PICKUPS, type PickupKind } from './content/pickups'; // [pickups]
import { isWeapon } from './content/pickups'; // [weapons]
import { hitKnockback, parseWeapon, SELF_SPLASH, splashFalloff, splashPush, WEAPONS } from './content/weapons'; // [weapons]
import { Arsenal } from './sim/arsenal'; // [weapons]
import type { Snowball } from './sim/snowballs'; // [weapons]
import { WeaponBar } from './ui/weaponBar'; // [weapons]
import { Hud } from './ui/hud';
import { Minimap } from './ui/minimap'; // [minimap]
import { lookFromLoadout, parseLook } from './content/look';
import { newRoomId, roomFromUrl, setRoomInUrl } from './ui/identity';
import { loadLoadout } from './ui/loadout';
import { createMenus, type MatchChoice } from './ui/menus';
import { loadName, saveName } from './ui/playerName';
import { Footsteps } from './audio/footsteps'; // [fx]
import { sfx } from './audio/sfx'; // [fx]
import { SplatView } from './render/splatView'; // [fx]
import { PickupView } from './render/pickupView'; // [pickupfx]
import { ME, Streaks } from './sim/streaks'; // [streaks]
import { SplashView } from './ui/splash'; // [streaks]
import { matchSettings, spreadSpawn, standings, clockMs, type MatchState } from './sim/match'; // [match]
import { MatchSync } from './net/matchSync'; // [match]
import { MatchHud } from './ui/matchHud'; // [match]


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
const arsenal = new Arsenal(); // [weapons]
const pickups = new Pickups(iglooYard.pickups ?? []); // [pickups]
// [minimap] Pickup spots on the radar, colored by group the way Andre's map showed them
const PICKUP_MARKER = {
  weapon: { color: '#e8a33a', shape: 'diamond', size: 4.5 },
  health: { color: '#e0524a', shape: 'square', size: 3.5 },
  armor: { color: '#2f7fd8', shape: 'dot', size: 3.5 },
  ammo: { color: '#8aa3b8', shape: 'dot', size: 2.5 },
  powerup: { color: '#b43cf0', shape: 'diamond', size: 6 },
} as const;
const pickupMarkers = pickups.spots.map((spot) => ({ x: spot.pos[0], z: spot.pos[2], hidden: false, ...PICKUP_MARKER[PICKUPS[spot.kind].group] }));
// [pickupfx] items on pedestals; a power-up coming back is announced with a positional cue
const pickupView = new PickupView(pickups.spots, ({ kind, pos }) => {
  if (PICKUPS[kind].group === 'powerup') sfx.powerupSpawn({ x: pos[0], y: pos[1], z: pos[2] });
});
scene.add(pickupView.group); // [pickupfx]
const buffs = new Buffs(); // [powerups]
/** [powerups] Character run speed before Sugar Rush. */
let baseSpeed = 1;

const hud = new Hud();
const weaponBar = new WeaponBar(); // [weapons]
const buffBar = new BuffBar(); // [powerups]
const minimap = new Minimap(iglooYard); // [minimap] heading-up radar; pickups shown via setMarkers below
minimap.setMarkers(pickupMarkers); // [minimap] read every frame, so hiding a marker needs no rebuild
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

function addFreeze(byPeerId: string, victimId = '') {
  matchSync.freeze(byPeerId, victimId); // [match] the match counts freezes (and times frozen) by peer id; see syncScores
}

// [match] Rounds: warmup, a timed round to the target freezes, the winner screen. The match host runs it (net/matchSync.ts)
const matchHud = new MatchHud(document.querySelector<HTMLElement>('#hud')!);
/** [match] Players around right now, us first. */
function matchPlayers() {
  const now = performance.now();
  const selfId = session?.selfId ?? '';
  const players = selfId ? [{ id: selfId, name }] : [];
  for (const [id, { remote }] of remotes) if (remote.isActive(now)) players.push({ id, name: remote.name });
  return players;
}
const matchSync = new MatchSync(
  matchSettings(location.search, import.meta.env.DEV),
  (state, target) => session?.sendMatch(state, target),
  () => ({ selfId: session?.selfId ?? '', players: matchPlayers() }),
);
/** [match] The scoreboard shows the match's scores. */
function syncScores() {
  const selfId = session?.selfId ?? '';
  for (const key of scores.keys()) scores.set(key, matchSync.state.scores[key === 'me' ? selfId : key] ?? 0);
  showScores();
}
matchSync.onScores = syncScores;
matchSync.onChange = (previous: MatchState, next: MatchState) => {
  const selfId = session?.selfId ?? '';
  if (next.phase === 'live' && next.round !== previous.round) {
    startRound();
    if (clockMs(next) < next.lengthMs) matchHud.showRound(next); // joined mid-round: no countdown, just the banner
  }
  if (next.phase === 'ended') {
    matchHud.showEnd(next, standings(next, matchPlayers()), selfId);
    sfx.fanfare();
    sfx.announce(next.winner === selfId ? 'Winner!' : 'Match over!');
    hud.feed(next.endsBy === 'time' ? "Time's up!" : 'Match over!');
  } else {
    matchHud.hideEnd();
  }
  if (next.phase === 'warmup' && previous.phase !== 'warmup') hud.feed('Warmup: waiting for players');
  syncScores();
};
matchHud.onBeep = (n) => {
  sfx.matchBeep(n === 0);
  if (n === 0) sfx.announce('Fight!');
};
/** [match] A new round for everyone: scores, streaks, pickups, weapons and buffs reset; respawn away from others. */
function startRound() {
  streaks.reset();
  splash.clear();
  pickups.reset();
  arsenal.reset();
  buffs.clear();
  combat.reset();
  hud.hideFrozen();
  hud.setHealth(combat.health, combat.maxHealth);
  player.respawn(spawnAway());
  input.yaw = player.yaw;
  input.pitch = 0;
  player.eye(eye);
  previousEye.copy(eye);
}
/** [match] A spawn point away from the other players. */
function spawnAway() {
  const now = performance.now();
  const others = [...remotes.values()].filter((e) => e.remote.isActive(now)).map((e) => e.remote.position);
  return spreadSpawn(iglooYard.spawns, others);
}
let lastClockMs = 0;
setInterval(() => {
  matchSync.update();
  const state = matchSync.state;
  matchHud.update(state, matchPlayers().length);
  // [match] "One minute remaining!"
  const clock = clockMs(state);
  if (state.phase === 'live' && state.lengthMs > 60_000 && lastClockMs > 60_000 && clock <= 60_000) sfx.announce('One minute remaining!');
  lastClockMs = clock;
}, 100);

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

/** [pickups] We grabbed a pickup. Weapons and power-ups hook in here. */
function grab(kind: PickupKind) {
  sfx.pickup(PICKUPS[kind].group === 'powerup'); // [pickupfx]
  hud.feed(`Picked up ${PICKUPS[kind].name}`);
  if (isWeapon(kind)) arsenal.give(kind); // [weapons]
  if (kind === 'snowpile') arsenal.refill(); // [weapons] ammo for every weapon held
  if (applyItem(kind, combat, buffs)) hud.setHealth(combat.health, combat.maxHealth); // [powerups] health, armor, power-ups
}

// [weapons] bombs bounce off the arena but go off when they touch a player
snowballs.isPlayer = (collider) => collider === player.collider || colliderOwners.has(collider.handle);
/** [explosion] Camera shake strength, decays every frame. */
let shake = 0;

/** [weapons] The player a projectile just hit directly, so its splash doesn't count them twice. */
let directHit: { ball: Snowball; target: string } | null = null;
const toTarget = new THREE.Vector3();

/** [weapons] Splash weapon went off: hurt and push everyone in range. Only the thrower decides. */
function splashBurst(ball: Snowball, point: THREE.Vector3) {
  const splash = WEAPONS[ball.weapon].splash;
  if (splash) {
    // [explosion] Everyone sees and hears the blast; the closer you are, the harder the screen shakes
    sfx.explosion(point);
    splats.explosion(point, splash.radius);
    shake = Math.max(shake, Math.max(0, 1 - camera.position.distanceTo(point) / (splash.radius * 3)) * 0.35);
  } else {
    sfx.splat(point);
    splats.puff(point, toTarget.set(0, 1, 0)); // mid-air bursts too, so no decal
  }
  if (!splash || !ball.mine) return;
  for (const { remote } of remotes.values()) {
    if (remote.frozen || (directHit?.ball === ball && directHit.target === remote.id)) continue;
    toTarget.set(remote.position.x, remote.position.y + 0.9, remote.position.z).sub(point);
    const falloff = splashFalloff(splash, toTarget.length());
    const damage = splash.damage * falloff * ball.power;
    if (damage < 1) continue;
    session?.sendHit({
      target: remote.id,
      direction: [toTarget.x, toTarget.y, toTarget.z],
      damage,
      knockback: splashPush(splash, falloff), // [explosion] everyone in range gets thrown
    });
    hud.hitConfirmed(++hits);
  }
  // Your own blast: a snow-jump. Pushes you hard, costs some health, never freezes you
  toTarget.set(player.position.x, player.position.y + 0.9, player.position.z).sub(point);
  const self = splashFalloff(splash, toTarget.length());
  if (self <= 0 || combat.frozen) return;
  const selfPush = splashPush(splash, self); // [explosion]
  player.knockback(toTarget, selfPush, Math.max(COMBAT.knockbackLift, selfPush * 0.8));
  const hurt = Math.min(splash.damage * self * SELF_SPLASH, combat.health - 1);
  if (hurt >= 1 && combat.takeHit(hurt) !== 'ignored') hud.setHealth(combat.health, combat.maxHealth);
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
      matchSync.peerJoined(peerId); // [match] late joiners get the round, clock and scores now
    },
    onMatch: (peerId, data) => matchSync.receive(peerId, data), // [match]
    onPeerLeave(peerId) {
      matchSync.peerLeft(peerId); // [match]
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
      syncScores(); // [match]
    },
    onState(peerId, data) {
      const state = decodeState(data);
      if (state) remoteFor(peerId).remote.receive(state, performance.now());
    },
    onThrow(peerId, event) {
      const owner = remotes.get(peerId)?.remote.collider ?? null;
      const seed = typeof event.seed === 'number' && Number.isFinite(event.seed) ? event.seed | 0 : 0; // [weapons]
      snowballs.fire(parseWeapon(event.weapon), new THREE.Vector3(...event.origin), new THREE.Vector3(...event.aim), owner, false, seed, 0); // [weapons]
      sfx.throw({ x: event.origin[0], y: event.origin[1], z: event.origin[2] }); // [fx]
    },
    onHit(peerId, event) {
      if (event.target !== session?.selfId) return;
      const result = combat.takeHit(hitDamage(event.damage)); // [abilities] thrower's damage, clamped; 20 from older clients
      if (result === 'ignored') return;
      hud.hurt();
      sfx.hurt(); // [fx]
      // [weapons] push strength from the thrower's weapon; splash also lifts you
      const push = hitKnockback(event.knockback);
      // [explosion] big pushes (blasts) throw you upward too
      player.knockback(new THREE.Vector3(...event.direction), push, Math.max(COMBAT.knockbackLift, push * (push > 10 ? 0.6 : 0.4)));
      hud.setHealth(combat.health);
      if (result === 'frozen') {
        session?.sendFreeze({ by: peerId });
        addFreeze(peerId, session?.selfId); // [match] victim
        streakFreeze(peerId, ME); // [streaks] our spree and multi-freeze end
        hud.feed(`${nameOf(peerId)} froze you!`);
        hud.showFrozen(nameOf(peerId));
        sfx.frozen(); // [fx]
        buffs.clear(); // [powerups] power-ups end on freeze
      }
    },
    onPickup(_peerId, event) {
      const taken = pickups.take(event?.index); // [pickups] a peer grabbed it; start the respawn timer here too
      const at = taken && pickups.spots[event.index].pos; // [pickupfx]
      if (taken && at) sfx.pickup(PICKUPS[taken].group === 'powerup', { x: at[0], y: at[1], z: at[2] }); // [pickupfx]
    },
    onPickupSync(_peerId, event) {
      pickups.applySnapshot(event?.left); // [pickups] joined mid-game: which items are already gone
    },
    pickupSnapshot: () => ({ left: pickups.snapshot() }), // [pickups]
    onFreeze(peerId, event) {
      addFreeze(event.by, peerId); // [match] victim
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
  matchSync.reset(); // [match]
  streaks.reset(); // [streaks]
  splash.clear(); // [streaks]
  showScores();
  hud.setPlayerCount(1);
  // [pickups] a new match starts with every item on the map and only the Snowball in hand
  pickups.reset();
  arsenal.reset();
  buffs.clear();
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
    baseSpeed = character.speed; // [powerups] Sugar Rush multiplies this each tick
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
      pickups, // [pickups]
      streaks, // [streaks]
      splash, // [streaks]
      streakFreeze, // [streaks]
      remoteFor, // [minimap] lets tests add a remote player
      minimap, // [minimap]
      matchSync, // [match]
      matchHud, // [match]
      get session() {
        return session;
      },
      get lobby() {
        return lobby;
      },
    },
  });
}
if (import.meta.env.DEV) Object.assign(window, { brrPowerups: { buffs, applyItem } }); // [powerups]
if (import.meta.env.DEV) Object.assign(window, { brrFx: { sfx, splats, snowballs, input } }); // [fx]
if (import.meta.env.DEV) Object.assign(window, { brrWeapons: { arsenal } }); // [weapons]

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
    const frame = combat.frozen || matchSync.holdsInput // [match] the countdown and winner screen hold you in place
      ? { ...sampled, moveX: 0, moveZ: 0, jump: false, crouch: false, dodge: null, fire: false, ability: false, fireHeld: false, weapon: undefined } // [abilities] ability, [weapons] fireHeld/weapon
      : sampled;
    if (combat.tick(TICK)) {
      player.respawn(spawnAway()); // [match] away from the others
      input.yaw = player.yaw;
      input.pitch = 0;
      player.eye(eye);
      hud.setHealth(combat.health);
      hud.hideFrozen();
      arsenal.reset(); // [weapons] each life starts with only the Snowball
      sfx.respawn(); // [fx]
    }
    previousEye.copy(eye);
    player.tick(frame, TICK);
    player.eye(eye);
    // [pickups] walk over an item to grab it, then tell everyone it's gone
    pickups.tick(TICK);
    buffs.tick(TICK); // [powerups]
    player.speedScale = baseSpeed * buffs.speedMultiplier; // [powerups]
    if (!combat.frozen && !menus.open) {
      const index = pickups.touching(player.position);
      const kind = index >= 0 ? pickups.take(index) : null;
      if (kind) {
        session?.sendPickup({ index });
        grab(kind);
      }
    }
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
    // [weapons] switch, then fire whatever is in hand at its own rate
    if (frame.weapon !== undefined) arsenal.select(frame.weapon);
    arsenal.tick(TICK);
    const fired = arsenal.fire(frame.fire, !!frame.fireHeld, buffs.fireRateMultiplier);
    if (fired) {
      combat.onFire();
      aimDirection(frame.yaw, frame.pitch);
      // Snowpack and Brr-zerk scale every weapon's damage
      const power = (combat.throwDamage / COMBAT.snowballDamage) * buffs.damageMultiplier;
      const seed = (Math.random() * 0x7fffffff) | 0;
      snowballs.fire(fired, eye, aim, player.collider, true, seed, power);
      sfx.throw(); // [fx]
      session?.sendThrow({ origin: [eye.x, eye.y, eye.z], aim: [aim.x, aim.y, aim.z], weapon: fired, seed });
    }
    snowballs.tick(TICK, (ball, collider, point, normal) => {
      splatFx(collider, point, normal); // [fx]
      const target = colliderOwners.get(collider.handle);
      if (!ball.mine || !target || remotes.get(target)?.remote.frozen) return;
      const { x, y, z } = ball.velocity;
      const def = WEAPONS[ball.weapon]; // [weapons]
      directHit = { ball, target }; // [weapons] its splash skips this player
      if (def.damage > 0) session?.sendHit({ target, direction: [x, y, z], damage: def.damage * ball.power, knockback: def.knockback }); // [weapons]
      if (def.damage <= 0) return; // [weapons] bombs only hurt through their splash
      hud.hitConfirmed(++hits);
      sfx.hitConfirm(); // [fx]
      account.awardCoins(1, 'snowball-hit'); // [account] +1 coin per hit on another player
    }, splashBurst); // [weapons]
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
          buffs.invisible, // [powerups]
          buffs.damageMultiplier > 1, // [powerups] Brr-zerk glow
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
    // [explosion] blast shake
    if (shake > 0) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.position.z += (Math.random() - 0.5) * shake;
      shake = Math.max(0, shake - frameTime * 0.9);
    }
  }
  const now = performance.now();
  for (const { remote, view } of remotes.values()) {
    remote.sample(now);
    view.update(remote);
  }
  sky.update(frameTime);
  sfx.setListener(camera.position, camera.rotation.y); // [fx]
  splats.update(frameTime); // [fx]
  pickupView.sync(pickups.time, frameTime); // [pickupfx]
  snowballView.sync(snowballs.active, alpha * TICK);
  weaponBar.update(arsenal); // [weapons]
  hud.update(frameTime, Math.hypot(player.velocity.x, player.velocity.z));
  pickupMarkers.forEach((marker, i) => (marker.hidden = !pickups.available(i))); // [minimap] taken pickups vanish
  hud.setHealth(combat.health, combat.maxHealth); // [abilities] catches Snowpack expiry; no-op when unchanged
  hud.setPack(combat.snowpack.stacks, combat.snowpack.fraction); // [abilities]
  buffBar.update(combat.armor, buffs.timers()); // [powerups]
  hud.setAbility(player.ability && ABILITY[player.ability].name, player.abilityCooldown); // [abilities]
  minimap.update(player, remotes, now, input.yaw); // [minimap] input.yaw: same look the camera uses this frame
  renderer.render(scene, camera);
});
