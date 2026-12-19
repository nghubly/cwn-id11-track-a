# RUNBOOK · วันเช่า GPU (แทร็ก A · CoolerCheck · `hw-11a-lkohsv`)

ลำดับงานตั้งแต่ก่อนเช่าจนลบเครื่อง ทุกบล็อกคัดลอกไปรันได้ทันที · คำสั่งบนเครื่องที่เช่าอยู่ใน [`app/ai/rent.sh`](../app/ai/rent.sh)
อ้างอิง README โจทย์กลาง: "ระบบหลักฐาน" ขั้นที่ 1–7 · ระยะ M · C · E · "การวัด Serving"

| ค่า | |
|---|---|
| nonce | `lkohsvbv7q6s` · SEED `1380633021` |
| ป้ายเครื่อง / label ของ instance | `hw-11a-lkohsv` |
| repo | `cwn-id11-track-a` · branch `main` และ `evidence-live` |
| เครื่อง | 1 โหนด × 2 GPU · image `pytorch/pytorch:<รุ่น>-cuda12.x-cudnn9-runtime` (ห้ามใช้ `vastai/pytorch`) · disk ≥ 40 GB |
| เวลาโดยประมาณ | setup 15 นาที · train ≤ 60 · eval ≤ 30 · serve + C1 10 · load 60–90 · failover 5 · teardown 10 → ~3.5 ชม. |

สคริปต์บนเครื่องเรา (ซ้อมแบบไม่มี GPU ผ่านแล้ว 2026-12-17: mock 8 พอร์ต 81xx/82xx + `nginx.gpu.conf` จริง + `loadgen.py failover` จริง · ดูส่วนที่ 7)

| สคริปต์ | ช่วง | ทำอะไร |
|---|---|---|
| `dashboard/capture.mjs` | train · eval | ภาพ timelapse + `vast.jpg` (เบลอข้อมูลลับ) |
| `e2e/gpu-scenes.mjs e2e\|load\|failover` | serve · load · failover | อัด `gpu-e2e.gif` · `gpu-load.gif` · `gpu-failover.gif` แล้วตรวจภาพเอง (ทั้ง 2 กลุ่ม up · ตัวนับโต · 82xx ทั้ง 4 แถว `down` ภายในวินาทีที่ 45) · exit 1 ถ้าไม่ผ่าน |
| `dashboard/backcheck.mjs` | หลังลบเครื่อง | `vast_backcheck.mp4`: Billing (ไฮไลต์แถว `hw-11a-lkohsv` ยอดของแถวนั้นอ่านได้) → Instances ว่าง · นาฬิกา UTC + nonce · เบลออีเมล ยอดคงเหลือ API key ตั้งแต่เฟรมแรก |

## 0 · ก่อนวันเช่า (เครื่องเรา · ทำครั้งเดียว)

1. **สร้าง repo `cwn-id11-track-a` บน GitHub แล้ว push `main`** (README ขั้นที่ 1 ต้องมี `evidence-live` ก่อนเปิด recorder)
2. สร้าง branch `evidence-live` แบบไม่มีประวัติร่วม แล้ว push 1 ครั้ง
   ```bash
   git switch --orphan evidence-live
   mkdir -p evidence/live && echo "hw-11a-lkohsv" > evidence/live/TAG
   git add evidence/live/TAG && git commit -m "evidence-live: init" && git push -u origin evidence-live
   git switch main
   ```
3. Fine-grained token `hw-evidence-11a` · 7 วัน · เฉพาะ repo นี้ · Contents: Read and write → เก็บใน `.env` ของเครื่องเราเป็น `GH_EVIDENCE_TOKEN` (**ห้าม commit**)
4. Storage state ของ Vast.ai (ล็อกอินเองครั้งเดียว · เก็บนอก repo · ห้ามขึ้นเครื่องเช่า)
   ```powershell
   cd hw/app/dashboard; npm ci; npx playwright install chromium
   npx playwright codegen --save-storage=..\..\..\..\vast-state.json https://cloud.vast.ai/   # ล็อกอินแล้วปิดหน้าต่าง
   node backcheck.mjs --dry-run      # ต้องจบด้วย [dry-run] OK (ข้อมูลลับเบลอครบทุกจุดตรวจ · ยอดของ instance อ่านได้)
   cd ..\e2e; npm ci; npx playwright install chromium
   pip install imageio-ffmpeg        # ffmpeg ของ GIF และ MP4 (หรือมี ffmpeg ใน PATH / ตั้ง FFMPEG)
   ```
5. เติมเงิน Vast.ai · เลือก offer 2 GPU (ดู `dph_total` + ค่า disk) · เตรียม `ROBOFLOW_API_KEY` · สุ่ม `AI_API_KEY` ใหม่สำหรับวันนั้น
6. แตกชุดลับไว้**นอก repo** ด้วย (ฉาก e2e ใช้หา `ORDER` · ฉาก load/failover ใช้เป็นรูปที่เว็บส่ง เพราะแทร็ก A ไม่มีไฟล์รูป fixture): `Expand-Archive <t0_kit>\hidden_eval\<zip ของโจทย์ 10> -DestinationPath $HOME\hw-hidden-a` (แยกจากแทร็ก B ที่ใช้ `hw-hidden-b`) → `$HOME\hw-hidden-a\hidden_eval\manifest.csv`

## 1 · เปิดเครื่อง + recorder (ขั้นที่ 2)

```bash
# เครื่องเรา: เช่าด้วยสกิล vastai · label = hw-11a-lkohsv · แล้วเก็บ instance json (ลบ extra_env jupyter_token onstart ssh_key)
vastai show instance <id> --raw > vast_instance_start.json
# ส่งโค้ดและชุดลับขึ้นเครื่อง (ไม่ส่ง .env · ไม่ส่ง storage state)
scp -P <port> -r hw/app root@<host>:~/hw/app
scp -P <port> -r <โฟลเดอร์ hidden_eval ที่แตกแล้ว> root@<host>:~/hidden_eval
scp -P <port> t0_kit/recorder.py vast_instance_start.json root@<host>:~/
```

```bash
# เครื่องที่เช่า
sha256sum recorder.py        # ต้องได้ 954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a
cat > ~/hw/env.sh <<'EOF'
export NONCE=lkohsvbv7q6s TAG=hw-11a-lkohsv ROBOFLOW_API_KEY=<คีย์> AI_API_KEY=<คีย์ของวันนี้>
EOF
chmod 600 ~/hw/env.sh && source ~/hw/env.sh   # ทุก shell ใหม่ต้อง source · gpu-scenes failover ก็ source ผ่าน ssh
export GH_EVIDENCE_TOKEN=github_pat_...         # เฉพาะ shell นี้ · ไม่เขียนลงไฟล์
git clone --branch evidence-live --single-branch https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/nghubly/cwn-id11-track-a.git ~/evidence
mkdir -p ~/hw/results ~/evidence/evidence/live/timelapse/frames && echo setup > ~/hw/PHASE
nohup python3 recorder.py --nonce "$NONCE" --examinee 11a --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &
echo $! > ~/recorder.pid
mv ~/vast_instance_start.json ~/evidence/evidence/live/
bash ~/hw/app/ai/rent.sh check          # ต้องได้ cuda True gpus 2
```

## 2 · setup → train (M1 · M2)

```bash
bash ~/hw/app/ai/rent.sh setup          # split.json · DATA-CARD.md · data.yaml · K6
```

เครื่องเรา (ก่อนสั่ง train): เปิด tunnel แล้วเปิด capture ไว้ · capture **รอ** จน feed `/api/state` บอก PHASE = `train` (feed เริ่มใน `rent.sh train`) จึงจับภาพแรก และหยุดเองเมื่อ PHASE เปลี่ยน (K15 ภาพทุกภาพต้องอยู่ในช่วง) · ภาพละ ≤ 100 KB ให้ภาพทั้งหมดรวม ≤ 30 MB

```powershell
ssh -N -L 8090:127.0.0.1:8090 -L 18080:127.0.0.1:8080 root@<host> -p <port>
cd hw/app/dashboard
node capture.mjs --phase train --vast-state ..\..\..\..\vast-state.json --scp "root@<host>:~/evidence/evidence/live/timelapse/frames/" --scp-port <port>
```

เครื่องเรา หน้าต่างที่ 2 (เปิดพร้อมกันได้เลย · รอจน PHASE = `eval` เอง):

```powershell
cd hw/app/dashboard
node capture.mjs --phase eval --vast-state ..\..\..\..\vast-state.json --scp "root@<host>:~/evidence/evidence/live/timelapse/frames/" --scp-port <port>
```

## 2–3 · train → eval (M2 · M3 · C2) ในคำสั่งเดียว

```bash
bash ~/hw/app/ai/rent.sh train && bash ~/hw/app/ai/rent.sh eval
# train ≤ 60 นาที · baseline.pt หลัง epoch 3 · best.pt · conf_threshold จาก val · จบแล้วเขียน PHASE=eval ทันที (K5)
# eval ต่อทันทีไม่มีช่วงว่าง (K4: GPU ทำงานตลอดช่วง eval) · val × baseline/trained → val_predictions.jsonl · ชุดลับ × 2 → predictions.jsonl
```

ระหว่างเทรน: ตรวจ `vast.jpg` ภาพแรกว่าเบลออีเมล ยอดเงิน และ API key ครบ · หลังเทรน capture ตัว `train` หยุดเองและตัว `eval` เริ่มจับเอง · ถ้า train ล้ม (`&&` ไม่รัน eval) แก้แล้วสั่ง `rent.sh train` ใหม่

## 4 · serve + C1 (เว็บบนเครื่องเราต่อ GPU)

```bash
bash ~/hw/app/ai/rent.sh serve
```

เครื่องเรา: เปิดเว็บโหมด GPU ผ่าน tunnel พอร์ต 18080

```powershell
cd hw/app
# .env: AI_MODE=gpu · AI_BASE_URL=http://host.docker.internal:18080 · AI_API_KEY=<ค่าเดียวกับเครื่องเช่า> · VAST_INSTANCE_ID=<id> · GIT_COMMIT=<sha สั้น>
docker compose up -d --build        # mock-ai/nginx ในเครื่องเราเปิดด้วยแต่เว็บใช้ AI_BASE_URL ที่ชี้ tunnel
```

```powershell
cd hw/app/e2e
node gpu-scenes.mjs e2e --hidden $HOME\hw-hidden-a\hidden_eval --ssh root@<host> --ssh-port <port>
```

สคริปต์หา 10 รายการแรกของ `ORDER` (`sha256("lkohsvbv7q6s:" + id)`) · ส่งผ่านหน้า `/submit` · อัด `evidence/gif/gpu-e2e.gif` (เห็น `build-stamp` + `/telemetry` 8 แถว `up` ทั้ง 2 กลุ่ม) · พิมพ์ตาราง `request_id` แล้วตรวจกับ `nginx_access.log` บนเครื่องเช่าผ่าน ssh → คัดลอกไปเติม `results/deploy/E2E.md`

## 5 · load → failover (C3 · C4)

```bash
bash ~/hw/app/ai/rent.sh load           # c1 → c2 → c3 · summary.json · สำเนา nginx*.conf
```

ระหว่าง c3 (เครื่องเรา):

```powershell
cd hw/app/e2e; node gpu-scenes.mjs load --hidden $HOME\hw-hidden-a\hidden_eval   # เว็บส่งงานเอง 10 วินาที แล้วอัด /telemetry 20 วินาที → gpu-load.gif
```

**หน้า `/telemetry` นับเฉพาะคำขอที่เว็บส่งเอง** (DESIGN 6.5) สคริปต์จึงป้อนงานผ่านเว็บ · ผ่านเมื่อผลรวมตัวนับของทั้ง 81xx และ 82xx โตขึ้น

failover: **อย่ารัน `rent.sh failover` เอง** · สคริปต์สั่งผ่าน ssh ให้ (`source ~/hw/env.sh && bash ~/hw/app/ai/rent.sh failover`) เพื่อรู้วินาทีที่ 0 จากบรรทัด `t0=` ของ loadgen

```powershell
cd hw/app/e2e; node gpu-scenes.mjs failover --hidden $HOME\hw-hidden-a\hidden_eval --ssh root@<host> --ssh-port <port>
```

1. เว็บส่งงานต่อเนื่อง (คิว 40–70 รายการ) · NGINX แยก pool ของเว็บ (`yolo_web`) จาก loadgen (`yolo`) → เว็บลองทุก 82xx เองหลังหยุด
2. วินาทีที่ 30 `cluster.sh stop-gpu 1` (kill -9 ทุก process 82xx) · 90 วินาที · N_f จาก c3
3. สคริปต์ตัด GIF วินาทีที่ 25–45 · exit 1 ถ้า 82xx ไม่ `down` ครบ 4 แถวภายในวินาทีที่ 45 หรือ 81xx ไม่ up/ตัวนับไม่โต → อัดใหม่ได้ด้วยการรันสคริปต์อีกครั้ง (หลังเปิด GPU 1 กลับด้วย `rent.sh serve`) · README ให้ `hw_checker` ใช้**รอบแรก**: รอบแรกเป็นเจ้าของ `failover_timeline.json` และ `summary.json` เสมอ ส่วนรอบซ้ำเขียน `failover_timeline.rerun-<t0>.json` แยก ไม่ทับ (ใช้แค่อัด GIF ใหม่)

## 6 · teardown (ขั้นที่ 7)

```bash
bash ~/hw/app/ai/rent.sh timelapse      # train.mp4 · eval.mp4 ≤ 10 MB
bash ~/hw/app/ai/rent.sh teardown       # หยุดทุก process · gzip ล็อก > 50 MB · ลบ api_key.conf
vastai show instance <id> --raw > ~/evidence/evidence/live/vast_instance_end.json   # ลบค่าลับก่อน
kill $(cat ~/recorder.pid); tail -f ~/recorder.log   # รอ final_push=ok
```

เครื่องเรา ตามลำดับ:

1. `scp -r` `~/hw/results/` กลับมาที่ `hw/results/` (**ห้ามแก้ไฟล์**) · weights อยู่ใน `results/train/weights/` ไม่ commit
2. ตรวจบน GitHub ว่า commit ล่าสุดของ `evidence-live` มี heartbeat ช่วง `teardown`
3. ลบเครื่อง → `vastai show instances` + เวลา UTC บรรทัดแรก → `instances_empty.txt`
4. ภายใน 60 นาที: `vast_backcheck.mp4` (Billing → Instances ว่าง · นาฬิกา UTC + nonce · เบลอ)
   ```powershell
   cd hw/app/dashboard
   node backcheck.mjs --vast-state ..\..\..\..\vast-state.json --instance-id <id>   # → ~/.coolercheck-capture/vast_backcheck.mp4
   ```
   เปิดดูทั้งไฟล์ก่อนคัดลอกไป `evidence/live/` (ไม่มีอีเมล ยอดคงเหลือ API key หลุดสักเฟรม · ยอดของแถว instance อ่านได้)
5. หลังลบ 1–24 ชม.: `vast_billing.csv` → push ลำดับ 3–5 ขึ้น `evidence-live`
6. ลบ token `hw-evidence-11a` · เขียน `results/cost.md`
7. เติม `COMPARE.md` · `SERVING.md` · `E2E.md` · `DELIVERY.md` แล้ว `git tag hw-final && git push origin main hw-final` · `gh release create hw-final results/train/weights/best.pt results/train/weights/baseline.pt --title hw-final --notes weights`

## 7 · ความเสี่ยงและสิ่งที่แก้แล้ว (ซ้อม 2026-12-17)

| # | ความเสี่ยง | สถานะ |
|---|---|---|
| R-1 | `gpu-failover.gif` ไม่ผ่าน: เดิมเว็บกับ loadgen ใช้ `upstream yolo` ร่วมกัน · loadgen ส่งคำขอมากกว่าเว็บหลายร้อยเท่าจึงเป็นฝ่ายเจอ 82xx ที่ตายก่อน NGINX พัก 82xx ให้ทั้ง pool → คำขอของเว็บไม่ไปที่ 82xx อีก → แถว 82xx ไม่ได้ `down` จากความล้มเหลว และต้องรอเงียบ 30 วินาที (สเปก) | ✅ แก้แล้ว: `upstream yolo_web` แยกให้เว็บ (เลือกด้วย header `X-Item-Name` ที่มีแต่เว็บส่ง · DESIGN 5.4) · ซ้อมเทียบ: แบบเดิม 82xx ยัง `up` ทั้ง 4 แถวถึงวินาทีที่ 48 → แบบใหม่ `down` ครบที่วินาทีที่ 33.4 · loadgen errors=0 |
| R-2 | สลับ c1 → c2 → c3 ไม่ได้จริง: `nginx -s reload -c <ไฟล์ใหม่>` ทำให้ master อ่านไฟล์**เดิม**ซ้ำ | ✅ `rent.sh nginx_use` ปิด master เดิม (QUIT · รอจนออกจริง · zombie นับว่าตาย) แล้วเปิดด้วย conf ใหม่ · ซ้อมแล้ว master ใช้ไฟล์ตามแบบทุกครั้ง |
| R-3 | วินาทีที่ 0 ของ GIF ไม่ตรงกับ loadgen | ✅ `loadgen.py failover` พิมพ์ `t0=` ทันทีที่เริ่ม · `gpu-scenes.mjs` อ่านบรรทัดนี้แล้วตัด 25–45 |
| R-4 | ต้องมี repo + `evidence-live` ก่อนเปิด recorder | ✅ สร้างและ push แล้ว 2026-12-18 (`nghubly/cwn-id11-track-a`) |
| R-5 | เครื่องเรายังไม่มี Python · ffmpeg · vastai · gh · ssh key · `npm ci` ของ dashboard/e2e · storage state | ✅ ติดตั้งครบ · vastai ต่อ API ได้ · ⏳ เหลือ storage state ของ Vast.ai (ส่วนที่ 0) |
| R-6 | ภาพ timelapse อยู่นอกช่วง (K15) · ช่วง `train` ยาวเกิน 60 นาทีเพราะ PHASE ค้างเป็น train จนสั่ง `rent.sh eval` (K5) | ✅ `capture.mjs` อ่าน PHASE จาก feed `/api/state`: รอก่อนเริ่ม · หยุดเองเมื่อเปลี่ยน · `rent.sh train` เขียน PHASE=eval ทันทีที่เทรนจบ |
| R-7 | ภาพ timelapse รวมเกิน 30 MB (คุมแค่ 150 KB ต่อภาพ) | ✅ ลด quality จนภาพละ ≤ 100 KB (~270 ภาพ ≤ 27 MB) · เตือนเมื่อรวมเกิน 30 MB |
| R-8 | `results/train/data.yaml` เป็นสำเนา yaml ของ Roboflow ที่ใช้ `../train/images` → เทรนจากโฟลเดอร์ใหม่หาภาพไม่เจอ | ✅ `prepare_data.py` เขียน yaml ที่แปลง path เป็นแบบเต็มแล้ว (ไม่มี `test`) · เทสต์ `test_prepare_data_writes_split_card_yaml` โหลดซ้ำได้ภาพครบ |
| R-9 | อัด failover ซ้ำแล้ว timeline เป็นของรอบหลัง แต่ `hw_checker` ใช้รอบแรก | ✅ รอบแรกเป็นเจ้าของ `failover_timeline.json` · รอบซ้ำเขียน `.rerun-<t0>.json` · summarize นับเฉพาะ run ของ timeline |
| R-10 | GIF รวมเกิน 90 MB (Test Case + bughunt 82.4 MB แล้ว) | ✅ `gpu-scenes.mjs` อัด GIF ฉาก GPU ไฟล์ละ ≤ 2.4 MB (`make_gifs.py --max-kb`) → รวม ≤ 89.6 MB |
