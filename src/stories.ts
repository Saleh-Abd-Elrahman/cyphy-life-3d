import * as THREE from 'three';
import { drawSolids, type Style } from './room';
import {
  ALFRED, BOTZO, MODELS, PUPPET, RODEO, botzoLeg, dashed, dashedArc, puppetCylinder, tiago, type CadSlot, type ModelParts,
} from './models';
import { CAD_CREASE, loadModelGeometries, type Robot } from './robots';
import { modelUrl, type Project } from './ui';

// An 8 s looping story on every setup, showing what the project does (from its card, paper and video):
// PUPPET (TIAGo moves the cylinder from table to shelf, driven through its VR replica; the trial is
// logged), ALFRED (the webcam reads the page, the projector writes guidance on it), RODEO (the robot
// cleans up, proves it on-chain, is paid and buys its charge), DJESTHESIA (the DJ's controls drive the
// sound and the projected visuals), iTrash (the camera sorts each item into its bin and pays a token).
// GAME, BOTZO and ONCE have little detail yet: neutral loops (a projected ball between the pucks, a
// trot on the stand, a camera scan). With reduced motion, and in the icons, each holds its key frame.

export const STORY_PERIOD = 8; // seconds per loop
const BLUE = 0x1769d1; // the site's highlight blue (--blue): PUPPET's VR replica
/** Stories drawn in blue: selected, these setups stay in ink so the blue stays distinct (src/main.ts). */
export const BLUE_STORIES = new Set(['puppet-setup']);
const INK = 0x2a2c30;
const PAPER = 0xffffff;

/**
 * Geometry drawn in `node`'s frame. `color` fixes its line colour (not highlighted with the machine);
 * `fill` fills its faces; `thin` halves its silhouette; `weight` scales its line width (marks that must
 * read from the whole-room view); `onTop` draws it over everything (light, e.g. a scan seen through the truss).
 */
type Piece = { node: THREE.Object3D; parts: ModelParts; color?: number; fill?: number; crease?: number; thin?: boolean; weight?: number; onTop?: boolean };
type Opts = Omit<Piece, 'node' | 'parts'>;
export type Story = { root: THREE.Group; pieces: Piece[]; key: number; update(t: number): void };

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
  const ink = new THREE.Color(INK);
  const g = new THREE.BufferGeometry().setAttribute('position', pos);
  g.setAttribute('color', new THREE.Float32BufferAttribute([0.7, 0.7, 0.2, 0.2, 0.1, 0.1, 0.42, 0.42, 0.08].flatMap((a) => [ink.r, ink.g, ink.b, a]), 4));
  g.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 6, 7, 8]);
  [z0, z1, z1, z0].forEach((r, i) => pos.setXYZ(2 * i, x0, y, r).setXYZ(2 * i + 1, x1, y, r));
  pos.setXYZ(8, eye.x, eye.y, eye.z);
  g.computeBoundingBox(); // the eye and the whole rectangle: the marks never leave them
  g.computeBoundingSphere();
  const band = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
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

/**
 * A setup's `moving` CAD slot as one body in the slot's frame (its own rotation applied, not its
 * position), so the story can drive it about; the code stand-in if the file is missing.
 */
async function slotBody(slot: CadSlot, files: Record<string, string>): Promise<ModelParts> {
  const url = modelUrl(slot.file, files);
  if (url) {
    try {
      const g = await loadModelGeometries(url, slot.file, 1, false);
      const solids = [...g, ...(slot.withCad?.solids.map((e) => e.clone()) ?? [])];
      for (const s of solids) s.rotateY(THREE.MathUtils.degToRad(slot.rotation ?? 0));
      return { solids, wires: [], crease: slot.crease ?? CAD_CREASE };
    } catch (err) {
      console.warn(`Could not load ${slot.file}; drawing the stand-in.`, err);
    }
  } else console.warn(`scans/cad/${slot.file} not found; drawing the stand-in.`);
  const [x, y, z] = slot.position;
  const wires = slot.fallback.wires.map((n, i) => n - [x, y, z][i % 3]);
  return { solids: slot.fallback.solids.map((s) => s.clone().translate(-x, -y, -z)), wires };
}
const movingSlot = (shape: NonNullable<NonNullable<Project['robot']>['shape']>) => MODELS[shape]().cad!.find((s) => s.moving)!;

/** A body on the floor at (x, z), turned yaw from its slot's heading, from a keyed [x, z, yaw]. */
const placeBase = (n: THREE.Object3D, [x, z, yaw]: number[]) => {
  n.position.set(x, 0, z);
  n.rotation.y = yaw;
  n.updateMatrix();
};

/**
 * PUPPET (arXiv 2611.26350): a remote user in VR moves the physical TIAGo through its synchronized
 * replica (blue, floating above the setup). The paper's task: from its home pose 1.7 m away, TIAGo drives
 * to the table, takes the plastic cylinder, turns to the shelf and places it on the middle board, then
 * goes home. The replica moves a moment ahead (commands, light pulses, flow down from VR to the robot);
 * the trial log fills step by step and a tick marks the trial recorded.
 */
function puppetStory(body: ModelParts): Story {
  const { root, pieces, add } = storyKit();
  const { top, tableZ, home, shelf, boards } = PUPPET;
  const REACH = 0.42; // the held cylinder, ahead of the base centre
  const atTable = tableZ + 0.3 + 0.28; // base centre when its front meets the table
  const atShelf = shelf.x - 0.2 - 0.3; // base centre facing the shelf (yaw -90°: facing +x)
  const BASE: [number, number[]][] = [
    [0, [home.x, home.z, 0]],
    [1.4, [0, atTable, 0]],
    [2.0, [0, atTable, 0]],
    [2.6, [0, home.z - 0.5, 0]],
    [3.2, [0.1, shelf.z, -Math.PI / 2]],
    [3.9, [atShelf, shelf.z, -Math.PI / 2]],
    [4.7, [atShelf, shelf.z, -Math.PI / 2]],
    [5.3, [0.3, shelf.z, -Math.PI / 2]],
    [6.3, [home.x, home.z, 0]],
  ];
  const robot = new THREE.Object3D();
  robot.matrixAutoUpdate = false;
  root.add(robot);
  add(robot, body, { crease: body.crease });
  const cyl = add(root, puppetCylinder(), { crease: 40 });
  const HELD = 0.9; // the cylinder's base while carried
  const hold = V(0.2, 0, -REACH); // ahead, on the arm's side (TIAGo's right)
  const handAt = (time: number) => {
    placeBase(robot, keyed(BASE, time));
    return hold.clone().applyMatrix4(robot.matrix);
  };
  const onTable = handAt(1.6).setY(top);
  const onShelf = handAt(4.5).setY(boards[2] + 0.02);

  // The VR replica: table, shelf, TIAGo and the cylinder at 0.28 scale, above the setup, in blue.
  const k = 0.32;
  const replica = new THREE.Object3D();
  replica.position.set(0.1, 2.0, -0.6);
  replica.scale.setScalar(k);
  root.add(replica);
  const blue: Opts = { color: BLUE, thin: true, crease: 60 };
  add(replica, {
    solids: [
      bx(1.2, 0.03, 0.6, 0, top - 0.03, tableZ),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => bx(0.04, top - 0.03, 0.04, sx * 0.54, 0, tableZ + sz * 0.24))),
      ...boards.map((y) => bx(0.4, 0.02, 0.8, shelf.x, y, shelf.z)),
    ],
    wires: [-0.7, 0, -1.3, 1.6, 0, -1.3, 1.6, 0, -1.3, 1.6, 0, 1.3, 1.6, 0, 1.3, -0.7, 0, 1.3, -0.7, 0, 1.3, -0.7, 0, -1.3], // the virtual floor
  }, blue);
  const twin = new THREE.Object3D();
  twin.matrixAutoUpdate = false;
  replica.add(twin);
  const t = tiago();
  add(twin, { solids: t.solids.map((g) => g.clone().rotateY(Math.PI)), wires: [] }, blue); // front -z, as the slot's model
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

  /** Where the cylinder is at `time`, with the base `n` posed there. */
  const tmp = new THREE.Vector3();
  const cylAt = (n: THREE.Object3D, time: number, out: THREE.Vector3) => {
    placeBase(n, keyed(BASE, time));
    if (time < 1.6 || time > 7.6) return out.copy(onTable);
    if (time > 4.5) return out.copy(onShelf);
    const y = time < 2.0 ? onTable.y + (HELD - onTable.y) * smooth((time - 1.6) / 0.4)
      : HELD + (onShelf.y - HELD) * smooth((time - 4.1) / 0.4);
    return out.copy(hold).applyMatrix4(n.matrix).setY(y);
  };
  const LEAD = 0.25; // the replica moves this far ahead: the user acts in VR, the robot follows
  const head = new THREE.Vector3();
  const from = new THREE.Vector3();
  const update = (tt: number) => {
    const time = loopT(tt);
    cylAt(robot, time, cyl.position);
    cyl.visible = time < 7.3 || time > 7.6; // the trial resets: the cylinder back on the table
    const ahead = loopT(time + LEAD);
    cylAt(twin, ahead, twinCyl.position);
    head.set(robot.position.x, 1.15, robot.position.z);
    from.copy(toWorld(tmp.set(twin.position.x, 0.6, twin.position.z)));
    pulses.forEach((p, i) => {
      const f = ((time + i * 0.25) % 0.75) / 0.55;
      p.visible = f < 1 && time < 6.4;
      p.position.copy(from).lerp(head, clamp01(f));
    });
    [1.4, 2.0, 3.9, 4.6].forEach((at, i) => (rows[i].visible = time > at && time < 7.6));
    tick.visible = time > 5.0 && time < 7.6;
  };
  return { root, pieces, key: 2.0, update }; // the cylinder taken off the table
}

/**
 * ALFRED: the webcam on the arm reads the handwritten page (its view and a line sweeping the page), then
 * the projector on the arm writes guidance onto the page under the writing, line by line.
 */
function alfredStory(): Story {
  const { root, pieces, add } = storyKit();
  const { page, lens, webcam } = ALFRED;
  const [hw, hd] = [0.105, 0.148];
  const rect = [page.x - hw, page.z - hd, page.x + hw, page.z + hd];
  const y = page.y;
  // The student's handwriting: three zigzag rows at the top of the page.
  const zig = (z: number, len: number) => Array.from({ length: 9 }, (_, i) => V(rect[0] + 0.025 + (len * i) / 8, y, z + (i % 2 ? 0.006 : -0.006)));
  add(root, lines([[-0.11, 0.15], [-0.08, 0.11], [-0.05, 0.14]].flatMap(([dz, len]) => {
    const p = zig(page.z + dz, len);
    return p.slice(1).flatMap((q, i) => [...p[i].toArray(), ...q.toArray()]);
  })), SIGN);
  const camera = scanner(add, root, webcam, rect, y);
  const corners = [V(rect[0], y, rect[1]), V(rect[2], y, rect[1]), V(rect[2], y, rect[3]), V(rect[0], y, rect[3])];
  const beam = add(root, lines(corners.flatMap((c) => dashed(lens, c, 0.03, 0.025))), { ...SIGN, weight: 1.4 });
  const guidance = [[-0.01, 0.16], [0.03, 0.12], [0.07, 0.17], [0.11, 0.09]].map(([dz, len]) =>
    add(root, lines(dashed(V(rect[0] + 0.02, y, page.z + dz), V(rect[0] + 0.02 + len, y, page.z + dz), 0.015, 0.01)), { ...SIGN, weight: 1.6 }),
  );
  const update = (t: number) => {
    const time = loopT(t);
    camera.show(time > 0.3 && time < 2.2);
    camera.sweep((time - 0.3) / 1.9);
    beam.visible = time > 2.6 && time < 7.5;
    guidance.forEach((r, i) => (r.visible = beam.visible && time > 3.0 + 0.8 * i));
  };
  return { root, pieces, key: 5.8, update };
}

/**
 * RODEO (an autonomous robot organization, transparent and accountable): the Panther undocks, drives to
 * a piece of trash on the floor, picks it up and stows it on its deck. It submits the job as proof to
 * the organization's chain (a pulse up to the blocks over the desk), a new block is added and it is paid
 * a token. It drives back to the charger, pays the token for charging, and its battery fills.
 */
function rodeoStory(body: ModelParts): Story {
  const { root, pieces, add } = storyKit();
  const { dock, charger } = RODEO;
  const item = V(-0.3, 0, 1.05); // clear of the chair and of PUPPET next door
  const REACH = 0.62; // the arm's gripper, ahead of the base centre (facing -z before the yaw)
  const BASE: [number, number[]][] = [
    [0, [dock.x, dock.z, 0]],
    [0.7, [dock.x, 0.95, 0]],
    [1.5, [item.x - REACH, item.z, -Math.PI / 2]], // facing +x, the trash ahead
    [2.7, [item.x - REACH, item.z, -Math.PI / 2]],
    [4.2, [item.x - REACH, item.z, -Math.PI / 2]],
    [5.0, [dock.x, 0.95, 0]],
    [5.6, [dock.x, dock.z, 0]],
  ];
  const robot = new THREE.Object3D();
  robot.matrixAutoUpdate = false;
  root.add(robot);
  add(robot, body, { crease: body.crease });
  const trash = add(root, { solids: [new THREE.CylinderGeometry(0.033, 0.033, 0.12, 16).translate(0, 0.06, 0)], wires: [] }, { crease: 40 });
  const grip = V(0, 0.42, -REACH); // in the robot's frame
  const stowed = V(0.08, 0.32, 0.2);
  // The organization's chain over the desk: blocks, and the newest that joins once the proof is checked.
  const S = 0.07;
  const chainY = 1.55;
  const xs = [0.45, 0.27, 0.09, -0.09];
  for (const x of xs) add(root, { solids: [bx(S, S, S, x, chainY, -0.3)], wires: [] }, SIGN);
  const block = add(root, { solids: [bx(S, S, S, -0.27, chainY, -0.3)], wires: [] }, SIGN);
  add(root, lines([...xs, -0.27].slice(1).flatMap((x, i) => [xs[i] - S / 2, chainY + S / 2, -0.3, x + S / 2, chainY + S / 2, -0.3])), SIGN);
  const blockAt = V(-0.27, chainY + S / 2, -0.3);
  const proof = add(root, ball(PULSE), DATA);
  const token = add(root, ball(PULSE), TOKEN);
  // Battery on the back of the deck: four cells, filled (ink) by charge.
  const cellY = [0, 1, 2, 3].map((i) => 0.4 + i * 0.055);
  add(robot, { solids: [...cellY.map((cy) => bx(0.045, 0.045, 0.045, 0, cy, 0.3)), bx(0.02, 0.012, 0.02, 0, cellY[3] + 0.045, 0.3)], wires: [] }, SIGN);
  const cells = cellY.map((cy) => add(robot, { solids: [bx(0.047, 0.047, 0.047, 0, cy - 0.001, 0.3)], wires: [] }, TOKEN));
  const onTop = V(0, cellY[3] + 0.12, 0.3);

  const tip = new THREE.Vector3();
  const topW = new THREE.Vector3();
  const update = (t: number) => {
    const time = loopT(t);
    placeBase(robot, keyed(BASE, time));
    topW.copy(onTop).applyMatrix4(robot.matrix);
    // The trash: on the floor, lifted by the gripper, stowed on the deck, unloaded at the dock.
    trash.visible = time < 7.4;
    if (time < 1.7) trash.position.copy(item);
    else if (time < 2.4) trash.position.copy(item).lerp(tip.copy(grip).applyMatrix4(robot.matrix), smooth((time - 1.7) / 0.7));
    else trash.position.copy(grip).lerp(stowed, smooth((time - 2.4) / 0.4)).applyMatrix4(robot.matrix);
    proof.visible = time > 2.9 && time < 3.5;
    fly(topW, blockAt, (time - 2.9) / 0.6, 0.25, proof.position);
    block.visible = time >= 3.5;
    token.visible = time > 3.5 && time < 6.2;
    if (time < 4.1) fly(blockAt, topW, (time - 3.5) / 0.6, 0.25, token.position);
    else if (time < 5.7) token.position.copy(topW);
    else fly(topW, charger, (time - 5.7) / 0.5, 0.1, token.position);
    const lit = time < 1.5 ? 4 : time < 4.6 ? 3 : time < 6.4 ? 2 : time < 7.1 ? 3 : 4;
    cells.forEach((c, i) => (c.visible = i < lit));
  };
  return { root, pieces, key: 3.8, update };
}

/**
 * DJESTHESIA (tangible multimedia for DJs): the DJ's hands on the controls craft sound and visuals
 * together. A jog wheel turns and the crossfader slides; each beat (120 BPM) goes out as sound (arcs off
 * the audience side of the booth) and as a pulse to the visuals projected on the table beside the decks
 * (as in the project's video), which kick on the beat and change shape with the crossfader (ring on one
 * side, square on the other).
 */
function djStory(): Story {
  const { root, pieces, add } = storyKit();
  const top = 0.74; // as djBooth() in src/models.ts
  const jog = add(root, lines([0, 0, 0, 0.11, 0, 0]), { ...SIGN, weight: 1.8 }); // the platter's mark
  jog.position.set(-0.36, top + 0.091, 0);
  const cap = add(root, { solids: [bx(0.03, 0.016, 0.02)], wires: [] }, TOKEN);
  const floor = V(-0.71, top + 0.003, 0.02); // the table's free end
  const ring = add(root, lines(dashedArc(0, 0, 0, 0.12, 0, 2 * Math.PI)), { ...SIGN, weight: 1.8 });
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => V(x * 0.1, 0, z * 0.1));
  const square = add(root, lines(c.flatMap((p, i) => [...p.toArray(), ...c[(i + 1) % 4].toArray()])), { ...SIGN, weight: 1.8 });
  ring.position.copy(floor);
  square.position.copy(floor);
  const arcs = [0.45, 0.7, 0.95].map((r) => add(root, lines(dashedArc(0, top + 0.12, -0.05, r, Math.PI * 1.25, Math.PI * 1.75)), { ...SIGN, weight: 1.4 }));
  const beat = add(root, ball(PULSE), DATA);
  const mixer = V(0, top + 0.12, 0.05);
  const BEAT = 0.5;
  const update = (t: number) => {
    const time = loopT(t);
    jog.rotation.y = -time * Math.PI; // a slow scratch
    const x = 0.05 * Math.sin((time / STORY_PERIOD) * 2 * Math.PI); // crossfader, one sweep per loop
    cap.position.set(x, top + 0.08, 0.12);
    const ph = (time % BEAT) / BEAT;
    const s = 1 + 0.25 * Math.exp(-ph * 6); // the visuals kick on the beat
    const mix = (x + 0.05) / 0.1;
    ring.visible = mix < 0.5;
    square.visible = !ring.visible;
    ring.scale.setScalar(s);
    square.scale.setScalar(s);
    square.rotation.y = mix * Math.PI / 2;
    arcs.forEach((a, i) => (a.visible = Math.abs(ph * 3 - i) < 0.8));
    beat.visible = ph < 0.6;
    fly(mixer, floor, ph / 0.6, 0.12, beat.position);
  };
  return { root, pieces, key: 1.05, update };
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

/** BOTZO (neutral: little detail yet): the quadruped trots in place on its stand, diagonal legs together. */
function botzoStory(): Story {
  const { root, pieces, add } = storyKit();
  const legs = BOTZO.hips.map((hip, i) => {
    const leg = add(root, botzoLeg(i % 2 ? 1 : -1, i < 2 ? 1 : -1, hip.y));
    leg.position.copy(hip);
    return leg;
  });
  const update = (t: number) => {
    const time = loopT(t);
    const a = 0.35 * Math.sin((time / 0.8) * 2 * Math.PI); // 10 strides per loop
    legs.forEach((l, i) => (l.rotation.x = i === 0 || i === 3 ? a : -a));
  };
  return { root, pieces, key: 0.2, update };
}

/** ONCE (neutral: its card has no detail yet): the depth camera on its tripod scans the taped work area. */
function onceStory(): Story {
  const { root, pieces, add } = storyKit();
  const top = 0.74; // as onceSetup() in src/models.ts: tripod at (-0.7, 0.25), tape -0.15..0.35 × -0.05..0.4
  const camera = scanner(add, root, V(-0.7, top + 0.3, 0.25), [-0.15, -0.05, 0.35, 0.4], top + 0.002);
  camera.show(true);
  const update = (t: number) => {
    const a = (loopT(t) / 4) * 2 * Math.PI;
    camera.sweep(0.5 - 0.5 * Math.cos(a), Math.sin(a) >= 0 ? 1 : -1);
  };
  return { root, pieces, key: 1, update };
}

/** The story for this project's setup (loading any CAD it drives), posed at its key frame. */
export async function buildStory(robot: NonNullable<Project['robot']>, files: Record<string, string>): Promise<Story | null> {
  const story = await (async () => {
    switch (robot.shape) {
      case 'puppet-setup':
        return puppetStory(await slotBody(movingSlot('puppet-setup'), files));
      case 'rodeo-station':
        return rodeoStory(await slotBody(movingSlot('rodeo-station'), files));
      case 'alfred-desk':
        return alfredStory();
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
    if (p.fill !== undefined) (d.faces.material as THREE.MeshBasicMaterial).color.set(p.fill);
    if (p.color !== undefined) {
      d.lines.material.color.set(p.color);
      if (d.hull) {
        const u = (d.hull.material as THREE.ShaderMaterial).uniforms;
        u.color.value.set(p.color);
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
