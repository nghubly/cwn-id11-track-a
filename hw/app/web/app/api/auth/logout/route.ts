// POST /api/auth/logout · ลบ session cookie
import { clearSessionCookie } from '@/lib/auth';
import { cookieSecure, json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(): Response {
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(cookieSecure()) });
}
