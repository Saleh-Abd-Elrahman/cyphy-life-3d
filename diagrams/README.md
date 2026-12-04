# Lab diagrams

Static, labelled line drawings of the lab, drawn from the site's own scene code (`src/room.ts`,
`src/models.ts`, `src/projects.json`, the stories' key frames). They are not part of the site: Vite builds
only `index.html`, so nothing here ships.

| File | What |
| --- | --- |
| `lab-iso.svg`, `lab-iso.png` | Isometric view at the site's default angle |
| `lab-plan.svg`, `lab-plan.png` | Top-down plan with a 4 m scale bar |
| `lab-scene.{svg,pdf,png}`, `lab-scene-180mm.png` | Figure 1, view A: the same objects staged in one room (not the floor layout), in perspective from one corner; a research-paper figure 180 mm wide |
| `lab-scene-b.{svg,pdf,png}`, `lab-scene-b-180mm.png` | The same figure from the opposite corner (view B), to choose between |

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

## Composed scene (`lab-scene`, `lab-scene-b`): Figure 1

A staged arrangement, not the real layout, styled as a research-paper figure 180 mm wide and drawn in two-point
perspective: the eye stands in one corner at 2.5 m, looks level at the opposite corner through a 24 mm lens on a
36 × 24 mm frame, and the frame is shifted down (as with a shift lens) so verticals stay vertical
(`cornerCamera`). The two far walls frame the scene; the near walls and the near half of the truss (its beams
and the tower beside the eye, under 2 m away) are not drawn, and the caption says so.

- The OptiTrack truss runs round the whole room, 0.45 m in from the walls, with three cameras under each beam (`truss`).
- View A (`lab-scene`, from corner +x +z): robot area (Panther, smart charger, floor waste bin) on the left; the microwave
  desk (robot arm, microwave, control box) on the right against the back wall, with a camera clamped to the truss
  beam above it (`trussCamera`); the researcher desk, monitors and chair in front; TVs on the back wall.
- View B (`lab-scene-b`, the opposite corner): the same room, except that what stood against A's far walls would be
  beside the eye and out of the lens, so the microwave desk stands against B's left far wall (turned to keep its back to the
  wall) and the TVs hang on B's right far wall. `VARIANTS` in `render.ts` holds each view's corner, walls, places and caption.
- The LED strip runs along the top of the two drawn walls; a 0.5 m floor grid stands in for a scale bar (a scale bar
  would be wrong in perspective).

Style: black lines, a grey room and grid, two accents (blue OptiTrack, red robots: `PAPER_INK`); line weights
0.1 to 0.2 mm; Helvetica at 8 pt (7.5 pt in the callouts). Each object has a circled number on a short leader,
placed automatically where it covers the least of the drawing (`placeCallouts`); the numbered key (`KEY`), the grid
note and the caption sit below it.

Outputs per view: `.svg` (sized in mm), `.pdf` (vector, printed by Chrome), `-180mm.png` (300 dpi) and `.png`
(full resolution, about 8400 px); both PNGs carry their physical size (180 mm). `DIAGRAMS_FORCE=1 npm run diagrams`
writes the files even when a label finds nothing to point at, to see why.
