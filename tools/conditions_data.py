#!/usr/bin/env python3
"""Gather inputs for the daily 'Current Conditions' write-up (written by the Barry agent).
Prints one JSON blob: NWS Pendleton forecast discussion (trimmed), canyon point forecast,
upper-basin reservoir storage + river flows. No prose here; the agent writes the words."""
import json, re, urllib.request, datetime

UA = {'User-Agent': 'yakimaedge.com conditions (contact: site owner)', 'Accept': 'application/geo+json,application/json'}
def get(url, timeout=25, raw=False):
    r = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read().decode('utf-8', 'replace')
    return r if raw else json.loads(r)

out = {'generated': datetime.datetime.now().astimezone().isoformat(timespec='minutes')}

# NWS Pendleton (PDT) covers the Kittitas Valley + Yakima Canyon
try:
    lst = get('https://api.weather.gov/products/types/AFD/locations/PDT')['@graph']
    afd = get(lst[0]['@id'])
    txt = afd.get('productText', '')
    keep = []
    for sec in re.split(r'\n(?=\.[A-Z][A-Z /]+\.\.\.)', txt):
        head = sec[:40].upper()
        if any(k in head for k in ('.SYNOPSIS', '.DISCUSSION', '.SHORT TERM', '.LONG TERM', '.KEY MESSAGES', '.UPDATE')):
            keep.append(re.sub(r'\n{3,}', '\n\n', sec.strip()))
    out['nws_afd'] = {'issued': afd.get('issuanceTime'), 'office': 'NWS Pendleton', 'text': '\n\n'.join(keep)[:9000]}
except Exception as e:
    out['nws_afd'] = {'error': str(e)}

# Point forecast mid-canyon (Umtanum) and upper river (Cle Elum)
for key, (lat, lon) in {'canyon_umtanum': (46.8626, -120.4801), 'upper_cle_elum': (47.1919, -120.9456)}.items():
    try:
        pt = get(f'https://api.weather.gov/points/{lat},{lon}')
        fc = get(pt['properties']['forecast'])['properties']['periods'][:4]
        out[key] = [{'name': p['name'], 'temp': p['temperature'], 'wind': f"{p['windSpeed']} {p['windDirection']}", 'text': p['detailedForecast']} for p in fc]
    except Exception as e:
        out[key] = {'error': str(e)}

def usbr(st, pc):
    t = get(f'https://www.usbr.gov/pn-bin/instant.pl?station={st}&pcode={pc}&back=24&format=csv', timeout=40, raw=True)
    rows = [l.split(',') for l in re.sub(r'<[^>]+>', '', t).splitlines() if re.match(r'^\d{4}-', l.strip())]
    vals = [(r[0].strip(), float(r[1])) for r in rows if len(r) > 1 and r[1].strip() not in ('', 'NO RECORD', 'MISSING')]
    vals = [v for v in vals if v[1] >= 0]
    if not vals: return None
    return {'time': vals[-1][0], 'now': round(vals[-1][1], 1), 'h24_ago': round(vals[0][1], 1)}

res = {}
for st, name, cap in (('KEE', 'Keechelus', 157800), ('KAC', 'Kachess', 239000), ('CLE', 'Cle Elum', 436900)):
    try:
        s = usbr(st, 'AF'); q = usbr(st, 'Q')
        res[name] = {'storage_af': s and s['now'], 'capacity_af': cap, 'pct_full': s and round(s['now'] / cap * 100), 'outflow_cfs': q and q['now']}
    except Exception as e:
        res[name] = {'error': str(e)}
out['reservoirs'] = res

flows = {}
for st, name in (('EASW', 'Yakima at Easton'), ('YUMW', 'Yakima at Cle Elum'), ('TEAW', 'Teanaway near mouth'), ('YRWW', 'Yakima at Horlick'), ('RBDW', 'Yakima below Roza Dam')):
    try:
        q = usbr(st, 'Q')
        if q: flows[name] = {'cfs': q['now'], 'cfs_24h_ago': q['h24_ago'], 'time': q['time']}
    except Exception as e:
        flows[name] = {'error': str(e)}
try:
    u = get('https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&monitoring_location_id=USGS-12484500&parameter_code=00060')
    p = u['features'][0]['properties']
    flows['Yakima at Umtanum (USGS, the canyon)'] = {'cfs': float(p['value']), 'time': p.get('time')}
except Exception as e:
    flows['Yakima at Umtanum (USGS, the canyon)'] = {'error': str(e)}
out['flows'] = flows
print(json.dumps(out, indent=1))
