// Runs in the browser (diagrams/diagram.html, opened by diagrams/render.mjs: `npm run diagrams`).
// Two labelled, static line drawings of the lab from the site's own scene code: an isometric view
// (the site's default angle) and a top-down plan. Highlighted: the OptiTrack truss and cameras, the
// LED strip, the monitors, RODEO's setup and ONCE's setup; the room and other projects are faint.
//
// How (as scripts/icons/render.ts): the scene's depth is rendered from an orthographic camera; every
// candidate line (crease edges, wires, silhouettes) is sampled along its length against that depth and
// only the visible stretches are written as SVG paths. The truss is see-through (it hides nothing but
// its own back lines), as on the site. Each label's leader snaps to the nearest visible pixel of its
// own category near a hint point on the object; if there is none the render fails.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import projectsData from '../src/projects.json';
import { CAD_FILES, finalParts } from '../src/robots';
import { buildStory } from '../src/stories';
import { ALFRED, ONCE, RODEO, optitrackRig } from '../src/models';
import { ARENA, buildRoom } from '../src/room';
import type { Project } from '../src/ui';

type Cat = 'context' | 'truss' | 'camera' | 'led' | 'screen' | 'rodeo' | 'once';
const CATS: Cat[] = ['context', 'truss', 'camera', 'led', 'screen', 'rodeo', 'once'];
const COLOR: Record<Cat, string> = {
  context: '#333333',
  truss: '#5b8fd6',
  camera: '#1769d1', // the site's highlight blue
  led: '#d98a00',
  screen: '#7b3fc4',
  rodeo: '#c8323c',
  once: '#1f8a70',
};
const LEGEND: [Cat, string][] = [
  ['truss', 'OptiTrack truss (see-through)'],
  ['camera', 'OptiTrack cameras (16)'],
  ['led', 'LED strip'],
  ['screen', 'Monitors'],
  ['rodeo', 'RODEO setup'],
  ['once', 'ONCE setup'],
  ['context', 'Room and other projects'],
];

// Layout, in SVG user units (PNG_W / TOTAL_W px per unit).
const TOTAL_W = 1700;
const GUT = 280; // label columns either side of the drawing
const DRAW_W = TOTAL_W - 2 * GUT;
const TOP = 80;
const BOTTOM = 215;
const SUPER = 2.5; // depth sampling px per unit
const PNG_W = 4250;
const DEPTH_EPS = 0.004; // metres a line may sit behind the surface and still count as visible
const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.acos(1 / Math.sqrt(3));
const WIDTH = { context: [0.45, 0.7], truss: [0.45, 0.7], other: [0.75, 1.3] }; // [creases, outline]

type Seg = [THREE.Vector3, THREE.Vector3];
type Item = { cat: Cat; solids: THREE.BufferGeometry[]; wires: number[]; crease: number; outline: boolean };

/** Position-only, non-indexed copy so geometries from different sources merge. */
function plain(g: THREE.BufferGeometry) {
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
function silhouettes(geometry: THREE.BufferGeometry, toCamera: THREE.Vector3): Seg[] {
  const g = mergeVertices(geometry, 1e-4);
  const pos = g.getAttribute('position');
  const idx = g.index!.array;
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const front: boolean[] = [];
  const edges = new Map<string, number[]>();
  for (let f = 0; f < idx.length / 3; f++) {
    const [a, b, c] = [idx[3 * f], idx[3 * f + 1], idx[3 * f + 2]];
    front.push(v(b).sub(v(a)).cross(v(c).sub(v(a))).dot(toCamera) > 0);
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
const sized = (g: THREE.BufferGeometry, dims: number[][]) => {
  const s = sorted(g);
  return dims.some((d) => d.every((x, i) => Math.abs(x - s[i]) < 0.002));
};
const SCREENS = [[0.54, 0.33, 0.025], [0.6, 0.36, 0.03]]; // RODEO's two monitors, ALFRED's monitor
const LED = [[0.92, 0.016, 0.016]]; // the iTrash cabinet's LED strip

// ---------------------------------------------------------------------------------------------------
// The scene, in world coordinates.

const projects = (projectsData as Project[]).filter((p) => p.robot);
const frameOf = (id: string) => {
  const r = projects.find((p) => p.id === id)!.robot!;
  return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(r.rotation ?? 0)).setPosition(...(r.position as [number, number, number]));
};

async function buildScene() {
  const items: Item[] = [];
  const style = { paper: 0xffffff, side: 0xffffff, ink: 0x333333, tape: 0x333333, linewidth: 1 };
  const room = buildRoom(style);
  room.updateMatrixWorld(true);
  const roomSolids: THREE.BufferGeometry[] = [];
  room.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o.material instanceof THREE.ShaderMaterial)) roomSolids.push(plain(o.geometry).applyMatrix4(o.matrixWorld));
  });
  const y = 0.002;
  const { x0: a, x1: b, z0: c, z1: d } = ARENA;
  items.push({ cat: 'context', solids: roomSolids, wires: [a, y, c, b, y, c, b, y, c, b, y, d, b, y, d, a, y, d, a, y, d, a, y, c], crease: 30, outline: false });

  for (const p of optitrackRig()) {
    const camera = p.solids.length === 3 && !p.wires.length; // clamp, body, IR ring (beams: 4 rods, towers: 5)
    items.push({ cat: camera ? 'camera' : 'truss', solids: p.solids, wires: p.wires, crease: 30, outline: true });
  }

  let rodeoRobot: THREE.BufferGeometry | null = null;
  let onceArm: THREE.BufferGeometry[] = [];
  for (const project of projects) {
    const robot = project.robot!;
    const M = frameOf(project.id);
    const cat: Cat = project.id === 'rodeo' ? 'rodeo' : project.id === 'once' ? 'once' : 'context';
    const parts = await finalParts(robot, CAD_FILES); // first: building the model sets the story anchors
    for (const part of parts) {
      const split: Record<Cat, THREE.BufferGeometry[]> = Object.fromEntries(CATS.map((k) => [k, []])) as never;
      for (const g of part.solids) split[sized(g, SCREENS) ? 'screen' : sized(g, LED) ? 'led' : cat].push(plain(g).applyMatrix4(M));
      const wires = part.wires.slice();
      const v = new THREE.Vector3();
      for (let i = 0; i < wires.length; i += 3) v.fromArray(wires, i).applyMatrix4(M).toArray(wires, i);
      for (const k of CATS) {
        if (split[k].length || (k === cat && wires.length)) items.push({ cat: k, solids: split[k], wires: k === cat ? wires : [], crease: part.crease ?? 30, outline: true });
      }
    }
    // The story's hardware at its key frame (no overlays: pulses, signs, light and blue twins carry a colour).
    const story = await buildStory(robot, CAD_FILES);
    if (!story) continue;
    story.update(story.key);
    story.root.updateMatrixWorld(true);
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    for (const piece of story.pieces) {
      if (piece.color !== undefined || piece.onTop || !shown(piece.node)) continue;
      const W = new THREE.Matrix4().multiplyMatrices(M, piece.node.matrixWorld);
      const solids = piece.parts.solids.map((g) => plain(g).applyMatrix4(W));
      const wires = piece.parts.wires.slice();
      const v = new THREE.Vector3();
      for (let i = 0; i < wires.length; i += 3) v.fromArray(wires, i).applyMatrix4(W).toArray(wires, i);
      items.push({ cat, solids, wires, crease: piece.crease ?? 30, outline: true });
      if (project.id === 'rodeo' && solids.length) {
        const g = mergeGeometries(solids);
        if (!rodeoRobot || volume(g) > volume(rodeoRobot)) rodeoRobot = g; // the Panther's body
      }
      if (project.id === 'once') onceArm = onceArm.concat(solids);
    }
  }
  for (const i of items) i.solids = i.solids.map((g) => (g.index || Object.keys(g.attributes).length > 1 ? plain(g) : g));
  return { items, rodeoRobot: rodeoRobot!, onceArm };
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

type Label = { text: string; cat: Cat; at: THREE.Vector3 };

function labels(scene: Awaited<ReturnType<typeof buildScene>>): Label[] {
  const R = frameOf('rodeo');
  const O = frameOf('once');
  const r = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(R);
  const o = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(O);
  // The highest point of ONCE's story hardware is on the arm (the door and tray stay lower).
  let armTop = new THREE.Vector3(0, -Infinity, 0);
  for (const g of scene.onceArm) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) > armTop.y) armTop = new THREE.Vector3().fromBufferAttribute(p, i);
  }
  const xMid = (-7.55 + 1.15) / 2; // the truss's middle beam along z (src/models.ts optitrackRig)
  return [
    { text: 'OptiTrack truss', cat: 'truss', at: new THREE.Vector3(0.4, 2.724, 2.125) }, // front beam, top chord
    { text: 'OptiTrack camera (one of 16)', cat: 'camera', at: new THREE.Vector3(xMid, 2.35, ARENA.z0 + 0.6 * (ARENA.z1 - ARENA.z0)) }, // on the middle beam
    { text: 'LED strip (on the iTrash cabinet)', cat: 'led', at: new THREE.Vector3(0, 0.831, 0.255).applyMatrix4(frameOf('itrash')) },
    { text: 'Monitors (RODEO desk)', cat: 'screen', at: r(0.28, RODEO.top + 0.46, -0.27) },
    { text: 'Monitor (ALFRED desk)', cat: 'screen', at: new THREE.Vector3(0.35, ALFRED.top + 0.5, -0.24).applyMatrix4(frameOf('alfred')) },
    { text: 'RODEO robot (Panther + arm)', cat: 'rodeo', at: topOf(scene.rodeoRobot) },
    { text: 'Wireless charger', cat: 'rodeo', at: r(RODEO.charger.x, 0.56, -0.28) },
    { text: 'iTrash bin (floor)', cat: 'rodeo', at: r(1.225, 0.352, 0.387) },
    { text: 'RODEO desk', cat: 'rodeo', at: r(0.5, RODEO.top + 0.001, 0.3) },
    { text: 'ONCE microwave', cat: 'once', at: o(0.18, ONCE.top + 0.27, -0.07) },
    { text: 'ONCE robot arm', cat: 'once', at: armTop },
    { text: 'Accessible control box', cat: 'once', at: o(0.47, ONCE.top + 0.071, 0.2) },
    { text: 'ONCE desk', cat: 'once', at: o(0.15, ONCE.top + 0.001, 0.3) },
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

const r1 = (n: number) => Math.round(n * 10) / 10;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

async function drawView(renderer: THREE.WebGLRenderer, scene: Awaited<ReturnType<typeof buildScene>>, view: 'iso' | 'plan') {
  const { items } = scene;
  const toCamera = view === 'iso' ? new THREE.Vector3().setFromSphericalCoords(1, ISO_POLAR, ISO_AZIMUTH) : new THREE.Vector3(0, 1, 0);
  const all = mergeGeometries(items.flatMap((i) => i.solids));
  all.computeBoundingSphere();
  const { center, radius } = all.boundingSphere!;
  const camera = new THREE.OrthographicCamera();
  if (view === 'plan') camera.up.set(0, 0, -1); // back wall at the top
  camera.position.copy(center).addScaledVector(toCamera, radius * 4);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  const pos = all.getAttribute('position');
  for (let i = 0; i < pos.count; i++) box.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(camera.matrixWorldInverse));
  const pad = (box.max.x - box.min.x) * 0.01;
  Object.assign(camera, { left: box.min.x - pad, right: box.max.x + pad, top: box.max.y + pad, bottom: box.min.y - pad });
  Object.assign(camera, { near: -box.max.z - radius, far: -box.min.z + radius });
  camera.updateProjectionMatrix();
  all.dispose();
  const unitsPerM = DRAW_W / (camera.right - camera.left);
  const drawH = Math.round((camera.top - camera.bottom) * unitsPerM);
  const W = Math.round(DRAW_W * SUPER);
  const H = Math.round(drawH * SUPER);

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
  /** Visible stretches of segments, as SVG path data in drawing units. */
  const visible = (segs: Seg[], buf: Buffer, masked: boolean) => {
    let d = '';
    for (const [a, b] of segs) {
      const pa = toScreen(a);
      const pb = toScreen(b);
      const steps = Math.max(1, Math.ceil(Math.hypot(pb.x - pa.x, pb.y - pa.y)));
      let runStart = -1;
      const flush = (end: number) => {
        if (runStart >= 0 && end - runStart >= 1.5) {
          const x = (t: number) => r1((pa.x + (pb.x - pa.x) * t) / SUPER);
          const y = (t: number) => r1((pa.y + (pb.y - pa.y) * t) / SUPER);
          d += `M${x(runStart / steps)} ${y(runStart / steps)}L${x(end / steps)} ${y(end / steps)}`;
        }
        runStart = -1;
      };
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.round(pa.x + (pb.x - pa.x) * t - 0.5);
        const y = Math.round(pa.y + (pb.y - pa.y) * t - 0.5);
        let shown = pa.d + (pb.d - pa.d) * t <= nearestFar(buf, x, y) + DEPTH_EPS;
        if (shown && masked && x >= 0 && y >= 0 && x < W && y < H && C.id[y * W + x] === CAMERA_ID) shown = false; // cameras drawn over the truss
        if (shown && runStart < 0) runStart = i;
        if (!shown) flush(i);
      }
      flush(steps);
    }
    return d;
  };

  const paths: string[] = [];
  for (const cat of CATS) {
    const creases: Seg[] = [];
    const outline: Seg[] = [];
    for (const item of items.filter((i) => i.cat === cat)) {
      for (const g of item.solids) creases.push(...toSegs(new THREE.EdgesGeometry(g, item.crease).attributes.position.array));
      creases.push(...toSegs(item.wires));
      if (item.outline && item.solids.length) outline.push(...silhouettes(mergeGeometries(item.solids), toCamera));
    }
    const buf = cat === 'truss' ? B : cat === 'camera' ? C : A;
    const [wc, wo] = cat === 'context' ? WIDTH.context : cat === 'truss' ? WIDTH.truss : WIDTH.other;
    const opacity = cat === 'context' ? 0.32 : 1;
    paths.push(
      `<g id="${cat}" fill="none" stroke="${COLOR[cat]}" stroke-opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round">`,
      `<path stroke-width="${wc}" d="${visible(creases, buf, cat === 'truss')}"/>`,
      `<path stroke-width="${wo}" d="${visible(outline, buf, cat === 'truss')}"/>`,
      '</g>',
    );
  }
  // Truss first so everything else draws over it; context underneath all.
  const order = ['context', 'truss', 'led', 'screen', 'rodeo', 'once', 'camera'];
  const groups = order.map((cat) => paths.slice(CATS.indexOf(cat as Cat) * 4, CATS.indexOf(cat as Cat) * 4 + 4).join('\n'));

  // Labels: snap each to the nearest visible pixel of its category (the truss against B, the rest against C).
  const problems: string[] = [];
  const placed = labels(scene).map((l) => {
    const buf = l.cat === 'truss' ? B : C;
    const want = CATS.indexOf(l.cat) + 1;
    const s = toScreen(l.at);
    const cx = Math.round(s.x);
    const cy = Math.round(s.y);
    let best: [number, number] | null = null;
    let bestD = Infinity;
    const R = Math.round(8 * SUPER); // search radius, px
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
    if (!best) problems.push(`${view}: "${l.text}" has no visible ${l.cat} pixel near its point`);
    const [x, y] = best ?? [cx, cy];
    return { ...l, ax: GUT + x / SUPER, ay: TOP + y / SUPER };
  });

  // Two label columns, each sorted top to bottom and spread to a minimum gap.
  const GAP = 24;
  const mid = GUT + DRAW_W / 2;
  const labelSvg: string[] = [];
  for (const left of [true, false]) {
    const side = placed.filter((l) => (l.ax < mid) === left).sort((a, b) => a.ay - b.ay);
    const ys = side.map((l) => l.ay);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + GAP);
    const maxY = TOP + drawH;
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i === ys.length - 1 ? maxY : ys[i + 1] - GAP);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i === 0 ? TOP : ys[i - 1] + GAP);
    side.forEach((l, i) => {
      const lx = left ? GUT - 14 : TOTAL_W - GUT + 14;
      const tx = left ? lx - 8 : lx + 8;
      const c = COLOR[l.cat];
      labelSvg.push(
        `<polyline fill="none" stroke="${c}" stroke-width="0.9" points="${r1(l.ax)},${r1(l.ay)} ${r1(lx)},${r1(ys[i])} ${r1(tx)},${r1(ys[i])}"/>`,
        `<circle cx="${r1(l.ax)}" cy="${r1(l.ay)}" r="2.6" fill="${c}" stroke="#fff" stroke-width="0.8"/>`,
        `<text x="${r1(left ? tx - 4 : tx + 4)}" y="${r1(ys[i] + 4.5)}" text-anchor="${left ? 'end' : 'start'}">${esc(l.text)}</text>`,
      );
    });
  }

  const totalH = TOP + drawH + BOTTOM;
  const by = TOP + drawH + 40;
  const legend = LEGEND.map(([cat, text], i) => {
    const y = by + 16 + i * 19;
    const op = cat === 'context' ? 0.32 : 1;
    return `<line x1="${GUT}" y1="${y}" x2="${GUT + 26}" y2="${y}" stroke="${COLOR[cat]}" stroke-opacity="${op}" stroke-width="2.2"/><text x="${GUT + 34}" y="${y + 4}">${esc(text)}</text>`;
  }).join('\n');
  let scale = '';
  if (view === 'plan') {
    const n = 4;
    const sx = TOTAL_W - GUT - n * unitsPerM;
    const sy = by + 20;
    scale = Array.from({ length: n }, (_, i) => `<rect x="${r1(sx + i * unitsPerM)}" y="${sy}" width="${r1(unitsPerM)}" height="6" fill="${i % 2 ? '#fff' : '#333'}" stroke="#333" stroke-width="0.8"/>`).join('')
      + Array.from({ length: n + 1 }, (_, i) => `<text x="${r1(sx + i * unitsPerM)}" y="${sy + 22}" text-anchor="middle">${i}${i === n ? ' m' : ''}</text>`).join('')
      + `<text x="${r1(sx)}" y="${sy - 8}">Scale</text>`;
  }
  const title = view === 'iso' ? 'Isometric view' : 'Plan view (from above, back wall at the top)';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TOTAL_W} ${totalH}" width="${TOTAL_W}" height="${totalH}">`,
    `<title>CyPhy Life lab: ${title}</title>`,
    `<rect width="${TOTAL_W}" height="${totalH}" fill="#ffffff"/>`,
    `<g font-family="Helvetica, Arial, sans-serif" fill="#333">`,
    `<text x="${GUT}" y="34" font-size="22" font-weight="bold">CYPHY LIFE LAB</text>`,
    `<text x="${GUT}" y="58" font-size="14">${title}: OptiTrack, LED strip, monitors, RODEO and ONCE</text>`,
    '</g>',
    `<g transform="translate(${GUT} ${TOP})">`,
    ...groups,
    '</g>',
    `<g font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#333">`,
    ...labelSvg,
    legend,
    scale,
    `<text x="${GUT}" y="${totalH - 14}" font-size="10" fill="#777">Drawn from the cyphy-life-3d scene (traced from a scan; some sizes are estimates). Hidden lines removed; the truss is drawn see-through.</text>`,
    '</g></svg>',
  ].join('\n');

  const img = new Image();
  img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = PNG_W;
  canvas.height = Math.round((totalH * PNG_W) / TOTAL_W);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { name: `lab-${view}`, svg, png: canvas.toDataURL('image/png'), problems };
}

const status = window as unknown as { __diagrams?: unknown; __error?: string; __started?: boolean };
status.__started = true;
try {
  const renderer = new THREE.WebGLRenderer();
  const scene = await buildScene();
  const out = [await drawView(renderer, scene, 'iso'), await drawView(renderer, scene, 'plan')];
  status.__diagrams = out;
} catch (err) {
  status.__error = String((err as Error).stack ?? err);
}
