# cyphy-life-3d

A single-page website showcasing the robotics lab's work. The page is a 3D scan of the lab (made with
PolyCAM) with the robots and setups in place. Clicking or tapping a project area opens a panel with the
project NAME in bold capitals, a short blurb, and links (GitHub repos, publications, videos) where they
exist. For public visitors (prospective students, collaborators, reviewers) and for showing on a screen
in the lab. Solo repo.

## Stack, and why
- Vite + TypeScript + three.js: one static page, small bundle, fast on phones and the lab screen; no
  server.
- The scan is a GLB exported from PolyCAM, compressed for the web before it's committed. Raw exports stay
  in `scans/raw/` (gitignored).
- Project content lives in one data file, `src/projects.json`, so adding a project needs no code change.
  A schema describes it, and a Vitest test validates the file against it.
- Checks: ESLint, `tsc --noEmit`, Vitest.

## Key decisions (2026-11-23)
- One page only: the 3D scan is the site.
- Panel format: NAME in bold capitals, blurb, then links (only the ones that exist).
- Works on phones (touch: tap to open, drag to orbit, pinch to zoom) and on a large lab screen.
- **Edit mode** (a key or URL flag): clicking the model prints the hit point's coordinates, ready to
  paste into `projects.json`.
- **Idle mode** for the lab screen: after ~30 s without input, slow orbit and auto-cycle through the
  project panels; any input stops it.
- **Fallback:** a plain list of the projects (NAME, blurb, links) for slow devices and screen readers.
- **Privacy:** before any scan is published, check it for faces, whiteboards, monitors and papers, and
  remove or blur them. Never commit an unchecked scan.
- Hosting: not decided yet. Keep the build static so any static host works.
- Build on a placeholder model until the PolyCAM scan exists.

## First-version goal
1. The lab scan loads, and you can orbit and zoom it.
2. Each project area is clickable or tappable and opens its panel (NAME, blurb, links).
3. All project content comes from `src/projects.json`, validated against its schema.
4. Edit mode, idle mode and the plain-list fallback work.
5. Works on a phone and on the lab screen.
6. The published scan has passed the privacy check.

## Commands
- install: `npm install`
- dev: `npm run dev`
- test: `npm test` (Vitest: projects.json schema, unique ids, https links)
- lint / typecheck: `npm run lint` · `npm run typecheck`
- build: `npm run build` → `dist/` (`npm run preview` to serve it)
- deploy: **TBD** (hosting not decided)

## Current state
- 2026-11-23: created, not scaffolded.
- 2026-11-23: scaffolded (5f0b78f). Placeholder 20 × 10 m lab with 0.5 m robot boxes, orbit and zoom,
  2 dummy projects. Next: hotspots and panel (job 2). Build warns the bundle is over 500 kB (three.js).
