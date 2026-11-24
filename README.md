# cyphy-life-3d

A 3D scan of the CyPhy lab, with each project clickable. Vite + TypeScript + three.js; static build.
Currently uses a placeholder room (20 × 10 m, units in metres) until the PolyCAM scan exists.

## Commands
- `npm install`: install dependencies
- `npm run dev`: start the dev server
- `npm run build`: type-check and build to `dist/`
- `npm run preview`: serve the build locally
- `npm run lint`: ESLint
- `npm run typecheck`: `tsc --noEmit`
- `npm test`: Vitest (validates `src/projects.json` against `src/projects.schema.json`; URL flags,
  edit-mode formatting and the idle timer)

## Using the page
- Click or tap a marker to open its project panel. Close it with ×, Esc, or a tap outside.
- **Deep links:** `?project=<id>` opens that project's panel on load (for the QR code next to each robot),
  e.g. `/?project=quadruped-gait`. Unknown ids are ignored.
- **List view:** `?list=1` or the *List view* link shows a plain list of all projects. It is also shown
  automatically when WebGL isn't available, and is always in the page for screen readers.
- **Edit mode:** press `E` or open `?edit=1`, then click the model. The hit point is shown top right and
  logged to the console as `[x, y, z]` in metres, ready to paste as a project's `hotspot`.
- **Idle mode** (lab screen): after 30 s without input the camera orbits slowly and the panels cycle
  every 6 s; any input stops it. With reduced motion the panels cycle but the camera stays still.
  Timings are `IDLE_TIMEOUT_MS` and `IDLE_CYCLE_MS` in `src/ui.ts`.

## Scan pipeline
Raw PolyCAM exports go in `scans/raw/` (gitignored). Turn one into the web model with:

```
npm run scan -- scans/raw/<file>.glb --scale <factor> --ceiling <metres>
```

- `--scale`: makes 1 unit = 1 metre (use 1 if the export is already in metres). Check it in edit mode by
  clicking a known height, such as a table top (~0.75 m).
- `--ceiling`: drops triangles above this height so the room can be seen from above.
- The script makes the material unlit (lighting is baked into the scan), drops the normal and AO maps,
  converts the colour texture to 2048 px WebP, and compresses geometry with meshopt. It writes
  `public/lab.glb` and prints the size in metres, triangle count and file size.

The page loads `public/lab.glb` if it exists, otherwise it shows the placeholder room.
**`public/lab.glb` is gitignored until a scan passes the privacy check** (faces, whiteboards, monitors,
papers). Remove that line from `.gitignore` only for a checked scan.

Current scan: `version1.glb`, `--scale 3.25 --ceiling 2.5` (scale estimated from a ~3 m ceiling, not
measured). It fails the privacy check, so it is local only.

## Adding a project
Edit `src/projects.json`. `hotspot` is `[x, y, z]` in metres, y up. Links (`github`, `publication`,
`video`) are optional, each `{ "label", "url" }` with an https URL.
