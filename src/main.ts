import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import projectsData from './projects.json';
import { buildRoom, type Style } from './room';
import { THEMES, recolour, sceneTheme, themeSync, type Theme } from './theme';
import { createTruss } from './truss';
import { BLUE_STORIES, STORY_PERIOD, buildStory, drawStory, type Story } from './stories';
import { CAD_FILES, createRobot, finalParts, initialParts, type Robot } from './robots';
import {
  IDLE_DWELL_MS, IDLE_GAP_MS, IDLE_TIMEOUT_MS, createIdle, formatPoint, parseParams, projectContent, shortName, type Project,
} from './ui';

// Isometric view: camera at the +x/+z corner looking down at 35.3°, no perspective.
const ISO_AZIMUTH = Math.PI / 4;
const ISO_POLAR = Math.acos(1 / Math.sqrt(3));
const TURN = THREE.MathUtils.degToRad(30); // how far you can rotate either way
const IDLE_SWAY = THREE.MathUtils.degToRad(20);
const IDLE_SWAY_PERIOD_S = 40;
const COLORS = { hover: 0x1769d1, selected: 0x0a9cf5 };
const projects = projectsData as Project[];
const params = parseParams(location.search, projects.map((p) => p.id));
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const viewLink = $<HTMLAnchorElement>('#view-link');
const list = $('#list');
const intro = $('#intro');
const card = $('#card');
/** Phone layout (see the phone media query in index.html): chip strip, bottom sheet, portrait framing. */
const phone = matchMedia('(max-width: 600px), (pointer: coarse) and (max-height: 500px)');
// Chip thumbnails: icons/<id>-<model>-128.png, dark scheme in icons/dark/ (npm run icons).
const chipIcons = import.meta.glob<string>('../icons/**/*-128.png', { eager: true, query: '?url', import: 'default' });
const chipIcon = (id: string, theme: Theme) => Object.entries(chipIcons)
  .find(([path]) => path.includes('/dark/') === (theme === 'dark') && path.split('/').pop()!.startsWith(`${id}-`))?.[1];

// Light/dark toggle: index.html applies the saved scheme before first paint. The page (CSS) and the scene
// each track their own scheme and are both set to the target, so they can't drift apart.
const themeToggle = $<HTMLButtonElement>('#theme-toggle');
const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
const savedTheme = (): Theme | null => {
  try {
    const t = localStorage.getItem('theme');
    return t === 'dark' || t === 'light' ? t : null;
  } catch {
    return null;
  }
};
let onTheme: ((to: Theme) => void) | null = null; // the scene's side (init3D)
function applyTheme(to: Theme) {
  const root = document.documentElement;
  root.classList.add('theme-switching'); // no hover fades: every colour changes at once
  root.dataset.theme = to;
  void document.body.offsetWidth; // full style flush: the new colours land before the fades come back
  root.classList.remove('theme-switching');
  themeToggle.textContent = to === 'dark' ? 'Light mode' : 'Dark mode';
  onTheme?.(to);
}
let sceneScheme: (() => Theme) | null = null; // the scheme the scene is drawn in (init3D)
/** The visible check: the page attribute, its computed colours, the label and the scene all show `t`. */
function themeAgrees(t: Theme) {
  const got = {
    attr: document.documentElement.dataset.theme,
    page: getComputedStyle(document.body).backgroundColor,
    label: themeToggle.textContent,
    scene: sceneScheme?.() ?? t,
  };
  const ok = got.attr === t && got.page === (t === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
    && got.label === (t === 'dark' ? 'Light mode' : 'Dark mode') && got.scene === t;
  if (!ok) console.warn('colour scheme out of sync, applying again', { want: t, ...got });
  return ok;
}
const theme = themeSync({
  saved: savedTheme,
  save: (t) => {
    try {
      localStorage.setItem('theme', t);
    } catch { /* private mode */ }
  },
  shown: currentTheme,
  show: applyTheme,
  agree: themeAgrees,
});
theme.sync();
// Again once the page has loaded and painted: the first load must be right without a focus change.
addEventListener('load', theme.sync);
requestAnimationFrame(() => requestAnimationFrame(() => {
  theme.sync();
  document.documentElement.classList.remove('no-fade'); // hover fades on, now the scheme is drawn
}));
themeToggle.addEventListener('click', theme.toggle);
// The choice may change elsewhere: in the list view (Back then restores this page as it was) or another tab.
for (const e of ['pageshow', 'popstate', 'hashchange', 'focus']) addEventListener(e, theme.sync);
addEventListener('storage', (e) => e.key === 'theme' && theme.sync());
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && theme.sync());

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
  list.prepend($('#brand')); // #app is hidden here; the logos move to the list
  list.append($('#partners'));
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

  const baseLinewidth = 1.1 * renderer.getPixelRatio();
  // Everything is built in the light scheme, then recoloured (below) if the dark one is on.
  const style: Style = {
    paper: THEMES.light.paper,
    side: THEMES.light.paper,
    ink: THEMES.light.ink, // cyphy.life's text colour; no greys
    tape: THEMES.light.ink,
    linewidth: baseLinewidth,
  };

  const scene = new THREE.Scene();
  const scheme = sceneTheme(scene, 'light'); // what the scene is drawn in (it's built light)
  const background = new THREE.Color(THEMES.light.paper);
  scene.background = background;
  const lab = buildRoom(style);
  const truss = createTruss(style);
  lab.add(truss.group);
  scene.add(lab);

  // Units are metres, y up, floor at 0, in the scan's frame (see src/room.ts).
  // Robots that belong to projects: click targets, highlighted on hover and while selected.
  const robots = new Map<string, Robot>();
  const targets = new Map<string, HTMLButtonElement>();
  let hovered: string | null = null;
  let selected: Project | null = null;
  const refresh = () => {
    // A selected setup with a blue story stays in ink (the camera zooms in on it instead), so the blue stays distinct.
    const blue = (id: string) => BLUE_STORIES.has(projects.find((p) => p.id === id)?.robot?.shape ?? '');
    for (const [id, r] of robots) r.setState(id === selected?.id ? (blue(id) ? 'idle' : 'selected') : id === hovered ? 'hover' : 'idle');
    renderer.domElement.style.cursor = hovered ? 'pointer' : '';
    const focused = robots.get(hovered ?? selected?.id ?? '');
    const bounds = new THREE.Box3();
    focused?.root.children.forEach((c) => c.name !== 'hit' && bounds.expandByObject(c)); // drawn parts, not the padded hit box
    truss.focus(focused ? bounds : null);
  };

  // Animated stories (one per setup); with reduced motion they hold their key frame.
  const stories: Story[] = [];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const timer = new THREE.Timer();
  let frozenAt: number | null = null; // dev only: window.__storyAt(seconds | null) holds every story at that time
  if (import.meta.env.DEV) Object.assign(window, { __storyAt: (t: number | null) => (frozenAt = t) });
  const storyTime = (s: Story) => (reducedMotion.matches ? s.key : frozenAt ?? timer.getElapsed());
  reducedMotion.addEventListener('change', () => stories.forEach((s) => s.update(storyTime(s))));

  for (const p of projects) {
    if (!p.robot) continue;
    // Code-built stand-ins first; CAD models swap in as they load.
    const r = createRobot(initialParts(p.robot), style, COLORS);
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

    finalParts(p.robot, CAD_FILES).then((pieces) => {
      r.set(pieces);
      place();
    });
    buildStory(p.robot, CAD_FILES).then((story) => {
      if (!story) return;
      recolour(story.root, 'light', scheme.get()); // its own materials are built light; drawStory follows the style
      drawStory(story, style, r);
      r.root.traverse(weighLines);
      // The focus frames everywhere the story goes over its loop, so it stays put while the story plays.
      const reach = new THREE.Box3();
      for (let t = 0; t < (story.period ?? STORY_PERIOD); t += 0.25) {
        story.update(t);
        reach.union(new THREE.Box3().setFromObject(r.root));
      }
      r.root.userData.reach = reach;
      r.root.userData.period = story.period ?? STORY_PERIOD; // the tour stays one loop
      story.update(storyTime(story));
      stories.push(story);
      place(); // the story's moving hardware counts for the marker
      if (selected?.id === p.id) focusOn(p); // a deep link focused before the story was drawn
    });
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
      $('#side').scrollTop = 0;
      if (opts.focus) $('#card-title').focus();
    } else if (opts.focus && previous) {
      (targets.get(previous.id) ?? indexLinks.get(previous.id))?.focus();
    }
    const q = new URLSearchParams(location.search);
    if (p) q.set('project', p.id);
    else q.delete('project');
    for (const [id, a] of stripLinks) {
      a.toggleAttribute('aria-current', id === p?.id);
      if (id === p?.id && phone.matches) {
        const strip = $('#strip');
        strip.scrollTo({ left: a.offsetLeft - (strip.clientWidth - a.offsetWidth) / 2, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      }
    }
    history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`);
    focusOn(p);
    refresh();
  }

  // Colour scheme: the style keeps the new colours for what draws later (CAD loads, hover states, stories).
  onTheme = (to) => {
    if (!scheme.set(to)) return; // already drawn in it
    const b = THEMES[to];
    background.setHex(b.paper);
    Object.assign(style, { paper: b.paper, side: b.paper, ink: b.ink, tape: b.ink });
    refresh();
  };
  sceneScheme = scheme.get;
  onTheme(currentTheme());

  // Project index under the intro (a pill per project) and, on phones, the strip (a chip per project).
  const indexLinks = new Map<string, HTMLAnchorElement>();
  const stripLinks = new Map<string, HTMLAnchorElement>();
  for (const p of projects) {
    for (const [links, list, icon] of [[indexLinks, '#project-index ul', false], [stripLinks, '#strip ul', true]] as const) {
      const a = document.createElement('a');
      a.href = `?project=${p.id}`;
      if (icon) {
        for (const theme of ['light', 'dark'] as const) {
          const src = chipIcon(p.id, theme);
          if (src) a.append(Object.assign(document.createElement('img'), { src, alt: '', loading: 'lazy', className: `icon-${theme}` }));
        }
      }
      a.append(shortName(p));
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // let new-tab clicks through
        e.preventDefault();
        select(p, { focus: !icon }); // the strip keeps focus, so the next chip is one swipe away
      });
      const li = document.createElement('li');
      li.append(a);
      $(list).append(li);
      links.set(p.id, a);
    }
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
  controls.maxZoom = 10; // high enough for the focus on small setups on phones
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
  controls.addEventListener('start', () => {
    easing = false;
    focusing = false; // the visitor takes over the view
  });
  controls.addEventListener('end', () => (easing = params.release === 'ease'));

  // Focus: selecting a project eases the camera in until its whole setup (story included) fills the
  // stage; selecting another glides straight there; closing eases back to the whole room. With reduced
  // motion the view jumps. The idle tour uses the same focus.
  const home = controls.target.clone();
  const view = { target: home.clone(), zoom: 1 };
  let focusing = false;
  const FIT_MARGIN = 1.15;
  const isoView = new THREE.PerspectiveCamera(); // only its orientation matters: the isometric view
  isoView.position.setFromSphericalCoords(100, ISO_POLAR, ISO_AZIMUTH);
  isoView.lookAt(0, 0, 0);
  isoView.updateMatrixWorld();
  function focusOn(p: Project | null) {
    const r = p ? robots.get(p.id) : undefined;
    if (r) {
      const box = (r.root.userData.reach as THREE.Box3 | undefined) ?? new THREE.Box3().setFromObject(r.root);
      const extent = new THREE.Box3();
      for (let i = 0; i < 8; i++) {
        const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
        extent.expandByPoint(c.applyMatrix4(isoView.matrixWorldInverse));
      }
      const size = extent.getSize(new THREE.Vector3()).multiplyScalar(FIT_MARGIN);
      view.target.copy(box.getCenter(new THREE.Vector3()));
      view.zoom = THREE.MathUtils.clamp(Math.min((camera.right - camera.left) / size.x, (camera.top - camera.bottom) / size.y), 1, controls.maxZoom);
    } else {
      view.target.copy(home);
      view.zoom = 1;
    }
    focusing = true;
    if (reducedMotion.matches) stepFocus(1);
  }
  /** Moves the view a fraction k of the way to the focus goal, keeping the current angle. */
  function stepFocus(k: number) {
    const a = azimuth();
    controls.target.lerp(view.target, k);
    camera.zoom += (view.zoom - camera.zoom) * k;
    camera.updateProjectionMatrix();
    setAzimuth(a);
    if (controls.target.distanceTo(view.target) < 1e-3 && Math.abs(camera.zoom - view.zoom) < 1e-3) focusing = false;
  }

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
    const target = controls.target.clone();
    controls.target.copy(home); // fit the whole room, wherever the view is focused
    let halfW = 0;
    let halfH = 0;
    // Phones fit the default angle only (a bigger room; the corners may clip while turning).
    for (const a of phone.matches ? [ISO_AZIMUTH] : [ISO_AZIMUTH - TURN, ISO_AZIMUTH, ISO_AZIMUTH + TURN]) {
      setAzimuth(a);
      for (const c of corners) {
        const v = c.clone().applyMatrix4(camera.matrixWorldInverse);
        halfW = Math.max(halfW, Math.abs(v.x));
        halfH = Math.max(halfH, Math.abs(v.y));
      }
    }
    controls.target.copy(target);
    setAzimuth(current);
    const half = Math.max(halfH, halfW / aspect) * 1.04;
    Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(stage);
  phone.addEventListener('change', resize);
  resize();

  // Pointer: hover highlights a robot, a click (not a drag) selects it, a click elsewhere closes the card.
  const raycaster = new THREE.Raycaster();
  const pointerRay = (e: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return ndc;
  };
  // A machine's own geometry wins. Where none is under the pointer, the padded hit boxes decide, and
  // where several overlap on screen, the one whose centre is nearest the pointer, not the nearest box.
  const projectIdOf = (o: THREE.Object3D | null) => {
    for (; o; o = o.parent) if (o.userData.projectId) return o.userData.projectId as string;
    return null;
  };
  const robotAt = (e: PointerEvent) => {
    const ndc = pointerRay(e);
    const hits = raycaster.intersectObjects([...robots.values()].map((r) => r.root), true);
    const solid = hits.find((h) => h.object.name !== 'hit');
    if (solid) return projectIdOf(solid.object);
    const centreDistance = (o: THREE.Object3D) => {
      const c = o.getWorldPosition(new THREE.Vector3()).project(camera);
      return Math.hypot(c.x - ndc.x, c.y - ndc.y);
    };
    const boxes = hits.map((h) => h.object).sort((a, b) => centreDistance(a) - centreDistance(b));
    return projectIdOf(boxes[0] ?? null);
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

  // Idle mode for the lab screen: gentle sway (unless reduced motion) and a tour: zoom in on each project
  // as a click does, stay for one full story loop (plus the ease in), zoom back out to the room, next.
  let swaying = false;
  let idleSelected = false;
  const idle = createIdle({
    timeoutMs: IDLE_TIMEOUT_MS,
    dwellMs: (i) => {
      const period = robots.get(projects[i].id)?.root.userData.period as number | undefined;
      return reducedMotion.matches || !period ? IDLE_DWELL_MS : Math.max(IDLE_DWELL_MS, period * 1000 + 1000);
    },
    gapMs: IDLE_GAP_MS,
    count: projects.length,
    onStart: () => {
      easing = false;
      swaying = !reducedMotion.matches;
    },
    onShow: (i) => {
      select(projects[i]);
      idleSelected = true;
    },
    onGap: () => {
      select(null);
      idleSelected = false;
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
    scene.traverse(weighLines);
    refresh(); // the machines' own lines, by state
  };
  // Weighted story marks (scan and sweep lines) don't thin as far as the lab: they must read from the room view.
  function weighLines(o: THREE.Object3D) {
    if (!(o instanceof LineSegments2)) return;
    const w = o.userData.weight as number | undefined;
    o.material.linewidth = w ? baseLinewidth * Math.max(lineScale, 0.75) * w : style.linewidth;
  }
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
    if (focusing) stepFocus(1 - Math.exp(-dt * 4));
    controls.update();
    updateLineScale();
    for (const s of stories) s.update(storyTime(s));
    truss.update(camera, dt);
    renderer.render(scene, camera);
    labels.render(scene, camera);
  });
}
