#!/usr/bin/env python3
"""Parse robinhood scan text output(s) into public/data/picks.json.
usage: build_picks.py SPORT:LABEL:YYYY-MM-DD:file.txt [...]  then run ledger.py ingest   (keeps existing record)"""
import json, re, sys, datetime, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'picks.json')
old = {}
try: old = json.load(open(OUT))
except Exception: pass
slates = []
thr = 3.5
for arg in sys.argv[1:]:
    sport, label, ymd, path = arg.split(':', 3)
    txt = open(path).read()
    m = re.search(r'flagging edges >= ([\d.]+)', txt)
    if m: thr = float(m.group(1).rstrip('.'))
    games = []
    for block in re.split(r'\n\s*\n', txt):
        lines = [l.rstrip() for l in block.strip().splitlines()]
        if not lines or ' @ ' not in lines[0] or lines[0].startswith('==='): continue
        head = lines[0]; flag = 'EDGE' in head
        away, home = [s.strip() for s in head.replace('⚑ EDGE', '').split(' @ ', 1)]
        g = {'away': away.split()[-1] if len(away.split()) > 1 else away, 'home': home.split()[-1] if len(home.split()) > 1 else home,
             'away_full': away, 'home_full': home, 'flag': flag, 'result': None, 'notes': []}
        for l in lines[1:]:
            s = l.strip()
            mm = re.match(r'model (.+?) (\d+)% vs PM (\d+)% \| edge (\d+) pts on (.+)$', s)
            if mm:
                team, mp, pm, e, side = mm.groups()
                mp, pm = int(mp) / 100, int(pm) / 100
                if team == home: g['model_home'], g['market_home'] = mp, pm
                else: g['model_home'], g['market_home'] = 1 - mp, 1 - pm
                g['edge_pts'] = int(e)
                g['side_full'] = side
                continue
            mm = re.match(r'model: (.+?) (\d+)% / ', s)
            if mm and 'model_home' not in g:
                g['model_home'] = int(mm.group(2)) / 100 if mm.group(1) == home else 1 - int(mm.group(2)) / 100
            mm = re.match(r'proj(?: score)?: (\w+) \d+ - (\w+) \d+', s)
            if mm: g['home_short'], g['away_short'] = mm.group(1), mm.group(2)
            if s.startswith('note:'):
                n = s[5:].strip()
                if len(n) > 95: n = n[:92].rsplit(';', 1)[0] + '…'
                g['notes'].append(n)
        if 'edge_pts' not in g:
            g['edge_pts'] = 0; g['market_home'] = None; g['side_full'] = home
        g.setdefault('home_short', g['home'][:3].upper()); g.setdefault('away_short', g['away'][:3].upper())
        g['side'] = g['home_short'] if g['side_full'] == home else g['away_short']
        # v4: the scan's ⚑ marker already applies edge/50%/raw-gap rules; edge_pts is rounded so don't re-gate on it
        # short display names
        g['away'], g['home'] = away, home
        games.append(g)
    slates.append({'sport': sport, 'date': label, 'ymd': ymd.replace('-', ''), 'games': games})
out = {'updated': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
       'model': 'robinhood v4', 'flag_threshold': thr,
       'record': old.get('record', {'w': 0, 'l': 0, 'graded': 0, 'since': 'Dec 5, 2026'}),
       'slates': slates}
json.dump(out, open(OUT, 'w'), indent=1)
print('wrote', sum(len(s['games']) for s in slates), 'games')
