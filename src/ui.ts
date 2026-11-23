// Logic that doesn't need three.js: URL flags, edit-mode formatting, idle timer, project DOM.

export type Link = { label: string; url: string };
export type Project = {
  id: string;
  name: string;
  blurb: string;
  hotspot: number[];
  links?: Partial<Record<'github' | 'publication' | 'video', Link>>;
};

export const IDLE_TIMEOUT_MS = 30_000;
export const IDLE_CYCLE_MS = 6_000;

export function parseParams(search: string, ids: string[]) {
  const q = new URLSearchParams(search);
  const project = q.get('project');
  return {
    project: project && ids.includes(project) ? project : null,
    edit: q.get('edit') === '1',
    list: q.get('list') === '1',
  };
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

/** NAME, blurb, then only the links that exist. Text only via textContent, never HTML. */
export function projectContent(p: Project, heading: 'h2' | 'h3', headingId?: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const h = document.createElement(heading);
  h.className = 'project-name';
  h.textContent = p.name;
  if (headingId) h.id = headingId;
  const blurb = document.createElement('p');
  blurb.textContent = p.blurb;
  frag.append(h, blurb);
  const links = Object.values(p.links ?? {});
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
