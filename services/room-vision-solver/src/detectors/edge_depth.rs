use async_trait::async_trait;

use crate::cv::edge_snap::{
    deduplicate_features, detect_baseboard, detect_depth_anomalies, feature_iou, snap_feature_box,
    EdgeEnergyField,
};
use crate::detectors::{DetectorError, DetectorInput, DetectorOutput, FeatureDetector};
use crate::models::MAX_FEATURES_PER_WALL;

pub const DETECTOR_ID: &str = "edge_depth_v1";

/// Deterministic zero-egress RGB Sobel + Raw Depth residual (`delta_z`) feature detector and
/// sub-pixel box snapper.
#[derive(Debug, Default, Clone)]
pub struct EdgeDepthDetector;

impl EdgeDepthDetector {
    pub fn detect_sync(&self, input: &DetectorInput<'_>) -> DetectorOutput {
        let field = EdgeEnergyField::build(input.rectified);
        let baseboard = detect_baseboard(input.rectified, &field);
        let bb_h = baseboard.as_ref().map(|b| b.height_in).unwrap_or(0.0);

        let mut features = Vec::new();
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

        let auto_features = detect_depth_anomalies(input.rectified, &field, bb_h);
        for candidate in auto_features {
            if !features
                .iter()
                .any(|existing| feature_iou(existing, &candidate) > 0.45)
            {
                features.push(candidate);
            }
        }

        features = deduplicate_features(features);
        features.truncate(MAX_FEATURES_PER_WALL);

        let mut warnings = Vec::new();
        if !field.has_depth {
            warnings.push(
                "No raw depth buffer supplied; accuracy is reduced on low-contrast white trim."
                    .to_string(),
            );
        }

        DetectorOutput {
            baseboard,
            features,
            detector_used: DETECTOR_ID.to_string(),
            warnings,
        }
    }
}

#[async_trait]
impl FeatureDetector for EdgeDepthDetector {
    async fn detect(&self, input: &DetectorInput<'_>) -> Result<DetectorOutput, DetectorError> {
        Ok(self.detect_sync(input))
    }
}
