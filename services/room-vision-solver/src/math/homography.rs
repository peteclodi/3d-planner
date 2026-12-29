use nalgebra::{DMatrix, Matrix3, SMatrix, SVector, Vector3};
use thiserror::Error;

use crate::models::Point2D;

const MIN_CORNER_DIST_PX: f64 = 8.0;
const MIN_QUAD_AREA_PX2: f64 = 100.0;
const MIN_DET_EPS: f64 = 1e-12;
const MAX_CONDITION_NUMBER: f64 = 1e8;
const MAX_REPROJECTION_ERROR_PX: f64 = 25.0;
const MAX_LM_ITERS: usize = 25;

#[derive(Debug, Error, Clone, PartialEq)]
pub enum HomographyError {
    #[error("wall corner coordinates must be finite")]
    NonFiniteCorners,
    #[error("wall dimensions must be positive finite numbers")]
    InvalidWallDimensions,
    #[error("wall corners are coincident or too close together")]
    CoincidentCorners,
    #[error("wall quad is collinear, concave, self-intersecting, or misordered (expected CW [TL, TR, BR, BL])")]
    DegenerateQuad,
    #[error("homography system is ill-conditioned (condition number too large)")]
    IllConditioned,
    #[error("homography failed chirality check")]
    InvalidChirality,
    #[error("homography reprojection error {0:.2} px exceeds limit")]
    ExcessiveReprojectionError(f64),
}

/// Solved perimeter-constrained planar homography between RGB image pixels and metric wall inches.
/// Wall metric coordinates: `X in [0, wall_width_in]` left-to-right, `Y in [0, wall_height_in]`
/// floor-to-ceiling.
#[derive(Debug, Clone)]
pub struct SolvedHomography {
    /// Maps RGB image pixels `(u, v)` to metric wall coordinates `(X_in, Y_in)`.
    pub h_img_to_wall: Matrix3<f64>,
    /// Maps metric wall coordinates `(X_in, Y_in)` to RGB image pixels `(u, v)`.
    pub h_wall_to_img: Matrix3<f64>,
    /// RMS backward reprojection error in pixels across the 4 wall corners.
    pub reprojection_error_px: f64,
    /// Approximate condition number of the normalized DLT system matrix.
    pub condition_number: f64,
}

pub fn project_point(h: &Matrix3<f64>, p: Point2D) -> Option<Point2D> {
    let v = h * Vector3::new(p.x, p.y, 1.0);
    if !v.z.is_finite() || v.z.abs() < 1e-12 {
        return None;
    }
    let out = Point2D::new(v.x / v.z, v.y / v.z);
    out.is_finite().then_some(out)
}

pub fn invert_homography(h: &Matrix3<f64>) -> Option<Matrix3<f64>> {
    if h.determinant().abs() < MIN_DET_EPS {
        return None;
    }
    let inv = h.try_inverse()?;
    if inv.iter().all(|v| v.is_finite()) {
        Some(inv)
    } else {
        None
    }
}

/// Checks whether `pt` lies inside or on the boundary of a CW convex quad in image space.
pub fn point_in_quad(pt: Point2D, quad: &[Point2D; 4]) -> bool {
    for i in 0..4 {
        let a = quad[i];
        let b = quad[(i + 1) % 4];
        let cross = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
        if cross < -1e-6 {
            return false;
        }
    }
    true
}

/// Solves a perimeter-constrained homography mapping CW image corners `[TL, TR, BR, BL]`
/// onto metric wall corners `[(0, H), (W, H), (W, 0), (0, 0)]` using Hartley isotropic
/// normalization, DLT SVD, degeneracy checks, and damped Levenberg-Marquardt refinement.
pub fn solve_wall_homography(
    src: &[Point2D; 4],
    wall_width_in: f64,
    wall_height_in: f64,
    gravity_up_img: Option<[f64; 2]>,
) -> Result<SolvedHomography, HomographyError> {
    if !wall_width_in.is_finite()
        || !wall_height_in.is_finite()
        || wall_width_in <= 0.0
        || wall_height_in <= 0.0
    {
        return Err(HomographyError::InvalidWallDimensions);
    }

    validate_convex_cw_quad(src)?;

    let dst = [
        Point2D::new(0.0, wall_height_in),
        Point2D::new(wall_width_in, wall_height_in),
        Point2D::new(wall_width_in, 0.0),
        Point2D::new(0.0, 0.0),
    ];

    let (h_init, condition_number) = normalized_dlt(src, &dst)?;
    check_chirality(&h_init, src)?;

    let approx_scale = compute_mean_edge_px(src) / wall_width_in.max(wall_height_in).max(1.0);
    let h_refined = refine_lm(
        &h_init,
        src,
        &dst,
        wall_width_in,
        wall_height_in,
        approx_scale.max(0.5),
        gravity_up_img,
    )?;

    check_chirality(&h_refined, src)?;
    let h_wall_to_img = invert_homography(&h_refined).ok_or(HomographyError::IllConditioned)?;
    let reprojection_error_px = rms_backward_error(&h_wall_to_img, src, &dst)?;
    if reprojection_error_px > MAX_REPROJECTION_ERROR_PX {
        return Err(HomographyError::ExcessiveReprojectionError(
            reprojection_error_px,
        ));
    }

    Ok(SolvedHomography {
        h_img_to_wall: h_refined,
        h_wall_to_img,
        reprojection_error_px,
        condition_number,
    })
}

fn validate_convex_cw_quad(quad: &[Point2D; 4]) -> Result<(), HomographyError> {
    if !quad.iter().all(|p| p.is_finite()) {
        return Err(HomographyError::NonFiniteCorners);
    }

    for i in 0..4 {
        for j in (i + 1)..4 {
            if quad[i].distance_to(quad[j]) < MIN_CORNER_DIST_PX {
                return Err(HomographyError::CoincidentCorners);
            }
        }
    }

    let mut cross_signs = [0.0_f64; 4];
    for i in 0..4 {
        let p0 = quad[i];
        let p1 = quad[(i + 1) % 4];
        let p2 = quad[(i + 2) % 4];
        let e1x = p1.x - p0.x;
        let e1y = p1.y - p0.y;
        let e2x = p2.x - p1.x;
        let e2y = p2.y - p1.y;
        let e1_len = e1x.hypot(e1y);
        let e2_len = e2x.hypot(e2y);
        let cross = e1x * e2y - e1y * e2x;
        // Sin(turn angle) rejects near-collinear corners.
        let sin_angle = cross / (e1_len * e2_len).max(1e-12);
        if sin_angle <= 0.05 {
            return Err(HomographyError::DegenerateQuad);
        }
        cross_signs[i] = cross;
    }

    if !cross_signs.iter().all(|c| *c > 0.0) {
        return Err(HomographyError::DegenerateQuad);
    }

    let area = polygon_signed_area(quad);
    if area < MIN_QUAD_AREA_PX2 {
        return Err(HomographyError::DegenerateQuad);
    }

    Ok(())
}

fn polygon_signed_area(quad: &[Point2D; 4]) -> f64 {
    let mut sum = 0.0;
    for i in 0..4 {
        let a = quad[i];
        let b = quad[(i + 1) % 4];
        sum += a.x * b.y - b.x * a.y;
    }
    0.5 * sum
}

fn compute_mean_edge_px(quad: &[Point2D; 4]) -> f64 {
    let mut total = 0.0;
    for i in 0..4 {
        total += quad[i].distance_to(quad[(i + 1) % 4]);
    }
    total * 0.25
}

fn hartley_normalization(
    points: &[Point2D],
) -> Result<(Matrix3<f64>, Vec<Point2D>), HomographyError> {
    let n = points.len() as f64;
    let cx = points.iter().map(|p| p.x).sum::<f64>() / n;
    let cy = points.iter().map(|p| p.y).sum::<f64>() / n;
    let mean_dist = points
        .iter()
        .map(|p| (p.x - cx).hypot(p.y - cy))
        .sum::<f64>()
        / n;
    if !mean_dist.is_finite() || mean_dist < 1e-9 {
        return Err(HomographyError::DegenerateQuad);
    }
    let scale = std::f64::consts::SQRT_2 / mean_dist;
    let t = Matrix3::new(
        scale,
        0.0,
        -scale * cx,
        0.0,
        scale,
        -scale * cy,
        0.0,
        0.0,
        1.0,
    );
    let norm_pts = points
        .iter()
        .map(|p| Point2D::new(scale * (p.x - cx), scale * (p.y - cy)))
        .collect();
    Ok((t, norm_pts))
}

fn normalized_dlt(
    src: &[Point2D; 4],
    dst: &[Point2D; 4],
) -> Result<(Matrix3<f64>, f64), HomographyError> {
    let (t_src, src_n) = hartley_normalization(src)?;
    let (t_dst, dst_n) = hartley_normalization(dst)?;

    // Pad to 9x9 with a zero row so nalgebra's thin SVD computes the full 9x9 V^T
    // including the 9th nullspace vector (an 8x9 matrix only returns 8 rows in V^T).
    let mut a = DMatrix::<f64>::zeros(9, 9);
    for i in 0..4 {
        let x = src_n[i].x;
        let y = src_n[i].y;
        let u = dst_n[i].x;
        let v = dst_n[i].y;

        let r0 = i * 2;
        a[(r0, 0)] = -x;
        a[(r0, 1)] = -y;
        a[(r0, 2)] = -1.0;
        a[(r0, 6)] = u * x;
        a[(r0, 7)] = u * y;
        a[(r0, 8)] = u;

        let r1 = r0 + 1;
        a[(r1, 3)] = -x;
        a[(r1, 4)] = -y;
        a[(r1, 5)] = -1.0;
        a[(r1, 6)] = v * x;
        a[(r1, 7)] = v * y;
        a[(r1, 8)] = v;
    }

    let svd = a.svd(false, true);
    let s = &svd.singular_values;
    if s.len() < 9 {
        return Err(HomographyError::IllConditioned);
    }
    let mut indices: Vec<usize> = (0..9).collect();
    indices.sort_by(|&i, &j| s[j].total_cmp(&s[i]));
    let s_max = s[indices[0]];
    let s_8th = s[indices[7]];
    let min_idx = indices[8];
    if s_8th.abs() < 1e-12 {
        return Err(HomographyError::IllConditioned);
    }
    let cond = s_max / s_8th;
    if !cond.is_finite() || cond > MAX_CONDITION_NUMBER {
        return Err(HomographyError::IllConditioned);
    }

    let v_t = svd.v_t.ok_or(HomographyError::IllConditioned)?;
    let last_row = v_t.row(min_idx);
    let h_norm = Matrix3::new(
        last_row[0],
        last_row[1],
        last_row[2],
        last_row[3],
        last_row[4],
        last_row[5],
        last_row[6],
        last_row[7],
        last_row[8],
    );

    let t_dst_inv = t_dst.try_inverse().ok_or(HomographyError::IllConditioned)?;
    let mut h = t_dst_inv * h_norm * t_src;
    if h[(2, 2)].abs() > 1e-12 {
        h /= h[(2, 2)];
    } else {
        let norm = h.norm();
        if norm < 1e-12 {
            return Err(HomographyError::IllConditioned);
        }
        h /= norm;
    }

    if !h.iter().all(|v| v.is_finite()) || h.determinant().abs() < MIN_DET_EPS {
        return Err(HomographyError::IllConditioned);
    }

    let h_svd = h.svd(false, false);
    let hs = h_svd.singular_values;
    if hs[2].abs() < 1e-12 || (hs[0] / hs[2]) > MAX_CONDITION_NUMBER {
        return Err(HomographyError::IllConditioned);
    }

    Ok((h, cond))
}

fn check_chirality(h: &Matrix3<f64>, src: &[Point2D; 4]) -> Result<(), HomographyError> {
    let mut sign: Option<bool> = None;
    for p in src {
        let w = h[(2, 0)] * p.x + h[(2, 1)] * p.y + h[(2, 2)];
        if !w.is_finite() || w.abs() < 1e-9 {
            return Err(HomographyError::InvalidChirality);
        }
        let pos = w > 0.0;
        match sign {
            None => sign = Some(pos),
            Some(prev) if prev != pos => return Err(HomographyError::InvalidChirality),
            _ => {}
        }
    }
    Ok(())
}

fn params_from_matrix(h: &Matrix3<f64>) -> Result<SVector<f64, 8>, HomographyError> {
    if h[(2, 2)].abs() < 1e-12 {
        return Err(HomographyError::IllConditioned);
    }
    let hn = h / h[(2, 2)];
    Ok(SVector::<f64, 8>::from([
        hn[(0, 0)],
        hn[(0, 1)],
        hn[(0, 2)],
        hn[(1, 0)],
        hn[(1, 1)],
        hn[(1, 2)],
        hn[(2, 0)],
        hn[(2, 1)],
    ]))
}

fn matrix_from_params(p: &SVector<f64, 8>) -> Matrix3<f64> {
    Matrix3::new(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], 1.0)
}

fn residuals(
    p: &SVector<f64, 8>,
    src: &[Point2D; 4],
    dst: &[Point2D; 4],
    wall_width_in: f64,
    wall_height_in: f64,
    px_per_in: f64,
    gravity_up_img: Option<[f64; 2]>,
) -> Option<SVector<f64, 17>> {
    let h = matrix_from_params(p);
    let h_inv = invert_homography(&h)?;
    let mut r = SVector::<f64, 17>::zeros();

    for i in 0..4 {
        let fwd = project_point(&h, src[i])?;
        let bwd = project_point(&h_inv, dst[i])?;
        // Forward error converted to approximate pixel scale so both terms are commensurate.
        r[i * 4] = (fwd.x - dst[i].x) * px_per_in;
        r[i * 4 + 1] = (fwd.y - dst[i].y) * px_per_in;
        r[i * 4 + 2] = bwd.x - src[i].x;
        r[i * 4 + 3] = bwd.y - src[i].y;
    }

    if let Some([gx, gy]) = gravity_up_img {
        let bot_mid = project_point(&h_inv, Point2D::new(wall_width_in * 0.5, 0.0))?;
        let top_mid = project_point(&h_inv, Point2D::new(wall_width_in * 0.5, wall_height_in))?;
        let vx = top_mid.x - bot_mid.x;
        let vy = top_mid.y - bot_mid.y;
        let norm = vx.hypot(vy);
        if norm > 1e-6 {
            let sin_err = (vx / norm) * gy - (vy / norm) * gx;
            // Soft gravity regularizer: stabilizes noisy corners without distorting exact ones.
            r[16] = 0.25 * sin_err;
        }
    }

    r.iter().all(|v| v.is_finite()).then_some(r)
}

fn refine_lm(
    h_init: &Matrix3<f64>,
    src: &[Point2D; 4],
    dst: &[Point2D; 4],
    wall_width_in: f64,
    wall_height_in: f64,
    px_per_in: f64,
    gravity_up_img: Option<[f64; 2]>,
) -> Result<Matrix3<f64>, HomographyError> {
    let mut p = match params_from_matrix(h_init) {
        Ok(params) => params,
        Err(_) => return Ok(*h_init),
    };

    let Some(mut r) = residuals(
        &p,
        src,
        dst,
        wall_width_in,
        wall_height_in,
        px_per_in,
        gravity_up_img,
    ) else {
        return Ok(*h_init);
    };
    let mut cost = r.norm_squared();
    let mut lambda = 1e-3_f64;

    for _ in 0..MAX_LM_ITERS {
        if cost < 1e-18 {
            break;
        }

        let mut jac = SMatrix::<f64, 17, 8>::zeros();
        let mut jac_ok = true;
        for j in 0..8 {
            let eps = 1e-7 * (1.0 + p[j].abs());
            let mut p_pos = p;
            let mut p_neg = p;
            p_pos[j] += eps;
            p_neg[j] -= eps;
            match (
                residuals(
                    &p_pos,
                    src,
                    dst,
                    wall_width_in,
                    wall_height_in,
                    px_per_in,
                    gravity_up_img,
                ),
                residuals(
                    &p_neg,
                    src,
                    dst,
                    wall_width_in,
                    wall_height_in,
                    px_per_in,
                    gravity_up_img,
                ),
            ) {
                (Some(rp), Some(rn)) => {
                    jac.set_column(j, &((rp - rn) / (2.0 * eps)));
                }
                _ => {
                    jac_ok = false;
                    break;
                }
            }
        }
        if !jac_ok {
            break;
        }

        let jtj = jac.transpose() * jac;
        let jtr = jac.transpose() * r;
        let mut a = jtj;
        for i in 0..8 {
            a[(i, i)] += lambda * (jtj[(i, i)].abs() + 1e-6);
        }

        let Some(delta) = a.lu().solve(&(-jtr)) else {
            lambda *= 10.0;
            if lambda > 1e10 {
                break;
            }
            continue;
        };
        if !delta.iter().all(|v| v.is_finite()) {
            break;
        }
        if delta.norm() < 1e-12 {
            break;
        }

        let p_new = p + delta;
        if let Some(r_new) = residuals(
            &p_new,
            src,
            dst,
            wall_width_in,
            wall_height_in,
            px_per_in,
            gravity_up_img,
        ) {
            let cost_new = r_new.norm_squared();
            if cost_new < cost {
                p = p_new;
                r = r_new;
                cost = cost_new;
                lambda = (lambda * 0.3).max(1e-9);
                continue;
            }
        }

        lambda *= 10.0;
        if lambda > 1e10 {
            break;
        }
    }

    Ok(matrix_from_params(&p))
}

fn rms_backward_error(
    h_wall_to_img: &Matrix3<f64>,
    src: &[Point2D; 4],
    dst: &[Point2D; 4],
) -> Result<f64, HomographyError> {
    let mut sum_sq = 0.0;
    for i in 0..4 {
        let proj = project_point(h_wall_to_img, dst[i]).ok_or(HomographyError::InvalidChirality)?;
        let dx = proj.x - src[i].x;
        let dy = proj.y - src[i].y;
        sum_sq += dx * dx + dy * dy;
    }
    Ok((sum_sq * 0.25).sqrt())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solves_perspective_wall_with_subpixel_accuracy() {
        // Synthetic camera looking at a 120x96 in wall with 15-degree perspective tilt.
        let corners = [
            Point2D::new(220.0, 140.0),
            Point2D::new(1080.0, 190.0),
            Point2D::new(1120.0, 880.0),
            Point2D::new(160.0, 920.0),
        ];
        let solved =
            solve_wall_homography(&corners, 120.0, 96.0, Some([0.0, -1.0])).expect("solves");
        assert!(
            solved.reprojection_error_px < 0.1,
            "error was {}",
            solved.reprojection_error_px
        );
        let mapped_tl = project_point(&solved.h_img_to_wall, corners[0]).expect("tl");
        assert!((mapped_tl.x - 0.0).abs() < 0.05);
        assert!((mapped_tl.y - 96.0).abs() < 0.05);
        let mapped_br = project_point(&solved.h_img_to_wall, corners[2]).expect("br");
        assert!((mapped_br.x - 120.0).abs() < 0.05);
        assert!((mapped_br.y - 0.0).abs() < 0.05);
    }

    #[test]
    fn rejects_collinear_concave_and_bowtie_quads() {
        let collinear = [
            Point2D::new(10.0, 10.0),
            Point2D::new(100.0, 10.0),
            Point2D::new(200.0, 10.0),
            Point2D::new(300.0, 10.0),
        ];
        assert!(solve_wall_homography(&collinear, 120.0, 96.0, None).is_err());

        let bowtie = [
            Point2D::new(100.0, 100.0),
            Point2D::new(500.0, 500.0),
            Point2D::new(500.0, 100.0),
            Point2D::new(100.0, 500.0),
        ];
        assert!(solve_wall_homography(&bowtie, 120.0, 96.0, None).is_err());

        let concave = [
            Point2D::new(100.0, 100.0),
            Point2D::new(500.0, 100.0),
            Point2D::new(250.0, 250.0),
            Point2D::new(100.0, 500.0),
        ];
        assert!(solve_wall_homography(&concave, 120.0, 96.0, None).is_err());

        let ccw = [
            Point2D::new(100.0, 100.0),
            Point2D::new(100.0, 500.0),
            Point2D::new(500.0, 500.0),
            Point2D::new(500.0, 100.0),
        ];
        assert!(solve_wall_homography(&ccw, 120.0, 96.0, None).is_err());
    }
}
