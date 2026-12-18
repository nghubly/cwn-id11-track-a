// CoolerCheck · Dispatcher (G4 · G5) + Test API
// อ้างอิง DESIGN 3 (sequence) · 5 (API contract) · 6.3 (pick_next) · 6.4 (ลองซ้ำ) · 6.5 (attempts) · 7 ส่วนที่ 3
//
// - worker DISPATCH_CONCURRENCY ตัว แต่ละตัวเรียก `SELECT … FROM pick_next(MAX_URGENT_STREAK)` (1 round trip)
// - ส่ง POST {AI_BASE_URL}/v1/detect นอกธุรกรรม · abort ที่ 60,001 ms · ลองซ้ำในตัวเองรวม ≤ 3 ครั้ง (X-Attempt)
// - บันทึก attempts ทุกครั้ง · X-Upstream 'a, b' → แถว a (http_status NULL · ok=false) + แถว b ตามคำตอบจริง
//   เขียน attempts ให้สำเร็จก่อนลองครั้งถัดไปหรือจบรายการ: ล้มเหลวลองเขียนใหม่ · ยังล้มเหลว → throw (รายการคง PROCESSING)
//   รายการถูก reset ลบระหว่างส่ง → 'GONE' (ไม่ใช่ error) · รายการที่ตัวสแกนตั้งกลับ → เติมแถวของครั้งที่ส่งแล้วแต่ไม่มีแถว
// - request_id / upstream อ่านจาก header ของ NGINX เท่านั้น ไม่สร้างเอง
// - คิดสถานะด้วย countAnswer + statusOf จาก lib/rules.ts (โค้ดชุดเดียวทั้ง 2 โหมด)
// - สแกน PROCESSING ที่ picked_at เก่ากว่า 200 s → QUEUED (คง seq · attempts) ตอนเริ่มและทุก 30 s
// - POST /api/test/reset · POST /api/test/dispatcher ตรวจ ENABLE_TEST_API=1 + X-Test-Key
//
// การเริ่ม: instrumentation.ts ของ Next.js เรียก startDispatcher() (กันซ้ำด้วย globalThis · ครั้งเดียวต่อ process)

import { timingSafeEqual } from 'node:crypto';
import { readFile, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  ATTEMPT_ABORT_MS,
  ATTEMPT_TIMEOUT_MS,
  IMAGE_MIME,
  MAX_ATTEMPTS,
  MAX_URGENT_STREAK,
  RETRY_BACKOFF_MS,
  countAnswer,
  detectImageKind,
  isAttemptOk,
  isDetectRaw,
  statusOf,
  type Answer,
  type DetectRaw,
  type FinalStatus,
  type Status,
} from './rules';

// ---------- ค่าคงที่ของ Dispatcher (ค่ากติกา G4 G5 มาจาก lib/rules.ts) ----------

export const DEFAULT_CONCURRENCY = 8;
/** pick_next คืนว่าง (หยุดอยู่ หรือคิวว่าง) → รอเท่านี้ก่อนลองใหม่ */
export const IDLE_WAIT_MS = 200;
/** DB ผิดพลาดใน worker → รอเท่านี้ก่อนลองใหม่ */
export const ERROR_WAIT_MS = 1_000;
/** PROCESSING ที่ picked_at เก่ากว่านี้ (วินาที) ถือว่าค้าง: 3 × 60 s + ช่วงรอ < 200 s */
export const STALE_AFTER_SEC = 200;
/** รอบของตัวสแกน PROCESSING ค้าง */
export const STALE_SCAN_EVERY_MS = 30_000;
/** สแกนครั้งแรกตอนเริ่มล้มเหลว (เช่น migration ยังไม่เสร็จ) → ลองใหม่เร็วกว่ารอบปกติ */
export const STALE_SCAN_RETRY_MS = 2_000;
/** การเขียน DB แต่ละคำสั่งใน processItem (attempts · items) ลองรวมเท่านี้ก่อน throw */
export const DB_WRITE_TRIES = 3;
/**
 * รอก่อนลองเขียนใหม่ = DB_WRITE_RETRY_MS × ครั้งที่ล้มเหลว (0.5 s + 1 s ต่อคำสั่ง)
 * กรณีแย่สุด 8 คำสั่ง × 1.5 s + ส่ง 3 × 60 s + รอ 1.5 s ≈ 194 s < STALE_AFTER_SEC จึงไม่ถูกตัวสแกนแย่งไป
 */
export const DB_WRITE_RETRY_MS = 500;
/** error ของแถวที่เติมให้ครั้งที่ส่งไปแล้วแต่ไม่มีผลบันทึก (process ล้ม หรือเขียน attempts ไม่สำเร็จ) */
export const LOST_ATTEMPT_ERROR = 'attempt outcome not recorded (dispatcher stopped or DB write failed)';
const PG_FOREIGN_KEY_VIOLATION = '23503';

// ---------- ชนิดข้อมูล ----------

/** อินเทอร์เฟซขั้นต่ำของ pg.Pool / pg.Client */
export interface Db {
  query<T = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

/** แถวที่ pick_next คืน (เฉพาะคอลัมน์ที่ Dispatcher ใช้) */
export interface PickedItem {
  id: string;
  item_name: string;
  file_path: string;
  urgent: boolean;
  seq: string | number | null;
  attempts: number;
}

/** 1 แถวของตาราง attempts */
export interface AttemptRow {
  itemId: string;
  attemptNo: number;
  upstream: string | null;
  requestId: string | null;
  httpStatus: number | null;
  latencyMs: number | null;
  ok: boolean;
  error: string | null;
  startedAt: Date;
}

/** ผลของการส่ง 1 ครั้ง */
export interface AttemptOutcome {
  ok: boolean;
  httpStatus: number | null;
  /** เวลาตั้งแต่เริ่มส่งจนได้คำตอบครบ (ms ไม่ปัด) */
  elapsedMs: number;
  /** ค่า X-Request-Id ตามที่ NGINX ส่งมา */
  requestId: string | null;
  /** ค่า X-Upstream ตามที่ NGINX ส่งมา (อาจเป็น 'a, b') */
  upstreamHeader: string | null;
  raw: DetectRaw | null;
  error: string | null;
  startedAt: Date;
}

export interface FinishOk {
  status: Status;
  answer: Answer;
  raw: DetectRaw;
  upstream: string | null;
  requestId: string | null;
}

export interface FinishError {
  upstream: string | null;
  requestId: string | null;
  error: string;
}

/** ทุกการอ่าน/เขียนฐานข้อมูลของ Dispatcher และ Test API (pgStore = ของจริง · unit test ใช้ store ในหน่วยความจำ) */
export interface DispatchStore {
  /** `SELECT … FROM pick_next($1)` · null เมื่อหยุดอยู่หรือคิวว่าง */
  pickNext(maxStreak: number): Promise<PickedItem | null>;
  /** items.attempts = attemptNo ก่อนส่ง · false เมื่อรายการหายไปแล้ว (reset) หรือไม่ใช่ PROCESSING */
  beginAttempt(itemId: string, attemptNo: number): Promise<boolean>;
  /**
   * INSERT แถว attempts ของการส่ง 1 ครั้งในคำสั่งเดียว (ทุกแถวเป็น item และ attempt_no เดียวกัน · คงลำดับ)
   * true = บันทึกแล้ว (มีแถวของ attempt_no นี้อยู่แล้วก็ true ไม่ซ้ำ จึงลองเขียนใหม่ได้)
   * false = รายการถูกลบไปแล้ว (reset) · error อื่น → throw
   */
  recordAttempts(rows: AttemptRow[]): Promise<boolean>;
  /**
   * ครั้งที่ 1..upTo ที่ไม่มีแถว attempts เลย → เติม 1 แถว (upstream · http_status NULL · ok=false · error)
   * คืนจำนวนแถวที่เติม · null = รายการถูกลบไปแล้ว (reset)
   */
  recordLostAttempts(itemId: string, upTo: number, error: string): Promise<number | null>;
  finishOk(itemId: string, r: FinishOk): Promise<void>;
  finishError(itemId: string, r: FinishError): Promise<void>;
  /** PROCESSING ที่ picked_at เก่ากว่า olderThanSec → QUEUED (คง seq · attempts) · คืนจำนวนแถว */
  requeueStale(olderThanSec: number): Promise<number>;
  setPaused(paused: boolean): Promise<void>;
  /** ลบ items · attempts · overrides · batches · paused=false · urgent_streak=0 · คืน file_path ที่ต้องลบ */
  reset(): Promise<string[]>;
}

export interface DispatcherConfig {
  concurrency: number;
  baseUrl: string;
  apiKey: string;
  maxStreak: number;
  /** X-Model (ไม่ตั้ง = ไม่ส่ง header · upstream ใช้ trained) */
  model: string | null;
  idleMs: number;
  errorWaitMs: number;
  staleAfterSec: number;
  scanEveryMs: number;
}

export interface DispatcherDeps {
  store: DispatchStore;
  fetch: typeof fetch;
  readImage: (path: string) => Promise<Uint8Array>;
  /** นาฬิกา monotonic (ms) สำหรับวัดเวลาตอบ */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (msg: string, err?: unknown) => void;
}

// ---------- ฟังก์ชันช่วย ----------

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const defaultLog = (msg: string, err?: unknown) =>
  err === undefined ? console.log(`[dispatcher] ${msg}`) : console.error(`[dispatcher] ${msg}`, err);

function toInt(v: string | undefined, dflt: number): number {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : dflt;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): DispatcherConfig {
  return {
    concurrency: toInt(env.DISPATCH_CONCURRENCY, DEFAULT_CONCURRENCY),
    baseUrl: (env.AI_BASE_URL || 'http://nginx:8080').replace(/\/+$/, ''),
    apiKey: env.AI_API_KEY ?? '',
    maxStreak: MAX_URGENT_STREAK,
    model: env.AI_MODEL?.trim() || null,
    idleMs: IDLE_WAIT_MS,
    errorWaitMs: ERROR_WAIT_MS,
    staleAfterSec: STALE_AFTER_SEC,
    scanEveryMs: STALE_SCAN_EVERY_MS,
  };
}

/**
 * แตกค่า X-Upstream ของ NGINX ($upstream_addr) เป็นรายการ upstream ตามลำดับที่ลอง
 * 'a, b' = ลอง a ไม่สำเร็จแล้วไป b · ' : ' คั่นกลุ่มเมื่อมี internal redirect
 */
export function splitUpstream(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(/\s*,\s*|\s+:\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** แปลงผลการส่ง 1 ครั้งเป็นแถว attempts: ตัวก่อนหน้าใน X-Upstream = ok=false · http_status NULL · ตัวสุดท้าย = ตามคำตอบจริง */
export function attemptRows(itemId: string, attemptNo: number, o: AttemptOutcome): AttemptRow[] {
  const ups = splitUpstream(o.upstreamHeader);
  const base = { itemId, attemptNo, requestId: o.requestId, startedAt: o.startedAt };
  const answered: AttemptRow = {
    ...base,
    upstream: ups.length ? ups[ups.length - 1] : null,
    httpStatus: o.httpStatus,
    latencyMs: Math.round(o.elapsedMs),
    ok: o.ok,
    error: o.error,
  };
  const failedHops: AttemptRow[] = ups.slice(0, -1).map((u) => ({
    ...base,
    upstream: u,
    httpStatus: null,
    latencyMs: null,
    ok: false,
    error: 'nginx: upstream failed, tried next upstream',
  }));
  return [...failedHops, answered];
}

/** ตรวจว่าแถวทั้งหมดเป็นการส่งครั้งเดียวกันของรายการเดียวกัน */
export function attemptKey(rows: readonly AttemptRow[]): { itemId: string; attemptNo: number } {
  if (!rows.length) throw new Error('recordAttempts: no rows');
  const { itemId, attemptNo } = rows[0];
  if (rows.some((r) => r.itemId !== itemId || r.attemptNo !== attemptNo)) {
    throw new Error('recordAttempts: rows must share item_id and attempt_no');
  }
  return { itemId, attemptNo };
}

/** การเขียน DB ใน processItem ล้มเหลวครบ DB_WRITE_TRIES ครั้ง (รายการคง PROCESSING · ยังไม่จบ) */
export class DispatchWriteError extends Error {
  constructor(
    readonly what: string,
    readonly tries: number,
    cause: unknown,
  ) {
    super(`${what} failed after ${tries} tries: ${errMessage(cause)}`, { cause });
    this.name = 'DispatchWriteError';
  }
}

function isForeignKeyViolation(e: unknown): boolean {
  return (e as { code?: unknown } | null)?.code === PG_FOREIGN_KEY_VIOLATION;
}

function errMessage(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: unknown }).cause;
    const c = cause instanceof Error ? `: ${cause.message}` : '';
    return `${e.name}: ${e.message}${c}`;
  }
  return String(e);
}

function contentTypeOf(body: Uint8Array): string {
  const kind = detectImageKind(body);
  return kind ? IMAGE_MIME[kind] : 'image/jpeg';
}

/**
 * ส่ง POST /v1/detect 1 ครั้ง (G5 · DESIGN 5.1)
 * ไม่สำเร็จเมื่อ: HTTP ≠ 200 · เกิน 60 s จนได้คำตอบครบ (abort ที่ 60,001 ms) · เชื่อมต่อไม่ได้ · JSON ไม่ตรง schema
 */
export async function sendAttempt(
  item: Pick<PickedItem, 'item_name'>,
  body: Uint8Array,
  attemptNo: number,
  cfg: Pick<DispatcherConfig, 'baseUrl' | 'apiKey' | 'model'>,
  deps: Pick<DispatcherDeps, 'fetch' | 'now'>,
): Promise<AttemptOutcome> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.apiKey}`,
    'Content-Type': contentTypeOf(body),
    'X-Item-Name': encodeURIComponent(item.item_name),
    'X-Attempt': String(attemptNo),
  };
  if (cfg.model) headers['X-Model'] = cfg.model;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ATTEMPT_ABORT_MS);
  const startedAt = new Date();
  const t0 = deps.now();
  let httpStatus: number | null = null;
  let requestId: string | null = null;
  let upstreamHeader: string | null = null;
  try {
    const res = await deps.fetch(`${cfg.baseUrl}/v1/detect`, {
      method: 'POST',
      headers,
      body: body as BodyInit,
      signal: ctrl.signal,
    });
    httpStatus = res.status;
    requestId = res.headers.get('x-request-id');
    upstreamHeader = res.headers.get('x-upstream');
    const text = await res.text(); // นับเวลาจนได้คำตอบครบ
    const elapsedMs = deps.now() - t0;
    const out = { httpStatus, elapsedMs, requestId, upstreamHeader, startedAt };
    if (!isAttemptOk(httpStatus, elapsedMs)) {
      const error = httpStatus !== 200 ? `HTTP ${httpStatus}` : `timeout: ${elapsedMs} ms > ${ATTEMPT_TIMEOUT_MS} ms`;
      return { ...out, ok: false, raw: null, error };
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ...out, ok: false, raw: null, error: 'invalid JSON' };
    }
    if (!isDetectRaw(json)) return { ...out, ok: false, raw: null, error: 'JSON does not match schema' };
    return { ...out, ok: true, raw: json, error: null };
  } catch (e) {
    const elapsedMs = deps.now() - t0;
    const error = ctrl.signal.aborted ? `timeout: aborted at ${ATTEMPT_ABORT_MS} ms` : `fetch failed: ${errMessage(e)}`;
    return { ok: false, httpStatus, elapsedMs, requestId, upstreamHeader, raw: null, error, startedAt };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Postgres store ----------

export const SQL = {
  pickNext: 'SELECT id, item_name, file_path, urgent, seq, attempts FROM pick_next($1)',
  beginAttempt: `UPDATE items SET attempts = $2 WHERE id = $1 AND status = 'PROCESSING'`,
  // $1 item · $2 attempt_no · VALUES = (ord, upstream, request_id, http_status, latency_ms, ok, error, started_at)
  // found=false → รายการถูกลบ · มีแถวของ attempt_no นี้อยู่แล้ว → ไม่ INSERT ซ้ำ (ลองเขียนใหม่หลัง commit ที่ไม่รู้ผลได้)
  recordAttempts: (tuples: string) => `WITH it AS (SELECT id FROM items WHERE id = $1::uuid),
       ins AS (
         INSERT INTO attempts (item_id, attempt_no, upstream, request_id, http_status, latency_ms, ok, error, started_at)
         SELECT it.id, $2::int, v.upstream, v.request_id, v.http_status, v.latency_ms, v.ok, v.error, v.started_at
           FROM it CROSS JOIN (VALUES ${tuples})
                AS v(ord, upstream, request_id, http_status, latency_ms, ok, error, started_at)
          WHERE NOT EXISTS (SELECT 1 FROM attempts a WHERE a.item_id = it.id AND a.attempt_no = $2::int)
          ORDER BY v.ord
         RETURNING 1)
     SELECT EXISTS (SELECT 1 FROM it) AS found, (SELECT count(*) FROM ins)::int AS inserted`,
  // ครั้งที่ 1..$2 ที่ไม่มีแถวเลย → เติม 1 แถว (upstream · request_id · http_status · latency_ms = NULL)
  recordLostAttempts: `WITH it AS (SELECT id FROM items WHERE id = $1::uuid),
       ins AS (
         INSERT INTO attempts (item_id, attempt_no, ok, error)
         SELECT it.id, n, false, $3::text
           FROM it CROSS JOIN generate_series(1, $2::int) AS n
          WHERE NOT EXISTS (SELECT 1 FROM attempts a WHERE a.item_id = it.id AND a.attempt_no = n)
          ORDER BY n
         RETURNING 1)
     SELECT EXISTS (SELECT 1 FROM it) AS found, (SELECT count(*) FROM ins)::int AS inserted`,
  finishOk: `UPDATE items
       SET status = $2, original_status = $2, cola = $3, fanta = $4, sprite = $5, raw = $6::jsonb,
           upstream = $7, request_id = $8, error = NULL, finished_at = now()
     WHERE id = $1 AND status = 'PROCESSING'`,
  finishError: `UPDATE items
       SET status = 'ERROR', original_status = 'ERROR', upstream = $2, request_id = $3, error = $4,
           finished_at = now()
     WHERE id = $1 AND status = 'PROCESSING'`,
  requeueStale: `UPDATE items SET status = 'QUEUED'
     WHERE status = 'PROCESSING' AND picked_at < now() - make_interval(secs => $1)`,
  setPaused: `INSERT INTO dispatch_state (id, paused, urgent_streak) VALUES (1, $1, 0)
     ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused`,
  // ธุรกรรมเดียว (1 คำสั่ง) · cascade ของ FK ทำงานท้ายคำสั่งและพบว่าแถวถูกลบไปแล้ว
  reset: `WITH gone AS (DELETE FROM items RETURNING file_path),
       del_overrides AS (DELETE FROM overrides),
       del_attempts AS (DELETE FROM attempts),
       del_batches AS (DELETE FROM batches),
       st AS (UPDATE dispatch_state SET paused = false, urgent_streak = 0 WHERE id = 1)
     SELECT file_path FROM gone`,
} as const;

export function pgStore(db: Db): DispatchStore {
  return {
    async pickNext(maxStreak) {
      const r = await db.query<PickedItem>(SQL.pickNext, [maxStreak]);
      return r.rows[0] ?? null;
    },
    async beginAttempt(itemId, attemptNo) {
      const r = await db.query(SQL.beginAttempt, [itemId, attemptNo]);
      return (r.rowCount ?? 0) > 0;
    },
    async recordAttempts(rows) {
      const { itemId, attemptNo } = attemptKey(rows);
      const values: unknown[] = [itemId, attemptNo];
      const tuples = rows.map((a, i) => {
        values.push(a.upstream, a.requestId, a.httpStatus, a.latencyMs, a.ok, a.error, a.startedAt);
        const b = 2 + i * 7;
        return `(${i}, $${b + 1}::text, $${b + 2}::text, $${b + 3}::int, $${b + 4}::int, $${b + 5}::boolean, $${b + 6}::text, $${b + 7}::timestamptz)`;
      });
      try {
        const r = await db.query<{ found: boolean }>(SQL.recordAttempts(tuples.join(', ')), values);
        return r.rows[0]?.found === true;
      } catch (e) {
        if (isForeignKeyViolation(e)) return false; // reset ลบรายการพร้อมกับคำสั่งนี้
        throw e;
      }
    },
    async recordLostAttempts(itemId, upTo, error) {
      try {
        const r = await db.query<{ found: boolean; inserted: number }>(SQL.recordLostAttempts, [itemId, upTo, error]);
        const row = r.rows[0];
        return row?.found ? Number(row.inserted) : null;
      } catch (e) {
        if (isForeignKeyViolation(e)) return null;
        throw e;
      }
    },
    async finishOk(itemId, r) {
      await db.query(SQL.finishOk, [
        itemId,
        r.status,
        r.answer.cola,
        r.answer.fanta,
        r.answer.sprite,
        JSON.stringify(r.raw),
        r.upstream,
        r.requestId,
      ]);
    },
    async finishError(itemId, r) {
      await db.query(SQL.finishError, [itemId, r.upstream, r.requestId, r.error]);
    },
    async requeueStale(olderThanSec) {
      const r = await db.query(SQL.requeueStale, [olderThanSec]);
      return r.rowCount ?? 0;
    },
    async setPaused(paused) {
      await db.query(SQL.setPaused, [paused]);
    },
    async reset() {
      const r = await db.query<{ file_path: string | null }>(SQL.reset);
      return r.rows.map((x) => x.file_path).filter((p): p is string => !!p);
    },
  };
}

// ---------- Dispatcher ----------

export type ItemResult = FinalStatus | 'GONE';

export class Dispatcher {
  readonly cfg: DispatcherConfig;
  readonly deps: DispatcherDeps;
  private stopped = true;
  private workers: Promise<void>[] = [];
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeups = new Set<() => void>();

  constructor(cfg: Partial<DispatcherConfig> & { store: DispatchStore }, deps: Partial<Omit<DispatcherDeps, 'store'>> = {}) {
    const { store, ...rest } = cfg;
    this.cfg = { ...configFromEnv(), ...rest };
    this.deps = {
      store,
      fetch: deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)),
      readImage: deps.readImage ?? ((p) => readFile(p)),
      now: deps.now ?? (() => performance.now()),
      sleep: deps.sleep ?? realSleep,
      log: deps.log ?? defaultLog,
    };
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** เริ่ม worker DISPATCH_CONCURRENCY ตัว + ตัวสแกน PROCESSING ค้าง (สแกนทันที แล้วทุก 30 s) */
  start(): this {
    if (!this.stopped) return this;
    this.stopped = false;
    void this.scan();
    for (let i = 0; i < this.cfg.concurrency; i++) this.workers.push(this.workerLoop(i));
    this.deps.log(`started ${this.cfg.concurrency} workers · ${this.cfg.baseUrl} · max streak ${this.cfg.maxStreak}`);
    return this;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = null;
    for (const w of this.wakeups) w();
    await Promise.allSettled(this.workers);
    this.workers = [];
  }

  /** สแกน PROCESSING ค้าง 1 รอบ แล้วตั้งรอบถัดไป */
  async scan(): Promise<number> {
    let next = this.cfg.scanEveryMs;
    let n = 0;
    try {
      n = await this.deps.store.requeueStale(this.cfg.staleAfterSec);
      if (n > 0) this.deps.log(`requeued ${n} stale PROCESSING item(s)`);
    } catch (e) {
      this.deps.log('stale scan failed', e);
      next = Math.min(next, STALE_SCAN_RETRY_MS);
    }
    if (!this.stopped) {
      this.scanTimer = setTimeout(() => void this.scan(), next);
      this.scanTimer.unref?.();
    }
    return n;
  }

  /** รอแบบปลุกได้ตอน stop() */
  private async pause(ms: number): Promise<void> {
    let wake!: () => void;
    const woken = new Promise<void>((r) => (wake = r));
    this.wakeups.add(wake);
    try {
      await Promise.race([this.deps.sleep(ms), woken]);
    } finally {
      this.wakeups.delete(wake);
    }
  }

  private async workerLoop(n: number): Promise<void> {
    while (!this.stopped) {
      let item: PickedItem | null;
      try {
        item = await this.deps.store.pickNext(this.cfg.maxStreak);
      } catch (e) {
        this.deps.log(`worker ${n}: pick_next failed`, e);
        await this.pause(this.cfg.errorWaitMs);
        continue;
      }
      if (!item) {
        await this.pause(this.cfg.idleMs);
        continue;
      }
      try {
        await this.processItem(item);
      } catch (e) {
        // เขียน DB ไม่สำเร็จครบ DB_WRITE_TRIES (DispatchWriteError): รายการคง PROCESSING ไม่จบโดยไม่มีแถว attempts
        // → ตัวสแกนตั้งกลับเป็น QUEUED หลัง 200 s · ผู้หยิบรอบถัดไปเติมแถวของครั้งที่หายไปแล้วส่งต่อ (รวม ≤ 3 ครั้ง)
        this.deps.log(`worker ${n}: item ${item.id} failed`, e);
        await this.pause(this.cfg.errorWaitMs);
      }
    }
  }

  /** หยิบและประมวลผลจนคิวว่าง (ใช้ในการทดสอบ) · คืนจำนวนรายการที่ทำ */
  async drain(): Promise<number> {
    let done = 0;
    const worker = async () => {
      for (;;) {
        const item = await this.deps.store.pickNext(this.cfg.maxStreak);
        if (!item) return;
        await this.processItem(item);
        done++;
      }
    };
    await Promise.all(Array.from({ length: this.cfg.concurrency }, worker));
    return done;
  }

  /**
   * เขียน DB 1 คำสั่งของ processItem · ล้มเหลวลองใหม่รวม DB_WRITE_TRIES ครั้ง (รอ DB_WRITE_RETRY_MS × ครั้ง)
   * ยังล้มเหลว → throw DispatchWriteError ให้ worker (รายการคง PROCESSING · ไม่ลองครั้งถัดไป · ไม่จบรายการ)
   */
  private async write<T>(what: string, fn: () => Promise<T>): Promise<T> {
    for (let tryNo = 1; ; tryNo++) {
      try {
        return await fn();
      } catch (e) {
        if (tryNo >= DB_WRITE_TRIES) throw new DispatchWriteError(what, tryNo, e);
        this.deps.log(`${what} failed (try ${tryNo}/${DB_WRITE_TRIES}) · retrying`, e);
        await this.pause(DB_WRITE_RETRY_MS * tryNo);
      }
    }
  }

  /**
   * G5 · ลองซ้ำภายใน worker เดิม (คง PROCESSING ไม่กลับเข้าคิว จึงไม่กระทบ seq และ G4)
   * นับต่อจาก items.attempts (กรณีตัวสแกนตั้งกลับเป็น QUEUED) เพื่อให้ส่งรวมไม่เกิน 3 ครั้ง
   * แถว attempts ของแต่ละครั้งต้องเขียนสำเร็จก่อนลองครั้งถัดไปหรือจบรายการ (finishOk / finishError)
   * รายการถูกลบระหว่างทำ (POST /api/test/reset) → 'GONE' ไม่ throw
   */
  async processItem(item: PickedItem): Promise<ItemResult> {
    const { store } = this.deps;
    const sent = item.attempts ?? 0;
    if (sent > 0) {
      // ตัวสแกนตั้งกลับมา: ครั้งที่ 1..sent ที่ส่งไปแล้วแต่ไม่มีแถว (process ล้ม / เขียน attempts ไม่สำเร็จ) → เติมแถวก่อน
      const added = await this.write(`record lost attempts 1..${sent} of item ${item.id}`, () =>
        store.recordLostAttempts(item.id, sent, LOST_ATTEMPT_ERROR),
      );
      if (added === null) return this.gone(item, 'before resend');
      if (added > 0) this.deps.log(`item ${item.id}: recorded ${added} lost attempt(s) without outcome`);
    }

    let body: Uint8Array | null = null;
    let bodyError: string | null = null;
    try {
      body = await this.deps.readImage(item.file_path);
    } catch (e) {
      bodyError = `read image failed: ${errMessage(e)}`;
    }

    let last: AttemptOutcome | null = null;
    for (let attempt = sent + 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const begun = await this.write(`begin attempt ${attempt} of item ${item.id}`, () => store.beginAttempt(item.id, attempt));
      if (!begun) return this.gone(item, `before attempt ${attempt}`);
      const out: AttemptOutcome = body
        ? await sendAttempt(item, body, attempt, this.cfg, this.deps)
        : {
            ok: false,
            httpStatus: null,
            elapsedMs: 0,
            requestId: null,
            upstreamHeader: null,
            raw: null,
            error: bodyError,
            startedAt: new Date(),
          };
      // บันทึกแถว attempts ให้สำเร็จก่อนลองครั้งถัดไปหรือจบรายการ (error → write() ลองใหม่ แล้ว throw)
      const rows = attemptRows(item.id, attempt, out);
      const recorded = await this.write(`record attempt ${attempt} of item ${item.id}`, () => store.recordAttempts(rows));
      if (!recorded) return this.gone(item, `during attempt ${attempt}`);
      if (out.ok && out.raw) {
        const raw = out.raw;
        const answer = countAnswer(raw);
        const status = statusOf(answer);
        await this.write(`finish item ${item.id} as ${status}`, () =>
          store.finishOk(item.id, { status, answer, raw, upstream: out.upstreamHeader, requestId: out.requestId }),
        );
        return status;
      }
      last = out;
      if (attempt < MAX_ATTEMPTS) await this.deps.sleep(RETRY_BACKOFF_MS * attempt);
    }
    const final: FinishError = {
      upstream: last?.upstreamHeader ?? null,
      requestId: last?.requestId ?? null,
      error: last?.error ?? `no attempts left (attempts=${sent})`,
    };
    await this.write(`finish item ${item.id} as ERROR`, () => store.finishError(item.id, final));
    return 'ERROR';
  }

  /** รายการถูกลบระหว่างทำ (POST /api/test/reset) · ไม่ใช่ error · ไม่บันทึกและไม่ส่งต่อ */
  private gone(item: PickedItem, when: string): 'GONE' {
    this.deps.log(`item ${item.id} removed (reset) ${when} · dropped`);
    return 'GONE';
  }
}

// ---------- ค่าเริ่มต้นของ process (pg Pool · singleton) ----------

type Globals = typeof globalThis & {
  __coolercheckDispatcher?: Dispatcher;
  __coolercheckDispatchDb?: Promise<Db>;
};
const G = globalThis as Globals;

/** pg Pool จาก DATABASE_URL (สร้างครั้งเดียวต่อ process) */
export function defaultDb(): Promise<Db> {
  G.__coolercheckDispatchDb ??= import('pg').then((m) => {
    const mod = m as unknown as { Pool?: new (o: object) => Db; default?: { Pool: new (o: object) => Db } };
    const Pool = mod.Pool ?? mod.default!.Pool;
    return new Pool({
      connectionString: process.env.DATABASE_URL,
      max: toInt(process.env.DISPATCH_CONCURRENCY, DEFAULT_CONCURRENCY) + 2,
    });
  });
  return G.__coolercheckDispatchDb;
}

const lazyDb: Db = {
  query: async (sql, values) => (await defaultDb()).query(sql, values),
};

export function defaultStore(): DispatchStore {
  return pgStore(lazyDb);
}

/** เริ่ม Dispatcher ครั้งเดียวต่อ process (เรียกจาก instrumentation.ts) · เรียกซ้ำคืนตัวเดิม */
export function startDispatcher(
  cfg: Partial<DispatcherConfig> & { store?: DispatchStore } = {},
  deps: Partial<Omit<DispatcherDeps, 'store'>> = {},
): Dispatcher {
  if (G.__coolercheckDispatcher) return G.__coolercheckDispatcher;
  const d = new Dispatcher({ ...cfg, store: cfg.store ?? defaultStore() }, deps);
  G.__coolercheckDispatcher = d;
  return d.start();
}

export function getDispatcher(): Dispatcher | undefined {
  return G.__coolercheckDispatcher;
}

/** หยุดและลืม singleton (ใช้ในการทดสอบ) */
export async function stopDispatcher(): Promise<void> {
  const d = G.__coolercheckDispatcher;
  G.__coolercheckDispatcher = undefined;
  if (d) await d.stop();
}

// ---------- Test API (DESIGN 7 ส่วนที่ 3) ----------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function safeEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

/** ENABLE_TEST_API ≠ 1 → 404 · X-Test-Key ไม่มีหรือไม่ตรง TEST_KEY → 403 · ผ่าน → null */
export function testApiGuard(req: Request, env: NodeJS.ProcessEnv = process.env): Response | null {
  if (env.ENABLE_TEST_API?.trim() !== '1') return json({ error: 'test API disabled' }, 404);
  const expected = env.TEST_KEY ?? '';
  const got = req.headers.get('x-test-key') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'forbidden: X-Test-Key required' }, 403);
  return null;
}

export interface TestApiDeps {
  store?: DispatchStore;
  env?: NodeJS.ProcessEnv;
  unlink?: (path: string) => Promise<void>;
  /** ลบโฟลเดอร์ของชุด (recursive) */
  rmDir?: (path: string) => Promise<void>;
}

/** ค่าเริ่มต้นเดียวกับ POST /api/batches (B06): ภาพอยู่ที่ `${UPLOAD_DIR}/<batch_id>/NN_<ชื่อ>` */
export const DEFAULT_UPLOAD_DIR = '/data/uploads';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * โฟลเดอร์ของชุดที่ไฟล์นี้อยู่ · ลบได้เฉพาะ `<UPLOAD_DIR>/<uuid>` (ลูกชั้นเดียวของ UPLOAD_DIR ที่ชื่อเป็น batch_id)
 * ไม่ใช่รูปแบบนี้ → null (ลบเฉพาะไฟล์ ไม่แตะโฟลเดอร์ · ไม่มีทางลบ UPLOAD_DIR เองหรือนอก UPLOAD_DIR)
 */
export function batchDirOf(file: string, uploadDir: string): string | null {
  const root = path.resolve(uploadDir);
  const dir = path.dirname(path.resolve(file));
  return path.dirname(dir) === root && UUID_RE.test(path.basename(dir)) ? dir : null;
}

/** POST /api/test/reset · ลบ items attempts overrides batches + ไฟล์ภาพและโฟลเดอร์ชุด · คงบัญชี · paused=false · urgent_streak=0 */
export async function handleTestReset(req: Request, deps: TestApiDeps = {}): Promise<Response> {
  const denied = testApiGuard(req, deps.env);
  if (denied) return denied;
  const store = deps.store ?? defaultStore();
  const env = deps.env ?? process.env;
  const rmFile = deps.unlink ?? unlink;
  const rmDir = deps.rmDir ?? ((p: string) => rm(p, { recursive: true, force: true }));
  try {
    const files = await store.reset();
    const results = await Promise.allSettled(files.map((f) => rmFile(f)));
    const filesDeleted = results.filter((r) => r.status === 'fulfilled').length;
    const uploadDir = env.UPLOAD_DIR || DEFAULT_UPLOAD_DIR;
    const dirs = [...new Set(files.map((f) => batchDirOf(f, uploadDir)).filter((d): d is string => d !== null))];
    const dirResults = await Promise.allSettled(dirs.map((d) => rmDir(d)));
    const dirsDeleted = dirResults.filter((r) => r.status === 'fulfilled').length;
    return json({
      ok: true,
      items: files.length,
      files_deleted: filesDeleted,
      dirs_deleted: dirsDeleted,
      paused: false,
      urgent_streak: 0,
    });
  } catch (e) {
    defaultLog('test reset failed', e);
    return json({ ok: false, error: 'reset failed' }, 500);
  }
}

/** POST /api/test/dispatcher {"paused": true|false} · หยุด / เปิด Dispatcher (dispatch_state.paused) */
export async function handleTestDispatcher(req: Request, deps: TestApiDeps = {}): Promise<Response> {
  const denied = testApiGuard(req, deps.env);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'body must be JSON {"paused": true|false}' }, 400);
  }
  const paused = (body as { paused?: unknown } | null)?.paused;
  if (typeof paused !== 'boolean') return json({ error: 'body must be JSON {"paused": true|false}' }, 400);
  const store = deps.store ?? defaultStore();
  try {
    await store.setPaused(paused);
    return json({ ok: true, paused });
  } catch (e) {
    defaultLog('test dispatcher toggle failed', e);
    return json({ ok: false, error: 'update failed' }, 500);
  }
}
