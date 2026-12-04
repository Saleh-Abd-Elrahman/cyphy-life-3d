// npm run diagrams: render diagrams/lab-iso.{svg,png} and diagrams/lab-plan.{svg,png} (see diagrams/README.md).
// Starts Vite, opens diagrams/diagram.html in headless Chrome (WebGL via SwiftShader), and writes
// what the page renders. Chrome: set CHROME_PATH if it isn't in a standard place.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { createServer } from 'vite';

const OUT = 'diagrams';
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

/** A PNG with a pHYs chunk saying it is `widthMm` wide (inserted after IHDR; the canvas writes none). */
function withSize(png, widthMm) {
  const ppm = Math.round(png.readUInt32BE(16) / (widthMm / 1000));
  const body = Buffer.alloc(13);
  body.write('pHYs', 0);
  body.writeUInt32BE(ppm, 4);
  body.writeUInt32BE(ppm, 8);
  body[12] = 1; // metres
  const len = Buffer.alloc(4);
  len.writeUInt32BE(9);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([png.subarray(0, 33), len, body, crc, png.subarray(33)]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await createServer({ logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
// DIAGRAMS_ONLY=process renders only the process figures (once-process, rodeo-process).
const pageUrl = new URL(`diagrams/diagram.html${process.env.DIAGRAMS_ONLY ? `#only=${process.env.DIAGRAMS_ONLY}` : ''}`, server.resolvedUrls.local[0]).href;

const profile = mkdtempSync(join(tmpdir(), 'diagrams-chrome-'));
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
    if (d.method === 'Runtime.exceptionThrown') console.warn('page error:', d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text, d.params.exceptionDetails.url ?? '');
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
    if (i === 60 && !(await evaluate('window.__started'))) throw new Error('The diagram page never started (a build error? open /diagrams/diagram.html with npm run dev).');
    const error = await evaluate('window.__error');
    if (error) throw new Error(`Diagram page failed:\n${error}`);
    result = await evaluate('window.__diagrams && JSON.stringify(window.__diagrams)');
  }
  if (!result) throw new Error('Timed out waiting for the diagrams.');

  const diagrams = JSON.parse(result);
  const problems = diagrams.flatMap((d) => d.problems);
  if (problems.length && !process.env.DIAGRAMS_FORCE) throw new Error(`Labels that point at nothing:\n${problems.join('\n')}`);
  const pngOf = (url, mm) => (mm ? withSize : (b) => b)(Buffer.from(url.split(',')[1], 'base64'), mm?.[0]);
  for (const d of diagrams) {
    writeFileSync(join(OUT, `${d.name}.svg`), d.svg);
    writeFileSync(join(OUT, `${d.name}.png`), pngOf(d.png, d.mm));
    console.log(`${OUT}/${d.name}.svg (${(d.svg.length / 1024).toFixed(0)} KB) + ${OUT}/${d.name}.png`);
    if (!d.mm) continue;
    // A figure sized in mm: also a 300 dpi PNG at that width and a vector PDF of the SVG (Chrome's print).
    const [w, h] = d.mm;
    if (d.png180) writeFileSync(join(OUT, `${d.name}-${w}mm.png`), pngOf(d.png180, d.mm)); // the process figures' own PNG is already print resolution
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    const html = `<style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0}svg{display:block}</style>${d.svg}`;
    await evaluate(`document.open();document.write(${JSON.stringify(html)});document.close();`);
    const pdf = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, pageRanges: '1' });
    writeFileSync(join(OUT, `${d.name}.pdf`), Buffer.from(pdf.data, 'base64'));
    console.log(`${OUT}/${d.name}.pdf (${w} × ${h.toFixed(1)} mm)`);
  }
  sock.close();
} finally {
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
