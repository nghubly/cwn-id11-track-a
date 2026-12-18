// CoolerCheck · กติกาธุรกิจ G1–G12 · R1–R4 (REQUIREMENTS ส่วน 2 · DESIGN 5.2 และ 6.6)
// ค่าคงที่ของกติกาทั้งหมดอยู่ในไฟล์นี้ไฟล์เดียว ทั้งฝั่งเซิร์ฟเวอร์และฝั่ง client ให้ import จากที่นี่

const MODE = process.env.BUG_MODE?.trim() === '1' ? 1 : 0;

// ---------- ค่าคงที่ ----------

/** R1 · T ≥ ค่านี้ → OK */
export const R1_OK_MIN = 20 + MODE;
/** R1 · T ≥ ค่านี้ (และต่ำกว่า R1_OK_MIN) → WARN · ต่ำกว่า → ALERT */
export const R1_WARN_MIN = 10;
/** R4 · T > ค่านี้ → INVALID */
export const R4_MAX_TOTAL = 45 - MODE;

/** G1 · จำนวนภาพต่อชุด */
export const MIN_BATCH = 1;
export const MAX_BATCH = 30;
/** G2 · ขนาดภาพสูงสุด (ไบต์) */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** G3 · ชุดด่วนมีได้ไม่เกิน */
export const MAX_URGENT_BATCH = 5;
/** G4 · หยิบด่วนติดกันได้ไม่เกิน (เมื่อมีปกติรอ) */
export const MAX_URGENT_STREAK = 4 + MODE;
/** G5 · ส่งรวมไม่เกิน */
export const MAX_ATTEMPTS = 3;
/** G5 · ไม่สำเร็จเมื่อเวลาตอบเกินค่านี้ (ms) */
export const ATTEMPT_TIMEOUT_MS = 60_000;
/** G5 · ตั้ง abort ที่ค่านี้ (ครบ 60.000 วินาทียังรับ) */
export const ATTEMPT_ABORT_MS = ATTEMPT_TIMEOUT_MS + 1;
/** G5 · รอก่อนลองครั้งถัดไป = ค่านี้ × attempt */
export const RETRY_BACKOFF_MS = 500;
/** G6 · เพดานรายการปกติ QUEUED + PROCESSING ทั้งระบบ */
export const MAX_PENDING_NORMAL = 200;
/** G6 · อัตราระบายที่ใช้คิด Retry-After (รายการต่อนาที) */
export const DRAIN_PER_MINUTE = 8;
/** G6 · Retry-After ขั้นต่ำ (วินาที) */
export const RETRY_AFTER_MIN_SEC = 60;
/** G8 · เหตุผลอย่างน้อย (code point หลัง trim) */
export const OVERRIDE_REASON_MIN = 10;
/** G10 · rate10 ต่ำกว่าค่านี้ → แดง */
export const RED_BELOW_RATE10 = 600;
/** G9 · ข้อความเมื่อตัวหารเป็น 0 */
export const NA = 'NA';
/** G9 · เขตเวลาของวันที่รายการ */
export const REPORT_TIMEZONE = 'Asia/Bangkok';

// ---------- สถานะ (R1–R4 · G7) ----------

export type Status = 'OK' | 'WARN' | 'ALERT' | 'INVALID';
export type FinalStatus = Status | 'ERROR';
export const STATUSES: readonly Status[] = ['OK', 'WARN', 'ALERT', 'INVALID'];
export const FINAL_STATUSES: readonly FinalStatus[] = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];

const RANK: Record<Status, number> = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 };

export function isStatus(x: unknown): x is Status {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(RANK, x);
}

/** G7 · คืนสถานะที่สำคัญที่สุด INVALID > ALERT > WARN > OK (รายการว่าง → OK) */
export function worst(list: readonly Status[]): Status {
  let w: Status = 'OK';
  for (const s of list) if (RANK[s] > RANK[w]) w = s;
  return w;
}

export interface Answer {
  cola: number;
  fanta: number;
  sprite: number;
}

export function statusOf(a: Answer): Status {
  const T = a.cola + a.fanta + a.sprite;
  const N = Math.min(a.cola, a.fanta, a.sprite);
  const s: Status[] = [];
  if (T === 0 || T > R4_MAX_TOTAL) s.push('INVALID'); // R4
  s.push(T >= R1_OK_MIN ? 'OK' : T >= R1_WARN_MIN ? 'WARN' : 'ALERT'); // R1
  if (N === 0) s.push('ALERT'); // R2
  if (N === 1 || N === 2) s.push('WARN'); // R3
  return worst(s); // G7
}

// ---------- คำตอบจาก upstream (DESIGN 5.2) ----------

export type DetectClass = 'coca-cola' | 'fanta' | 'sprite';

export interface DetectBox {
  cls: string;
  conf: number;
  xyxy: number[];
}

export interface DetectRaw {
  boxes: DetectBox[];
  conf_threshold: number;
  imgsz?: number;
  model?: string;
  gpu?: number;
}

const CLASS_KEY: Record<DetectClass, keyof Answer> = {
  'coca-cola': 'cola',
  fanta: 'fanta',
  sprite: 'sprite',
};

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** ตรวจรูปแบบ JSON คำตอบ 200 ว่าตรง schema ที่ใช้คิด answer ได้ */
export function isDetectRaw(x: unknown): x is DetectRaw {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  if (!isNum(r.conf_threshold) || !Array.isArray(r.boxes)) return false;
  return r.boxes.every((b) => {
    if (!b || typeof b !== 'object') return false;
    const o = b as Record<string, unknown>;
    return typeof o.cls === 'string' && isNum(o.conf) && Array.isArray(o.xyxy);
  });
}

/** answer = จำนวนกรอบที่ conf ≥ conf_threshold ของแต่ละคลาส (coca-cola → cola) */
export function countAnswer(raw: DetectRaw): Answer {
  const out: Answer = { cola: 0, fanta: 0, sprite: 0 };
  const thr = raw.conf_threshold;
  for (const b of raw.boxes) {
    const key = CLASS_KEY[b.cls as DetectClass];
    if (key && Object.prototype.hasOwnProperty.call(CLASS_KEY, b.cls) && b.conf >= thr) out[key]++;
  }
  return out;
}

// ---------- G5 ----------

/** G5 · ความพยายามหนึ่งครั้งสำเร็จเมื่อได้ HTTP 200 ภายในเวลาที่กำหนด */
export function isAttemptOk(httpStatus: number | null | undefined, elapsedMs: number): boolean {
  return httpStatus === 200 && elapsedMs <= ATTEMPT_TIMEOUT_MS;
}

// ---------- ชุดงาน (G1 G2 G3) ----------

export type ImageKind = 'jpeg' | 'png';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** G2 · ตรวจชนิดภาพจาก magic bytes (ไม่ดูนามสกุล) */
export function detectImageKind(bytes: Uint8Array | ArrayLike<number>): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= PNG_SIG.length && PNG_SIG.every((v, i) => bytes[i] === v)) return 'png';
  return null;
}

export const IMAGE_MIME: Record<ImageKind, string> = { jpeg: 'image/jpeg', png: 'image/png' };

export interface BatchFile {
  name: string;
  /** ขนาดไฟล์ทั้งหมด (ไบต์) */
  size: number;
  /** ไบต์ต้นไฟล์ (อย่างน้อย 8 ไบต์) หรือทั้งไฟล์ */
  head: Uint8Array | ArrayLike<number>;
}

export type BatchCheck =
  | { ok: true; kinds: ImageKind[] }
  | { ok: false; rule: 'G1' | 'G2' | 'G3'; error: string; file?: string };

/** G1 · G3 · G2 ตามลำดับ · ผิดข้อใดปฏิเสธทั้งชุด (เรียกก่อน G6 และก่อนบันทึก) */
export function validateBatch(files: readonly BatchFile[], urgent: boolean): BatchCheck {
  const n = files.length;
  if (n < MIN_BATCH || n > MAX_BATCH) {
    return { ok: false, rule: 'G1', error: `ชุดหนึ่งต้องมี ${MIN_BATCH}–${MAX_BATCH} ภาพ (ส่งมา ${n} ภาพ)` };
  }
  if (urgent && n > MAX_URGENT_BATCH) {
    return { ok: false, rule: 'G3', error: `ชุดด่วนมีได้ไม่เกิน ${MAX_URGENT_BATCH} ภาพ (ส่งมา ${n} ภาพ)` };
  }
  const kinds: ImageKind[] = [];
  for (const f of files) {
    const kind = detectImageKind(f.head);
    if (!kind) {
      return { ok: false, rule: 'G2', error: `ไฟล์ ${f.name} ไม่ใช่ภาพ JPG หรือ PNG`, file: f.name };
    }
    if (!(f.size <= MAX_FILE_BYTES)) {
      return {
        ok: false,
        rule: 'G2',
        error: `ไฟล์ ${f.name} มีขนาดเกิน ${MAX_FILE_BYTES.toLocaleString('en-US')} ไบต์`,
        file: f.name,
      };
    }
    kinds.push(kind);
  }
  return { ok: true, kinds };
}

// ---------- G6 ----------

/** G6 · ชุดปกติขนาด n เกินเพดานเมื่อ P + n > 200 (ชุดด่วนไม่ถูกปฏิเสธ) */
export function exceedsPendingCap(pending: number, n: number, urgent = false): boolean {
  return !urgent && pending + n > MAX_PENDING_NORMAL;
}

/** G6 · Retry-After (วินาที) = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) */
export function retryAfter(pending: number, n: number): number {
  const over = pending + n - MAX_PENDING_NORMAL;
  return Math.max(RETRY_AFTER_MIN_SEC, Math.ceil(over / DRAIN_PER_MINUTE) * 60);
}

export const QUEUE_FULL_MESSAGE = 'คิวงานปกติเต็ม กรุณาส่งใหม่ภายหลัง';

// ---------- G8 ----------

/** G8 · ความยาวเหตุผล = จำนวน Unicode code point หลังตัดช่องว่างหัวท้าย */
export function reasonLength(reason: string): number {
  return [...reason.trim()].length;
}

export function isReasonValid(reason: unknown): boolean {
  return typeof reason === 'string' && reasonLength(reason) >= OVERRIDE_REASON_MIN;
}

export type OverrideCheck = { ok: true; status: Status; reason: string } | { ok: false; error: string };

export function validateOverride(input: { status?: unknown; reason?: unknown }): OverrideCheck {
  if (!isStatus(input.status)) return { ok: false, error: 'สถานะต้องเป็น OK WARN ALERT หรือ INVALID' };
  if (!isReasonValid(input.reason)) {
    return { ok: false, error: `เหตุผลต้องยาวอย่างน้อย ${OVERRIDE_REASON_MIN} ตัวอักษร` };
  }
  return { ok: true, status: input.status, reason: (input.reason as string).trim() };
}

// ---------- G9 · G10 ----------

export interface RateCounts {
  ok: number;
  warn: number;
  alert: number;
}

/** G9 · อัตราปกติ × 10 แบบจำนวนเต็ม ปัดครึ่งขึ้น · ไม่นับ INVALID / ERROR · ตัวหาร 0 → null */
export function rate10(c: RateCounts): number | null {
  const D = c.ok + c.warn + c.alert;
  if (D <= 0) return null;
  return Math.floor((2000 * c.ok + D) / (2 * D));
}

/** G9 · ข้อความอัตราปกติ เช่น `70.0` `6.3` หรือ `NA` */
export function okRateText(c: RateCounts): string {
  const r = rate10(c);
  if (r === null) return NA;
  return `${Math.floor(r / 10)}.${r % 10}`;
}

/** G10 · แดงเมื่ออัตราที่ปัดแล้วต่ำกว่า 60.0 · NA ไม่แดง */
export function isRed(c: RateCounts): boolean {
  const r = rate10(c);
  return r !== null && r < RED_BELOW_RATE10;
}

export function alertAttr(c: RateCounts): 'red' | 'none' {
  return isRed(c) ? 'red' : 'none';
}
