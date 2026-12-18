// POST /api/items/{id}/override {"status","reason"} · ผู้ตรวจทานเท่านั้น (G12) · G8 · overrides เพิ่มอย่างเดียว · original_status ไม่เปลี่ยน
import { db } from '@/lib/db';
import { validateOverride } from '@/lib/rules';
import { guardApi, json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const g = guardApi(req, ['reviewer']);
  if (!g.user) return g.res;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return json({ error: 'ไม่พบรายการ' }, 404);
  let body: { status?: unknown; reason?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: 'body ต้องเป็น JSON {"status","reason"}' }, 400);
  }
  const check = validateOverride(body ?? {});
  if (!check.ok) return json({ error: check.error, rule: 'G8' }, 400);

  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query<{ status: string }>('SELECT status FROM items WHERE id = $1 FOR UPDATE', [id]);
    const old = cur.rows[0]?.status;
    if (!old) {
      await client.query('ROLLBACK');
      return json({ error: 'ไม่พบรายการ' }, 404);
    }
    if (old === 'QUEUED' || old === 'PROCESSING') {
      await client.query('ROLLBACK');
      return json({ error: 'รายการยังไม่มีสถานะสุดท้าย' }, 409);
    }
    await client.query(
      'INSERT INTO overrides (item_id, reviewer_id, old_status, new_status, reason) VALUES ($1, $2, $3, $4, $5)',
      [id, g.user.id, old, check.status, check.reason],
    );
    await client.query('UPDATE items SET status = $2 WHERE id = $1', [id, check.status]);
    await client.query('COMMIT');
    return json({ ok: true, id, old_status: old, status: check.status });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[override] failed', e);
    return json({ error: 'บันทึกการแก้ผลไม่สำเร็จ' }, 500);
  } finally {
    client.release();
  }
}
