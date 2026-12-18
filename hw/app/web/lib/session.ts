// อ่าน session ฝั่งเซิร์ฟเวอร์ · ใช้ทั้งหน้า (server component) และ route handler
import { cookies } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import { requireRole, sessionFromCookieHeader, SESSION_COOKIE, type Role, type Session } from './auth';

export async function pageSession(): Promise<Session | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  return sessionFromCookieHeader(token ? `${SESSION_COOKIE}=${encodeURIComponent(token)}` : null);
}

/** G12 ระดับหน้า: ยังไม่เข้าสู่ระบบ → /login · บทบาทไม่ถึง → 403 */
export async function guardPage(allowed: readonly Role[]): Promise<Session> {
  const s = await pageSession();
  if (!s) redirect('/login');
  if (!allowed.includes(s.role)) forbidden();
  return s;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

/** G12 ระดับ API: ไม่เข้าสู่ระบบ → 401 · บทบาทไม่ถึง → 403 */
export function guardApi(
  req: Request,
  allowed: readonly Role[],
): { user: Session; res: null } | { user: null; res: Response } {
  const r = requireRole(sessionFromCookieHeader(req.headers.get('cookie')), allowed);
  if (r.user) return { user: r.user, res: null };
  return { user: null, res: json({ error: r.status === 401 ? 'กรุณาเข้าสู่ระบบ' : 'ไม่มีสิทธิ์' }, r.status) };
}

/** Secure cookie เฉพาะเมื่อเปิดผ่าน HTTPS (COOKIE_SECURE=1) · ระบบตรวจเปิดผ่าน http://127.0.0.1:3430 */
export const cookieSecure = (): boolean => process.env.COOKIE_SECURE === '1';
