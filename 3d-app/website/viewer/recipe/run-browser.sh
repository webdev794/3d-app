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
D1=${L1%/*}; D2=${L2%/*}; GOT=""; L1FREE=""
# (COORD 31 Dec 12:4x: JOBS IN TURN. FIXER43 held both fixer lanes while older QUEUE lines (FIXER45 10:35, FIXER44 11:23)
#  waited. Every job except merges (gate.cjs) writes a ticket $D2/lanewait/<start time>-<agent>-<pid> and takes a lane
#  only when no older ticket of a live job still waits (lane 1 stays free of this rule for testers: their home lane).
#  A ticket whose job holds a lane, or whose fixer already holds another lane, does not count. A fixer agent holds ONE
#  lane at a time. The ticket goes when its job takes a lane or ends; a ticket of a finished job is removed.)
TK=""; case "$*" in *gate.cjs*) ;; *) mkdir -p $D2/lanewait; TK=$D2/lanewait/$(date +%s)-${AGENT:-RECIPE}-$$; : > "$TK"; trap 'rm -f "$TK"' EXIT;; esac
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
  # (COORD 31 Dec 12:1x, user: "use at least 3" test browsers: lane 3 (browser3.lock) is open again for fixers and
  #  testers when memory allows (>= 4 GB free RAM and >= 5 GB free commit); lane 1 stays the testers' home.)
  LANES="browser2.lock browser3.lock"; [ "${AGENT#TESTER}" != "${AGENT}" ] && LANES="browser.lock browser2.lock browser3.lock"
  # (COORD 23 Dec 15:3x: a merge's gate check (gate.cjs while viewer.lock is held) may take lane 1 too: no tester can run
  #  during a merge, so lane 1 would sit idle while the merge waits for lane 2.)
  case "$*" in *gate.cjs*) { [ -s $D1/viewer.lock ] || [ -s $D2/viewer.lock ]; } && LANES="browser.lock browser2.lock browser3.lock";; esac
  # (COORD 29 Dec 13:4x: LOW MEMORY TURNS. While lane 2 cannot open (free commit under 4 GB: only one test browser fits),
  #  fixer jobs may take lane 1 too, turn by turn with the testers. $D2/lane1-last holds the group (TESTER or FIXER) that
  #  took lane 1 last; a job of that same group takes a free lane 1 only after it has stayed free for 60 s, so a waiting
  #  job of the other group goes first. Fixers other than the one named in $D2/lane1-first (the user's top task) wait
  #  30 s more. Merges (gate.cjs) never wait. Every job that takes lane 1 writes its group into $D2/lane1-last.)
  GRP=FIXER; [ "${AGENT#TESTER}" != "${AGENT}" ] && GRP=TESTER
  # (COORD 29 Dec 17:1x, user: only testers run until tomorrow, "divide sources in testers". While $D2/fixers-paused
  #  exists: lane 1 is the home lane of TESTER18 + TESTER17, lane 2 of TESTER19 + TESTER20. A tester takes a free lane
  #  at once when it is its home lane and it did not take that lane last; otherwise only after the lane has stayed free
  #  for 30 s, so a waiting home tester (they look every 10-15 s) goes first and no lane sits idle for long. With only
  #  lane 1 open (free commit under 4 GB) lane 1 is every tester's home. $D2/browser-last and $D2/browser2-last hold
  #  the agent that took each lane last. Remove $D2/fixers-paused when fixers work again.)
  SPLIT=""; [ -f $D2/fixers-paused ] && [ "$GRP" = TESTER ] && SPLIT=1
  DELAY=0
  # (COORD 31 Dec 11:5x: the PC switched itself off twice (11:38, 11:47; Kernel-Power 41), each time just after two
  #  3D test browsers had started together. While $D2/one-lane exists, only lane 1 opens, with the low-memory turn
  #  rules (testers and fixers take turns, merges first). Delete $D2/one-lane to allow two browsers again.)
  if [ "${commit:-0}" -lt 4194304 ] || [ -f $D2/one-lane ]; then
    LANES="browser.lock"
    [ -z "$SPLIT" ] && [ "$(cat $D2/lane1-last 2>/dev/null)" = "$GRP" ] && DELAY=60
    first=$(cat $D2/lane1-first 2>/dev/null | tr -dc 'A-Z0-9')
    [ $GRP = FIXER ] && [ -n "$first" ] && [ "${AGENT}" != "$first" ] && DELAY=$((DELAY + 30))
    case "$*" in *gate.cjs*) DELAY=0;; esac
  fi
  # (COORD 31 Dec 12:1x: the PC switched itself off twice (11:38, 11:47) right after two test browsers STARTED at the
  #  same moment. So a browser starts only when no other one started in the last 60 s: $D2/browser-start holds the
  #  time and stamp of the last start; the stamp written with the lane is checked again after the 2 s wait.)
  bs=$(awk '{print $1}' $D2/browser-start 2>/dev/null | tr -dc '0-9')
  if [ -n "$bs" ] && [ $(( $(date +%s) - bs )) -lt 60 ]; then echo "waiting: another test browser started under 60 s ago" >&2; node -e "setTimeout(()=>{},10000)"; continue; fi
  OLDER=""
  if [ -n "$TK" ]; then
    LK=$(cat $D1/browser*.lock $D2/browser*.lock 2>/dev/null)
    if [ "$GRP" = FIXER ] && echo "$LK" | awk '{print $1}' | grep -qx "${AGENT:-RECIPE}"; then echo "waiting: ${AGENT:-RECIPE} already holds a test browser (one lane per fixer)" >&2; node -e "setTimeout(()=>{},10000)"; continue; fi
    me=${TK##*/}; myt=${me%%-*}
    for T in $D2/lanewait/*; do
      [ -f "$T" ] || continue; t=${T##*/}; [ "$t" = "$me" ] && continue
      tt=${t%%-*}; tp=${t##*-}; ta=${t#*-}; ta=${ta%-*}
      { [ "$tt" -lt "$myt" ] || { [ "$tt" = "$myt" ] && [ "$tp" -lt "$$" ]; }; } || continue
      kill -0 "$tp" 2>/dev/null || { rm -f "$T"; continue; }
      echo "$LK" | awk '{print $NF}' | grep -qx "$tp" && continue
      [ "${ta#TESTER}" = "$ta" ] && echo "$LK" | awk '{print $1}' | grep -qx "$ta" && continue
      OLDER=$t; break
    done
  fi
  for NAME in $LANES; do
    if [ -n "$OLDER" ]; then { [ $GRP = TESTER ] && [ $NAME = browser.lock ]; } || { echo "waiting: an older job waits for a lane ($OLDER)" >&2; continue; }; fi
    if [ $NAME = browser.lock ]; then { [ "${free:-0}" -lt 2097152 ] || [ "${commit:-0}" -lt 2097152 ]; } && continue
    elif [ $NAME = browser2.lock ]; then { [ "${free:-0}" -lt 3145728 ] || [ "${commit:-0}" -lt 4194304 ]; } && continue
    else { [ "${free:-0}" -lt 4194304 ] || [ "${commit:-0}" -lt 5242880 ]; } && continue; fi
    busy=0; for D in $D1 $D2; do [ -f "$D/$NAME" ] && busy=1; done
    if [ -n "$SPLIT" ]; then
      home=browser.lock; case "$AGENT" in TESTER19|TESTER20) home=browser2.lock;; esac
      [ "$LANES" = browser.lock ] && home=browser.lock
      WT=0; [ $NAME != $home ] && WT=30
      [ "$(cat $D2/${NAME%.lock}-last 2>/dev/null)" = "$AGENT" ] && WT=30
      if [ $busy = 1 ]; then
        if [ $NAME = browser.lock ]; then SF1=""; else SF2=""; fi
      elif [ $WT -gt 0 ]; then
        if [ $NAME = browser.lock ]; then [ -z "$SF1" ] && SF1=$(date +%s); since=$SF1
        else [ -z "$SF2" ] && SF2=$(date +%s); since=$SF2; fi
        [ $(( $(date +%s) - since )) -lt $WT ] && { echo "waiting: $NAME is free, but its own testers go first (30 s turn rule)" >&2; continue; }
      fi
    fi
    if [ $NAME = browser.lock ] && [ $DELAY -gt 0 ]; then
      if [ $busy = 1 ]; then L1FREE=""; else
        [ -z "$L1FREE" ] && L1FREE=$(date +%s)
        [ $(( $(date +%s) - L1FREE )) -lt $DELAY ] && { echo "waiting: lane 1 is free, but the other group's turn comes first (${DELAY} s rule)" >&2; continue; }
      fi
    fi
    [ $busy = 1 ] && continue
    for D in $D1 $D2; do echo "$STAMP" > "$D/$NAME"; done
    echo "$(date +%s) $STAMP" > $D2/browser-start
    node -e "setTimeout(()=>{},2000)"
    ok=1; for D in $D1 $D2; do [ "$(cat "$D/$NAME" 2>/dev/null)" = "$STAMP" ] || ok=0; done
    [ "$(cut -d' ' -f2- $D2/browser-start 2>/dev/null)" = "$STAMP" ] || ok=0
    if [ $ok = 1 ]; then GOT=$NAME; [ -n "$TK" ] && rm -f "$TK"; [ $NAME = browser.lock ] && echo "$GRP" > $D2/lane1-last; [ -n "$SPLIT" ] && echo "$AGENT" > $D2/${NAME%.lock}-last; break; fi
    for D in $D1 $D2; do [ "$(cat "$D/$NAME" 2>/dev/null)" = "$STAMP" ] && rm -f "$D/$NAME"; done
    [ "$(cut -d' ' -f2- $D2/browser-start 2>/dev/null)" = "$STAMP" ] || break
  done
  [ -n "$GOT" ] && break
  echo "waiting: browser lanes busy ($(cat $D1/browser.lock 2>/dev/null | head -1) | $(cat $D1/browser2.lock 2>/dev/null | head -1) | $(cat $D1/browser3.lock 2>/dev/null | head -1)); free RAM ${free} KB, commit ${commit} KB" >&2
  node -e "setTimeout(()=>{},$(( (RANDOM % 5000) + 10000 )))"
done
"$@"; rc=$?
# (Only our own lock is removed: another agent may hold it now.)
for D in $D1 $D2; do [ "$(cat "$D/$GOT" 2>/dev/null)" = "$STAMP" ] && rm -f "$D/$GOT"; done
exit $rc
