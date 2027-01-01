//! Walls and roofs of one building, corner by corner. The same as `raise` in src/render/cityMesh.ts, for houses and glass towers.

use crate::houses::{twice_area, Look, Rgb, Ring, Solid};
use earcut::Earcut;

type V2 = [f64; 2];
type V3 = [f64; 3];

#[derive(Default)]
pub struct Bricks {
    pub pos: Vec<f32>,
    pub wall: Vec<f32>,
    pub face: Vec<i8>,
    pub paint: Vec<u8>,
    pub idx: Vec<u32>,
    kind: f64,
    mat: f64,
    colour: Rgb,
    seed: f64,
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn unit(v: V3) -> V3 {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let l = if l == 0.0 { 1.0 } else { l };
    [v[0] / l, v[1] / l, v[2] / l]
}
fn far(a: V2, b: V2) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt()
}
fn at(p: V2, y: f64) -> V3 {
    [p[0], y, p[1]]
}

impl Bricks {
    pub fn corners(&self) -> usize {
        self.pos.len() / 3
    }
    #[inline]
    fn corner(&mut self, p: V3, u: f64, v: f64, n: V3) -> u32 {
        self.pos.extend(p.map(|v| v as f32));
        self.wall.extend([u as f32, v as f32]);
        self.face.extend([(n[0] * 127.0) as i8, (n[1] * 127.0) as i8, (n[2] * 127.0) as i8, (self.kind + 16.0 * self.mat) as i8]);
        self.paint.extend([self.colour[0] as u8, self.colour[1] as u8, self.colour[2] as u8, self.seed as u8]);
        self.corners() as u32 - 1
    }
    /// A flat shape with its corners the way a clock runs backwards, seen from outside.
    fn fan(&mut self, ps: &[V3], uv: &[V2], normals: Option<&[V3]>) {
        let n = {
            let (a, b) = (sub(ps[1], ps[0]), sub(ps[ps.len() - 1], ps[0]));
            unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])
        };
        let first = self.corners() as u32;
        for (i, p) in ps.iter().enumerate() {
            self.corner(*p, uv[i][0], uv[i][1], normals.map_or(n, |n| n[i]));
        }
        for i in 2..ps.len() as u32 {
            self.idx.extend([first, first + i - 1, first + i]);
        }
    }
    fn level(&mut self, rings: &[Ring], y: f64, up: bool, ear: &mut Earcut<f64>) {
        let n = [0.0, if up { 1.0 } else { -1.0 }, 0.0];
        let first = self.corners() as u32;
        let mut holes = Vec::new();
        let mut all: Vec<V2> = Vec::new();
        for (i, r) in rings.iter().enumerate() {
            if i > 0 {
                holes.push(all.len() as u32);
            }
            all.extend(r);
        }
        for p in &all {
            self.corner(at(*p, y), p[0], p[1], n);
        }
        let mut tris: Vec<u32> = Vec::new();
        ear.earcut(all.iter().copied(), &holes, &mut tris);
        for t in tris.chunks_exact(3) {
            let [p, q, r] = [all[t[0] as usize], all[t[1] as usize], all[t[2] as usize]];
            let turn = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            // x to the right and z down the page: up is the other way round
            let (b, c) = if (turn < 0.0) == up { (t[1], t[2]) } else { (t[2], t[1]) };
            self.idx.extend([first + t[0], first + b, first + c]);
        }
    }
}

/// People write "yellow" for sandstone: keep the hue, lose the poster paint.
fn mild(c: Rgb, most: f64) -> Rgb {
    let (hi, lo) = (c[0].max(c[1]).max(c[2]), c[0].min(c[1]).min(c[2]));
    let s = if hi != 0.0 { (hi - lo) / hi } else { 0.0 };
    let k = if s > 0.3 { (0.3 + (s - 0.3) * 0.12) / s } else { 1.0 };
    let light = f64::min(1.0, most / hi.max(1.0)) * (1.0 - 0.4 * f64::max(0.0, s - 0.3));
    c.map(|v| (hi - (hi - v) * k) * light)
}

/// An outline pulled in by `d`; None where it would fold over itself.
fn inset(ps: &[V2], d: f64) -> Option<Ring> {
    let n = ps.len();
    let way: Vec<V2> = (0..n).map(|i| {
        let (p, q) = (ps[i], ps[(i + 1) % n]);
        let l = far(p, q);
        let l = if l == 0.0 { 1.0 } else { l };
        [(q[0] - p[0]) / l, (q[1] - p[1]) / l]
    }).collect();
    let out: Ring = (0..n).map(|i| {
        let (a, b) = (way[(i + n - 1) % n], way[i]);
        let k = f64::max(0.35, 1.0 + a[0] * b[0] + a[1] * b[1]);
        [ps[i][0] - (a[1] + b[1]) / k * d, ps[i][1] + (a[0] + b[0]) / k * d]
    }).collect();
    (0..n).all(|i| {
        let (p, q) = (out[i], out[(i + 1) % n]);
        (q[0] - p[0]) * way[i][0] + (q[1] - p[1]) * way[i][1] > 0.3
    }).then_some(out)
}

pub fn raise(b: &mut Bricks, s: &Solid, look: &Look, ear: &mut Earcut<f64>) {
    // seen from above always round the same way: outsides one way, holes the other
    let rings: Vec<Ring> = s.rings.iter().enumerate().map(|(i, r)| {
        let mut r = r.clone();
        if (twice_area(&r) > 0.0) == (i > 0) {
            r.reverse();
        }
        r
    }).collect();
    let out = &rings[0];
    let n = out.len();
    let first = &s.rings[0];
    let (cx, cz) = first.iter().fold((0.0, 0.0), |a, p| (a.0 + p[0], a.1 + p[1]));
    let (cx, cz) = (cx / n as f64, cz / n as f64);
    b.seed = (s.kin * 255.0).floor();
    let own = b.seed / 255.0;
    let lot = |k: f64| (own * k) % 1.0;
    let wall = s.ink;
    let roof = mild(s.cover, 190.0);
    let kind = if s.glass { 2.0 } else { 0.0 };
    let top = s.top;
    let low = if s.low > 0.0 { 0.0 } else { -3.0 };
    let tin = !s.glass && s.roof == 0 && s.low == 0.0 && s.top > 11.0 && twice_area(first).abs() < 3000.0 && lot(31.0) < look.mansard && rings.len() == 1;
    let tin = if tin { inset(out, 1.1).zip(inset(out, 1.5)) } else { None };
    let (run, slope) = if s.roof == 5 && rings.len() == 1 {
        [1.0, 0.75, 0.5, 0.3, 0.16].iter().find_map(|k| {
            let d = k * s.roof_height / s.pitch;
            inset(out, d).map(|r| (d, Some(r)))
        }).unwrap_or((0.0, None))
    } else { (0.0, None) };
    let climb = run * s.pitch;
    let drawn = slope.is_some() || matches!(s.roof, 1 | 2 | 4) || (s.roof == 3 && n == 4);
    let eaves = top - if slope.is_some() { climb } else if s.roof == 5 { 0.0 } else if drawn { s.roof_height }
        else if s.roof > 0 { if s.roof_height > 0.6 * (s.top - s.low) { 0.0 } else { s.roof_height / 2.0 } } else if tin.is_some() { 3.3 } else { 0.0 };
    let foot = if s.low > 0.0 { s.low } else { low - 1.5 };
    let hues = wall[0].max(wall[1]).max(wall[2]) - wall[0].min(wall[1]).min(wall[2]);
    let pick = lot(41.0);
    // red and brown walls are brick more often than white ones
    let brick = look.brick * if hues > 45.0 && wall[0] < 190.0 { 1.3 } else { 0.5 };
    b.mat = if s.glass { 0.0 } else if pick < brick { 1.0 } else if pick < brick + look.stone { 2.0 } else if pick < brick + look.stone + look.panels { 3.0 } else { 0.0 };
    b.kind = kind;
    b.colour = wall;
    // whole windows only: floors and widths stretch a little to fit
    let (cell, floor) = if s.glass { (1.6 + 1.4 * ((own * 7.0) % 1.0), 3.9) } else { (2.5 + 1.3 * ((own * 5.0) % 1.0), 3.2) };
    let whole = |v: f64| (v + 0.5).floor().max(1.0);
    let up = if s.face.is_some() { 1.0 } else { whole(eaves / floor) * floor / eaves };
    if let Some((face, _)) = s.face {
        (b.kind, b.mat) = (6.0, face);
    }
    if eaves > foot + 0.05 {
        for r in &rings {
            for i in 0..r.len() {
                let (p, q) = (r[i], r[(i + 1) % r.len()]);
                let w = far(p, q);
                if w < 0.05 {
                    continue;
                }
                let (v0, v1) = (foot * up, eaves * up);
                let e = match s.face {
                    Some((_, bay)) => whole(w / bay),
                    None => w * (whole(w / cell) * cell / w),
                };
                b.fan(&[at(q, foot), at(p, foot), at(p, eaves), at(q, eaves)], &[[e, v0], [0.0, v0], [0.0, v1], [e, v1]], None);
            }
        }
    }
    b.mat = 0.0;
    if s.low > 0.0 {
        b.level(&rings, foot, false, ear);
    }
    b.kind = kind + 8.0;
    b.colour = roof;
    if let Some((mid, top_)) = tin {
        // sheet metal, steep at first and nearly flat on top
        (b.kind, b.mat, b.colour) = (5.0, 7.0, [118.0, 124.0, 132.0]);
        for ((lo, y0), (hi, y1)) in [((out, eaves), (&mid, top - 0.45)), ((&mid, top - 0.45), (&top_, top))] {
            for i in 0..n {
                let j = (i + 1) % n;
                let w = far(lo[i], lo[j]);
                b.fan(&[at(lo[j], y0), at(lo[i], y0), at(hi[i], y1), at(hi[j], y1)], &[[w, 0.0], [0.0, 0.0], [0.0, 3.0], [w, 3.0]], None);
            }
        }
        (b.kind, b.mat, b.colour) = (8.0, 0.0, [120.0, 124.0, 130.0]);
        b.level(&[top_], top, true, ear);
        return;
    }
    let plan = |p: &V3| [p[0], p[2]];
    if let Some(above) = slope {
        // slopes on all sides of an outline of any shape, and what is left in the middle nearly level
        for i in 0..n {
            let j = (i + 1) % n;
            let ps = [at(out[j], eaves), at(out[i], eaves), at(above[i], top), at(above[j], top)];
            b.fan(&ps, &ps.each_ref().map(plan), None);
        }
        b.level(&[above], top, true, ear);
        return;
    }
    if s.roof == 1 || (s.roof == 4 && n != 4) {
        for i in 0..n {
            let (p, q) = (out[i], out[(i + 1) % n]);
            let w = far(p, q);
            b.fan(&[at(q, eaves), at(p, eaves), [cx, top, cz]], &[[w, 0.0], [0.0, 0.0], [w / 2.0, s.roof_height]], None);
        }
    } else if s.roof == 2 {
        const N: usize = 6;
        let quarter = std::f64::consts::FRAC_PI_2;
        let rh = s.roof_height;
        let on = |p: V2, a: f64| [cx + (p[0] - cx) * a.cos(), eaves + rh * a.sin(), cz + (p[1] - cz) * a.cos()];
        let lean = |p: V2, a: f64| unit([(p[0] - cx) * a.cos() * rh, far(p, [cx, cz]).powi(2) * a.sin(), (p[1] - cz) * a.cos() * rh]);
        for k in 0..N {
            let (a0, a1) = (k as f64 / N as f64 * quarter, (k + 1) as f64 / N as f64 * quarter);
            for i in 0..n {
                let (p, q) = (out[i], out[(i + 1) % n]);
                let ps = [on(q, a0), on(p, a0), on(p, a1), on(q, a1)];
                let ns = [lean(q, a0), lean(p, a0), lean(p, a1), lean(q, a1)];
                let m = if k == N - 1 { 3 } else { 4 };
                b.fan(&ps[..m], &ps.each_ref().map(plan)[..m], Some(&ns[..m]));
            }
        }
    } else if matches!(s.roof, 3 | 4) && n == 4 {
        // the ridge runs along the longer sides
        let o = if far(out[0], out[1]) >= far(out[1], out[2]) { 0 } else { 1 };
        let [a, c, d, e] = [0, 1, 2, 3].map(|i| at(out[(i + o) % 4], eaves));
        let lerp = |a: V3, b: V3, t: f64| [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * t);
        let pull = if s.roof == 4 { f64::min(0.45, far(plan(&a), plan(&e)) / far(plan(&a), plan(&c)) * 0.5) } else { 0.0 };
        let (r0, r1) = (lerp(a, e, 0.5), lerp(c, d, 0.5));
        let (mut m0, mut m1) = (lerp(r0, r1, pull), lerp(r1, r0, pull));
        m0[1] = top;
        m1[1] = top;
        for f in [[c, a, m0, m1], [e, d, m1, m0]] {
            b.fan(&f, &f.each_ref().map(plan), None);
        }
        for f in [[a, e, m0], [d, c, m1]] {
            if s.roof == 3 {
                (b.kind, b.colour) = (kind, wall);
            }
            b.fan(&f, &f.each_ref().map(|p| [far(plan(p), plan(&f[0])), 3.0 + p[1] - eaves]), None);
        }
    } else {
        b.level(&rings, eaves, true, ear);
    }
}
