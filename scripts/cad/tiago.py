"""Assemble PAL Robotics' official TIAGo (Apache-2.0) into one posed GLB. Step 1 of 2; tiago.mjs simplifies.

Needs clones (humble-devel) of pal-robotics/tiago_robot, pmb2_robot, pal_gripper, pal_urdf_utils in SRC,
and a venv with: xacro yourdfpy trimesh pycollada lxml numpy scipy.

    python scripts/cad/tiago.py SRC out.glb

Config: pmb2 base, SICK laser, TIAGo arm, Schunk FT, PAL parallel gripper, Orbbec Astra head. Pose: PAL's
"home" (arm tucked), torso at 0.15 m. Output is Y-up, metres, ROS +x (forward) along glTF +x.
"""
import os
import sys

import numpy as np
import trimesh
import xacro
import xacro.substitution_args as sa
import yourdfpy

src, out = sys.argv[1], sys.argv[2]
PACKAGES = {
    'tiago_description': 'tiago_robot/tiago_description',
    'pmb2_description': 'pmb2_robot/pmb2_description',
    'pal_gripper_description': 'pal_gripper/pal_gripper_description',
    'pal_urdf_utils': 'pal_urdf_utils',
    'pal_hey5_description': 'pal_hey5/pal_hey5_description',  # included unconditionally; meshes unused
}
EMPTY = os.path.join(src, '_empty_pkg')  # packages only used for controllers/sim; nothing visual
os.makedirs(EMPTY, exist_ok=True)


def find(pkg):
    return os.path.join(src, PACKAGES[pkg]) if pkg in PACKAGES else EMPTY


sa._eval_find = find  # no ROS install: resolve $(find pkg) to the clones

doc = xacro.process_file(
    os.path.join(src, PACKAGES['tiago_description'], 'robots/tiago.urdf.xacro'),
    mappings={'end_effector': 'pal-gripper', 'arm_type': 'tiago-arm', 'base_type': 'pmb2'},
)
urdf_path = os.path.join(src, 'tiago.urdf')
with open(urdf_path, 'w') as f:
    f.write(doc.toprettyxml(indent='  '))


def resolve(fname):
    if fname.startswith('package://'):
        pkg, rest = fname[len('package://'):].split('/', 1)
        return os.path.join(find(pkg), rest)
    return fname


robot = yourdfpy.URDF.load(urdf_path, filename_handler=resolve, load_meshes=True, build_scene_graph=True)
home = {  # PAL's "home" motion
    'torso_lift_joint': 0.15,
    'arm_1_joint': 0.20, 'arm_2_joint': -1.34, 'arm_3_joint': -0.20, 'arm_4_joint': 1.94,
    'arm_5_joint': -1.57, 'arm_6_joint': 1.37, 'arm_7_joint': 0.0,
    'head_1_joint': 0.0, 'head_2_joint': 0.0,
    'gripper_left_finger_joint': 0.044, 'gripper_right_finger_joint': 0.044,
}
robot.update_cfg({k: v for k, v in home.items() if k in robot.actuated_joint_names})

# One mesh in world space, ROS Z-up -> glTF Y-up (-90 deg about X).
mesh = trimesh.util.concatenate([g for g in robot.scene.dump() if isinstance(g, trimesh.Trimesh)])
mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
mesh.apply_translation([0, -mesh.bounds[0][1], 0])
mesh.visual = trimesh.visual.ColorVisuals()  # geometry only
mesh.export(out)
print('joints set:', sorted(set(home) & set(robot.actuated_joint_names)))
print('bounds (m):', np.round(mesh.bounds, 3).tolist(), 'triangles:', len(mesh.faces))
