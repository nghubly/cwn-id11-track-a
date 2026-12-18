'use client';
// ลิงก์ส่งออก CSV ที่ใช้วันที่ในช่อง report-date ณ ตอนกด (TC-UX-2 · EXPLORATION CH-3-A)
// เดิม href ผูกกับวันที่ของรายงานที่โหลดอยู่ → เปลี่ยนวันที่แล้วกดส่งออกทันทีได้ไฟล์ของวันเดิม
import type { MouseEvent } from 'react';

export default function ExportCsvLink({ date }: { date: string }) {
  const sync = (e: MouseEvent<HTMLAnchorElement>) => {
    const input = e.currentTarget.closest('form')?.elements.namedItem('date');
    const d = input instanceof HTMLInputElement && /^\d{4}-\d{2}-\d{2}$/.test(input.value) ? input.value : date;
    e.currentTarget.href = `/api/report.csv?date=${d}`;
    e.currentTarget.download = `report-${d}.csv`;
  };
  return (
    <a href={`/api/report.csv?date=${date}`} data-testid="report-export-csv" download={`report-${date}.csv`} onClick={sync}>
      ส่งออก CSV
    </a>
  );
}
