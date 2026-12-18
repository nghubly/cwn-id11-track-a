// Pool กลางของเว็บ (หนึ่งตัวต่อ process · อยู่รอด hot reload)
import { Pool } from 'pg';

const g = globalThis as unknown as { __coolercheckPool?: Pool };

export function db(): Pool {
  g.__coolercheckPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  return g.__coolercheckPool;
}
