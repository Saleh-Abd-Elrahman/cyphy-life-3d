import * as THREE from 'three';
import { drawSolids, type Style } from './room';
import {
  ALFRED, BOTZO, DJ, ONCE, PUPPET, RODEO, botzoBody, botzoLink, dashed, dashedArc, puppetCylinder, rodeo, tiago, type ModelParts,
} from './models';
import { chainPose, Z_UP_TO_Y_UP, type Chain } from './chain';
import { loadModelGeometries, type Robot } from './robots';
import VX300S from '../scans/cad/rodeo/vx300s.json';
import TIAGO_CHAIN from '../scans/cad/tiago/tiago.json';
import WX250S from '../scans/cad/alfred/wx250s.json';
import { solveReach } from './ik';
import { modelUrl, type Project } from './ui';

// An 8 s looping story on every setup, showing what the project does (from its card, paper and video):
// PUPPET (TIAGo moves the cylinder from table to shelf, driven through its VR replica; the trial is
// logged), ALFRED (the webcam reads the page, the projector writes guidance on it), RODEO (the robot
// cleans up, proves it on-chain, is paid and buys its charge), DJESTHESIA (the DJ's controls drive the
// sound and the projected visuals), iTrash (the camera sorts each item into its bin and pays a token).
// ONCE (the arm cooks the tray in the microwave, a longer loop), BOTZO (the gait runs in simulation, then
// the robot trots along the shelf and back). GAME has little detail yet: a neutral loop (a projected ball
// between the pucks). With reduced motion, and in the icons, each holds its key frame.

export const STORY_PERIOD = 8; // seconds per loop
const BLUE = 0x1769d1; // the site's highlight blue (--blue): PUPPET's VR replica, BOTZO's simulation
/** Stories drawn in blue: selected, these setups stay in ink so the blue stays distinct (src/main.ts). */
export const BLUE_STORIES = new Set(['puppet-setup', 'botzo']);
// Stories are built in the light scheme; the dark one is a recolour of the scene (src/main.ts THEMES).
const INK = 0x333333; // = style.ink
const PAPER = 0xffffff; // = style.paper
const LIGHT = 0xffe08a; // lit things: the microwave's light, the projected page

/**
 * Geometry drawn in `node`'s frame. `color` fixes its line colour (not highlighted with the machine);
 * `fill` fills its faces; `thin` halves its silhouette; `weight` scales its line width (marks that must
 * read from the whole-room view); `onTop` draws it over everything (light, e.g. a scan seen through the truss);
 * `over` draws its lines after projected light on the same surface but still behind anything in front of it.
 */
type Piece = { node: THREE.Object3D; parts: ModelParts; color?: number; fill?: number; crease?: number; thin?: boolean; weight?: number; onTop?: boolean; over?: boolean };
type Opts = Omit<Piece, 'node' | 'parts'>;
/** `period`: the loop's length in seconds when not STORY_PERIOD. */
export type Story = { root: THREE.Group; pieces: Piece[]; key: number; period?: number; update(t: number): void };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PULSE = 0.032; // data pulses and tokens: big enough to read from the whole-room view
const SIGN: Opts = { color: INK }; // overlay marks keep their ink when the setup is hovered or selected
const DATA: Opts = { fill: PAPER, color: INK }; // a light data pulse
const TOKEN: Opts = { fill: INK, color: INK }; // a solid token
const ball = (r: number): ModelParts => ({ solids: [new THREE.SphereGeometry(r, 14, 10)], wires: [] });
const lines = (wires: number[]): ModelParts => ({ solids: [], wires });
const bx = (w: number, h: number, d: number, x = 0, y0 = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);
const loopT = (t: number) => ((t % STORY_PERIOD) + STORY_PERIOD) % STORY_PERIOD;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
/** From a to b at fraction f, lifted along an arc of height `lift`. */
const fly = (a: THREE.Vector3, b: THREE.Vector3, f: number, lift: number, out: THREE.Vector3) => {
  f = clamp01(f); // hidden pulses stay put too: the zoom frames everything the setup draws
  return out.copy(a).lerp(b, f).setY(a.y + (b.y - a.y) * f + lift * Math.sin(Math.PI * f));
};
/** Values eased between keyframes [time, values]; held before the first and after the last. */
function keyed(keys: [number, number[]][], time: number): number[] {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, b] = keys[i];
    if (time < t1) {
      const [t0, a] = keys[i - 1];
      const f = smooth((time - t0) / (t1 - t0));
      return a.map((v, j) => v + (b[j] - v) * f);
    }
  }
  return keys[keys.length - 1][1];
}

/** A story's root and pieces, and `add` to put a piece on a new node under `parent`. */
function storyKit() {
  const root = new THREE.Group();
  const pieces: Piece[] = [];
  const add = (parent: THREE.Object3D, parts: ModelParts, opts: Opts = {}) => {
    const n = new THREE.Object3D();
    parent.add(n);
    pieces.push({ node: n, parts, ...opts });
    return n;
  };
  return { root, pieces, add };
}
type Add = ReturnType<typeof storyKit>['add'];

/**
 * A camera's view of a rectangle on the surface y: dashed lines to its corners and a line sweeping across
 * it (along z), drawn heavier, with a soft ink band trailing the line, a faint tint over what has been
 * scanned and a faint sheet of light from the eye to the line, so the scan reads from the whole-room view.
 */
function scanner(add: Add, parent: THREE.Object3D, eye: THREE.Vector3, [x0, z0, x1, z1]: readonly number[], y: number) {
  const corners = [V(x0, y, z0), V(x1, y, z0), V(x1, y, z1), V(x0, y, z1)];
  const cone = add(parent, lines(corners.flatMap((c) => dashed(eye, c, 0.03, 0.03))), { ...SIGN, weight: 1.4, onTop: true });
  const line = add(parent, lines([x0, y + 0.002, 0, x1, y + 0.002, 0]), { ...SIGN, weight: 2.2, onTop: true });
  // One mesh: rows at the line, the band's end and the pass's start edge (its rows move with the line), and the eye.
  const BAND = Math.min(0.1, Math.abs(z1 - z0) / 3);
  const pos = new THREE.Float32BufferAttribute(new Float32Array(27), 3);
  const g = new THREE.BufferGeometry().setAttribute('position', pos);
  g.setAttribute('color', new THREE.Float32BufferAttribute([0.7, 0.7, 0.2, 0.2, 0.1, 0.1, 0.42, 0.42, 0.08].flatMap((a) => [1, 1, 1, a]), 4));
  g.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 6, 7, 8]);
  [z0, z1, z1, z0].forEach((r, i) => pos.setXYZ(2 * i, x0, y, r).setXYZ(2 * i + 1, x1, y, r));
  pos.setXYZ(8, eye.x, eye.y, eye.z);
  g.computeBoundingBox(); // the eye and the whole rectangle: the marks never leave them
  g.computeBoundingSphere();
  const band = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: INK, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
  band.renderOrder = 10; // the scan's light shows through the truss overhead
  parent.add(band);
  return {
    show(on: boolean) {
      cone.visible = line.visible = band.visible = on;
    },
    /** Line at fraction f across, moving towards +z (dir 1) or -z (dir -1). */
    sweep(f: number, dir = 1) {
      const z = z0 + (z1 - z0) * clamp01(f);
      line.position.z = z;
      const start = dir > 0 ? z0 : z1;
      const rows = [z, z - dir * Math.min(BAND, Math.abs(z - start)), start];
      [...rows, z].forEach((r, i) => pos.setXYZ(2 * i, x0, y + 0.0015, r).setXYZ(2 * i + 1, x1, y + 0.0015, r));
      pos.needsUpdate = true;
    },
  };
}

/** A rigid-body chain (src/chain.ts) under `parent`, one node per body; set(q) poses it. */
function chainRig(bodies: THREE.BufferGeometry[][], chain: Chain, parent: THREE.Object3D, root: THREE.Matrix4, opts: Opts = {}) {
  const nodes = chain.map(() => {
    const n = new THREE.Object3D();
    n.matrixAutoUpdate = false;
    parent.add(n);
    return n;
  });
  const pieces: Piece[] = bodies.flatMap((g, i) => (g.length ? [{ node: nodes[i], parts: { solids: g, wires: [] }, ...opts }] : []));
  const mats = chain.map(() => new THREE.Matrix4());
  return {
    pieces,
    nodes,
    mats,
    set(q: number[]) {
      chainPose(chain, q, root, mats).forEach((m, i) => {
        nodes[i].matrix.copy(m);
        nodes[i].matrixWorldNeedsUpdate = true;
      });
    },
  };
}

/** The chain's body meshes (scans/cad/<robot>/), or null if any file is missing or fails to load. */
async function loadChain(chain: Chain, files: Record<string, string>): Promise<THREE.BufferGeometry[][] | null> {
  const urls = chain.map((b) => (b.file ? modelUrl(b.file, files) : null));
  if (chain.some((b, i) => b.file && !urls[i])) {
    console.warn(`A ${chain[0].link} link file is missing; drawing the stand-in.`);
    return null;
  }
  try {
    return await Promise.all(urls.map((u, i) => (u ? loadModelGeometries(u, chain[i].file!, 1, false) : [])));
  } catch (err) {
    console.warn('Could not load a robot link file; drawing the stand-in.', err);
    return null;
  }
}

/** The Panther base (scans/cad/rodeo/panther-0.glb), or null to draw the stand-in. */
async function loadPanther(files: Record<string, string>): Promise<THREE.BufferGeometry[] | null> {
  const url = modelUrl('panther-0.glb', files);
  if (!url) return null;
  return loadModelGeometries(url, 'panther-0.glb', 1, false).catch((err) => {
    console.warn('Could not load panther-0.glb; drawing the stand-in.', err);
    return null;
  });
}

/** A body on the floor at (x, z), turned yaw from its slot's heading, from a keyed [x, z, yaw]. */
const placeBase = (n: THREE.Object3D, [x, z, yaw]: number[]) => {
  n.position.set(x, 0, z);
  n.rotation.y = yaw;
  n.updateMatrix();
};

const FACE_X = 0; // placeBase yaws: facing +x
const FACE_WALL = Math.PI / 2; // facing -z
const FACE_ROOM = -Math.PI / 2; // facing +z

// TIAGo's arm (torso lift, then arm_1..7). Poses solved offline (least squares on the official URDF, as in
// milan-website): PAL's tucked "home", above and at the cylinder; carrying and placing on the shelf reuse
// the grasp, lifted or lowered by the torso, so only the base and the torso move.
const TIAGO = {
  home: [0.15, 0.2, -1.34, -0.2, 1.94, -1.57, 1.37, 0],
  above: [0.2, 0.551, -1.571, -0.959, 2.356, 0.272, 1.267, 0.605],
  grasp: [0.2, 0.987, -1.264, -1.667, 2.287, 0.681, 1.257, 0.736], // gripper 0.6 m ahead, 0.15 m left, 0.8 m up
};
const torsoAt = (q: number[], lift: number) => [lift, ...q.slice(1)];
const TIAGO_TOOL = V(0, 0, 0.193); // between the fingertips, in arm_7's frame

/**
 * PUPPET (arXiv 2611.26350): a remote user in VR controls the physical TIAGo through its synchronized
 * virtual replica (blue, floating above), and every trial is recorded and validated. The paper's task:
 * from its home pose 1.7 m away, TIAGo drives to the table, the arm unfolds and grasps the plastic
 * cylinder, the torso lifts it, the base turns to the shelf, the torso lowers it onto the middle board,
 * the arm tucks and it drives home. The replica moves a moment ahead (the user acts in VR, the robot
 * follows; command pulses flow down); the trial log fills per step, then a tick. Joint by joint from the
 * official URDF (src/chain.ts), mechanism and motion from milan-website.
 */
function puppetStory(bodies: THREE.BufferGeometry[][] | null): Story {
  const { root, pieces, add } = storyKit();
  const { top, tableZ, cylinder, home, shelf, boards } = PUPPET;
  const chain = TIAGO_CHAIN as Chain;
  // Without the link files, the code stand-in rides on the base (arm tucked).
  const robotBodies = bodies ?? [tiago().solids.map((g) => g.clone().rotateY(Math.PI / 2).applyMatrix4(Z_UP_TO_Y_UP.clone().invert())), ...chain.slice(1).map(() => [])];
  // At the table the cylinder is 0.6 m ahead and 0.15 m to TIAGo's left; at the shelf (+x) likewise.
  const atTable = [cylinder.x + 0.15, cylinder.z + 0.6, FACE_WALL];
  const atShelf = (back: number) => [shelf.x - 0.6 - back, shelf.z + 0.15, FACE_X];
  const BASE: [number, number[]][] = [
    [0, [home.x, home.z, FACE_WALL]],
    [1.6, atTable],
    [3.1, atTable],
    [3.9, [0.05, 0.3, 0.25 * Math.PI]],
    [4.6, [0.15, shelf.z + 0.15, FACE_X]],
    [5.0, atShelf(0)], // the cylinder over the middle board
    [5.5, atShelf(0)],
    [5.9, atShelf(0.25)],
    [6.7, atShelf(0.25)],
    [7.3, [0.05, 0.6, 0.25 * Math.PI]],
    [7.8, [home.x, home.z, FACE_WALL]],
  ];
  const lift = torsoAt(TIAGO.grasp, 0.35);
  const place = torsoAt(TIAGO.grasp, 0.2 + (boards[2] + 0.02 - top)); // the cylinder's base on the board
  const ARM: [number, number[]][] = [
    [1.6, TIAGO.home], [2.1, TIAGO.above], [2.5, TIAGO.grasp], [2.7, TIAGO.grasp], [3.1, lift],
    [5.0, lift], [5.4, place], [5.9, place], [6.7, TIAGO.home],
  ];

  // The real lab: TIAGo (with its OptiTrack cluster on the base) and the cylinder.
  const base = new THREE.Object3D();
  base.matrixAutoUpdate = false;
  root.add(base);
  const rig = chainRig(robotBodies, chain, base, Z_UP_TO_Y_UP, { crease: 45 });
  pieces.push(...rig.pieces);
  const cluster: ModelParts = { solids: [], wires: [] };
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + 0.3;
    const tip = V(-0.16 + 0.05 * Math.cos(a), 0.33 + (i % 2) * 0.02, 0.05 * Math.sin(a));
    cluster.wires.push(-0.16, 0.3, 0, ...tip.toArray());
    cluster.solids.push(new THREE.SphereGeometry(0.008, 8, 6).translate(tip.x, tip.y, tip.z));
  }
  add(base, cluster);
  const cyl = add(root, puppetCylinder(), { crease: 40 });

  // The VR replica, scaled down above the setup (under the truss): table, shelf, TIAGo, cylinder, in blue.
  const k = 0.32;
  const replica = new THREE.Object3D();
  replica.position.set(0.1, 2.0, -0.6);
  replica.scale.setScalar(k);
  root.add(replica);
  const blue: Opts = { color: BLUE, thin: true, crease: 85 };
  add(replica, {
    solids: [
      bx(1.2, 0.03, 0.6, 0, top - 0.03, tableZ),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => bx(0.04, top - 0.03, 0.04, sx * 0.54, 0, tableZ + sz * 0.24))),
      ...boards.map((y) => bx(0.4, 0.02, 0.8, shelf.x, y, shelf.z)),
    ],
    wires: [-0.7, 0, -1.3, 1.6, 0, -1.3, 1.6, 0, -1.3, 1.6, 0, 1.3, 1.6, 0, 1.3, -0.7, 0, 1.3, -0.7, 0, 1.3, -0.7, 0, -1.3], // the virtual floor
  }, blue);
  const twinBase = new THREE.Object3D();
  twinBase.matrixAutoUpdate = false;
  replica.add(twinBase);
  const twin = chainRig(robotBodies, chain, twinBase, Z_UP_TO_Y_UP, blue);
  pieces.push(...twin.pieces);
  const twinCyl = add(replica, { solids: [new THREE.CylinderGeometry(0.035, 0.035, 0.12, 16).translate(0, 0.06, 0)], wires: [] }, blue);
  const toWorld = (p: THREE.Vector3) => p.clone().multiplyScalar(k).add(replica.position);
  // Commands from VR down to the robot.
  const pulses = [0, 1, 2].map(() => add(root, ball(PULSE), DATA));
  // The trial log beside the replica, facing the default view: a row per step, then a tick.
  const u = V(1, 0, -1).normalize();
  const L = toWorld(V(2.2, 1.3, 0));
  const rows = [0, 1, 2, 3].map((i) => {
    const a = L.clone().add(V(0, -0.07 * i, 0));
    return add(root, lines([...a.toArray(), ...a.clone().addScaledVector(u, i === 3 ? 0.1 : 0.17).toArray()]), { ...SIGN, weight: 1.4 });
  });
  const t0 = L.clone().add(V(0.02, -0.34, 0));
  const t1 = t0.clone().addScaledVector(u, 0.04).add(V(0, -0.04, 0));
  const tick = add(root, lines([...t0.toArray(), ...t1.toArray(), ...t1.toArray(), ...t1.clone().addScaledVector(u, 0.07).add(V(0, 0.1, 0)).toArray()]), { ...SIGN, weight: 1.8 });

  /** Poses the base and arm at `time`; the cylinder's base (on the table, held, or on the shelf) into `out`. */
  const onTable = cylinder.clone().setY(top);
  const tip = new THREE.Vector3();
  const pose = (n: THREE.Object3D, r: ReturnType<typeof chainRig>, time: number, out: THREE.Vector3) => {
    placeBase(n, keyed(BASE, time));
    r.set(keyed(ARM, time));
    return out.copy(TIAGO_TOOL).applyMatrix4(r.mats[8]).applyMatrix4(n.matrix).setY(out.y - 0.06);
  };
  const onShelf = pose(base, rig, 5.5, new THREE.Vector3());
  const cylAt = (n: THREE.Object3D, r: ReturnType<typeof chainRig>, time: number, out: THREE.Vector3) => {
    pose(n, r, time, tip);
    return out.copy(time < 2.5 ? onTable : time < 5.5 ? tip : onShelf);
  };
  const LEAD = 0.2; // the replica moves this far ahead: the user acts in VR, the robot follows
  const head = new THREE.Vector3();
  const from = new THREE.Vector3();
  const update = (tt: number) => {
    const time = loopT(tt);
    cylAt(base, rig, time, cyl.position);
    cylAt(twinBase, twin, loopT(time + LEAD), twinCyl.position);
    head.set(base.position.x, 1.15, base.position.z);
    from.copy(toWorld(V(twinBase.position.x, 0.6, twinBase.position.z)));
    pulses.forEach((p, i) => {
      const f = ((time + i * 0.2) % 0.6) / 0.45; // one every 0.2 s, 0.45 s on the way
      p.visible = f < 1;
      p.position.copy(from).lerp(head, clamp01(f));
    });
    [1.6, 2.5, 5.0, 5.5].forEach((at, i) => (rows[i].visible = time > at));
    tick.visible = time > 6.0;
  };
  root.userData.puppet = { base, rig, tool: TIAGO_TOOL }; // for src/stories.test.ts
  return { root, pieces, key: 5.3, update }; // placing the cylinder on the shelf
}

// ALFRED's WidowX 250 6DOF (official URDF, split per body: scans/cad/alfred/). The Kodak mini projector
// (98 × 98 × 21 mm, lens on an edge) replaces the gripper on a printed bracket, lens along the gripper's x.
const WX_SLEEP = [0, -1.85, 1.55, 0, 0.8, 0]; // folded, the projector tucked down by the base
const WX_LENS = V(0.146, 0, 0.02); // the lens, in the gripper body's frame
const WX_X = V(1, 0, 0);
const DOWN = V(0, -1, 0);
const THROW = 0.3; // lens above the desk while projecting (README: the tool ~0.30 m above the base)
const IMAGE = [0.11, 0.075]; // half-size of the projected image on the desk (estimate: the throw ratio isn't given)
const OFFSET = V(0.2, 0, -0.1); // the image, beside the tracked object (within the arm's 0.3 m reach)

/** Code stand-ins for the arm's bodies (only if the link files are missing), in their URDF frames. */
function widowxStandIn(): THREE.BufferGeometry[][] {
  const seg = (b: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, b.length(), 12).translate(0, b.length() / 2, 0);
    return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().normalize()));
  };
  return [
    [bx(0.12, 0.04, 0.12).rotateX(Math.PI / 2)],
    [new THREE.CylinderGeometry(0.035, 0.035, 0.04, 16).rotateX(Math.PI / 2)],
    [seg(V(0.0498, 0, 0.25), 0.02)],
    [seg(V(0.175, 0, 0), 0.018)],
    [seg(V(0.075, 0, 0), 0.016)],
    [seg(V(0.065, 0, 0), 0.016)],
    [bx(0.04, 0.03, 0.04)],
  ];
}

/**
 * ALFRED (AIfred, arXiv 2609.38737 and its README): the student writes on the sheet and points at it;
 * the overhead camera captures that spot (finger held still), the PC's AI (Gemini) makes hints, and the
 * arm swings its projector over to cast them on the desk beside the sheet. The projection follows the
 * tracked object the student slides (the arm keeps the projector above it, pointing down); turning the
 * object pages through the hints, lifting it switches mode (here to a generated image); the student
 * finishes on paper. A 14 s loop; the arm is posed joint by joint (IK each frame, src/ik.ts).
 */
function alfredStory(arm: THREE.BufferGeometry[][] | null): Story {
  const { root, pieces, add } = storyKit();
  const { top, paper, paperHalf: [hw, hd], objA, objB, eye, screen } = ALFRED;
  const y = paper.y;
  const PERIOD = 14;
  const chain = WX250S as Chain;
  const base = new THREE.Matrix4().makeTranslation(ALFRED.arm.x, ALFRED.arm.y, ALFRED.arm.z).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)).multiply(Z_UP_TO_Y_UP); // base x towards the desk front
  const rig = chainRig(arm ?? widowxStandIn(), chain, root, base, { crease: 40 });
  pieces.push(...rig.pieces);
  // Projector on its bracket, in the gripper body's frame.
  add(rig.nodes[6], {
    solids: [
      bx(0.03, 0.012, 0.03, 0.035, -0.006, 0.0).rotateX(Math.PI / 2), // printed bracket
      bx(0.098, 0.021, 0.098, 0.092, -0.0105, 0.02).rotateX(Math.PI / 2).translate(0, 0.02, 0.0), // projector body
      new THREE.CylinderGeometry(0.008, 0.008, 0.01, 14).rotateZ(Math.PI / 2).translate(0.142, 0, 0.02), // lens
    ],
    wires: [0.06, 0.012, 0.02, 0.0, 0.03, 0.0], // its cable
  }, { crease: 40 });

  // The sheet: lit by the room (a patch drawn over the truss, which crosses this desk at the room view).
  const [x0, z0, x1, z1] = [paper.x - hw, paper.z - hd, paper.x + hw, paper.z + hd];
  const patch = (w: number, d: number, color: number, order: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, 2 * d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }));
    m.renderOrder = order;
    return m;
  };
  const sheet = patch(hw, hd, PAPER, 8);
  sheet.position.copy(paper);
  root.add(sheet);
  const ON: Opts = { ...SIGN, onTop: true };
  add(root, lines([x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0]), { ...ON, weight: 1.6 });
  // Handwriting: three rows of the problem, then the student's answer; each row is drawn as it is written.
  const zig = (len: number) => Array.from({ length: 9 }, (_, i) => [(len * i) / 8, 0, i % 2 ? 0.006 : -0.006]).flatMap((p, i, a) => (i ? [...a[i - 1], ...p] : []));
  const ROWS: [number, number, number, number][] = [[-0.08, 0.16, 1.3, 1.9], [-0.045, 0.12, 1.9, 2.5], [-0.01, 0.15, 2.5, 3.1], [0.09, 0.1, 12.3, 13.0]]; // dz, length, start, end
  const rowX = paper.x - 0.03; // the writing, on the sheet's right half
  const rows = ROWS.map(([dz, len]) => {
    const n = add(root, lines(zig(len)), { ...ON, weight: 1.3 });
    n.position.set(rowX, y, paper.z + dz);
    return n;
  });
  const pen = add(root, lines([0, 0, 0, 0.03, 0.13, 0.07]), { ...ON, weight: 1.6 }); // the pen, as it writes
  // Pointing: a finger held still over the problem; the camera captures that region.
  const finger = add(root, { solids: [new THREE.SphereGeometry(0.01, 10, 8)], wires: [0, 0, 0, 0.05, 0.12, 0.13, 0.05, 0.12, 0.13, 0.05, 0.12, 0.2] }, { ...ON, weight: 2.4 }); // fingertip, finger, hand
  finger.position.set(paper.x + 0.05, y + 0.01, paper.z - 0.05);
  const camera = scanner(add, root, eye, [rowX - 0.01, paper.z - 0.11, rowX + 0.18, paper.z + 0.01], y);
  // The AI step: the capture to the PC (monitor) and the answer on to the projector.
  const toPC = add(root, ball(PULSE), DATA);
  const toArm = add(root, ball(PULSE), DATA);
  // The tracked object (OptiTrack marker cluster on a puck) the student slides, turns and lifts.
  const obj = new THREE.Object3D();
  root.add(obj);
  const puck: ModelParts = { solids: [new THREE.CylinderGeometry(0.035, 0.035, 0.025, 20).translate(0, 0.0125, 0)], wires: [] };
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + 0.4;
    const tip = V(0.05 * Math.cos(a), 0.05 + 0.012 * i, 0.05 * Math.sin(a));
    puck.wires.push(0, 0.025, 0, ...tip.toArray());
    puck.solids.push(new THREE.SphereGeometry(0.008, 8, 6).translate(tip.x, tip.y, tip.z));
  }
  add(obj, puck, { crease: 40 });
  // The projection: a cone of light from the lens, the lit image (over the truss) and what it shows.
  const proj = new THREE.Object3D();
  root.add(proj);
  const [iw, id] = IMAGE;
  const corners = [V(-iw, 0, -id), V(iw, 0, -id), V(iw, 0, id), V(-iw, 0, id)];
  const coneTop = V(0, THROW, 0);
  const cone = new THREE.Mesh(
    new THREE.BufferGeometry().setFromPoints(corners.flatMap((c, i) => [coneTop, c, corners[(i + 1) % 4]])),
    new THREE.MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
  );
  cone.renderOrder = 9;
  const image = patch(iw, id, LIGHT, 9);
  proj.add(cone, image);
  const edge = corners.flatMap((c, i) => [...c.toArray(), ...corners[(i + 1) % 4].toArray()]);
  add(proj, lines([...edge, ...corners.flatMap((c) => dashed(coneTop, c, 0.03, 0.025))]), { ...ON, weight: 1.3 });
  const at = (x: number, z: number) => [x * iw, 0, z * id];
  const row = (z: number, len: number, from = -0.8) => dashed(V(from * iw, 0, z * id), V((from + len) * iw, 0, z * id), 0.012, 0.008);
  // Homework mode: hint rows and a boxed formula; page 2: a worked example (a sketch and two rows).
  const hints = [row(-0.6, 1.3), row(-0.25, 1.0), row(0.1, 1.4)].map((w) => add(proj, lines(w), { ...ON, weight: 1.4 }));
  const formula = add(proj, lines([...at(0.25, 0.35), ...at(0.8, 0.35), ...at(0.8, 0.35), ...at(0.8, 0.8), ...at(0.8, 0.8), ...at(0.25, 0.8), ...at(0.25, 0.8), ...at(0.25, 0.35), ...at(0.35, 0.58), ...at(0.7, 0.58)]), { ...ON, weight: 1.4 });
  const page2 = add(proj, lines([...at(-0.75, 0.6), ...at(-0.15, 0.6), ...at(-0.15, 0.6), ...at(-0.15, -0.5), ...at(-0.15, -0.5), ...at(-0.75, 0.6), ...row(-0.3, 0.9, -0.05), ...row(0.2, 0.7, -0.05)]), { ...ON, weight: 1.4 });
  // Generate-image mode (after the lift): a framed picture, hills and a sun.
  const picture = add(proj, lines([
    ...at(-0.7, -0.7), ...at(0.7, -0.7), ...at(0.7, -0.7), ...at(0.7, 0.7), ...at(0.7, 0.7), ...at(-0.7, 0.7), ...at(-0.7, 0.7), ...at(-0.7, -0.7),
    ...at(-0.7, 0.5), ...at(-0.3, -0.1), ...at(-0.3, -0.1), ...at(0.05, 0.3), ...at(0.05, 0.3), ...at(0.3, 0.0), ...at(0.3, 0.0), ...at(0.7, 0.45),
    ...Array.from({ length: 12 }, (_, i) => [0.4 + 0.12 * Math.cos((i / 12) * 2 * Math.PI), -0.35 + 0.17 * Math.sin((i / 12) * 2 * Math.PI)]).flatMap((p, i, a) => [...at(p[0], p[1]), ...at(a[(i + 1) % 12][0], a[(i + 1) % 12][1])]),
  ]), { ...ON, weight: 1.4 });

  // The object's path: at A; slid to B (8.4-9.6 s), turned (9.6-10.8 s), lifted and set down
  // (10.8-12.2 s); back to A as the session closes (13.2-14 s).
  const OBJ: [number, number[]][] = [
    [8.4, [objA.x, objA.z, 0, 0]], [9.6, [objB.x, objB.z, 0, 0]], [10.8, [objB.x, objB.z, Math.PI / 2, 0]],
    [11.4, [objB.x, objB.z, Math.PI / 2, 0.12]], [12.2, [objB.x, objB.z, Math.PI / 2, 0]], [13.2, [objB.x, objB.z, Math.PI / 2, 0]],
    [14, [objA.x, objA.z, 0, 0]],
  ];
  const aim = new THREE.Vector3();
  const lens = new THREE.Vector3();
  const update = (t: number) => {
    const time = ((t % PERIOD) + PERIOD) % PERIOD;
    const [ox, oz, turn, lift] = keyed(OBJ, time);
    obj.position.set(ox, top + lift, oz);
    obj.rotation.y = turn;
    // The arm: asleep, out to the image beside the object (5.0-6.4 s), following it, back (13.2-14 s).
    aim.set(ox + OFFSET.x, y + THROW, oz + OFFSET.z);
    const out = smooth((time - 5.0) / 1.4) * (1 - smooth((time - 13.2) / 0.7));
    const q = out > 0 ? solveReach(chain, base, [Math.atan2(aim.x - ALFRED.arm.x, aim.z - ALFRED.arm.z), -0.2, 0.4, 0, 1.3, 0], [0, 1, 2, 4], { body: 6, tool: WX_LENS, target: aim, axis: WX_X, dir: DOWN }, 16) : WX_SLEEP;
    rig.set(WX_SLEEP.map((s, i) => s + (q[i] - s) * out));
    lens.copy(WX_LENS).applyMatrix4(rig.mats[6]);
    // Writing, then the answer.
    rows.forEach((r, i) => {
      const [, , t0, t1] = ROWS[i];
      r.visible = time > t0;
      r.scale.x = Math.max(0.001, clamp01((time - t0) / (t1 - t0)));
    });
    const writing = ROWS.find(([, , t0, t1]) => time > t0 && time < t1);
    pen.visible = !!writing;
    if (writing) pen.position.set(rowX + writing[1] * clamp01((time - writing[2]) / (writing[3] - writing[2])), y, paper.z + writing[0]);
    // Pointing and the capture.
    finger.visible = time > 3.3 && time < 4.7;
    camera.show(time > 3.6 && time < 4.7);
    camera.sweep((time - 3.6) / 1.1);
    toPC.visible = time > 4.7 && time < 5.3;
    fly(eye, screen, (time - 4.7) / 0.6, 0.15, toPC.position);
    toArm.visible = time > 5.6 && time < 6.3;
    fly(screen, lens, (time - 5.6) / 0.7, 0.2, toArm.position);
    // The projection, under the lens while it is on.
    proj.visible = time > 6.4 && time < 13.2;
    proj.position.set(lens.x, y, lens.z);
    hints.forEach((h, i) => (h.visible = time > 6.6 + 0.4 * i && time < 10.2));
    formula.visible = time > 7.8 && time < 10.2;
    page2.visible = time > 10.2 && time < 11.5;
    picture.visible = time > 11.5;
  };
  root.userData.alfred = { rig, lens: () => lens.clone(), period: PERIOD }; // for src/stories.test.ts
  return { root, pieces, key: 8.2, period: PERIOD, update };
}

// RODEO's Panther + ViperX 300S. Arm poses solved offline (least squares on the official URDF): folded
// "sleep", above and at the trash on the floor and carrying it (from milan-website). Over the floor
// iTrash's opening the poses are solved once at build (src/ik.ts), gripper pointing down.
const VX = {
  sleep: [0, -1.88, 1.5, 0, 0.8, 0],
  floorAbove: [0, 0.951, 0.208, 0, 0.411, 0],
  floor: [0, 1.257, -0.01, 0, 0.323, 0],
  carry: [0, -0.772, 0.88, 0, 0.185, 0],
};
const VX_TOOL = V(0.1072, 0, 0); // between the fingertips, in the gripper body's frame
const PANTHER_FLOOR = 0.192; // base_link above the floor (wheel radius)
const PANTHER = new THREE.Matrix4().makeTranslation(0, PANTHER_FLOOR, 0).multiply(Z_UP_TO_Y_UP);
const ARM_MOUNT = PANTHER.clone().multiply(new THREE.Matrix4().makeTranslation(0.2, 0, 0.19)); // on the deck, forward
const RODEO_PERIOD = 10;

/**
 * RODEO (pre-print Sec. IV): the organization's task is cleaning, the robot does it and is paid for it.
 * The Panther undocks and turns to face the room, its ViperX picks a can off the floor; it drives to the
 * floor iTrash past the desk and drops the can through its opening, whose sensor lights up. It
 * submits the job as proof to the DAO (a pulse up to the chain over the desk), a new block is added and
 * it is paid a token. Its battery has run down doing the work, so it drives back to the charger, pays the
 * token for charging, and the battery fills. Joint by joint from the official URDFs (src/chain.ts);
 * mechanism and motion from milan-website.
 */
function rodeoStory(panther: THREE.BufferGeometry[] | null, arm: THREE.BufferGeometry[][] | null): Story {
  const { root, pieces, add } = storyKit();
  const { dock, charger, item, slot, slotR, normal, sensor } = RODEO;
  const robot = new THREE.Object3D();
  robot.matrixAutoUpdate = false;
  root.add(robot);
  if (panther) {
    const body = add(robot, { solids: panther, wires: [] }, { crease: 40 });
    body.matrixAutoUpdate = false;
    body.matrix.copy(PANTHER);
  } else add(robot, rodeo()); // the code stand-in, arm folded
  const rig = chainRig(arm ?? [], VX300S as Chain, robot, ARM_MOUNT, { crease: 40 });
  pieces.push(...rig.pieces);
  const pick = [item.x, item.z - 0.6, FACE_ROOM]; // the can 0.6 m ahead, the arm towards the viewer
  const LANE = 1.55; // strafing past the chair (mecanum wheels), clear of GAME's table
  const atBin = [slot.x, RODEO.bin[3] + 0.475, FACE_WALL]; // front bumper 6.5 cm from the bin's end, the opening straight ahead
  const BASE: [number, number[]][] = [
    [0, [dock.x, dock.z, FACE_WALL]],
    [0.6, [dock.x, 0.8, FACE_WALL]],
    [1.4, pick],
    [2.7, pick],
    [3.0, [item.x, LANE, FACE_ROOM]],
    [3.6, [item.x, LANE, FACE_WALL]], // turns on the spot
    [4.4, [slot.x, LANE, FACE_WALL]],
    [4.8, atBin],
    [6.0, atBin],
    [6.3, [slot.x, LANE, FACE_WALL]],
    [7.2, [dock.x, LANE, FACE_WALL]],
    [7.6, [dock.x, 0.8, FACE_WALL]],
    [8.1, [dock.x, dock.z, FACE_WALL]],
  ];
  // Over the opening, in the robot's frame (it faces +x): gripper pointing down, the can's bottom clear of the panel.
  const ahead = atBin[1] - slot.z;
  const down = { axis: V(1, 0, 0), dir: V(0, -1, 0) };
  const reach = (y: number) => solveReach(VX300S as Chain, ARM_MOUNT, VX.floorAbove, [1, 2, 4], { body: 6, tool: VX_TOOL, target: V(ahead, y, 0), ...down });
  const binAbove = reach(slot.y + 0.3);
  const binDrop = reach(slot.y + 0.14);
  const ARM: [number, number[]][] = [
    [1.4, VX.sleep], [1.9, VX.floorAbove], [2.2, VX.floor], [2.7, VX.carry],
    [4.8, VX.carry], [5.2, binAbove], [5.5, binDrop], [5.7, binDrop], [5.9, binAbove], [6.3, VX.sleep],
  ];
  const trash = add(root, { solids: [new THREE.CylinderGeometry(0.033, 0.033, 0.12, 16)], wires: [] }, { crease: 40 });
  const GRIP = 0.022; // the gripper holds the can this far above its middle
  const RELEASE = 5.6;
  const dropY = slot.y + 0.14 - GRIP;
  // The can's opening: its rim and sensor light up when the can falls through.
  const rim = new THREE.RingGeometry(slotR, slotR + 0.025, 32).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), normal));
  const lit = add(root, { solids: [rim.translate(slot.x + normal.x * 0.01, slot.y + normal.y * 0.01, slot.z)], wires: [] }, { fill: LIGHT, color: INK, onTop: true }); // light: drawn over the panel edge
  const sensorLit = add(root, { solids: [new THREE.CylinderGeometry(0.018, 0.018, 0.054, 14).translate(sensor.x, sensor.y + 0.026, sensor.z)], wires: [] }, { fill: LIGHT, color: INK });
  // The DAO: a chain of blocks over the desk; the newest joins once the proof is verified.
  const S = 0.07;
  const chainY = 1.55;
  const xs = [0.45, 0.27, 0.09, -0.09];
  for (const x of xs) add(root, { solids: [bx(S, S, S, x, chainY, -0.3)], wires: [] }, SIGN);
  const block = add(root, { solids: [bx(S, S, S, -0.27, chainY, -0.3)], wires: [] }, SIGN);
  add(root, lines([...xs, -0.27].slice(1).flatMap((x, i) => [xs[i] - S / 2, chainY + S / 2, -0.3, x + S / 2, chainY + S / 2, -0.3])), SIGN);
  const blockAt = V(-0.27, chainY + S / 2, -0.3);
  const proof = add(root, ball(PULSE), DATA);
  const token = add(root, ball(PULSE), TOKEN);
  // Battery standing on the back of the deck: four cells, filled (ink) by charge.
  const cellY = [0, 1, 2, 3].map((i) => 0.42 + i * 0.055);
  add(robot, { solids: [...cellY.map((y) => bx(0.045, 0.045, 0.045, -0.28, y, 0)), bx(0.02, 0.012, 0.02, -0.28, cellY[3] + 0.045, 0)], wires: [] }, SIGN);
  const cells = cellY.map((y) => add(robot, { solids: [bx(0.047, 0.047, 0.047, -0.28, y - 0.001, 0)], wires: [] }, TOKEN));
  const onTop = V(-0.28, cellY[3] + 0.1, 0);

  const topW = new THREE.Vector3();
  const update = (t: number) => {
    const time = ((t % RODEO_PERIOD) + RODEO_PERIOD) % RODEO_PERIOD;
    placeBase(robot, keyed(BASE, time));
    rig.set(keyed(ARM, time));
    topW.copy(onTop).applyMatrix4(robot.matrix);
    // The can: on the floor, in the gripper, then let go over the opening and falls in (a new one next loop).
    trash.visible = time < RELEASE + 0.3;
    if (time < 2.2) trash.position.set(item.x, 0.06, item.z);
    else if (time < RELEASE) trash.position.copy(VX_TOOL).applyMatrix4(rig.mats[6]).applyMatrix4(robot.matrix).y -= GRIP;
    else {
      const f = clamp01((time - RELEASE) / 0.3); // hidden, it stays put (the zoom frames it); falls from the gripper (at binDrop) to inside the bin, under the panel
      trash.position.set(slot.x, dropY - (dropY - 0.08) * f * f, slot.z);
    }
    lit.visible = sensorLit.visible = time > RELEASE + 0.15 && time < RELEASE + 1.1;
    proof.visible = time > 6.3 && time < 6.9;
    fly(topW, blockAt, (time - 6.3) / 0.6, 0.25, proof.position);
    block.visible = time >= 6.9;
    token.visible = time > 6.9 && time < 8.7;
    if (time < 7.5) fly(blockAt, topW, (time - 6.9) / 0.6, 0.25, token.position);
    else if (time < 8.2) token.position.copy(topW);
    else fly(topW, charger, (time - 8.2) / 0.5, 0.1, token.position);
    const charge = time < 1.4 ? 4 : time < 5.0 ? 3 : time < 8.8 ? 2 : time < 9.3 ? 3 : 4;
    cells.forEach((c, i) => (c.visible = i < charge));
  };
  root.userData.rodeo = { robot, rig, tool: VX_TOOL, period: RODEO_PERIOD }; // for src/stories.test.ts
  return { root, pieces, key: 2.2, period: RODEO_PERIOD, update }; // the gripper at the can
}

// DJESTHESIA's fluid colours: the music's spectrum, low (red), mid (green), high (blue); soft, so the
// site's highlight blue stays distinct.
const BANDS = [new THREE.Color(0xef8a7a), new THREE.Color(0x93d39a), new THREE.Color(0x8fb4ea)];

/** A mocap glove, palm down, fingers towards -z: palm, four fingers and a thumb, three markers on posts. */
function glove(): ModelParts {
  const solids: THREE.BufferGeometry[] = [bx(0.08, 0.025, 0.09)];
  const wires: number[] = [];
  for (const x of [-0.03, -0.01, 0.01, 0.03]) wires.push(x, 0.012, -0.045, x, 0.0, -0.11);
  wires.push(0.04, 0.012, 0.0, 0.08, 0.0, -0.04); // thumb
  for (const [x, z, h] of [[-0.025, 0.02, 0.04], [0.02, 0.025, 0.05], [0.0, -0.025, 0.035]]) {
    wires.push(x, 0.025, z, x, 0.025 + h, z);
    solids.push(new THREE.SphereGeometry(0.009, 8, 6).translate(x, 0.025 + h, z));
  }
  return { solids, wires };
}

/**
 * DJESTHESIA (project video, page and code), on four of the video's six tables: the DJ mixes at the
 * decks; the music's spectrum colours a fluid projected over the tables in front of them (low red, mid
 * green, high blue) and every kick makes it splash (music changes visuals). Turning an EQ knob shifts
 * the colours (0-2 s: the knob changes the music). The DJ's mocap-gloved right hand pushes the fluid
 * around and each kick injects more where the hand is (2-4.5 s: gesture changes visuals). Then the left
 * hand, held in the air, arms the drawing and the right hand draws an EQ curve in the air over the dark
 * panel beside the decks; the panel shows the curve, it goes to the mixer and reshapes the sound, and the
 * fluid's colours follow (4.5-7.5 s: gesture changes music). 120 BPM.
 */
function djStory(): Story {
  const { root, pieces, add } = storyKit();
  const { top, mixer, knob, fluid: [x0, z0, x1, z1], lens, panel: [px, pz, pw, pd] } = DJ;
  const y = top + 0.003;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const BEAT = 0.5;
  // The projection lies on the table top: depth-tested, so the decks, hands, dome and panel edge in front of it
  // hide it; drawn after the solids (transparent, renderOrder) so it tints the table, not what stands on it.
  const ON: Opts = { ...SIGN, over: true };
  // The projected area and the light from the lens overhead.
  const corners = [V(x0, y, z0), V(x1, y, z0), V(x1, y, z1), V(x0, y, z1)];
  add(root, lines([...corners.flatMap((c, i) => [...c.toArray(), ...corners[(i + 1) % 4].toArray()]), ...corners.flatMap((c) => dashed(lens, c, 0.06, 0.06))]), { ...ON, weight: 1.2 });
  // The fluid: soft blobs that drift over the whole top, swell on each kick and take the spectrum's colours.
  const blobs = Array.from({ length: 18 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: BANDS[i % 3], transparent: true, opacity: 0.6, depthWrite: false }));
    m.renderOrder = 9;
    root.add(m);
    return m;
  });
  const splashes = [0, 1].map(() => add(root, lines(dashedArc(0, 0, 0, 1, 0, 2 * Math.PI)), { ...ON, weight: 1.6 }));
  // The dark panel beside the decks (projected), where the drawn EQ curve shows.
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(2 * pw, 2 * pd).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: INK, transparent: true, depthWrite: false }));
  dark.material.userData.theme = { light: INK, dark: 0x000000 }; // dark in both schemes (light #333, dark #000)
  dark.position.set(px, y, pz);
  dark.renderOrder = 10;
  root.add(dark);
  const pc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => V(px + a * pw, y, pz + b * pd));
  add(root, lines(pc.flatMap((c, i) => [...c.toArray(), ...pc[(i + 1) % 4].toArray()])), { ...ON, weight: 1.2 });
  // The knob the DJ turns: a mark on its cap.
  const mark = add(root, lines([0, 0, 0, 0.012, 0, 0]), { ...ON, weight: 2 });
  mark.position.copy(knob).setY(knob.y + 0.018);
  // The gloves (left: knob, then arming; right: pushing the fluid, then drawing).
  const left = add(root, glove(), { crease: 40 });
  const right = add(root, glove(), { crease: 40 });
  // The EQ curve drawn in the air over the panel: dots as the hand passes, then the line through them;
  // the panel shows it (lows and highs up, mids cut) once it is drawn.
  const N = 9;
  const shape = (i: number) => Math.cos((2 * Math.PI * i) / (N - 1));
  const curveX = (i: number) => px - pw * 0.85 + (i / (N - 1)) * pw * 1.7;
  const BASE_H = top + 0.28;
  const curveH = (i: number) => BASE_H + 0.08 * shape(i);
  const dots = Array.from({ length: N }, (_, i) => {
    const d = add(root, ball(0.012), { fill: LIGHT, color: INK });
    d.position.set(curveX(i), curveH(i), pz);
    return d;
  });
  const flat = add(root, lines(dashed(V(curveX(0), BASE_H, pz), V(curveX(N - 1), BASE_H, pz), 0.02, 0.02)), ON); // the flat EQ it reshapes
  const seg = (f: (i: number) => number[]) => Array.from({ length: N - 1 }, (_, i) => [...f(i), ...f(i + 1)]).flat();
  const curve = add(root, lines(seg((i) => [curveX(i), curveH(i), pz])), { ...ON, weight: 1.8 });
  const shown = add(root, lines(seg((i) => [curveX(i), y + 0.001, pz - pd * 0.6 * shape(i)])), { color: LIGHT, over: true, weight: 1.8 }); // on the panel
  const armAt = V(-0.45, top + 0.55, 0.62); // the left hand held in here arms the drawing
  const B = 0.07;
  const cube = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => V(a * B, b * B, c * B).add(armAt))));
  const edges = cube.flatMap((p, i) => cube.slice(i + 1).filter((q) => Math.abs(p.distanceTo(q) - 2 * B) < 1e-6).map((q) => [p, q]));
  const armBox = add(root, lines(edges.flatMap(([p, q]) => dashed(p, q, 0.02, 0.015))), ON);
  const send = add(root, ball(PULSE), DATA); // the curve, to the mixer's EQ

  // Hand paths [time, x, y, z]: the DJ stands at +z, beyond the table's edge.
  const atKnob = [knob.x, knob.y + 0.06, knob.z + 0.06];
  const leftRest = [-0.5, top + 0.2, 0.85];
  const L: [number, number[]][] = [
    [0, atKnob], [2.0, atKnob], [2.4, leftRest], [4.3, leftRest], [4.7, armAt.toArray()], [7.0, armAt.toArray()], [7.6, leftRest], [8, atKnob],
  ];
  const rightRest = [0.55, top + 0.2, 0.85];
  const sweep = (f: number) => [0.95 + 0.5 * Math.sin(f * Math.PI * 2), top + 0.06, 0.05 + 0.3 * Math.sin(f * Math.PI * 2 + 1)];
  const rightAt = (time: number): number[] => {
    if (time < 1.8) return rightRest;
    if (time < 2.2) return keyed([[1.8, rightRest], [2.2, sweep(0)]], time);
    if (time < 4.4) return sweep((time - 2.2) / 2.2);
    if (time < 4.9) return keyed([[4.4, sweep(1)], [4.9, [curveX(0), curveH(0), pz]]], time);
    if (time < 6.3) {
      const f = (time - 4.9) / 1.4;
      const i = f * (N - 1);
      const k = Math.min(N - 2, Math.floor(i));
      return [curveX(0) + (curveX(N - 1) - curveX(0)) * f, curveH(k) + (curveH(k + 1) - curveH(k)) * (i - k), pz];
    }
    return keyed([[6.3, [curveX(N - 1), curveH(N - 1), pz]], [7.2, rightRest]], time);
  };
  const hand = new THREE.Vector3();
  const weights = [0, 0, 0];
  const update = (t: number) => {
    const time = loopT(t);
    const ph = (time % BEAT) / BEAT;
    const kick = Math.exp(-ph * 5);
    left.position.fromArray(keyed(L, time));
    right.position.fromArray(rightAt(time));
    // Knob: turned through the first two seconds (its EQ shifts the spectrum from lows to highs).
    const turn = smooth(time / 2) * (1 - smooth((time - 7.2) / 0.8));
    mark.rotation.y = -turn * 2.4;
    // The spectrum's weights: the knob, then the drawn curve's shape, colour the fluid.
    const eq = smooth((time - 6.4) / 0.6) * (1 - smooth((time - 7.4) / 0.6));
    weights[0] = 0.9 - 0.6 * turn + 0.4 * eq;
    weights[1] = 0.4 + 0.3 * Math.sin(time * 1.3);
    weights[2] = 0.2 + 0.6 * turn - 0.5 * eq;
    // Blobs: drifting, pulled after the hand while it pushes (2.2-4.4 s), swelling on each kick.
    const pushing = time > 2.2 && time < 4.4;
    blobs.forEach((b, i) => {
      const a = i * 2.4 + time * 0.3;
      let bx0 = cx + (x1 - x0) * 0.32 * Math.sin(a + i);
      let bz0 = cz + (z1 - z0) * 0.3 * Math.cos(a * 1.3 + i * 0.7);
      if (pushing && i < 5) {
        hand.fromArray(rightAt(Math.max(2.2, time - 0.12 * (i + 1))));
        const f = smooth((time - 2.2) / 0.4) * (1 - smooth((time - 4.0) / 0.4));
        bx0 += (hand.x - bx0) * f;
        bz0 += (hand.z - bz0) * f;
      }
      b.position.set(bx0, y, bz0);
      const r = (0.3 + 0.08 * (i % 3)) * (1 + 0.25 * kick);
      b.scale.set(r, 1, r * 0.55); // streaks along the tables, inside their edges
      const band = i % 3;
      (b.material as THREE.MeshBasicMaterial).color.copy(BANDS[band]);
      (b.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.5 * Math.min(1, Math.max(0, weights[band]));
    });
    // A splash on each kick: across the fluid, or where the hand is while it pushes.
    splashes.forEach((s, i) => {
      const f = ((time + i * BEAT) % (2 * BEAT)) / (2 * BEAT);
      s.visible = f < 0.8;
      const k = Math.floor((time + i * BEAT) / (2 * BEAT));
      const p = pushing ? rightAt(time - f * 2 * BEAT) : [cx + (x1 - x0) * 0.3 * Math.sin(k * 1.7 + i), y, cz + (z1 - z0) * 0.2 * Math.cos(k * 2.3)];
      s.position.set(p[0], y, p[2]);
      s.scale.setScalar(0.05 + 0.3 * f);
    });
    // Drawing: armed while the left hand is in the box; dots as the right hand passes; the line; sent.
    armBox.visible = time > 4.6 && time < 7.0;
    dots.forEach((d, i) => (d.visible = time > 4.9 + (1.4 * i) / (N - 1) && time < 7.4));
    curve.visible = time > 6.3 && time < 7.4;
    shown.visible = time > 6.3;
    flat.visible = time > 4.8 && time < 7.4;
    send.visible = time > 6.4 && time < 7.0;
    fly(V(curveX(N - 1), curveH(N - 1), pz), V(mixer.x, mixer.y + 0.1, mixer.z), (time - 6.4) / 0.6, 0.1, send.position);
  };
  return { root, pieces, key: 5.9, update }; // drawing the curve, the fluid on the tables
}

/**
 * iTrash (token rewards for automated sorting): an item is held up to the sorting unit; its camera looks
 * at it (sight line), the item goes to the opening for its kind and drops into that bin, the LED strip
 * lights over that bin and the person is paid a token. A can, a bottle and paper, one every 2.67 s.
 */
function itrashStory(): Story {
  const { root, pieces, add } = storyKit();
  // As itrash() in src/models.ts: openings on top of the sorting unit, the camera lens, bin labels.
  const openTop = 0.941;
  const openings = [-0.1, 0.1, 0.31];
  const lens = V(-0.33, 1.01, 0.1);
  const items = [
    add(root, { solids: [new THREE.CylinderGeometry(0.033, 0.033, 0.12, 16)], wires: [] }, { crease: 40 }), // can
    add(root, { solids: [new THREE.CylinderGeometry(0.035, 0.035, 0.15, 16), new THREE.CylinderGeometry(0.012, 0.03, 0.06, 12).translate(0, 0.1, 0)], wires: [] }, { crease: 40 }), // bottle
    add(root, { solids: [bx(0.1, 0.01, 0.14, 0, -0.005).rotateX(-1.2)], wires: [] }), // paper
  ];
  const sight = add(root, lines(dashed(V(0, 0, 0), V(0, 0, 1), 0.035, 0.03)), { ...SIGN, weight: 1.4 });
  // The LED strip along the top lights over the chosen bin (the bin labels are below the front wall's top).
  const lit = [-0.3, 0, 0.3].map((x) => add(root, { solids: [bx(0.28, 0.026, 0.026, x, 0.812, 0.255)], wires: [] }, TOKEN));
  const token = add(root, ball(PULSE), TOKEN);
  const ITEM = STORY_PERIOD / 3;
  const held = V(-0.15, 1.2, 0.42);
  const look = V(-0.22, 1.1, 0.45);
  const tmp = new THREE.Vector3();
  const update = (t: number) => {
    const time = loopT(t);
    const k = Math.floor(time / ITEM);
    const u = time - k * ITEM;
    items.forEach((it, i) => (it.visible = i === k && u < 1.9));
    const it = items[k];
    const over = V(openings[k], openTop + 0.14, -0.02);
    if (u < 0.5) it.position.copy(held).lerp(look, smooth(u / 0.5));
    else if (u < 1.0) it.position.copy(look);
    else if (u < 1.5) fly(look, over, (u - 1.0) / 0.5, 0.06, it.position);
    else it.position.copy(over).setY(over.y - 0.2 * smooth((u - 1.5) / 0.4));
    sight.visible = u > 0.5 && u < 1.0;
    const d = tmp.copy(look).sub(lens);
    sight.position.copy(lens);
    sight.scale.set(1, 1, d.length());
    sight.quaternion.setFromUnitVectors(V(0, 0, 1), d.normalize());
    lit.forEach((l, i) => (l.visible = i === k && u > 1.8));
    token.visible = u > 1.9 && u < 2.6;
    fly(V(openings[k], 0.7, 0.24), V(0.1, 1.1, 0.6), (u - 1.9) / 0.6, 0.15, token.position);
  };
  return { root, pieces, key: 0.8, update };
}

/** GAME (neutral: little detail yet): the projected puck glides across the table from one player's handle to the other's. */
function gameStory(): Story {
  const { root, pieces, add } = storyKit();
  const top = 0.74; // as gameTable() in src/models.ts
  const pucks = [V(-0.5, top + 0.004, -0.15), V(0.5, top + 0.004, 0.18)];
  const disc = add(root, { solids: [new THREE.CylinderGeometry(0.035, 0.035, 0.006, 20).translate(0, 0.003, 0)], wires: [] }, TOKEN);
  const at = (time: number, out: THREE.Vector3) => {
    const h = (time % 4) / 4; // there and back every 4 s, curving one way out and the other way back
    const f = h < 0.5 ? h * 2 : 2 - h * 2;
    out.copy(pucks[0]).lerp(pucks[1], f);
    out.z -= (h < 0.5 ? 0.2 : -0.2) * Math.sin(Math.PI * f);
    return out;
  };
  const update = (t: number) => {
    at(loopT(t), disc.position);
  };
  return { root, pieces, key: 1.0, update };
}

/**
 * BOTZO (project page and build video): an open quadruped to simulate, build and program. The gait runs in
 * simulation first: a blue twin on a checkered floor above the shelf moves a moment ahead. Then the
 * robot does it: it stands up off its stand, turns along the shelf, trots out and back (diagonal legs
 * together, each leg's two bars solved by inverse kinematics for a foot path of a flat stance and a lifted
 * swing, drawn beside its front foot as in the video's sketch), turns back and sits on its stand.
 */
const BOTZO_STEP = 0.5; // seconds per gait cycle
const BOTZO_LIFT = 0.03; // foot lift in the swing

/** BOTZO's body and legs under `parent`; pose(time) places them along the walk. */
function botzoRig(add: Add, parent: THREE.Object3D, opts: Opts = {}) {
  const { hips, thigh: L1, shin: L2 } = BOTZO;
  const dog = add(parent, botzoBody(), { crease: 40, ...opts });
  const legs = hips.map((hip, i) => ({
    hip,
    sx: i % 2 ? 1 : -1,
    sz: i < 2 ? 1 : -1,
    phase: i === 0 || i === 3 ? 0 : 0.5, // trot: diagonal pairs together
    thigh: add(dog, botzoLink(L1), opts),
    shin: add(dog, botzoLink(L2, true), opts),
  }));
  // The walk [time, x, z, yaw, rise], in the setup's frame (the shelf runs along x): stand up, turn
  // along the shelf, trot out, stop, trot back (backwards), turn back, sit on the stand.
  const ALONG = -Math.PI / 2; // facing -x
  const PATH: [number, number[]][] = [
    [0, [0, 0, 0, 0]], [0.5, [0, 0, 0, 0.012]], [1.3, [0, 0, ALONG, 0.012]], [3.5, [-0.55, 0, ALONG, 0.012]],
    [3.9, [-0.55, 0, ALONG, 0.012]], [6.3, [0, 0, ALONG, 0.012]], [7.1, [0, 0, 0, 0.012]], [7.6, [0, 0, 0, 0]],
  ];
  const stepping = (time: number) => smooth((time - 0.5) / 0.2) * (1 - smooth((time - 7.0) / 0.2)) * (time > 3.5 && time < 3.9 ? 0 : 1);
  const DOWN = V(0, -1, 0);
  const knee = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const pose = (time: number) => {
    const [x, z, yaw, rise] = keyed(PATH, time);
    dog.position.set(x, rise, z);
    dog.rotation.y = yaw;
    // Forward speed (along the heading): the stance stride matches it, so the planted feet stay put.
    const [xa, za] = keyed(PATH, time - 0.01);
    const [xb, zb] = keyed(PATH, time + 0.01);
    const v = ((xb - xa) * Math.sin(yaw) + (zb - za) * Math.cos(yaw)) / 0.02;
    const S = (v * BOTZO_STEP) / 2;
    const lift = BOTZO_LIFT * stepping(time);
    for (const g of legs) {
      const p = (time / BOTZO_STEP + g.phase) % 1;
      const swing = p >= 0.5;
      const dz = swing ? -S / 2 + S * ((p - 0.5) / 0.5) : S / 2 - S * (p / 0.5);
      foot.set(g.hip.x + g.sx * 0.02, 0.015 - rise + (swing ? lift * Math.sin(Math.PI * (p - 0.5) / 0.5) : 0), g.hip.z + g.sz * 0.01 + dz);
      // Two-bar IK in the leg's plane (z forward, y up), knee towards the body's middle.
      const tz = foot.z - g.hip.z;
      const ty = foot.y - g.hip.y;
      const D = Math.min(Math.hypot(tz, ty), L1 + L2 - 1e-4);
      const a = Math.atan2(ty, tz) - g.sz * Math.acos(Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
      knee.set(g.hip.x + g.sx * 0.012, g.hip.y + L1 * Math.sin(a), g.hip.z + L1 * Math.cos(a));
      g.thigh.position.copy(g.hip);
      g.thigh.quaternion.setFromUnitVectors(DOWN, dir.subVectors(knee, g.hip).normalize());
      g.shin.position.copy(knee);
      g.shin.quaternion.setFromUnitVectors(DOWN, dir.subVectors(foot, knee).normalize());
    }
    return v;
  };
  return { dog, pose };
}

function botzoStory(): Story {
  const { root, pieces, add } = storyKit();
  const robot = botzoRig(add, root);
  // The simulation: a checkered floor above the shelf along the walk, with the blue twin a moment ahead.
  const sim = new THREE.Object3D();
  sim.position.set(0, 0.5, 0);
  root.add(sim);
  const blue: Opts = { color: BLUE, thin: true, crease: 85 };
  const [gx0, gx1, gz0, gz1, G] = [-0.8, 0.2, -0.2, 0.2, 0.1];
  const grid: number[] = [];
  for (let x = gx0; x <= gx1 + 1e-6; x += G) grid.push(x, 0, gz0, x, 0, gz1);
  for (let z = gz0; z <= gz1 + 1e-6; z += G) grid.push(gx0, 0, z, gx1, 0, z);
  add(sim, lines(grid), { color: BLUE });
  const twin = botzoRig(add, sim, blue);
  const LEAD = 0.6; // the simulation runs the gait first
  // The foot path beside the front-left foot: flat stance, lifted swing (the video's sketch).
  const fl = BOTZO.hips[0];
  const PATH_S = 0.08;
  const loop: number[] = [];
  const at = (k: number) => {
    const f = k / 16;
    return [fl.x - 0.05, 0.015 + BOTZO_LIFT * Math.sin(Math.PI * f), fl.z + 0.01 - PATH_S / 2 + PATH_S * f];
  };
  for (let k = 0; k < 16; k++) loop.push(...at(k), ...at(k + 1));
  loop.push(fl.x - 0.05, 0.015, fl.z + 0.01 + PATH_S / 2, fl.x - 0.05, 0.015, fl.z + 0.01 - PATH_S / 2);
  const footPath = add(robot.dog, lines(loop), { ...SIGN, weight: 1.4 });
  const update = (t: number) => {
    const time = loopT(t);
    const v = robot.pose(time);
    twin.pose(loopT(time + LEAD));
    footPath.visible = Math.abs(v) > 0.05;
  };
  return { root, pieces, key: 2.4, update }; // trotting along the shelf
}

/**
 * ONCE: the arm opens the microwave, puts the tray in, closes the door and turns the timer dial; after
 * 5 s of cooking (light on, dial winding back) it opens the door, takes the tray back to the table and
 * shuts the door. The arm (Kinova-style: base yaw, shoulder and elbow, a spherical wrist) is solved each
 * frame for its gripper's pose, so it follows the handle round the door's arc. Layout: ONCE in models.ts.
 */
function onceStory(): Story {
  const { root, pieces, add } = storyKit();
  const { top, hinge } = ONCE;
  const [L1, L2, L3] = [0.41, 0.37, 0.14]; // upper arm, forearm, wrist centre to grasp point
  const S = ONCE.base.clone().setY(top + ONCE.shoulder);
  const UP = V(0, 1, 0);
  const cylY = (r: number, l: number, y0 = 0) => new THREE.CylinderGeometry(r, r, l, 18).translate(0, y0 + l / 2, 0);
  const cylZ = (r: number, l: number) => new THREE.CylinderGeometry(r, r, l, 20).rotateX(Math.PI / 2);

  // Door (hinge frame: closed it runs along -z, outer face at -x), its handle and window.
  const door = add(root, {
    solids: [bx(0.025, 0.26, 0.32, -0.0125, 0, -0.16), cylY(0.008, 0.13, 0.065).translate(-0.045, 0, -0.29),
      ...[0.08, 0.18].map((y) => bx(0.022, 0.012, 0.012, -0.035, y, -0.29))],
    wires: [-0.026, 0.05, -0.04, -0.026, 0.05, -0.24, -0.026, 0.05, -0.24, -0.026, 0.21, -0.24, -0.026, 0.21, -0.24, -0.026, 0.21, -0.04, -0.026, 0.21, -0.04, -0.026, 0.05, -0.04],
  });
  door.position.copy(hinge);
  const light = add(door, { solids: [bx(0.002, 0.16, 0.2, -0.027, 0.05, -0.14)], wires: [] }, { fill: LIGHT, color: INK });
  // Timer dial: a knob with a ridge to grip, which is also its pointer.
  const dial = add(root, { solids: [cylY(0.022, 0.02).rotateZ(Math.PI / 2).translate(0.01, 0, 0), bx(0.025, 0.034, 0.008, -0.0325, -0.017)], wires: [] }, { crease: 40 });
  dial.position.copy(ONCE.dial);
  // Tray (origin: bottom centre) with a bowl and a fin at its -x edge for the gripper.
  const tray = add(root, { solids: [bx(0.18, 0.012, 0.18), new THREE.CylinderGeometry(0.06, 0.05, 0.05, 20).translate(0, 0.037, 0), bx(0.06, 0.05, 0.008, -0.1, 0.012)], wires: [] }, { crease: 40 });
  const GRASP = V(-0.115, 0.04, 0); // fin grasp point from the tray's origin

  // Arm: shoulder housing, upper arm, elbow housing, forearm, wrist and gripper (two fingers).
  const shoulder = add(root, { solids: [cylZ(0.055, 0.11)], wires: [] });
  const upper = add(root, { solids: [cylY(0.045, L1)], wires: [] });
  const elbow = add(root, { solids: [cylZ(0.048, 0.1)], wires: [] });
  const fore = add(root, { solids: [cylY(0.038, L2)], wires: [] });
  const hand = add(root, { solids: [new THREE.SphereGeometry(0.042, 16, 10), cylY(0.034, 0.07), bx(0.1, 0.02, 0.035, 0, 0.07)], wires: [] }, { crease: 40 });
  const fingers = [-1, 1].map(() => add(hand, { solids: [bx(0.012, 0.065, 0.022, 0, 0.09)], wires: [] }));
  shoulder.position.copy(S);
  upper.position.copy(S);

  // Gripper poses: g grasp point, d pointing, f the fingers' axis (perpendicular to d).
  type Pose = { g: THREE.Vector3; d: THREE.Vector3; f: THREE.Vector3 };
  const pose = (g: THREE.Vector3, d: THREE.Vector3, f: THREE.Vector3): Pose => ({ g, d: d.normalize(), f: f.normalize() });
  const AIM = V(0.966, -0.259, 0); // tipped 15° down: the gripper clears the desk at the tray
  const Z = V(0, 0, 1);
  const handleAt = (a: number, out: Pose) => {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const h = ONCE.handle;
    out.g.set(hinge.x + h.x * c + h.z * sn, hinge.y + h.y, hinge.z - h.x * sn + h.z * c);
    out.d.set(c, 0, -sn); // into the door
    out.f.set(sn, 0, c); // fingers either side of the upright bar
    return out;
  };
  const newPose = (): Pose => pose(V(0, 0, 0), V(1, 0, 0), V(0, 0, 1));
  const back = (p: Pose, by: number) => pose(p.g.clone().addScaledVector(p.d, -by), p.d.clone(), p.f.clone());
  const OPEN = THREE.MathUtils.degToRad(95);
  const H0 = handleAt(0, newPose());
  const H1 = handleAt(OPEN, newPose());
  const REST = pose(V(-0.55, top + 0.6, -0.15), V(0.5, -0.87, 0), Z.clone()); // raised clear of the oven
  const OUTSIDE = pose(V(-0.4, top + 0.22, 0.26), V(0.7, -0.2, -0.7), V(0.7, 0, 0.7)); // round the open door's free edge
  const ABOVE = pose(V(-0.25, top + 0.34, 0.02), AIM.clone(), Z.clone()); // between the door and the tray, not over the base
  const atTray = (c: THREE.Vector3) => pose(c.clone().add(GRASP), AIM.clone(), Z.clone());
  const HOME = atTray(ONCE.tray);
  const LIFT = atTray(ONCE.tray.clone().setY(top + 0.045));
  const DOORWAY = atTray(V(-0.13, top + 0.03, ONCE.oven.z)); // tray just outside the opening
  const IN = atTray(ONCE.oven);
  const CLEAR = pose(V(-0.235, IN.g.y + 0.01, IN.g.z), AIM.clone(), Z.clone()); // gripper out of the cavity
  const DIAL = pose(ONCE.dial.clone().add(V(-0.035, 0, 0)), V(1, 0, 0), Z.clone()); // on the ridge
  const TURN = THREE.MathUtils.degToRad(110);
  const COOK = 5;
  const [GAP_OPEN, GAP_BAR, GAP_FIN, GAP_RIDGE] = [0.04, 0.014, 0.01, 0.01]; // finger offsets from the axis

  // State, replayed from the loop's start each frame by the plan below.
  const st = { p: newPose(), gap: GAP_OPEN, door: 0, dial: 0, held: false, tray: V(0, 0, 0) };
  const plan: { at: number; dur: number; run: (u: number) => void }[] = [];
  let clock = 0;
  let cur = REST;
  let gap = GAP_OPEN;
  let doorAt = 0;
  const seg = (dur: number, run: (u: number) => void) => {
    plan.push({ at: clock, dur: dur * 0.85, run }); // ponytail: one pace knob for every move
    clock += dur * 0.85;
  };
  const blend = (a: Pose, b: Pose, f: number, out: Pose) => {
    out.g.lerpVectors(a.g, b.g, f);
    out.d.lerpVectors(a.d, b.d, f).normalize();
    out.f.lerpVectors(a.f, b.f, f);
    out.f.addScaledVector(out.d, -out.f.dot(out.d)).normalize();
  };
  const go = (to: Pose, dur: number) => {
    const from = cur;
    seg(dur, (u) => blend(from, to, smooth(u), st.p));
    cur = to;
  };
  const grip = (to: number) => {
    const [from, at] = [gap, cur];
    seg(0.15, (u) => {
      blend(at, at, 0, st.p);
      st.gap = from + (to - from) * smooth(u);
    });
    gap = to;
  };
  const swing = (to: number, dur: number) => {
    const from = doorAt;
    seg(dur, (u) => handleAt((st.door = from + (to - from) * smooth(u)), st.p));
    cur = handleAt(to, newPose());
    doorAt = to;
  };
  const hold = (on: boolean) =>
    seg(0, () => {
      st.held = on;
      if (!on) st.tray.copy(st.p.g).sub(GRASP);
    });
  const openDoor = () => {
    go(back(H0, 0.08), 0.8);
    go(H0, 0.25);
    grip(GAP_BAR);
    swing(OPEN, 1.2);
    grip(GAP_OPEN);
    go(back(H1, 0.08), 0.25);
  };
  const shutDoor = () => {
    go(OUTSIDE, 0.5);
    go(back(H1, 0.08), 0.45);
    go(H1, 0.25);
    grip(GAP_BAR);
    swing(0, 1.0);
    grip(GAP_OPEN);
    go(back(H0, 0.08), 0.25);
  };
  // (1) open the door; (2) tray from the table into the oven; (3) shut the door, turn the timer.
  openDoor();
  go(OUTSIDE, 0.5);
  go(ABOVE, 0.4);
  go(back(HOME, 0.08), 0.5);
  go(HOME, 0.25);
  grip(GAP_FIN);
  hold(true);
  go(LIFT, 0.25);
  go(DOORWAY, 0.6);
  const key = clock + 0.4 * 0.85; // reduced motion: the tray going in
  go(IN, 0.8);
  grip(GAP_OPEN);
  hold(false);
  go(CLEAR, 0.4);
  shutDoor();
  go(back(DIAL, 0.05), 0.4);
  go(DIAL, 0.2);
  grip(GAP_RIDGE);
  const turnFrom = cur;
  seg(0.5, (u) => {
    st.dial = TURN * smooth(u);
    blend(turnFrom, turnFrom, 0, st.p);
    st.p.f.set(0, -Math.sin(st.dial), Math.cos(st.dial)); // the fingers roll with the ridge
  });
  cur = pose(DIAL.g.clone(), DIAL.d.clone(), V(0, -Math.sin(TURN), Math.cos(TURN)));
  grip(GAP_OPEN);
  // (4) cook for 5 s, then the tray back out onto the table and the door shut.
  const cooking = clock;
  go(back(cur, 0.05), 0.2);
  go(REST, 0.7);
  seg((cooking + COOK - clock) / 0.85 - 1.05, () => {});
  openDoor();
  go(OUTSIDE, 0.5);
  go(CLEAR, 0.5);
  go(IN, 0.4);
  grip(GAP_FIN);
  hold(true);
  go(DOORWAY, 0.7);
  go(LIFT, 0.6);
  go(HOME, 0.25);
  grip(GAP_OPEN);
  hold(false);
  go(back(HOME, 0.08), 0.25);
  go(ABOVE, 0.4);
  shutDoor();
  go(REST, 0.7);
  const period = clock;

  const u = V(0, 0, 0);
  const E = V(0, 0, 0);
  const W = V(0, 0, 0);
  const dir = V(0, 0, 0);
  const basis = new THREE.Matrix4();
  const update = (t: number) => {
    const time = ((t % period) + period) % period;
    Object.assign(st, { gap: GAP_OPEN, door: 0, dial: 0, held: false });
    blend(REST, REST, 0, st.p);
    st.tray.copy(ONCE.tray);
    for (const s of plan) {
      if (time < s.at) break;
      s.run(s.dur ? Math.min(1, (time - s.at) / s.dur) : 1);
    }
    const c = (time - cooking) / COOK;
    const on = c >= 0 && c <= 1;
    if (on) st.dial = TURN * (1 - c); // the dial winds back while it cooks
    light.visible = on;
    door.rotation.y = st.door;
    dial.rotation.x = st.dial;
    tray.position.copy(st.held ? u.copy(st.p.g).sub(GRASP) : st.tray);
    // Arm: wrist centre behind the grasp point; base yaw, then shoulder and elbow (elbow up) in that plane.
    W.copy(st.p.g).addScaledVector(st.p.d, -L3);
    u.set(W.x - S.x, 0, W.z - S.z);
    const r = u.length();
    u.divideScalar(r);
    const y = W.y - S.y;
    const D = Math.min(Math.hypot(r, y), L1 + L2 - 1e-4);
    const a = Math.atan2(y, r) + Math.acos(Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
    E.copy(S).addScaledVector(u, L1 * Math.cos(a)).addScaledVector(UP, L1 * Math.sin(a));
    const yaw = Math.atan2(-u.z, u.x);
    shoulder.rotation.y = elbow.rotation.y = yaw;
    elbow.position.copy(E);
    upper.quaternion.setFromUnitVectors(UP, dir.subVectors(E, S).normalize());
    fore.position.copy(E);
    fore.quaternion.setFromUnitVectors(UP, dir.subVectors(W, E).normalize());
    hand.position.copy(W);
    hand.quaternion.setFromRotationMatrix(basis.makeBasis(st.p.f, st.p.d, dir.crossVectors(st.p.f, st.p.d)));
    fingers.forEach((f, i) => (f.position.x = (i ? 1 : -1) * st.gap));
    root.userData.once = { S, E, W, g: st.p.g, d: st.p.d, door: st.door, tray: tray.position };
  };
  return { root, pieces, key, period, update };
}

/** The story for this project's setup (loading any CAD it drives), posed at its key frame. */
export async function buildStory(robot: NonNullable<Project['robot']>, files: Record<string, string>): Promise<Story | null> {
  const story = await (async () => {
    switch (robot.shape) {
      case 'puppet-setup':
        return puppetStory(await loadChain(TIAGO_CHAIN as Chain, files));
      case 'rodeo-station':
        return rodeoStory(await loadPanther(files), await loadChain(VX300S as Chain, files));
      case 'alfred-desk':
        return alfredStory(await loadChain(WX250S as Chain, files));
      case 'dj-booth':
        return djStory();
      case 'itrash':
        return itrashStory();
      case 'game-table':
        return gameStory();
      case 'botzo':
        return botzoStory();
      case 'once-setup':
        return onceStory();
      default:
        return null;
    }
  })();
  story?.update(story.key);
  return story;
}

/** Draws the story into the robot: its hardware highlights with it; pulses and marks keep their colours. */
export function drawStory(story: Story, style: Style, robot: Robot) {
  const highlight: ReturnType<typeof drawSolids>[] = [];
  const tone = (c: number) => (c === INK ? style.ink : c === PAPER ? style.paper : c); // the current colour scheme
  for (const p of story.pieces) {
    const d = drawSolids(p.parts.solids, style, true, p.parts.wires, p.crease ?? 30);
    if (p.weight) {
      d.lines.userData.weight = p.weight;
      d.lines.material.linewidth *= p.weight;
    }
    if (p.onTop) {
      Object.assign(d.lines.material, { depthTest: false, transparent: true }); // transparent: drawn after the truss
      d.lines.renderOrder = 11;
    }
    if (p.over) {
      d.lines.material.transparent = true; // sorted after the projection (renderOrder 9-10), depth-tested
      d.lines.renderOrder = 11;
    }
    if (p.fill !== undefined) (d.faces.material as THREE.MeshBasicMaterial).color.set(tone(p.fill));
    if (p.color !== undefined) {
      d.lines.material.color.set(tone(p.color));
      if (d.hull) {
        const u = (d.hull.material as THREE.ShaderMaterial).uniforms;
        u.color.value.set(tone(p.color));
        if (p.thin) u.width.value *= 0.5;
      }
    } else highlight.push(d);
    p.node.add(d.group);
  }
  robot.extras.add(story.root);
  robot.highlightWith(highlight);
}

/** The story at its key frame as plain parts in the setup's frame (for the icons). */
export function storyKeyFrame(story: Story): ModelParts[] {
  story.update(story.key);
  story.root.updateMatrixWorld(true);
  const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
  const p = new THREE.Vector3();
  return story.pieces.filter((x) => shown(x.node)).map(({ node: n, parts, crease }) => {
    const wires: number[] = [];
    for (let i = 0; i < parts.wires.length; i += 3) wires.push(...p.fromArray(parts.wires, i).applyMatrix4(n.matrixWorld).toArray());
    return { solids: parts.solids.map((g) => g.clone().applyMatrix4(n.matrixWorld)), wires, crease };
  });
}
