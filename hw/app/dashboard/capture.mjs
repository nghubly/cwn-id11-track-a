// Live Training Dashboard · timelapse capture. Runs on OUR machine (README "ระบบหลักฐาน" ขั้นที่ 4).
//
//   cd app/dashboard && npm ci
//   node capture.mjs --phase train --scp "root@<host>:~/evidence/evidence/live/timelapse/frames/" --scp-port <port> \
//        --vast-state ../../../.secrets/vast-storage-state.json      # storage state: never commit it
//
// Every 20 s: (1) screenshot cloud.vast.ai/instances with OUR storage state after blurring e-mail, balance and
// API keys → vast.jpg (panel 1) · (2) screenshot index.html (1280 × 720, JPEG q70) → frames/<phase>_0001.jpg …
// · (3) scp the frame to the rented machine right away (README: a frame that arrives > 60 s late is out of chain).
// K15: frames are taken only while ~/hw/PHASE (feed /api/state) equals --phase. Start it any time before the
// phase: it waits; it exits by itself once PHASE moves on. Ctrl+C also stops. --frames N stops after N frames.
import { chromium } from 'playwright';
import { execFile } from 'node:child_process';
import { mkdirSync, statSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { HIDE_COOKIE_BANNER_JS } from './vast-redact.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const run = promisify(execFile);
const { values: o } = parseArgs({ options: {
  phase: { type: 'string', default: 'train' },          // train | eval → file name prefix
  feed: { type: 'string', default: 'http://127.0.0.1:8090' },
  out: { type: 'string', default: join(HERE, 'frames') },
  every: { type: 'string', default: '20' },
  frames: { type: 'string', default: '0' },              // 0 = until Ctrl+C
  start: { type: 'string', default: '1' },               // continue numbering after a restart
  'vast-state': { type: 'string' },
  scp: { type: 'string' },
  'scp-port': { type: 'string', default: '22' },
} });
if (!['train', 'eval'].includes(o.phase)) throw new Error('--phase must be train or eval');

const MAX_BYTES = 100 * 1024;   // README: 150 KB per frame AND 30 MB for all (~180 train + ~90 eval) → 100 KB
const TOTAL_MAX = 30 * 1024 * 1024;
// Hide what README says to blur before EVERY Vast.ai capture: e-mail, account balance, API keys.
// Hourly prices ("$0.45/hr") stay readable: they are part of the evidence.
const BLUR_JS = () => {
  // money: "$12.34" yes · "$0.452/hr" no (the lookahead skips the rest of the number, so no backtracking into it)
  const bad = [/[\w.+-]+@[\w-]+\.[\w.-]+/, /\$\s?\d(?![\d.,]*\s*\/\s*h)/i, /\b[a-f0-9]{32,}\b/i, /api[\s_-]?key/i];
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length) continue;
    const t = (el.innerText || el.value || '').trim();
    if (t && bad.some((re) => re.test(t))) el.style.filter = 'blur(7px)';
  }
  for (const el of document.querySelectorAll('input')) el.style.filter = 'blur(7px)';
};

// One Vast.ai page for the whole run; reloaded each round with a short timeout so a slow SPA never
// pushes the 20 s frame interval. On failure the previous vast.jpg stays.
async function shotVast(vast) {
  if (!vast) return;
  try {
    await vast.goto('https://cloud.vast.ai/instances/', { waitUntil: 'domcontentloaded', timeout: 15000 });
    await vast.waitForTimeout(3000);
    await vast.evaluate(HIDE_COOKIE_BANNER_JS);  // it covers the instance row (label · GPUs · uptime)
    await vast.evaluate(BLUR_JS);
    await vast.screenshot({ path: join(HERE, 'vast.jpg'), type: 'jpeg', quality: 70 });
  } catch (e) {
    console.error('vast capture failed:', e.message);
  }
}

async function shotDashboard(page, file) {
  await page.evaluate(() => window.dashboardReady && window.dashboardReady());
  await page.waitForTimeout(800);
  let quality;
  for (quality of [70, 60, 50, 40]) {                         // stay under MAX_BYTES
    await page.screenshot({ path: file, type: 'jpeg', quality });
    if (statSync(file).size <= MAX_BYTES) break;
  }
  return quality;
}

// ~/hw/PHASE on the GPU machine, through feed.py (null = feed not up yet / tunnel down)
async function remotePhase() {
  try {
    const r = await fetch(new URL('/api/state', o.feed), { signal: AbortSignal.timeout(3000) });
    return r.ok ? String((await r.json()).phase ?? '').trim() || null : null;
  } catch { return null; }
}

const framesTotal = () => readdirSync(o.out).filter((f) => /^(train|eval)_\d{4}\.jpg$/.test(f))
  .reduce((s, f) => s + statSync(join(o.out, f)).size, 0);

mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const url = pathToFileURL(resolve(HERE, 'index.html')).href + '?feed=' + encodeURIComponent(o.feed);
await page.goto(url);
const vast = o['vast-state'] && existsSync(o['vast-state'])
  ? await (await browser.newContext({ storageState: o['vast-state'], viewport: { width: 1280, height: 720 } })).newPage()
  : null;

const every = Number(o.every) * 1000, limit = Number(o.frames);
for (let ph = await remotePhase(); ph !== o.phase; ph = await remotePhase()) {
  console.log(`${new Date().toISOString()} waiting for PHASE=${o.phase} (now: ${ph || 'feed unreachable'})`);
  await new Promise((r) => setTimeout(r, 5000));
}
for (let n = Number(o.start), taken = 0; limit === 0 || taken < limit; n++, taken++) {
  const t0 = Date.now();
  const ph = await remotePhase();                             // null (tunnel blip) keeps going
  if (ph && ph !== o.phase) { console.log(`PHASE moved on to "${ph}" - ${o.phase} timelapse done`); break; }
  await shotVast(vast);
  await page.reload();
  const file = join(o.out, `${o.phase}_${String(n).padStart(4, '0')}.jpg`);
  const q = await shotDashboard(page, file);
  let sent = '';
  if (o.scp) {
    try { await run('scp', ['-q', '-P', o['scp-port'], file, o.scp]); sent = ' · scp ok'; }
    catch (e) { sent = ' · scp FAILED ' + e.message.split('\n')[0]; }
  }
  console.log(`${new Date().toISOString()} ${file} ${statSync(file).size} B q${q}${sent}`);
  if (framesTotal() > TOTAL_MAX) console.error('warning: timelapse frames pass the README total of 30 MB');
  if (limit && taken + 1 >= limit) break;
  await new Promise((r) => setTimeout(r, Math.max(0, every - (Date.now() - t0))));
}
await browser.close();
