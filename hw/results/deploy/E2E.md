# E2E บน GPU จริง (C1)

| ค่า | |
|---|---|
| เว็บ | เครื่องเรา · `AI_MODE=gpu` · `AI_BASE_URL=http://host.docker.internal:18080` → ssh tunnel → NGINX `127.0.0.1:8080` ของเครื่องที่เช่า |
| build-stamp | `hw-11a-lkohsv` · `gpu` · commit `3cd37cc` · vast `67094352` |
| GIF | `evidence/gif/gpu-e2e.gif` (19.5 s) |
| เวลา | 2026-12-21 09:08:59–09:09:26 UTC · ช่วง `serve` |

10 รายการแรกของ `ORDER` (ชุดวัดผลลับ · `sha256("lkohsvbv7q6s:" + id)`) ที่ส่งผ่านหน้า `/submit`:

| ลำดับ | `id` | สถานะ | `data-upstream` | `data-request-id` | พบใน `nginx_access.log` |
|---|---|---|---|---|---|
| 1 | `fa3d1f32` | ALERT | `127.0.0.1:8101` | `7f45c949cb67939d3edee33ee25dc118` | ✅ |
| 2 | `3edfb44d` | WARN | `127.0.0.1:8102` | `00f91f14f2b71803fa2a2661fe78a75c` | ✅ |
| 3 | `0ac65d18` | WARN | `127.0.0.1:8103` | `1da0ae215d4d700fe42fdc238174a747` | ✅ |
| 4 | `1efa6942` | WARN | `127.0.0.1:8202` | `8980ad52c881bfc3aac2509ad0d98460` | ✅ |
| 5 | `6f1180cd` | WARN | `127.0.0.1:8203` | `693ccf007ddc722875d021c2a3b17d55` | ✅ |
| 6 | `8502a213` | WARN | `127.0.0.1:8204` | `0407207efee3ba80239fbfc6bf758229` | ✅ |
| 7 | `9996e040` | WARN | `127.0.0.1:8104` | `6a1eacd2915cf23a7b633db3b16d37d0` | ✅ |
| 8 | `dedaefea` | WARN | `127.0.0.1:8201` | `568ab2014e8a9ca6d412b9df146e4f8c` | ✅ |
| 9 | `45a3cc84` | ALERT | `127.0.0.1:8102` | `6eb1c4ca6b4201981d78e19403707c20` | ✅ |
| 10 | `c422b022` | ALERT | `127.0.0.1:8201` | `8c38e94046bc42c33c2fe02350757ba6` | ✅ |

ทุก `request_id` พบใน `results/serving/nginx_access.log` 1 บรรทัดพอดี · คำขอกระจายทั้ง GPU 0 (81xx · 5 รายการ) และ GPU 1 (82xx · 5 รายการ)
