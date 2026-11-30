# Credits

Third-party models and data used on the site, with their licenses. Code-built models are listed at the end.

## TIAGo (PUPPET): `scans/cad/tiago/`

Robot model derived from PAL Robotics' official TIAGo description packages:

- tiago_robot/tiago_description: https://github.com/pal-robotics/tiago_robot (734095c)
- pmb2_robot/pmb2_description: https://github.com/pal-robotics/pmb2_robot (e658413)
- pal_gripper/pal_gripper_description: https://github.com/pal-robotics/pal_gripper (b6352e3)
- pal_urdf_utils: https://github.com/pal-robotics/pal_urdf_utils (f587100)

Copyright (c) PAL Robotics S.L. Licensed under the Apache License, Version 2.0; a copy is in
[LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).

Modifications: assembled from the URDF (PAL parallel gripper, fingers open, head level), split into
nine rigid bodies (base, torso lift, arm links 1-7 with the gripper on the last) each in its own link
frame, with the joint chain in `tiago.json` so the story can pose the torso and arm; loose parts under
2 cm removed, converted to glTF, materials removed, simplified with meshoptimizer. Reproduce: run
`scripts/cad/tiago.py SRC raw.glb` (it writes `SRC/tiago.urdf`), then

```
python scripts/cad/links.py SRC/tiago.urdf tiago_description=...,pmb2_description=...,pal_gripper_description=...,pal_urdf_utils=... OUT tiago \
  torso_lift_joint,arm_1_joint,arm_2_joint,arm_3_joint,arm_4_joint,arm_5_joint,arm_6_joint,arm_7_joint \
  gripper_left_finger_joint=0.044,gripper_right_finger_joint=0.044
node scripts/cad/simplify.mjs OUT/tiago-<i>.glb scans/cad/tiago/tiago-<i>.glb 0.3 0.002   # base (0): 0.12
```

## RODEO: `scans/cad/rodeo/`

Husarion Panther 2 base (WH02 mecanum wheels) with a Trossen ViperX 300S arm and gripper, the hardware
named in the RODEO pre-print (arXiv 2603.06058).

- Base: husarion/panther_ros, package `husarion_ugv_description`, commit 559e784b,
  https://github.com/husarion/panther_ros. Copyright Husarion. Apache License 2.0
  ([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)).
- Arm: Interbotix/interbotix_ros_manipulators, package `interbotix_xsarm_descriptions`, commit
  0bb2b0e6, https://github.com/Interbotix/interbotix_ros_manipulators. Copyright (c) 2023, Trossen
  Robotics. BSD 3-Clause ([LICENSES/BSD-3-Clause-Trossen-Robotics.txt](LICENSES/BSD-3-Clause-Trossen-Robotics.txt)).

Modifications: the base as one mesh (`panther-0.glb`, wheels included) and the arm split into seven
rigid bodies with its joint chain (`vx300s.json`, gripper fingers open), so the story can drive the base
and pose the arm; loose parts under 2 cm removed, converted to glTF, materials removed, simplified with
meshoptimizer (`scripts/cad/links.py`, `scripts/cad/simplify.mjs`; xacro mappings for the base:
`use_sim:=false wheel_type:=WH02`). The arm is mounted on the deck 0.2 m forward of centre (in
`src/stories.ts`). The lab's own black top frame and E-stop are not in the official model.

```
python scripts/cad/links.py panther.urdf husarion_ugv_description=... OUT panther none
python scripts/cad/links.py vx300s.urdf interbotix_xsarm_descriptions=... OUT vx300s \
  waist,shoulder,elbow,forearm_roll,wrist_angle,wrist_rotate left_finger=0.037,right_finger=-0.037
```

## ALFRED arm: `scans/cad/alfred/`

Trossen WidowX 250 6DOF (`wx250s`), named in the AIfred README. Same source, commit and BSD 3-Clause
license as the ViperX above. Gripper bar and fingers left out (`show_gripper_bar:=false
show_gripper_fingers:=false`): on ALFRED a printed bracket holding the Kodak mini projector takes the
gripper's place. Split into seven rigid bodies with the joint chain in `wx250s.json`, so the story can pose
the arm joint by joint; loose parts under 2 cm removed, converted to glTF, materials removed, simplified
with meshoptimizer:

```
xacro interbotix_xsarm_descriptions/urdf/wx250s.urdf.xacro show_gripper_bar:=false show_gripper_fingers:=false > wx250s.urdf
python scripts/cad/links.py wx250s.urdf interbotix_xsarm_descriptions=... OUT wx250s \
  waist,shoulder,elbow,forearm_roll,wrist_angle,wrist_rotate
node scripts/cad/simplify.mjs OUT/wx250s-<i>.glb scans/cad/alfred/wx250s-<i>.glb 0.3 0.002
```

The desk, the bracket, the Kodak mini projector and the overhead camera are code-built (`src/models.ts`,
`src/stories.ts`).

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
