# cyphy-life-3d

A 3D view of the CyPhy Life lab, with each project clickable. Vite + TypeScript + three.js; static build.
The lab is an isometric line drawing (white solids, thin dark edges, grey page), traced from a PolyCAM
scan. Projects come from https://cyphy.life.

## Commands
- `npm install`: install dependencies
- `npm run dev`: start the dev server
- `npm run build`: type-check and build to `dist/`
- `npm run preview`: serve the build locally
- `npm run lint`: ESLint
- `npm run typecheck`: `tsc --noEmit`
- `npm test`: Vitest (validates `src/projects.json` against `src/projects.schema.json`; URL flags,
  CAD model lookup, edit-mode formatting and the idle timer)

## Using the page
- **View:** isometric and orthographic. Drag to turn it up to 30° either way; on release it eases back
  to the isometric angle. `?release=stay` keeps it where you let go instead (default: `RELEASE_DEFAULT`
  in `src/ui.ts`). Scroll or pinch to zoom.
- **Robots** are the click targets: blue lines on hover, bright blue while selected. Clicking one swaps
  the intro text for the project's card (media, date, NAME, blurb, links). Close it with ×, Esc, or a
  click on empty space. Keyboard: Tab reaches each robot, Enter opens its card.
- **Phones:** the scene sits above the text.
- **Deep links:** `?project=<id>` opens that project's card on load (for the QR code next to each robot),
  e.g. `/?project=puppet`. Selecting a project updates the URL. Unknown ids are ignored.
- **List view:** `?list=1` or the *List view* link shows a plain list of all projects. It is also shown
  automatically when WebGL isn't available, and is always in the page for screen readers.
- **Edit mode:** press `E` or open `?edit=1`, then click the model. The hit point is shown top right and
  logged to the console as `[x, y, z]` in metres, ready to paste as a robot's `position`. In dev it
  also overlays the scan (see below).
- **Idle mode** (lab screen): after 30 s without input the view sways gently and the cards cycle every
  6 s; any input stops it. With reduced motion the cards cycle but the view stays still. Timings are
  `IDLE_TIMEOUT_MS` and `IDLE_CYCLE_MS` in `src/ui.ts`.

## The drawing
The page draws a simplified model of the lab as clean edges: `src/room.ts` lists the slab, walls and
furniture as boxes in metres (y up, floor at 0). Each project's machine or setup is drawn at true
size, from official CAD where it's redistributable (`scans/cad/`, credits in `CREDITS.md`) or built in
code (`src/models.ts`). White faces hide the lines behind them; machines also get a silhouette outline
so curved parts read, and an invisible padded hit box so they're easy to click at true size. Line
weight follows the drawing's on-screen scale. The PolyCAM scan is only a layout reference and is never
shipped.

To trace or adjust the drawing, process the scan and open edit mode in `npm run dev`:

```
npm run scan -- scans/raw/version1.glb --scale 5 --rotate=-16.5 --ceiling 2.3
```

In dev, edit mode (`E`) overlays `scans/lab.glb` faintly on the drawing, and clicks print points on
either one. The overlay code is dropped from production builds.

- `--scale`: makes 1 unit = 1 metre. Version 1 was exported without real scale; 5 makes its table tops
  0.76 m and its ceiling about 2.45 m.
- `--rotate`: degrees about the vertical axis, so the walls line up with x and z. Use `=` for
  negative values.
- `--ceiling`: drops triangles above this height (metres) so the room can be seen from above.
- The floor is found automatically and moved to y = 0. The output is unlit, with a 2048 px WebP texture
  and meshopt geometry, at `scans/lab.glb` (gitignored, like `scans/raw/`).

## Adding a project
Edit `src/projects.json` (checked by `npm test` against `src/projects.schema.json`):

- `id`, `name`, `blurb` (one line), `date` as the lab writes it. Empty strings are allowed where the
  information is missing; the card leaves them out.
- `links`: any of `page`, `publication`, `preprint`, `github`, `video`, each `{ "label", "url" }` with
  an https URL.
- `media` (optional): `{ "type": "image" | "video", "url" }`, an https URL or a file in `public/media/`.
- `robot` (optional): where the project's robot stands. Without it the project is in the card cycle
  and the list, but not in the scene.
  - `position`: `[x, y, z]` metres (edit mode prints these).
  - `shape`: a code-built model from `src/models.ts`: `tiago`, `rodeo`, `alfred-desk`, `itrash`,
    `dj-booth`, `game-table`, `puppet-setup`, `botzo`, `once-setup` or `box`. A shape can mount official CAD parts (ALFRED's arm) and falls
    back to code geometry if a file is missing.
  - `model`: a whole-robot CAD file in `scans/cad/` (see the README there) that replaces the shape;
    falls back to `shape` if missing.
  - `rotation` (degrees) and `scale` (e.g. 0.001 for an STL in mm).
