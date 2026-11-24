"""Assemble official URDF robot descriptions into one plain-geometry GLB (Y-up, metres).

Used to build scans/cad/*.glb from manufacturer ROS description packages (see CREDITS.md).
Needs: pip install xacro yourdfpy trimesh pycollada lxml (a scratch venv is fine).

  python assemble_urdf.py out.glb ROBOT [ROBOT ...]
  ROBOT = urdf_path:pkg=dir[,pkg=dir]:joint=rad[,joint=rad]:x,y,z[:mount_link]

Each robot is posed (unlisted joints at 0), merged from its visual meshes, and placed at x,y,z
(URDF frame, Z-up). With mount_link, x,y,z is relative to that link's top in the first robot.
The result is turned Z-up -> Y-up and written without materials or textures.
"""
import sys

import numpy as np
import trimesh
import yourdfpy


def load(spec):
    parts = spec.split(':')
    urdf, pkgs = parts[0], dict(p.split('=') for p in parts[1].split(',') if p)
    pose = {k: float(v) for k, v in (p.split('=') for p in parts[2].split(',') if p)} if len(parts) > 2 else {}
    offset = np.array([float(v) for v in parts[3].split(',')]) if len(parts) > 3 else np.zeros(3)
    mount = parts[4] if len(parts) > 4 else None

    def resolve(fname):
        for pkg, path in pkgs.items():
            fname = fname.replace(f'package://{pkg}/', path.rstrip('/') + '/')
        return fname

    robot = yourdfpy.URDF.load(urdf, filename_handler=resolve, build_collision_scene_graph=False, load_collision_meshes=False)
    robot.update_cfg({j: pose.get(j, 0.0) for j in robot.actuated_joint_names})
    return robot, offset, mount


MIN_PART = 0.02  # metres: loose parts smaller than this (bolts, nuts, washers) only add line noise


def merged(robot):
    mesh = robot.scene.to_geometry()  # visual meshes in the posed URDF frame
    mesh = trimesh.Trimesh(vertices=mesh.vertices, faces=mesh.faces, process=True)
    parts = [p for p in mesh.split(only_watertight=False) if p.extents.max() >= MIN_PART]
    return trimesh.util.concatenate(parts)


def top_surface(mesh, min_area=0.01):
    """Height of the highest upward-facing surface with real area (skips antennas and knobs)."""
    up = mesh.face_normals[:, 2] > 0.97
    heights = np.round(mesh.triangles_center[up][:, 2], 2)
    areas = mesh.area_faces[up]
    return max(h for h in set(heights) if areas[heights == h].sum() >= min_area)


def main():
    out, specs = sys.argv[1], sys.argv[2:]
    meshes, first = [], None
    for spec in specs:
        robot, offset, mount = load(spec)
        m = merged(robot)
        if mount and first is not None:
            origin = first.scene.graph.get(mount)[0][:3, 3]
            offset = offset + np.array([origin[0], origin[1], top_surface(merged(first))])
        m.apply_translation(offset)
        meshes.append(m)
        first = first or robot
    mesh = trimesh.util.concatenate(meshes)
    mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))  # Z-up -> Y-up
    mesh.apply_translation([0, -mesh.bounds[0][1], 0])  # stand on y = 0
    mesh.visual = trimesh.visual.ColorVisuals()
    mesh.export(out)
    size = mesh.bounds[1] - mesh.bounds[0]
    print(f'{out}: {len(mesh.faces)} tris, size x{size[0]:.3f} y{size[1]:.3f} z{size[2]:.3f} m')


if __name__ == '__main__':
    main()
