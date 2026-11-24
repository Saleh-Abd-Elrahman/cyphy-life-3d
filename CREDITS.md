# Credits

Third-party models and data used on the site, with their licenses. Code-built models are listed at the end.

## TIAGo (PUPPET): `scans/cad/tiago.glb`

Robot model derived from PAL Robotics' official TIAGo description packages:

- tiago_robot/tiago_description: https://github.com/pal-robotics/tiago_robot (734095c)
- pmb2_robot/pmb2_description: https://github.com/pal-robotics/pmb2_robot (e658413)
- pal_gripper/pal_gripper_description: https://github.com/pal-robotics/pal_gripper (b6352e3)
- pal_urdf_utils: https://github.com/pal-robotics/pal_urdf_utils (f587100)

Copyright (c) PAL Robotics S.L. Licensed under the Apache License, Version 2.0; a copy is in
[LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).

Modifications: assembled from the URDF in PAL's "home" pose (torso lift 0.15 m, PAL parallel gripper),
merged into one mesh, converted to glTF (Y-up, metres), materials removed, simplified with
meshoptimizer from 124k to 31k triangles. Reproduce with `scripts/cad/tiago.py` then
`scripts/cad/tiago.mjs`.

## RODEO: `scans/cad/rodeo.glb`

Husarion Panther 2 base (WH02 mecanum wheels) with a Trossen ViperX 300S arm and gripper, the hardware
named in the RODEO pre-print (arXiv 2603.06058).

- Base: husarion/panther_ros, package `husarion_ugv_description`, commit 559e784b,
  https://github.com/husarion/panther_ros. Copyright Husarion. Apache License 2.0
  ([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)).
- Arm: Interbotix/interbotix_ros_manipulators, package `interbotix_xsarm_descriptions`, commit
  0bb2b0e6, https://github.com/Interbotix/interbotix_ros_manipulators. Copyright (c) 2023, Trossen
  Robotics. BSD 3-Clause ([LICENSES/BSD-3-Clause-Trossen-Robotics.txt](LICENSES/BSD-3-Clause-Trossen-Robotics.txt)).

Modifications: arm in its folded "sleep" pose on the base's top rails, merged, loose parts under 2 cm
removed, converted to glTF (Y-up, metres), materials removed, simplified with meshoptimizer
(`scripts/cad/assemble_urdf.py`, `scripts/cad/simplify.mjs`). The lab's own black top frame and E-stop
are not in the official model.

## ALFRED arm: `scans/cad/alfred-arm.glb`

Trossen WidowX 250 6DOF (`wx250s`), named in the AIfred README. Same source, commit and BSD 3-Clause
license as the ViperX above. Posed with the tool 0.40 m up and 0.28 m out, pointing down (shoulder 0.05,
elbow -0.9, wrist_angle 2.1 rad), then processed as above:

```
python scripts/cad/assemble_urdf.py raw.glb "${URDF}:interbotix_xsarm_descriptions=${PKG}:shoulder=0.05,elbow=-0.9,wrist_angle=2.1,left_finger=0.03,right_finger=-0.03:0,0,0"
node scripts/cad/simplify.mjs raw.glb scans/cad/alfred-arm.glb
```

(In zsh, write `${PKG}` with braces: `$PKG:shoulder` is read as a `:s` substitution.) The desk, monitor
and the Kodak mini projector at the arm's tool are code-built (`src/models.ts`).

## Project content and images

Project names, dates, blurbs, links and banner images come from https://cyphy.life (the lab's own
site). Banner images are loaded from cyphy.life, not copied into this repository.

## Code-built models (`src/models.ts`)

Drawn in code for this site, modelled on the project images on cyphy.life:

- **iTrash** bin, **DJESTHESIA** DJ booth, **GAME** projection table, the **ALFRED** desk, the **RODEO**
  station (desk, monitors, chair, WiBotic wireless charging station, from the lab's photos), and
  stand-ins for TIAGo, RODEO and the ALFRED arm (drawn only if their CAD files are missing).
- Generic versions of commercial devices, not manufacturer CAD (none is redistributable): a
  short-throw projector at the Optoma UHD35STx's published size, a Kodak mini projector, motion-capture
  cameras at about the size of an OptiTrack Prime body, a two-deck DJ controller with mixer, and a
  WiBotic charger enclosure.
  Brand names are trademarks of their owners.
