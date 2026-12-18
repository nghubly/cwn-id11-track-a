// /telemetry (FR-09 · DESIGN 6.5) · ข้อมูล upstream มาจากตาราง attempts อย่างเดียว
import { db } from './db';

export interface UpstreamRow {
  upstream: string;
  state: 'up' | 'down';
  count: number;
}

export interface Telemetry {
  pending: number;
  upstreams: UpstreamRow[];
}

/** ไม่มีคำตอบจาก upstream ในช่วงนี้ ขณะที่ upstream อื่นมี → down */
export const SILENT_DOWN_SEC = 30;

export async function telemetry(): Promise<Telemetry> {
  const pool = db();
  const [p, u] = await Promise.all([
    pool.query<{ p: number }>(
      "SELECT count(*)::int AS p FROM items WHERE NOT urgent AND status IN ('QUEUED','PROCESSING')",
    ),
    pool.query<{ upstream: string; count: number; last_null: boolean; recent: boolean }>(
      `SELECT a.upstream,
              count(*) FILTER (WHERE a.http_status IS NOT NULL)::int AS count,
              (SELECT b.http_status IS NULL FROM attempts b WHERE b.upstream = a.upstream
                ORDER BY b.started_at DESC, b.id DESC LIMIT 1) AS last_null,
              bool_or(a.http_status IS NOT NULL AND a.started_at > now() - make_interval(secs => $1)) AS recent
         FROM attempts a
        WHERE a.upstream IS NOT NULL
        GROUP BY a.upstream
        ORDER BY a.upstream`,
      [SILENT_DOWN_SEC],
    ),
  ]);
  const anyRecent = u.rows.some((r) => r.recent);
  return {
    pending: p.rows[0]?.p ?? 0,
    upstreams: u.rows.map((r) => ({
      upstream: r.upstream,
      count: r.count,
      state: r.last_null || (!r.recent && anyRecent) ? 'down' : 'up',
    })),
  };
}
