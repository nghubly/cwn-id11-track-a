// G11 · CSV จาก lib/report.ts (ไม่ต้องใช้ DB)
import { describe, expect, it } from 'vitest';
import { CSV_HEADER, parseDate, toCsv, type ReportRow } from '../lib/report';

const row = (unit: string, ok: number, warn: number, alert: number, invalid: number, error: number, rate: string): ReportRow => ({
  date: '2026-12-17', unit, ok, warn, alert, invalid, error, total: ok + warn + alert + invalid + error,
  ok_rate: rate, alert_attr: 'none',
});

describe('toCsv (G11)', () => {
  it('9 คอลัมน์ตามลำดับ · ตรงตัวอย่าง TEST-DATA', () => {
    const csv = toCsv([row('U1', 7, 2, 1, 2, 1, '70.0'), row('U2', 0, 0, 0, 0, 0, 'NA')]);
    expect(csv.trim().split('\n')).toEqual([
      'date,unit,total,ok,warn,alert,invalid,error,ok_rate',
      '2026-12-17,U1,13,7,2,1,2,1,70.0',
      '2026-12-17,U2,0,0,0,0,0,0,NA',
    ]);
    expect(CSV_HEADER.split(',')).toHaveLength(9);
  });

  it('parseDate รับเฉพาะ YYYY-MM-DD ที่ถูกต้อง', () => {
    expect(parseDate('2026-12-17')).toBe('2026-12-17');
    expect(parseDate("2026-12-17' OR 1=1")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parseDate("2026-12-17' OR 1=1")).not.toBe("2026-12-17' OR 1=1");
  });
});
