// npm run icons: regenerate icons/ (SVG + transparent PNGs) for every project's model.
// Starts Vite, opens scripts/icons/icons.html in headless Chrome (WebGL via SwiftShader), and writes
// what the page renders. Chrome: set CHROME_PATH if it isn't in a standard place.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const OUT = 'icons';
const CHROMES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const chromePath = CHROMES.find((p) => existsSync(p));
if (!chromePath) {
  console.error('Chrome not found; set CHROME_PATH.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await createServer({ logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const pageUrl = new URL('scripts/icons/icons.html', server.resolvedUrls.local[0]).href;

const profile = mkdtempSync(join(tmpdir(), 'icons-chrome-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(chromePath, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

try {
  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    await sleep(250);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      ws = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch { /* Chrome still starting */ }
  }
  if (!ws) throw new Error('Could not connect to Chrome.');
  const sock = new WebSocket(ws);
  await new Promise((r) => (sock.onopen = r));
  let id = 0;
  const pending = new Map();
  sock.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'warning') console.warn('page:', d.params.args.map((a) => a.value).join(' '));
    if (d.id && pending.has(d.id)) pending.get(d.id)(d.result);
  };
  const send = (method, params = {}) => new Promise((r) => {
    pending.set(++id, r);
    sock.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;

  await send('Runtime.enable');
  await send('Page.navigate', { url: pageUrl });
  let result;
  for (let i = 0; i < 600 && !result; i++) {
    await sleep(500);
    if (i === 60 && !(await evaluate('window.__started'))) throw new Error('The icon page never started (a build error? open it with npm run dev).');
    const error = await evaluate('window.__error');
    if (error) throw new Error(`Icon page failed:\n${error}`);
    result = await evaluate('window.__icons && JSON.stringify(window.__icons)');
  }
  if (!result) throw new Error('Timed out waiting for the icons.');
  sock.close();

  for (const dir of [OUT, join(OUT, 'dark')]) {
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (/\.(svg|png)$/.test(f)) rmSync(join(dir, f));
  }
  for (const icon of JSON.parse(result)) {
    writeFileSync(join(OUT, `${icon.name}.svg`), icon.svg);
    for (const [width, dataUrl] of Object.entries(icon.pngs)) {
      writeFileSync(join(OUT, `${icon.name}-${width}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
    }
    console.log(`${OUT}/${icon.name}.svg (${(icon.svg.length / 1024).toFixed(0)} KB) + PNGs at ${Object.keys(icon.pngs).join(', ')} px`);
  }
} finally {
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
