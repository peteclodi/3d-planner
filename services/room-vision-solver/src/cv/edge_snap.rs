use image::RgbImage;
use std::collections::VecDeque;

use crate::cv::rectify::RectifiedWall;
use crate::models::{round_tenth, FeatureKind, RoughFeatureHint, SolvedBaseboard, SolvedFeature};

const W_RGB: f32 = 1.0;
const W_DEPTH: f32 = 3.0;
const MIN_DEPTH_CONF: f32 = 0.25;
const BASEBOARD_MIN_PROTRUSION_IN: f32 = 0.30;
const BASEBOARD_MAX_PROTRUSION_IN: f32 = 1.50;
const BASEBOARD_BAND_IN: f64 = 12.0;
const RECESS_MASK_THRESHOLD_IN: f32 = -1.25;
const PROTRUDE_MASK_THRESHOLD_IN: f32 = 1.55;

/// Precomputed grayscale luminance, Sobel RGB gradients, depth residual gradients, and fused
/// edge energy field across a rectified wall grid.
#[derive(Debug, Clone)]
pub struct EdgeEnergyField {
    pub width: usize,
    pub height: usize,
    pub luma: Vec<f32>,
    pub rgb_gx: Vec<f32>,
    pub rgb_gy: Vec<f32>,
    pub rgb_mag: Vec<f32>,
    pub depth_gx: Vec<f32>,
    pub depth_gy: Vec<f32>,
    pub depth_mag: Vec<f32>,
    pub combined_energy: Vec<f32>,
    pub has_depth: bool,
}

impl EdgeEnergyField {
    pub fn build(wall: &RectifiedWall) -> Self {
        let w = wall.width_px as usize;
        let h = wall.height_px as usize;
        let n = w * h;

        let mut raw_luma = vec![0.0_f32; n];
        for y in 0..h {
            for x in 0..w {
                let px = wall.rgb.get_pixel(x as u32, y as u32).0;
                raw_luma[y * w + x] =
                    (0.299 * (px[0] as f32) + 0.587 * (px[1] as f32) + 0.114 * (px[2] as f32))
                        / 255.0;
            }
        }
        let luma = smooth_3x3(&raw_luma, w, h);

        let mut rgb_gx = vec![0.0_f32; n];
        let mut rgb_gy = vec![0.0_f32; n];
        let mut rgb_mag = vec![0.0_f32; n];

        if w >= 3 && h >= 3 {
            for y in 1..(h - 1) {
                for x in 1..(w - 1) {
                    let tl = luma[(y - 1) * w + (x - 1)];
                    let tc = luma[(y - 1) * w + x];
                    let tr = luma[(y - 1) * w + (x + 1)];
                    let ml = luma[y * w + (x - 1)];
                    let mr = luma[y * w + (x + 1)];
                    let bl = luma[(y + 1) * w + (x - 1)];
                    let bc = luma[(y + 1) * w + x];
                    let br = luma[(y + 1) * w + (x + 1)];

                    // Normalized Sobel kernel (unit step response = 1.0).
                    let gx = (-tl + tr - 2.0 * ml + 2.0 * mr - bl + br) * 0.25;
                    let gy = (-tl - 2.0 * tc - tr + bl + 2.0 * bc + br) * 0.25;
                    let idx = y * w + x;
                    rgb_gx[idx] = gx;
                    rgb_gy[idx] = gy;
                    rgb_mag[idx] = gx.hypot(gy);
                }
            }
        }

        let mut depth_gx = vec![0.0_f32; n];
        let mut depth_gy = vec![0.0_f32; n];
        let mut depth_mag = vec![0.0_f32; n];
        let mut combined_energy = vec![0.0_f32; n];
        let has_depth = wall.depth_residual_in.is_some() && wall.depth_confidence.is_some();

        if let (Some(res), Some(conf)) = (&wall.depth_residual_in, &wall.depth_confidence) {
            if w >= 3 && h >= 3 {
                for y in 1..(h - 1) {
                    for x in 1..(w - 1) {
                        let idx = y * w + x;
                        let c_l = conf[y * w + (x - 1)];
                        let c_r = conf[y * w + (x + 1)];
                        let c_t = conf[(y - 1) * w + x];
                        let c_b = conf[(y + 1) * w + x];
                        let r_l = res[y * w + (x - 1)];
                        let r_r = res[y * w + (x + 1)];
                        let r_t = res[(y - 1) * w + x];
                        let r_b = res[(y + 1) * w + x];

                        let dgx = if c_l >= MIN_DEPTH_CONF
                            && c_r >= MIN_DEPTH_CONF
                            && r_l.is_finite()
                            && r_r.is_finite()
                        {
                            ((r_r - r_l) * 0.5).clamp(-3.0, 3.0)
                        } else {
                            0.0
                        };
                        let dgy = if c_t >= MIN_DEPTH_CONF
                            && c_b >= MIN_DEPTH_CONF
                            && r_t.is_finite()
                            && r_b.is_finite()
                        {
                            ((r_b - r_t) * 0.5).clamp(-3.0, 3.0)
                        } else {
                            0.0
                        };
                        depth_gx[idx] = dgx;
                        depth_gy[idx] = dgy;
                        let dm = dgx.hypot(dgy);
                        depth_mag[idx] = dm;
                        let c_hat = conf[idx]
                            .clamp(0.0, 1.0)
                            .max(c_l.min(c_r).max(c_t.min(c_b)));
                        combined_energy[idx] = W_RGB * rgb_mag[idx] + W_DEPTH * c_hat * dm;
                    }
                }
            }
        } else {
            for i in 0..n {
                combined_energy[i] = W_RGB * rgb_mag[i];
            }
        }

        Self {
            width: w,
            height: h,
            luma,
            rgb_gx,
            rgb_gy,
            rgb_mag,
            depth_gx,
            depth_gy,
            depth_mag,
            combined_energy,
            has_depth,
        }
    }
}

fn smooth_3x3(src: &[f32], w: usize, h: usize) -> Vec<f32> {
    if w < 3 || h < 3 {
        return src.to_vec();
    }
    let mut dst = src.to_vec();
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let sum = src[(y - 1) * w + (x - 1)]
                + 2.0 * src[(y - 1) * w + x]
                + src[(y - 1) * w + (x + 1)]
                + 2.0 * src[y * w + (x - 1)]
                + 4.0 * src[y * w + x]
                + 2.0 * src[y * w + (x + 1)]
                + src[(y + 1) * w + (x - 1)]
                + 2.0 * src[(y + 1) * w + x]
                + src[(y + 1) * w + (x + 1)];
            dst[y * w + x] = sum / 16.0;
        }
    }
    dst
}

/// Detects horizontal baseboard height and protrusion in the bottom `0..12"` band.
/// Uses per-row robust median depth residual (immune to doors and standing furniture) fused
/// with horizontal RGB + depth gradient energy.
pub fn detect_baseboard(wall: &RectifiedWall, field: &EdgeEnergyField) -> Option<SolvedBaseboard> {
    let w = field.width;
    let h = field.height;
    let scale = wall.scale_px_per_in;
    if w < 10 || h < 20 || scale <= 0.0 {
        return None;
    }

    let y_start = wall
        .y_in_to_px(BASEBOARD_BAND_IN.min(wall.wall_height_in * 0.5))
        .floor()
        .clamp(1.0, (h - 2) as f64) as usize;
    let y_end = h.saturating_sub(1);

    if let (Some(res), Some(conf)) = (&wall.depth_residual_in, &wall.depth_confidence) {
        let mut row_med = vec![f32::NAN; y_end - y_start];
        let mut row_cov = vec![0.0_f32; y_end - y_start];
        let mut buf = Vec::with_capacity(w);

        for (ri, y) in (y_start..y_end).enumerate() {
            buf.clear();
            for x in 0..w {
                let idx = y * w + x;
                let r = res[idx];
                let c = conf[idx];
                // Exclude recessed openings (doors < -0.5") and tall standing furniture (> +2.0").
                if c >= MIN_DEPTH_CONF && r.is_finite() && (-0.5..=2.0).contains(&r) {
                    buf.push(r);
                }
            }
            row_cov[ri] = (buf.len() as f32) / (w as f32);
            if buf.len() >= (w / 10).max(6) {
                row_med[ri] = median_f32(&mut buf);
            }
        }

        let avg_cov = row_cov.iter().sum::<f32>() / (row_cov.len().max(1) as f32);
        if avg_cov >= 0.15 {
            // Measure baseboard plateau near the floor (0.5"..=2.0" above floor).
            let mut plateau_vals = Vec::new();
            for (ri, y) in (y_start..y_end).enumerate() {
                let y_in = wall.px_to_y_in(y as f64 + 0.5);
                if (0.5..=2.0).contains(&y_in) && row_med[ri].is_finite() {
                    plateau_vals.push(row_med[ri]);
                }
            }
            if !plateau_vals.is_empty() {
                let prot = median_f32(&mut plateau_vals);
                if (BASEBOARD_MIN_PROTRUSION_IN..=BASEBOARD_MAX_PROTRUSION_IN).contains(&prot) {
                    let half = prot * 0.5;
                    // Walk upward from floor to locate half-max step crossing.
                    let mut best_y_px: Option<f64> = None;
                    for ri in (1..row_med.len()).rev() {
                        let lo = row_med[ri]; // closer to floor
                        let hi = row_med[ri - 1]; // closer to ceiling
                        if lo.is_finite() && hi.is_finite() && lo >= half && hi < half {
                            let denom = (lo - hi).max(1e-4);
                            let frac = ((lo - half) / denom).clamp(0.0, 1.0) as f64;
                            let y_lo = (y_start + ri) as f64 + 0.5;
                            let y_cross = y_lo - frac;
                            best_y_px = Some(y_cross);
                            break;
                        }
                    }

                    if let Some(cross_px) = best_y_px {
                        // Refine to sub-pixel fused gradient peak within +-1.0" of half-max crossing.
                        let rad = (1.0 * scale).round().max(3.0) as isize;
                        let center = cross_px.round() as isize;
                        let search_lo = (center - rad).max(y_start as isize + 1) as usize;
                        let search_hi = (center + rad).min(y_end as isize - 1) as usize;

                        let mut scores =
                            Vec::with_capacity(search_hi.saturating_sub(search_lo) + 1);
                        for y in search_lo..=search_hi {
                            let mut sum = 0.0_f32;
                            let mut cnt = 0usize;
                            for x in 1..(w - 1) {
                                let idx = y * w + x;
                                let r = res[idx];
                                let c = conf[idx];
                                if c >= MIN_DEPTH_CONF && r.is_finite() && (-0.5..=2.0).contains(&r)
                                {
                                    // Going downward (increasing y) crosses drywall -> baseboard (+).
                                    let d_pos = field.depth_gy[idx].max(0.0);
                                    let rgb_e = field.rgb_gy[idx].abs();
                                    sum += W_RGB * rgb_e + W_DEPTH * c * d_pos;
                                    cnt += 1;
                                }
                            }
                            scores.push(if cnt > 0 { sum / (cnt as f32) } else { 0.0 });
                        }

                        let refined_y_px = if scores.len() >= 3 {
                            let (best_idx, best_val) = scores
                                .iter()
                                .enumerate()
                                .max_by(|a, b| a.1.total_cmp(b.1))
                                .unwrap_or((0, &0.0));
                            if *best_val > 0.05 {
                                let sub = parabolic_offset(&scores, best_idx);
                                (search_lo + best_idx) as f64 + 0.5 + sub
                            } else {
                                cross_px
                            }
                        } else {
                            cross_px
                        };

                        let height_in = wall.px_to_y_in(refined_y_px).clamp(0.5, 16.0);
                        let conf_score = (0.55
                            + 0.35 * (avg_cov as f64)
                            + 0.10 * ((prot as f64 - 0.25) / 0.75).clamp(0.0, 1.0))
                        .clamp(0.0, 0.99);
                        return Some(SolvedBaseboard {
                            height_in: round_tenth(height_in),
                            protrusion_in: Some(round_tenth(prot as f64)),
                            confidence: round_tenth(conf_score),
                        });
                    }
                }
            }
        }
    }

    // Photo-only / low-depth fallback: strong horizontal RGB gradient peak in 1.0..=11.0".
    let y_rgb_lo = wall
        .y_in_to_px(11.0_f64.min(wall.wall_height_in * 0.4))
        .floor()
        .clamp(1.0, (h - 2) as f64) as usize;
    let y_rgb_hi = wall
        .y_in_to_px(1.0)
        .ceil()
        .clamp((y_rgb_lo + 2) as f64, (h - 2) as f64) as usize;
    if y_rgb_hi <= y_rgb_lo + 2 {
        return None;
    }

    let mut row_scores = Vec::with_capacity(y_rgb_hi - y_rgb_lo + 1);
    for y in y_rgb_lo..=y_rgb_hi {
        let mut vals = Vec::with_capacity(w);
        for x in 1..(w - 1) {
            vals.push(field.rgb_gy[y * w + x].abs());
        }
        row_scores.push(median_f32(&mut vals));
    }
    let mut sorted = row_scores.clone();
    let baseline = median_f32(&mut sorted).max(1e-4);
    let (best_i, best_v) = row_scores
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))?;
    let snr = *best_v / baseline;
    if *best_v > 0.04 && snr >= 3.0 {
        let sub = parabolic_offset(&row_scores, best_i);
        let y_px = (y_rgb_lo + best_i) as f64 + 0.5 + sub;
        let height_in = wall.px_to_y_in(y_px).clamp(1.0, 16.0);
        let conf_score = (0.45 + 0.08 * (snr as f64 - 3.0)).clamp(0.45, 0.78);
        return Some(SolvedBaseboard {
            height_in: round_tenth(height_in),
            protrusion_in: None,
            confidence: round_tenth(conf_score),
        });
    }

    None
}

/// Snaps a rough bounding box onto sub-pixel RGB Sobel + `delta_z` edge energy peaks.
pub fn snap_feature_box(
    wall: &RectifiedWall,
    field: &EdgeEnergyField,
    id: String,
    hint: &RoughFeatureHint,
    search_margin_in: f64,
) -> Option<SolvedFeature> {
    let (raw_off, raw_bot, raw_w, raw_h) =
        hint.to_wall_inches(wall.wall_width_in, wall.wall_height_in)?;
    let left_init = raw_off.clamp(0.0, wall.wall_width_in - 1.0);
    let right_init = (raw_off + raw_w).clamp(left_init + 1.0, wall.wall_width_in);
    let bot_init = raw_bot.clamp(0.0, wall.wall_height_in - 1.0);
    let top_init = (raw_bot + raw_h).clamp(bot_init + 1.0, wall.wall_height_in);

    let mx = search_margin_in.min(raw_w * 0.35).max(1.0);
    let my = search_margin_in.min(raw_h * 0.35).max(1.0);
    let pad_y = (raw_h * 0.12).min(4.0);
    let pad_x = (raw_w * 0.12).min(4.0);

    let sign = if hint.kind.is_recessed_candidate() {
        -1.0_f32 // drywall -> recess decreases delta_z going right/down
    } else if hint.kind.is_protruding_candidate() {
        1.0_f32
    } else {
        0.0_f32
    };

    // Vertical span (in top-down pixel rows) for snapping left & right jambs.
    let y_span_top = wall.y_in_to_px(top_init - pad_y);
    let y_span_bot = wall.y_in_to_px(bot_init + pad_y);

    let (left_px, left_snr) = snap_vertical_edge(
        wall,
        field,
        wall.x_in_to_px(left_init),
        mx,
        y_span_top,
        y_span_bot,
        sign, // left edge: drywall -> feature
    );
    let (right_px, right_snr) = snap_vertical_edge(
        wall,
        field,
        wall.x_in_to_px(right_init),
        mx,
        y_span_top,
        y_span_bot,
        -sign, // right edge: feature -> drywall
    );

    let left_in = wall
        .px_to_x_in(left_px)
        .clamp(0.0, wall.wall_width_in - 1.0);
    let right_in = wall
        .px_to_x_in(right_px)
        .clamp(left_in + 1.0, wall.wall_width_in);

    // Horizontal span (using snapped left/right!) for snapping top header & bottom sill.
    let x_span_l = wall.x_in_to_px(left_in + pad_x);
    let x_span_r = wall.x_in_to_px(right_in - pad_x);

    let (top_px, top_snr) = snap_horizontal_edge(
        wall,
        field,
        wall.y_in_to_px(top_init),
        my,
        x_span_l,
        x_span_r,
        sign, // top edge going down: drywall -> feature
    );

    // If bottom edge sits close to the floor (door/closet), allow snapping to 0.0 when edge energy near floor is weak.
    let (bot_px, bot_snr) =
        if bot_init <= 1.5 && matches!(hint.kind, FeatureKind::Door | FeatureKind::ClosetDoor) {
            (wall.height_px as f64, 1.0)
        } else {
            snap_horizontal_edge(
                wall,
                field,
                wall.y_in_to_px(bot_init),
                my,
                x_span_l,
                x_span_r,
                -sign, // bottom edge going down: feature -> drywall
            )
        };

    let top_in = wall.px_to_y_in(top_px).clamp(1.0, wall.wall_height_in);
    let bottom_in = wall.px_to_y_in(bot_px).clamp(0.0, top_in - 1.0);
    let width_in = (right_in - left_in).clamp(1.0, wall.wall_width_in.min(240.0));
    let height_in = (top_in - bottom_in).clamp(1.0, wall.wall_height_in.min(144.0));

    let depth_delta_in =
        measure_interior_depth_median(wall, left_in, bottom_in, width_in, height_in);
    let trim_width_in = if matches!(
        hint.kind,
        FeatureKind::Door
            | FeatureKind::ClosetDoor
            | FeatureKind::Window
            | FeatureKind::GlassBlockWindow
    ) {
        detect_trim_width_in(wall, left_in, right_in, bottom_in, top_in)
    } else {
        None
    };

    let (detected_cols, detected_rows) = if hint.grid_cols.is_none()
        && hint.grid_rows.is_none()
        && matches!(
            hint.kind,
            FeatureKind::GlassBlockWindow | FeatureKind::Window
        ) {
        detect_window_grid(wall, field, left_in, right_in, bottom_in, top_in)
    } else {
        (hint.grid_cols, hint.grid_rows)
    };

    let avg_snr = (left_snr + right_snr + top_snr + bot_snr) * 0.25;
    let snr_factor = ((avg_snr - 1.0) / 5.0).clamp(0.0, 1.0);
    let depth_agreement = match depth_delta_in {
        Some(dz) if hint.kind.is_recessed_candidate() && dz < -1.0 => 1.0,
        Some(dz) if hint.kind.is_protruding_candidate() && dz > 0.3 => 1.0,
        Some(_) => 0.55,
        None => 0.65,
    };
    let prior = hint.confidence.unwrap_or(0.75).clamp(0.1, 1.0);
    let confidence = (0.35 * prior + 0.40 * snr_factor + 0.25 * depth_agreement).clamp(0.1, 0.99);

    let final_offset = round_tenth(left_in.clamp(0.0, 300.0));
    let final_width = round_tenth(width_in.clamp(1.0, 240.0));
    let final_bottom = round_tenth(bottom_in.clamp(0.0, 144.0));
    let final_height = round_tenth(height_in.clamp(1.0, 144.0));

    Some(SolvedFeature {
        id,
        kind: hint.kind,
        label: hint.label.clone(),
        offset_in: final_offset,
        width_in: final_width,
        height_in: final_height,
        bottom_in: final_bottom,
        depth_delta_in: depth_delta_in.map(|d| round_tenth(d.clamp(-36.0, 36.0))),
        trim_width_in: trim_width_in.map(|t| round_tenth(t.clamp(0.0, 12.0))),
        hinge_side: hint.hinge_side,
        grid_cols: detected_cols,
        grid_rows: detected_rows,
        confidence: round_tenth(confidence),
    })
}

fn snap_vertical_edge(
    wall: &RectifiedWall,
    field: &EdgeEnergyField,
    center_px: f64,
    margin_in: f64,
    y_top_px: f64,
    y_bot_px: f64,
    dir_sign: f32,
) -> (f64, f64) {
    let w = field.width;
    let h = field.height;
    let rad = (margin_in * wall.scale_px_per_in).round().max(2.0) as isize;
    let c = center_px.round() as isize;
    let x_lo = (c - rad).max(1) as usize;
    let x_hi = (c + rad).min(w as isize - 2) as usize;
    let y_lo = (y_top_px.floor() as isize).clamp(1, h as isize - 2) as usize;
    let y_hi = (y_bot_px.ceil() as isize).clamp(y_lo as isize, h as isize - 2) as usize;

    if x_hi <= x_lo + 1 {
        return (center_px, 1.0);
    }

    let mut scores = Vec::with_capacity(x_hi - x_lo + 1);
    for x in x_lo..=x_hi {
        let mut sum = 0.0_f32;
        let mut cnt = 0usize;
        for y in y_lo..=y_hi {
            let idx = y * w + x;
            let rgb_e = field.rgb_gx[idx].abs();
            let depth_e = if field.has_depth {
                if dir_sign != 0.0 {
                    (field.depth_gx[idx] * dir_sign).max(0.0)
                } else {
                    field.depth_gx[idx].abs()
                }
            } else {
                0.0
            };
            let conf = wall
                .depth_confidence
                .as_ref()
                .map(|cb| cb[idx].max(cb[idx - 1]).max(cb[idx + 1]))
                .unwrap_or(0.0);
            sum += W_RGB * rgb_e + W_DEPTH * conf * depth_e;
            cnt += 1;
        }
        scores.push(if cnt > 0 { sum / (cnt as f32) } else { 0.0 });
    }

    pick_subpixel_peak(&scores, x_lo, center_px)
}

fn snap_horizontal_edge(
    wall: &RectifiedWall,
    field: &EdgeEnergyField,
    center_px: f64,
    margin_in: f64,
    x_left_px: f64,
    x_right_px: f64,
    dir_sign: f32,
) -> (f64, f64) {
    let w = field.width;
    let h = field.height;
    let rad = (margin_in * wall.scale_px_per_in).round().max(2.0) as isize;
    let c = center_px.round() as isize;
    let y_lo = (c - rad).max(1) as usize;
    let y_hi = (c + rad).min(h as isize - 2) as usize;
    let x_lo = (x_left_px.floor() as isize).clamp(1, w as isize - 2) as usize;
    let x_hi = (x_right_px.ceil() as isize).clamp(x_lo as isize, w as isize - 2) as usize;

    if y_hi <= y_lo + 1 {
        return (center_px, 1.0);
    }

    let mut scores = Vec::with_capacity(y_hi - y_lo + 1);
    for y in y_lo..=y_hi {
        let mut sum = 0.0_f32;
        let mut cnt = 0usize;
        for x in x_lo..=x_hi {
            let idx = y * w + x;
            let rgb_e = field.rgb_gy[idx].abs();
            let depth_e = if field.has_depth {
                if dir_sign != 0.0 {
                    (field.depth_gy[idx] * dir_sign).max(0.0)
                } else {
                    field.depth_gy[idx].abs()
                }
            } else {
                0.0
            };
            let conf = wall
                .depth_confidence
                .as_ref()
                .map(|cb| cb[idx].max(cb[idx - w]).max(cb[idx + w]))
                .unwrap_or(0.0);
            sum += W_RGB * rgb_e + W_DEPTH * conf * depth_e;
            cnt += 1;
        }
        scores.push(if cnt > 0 { sum / (cnt as f32) } else { 0.0 });
    }

    pick_subpixel_peak(&scores, y_lo, center_px)
}

fn pick_subpixel_peak(scores: &[f32], start_idx: usize, fallback_px: f64) -> (f64, f64) {
    let Some((best_i, &best_v)) = scores.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1))
    else {
        return (fallback_px, 1.0);
    };
    if best_v < 0.025 {
        return (fallback_px, 1.0);
    }
    let mut sorted = scores.to_vec();
    let med = median_f32(&mut sorted).max(1e-4);
    let snr = (best_v / med) as f64;
    // Slight preference for centered peak stability: only accept if peak beats median clearly.
    if snr < 1.35 {
        return (fallback_px, snr);
    }
    let sub = parabolic_offset(scores, best_i);
    // Centered Sobel filter puts the step boundary between pixel k and k+1 at k + 0.5.
    ((start_idx + best_i) as f64 + 0.5 + sub, snr)
}

fn parabolic_offset(scores: &[f32], peak_idx: usize) -> f64 {
    if peak_idx == 0 || peak_idx + 1 >= scores.len() {
        return 0.0;
    }
    let left = scores[peak_idx - 1] as f64;
    let mid = scores[peak_idx] as f64;
    let right = scores[peak_idx + 1] as f64;
    let denom = left - 2.0 * mid + right;
    if denom.abs() < 1e-9 {
        return 0.0;
    }
    (0.5 * (left - right) / denom).clamp(-0.5, 0.5)
}

/// Automatically detects recessed architectural features (doors, closet doors, windows,
/// glass-block windows, bookcases) and protruding non-baseboard features (radiators) from the
/// rectified `delta_z` map, then snaps every box to sub-pixel precision.
pub fn detect_depth_anomalies(
    wall: &RectifiedWall,
    field: &EdgeEnergyField,
    baseboard_height_in: f64,
) -> Vec<SolvedFeature> {
    let (Some(res), Some(conf)) = (&wall.depth_residual_in, &wall.depth_confidence) else {
        return Vec::new();
    };
    let w = field.width;
    let h = field.height;
    let scale = wall.scale_px_per_in;
    if w < 10 || h < 10 || scale <= 0.0 {
        return Vec::new();
    }

    let mut discovered = Vec::new();

    // 1. Recessed features (doors, closet doors, windows, glass-block windows, bookcases).
    let mut rec_mask = vec![false; w * h];
    for i in 0..(w * h) {
        if conf[i] >= MIN_DEPTH_CONF && res[i].is_finite() && res[i] <= RECESS_MASK_THRESHOLD_IN {
            rec_mask[i] = true;
        }
    }
    let rec_boxes = connected_component_boxes(&rec_mask, w, h, scale, 10.0, 10.0);
    for (idx, (left_in, bot_in, width_in, height_in)) in rec_boxes.into_iter().enumerate() {
        let Some(med_dz) =
            measure_interior_depth_median(wall, left_in, bot_in, width_in, height_in)
        else {
            continue;
        };
        if med_dz > -1.0 {
            continue;
        }
        let (cols, rows) = detect_window_grid(
            wall,
            field,
            left_in,
            left_in + width_in,
            bot_in,
            bot_in + height_in,
        );
        let (kind, label) =
            classify_recessed_feature(left_in, bot_in, width_in, height_in, med_dz, cols, rows);
        let rough = RoughFeatureHint {
            kind,
            label: Some(label.to_string()),
            offset_in: Some(left_in),
            bottom_in: Some(bot_in),
            width_in: Some(width_in),
            height_in: Some(height_in),
            box_2d: None,
            x: None,
            y: None,
            hinge_side: None,
            grid_cols: cols,
            grid_rows: rows,
            confidence: Some(0.85),
        };
        if let Some(snapped) =
            snap_feature_box(wall, field, format!("auto-rec-{}", idx + 1), &rough, 2.5)
        {
            discovered.push(snapped);
        }
    }

    // 2. Protruding non-baseboard features (radiators).
    let mut prot_mask = vec![false; w * h];
    let bb_cut = (baseboard_height_in + 0.8).min(wall.wall_height_in);
    for y in 0..h {
        let y_in = wall.px_to_y_in(y as f64 + 0.5);
        for x in 0..w {
            let i = y * w + x;
            if conf[i] >= MIN_DEPTH_CONF
                && res[i].is_finite()
                && res[i] >= PROTRUDE_MASK_THRESHOLD_IN
                && y_in > bb_cut * 0.25
            {
                prot_mask[i] = true;
            }
        }
    }
    let prot_boxes = connected_component_boxes(&prot_mask, w, h, scale, 10.0, 10.0);
    for (idx, (left_in, bot_in, width_in, height_in)) in prot_boxes.into_iter().enumerate() {
        if bot_in <= 18.0 && height_in >= 12.0 && width_in >= 10.0 {
            let rough = RoughFeatureHint {
                kind: FeatureKind::Radiator,
                label: Some("Detected radiator".to_string()),
                offset_in: Some(left_in),
                bottom_in: Some(bot_in),
                width_in: Some(width_in),
                height_in: Some(height_in),
                box_2d: None,
                x: None,
                y: None,
                hinge_side: None,
                grid_cols: None,
                grid_rows: None,
                confidence: Some(0.75),
            };
            if let Some(snapped) =
                snap_feature_box(wall, field, format!("auto-prot-{}", idx + 1), &rough, 2.0)
            {
                discovered.push(snapped);
            }
        }
    }

    deduplicate_features(discovered)
}

fn classify_recessed_feature(
    _left_in: f64,
    bot_in: f64,
    width_in: f64,
    height_in: f64,
    med_dz: f64,
    grid_cols: Option<u8>,
    grid_rows: Option<u8>,
) -> (FeatureKind, &'static str) {
    if bot_in <= 3.0 && height_in >= 66.0 && (18.0..=52.0).contains(&width_in) {
        return (FeatureKind::Door, "Detected door");
    }
    if bot_in <= 3.0 && height_in >= 66.0 && width_in > 52.0 {
        return (FeatureKind::ClosetDoor, "Detected closet door");
    }
    if med_dz <= -6.0 && width_in >= 14.0 && height_in >= 16.0 {
        return (FeatureKind::Bookcase, "Detected recessed bookcase");
    }
    if matches!((grid_cols, grid_rows), (Some(c), Some(r)) if c >= 2 && r >= 2) {
        return (FeatureKind::GlassBlockWindow, "Detected glass-block window");
    }
    (FeatureKind::Window, "Detected window")
}

fn connected_component_boxes(
    mask: &[bool],
    w: usize,
    h: usize,
    scale: f64,
    min_w_in: f64,
    min_h_in: f64,
) -> Vec<(f64, f64, f64, f64)> {
    let mut visited = vec![false; w * h];
    let mut queue = VecDeque::new();
    let mut boxes = Vec::new();
    let min_area_px = ((min_w_in * scale) * (min_h_in * scale) * 0.65) as usize;
    let max_area_px = (w * h * 85) / 100;

    for sy in 0..h {
        for sx in 0..w {
            let start = sy * w + sx;
            if !mask[start] || visited[start] {
                continue;
            }
            visited[start] = true;
            queue.clear();
            queue.push_back((sx, sy));

            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;
            let mut count = 0usize;

            while let Some((x, y)) = queue.pop_front() {
                count += 1;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);

                let neighbors = [
                    (x.wrapping_sub(1), y, x > 0),
                    (x + 1, y, x + 1 < w),
                    (x, y.wrapping_sub(1), y > 0),
                    (x, y + 1, y + 1 < h),
                ];
                for (nx, ny, ok) in neighbors {
                    if ok {
                        let ni = ny * w + nx;
                        if mask[ni] && !visited[ni] {
                            visited[ni] = true;
                            queue.push_back((nx, ny));
                        }
                    }
                }
            }

            if count < min_area_px || count > max_area_px {
                continue;
            }
            let bw = (max_x - min_x + 1) as f64 / scale;
            let bh = (max_y - min_y + 1) as f64 / scale;
            if bw < min_w_in || bh < min_h_in {
                continue;
            }
            let bbox_area = (max_x - min_x + 1) * (max_y - min_y + 1);
            let fill_ratio = count as f64 / bbox_area.max(1) as f64;
            if fill_ratio < 0.45 {
                continue;
            }

            let left_in = min_x as f64 / scale;
            let wall_h_in = h as f64 / scale;
            let bot_in = (wall_h_in - ((max_y + 1) as f64 / scale)).max(0.0);
            boxes.push((left_in, bot_in, bw, bh));
        }
    }

    boxes
}

pub fn measure_interior_depth_median(
    wall: &RectifiedWall,
    left_in: f64,
    bot_in: f64,
    width_in: f64,
    height_in: f64,
) -> Option<f64> {
    let (res, conf) = (
        wall.depth_residual_in.as_ref()?,
        wall.depth_confidence.as_ref()?,
    );
    let w = wall.width_px as usize;
    let h = wall.height_px as usize;
    let erode_x = (width_in * 0.12).min(2.0);
    let erode_y = (height_in * 0.12).min(2.0);
    let x0 =
        (wall.x_in_to_px(left_in + erode_x).floor() as isize).clamp(0, w as isize - 1) as usize;
    let x1 = (wall.x_in_to_px(left_in + width_in - erode_x).ceil() as isize)
        .clamp(x0 as isize, w as isize - 1) as usize;
    let y0 = (wall.y_in_to_px(bot_in + height_in - erode_y).floor() as isize)
        .clamp(0, h as isize - 1) as usize;
    let y1 = (wall.y_in_to_px(bot_in + erode_y).ceil() as isize).clamp(y0 as isize, h as isize - 1)
        as usize;

    let step_x = ((x1 - x0) / 48).max(1);
    let step_y = ((y1 - y0) / 48).max(1);
    let mut vals = Vec::new();
    let mut y = y0;
    while y <= y1 {
        let mut x = x0;
        while x <= x1 {
            let idx = y * w + x;
            if conf[idx] >= MIN_DEPTH_CONF && res[idx].is_finite() {
                vals.push(res[idx]);
            }
            x += step_x;
        }
        y += step_y;
    }
    if vals.len() < 8 {
        None
    } else {
        Some(median_f32(&mut vals) as f64)
    }
}

/// Estimates casing trim width (`+0.3"..+1.5"`) flanking the left/right jambs of an opening.
pub fn detect_trim_width_in(
    wall: &RectifiedWall,
    left_in: f64,
    right_in: f64,
    bot_in: f64,
    top_in: f64,
) -> Option<f64> {
    let (res, conf) = (
        wall.depth_residual_in.as_ref()?,
        wall.depth_confidence.as_ref()?,
    );
    let w = wall.width_px as usize;
    let h = wall.height_px as usize;
    let scale = wall.scale_px_per_in;
    let max_scan_px = (6.0 * scale).round() as usize;
    let y0 = (wall.y_in_to_px(top_in - 2.0).floor() as isize).clamp(0, h as isize - 1) as usize;
    let y1 =
        (wall.y_in_to_px(bot_in + 6.0).ceil() as isize).clamp(y0 as isize, h as isize - 1) as usize;
    if y1 <= y0 + 4 {
        return None;
    }

    let mut widths = Vec::new();
    let left_px = wall.x_in_to_px(left_in).floor() as isize;
    if left_px > 2 {
        if let Some(tw) = scan_trim_side(res, conf, w, y0, y1, left_px - 1, -1, max_scan_px, scale)
        {
            widths.push(tw);
        }
    }
    let right_px = wall.x_in_to_px(right_in).ceil() as isize;
    if right_px + 2 < w as isize {
        if let Some(tw) = scan_trim_side(res, conf, w, y0, y1, right_px + 1, 1, max_scan_px, scale)
        {
            widths.push(tw);
        }
    }
    if widths.is_empty() {
        None
    } else {
        Some(widths.iter().sum::<f64>() / widths.len() as f64)
    }
}

#[allow(clippy::too_many_arguments)]
fn scan_trim_side(
    res: &[f32],
    conf: &[f32],
    w: usize,
    y0: usize,
    y1: usize,
    start_x: isize,
    step: isize,
    max_px: usize,
    scale: f64,
) -> Option<f64> {
    let mut profile = Vec::with_capacity(max_px);
    let mut buf = Vec::new();
    for d in 0..max_px {
        let x = start_x + step * (d as isize);
        if x < 0 || x >= w as isize {
            break;
        }
        buf.clear();
        for y in (y0..=y1).step_by(((y1 - y0) / 32).max(1)) {
            let idx = y * w + (x as usize);
            if conf[idx] >= MIN_DEPTH_CONF && res[idx].is_finite() {
                buf.push(res[idx]);
            }
        }
        if buf.len() >= 4 {
            profile.push(median_f32(&mut buf));
        } else {
            profile.push(f32::NAN);
        }
    }
    // Trim must start protruding near the jamb.
    let mut start_vals: Vec<f32> = profile
        .iter()
        .skip((0.3 * scale) as usize)
        .take((1.2 * scale).max(3.0) as usize)
        .copied()
        .filter(|v| v.is_finite())
        .collect();
    if start_vals.is_empty() {
        return None;
    }
    let peak = median_f32(&mut start_vals);
    if !(BASEBOARD_MIN_PROTRUSION_IN..=BASEBOARD_MAX_PROTRUSION_IN).contains(&peak) {
        return None;
    }
    let half = peak * 0.5;
    for (d, &v) in profile.iter().enumerate().skip((0.5 * scale) as usize) {
        if v.is_finite() && v < half {
            let width_in = (d as f64) / scale;
            if (1.0..=6.0).contains(&width_in) {
                return Some(width_in);
            }
            break;
        }
    }
    None
}

/// Detects periodic interior mortar lines on glass-block windows (`gridCols x gridRows`).
pub fn detect_window_grid(
    wall: &RectifiedWall,
    field: &EdgeEnergyField,
    left_in: f64,
    right_in: f64,
    bot_in: f64,
    top_in: f64,
) -> (Option<u8>, Option<u8>) {
    let w = field.width;
    let h = field.height;
    let scale = wall.scale_px_per_in;
    let margin = 1.75_f64;
    if right_in - left_in < margin * 2.0 + 6.0 || top_in - bot_in < margin * 2.0 + 6.0 {
        return (None, None);
    }

    let x0 = (wall.x_in_to_px(left_in + margin).round() as isize).clamp(1, w as isize - 2) as usize;
    let x1 = (wall.x_in_to_px(right_in - margin).round() as isize)
        .clamp(x0 as isize, w as isize - 2) as usize;
    let y0 = (wall.y_in_to_px(top_in - margin).round() as isize).clamp(1, h as isize - 2) as usize;
    let y1 = (wall.y_in_to_px(bot_in + margin).round() as isize).clamp(y0 as isize, h as isize - 2)
        as usize;

    let mut col_e = Vec::with_capacity(x1.saturating_sub(x0) + 1);
    for x in x0..=x1 {
        let mut s = 0.0_f32;
        for y in y0..=y1 {
            s += field.rgb_gx[y * w + x].abs();
        }
        col_e.push(s / ((y1 - y0 + 1).max(1) as f32));
    }

    let mut row_e = Vec::with_capacity(y1.saturating_sub(y0) + 1);
    for y in y0..=y1 {
        let mut s = 0.0_f32;
        for x in x0..=x1 {
            s += field.rgb_gy[y * w + x].abs();
        }
        row_e.push(s / ((x1 - x0 + 1).max(1) as f32));
    }

    let min_gap_px = (3.0 * scale).round().max(6.0) as usize;
    let v_peaks = count_periodic_peaks(&col_e, min_gap_px);
    let h_peaks = count_periodic_peaks(&row_e, min_gap_px);

    if v_peaks >= 1 && h_peaks >= 1 && v_peaks <= 11 && h_peaks <= 11 {
        (Some((v_peaks + 1) as u8), Some((h_peaks + 1) as u8))
    } else {
        (None, None)
    }
}

fn count_periodic_peaks(profile: &[f32], min_gap: usize) -> usize {
    if profile.len() < min_gap + 4 {
        return 0;
    }
    let mut sorted = profile.to_vec();
    let med = median_f32(&mut sorted);
    let max_v = sorted.last().copied().unwrap_or(0.0);
    if max_v < 0.045 || max_v < med * 3.0 {
        return 0;
    }
    let thresh = (med * 2.5).max(max_v * 0.45);
    let mut peaks = Vec::new();
    for i in 2..(profile.len() - 2) {
        let v = profile[i];
        if v >= thresh && v >= profile[i - 1] && v >= profile[i + 1] {
            if let Some(&last) = peaks.last() {
                if i - last < min_gap {
                    if v > profile[last] {
                        *peaks.last_mut().unwrap() = i;
                    }
                    continue;
                }
            }
            peaks.push(i);
        }
    }
    peaks.len()
}

pub fn feature_iou(a: &SolvedFeature, b: &SolvedFeature) -> f64 {
    let ax1 = a.offset_in + a.width_in;
    let ay1 = a.bottom_in + a.height_in;
    let bx1 = b.offset_in + b.width_in;
    let by1 = b.bottom_in + b.height_in;

    let ix = (ax1.min(bx1) - a.offset_in.max(b.offset_in)).max(0.0);
    let iy = (ay1.min(by1) - a.bottom_in.max(b.bottom_in)).max(0.0);
    let inter = ix * iy;
    let area_a = a.width_in * a.height_in;
    let area_b = b.width_in * b.height_in;
    let union = area_a + area_b - inter;
    if union <= 1e-9 {
        0.0
    } else {
        inter / union
    }
}

pub fn deduplicate_features(mut features: Vec<SolvedFeature>) -> Vec<SolvedFeature> {
    features.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));
    let mut kept: Vec<SolvedFeature> = Vec::new();
    for cand in features {
        if !kept.iter().any(|k| feature_iou(k, &cand) > 0.5) {
            kept.push(cand);
        }
        if kept.len() >= 64 {
            break;
        }
    }
    kept
}

/// Converts a pure `RgbImage` into minimal EXIF-free JPEG bytes strictly in memory.
pub fn encode_clean_jpeg(img: &RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .encode_image(img)
        .map_err(|e| format!("jpeg encode failed: {e}"))?;
    Ok(out)
}

fn median_f32(vals: &mut [f32]) -> f32 {
    if vals.is_empty() {
        return f32::NAN;
    }
    vals.sort_by(|a, b| a.total_cmp(b));
    let mid = vals.len() / 2;
    if vals.len().is_multiple_of(2) {
        0.5 * (vals[mid - 1] + vals[mid])
    } else {
        vals[mid]
    }
}
