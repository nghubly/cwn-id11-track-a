import type { ReactNode } from 'react';
import { guardPage } from '@/lib/session';

export const dynamic = 'force-dynamic';

// G12 ระดับหน้า: ผู้ส่งงาน (เขตตัวเอง) · ผู้ตรวจทาน · ผู้ดูแลระบบ → 403 · ไม่เข้าสู่ระบบ → /login
export default async function ResultsLayout({ children }: { children: ReactNode }) {
  await guardPage(['submitter', 'reviewer']);
  return <>{children}</>;
}
