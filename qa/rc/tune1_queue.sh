#!/usr/bin/env bash
# tune1 2026-12-02: run band jobs from a list file, AT MOST 3 at once (xargs -P 3 holds the limit itself; no process count
# that can fail open, see the rcbots lane incident). One line per job: tag cls build from to seed cap [extra args...].
# Each job has a wall timeout (default 80 min) and logs START/END with the live node count from ps.
#   bash qa/rc/tune1_queue.sh <jobs.txt> [wallMin]
JOBS="$1"; WALL="${2:-80}"
OUT=D:/LQOnline/rc/tune1/runs; LOG=D:/LQOnline/rc/tune1/queue_log.txt
cd "$(dirname "$0")/../.." || exit 1
run1() {
  set -f
  set -- $1
  local tag=$1 cls=$2 build=$3 from=$4 to=$5 seed=$6 cap=$7; shift 7
  local name="${tag}_${cls}_${build}_${from}-${to}_s${seed}"
  echo "$(date '+%F %T') START $name live_node=$(ps -W | grep -ci nodejs)" >> "$LOG"
  timeout "$((WALL*60))" node qa/rc/bandrun.mjs --tag "$tag" --cls "$cls" --build "$build" --from "$from" --to "$to" --seed "$seed" --cap "$cap" --out "$OUT" "$@" > "$OUT/$name.out" 2> "$OUT/$name.err"
  echo "$(date '+%F %T') END $name exit=$? $(tail -1 "$OUT/$name.out")" >> "$LOG"
}
export -f run1; export OUT LOG WALL
grep -v '^\s*#' "$JOBS" | grep -v '^\s*$' | tr '\n' '\0' | xargs -0 -P 3 -I{} bash -c 'run1 "$1"' _ {}
echo "$(date '+%F %T') QUEUE_DONE $JOBS" >> "$LOG"
