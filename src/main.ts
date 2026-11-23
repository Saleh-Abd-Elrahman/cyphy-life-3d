import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Units are metres, y up, origin at the room's floor centre, so hotspot coordinates
// carry over once the PolyCAM scan replaces the placeholder.
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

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

scene.add(placeholderLab());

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

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
