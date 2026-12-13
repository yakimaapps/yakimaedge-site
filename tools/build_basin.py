#!/usr/bin/env python3
"""Build public/data/basin.json: accurate upper-Yakima geometry for the cartographer map.
Fetches OSM (Overpass) lake shorelines + river courses, simplifies, projects to an SVG viewBox."""
import json, math, sys, urllib.request, urllib.parse, time, os

BBOX = (46.70, -121.48, 47.47, -120.38)  # S, W, N, E
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'basin.json')
CACHE = '/tmp/basin_osm.json'
LAKES = ['Keechelus Lake', 'Kachess Lake', 'Cle Elum Lake']
RIVERS = ['Yakima River', 'Cle Elum River', 'Teanaway River', 'Kachess River',
          'North Fork Teanaway River', 'Middle Fork Teanaway River', 'West Fork Teanaway River']
TOWNS = ['Easton', 'Cle Elum', 'Roslyn', 'Thorp', 'Ellensburg', 'South Cle Elum']

def overpass():
    if os.path.exists(CACHE) and time.time() - os.path.getmtime(CACHE) < 86400:
        return json.load(open(CACHE))
    s, w, n, e = BBOX
    b = f'{s},{w},{n},{e}'
    lake_re = '|'.join(LAKES); riv_re = '|'.join(RIVERS); town_re = '|'.join(TOWNS)
    q = f"""[out:json][timeout:90];
(
  way["natural"="water"]["name"~"(Keechelus|Kachess|Cle Elum Lake)"]({b});
  relation["natural"="water"]["name"~"(Keechelus|Kachess|Cle Elum Lake)"]({b});
  way["landuse"="reservoir"]["name"~"(Keechelus|Kachess|Cle Elum Lake)"]({b});
  relation["landuse"="reservoir"]["name"~"(Keechelus|Kachess|Cle Elum Lake)"]({b});
  way["waterway"="river"]["name"~"^({riv_re})$"]({b});
  node["place"~"town|village|city|hamlet"]["name"~"^({town_re})$"]({b});
);
out geom;"""
    last = None
    for url in ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
                'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(),
                                         headers={'User-Agent': 'yakimaedge-basin/1.0'})
            d = json.load(urllib.request.urlopen(req, timeout=120))
            json.dump(d, open(CACHE, 'w'))
            return d
        except Exception as ex:
            last = ex; print('overpass fail', url, ex, file=sys.stderr)
    raise SystemExit(f'overpass failed: {last}')

def simplify_ring(pts, eps):
    """Closed ring: split at the midpoint so RDP has distinct endpoints, then re-close."""
    if len(pts) < 5: return pts
    core = pts[:-1] if pts[0] == pts[-1] else pts[:]
    m = len(core) // 2
    a = rdp(core[:m + 1], eps); b = rdp(core[m:] + [core[0]], eps)
    return a[:-1] + b

def stitch(ways):
    """Join OSM member ways (lists of (lon,lat)) into closed rings by shared endpoints."""
    segs = [list(w) for w in ways if len(w) >= 2]
    rings = []
    key = lambda p: (round(p[0], 7), round(p[1], 7))
    while segs:
        ring = segs.pop(0)
        changed = True
        while key(ring[0]) != key(ring[-1]) and changed:
            changed = False
            for i, sg in enumerate(segs):
                if key(sg[0]) == key(ring[-1]): ring += sg[1:]
                elif key(sg[-1]) == key(ring[-1]): ring += sg[::-1][1:]
                elif key(sg[-1]) == key(ring[0]): ring = sg[:-1] + ring
                elif key(sg[0]) == key(ring[0]): ring = sg[::-1][:-1] + ring
                else: continue
                segs.pop(i); changed = True; break
        if key(ring[0]) != key(ring[-1]): ring.append(ring[0])
        rings.append(ring)
    return rings

def rdp(pts, eps):
    if len(pts) < 3: return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-12
    dmax, idx = 0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / L
        if d > dmax: dmax, idx = d, i
    if dmax > eps:
        return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]

def main():
    d = overpass()
    s, w, n, e = BBOX
    lat0 = (s + n) / 2; kx = math.cos(math.radians(lat0))
    W = 600.0
    spanx = (e - w) * kx; spany = (n - s)
    H = round(W * spany / spanx)
    def P(lon, lat):
        return (round((lon - w) * kx / spanx * W, 1), round((n - lat) / spany * H, 1))
    lakes, rivers, towns = {}, {}, []
    for el in d['elements']:
        tags = el.get('tags', {}); name = tags.get('name')
        if el['type'] == 'node':
            towns.append({'name': name, 'xy': P(el['lon'], el['lat']), 'kind': tags.get('place')})
            continue
        if tags.get('natural') == 'water' or tags.get('landuse') == 'reservoir':
            key = 'Kachess Lake' if 'Kachess' in name else ('Keechelus Lake' if 'Keechelus' in name else ('Cle Elum Lake' if 'Cle Elum' in name else name))
            outer_w, inner_w = [], []
            if el['type'] == 'way':
                outer_w.append([(p['lon'], p['lat']) for p in el['geometry']])
            else:
                for m in el.get('members', []):
                    if not m.get('geometry'): continue
                    pts = [(p['lon'], p['lat']) for p in m['geometry']]
                    (inner_w if m.get('role') == 'inner' else outer_w).append(pts)
            entry = lakes.setdefault(key, {'outer': [], 'inner': []})
            for kind, ws in (('outer', outer_w), ('inner', inner_w)):
                for ring in stitch(ws):
                    pr = simplify_ring([P(x, y) for x, y in ring], 0.6)
                    if len(pr) >= 4: entry[kind].append(pr)
        elif tags.get('waterway') == 'river':
            pts = rdp([P(p['lon'], p['lat']) for p in el['geometry']], 0.5)
            if len(pts) >= 2: rivers.setdefault(name, []).append(pts)
    out = {'viewBox': [0, 0, int(W), int(H)], 'bbox': BBOX, 'kx': kx,
           'lakes': lakes, 'rivers': rivers, 'towns': towns,
           'built': time.strftime('%Y-%m-%d')}
    json.dump(out, open(OUT, 'w'), separators=(',', ':'))
    print('W,H', W, H, 'lakes', {k: (len(v['outer']), sum(len(r) for r in v['outer']), len(v['inner'])) for k, v in lakes.items()},
          'rivers', {k: (len(v), sum(len(r) for r in v)) for k, v in rivers.items()},
          'towns', [t['name'] for t in towns], 'bytes', os.path.getsize(OUT))

if __name__ == '__main__':
    main()
