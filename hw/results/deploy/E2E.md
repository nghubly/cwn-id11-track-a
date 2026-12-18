# E2E บน GPU จริง (C1)

> โครงร่าง · เติมหลังขั้น `serve`

| ค่า | |
|---|---|
| เว็บ | เครื่องเรา · `AI_MODE=gpu` · `AI_BASE_URL` → tunnel → NGINX `127.0.0.1:8080` ของเครื่องที่เช่า |
| build-stamp | `hw-11a-lkohsv` · `gpu` · commit ___ · vast ___ |
| GIF | `evidence/gif/gpu-e2e.gif` |

10 รายการแรกของ `ORDER` (ชุดวัดผลลับ) ที่ส่งผ่านหน้า `/submit`:

| ลำดับ | `id` | สถานะ | `data-upstream` | `data-request-id` | พบใน `nginx_access.log` |
|---|---|---|---|---|---|
| 1 | | | | | |
