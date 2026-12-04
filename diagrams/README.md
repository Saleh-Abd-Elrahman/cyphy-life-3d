# Lab diagrams

Static, labelled line drawings of the lab, drawn from the site's own scene code (`src/room.ts`,
`src/models.ts`, `src/projects.json`, the stories' key frames). They are not part of the site: Vite builds
only `index.html`, so nothing here ships.

| File | What |
| --- | --- |
| `lab-iso.svg`, `lab-iso.png` | Isometric view at the site's default angle |
| `lab-plan.svg`, `lab-plan.png` | Top-down plan with a 4 m scale bar |
| `lab-scene.svg`, `.pdf`, `.png`, `-180mm.png` | Figure 1: the same objects staged in one isometric picture (not the floor layout), as a research-paper figure 180 mm wide |

Each sheet has a main view, framed on the truss (the room is cut at the edges), labelled only for the truss, a
camera and the LED strip, and two detail insets below it at up to 4× the main view: **A** the mobile-robot corner
(robot, charger, bin, desk, monitors, chair) and **B** the microwave desk (arm, microwave, control box, desk). Each
inset is boxed in the main view and joined to it by a dashed line; the object labels are in the insets, which leave
out the truss. Object lines are drawn heavier than the room.

PNGs are 4250 px wide. The SVGs are vector, with a `<g>` per object type (`truss`, `camera`, `led`, `display`,
`robot`, `equipment`, `room`).

## Re-render

```sh
npm run diagrams   # = node diagrams/render.mjs; needs Chrome (set CHROME_PATH if it isn't found)
```

It starts Vite, opens `diagrams/diagram.html` in headless Chrome, and writes the four files above.
`render.ts` does the drawing. Lines hidden behind solids are removed, and the truss is drawn see-through, as
on the site. Each label snaps to the nearest visible pixel of its own object type near a point on its object.
If a label has nothing to point at, the run fails and writes nothing.

## What is shown

Only these objects, coloured by type:
- **OptiTrack:** the truss (drawn see-through) and its 16 cameras.
- **LED strip:** drawn in the diagram only (the site's scene has none here): a ring along the inner face of the truss's
  four outer top chords. The site's cabinet strip (iTrash) isn't drawn.
- **Displays:** the two monitors.
- **Robots:** the Panther robot with its arm, and the robot arm by the microwave.
- **Furniture and equipment:** the wireless charger, the floor waste bin, two desks, the office chair, the
  microwave and the control box.
- **Room:** the floor, the walls and the base, faint.

Everything else in the site's scene is left out. The scene has no TVs. Moving parts are drawn at the site's
key frame (the reduced-motion pose). To change labels or what is kept, edit `labels()`, `stationPart()`,
`oncePart()` and the size lists in `render.ts`.

## Composed scene (`lab-scene`): Figure 1

A staged arrangement, not the real layout, styled as a research-paper figure 180 mm wide: the researcher desk, chair
and monitors front centre (clear of the truss's front tower); the floor waste bin, smart charger and Panther robot on
the left under a section of OptiTrack truss with 8 cameras; the microwave desk (robot arm, microwave, control box) on
the right under a ceiling-mounted camera (drop rod from a ceiling plate; the ceiling isn't drawn); an LED strip
along the top of both back walls and two wall-mounted TVs. Objects keep their real orientation and are moved whole
(`PLACE` in `render.ts`). The truss section, that camera, the TVs, the LED strip and a 0.5 m floor grid are built in
`render.ts` only.

Style: black lines, a grey room and grid, two accents (blue OptiTrack, red robots: `PAPER_INK`); line weights
0.1 to 0.2 mm; Helvetica at 8 pt (7.5 pt in the callouts). Each object has a circled number on a short leader,
placed automatically where it covers the least of the drawing (`placeCallouts`); the numbered key (`KEY`), a 1 m
scale bar (valid along all three axes in this true isometric view) and the caption (`CAPTION`) sit below it.

Outputs: `lab-scene.svg` (sized in mm), `lab-scene.pdf` (vector, printed by Chrome), `lab-scene-180mm.png` (300 dpi)
and `lab-scene.png` (full resolution, about 8400 px); both PNGs carry their physical size (180 mm).
