#!/usr/bin/env python3
"""Build public/data/sections.json: float sections sliced from river.geojson."""
import json, math
ROOT='/home/ubby/projects/yakimaedge-site/public/data/'
g=json.load(open(ROOT+'river.geojson'))
lines=[]
for f in g['features']:
    c=f['geometry']['coordinates']
    lines += c if f['geometry']['type']=='MultiLineString' else [c]
key=lambda p:(round(p[0],4),round(p[1],4))
# chain: each line's start connects to some line's end
starts={}
for i,l in enumerate(lines): starts.setdefault(key(l[0]),[]).append(i)
ends={key(l[-1]) for l in lines}
heads=[i for i,l in enumerate(lines) if key(l[0]) not in ends]
# choose head with highest latitude (Keechelus end)
head=max(heads,key=lambda i:lines[i][0][1])
used=set(); path=[]; cur=head
while cur is not None and cur not in used:
    used.add(cur); l=lines[cur]
    path += l if not path else l[1:]
    nxt=[j for j in starts.get(key(l[-1]),[]) if j not in used]
    cur=nxt[0] if nxt else None
print('chained',len(used),'of',len(lines),'pts',len(path),'start',path[0],'end',path[-1])
def d(a,b):
    return math.hypot((a[0]-b[0])*math.cos(math.radians(47)),a[1]-b[1])
def snap(lat,lon):
    p=(lon,lat); i=min(range(len(path)),key=lambda k:d(path[k],p))
    return i, d(path[i],p)*111
P={
 'ensign':('Ensign Ranch (Hundley Rd launch)',47.2154176,-121.0943864),
 'bullfrog':('Bullfrog',47.1767436,-121.0393648),
 'ballfields':('Cle Elum baseball fields',47.1914384,-120.9476739),
 'state':('"State" (E. Cle Elum / Teanaway Jct)',47.171438,-120.8576775),
 'green':('Green Bridge (Thorp access)',47.1008782,-120.7015461),
 'dam':('Diversion Dam',47.0705304,-120.6573902),
 'rinehart':('Rinehart Park',46.978325,-120.5672897),
 'ringer':('Ringer',46.9265758,-120.5166766),
 'mp8':('Milepost 8',46.7766193,-120.4533988),
}
S=[
 ('Upper Upper','#f08c00','ensign','bullfrog',5.6,'4 hrs',['Best around 800 cfs','Don\u2019t go below Bullfrog: log jams']),
 ('Cle Elum','#e03131','ballfields','state',5.8,'4 hrs',['Bring crane flies in late September']),
 ('Upper Canyon','#2f9e44','state','green',12.3,'6+ hrs',['Easy to spend all day fishing it','Camp: Ponderosa Pines']),
 ('Thorp','#9c36b5','green','dam',3.6,'short',['Do NOT float over the diversion dam']),
 ('The Farmlands','#d9a400','rinehart','ringer',5.4,'4 hrs',['Most difficult section to float']),
 ('Lower Canyon','#e64980','ringer','mp8',17.8,'all day',['~1,000 fish per mile','Camp: Big Horn, Lmuma Creek, Big Pines, Roza (reservations)']),
]
out=[]
for name,color,a,b,mi,hrs,notes in S:
    ia,da=snap(P[a][1],P[a][2]); ib,db=snap(P[b][1],P[b][2])
    if ia>ib: ia,ib=ib,ia
    seg=path[ia:ib+1]
    print(name,'snap km',round(da,2),round(db,2),'pts',len(seg))
    out.append({'name':name,'color':color,'miles':mi,'time':hrs,'notes':notes,
      'putIn':{'name':P[a][0],'lat':P[a][1],'lon':P[a][2]},
      'takeOut':{'name':P[b][0],'lat':P[b][1],'lon':P[b][2]},
      'line':[[round(p[1],5),round(p[0],5)] for p in seg]})
json.dump(out,open(ROOT+'sections.json','w'),separators=(',',':'))
print('wrote')
