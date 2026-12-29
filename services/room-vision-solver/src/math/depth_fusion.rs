use nalgebra::{DMatrix, Vector3};
use thiserror::Error;

use crate::math::homography::point_in_quad;
use crate::models::{CameraIntrinsics, Point2D};

const MM_PER_INCH: f64 = 25.4;
const MIN_CONFIDENCE: u8 = 128;
const MIN_DEPTH_MM: u16 = 200;
const MAX_DEPTH_MM: u16 = 12_000;
const RANSAC_ITERS: usize = 240;
const TIGHT_INLIER_THRESHOLD_MM: f64 = 10.0;
const FALLBACK_INLIER_THRESHOLD_MM: f64 = 22.0;
const MIN_PLANE_POINTS: usize = 16;

#[derive(Debug, Error, Clone, PartialEq)]
pub enum DepthFusionError {
    #[error("rawDepth16 buffer size ({got} bytes) does not match {expected} bytes")]
    DepthSizeMismatch { expected: usize, got: usize },
    #[error("depthConfidence buffer size ({got} bytes) does not match {expected} bytes")]
    ConfidenceSizeMismatch { expected: usize, got: usize },
    #[error("invalid depth buffer dimensions {0}x{1}")]
    InvalidDimensions(u32, u32),
    #[error("insufficient high-confidence depth points ({0}) to fit wall plane")]
    InsufficientDepthPoints(usize),
    #[error("failed to fit a valid dominant wall plane from raw depth")]
    PlaneFitFailed,
}

#[derive(Debug, Clone)]
pub struct DepthFusionResult {
    pub depth_w: u32,
    pub depth_h: u32,
    /// Signed perpendicular offset from the drywall plane in inches.
    /// Positive = protruding toward camera (baseboard, casing trim).
    /// Negative = recessed away from camera (door, window, bookcase).
    /// `f32::NAN` marks invalid or low-confidence depth pixels.
    pub residual_in: Vec<f32>,
    /// Normalized confidence `[0.0, 1.0]` (`0.0` where invalid).
    pub confidence_norm: Vec<f32>,
    /// Unit normal oriented toward the camera (`d > 0`).
    pub plane_normal: [f64; 3],
    pub plane_d_mm: f64,
    pub depth_coverage_ratio: f64,
    pub inlier_ratio: f64,
    pub plane_rms_mm: f64,
    pub rgb_to_depth_scale: (f64, f64),
}

impl DepthFusionResult {
    /// Confidence-weighted bilinear sampling of depth residual in depth pixel coordinates.
    pub fn sample_bilinear(&self, x: f64, y: f64) -> (f32, f32) {
        if !x.is_finite() || !y.is_finite() {
            return (f32::NAN, 0.0);
        }
        let max_x = (self.depth_w as f64) - 1.0;
        let max_y = (self.depth_h as f64) - 1.0;
        if x < -0.5 || y < -0.5 || x > max_x + 0.5 || y > max_y + 0.5 {
            return (f32::NAN, 0.0);
        }
        let xc = x.clamp(0.0, max_x);
        let yc = y.clamp(0.0, max_y);
        let x0 = xc.floor() as u32;
        let y0 = yc.floor() as u32;
        let x1 = (x0 + 1).min(self.depth_w - 1);
        let y1 = (y0 + 1).min(self.depth_h - 1);
        let fx = (xc - x0 as f64) as f32;
        let fy = (yc - y0 as f64) as f32;

        let coords = [
            (x0, y0, (1.0 - fx) * (1.0 - fy)),
            (x1, y0, fx * (1.0 - fy)),
            (x0, y1, (1.0 - fx) * fy),
            (x1, y1, fx * fy),
        ];

        let mut w_sum = 0.0_f32;
        let mut val_sum = 0.0_f32;
        let mut conf_sum = 0.0_f32;
        let mut spatial_sum = 0.0_f32;
        for (px, py, sw) in coords {
            let idx = (py as usize) * (self.depth_w as usize) + (px as usize);
            let r = self.residual_in[idx];
            let c = self.confidence_norm[idx];
            if r.is_finite() && c > 0.0 {
                let w = sw * c;
                val_sum += w * r;
                w_sum += w;
                conf_sum += sw * c;
                spatial_sum += sw;
            }
        }
        if w_sum <= 1e-6 {
            (f32::NAN, 0.0)
        } else {
            (
                val_sum / w_sum,
                (conf_sum / spatial_sum.max(1e-6)).clamp(0.0, 1.0),
            )
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct DepthSample {
    pt: Vector3<f64>,
    weight: f64,
}

/// Parses 16-bit little-endian raw depth (mm) + 8-bit confidence map, back-projects `C >= 128`
/// points via scaled `CameraIntrinsics`, fits the dominant drywall plane via deterministic RANSAC
/// + weighted SVD, and computes the signed wall-plane residual `delta_z(x, y)` in inches.
#[allow(clippy::too_many_arguments)]
pub fn fuse_raw_depth(
    raw_depth_le: &[u8],
    confidence: &[u8],
    depth_w: u32,
    depth_h: u32,
    rgb_w: u32,
    rgb_h: u32,
    intrinsics: &CameraIntrinsics,
    wall_corners_rgb: &[Point2D; 4],
) -> Result<DepthFusionResult, DepthFusionError> {
    if depth_w == 0 || depth_h == 0 || rgb_w == 0 || rgb_h == 0 {
        return Err(DepthFusionError::InvalidDimensions(depth_w, depth_h));
    }

    let pixel_count = (depth_w as usize)
        .checked_mul(depth_h as usize)
        .ok_or(DepthFusionError::InvalidDimensions(depth_w, depth_h))?;
    let expected_depth_bytes = pixel_count
        .checked_mul(2)
        .ok_or(DepthFusionError::InvalidDimensions(depth_w, depth_h))?;

    if raw_depth_le.len() != expected_depth_bytes {
        return Err(DepthFusionError::DepthSizeMismatch {
            expected: expected_depth_bytes,
            got: raw_depth_le.len(),
        });
    }
    if confidence.len() != pixel_count {
        return Err(DepthFusionError::ConfidenceSizeMismatch {
            expected: pixel_count,
            got: confidence.len(),
        });
    }

    let sx = (depth_w as f64) / (rgb_w as f64);
    let sy = (depth_h as f64) / (rgb_h as f64);
    let k = intrinsics.scaled(sx, sy);

    let quad_depth: [Point2D; 4] = [
        Point2D::new(wall_corners_rgb[0].x * sx, wall_corners_rgb[0].y * sy),
        Point2D::new(wall_corners_rgb[1].x * sx, wall_corners_rgb[1].y * sy),
        Point2D::new(wall_corners_rgb[2].x * sx, wall_corners_rgb[2].y * sy),
        Point2D::new(wall_corners_rgb[3].x * sx, wall_corners_rgb[3].y * sy),
    ];

    let mut quad_samples = Vec::new();
    let mut all_samples = Vec::new();
    let mut quad_total_px = 0usize;
    let mut quad_valid_px = 0usize;

    let mut points_3d = vec![None; pixel_count];
    let mut conf_norm = vec![0.0_f32; pixel_count];

    for y in 0..depth_h {
        for x in 0..depth_w {
            let idx = (y as usize) * (depth_w as usize) + (x as usize);
            let conf = confidence[idx];
            let lo = raw_depth_le[idx * 2];
            let hi = raw_depth_le[idx * 2 + 1];
            let depth_mm = u16::from_le_bytes([lo, hi]);
            let inside = point_in_quad(Point2D::new(x as f64 + 0.5, y as f64 + 0.5), &quad_depth);
            if inside {
                quad_total_px += 1;
            }

            if conf >= MIN_CONFIDENCE && (MIN_DEPTH_MM..=MAX_DEPTH_MM).contains(&depth_mm) {
                let z = depth_mm as f64;
                let px = ((x as f64) - k.cx) * z / k.fx;
                let py = ((y as f64) - k.cy) * z / k.fy;
                let pt = Vector3::new(px, py, z);
                let weight = (conf as f64) / 255.0;
                points_3d[idx] = Some(pt);
                conf_norm[idx] = weight as f32;
                let sample = DepthSample { pt, weight };
                if inside {
                    quad_valid_px += 1;
                    quad_samples.push(sample);
                }
                all_samples.push(sample);
            }
        }
    }

    let depth_coverage_ratio = if quad_total_px > 0 {
        (quad_valid_px as f64 / quad_total_px as f64).clamp(0.0, 1.0)
    } else {
        0.0
    };

    let fit_source = if quad_samples.len() >= MIN_PLANE_POINTS {
        &quad_samples
    } else {
        &all_samples
    };

    if fit_source.len() < MIN_PLANE_POINTS {
        return Err(DepthFusionError::InsufficientDepthPoints(fit_source.len()));
    }

    // Subsample evenly for fast deterministic RANSAC while scoring on up to 4000 points.
    let stride = (fit_source.len() / 4_000).max(1);
    let ransac_pts: Vec<DepthSample> = fit_source.iter().step_by(stride).copied().collect();

    let (mut normal, mut d_mm, mut inliers) = ransac_plane(&ransac_pts, TIGHT_INLIER_THRESHOLD_MM)
        .ok_or(DepthFusionError::PlaneFitFailed)?;

    if inliers.len() < MIN_PLANE_POINTS {
        let fallback = ransac_plane(&ransac_pts, FALLBACK_INLIER_THRESHOLD_MM)
            .ok_or(DepthFusionError::PlaneFitFailed)?;
        normal = fallback.0;
        d_mm = fallback.1;
        inliers = fallback.2;
    }

    // Refine with weighted SVD using full inlier set against the RANSAC consensus plane.
    let threshold = if inliers.len() >= MIN_PLANE_POINTS {
        TIGHT_INLIER_THRESHOLD_MM
    } else {
        FALLBACK_INLIER_THRESHOLD_MM
    };
    let mut full_inliers: Vec<DepthSample> = fit_source
        .iter()
        .copied()
        .filter(|s| (normal.dot(&s.pt) + d_mm).abs() <= threshold)
        .collect();
    if full_inliers.len() < MIN_PLANE_POINTS {
        full_inliers = fit_source
            .iter()
            .copied()
            .filter(|s| (normal.dot(&s.pt) + d_mm).abs() <= FALLBACK_INLIER_THRESHOLD_MM)
            .collect();
    }
    if full_inliers.len() < 3 {
        return Err(DepthFusionError::PlaneFitFailed);
    }

    let (mut ref_n, mut ref_d) = weighted_svd_plane(&full_inliers).unwrap_or((normal, d_mm));

    // Second refinement pass strips any residual border/baseboard contamination captured
    // by a slightly tilted RANSAC hypothesis.
    let refined_inliers: Vec<DepthSample> = fit_source
        .iter()
        .copied()
        .filter(|s| (ref_n.dot(&s.pt) + ref_d).abs() <= TIGHT_INLIER_THRESHOLD_MM)
        .collect();
    if refined_inliers.len() >= MIN_PLANE_POINTS {
        if let Some((n2, d2)) = weighted_svd_plane(&refined_inliers) {
            ref_n = n2;
            ref_d = d2;
            full_inliers = refined_inliers;
        }
    }

    // Orient plane so d > 0 (normal points toward camera origin).
    // Then n.P + d > 0 for protrusions closer than drywall (baseboard, trim)
    // and n.P + d < 0 for recesses farther than drywall (door, window, bookcase).
    if ref_d < 0.0 {
        ref_n = -ref_n;
        ref_d = -ref_d;
    }

    let rms_mm = (full_inliers
        .iter()
        .map(|s| {
            let err = ref_n.dot(&s.pt) + ref_d;
            err * err
        })
        .sum::<f64>()
        / (full_inliers.len() as f64))
        .sqrt();

    let inlier_ratio = (full_inliers.len() as f64 / fit_source.len() as f64).clamp(0.0, 1.0);

    let mut residual_in = vec![f32::NAN; pixel_count];
    for (idx, maybe_pt) in points_3d.iter().enumerate() {
        if let Some(pt) = maybe_pt {
            let signed_mm = ref_n.dot(pt) + ref_d;
            residual_in[idx] = (signed_mm / MM_PER_INCH) as f32;
        }
    }

    Ok(DepthFusionResult {
        depth_w,
        depth_h,
        residual_in,
        confidence_norm: conf_norm,
        plane_normal: [ref_n.x, ref_n.y, ref_n.z],
        plane_d_mm: ref_d,
        depth_coverage_ratio,
        inlier_ratio,
        plane_rms_mm: rms_mm,
        rgb_to_depth_scale: (sx, sy),
    })
}

fn ransac_plane(
    samples: &[DepthSample],
    threshold_mm: f64,
) -> Option<(Vector3<f64>, f64, Vec<usize>)> {
    let n = samples.len();
    if n < 3 {
        return None;
    }
    let mut rng = SplitMix64(0x5EED_CAFE_2026_0001);
    let mut best_weight = -1.0_f64;
    let mut best_plane = None;

    let inv_thr_sq = 1.0 / (threshold_mm * threshold_mm);
    for _ in 0..RANSAC_ITERS {
        let i0 = (rng.next_u64() as usize) % n;
        let i1 = (rng.next_u64() as usize) % n;
        let i2 = (rng.next_u64() as usize) % n;
        if i0 == i1 || i1 == i2 || i0 == i2 {
            continue;
        }
        let p0 = samples[i0].pt;
        let p1 = samples[i1].pt;
        let p2 = samples[i2].pt;
        let v1 = p1 - p0;
        let v2 = p2 - p0;
        let cross = v1.cross(&v2);
        let area2 = cross.norm();
        // Reject tiny/degenerate triangles so candidate normals stay well-conditioned.
        if area2 < 5_000.0 {
            continue;
        }
        let normal = cross / area2;
        let d = -normal.dot(&p0);

        // MSAC scoring strongly favors the true centered drywall plane over slightly tilted fits.
        let mut score = 0.0_f64;
        for s in samples {
            let err = normal.dot(&s.pt) + d;
            let err_sq = err * err;
            if err_sq <= threshold_mm * threshold_mm {
                score += s.weight * (1.0 - err_sq * inv_thr_sq);
            }
        }
        if score > best_weight {
            best_weight = score;
            best_plane = Some((normal, d));
        }
    }

    let (normal, d) = best_plane?;
    let inliers: Vec<usize> = samples
        .iter()
        .enumerate()
        .filter_map(|(i, s)| ((normal.dot(&s.pt) + d).abs() <= threshold_mm).then_some(i))
        .collect();
    Some((normal, d, inliers))
}

fn weighted_svd_plane(samples: &[DepthSample]) -> Option<(Vector3<f64>, f64)> {
    let w_sum: f64 = samples.iter().map(|s| s.weight).sum();
    if w_sum <= 1e-9 || samples.len() < 3 {
        return None;
    }
    let mut mean = Vector3::zeros();
    for s in samples {
        mean += s.pt * s.weight;
    }
    mean /= w_sum;

    let mut mat = DMatrix::<f64>::zeros(samples.len(), 3);
    for (row, s) in samples.iter().enumerate() {
        let sw = s.weight.sqrt();
        let diff = s.pt - mean;
        mat[(row, 0)] = diff.x * sw;
        mat[(row, 1)] = diff.y * sw;
        mat[(row, 2)] = diff.z * sw;
    }

    let svd = mat.svd(false, true);
    let v_t = svd.v_t?;
    let last = v_t.row(2);
    let n = Vector3::new(last[0], last[1], last[2]);
    let norm = n.norm();
    if norm < 1e-12 || !norm.is_finite() {
        return None;
    }
    let unit_n = n / norm;
    let d = -unit_n.dot(&mean);
    Some((unit_n, d))
}

/// Deterministic small PRNG for reproducible RANSAC plane fitting.
struct SplitMix64(u64);

impl SplitMix64 {
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fits_tilted_wall_plane_and_recovers_signed_residuals() {
        let w = 160u32;
        let h = 120u32;
        let k = CameraIntrinsics {
            fx: 200.0,
            fy: 200.0,
            cx: 80.0,
            cy: 60.0,
            image_width: Some(w),
            image_height: Some(h),
        };
        // Wall normal tilted ~12 deg around Y axis, distance 3000 mm.
        let angle = 12.0_f64.to_radians();
        let n_true = Vector3::new(angle.sin(), 0.0, -angle.cos()).normalize();
        let d_true = 3000.0;

        let mut depth = Vec::with_capacity((w * h * 2) as usize);
        let mut conf = Vec::with_capacity((w * h) as usize);
        for y in 0..h {
            for x in 0..w {
                let ray = Vector3::new((x as f64 - k.cx) / k.fx, (y as f64 - k.cy) / k.fy, 1.0);
                let mut z = -d_true / n_true.dot(&ray);
                // Add baseboard protrusion (+0.625 in = 15.875 mm closer) at bottom
                if y >= 108 {
                    z -= 15.875 / (-n_true.dot(&ray));
                }
                // Add recessed bookcase (-10.0 in = 254 mm farther) on right
                if (100..140).contains(&x) && (30..80).contains(&y) {
                    z += 254.0 / (-n_true.dot(&ray));
                }
                let z_mm = z.round().clamp(0.0, 65535.0) as u16;
                depth.extend_from_slice(&z_mm.to_le_bytes());
                conf.push(240);
            }
        }

        let corners = [
            Point2D::new(0.0, 0.0),
            Point2D::new(w as f64, 0.0),
            Point2D::new(w as f64, h as f64),
            Point2D::new(0.0, h as f64),
        ];
        let fused = fuse_raw_depth(&depth, &conf, w, h, w, h, &k, &corners).expect("fused");
        assert!(fused.plane_rms_mm < 1.0, "rms {}", fused.plane_rms_mm);
        assert!(fused.depth_coverage_ratio > 0.98);

        let bb_res = fused.residual_in[(114 * w + 40) as usize];
        assert!((bb_res - 0.625).abs() < 0.08, "baseboard residual {bb_res}");
        let bc_res = fused.residual_in[(55 * w + 120) as usize];
        assert!(
            (bc_res - (-10.0)).abs() < 0.15,
            "bookcase residual {bc_res}"
        );
    }

    #[test]
    fn rejects_mismatched_depth_buffer_size() {
        let k = CameraIntrinsics {
            fx: 200.0,
            fy: 200.0,
            cx: 8.0,
            cy: 8.0,
            image_width: Some(16),
            image_height: Some(16),
        };
        let corners = [
            Point2D::new(0.0, 0.0),
            Point2D::new(16.0, 0.0),
            Point2D::new(16.0, 16.0),
            Point2D::new(0.0, 16.0),
        ];
        let err = fuse_raw_depth(&[0u8; 10], &[200u8; 256], 16, 16, 16, 16, &k, &corners)
            .expect_err("must fail");
        assert!(matches!(err, DepthFusionError::DepthSizeMismatch { .. }));
    }
}
