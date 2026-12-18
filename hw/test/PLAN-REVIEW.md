# PLAN-REVIEW · ตรวจไขว้ TEST-PLAN.md (D3)

| รายการ | ค่า |
|---|---|
| ผู้เขียนแผน | Claude Code (Claude Opus) |
| **ผู้ตรวจ** | **Codex CLI · บัญชี `cyolo1`** · รุ่น `gpt-6-luna` effort `high` (ต่างค่ายจากผู้เขียน) |
| วิธีเรียก | `agent-team` · `team.py run - --workers cyolo1 --run-id coolercheck-d3-20261215` · node `D3-plan-review` |
| ร่องรอย | บรรทัด `run_id = coolercheck-d3-20261215` ใน [`hw/agent-team/ledger.jsonl`](../agent-team/ledger.jsonl) · 2026-12-15 16:04:26 – 16:07:41 (+07:00) · 195 วินาที · input 500,262 / output 9,760 token · status `ok` |
| สิ่งที่ส่งให้ตรวจ | `test/TEST-PLAN.md` (89 ข้อ) · `docs/REQUIREMENTS.md` · `docs/TEST-DATA.md` · `PROBLEM.md` · `docs/USER-STORIES.md` · `test/CHARTERS.md` · `test/EXPLORATION.md` · `app/e2e/coolercheck.spec.ts` (ไม่ส่ง `BUGS-SECRET.md`) |
| คำสั่งตรวจ | ตรวจ 4 ข้อของ README D3: ≥ 30 TC · TC ขั้นต่ำ 20 ข้อของ PROBLEM ส่วน 9 · Traceability ครบทุก FR/BR · Exit Criteria เชิงตัวเลข ≥ 2 ข้อ แล้วหาจุดอ่อนพร้อมระดับความรุนแรง |

## สรุปผลของผู้ตรวจ

| เกณฑ์ D3 | ผลของ Codex | หลังแก้ |
|---|---|---|
| มี TC ≥ 30 ข้อ | ผ่าน (89) | ผ่าน (93) |
| TC ขั้นต่ำ 20 ข้อครบและค่าคาดตรง | ผ่าน | ผ่าน |
| Traceability ครบทุก FR/BR | **ไม่ผ่าน**: FR-13 ไม่มีรหัส TC · TC ของ FR-14/16 ไม่มีในสคริปต์ | ผ่าน: ทุก FR ชี้ไปที่ TC ที่มีรหัสและอยู่ในสคริปต์ |
| Exit Criteria เชิงตัวเลข ≥ 2 ข้อ | ผ่าน | ผ่าน (แก้ ≥ 85/89 เป็น ≥ 89/93) |

Codex คำนวณค่าคาดซ้ำเอง และได้ตรงกับแผนทุกข้อ:

- G6: `Retry-After` = 60 / 60 / 120 / 180 วินาที
- G9: 6.3 และ 70.0
- G10: 59.9 / 60.0 / 60.1

## ข้อค้นพบและการแก้

| รหัส | ความรุนแรง | ปัญหา (ย่อจากผลตรวจ) | แก้อย่างไร · ที่ไหน | สถานะ |
|---|---|---|---|---|
| R-02 | **สูง** | Traceability ไม่มี TC สำหรับ FR-13 · TC-DASH-1 ตรวจแค่หน้าจอ ไม่ได้ตรวจข้อกำหนดเตรียมข้อมูลและเทรนของ FR-14 · TC-DASH-1/2 ของ FR-16 ไม่มีในสคริปต์ | 1) เพิ่ม **TC-AI-1** ซึ่งรัน `prepare_data.py` กับ `train.py --dry-run` จริง แล้วตรวจว่า: `split.json` ไม่มีภาพจาก Test Set · sha256 ครบ · seed = `int(sha256(nonce)[:8], 16)` · epoch ≥ 10 · มี `baseline.pt` · ทุกบรรทัดของล็อกมีป้าย<br>2) เพิ่ม **TC-DASH-1/2** ลงสคริปต์: เปิด `dashboard/index.html` กับ `feed.py` และใช้ล็อกจริงของ `train.py --dry-run`<br>3) FR-13 ชี้ไปที่ TC กลุ่ม R1–R4 · G3–G6 ที่รันซ้ำด้วย `BUG_MODE=1` ใน D5 พร้อมเกณฑ์ "จับได้ ≥ 3"<br>4) ส่วน FR-14 ที่ต้องใช้ GPU จริง (1,547 / 486 ภาพ · ≤ 60 นาที · best ดีกว่า baseline) ชี้ไปที่ K2 · K5 · K6 ของ hw_checker บนเครื่องเช่า | แก้แล้ว ([TEST-PLAN.md](TEST-PLAN.md) ส่วน 3 · 4 · [coolercheck.spec.ts](e2e/coolercheck.spec.ts)) |
| R-01 | กลาง | แผนอ้าง TC-G8-6 · TC-G11-2 · TC-UX-1/2 แต่สคริปต์ยังไม่มี · path ของสคริปต์ไม่ตรง | เพิ่มทั้ง 4 ข้อลงสคริปต์ · ระบุ path `hw/test/e2e/coolercheck.spec.ts` (สำเนาเดียวกับ `hw/app/e2e/` และหา `APP_DIR` เอง) · ปรับเกณฑ์เป็น ≥ 89/93 | แก้แล้ว |
| R-03 | กลาง | ไม่มี TC ที่ตรวจ `/results` ≥ 300 แถวในหน้าเดียว (FR-06 · NFR-08) | เพิ่ม **TC-RES-1**: ส่ง 300 รายการ (ชุดด่วน 10 × 30 จึงไม่ชนเพดาน G6) แล้วตรวจว่ามี 300 แถวไม่ซ้ำในหน้าเดียว และชุดล่าสุดอยู่บน | แก้แล้ว |
| R-04 | กลาง | `build-stamp` ตรวจแค่ป้ายกับ `mock` · ไม่มี TC สำหรับ cookie `HttpOnly` / `SameSite=Lax` (NFR-05) | 1) เพิ่ม **TC-AUTH-7**: ตรวจ stamp ทั้ง 5 หน้าด้วยรูปแบบเต็ม (ป้าย · AI_MODE · commit · เวลา UTC ห่างไม่เกิน 120 วินาที)<br>2) เพิ่ม **TC-SEC-1**: ตรวจ cookie ทุกตัวว่าเป็น `HttpOnly` + `SameSite=Lax` · `document.cookie` ว่าง · API ทดสอบเมื่อไม่มี `X-Test-Key` ถูกปฏิเสธ<br>3) `instance id` ในโหมด GPU ตรวจใน C1 บนเครื่องเช่า ([E2E.md](../results/deploy/E2E.md))<br>4) การตรวจ secret ใน repo ทำตอนส่งงาน ([DELIVERY.md](../DELIVERY.md) ข้อตรวจก่อน push) | แก้แล้ว |

ข้อสูง 1 ข้อแก้ครบ · ข้อกลาง 3 ข้อแก้ครบ · ไม่มีข้อที่ปฏิเสธ

## ผลหลังแก้

- [TEST-PLAN.md](TEST-PLAN.md) มี 93 ข้อ (เดิม 89 + TC-AI-1 · TC-AUTH-7 · TC-SEC-1 · TC-RES-1)
- ทุก TC อยู่ใน [e2e/coolercheck.spec.ts](e2e/coolercheck.spec.ts) และผลรันอยู่ใน [TEST-REPORT.md](TEST-REPORT.md)
- ฉบับเต็มของ Codex ที่ไม่ได้ตัดต่อ อยู่ใน [PLAN-REVIEW-codex.md](PLAN-REVIEW-codex.md)
