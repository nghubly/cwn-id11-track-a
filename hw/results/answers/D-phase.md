# คำตอบของ AI · ระยะ D (D1–D5)

**เครื่องมือ:** Claude Code (Opus 5.5) · `playwright-cli` · Playwright Test · **วันที่:** 2026-12-15 · **พรอมต์:** ดู [`../../PROMPTS.md`](../../PROMPTS.md) หัวข้อ "ระยะ D · ทดสอบ (โหมดจำลอง)"

## ไฟล์ที่ AI สร้าง

| ขั้น | ไฟล์ | สรุป |
|---|---|---|
| D1 | [`test/CHARTERS.md`](../../test/CHARTERS.md) · [`test/EXPLORATION.md`](../../test/EXPLORATION.md) | Charter 4 ใบ · ทุกข้อเขียนผลที่คาดก่อนผลที่พบ · พบ TC-UX-2 (ส่งออก CSV ได้วันที่เดิม) เป็นข้อบกพร่องจริงและแก้แล้ว |
| D2 | [`test/TEST-PLAN.md`](../../test/TEST-PLAN.md) · [`test/PLAN-REVIEW.md`](../../test/PLAN-REVIEW.md) | 93 Test Case (★ ขั้นต่ำ 20 + G1–G12 · R1–R4 + ข้อจาก EXPLORATION และ PLAN-REVIEW) · Exit Criteria 5 ข้อ |
| D3–D4 | [`app/e2e/`](../../app/e2e/) · [`test/TEST-REPORT.md`](../../test/TEST-REPORT.md) · `evidence/gif/` | รอบสุดท้าย **ผ่าน 93 / 93** (6.4 นาที) · GIF ครบทุก TC |
| D5 | [`test/BUG-HUNT.md`](../../test/BUG-HUNT.md) | `BUG_MODE=1`: ผ่าน 90 · ไม่ผ่าน 3 → **จับได้ 3 กติกา (R1 · R4 · G4)** ตรงกับ BUGS-SECRET ทั้ง 3 ข้อ |

## การตัดสินใจหลักที่ AI เสนอ

1. **จัดสาเหตุทุกข้อที่ไม่ผ่าน** เป็น `เว็บผิด` · `แผนผิด` · `สคริปต์ผิด` ก่อนแก้ (รอบ 1: TC-UX-2 เว็บผิด · TC-RES-1 สคริปต์ผิด)
2. **สรุปกติกาที่ผิดใน BUG-HUNT จากผลการรันก่อนเปิด BUGS-SECRET.md** แล้วจึงเทียบ · ทุกข้อชี้ค่าขอบพอดี (ข้อข้างเคียงยังผ่าน)
3. **ทดสอบผ่านหน้าเว็บด้วย `data-testid` ตามสเปกกลาง** เพื่อให้ชุดตรวจของผู้สอนใช้ selector ชุดเดียวกัน
