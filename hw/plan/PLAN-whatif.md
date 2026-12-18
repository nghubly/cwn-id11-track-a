# PLAN · coolercheck

**โจทย์:** CoolerCheck (ข้อ 10 แทร็ก A): เว็บ Next.js + PostgreSQL + Outbox/Dispatcher + NGINX least_conn + mock-ai 2 ตัว ที่เปิดด้วย 3 คำสั่ง (cd hw/app · cp .env.example .env · docker compose up -d --build) และผ่านกติกา G1–G12 · R1–R4 ตาม ../docs/ (REQUIREMENTS · DESIGN · TEST-DATA) พร้อมสคริปต์ AI (train · serve · eval · loadgen) และ Live Training Dashboard สำหรับระยะ M/C

วางแผนเมื่อ 14/12/2026 16:42 · MAX_AGENTS 6 · บัญชี cyolo1, yolo1, yolo2 · ตัวปรับเวลา k (ยังไม่มี calib.json → k=1)

> แผนนี้ยังไม่ได้รันจริง — KC-QUEST เลือกบัญชีจากโควตา แล้วจำลองเวลาตาม dependency

## 1) โควตาของแต่ละบัญชี

| บัญชี | แพลน | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | headroom | รีเซ็ต/หมดอายุ (ชม.) | U | slot | ที่มา |
|---|---|---|---|---|---|---|---|---|
| cyolo1 | default | 0% | 0% | **100%** | 168.0 | 0.125 | 3 | สมมติ (--accounts) |
| yolo1 | default | 95% | 0% | **5%** | 168.0 | 0.125 | 1 | สมมติ (--accounts) |
| yolo2 | default | 10% | 0% | **90%** | 168.0 | 0.125 | 3 | สมมติ (--accounts) |

- ⚠ ทุกบัญชีเป็นค่าสมมติ (--accounts มี % ครบ) → ไม่ได้เรียก team.py check/quota

## 2) DAG + สกิล + บัญชี

![DAG](dag.png)

**สายวิกฤต:** B01 → B03 → B05 → B06 → B14 · ยาว 9M tok

## 3) ตารางแจกงาน (เหตุผล KC-QUEST ทุกบล็อก)

| บล็อก | สกิล | ชื่อ | ขนาด · c | รอ | rank | บัญชี (บทบาท) | เริ่ม–จบ (นาที) | เหตุผล KC-QUEST |
|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | โครงโปรเจกต์ + compose | M · 1.5 | – | 9 | cyolo1 (ทำ) | 0.0–18.8 | ทำ: cyolo1 30.0 (U=0.125 F=0.005 S=0.961 S=0.7 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B10 | 🖼️ image | โลโก้ CoolerCheck | S · 0.6 | – | 0.6 | cyolo1 (ทำ) | 0.0–7.5 | ทำ: cyolo1 16.6 (U=0.125 F=0.002 S=0.945 S=0.047 L=0.333) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% |
| **B03** | 🧠 yolo | schema + migration + seed | M · 1.5 | B01 | 7.5 | yolo2 (ทำ) | 18.8–31.2 | ทำ: yolo2 30.5 (U=0.125 F=0.005 S=0.861 S=0.833 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B02 | 🔍 review | rules.ts + unit test | M · 1.5 | B01 | 6 | yolo2 (ทำ), cyolo1 (ตรวจ) | 18.8–36.9 | ทำ: yolo2 24.1 (U=0.125 F=0.005 S=0.822 S=0.667 L=0.333) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% <br> ตรวจ: cyolo1 26.0 (U=0.125 F=0.001 S=0.934 S=0.467 L=0.0) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% |
| B04 | ⚙️ cyolo | mock-ai + NGINX จำลอง | M · 1.5 | B01 | 6 | cyolo1 (ทำ) | 18.8–37.5 | ทำ: cyolo1 22.2 (U=0.125 F=0.005 S=0.895 S=0.467 L=0.333) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B11 | 🧠 yolo | fixtures + Playwright E2E | L · 3 | B01 | 4.5 | yolo2 (ทำ) | 18.8–43.8 | ทำ: yolo2 17.2 (U=0.125 F=0.01 S=0.744 S=0.5 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| **B05** | ⚙️ cyolo | auth + RBAC + layout | M · 1.5 | B03 | 6 | cyolo1 (ทำ) | 31.2–50.0 | ทำ: cyolo1 18.3 (U=0.125 F=0.005 S=0.856 S=0.467 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B12 | 🧠 yolo | ai/train + Live Dashboard | L · 3 | B01 | 4.5 | yolo2 (ทำ) | 31.2–56.2 | ทำ: yolo2 16.0 (U=0.125 F=0.01 S=0.666 S=0.5 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B13 | ⚙️ cyolo | ai/serve + eval + loadgen | L · 3 | B02 | 4.5 | cyolo1 (ทำ) | 36.9–74.4 | ทำ: cyolo1 15.4 (U=0.125 F=0.01 S=0.778 S=0.35 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B07 | 🔍 review | Dispatcher + Test API (G4 G5) | L · 3 | B02, B03, B04 | 4.5 | yolo2 (ทำ), cyolo1 (ตรวจ) | 37.5–73.7 | ทำ: yolo2 14.8 (U=0.125 F=0.01 S=0.588 S=0.5 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% <br> ตรวจ: cyolo1 14.9 (U=0.125 F=0.003 S=0.754 S=0.35 L=0.667) · 0.90M ≈ 5ชม. 2.34% / สัปดาห์ 0.29% |
| **B06** | 🧠 yolo | ส่งชุด + Outbox (G1 G2 G3 G6) | L · 3 | B02, B03, B05 | 4.5 | yolo2 (ทำ) | 50.0–75.0 | ทำ: yolo2 13.7 (U=0.125 F=0.01 S=0.51 S=0.5 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B08 | ⚙️ cyolo | /results + override (G8) | M · 1.5 | B02, B05 | 3 | cyolo1 (ทำ) | 50.0–68.8 | ทำ: cyolo1 12.7 (U=0.125 F=0.005 S=0.715 S=0.233 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B09 | 🧠 yolo | /report + CSV + /telemetry | M · 1.5 | B02, B03, B05 | 3 | yolo2 (ทำ) | 56.2–68.8 | ทำ: yolo2 10.5 (U=0.125 F=0.005 S=0.471 S=0.333 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| **B14** | 🧠 yolo | รวม + ทดสอบ 3 คำสั่ง | M · 1.5 | B06, B07, B08, B09, B11, B13, B12 | 1.5 | yolo2 (ทำ) | 75.0–87.5 | ทำ: yolo2 14.1 (U=0.125 F=0.005 S=0.432 S=0.167 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |

## 4) Gantt แผน

![Gantt](gantt-plan.png)

## 5) รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
|---|---|
| 0 | B01→cyolo1, B10→cyolo1 |
| 18.8 | B03→yolo2, B02→yolo2+cyolo1, B04→cyolo1, B11→yolo2 |
| 31.2 | B05→cyolo1, B12→yolo2 |
| 36.9 | B13→cyolo1 |
| 37.5 | B07→yolo2+cyolo1 |
| 50 | B06→yolo2, B08→cyolo1 |
| 56.2 | B09→yolo2 |
| 75 | B14→yolo2 |

## 6) สรุป

- บล็อก 14 · แจกได้ 14 · agent พร้อมกันสูงสุด 6/6
- เวลาประมาณ 87.5 นาที (แท่ง Gantt) · ไฟล์ผลของทีม: `/workspace/plans/coolercheck/app/`

ต่อไป: `dagplan.py export coolercheck` → `dagplan.py run coolercheck` → `dagplan.py report coolercheck`
