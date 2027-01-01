//! Reads the houses out of a vector tile (github.com/mapbox/vector-tile-spec). The same as src/live/mvt.ts.

#[derive(Clone, Copy, PartialEq)]
pub enum Fact<'a> {
    None,
    Text(&'a str),
    Number(f64),
    Flag(bool),
}
impl<'a> Fact<'a> {
    /** as `Number()` does it */
    pub fn number(self) -> f64 {
        match self {
            Fact::Number(n) => n,
            Fact::Flag(b) => b as u8 as f64,
            Fact::Text(t) if t.trim().is_empty() => 0.0,
            Fact::Text(t) => t.trim().parse().unwrap_or(f64::NAN),
            Fact::None => f64::NAN,
        }
    }
    /** 0 where there is no number */
    pub fn or0(self) -> f64 {
        let n = self.number();
        if n.is_nan() { 0.0 } else { n }
    }
    pub fn yes(self) -> bool {
        match self {
            Fact::None => false,
            Fact::Text(t) => !t.is_empty(),
            Fact::Number(n) => n != 0.0 && !n.is_nan(),
            Fact::Flag(b) => b,
        }
    }
    pub fn text(self) -> &'a str {
        if let Fact::Text(t) = self { t } else { "" }
    }
}

pub const FACTS: [&str; 12] = ["height", "num_floors", "class", "subtype", "roof_shape", "roof_height", "facade_color", "roof_color", "min_height", "min_floor", "has_parts", "is_underground"];
pub const HEIGHT: usize = 0;
pub const FLOORS: usize = 1;
pub const CLASS: usize = 2;
pub const ROOF_SHAPE: usize = 4;
pub const ROOF_HEIGHT: usize = 5;
pub const FACADE_COLOR: usize = 6;
pub const ROOF_COLOR: usize = 7;
pub const MIN_HEIGHT: usize = 8;
pub const MIN_FLOOR: usize = 9;
pub const HAS_PARTS: usize = 10;
pub const UNDERGROUND: usize = 11;

pub struct Feature<'a> {
    pub facts: [Fact<'a>; 12],
    /// corners of all rings, and where each ring ends
    pub at: Vec<[i32; 2]>,
    pub ends: Vec<usize>,
}

struct Cursor<'a> {
    b: &'a [u8],
    at: usize,
}
impl<'a> Cursor<'a> {
    fn new(b: &'a [u8]) -> Self {
        Cursor { b, at: 0 }
    }
    fn more(&self) -> bool {
        self.at < self.b.len()
    }
    #[inline]
    fn u(&mut self) -> u64 {
        let (mut v, mut s) = (0u64, 0);
        while let Some(&c) = self.b.get(self.at) {
            self.at += 1;
            v |= ((c & 127) as u64) << s;
            s += 7;
            if c < 128 || s > 63 {
                break;
            }
        }
        v
    }
    fn sub(&mut self) -> &'a [u8] {
        let n = self.u() as usize;
        let from = self.at.min(self.b.len());
        let to = from.saturating_add(n).min(self.b.len());
        self.at = to;
        &self.b[from..to]
    }
    fn fixed<const N: usize>(&mut self) -> [u8; N] {
        let mut out = [0; N];
        if let Some(b) = self.b.get(self.at..self.at + N) {
            out.copy_from_slice(b);
        }
        self.at += N;
        out
    }
    fn skip(&mut self, wire: u64) {
        match wire {
            0 => void(self.u()),
            1 => self.at += 8,
            2 => void(self.sub()),
            _ => self.at += 4,
        }
    }
}
fn void<T>(_: T) {}

fn value(b: &[u8]) -> Fact<'_> {
    let mut c = Cursor::new(b);
    while c.more() {
        let tag = c.u();
        match tag >> 3 {
            1 => return Fact::Text(std::str::from_utf8(c.sub()).unwrap_or("")),
            2 => return Fact::Number(f32::from_le_bytes(c.fixed()) as f64),
            3 => return Fact::Number(f64::from_le_bytes(c.fixed())),
            4 | 5 => return Fact::Number(c.u() as f64),
            6 => {
                let n = c.u();
                return Fact::Number(((n >> 1) as i64 ^ -((n & 1) as i64)) as f64);
            }
            7 => return Fact::Flag(c.u() != 0),
            _ => c.skip(tag & 7),
        }
    }
    Fact::None
}

/// Houses, and parts of houses.
pub fn read(b: &[u8]) -> [Vec<Feature<'_>>; 2] {
    let mut out = [Vec::new(), Vec::new()];
    let mut all = Cursor::new(b);
    while all.more() {
        let tag = all.u();
        if tag >> 3 != 3 {
            all.skip(tag & 7);
            continue;
        }
        let mut layer = Cursor::new(all.sub());
        let (mut name, mut extent) = ("", 4096.0);
        let (mut keys, mut values, mut features) = (Vec::new(), Vec::new(), Vec::new());
        while layer.more() {
            let t = layer.u();
            match t >> 3 {
                1 => name = std::str::from_utf8(layer.sub()).unwrap_or(""),
                2 => features.push(layer.sub()),
                3 => {
                    let k = std::str::from_utf8(layer.sub()).unwrap_or("");
                    keys.push(FACTS.iter().position(|f| *f == k));
                }
                4 => values.push(layer.sub()),
                5 => extent = layer.u() as f64,
                _ => layer.skip(t & 7),
            }
        }
        let list = match name {
            "building" => &mut out[0],
            "building_part" => &mut out[1],
            _ => continue,
        };
        let scale = 4096.0 / extent;
        list.reserve(features.len());
        for f in features {
            let mut c = Cursor::new(f);
            let mut one = Feature { facts: [Fact::None; 12], at: Vec::new(), ends: Vec::new() };
            while c.more() {
                let t = c.u();
                match t >> 3 {
                    2 => {
                        let mut s = Cursor::new(c.sub());
                        while s.more() {
                            let (k, v) = (s.u() as usize, s.u() as usize);
                            if let (Some(Some(k)), Some(v)) = (keys.get(k), values.get(v)) {
                                one.facts[*k] = value(v);
                            }
                        }
                    }
                    4 => shape(c.sub(), scale, &mut one),
                    _ => c.skip(t & 7),
                }
            }
            list.push(one);
        }
    }
    out
}

fn shape(b: &[u8], scale: f64, out: &mut Feature) {
    let mut c = Cursor::new(b);
    let (mut x, mut y) = (0i32, 0i32);
    out.at.reserve(b.len() / 2);
    while c.more() {
        let head = c.u();
        let (what, n) = (head & 7, head >> 3);
        if what == 7 {
            continue;
        }
        for _ in 0..n {
            if !c.more() {
                break;
            }
            if what == 1 && out.at.len() > out.ends.last().copied().unwrap_or(0) {
                out.ends.push(out.at.len());
            }
            let (dx, dy) = (c.u() as u32, c.u() as u32);
            x = x.wrapping_add((dx >> 1) as i32 ^ -((dx & 1) as i32));
            y = y.wrapping_add((dy >> 1) as i32 ^ -((dy & 1) as i32));
            out.at.push([(x as f64 * scale) as i32, (y as f64 * scale) as i32]);
        }
    }
    if out.at.len() > out.ends.last().copied().unwrap_or(0) {
        out.ends.push(out.at.len());
    }
}
