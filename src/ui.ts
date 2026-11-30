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
  media?: { type: 'image' | 'video'; url: string };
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
export const IDLE_CYCLE_MS = 6_000;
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

/** After `timeoutMs` without poke(), calls onStart then onShow(0, 1, ...) every `cycleMs`; poke() stops it. */
export function createIdle(opts: {
  timeoutMs: number;
  cycleMs: number;
  count: number;
  onStart: () => void;
  onShow: (i: number) => void;
  onStop: () => void;
}) {
  let wait: ReturnType<typeof setTimeout> | undefined;
  let cycle: ReturnType<typeof setInterval> | undefined;
  let idle = false;
  let i = 0;
  const start = () => {
    idle = true;
    i = 0;
    opts.onStart();
    if (opts.count === 0) return;
    opts.onShow(i);
    cycle = setInterval(() => opts.onShow((i = (i + 1) % opts.count)), opts.cycleMs);
  };
  const poke = () => {
    clearTimeout(wait);
    if (idle) {
      clearInterval(cycle);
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
