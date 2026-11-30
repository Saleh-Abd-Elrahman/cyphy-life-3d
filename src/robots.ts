import * as THREE from 'three';
import { drawSolids, type Style } from './room';
import { MODELS, type ModelParts } from './models';
import { modelUrl, type Project } from './ui';

// CAD models in scans/cad/ are bundled with the build; projects name them in `robot.model`.
export const CAD_FILES = import.meta.glob('../scans/cad/*.{glb,gltf,stl,GLB,GLTF,STL}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
export const CAD_CREASE = 40; // degrees; CAD tessellation produces faint dashes at 30°

type RobotSpec = NonNullable<Project['robot']>;
const cadParts = (g: THREE.BufferGeometry[]): ModelParts => ({ solids: g, wires: [], crease: CAD_CREASE });

/** CAD slots drawn in place; `moving` ones are drawn (and moved) by the setup's story (src/stories.ts). */
const staticSlots = (built: ModelParts) => (built.cad ?? []).filter((slot) => !slot.moving);

/** What to draw right away: the code-built model, with any CAD slots as their code stand-ins. */
export function initialParts(robot: RobotSpec): ModelParts[] {
  const built = MODELS[robot.shape ?? 'box']();
  return [built, ...staticSlots(built).map((slot) => slot.fallback)];
}

/**
 * The finished model with its CAD files loaded: a whole-robot `model` replaces the code-built one;
 * otherwise each CAD slot is mounted in place. A file that's missing or fails keeps its stand-in.
 * Used by the site and by the icon exporter, so both draw the same thing.
 */
export async function finalParts(robot: RobotSpec, files: Record<string, string>): Promise<ModelParts[]> {
  const url = modelUrl(robot.model, files);
  if (robot.model && !url) console.warn(`scans/cad/${robot.model} not found; drawing the "${robot.shape ?? 'box'}" model.`);
  if (url) {
    try {
      return [cadParts(await loadModelGeometries(url, robot.model!, robot.scale))];
    } catch (err) {
      console.warn(`Could not load ${robot.model}; keeping the code-built model.`, err);
    }
  }
  const built = MODELS[robot.shape ?? 'box']();
  const slots = staticSlots(built);
  const pieces: ModelParts[] = [built, ...slots.map((slot) => slot.fallback)];
  await Promise.all(
    slots.map(async (slot, i) => {
      const slotUrl = modelUrl(slot.file, files);
      if (!slotUrl) return console.warn(`scans/cad/${slot.file} not found; drawing the code-built stand-in.`);
      try {
        const g = await loadModelGeometries(slotUrl, slot.file, 1, false);
        // Mount the file and the parts drawn with it, in the slot's frame.
        const extra = slot.withCad?.solids.map((e) => e.clone()) ?? [];
        for (const geo of [...g, ...extra]) geo.rotateY(THREE.MathUtils.degToRad(slot.rotation ?? 0)).translate(...slot.position);
        pieces[i + 1] = { ...cadParts([...g, ...extra]), crease: slot.crease ?? CAD_CREASE };
      } catch (err) {
        console.warn(`Could not load ${slot.file}; keeping the stand-in.`, err);
      }
    }),
  );
  return pieces;
}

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

/** Bounds of these faces in `root`'s frame (or a small box on the floor when there are none yet). */
function localBounds(root: THREE.Object3D, faces: THREE.Mesh[]) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const b = new THREE.Box3();
  const m = new THREE.Matrix4();
  for (const f of faces) {
    if (!f.geometry.boundingBox) f.geometry.computeBoundingBox();
    if (!f.geometry.boundingBox!.isEmpty()) b.union(f.geometry.boundingBox!.clone().applyMatrix4(m.multiplyMatrices(toRoot, f.matrixWorld)));
  }
  return b.isEmpty() ? b.setFromCenterAndSize(new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(0.5, 0.5, 0.5)) : b;
}

/** Invisible box around the model (incl. its story's moving hardware): what the pointer actually hits. */
function hitBox(b: THREE.Box3) {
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
  // Moving parts (src/stories.ts): kept across set(), highlighted with the rest.
  const extras = new THREE.Group();
  const extraDrawn: ReturnType<typeof drawSolids>[] = [];

  const apply = () => {
    const color = state === 'idle' ? style.ink : state === 'hover' ? colors.hover : colors.selected;
    const width = style.linewidth * (state === 'idle' ? 1 : 1.8);
    for (const d of [...drawn, ...extraDrawn]) {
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
    root.add(...drawn.map((d) => d.group), extras);
    rehit();
    apply();
  };
  // The static line work counts too; moving story hardware by its faces.
  const faces = (): THREE.Mesh[] => [...drawn.flatMap((d) => [d.faces, d.lines]), ...extraDrawn.map((d) => d.faces)];
  let hit: THREE.Mesh | null = null;
  const rehit = () => {
    if (hit) root.remove(hit);
    hit = hitBox(localBounds(root, faces()));
    root.add(hit);
  };
  set(pieces);

  return {
    root,
    set,
    extras,
    /** Moving parts drawn in the robot's colours (hover, selected); add their groups to `extras`. */
    highlightWith(d: ReturnType<typeof drawSolids>[]) {
      extraDrawn.push(...d);
      rehit();
      apply();
    },
    setState(s: RobotState) {
      state = s;
      apply();
    },
    /** Top centre in world space, where the keyboard/touch target sits. */
    top() {
      const b = localBounds(root, faces());
      return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2).applyMatrix4(root.matrixWorld);
    },
  };
}

export type Robot = ReturnType<typeof createRobot>;
