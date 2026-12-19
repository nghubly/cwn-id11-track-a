# TEST-RESULT · CoolerCheck (โหมดจำลอง)

ทดสอบวันที่ 2026-12-15 ใน container `multi-account` หลังทีม agent สร้างครบ 14 บล็อก
(B14 หมดเวลา 600 วินาทีระหว่างรอ E2E จึงไม่ได้เขียนไฟล์นี้ ผลด้านล่างรันซ้ำหลัง run จบ)

> ไฟล์นี้คือผลของระยะ B (B14) เก็บไว้ตามเดิม · ผลทดสอบรอบสุดท้ายของระยะ D อยู่ที่ [`../test/TEST-REPORT.md`](../test/TEST-REPORT.md): 93 TC **ผ่าน 93 / 93** (2026-12-15) · `pytest ai/` ล่าสุดดูส่วนที่ 7 ของ [RUNBOOK-GPU.md](../docs/RUNBOOK-GPU.md)

| ชุดทดสอบ | คำสั่ง | ผล |
|---|---|---|
| health | `curl localhost:3430/api/health` | `{"status":"ok"}` |
| unit (vitest) | `cd web && npx vitest run` | 117 ผ่าน · 8 ข้าม · 0 ล้ม |
| E2E (Playwright) | `cd e2e && BASE_URL=http://localhost:3430 npx playwright test` | 79 ผ่าน · 2 ข้าม · 0 ล้ม (3.1 นาที) |

## ที่ข้าม

- E2E TC-G5-2 · TC-G5-3 (upstream 500 ครั้งเดียว · เวลา 59/60/61 วินาที) ตั้งใจให้ทดสอบเป็น unit test ด้วย upstream ปลอมและเวลาปลอมใน `web/lib/dispatcher.test.ts` เพราะ E2E บังคับ mock ให้ตอบช้า 60 วินาทีไม่ได้
- unit 8 ข้อ `PostgreSQL จริง · pick_next + pgStore` ต้องตั้ง `TEST_DATABASE_URL` (db ใน compose ไม่เปิดพอร์ตออกนอก) ยังไม่ได้รัน

## ยังไม่ได้ตรวจ

- เปิดระบบใหม่จากศูนย์ด้วย 3 คำสั่ง (`cp .env.example .env` · `docker compose up -d --build`) บนเครื่อง host · ระบบที่ทดสอบเป็นชุดที่ B14 เปิดไว้
- `BUG_MODE=1` (ระยะ D5)
