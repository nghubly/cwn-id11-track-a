#!/usr/bin/env bash
# เปิด/ปิด process ของ ai/serve/server.py บนเครื่องที่เช่า ให้ตรงกับ 3 แบบของ README "การวัด Serving"
#
#   bash app/ai/serve/cluster.sh c1            1 process GPU 0 พอร์ต 8101 · MAX_BATCH=1
#   bash app/ai/serve/cluster.sh c2            1 process GPU 0 พอร์ต 8101 · MAX_BATCH=32 รอ 5 ms
#   bash app/ai/serve/cluster.sh c3            PROCS process ต่อ GPU (ค่าเริ่ม 4) · 8101–810N (GPU 0) · 8201–820N (GPU 1)
#   bash app/ai/serve/cluster.sh stop-gpu 1    kill -9 ทุก process ของกลุ่ม GPU 1 (ใช้ตอน Failover วินาทีที่ 30)
#   bash app/ai/serve/cluster.sh stop          ปิดทุก process
#   bash app/ai/serve/cluster.sh status        พอร์ตที่เปิดอยู่ + /health
#
# แต่ละแบบต้องคู่กับ NGINX: c1 → nginx_c1.conf · c2 → nginx_c2.conf · c3 → nginx.gpu.conf
# ค่าที่ปรับได้ (รายงานค่าจริงใน SERVING.md): PROCS · MAX_BATCH_C2 · BATCH_WAIT_MS · PYTHON · HW
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
HW="${HW:-/root/hw}"
PY="${PYTHON:-python3}"
PROCS="${PROCS:-4}"
MAX_BATCH_C2="${MAX_BATCH_C2:-32}"
BATCH_WAIT_MS="${BATCH_WAIT_MS:-5}"
LOGS="$HW/results/serving/serve-logs"
PIDS="$HW/run/serve"
mkdir -p "$LOGS" "$PIDS"

die() { echo "cluster.sh: $*" >&2; exit 1; }

start_one() {   # <gpu> <port> <max_batch>
  local gpu=$1 port=$2 batch=$3
  CUDA_VISIBLE_DEVICES=$gpu GPU_ID=$gpu MAX_BATCH=$batch BATCH_WAIT_MS=$BATCH_WAIT_MS RESULTS_DIR="$HW/results" \
    nohup "$PY" -m uvicorn server:app --app-dir "$HERE" --host 127.0.0.1 --port "$port" --log-level warning \
    >>"$LOGS/$port.log" 2>&1 &
  echo $! >"$PIDS/$port.pid"
  echo "start gpu=$gpu port=$port MAX_BATCH=$batch pid=$!"
}

wait_up() {     # <port>...
  local p i
  for p in "$@"; do
    for i in $(seq 1 120); do
      curl -sf "http://127.0.0.1:$p/health" >/dev/null && continue 2
      sleep 1
    done
    die "port $p did not answer /health within 120 s (see $LOGS/$p.log)"
  done
  echo "up: $*"
}

stop_ports() {  # <signal> <port>...
  local sig=$1 p f; shift
  for p in "$@"; do
    f="$PIDS/$p.pid"
    [ -f "$f" ] || continue
    kill "-$sig" "$(cat "$f")" 2>/dev/null || true
    rm -f "$f"
    echo "stop port=$p signal=$sig"
  done
}

ports_of() {    # <gpu 0|1> → 81xx หรือ 82xx ที่มี pid
  local prefix=$(( 81 + $1 )) f
  for f in "$PIDS"/"$prefix"*.pid; do [ -e "$f" ] && basename "$f" .pid; done
}

all_ports() { ports_of 0; ports_of 1; }

case "${1:-}" in
  c1|c2)
    stop_ports TERM $(all_ports)
    batch=1; [ "$1" = c2 ] && batch=$MAX_BATCH_C2
    start_one 0 8101 "$batch"
    wait_up 8101
    ;;
  c3)
    [[ "$PROCS" =~ ^[1-4]$ ]] || die "PROCS must be 1–4 (ports 8101–8104 / 8201–8204)"
    stop_ports TERM $(all_ports)
    ports=()
    for i in $(seq 1 "$PROCS"); do
      start_one 0 $((8100 + i)) 32; ports+=($((8100 + i)))
      start_one 1 $((8200 + i)) 32; ports+=($((8200 + i)))
    done
    wait_up "${ports[@]}"
    ;;
  stop-gpu)
    [[ "${2:-}" =~ ^[01]$ ]] || die "usage: stop-gpu 0|1"
    stop_ports KILL $(ports_of "$2")
    ;;
  stop)
    stop_ports TERM $(all_ports)
    ;;
  status)
    for p in $(all_ports); do
      printf '%s pid=%s health=%s\n' "$p" "$(cat "$PIDS/$p.pid")" "$(curl -s -m 2 "http://127.0.0.1:$p/health" || echo down)"
    done
    ;;
  *)
    sed -n '2,12p' "$0"; exit 2
    ;;
esac
