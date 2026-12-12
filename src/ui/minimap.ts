import type { MapData } from '../content/maps/types';
import './minimap.css';
import { blockFootprint, blockTop, type Bounds, clampToRadius, isFloor, mapBounds, type MinimapPoint, worldToMinimap } from './minimapMath';

/** Meters from the center of the minimap to its rim. */
const RANGE = 30;
/** Static layer resolution (pixels per meter). Drawn once, then scaled and rotated each frame. */
const LAYER_PPM = 10;
/** Skip redraws closer together than this (~75 Hz cap: every frame at 60 Hz, every other one at 120/144 Hz). */
const MIN_REDRAW_MS = 13;
/** Matches the camera's horizontal field of view (main.ts HORIZONTAL_FOV), for the view cone. */
const VIEW_CONE = (100 * Math.PI) / 180;
const TAU = Math.PI * 2;

const BACKGROUND = 'rgba(16, 36, 56, 0.62)';
const FLOOR = 'rgba(226, 240, 250, 0.2)';
const GRID = 'rgba(255, 255, 255, 0.07)';
const ICE = 'rgba(140, 215, 255, 0.42)';
const ICE_EDGE = 'rgba(191, 230, 255, 0.75)';
const PAD = '#4fc3f7';
const OUTLINE = 'rgba(16, 36, 56, 0.7)';
const IGLOO = 'rgba(255, 255, 255, 0.95)';
const ENEMY = '#ff5a3c';
const FROZEN = '#bfe9ff';
const SELF = '#ffffff';
const SELF_EDGE = '#0b6fa8';

/** Something to pin on the minimap, e.g. a weapon pickup. */
export interface MinimapMarker {
  x: number;
  z: number;
  /** CSS color; defaults to gold. */
  color?: string;
  shape?: 'dot' | 'diamond' | 'square';
  /** Radius in CSS pixels; defaults to 4. */
  size?: number;
  /** Hidden markers are skipped, so a pickup can toggle without rebuilding the list. */
  hidden?: boolean;
  /** Keep it on the rim when out of range (by default it's hidden). */
  pinned?: boolean;
}

/** What the minimap reads from the local player (Player fits). */
export interface MinimapViewer {
  readonly position: { readonly x: number; readonly z: number };
  readonly yaw: number;
}

/** What the minimap reads from another player (RemotePlayer fits). */
export interface MinimapRemote {
  readonly position: { readonly x: number; readonly z: number };
  readonly frozen: boolean;
  readonly visible: boolean;
  isActive(now: number): boolean;
}

/**
 * Heading-up radar in the HUD: the arena (pre-rendered once) turns around you so your facing is always up,
 * other players are dots (frozen ones a faded snowflake), plus optional markers. Lives in #hud, so it hides
 * behind the menus with the rest of the HUD.
 */
export class Minimap {
  readonly element = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layer = document.createElement('canvas');
  private readonly bounds: Bounds;
  private readonly root: HTMLElement;
  private markers: readonly MinimapMarker[] = [];
  /** Backing-store size in device pixels, and device pixels per CSS pixel. */
  private size = 0;
  private dpr = 1;
  private cone: CanvasGradient | null = null;
  private lastDraw = -Infinity;
  // Per-frame state for drawRemote, so the remotes Map can be walked with a prebuilt callback (no allocations)
  private readonly point: MinimapPoint = { x: 0, y: 0 };
  private viewX = 0;
  private viewZ = 0;
  private viewYaw = 0;
  private scale = 1;
  private radius = 0;
  private now = 0;

  constructor(map: MapData, root = document.querySelector<HTMLElement>('#hud')!) {
    this.root = root;
    this.element.id = 'minimap';
    this.element.setAttribute('aria-hidden', 'true');
    this.ctx = this.element.getContext('2d')!;
    this.bounds = mapBounds(map);
    this.renderLayer(map);
    root.append(this.element);
    // CSS decides the size (170 px, 110 px on phones); match the backing store to it
    new ResizeObserver(() => this.resize()).observe(this.element);
    this.resize();
  }

  /**
   * Markers drawn above the arena and under the players, e.g. weapon pickups. The array is read every frame,
   * so it can be updated in place (or swapped by calling this again).
   */
  setMarkers(markers: readonly MinimapMarker[] | null) {
    this.markers = markers ?? [];
  }

  /** Call every frame; it redraws at most ~75 times a second, and not at all while the HUD is hidden. */
  update(viewer: MinimapViewer, remotes: ReadonlyMap<string, { remote: MinimapRemote }>, now: number, yaw = viewer.yaw) {
    if (this.root.hidden || this.size === 0 || now - this.lastDraw < MIN_REDRAW_MS) return;
    this.lastDraw = now;
    const ctx = this.ctx;
    const size = this.size;
    const r = size / 2;
    this.radius = r;
    this.scale = r / RANGE;
    this.viewX = viewer.position.x;
    this.viewZ = viewer.position.z;
    this.viewYaw = yaw;
    this.now = now;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, TAU);
    ctx.clip();
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, size, size);

    // Arena: world (x, z) in meters → rotated about the viewer → minimap pixels (same math as worldToMinimap)
    ctx.translate(r, r);
    ctx.rotate(yaw);
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.viewX, -this.viewZ);
    const b = this.bounds;
    ctx.drawImage(this.layer, b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // View cone, always pointing up
    if (this.cone) {
      ctx.fillStyle = this.cone;
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.arc(r, r, r, -Math.PI / 2 - VIEW_CONE / 2, -Math.PI / 2 + VIEW_CONE / 2);
      ctx.closePath();
      ctx.fill();
    }

    for (let i = 0; i < this.markers.length; i++) this.drawMarker(this.markers[i]);
    remotes.forEach(this.drawRemote);
    ctx.restore();
    this.drawSelf();
  }

  private readonly drawRemote = ({ remote }: { remote: MinimapRemote }) => {
    if (!remote.visible || !remote.isActive(this.now)) return;
    const p = this.project(remote.position.x, remote.position.z);
    const outside = clampToRadius(p, this.radius - 4 * this.dpr);
    const ctx = this.ctx;
    const x = this.radius + p.x;
    const y = this.radius + p.y;
    ctx.globalAlpha = outside ? 0.6 : 1;
    if (remote.frozen) {
      this.drawSnowflake(x, y, (outside ? 3.5 : 4.5) * this.dpr);
    } else {
      ctx.beginPath();
      ctx.arc(x, y, (outside ? 3 : 4) * this.dpr, 0, TAU);
      ctx.fillStyle = ENEMY;
      ctx.fill();
      ctx.lineWidth = 1.5 * this.dpr;
      ctx.strokeStyle = SELF;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  private drawMarker(marker: MinimapMarker) {
    if (marker.hidden) return;
    const p = this.project(marker.x, marker.z);
    const s = (marker.size ?? 4) * this.dpr;
    if (clampToRadius(p, this.radius - s) && !marker.pinned) return;
    const ctx = this.ctx;
    const x = this.radius + p.x;
    const y = this.radius + p.y;
    ctx.beginPath();
    if (marker.shape === 'diamond') {
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s, y);
      ctx.closePath();
    } else if (marker.shape === 'square') {
      ctx.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6);
    } else {
      ctx.arc(x, y, s, 0, TAU);
    }
    ctx.fillStyle = marker.color ?? '#ffd34d';
    ctx.fill();
    ctx.lineWidth = 1.25 * this.dpr;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  }

  /** Six-armed flake: a dark halo, then light strokes on top. */
  private drawSnowflake(x: number, y: number, arm: number) {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 2;
        const dx = Math.cos(a) * arm;
        const dy = Math.sin(a) * arm;
        ctx.moveTo(x - dx, y - dy);
        ctx.lineTo(x + dx, y + dy);
      }
      ctx.lineWidth = (pass === 0 ? 3.5 : 1.6) * this.dpr;
      ctx.strokeStyle = pass === 0 ? OUTLINE : FROZEN;
      ctx.stroke();
    }
  }

  /** You: an arrow at the center, always pointing up. */
  private drawSelf() {
    const ctx = this.ctx;
    const r = this.radius;
    const s = (this.size / this.dpr >= 140 ? 1.15 : 1) * this.dpr;
    ctx.beginPath();
    ctx.moveTo(r, r - 7 * s);
    ctx.lineTo(r + 5.5 * s, r + 6 * s);
    ctx.lineTo(r, r + 3 * s);
    ctx.lineTo(r - 5.5 * s, r + 6 * s);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2 * this.dpr;
    ctx.strokeStyle = SELF_EDGE;
    ctx.stroke();
    ctx.fillStyle = SELF;
    ctx.fill();
  }

  private project(x: number, z: number) {
    return worldToMinimap(x - this.viewX, z - this.viewZ, this.viewYaw, this.scale, this.point);
  }

  private resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const css = this.element.clientWidth;
    const size = Math.round(css * this.dpr);
    if (size === this.size) return;
    this.size = this.element.width = this.element.height = size;
    const r = size / 2;
    this.cone = this.ctx.createRadialGradient(r, r, 0, r, r, r);
    this.cone.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    this.cone.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
    this.lastDraw = -Infinity;
  }

  /** The arena, top-down with −Z up, drawn once at LAYER_PPM. */
  private renderLayer(map: MapData) {
    const b = this.bounds;
    this.layer.width = Math.ceil((b.maxX - b.minX) * LAYER_PPM);
    this.layer.height = Math.ceil((b.maxZ - b.minZ) * LAYER_PPM);
    const ctx = this.layer.getContext('2d')!;
    // Draw in meters
    ctx.setTransform(LAYER_PPM, 0, 0, LAYER_PPM, -b.minX * LAYER_PPM, -b.minZ * LAYER_PPM);
    ctx.lineJoin = 'round';

    const floors = map.blocks.filter(isFloor);
    ctx.fillStyle = FLOOR;
    for (const floor of floors) ctx.fillRect(floor.pos[0] - floor.size[0] / 2, floor.pos[2] - floor.size[2] / 2, floor.size[0], floor.size[2]);

    // Faint 10 m grid over the floor, so turning and moving read even in open snow
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    for (const floor of floors) {
      const x0 = floor.pos[0] - floor.size[0] / 2;
      const z0 = floor.pos[2] - floor.size[2] / 2;
      for (let x = Math.ceil(x0 / 10) * 10; x <= x0 + floor.size[0]; x += 10) {
        ctx.moveTo(x, z0);
        ctx.lineTo(x, z0 + floor.size[2]);
      }
      for (let z = Math.ceil(z0 / 10) * 10; z <= z0 + floor.size[2]; z += 10) {
        ctx.moveTo(x0, z);
        ctx.lineTo(x0 + floor.size[0], z);
      }
    }
    ctx.stroke();

    for (const zone of map.ice) {
      ctx.fillStyle = ICE;
      ctx.fillRect(zone.min[0], zone.min[1], zone.max[0] - zone.min[0], zone.max[1] - zone.min[1]);
      ctx.strokeStyle = ICE_EDGE;
      ctx.lineWidth = 0.2;
      ctx.strokeRect(zone.min[0], zone.min[1], zone.max[0] - zone.min[0], zone.max[1] - zone.min[1]);
    }

    for (const pad of map.jumpPads) {
      ctx.beginPath();
      ctx.arc(pad.pos[0], pad.pos[2], pad.radius, 0, TAU);
      ctx.strokeStyle = PAD;
      ctx.lineWidth = 0.45;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pad.pos[0], pad.pos[2], pad.radius * 0.3, 0, TAU);
      ctx.fillStyle = PAD;
      ctx.fill();
    }

    // Low cover first, so taller blocks (platform, towers, walls) draw over ramps and the floor
    const solids = map.blocks.filter((block) => !isFloor(block)).sort((a, b) => blockTop(a) - blockTop(b));
    for (const block of solids) {
      const outline = blockFootprint(block);
      ctx.beginPath();
      outline.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
      ctx.closePath();
      // Taller blocks read more solid; ramps and low walls are lighter
      ctx.globalAlpha = block.rot ? 0.6 : blockTop(block) >= 2.5 ? 0.95 : 0.8;
      ctx.fillStyle = `#${block.color.toString(16).padStart(6, '0')}`;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.15;
      ctx.stroke();
    }

    for (const dome of map.domes) {
      ctx.beginPath();
      ctx.arc(dome.pos[0], dome.pos[2], dome.radius, 0, TAU);
      ctx.fillStyle = IGLOO;
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.18;
      ctx.stroke();
    }
  }
}
