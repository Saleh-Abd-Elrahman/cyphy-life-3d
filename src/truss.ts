import * as THREE from 'three';
import { drawSolids, type Style } from './room';
import { optitrackRig } from './models';

// The OptiTrack truss hangs over everything, so while a machine is hovered or selected, the truss
// pieces in front of it on screen fade away (a local cutaway) and come back when it's released.
// It recedes: faint lines, and faces that only hide the truss's own hidden lines (depth only, drawn
// after everything else), so the projects show through it.

const OPACITY = 0.35; // the truss's line opacity when shown
const CUT_MARGIN = 0.01; // screen-space margin around the machine (NDC units)

export function createTruss(style: Style) {
  const group = new THREE.Group();
  group.name = 'truss';
  const pieces = optitrackRig().map((p) => {
    const d = drawSolids(p.solids, style, true, p.wires);
    Object.assign(d.faces.material as THREE.Material, { transparent: true, colorWrite: false });
    d.faces.renderOrder = 20;
    Object.assign(d.lines.material, { transparent: true, opacity: OPACITY });
    d.lines.renderOrder = 21;
    if (d.hull) {
      (d.hull.material as THREE.ShaderMaterial).transparent = true;
      (d.hull.material as THREE.ShaderMaterial).uniforms.opacity.value = OPACITY;
      d.hull.renderOrder = 21;
    }
    group.add(d.group);
    return { d, box: new THREE.Box3().setFromObject(d.group), opacity: OPACITY };
  });

  let focus: THREE.Box3 | null = null;
  const corner = new THREE.Vector3();
  const screenRect = (b: THREE.Box3, camera: THREE.Camera) => {
    const r = new THREE.Box2();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
      r.expandByPoint(new THREE.Vector2(corner.x, corner.y));
    }
    return r;
  };

  return {
    group,
    /** The machine to keep clear (its world bounds), or null. */
    focus(box: THREE.Box3 | null) {
      focus = box;
    },
    /** Eases each piece towards shown or cut away; call once a frame. */
    update(camera: THREE.Camera, dt: number) {
      const keep = focus && screenRect(focus, camera).expandByScalar(CUT_MARGIN);
      const k = 1 - Math.exp(-dt * 12);
      for (const p of pieces) {
        const target = keep && keep.intersectsBox(screenRect(p.box, camera)) ? 0 : OPACITY;
        if (p.opacity === target) continue;
        p.opacity = Math.abs(target - p.opacity) < 0.01 ? target : p.opacity + (target - p.opacity) * k;
        p.d.lines.material.opacity = p.opacity;
        if (p.d.hull) (p.d.hull.material as THREE.ShaderMaterial).uniforms.opacity.value = p.opacity;
                p.d.group.visible = p.opacity > 0.01;
      }
    },
  };
}
