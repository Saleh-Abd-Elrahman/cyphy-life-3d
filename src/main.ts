import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import projectsData from './projects.json';
import {
  IDLE_CYCLE_MS, IDLE_TIMEOUT_MS, createIdle, formatPoint, parseParams, projectContent, type Project,
} from './ui';

const projects = projectsData as Project[];
const params = parseParams(location.search, projects.map((p) => p.id));
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const viewLink = $<HTMLAnchorElement>('#view-link');
const list = $('#list');
const panel = $<HTMLDialogElement>('#panel');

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
  list.classList.remove('sr-only');
  viewLink.textContent = '3D view';
  viewLink.href = location.pathname;
  viewLink.hidden = noWebGL;
}

/** Opens the project panel: modal for a user's choice, non-modal (no backdrop) while idle. */
function openPanel(p: Project, modal = true) {
  $('#panel-body').replaceChildren(projectContent(p, 'h2', 'panel-title'));
  if (!panel.open) {
    if (modal) panel.showModal();
    else panel.show();
  }
}
panel.querySelector('.close')!.addEventListener('click', () => panel.close());
panel.addEventListener('click', (e) => {
  if (e.target === panel) panel.close(); // tap on the backdrop
});

function init3D(renderer: THREE.WebGLRenderer) {
  document.body.classList.add('scene');
  // Keep the hidden list's links out of the Tab order; the hotspots are the keyboard path here.
  list.querySelectorAll('a').forEach((a) => (a.tabIndex = -1));

  // Units are metres, y up, origin at the room's floor centre, so hotspot coordinates
  // carry over once the PolyCAM scan replaces the placeholder.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.prepend(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.id = 'labels';
  renderer.domElement.after(labels.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111111);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(5, 10, 5);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  camera.position.set(0, 12, 16);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.autoRotateSpeed = 0.5;

  // The placeholder shows until the scan (made by `npm run scan`) loads; it stays if there is none.
  let lab: THREE.Object3D = placeholderLab();
  scene.add(lab);
  new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${import.meta.env.BASE_URL}lab.glb`)
    .then((gltf) => {
      scene.remove(lab);
      lab = gltf.scene;
      scene.add(lab);
      frameRoom();
    })
    .catch(() => console.info('No scan at public/lab.glb; showing the placeholder lab.'));

  for (const p of projects) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hotspot';
    b.title = p.name;
    b.setAttribute('aria-label', p.name);
    b.addEventListener('click', () => openPanel(p));
    const marker = new CSS2DObject(b);
    marker.position.fromArray(p.hotspot);
    scene.add(marker);
  }

  // Edit mode: click (not drag) the model to get the hit point in metres.
  const readout = $('#edit-readout');
  let editing = false;
  const setEditing = (on: boolean) => {
    editing = on;
    readout.hidden = !on;
    readout.textContent = 'EDIT MODE: click the model';
  };
  setEditing(params.edit);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey && !panel.open) setEditing(!editing);
  });
  const raycaster = new THREE.Raycaster();
  let down = { x: 0, y: 0 };
  renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!editing || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(lab, true)[0];
    if (!hit) return;
    readout.textContent = formatPoint(hit.point);
    console.log(readout.textContent);
  });

  // Idle mode for the lab screen: slow orbit (unless reduced motion) and cycle the panels.
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let idleOpened = false;
  const idle = createIdle({
    timeoutMs: IDLE_TIMEOUT_MS,
    cycleMs: IDLE_CYCLE_MS,
    count: projects.length,
    onStart: () => (controls.autoRotate = !reducedMotion.matches),
    onShow: (i) => {
      openPanel(projects[i], false);
      idleOpened = true;
    },
    onStop: () => {
      controls.autoRotate = false;
      if (idleOpened) panel.close();
      idleOpened = false;
    },
  });
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) {
    window.addEventListener(type, idle.poke, { capture: true, passive: true });
  }

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    labels.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 70 : 50; // portrait phones need a wider view
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();
  // Aim at the room's centre and back off until its width fits on screen.
  function frameRoom() {
    const box = new THREE.Box3().setFromObject(lab);
    const extent = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    controls.target.copy(box.getCenter(new THREE.Vector3())).setY(1);
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    const dist = THREE.MathUtils.clamp((0.55 * extent) / halfWidth, extent, controls.maxDistance);
    camera.position.set(0, 12, 16).normalize().multiplyScalar(dist).add(controls.target);
  }
  frameRoom();

  const deepLinked = projects.find((p) => p.id === params.project);
  if (deepLinked) openPanel(deepLinked);

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  });
}

function placeholderLab(): THREE.Group {
  const lab = new THREE.Group();
  const W = 20, D = 10, H = 3;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x777777 }),
  );
  floor.rotation.x = -Math.PI / 2;
  lab.add(floor);

  // Back and side walls only, so the default camera can see in.
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, side: THREE.DoubleSide });
  const walls: [number, number, number, number, number][] = [
    [W, 0, H / 2, -D / 2, 0], // back: width, x, y, z, rotY
    [D, -W / 2, H / 2, 0, Math.PI / 2],
    [D, W / 2, H / 2, 0, Math.PI / 2],
  ];
  for (const [w, x, y, z, ry] of walls) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallMat);
    wall.position.set(x, y, z);
    wall.rotation.y = ry;
    lab.add(wall);
  }

  // ~0.5 m boxes standing in for robots.
  const robots: [number, number, number][] = [[-6, 0, -2], [0, 0, 1], [5, 0, -3], [7, 0, 2]];
  robots.forEach(([x, , z], i) => {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.5, 0.5),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / robots.length, 0.6, 0.5) }),
    );
    box.position.set(x, 0.25, z);
    lab.add(box);
  });
  return lab;
}
