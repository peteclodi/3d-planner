pub mod edge_depth;
pub mod gemini;

use async_trait::async_trait;
use thiserror::Error;

use crate::cv::rectify::RectifiedWall;
use crate::models::{RoughFeatureHint, SolvedBaseboard, SolvedFeature, WallId};

#[derive(Debug, Error)]
pub enum DetectorError {
    #[error("detector failed: {0}")]
    Internal(String),
}

pub struct DetectorInput<'a> {
    pub rectified: &'a RectifiedWall,
    pub wall_id: WallId,
    pub rough_hints: &'a [RoughFeatureHint],
    pub allow_gemini: bool,
}

#[derive(Debug, Clone)]
pub struct DetectorOutput {
    pub baseboard: Option<SolvedBaseboard>,
    pub features: Vec<SolvedFeature>,
    pub detector_used: String,
    pub warnings: Vec<String>,
}

#[async_trait]
pub trait FeatureDetector: Send + Sync {
    async fn detect(&self, input: &DetectorInput<'_>) -> Result<DetectorOutput, DetectorError>;
}
