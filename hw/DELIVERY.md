# DELIVERY · CoolerCheck (ข้อ 10 · แทร็ก A · `hw-11a-lkohsv`)

> [!NOTE]
> ระยะ D (โหมดจำลอง) รันเมื่อ 2026-12-15 · ระยะ M · C · E รันบน Vast.ai เมื่อ 2026-12-21 (instance `67094352` · RTX 3090 × 2) ตาม [docs/RUNBOOK-GPU.md](docs/RUNBOOK-GPU.md)

## 1 · สรุปผู้บริหาร

| ด้าน | สถานะ | หลักฐาน |
|---|---|---|
| ฟังก์ชันเว็บ (โหมดจำลอง) | Test Case **93 / 93 ผ่าน** · ★ ขั้นต่ำ 20 / 20 · G1–G12 · R1–R4 100% | [test/TEST-REPORT.md](test/TEST-REPORT.md) |
| ความสามารถของชุดทดสอบ | `BUG_MODE=1` จับบั๊กลับได้ **3 / 3** (R1 · R4 · G4) | [test/BUG-HUNT.md](test/BUG-HUNT.md) |
| แผนทดสอบ | ผ่านการตรวจไขว้โดย Codex `cyolo1` · ข้อสูง 1 · กลาง 3 แก้ครบ | [test/PLAN-REVIEW.md](test/PLAN-REVIEW.md) |
| บั๊กที่พบและแก้ระหว่างทดสอบ | 1 ข้อ: ลิงก์ CSV ไม่ตามวันที่ที่เลือก (TC-UX-2) → แก้แล้ว | TEST-REPORT ส่วนประวัติการรัน |
| ความแม่นยำของโมเดล (YOLO11s) | val `status_agreement` baseline 85.6 → **96.1** · `wape_total` 6.6 → **4.6** · ไม่พบ overfitting · ชุดลับ 200/200 error 0 | [results/train/COMPARE.md](results/train/COMPARE.md) |
| Serving · ความจุ · Failover | ความจุ c1 **64** · c2 **32** · c3 **128** ผู้ใช้พร้อมกัน · Failover error **0** | [results/serving/SERVING.md](results/serving/SERVING.md) |
| เว็บต่อ GPU จริง (C1) | 10 / 10 รายการ `request_id` ตรงกับ `nginx_access.log` · กระจายทั้ง 2 GPU | [results/deploy/E2E.md](results/deploy/E2E.md) |
| ค่าใช้จ่าย | **$1.15** (หน้า Billing) · ลบเครื่องแล้ว · ตารางแยกรายการรอ `vast_billing.csv` | [results/cost.md](results/cost.md) |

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
| US-17 ความแม่นยำ | Must | FR-05 · FR-14 · FR-15 · NFR-02 · NFR-07 | โหมดจำลอง: TC-MOCK-1 – 4 · TC-AI-1 · TC-DASH-1 – 2 · โมเดลจริง: M3 · C2 (hidden_eval 200 ภาพ) | ✅ 7 / 7 · โมเดลจริง ✅ val 96.1 · ชุดลับ 200/200 error 0 |
| US-18 ตอบเร็ว | Should | FR-04 · FR-15 · NFR-01 · NFR-04 | C3 ความจุ c1 · c2 · c3 (p95 · throughput) | ✅ วัดครบ 3 แบบ · c3 128 ผู้ใช้ p95 869 ms |
| US-19 Failover + API key | Should | FR-04 · FR-12 · FR-15 · NFR-03 · NFR-05 | TC-NGX-2 · TC-NGX-3 · TC-NGX-4 · C4 Failover บน GPU | ✅ 3 / 3 (จำลอง) · GPU ✅ error 0 |
| US-20 จำนวนแยกยี่ห้อ | Could | FR-05 · FR-06 | TC-MOCK-2 · TC-R1-1 – 6 (คอลัมน์ cola · fanta · sprite) | ✅ |

ทุกเรื่อง Must (US-01 – US-17) มี Test Case ที่มีรหัสและผ่านในโหมดจำลอง

## 3 · ผล Serving (2026-12-21)

| ค่า | c1 (GPU 1 ตัว) | c2 | c3 (`least_conn` 8 process) |
|---|---|---|---|
| ความจุ (คำขอพร้อมกันที่ผ่าน SLO) | 64 | 32 | 128 |
| p95 ที่ความจุ (ms) | 934 | 622 | 869 |
| throughput ที่ความจุ (req/s) | 69.467 | 64.517 | 186.033 |
| error ระหว่าง Failover (N_f = 64) | — | — | 0 ทุกช่วง (5318 · 1237 · 6771 คำขอ) |

คอขวดคืองานฝั่ง CPU ใน process เดียว (GPU 0 ใช้ 30–32% ขณะ c1 ตันที่ ~69 req/s) micro-batching จึงไม่ช่วย ส่วน c3 กระจายเป็น 8 process ได้ 2.7 เท่า

ค่ามาจาก `results/serving/summary.json` และ [SERVING.md](results/serving/SERVING.md)

## 4 · สิ่งที่ยังไม่ผ่านหรือยังไม่ได้วัด

| รายการ | สถานะ | แผน |
|---|---|---|
| ระยะ M · C · E2 teardown | ✅ รันครบ 2026-12-21 · train 11.3 นาที (40 epoch) · recorder `final_push=ok` | ปัญหาที่เจอและแก้ระหว่างรัน (ultralytics 8.4): `loss_items` เป็น dict · `select_on_val` CUDA OOM → แบ่ง predict เป็นชุด · nginx `map_hash_bucket_size` สำหรับ Bearer key ยาว 48 ตัว |
| GIF ฉาก GPU · `vast_backcheck.mp4` | ✅ `gpu-e2e.gif` · `gpu-load.gif` · `gpu-failover.gif` · `vast_backcheck.mp4` (ผู้ส่งงานดูทั้งไฟล์แล้ว) | backcheck ซ่อนกล่องคุกกี้ (ไม่กดยอมรับ) และกรอบแถว instance ครอบทั้งแถวให้ยอดอ่านได้ |
| E1 `vast_billing.csv` · `cost.md` แยกรายการ | รอ export (1–24 ชม. หลังลบเครื่อง 10:33 UTC) | push ขึ้น `evidence-live` แล้วเติม [results/cost.md](results/cost.md) |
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
| 4 · GIF ≤ 3 MB · รวม ≤ 90 MB | ✅ ใหญ่สุด 2.6 MB · รวม 83.8 MB (รวม GIF ฉาก GPU 3 ไฟล์) |
| 5 · `BUG_MODE=1` จับได้ ≥ 3 | ✅ 3 / 3 |
| 6 · ≤ 30 นาที | ✅ 6.4 นาที |

**เว็บ (โหมดจำลอง): ส่งมอบได้** ตาม Exit Criteria ครบ 6 ข้อ

**ทั้งระบบ (GPU จริง): ส่งมอบได้** · โมเดลที่เทรนดีกว่า baseline ทุกตัวชี้วัด · เว็บต่อ GPU จริงครบ 10 รายการ · ความจุ c3 128 ผู้ใช้พร้อมกัน · Failover ไม่มี error · ข้อจำกัดที่รู้: โมเดลนับขาดเมื่อขวดถูกบังจนเห็นแค่ฝา (COMPARE ข้อ 2) และ serving ติดคอขวดฝั่ง CPU (SERVING)

## 6 · ตรวจก่อน push

- [ ] `git ls-files | grep -Ei '\.env$|state\.json|api_key\.conf$|token'` ต้องว่าง (มีได้แค่ `.env.example` · `api_key.conf.example`)
- [ ] `git grep -nE 'ghp_|github_pat_|sk-[A-Za-z0-9]{20}'` ต้องว่าง
- [ ] ภาพ · วิดีโอ เบลออีเมล · ยอดเงิน · API key แล้ว
- [ ] ไม่มีภาพจาก hidden_eval ใน repo (มีแค่ `results/quality/manifest.csv`)
