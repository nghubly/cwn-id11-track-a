'use client';

import { useState } from 'react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string; redirect?: string };
      if (!r.ok) {
        setError(body.error || 'เข้าสู่ระบบไม่สำเร็จ');
        return;
      }
      window.location.assign(body.redirect || '/');
    } catch {
      setError('เชื่อมต่อระบบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>เข้าสู่ระบบ</h1>
      <form onSubmit={onSubmit} style={{ display: 'grid', gap: 8, maxWidth: 320 }}>
        <label>ชื่อผู้ใช้ <input data-testid="login-username" name="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>รหัสผ่าน <input data-testid="login-password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button type="submit" data-testid="login-submit" disabled={busy}>เข้าสู่ระบบ</button>
        {error && <p role="alert" data-testid="login-error" style={{ color: '#b00020' }}>{error}</p>}
      </form>
    </main>
  );
}
