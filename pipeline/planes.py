"""Real flights for the planes over the Earth: who flies, its number, from where, to where.

Source: https://github.com/vradarserver/standing-data (CC0), flights that plane spotters have seen.
The list keeps every number that was ever used, and European airlines use many, so each airline gets
about as many flights a day as it really has. When each one leaves is not in the list: src/data/planes.ts works that out.

    python3 pipeline/planes.py <folder of standing-data>     writes public/data/planes.json
"""
import csv, glob, gzip, json, math, os, random, re, sys
from collections import Counter, defaultdict

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'planes.json')
# about how many flights a day, for the large ones
DAILY = dict(
    RYR=2600, EZY=900, EJU=450, EZS=150, AFR=800, WZZ=650, WMT=200, VLG=550, THY=1100, IGO=1900, PGT=420, DLH=950, UAL=2300, TVF=160, EWG=330, SWA=3300, EXS=280, TOM=170, SKW=1800, AAL=2900,
    VOE=230, TRA=240, CES=1900, BAW=750, QTR=480, IBE=330, CAI=60, CSN=1900, SXS=170, SWR=330, FFT=480, SAS=550, AWE=0, AUA=260, NOZ=330, ANZ=420, DAL=2600, ACA=700, CCA=1300, CFG=110,
    JBU=750, ASA=800, RPA=800, ENY=800, EDV=600, JIA=400, PDT=250, ASH=250, NKS=300, HAL=180, WJA=500, JZA=300, KLM=500, KLC=250, TAP=330, ITY=300, FIN=260, LOT=300, AEE=220, BEL=180, EIN=250,
    UAE=480, ETD=240, SVA=480, KNE=200, FAD=150, FDB=350, AIC=750, AXB=400, SEJ=120, AKJ=130, GOW=0, SIA=300, TGW=150, MAS=280, AXM=330, BTK=250, LNI=450, GIA=180, CTV=170, CEB=350, PAL=230, THA=180, AIQ=300, TLM=150, VJC=350, HVN=350,
    JAL=650, ANA=750, JST=300, QFA=450, QLK=300, VOZ=380, KAL=350, AAR=220, JJA=180, CPA=280, EVA=200, CAL=180, CHH=650, CSZ=550, CXA=450, CQH=370, CDG=350, CSC=420, GCR=300, CBJ=170, DKH=230, HKE=100,
    TAM=750, AZU=850, GLO=700, AVA=420, CMP=330, AMX=450, VOI=480, VIV=480, LAN=280, ARG=330, ETH=330, RAM=180, MSR=220, SAA=60, KQA=110, AFL=800, SBI=380, SDM=230, SVR=180, UTA=180, PBD=250, UPS=600, FDX=900, GTI=150, DHK=70, BCS=150)


def rows(pattern):
    for f in sorted(glob.glob(os.path.join(SRC, pattern))):
        with open(f, encoding='utf-8-sig', newline='') as h:
            yield from csv.DictReader(h)


ports = {r['Code']: r for r in rows('airports/schema-01/*/*.csv') if r['IATA'] and r['Latitude']}
lines = {r['Code']: r for r in rows('airlines/schema-01/airlines.csv') if r['ICAO']}


def km(a, b):
    p, q, d = (math.radians(float(x)) for x in (a['Latitude'], b['Latitude'], float(b['Longitude']) - float(a['Longitude'])))
    return 6371 * math.acos(max(-1, min(1, math.sin(p) * math.sin(q) + math.cos(p) * math.cos(q) * math.cos(d))))


flights = defaultdict(list)
for r in rows('routes/schema-01/*/*.csv'):
    stops = r['AirportCodes'].split('-')
    a, b = ports.get(stops[0]), ports.get(stops[1]) if len(stops) > 1 else None
    if r['AirlineCode'] not in lines or not lines[r['AirlineCode']]['IATA'] or not a or not b or a is b:
        continue
    if 90 < km(a, b) < 16500:
        flights[r['AirlineCode']].append((r['Number'], stops[0], stops[1]))

# the list has slips of the pen, like Ryanair to Lebanon, New Hampshire: an airline's odd one out is left out
for line, all_ in flights.items():
    if len(all_) < 60:
        continue
    uses = Counter(c for f in all_ for c in f[1:])
    far = sorted(km(ports[a], ports[b]) for _, a, b in all_)[int(len(all_) * 0.97)] * 1.5
    flights[line] = [f for f in all_ if min(uses[f[1]], uses[f[2]]) >= 3 and km(ports[f[1]], ports[f[2]]) < far]

rnd = random.Random(7)
picked = []
for line, all_ in flights.items():
    want = DAILY.get(line, min(140, round(len(all_) ** 0.75)))
    # plain numbers are regular flights
    plain = [f for f in all_ if f[0].isdigit() and len(f[0]) < 5]
    rest = [f for f in all_ if not (f[0].isdigit() and len(f[0]) < 5)]
    rnd.shuffle(plain)
    rnd.shuffle(rest)
    picked += [(line, *f) for f in (plain + rest)[:want]]
picked.sort(key=lambda f: (f[0], f[2], f[3]))

used_ports = [c for c, _ in Counter(c for f in picked for c in f[2:]).most_common()]
used_lines = sorted({f[0] for f in picked})
pi, li = {c: i for i, c in enumerate(used_ports)}, {c: i for i, c in enumerate(used_lines)}


NAMES = {'Denpasar-Bali Island': 'Bali', 'Ujung Pandang-Celebes Island': 'Makassar', 'Kotamadya Balikpapan': 'Balikpapan', 'Gran Canaria Island': 'Gran Canaria', 'Fuerteventura Island': 'Fuerteventura', 'Frankfurt-am-Main': 'Frankfurt', 'Na Thon (Ko Samui Island)': 'Ko Samui', 'Jerez de la Forntera': 'Jerez'}


def city(r):
    name = (r['Location'] or r['Name']).split(',')[0].split('/')[0].strip()
    return NAMES.get(name) or re.sub(r'-[\w ]+ Island$', '', name)


# the same things next to each other pack best: airline by airline, airport by airport; b as steps, numbers one by one
counts, froms, tos, numbers = [], [], [], []
for c in used_lines:
    mine = [f for f in picked if f[0] == c]
    counts.append(len(mine))
    by = defaultdict(list)
    for f in mine:
        by[pi[f[2]]].append((pi[f[3]], f[1]))
    last = 0
    counts.append(len(by))
    for a in sorted(by):
        froms += [a - last, len(by[a])]
        last = a
        to = 0
        for b, n in sorted(by[a]):
            tos.append(b - to)
            to = b
            numbers.append(n if n.isdigit() else '')  # the others are only used on the radio
table = dict(
    airline=dict(name=[lines[c]['Name'] for c in used_lines], iata=[lines[c]['IATA'] for c in used_lines], icao=used_lines),
    iata=''.join(ports[c]['IATA'] for c in used_ports), city='\n'.join(city(ports[c]) for c in used_ports), land=''.join(ports[c]['CountryISO2'] for c in used_ports),
    lat=[round(float(ports[c]['Latitude']) * 50) for c in used_ports], lon=[round(float(ports[c]['Longitude']) * 50) for c in used_ports], feet=[round(int(ports[c]['AltitudeFeet'] or 0) / 100) for c in used_ports],
    counts=counts, froms=froms, tos=tos, numbers=','.join(numbers))
raw = json.dumps(table, ensure_ascii=False, separators=(',', ':'))
open(OUT, 'w', encoding='utf-8').write(raw)
hours = sum(km(ports[f[2]], ports[f[3]]) / 800 + 0.4 for f in picked)
print(len(picked), 'flights', len(used_ports), 'airports', len(used_lines), 'airlines', 'about', round(hours / 24), 'in the air', len(gzip.compress(raw.encode(), 9)))
