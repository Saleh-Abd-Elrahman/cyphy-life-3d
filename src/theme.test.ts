import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { THEMES, sceneTheme, themeSync, type Theme } from './theme';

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

// A page as main.ts wires it: the html attribute, the button label and the scene, shown together by show().
function page(store: Map<string, Theme>) {
  const { root, colours } = lab();
  const scheme = sceneTheme(root);
  let attr: Theme = store.get('theme') ?? 'light'; // the head script
  let label = '';
  const t = themeSync({
    saved: () => store.get('theme') ?? null,
    save: (to) => store.set('theme', to),
    shown: () => attr,
    show: (to) => {
      attr = to;
      label = to === 'dark' ? 'Light mode' : 'Dark mode';
      scheme.set(to);
    },
  });
  t.sync(); // first load
  const state = () => ({ attr, label, scene: colours() });
  return { ...t, state };
}
const consistent = (t: Theme) => ({ attr: t, label: t === 'dark' ? 'Light mode' : 'Dark mode', scene: drawn(t) });

describe('page colour scheme', () => {
  // The user's report: 3D view in light -> List view -> Dark mode -> back to 3D: the scene was dark but
  // the page light, and the button then switched everything to dark.
  for (const back of ['Back (bfcache: the page as it was, then pageshow)', '3D view link (a fresh load)']) {
    it(`light 3D -> list -> dark -> ${back}: page, label and scene all follow the saved choice`, () => {
      const store = new Map<string, Theme>();
      const view3d = page(store);
      expect(view3d.state()).toEqual(consistent('light'));
      const list = page(store);
      list.toggle();
      expect(store.get('theme')).toBe('dark');
      const returned = back.startsWith('Back') ? (view3d.sync(), view3d) : page(store);
      expect(returned.state()).toEqual(consistent('dark'));
      returned.toggle(); // the button shows "Light mode": it must go light
      expect(store.get('theme')).toBe('light');
      expect(returned.state()).toEqual(consistent('light'));
    });
  }

  it('the button always sets the opposite of what is shown, and repeat syncs change nothing', () => {
    const store = new Map<string, Theme>();
    const p = page(store);
    for (const to of ['dark', 'light', 'dark'] as const) {
      p.toggle();
      p.sync();
      p.sync();
      expect(p.state()).toEqual(consistent(to));
    }
  });
});

describe('theme visible check', () => {
  // The user's report: after the 3D view link the label and scene were dark but the page CSS light,
  // until a focus change applied the scheme again. sync() checks everything agrees and applies again if not.
  it('applies again when the page does not show what was applied', () => {
    let css: Theme = 'light';
    let shows = 0;
    const t = themeSync({
      saved: () => 'dark',
      save: () => {},
      shown: () => css,
      show: (to) => {
        shows++;
        if (shows > 1) css = to; // the first apply doesn't reach the page
      },
      agree: (to) => css === to,
    });
    t.sync();
    expect(css).toBe('dark');
    expect(shows).toBe(2);
  });
});
