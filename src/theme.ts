import * as THREE from 'three';

/** Colour schemes (the CSS twins are in index.html): light = cyphy.life's #fff/#333, dark = white on black. */
export const THEMES = { light: { paper: 0xffffff, ink: 0x333333 }, dark: { paper: 0x000000, ink: 0xffffff } };
export type Theme = keyof typeof THEMES;

type Tinted = THREE.Material & { color?: THREE.Color; uniforms?: Record<string, THREE.IUniform> };

/**
 * Swaps ink and paper by role on every material (and the outlines' colour uniform) under root, from the
 * scheme it is drawn in to another; blue and story colours stay. `from` must be the scheme the objects are
 * really in: the swap matches colours by value, and light paper is dark ink (#fff).
 */
export function recolour(root: THREE.Object3D, from: Theme, to: Theme) {
  if (from === to) return;
  const [a, b] = [THEMES[from], THEMES[to]];
  const seen = new Set<THREE.Color>();
  const swap = (c: THREE.Color | undefined) => {
    if (!c?.isColor || seen.has(c)) return;
    seen.add(c);
    const hex = c.getHex();
    if (hex === a.ink) c.setHex(b.ink);
    else if (hex === a.paper) c.setHex(b.paper);
  };
  root.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material ?? []].flat() as Tinted[]) {
      const fixed = m.userData.theme as Record<Theme, number> | undefined;
      if (fixed && m.color) m.color.setHex(fixed[to]);
      else swap(m.color);
      swap(m.uniforms?.color?.value as THREE.Color | undefined);
    }
  });
}

/**
 * The page's scheme with one source of truth: the saved choice (or, without storage, what is shown).
 * `sync` puts the page attribute, the button label and the scene on it: call it on every entry (first
 * load, pageshow, popstate, hashchange, storage, visibility). `toggle` saves the opposite of what is shown.
 */
export function themeSync(io: {
  saved(): Theme | null; save(t: Theme): void; shown(): Theme; show(t: Theme): void;
  /** Whether everything shows `t` (page attribute and computed colours, label, scene); a miss is shown again. */
  agree?(t: Theme): boolean;
}) {
  const sync = () => {
    const t = io.saved() ?? io.shown();
    io.show(t);
    if (io.agree && !io.agree(t)) io.show(t);
  };
  return {
    sync,
    toggle() {
      const to: Theme = io.shown() === 'dark' ? 'light' : 'dark';
      io.save(to); // may fail (private mode): then the choice lasts this visit
      io.show(to);
    },
  };
}

/**
 * The scheme a scene is drawn in, kept with the scene (never read back from the page): switching to the
 * scheme it is already in does nothing, so the page and the scene can't drift into a double swap.
 */
export function sceneTheme(root: THREE.Object3D, drawnIn: Theme = 'light') {
  let current = drawnIn;
  return {
    get: () => current,
    /** Recolours the scene to `to`; returns whether anything changed. */
    set(to: Theme) {
      if (to === current) return false;
      recolour(root, current, to);
      current = to;
      return true;
    },
  };
}
