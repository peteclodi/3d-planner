use std::fs;
use std::io::Cursor;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::http::StatusCode;
use image::{ImageFormat, Rgb, RgbImage};
use reqwest::multipart;
use serde_json::Value;
use tokio::net::TcpListener;

use room_vision_solver::api::handoff::HandoffStore;
use room_vision_solver::api::routes::{build_router, AppState};
use room_vision_solver::api::security::{
    IpRateLimiter, JwksAppCheckVerifier, JwksFirebaseIdTokenVerifier,
};
use room_vision_solver::config::{AppConfig, MAX_HANDOFF_ENTRIES};
use room_vision_solver::detectors::edge_depth::EdgeDepthDetector;
use room_vision_solver::models::{
    FeatureKind, RoomScanBundle, SolvedWallResponse, SourceMode, WallId, WallSolveMetadata,
    SCHEMA_VERSION,
};

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../docs/schemas/fixtures")
        .join(name)
}

fn read_fixture(name: &str) -> String {
    let path = fixture_path(name);
    fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("failed to read fixture {}: {e}", path.display()))
}

async fn start_local_dev_server() -> SocketAddr {
    let mut cfg = AppConfig::for_local_test(0);
    cfg.allow_unverified_local_dev = true;
    cfg.rate_limit_per_min = 60;
    cfg.handoff_ttl_secs = 900;

    let verifier = Arc::new(JwksAppCheckVerifier::new(
        cfg.firebase_project_number.clone(),
        cfg.app_check_jwks_url.clone(),
    ));
    let id_token_verifier = Arc::new(JwksFirebaseIdTokenVerifier::new(
        cfg.firebase_project_id.clone(),
        cfg.id_token_jwks_url.clone(),
    ));
    let state = AppState {
        config: Arc::new(cfg),
        verifier,
        id_token_verifier,
        rate_limiter: IpRateLimiter::new(60),
        handoff: HandoffStore::new(900, MAX_HANDOFF_ENTRIES),
        detector: Arc::new(EdgeDepthDetector),
    };

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind 127.0.0.1");
    let addr = listener.local_addr().expect("local addr");
    let router = build_router(state);
    tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
    });
    addr
}

#[test]
fn golden_wall_solve_metadata_v1_deserializes_validates_and_round_trips() {
    let raw = read_fixture("wall-solve-metadata-v1.json");
    let expected: Value = serde_json::from_str(&raw).expect("valid fixture json");

    let meta: WallSolveMetadata =
        serde_json::from_str(&raw).expect("deserializes WallSolveMetadata");
    meta.validate().expect("passes WallSolveMetadata::validate");

    assert_eq!(meta.wall_id, WallId::North);
    assert_eq!(meta.source_mode, Some(SourceMode::ArcoreDepthFused));
    assert_eq!(meta.depth_coverage_ratio, Some(0.82));
    assert_eq!(meta.rough_hints.len(), 1);
    assert_eq!(meta.rough_hints[0].kind, FeatureKind::Door);
    assert_eq!(meta.rough_hints[0].x, Some(0.72));
    assert_eq!(meta.rough_hints[0].y, Some(0.58));

    let pose = meta.camera_pose.as_ref().expect("cameraPose present");
    assert_eq!(pose.pitch_deg, Some(1.15));
    assert_eq!(pose.roll_deg, Some(-0.57));

    // Verify quaternion-derived gravity matches explicit gravityInCamera direction.
    let up_explicit = pose.image_up_direction().expect("explicit gravity up");
    let mut quat_only_pose = pose.clone();
    quat_only_pose.gravity_in_camera = None;
    let up_from_quat = quat_only_pose
        .image_up_direction()
        .expect("quaternion-derived gravity up");
    let dot = up_explicit[0] * up_from_quat[0] + up_explicit[1] * up_from_quat[1];
    assert!(
        dot > 0.999,
        "expected quaternion-derived up {up_from_quat:?} to align with {up_explicit:?} (dot={dot})"
    );

    let round_trip_val = serde_json::to_value(&meta).expect("serialize to Value");
    assert_eq!(round_trip_val, expected);

    let reparsed: WallSolveMetadata =
        serde_json::from_value(round_trip_val).expect("reparse round-trip");
    assert_eq!(reparsed, meta);
}

#[test]
fn golden_solved_wall_response_v1_deserializes_validates_and_round_trips() {
    let raw = read_fixture("solved-wall-response-v1.json");
    let expected: Value = serde_json::from_str(&raw).expect("valid fixture json");

    let resp: SolvedWallResponse =
        serde_json::from_str(&raw).expect("deserializes SolvedWallResponse");
    resp.validate()
        .expect("passes SolvedWallResponse::validate");

    assert_eq!(resp.schema_version, SCHEMA_VERSION);
    assert_eq!(resp.source_mode, SourceMode::ArcoreDepthFused);
    assert_eq!(resp.wall.wall_id, WallId::North);
    assert_eq!(resp.wall.features.len(), 1);
    assert_eq!(resp.handoff_code.as_deref(), Some("AB3K7M"));

    let round_trip_val = serde_json::to_value(&resp).expect("serialize to Value");
    assert_eq!(round_trip_val, expected);

    let reparsed: SolvedWallResponse =
        serde_json::from_value(round_trip_val).expect("reparse round-trip");
    assert_eq!(reparsed, resp);
}

#[test]
fn golden_room_scan_bundle_v1_deserializes_validates_and_round_trips() {
    let raw = read_fixture("room-scan-bundle-v1.json");
    let expected: Value = serde_json::from_str(&raw).expect("valid fixture json");

    let bundle: RoomScanBundle = serde_json::from_str(&raw).expect("deserializes RoomScanBundle");
    bundle.validate().expect("passes RoomScanBundle::validate");

    assert_eq!(bundle.schema_version, SCHEMA_VERSION);
    assert_eq!(bundle.source_mode, SourceMode::ArcoreDepthFused);
    assert_eq!(bundle.walls.len(), 2);
    assert_eq!(bundle.walls[0].wall_id, WallId::North);
    assert_eq!(bundle.walls[1].wall_id, WallId::South);

    let round_trip_val = serde_json::to_value(&bundle).expect("serialize to Value");
    assert_eq!(round_trip_val, expected);

    let reparsed: RoomScanBundle =
        serde_json::from_value(round_trip_val).expect("reparse round-trip");
    assert_eq!(reparsed, bundle);
}

#[tokio::test]
async fn solve_wall_e2e_resolves_golden_metadata_tap_only_hint() {
    let addr = start_local_dev_server().await;
    let raw_meta = read_fixture("wall-solve-metadata-v1.json");
    let meta: WallSolveMetadata = serde_json::from_str(&raw_meta).expect("valid golden metadata");
    meta.validate().expect("valid");

    let img_w = meta.intrinsics.image_width.expect("imageWidth");
    let img_h = meta.intrinsics.image_height.expect("imageHeight");
    let depth_w = meta.depth_width.expect("depthWidth");
    let depth_h = meta.depth_height.expect("depthHeight");

    // Draw a high-contrast door centered around the golden tap hint (x=0.72, y=0.58)
    // inside the golden wall quad [(180,240), (1260,250), (1280,1680), (160,1690)].
    let door_x0 = (0.63 * img_w as f64) as u32;
    let door_x1 = (0.81 * img_w as f64) as u32;
    let door_y0 = (0.25 * img_h as f64) as u32;
    let door_y1 = (0.88 * img_h as f64) as u32;
    let bb_y0 = (0.84 * img_h as f64) as u32;

    let rgb_img = RgbImage::from_fn(img_w, img_h, |x, y| {
        if x >= door_x0 && x <= door_x1 && y >= door_y0 && y <= door_y1 {
            Rgb([110, 92, 76])
        } else if y >= bb_y0 {
            Rgb([248, 248, 244])
        } else {
            Rgb([224, 222, 216])
        }
    });
    let mut jpg = Vec::new();
    rgb_img
        .write_to(&mut Cursor::new(&mut jpg), ImageFormat::Jpeg)
        .expect("encode jpeg");

    let mut raw_depth = Vec::with_capacity((depth_w * depth_h * 2) as usize);
    let mut conf = Vec::with_capacity((depth_w * depth_h) as usize);
    for dy in 0..depth_h {
        let ny = (dy as f64 + 0.5) / depth_h as f64;
        for dx in 0..depth_w {
            let nx = (dx as f64 + 0.5) / depth_w as f64;
            let mut z_mm = 3000u16;
            if (0.63..=0.81).contains(&nx) && (0.25..=0.88).contains(&ny) {
                z_mm = 3064; // ~2.5 in recessed door
            } else if ny >= 0.84 {
                z_mm = 2984; // protruding baseboard
            }
            raw_depth.extend_from_slice(&z_mm.to_le_bytes());
            conf.push(240);
        }
    }

    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(jpg)
                .file_name("wall.jpg")
                .mime_str("image/jpeg")
                .unwrap(),
        )
        .part(
            "rawDepth16",
            multipart::Part::bytes(raw_depth)
                .file_name("depth.raw")
                .mime_str("application/octet-stream")
                .unwrap(),
        )
        .part(
            "depthConfidence",
            multipart::Part::bytes(conf)
                .file_name("conf.raw")
                .mime_str("application/octet-stream")
                .unwrap(),
        )
        .text("metadata", raw_meta);

    let client = reqwest::Client::new();
    let resp = client
        .post(format!("http://{addr}/api/vision/v1/solve-wall"))
        .multipart(form)
        .send()
        .await
        .expect("solve-wall request");
    assert_eq!(resp.status(), StatusCode::OK);

    let solved: SolvedWallResponse = resp.json().await.expect("parse SolvedWallResponse");
    solved.validate().expect("response passes validate()");
    assert_eq!(solved.schema_version, SCHEMA_VERSION);
    assert_eq!(solved.source_mode, SourceMode::ArcoreDepthFused);
    assert_eq!(solved.wall.wall_id, WallId::North);

    let hint_door = solved
        .wall
        .features
        .iter()
        .find(|f| f.id == "hint-1")
        .unwrap_or_else(|| {
            panic!(
                "expected resolved tap hint 'hint-1' in {:?}",
                solved.wall.features
            )
        });
    assert_eq!(hint_door.kind, FeatureKind::Door);
    assert_eq!(hint_door.label.as_deref(), Some("Entry Door"));
    assert!(
        hint_door.offset_in >= 80.0 && hint_door.offset_in <= 115.0,
        "unexpected door offset_in={}",
        hint_door.offset_in
    );
    assert!(
        hint_door.width_in >= 20.0 && hint_door.width_in <= 45.0,
        "unexpected door width_in={}",
        hint_door.width_in
    );
    assert!(
        hint_door.height_in >= 60.0 && hint_door.height_in <= 96.0,
        "unexpected door height_in={}",
        hint_door.height_in
    );
    assert!(
        hint_door.bottom_in <= 2.0,
        "expected floor-anchored door, got bottom_in={}",
        hint_door.bottom_in
    );
}
