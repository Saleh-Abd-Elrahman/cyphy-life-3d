import * as THREE from 'three';
import { chainPose, type Chain } from './chain';

/** What a jointed arm should do: put `tool` (a point in body `body`'s frame) at `target`, and optionally turn `axis` (in that body's frame) to `dir`. */
export type Reach = { body: number; tool: THREE.Vector3; target: THREE.Vector3; axis?: THREE.Vector3; dir?: THREE.Vector3 };

const p = new THREE.Vector3();
const a = new THREE.Vector3();
const AXIS_WEIGHT = 0.3; // metres of position error worth one unit of axis error

function residual(chain: Chain, root: THREE.Matrix4, q: number[], r: Reach, mats: THREE.Matrix4[], out: number[]) {
  chainPose(chain, q, root, mats);
  p.copy(r.tool).applyMatrix4(mats[r.body]).sub(r.target);
  out[0] = p.x;
  out[1] = p.y;
  out[2] = p.z;
  if (r.axis && r.dir) {
    a.copy(r.axis).transformDirection(mats[r.body]).sub(r.dir).multiplyScalar(AXIS_WEIGHT);
    out[3] = a.x;
    out[4] = a.y;
    out[5] = a.z;
  }
  return out;
}

/**
 * Joint values that do `r`, by damped least squares on the joints listed in `free` (indices into q),
 * starting from `seed` (the rest stay as they are in it). Deterministic: the same seed gives the same
 * pose, so key frames and icons match the animation. A few microseconds per call for a 6-joint arm.
 */
export function solveReach(chain: Chain, root: THREE.Matrix4, seed: number[], free: number[], r: Reach, iterations = 24): number[] {
  const q = seed.slice();
  const mats = chain.map(() => new THREE.Matrix4());
  const m = r.axis && r.dir ? 6 : 3;
  const n = free.length;
  const e = new Array<number>(m).fill(0);
  const e2 = new Array<number>(m).fill(0);
  const J = Array.from({ length: m }, () => new Array<number>(n).fill(0));
  const A = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  const EPS = 1e-4;
  const LAMBDA2 = 1e-4;
  for (let it = 0; it < iterations; it++) {
    residual(chain, root, q, r, mats, e);
    if (e.reduce((s, x) => s + x * x, 0) < 1e-10) break;
    free.forEach((j, c) => {
      q[j] += EPS;
      residual(chain, root, q, r, mats, e2);
      q[j] -= EPS;
      for (let i = 0; i < m; i++) J[i][c] = (e2[i] - e[i]) / EPS;
    });
    // (JᵀJ + λ²I) Δ = -Jᵀe, by Gaussian elimination (n ≤ 6).
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) A[i][k] = J.reduce((s, row) => s + row[i] * row[k], 0) + (i === k ? LAMBDA2 : 0);
      A[i][n] = -J.reduce((s, row, t) => s + row[i] * e[t], 0);
    }
    for (let i = 0; i < n; i++) {
      let piv = i;
      for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
      [A[i], A[piv]] = [A[piv], A[i]];
      for (let k = i + 1; k < n; k++) {
        const f = A[k][i] / A[i][i];
        for (let c = i; c <= n; c++) A[k][c] -= f * A[i][c];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = A[i][n];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * A[c][n];
      A[i][n] = s / A[i][i];
    }
    free.forEach((j, c) => (q[j] += Math.max(-0.5, Math.min(0.5, A[c][n]))));
  }
  return q;
}
