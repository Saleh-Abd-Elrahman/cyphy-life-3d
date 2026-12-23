// Logic that doesn't need three.js: URL flags, edit-mode formatting, idle timer, project DOM.

export type Link = { label: string; url: string };
export type LinkKind = 'page' | 'publication' | 'preprint' | 'github' | 'video';
export type RobotShape = 'box' | 'tiago' | 'rodeo' | 'rodeo-station' | 'alfred-desk' | 'itrash' | 'dj-booth' | 'game-table' | 'puppet-setup' | 'botzo' | 'once-setup';
export type Project = {
  id: string;
  name: string;
  date?: string;
  blurb: string;
  links?: Partial<Record<LinkKind, Link>>;
  media?: { type: 'image' | 'video'; url: string; poster?: string };
  /** Where the project's robot stands. Without it the project is in the card cycle and list only. */
  robot?: {
    position: number[]; // [x, y, z] metres, the base of the robot
    rotation?: number; // degrees about the vertical axis
    shape?: RobotShape; // code-built model (src/models.ts), drawn when there is no CAD model (default "box")
    model?: string; // file name in scans/cad/ (.glb, .gltf or .stl); the shape is used if it's missing
    scale?: number; // multiplies the model, e.g. 0.001 for an STL in millimetres
  };
};

export const IDLE_TIMEOUT_MS = 30_000;
/** Tour: at least this long on each project (longer stories play one full loop), then this long zooming out. */
export const IDLE_DWELL_MS = 8_000;
export const IDLE_GAP_MS = 2_000;
/** What the view does when you let go after rotating: ease back to the isometric angle, or stay put. */
export const RELEASE_DEFAULT: 'ease' | 'stay' = 'ease';
const LINK_ORDER: LinkKind[] = ['page', 'publication', 'preprint', 'github', 'video'];

export function parseParams(search: string, ids: string[]) {
  const q = new URLSearchParams(search);
  const project = q.get('project');
  const release = q.get('release');
  return {
    project: project && ids.includes(project) ? project : null,
    edit: q.get('edit') === '1',
    list: q.get('list') === '1',
    release: release === 'ease' || release === 'stay' ? release : RELEASE_DEFAULT,
  };
}

/** URL of a CAD file in scans/cad/ by its file name, or null to fall back to the stand-in shape. */
export function modelUrl(name: string | undefined, available: Record<string, string>): string | null {
  if (!name) return null;
  const hit = Object.entries(available).find(([path]) => path.split('/').pop() === name);
  return hit ? hit[1] : null;
}

/** Hit point as `[x, y, z]`, metres to 2 decimals, ready to paste into projects.json. */
export function formatPoint(p: { x: number; y: number; z: number }): string {
  return `[${[p.x, p.y, p.z].map((n) => String(Math.round(n * 100) / 100 || 0)).join(', ')}]`;
}

/**
 * The tour: after `timeoutMs` without poke(), calls onStart, then for each project in turn onShow(i),
 * `dwellMs(i)` later onGap() (zoom back out), `gapMs` later the next onShow; poke() stops it.
 */
export function createIdle(opts: {
  timeoutMs: number;
  dwellMs: (i: number) => number;
  gapMs: number;
  count: number;
  onStart: () => void;
  onShow: (i: number) => void;
  onGap: () => void;
  onStop: () => void;
}) {
  let wait: ReturnType<typeof setTimeout> | undefined;
  let idle = false;
  const show = (i: number) => {
    opts.onShow(i);
    wait = setTimeout(() => {
      opts.onGap();
      wait = setTimeout(() => show((i + 1) % opts.count), opts.gapMs);
    }, opts.dwellMs(i));
  };
  const start = () => {
    idle = true;
    opts.onStart();
    if (opts.count > 0) show(0);
  };
  const poke = () => {
    clearTimeout(wait);
    if (idle) {
      idle = false;
      opts.onStop();
    }
    wait = setTimeout(start, opts.timeoutMs);
  };
  poke();
  return { poke, isIdle: () => idle };
}

/** Optional media, NAME, date, blurb, then only the links that exist. Text via textContent, never HTML. */
/** Label for the project index: the name up to its first colon. */
export function shortName(p: Project): string {
  return p.name.split(':')[0].trim();
}

export function projectContent(p: Project, heading: 'h2' | 'h3', headingId?: string, withMedia = false): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (withMedia && p.media) {
    const media = p.media.type === 'video' ? document.createElement('video') : document.createElement('img');
    media.className = 'project-media';
    media.src = p.media.url;
    if (media instanceof HTMLVideoElement) {
      Object.assign(media, { muted: true, loop: true, autoplay: true, playsInline: true });
      if (p.media.poster) media.poster = p.media.poster;
      media.setAttribute('aria-hidden', 'true');
    } else {
      media.alt = '';
    }
    frag.append(media);
  }
  if (p.date) {
    const date = document.createElement('p');
    date.className = 'project-date';
    date.textContent = p.date;
    frag.append(date);
  }
  const h = document.createElement(heading);
  h.className = 'project-name';
  h.textContent = p.name;
  if (headingId) {
    h.id = headingId;
    h.tabIndex = -1;
  }
  frag.append(h);
  if (p.blurb) {
    const blurb = document.createElement('p');
    blurb.className = 'project-blurb';
    blurb.textContent = p.blurb;
    frag.append(blurb);
  }
  const links = LINK_ORDER.flatMap((k) => (p.links?.[k] ? [p.links[k]] : []));
  if (links.length) {
    const ul = document.createElement('ul');
    ul.className = 'project-links';
    for (const link of links) {
      const a = document.createElement('a');
      a.href = link.url;
      a.textContent = link.label;
      a.target = '_blank';
      a.rel = 'noopener';
      const li = document.createElement('li');
      li.append(a);
      ul.append(li);
    }
    frag.append(ul);
  }
  return frag;
}
