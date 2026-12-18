import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_ABORT_MS,
  MAX_BATCH,
  MAX_FILE_BYTES,
  MAX_PENDING_NORMAL,
  MAX_URGENT_BATCH,
  MAX_URGENT_STREAK,
  R1_OK_MIN,
  R1_WARN_MIN,
  R4_MAX_TOTAL,
  alertAttr,
  countAnswer,
  detectImageKind,
  exceedsPendingCap,
  isAttemptOk,
  isDetectRaw,
  isReasonValid,
  isRed,
  okRateText,
  rate10,
  reasonLength,
  retryAfter,
  statusOf,
  validateBatch,
  validateOverride,
  worst,
  type BatchFile,
  type DetectBox,
  type DetectRaw,
  type Status,
} from './rules';

// ตัวประมวลผลจำลองตาม DESIGN ส่วน 7 ส่วนที่ 3: regex ชื่อไฟล์ · ค่าเกิน 999 / ชื่ออื่น → a8_f8_s8
// กรอบ conf 0.95 ตามจำนวน + กรอบหลอก conf 0.12 คลาสละ 1 กรอบ · conf_threshold 0.35
function mockCounts(name: string): [number, number, number] {
  const m = /^a(\d+)_f(\d+)_s(\d+)/.exec(name);
  if (!m) return [8, 8, 8];
  const v = m.slice(1).map(Number) as [number, number, number];
  return v.every((x) => x <= 999) ? v : [8, 8, 8];
}

function mockRaw(name: string): DetectRaw {
  const [a, f, s] = mockCounts(name);
  const boxes: DetectBox[] = [];
  const add = (cls: string, k: number, conf: number) => {
    for (let i = 0; i < k; i++) boxes.push({ cls, conf, xyxy: [10 * i, 10, 10 * i + 8, 40] });
  };
  add('coca-cola', a, 0.95);
  add('fanta', f, 0.95);
  add('sprite', s, 0.95);
  add('coca-cola', 1, 0.12);
  add('fanta', 1, 0.12);
  add('sprite', 1, 0.12);
  return { boxes, conf_threshold: 0.35, imgsz: 1280, model: 'trained', gpu: 0 };
}

const fileStatus = (name: string): Status => statusOf(countAnswer(mockRaw(name)));

describe('ค่าคงที่ (BUG_MODE=0)', () => {
  it('ค่าเส้นกติกา', () => {
    expect(R1_OK_MIN).toBe(20);
    expect(R1_WARN_MIN).toBe(10);
    expect(R4_MAX_TOTAL).toBe(45);
    expect(MAX_URGENT_STREAK).toBe(4);
    expect(MAX_URGENT_BATCH).toBe(5);
    expect(MAX_BATCH).toBe(30);
    expect(MAX_FILE_BYTES).toBe(5_242_880);
    expect(MAX_PENDING_NORMAL).toBe(200);
    expect(ATTEMPT_ABORT_MS).toBe(60_001);
  });
});

// TEST-DATA ส่วน 2: [รหัส, ไฟล์, cola, fanta, sprite, T, N, สถานะ]
const SECTION2: [string, string, number, number, number, number, number, Status][] = [
  ['TC-R1-1', 'a3_f3_s3.jpg', 3, 3, 3, 9, 3, 'ALERT'],
  ['TC-R1-2', 'a4_f3_s3.jpg', 4, 3, 3, 10, 3, 'WARN'],
  ['TC-R1-3', 'a5_f3_s3.jpg', 5, 3, 3, 11, 3, 'WARN'],
  ['TC-R1-4', 'a7_f6_s6.jpg', 7, 6, 6, 19, 6, 'WARN'],
  ['TC-R1-5', 'a8_f6_s6.jpg', 8, 6, 6, 20, 6, 'OK'],
  ['TC-R1-6', 'a9_f6_s6.jpg', 9, 6, 6, 21, 6, 'OK'],
  ['TC-R2-1', 'a12_f12_s0.jpg', 12, 12, 0, 24, 0, 'ALERT'],
  ['TC-R2-2', 'a30_f10_s0.jpg', 30, 10, 0, 40, 0, 'ALERT'],
  ['TC-R3-1', 'a12_f12_s1.jpg', 12, 12, 1, 25, 1, 'WARN'],
  ['TC-R3-2', 'a12_f12_s2.jpg', 12, 12, 2, 26, 2, 'WARN'],
  ['TC-R3-3', 'a12_f12_s3.jpg', 12, 12, 3, 27, 3, 'OK'],
  ['TC-R3-4', 'a12_f12_s4.jpg', 12, 12, 4, 28, 4, 'OK'],
  ['TC-R3-5', 'a2_f2_s1.jpg', 2, 2, 1, 5, 1, 'ALERT'],
  ['TC-R4-1', 'a0_f0_s0_r4.jpg', 0, 0, 0, 0, 0, 'INVALID'],
  ['TC-R4-2', 'a1_f0_s0.jpg', 1, 0, 0, 1, 0, 'ALERT'],
  ['TC-R4-3', 'a1_f1_s0.jpg', 1, 1, 0, 2, 0, 'ALERT'],
  ['TC-R4-4', 'a20_f18_s6.jpg', 20, 18, 6, 44, 6, 'OK'],
  ['TC-R4-5', 'a20_f19_s6.jpg', 20, 19, 6, 45, 6, 'OK'],
  ['TC-R4-6', 'a20_f20_s6.jpg', 20, 20, 6, 46, 6, 'INVALID'],
  ['TC-PRI-1', 'a0_f0_s0.jpg', 0, 0, 0, 0, 0, 'INVALID'],
  ['TC-PRI-2', 'a30_f15_s1.jpg', 30, 15, 1, 46, 1, 'INVALID'],
  ['TC-PRI-3', 'a5_f2_s2.jpg', 5, 2, 2, 9, 2, 'ALERT'],
  ['TC-MOCK-1', 'cooler.jpg', 8, 8, 8, 24, 8, 'OK'],
  ['TC-MOCK-2', 'a9_f7_s5_a.jpg', 9, 7, 5, 21, 5, 'OK'],
  ['TC-MOCK-3', 'a1000_f8_s8.jpg', 8, 8, 8, 24, 8, 'OK'],
  ['TC-MOCK-4', 'a4_f3_s3_thr.jpg', 4, 3, 3, 10, 3, 'WARN'],
];

describe('R1–R4 · G7 · Mock (TEST-DATA ส่วน 2)', () => {
  it('มีครบ 26 กรณี', () => expect(SECTION2).toHaveLength(26));

  it.each(SECTION2)('%s %s', (_id, file, cola, fanta, sprite, T, N, expected) => {
    expect(cola + fanta + sprite).toBe(T);
    expect(Math.min(cola, fanta, sprite)).toBe(N);
    expect(statusOf({ cola, fanta, sprite })).toBe(expected);
    // ผ่านเส้นทางจริง: ชื่อไฟล์ → คำตอบ mock → countAnswer → statusOf
    expect(countAnswer(mockRaw(file))).toEqual({ cola, fanta, sprite });
    expect(fileStatus(file)).toBe(expected);
  });
});

describe('worst (G7)', () => {
  it('ลำดับ INVALID > ALERT > WARN > OK', () => {
    expect(worst(['OK', 'WARN'])).toBe('WARN');
    expect(worst(['WARN', 'ALERT', 'OK'])).toBe('ALERT');
    expect(worst(['ALERT', 'INVALID', 'WARN'])).toBe('INVALID');
    expect(worst(['OK'])).toBe('OK');
    expect(worst([])).toBe('OK');
  });
});

describe('countAnswer (DESIGN 5.2)', () => {
  it('นับเฉพาะ conf ≥ conf_threshold (เท่ากับเส้นนับ) และแปลง coca-cola → cola', () => {
    const raw: DetectRaw = {
      conf_threshold: 0.35,
      boxes: [
        { cls: 'coca-cola', conf: 0.35, xyxy: [0, 0, 1, 1] },
        { cls: 'coca-cola', conf: 0.3499, xyxy: [0, 0, 1, 1] },
        { cls: 'fanta', conf: 0.9134, xyxy: [0, 0, 1, 1] },
        { cls: 'sprite', conf: 0.1872, xyxy: [0, 0, 1, 1] },
        { cls: 'pepsi', conf: 0.99, xyxy: [0, 0, 1, 1] },
        { cls: 'constructor', conf: 0.99, xyxy: [0, 0, 1, 1] },
      ],
    };
    expect(countAnswer(raw)).toEqual({ cola: 1, fanta: 1, sprite: 0 });
  });

  it('TC-MOCK-4 · ถ้าไม่กรองจะได้ T 13', () => {
    const raw = mockRaw('a4_f3_s3_thr.jpg');
    expect(raw.boxes).toHaveLength(13);
    expect(countAnswer({ ...raw, conf_threshold: 0.1 })).toEqual({ cola: 5, fanta: 4, sprite: 4 });
    expect(countAnswer(raw)).toEqual({ cola: 4, fanta: 3, sprite: 3 });
  });

  it('isDetectRaw ตรวจ schema', () => {
    expect(isDetectRaw(mockRaw('a8_f8_s8.jpg'))).toBe(true);
    expect(isDetectRaw({ boxes: [] })).toBe(false);
    expect(isDetectRaw({ boxes: [{ cls: 'fanta', conf: '0.9', xyxy: [] }], conf_threshold: 0.35 })).toBe(false);
    expect(isDetectRaw(null)).toBe(false);
    expect(isDetectRaw('x')).toBe(false);
  });
});

// ---------- G1 G2 G3 ----------

const JPG_HEAD = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_HEAD = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF_HEAD = new TextEncoder().encode('GIF89a\x01\x00');
const TXT_HEAD = new TextEncoder().encode('this is not an image');

const jpg = (name: string, size = 10_000): BatchFile => ({ name, size, head: JPG_HEAD });
const many = (n: number) => Array.from({ length: n }, (_, i) => jpg(`a8_f8_s8_${i + 1}.jpg`));

describe('G1 · ขนาดชุด', () => {
  it.each([
    ['TC-G1-1', 0, false],
    ['TC-G1-2', 1, true],
    ['เส้นล่าง 2', 2, true],
    ['TC-G1-3', 29, true],
    ['TC-G1-4', 30, true],
    ['TC-G1-5', 31, false],
  ] as const)('%s · %i ภาพ', (_id, n, ok) => {
    const r = validateBatch(many(n), false);
    expect(r.ok).toBe(ok);
    if (!r.ok) {
      expect(r.rule).toBe('G1');
      expect(r.error.length).toBeGreaterThan(0);
    }
  });
});

describe('G2 · ชนิดและขนาด', () => {
  it('magic bytes', () => {
    expect(detectImageKind(JPG_HEAD)).toBe('jpeg');
    expect(detectImageKind(PNG_HEAD)).toBe('png');
    expect(detectImageKind(GIF_HEAD)).toBeNull();
    expect(detectImageKind(TXT_HEAD)).toBeNull();
    expect(detectImageKind(new Uint8Array())).toBeNull();
  });

  it('TC-G2-1 · 5,242,879 ไบต์ → รับ', () => {
    expect(validateBatch([jpg('a8_f8_s8_m1.jpg', 5_242_879)], false).ok).toBe(true);
  });
  it('TC-G2-2 · 5,242,880 ไบต์ → รับ', () => {
    expect(validateBatch([jpg('a8_f8_s8_eq.jpg', 5_242_880)], false).ok).toBe(true);
  });
  it('TC-G2-3 · 5,242,881 ไบต์ + ไฟล์ดี 2 ไฟล์ → ปฏิเสธทั้งชุด', () => {
    const r = validateBatch([jpg('a8_f8_s8_1.jpg'), jpg('a8_f8_s8_p1.jpg', 5_242_881), jpg('a8_f8_s8_2.jpg')], false);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.rule).toBe('G2');
      expect(r.file).toBe('a8_f8_s8_p1.jpg');
    }
  });
  it('TC-G2-4 · PNG → รับ', () => {
    const r = validateBatch([{ name: 'a8_f8_s8.png', size: 2_000, head: PNG_HEAD }], false);
    expect(r).toEqual({ ok: true, kinds: ['png'] });
  });
  it('TC-G2-5 · GIF → ปฏิเสธ', () => {
    const r = validateBatch([{ name: 'a8_f8_s8.gif', size: 1_000, head: GIF_HEAD }], false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rule).toBe('G2');
  });
  it('TC-G2-6 · ข้อความธรรมดานามสกุล .jpg → ปฏิเสธ', () => {
    const r = validateBatch([jpg('a8_f8_s8_1.jpg'), { name: 'fake.jpg', size: 20, head: TXT_HEAD }], false);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.rule).toBe('G2');
      expect(r.file).toBe('fake.jpg');
    }
  });
});

describe('G3 · ชุดด่วน', () => {
  it.each([
    ['TC-G3-1', 4, true, true],
    ['TC-G3-2', 5, true, true],
    ['TC-G3-3', 6, true, false],
    ['TC-G3-4', 6, false, true],
  ] as const)('%s · %i ภาพ ด่วน=%s', (_id, n, urgent, ok) => {
    const r = validateBatch(many(n), urgent);
    expect(r.ok).toBe(ok);
    if (!r.ok) expect(r.rule).toBe('G3');
  });

  it('ด่วนเกิน 30 ภาพยังเป็น G1', () => {
    const r = validateBatch(many(31), true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rule).toBe('G1');
  });
});

// ---------- G5 (ส่วนที่อยู่ใน rules.ts) ----------

describe('G5 · เวลาตอบ', () => {
  it('59 / 60 / 61 วินาที → สำเร็จ / สำเร็จ / ไม่สำเร็จ', () => {
    expect(isAttemptOk(200, 59_000)).toBe(true);
    expect(isAttemptOk(200, 60_000)).toBe(true);
    expect(isAttemptOk(200, 61_000)).toBe(false);
    expect(isAttemptOk(500, 100)).toBe(false);
    expect(isAttemptOk(null, 100)).toBe(false);
  });
});

// ---------- G6 ----------

describe('G6 · เพดาน 200 และ Retry-After', () => {
  it.each([
    ['TC-G6-1', 170, 29, false, false, null],
    ['TC-G6-2', 170, 30, false, false, null],
    ['TC-G6-3', 200, 1, false, true, 60],
    ['TC-G6-4', 200, 8, false, true, 60],
    ['TC-G6-5', 200, 9, false, true, 120],
    ['TC-G6-6', 190, 27, false, true, 180],
    ['TC-G6-7', 200, 5, true, false, null],
    ['TC-G6-8', 200, 1, false, true, 60],
  ] as const)('%s · P=%i n=%i ด่วน=%s', (_id, P, n, urgent, rejected, ra) => {
    expect(exceedsPendingCap(P, n, urgent)).toBe(rejected);
    if (ra !== null) expect(retryAfter(P, n)).toBe(ra);
  });

  it('เส้น P + n = 199 / 200 / 201', () => {
    expect(exceedsPendingCap(150, 49)).toBe(false);
    expect(exceedsPendingCap(150, 50)).toBe(false);
    expect(exceedsPendingCap(150, 51)).toBe(true);
    expect(retryAfter(150, 51)).toBe(60);
  });

  it('เกิน 8 / 9 / 17 → 60 / 120 / 180', () => {
    expect(retryAfter(200, 8)).toBe(60);
    expect(retryAfter(200, 9)).toBe(120);
    expect(retryAfter(200, 17)).toBe(180);
  });
});

// ---------- G8 ----------

describe('G8 · เหตุผลการแก้ผล', () => {
  it.each([
    ['TC-G8-1', 'นับผิด123', 9, false],
    ['TC-G8-2', 'นับผิด1234', 10, true],
    ['TC-G8-3', 'นับผิด12345', 11, true],
    ['TC-G8-4', '   abcdefghi   ', 9, false],
    ['ตัวอย่างภาษาไทย', 'ขวดถูกบังไว้', 12, true],
  ] as const)('%s', (_id, reason, len, ok) => {
    expect(reasonLength(reason)).toBe(len);
    expect(isReasonValid(reason)).toBe(ok);
    expect(validateOverride({ status: 'WARN', reason }).ok).toBe(ok);
  });

  it('นับ code point ไม่ใช่ UTF-16 unit', () => {
    expect(reasonLength('😀😀😀😀😀😀😀😀😀')).toBe(9);
    expect(isReasonValid('😀😀😀😀😀😀😀😀😀')).toBe(false);
  });

  it('สถานะต้องเป็น 4 ค่า และเหตุผลต้องเป็นข้อความ', () => {
    expect(validateOverride({ status: 'ERROR', reason: 'นับผิด1234' }).ok).toBe(false);
    expect(validateOverride({ status: 'WARN', reason: 1234567890 }).ok).toBe(false);
    expect(validateOverride({ status: 'OK', reason: '  นับผิด1234  ' })).toEqual({
      ok: true,
      status: 'OK',
      reason: 'นับผิด1234',
    });
  });
});

// ---------- G9 G10 ----------

describe('G9 · G10 · อัตราปกติและสีแดง', () => {
  // [รหัส, OK, WARN, ALERT, INVALID, ERROR, ok-rate, alert]
  const rows: [string, number, number, number, number, number, string, 'red' | 'none'][] = [
    ['TC-G9-1', 0, 0, 0, 2, 1, 'NA', 'none'],
    ['TC-G9-2', 7, 2, 1, 2, 1, '70.0', 'none'],
    ['TC-G9-3', 2, 1, 0, 0, 0, '66.7', 'none'],
    ['TC-G9-4', 1, 15, 0, 0, 0, '6.3', 'red'],
    ['TC-G10-1', 85, 57, 0, 0, 0, '59.9', 'red'],
    ['TC-G10-2', 3, 2, 0, 0, 0, '60.0', 'none'],
    ['TC-G10-3', 83, 55, 0, 0, 0, '60.1', 'none'],
    ['TC-G9-5', 2, 3, 0, 0, 0, '40.0', 'red'],
    ['59.9 ชุดเล็กสุด', 82, 55, 0, 0, 0, '59.9', 'red'],
    ['1/8 = 12.5', 1, 7, 0, 0, 0, '12.5', 'red'],
    ['100.0', 4, 0, 0, 0, 0, '100.0', 'none'],
  ];

  it.each(rows)('%s', (_id, ok, warn, alert, invalid, error, text, color) => {
    const c = { ok, warn, alert, invalid, error };
    expect(okRateText(c)).toBe(text);
    expect(isRed(c)).toBe(color === 'red');
    expect(alertAttr(c)).toBe(color);
  });

  it('rate10 แบบจำนวนเต็ม', () => {
    const r = (ok: number, d: number) => rate10({ ok, warn: d - ok, alert: 0 });
    expect(r(85, 142)).toBe(599);
    expect(r(3, 5)).toBe(600);
    expect(r(83, 138)).toBe(601);
    expect(r(2, 3)).toBe(667);
    expect(r(1, 16)).toBe(63);
    expect(r(7, 10)).toBe(700);
    expect(rate10({ ok: 0, warn: 0, alert: 0 })).toBeNull();
  });
});
