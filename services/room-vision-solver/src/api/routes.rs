use std::net::SocketAddr;
use std::sync::Arc;
use std::time::SystemTime;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Extension, Multipart, Path, Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use tower_http::limit::RequestBodyLimitLayer;
use uuid::Uuid;

use crate::api::handoff::{HandoffError, HandoffStore};
use crate::api::security::{
    is_local_dev_bypass_allowed, resolve_rate_limit_ip, validate_and_decode_image, AppCheckError,
    AppCheckVerifier, IdTokenError, IdTokenVerifier, IpRateLimiter, UploadError, VerifiedIdToken,
};
use crate::config::{
    AppConfig, MAX_CONFIDENCE_BYTES, MAX_DEPTH_BYTES, MAX_HANDOFF_JSON_BYTES, MAX_METADATA_BYTES,
    MAX_MULTIPART_BODY_BYTES, MAX_RGB_BYTES,
};
use crate::cv::material_sampler::{sample_surface_swatch, sample_wall_materials};
use crate::cv::rectify::rectify_wall;
use crate::detectors::{DetectorInput, FeatureDetector};
use crate::math::depth_fusion::fuse_raw_depth;
use crate::math::homography::solve_wall_homography;
use crate::models::{
    round_tenth, sanitize_short_text, ErrorEnvelope, HealthResponse, RoomScanBundle, SolvedWall,
    SolvedWallResponse, SourceMode, SwatchSampleMetadata, WallSolveMetadata, SCHEMA_VERSION,
};
use crate::time_util::format_rfc3339_utc;

const APP_CHECK_HEADER: &str = "x-firebase-appcheck";

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub verifier: Arc<dyn AppCheckVerifier>,
    pub id_token_verifier: Arc<dyn IdTokenVerifier>,
    pub rate_limiter: IpRateLimiter,
    pub handoff: HandoffStore,
    pub detector: Arc<dyn FeatureDetector>,
}

pub fn build_router(state: AppState) -> Router {
    let protected_v1 = Router::new()
        .route("/solve-wall", post(solve_wall_handler))
        .route("/sample-swatch", post(sample_swatch_handler))
        .route("/handoff", post(create_handoff_handler))
        .route("/handoff/{code}", get(get_handoff_handler))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth_and_rate_limit_middleware,
        ));

    Router::new()
        .route("/api/vision/healthz", get(healthz_handler))
        .nest("/api/vision/v1", protected_v1)
        .layer(DefaultBodyLimit::max(MAX_MULTIPART_BODY_BYTES))
        .layer(RequestBodyLimitLayer::new(MAX_MULTIPART_BODY_BYTES))
        .layer(middleware::from_fn(security_headers_middleware))
        .with_state(state)
}

async fn security_headers_middleware(req: Request, next: Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; frame-ancestors 'none'"),
    );
    resp
}

fn parse_bearer_token(header_val: &str) -> Option<&str> {
    let (scheme, rest) = header_val.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    (!token.is_empty() && !token.contains(char::is_whitespace)).then_some(token)
}

async fn auth_and_rate_limit_middleware(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Response {
    let request_id = Uuid::new_v4().to_string();
    let peer_ip = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ci| ci.0.ip());
    let xff = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok());
    let client_ip = resolve_rate_limit_ip(peer_ip, xff, state.config.trust_forwarded_for);

    // 1. If Authorization header is present, ALWAYS verify strictly (fail closed even if
    //    App Check is present or local dev bypass is enabled).
    let mut verified_id_token: Option<VerifiedIdToken> = None;
    if let Some(auth_hdr) = req.headers().get(header::AUTHORIZATION) {
        let Some(token) = auth_hdr.to_str().ok().and_then(parse_bearer_token) else {
            return error_response(
                StatusCode::UNAUTHORIZED,
                "ID_TOKEN_INVALID",
                "Malformed Authorization Bearer header.",
                request_id,
            );
        };
        match state.id_token_verifier.verify(token).await {
            Ok(verified) => verified_id_token = Some(verified),
            Err(IdTokenError::JwksUnavailable) => {
                return error_response(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "AUTH_UNAVAILABLE",
                    "Authentication verifier temporarily unavailable.",
                    request_id,
                );
            }
            Err(_) => {
                return error_response(
                    StatusCode::UNAUTHORIZED,
                    "ID_TOKEN_INVALID",
                    "Invalid Firebase ID token.",
                    request_id,
                );
            }
        }
    }

    // 2. If x-firebase-appcheck header is present and non-empty, ALWAYS verify strictly.
    let mut verified_app_check = false;
    if let Some(ac_hdr) = req.headers().get(APP_CHECK_HEADER) {
        let Ok(raw_token) = ac_hdr.to_str() else {
            return error_response(
                StatusCode::UNAUTHORIZED,
                "APP_CHECK_INVALID",
                "Invalid Firebase App Check token.",
                request_id,
            );
        };
        let token = raw_token.trim();
        if !token.is_empty() {
            match state.verifier.verify(token).await {
                Ok(_) => verified_app_check = true,
                Err(AppCheckError::JwksUnavailable) => {
                    return error_response(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "APP_CHECK_UNAVAILABLE",
                        "Authentication verifier temporarily unavailable.",
                        request_id,
                    );
                }
                Err(_) => {
                    return error_response(
                        StatusCode::UNAUTHORIZED,
                        "APP_CHECK_INVALID",
                        "Invalid Firebase App Check token.",
                        request_id,
                    );
                }
            }
        }
    }

    // 3. Enforce composite (IP, uid) sliding-window rate limiting.
    let verified_uid = verified_id_token.as_ref().map(|t| t.uid.as_str());
    if let Err(retry_after) = state
        .rate_limiter
        .check_principal(client_ip, verified_uid)
        .await
    {
        let mut resp = error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Too many requests; please retry shortly.",
            request_id,
        );
        if let Ok(val) = HeaderValue::from_str(&retry_after.to_string()) {
            resp.headers_mut().insert(header::RETRY_AFTER, val);
        }
        return resp;
    }

    // 4. Enforce credential presence unless loopback local-dev bypass is explicitly enabled.
    if !is_local_dev_bypass_allowed(state.config.allow_unverified_local_dev, peer_ip) {
        if state.config.require_both_auth_and_app_check {
            if verified_id_token.is_none() {
                return error_response(
                    StatusCode::UNAUTHORIZED,
                    "ID_TOKEN_REQUIRED",
                    "Missing Firebase ID token.",
                    request_id,
                );
            }
            if !verified_app_check {
                return error_response(
                    StatusCode::UNAUTHORIZED,
                    "APP_CHECK_REQUIRED",
                    "Missing Firebase App Check token.",
                    request_id,
                );
            }
        } else if verified_id_token.is_none() && !verified_app_check {
            return error_response(
                StatusCode::UNAUTHORIZED,
                "APP_CHECK_REQUIRED",
                "Missing Firebase authentication or App Check token.",
                request_id,
            );
        }
    }

    if let Some(id_token) = verified_id_token {
        req.extensions_mut().insert(id_token);
    }

    next.run(req).await
}

async fn healthz_handler(State(state): State<AppState>) -> Json<HealthResponse> {
    let gemini_enabled = state.config.gemini_enabled();
    Json(HealthResponse {
        status: "ok".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        gemini_enabled,
        gemini_model: gemini_enabled.then(|| state.config.gemini_model.clone()),
    })
}

async fn solve_wall_handler(
    State(state): State<AppState>,
    id_token: Option<Extension<VerifiedIdToken>>,
    mut multipart: Multipart,
) -> Response {
    let request_id = Uuid::new_v4().to_string();

    let mut rgb_bytes: Option<(Vec<u8>, Option<String>)> = None;
    let mut depth_bytes: Option<Vec<u8>> = None;
    let mut conf_bytes: Option<Vec<u8>> = None;
    let mut meta_bytes: Option<Vec<u8>> = None;

    loop {
        let next = match multipart.next_field().await {
            Ok(field) => field,
            Err(err) => {
                let status = err.status();
                if status == StatusCode::PAYLOAD_TOO_LARGE {
                    return error_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "PAYLOAD_TOO_LARGE",
                        "Multipart upload exceeds maximum allowed size.",
                        request_id,
                    );
                }
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "INVALID_MULTIPART",
                    "Malformed multipart upload payload.",
                    request_id,
                );
            }
        };
        let Some(mut field) = next else {
            break;
        };

        let name = field.name().unwrap_or("").to_string();
        let content_type = field.content_type().map(|s| s.to_string());

        let (cap, label) = match name.as_str() {
            "rgb" => (MAX_RGB_BYTES, "rgb"),
            "rawDepth16" => (MAX_DEPTH_BYTES, "rawDepth16"),
            "depthConfidence" => (MAX_CONFIDENCE_BYTES, "depthConfidence"),
            "metadata" => (MAX_METADATA_BYTES, "metadata"),
            _ => {
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "UNKNOWN_FIELD",
                    "Unexpected multipart field name.",
                    request_id,
                );
            }
        };

        let data = match read_field_capped(&mut field, cap).await {
            Ok(buf) => buf,
            Err(true) => {
                return error_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "PAYLOAD_TOO_LARGE",
                    &format!("Field '{label}' exceeds size cap."),
                    request_id,
                );
            }
            Err(false) => {
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "INVALID_MULTIPART",
                    "Failed to read multipart field.",
                    request_id,
                );
            }
        };

        match name.as_str() {
            "rgb" => {
                if rgb_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'rgb' field.",
                        request_id,
                    );
                }
                rgb_bytes = Some((data, content_type));
            }
            "rawDepth16" => {
                if depth_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'rawDepth16' field.",
                        request_id,
                    );
                }
                depth_bytes = Some(data);
            }
            "depthConfidence" => {
                if conf_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'depthConfidence' field.",
                        request_id,
                    );
                }
                conf_bytes = Some(data);
            }
            "metadata" => {
                if meta_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'metadata' field.",
                        request_id,
                    );
                }
                meta_bytes = Some(data);
            }
            _ => unreachable!(),
        }
    }

    let Some((raw_rgb, rgb_ct)) = rgb_bytes else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "MISSING_RGB",
            "Multipart field 'rgb' is required.",
            request_id,
        );
    };
    let Some(raw_meta) = meta_bytes else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "MISSING_METADATA",
            "Multipart field 'metadata' is required.",
            request_id,
        );
    };

    let metadata: WallSolveMetadata = match serde_json::from_slice(&raw_meta) {
        Ok(m) => m,
        Err(_) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "INVALID_METADATA",
                "Field 'metadata' is not valid WallSolveMetadata JSON.",
                request_id,
            );
        }
    };
    if let Err(err) = metadata.validate() {
        return error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_METADATA",
            &err.to_string(),
            request_id,
        );
    }

    let rgb_image = match validate_and_decode_image(&raw_rgb, rgb_ct.as_deref()) {
        Ok(img) => img,
        Err(UploadError::PayloadTooLarge) => {
            return error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "PAYLOAD_TOO_LARGE",
                "RGB image exceeds 10 MB cap.",
                request_id,
            );
        }
        Err(UploadError::UnsupportedFormat) => {
            return error_response(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "UNSUPPORTED_MEDIA_TYPE",
                "RGB image must be valid JPEG, PNG, or WebP.",
                request_id,
            );
        }
        Err(UploadError::PixelLimitExceeded) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "PIXEL_LIMIT_EXCEEDED",
                "RGB image exceeds the 16 MP / 8192 px safety limit.",
                request_id,
            );
        }
        Err(UploadError::CorruptImage) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "CORRUPT_IMAGE",
                "RGB image could not be decoded.",
                request_id,
            );
        }
    };
    // Drop raw compressed upload bytes immediately after decode (EXIF/XMP/GPS discarded).
    drop(raw_rgb);

    let (wall_w_in, wall_h_in) = metadata.resolved_wall_dims();
    let gravity_up = metadata
        .camera_pose
        .as_ref()
        .and_then(|p| p.image_up_direction());

    let homography = match solve_wall_homography(
        &metadata.wall_corner_pixels,
        wall_w_in,
        wall_h_in,
        gravity_up,
    ) {
        Ok(h) => h,
        Err(err) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "DEGENERATE_HOMOGRAPHY",
                &err.to_string(),
                request_id,
            );
        }
    };

    let (depth_result, source_mode) = match (depth_bytes.as_deref(), conf_bytes.as_deref()) {
        (Some(raw_depth), Some(raw_conf)) => {
            if raw_depth.len() % 2 != 0 {
                return error_response(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "INVALID_DEPTH",
                    "rawDepth16 byte length must be even.",
                    request_id,
                );
            }
            let (dw, dh) = match (metadata.depth_width, metadata.depth_height) {
                (Some(w), Some(h)) => (w, h),
                _ => {
                    if raw_conf.len()
                        == (rgb_image.width() as usize) * (rgb_image.height() as usize)
                    {
                        (rgb_image.width(), rgb_image.height())
                    } else {
                        return error_response(
                            StatusCode::UNPROCESSABLE_ENTITY,
                            "INVALID_DEPTH",
                            "metadata.depthWidth and metadata.depthHeight are required when depth resolution differs from RGB.",
                            request_id,
                        );
                    }
                }
            };
            match fuse_raw_depth(
                raw_depth,
                raw_conf,
                dw,
                dh,
                rgb_image.width(),
                rgb_image.height(),
                &metadata.intrinsics,
                &metadata.wall_corner_pixels,
            ) {
                Ok(fused) => (Some(fused), SourceMode::ArcoreDepthFused),
                Err(err) => {
                    return error_response(
                        StatusCode::UNPROCESSABLE_ENTITY,
                        "INVALID_DEPTH",
                        &err.to_string(),
                        request_id,
                    );
                }
            }
        }
        (None, None) => (None, SourceMode::PhotoOnly),
        _ => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "INVALID_DEPTH",
                "rawDepth16 and depthConfidence must either both be provided or both be omitted.",
                request_id,
            );
        }
    };
    // Release raw depth buffers once fused residual map is built.
    drop(depth_bytes);
    drop(conf_bytes);

    let rgb_w = rgb_image.width();
    let rgb_h = rgb_image.height();

    let rectified = rectify_wall(
        &rgb_image,
        wall_w_in,
        wall_h_in,
        &homography.h_wall_to_img,
        depth_result.as_ref(),
    );
    drop(rgb_image);

    let resolved_hints: Vec<_> = metadata
        .rough_hints
        .iter()
        .filter_map(|hint| {
            hint.resolve_tap_with_homography(
                rgb_w,
                rgb_h,
                &homography.h_img_to_wall,
                wall_w_in,
                wall_h_in,
            )
        })
        .collect();

    let detector_input = DetectorInput {
        rectified: &rectified,
        wall_id: metadata.wall_id,
        rough_hints: &resolved_hints,
        allow_gemini: metadata.allow_gemini,
    };
    let det_out = match state.detector.detect(&detector_input).await {
        Ok(out) => out,
        Err(_) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "DETECTOR_FAILED",
                "Feature detection failed.",
                request_id,
            );
        }
    };

    let material_sample = sample_wall_materials(
        &rectified,
        metadata.wall_id,
        det_out.baseboard.as_ref(),
        &det_out.features,
        metadata.ambient_color_correction_rgba,
        metadata.white_balance_reference_rgb,
        metadata.sample_wall_swatch.unwrap_or(true),
    );
    let scale_px_per_in = round_tenth(rectified.scale_px_per_in);
    // Drop orthorectified RGB/depth frame immediately after material sampling.
    drop(rectified);

    let mut warnings = det_out.warnings;
    if let Some(df) = &depth_result {
        if df.depth_coverage_ratio < 0.60 {
            warnings.push(format!(
                "Low wall Raw Depth coverage ({:.0}%); sweep laterally for higher precision.",
                df.depth_coverage_ratio * 100.0
            ));
        }
    }
    warnings.truncate(16);
    for w in &mut warnings {
        *w = sanitize_short_text(w, 200);
    }

    let (
        sampled_wall_color_hex,
        sampled_trim_color_hex,
        estimated_roughness,
        color_confidence,
        sampled_materials,
    ) = match material_sample {
        Some(ms) => (
            Some(ms.wall_color_hex),
            ms.trim_color_hex,
            Some(ms.estimated_roughness),
            Some(ms.color_confidence),
            ms.swatch.map(|sw| vec![sw]),
        ),
        None => (None, None, None, None, None),
    };

    let solved_wall = SolvedWall {
        wall_id: metadata.wall_id,
        wall_width_in: round_tenth(wall_w_in),
        wall_height_in: round_tenth(wall_h_in),
        scale_px_per_in,
        reprojection_error_px: (homography.reprojection_error_px * 1000.0).round() / 1000.0,
        depth_coverage_ratio: depth_result
            .as_ref()
            .map(|d| (d.depth_coverage_ratio * 1000.0).round() / 1000.0),
        detector_used: Some(sanitize_short_text(&det_out.detector_used, 64)),
        baseboard: det_out.baseboard,
        features: det_out.features,
        warnings: (!warnings.is_empty()).then_some(warnings),
        sampled_wall_color_hex,
        sampled_trim_color_hex,
        estimated_roughness,
        color_confidence,
    };

    let scan_id = Uuid::new_v4().to_string();
    let created_at = format_rfc3339_utc(SystemTime::now());
    let device_model = metadata.device_model.map(|m| sanitize_short_text(&m, 64));

    let mut bundle = RoomScanBundle {
        schema_version: SCHEMA_VERSION,
        scan_id: Some(scan_id.clone()),
        created_at: Some(created_at.clone()),
        source_mode,
        device_model: device_model.clone(),
        room_dims_in: metadata.room_dims_in.clone(),
        walls: vec![solved_wall.clone()],
        perimeter_vertices_in: metadata.perimeter_vertices_in.clone(),
        loop_closure_error_in: metadata.loop_closure_error_in,
        tape_calibrated: metadata.tape_calibrated,
        sampled_materials: sampled_materials.clone(),
    };
    if let Err(err) = bundle.validate() {
        return error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "SOLVE_OUTPUT_INVALID",
            &err.to_string(),
            request_id,
        );
    }

    // Keep HandoffStore geometry payload strictly under MAX_HANDOFF_JSON_BYTES (64 KB)
    // while still returning inlineWebpBase64 in SolvedWallResponse for Android Storage upload.
    if serde_json::to_vec(&bundle)
        .map(|v| v.len() > MAX_HANDOFF_JSON_BYTES)
        .unwrap_or(true)
    {
        if let Some(materials) = bundle.sampled_materials.as_mut() {
            for swatch in materials {
                swatch.inline_webp_base64 = None;
            }
        }
    }

    let owner_uid = id_token.as_ref().map(|ext| ext.0.uid.as_str());
    let (handoff_code, handoff_expires_at) =
        match state.handoff.put_with_owner(&bundle, owner_uid).await {
            Ok(created) => (Some(created.code), Some(created.expires_at)),
            Err(_) => (None, None),
        };

    tracing::info!(
        request_id = %request_id,
        wall_id = ?solved_wall.wall_id,
        source_mode = ?source_mode,
        feature_count = solved_wall.features.len(),
        "Solved wall geometry in memory"
    );

    (
        StatusCode::OK,
        Json(SolvedWallResponse {
            schema_version: SCHEMA_VERSION,
            scan_id,
            created_at,
            source_mode,
            device_model,
            room_dims_in: metadata.room_dims_in,
            wall: solved_wall,
            handoff_code,
            handoff_expires_at,
            perimeter_vertices_in: metadata.perimeter_vertices_in,
            loop_closure_error_in: metadata.loop_closure_error_in,
            tape_calibrated: metadata.tape_calibrated,
            sampled_materials,
        }),
    )
        .into_response()
}

async fn sample_swatch_handler(mut multipart: Multipart) -> Response {
    let request_id = Uuid::new_v4().to_string();

    let mut rgb_bytes: Option<(Vec<u8>, Option<String>)> = None;
    let mut meta_bytes: Option<Vec<u8>> = None;

    loop {
        let next = match multipart.next_field().await {
            Ok(field) => field,
            Err(err) => {
                if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
                    return error_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "PAYLOAD_TOO_LARGE",
                        "Multipart upload exceeds maximum allowed size.",
                        request_id,
                    );
                }
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "INVALID_MULTIPART",
                    "Malformed multipart upload payload.",
                    request_id,
                );
            }
        };
        let Some(mut field) = next else {
            break;
        };

        let name = field.name().unwrap_or("").to_string();
        let content_type = field.content_type().map(|s| s.to_string());

        let (cap, label) = match name.as_str() {
            "rgb" => (MAX_RGB_BYTES, "rgb"),
            "metadata" => (MAX_METADATA_BYTES, "metadata"),
            _ => {
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "UNKNOWN_FIELD",
                    "Unexpected multipart field name.",
                    request_id,
                );
            }
        };

        let data = match read_field_capped(&mut field, cap).await {
            Ok(buf) => buf,
            Err(true) => {
                return error_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "PAYLOAD_TOO_LARGE",
                    &format!("Field '{label}' exceeds size cap."),
                    request_id,
                );
            }
            Err(false) => {
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "INVALID_MULTIPART",
                    "Failed to read multipart field.",
                    request_id,
                );
            }
        };

        match name.as_str() {
            "rgb" => {
                if rgb_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'rgb' field.",
                        request_id,
                    );
                }
                rgb_bytes = Some((data, content_type));
            }
            "metadata" => {
                if meta_bytes.is_some() {
                    return error_response(
                        StatusCode::BAD_REQUEST,
                        "DUPLICATE_FIELD",
                        "Duplicate 'metadata' field.",
                        request_id,
                    );
                }
                meta_bytes = Some(data);
            }
            _ => unreachable!(),
        }
    }

    let Some((raw_rgb, rgb_ct)) = rgb_bytes else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "MISSING_RGB",
            "Multipart field 'rgb' is required.",
            request_id,
        );
    };
    let Some(raw_meta) = meta_bytes else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "MISSING_METADATA",
            "Multipart field 'metadata' is required.",
            request_id,
        );
    };

    let metadata: SwatchSampleMetadata = match serde_json::from_slice(&raw_meta) {
        Ok(m) => m,
        Err(_) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "INVALID_METADATA",
                "Field 'metadata' is not valid SwatchSampleMetadata JSON.",
                request_id,
            );
        }
    };
    if let Err(err) = metadata.validate() {
        return error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_METADATA",
            &err.to_string(),
            request_id,
        );
    }

    let rgb_image = match validate_and_decode_image(&raw_rgb, rgb_ct.as_deref()) {
        Ok(img) => img,
        Err(UploadError::PayloadTooLarge) => {
            return error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "PAYLOAD_TOO_LARGE",
                "RGB image exceeds 10 MB cap.",
                request_id,
            );
        }
        Err(UploadError::UnsupportedFormat) => {
            return error_response(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "UNSUPPORTED_MEDIA_TYPE",
                "RGB image must be valid JPEG, PNG, or WebP.",
                request_id,
            );
        }
        Err(UploadError::PixelLimitExceeded) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "PIXEL_LIMIT_EXCEEDED",
                "RGB image exceeds the 16 MP / 8192 px safety limit.",
                request_id,
            );
        }
        Err(UploadError::CorruptImage) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "CORRUPT_IMAGE",
                "RGB image could not be decoded.",
                request_id,
            );
        }
    };
    // Drop raw compressed upload bytes immediately after decode (EXIF/XMP/GPS discarded).
    drop(raw_rgb);

    let result = sample_surface_swatch(&rgb_image, &metadata);
    drop(rgb_image);

    match result {
        Ok(response) => {
            if let Err(err) = response.swatch.validate() {
                return error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "SWATCH_OUTPUT_INVALID",
                    &err.to_string(),
                    request_id,
                );
            }
            tracing::info!(
                request_id = %request_id,
                category = ?response.swatch.category,
                webp_byte_len = response.webp_byte_len,
                "Sampled seamless surface material swatch in memory"
            );
            (StatusCode::OK, Json(response)).into_response()
        }
        Err(msg) => error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "SWATCH_SAMPLE_FAILED",
            &msg,
            request_id,
        ),
    }
}

async fn create_handoff_handler(
    State(state): State<AppState>,
    id_token: Option<Extension<VerifiedIdToken>>,
    body: Bytes,
) -> Response {
    let request_id = Uuid::new_v4().to_string();
    if body.len() > MAX_HANDOFF_JSON_BYTES {
        return error_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            "PAYLOAD_TOO_LARGE",
            "Handoff geometry JSON exceeds 64 KB cap.",
            request_id,
        );
    }
    let bundle: RoomScanBundle = match serde_json::from_slice(&body) {
        Ok(b) => b,
        Err(_) => {
            return error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "INVALID_BUNDLE",
                "Payload is not valid room-vision-v1 geometry JSON.",
                request_id,
            );
        }
    };
    let owner_uid = id_token.as_ref().map(|ext| ext.0.uid.as_str());
    match state.handoff.put_with_owner(&bundle, owner_uid).await {
        Ok(created) => (StatusCode::CREATED, Json(created)).into_response(),
        Err(HandoffError::PayloadTooLarge) => error_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            "PAYLOAD_TOO_LARGE",
            "Handoff geometry JSON exceeds 64 KB cap.",
            request_id,
        ),
        Err(HandoffError::InvalidBundle(msg)) => error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_BUNDLE",
            &msg,
            request_id,
        ),
        Err(HandoffError::StoreFull) => error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "HANDOFF_CAPACITY_FULL",
            "Temporary handoff store is full; please retry shortly.",
            request_id,
        ),
        Err(HandoffError::AuthRequired) => error_response(
            StatusCode::UNAUTHORIZED,
            "ID_TOKEN_REQUIRED",
            "Authentication required.",
            request_id,
        ),
        Err(HandoffError::Forbidden) => error_response(
            StatusCode::FORBIDDEN,
            "HANDOFF_FORBIDDEN",
            "Forbidden.",
            request_id,
        ),
        Err(HandoffError::NotFound) => error_response(
            StatusCode::NOT_FOUND,
            "NOT_FOUND",
            "Handoff code not found.",
            request_id,
        ),
    }
}

async fn get_handoff_handler(
    State(state): State<AppState>,
    id_token: Option<Extension<VerifiedIdToken>>,
    Path(code): Path<String>,
) -> Response {
    let request_id = Uuid::new_v4().to_string();
    let requester_uid = id_token.as_ref().map(|ext| ext.0.uid.as_str());
    match state.handoff.get_authorized(&code, requester_uid).await {
        Ok(bundle) => (StatusCode::OK, Json(bundle)).into_response(),
        Err(HandoffError::AuthRequired) => error_response(
            StatusCode::UNAUTHORIZED,
            "ID_TOKEN_REQUIRED",
            "Authentication is required to access this handoff code.",
            request_id,
        ),
        Err(HandoffError::Forbidden) => error_response(
            StatusCode::FORBIDDEN,
            "HANDOFF_FORBIDDEN",
            "You are not authorized to access this handoff code.",
            request_id,
        ),
        Err(_) => error_response(
            StatusCode::NOT_FOUND,
            "HANDOFF_NOT_FOUND",
            "Handoff code not found or expired.",
            request_id,
        ),
    }
}

async fn read_field_capped(
    field: &mut axum::extract::multipart::Field<'_>,
    cap: usize,
) -> Result<Vec<u8>, bool> {
    let mut buf = Vec::new();
    while let Some(chunk) = field.chunk().await.map_err(|_| false)? {
        if buf.len().saturating_add(chunk.len()) > cap {
            return Err(true);
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

fn error_response(status: StatusCode, code: &str, message: &str, request_id: String) -> Response {
    (
        status,
        Json(ErrorEnvelope {
            code: code.to_string(),
            message: message.to_string(),
            request_id,
        }),
    )
        .into_response()
}
