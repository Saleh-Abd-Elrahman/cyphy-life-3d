import * as THREE from 'three';
import { drawSolids, type Style } from './room';
import type { ModelParts } from './models';

/**
 * Loads a CAD model (GLB/glTF or STL) as plain geometry in metres, base on y = 0, centred on x = z = 0.
 * STL has no up axis in the format and CAD tools export it Z-up, so STL is turned Y-up; glTF is Y-up.
 */
export async function loadModelGeometries(url: string, fileName: string, scale = 1, recentre = true): Promise<THREE.BufferGeometry[]> {
  let geometries: THREE.BufferGeometry[];
  if (fileName.toLowerCase().endsWith('.stl')) {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    geometries = [(await new STLLoader().loadAsync(url)).rotateX(-Math.PI / 2)];
  } else {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    geometries = [];
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) geometries.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
    });
  }
  const bounds = new THREE.Box3();
  for (const g of geometries) {
    g.scale(scale, scale, scale);
    g.computeBoundingBox();
    bounds.union(g.boundingBox!);
  }
  const size = bounds.getSize(new THREE.Vector3());
  if (Math.max(size.x, size.y, size.z) > 5) {
    console.warn(`${fileName} is ${size.toArray().map((n) => n.toFixed(1)).join(' x ')} m; is it in mm? Set "scale": 0.001.`);
  }
  if (recentre) {
    const center = bounds.getCenter(new THREE.Vector3());
    for (const g of geometries) g.translate(-center.x, -bounds.min.y, -center.z);
  }
  return geometries;
}

export type RobotState = 'idle' | 'hover' | 'selected';

const HIT_PAD = 0.12; // metres added around a model's bounds for clicking and hovering
const HIT_MIN = 0.5; // smallest hit box side, so small machines stay easy to hit at true scale

/** Invisible box around the model: what the pointer actually hits. */
function hitBox(faces: THREE.Mesh[]) {
  const b = new THREE.Box3();
  for (const f of faces) b.expandByObject(f);
  b.expandByScalar(HIT_PAD);
  const size = b.getSize(new THREE.Vector3()).max(new THREE.Vector3(HIT_MIN, HIT_MIN, HIT_MIN));
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, size.y, size.z),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  );
  b.getCenter(mesh.position);
  mesh.name = 'hit';
  return mesh;
}

/**
 * One robot or setup drawn in the room's line style, with hover and selected colours. It is made of
 * pieces (the code-built setup, CAD models or their fallbacks), each drawn with its own crease angle.
 */
export function createRobot(pieces: ModelParts[], style: Style, colors: { hover: number; selected: number }) {
  const root = new THREE.Group();
  let drawn: ReturnType<typeof drawSolids>[] = [];
  let state: RobotState = 'idle';

  const apply = () => {
    const color = state === 'idle' ? style.ink : state === 'hover' ? colors.hover : colors.selected;
    const width = style.linewidth * (state === 'idle' ? 1 : 1.8);
    for (const d of drawn) {
      d.lines.material.color.set(color);
      d.lines.material.linewidth = width;
      if (d.hull) {
        const u = (d.hull.material as THREE.ShaderMaterial).uniforms;
        u.color.value.set(color);
        u.width.value = width;
      }
    }
  };

  /** Draw these pieces, replacing whatever was drawn (e.g. when a CAD model finishes loading). */
  const set = (next: ModelParts[]) => {
    for (const d of drawn) {
      d.faces.geometry.dispose();
      d.lines.geometry.dispose();
      d.hull?.geometry.dispose();
    }
    root.clear();
    drawn = next.map((p) => drawSolids(p.solids, style, true, p.wires, p.crease));
    root.add(...drawn.map((d) => d.group), hitBox(drawn.map((d) => d.faces)));
    apply();
  };
  set(pieces);

  return {
    root,
    set,
    setState(s: RobotState) {
      state = s;
      apply();
    },
    /** Top centre in world space, where the keyboard/touch target sits. */
    top() {
      const b = new THREE.Box3();
      for (const d of drawn) b.expandByObject(d.faces);
      return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
    },
  };
}

export type Robot = ReturnType<typeof createRobot>;
