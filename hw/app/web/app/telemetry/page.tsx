import { guardPage } from '@/lib/session';
import { telemetry } from '@/lib/telemetry';
import AutoRefresh from './AutoRefresh';

export const dynamic = 'force-dynamic';

export default async function TelemetryPage() {
  await guardPage(['admin']);
  const t = await telemetry();
  return (
    <main>
      <h1>สถานะระบบ</h1>
      <AutoRefresh ms={2000} />
      <p>รายการปกติที่รอ (QUEUED + PROCESSING): <strong data-testid="telemetry-pending">{t.pending}</strong></p>
      <table>
        <thead><tr><th>Upstream</th><th>สถานะ</th><th>จำนวนคำตอบ</th></tr></thead>
        <tbody>
          {t.upstreams.map((u) => (
            <tr key={u.upstream} data-testid="upstream-row" data-upstream={u.upstream} data-state={u.state} data-count={u.count}>
              <td>{u.upstream}</td><td>{u.state}</td><td>{u.count}</td>
            </tr>
          ))}
          {t.upstreams.length === 0 && <tr><td colSpan={3}>ยังไม่มีข้อมูลตั้งแต่ reset</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
