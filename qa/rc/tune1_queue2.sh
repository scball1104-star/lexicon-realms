#!/usr/bin/env bash
# tune1 2026-12-02: the tail queue. Waits until the first queue has started all of its jobs (its START lines = $1), then
# starts one job at a time whenever fewer than 3 of this lane's jobs are running, counted from the shared log's START and
# END lines (one writer starts jobs from then on, so the count cannot race). A job line is a bandrun line (tag cls build
# from to seed cap [args]) or GATE (node qa/sim/builds2.mjs). Each job has a wall timeout.
FIRST="$1"; JOBS="$2"; WALL="${3:-60}"
OUT=D:/LQOnline/rc/tune1/runs; LOG=D:/LQOnline/rc/tune1/queue_log.txt
cd "$(dirname "$0")/../.." || exit 1
running() { echo $(( $(grep -c ' START ' "$LOG") - $(grep -c ' END ' "$LOG") )); }
until [ "$(grep -c ' START ' "$LOG")" -ge "$FIRST" ]; do sleep 15; done
set -f
while IFS= read -r line; do
  [ -z "$line" ] && continue
  until [ "$(running)" -lt 3 ]; do sleep 15; done
  set -- $line
  if [ "$1" = GATE ]; then name=GATE_builds2; else name="q2_$1_$2_$3_$4-$5_s$6"; fi
  echo "$(date '+%F %T') START $name live_node=$(ps -W | grep -ci nodejs)" >> "$LOG"
  (
    if [ "$1" = GATE ]; then timeout "$((WALL*60))" node qa/sim/builds2.mjs > "$OUT/$name.out" 2> "$OUT/$name.err"
    else tag=$1 cls=$2 build=$3 from=$4 to=$5 seed=$6 cap=$7; shift 7
      timeout "$((WALL*60))" node qa/rc/bandrun.mjs --pending NONE --tag "$tag" --cls "$cls" --build "$build" --from "$from" --to "$to" --seed "$seed" --cap "$cap" --out "$OUT" "$@" > "$OUT/$name.out" 2> "$OUT/$name.err"
    fi
    echo "$(date '+%F %T') END $name exit=$? $(grep -E 'BANDRUN_DONE|BUILDS2_DONE' "$OUT/$name.out" | tail -1)" >> "$LOG"
  ) &
  sleep 2
done < "$JOBS"
wait
echo "$(date '+%F %T') QUEUE2_DONE" >> "$LOG"
