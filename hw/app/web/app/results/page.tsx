'use client';

import { useCallback, useEffect, useState } from 'react';
import { STATUSES, validateOverride, type FinalStatus, type Status } from '@/lib/rules';

type ResultItem = {
  id: string;
  item_name: string;
  unit: string;
  urgent: boolean;
  status: FinalStatus;
  original_status: FinalStatus | null;
  seq: number | string | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  cola: number | null;
  fanta: number | null;
  sprite: number | null;
};

type ItemsPayload = { items?: ResultItem[] };
type MePayload = { user?: { role?: string }; role?: string };

function errorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') return payload.error;
  return fallback;
}

export default function ResultsPage() {
  const [items, setItems] = useState<ResultItem[]>([]);
  const [reviewer, setReviewer] = useState(false);
  const [loadingError, setLoadingError] = useState('');
  const [selected, setSelected] = useState<ResultItem | null>(null);
  const [status, setStatus] = useState<Status>('OK');
  const [reason, setReason] = useState('');
  const [overrideError, setOverrideError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/items', { cache: 'no-store', signal });
      if (response.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!response.ok) throw new Error('โหลดรายการผลไม่สำเร็จ');
      const payload = await response.json() as ItemsPayload | ResultItem[];
      const rows = Array.isArray(payload) ? payload : payload.items;
      if (!Array.isArray(rows)) throw new Error('รูปแบบข้อมูลผลไม่ถูกต้อง');
      setItems(rows);
      setLoadingError('');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setLoadingError(error instanceof Error ? error.message : 'โหลดรายการผลไม่สำเร็จ');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/auth/me', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) { window.location.assign('/login'); return; }
        if (!response.ok) return;
        const payload = await response.json() as MePayload;
        setReviewer((payload.user?.role ?? payload.role) === 'reviewer');
      })
      .catch(() => undefined);
    void load(controller.signal);
    const timer = window.setInterval(() => { void load(); }, 2000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);

  async function submitOverride(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || saving) return;
    const checked = validateOverride({ status, reason });
    if (!checked.ok) { setOverrideError(checked.error); return; }
    setSaving(true);
    setOverrideError('');
    try {
      const response = await fetch(`/api/items/${encodeURIComponent(selected.id)}/override`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: checked.status, reason: checked.reason }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) { window.location.assign('/login'); return; }
      if (!response.ok) { setOverrideError(errorMessage(payload, 'แก้ผลไม่สำเร็จ')); return; }
      setSelected(null);
      setReason('');
      await load();
    } catch {
      setOverrideError('เชื่อมต่อระบบไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main>
      <h1>ผลการตรวจนับ</h1>
      <p aria-live="polite">{items.length} รายการ · อัปเดตทุก 2 วินาที</p>
      {loadingError && <p role="alert">{loadingError}</p>}
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>ไฟล์</th><th>เขต</th><th>ด่วน</th><th>ลำดับ</th><th>ครั้ง</th><th>Cola</th><th>Fanta</th><th>Sprite</th><th>รวม</th><th>สถานะ</th><th>Upstream</th><th>Request ID</th>{reviewer && <th>การแก้ผล</th>}</tr></thead>
          <tbody>
            {items.map((item) => {
              const countsKnown = item.cola !== null && item.fanta !== null && item.sprite !== null;
              const total = countsKnown ? item.cola! + item.fanta! + item.sprite! : '—';
              return (
                <tr key={item.id} data-testid="result-row" data-item={item.item_name} data-unit={item.unit}
                    data-urgent={String(item.urgent)} data-status={item.status}
                    data-original-status={item.original_status ?? ''} data-seq={item.seq ?? ''}
                    data-attempts={item.attempts} data-upstream={item.upstream ?? ''}
                    data-request-id={item.request_id ?? ''}>
                  <td>{item.item_name}</td><td>{item.unit}</td><td>{String(item.urgent)}</td><td>{item.seq ?? '—'}</td>
                  <td>{item.attempts}</td><td>{item.cola ?? '—'}</td><td>{item.fanta ?? '—'}</td><td>{item.sprite ?? '—'}</td>
                  <td>{total}</td><td>{item.status}</td><td>{item.upstream ?? '—'}</td><td>{item.request_id ?? '—'}</td>
                  {reviewer && <td><button type="button" data-testid="override-open" onClick={() => {
                    setSelected(item); setStatus(item.status === 'ERROR' ? 'OK' : item.status); setReason(''); setOverrideError('');
                  }}>แก้ผล</button></td>}
                </tr>
              );
            })}
            {items.length === 0 && !loadingError && <tr><td colSpan={reviewer ? 13 : 12}>ยังไม่มีรายการ</td></tr>}
          </tbody>
        </table>
      </div>

      {selected && reviewer && (
        <section role="dialog" aria-modal="true" aria-labelledby="override-title">
          <h2 id="override-title">แก้ผล: {selected.item_name}</h2>
          <form onSubmit={submitOverride}>
            <label htmlFor="override-status">สถานะใหม่</label>{' '}
            <select id="override-status" data-testid="override-status" value={status} onChange={(event) => setStatus(event.target.value as Status)}>
              {STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <p><label htmlFor="override-reason">เหตุผล</label></p>
            <textarea id="override-reason" data-testid="override-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
            {overrideError && <p role="alert" data-testid="override-error">{overrideError}</p>}
            <div><button type="submit" data-testid="override-submit" disabled={saving}>{saving ? 'กำลังบันทึก…' : 'บันทึกการแก้ผล'}</button>{' '}
              <button type="button" onClick={() => setSelected(null)}>ยกเลิก</button></div>
          </form>
        </section>
      )}
    </main>
  );
}
