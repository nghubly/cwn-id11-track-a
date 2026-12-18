// GET /api/auth/me · ผู้ใช้ปัจจุบัน · ไม่เข้าสู่ระบบ → 401
import { sessionFromCookieHeader } from '@/lib/auth';
import { json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req: Request): Response {
  const s = sessionFromCookieHeader(req.headers.get('cookie'));
  if (!s) return json({ error: 'กรุณาเข้าสู่ระบบ' }, 401);
  const { id, username, role, unit } = s;
  return json({ user: { id, username, role, unit } });
}
