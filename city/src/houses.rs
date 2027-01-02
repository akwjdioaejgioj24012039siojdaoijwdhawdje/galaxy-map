//! Turns outlines from the map into houses: one of the kit, when the outline is nearly a rectangle, or a shape of its own. The same as
//! src/live/houses.ts. All in metres from the middle of the tile, x to the east and z to the south.

use crate::tile::*;
use std::f64::consts::{FRAC_PI_2, PI};

pub type Rgb = [f64; 3];
pub type Ring = Vec<[f64; 2]>;

pub struct Look {
    pub size: f64,
    pub plain: bool,
    pub steep: f64,
    pub floors: [f64; 2],
    pub tall: f64,
    pub pitched: f64,
    pub brick: f64,
    pub stone: f64,
    pub panels: f64,
    pub mansard: f64,
    pub walls: Vec<Rgb>,
    pub tiles: Vec<Rgb>,
}
#[derive(Clone)]
pub struct Kit {
    pub shape: usize,
    pub x: f64,
    pub z: f64,
    pub turn: f64,
    pub w: f64,
    pub h: f64,
    pub d: f64,
    pub top: f64,
    pub wall: Rgb,
    pub seed: f64,
    pub roof: Rgb,
    pub kind: f64,
}
pub struct Solid {
    pub rings: Vec<Ring>,
    pub top: f64,
    pub low: f64,
    pub glass: bool,
    pub roof: u8,
    pub roof_height: f64,
    pub ink: Rgb,
    pub kin: f64,
    pub pitch: f64,
    /// front and metres from pier to pier
    pub face: Option<(f64, f64)>,
    pub cover: Rgb,
}

/// as in JavaScript: halves go up
pub fn round(v: f64) -> f64 {
    (v + 0.5).floor()
}
pub fn own(x: f64, z: f64, k: f64) -> f64 {
    ((round(x * 2.0) * 12.9898 + round(z * 2.0) * 78.233 + k * 37.719).sin() * 43758.5453).abs() % 1.0
}
fn pick<T: Copy>(list: &[T], n: f64) -> T {
    list[((n * list.len() as f64) as usize).min(list.len() - 1)]
}

pub fn twice_area(r: &[[f64; 2]]) -> f64 {
    let Some(mut j) = r.last() else { return 0.0 };
    let mut a = 0.0;
    for p in r {
        a += j[0] * p[1] - p[0] * j[1];
        j = p;
    }
    a
}

#[derive(Default, Clone, Copy)]
struct Around {
    x: f64,
    z: f64,
    w: f64,
    d: f64,
    turn: f64,
}
/// The smallest box around an outline.
fn around(r: &[[f64; 2]]) -> Around {
    let (mut best, mut least) = (Around::default(), f64::INFINITY);
    let mut j = r[r.len() - 1];
    for &i in r {
        let (ex, ez) = (i[0] - j[0], i[1] - j[1]);
        j = i;
        let long = (ex * ex + ez * ez).sqrt();
        if long < 0.4 {
            continue;
        }
        let (c, s) = (ex / long, ez / long);
        let (mut u0, mut u1, mut v0, mut v1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
        for p in r {
            let (u, v) = (c * p[0] + s * p[1], -s * p[0] + c * p[1]);
            u0 = u0.min(u);
            u1 = u1.max(u);
            v0 = v0.min(v);
            v1 = v1.max(v);
        }
        let a = (u1 - u0) * (v1 - v0);
        if a >= least * 0.999 {
            continue;
        }
        least = a;
        let (u, v) = ((u0 + u1) / 2.0, (v0 + v1) / 2.0);
        best = Around { x: c * u - s * v, z: s * u + c * v, w: u1 - u0, d: v1 - v0, turn: (-s).atan2(c) };
    }
    best
}

const WORDS: [(&str, Rgb); 20] = [
    ("white", [226., 224., 218.]), ("grey", [150., 150., 148.]), ("gray", [150., 150., 148.]), ("lightgrey", [188., 188., 184.]), ("darkgrey", [92., 92., 94.]),
    ("black", [52., 52., 56.]), ("red", [158., 74., 58.]), ("brown", [126., 90., 68.]), ("beige", [214., 198., 168.]), ("yellow", [214., 188., 122.]),
    ("orange", [196., 128., 80.]), ("green", [104., 130., 100.]), ("blue", [104., 130., 160.]), ("silver", [176., 180., 184.]), ("tan", [196., 170., 136.]),
    ("cream", [228., 216., 188.]), ("maroon", [112., 54., 50.]), ("pink", [214., 168., 158.]), ("", [0.; 3]), ("", [0.; 3]),
];
fn colour_of(v: Fact) -> Option<Rgb> {
    let Fact::Text(t) = v else { return None };
    let hex = t.strip_prefix('#').unwrap_or(t);
    if !(matches!(hex.len(), 3 | 6) && hex.bytes().all(|c| c.is_ascii_hexdigit())) {
        let word: String = t.to_lowercase().chars().filter(|c| !matches!(c, ' ' | '_' | '-')).collect();
        return WORDS[..18].iter().find(|w| w.0 == word).map(|w| w.1);
    }
    let n = |i: usize| u8::from_str_radix(&hex[i..=i], 16).unwrap_or(0) as f64;
    let c: Rgb = if hex.len() == 3 { [0, 1, 2].map(|i| n(i) * 17.0) } else { [0, 2, 4].map(|i| n(i) * 16.0 + n(i + 1)) };
    // as written, poster paint; as seen, paint on a wall
    let mid = (c[0] + c[1] + c[2]) / 3.0;
    let loud = c[0].max(c[1]).max(c[2]) - c[0].min(c[1]).min(c[2]);
    let warm = c[0] >= c[1] - 4.0 && c[1] >= c[2] - 30.0;
    let calm = f64::min(0.52, (if warm { 74.0 } else if c[0] > c[1] && c[2] > c[1] { 14.0 } else { f64::min(34.0, 0.2 * mid) }) / loud.max(1.0));
    Some(c.map(|k| (mid + (k - mid) * calm).max(44.0).min(226.0)))
}

fn big(c: &str) -> bool {
    matches!(c, "industrial" | "warehouse" | "hangar" | "factory" | "manufacture" | "supermarket" | "retail" | "stadium" | "sports_hall" | "sports_centre" | "train_station" | "transportation" | "barn" | "farm_auxiliary" | "cowshed" | "storage_tank" | "parking")
}
fn small(c: &str) -> bool {
    matches!(c, "garage" | "garages" | "shed" | "carport" | "hut" | "roof" | "kiosk" | "guardhouse" | "bungalow" | "static_caravan" | "cabin" | "stable" | "toilets" | "boathouse")
}
fn flats(c: &str) -> bool {
    matches!(c, "apartments" | "dormitory" | "hotel" | "office" | "hospital" | "public" | "government" | "university" | "college" | "commercial")
}

fn height_of(f: &[Fact; 12], area: f64, crowd: f64, look: &Look, n: f64) -> f64 {
    let h = f[HEIGHT].number();
    if h > 1.5 {
        return h.min(840.0);
    }
    let floors = f[FLOORS].number();
    if floors >= 1.0 {
        return floors.min(180.0) * 3.2 + if floors > 6.0 { 3.0 } else { 0.6 };
    }
    let what = f[CLASS].text();
    if what == "greenhouse" {
        return 3.6;
    }
    if small(what) {
        return 2.9 + 0.5 * n;
    }
    if big(what) {
        return 5.0 + 5.0 * n + f64::min(4.0, area / 2500.0);
    }
    if matches!(what, "church" | "cathedral" | "mosque" | "temple") {
        return 9.0 + f64::min(12.0, area / 90.0);
    }
    if matches!(what, "school" | "kindergarten") {
        return 3.5 * if area > 500.0 { 3.0 } else { 1.4 };
    }
    let [lo, hi] = look.floors;
    if flats(what) {
        return 3.2 * round(hi.max(2.0) + 1.0 + n * 3.0 + 4.0 * look.tall * n);
    }
    if area < 26.0 {
        return 2.7;
    }
    // the closer houses stand, the higher they are
    let mut storeys = lo + (hi - lo) * (0.35 * n + 0.75 * crowd * crowd);
    if area > 260.0 && crowd > 0.3 {
        storeys += 1.0 + n * crowd * 2.5;
    }
    if area > 900.0 {
        storeys = if crowd > 0.35 { storeys + 1.0 } else { 2.0 };
    }
    3.1 * round(storeys).max(1.0) + 0.4
}

const STONE: &[Rgb] = &[[196., 184., 160.], [178., 164., 142.], [206., 198., 182.], [162., 148., 130.], [188., 170., 146.]];
const PALE: &[Rgb] = &[[214., 212., 204.], [190., 190., 186.], [204., 196., 180.], [168., 170., 170.]];
const STEEL: &[Rgb] = &[[176., 188., 198.], [140., 156., 168.], [206., 212., 214.], [164., 152., 132.], [126., 150., 160.]];
const DARK: &[Rgb] = &[[104., 136., 164.], [86., 100., 116.], [122., 156., 170.], [96., 134., 130.], [136., 126., 110.]];
type Front = (f64, f64, &'static [Rgb]);
const OFFICES: &[Front] = &[(5., 1.7, DARK), (1., 1.5, STEEL), (2., 3., PALE), (5., 3.2, STEEL), (4., 4.2, PALE), (0., 3., STONE), (1., 1.5, DARK)];
const OLD: &[Front] = &[(0., 2.9, STONE), (0., 2.4, STONE), (3., 2.6, STONE), (4., 3.6, PALE)];
const HOMES: &[Front] = &[(6., 3.6, PALE), (3., 2.8, PALE), (4., 3.4, PALE), (6., 4.4, STONE)];
const TOPS: &[Rgb] = &[[142., 140., 136.], [122., 122., 122.], [104., 105., 108.], [164., 158., 148.], [176., 174., 168.], [138., 128., 116.], [116., 124., 118.], [132., 124., 114.]];

/// front, metres from pier to pier, colour: as in src/render/fronts.ts
fn front_of(glass: bool, old: f64, n: f64, m: f64, walls: &[Rgb]) -> (f64, f64, Rgb) {
    let aged = n < old;
    let list = if aged { OLD } else if glass { OFFICES } else { HOMES };
    let (face, bay, inks) = pick(list, if aged { n / old } else { (n - old) / (1.0 - old) });
    let all = inks.len() + if aged || glass { 0 } else { walls.len() };
    let i = ((m * all as f64) as usize).min(all - 1);
    (face, bay, if i < inks.len() { inks[i] } else { walls[i - inks.len()] })
}

struct Plot<'a> {
    facts: [Fact<'a>; 12],
    rings: Vec<Ring>,
    area: f64,
    b: Around,
    at: usize,
}

/// `skip`: these are built elsewhere; numbers of houses, then on from there those of parts
pub fn town(tile: &[u8], look: &Look, skip: &std::collections::HashSet<usize>) -> (Vec<Kit>, Vec<Solid>) {
    let [list, parts] = read(tile);
    let size = look.size;
    let k = size / 4096.0;
    // how much of each square of about 120 m is built on
    let n = round(size / 120.0).max(4.0);
    let side = n as usize;
    let mut crowd = vec![0f32; side * side];
    let mut all: Vec<Plot> = Vec::with_capacity(list.len());
    let mut whole = 0;
    for (part, features) in [(false, &list), (true, &parts)] {
        if part {
            whole = all.len();
            if look.plain {
                break;
            }
        }
        for (i, f) in features.iter().enumerate() {
            if skip.contains(&(i + if part { list.len() } else { 0 })) || f.facts[UNDERGROUND].yes() || (!part && !look.plain && f.facts[HAS_PARTS].yes() && !parts.is_empty()) {
                continue;
            }
            // outlines, each with its holes
            let mut from = 0;
            let mut groups: Vec<Vec<&[[i32; 2]]>> = Vec::new();
            for &end in &f.ends {
                let r = &f.at[from..end];
                from = end;
                if r.len() < 3 {
                    continue;
                }
                let mut a = 0f64;
                let mut j = r[r.len() - 1];
                for &p in r {
                    a += j[0] as f64 * p[1] as f64 - p[0] as f64 * j[1] as f64;
                    j = p;
                }
                match groups.last_mut() {
                    Some(g) if a <= 0.0 => g.push(r),
                    _ => groups.push(vec![r]),
                }
            }
            for g in groups {
                let (mut x0, mut x1, mut y0, mut y1) = (i32::MAX, i32::MIN, i32::MAX, i32::MIN);
                for p in g[0] {
                    x0 = x0.min(p[0]);
                    x1 = x1.max(p[0]);
                    y0 = y0.min(p[1]);
                    y1 = y1.max(p[1]);
                }
                // twice on the edge of two tiles: it belongs to the one with its middle
                let (mx, my) = ((x0 as f64 + x1 as f64) / 2.0, (y0 as f64 + y1 as f64) / 2.0);
                if mx < 0.0 || my < 0.0 || mx >= 4096.0 || my >= 4096.0 {
                    continue;
                }
                let rings: Vec<Ring> = g.iter().map(|r| r.iter().map(|p| p.map(|v| (v as f64 * k - size / 2.0) as f32 as f64)).collect()).collect();
                let area: f64 = rings.iter().enumerate().map(|(i, r)| (if i > 0 { -0.5 } else { 0.5 }) * twice_area(r).abs()).sum();
                if area < 5.0 {
                    continue;
                }
                let at = (my / 4096.0 * n) as usize * side + (mx / 4096.0 * n) as usize;
                if !part {
                    crowd[at] = (crowd[at] as f64 + area) as f32;
                }
                let b = around(&rings[0]);
                all.push(Plot { facts: f.facts, rings, area, b, at });
            }
        }
    }
    let cell = (size / n).powi(2);
    let (mut kits, mut solids) = (Vec::with_capacity(all.len()), Vec::new());
    for (i, Plot { facts, rings, area, b, at }) in all.into_iter().enumerate() {
        let part = i >= whole;
        let n = own(b.x, b.z, 0.0);
        let num = |k: f64| own(b.x, b.z, k);
        let full = height_of(&facts, area, f64::min(1.0, crowd[at] as f64 / cell * 1.9), look, num(3.0));
        let low = match facts[MIN_HEIGHT].or0() {
            0.0 => facts[MIN_FLOOR].or0() * 3.2,
            v => v,
        };
        if low >= full - 0.3 {
            continue;
        }
        let bx = b.w * b.d;
        let shape = facts[ROOF_SHAPE].text();
        let little = area < 420.0 && full < 13.0;
        let what = facts[CLASS].text();
        let flat = shape == "flat" || what == "greenhouse" || small(what) && area < 40.0;
        let sloped = ["gabled", "hipped", "half", "gambrel", "mansard", "saltbox"].iter().any(|w| shape.contains(w));
        let pitched = !flat && (sloped || (shape.is_empty() && little && num(1.0) < look.pitched));
        let tint = num(5.0);
        let neat = if little { 0.72 } else { 0.88 };
        // larger houses, and those with wings, under slopes on all sides
        let hipped = !flat && !look.plain && !part && low == 0.0 && rings.len() == 1 && full < 27.0 && area > 60.0 && area < 4200.0 && !big(what)
            && !(pitched && area / bx > neat) && (pitched || (shape.is_empty() && num(1.0) < look.pitched * 0.92));
        let roof_paint = colour_of(facts[ROOF_COLOR]).unwrap_or_else(|| if pitched || hipped { pick(&look.tiles, tint) } else { pick(TOPS, tint) });
        let painted = facts[FACADE_COLOR];
        let paint = colour_of(painted).unwrap_or_else(|| pick(&look.walls, num(2.0)));
        let fill = area / bx.max(1.0);
        let glass = full > 40.0 && num(6.0) < 0.3 + 0.6 * look.tall;
        let m = num(4.0);
        let stuff = if m < look.brick { 1.0 } else if m < look.brick + look.stone { 2.0 } else if m < look.brick + look.stone + look.panels { 3.0 } else { 0.0 };
        let front = (full > 26.0).then(|| front_of(glass, if glass { 0.1 } else { 0.16 }, num(7.0), num(8.0), &look.walls));
        let ink = if painted.yes() { paint } else { front.map_or(paint, |f| f.2) };
        let hint = facts[ROOF_HEIGHT].or0();
        if look.plain || (!hipped && !part && low == 0.0 && rings.len() == 1 && fill > neat && b.d > 1.5 && b.w > 1.5) {
            // the same ground as on the map, under the box of the kit
            let s = fill.sqrt();
            let (mut w, mut d, mut turn) = (b.w * s, b.d * s, b.turn);
            // the ridge runs along the longer side, and the door is now on this side, now on that
            if w < d {
                (w, d, turn) = (d, w, turn + FRAC_PI_2);
            }
            if num(9.0) < 0.5 {
                turn += PI;
            }
            let ridge = if pitched { f64::min(6.5, f64::max(1.0, if hint != 0.0 { hint } else { look.steep * d })) } else { 0.0 };
            let known = facts[HEIGHT].number() > 1.5;
            let h = if pitched { f64::max(2.3, full - if known { ridge } else { 0.0 }) } else { full };
            let r = num(10.0);
            let kind = if pitched {
                if shape.contains("hipped") || (shape.is_empty() && r > 0.68) { 2 } else if r < 0.5 || area < 60.0 { 0 } else { 1 }
            } else if front.is_some() && w > 9.0 && d > 9.0 {
                if r < 0.55 { 5 } else { 6 }
            } else if r < 0.74 || area < 70.0 || full < 6.0 { 3 } else { 4 };
            kits.push(Kit {
                shape: if look.plain { [0, 0, 2, 3, 3, 5, 5][kind] } else { kind },
                x: b.x, z: b.z, turn, w, h, d,
                top: if pitched { ridge } else if kind > 4 { 3.2 } else { 1.0 },
                wall: ink, seed: n, roof: roof_paint,
                kind: match front { Some(f) if kind > 4 => 6.0 + 16.0 * f.0, _ => stuff * 16.0 },
            });
            continue;
        }
        let roof = if shape.contains("pyramid") { 1 }
            else if shape.contains("dome") || shape.contains("onion") || shape.contains("round") { 2 }
            else if pitched && rings[0].len() == 4 && !hipped { if shape.contains("hipped") { 4 } else { 3 } }
            else if hipped { 5 } else { 0 };
        let wide = b.w.min(b.d);
        let roof_height = match roof {
            0 => 0.0,
            5 => f64::min(full - low - 0.5, (0.42 * full).min(5.5).min(look.steep * 0.8 * wide)),
            _ => f64::min(full - low - 0.5, if hint != 0.0 { hint } else if roof == 2 { wide / 2.0 } else { look.steep * wide }),
        };
        solids.push(Solid {
            rings, top: full, low, glass, roof, roof_height, ink, kin: n, pitch: 2.0 * look.steep,
            face: front.filter(|_| roof == 0).map(|f| (f.0, f.1)),
            cover: roof_paint,
        });
    }
    (kits, solids)
}
