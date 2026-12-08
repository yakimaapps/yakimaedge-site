#!/usr/bin/env bash
# Refresh robinhood board + grade ledger + publish. Run by an OpenClaw cron job.
set -u
SITE=/home/ubby/projects/yakimaedge-site
WS=/home/ubby/.openclaw/workspace
export TZ=America/Los_Angeles
cd "$WS" || exit 1
TODAY=$(date +%F); DOW=$(date +%u)   # 7 = Sunday
if [ "$DOW" = 7 ]; then SUN=$TODAY; else SUN=$(date -d "next sunday" +%F); fi
timeout 300 python3 -u robinhood_nba.py "$TODAY" > /tmp/auto_nba.txt 2>&1
timeout 600 python3 -u robinhood.py "$SUN" > /tmp/auto_nfl.txt 2>&1
cd "$SITE" || exit 1
git pull -q --rebase origin main
ARGS=()
grep -q ' @ ' /tmp/auto_nba.txt && ARGS+=("NBA:$(date -d "$TODAY" '+%a %b %-d'):$TODAY:/tmp/auto_nba.txt")
grep -q ' @ ' /tmp/auto_nfl.txt && ARGS+=("NFL:$(date -d "$SUN" '+%a %b %-d'):$SUN:/tmp/auto_nfl.txt")
[ ${#ARGS[@]} -gt 0 ] && python3 tools/build_picks.py "${ARGS[@]}"
python3 tools/ledger.py ingest
python3 tools/ledger.py grade
if ! git diff --quiet -- public/data; then
  git add public/data && git commit -qm "auto: robinhood board + ledger $(date '+%F %H:%M')" && git push -q origin main
  echo "pushed"
else
  echo "no changes"
fi
