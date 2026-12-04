# Lab diagrams

Static, labelled line drawings of the lab, drawn from the site's own scene code (`src/room.ts`,
`src/models.ts`, `src/projects.json`, the stories' key frames). They are not part of the site: Vite builds
only `index.html`, so nothing here ships.

| File | What |
| --- | --- |
| `lab-iso.svg`, `lab-iso.png` | Isometric view at the site's default angle |
| `lab-plan.svg`, `lab-plan.png` | Top-down plan with a 4 m scale bar |

PNGs are 4250 px wide. The SVGs are vector, with one `<g>` per category (`truss`, `camera`, `led`, `screen`,
`rodeo`, `once`, `context`).

## Re-render

```sh
npm run diagrams   # = node diagrams/render.mjs; needs Chrome (set CHROME_PATH if it isn't found)
```

It starts Vite, opens `diagrams/diagram.html` in headless Chrome, and writes the four files above.
`render.ts` does the drawing. Lines hidden behind solids are removed, and the truss is drawn see-through, as
on the site. Each label snaps to the nearest visible pixel of its own category near a point on its object.
If a label has nothing to point at, the run fails and writes nothing.

## What is shown

- **Highlighted:** the OptiTrack truss, its 16 cameras, the LED strip, the monitors, RODEO's setup (robot,
  charger, floor iTrash bin, desk, chair) and ONCE's setup (microwave, arm, control box, desk).
- **Faint, for context:** the room and the other projects.
- **What the scene doesn't have:** no TVs (only desk monitors), and no LED strips other than the one on the
  iTrash cabinet.
- Moving parts are drawn at each story's key frame, the same pose as reduced motion.
- To change a label or what is highlighted, edit `labels()` / `SCREENS` / `LED` in `render.ts`.
