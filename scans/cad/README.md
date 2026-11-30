# Robot CAD models

Official models of the lab's hardware (sources and licenses in `../../CREDITS.md`; build scripts in
`../../scripts/cad/`). A whole-robot model is named in that project's `robot.model` in
`src/projects.json`; parts mounted in a code-built setup are named in `src/models.ts`. Robots the
stories pose joint by joint are split per rigid body into a folder (`tiago/`, `rodeo/`, `alfred/`) with
their joint chain as JSON (`scripts/cad/links.py`, `src/chain.ts`).

```json
"robot": { "position": [-5.0, 0, -2.95], "shape": "tiago", "model": "tiago.glb" }
```

- Formats: `.glb`/`.gltf` or `.stl`. Files here are bundled into the build, so keep them small
  (a few MB at most; simplify heavy CAD before adding it).
- glTF is Y-up by definition and used as is. STL has no up axis and CAD tools export it Z-up, so STL
  is turned Y-up automatically.
- Units: metres. For an STL in millimetres, add `"scale": 0.001`. The console warns if a model comes
  out bigger than 5 m.
- The model is stood on the floor and centred on `position`; `rotation` (degrees) turns it.
- It is drawn in the same line style as the room: edges, silhouette, white faces.
- If the file is missing or fails to load, the `shape` stand-in is drawn instead and the console says so.
