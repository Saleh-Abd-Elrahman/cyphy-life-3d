// Turns a raw PolyCAM GLB into a light reference model at scans/lab.glb (gitignored, never shipped).
// The page draws simplified geometry (src/room.ts); in dev, edit mode overlays this scan for tracing.
// Usage: npm run scan -- <raw.glb> --scale <factor> --rotate <degrees> --ceiling <metres>
//   --scale    multiply positions so 1 unit = 1 metre (1 if the export is already in metres)
//   --rotate   turn about the vertical axis so the walls line up with x and z
//   --ceiling  drop triangles whose centre is above this height in metres, so you can see in from above
// Steps: scale, rotate, move the floor to y = 0 (largest horizontal area in the lower part), cut ceiling,
// unlit material, drop normal/AO maps, colour texture to 2048 px WebP, weld, meshopt compression.
import { parseArgs } from 'node:util';
import { statSync } from 'node:fs';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    scale: { type: 'string', default: '1' },
    rotate: { type: 'string', default: '0' },
    ceiling: { type: 'string', default: 'Infinity' },
    out: { type: 'string', default: 'scans/lab.glb' },
  },
});
const [input] = positionals;
const scale = Number(values.scale);
const ceiling = Number(values.ceiling);
const turn = (Number(values.rotate) * Math.PI) / 180;
if (!input || !(scale > 0) || Number.isNaN(ceiling) || Number.isNaN(turn)) {
  console.error('Usage: npm run scan -- <raw.glb> --scale <factor> --rotate <degrees> --ceiling <metres> [--out scans/lab.glb]');
  process.exit(1);
}

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();
const unlitExt = doc.createExtension(KHRMaterialsUnlit);

for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const p = pos.getArray();
    const cos = Math.cos(turn), sin = Math.sin(turn);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] * scale, z = p[i + 2] * scale;
      p[i] = x * cos + z * sin; // same convention as three.js rotation.y
      p[i + 1] *= scale;
      p[i + 2] = -x * sin + z * cos;
    }
    const floor = floorHeight(p, prim.getIndices().getArray());
    for (let i = 1; i < p.length; i += 3) p[i] -= floor;
    pos.setArray(p);
    console.log(`floor found at ${floor.toFixed(2)} m, moved to 0`);

    const indices = prim.getIndices();
    if (indices && Number.isFinite(ceiling)) {
      const idx = indices.getArray();
      const kept = [];
      for (let t = 0; t < idx.length; t += 3) {
        const y = (p[idx[t] * 3 + 1] + p[idx[t + 1] * 3 + 1] + p[idx[t + 2] * 3 + 1]) / 3;
        if (y <= ceiling) kept.push(idx[t], idx[t + 1], idx[t + 2]);
      }
      indices.setArray(new idx.constructor(kept));
      compactPrimitive(prim);
    }
  }
}

/** Height with the most near-horizontal triangle area in the lower 40% of the model, in 2 cm bins. */
function floorHeight(p, idx) {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < p.length; i += 3) { minY = Math.min(minY, p[i]); maxY = Math.max(maxY, p[i]); }
  const limit = minY + 0.4 * (maxY - minY), bins = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    const y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
    if (!len || Math.abs(ny) / len < 0.97 || y > limit) continue;
    const bin = Math.round(y / 0.02);
    bins.set(bin, (bins.get(bin) ?? 0) + len / 2);
  }
  const [best] = [...bins].sort((x, y) => y[1] - x[1])[0];
  return best * 0.02;
}

for (const mat of root.listMaterials()) {
  mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicFactor(0).setRoughnessFactor(1);
  mat.setExtension('KHR_materials_unlit', unlitExt.createUnlit());
}

await doc.transform(
  prune(),
  dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 85 }),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
await io.write(values.out, doc);

const { min, max } = getBounds(root.getDefaultScene() ?? root.listScenes()[0]);
const size = max.map((v, i) => (v - min[i]).toFixed(2)).join(' x ');
const tris = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, pr) => n + pr.getIndices().getCount() / 3, 0);
console.log(`${input} -> ${values.out}`);
console.log(`size ${size} m (x y z), floor y = ${min[1].toFixed(2)}, ${tris} triangles, ${(statSync(values.out).size / 1e6).toFixed(2)} MB`);
