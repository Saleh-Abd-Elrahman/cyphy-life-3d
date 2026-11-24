// Weld + simplify a GLB for the line renderer: fewer, cleaner edges; no compression, no textures.
// usage: node scripts/cad/simplify.mjs in.glb out.glb [ratio=0.4] [error=0.002]
// error is a fraction of the mesh size (0.002 of a 0.8 m robot = 1.6 mm).
import { NodeIO, getBounds } from '@gltf-transform/core';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { statSync } from 'node:fs';

const [input, output, ratio = '0.4', error = '0.002'] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: node scripts/cad/simplify.mjs in.glb out.glb [ratio] [error]');
  process.exit(1);
}
await MeshoptSimplifier.ready;
const io = new NodeIO();
const doc = await io.read(input);
for (const t of doc.getRoot().listTextures()) t.dispose();
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: Number(ratio), error: Number(error) }),
  dedup(),
  prune(),
);
await io.write(output, doc);

const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const tris = prims.reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
const size = max.map((v, i) => (v - min[i]).toFixed(3)).join(' x ');
console.log(`${output}: ${tris} tris, ${size} m, ${(statSync(output).size / 1e6).toFixed(2)} MB`);
