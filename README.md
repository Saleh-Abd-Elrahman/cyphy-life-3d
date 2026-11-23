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
- `npm test`: Vitest (validates `src/projects.json` against `src/projects.schema.json`)

## Adding a project
Edit `src/projects.json`. `hotspot` is `[x, y, z]` in metres, y up. Links (`github`, `publication`,
`video`) are optional, each `{ "label", "url" }` with an https URL.
