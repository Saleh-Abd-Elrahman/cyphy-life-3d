# cyphy-life-3d

A single-page website showcasing the CyPhy Life lab's work (https://cyphy.life). The page is an
isometric line drawing of the lab, traced from a PolyCAM scan, with each project's robot or setup drawn
in place. Clicking or tapping one replaces the intro text with a project card: media, date, the project
NAME in bold capitals, a short blurb, and links (project page, publication, pre-print, code, video)
where they exist. For public visitors (prospective students, collaborators, reviewers) and for showing
on a screen in the lab. Solo repo.

## Stack, and why
- Vite + TypeScript + three.js: one static page, fast on phones and the lab screen; no server.
- The lab is simplified geometry in code (`src/room.ts`), drawn as clean edges: solids (filled with the page colour) hide the
  lines behind them, robots also get a silhouette outline. The scan is only a tracing reference.
- Each project's machine is official CAD where its license allows redistribution (`scans/cad/*.glb`,
  built by `scripts/cad/`, credited in `CREDITS.md`, license texts in `LICENSES/`), otherwise built in
  code (`src/models.ts`). A code setup can mount CAD (`CadSlot`) and falls back to code if a file is missing.
- Project content and placement live in `src/projects.json` (`robot`: position in metres, rotation,
  `shape` = code model, `model` = CAD file). A schema describes it; a Vitest test validates it.
- Checks: ESLint, `tsc --noEmit`, Vitest.

## Key decisions
- One page only; the drawing is the site. Style (2026-12-01): two schemes, no greys, toggled by the
  top-left button (default light, saved in localStorage `theme`): light = cyphy.life's #fff page/solids and #333 text/lines;
  dark = #000 page/solids and #fff content. The scene is built light and recoloured by role (src/theme.ts: the scene tracks its own scheme, so a switch is idempotent;
  a material's `userData.theme` pins per-scheme colours). Blue highlight and story colours are the same in both, the truss faint (35% lines, see-through),
  diorama slab, fixed isometric orthographic view that turns ±30° and eases back on release.
- Our own take on the simonjeger.ch style: don't copy its artwork, illustrations or exact layout.
- Machines are drawn at true size; small ones get padded invisible hit boxes, not enlarged models.
  Clicks hit real geometry first, then the nearest hit box.
- Card format: media, date, NAME in bold capitals, blurb, then only the links that exist. Selecting
  updates `?project=<id>` (deep links for QR codes next to each robot).
- Works on phones (scene above text; drag to turn, pinch to zoom) and on a large lab screen. Line
  weight follows on-screen scale so detailed machines don't fill in on phones.
- **Edit mode** (`E` or `?edit=1`): clicks print the hit point as `[x, y, z]`; in dev it overlays the
  processed scan for tracing.
- **Idle mode** for the lab screen: after ~30 s without input, gentle sway and a tour: each project is
  selected (same zoom as a click) for one story loop (min 8 s), then 2 s zoomed out, then the next; any
  input stops it; no sway and jump cuts with reduced motion.
- **Stories** (`src/stories.ts`): an 8 s loop on every setup, from its card/paper/video; GAME and BOTZO
  are neutral loops until they have content. ONCE is a ~22 s loop (`Story.period`): the arm (IK each
  frame) opens the microwave, cooks the tray 5 s and puts it back; a test checks it never clips (milan-website
  copies ONCE from here: don't change it). Robots the stories move are official URDFs split per rigid body
  (`scripts/cad/links.py` → `scans/cad/{tiago,rodeo,alfred}/` + chain JSON, FK `src/chain.ts`, IK `src/ik.ts`).
  PUPPET and RODEO are ported from milan-website (joint poses solved offline); ALFRED is a 14 s loop with
  IK each frame. Tests check PUPPET/RODEO/ALFRED never clip furniture (`src/stories.test.ts`).
  - ALFRED (pre-print + README): the student writes and points; the overhead camera captures it; the PC's AI
    makes hints; the WidowX projects them on the sheet beside the writing, following the tracked puck;
    turning the puck pages, lifting it switches mode; the student finishes on paper.
  - DJESTHESIA (project video + code): after the video, cut to four tables (2 × 2) to fit; decks and mixer at
    the DJ's edge (the edge nearer the default camera), the fluid projected over everything in front of them (projector hung from
    the truss: an estimate), an ink panel beside the decks and a white tangible dome. Black and white only
    (2026-12-14): the fluid is ink rings that drift and swell on kicks, kicks splash it; a gloved hand pushes it; one hand arms, the other draws an EQ curve
    over the panel, which shows it and reshapes the sound.
  - BOTZO (build video): the gait runs first on a blue simulation twin above the shelf; the robot stands
    off its stand, trots along the shelf and back (two-bar legs by IK, foot-path loop) and sits again.
  Reduced motion holds each story's key frame (the icons show it too). Scan lines draw over the truss.
- **Focus:** selecting a project (or its pill in the index under the intro) eases the camera in on
  everywhere its story goes; closing eases out; the idle tour uses the same focus.
- **Phone mode** (`max-width: 600px`, or a coarse pointer with height <= 500 px): one query in index.html and
  `phone` in src/main.ts. No page scroll: scene on top (fit to the default angle only), the intro or the card as a
  bottom sheet under it, a swipeable strip of chips (icon `icons/*-128.png` + name) at the bottom that selects like
  a click; the in-scene tap targets and the pill index are hidden. Landscape: scene left, sheet and strip right.
  Desktop must stay pixel-identical: compare before/after screenshots after layout changes.
- **Fallback:** a plain list (`?list=1`, no WebGL, and always present for screen readers).
- **Privacy:** the scan is never shipped or committed: `scans/raw/` and `scans/lab.glb` are gitignored
  and the overlay code is dev-only. The published page has no camera imagery.
- Only content from cyphy.life; don't invent details. Eight projects: puppet, alfred, rodeo, djesthesia,
  itrash, game, botzo, once (botzo and once are placeholders until the user supplies their content).
- Hosting: GitHub Pages at the custom domain https://showcase.cyphy.life/ (`public/CNAME`), served from the root. Keep the build static.

## Gotchas
- From the iso angle the 1.1 m front wall hides low objects within ~0.5 m of it; check placements near
  the front and glass walls visually.
- Small CAD parts merge into knots at scene scale (check at 1× DPR): turn the model to show its profile
  and/or raise that CAD slot's `crease`.
- After changing a model, run `npm run icons`.
- The paprika3d test browser is shared with subagents and runs on a paused clock (timers and rAF never
  fire in `game_eval`).

## Commands
- install: `npm install`
- dev: `npm run dev`
- test: `npm test` (Vitest: projects.json schema, unique ids, https links; URL flags, CAD lookup,
  edit-mode formatting, idle timer)
- lint / typecheck: `npm run lint` · `npm run typecheck`
- build: `npm run build` → `dist/` (`npm run preview` to serve it)
- icons: `npm run icons` → `icons/` light, `icons/dark/` dark (SVG + transparent 128/1024/2048 px PNGs; needs Chrome, `CHROME_PATH`)
- diagrams: `npm run diagrams` → `diagrams/lab-{iso,plan}.{svg,png}` (labelled static lab drawings, not shipped; see diagrams/README.md)
- scan: `npm run scan -- scans/raw/<file>.glb --scale 5 --rotate=-16.5 --ceiling 2.3` → `scans/lab.glb`
- deploy: push to main → `.github/workflows/pages.yml` builds with `--base=/` and deploys GitHub Pages
  (custom domain showcase.cyphy.life, build_type=workflow); check locally: `npm run build && npx vite preview`

## Current state
- 2026-11-23: created; scaffolded (5f0b78f); hotspots, panel, deep links, edit/idle modes, list view.
- 2026-11-24: switched from the textured scan to an isometric line drawing traced from it (scale 5,
  rotated 16.5°). Official CAD for TIAGo, RODEO (Panther 2 + ViperX 300S) and ALFRED's WidowX 250;
  code-built iTrash, DJ booth, GAME table, ALFRED desk and RODEO station from lab photos. Icons exported.
  Latest: 4fa4f7a.
- 2026-11-30: stories + select-to-zoom + project index (mechanisms from milan-website). Dev-only
  `window.__storyAt(t)` freezes the stories for checks (paprika3d's paused clock).
- 2026-11-30: ONCE story: microwave cook loop (hollow microwave facing the arm, door, dial, tray).
- 2026-11-30: ALFRED reads at room view: arm turned to face the desk front, A3 page projected in front of
  it; the lit page and a light cone draw over the truss (which crosses that desk). Icons built model-first.
- 2026-11-30: PUPPET/RODEO ported from milan-website (jointed TIAGo, Panther + ViperX; RODEO stows the can
  on its deck since iTrash is at the far wall here); ALFRED rebuilt (jointed WidowX, overhead camera, full
  story); DJESTHESIA rebuilt (fluid, gloves, EQ drawing). PUPPET's table moved back 5 cm (wrist clearance).
- 2026-11-30: floor iTrash (from the user's photos, 1.1 × 0.35 × 0.30–0.38 m, hood 0.52 m) between RODEO's desk
  and the cube shelving; RODEO (10 s loop) now strafes there and drops the can through the room-end opening
  (rim and sensor light up) instead of stowing it. Far-wall iTrash unchanged.
- 2026-12-01: idle tour zooms in on each project like select-to-zoom, plays one story loop, zooms out.
- 2026-12-01: PUPPET and GAME swapped places (GAME nudged to x -4.35, clear of RODEO's lane; tested);
  DJESTHESIA rebuilt from its video (six tables, z -0.4); BOTZO story (sim twin, trot along the shelf).
- 2026-12-01: PUPPET moved inside the OptiTrack tape ([-2.5, 0, -5.45]); DJESTHESIA cut to 2 × 2 tables,
  turned so the DJ edge faces the camera, at [-1.85, 0, -1.0] (inside the tape; decks clear of the truss at room view).
  Its projection is depth-tested (`over` pieces), so decks, hands, dome and panel draw over the light.
- 2026-12-01: ONCE in the back-left corner ([-6.15, 0, -7.69], rotation 0): the back wall's other end from the
  iTrash project, beside the cube shelves, desk back flush to the wall, facing the room; its black board removed.
- 2026-12-01: phone mode (chip strip, bottom sheet, portrait framing); desktop unchanged (pixel diff).
- 2026-12-01: black and white (#fff/#333, from cyphy.life's CSS); truss at 35% and see-through. Icons rebuilt.
- 2026-12-01: inverted to white on black (#000/#fff); icons rebuilt white-on-black.
- 2026-12-01: light/dark toggle (both schemes pixel-identical to 97b1b98 / c965bd5 in the scene); both icon sets.
- 2026-12-17: CPL logo rebuilt as vector strokes (`brand/cpl/`: SVG/PDF/PNGs + README; 4 px max deviation from the
  30k raster); the header inlines it (`currentColor`: #000 light, #fff dark); `logos/cpl.png` removed.
- 2026-12-23: BOTZO media is a video (`botzo.mp4` 848x480, 7.5 s, + `botzo.jpg` poster; optional `media.poster` in the schema);
  `once.mp4` cut to its first 6.08 s (before the camera zooms out; the run fails later).
- Open: several dimensions are estimates (ALFRED plate and projector tilt, DJ gear, DJ table size and projector mount, OptiTrack truss height and camera count,
  GAME table, RODEO's top frame); hosting undecided; build warns over 500 kB (three.js).
