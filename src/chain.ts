import * as THREE from 'three';

/**
 * A robot split into rigid bodies by scripts/cad/links.py: body i's mesh is in its own URDF link frame
 * (Z-up); every body but the root hangs off a parent body through one joint (revolute or prismatic).
 */
export type ChainBody = { file: string | null; link: string; parent?: number; origin?: number[]; axis?: number[]; type?: string };
export type Chain = ChainBody[];

export const Z_UP_TO_Y_UP = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

/** Linear blend of two joint vectors. */
export const mixQ = (a: number[], b: number[], f: number) => a.map((x, i) => x + (b[i] - x) * f);

const move = new THREE.Matrix4();
const axis = new THREE.Vector3();

/**
 * Each body's matrix for joint values q (q[i] moves body i + 1). `root` places the root body's link
 * frame: by default it stands on the floor of a Y-up frame.
 */
export function chainPose(chain: Chain, q: number[], root = Z_UP_TO_Y_UP, out: THREE.Matrix4[] = chain.map(() => new THREE.Matrix4())): THREE.Matrix4[] {
  chain.forEach((b, i) => {
    if (i === 0) {
      out[0].copy(root);
      return;
    }
    axis.fromArray(b.axis!);
    const v = q[i - 1] ?? 0;
    if (b.type === 'prismatic') move.makeTranslation(axis.x * v, axis.y * v, axis.z * v);
    else move.makeRotationAxis(axis, v);
    out[i].copy(out[b.parent!]).multiply(origin(b)).multiply(move);
  });
  return out;
}

const origins = new WeakMap<ChainBody, THREE.Matrix4>();
function origin(b: ChainBody) {
  let m = origins.get(b);
  if (!m) origins.set(b, (m = new THREE.Matrix4().fromArray(b.origin!).transpose())); // row-major in the file
  return m;
}
