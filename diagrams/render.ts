// Runs in the browser (diagrams/diagram.html, opened by diagrams/render.mjs: `npm run diagrams`).
// Two labelled, static line drawings of the lab from the site's own scene code: an isometric view
// (the site's default angle) and a top-down plan. Only these objects are drawn: the room shell (faint),
// the OptiTrack truss and cameras, an LED strip along the truss's top (diagram only), and two setups' objects (mobile robot, wireless
// charger, floor bin, desks, monitors, chair; microwave, robot arm, control box). Coloured by object type.
//
// How (as scripts/icons/render.ts): the scene's depth is rendered from an orthographic camera; every
// candidate line (crease edges, wires, silhouettes) is sampled along its length against that depth and
// only the visible stretches are written as SVG paths. The truss is see-through (it hides nothing but
// its own back lines), as on the site. Each label's leader snaps to the nearest visible pixel of its
// own type near a hint point on the object; if there is none the render fails.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import projectsData from '../src/projects.json';
import { CAD_FILES, finalParts } from '../src/robots';
import { buildStory } from '../src/stories';
import { ONCE, RODEO, optitrackRig } from '../src/models';
import { ARENA, boxGeometry, buildRoom, glass, walls } from '../src/room';
import type { Project } from '../src/ui';
import { drawProcess } from './process';

// Object types; truss and camera share a colour but differ in what hides them.
// sensor, compute and smart: the process figures (diagrams/process.ts) only.
export type Cat = 'room' | 'truss' | 'camera' | 'led' | 'display' | 'robot' | 'equipment' | 'grid' | 'sensor' | 'compute' | 'smart';
const CATS: Cat[] = ['room', 'truss', 'camera', 'led', 'display', 'robot', 'equipment', 'grid', 'sensor', 'compute', 'smart'];
const COLOR: Record<Cat, string> = {
  room: '#333333',
  truss: '#1769d1', // the site's highlight blue
  camera: '#1769d1',
  led: '#d98a00',
  display: '#7b3fc4',
  robot: '#c8323c',
  equipment: '#1f8a70',
  grid: '#cccccc', // floor grid (lab-scene only)
  sensor: '#1f6f6a',
  compute: '#9a6f14',
  smart: '#4f7a28',
};
const LEGEND: [Cat, string][] = [
  ['camera', 'OptiTrack (truss and cameras)'],
  ['led', 'LED strip'],
  ['display', 'Displays'],
  ['robot', 'Robots'],
  ['equipment', 'Furniture and equipment'],
  ['room', 'Room'],
];

// Layout, in SVG user units (PNG_W / TOTAL_W px per unit).
const TOTAL_W = 1700;
const GUT = 230; // label columns either side of the drawing
const DRAW_W = TOTAL_W - 2 * GUT;
const TOP = 80;
const BOTTOM = 215;
const SUPER = 2.5; // depth sampling px per unit
const PNG_W = 4250;
const DEPTH_EPS = 0.004; // metres a line may sit behind the surface and still count as visible
const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.acos(1 / Math.sqrt(3));

type Seg = [THREE.Vector3, THREE.Vector3];
export type Item = { group?: string; obj?: Obj; cat: Cat; solids: THREE.BufferGeometry[]; wires: number[]; crease: number; outline: boolean };

/** Position-only, non-indexed copy so geometries from different sources merge. */
export function plain(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', (g.index ? g.toNonIndexed() : g).getAttribute('position').clone());
  return out;
}

const toSegs = (p: ArrayLike<number>): Seg[] => {
  const segs: Seg[] = [];
  for (let i = 0; i + 5 < p.length; i += 6) segs.push([new THREE.Vector3(p[i], p[i + 1], p[i + 2]), new THREE.Vector3(p[i + 3], p[i + 4], p[i + 5])]);
  return segs;
};

/** Edges between a face turned towards the camera and one turned away (as scripts/icons/render.ts). */
function silhouettes(geometry: THREE.BufferGeometry, toCamera: THREE.Vector3, eye?: THREE.Vector3): Seg[] {
  const g = mergeVertices(geometry, 1e-4);
  const pos = g.getAttribute('position');
  const idx = g.index!.array;
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const front: boolean[] = [];
  const edges = new Map<string, number[]>();
  for (let f = 0; f < idx.length / 3; f++) {
    const [a, b, c] = [idx[3 * f], idx[3 * f + 1], idx[3 * f + 2]];
    front.push(v(b).sub(v(a)).cross(v(c).sub(v(a))).dot(eye ? eye.clone().sub(v(a)) : toCamera) > 0); // perspective: towards the eye
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      (edges.get(key) ?? edges.set(key, []).get(key)!).push(f);
    }
  }
  const out: Seg[] = [];
  for (const [key, faces] of edges) {
    const isEdge = faces.length === 1 ? front[faces[0]] : faces.some((f) => front[f]) && faces.some((f) => !front[f]);
    if (!isEdge) continue;
    const [p, q] = key.split(',').map(Number);
    out.push([v(p), v(q)]);
  }
  return out;
}

const sorted = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  return g.boundingBox!.getSize(new THREE.Vector3()).toArray().sort((a, b) => b - a);
};
export const sized = (g: THREE.BufferGeometry, dims: number[][]) => {
  const s = sorted(g);
  return dims.some((d) => d.every((x, i) => Math.abs(x - s[i]) < 0.002));
};
const SCREENS = [[0.54, 0.33, 0.025], [0.2, 0.16, 0.012], [0.2, 0.05, 0.03]]; // monitor panel, stand foot, neck
export const CAN = [[0.12, 0.066, 0.066]]; // the can the robot picks up (not drawn)
const TRAY = [[0.18, 0.18, 0.012]]; // the microwave tray (not drawn)
const DOOR = [[0.32, 0.26, 0.025]];
export const DIAL = [[0.044, 0.044, 0.02]];

const centre = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  return g.boundingBox!.getCenter(new THREE.Vector3());
};

/**
 * Which object a static part of a setup belongs to, from where it sits in the setup's own frame
 * (src/models.ts rodeoStation / onceSetup); null for what isn't drawn (laptop, keyboard, cables, ...).
 */
type Obj = 'chair' | 'desk' | 'charger' | 'bin' | 'monitors' | 'panther' | 'arm' | 'microwave' | 'controlbox';
const OBJ_CAT: Record<Obj, Cat> = {
  chair: 'equipment', desk: 'equipment', charger: 'equipment', bin: 'equipment', microwave: 'equipment', controlbox: 'equipment',
  monitors: 'display', panther: 'robot', arm: 'robot',
};
export function stationPart(c: THREE.Vector3, top: number): Obj | null {
  if (Math.hypot(c.x, c.z - 0.72) < 0.42 && c.y < 1.2) return 'chair'; // office chair at (0, 0.72)
  if (top <= 0.741 && Math.abs(c.x) <= 0.8 && Math.abs(c.z) <= 0.4) return 'desk';
  if (c.x < -0.95) return 'charger'; // wireless charger and its stand
  if (c.x > 0.85) return 'bin'; // floor bin
  return null;
}
export function oncePart(c: THREE.Vector3, top: number): Obj | null {
  if (top <= 0.741 && Math.abs(c.x) <= 0.8 && Math.abs(c.z) <= 0.4) return 'desk';
  if (Math.hypot(c.x - ONCE.base.x, c.z - ONCE.base.z) < 0.15 && c.y >= 0.74) return 'arm'; // arm base
  if (c.x >= -0.02 && c.x <= 0.38 && c.z >= -0.32 && c.z <= 0.18 && c.y >= 0.74) return 'microwave';
  if (c.x >= 0.42 && c.x <= 0.68 && c.z >= 0.15 && c.z <= 0.35) return 'controlbox';
  return null;
}

// ---------------------------------------------------------------------------------------------------
// The scene, in world coordinates.

// Diagram-only LED strip (not in the site's scene): along the inner face of the truss's outer top chords.
const TRUSS = { x: [-7.55, 1.15], z: [-7.9, 2.0], top: 2.45 + 0.25 }; // src/models.ts optitrackRig: X, Z, Y + S
const LED_IN = 0.125 + 0.03; // half the truss section, plus a gap so it sits inside the chord
const LED_T = 0.04; // strip cross-section, drawn a little thick so it reads at this scale
const LED_Y = TRUSS.top - LED_T / 2;
function ledStrip(): THREE.BufferGeometry[] {
  const [x0, x1] = [TRUSS.x[0] + LED_IN, TRUSS.x[1] - LED_IN];
  const [z0, z1] = [TRUSS.z[0] + LED_IN, TRUSS.z[1] - LED_IN];
  const bar = (sx: number, sz: number, x: number, z: number) => new THREE.BoxGeometry(sx, LED_T, sz).translate(x, LED_Y, z);
  return [
    bar(x1 - x0, LED_T, (x0 + x1) / 2, z0),
    bar(x1 - x0, LED_T, (x0 + x1) / 2, z1),
    bar(LED_T, z1 - z0, x0, (z0 + z1) / 2),
    bar(LED_T, z1 - z0, x1, (z0 + z1) / 2),
  ];
}

export const projects = (projectsData as Project[]).filter((p) => p.robot);
const frameOf = (id: string) => {
  const r = projects.find((p) => p.id === id)!.robot!;
  return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(r.rotation ?? 0)).setPosition(...(r.position as [number, number, number]));
};

async function buildScene() {
  const items: Item[] = [];
  const style = { paper: 0xffffff, side: 0xffffff, ink: 0x333333, tape: 0x333333, linewidth: 1 };
  // Room shell: the base slab, the walls and the glass wall (no furniture).
  const slab = buildRoom(style).getObjectByName('slab') as THREE.Mesh;
  items.push({ cat: 'room', solids: [slab.geometry, ...[...walls, ...glass].map(boxGeometry)], wires: [], crease: 30, outline: false });

  for (const p of optitrackRig()) {
    const camera = p.solids.length === 3 && !p.wires.length; // clamp, body, IR ring (beams: 4 rods, towers: 5)
    items.push({ cat: camera ? 'camera' : 'truss', solids: p.solids, wires: p.wires, crease: 30, outline: true });
  }
  items.push({ cat: 'led', solids: ledStrip(), wires: [], crease: 30, outline: true });

  const v = new THREE.Vector3();
  const moved = (wires: number[], M: THREE.Matrix4) => {
    const out = wires.slice();
    for (let i = 0; i < out.length; i += 3) v.fromArray(out, i).applyMatrix4(M).toArray(out, i);
    return out;
  };
  let robot: THREE.BufferGeometry | null = null;
  let arm: THREE.BufferGeometry[] = [];
  for (const id of ['rodeo', 'once']) {
    const project = projects.find((p) => p.id === id)!;
    const M = frameOf(id);
    const parts = await finalParts(project.robot!, CAD_FILES); // first: building the model sets the story anchors
    const which = (g: THREE.BufferGeometry): Obj | null => {
      g.computeBoundingBox();
      if (id === 'rodeo') return sized(g, SCREENS) ? 'monitors' : stationPart(centre(g), g.boundingBox!.max.y);
      return oncePart(centre(g), g.boundingBox!.max.y);
    };
    const wireObj = (a: THREE.Vector3, b: THREE.Vector3): Obj | null => {
      const c = a.clone().add(b).multiplyScalar(0.5);
      const top = Math.max(a.y, b.y);
      return id === 'rodeo' ? stationPart(c, top) : oncePart(c, top);
    };
    for (const part of parts) {
      for (const obj of Object.keys(OBJ_CAT) as Obj[]) {
        const cat = OBJ_CAT[obj];
        const solids = part.solids.filter((g) => which(g) === obj).map((g) => plain(g).applyMatrix4(M));
        const wires: number[] = [];
        for (let i = 0; i + 5 < part.wires.length; i += 6) {
          const a = new THREE.Vector3().fromArray(part.wires, i);
          const b = new THREE.Vector3().fromArray(part.wires, i + 3);
          if (wireObj(a, b) === obj) wires.push(...a.toArray(), ...b.toArray());
        }
        if (solids.length || wires.length) items.push({ group: id, obj, cat, solids, wires: moved(wires, M), crease: part.crease ?? 30, outline: true });
      }
    }
    // The story's hardware at its key frame. Overlays (pulses, signs, light, battery marks) carry a colour.
    const story = await buildStory(project.robot!, CAD_FILES);
    if (!story) continue;
    story.update(story.key);
    story.root.updateMatrixWorld(true);
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    for (const piece of story.pieces) {
      if (piece.color !== undefined || piece.onTop || !shown(piece.node) || !piece.parts.solids.length) continue;
      const first = piece.parts.solids[0];
      if (sized(first, CAN) || sized(first, TRAY)) continue;
      const obj: Obj = sized(first, DOOR) || sized(first, DIAL) ? 'microwave' : id === 'rodeo' ? 'panther' : 'arm'; // microwave door and dial
      const cat = OBJ_CAT[obj];
      const W = new THREE.Matrix4().multiplyMatrices(M, piece.node.matrixWorld);
      const solids = piece.parts.solids.map((g) => plain(g).applyMatrix4(W));
      items.push({ group: id, obj, cat, solids, wires: moved(piece.parts.wires, W), crease: piece.crease ?? 30, outline: true });
      if (cat !== 'robot') continue;
      if (id === 'rodeo') {
        const g = mergeGeometries(solids);
        if (!robot || volume(g) > volume(robot)) robot = g; // the mobile base's body
      } else arm = arm.concat(solids);
    }
  }
  for (const i of items) i.solids = i.solids.map((g) => (g.index || Object.keys(g.attributes).length > 1 ? plain(g) : g));
  return { items, robot: robot!, arm };
}

const volume = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  return s.x * s.y * s.z;
};

/** Top centre of a geometry's bounds. */
const topOf = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
};

type Label = { text: string; cat: Cat; at: THREE.Vector3; group: 'main' | 'rodeo' | 'once'; obj?: Obj };

function labels(scene: Awaited<ReturnType<typeof buildScene>>): Label[] {
  const R = frameOf('rodeo');
  const O = frameOf('once');
  const r = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(R);
  const o = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(O);
  // The arm's highest point (the door and dial stay lower).
  let armTop = new THREE.Vector3(0, -Infinity, 0);
  for (const g of scene.arm) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) > armTop.y) armTop = new THREE.Vector3().fromBufferAttribute(p, i);
  }
  const xMid = (-7.55 + 1.15) / 2; // the truss's middle beam along z (src/models.ts optitrackRig)
  return [
    { text: 'OptiTrack truss', cat: 'truss', group: 'main', at: new THREE.Vector3(0.4, 2.724, 2.125) }, // front beam, top chord
    { text: 'OptiTrack camera (1 of 16)', cat: 'camera', group: 'main', at: new THREE.Vector3(xMid, 2.35, ARENA.z0 + 0.6 * (ARENA.z1 - ARENA.z0)) }, // on the middle beam
    { text: 'LED strip (along the truss)', cat: 'led', group: 'main', at: new THREE.Vector3(TRUSS.x[1] - LED_IN, LED_Y, -3) }, // right side
    { text: 'Monitors', obj: 'monitors', cat: 'display', group: 'rodeo', at: r(0.28, RODEO.top + 0.46, -0.27) },
    { text: 'Panther robot with arm', obj: 'panther', cat: 'robot', group: 'rodeo', at: topOf(scene.robot) },
    { text: 'Wireless charger', obj: 'charger', cat: 'equipment', group: 'rodeo', at: r(RODEO.charger.x, 0.56, -0.28) },
    { text: 'Floor waste bin', obj: 'bin', cat: 'equipment', group: 'rodeo', at: r(1.225, 0.352, 0.387) },
    { text: 'Desk', obj: 'desk', cat: 'equipment', group: 'rodeo', at: r(-0.3, RODEO.top + 0.001, 0.3) },
    { text: 'Office chair', obj: 'chair', cat: 'equipment', group: 'rodeo', at: r(0, 0.85, 0.98) },
    { text: 'Microwave', obj: 'microwave', cat: 'equipment', group: 'once', at: o(0.18, ONCE.top + 0.27, -0.07) },
    { text: 'Robot arm', obj: 'arm', cat: 'robot', group: 'once', at: armTop },
    { text: 'Control box', obj: 'controlbox', cat: 'equipment', group: 'once', at: o(0.47, ONCE.top + 0.071, 0.2) },
    { text: 'Desk', obj: 'desk', cat: 'equipment', group: 'once', at: o(0.15, ONCE.top + 0.001, 0.3) },
  ];
}

// ---------------------------------------------------------------------------------------------------
// One view.

type Buffer = { dist: Float32Array; id: Uint8Array };

function render(renderer: THREE.WebGLRenderer, items: Item[], camera: THREE.Camera, W: number, H: number): Buffer {
  const scene = new THREE.Scene();
  for (const cat of CATS) {
    const solids = items.filter((i) => i.cat === cat).flatMap((i) => i.solids);
    if (!solids.length) continue;
    scene.add(new THREE.Mesh(mergeGeometries(solids), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { id: { value: CATS.indexOf(cat) + 1 } },
      vertexShader: 'varying float vDist; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float id; varying float vDist; void main() { gl_FragColor = vec4(vDist, id, 0.0, 1.0); }',
    })));
  }
  const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const dist = new Float32Array(W * H).fill(Infinity);
  const id = new Uint8Array(W * H);
  const ROWS = 64;
  const buf = new Float32Array(W * ROWS * 4);
  for (let y0 = 0; y0 < H; y0 += ROWS) {
    const h = Math.min(ROWS, H - y0);
    renderer.readRenderTargetPixels(target, 0, y0, W, h, buf);
    for (let row = 0; row < h; row++) {
      const out = (H - 1 - (y0 + row)) * W; // readPixels rows run bottom-up; ours top-down
      for (let x = 0; x < W; x++) {
        const k = (row * W + x) * 4;
        if (buf[k + 3] < 0.5) continue;
        dist[out + x] = buf[k];
        id[out + x] = Math.round(buf[k + 1]);
      }
    }
  }
  renderer.setRenderTarget(null);
  target.dispose();
  scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  return { dist, id };
}

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

type Frame = { left: number; right: number; top: number; bottom: number };
type Placed = Label & { ax: number; ay: number };
type Widths = Record<'room' | 'truss' | 'other', number[]> & { grid?: number };
/** How a panel's lines look: widths, a colour per type, and the room's opacity. */
export type Look = { widths: Widths; ink: Record<Cat, string>; roomOpacity: number };
const sheetLook = (widths: Widths): Look => ({ widths, ink: COLOR, roomOpacity: 0.32 });
const MAIN_W: Widths = { room: [0.45, 0.7], truss: [0.4, 0.6], other: [1.0, 1.8] }; // objects heavier than the room
const INSET_W: Widths = { room: [0.5, 0.8], truss: [0.4, 0.6], other: [0.9, 1.6] };
const INSET_MAX = 4; // insets at most 4× the main view
const INSET_PAD = 0.15; // metres around a group

/** A group's or the rig's bounds in the camera's own (view) coordinates. */
export function fit(camera: THREE.Camera, geoms: THREE.BufferGeometry[], pad: number): Frame {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const g of geoms) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) box.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(camera.matrixWorldInverse));
  }
  return { left: box.min.x - pad, right: box.max.x + pad, top: box.max.y + pad, bottom: box.min.y - pad };
}

/**
 * One drawing of `items` through `camera` (its frame already set), drawW units wide. Returns the line groups
 * in local units (0..drawW, 0..drawH) and each label's anchor snapped to a visible pixel of its type.
 */
export function panel(renderer: THREE.WebGLRenderer, items: Item[], camera: THREE.OrthographicCamera | THREE.PerspectiveCamera, toCamera: THREE.Vector3, drawW: number, look: Look, lbls: Label[], tag: string, sup = SUPER) {
  const { widths, ink } = look;
  const persp = camera instanceof THREE.PerspectiveCamera;
  const unitsPerM = persp ? NaN : drawW / (camera.right - camera.left); // only for orthographic views
  const drawH = persp ? (camera.view?.enabled ? (drawW * camera.view.height) / camera.view.width : drawW / camera.aspect) : (camera.top - camera.bottom) * unitsPerM;
  const eye = persp ? camera.position : undefined;
  const W = Math.round(drawW * sup);
  const H = Math.round(drawH * sup);

  // A: what hides lines (no truss, no cameras). B: everything. C: everything but the truss.
  const rig = (i: Item) => i.cat === 'truss' || i.cat === 'camera';
  const A = render(renderer, items.filter((i) => !rig(i)), camera, W, H);
  const B = render(renderer, items, camera, W, H);
  const C = render(renderer, items.filter((i) => i.cat !== 'truss'), camera, W, H);
  const CAMERA_ID = CATS.indexOf('camera') + 1;

  const toScreen = (v: THREE.Vector3) => {
    const d = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const ndc = v.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * W, y: ((1 - ndc.y) / 2) * H, d };
  };
  const nearestFar = (buf: Buffer, x: number, y: number) => {
    let far = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) return Infinity;
        const d = buf.dist[yy * W + xx];
        if (d === Infinity) return Infinity; // next to empty space: nothing in front
        far = Math.max(far, d);
      }
    }
    return far;
  };
  // Off-frame stretches are dropped here too (a margin of 2 px; the clip path trims the rest).
  const inFrame = (x: number, y: number) => x >= -2 && y >= -2 && x < W + 2 && y < H + 2;
  /** Visible stretches of segments, as SVG path data in drawing units. */
  const visible = (segs: Seg[], buf: Buffer, masked: boolean) => {
    let d = '';
    for (let [a, b] of segs) {
      if (persp) { // cut at the near plane (nothing behind the eye is projected)
        const za = -a.clone().applyMatrix4(camera.matrixWorldInverse).z;
        const zb = -b.clone().applyMatrix4(camera.matrixWorldInverse).z;
        const n = camera.near * 1.001;
        if (za < n && zb < n) continue;
        if (za < n) a = b.clone().lerp(a, (zb - n) / (zb - za));
        else if (zb < n) b = a.clone().lerp(b, (za - n) / (za - zb));
      }
      const pa = toScreen(a);
      const pb = toScreen(b);
      const steps = Math.max(1, Math.ceil(Math.hypot(pb.x - pa.x, pb.y - pa.y)));
      let runStart = -1;
      const flush = (end: number) => {
        if (runStart >= 0 && end - runStart >= 1.5) {
          const x = (t: number) => r1((pa.x + (pb.x - pa.x) * t) / sup);
          const y = (t: number) => r1((pa.y + (pb.y - pa.y) * t) / sup);
          d += `M${x(runStart / steps)} ${y(runStart / steps)}L${x(end / steps)} ${y(end / steps)}`;
        }
        runStart = -1;
      };
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.round(pa.x + (pb.x - pa.x) * t - 0.5);
        const y = Math.round(pa.y + (pb.y - pa.y) * t - 0.5);
        const d = persp ? 1 / ((1 - t) / pa.d + t / pb.d) : pa.d + (pb.d - pa.d) * t; // depth is linear in 1/d on screen in perspective
        let shown = inFrame(x, y) && d <= nearestFar(buf, x, y) + DEPTH_EPS;
        if (shown && masked && x >= 0 && y >= 0 && x < W && y < H && C.id[y * W + x] === CAMERA_ID) shown = false; // cameras drawn over the truss
        if (shown && runStart < 0) runStart = i;
        if (!shown) flush(i);
      }
      flush(steps);
    }
    return d;
  };

  const paths: Record<string, string> = {};
  for (const cat of CATS) {
    const creases: Seg[] = [];
    const outline: Seg[] = [];
    for (const item of items.filter((i) => i.cat === cat)) {
      for (const g of item.solids) creases.push(...toSegs(new THREE.EdgesGeometry(g, item.crease).attributes.position.array));
      creases.push(...toSegs(item.wires));
      if (item.outline && item.solids.length) outline.push(...silhouettes(mergeGeometries(item.solids), toCamera, eye));
    }
    if (!creases.length && !outline.length) continue;
    const buf = cat === 'truss' ? B : cat === 'camera' ? C : A;
    const [wc, wo] = cat === 'grid' ? [widths.grid ?? widths.room[0], 0] : cat === 'room' ? widths.room : cat === 'truss' ? widths.truss : widths.other;
    const opacity = cat === 'room' ? look.roomOpacity : 1;
    paths[cat] = [
      `<g class="${cat}" fill="none" stroke="${ink[cat]}" stroke-opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round">`,
      `<path stroke-width="${wc}" d="${visible(creases, buf, cat === 'truss')}"/>`,
      `<path stroke-width="${wo}" d="${visible(outline, buf, cat === 'truss')}"/>`,
      '</g>',
    ].join('\n');
  }
  // Room underneath all, then the truss, so everything else draws over it.
  const order: Cat[] = ['grid', 'room', 'truss', 'led', 'display', 'smart', 'compute', 'sensor', 'equipment', 'robot', 'camera'];
  const groups = order.map((cat) => paths[cat] ?? '').join('\n');

  // Labels: snap each to the nearest visible pixel of its category (the truss against B, the rest against C).
  const problems: string[] = [];
  const placed: Placed[] = lbls.map((l) => {
    const buf = l.cat === 'truss' ? B : C;
    const want = CATS.indexOf(l.cat) + 1;
    const s = toScreen(l.at);
    const cx = Math.round(s.x);
    const cy = Math.round(s.y);
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const units of [8, 30]) { // search radius: near the hint, then wider
    if (best) break;
    const R = Math.round(units * sup);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H || buf.id[y * W + x] !== want) continue;
        // and the pixel's surface is near the hint (not another object of the same colour behind it)
        if (Math.abs(buf.dist[y * W + x] - s.d) > 0.35) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) [best, bestD] = [[x, y], d2];
      }
    }
    }
    if (!best) problems.push(`${tag}: "${l.text}" has no visible ${l.cat} pixel near its point`);
    const [x, y] = best ?? [cx, cy];
    return { ...l, ax: x / sup, ay: y / sup };
  });
  // Whether a point (drawing units) is covered by an object (not the room or the floor grid): for placing callouts.
  const ROOM_ID = CATS.indexOf('room') + 1;
  const occupied = (x: number, y: number) => {
    const px = Math.floor(x * sup);
    const py = Math.floor(y * sup);
    if (px < 0 || py < 0 || px >= W || py >= H) return false;
    const i = B.id[py * W + px];
    return i !== 0 && i !== ROOM_ID;
  };
  /** Whether a point is in front of everything that hides lines (for overlays drawn on the scene, e.g. a path on the floor). */
  const seen = (v: THREE.Vector3) => {
    const s = toScreen(v);
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    return x < 0 || y < 0 || x >= W || y >= H || s.d <= A.dist[y * W + x] + DEPTH_EPS;
  };
  return { groups, placed, problems, drawH, unitsPerM, occupied, seen };
}

/** Two label columns either side of a drawing at (ox, oy), each sorted top to bottom and spread to a minimum gap. */
function labelColumns(placed: Placed[], ox: number, oy: number, drawW: number, drawH: number) {
  const GAP = 24;
  const out: string[] = [];
  for (const left of [true, false]) {
    const side = placed.filter((l) => (l.ax < drawW / 2) === left).sort((a, b) => a.ay - b.ay);
    const ys = side.map((l) => oy + l.ay);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + GAP);
    const maxY = oy + drawH;
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i === ys.length - 1 ? maxY : ys[i + 1] - GAP);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i === 0 ? oy : ys[i - 1] + GAP);
    side.forEach((l, i) => {
      const ax = ox + l.ax;
      const ay = oy + l.ay;
      const lx = left ? ox - 14 : ox + drawW + 14;
      const tx = left ? lx - 8 : lx + 8;
      const c = COLOR[l.cat];
      out.push(
        `<polyline fill="none" stroke="${c}" stroke-width="0.9" points="${r1(ax)},${r1(ay)} ${r1(lx)},${r1(ys[i])} ${r1(tx)},${r1(ys[i])}"/>`,
        `<circle cx="${r1(ax)}" cy="${r1(ay)}" r="2.6" fill="${c}" stroke="#fff" stroke-width="0.8"/>`,
        `<text x="${r1(left ? tx - 4 : tx + 4)}" y="${r1(ys[i] + 4.5)}" text-anchor="${left ? 'end' : 'start'}">${esc(l.text)}</text>`,
      );
    });
  }
  return out.join('\n');
}

const INSETS = [
  { group: 'rodeo', letter: 'A' },
  { group: 'once', letter: 'B' },
] as const;
const FRAME_INK = '#666';

/** An orthographic camera looking at all of `items` from the iso angle or from above (frame not yet set). */
function viewCamera(items: Item[], view: 'iso' | 'plan') {
  const toCamera = view === 'iso' ? new THREE.Vector3().setFromSphericalCoords(1, ISO_POLAR, ISO_AZIMUTH) : new THREE.Vector3(0, 1, 0);
  const merged = mergeGeometries(items.flatMap((i) => i.solids));
  merged.computeBoundingSphere();
  const { center, radius } = merged.boundingSphere!;
  merged.dispose();
  const camera = new THREE.OrthographicCamera();
  if (view === 'plan') camera.up.set(0, 0, -1); // back wall at the top
  camera.position.copy(center).addScaledVector(toCamera, radius * 4);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  Object.assign(camera, { near: 3 * radius - radius, far: 5 * radius + radius }); // the camera is 4 radii out
  return { camera, toCamera };
}

async function drawView(renderer: THREE.WebGLRenderer, scene: Awaited<ReturnType<typeof buildScene>>, view: 'iso' | 'plan') {
  const { items } = scene;
  const { camera, toCamera } = viewCamera(items, view);
  const setFrame = (f: Frame) => {
    Object.assign(camera, f);
    camera.updateProjectionMatrix();
  };
  const all3 = labels(scene);
  const problems: string[] = [];
  const parts: string[] = [];
  let y = TOP;

  // Main view: framed on the rig (truss, cameras, LED) and the two groups; the room is cut at the edges.
  const rigFrame = fit(camera, items.filter((i) => i.group || i.cat === 'truss' || i.cat === 'camera' || i.cat === 'led').flatMap((i) => i.solids), INSET_PAD + 0.05);
  setFrame(rigFrame);
  const main = panel(renderer, items, camera, toCamera, DRAW_W, sheetLook(MAIN_W), all3.filter((l) => l.group === 'main'), `${view} main`);
  problems.push(...main.problems);
  const mainY = y;
  parts.push(
    `<clipPath id="clip-main"><rect x="0" y="0" width="${DRAW_W}" height="${r1(main.drawH)}"/></clipPath>`,
    `<g transform="translate(${GUT} ${mainY})" clip-path="url(#clip-main)">`, main.groups, '</g>',
    `<g font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#333">`, labelColumns(main.placed, GUT, mainY, DRAW_W, main.drawH), '</g>',
  );
  y += main.drawH + 60;

  // Detail insets: each group alone (room faint, no rig), up to INSET_MAX × the main view.
  const insetItems = (group: string) => items.filter((i) => i.cat === 'room' || i.group === group);
  for (const { group, letter } of INSETS) {
    const f = fit(camera, items.filter((i) => i.group === group).flatMap((i) => i.solids), INSET_PAD);
    const fw = f.right - f.left;
    const upm = Math.min(DRAW_W / fw, INSET_MAX * main.unitsPerM);
    const w = fw * upm;
    setFrame(f);
    const p = panel(renderer, insetItems(group), camera, toCamera, w, sheetLook(INSET_W), all3.filter((l) => l.group === group), `${view} detail ${letter}`);
    problems.push(...p.problems);
    const ox = GUT + (DRAW_W - w) / 2;
    const titleY = y;
    y += 14;
    const zoom = upm / main.unitsPerM;
    // Where the inset sits in the main view.
    const bx = GUT + (f.left - rigFrame.left) * main.unitsPerM;
    const by = mainY + (rigFrame.top - f.top) * main.unitsPerM;
    const bw = fw * main.unitsPerM;
    const bh = (f.top - f.bottom) * main.unitsPerM;
    // Connector: from the box's outer side, out to the sheet margin, down to the inset's title.
    const leftSide = bx + bw / 2 < GUT + DRAW_W / 2;
    const mx = leftSide ? 18 : TOTAL_W - 18;
    const sx = leftSide ? bx : bx + bw;
    const tx = leftSide ? ox - 4 : ox + w + 4;
    parts.push(
      `<g fill="none" stroke="${FRAME_INK}" stroke-width="0.8">`,
      `<rect x="${r1(bx)}" y="${r1(by)}" width="${r1(bw)}" height="${r1(bh)}"/>`,
      `<polyline stroke-dasharray="3 3" points="${r1(sx)},${r1(by + bh / 2)} ${mx},${r1(by + bh / 2)} ${mx},${r1(titleY - 4)} ${r1(tx)},${r1(titleY - 4)}"/>`,
      `<rect x="${r1(ox)}" y="${r1(y)}" width="${r1(w)}" height="${r1(p.drawH)}"/>`,
      '</g>',
      `<g font-family="Helvetica, Arial, sans-serif" fill="#333">`,
      `<text x="${r1(bx + (leftSide ? -4 : bw + 4))}" y="${r1(by - 4)}" font-size="13" font-weight="bold" text-anchor="${leftSide ? 'end' : 'start'}">${letter}</text>`,
      `<text x="${r1(leftSide ? ox : ox + w)}" y="${r1(titleY)}" font-size="13" text-anchor="${leftSide ? 'start' : 'end'}"><tspan font-weight="bold">Detail ${letter}</tspan> (${zoom.toFixed(1)}× the main view)</text>`,
      '</g>',
      `<clipPath id="clip-${letter}"><rect x="0" y="0" width="${r1(w)}" height="${r1(p.drawH)}"/></clipPath>`,
      `<g transform="translate(${r1(ox)} ${r1(y)})" clip-path="url(#clip-${letter})">`, p.groups, '</g>',
      `<g font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#333">`, labelColumns(p.placed, ox, y, w, p.drawH), '</g>',
    );
    y += p.drawH + 50;
  }

  const legendY = y;
  const totalH = legendY + BOTTOM - 40;
  const legend = LEGEND.map(([cat, text], i) => {
    const ly = legendY + 16 + i * 19;
    const op = cat === 'room' ? 0.32 : 1;
    return `<line x1="${GUT}" y1="${ly}" x2="${GUT + 26}" y2="${ly}" stroke="${COLOR[cat]}" stroke-opacity="${op}" stroke-width="2.2"/><text x="${GUT + 34}" y="${ly + 4}">${esc(text)}</text>`;
  }).join('\n');
  let scale = '';
  if (view === 'plan') {
    const n = 4;
    const u = main.unitsPerM;
    const sx = TOTAL_W - GUT - n * u;
    const sy = legendY + 20;
    scale = Array.from({ length: n }, (_, i) => `<rect x="${r1(sx + i * u)}" y="${sy}" width="${r1(u)}" height="6" fill="${i % 2 ? '#fff' : '#333'}" stroke="#333" stroke-width="0.8"/>`).join('')
      + Array.from({ length: n + 1 }, (_, i) => `<text x="${r1(sx + i * u)}" y="${sy + 22}" text-anchor="middle">${i}${i === n ? ' m' : ''}</text>`).join('')
      + `<text x="${r1(sx)}" y="${sy - 8}">Scale (main view)</text>`;
  }
  const title = view === 'iso' ? 'Isometric view' : 'Plan view, from above';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TOTAL_W} ${r1(totalH)}" width="${TOTAL_W}" height="${r1(totalH)}">`,
    `<title>CyPhy Life Lab: ${title}</title>`,
    `<rect width="${TOTAL_W}" height="${r1(totalH)}" fill="#ffffff"/>`,
    `<g font-family="Helvetica, Arial, sans-serif" fill="#333">`,
    `<text x="${GUT}" y="34" font-size="22" font-weight="bold">CyPhy Life Lab</text>`,
    `<text x="${GUT}" y="58" font-size="14">${title}</text>`,
    '</g>',
    ...parts,
    `<g font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#333">`,
    legend,
    scale,
    `<text x="${GUT}" y="${r1(totalH - 14)}" font-size="10" fill="#777">Drawn from the lab's 3D model (traced from a scan; some sizes are estimates). Hidden lines removed; the truss is drawn see-through. Details A and B show their objects without the truss.</text>`,
    '</g></svg>',
  ].join('\n');

  return { name: `lab-${view}`, svg, png: await toPng(svg, totalH), problems };
}

/** The sheet as a PNG_W-wide PNG data URL. */
export async function toPng(svg: string, totalH: number, sheetW = TOTAL_W, pxW = (sheetW * PNG_W) / TOTAL_W) {
  const img = new Image();
  img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pxW); // by default the same px per unit on every sheet
  canvas.height = Math.round((totalH * pxW) / sheetW);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

// ---------------------------------------------------------------------------------------------------
// The composed scene (lab-scene): a staged arrangement of the same objects, not the real floor layout, seen in
// one-point perspective facing the back wall. The objects keep their shapes and are moved and turned as wholes; the
// truss, the camera over the microwave desk, the TVs, the LED strip and the floor grid are built here (they are
// not in the site's scene).

const STAGE = { x0: -3.4, x1: 3.0, z0: -3.4, z1: 3.0, wallH: 2.8, wallT: 0.12 };
type Wall = 'x0' | 'x1' | 'z0' | 'z1';
type Unit = 'workstation' | 'bin' | 'charger' | 'panther' | 'once';
/** Footprint centre (x, z) of each object or group of objects, and its turn about the vertical (degrees). */
type Place = Record<Unit, [number, number, number]>;
/** A view: the walls drawn (the near one, behind the eye, is not), where the units stand, the TVs' wall and centres. */
type Variant = { name: string; far: Wall[]; place: Place; tvWall: 'z0' | 'z1'; tvs: number[]; caption: string };
const VARIANTS: Variant[] = [
  {
    name: 'lab-scene', far: ['x0', 'x1', 'z0'], tvWall: 'z0', tvs: [-0.95, 0.55],
    place: {
      workstation: [-0.05, 0.3, 305], // foreground centre, turned side-on so the screens and the chair show their profiles
      bin: [-2.25, -2.35, 0],
      charger: [-2.95, -1.5, 0],
      panther: [-1.75, -0.2, 90],
      once: [1.15, -2.0, 0], // the microwave desk, facing the viewer
    },
    caption: 'On the left, under the truss, are a Panther robot with arm (6), a smart charger (5) and a floor waste bin (4); on the right, a robot arm (10) works at a microwave (9) with its control box (11) on a desk (15), under a camera (12) clamped to the truss. In the foreground are the researcher desk (1) with two monitors (2) and an office chair (3). Two TVs (14) hang on the back wall, and an LED strip (13) runs along the top of the walls.',
  },
];
const unitOf = (group: string | undefined, obj: Obj | undefined): Unit =>
  group === 'once' ? 'once' : obj === 'desk' || obj === 'chair' || obj === 'monitors' ? 'workstation' : (obj as Unit);
const INSET = 0.45; // the truss's distance from the walls
const RIG = { x: [STAGE.x0 + INSET, STAGE.x1 - INSET], z: [STAGE.z0 + INSET, STAGE.z1 - INSET], y: 2.2, s: 0.25 }; // around the whole room
const TV = { w: 1.23, h: 0.71, d: 0.05, y: 1.55 }; // top below the truss cameras // 55-inch panel
const EYE_Y = 2.0;
const FOCAL = 28; // mm, on a 36 × 24 mm (3:2) frame
const ASPECT = 3 / 2;

const UP_Y = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const bx = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** A cylinder from a to b. */
const rodG = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
  const d = b.clone().sub(a);
  const len = d.length();
  const m = a.clone().add(b).multiplyScalar(0.5);
  return new THREE.CylinderGeometry(r, r, len, 10).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP_Y, d.normalize())).translate(m.x, m.y, m.z);
};
const polyline = (pts: THREE.Vector3[]) => pts.slice(1).flatMap((p, i) => [...pts[i].toArray(), ...p.toArray()]);

/**
 * A box truss on four corner towers round the room (as src/models.ts optitrackRig), three cameras under each beam.
 * Only the far half is built: the beams along the far walls and their towers. The near beams and the tower in the
 * eye's corner pass within 2 m of the eye and would fill the picture, so they are left out, as the near walls are.
 */
function truss(view: Variant) {
  const { x: [x0, x1], z: [z0, z1], y: Y, s: S } = RIG;
  const solids: THREE.BufferGeometry[] = [];
  const wires: number[] = [];
  const beams: Record<Wall, [THREE.Vector3, THREE.Vector3]> = {
    z0: [V(x0, 0, z0), V(x1, 0, z0)], z1: [V(x0, 0, z1), V(x1, 0, z1)], x0: [V(x0, 0, z0), V(x0, 0, z1)], x1: [V(x1, 0, z0), V(x1, 0, z1)],
  };
  const near = (w: Wall) => !view.far.includes(w);
  for (const [w, [a, b]] of Object.entries(beams) as [Wall, [THREE.Vector3, THREE.Vector3]][]) {
    if (near(w)) continue;
    const along = b.clone().sub(a).normalize();
    const side = V(-along.z, 0, along.x).multiplyScalar(S / 2);
    const chords = [-1, 1].flatMap((sy) => [-1, 1].map((ss) => V(0, Y + S / 2 + (sy * S) / 2, 0).addScaledVector(side, ss)));
    for (const c of chords) solids.push(rodG(a.clone().add(c), b.clone().add(c), 0.024));
    const bays = Math.round(a.distanceTo(b) / S);
    for (const [i, j] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
      wires.push(...polyline(Array.from({ length: bays + 1 }, (_, k) => a.clone().lerp(b, k / bays).add(chords[k % 2 ? i : j]))));
    }
  }
  for (const x of [x0, x1]) for (const z of [z0, z1]) {
    if (near(x === x0 ? 'x0' : 'x1') && near(z === z0 ? 'z0' : 'z1')) continue; // the tower in the eye's corner
    const ups = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => V(x + (sx * S) / 2, 0, z + (sz * S) / 2)));
    solids.push(...ups.map((u) => rodG(u, V(u.x, Y + S, u.z), 0.024)), bx(0.5, 0.02, 0.5, x, 0.01, z));
    const n = Math.round((Y + S) / S);
    for (const [i, j] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
      wires.push(...polyline(Array.from({ length: n + 1 }, (_, k) => V(ups[k % 2 ? i : j].x, (k / n) * (Y + S), ups[k % 2 ? i : j].z))));
    }
  }
  // Prime cameras under the beams, aimed at the middle of the floor.
  const aim = V((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const cams: THREE.BufferGeometry[] = [];
  const heads = {} as Record<Wall, THREE.Vector3[]>;
  for (const [wall, [a, b]] of Object.entries(beams) as [Wall, [THREE.Vector3, THREE.Vector3]][]) {
    if (near(wall)) continue;
    heads[wall] = [1 / 6, 1 / 2, 5 / 6].map((t) => {
      const p = a.clone().lerp(b, t);
      const head = V(p.x, Y - 0.1, p.z);
      const dir = aim.clone().sub(head).normalize();
      cams.push(
        bx(0.03, 0.08, 0.03, p.x, Y - 0.02, p.z), // clamp and ball head
        new THREE.BoxGeometry(0.126, 0.126, 0.088).lookAt(dir).translate(head.x, head.y, head.z),
        rodG(head.clone().addScaledVector(dir, 0.044), head.clone().addScaledVector(dir, 0.056), 0.05), // IR ring
      );
      return head;
    });
  }
  return { solids, wires, cams, heads };
}

/** A camera clamped under the truss beam nearest a point, on a drop rod, looking straight down at it. */
function trussCamera(over: THREE.Vector3) {
  const { x: [x0, x1], z: [z0, z1], y: Y, s: S } = RIG;
  const spots = [V(over.x, 0, z0), V(over.x, 0, z1), V(x0, 0, over.z), V(x1, 0, over.z)];
  const p = spots.reduce((m, s) => (Math.hypot(s.x - over.x, s.z - over.z) < Math.hypot(m.x - over.x, m.z - over.z) ? s : m));
  const alongX = p.z === z0 || p.z === z1; // the beam runs along x
  const head = V(p.x, Y - 0.32, p.z);
  return {
    head,
    solids: [
      bx(alongX ? 0.07 : S + 0.08, 0.02, alongX ? S + 0.08 : 0.07, p.x, Y - 0.035, p.z), // bar across the bottom chords
      rodG(V(p.x, Y - 0.045, p.z), V(p.x, head.y + 0.075, p.z), 0.016), // drop rod
      bx(0.1, 0.15, 0.08, head.x, head.y, head.z), // body, lens down
      rodG(V(head.x, head.y - 0.075, head.z), V(head.x, head.y - 0.12, head.z), 0.032), // lens
    ],
  };
}

/** The staged items and their labels for one view. */
function stage(scene: Awaited<ReturnType<typeof buildScene>>, view: Variant) {
  const items: Item[] = [];
  // Where each unit is now (footprint centre of its parts), so it can be moved to its place.
  const boxes = new Map<Unit, THREE.Box3>();
  for (const i of scene.items) {
    if (!i.group || !i.obj) continue;
    const u = unitOf(i.group, i.obj);
    const b = boxes.get(u) ?? boxes.set(u, new THREE.Box3()).get(u)!;
    for (const g of i.solids) {
      g.computeBoundingBox();
      b.union(g.boundingBox!);
    }
  }
  const move = (u: Unit) => {
    const c = boxes.get(u)!.getCenter(new THREE.Vector3());
    const [x, z, turn] = view.place[u];
    return new THREE.Matrix4().makeTranslation(x, 0, z)
      .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(turn)))
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, 0, -c.z));
  };
  const v = new THREE.Vector3();
  const moveWires = (w: number[], M: THREE.Matrix4) => {
    const out = w.slice();
    for (let k = 0; k < out.length; k += 3) v.fromArray(out, k).applyMatrix4(M).toArray(out, k);
    return out;
  };
  for (const i of scene.items) {
    if (!i.group || !i.obj) continue;
    const M = move(unitOf(i.group, i.obj));
    items.push({ ...i, solids: i.solids.map((g) => g.clone().applyMatrix4(M)), wires: moveWires(i.wires, M) });
  }

  // Room: the floor and the two far walls (the near ones are where the eye stands).
  const { x0, x1, z0, z1, wallH: H, wallT: T } = STAGE;
  const wall: Record<Wall, THREE.BufferGeometry> = {
    x0: bx(T, H, z1 - z0 + 2 * T, x0 - T / 2, H / 2, (z0 + z1) / 2),
    x1: bx(T, H, z1 - z0 + 2 * T, x1 + T / 2, H / 2, (z0 + z1) / 2),
    z0: bx(x1 - x0, H, T, (x0 + x1) / 2, H / 2, z0 - T / 2),
    z1: bx(x1 - x0, H, T, (x0 + x1) / 2, H / 2, z1 + T / 2),
  };
  items.push({
    cat: 'room', crease: 30, outline: false, wires: [],
    solids: [bx(x1 - x0 + 2 * T, 0.08, z1 - z0 + 2 * T, (x0 + x1) / 2, -0.04, (z0 + z1) / 2), ...view.far.map((w) => wall[w])],
  });
  const rig = truss(view);
  items.push({ cat: 'truss', solids: rig.solids, wires: rig.wires, crease: 30, outline: true });
  items.push({ cat: 'camera', solids: rig.cams, wires: [], crease: 30, outline: true });
  const onceDesk = boxes.get('once')!.getCenter(new THREE.Vector3()).applyMatrix4(move('once'));
  const cam = trussCamera(onceDesk);
  items.push({ cat: 'equipment', solids: cam.solids, wires: [], crease: 30, outline: true }); // not OptiTrack
  // A subtle floor grid, every 0.5 m (wires only: hidden by what stands on it).
  const grid: number[] = [];
  for (let x = Math.ceil(x0 / 0.5) * 0.5; x < x1; x += 0.5) grid.push(x, 0.002, z0, x, 0.002, z1);
  for (let z = Math.ceil(z0 / 0.5) * 0.5; z < z1; z += 0.5) grid.push(x0, 0.002, z, x1, 0.002, z);
  items.push({ cat: 'grid', solids: [], wires: grid, crease: 30, outline: false });
  // The LED strip along the top of the far walls, on their inner faces.
  const ledY = H - 0.1;
  const L = 0.03;
  const led: Record<Wall, THREE.BufferGeometry> = {
    x0: bx(L, L, z1 - z0, x0 + L / 2, ledY, (z0 + z1) / 2), x1: bx(L, L, z1 - z0, x1 - L / 2, ledY, (z0 + z1) / 2),
    z0: bx(x1 - x0, L, L, (x0 + x1) / 2, ledY, z0 + L / 2), z1: bx(x1 - x0, L, L, (x0 + x1) / 2, ledY, z1 - L / 2),
  };
  items.push({ cat: 'led', crease: 30, outline: true, wires: [], solids: view.far.map((w) => led[w]) });
  // Wall-mounted TVs: a slim panel with its screen inset in the bezel, on a wall bracket.
  const zw = STAGE[view.tvWall];
  const inward = view.tvWall === 'z0' ? 1 : -1;
  items.push({
    cat: 'display', crease: 30, outline: true, wires: [],
    solids: view.tvs.flatMap((x) => [
      bx(0.4, 0.3, 0.03, x, TV.y, zw + inward * 0.015), // bracket
      bx(TV.w, TV.h, TV.d, x, TV.y, zw + inward * (0.03 + TV.d / 2)),
      bx(TV.w - 0.04, TV.h - 0.04, 0.004, x, TV.y, zw + inward * (0.03 + TV.d + 0.002)),
    ]),
  });

  for (const i of items) i.solids = i.solids.map((g) => (g.index || Object.keys(g.attributes).length > 1 ? plain(g) : g));
  const rename = (l: Label) => (l.text === 'Wireless charger' ? 'Smart charger' : l.text === 'Desk' ? (l.group === 'rodeo' ? 'Researcher desk' : 'Desk (robot arm)') : l.text);
  const lbls: Label[] = labels(scene)
    .filter((l) => l.obj)
    .map((l) => {
      // The researcher desk's point at the end clear of the monitors, so both corners see it.
      const at = l.group === 'rodeo' && l.obj === 'desk' ? V(-0.55, RODEO.top + 0.001, -0.25).applyMatrix4(frameOf('rodeo')) : l.at.clone();
      return { ...l, text: rename(l), at: at.applyMatrix4(move(unitOf(l.group, l.obj))) };
    });
  // The rig's labels on the far z beam, the LED strip's on the far x wall.
  const farZ = view.far.includes('z0') ? 'z0' : 'z1';
  const { y: RY, s: RS } = RIG;
  const beamZ = RIG.z[farZ === 'z0' ? 0 : 1] + (farZ === 'z0' ? -RS / 2 : RS / 2); // its outer top chord
  lbls.push(
    { text: 'OptiTrack truss', cat: 'truss', group: 'main', at: V(-0.9, RY + RS, beamZ) },
    { text: 'OptiTrack camera', cat: 'camera', group: 'main', at: rig.heads[farZ][1] },
    { text: 'Camera', cat: 'equipment', group: 'main', at: cam.head },
    { text: 'LED strip', cat: 'led', group: 'main', at: V(-2.0, ledY, STAGE[farZ] + (farZ === 'z0' ? L / 2 : -L / 2)) },
    { text: 'TVs', cat: 'display', group: 'main', at: V(view.tvs[0] + 0.3, TV.y + 0.15, zw + inward * (0.03 + TV.d + 0.004)) },
  );
  return { items, lbls };
}

/**
 * One-point perspective: the eye at EYE_Y on the room's centre line, looking level at the back wall through a FOCAL
 * mm lens (the back wall stays a rectangle, verticals stay vertical), the frame shifted down as with a shift lens so
 * the top of the walls sits just inside it, and cut just below the lowest object. The eye stands as near the back
 * wall as it can while every object fits the frame's width and height. Things nearer than the near plane are cut.
 */
function frontCamera(view: Variant, items: Item[]) {
  const camera = new THREE.PerspectiveCamera(50, ASPECT, 1.0, 40);
  camera.filmGauge = 36;
  camera.setFocalLength(FOCAL);
  const T = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const x = (STAGE.x0 + STAGE.x1) / 2;
  const p = new THREE.Vector3();
  // The highest (and lowest) thing in view from z, as the tangent of its angle above the level line of sight.
  const bounds = (z: number) => {
    camera.position.set(x, EYE_Y, z);
    camera.lookAt(x, EYE_Y, z - 1);
    camera.updateMatrixWorld();
    let top = -Infinity;
    let low = Infinity;
    let wide = 0; // the furthest an object (not the room or the rig) reaches to a side, as a tangent
    for (const i of items) {
      if (i.cat === 'grid') continue;
      const unit = i.cat !== 'room' && i.cat !== 'truss' && i.cat !== 'camera' && i.cat !== 'led';
      for (const g of i.solids) {
        const pos = g.getAttribute('position');
        for (let k = 0; k < pos.count; k++) {
          p.fromBufferAttribute(pos, k).applyMatrix4(camera.matrixWorldInverse);
          const depth = -p.z;
          if (unit) wide = Math.max(wide, depth < camera.near ? Infinity : Math.abs(p.x / depth));
          if (depth < camera.near || Math.abs(p.x / depth) > T * ASPECT) continue;
          top = Math.max(top, p.y / depth);
          if (i.cat !== 'room') low = Math.min(low, p.y / depth);
        }
      }
    }
    return { top, low, wide };
  };
  let z = STAGE.z1 - 1;
  let b = bounds(z);
  while ((b.top + 0.025 - 2 * T > b.low - 0.02 || b.wide > 0.96 * T * ASPECT) && z < STAGE.z1 + 6) b = bounds((z += 0.05));
  const want = b.top + 0.025;
  if (want - 2 * T > b.low || b.wide > T * ASPECT) console.warn(`${view.name}: the frame cuts objects`);
  // The frame's bottom just below the lowest object: no empty floor (the figure is wider than 3:2 then).
  const full = 1000;
  const h = Math.min(full, (full * (want - (b.low - 0.03))) / (2 * T));
  camera.setViewOffset(full * ASPECT, full, 0, (full * (1 - want / T)) / 2, full * ASPECT, h);
  camera.updateMatrixWorld();
  return camera;
}

// Research-figure style for lab-scene: two accents (OptiTrack, robots), the rest near-black, the room grey.
const PAPER_INK: Record<Cat, string> = {
  room: '#8c8c8c', grid: '#d4d4d4', truss: '#2a6db5', camera: '#2a6db5', led: '#1a1a1a',
  display: '#1a1a1a', robot: '#c4412b', equipment: '#1a1a1a', sensor: '#1a1a1a', compute: '#1a1a1a', smart: '#1a1a1a',
};
/** The numbered key, in callout order (labels match stage()'s label texts). */
const KEY = [
  'Researcher desk', 'Monitors', 'Office chair', 'Floor waste bin', 'Smart charger', 'Panther robot with arm',
  'OptiTrack truss', 'OptiTrack camera', 'Microwave', 'Robot arm', 'Control box', 'Camera', 'LED strip', 'TVs',
  'Desk (robot arm)',
];
const FIG_MM = 180; // figure width
const FONT = 'Helvetica, Arial, sans-serif';

type Mark = { n: number; ax: number; ay: number; cx: number; cy: number; ex: number; ey: number };

const distToSeg = (px: number, py: number, ax: number, ay: number, bx2: number, by: number) => {
  const dx = bx2 - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const crosses = (a: number[], b: number[], c: number[], d: number[]) => {
  const o = (p: number[], q: number[], r: number[]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

/**
 * A circled number next to each anchor on a short leader: of 16 directions × 4 lengths, the spot whose circle
 * and leader cover the least of the drawing and clear the callouts already placed (greedy, in key order).
 * ponytail: greedy search, no global optimisation; fine for ~15 callouts.
 */
function placeCallouts(anchors: { n: number; ax: number; ay: number }[], occupied: (x: number, y: number) => boolean, W: number, H: number, MM: number, R: number): Mark[] {
  const marks: Mark[] = [];
  for (const a of anchors) {
    let best: Mark | null = null;
    let bestScore = Infinity;
    for (const dist of [5.5, 7.5, 10, 13]) {
      for (let k = 0; k < 16; k++) {
        const t = (k / 16) * 2 * Math.PI;
        const [cos, sin] = [Math.cos(t), Math.sin(t)];
        const cx = a.ax + cos * dist * MM;
        const cy = a.ay + sin * dist * MM;
        if (cx < R + MM || cy < R + MM || cx > W - R - MM || cy > H - R - MM) continue;
        if (marks.some((m) => Math.hypot(m.cx - cx, m.cy - cy) < 2 * R + 1.5 * MM)) continue;
        const ex = cx - cos * R;
        const ey = cy - sin * R;
        let hit = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 0.2) for (let dx = -1; dx <= 1; dx += 0.2) {
          if (dx * dx + dy * dy > 1) continue;
          n++;
          if (occupied(cx + dx * (R + 0.6 * MM), cy + dy * (R + 0.6 * MM))) hit++;
        }
        let lh = 0;
        let ln = 0;
        for (let s = 1.2 * MM; s < dist * MM - R; s += 0.25 * MM) {
          ln++;
          if (occupied(a.ax + cos * s, a.ay + sin * s)) lh++;
        }
        let clash = 0;
        for (const m of marks) {
          if (crosses([a.ax, a.ay], [ex, ey], [m.ax, m.ay], [m.ex, m.ey])) clash++;
          if (distToSeg(cx, cy, m.ax, m.ay, m.ex, m.ey) < R + 0.8 * MM) clash++;
          if (distToSeg(m.cx, m.cy, a.ax, a.ay, ex, ey) < R + 0.8 * MM) clash++;
          if (Math.hypot(m.ax - cx, m.ay - cy) < R + 1.5 * MM) clash++; // over another object's anchor
        }
        const score = (10 * hit) / n + (ln ? (3 * lh) / ln : 0) + 6 * clash + 0.08 * dist;
        if (score < bestScore) [best, bestScore] = [{ ...a, cx, cy, ex, ey }, score];
      }
    }
    if (best) marks.push(best);
  }
  return marks;
}

/** Words of `text` broken into lines no wider than `width` (font measured in the page). */
function wrap(text: string, width: number, size: number) {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    ctx.font = `${size}px ${FONT}`;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

async function drawScene(renderer: THREE.WebGLRenderer, scene: Awaited<ReturnType<typeof buildScene>>, view: Variant) {
  const { items, lbls } = stage(scene, view);
  const camera = frontCamera(view, items);
  // Sheet units: the figure is FIG_MM wide with a 2 mm margin; MM units per millimetre, PT per point.
  const drawW = 3300;
  const MARGIN = 2;
  const MM = drawW / (FIG_MM - 2 * MARGIN);
  const PT = (MM * 25.4) / 72;
  const sheetW = drawW + 2 * MARGIN * MM;
  // Depth sampling as dense as the other sheets, within the GPU's largest render target.
  const sup = Math.min(SUPER, (renderer.capabilities.maxTextureSize - 2) / drawW);
  const look: Look = {
    ink: PAPER_INK,
    roomOpacity: 1,
    widths: { room: [0.1 * MM, 0.12 * MM], truss: [0.09 * MM, 0.12 * MM], other: [0.12 * MM, 0.2 * MM], grid: 0.1 * MM },
  };
  const p = panel(renderer, items, camera, new THREE.Vector3(), drawW, look, lbls, view.name, sup);
  const problems = [...p.problems];
  const ox = MARGIN * MM;
  const oy = MARGIN * MM;

  // Callouts: circled numbers on short leaders.
  const R = 2.1 * MM;
  const anchors = p.placed.map((l) => ({ n: KEY.indexOf(l.text) + 1, ax: l.ax, ay: l.ay }));
  for (const l of p.placed) if (!KEY.includes(l.text)) problems.push(`${view.name}: "${l.text}" is not in the key`);
  const marks = placeCallouts(anchors.sort((a, b) => a.n - b.n), p.occupied, drawW, p.drawH, MM, R);
  if (marks.length < anchors.length) problems.push(`${view.name}: no room for some callouts`);
  const num = (n: number, cx: number, cy: number, r: number) =>
    `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="#fff" stroke="#1a1a1a" stroke-width="${r1(0.18 * MM)}"/>`
    + `<text x="${r1(cx)}" y="${r1(cy + 0.35 * 7.5 * PT)}" text-anchor="middle" font-size="${r1(7.5 * PT)}">${n}</text>`;
  const callouts = marks.map((m) => [
    `<line x1="${r1(m.ax)}" y1="${r1(m.ay)}" x2="${r1(m.ex)}" y2="${r1(m.ey)}" stroke="#1a1a1a" stroke-width="${r1(0.15 * MM)}"/>`,
    `<circle cx="${r1(m.ax)}" cy="${r1(m.ay)}" r="${r1(0.35 * MM)}" fill="#1a1a1a"/>`,
    num(m.n, m.cx, m.cy, R),
  ].join('')).join('\n');

  // Key (4 columns, numbered top to bottom) with the grid note at its right (no scale bar: this is a perspective), then the caption.
  const keyY = oy + p.drawH + 4 * MM;
  const ROW = 4.4 * MM;
  const ROWS = Math.ceil(KEY.length / 4);
  const COL = 38 * MM;
  const kr = 1.8 * MM;
  const key = KEY.map((text, i) => {
    const x = ox + Math.floor(i / ROWS) * COL + kr;
    const y = keyY + (i % ROWS) * ROW + kr;
    return num(i + 1, x, y, kr) + `<text x="${r1(x + kr + 1.6 * MM)}" y="${r1(y + 0.35 * 8 * PT)}" font-size="${r1(8 * PT)}">${esc(text)}</text>`;
  }).join('\n');
  const gx = sheetW - ox - 26 * MM;
  const gy = keyY + kr - 2 * MM;
  const cell = 4 * MM;
  const note = [
    `<g fill="none" stroke="${PAPER_INK.grid}" stroke-width="${r1(0.15 * MM)}">`,
    `<rect x="${r1(gx)}" y="${r1(gy)}" width="${r1(2 * cell)}" height="${r1(cell)}"/><line x1="${r1(gx + cell)}" y1="${r1(gy)}" x2="${r1(gx + cell)}" y2="${r1(gy + cell)}"/>`,
    '</g>',
    `<text x="${r1(gx)}" y="${r1(gy + cell + 3.6 * MM)}" font-size="${r1(8 * PT)}">Floor grid 0.5 m</text>`,
  ].join('\n');
  const capY = keyY + ROWS * ROW + 3.5 * MM;
  const capSize = 8 * PT;
  const capLead = 10 * PT;
  const text = `Figure 1. Experimental setup of the CyPhy Life lab, seen in one-point perspective facing the back wall from ${EYE_Y} m height (hidden lines removed; the truss is drawn see-through). An OptiTrack motion-capture truss (7) runs around the whole room along the side and back walls, with cameras (8) along it; the near wall and the truss beam along it are not drawn. ${view.caption} Objects are drawn from the lab's 3D models; the arrangement is staged and some sizes are estimates. Floor grid: 0.5 m.`;
  const lines = wrap(text, sheetW - 2 * ox, capSize);
  const caption = lines.map((line, i) => {
    const y = r1(capY + capSize + i * capLead);
    return i === 0
      ? `<text x="${r1(ox)}" y="${y}"><tspan font-weight="bold">Figure 1.</tspan>${esc(line.slice('Figure 1.'.length))}</text>`
      : `<text x="${r1(ox)}" y="${y}">${esc(line)}</text>`;
  }).join('\n');
  const totalH = capY + capSize + (lines.length - 1) * capLead + 2.5 * MM;
  const hMm = totalH / MM;

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(sheetW)} ${r1(totalH)}" width="${FIG_MM}mm" height="${hMm.toFixed(2)}mm">`,
    '<title>Figure 1. Experimental setup of the CyPhy Life lab</title>',
    `<rect width="${r1(sheetW)}" height="${r1(totalH)}" fill="#ffffff"/>`,
    `<clipPath id="clip-scene"><rect x="0" y="0" width="${r1(drawW)}" height="${r1(p.drawH)}"/></clipPath>`,
    `<g transform="translate(${r1(ox)} ${r1(oy)})" clip-path="url(#clip-scene)">`, p.groups, '</g>',
    `<g transform="translate(${r1(ox)} ${r1(oy)})" class="callouts" font-family="${FONT}" fill="#1a1a1a">`, callouts, '</g>',
    `<g class="key" font-family="${FONT}" fill="#1a1a1a">`, key, note, '</g>',
    `<g class="caption" font-family="${FONT}" font-size="${r1(capSize)}" fill="#1a1a1a">`, caption, '</g>',
    '</svg>',
  ].join('\n');
  const png = await toPng(svg, totalH, sheetW, sheetW * (PNG_W / TOTAL_W));
  const png180 = await toPng(svg, totalH, sheetW, Math.round((FIG_MM / 25.4) * 300)); // 300 dpi at 180 mm
  return { name: view.name, svg, png, png180, mm: [FIG_MM, hMm], problems };
}

const status = window as unknown as { __diagrams?: unknown; __error?: string; __started?: boolean };
status.__started = true;
try {
  const renderer = new THREE.WebGLRenderer();
  const out = [];
  if (location.hash !== '#only=process') {
    const scene = await buildScene();
    out.push(await drawView(renderer, scene, 'iso'), await drawView(renderer, scene, 'plan'));
    for (const view of VARIANTS) out.push(await drawScene(renderer, scene, view));
  }
  out.push(await drawProcess(renderer, 'once'), await drawProcess(renderer, 'rodeo'));
  status.__diagrams = out;
} catch (err) {
  status.__error = String((err as Error).stack ?? err);
}
