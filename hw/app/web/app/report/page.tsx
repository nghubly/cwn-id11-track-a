// /report (B09 · รวมโดย B14) · รายงานรายวัน G9 · G10 · ปุ่ม CSV ตาม G11 · ผู้ตรวจทานเท่านั้น (G12)
import { dailyReport, parseDate } from '@/lib/report';
import { guardPage } from '@/lib/session';
import ExportCsvLink from './ExportCsvLink';

export const dynamic = 'force-dynamic';

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await guardPage(['reviewer']);
  const date = parseDate((await searchParams).date);
  const data = await dailyReport(date);

  return (
    <main>
      <h1>รายงานรายวัน</h1>
      <form method="get" action="/report">
        <input type="date" name="date" data-testid="report-date" defaultValue={date} />
        <button type="submit">ดูรายงาน</button>{' '}
        <ExportCsvLink date={date} />
      </form>
      <table>
        <thead><tr><th>เขต</th><th>รวม</th><th>OK</th><th>WARN</th><th>ALERT</th><th>INVALID</th><th>ERROR</th><th>อัตราปกติ (%)</th></tr></thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.unit} data-testid="report-row" data-unit={d.unit} data-ok-rate={d.ok_rate} data-alert={d.alert_attr}
                data-total={d.total} data-n-ok={d.ok} data-n-warn={d.warn} data-n-alert={d.alert}
                data-n-invalid={d.invalid} data-n-error={d.error}
                style={d.alert_attr === 'red' ? { color: '#b00020', fontWeight: 600 } : undefined}>
              <td>{d.unit}</td><td>{d.total}</td><td>{d.ok}</td><td>{d.warn}</td><td>{d.alert}</td>
              <td>{d.invalid}</td><td>{d.error}</td><td>{d.ok_rate}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
