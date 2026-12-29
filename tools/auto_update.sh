#!/usr/bin/env bash
# Refresh robinhood board + grade ledger + publish.
# NBA: today + tomorrow. NFL: today + next 2 days (was 7; far-out NFL flags kept flipping - BC 2026-12-29).
set -u
SITE=/home/ubby/projects/yakimaedge-site
WS=/home/ubby/.openclaw/workspace
export TZ=America/Los_Angeles
ESPN=https://site.web.api.espn.com/apis/site/v2/sports
ARGS=()
has_games() { # sport_path YYYYMMDD -> prints number of not-yet-started games
  curl -s -m 15 "$ESPN/$1/scoreboard?dates=$2" | python3 -c "import sys,json
try: ev=json.load(sys.stdin).get('events',[])
except Exception: ev=[]
print(sum(1 for e in ev if e['status']['type'].get('state')=='pre'))"
}
cd "$WS" || exit 1
for i in 0 1; do
  D=$(date -d "+$i day" +%F); YMD=$(date -d "$D" +%Y%m%d)
  [ "$(has_games basketball/nba $YMD)" -gt 0 ] || continue
  timeout 300 python3 -u robinhood_nba.py "$D" > "/tmp/auto_nba_$YMD.txt" 2>&1
  grep -q ' @ ' "/tmp/auto_nba_$YMD.txt" && ARGS+=("NBA:$(date -d "$D" '+%a %b %-d'):$D:/tmp/auto_nba_$YMD.txt")
done
for i in 0 1 2; do
  D=$(date -d "+$i day" +%F); YMD=$(date -d "$D" +%Y%m%d)
  [ "$(has_games football/nfl $YMD)" -gt 0 ] || continue
  timeout 600 python3 -u robinhood.py "$D" > "/tmp/auto_nfl_$YMD.txt" 2>&1
  grep -q ' @ ' "/tmp/auto_nfl_$YMD.txt" && ARGS+=("NFL:$(date -d "$D" '+%a %b %-d'):$D:/tmp/auto_nfl_$YMD.txt")
done
cd "$SITE" || exit 1
git pull -q --rebase origin main
[ ${#ARGS[@]} -gt 0 ] && python3 tools/build_picks.py "${ARGS[@]}"
python3 tools/ledger.py ingest
python3 tools/ledger.py grade
if ! git diff --quiet -- public/data; then
  git add public/data && git commit -qm "auto: robinhood board + ledger $(date '+%F %H:%M')" && git push -q origin main
  echo "pushed"
else
  echo "no changes"
fi
echo "slates: ${ARGS[*]}"
