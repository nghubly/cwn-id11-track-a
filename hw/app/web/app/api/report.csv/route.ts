// GET /api/report.csv?date= · ผู้ตรวจทาน · G11: date,unit,total,ok,warn,alert,invalid,error,ok_rate
import { dailyReport, parseDate, toCsv } from '@/lib/report';
import { guardApi } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  const g = guardApi(req, ['reviewer']);
  if (!g.user) return g.res;
  const date = parseDate(new URL(req.url).searchParams.get('date'));
  return new Response(toCsv(await dailyReport(date)), {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="report-${date}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
