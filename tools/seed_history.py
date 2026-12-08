#!/usr/bin/env python3
"""One-time: log the pre-game flags robinhood v3 made on Dec 5, 2026 (recorded in Barry's notes
before those games kicked off) into results.json, then grade them."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ledger
H = [  # sport, ymd, away, home, away_short, home_short, model_home, market_home, edge, side
 ('NBA','20261205','Memphis Grizzlies','Portland Trail Blazers','MEM','POR',0.54,0.605,7,'MEM'),
 ('NFL','20261206','Los Angeles Chargers','Tampa Bay Buccaneers','LAC','TB',0.91,0.72,19,'TB'),
 ('NFL','20261206','Houston Texans','Pittsburgh Steelers','HOU','PIT',0.58,0.46,12,'PIT'),
 ('NFL','20261206','Buffalo Bills','New England Patriots','BUF','NE',0.09,0.20,11,'BUF'),
 ('NFL','20261206','Detroit Lions','Atlanta Falcons','DET','ATL',0.17,0.26,10,'DET'),
 ('NFL','20261206','Miami Dolphins','Denver Broncos','MIA','DEN',0.83,0.92,9,'MIA'),
 ('NFL','20261206','Philadelphia Eagles','Arizona Cardinals','PHI','ARI',0.28,0.36,8,'PHI'),
 ('NFL','20261206','Carolina Panthers','Minnesota Vikings','CAR','MIN',0.66,0.74,7,'CAR'),
]
led = ledger.load(ledger.LEDGER, {'entries': []})
have = {e['id'] for e in led['entries']}
for sp, ymd, a, h, as_, hs, mh, kh, edge, side in H:
    ev = ledger.find_event(sp, ymd, h, a)
    if not ev: print('no event', a, '@', h); continue
    eid = sp.lower() + '-' + ev['id']
    if eid in have: continue
    g = {'side': side, 'home_short': hs, 'model_home': mh, 'market_home': kh, 'home': h, 'away': a}
    ms, ks, name = ledger.side_probs(g)
    led['entries'].append({'id': eid, 'espn_id': ev['id'], 'sport': sp, 'kickoff': ev['date'], 'away': a, 'home': h,
        'away_short': as_, 'home_short': hs, 'side': side, 'side_name': name, 'model_side': round(ms, 3),
        'market_side': round(ks, 3), 'edge_pts': edge, 'notes': [], 'model': 'robinhood v3',
        'logged_at': '2026-12-05T17:21:00-08:00', 'result': None, 'final': None})
    print('seeded', eid, a, '@', h, ev['date'])
led['entries'].sort(key=lambda e: e.get('kickoff') or '')
ledger.save(ledger.LEDGER, led)
