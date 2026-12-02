#!/usr/bin/env bash
# RC measure, wave 3 (2026-12-01 23:40 ET): whole bands for the A builds, so the upper bands are not read from their
# quest-rich first levels only. Slots are counted with ps (queue2 counted with powershell, which this shell may not run:
# its count came back empty, the test failed open, and queue2 started every job at once; see bots_report.md). A count
# that is not a number now counts as full.
#   bash qa/rc/queue3.sh [slots]          from the worktree root
SLOTS=${1:-4}
OUT=D:/LQOnline/rc
SECPM=14
LOG="$OUT/queue_log.txt"
live() { ps -ef | grep -v grep | grep -c 'node.exe" qa/rc/bandrun'; }
JOBS=$(cat <<'J'
warden shieldwheel 40 45 285 1
mender tidehammer 40 45 285 1
scribe ellipsis_duelist 40 45 285 1
wayfinder falconer 40 45 285 1
inkblade night_letter 40 45 285 1
warden shieldwheel 35 40 260 1
mender tidehammer 35 40 260 1
scribe ellipsis_duelist 35 40 260 1
wayfinder falconer 35 40 260 1
inkblade night_letter 35 40 260 1
warden shieldwheel 30 35 235 1
mender tidehammer 30 35 235 1
scribe ellipsis_duelist 30 35 235 1
wayfinder falconer 30 35 235 1
inkblade night_letter 30 35 235 1
warden shieldwheel 24 30 245 1
mender tidehammer 24 30 245 1
scribe ellipsis_duelist 24 30 245 1
wayfinder falconer 24 30 245 1
inkblade night_letter 24 30 245 1
J
)
echo "# queue3 start $(date) slots=$SLOTS bash pid=$$" >> "$LOG"
n=0
while read -r cls build from to cap seed; do
  [ -z "$cls" ] && continue
  while true; do c=$(live); case "$c" in ''|*[!0-9]*) c=$SLOTS;; esac; [ "$c" -lt "$SLOTS" ] && break; sleep 30; done
  n=$((n+1))
  (
    t0=$(date +%s)
    echo "START $cls $build $from-$to cap $cap $(date +%H:%M:%S) live_before=$c" >> "$LOG"
    timeout $((cap * SECPM + 120)) node qa/rc/bandrun.mjs --cls "$cls" --build "$build" --from "$from" --to "$to" --cap "$cap" --seed "$seed" --out "$OUT/runs" > "$OUT/runs/${cls}_${build}_${from}-${to}_s${seed}.out" 2>"$OUT/runs/${cls}_${build}_${from}-${to}_s${seed}.err"
    code=$?
    echo "END $cls $build $from-$to code=$code wall=$(( ($(date +%s) - t0) / 60 ))m $(grep -h BANDRUN_DONE "$OUT/runs/${cls}_${build}_${from}-${to}_s${seed}.out")" >> "$LOG"
  ) &
  sleep 20
done <<< "$JOBS"
wait
echo "RCQUEUE3_DONE: jobs=$n $(date)" >> "$LOG"
