# Test Plan · CoolerCheck (D2)

**ระบบ:** CoolerCheck ข้อ 10 แทร็ก A · ป้าย `hw-11a-lkohsv` · **ผู้เขียน:** Claude Code (`claude` · Anthropic) · **ผู้ตรวจไขว้:** Codex CLI บัญชี `cyolo1` (OpenAI) → [PLAN-REVIEW.md](PLAN-REVIEW.md)
**อ้างอิง:** [REQUIREMENTS.md](../docs/REQUIREMENTS.md) · [TEST-DATA.md](../docs/TEST-DATA.md) · [PROBLEM.md](../docs/PROBLEM.md) ส่วน 9 · README โจทย์กลาง "ข้อกำหนดของเว็บเพื่อการตรวจ" · ผลสำรวจ [EXPLORATION.md](EXPLORATION.md)

## 1 · ขอบเขต

| อยู่ในแผน | นอกแผน (เหตุผล) |
|---|---|
| เว็บโหมดจำลอง (`AI_MODE=mock`) ครบ FR-01 – FR-13 · กติกา G1–G12 · R1–R4 ทุกค่าขอบใน TEST-DATA | ความแม่นยำของโมเดลจริง (NFR-02) และ SLO บน GPU (NFR-01 · NFR-03) → วัดในระยะ M · C บนเครื่องที่เช่า ไม่ใช่ Test Case ของแผนนี้ |
| NGINX จำลอง (`least_conn` · API key · failover · ล็อก) ซึ่งใช้ config ชุดเดียวกับฝั่ง GPU | การทนโหลดของเว็บเกิน 300 แถว |
| หน้า Live Training Dashboard (FR-16) กับล็อกจริงจาก `train.py --dry-run` (รูปแบบเดียวกับ FR-14) | เบราว์เซอร์อื่นนอกจาก Chromium |

## 2 · วิธีทดสอบและสภาพแวดล้อม

- **ระดับ:** E2E ด้วย Playwright 1.66 (Chromium) ทุก Test Case · เลือกองค์ประกอบด้วย `data-testid` และ `data-*` เท่านั้น · ไฟล์ [`e2e/coolercheck.spec.ts`](e2e/coolercheck.spec.ts)
- **สคริปต์:** `hw/test/e2e/coolercheck.spec.ts` (สำเนาเดียวกับ `hw/app/e2e/` · หา `APP_DIR` เอง) · ต้องมี `python3` + PyYAML สำหรับ TC-AI-1 · TC-DASH-1/2
- **ระบบ:** 3 คำสั่ง `cd hw/app` · `cp .env.example .env` · `docker compose up -d --build` · `BASE_URL=http://127.0.0.1:3430` · รันตามลำดับใน worker เดียว (ฐานข้อมูลเดียว) · `POST /api/test/reset` ก่อนทุกกลุ่ม
- **ข้อมูล:** ชื่อไฟล์ตามรูปแบบจำลองใน TEST-DATA ส่วน 2–4 · ไฟล์ขนาดตรงไบต์สร้างในหน่วยความจำ (ต่อ `0x00` หลัง EOI)
- **หลักฐาน:** ทุก Test Case อัดวิดีโอ 1280 × 720 แล้วแปลงเป็น `hw/evidence/gif/TC-<รหัส>.gif` (10 fps · กว้าง 960 · ≤ 20 วินาที · ≤ 3 MB) · ผลรายข้อจาก reporter JSON → [TEST-REPORT.md](TEST-REPORT.md)
- **การจัดผลที่ไม่ผ่าน:** `เว็บผิด` (ระบบไม่ตรง requirement) · `แผนผิด` (ผลที่คาดในแผนผิด) · `สคริปต์ผิด` (โค้ดทดสอบผิด/ไม่เสถียร) · ข้อที่รันไม่ได้ในสภาพแวดล้อม = `ไม่ได้รัน` พร้อมเหตุผล
- **ตรวจเสริมระดับ unit (ไม่นับเป็น Test Case ของแผน เพราะไม่ใช่ E2E):** UT-G5-2 upstream ตอบ 500 ครั้งเดียวแล้ว 200 → `attempts = 2` · UT-G5-3 ตอบ 200 ที่ 59 · 60 · 61 วินาที → สำเร็จ · สำเร็จ · ไม่สำเร็จ (`web/lib/dispatcher.test.ts`) · pytest 58 ข้อของ `ai/` (metrics · loadgen · run_eval · prepare_data · dashboard feed)

## 3 · Test Case (93 ข้อ)

`★` = Test Case ขั้นต่ำของไฟล์โจทย์ส่วน 9 (20 ข้อ) · ผลที่คาดของ R/PRI/MOCK คือ `data-status` ของแถวใน `/results` หลังได้สถานะสุดท้าย

### 3.1 เปิดระบบและเข้าสู่ระบบ (FR-01 · FR-11 · G12)

| รหัส | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-AUTH-1 | `GET /api/health` | 200 `{"status":"ok"}` |
| TC-AUTH-2 | `/login` รหัสผ่านผิด | `login-error` แสดง · ยังอยู่ `/login` |
| TC-AUTH-3 | `staff1` เข้าสู่ระบบ | ไป `/submit` · `build-stamp` มี `hw-11a-lkohsv` และ `mock` |
| TC-AUTH-4 | `staff2` เข้าสู่ระบบ | ไป `/submit` · `build-stamp` ถูก |
| TC-AUTH-5 | `reviewer1` เข้าสู่ระบบ | ไป `/results` · `build-stamp` ถูก |
| TC-AUTH-6 | `admin1` เข้าสู่ระบบ | ไป `/telemetry` · `build-stamp` ถูก |
| TC-AUTH-7 | เปิด `/login` · `/submit` · `/results` · `/report` · `/telemetry` (บัญชีที่มีสิทธิ์) — จาก PLAN-REVIEW R-04 | `build-stamp` ทุกหน้า = `hw-11a-lkohsv · AI_MODE=mock · commit <sha> · <UTC> UTC` · เวลาห่างจากปัจจุบัน < 120 วินาที |
| TC-SEC-1 | ล็อกอินแล้วอ่าน cookie · เรียก `POST /api/test/reset` ไม่มี `X-Test-Key` — จาก R-04 (NFR-05) | cookie ทุกตัว `HttpOnly` + `SameSite=Lax` · `document.cookie` ว่าง · API ทดสอบตอบ 401/403/404 |

### 3.2 ค่าขอบ R1–R4 · G7 · โหมดจำลอง (FR-05 · FR-12)

| รหัส | ไฟล์ | T · N | ผลที่คาด |
|---|---|---|---|
| TC-R1-1 ★ | `a3_f3_s3.jpg` | 9 · 3 | `ALERT` |
| TC-R1-2 ★ | `a4_f3_s3.jpg` | 10 · 3 | `WARN` |
| TC-R1-3 ★ | `a5_f3_s3.jpg` | 11 · 3 | `WARN` |
| TC-R1-4 ★ | `a7_f6_s6.jpg` | 19 · 6 | `WARN` |
| TC-R1-5 ★ | `a8_f6_s6.jpg` | 20 · 6 | `OK` |
| TC-R1-6 ★ | `a9_f6_s6.jpg` | 21 · 6 | `OK` |
| TC-R2-1 ★ | `a12_f12_s0.jpg` | 24 · 0 | `ALERT` |
| TC-R2-2 | `a30_f10_s0.jpg` | 40 · 0 | `ALERT` (R2 ชนะ R1 OK) |
| TC-R3-1 ★ | `a12_f12_s1.jpg` | 25 · 1 | `WARN` |
| TC-R3-2 ★ | `a12_f12_s2.jpg` | 26 · 2 | `WARN` |
| TC-R3-3 ★ | `a12_f12_s3.jpg` | 27 · 3 | `OK` |
| TC-R3-4 ★ | `a12_f12_s4.jpg` | 28 · 4 | `OK` |
| TC-R3-5 | `a2_f2_s1.jpg` | 5 · 1 | `ALERT` (R3 ไม่ลดระดับจาก R1) |
| TC-R4-1 ★ | `a0_f0_s0_r4.jpg` | 0 · 0 | `INVALID` |
| TC-R4-2 ★ | `a1_f0_s0.jpg` | 1 · 0 | `ALERT` |
| TC-R4-3 ★ | `a1_f1_s0.jpg` | 2 · 0 | `ALERT` |
| TC-R4-4 ★ | `a20_f18_s6.jpg` | 44 · 6 | `OK` |
| TC-R4-5 ★ | `a20_f19_s6.jpg` | 45 · 6 | `OK` |
| TC-R4-6 ★ | `a20_f20_s6.jpg` | 46 · 6 | `INVALID` |
| TC-PRI-1 ★ | `a0_f0_s0.jpg` | 0 · 0 | `INVALID` (G7) |
| TC-PRI-2 ★ | `a30_f15_s1.jpg` | 46 · 1 | `INVALID` (G7) |
| TC-PRI-3 | `a5_f2_s2.jpg` | 9 · 2 | `ALERT` (G7: ALERT > WARN) |
| TC-MOCK-1 ★ | `cooler.jpg` | ค่าตั้งต้น 8,8,8 | `OK` |
| TC-MOCK-2 | `a9_f7_s5_a.jpg` | ข้อความต่อท้าย | `OK` |
| TC-MOCK-3 | `a1000_f8_s8.jpg` | ค่าเกิน 999 → ค่าตั้งต้น | `OK` |
| TC-MOCK-4 | `a4_f3_s3_thr.jpg` | กรอบหลอก conf 0.12 ไม่นับ | `WARN` (ไม่ใช่ T 13) |

### 3.3 กติกากลาง G1–G6 (FR-02 · FR-03 · FR-04)

| รหัส | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-G1-1 | ส่ง 0 ภาพ | `submit-error` · ไม่มีแถวใหม่ |
| TC-G1-2 | ส่ง 1 ภาพ | รับ |
| TC-G1-3 | ส่ง 29 ภาพ | รับ |
| TC-G1-4 | ส่ง 30 ภาพ | รับ · สถานะสุดท้ายครบภายใน 60 วินาที (NFR-04) |
| TC-G1-5 | ส่ง 31 ภาพ | ปฏิเสธทั้งชุด · ไม่มีแถวใหม่ |
| TC-G2-1 | 5,242,879 ไบต์ | รับ |
| TC-G2-2 | 5,242,880 ไบต์ | รับ |
| TC-G2-3 | 5,242,881 ไบต์ + ไฟล์ดี 2 | ปฏิเสธทั้งชุด (3 ไฟล์ไม่ถูกบันทึก) |
| TC-G2-4 | PNG | รับ |
| TC-G2-5 | GIF | ปฏิเสธ |
| TC-G2-6 | `fake.jpg` (ไม่ใช่ภาพ) | ปฏิเสธจาก magic bytes |
| TC-G3-1 | ด่วน 4 | รับ · `data-urgent="true"` |
| TC-G3-2 | ด่วน 5 | รับ · `data-urgent="true"` |
| TC-G3-3 | ด่วน 6 | ปฏิเสธทั้งชุด |
| TC-G3-4 | ไม่ติ๊กด่วน 6 | รับ · `data-urgent="false"` |
| TC-G4-1 | หยุด Dispatcher → ปกติ 10 · ด่วน 5 (staff2) · ด่วน 5 (staff1) → เปิด | ลำดับ `data-seq` = U U U U N U U U U N U U N×8 · ด่วนติดกัน ≤ 4 · ด่วนทุกรายการก่อนปกติรายการที่ 3 |
| TC-G4-2 | หยุด → ด่วน 5 + 5 → เปิด | `seq` 1–10 ติดกัน |
| TC-G4-3 | หยุด → ปกติ 3 ในชุดเดียว → เปิด | `seq` 1–3 ตามลำดับไฟล์ |
| TC-G5-1 | `fail2` · `poison` · ปกติ ในชุดเดียว | `OK/3` · `ERROR/3` · `OK/1` |
| TC-G5-4 | `poison` แล้วส่งไบต์เดิมชื่อ `a8_f8_s8.jpg` | ใหม่ `OK` · เก่ายัง `ERROR` |
| TC-G6-1 | P = 170 ส่งปกติ 29 | 201 |
| TC-G6-2 | P = 170 ส่งปกติ 30 | 201 |
| TC-G6-3 | P = 200 ส่งปกติ 1 | 429 · `Retry-After: 60` · ไม่บันทึก |
| TC-G6-4 | P = 200 ส่งปกติ 8 | 429 · `Retry-After: 60` |
| TC-G6-5 | P = 200 ส่งปกติ 9 | 429 · `Retry-After: 120` |
| TC-G6-6 | P = 190 ส่งปกติ 27 | 429 · `Retry-After: 180` |
| TC-G6-7 | P = 200 ส่งด่วน 5 | 201 (ด่วนไม่ติดเพดาน) |
| TC-G6-8 | P = 200 + ด่วนค้าง 5 ส่งปกติ 1 | 429 · `Retry-After: 60` (ด่วนไม่นับใน P) |

### 3.4 การแก้ผล รายงาน สิทธิ์ (FR-06 – FR-10)

| รหัส | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-G8-1 | reviewer1 แก้ `a8_f8_s8` เป็น WARN เหตุผล `นับผิด123` (9) | `override-error` · สถานะไม่เปลี่ยน |
| TC-G8-2 | เหตุผล `นับผิด1234` (10) | รับ · `WARN` · `data-original-status="OK"` |
| TC-G8-3 | เหตุผล `นับผิด12345` (11) | รับ |
| TC-G8-4 | เหตุผล `"   abcdefghi   "` (9 หลัง trim) | ปฏิเสธ |
| TC-G8-5 | staff1 · admin1 | ไม่เห็น `override-open` · `POST …/override` → 403 |
| TC-G8-6 | เหตุผลไทยมีสระบน `นับผิดไปนิ` (10 code point · 9 อักขระที่เห็น) — จาก CH-2-A | รับ (นับ code point) |
| TC-G9-1 | INVALID 2 · ERROR 1 | `NA` · `none` |
| TC-G9-2 | OK 7 · WARN 2 · ALERT 1 · INVALID 2 · ERROR 1 | `70.0` · `none` |
| TC-G9-3 | OK 2 · WARN 1 | `66.7` · `none` |
| TC-G9-4 | OK 1 · WARN 15 | `6.3` · `red` |
| TC-G9-5 | ข้อมูล TC-G10-2 แล้วแก้ OK 1 รายการเป็น WARN | `40.0` · `red` (ใช้สถานะหลังแก้) |
| TC-G10-1 | OK 85 · WARN 57 | `59.9` · `red` |
| TC-G10-2 | OK 3 · WARN 2 | `60.0` · `none` |
| TC-G10-3 | OK 83 · WARN 55 | `60.1` · `none` |
| TC-G11-1 | หลังข้อมูล TC-G9-2 ดาวน์โหลด CSV | 9 คอลัมน์ตามลำดับ · ตัวเลขตรงกับ `report-row` ทั้ง U1 · U2 |
| TC-G11-2 | `GET /api/report.csv?date=abc` — จาก CH-3-B | ไม่ล่ม (< 500) · มีหัวตาราง 9 คอลัมน์ · วันที่ในไฟล์ตรงกับ `report-date` ที่หน้าเว็บใช้ |
| TC-G12-1 | staff2 เปิด `/results` หลัง staff1 ส่ง 3 ภาพ | ไม่มีแถว `U1` |
| TC-G12-2 | reviewer1 เปิด `/results` | เห็น `U1` และ `U2` |
| TC-G12-3 | admin1: `/submit` · `POST /api/batches` · `POST override` · `/report` | 403 หรือ `/login` ทุกข้อ |
| TC-G12-4 | staff1: `/telemetry` · `/report` | 403 หรือ `/login` |
| TC-G12-5 | ยังไม่ล็อกอิน: `/results` · `GET /api/items` | `/login` · 401 |
| TC-UX-1 | `dblclick` ปุ่มส่ง 1 ไฟล์ — จาก CH-1-A | ได้ 1 แถว |
| TC-RES-1 | ส่ง 300 รายการ (10 ชุด × 30) แล้วเปิด `/results` — จาก R-03 (FR-06 · NFR-08) | 300 แถวในหน้าเดียวไม่แบ่งหน้า · ไม่ซ้ำ · ชุดล่าสุดอยู่บน |
| TC-UX-2 | reviewer1 เปลี่ยน `report-date` เป็นเมื่อวาน แล้วกดส่งออก CSV โดยไม่กด `ดูรายงาน` — จาก CH-3-A | ไฟล์ CSV เป็นวันที่ที่แสดงในช่อง (เมื่อวาน) |

### 3.5 NGINX · Serving · Dashboard (FR-09 · FR-12 · FR-14 · FR-15 · FR-16 · NFR-05)

| รหัส | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-NGX-1 | ส่ง 30 ภาพ | `upstream-row` 2 แถว `data-count` > 0 · `nginx_access.log` มี 2 upstream และป้าย `hw-11a-lkohsv` |
| TC-NGX-2 | `docker compose stop mock-ai-1` → 10 วินาที → ส่ง 20 | ครบ 20 ไม่มี `ERROR` · upstream ของ mock-ai-1 `down` |
| TC-NGX-3 | `POST nginx:8080/v1/detect` ไม่มี `Authorization` | 401 |
| TC-NGX-4 | `data-request-id` ของทุกแถวเทียบล็อก | ตรงคอลัมน์แรกแบบ 1 : 1 |
| TC-DASH-1 | รัน `train.py --dry-run` + `feed.py` แล้วเปิด `dashboard/index.html` | 4 ช่อง · กราฟ loss มีจุดจาก `train-log.csv` และ `val-log.csv` · มุมจอมี nonce · phase · นาฬิกา UTC · ภาพ 1280 × 720 |
| TC-AI-1 | Dataset สังเคราะห์รูปแบบ Roboflow (train 6 · valid 4 · test 3) → `prepare_data.py` → `train.py --dry-run` — จาก R-02 (FR-14 · NFR-07) | `split.json` ไม่มีรายการของ Test Set · sha256 64 หลักทุกรายการ · `seed` = `int(sha256(nonce)[:8], 16)` · epoch ≥ 10 · มี `weights/baseline.pt` · ทุกบรรทัดของ `train-log.csv` และ `val-log.csv` ขึ้นต้นด้วยป้าย |
| TC-DASH-2 | `feed.py` อ่าน `predictions.jsonl` ตัวอย่าง (3 บรรทัด · error 1 · 2 upstream) | ช่อง eval แสดง `3 / <manifest>` · errors 1 · จำนวนต่อ upstream ถูก |

## 4 · Traceability

| Requirement | Test Case |
|---|---|
| FR-01 เข้าสู่ระบบ | TC-AUTH-1 – TC-AUTH-6 |
| FR-02 ส่งภาพเป็นชุด | TC-G1-1 – G1-5 · TC-G2-1 – G2-6 · TC-G3-1 – G3-4 · TC-UX-1 |
| FR-03 Outbox | TC-G1-5 · TC-G2-3 · TC-G6-3 (ปฏิเสธแล้วไม่มีแถว) · TC-G4-3 |
| FR-04 Dispatcher | TC-G4-1 – G4-3 · TC-G5-1 · TC-G5-4 · TC-NGX-2 |
| FR-05 สถานะจากผลโมเดล | TC-R1-1 – TC-PRI-3 · TC-MOCK-4 |
| FR-06 `/results` | TC-RES-1 · TC-G12-1 · TC-G12-2 · TC-G1-4 |
| FR-07 แก้ผล | TC-G8-1 – TC-G8-6 |
| FR-08 `/report` · CSV | TC-G9-1 – TC-G10-3 · TC-G11-1 · TC-G11-2 · TC-UX-2 |
| FR-09 `/telemetry` | TC-NGX-1 · TC-NGX-2 · TC-AUTH-6 |
| FR-10 RBAC | TC-G12-1 – TC-G12-5 · TC-G8-5 |
| FR-11 build-stamp · health | TC-AUTH-7 · TC-AUTH-1 · TC-AUTH-3 – 6 · TC-NGX-1 (ป้ายในล็อก) |
| FR-12 โหมดจำลอง · API ทดสอบ | TC-MOCK-1 – 4 · TC-G4-1 (หยุด Dispatcher) · TC-G5-1 (`fail2` · `poison`) |
| FR-13 `BUG_MODE=1` | TC-R1-1 – TC-R4-6 · TC-PRI-1 – 3 · TC-G3-1 – 4 · TC-G4-1 – 3 · TC-G5-1 · TC-G6-1 – 8 (กลุ่มที่ BUG_MODE เลือกได้: R1–R4 · G3–G6) รันซ้ำกับ `BUG_MODE=1` ใน D5 · ผ่านเมื่อไม่ผ่าน ≥ 3 กติกา → [BUG-HUNT.md](BUG-HUNT.md) |
| FR-14 เตรียมข้อมูลและเทรน | TC-AI-1 · TC-DASH-1 · (เสริม: pytest `test_train` · `test_pipeline` · บนเครื่องเช่าตรวจด้วย K2 · K5 · K6 ของ hw_checker) |
| FR-15 Serving และการวัด | TC-NGX-1 – NGX-4 (NGINX `least_conn` · key · failover · request id) · TC-DASH-2 · pytest `test_loadgen` |
| FR-16 Live Training Dashboard | TC-DASH-1 · TC-DASH-2 |
| G1 · G2 · G3 | TC-G1-1 – 5 · TC-G2-1 – 6 · TC-G3-1 – 4 |
| G4 · G5 · G6 | TC-G4-1 – 3 · TC-G5-1 · TC-G5-4 (+ UT-G5-2 · UT-G5-3) · TC-G6-1 – 8 |
| G7 | TC-PRI-1 – 3 · TC-R2-2 · TC-R3-5 |
| G8 | TC-G8-1 – 6 |
| G9 · G10 · G11 | TC-G9-1 – 5 · TC-G10-1 – 3 · TC-G11-1 · TC-G11-2 |
| G12 | TC-G12-1 – 5 · TC-G8-5 · TC-AUTH-3 – 6 |
| R1 | TC-R1-1 – 6 · TC-R4-2 · TC-R4-3 · TC-R3-5 |
| R2 | TC-R2-1 · TC-R2-2 · TC-R4-2 · TC-R4-3 |
| R3 | TC-R3-1 – 5 · TC-PRI-2 · TC-PRI-3 |
| R4 | TC-R4-1 – 6 · TC-PRI-1 · TC-PRI-2 |
| NFR-05 ความปลอดภัย | TC-SEC-1 · TC-NGX-3 · TC-G12-5 |
| NFR-08 ทดสอบได้ | TC-RES-1 · ทุก TC ใช้ `data-testid` |

ทุก FR (16) · G (12) · R (4) มี Test Case ที่มีรหัส ≥ 1 ข้อ

## 5 · Entry / Exit Criteria

**Entry:** ระบบขึ้นด้วย 3 คำสั่งและ `/api/health` = 200 ภายใน 600 วินาที · `BUG_MODE=0` · fixture ครบ

**Exit (ส่งมอบได้เมื่อครบทุกข้อ):**

1. Test Case ขั้นต่ำ ★ ผ่าน **20 / 20** (100%)
2. Test Case ของ G1–G12 และ R1–R4 ผ่าน **100%** ในรอบสุดท้าย (`BUG_MODE=0`)
3. ทั้งแผนผ่าน **≥ 95%** (≥ 89 / 93) และข้อที่ไม่ผ่านทุกข้อจัดสาเหตุแล้ว · ไม่มีข้อ `เว็บผิด` ที่กระทบ G/R ค้าง
4. ทุกข้อมี GIF ≤ 3 MB และรวม ≤ 90 MB
5. รัน `BUG_MODE=1` แล้วชุดทดสอบจับกติกาที่ผิดได้ **≥ 3 กติกา** (D5 · V17)
6. ชุดทดสอบทั้งหมดรันจบภายใน **30 นาที** ต่อรอบ

## 6 · ความเสี่ยงของแผน

| ความเสี่ยง | ผล | วิธีลด |
|---|---|---|
| TC-NGX-2/3 ต้องสั่ง `docker compose` บนเครื่องเดียวกับระบบ | รันไม่ได้ถ้าเว็บอยู่อีกเครื่อง | รันชุดทดสอบบนเครื่องเดียวกับ compose · ข้ามพร้อมเหตุผลเมื่อ `E2E_NO_DOCKER=1` |
| TC-G6 สร้างคิว 200 รายการ | ช้า · ฐานข้อมูลสกปรก | หยุด Dispatcher · reset ก่อนกลุ่ม |
| TC-G10-1/3 ใช้ 138–142 รายการต่อข้อ | เวลารวมนาน | ส่งผ่าน API เตรียมข้อมูล (ชุดละ ≤ 30) แล้วตรวจผลผ่านหน้าเว็บ |
| วันที่ข้ามเที่ยงคืน Asia/Bangkok ระหว่างรัน | G9 ผิดวัน | ไม่รันช่วง 23:50–00:10 (+07) |
