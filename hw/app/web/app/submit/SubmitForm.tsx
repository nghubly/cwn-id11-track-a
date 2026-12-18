'use client';

import { useRef, useState } from 'react';
import { MAX_BATCH, MAX_FILE_BYTES, MAX_URGENT_BATCH, MIN_BATCH } from '@/lib/rules';

export default function SubmitForm() {
  const input = useRef<HTMLInputElement>(null);
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSend() {
    if (busy) return;
    setError('');
    setOk('');
    const files = Array.from(input.current?.files ?? []);
    // ไม่มีไฟล์ → ปฏิเสธทันที (G1) · ข้ออื่นให้เซิร์ฟเวอร์ตัดสินด้วย lib/rules.ts ตัวเดียวกัน
    if (files.length < MIN_BATCH) {
      setError(`กรุณาเลือกภาพ ${MIN_BATCH}–${MAX_BATCH} ภาพ`);
      return;
    }
    const fd = new FormData();
    for (const f of files) fd.append('files[]', f, f.name);
    fd.append('urgent', urgent ? 'true' : 'false');
    setBusy(true);
    try {
      const r = await fetch('/api/batches', { method: 'POST', body: fd });
      const body = (await r.json().catch(() => ({}))) as { error?: string; count?: number; retryAfter?: number };
      if (r.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!r.ok) {
        const ra = r.headers.get('Retry-After');
        setError((body.error || `ส่งไม่สำเร็จ (HTTP ${r.status})`) + (r.status === 429 && ra ? ` · ลองใหม่ใน ${ra} วินาที` : ''));
        return;
      }
      setOk(`รับแล้ว ${body.count ?? files.length} ภาพ`);
      if (input.current) input.current.value = '';
    } catch {
      setError('เชื่อมต่อระบบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
      <input ref={input} type="file" multiple accept=".jpg,.jpeg,.png" data-testid="submit-files" />
      <label>
        <input type="checkbox" data-testid="submit-urgent" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> งานด่วน
        (ไม่เกิน {MAX_URGENT_BATCH} ภาพ)
      </label>
      <small>ชุดละ {MIN_BATCH}–{MAX_BATCH} ภาพ · JPG หรือ PNG · ไม่เกิน {MAX_FILE_BYTES.toLocaleString('en-US')} ไบต์ต่อภาพ</small>
      <button type="button" data-testid="submit-send" onClick={onSend} disabled={busy}>{busy ? 'กำลังส่ง…' : 'ส่ง'}</button>
      {error && <p role="alert" data-testid="submit-error" style={{ color: '#b00020' }}>{error}</p>}
      {ok && <p role="status" data-testid="submit-ok">{ok}</p>}
    </div>
  );
}
