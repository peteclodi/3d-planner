use nalgebra::{Matrix3, Vector3};

use crate::models::CameraIntrinsics;

/// Unprojects pixel `(u, v)` into a unit ray direction in world coordinates using `r_wc`
/// (rotation matrix mapping camera-frame vectors into world-frame vectors).
/// Uses standard pinhole camera coordinates (`+X` right, `+Y` down, `+Z` forward).
pub fn ray_from_pixel(
    intrinsics: &CameraIntrinsics,
    u: f64,
    v: f64,
    r_wc: &Matrix3<f64>,
) -> Option<Vector3<f64>> {
    if !u.is_finite() || !v.is_finite() || intrinsics.fx <= 0.0 || intrinsics.fy <= 0.0 {
        return None;
    }
    let ray_c = Vector3::new(
        (u - intrinsics.cx) / intrinsics.fx,
        (v - intrinsics.cy) / intrinsics.fy,
        1.0,
    );
    let ray_w = r_wc * ray_c;
    let norm = ray_w.norm();
    if norm <= 1e-12 || !norm.is_finite() {
        return None;
    }
    Some(ray_w / norm)
}

/// Intersects a world-frame ray starting at `cam_origin_w` along `ray_dir_w` with the horizontal
/// floor plane `Y = floor_y`. Returns `None` if parallel or pointing away from the floor.
pub fn intersect_floor_plane(
    cam_origin_w: Vector3<f64>,
    ray_dir_w: Vector3<f64>,
    floor_y: f64,
) -> Option<Vector3<f64>> {
    if !floor_y.is_finite() || ray_dir_w.y.abs() < 1e-6 {
        return None;
    }
    let t = (floor_y - cam_origin_w.y) / ray_dir_w.y;
    if !t.is_finite() || t <= 0.0 {
        return None;
    }
    let hit = cam_origin_w + ray_dir_w * t;
    if hit.iter().all(|c| c.is_finite()) {
        Some(hit)
    } else {
        None
    }
}

/// Computes the vertical height above `floor_point_w.y` using the closest point on the vertical
/// line `P(h) = floor_point_w + h * (0, 1, 0)` to the camera ray `R(t) = cam_origin_w + t * ray_dir_w`.
pub fn vertical_height_closest_approach(
    cam_origin_w: Vector3<f64>,
    floor_point_w: Vector3<f64>,
    ray_dir_w: Vector3<f64>,
) -> Option<f64> {
    let d_len = ray_dir_w.norm();
    if d_len <= 1e-12 || !d_len.is_finite() {
        return None;
    }
    let d = ray_dir_w / d_len;
    let u = Vector3::new(0.0, 1.0, 0.0);
    let w0 = floor_point_w - cam_origin_w;
    // Closest approach between L1 = floor + h*u and L2 = origin + t*d:
    // a = u.u = 1, b = u.d, c = d.d = 1, e = u.w0, f = d.w0
    let b = u.dot(&d);
    let denom = 1.0 - b * b;
    if denom.abs() < 1e-6 {
        return None;
    }
    let e = u.dot(&w0);
    let f = d.dot(&w0);
    let h = (b * f - e) / denom;
    let t = (f - b * e) / denom;
    if !h.is_finite() || !t.is_finite() || t <= 0.0 || h < 0.0 {
        return None;
    }
    Some(h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floor_intersection_and_vertical_height_round_trip() {
        let intrinsics = CameraIntrinsics {
            fx: 800.0,
            fy: 800.0,
            cx: 320.0,
            cy: 240.0,
            image_width: Some(640),
            image_height: Some(480),
        };
        // Camera at (0, 60 in, 0) looking level along +Z with +Y world up
        // -> camera +Y (down) maps to world -Y, camera +Z maps to world +Z.
        let r_wc = Matrix3::new(1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0);
        let origin = Vector3::new(0.0, 60.0, 0.0);

        // Floor point at (20, 0, 120): camera sees dx=+20, dy=+60 (down), dz=120.
        let floor_target = Vector3::new(20.0, 0.0, 120.0);
        let u_floor = intrinsics.cx + intrinsics.fx * (floor_target.x / floor_target.z);
        let v_floor =
            intrinsics.cy + intrinsics.fy * ((origin.y - floor_target.y) / floor_target.z);
        let ray_floor = ray_from_pixel(&intrinsics, u_floor, v_floor, &r_wc).expect("ray");
        let hit = intersect_floor_plane(origin, ray_floor, 0.0).expect("hit");
        assert!((hit - floor_target).norm() < 1e-6);

        // Top of a 78-inch object directly above floor_target.
        let top_h = 78.0;
        let v_top = intrinsics.cy + intrinsics.fy * ((origin.y - top_h) / floor_target.z);
        let ray_top = ray_from_pixel(&intrinsics, u_floor, v_top, &r_wc).expect("top ray");
        let est_h = vertical_height_closest_approach(origin, hit, ray_top).expect("height");
        assert!((est_h - top_h).abs() < 1e-6);
    }

    #[test]
    fn rejects_ray_pointing_above_horizon_for_floor() {
        let origin = Vector3::new(0.0, 60.0, 0.0);
        let upward = Vector3::new(0.0, 0.2, 1.0).normalize();
        assert!(intersect_floor_plane(origin, upward, 0.0).is_none());
    }
}
