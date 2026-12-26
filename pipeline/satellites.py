"""Working satellites and the best-known junk around Earth, as one small JSON file.

    python3 -m pipeline.satellites SATCAT.csv OUT.json DIR...

SATCAT.csv is CelesTrak's catalogue of everything ever launched; each DIR holds CelesTrak element sets (*.tle, *.json),
at any depth. The newest elements of each object count. All are carried forward to one moment.
"""
import csv, json, math, sys
from datetime import datetime, timezone
from pathlib import Path

MU = 398600.4418  # km^3/s^2
RE = 6378.137
J2 = 1.08262668e-3
GROUPS = ["starlink", "internet", "navigation", "high", "watching", "stations", "other", "rockets", "debris"]
JUNK_CLOUDS = ("fengyun-1c-debris", "cosmos-2251-debris", "iridium-33-debris", "cosmos-1408-debris")
FILES = {"starlink": 0, "oneweb": 1, "kuiper": 1, "qianfan": 1, "hulianwang": 1, "globalstar": 1, "iridium-NEXT": 1, "orbcomm": 1, "gnss": 2, "beidou": 2,
         "gps-ops": 2, "glo-ops": 2, "galileo": 2, "stations": 5, "weather": 4, "resource": 4, "science": 4, "planet": 4, "spire": 4, "goes": 4, "argos": 4, "dmc": 4, "geodetic": 4, "radar": 4}
WATCH = ("FLOCK", "LEMUR", "ICEYE", "JILIN", "GAOFEN", "YAOGAN", "SKYSAT", "HAWK", "SUPERVIEW", "NUSAT", "GRUS", "TOMORROW", "TIANMU", "YUNHAI", "FENGYUN", "TIANHUI", "PIESAT", "GLOBAL-", "CAPELLA", "UMBRA", "HST")
NET = ("STARLINK", "ONEWEB", "KUIPER", "QIANFAN", "HULIANWANG", "GLOBALSTAR", "IRIDIUM", "GONETS", "O3B", "GEESAT", "TIANQI", "KINEIS", "RASSVET")
# whole and in pieces, still up there, and not working
FAMOUS = {5: "Vanguard 1", 11: "Vanguard 2", 16: "Rocket that launched Vanguard 1", 27386: "Envisat", 22675: "Cosmos 2251 wreck"}


def tle(path):
    lines = [l.rstrip() for l in path.read_text().splitlines() if l.strip()]
    for a, b, c in zip(lines[0::3], lines[1::3], lines[2::3]):
        if not (b.startswith("1 ") and c.startswith("2 ")):
            continue
        y = int(b[18:20])
        day = float(b[20:32])
        t = datetime(2000 + y if y < 57 else 1900 + y, 1, 1, tzinfo=timezone.utc).timestamp() + (day - 1) * 86400
        n = b[2:7].strip()
        if not n.isdigit():
            continue
        yield int(n), a.strip().removeprefix("0 "), t, [float(c[8:16]), float(c[17:25]), float("0." + c[26:33].strip()), float(c[34:42]), float(c[43:51]), float(c[52:63])]


def omm(path):
    try:
        rows = json.loads(path.read_text())
    except json.JSONDecodeError:
        return
    for r in rows if isinstance(rows, list) else []:
        if "MEAN_MOTION" not in r:
            return
        t = datetime.fromisoformat(r["EPOCH"]).replace(tzinfo=timezone.utc).timestamp()
        yield int(r["NORAD_CAT_ID"]), r["OBJECT_NAME"], t, [float(r[k]) for k in ("INCLINATION", "RA_OF_ASC_NODE", "ECCENTRICITY", "ARG_OF_PERICENTER", "MEAN_ANOMALY", "MEAN_MOTION")]


def carry(e, days):
    """Elements `days` later: the bulge of the Earth turns the orbit and shifts its low point."""
    inc, node, ecc, peri, m, n = e
    a = (MU / (n * 2 * math.pi / 86400) ** 2) ** (1 / 3)
    k = 1.5 * J2 * (RE / (a * (1 - ecc * ecc))) ** 2 * n * 360  # degrees a day
    c = math.cos(math.radians(inc))
    return [inc, (node - k * c * days) % 360, ecc, (peri + k * (2 - 2.5 * (1 - c * c)) * days) % 360, (m + 360 * n * days) % 360, n]


def main(satcat, out, *dirs):
    cat = {int(r["NORAD_CAT_ID"]): r for r in csv.DictReader(open(satcat))}
    best, group, seen = {}, {}, set()
    for d in dirs:
        for f in sorted(Path(d).rglob("*")):
            read = tle if f.suffix == ".tle" else omm if f.suffix == ".json" else None
            if not read or ".git" in f.parts:
                continue
            for n, name, t, e in read(f):
                if n not in best or t > best[n][1]:
                    best[n] = (name, t, e)
                if f.stem in FILES:
                    group[n] = max(FILES[f.stem], group.get(n, 0))
                if f.stem == "visual":  # bright enough to see without a telescope
                    seen.add(n)
                if f.stem in JUNK_CLOUDS:
                    group[n] = 8
    newest = max(t for _, t, _ in best.values() if t < datetime.now(timezone.utc).timestamp())
    epoch = newest // 3600 * 3600
    for n in FAMOUS:
        c = cat[n]
        if n not in best:  # only the shape of its path is published here
            ra, rp = float(c["APOGEE"]) + RE, float(c["PERIGEE"]) + RE
            best[n] = (c["OBJECT_NAME"], epoch, [float(c["INCLINATION"]), n * 47 % 360, (ra - rp) / (ra + rp), n * 91 % 360, n * 137 % 360, 1440 / float(c["PERIOD"])])
    rows = []
    for n, (name, t, e) in best.items():
        c = cat.get(n)
        if not c or c["DECAY_DATE"] or not 0 <= e[2] < 0.95:
            continue
        g = group.get(n)
        up = name.upper()
        if n in FAMOUS:
            g, name = 8, FAMOUS[n]
        elif g == 8 or c["OBJECT_TYPE"] == "DEB":
            if g != 8:
                continue
        elif c["OBJECT_TYPE"] == "R/B":
            if n not in seen:
                continue
            g = 7
        elif c["OPS_STATUS_CODE"] not in "+PBSX" or not c["OPS_STATUS_CODE"]:
            continue
        elif g == 5 or g == 2:
            pass
        elif up.startswith(WATCH):
            g = 4
        elif 0.9 < e[5] < 1.1 and e[0] < 20:
            g = 3
        elif g is None:
            g = 1 if up.startswith(NET) else 6
        e = carry(e, (epoch - t) / 86400)
        rows.append((g, n, name, c["OWNER"], c["LAUNCH_DATE"], [round(x, d) for x, d in zip(e, (2, 2, 5, 2, 2, 6))]))
    rows.sort()
    owners = sorted({r[3] for r in rows})
    json.dump({
        "epoch": int(epoch), "groups": GROUPS, "owners": owners,
        "id": [r[1] for r in rows], "group": [r[0] for r in rows], "name": "\n".join(r[2] for r in rows), "owner": [owners.index(r[3]) for r in rows],
        "launch": [int(r[4].replace("-", "")) for r in rows], "orbit": [v for r in rows for v in r[5]],
    }, open(out, "w"), separators=(",", ":"))
    count = [sum(r[0] == g for r in rows) for g in range(len(GROUPS))]
    print(datetime.fromtimestamp(epoch, timezone.utc), len(rows), dict(zip(GROUPS, count)))
    return rows


if __name__ == "__main__":
    main(*sys.argv[1:])
