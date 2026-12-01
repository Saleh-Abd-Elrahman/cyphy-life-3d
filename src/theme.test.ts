import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { THEMES, sceneTheme } from './theme';

// A lab piece as drawSolids makes it: paper faces, ink lines, an ink outline uniform (built light).
function lab() {
  const root = new THREE.Group();
  const faces = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: THEMES.light.paper }));
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: THEMES.light.ink }));
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color(THEMES.light.ink) } } }));
  root.add(faces, lines, hull);
  const colours = () => ({
    paper: faces.material.color.getHex(),
    ink: lines.material.color.getHex(),
    outline: (hull.material.uniforms.color.value as THREE.Color).getHex(),
  });
  return { root, colours };
}
const drawn = (t: keyof typeof THEMES) => ({ paper: THEMES[t].paper, ink: THEMES[t].ink, outline: THEMES[t].ink });

describe('scene colour scheme', () => {
  it('switches both ways and back exactly', () => {
    const { root, colours } = lab();
    const scheme = sceneTheme(root);
    scheme.set('dark');
    expect(colours()).toEqual(drawn('dark'));
    scheme.set('light');
    expect(colours()).toEqual(drawn('light'));
  });

  // The bug: list view toggles, back to the 3D view, toggle again: the scene was switched to dark twice
  // (dark ink #fff read as light paper -> #000), so the lab drew black on black.
  it('ignores a switch to the scheme it is already in, however often it comes', () => {
    const { root, colours } = lab();
    const scheme = sceneTheme(root);
    for (const to of ['dark', 'dark', 'light', 'light', 'light', 'dark', 'dark'] as const) {
      scheme.set(to);
      expect(colours()).toEqual(drawn(to));
      expect(scheme.get()).toBe(to);
    }
  });
});
