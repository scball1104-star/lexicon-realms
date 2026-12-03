#!/usr/bin/env bash
# bot2 2026-12-02: run the bot2 re-measure jobs, at most $P (default 4) node processes of this lane at once (xargs -P), each
# with a wall timeout. A job line: tag cls build from to seed cap legacy(0|1). Output: one JSON per job in $OUT (bandrun.mjs,
# --pending NONE so it never pops another lane's pending list), START/END lines in $OUT/../queue_log.txt.
#   bash qa/bot/bot2_queue.sh jobs.txt [P] [wall_minutes]
JOBS="$1"; P="${2:-4}"; WALL="${3:-75}"
OUT=D:/LQOnline/rc/bot2/runs; LOG=D:/LQOnline/rc/bot2/queue_log.txt
cd "$(dirname "$0")/../.." || exit 1
mkdir -p "$OUT"
run_one() {
  set -- $1
  local tag=$1 cls=$2 build=$3 from=$4 to=$5 seed=$6 cap=$7 legacy=$8
  local name="${tag}_${cls}_${build}_${from}-${to}_s${seed}"
  echo "$(date '+%F %T') START $name" >> "$LOG"
  # a start that dies at once (the shared PC refused a process: seen 2026-12-02 11:09 ET, every job ended in 1 s with no
  # output) is tried again after 30 s, up to 3 times
  local k t0
  for k in 1 2 3; do
    t0=$(date +%s)
    QA_BOT_LEGACY="$legacy" timeout "$((WALL*60))" node qa/rc/bandrun.mjs --pending NONE --tag "$tag" --cls "$cls" --build "$build" --from "$from" --to "$to" --seed "$seed" --cap "$cap" --out "$OUT" > "$OUT/$name.out" 2> "$OUT/$name.err"
    grep -q BANDRUN_DONE "$OUT/$name.out" && break
    [ $(( $(date +%s) - t0 )) -gt 60 ] && break
    echo "$(date '+%F %T') RETRY $name (try $k ended at once)" >> "$LOG"; sleep 30
  done
  echo "$(date '+%F %T') END $name exit=$? $(grep BANDRUN_DONE "$OUT/$name.out" | tail -1)" >> "$LOG"
}
export -f run_one; export OUT LOG WALL
grep -v '^\s*#' "$JOBS" | grep -v '^\s*$' | xargs -d '\n' -P "$P" -I{} bash -c 'run_one "$@"' _ {}
echo "$(date '+%F %T') QUEUE_DONE" >> "$LOG"
