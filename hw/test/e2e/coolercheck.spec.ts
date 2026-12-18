/**
 * CoolerCheck · Playwright E2E (B11)
 *
 * ครอบคลุมทุก TC ใน ../docs/TEST-DATA.md: R1–R4 · G7 · MOCK (ส่วน 2) · G1–G12 (ส่วน 3) · NGX (ส่วน 4)
 * - เลือกองค์ประกอบด้วย data-testid เท่านั้น (+ แอตทริบิวต์ data-* ของแถวตาม DESIGN 7 ส่วนที่ 4)
 * - POST /api/test/reset ก่อนทุก describe (และก่อนทุก test ที่ต้องการสภาพสะอาด)
 * - G4 · G6 ใช้ POST /api/test/dispatcher {"paused": true|false}
 * - รอสถานะสุดท้ายด้วย expect.poll
 * - ไฟล์ภาพอ่านจาก e2e/fixtures/ (สร้างด้วย e2e/fixtures/make_fixtures.py) ถ้าไม่มีไฟล์จะสร้างไบต์ในหน่วยความจำแทน
 *   (mock ตัดสินผลจากชื่อไฟล์อย่างเดียว · ไฟล์ขนาดตรงไบต์ต่อ 0x00 หลัง EOI เหมือน make_fixtures.py)
 * - TC-NGX-2/3 ต้องสั่ง docker compose (รันบนเครื่องเดียวกับ compose) · ปิดด้วย E2E_NO_DOCKER=1
 * - UT-G5-2/3 (upstream ตอบ 500 ครั้งเดียว · เวลา 59/60/61 วินาที) เป็น unit test ของ Dispatcher ที่ web/lib/dispatcher.test.ts ไม่อยู่ในไฟล์นี้
 * - TEST-PLAN.md (D2) 89 ข้อ: รวม TC-AUTH · TC-UX · TC-DASH และ TC-G8-6 · TC-G11-2 ที่เพิ่มจาก EXPLORATION.md
 */
import { test, expect, type Browser, type BrowserContext, type Page, type APIRequestContext } from '@playwright/test';
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import * as os from 'node:os';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

// ---------------------------------------------------------------------------
// ค่าคงที่
// ---------------------------------------------------------------------------
const PASS = process.env.E2E_PASSWORD ?? 'Hw-test-pass';
const TEST_KEY = process.env.TEST_KEY ?? 'hw-test-key';
// รันได้ทั้งจาก hw/app/e2e และสำเนาที่ hw/test/e2e (ชี้ APP_DIR เองได้ด้วย env)
const APP_DIR =
  process.env.APP_DIR ??
  (fs.existsSync(path.resolve(__dirname, '..', 'docker-compose.yml')) ? path.resolve(__dirname, '..') : path.resolve(__dirname, '..', '..', 'app'));
// E2E_VIDEO_DIR = อัดวิดีโอทุก context ของ session() + การ์ดผลท้ายเทสต์ → แปลงเป็น GIF ด้วย tools/make_gifs.py
const VIDEO_DIR = process.env.E2E_VIDEO_DIR;
const PYTHON = process.env.PYTHON ?? 'python3';
const FIXTURE_DIR = path.join(__dirname, 'fixtures');
const NGINX_LOG = process.env.NGINX_ACCESS_LOG ?? path.join(APP_DIR, 'logs', 'nginx_access.log');
const FINAL = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];
const MAX_BYTES = 5 * 1024 * 1024; // 5,242,880

type User = 'staff1' | 'staff2' | 'reviewer1' | 'admin1';
type FilePayload = { name: string; mimeType: string; buffer: Buffer };
type Row = {
  item: string;
  unit: string;
  urgent: string;
  status: string;
  originalStatus: string;
  seq: string;
  attempts: string;
  upstream: string;
  requestId: string;
};

// ทุก test ใช้ฐานข้อมูลเดียวกัน → รันตามลำดับใน worker เดียว (แม้ config เปิด fullyParallel)
test.describe.configure({ mode: 'default', timeout: 240_000 });

// ---------------------------------------------------------------------------
// fixtures (ไฟล์ภาพ)
// ---------------------------------------------------------------------------
const TINY_JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAJABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkKKKK8U/TD//Z',
  'base64',
);
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAF0lEQVR4nGM8ISfHQApgIkn1qAZaaQAAz88BFmNgwyIAAAAASUVORK5CYII=',
  'base64',
);
const TINY_GIF = Buffer.from('R0lGODdhEAAJAIEAAMgeHgAAAAAAAAAAACwAAAAAEAAJAAAIFgABCBxIsKDBgwgTKlzIsKHDhxARBgQAOw==', 'base64');
const EXACT_SIZE: Record<string, number> = {
  'a8_f8_s8_m1.jpg': MAX_BYTES - 1,
  'a8_f8_s8_eq.jpg': MAX_BYTES,
  'a8_f8_s8_p1.jpg': MAX_BYTES + 1,
};

const cache = new Map<string, Buffer>();
function readFixture(name: string): Buffer | undefined {
  if (cache.has(name)) return cache.get(name);
  const p = path.join(FIXTURE_DIR, name);
  if (!fs.existsSync(p)) return undefined;
  const b = fs.readFileSync(p);
  cache.set(name, b);
  return b;
}
function mimeOf(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}
/** ไฟล์ชื่อ `name` · `bytesFrom` = ใช้ไบต์ของไฟล์อื่นแต่ตั้งชื่อใหม่ (เช่น TC-G5-4) */
function fx(name: string, bytesFrom?: string): FilePayload {
  const src = bytesFrom ?? name;
  let buffer = readFixture(src);
  if (!buffer) {
    const ext = path.extname(src).toLowerCase();
    if (src === 'fake.jpg') buffer = Buffer.from('not a jpeg, only txt', 'ascii'); // 20 ไบต์
    else if (ext === '.png') buffer = readFixture('a8_f8_s8.png') ?? TINY_PNG;
    else if (ext === '.gif') buffer = readFixture('a8_f8_s8.gif') ?? TINY_GIF;
    else {
      const base = readFixture('a8_f8_s8.jpg') ?? TINY_JPG;
      const size = EXACT_SIZE[src];
      buffer = size ? Buffer.concat([base, Buffer.alloc(size - base.length, 0)]) : base;
    }
    cache.set(src, buffer);
  }
  if (EXACT_SIZE[src] !== undefined) expect(buffer.length, `ขนาดไฟล์ ${src}`).toBe(EXACT_SIZE[src]);
  return { name, mimeType: mimeOf(name), buffer };
}
const many = (prefix: string, n: number, start = 1, pad = 0): FilePayload[] =>
  Array.from({ length: n }, (_, i) => fx(`${prefix}${String(start + i).padStart(pad, '0')}.jpg`, 'a8_f8_s8.jpg'));
const named = (stem: string, n: number): FilePayload[] =>
  Array.from({ length: n }, (_, i) => fx(`${stem}_${i + 1}.jpg`, `${stem.split('_').slice(0, 3).join('_')}.jpg`));

// ---------------------------------------------------------------------------
// helpers: API ทดสอบ · เซสชัน · หน้าเว็บ
// ---------------------------------------------------------------------------
const baseURL = (): string => test.info().project.use.baseURL ?? 'http://127.0.0.1:3430';

async function testApi(req: APIRequestContext, p: '/api/test/reset' | '/api/test/dispatcher', data?: object) {
  const r = await req.post(new URL(p, baseURL()).toString(), {
    headers: { 'X-Test-Key': TEST_KEY },
    data: data ?? {},
  });
  expect(r.status(), `${p} → ${r.status()} ${await r.text()}`).toBeLessThan(300);
}
const reset = (req: APIRequestContext) => testApi(req, '/api/test/reset');
const pauseDispatcher = (req: APIRequestContext) => testApi(req, '/api/test/dispatcher', { paused: true });
const resumeDispatcher = (req: APIRequestContext) => testApi(req, '/api/test/dispatcher', { paused: false });

const contexts: BrowserContext[] = [];
const videoPages: Page[] = [];
const VIEW = { width: 1280, height: 720 };
const testSlug = (t: { titlePath: string[] }) =>
  t.titlePath.slice(1).join('__').replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 120);

test.afterEach(async ({ browser }, info) => {
  const pages = videoPages.splice(0);
  while (contexts.length) await contexts.pop()!.close().catch(() => {});
  if (!VIDEO_DIR) return;
  const dir = path.join(VIDEO_DIR, testSlug(info));
  const videos: string[] = [];
  for (const p of pages) {
    const v = await p.video()?.path().catch(() => undefined);
    if (v && fs.existsSync(v) && fs.statSync(v).size > 0) videos.push(v);
  }
  // การ์ดผลท้ายเทสต์ (ข้อที่ไม่มีหน้าเว็บ เช่น API ล้วน จะมีแต่การ์ดนี้)
  const ctx = await browser.newContext({ viewport: VIEW, recordVideo: { dir, size: VIEW } });
  const card = await ctx.newPage();
  const color = info.status === 'passed' ? '#1a7f37' : info.status === 'skipped' ? '#9a6700' : '#cf222e';
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  await card.setContent(
    `<body style="margin:0;font:22px system-ui,'Noto Sans Thai',sans-serif;background:#0f1115;color:#e6e8ee;display:flex;flex-direction:column;justify-content:center;height:100vh;padding:0 60px">
     <div style="font-size:18px;color:#8b93a7">CoolerCheck · Playwright · ${new Date().toISOString().slice(0, 19)}Z · hw-11a-lkohsv</div>
     <h1 style="font-size:30px;margin:14px 0">${esc(info.title)}</h1>
     <div style="font-size:44px;font-weight:700;color:${color}">${info.status?.toUpperCase()}</div>
     <div style="margin-top:12px;color:#8b93a7">${[(info.duration / 1000).toFixed(1) + ' s', ...info.annotations.map((a) => esc(a.description ?? a.type))].join(' · ')}</div>
     <pre style="white-space:pre-wrap;font-size:15px;color:#ff8080">${esc((info.error?.message ?? '').replace(/\x1b\[[0-9;]*m/g, '').slice(0, 600))}</pre></body>`,
  );
  await card.waitForTimeout(1500);
  const cardVideo = card.video();
  await ctx.close();
  if (cardVideo) videos.push(await cardVideo.path());
  fs.mkdirSync(path.join(VIDEO_DIR, '_manifest'), { recursive: true });
  fs.writeFileSync(
    path.join(VIDEO_DIR, '_manifest', `${testSlug(info)}.json`),
    JSON.stringify({ title: info.title, ids: info.title.match(/TC-[A-Z]+[0-9]*-\d+/g) ?? [], status: info.status, videos }),
  );
});

/** เปิด context ใหม่ (cookie แยก) แล้วเข้าสู่ระบบผ่านหน้า /login · ไม่ส่ง user = ยังไม่เข้าสู่ระบบ */
async function session(browser: Browser, user?: User): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: baseURL(),
    acceptDownloads: true,
    viewport: VIEW,
    ...(VIDEO_DIR ? { recordVideo: { dir: path.join(VIDEO_DIR, testSlug(test.info())), size: VIEW } } : {}),
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (VIDEO_DIR) videoPages.push(page);
  if (user) await login(page, user);
  return page;
}

async function login(page: Page, user: User, password = PASS) {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  if (password === PASS) await expect(page).not.toHaveURL(/\/login(\?|#|$)/, { timeout: 15_000 });
}

type SubmitResult = { status?: number; retryAfter?: string; body?: string };

/** ส่งชุดผ่านหน้า /submit · คืนสถานะ HTTP ของ POST /api/batches (undefined = ถูกปฏิเสธฝั่ง client) */
async function uiSubmit(page: Page, files: FilePayload[], opts: { urgent?: boolean; requireServer?: boolean } = {}): Promise<SubmitResult> {
  await page.goto('/submit');
  if (files.length) await page.getByTestId('submit-files').setInputFiles(files);
  const urgent = page.getByTestId('submit-urgent');
  if (opts.urgent) await urgent.check();
  else if (await urgent.isChecked()) await urgent.uncheck();

  const respP = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/batches' && r.request().method() === 'POST',
    { timeout: 60_000 },
  );
  respP.catch(() => {});
  await page.getByTestId('submit-send').click();

  if (opts.requireServer) {
    const r = await respP;
    return { status: r.status(), retryAfter: r.headers()['retry-after'], body: await r.text().catch(() => '') };
  }
  const first = await Promise.race([
    respP.then((r) => ({ kind: 'resp' as const, r })),
    page.getByTestId('submit-error').waitFor({ state: 'visible', timeout: 60_000 }).then(() => ({ kind: 'err' as const })),
  ]);
  if (first.kind === 'resp') {
    const r = first.r;
    return { status: r.status(), retryAfter: r.headers()['retry-after'], body: await r.text().catch(() => '') };
  }
  return {};
}

/** ส่งชุดผ่าน API (ใช้ cookie ของ page) · ใช้เฉพาะเตรียมข้อมูลจำนวนมาก · แบ่งชุดละ ≤ 30 */
async function apiSubmit(page: Page, files: FilePayload[], urgent = false) {
  for (let i = 0; i < files.length; i += 30) {
    const fd = new FormData();
    for (const f of files.slice(i, i + 30)) fd.append('files[]', new Blob([new Uint8Array(f.buffer)], { type: f.mimeType }), f.name);
    fd.append('urgent', urgent ? 'true' : 'false');
    const r = await page.request.post('/api/batches', { multipart: fd });
    expect(r.status(), `เตรียมข้อมูล POST /api/batches → ${await r.text()}`).toBe(201);
  }
}

async function readRows(page: Page): Promise<Row[]> {
  return page.getByTestId('result-row').evaluateAll((els) =>
    els.map((e) => {
      const d = (e as HTMLElement).dataset;
      return {
        item: d.item ?? '',
        unit: d.unit ?? '',
        urgent: d.urgent ?? '',
        status: d.status ?? '',
        originalStatus: d.originalStatus ?? '',
        seq: d.seq ?? '',
        attempts: d.attempts ?? '',
        upstream: d.upstream ?? '',
        requestId: d.requestId ?? '',
      };
    }),
  );
}

/** เปิด /results แล้วรอจน (ก) มีแถวครบ `count` และ (ข) ทุกแถวมีสถานะสุดท้าย */
async function waitFinal(page: Page, count: number, timeout = 90_000): Promise<Row[]> {
  if (!new URL(page.url()).pathname.startsWith('/results')) await page.goto('/results');
  let rows: Row[] = [];
  await expect
    .poll(
      async () => {
        rows = await readRows(page);
        const pending = rows.filter((r) => !FINAL.includes(r.status)).length;
        if (rows.length !== count || pending > 0) await page.reload();
        return { rows: rows.length, pending };
      },
      { timeout, intervals: [500, 1000, 2000] },
    )
    .toEqual({ rows: count, pending: 0 });
  return rows;
}

/** เปิด /results แล้วนับแถว (ไม่รอสถานะ) */
async function rowsNow(page: Page): Promise<Row[]> {
  await page.goto('/results');
  await page.waitForLoadState('networkidle').catch(() => {});
  return readRows(page);
}

const rowSel = (attrs: Record<string, string>) =>
  `[data-testid="result-row"]${Object.entries(attrs)
    .map(([k, v]) => `[data-${k}="${v}"]`)
    .join('')}`;

async function expectRowStatus(page: Page, item: string, status: string, extra: Partial<Row> = {}) {
  const row = page.locator(rowSel({ item }));
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('data-status', status);
  if (extra.attempts !== undefined) await expect(row).toHaveAttribute('data-attempts', extra.attempts);
  if (extra.originalStatus !== undefined) await expect(row).toHaveAttribute('data-original-status', extra.originalStatus);
  if (extra.urgent !== undefined) await expect(row).toHaveAttribute('data-urgent', extra.urgent);
}

/** หน้าถูกกัน = HTTP 403 หรือกลับ /login */
async function expectBlocked(page: Page, url: string) {
  const resp = await page.goto(url);
  await page.waitForLoadState('domcontentloaded');
  const blocked = resp?.status() === 403 || /\/login(\?|#|$)/.test(new URL(page.url()).pathname + new URL(page.url()).search);
  expect(blocked, `${url} ควรได้ 403 หรือกลับ /login (ได้ ${resp?.status()} ที่ ${page.url()})`).toBe(true);
}

/** หา id ของรายการจาก GET /api/items (รองรับทั้ง array ตรง ๆ และ {items:[...]}) */
async function itemId(page: Page, item: string): Promise<string> {
  const r = await page.request.get('/api/items');
  expect(r.status()).toBe(200);
  const j = await r.json();
  const arr: any[] = Array.isArray(j) ? j : (j.items ?? Object.values(j).find(Array.isArray) ?? []);
  const found = arr.find((x) => x && typeof x === 'object' && Object.values(x).includes(item));
  expect(found, `ไม่พบ ${item} ใน /api/items`).toBeTruthy();
  return String(found.id);
}

/** แก้ผลผ่านกล่องโต้ตอบ (ต้องเป็น reviewer1 ที่หน้า /results) */
async function uiOverride(page: Page, item: string, status: string, reason: string) {
  await page.goto('/results');
  const row = page.locator(rowSel({ item }));
  await expect(row).toHaveCount(1);
  await row.getByTestId('override-open').click();
  await page.getByTestId('override-status').selectOption(status);
  await page.getByTestId('override-reason').fill(reason);
  const respP = page.waitForResponse(
    (r) => /\/api\/items\/[^/]+\/override$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
    { timeout: 15_000 },
  );
  respP.catch(() => {});
  await page.getByTestId('override-submit').click();
  return respP.then((r) => r.status()).catch(() => undefined); // undefined = ปฏิเสธฝั่ง client
}

const todayBangkok = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());

function dockerOk(): boolean {
  if (process.env.E2E_NO_DOCKER === '1') return false;
  try {
    return execSync('docker compose ps -q web', { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() !== '';
  } catch {
    return false;
  }
}
const sh = (cmd: string) => execSync(cmd, { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }).toString().trim();

function readLog(): string[] {
  if (!fs.existsSync(NGINX_LOG)) return [];
  return fs.readFileSync(NGINX_LOG, 'utf8').split('\n').filter((l) => l.trim() !== '');
}

// ---------------------------------------------------------------------------
// V1 · FR-01 · FR-11 : health · เข้าสู่ระบบ · build-stamp
// ---------------------------------------------------------------------------
test.describe('เปิดระบบและเข้าสู่ระบบ (V1 · FR-01 · FR-11)', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-AUTH-1 · GET /api/health → 200 {"status":"ok"}', async ({ request }) => {
    const r = await request.get('/api/health');
    expect(r.status()).toBe(200);
    expect(await r.json()).toMatchObject({ status: 'ok' });
  });

  test('TC-AUTH-2 · รหัสผิดแสดง login-error และยังอยู่ /login', async ({ browser }) => {
    const page = await session(browser);
    await login(page, 'staff1', 'wrong-password');
    await expect(page.getByTestId('login-error')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  for (const [id, user, landing] of [
    ['TC-AUTH-3', 'staff1', '/submit'],
    ['TC-AUTH-4', 'staff2', '/submit'],
    ['TC-AUTH-5', 'reviewer1', '/results'],
    ['TC-AUTH-6', 'admin1', '/telemetry'],
  ] as const) {
    test(`${id} · ${user} เข้าสู่ระบบแล้วไป ${landing} · build-stamp มี STUDENT_TAG และ AI_MODE`, async ({ browser }) => {
      const page = await session(browser, user);
      await expect(page).toHaveURL(new RegExp(`${landing}(\\?|#|$)`));
      const stamp = page.getByTestId('build-stamp');
      await expect(stamp).toContainText('hw-11a-');
      await expect(stamp).toContainText('mock');
    });
  }
});

// ---------------------------------------------------------------------------
// ส่วน 2 · R1–R4 · G7 · MOCK (ส่งทั้ง 26 ไฟล์เป็นชุดเดียวผ่านหน้า /submit)
// ---------------------------------------------------------------------------
const RULE_CASES: Array<[id: string, file: string, status: string]> = [
  ['TC-R1-1', 'a3_f3_s3.jpg', 'ALERT'],
  ['TC-R1-2', 'a4_f3_s3.jpg', 'WARN'],
  ['TC-R1-3', 'a5_f3_s3.jpg', 'WARN'],
  ['TC-R1-4', 'a7_f6_s6.jpg', 'WARN'],
  ['TC-R1-5', 'a8_f6_s6.jpg', 'OK'],
  ['TC-R1-6', 'a9_f6_s6.jpg', 'OK'],
  ['TC-R2-1', 'a12_f12_s0.jpg', 'ALERT'],
  ['TC-R3-1', 'a12_f12_s1.jpg', 'WARN'],
  ['TC-R3-2', 'a12_f12_s2.jpg', 'WARN'],
  ['TC-R3-3', 'a12_f12_s3.jpg', 'OK'],
  ['TC-R3-4', 'a12_f12_s4.jpg', 'OK'],
  ['TC-R4-1', 'a0_f0_s0_r4.jpg', 'INVALID'],
  ['TC-R4-2', 'a1_f0_s0.jpg', 'ALERT'],
  ['TC-R4-3', 'a1_f1_s0.jpg', 'ALERT'],
  ['TC-R4-4', 'a20_f18_s6.jpg', 'OK'],
  ['TC-R4-5', 'a20_f19_s6.jpg', 'OK'],
  ['TC-R4-6', 'a20_f20_s6.jpg', 'INVALID'],
  ['TC-PRI-1', 'a0_f0_s0.jpg', 'INVALID'],
  ['TC-PRI-2', 'a30_f15_s1.jpg', 'INVALID'],
  ['TC-MOCK-1', 'cooler.jpg', 'OK'],
  ['TC-R2-2', 'a30_f10_s0.jpg', 'ALERT'],
  ['TC-R3-5', 'a2_f2_s1.jpg', 'ALERT'],
  ['TC-PRI-3', 'a5_f2_s2.jpg', 'ALERT'],
  ['TC-MOCK-2', 'a9_f7_s5_a.jpg', 'OK'],
  ['TC-MOCK-3', 'a1000_f8_s8.jpg', 'OK'],
  ['TC-MOCK-4', 'a4_f3_s3_thr.jpg', 'WARN'],
];

test.describe('ส่วน 2 · ค่าขอบ R1–R4 · G7 · โหมดจำลอง', () => {
  let rows: Row[] = [];

  test.beforeAll(async ({ browser, playwright }) => {
    test.setTimeout(180_000);
    const req = await playwright.request.newContext({ baseURL: baseURL() });
    await reset(req);
    await req.dispose();
    const ctx = await browser.newContext({ baseURL: baseURL() });
    const page = await ctx.newPage();
    await login(page, 'staff1');
    const res = await uiSubmit(page, RULE_CASES.map(([, f]) => fx(f)), { requireServer: true });
    expect(res.status, res.body).toBe(201);
    rows = await waitFinal(page, RULE_CASES.length);
    await ctx.close();
  });

  for (const [id, file, status] of RULE_CASES) {
    test(`${id} · ${file} → ${status}`, async ({ browser }) => {
      const row = rows.find((r) => r.item === file);
      expect(row, `ไม่พบแถว ${file}`).toBeTruthy();
      expect(row!.status).toBe(status);
      expect(row!.originalStatus).toBe(status);
      expect(row!.unit).toBe('U1');
      expect(row!.attempts).toBe('1');
      // ยืนยันบนหน้าเว็บจริงอีกครั้ง (ผู้ตรวจทานเห็นค่าเดียวกัน)
      const page = await session(browser, 'reviewer1');
      await page.goto('/results');
      await expectRowStatus(page, file, status);
    });
  }
});

// ---------------------------------------------------------------------------
// G1 · ขนาดชุด
// ---------------------------------------------------------------------------
test.describe('G1 · ขนาดชุด 1–30', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-G1-1 · 0 ภาพ → ปฏิเสธ · submit-error', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, []);
    if (res.status !== undefined) expect(res.status).toBe(400);
    await expect(page.getByTestId('submit-error')).toBeVisible();
    expect(await rowsNow(page)).toHaveLength(0);
  });

  for (const [id, n] of [
    ['TC-G1-2', 1],
    ['TC-G1-3', 29],
  ] as const) {
    test(`${id} · ${n} ภาพ → รับ`, async ({ browser }) => {
      const page = await session(browser, 'staff1');
      const res = await uiSubmit(page, many('a8_f8_s8_', n), { requireServer: true });
      expect(res.status).toBe(201);
      const rows = await waitFinal(page, n);
      expect(rows.every((r) => r.status === 'OK')).toBe(true);
    });
  }

  test('TC-G1-4 · 30 ภาพ → รับ · สถานะสุดท้ายครบภายใน 60 วินาที', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, many('a8_f8_s8_', 30), { requireServer: true });
    expect(res.status).toBe(201);
    const t0 = Date.now();
    const rows = await waitFinal(page, 30, 60_000);
    expect(Date.now() - t0).toBeLessThanOrEqual(60_000);
    expect(rows.filter((r) => r.status === 'OK')).toHaveLength(30);
  });

  test('TC-G1-5 · 31 ภาพ → ปฏิเสธทั้งชุด · ไม่มีแถวใหม่', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, many('a8_f8_s8_', 31));
    if (res.status !== undefined) expect(res.status).toBe(400);
    await expect(page.getByTestId('submit-error')).toBeVisible();
    expect(await rowsNow(page)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// G2 · ชนิดและขนาด
// ---------------------------------------------------------------------------
test.describe('G2 · ชนิด (magic bytes) และขนาด ≤ 5,242,880 ไบต์', () => {
  test.beforeEach(async ({ request }) => reset(request));

  for (const [id, file, bytes] of [
    ['TC-G2-1', 'a8_f8_s8_m1.jpg', 5_242_879],
    ['TC-G2-2', 'a8_f8_s8_eq.jpg', 5_242_880],
  ] as const) {
    test(`${id} · ${file} (${bytes} ไบต์) → รับ`, async ({ browser }) => {
      const f = fx(file);
      expect(f.buffer.length).toBe(bytes);
      const page = await session(browser, 'staff1');
      const res = await uiSubmit(page, [f], { requireServer: true });
      expect(res.status).toBe(201);
      await waitFinal(page, 1);
      await expectRowStatus(page, file, 'OK');
    });
  }

  test('TC-G2-3 · a8_f8_s8_p1.jpg (5,242,881) + ไฟล์ดี 2 → ปฏิเสธทั้งชุด', async ({ browser }) => {
    const big = fx('a8_f8_s8_p1.jpg');
    expect(big.buffer.length).toBe(5_242_881);
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, [big, fx('a8_f8_s8_g1.jpg', 'a8_f8_s8.jpg'), fx('a8_f8_s8_g2.jpg', 'a8_f8_s8.jpg')]);
    if (res.status !== undefined) expect(res.status).toBeGreaterThanOrEqual(400);
    await expect(page.getByTestId('submit-error')).toBeVisible();
    expect(await rowsNow(page)).toHaveLength(0);
  });

  test('TC-G2-4 · a8_f8_s8.png → รับ', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, [fx('a8_f8_s8.png')], { requireServer: true });
    expect(res.status).toBe(201);
    await waitFinal(page, 1);
    await expectRowStatus(page, 'a8_f8_s8.png', 'OK');
  });

  for (const [id, file] of [
    ['TC-G2-5', 'a8_f8_s8.gif'],
    ['TC-G2-6', 'fake.jpg'],
  ] as const) {
    test(`${id} · ${file} → ปฏิเสธ`, async ({ browser }) => {
      const page = await session(browser, 'staff1');
      const res = await uiSubmit(page, [fx(file)]);
      if (res.status !== undefined) expect(res.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect(await rowsNow(page)).toHaveLength(0);
    });
  }
});

// ---------------------------------------------------------------------------
// G3 · ชุดด่วน ≤ 5
// ---------------------------------------------------------------------------
test.describe('G3 · ชุดด่วน (submit-urgent) ไม่เกิน 5 ภาพ', () => {
  test.beforeEach(async ({ request }) => reset(request));

  for (const [id, n, urgent, accept] of [
    ['TC-G3-1', 4, true, true],
    ['TC-G3-2', 5, true, true],
    ['TC-G3-3', 6, true, false],
    ['TC-G3-4', 6, false, true],
  ] as const) {
    test(`${id} · ${urgent ? 'ด่วน' : 'ไม่ติ๊กด่วน'} ${n} ภาพ → ${accept ? 'รับ' : 'ปฏิเสธทั้งชุด'}`, async ({ browser }) => {
      const page = await session(browser, 'staff1');
      const res = await uiSubmit(page, many('a8_f8_s8_u', n), { urgent });
      if (accept) {
        expect(res.status).toBe(201);
        const rows = await waitFinal(page, n);
        expect(rows.map((r) => r.urgent)).toEqual(Array(n).fill(String(urgent)));
      } else {
        if (res.status !== undefined) expect(res.status).toBe(400);
        await expect(page.getByTestId('submit-error')).toBeVisible();
        expect(await rowsNow(page)).toHaveLength(0);
      }
    });
  }
});

// ---------------------------------------------------------------------------
// G4 · ลำดับ 4 : 1 (หยุด/เปิด Dispatcher)
// ---------------------------------------------------------------------------
test.describe('G4 · ลำดับ 4 : 1 ตาม data-seq', () => {
  test.beforeEach(async ({ request }) => {
    await reset(request);
    await pauseDispatcher(request);
  });
  test.afterEach(async ({ request }) => resumeDispatcher(request));

  const bySeq = (rows: Row[]) =>
    [...rows].sort((a, b) => Number(a.seq) - Number(b.seq));

  test('TC-G4-1 · ปกติ 10 + ด่วน 5 (staff2) + ด่วน 5 (staff1) → U U U U N U U U U N U U N×8', async ({ browser, request }) => {
    const s1 = await session(browser, 'staff1');
    const s2 = await session(browser, 'staff2');
    expect((await uiSubmit(s1, many('a8_f8_s8_n', 10, 1, 2), { requireServer: true })).status).toBe(201);
    expect((await uiSubmit(s2, many('a8_f8_s8_ua', 5), { urgent: true, requireServer: true })).status).toBe(201);
    expect((await uiSubmit(s1, many('a8_f8_s8_ub', 5), { urgent: true, requireServer: true })).status).toBe(201);

    const rv = await session(browser, 'reviewer1');
    const before = await rowsNow(rv);
    expect(before).toHaveLength(20);
    expect(before.every((r) => r.seq === '' && r.status === 'QUEUED'), 'ขณะหยุด Dispatcher ทุกแถวต้อง QUEUED และ seq ว่าง').toBe(true);

    await resumeDispatcher(request);
    const rows = bySeq(await waitFinal(rv, 20));
    expect(rows.map((r) => Number(r.seq))).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(rows.map((r) => (r.urgent === 'true' ? 'U' : 'N')).join(' ')).toBe('U U U U N U U U U N U U N N N N N N N N');
    expect(rows.map((r) => r.item.replace(/^a8_f8_s8_|\.jpg$/g, ''))).toEqual([
      'ua1', 'ua2', 'ua3', 'ua4', 'n01', 'ua5', 'ub1', 'ub2', 'ub3', 'n02',
      'ub4', 'ub5', 'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09', 'n10',
    ]);
    // ด่วนติดกันไม่เกิน 4 ขณะยังมีปกติรอ · ด่วนทุกภาพ seq < ปกติภาพที่ 3
    const pattern = rows.map((r) => (r.urgent === 'true' ? 'U' : 'N')).join('');
    expect(pattern.slice(0, pattern.lastIndexOf('N'))).not.toMatch(/UUUUU/);
    const normals = rows.filter((r) => r.urgent === 'false');
    const maxUrgentSeq = Math.max(...rows.filter((r) => r.urgent === 'true').map((r) => Number(r.seq)));
    expect(maxUrgentSeq).toBeLessThan(Number(normals[2].seq));
  });

  test('TC-G4-2 · ด่วน 5 + 5 อย่างเดียว → seq 1–10 ติดกัน', async ({ browser, request }) => {
    const s1 = await session(browser, 'staff1');
    const s2 = await session(browser, 'staff2');
    expect((await uiSubmit(s1, many('a8_f8_s8_ua', 5), { urgent: true, requireServer: true })).status).toBe(201);
    expect((await uiSubmit(s2, many('a8_f8_s8_ub', 5), { urgent: true, requireServer: true })).status).toBe(201);
    await resumeDispatcher(request);
    const rv = await session(browser, 'reviewer1');
    const rows = bySeq(await waitFinal(rv, 10));
    expect(rows.map((r) => Number(r.seq))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rows.every((r) => r.urgent === 'true')).toBe(true);
    expect(rows.map((r) => r.item.replace(/^a8_f8_s8_|\.jpg$/g, ''))).toEqual([
      'ua1', 'ua2', 'ua3', 'ua4', 'ua5', 'ub1', 'ub2', 'ub3', 'ub4', 'ub5',
    ]);
  });

  test('TC-G4-3 · ปกติ 3 ภาพในชุดเดียว → seq 1–3 ตามลำดับไฟล์', async ({ browser, request }) => {
    const s1 = await session(browser, 'staff1');
    expect((await uiSubmit(s1, many('a8_f8_s8_', 3), { requireServer: true })).status).toBe(201);
    await resumeDispatcher(request);
    const rows = bySeq(await waitFinal(s1, 3));
    expect(rows.map((r) => [r.item, r.seq])).toEqual([
      ['a8_f8_s8_1.jpg', '1'],
      ['a8_f8_s8_2.jpg', '2'],
      ['a8_f8_s8_3.jpg', '3'],
    ]);
  });
});

// ---------------------------------------------------------------------------
// G5 · ลองซ้ำ 3 ครั้ง
// ---------------------------------------------------------------------------
test.describe('G5 · ลองซ้ำไม่เกิน 3 ครั้ง', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-G5-1 · fail2 → OK/3 · poison → ERROR/3 · ปกติ → OK/1', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const res = await uiSubmit(page, [fx('a8_f8_s8_fail2.jpg', 'a8_f8_s8.jpg'), fx('a8_f8_s8_poison.jpg', 'a8_f8_s8.jpg'), fx('a8_f8_s8.jpg')], {
      requireServer: true,
    });
    expect(res.status).toBe(201);
    await waitFinal(page, 3);
    await expectRowStatus(page, 'a8_f8_s8_fail2.jpg', 'OK', { attempts: '3' });
    await expectRowStatus(page, 'a8_f8_s8_poison.jpg', 'ERROR', { attempts: '3', originalStatus: 'ERROR' });
    await expectRowStatus(page, 'a8_f8_s8.jpg', 'OK', { attempts: '1' });
  });

  test('TC-G5-4 · poison แล้วส่งภาพเดิมใหม่ชื่อ a8_f8_s8.jpg → ใหม่ OK · เก่ายัง ERROR', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    expect((await uiSubmit(page, [fx('a8_f8_s8_poison.jpg', 'a8_f8_s8.jpg')], { requireServer: true })).status).toBe(201);
    await waitFinal(page, 1);
    await expectRowStatus(page, 'a8_f8_s8_poison.jpg', 'ERROR', { attempts: '3' });
    expect((await uiSubmit(page, [fx('a8_f8_s8.jpg', 'a8_f8_s8_poison.jpg')], { requireServer: true })).status).toBe(201);
    const rows = await waitFinal(page, 2);
    expect(rows[0].item, 'ใหม่อยู่บน').toBe('a8_f8_s8.jpg');
    await expectRowStatus(page, 'a8_f8_s8.jpg', 'OK', { attempts: '1' });
    await expectRowStatus(page, 'a8_f8_s8_poison.jpg', 'ERROR', { attempts: '3' });
  });
});

// ---------------------------------------------------------------------------
// G6 · เพดาน 200 และ 429 (หยุด Dispatcher ก่อน)
// ---------------------------------------------------------------------------
test.describe('G6 · เพดานคิวปกติ 200 · 429 + Retry-After', () => {
  test.beforeEach(async ({ request }) => {
    await reset(request);
    await pauseDispatcher(request);
  });
  test.afterEach(async ({ request }) => resumeDispatcher(request));

  let q = 0;
  const fill = async (page: Page, p: number) => {
    await apiSubmit(page, many('a8_f8_s8_q', p, q + 1));
    q += p;
    expect(await rowsNow(page)).toHaveLength(p);
  };
  const pending = async (browser: Browser, expected: number) => {
    const admin = await session(browser, 'admin1');
    await admin.goto('/telemetry');
    await expect(admin.getByTestId('telemetry-pending')).toHaveText(new RegExp(`(^|\\D)${expected}(\\D|$)`));
  };

  for (const [id, p, n] of [
    ['TC-G6-1', 170, 29],
    ['TC-G6-2', 170, 30],
  ] as const) {
    test(`${id} · P = ${p} ส่งปกติ ${n} (P + n = ${p + n}) → 201`, async ({ browser }) => {
      const page = await session(browser, 'staff1');
      await fill(page, p);
      const res = await uiSubmit(page, many('a8_f8_s8_x', n), { requireServer: true });
      expect(res.status, res.body).toBe(201);
      expect(await rowsNow(page)).toHaveLength(p + n);
      await pending(browser, p + n);
    });
  }

  test('TC-G6-3 · TC-G6-4 · TC-G6-5 · TC-G6-7 · TC-G6-8 · P = 200', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    await fill(page, 200);

    for (const [id, n, ra] of [
      ['TC-G6-3', 1, '60'],
      ['TC-G6-4', 8, '60'],
      ['TC-G6-5', 9, '120'],
    ] as const) {
      await test.step(`${id} · ปกติ ${n} (P + n = ${200 + n}) → 429 Retry-After ${ra}`, async () => {
        const res = await uiSubmit(page, many('a8_f8_s8_x', n), { requireServer: true });
        expect(res.status).toBe(429);
        expect(res.retryAfter).toBe(ra);
        await expect(page.getByTestId('submit-error')).toBeVisible();
        expect(await rowsNow(page), 'ไม่บันทึกแถวใด').toHaveLength(200);
      });
    }

    await test.step('TC-G6-7 · ด่วน 5 ขณะ P = 200 → 201 (ด่วนไม่นับ)', async () => {
      const res = await uiSubmit(page, many('a8_f8_s8_ux', 5), { urgent: true, requireServer: true });
      expect(res.status).toBe(201);
      expect(await rowsNow(page)).toHaveLength(205);
    });

    await test.step('TC-G6-8 · P = 200 + ด่วนค้าง 5 · ปกติ 1 → 429 Retry-After 60', async () => {
      const res = await uiSubmit(page, many('a8_f8_s8_y', 1), { requireServer: true });
      expect(res.status).toBe(429);
      expect(res.retryAfter).toBe('60');
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect(await rowsNow(page)).toHaveLength(205);
    });

    await pending(browser, 200);
  });

  test('TC-G6-6 · P = 190 ส่งปกติ 27 (217) → 429 Retry-After 180', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    await fill(page, 190);
    const res = await uiSubmit(page, many('a8_f8_s8_x', 27), { requireServer: true });
    expect(res.status).toBe(429);
    expect(res.retryAfter).toBe('180');
    await expect(page.getByTestId('submit-error')).toBeVisible();
    expect(await rowsNow(page)).toHaveLength(190);
  });
});

// ---------------------------------------------------------------------------
// G8 · การแก้ผล
// ---------------------------------------------------------------------------
test.describe('G8 · แก้ผล (reviewer1 แก้ a8_f8_s8.jpg จาก OK เป็น WARN)', () => {
  test.beforeEach(async ({ request, browser }) => {
    await reset(request);
    const page = await session(browser, 'staff1');
    expect((await uiSubmit(page, [fx('a8_f8_s8.jpg')], { requireServer: true })).status).toBe(201);
    await waitFinal(page, 1);
    await expectRowStatus(page, 'a8_f8_s8.jpg', 'OK');
  });

  for (const [id, reason, accept] of [
    ['TC-G8-1', 'นับผิด123', false],
    ['TC-G8-2', 'นับผิด1234', true],
    ['TC-G8-3', 'นับผิด12345', true],
    ['TC-G8-4', '   abcdefghi   ', false],
    ['TC-G8-6', 'นับผิดไปนิ', true], // EXPLORATION CH-2-A: 10 code point แต่ตาเห็น 9 อักขระ
  ] as const) {
    test(`${id} · เหตุผล "${reason}" (${[...reason.trim()].length} code point) → ${accept ? 'รับ' : 'ปฏิเสธ'}`, async ({ browser }) => {
      const page = await session(browser, 'reviewer1');
      const status = await uiOverride(page, 'a8_f8_s8.jpg', 'WARN', reason);
      if (accept) {
        expect(status).toBeGreaterThanOrEqual(200);
        expect(status).toBeLessThan(300);
        await expect(page.getByTestId('override-error')).toBeHidden();
        await expect.poll(async () => {
          await page.goto('/results');
          return page.locator(rowSel({ item: 'a8_f8_s8.jpg' })).getAttribute('data-status');
        }).toBe('WARN');
        await expectRowStatus(page, 'a8_f8_s8.jpg', 'WARN', { originalStatus: 'OK' });
      } else {
        if (status !== undefined) expect(status).toBe(400);
        await expect(page.getByTestId('override-error')).toBeVisible();
        await page.goto('/results');
        await expectRowStatus(page, 'a8_f8_s8.jpg', 'OK', { originalStatus: 'OK' });
      }
    });
  }

  test('TC-G8-5 · staff1 / admin1 ไม่เห็น override-open · POST override → 403', async ({ browser }) => {
    const rv = await session(browser, 'reviewer1');
    const id = await itemId(rv, 'a8_f8_s8.jpg');
    for (const user of ['staff1', 'admin1'] as const) {
      const page = await session(browser, user);
      await page.goto('/results');
      await expect(page.getByTestId('override-open')).toHaveCount(0);
      const r = await page.request.post(`/api/items/${id}/override`, { data: { status: 'WARN', reason: 'นับผิด1234567' } });
      expect(r.status(), `${user} POST override`).toBe(403);
    }
    await rv.goto('/results');
    await expectRowStatus(rv, 'a8_f8_s8.jpg', 'OK');
  });
});

// ---------------------------------------------------------------------------
// G9 · G10 · G11 · รายงานรายวัน
// ---------------------------------------------------------------------------
type Mix = { ok: number; warn: number; alert: number; invalid: number; error: number };
const mixFiles = (m: Mix): FilePayload[] => [
  ...named('a8_f8_s8_ok', m.ok),
  ...named('a4_f3_s3_warn', m.warn),
  ...named('a3_f3_s3_alert', m.alert),
  ...named('a0_f0_s0_inv', m.invalid),
  ...named('a8_f8_s8_poison', m.error),
];
const total = (m: Mix) => m.ok + m.warn + m.alert + m.invalid + m.error;

async function seedMix(browser: Browser, m: Mix): Promise<Row[]> {
  const page = await session(browser, 'staff1');
  await apiSubmit(page, mixFiles(m));
  const rows = await waitFinal(page, total(m), 150_000);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  expect({ ok: count('OK'), warn: count('WARN'), alert: count('ALERT'), invalid: count('INVALID'), error: count('ERROR') }).toEqual(m);
  return rows;
}

async function expectReport(page: Page, unit: string, rate: string, alert: string, m?: Mix) {
  await page.goto('/report');
  await expect(page.getByTestId('report-date')).toHaveValue(todayBangkok());
  const row = page.locator(`[data-testid="report-row"][data-unit="${unit}"]`);
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('data-ok-rate', rate);
  await expect(row).toHaveAttribute('data-alert', alert);
  if (m) {
    await expect(row).toHaveAttribute('data-total', String(total(m)));
    await expect(row).toHaveAttribute('data-n-ok', String(m.ok));
    await expect(row).toHaveAttribute('data-n-warn', String(m.warn));
    await expect(row).toHaveAttribute('data-n-alert', String(m.alert));
    await expect(row).toHaveAttribute('data-n-invalid', String(m.invalid));
    await expect(row).toHaveAttribute('data-n-error', String(m.error));
  }
}

test.describe('G9 · G10 · อัตราปกติและสีแดง (U1 วันเดียวกัน)', () => {
  test.beforeEach(async ({ request }) => reset(request));

  const CASES: Array<[string, Mix, string, string]> = [
    ['TC-G9-1', { ok: 0, warn: 0, alert: 0, invalid: 2, error: 1 }, 'NA', 'none'],
    ['TC-G9-2', { ok: 7, warn: 2, alert: 1, invalid: 2, error: 1 }, '70.0', 'none'],
    ['TC-G9-3', { ok: 2, warn: 1, alert: 0, invalid: 0, error: 0 }, '66.7', 'none'],
    ['TC-G9-4', { ok: 1, warn: 15, alert: 0, invalid: 0, error: 0 }, '6.3', 'red'],
    ['TC-G10-1', { ok: 85, warn: 57, alert: 0, invalid: 0, error: 0 }, '59.9', 'red'],
    ['TC-G10-2', { ok: 3, warn: 2, alert: 0, invalid: 0, error: 0 }, '60.0', 'none'],
    ['TC-G10-3', { ok: 83, warn: 55, alert: 0, invalid: 0, error: 0 }, '60.1', 'none'],
  ];

  for (const [id, m, rate, alert] of CASES) {
    test(`${id} · OK ${m.ok} WARN ${m.warn} ALERT ${m.alert} INVALID ${m.invalid} ERROR ${m.error} → ${rate} · ${alert}`, async ({ browser }) => {
      await seedMix(browser, m);
      const rv = await session(browser, 'reviewer1');
      await expectReport(rv, 'U1', rate, alert, m);
      await expectReport(rv, 'U2', 'NA', 'none');
    });
  }

  test('TC-G9-5 · ข้อมูลแบบ G10-2 แล้ว reviewer1 แก้ OK 1 รายการเป็น WARN → 40.0 · red', async ({ browser }) => {
    const m = { ok: 3, warn: 2, alert: 0, invalid: 0, error: 0 };
    await seedMix(browser, m);
    const rv = await session(browser, 'reviewer1');
    await expectReport(rv, 'U1', '60.0', 'none');
    expect(await uiOverride(rv, 'a8_f8_s8_ok_1.jpg', 'WARN', 'ขวดถูกบังไว้ นับใหม่')).toBeLessThan(300);
    await expect.poll(async () => {
      await rv.goto('/results');
      return rv.locator(rowSel({ item: 'a8_f8_s8_ok_1.jpg' })).getAttribute('data-status');
    }).toBe('WARN');
    await expectReport(rv, 'U1', '40.0', 'red', { ...m, ok: 2, warn: 3 });
  });
});

test.describe('G11 · CSV', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-G11-1 · หลังข้อมูลแบบ G9-2 ใน U1 · U2 ไม่มีรายการ → CSV 9 คอลัมน์ตรงกับ report-row', async ({ browser }) => {
    const m = { ok: 7, warn: 2, alert: 1, invalid: 2, error: 1 };
    await seedMix(browser, m);
    const rv = await session(browser, 'reviewer1');
    await expectReport(rv, 'U1', '70.0', 'none', m);

    const btn = rv.getByTestId('report-export-csv');
    let csv: string;
    try {
      const [dl] = await Promise.all([rv.waitForEvent('download', { timeout: 15_000 }), btn.click()]);
      csv = fs.readFileSync((await dl.path())!, 'utf8');
    } catch {
      // ปุ่มอาจเป็นลิงก์ที่เบราว์เซอร์เปิดแทนการดาวน์โหลด → อ่านจาก href ด้วย session เดียวกัน
      const href = (await btn.getAttribute('href')) ?? `/api/report.csv?date=${todayBangkok()}`;
      const r = await rv.request.get(href);
      expect(r.status()).toBe(200);
      csv = await r.text();
    }
    const d = todayBangkok();
    const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
    expect(lines).toEqual([
      'date,unit,total,ok,warn,alert,invalid,error,ok_rate',
      `${d},U1,13,7,2,1,2,1,70.0`,
      `${d},U2,0,0,0,0,0,0,NA`,
    ]);

    // API ตรงกับปุ่ม
    const api = await rv.request.get(`/api/report.csv?date=${d}`);
    expect(api.status()).toBe(200);
    expect(api.headers()['content-type']).toContain('text/csv');
  });
});

// ---------------------------------------------------------------------------
// G12 · สิทธิ์
// ---------------------------------------------------------------------------
test.describe('G12 · สิทธิ์ (หน้าและ API)', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-G12-1 · staff2 ไม่เห็นแถว U1 หลัง staff1 ส่ง 3 ภาพ', async ({ browser }) => {
    const s1 = await session(browser, 'staff1');
    expect((await uiSubmit(s1, many('a8_f8_s8_', 3), { requireServer: true })).status).toBe(201);
    await waitFinal(s1, 3);
    const s2 = await session(browser, 'staff2');
    await s2.goto('/results');
    await s2.waitForLoadState('networkidle').catch(() => {});
    await expect(s2.locator('[data-testid="result-row"][data-unit="U1"]')).toHaveCount(0);
    expect(await readRows(s2)).toHaveLength(0);
  });

  test('TC-G12-2 · reviewer1 เห็นทั้ง U1 และ U2', async ({ browser }) => {
    const s1 = await session(browser, 'staff1');
    const s2 = await session(browser, 'staff2');
    expect((await uiSubmit(s1, many('a8_f8_s8_u1_', 2), { requireServer: true })).status).toBe(201);
    expect((await uiSubmit(s2, many('a8_f8_s8_u2_', 2), { requireServer: true })).status).toBe(201);
    const rv = await session(browser, 'reviewer1');
    const rows = await waitFinal(rv, 4);
    expect(rows.filter((r) => r.unit === 'U1')).toHaveLength(2);
    expect(rows.filter((r) => r.unit === 'U2')).toHaveLength(2);
  });

  test('TC-G12-3 · admin1 เปิด /submit · POST /api/batches · POST override · /report → 403 หรือ /login', async ({ browser }) => {
    const s1 = await session(browser, 'staff1');
    expect((await uiSubmit(s1, [fx('a8_f8_s8.jpg')], { requireServer: true })).status).toBe(201);
    await waitFinal(s1, 1);
    const id = await itemId(s1, 'a8_f8_s8.jpg');

    const admin = await session(browser, 'admin1');
    await expectBlocked(admin, '/submit');
    await expect(admin.getByTestId('submit-files')).toHaveCount(0);
    await expectBlocked(admin, '/report');
    await expect(admin.getByTestId('report-row')).toHaveCount(0);

    const fd = new FormData();
    fd.append('files[]', new Blob([new Uint8Array(fx('a8_f8_s8.jpg').buffer)], { type: 'image/jpeg' }), 'a8_f8_s8_admin.jpg');
    fd.append('urgent', 'false');
    expect((await admin.request.post('/api/batches', { multipart: fd })).status()).toBe(403);
    expect(
      (await admin.request.post(`/api/items/${id}/override`, { data: { status: 'WARN', reason: 'นับผิด1234567' } })).status(),
    ).toBe(403);
    expect((await admin.request.get(`/api/report?date=${todayBangkok()}`)).status()).toBe(403);
    expect((await admin.request.get(`/api/report.csv?date=${todayBangkok()}`)).status()).toBe(403);
    expect(await rowsNow(s1), 'ไม่มีรายการใหม่จาก admin1').toHaveLength(1);
  });

  test('TC-G12-4 · staff1 เปิด /telemetry · /report → 403 หรือ /login', async ({ browser }) => {
    const s1 = await session(browser, 'staff1');
    await expectBlocked(s1, '/telemetry');
    await expect(s1.getByTestId('telemetry-pending')).toHaveCount(0);
    await expectBlocked(s1, '/report');
    await expect(s1.getByTestId('report-row')).toHaveCount(0);
    expect((await s1.request.get('/api/telemetry')).status()).toBe(403);
    expect((await s1.request.get(`/api/report?date=${todayBangkok()}`)).status()).toBe(403);
  });

  test('TC-G12-5 · ยังไม่เข้าสู่ระบบ: /results → /login · GET /api/items → 401', async ({ browser }) => {
    const anon = await session(browser);
    await anon.goto('/results');
    await expect(anon).toHaveURL(/\/login/);
    await expect(anon.getByTestId('result-row')).toHaveCount(0);
    expect((await anon.request.get('/api/items')).status()).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// ส่วน 4 · NGINX จำลองและ Failover
// ---------------------------------------------------------------------------
test.describe('NGINX จำลอง · least_conn · failover · API key', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-NGX-1 · ส่ง 30 ภาพ → upstream-row 2 แถว data-count > 0 · ล็อกมี 2 upstream และป้าย hw-11a-', async ({ browser }) => {
    const s1 = await session(browser, 'staff1');
    expect((await uiSubmit(s1, many('a8_f8_s8_', 30), { requireServer: true })).status).toBe(201);
    const rows = await waitFinal(s1, 30, 60_000);

    const admin = await session(browser, 'admin1');
    await admin.goto('/telemetry');
    const ups = admin.getByTestId('upstream-row');
    await expect(ups).toHaveCount(2);
    const info = await ups.evaluateAll((els) =>
      els.map((e) => ({ up: (e as HTMLElement).dataset.upstream ?? '', state: (e as HTMLElement).dataset.state ?? '', count: Number((e as HTMLElement).dataset.count) })),
    );
    expect(info.every((u) => u.count > 0 && u.state === 'up'), JSON.stringify(info)).toBe(true);
    expect(info.reduce((s, u) => s + u.count, 0)).toBe(30);
    expect(new Set(rows.map((r) => r.upstream)).size).toBe(2);

    const tag = (await admin.getByTestId('build-stamp').innerText()).match(/hw-11a-[A-Za-z0-9]+/)?.[0];
    expect(tag, 'build-stamp ต้องมี STUDENT_TAG').toBeTruthy();

    if (!fs.existsSync(NGINX_LOG)) {
      test.info().annotations.push({ type: 'skip-log', description: `ไม่พบล็อก ${NGINX_LOG} บนเครื่องที่รันทดสอบ` });
      return;
    }
    const ids = new Set(rows.map((r) => r.requestId));
    await expect.poll(() => readLog().filter((l) => ids.has(l.split('|')[0])).length, { timeout: 10_000 }).toBe(30);
    const mine = readLog().filter((l) => ids.has(l.split('|')[0]));
    const addrs = new Set(mine.flatMap((l) => l.split('|')[2].split(',').map((s) => s.trim())));
    expect(addrs.size, [...addrs].join(' ')).toBeGreaterThanOrEqual(2);
    for (const l of mine) expect(l.split('|').at(-1)!.trim()).toMatch(/^hw-11a-\S+$/);
  });

  test('TC-NGX-4 · data-request-id ตรงกับคอลัมน์แรกของล็อกแบบ 1 : 1', async ({ browser }) => {
    test.skip(!fs.existsSync(NGINX_LOG), `ไม่พบล็อก ${NGINX_LOG} บนเครื่องที่รันทดสอบ`);
    const s1 = await session(browser, 'staff1');
    expect((await uiSubmit(s1, many('a8_f8_s8_', 10), { requireServer: true })).status).toBe(201);
    const rows = await waitFinal(s1, 10);
    const ids = rows.map((r) => r.requestId);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(ids).size).toBe(ids.length);
    await expect
      .poll(() => {
        const first = readLog().map((l) => l.split('|')[0]);
        return ids.map((id) => first.filter((x) => x === id).length);
      }, { timeout: 10_000 })
      .toEqual(Array(ids.length).fill(1));
    // upstream ของแถว = ตัวสุดท้ายใน $upstream_addr ของบรรทัดเดียวกัน
    const log = readLog();
    for (const r of rows) {
      const line = log.find((l) => l.split('|')[0] === r.requestId)!;
      expect(line.split('|')[2].split(',').at(-1)!.trim()).toBe(r.upstream.split(',').at(-1)!.trim());
    }
  });

  test('TC-NGX-2 · หยุด mock-ai-1 → รอ 10 วินาที → ส่ง 20 ภาพ → ครบไม่มี ERROR · mock-ai-1 down', async ({ browser }) => {
    test.skip(!dockerOk(), 'ต้องสั่ง docker compose บนเครื่องเดียวกับระบบ (E2E_NO_DOCKER=1 หรือไม่พบ compose)');
    test.setTimeout(240_000);
    const cid = sh('docker compose ps -q mock-ai-1');
    const ip = sh(`docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}" ${cid}`).split(/\s+/)[0];
    expect(ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/);

    const s1 = await session(browser, 'staff1');
    // ให้ทั้ง 2 upstream มีประวัติก่อนหยุด
    expect((await uiSubmit(s1, many('a8_f8_s8_pre', 10), { requireServer: true })).status).toBe(201);
    await waitFinal(s1, 10);

    try {
      sh('docker compose stop mock-ai-1');
      await new Promise((r) => setTimeout(r, 10_000));
      expect((await uiSubmit(s1, many('a8_f8_s8_', 20), { requireServer: true })).status).toBe(201);
      const rows = await waitFinal(s1, 30, 120_000);
      const after = rows.filter((r) => !r.item.startsWith('a8_f8_s8_pre'));
      expect(after).toHaveLength(20);
      expect(after.filter((r) => r.status === 'ERROR')).toHaveLength(0);
      expect(after.every((r) => r.status === 'OK')).toBe(true);

      const admin = await session(browser, 'admin1');
      await expect
        .poll(
          async () => {
            await admin.goto('/telemetry');
            return admin.locator(`[data-testid="upstream-row"][data-upstream="${ip}:9000"]`).getAttribute('data-state');
          },
          { timeout: 45_000, intervals: [1000, 2000] },
        )
        .toBe('down');
    } finally {
      sh('docker compose start mock-ai-1');
    }
  });

  test('TC-NGX-3 · POST http://nginx:8080/v1/detect ไม่มี Authorization → 401', async () => {
    test.skip(!dockerOk(), 'ต้องสั่ง docker compose บนเครื่องเดียวกับระบบ (E2E_NO_DOCKER=1 หรือไม่พบ compose)');
    let code: string;
    try {
      code = sh('docker compose exec -T web curl -s -o /dev/null -w "%{http_code}" -X POST http://nginx:8080/v1/detect');
    } catch {
      // image ของ web อาจไม่มี curl → ใช้ fetch ของ Node ใน container เดียวกัน
      code = sh(
        `docker compose exec -T web node -e "fetch('http://nginx:8080/v1/detect',{method:'POST'}).then(r=>console.log(r.status))"`,
      );
    }
    expect(code.trim()).toBe('401');
  });
});

// ---------------------------------------------------------------------------
// เพิ่มจาก EXPLORATION.md (D1): การกดส่งซ้ำ · CSV ตามวันที่ที่เลือก · วันที่ผิดรูปแบบ
// ---------------------------------------------------------------------------
test.describe('จาก Exploratory (CH-1 · CH-3)', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-UX-1 · dblclick ปุ่มส่ง 1 ไฟล์ → ได้ 1 แถว', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    await page.goto('/submit');
    await page.getByTestId('submit-files').setInputFiles([fx('a8_f8_s8_dbl.jpg', 'a8_f8_s8.jpg')]);
    await page.getByTestId('submit-send').dblclick();
    await page.waitForTimeout(3000);
    const rows = await waitFinal(page, 1);
    expect(rows.filter((r) => r.item === 'a8_f8_s8_dbl.jpg')).toHaveLength(1);
  });

  test('TC-UX-2 · เปลี่ยน report-date เป็นเมื่อวานแล้วส่งออก CSV ทันที → CSV เป็นวันที่ในช่อง', async ({ browser }) => {
    const staff = await session(browser, 'staff1');
    expect((await uiSubmit(staff, [fx('a8_f8_s8.jpg')], { requireServer: true })).status).toBe(201);
    await waitFinal(staff, 1);
    const rv = await session(browser, 'reviewer1');
    await rv.goto('/report');
    const y = new Date(Date.now() - 86_400_000);
    const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(y);
    await rv.getByTestId('report-date').fill(yesterday);
    const btn = rv.getByTestId('report-export-csv');
    const [dl] = await Promise.all([rv.waitForEvent('download', { timeout: 15_000 }), btn.click()]);
    const csv = fs.readFileSync((await dl.path())!, 'utf8').replace(/^\uFEFF/, '');
    const dates = csv.split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(',')[0]);
    expect(dates.length).toBe(2);
    expect(new Set(dates), `CSV ควรเป็นวันที่ ${yesterday} ที่แสดงในช่อง`).toEqual(new Set([yesterday]));
  });

  test('TC-G11-2 · /api/report.csv?date=abc → ไม่ล่ม · หัว 9 คอลัมน์ · วันที่ตรงกับที่หน้าเว็บใช้', async ({ browser }) => {
    const rv = await session(browser, 'reviewer1');
    const r = await rv.request.get('/api/report.csv?date=abc');
    expect(r.status()).toBeLessThan(500);
    const lines = (await r.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    expect(lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
    await rv.goto('/report?date=abc');
    const shown = await rv.getByTestId('report-date').inputValue();
    expect(lines.slice(1).map((l) => l.split(',')[0])).toEqual([shown, shown]);
  });
});

// ---------------------------------------------------------------------------
// FR-14 · FR-15 · FR-16 · Live Training Dashboard กับล็อกจริงของ train.py --dry-run
// ---------------------------------------------------------------------------
test.describe('Live Training Dashboard (FR-14 · FR-15 · FR-16)', () => {
  let hw: string;
  let feed: ChildProcess | undefined;
  let port = 0;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    hw = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-dash-'));
    const train = path.join(hw, 'results', 'train');
    const env = { ...process.env, NONCE: 'lkohsvbv7q6s', TAG: 'hw-11a-lkohsv', DRY_RUN_OUT: train };
    execSync(`${PYTHON} ${JSON.stringify(path.join(APP_DIR, 'ai', 'train', 'train.py'))} --dry-run --epochs 10`, { env, stdio: 'ignore', timeout: 120_000 });
    const q = path.join(hw, 'results', 'quality');
    fs.mkdirSync(q, { recursive: true });
    fs.writeFileSync(path.join(q, 'manifest.csv'), 'id,sha256\n' + ['a', 'b', 'c', 'd', 'e'].map((i) => `${i},x`).join('\n') + '\n');
    const line = (x: object) => JSON.stringify(x) + '\n';
    fs.writeFileSync(
      path.join(q, 'predictions.jsonl'),
      line({ id: 'a', x_upstream: '127.0.0.1:8101', error: null }) +
        line({ id: 'b', x_upstream: '127.0.0.1:8201', error: null }) +
        line({ id: 'c', x_upstream: null, error: 'timeout' }),
    );
    fs.writeFileSync(path.join(hw, 'PHASE'), 'eval\n');
    port = 18000 + Math.floor(Math.random() * 1000);
    feed = spawn(PYTHON, [path.join(APP_DIR, 'dashboard', 'feed.py'), '--hw', hw, '--evidence', path.join(hw, 'none'), '--port', String(port)], {
      env: { ...process.env, NONCE: 'lkohsvbv7q6s' },
      stdio: 'ignore',
    });
    await expect
      .poll(async () => (await fetch(`http://127.0.0.1:${port}/api/state`).then((r) => r.status).catch(() => 0)), { timeout: 20_000 })
      .toBe(200);
  });

  test.afterAll(() => {
    feed?.kill();
    if (hw) fs.rmSync(hw, { recursive: true, force: true });
  });

  const openDashboard = async (browser: Browser) => {
    const page = await session(browser);
    const url = new URL('file://' + path.join(APP_DIR, 'dashboard', 'index.html').replace(/\\/g, '/'));
    url.searchParams.set('feed', `http://127.0.0.1:${port}`);
    await page.goto(url.toString());
    await expect(page.locator('#nonce')).toHaveText('lkohsvbv7q6s');
    return page;
  };

  test('TC-DASH-1 · ล็อก train.py --dry-run → 4 ช่อง · กราฟ loss · nonce · phase · นาฬิกา UTC', async ({ browser }) => {
    const page = await openDashboard(browser);
    await expect(page.locator('main > section')).toHaveCount(4);
    await expect(page.locator('#phase')).toHaveText('eval');
    await expect(page.locator('#clock')).toHaveText(/^\d\d:\d\d:\d\d$/);
    await expect(page.locator('#train-last')).toContainText(/step \d+ · epoch 10\.00 · loss \d/);
    const painted = await page.locator('#chart').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let blue = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i] < 120) blue++; // เส้น train loss #4c9aff
      return blue;
    });
    expect(painted, 'จำนวนพิกเซลของเส้น train loss').toBeGreaterThan(200);
    expect(page.viewportSize()).toEqual({ width: 1280, height: 720 });
    await page.waitForTimeout(1500);
  });

  test('TC-DASH-2 · predictions.jsonl 3 บรรทัด (error 1 · 2 upstream) → ช่อง eval แสดงถูก', async ({ browser }) => {
    const page = await openDashboard(browser);
    const evalBox = page.locator('#eval');
    await expect(page.locator('#eval-total')).toContainText('5');
    await expect(evalBox).toContainText('3 / 5');
    await expect(evalBox).toContainText('errors 1');
    await expect(evalBox).toContainText('8101 1 · 8201 1');
    await expect(evalBox).toContainText('0 / 5'); // baseline ยังไม่เริ่ม
    await page.waitForTimeout(1500);
  });
});

// ---------------------------------------------------------------------------
// เพิ่มจากผลตรวจไขว้ PLAN-REVIEW (R-02 · R-03 · R-04)
// ---------------------------------------------------------------------------
test.describe('จาก PLAN-REVIEW · FR-06 · FR-11 · NFR-05', () => {
  test.beforeEach(async ({ request }) => reset(request));

  test('TC-AUTH-7 · build-stamp ทุกหน้า: ป้าย · AI_MODE · commit · เวลา UTC ของเซิร์ฟเวอร์', async ({ browser }) => {
    const re = /hw-11a-lkohsv · AI_MODE=mock · commit \S+ · (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) UTC/;
    const pages: Array<[User | undefined, string]> = [
      [undefined, '/login'],
      ['staff1', '/submit'],
      ['staff1', '/results'],
      ['reviewer1', '/report'],
      ['admin1', '/telemetry'],
    ];
    for (const [user, url] of pages) {
      const page = await session(browser, user);
      await page.goto(url);
      const text = (await page.getByTestId('build-stamp').innerText()).trim();
      const m = text.match(re);
      expect(m, `${url}: ${text}`).toBeTruthy();
      expect(Math.abs(Date.parse(m![1]) - Date.now()), `${url}: เวลาใน stamp`).toBeLessThan(120_000);
    }
  });

  test('TC-SEC-1 · cookie เซสชัน HttpOnly + SameSite=Lax · API ทดสอบไม่มี X-Test-Key → ถูกปฏิเสธ', async ({ browser }) => {
    const page = await session(browser, 'staff1');
    const cookies = await page.context().cookies();
    expect(cookies.length, 'มี cookie เซสชัน').toBeGreaterThan(0);
    for (const c of cookies) {
      expect(c.httpOnly, `${c.name} HttpOnly`).toBe(true);
      expect(c.sameSite, `${c.name} SameSite`).toBe('Lax');
    }
    expect(await page.evaluate(() => document.cookie), 'สคริปต์บนหน้าอ่าน cookie ไม่ได้').toBe('');
    const r = await page.request.post('/api/test/reset', { data: {} });
    expect([401, 403, 404]).toContain(r.status());
  });

  test('TC-RES-1 · 300 รายการ → /results แสดงครบ 300 แถวในหน้าเดียว ใหม่อยู่บน', async ({ browser }) => {
    test.setTimeout(300_000);
    const page = await session(browser, 'staff1');
    // ชุดปกติ 30 ภาพ (G1) · ส่งรอบละไม่เกิน 180 รายการแล้วรอให้คิวว่าง จึงไม่ชนเพดาน G6 (P + n ≤ 200)
    const batch = (b: number) => many(`a8_f8_s8_r${String(b).padStart(2, '0')}_`, 30, 1, 2);
    for (let b = 0; b < 6; b++) await apiSubmit(page, batch(b));
    await waitFinal(page, 180, 180_000);
    for (let b = 6; b < 10; b++) await apiSubmit(page, batch(b));
    const rows = await waitFinal(page, 300, 180_000);
    expect(new Set(rows.map((r) => r.item)).size).toBe(300);
    expect(rows[0].item.startsWith('a8_f8_s8_r09_'), 'แถวบนสุดเป็นชุดล่าสุด').toBe(true);
    await page.mouse.wheel(0, 40_000);
    await page.waitForTimeout(800);
  });
});

test.describe('FR-14 · เตรียมข้อมูลและเทรน (prepare_data.py · train.py --dry-run)', () => {
  test('TC-AI-1 · split.json ไม่มี Test Set · sha256 ครบ · seed ตามสูตร nonce · ≥ 10 epoch · baseline.pt · tag ทุกบรรทัด', async ({ browser }) => {
    test.setTimeout(180_000);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ai1-'));
    try {
      const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
      for (const [split, n] of [['train', 6], ['valid', 4], ['test', 3]] as const) {
        for (const sub of ['images', 'labels']) fs.mkdirSync(path.join(root, 'ds', split, sub), { recursive: true });
        for (let i = 0; i < n; i++) {
          const stem = `${split}_${i}`;
          fs.writeFileSync(path.join(root, 'ds', split, 'images', `${stem}.jpg`), Buffer.concat([jpg, Buffer.from(stem)]));
          fs.writeFileSync(path.join(root, 'ds', split, 'labels', `${stem}.txt`), '0 .5 .5 .1 .1\n1 .5 .5 .1 .1\n2 .5 .5 .1 .1\n');
        }
      }
      fs.writeFileSync(
        path.join(root, 'ds', 'data.yaml'),
        "train: ../train/images\nval: ../valid/images\ntest: ../test/images\nnc: 3\nnames: ['coca-cola', 'fanta', 'sprite']\n",
      );
      const ai = path.join(APP_DIR, 'ai', 'train');
      const env = { ...process.env, NONCE: 'lkohsvbv7q6s', TAG: 'hw-11a-lkohsv', DRY_RUN_OUT: path.join(root, 'results', 'train') };
      execSync(`${PYTHON} ${JSON.stringify(path.join(ai, 'prepare_data.py'))} --data ${JSON.stringify(path.join(root, 'ds', 'data.yaml'))} --results-dir ${JSON.stringify(path.join(root, 'results'))} --allow-count-mismatch`, { env, stdio: 'pipe' });
      execSync(`${PYTHON} ${JSON.stringify(path.join(ai, 'train.py'))} --dry-run --epochs 10`, { env, stdio: 'pipe', timeout: 120_000 });
      const out = path.join(root, 'results', 'train');
      const split = JSON.parse(fs.readFileSync(path.join(out, 'split.json'), 'utf8'));
      expect(split.train.map((e: any) => e.id)).toEqual(['train_0', 'train_1', 'train_2', 'train_3', 'train_4', 'train_5']);
      expect(split.val).toHaveLength(4);
      expect([...split.train, ...split.val].every((e: any) => /^[0-9a-f]{64}$/.test(e.sha256) && !e.id.startsWith('test'))).toBe(true);
      const cfg = JSON.parse(fs.readFileSync(path.join(out, 'train-config.json'), 'utf8'));
      const seed = parseInt(createHash('sha256').update('lkohsvbv7q6s').digest('hex').slice(0, 8), 16);
      expect(cfg.seed).toBe(seed);
      expect(cfg.epochs).toBeGreaterThanOrEqual(10);
      expect(fs.existsSync(path.join(out, 'weights', 'baseline.pt'))).toBe(true);
      for (const f of ['train-log.csv', 'val-log.csv']) {
        const lines = fs.readFileSync(path.join(out, f), 'utf8').trim().split('\n').slice(1);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every((l) => l.startsWith('hw-11a-lkohsv,')), `${f} tag`).toBe(true);
      }
      const card = fs.readFileSync(path.join(out, 'DATA-CARD.md'), 'utf8');
      expect(card).toContain('| train | 6 |');
      const page = await session(browser);
      const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
      await page.setContent(
        `<pre style="font:14px monospace;padding:20px">${esc(card.slice(0, 1500))}\n\ntrain-config.json: seed=${cfg.seed} (sha256(nonce)[:8]=${seed}) · epochs=${cfg.epochs} · baseline=${cfg.baseline_checkpoint}\nsplit.json: train ${split.train.length} · val ${split.val.length} · test 0</pre>`,
      );
      await page.waitForTimeout(2000);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
