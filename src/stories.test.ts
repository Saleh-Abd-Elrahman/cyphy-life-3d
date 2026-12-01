import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import projects from './projects.json';
import { STORY_PERIOD, buildStory } from './stories';
import type { Project } from './ui';

describe('stories', () => {
  it('every setup has a story that stays finite over its loop', async () => {
    for (const p of projects as Project[]) {
      const story = await buildStory(p.robot!, {}); // no CAD files: the code stand-ins
      expect(story, p.id).not.toBeNull();
      for (let t = 0; t <= (story!.period ?? STORY_PERIOD); t += 0.1) {
        story!.update(t);
        story!.root.updateMatrixWorld(true);
        story!.root.traverse((o) => expect(o.matrixWorld.elements.every(Number.isFinite), `${p.id} at ${t.toFixed(1)} s`).toBe(true));
      }
    }
  });
});

describe('ONCE', () => {
  it('the arm and tray never pass through the microwave, its door or the desk', async () => {
    const { ONCE } = await import('./models');
    const p = (projects as Project[]).find((x) => x.id === 'once')!;
    const story = (await buildStory(p.robot!, {}))!;
    const top = ONCE.top;
    // Microwave walls as [x0, y0, z0, x1, y1, z1] (as onceSetup() in src/models.ts).
    const walls = [
      [0, top, -0.3, 0.36, top + 0.02, 0.16], [0, top + 0.25, -0.3, 0.36, top + 0.27, 0.16],
      [0.34, top + 0.02, -0.16, 0.36, top + 0.25, 0.16], [0, top + 0.02, 0.14, 0.36, top + 0.25, 0.16],
      [0, top + 0.02, -0.3, 0.36, top + 0.25, -0.16],
    ];
    const inBox = (q: THREE.Vector3, b: number[], r: number) =>
      q.x > b[0] - r && q.x < b[3] + r && q.y > b[1] - r && q.y < b[4] + r && q.z > b[2] - r && q.z < b[5] + r;
    const doorLocal = (q: THREE.Vector3, a: number) => {
      const x = q.x - ONCE.hinge.x;
      const z = q.z - ONCE.hinge.z;
      return new THREE.Vector3(x * Math.cos(a) - z * Math.sin(a), q.y - ONCE.hinge.y, x * Math.sin(a) + z * Math.cos(a));
    };
    const door = [-0.025, 0, -0.32, 0, 0.26, 0];
    const hits: string[] = [];
    for (let t = 0; t < story.period!; t += 0.02) {
      story.update(t);
      const o = story.root.userData.once;
      if (Math.hypot(o.W.x - o.S.x, o.W.z - o.S.z) < 0.12) hits.push(`wrist over the base at ${t.toFixed(2)} s`); // the yaw would spin
      const palm = o.g.clone().addScaledVector(o.d, -0.05);
      const capsules: [THREE.Vector3, THREE.Vector3, number, string][] = [[o.S, o.E, 0.045, 'upper arm'], [o.E, o.W, 0.038, 'forearm'], [o.W, palm, 0.035, 'hand']];
      for (const [a, b, r, name] of capsules) {
        for (let k = 0; k <= 20; k++) {
          const q = a.clone().lerp(b, k / 20);
          const what = walls.some((w) => inBox(q, w, r)) ? 'microwave' : inBox(doorLocal(q, o.door), door, r) ? 'door' : q.y - r < top - 0.001 ? 'desk' : '';
          if (what) hits.push(`${name} in ${what} at ${t.toFixed(2)} s`);
        }
      }
      const tr = o.tray as THREE.Vector3; // tray: plate and fin box, slightly shrunk (it rests on the floor)
      for (const x of [-0.13, 0, 0.09]) for (const y of [0.003, 0.08]) for (const z of [-0.087, 0, 0.087]) {
        const q = tr.clone().add(new THREE.Vector3(x, y, z));
        if (walls.some((w) => inBox(q, w, 0)) || inBox(doorLocal(q, o.door), door, 0)) hits.push(`tray at ${t.toFixed(2)} s`);
      }
    }
    expect([...new Set(hits.map((h) => h.replace(/ at .*/, '')))], hits.slice(0, 8).join('\n')).toEqual([]);
  });
});

describe('PUPPET and RODEO', () => {
  // Room-frame footprint of a setup point (projects.json: position, rotation in degrees).
  const roomOf = (id: string) => {
    const r = (projects as Project[]).find((x) => x.id === id)!.robot!;
    return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(r.rotation ?? 0)).setPosition(...(r.position as [number, number, number]));
  };
  const inRect = (q: THREE.Vector3, [x0, z0, x1, z1]: number[], r: number) => q.x > x0 - r && q.x < x1 + r && q.z > z0 - r && q.z < z1 + r;
  type Rig = { mats: THREE.Matrix4[] };
  /** Joint origins and the tool point of a rig, in its setup's frame. */
  const joints = (rig: Rig, base: THREE.Object3D, tool: THREE.Vector3) => [
    ...rig.mats.slice(1).map((m) => new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(base.matrix)),
    tool.clone().applyMatrix4(rig.mats[rig.mats.length - 1]).applyMatrix4(base.matrix),
  ];

  it('TIAGo and the Panther never drive into furniture or GAME\'s table, the floor iTrash or each other; arms stay out of tables, boards and the bin', async () => {
    const { PUPPET, RODEO } = await import('./models');
    const build = async (id: string) => (await buildStory((projects as Project[]).find((x) => x.id === id)!.robot!, {}))!;
    const puppet = await build('puppet');
    const rodeo = await build('rodeo');
    const P = puppet.root.userData.puppet as { base: THREE.Object3D; rig: Rig; tool: THREE.Vector3 };
    const R = rodeo.root.userData.rodeo as { robot: THREE.Object3D; rig: Rig; tool: THREE.Vector3; period: number };
    const TIAGO_R = 0.28; // base radius with a margin
    const table = [-0.6, PUPPET.tableZ - 0.3, 0.6, PUPPET.tableZ + 0.3];
    const shelf = [PUPPET.shelf.x - 0.2, PUPPET.shelf.z - 0.4, PUPPET.shelf.x + 0.2, PUPPET.shelf.z + 0.4];
    // RODEO station: desk, charger stand, chair (as rodeoStation() in src/models.ts).
    const desk = [-0.8, -0.45, 0.8, 0.4];
    const charger = [-1.5, -0.45, -1.1, -0.18];
    const chair = new THREE.Vector3(0, 0, 0.72);
    const bin = [...RODEO.bin];
    const hoodZ = bin[1] + 0.22; // the hood stands between bin z0 and here
    const binCorners = [[bin[0], bin[1]], [bin[2], bin[1]], [bin[2], bin[3]], [bin[0], bin[3]]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const [hl, hw] = [0.41, 0.43]; // Panther 2: half length and width, wheels included
    const toPuppet = roomOf('puppet').invert().multiply(roomOf('rodeo')); // RODEO frame -> PUPPET frame
    const toGame = roomOf('game').invert().multiply(roomOf('rodeo')); // RODEO frame -> GAME frame
    const gameTable = [-0.7, -0.4, 0.7, 0.4]; // as gameTable() in src/models.ts
    for (let t = 0; t < Math.max(STORY_PERIOD, R.period); t += 0.05) {
      const at = `${t.toFixed(2)} s`;
      puppet.update(t);
      rodeo.update(t);
      const tiago = P.base.position;
      expect(inRect(tiago, table, TIAGO_R), `TIAGo in the table at ${at}`).toBe(false);
      expect(inRect(tiago, shelf, TIAGO_R), `TIAGo in the shelf at ${at}`).toBe(false);
      for (const q of joints(P.rig, P.base, P.tool)) {
        if (inRect(q, table, 0.02)) expect(q.y, `TIAGo's arm in the table at ${at}`).toBeGreaterThan(PUPPET.top);
        if (inRect(q, shelf, 0)) for (const b of PUPPET.boards) expect(Math.abs(q.y - (b + 0.01)) > 0.02, `TIAGo's arm in a board at ${at}`).toBe(true);
      }
      // The Panther's corners and edge midpoints, in the station frame.
      const m = R.robot.matrix;
      const rim = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw], [0, -hw], [0, hw], [-hl, 0], [hl, 0]].map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(m));
      for (const q of rim) {
        expect(inRect(q, desk, 0) || inRect(q, charger, 0) || inRect(q, bin, 0.02), `Panther in the desk, charger or bin at ${at}`).toBe(false);
        expect(q.distanceTo(chair) > 0.33, `Panther in the chair at ${at}`).toBe(true);
        expect(q.clone().applyMatrix4(toPuppet).distanceTo(tiago) > TIAGO_R, `Panther meets TIAGo at ${at}`).toBe(true);
        expect(inRect(q.clone().applyMatrix4(toGame), gameTable, 0.05), `Panther in GAME's table at ${at}`).toBe(false);
      }
      if (Math.abs(t - 5.6) < 1e-6) {
        const tip = joints(R.rig, R.robot, R.tool).at(-1)!;
        expect(tip.distanceTo(RODEO.slot.clone().setY(RODEO.slot.y + 0.14)), `gripper not over the can's opening at ${at}`).toBeLessThan(0.01);
      }
      const inv = m.clone().invert();
      for (const c of binCorners) {
        const q = c.clone().applyMatrix4(inv);
        expect(Math.abs(q.x) < hl && Math.abs(q.z) < hw, `the bin's corner in the Panther at ${at}`).toBe(false);
      }
      for (const q of joints(R.rig, R.robot, R.tool)) {
        expect(q.y, `ViperX through the floor at ${at}`).toBeGreaterThan(0.02);
        if (inRect(q, bin, 0.03)) expect(q.y, `ViperX in the bin at ${at}`).toBeGreaterThan((q.z < hoodZ + 0.03 ? RODEO.hoodTop : RODEO.binTop) + 0.03);
      }
    }
  });
});

describe('ALFRED', () => {
  it('the projector reaches over the image while projecting; the arm stays off the desk and the camera pole', async () => {
    const { ALFRED } = await import('./models');
    const story = (await buildStory((projects as Project[]).find((x) => x.id === 'alfred')!.robot!, {}))!;
    const A = story.root.userData.alfred as { rig: { mats: THREE.Matrix4[] }; lens: () => THREE.Vector3; period: number };
    for (let t = 0; t < A.period; t += 0.05) {
      story.update(t);
      const at = `${t.toFixed(2)} s`;
      const lens = A.lens();
      const pts = [...A.rig.mats.slice(1).map((m) => new THREE.Vector3().setFromMatrixPosition(m)), lens];
      for (const q of pts) {
        expect(q.y, `the arm in the desk at ${at}`).toBeGreaterThan(ALFRED.top + 0.01);
        expect(Math.hypot(q.x + 0.02, q.z + 0.37) > 0.05, `the arm in the camera pole at ${at}`).toBe(true);
      }
      if (t > 6.4 && t < 13.2) expect(lens.y - ALFRED.paper.y, `the lens off its throw at ${at}`).toBeCloseTo(0.3, 2);
    }
  });
});
