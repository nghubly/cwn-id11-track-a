// GET /api/report?date=YYYY-MM-DD · ผู้ตรวจทาน · ข้อมูล report-row (G9 · G10)
import { dailyReport, parseDate } from '@/lib/report';
import { guardApi, json } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  const g = guardApi(req, ['reviewer']);
  if (!g.user) return g.res;
  const date = parseDate(new URL(req.url).searchParams.get('date'));
  return json({ date, rows: await dailyReport(date) });
}
