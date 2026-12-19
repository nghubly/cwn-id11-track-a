#!/usr/bin/env bash
# CoolerCheck · ลำดับงานบนเครื่องที่เช่า (ดูขั้นตอนเต็มใน hw/docs/RUNBOOK-GPU.md)
#
#   bash ~/hw/app/ai/rent.sh check            ตรวจ GPU 2 ใบ · nginx ≥ 1.18 · env ที่ต้องมี
#   bash ~/hw/app/ai/rent.sh setup            phase setup  · ติดตั้ง · ดาวน์โหลด Dataset · split.json · DATA-CARD
#   bash ~/hw/app/ai/rent.sh train            phase train  · เทรน ≤ 60 นาที (baseline.pt ที่ epoch 3) + dashboard feed
#   bash ~/hw/app/ai/rent.sh eval             phase eval   · เปิด c3 + NGINX · val × 2 · ชุดลับ × 2
#   bash ~/hw/app/ai/rent.sh serve            phase serve  · c3 + NGINX ค้างไว้ให้เว็บบนเครื่องเรา (C1)
#   bash ~/hw/app/ai/rent.sh load             phase load   · c1 → c2 → c3 ตาม README (NGINX reload ทุกแบบ)
#   bash ~/hw/app/ai/rent.sh failover         phase failover · 90 วินาที หยุด GPU 1 ที่วินาทีที่ 30
#   bash ~/hw/app/ai/rent.sh timelapse        รวม frames เป็น train.mp4 · eval.mp4
#   bash ~/hw/app/ai/rent.sh teardown         phase teardown · หยุด process ทั้งหมด · gzip ล็อก > 50 MB
#
# ต้องตั้งก่อน (พิมพ์ใน shell ไม่เขียนลงไฟล์ใน repo):
#   export NONCE=lkohsvbv7q6s TAG=hw-11a-lkohsv ROBOFLOW_API_KEY=... AI_API_KEY=<สุ่มเอง>
# โครงบนเครื่อง: ~/hw/app (สำเนา hw/app) · ~/hw/results · ~/hw/PHASE · ~/hidden_eval (manifest.csv + ภาพ) · ~/evidence
set -euo pipefail

HW="${HW:-$HOME/hw}"
APP="$HW/app"
R="$HW/results"
DATA="${DATA:-$HOME/datasets/soda-bottles-4}"
HIDDEN="${HIDDEN:-$HOME/hidden_eval}"
PY="${PYTHON:-python3}"
EPOCHS="${EPOCHS:-40}" IMGSZ="${IMGSZ:-1024}" BATCH="${BATCH:-16}" BUDGET_MIN="${BUDGET_MIN:-50}"
LEVELS="${LEVELS:-1,2,4,8,16,32,48,64,96,128,192,256}"
export HW

phase() { echo "$1" > "$HW/PHASE"; echo "== phase $1 · $(date -u +%FT%TZ)"; }
need() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "rent.sh: ต้องตั้ง env $v" >&2; exit 1; }; done; }
# zombie (STAT Z) นับว่าตายแล้ว: ถ้า PID 1 ของเครื่องไม่เก็บ process กำพร้า master เดิมจะค้างเป็น zombie และ kill -0 ยังผ่าน
alive() { kill -0 "$1" 2>/dev/null && [ "$(ps -o stat= -p "$1" 2>/dev/null | cut -c1)" != Z ]; }
nginx_use() {   # <conf> · ปิด master เดิมแล้วเปิดด้วย conf ของแบบนั้น (ล็อกเขียนต่อไฟล์เดิมใน results/serving)
  # ห้ามใช้ `nginx -s reload -c <ไฟล์ใหม่>`: master อ่านไฟล์ที่ใช้ตอนเปิดซ้ำ จึงไม่ได้เปลี่ยนแบบ
  mkdir -p "$R/serving"; nginx -t -c "$APP/nginx/$1"
  local pid
  if [ -f /run/nginx-hw.pid ] && pid="$(cat /run/nginx-hw.pid)" && alive "$pid"; then
    kill -QUIT "$pid"                       # graceful · รอจน master เดิมออกจริง (สูงสุด 15 วินาที)
    for _ in $(seq 1 30); do alive "$pid" || break; sleep 0.5; done
    if alive "$pid"; then kill -TERM "$pid"; sleep 1; fi
  fi
  nginx -c "$APP/nginx/$1" </dev/null >>"$R/serving/nginx-start.log" 2>&1; sleep 1
  curl -sf http://127.0.0.1:8080/healthz >/dev/null && echo "nginx $1 ok"
}
api_key_conf() {
  need AI_API_KEY
  printf 'map $http_authorization $hw_auth_ok {\n  default 0;\n  "Bearer %s" 1;\n}\n' "$AI_API_KEY" > "$APP/nginx/api_key.conf"
  chmod 600 "$APP/nginx/api_key.conf"
}

case "${1:-}" in
  check)
    "$PY" -c "import torch;print('cuda', torch.cuda.is_available(), 'gpus', torch.cuda.device_count())"
    nvidia-smi --query-gpu=index,name,memory.total --format=csv
    nginx -v
    need NONCE TAG AI_API_KEY
    [ "$TAG" = "hw-11a-${NONCE:0:6}" ] || { echo "TAG ไม่ตรงกับ nonce" >&2; exit 1; }
    [ -f "$HIDDEN/manifest.csv" ] && echo "hidden_eval $(($(wc -l < "$HIDDEN/manifest.csv") - 1)) รายการ"
    ;;
  setup)
    need ROBOFLOW_API_KEY
    phase setup
    apt-get update -qq && apt-get install -y -qq libgl1 libglib2.0-0 nginx ffmpeg curl git >/dev/null
    "$PY" -m pip install -q -r "$APP/ai/requirements-gpu.txt"
    mkdir -p "$R"/{train,quality,serving,deploy}
    cp "$HIDDEN/manifest.csv" "$R/quality/manifest.csv"
    "$PY" "$APP/ai/train/prepare_data.py" --download "$DATA" --results-dir "$R" --hidden-manifest "$HIDDEN/manifest.csv"
    ;;
  train)
    need NONCE TAG
    phase train
    pgrep -f "dashboard/feed.py" >/dev/null || nohup "$PY" "$APP/dashboard/feed.py" --hw "$HW" --evidence "$HOME/evidence" > "$HW/feed.log" 2>&1 &
    "$PY" "$APP/ai/train/train.py" --data "$R/train/data.yaml" --results-dir "$R" \
      --epochs "$EPOCHS" --imgsz "$IMGSZ" --batch "$BATCH" --time-budget-min "$BUDGET_MIN" --device 0
    phase eval   # K5: close the train phase (≤ 60 min) now, not when `rent.sh eval` is typed later
    ls -la "$R/train/weights"
    ;;
  eval)
    need NONCE TAG AI_API_KEY
    phase eval
    api_key_conf
    bash "$APP/ai/serve/cluster.sh" c3
    nginx_use nginx.gpu.conf
    for m in baseline trained; do "$PY" "$APP/ai/eval/run_eval.py" --set val --model $m --data "$R/train/data.yaml" --results-dir "$R"; done
    for m in baseline trained; do "$PY" "$APP/ai/eval/run_eval.py" --set hidden --model $m --hidden-eval "$HIDDEN" --results-dir "$R"; done
    ;;
  serve)
    need AI_API_KEY
    phase serve
    api_key_conf
    bash "$APP/ai/serve/cluster.sh" status | grep -q 8204 || bash "$APP/ai/serve/cluster.sh" c3
    nginx_use nginx.gpu.conf
    echo "เครื่องเรา: ssh -N -L 18080:127.0.0.1:8080 -L 8090:127.0.0.1:8090 root@<host> -p <port>"
    ;;
  load)
    need NONCE TAG AI_API_KEY
    phase load
    api_key_conf
    for c in c1 c2 c3; do
      bash "$APP/ai/serve/cluster.sh" stop || true
      bash "$APP/ai/serve/cluster.sh" "$c"
      case $c in c1) nginx_use nginx_c1.conf;; c2) nginx_use nginx_c2.conf;; c3) nginx_use nginx.gpu.conf;; esac
      (cd "$HW" && "$PY" "$APP/ai/loadgen/loadgen.py" capacity --config "$c" --levels "$LEVELS" --hidden-eval "$HIDDEN")
    done
    (cd "$HW" && "$PY" "$APP/ai/loadgen/summarize.py")
    cp "$APP/nginx/nginx.gpu.conf" "$R/serving/nginx.conf"
    cp "$APP/nginx/nginx_c1.conf" "$APP/nginx/nginx_c2.conf" "$R/serving/"
    ;;
  failover)
    need NONCE TAG AI_API_KEY
    phase failover
    bash "$APP/ai/serve/cluster.sh" status | grep -q 8204 || { bash "$APP/ai/serve/cluster.sh" c3; nginx_use nginx.gpu.conf; }
    (cd "$HW" && "$PY" "$APP/ai/loadgen/loadgen.py" failover --hidden-eval "$HIDDEN" \
       --stop-cmd "bash $APP/ai/serve/cluster.sh stop-gpu 1")
    (cd "$HW" && "$PY" "$APP/ai/loadgen/summarize.py")
    ;;
  timelapse)
    F="$HOME/evidence/evidence/live/timelapse"
    for p in train eval; do
      ls "$F/frames/${p}_"*.jpg >/dev/null 2>&1 || continue
      ffmpeg -y -loglevel error -framerate 1 -i "$F/frames/${p}_%04d.jpg" -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p "$F/$p.mp4"
      [ "$(stat -c %s "$F/$p.mp4")" -le 10485760 ] || ffmpeg -y -loglevel error -framerate 1 -i "$F/frames/${p}_%04d.jpg" -vf scale=960:-2 -c:v libx264 -crf 32 -preset slow -pix_fmt yuv420p "$F/$p.mp4"
      ls -la "$F/$p.mp4"
    done
    ;;
  teardown)
    phase teardown
    bash "$APP/ai/serve/cluster.sh" stop || true
    nginx -s quit -c "$APP/nginx/nginx.gpu.conf" 2>/dev/null || true
    pkill -f "dashboard/feed.py" || true
    for f in "$R"/serving/*.log; do [ "$(stat -c %s "$f")" -gt 52428800 ] && gzip -k "$f" && echo "gzip $f"; done
    rm -f "$APP/nginx/api_key.conf"
    echo "ต่อไป: kill <pid recorder> (ไม่ใช้ -9) แล้วรอ final_push=ok ใน ~/recorder.log"
    ;;
  *) sed -n 2,16p "$0"; exit 1;;
esac
