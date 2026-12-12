// Dev-only turntable: every character as a remote PlayerView, so facing and animation can be
// checked without two browsers. Not part of the production build (vite builds index.html only).
// Open /dev/players.html on the dev server.
//
// Each player looks the way the game camera would at its yaw: forward = (-sin yaw, 0, -cos yaw),
// drawn as a red arrow at its feet. The camera stands on -z, so yaw 0 shows faces and π shows backs.

import * as THREE from 'three';
import { parseLook } from '../src/content/look';
import type { WeaponId } from '../src/content/pickups';
import { PlayerView } from '../src/render/playerView';

const params = new URLSearchParams(location.search);
const yaw = Number(params.get('yaw') ?? 0);
const mode = params.get('mode') ?? 'idle';
const speed = Number(params.get('speed') ?? 6);
const hat = params.get('hat') ?? 'none';
const neck = params.get('neck') ?? 'none';
const jacket = params.get('jacket') ?? 'none';
const boots = params.get('boots') ?? 'none';
const weapon = (params.get('weapon') ?? 'snowball') as WeaponId;
const ids = (params.get('only') ?? 'penguin,bear,snowman,flint,pelt,ridge').split(',');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#bcd6ea');
scene.add(new THREE.HemisphereLight('#e4f2ff', '#4f5d6b', 1.3));
const sun = new THREE.DirectionalLight('#fff1dc', 2.4);
sun.position.set(3, 6, -5);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#eef4f8' }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const SPACING = 2.4;
const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
const players = ids.map((character, i) => {
  const base = new THREE.Vector3((i - (ids.length - 1) / 2) * SPACING, 0, 0);
  const view = new PlayerView(character, parseLook({ character, hat, neck, jacket, boots }));
  scene.add(view.group);
  scene.add(new THREE.ArrowHelper(forward, base.clone().setY(0.03), 1.3, 0xd02020, 0.3, 0.2));
  const pose = { visible: true, position: base.clone(), yaw, crouching: mode === 'crouch', frozen: false, weapon };
  return { view, base, pose };
});

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
camera.position.set(0, 1.9, -Number(params.get('dist') ?? 11));
camera.lookAt(0, 1, 0);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const start = performance.now();
renderer.setAnimationLoop(() => {
  const t = (performance.now() - start) / 1000;
  for (const { view, base, pose } of players) {
    if (mode === 'walk') {
      // Back and forth along the look direction, ±1.5 m, at `speed` m/s
      const along = (2 / Math.PI) * Math.asin(Math.sin((t * speed * Math.PI) / 6)) * 1.5;
      pose.position.copy(base).addScaledVector(forward, along);
    }
    view.update(pose);
  }
  renderer.render(scene, camera);
});

Object.assign(window, { players });
