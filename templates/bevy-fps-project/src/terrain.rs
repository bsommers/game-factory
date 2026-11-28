//! Reusable realistic-terrain toolkit (pure Rust, no game types).
//!
//! Goal: avoid the "flat shapes abutting each other" look. Everything here is
//! deterministic maths over `f32`, plus a `HeightMesh` buffer set that converts
//! to a Bevy `Mesh` (compiled out by feature `no_engine`; the standalone
//! `terrain_check` crate tests the maths without Bevy).
//!
//! Contents: noise (value/fbm/ridged/billow), heightfield mesh with normals and
//! slope-aware UVs, splat weights -> vertex colours, polyline channel carving,
//! shoreline / lava-edge gradients, half-buried prop skirts.
//! Credits: ideas generalised from the Cheesemageddon desert terrain and volcano
//! lava-interface passes (see docs/LEARNINGS-CHEESEMAGEDDON.md).

// ---------------------------------------------------------------- math utils
pub fn lerp(a: f32, b: f32, t: f32) -> f32 { a + (b - a) * t }
pub fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

// --------------------------------------------------------------------- noise
fn hash2(ix: i32, iz: i32, seed: u32) -> f32 {
    let mut h = (ix as u32).wrapping_mul(0x9E37_79B1)
        ^ (iz as u32).wrapping_mul(0x85EB_CA77)
        ^ seed.wrapping_mul(0xC2B2_AE3D);
    h ^= h >> 15; h = h.wrapping_mul(0x2C1B_3C6D);
    h ^= h >> 12; h = h.wrapping_mul(0x297A_2D39);
    h ^= h >> 15;
    (h & 0x00FF_FFFF) as f32 / 0x0100_0000 as f32
}

/// Smooth value noise in [0,1].
pub fn value_noise(x: f32, z: f32, seed: u32) -> f32 {
    let (ix, iz) = (x.floor() as i32, z.floor() as i32);
    let (fx, fz) = (x - ix as f32, z - iz as f32);
    let (u, v) = (fx * fx * (3.0 - 2.0 * fx), fz * fz * (3.0 - 2.0 * fz));
    let a = hash2(ix, iz, seed);
    let b = hash2(ix + 1, iz, seed);
    let c = hash2(ix, iz + 1, seed);
    let d = hash2(ix + 1, iz + 1, seed);
    lerp(lerp(a, b, u), lerp(c, d, u), v)
}

/// Fractal Brownian motion in [0,1]. Octaves are rotated/offset to hide grid axes.
pub fn fbm(x: f32, z: f32, octaves: u32, lacunarity: f32, gain: f32, seed: u32) -> f32 {
    let (mut amp, mut freq, mut sum, mut norm) = (1.0, 1.0, 0.0, 0.0);
    let (mut px, mut pz) = (x, z);
    for o in 0..octaves.max(1) {
        sum += amp * value_noise(px * freq, pz * freq, seed.wrapping_add(o * 101));
        norm += amp;
        amp *= gain; freq *= lacunarity;
        let (rx, rz) = (px * 0.8 - pz * 0.6 + 17.3, px * 0.6 + pz * 0.8 - 9.1);
        px = rx; pz = rz;
    }
    sum / norm
}

/// Ridged multifractal in [0,1]: sharp crests (mountains, dune lines, lava cracks).
pub fn ridged(x: f32, z: f32, octaves: u32, seed: u32) -> f32 {
    let (mut amp, mut freq, mut sum, mut norm) = (1.0, 1.0, 0.0, 0.0);
    for o in 0..octaves.max(1) {
        let n = value_noise(x * freq, z * freq, seed.wrapping_add(o * 57));
        let r = 1.0 - (2.0 * n - 1.0).abs();
        sum += amp * r * r;
        norm += amp;
        amp *= 0.5; freq *= 2.0;
    }
    sum / norm
}

/// Billow in [0,1]: rounded puffy lumps (eroded boulders, ash mounds).
pub fn billow(x: f32, z: f32, octaves: u32, seed: u32) -> f32 {
    let (mut amp, mut freq, mut sum, mut norm) = (1.0, 1.0, 0.0, 0.0);
    for o in 0..octaves.max(1) {
        let n = value_noise(x * freq, z * freq, seed.wrapping_add(o * 31));
        sum += amp * (2.0 * n - 1.0).abs();
        norm += amp;
        amp *= 0.5; freq *= 2.0;
    }
    sum / norm
}

// ------------------------------------------------------------- heightfield mesh
/// Raw mesh buffers; no engine types so it is unit-testable.
#[derive(Clone, Debug, Default)]
pub struct HeightMesh {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub colors: Vec<[f32; 4]>,
    pub indices: Vec<u32>,
}

/// Grid description: `n` x `n` quads centred on `centre`, `size` metres wide.
#[derive(Clone, Copy, Debug)]
pub struct GridSpec { pub centre: [f32; 2], pub size: f32, pub n: usize }

/// Central-difference normal of any height function.
pub fn height_normal(h: &dyn Fn(f32, f32) -> f32, x: f32, z: f32, eps: f32) -> [f32; 3] {
    let dx = h(x + eps, z) - h(x - eps, z);
    let dz = h(x, z + eps) - h(x, z - eps);
    let (nx, ny, nz) = (-dx, 2.0 * eps, -dz);
    let l = (nx * nx + ny * ny + nz * nz).sqrt();
    [nx / l, ny / l, nz / l]
}

/// Slope-aware UV: flat ground uses (x,z); steep faces blend to a (height, along-contour)
/// projection so textures do not smear into bands. `tile` = metres per texture repeat.
/// Blend is by normal.y, so there is no visible seam (both projections agree at t=0/1 edges
/// only approximately: keep `steep_start..steep_end` wide, 0.55..0.85 works).
pub fn slope_uv(x: f32, y: f32, z: f32, normal_y: f32, tile: f32) -> [f32; 2] {
    let flat = [x / tile, z / tile];
    // Steep projection: use horizontal coordinate dominant along the face plus height.
    let along = if (x.abs()) > (z.abs()) { z } else { x };
    let steep = [along / tile, y / tile];
    let t = 1.0 - smoothstep(0.55, 0.85, normal_y);
    [lerp(flat[0], steep[0], t), lerp(flat[1], steep[1], t)]
}

/// Build a heightfield. `colour(x,z,h,normal_y)` returns RGBA vertex colour (splat).
pub fn build_heightfield(
    grid: GridSpec,
    h: &dyn Fn(f32, f32) -> f32,
    colour: &dyn Fn(f32, f32, f32, f32) -> [f32; 4],
    uv_tile: f32,
) -> HeightMesh {
    let n = grid.n.max(2);
    let step = grid.size / n as f32;
    let (x0, z0) = (grid.centre[0] - grid.size * 0.5, grid.centre[1] - grid.size * 0.5);
    let mut m = HeightMesh::default();
    for j in 0..=n {
        for i in 0..=n {
            let (x, z) = (x0 + i as f32 * step, z0 + j as f32 * step);
            let y = h(x, z);
            let nrm = height_normal(h, x, z, step * 0.5);
            m.positions.push([x, y, z]);
            m.normals.push(nrm);
            m.uvs.push(slope_uv(x, y, z, nrm[1], uv_tile));
            m.colors.push(colour(x, z, y, nrm[1]));
        }
    }
    let w = (n + 1) as u32;
    for j in 0..n as u32 {
        for i in 0..n as u32 {
            let a = j * w + i;
            // CCW seen from +Y.
            m.indices.extend_from_slice(&[a, a + w, a + 1, a + 1, a + w, a + w + 1]);
        }
    }
    m
}

#[cfg(not(feature = "no_engine"))]
impl HeightMesh {
    pub fn into_bevy_mesh(self) -> bevy::prelude::Mesh {
        use bevy::mesh::{Indices, PrimitiveTopology};
        use bevy::asset::RenderAssetUsages;
        let mut mesh = bevy::prelude::Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::default());
        mesh.insert_attribute(bevy::prelude::Mesh::ATTRIBUTE_POSITION, self.positions);
        mesh.insert_attribute(bevy::prelude::Mesh::ATTRIBUTE_NORMAL, self.normals);
        mesh.insert_attribute(bevy::prelude::Mesh::ATTRIBUTE_UV_0, self.uvs);
        mesh.insert_attribute(bevy::prelude::Mesh::ATTRIBUTE_COLOR, self.colors);
        mesh.insert_indices(Indices::U32(self.indices));
        mesh
    }
}

// ---------------------------------------------------------------------- splat
/// One material layer's preference. Weight = height band * slope band * noise band.
#[derive(Clone, Copy, Debug)]
pub struct SplatRule {
    pub colour: [f32; 3],
    pub height: (f32, f32),      // full weight between .0 and .1 (soft edges via `soft`)
    pub min_normal_y: (f32, f32), // slope band on normal.y: (lo, hi) smoothstep ramp up
    pub noise_bias: f32,          // added to noise before banding, 0 = neutral
    pub strength: f32,
}

/// Blend layers into one colour. `noise` in [0,1] should be low-frequency fbm so
/// transitions are ragged, never contour lines. Falls back to first layer if all zero.
pub fn splat_colour(rules: &[SplatRule], h: f32, normal_y: f32, noise: f32) -> [f32; 3] {
    let mut acc = [0.0f32; 3];
    let mut wsum = 0.0;
    for r in rules {
        let hw = smoothstep(r.height.0 - 1.0, r.height.0 + 1.0, h)
            * (1.0 - smoothstep(r.height.1 - 1.0, r.height.1 + 1.0, h));
        let sw = smoothstep(r.min_normal_y.0, r.min_normal_y.1, normal_y);
        let nw = (noise + r.noise_bias).clamp(0.0, 1.0);
        let w = hw * sw * (0.35 + 0.65 * nw) * r.strength;
        for k in 0..3 { acc[k] += r.colour[k] * w; }
        wsum += w;
    }
    if wsum < 1e-5 { return rules.first().map(|r| r.colour).unwrap_or([0.5; 3]); }
    [acc[0] / wsum, acc[1] / wsum, acc[2] / wsum]
}

// ------------------------------------------------------------- channel carving
/// Distance from point to polyline, and arc-length parameter of the nearest point.
pub fn polyline_distance(p: [f32; 2], pts: &[[f32; 2]]) -> (f32, f32) {
    let (mut best, mut best_s, mut s0) = (f32::MAX, 0.0, 0.0);
    for w in pts.windows(2) {
        let (a, b) = (w[0], w[1]);
        let (abx, abz) = (b[0] - a[0], b[1] - a[1]);
        let len2 = (abx * abx + abz * abz).max(1e-9);
        let t = (((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / len2).clamp(0.0, 1.0);
        let (cx, cz) = (a[0] + abx * t, a[1] + abz * t);
        let d = ((p[0] - cx).powi(2) + (p[1] - cz).powi(2)).sqrt();
        if d < best { best = d; best_s = s0 + t * len2.sqrt(); }
        s0 += len2.sqrt();
    }
    (best, best_s)
}

/// Channel profile along a polyline (river, road cut, lava channel).
#[derive(Clone, Copy, Debug)]
pub struct Channel { pub half_width: f32, pub bank_width: f32, pub depth: f32 }

/// Carve `base_h` toward a bed. Flat bed inside `half_width`, smooth bank to ground over
/// `bank_width` (smootherstep, no crease). Returns carved height. The bed follows
/// `bed_h` (e.g. downhill slope or constant) so channels do not float on hills.
pub fn carve_channel(base_h: f32, dist: f32, ch: Channel, bed_h: f32) -> f32 {
    let bed = bed_h - ch.depth;
    let t = ((dist - ch.half_width) / ch.bank_width.max(1e-3)).clamp(0.0, 1.0);
    let s = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    lerp(bed.min(base_h), base_h, s)
}

// ------------------------------------------------------- interface / shoreline
/// Describes the bands that sell a material interface (water/sand, lava/rock, snow/rock).
#[derive(Clone, Copy, Debug)]
pub struct Interface {
    pub rim_width: f32,   // wet-sand / cooled-crust band outside the edge
    pub depth_range: f32, // distance over which the depth colour ramp runs inside
    pub foam_width: f32,  // foam / heat-glow falloff just at the edge
}

/// Per-sample output. `d` = signed distance: >0 inside the fluid, <0 on land.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InterfaceSample {
    pub rim: f32,   // 0..1, 1 right at the edge on land (wet sand, crust)
    pub depth: f32, // 0..1, 0 at edge, 1 deep
    pub foam: f32,  // 0..1, peaks at edge (foam, or heat glow)
}

pub fn interface_sample(d: f32, i: Interface, wobble: f32) -> InterfaceSample {
    // wobble (noise in -1..1 scaled in metres) breaks up a perfectly smooth contour.
    let d = d + wobble;
    let rim = if d <= 0.0 { 1.0 - smoothstep(0.0, i.rim_width, -d) } else { 0.0 };
    let depth = smoothstep(0.0, i.depth_range, d.max(0.0));
    let foam = (1.0 - smoothstep(0.0, i.foam_width, d.abs())).powi(2);
    InterfaceSample { rim, depth, foam }
}

/// Colour composite: land -> rim colour near edge; fluid shallow -> deep ramp; plus foam/glow add.
pub fn interface_colour(
    s: InterfaceSample, land: [f32; 3], rim: [f32; 3],
    shallow: [f32; 3], deep: [f32; 3], foam: [f32; 3],
) -> [f32; 3] {
    let base = if s.depth > 0.0 || s.rim == 0.0 && s.foam > 0.0 {
        lerp3(shallow, deep, s.depth)
    } else {
        lerp3(land, rim, s.rim)
    };
    lerp3(base, foam, s.foam * 0.8)
}

// ------------------------------------------------------- contact grounding
/// Skirt ring for a half-buried prop (rock, ruin, pillar): `segments` vertices at radius
/// `r` that dip `sink` below the terrain and flare out `flare` metres, so no hard seam is
/// visible where the prop meets sloped ground. Returns (inner_top, outer_bottom) ring
/// pairs as positions; caller bridges them into a strip and colours the outer ring to
/// the terrain splat colour.
pub fn skirt_ring(
    centre: [f32; 2], r: f32, flare: f32, sink: f32, segments: usize,
    h: &dyn Fn(f32, f32) -> f32,
) -> Vec<([f32; 3], [f32; 3])> {
    (0..segments).map(|k| {
        let a = k as f32 / segments as f32 * std::f32::consts::TAU;
        let (c, s) = (a.cos(), a.sin());
        let (ix, iz) = (centre[0] + c * r, centre[1] + s * r);
        let (ox, oz) = (centre[0] + c * (r + flare), centre[1] + s * (r + flare));
        ([ix, h(ix, iz) + 0.02, iz], [ox, h(ox, oz) - sink, oz])
    }).collect()
}

/// Contact-shadow / AO darkening factor for terrain vertices near a prop footprint:
/// multiply vertex colour by this. 1 = untouched, `strength` darkest at the base.
pub fn contact_shadow(dist_to_prop_edge: f32, radius: f32, strength: f32) -> f32 {
    1.0 - strength * (1.0 - smoothstep(0.0, radius, dist_to_prop_edge.max(0.0)))
}

// ---------------------------------------------------------------------- tests
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noise_in_range_and_deterministic() {
        for k in 0..500 {
            let (x, z) = (k as f32 * 0.37, k as f32 * -0.21);
            for v in [fbm(x, z, 5, 2.0, 0.5, 7), ridged(x, z, 4, 3), billow(x, z, 4, 3), value_noise(x, z, 1)] {
                assert!((0.0..=1.0).contains(&v), "{v}");
            }
        }
        assert_eq!(fbm(1.3, 2.1, 4, 2.0, 0.5, 9), fbm(1.3, 2.1, 4, 2.0, 0.5, 9));
        assert_ne!(fbm(1.3, 2.1, 4, 2.0, 0.5, 9), fbm(1.3, 2.1, 4, 2.0, 0.5, 10));
    }

    #[test]
    fn heightfield_counts_and_normals() {
        let g = GridSpec { centre: [0.0, 0.0], size: 10.0, n: 8 };
        let m = build_heightfield(g, &|x, _| x * 0.5, &|_, _, _, _| [1.0; 4], 4.0);
        assert_eq!(m.positions.len(), 81);
        assert_eq!(m.indices.len(), 8 * 8 * 6);
        assert!(m.indices.iter().all(|&i| (i as usize) < m.positions.len()));
        for n in &m.normals {
            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            assert!((l - 1.0).abs() < 1e-4);
            assert!(n[1] > 0.0);
        }
        // winding faces up: first triangle normal.y > 0
        let (a, b, c) = (m.positions[0], m.positions[m.indices[1] as usize], m.positions[m.indices[2] as usize]);
        let (u, v) = ([b[0]-a[0], b[1]-a[1], b[2]-a[2]], [c[0]-a[0], c[1]-a[1], c[2]-a[2]]);
        assert!(u[2] * v[0] - u[0] * v[2] > 0.0);
    }

    #[test]
    fn slope_uv_switches_projection() {
        let flat = slope_uv(10.0, 3.0, 20.0, 1.0, 5.0);
        assert_eq!(flat, [2.0, 4.0]);
        // Vertical cliff: v follows height, not z.
        let a = slope_uv(10.0, 3.0, 20.0, 0.0, 5.0);
        let b = slope_uv(10.0, 8.0, 20.0, 0.0, 5.0);
        assert!((b[1] - a[1] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn splat_prefers_matching_layer() {
        let rules = [
            SplatRule { colour: [1.0, 0.0, 0.0], height: (-100.0, 5.0), min_normal_y: (0.7, 0.9), noise_bias: 0.0, strength: 1.0 },
            SplatRule { colour: [0.0, 0.0, 1.0], height: (-100.0, 100.0), min_normal_y: (0.0, 0.1), noise_bias: 0.0, strength: 0.2 },
        ];
        let flat_low = splat_colour(&rules, 0.0, 1.0, 0.5);
        let steep = splat_colour(&rules, 0.0, 0.2, 0.5);
        assert!(flat_low[0] > 0.7);
        assert!(steep[2] > steep[0]);
    }

    #[test]
    fn polyline_distance_works() {
        let pts = [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]];
        let (d, s) = polyline_distance([5.0, 3.0], &pts);
        assert!((d - 3.0).abs() < 1e-5 && (s - 5.0).abs() < 1e-5);
        let (d2, s2) = polyline_distance([12.0, 5.0], &pts);
        assert!((d2 - 2.0).abs() < 1e-5 && (s2 - 15.0).abs() < 1e-5);
    }

    #[test]
    fn carve_is_continuous_and_monotone() {
        let ch = Channel { half_width: 2.0, bank_width: 4.0, depth: 1.5 };
        let base = 5.0;
        assert!((carve_channel(base, 0.0, ch, base) - 3.5).abs() < 1e-5);
        assert!((carve_channel(base, 10.0, ch, base) - base).abs() < 1e-5);
        let mut prev = carve_channel(base, 0.0, ch, base);
        let mut max_step = 0.0f32;
        for k in 1..=100 {
            let v = carve_channel(base, k as f32 * 0.08, ch, base);
            assert!(v >= prev - 1e-6);
            max_step = max_step.max(v - prev);
            prev = v;
        }
        assert!(max_step < 0.2, "crease: {max_step}");
        // never raises ground that is already below the bed
        assert_eq!(carve_channel(1.0, 0.0, ch, 5.0), 1.0);
    }

    #[test]
    fn interface_bands() {
        let i = Interface { rim_width: 2.0, depth_range: 4.0, foam_width: 0.5 };
        let edge = interface_sample(0.0, i, 0.0);
        assert!(edge.foam > 0.99 && edge.depth == 0.0);
        let land = interface_sample(-1.0, i, 0.0);
        assert!(land.rim > 0.0 && land.rim < 1.0 && land.depth == 0.0);
        assert_eq!(interface_sample(-5.0, i, 0.0).rim, 0.0);
        let deep = interface_sample(8.0, i, 0.0);
        assert_eq!(deep.depth, 1.0);
        assert_eq!(deep.foam, 0.0);
        let c = interface_colour(deep, [0.8; 3], [0.5; 3], [0.2; 3], [0.0; 3], [1.0; 3]);
        assert_eq!(c, [0.0; 3]);
    }

    #[test]
    fn skirt_sinks_below_terrain() {
        let ring = skirt_ring([0.0, 0.0], 2.0, 1.0, 0.4, 12, &|x, _| x * 0.1);
        assert_eq!(ring.len(), 12);
        for (top, bot) in &ring {
            let (tx, tz) = (top[0], top[2]);
            let _ = tz;
            assert!(top[1] > tx * 0.1);
            assert!(bot[1] < bot[0] * 0.1);
        }
        assert!(contact_shadow(0.0, 2.0, 0.5) < contact_shadow(3.0, 2.0, 0.5));
        assert_eq!(contact_shadow(5.0, 2.0, 0.5), 1.0);
    }
}
