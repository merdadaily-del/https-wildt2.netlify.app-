"""Mappa statica di "Dove siamo": costa, strade, sentieri e case, senza alcun punto d'interesse.
Usa i dati già scaricati da fetch_data.py (base2.pkl, segment.pkl) e ../data/buildings.json.
Scrive ../../img/mappa-villa.svg. Uso: python3 villa_map.py <cartella-lavoro>"""
import json, pickle, sys, os
from shapely import wkb
from shapely.geometry import box

WORK = sys.argv[1] if len(sys.argv) > 1 else '.'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'img', 'mappa-villa.svg')
LON0, LAT0, MX, MY = 15.399, 40.004, 85272.0, 110530.0      # stessa origine di buildings.json
VILLA = (15.388783384616785, 40.00768030193379)
# riquadro (lon/lat): paese e porto a ovest, villa al centro-destra, Cala Bianca a est
W, S, E, N = 15.3655, 39.9925, 15.4175, 40.0155
WIDTH = 1600
sx = lambda lon: (lon - W) * MX
sy = lambda lat: (N - lat) * MY
SCALE = WIDTH / sx(E)
HEIGHT = round(sy(S) * SCALE)
P = lambda lon, lat: (round(sx(lon) * SCALE, 1), round(sy(lat) * SCALE, 1))
clip = box(W, S, E, N)

def path_d(coords, close=False):
    pts = [P(x, y) for x, y in coords]
    d = 'M' + ' L'.join(f'{x},{y}' for x, y in pts)
    return d + ('Z' if close else '')

def poly_d(g):
    out = []
    geoms = getattr(g, 'geoms', [g])
    for p in geoms:
        if p.geom_type != 'Polygon': continue
        out.append(path_d(p.exterior.coords, True))
        out += [path_d(r.coords, True) for r in p.interiors]
    return ' '.join(out)

base = pickle.load(open(os.path.join(WORK, 'base2.pkl'), 'rb'))
from shapely.ops import unary_union
land = unary_union([l['geom'] for l in base['land'] if l['cls'] in ('land', 'islet')])
sea_d = poly_d(clip.difference(land).simplify(0.000008))   # mare = riquadro meno la terraferma OSM

segs = pickle.load(open(os.path.join(WORK, 'segment.pkl'), 'rb'))
roads = {'major': [], 'minor': [], 'path': []}
for sgm in segs:
    g = wkb.loads(sgm['geometry']).intersection(clip)
    if g.is_empty: continue
    c = sgm['class']
    k = 'major' if c in ('secondary', 'tertiary', 'primary') else 'path' if c in ('path', 'footway', 'steps', 'track', 'cycleway') else 'minor'
    for line in getattr(g, 'geoms', [g]):
        if line.geom_type == 'LineString':
            roads[k].append(path_d(line.simplify(0.000005).coords))

bj = json.load(open(os.path.join(HERE, '..', 'data', 'buildings.json')))
houses = []
for flat in bj['p']:
    pts = [(LON0 + flat[i] / MX, LAT0 + flat[i + 1] / MY) for i in range(0, len(flat), 2)]
    if all(W < x < E and S < y < N for x, y in pts):
        houses.append(path_d(pts, True))

vx, vy = P(*VILLA)
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" width="{WIDTH}" height="{HEIGHT}">
<rect width="100%" height="100%" fill="#ece5d6"/>
<path d="{sea_d}" fill="#bcd0d6" fill-rule="evenodd" stroke="#a9c1c8" stroke-width="2"/>
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="{' '.join(roads['path'])}" stroke="#9aa58a" stroke-width="2" stroke-dasharray="1 6"/>
<path d="{' '.join(roads['minor'])}" stroke="#d6cdb9" stroke-width="5.5"/>
<path d="{' '.join(roads['minor'])}" stroke="#fbf8f2" stroke-width="3.5"/>
<path d="{' '.join(roads['major'])}" stroke="#d2c6ae" stroke-width="9"/>
<path d="{' '.join(roads['major'])}" stroke="#ffffff" stroke-width="6.5"/>
</g>
<path d="{' '.join(houses)}" fill="#d9cfbc" stroke="#cbbfa8" stroke-width="0.8"/>
</svg>'''
open(OUT, 'w').write(svg)
print(OUT, os.path.getsize(OUT) // 1024, 'KB', 'size', WIDTH, HEIGHT, 'villa %', round(vx / WIDTH * 100, 2), round(vy / HEIGHT * 100, 2))
for name, ll in [('Marina di Camerota', (15.3770, 40.0040)), ('Porto', (15.37491, 40.00031)), ('Cala Bianca', (15.4134263, 39.9972419)), ('Pozzallo', (15.40762, 39.99713))]:
    x, y = P(*ll); print(name, round(x / WIDTH * 100, 2), round(y / HEIGHT * 100, 2))
