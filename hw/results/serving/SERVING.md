# SERVING · CoolerCheck (C5)

ตัวเลขมาจาก `summary.json` (สร้างด้วย `ai/loadgen/summarize.py` จาก `loadgen_raw.jsonl`) · `failover_timeline.json` · heartbeat ใน `evidence-live`

| ค่า | |
|---|---|
| เครื่อง | RTX 3090 24 GB × 2 · CPU 8 core · instance `67094352` · ป้าย `hw-11a-lkohsv` |
| NGINX | 1.18.0 · `least_conn` · keepalive 512 · `max_fails=1` · `fail_timeout=10s` · `proxy_next_upstream error timeout non_idempotent` |
| แบบที่ 1 (c1) | 1 process GPU 0 พอร์ต 8101 · `MAX_BATCH=1` |
| แบบที่ 2 (c2) | 1 process GPU 0 พอร์ต 8101 · `MAX_BATCH=32` · `BATCH_WAIT_MS=5` |
| แบบที่ 3 (c3) | `PROCS=4` ต่อ GPU = 8 process · 8101–8104 (GPU 0) · 8201–8204 (GPU 1) · `MAX_BATCH=1` ต่อ process |
| โมเดล | `best.pt` (YOLO11s · epoch 31) · `imgsz` 1024 · `conf_threshold` 0.4 |

## ความจุ (p95 ≤ 1000 ms และ error < 1% · warm-up 10 s + วัด 60 s · รอบที่ 1)

| แบบ | ความจุ (ผู้ใช้พร้อมกัน) | throughput ที่ความจุ (req/s) | p95 ที่ความจุ (ms) | ขั้นแรกที่ไม่ผ่าน |
|---|---|---|---|---|
| c1 | **64** | 69.467 | 934 | n=96 (p95 1448 ms) |
| c2 | **32** | 64.517 | 622 | n=48 (p95 1050 ms) |
| c3 | **128** | 186.033 | 869 | n=192 (p95 1266 ms) |

error ทุกขั้นทุกแบบ = 0% · ทุกแบบหยุดเพราะไม่ผ่าน SLO 2 ขั้นติดกัน

อัตราส่วนความจุ: **c2 ÷ c1 = 32 ÷ 64 = 0.50** · **c3 ÷ c2 = 128 ÷ 32 = 4.00**

## Failover (N_f = max(1, ⌊ความจุ c3 × 0.5⌋) = 64 · หยุด GPU 1 ที่วินาทีที่ 30)

t0 = 2026-12-21T10:26:03.036Z · `cluster.sh stop-gpu 1` (kill -9 พอร์ต 8201–8204) เวลา 10:26:33.045Z

| ช่วง | คำขอ | error |
|---|---|---|
| [0, 30) | 5318 | 0 |
| [30, 40) (ไม่นับ) | 1237 | 0 |
| [40, 90) | 6771 | 0 |

ผล: **ผ่าน** (error ใน [40, 90) = 0) · หน้า `/telemetry` แสดง 82xx เป็น `down` ที่วินาทีที่ 33.1 และตัวนับของ 81xx โตต่อ 280 → 374 (`evidence/gif/gpu-failover.gif`)

## วิเคราะห์

- **micro-batching (c1 → c2) ไม่ช่วย และความจุลดลงครึ่งหนึ่ง:** throughput สูงสุดของทั้ง 2 แบบตันที่ระดับใกล้กัน (c1 68.5–69.7 req/s ตั้งแต่ n=2 · c2 64.2–68.2 req/s) แต่ c2 เพิ่มเวลารอรวมชุด (`BATCH_WAIT_MS=5`) ในทุกคำขอ p95 จึงสูงกว่าที่ n เดียวกัน (n=32: c1 473 ms · c2 622 ms · n=48: c1 701 ms · c2 1050 ms) · ที่ n=1 c2 ได้ 33.7 req/s เทียบ c1 41.6 req/s
- **2 GPU และหลาย process (c2 → c3) ช่วยมาก:** throughput ขึ้นเป็น 186.0 req/s (2.7 เท่าของ c1) และความจุ 128 · ที่ n=64 p95 ลดจาก 934 ms (c1) เหลือ 467 ms (c3)
- **คอขวดคืองานฝั่ง CPU ใน process Python เดียว ไม่ใช่ GPU:** heartbeat ระหว่างช่วงวัด c1 n=64 รายงาน GPU 0 ใช้ 30–32% ทุกตัวอย่าง (12 ตัวอย่าง) ขณะที่ throughput ตันที่ ~69 req/s ตั้งแต่ n=2 · เวลาส่วนใหญ่ต่อคำขอจึงอยู่ที่ decode ภาพ · เตรียมภาพ 1024 · หลังประมวลผล ใน process เดียว · การรวมชุดใน c2 ช่วยเฉพาะฝั่ง GPU ซึ่งยังว่าง จึงไม่ได้ throughput เพิ่ม · c3 กระจายงานไป 8 process จึงได้ throughput 2.7 เท่า แม้ GPU แต่ละตัวยังใช้ไม่เต็ม (c3 n=64: GPU 0 11–48% · GPU 1 11–69%)
- สิ่งที่ควรทำต่อ: ย้าย decode/resize ไป GPU หรือให้เว็บส่งภาพที่ย่อแล้ว จากนั้นจึงวัด micro-batching ใหม่ เพราะจะมีผลเมื่อ GPU เป็นคอขวดจริง
