# TEST-REPORT · CoolerCheck (D4)

| รายการ | ค่า |
|---|---|
| ระบบ | ป้าย `hw-11a-lkohsv` · `AI_MODE=mock` · `BUG_MODE=0` · ขึ้นด้วย 3 คำสั่ง (`cp .env.example .env` · `docker compose up -d --build`) |
| เครื่องมือ | Playwright 1.66 · Chromium · worker เดียว · สคริปต์ [`e2e/coolercheck.spec.ts`](e2e/coolercheck.spec.ts) |
| แผน | [TEST-PLAN.md](TEST-PLAN.md) 93 ข้อ (หลังแก้ตาม [PLAN-REVIEW.md](PLAN-REVIEW.md)) |
| รอบสุดท้าย | 2026-12-15 · 89 เทสต์ = 93 TC · **ผ่าน 93 / 93** · เวลา 6.4 นาที · ผลดิบ [`evidence/runs/round2-results.json`](evidence/runs/round2-results.json) |
| GIF | 93 ไฟล์ใน [`hw/evidence/gif/`](../evidence/gif/) · 10 fps · กว้าง 960 · ยาวสุด 19.5 วินาที · ใหญ่สุด 2.6 MB · รวม 79.8 MB |

คำสั่งที่ใช้รัน:

```bash
cd hw/app/e2e   # หรือ hw/test/e2e (สคริปต์หา APP_DIR เอง)
E2E_VIDEO_DIR=/tmp/cc-video PLAYWRIGHT_JSON_OUTPUT_NAME=results.json npx playwright test --reporter=list,json
python3 ../../test/tools/make_gifs.py /tmp/cc-video ../../evidence/gif
python3 ../../test/tools/results_table.py results.json --gif-dir ../evidence/gif
```

GIF แต่ละไฟล์ทำจากวิดีโอทุกหน้าที่เทสต์เปิด แล้วต่อท้ายด้วยการ์ดผล (ชื่อ TC · PASSED/FAILED · เวลา) จึงเห็นการทำงานจริงก่อนผล ถ้ายาวเกิน 20 วินาทีจะเร่งความเร็ว (setpts) และไม่ตัดเฟรมทิ้ง
TC ที่อยู่ในเทสต์เดียวกัน (TC-G6-3 · 4 · 5 · 7 · 8) ใช้ GIF เดียวกัน

## ประวัติการรันและการจัดสาเหตุ

| รอบ | ขอบเขต | ผล | ข้อที่ไม่ผ่าน | สาเหตุ | การแก้ |
|---|---|---|---|---|---|
| 1 | ทั้งชุด 85 เทสต์ (89 TC ก่อน PLAN-REVIEW) | 84 / 85 | TC-UX-2: เปลี่ยนวันที่ในช่องแล้วกด "ส่งออก CSV" ทันที ได้ไฟล์ของวันที่เดิม (คาด `2026-12-14` ได้ `2026-12-15`) | **เว็บผิด** (พบใน EXPLORATION CH-3-A) | ลิงก์ CSV อ่านวันที่จากช่อง `report-date` ตอนกด → [`web/app/report/ExportCsvLink.tsx`](../app/web/app/report/ExportCsvLink.tsx) แล้ว build เว็บใหม่ |
| 1b | เฉพาะ 5 ข้อใหม่ (TC-UX-2 + 4 ข้อจาก PLAN-REVIEW) | 4 / 5 | TC-RES-1: ส่งชุดด่วน 30 ภาพเพื่อหนีเพดาน G6 แต่ถูกปฏิเสธ 400 G3 (ชุดด่วน ≤ 5) | **สคริปต์ผิด** (ระบบทำถูกตาม G3) | เปลี่ยนเป็นชุดปกติ ส่ง 180 รายการ รอให้คิวว่าง แล้วส่งอีก 120 |
| 2 | ทั้งชุด 89 เทสต์ (93 TC) + วิดีโอ | **89 / 89** | — | — | — |

ในทุกรอบไม่มีข้อที่จัดเป็น **แผนผิด** (ผลคาดในแผนถูกทุกข้อ ซึ่ง Codex คำนวณซ้ำยืนยันไว้ใน PLAN-REVIEW)
ผลดิบของรอบ 1 อยู่ที่ [`evidence/runs/round1-results.json`](evidence/runs/round1-results.json)

## Exit Criteria (TEST-PLAN ส่วน 5)

| ข้อ | เกณฑ์ | ผล | ผ่าน |
|---|---|---|---|
| 1 | ★ ผ่าน 20 / 20 | 20 / 20 | ✅ |
| 2 | G1–G12 · R1–R4 ผ่าน 100% ในรอบสุดท้าย | 100% | ✅ |
| 3 | ทั้งแผน ≥ 89 / 93 · ข้อที่ไม่ผ่านจัดสาเหตุแล้ว | 93 / 93 | ✅ |
| 4 | GIF ทุกข้อ ≤ 3 MB · รวม ≤ 90 MB | 93 ไฟล์ · ใหญ่สุด 2.6 MB · รวม 79.8 MB | ✅ |
| 5 | `BUG_MODE=1` จับได้ ≥ 3 กติกา | จับได้ 3 / 3 (R1 · R4 · G4) → [BUG-HUNT.md](BUG-HUNT.md) | ✅ |
| 6 | รันทั้งชุด ≤ 30 นาที | 6.4 นาที | ✅ |

★ = TC-R1-1 – 6 · TC-R2-1 · TC-R3-1 – 4 · TC-R4-1 – 6 · TC-PRI-1 – 2 · TC-MOCK-1 ผ่านทั้งหมด

## ผลรายข้อ (รอบสุดท้าย)

| TC | ผล | วินาที | GIF | ข้อความแรกของ error |
|---|---|---|---|---|
| TC-AI-1 | ✅ ผ่าน | 4.1 | [GIF](../evidence/gif/TC-AI-1.gif) |  |
| TC-AUTH-1 | ✅ ผ่าน | 1.8 | [GIF](../evidence/gif/TC-AUTH-1.gif) |  |
| TC-AUTH-2 | ✅ ผ่าน | 1.9 | [GIF](../evidence/gif/TC-AUTH-2.gif) |  |
| TC-AUTH-3 | ✅ ผ่าน | 2.0 | [GIF](../evidence/gif/TC-AUTH-3.gif) |  |
| TC-AUTH-4 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-AUTH-4.gif) |  |
| TC-AUTH-5 | ✅ ผ่าน | 2.0 | [GIF](../evidence/gif/TC-AUTH-5.gif) |  |
| TC-AUTH-6 | ✅ ผ่าน | 2.0 | [GIF](../evidence/gif/TC-AUTH-6.gif) |  |
| TC-AUTH-7 | ✅ ผ่าน | 3.8 | [GIF](../evidence/gif/TC-AUTH-7.gif) |  |
| TC-DASH-1 | ✅ ผ่าน | 3.4 | [GIF](../evidence/gif/TC-DASH-1.gif) |  |
| TC-DASH-2 | ✅ ผ่าน | 3.4 | [GIF](../evidence/gif/TC-DASH-2.gif) |  |
| TC-G1-1 | ✅ ผ่าน | 2.7 | [GIF](../evidence/gif/TC-G1-1.gif) |  |
| TC-G1-2 | ✅ ผ่าน | 3.8 | [GIF](../evidence/gif/TC-G1-2.gif) |  |
| TC-G1-3 | ✅ ผ่าน | 6.0 | [GIF](../evidence/gif/TC-G1-3.gif) |  |
| TC-G1-4 | ✅ ผ่าน | 6.2 | [GIF](../evidence/gif/TC-G1-4.gif) |  |
| TC-G1-5 | ✅ ผ่าน | 2.7 | [GIF](../evidence/gif/TC-G1-5.gif) |  |
| TC-G2-1 | ✅ ผ่าน | 4.3 | [GIF](../evidence/gif/TC-G2-1.gif) |  |
| TC-G2-2 | ✅ ผ่าน | 4.3 | [GIF](../evidence/gif/TC-G2-2.gif) |  |
| TC-G2-3 | ✅ ผ่าน | 3.1 | [GIF](../evidence/gif/TC-G2-3.gif) |  |
| TC-G2-4 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-G2-4.gif) |  |
| TC-G2-5 | ✅ ผ่าน | 2.7 | [GIF](../evidence/gif/TC-G2-5.gif) |  |
| TC-G2-6 | ✅ ผ่าน | 2.7 | [GIF](../evidence/gif/TC-G2-6.gif) |  |
| TC-G3-1 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-G3-1.gif) |  |
| TC-G3-2 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-G3-2.gif) |  |
| TC-G3-3 | ✅ ผ่าน | 2.7 | [GIF](../evidence/gif/TC-G3-3.gif) |  |
| TC-G3-4 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-G3-4.gif) |  |
| TC-G4-1 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G4-1.gif) |  |
| TC-G4-2 | ✅ ผ่าน | 4.9 | [GIF](../evidence/gif/TC-G4-2.gif) |  |
| TC-G4-3 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-G4-3.gif) |  |
| TC-G5-1 | ✅ ผ่าน | 6.0 | [GIF](../evidence/gif/TC-G5-1.gif) |  |
| TC-G5-4 | ✅ ผ่าน | 7.8 | [GIF](../evidence/gif/TC-G5-4.gif) |  |
| TC-G6-1 | ✅ ผ่าน | 4.2 | [GIF](../evidence/gif/TC-G6-1.gif) |  |
| TC-G6-2 | ✅ ผ่าน | 4.9 | [GIF](../evidence/gif/TC-G6-2.gif) |  |
| TC-G6-3 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G6-3.gif) |  |
| TC-G6-4 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G6-4.gif) |  |
| TC-G6-5 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G6-5.gif) |  |
| TC-G6-6 | ✅ ผ่าน | 3.6 | [GIF](../evidence/gif/TC-G6-6.gif) |  |
| TC-G6-7 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G6-7.gif) |  |
| TC-G6-8 | ✅ ผ่าน | 8.0 | [GIF](../evidence/gif/TC-G6-8.gif) |  |
| TC-G8-1 | ✅ ผ่าน | 20.4 | [GIF](../evidence/gif/TC-G8-1.gif) |  |
| TC-G8-2 | ✅ ผ่าน | 4.4 | [GIF](../evidence/gif/TC-G8-2.gif) |  |
| TC-G8-3 | ✅ ผ่าน | 4.5 | [GIF](../evidence/gif/TC-G8-3.gif) |  |
| TC-G8-4 | ✅ ผ่าน | 20.5 | [GIF](../evidence/gif/TC-G8-4.gif) |  |
| TC-G8-5 | ✅ ผ่าน | 5.2 | [GIF](../evidence/gif/TC-G8-5.gif) |  |
| TC-G8-6 | ✅ ผ่าน | 4.5 | [GIF](../evidence/gif/TC-G8-6.gif) |  |
| TC-G9-1 | ✅ ผ่าน | 6.7 | [GIF](../evidence/gif/TC-G9-1.gif) |  |
| TC-G9-2 | ✅ ผ่าน | 6.7 | [GIF](../evidence/gif/TC-G9-2.gif) |  |
| TC-G9-3 | ✅ ผ่าน | 4.3 | [GIF](../evidence/gif/TC-G9-3.gif) |  |
| TC-G9-4 | ✅ ผ่าน | 4.5 | [GIF](../evidence/gif/TC-G9-4.gif) |  |
| TC-G9-5 | ✅ ผ่าน | 4.6 | [GIF](../evidence/gif/TC-G9-5.gif) |  |
| TC-G10-1 | ✅ ผ่าน | 8.9 | [GIF](../evidence/gif/TC-G10-1.gif) |  |
| TC-G10-2 | ✅ ผ่าน | 4.4 | [GIF](../evidence/gif/TC-G10-2.gif) |  |
| TC-G10-3 | ✅ ผ่าน | 6.8 | [GIF](../evidence/gif/TC-G10-3.gif) |  |
| TC-G11-1 | ✅ ผ่าน | 6.4 | [GIF](../evidence/gif/TC-G11-1.gif) |  |
| TC-G11-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-G11-2.gif) |  |
| TC-G12-1 | ✅ ผ่าน | 4.7 | [GIF](../evidence/gif/TC-G12-1.gif) |  |
| TC-G12-2 | ✅ ผ่าน | 3.0 | [GIF](../evidence/gif/TC-G12-2.gif) |  |
| TC-G12-3 | ✅ ผ่าน | 4.8 | [GIF](../evidence/gif/TC-G12-3.gif) |  |
| TC-G12-4 | ✅ ผ่าน | 2.2 | [GIF](../evidence/gif/TC-G12-4.gif) |  |
| TC-G12-5 | ✅ ผ่าน | 1.9 | [GIF](../evidence/gif/TC-G12-5.gif) |  |
| TC-MOCK-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-MOCK-1.gif) |  |
| TC-MOCK-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-MOCK-2.gif) |  |
| TC-MOCK-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-MOCK-3.gif) |  |
| TC-MOCK-4 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-MOCK-4.gif) |  |
| TC-NGX-1 | ✅ ผ่าน | 6.5 | [GIF](../evidence/gif/TC-NGX-1.gif) |  |
| TC-NGX-2 | ✅ ผ่าน | 19.6 | [GIF](../evidence/gif/TC-NGX-2.gif) |  |
| TC-NGX-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-NGX-3.gif) |  |
| TC-NGX-4 | ✅ ผ่าน | 3.9 | [GIF](../evidence/gif/TC-NGX-4.gif) |  |
| TC-PRI-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-PRI-1.gif) |  |
| TC-PRI-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-PRI-2.gif) |  |
| TC-PRI-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-PRI-3.gif) |  |
| TC-R1-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R1-1.gif) |  |
| TC-R1-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R1-2.gif) |  |
| TC-R1-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R1-3.gif) |  |
| TC-R1-4 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R1-4.gif) |  |
| TC-R1-5 | ✅ ผ่าน | 2.2 | [GIF](../evidence/gif/TC-R1-5.gif) |  |
| TC-R1-6 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R1-6.gif) |  |
| TC-R2-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R2-1.gif) |  |
| TC-R2-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R2-2.gif) |  |
| TC-R3-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R3-1.gif) |  |
| TC-R3-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R3-2.gif) |  |
| TC-R3-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R3-3.gif) |  |
| TC-R3-4 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R3-4.gif) |  |
| TC-R3-5 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R3-5.gif) |  |
| TC-R4-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-1.gif) |  |
| TC-R4-2 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-2.gif) |  |
| TC-R4-3 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-3.gif) |  |
| TC-R4-4 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-4.gif) |  |
| TC-R4-5 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-5.gif) |  |
| TC-R4-6 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-R4-6.gif) |  |
| TC-RES-1 | ✅ ผ่าน | 13.5 | [GIF](../evidence/gif/TC-RES-1.gif) |  |
| TC-SEC-1 | ✅ ผ่าน | 2.1 | [GIF](../evidence/gif/TC-SEC-1.gif) |  |
| TC-UX-1 | ✅ ผ่าน | 5.3 | [GIF](../evidence/gif/TC-UX-1.gif) |  |
| TC-UX-2 | ✅ ผ่าน | 4.3 | [GIF](../evidence/gif/TC-UX-2.gif) |  |

รวม 93 TC · ผ่าน 93 · ไม่ผ่าน 0 · ข้าม 0
