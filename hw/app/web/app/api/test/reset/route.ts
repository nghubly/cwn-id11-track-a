// POST /api/test/reset (B07 · DESIGN 7 ส่วนที่ 3) · ตรวจ ENABLE_TEST_API=1 + X-Test-Key ใน handleTestReset
import { handleTestReset } from '../../../../lib/dispatcher';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return handleTestReset(req);
}
