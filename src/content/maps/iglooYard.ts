import type { MapData } from './types';

const SNOW = 0xf4f8fb;
const WALL = 0xa9c9e2;
const PACKED = 0xdde8f0;
const STONE = 0x8fa7bb;
const IGLOO = 0xffffff;

// Ramps rise 3 m over 8 m to the center platform
const RAMP_ANGLE = Math.atan2(3, 8);
const RAMP_LENGTH = Math.hypot(3, 8);
const RAMP_THICKNESS = 0.4;
// Drop the ramp center so its top surface meets the platform edge and the floor exactly
const RAMP_Y = 1.5 - RAMP_THICKNESS / 2 / Math.cos(RAMP_ANGLE);

/** Greybox arena for the movement prototype: center platform, igloos, forts, towers with jump pads, an ice field. */
export const iglooYard: MapData = {
  name: 'Igloo Yard',
  blocks: [
    { pos: [0, -0.5, 0], size: [60, 1, 60], color: SNOW },
    { pos: [0, 3, -30.5], size: [62, 6, 1], color: WALL },
    { pos: [0, 3, 30.5], size: [62, 6, 1], color: WALL },
    { pos: [-30.5, 3, 0], size: [1, 6, 60], color: WALL },
    { pos: [30.5, 3, 0], size: [1, 6, 60], color: WALL },
    { pos: [0, 1.5, 0], size: [8, 3, 8], color: STONE },
    { pos: [0, RAMP_Y, 8], size: [6, RAMP_THICKNESS, RAMP_LENGTH], rot: [RAMP_ANGLE, 0, 0], color: PACKED },
    { pos: [0, RAMP_Y, -8], size: [6, RAMP_THICKNESS, RAMP_LENGTH], rot: [-RAMP_ANGLE, 0, 0], color: PACKED },
    { pos: [-24, 3, 0], size: [4, 6, 4], color: STONE },
    { pos: [24, 3, 0], size: [4, 6, 4], color: STONE },
    { pos: [-8, 0.75, -14], size: [5, 1.5, 1], color: PACKED },
    { pos: [8, 0.75, 14], size: [5, 1.5, 1], color: PACKED },
    { pos: [-14, 0.75, 6], size: [1, 1.5, 5], color: PACKED },
    { pos: [14, 0.75, -6], size: [1, 1.5, 5], color: PACKED },
  ],
  domes: [
    { pos: [-18, 0, -18], radius: 3, color: IGLOO },
    { pos: [18, 0, -18], radius: 3, color: IGLOO },
    { pos: [-18, 0, 18], radius: 3, color: IGLOO },
    { pos: [18, 0, 18], radius: 3, color: IGLOO },
  ],
  ice: [{ min: [-10, 16], max: [10, 27] }],
  jumpPads: [
    { pos: [-19, 0, 0], radius: 1.2, launch: [-5, 19, 0] },
    { pos: [19, 0, 0], radius: 1.2, launch: [5, 19, 0] },
  ],
  spawns: [
    { pos: [0, 0, -24], yaw: Math.PI },
    { pos: [0, 0, 24], yaw: 0 },
    { pos: [-24, 0, 24], yaw: -Math.PI / 4 },
    { pos: [24, 0, -24], yaw: (3 * Math.PI) / 4 },
  ],
  // Power weapons and Brr-zerk in contested spots; basics near spawns
  pickups: [
    { pos: [0, 3, 0], kind: 'brrzerk' },
    { pos: [-24, 6, 0], kind: 'icicle' },
    { pos: [24, 6, 0], kind: 'avalanche' },
    { pos: [0, 0, 19], kind: 'sugarrush' },
    { pos: [12, 0, -24], kind: 'whiteout' },
    { pos: [-18, 0, -12], kind: 'slushgun' },
    { pos: [18, 0, 12], kind: 'flurry' },
    { pos: [18, 0, -12], kind: 'snowbomb' },
    { pos: [-18, 0, 12], kind: 'flurry' },
    { pos: [-8, 0, -17], kind: 'cocoa' },
    { pos: [8, 0, 17], kind: 'cocoa' },
    { pos: [-12, 0, 0], kind: 'scarf' },
    { pos: [12, 0, 0], kind: 'scarf' },
    { pos: [0, 0, 12], kind: 'parka' },
    { pos: [0, 0, -12], kind: 'thermos' },
    { pos: [-26, 0, -26], kind: 'snowpile' },
    { pos: [26, 0, 26], kind: 'snowpile' },
    { pos: [26, 0, -26], kind: 'snowpile' },
    { pos: [-26, 0, 26], kind: 'snowpile' },
  ],
  killY: -20,
};
