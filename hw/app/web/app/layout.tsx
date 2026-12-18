import type { ReactNode } from 'react';
import { pageSession } from '@/lib/session';
import LogoutButton from './LogoutButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'CoolerCheck' };

function BuildStamp() {
  const mode = process.env.AI_MODE || 'mock';
  const parts = [
    process.env.STUDENT_TAG || 'hw-11a-unset',
    `AI_MODE=${mode}`,
    `commit ${(process.env.GIT_COMMIT || 'unknown').slice(0, 7)}`,
    `${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')} UTC`,
  ];
  if (mode === 'gpu' && process.env.VAST_INSTANCE_ID) parts.push(`vast ${process.env.VAST_INSTANCE_ID}`);
  return (
    <footer data-testid="build-stamp" style={{ marginTop: 32, fontSize: 12, color: '#555', borderTop: '1px solid #ddd', paddingTop: 8 }}>
      {parts.join(' · ')}
    </footer>
  );
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const s = await pageSession();
  return (
    <html lang="th">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: '0 auto', maxWidth: 1280, padding: 16 }}>
        <header style={{ display: 'flex', gap: 16, alignItems: 'center', borderBottom: '1px solid #ddd', paddingBottom: 8, marginBottom: 16 }}>
          <strong>CoolerCheck</strong>
          {s?.role === 'submitter' && <a href="/submit">ส่งงาน</a>}
          {(s?.role === 'submitter' || s?.role === 'reviewer') && <a href="/results">ผล</a>}
          {s?.role === 'reviewer' && <a href="/report">รายงาน</a>}
          {s?.role === 'admin' && <a href="/telemetry">สถานะระบบ</a>}
          <span style={{ marginLeft: 'auto' }}>
            {s ? <>{s.username} ({s.role}{s.unit ? ` · ${s.unit}` : ''}) <LogoutButton /></> : <a href="/login">เข้าสู่ระบบ</a>}
          </span>
        </header>
        {children}
        <BuildStamp />
      </body>
    </html>
  );
}
