// รายงานรายวัน (G9 · G10 · G11) · ใช้ร่วมกันทั้งหน้า /report · GET /api/report · GET /api/report.csv
import { db } from './db';
import { alertAttr, okRateText, REPORT_TIMEZONE } from './rules';

export const UNITS = ['U1', 'U2'] as const;
export const CSV_HEADER = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate';

export interface ReportRow {
  date: string;
  unit: string;
  total: number;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  ok_rate: string;
  alert_attr: 'red' | 'none';
}

export const todayBangkok = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIMEZONE }).format(new Date());

export function parseDate(q: string | null | undefined): string {
  return q && /^\d{4}-\d{2}-\d{2}$/.test(q) && !Number.isNaN(Date.parse(q)) ? q : todayBangkok();
}

/** ใช้สถานะหลังแก้ (items.status) · นับเฉพาะสถานะสุดท้าย · วันที่ตาม Asia/Bangkok */
export async function dailyReport(date: string): Promise<ReportRow[]> {
  const { rows } = await db().query<{ unit: string; status: string; n: string }>(
    `SELECT unit, status, count(*) AS n FROM items
      WHERE (created_at AT TIME ZONE '${REPORT_TIMEZONE}')::date = $1::date
        AND status IN ('OK','WARN','ALERT','INVALID','ERROR')
      GROUP BY unit, status`,
    [date],
  );
  return UNITS.map((unit) => {
    const c = { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 };
    for (const r of rows) if (r.unit === unit) c[r.status.toLowerCase() as keyof typeof c] = Number(r.n);
    return {
      date,
      unit,
      total: c.ok + c.warn + c.alert + c.invalid + c.error,
      ...c,
      ok_rate: okRateText(c),
      alert_attr: alertAttr(c),
    };
  });
}

export function toCsv(rows: ReportRow[]): string {
  const lines = rows.map((r) =>
    [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.ok_rate].join(','),
  );
  return [CSV_HEADER, ...lines].join('\n') + '\n';
}
