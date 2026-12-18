// GET /api/telemetry · ผู้ดูแลระบบ · pending + upstream (DESIGN 6.5)
import { guardApi, json } from '@/lib/session';
import { telemetry } from '@/lib/telemetry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  const g = guardApi(req, ['admin']);
  if (!g.user) return g.res;
  return json(await telemetry());
}
