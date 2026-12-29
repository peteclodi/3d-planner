use image::{Rgb, RgbImage};
use nalgebra::Matrix3;

use crate::math::depth_fusion::DepthFusionResult;
use crate::math::homography::project_point;
use crate::models::Point2D;

pub const TARGET_SCALE_PX_PER_IN: f64 = 10.0;
pub const MAX_RECTIFIED_SIDE_PX: u32 = 2048;

#[derive(Debug, Clone)]
pub struct RectifiedWall {
    pub rgb: RgbImage,
    pub depth_residual_in: Option<Vec<f32>>,
    pub depth_confidence: Option<Vec<f32>>,
    pub width_px: u32,
    pub height_px: u32,
    pub wall_width_in: f64,
    pub wall_height_in: f64,
    pub scale_px_per_in: f64,
}

impl RectifiedWall {
    /// Converts pixel column `x` (pixel boundary or fractional index) to wall inches from left.
    pub fn px_to_x_in(&self, x_px: f64) -> f64 {
        x_px / self.scale_px_per_in
    }

    /// Converts top-down pixel row `y` (0 = ceiling edge, height = floor edge) to inches above floor.
    pub fn px_to_y_in(&self, y_px: f64) -> f64 {
        self.wall_height_in - (y_px / self.scale_px_per_in)
    }

    /// Converts wall inches from left to rectified pixel coordinate.
    pub fn x_in_to_px(&self, x_in: f64) -> f64 {
        x_in * self.scale_px_per_in
    }

    /// Converts wall height above floor (inches) to top-down rectified pixel coordinate.
    pub fn y_in_to_px(&self, y_in: f64) -> f64 {
        (self.wall_height_in - y_in) * self.scale_px_per_in
    }
}

/// Computes the metric grid scale (`10 px/in`, uniformly reduced if any side would exceed `2048 px`).
pub fn compute_rectified_dimensions(wall_width_in: f64, wall_height_in: f64) -> (u32, u32, f64) {
    let max_in = wall_width_in.max(wall_height_in).max(1.0);
    let max_allowed_px = MAX_RECTIFIED_SIDE_PX as f64;
    let scale = if max_in * TARGET_SCALE_PX_PER_IN > max_allowed_px {
        max_allowed_px / max_in
    } else {
        TARGET_SCALE_PX_PER_IN
    };
    let w_px = (wall_width_in * scale).round().clamp(1.0, max_allowed_px) as u32;
    let h_px = (wall_height_in * scale).round().clamp(1.0, max_allowed_px) as u32;
    (w_px, h_px, scale)
}

/// Orthorectifies RGB (and optional fused Raw Depth residual + confidence) onto a metric wall grid.
/// Row `0` corresponds to the ceiling (`Y = wall_height_in`), row `height_px - 1` to the floor (`Y = 0`).
pub fn rectify_wall(
    rgb: &RgbImage,
    wall_width_in: f64,
    wall_height_in: f64,
    h_wall_to_img: &Matrix3<f64>,
    depth: Option<&DepthFusionResult>,
) -> RectifiedWall {
    let (out_w, out_h, scale) = compute_rectified_dimensions(wall_width_in, wall_height_in);
    let mut out_rgb = RgbImage::new(out_w, out_h);

    let total_px = (out_w as usize) * (out_h as usize);
    let mut out_residual = depth.map(|_| vec![f32::NAN; total_px]);
    let mut out_conf = depth.map(|_| vec![0.0_f32; total_px]);

    let img_max_x = (rgb.width().saturating_sub(1)) as f64;
    let img_max_y = (rgb.height().saturating_sub(1)) as f64;

    for ry in 0..out_h {
        let y_in = wall_height_in - ((ry as f64) + 0.5) / scale;
        for rx in 0..out_w {
            let x_in = ((rx as f64) + 0.5) / scale;
            let idx = (ry as usize) * (out_w as usize) + (rx as usize);

            if let Some(src_pt) = project_point(h_wall_to_img, Point2D::new(x_in, y_in)) {
                if src_pt.x >= -1.0
                    && src_pt.y >= -1.0
                    && src_pt.x <= img_max_x + 1.0
                    && src_pt.y <= img_max_y + 1.0
                {
                    let px = sample_rgb_bilinear(
                        rgb,
                        src_pt.x.clamp(0.0, img_max_x),
                        src_pt.y.clamp(0.0, img_max_y),
                    );
                    out_rgb.put_pixel(rx, ry, px);

                    if let (Some(df), Some(res_buf), Some(conf_buf)) =
                        (depth, out_residual.as_mut(), out_conf.as_mut())
                    {
                        let (sx, sy) = df.rgb_to_depth_scale;
                        let (res, conf) = df.sample_bilinear(src_pt.x * sx, src_pt.y * sy);
                        res_buf[idx] = res;
                        conf_buf[idx] = conf;
                    }
                }
            }
        }
    }

    RectifiedWall {
        rgb: out_rgb,
        depth_residual_in: out_residual,
        depth_confidence: out_conf,
        width_px: out_w,
        height_px: out_h,
        wall_width_in,
        wall_height_in,
        scale_px_per_in: scale,
    }
}

fn sample_rgb_bilinear(img: &RgbImage, x: f64, y: f64) -> Rgb<u8> {
    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let x1 = (x0 + 1).min(img.width().saturating_sub(1));
    let y1 = (y0 + 1).min(img.height().saturating_sub(1));
    let fx = x - (x0 as f64);
    let fy = y - (y0 as f64);

    let p00 = img.get_pixel(x0, y0).0;
    let p10 = img.get_pixel(x1, y0).0;
    let p01 = img.get_pixel(x0, y1).0;
    let p11 = img.get_pixel(x1, y1).0;

    let mut out = [0u8; 3];
    for c in 0..3 {
        let top = (p00[c] as f64) * (1.0 - fx) + (p10[c] as f64) * fx;
        let bot = (p01[c] as f64) * (1.0 - fx) + (p11[c] as f64) * fx;
        let val = top * (1.0 - fy) + bot * fy;
        out[c] = val.round().clamp(0.0, 255.0) as u8;
    }
    Rgb(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caps_rectified_dimensions_at_2048px() {
        let (w, h, s) = compute_rectified_dimensions(144.0, 96.0);
        assert_eq!((w, h), (1440, 960));
        assert!((s - 10.0).abs() < 1e-9);

        let (cw, ch, cs) = compute_rectified_dimensions(260.0, 96.0);
        assert_eq!(cw, 2048);
        assert!(ch <= 2048);
        assert!((cs - (2048.0 / 260.0)).abs() < 1e-6);
    }
}
