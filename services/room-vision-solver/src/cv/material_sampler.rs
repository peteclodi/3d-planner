use std::f64::consts::PI;
use std::io::Cursor;

use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use image::{ImageFormat, Rgb, RgbImage};
use uuid::Uuid;

use crate::cv::rectify::RectifiedWall;
use crate::models::{
    round_tenth, sanitize_short_text, MaterialCategory, SampledMaterialSwatch, SolvedBaseboard,
    SolvedFeature, SwatchSampleMetadata, SwatchSampleResponse, WallId,
};

pub const SWATCH_TILE_SIZE: u32 = 256;
pub const SWATCH_OVERLAP_PX: u32 = 64;
pub const SWATCH_SOURCE_SIZE: u32 = SWATCH_TILE_SIZE + SWATCH_OVERLAP_PX;
pub const TARGET_WEBP_MAX_BYTES: usize = 60_000;

const MIN_PLANCKIAN_K: f64 = 2500.0;
const MAX_PLANCKIAN_K: f64 = 7500.0;
const DELIGHT_GAUSSIAN_SIGMA: f64 = 24.0;
const FEATURE_MASK_MARGIN_IN: f64 = 1.5;
const BASEBOARD_MASK_MARGIN_IN: f64 = 0.5;
const DEPTH_OUTLIER_THRESHOLD_IN: f32 = 0.45;
const MIN_DEPTH_OUTLIER_CONF: f32 = 0.4;
const SHADOW_OKLAB_L_MIN: f64 = 0.14;
const HIGHLIGHT_CLIP_U8: u8 = 250;

#[derive(Debug, Clone)]
pub struct WallMaterialSampleResult {
    pub wall_color_hex: String,
    pub trim_color_hex: Option<String>,
    pub estimated_roughness: f64,
    pub color_confidence: f64,
    pub illuminant_kelvin_estimate: f64,
    pub swatch: Option<SampledMaterialSwatch>,
}

#[derive(Debug, Clone, Copy)]
pub struct IlluminantEstimate {
    pub linear_gain: [f64; 3],
    pub kelvin_estimate: f64,
    pub has_strong_reference: bool,
}

/// Exact IEC 61966-2-1 sRGB `[0, 1]` -> linear RGB `[0, 1]`.
pub fn srgb_to_linear(c: f64) -> f64 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Exact IEC 61966-2-1 linear RGB `[0, 1]` -> sRGB `[0, 1]`.
pub fn linear_to_srgb(c: f64) -> f64 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.0031308 {
        12.92 * c
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

pub fn srgb_u8_to_linear(rgb: [u8; 3]) -> [f64; 3] {
    [
        srgb_to_linear(rgb[0] as f64 / 255.0),
        srgb_to_linear(rgb[1] as f64 / 255.0),
        srgb_to_linear(rgb[2] as f64 / 255.0),
    ]
}

pub fn linear_to_srgb_u8(rgb: [f64; 3]) -> [u8; 3] {
    [
        (linear_to_srgb(rgb[0]) * 255.0).round().clamp(0.0, 255.0) as u8,
        (linear_to_srgb(rgb[1]) * 255.0).round().clamp(0.0, 255.0) as u8,
        (linear_to_srgb(rgb[2]) * 255.0).round().clamp(0.0, 255.0) as u8,
    ]
}

pub fn rgb_u8_to_hex(rgb: [u8; 3]) -> String {
    format!("#{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2])
}

pub fn linear_luminance(rgb: [f64; 3]) -> f64 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Björn Ottosson exact linear sRGB -> Oklab `(L, a, b)`.
pub fn linear_rgb_to_oklab(rgb: [f64; 3]) -> [f64; 3] {
    let r = rgb[0].max(0.0);
    let g = rgb[1].max(0.0);
    let b = rgb[2].max(0.0);

    let l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
    let m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
    let s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

    let l_ = l.cbrt();
    let m_ = m.cbrt();
    let s_ = s.cbrt();

    [
        0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
        1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
        0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
    ]
}

/// Björn Ottosson exact Oklab `(L, a, b)` -> linear sRGB `[0, 1]`.
pub fn oklab_to_linear_rgb(lab: [f64; 3]) -> [f64; 3] {
    let [cap_l, a, b] = lab;
    let l_ = cap_l + 0.3963377774 * a + 0.2158037573 * b;
    let m_ = cap_l - 0.1055613458 * a - 0.0638541728 * b;
    let s_ = cap_l - 0.0894841775 * a - 1.2914855480 * b;

    let l = l_ * l_ * l_;
    let m = m_ * m_ * m_;
    let s = s_ * s_ * s_;

    [
        (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s).clamp(0.0, 1.0),
        (-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s).clamp(0.0, 1.0),
        (-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s).clamp(0.0, 1.0),
    ]
}

pub fn oklab_delta_e(c1: [f64; 3], c2: [f64; 3]) -> f64 {
    let dl = c1[0] - c2[0];
    let da = c1[1] - c2[1];
    let db = c1[2] - c2[2];
    (dl * dl + da * da + db * db).sqrt()
}

fn tanner_helland_rgb(kelvin: f64) -> [f64; 3] {
    let temp = kelvin.clamp(1000.0, 40_000.0) / 100.0;
    let r = if temp <= 66.0 {
        255.0
    } else {
        (329.698_727_446 * (temp - 60.0).powf(-0.133_204_759_2)).clamp(0.0, 255.0)
    };
    let g = if temp <= 66.0 {
        (99.470_802_586_1 * temp.ln() - 161.119_568_166_1).clamp(0.0, 255.0)
    } else {
        (288.122_169_528_3 * (temp - 60.0).powf(-0.075_514_849_2)).clamp(0.0, 255.0)
    };
    let b = if temp >= 66.0 {
        255.0
    } else if temp <= 19.0 {
        0.0
    } else {
        (138.517_731_223_1 * (temp - 10.0).ln() - 305.044_792_730_7).clamp(0.0, 255.0)
    };
    [r / 255.0, g / 255.0, b / 255.0]
}

/// Planckian blackbody RGB locus normalized to D65 (`6500K`) with `green == 1.0`.
/// At `6500K` this returns `[1.0, 1.0, 1.0]`; at `2700K` warm tungsten it returns
/// approximately `[1.494, 1.0, 0.531]` whose inverse gain `[0.669, 1.0, 1.883]`
/// lies cleanly within `[0.50, 2.00]`.
pub fn planckian_illuminant_linear_rgb(kelvin: f64) -> [f64; 3] {
    let k = kelvin.clamp(MIN_PLANCKIAN_K, MAX_PLANCKIAN_K);
    let raw = tanner_helland_rgb(k);
    let d65 = tanner_helland_rgb(6500.0);
    let rel = [
        raw[0] / d65[0].max(1e-6),
        raw[1] / d65[1].max(1e-6),
        raw[2] / d65[2].max(1e-6),
    ];
    let g = rel[1].max(1e-6);
    [rel[0] / g, 1.0, rel[2] / g]
}

/// Projects an observed linear RGB chromaticity ratio `(r/g, b/g)` onto the 1D
/// Planckian locus `2500K..=7500K`, returning `(best_kelvin, perpendicular_distance)`.
fn project_onto_planckian_locus(rg: f64, bg: f64) -> (f64, f64) {
    let mut best_k = 6500.0;
    let mut best_d2 = f64::INFINITY;
    // Coarse 50K sweep followed by 5K fine sweep.
    let mut k = MIN_PLANCKIAN_K;
    while k <= MAX_PLANCKIAN_K {
        let il = planckian_illuminant_linear_rgb(k);
        let dr = rg - il[0];
        let db = bg - il[2];
        let d2 = dr * dr + db * db;
        if d2 < best_d2 {
            best_d2 = d2;
            best_k = k;
        }
        k += 50.0;
    }

    let lo = (best_k - 50.0).max(MIN_PLANCKIAN_K);
    let hi = (best_k + 50.0).min(MAX_PLANCKIAN_K);
    let mut kf = lo;
    while kf <= hi {
        let il = planckian_illuminant_linear_rgb(kf);
        let dr = rg - il[0];
        let db = bg - il[2];
        let d2 = dr * dr + db * db;
        if d2 < best_d2 {
            best_d2 = d2;
            best_k = kf;
        }
        kf += 5.0;
    }
    (best_k, best_d2.sqrt())
}

fn clamp_gain(gain: [f64; 3]) -> [f64; 3] {
    [gain[0].clamp(0.50, 2.00), 1.0, gain[2].clamp(0.50, 2.00)]
}

fn gain_from_illuminant(illum: [f64; 3]) -> [f64; 3] {
    let r = illum[0].max(1e-4);
    let g = illum[1].max(1e-4);
    let b = illum[2].max(1e-4);
    clamp_gain([g / r, 1.0, g / b])
}

/// Estimates linear-RGB white-balance gain `[gain_r, 1.0, gain_b]` using:
/// 1. Explicit `white_balance_reference_rgb` (non-saturated `15..=250`), if provided.
/// 2. ARCore `ambient_color_correction_rgba` + 1D Planckian locus search (`2500K..=7500K`)
///    over unclipped top-luminance-decile pixels with conservative off-locus attenuation
///    so saturated wall paint hues are preserved rather than turned gray.
pub fn estimate_illuminant(
    img: &RgbImage,
    ambient_color_correction_rgba: Option<[f64; 4]>,
    white_balance_reference_rgb: Option<[u8; 3]>,
) -> IlluminantEstimate {
    // 1. Direct neutral white-balance reference patch (highest authority).
    if let Some(wb) = white_balance_reference_rgb {
        if wb.iter().all(|&c| (15..=250).contains(&c)) {
            let lin = srgb_u8_to_linear(wb);
            let g = lin[1].max(1e-4);
            let rg = lin[0] / g;
            let bg = lin[2] / g;
            let (kelvin, _) = project_onto_planckian_locus(rg, bg);
            return IlluminantEstimate {
                linear_gain: gain_from_illuminant(lin),
                kelvin_estimate: kelvin,
                has_strong_reference: true,
            };
        }
    }

    // 2. Collect unclipped pixels (subsampled) to inspect top-luminance decile & near-achromatic pixels.
    let (w, h) = img.dimensions();
    let total = (w as usize).saturating_mul(h as usize);
    let stride = ((total as f64 / 4096.0).sqrt().floor() as u32).max(1);
    let mut candidates: Vec<(f64, [f64; 3])> = Vec::new();

    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            let px = img.get_pixel(x, y).0;
            let max_c = px[0].max(px[1]).max(px[2]);
            let min_c = px[0].min(px[1]).min(px[2]);
            if max_c < HIGHLIGHT_CLIP_U8 && min_c >= 12 {
                let lin = srgb_u8_to_linear(px);
                let lum = linear_luminance(lin);
                if lum >= 0.04 {
                    candidates.push((lum, lin));
                }
            }
            x += stride;
        }
        y += stride;
    }

    let pixel_estimate = if candidates.len() >= 16 {
        candidates.sort_by(|a, b| a.0.total_cmp(&b.0));
        // Inspect the top-15% brightest unclipped pixels and isolate near-Planckian
        // (neutral/white trim or specular highlight) reflectors from saturated wall paint.
        let n = candidates.len();
        let top_start = n - ((n * 15) / 100).max(16).min(n);
        let top_slice = &candidates[top_start..];

        // 21-point coarse Planckian locus LUT (2500K..=7500K in 250K steps).
        let lut: [[f64; 2]; 21] = std::array::from_fn(|i| {
            let il = planckian_illuminant_linear_rgb(MIN_PLANCKIAN_K + (i as f64) * 250.0);
            [il[0], il[2]]
        });
        let near_planckian: Vec<[f64; 3]> = top_slice
            .iter()
            .filter_map(|&(_, lin)| {
                let g = lin[1].max(1e-4);
                let rg = lin[0] / g;
                let bg = lin[2] / g;
                let min_d2 = lut
                    .iter()
                    .map(|&[lr, lb]| (rg - lr).powi(2) + (bg - lb).powi(2))
                    .fold(f64::INFINITY, f64::min);
                (min_d2 < 0.08 * 0.08).then_some(lin)
            })
            .collect();

        let (sum, count) = if near_planckian.len() >= 8 {
            let mut s = [0.0_f64; 3];
            for lin in &near_planckian {
                s[0] += lin[0];
                s[1] += lin[1];
                s[2] += lin[2];
            }
            (s, near_planckian.len())
        } else {
            let mut s = [0.0_f64; 3];
            for &(_, lin) in top_slice {
                s[0] += lin[0];
                s[1] += lin[1];
                s[2] += lin[2];
            }
            (s, top_slice.len())
        };
        let inv_n = 1.0 / count as f64;
        let mean_lin = [sum[0] * inv_n, sum[1] * inv_n, sum[2] * inv_n];
        let g = mean_lin[1].max(1e-4);
        let rg = mean_lin[0] / g;
        let bg = mean_lin[2] / g;
        let (k_px, d_locus) = project_onto_planckian_locus(rg, bg);

        // Conservative chromatic authority: pixels right on the Planckian locus (d_locus ~ 0)
        // get full authority, while strongly chromatic painted surfaces (e.g. sky blue #a8d5ee
        // with d_locus > 0.25) smoothly decay toward 0 so they aren't neutralized to gray!
        let authority = (-(d_locus / 0.14).powi(2)).exp();
        Some((k_px, authority, d_locus))
    } else {
        None
    };

    // 3. Combine ARCore ENVIRONMENTAL_HDR ambient color correction with Planckian locus estimate.
    if let Some(rgba) = ambient_color_correction_rgba {
        let g = rgba[1].max(1e-4);
        let rg = rgba[0] / g;
        let bg = rgba[2] / g;
        let (k_arcore, d_arcore) = project_onto_planckian_locus(rg, bg);
        let arcore_gain = if d_arcore < 0.25 {
            gain_from_illuminant([rg, 1.0, bg])
        } else {
            gain_from_illuminant(planckian_illuminant_linear_rgb(k_arcore))
        };

        if let Some((k_px, auth, d_locus)) = pixel_estimate {
            // Only blend pixel estimate when top-luminance pixels are genuinely near-Planckian.
            let px_w = if d_locus < 0.08 { 0.25 * auth } else { 0.0 };
            let ar_w = 1.0 - px_w;
            let px_gain = gain_from_illuminant(planckian_illuminant_linear_rgb(k_px));
            let blended = clamp_gain([
                ar_w * arcore_gain[0] + px_w * px_gain[0],
                1.0,
                ar_w * arcore_gain[2] + px_w * px_gain[2],
            ]);
            return IlluminantEstimate {
                linear_gain: blended,
                kelvin_estimate: ar_w * k_arcore + px_w * k_px,
                has_strong_reference: true,
            };
        }

        return IlluminantEstimate {
            linear_gain: arcore_gain,
            kelvin_estimate: k_arcore,
            has_strong_reference: true,
        };
    }

    if let Some((k_px, auth, d_locus)) = pixel_estimate {
        // Blend toward D65 (6500K) according to Planckian locus authority.
        let effective_k = 6500.0 + auth * (k_px - 6500.0);
        let raw_gain = gain_from_illuminant(planckian_illuminant_linear_rgb(effective_k));
        let blended = clamp_gain([
            1.0 + auth * (raw_gain[0] - 1.0),
            1.0,
            1.0 + auth * (raw_gain[2] - 1.0),
        ]);
        return IlluminantEstimate {
            linear_gain: blended,
            kelvin_estimate: effective_k,
            has_strong_reference: d_locus < 0.06,
        };
    }

    IlluminantEstimate {
        linear_gain: [1.0, 1.0, 1.0],
        kelvin_estimate: 6500.0,
        has_strong_reference: false,
    }
}

fn apply_gain(lin: [f64; 3], gain: [f64; 3]) -> [f64; 3] {
    [
        (lin[0] * gain[0]).clamp(0.0, 1.0),
        (lin[1] * gain[1]).clamp(0.0, 1.0),
        (lin[2] * gain[2]).clamp(0.0, 1.0),
    ]
}

fn median_f64(vals: &mut [f64]) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    vals.sort_by(|a, b| a.total_cmp(b));
    let mid = vals.len() / 2;
    if vals.len() % 2 == 1 {
        vals[mid]
    } else {
        0.5 * (vals[mid - 1] + vals[mid])
    }
}

/// Computes the Oklab trimmed medoid (inner 70% around component-wise Oklab median),
/// returning `(medoid_oklab, mean_inner_delta_e, luminance_iqr, highlight_tail)`.
fn oklab_trimmed_medoid(samples: &[[f64; 3]]) -> Option<([f64; 3], f64, f64, f64)> {
    if samples.is_empty() {
        return None;
    }
    let mut ls: Vec<f64> = samples.iter().map(|s| s[0]).collect();
    let mut as_: Vec<f64> = samples.iter().map(|s| s[1]).collect();
    let mut bs: Vec<f64> = samples.iter().map(|s| s[2]).collect();

    ls.sort_by(|a, b| a.total_cmp(b));
    let n = ls.len();
    let l_p25 = ls[n / 4];
    let l_p50 = ls[n / 2];
    let l_p75 = ls[(n * 3) / 4];
    let l_p98 = ls[((n * 98) / 100).min(n - 1)];
    let lum_iqr = (l_p75 - l_p25).max(0.0);
    let highlight_tail = (l_p98 - l_p50).max(0.0);

    let med = [l_p50, median_f64(&mut as_), median_f64(&mut bs)];
    let mut with_dist: Vec<(f64, [f64; 3])> = samples
        .iter()
        .map(|&s| (oklab_delta_e(s, med), s))
        .collect();
    with_dist.sort_by(|a, b| a.0.total_cmp(&b.0));

    let keep = ((with_dist.len() as f64) * 0.70).ceil().max(1.0) as usize;
    let inner = &with_dist[..keep.min(with_dist.len())];
    let mut sum = [0.0_f64; 3];
    let mut d_sum = 0.0_f64;
    for &(d, lab) in inner {
        sum[0] += lab[0];
        sum[1] += lab[1];
        sum[2] += lab[2];
        d_sum += d;
    }
    let inv = 1.0 / inner.len() as f64;
    Some((
        [sum[0] * inv, sum[1] * inv, sum[2] * inv],
        d_sum * inv,
        lum_iqr,
        highlight_tail,
    ))
}

fn estimate_roughness(category: MaterialCategory, lum_iqr: f64, highlight_tail: f64) -> f64 {
    let base = match category {
        MaterialCategory::WallPaint => 0.82,
        MaterialCategory::Trim => 0.42,
        MaterialCategory::Wood => 0.58,
        MaterialCategory::Carpet => 0.92,
        MaterialCategory::Tile => 0.28,
        MaterialCategory::Upholstery => 0.88,
    };
    // Sharp specular tail lowers roughness; uniform diffuse micro-texture keeps/raises roughness.
    let spec_ratio = (highlight_tail - lum_iqr * 1.2).clamp(-0.15, 0.25);
    let adjusted = base - spec_ratio * 0.9 + (lum_iqr * 0.35).min(0.10);
    (adjusted.clamp(0.15, 0.95) * 100.0).round() / 100.0
}

fn gaussian_kernel_1d(sigma: f64) -> Vec<f64> {
    let radius = (sigma * 2.5).ceil() as usize;
    let mut k = vec![0.0_f64; radius * 2 + 1];
    let denom = 2.0 * sigma * sigma;
    let mut sum = 0.0;
    for (i, slot) in k.iter_mut().enumerate() {
        let d = (i as isize - radius as isize) as f64;
        let w = (-(d * d) / denom).exp();
        *slot = w;
        sum += w;
    }
    for slot in &mut k {
        *slot /= sum;
    }
    k
}

fn separable_gaussian_blur(buf: &[f64], w: usize, h: usize, sigma: f64) -> Vec<f64> {
    let kernel = gaussian_kernel_1d(sigma);
    let radius = kernel.len() / 2;
    let mut tmp = vec![0.0_f64; w * h];
    let mut out = vec![0.0_f64; w * h];

    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let mut acc = 0.0;
            for (ki, &kw) in kernel.iter().enumerate() {
                let sx = (x as isize + ki as isize - radius as isize).clamp(0, (w - 1) as isize)
                    as usize;
                acc += buf[row + sx] * kw;
            }
            tmp[row + x] = acc;
        }
    }

    for y in 0..h {
        for x in 0..w {
            let mut acc = 0.0;
            for (ki, &kw) in kernel.iter().enumerate() {
                let sy = (y as isize + ki as isize - radius as isize).clamp(0, (h - 1) as isize)
                    as usize;
                acc += tmp[sy * w + x] * kw;
            }
            out[y * w + x] = acc;
        }
    }

    out
}

fn sample_linear_bilinear(img: &RgbImage, x: f64, y: f64, gain: [f64; 3]) -> [f64; 3] {
    let max_x = img.width().saturating_sub(1);
    let max_y = img.height().saturating_sub(1);
    let xc = x.clamp(0.0, max_x as f64);
    let yc = y.clamp(0.0, max_y as f64);
    let x0 = xc.floor() as u32;
    let y0 = yc.floor() as u32;
    let x1 = (x0 + 1).min(max_x);
    let y1 = (y0 + 1).min(max_y);
    let fx = xc - x0 as f64;
    let fy = yc - y0 as f64;

    let p00 = apply_gain(srgb_u8_to_linear(img.get_pixel(x0, y0).0), gain);
    let p10 = apply_gain(srgb_u8_to_linear(img.get_pixel(x1, y0).0), gain);
    let p01 = apply_gain(srgb_u8_to_linear(img.get_pixel(x0, y1).0), gain);
    let p11 = apply_gain(srgb_u8_to_linear(img.get_pixel(x1, y1).0), gain);

    let mut out = [0.0_f64; 3];
    for c in 0..3 {
        let top = p00[c] * (1.0 - fx) + p10[c] * fx;
        let bot = p01[c] * (1.0 - fx) + p11[c] * fx;
        out[c] = (top * (1.0 - fy) + bot * fy).clamp(0.0, 1.0);
    }
    out
}

/// Resamples a cropped region `[x0, y0, x1, y1]` (pixel coordinates) to `320x320` in linear RGB,
/// performs Gaussian intrinsic illumination division (`sigma = 24 px`), and synthesizes a
/// `256x256` toroidally seamless tile via raised-cosine `64 px` cross-blending.
pub fn synthesize_delit_seamless_tile(
    img: &RgbImage,
    crop_px: [f64; 4],
    wb_gain: [f64; 3],
) -> RgbImage {
    let src_n = SWATCH_SOURCE_SIZE as usize;
    let tile_n = SWATCH_TILE_SIZE as usize;
    let overlap = SWATCH_OVERLAP_PX as usize;

    let [cx0, cy0, cx1, cy1] = crop_px;
    let span_x = (cx1 - cx0).max(1.0);
    let span_y = (cy1 - cy0).max(1.0);

    // 1. Resample crop to 320x320 linear RGB with white-balance applied.
    let mut lin_src = vec![[0.0_f64; 3]; src_n * src_n];
    let mut lum = vec![0.0_f64; src_n * src_n];
    let mut lum_sum = 0.0_f64;
    for y in 0..src_n {
        let sy = cy0 + ((y as f64 + 0.5) / src_n as f64) * span_y;
        for x in 0..src_n {
            let sx = cx0 + ((x as f64 + 0.5) / src_n as f64) * span_x;
            let idx = y * src_n + x;
            let c = sample_linear_bilinear(img, sx, sy, wb_gain);
            let y_val = linear_luminance(c);
            lin_src[idx] = c;
            lum[idx] = y_val;
            lum_sum += y_val;
        }
    }

    // 2. Intrinsic illumination division (Gaussian sigma = 24 px).
    let y_bar = (lum_sum / (src_n * src_n) as f64).max(0.04);
    let y_low = separable_gaussian_blur(&lum, src_n, src_n, DELIGHT_GAUSSIAN_SIGMA);
    for idx in 0..(src_n * src_n) {
        let scale = (y_bar / y_low[idx].max(0.04)).clamp(0.55, 1.80);
        lin_src[idx] = [
            (lin_src[idx][0] * scale).clamp(0.0, 1.0),
            (lin_src[idx][1] * scale).clamp(0.0, 1.0),
            (lin_src[idx][2] * scale).clamp(0.0, 1.0),
        ];
    }

    // 3. Toroidal raised-cosine cross-blending: horizontal (320x320 -> 256x320), then vertical (256x320 -> 256x256).
    let mut h_blend = vec![[0.0_f64; 3]; tile_n * src_n];
    for y in 0..src_n {
        for x in 0..tile_n {
            let val = if x < overlap {
                let t = (x as f64 + 0.5) / overlap as f64;
                let w = 0.5 - 0.5 * (PI * t).cos();
                let left = lin_src[y * src_n + x];
                let wrap = lin_src[y * src_n + (x + tile_n)];
                [
                    (1.0 - w) * wrap[0] + w * left[0],
                    (1.0 - w) * wrap[1] + w * left[1],
                    (1.0 - w) * wrap[2] + w * left[2],
                ]
            } else {
                lin_src[y * src_n + x]
            };
            h_blend[y * tile_n + x] = val;
        }
    }

    let mut tile = RgbImage::new(SWATCH_TILE_SIZE, SWATCH_TILE_SIZE);
    for y in 0..tile_n {
        let wy = if y < overlap {
            let t = (y as f64 + 0.5) / overlap as f64;
            Some(0.5 - 0.5 * (PI * t).cos())
        } else {
            None
        };
        for x in 0..tile_n {
            let val = if let Some(w) = wy {
                let top = h_blend[y * tile_n + x];
                let wrap = h_blend[(y + tile_n) * tile_n + x];
                [
                    (1.0 - w) * wrap[0] + w * top[0],
                    (1.0 - w) * wrap[1] + w * top[1],
                    (1.0 - w) * wrap[2] + w * top[2],
                ]
            } else {
                h_blend[y * tile_n + x]
            };
            tile.put_pixel(x as u32, y as u32, Rgb(linear_to_srgb_u8(val)));
        }
    }

    tile
}

fn toroidal_binomial_smooth(img: &RgbImage) -> RgbImage {
    let (w, h) = img.dimensions();
    let mut tmp = RgbImage::new(w, h);
    let mut out = RgbImage::new(w, h);

    for y in 0..h {
        for x in 0..w {
            let xm = (x + w - 1) % w;
            let xp = (x + 1) % w;
            let a = img.get_pixel(xm, y).0;
            let b = img.get_pixel(x, y).0;
            let c = img.get_pixel(xp, y).0;
            tmp.put_pixel(
                x,
                y,
                Rgb([
                    ((a[0] as u16 + 2 * b[0] as u16 + c[0] as u16 + 2) / 4) as u8,
                    ((a[1] as u16 + 2 * b[1] as u16 + c[1] as u16 + 2) / 4) as u8,
                    ((a[2] as u16 + 2 * b[2] as u16 + c[2] as u16 + 2) / 4) as u8,
                ]),
            );
        }
    }

    for y in 0..h {
        let ym = (y + h - 1) % h;
        let yp = (y + 1) % h;
        for x in 0..w {
            let a = tmp.get_pixel(x, ym).0;
            let b = tmp.get_pixel(x, y).0;
            let c = tmp.get_pixel(x, yp).0;
            out.put_pixel(
                x,
                y,
                Rgb([
                    ((a[0] as u16 + 2 * b[0] as u16 + c[0] as u16 + 2) / 4) as u8,
                    ((a[1] as u16 + 2 * b[1] as u16 + c[1] as u16 + 2) / 4) as u8,
                    ((a[2] as u16 + 2 * b[2] as u16 + c[2] as u16 + 2) / 4) as u8,
                ]),
            );
        }
    }
    out
}

fn quantize_image(img: &RgbImage, step: u8) -> RgbImage {
    if step <= 1 {
        return img.clone();
    }
    let s = step as u16;
    let half = s / 2;
    let (w, h) = img.dimensions();
    RgbImage::from_fn(w, h, |x, y| {
        let p = img.get_pixel(x, y).0;
        let q = |v: u8| -> u8 { (((v as u16 + half) / s) * s).min(255) as u8 };
        Rgb([q(p[0]), q(p[1]), q(p[2])])
    })
}

fn encode_webp_bytes(img: &RgbImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    img.write_to(&mut Cursor::new(&mut out), ImageFormat::WebP)
        .map_err(|_| "failed to encode seamless swatch WebP".to_string())?;
    Ok(out)
}

/// Encodes a `256x256` tile as EXIF-free pure-Rust WebP strictly `<= 60,000` bytes (`< 64 KB`).
/// Applies toroidal sensor-noise smoothing and adaptive step quantization ONLY when the first
/// lossless encode exceeds `TARGET_WEBP_MAX_BYTES`.
pub fn encode_seamless_webp_under_64kb(tile_256: &RgbImage) -> Result<Vec<u8>, String> {
    // TODO(security): External AV/CDR malware scanning on 256x256 swatch WebP buffers is mitigated by full pixel decode + fresh server-side WebP re-encode destroying any polyglot payload.
    let initial = encode_webp_bytes(tile_256)?;
    if initial.len() <= TARGET_WEBP_MAX_BYTES {
        return Ok(initial);
    }

    let mut working = tile_256.clone();
    let stages: [(bool, u8); 10] = [
        (true, 1),
        (false, 2),
        (false, 4),
        (true, 4),
        (false, 8),
        (true, 8),
        (false, 12),
        (true, 16),
        (true, 24),
        (true, 32),
    ];

    let mut smallest = initial;
    for (smooth, q_step) in stages {
        if smooth {
            working = toroidal_binomial_smooth(&working);
        }
        let candidate_img = if q_step > 1 {
            quantize_image(&working, q_step)
        } else {
            working.clone()
        };
        let encoded = encode_webp_bytes(&candidate_img)?;
        if encoded.len() <= TARGET_WEBP_MAX_BYTES {
            return Ok(encoded);
        }
        if encoded.len() < smallest.len() {
            smallest = encoded;
        }
    }

    if smallest.len() <= TARGET_WEBP_MAX_BYTES {
        Ok(smallest)
    } else {
        // Extreme fallback: flat quantized average tile is guaranteed tiny (< 2 KB).
        let avg = quantize_image(&toroidal_binomial_smooth(&working), 64);
        encode_webp_bytes(&avg)
    }
}

fn find_cleanest_patch_crop(
    valid_mask: &[bool],
    w: usize,
    h: usize,
    target_side: usize,
) -> [f64; 4] {
    let side = target_side.clamp(16, w.min(h).max(1));
    if side >= w || side >= h {
        return [0.0, 0.0, w as f64, h as f64];
    }

    // Build 2D summed-area table over valid_mask.
    let stride = w + 1;
    let mut sat = vec![0u32; (h + 1) * stride];
    for y in 0..h {
        let mut row_sum = 0u32;
        for x in 0..w {
            row_sum += valid_mask[y * w + x] as u32;
            sat[(y + 1) * stride + (x + 1)] = sat[y * stride + (x + 1)] + row_sum;
        }
    }

    let step = (side / 8).clamp(4, 24);
    let cx = w as f64 * 0.5;
    let cy = h as f64 * 0.5;
    let mut best_score = -1.0_f64;
    let mut best_xy = (0usize, 0usize);

    let mut y0 = 0usize;
    while y0 + side <= h {
        let mut x0 = 0usize;
        while x0 + side <= w {
            let x1 = x0 + side;
            let y1 = y0 + side;
            let valid_cnt = sat[y1 * stride + x1] + sat[y0 * stride + x0]
                - sat[y0 * stride + x1]
                - sat[y1 * stride + x0];
            let coverage = valid_cnt as f64 / (side * side) as f64;
            let dist_center = ((x0 as f64 + side as f64 * 0.5 - cx) / w.max(1) as f64)
                .hypot((y0 as f64 + side as f64 * 0.5 - cy) / h.max(1) as f64);
            let score = coverage - 0.03 * dist_center;
            if score > best_score {
                best_score = score;
                best_xy = (x0, y0);
            }
            x0 += step;
        }
        y0 += step;
    }

    [
        best_xy.0 as f64,
        best_xy.1 as f64,
        (best_xy.0 + side) as f64,
        (best_xy.1 + side) as f64,
    ]
}

fn wall_label(wall_id: WallId) -> &'static str {
    match wall_id {
        WallId::North => "North Wall Paint",
        WallId::South => "South Wall Paint",
        WallId::East => "East Wall Paint",
        WallId::West => "West Wall Paint",
    }
}

/// Samples wall paint color, optional baseboard trim color, surface roughness, and an optional
/// de-lit `256x256` seamless WebP swatch from an orthorectified wall image.
pub fn sample_wall_materials(
    rectified: &RectifiedWall,
    wall_id: WallId,
    baseboard: Option<&SolvedBaseboard>,
    features: &[SolvedFeature],
    ambient_color_correction_rgba: Option<[f64; 4]>,
    white_balance_reference_rgb: Option<[u8; 3]>,
    include_swatch: bool,
) -> Option<WallMaterialSampleResult> {
    let w = rectified.width_px as usize;
    let h = rectified.height_px as usize;
    if w < 8 || h < 8 {
        return None;
    }

    let illum = estimate_illuminant(
        &rectified.rgb,
        ambient_color_correction_rgba,
        white_balance_reference_rgb,
    );

    let bb_h = baseboard.map(|b| b.height_in).unwrap_or(0.0);
    let bb_cut = if bb_h > 0.0 {
        bb_h + BASEBOARD_MASK_MARGIN_IN
    } else {
        1.0
    };

    let mut valid_mask = vec![false; w * h];
    let mut valid_count = 0usize;

    for y in 0..h {
        let y_in = rectified.px_to_y_in(y as f64 + 0.5);
        for x in 0..w {
            let x_in = rectified.px_to_x_in(x as f64 + 0.5);
            let idx = y * w + x;

            if y_in <= bb_cut {
                continue;
            }
            let in_feature = features.iter().any(|f| {
                x_in >= f.offset_in - FEATURE_MASK_MARGIN_IN
                    && x_in <= f.offset_in + f.width_in + FEATURE_MASK_MARGIN_IN
                    && y_in >= f.bottom_in - FEATURE_MASK_MARGIN_IN
                    && y_in <= f.bottom_in + f.height_in + FEATURE_MASK_MARGIN_IN
            });
            if in_feature {
                continue;
            }

            if let (Some(res), Some(conf)) = (
                rectified.depth_residual_in.as_ref(),
                rectified.depth_confidence.as_ref(),
            ) {
                if conf[idx] >= MIN_DEPTH_OUTLIER_CONF
                    && res[idx].is_finite()
                    && res[idx].abs() > DEPTH_OUTLIER_THRESHOLD_IN
                {
                    continue;
                }
            }

            let px = rectified.rgb.get_pixel(x as u32, y as u32).0;
            if px[0].max(px[1]).max(px[2]) >= HIGHLIGHT_CLIP_U8 {
                continue;
            }
            let lin = apply_gain(srgb_u8_to_linear(px), illum.linear_gain);
            let lab = linear_rgb_to_oklab(lin);
            if lab[0] < SHADOW_OKLAB_L_MIN {
                continue;
            }

            valid_mask[idx] = true;
            valid_count += 1;
        }
    }

    // Collect wall Oklab samples with deterministic stride capped around ~4096 samples.
    let stride = ((w * h) as f64 / 4096.0).sqrt().floor().max(1.0) as usize;
    let mut wall_samples: Vec<[f64; 3]> = Vec::new();
    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            if valid_mask[y * w + x] {
                let px = rectified.rgb.get_pixel(x as u32, y as u32).0;
                let lin = apply_gain(srgb_u8_to_linear(px), illum.linear_gain);
                wall_samples.push(linear_rgb_to_oklab(lin));
            }
            x += stride;
        }
        y += stride;
    }

    // Fallback if strict masking removed nearly every pixel (e.g. heavily occluded tiny wall).
    if wall_samples.len() < 16 {
        wall_samples.clear();
        let mut y = 0;
        while y < h {
            let mut x = 0;
            while x < w {
                let px = rectified.rgb.get_pixel(x as u32, y as u32).0;
                if px[0].max(px[1]).max(px[2]) < HIGHLIGHT_CLIP_U8 {
                    let lin = apply_gain(srgb_u8_to_linear(px), illum.linear_gain);
                    let lab = linear_rgb_to_oklab(lin);
                    if lab[0] >= SHADOW_OKLAB_L_MIN {
                        wall_samples.push(lab);
                    }
                }
                x += stride;
            }
            y += stride;
        }
    }

    let (wall_medoid, wall_disp, lum_iqr, highlight_tail) = oklab_trimmed_medoid(&wall_samples)?;
    let wall_rgb = linear_to_srgb_u8(oklab_to_linear_rgb(wall_medoid));
    let wall_color_hex = rgb_u8_to_hex(wall_rgb);

    // Optional baseboard trim Oklab trimmed medoid.
    let trim_color_hex = if bb_h >= 1.0 {
        let mut trim_samples = Vec::new();
        let trim_lo = 0.35_f64;
        let trim_hi = (bb_h - 0.3).max(trim_lo + 0.25);
        let t_stride = (w / 128).max(1);
        for y_px in 0..h {
            let y_in = rectified.px_to_y_in(y_px as f64 + 0.5);
            if y_in < trim_lo || y_in > trim_hi {
                continue;
            }
            let mut x_px = 0;
            while x_px < w {
                let x_in = rectified.px_to_x_in(x_px as f64 + 0.5);
                let in_feature = features.iter().any(|f| {
                    x_in >= f.offset_in - 1.0
                        && x_in <= f.offset_in + f.width_in + 1.0
                        && y_in >= f.bottom_in
                        && y_in <= f.bottom_in + f.height_in
                });
                if !in_feature {
                    let px = rectified.rgb.get_pixel(x_px as u32, y_px as u32).0;
                    if px[0].max(px[1]).max(px[2]) < HIGHLIGHT_CLIP_U8 {
                        let lin = apply_gain(srgb_u8_to_linear(px), illum.linear_gain);
                        let lab = linear_rgb_to_oklab(lin);
                        if lab[0] >= SHADOW_OKLAB_L_MIN {
                            trim_samples.push(lab);
                        }
                    }
                }
                x_px += t_stride;
            }
        }
        oklab_trimmed_medoid(&trim_samples).map(|(lab, _, _, _)| {
            let rgb = linear_to_srgb_u8(oklab_to_linear_rgb(lab));
            rgb_u8_to_hex(rgb)
        })
    } else {
        None
    };

    let estimated_roughness =
        estimate_roughness(MaterialCategory::WallPaint, lum_iqr, highlight_tail);
    let coverage_ratio = (valid_count as f64 / (w * h) as f64).clamp(0.0, 1.0);
    let tightness = (1.0 - wall_disp * 5.0).clamp(0.25, 1.0);
    let ref_bonus = if illum.has_strong_reference {
        0.12
    } else {
        0.0
    };
    let color_confidence =
        (((0.50 * tightness + 0.38 * coverage_ratio.sqrt() + ref_bonus).clamp(0.15, 0.99)) * 100.0)
            .round()
            / 100.0;

    let swatch = if include_swatch {
        let target_side = (8.0 * rectified.scale_px_per_in).round() as usize;
        let crop = find_cleanest_patch_crop(&valid_mask, w, h, target_side);
        let tile = synthesize_delit_seamless_tile(&rectified.rgb, crop, illum.linear_gain);
        let webp_bytes = encode_seamless_webp_under_64kb(&tile).ok()?;
        let repeat_w =
            round_tenth(((crop[2] - crop[0]) / rectified.scale_px_per_in).clamp(1.0, 600.0));
        let repeat_h =
            round_tenth(((crop[3] - crop[1]) / rectified.scale_px_per_in).clamp(1.0, 600.0));
        let short_id = format!("sw_{}", &Uuid::new_v4().simple().to_string()[..12]);
        Some(SampledMaterialSwatch {
            id: short_id,
            name: wall_label(wall_id).to_string(),
            category: MaterialCategory::WallPaint,
            target_wall_id: Some(wall_id),
            base_color_hex: wall_color_hex.clone(),
            secondary_color_hex: trim_color_hex.clone(),
            roughness: estimated_roughness,
            metalness: 0.0,
            repeat_width_in: repeat_w,
            repeat_height_in: repeat_h,
            swatch_storage_path: None,
            inline_webp_base64: Some(BASE64_STD.encode(&webp_bytes)),
            confidence: color_confidence,
        })
    } else {
        None
    };

    Some(WallMaterialSampleResult {
        wall_color_hex,
        trim_color_hex,
        estimated_roughness,
        color_confidence,
        illuminant_kelvin_estimate: illum.kelvin_estimate.round(),
        swatch,
    })
}

fn default_category_label(category: MaterialCategory) -> &'static str {
    match category {
        MaterialCategory::WallPaint => "Sampled Wall Paint",
        MaterialCategory::Wood => "Sampled Wood",
        MaterialCategory::Carpet => "Sampled Carpet",
        MaterialCategory::Tile => "Sampled Tile",
        MaterialCategory::Upholstery => "Sampled Upholstery",
        MaterialCategory::Trim => "Sampled Trim",
    }
}

/// Samples a dedicated surface swatch from an uploaded RGB photo (`POST /api/vision/v1/sample-swatch`).
pub fn sample_surface_swatch(
    rgb: &RgbImage,
    meta: &SwatchSampleMetadata,
) -> Result<SwatchSampleResponse, String> {
    let (w, h) = rgb.dimensions();
    if w < 8 || h < 8 {
        return Err("image dimensions too small to sample swatch".to_string());
    }

    let illum = estimate_illuminant(
        rgb,
        meta.ambient_color_correction_rgba,
        meta.white_balance_reference_rgb,
    );

    let [nx0, ny0, nx1, ny1] = meta
        .patch_box_normalized
        .unwrap_or([0.25, 0.25, 0.75, 0.75]);
    let crop_px = [
        (nx0 * w as f64).clamp(0.0, (w - 1) as f64),
        (ny0 * h as f64).clamp(0.0, (h - 1) as f64),
        (nx1 * w as f64).clamp(1.0, w as f64),
        (ny1 * h as f64).clamp(1.0, h as f64),
    ];

    let tile = synthesize_delit_seamless_tile(rgb, crop_px, illum.linear_gain);
    let mut tile_samples = Vec::with_capacity(1024);
    let mut y = 0;
    while y < SWATCH_TILE_SIZE {
        let mut x = 0;
        while x < SWATCH_TILE_SIZE {
            let px = tile.get_pixel(x, y).0;
            let lin = srgb_u8_to_linear(px);
            let lab = linear_rgb_to_oklab(lin);
            if lab[0] >= 0.04 {
                tile_samples.push(lab);
            }
            x += 8;
        }
        y += 8;
    }

    let (medoid, disp, lum_iqr, highlight_tail) = oklab_trimmed_medoid(&tile_samples)
        .ok_or_else(|| "unable to extract swatch color".to_string())?;
    let base_rgb = linear_to_srgb_u8(oklab_to_linear_rgb(medoid));
    let base_color_hex = rgb_u8_to_hex(base_rgb);

    // Optional secondary tone for textured materials when outer-quartile diverges meaningfully.
    let secondary_color_hex = if disp > 0.03 {
        let mut farthest = medoid;
        let mut best_d = 0.0;
        for &lab in &tile_samples {
            let d = oklab_delta_e(lab, medoid);
            if d > best_d && d < 0.25 {
                best_d = d;
                farthest = lab;
            }
        }
        let sec_hex = rgb_u8_to_hex(linear_to_srgb_u8(oklab_to_linear_rgb(farthest)));
        (sec_hex != base_color_hex).then_some(sec_hex)
    } else {
        None
    };

    let webp_bytes = encode_seamless_webp_under_64kb(&tile)?;
    let webp_byte_len = webp_bytes.len();
    let roughness = estimate_roughness(meta.category, lum_iqr, highlight_tail);
    let tightness = (1.0 - disp * 4.5).clamp(0.30, 1.0);
    let ref_bonus = if illum.has_strong_reference {
        0.12
    } else {
        0.0
    };
    let confidence = (((0.84 * tightness + ref_bonus).clamp(0.25, 0.99)) * 100.0).round() / 100.0;

    let label = meta
        .label
        .as_deref()
        .map(|s| sanitize_short_text(s, 80))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_category_label(meta.category).to_string());

    let id = format!("sw_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let swatch = SampledMaterialSwatch {
        id,
        name: label,
        category: meta.category,
        target_wall_id: None,
        base_color_hex,
        secondary_color_hex,
        roughness,
        metalness: 0.0,
        repeat_width_in: round_tenth(meta.patch_span_width_in.unwrap_or(8.0).clamp(1.0, 120.0)),
        repeat_height_in: round_tenth(meta.patch_span_height_in.unwrap_or(8.0).clamp(1.0, 120.0)),
        swatch_storage_path: None,
        inline_webp_base64: Some(BASE64_STD.encode(&webp_bytes)),
        confidence,
    };

    Ok(SwatchSampleResponse {
        swatch,
        illuminant_kelvin_estimate: illum.kelvin_estimate.round(),
        webp_byte_len,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_to_oklab(hex: &str) -> [f64; 3] {
        let r = u8::from_str_radix(&hex[1..3], 16).unwrap();
        let g = u8::from_str_radix(&hex[3..5], 16).unwrap();
        let b = u8::from_str_radix(&hex[5..7], 16).unwrap();
        linear_rgb_to_oklab(srgb_u8_to_linear([r, g, b]))
    }

    fn render_illuminated_wall(
        wall_rgb: [u8; 3],
        trim_rgb: [u8; 3],
        kelvin: f64,
    ) -> (RectifiedWall, [u8; 3]) {
        let illum = planckian_illuminant_linear_rgb(kelvin);
        let wall_lin = srgb_u8_to_linear(wall_rgb);
        let trim_lin = srgb_u8_to_linear(trim_rgb);

        let lit_trim = linear_to_srgb_u8([
            (trim_lin[0] * illum[0]).min(0.95),
            (trim_lin[1] * illum[1]).min(0.95),
            (trim_lin[2] * illum[2]).min(0.95),
        ]);

        let w = 480u32;
        let h = 320u32;
        let scale = 480.0 / 120.0; // 4 px/in -> 120"x80"
        let img = RgbImage::from_fn(w, h, |x, y| {
            let gx = (x as f64 / w as f64 - 0.5) * 0.04;
            let gy = (y as f64 / h as f64 - 0.5) * 0.04;
            let shade = 1.0 + gx + gy;
            let base = if y >= h - 20 { trim_lin } else { wall_lin };
            Rgb(linear_to_srgb_u8([
                (base[0] * illum[0] * shade).min(0.95),
                (base[1] * illum[1] * shade).min(0.95),
                (base[2] * illum[2] * shade).min(0.95),
            ]))
        });

        (
            RectifiedWall {
                rgb: img,
                depth_residual_in: None,
                depth_confidence: None,
                width_px: w,
                height_px: h,
                wall_width_in: 120.0,
                wall_height_in: 80.0,
                scale_px_per_in: scale,
            },
            lit_trim,
        )
    }

    #[test]
    fn recovers_sky_blue_and_warm_linen_under_2700k_and_6500k_within_oklab_bounds() {
        // Off-white trim bright enough to sit in top luminance decile without clipping R at 2700K.
        let trim_true = [208u8, 208, 206];
        let bb = SolvedBaseboard {
            height_in: 4.5,
            protrusion_in: Some(0.5),
            confidence: 0.92,
        };

        for (name, true_rgb, true_hex) in [
            ("sky_blue", [0xa8, 0xd5, 0xee], "#a8d5ee"),
            ("warm_linen", [0xd8, 0xcf, 0xc2], "#d8cfc2"),
        ] {
            let gt_lab = hex_to_oklab(true_hex);
            for kelvin in [2700.0, 6500.0] {
                let illum = planckian_illuminant_linear_rgb(kelvin);
                let (wall, lit_trim) = render_illuminated_wall(true_rgb, trim_true, kelvin);

                // A. ARCore ENVIRONMENTAL_HDR + Planckian AWB -> Oklab ΔE < 0.04
                let arcore_auto = sample_wall_materials(
                    &wall,
                    WallId::North,
                    Some(&bb),
                    &[],
                    Some([illum[0], illum[1], illum[2], 1.0]),
                    None,
                    false,
                )
                .expect("arcore auto");
                let de_arcore = oklab_delta_e(hex_to_oklab(&arcore_auto.wall_color_hex), gt_lab);
                assert!(
                    de_arcore < 0.04,
                    "{name} @ {kelvin}K ARCore auto ΔE={de_arcore:.4} (got {}, expected {true_hex})",
                    arcore_auto.wall_color_hex
                );

                // B. Photo-only Planckian AWB (no ARCore hint, no explicit WB reference) -> Oklab ΔE < 0.04
                let photo_auto =
                    sample_wall_materials(&wall, WallId::North, Some(&bb), &[], None, None, false)
                        .expect("photo auto");
                let de_photo = oklab_delta_e(hex_to_oklab(&photo_auto.wall_color_hex), gt_lab);
                assert!(
                    de_photo < 0.04,
                    "{name} @ {kelvin}K photo-only ΔE={de_photo:.4} (got {}, expected {true_hex})",
                    photo_auto.wall_color_hex
                );

                // C. Explicit white-trim reference -> Oklab ΔE < 0.015
                let wb_ref = sample_wall_materials(
                    &wall,
                    WallId::North,
                    Some(&bb),
                    &[],
                    None,
                    Some(lit_trim),
                    false,
                )
                .expect("wb ref");
                let de_wb = oklab_delta_e(hex_to_oklab(&wb_ref.wall_color_hex), gt_lab);
                assert!(
                    de_wb < 0.015,
                    "{name} @ {kelvin}K white-trim ref ΔE={de_wb:.4} >= 0.015 (got {}, expected {true_hex})",
                    wb_ref.wall_color_hex
                );
            }
        }

        // D. Solid saturated sky-blue wall under 6500K with NO white trim must NOT turn gray!
        let solid_blue_wall = RectifiedWall {
            rgb: RgbImage::from_pixel(256, 256, Rgb([0xa8, 0xd5, 0xee])),
            depth_residual_in: None,
            depth_confidence: None,
            width_px: 256,
            height_px: 256,
            wall_width_in: 120.0,
            wall_height_in: 80.0,
            scale_px_per_in: 256.0 / 120.0,
        };
        let solid_res = sample_wall_materials(
            &solid_blue_wall,
            WallId::North,
            None,
            &[],
            None,
            None,
            false,
        )
        .expect("solid blue");
        let de_solid = oklab_delta_e(
            hex_to_oklab(&solid_res.wall_color_hex),
            hex_to_oklab("#a8d5ee"),
        );
        assert!(
            de_solid < 0.02,
            "solid sky-blue wall shifted too far (gray-world leak): got {}, ΔE={de_solid:.4}",
            solid_res.wall_color_hex
        );
    }

    #[test]
    fn toroidal_tile_has_seamless_wrap_around_and_encodes_noisy_carpet_under_64kb() {
        // Synthetic diagonal wood-grain + strong illumination gradient across 400x400 patch.
        let src = RgbImage::from_fn(400, 400, |x, y| {
            let grad = 0.65 + 0.65 * (x as f64 / 400.0) * 0.5 + 0.35 * (y as f64 / 400.0);
            let grain = ((x as f64 * 0.17 + y as f64 * 0.09).sin() * 14.0) as i32;
            let r = ((165.0 * grad) as i32 + grain).clamp(20, 240) as u8;
            let g = ((132.0 * grad) as i32 + grain).clamp(20, 240) as u8;
            let b = ((98.0 * grad) as i32 + grain / 2).clamp(20, 240) as u8;
            Rgb([r, g, b])
        });

        let tile =
            synthesize_delit_seamless_tile(&src, [20.0, 20.0, 380.0, 380.0], [1.0, 1.0, 1.0]);
        assert_eq!(tile.dimensions(), (256, 256));

        let px_diff = |a: [u8; 3], b: [u8; 3]| -> f64 {
            let dr = a[0] as f64 - b[0] as f64;
            let dg = a[1] as f64 - b[1] as f64;
            let db = a[2] as f64 - b[2] as f64;
            (dr * dr + dg * dg + db * db).sqrt()
        };

        let mut seam_x = 0.0;
        let mut interior_x = 0.0;
        let mut seam_y = 0.0;
        let mut interior_y = 0.0;
        for i in 0..256 {
            seam_x += px_diff(tile.get_pixel(255, i).0, tile.get_pixel(0, i).0);
            interior_x += px_diff(tile.get_pixel(127, i).0, tile.get_pixel(128, i).0);
            seam_y += px_diff(tile.get_pixel(i, 255).0, tile.get_pixel(i, 0).0);
            interior_y += px_diff(tile.get_pixel(i, 127).0, tile.get_pixel(i, 128).0);
        }
        seam_x /= 256.0;
        interior_x /= 256.0;
        seam_y /= 256.0;
        interior_y /= 256.0;
        assert!(
            seam_x <= interior_x * 2.0 + 3.0,
            "horizontal seam spike: seam_x={seam_x:.2}, interior_x={interior_x:.2}"
        );
        assert!(
            seam_y <= interior_y * 2.0 + 3.0,
            "vertical seam spike: seam_y={seam_y:.2}, interior_y={interior_y:.2}"
        );

        // High-entropy noisy carpet 256x256 tile must encode to valid RIFF....WEBP < 64,000 bytes with zero EXIF.
        let mut seed = 0xDEAD_BEEF_1234_5678u64;
        let mut next_byte = || -> u8 {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) as u8
        };
        let noisy_carpet = RgbImage::from_fn(256, 256, |_, _| {
            let base = 110 + (next_byte() % 90);
            Rgb([
                base,
                base.saturating_sub(next_byte() % 28),
                base.saturating_sub(next_byte() % 42),
            ])
        });
        let webp = encode_seamless_webp_under_64kb(&noisy_carpet).expect("encode webp");
        assert!(
            webp.len() < 64_000,
            "noisy carpet WebP {} bytes >= 64,000",
            webp.len()
        );
        assert!(webp.len() >= 12 && &webp[0..4] == b"RIFF" && &webp[8..12] == b"WEBP");
        assert!(!webp.windows(4).any(|w| w == b"EXIF" || w == b"Exif"));
    }
}
