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

## Adding a project
Edit `src/projects.json`. `hotspot` is `[x, y, z]` in metres, y up. Links (`github`, `publication`,
`video`) are optional, each `{ "label", "url" }` with an https URL.
