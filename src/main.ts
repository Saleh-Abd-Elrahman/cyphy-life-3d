import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import projectsData from './projects.json';
import { buildRoom, type Style } from './room';
import { MODELS, type ModelParts } from './models';
import { createRobot, loadModelGeometries, type Robot } from './robots';
import {
  IDLE_CYCLE_MS, IDLE_TIMEOUT_MS, createIdle, formatPoint, modelUrl, parseParams, projectContent, type Project,
} from './ui';

// CAD models in scans/cad/ are bundled with the build; projects name them in `robot.model`.
const CAD_FILES = import.meta.glob('../scans/cad/*.{glb,gltf,stl,GLB,GLTF,STL}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// Isometric view: camera at the +x/+z corner looking down at 35.3°, no perspective.
const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.acos(1 / Math.sqrt(3));
const TURN = THREE.MathUtils.degToRad(30); // how far you can rotate either way
const IDLE_SWAY = THREE.MathUtils.degToRad(20);
const IDLE_SWAY_PERIOD_S = 40;
const COLORS = { hover: 0x1769d1, selected: 0x0a9cf5 };
const CAD_CREASE = 40; // degrees; CAD tessellation produces faint dashes at 30°

const projects = projectsData as Project[];
const params = parseParams(location.search, projects.map((p) => p.id));
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const viewLink = $<HTMLAnchorElement>('#view-link');
const list = $('#list');
const intro = $('#intro');
const card = $('#card');

// Plain list: always in the page. Visually hidden in the 3D view, where screen readers still get it.
for (const p of projects) {
  const li = document.createElement('li');
  li.append(projectContent(p, 'h2'));
  list.querySelector('ul')!.append(li);
}

const renderer = params.list ? null : tryWebGL();
if (renderer) init3D(renderer);
else showList(!params.list);

function tryWebGL(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ antialias: true });
  } catch {
    return null;
  }
}

function showList(noWebGL: boolean) {
  document.body.classList.add('list');
  list.classList.remove('sr-only');
  viewLink.textContent = '3D view';
  viewLink.href = location.pathname;
  viewLink.hidden = noWebGL;
}

function init3D(renderer: THREE.WebGLRenderer) {
  // Keep the hidden list's links out of the Tab order; the robots are the keyboard path here.
  list.querySelectorAll('a').forEach((a) => (a.tabIndex = -1));

  const stage = $('#stage');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  stage.append(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.id = 'labels';
  stage.append(labels.domElement);

  const css = getComputedStyle(document.documentElement);
  const background = new THREE.Color(css.getPropertyValue('--bg').trim());
  const baseLinewidth = 1.1 * renderer.getPixelRatio();
  const style: Style = {
    paper: 0xffffff,
    side: 0xe8eaed,
    ink: 0x2a2c30,
    tape: 0xa3a7ad,
    linewidth: baseLinewidth,
  };

  const scene = new THREE.Scene();
  scene.background = background;
  const lab = buildRoom(style);
  scene.add(lab);

  // Units are metres, y up, floor at 0, in the scan's frame (see src/room.ts).
  // Robots that belong to projects: click targets, highlighted on hover and while selected.
  const robots = new Map<string, Robot>();
  const targets = new Map<string, HTMLButtonElement>();
  let hovered: string | null = null;
  let selected: Project | null = null;
  const refresh = () => {
    for (const [id, r] of robots) r.setState(id === selected?.id ? 'selected' : id === hovered ? 'hover' : 'idle');
    renderer.domElement.style.cursor = hovered ? 'pointer' : '';
  };

  for (const p of projects) {
    if (!p.robot) continue;
    // The code-built setup, with any CAD slots drawn as their fallbacks until the files load.
    const built = MODELS[p.robot.shape ?? 'box']();
    const slots = built.cad ?? [];
    const pieces: ModelParts[] = [built, ...slots.map((slot) => slot.fallback)];
    const r = createRobot(pieces, style, COLORS);
    r.root.position.fromArray(p.robot.position);
    r.root.rotation.y = THREE.MathUtils.degToRad(p.robot.rotation ?? 0);
    r.root.userData.projectId = p.id;
    scene.add(r.root);
    robots.set(p.id, r);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'robot-target';
    button.setAttribute('aria-label', p.name);
    button.addEventListener('click', (e) => select(p, { focus: e.detail === 0 }));
    const hover = (id: string | null) => () => {
      hovered = id;
      refresh();
    };
    button.addEventListener('pointerenter', hover(p.id));
    button.addEventListener('pointerleave', hover(null));
    button.addEventListener('focus', hover(p.id));
    button.addEventListener('blur', hover(null));
    targets.set(p.id, button);
    const marker = new CSS2DObject(button);
    scene.add(marker);
    const place = () => {
      r.root.updateMatrixWorld(true);
      marker.position.copy(r.top());
    };
    place();

    const cadParts = (g: THREE.BufferGeometry[]): ModelParts => ({ solids: g, wires: [], crease: CAD_CREASE });
    slots.forEach((slot, i) => {
      const url = modelUrl(slot.file, CAD_FILES);
      if (!url) return console.warn(`scans/cad/${slot.file} not found; drawing the code-built stand-in.`);
      loadModelGeometries(url, slot.file, 1, false)
        .then((g) => {
          // Mount the file and the parts drawn with it, in the slot's frame.
          const extra = slot.withCad?.solids.map((e) => e.clone()) ?? [];
          for (const geo of [...g, ...extra]) geo.rotateY(THREE.MathUtils.degToRad(slot.rotation ?? 0)).translate(...slot.position);
          pieces[i + 1] = { ...cadParts(g), solids: [...g, ...extra] };
          r.set(pieces);
          place();
        })
        .catch((err) => console.warn(`Could not load ${slot.file}; keeping the stand-in.`, err));
    });

    // A whole-robot CAD model (robot.model) replaces the code-built setup entirely.
    const url = modelUrl(p.robot.model, CAD_FILES);
    if (p.robot.model && !url) console.warn(`scans/cad/${p.robot.model} not found; drawing the "${p.robot.shape ?? 'box'}" model.`);
    if (url) {
      loadModelGeometries(url, p.robot.model!, p.robot.scale)
        .then((g) => {
          r.set([cadParts(g)]);
          place();
        })
        .catch((err) => console.warn(`Could not load ${p.robot!.model}; keeping the code-built model.`, err));
    }
  }

  // Selecting a project swaps the intro text for its card and highlights its robot.
  function select(p: Project | null, opts: { focus?: boolean } = {}) {
    const previous = selected;
    selected = p;
    intro.hidden = !!p;
    card.hidden = !p;
    if (p) {
      const content = projectContent(p, 'h2', 'card-title', true);
      const media = content.querySelector('.project-media');
      $('#card-media').replaceChildren(...(media ? [media] : []));
      $('#card-body').replaceChildren(content);
      if (opts.focus) $('#card-title').focus();
    } else if (opts.focus && previous) {
      targets.get(previous.id)?.focus();
    }
    const q = new URLSearchParams(location.search);
    if (p) q.set('project', p.id);
    else q.delete('project');
    history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`);
    refresh();
  }
  card.querySelector('.close')!.addEventListener('click', (e) => select(null, { focus: (e as MouseEvent).detail === 0 }));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selected) select(null, { focus: true });
  });

  // Camera: orthographic and isometric, with a little rotation either way.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minPolarAngle = controls.maxPolarAngle = ISO_POLAR;
  controls.minAzimuthAngle = ISO_AZIMUTH - TURN;
  controls.maxAzimuthAngle = ISO_AZIMUTH + TURN;
  controls.minZoom = 1;
  controls.maxZoom = 4;
  const bounds = new THREE.Box3().setFromObject(lab);
  controls.target.copy(bounds.getCenter(new THREE.Vector3()));
  const setAzimuth = (a: number) => {
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSphericalCoords(100, ISO_POLAR, a));
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  };
  setAzimuth(ISO_AZIMUTH);
  // Read the angle from the camera, not the controls: the controls only learn it on their next update.
  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

  // After a drag: ease back to the isometric angle (default), or stay where released (?release=stay).
  let easing = false;
  controls.addEventListener('start', () => (easing = false));
  controls.addEventListener('end', () => (easing = params.release === 'ease'));

  // Fit the room to the stage for every angle the user can turn to, so nothing clips while rotating.
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) => new THREE.Vector3(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z),
  );
  const resize = () => {
    const { width, height } = stage.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    labels.setSize(width, height);
    const aspect = width / height;
    const current = azimuth();
    let halfW = 0;
    let halfH = 0;
    for (const a of [ISO_AZIMUTH - TURN, ISO_AZIMUTH, ISO_AZIMUTH + TURN]) {
      setAzimuth(a);
      for (const c of corners) {
        const v = c.clone().applyMatrix4(camera.matrixWorldInverse);
        halfW = Math.max(halfW, Math.abs(v.x));
        halfH = Math.max(halfH, Math.abs(v.y));
      }
    }
    setAzimuth(current);
    const half = Math.max(halfH, halfW / aspect) * 1.04;
    Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // Pointer: hover highlights a robot, a click (not a drag) selects it, a click elsewhere closes the card.
  const raycaster = new THREE.Raycaster();
  const pointerRay = (e: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
  };
  const robotAt = (e: PointerEvent) => {
    pointerRay(e);
    for (const hit of raycaster.intersectObjects([...robots.values()].map((r) => r.root), true)) {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.userData.projectId) return o.userData.projectId as string;
    }
    return null;
  };
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const id = robotAt(e);
    if (id === hovered) return;
    hovered = id;
    refresh();
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    hovered = null;
    refresh();
  });

  // Edit mode: clicks print the hit point. In dev it also overlays the processed scan for tracing.
  const readout = $('#edit-readout');
  let editing = false;
  let reference: THREE.Object3D | undefined;
  const setEditing = (on: boolean) => {
    editing = on;
    readout.hidden = !on;
    readout.textContent = 'EDIT MODE: click the model';
    if (reference) reference.visible = on;
    if (import.meta.env.DEV && on && !reference) loadReference();
  };
  async function loadReference() {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/scans/lab.glb').catch(() => null);
    if (!gltf || reference) return;
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) Object.assign(o.material, { transparent: true, opacity: 0.4, depthWrite: false });
    });
    reference = gltf.scene;
    reference.visible = editing;
    scene.add(reference);
  }
  setEditing(params.edit);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) setEditing(!editing);
  });

  let down = { x: 0, y: 0 };
  renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return; // a drag, not a click
    if (editing) {
      pointerRay(e);
      const hit = raycaster.intersectObjects(reference?.visible ? [reference, scene] : [scene], true).find((h) => h.object.type === 'Mesh');
      if (!hit) return;
      readout.textContent = formatPoint(hit.point);
      console.log(readout.textContent);
      return;
    }
    const id = robotAt(e);
    select(projects.find((p) => p.id === id) ?? null);
  });

  // Idle mode for the lab screen: gentle sway (unless reduced motion) and cycle through the projects.
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let swaying = false;
  let idleSelected = false;
  const idle = createIdle({
    timeoutMs: IDLE_TIMEOUT_MS,
    cycleMs: IDLE_CYCLE_MS,
    count: projects.length,
    onStart: () => {
      easing = false;
      swaying = !reducedMotion.matches;
    },
    onShow: (i) => {
      select(projects[i]);
      idleSelected = true;
    },
    onStop: () => {
      swaying = false;
      easing = true;
      if (idleSelected) select(null);
      idleSelected = false;
    },
  });
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) {
    window.addEventListener(type, idle.poke, { capture: true, passive: true });
  }

  const deepLinked = projects.find((p) => p.id === params.project);
  if (deepLinked) select(deepLinked);

  // Line weight follows the drawing's on-screen scale: thinner when the lab is small (phones),
  // so detailed machines don't fill in, and back to full weight when zoomed in.
  let lineScale = 0;
  const updateLineScale = () => {
    const pxPerMetre = (renderer.domElement.clientHeight / (camera.top - camera.bottom)) * camera.zoom;
    const k = THREE.MathUtils.clamp(pxPerMetre / 80, 0.5, 1.15);
    if (Math.abs(k - lineScale) < 0.02) return;
    lineScale = k;
    style.linewidth = baseLinewidth * k;
    lab.traverse((o) => {
      if (o instanceof LineSegments2) o.material.linewidth = style.linewidth;
    });
    refresh();
  };

  const timer = new THREE.Timer();
  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = timer.getDelta();
    const a = azimuth();
    if (swaying) {
      const goal = ISO_AZIMUTH + IDLE_SWAY * Math.sin((timer.getElapsed() * 2 * Math.PI) / IDLE_SWAY_PERIOD_S);
      setAzimuth(a + (goal - a) * (1 - Math.exp(-dt * 2)));
    } else if (easing) {
      const next = a + (ISO_AZIMUTH - a) * (1 - Math.exp(-dt * 5));
      easing = Math.abs(ISO_AZIMUTH - next) > 1e-4;
      setAzimuth(easing ? next : ISO_AZIMUTH);
    }
    controls.update();
    updateLineScale();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  });
}
