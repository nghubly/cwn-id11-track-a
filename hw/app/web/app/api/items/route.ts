// GET /api/items · ผู้ส่งงาน (เขตตัวเอง) · ผู้ตรวจทาน (ทุกเขต) · ใหม่อยู่บน · ไม่ดึง raw / file_path (DESIGN 7 ส่วนที่ 4)
import { db } from '@/lib/db';
import { guardApi, json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLS = `id, item_name, unit, urgent, status, original_status, seq::text AS seq, attempts,
              upstream, request_id, cola, fanta, sprite, created_at`;

export async function GET(req: Request): Promise<Response> {
  const g = guardApi(req, ['submitter', 'reviewer']);
  if (!g.user) return g.res;
  const u = g.user;
  const { rows } = u.role === 'reviewer'
    ? await db().query(`SELECT ${COLS} FROM items ORDER BY recv_no DESC`)
    : await db().query(`SELECT ${COLS} FROM items WHERE unit = $1 ORDER BY recv_no DESC`, [u.unit]);
  return json({ items: rows });
}
