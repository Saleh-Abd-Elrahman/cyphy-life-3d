"""Split an official URDF robot into rigid bodies, one GLB each, plus a joint chain, for posing in the browser.

Used for the robots the stories move joint by joint (TIAGo for PUPPET, the ViperX for RODEO; see CREDITS.md).
Needs: pip install yourdfpy trimesh pycollada lxml (a scratch venv is fine).

  python links.py URDF pkg=dir[,pkg=dir] OUT_DIR NAME moving_joint[,..] [locked_joint=rad,..]

A body is a moving joint's child link plus every link hanging off it through fixed or locked joints
(the root body hangs off the root link). Each body is written as OUT_DIR/NAME-<i>.glb in its own link
frame (URDF, Z-up, metres, no materials), and OUT_DIR/NAME.json lists, per body, the joint that moves
it: parent body, origin (4x4 row-major, parent body frame -> joint frame at 0), axis, and type
(revolute or prismatic). The browser turns the root Z-up -> Y-up; everything below stays in URDF frames.
"""
import json
import os
import sys

import numpy as np
import trimesh
import yourdfpy

MIN_PART = 0.02  # metres: loose parts smaller than this (bolts, nuts) only add line noise


def main():
    urdf, pkgs, out_dir, name, moving = sys.argv[1:6]
    pkgs = dict(p.split('=') for p in pkgs.split(',') if p)
    moving = moving.split(',')
    locked = {k: float(v) for k, v in (p.split('=') for p in (sys.argv[6] if len(sys.argv) > 6 else '').split(',') if p)}

    def resolve(fname):
        for pkg, path in pkgs.items():
            fname = fname.replace(f'package://{pkg}/', path.rstrip('/') + '/')
        return fname

    robot = yourdfpy.URDF.load(urdf, filename_handler=resolve, build_collision_scene_graph=False, load_collision_meshes=False)
    robot.update_cfg({j: locked.get(j, 0.0) for j in robot.actuated_joint_names})  # moving joints at 0
    joints = {j.child: j for j in robot.robot.joints}
    root = robot.base_link

    def body_of(link):  # the link that heads this link's body
        while link != root and joints[link].name not in moving:
            link = joints[link].parent
        return link

    heads = [root] + [j.child for j in robot.robot.joints if j.name in moving]
    world = {l: robot.get_transform(l, root) for l in heads}
    meshes = {h: [] for h in heads}
    for node in robot.scene.graph.nodes_geometry:
        T, geom = robot.scene.graph[node]
        link = robot.scene.graph.transforms.parents[node]
        while link not in joints and link != root:  # visual frames hang under their link
            link = robot.scene.graph.transforms.parents[link]
        m = robot.scene.geometry[geom].copy()
        h = body_of(link)
        m.apply_transform(np.linalg.inv(world[h]) @ T)
        meshes[h].append(m)

    chain = []
    os.makedirs(out_dir, exist_ok=True)
    for i, h in enumerate(heads):
        file = f'{name}-{i}.glb'
        parts = [p for m in meshes[h] for p in trimesh.Trimesh(m.vertices, m.faces).split(only_watertight=False) if p.extents.max() >= MIN_PART]
        if parts:
            mesh = trimesh.util.concatenate(parts)
            mesh.visual = trimesh.visual.ColorVisuals()
            mesh.export(os.path.join(out_dir, file))
        entry = {'file': file if parts else None, 'link': h}
        if h != root:
            j = joints[h]
            p = body_of(j.parent)
            # parent body frame -> joint frame: through the fixed/locked links, then the joint's origin.
            origin = np.linalg.inv(world[p]) @ robot.get_transform(j.parent, root) @ j.origin
            entry |= {'joint': j.name, 'parent': heads.index(p), 'origin': np.round(origin, 6).flatten().tolist(),
                      'axis': j.axis.tolist(), 'type': j.type}
        chain.append(entry)
        print(f'{i} {h}: {sum(len(p.faces) for p in parts)} tris')
    with open(os.path.join(out_dir, f'{name}.json'), 'w') as f:
        json.dump(chain, f, indent=1)


if __name__ == '__main__':
    main()
