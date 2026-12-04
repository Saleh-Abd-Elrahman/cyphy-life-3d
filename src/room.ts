import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// Simplified lab, traced from the PolyCAM scan (open edit mode in `npm run dev` to see it overlaid).
// Metres, y up, floor at y = 0, walls along x and z (the scan is rotated to match: `npm run scan`).
// A box is [x0, z0, x1, z1, height, y0 = 0]: the footprint's corners, then how tall and how high it starts.
export type Box = [number, number, number, number, number, number?];

export type Style = {
  paper: number; // solid faces
  side: number; // slab sides
  ink: number; // edges
  tape: number; // floor markings
  linewidth: number; // device pixels
};

export const ROOM = { x0: -7.75, x1: 1.35, z0: -8.1, z1: 2.2 };
const WALL_H = 1.1; // walls are cut at this height so the room can be seen into
const T = 0.15; // wall thickness
const DOOR_X = 0.2; // the opening to the corridor runs from here to the glass wall
const SLAB = { margin: 0.6, depth: 0.7 }; // diorama base under the floor
const { x0, x1, z0, z1 } = ROOM;

export const walls: Box[] = [
  [x0 - T, z0 - T, x1 + T, z0, WALL_H], // back
  [x0 - T, z0, x0, z1 + T, WALL_H], // left
  [x0, z1, DOOR_X, z1 + T, WALL_H], // front, up to the door
];

// Glass wall on the right: sill, top rail and posts.
export const glass: Box[] = [
  [x1, z0, x1 + T, z1, 0.1],
  [x1, z0, x1 + T, z1, 0.06, WALL_H - 0.06],
];
for (let i = 0; i <= 7; i++) {
  const z = z0 + ((z1 - z0 - 0.08) * i) / 7;
  glass.push([x1 + 0.03, z, x1 + T - 0.03, z + 0.08, WALL_H]);
}

const furniture: Box[] = [
  [0.85, z0 + 0.1, 1.25, z1 - 0.3, 0.8], // long shelf along the glass wall
];

// White cube shelving along the left wall (RODEO's side), from lab photos: two rows of open cubes,
// some holding grey fabric bins. Cube size and length are estimates; it stops short of RODEO's station.
export const CUBES = { x0, depth: 0.4, z0: -7.6, z1: -2.2, cube: 0.36, kick: 0.04, t: 0.02 };
export const CUBES_TOP = CUBES.kick + 2 * CUBES.cube + CUBES.t; // height of the shelf's top
{
  const { depth, z0: a, z1: b, cube, kick, t } = CUBES;
  const xb = x0 + depth;
  const n = Math.round((b - a) / cube);
  const pitch = (b - a) / n;
  furniture.push([x0, a, xb, b, kick]); // plinth
  for (let r = 0; r <= 2; r++) furniture.push([x0, a, xb, b, t, kick + r * cube]); // boards
  for (let i = 0; i <= n; i++) {
    const z = a + i * pitch;
    furniture.push([x0, Math.max(a, z - t / 2), xb, Math.min(b, z + t / 2), 2 * cube, kick]); // dividers
  }
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < 2; r++) {
      if ((i + r) % 3 === 2) continue; // some cubes open
      const za = a + i * pitch + 0.03;
      furniture.push([x0 + 0.04, za, xb - 0.02, za + pitch - 0.06, cube - 0.08, kick + t + r * cube]); // bin
    }
  }
}

// Tape on the floor around the OptiTrack tracked area: 4.5 × 7.65 m, centred in the room.
export const ARENA = { x0: -5.45, x1: -0.95, z0: -6.775, z1: 0.875 };

export function boxGeometry([a, b, c, d, h, y = 0]: Box): THREE.BufferGeometry {
  return new THREE.BoxGeometry(c - a, h, d - b).translate((a + c) / 2, y + h / 2, (b + d) / 2);
}

/**
 * Solids drawn as clean edges: faces in a flat colour hide what is behind them, and edges sharper
 * than 30° are drawn on top. Used for the room, the robots and CAD models alike. With `outline`,
 * curved surfaces (cylinders, CAD parts) also get their silhouette, which crease edges alone miss.
 */
export function drawSolids(geometries: THREE.BufferGeometry[], style: Style, outline = false, wires: number[] = [], crease = 30) {
  const group = new THREE.Group();
  // A piece can be wires only (a story's rays and scan lines).
  const merged = geometries.length ? mergeGeometries(geometries.map(plain)) : new THREE.BufferGeometry();
  const faces = new THREE.Mesh(
    merged,
    new THREE.MeshBasicMaterial({ color: style.paper, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
  );
  const edges = geometries.flatMap((g) => [...new THREE.EdgesGeometry(g, crease).attributes.position.array]);
  const lines = drawLines([...edges, ...wires], style.ink, style.linewidth);
  group.add(faces, lines);
  const hull = outline && geometries.length ? silhouette(merged, style.ink, style.linewidth) : null;
  if (hull) group.add(hull);
  return { group, faces, lines, hull };
}

/**
 * Inverted hull: back faces pushed outwards by a fixed number of pixels, drawn in ink, so every
 * outline shows whatever the shape. Smooth normals keep the pushed hull free of cracks.
 */
function silhouette(geometry: THREE.BufferGeometry, color: number, widthPx: number) {
  const smooth = mergeVertices(geometry.clone(), 1e-4);
  smooth.computeVertexNormals();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      color: { value: new THREE.Color(color) },
      width: { value: widthPx },
      opacity: { value: 1 },
      resolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      uniform float width;
      uniform vec2 resolution;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec2 dir = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy * resolution;
        if (length(dir) > 1e-6) clip.xy += normalize(dir) * width * 2.0 / resolution * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float opacity;
      void main() {
        gl_FragColor = vec4(color, opacity);
        #include <colorspace_fragment>
      }`,
  });
  const hull = new THREE.Mesh(smooth, material);
  hull.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(material.uniforms.resolution.value);
  return hull;
}

/** Position-only, non-indexed copy so pieces from different sources merge. */
function plain(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', (g.index ? g.toNonIndexed() : g).getAttribute('position').clone());
  return out;
}

export function drawLines(positions: number[], color: number, width: number) {
  const geometry = new LineSegmentsGeometry().setPositions(positions);
  return new LineSegments2(geometry, new LineMaterial({ color, linewidth: width }));
}

/** The static lab: slab, walls, furniture and floor tape. */
export function buildRoom(style: Style) {
  const group = new THREE.Group();

  const m = SLAB.margin;
  const slabGeometry = new THREE.BoxGeometry(x1 - x0 + 2 * m, SLAB.depth, z1 - z0 + 2 * m)
    .translate((x0 + x1) / 2, -SLAB.depth / 2, (z0 + z1) / 2);
  const side = new THREE.MeshBasicMaterial({ color: style.side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const top = side.clone();
  top.color.set(style.paper);
  const slab = new THREE.Mesh(slabGeometry, [side, side, top, side, side, side]); // box groups: +x -x +y -y +z -z
  slab.name = 'slab';
  group.add(slab, drawLines([...new THREE.EdgesGeometry(slabGeometry).attributes.position.array], style.ink, style.linewidth));

  const solids = drawSolids([...walls, ...glass, ...furniture].map(boxGeometry), style);
  solids.faces.name = 'room-faces';
  group.add(solids.group);

  const y = 0.002;
  const { x0: a, x1: b, z0: c, z1: d } = ARENA;
  group.add(drawLines([a, y, c, b, y, c, b, y, c, b, y, d, b, y, d, a, y, d, a, y, d, a, y, c], style.tape, style.linewidth));
  return group;
}
