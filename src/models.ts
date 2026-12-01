import * as THREE from 'three';

// Code-built models of the lab's hardware, at real size in metres: base on y = 0, centred on x = z = 0,
// front facing +z. Each is solids (drawn as edges + silhouette) plus `wires`, extra line work for cables,
// rollers and markings that would be noise as geometry. Proportions come from the project images on
// cyphy.life and manufacturer datasheets where known; see CREDITS.md.

import type { RobotShape } from './ui';
import { ARENA } from './room';

/** `crease`: edge angle in degrees; CAD uses a higher one so tessellation facets don't show as dashes. */
export type ModelParts = { solids: THREE.BufferGeometry[]; wires: number[]; crease?: number; cad?: CadSlot[] };

/**
 * An official CAD model mounted in a code-built setup (e.g. ALFRED's arm on its desk). The file is
 * placed as exported (its own origin, not recentred) at `position`, turned `rotation` degrees.
 * `withCad` is drawn alongside it in the same frame (parts the CAD file lacks); `fallback` is drawn
 * instead of both, in the setup's frame, when the file is missing.
 */
export type CadSlot = {
  file: string;
  position: [number, number, number];
  rotation?: number;
  withCad?: ModelParts;
  fallback: ModelParts;
  crease?: number; // edge angle for this file; higher draws only its strong edges (small parts)
};

type V3 = THREE.Vector3;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);

/** Box of size w × h × d standing on y0, centred on (x, z). */
const box = (w: number, h: number, d: number, x = 0, y0 = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);

/** Vertical cylinder standing on y0. */
const cyl = (r: number, h: number, x = 0, y0 = 0, z = 0, seg = 20, rTop = r) =>
  new THREE.CylinderGeometry(rTop, r, h, seg).translate(x, y0 + h / 2, z);

/** Cylinder of radius r centred on c, its axis along `axis`, length len. */
const axle = (c: V3, axis: V3, r: number, len: number, seg = 20) =>
  new THREE.CylinderGeometry(r, r, len, seg)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, axis.clone().normalize()))
    .translate(c.x, c.y, c.z);

/** Box-section link from a to b, w wide and d deep. */
const link = (a: V3, b: V3, w: number, d = w) => {
  const dir = b.clone().sub(a);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  return new THREE.BoxGeometry(w, dir.length(), d)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()))
    .translate(mid.x, mid.y, mid.z);
};

/** Round rod from a to b: smooth enough that only its outline is drawn, not its facets. */
const rod = (a: V3, b: V3, r: number) => axle(a.clone().add(b).multiplyScalar(0.5), b.clone().sub(a), r, a.distanceTo(b), 18);

/** Low-poly ball (tracking markers): reads as a small round dot. */
const ball = (r: number, c: V3) => new THREE.IcosahedronGeometry(r, 0).translate(c.x, c.y, c.z);

/** Dashed line from a to b as line segments. */
export function dashed(a: V3, b: V3, dash = 0.08, gap = 0.06): number[] {
  const len = a.distanceTo(b);
  const out: number[] = [];
  for (let t = 0; t < len; t += dash + gap) out.push(...a.clone().lerp(b, t / len).toArray(), ...a.clone().lerp(b, Math.min(t + dash, len) / len).toArray());
  return out;
}

/** Dashed horizontal arc round (cx, cz) at height y, radius r, from angle a0 to a1 (radians, x towards z). */
export function dashedArc(cx: number, y: number, cz: number, r: number, a0: number, a1: number): number[] {
  const n = Math.max(4, Math.round((Math.abs(a1 - a0) * r) / 0.07));
  const p = (k: number) => {
    const a = a0 + ((a1 - a0) * k) / n;
    return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
  };
  const out: number[] = [];
  for (let i = 0; i < n; i += 2) out.push(...p(i), ...p(Math.min(i + 1, n)));
  return out;
}

/** Polyline as line segments. */
const wire = (points: number[][]) => points.slice(1).flatMap((p, i) => [...points[i], ...p]);

/** Circle drawn as line work on a horizontal surface. */
const circle = (cx: number, y: number, cz: number, r: number, seg = 32) =>
  wire(Array.from({ length: seg + 1 }, (_, i) => [cx + r * Math.cos((i / seg) * 2 * Math.PI), y, cz + r * Math.sin((i / seg) * 2 * Math.PI)]));

/** Rectangle drawn as line work on a horizontal surface. */
const rect = (x0: number, z0: number, x1: number, z1: number, y: number) =>
  wire([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0]]);

/** Table: top, four legs and an apron, like the lab's white tables. */
function table(w: number, d: number, h = 0.74, x = 0, z = 0): THREE.BufferGeometry[] {
  const t = 0.03;
  const leg = 0.04;
  const ix = w / 2 - 0.06;
  const iz = d / 2 - 0.06;
  return [
    box(w, t, d, x, h - t, z),
    box(w - 0.16, 0.06, 0.02, x, h - t - 0.06, z + iz), // aprons
    box(w - 0.16, 0.06, 0.02, x, h - t - 0.06, z - iz),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(leg, h - t, leg, x + sx * ix, 0, z + sz * iz))),
  ];
}

/** Desk on two T-legs (sit-stand desk, as in the ALFRED images). */
function desk(w: number, d: number, h = 0.74): THREE.BufferGeometry[] {
  const parts = [box(w, 0.03, d, 0, h - 0.03, 0)];
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.12);
    parts.push(box(0.07, h - 0.1, 0.07, x, 0.03, 0)); // column
    parts.push(box(0.05, 0.04, d - 0.08, x, h - 0.07, 0)); // top bracket
    parts.push(box(0.07, 0.03, d - 0.05, x, 0, 0)); // foot
  }
  parts.push(box(w - 0.3, 0.05, 0.03, 0, h - 0.1, -d / 2 + 0.12)); // crossbar
  return parts;
}

/**
 * The OptiTrack rig, from lab photos, in room coordinates: a black box truss across the whole lab on
 * four corner towers (a perimeter frame with two inner beams along x and one along z), and 16 Prime
 * IR cameras on the inner beams over the tracked area, aimed at its centre.
 * Returned as small pieces (0.5 m beam lengths, towers, cameras) so the view can fade or cut away
 * the ones in front of a machine (src/truss.ts).
 */
export function optitrackRig(): ModelParts[] {
  const X = [-7.55, 1.15]; // truss footprint: ROOM (src/room.ts), just inside the walls
  const Z = [-7.9, 2.0];
  const C = ARENA; // tracked area (the floor tape); a machine in each corner
  const Y = 2.45; // bottom chords; estimated, the lab ceiling isn't measured
  const S = 0.25; // box-truss section
  const pieces: ModelParts[] = [];
  const zIn = [Z[0] + (Z[1] - Z[0]) / 3, Z[0] + (2 * (Z[1] - Z[0])) / 3];
  const xMid = (X[0] + X[1]) / 2;
  // Beams as [start, end] on the centre line, cut into 0.5 m lengths of whole lacing bays.
  const beams: [V3, V3][] = [
    ...[Z[0], ...zIn, Z[1]].map((z): [V3, V3] => [v(X[0], 0, z), v(X[1], 0, z)]),
    ...[X[0], xMid, X[1]].map((x): [V3, V3] => [v(x, 0, Z[0]), v(x, 0, Z[1])]),
  ];
  for (const [a, b] of beams) {
    const along = b.clone().sub(a).normalize();
    const side = v(-along.z, 0, along.x).multiplyScalar(S / 2);
    const chords = [-1, 1].flatMap((sy) => [-1, 1].map((ss) => v(0, Y + S / 2 + (sy * S) / 2, 0).addScaledVector(side, ss)));
    const bays = Math.round(a.distanceTo(b) / S);
    for (let k0 = 0; k0 < bays; k0 += 2) {
      const k1 = Math.min(k0 + 2, bays);
      const p0 = a.clone().lerp(b, k0 / bays);
      const p1 = a.clone().lerp(b, k1 / bays);
      const solids = chords.map((c) => rod(p0.clone().add(c), p1.clone().add(c), 0.024));
      const wires: number[] = [];
      for (const [i, j] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
        const pts = [];
        for (let k = k0; k <= k1; k++) pts.push(a.clone().lerp(b, k / bays).add(chords[k % 2 ? i : j]).toArray());
        wires.push(...wire(pts)); // zig-zag lacing on the four faces
      }
      pieces.push({ solids, wires });
    }
  }
  // Corner towers: four uprights with lacing, floor to the frame.
  for (const x of X) for (const z of Z) {
    const ups = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => v(x + (sx * S) / 2, 0, z + (sz * S) / 2)));
    const solids = [...ups.map((u) => rod(u, v(u.x, Y + S, u.z), 0.024)), box(0.5, 0.02, 0.5, x, 0, z)];
    const wires: number[] = [];
    const n = Math.round((Y + S) / S);
    for (const [i, j] of [[0, 1], [2, 3], [0, 2], [1, 3]]) {
      wires.push(...wire(Array.from({ length: n + 1 }, (_, k) => {
        const u = ups[k % 2 ? i : j];
        return [u.x, (k / n) * (Y + S), u.z];
      })));
    }
    pieces.push({ solids, wires });
  }
  // Prime cameras (≈ 126 × 126 × 88 mm, IR ring round the lens) under the beams, aimed at the floor.
  const aim = v((C.x0 + C.x1) / 2, 0, (C.z0 + C.z1) / 2);
  const camera = (x: number, z: number) => {
    const head = v(x, Y - 0.1, z);
    const dir = aim.clone().sub(head).normalize();
    pieces.push({
      solids: [
        box(0.03, 0.08, 0.03, x, Y - 0.06, z), // clamp and ball head
        new THREE.BoxGeometry(0.126, 0.126, 0.088).lookAt(dir).translate(head.x, head.y, head.z),
        axle(head.clone().addScaledVector(dir, 0.05), dir, 0.05, 0.012, 20), // IR ring
      ],
      wires: [],
    });
  };
  for (const z of zIn) for (const t of [0.03, 0.25, 0.45, 0.75, 0.97]) camera(C.x0 + t * (C.x1 - C.x0), z);
  for (const t of [0.03, 0.15, 0.4, 0.6, 0.85, 0.97]) camera(xMid, C.z0 + t * (C.z1 - C.z0));
  return pieces;
}

// ---------------------------------------------------------------------------------------------------

/** TIAGo (PAL Robotics), used until the official model loads: round base, lifting torso, 7-DOF arm, head. */
export function tiago(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  s.push(cyl(0.27, 0.06, 0, 0.02, 0, 32)); // base skirt
  s.push(cyl(0.265, 0.2, 0, 0.08, 0, 32)); // base body
  s.push(cyl(0.255, 0.03, 0, 0.28, 0, 32)); // base top
  w.push(...wire(Array.from({ length: 17 }, (_, i) => {
    const a = -0.9 + (i / 16) * 1.8;
    return [0.266 * Math.sin(a), 0.12, 0.266 * Math.cos(a)];
  }))); // laser window
  s.push(box(0.2, 0.08, 0.04, 0, 0.2, -0.24)); // rear handle block
  s.push(box(0.26, 0.55, 0.24, 0, 0.31, -0.03)); // torso
  s.push(box(0.22, 0.12, 0.2, 0, 0.86, -0.03)); // torso lift section
  s.push(box(0.3, 0.06, 0.3, 0, 0.98, -0.02)); // shoulder plate
  // Head: pan-tilt with the RGB-D camera.
  s.push(cyl(0.05, 0.06, 0, 1.04, -0.02, 16));
  s.push(box(0.2, 0.15, 0.18, 0, 1.1, 0.0));
  s.push(box(0.17, 0.035, 0.02, 0, 1.15, 0.095)); // camera bar
  s.push(axle(v(-0.05, 1.167, 0.108), v(0, 0, 1), 0.012, 0.01, 12));
  s.push(axle(v(0.05, 1.167, 0.108), v(0, 0, 1), 0.012, 0.01, 12));
  // Arm on the right side, folded in front (home pose).
  const sh = v(0.18, 0.93, 0.02);
  const el = v(0.24, 0.66, 0.16);
  const wr = v(0.12, 0.62, 0.3);
  s.push(axle(sh, v(1, 0, 0), 0.06, 0.1));
  s.push(link(sh, el, 0.08));
  s.push(axle(el, v(1, 0, 0.3), 0.055, 0.1));
  s.push(link(el, wr, 0.07));
  s.push(axle(wr, v(0, 1, 0), 0.04, 0.08));
  // Parallel gripper.
  s.push(box(0.09, 0.05, 0.06, wr.x, wr.y - 0.09, wr.z));
  s.push(box(0.015, 0.07, 0.03, wr.x - 0.03, wr.y - 0.16, wr.z));
  s.push(box(0.015, 0.07, 0.03, wr.x + 0.03, wr.y - 0.16, wr.z));
  return { solids: s, wires: w };
}

/** RODEO's mobile manipulator: red mecanum-wheel base with an extrusion frame, E-stop and a 6-DOF arm. */
export function rodeo(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const L = 0.78;
  const W = 0.52;
  const H = 0.24;
  const R = 0.1; // wheel radius
  s.push(box(L, H - 0.06, W, 0, 0.08, 0)); // chassis
  s.push(box(L - 0.06, 0.03, W - 0.06, 0, H + 0.02, 0)); // deck
  // Extrusion frame on the deck: outer rails and three cross rails.
  const fy = H + 0.05;
  for (const z of [-W / 2 + 0.05, W / 2 - 0.05]) s.push(box(L - 0.1, 0.03, 0.03, 0, fy, z));
  for (const x of [-0.3, -0.05, 0.2, 0.33]) s.push(box(0.03, 0.03, W - 0.1, x, fy, 0));
  s.push(cyl(0.022, 0.03, 0.3, fy + 0.03, W / 2 - 0.1, 16)); // E-stop collar
  s.push(cyl(0.03, 0.025, 0.3, fy + 0.06, W / 2 - 0.1, 16)); // E-stop mushroom
  s.push(box(0.12, 0.04, 0.08, -0.25, fy + 0.03, -0.1)); // electronics box
  // Mecanum wheels: hub plus diagonal rollers drawn as lines.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const c = v(sx * (L / 2 - 0.13), R, sz * (W / 2 + 0.045));
      s.push(axle(c, v(0, 0, 1), R, 0.08, 20));
      s.push(axle(c.clone().add(v(0, 0, sz * 0.045)), v(0, 0, 1), 0.035, 0.012, 12));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 2 * Math.PI;
        const y = R * Math.sin(a);
        const x = R * Math.cos(a);
        if (Math.cos(a) < 0.2) continue; // only the rollers facing out, where they show
        w.push(...wire([[c.x + x - 0.02 * sx * sz, c.y + y, c.z - 0.04], [c.x + x + 0.02 * sx * sz, c.y + y, c.z + 0.04]]));
      }
    }
  }
  // 6-DOF arm on the front of the deck, raised as in the RODEO video.
  const b = v(0.18, fy + 0.03, 0);
  const sh = v(0.18, fy + 0.2, 0);
  const el = v(0.32, fy + 0.62, 0);
  const wr = v(0.55, fy + 0.5, 0);
  const tool = v(0.62, fy + 0.36, 0);
  s.push(cyl(0.06, 0.07, b.x, b.y, b.z, 20)); // base
  s.push(cyl(0.05, 0.1, b.x, b.y + 0.07, b.z, 20)); // turret
  s.push(axle(sh, v(0, 0, 1), 0.05, 0.1));
  s.push(link(sh, el, 0.055));
  s.push(axle(el, v(0, 0, 1), 0.045, 0.09));
  s.push(link(el, wr, 0.045));
  s.push(axle(wr, v(0, 0, 1), 0.038, 0.08));
  s.push(link(wr, tool, 0.04));
  s.push(box(0.06, 0.03, 0.08, tool.x, tool.y - 0.03, tool.z)); // gripper palm
  s.push(box(0.012, 0.06, 0.012, tool.x - 0.015, tool.y - 0.09, tool.z - 0.025));
  s.push(box(0.012, 0.06, 0.012, tool.x - 0.015, tool.y - 0.09, tool.z + 0.025));
  w.push(...wire([[b.x - 0.05, fy + 0.04, 0.03], [-0.1, fy + 0.04, 0.12], [-0.25, fy + 0.05, -0.06]])); // arm cable
  return { solids: s, wires: w };
}

/**
 * ALFRED's desk frame (front +z, where the student sits): the arm's base on its plate, the student's
 * sheet (centre and half-size), the tracked object's two spots (it slides from `objA` to `objB`), the
 * overhead camera's eye and the monitor's screen (the PC that runs the AI).
 */
export const ALFRED = {
  top: 0.74,
  arm: v(-0.5, 0.752, -0.3),
  paper: v(-0.32, 0.743, 0.1),
  paperHalf: [0.21, 0.1485] as const, // A3, landscape: the projection lands on its back-left part
  objA: v(-0.7, 0.74, 0.06),
  objB: v(-0.62, 0.74, 0.08),
  eye: v(-0.24, 1.38, 0.1),
  screen: v(0.35, 1.06, -0.225),
};

/**
 * ALFRED (AIfred), from its pre-print, README and lab photos: a sit-stand desk with monitor, keyboard and
 * mouse; the Trossen WidowX 250 6DOF clamped at the back edge (it moves in the story, src/stories.ts) on a
 * black octagonal plate with its cylindrical housing and two quick-clamps; an overhead USB camera looking
 * down at the desk (its stand is an estimate: the sources don't show the mount).
 */
function alfredDesk(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const { top, arm, eye } = ALFRED;
  s.push(...desk(1.6, 0.8, top));
  // Monitor on a stand, keyboard and mouse.
  s.push(box(0.22, 0.015, 0.18, 0.35, top, -0.22));
  s.push(box(0.05, 0.3, 0.03, 0.35, top + 0.015, -0.27));
  s.push(box(0.6, 0.36, 0.03, 0.35, top + 0.14, -0.24));
  s.push(box(0.44, 0.02, 0.14, 0.32, top, 0.08));
  s.push(box(0.06, 0.02, 0.1, 0.62, top, 0.1));
  // Octagonal base plate (overhanging the back edge), its label, the housing round the waist, two clamps.
  const plateT = arm.y - top;
  s.push(new THREE.CylinderGeometry(0.15, 0.15, plateT, 8).rotateY(Math.PI / 8).scale(1.1, 1, 0.9).translate(arm.x, top + plateT / 2, arm.z - 0.03));
  s.push(box(0.11, 0.002, 0.03, arm.x, top + plateT, arm.z - 0.13));
  s.push(cyl(0.088, 0.085, arm.x, arm.y, arm.z, 32));
  for (const dx of [-0.09, 0.09]) {
    const x = arm.x + dx;
    const zEdge = -0.4; // desk back edge
    s.push(box(0.02, 0.2, 0.012, x, top - 0.16, zEdge - 0.012)); // clamp bar, down past the desk edge
    s.push(box(0.03, 0.025, 0.07, x, top + plateT, zEdge + 0.02)); // upper jaw on the plate
    s.push(box(0.03, 0.025, 0.06, x, top - 0.055, zEdge + 0.015)); // lower jaw under the desk
    s.push(link(v(x, top - 0.06, zEdge - 0.02), v(x, top - 0.17, zEdge + 0.06), 0.025, 0.02)); // trigger handle
  }
  // Overhead camera: a clamp-on pole at the back edge, a boom out over the sheet, the camera looking down.
  const pole = v(-0.02, top, -0.37);
  const boomY = eye.y + 0.03;
  s.push(box(0.05, 0.03, 0.08, pole.x, top, pole.z)); // clamp
  s.push(rod(pole, v(pole.x, boomY, pole.z), 0.012));
  s.push(rod(v(pole.x, boomY, pole.z), v(eye.x, boomY, eye.z), 0.01));
  s.push(box(0.07, 0.03, 0.03, eye.x, eye.y, eye.z)); // camera body
  s.push(axle(v(eye.x, eye.y - 0.002, eye.z), v(0, 1, 0), 0.01, 0.006, 12)); // lens, facing down
  w.push(...wire([[0.35, top + 0.1, -0.27], [0.4, top, -0.36], [0.5, 0, -0.38]])); // monitor cable
  w.push(...wire([[eye.x, boomY, eye.z], [pole.x, boomY - 0.02, pole.z], [pole.x + 0.02, top, pole.z - 0.02]])); // camera cable
  return { solids: s, wires: w };
}

/** iTrash: white three-bin cabinet, steel top, black sorting unit with camera tower and LED strip. */
function itrash(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const W = 0.9;
  const D = 0.45;
  const H = 0.82;
  s.push(box(W, H, D)); // cabinet
  for (const x of [-W / 6, W / 6]) w.push(...wire([[x, 0.02, D / 2 + 0.001], [x, H - 0.02, D / 2 + 0.001]])); // bin doors
  for (const x of [-W / 3, 0, W / 3]) s.push(box(0.2, 0.3, 0.004, x, 0.32, D / 2)); // sorting labels
  s.push(box(W + 0.04, 0.02, D + 0.04, 0, H, 0)); // steel top plate
  s.push(box(W + 0.02, 0.016, 0.016, 0, H - 0.005, D / 2 + 0.03)); // LED strip along the front
  // Sorting unit: long black box with three openings and a camera tower at the left end.
  const uy = H + 0.02;
  s.push(box(0.66, 0.1, 0.3, 0.1, uy, -0.02));
  w.push(...circle(-0.1, uy + 0.101, -0.02, 0.055), ...circle(0.1, uy + 0.101, -0.02, 0.075), ...circle(0.31, uy + 0.101, -0.02, 0.055));
  s.push(box(0.18, 0.24, 0.24, -0.33, uy, -0.04)); // camera tower
  s.push(axle(v(-0.33, uy + 0.17, 0.08), v(0, 0, 1), 0.028, 0.012, 16)); // camera lens
  s.push(axle(v(-0.33, uy + 0.17, 0.088), v(0, 0, 1), 0.016, 0.01, 12));
  w.push(...wire([[-W / 2, 0.6, -D / 2], [-W / 2 - 0.08, 0.3, -D / 2 - 0.05], [-W / 2 - 0.25, 0, -D / 2 - 0.1]])); // power cable
  return { solids: s, wires: w };
}

/**
 * DJESTHESIA's frame (the DJ stands at +z, facing -z): six tables pushed together, three across and two
 * deep (TW × TD each), the decks and mixer at the DJ's edge of the middle one, the fluid projected over
 * the whole top in front of them. `knob`: the EQ knob the DJ turns; `panel`: the dark projected panel
 * (centre, half sizes) that shows the EQ curve, at the DJ's right of the decks; `lens`: the projector's
 * lens, hung from the truss beam overhead (its mount isn't in the video: an estimate).
 */
const [TW, TD] = [1.6, 0.75];
export const DJ = {
  top: 0.74,
  tables: [TW, TD] as const,
  mixer: v(0, 0.74, 0.5),
  knob: v(-0.035, 0.82, 0.39),
  fluid: [-1.5 * TW + 0.05, -TD + 0.05, 1.5 * TW - 0.05, TD - 0.05] as const,
  panel: [0.72, 0.42, 0.13, 0.075] as const,
  dome: v(-0.62, 0.74, 0.5),
  lens: v(-0.9, 2.2, 0),
};

/**
 * DJESTHESIA (SIGGRAPH 2025 Real-Time Live!), laid out as in its project video: six white tables in a
 * 3 × 2 block; two decks and a four-channel mixer at the DJ's edge of the middle front table; everything
 * else is projection surface for the fluid, which the story draws. A white tangible dome with markers
 * stands beside the decks. Table size is estimated from the decks. The projector hangs from the truss.
 */
function djBooth(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const { top, mixer, lens, dome } = DJ;
  for (const x of [-TW, 0, TW]) for (const z of [-TD / 2, TD / 2]) s.push(...table(TW - 0.01, TD - 0.01, top, x, z));
  const deck = (x: number) => {
    s.push(box(0.32, 0.07, 0.38, x, top, mixer.z));
    s.push(cyl(0.12, 0.012, x, top + 0.07, mixer.z + 0.05, 32)); // jog wheel
    s.push(cyl(0.05, 0.008, x, top + 0.082, mixer.z + 0.05, 20)); // jog centre
    s.push(box(0.12, 0.004, 0.05, x, top + 0.07, mixer.z - 0.14)); // screen
    for (const dx of [-0.11, -0.07]) s.push(box(0.025, 0.006, 0.025, x + dx, top + 0.07, mixer.z + 0.16)); // play / cue
    s.push(box(0.012, 0.004, 0.12, x + 0.13, top + 0.07, mixer.z + 0.05)); // pitch fader slot
  };
  deck(mixer.x - 0.36);
  deck(mixer.x + 0.36);
  // Mixer: four channels of faders and EQ knobs (the story turns one), a screen, the crossfader.
  s.push(box(0.32, 0.08, 0.38, mixer.x, top, mixer.z));
  for (let c = 0; c < 4; c++) {
    const x = mixer.x - 0.105 + c * 0.07;
    s.push(box(0.008, 0.004, 0.09, x, top + 0.08, mixer.z + 0.09)); // fader slot
    s.push(box(0.025, 0.012, 0.012, x, top + 0.082, mixer.z + 0.07)); // fader cap
    for (const dz of [-0.11, -0.05]) s.push(cyl(0.011, 0.016, x, top + 0.08, mixer.z + dz, 12)); // EQ knobs
  }
  s.push(box(0.1, 0.004, 0.05, mixer.x, top + 0.08, mixer.z - 0.16)); // screen
  s.push(box(0.12, 0.004, 0.008, mixer.x, top + 0.08, mixer.z + 0.17)); // crossfader slot
  // Cables in a loose bundle on the table in front of the set, and off the DJ's edge.
  for (const x of [mixer.x - 0.36, mixer.x, mixer.x + 0.36]) {
    w.push(...wire([[x, top + 0.03, mixer.z - 0.19], [x * 0.8 + 0.05, top + 0.004, mixer.z - 0.27], [0.3, top + 0.004, mixer.z - 0.24], [0.45, top + 0.004, TD - 0.02], [0.45, 0.3, TD + 0.02], [0.5, 0, TD + 0.05]]));
  }
  // The tangible dome: a white half-sphere with four marker posts.
  s.push(new THREE.SphereGeometry(0.05, 18, 8, 0, 2 * Math.PI, 0, Math.PI / 2).translate(dome.x, top, dome.z));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + 0.5;
    const tip = v(dome.x + 0.045 * Math.cos(a), top + 0.07 + 0.012 * (i % 2), dome.z + 0.045 * Math.sin(a));
    w.push(...wire([[dome.x + 0.03 * Math.cos(a), top + 0.035, dome.z + 0.03 * Math.sin(a)], tip.toArray()]));
    s.push(ball(0.007, tip));
  }
  // Projector hung from the truss beam overhead, lens down; clamp up to the beam's bottom chord.
  s.push(box(0.3, 0.12, 0.3, lens.x, lens.y + 0.01, lens.z), box(0.04, 0.12, 0.04, lens.x, lens.y + 0.13, lens.z));
  s.push(cyl(0.035, 0.03, lens.x, lens.y - 0.02, lens.z, 18));
  return { solids: s, wires: w };
}

/** GAME: projection table with two tracked hand pucks; its projectors and cameras are on the truss. */
function gameTable(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const top = 0.74;
  s.push(...table(1.4, 0.8, top));
  // The projected game: centre line, centre spot, goals.
  w.push(...wire([[0, top + 0.002, -0.38], [0, top + 0.002, 0.38]]));
  w.push(...circle(0, top + 0.002, 0, 0.05, 20));
  w.push(...rect(-0.69, -0.08, -0.66, 0.08, top + 0.002), ...rect(0.66, -0.08, 0.69, 0.08, top + 0.002));
  // Hand pucks with tracking markers.
  for (const [x, z] of [[-0.5, -0.15], [0.5, 0.18]]) {
    s.push(cyl(0.035, 0.03, x, top, z, 16));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * 2 * Math.PI;
      const tipPos = v(x + 0.04 * Math.cos(a), top + 0.055, z + 0.04 * Math.sin(a));
      w.push(...wire([[x, top + 0.03, z], [tipPos.x, tipPos.y, tipPos.z]]));
      s.push(ball(0.008, tipPos));
    }
  }
  return { solids: s, wires: w };
}


/** Office chair: five-star base on casters, gas column, seat and a mesh back, facing -z (the desk). */
function officeChair(x: number, z: number): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * Math.PI + 0.3;
    const tip = v(x + 0.32 * Math.cos(a), 0.07, z + 0.32 * Math.sin(a));
    s.push(link(v(x, 0.1, z), tip, 0.035, 0.025)); // leg
    s.push(cyl(0.025, 0.05, tip.x, 0, tip.z, 14)); // caster
  }
  s.push(cyl(0.025, 0.36, x, 0.1, z, 18)); // gas column
  s.push(box(0.5, 0.07, 0.48, x, 0.46, z)); // seat
  s.push(link(v(x, 0.53, z + 0.2), v(x, 1.08, z + 0.3), 0.46, 0.05)); // mesh back, leaning back
  for (let k = 1; k < 5; k++) {
    const t = k / 5;
    w.push(...wire([[x - 0.21, 0.55 + 0.53 * t, z + 0.225 + 0.1 * t], [x + 0.21, 0.55 + 0.53 * t, z + 0.225 + 0.1 * t]])); // mesh ribs
  }
  return { solids: s, wires: w };
}

/**
 * The floor iTrash at RODEO's station, from the user's photos: a long, low plywood box, its top a
 * panel sloping down to the front with three round openings in a row, a raised hood at the wall end.
 * Size estimated against the floor tiles and chair wheels: 1.1 m long (0.88 m box + 0.22 m hood),
 * 0.35 m deep, 0.30 m high at the front and 0.38 m at the back, hood 0.52 m, openings 0.22 m across.
 * Built in its own frame (front, the low edge, towards +x; hood at the +z end), then placed by BIN_AT:
 * on the floor between the desk and the cube shelving, hood against the wall, front towards the desk
 * (and the viewer), so the Panther comes at it from the room end. Away from the front wall, which would hide it.
 */
const BIN = { xf: 0.175, xb: -0.175, hf: 0.3, hb: 0.38, z0: -0.44, z1: 0.44, hood: 0.22, hoodH: 0.52, r: 0.11, t: 0.015 };
const BIN_AT = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(1.225, 0, 0.24); // bin frame -> station frame
const binSlope = new THREE.Vector3(BIN.xb - BIN.xf, BIN.hb - BIN.hf, 0); // front edge to back edge, along the top
const binNormal = new THREE.Vector3(-binSlope.y, -binSlope.x, 0).normalize(); // up and towards the front
const binOpening = (i: number) => v(BIN.xf + binSlope.x / 2, BIN.hf + binSlope.y / 2, BIN.z0 + ((BIN.z1 - BIN.z0) * (2 * i + 1)) / 6);
const CAN_SLOT = 0; // the opening the can goes in (the one at the room end)
const inStation = (p: V3) => p.clone().applyMatrix4(BIN_AT);

/** RODEO's station frame: the charger's front, the Panther docked (facing -z), desk top, the trash it picks up, the floor iTrash. */
export const RODEO = {
  charger: v(-1.3, 0.3, -0.19),
  dock: v(-1.3, 0, 0.23),
  top: 0.74,
  item: v(-0.9, 0, 1.6), // the can on the floor, clear of the chair
  bin: [1.225 - BIN.xf, 0.24 - BIN.z1 - BIN.hood, 1.225 - BIN.xb, 0.24 - BIN.z0] as const, // footprint (x0, z0, x1, z1)
  binTop: BIN.hb, // highest point of the box (the hood stands at z < bin z0 + hood)
  hoodTop: BIN.hoodH,
  slot: inStation(binOpening(CAN_SLOT)), // centre of the can's opening, on the top panel
  slotR: BIN.r,
  normal: binNormal.clone().transformDirection(BIN_AT),
  sensor: inStation(v(BIN.xb + 0.02, BIN.hb, binOpening(CAN_SLOT).z)), // its sensor's base
};

/** The floor iTrash (see BIN), placed in the station frame. */
function floorItrash(): ModelParts {
  const { xf, xb, hf, hb, z0, z1, hood, hoodH, r, t } = BIN;
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const D = xf - xb;
  const L = z1 - z0;
  // Side profile (x, y) extruded along z: the box's ends and dividers, and the hood.
  const profile = (top: number, front: number, thick: number, z: number) => {
    const sh = new THREE.Shape([new THREE.Vector2(xf, 0), new THREE.Vector2(xb, 0), new THREE.Vector2(xb, top), new THREE.Vector2(xf, front)]);
    return new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false }).translate(0, 0, z);
  };
  s.push(box(D, t, L, xb + D / 2, 0, z0 + L / 2)); // floor
  s.push(box(t, hf, L, xf - t / 2, 0, z0 + L / 2), box(t, hb, L, xb + t / 2, 0, z0 + L / 2)); // front, back
  for (const k of [0, 1, 2, 3]) s.push(profile(hb, hf, t, z0 + (L * k) / 3 - (k === 3 ? t : 0))); // ends and dividers
  // Top panel: sloping, three openings. Built flat (u along z, along the slope), then laid on the box.
  const Ls = binSlope.length();
  const panel = new THREE.Shape([new THREE.Vector2(z0, 0), new THREE.Vector2(z1, 0), new THREE.Vector2(z1, Ls), new THREE.Vector2(z0, Ls)]);
  for (let i = 0; i < 3; i++) panel.holes.push(new THREE.Path().absarc(binOpening(i).z, Ls / 2, r, 0, 2 * Math.PI, true));
  const lay = new THREE.Matrix4().makeBasis(v(0, 0, 1), binSlope.clone().normalize(), binNormal.clone().negate()).setPosition(xf, hf, 0); // top face flush with the walls
  s.push(new THREE.ExtrudeGeometry(panel, { depth: 0.012, bevelEnabled: false, curveSegments: 12 }).applyMatrix4(lay));
  // Raised hood at the wall end, open towards the lane, the webcam inside looking out at whoever comes.
  const hz = z1 + hood / 2;
  s.push(profile(hoodH, hoodH - 0.08, 0.012, z1), profile(hoodH, hoodH - 0.08, 0.012, z1 + hood - 0.012)); // sides
  s.push(box(t, hoodH, hood, xb + t / 2, 0, hz)); // back
  s.push(link(v(xb, hoodH, hz), v(xf, hoodH - 0.08, hz), hood, 0.012)); // roof
  s.push(box(D, hf, hood, xb + D / 2, 0, hz)); // electronics bay under the camera
  s.push(box(0.03, 0.025, 0.08, xf - 0.06, hf + 0.04, hz)); // webcam
  s.push(axle(v(xf - 0.04, hf + 0.052, hz), v(1, 0.2, 0), 0.01, 0.012, 12)); // lens
  // Three ultrasonic sensors (yellow) on the back edge, one per opening.
  for (let i = 0; i < 3; i++) s.push(cyl(0.016, 0.05, xb + 0.02, hb, binOpening(i).z, 14));
  w.push(...wire([[xb + 0.02, hb + 0.05, binOpening(0).z], [xb - 0.01, hb + 0.02, z1 + 0.05], [xb - 0.01, hb, z1 + 0.1]])); // sensor cable
  // White conduit along the back top edge, down the far end and along the base.
  const cz = z0 - 0.015;
  s.push(rod(v(xb - 0.012, hb - 0.02, z1 + hood), v(xb - 0.012, hb - 0.02, cz), 0.011));
  s.push(rod(v(xb - 0.012, hb - 0.02, cz), v(xb - 0.012, 0.012, cz), 0.011), rod(v(xb - 0.012, 0.012, cz), v(xf, 0.012, cz), 0.011));
  // Power cable from under the hood to a power strip on the floor.
  const px = xf + 0.1;
  s.push(box(0.06, 0.04, 0.3, px, 0, z1));
  w.push(...wire([[xf, 0.08, z1 + hood - 0.03], [xf + 0.05, 0.01, z1 + hood - 0.02], [px, 0.01, z1 + 0.15], [px, 0.02, z1 + 0.14]]));
  const p = new THREE.Vector3();
  const wires = w.slice();
  for (let i = 0; i < wires.length; i += 3) p.fromArray(wires, i).applyMatrix4(BIN_AT).toArray(wires, i);
  return { solids: s.map((g) => g.applyMatrix4(BIN_AT)), wires };
}

/**
 * RODEO's station, from the lab photos: a white desk against the wall with two monitors, laptop,
 * tablet, keyboard and mouse, an office chair, and the WiBotic wireless charger (white enclosure with
 * its AprilTag, on a black extrusion stand) with the Panther parked in front of it, arm end and
 * receiver pad towards the charger. The wall is behind, at z = -0.45; the Panther is the official model.
 */
function rodeoStation(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const top = 0.74;
  s.push(...desk(1.6, 0.8, top));
  // Two monitors side by side on stands, laptop, tablet, keyboard and mouse.
  for (const x of [-0.28, 0.28]) {
    s.push(box(0.2, 0.012, 0.16, x, top, -0.26), box(0.05, 0.2, 0.03, x, top + 0.012, -0.3));
    s.push(box(0.54, 0.33, 0.025, x, top + 0.13, -0.27));
  }
  s.push(box(0.44, 0.02, 0.14, 0.05, top, 0.08), box(0.06, 0.02, 0.1, 0.36, top, 0.1));
  s.push(box(0.32, 0.015, 0.22, -0.58, top, 0.05)); // laptop base
  s.push(link(v(-0.58, top + 0.015, -0.06), v(-0.58, top + 0.21, -0.13), 0.32, 0.008)); // laptop screen
  s.push(link(v(-0.68, top, 0.2), v(-0.68, top + 0.17, 0.14), 0.25, 0.012)); // tablet on its stand
  w.push(...wire([[0.28, top + 0.1, -0.31], [0.32, top, -0.4], [0.4, 0.3, -0.44], [0.45, 0, -0.44]])); // monitor cables
  // Wall sockets.
  for (const x of [0.5, -1.0]) s.push(box(0.09, 0.09, 0.012, x, 0.3, -0.444));

  // WiBotic charging station: black extrusion stand against the wall, white enclosure facing the room.
  const cx = -1.3;
  for (const x of [cx - 0.15, cx + 0.15]) {
    s.push(box(0.03, 0.58, 0.03, x, 0, -0.38)); // upright
    s.push(box(0.03, 0.03, 0.22, x, 0, -0.32)); // foot
  }
  s.push(box(0.33, 0.03, 0.03, cx, 0.1, -0.38), box(0.33, 0.03, 0.03, cx, 0.52, -0.38)); // cross rails
  const boxBack = -0.36;
  const boxFront = boxBack + 0.16;
  s.push(box(0.36, 0.46, 0.16, cx, 0.1, boxBack + 0.08)); // enclosure
  s.push(box(0.33, 0.43, 0.01, cx, 0.115, boxFront)); // lid
  for (const [dx, y] of [[-0.2, 0.14], [0.2, 0.14], [-0.2, 0.52], [0.2, 0.52]]) s.push(box(0.04, 0.025, 0.02, cx + dx, y, boxBack + 0.04)); // mounting tabs
  const fz = boxFront + 0.012;
  w.push(...wire([[cx - 0.06, 0.29, fz], [cx + 0.06, 0.29, fz], [cx + 0.06, 0.41, fz], [cx - 0.06, 0.41, fz], [cx - 0.06, 0.29, fz]])); // AprilTag
  w.push(...wire([[cx - 0.03, 0.32, fz], [cx + 0.01, 0.32, fz], [cx + 0.01, 0.36, fz], [cx + 0.03, 0.36, fz], [cx + 0.03, 0.38, fz], [cx - 0.03, 0.38, fz], [cx - 0.03, 0.32, fz]])); // tag pattern
  for (const r of [0.03, 0.05, 0.07]) {
    w.push(...wire(Array.from({ length: 9 }, (_, i) => {
      const a = Math.PI * (0.6 + (i / 8) * 0.8);
      return [cx + 0.03 + r * Math.cos(a) * -1, 0.2 + r * Math.sin(a) * -1 + 0.05, fz];
    }))); // wireless logo arcs
  }
  w.push(...wire([[cx + 0.1, 0.1, boxBack + 0.1], [cx + 0.3, 0.02, 0.0], [-1.0, 0.02, -0.2], [-1.0, 0.3, -0.44]])); // pink cable to the socket
  w.push(...circle(cx + 0.25, 0.01, 0.05, 0.12, 20), ...circle(cx + 0.27, 0.02, 0.06, 0.1, 20)); // coiled power cable

  // The Panther (docked in front of the charger at RODEO.dock) and its arm move in the story (src/stories.ts).
  const chair = officeChair(0.0, 0.72);
  const bin = floorItrash();
  return { solids: [...s, ...chair.solids, ...bin.solids], wires: [...w, ...chair.wires, ...bin.wires] };
}

/** PUPPET's setup frame: table top and depth, the cylinder's spot, TIAGo's home, the shelf. */
export const PUPPET = { top: 0.74, tableZ: -0.9, cylinder: v(-0.15, 0.74, -0.8), home: v(0, 0, 0.85), shelf: v(1.25, 0, 0.35), boards: [0.08, 0.45, 0.82, 1.18] };

/** The plastic cylinder (12 cm) with its rigid-body marker cluster on top, base at the origin. */
export function puppetCylinder(): ModelParts {
  const s: THREE.BufferGeometry[] = [cyl(0.035, 0.12, 0, 0, 0, 20)];
  const w: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + 0.4;
    const tip = v(0.03 * Math.cos(a), 0.12 + 0.03 * (1 + (i % 2) * 0.5), 0.03 * Math.sin(a));
    w.push(...wire([[0, 0.12, 0], tip.toArray()]));
    s.push(ball(0.007, tip));
  }
  return { solids: s, wires: w };
}

/**
 * PUPPET's table-to-shelf task (arXiv 2611.26350): TIAGo picks a plastic cylinder off a table and
 * places it on a shelf, starting from a home pose 1.7 m from the table. The cylinder and the robot's
 * base carry OptiTrack marker clusters. Sizes of the table, shelf and cylinder aren't given; these
 * are estimates. Frame: the table at -z, TIAGo facing it from +z, the shelf to TIAGo's side at +x,
 * perpendicular to its heading and facing it (it turns 90° to place the cylinder).
 */
function puppetSetup(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const top = 0.74;
  const { tableZ } = PUPPET; // the cylinder 0.2 m in from the front edge: the grasping wrist clears it
  s.push(...table(1.2, 0.6, top, 0, tableZ));
  // The plastic cylinder (puppetCylinder) and TIAGo (home 1.7 m from the table) move in the story.
  // Open shelf unit to TIAGo's side, shelves facing it: four posts, four boards.
  const { x: shelfX, z: shelfZ } = PUPPET.shelf;
  const [sw, sd, sh] = [0.8, 0.4, 1.2];
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) s.push(box(0.03, sh, 0.03, shelfX + (dx * (sd - 0.03)) / 2, 0, shelfZ + (dz * (sw - 0.03)) / 2));
  for (const y of PUPPET.boards.slice(0, 3).concat(sh - 0.02)) s.push(box(sd, 0.02, sw, shelfX, y, shelfZ));
  return { solids: s, wires: w };
}

/**
 * BOTZO: small quadruped robot dog, from lab photos and its build video: black 3D-printed box body with a
 * chamfered face and two round eyes, a hip servo at each corner driving a two-bar leg (thigh and shin)
 * with a red rubber foot, parked on a white display stand. Sizes estimated from its DS3225 servos
 * (≈ 40 × 20 × 40 mm). Front +z. Base (the stand's foot) on y = 0. The stand is drawn here; the dog,
 * which walks off it, is the story's (botzoBody, botzoLink).
 */
function botzo(): ModelParts {
  const s: THREE.BufferGeometry[] = [box(0.12, 0.01, 0.2, 0, 0, 0)];
  for (const z of [-0.06, 0.06]) s.push(cyl(0.008, BOTZO.y0 - 0.01, 0, 0.01, z, 12));
  return { solids: s, wires: [] };
}

/** BOTZO's frame (as botzo()): body underside on the stand's posts, hips (front left, front right, back left, back right), leg lengths. */
export const BOTZO = {
  y0: 0.2,
  hips: [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => v(sx * (0.13 / 2 + 0.02), 0.2 + 0.03, sz * (0.3 / 2 - 0.05))),
  thigh: 0.077,
  shin: 0.2,
};

/** BOTZO's body with its four hip servos, underside on y = y0 (BOTZO's frame). */
export function botzoBody(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const [L, W, H] = [0.3, 0.13, 0.1];
  const { y0 } = BOTZO;
  // Body, with the front corners chamfered like the printed shell.
  const shape = new THREE.Shape();
  const c = 0.025;
  shape.moveTo(-W / 2, 0).lineTo(W / 2, 0).lineTo(W / 2, H - c).lineTo(W / 2 - c, H).lineTo(-W / 2 + c, H).lineTo(-W / 2, H - c).closePath();
  s.push(new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false }).translate(0, y0, -L / 2));
  // Face: round eyes; slots along the sides.
  const fz = L / 2 + 0.001;
  for (const x of [-0.03, 0.03]) {
    w.push(...wire(Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * 2 * Math.PI;
      return [x + 0.012 * Math.cos(a), y0 + 0.06 + 0.012 * Math.sin(a), fz];
    })));
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const z = -0.09 + k * 0.06;
      w.push(...wire([[side * (W / 2 + 0.001), y0 + 0.05, z - 0.015], [side * (W / 2 + 0.001), y0 + 0.07, z + 0.015]]));
    }
  }
  for (const hip of BOTZO.hips) s.push(box(0.04, 0.04, 0.05, hip.x, hip.y - 0.02, hip.z));
  return { solids: s, wires: w };
}

/** One leg bar of BOTZO, from its joint down -y (the shin ends in the red foot). */
export function botzoLink(len: number, foot = false): ModelParts {
  const s: THREE.BufferGeometry[] = [link(v(0, 0, 0), v(0, -len, 0), 0.025, 0.012)];
  if (foot) s.push(ball(0.014, v(0, -len, 0)));
  return { solids: s, wires: [] };
}

/**
 * ONCE's cell, in the setup's frame (sizes are estimates). The microwave faces the arm (-x), its door
 * hinged on the desk-front side (+z) so it swings open towards the front, where the arm can push it shut
 * again; the timer dial is on the panel at the back end. onceSetup() draws the static parts; the story
 * (src/stories.ts) draws the arm, door, dial and tray, which it moves.
 */
export const ONCE = {
  top: 0.74,
  base: v(-0.6, 0.74, 0.1), // arm base plate centre, on the desk
  shoulder: 0.26, // shoulder axis above the desk
  hinge: v(0, 0.745, 0.16), // door hinge foot; the closed door runs from here along -z
  handle: v(-0.045, 0.13, -0.29), // grasp point on the door handle, in the door's frame
  dial: v(0, 0.91, -0.23), // timer dial centre, on the panel face
  tray: v(-0.26, 0.74, -0.24), // tray home on the desk (its bottom centre)
  oven: v(0.18, 0.76, -0.01), // tray spot inside, on the cavity floor
};

/**
 * ONCE: accessible robot-assisted microwave cell, from lab photos. A sit-stand desk with a Kinova-style
 * arm on a black base plate, a black microwave, the grey accessible control box (big red STOP,
 * HOME/OPEN/START buttons, time knob), a tray in a taped spot, a joystick and mini PC, and a black board
 * at the left end with a depth camera on a short tripod. Sizes are estimates. Front +z.
 */
function onceSetup(): ModelParts {
  const s: THREE.BufferGeometry[] = [];
  const w: number[] = [];
  const { top, base: b } = ONCE;
  const [DW, DD] = [1.6, 0.8];
  s.push(...desk(DW, DD, top));
  // Blue tape: a rectangle round the tray's spot and a line across the desk.
  w.push(...rect(-0.4, -0.36, -0.12, -0.12, top + 0.001));
  w.push(...wire([[0.4, top + 0.001, -DD / 2], [0.4, top + 0.001, DD / 2]]));
  // The arm's base plate and column up to the shoulder (the arm itself is the story's).
  s.push(box(0.26, 0.02, 0.26, b.x, top, b.z), cyl(0.05, ONCE.shoulder - 0.07, b.x, top + 0.02, b.z, 24));
  // Microwave, hollow so the tray shows inside with the door open: floor, roof, back, side, and the
  // control panel block at -z with the timer dial (drawn by the story) and two buttons.
  const [mx, mh, md] = [0, 0.27, 0.36];
  const [z0, z1, zp] = [-0.3, 0.16, -0.16]; // ends and the panel's inner wall
  s.push(box(md, 0.02, z1 - z0, mx + md / 2, top, (z0 + z1) / 2), box(md, 0.02, z1 - z0, mx + md / 2, top + mh - 0.02, (z0 + z1) / 2));
  s.push(box(0.02, mh - 0.04, z1 - zp, mx + md - 0.01, top + 0.02, (zp + z1) / 2), box(md, mh - 0.04, 0.02, mx + md / 2, top + 0.02, z1 - 0.01));
  s.push(box(md, mh - 0.04, zp - z0, mx + md / 2, top + 0.02, (z0 + zp) / 2));
  const d = ONCE.dial;
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI * 0.9 - 0.1; // timer scale round the dial
    w.push(...wire([[mx - 0.001, d.y + 0.03 * Math.cos(a), d.z + 0.03 * Math.sin(a)], [mx - 0.001, d.y + 0.037 * Math.cos(a), d.z + 0.037 * Math.sin(a)]]));
  }
  for (const y of [0.07, 0.11]) w.push(...wire([[mx - 0.001, top + y, d.z - 0.03], [mx - 0.001, top + y, d.z + 0.03], [mx - 0.001, top + y + 0.025, d.z + 0.03], [mx - 0.001, top + y + 0.025, d.z - 0.03], [mx - 0.001, top + y, d.z - 0.03]]));
  // Control box at the front right: big red STOP on an orange ring, small buttons, time knob.
  const k = v(0.55, top, 0.25);
  s.push(box(0.22, 0.07, 0.16, k.x, top, k.z));
  s.push(cyl(0.035, 0.004, k.x, top + 0.07, k.z + 0.02, 24), cyl(0.024, 0.018, k.x, top + 0.074, k.z + 0.02, 20));
  for (const dx of [-0.07, 0.07]) s.push(cyl(0.008, 0.006, k.x + dx, top + 0.07, k.z + 0.03, 12));
  s.push(cyl(0.014, 0.022, k.x + 0.05, top + 0.07, k.z - 0.045, 16)); // time knob
  w.push(...wire([[k.x + 0.11, top + 0.05, k.z - 0.02], [k.x + 0.2, top, k.z - 0.05], [k.x + 0.25, 0.3, k.z - 0.1], [k.x + 0.3, 0, k.z - 0.1]])); // USB cable
  // Joystick and mini PC at the left, clear of the arm's sweep.
  s.push(box(0.07, 0.03, 0.09, -0.7, top, -0.15), cyl(0.008, 0.07, -0.7, top + 0.03, -0.15, 10), cyl(0.014, 0.02, -0.7, top + 0.1, -0.15, 12));
  s.push(box(0.12, 0.05, 0.12, -0.68, top, -0.32));
  // Black board standing at the left end, with a depth camera on a short tripod on the desk.
  s.push(box(0.03, 1.15, 0.5, -DW / 2 - 0.04, 0, -0.05), box(0.25, 0.03, 0.3, -DW / 2 - 0.04, 0, -0.05));
  const t = v(-0.7, top, 0.32);
  s.push(cyl(0.008, 0.28, t.x, top, t.z, 10), box(0.09, 0.025, 0.025, t.x, top + 0.28, t.z));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI;
    w.push(...wire([[t.x, top + 0.06, t.z], [t.x + 0.06 * Math.cos(a), top, t.z + 0.06 * Math.sin(a)]]));
  }
  return { solids: s, wires: w };
}

export const MODELS: Record<RobotShape, () => ModelParts> = {
  box: () => ({ solids: [box(0.5, 0.8, 0.5)], wires: [] }),
  tiago,
  rodeo,
  'rodeo-station': rodeoStation,
  'alfred-desk': alfredDesk,
  itrash,
  'dj-booth': djBooth,
  'game-table': gameTable,
  'puppet-setup': puppetSetup,
  botzo,
  'once-setup': onceSetup,
};
