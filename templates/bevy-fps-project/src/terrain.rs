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
//!
//! Part 2 (below the first set of helpers) is the superset generalised from the two
//! real Cheesemageddon implementations, `src/levels/terrain.rs` (desert) and
//! `src/levels/terrain_lava.rs` (volcano): terrace/dune/gully/strata, 4-layer splat
//! weights, water gradient + wet band, layered heightfield (hole, skirts, alpha
//! overlays, arc-length slope UVs), contact skirt / drift / reed meshes, tileable water
//! normal map, edge-distance raster for rivers and craters, carved bank profile with
//! rim displacement, heat / scorch / ember colours, bank-strip row meshes, rock detail
//! and periphery-only relief. All game constants are parameters; no game types.
//! Credits: Cheesemageddon (see docs/LEARNINGS-CHEESEMAGEDDON.md).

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

// =====================================================================================
// Part 2: generalised from the two real Cheesemageddon implementations
//   src/levels/terrain.rs       (desert: terrace/dune/gully, splat weights, shoreline,
//                                layered heightfield, contact skirt, drift, reeds, water normals)
//   src/levels/terrain_lava.rs  (lava: edge-distance raster, bank profile, rim displacement,
//                                heat/scorch colours, bank strips, strata, rock detail)
// All game constants (lava level, playfield box, volcano position) became parameters.
// =====================================================================================

// ------------------------------------------------------- extra noise / profiles
fn hash_u(ix: i32, iz: i32, seed: u32) -> f32 { hash2(ix, iz, seed) }

/// Value noise in [0,1] whose lattice wraps every `period` cells (tileable textures). `period` 0 = no wrap.
pub fn value_noise_p(x: f32, z: f32, seed: u32, period: i32) -> f32 {
    let (xf, zf) = (x.floor(), z.floor());
    let (fx, fz) = (x - xf, z - zf);
    let (u, v) = (fx * fx * (3.0 - 2.0 * fx), fz * fz * (3.0 - 2.0 * fz));
    let (xi, zi) = (xf as i32, zf as i32);
    let w = |a: i32| if period > 0 { a.rem_euclid(period) } else { a };
    let (a, b) = (hash_u(w(xi), w(zi), seed), hash_u(w(xi + 1), w(zi), seed));
    let (c, d) = (hash_u(w(xi), w(zi + 1), seed), hash_u(w(xi + 1), w(zi + 1), seed));
    lerp(lerp(a, b, u), lerp(c, d, u), v)
}

/// Ridged noise whose finer octaves are weighted by the crest below them (detail only on ridges).
pub fn ridged_weighted(x: f32, z: f32, octaves: u32, seed: u32) -> f32 {
    let (mut s, mut a, mut f, mut n, mut w) = (0.0, 0.5, 1.0, 0.0, 1.0f32);
    for o in 0..octaves.max(1) {
        let r = 1.0 - (value_noise(x * f, z * f, seed.wrapping_add(o * 57)) * 2.0 - 1.0).abs();
        let r = r * r;
        s += a * r * w; n += a;
        w = (r * 1.6).clamp(0.2, 1.0);
        a *= 0.5; f *= 2.1;
    }
    (s / n).clamp(0.0, 1.0)
}

/// Mesa-style terracing: flat shelves joined by risers (`sharp` 0..1, 1 = nearly vertical). Monotone in `h`.
pub fn terrace(h: f32, step: f32, sharp: f32) -> f32 {
    let t = h / step;
    let f = t.floor();
    let w = (0.5 * (1.0 - sharp.clamp(0.0, 0.98))).max(0.01);
    (f + smoothstep(0.5 - w, 0.5 + w, t - f)) * step
}

/// Strata: pull heights toward stepped ledges of `step` metres by `k` (0..1). Gentler than `terrace`
/// (ledge then ramp), good for volcano / canyon flanks.
pub fn strata(h: f32, step: f32, k: f32) -> f32 {
    let t = h / step;
    let (f, fr) = (t.floor(), t - t.floor());
    let stepped = (f + smoothstep(0.55, 1.0, fr)) * step;
    h + (stepped - h) * k
}

/// Asymmetric wind-dune profile in [0,1] over phase (wraps): long windward rise to a crest at 0.8, steep slip face.
pub fn dune_profile(phase: f32) -> f32 {
    let f = phase.rem_euclid(1.0);
    if f < 0.8 { let s = f / 0.8; (s * s * (3.0 - 2.0 * s)).powf(1.3) } else { 1.0 - smoothstep(0.0, 1.0, (f - 0.8) / 0.2) }
}

/// Winding channel mask in [0,1] (1 on the centreline): dry riverbed, gully, trail. `width` in noise units.
pub fn gully_mask(x: f32, z: f32, seed: u32, scale: f32, width: f32) -> f32 {
    let n = fbm(x * scale, z * scale, 4, 2.03, 0.5, seed);
    1.0 - smoothstep(0.0, width, (n - 0.5).abs())
}

/// Ridged-noise rock displacement in metres (zero where `env` = 0): big massifs plus mid-scale crags.
pub fn rock_detail(x: f32, z: f32, env: f32, seed: u32) -> f32 {
    let big = ridged_weighted(x * 0.012, z * 0.012, 4, seed);
    let mid = ridged_weighted(x * 0.05, z * 0.05, 3, seed.wrapping_add(2));
    env * (16.0 * (big - 0.45) + 3.2 * (mid - 0.45))
}

/// Peripheral relief: <= `small_amp` ripples across the whole plain (keeps colliders valid) plus big mounds only in a ring
/// outside the walkable square `half` (ramp-in `ramp_in` m, fade-out beyond `fade`), kept `keep_clear` away from a landmark.
/// LESSON: keep the walkable zone flat and put relief in the periphery.
#[derive(Clone, Copy, Debug)]
pub struct PeripheryRelief { pub half: f32, pub ramp_in: f32, pub fade: (f32, f32), pub mound_base: f32, pub mound_amp: f32,
                             pub landmark: [f32; 2], pub landmark_r: f32, pub small_amp: f32, pub seed: u32 }
impl PeripheryRelief {
    pub fn height(&self, x: f32, z: f32) -> f32 {
        let drift = ridged(x * 0.05, z * 0.05, 3, self.seed) - 0.35;
        let ripple = fbm(x * 0.9, z * 0.9, 2, 2.03, 0.5, self.seed + 1) - 0.5;
        let small = self.small_amp * (drift + 0.5 * ripple);
        let out = x.abs().max(z.abs()) - (self.half + 1.5);
        let ramp = smoothstep(0.0, self.ramp_in, out) * (1.0 - smoothstep(self.fade.0, self.fade.1, out));
        let d = ((x - self.landmark[0]).powi(2) + (z - self.landmark[1]).powi(2)).sqrt();
        let clear = smoothstep(self.landmark_r + 6.0, self.landmark_r + 34.0, d);
        small + ramp * (self.mound_base + self.mound_amp * ridged(x * 0.022, z * 0.022, 4, self.seed + 2)) * clear
    }
}

// ------------------------------------------------------- 4-layer splat weights
/// Normalised weights (sum 1) for four material layers: `base` (sand/grass/ash), `coarse` (gravel/pebbles),
/// `soft` (mud/clay/moss) and `rock`.
#[derive(Clone, Copy, Debug)]
pub struct Splat4 { pub base: f32, pub coarse: f32, pub soft: f32, pub rock: f32 }

/// Slope / height / noise driven weights. `n_coarse`, `n_soft` 0..1 noise fields, `chan` 0..1 channel mask (coarse
/// material collects in gullies), `ny` surface normal y, `h` height above datum. Thresholds suit ~metre-scale terrain.
pub fn splat_weights4(ny: f32, h: f32, n_coarse: f32, n_soft: f32, chan: f32) -> Splat4 {
    let steep = 1.0 - smoothstep(0.45, 0.85, ny);
    let rock = steep.max(smoothstep(20.0, 60.0, h) * 0.25).clamp(0.0, 1.0);
    let flat = smoothstep(0.82, 0.97, ny);
    let soft = (smoothstep(0.55, 0.8, n_soft) * flat * (1.0 - smoothstep(3.0, 9.0, h))).clamp(0.0, 1.0) * (1.0 - rock);
    let coarse = ((smoothstep(0.5, 0.85, n_coarse) * 0.8).max(chan * 0.9) * (1.0 - rock) * (1.0 - soft * 0.8)).clamp(0.0, 1.0);
    let base = (1.0 - rock - soft - coarse).max(0.0);
    let sum = (base + coarse + soft + rock).max(1e-5);
    Splat4 { base: base / sum, coarse: coarse / sum, soft: soft / sum, rock: rock / sum }
}
impl Splat4 {
    pub fn sum(&self) -> f32 { self.base + self.coarse + self.soft + self.rock }
    pub fn albedo(&self, base: [f32; 3], coarse: [f32; 3], soft: [f32; 3], rock: [f32; 3]) -> [f32; 3] {
        let mut o = [0.0; 3];
        for k in 0..3 { o[k] = base[k] * self.base + coarse[k] * self.coarse + soft[k] * self.soft + rock[k] * self.rock; }
        o
    }
}

// ------------------------------------------------------- shoreline / water gradient
/// 1 at the waterline falling to 0 `width` metres inland (wet, darker strip of sand/soil/concrete).
pub fn wet_band_factor(dist_from_waterline: f32, width: f32) -> f32 { 1.0 - smoothstep(0.0, width, dist_from_waterline) }

/// Colours for `water_gradient` (linear RGB).
#[derive(Clone, Copy, Debug)]
pub struct WaterPalette { pub shallow: [f32; 3], pub deep: [f32; 3], pub foam: [f32; 3] }
impl WaterPalette {
    /// Pale olive shallows to deep teal, as used on the desert river.
    pub const MURKY_TEAL: WaterPalette = WaterPalette { shallow: [0.5, 0.58, 0.46], deep: [0.05, 0.22, 0.26], foam: [0.85, 0.85, 0.78] };
}

/// Water RGBA for a depth (m): clear shallows -> deep colour, alpha rises with depth, foam-pale line at the edge, alpha 0 at/below 0.
/// Draw as an alpha-blended surface slightly above the carved bed so the shoreline fades instead of cutting.
pub fn water_gradient(depth: f32, max_depth: f32, p: WaterPalette) -> [f32; 4] {
    if depth <= 0.0 { return [p.foam[0], p.foam[1], p.foam[2], 0.0]; }
    let t = (depth / max_depth).clamp(0.0, 1.0);
    let c = lerp3(p.shallow, p.deep, smoothstep(0.0, 1.0, t).powf(0.7));
    let foam = (1.0 - smoothstep(0.0, 0.05 * max_depth, depth)) * 0.35;
    let c = lerp3(c, p.foam, foam);
    [c[0], c[1], c[2], (0.15 + 0.6 * smoothstep(0.0, 0.5, t)) * smoothstep(0.0, 0.03 * max_depth, depth)]
}

// ------------------------------------------------------- layered heightfield (hole, skirts, alpha overlays)
/// Extra options for `build_layers`.
#[derive(Clone, Copy, Debug)]
pub struct GridOpts {
    /// (xmin, xmax, zmin, zmax) cell rectangle to leave out (a finer mesh sits there).
    pub hole: Option<(f32, f32, f32, f32)>,
    /// metres of vertical skirt on every open edge (hides T-junction cracks against another mesh).
    pub skirt: f32,
}
impl Default for GridOpts { fn default() -> Self { Self { hole: None, skirt: 0.0 } } }

/// One output mesh of a layered heightfield. Base layer: `min_alpha` <= 0. Overlays (sand drifts, mud, gravel patches)
/// use alpha-blended vertex colours and `min_alpha` > 0 so empty cells are not emitted; `y_lift` stacks them (z-fight guard).
/// LESSON: alpha-layered splat overlays beat one hard vertex-colour splat: edges fade instead of stair-stepping.
pub struct Layer<'a> {
    pub colour: &'a dyn Fn(f32, f32, f32, f32) -> [f32; 4],
    pub min_alpha: f32,
    pub y_lift: f32,
    /// triangles flatter than this keep planar xz UVs; steeper get arc-length side projection (0 = never).
    pub steep_ny: f32,
}

/// UV in metres for a steep triangle: dominant horizontal axis plus arc length along the slope (y / sin theta), so the
/// texture is neither stretched nor banded on cliffs. `n` = face normal.
pub fn slope_uv_arc(p: [f32; 3], n: [f32; 3]) -> [f32; 2] {
    let sin_t = (1.0 - n[1] * n[1]).max(0.0).sqrt().max(0.35);
    if n[0].abs() > n[2].abs() { [p[2], -p[1] / sin_t] } else { [p[0], -p[1] / sin_t] }
}

fn norm3(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    [v[0] / l, v[1] / l, v[2] / l]
}

/// Samples heights/normals once, emits one `HeightMesh` per layer (base + overlays share the expensive part).
/// Steep triangles get unshared vertices with arc-length UVs; flat ones share vertices with planar UVs.
pub fn build_layers(grid: GridSpec, opts: GridOpts, h: &dyn Fn(f32, f32) -> f32, layers: &[Layer]) -> Vec<HeightMesh> {
    let cells = grid.n.max(2);
    let n = cells + 1;
    let step = grid.size / cells as f32;
    let e = (step * 0.5).max(0.5);
    let (x0, z0) = (grid.centre[0] - grid.size * 0.5, grid.centre[1] - grid.size * 0.5);
    let mut ps = Vec::with_capacity(n * n);
    let mut ns = Vec::with_capacity(n * n);
    for iz in 0..n {
        for ix in 0..n {
            let (x, z) = (x0 + ix as f32 * step, z0 + iz as f32 * step);
            ps.push([x, h(x, z), z]);
            ns.push(norm3([h(x - e, z) - h(x + e, z), 2.0 * e, h(x, z - e) - h(x, z + e)]));
        }
    }
    let in_hole = |ix: i32, iz: i32| -> bool {
        if ix < 0 || iz < 0 || ix >= cells as i32 || iz >= cells as i32 { return true; }
        match opts.hole {
            Some((hx0, hx1, hz0, hz1)) => {
                let (cx, cz) = (x0 + (ix as f32 + 0.5) * step, z0 + (iz as f32 + 0.5) * step);
                cx > hx0 && cx < hx1 && cz > hz0 && cz < hz1
            }
            None => false,
        }
    };
    layers.iter().map(|l| {
        let cs: Vec<[f32; 4]> = (0..n * n).map(|i| (l.colour)(ps[i][0], ps[i][2], ps[i][1], ns[i][1])).collect();
        let p: Vec<[f32; 3]> = ps.iter().map(|q| [q[0], q[1] + l.y_lift, q[2]]).collect();
        let mut m = HeightMesh::default();
        let mut shared = vec![u32::MAX; n * n];
        let mut push_shared = |vi: usize, m: &mut HeightMesh| -> u32 {
            if shared[vi] == u32::MAX {
                shared[vi] = m.positions.len() as u32;
                m.positions.push(p[vi]); m.normals.push(ns[vi]); m.uvs.push([p[vi][0], p[vi][2]]); m.colors.push(cs[vi]);
            }
            shared[vi]
        };
        for iz in 0..cells {
            for ix in 0..cells {
                if in_hole(ix as i32, iz as i32) { continue; }
                let a = iz * n + ix;
                let (b, c, d) = (a + 1, a + n, a + n + 1);
                if l.min_alpha > 0.0 && [a, b, c, d].iter().all(|&i| cs[i][3] < l.min_alpha) { continue; }
                for tri in [[a, c, b], [b, c, d]] {
                    let fy = (ns[tri[0]][1] + ns[tri[1]][1] + ns[tri[2]][1]) / 3.0;
                    if fy >= l.steep_ny || l.steep_ny <= 0.0 {
                        for &vi in &tri { let k = push_shared(vi, &mut m); m.indices.push(k); }
                    } else {
                        let s = norm3([ns[tri[0]][0] + ns[tri[1]][0] + ns[tri[2]][0], ns[tri[0]][1] + ns[tri[1]][1] + ns[tri[2]][1], ns[tri[0]][2] + ns[tri[1]][2] + ns[tri[2]][2]]);
                        for &vi in &tri {
                            m.indices.push(m.positions.len() as u32);
                            m.positions.push(p[vi]); m.normals.push(ns[vi]); m.uvs.push(slope_uv_arc(p[vi], s)); m.colors.push(cs[vi]);
                        }
                    }
                }
                if opts.skirt > 0.0 {
                    for (dx, dz, v0, v1) in [(0i32, -1i32, a, b), (0, 1, c, d), (-1, 0, a, c), (1, 0, b, d)] {
                        if !in_hole(ix as i32 + dx, iz as i32 + dz) { continue; }
                        let s0 = push_shared(v0, &mut m);
                        let s1 = push_shared(v1, &mut m);
                        let base = m.positions.len() as u32;
                        for &vi in &[v0, v1] {
                            m.positions.push([p[vi][0], p[vi][1] - opts.skirt, p[vi][2]]);
                            m.normals.push(ns[vi]); m.uvs.push([p[vi][0], p[vi][2]]); m.colors.push(cs[vi]);
                        }
                        // both windings: the skirt is seen from either side
                        m.indices.extend_from_slice(&[s0, s1, base, s1, base + 1, base, s0, base, s1, s1, base, base + 1]);
                    }
                }
            }
        }
        m
    }).collect()
}

// ------------------------------------------------------- generic mesh helpers
impl HeightMesh {
    pub fn vertex_count(&self) -> usize { self.positions.len() }
    /// Flip every triangle if the mesh mostly faces down, so builders never reason about winding.
    pub fn orient_up(&mut self) {
        let mut sum = 0.0f32;
        for t in self.indices.chunks(3) {
            let (a, b, c) = (self.positions[t[0] as usize], self.positions[t[1] as usize], self.positions[t[2] as usize]);
            sum += (b[2] - a[2]) * (c[0] - a[0]) * -1.0 + (b[0] - a[0]) * (c[2] - a[2]);
        }
        // cross(b-a, c-a).y = (b.z-a.z)*(c.x-a.x) - (b.x-a.x)*(c.z-a.z); `sum` above is its negation
        if sum > 0.0 { for t in self.indices.chunks_mut(3) { t.swap(1, 2); } }
    }
    /// Area-weighted smooth vertex normals from the index buffer.
    pub fn compute_smooth_normals(&mut self) {
        let mut acc = vec![[0.0f32; 3]; self.positions.len()];
        for t in self.indices.chunks(3) {
            let (a, b, c) = (self.positions[t[0] as usize], self.positions[t[1] as usize], self.positions[t[2] as usize]);
            let (u, v) = ([b[0]-a[0], b[1]-a[1], b[2]-a[2]], [c[0]-a[0], c[1]-a[1], c[2]-a[2]]);
            let cr = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
            for &i in t { for k in 0..3 { acc[i as usize][k] += cr[k]; } }
        }
        self.normals = acc.into_iter().map(|v| if v == [0.0; 3] { [0.0, 1.0, 0.0] } else { norm3(v) }).collect();
    }
    /// Append another mesh (one draw call for all river banks / overlays).
    pub fn append(&mut self, o: &HeightMesh) {
        let base = self.positions.len() as u32;
        self.positions.extend_from_slice(&o.positions); self.normals.extend_from_slice(&o.normals);
        self.uvs.extend_from_slice(&o.uvs); self.colors.extend_from_slice(&o.colors);
        self.indices.extend(o.indices.iter().map(|i| i + base));
    }
}

/// A vertex for row-based meshes (bank strips, ribbons): position, uv, rgba.
#[derive(Clone, Copy, Debug)]
pub struct RowVertex { pub p: [f32; 3], pub uv: [f32; 2], pub c: [f32; 4] }

/// Mesh from rows of equal length; winding auto-oriented to face +Y, smooth normals computed.
pub fn rows_mesh(rows: &[Vec<RowVertex>]) -> HeightMesh {
    let mut m = HeightMesh::default();
    if rows.len() < 2 { return m; }
    let l = rows[0].len() as u32;
    for r in rows { for v in r { m.positions.push(v.p); m.uvs.push(v.uv); m.colors.push(v.c); } }
    for i in 0..rows.len() as u32 - 1 {
        for j in 0..l - 1 {
            let (a, b, c, d) = (i * l + j, i * l + j + 1, (i + 1) * l + j, (i + 1) * l + j + 1);
            m.indices.extend_from_slice(&[a, c, b, b, c, d]);
        }
    }
    m.orient_up();
    m.compute_smooth_normals();
    m
}

/// Rows of vertices along a centre line `pts` (xz, half width). Vertex j of row i sits at `centre + side * (hw + es[j])`
/// (`side` = +1/-1 picks the bank). `f(position_xz, e, arc_length)` builds each vertex; `e` is the offset from the edge.
pub fn bank_rows(pts: &[([f32; 2], f32)], side: f32, es: &[f32], f: &dyn Fn([f32; 2], f32, f32) -> RowVertex) -> Vec<Vec<RowVertex>> {
    let mut s = 0.0f32;
    let mut rows = Vec::with_capacity(pts.len());
    for i in 0..pts.len() {
        if i > 0 { s += ((pts[i].0[0] - pts[i-1].0[0]).powi(2) + (pts[i].0[1] - pts[i-1].0[1]).powi(2)).sqrt(); }
        let (a, b) = (pts[i.saturating_sub(1)].0, pts[(i + 1).min(pts.len() - 1)].0);
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let l = (dx * dx + dz * dz).sqrt();
        let (dx, dz) = if l > 1e-9 { (dx / l, dz / l) } else { (0.0, 0.0) };
        let nrm = [-dz * side, dx * side];
        rows.push(es.iter().map(|&e| f([pts[i].0[0] + nrm[0] * (pts[i].1 + e), pts[i].0[1] + nrm[1] * (pts[i].1 + e)], e, s)).collect());
    }
    rows
}

/// Regular grid mesh from `f(x,z) -> (height, colour)`; UVs are world metres / `uv_m`. Faces +Y, smooth normals.
pub fn height_mesh(min: [f32; 2], step: f32, nx: usize, nz: usize, uv_m: f32, f: &dyn Fn(f32, f32) -> (f32, [f32; 4])) -> HeightMesh {
    let mut m = HeightMesh::default();
    for zi in 0..nz { for xi in 0..nx {
        let (x, z) = (min[0] + xi as f32 * step, min[1] + zi as f32 * step);
        let (y, c) = f(x, z);
        m.positions.push([x, y, z]); m.uvs.push([x / uv_m, z / uv_m]); m.colors.push(c);
    } }
    for zi in 0..nz as u32 - 1 { for xi in 0..nx as u32 - 1 {
        let (a, b, c, d) = (zi * nx as u32 + xi, zi * nx as u32 + xi + 1, (zi + 1) * nx as u32 + xi, (zi + 1) * nx as u32 + xi + 1);
        m.indices.extend_from_slice(&[a, c, b, b, c, d]);
    } }
    m.compute_smooth_normals();
    m
}

/// Flat fan disc (pool, crater fill, lava lake) at height `y`, UVs world metres / `uv_m`. Faces +Y.
pub fn disc_mesh(c: [f32; 2], r: f32, y: f32, seg: usize, uv_m: f32) -> HeightMesh {
    let mut m = HeightMesh::default();
    m.positions.push([c[0], y, c[1]]);
    for i in 0..seg {
        let a = i as f32 / seg as f32 * std::f32::consts::TAU;
        m.positions.push([c[0] + a.cos() * r, y, c[1] + a.sin() * r]);
    }
    m.uvs = m.positions.iter().map(|p| [p[0] / uv_m, p[2] / uv_m]).collect();
    m.colors = vec![[1.0; 4]; m.positions.len()];
    for i in 0..seg as u32 { m.indices.extend_from_slice(&[0, 1 + (i + 1) % seg as u32, 1 + i]); }
    m.orient_up();
    m.compute_smooth_normals();
    m
}

// ------------------------------------------------------- contact skirt / drift / reeds
/// Unit-radius noisy-edged dirt mound for half-buried objects (rocks, ruins): dark at the contact line, fading to
/// transparent ground colour (alpha-blend). Scale x/z by the object footprint. `dark`/`light` = contact and far-ring colours.
pub fn contact_skirt_mesh(segs: usize, seed: u32, dark: [f32; 3], light: [f32; 3]) -> HeightMesh {
    // (radius, height, colour mix 0=dark..1=light, alpha)
    let rings: [(f32, f32, f32, f32); 5] = [(0.70, 0.07, 0.0, 0.95), (0.92, 0.08, 0.3, 0.85), (1.15, 0.05, 0.7, 0.6), (1.40, 0.02, 0.95, 0.25), (1.65, 0.0, 1.0, 0.0)];
    let mut m = HeightMesh::default();
    for (ri, &(r, y, mix, a)) in rings.iter().enumerate() {
        for s in 0..segs {
            let t = s as f32 / segs as f32 * std::f32::consts::TAU;
            let wob = 0.85 + 0.3 * value_noise(t.cos() * 2.0 + 5.0 + ri as f32 * 0.2, t.sin() * 2.0 + 5.0, seed);
            let rr = if ri == 0 { r } else { r * wob };
            m.positions.push([t.cos() * rr, y, t.sin() * rr]);
            m.normals.push([0.0, 1.0, 0.0]);
            m.uvs.push([t.cos() * rr, t.sin() * rr]);
            let sh = 0.85 + 0.3 * value_noise(t.cos() * 6.0, t.sin() * 6.0 + ri as f32, seed + 3);
            let c = lerp3(dark, light, mix);
            m.colors.push([c[0] * sh, c[1] * sh, c[2] * sh, a]);
        }
    }
    for ri in 0..rings.len() - 1 { for s in 0..segs {
        let (a, b) = ((ri * segs + s) as u32, (ri * segs + (s + 1) % segs) as u32);
        let (c, d) = (a + segs as u32, b + segs as u32);
        m.indices.extend_from_slice(&[a, c, b, b, c, d]);
    } }
    m
}

/// Wedge-shaped wind-blown drift (sand, snow, ash). Local +x is the object side (peak near x=0, steep lee drop), the long
/// gentle windward ramp extends to -x for `length`; `width` is the full lateral extent. Alpha fades to 0 around the border
/// so it melts into the terrain. `tint` = base colour.
pub fn drift_mesh(length: f32, width: f32, height: f32, seed: u32, tint: [f32; 3]) -> HeightMesh {
    let (nu, nv) = (14usize, 8usize);
    let mut m = HeightMesh::default();
    let hf = |u: f32, v: f32| -> f32 {
        let prof = if u < 0.88 { smoothstep(0.0, 0.88, u).powf(1.4) } else { 1.0 - 0.25 * smoothstep(0.88, 1.0, u) };
        prof * (1.0 - v * v).max(0.0).powf(0.8)
    };
    for iu in 0..=nu { for iv in 0..=nv {
        let (u, v) = (iu as f32 / nu as f32, iv as f32 / nv as f32 * 2.0 - 1.0);
        let wid = 0.35 + 0.65 * u;
        let (x, z) = (-length * (1.0 - u) + 0.3, v * width * 0.5 * wid);
        let wob = (value_noise(x * 0.6, z * 0.6, seed) - 0.5) * 0.25;
        let hh = hf(u, v);
        let ripple = ((x * 2.4 + z * 0.7).sin() * 0.5 + 0.5) * 0.02 * hh;
        m.positions.push([x, hh * height * (1.0 + wob) + ripple + 0.01, z]);
        let dh = height * 1.2 / length;
        m.normals.push(norm3([-dh * if u < 0.88 { 1.0 } else { 0.0 }, 1.0, -v * 0.3]));
        m.uvs.push([x, z]);
        let edge = smoothstep(0.0, 0.35, hh * 3.0).min(smoothstep(0.0, 0.2, u * 4.0 * wid));
        let shade = 0.9 + 0.2 * smoothstep(0.3, 1.0, hh);
        m.colors.push([tint[0] * shade, tint[1] * shade, tint[2] * shade, edge.clamp(0.0, 1.0) * 0.95]);
    } }
    for iu in 0..nu { for iv in 0..nv {
        let a = (iu * (nv + 1) + iv) as u32;
        let (b, c, d) = (a + 1, a + nv as u32 + 1, a + nv as u32 + 2);
        m.indices.extend_from_slice(&[a, b, c, b, d, c]);
    } }
    m
}

/// Clump of bent reed / grass blades (render two-sided: cull_mode None). Vertex colour dark base -> tip colour.
pub fn reed_clump(blades: usize, seed: u32, base: [f32; 3], tip: [f32; 3]) -> HeightMesh {
    let mut m = HeightMesh::default();
    for b in 0..blades {
        let r = |k: u32| hash2(b as i32, k as i32, seed);
        let ang = r(0) * std::f32::consts::TAU;
        let rad = r(1).sqrt() * 0.45;
        let (bx, bz) = (ang.cos() * rad, ang.sin() * rad);
        let hgt = 0.9 + r(2) * 1.1;
        let lean = [(r(3) - 0.5) * 0.9, (r(4) - 0.5) * 0.9];
        let dir = r(5) * std::f32::consts::TAU;
        let (cx, cz) = (dir.cos(), dir.sin());
        let first = m.positions.len() as u32;
        for &(t, w) in &[(0.0f32, 0.035f32), (0.45, 0.028), (0.8, 0.016), (1.0, 0.0)] {
            let bend = t * t;
            let (px, pz) = (bx + lean[0] * bend * hgt, bz + lean[1] * bend * hgt);
            for s in [-1.0f32, 1.0] {
                if w == 0.0 && s > 0.0 { continue; }
                m.positions.push([px + cx * w * s, t * hgt * (1.0 - 0.1 * bend), pz + cz * w * s]);
                m.normals.push([cz, 0.0, -cx]);
                m.uvs.push([s * 0.5 + 0.5, t]);
                let g = lerp3(base, tip, t.powf(0.8) * (0.7 + 0.3 * r(6)));
                m.colors.push([g[0], g[1], g[2], 1.0]);
            }
        }
        m.indices.extend_from_slice(&[first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4, first + 3, first + 5, first + 4, first + 4, first + 5, first + 6]);
    }
    m
}

/// Tileable tangent-space normal map as RGBA8 bytes (`size` x `size`, wraps): three periodic ripple octaves.
/// Upload with Repeat address mode and scroll via the material's uv_transform for moving water.
pub fn water_normal_pixels(size: u32, seed: u32) -> Vec<u8> {
    let sz = size as i32;
    let h = |x: i32, y: i32| -> f32 {
        let (u, v) = (x.rem_euclid(sz) as f32 / size as f32, y.rem_euclid(sz) as f32 / size as f32);
        value_noise_p(u * 8.0, v * 8.0, seed, 8) * 0.5 + value_noise_p(u * 16.0, v * 16.0, seed + 1, 16) * 0.35 + value_noise_p(u * 32.0 + 3.0, v * 32.0, seed + 2, 32) * 0.15
    };
    let mut d = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..sz { for x in 0..sz {
        let n = norm3([(h(x - 1, y) - h(x + 1, y)) * 9.0, (h(x, y - 1) - h(x, y + 1)) * 9.0, 1.0]);
        d.extend_from_slice(&[((n[0] * 0.5 + 0.5) * 255.0) as u8, ((n[1] * 0.5 + 0.5) * 255.0) as u8, ((n[2] * 0.5 + 0.5) * 255.0) as u8, 255]);
    } }
    d
}

#[cfg(not(feature = "no_engine"))]
pub fn water_normal_image(size: u32, seed: u32) -> bevy::prelude::Image {
    use bevy::image::{ImageAddressMode, ImageFilterMode, ImageSampler, ImageSamplerDescriptor};
    use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
    let mut img = bevy::prelude::Image::new(Extent3d { width: size, height: size, depth_or_array_layers: 1 }, TextureDimension::D2,
        water_normal_pixels(size, seed), TextureFormat::Rgba8Unorm, bevy::asset::RenderAssetUsages::default());
    img.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor {
        address_mode_u: ImageAddressMode::Repeat, address_mode_v: ImageAddressMode::Repeat,
        mipmap_filter: ImageFilterMode::Linear, ..ImageSamplerDescriptor::linear() });
    img
}

// ------------------------------------------------------- edge-distance raster (rivers, craters, lakes)
/// A fluid source whose edge is measured by signed distance (negative inside).
#[derive(Clone, Copy, Debug)]
pub enum EdgeSrc {
    /// River / road segment a->b with half widths ra (at a) and rb (at b).
    Seg { a: [f32; 2], b: [f32; 2], ra: f32, rb: f32 },
    /// Round pool / crater.
    Disc { c: [f32; 2], r: f32 },
}
impl EdgeSrc {
    pub fn edge(&self, p: [f32; 2]) -> f32 {
        match *self {
            EdgeSrc::Seg { a, b, ra, rb } => {
                let (abx, abz) = (b[0] - a[0], b[1] - a[1]);
                let t = (((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / (abx * abx + abz * abz).max(1e-6)).clamp(0.0, 1.0);
                let (cx, cz) = (a[0] + abx * t, a[1] + abz * t);
                ((p[0] - cx).powi(2) + (p[1] - cz).powi(2)).sqrt() - (ra + (rb - ra) * t)
            }
            EdgeSrc::Disc { c, r } => ((p[0] - c[0]).powi(2) + (p[1] - c[1]).powi(2)).sqrt() - r,
        }
    }
    fn bounds(&self) -> ([f32; 2], [f32; 2]) {
        match *self {
            EdgeSrc::Seg { a, b, ra, rb } => { let r = ra.max(rb); ([a[0].min(b[0]) - r, a[1].min(b[1]) - r], [a[0].max(b[0]) + r, a[1].max(b[1]) + r]) }
            EdgeSrc::Disc { c, r } => ([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]),
        }
    }
}

/// Raster of the minimum signed edge distance to any source, capped at `cap` where nothing is near. O(sources x local cells),
/// then O(1) bilinear lookups: use it for heights, colours and prop-placement rejection alike.
pub struct EdgeField { min: [f32; 2], cell: f32, nx: usize, nz: usize, cap: f32, d: Vec<f32> }
impl EdgeField {
    pub fn build(min: [f32; 2], max: [f32; 2], cell: f32, cap: f32, srcs: &[EdgeSrc]) -> Self {
        let nx = ((max[0] - min[0]) / cell).ceil() as usize + 1;
        let nz = ((max[1] - min[1]) / cell).ceil() as usize + 1;
        let mut d = vec![cap; nx * nz];
        for s in srcs {
            let (lo, hi) = s.bounds();
            let x0 = (((lo[0] - cap - min[0]) / cell).floor().max(0.0)) as usize;
            let z0 = (((lo[1] - cap - min[1]) / cell).floor().max(0.0)) as usize;
            let x1 = ((((hi[0] + cap - min[0]) / cell).ceil()).max(0.0) as usize).min(nx - 1);
            let z1 = ((((hi[1] + cap - min[1]) / cell).ceil()).max(0.0) as usize).min(nz - 1);
            if x0 > x1 || z0 > z1 { continue; }
            for zi in z0..=z1 { for xi in x0..=x1 {
                let e = s.edge([min[0] + xi as f32 * cell, min[1] + zi as f32 * cell]);
                let c = &mut d[zi * nx + xi];
                if e < *c { *c = e; }
            } }
        }
        Self { min, cell, nx, nz, cap, d }
    }
    /// Bilinear edge distance at `p` (cap outside the raster).
    pub fn at(&self, p: [f32; 2]) -> f32 {
        let (qx, qz) = ((p[0] - self.min[0]) / self.cell, (p[1] - self.min[1]) / self.cell);
        if qx < 0.0 || qz < 0.0 || qx >= (self.nx - 1) as f32 || qz >= (self.nz - 1) as f32 { return self.cap; }
        let (xi, zi) = (qx as usize, qz as usize);
        let (fx, fz) = (qx - xi as f32, qz - zi as f32);
        let g = |x: usize, z: usize| self.d[z * self.nx + x];
        lerp(lerp(g(xi, zi), g(xi + 1, zi), fx), lerp(g(xi, zi + 1), g(xi + 1, zi + 1), fx), fz)
    }
}

// ------------------------------------------------------- carved bank profile, heat / crust colours
/// Carved bank: fluid surface at `surface_y` (ground = 0), wall starts `inner` m inside the edge and reaches ground level
/// `width` m outside it, with a rounded lip.
#[derive(Clone, Copy, Debug)]
pub struct BankProfile { pub surface_y: f32, pub inner: f32, pub width: f32 }
impl BankProfile {
    /// Height offset for signed edge distance `e` (negative inside): `surface_y` inside, smooth lip to 0 at e >= width. Monotone.
    pub fn height(&self, e: f32) -> f32 {
        let t = ((e + self.inner) / (self.width + self.inner)).clamp(0.0, 1.0);
        self.surface_y * (1.0 - smoothstep(0.0, 1.0, t))
    }
}

/// Noise-displaced rim: moves the outer lip in/out by up to `amp` m (value in edge-distance units); zero at the edge so the
/// waterline stays put. Breaks the perfectly offset contour of a polyline carve.
pub fn rim_displace(x: f32, z: f32, e: f32, amp: f32, seed: u32) -> f32 {
    amp * (fbm(x * 0.4, z * 0.4, 3, 2.03, 0.5, seed) - 0.5) * 2.0 * smoothstep(0.2, 1.8, e)
}

/// Full carve offset: bank profile at the displaced edge distance, plus small lumps on the bank. Zero beyond `reach` m.
pub fn carve_bank(bank: BankProfile, x: f32, z: f32, e: f32, rim_amp: f32, reach: f32, seed: u32) -> f32 {
    if e > reach { return 0.0; }
    let ee = e + rim_displace(x, z, e, rim_amp, seed);
    let lump = 0.14 * (fbm(x * 1.1, z * 1.1, 3, 2.03, 0.5, seed + 12) - 0.5) * smoothstep(0.1, 0.9, e) * (1.0 - smoothstep(reach * 0.6, reach * 0.95, e));
    bank.height(ee) + lump
}

/// How far a coarse heightfield sinks under a fine bank strip so the strip always sits on top (hides seam z-fight).
pub fn under_offset(e: f32, depth: f32, from: f32, to: f32) -> f32 { depth * (1.0 - smoothstep(from, to, e)) }

/// Heat / glow 0..1: 1 at the edge, falling over `reach` m. Drives emissive vertex colour, heat shimmer, light intensity.
pub fn heat_falloff(e: f32, reach: f32) -> f32 { (1.0 - smoothstep(0.0, reach, e)).powf(1.6) }

/// Scorched / cooled-crust tint (multiply onto ground colour): `dark` at the edge, 1.0 at `reach`; `n` 0..1 noise ragged-ises it.
pub fn scorch_tint(e: f32, n: f32, reach: f32, dark: [f32; 3]) -> [f32; 3] {
    let k = (1.0 - smoothstep(0.0, reach, e)) * (0.65 + 0.35 * n);
    [1.0 + (dark[0] - 1.0) * k, 1.0 + (dark[1] - 1.0) * k, 1.0 + (dark[2] - 1.0) * k]
}

/// Emissive-ish crack/ember colour for the hot band: black-red crust to orange to yellow-white with `heat` 0..1.
pub fn ember_colour(heat: f32) -> [f32; 3] {
    let h = heat.clamp(0.0, 1.0);
    if h < 0.5 { lerp3([0.05, 0.02, 0.02], [0.9, 0.22, 0.04], h * 2.0) } else { lerp3([0.9, 0.22, 0.04], [1.0, 0.85, 0.4], (h - 0.5) * 2.0) }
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

// ------------------------------------------------------ tests for ported pieces
#[cfg(test)]
mod tests_ported {
    use super::*;
    fn flat(_: f32, _: f32) -> f32 { 0.0 }
    fn white(_: f32, _: f32, _: f32, _: f32) -> [f32; 4] { [1.0; 4] }

    #[test]
    fn periodic_noise_tiles() {
        for i in 0..50 {
            let (x, z) = (i as f32 * 0.37, i as f32 * 0.91);
            assert!((value_noise_p(x, z, 4, 8) - value_noise_p(x + 8.0, z + 16.0, 4, 8)).abs() < 1e-5);
        }
    }
    #[test]
    fn terrace_dune_gully_strata() {
        let mut prev = -1.0;
        for i in 0..400 { let h = i as f32 * 0.05; let t = terrace(h, 4.0, 0.8); assert!(t >= prev - 1e-4 && (t - h).abs() <= 4.0); prev = t; }
        let mut p = dune_profile(0.0);
        for i in 1..=400 { let v = dune_profile(i as f32 * 0.0025); assert!((0.0..=1.0).contains(&v) && (v - p).abs() < 0.2); p = v; }
        assert!(dune_profile(0.8) > 0.99 && dune_profile(0.0) < 0.01 && dune_profile(1.0) < 0.01);
        for i in 0..100 { let h = i as f32 * 1.9; assert!((strata(h, 7.0, 0.5) - h).abs() < 7.0); }
        for i in 0..100 { let g = gully_mask(i as f32 * 3.1, i as f32 * 1.3, 5, 0.01, 0.1); assert!((0.0..=1.0).contains(&g)); }
        assert_eq!(rock_detail(5.0, 9.0, 0.0, 41), 0.0);
        let mx = (0..300).map(|i| rock_detail(i as f32 * 3.1, i as f32 * 1.7, 1.0, 41).abs()).fold(0.0f32, f32::max);
        assert!(mx > 2.0 && mx < 14.0, "{mx}");
        let w = ridged_weighted(3.3, 1.1, 4, 2);
        assert!((0.0..=1.0).contains(&w));
    }
    #[test]
    fn splat4_sums_and_follows_slope() {
        for ny in [0.2f32, 0.5, 0.8, 0.95, 1.0] { for h in [0.0, 5.0, 30.0] {
            let s = splat_weights4(ny, h, 0.6, 0.7, 0.3);
            assert!((s.sum() - 1.0).abs() < 1e-4 && s.base >= 0.0 && s.coarse >= 0.0 && s.soft >= 0.0 && s.rock >= 0.0);
        } }
        assert!(splat_weights4(0.3, 2.0, 0.5, 0.5, 0.0).rock > 0.9);
        assert!(splat_weights4(1.0, 1.0, 0.0, 0.0, 0.0).rock < 0.01);
        assert!(splat_weights4(1.0, 1.0, 0.0, 0.9, 0.0).soft > 0.5);
        let c = splat_weights4(1.0, 1.0, 0.0, 0.0, 0.0).albedo([1.0, 0.0, 0.0], [0.0; 3], [0.0; 3], [0.0; 3]);
        assert!(c[0] > 0.9);
    }
    #[test]
    fn shoreline_and_water() {
        assert!(wet_band_factor(0.0, 3.0) > 0.99 && wet_band_factor(3.0, 3.0) < 0.01);
        let p = WaterPalette::MURKY_TEAL;
        assert_eq!(water_gradient(-0.1, 1.0, p)[3], 0.0);
        let (a, b) = (water_gradient(0.3, 1.5, p), water_gradient(1.5, 1.5, p));
        assert!(b[3] > a[3] && b[0] + b[1] + b[2] < a[0] + a[1] + a[2], "deeper = darker, more opaque");
    }
    #[test]
    fn slope_uv_arc_compensates_stretch() {
        let n = [0.866, 0.5, 0.0];
        let (a, b) = (slope_uv_arc([0.0; 3], n), slope_uv_arc([0.0, 1.0, 0.0], n));
        assert!((a[1] - b[1]).abs() > 1.1);
    }
    #[test]
    fn layers_hole_skirt_overlay() {
        let g = GridSpec { centre: [4.0, 4.0], size: 8.0, n: 8 };
        let base = Layer { colour: &white, min_alpha: 0.0, y_lift: 0.0, steep_ny: 0.84 };
        let m = build_layers(g, GridOpts::default(), &flat, &[base]).remove(0);
        assert_eq!(m.indices.len(), 8 * 8 * 6);
        let mut o = GridOpts { hole: Some((2.0, 6.0, 2.0, 6.0)), skirt: 0.0 };
        let base = Layer { colour: &white, min_alpha: 0.0, y_lift: 0.0, steep_ny: 0.84 };
        assert_eq!(build_layers(g, o, &flat, &[base]).remove(0).indices.len(), (64 - 16) * 6);
        o.skirt = 2.0;
        let base = Layer { colour: &white, min_alpha: 0.0, y_lift: 0.0, steep_ny: 0.84 };
        let m3 = build_layers(g, o, &flat, &[base]).remove(0);
        assert_eq!(m3.indices.len(), (64 - 16) * 6 + (16 + 32) * 12);
        assert!(m3.indices.iter().all(|&i| (i as usize) < m3.positions.len()));
        // steep ramp: unshared projected vertices
        let ramp = |x: f32, _: f32| x * 2.0;
        let base = Layer { colour: &white, min_alpha: 0.0, y_lift: 0.0, steep_ny: 0.84 };
        assert!(build_layers(g, GridOpts::default(), &ramp, &[base]).remove(0).vertex_count() > 81);
        // overlay + lift, shared sampling for two layers
        let half = |x: f32, _: f32, _: f32, _: f32| [1.0, 1.0, 1.0, if x < 2.0 { 1.0 } else { 0.0 }];
        let ov = Layer { colour: &half, min_alpha: 0.01, y_lift: 0.02, steep_ny: 0.84 };
        let both = build_layers(g, GridOpts::default(), &flat, &[Layer { colour: &white, min_alpha: 0.0, y_lift: 0.0, steep_ny: 0.84 }, ov]);
        assert_eq!(both.len(), 2);
        assert!(both[1].indices.len() < 8 * 8 * 6 / 2 && both[1].positions[0][1] > 0.01);
    }
    #[test]
    fn small_meshes_valid_and_up_facing() {
        for m in [contact_skirt_mesh(24, 1, [0.3; 3], [0.8; 3]), drift_mesh(4.0, 3.0, 0.8, 2, [0.8; 3]), reed_clump(12, 3, [0.1; 3], [0.6; 3])] {
            let n = m.vertex_count() as u32;
            assert!(m.indices.iter().all(|&i| i < n) && m.indices.len() % 3 == 0);
            assert_eq!(m.normals.len(), m.positions.len());
        }
        let d = disc_mesh([0.0, 0.0], 3.0, 0.0, 16, 8.0);
        assert_eq!(d.vertex_count(), 17);
        assert!(d.normals.iter().all(|n| n[1] > 0.9), "disc faces up");
        let px = water_normal_pixels(32, 1);
        assert_eq!(px.len(), 32 * 32 * 4);
        assert_eq!(px, water_normal_pixels(32, 1));
        // edges wrap: first and last column normals are similar (tileable)
        let at = |x: usize, y: usize| px[(y * 32 + x) * 4] as i32;
        assert!((at(0, 5) - at(31, 5)).abs() < 80);
    }
    #[test]
    fn rows_mesh_orients_up_whatever_the_order() {
        let pts: Vec<([f32; 2], f32)> = (0..6).map(|i| ([0.0, i as f32 * 3.0], 4.0)).collect();
        for side in [1.0f32, -1.0] {
            let rows = bank_rows(&pts, side, &[0.0, 1.0, 2.0], &|p, e, s| RowVertex { p: [p[0], e * 0.1, p[1]], uv: [e, s], c: [1.0; 4] });
            let m = rows_mesh(&rows);
            assert_eq!(m.vertex_count(), 18);
            assert!(m.normals.iter().all(|n| n[1] > 0.0), "side {side}");
        }
        let hm = height_mesh([0.0, 0.0], 1.0, 5, 4, 5.0, &|x, _| (x * 0.1, [1.0; 4]));
        assert_eq!(hm.vertex_count(), 20);
        assert!(hm.normals.iter().all(|n| n[1] > 0.0));
        let mut a = disc_mesh([0.0; 2], 1.0, 0.0, 8, 1.0);
        let b = a.clone();
        a.append(&b);
        assert_eq!(a.vertex_count(), 18);
        assert!(a.indices.iter().all(|&i| (i as usize) < 18));
    }
    #[test]
    fn bank_profile_monotone_and_carve() {
        let b = BankProfile { surface_y: -0.75, inner: 0.25, width: 1.9 };
        assert!((b.height(-5.0) + 0.75).abs() < 1e-5 && b.height(2.0).abs() < 1e-5);
        let (mut last, mut e) = (b.height(-2.0), -2.0f32);
        while e < 4.0 { let v = b.height(e); assert!(v >= last - 1e-6 && v <= 1e-6 && v >= -0.75 - 1e-6); last = v; e += 0.05; }
        assert!(b.height(0.0) < -0.5);
        assert_eq!(carve_bank(b, 3.0, 4.0, 20.0, 0.9, 4.7, 71), 0.0);
        assert!(carve_bank(b, 10.0, 10.0, -1.0, 0.9, 4.7, 71) < -0.5);
        assert_eq!(rim_displace(1.0, 2.0, 0.0, 0.9, 7), 0.0, "waterline pinned");
        assert!(under_offset(0.0, 0.3, 1.9, 3.1) > 0.29 && under_offset(4.0, 0.3, 1.9, 3.1) == 0.0);
    }
    #[test]
    fn heat_scorch_ember() {
        assert!(heat_falloff(0.0, 7.0) > 0.99 && heat_falloff(7.0, 7.0) < 0.01 && heat_falloff(2.0, 7.0) > heat_falloff(4.0, 7.0));
        let dark = [0.2, 0.16, 0.145];
        assert!(scorch_tint(0.0, 1.0, 10.0, dark)[0] < 0.3 && (scorch_tint(10.0, 1.0, 10.0, dark)[0] - 1.0).abs() < 1e-5);
        assert!(ember_colour(1.0)[0] > ember_colour(0.0)[0] && ember_colour(1.0)[1] > ember_colour(0.5)[1]);
    }
    #[test]
    fn edge_field_matches_exact_distance() {
        let srcs = [EdgeSrc::Seg { a: [-20.0, 0.0], b: [20.0, 0.0], ra: 4.0, rb: 6.0 }, EdgeSrc::Disc { c: [0.0, 30.0], r: 5.0 }];
        let f = EdgeField::build([-40.0, -40.0], [60.0, 60.0], 0.5, 12.0, &srcs);
        for p in [[0.0, 3.0], [5.0, 8.0], [0.0, 26.0], [1.0, 0.2], [30.0, 30.0]] {
            let exact = srcs.iter().map(|s| s.edge(p)).fold(12.0f32, f32::min);
            assert!((f.at(p) - exact).abs() < 0.35, "{p:?}: {} vs {exact}", f.at(p));
        }
        assert!(f.at([0.0, 0.0]) < 0.0 && f.at([-39.0, 50.0]) >= 11.0);
        assert_eq!(f.at([900.0, 0.0]), 12.0);
    }
    #[test]
    fn periphery_relief_flat_inside_tall_outside() {
        let r = PeripheryRelief { half: 130.0, ramp_in: 18.0, fade: (26.0, 40.0), mound_base: 1.5, mound_amp: 8.0,
            landmark: [0.0, -280.0], landmark_r: 150.0, small_amp: 0.07, seed: 9 };
        let mut mx = 0.0f32;
        for i in 0..400 { mx = mx.max(r.height((i as f32 * 0.7).sin() * 120.0, (i as f32 * 1.3).cos() * 120.0).abs()); }
        assert!(mx < 0.12, "walkable zone must stay flat: {mx}");
        let out = (0..80).map(|i| r.height(160.0 + i as f32 * 0.3, 40.0 + i as f32)).fold(0.0f32, f32::max);
        assert!(out > 1.0, "{out}");
        assert!(r.height(0.0, -170.0).abs() < 0.12, "mound must not clip the landmark foot");
    }
}
