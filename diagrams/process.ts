// Process figures (npm run diagrams): once-process and rodeo-process. A redraw of a friend's two figures in
// his style (muted pastel fills, darker outlines of the same hue, a colour legend by role) with our own
// models: the setups, robots and props come from the site's scene code (src/models.ts, src/stories.ts),
// posed by the stories themselves at each step. Each figure (88 mm wide, at most 50 mm tall): a main view and
// numbered step panels, one per step, each posed at that step, under it (ONCE) or beside it (RODEO).
//
// Lines are vector (hidden lines removed by render.ts panel()); the pastel fills under them are rendered
// with WebGL and embedded as a 600 dpi image (ponytail: raster fills, vector lines; vectorise the fills if a
// journal asks for pure vector).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAD_FILES, finalParts } from '../src/robots';
import { buildStory, type Story } from '../src/stories';
import { ONCE, RODEO } from '../src/models';
import { CAN, esc, fit, oncePart, panel, plain, projects, r1, sized, stationPart, toPng, type Cat, type Item, type Look } from './render.ts'; // with .ts: './render' resolves to render.mjs

type V3 = THREE.Vector3;
type G = THREE.BufferGeometry;
type P2 = [number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// Sheet units: MM per millimetre (0.1 mm), PT per point.
const MM = 10;
const PT = (MM * 25.4) / 72;
// Journal single column: at most 88 × 50 mm; text at least 6 pt (5 pt for small labels).
const FIG_MM = 88;
const FIG_H_MM = 49.8; // 50 less Chrome's PDF page rounding (to whole CSS px)
const SHEET_W = FIG_MM * MM;
const MARGIN = 0.4 * MM;
const GAP = 0.8 * MM; // between step panels
const BLOCK = 1.0 * MM; // between main view, steps and legend
const FONT = 'Helvetica, Arial, sans-serif';
const TXT = 6 * PT; // captions, labels, legend
const SUP = 2.4; // depth sampling, px per unit (~600 dpi)
const FILL_PX = 2.4; // fill image, px per unit (~600 dpi)
const DPI = 600;

// His palette: a pastel fill and a darker outline of the same hue per role; neutral for furniture and props.
const FILL: Partial<Record<Cat, string>> = {
  robot: '#efcdd0', sensor: '#c9e4df', display: '#dcd5ee', compute: '#efe0bd', smart: '#d6e8c4',
  equipment: '#f7f7f5', truss: '#f1f1f1', room: '#f4f4f4',
};
const INK: Record<Cat, string> = {
  robot: '#b4535e', sensor: '#2f7d74', display: '#6a5aa6', compute: '#a07c2c', smart: '#5c8f3d',
  equipment: '#7a7a7a', truss: '#9a9a9a', room: '#b5b5b5', grid: '#d9d9d9', camera: '#2f7d74', led: '#7a7a7a',
};
const TEXT = '#333333';
const LEGENDS = {
  once: [['robot', 'Robot'], ['sensor', 'Laboratory sensors'], ['display', 'Displays'], ['compute', 'Compute']],
  rodeo: [['robot', 'Robots'], ['sensor', 'Laboratory sensors'], ['display', 'Displays'], ['smart', 'Smart environment']],
} as Record<string, [Cat, string][]>;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// ---------------------------------------------------------------------------------------------------
// Geometry helpers and the built props (not in the site's scene).

const box = (w: number, h: number, d: number, x = 0, y0 = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);
const rod = (a: V3, b: V3, r: number, seg = 10) => {
  const d = b.clone().sub(a);
  const m = a.clone().add(b).multiplyScalar(0.5);
  return new THREE.CylinderGeometry(r, r, d.length(), seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(m.x, m.y, m.z);
};
const polyline = (pts: V3[]) => pts.slice(1).flatMap((p, i) => [...pts[i].toArray(), ...p.toArray()]);
const circle = (c: V3, r: number, u: V3, v: V3, n = 20) =>
  polyline(Array.from({ length: n + 1 }, (_, i) => c.clone().addScaledVector(u, r * Math.cos((i / n) * 2 * Math.PI)).addScaledVector(v, r * Math.sin((i / n) * 2 * Math.PI))));
const item = (cat: Cat, solids: G[], wires: number[] = [], crease = 30): Item => ({ cat, solids: solids.map((g) => plain(g)), wires, crease, outline: true });
/** Turn about y by `a` and move to (x, 0, z). */
const place = (g: G, a: number, x: number, z: number) => g.rotateY(a).translate(x, 0, z);
const placeWires = (w: number[], a: number, x: number, z: number) => {
  const M = new THREE.Matrix4().makeTranslation(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(a));
  const p = V(0, 0, 0);
  const out = w.slice();
  for (let i = 0; i < out.length; i += 3) p.fromArray(out, i).applyMatrix4(M).toArray(out, i);
  return out;
};

/** A floor-standing GPU server: a cabinet with a door frame, two drive bays and four fans on its front (+z). */
function gpuServer(x: number, z: number, a: number): Item {
  const [W, H, D] = [0.5, 0.62, 0.58];
  const f = D / 2 + 0.002;
  const w: number[] = [];
  const rect = (x0: number, y0: number, x1: number, y1: number) => polyline([V(x0, y0, f), V(x1, y0, f), V(x1, y1, f), V(x0, y1, f), V(x0, y0, f)]);
  w.push(...rect(-W / 2 + 0.03, 0.04, W / 2 - 0.03, H - 0.03)); // door frame
  for (const y of [0.47, 0.53]) w.push(...rect(-0.17, y, 0.17, y + 0.045)); // drive bays
  for (const [cx, cy] of [[-0.1, 0.3], [0.1, 0.3], [-0.1, 0.13], [0.1, 0.13]]) {
    w.push(...circle(V(cx, cy, f), 0.07, V(1, 0, 0), V(0, 1, 0)), ...circle(V(cx, cy, f), 0.035, V(1, 0, 0), V(0, 1, 0), 14));
    w.push(...rect(cx - 0.085, cy - 0.085, cx + 0.085, cy + 0.085));
  }
  return item('compute', [place(box(W, H, D), a, x, z)], placeWires(w, a, x, z));
}

/** A desk monitor facing +z turned by `a`, its screen's four front corners (for drawing what it shows). */
function monitor(x: number, y: number, z: number, a: number, w: number, h: number) {
  const s = [box(w, h, 0.025, 0, 0.1, 0), box(0.05, 0.1, 0.03, 0, 0, -0.02), box(0.2, 0.012, 0.15, 0, 0, -0.01)];
  const M = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(a));
  const f = 0.0126;
  const corners = [V(-w / 2 + 0.015, 0.1 + h - 0.015, f), V(w / 2 - 0.015, 0.1 + h - 0.015, f), V(-w / 2 + 0.015, 0.115, f)].map((p) => p.applyMatrix4(M)); // top left, top right, bottom left
  return { item: item('display', s.map((g) => g.applyMatrix4(M))), corners };
}

// ---------------------------------------------------------------------------------------------------
// The setups' own parts, classified by role, and the story's moving parts at a time.

/** Where a part goes in the figure: a transform, null to drop it, undefined to leave it in place. */
type Place = (c: V3, cat: Cat, a: V3, b: V3) => THREE.Matrix4 | null | undefined;

async function staticItems(id: 'once' | 'rodeo', classify: (c: V3, top: number, g?: G) => Cat | null, place: Place = () => undefined): Promise<Item[]> {
  const project = projects.find((p) => p.id === id)!;
  const parts = await finalParts(project.robot!, CAD_FILES);
  const out: Item[] = [];
  for (const part of parts) {
    const byCat = new Map<Cat, { solids: G[]; wires: number[] }>();
    const of = (c: Cat) => byCat.get(c) ?? byCat.set(c, { solids: [], wires: [] }).get(c)!;
    for (const g of part.solids) {
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(V(0, 0, 0));
      const cat = classify(c, g.boundingBox!.max.y, g);
      const M = cat && place(c, cat, g.boundingBox!.min, g.boundingBox!.max);
      if (cat && M !== null) of(cat).solids.push(M ? plain(g).applyMatrix4(M) : plain(g));
    }
    for (let i = 0; i + 5 < part.wires.length; i += 6) {
      const a = V(0, 0, 0).fromArray(part.wires, i);
      const b = V(0, 0, 0).fromArray(part.wires, i + 3);
      if (id === 'rodeo' && (Math.min(a.z, b.z) < -0.42 || Math.max(a.y, b.y) < 0.05)) continue; // cables up the (undrawn) wall, coils on the floor
      const c = a.clone().add(b).multiplyScalar(0.5);
      const cat = classify(c, Math.max(a.y, b.y));
      const M = cat && place(c, cat, a, b);
      if (cat && M !== null) of(cat).wires.push(...(M ? [a.applyMatrix4(M), b.applyMatrix4(M)] : [a, b]).flatMap((p) => p.toArray()));
    }
    for (const [cat, { solids, wires }] of byCat) out.push({ cat, solids, wires, crease: part.crease ?? 30, outline: true });
  }
  return out;
}

// ONCE is rearranged for the figure (the site's setup is unchanged): the whole cell (arm, microwave, tray and
// its tape, mini PC) moves right by CELL so the microwave stands at the desk's right end; the desk stays.
const CELL = V(0.4, 0, 0);
const ONCE_AT = {
  d415: V(-0.55, 0, 0.3), // depth camera's tripod, left of the arm's base plate (was -0.7, 0.32)
  miniPc: V(-0.35, 0, -0.3), // behind the arm (was -0.68, -0.32)
  box: V(0.6, 0, 0.3), // control box, in front of the microwave (was 0.55, 0.25)
};
const by = (d: V3) => new THREE.Matrix4().makeTranslation(d.x, d.y, d.z);
const onceStatic = () => staticItems('once', (c, top, g) => {
  if (g && sized(g, [[0.12, 0.12, 0.05]])) return 'compute'; // mini PC
  if (Math.hypot(c.x + 0.7, c.z - 0.32) < 0.1 && c.y > ONCE.top + 0.01) return 'sensor'; // depth camera (D415) on its tripod
  const o = oncePart(c, top);
  return o === 'arm' ? 'robot' : o === 'controlbox' ? 'smart' : o ? 'equipment' : null; // 'smart' marks the control box here only
}, (c, cat, a, b) => {
  const top = ONCE.top;
  if (Math.min(a.y, b.y) < top - 0.005 && !(Math.abs(c.x) <= 0.8 && Math.abs(c.z) <= 0.4 && Math.max(a.y, b.y) <= top + 0.001)) return null; // the control box's cable to the floor
  if (cat === 'sensor') return by(ONCE_AT.d415.clone().sub(V(-0.7, 0, 0.32)));
  if (cat === 'compute') return by(ONCE_AT.miniPc.clone().sub(V(-0.68, 0, -0.32)));
  if (cat === 'smart') return by(ONCE_AT.box.clone().sub(V(0.55, 0, 0.25)));
  if (cat === 'equipment' && Math.max(a.y, b.y) <= top + 0.0015 && a.y > top - 0.005) return c.x + CELL.x > 0.78 ? null : by(CELL); // tape (the line across falls off the edge)
  if (cat === 'equipment' && Math.max(a.y, b.y) <= top + 0.001) return undefined; // the desk
  return by(CELL); // arm base, microwave
}).then((items) => items.map((i) => (i.cat === 'smart' ? { ...i, cat: 'equipment' as Cat } : i)));
const rodeoStatic = (binAt: THREE.Matrix4) => staticItems('rodeo', (c, top, g) => {
  if (g && sized(g, [[0.09, 0.09, 0.012]])) return null; // wall sockets
  const o = stationPart(c, top);
  return o === 'charger' || o === 'bin' ? 'smart' : null; // no desk, chair or monitors
}, (c) => (stationPart(c, 0) === 'bin' ? binAt : undefined));

const SIZES = { door: [[0.32, 0.26, 0.025]], dial: [[0.044, 0.044, 0.02]], tray: [[0.18, 0.18, 0.012]] };
const onceRole = (g: G): Cat => (sized(g, SIZES.door) || sized(g, SIZES.dial) || sized(g, SIZES.tray) ? 'equipment' : 'robot');
const rodeoRole = (g: G): Cat => (sized(g, CAN) ? 'equipment' : 'robot');

function storyItems(story: Story, t: number, role: (g: G) => Cat, at?: THREE.Matrix4): Item[] {
  story.update(t);
  story.root.updateMatrixWorld(true);
  const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
  const p = V(0, 0, 0);
  const out: Item[] = [];
  for (const piece of story.pieces) {
    if (piece.color !== undefined || piece.onTop || !shown(piece.node) || !piece.parts.solids.length) continue; // overlays (light, tokens, pulses)
    const M = at ? at.clone().multiply(piece.node.matrixWorld) : piece.node.matrixWorld;
    const wires = piece.parts.wires.slice();
    for (let i = 0; i < wires.length; i += 3) p.fromArray(wires, i).applyMatrix4(M).toArray(wires, i);
    out.push({ cat: role(piece.parts.solids[0]), solids: piece.parts.solids.map((g) => plain(g).applyMatrix4(M)), wires, crease: piece.crease ?? 30, outline: true });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Views.

/** An orthographic camera looking along -dir at `centre`, framing `half` metres either side and the given aspect (w/h). */
function viewAt(dir: V3, centre: V3, half: number, aspect: number) {
  const cam = new THREE.OrthographicCamera(-half, half, half / aspect, -half / aspect, 0.1, 100);
  cam.position.copy(centre).addScaledVector(dir, 30);
  cam.lookAt(centre);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

/** The pastel fills: each role's solids, flat-shaded (tops lighter), as a PNG data URL W × H px. */
function fills(renderer: THREE.WebGLRenderer, items: Item[], camera: THREE.Camera, W: number, H: number) {
  const scene = new THREE.Scene();
  for (const cat of Object.keys(FILL) as Cat[]) {
    const solids = items.filter((i) => i.cat === cat).flatMap((i) => i.solids);
    if (!solids.length) continue;
    scene.add(new THREE.Mesh(mergeGeometries(solids), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      uniforms: { color: { value: new THREE.Vector3(...rgb(FILL[cat]!)) } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: [
        'uniform vec3 color; varying vec3 vW;',
        'void main() {',
        '  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));', // faces the viewer
        '  float side = clamp(dot(n, normalize(vec3(-0.6, 0.3, 0.75))), 0.0, 1.0);',
        '  vec3 c = color * (0.93 + 0.07 * side);',
        '  c = mix(c, vec3(1.0), 0.45 * clamp(n.y, 0.0, 1.0));', // tops lighter
        '  gl_FragColor = vec4(c, 1.0);',
        '}',
      ].join('\n'),
    })));
  }
  const target = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const buf = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(target, 0, 0, W, H, buf);
  renderer.setRenderTarget(null);
  target.dispose();
  scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); // bottom-up rows
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/** One drawing: fills, then the visible lines; and a projector from world points to its units. */
function draw(renderer: THREE.WebGLRenderer, items: Item[], cam: THREE.OrthographicCamera, dir: V3, drawW: number, weights: [number, number], tag: string) {
  const look: Look = {
    ink: INK,
    roomOpacity: 1,
    widths: { room: [0.08 * MM, 0.12 * MM], truss: [0.06 * MM, 0.09 * MM], other: weights.map((w) => w * MM), grid: 0.06 * MM },
  };
  const p = panel(renderer, items, cam, dir, drawW, look, [], tag, SUP);
  const png = fills(renderer, items, cam, Math.round(drawW * FILL_PX), Math.round(p.drawH * FILL_PX));
  const svg = `<image href="${png}" x="0" y="0" width="${r1(drawW)}" height="${r1(p.drawH)}" preserveAspectRatio="none"/>\n${p.groups}`;
  const to = (v: V3): P2 => {
    const n = v.clone().project(cam);
    return [((n.x + 1) / 2) * drawW, ((1 - n.y) / 2) * p.drawH];
  };
  return { svg, drawH: p.drawH, to, problems: p.problems };
}

// ---------------------------------------------------------------------------------------------------
// Marks drawn over the drawings.

const pts = (p: P2[]) => p.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' ');
/** A line through points with an arrowhead at its end. */
function arrow(p: P2[], color: string, width: number, opts: { dash?: string; head?: number } = {}) {
  if (p.length < 2) return '';
  const head = opts.head ?? 3 * width + 0.5 * MM;
  const [ex, ey] = p[p.length - 1];
  // Direction from a point at least a head's length back (sampled paths have tiny last steps).
  let k = p.length - 2;
  while (k > 0 && Math.hypot(ex - p[k][0], ey - p[k][1]) < head) k--;
  const a = Math.atan2(ey - p[k][1], ex - p[k][0]);
  const back = (s: number, t: number): P2 => [ex - head * Math.cos(a + t) * s, ey - head * Math.sin(a + t) * s];
  // The line stops inside the head.
  const line = p.slice(0, -1).concat([[ex - 0.6 * head * Math.cos(a), ey - 0.6 * head * Math.sin(a)]]);
  return `<polyline points="${pts(line)}" fill="none" stroke="${color}" stroke-width="${r1(width)}" stroke-linecap="round" stroke-linejoin="round"${opts.dash ? ` stroke-dasharray="${opts.dash}"` : ''}/>`
    + `<polygon points="${pts([[ex, ey], back(1, 0.42), back(0.72, 0), back(1, -0.42)])}" fill="${color}"/>`;
}
/** Arrowheads along a path every `every` units (for a dotted route). */
function heads(p: P2[], color: string, size: number, every: number, offset: number) {
  let out = '';
  let run = 0;
  let next = offset;
  for (let i = 1; i < p.length; i++) {
    const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    while (run + seg >= next) {
      const f = (next - run) / seg;
      const x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f;
      const y = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f;
      const a = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]);
      const q = (s: number, t: number): P2 => [x - size * Math.cos(a + t) * s + size * 0.5 * Math.cos(a), y - size * Math.sin(a + t) * s + size * 0.5 * Math.sin(a)];
      out += `<polygon points="${pts([q(0, 0), q(1, 0.45), q(0.7, 0), q(1, -0.45)])}" fill="${color}"/>`;
      next += every;
    }
    run += seg;
  }
  return out;
}
/** A circular arrow round (cx, cy), from angle a0 to a1 (radians, screen: y down), with its head at a1. */
function arcArrow(cx: number, cy: number, r: number, a0: number, a1: number, color: string, width: number) {
  const n = 24;
  return arrow(Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as P2;
  }), color, width);
}

type MarkStyle = 'filled' | 'open';
/** A step number in a circle: filled (ONCE: white on his orange-brown) or open (RODEO: black on white). */
function marker(n: number, x: number, y: number, r: number, style: MarkStyle, size = TXT) {
  const fill = style === 'filled' ? STEP : '#ffffff';
  const ink = style === 'filled' ? '#ffffff' : TEXT;
  return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${fill}" stroke="${style === 'filled' ? '#ffffff' : TEXT}" stroke-width="${r1(style === 'filled' ? 0.15 * MM : 0.15 * MM)}"/>`
    + `<text x="${r1(x)}" y="${r1(y + 0.36 * size)}" text-anchor="middle" font-size="${r1(size)}" font-weight="bold" fill="${ink}">${n}</text>`;
}
const STEP = '#b65f22'; // his step colour (ONCE markers and arrows)

/** Text with a white halo so it reads over lines. */
function label(text: string, x: number, y: number, color: string, opts: { size?: number; anchor?: string; weight?: string } = {}) {
  const size = opts.size ?? TXT;
  return `<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}" text-anchor="${opts.anchor ?? 'start'}"${opts.weight ? ` font-weight="${opts.weight}"` : ''} fill="${color}" stroke="#ffffff" stroke-width="${r1(0.2 * size)}" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>`;
}

/** A flat (2D) monitor like his: purple frame, white screen, a stand; content drawn by `inner` in the screen rect. */
function flatMonitor(x: number, y: number, w: number, h: number, title: string, inner: (x: number, y: number, w: number, h: number) => string) {
  const c = INK.display;
  const b = 0.7 * MM;
  return [
    `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="${r1(0.4 * MM)}" fill="${FILL.display}" stroke="${c}" stroke-width="${r1(0.2 * MM)}"/>`,
    `<rect x="${r1(x + b)}" y="${r1(y + b)}" width="${r1(w - 2 * b)}" height="${r1(h - 2 * b)}" fill="#ffffff" stroke="${c}" stroke-width="${r1(0.12 * MM)}"/>`,
    `<circle cx="${r1(x + w / 2)}" cy="${r1(y + h - b / 2)}" r="${r1(0.15 * MM)}" fill="${c}"/>`,
    inner(x + b, y + b, w - 2 * b, h - 2 * b),
    title ? label(title, x + w / 2, y - 0.6 * MM, c, { anchor: 'middle' }) : '',
  ].join('\n');
}

/** Content mapped onto a projected screen (top-left, top-right, bottom-left corners): u, v in 0..1. */
const onScreen = (c: P2[]) => (u: number, v: number): P2 => [c[0][0] + u * (c[1][0] - c[0][0]) + v * (c[2][0] - c[0][0]), c[0][1] + u * (c[1][1] - c[0][1]) + v * (c[2][1] - c[0][1])];

/** The colour legend: a swatch (fill and outline) and the role per entry, centred on cx. */
function legend(entries: [Cat, string][], cx: number, y: number) {
  const size = TXT;
  const sw = 1.8 * MM;
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${size}px ${FONT}`;
  const gap = 3 * MM;
  const widths = entries.map(([, t]) => sw + 0.8 * MM + ctx.measureText(t).width);
  let x = cx - (widths.reduce((a, b) => a + b, 0) + gap * (entries.length - 1)) / 2;
  return entries.map(([cat, t], i) => {
    const s = `<rect x="${r1(x)}" y="${r1(y - sw / 2)}" width="${r1(sw)}" height="${r1(sw)}" fill="${FILL[cat]}" stroke="${INK[cat]}" stroke-width="${r1(0.15 * MM)}"/>`
      + `<text x="${r1(x + sw + 0.8 * MM)}" y="${r1(y + 0.36 * size)}" font-size="${r1(size)}" fill="${TEXT}">${esc(t)}</text>`;
    x += widths[i] + gap;
    return s;
  }).join('\n');
}

/** Words of `text` broken into lines no wider than `width`. */
function wrap(text: string, width: number, size: number) {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${size}px ${FONT}`;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

// ---------------------------------------------------------------------------------------------------
// One figure: the main view with its marks, the step panels with theirs, the legend.

type Step = {
  text: string;
  t: number; // story time of the pose
  /** Panel framing (ONCE: all the same), the motion arrow and any extra marks, in panel units. */
  centre: V3;
  half: number;
  marks?: (to: (v: V3) => P2, s: number) => string;
};
type Figure = {
  name: string;
  title: string;
  dir: V3; // towards the viewer
  steps: Step[];
  style: MarkStyle;
  scene: (t: number, main?: boolean) => Item[];
  mainT: number;
  /** Extra room round the fitted main view, metres: [top, right, bottom, left]; its height at most mainMaxH units. */
  mainPad: [number, number, number, number];
  /**
   * 'below': the steps in one row under the main view, which fills the rest of the height. 'right': the main
   * view mainW mm wide on the left, the steps in a grid of `cols` right of it.
   */
  layout: { side: 'below' } | { side: 'right'; mainW: number; cols: number };
  /** Where the fitted content sits in the main view's spare room, 0..1 (left/top to right/bottom). */
  align?: [number, number];
  /** Marks on the main view: the path, arrows and markers, labels, 2D extras. */
  mainMarks: (to: (v: V3) => P2, W: number, H: number) => string;
  legend: [Cat, string][];
  stepAspect: number;
};

async function figure(renderer: THREE.WebGLRenderer, f: Figure) {
  const problems: string[] = [];
  const innerW = SHEET_W - 2 * MARGIN;
  const maxH = FIG_H_MM * MM - 2 * MARGIN;
  const legH = 2 * MM;
  const lineH = 1.1 * TXT;

  // Main view: fitted to everything but the floor and its grid, padded.
  const mainItems = f.scene(f.mainT, true);
  const mainCam = viewAt(f.dir, V(0, 0, 0), 1, 1);
  const fr = fit(mainCam, mainItems.filter((i) => i.cat !== 'room' && i.cat !== 'grid').flatMap((i) => i.solids), 0);
  const [pt, pr, pb, pl] = f.mainPad;
  let [left, right, top, bottom] = [fr.left - pl, fr.right + pr, fr.top + pt, fr.bottom - pb];

  // Step grid size.
  const n = f.steps.length;
  const L = f.layout;
  const cols = L.side === 'below' ? n : L.cols;
  const rows = Math.ceil(n / cols);
  const mainW = L.side === 'below' ? innerW : L.mainW * MM;
  const gridX = L.side === 'below' ? MARGIN : MARGIN + mainW + BLOCK;
  const pw = (MARGIN + innerW - gridX - GAP * (cols - 1)) / cols;
  const ph = pw / f.stepAspect;
  const capLines = Math.max(...f.steps.map((s) => wrap(s.text, pw, TXT).length));
  const capTop = 0.4 * MM + 0.75 * TXT; // first caption baseline under the panel
  const cellH = ph + capTop + (capLines - 1) * lineH + 0.25 * TXT;
  const gridH = rows * cellH + (rows - 1) * GAP;
  const mainH = L.side === 'below' ? maxH - gridH - legH - 2 * BLOCK : Math.min(maxH - legH - BLOCK, Math.max(gridH, (mainW * (top - bottom)) / (right - left)));

  // Widen or heighten the frame to the main view's aspect, the content placed by `align`.
  const [ax, ay] = f.align ?? [0.5, 0.5];
  const A = mainW / mainH;
  if ((right - left) / (top - bottom) < A) {
    const extra = (top - bottom) * A - (right - left);
    [left, right] = [left - extra * ax, right + extra * (1 - ax)];
  } else {
    const extra = (right - left) / A - (top - bottom);
    [top, bottom] = [top + extra * ay, bottom - extra * (1 - ay)];
  }
  Object.assign(mainCam, { left, right, top, bottom });
  mainCam.updateProjectionMatrix();
  const main = draw(renderer, mainItems, mainCam, f.dir, mainW, [0.09, 0.17], `${f.name} main`);
  problems.push(...main.problems);
  const out: string[] = [];
  out.push(`<g transform="translate(${r1(MARGIN)} ${r1(MARGIN)})"><clipPath id="${f.name}-main"><rect width="${r1(mainW)}" height="${r1(main.drawH)}"/></clipPath><g clip-path="url(#${f.name}-main)">`, main.svg);
  out.push(`<g font-family="${FONT}">`, f.mainMarks(main.to, mainW, main.drawH), '</g></g></g>');

  // Step panels, each framed and numbered, its caption under it.
  const gridY = L.side === 'below' ? MARGIN + main.drawH + BLOCK : MARGIN + Math.max(0, (main.drawH - gridH) / 2);
  for (const [i, s] of f.steps.entries()) {
    const cam = viewAt(f.dir, s.centre, s.half, f.stepAspect);
    const d = draw(renderer, f.scene(s.t), cam, f.dir, pw, [0.08, 0.14], `${f.name} step ${i + 1}`);
    problems.push(...d.problems);
    const x = gridX + (i % cols) * (pw + GAP);
    const y = gridY + Math.floor(i / cols) * (cellH + GAP);
    const lines = wrap(s.text, pw, TXT);
    out.push(
      `<g transform="translate(${r1(x)} ${r1(y)})" font-family="${FONT}">`,
      `<clipPath id="${f.name}-s${i}"><rect width="${r1(pw)}" height="${r1(d.drawH)}"/></clipPath>`,
      `<g clip-path="url(#${f.name}-s${i})">`, d.svg, s.marks?.(d.to, pw / (2 * s.half)) ?? '', '</g>',
      `<rect width="${r1(pw)}" height="${r1(d.drawH)}" rx="${r1(0.5 * MM)}" fill="none" stroke="#b0b0b0" stroke-width="${r1(0.12 * MM)}"/>`,
      marker(i + 1, 1.5 * MM, 1.5 * MM, 1.15 * MM, f.style),
      lines.map((l, k) => `<text x="${r1(pw / 2)}" y="${r1(d.drawH + capTop + k * lineH)}" text-anchor="middle" font-size="${r1(TXT)}" fill="${TEXT}">${esc(l)}</text>`).join(''),
      '</g>',
    );
  }
  const legTop = Math.max(MARGIN + main.drawH, gridY + gridH) + BLOCK;
  out.push(`<g font-family="${FONT}">`, legend(f.legend, SHEET_W / 2, legTop + legH / 2), '</g>');
  const totalH = legTop + legH + MARGIN;
  const hMm = totalH / MM;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(SHEET_W)} ${r1(totalH)}" width="${FIG_MM}mm" height="${hMm.toFixed(2)}mm">`,
    `<title>${esc(f.title)}</title>`,
    `<rect width="${r1(SHEET_W)}" height="${r1(totalH)}" fill="#ffffff"/>`,
    ...out,
    '</svg>',
  ].join('\n');
  const png = await toPng(svg, totalH, SHEET_W, Math.round((FIG_MM / 25.4) * DPI));
  return { name: f.name, svg, png, mm: [FIG_MM, hMm], problems };
}

// ---------------------------------------------------------------------------------------------------
// ONCE: the arm cooks the tray in the microwave.

async function onceFigure(renderer: THREE.WebGLRenderer) {
  const project = projects.find((p) => p.id === 'once')!;
  const story = (await buildStory(project.robot!, CAD_FILES))!;
  const top = ONCE.top;
  const fixed = await onceStatic();
  const dir = V(-0.4, 0.62, 1).normalize();
  const face = Math.atan2(dir.x, dir.z); // turn a +z-facing prop towards the viewer
  const SERVER = V(-1.2, 0, 0.05); // on the floor left of the desk
  const server = gpuServer(SERVER.x, SERVER.z, face * 0.6);
  const plots = monitor(-0.6, top, -0.24, face * 0.9, 0.32, 0.22); // the desk's left end, by the arm
  const cell = by(CELL);
  const scene = (t: number) => [...fixed, server, plots.item, ...storyItems(story, t, onceRole, cell)];

  // The steps' times, found in the story by what it does (tray lifted, tray in, door half shut, ...).
  const P = story.period!;
  type S = { t: number; door: number; tray: V3; g: V3 };
  const samples: S[] = [];
  for (let t = 0; t < P; t += 0.01) {
    story.update(t);
    const o = story.root.userData.once;
    samples.push({ t, door: o.door, tray: o.tray.clone(), g: o.g.clone() });
  }
  const find = (from: number, what: string, ok: (s: S) => boolean) => {
    const s = samples.find((x) => x.t >= from && ok(x));
    if (!s) throw new Error(`once-process: no time for "${what}"`);
    return s.t;
  };
  const flat = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.z - b.z);
  const HALF_OPEN = THREE.MathUtils.degToRad(95) / 2;
  const t1 = find(0, 'pick up tray', (s) => s.tray.y >= top + 0.044);
  const t2 = find(t1, 'place in microwave', (s) => flat(s.tray, ONCE.oven) < 0.005);
  const t3 = find(t2, 'close door', (s) => s.door < HALF_OPEN);
  const t4 = find(t3, 'turn timer', (s) => s.g.distanceTo(ONCE.dial) < 0.04) + 0.33; // mid-turn
  const t5 = find(t4 + 1, 'open door', (s) => s.door > HALF_OPEN);
  const t6 = find(t5, 'remove tray', (s) => s.tray.x < ONCE.oven.x - 0.17);
  const t7 = find(t6, 'return to table', (s) => flat(s.tray, ONCE.tray) < 0.005 && s.tray.y < top + 0.005);
  const path = (t0: number, t1_: number, what: 'tray' | 'g', lift = 0) =>
    samples.filter((s) => s.t >= t0 && s.t <= t1_).map((s) => s[what].clone().add(V(0, lift, 0)).add(CELL));
  const trayMid = (v: V3) => v.clone().add(V(0, 0.03, 0)); // the tray's bowl, not its base

  // Per step: the motion as an arrow in panel units (the tray's or the gripper's path, the dial's turn).
  const W = 0.2 * MM;
  const moves:((to: (v: V3) => P2, w: number) => string)[] = [
    (to, w) => arrow(path(t1 - 0.3, t1 + 0.45, 'tray').map(trayMid).map(to), STEP, w),
    (to, w) => arrow(path(t2 - 0.9, t2, 'tray').map(trayMid).map(to), STEP, w),
    (to, w) => arrow(path(t3 - 0.45, t3 + 0.45, 'g').map(to), STEP, w),
    (to, w) => {
      const [cx, cy] = to(ONCE.dial.clone().add(CELL));
      return arcArrow(cx, cy, 1.3 * MM, -2.6, 0.4, STEP, w); // clockwise, as the timer winds up
    },
    (to, w) => arrow(path(t5 - 0.45, t5 + 0.45, 'g').map(to), STEP, w),
    (to, w) => arrow(path(t6 - 0.35, t6 + 0.4, 'tray').map(trayMid).map(to), STEP, w),
    (to, w) => arrow(path(t7 - 0.8, t7, 'tray').map(trayMid).map(to), STEP, w),
  ];
  const centre = V(-0.18, top + 0.26, -0.02).add(CELL);
  const texts = ['Pick up tray', 'Place in microwave', 'Close door', 'Set timer', 'Open door', 'Remove tray', 'Return to table'];
  const times = [t1, t2, t3, t4, t5, t6, t7];
  const steps: Step[] = texts.map((text, i) => ({ text, t: times[i], centre, half: 0.5, marks: (to) => moves[i](to, W) }));

  // Main view: no step marks (the strip carries the steps) and no text; the MQTT link, the screens and the room camera.
  const serverSide = SERVER.clone().add(V(0.2, 0.5, 0.2)); // its right face
  const miniPc = ONCE_AT.miniPc.clone().setY(top + 0.05);
  const mainMarks = (to: (v: V3) => P2, Wd: number, H: number) => {
    const out: string[] = [];
    // MQTT: a dashed arc from the GPU server to the mini PC.
    const [ax, ay] = to(serverSide);
    const [bx, by_] = to(miniPc);
    const mx = (ax + bx) / 2 - 3 * MM;
    const my = Math.min(ay, by_) - 2 * MM;
    out.push(`<path d="M${r1(ax)} ${r1(ay)}Q${r1(mx)} ${r1(my)} ${r1(bx)} ${r1(by_)}" fill="none" stroke="${INK.compute}" stroke-width="${r1(0.18 * MM)}" stroke-dasharray="${r1(0.6 * MM)} ${r1(0.45 * MM)}"/>`);
    // What the plots monitor shows: two curves and a list of steps with ticks.
    const sc = onScreen(plots.corners.map(to));
    const curve = (k: number) => pts(Array.from({ length: 21 }, (_, i) => sc(0.06 + (0.5 * i) / 20, 0.5 + 0.28 * Math.sin(i / 3 + k) * (0.6 + k * 0.3) - 0.1 * k)));
    out.push(`<g fill="none" stroke="${INK.display}" stroke-width="${r1(0.1 * MM)}"><polyline points="${pts([sc(0.06, 0.08), sc(0.06, 0.92), sc(0.58, 0.92)])}"/><polyline points="${curve(0)}"/><polyline points="${curve(1)}"/>`);
    for (let k = 0; k < 4; k++) {
      const v = 0.14 + k * 0.2;
      out.push(`<polyline points="${pts([sc(0.7, v + 0.05), sc(0.94, v + 0.05)])}"/>`);
    }
    out.push('</g>');
    // The two screens and the room camera, flat, either side of the bench as in his figure.
    const sw = 17 * MM;
    const sh = 11 * MM;
    const sy = 0.6 * MM;
    out.push(flatMonitor(0.6 * MM, sy, sw, sh, '', (x, y, w, h) => {
      const q = (u: number, v: number): P2 => [x + u * w, y + v * h];
      return `<g fill="none" stroke="${INK.display}" stroke-width="${r1(0.12 * MM)}"><polyline points="${pts([q(0.05, 0.8), q(0.3, 0.45), q(0.95, 0.45)])}"/>`
        + `<polygon points="${pts([q(0.3, 0.62), q(0.52, 0.62), q(0.6, 0.78), q(0.36, 0.78)])}" fill="${FILL.display}"/>`
        + `<rect x="${r1(q(0.26, 0)[0])}" y="${r1(q(0, 0.54)[1])}" width="${r1(0.38 * w)}" height="${r1(0.3 * h)}" stroke-dasharray="${r1(0.4 * MM)} ${r1(0.25 * MM)}"/>`
        + `<polyline points="${pts([q(0.72, 0.62), q(0.72, 0.3), q(0.88, 0.3), q(0.88, 0.62)])}"/></g>`;
    }));
    out.push(flatMonitor(Wd - sw - 0.6 * MM, sy, sw, sh, '', (x, y, w, h) => {
      const q = (u: number, v: number): P2 => [x + u * w, y + v * h];
      const arm = [q(0.2, 0.85), q(0.25, 0.42), q(0.5, 0.25), q(0.62, 0.4)];
      const plan = [q(0.62, 0.4), q(0.7, 0.3), q(0.8, 0.32), q(0.87, 0.45), q(0.9, 0.62)];
      return `<g stroke="${INK.display}" stroke-width="${r1(0.18 * MM)}" fill="none"><polyline points="${pts(arm)}"/>`
        + `<polyline points="${pts(plan)}" stroke-dasharray="${r1(0.35 * MM)} ${r1(0.3 * MM)}" stroke-width="${r1(0.12 * MM)}"/></g>`
        + [...arm, ...plan.slice(1)].map(([cx, cy], k) => `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(0.4 * MM)}" fill="${k < arm.length ? INK.display : '#ffffff'}" stroke="${INK.display}" stroke-width="${r1(0.12 * MM)}"/>`).join('');
    }));
    out.push(roomCamera(Wd - 0.6 * MM - sw / 2, sy + sh + 2 * MM, 0.5));
    void H;
    return out.join('\n');
  };

  return figure(renderer, {
    name: 'once-process', title: 'ONCE: the robot arm cooks a tray in the microwave, in seven steps',
    dir, steps, style: 'filled', scene, mainT: story.key, mainPad: [0.03, 0.03, 0.02, 0.03], layout: { side: 'below' },
    mainMarks, legend: LEGENDS.once, stepAspect: 1.12,
  });
}

/** His room camera: a small CCTV camera on a wall bracket, drawn flat. */
function roomCamera(cx: number, y: number, k = 1) {
  const c = INK.sensor;
  const f = FILL.sensor;
  const s = 0.15 * MM;
  const u = k * MM;
  return [
    `<g stroke="${c}" stroke-width="${r1(s)}" fill="${f}" stroke-linejoin="round">`,
    `<rect x="${r1(cx - 1.2 * u)}" y="${r1(y)}" width="${r1(2.4 * u)}" height="${r1(4 * u)}"/>`, // bracket
    `<rect x="${r1(cx - 5 * u)}" y="${r1(y + 4 * u)}" width="${r1(10 * u)}" height="${r1(4.5 * u)}" rx="${r1(0.6 * u)}"/>`, // body
    `<rect x="${r1(cx - 3.5 * u)}" y="${r1(y + 8.5 * u)}" width="${r1(7 * u)}" height="${r1(1.6 * u)}"/>`, // lens hood
    `<circle cx="${r1(cx + 2.8 * u)}" cy="${r1(y + 6.25 * u)}" r="${r1(0.8 * u)}" fill="#ffffff"/>`,
    '</g>',
  ].join('\n');
}

// ---------------------------------------------------------------------------------------------------
// RODEO: the Panther picks up an object, has the trash bin sort it, and drives home to charge.

/** A box truss gantry across the back (two towers, one beam), OptiTrack cameras under the beam aimed at the floor. */
function gantry(x0: number, x1: number, z: number, y: number) {
  const S = 0.25;
  const r = 0.02;
  const truss: G[] = [];
  const wires: number[] = [];
  const zig = (a: V3, b: V3, c0: V3, c1: V3) => {
    const n = Math.round(a.distanceTo(b) / S);
    wires.push(...polyline(Array.from({ length: n + 1 }, (_, k) => a.clone().lerp(b, k / n).add(k % 2 ? c1 : c0))));
  };
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // Beam: four chords along x.
  const yc = y + S / 2;
  for (const [sy, sz] of corners) truss.push(rod(V(x0, yc + (sy * S) / 2, z + (sz * S) / 2), V(x1, yc + (sy * S) / 2, z + (sz * S) / 2), r, 8));
  for (let k = 0; k < 4; k++) {
    const [ay, az] = corners[k];
    const [by, bz] = corners[(k + 1) % 4];
    zig(V(x0, yc, z), V(x1, yc, z), V(0, (ay * S) / 2, (az * S) / 2), V(0, (by * S) / 2, (bz * S) / 2));
  }
  // Towers.
  for (const x of [x0, x1]) {
    for (const [sx, sz] of corners) truss.push(rod(V(x + (sx * S) / 2, 0, z + (sz * S) / 2), V(x + (sx * S) / 2, y + S, z + (sz * S) / 2), r, 8));
    truss.push(box(0.5, 0.02, 0.5, x, 0, z));
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx2, bz] = corners[(k + 1) % 4];
      zig(V(x, 0, z), V(x, y + S, z), V((ax * S) / 2, 0, (az * S) / 2), V((bx2 * S) / 2, 0, (bz * S) / 2));
    }
  }
  return { truss, wires };
}

function primeCamera(x: number, y: number, z: number, aim: V3): G[] {
  const head = V(x, y - 0.12, z);
  const d = aim.clone().sub(head).normalize();
  return [
    box(0.04, 0.08, 0.04, x, y - 0.08, z), // clamp
    new THREE.BoxGeometry(0.15, 0.15, 0.1).lookAt(d).translate(head.x, head.y, head.z),
    rod(head.clone().addScaledVector(d, 0.05), head.clone().addScaledVector(d, 0.07), 0.055, 16), // IR ring
  ];
}

async function rodeoFigure(renderer: THREE.WebGLRenderer) {
  const project = projects.find((p) => p.id === 'rodeo')!;
  const story = (await buildStory(project.robot!, CAD_FILES))!;
  const dir = V(0.32, 0.72, 1).normalize();
  const { item: can, slot, charger } = RODEO;

  // The trash bin turned a quarter turn (its openings to the viewer) for the figure, with the robot parked at it:
  // the story's drop pose needs the robot at the bin's room end, so bin and parked robot turn as one, about the
  // robot's spot, which moves from AT_BIN (the story's) to PARK, right of the bin. The site's setup is unchanged.
  story.update(5.0);
  const r0 = story.root.userData.rodeo.robot.matrix as THREE.Matrix4;
  const AT_BIN = V(0, 0, 0).setFromMatrixPosition(r0).setY(0);
  const PARK = V(2.25, 0, 0.3);
  const binAt = by(PARK).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(by(AT_BIN.clone().negate()));
  const PARKED = [4.8, 6.0]; // the story's time at the bin
  const parked = (t: number) => t >= PARKED[0] - 1e-6 && t <= PARKED[1] + 1e-6;
  const fixed = await rodeoStatic(binAt);

  // The lab around the station (built here): a gantry truss with OptiTrack cameras, a projector and a big display
  // hung from it, a room camera on its tower, a projection mat on the floor, the floor with a 0.5 m grid.
  const [GX0, GX1, GZ, GY] = [-2.05, 2.05, -0.8, 2.3];
  const g = gantry(GX0, GX1, GZ, GY);
  const aim = V(0, 0, 1.1);
  const cams = [-1.6, -0.8, 0, 0.8, 1.6].flatMap((x) => primeCamera(x, GY, GZ + 0.05, aim));
  const projector = [box(0.08, 0.1, 0.08, 0.4, GY - 0.1, GZ), box(0.32, 0.11, 0.26, 0.4, GY - 0.22, GZ + 0.02), rod(V(0.4, GY - 0.17, GZ + 0.15), V(0.4, GY - 0.19, GZ + 0.2), 0.04, 16)];
  const scr = { x: -0.25, w: 1.1, h: 0.62, y: 1.32, z: GZ + 0.1 };
  const display = [
    box(scr.w, scr.h, 0.05, scr.x, scr.y, scr.z),
    ...[-0.35, 0.35].map((dx) => rod(V(scr.x + dx, scr.y + scr.h, scr.z), V(scr.x + dx, GY, scr.z), 0.01, 6)),
  ];
  const scrCorners = [V(scr.x - scr.w / 2 + 0.03, scr.y + scr.h - 0.03, scr.z + 0.026), V(scr.x + scr.w / 2 - 0.03, scr.y + scr.h - 0.03, scr.z + 0.026), V(scr.x - scr.w / 2 + 0.03, scr.y + 0.03, scr.z + 0.026)];
  const roomCam = [box(0.1, 0.03, 0.06, GX0 + 0.17, 1.92, GZ + 0.05), new THREE.BoxGeometry(0.08, 0.08, 0.16).lookAt(aim.clone().sub(V(GX0 + 0.25, 1.85, GZ + 0.12)).normalize()).translate(GX0 + 0.26, 1.85, GZ + 0.13)];
  const MAT = { x0: -1.85, x1: 1.75, z0: 0.78, z1: 2.15 };
  const floor = box(5.4, 0.01, 3.6, 0.25, -0.012, 0.75); // to x 2.95: the parked robot stands right of the bin
  const grid: number[] = [];
  for (let x = -2.4; x <= 2.91; x += 0.5) grid.push(x, 0.001, -1.05, x, 0.001, 2.55);
  for (let z = -1.0; z <= 2.51; z += 0.5) grid.push(-2.45, 0.001, z, 2.95, 0.001, z);
  const lab: Item[] = [
    { cat: 'room', solids: [floor], wires: [], crease: 30, outline: false },
    { cat: 'grid', solids: [], wires: grid, crease: 30, outline: false },
    item('display', [box(MAT.x1 - MAT.x0, 0.006, MAT.z1 - MAT.z0, (MAT.x0 + MAT.x1) / 2, 0, (MAT.z0 + MAT.z1) / 2)]),
    { ...item('truss', g.truss, g.wires), outline: true },
    item('sensor', cams),
    item('display', projector),
    item('display', display),
    item('sensor', roomCam),
  ];
  // A table with a monitor under the hanging display, in the middle.
  const TB = { x: scr.x, z: -0.45, w: 1.2, d: 0.6, h: 0.74 };
  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.04, TB.h - 0.03, 0.04, TB.x + sx * (TB.w / 2 - 0.05), 0, TB.z + sz * (TB.d / 2 - 0.05))));
  lab.push(item('equipment', [box(TB.w, 0.03, TB.d, TB.x, TB.h - 0.03, TB.z), ...legs]));
  const desk = monitor(TB.x, TB.h, TB.z - 0.08, Math.atan2(dir.x, dir.z) * 0.5, 0.5, 0.3);
  lab.push(desk.item);
  const scene = (t: number, main = false) => {
    const moving = storyItems(story, t, rodeoRole, parked(t) ? binAt : undefined);
    // The object, drawn twice its size in the main view so it reads at this scale.
    const big = (i: Item) => {
      if (!main || i.cat !== 'equipment') return i;
      const M = by(can).multiply(new THREE.Matrix4().makeScale(2, 2, 2)).multiply(by(can.clone().negate()));
      return { ...i, solids: i.solids.map((g) => g.clone().applyMatrix4(M)), wires: i.wires.slice() };
    };
    return [...lab, ...fixed, ...moving.map(big)];
  };

  // Where the robot and the can are at a time (the story's own state).
  const state = (t: number) => {
    story.update(t);
    story.root.updateMatrixWorld(true);
    const r = story.root.userData.rodeo;
    const can3 = story.pieces.find((p) => sized(p.parts.solids[0], CAN))!.node.position.clone();
    const robot = V(0, 0, 0).setFromMatrixPosition(r.robot.matrix);
    if (parked(t)) [robot, can3].forEach((v) => v.applyMatrix4(binAt));
    return { robot: robot.setY(0.01), can: can3 };
  };
  const route = (t0: number, t1: number, shift = V(0, 0, 0)) => {
    const p: V3[] = [];
    for (let t = t0; t <= t1 + 1e-6; t += 0.05) p.push(state(t).robot.add(shift));
    return p;
  };
  const back = V(-0.16, 0, 0.16); // the drive home is drawn beside the drive out (it runs on the same lane)
  // The webcam under the trash bin's hood (src/models.ts floorItrash, in the station's frame).
  const webcam = V(1.225 - 0.135, 0.352, 0.24 - 0.55).applyMatrix4(binAt);
  const slotAt = slot.clone().applyMatrix4(binAt);
  // The drive to the bin: the story's lane to the bin's old place, on along the lane and in to PARK.
  const lane = state(4.4).robot;
  const toBin = (t0: number) => [...route(t0, 4.4), V(PARK.x, 0.01, lane.z), PARK.clone().setY(0.01)];
  const T = { drive: 1.0, pick: 2.2, toBin: 4.0, scan: 5.15, drop: 5.72, home: 8.6 };
  const scanCone = (to: (v: V3) => P2) => {
    // Widened on screen (the hood camera is nearly in line with the can from here), the can ringed.
    const [cx, cy] = to(state(T.scan).can);
    const [ax, ay] = to(webcam);
    const r = 1.1 * MM;
    const a = Math.atan2(cy - ay, cx - ax);
    const side = (k: number): P2 => [cx + k * r * Math.sin(a), cy - k * r * Math.cos(a)];
    return `<polygon points="${pts([[ax, ay], side(1), side(-1)])}" fill="${INK.smart}" fill-opacity="0.22" stroke="${INK.smart}" stroke-width="${r1(0.1 * MM)}" stroke-linejoin="round"/>`
      + `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="none" stroke="${INK.smart}" stroke-width="${r1(0.15 * MM)}" stroke-dasharray="${r1(0.35 * MM)} ${r1(0.25 * MM)}"/>`;
  };
  const bolt = (x: number, y: number, s: number) =>
    `<polygon points="${pts([[x + 0.2 * s, y - s], [x - 0.35 * s, y + 0.1 * s], [x, y + 0.1 * s], [x - 0.2 * s, y + s], [x + 0.35 * s, y - 0.1 * s], [x, y - 0.1 * s]])}" fill="${INK.smart}" stroke="#ffffff" stroke-width="${r1(0.12 * MM)}"/>`;
  const ROUTE = TEXT;
  const W = 0.2 * MM;
  const routeArrow = (p: V3[], to: (v: V3) => P2, w: number) => arrow(p.map(to), ROUTE, w, { dash: `${r1(0.01 * MM)} ${r1(0.55 * MM)}` });
  const steps: Step[] = [
    { text: 'Drive to object', t: T.drive, centre: V(-1.05, 0.35, 0.9), half: 1.0, marks: (to) => routeArrow(route(0, 1.4), to, W) },
    {
      text: 'Pick up object', t: T.pick, centre: V(-0.9, 0.35, 1.2), half: 0.85,
      marks: (to) => arrow([state(2.2).can, state(2.75).can].map(to), STEP, W),
    },
    { text: 'Drive to trash\u00a0bin', t: T.toBin, centre: V(0.8, 0.3, 0.85), half: 1.5, marks: (to) => routeArrow(toBin(3.6), to, W) },
    { text: 'Scan object', t: T.scan, centre: V(1.85, 0.4, 0.35), half: 0.9, marks: (to) => scanCone(to) },
    {
      text: 'Drop in bin', t: T.drop, centre: V(1.85, 0.4, 0.35), half: 0.9,
      marks: (to) => arrow([state(5.6).can.add(V(0, 0.08, 0)), slotAt.clone().add(V(0, -0.02, 0))].map(to), STEP, W),
    },
    {
      text: 'Drive home, charge', t: T.home, centre: V(-1.0, 0.45, 0.4), half: 1.0,
      marks: (to) => {
        const [x, y] = to(charger.clone().add(V(0, 0.38, 0)));
        return routeArrow(route(6.0, 8.1, back), to, W) + bolt(x, y - 0.8 * MM, 1.3 * MM);
      },
    },
  ];

  const mainMarks = (to: (v: V3) => P2) => {
    const out: string[] = [];
    // One path, one way: dock, object, trash bin (the drive home retraces it; step 6 sits at the charger).
    const path = toBin(0).map(to);
    out.push(routeArrow(toBin(0), to, 0.3 * MM), heads(path, ROUTE, 0.9 * MM, 9 * MM, 5 * MM));
    // Step markers on the path, where each step happens; 4 and 5 side by side at the trash bin, 6 at the charger.
    /** The point halfway along a screen path. */
    const midway = (p: P2[]): P2 => {
      const seg = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
      let left = seg.reduce((a, b) => a + b, 0) / 2;
      for (const [i, d] of seg.entries()) {
        if (left <= d) return [p[i][0] + ((p[i + 1][0] - p[i][0]) * left) / d, p[i][1] + ((p[i + 1][1] - p[i][1]) * left) / d];
        left -= d;
      }
      return p[p.length - 1];
    };
    const [wx, wy] = to(webcam);
    const [sx, sy] = to(slotAt);
    const [cx, cy] = to(charger.clone().setY(0.1));
    const [ox, oy] = to(can.clone().setY(0.03));
    const spots: P2[] = [midway(route(0, 1.4).map(to)), [ox - 2.4 * MM, oy + 0.4 * MM], midway(toBin(3.0).map(to)), [wx, wy - 3.2 * MM], [sx + 0.4 * MM, sy - 3.4 * MM], [cx + 3.6 * MM, cy - 0.6 * MM]];
    spots.forEach(([x, y], i) => out.push(marker(i + 1, x, y, 1.2 * MM, 'open')));
    out.push(bolt(cx + 5.6 * MM, cy - 0.6 * MM, 1.1 * MM));
    // What the big display shows: the floor plan with the route.
    const sc = onScreen(scrCorners.map(to));
    out.push(`<g fill="none" stroke="${INK.display}" stroke-width="${r1(0.1 * MM)}"><polygon points="${pts([sc(0.05, 0.1), sc(0.6, 0.1), sc(0.6, 0.9), sc(0.05, 0.9)])}"/>`
      + `<polyline points="${pts([sc(0.12, 0.25), sc(0.12, 0.6), sc(0.3, 0.75), sc(0.52, 0.75), sc(0.52, 0.3)])}" stroke-dasharray="${r1(0.25 * MM)} ${r1(0.2 * MM)}"/>`
      + [0.15, 0.35, 0.55].map((v) => `<polygon points="${pts([sc(0.68, v), sc(0.95, v), sc(0.95, v + 0.15), sc(0.68, v + 0.15)])}" fill="${FILL.display}"/>`).join('')
      + '</g>');
    return out.join('\n');
  };

  return figure(renderer, {
    name: 'rodeo-process', title: 'RODEO: the mobile robot picks up an object, sorts it in the trash bin and drives home to charge, in six steps',
    dir, steps, style: 'open', scene, mainT: 0, mainPad: [0.02, 0.02, 0.02, 0.02], layout: { side: 'right', mainW: 46, cols: 3 },
    mainMarks, legend: LEGENDS.rodeo, stepAspect: 1.15,
  });
}

export async function drawProcess(renderer: THREE.WebGLRenderer, which: 'once' | 'rodeo') {
  return which === 'once' ? onceFigure(renderer) : rodeoFigure(renderer);
}
