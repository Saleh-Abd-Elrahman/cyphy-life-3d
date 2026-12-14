// Runs in the browser (scripts/icons/icons.html, opened by scripts/icons/export.mjs).
// For each project's model: an SVG line drawing in the site's style at the default isometric angle
// (page-colour fill, ink visible edges, heavier silhouette, no background) and PNGs rasterised from it,
// once per colour scheme (THEMES: light in icons/, dark in icons/dark/).
//
// How: the model is drawn exactly as on the site (finalParts). Its depth is rendered once from the
// isometric camera; every candidate line (crease edges, wires, geometric silhouettes) is sampled
// along its length against that depth, and only the visible stretches are written as SVG paths. The
// fill is the traced outline of the model's coverage.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import projectsData from '../../src/projects.json';
import { CAD_FILES, finalParts } from '../../src/robots';
import { buildStory, storyKeyFrame } from '../../src/stories';
import type { ModelParts } from '../../src/models';
import type { Project } from '../../src/ui';

// File names: <project id>-<what the drawing shows>.
const NAMES: Record<string, string> = {
  puppet: 'tiago',
  rodeo: 'panther-station',
  alfred: 'desk-widowx',
  itrash: 'bin',
  djesthesia: 'dj-booth',
  game: 'table',
};
// = the site's themes (src/main.ts THEMES): fill = page colour, stroke = ink.
const THEMES = [
  { dir: '', fill: '#ffffff', ink: '#333333' },
  { dir: 'dark/', fill: '#000000', ink: '#ffffff' },
];
const VIEW_W = 1024; // SVG width in user units; PNGs scale from this
const SUPER = 2; // depth/coverage are sampled at VIEW_W * SUPER
const LINE = 1.3; // crease and wire width, in VIEW_W units
const OUTLINE = 2.1; // silhouette width
const MARGIN = 0.04; // empty border, as a fraction of the drawing
const DEPTH_EPS = 0.004; // metres a line may sit behind the surface and still count as visible
const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.acos(1 / Math.sqrt(3));
export const PNG_WIDTHS = [128, 1024, 2048]; // 128: the phone strip's chips
const CHIP_BOLD = 4; // dark 128 px chips: white hairlines vanish on black, so thicker strokes there only

type Seg = [THREE.Vector3, THREE.Vector3];

/** Position-only, non-indexed copy so geometries from different sources merge. */
function plain(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', (g.index ? g.toNonIndexed() : g).getAttribute('position').clone());
  return out;
}

const toSegs = (positions: ArrayLike<number>): Seg[] => {
  const segs: Seg[] = [];
  for (let i = 0; i + 5 < positions.length; i += 6) {
    segs.push([
      new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]),
      new THREE.Vector3(positions[i + 3], positions[i + 4], positions[i + 5]),
    ]);
  }
  return segs;
};

/** Edges between a face turned towards the camera and one turned away, plus open edges of front faces. */
function silhouettes(geometry: THREE.BufferGeometry, toCamera: THREE.Vector3): Seg[] {
  const g = mergeVertices(geometry, 1e-4);
  const pos = g.getAttribute('position');
  const idx = g.index!.array;
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const front: boolean[] = [];
  const edges = new Map<string, number[]>();
  for (let f = 0; f < idx.length / 3; f++) {
    const [a, b, c] = [idx[3 * f], idx[3 * f + 1], idx[3 * f + 2]];
    const n = v(b).sub(v(a)).cross(v(c).sub(v(a)));
    front.push(n.dot(toCamera) > 0);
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

/** Douglas-Peucker on an open polyline (its two ends are kept). */
function simplify(points: number[][], tolerance: number): number[][] {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Outline loops of the covered pixels (inside on one side, holes the other way: fill-rule evenodd). */
function coverageLoops(covered: (x: number, y: number) => boolean, w: number, h: number): number[][][] {
  const next = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    (next.get(k) ?? next.set(k, []).get(k)!).push(key(x1, y1));
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!covered(x, y)) continue;
      if (!covered(x, y - 1)) add(x, y, x + 1, y);
      if (!covered(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!covered(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!covered(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops: number[][][] = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: number[][] = [];
      let k = start;
      do {
        loop.push([k % (w + 1), Math.floor(k / (w + 1))]);
        const outs = next.get(k)!;
        const n = outs.pop()!;
        if (!outs.length) next.delete(k);
        k = n;
      } while (k !== start && next.has(k));
      loop.push(loop[0]);
      if (loop.length > 4) loops.push(loop);
    }
  }
  return loops;
}

/** Simplify a closed loop: split it at the point farthest from its start, simplify both halves. */
function simplifyLoop(loop: number[][], tolerance: number): number[][] {
  const [sx, sy] = loop[0];
  let far = 0;
  loop.forEach(([x, y], i) => {
    if (Math.hypot(x - sx, y - sy) > Math.hypot(loop[far][0] - sx, loop[far][1] - sy)) far = i;
  });
  return [...simplify(loop.slice(0, far + 1), tolerance).slice(0, -1), ...simplify(loop.slice(far), tolerance)];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

async function drawIcon(renderer: THREE.WebGLRenderer, project: Project) {
  const robot = project.robot!;
  const parts = await finalParts(robot, CAD_FILES); // first: building the model sets the story anchors (e.g. ALFRED's page)
  const story = await buildStory(robot, CAD_FILES);
  const pieces: ModelParts[] = [...parts, ...(story ? storyKeyFrame(story) : [])];
  const turn = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(robot.rotation ?? 0));
  const solidsOf = (p: ModelParts) => p.solids.map((g) => plain(g).applyMatrix4(turn));
  const all = mergeGeometries(pieces.flatMap(solidsOf));

  // Isometric camera fitted tightly around the model's vertices.
  const toCamera = new THREE.Vector3().setFromSphericalCoords(1, ISO_POLAR, ISO_AZIMUTH);
  all.computeBoundingSphere();
  const { center, radius } = all.boundingSphere!;
  const camera = new THREE.OrthographicCamera();
  camera.position.copy(center).addScaledVector(toCamera, radius * 4);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const view = new THREE.Box3();
  const p = new THREE.Vector3();
  const positions = all.getAttribute('position');
  for (let i = 0; i < positions.count; i++) view.expandByPoint(p.fromBufferAttribute(positions, i).applyMatrix4(camera.matrixWorldInverse));
  const size = view.getSize(new THREE.Vector3());
  const pad = Math.max(size.x, size.y) * MARGIN;
  Object.assign(camera, { left: view.min.x - pad, right: view.max.x + pad, top: view.max.y + pad, bottom: view.min.y - pad });
  Object.assign(camera, { near: -view.max.z - radius, far: -view.min.z + radius });
  camera.updateProjectionMatrix();
  const viewH = Math.round((VIEW_W * (camera.top - camera.bottom)) / (camera.right - camera.left));
  const W = VIEW_W * SUPER;
  const H = viewH * SUPER;

  // Distance from the camera to the nearest surface, per pixel (alpha 0 where nothing is drawn).
  const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
  const depthScene = new THREE.Scene();
  depthScene.add(new THREE.Mesh(all, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'varying float vDist; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying float vDist; void main() { gl_FragColor = vec4(vDist, 0.0, 0.0, 1.0); }',
  })));
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(depthScene, camera);
  const buffer = new Float32Array(W * H * 4);
  renderer.readRenderTargetPixels(target, 0, 0, W, H, buffer);
  renderer.setRenderTarget(null);
  target.dispose();
  // readPixels rows run bottom-up; pixel (x, y) here is top-down like the SVG.
  const at = (x: number, y: number) => (H - 1 - y) * W + x;
  const covered = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && buffer[at(x, y) * 4 + 3] > 0.5;
  const nearestFar = (x: number, y: number) => {
    let far = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!covered(x + dx, y + dy)) return Infinity; // next to empty space: nothing in front
        far = Math.max(far, buffer[at(x + dx, y + dy) * 4]);
      }
    }
    return far;
  };

  // Screen position (pixels) and camera distance of a world point.
  const toScreen = (v: THREE.Vector3) => {
    const mv = v.clone().applyMatrix4(camera.matrixWorldInverse);
    const ndc = v.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * W, y: ((1 - ndc.y) / 2) * H, d: -mv.z };
  };

  /** Visible stretches of a segment, as SVG path commands in VIEW_W units. */
  const visible = (segs: Seg[]) => {
    let d = '';
    for (const [a, b] of segs) {
      const pa = toScreen(a);
      const pb = toScreen(b);
      const steps = Math.max(1, Math.ceil(Math.hypot(pb.x - pa.x, pb.y - pa.y)));
      let runStart = -1;
      const flush = (end: number) => {
        if (runStart < 0) return;
        const t0 = runStart / steps;
        const t1 = end / steps;
        if ((t1 - t0) * steps >= 1.5) {
          const x = (t: number) => r1((pa.x + (pb.x - pa.x) * t) / SUPER);
          const y = (t: number) => r1((pa.y + (pb.y - pa.y) * t) / SUPER);
          d += `M${x(t0)} ${y(t0)}L${x(t1)} ${y(t1)}`;
        }
        runStart = -1;
      };
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.round(pa.x + (pb.x - pa.x) * t - 0.5);
        const y = Math.round(pa.y + (pb.y - pa.y) * t - 0.5);
        const depth = pa.d + (pb.d - pa.d) * t;
        const shown = depth <= nearestFar(x, y) + DEPTH_EPS;
        if (shown && runStart < 0) runStart = i;
        if (!shown) flush(i);
      }
      flush(steps);
    }
    return d;
  };

  const creases: Seg[] = [];
  const outline: Seg[] = [];
  for (const piece of pieces) {
    const geoms = solidsOf(piece);
    for (const g of geoms) creases.push(...toSegs(new THREE.EdgesGeometry(g, piece.crease ?? 30).attributes.position.array));
    creases.push(...toSegs(piece.wires).map(([a, b]): Seg => [a.applyMatrix4(turn), b.applyMatrix4(turn)]));
    if (geoms.length) outline.push(...silhouettes(mergeGeometries(geoms), toCamera));
  }

  const fill = coverageLoops(covered, W, H)
    .map((loop) => simplifyLoop(loop, 0.6).map(([x, y]) => `${r1(x / SUPER)} ${r1(y / SUPER)}`))
    .map((pts) => `M${pts.join('L')}Z`)
    .join('');
  const name = `${project.id}-${NAMES[project.id] ?? robot.shape ?? 'model'}`;
  const out = [];
  for (const theme of THEMES) {
    const draw = (bold = 1) => [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${viewH}" width="${VIEW_W}" height="${viewH}">`,
      `<title>${project.name.split(':')[0]}</title>`,
      `<path fill="${theme.fill}" fill-rule="evenodd" d="${fill}"/>`,
      `<g fill="none" stroke="${theme.ink}" stroke-linecap="round" stroke-linejoin="round">`,
      `<path stroke-width="${LINE * bold}" d="${visible(creases)}"/>`,
      `<path stroke-width="${OUTLINE * bold}" d="${visible(outline)}"/>`,
      '</g></svg>',
    ].join('\n');
    const svg = draw();
    const decode = async (src: string) => {
      const img = new Image();
      img.src = `data:image/svg+xml;base64,${btoa(src)}`;
      await img.decode();
      return img;
    };

    const pngs: Record<number, string> = {};
    const img = await decode(svg);
    const chipImg = theme.dir === 'dark/' ? await decode(draw(CHIP_BOLD)) : img;
    for (const width of PNG_WIDTHS) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((viewH * width) / VIEW_W);
      canvas.getContext('2d')!.drawImage(width === 128 ? chipImg : img, 0, 0, canvas.width, canvas.height);
      pngs[width] = canvas.toDataURL('image/png');
    }
    out.push({ name: theme.dir + name, svg, pngs });
  }
  return out;
}

const status = window as unknown as { __icons?: unknown; __error?: string; __started?: boolean };
status.__started = true;
try {
  const renderer = new THREE.WebGLRenderer();
  const icons = [];
  for (const project of (projectsData as Project[]).filter((p) => p.robot)) icons.push(...(await drawIcon(renderer, project)));
  status.__icons = icons;
} catch (err) {
  status.__error = String((err as Error).stack ?? err);
}
