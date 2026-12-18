# Test Charters · CoolerCheck (D1)

รูปแบบ: **Explore** <พื้นที่> **with** <เครื่องมือ/ข้อมูล> **to discover** <ความเสี่ยง> · แต่ละใบกำหนดเวลา 15–20 นาที
เขียนผลที่คาดไว้ **ก่อน** สำรวจ · ผลที่พบจริงอยู่ใน [EXPLORATION.md](EXPLORATION.md)

ระบบที่สำรวจ: โหมดจำลอง (`cp .env.example .env` → `docker compose up -d --build`) · `http://localhost:3430` · `BUG_MODE=0`
เครื่องมือ: `playwright-cli` (เบราว์เซอร์ Chromium ผ่าน CLI · snapshot + eval + screenshot) · ภาพทดสอบตั้งชื่อตามรูปแบบจำลอง `a<cola>_f<fanta>_s<sprite>.jpg`

---

## CH-1 · การส่งชุดผ่านหน้า `/submit` ที่ขอบของ G1 · G2 · G3

**Explore** หน้า `/submit` ในบทบาท `staff1` **with** ชุดภาพ 0 · 1 · 30 · 31 ไฟล์, ไฟล์ GIF, ไฟล์นามสกุล `.jpg` ที่ไม่ใช่ภาพ, ชุดด่วน 5 และ 6 ภาพ **to discover** ว่าการปฏิเสธเกิดทั้งชุดจริง ข้อความบอกผู้ใช้ชัด และไม่มีรายการหลุดเข้า Outbox

ผลที่คาดไว้ (ก่อนสำรวจ):
1. กดส่งโดยไม่เลือกไฟล์ → `submit-error` ทันที ไม่มีคำขอที่ทำให้เกิดแถวใหม่
2. 31 ไฟล์ หรือชุดที่มีไฟล์ไม่ใช่ภาพ 1 ไฟล์ → ปฏิเสธทั้งชุด · `/results` ไม่มีแถวใหม่สักแถว
3. ชุดด่วน 6 ภาพ → ปฏิเสธพร้อมข้อความเรื่องด่วนไม่เกิน 5 · ชุดด่วน 5 ภาพ → ทุกแถว `data-urgent="true"`
4. หลังส่งสำเร็จ ฟอร์มพร้อมส่งชุดใหม่ ไม่ส่งซ้ำเมื่อกดปุ่มซ้ำเร็ว ๆ

## CH-2 · ผลและการแก้ผลบนหน้า `/results` (G7 · G8 · G12)

**Explore** หน้า `/results` และกล่องแก้ผล **with** บัญชี `staff1` · `staff2` · `reviewer1` · `admin1` และภาพ `a0_f0_s0` · `a12_f12_s0` · `a8_f8_s8` **to discover** การรั่วของข้อมูลข้ามเขต สิทธิ์การแก้ผล และการเก็บสถานะเดิม

ผลที่คาดไว้:
1. `staff2` (U2) ไม่เห็นแถวของ `staff1` (U1) · `reviewer1` เห็นทั้งสองเขต
2. `override-open` เห็นเฉพาะ `reviewer1` · เหตุผล 9 ตัวอักษรถูกปฏิเสธใน `override-error` · 10 ตัวอักษรรับ
3. หลังแก้ `data-status` เป็นค่าใหม่ แต่ `data-original-status` ยังเป็นค่าเดิม
4. `a0_f0_s0` → `INVALID` (G7 ชนะ R2) · `a12_f12_s0` → `ALERT`

## CH-3 · รายงานรายวันและ CSV (G9 · G10 · G11)

**Explore** หน้า `/report` **with** `reviewer1` ข้อมูลที่ผสม OK · WARN · ALERT · INVALID และการเปลี่ยนวันที่ใน `report-date` **to discover** ความไม่ตรงกันระหว่างตัวเลขบนหน้า CSV และสูตร ok_rate รวมถึงการแสดงผลเมื่อไม่มีข้อมูล

ผลที่คาดไว้:
1. `data-ok-rate` = OK ÷ (OK + WARN + ALERT) × 100 ปัดครึ่งขึ้น 1 ตำแหน่ง · ไม่นับ INVALID
2. เขตที่ไม่มีรายการแสดง `NA` และ `data-alert="none"`
3. CSV มี 9 คอลัมน์ตามลำดับ `date,unit,total,ok,warn,alert,invalid,error,ok_rate` และตัวเลขตรงกับ `report-row`
4. วันที่ไม่มีข้อมูล (เมื่อวาน) → ทุกเขต `NA` ไม่มี error บนหน้า

## CH-4 · ความทนทานของเซสชันและหน้าสถานะระบบ (G12 · FR-09 · FR-11)

**Explore** การเข้าหน้าตรง ๆ ด้วย URL ปุ่ม back หลัง logout และหน้า `/telemetry` **with** ผู้ใช้ที่ยังไม่ล็อกอิน · `staff1` · `admin1` และ API `GET /api/items` **to discover** หน้าที่หลุดสิทธิ์ ข้อมูลค้างใน cache หลังออกจากระบบ และตัวนับ upstream ที่ไม่ตรงกับงานที่ส่ง

ผลที่คาดไว้:
1. ยังไม่ล็อกอิน: `/results` → `/login` · `GET /api/items` → 401
2. `staff1` เปิด `/telemetry` · `/report` → 403 หรือ `/login`
3. หลัง logout แล้วกด back แล้ว reload → กลับ `/login` ไม่เห็นข้อมูลเดิม
4. `/telemetry` ของ `admin1` มี `upstream-row` 2 แถว (`mock-ai-0` · `mock-ai-1`) · ผลรวม `data-count` เพิ่มตามจำนวนรายการที่ประมวลผล · `build-stamp` แสดง `hw-11a-lkohsv` · `mock`
