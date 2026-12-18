// รัน migration และ seed บัญชีตอนเว็บเริ่ม (DESIGN 7 ส่วนที่ 1) · เรียกจาก instrumentation.ts ก่อน startDispatcher
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from './db';

export const SEED_USERS = [
  { username: 'staff1', role: 'submitter', unit: 'U1' },
  { username: 'staff2', role: 'submitter', unit: 'U2' },
  { username: 'reviewer1', role: 'reviewer', unit: null },
  { username: 'admin1', role: 'admin', unit: null },
] as const;

/** รูปแบบเดียวกับ verifyPassword ใน lib/auth.ts: scrypt$salt$hex (N=16384, r=8, p=1, 64 ไบต์) */
export function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(`scrypt$${salt}$${key.toString('hex')}`);
    });
  });
}

/** รหัสผ่านทดสอบใช้ได้เฉพาะโหมดจำลอง · โหมด GPU ต้องตั้ง SEED_PASSWORD เอง */
function seedPassword(): string | null {
  if (process.env.SEED_PASSWORD) return process.env.SEED_PASSWORD;
  return (process.env.AI_MODE ?? 'mock') === 'mock' ? 'Hw-test-pass' : null;
}

const g = globalThis as unknown as { __coolercheckReady?: Promise<void>; __coolercheckReadyDone?: boolean };

async function runOnce(): Promise<void> {
  const dir = path.join(process.cwd(), 'db', 'migrations');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  // advisory lock กัน process หลายตัวรัน migration พร้อมกัน
  const client = await db().connect();
  try {
    await client.query('SELECT pg_advisory_lock(424242)');
    for (const f of files) await client.query(await readFile(path.join(dir, f), 'utf8'));
    const pw = seedPassword();
    if (pw) {
      for (const u of SEED_USERS) {
        const exists = await client.query('SELECT 1 FROM users WHERE username = $1', [u.username]);
        if (exists.rowCount) continue;
        await client.query(
          'INSERT INTO users (username, password_hash, role, unit) VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING',
          [u.username, await hashPassword(pw), u.role, u.unit],
        );
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(424242)').catch(() => {});
    client.release();
  }
}

/** ลองจน DB พร้อม (ทุก 1 วินาที) · เรียกซ้ำได้ คืน promise เดิม */
export function ensureReady(): Promise<void> {
  g.__coolercheckReady ??= (async () => {
    for (let i = 0; ; i++) {
      try {
        await runOnce();
        g.__coolercheckReadyDone = true;
        console.log('[bootstrap] migrations + seed done');
        return;
      } catch (e) {
        if (i % 10 === 0) console.warn('[bootstrap] DB not ready, retrying:', (e as Error).message);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  })();
  return g.__coolercheckReady;
}

export const isReady = (): boolean => g.__coolercheckReadyDone === true;
