"""Real places to walk about in: packs buildings, streets, water, trees, heights and satellite pictures into one small file for each place.

Input (made by fetch_places.py): raw/<place>.<theme>.pkl, <place>.hgt.npz, <place>.near.png, <place>.far.png
Output: public/data/places/<place>.bin (gzip: a JSON head, then the sections it names) and <place>.jpg (near picture left, far picture right).
Metres from the middle of the place: x to the east, z to the south."""
import collections, gzip, io, json, math, pickle, struct, sys
import numpy as np
from PIL import Image, ImageFilter
from shapely import wkb
from shapely.affinity import affine_transform
from shapely.geometry import box, Point, Polygon
from shapely.ops import unary_union

RAW, OUT = (sys.argv + ['', ''])[1:3]
R = 1450       # buildings this near are all in; taller ones farther out too
NEAR = 2400    # half side of the detailed square
FAR = 14000
Q = 4          # steps to a metre
# middle; where you stand and what you look at; height of water where the data don't say
PLACES = {
    'newyork': ((40.7484, -73.9857), (40.7448, -73.9874), (40.7484, -73.9857), 0),
    'paris': ((48.8584, 2.2945), (48.8557, 2.2984), (48.8584, 2.2945), None),
    'london': ((51.5007, -0.1246), (51.5002, -0.1272), (51.5007, -0.1246), 1),
    'rome': ((41.8902, 12.4922), (41.8914, 12.4900), (41.8902, 12.4922), None),
    'giza': ((29.9765, 31.1325), (29.9728, 31.1298), (29.9765, 31.1320), None),
    'dubai': ((25.1972, 55.2744), (25.1948, 55.2772), (25.1972, 55.2744), 0),
    'agra': ((27.1750, 78.0421), (27.1722, 78.0421), (27.1750, 78.0421), None),
    'mumbai': ((18.9220, 72.8347), (18.9228, 72.8336), (18.9220, 72.8347), 0),
    'tokyo': ((35.6586, 139.7454), (35.6570, 139.7484), (35.6586, 139.7454), 0),
    'sydney': ((-33.8568, 151.2153), (-33.8585, 151.2098), (-33.8568, 151.2153), 0),
    'sanfrancisco': ((37.7952, -122.4028), (37.7975, -122.4066), (37.7952, -122.4028), 0),
    'singapore': ((1.2834, 103.8600), (1.2866, 103.8542), (1.2834, 103.8607), 0),
    'hongkong': ((22.2851, 114.1585), (22.2876, 114.1602), (22.2851, 114.1592), 0),
    'barcelona': ((41.4036, 2.1744), (41.4040, 2.1764), (41.4036, 2.1744), 0),
}
# drawn by hand in src/render/landmarks.ts, because the outlines alone don't say what they look like
BY_HAND = {'Tour Eiffel', '東京タワー', 'Sydney Opera House'}
STONY = ('Taj Mahal', 'Gateway of India', 'Sagrada Fam', 'Elizabeth Tower', 'Palace of Westminster', 'Westminster Abbey', 'هرم', 'Arco di', 'Vittoriano', 'Foro')
ARCHES = ('Colosseo',)
WIDTH = dict(motorway=14, trunk=13, primary=12, secondary=11, tertiary=9, residential=7, unclassified=7, living_street=5, service=4, pedestrian=6, cycleway=2, footway=2, steps=2, path=1.5, track=3, unknown=4, bridleway=2)
STONE = {'religious', 'civic_monument'}
STONE_CLASS = {'cathedral', 'church', 'mosque', 'temple', 'monastery', 'chapel', 'basilica', 'shrine', 'synagogue', 'tomb', 'pyramid', 'mausoleum', 'monument', 'castle', 'fort', 'tower', 'gate', 'ruins', 'wall', 'stadium', 'bridge', 'memorial', 'roof', 'mastaba', 'archaeological_site', 'palace', 'city_gate', 'triumphal_arch'}
ROOF = dict(flat=0, pyramidal=1, dome=2, onion=2, spherical=2, round=2, gabled=3, gambrel=3, saltbox=3, mansard=4, hipped=4, half_hipped=4, skillion=5)
NAMED = dict(white=(238, 236, 230), grey=(140, 140, 140), gray=(140, 140, 140), black=(45, 45, 48), brown=(115, 82, 60), red=(160, 70, 58), beige=(214, 200, 170), yellow=(214, 184, 110), silver=(180, 184, 188), green=(90, 120, 90), blue=(90, 120, 160), tan=(200, 172, 130), sandstone=(206, 180, 136), gold=(210, 170, 80), maroon=(110, 50, 45), lightgrey=(190, 190, 190), lightgray=(190, 190, 190), darkgrey=(90, 90, 92), darkgray=(90, 90, 92), orange=(205, 130, 80), pink=(215, 170, 160))


class Bytes(bytearray):
    def u(self, v):
        while v > 127:
            self.append(v & 127 | 128)
            v >>= 7
        self.append(v)

    def s(self, v):
        self.u(v * 2 if v >= 0 else -v * 2 - 1)


def colour(c):
    if not c:
        return None
    c = c.strip().lower()
    if c in NAMED:
        return NAMED[c]
    if c[0] == '#' and len(c) in (4, 7):
        h = c[1:] if len(c) == 7 else ''.join(x * 2 for x in c[1:])
        try:
            return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
        except ValueError:
            return None
    return None


def ring(b, pts, at):
    """Points of a ring, each as the step from the one before; `at` moves along."""
    b.u(len(pts))
    for x, y in pts:
        q = round(x * Q), round(y * Q)
        b.s(q[0] - at[0])
        b.s(q[1] - at[1])
        at[:] = q


def polygons(g):
    if g.geom_type == 'Polygon':
        return [g] if not g.is_empty else []
    return [p for q in getattr(g, 'geoms', []) for p in polygons(q)]


def pack(n):
    (lat, lon), stand, look, level = PLACES[n]
    f = math.radians(lat)
    ky = 111132.95 - 559.85 * math.cos(2 * f)
    kx = 111412.88 * math.cos(f) - 93.5 * math.cos(3 * f)
    m = [kx, 0, 0, -ky, -lon * kx, lat * ky]
    xz = lambda p: ((p[1] - lon) * kx, (lat - p[0]) * ky)
    shape = lambda r: affine_transform(wkb.loads(r['geometry']), m)
    raw = lambda t: pickle.load(open(f'{RAW}/{n}.{t}.pkl', 'rb'))
    square = box(-NEAR, -NEAR, NEAR, NEAR)
    clean = lambda g: g if g.is_valid else g.buffer(0)

    # --- buildings
    builds, parts = raw('building'), collections.defaultdict(list)
    for p in raw('part'):
        parts[p['building_id']].append(p)
    rows, known = [], collections.Counter()
    for b in builds:
        if b['is_underground']:
            continue
        g = clean(shape(b))
        c = g.centroid
        far = math.hypot(c.x, c.y)
        h = b['height'] or max([p['height'] or 0 for p in parts[b['id']]] or [0])
        if far > R and (h or 0) < 90 or far > 2300:
            continue
        rows.append((b, g, c, far, h))
    # where a height is missing: from the number of floors, or else like the houses around it
    seen = [(c.x, c.y, h or b['num_floors'] * 3.3 + 1) for b, g, c, far, h in rows if (h or b['num_floors']) and (h or 9) > 2.5]
    S = np.array(seen or [(0, 0, 9)], np.float32)
    mid = float(np.median(S[:, 2]))

    def guess(c, area):
        d = np.hypot(S[:, 0] - c.x, S[:, 1] - c.y)
        k = np.argsort(d)[:9]
        k = k[d[k] < 160]
        v = float(np.median(S[k, 2])) if len(k) > 2 else min(mid, 12)
        return min(v, 3.2 if area < 25 else 5 if area < 50 else 30)

    solids, colours = [], [(0, 0, 0)]

    def hue(c):
        c = colour(c)
        if not c:
            return 0
        if c not in colours:
            if len(colours) >= 250:
                return 1 + min(range(len(colours) - 1), key=lambda i: sum((a - b) ** 2 for a, b in zip(colours[i + 1], c)))
            colours.append(c)
        return colours.index(c)

    def add(o, g, top, low, kind, parent):
        shape_ = ROOF.get(o['roof_shape'] or '', 0)
        rh = o['roof_height'] or 0
        if shape_ and not rh:
            w = math.sqrt(max(1, g.minimum_rotated_rectangle.area))
            rh = top - low if shape_ == 1 and kind == 1 and parent['class'] in ('pyramid',) else w * (.5 if shape_ == 2 else .3)
        rh = min(rh, top - low)
        if shape_ and rh < .3:
            shape_ = 0
        if top - low < .4:
            return
        for p in polygons(clean(g.simplify(.35) if g.area > 4 else g)):
            if p.area > 1.2 or top > 100 and p.area > .2:
                solids.append((p, top, low, kind, shape_, rh, hue(o['facade_color'] or parent['facade_color']), hue(o['roof_color'] or parent['roof_color'])))

    for b, g, c, far, h in rows:
        name = (b['names'] or {}).get('primary') or ''
        known['height' if h else 'floors' if b['num_floors'] else 'none'] += 1
        if name in BY_HAND:
            if n == 'sydney':  # the steps and halls under the shells
                add(b | {'facade_color': '#b98f78', 'roof_color': '#c4a08a'}, g, 9, 0, 1, b)
            continue
        top = h or (b['num_floors'] * 3.3 + 1 if b['num_floors'] else guess(c, g.area))
        stone = b['class'] in STONE_CLASS or b['subtype'] == 'religious' or any(s in name for s in STONY)
        # towers are of glass, but about half of New York's are of brick and stone
        brick = n == 'newyork' and (int(b['id'][:2], 16) % 2 == 0 or name in ('Empire State Building', 'Chrysler Building', '30 Rockefeller Plaza')) or 'Pyramid' in name
        kind = 4 if name in ARCHES else 1 if stone else 2 if top > 95 and not brick else 0
        ps = [p for p in parts[b['id']] if not p['is_underground']]
        use = ps and (far < 750 or top > 45) and (len(ps) < 90 or far < 300)
        if use:
            area = unary_union([clean(shape(p)) for p in ps]).area
            use = area > .3 * g.area
        if not use:
            add(b, g, top, b['min_height'] or 0, kind, b)
            continue
        for p in ps:
            low = p['min_height'] or 0
            t = p['height'] or (p['num_floors'] * 3.3 if p['num_floors'] else min(top, low + 4) if low else top)
            if t - low > .2:
                add(p, clean(shape(p)), t, low, kind, b)
    if n == 'singapore':  # the ship on top of the three towers
        t = [c for b, g, c, far, h in rows if 'Marina Bay Sands Tower' in ((b['names'] or {}).get('primary') or '')]
        a, b_ = np.array([t[0].x, t[0].y]), np.array([t[-1].x, t[-1].y])
        for i in t:
            for j in t:
                if i.distance(j) > np.hypot(*(b_ - a)):
                    a, b_ = np.array([i.x, i.y]), np.array([j.x, j.y])
        if a[1] < b_[1]:
            a, b_ = b_, a
        d = (b_ - a) / np.hypot(*(b_ - a))
        s_ = np.array([-d[1], d[0]])
        long = np.linspace(-1, 1, 15)
        half = 19 * (1 - np.abs(long) ** 4) ** .5
        ends = [a - d * 35 + (b_ + d * 80 - a + d * 35) * (k + 1) / 2 for k in long]
        ship = Polygon([p + s_ * h for p, h in zip(ends, half)] + [p - s_ * h for p, h in reversed(list(zip(ends, half)))]).buffer(0)
        solids.append((ship, 201, 193, 1, 0, 0, hue('#e8e6e0'), hue('#9aa58c')))
    solids.sort(key=lambda s: (round(s[0].centroid.y / 120), round(s[0].centroid.x / 120)))
    B, at = Bytes(), [0, 0]
    for p, top, low, kind, roof, rh, fc, rc in solids:
        holes = [list(q.coords)[:-1] for q in p.interiors if Polygon(q).area > 12]
        B.append(kind | roof << 3 | (64 if holes else 0) | (128 if low else 0))
        B.u(round(top * 5))
        if low:
            B.u(round(low * 5))
        if roof:
            B.u(round(rh * 5))
        B.append(fc)
        B.append(rc)
        ring(B, list(p.exterior.coords)[:-1], at)
        if holes:
            B.u(len(holes))
            for q in holes:
                ring(B, q, at)

    # --- streets: lines with a width
    lines = collections.defaultdict(list)
    for s in raw('segment'):
        flags = {v for r in (s['road_flags'] or []) for v in r['values']} | {v for r in (s['rail_flags'] or []) for v in r['values']}
        if flags & {'is_tunnel', 'is_under_construction', 'is_abandoned'}:
            continue
        rail = s['subtype'] == 'rail'
        if rail and s['class'] in ('subway', 'monorail', 'funicular') or s['subtype'] == 'water':
            continue
        w = 3 if rail else WIDTH.get(s['class'], 4)
        kind = 2 if rail else 1 if s['class'] in ('footway', 'steps', 'path', 'pedestrian', 'cycleway', 'bridleway', 'track') else 0
        g = shape(s).intersection(box(-1700, -1700, 1700, 1700) if w < 5 else square)
        g = g.simplify(.6)
        for l in getattr(g, 'geoms', [g]):
            if l.geom_type == 'LineString' and l.length > (12 if kind == 1 and w < 3 else 4):
                lines[(kind, round(w * 2), 'is_bridge' in flags)].append(list(l.coords))
    L = Bytes()
    L.u(len(lines))
    for (kind, w, bridge), ls in sorted(lines.items()):
        L.append(kind | (4 if bridge else 0))
        L.append(w)
        L.u(len(ls))
        ls.sort(key=lambda l: (round(l[0][1] / 150), l[0][0]))
        at = [0, 0]
        for l in ls:
            L.u(len(l))
            for x, y in l:
                q = round(x * 2), round(y * 2)
                L.s(q[0] - at[0])
                L.s(q[1] - at[1])
                at = list(q)

    # --- areas: 0 water, 1 grass and parks, 2 squares, 3 sports, 4 woods, 5 pools, 6 sand
    areas = [[] for _ in range(7)]
    for r in raw('water'):
        g = wkb.loads(r['geometry'])
        if 'Polygon' in g.geom_type and r['class'] not in ('bay', 'strait', 'sea', 'cape', 'shoal', 'wastewater'):
            areas[5 if r['class'] in ('swimming_pool', 'reflecting_pool', 'fountain') else 0].append(clean(affine_transform(g, m)))
    kinds = dict(grass=1, garden=1, park=1, flowerbed=1, meadow=1, recreation_ground=1, dog_park=1, cemetery=1, grave_yard=1, pedestrian=2, plaza=2, pitch=3, track=3, playground=6)
    for r in raw('land_use'):
        if r['class'] in kinds:
            areas[kinds[r['class']]].append(clean(shape(r)))
    woods = dict(forest=4, wood=4, scrub=4, grass=1, grassland=1, heath=1, sand=6, beach=6)
    for r in raw('land'):
        if r['class'] in woods:
            areas[woods[r['class']]].append(clean(shape(r)))
    A = Bytes()
    water = clean(unary_union([g for g in areas[0]])).buffer(0) if areas[0] else Polygon()
    for k, gs in enumerate(areas):
        gs = [water] if k == 0 else gs
        ps = [p for g in gs if not g.is_empty for p in polygons(clean(g.intersection(square)).simplify(.6 if k else .8)) if p.area > (9 if k == 5 else 40)]
        ps.sort(key=lambda p: -p.area)
        A.u(len(ps))
        at = [0, 0]
        for p in ps:
            holes = [list(q.coords)[:-1] for q in p.interiors if Polygon(q).area > 40]
            A.u(1 + len(holes))
            for q in [list(p.exterior.coords)[:-1], *holes]:
                ring(A, q, at)

    # --- trees
    pts = set()
    for r in raw('land'):
        g = shape(r)
        if r['class'] == 'tree' and g.geom_type == 'Point':
            pts.add((round(g.x), round(g.y)))
        elif r['class'] == 'tree_row' and g.geom_type == 'LineString':
            pts |= {(round(q.x), round(q.y)) for q in (g.interpolate(d) for d in np.arange(0, g.length, 8))}
    pts = [p for p in pts if math.hypot(*p) < R]
    if len(pts) > 14000:
        pts = sorted(pts, key=lambda p: math.hypot(*p))[:14000]
    pts.sort(key=lambda p: (p[1] // 40, p[0]))
    T, at = Bytes(), (0, 0)
    T.u(len(pts))
    for p in pts:
        T.s(p[0] - at[0])
        T.s(p[1] - at[1])
        at = p

    # --- heights. The radar saw roofs too: the ground is the low part of what it saw.
    z = np.load(f'{RAW}/{n}.hgt.npz')
    near, far_ = z['near'].astype(np.float32), z['far'].astype(np.float32)
    from numpy.lib.stride_tricks import sliding_window_view as win
    near, far_ = [np.median(win(np.pad(a, 1, 'edge'), (3, 3)), axis=(2, 3)) for a in (near, far_)] if n != 'giza' else (near, far_)
    g = np.linspace(-NEAR, NEAR, near.shape[0])
    wet = np.array([[water.contains(Point(x, y)) for x in g] for y in g]) if not water.is_empty else np.zeros(near.shape, bool)
    if level is None:
        level = round(float(np.median(near[wet])), 1) if wet.sum() > 3 else round(float(near.min()) - 30, 1)
    if n != 'giza':
        near = np.maximum(near, level + 1.5)
    k = 3 if n in ('giza', 'agra', 'hongkong') else 5
    p = np.pad(near, k // 2, 'edge')
    low = np.percentile(win(p, (k, k)), 20, axis=(2, 3)) if n != 'giza' else near
    p = np.pad(low, 2, 'edge')
    near = np.maximum(win(p, (5, 5)).mean((2, 3)), level + 1.6)
    if n == 'giza':  # take the pyramids off: they are buildings here
        for b, q, c, d, h in rows:
            if (h or 0) > 40:
                near_ring = [float(near[np.clip(round((y + NEAR) / 50), 0, 96), np.clip(round((x + NEAR) / 50), 0, 96)]) for x, y in q.buffer(90).exterior.coords]
                base, away = float(np.median(near_ring)), q.buffer(100)
                for j, y in enumerate(g):
                    for i, x in enumerate(g):
                        if away.contains(Point(x, y)):
                            near[j, i] = min(near[j, i], base)
    # the wide picture: the sea is dark and blue, and near the height of the water
    img = Image.open(f'{RAW}/{n}.far.png').convert('RGB')
    small = np.asarray(img.resize((161, 161), Image.BOX)).astype(np.float32)
    blue = (small[..., 2] > small[..., 0] * 1.08) & (small.max(2) < 150) & (np.abs(far_ - level) < 6) | (far_ < level - 25)
    sea = blue if n in ('newyork', 'dubai', 'mumbai', 'tokyo', 'sydney', 'sanfrancisco', 'singapore', 'hongkong', 'barcelona') else np.zeros_like(blue)
    far_ = np.where(sea, level - 6, np.maximum(far_, level + 1.6))
    dm = lambda a: np.diff(np.round(np.clip(a - level, -50, 3000) * 10).astype(np.int16).ravel(), prepend=np.int16(0)).astype('<i2').tobytes()
    E = dm(near) + dm(far_)

    sections, head = dict(solids=B, lines=L, areas=A, trees=T, heights=E), {}
    at = 0
    for k, v in sections.items():
        head[k] = [at, len(v)]
        at += len(v)
    s0, l0 = xz(stand), xz(look)
    head |= dict(lat=lat, lon=lon, level=level, count=len(solids), colours=colours, stand=[round(v) for v in s0], look=[round(v) for v in l0], near=[NEAR, near.shape[0]], far=[FAR, 161], known=known)
    j = json.dumps(head, separators=(',', ':')).encode()
    j += b' ' * (-(len(j) + 4) % 4)
    data = gzip.compress(struct.pack('<I', len(j)) + j + b''.join(sections.values()), 9, mtime=0)
    open(f'{OUT}/{n}.bin', 'wb').write(data)
    a, b = Image.open(f'{RAW}/{n}.near.png').convert('RGB'), img.resize((600, 600), Image.LANCZOS)
    s = Image.new('RGB', (1200, 600))
    s.paste(a, (0, 0))
    s.paste(b, (600, 0))
    s.save(f'{OUT}/{n}.jpg', quality=66, optimize=True, progressive=True)
    import os
    print(n, 'level', level, 'solids', len(solids), 'trees', len(pts), dict(known), {k: len(gzip.compress(bytes(v))) // 1024 for k, v in sections.items()}, 'KB', len(data) // 1024, 'jpg', os.path.getsize(f'{OUT}/{n}.jpg') // 1024, flush=True)


if __name__ == '__main__':
    for n in sys.argv[3:] or PLACES:
        pack(n)
