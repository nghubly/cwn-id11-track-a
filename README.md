แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: อรอุมา รุณรู้รอบ
รหัสพนักงาน: <รหัสพนักงาน>
เลขผู้สอบ: 11
repository นี้: แทร็ก A ข้อ 10 CoolerCheck

แทร็ก A: ข้อ 10 CoolerCheck
github.com/nghubly/cwn-id11-track-a

แทร็ก B: ข้อ 4 ShopSnap
github.com/nghubly/cwn-id11-track-b

---

# CoolerCheck · นับขวดในตู้แช่ (แทร็ก A)

nonce: `lkohsvbv7q6s` · ป้ายเครื่อง (tag): `hw-11a-lkohsv` · SEED: `1380633021`

อัปโหลดภาพจากกล้องในตู้แช่เป็นชุด → YOLO11s ที่เทรนเองนับขวด `cola` · `fanta` · `sprite` → เว็บแปลงเป็นสถานะ `OK` / `WARN` / `ALERT` / `INVALID` → หัวหน้าเขตแก้ผลได้ → รายงานรายวันต่อเขตขาย

## เปิดโหมดจำลอง (ไม่ต้องมี GPU)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

แล้วเปิด `http://127.0.0.1:3430` · ตรวจสุขภาพที่ `GET /api/health`

## เอกสาร

| ระยะ | เอกสาร |
|---|---|
| โจทย์ | [hw/docs/PROBLEM.md](hw/docs/PROBLEM.md) |
| A · Requirement และ Design | [USER-STORIES](hw/docs/USER-STORIES.md) · [REQUIREMENTS](hw/docs/REQUIREMENTS.md) · [DESIGN](hw/docs/DESIGN.md) · [TEST-DATA](hw/docs/TEST-DATA.md) |
| B · Planning และ Build | [hw/plan/](hw/plan/) · [hw/agent-team/](hw/agent-team/) · [hw/app/](hw/app/) |
| M · C · ผลบน GPU | [hw/results/](hw/results/) |
| D · Verification | [hw/test/](hw/test/) |
| E · ส่งมอบ | [hw/DELIVERY.md](hw/DELIVERY.md) |
| พรอมต์ที่ใช้ | [hw/PROMPTS.md](hw/PROMPTS.md) |
