// POST /api/batches · ส่งชุดภาพ (Outbox) · G1 G2 G3 G6 · DESIGN 6.1 6.2 · 7 ส่วนที่ 3–4
// multipart: files[] (หรือ files) · urgent (true/1/on)
// 201 รับ · 400 ผิด G1/G2/G3 · 401/403 G12 · 429 + Retry-After ผิด G6 · ผิดข้อใดไม่บันทึกรายการใดในชุด
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { requireRole, sessionFromCookieHeader } from '@/lib/auth';
import {
  QUEUE_FULL_MESSAGE,
  exceedsPendingCap,
  retryAfter,
  validateBatch,
  type BatchFile,
  type ImageKind,
} from '@/lib/rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';

// ---------- DB pool (หนึ่งตัวต่อ process · อยู่รอด hot reload) ----------
const g = globalThis as unknown as { __coolercheckBatchesPool?: Pool };
function pool(): Pool {
  g.__coolercheckBatchesPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  return g.__coolercheckBatchesPool;
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

// ---------- ขนาดภาพจริงจาก header JPG / PNG ----------
interface Dim { width: number; height: number }

function pngSize(b: Uint8Array): Dim | null {
  // signature(8) · length(4) · "IHDR"(4) · width(4) · height(4)
  if (b.length < 24 || b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = dv.getUint32(16);
  const height = dv.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function jpegSize(b: Uint8Array): Dim | null {
  let i = 2; // หลัง SOI FFD8
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    i += 2;
    // marker เดี่ยวที่ไม่มีความยาว: TEM · RST0–7 · SOI · EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
    if (i + 1 >= b.length) break;
    const len = (b[i] << 8) | b[i + 1];
    if (len < 2) break;
    // SOF0–SOF15 ยกเว้น DHT(C4) · JPG(C8) · DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 6 >= b.length) break;
      const height = (b[i + 3] << 8) | b[i + 4];
      const width = (b[i + 5] << 8) | b[i + 6];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (marker === 0xda) break; // SOS ก่อนเจอ SOF → ไม่มีขนาด
    i += len;
  }
  return null;
}

function imageSize(kind: ImageKind, b: Uint8Array): Dim | null {
  return kind === 'png' ? pngSize(b) : jpegSize(b);
}

// ---------- อ่านฟอร์ม ----------
function isFile(v: FormDataEntryValue): v is File {
  return typeof v === 'object' && v !== null && typeof (v as File).arrayBuffer === 'function';
}

function parseUrgent(v: FormDataEntryValue | null): boolean {
  return typeof v === 'string' && ['true', '1', 'on', 'yes'].includes(v.trim().toLowerCase());
}

/** ชื่อไฟล์บนดิสก์: ลำดับในชุด + ชื่อที่ล้างอักขระแล้ว (ชื่อเดิมเก็บใน item_name) */
function diskName(index: number, name: string): string {
  const safe = path.basename(name).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'image';
  return `${String(index + 1).padStart(2, '0')}_${safe}`;
}

export async function POST(req: Request): Promise<Response> {
  // G12 · ผู้ส่งงานเท่านั้น
  const auth = requireRole(sessionFromCookieHeader(req.headers.get('cookie')), 'submitter');
  if (!auth.user) {
    return json({ error: auth.status === 401 ? 'กรุณาเข้าสู่ระบบ' : 'ไม่มีสิทธิ์ส่งงาน' }, auth.status);
  }
  const user = auth.user;
  if (user.unit !== 'U1' && user.unit !== 'U2') return json({ error: 'บัญชีนี้ไม่มีหน่วยงาน' }, 403);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'คำขอต้องเป็น multipart/form-data' }, 400);
  }

  const urgent = parseUrgent(form.get('urgent'));
  // เบราว์เซอร์ส่ง entry ว่าง (ชื่อ "" ขนาด 0) เมื่อไม่ได้เลือกไฟล์ → ไม่นับเป็นไฟล์
  const files = [...form.getAll('files[]'), ...form.getAll('files')]
    .filter(isFile)
    .filter((f) => !(f.name === '' && f.size === 0));

  // G1 → G3 → G2 จาก lib/rules.ts · อ่านเฉพาะ 8 ไบต์แรกก่อน (ไฟล์ใหญ่เกินยังไม่ต้องอ่านทั้งไฟล์)
  const heads: BatchFile[] = await Promise.all(
    files.map(async (f, i) => ({
      name: f.name || `file${i + 1}`,
      size: f.size,
      head: new Uint8Array(await f.slice(0, 8).arrayBuffer()),
    })),
  );
  const check = validateBatch(heads, urgent);
  if (!check.ok) return json({ error: check.error, rule: check.rule, file: check.file }, 400);

  // อ่านทั้งไฟล์ · ขนาดจริง · เขียนลง volume ก่อนเข้า lock (ไม่ถือ lock ระหว่าง I/O)
  const batchId = randomUUID();
  const batchDir = path.join(UPLOAD_DIR, batchId);
  const rows: { name: string; filePath: string; bytes: number; width: number | null; height: number | null }[] = [];
  try {
    await mkdir(batchDir, { recursive: true });
    for (let i = 0; i < files.length; i++) {
      const buf = new Uint8Array(await files[i].arrayBuffer());
      const dim = imageSize(check.kinds[i], buf);
      const filePath = path.join(batchDir, diskName(i, heads[i].name));
      await writeFile(filePath, buf);
      rows.push({ name: heads[i].name, filePath, bytes: buf.byteLength, width: dim?.width ?? null, height: dim?.height ?? null });
    }
  } catch (e) {
    await rm(batchDir, { recursive: true, force: true }).catch(() => {});
    console.error('[api/batches] write failed', e);
    return json({ error: 'บันทึกไฟล์ไม่สำเร็จ' }, 500);
  }

  // G6 · ธุรกรรมเดียวใต้ lock dispatch_state (lock เดียวกับ pick_next)
  const n = rows.length;
  const client = await pool().connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM dispatch_state WHERE id = 1 FOR UPDATE');

    if (!urgent) {
      const { rows: r } = await client.query<{ p: number }>(
        "SELECT count(*)::int AS p FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')",
      );
      const P = r[0]?.p ?? 0;
      if (exceedsPendingCap(P, n, urgent)) {
        await client.query('ROLLBACK');
        const sec = retryAfter(P, n);
        return json({ error: QUEUE_FULL_MESSAGE, rule: 'G6', retryAfter: sec }, 429, { 'Retry-After': String(sec) });
      }
    }

    await client.query('INSERT INTO batches (id, user_id) VALUES ($1, $2)', [batchId, user.id]);
    const items: { id: string; name: string; recvNo: string }[] = [];
    for (const row of rows) {
      // INSERT ทีละแถวตามลำดับไฟล์ → recv_no เรียงตามลำดับในชุด
      const { rows: ins } = await client.query<{ id: string; recv_no: string }>(
        `INSERT INTO items (batch_id, unit, urgent, item_name, file_path, file_bytes, width, height)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, recv_no`,
        [batchId, user.unit, urgent, row.name, row.filePath, row.bytes, row.width, row.height],
      );
      items.push({ id: ins[0].id, name: row.name, recvNo: String(ins[0].recv_no) });
    }
    await client.query('COMMIT');
    committed = true;
    return json({ batchId, urgent, count: n, items }, 201);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[api/batches] db failed', e);
    return json({ error: 'บันทึกชุดงานไม่สำเร็จ' }, 500);
  } finally {
    client.release();
    if (!committed) await rm(batchDir, { recursive: true, force: true }).catch(() => {});
  }
}
