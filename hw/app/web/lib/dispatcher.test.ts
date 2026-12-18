// Unit test ของ Dispatcher (B07) · TC-G4-1..3 · TC-G5-1..3 (../docs/TEST-DATA.md) + attempts · scanner · Test API
// - upstream ปลอม (fetch) เลียน mock-ai + header ของ NGINX (X-Request-Id · X-Upstream)
// - store ในหน่วยความจำเลียน pick_next ของ 001_init.sql
// - ถ้าตั้ง TEST_DATABASE_URL จะรันชุดเดียวกันกับ PostgreSQL จริง (pick_next จริง · pgStore จริง) ด้วย
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ATTEMPT_ABORT_MS,
  MAX_ATTEMPTS,
  MAX_URGENT_STREAK,
  RETRY_BACKOFF_MS,
} from './rules';
import {
  DB_WRITE_RETRY_MS,
  DB_WRITE_TRIES,
  DispatchWriteError,
  Dispatcher,
  LOST_ATTEMPT_ERROR,
  STALE_AFTER_SEC,
  STALE_SCAN_EVERY_MS,
  attemptKey,
  attemptRows,
  batchDirOf,
  configFromEnv,
  getDispatcher,
  handleTestDispatcher,
  handleTestReset,
  pgStore,
  sendAttempt,
  splitUpstream,
  startDispatcher,
  stopDispatcher,
  testApiGuard,
  type AttemptRow,
  type Db,
  type DispatchStore,
  type FinishError,
  type FinishOk,
  type PickedItem,
} from './dispatcher';

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const UP0 = '172.18.0.5:9000';
const UP1 = '172.18.0.6:9000';

// ---------------------------------------------------------------- store ในหน่วยความจำ

interface MemItem {
  id: string;
  recv_no: number;
  item_name: string;
  file_path: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  picked_at: number | null;
  cola: number | null;
  fanta: number | null;
  sprite: number | null;
  upstream: string | null;
  request_id: string | null;
  error: string | null;
}

class MemStore implements DispatchStore {
  items: MemItem[] = [];
  attempts: AttemptRow[] = [];
  paused = false;
  streak = 0;
  clockSec = 0;
  private recv = 0;
  pickCalls: number[] = [];

  add(names: string[], urgent: boolean): MemItem[] {
    return names.map((name) => {
      const it: MemItem = {
        id: `item-${++this.recv}`,
        recv_no: this.recv,
        item_name: name,
        file_path: `/data/uploads/${name}`,
        urgent,
        status: 'QUEUED',
        original_status: null,
        seq: null,
        attempts: 0,
        picked_at: null,
        cola: null,
        fanta: null,
        sprite: null,
        upstream: null,
        request_id: null,
        error: null,
      };
      this.items.push(it);
      return it;
    });
  }
  byName(name: string): MemItem {
    const it = this.items.find((i) => i.item_name === name);
    if (!it) throw new Error(`no item ${name}`);
    return it;
  }
  // พอร์ตของ pick_next (001_init.sql) · ไม่มี await ก่อนแก้สถานะ จึงเป็น atomic เหมือน lock dispatch_state
  async pickNext(maxStreak: number): Promise<PickedItem | null> {
    this.pickCalls.push(maxStreak);
    if (this.paused) return null;
    const first = (urgent: boolean) =>
      this.items.filter((i) => i.urgent === urgent && i.status === 'QUEUED').sort((a, b) => a.recv_no - b.recv_no)[0];
    let p = this.streak < maxStreak ? first(true) : undefined;
    if (!p) p = first(false);
    if (!p && this.streak >= maxStreak) p = first(true);
    if (!p) return null;
    p.status = 'PROCESSING';
    p.picked_at = this.clockSec;
    p.seq ??= Math.max(0, ...this.items.map((i) => i.seq ?? 0)) + 1;
    this.streak = p.urgent ? this.streak + 1 : 0;
    const { id, item_name, file_path, urgent, seq, attempts } = p;
    return { id, item_name, file_path, urgent, seq, attempts };
  }
  /** ฉีดความล้มเหลว: ชื่อเมธอด → จำนวนครั้งถัดไปที่จะ throw */
  failNext = new Map<string, number>();
  writeCalls: string[] = [];
  private maybeFail(op: string): void {
    this.writeCalls.push(op);
    const n = this.failNext.get(op) ?? 0;
    if (n > 0) {
      this.failNext.set(op, n - 1);
      throw Object.assign(new Error(`${op}: connection terminated unexpectedly`), { code: '57P01' });
    }
  }
  async beginAttempt(itemId: string, attemptNo: number): Promise<boolean> {
    this.maybeFail('beginAttempt');
    const it = this.items.find((i) => i.id === itemId && i.status === 'PROCESSING');
    if (!it) return false;
    it.attempts = attemptNo;
    return true;
  }
  // เลียน pgStore: รายการหายไป → false · มีแถวของ attempt_no นี้แล้ว → true ไม่เพิ่มซ้ำ
  async recordAttempts(rows: AttemptRow[]): Promise<boolean> {
    this.maybeFail('recordAttempts');
    const { itemId, attemptNo } = attemptKey(rows);
    if (!this.items.some((i) => i.id === itemId)) return false;
    if (!this.attempts.some((a) => a.itemId === itemId && a.attemptNo === attemptNo)) this.attempts.push(...rows);
    return true;
  }
  async recordLostAttempts(itemId: string, upTo: number, error: string): Promise<number | null> {
    this.maybeFail('recordLostAttempts');
    if (!this.items.some((i) => i.id === itemId)) return null;
    let n = 0;
    for (let no = 1; no <= upTo; no++) {
      if (this.attempts.some((a) => a.itemId === itemId && a.attemptNo === no)) continue;
      this.attempts.push({ itemId, attemptNo: no, upstream: null, requestId: null, httpStatus: null, latencyMs: null, ok: false, error, startedAt: new Date() });
      n++;
    }
    return n;
  }
  async finishOk(itemId: string, r: FinishOk): Promise<void> {
    this.maybeFail('finishOk');
    const it = this.items.find((i) => i.id === itemId && i.status === 'PROCESSING');
    if (!it) return;
    Object.assign(it, {
      status: r.status,
      original_status: r.status,
      ...r.answer,
      upstream: r.upstream,
      request_id: r.requestId,
      error: null,
    });
  }
  async finishError(itemId: string, r: FinishError): Promise<void> {
    this.maybeFail('finishError');
    const it = this.items.find((i) => i.id === itemId && i.status === 'PROCESSING');
    if (!it) return;
    Object.assign(it, { status: 'ERROR', original_status: 'ERROR', upstream: r.upstream, request_id: r.requestId, error: r.error });
  }
  requeueCalls: number[] = [];
  async requeueStale(olderThanSec: number): Promise<number> {
    this.requeueCalls.push(olderThanSec);
    let n = 0;
    for (const i of this.items) {
      if (i.status === 'PROCESSING' && i.picked_at !== null && i.picked_at < this.clockSec - olderThanSec) {
        i.status = 'QUEUED';
        n++;
      }
    }
    return n;
  }
  async setPaused(paused: boolean): Promise<void> {
    this.paused = paused;
  }
  async reset(): Promise<string[]> {
    const files = this.items.map((i) => i.file_path);
    this.items = [];
    this.attempts = [];
    this.paused = false;
    this.streak = 0;
    return files;
  }
}

// ---------------------------------------------------------------- upstream ปลอม (mock-ai + NGINX)

interface Call {
  url: string;
  headers: Record<string, string>;
  bodyBytes: number;
}

interface FakeUpstreamOpts {
  /** กำหนดคำตอบเองต่อ (ชื่อ, attempt) · คืน undefined = ใช้กติกาของ mock-ai */
  override?: (name: string, attempt: number, n: number) => Response | Promise<Response> | undefined;
  /** หน่วงก่อนตอบ (ใช้ทดสอบจำนวน worker พร้อมกัน) */
  gate?: () => Promise<void>;
}

function mockBody(name: string, model = 'trained') {
  const m = /^a(\d+)_f(\d+)_s(\d+)/i.exec(name);
  let counts = m ? m.slice(1, 4).map(Number) : [8, 8, 8];
  if (counts.some((v) => v > 999)) counts = [8, 8, 8];
  const boxes: { cls: string; conf: number; xyxy: number[] }[] = [];
  ['coca-cola', 'fanta', 'sprite'].forEach((cls, k) => {
    for (let i = 0; i < counts[k]; i++) boxes.push({ cls, conf: 0.95, xyxy: [0, 0, 60, 80] });
    boxes.push({ cls, conf: 0.12, xyxy: [0, 0, 60, 80] }); // ต่ำกว่า threshold
  });
  return { boxes, conf_threshold: 0.35, imgsz: 1280, model, gpu: 0 };
}

function fakeUpstream(opts: FakeUpstreamOpts = {}) {
  const calls: Call[] = [];
  let n = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url: String(input), headers, bodyBytes: (init?.body as Uint8Array).byteLength });
    n++;
    const reqId = n.toString(16).padStart(32, '0');
    const upstream = n % 2 ? UP0 : UP1;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (opts.gate) await opts.gate();
      const name = decodeURIComponent(headers['x-item-name'] ?? '');
      const attempt = Number(headers['x-attempt'] ?? '1');
      const nginx = { 'X-Request-Id': reqId, 'X-Upstream': upstream };
      const custom = await opts.override?.(name, attempt, n);
      if (custom) {
        const h = new Headers(custom.headers);
        if (!h.has('x-request-id')) h.set('X-Request-Id', reqId);
        if (!h.has('x-upstream')) h.set('X-Upstream', upstream);
        return new Response(await custom.text(), { status: custom.status, headers: h });
      }
      if (headers.authorization !== 'Bearer mock-key') {
        return new Response('unauthorized', { status: 401, headers: { 'X-Request-Id': reqId } });
      }
      if (/poison/i.test(name) || (/fail2/i.test(name) && attempt <= 2)) {
        return new Response('{"detail":"mock failure requested"}', { status: 500, headers: nginx });
      }
      return new Response(JSON.stringify(mockBody(name)), {
        status: 200,
        headers: { ...nginx, 'Content-Type': 'application/json' },
      });
    } finally {
      inFlight--;
    }
  }) as typeof fetch;
  return { fetch: fetchFn, calls, maxInFlight: () => maxInFlight };
}

const CFG = { baseUrl: 'http://nginx:8080', apiKey: 'mock-key', model: null };

function makeDispatcher(store: DispatchStore, up: ReturnType<typeof fakeUpstream>, extra: Partial<Dispatcher['cfg']> = {}) {
  const sleeps: number[] = [];
  const logs: { msg: string; err?: unknown }[] = [];
  const d = new Dispatcher(
    { ...CFG, concurrency: 8, maxStreak: MAX_URGENT_STREAK, store, ...extra },
    {
      fetch: up.fetch,
      readImage: async () => JPG,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      log: (msg, err) => {
        logs.push({ msg, err });
      },
    },
  );
  return { d, sleeps, logs };
}

const range = <T,>(a: number, b: number, f: (i: number) => T): T[] => Array.from({ length: b - a + 1 }, (_, k) => f(a + k));
const pad2 = (i: number) => String(i).padStart(2, '0');

// ================================================================= G4

describe('G4 · ลำดับ 4 : 1 และ seq (store ในหน่วยความจำ)', () => {
  it('worker เรียก pick_next ด้วย MAX_URGENT_STREAK จาก lib/rules.ts', async () => {
    const s = new MemStore();
    s.add(['a8_f8_s8.jpg'], false);
    const { d } = makeDispatcher(s, fakeUpstream());
    await d.drain();
    expect(s.pickCalls.length).toBeGreaterThan(0);
    expect(new Set(s.pickCalls)).toEqual(new Set([MAX_URGENT_STREAK]));
    expect(MAX_URGENT_STREAK).toBe(4);
  });

  it('TC-G4-1 · ปกติ 10 → ด่วน 5 (staff2) → ด่วน 5 (staff1) → เปิด → U U U U N U U U U N U U N…', async () => {
    const s = new MemStore();
    s.paused = true;
    s.add(range(1, 10, (i) => `a8_f8_s8_n${pad2(i)}.jpg`), false);
    s.add(range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`), true);
    s.add(range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`), true);
    const { d } = makeDispatcher(s, fakeUpstream());
    expect(await d.drain()).toBe(0); // หยุดอยู่ → ไม่หยิบ
    s.paused = false;
    expect(await d.drain()).toBe(20);
    const bySeq = [...s.items].sort((a, b) => a.seq! - b.seq!);
    expect(bySeq.map((i) => i.seq)).toEqual(range(1, 20, (i) => i).map(Number));
    expect(bySeq.map((i) => (i.urgent ? 'U' : 'N')).join(' ')).toBe('U U U U N U U U U N U U N N N N N N N N');
    // ด่วนติดกันไม่เกิน 4 · ด่วนทุกภาพ seq < ปกติภาพที่ 3 · ในกลุ่มเรียงตามเวลารับ
    let run = 0;
    let maxRun = 0;
    for (const i of bySeq) maxRun = Math.max(maxRun, (run = i.urgent ? run + 1 : 0));
    expect(maxRun).toBe(MAX_URGENT_STREAK);
    const normals = bySeq.filter((i) => !i.urgent);
    expect(Math.max(...bySeq.filter((i) => i.urgent).map((i) => i.seq!))).toBeLessThan(normals[2].seq!);
    expect(bySeq.filter((i) => i.urgent).map((i) => i.item_name)).toEqual([
      ...range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`),
      ...range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`),
    ]);
    expect(normals.map((i) => i.item_name)).toEqual(range(1, 10, (i) => `a8_f8_s8_n${pad2(i)}.jpg`));
    expect(s.items.every((i) => i.status === 'OK' && i.attempts === 1)).toBe(true);
  });

  it('TC-G4-2 · ด่วน 5 + 5 อย่างเดียว → seq 1–10 ติดกัน', async () => {
    const s = new MemStore();
    s.paused = true;
    s.add(range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`), true);
    s.add(range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`), true);
    s.paused = false;
    const { d } = makeDispatcher(s, fakeUpstream());
    await d.drain();
    const bySeq = [...s.items].sort((a, b) => a.seq! - b.seq!);
    expect(bySeq.map((i) => i.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(bySeq.every((i) => i.urgent)).toBe(true);
    expect(bySeq.map((i) => i.recv_no)).toEqual([...bySeq.map((i) => i.recv_no)].sort((a, b) => a - b));
  });

  it('TC-G4-3 · ปกติ 3 ภาพในชุดเดียว → seq 1–3 ตามลำดับไฟล์', async () => {
    const s = new MemStore();
    s.paused = true;
    s.add(range(1, 3, (i) => `a8_f8_s8_${i}.jpg`), false);
    s.paused = false;
    const { d } = makeDispatcher(s, fakeUpstream());
    await d.drain();
    expect(s.items.map((i) => [i.item_name, i.seq])).toEqual([
      ['a8_f8_s8_1.jpg', 1],
      ['a8_f8_s8_2.jpg', 2],
      ['a8_f8_s8_3.jpg', 3],
    ]);
  });
});

// ================================================================= G5

describe('G5 · ลองซ้ำไม่เกิน 3 ครั้ง', () => {
  it('TC-G5-1 · fail2 → OK attempts 3 · poison → ERROR attempts 3 · ปกติ → OK attempts 1', async () => {
    const s = new MemStore();
    s.add(['a8_f8_s8_fail2.jpg', 'a8_f8_s8_poison.jpg', 'a8_f8_s8.jpg'], false);
    const up = fakeUpstream();
    const { d, sleeps } = makeDispatcher(s, up);
    await d.drain();
    const fail2 = s.byName('a8_f8_s8_fail2.jpg');
    const poison = s.byName('a8_f8_s8_poison.jpg');
    const plain = s.byName('a8_f8_s8.jpg');
    expect([fail2.status, fail2.original_status, fail2.attempts]).toEqual(['OK', 'OK', 3]);
    expect([poison.status, poison.original_status, poison.attempts]).toEqual(['ERROR', 'ERROR', 3]);
    expect(poison.error).toBe('HTTP 500');
    expect([plain.status, plain.attempts]).toEqual(['OK', 1]);
    // X-Attempt 1..3 · ส่งรวมไม่เกิน 3 ครั้ง
    const xa = (name: string) => up.calls.filter((c) => c.headers['x-item-name'] === name).map((c) => c.headers['x-attempt']);
    expect(xa('a8_f8_s8_fail2.jpg')).toEqual(['1', '2', '3']);
    expect(xa('a8_f8_s8_poison.jpg')).toEqual(['1', '2', '3']);
    expect(xa('a8_f8_s8.jpg')).toEqual(['1']);
    // บันทึก attempts ทุกครั้ง
    const rows = (it: MemItem) => s.attempts.filter((a) => a.itemId === it.id);
    expect(rows(fail2).map((a) => [a.attemptNo, a.httpStatus, a.ok])).toEqual([
      [1, 500, false],
      [2, 500, false],
      [3, 200, true],
    ]);
    expect(rows(poison).map((a) => a.httpStatus)).toEqual([500, 500, 500]);
    expect(rows(plain)).toHaveLength(1);
    // รอ 0.5 s × attempt ระหว่างครั้ง (2 รายการ × 2 ช่วง)
    expect(sleeps.sort((a, b) => a - b)).toEqual([RETRY_BACKOFF_MS, RETRY_BACKOFF_MS, 2 * RETRY_BACKOFF_MS, 2 * RETRY_BACKOFF_MS]);
    expect(MAX_ATTEMPTS).toBe(3);
  });

  it('TC-G5-2 · upstream ปลอมตอบ 500 ครั้งเดียวแล้ว 200 → ผลปกติ attempts = 2', async () => {
    const s = new MemStore();
    s.add(['a9_f7_s5.jpg'], false);
    const up = fakeUpstream({ override: (_n, attempt) => (attempt === 1 ? new Response('boom', { status: 500 }) : undefined) });
    const { d } = makeDispatcher(s, up);
    await d.drain();
    const it = s.items[0];
    expect([it.status, it.attempts]).toEqual(['OK', 2]);
    expect([it.cola, it.fanta, it.sprite]).toEqual([9, 7, 5]); // กรอบ 0.12 ไม่นับ
  });

  it('TC-G5-3 · เวลาปลอม: ตอบ 200 ที่ 59 · 60 · 61 วินาที → สำเร็จ · สำเร็จ · ไม่สำเร็จ', async () => {
    const results: boolean[] = [];
    for (const sec of [59, 60, 61]) {
      let clock = 0;
      const up = fakeUpstream();
      const slow = (async (i: RequestInfo | URL, init?: RequestInit) => {
        const r = await up.fetch(i, init);
        clock += sec * 1000; // คำตอบครบที่ sec วินาที
        return r;
      }) as typeof fetch;
      const out = await sendAttempt({ item_name: 'a8_f8_s8.jpg' }, JPG, 1, CFG, { fetch: slow, now: () => clock });
      expect(out.httpStatus).toBe(200);
      expect(out.elapsedMs).toBe(sec * 1000);
      results.push(out.ok);
    }
    expect(results).toEqual([true, true, false]);
  });

  it('TC-G5-3 · ใน worker: 61 s แล้ว 59 s → OK attempts 2 · 61 s ทุกครั้ง → ERROR attempts 3', async () => {
    for (const [seconds, status, attempts] of [
      [[61, 59], 'OK', 2],
      [[61, 61, 61], 'ERROR', 3],
    ] as const) {
      const s = new MemStore();
      s.add(['a8_f8_s8.jpg'], false);
      let clock = 0;
      let k = 0;
      const up = fakeUpstream();
      const d = new Dispatcher(
        { ...CFG, concurrency: 1, store: s },
        {
          fetch: (async (i: RequestInfo | URL, init?: RequestInit) => {
            const r = await up.fetch(i, init);
            clock += seconds[k++] * 1000;
            return r;
          }) as typeof fetch,
          now: () => clock,
          readImage: async () => JPG,
          sleep: async () => {},
          log: () => {},
        },
      );
      await d.drain();
      expect([s.items[0].status, s.items[0].attempts]).toEqual([status, attempts]);
      expect(s.attempts.map((a) => a.httpStatus)).toEqual(seconds.slice(0, attempts).map(() => 200));
    }
  });

  it('abort ที่ 60,001 ms: ยังไม่ abort ที่ 60,000 ms', async () => {
    vi.useFakeTimers();
    try {
      const hang = ((_i: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
        )) as typeof fetch;
      let settled = false;
      const p = sendAttempt({ item_name: 'x.jpg' }, JPG, 1, CFG, { fetch: hang, now: () => Date.now() }).then((o) => {
        settled = true;
        return o;
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const out = await p;
      expect(ATTEMPT_ABORT_MS).toBe(60_001);
      expect(out.ok).toBe(false);
      expect(out.httpStatus).toBeNull();
      expect(out.error).toMatch(/timeout/);
      expect(out.elapsedMs).toBe(60_001);
    } finally {
      vi.useRealTimers();
    }
  });

  it('เชื่อมต่อไม่ได้ · JSON ผิดรูป · 401 → ไม่สำเร็จ', async () => {
    const refused = (async () => {
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    }) as typeof fetch;
    const a = await sendAttempt({ item_name: 'x.jpg' }, JPG, 1, CFG, { fetch: refused, now: () => 0 });
    expect([a.ok, a.httpStatus, a.upstreamHeader]).toEqual([false, null, null]);
    expect(a.error).toMatch(/ECONNREFUSED/);

    const bad = fakeUpstream({ override: () => new Response('{"boxes": "nope"}', { status: 200 }) });
    const b = await sendAttempt({ item_name: 'x.jpg' }, JPG, 1, CFG, { fetch: bad.fetch, now: () => 0 });
    expect([b.ok, b.httpStatus, b.error]).toEqual([false, 200, 'JSON does not match schema']);

    const notJson = fakeUpstream({ override: () => new Response('<html>', { status: 200 }) });
    const c = await sendAttempt({ item_name: 'x.jpg' }, JPG, 1, CFG, { fetch: notJson.fetch, now: () => 0 });
    expect([c.ok, c.error]).toEqual([false, 'invalid JSON']);

    const up = fakeUpstream();
    const e = await sendAttempt({ item_name: 'x.jpg' }, JPG, 1, { ...CFG, apiKey: 'wrong' }, { fetch: up.fetch, now: () => 0 });
    expect([e.ok, e.httpStatus]).toEqual([false, 401]);
  });

  it('ส่ง header ตาม API contract และอ่าน request_id / upstream จาก NGINX', async () => {
    const up = fakeUpstream();
    const out = await sendAttempt({ item_name: 'a9_f7_s5 ทดสอบ.jpg' }, JPG, 2, CFG, { fetch: up.fetch, now: () => 0 });
    const c = up.calls[0];
    expect(c.url).toBe('http://nginx:8080/v1/detect');
    expect(c.headers.authorization).toBe('Bearer mock-key');
    expect(c.headers['content-type']).toBe('image/jpeg');
    expect(c.headers['x-attempt']).toBe('2');
    expect(decodeURIComponent(c.headers['x-item-name'])).toBe('a9_f7_s5 ทดสอบ.jpg');
    expect(c.bodyBytes).toBe(JPG.byteLength);
    expect(out.requestId).toBe('1'.padStart(32, '0'));
    expect(out.upstreamHeader).toBe(UP0);
  });

  it('รายการที่ตัวสแกนตั้งกลับ (attempts=1) ส่งต่อเป็นครั้งที่ 2–3 เท่านั้น', async () => {
    const s = new MemStore();
    const [it] = s.add(['a8_f8_s8_poison.jpg'], false);
    it.attempts = 1;
    const up = fakeUpstream();
    const { d } = makeDispatcher(s, up);
    await d.drain();
    expect(up.calls.map((c) => c.headers['x-attempt'])).toEqual(['2', '3']);
    expect([it.status, it.attempts]).toEqual(['ERROR', 3]);
    // ครั้งที่ 1 ส่งไปแล้วแต่ไม่มีแถว (process ล้มระหว่างส่ง) → เติมแถว ok=false upstream NULL ให้ครบทุกครั้ง
    expect(s.attempts.map((a) => [a.attemptNo, a.upstream, a.httpStatus, a.ok, a.error])).toEqual([
      [1, null, null, false, LOST_ATTEMPT_ERROR],
      [2, UP0, 500, false, 'HTTP 500'],
      [3, UP1, 500, false, 'HTTP 500'],
    ]);
  });

  it('รายการที่ตัวสแกนตั้งกลับด้วย attempts=3 → ERROR ทันทีโดยไม่ส่งเพิ่ม', async () => {
    const s = new MemStore();
    const [it] = s.add(['a8_f8_s8.jpg'], false);
    it.attempts = 3;
    const up = fakeUpstream();
    await makeDispatcher(s, up).d.drain();
    expect(up.calls).toHaveLength(0);
    expect([it.status, it.attempts]).toEqual(['ERROR', 3]);
    expect(s.attempts.map((a) => a.attemptNo)).toEqual([1, 2, 3]);
  });
});

// ================================================================= เขียน attempts ไม่สำเร็จ · reset ระหว่างส่ง

describe('บันทึก attempts ก่อนลองซ้ำหรือจบรายการ', () => {
  it('เขียน attempts ล้มเหลวชั่วคราว → ลองเขียนใหม่ (0.5 s · 1 s) โดยไม่ส่งซ้ำ · รายการจบพร้อมแถวครบ', async () => {
    const s = new MemStore();
    const [it] = s.add(['a9_f7_s5.jpg'], false);
    s.failNext.set('recordAttempts', DB_WRITE_TRIES - 1);
    const up = fakeUpstream();
    const { d, sleeps, logs } = makeDispatcher(s, up);
    expect(await d.processItem((await s.pickNext(MAX_URGENT_STREAK))!)).toBe('OK');
    expect(up.calls).toHaveLength(1);
    expect(sleeps).toEqual([DB_WRITE_RETRY_MS, 2 * DB_WRITE_RETRY_MS]);
    expect(s.writeCalls).toEqual(['beginAttempt', 'recordAttempts', 'recordAttempts', 'recordAttempts', 'finishOk']);
    expect([it.status, it.attempts, it.cola]).toEqual(['OK', 1, 9]);
    expect(s.attempts.map((a) => [a.attemptNo, a.httpStatus, a.ok])).toEqual([[1, 200, true]]);
    expect(logs.filter((l) => l.err !== undefined)).toHaveLength(DB_WRITE_TRIES - 1);
  });

  it('เขียน attempts ล้มเหลวครบทุกครั้ง → throw · ไม่ลองครั้งถัดไป · ไม่ finish (คง PROCESSING)', async () => {
    const s = new MemStore();
    const [it] = s.add(['a8_f8_s8_poison.jpg'], false);
    s.failNext.set('recordAttempts', DB_WRITE_TRIES);
    const up = fakeUpstream();
    const { d } = makeDispatcher(s, up);
    const err = await d.processItem((await s.pickNext(MAX_URGENT_STREAK))!).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DispatchWriteError);
    expect((err as DispatchWriteError).tries).toBe(DB_WRITE_TRIES);
    expect((err as Error).message).toMatch(/record attempt 1 .* failed after 3 tries: .*connection terminated/);
    expect(up.calls).toHaveLength(1); // ไม่ส่งครั้งที่ 2 ก่อนบันทึกครั้งที่ 1 ได้
    expect(s.writeCalls).not.toContain('finishOk');
    expect(s.writeCalls).not.toContain('finishError');
    expect([it.status, it.attempts, s.attempts.length]).toEqual(['PROCESSING', 1, 0]);
  });

  it('หลังเขียนไม่สำเร็จ: ตัวสแกนตั้งกลับ → หยิบใหม่เติมแถวครั้งที่ 1 แล้วส่งครั้งที่ 2–3 (รวม 3 ครั้ง · แถวครบ 1..3)', async () => {
    const s = new MemStore();
    const [it] = s.add(['a8_f8_s8_poison.jpg'], false);
    s.failNext.set('recordAttempts', DB_WRITE_TRIES);
    const up = fakeUpstream();
    const { d } = makeDispatcher(s, up);
    await expect(d.processItem((await s.pickNext(MAX_URGENT_STREAK))!)).rejects.toBeInstanceOf(DispatchWriteError);
    s.clockSec += STALE_AFTER_SEC + 1;
    expect(await s.requeueStale(STALE_AFTER_SEC)).toBe(1);
    expect([it.status, it.seq, it.attempts]).toEqual(['QUEUED', 1, 1]);
    await d.drain();
    expect(up.calls.map((c) => c.headers['x-attempt'])).toEqual(['1', '2', '3']);
    expect([it.status, it.original_status, it.attempts, it.seq]).toEqual(['ERROR', 'ERROR', 3, 1]);
    expect(s.attempts.map((a) => [a.attemptNo, a.httpStatus, a.ok, a.error])).toEqual([
      [1, null, false, LOST_ATTEMPT_ERROR],
      [2, 500, false, 'HTTP 500'],
      [3, 500, false, 'HTTP 500'],
    ]);
  });

  it('finishOk / finishError ล้มเหลวชั่วคราว → ลองเขียนใหม่ · ไม่ส่งซ้ำ', async () => {
    const s = new MemStore();
    const [ok, bad] = s.add(['a9_f7_s5.jpg', 'a8_f8_s8_poison.jpg'], false);
    s.failNext.set('finishOk', 1);
    s.failNext.set('finishError', 2);
    const up = fakeUpstream();
    const { d } = makeDispatcher(s, up, { concurrency: 1 });
    await d.drain();
    expect(up.calls).toHaveLength(1 + MAX_ATTEMPTS);
    expect([ok.status, ok.attempts, bad.status, bad.attempts]).toEqual(['OK', 1, 'ERROR', 3]);
    expect(s.attempts).toHaveLength(1 + MAX_ATTEMPTS);
  });

  it('worker: เขียน attempts ไม่ได้เลย → log error · รายการไม่จบ · worker ทำรายการอื่นต่อ', async () => {
    const s = new MemStore();
    const [stuck, next] = s.add(['a8_f8_s8_a.jpg', 'a8_f8_s8_b.jpg'], false);
    s.failNext.set('recordAttempts', DB_WRITE_TRIES);
    const up = fakeUpstream();
    const logs: { msg: string; err?: unknown }[] = [];
    const d = new Dispatcher(
      { ...CFG, concurrency: 1, idleMs: 1, errorWaitMs: 1, store: s },
      {
        fetch: up.fetch,
        readImage: async () => JPG,
        sleep: () => new Promise((r) => setTimeout(r, 1)), // ย่อเวลารอ (ไม่ใช้ fake ที่ resolve ทันที เพราะ worker จะวนไม่หยุด)
        log: (msg, err) => void logs.push({ msg, err }),
      },
    ).start();
    await vi.waitFor(() => expect(next.status).toBe('OK'));
    await d.stop();
    expect([stuck.status, stuck.attempts]).toEqual(['PROCESSING', 1]);
    expect(logs.find((l) => l.err instanceof DispatchWriteError)?.msg).toMatch(/worker 0: item item-1 failed/);
  });

  it('reset ลบรายการระหว่างส่ง → GONE · ไม่ throw · ไม่บันทึก · ไม่ส่งซ้ำ', async () => {
    const s = new MemStore();
    s.add(['a8_f8_s8_poison.jpg'], false);
    const up = fakeUpstream({
      override: async () => {
        await s.reset(); // POST /api/test/reset ระหว่างรอคำตอบ
        return new Response('{"detail":"x"}', { status: 500 });
      },
    });
    const { d, logs, sleeps } = makeDispatcher(s, up);
    expect(await d.processItem((await s.pickNext(MAX_URGENT_STREAK))!)).toBe('GONE');
    expect(up.calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    expect(s.attempts).toEqual([]);
    expect(s.writeCalls).toEqual(['beginAttempt', 'recordAttempts']);
    expect(logs.filter((l) => l.err !== undefined)).toEqual([]);
    expect(logs.map((l) => l.msg)).toContainEqual(expect.stringMatching(/removed \(reset\) during attempt 1/));
  });

  it('recordAttempts ของ store ในหน่วยความจำ: เรียกซ้ำไม่เพิ่มแถว · แถวต่างครั้งปนกัน → error', async () => {
    const s = new MemStore();
    const [it] = s.add(['x.jpg'], false);
    const rows = attemptRows(it.id, 1, {
      ok: false,
      httpStatus: 200,
      elapsedMs: 5,
      requestId: 'r',
      upstreamHeader: `${UP0}, ${UP1}`,
      raw: null,
      error: 'invalid JSON',
      startedAt: new Date(0),
    });
    expect(await s.recordAttempts(rows)).toBe(true);
    expect(await s.recordAttempts(rows)).toBe(true);
    expect(s.attempts).toHaveLength(2);
    expect(() => attemptKey([rows[0], { ...rows[1], attemptNo: 2 }])).toThrow(/share item_id and attempt_no/);
    expect(() => attemptKey([])).toThrow(/no rows/);
  });

  it('pgStore: FK violation (reset ลบพร้อมกัน) → false / null · error อื่น → throw', async () => {
    const rows = attemptRows('i1', 1, {
      ok: true,
      httpStatus: 200,
      elapsedMs: 1,
      requestId: 'r',
      upstreamHeader: UP0,
      raw: null,
      error: null,
      startedAt: new Date(0),
    });
    const failing = (code: string): Db => ({
      query: async () => {
        throw Object.assign(new Error(`pg error ${code}`), { code });
      },
    });
    expect(await pgStore(failing('23503')).recordAttempts(rows)).toBe(false);
    expect(await pgStore(failing('23503')).recordLostAttempts('i1', 1, LOST_ATTEMPT_ERROR)).toBeNull();
    await expect(pgStore(failing('57P01')).recordAttempts(rows)).rejects.toThrow(/57P01/);
    await expect(pgStore(failing('57P01')).recordLostAttempts('i1', 1, LOST_ATTEMPT_ERROR)).rejects.toThrow(/57P01/);
    const seen: { sql: string; values?: unknown[] }[] = [];
    const found: Db = {
      query: async <T,>(sql: string, values?: unknown[]) => {
        seen.push({ sql, values });
        return { rows: [{ found: true, inserted: 1 }] as T[], rowCount: 1 };
      },
    };
    expect(await pgStore(found).recordAttempts(rows)).toBe(true);
    expect(seen[0].values).toEqual(['i1', 1, UP0, 'r', 200, 1, true, null, new Date(0)]);
    expect(seen[0].sql).toMatch(/NOT EXISTS \(SELECT 1 FROM attempts a WHERE a\.item_id = it\.id AND a\.attempt_no = \$2::int\)/);
  });
});

// ================================================================= attempts · X-Upstream

describe('attempts · แตก X-Upstream', () => {
  it("splitUpstream แยก 'a, b' และ ' : '", () => {
    expect(splitUpstream(null)).toEqual([]);
    expect(splitUpstream('')).toEqual([]);
    expect(splitUpstream(UP0)).toEqual([UP0]);
    expect(splitUpstream(`${UP0}, ${UP1}`)).toEqual([UP0, UP1]);
    expect(splitUpstream(`${UP0}, ${UP1} : 10.0.0.9:9000`)).toEqual([UP0, UP1, '10.0.0.9:9000']);
  });

  it("X-Upstream 'a, b' → แถว a http_status NULL ok=false · แถว b ตามคำตอบจริง", async () => {
    const s = new MemStore();
    s.add(['a8_f8_s8.jpg'], false);
    const up = fakeUpstream({
      override: (name) =>
        new Response(JSON.stringify(mockBody(name)), { status: 200, headers: { 'X-Upstream': `${UP0}, ${UP1}` } }),
    });
    const { d } = makeDispatcher(s, up);
    await d.drain();
    expect(s.attempts.map((a) => [a.upstream, a.httpStatus, a.ok, a.attemptNo, a.requestId])).toEqual([
      [UP0, null, false, 1, '1'.padStart(32, '0')],
      [UP1, 200, true, 1, '1'.padStart(32, '0')],
    ]);
    expect(s.attempts[0].latencyMs).toBeNull();
    expect(s.items[0].upstream).toBe(`${UP0}, ${UP1}`); // บันทึกตามที่ได้รับ
    expect(s.items[0].request_id).toBe('1'.padStart(32, '0'));
  });

  it('ไม่มี X-Upstream (เชื่อมต่อ NGINX ไม่ได้) → 1 แถว upstream NULL', () => {
    const rows = attemptRows('i1', 2, {
      ok: false,
      httpStatus: null,
      elapsedMs: 3.4,
      requestId: null,
      upstreamHeader: null,
      raw: null,
      error: 'fetch failed',
      startedAt: new Date(0),
    });
    expect(rows).toEqual([
      expect.objectContaining({ itemId: 'i1', attemptNo: 2, upstream: null, httpStatus: null, ok: false, latencyMs: 3 }),
    ]);
  });

  it('คิดสถานะด้วย countAnswer + statusOf (กรอบ 0.12 ไม่นับ)', async () => {
    const s = new MemStore();
    s.add(['a9_f7_s5.jpg', 'a0_f8_s8.jpg', 'a20_f20_s20.jpg', 'a3_f3_s3.jpg', 'foo.jpg'], false);
    const { d } = makeDispatcher(s, fakeUpstream());
    await d.drain();
    expect(s.items.map((i) => [i.item_name, i.status, i.cola, i.fanta, i.sprite])).toEqual([
      ['a9_f7_s5.jpg', 'OK', 9, 7, 5],
      ['a0_f8_s8.jpg', 'ALERT', 0, 8, 8],
      ['a20_f20_s20.jpg', 'INVALID', 20, 20, 20],
      ['a3_f3_s3.jpg', 'ALERT', 3, 3, 3],
      ['foo.jpg', 'OK', 8, 8, 8],
    ]);
  });
});

// ================================================================= worker · scanner · singleton

describe('worker · ตัวสแกน · เริ่มครั้งเดียว', () => {
  afterEach(async () => {
    await stopDispatcher();
    vi.useRealTimers();
  });

  it('DISPATCH_CONCURRENCY อ่านจาก env (ค่าเริ่มต้น 8)', () => {
    expect(configFromEnv({}).concurrency).toBe(8);
    expect(configFromEnv({ DISPATCH_CONCURRENCY: '3' }).concurrency).toBe(3);
    expect(configFromEnv({ DISPATCH_CONCURRENCY: 'x' }).concurrency).toBe(8);
    expect(configFromEnv({ AI_BASE_URL: 'http://1.2.3.4:41234/' }).baseUrl).toBe('http://1.2.3.4:41234');
    expect(configFromEnv({}).maxStreak).toBe(MAX_URGENT_STREAK);
  });

  it('start() รัน worker DISPATCH_CONCURRENCY ตัวพร้อมกัน แล้วทำคิวจนหมด', async () => {
    const s = new MemStore();
    s.add(range(1, 30, (i) => `a8_f8_s8_${i}.jpg`), false);
    let release!: () => void;
    const opened = new Promise<void>((r) => (release = r));
    const up = fakeUpstream({ gate: () => opened });
    const d = new Dispatcher(
      { ...CFG, concurrency: 8, idleMs: 1, store: s },
      { fetch: up.fetch, readImage: async () => JPG, log: () => {} },
    ).start();
    await vi.waitFor(() => expect(up.calls.length).toBe(8));
    expect(up.maxInFlight()).toBe(8);
    expect(s.items.filter((i) => i.status === 'PROCESSING')).toHaveLength(8);
    release();
    await vi.waitFor(() => expect(s.items.every((i) => i.status === 'OK')).toBe(true));
    expect(up.maxInFlight()).toBe(8);
    await d.stop();
  });

  it('หยุด (paused) แล้วไม่หยิบ · เปิดแล้วหยิบต่อ', async () => {
    const s = new MemStore();
    s.paused = true;
    s.add(['a8_f8_s8.jpg'], false);
    const up = fakeUpstream();
    const d = new Dispatcher({ ...CFG, concurrency: 2, idleMs: 1, store: s }, { fetch: up.fetch, readImage: async () => JPG, log: () => {} }).start();
    await new Promise((r) => setTimeout(r, 30));
    expect(up.calls).toHaveLength(0);
    s.paused = false;
    await vi.waitFor(() => expect(s.items[0].status).toBe('OK'));
    await d.stop();
  });

  it('สแกน PROCESSING ค้าง > 200 s ตอนเริ่ม และทุก 30 s (คง seq · attempts)', async () => {
    vi.useFakeTimers();
    const s = new MemStore();
    s.paused = true;
    const [stale, fresh] = s.add(['stale.jpg', 'fresh.jpg'], false);
    Object.assign(stale, { status: 'PROCESSING', seq: 7, attempts: 2, picked_at: 0 });
    Object.assign(fresh, { status: 'PROCESSING', seq: 8, attempts: 1, picked_at: 0 });
    s.clockSec = 201; // stale เก่ากว่า 200 s
    fresh.picked_at = 2; // เก่า 199 s
    const d = new Dispatcher({ ...CFG, concurrency: 1, store: s }, { log: () => {} }).start();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.requeueCalls).toEqual([STALE_AFTER_SEC]);
    expect([stale.status, stale.seq, stale.attempts]).toEqual(['QUEUED', 7, 2]);
    expect(fresh.status).toBe('PROCESSING');
    s.clockSec = 230;
    await vi.advanceTimersByTimeAsync(STALE_SCAN_EVERY_MS - 1);
    expect(s.requeueCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requeueCalls).toHaveLength(2);
    expect([fresh.status, fresh.seq, fresh.attempts]).toEqual(['QUEUED', 8, 1]);
    await vi.advanceTimersByTimeAsync(STALE_SCAN_EVERY_MS);
    expect(s.requeueCalls).toEqual([200, 200, 200]);
    const stopping = d.stop();
    await vi.advanceTimersByTimeAsync(1_000);
    await stopping;
  });

  it('startDispatcher เริ่มครั้งเดียวต่อ process', async () => {
    const s = new MemStore();
    const a = startDispatcher({ store: s, concurrency: 1, idleMs: 5 }, { log: () => {} });
    const b = startDispatcher({ store: new MemStore(), concurrency: 4 }, { log: () => {} });
    expect(b).toBe(a);
    expect(getDispatcher()).toBe(a);
    expect(a.running).toBe(true);
    await stopDispatcher();
    expect(getDispatcher()).toBeUndefined();
    expect(a.running).toBe(false);
  });
});

// ================================================================= Test API

describe('Test API · ENABLE_TEST_API + X-Test-Key', () => {
  const env = { ENABLE_TEST_API: '1', TEST_KEY: 'hw-test-key' };
  const req = (path: string, key?: string, body?: unknown) =>
    new Request(`http://web${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Test-Key': key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('ไม่มี key → 403 · key ผิด → 403 · ปิด ENABLE_TEST_API → 404', async () => {
    expect(testApiGuard(req('/api/test/reset'), env)?.status).toBe(403);
    expect(testApiGuard(req('/api/test/reset', 'nope'), env)?.status).toBe(403);
    expect(testApiGuard(req('/api/test/reset', 'hw-test-key'), env)).toBeNull();
    expect(testApiGuard(req('/api/test/reset', 'hw-test-key'), { ...env, ENABLE_TEST_API: '0' })?.status).toBe(404);
    expect(testApiGuard(req('/api/test/reset', ''), { ENABLE_TEST_API: '1', TEST_KEY: '' })?.status).toBe(403);
    const s = new MemStore();
    s.add(['a.jpg'], false);
    expect((await handleTestReset(req('/api/test/reset'), { store: s, env })).status).toBe(403);
    expect((await handleTestDispatcher(req('/api/test/dispatcher', 'x', { paused: true }), { store: s, env })).status).toBe(403);
    expect(s.items).toHaveLength(1);
    expect(s.paused).toBe(false);
  });

  it('POST /api/test/dispatcher {"paused": true|false}', async () => {
    const s = new MemStore();
    let r = await handleTestDispatcher(req('/api/test/dispatcher', 'hw-test-key', { paused: true }), { store: s, env });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, paused: true });
    expect(s.paused).toBe(true);
    r = await handleTestDispatcher(req('/api/test/dispatcher', 'hw-test-key', { paused: false }), { store: s, env });
    expect(s.paused).toBe(false);
    r = await handleTestDispatcher(req('/api/test/dispatcher', 'hw-test-key', { paused: 'yes' }), { store: s, env });
    expect(r.status).toBe(400);
  });

  it('POST /api/test/reset ลบรายการ + ไฟล์ · paused=false · urgent_streak=0', async () => {
    const s = new MemStore();
    s.add(['a.jpg', 'b.jpg'], true);
    s.paused = true;
    s.streak = 3;
    const removed: string[] = [];
    const r = await handleTestReset(req('/api/test/reset', 'hw-test-key'), {
      store: s,
      env,
      unlink: async (p) => {
        removed.push(p);
      },
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, items: 2, files_deleted: 2 });
    expect(removed).toEqual(['/data/uploads/a.jpg', '/data/uploads/b.jpg']);
    expect([s.items.length, s.paused, s.streak]).toEqual([0, false, 0]);
  });

  it('batchDirOf ลบได้เฉพาะ <UPLOAD_DIR>/<batch_id> (ไม่ใช่ UPLOAD_DIR เอง · ไม่ออกนอก UPLOAD_DIR)', () => {
    const b = '0b6f7a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b';
    expect(batchDirOf(`/data/uploads/${b}/01_a.jpg`, '/data/uploads')).toBe(`/data/uploads/${b}`);
    expect(batchDirOf(`/data/uploads/${b}/01_a.jpg`, '/data/uploads/')).toBe(`/data/uploads/${b}`);
    expect(batchDirOf('/data/uploads/a.jpg', '/data/uploads')).toBeNull();
    expect(batchDirOf(`/data/uploads/x/${b}/01_a.jpg`, '/data/uploads')).toBeNull();
    expect(batchDirOf(`/data/uploads/not-a-uuid/01_a.jpg`, '/data/uploads')).toBeNull();
    expect(batchDirOf(`/etc/${b}/01_a.jpg`, '/data/uploads')).toBeNull();
    expect(batchDirOf(`/data/uploads/${b}/../../etc/passwd`, '/data/uploads')).toBeNull();
  });

  it('POST /api/test/reset ลบไฟล์และโฟลเดอร์ชุดใต้ UPLOAD_DIR จริง (B06: <UPLOAD_DIR>/<batch_id>/NN_ชื่อ) · ไฟล์อื่นคงอยู่', async () => {
    const root = mkdtempSync(join(tmpdir(), 'b07-up-'));
    try {
      const b1 = '11111111-2222-4333-8444-555555555555';
      const b2 = '66666666-7777-4888-9999-aaaaaaaaaaaa';
      const files = [join(root, b1, '01_a8_f8_s8.jpg'), join(root, b1, '02_poison.jpg'), join(root, b2, '01_fail2.png')];
      for (const f of files) {
        mkdirSync(join(f, '..'), { recursive: true });
        writeFileSync(f, JPG);
      }
      writeFileSync(join(root, 'keep.txt'), 'x'); // ไม่ใช่ไฟล์ของรายการ → ไม่ลบ
      const s = new MemStore();
      s.add(['a8_f8_s8.jpg', 'poison.jpg', 'fail2.png'], false);
      s.items.forEach((it, i) => (it.file_path = files[i]));
      const r = await handleTestReset(req('/api/test/reset', 'hw-test-key'), {
        store: s,
        env: { ...env, UPLOAD_DIR: root },
      });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ ok: true, items: 3, files_deleted: 3, dirs_deleted: 2 });
      expect(readdirSync(root)).toEqual(['keep.txt']);
      expect(files.some((f) => existsSync(f))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ================================================================= PostgreSQL จริง (ถ้าตั้ง TEST_DATABASE_URL)

const PG_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!PG_URL)('PostgreSQL จริง · pick_next + pgStore (TEST_DATABASE_URL)', () => {
  const SCHEMA = `b07_dispatcher_test_${process.pid}`;
  let pool: Db & { end(): Promise<void> };
  let store: DispatchStore;
  let userId: number;

  beforeAll(async () => {
    const pg = (await import('pg')).default;
    const admin = new pg.Pool({ connectionString: PG_URL, max: 1 });
    await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await admin.end();
    pool = new pg.Pool({ connectionString: PG_URL, max: 10, options: `-c search_path=${SCHEMA}` }) as never;
    const sql = readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8');
    await pool.query(sql);
    await pool.query(sql); // รันซ้ำได้
    const u = await pool.query<{ id: number }>(
      `INSERT INTO users (username, password_hash, role, unit) VALUES ('staff1', 'x', 'submitter', 'U1') RETURNING id`,
    );
    userId = u.rows[0].id;
    store = pgStore(pool);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.end();
  });

  async function submit(names: string[], urgent: boolean) {
    const b = await pool.query<{ id: string }>('INSERT INTO batches (user_id) VALUES ($1) RETURNING id', [userId]);
    for (const n of names) {
      await pool.query(
        `INSERT INTO items (batch_id, unit, urgent, item_name, file_path, file_bytes) VALUES ($1, 'U1', $2, $3, $4, 10)`,
        [b.rows[0].id, urgent, n, `/data/uploads/${n}`],
      );
    }
  }
  const rows = async () =>
    (
      await pool.query<{ item_name: string; urgent: boolean; seq: string; status: string; original_status: string; attempts: number; upstream: string; request_id: string; cola: number }>(
        'SELECT * FROM items ORDER BY seq NULLS LAST, recv_no',
      )
    ).rows;
  const reset = async () => {
    const r = await handleTestReset(new Request('http://web/api/test/reset', { method: 'POST', headers: { 'X-Test-Key': 'k' } }), {
      store,
      env: { ENABLE_TEST_API: '1', TEST_KEY: 'k' },
      unlink: async () => {},
    });
    expect(r.status).toBe(200);
  };
  const setPaused = async (paused: boolean) => {
    const r = await handleTestDispatcher(
      new Request('http://web/api/test/dispatcher', { method: 'POST', headers: { 'X-Test-Key': 'k' }, body: JSON.stringify({ paused }) }),
      { store, env: { ENABLE_TEST_API: '1', TEST_KEY: 'k' } },
    );
    expect(r.status).toBe(200);
  };

  it('TC-G4-1 (pick_next จริง · 8 worker)', async () => {
    await reset();
    await setPaused(true);
    await submit(range(1, 10, (i) => `a8_f8_s8_n${pad2(i)}.jpg`), false);
    await submit(range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`), true);
    await submit(range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`), true);
    const { d } = makeDispatcher(store, fakeUpstream());
    expect(await d.drain()).toBe(0);
    await setPaused(false);
    expect(await d.drain()).toBe(20);
    const r = await rows();
    expect(r.map((x) => Number(x.seq))).toEqual(range(1, 20, (i) => i).map(Number));
    expect(r.map((x) => (x.urgent ? 'U' : 'N')).join(' ')).toBe('U U U U N U U U U N U U N N N N N N N N');
    expect(r.filter((x) => x.urgent).map((x) => x.item_name)).toEqual([
      ...range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`),
      ...range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`),
    ]);
    expect(r.every((x) => x.status === 'OK' && x.original_status === 'OK' && x.attempts === 1)).toBe(true);
  });

  it('TC-G4-2 · reset แล้ว seq เริ่ม 1 · ด่วน 10 ภาพ seq 1–10', async () => {
    await reset();
    await setPaused(true);
    await submit(range(1, 5, (i) => `a8_f8_s8_ua${i}.jpg`), true);
    await submit(range(1, 5, (i) => `a8_f8_s8_ub${i}.jpg`), true);
    await setPaused(false);
    await makeDispatcher(store, fakeUpstream()).d.drain();
    const r = await rows();
    expect(r.map((x) => [Number(x.seq), x.urgent])).toEqual(range(1, 10, (i) => i).map((i) => [Number(i), true]));
  });

  it('TC-G4-3 · ปกติ 3 ภาพ seq 1–3 ตามลำดับไฟล์', async () => {
    await reset();
    await setPaused(true);
    await submit(range(1, 3, (i) => `a8_f8_s8_${i}.jpg`), false);
    await setPaused(false);
    await makeDispatcher(store, fakeUpstream()).d.drain();
    expect((await rows()).map((x) => [x.item_name, Number(x.seq)])).toEqual([
      ['a8_f8_s8_1.jpg', 1],
      ['a8_f8_s8_2.jpg', 2],
      ['a8_f8_s8_3.jpg', 3],
    ]);
  });

  it('TC-G5-1 · fail2 / poison / ปกติ + แถว attempts + X-Upstream แตก', async () => {
    await reset();
    await submit(['a8_f8_s8_fail2.jpg', 'a8_f8_s8_poison.jpg', 'a8_f8_s8.jpg', 'a9_f7_s5_split.jpg'], false);
    const up = fakeUpstream({
      override: (name) =>
        name.includes('split')
          ? new Response(JSON.stringify(mockBody(name)), { status: 200, headers: { 'X-Upstream': `${UP0}, ${UP1}` } })
          : undefined,
    });
    await makeDispatcher(store, up).d.drain();
    const r = Object.fromEntries((await rows()).map((x) => [x.item_name, x]));
    expect([r['a8_f8_s8_fail2.jpg'].status, r['a8_f8_s8_fail2.jpg'].attempts]).toEqual(['OK', 3]);
    expect([r['a8_f8_s8_poison.jpg'].status, r['a8_f8_s8_poison.jpg'].original_status, r['a8_f8_s8_poison.jpg'].attempts]).toEqual([
      'ERROR',
      'ERROR',
      3,
    ]);
    expect([r['a8_f8_s8.jpg'].status, r['a8_f8_s8.jpg'].attempts]).toEqual(['OK', 1]);
    expect(r['a8_f8_s8.jpg'].request_id).toMatch(/^[0-9a-f]{32}$/);
    expect([r['a9_f7_s5_split.jpg'].status, r['a9_f7_s5_split.jpg'].cola]).toEqual(['OK', 9]);
    const att = await pool.query<{ item_name: string; attempt_no: number; upstream: string; http_status: number | null; ok: boolean }>(
      `SELECT i.item_name, a.attempt_no, a.upstream, a.http_status, a.ok FROM attempts a JOIN items i ON i.id = a.item_id ORDER BY a.id`,
    );
    const of = (n: string) => att.rows.filter((a) => a.item_name === n).map((a) => [a.attempt_no, a.http_status, a.ok]);
    expect(of('a8_f8_s8_poison.jpg')).toEqual([
      [1, 500, false],
      [2, 500, false],
      [3, 500, false],
    ]);
    expect(of('a8_f8_s8_fail2.jpg')).toEqual([
      [1, 500, false],
      [2, 500, false],
      [3, 200, true],
    ]);
    expect(att.rows.filter((a) => a.item_name === 'a9_f7_s5_split.jpg').map((a) => [a.upstream, a.http_status, a.ok])).toEqual([
      [UP0, null, false],
      [UP1, 200, true],
    ]);
  });

  it('สแกนค้าง > 200 s → QUEUED คง seq · attempts · reset ลบทุกตาราง คงบัญชี', async () => {
    await reset();
    await submit(['old.jpg', 'new.jpg'], false);
    await pool.query(
      `UPDATE items SET status = 'PROCESSING', seq = 5, attempts = 2,
         picked_at = now() - CASE WHEN item_name = 'old.jpg' THEN interval '201 seconds' ELSE interval '150 seconds' END`,
    );
    expect(await store.requeueStale(STALE_AFTER_SEC)).toBe(1);
    const r = Object.fromEntries((await rows()).map((x) => [x.item_name, x]));
    expect([r['old.jpg'].status, Number(r['old.jpg'].seq), r['old.jpg'].attempts]).toEqual(['QUEUED', 5, 2]);
    expect(r['new.jpg'].status).toBe('PROCESSING');

    await pool.query(`UPDATE dispatch_state SET paused = true, urgent_streak = 3 WHERE id = 1`);
    const files = await store.reset();
    expect(files.sort()).toEqual(['/data/uploads/new.jpg', '/data/uploads/old.jpg']);
    const counts = await pool.query<{ i: string; a: string; o: string; b: string; u: string }>(
      `SELECT (SELECT count(*) FROM items) i, (SELECT count(*) FROM attempts) a, (SELECT count(*) FROM overrides) o,
              (SELECT count(*) FROM batches) b, (SELECT count(*) FROM users) u`,
    );
    expect(counts.rows[0]).toEqual({ i: '0', a: '0', o: '0', b: '0', u: '1' });
    const st = await pool.query('SELECT paused, urgent_streak FROM dispatch_state WHERE id = 1');
    expect(st.rows[0]).toEqual({ paused: false, urgent_streak: 0 });
  });

  const itemId = async () => (await pool.query<{ id: string }>('SELECT id FROM items ORDER BY recv_no LIMIT 1')).rows[0].id;
  const outcome = {
    ok: true,
    httpStatus: 200,
    elapsedMs: 12.6,
    requestId: 'r1',
    upstreamHeader: `${UP0}, ${UP1}`,
    raw: null,
    error: null,
    startedAt: new Date(),
  };

  it('pgStore.recordAttempts คงลำดับ · เรียกซ้ำไม่เพิ่มแถว · recordLostAttempts เติมเฉพาะครั้งที่ขาด · ลบแล้ว → false / null', async () => {
    await reset();
    await submit(['a.jpg'], false);
    const id = await itemId();
    const rows2 = attemptRows(id, 2, outcome);
    expect(await store.recordAttempts(rows2)).toBe(true);
    expect(await store.recordAttempts(rows2)).toBe(true); // ลองเขียนใหม่หลัง commit ที่ client ไม่รู้ผล
    expect(await store.recordLostAttempts(id, 3, LOST_ATTEMPT_ERROR)).toBe(2); // ครั้งที่ 1 และ 3 ไม่มีแถว
    expect(await store.recordLostAttempts(id, 3, LOST_ATTEMPT_ERROR)).toBe(0);
    const att = await pool.query(
      'SELECT attempt_no, upstream, request_id, http_status, latency_ms, ok, error FROM attempts ORDER BY attempt_no, id',
    );
    const lost = { upstream: null, request_id: null, http_status: null, latency_ms: null, ok: false, error: LOST_ATTEMPT_ERROR };
    expect(att.rows).toEqual([
      { attempt_no: 1, ...lost },
      { attempt_no: 2, upstream: UP0, request_id: 'r1', http_status: null, latency_ms: null, ok: false, error: 'nginx: upstream failed, tried next upstream' },
      { attempt_no: 2, upstream: UP1, request_id: 'r1', http_status: 200, latency_ms: 13, ok: true, error: null },
      { attempt_no: 3, ...lost },
    ]);
    await pool.query('DELETE FROM items');
    expect(await store.recordAttempts(attemptRows(id, 3, outcome))).toBe(false);
    expect(await store.recordLostAttempts(id, 1, LOST_ATTEMPT_ERROR)).toBeNull();
  });

  it('reset ลบรายการพร้อมกับ INSERT attempts (FK violation จริง) → recordAttempts คืน false', async () => {
    await reset();
    await submit(['a.jpg'], false);
    const id = await itemId();
    const client = await (pool as unknown as { connect(): Promise<Db & { release(): void }> }).connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM items WHERE id = $1', [id]); // ยังไม่ commit: INSERT ต้องรอ lock ของ FK
      const pending = store.recordAttempts(attemptRows(id, 1, outcome));
      await new Promise((r) => setTimeout(r, 150));
      await client.query('COMMIT');
      expect(await pending).toBe(false);
    } finally {
      client.release();
    }
    expect((await pool.query('SELECT count(*)::int AS n FROM attempts')).rows[0]).toEqual({ n: 0 });
  });

  it('INSERT attempts commit แล้วแต่ client ได้ error (ไม่รู้ผล) → ลองใหม่ไม่เกิดแถวซ้ำ · fail2 จบ OK พร้อมแถว 1..3', async () => {
    await reset();
    await submit(['a8_f8_s8_fail2.jpg'], false);
    let n = 0;
    const flaky: Db = {
      query: async (sql, values) => {
        if (sql.includes('INSERT INTO attempts') && n++ % 2 === 0) {
          await pool.query(sql, values);
          throw new Error('Connection terminated unexpectedly');
        }
        return pool.query(sql, values);
      },
    };
    const { d, sleeps } = makeDispatcher(pgStore(flaky), fakeUpstream());
    expect(await d.drain()).toBe(1);
    expect(sleeps).toEqual([DB_WRITE_RETRY_MS, RETRY_BACKOFF_MS, DB_WRITE_RETRY_MS, 2 * RETRY_BACKOFF_MS, DB_WRITE_RETRY_MS]);
    const r = await rows();
    expect([r[0].status, r[0].attempts]).toEqual(['OK', 3]);
    const att = await pool.query<{ attempt_no: number; http_status: number; ok: boolean }>(
      'SELECT attempt_no, http_status, ok FROM attempts ORDER BY id',
    );
    expect(att.rows.map((a) => [a.attempt_no, a.http_status, a.ok])).toEqual([
      [1, 500, false],
      [2, 500, false],
      [3, 200, true],
    ]);
  });
});
