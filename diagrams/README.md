# Lab diagrams

Static, labelled line drawings of the lab, drawn from the site's own scene code (`src/room.ts`,
`src/models.ts`, `src/projects.json`, the stories' key frames). They are not part of the site: Vite builds
only `index.html`, so nothing here ships.

| File | What |
| --- | --- |
| `lab-iso.svg`, `lab-iso.png` | Isometric view at the site's default angle |
| `lab-plan.svg`, `lab-plan.png` | Top-down plan with a 4 m scale bar |
| `lab-scene.svg`, `lab-scene.png` | Composed scene: the same objects staged in one isometric picture (not the floor layout), at Detail A's scale |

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

## Composed scene (`lab-scene`)

A staged arrangement, not the real layout: the researcher's desk, chair and monitors front centre; the floor
waste bin, smart charger and Panther robot on the left under a section of OptiTrack truss with 8 cameras; the
microwave desk (robot arm, microwave, control box) on the right with a wall-arm camera over it; an LED strip along
the top of both back walls and two wall-mounted TVs. Objects keep their real orientation and are moved whole
(`PLACE` in `render.ts`). The truss section, that camera, the TVs and the LED strip are built in `render.ts` only.
It is drawn at Detail A's scale (4× the iso main view, same line weights), so the sheet is wider (about 9500 px).

