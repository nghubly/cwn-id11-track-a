# DELIVERY · CoolerCheck (ข้อ 10 · แทร็ก A · `hw-11a-lkohsv`)

> [!NOTE]
> ส่วนที่ทำได้ในโหมดจำลองเติมครบแล้ว (ระยะ D) · ช่องที่เขียนว่า **รอเครื่องเช่า** จะเติมหลังรันระยะ M · C · E บน Vast.ai ตาม [docs/RUNBOOK-GPU.md](docs/RUNBOOK-GPU.md)
> ข้อสรุปท้ายเอกสารจะสรุปได้ก็ต่อเมื่อทุกช่องมีผลจริงแล้ว

## 1 · สรุปผู้บริหาร

| ด้าน | สถานะ | หลักฐาน |
|---|---|---|
| ฟังก์ชันเว็บ (โหมดจำลอง) | Test Case **93 / 93 ผ่าน** · ★ ขั้นต่ำ 20 / 20 · G1–G12 · R1–R4 100% | [test/TEST-REPORT.md](test/TEST-REPORT.md) |
| ความสามารถของชุดทดสอบ | `BUG_MODE=1` จับบั๊กลับได้ **3 / 3** (R1 · R4 · G4) | [test/BUG-HUNT.md](test/BUG-HUNT.md) |
| แผนทดสอบ | ผ่านการตรวจไขว้โดย Codex `cyolo1` · ข้อสูง 1 · กลาง 3 แก้ครบ | [test/PLAN-REVIEW.md](test/PLAN-REVIEW.md) |
| บั๊กที่พบและแก้ระหว่างทดสอบ | 1 ข้อ: ลิงก์ CSV ไม่ตามวันที่ที่เลือก (TC-UX-2) → แก้แล้ว | TEST-REPORT ส่วนประวัติการรัน |
| ความแม่นยำของโมเดล (YOLO11s) | **รอเครื่องเช่า** | [results/train/COMPARE.md](results/train/COMPARE.md) |
| Serving · ความจุ · Failover | **รอเครื่องเช่า** | [results/serving/SERVING.md](results/serving/SERVING.md) |
| เว็บต่อ GPU จริง (C1) | **รอเครื่องเช่า** | [results/deploy/E2E.md](results/deploy/E2E.md) |
| ค่าใช้จ่าย | **รอเครื่องเช่า** | [results/cost.md](results/cost.md) |

## 2 · User Story → Requirement → Test Case → ผล

ผลจากรอบสุดท้าย (`BUG_MODE=0` · 2026-12-15) · ✅ = ผ่านทุกข้อในแถว

| User Story | ระดับ | Requirement | Test Case | ผล |
|---|---|---|---|---|
| US-01 เข้าสู่ระบบ | Must | FR-01 · FR-10 · G12 · NFR-05 | TC-AUTH-1 – 7 · TC-SEC-1 · TC-G12-1 – 5 | ✅ 13 / 13 |
| US-02 ส่งเป็นชุด 1–30 | Must | FR-02 · FR-03 · G1 | TC-G1-1 – 5 · TC-UX-1 | ✅ 6 / 6 |
| US-03 ตรวจชนิดและขนาดไฟล์ | Must | FR-02 · G2 | TC-G2-1 – 6 | ✅ 6 / 6 |
| US-04 ชุดด่วน | Must | FR-02 · FR-03 · G3 | TC-G3-1 – 4 | ✅ 4 / 4 |
| US-05 ลำดับ 4 : 1 | Must | FR-04 · G4 | TC-G4-1 – 3 | ✅ 3 / 3 |
| US-06 คิวล้น 429 | Must | FR-02 · FR-09 · G6 | TC-G6-1 – 8 | ✅ 8 / 8 |
| US-07 ลองซ้ำ 3 ครั้ง | Must | FR-04 · FR-12 · G5 | TC-G5-1 · TC-G5-4 (+ unit test UT-G5-2 · UT-G5-3 ใน `web/lib/dispatcher.test.ts`) | ✅ 2 / 2 |
| US-08 สต็อกรวม | Must | FR-05 · FR-14 · R1 | TC-R1-1 – 6 · TC-AI-1 | ✅ 7 / 7 |
| US-09 ยี่ห้อหมด | Must | FR-05 · R2 · G7 | TC-R2-1 – 2 | ✅ 2 / 2 |
| US-10 ยี่ห้อใกล้หมด | Must | FR-05 · R3 | TC-R3-1 – 5 | ✅ 5 / 5 |
| US-11 ภาพใช้ไม่ได้ + ลำดับสถานะ | Must | FR-05 · R4 · G7 | TC-R4-1 – 6 · TC-PRI-1 – 3 | ✅ 9 / 9 |
| US-12 ดูผลเขตตัวเอง | Must | FR-06 · FR-10 · G12 | TC-RES-1 · TC-G12-1 · TC-G12-2 | ✅ 3 / 3 |
| US-13 แก้ผล | Must | FR-07 · FR-10 · G8 · G12 | TC-G8-1 – 6 | ✅ 6 / 6 |
| US-14 รายงานรายวัน | Must | FR-08 · G9 · G10 · G12 | TC-G9-1 – 5 · TC-G10-1 – 3 | ✅ 8 / 8 |
| US-15 CSV | Must | FR-08 · G11 | TC-G11-1 · TC-G11-2 · TC-UX-2 | ✅ 3 / 3 |
| US-16 หน้าสถานะระบบ | Must | FR-09 · FR-10 · G12 | TC-NGX-1 · TC-NGX-2 · TC-AUTH-6 | ✅ 3 / 3 |
| US-17 ความแม่นยำ | Must | FR-05 · FR-14 · FR-15 · NFR-02 · NFR-07 | โหมดจำลอง: TC-MOCK-1 – 4 · TC-AI-1 · TC-DASH-1 – 2 · โมเดลจริง: M3 · C2 (hidden_eval 200 ภาพ) | ✅ 7 / 7 · โมเดลจริง **รอเครื่องเช่า** |
| US-18 ตอบเร็ว | Should | FR-04 · FR-15 · NFR-01 · NFR-04 | C3 ความจุ c1 · c2 · c3 (p95 · throughput) | **รอเครื่องเช่า** |
| US-19 Failover + API key | Should | FR-04 · FR-12 · FR-15 · NFR-03 · NFR-05 | TC-NGX-2 · TC-NGX-3 · TC-NGX-4 · C4 Failover บน GPU | ✅ 3 / 3 (จำลอง) · GPU **รอเครื่องเช่า** |
| US-20 จำนวนแยกยี่ห้อ | Could | FR-05 · FR-06 | TC-MOCK-2 · TC-R1-1 – 6 (คอลัมน์ cola · fanta · sprite) | ✅ |

ทุกเรื่อง Must (US-01 – US-17) มี Test Case ที่มีรหัสและผ่านในโหมดจำลอง

## 3 · ผล Serving (รอเครื่องเช่า)

| ค่า | c1 (GPU 1 ตัว) | c2 | c3 (`least_conn` 8 process) |
|---|---|---|---|
| ความจุ (คำขอพร้อมกันที่ผ่าน SLO) | | | |
| p95 (ms) | | | |
| throughput (req/s) | | | |
| error ระหว่าง Failover | | | |

ค่ามาจาก `results/serving/summary.json` และ [SERVING.md](results/serving/SERVING.md)

## 4 · สิ่งที่ยังไม่ผ่านหรือยังไม่ได้วัด

| รายการ | สถานะ | แผน |
|---|---|---|
| ระยะ M (เทรน · M3) · C (C1–C4) · E1 ค่าใช้จ่าย · E2 teardown | ยังไม่ได้รัน (ต้องเช่าเครื่อง) | [docs/RUNBOOK-GPU.md](docs/RUNBOOK-GPU.md) ส่วน 0–7 · สคริปต์ `ai/rent.sh` ซ้อมทั้งสายกับข้อมูลสังเคราะห์แล้ว |
| GIF ฉาก GPU · `vast_backcheck.mp4` | สคริปต์พร้อม · ซ้อมกับ mock 8 พอร์ตผ่าน | `e2e/gpu-scenes.mjs` ตรวจภาพเอง (82xx `down` ครบภายในวินาทีที่ 45) · `dashboard/backcheck.mjs --dry-run` เบลอครบ 14/14 จุดตรวจ · ความเสี่ยงที่แก้แล้วดู RUNBOOK ส่วนที่ 7 |
| GitHub repo + branch `evidence-live` | ✅ สร้างและ push แล้ว (2026-12-18) | [github.com/nghubly/cwn-id11-track-a](https://github.com/nghubly/cwn-id11-track-a) · `evidence-live` มี `evidence/live/TAG` |
| ชื่อ · รหัสพนักงานในเอกสารส่งงาน | ✅ เติมแล้ว | README.md · submission.json |
| ข้อเสนอเพิ่ม TC-G4-4 (ตรวจแบบคุณสมบัติ) | ข้อเสนอจาก BUG-HUNT | ไม่กระทบ Exit Criteria |

ไม่มี Test Case ที่ไม่ผ่านค้างในรอบสุดท้าย

## 5 · ข้อสรุป

| Exit Criteria (TEST-PLAN ส่วน 5) | ผล |
|---|---|
| 1 · ★ 20 / 20 | ✅ |
| 2 · G/R 100% | ✅ |
| 3 · ≥ 89 / 93 | ✅ 93 / 93 |
| 4 · GIF ≤ 3 MB · รวม ≤ 90 MB | ✅ ใหญ่สุด 2.6 MB · รวม 79.8 MB |
| 5 · `BUG_MODE=1` จับได้ ≥ 3 | ✅ 3 / 3 |
| 6 · ≤ 30 นาที | ✅ 6.4 นาที |

**เว็บ (โหมดจำลอง): ส่งมอบได้** ตาม Exit Criteria ครบ 6 ข้อ

**ทั้งระบบ:** รอผลระยะ M · C · E บนเครื่องเช่า ข้อสรุปสุดท้ายจะเติมเมื่อ COMPARE.md · SERVING.md · E2E.md · cost.md มีค่าจริง

## 6 · ตรวจก่อน push

- [ ] `git ls-files | grep -Ei '\.env$|state\.json|api_key\.conf$|token'` ต้องว่าง (มีได้แค่ `.env.example` · `api_key.conf.example`)
- [ ] `git grep -nE 'ghp_|github_pat_|sk-[A-Za-z0-9]{20}'` ต้องว่าง
- [ ] ภาพ · วิดีโอ เบลออีเมล · ยอดเงิน · API key แล้ว
- [ ] ไม่มีภาพจาก hidden_eval ใน repo (มีแค่ `results/quality/manifest.csv`)
