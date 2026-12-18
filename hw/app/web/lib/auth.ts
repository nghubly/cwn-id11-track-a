import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string, salt: string, keylen: number, options: { N: number; r: number; p: number },
) => Promise<Buffer>;

export type Role = 'submitter' | 'reviewer' | 'admin';
export interface AuthUser {
  id: number;
  username: string;
  role: Role;
  unit: 'U1' | 'U2' | null;
}
export interface Session extends AuthUser { exp: number }
export type Queryable = {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

export const SESSION_COOKIE = 'coolercheck_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12;
// Generate once per server process when deployment has not supplied a stable secret.
const SESSION_SECRET = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const roles: Role[] = ['submitter', 'reviewer', 'admin'];

function sign(value: string): string {
  return createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

/** Passwords seeded as scrypt$salt$hex-digest (scrypt N=16384, r=8, p=1). */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [scheme, salt, expectedHex] = encoded.split('$');
  if (scheme !== 'scrypt' || !salt || !/^[a-f\d]{128}$/i.test(expectedHex ?? '')) return false;
  try {
    const actual = (await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 })) as Buffer;
    return safeEqual(actual.toString('hex'), expectedHex.toLowerCase());
  } catch {
    return false;
  }
}

/** Look up and verify a database account without returning its password hash. */
export async function authenticate(db: Queryable, username: string, password: string): Promise<AuthUser | null> {
  const result = await db.query<{ id: number; username: string; role: string; unit: string | null; password_hash: string }>(
    'SELECT id, username, role, unit, password_hash FROM users WHERE username = $1 LIMIT 1',
    [username.trim()],
  );
  const row = result.rows[0];
  if (!row || !await verifyPassword(password, row.password_hash) || !roles.includes(row.role as Role)) return null;
  return { id: row.id, username: row.username, role: row.role as Role, unit: row.unit as AuthUser['unit'] };
}

export function createSession(user: AuthUser, now = Date.now()): string {
  const payload: Session = { ...user, exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function readSession(token: string | null | undefined, now = Date.now()): Session | null {
  if (!token) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined || !safeEqual(sign(body), signature)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<Session>;
    if (!Number.isInteger(value.id) || typeof value.username !== 'string' || !roles.includes(value.role as Role) ||
        !Number.isInteger(value.exp) || (value.exp as number) <= Math.floor(now / 1000) ||
        !(value.unit === null || value.unit === 'U1' || value.unit === 'U2')) return null;
    return value as Session;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, secure = process.env.NODE_ENV === 'production'): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure = process.env.NODE_ENV === 'production'): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function sessionFromCookieHeader(cookieHeader: string | null | undefined): Session | null {
  const pair = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!pair) return null;
  try { return readSession(decodeURIComponent(pair.slice(SESSION_COOKIE.length + 1))); }
  catch { return null; }
}

/** Returns 401 for no valid session, 403 for a logged-in user lacking a required role. */
export function requireRole(session: Session | null, allowed: Role | readonly Role[]): { user: Session; status: 200 } | { user: null; status: 401 | 403 } {
  if (!session) return { user: null, status: 401 };
  const accepted = Array.isArray(allowed) ? allowed : [allowed];
  return accepted.includes(session.role) ? { user: session, status: 200 } : { user: null, status: 403 };
}

export function homeForRole(role: Role): '/submit' | '/results' | '/telemetry' {
  return role === 'submitter' ? '/submit' : role === 'reviewer' ? '/results' : '/telemetry';
}
