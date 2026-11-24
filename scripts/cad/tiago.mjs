// Step 2 of 2 (after tiago.py): simplify the posed TIAGo for the line renderer, write scans/cad/tiago.glb.
// node scripts/cad/tiago.mjs <tiago-raw.glb> [scans/cad/tiago.glb]
// Positions only (the renderer draws its own edges), welded, simplified with meshoptimizer, no compression.
import { NodeIO, getBounds } from '@gltf-transform/core';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { statSync } from 'node:fs';

const [input, out = 'scans/cad/tiago.glb'] = process.argv.slice(2);
const RATIO = 0.25; // ~124k -> ~30k triangles
const ERROR = 0.002; // max deviation, fraction of the model's size (~2.5 mm on TIAGo)

await MeshoptSimplifier.ready;
const io = new NodeIO();
const doc = await io.read(input);
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    for (const semantic of prim.listSemantics()) if (semantic !== 'POSITION') prim.setAttribute(semantic, null);
    prim.setMaterial(null);
  }
}
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: ERROR }), dedup(), prune());
await io.write(out, doc);

const root = doc.getRoot();
const tris = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
const { min, max } = getBounds(root.listScenes()[0]);
console.log(`${out}: ${tris} triangles, ${(statSync(out).size / 1e6).toFixed(2)} MB`);
console.log('bounds min', min.map((v) => +v.toFixed(3)), 'max', max.map((v) => +v.toFixed(3)));
