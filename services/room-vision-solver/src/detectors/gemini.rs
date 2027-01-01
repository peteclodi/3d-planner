use std::fmt;
use std::time::Duration;

use async_trait::async_trait;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::Deserialize;
use serde_json::json;

use crate::config::is_safe_model_id;
use crate::cv::edge_snap::{
    deduplicate_features, detect_baseboard, detect_depth_anomalies, encode_clean_jpeg, feature_iou,
    snap_feature_box, EdgeEnergyField,
};
use crate::detectors::edge_depth::EdgeDepthDetector;
use crate::detectors::{DetectorError, DetectorInput, DetectorOutput, FeatureDetector};
use crate::models::{
    sanitize_short_text, FeatureKind, HingeSide, RoughFeatureHint, MAX_FEATURES_PER_WALL,
};

const GEMINI_TIMEOUT_SECS: u64 = 15;
const MAX_GEMINI_RESPONSE_BYTES: usize = 256 * 1024;

/// Optional Gemini Vision semantic proposer (`GEMINI_MODEL`, default `gemini-3-flash-preview`)
/// using `mediaResolution: "MEDIA_RESOLUTION_HIGH"` and `thinkingConfig.thinkingLevel: "MINIMAL"`.
/// Always snaps every proposed box via Rust's RGB + `delta_z` edge snapper and gracefully falls
/// back to deterministic `EdgeDepthDetector` when disabled, unconfigured, or unreachable.
pub struct GeminiVisionDetector {
    api_key: Option<String>,
    model: String,
    endpoint_base: String,
    client: reqwest::Client,
    fallback: EdgeDepthDetector,
}

impl fmt::Debug for GeminiVisionDetector {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GeminiVisionDetector")
            .field("api_key", &self.api_key.as_ref().map(|_| "[REDACTED]"))
            .field("model", &self.model)
            .field("endpoint_base", &self.endpoint_base)
            .finish()
    }
}

impl GeminiVisionDetector {
    pub fn new(api_key: Option<String>, model: String, endpoint_base: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(GEMINI_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            api_key,
            model,
            endpoint_base: endpoint_base.trim_end_matches('/').to_string(),
            client,
            fallback: EdgeDepthDetector,
        }
    }

    pub fn is_configured(&self) -> bool {
        self.api_key.is_some() && is_safe_model_id(&self.model)
    }

    async fn propose_hints(
        &self,
        input: &DetectorInput<'_>,
    ) -> Result<Vec<RoughFeatureHint>, String> {
        let api_key = self
            .api_key
            .as_deref()
            .ok_or_else(|| "GEMINI_API_KEY not configured".to_string())?;
        if !is_safe_model_id(&self.model) {
            return Err("invalid GEMINI_MODEL identifier".to_string());
        }

        // Encode EXIF-stripped orthorectified wall image strictly in memory.
        let jpeg_bytes = encode_clean_jpeg(&input.rectified.rgb, 85)?;
        let image_b64 = BASE64_STD.encode(&jpeg_bytes);

        let prompt = format!(
            "You are inspecting an orthorectified interior room wall image ({:.1} in wide x {:.1} in tall). \
             Locate every architectural feature and return normalized 2D bounding boxes box_2d=[ymin, xmin, ymax, xmax] \
             in integer coordinates 0..1000. Allowed kind values: baseboard, door, closet_door, door_trim, window, \
             glass_block_window, window_trim, bookcase, radiator, furniture_box. Include hingeSide (left|right) for doors \
             and gridCols/gridRows (1..12) for glass_block_window when visible.",
            input.rectified.wall_width_in, input.rectified.wall_height_in
        );

        let payload = json!({
            "contents": [{
                "role": "user",
                "parts": [
                    { "text": prompt },
                    {
                        "inlineData": {
                            "mimeType": "image/jpeg",
                            "data": image_b64
                        }
                    }
                ]
            }],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 2048,
                "mediaResolution": "MEDIA_RESOLUTION_HIGH",
                "thinkingConfig": {
                    "thinkingLevel": "MINIMAL"
                },
                "responseMimeType": "application/json",
                "responseSchema": {
                    "type": "OBJECT",
                    "properties": {
                        "features": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "kind": {
                                        "type": "STRING",
                                        "enum": [
                                            "baseboard", "door", "closet_door", "door_trim",
                                            "window", "glass_block_window", "window_trim",
                                            "bookcase", "radiator", "furniture_box"
                                        ]
                                    },
                                    "label": { "type": "STRING" },
                                    "box_2d": {
                                        "type": "ARRAY",
                                        "items": { "type": "NUMBER" }
                                    },
                                    "hingeSide": { "type": "STRING", "enum": ["left", "right"] },
                                    "gridCols": { "type": "INTEGER" },
                                    "gridRows": { "type": "INTEGER" },
                                    "confidence": { "type": "NUMBER" }
                                },
                                "required": ["kind", "box_2d"]
                            }
                        }
                    },
                    "required": ["features"]
                }
            }
        });

        let url = format!("{}/{}:generateContent", self.endpoint_base, self.model);
        let resp = self
            .client
            .post(&url)
            .header("x-goog-api-key", api_key)
            .json(&payload)
            .send()
            .await
            .map_err(|_| "Gemini Vision request failed".to_string())?;

        if !resp.status().is_success() {
            return Err(format!(
                "Gemini Vision returned HTTP {}",
                resp.status().as_u16()
            ));
        }

        let body_bytes = resp
            .bytes()
            .await
            .map_err(|_| "failed to read Gemini Vision response".to_string())?;
        if body_bytes.len() > MAX_GEMINI_RESPONSE_BYTES {
            return Err("Gemini Vision response exceeded size cap".to_string());
        }

        let parsed: GeminiResponse = serde_json::from_slice(&body_bytes)
            .map_err(|_| "invalid Gemini response JSON".to_string())?;
        let text = parsed
            .candidates
            .into_iter()
            .next()
            .and_then(|c| c.content.parts.into_iter().find_map(|p| p.text))
            .ok_or_else(|| "Gemini response contained no JSON text".to_string())?;

        let raw_features: GeminiFeatureList = serde_json::from_str(&text)
            .map_err(|_| "invalid Gemini structured feature JSON".to_string())?;

        let mut hints = Vec::new();
        for item in raw_features
            .features
            .into_iter()
            .take(MAX_FEATURES_PER_WALL)
        {
            if item.box_2d.len() != 4 {
                continue;
            }
            let b = [
                item.box_2d[0],
                item.box_2d[1],
                item.box_2d[2],
                item.box_2d[3],
            ];
            if !b.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1000.0)
                || b[2] <= b[0]
                || b[3] <= b[1]
            {
                continue;
            }
            let Some(kind) = parse_feature_kind(&item.kind) else {
                continue;
            };
            let hint = RoughFeatureHint {
                kind,
                label: item.label.map(|l| sanitize_short_text(&l, 80)),
                offset_in: None,
                bottom_in: None,
                width_in: None,
                height_in: None,
                box_2d: Some(b),
                x: None,
                y: None,
                hinge_side: item.hinge_side.as_deref().and_then(parse_hinge),
                grid_cols: item.grid_cols.filter(|c| (1..=12).contains(c)),
                grid_rows: item.grid_rows.filter(|r| (1..=12).contains(r)),
                confidence: item
                    .confidence
                    .filter(|c| c.is_finite())
                    .map(|c| c.clamp(0.1, 1.0)),
            };
            if hint.validate().is_ok() {
                hints.push(hint);
            }
        }
        Ok(hints)
    }
}

#[async_trait]
impl FeatureDetector for GeminiVisionDetector {
    async fn detect(&self, input: &DetectorInput<'_>) -> Result<DetectorOutput, DetectorError> {
        if !input.allow_gemini || !self.is_configured() {
            return Ok(self.fallback.detect_sync(input));
        }

        match self.propose_hints(input).await {
            Ok(gemini_hints) => {
                let field = EdgeEnergyField::build(input.rectified);
                let baseboard = detect_baseboard(input.rectified, &field);
                let bb_h = baseboard.as_ref().map(|b| b.height_in).unwrap_or(0.0);

                let mut features = Vec::new();
                // User rough hints take precedence over Gemini proposals.
                for (idx, hint) in input.rough_hints.iter().enumerate() {
                    if let Some(snapped) = snap_feature_box(
                        input.rectified,
                        &field,
                        format!("hint-{}", idx + 1),
                        hint,
                        4.0,
                    ) {
                        features.push(snapped);
                    }
                }
                for (idx, hint) in gemini_hints.iter().enumerate() {
                    if hint.kind == FeatureKind::Baseboard {
                        continue;
                    }
                    if let Some(snapped) = snap_feature_box(
                        input.rectified,
                        &field,
                        format!("gem-{}", idx + 1),
                        hint,
                        5.0,
                    ) {
                        if !features.iter().any(|f| feature_iou(f, &snapped) > 0.45) {
                            features.push(snapped);
                        }
                    }
                }
                for auto_feat in detect_depth_anomalies(input.rectified, &field, bb_h) {
                    if !features.iter().any(|f| feature_iou(f, &auto_feat) > 0.45) {
                        features.push(auto_feat);
                    }
                }
                features = deduplicate_features(features);
                features.truncate(MAX_FEATURES_PER_WALL);

                let mut warnings = Vec::new();
                if !field.has_depth {
                    warnings.push(
                        "No raw depth buffer supplied; Gemini boxes snapped with RGB Sobel only."
                            .to_string(),
                    );
                }
                Ok(DetectorOutput {
                    baseboard,
                    features,
                    detector_used: format!("gemini:{}", self.model),
                    warnings,
                })
            }
            Err(reason) => {
                tracing::warn!(reason = %reason, "Gemini detector unavailable; falling back to EdgeDepthDetector");
                let mut out = self.fallback.detect_sync(input);
                out.warnings.push(
                    "Gemini Vision unavailable; fell back to deterministic edge+depth solver."
                        .to_string(),
                );
                Ok(out)
            }
        }
    }
}

fn parse_feature_kind(raw: &str) -> Option<FeatureKind> {
    match raw {
        "baseboard" => Some(FeatureKind::Baseboard),
        "door" => Some(FeatureKind::Door),
        "closet_door" => Some(FeatureKind::ClosetDoor),
        "door_trim" => Some(FeatureKind::DoorTrim),
        "window" => Some(FeatureKind::Window),
        "glass_block_window" => Some(FeatureKind::GlassBlockWindow),
        "window_trim" => Some(FeatureKind::WindowTrim),
        "bookcase" => Some(FeatureKind::Bookcase),
        "radiator" => Some(FeatureKind::Radiator),
        "furniture_box" => Some(FeatureKind::FurnitureBox),
        _ => None,
    }
}

fn parse_hinge(raw: &str) -> Option<HingeSide> {
    match raw {
        "left" => Some(HingeSide::Left),
        "right" => Some(HingeSide::Right),
        _ => None,
    }
}

#[derive(Deserialize)]
struct GeminiResponse {
    #[serde(default)]
    candidates: Vec<GeminiCandidate>,
}

#[derive(Deserialize)]
struct GeminiCandidate {
    content: GeminiContent,
}

#[derive(Deserialize)]
struct GeminiContent {
    #[serde(default)]
    parts: Vec<GeminiPart>,
}

#[derive(Deserialize)]
struct GeminiPart {
    text: Option<String>,
}

#[derive(Deserialize)]
struct GeminiFeatureList {
    #[serde(default)]
    features: Vec<GeminiRawFeature>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiRawFeature {
    kind: String,
    label: Option<String>,
    #[serde(alias = "box_2d")]
    box_2d: Vec<f64>,
    hinge_side: Option<String>,
    grid_cols: Option<u8>,
    grid_rows: Option<u8>,
    confidence: Option<f64>,
}
