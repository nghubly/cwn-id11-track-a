// GET /api/health · 200 {"status":"ok"} เมื่อเว็บและฐานข้อมูลพร้อม (migration + seed เสร็จ) · ไม่ต้องเข้าสู่ระบบ
import { ensureReady, isReady } from '@/lib/bootstrap';
import { db } from '@/lib/db';
import { json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  if (!isReady()) {
    void ensureReady();
    return json({ status: 'starting' }, 503);
  }
  try {
    await db().query('SELECT 1 FROM dispatch_state WHERE id = 1');
    return json({ status: 'ok' });
  } catch {
    return json({ status: 'db_unavailable' }, 503);
  }
}
