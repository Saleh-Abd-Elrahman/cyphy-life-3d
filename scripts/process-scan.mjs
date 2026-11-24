// Turns a raw PolyCAM GLB into the web model at public/lab.glb.
// Usage: npm run scan -- <raw.glb> --scale <factor> --ceiling <metres>
//   --scale    multiply positions so 1 unit = 1 metre (1 if the export is already in metres)
//   --ceiling  drop triangles whose centre is above this height in metres, so you can see in from above
// Steps: scale, cut ceiling, unlit material (the scan's lighting is baked into its colour texture),
// drop normal/AO maps, colour texture to 2048 px WebP, weld, meshopt compression.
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
    ceiling: { type: 'string', default: 'Infinity' },
    out: { type: 'string', default: 'public/lab.glb' },
  },
});
const [input] = positionals;
const scale = Number(values.scale);
const ceiling = Number(values.ceiling);
if (!input || !(scale > 0) || Number.isNaN(ceiling)) {
  console.error('Usage: npm run scan -- <raw.glb> --scale <factor> --ceiling <metres> [--out public/lab.glb]');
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
    for (let i = 0; i < p.length; i++) p[i] *= scale;
    pos.setArray(p);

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
