# SERVING · CoolerCheck (C5)

> โครงร่าง · ตัวเลขมาจาก `summary.json` (สร้างด้วย `ai/loadgen/summarize.py`) และ `failover_timeline.json` เท่านั้น

| ค่า | |
|---|---|
| เครื่อง | ___ × 2 · instance ___ · ป้าย `hw-11a-lkohsv` |
| NGINX | ___ (≥ 1.18) · `least_conn` · keepalive 512 · `proxy_next_upstream error timeout non_idempotent` |
| แบบที่ 1 (c1) | 1 process GPU 0 พอร์ต 8101 · `MAX_BATCH=1` |
| แบบที่ 2 (c2) | 1 process GPU 0 พอร์ต 8101 · `MAX_BATCH=32` · `BATCH_WAIT_MS=5` |
| แบบที่ 3 (c3) | `PROCS`=4 ต่อ GPU · 8101–8104 (GPU 0) · 8201–8204 (GPU 1) · micro-batching |
| โมเดล | `best.pt` · `imgsz` ___ · `conf_threshold` ___ |

## ความจุ (p95 ≤ 1000 ms และ error < 1% · warm-up 10 s + วัด 60 s · รอบที่ 1)

| แบบ | ความจุ (ผู้ใช้พร้อมกัน) | throughput ที่ความจุ (req/s) | p95 ที่ความจุ (ms) | ขั้นแรกที่ไม่ผ่าน |
|---|---|---|---|---|
| c1 | | | | |
| c2 | | | | |
| c3 | | | | |

## Failover (N_f = max(1, ⌊ความจุ c3 × 0.5⌋) = ___ · หยุด GPU 1 ที่วินาทีที่ 30)

| ช่วง | คำขอ | error |
|---|---|---|
| [0, 30) | | |
| [30, 40) (ไม่นับ) | | |
| [40, 90) | | |

ผล: ___ (ผ่านเมื่อ error ใน [40, 90) = 0)

## วิเคราะห์

- micro-batching (c1 → c2): ___
- 2 GPU (c2 → c3): ___
- คอขวด: ___
