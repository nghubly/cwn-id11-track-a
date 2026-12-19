# REPORT · coolercheck

**run:** `coolercheck-20261214-172128` · `/workspace/.agent-team/coolercheck-20261214-172128` · โจทย์: CoolerCheck (ข้อ 10 แทร็ก A): เว็บ Next.js + PostgreSQL + Outbox/Dispatcher + NGINX least_conn + mock-ai 2 ตัว ที่เปิดด้วย 3 คำสั่ง (cd hw/app · cp .env.example .env · docker compose up -d --build) และผ่านกติกา G1–G12 · R1–R4 ตาม ../docs/ (REQUIREMENTS · DESIGN · TEST-DATA) พร้อมสคริปต์ AI (train · serve · eval · loadgen) และ Live Training Dashboard สำหรับระยะ M/C

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 0.80 | 19,806 | 1 | ok | ✅ docker-compose.yml |
| B02 | 🔍 review | yolo2(ทำ), cyolo1(ตรวจ) | yolo1(ทำ), cyolo1(ตรวจ) | 18.12 | 4.32 | 122,926 | 2 | ok | ✅ web/lib/rules.ts |
| **B03** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 12.50 | 1.58 | 34,557 | 1 | ok | ✅ web/db/migrations/001_init.sql |
| B04 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 0.98 | 37,208 | 1 | ok | ✅ mock-ai/server.py |
| **B05** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 1.08 | 40,150 | 1 | ok | ✅ web/lib/auth.ts |
| **B06** | 🧠 yolo | yolo2(ทำ) | yolo2(ทำ) | 25.00 | 2.25 | 65,852 | 1 | ok | ✅ web/app/api/batches/route.ts |
| B07 | 🔍 review | yolo1(ทำ), cyolo1(ตรวจ) | yolo2(ทำ), cyolo1(ตรวจ), yolo1(ทำ) | 36.25 | 6.22 | 615,159 | 5 | ok | ✅ web/lib/dispatcher.ts |
| B08 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 18.75 | 1.47 | 37,099 | 1 | ok | ✅ web/app/results/page.tsx |
| B09 | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 12.50 | 0.45 | 34,991 | 1 | ok | ✅ web/app/report/page.tsx |
| B10 | 🖼️ image | cyolo1(ทำ) | cyolo1(ทำ) | 7.50 | 0.50 | 15,186 | 1 | ok | ✅ web/public/logo.png |
| B11 | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 25.00 | 6.45 | 139,456 | 1 | ok | ✅ e2e/coolercheck.spec.ts |
| B12 | 🧠 yolo | yolo2(ทำ) | yolo1(ทำ) | 25.00 | 5.78 | 116,214 | 1 | ok | ✅ ai/train/train.py |
| B13 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 37.50 | 2.35 | 51,475 | 1 | ok | ✅ ai/serve/server.py |
| **B14** | 🧠 yolo | yolo2(ทำ) | yolo2(ทำ) | 12.50 | 10.00 | 242,353 | 1 | ok | ❌ TEST-RESULT.md |

- tokens รวมของบล็อก **1,572,432** = ผลรวมจาก ledger ของ run (19 การเรียก) **1,572,432** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 0 ครั้ง · 0 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 87.5 นาที · จริง 1120.2 นาที
- บล็อกเสร็จ 14/14

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B02: แผน yolo2(ทำ), cyolo1(ตรวจ) → จริง yolo1(ทำ), cyolo1(ตรวจ)
- B07: แผน yolo1(ทำ), cyolo1(ตรวจ) → จริง yolo2(ทำ), cyolo1(ตรวจ), yolo1(ทำ)
- B11: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- B12: แผน yolo2(ทำ) → จริง yolo1(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)
- event worker_stop:  → โควตา 90% ≥ เกณฑ์ 80%
- event worker_switch: B14 yolo2→yolo1 บัญชี yolo2 หยุดรับงาน: โควตา 90% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 100% ≥ เกณฑ์ 80%
- event worker_switch: B14 yolo1→ บัญชี yolo1 หยุดรับงาน: โควตา 100% ≥ เกณฑ์ 80%

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"cyolo": 0.0594, "review": 0.1937, "yolo": 0.2357, "image": 0.0667}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น

## บล็อกที่คลาดจากแผนมากที่สุด: B07 (Dispatcher)

| | แผน | จริง |
|---|---|---|
| ครั้งที่รัน | 1 (yolo1 ทำ · cyolo1 ตรวจ) | **5** (yolo2 → yolo1 → yolo1 · cyolo1 ตรวจ) |
| tokens | ไม่ได้ประเมินแยก | **615,159** = 39% ของทั้ง run (1,572,432) |
| นาที | 36.25 | 6.22 (คลาด −30.0 นาที มากที่สุดในตาราง) |

**เหตุ:** B07 คือ `web/lib/dispatcher.ts` ซึ่งเป็นส่วนที่กติกายากที่สุดของโจทย์ (G4 ไม่ส่งซ้ำ · G5 ลองใหม่ 3 ครั้ง · G6 ลำดับ `seq` · `FOR UPDATE SKIP LOCKED`) รอบแรกผู้ตรวจ cyolo1 สั่งแก้ · รอบสองล้มเพราะโควตา Claude หมดกลางทาง · resume แล้วจึงเขียนใหม่ทั้งบล็อกและผ่านการตรวจ · นาทีจริงน้อยกว่าแผนเพราะแผนตั้ง k เผื่อไว้สูง (ดูส่วนตัวปรับเวลา) แต่จำนวนครั้งและ token เกินแผนมากที่สุด
**บทเรียน:** บล็อกที่มีกติกาความถูกต้องหลายข้อควรแบ่งเป็น 2 บล็อก (claim/outbox กับ retry/ลำดับ) และกันโควตาไว้ก่อนเริ่ม · บล็อกที่ไม่ได้ผลตามแผนมีบล็อกเดียวคือ B14 (หมดเวลา 600 วินาทีก่อนเขียน `TEST-RESULT.md` · ดูหมายเหตุ)

## หมายเหตุ (เขียนเพิ่มหลัง run)

- **เวลารวมจริง 1120 นาทีไม่ใช่เวลาทำงาน:** run หยุดเพราะโควตา 5 ชั่วโมงของ Claude เต็มตอน 17:46 (14 ธ.ค.) แล้วสั่ง `team.py run --resume` ต่อ 11:45 (15 ธ.ค.) หลังรีเซ็ต ช่วงที่ทีมทำงานจริงราว 25 นาที (17:21–17:46) + 17 นาที (11:45–12:02) ≈ **42 นาที** เทียบแผน 87.5 นาที
- **บัญชี Claude ใช้โควตาร่วมกัน:** yolo1 และ yolo2 แสดงโควตา 5 ชม./สัปดาห์และเวลารีเซ็ตเท่ากัน จึงหมดพร้อมกัน → what-if ในแผน (บัญชีหนึ่งหมด อีกบัญชีรับแทน) ใช้ไม่ได้จริง ทั้งฝั่ง Claude หยุดพร้อมกัน
- **B07 ทำ 5 ครั้ง:** รอบ 1 (yolo2) ผู้ตรวจ cyolo1 สั่งแก้ · รอบ 2 (yolo1) ล้มเพราะโควตาหมดกลางทาง · resume แล้ว yolo1 เขียนใหม่และ cyolo1 APPROVED รอบแรก
- **B01 ไม่ครบตอนจบบล็อก:** ได้แค่ `docker-compose.yml` ส่วน `.env.example` · โครง `web/` · Dockerfile ถูกบล็อกถัดไปเติมจนครบ
- **B14 หมดเวลา 600 วินาที** ระหว่างรอ E2E จบ ระบบเปิดขึ้นและ healthy แต่ไม่ได้เขียน `TEST-RESULT.md` → รันทดสอบซ้ำหลัง run แล้วเขียนเอง ([../app/TEST-RESULT.md](../app/TEST-RESULT.md)): unit 117 ผ่าน · E2E 79 ผ่าน 2 ข้าม · 0 ล้ม
- ค่า k ใหม่ (เวลาจริง ÷ แผน) ต่ำมาก (cyolo 0.06 · yolo 0.24) แปลว่าแผนประเมินเวลาเกินจริงราว 4–16 เท่า แต่คอขวดจริงคือโควตา ไม่ใช่เวลา
