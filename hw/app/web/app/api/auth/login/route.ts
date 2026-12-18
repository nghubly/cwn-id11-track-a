// POST /api/auth/login {"username","password"} → ตั้ง session cookie (HttpOnly · SameSite=Lax) · 401 เมื่อรหัสผิด
import { authenticate, createSession, homeForRole, sessionCookie } from '@/lib/auth';
import { db } from '@/lib/db';
import { cookieSecure, json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  let username = '';
  let password = '';
  const ct = req.headers.get('content-type') ?? '';
  try {
    if (ct.includes('application/json')) {
      const b = (await req.json()) as { username?: unknown; password?: unknown };
      username = typeof b.username === 'string' ? b.username : '';
      password = typeof b.password === 'string' ? b.password : '';
    } else {
      const f = await req.formData();
      username = String(f.get('username') ?? '');
      password = String(f.get('password') ?? '');
    }
  } catch {
    return json({ error: 'คำขอไม่ถูกต้อง' }, 400);
  }
  if (!username || !password) return json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' }, 400);
  const user = await authenticate(db(), username, password);
  if (!user) return json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, 401);
  return json({ user, redirect: homeForRole(user.role) }, 200, {
    'set-cookie': sessionCookie(createSession(user), cookieSecure()),
  });
}
