#!/usr/bin/env python3
"""Robinhood pick ledger.
  ledger.py ingest   -> add ESPN kickoff/id to picks.json games; upsert FLAGGED games
                        (pre-kickoff only) into results.json. Post-kickoff entries are locked.
                        Pending entries whose game hasn't started and is NO LONGER flagged on the
                        fresh board are removed (BC 2026-12-29), so results only lists live flags.
  ledger.py grade    -> grade pending ledger entries via ESPN final scores; write record
                        back into picks.json + results.json.
results.json is the permanent history (git history = audit trail). Never edited by hand.
"""
import json, os, sys, datetime, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
PICKS, LEDGER = os.path.join(ROOT, 'picks.json'), os.path.join(ROOT, 'results.json')
PATHS = {'NBA': 'basketball/nba', 'NFL': 'football/nfl'}
UA = {'User-Agent': 'Mozilla/5.0'}
now = datetime.datetime.now(datetime.timezone.utc)

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20))
def iso(s):
    return datetime.datetime.fromisoformat(s.replace('Z', '+00:00'))
def load(p, d):
    try: return json.load(open(p))
    except Exception: return d
def save(p, o): json.dump(o, open(p, 'w'), indent=1)

_sb = {}
def scoreboard(sport, ymd):
    k = (sport, ymd)
    if k not in _sb:
        try: _sb[k] = get(f'https://site.web.api.espn.com/apis/site/v2/sports/{PATHS[sport]}/scoreboard?dates={ymd}').get('events', [])
        except Exception as e: print('scoreboard fail', sport, ymd, e); _sb[k] = []
    return _sb[k]

def find_event(sport, ymd, home, away):
    d = datetime.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:]))
    for delta in (0, 1, -1):
        dd = (d + datetime.timedelta(days=delta)).strftime('%Y%m%d')
        for ev in scoreboard(sport, dd):
            c = ev['competitions'][0]['competitors']
            names = {x['homeAway']: x['team']['displayName'] for x in c}
            if names.get('home') == home and names.get('away') == away:
                return ev
    return None

def side_probs(g):
    on_home = g['side'] == g['home_short']
    mh = g['model_home']; kh = g.get('market_home')
    return (mh if on_home else 1 - mh), (None if kh is None else (kh if on_home else 1 - kh)), (g['home'] if on_home else g['away'])

def ingest():
    picks = load(PICKS, {}); led = load(LEDGER, {'entries': []})
    byid = {e['id']: e for e in led['entries']}
    added = updated = 0
    for s in picks.get('slates', []):
        ymd = s.get('ymd')
        for g in s.get('games', []):
            if ymd and not g.get('espn_id'):
                ev = find_event(s['sport'], ymd, g['home'], g['away'])
                if ev: g['espn_id'], g['kickoff'] = ev['id'], ev['date']
            if not g.get('flag') or not g.get('espn_id'): continue
            eid = s['sport'].lower() + '-' + g['espn_id']
            ms, ks, name = side_probs(g)
            entry = {'id': eid, 'espn_id': g['espn_id'], 'sport': s['sport'], 'kickoff': g.get('kickoff'),
                     'away': g['away'], 'home': g['home'], 'away_short': g['away_short'], 'home_short': g['home_short'],
                     'side': g['side'], 'side_name': name, 'model_side': round(ms, 3), 'market_side': None if ks is None else round(ks, 3),
                     'edge_pts': g['edge_pts'], 'notes': g.get('notes', [])[:3], 'model': picks.get('model', 'robinhood'),
                     'logged_at': picks.get('updated'), 'result': None, 'final': None}
            old = byid.get(eid)
            if old is None:
                # only log flags made BEFORE kickoff (no post-game backfill)
                if not g.get('kickoff') or iso(g['kickoff']) <= now: continue
                led['entries'].append(entry); byid[eid] = entry; added += 1
            elif old['result'] is None and g.get('kickoff') and iso(g['kickoff']) > now:
                old.update({k: v for k, v in entry.items() if k not in ('result', 'final')}); updated += 1
            # else: locked (kickoff passed) - keep the pre-game snapshot
    # Prune pending, not-yet-started entries that are no longer flagged on the current board.
    # Guard: only when the board was rebuilt recently (a failed refresh leaves picks.json stale -> no prune).
    removed = 0
    flagged_now = {s['sport'].lower() + '-' + g['espn_id'] for s in picks.get('slates', []) for g in s.get('games', [])
                   if g.get('flag') and g.get('espn_id')}
    try: fresh = picks.get('updated') and (now - iso(picks['updated'])).total_seconds() < 3 * 3600
    except Exception: fresh = False
    if fresh:
        keep = []
        for e in led['entries']:
            if e.get('result') is None and e.get('kickoff') and iso(e['kickoff']) > now and e['id'] not in flagged_now:
                removed += 1; print('ingest: unflagged, removed', e['id'], e.get('away_short'), '@', e.get('home_short'))
                continue
            keep.append(e)
        led['entries'] = keep
    else:
        print('ingest: board not fresh, skipping prune')
    led['entries'].sort(key=lambda e: e.get('kickoff') or '')
    save(PICKS, picks); finish(led, picks)
    print('ingest: added', added, 'updated', updated, 'removed', removed)

def grade():
    led = load(LEDGER, {'entries': []}); picks = load(PICKS, {})
    n = 0
    for e in led['entries']:
        if e['result'] or not e.get('kickoff') or iso(e['kickoff']) > now - datetime.timedelta(hours=2): continue
        try:
            h = get(f"https://site.web.api.espn.com/apis/site/v2/sports/{PATHS[e['sport']]}/summary?event={e['espn_id']}")['header']['competitions'][0]
        except Exception as ex: print('grade fail', e['id'], ex); continue
        if not h['status']['type'].get('completed'): continue
        sc = {c['homeAway']: c for c in h['competitors']}
        fa, fh = int(float(sc['away']['score'])), int(float(sc['home']['score']))
        side_home = e['side'] == e['home_short']
        if fa == fh: res = 'P'
        else: res = 'W' if ((fh > fa) == side_home) else 'L'
        e['result'], e['final'] = res, {'away': fa, 'home': fh}
        e['graded_at'] = now.isoformat(timespec='seconds'); n += 1
    finish(led, picks)
    print('grade: graded', n)

def finish(led, picks):
    g = [e for e in led['entries'] if e['result'] in ('W', 'L')]
    w = sum(e['result'] == 'W' for e in g); l = len(g) - w
    units = 0.0
    for e in g:
        p = e.get('market_side')
        if not p: continue
        units += (1 / p - 1) if e['result'] == 'W' else -1
    rec = {'w': w, 'l': l, 'graded': len(g), 'units': round(units, 2), 'pending': sum(e['result'] is None for e in led['entries']),
           'since': 'Dec 7, 2026'}
    led['record'] = rec; led['updated'] = now.isoformat(timespec='seconds')
    save(LEDGER, led)
    if picks:
        picks['record'] = rec
        res = {e['id']: e['result'] for e in led['entries']}
        for s in picks.get('slates', []):
            for x in s.get('games', []):
                if x.get('espn_id'): x['result'] = res.get(s['sport'].lower() + '-' + x['espn_id'], x.get('result'))
        save(PICKS, picks)

if __name__ == '__main__':
    {'ingest': ingest, 'grade': grade}[sys.argv[1]]()
