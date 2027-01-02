use std::io::Cursor;
use std::net::SocketAddr;
use std::sync::{Arc, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use image::{ImageFormat, Rgb, RgbImage};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use rand::rngs::OsRng;
use reqwest::multipart;
use rsa::pkcs8::EncodePrivateKey;
use rsa::traits::PublicKeyParts;
use rsa::RsaPrivateKey;
use serde::Serialize;
use serde_json::{json, Value};
use tokio::net::TcpListener;

use room_vision_solver::api::handoff::HandoffStore;
use room_vision_solver::api::routes::{build_router, AppState};
use room_vision_solver::api::security::{
    IpRateLimiter, JwksAppCheckVerifier, JwksFirebaseIdTokenVerifier,
};
use room_vision_solver::config::{AppConfig, DEFAULT_FIREBASE_PROJECT_ID, MAX_HANDOFF_ENTRIES};
use room_vision_solver::detectors::edge_depth::EdgeDepthDetector;
use room_vision_solver::models::{
    RoomDimsIn, RoomScanBundle, SolvedWall, SourceMode, WallId, SCHEMA_VERSION,
};

struct TestKeypair {
    priv_pem: String,
    n_b64: String,
    e_b64: String,
    kid: String,
}

fn test_keypair() -> &'static TestKeypair {
    static KEY: OnceLock<TestKeypair> = OnceLock::new();
    KEY.get_or_init(|| {
        let priv_key = RsaPrivateKey::new(&mut OsRng, 2048).expect("rsa keygen");
        let priv_pem = priv_key
            .to_pkcs8_pem(rsa::pkcs8::LineEnding::LF)
            .expect("pem")
            .to_string();
        let n_b64 = URL_SAFE_NO_PAD.encode(priv_key.n().to_bytes_be());
        let e_b64 = URL_SAFE_NO_PAD.encode(priv_key.e().to_bytes_be());
        TestKeypair {
            priv_pem,
            n_b64,
            e_b64,
            kid: "test-kid-1".to_string(),
        }
    })
}

async fn start_mock_jwks() -> String {
    let kp = test_keypair();
    let jwks = json!({
        "keys": [{
            "kty": "RSA",
            "use": "sig",
            "alg": "RS256",
            "kid": kp.kid,
            "n": kp.n_b64,
            "e": kp.e_b64
        }]
    });
    let app = Router::new().route(
        "/jwks",
        get(move || {
            let body = jwks.clone();
            async move { Json(body) }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind jwks");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    format!("http://{addr}/jwks")
}

async fn start_test_server(
    jwks_url: String,
    allow_local_dev: bool,
    rate_limit_per_min: u32,
    handoff_ttl_secs: u64,
) -> SocketAddr {
    start_test_server_with_opts(
        jwks_url,
        allow_local_dev,
        rate_limit_per_min,
        handoff_ttl_secs,
        false,
        false,
    )
    .await
}

async fn start_test_server_with_opts(
    jwks_url: String,
    allow_local_dev: bool,
    rate_limit_per_min: u32,
    handoff_ttl_secs: u64,
    trust_forwarded_for: bool,
    require_both_auth_and_app_check: bool,
) -> SocketAddr {
    let mut cfg = AppConfig::for_local_test(0);
    cfg.firebase_project_number = "1066749991133".to_string();
    cfg.firebase_project_id = DEFAULT_FIREBASE_PROJECT_ID.to_string();
    cfg.allow_unverified_local_dev = allow_local_dev;
    cfg.require_both_auth_and_app_check = require_both_auth_and_app_check;
    cfg.rate_limit_per_min = rate_limit_per_min;
    cfg.handoff_ttl_secs = handoff_ttl_secs;
    cfg.app_check_jwks_url = jwks_url.clone();
    cfg.id_token_jwks_url = jwks_url.clone();
    cfg.trust_forwarded_for = trust_forwarded_for;

    let verifier = Arc::new(JwksAppCheckVerifier::new(
        cfg.firebase_project_number.clone(),
        jwks_url.clone(),
    ));
    let id_token_verifier = Arc::new(JwksFirebaseIdTokenVerifier::new(
        cfg.firebase_project_id.clone(),
        jwks_url,
    ));
    let state = AppState {
        config: Arc::new(cfg),
        verifier,
        id_token_verifier,
        rate_limiter: IpRateLimiter::new(rate_limit_per_min),
        handoff: HandoffStore::new(handoff_ttl_secs, MAX_HANDOFF_ENTRIES),
        detector: Arc::new(EdgeDepthDetector),
    };
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind server");
    let addr = listener.local_addr().expect("addr");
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

#[derive(Serialize)]
struct Claims {
    aud: Vec<String>,
    iss: String,
    sub: String,
    exp: u64,
}

#[derive(Serialize)]
struct IdTokenClaims {
    aud: String,
    iss: String,
    sub: String,
    exp: u64,
    iat: u64,
    email_verified: bool,
}

fn sign_rs256_id_token(
    aud: &str,
    iss: &str,
    sub: &str,
    iat_offset_secs: i64,
    exp_offset_secs: i64,
) -> String {
    let kp = test_keypair();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(kp.kid.clone());
    let claims = IdTokenClaims {
        aud: aud.to_string(),
        iss: iss.to_string(),
        sub: sub.to_string(),
        iat: (now + iat_offset_secs).max(0) as u64,
        exp: (now + exp_offset_secs).max(0) as u64,
        email_verified: true,
    };
    let key = EncodingKey::from_rsa_pem(kp.priv_pem.as_bytes()).expect("enc key");
    encode(&header, &claims, &key).expect("encode id jwt")
}

fn valid_id_token(uid: &str) -> String {
    sign_rs256_id_token(
        DEFAULT_FIREBASE_PROJECT_ID,
        &format!("https://securetoken.google.com/{DEFAULT_FIREBASE_PROJECT_ID}"),
        uid,
        -10,
        600,
    )
}

fn sign_rs256_token(aud: &str, iss: &str, exp_offset_secs: i64) -> String {
    let kp = test_keypair();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(kp.kid.clone());
    let claims = Claims {
        aud: vec![aud.to_string()],
        iss: iss.to_string(),
        sub: "1:1066749991133:android:abcdef".to_string(),
        exp: (now + exp_offset_secs).max(0) as u64,
    };
    let key = EncodingKey::from_rsa_pem(kp.priv_pem.as_bytes()).expect("enc key");
    encode(&header, &claims, &key).expect("encode jwt")
}

fn valid_token() -> String {
    sign_rs256_token(
        "projects/1066749991133",
        "https://firebaseappcheck.googleapis.com/1066749991133",
        600,
    )
}

fn valid_bundle() -> RoomScanBundle {
    RoomScanBundle {
        schema_version: SCHEMA_VERSION,
        scan_id: Some("sec-scan-1".to_string()),
        created_at: Some("2026-12-29T00:00:00Z".to_string()),
        source_mode: SourceMode::PhotoOnly,
        device_model: Some("Pixel 10a".to_string()),
        room_dims_in: RoomDimsIn {
            width: 120.0,
            length: 144.0,
            ceiling_h: 96.0,
            knee_wall_h: None,
        },
        walls: vec![SolvedWall {
            wall_id: WallId::North,
            wall_width_in: 144.0,
            wall_height_in: 96.0,
            scale_px_per_in: 10.0,
            reprojection_error_px: 0.1,
            depth_coverage_ratio: None,
            detector_used: Some("edge_depth_v1".to_string()),
            baseboard: None,
            features: vec![],
            warnings: None,
            sampled_wall_color_hex: None,
            sampled_trim_color_hex: None,
            estimated_roughness: None,
            color_confidence: None,
        }],
        perimeter_vertices_in: None,
        loop_closure_error_in: None,
        tape_calibrated: None,
        sampled_materials: None,
    }
}

fn make_jpeg_with_exif_marker(w: u32, h: u32) -> Vec<u8> {
    let img = RgbImage::from_fn(w, h, |x, y| {
        if y > (h * 9) / 10 {
            Rgb([245, 245, 240])
        } else if (x > w / 4) && (x < w / 2) && (y > h / 5) {
            Rgb([140, 120, 100])
        } else {
            Rgb([220, 220, 215])
        }
    });
    let mut raw = Vec::new();
    img.write_to(&mut Cursor::new(&mut raw), ImageFormat::Jpeg)
        .expect("encode jpeg");
    // Inject a synthetic APP1 EXIF GPS segment right after SOI (0xFF 0xD8).
    let exif_payload = b"Exif\0\0FAKE_GPS_LAT_LON_40.7128_-74.0060";
    let seg_len = (exif_payload.len() + 2) as u16;
    let mut out = Vec::with_capacity(raw.len() + exif_payload.len() + 4);
    out.extend_from_slice(&raw[..2]);
    out.push(0xFF);
    out.push(0xE1);
    out.extend_from_slice(&seg_len.to_be_bytes());
    out.extend_from_slice(exif_payload);
    out.extend_from_slice(&raw[2..]);
    out
}

#[tokio::test]
async fn healthz_and_security_headers_are_present() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 900).await;
    let client = reqwest::Client::new();
    let resp = client
        .get(format!("http://{addr}/api/vision/healthz"))
        .send()
        .await
        .expect("healthz");
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get("x-content-type-options").unwrap(),
        "nosniff"
    );
    assert_eq!(resp.headers().get("cache-control").unwrap(), "no-store");
    assert_eq!(resp.headers().get("x-frame-options").unwrap(), "DENY");
    let body: Value = resp.json().await.expect("json");
    assert_eq!(body["status"], "ok");
    assert_eq!(body["geminiEnabled"], false);
}

#[tokio::test]
async fn rejects_missing_and_forged_app_check_jwts() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 900).await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/api/vision/v1/handoff/AAAAAA");

    // Missing token -> 401
    let r = client.get(&url).send().await.expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // alg: none forged token -> 401
    let hdr_none = URL_SAFE_NO_PAD.encode(br#"{"alg":"none","typ":"JWT"}"#);
    let body_none = URL_SAFE_NO_PAD.encode(
        br#"{"aud":["projects/1066749991133"],"iss":"https://firebaseappcheck.googleapis.com/1066749991133","sub":"evil","exp":9999999999}"#,
    );
    let alg_none = format!("{hdr_none}.{body_none}.");
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", alg_none)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // HS256 forged token -> 401
    let hs = encode(
        &Header::new(Algorithm::HS256),
        &Claims {
            aud: vec!["projects/1066749991133".to_string()],
            iss: "https://firebaseappcheck.googleapis.com/1066749991133".to_string(),
            sub: "evil".to_string(),
            exp: 9_999_999_999,
        },
        &EncodingKey::from_secret(b"symmetric-secret"),
    )
    .expect("hs");
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", hs)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // Wrong aud -> 401
    let bad_aud = sign_rs256_token(
        "projects/999999",
        "https://firebaseappcheck.googleapis.com/1066749991133",
        600,
    );
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", bad_aud)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // Wrong iss -> 401
    let bad_iss = sign_rs256_token(
        "projects/1066749991133",
        "https://evil.example/1066749991133",
        600,
    );
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", bad_iss)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // Expired -> 401
    let expired = sign_rs256_token(
        "projects/1066749991133",
        "https://firebaseappcheck.googleapis.com/1066749991133",
        -300,
    );
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", expired)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // Valid RS256 -> passes auth and hits 404 (unknown code)
    let r = client
        .get(&url)
        .header("x-firebase-appcheck", valid_token())
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn upload_guards_enforce_415_413_and_422() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, true, 60, 900).await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/api/vision/v1/solve-wall");

    let valid_meta = json!({
        "wallId": "north",
        "roomDimsIn": { "width": 120.0, "length": 144.0, "ceilingH": 96.0 },
        "intrinsics": { "fx": 800.0, "fy": 800.0, "cx": 160.0, "cy": 120.0 },
        "wallCornerPixels": [
            { "x": 20.0, "y": 20.0 },
            { "x": 300.0, "y": 20.0 },
            { "x": 300.0, "y": 220.0 },
            { "x": 20.0, "y": 220.0 }
        ]
    })
    .to_string();

    // 1. Invalid magic bytes -> 415
    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(b"GIF89aFAKEIMAGE".to_vec())
                .file_name("fake.jpg")
                .mime_str("image/jpeg")
                .unwrap(),
        )
        .text("metadata", valid_meta.clone());
    let r = client.post(&url).multipart(form).send().await.expect("req");
    assert_eq!(r.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);

    // 2. Oversized RGB (> 10 MB) -> 413
    let mut big = vec![0xFFu8, 0xD8, 0xFF, 0xE0];
    big.resize(10 * 1024 * 1024 + 1024, 0u8);
    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(big)
                .file_name("huge.jpg")
                .mime_str("image/jpeg")
                .unwrap(),
        )
        .text("metadata", valid_meta.clone());
    let r = client.post(&url).multipart(form).send().await.expect("req");
    assert_eq!(r.status(), StatusCode::PAYLOAD_TOO_LARGE);

    // 3. PNG decompression bomb (> 16 MP header with valid CRC) -> 422 PIXEL_LIMIT_EXCEEDED
    let mut bomb = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::with_capacity(17);
    ihdr.extend_from_slice(b"IHDR");
    ihdr.extend_from_slice(&5000u32.to_be_bytes());
    ihdr.extend_from_slice(&5000u32.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    let mut crc = 0xFFFF_FFFFu32;
    for &b in &ihdr {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xEDB8_8320 & (crc & 1).wrapping_neg());
        }
    }
    bomb.extend_from_slice(&13u32.to_be_bytes());
    bomb.extend_from_slice(&ihdr);
    bomb.extend_from_slice(&(!crc).to_be_bytes());
    // Minimal IDAT + IEND chunks so PNG header validation reaches the pixel-count check.
    let crc32_chunk = |data: &[u8]| -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &b in data {
            c ^= b as u32;
            for _ in 0..8 {
                c = (c >> 1) ^ (0xEDB8_8320 & (c & 1).wrapping_neg());
            }
        }
        !c
    };
    bomb.extend_from_slice(&0u32.to_be_bytes());
    bomb.extend_from_slice(b"IDAT");
    bomb.extend_from_slice(&crc32_chunk(b"IDAT").to_be_bytes());
    bomb.extend_from_slice(&0u32.to_be_bytes());
    bomb.extend_from_slice(b"IEND");
    bomb.extend_from_slice(&crc32_chunk(b"IEND").to_be_bytes());
    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(bomb)
                .file_name("bomb.png")
                .mime_str("image/png")
                .unwrap(),
        )
        .text("metadata", valid_meta);
    let r = client.post(&url).multipart(form).send().await.expect("req");
    assert_eq!(r.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let bomb_body: Value = r.json().await.expect("json");
    assert_eq!(bomb_body["code"], "PIXEL_LIMIT_EXCEEDED");

    // 4. Collinear wall quad -> 422
    let collinear_meta = json!({
        "wallId": "north",
        "roomDimsIn": { "width": 120.0, "length": 144.0, "ceilingH": 96.0 },
        "intrinsics": { "fx": 800.0, "fy": 800.0, "cx": 160.0, "cy": 120.0 },
        "wallCornerPixels": [
            { "x": 10.0, "y": 50.0 },
            { "x": 100.0, "y": 50.0 },
            { "x": 200.0, "y": 50.0 },
            { "x": 300.0, "y": 50.0 }
        ]
    })
    .to_string();
    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(make_jpeg_with_exif_marker(320, 240))
                .file_name("wall.jpg")
                .mime_str("image/jpeg")
                .unwrap(),
        )
        .text("metadata", collinear_meta);
    let r = client.post(&url).multipart(form).send().await.expect("req");
    assert_eq!(r.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn rate_limiter_returns_429_and_retry_after() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, true, 3, 900).await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/api/vision/v1/handoff/AAAAAA");

    for _ in 0..3 {
        let r = client.get(&url).send().await.expect("req");
        assert_eq!(r.status(), StatusCode::NOT_FOUND);
    }
    let blocked = client.get(&url).send().await.expect("req");
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(blocked.headers().get("retry-after").is_some());
}

#[tokio::test]
async fn handoff_round_trip_caps_and_expiry_and_method_allowlist() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 1).await;
    let client = reqwest::Client::new();
    let tok = valid_token();
    let base = format!("http://{addr}/api/vision/v1/handoff");

    // Disallowed HTTP method -> 405
    let r = client
        .delete(&base)
        .header("x-firebase-appcheck", &tok)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::METHOD_NOT_ALLOWED);

    // Oversized JSON (> 64 KB) -> 413
    let r = client
        .post(&base)
        .header("x-firebase-appcheck", &tok)
        .header("content-type", "application/json")
        .body(vec![b' '; 65 * 1024])
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::PAYLOAD_TOO_LARGE);

    // Invalid schema -> 422
    let r = client
        .post(&base)
        .header("x-firebase-appcheck", &tok)
        .json(&json!({ "schemaVersion": 99 }))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // Valid bundle -> 201 + fetch -> 200 -> expires -> 404
    let r = client
        .post(&base)
        .header("x-firebase-appcheck", &tok)
        .json(&valid_bundle())
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::CREATED);
    let created: Value = r.json().await.expect("json");
    let code = created["code"].as_str().expect("code");
    assert_eq!(code.len(), 6);

    let dashed = format!("{}-{}", code[..3].to_lowercase(), &code[3..]);
    let fetched = client
        .get(format!("{base}/{dashed}"))
        .header("x-firebase-appcheck", &tok)
        .send()
        .await
        .expect("get");
    assert_eq!(fetched.status(), StatusCode::OK);
    let body: RoomScanBundle = fetched.json().await.expect("bundle");
    assert_eq!(body.scan_id.as_deref(), Some("sec-scan-1"));

    tokio::time::sleep(std::time::Duration::from_millis(1150)).await;
    let expired = client
        .get(format!("{base}/{code}"))
        .header("x-firebase-appcheck", &tok)
        .send()
        .await
        .expect("get expired");
    assert_eq!(expired.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn solve_wall_end_to_end_strips_exif_and_creates_handoff() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 900).await;
    let client = reqwest::Client::new();
    let tok = valid_token();

    let w = 320u32;
    let h = 240u32;
    let jpg = make_jpeg_with_exif_marker(w, h);
    let mut raw_depth = Vec::with_capacity((w * h * 2) as usize);
    let mut conf = Vec::with_capacity((w * h) as usize);
    for y in 0..h {
        for x in 0..w {
            let mut z = 3000u16;
            if y >= 224 {
                z = 2984; // baseboard
            }
            if (80..150).contains(&x) && (45..240).contains(&y) {
                z = 3064; // recessed door
            }
            raw_depth.extend_from_slice(&z.to_le_bytes());
            conf.push(240);
        }
    }

    let meta = json!({
        "wallId": "north",
        "roomDimsIn": { "width": 120.0, "length": 144.0, "ceilingH": 96.0 },
        "intrinsics": { "fx": 300.0, "fy": 300.0, "cx": 160.0, "cy": 120.0 },
        "wallCornerPixels": [
            { "x": 10.0, "y": 10.0 },
            { "x": 310.0, "y": 10.0 },
            { "x": 310.0, "y": 230.0 },
            { "x": 10.0, "y": 230.0 }
        ],
        "deviceModel": "Pixel 10a",
        "depthWidth": w,
        "depthHeight": h
    })
    .to_string();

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
        .text("metadata", meta);

    let resp = client
        .post(format!("http://{addr}/api/vision/v1/solve-wall"))
        .header("x-firebase-appcheck", &tok)
        .multipart(form)
        .send()
        .await
        .expect("solve-wall");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.expect("json");
    assert_eq!(body["schemaVersion"], 1);
    assert_eq!(body["sourceMode"], "arcore_depth_fused");
    assert_eq!(body["wall"]["detectorUsed"], "edge_depth_v1");
    assert!(!body.to_string().contains("FAKE_GPS"));
    let code = body["handoffCode"].as_str().expect("handoffCode");

    let fetched = client
        .get(format!("http://{addr}/api/vision/v1/handoff/{code}"))
        .header("x-firebase-appcheck", &tok)
        .send()
        .await
        .expect("fetch handoff");
    assert_eq!(fetched.status(), StatusCode::OK);
    let bundle: RoomScanBundle = fetched.json().await.expect("bundle");
    bundle.validate().expect("schema valid");
}

#[tokio::test]
async fn firebase_id_token_rejects_forged_expired_future_iat_and_malformed_schemes() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 900).await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/api/vision/v1/handoff/AAAAAA");
    let valid_iss = format!("https://securetoken.google.com/{DEFAULT_FIREBASE_PROJECT_ID}");

    // 1. alg: none forged ID token -> 401 ID_TOKEN_INVALID
    let hdr_none = URL_SAFE_NO_PAD.encode(br#"{"alg":"none","typ":"JWT"}"#);
    let body_none = URL_SAFE_NO_PAD.encode(
        format!(
            r#"{{"aud":"{DEFAULT_FIREBASE_PROJECT_ID}","iss":"{valid_iss}","sub":"uid_evil","iat":1000,"exp":9999999999}}"#
        )
        .as_bytes(),
    );
    let alg_none = format!("{hdr_none}.{body_none}.");
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {alg_none}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    let body: Value = r.json().await.expect("json");
    assert_eq!(body["code"], "ID_TOKEN_INVALID");

    // 2. HS256 algorithm confusion -> 401 ID_TOKEN_INVALID
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let hs = encode(
        &Header::new(Algorithm::HS256),
        &IdTokenClaims {
            aud: DEFAULT_FIREBASE_PROJECT_ID.to_string(),
            iss: valid_iss.clone(),
            sub: "uid_evil".to_string(),
            iat: now.saturating_sub(10),
            exp: now + 600,
            email_verified: true,
        },
        &EncodingKey::from_secret(b"symmetric-secret"),
    )
    .expect("hs");
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {hs}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // 3. Wrong aud -> 401
    let bad_aud = sign_rs256_id_token("wrong-project-id", &valid_iss, "uid_1", -10, 600);
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {bad_aud}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // 4. Wrong iss -> 401
    let bad_iss = sign_rs256_id_token(
        DEFAULT_FIREBASE_PROJECT_ID,
        "https://evil.example/three-d-planner-c9d93",
        "uid_1",
        -10,
        600,
    );
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {bad_iss}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // 5. Expired exp -> 401
    let expired = sign_rs256_id_token(DEFAULT_FIREBASE_PROJECT_ID, &valid_iss, "uid_1", -600, -300);
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {expired}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // 6. Future iat (> 30s leeway) -> 401
    let future_iat =
        sign_rs256_id_token(DEFAULT_FIREBASE_PROJECT_ID, &valid_iss, "uid_1", 300, 900);
    let r = client
        .get(&url)
        .header("authorization", format!("Bearer {future_iat}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);

    // 7. Malformed Authorization schemes -> 401 ID_TOKEN_INVALID
    for malformed in [
        "Basic dXNlcjpwYXNz",
        "Bearer",
        "Bearer   ",
        "Token abc.def.ghi",
    ] {
        let r = client
            .get(&url)
            .header("authorization", malformed)
            .send()
            .await
            .expect("req");
        assert_eq!(
            r.status(),
            StatusCode::UNAUTHORIZED,
            "scheme {malformed:?} must fail with 401"
        );
        let err: Value = r.json().await.expect("json");
        assert_eq!(err["code"], "ID_TOKEN_INVALID");
    }

    // 8. Valid RS256 Bearer token alone (case-insensitive scheme) -> passes auth to 404
    let good = valid_id_token("uid_valid_user");
    let r = client
        .get(&url)
        .header("authorization", format!("bearer {good}"))
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn forged_bearer_fails_closed_even_with_valid_app_check_or_local_dev() {
    let jwks = start_mock_jwks().await;
    let strict_addr = start_test_server(jwks.clone(), false, 60, 900).await;
    let dev_addr = start_test_server(jwks.clone(), true, 60, 900).await;
    let both_addr = start_test_server_with_opts(jwks, false, 60, 900, false, true).await;
    let client = reqwest::Client::new();
    let good_ac = valid_token();
    let good_id = valid_id_token("uid_combo");

    // Forged Bearer + valid App Check -> 401 ID_TOKEN_INVALID (fail closed!)
    let r = client
        .get(format!("http://{strict_addr}/api/vision/v1/handoff/AAAAAA"))
        .header("authorization", "Bearer not.a.valid.jwt")
        .header("x-firebase-appcheck", &good_ac)
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    let body: Value = r.json().await.expect("json");
    assert_eq!(body["code"], "ID_TOKEN_INVALID");

    // Forged Bearer + local dev bypass enabled -> still 401 ID_TOKEN_INVALID!
    let r = client
        .get(format!("http://{dev_addr}/api/vision/v1/handoff/AAAAAA"))
        .header("authorization", "Bearer forged.jwt.here")
        .send()
        .await
        .expect("req");
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    let body: Value = r.json().await.expect("json");
    assert_eq!(body["code"], "ID_TOKEN_INVALID");

    // require_both_auth_and_app_check=true enforces BOTH credentials
    let only_id = client
        .get(format!("http://{both_addr}/api/vision/v1/handoff/AAAAAA"))
        .header("authorization", format!("Bearer {good_id}"))
        .send()
        .await
        .expect("req");
    assert_eq!(only_id.status(), StatusCode::UNAUTHORIZED);

    let only_ac = client
        .get(format!("http://{both_addr}/api/vision/v1/handoff/AAAAAA"))
        .header("x-firebase-appcheck", &good_ac)
        .send()
        .await
        .expect("req");
    assert_eq!(only_ac.status(), StatusCode::UNAUTHORIZED);

    let both_ok = client
        .get(format!("http://{both_addr}/api/vision/v1/handoff/AAAAAA"))
        .header("authorization", format!("Bearer {good_id}"))
        .header("x-firebase-appcheck", &good_ac)
        .send()
        .await
        .expect("req");
    assert_eq!(both_ok.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn rate_limiter_enforces_per_uid_cap_across_distinct_xff_ips() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server_with_opts(jwks, false, 3, 900, true, false).await;
    let client = reqwest::Client::new();
    let url = format!("http://{addr}/api/vision/v1/handoff/AAAAAA");
    let tok_a = valid_id_token("uid_burst_a");
    let tok_b = valid_id_token("uid_burst_b");

    // 3 requests from uid_A across 3 distinct XFF IPs all pass rate limit (404)
    for ip in ["198.51.100.1", "198.51.100.2", "198.51.100.3"] {
        let r = client
            .get(&url)
            .header("authorization", format!("Bearer {tok_a}"))
            .header("x-forwarded-for", ip)
            .send()
            .await
            .expect("req");
        assert_eq!(r.status(), StatusCode::NOT_FOUND);
    }

    // 4th request from uid_A on a 4th distinct IP -> 429 RATE_LIMITED + Retry-After
    let blocked = client
        .get(&url)
        .header("authorization", format!("Bearer {tok_a}"))
        .header("x-forwarded-for", "198.51.100.4")
        .send()
        .await
        .expect("req");
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(blocked.headers().get("retry-after").is_some());
    let body: Value = blocked.json().await.expect("json");
    assert_eq!(body["code"], "RATE_LIMITED");

    // Different uid on another IP is unaffected
    let other_uid = client
        .get(&url)
        .header("authorization", format!("Bearer {tok_b}"))
        .header("x-forwarded-for", "198.51.100.5")
        .send()
        .await
        .expect("req");
    assert_eq!(other_uid.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn owner_scoped_handoff_prevents_idor_and_preserves_anonymous_handoffs() {
    let jwks = start_mock_jwks().await;
    let addr = start_test_server(jwks, false, 60, 900).await;
    let client = reqwest::Client::new();
    let base = format!("http://{addr}/api/vision/v1/handoff");
    let ac = valid_token();
    let tok_a = valid_id_token("uid_owner_a");
    let tok_b = valid_id_token("uid_attacker_b");

    // uid_A creates an owner-scoped handoff
    let create_resp = client
        .post(&base)
        .header("authorization", format!("Bearer {tok_a}"))
        .json(&valid_bundle())
        .send()
        .await
        .expect("create");
    assert_eq!(create_resp.status(), StatusCode::CREATED);
    let created: Value = create_resp.json().await.expect("json");
    let code = created["code"].as_str().expect("code");

    // Unauthenticated (App-Check-only) caller -> 401 ID_TOKEN_REQUIRED
    let anon_get = client
        .get(format!("{base}/{code}"))
        .header("x-firebase-appcheck", &ac)
        .send()
        .await
        .expect("anon get");
    assert_eq!(anon_get.status(), StatusCode::UNAUTHORIZED);
    let anon_body: Value = anon_get.json().await.expect("json");
    assert_eq!(anon_body["code"], "ID_TOKEN_REQUIRED");

    // Different authenticated user uid_B -> 403 HANDOFF_FORBIDDEN
    let other_get = client
        .get(format!("{base}/{code}"))
        .header("authorization", format!("Bearer {tok_b}"))
        .send()
        .await
        .expect("other get");
    assert_eq!(other_get.status(), StatusCode::FORBIDDEN);
    let other_body: Value = other_get.json().await.expect("json");
    assert_eq!(other_body["code"], "HANDOFF_FORBIDDEN");

    // Owner uid_A -> 200 OK
    let owner_get = client
        .get(format!("{base}/{code}"))
        .header("authorization", format!("Bearer {tok_a}"))
        .send()
        .await
        .expect("owner get");
    assert_eq!(owner_get.status(), StatusCode::OK);
    let fetched: RoomScanBundle = owner_get.json().await.expect("bundle");
    assert_eq!(fetched.scan_id.as_deref(), Some("sec-scan-1"));

    // Anonymous handoff (created with App Check only) remains readable by authorized callers
    let anon_create = client
        .post(&base)
        .header("x-firebase-appcheck", &ac)
        .json(&valid_bundle())
        .send()
        .await
        .expect("anon create");
    assert_eq!(anon_create.status(), StatusCode::CREATED);
    let anon_code = anon_create.json::<Value>().await.expect("json")["code"]
        .as_str()
        .expect("code")
        .to_string();

    let read_by_ac = client
        .get(format!("{base}/{anon_code}"))
        .header("x-firebase-appcheck", &ac)
        .send()
        .await
        .expect("read by ac");
    assert_eq!(read_by_ac.status(), StatusCode::OK);

    let read_by_b = client
        .get(format!("{base}/{anon_code}"))
        .header("authorization", format!("Bearer {tok_b}"))
        .send()
        .await
        .expect("read by b");
    assert_eq!(read_by_b.status(), StatusCode::OK);

    // solve-wall with uid_A also produces an owner-scoped handoff code
    let jpg = make_jpeg_with_exif_marker(320, 240);
    let meta = json!({
        "wallId": "north",
        "roomDimsIn": { "width": 120.0, "length": 144.0, "ceilingH": 96.0 },
        "intrinsics": { "fx": 300.0, "fy": 300.0, "cx": 160.0, "cy": 120.0 },
        "wallCornerPixels": [
            { "x": 10.0, "y": 10.0 },
            { "x": 310.0, "y": 10.0 },
            { "x": 310.0, "y": 230.0 },
            { "x": 10.0, "y": 230.0 }
        ]
    })
    .to_string();
    let form = multipart::Form::new()
        .part(
            "rgb",
            multipart::Part::bytes(jpg)
                .file_name("wall.jpg")
                .mime_str("image/jpeg")
                .unwrap(),
        )
        .text("metadata", meta);
    let solve_resp = client
        .post(format!("http://{addr}/api/vision/v1/solve-wall"))
        .header("authorization", format!("Bearer {tok_a}"))
        .multipart(form)
        .send()
        .await
        .expect("solve-wall");
    assert_eq!(solve_resp.status(), StatusCode::OK);
    let solve_code = solve_resp.json::<Value>().await.expect("json")["handoffCode"]
        .as_str()
        .expect("handoffCode")
        .to_string();

    let b_solve_get = client
        .get(format!("{base}/{solve_code}"))
        .header("authorization", format!("Bearer {tok_b}"))
        .send()
        .await
        .expect("b solve get");
    assert_eq!(b_solve_get.status(), StatusCode::FORBIDDEN);

    let a_solve_get = client
        .get(format!("{base}/{solve_code}"))
        .header("authorization", format!("Bearer {tok_a}"))
        .send()
        .await
        .expect("a solve get");
    assert_eq!(a_solve_get.status(), StatusCode::OK);
}
