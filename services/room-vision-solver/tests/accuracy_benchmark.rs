use std::io::Cursor;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use image::{ImageFormat, Rgb, RgbImage};
use nalgebra::{Matrix3, Vector3};
use serde_json::{json, Value};
use tokio::net::TcpListener;

use room_vision_solver::cv::rectify::rectify_wall;
use room_vision_solver::detectors::edge_depth::EdgeDepthDetector;
use room_vision_solver::detectors::gemini::GeminiVisionDetector;
use room_vision_solver::detectors::{DetectorInput, FeatureDetector};
use room_vision_solver::math::depth_fusion::fuse_raw_depth;
use room_vision_solver::math::homography::solve_wall_homography;
use room_vision_solver::models::{
    CameraIntrinsics, FeatureKind, Point2D, RoughFeatureHint, SolvedFeature, WallId,
};

const MM_PER_IN: f64 = 25.4;

struct SyntheticWallScene {
    rgb: RgbImage,
    raw_depth_le: Vec<u8>,
    confidence: Vec<u8>,
    intrinsics: CameraIntrinsics,
    corners_rgb: [Point2D; 4],
    wall_w_in: f64,
    wall_h_in: f64,
    gt_baseboard_h: f64,
    gt_door: (f64, f64, f64, f64), // offset, bottom, width, height
    gt_trim_w: f64,
    gt_window: (f64, f64, f64, f64), // glass-block window
    gt_bookcase: (f64, f64, f64, f64),
}

struct SplitMix64(u64);
impl SplitMix64 {
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) / ((1u64 << 53) as f64)
    }
    fn next_gauss(&mut self) -> f64 {
        let u1 = self.next_f64().max(1e-9);
        let u2 = self.next_f64();
        (-2.0 * u1.ln()).sqrt() * (std::f64::consts::TAU * u2).cos()
    }
}

fn render_synthetic_wall(noisy_white_on_white: bool) -> SyntheticWallScene {
    let img_w = 1280u32;
    let img_h = 960u32;
    let wall_w_in = 144.0;
    let wall_h_in = 96.0;
    let gt_baseboard_h = 4.25;
    let gt_door = (18.0, 0.0, 32.0, 80.0);
    let gt_trim_w = 2.5;
    let gt_window = (64.0, 46.0, 28.0, 24.0);
    let gt_bookcase = (104.0, 20.0, 28.0, 54.0);

    let intrinsics = CameraIntrinsics {
        fx: 780.0,
        fy: 780.0,
        cx: img_w as f64 * 0.5,
        cy: img_h as f64 * 0.5,
        image_width: Some(img_w),
        image_height: Some(img_h),
    };

    // Wall local coordinates (in): X right [0..144], Y up [0..96], Z out toward camera.
    // Camera ~158 in away, angled ~13 deg yaw + 4 deg pitch so the entire 144"x96" wall fits
    // inside the 1280x960 frame with generous margin.
    let yaw = 13.0_f64.to_radians();
    let pitch = 4.0_f64.to_radians();
    let rot_y = Matrix3::new(
        yaw.cos(),
        0.0,
        yaw.sin(),
        0.0,
        1.0,
        0.0,
        -yaw.sin(),
        0.0,
        yaw.cos(),
    );
    let rot_x = Matrix3::new(
        1.0,
        0.0,
        0.0,
        0.0,
        pitch.cos(),
        -pitch.sin(),
        0.0,
        pitch.sin(),
        pitch.cos(),
    );
    // Camera-to-world rotation for pinhole camera (+X right, +Y down, +Z forward toward -Z_wall).
    let base_cw = Matrix3::new(1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, -1.0);
    let r_wc = rot_y * rot_x * base_cw;
    let r_cw = r_wc.transpose();

    let cam_origin_wall_mm = Vector3::new(
        wall_w_in * 0.5 * MM_PER_IN + 520.0,
        wall_h_in * 0.5 * MM_PER_IN - 120.0,
        4000.0,
    );

    let project = |xw_in: f64, yw_in: f64, zw_in: f64| -> Point2D {
        let p_w = Vector3::new(xw_in * MM_PER_IN, yw_in * MM_PER_IN, zw_in * MM_PER_IN);
        let p_c = r_cw * (p_w - cam_origin_wall_mm);
        Point2D::new(
            intrinsics.cx + intrinsics.fx * p_c.x / p_c.z,
            intrinsics.cy + intrinsics.fy * p_c.y / p_c.z,
        )
    };

    // CW image order: [TL, TR, BR, BL]
    let corners_rgb = [
        project(0.0, wall_h_in, 0.0),
        project(wall_w_in, wall_h_in, 0.0),
        project(wall_w_in, 0.0, 0.0),
        project(0.0, 0.0, 0.0),
    ];
    for (i, c) in corners_rgb.iter().enumerate() {
        assert!(
            c.x > 10.0 && c.x < (img_w - 10) as f64 && c.y > 10.0 && c.y < (img_h - 10) as f64,
            "corner {i} out of frame: {c:?}"
        );
    }

    // Precompute drywall plane in camera coordinates for ray casting.
    let wall_normal_c = (r_cw * Vector3::new(0.0, 0.0, 1.0)).normalize();
    let wall_origin_c = r_cw * (Vector3::zeros() - cam_origin_wall_mm);
    let wall_d_c = -wall_normal_c.dot(&wall_origin_c);

    let mut rgb = RgbImage::new(img_w, img_h);
    let mut raw_depth_le = Vec::with_capacity((img_w * img_h * 2) as usize);
    let mut confidence = Vec::with_capacity((img_w * img_h) as usize);
    let mut rng = SplitMix64(0x1234_5678_9ABC_DEF0);

    for py in 0..img_h {
        for px in 0..img_w {
            let ray_c = Vector3::new(
                (px as f64 - intrinsics.cx) / intrinsics.fx,
                (py as f64 - intrinsics.cy) / intrinsics.fy,
                1.0,
            );
            let denom = wall_normal_c.dot(&ray_c);
            let z_wall = -wall_d_c / denom;
            let p_c = ray_c * z_wall;
            let p_w_mm = cam_origin_wall_mm + r_wc * p_c;
            let wx = p_w_mm.x / MM_PER_IN;
            let wy = p_w_mm.y / MM_PER_IN;

            let in_wall = wx >= 0.0 && wx <= wall_w_in && wy >= 0.0 && wy <= wall_h_in;
            let mut color: [u8; 3] = if noisy_white_on_white {
                [236, 236, 233]
            } else {
                [226, 224, 218]
            };
            let mut offset_in = 0.0_f64; // + protrudes toward camera, - recessed
            let mut conf_val = 235u8;

            if !in_wall {
                color = [140, 140, 145];
                conf_val = 0;
            } else {
                let in_door = wx >= gt_door.0
                    && wx <= gt_door.0 + gt_door.2
                    && wy >= gt_door.1
                    && wy <= gt_door.1 + gt_door.3;
                let in_door_trim = !in_door
                    && wx >= gt_door.0 - gt_trim_w
                    && wx <= gt_door.0 + gt_door.2 + gt_trim_w
                    && wy >= gt_door.1
                    && wy <= gt_door.1 + gt_door.3 + gt_trim_w;
                let in_window = wx >= gt_window.0
                    && wx <= gt_window.0 + gt_window.2
                    && wy >= gt_window.1
                    && wy <= gt_window.1 + gt_window.3;
                let in_bookcase = wx >= gt_bookcase.0
                    && wx <= gt_bookcase.0 + gt_bookcase.2
                    && wy >= gt_bookcase.1
                    && wy <= gt_bookcase.1 + gt_bookcase.3;
                let in_baseboard = wy <= gt_baseboard_h && !in_door;

                if in_door {
                    offset_in = -2.5;
                    color = if noisy_white_on_white {
                        [228, 228, 224]
                    } else {
                        [150, 128, 108]
                    };
                } else if in_door_trim {
                    offset_in = 0.75;
                    color = if noisy_white_on_white {
                        [241, 241, 238]
                    } else {
                        [248, 248, 245]
                    };
                } else if in_window {
                    offset_in = -4.0;
                    // 4 columns x 3 rows glass-block mortar grid
                    let cell_w = gt_window.2 / 4.0;
                    let cell_h = gt_window.3 / 3.0;
                    let rel_x = wx - gt_window.0;
                    let rel_y = wy - gt_window.1;
                    let near_v_mortar = (1..4).any(|c| (rel_x - c as f64 * cell_w).abs() < 0.35);
                    let near_h_mortar = (1..3).any(|r| (rel_y - r as f64 * cell_h).abs() < 0.35);
                    if near_v_mortar || near_h_mortar {
                        color = [130, 134, 136];
                    } else {
                        color = if noisy_white_on_white {
                            [208, 218, 222]
                        } else {
                            [185, 212, 224]
                        };
                    }
                } else if in_bookcase {
                    offset_in = -10.0;
                    color = if noisy_white_on_white {
                        [215, 214, 210]
                    } else {
                        [122, 98, 78]
                    };
                } else if in_baseboard {
                    offset_in = 0.625;
                    color = if noisy_white_on_white {
                        // Classic hard white-on-white low RGB contrast!
                        [240, 240, 237]
                    } else {
                        [246, 246, 242]
                    };
                }

                // Partial small foreground object occluding a narrow slice of baseboard (noisy scene).
                if noisy_white_on_white && (52.0..59.0).contains(&wx) && wy <= 10.0 {
                    offset_in = 14.0;
                    color = [90, 95, 105];
                }
            }

            if noisy_white_on_white && in_wall {
                let n_rgb = (rng.next_gauss() * 2.0).round() as i32;
                for ch in &mut color {
                    *ch = (*ch as i32 + n_rgb).clamp(0, 255) as u8;
                }
                if rng.next_f64() < 0.08 {
                    conf_val = 40;
                }
            }

            // Shift ray depth consistently along the surface normal offset.
            let n_dot_ray = wall_normal_c.dot(&ray_c);
            let mut z_mm = (-(wall_d_c - offset_in * MM_PER_IN)) / n_dot_ray;
            if noisy_white_on_white && in_wall {
                z_mm += rng.next_gauss() * 3.0;
            }
            let z_u16 = if conf_val > 0 {
                z_mm.round().clamp(200.0, 12_000.0) as u16
            } else {
                0
            };

            rgb.put_pixel(px, py, Rgb(color));
            raw_depth_le.extend_from_slice(&z_u16.to_le_bytes());
            confidence.push(conf_val);
        }
    }

    let final_corners = if noisy_white_on_white {
        [
            Point2D::new(corners_rgb[0].x + 0.4, corners_rgb[0].y - 0.3),
            Point2D::new(corners_rgb[1].x - 0.3, corners_rgb[1].y + 0.4),
            Point2D::new(corners_rgb[2].x + 0.4, corners_rgb[2].y + 0.3),
            Point2D::new(corners_rgb[3].x - 0.4, corners_rgb[3].y - 0.3),
        ]
    } else {
        corners_rgb
    };

    SyntheticWallScene {
        rgb,
        raw_depth_le,
        confidence,
        intrinsics,
        corners_rgb: final_corners,
        wall_w_in,
        wall_h_in,
        gt_baseboard_h,
        gt_door,
        gt_trim_w,
        gt_window,
        gt_bookcase,
    }
}

fn box_mae(found: &SolvedFeature, gt: (f64, f64, f64, f64)) -> f64 {
    let e0 = (found.offset_in - gt.0).abs();
    let e1 = (found.bottom_in - gt.1).abs();
    let e2 = (found.width_in - gt.2).abs();
    let e3 = (found.height_in - gt.3).abs();
    (e0 + e1 + e2 + e3) * 0.25
}

fn find_feature_by_kind(features: &[SolvedFeature], kind: FeatureKind) -> &SolvedFeature {
    features
        .iter()
        .find(|f| f.kind == kind)
        .unwrap_or_else(|| panic!("expected feature {kind:?} in {features:?}"))
}

#[tokio::test]
async fn synthetic_clean_wall_meets_mae_under_0_35_in() {
    let scene = render_synthetic_wall(false);
    let homography = solve_wall_homography(
        &scene.corners_rgb,
        scene.wall_w_in,
        scene.wall_h_in,
        Some([0.0, -1.0]),
    )
    .expect("homography");
    let depth = fuse_raw_depth(
        &scene.raw_depth_le,
        &scene.confidence,
        scene.rgb.width(),
        scene.rgb.height(),
        scene.rgb.width(),
        scene.rgb.height(),
        &scene.intrinsics,
        &scene.corners_rgb,
    )
    .expect("depth fusion");
    let rect = rectify_wall(
        &scene.rgb,
        scene.wall_w_in,
        scene.wall_h_in,
        &homography.h_wall_to_img,
        Some(&depth),
    );

    let detector = EdgeDepthDetector;
    let out = detector
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[],
            allow_gemini: false,
        })
        .await
        .expect("detect");

    let bb = out.baseboard.expect("baseboard detected");
    let bb_err = (bb.height_in - scene.gt_baseboard_h).abs();
    let bb_prot = bb.protrusion_in.expect("protrusion");
    assert!((bb_prot - 0.625).abs() <= 0.2, "baseboard prot={bb_prot}");

    let door = find_feature_by_kind(&out.features, FeatureKind::Door);
    let window = find_feature_by_kind(&out.features, FeatureKind::GlassBlockWindow);
    let bookcase = find_feature_by_kind(&out.features, FeatureKind::Bookcase);

    let door_mae = box_mae(door, scene.gt_door);
    let win_mae = box_mae(window, scene.gt_window);
    let bc_mae = box_mae(bookcase, scene.gt_bookcase);
    let overall_mae = (bb_err + door_mae * 4.0 + win_mae * 4.0 + bc_mae * 4.0) / 13.0;

    println!(
        "CLEAN MAE={overall_mae:.3}\" (bb={bb_err:.3}\", door={door_mae:.3}\", win={win_mae:.3}\", bookcase={bc_mae:.3}\", trim={:?}, grid={:?}x{:?})",
        door.trim_width_in, window.grid_cols, window.grid_rows
    );

    assert!(overall_mae <= 0.35, "clean MAE {overall_mae:.3} > 0.35");
    assert!(bb_err <= 0.35, "clean baseboard error {bb_err:.3}");
    assert!(door_mae <= 0.35, "clean door MAE {door_mae:.3}");
    assert!(win_mae <= 0.35, "clean window MAE {win_mae:.3}");
    assert!(bc_mae <= 0.35, "clean bookcase MAE {bc_mae:.3}");
    assert_eq!((window.grid_cols, window.grid_rows), (Some(4), Some(3)));
    let trim = door.trim_width_in.expect("door casing trim width");
    assert!((trim - scene.gt_trim_w).abs() <= 0.45, "trim={trim}");
    assert!((door.depth_delta_in.unwrap() - (-2.5)).abs() <= 0.3);
    assert!((window.depth_delta_in.unwrap() - (-4.0)).abs() <= 0.3);
    assert!((bookcase.depth_delta_in.unwrap() - (-10.0)).abs() <= 0.3);
}

#[tokio::test]
async fn synthetic_noisy_white_on_white_wall_meets_mae_under_0_75_in() {
    let scene = render_synthetic_wall(true);
    let homography =
        solve_wall_homography(&scene.corners_rgb, scene.wall_w_in, scene.wall_h_in, None)
            .expect("homography");
    let depth = fuse_raw_depth(
        &scene.raw_depth_le,
        &scene.confidence,
        scene.rgb.width(),
        scene.rgb.height(),
        scene.rgb.width(),
        scene.rgb.height(),
        &scene.intrinsics,
        &scene.corners_rgb,
    )
    .expect("depth fusion");
    let rect = rectify_wall(
        &scene.rgb,
        scene.wall_w_in,
        scene.wall_h_in,
        &homography.h_wall_to_img,
        Some(&depth),
    );

    let detector = EdgeDepthDetector;
    let out = detector
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[],
            allow_gemini: false,
        })
        .await
        .expect("detect");

    let bb = out.baseboard.expect("white-on-white baseboard detected");
    let bb_err = (bb.height_in - scene.gt_baseboard_h).abs();

    let door = find_feature_by_kind(&out.features, FeatureKind::Door);
    let window = find_feature_by_kind(&out.features, FeatureKind::GlassBlockWindow);
    let bookcase = find_feature_by_kind(&out.features, FeatureKind::Bookcase);

    let door_mae = box_mae(door, scene.gt_door);
    let win_mae = box_mae(window, scene.gt_window);
    let bc_mae = box_mae(bookcase, scene.gt_bookcase);
    let overall_mae = (bb_err + door_mae * 4.0 + win_mae * 4.0 + bc_mae * 4.0) / 13.0;

    println!(
        "NOISY_WHITE MAE={overall_mae:.3}\" (bb={bb_err:.3}\", door={door_mae:.3}\", win={win_mae:.3}\", bookcase={bc_mae:.3}\")"
    );

    assert!(overall_mae <= 0.75, "noisy MAE {overall_mae:.3} > 0.75");
    assert!(bb_err <= 0.75, "noisy baseboard error {bb_err:.3}");
    assert!(door_mae <= 0.75, "noisy door MAE {door_mae:.3}");
    assert!(win_mae <= 0.75, "noisy window MAE {win_mae:.3}");
    assert!(bc_mae <= 0.75, "noisy bookcase MAE {bc_mae:.3}");
}

#[tokio::test]
async fn rough_hint_snapping_tightens_noisy_user_box() {
    let scene = render_synthetic_wall(true);
    let homography =
        solve_wall_homography(&scene.corners_rgb, scene.wall_w_in, scene.wall_h_in, None)
            .expect("homography");
    let depth = fuse_raw_depth(
        &scene.raw_depth_le,
        &scene.confidence,
        scene.rgb.width(),
        scene.rgb.height(),
        scene.rgb.width(),
        scene.rgb.height(),
        &scene.intrinsics,
        &scene.corners_rgb,
    )
    .expect("depth");
    let rect = rectify_wall(
        &scene.rgb,
        scene.wall_w_in,
        scene.wall_h_in,
        &homography.h_wall_to_img,
        Some(&depth),
    );

    // Intentionally off by ~2.0 inches on every side.
    let hint = RoughFeatureHint {
        kind: FeatureKind::Bookcase,
        label: Some("Built-in".to_string()),
        offset_in: Some(scene.gt_bookcase.0 - 2.0),
        bottom_in: Some(scene.gt_bookcase.1 + 1.8),
        width_in: Some(scene.gt_bookcase.2 + 3.5),
        height_in: Some(scene.gt_bookcase.3 - 3.0),
        box_2d: None,
        x: None,
        y: None,
        hinge_side: None,
        grid_cols: None,
        grid_rows: None,
        confidence: Some(0.6),
    };
    let out = EdgeDepthDetector
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[hint],
            allow_gemini: false,
        })
        .await
        .expect("detect");

    let snapped = out
        .features
        .iter()
        .find(|f| f.id == "hint-1")
        .expect("hint-1 present");
    let mae = box_mae(snapped, scene.gt_bookcase);
    assert!(mae <= 0.45, "snapped hint MAE {mae:.3} > 0.45");
}

type CapturedGeminiRequest = (Option<String>, String, Value);

#[derive(Clone)]
struct MockGeminiState {
    captured: Arc<Mutex<Vec<CapturedGeminiRequest>>>,
    fail_mode: bool,
}

#[tokio::test]
async fn gemini_detector_sends_high_res_minimal_thinking_and_falls_back_cleanly() {
    let captured = Arc::new(Mutex::new(Vec::new()));
    let mock_state = MockGeminiState {
        captured: Arc::clone(&captured),
        fail_mode: false,
    };

    let mock_app = Router::new()
        .route(
            "/models/{model_action}",
            post(
                |State(st): State<MockGeminiState>,
                 headers: HeaderMap,
                 axum::extract::Path(model_action): axum::extract::Path<String>,
                 Json(body): Json<Value>| async move {
                    let api_key = headers
                        .get("x-goog-api-key")
                        .and_then(|v| v.to_str().ok())
                        .map(|s| s.to_string());
                    st.captured
                        .lock()
                        .unwrap()
                        .push((api_key, model_action, body));
                    if st.fail_mode {
                        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({})));
                    }
                    let text_json = json!({
                        "features": [{
                            "kind": "door",
                            "label": "Entry door",
                            "box_2d": [160, 120, 1000, 355],
                            "hingeSide": "left",
                            "confidence": 0.92
                        }]
                    })
                    .to_string();
                    (
                        StatusCode::OK,
                        Json(json!({
                            "candidates": [{
                                "content": {
                                    "parts": [{ "text": text_json }]
                                }
                            }]
                        })),
                    )
                },
            ),
        )
        .with_state(mock_state);

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr: SocketAddr = listener.local_addr().expect("addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, mock_app).await;
    });

    let scene = render_synthetic_wall(false);
    let homography =
        solve_wall_homography(&scene.corners_rgb, scene.wall_w_in, scene.wall_h_in, None)
            .expect("homography");
    let depth = fuse_raw_depth(
        &scene.raw_depth_le,
        &scene.confidence,
        scene.rgb.width(),
        scene.rgb.height(),
        scene.rgb.width(),
        scene.rgb.height(),
        &scene.intrinsics,
        &scene.corners_rgb,
    )
    .expect("depth");
    let rect = rectify_wall(
        &scene.rgb,
        scene.wall_w_in,
        scene.wall_h_in,
        &homography.h_wall_to_img,
        Some(&depth),
    );

    let detector = GeminiVisionDetector::new(
        Some("test-gemini-key".to_string()),
        "gemini-3-flash-preview".to_string(),
        format!("http://{addr}/models"),
    );

    let out = detector
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[],
            allow_gemini: true,
        })
        .await
        .expect("gemini detect");
    assert_eq!(out.detector_used, "gemini:gemini-3-flash-preview");
    let door = find_feature_by_kind(&out.features, FeatureKind::Door);
    assert!(box_mae(door, scene.gt_door) <= 0.35);

    // Verify request contract and EXIF-free JPEG.
    {
        let log = captured.lock().unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].0.as_deref(), Some("test-gemini-key"));
        assert_eq!(log[0].1, "gemini-3-flash-preview:generateContent");
        let gen = &log[0].2["generationConfig"];
        assert_eq!(gen["mediaResolution"], "MEDIA_RESOLUTION_HIGH");
        assert_eq!(gen["thinkingConfig"]["thinkingLevel"], "MINIMAL");
        assert_eq!(gen["responseMimeType"], "application/json");
        let b64 = log[0].2["contents"][0]["parts"][1]["inlineData"]["data"]
            .as_str()
            .expect("jpeg b64");
        let jpg = BASE64_STD.decode(b64).expect("valid b64");
        assert_eq!(&jpg[..3], &[0xFF, 0xD8, 0xFF]);
        // Must not contain JPEG APP1 (EXIF/XMP) marker 0xFF 0xE1.
        assert!(!jpg.windows(2).any(|w| w == [0xFF, 0xE1]));
        // Ensure it decodes cleanly as JPEG.
        let mut cursor = Cursor::new(&jpg);
        let _ = image::ImageReader::with_format(&mut cursor, ImageFormat::Jpeg)
            .decode()
            .expect("decodes");
    }

    // Verify allow_gemini=false bypasses Gemini call completely.
    let offline = detector
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[],
            allow_gemini: false,
        })
        .await
        .expect("offline detect");
    assert_eq!(offline.detector_used, "edge_depth_v1");
    assert_eq!(captured.lock().unwrap().len(), 1);

    // Verify fallback when Gemini endpoint is unreachable.
    let broken = GeminiVisionDetector::new(
        Some("test-gemini-key".to_string()),
        "gemini-3-flash-preview".to_string(),
        "http://127.0.0.1:1/models".to_string(),
    );
    let fb = broken
        .detect(&DetectorInput {
            rectified: &rect,
            wall_id: WallId::North,
            rough_hints: &[],
            allow_gemini: true,
        })
        .await
        .expect("fallback detect");
    assert_eq!(fb.detector_used, "edge_depth_v1");
    assert!(fb
        .warnings
        .iter()
        .any(|w| w.to_lowercase().contains("fell back")));
}
