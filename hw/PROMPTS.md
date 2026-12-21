# พรอมต์ที่ใช้จริงทุกขั้น

บันทึกพรอมต์ตามลำดับเวลา · คำตอบของ AI แต่ละขั้นเก็บใน [`results/answers/`](results/answers/)

| ขั้น | วันที่ (เวลาไทย) | เครื่องมือ / บัญชี | ไฟล์คำตอบ |
|---|---|---|---|
| A1–A4 | 2026-12-14 | Claude Code (Opus 5.5) | [results/answers/A-phase.md](results/answers/A-phase.md) |

---

## A1–A4 · Requirement และ Design

```text
ทำข้อ 10 CoolerCheck โดยใช้ชื่อโปรเจคว่า cwn-id11-track-a
```

บริบทที่ AI ใช้ประกอบ: README.md ของโจทย์กลาง (05_Final_Homework) · ไฟล์โจทย์ 10_coolercheck.md (คัดลอกเป็น `docs/PROBLEM.md`) · รูปแบบเอกสารของข้อตัวอย่าง A_sitefleet

## ระยะ B · วางแผนและสร้างด้วยทีม agent

1. "start phase B" → เขียน `plan/blocks.json` 14 บล็อก (สกิล cyolo · yolo · review · image) แล้วสั่ง `dagplan.py dag` · `plan --accounts yolo1:90,yolo2:90,cyolo1:100` · what-if `yolo1:5`
2. ตรวจแผน (scrutinize) → ใส่ค่า BUG_MODE ใน detail ของ B02 แทนการส่ง BUGS-SECRET.md · B14 ไม่รอ B10 · ย้าย B09 ไปฝั่ง yolo (100 → 87.5 นาที)
3. "รันตอนนี้ ที่เหลือค่อยทำต่อที่ค้าง" → `dagplan.py plan` (โควตาจริง) · `export` · `run --detach`
4. "ทำต่อ" (หลังโควตารีเซ็ต) → `team.py run --resume coolercheck-20261214-172128` · `dagplan.py report` · รัน vitest + Playwright ซ้ำ แล้วคัดลอก `app/` · `agent-team/` เข้า repo

## เตรียมก่อนเช่าเครื่อง (ระยะ M · C · E)

1. "อัปเดต README และ t0_kit" → ตรวจ sha256 ของ recorder.py · ใส่ป้ายเครื่อง `hw-11a-lkohsv` · แก้ NGINX ตาม README ใหม่ (32 MB · ไม่มี API key ใน conf · ล็อกตั้งแต่คำขอแรก) · เพิ่ม `cluster.sh` · `loadgen.py` · `summarize.py` พร้อมเทสต์
2. "ทำ ข้อ 2–4: ไฟล์ที่ขาด + ทดสอบ 3 คำสั่ง + ซ้อมกับข้อมูลชุดเล็ก" → เขียน `ai/train/prepare_data.py` (split.json · DATA-CARD · ตรวจ K6) · `ai/eval/run_eval.py` (C2 + M3 ผ่าน NGINX ตาม ORDER ส่ง 4 คำขอพร้อมกัน ไม่ส่งซ้ำ) · `dashboard/` (index.html 4 ช่อง · feed.py · capture.mjs ทุก 20 วินาที เบลออีเมล ยอดเงิน API key) · ทดสอบ 3 คำสั่งบนเครื่องจริง · ซ้อมทั้งสายด้วยข้อมูลสังเคราะห์ (ไม่ใช้ hidden_eval)
3. "เหลืออะไรบ้างที่สามารถทำได้เลย โดยที่ไม่ต้องรอเช่าเครื่อง" → แจกแจงงาน · "งั้นทำทั้งหมดของแทร็ก A ให้เสร็จเลย เหลือไว้แค่ส่วนที่ต้องรอการเช่าเครื่องก่อนเท่านั้น" → `ai/rent.sh` · `docs/RUNBOOK-GPU.md` · `ai/eval/compare.py` · โครงไฟล์ผล (COMPARE · SERVING · E2E · cost) · `results/quality/manifest.csv`
4. "แก้ไขแทร็ก A ในส่วนที่ขาดและข้อเสี่ยงที่สามารถแก้ไขได้" (2026-12-17) → เพิ่ม `upstream yolo_web` ให้เว็บแยกจาก loadgen · `loadgen.py failover` พิมพ์ `t0=` · `rent.sh nginx_use` ปิด master เดิมก่อนเปิด conf ใหม่ (reload -c ไม่เปลี่ยนไฟล์) · เขียน `e2e/gpu-scenes.mjs` · `dashboard/backcheck.mjs` · `vast-redact.mjs` · `make_gifs.py --one` · ซ้อมใน container: แบบเดิม 82xx ไม่ `down` ถึงวินาทีที่ 48 · แบบใหม่ `down` ที่ 33.4 · e2e/load/backcheck ผ่าน · pytest 60 ผ่าน

## ระยะ D · ทดสอบ (โหมดจำลอง)

1. D1: เขียน 4 charter (ผลคาดก่อนสำรวจ) → สำรวจด้วย `playwright-cli` บนระบบที่ขึ้นด้วย 3 คำสั่ง → `test/CHARTERS.md` · `test/EXPLORATION.md` · ภาพใน `test/evidence/exploration/`
2. D2: `test/TEST-PLAN.md` 89 ข้อ (★ 20 ข้อขั้นต่ำ · Traceability ทุก FR · G · R · Exit Criteria 6 ข้อ)
3. D3: ส่งแผนให้ Codex CLI บัญชี `cyolo1` ตรวจไขว้ผ่าน `team.py run --workers cyolo1 --run-id coolercheck-d3-20261215` (prompt: ตรวจ 4 เกณฑ์ของ D3 + หาจุดอ่อนพร้อมระดับความรุนแรง · เขียนผลภาษาไทยลง `test/PLAN-REVIEW-codex.md`) → แก้ R-01 – R-04 ทุกข้อ → 93 ข้อ · `test/PLAN-REVIEW.md`
4. D4: เพิ่มเทสต์ให้ครบทุก TC + อัดวิดีโอ (`E2E_VIDEO_DIR`) → `test/tools/make_gifs.py` → `evidence/gif/` · `test/tools/results_table.py` → `test/TEST-REPORT.md` · รอบแรก TC-UX-2 ไม่ผ่าน (เว็บผิด) → แก้ `web/app/report/ExportCsvLink.tsx` แล้วรันซ้ำ
5. D5: รันชุดเดียวกันด้วย `BUG_MODE=1` ก่อนเปิด `BUGS-SECRET.md` → `test/BUG-HUNT.md` · `test/evidence/bughunt/`

## วันเช่าเครื่อง · ระยะ M · C · E (2026-12-21)

1. "มีงบจำกัดที่ $3 เท่านั้นช่วยบริหารให้พอสำหรับการทำแทร็ก A และ B" · "หาเครื่องของ A" → ค้น offer RTX 3090 × 2 ≤ $0.56/ชม. · เลือก 63945889 ($0.516/ชม. · disk 40 GB)
2. "เช่าเครื่อง 63945889 ของข้อ A เลย" → `vastai create instance` (ป้าย `hw-11a-lkohsv`) · `rent.sh check` · `setup` · recorder · `vast_instance_start.json` (ลบค่าลับ) · `rent.sh train` + capture dashboard
3. "ตอนนี้ train เป็นยังไงบ้าง ติดอะไรไหม" → แก้ `train.py` 2 จุดสำหรับ ultralytics 8.4 (`loss_items` เป็น dict · `select_on_val` CUDA OOM → แบ่ง predict เป็นชุด) · รัน `--select-only` · แก้ nginx `map_hash_bucket_size 128` (Bearer key 48 ตัวยาวเกิน bucket) · `rent.sh eval` · `serve`
4. "ใส่แล้ว" (AI_API_KEY ใน `.env` เครื่องเรา) → `gpu-scenes.mjs e2e` · `rent.sh load` · `gpu-scenes.mjs load` · `gpu-scenes.mjs failover` · `timelapse` · `teardown` · recorder `final_push=ok` · `scp` ผลกลับ
5. "ลบเครื่องเลย" → `vastai destroy instance` · `instances_empty.txt` · `backcheck.mjs` (แก้ให้ซ่อนกล่องคุกกี้โดยไม่ให้ความยินยอม และกรอบแถว instance ครอบทั้งแถวให้ยอดอ่านได้) · ผู้ส่งงานดู `vast_backcheck.mp4` ทั้งไฟล์ก่อน push `evidence-live`
6. "เขียนรายงานต่อ" → `compare.py` · คำนวณ `summary.json` ซ้ำจาก `loadgen_raw.jsonl` (0 จุดต่าง) · `SERVING.md` อ้าง heartbeat (GPU util) · `E2E.md` · `cost.md` · บีบ `loadgen_raw.jsonl` (79 MB) เป็น `.gz`
7. "COMPARE ข้อ 2 ให้หน่อย" → เปิดภาพชุดลับ 21 id ที่ trained กับ baseline ให้สถานะต่างกัน (วาดกรอบที่โมเดลทำนายบนสำเนาภาพนอก repo) · นับด้วยตา · ลงเฉพาะ 5 รายการที่มั่นใจว่าผิด
8. "เติม DELIVERY.md ของข้อ A และตรวจไฟล์อื่นด้วย … Commit รายงาน ผลรัน และโค้ดที่แก้ลง main" → `DELIVERY.md` · `PROMPTS.md`
