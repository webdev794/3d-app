#!/bin/bash
# Runs one browser job under the PC-wide browser.lock (one test browser at a time, no flutter build running, >= 2 GB free RAM
# and >= 2 GB free commit; coordinator rule).
# (The lock checked and held in both scratchpad folders the agents use.)
# (Set LOCK_DIRS to the folders holding browser.lock when they move: "dir1 dir2".)
# (AGENT-RULES 7: a lock is never stale by age; after writing our stamp wait 2 s and read it again: another stamp won.)
L1=${LOCK_DIRS%% *}/browser.lock; [ -z "$LOCK_DIRS" ] && L1=/d/systemp/claude/d--3d-app/f8ed271f-373f-48f2-8ab8-74454c4c0e9f/scratchpad/browser.lock
L2=/d/systemp/claude/0fe865e4811eb60b/f8ed271f-373f-48f2-8ab8-74454c4c0e9f/scratchpad/browser.lock
STAMP="${AGENT:-RECIPE} $(date '+%Y-%m-%d %H:%M:%S') $$"
# (COORD 2026-12-11, user: a SECOND test-browser lane (browser2.lock) when memory allows: lane 1 needs >= 2 GB free RAM and
#  commit, lane 2 >= 4 GB free commit and 3 GB free RAM, so two browsers never run the PC out of memory.)
D1=${L1%/*}; D2=${L2%/*}; GOT=""
while true; do
  fl=0; for F in $D1/flutter.lock $D2/flutter.lock; do [ -f "$F" ] && fl=1; done
  if [ $fl = 1 ]; then echo "waiting: flutter.lock held (app build running)" >&2; node -e "setTimeout(()=>{},20000)"; continue; fi
  # (COORD 2026-12-22: the tester has first claim on a freed lane. While TESTER14 waits for one (tester-waiting holds its
  #  live pid), other browser jobs wait too; merges (gate.cjs) do not. A flag whose pid is gone is removed.)
  TW=$D2/tester-waiting
  if [ "${AGENT}" != TESTER14 ] && [ -f "$TW" ]; then
    case "$*" in *gate.cjs*) ;; *)
      twp=$(cat "$TW" 2>/dev/null | tr -dc '0-9')
      if [ -n "$twp" ] && kill -0 "$twp" 2>/dev/null; then echo "waiting: the tester has first claim on the next free lane" >&2; node -e "setTimeout(()=>{},10000)"; continue; fi
      rm -f "$TW";;
    esac
  fi
  mem=$(powershell -NoProfile -Command "\$o = Get-CimInstance Win32_OperatingSystem; \"\$(\$o.FreePhysicalMemory) \$(\$o.FreeVirtualMemory)\"")
  free=$(echo "$mem" | awk '{print $1}' | tr -dc '0-9'); commit=$(echo "$mem" | awk '{print $2}' | tr -dc '0-9')
  # (COORD 2026-12-22 16:3x, user: more test browsers. A THIRD lane (browser3.lock) opens only when memory allows:
  #  >= 4 GB free RAM and >= 5 GB free commit (was 6 GB; lowered 17:1x with 6 agents: free commit sat just under 6 GB, lane 3 never opened).)
  # (COORD 22 Dec 17:3x: lane 3 OFF again. The processor (6 cores) is the limit: each test browser draws the 3D on the
  #  processor with ~5 cores, so a third browser only slowed all three (100 % CPU, 60 s Studio time-outs). Two lanes.)
  # (COORD 23 Dec 13:2x, user: "give separate browser to Fixed, being checked": lane 1 (browser.lock) belongs to the
  #  testers only. Fixer jobs and merges (any AGENT not TESTER*) take lane 2 (browser2.lock) only.)
  LANES="browser2.lock"; [ "${AGENT#TESTER}" != "${AGENT}" ] && LANES="browser.lock browser2.lock"
  # (COORD 23 Dec 15:3x: a merge's gate check (gate.cjs while viewer.lock is held) may take lane 1 too: no tester can run
  #  during a merge, so lane 1 would sit idle while the merge waits for lane 2.)
  case "$*" in *gate.cjs*) { [ -s $D1/viewer.lock ] || [ -s $D2/viewer.lock ]; } && LANES="browser.lock browser2.lock";; esac
  for NAME in $LANES; do
    if [ $NAME = browser.lock ]; then { [ "${free:-0}" -lt 2097152 ] || [ "${commit:-0}" -lt 2097152 ]; } && continue
    elif [ $NAME = browser2.lock ]; then { [ "${free:-0}" -lt 3145728 ] || [ "${commit:-0}" -lt 4194304 ]; } && continue
    else { [ "${free:-0}" -lt 4194304 ] || [ "${commit:-0}" -lt 5242880 ]; } && continue; fi
    busy=0; for D in $D1 $D2; do [ -f "$D/$NAME" ] && busy=1; done
    [ $busy = 1 ] && continue
    for D in $D1 $D2; do echo "$STAMP" > "$D/$NAME"; done
    node -e "setTimeout(()=>{},2000)"
    ok=1; for D in $D1 $D2; do [ "$(cat "$D/$NAME" 2>/dev/null)" = "$STAMP" ] || ok=0; done
    if [ $ok = 1 ]; then GOT=$NAME; break; fi
    for D in $D1 $D2; do [ "$(cat "$D/$NAME" 2>/dev/null)" = "$STAMP" ] && rm -f "$D/$NAME"; done
  done
  [ -n "$GOT" ] && break
  echo "waiting: browser lanes busy ($(cat $D1/browser.lock 2>/dev/null | head -1) | $(cat $D1/browser2.lock 2>/dev/null | head -1)); free RAM ${free} KB, commit ${commit} KB" >&2
  node -e "setTimeout(()=>{},$(( (RANDOM % 5000) + 10000 )))"
done
"$@"; rc=$?
# (Only our own lock is removed: another agent may hold it now.)
for D in $D1 $D2; do [ "$(cat "$D/$GOT" 2>/dev/null)" = "$STAMP" ] && rm -f "$D/$GOT"; done
exit $rc
