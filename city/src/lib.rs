//! Builds the houses of one tile of the real Earth, beside the page (src/live/worker.ts): reads the map, guesses what it doesn't know, and puts up
//! walls and roofs. Made by `sh city/build.sh` into src/live/city.wasm. src/live/houses.ts does the same where this can't run, and the test
//! src/live/city.test.ts keeps the two alike.

pub mod houses;
pub mod tile;
mod walls;

use houses::{Kit, Look, Rgb};
use walls::Bricks;

/// What came out last, kept until the next tile; `list` tells where each piece lies.
#[derive(Default)]
struct Out {
    floats: Vec<Vec<f32>>,
    bytes: Vec<Vec<u8>>,
    bricks: Vec<Bricks>,
    list: Vec<u32>,
}
static mut OUT: Option<Out> = None;

#[no_mangle]
pub extern "C" fn room(bytes: usize) -> *mut u8 {
    // in eights, so that numbers of all sizes may lie there
    Box::into_raw(vec![0u64; bytes.div_ceil(8)].into_boxed_slice()) as *mut u8
}
/// # Safety
/// `at` and `bytes` are from `room`.
#[no_mangle]
pub unsafe extern "C" fn free(at: *mut u8, bytes: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(at as *mut u64, bytes.div_ceil(8))));
}

/// Gives where the list of pieces starts: how many numbers it has, then the numbers. See `town` in src/live/city.ts for their order.
/// # Safety
/// `tile` holds `bytes` bytes and `facts` holds `count` numbers, both from `room`.
#[no_mangle]
pub unsafe extern "C" fn town(tile: *const u8, bytes: usize, facts: *const f64, count: usize) -> *const u32 {
    let out = build(std::slice::from_raw_parts(tile, bytes), std::slice::from_raw_parts(facts, count));
    let keep = &mut *std::ptr::addr_of_mut!(OUT);
    keep.insert(out).list.as_ptr()
}

fn build(tile: &[u8], facts: &[f64]) -> Out {
    let mut f = facts.iter().copied();
    let mut next = || f.next().unwrap_or(0.0);
    let (size, plain, split) = (next(), next() != 0.0, next() as usize);
    let (steep, floors, tall, pitched) = (next(), [next(), next()], next(), next());
    let (brick, stone, panels, mansard) = (next(), next(), next(), next());
    let (walls, tiles, more) = (next() as usize, next() as usize, next() as usize);
    let mut colours = |n: usize| -> Vec<Rgb> { (0..n).map(|_| [next(), next(), next()]).collect() };
    let look = Look { size, plain, steep, floors, tall, pitched, brick, stone, panels, mansard, walls: colours(walls), tiles: colours(tiles) };
    let more: Vec<Kit> = (0..more).map(|_| Kit {
        shape: next() as usize, x: next(), z: next(), turn: next(), w: next(), h: next(), d: next(), top: next(),
        wall: [next(), next(), next()], seed: next(), roof: [next(), next(), next()], kind: next(),
    }).collect();
    // those that src/live/stones.ts builds
    let skip: std::collections::HashSet<usize> = (0..next() as usize).map(|_| next() as usize).collect();
    let (mut kits, solids) = houses::town(tile, &look, &skip);
    kits.extend(more);

    let part = |v: f64| (((v / size + 0.5) * split as f64).floor().max(0.0) as usize).min(split - 1);
    let quarter = |x: f64, z: f64| part(x) + split * part(z);
    let squares = split * split;
    let mut sorted: Vec<[Vec<&Kit>; 7]> = (0..squares).map(|_| Default::default()).collect();
    for k in &kits {
        sorted[quarter(k.x, k.z)][k.shape.min(6)].push(k);
    }
    let boxes_of: Vec<_> = solids.iter().map(|s| {
        let (mut x0, mut x1, mut z0, mut z1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
        for p in &s.rings[0] {
            x0 = x0.min(p[0]);
            x1 = x1.max(p[0]);
            z0 = z0.min(p[1]);
            z1 = z1.max(p[1]);
        }
        ((x0 + x1) / 2.0, (z0 + z1) / 2.0, x1 - x0, z1 - z0)
    }).collect();

    let mut out = Out::default();
    let mut boxes: Vec<f32> = Vec::with_capacity((kits.len() + solids.len()) * 8);
    let mut outlines: Vec<f32> = Vec::new();
    let mut ear = earcut::Earcut::new();
    let mut list: Vec<u32> = vec![0, squares as u32];
    let at = |p: *const u8| p as usize as u32;
    for (q, shapes) in sorted.iter().enumerate() {
        list.push(shapes.iter().filter(|s| !s.is_empty()).count() as u32);
        for (shape, kits) in shapes.iter().enumerate().filter(|s| !s.1.is_empty()) {
            let n = kits.len();
            let (mut place, mut measure) = (Vec::with_capacity(n * 4), Vec::with_capacity(n * 4));
            let (mut wall, mut roof) = (Vec::with_capacity(n * 4), Vec::with_capacity(n * 4));
            for k in kits {
                place.extend([k.x as f32, 0.0, k.z as f32, k.turn as f32]);
                measure.extend([k.w as f32, k.h as f32, k.d as f32, k.top as f32]);
                wall.extend([(k.wall[0] * 0.88) as u8, (k.wall[1] * 0.88) as u8, (k.wall[2] * 0.88) as u8, (k.seed * 255.0) as u8]);
                roof.extend([k.roof[0] as u8, k.roof[1] as u8, k.roof[2] as u8, k.kind as u8]);
                let top = k.h + if shape < 3 { k.top * 0.5 } else { 0.0 };
                boxes.extend([k.x, k.z, k.w / 2.0, k.d / 2.0, k.turn, 0.0, top, -1.0].map(|v| v as f32));
            }
            list.extend([shape as u32, n as u32, at(place.as_ptr() as _), at(measure.as_ptr() as _), at(wall.as_ptr()), at(roof.as_ptr())]);
            out.floats.extend([place, measure]);
            out.bytes.extend([wall, roof]);
        }
        let mut b = Bricks::default();
        let mut spans: Vec<f32> = Vec::new();
        for (s, &(x, z, w, d)) in solids.iter().zip(&boxes_of).filter(|s| quarter(s.1 .0, s.1 .1) == q) {
            spans.extend([b.corners() as f32, x as f32, z as f32, (w.min(d) / 2.0) as f32]);
            walls::raise(&mut b, s, &look, &mut ear);
            boxes.extend([x, z, w / 2.0, d / 2.0, 0.0, s.low, s.top, outlines.len() as f64].map(|v| v as f32));
            outlines.push(s.rings.len() as f32);
            for r in &s.rings {
                outlines.push(r.len() as f32 * 2.0);
                outlines.extend(r.iter().flatten().map(|v| *v as f32));
            }
        }
        list.extend([b.corners() as u32, b.idx.len() as u32, spans.len() as u32]);
        list.extend([at(b.pos.as_ptr() as _), at(b.wall.as_ptr() as _), at(b.face.as_ptr() as _), at(b.paint.as_ptr()), at(b.idx.as_ptr() as _), at(spans.as_ptr() as _)]);
        out.bricks.push(b);
        out.floats.push(spans);
    }
    list.extend([boxes.len() as u32, at(boxes.as_ptr() as _), outlines.len() as u32, at(outlines.as_ptr() as _)]);
    list[0] = list.len() as u32;
    out.floats.extend([boxes, outlines]);
    out.list = list;
    out
}
