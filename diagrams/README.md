# Lab diagrams

Static, labelled line drawings of the lab, drawn from the site's own scene code (`src/room.ts`,
`src/models.ts`, `src/projects.json`, the stories' key frames). They are not part of the site: Vite builds
only `index.html`, so nothing here ships.

| File | What |
| --- | --- |
| `lab-iso.svg`, `lab-iso.png` | Isometric view at the site's default angle |
| `lab-plan.svg`, `lab-plan.png` | Top-down plan with a 4 m scale bar |
| `once-process.{svg,pdf,png}`, `rodeo-process.{svg,pdf,png}` (PNG 600 dpi) | Process figures, journal single column (88 mm wide, at most 50 mm tall): a main view and numbered step panels (see below) |
| `lab-scene.{svg,pdf,png}`, `lab-scene-180mm.png` | Figure 1: the same objects staged in one room (not the floor layout), in one-point perspective facing the back wall; a research-paper figure 180 mm wide |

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

A staged arrangement, not the real layout, styled as a research-paper figure 180 mm wide and drawn in one-point
perspective: the eye stands on the room's centre line at 2.0 m and looks level at the back wall through a 28 mm lens
on a 36 mm wide frame, so the back wall is a flat rectangle and the side walls, truss and floor grid run to one
central vanishing point. The frame is shifted down (as with a shift lens) to put the wall tops just inside it and
cut just below the lowest object; the eye stands as near the back wall as it can while every object fits
(`frontCamera`). The near wall and the truss beam along it are not drawn, and the caption says so.

- The OptiTrack truss runs along the side and back walls, 0.45 m in from them, with three cameras under each beam (`truss`).
- Left: the robot area (Panther, smart charger, floor waste bin facing the viewer) under the left beam. Right: the
  microwave desk (robot arm, microwave, control box) facing the viewer, left of the right-hand truss tower, with a camera
  clamped to the truss beam above it (`trussCamera`). Foreground centre: the researcher desk, two monitors and the chair, turned side-on so screens and
  chair read. Back wall: two TVs. `VARIANTS` in `render.ts` holds the walls, places and caption.
- The LED strip runs along the top of the three drawn walls; a 0.5 m floor grid stands in for a scale bar (a scale bar
  would be wrong in perspective).

Style: black lines, a grey room and grid, two accents (blue OptiTrack, red robots: `PAPER_INK`); line weights
0.1 to 0.2 mm; Helvetica at 8 pt (7.5 pt in the callouts). Each object has a circled number on a short leader,
placed automatically where it covers the least of the drawing (`placeCallouts`); the numbered key (`KEY`), the grid
note and the caption sit below it.

Outputs: `.svg` (sized in mm), `.pdf` (vector, printed by Chrome), `-180mm.png` (300 dpi) and `.png`
(full resolution, about 8400 px); both PNGs carry their physical size (180 mm). `DIAGRAMS_FORCE=1 npm run diagrams`
writes the files even when a label finds nothing to point at, to see why.

## Process figures (`once-process`, `rodeo-process`)

A redraw of a friend's two figures (references in `diagrams/reference/`, not committed) in his style: pastel fills with
darker outlines of the same hue, a colour legend by role (ONCE: Robot / Laboratory sensors / Displays / Compute;
RODEO: Robots / Laboratory sensors / Displays / Smart environment). The robots and props are ours: the site's setups
and stories (`src/models.ts`, `src/stories.ts`), posed by the story itself at each step. Step times are found in the
story by what happens (tray lifted, tray in, door half shut, ...) for ONCE, and from its keyframes for RODEO.
Built in `diagrams/process.ts` only: the GPU server (on the floor left of the desk), the 'plots' monitor, RODEO's table and monitor, the gantry truss with OptiTrack
cameras, projector, display and room camera, the projection mat and floor; drawn flat: the 'detection' and 'planned
motion' screens and the room camera beside the ONCE bench, the MQTT link. Lines are vector; the fills are a 600 dpi image
under them. Size: 88 mm wide, at most 50 mm tall (`FIG_MM`, `FIG_H_MM`); text 6 pt (5 pt on screens). Layout per figure
(`layout`): ONCE has the main view over one row of 7 panels; RODEO has the main view left of a 3 × 2 grid, one outbound
path (dock, object, iTrash) with markers 1-5 on it and 6 at the charger, the robot docked, the object drawn 2× size.
No text in the main views (the legend names the roles). Rearranged for the figures only (`src/` unchanged): ONCE's cell
(arm, microwave, tray) sits 0.4 m right (`CELL`) with the monitor and D415 at the desk's left end (`ONCE_AT`); RODEO's
iTrash is turned a quarter turn, openings to the viewer, together with the robot parked at it (`binAt`, `PARK`), since
the story's drop pose needs the robot at the bin's room end. `DIAGRAMS_ONLY=process npm run diagrams` renders just these two.
