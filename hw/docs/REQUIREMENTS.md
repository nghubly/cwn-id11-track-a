# Software Requirements Specification · CoolerCheck (ข้อ 10 · แทร็ก A)

**ระบบ:** CoolerCheck — นับขวด `cola` · `fanta` · `sprite` จากภาพกล้องในตู้แช่ แล้วแปลงเป็นสถานะ
**แทร็ก:** A (YOLO11s Fine-tune · FastAPI Micro-batching · NGINX `least_conn` บน 1 โหนด × 2 GPU)
**เลขผู้สอบ:** 11 · **ป้ายเครื่อง (`tag`):** `hw-11a-<nonce6>` · **SEED:** คำนวณจาก nonce ตามสูตรโจทย์กลาง (เติมเมื่อได้ nonce วัน T0)
**อ้างอิง:** [USER-STORIES.md](USER-STORIES.md) · [PROBLEM.md](PROBLEM.md) · README.md ของโจทย์กลาง

---

## 1. Functional Requirements (FR)

| รหัส | ชื่อ | รายละเอียด |
|---|---|---|
| **FR-01** | เข้าสู่ระบบ | หน้า `/login` และ `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` · session cookie `HttpOnly` · รหัสผิดแสดง `login-error` · หลังเข้าสู่ระบบพาไปหน้าตามบทบาท (ผู้ส่งงาน `/submit` · ผู้ตรวจทาน `/results` · ผู้ดูแลระบบ `/telemetry`) |
| **FR-02** | ส่งภาพเป็นชุด | `/submit` และ `POST /api/batches` (multipart: `files[]`, `urgent`) · ตรวจ G1 · G2 · G3 · G6 ในธุรกรรมเดียว ผิดข้อใดปฏิเสธทั้งชุด ไม่บันทึกแถวใด แสดงเหตุผลใน `submit-error` · G6 ตอบ HTTP 429 พร้อม `Retry-After` |
| **FR-03** | Outbox ใน PostgreSQL | ชุดที่ผ่านบันทึก 1 แถวต่อ 1 ภาพในตาราง `items` สถานะ `QUEUED` · `attempts = 0` · `seq = NULL` · `urgent` · `unit` ของผู้ส่ง · `created_at` (เวลา UTC ใช้แปลงเป็นวันที่ตาม Asia/Bangkok) · ไฟล์ภาพเก็บใน volume |
| **FR-04** | Dispatcher | หยิบรายการจาก Outbox ตาม G4 (`FOR UPDATE SKIP LOCKED` ใต้ lock ของ `dispatch_state`) · กำหนด `seq` ครั้งแรกที่หยิบ · ส่ง `POST {AI_BASE_URL}/v1/detect` พร้อม `Authorization: Bearer <AI_API_KEY>` · บันทึก `X-Request-Id` และ `X-Upstream` จากคำตอบ · ลองซ้ำตาม G5 · หยุด/เปิดได้ด้วย `POST /api/test/dispatcher` |
| **FR-05** | แปลงผลของโมเดลเป็นสถานะ | จาก `raw.boxes` นับกรอบที่ `conf ≥ conf_threshold` แยก `coca-cola`→`cola` · `fanta` · `sprite` ได้ `answer` แล้วคิด T · N และสถานะตาม R1–R4 + G7 ด้วยโมดูลกติกาเดียว (`web/lib/rules.ts`) ใช้ทั้งโหมดจำลองและโหมด GPU |
| **FR-06** | หน้าแสดงผล `/results` | ทุกรายการที่มีสิทธิ์เห็นในหน้าเดียว (≥ 300 แถว ไม่แบ่งหน้า) ใหม่อยู่บน · แสดงชื่อไฟล์ · cola · fanta · sprite · T · สถานะ · `result-row` พร้อมแอตทริบิวต์ `data-*` 9 ตัวตาม [DESIGN ส่วน 7 ส่วนที่ 4](DESIGN.md#ส่วนที่-4--หน้าเว็บ--data-testid--แอตทริบิวต์) |
| **FR-07** | แก้ผล | ปุ่ม `override-open` เฉพาะผู้ตรวจทาน · กล่องโต้ตอบ `override-status` · `override-reason` · `override-submit` · `override-error` · `POST /api/items/{id}/override` ตรวจ G8 · เก็บประวัติในตาราง `overrides` แบบเพิ่มอย่างเดียว · `original_status` ไม่เปลี่ยน |
| **FR-08** | รายงานรายวัน `/report` | `report-date` (ค่าเริ่มต้นวันนี้ Asia/Bangkok) · `report-row` 1 แถวต่อเขต (`U1`, `U2`) ตาม G9 · G10 · `report-export-csv` ดาวน์โหลด `GET /api/report.csv?date=` ตาม G11 |
| **FR-09** | สถานะระบบ `/telemetry` | `telemetry-pending` = จำนวนรายการปกติ `QUEUED` + `PROCESSING` · `upstream-row` 1 แถวต่อ upstream ตาม DESIGN ส่วน 7 ส่วนที่ 4 และ 6.5 |
| **FR-10** | สิทธิ์ (RBAC) | ตรวจทั้งระดับหน้า (กลับ `/login` หรือ 403) และระดับ API (401/403) ตาม G12 |
| **FR-11** | `build-stamp` และ health | ท้ายทุกหน้าแสดง `STUDENT_TAG` · `AI_MODE` · commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ · instance id ของ Vast.ai (โหมด GPU) · `GET /api/health` ตอบ 200 `{"status":"ok"}` เมื่อเว็บและฐานข้อมูลพร้อม |
| **FR-12** | โหมดจำลองและ API ทดสอบ | `AI_MODE=mock`: container `nginx` + `mock-ai-0` + `mock-ai-1` ใช้ API contract เดียวกับ GPU · ผลมาจากชื่อไฟล์ `a<cola>_f<fanta>_s<sprite>` (ค่าตั้งต้น `a8_f8_s8`) · `poison` → 500 ทุกครั้ง · `fail2` → 500 ใน 2 ครั้งแรก · หน่วง `MOCK_DELAY_MS` · `POST /api/test/reset` และ `POST /api/test/dispatcher` เมื่อ `ENABLE_TEST_API=1` และมี `X-Test-Key` |
| **FR-13** | `BUG_MODE=1` | ทำให้กติกาผิดที่ค่าขอบ 3 ข้อตาม `BUGS-SECRET.md` จากไฟล์ `web/lib/rules.ts` ไฟล์เดียว ไม่มีคำใบ้บนหน้าเว็บ |
| **FR-14** | เตรียมข้อมูลและเทรน (`ai/train/`) | ดาวน์โหลด `soda-bottles` รุ่น 4 (YOLO) ด้วย `ROBOFLOW_API_KEY` · ใช้ Training Set 1,547 ภาพ และ Validation Set 486 ภาพ **ไม่แตะ Test Set** · `split.json` · `data.yaml` · `DATA-CARD.md` · เทรน `yolo11s.pt` ≥ 10 epoch ด้วย `SEED` ในช่วง `train` ≤ 60 นาที · บันทึก `baseline.pt` เมื่อจบ epoch 3 และ `best.pt` · `train-log.csv` ทุก step · `val-log.csv` ทุก epoch · เลือก `imgsz` และ `conf_threshold` จาก validation เท่านั้น |
| **FR-15** | Serving และการวัด (`ai/serve/` · `ai/eval/` · `ai/loadgen/`) | FastAPI micro-batching พอร์ต `8101–8104` (`CUDA_VISIBLE_DEVICES=0`) และ `8201–8204` (`CUDA_VISIBLE_DEVICES=1`) หลัง NGINX 1.27 พอร์ต 8080 · สคริปต์วัดคุณภาพ (`baseline_predictions.jsonl` · `predictions.jsonl` · `val_predictions.jsonl`) · `loadgen` แบบ c1 · c2 · c3 (`loadgen_raw.jsonl` · `summary.json`) · Failover (`failover_timeline.json`) |
| **FR-16** | Live Training Dashboard (`app/dashboard/`) | หน้า 1280 × 720 มี 4 ช่อง (Vast.ai Instances · `nvidia-smi` · กราฟ loss/metric · ความคืบหน้า eval) + นาฬิกา UTC · nonce · commit · phase · สคริปต์ Playwright จับภาพทุก 20 วินาที เบลออีเมล ยอดเงิน และ API key |

---

## 2. Business Rules (BR) — G1–G12 และ R1–R4 (16 ข้อ)

นิยาม: `T = cola + fanta + sprite` · `N = min(cola, fanta, sprite)` · ค่าร้อยละเทียบด้วยจำนวนเต็ม · ความยาวข้อความนับเป็น Unicode code point หลังตัดช่องว่างหัวท้าย

### 2.1 กติกากลาง G1–G12

| รหัส | เรื่อง | กติกา | ค่าขอบ 3 จุด (ต่ำกว่าเส้น · เท่ากับเส้น · สูงกว่าเส้น) |
|---|---|---|---|
| **G1** | ขนาดชุด | ชุดละ 1–30 ภาพ นอกช่วงนี้ปฏิเสธทั้งชุด | • เส้นบน 30: 29 → รับ · 30 → รับ · 31 → ปฏิเสธ<br>• เส้นล่าง 1: 0 → ปฏิเสธ · 1 → รับ · 2 → รับ |
| **G2** | ชนิดและขนาดภาพ | JPG หรือ PNG (ตรวจ magic bytes) ขนาด ≤ 5 × 1024 × 1024 = 5,242,880 ไบต์ มีภาพใดผิด ปฏิเสธทั้งชุด | • เส้นขนาด: 5,242,879 → รับ · 5,242,880 → รับ · 5,242,881 → ปฏิเสธ<br>• ชนิด: JPG → รับ · PNG → รับ · GIF/TXT → ปฏิเสธ |
| **G3** | งานด่วน | ติ๊กด่วนได้ทั้งชุด ชุดด่วนมีได้ไม่เกิน 5 ภาพ | • เส้น 5: 4 → รับ · 5 → รับ · 6 → ปฏิเสธทั้งชุด |
| **G4** | ลำดับ 4 : 1 | หยิบด่วนก่อนปกติ · เมื่อมีปกติรอ หยิบด่วนติดกันได้ไม่เกิน 4 รายการ รายการถัดไปต้องเป็นปกติ · กลุ่มเดียวกันเรียงตามเวลาที่รับ · วัดจาก `data-seq` | • ด่วนติดกัน 3 (มีปกติรอ) → ถัดไปเป็นด่วนได้ · ติดกัน 4 → ถัดไปต้องเป็นปกติ · ติดกัน 5 → ผิดกติกา<br>• ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้ |
| **G5** | ลองซ้ำ 3 ครั้ง | ไม่สำเร็จ = HTTP ≠ 200 · เกิน 60 วินาที · เชื่อมต่อไม่ได้ · ส่งรวมไม่เกิน 3 ครั้ง · ไม่สำเร็จครบ 3 ครั้ง → `ERROR` · ส่งรายการนั้นใหม่ได้ | • ล้มเหลว 1 ครั้งแล้วสำเร็จ → ผลปกติ `attempts=2` · ล้มเหลว 2 ครั้งแล้วสำเร็จ → ผลปกติ `attempts=3` · ล้มเหลว 3 ครั้ง → `ERROR` `attempts=3`<br>• เวลาตอบ 59 / 60 / 61 วินาที → สำเร็จ / สำเร็จ / ไม่สำเร็จ |
| **G6** | เพดาน 429 | P = รายการปกติ `QUEUED` + `PROCESSING` ทั้งระบบ · รับชุดปกติขนาด n เมื่อ P + n ≤ 200 · เกิน → 429 + `Retry-After` = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) · ชุดด่วนไม่นับและไม่ถูกปฏิเสธ | • P + n = 199 → รับ · 200 → รับ · 201 → 429 `Retry-After: 60`<br>• เกิน 8 / 9 / 17 (P + n = 208 / 209 / 217) → 60 / 120 / 180 วินาที |
| **G7** | ลำดับสถานะ | เข้าหลายเงื่อนไขใช้สถานะที่สำคัญที่สุด `INVALID` > `ALERT` > `WARN` > `OK` | • `a0_f0_s0` (R2 + R4) → `INVALID` · `a3_f3_s3` (T 9, N 3) → `ALERT` · `a30_f15_s1` (T 46, N 1) → `INVALID` |
| **G8** | การแก้ผล | ผู้ตรวจทานเท่านั้น · เหตุผล ≥ 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ เวลา | • 9 ตัวอักษร → ปฏิเสธ · 10 → รับ · 11 → รับ (`"ขวดถูกบังไว้"` = 12 code point เป็นตัวอย่างภาษาไทย) |
| **G9** | อัตราปกติรายวัน | `ok_rate = OK ÷ (OK + WARN + ALERT) × 100` ปัดครึ่งขึ้นทศนิยม 1 ตำแหน่ง · ใช้สถานะหลังแก้ · ไม่นับ `INVALID` · `ERROR` · ตัวหาร 0 → `NA` · วันของรายการ = วันที่ส่งตาม Asia/Bangkok · คิดแบบจำนวนเต็ม `rate10 = ⌊(2000 × OK + D) ÷ (2 × D)⌋` เมื่อ D = OK + WARN + ALERT | • D = 0 → `NA` · 2/3 → `66.7` · 1/8 = 12.5 → `12.5`<br>• ปัดครึ่งขึ้น: 1/16 = 6.25 → `6.3` · มี `INVALID` 2 และ `ERROR` 1 กับ OK 7 / D 10 → `70.0` |
| **G10** | สีแดง | อัตราปกติที่ปัดแล้ว **ต่ำกว่า 60.0** → `data-alert="red"` (`rate10 < 600`) · `NA` ไม่แดง | • 59.9 (OK 85 / D 142) → `red` · 60.0 (OK 3 / D 5) → `none` · 60.1 (OK 83 / D 138) → `none` |
| **G11** | CSV | คอลัมน์ตามลำดับ `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · `total` = รายการที่ได้สถานะสุดท้าย | • 9 คอลัมน์ตรงลำดับ · ตัวเลขตรงกับ `report-row` · `ok_rate` เป็น `NA` เมื่อตัวหาร 0 |
| **G12** | สิทธิ์ | ผู้ส่งงาน: ส่งและดูผลเขตตัวเอง · ผู้ตรวจทาน: ดูทุกเขต แก้ผล ดูรายงาน · ผู้ดูแลระบบ: `/telemetry` อย่างเดียว | • `staff2` ไม่เห็นแถว `U1` · `admin1` ส่งงาน/แก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ |

### 2.2 กติกาเฉพาะ CoolerCheck R1–R4

| รหัส | เรื่อง | เงื่อนไข → สถานะ | ค่าขอบ 3 จุด |
|---|---|---|---|
| **R1** | สต็อกรวม | T ≥ 20 → `OK` · 10 ≤ T ≤ 19 → `WARN` · T < 10 → `ALERT` | • เส้น T = 20: `a7_f6_s6` (T 19) → `WARN` · `a8_f6_s6` (T 20) → `OK` · `a9_f6_s6` (T 21) → `OK`<br>• เส้น T = 10: `a3_f3_s3` (T 9) → `ALERT` · `a4_f3_s3` (T 10) → `WARN` · `a5_f3_s3` (T 11) → `WARN` |
| **R2** | ยี่ห้อหมด | N = 0 → `ALERT` | • เส้น N = 1: `a12_f12_s0` (N 0) → `ALERT` · `a12_f12_s1` (N 1) → `WARN` · `a12_f12_s2` (N 2) → `WARN` |
| **R3** | ยี่ห้อใกล้หมด | N = 1 หรือ 2 → อย่างน้อย `WARN` | • เส้น N = 3: `a12_f12_s2` (N 2) → `WARN` · `a12_f12_s3` (N 3) → `OK` · `a12_f12_s4` (N 4) → `OK` |
| **R4** | ภาพใช้ไม่ได้ | T = 0 หรือ T > 45 → `INVALID` | • เส้น T = 45: `a20_f18_s6` (T 44) → `OK` · `a20_f19_s6` (T 45) → `OK` · `a20_f20_s6` (T 46) → `INVALID`<br>• เส้น T = 1: `a0_f0_s0` (T 0) → `INVALID` · `a1_f0_s0` (T 1) → `ALERT` · `a1_f1_s0` (T 2) → `ALERT` |

---

## 3. Non-Functional Requirements (8 ข้อ)

| รหัส | หมวด | ข้อกำหนด (ตัวเลข) |
|---|---|---|
| **NFR-01** | Serving SLO | ทุกขั้นโหลด (warm-up 10 วินาที + วัด 60 วินาที ผ่าน `http://127.0.0.1:8080` · timeout 60 วินาที) ถือว่าผ่านเมื่อ **p95 ของ `latency_ms` ≤ 1,000 ms** (nearest-rank จากคำขอที่สำเร็จ) **และ error rate < 1%** · ภาพที่ยิงเป็น 1920 × 1080 จากชุดวัดผลลับโดยไม่ย่อ |
| **NFR-02** | คุณภาพโมเดล | บนชุดวัดผลลับ 200 ภาพ `status_agreement` ของโมเดลที่เทรน **≥ 80.0** และ **สูงกว่า Baseline (checkpoint จบ epoch 3) ≥ 5.0 จุด** · ใช้ `conf_threshold` และ `imgsz` เดียวกันทั้ง 2 รุ่น |
| **NFR-03** | Failover | ระบบแบบที่ 3 หยุด process กลุ่ม GPU 1 ทั้งหมดที่วินาทีที่ 30 ของการทดสอบ 90 วินาที (N_f = max(1, ⌊ความจุ c3 × 0.5⌋)) → **error ในช่วง [40, 90) = 0** · โหมดจำลอง `docker compose stop mock-ai-1` รอ 10 วินาที ส่ง 20 ภาพ → ไม่มี `ERROR` ครบ 20 |
| **NFR-04** | เวลาเปิดระบบ | 3 คำสั่ง (`cd hw/app` · `cp .env.example .env` · `docker compose up -d --build`) แล้ว `/api/health` ตอบ 200 ภายใน **600 วินาที** · ชุด 30 ภาพในโหมดจำลองได้สถานะสุดท้ายครบภายใน **60 วินาที** |
| **NFR-05** | ความปลอดภัย | ทุกคำขอ Dispatcher → NGINX มี `Authorization: Bearer <AI_API_KEY>` (ไม่มี → 401) · ไม่มี key · token · `.env` · storage state ใน repository ทุก branch · ภาพและวิดีโอเบลออีเมล ยอดเงิน API key · session `HttpOnly` + `SameSite=Lax` · API ทดสอบเปิดเมื่อ `ENABLE_TEST_API=1` และต้องมี `X-Test-Key` |
| **NFR-06** | ความถูกต้องและร่องรอย | Outbox ใช้ `FOR UPDATE SKIP LOCKED` และ lock แถว `dispatch_state` กัน race ของ G4 · G6 · `overrides` เพิ่มอย่างเดียว · `request_id` และ `x_upstream` อ่านจาก header ของ NGINX ไม่สร้างเอง · ล็อก NGINX ใช้ `log_format hw` ป้าย `hw-11a-<nonce6>` |
| **NFR-07** | ทำซ้ำได้และไม่รั่ว | ใช้ `SEED` จาก nonce กับทุกไลบรารี · ไม่ใช้ Test Set (216 ภาพ) หรือชุดวัดผลลับในการเทรน เลือก checkpoint หรือเลือก `conf_threshold` · ช่วง `train` **≤ 60 นาที** · ≥ 10 epoch |
| **NFR-08** | ทดสอบได้ | ทุกหน้ามี `data-testid` และ `data-*` ครบตาม DESIGN ส่วน 7 · กติกาอยู่ไฟล์เดียว `web/lib/rules.ts` · `/results` แสดง ≥ 300 แถวในหน้าเดียว |

---

## 4. Traceability: User Story → Requirement

ทุกเรื่อง Must มี Requirement ≥ 1 ข้อ

| User Story | ระดับ | FR | BR | NFR |
|---|---|---|---|---|
| US-01 เข้าสู่ระบบ | Must | FR-01, FR-10 | G12 | NFR-05, NFR-08 |
| US-02 ส่งเป็นชุด 1–30 | Must | FR-02, FR-03 | G1 | NFR-04, NFR-06 |
| US-03 ตรวจชนิดและขนาดไฟล์ | Must | FR-02 | G2 | NFR-06 |
| US-04 ชุดด่วน | Must | FR-02, FR-03 | G3 | NFR-06 |
| US-05 ลำดับ 4 : 1 | Must | FR-04 | G4 | NFR-06 |
| US-06 คิวล้น 429 | Must | FR-02, FR-09 | G6 | NFR-06 |
| US-07 ลองซ้ำ 3 ครั้ง | Must | FR-04, FR-12 | G5 | NFR-03 |
| US-08 สต็อกรวม | Must | FR-05, FR-14 | R1 | NFR-02 |
| US-09 ยี่ห้อหมด | Must | FR-05 | R2, G7 | NFR-02 |
| US-10 ยี่ห้อใกล้หมด | Must | FR-05 | R3 | NFR-02 |
| US-11 ภาพใช้ไม่ได้ + ลำดับสถานะ | Must | FR-05 | R4, G7 | NFR-08 |
| US-12 ดูผลเขตตัวเอง | Must | FR-06, FR-10 | G12 | NFR-08 |
| US-13 แก้ผล | Must | FR-07, FR-10 | G8, G12 | NFR-06 |
| US-14 รายงานรายวัน | Must | FR-08 | G9, G10, G12 | NFR-08 |
| US-15 CSV | Must | FR-08 | G11 | NFR-08 |
| US-16 หน้าสถานะระบบ | Must | FR-09, FR-10 | G12 | NFR-03 |
| US-17 ความแม่นยำ | Must | FR-05, FR-14, FR-15 | R1–R4 | NFR-02, NFR-07 |
| US-18 ตอบเร็ว | Should | FR-04, FR-15 | G5 | NFR-01, NFR-04 |
| US-19 Failover + API key | Should | FR-04, FR-12, FR-15 | — | NFR-03, NFR-05 |
| US-20 จำนวนแยกยี่ห้อ | Could | FR-05, FR-06 | — | — |
