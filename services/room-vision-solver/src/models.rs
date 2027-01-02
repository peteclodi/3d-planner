use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_WALLS: usize = 16;
pub const MIN_PERIMETER_VERTICES: usize = 3;
pub const MAX_PERIMETER_VERTICES: usize = 16;
pub const MAX_FEATURES_PER_WALL: usize = 64;
pub const MAX_WARNINGS_PER_WALL: usize = 16;
pub const MAX_SAMPLED_MATERIALS: usize = 16;
pub const MAX_SWATCH_WEBP_BYTES: usize = 64_000;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
#[error("validation error: {0}")]
pub struct ValidationError(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceMode {
    ArcoreDepthFused,
    PhotoOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WallId {
    North,
    South,
    East,
    West,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FeatureKind {
    Baseboard,
    Door,
    ClosetDoor,
    DoorTrim,
    Window,
    GlassBlockWindow,
    WindowTrim,
    Bookcase,
    Radiator,
    FurnitureBox,
}

impl FeatureKind {
    pub fn is_recessed_candidate(self) -> bool {
        matches!(
            self,
            Self::Door | Self::ClosetDoor | Self::Window | Self::GlassBlockWindow | Self::Bookcase
        )
    }

    pub fn is_protruding_candidate(self) -> bool {
        matches!(
            self,
            Self::Baseboard | Self::DoorTrim | Self::WindowTrim | Self::Radiator
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HingeSide {
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaterialCategory {
    WallPaint,
    Wood,
    Carpet,
    Tile,
    Upholstery,
    Trim,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SampledMaterialSwatch {
    pub id: String,
    pub name: String,
    pub category: MaterialCategory,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_wall_id: Option<WallId>,
    pub base_color_hex: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secondary_color_hex: Option<String>,
    pub roughness: f64,
    pub metalness: f64,
    pub repeat_width_in: f64,
    pub repeat_height_in: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swatch_storage_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inline_webp_base64: Option<String>,
    pub confidence: f64,
}

impl SampledMaterialSwatch {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_safe_id("swatch.id", &self.id, 1, 64)?;
        check_str_len("swatch.name", &self.name, 1, 80)?;
        check_hex_color("swatch.baseColorHex", &self.base_color_hex)?;
        if let Some(sec) = &self.secondary_color_hex {
            check_hex_color("swatch.secondaryColorHex", sec)?;
        }
        check_range("swatch.roughness", self.roughness, 0.0, 1.0)?;
        check_range("swatch.metalness", self.metalness, 0.0, 1.0)?;
        check_positive_upper("swatch.repeatWidthIn", self.repeat_width_in, 600.0)?;
        check_positive_upper("swatch.repeatHeightIn", self.repeat_height_in, 600.0)?;
        if let Some(path) = &self.swatch_storage_path {
            check_str_len("swatch.swatchStoragePath", path, 0, 256)?;
        }
        if let Some(b64) = &self.inline_webp_base64 {
            if b64.len() > 90_000 {
                return Err(ValidationError(
                    "swatch.inlineWebpBase64 exceeds 64 KB decoded limit".to_string(),
                ));
            }
            let decoded = BASE64_STD.decode(b64).map_err(|_| {
                ValidationError("swatch.inlineWebpBase64 must be valid base64".to_string())
            })?;
            if decoded.is_empty() || decoded.len() > MAX_SWATCH_WEBP_BYTES {
                return Err(ValidationError(format!(
                    "swatch.inlineWebpBase64 decoded size must be 1..={MAX_SWATCH_WEBP_BYTES} bytes"
                )));
            }
        }
        check_range("swatch.confidence", self.confidence, 0.0, 1.0)?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SwatchSampleMetadata {
    pub category: MaterialCategory,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patch_box_normalized: Option<[f64; 4]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patch_span_width_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patch_span_height_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient_color_correction_rgba: Option<[f64; 4]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub white_balance_reference_rgb: Option<[u8; 3]>,
}

impl SwatchSampleMetadata {
    pub fn validate(&self) -> Result<(), ValidationError> {
        if let Some(label) = &self.label {
            check_str_len("label", label, 0, 80)?;
        }
        if let Some(b) = self.patch_box_normalized {
            if !b.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0) {
                return Err(ValidationError(
                    "patchBoxNormalized coordinates must be within 0.0..=1.0".to_string(),
                ));
            }
            if b[2] <= b[0] + 0.01 || b[3] <= b[1] + 0.01 {
                return Err(ValidationError(
                    "patchBoxNormalized must satisfy x1 > x0 and y1 > y0".to_string(),
                ));
            }
        }
        if let Some(w) = self.patch_span_width_in {
            check_range("patchSpanWidthIn", w, 1.0, 120.0)?;
        }
        if let Some(h) = self.patch_span_height_in {
            check_range("patchSpanHeightIn", h, 1.0, 120.0)?;
        }
        if let Some(rgba) = self.ambient_color_correction_rgba {
            check_ambient_color_correction("ambientColorCorrectionRgba", rgba)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SwatchSampleResponse {
    pub swatch: SampledMaterialSwatch,
    pub illuminant_kelvin_estimate: f64,
    pub webp_byte_len: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Point2D {
    pub x: f64,
    pub y: f64,
}

impl Point2D {
    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }

    pub fn distance_to(self, other: Self) -> f64 {
        (self.x - other.x).hypot(self.y - other.y)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PerimeterVertexIn {
    pub x_in: f64,
    pub z_in: f64,
}

impl PerimeterVertexIn {
    pub fn new(x_in: f64, z_in: f64) -> Self {
        Self { x_in, z_in }
    }

    pub fn validate(&self) -> Result<(), ValidationError> {
        check_range("perimeterVertex.xIn", self.x_in, -600.0, 600.0)?;
        check_range("perimeterVertex.zIn", self.z_in, -600.0, 600.0)?;
        Ok(())
    }
}

pub fn validate_perimeter_vertices(verts: &[PerimeterVertexIn]) -> Result<(), ValidationError> {
    if !(MIN_PERIMETER_VERTICES..=MAX_PERIMETER_VERTICES).contains(&verts.len()) {
        return Err(ValidationError(format!(
            "perimeterVerticesIn must contain between {MIN_PERIMETER_VERTICES} and {MAX_PERIMETER_VERTICES} vertices"
        )));
    }
    for v in verts {
        v.validate()?;
    }
    let mut twice_area = 0.0_f64;
    for i in 0..verts.len() {
        let a = verts[i];
        let b = verts[(i + 1) % verts.len()];
        let edge_len = (b.x_in - a.x_in).hypot(b.z_in - a.z_in);
        if !edge_len.is_finite() || edge_len < 6.0 {
            return Err(ValidationError(format!(
                "perimeterVerticesIn edge {i} length must be at least 6.0 inches"
            )));
        }
        twice_area += a.x_in * b.z_in - b.x_in * a.z_in;
    }
    let area = 0.5 * twice_area.abs();
    if !area.is_finite() || area < 144.0 {
        return Err(ValidationError(
            "perimeterVerticesIn polygon area must be at least 144.0 sq in".to_string(),
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoomDimsIn {
    pub width: f64,
    pub length: f64,
    pub ceiling_h: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knee_wall_h: Option<f64>,
}

impl RoomDimsIn {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_range("roomDimsIn.width", self.width, 36.0, 480.0)?;
        check_range("roomDimsIn.length", self.length, 36.0, 480.0)?;
        check_range("roomDimsIn.ceilingH", self.ceiling_h, 60.0, 240.0)?;
        if let Some(knee) = self.knee_wall_h {
            check_range("roomDimsIn.kneeWallH", knee, 24.0, 180.0)?;
        }
        Ok(())
    }

    /// Matches `src/domain/roomScan.js` `getWallDimensions`:
    /// - north: (length, ceilingH)
    /// - south: (length, kneeWallH ?? ceilingH)
    /// - east/west: (width, ceilingH)
    pub fn wall_dimensions(&self, wall_id: WallId) -> (f64, f64) {
        match wall_id {
            WallId::North => (self.length, self.ceiling_h),
            WallId::South => (self.length, self.knee_wall_h.unwrap_or(self.ceiling_h)),
            WallId::East | WallId::West => (self.width, self.ceiling_h),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolvedBaseboard {
    pub height_in: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protrusion_in: Option<f64>,
    pub confidence: f64,
}

impl SolvedBaseboard {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_range("baseboard.heightIn", self.height_in, 0.0, 16.0)?;
        if let Some(prot) = self.protrusion_in {
            check_range("baseboard.protrusionIn", prot, 0.0, 4.0)?;
        }
        check_range("baseboard.confidence", self.confidence, 0.0, 1.0)?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolvedFeature {
    pub id: String,
    pub kind: FeatureKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub offset_in: f64,
    pub width_in: f64,
    pub height_in: f64,
    pub bottom_in: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth_delta_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trim_width_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hinge_side: Option<HingeSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_cols: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_rows: Option<u8>,
    pub confidence: f64,
}

impl SolvedFeature {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_str_len("feature.id", &self.id, 1, 64)?;
        if let Some(label) = &self.label {
            check_str_len("feature.label", label, 0, 80)?;
        }
        check_range("feature.offsetIn", self.offset_in, 0.0, 480.0)?;
        check_range("feature.widthIn", self.width_in, 1.0, 480.0)?;
        check_range("feature.heightIn", self.height_in, 1.0, 240.0)?;
        check_range("feature.bottomIn", self.bottom_in, 0.0, 240.0)?;
        if let Some(dd) = self.depth_delta_in {
            check_range("feature.depthDeltaIn", dd, -36.0, 36.0)?;
        }
        if let Some(tw) = self.trim_width_in {
            check_range("feature.trimWidthIn", tw, 0.0, 12.0)?;
        }
        if let Some(cols) = self.grid_cols {
            if !(1..=12).contains(&cols) {
                return Err(ValidationError(
                    "feature.gridCols must be between 1 and 12".to_string(),
                ));
            }
        }
        if let Some(rows) = self.grid_rows {
            if !(1..=12).contains(&rows) {
                return Err(ValidationError(
                    "feature.gridRows must be between 1 and 12".to_string(),
                ));
            }
        }
        check_range("feature.confidence", self.confidence, 0.0, 1.0)?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolvedWall {
    pub wall_id: WallId,
    pub wall_width_in: f64,
    pub wall_height_in: f64,
    pub scale_px_per_in: f64,
    pub reprojection_error_px: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth_coverage_ratio: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detector_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub baseboard: Option<SolvedBaseboard>,
    pub features: Vec<SolvedFeature>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warnings: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sampled_wall_color_hex: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sampled_trim_color_hex: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_roughness: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_confidence: Option<f64>,
}

impl SolvedWall {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_range("wall.wallWidthIn", self.wall_width_in, 12.0, 480.0)?;
        check_range("wall.wallHeightIn", self.wall_height_in, 24.0, 240.0)?;
        check_range("wall.scalePxPerIn", self.scale_px_per_in, 1.0, 40.0)?;
        check_range(
            "wall.reprojectionErrorPx",
            self.reprojection_error_px,
            0.0,
            100.0,
        )?;
        if let Some(ratio) = self.depth_coverage_ratio {
            check_range("wall.depthCoverageRatio", ratio, 0.0, 1.0)?;
        }
        if let Some(det) = &self.detector_used {
            check_str_len("wall.detectorUsed", det, 0, 64)?;
        }
        if let Some(bb) = &self.baseboard {
            bb.validate()?;
        }
        if self.features.len() > MAX_FEATURES_PER_WALL {
            return Err(ValidationError(format!(
                "wall.features exceeds maximum of {MAX_FEATURES_PER_WALL}"
            )));
        }
        for feature in &self.features {
            feature.validate()?;
        }
        if let Some(warnings) = &self.warnings {
            if warnings.len() > MAX_WARNINGS_PER_WALL {
                return Err(ValidationError(format!(
                    "wall.warnings exceeds maximum of {MAX_WARNINGS_PER_WALL}"
                )));
            }
            for warning in warnings {
                check_str_len("wall.warning", warning, 0, 200)?;
            }
        }
        if let Some(hex) = &self.sampled_wall_color_hex {
            check_hex_color("wall.sampledWallColorHex", hex)?;
        }
        if let Some(hex) = &self.sampled_trim_color_hex {
            check_hex_color("wall.sampledTrimColorHex", hex)?;
        }
        if let Some(r) = self.estimated_roughness {
            check_range("wall.estimatedRoughness", r, 0.0, 1.0)?;
        }
        if let Some(c) = self.color_confidence {
            check_range("wall.colorConfidence", c, 0.0, 1.0)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoomScanBundle {
    pub schema_version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scan_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    pub source_mode: SourceMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_model: Option<String>,
    pub room_dims_in: RoomDimsIn,
    pub walls: Vec<SolvedWall>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub perimeter_vertices_in: Option<Vec<PerimeterVertexIn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loop_closure_error_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tape_calibrated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sampled_materials: Option<Vec<SampledMaterialSwatch>>,
}

impl RoomScanBundle {
    pub fn validate(&self) -> Result<(), ValidationError> {
        if !(1..=2).contains(&self.schema_version) {
            return Err(ValidationError("schemaVersion must be 1 or 2".to_string()));
        }
        if let Some(id) = &self.scan_id {
            check_str_len("scanId", id, 0, 64)?;
        }
        if let Some(created) = &self.created_at {
            check_str_len("createdAt", created, 0, 64)?;
        }
        if let Some(model) = &self.device_model {
            check_str_len("deviceModel", model, 0, 64)?;
        }
        self.room_dims_in.validate()?;
        if self.walls.is_empty() || self.walls.len() > MAX_WALLS {
            return Err(ValidationError(format!(
                "walls must contain between 1 and {MAX_WALLS} entries"
            )));
        }
        for wall in &self.walls {
            wall.validate()?;
        }
        if let Some(verts) = &self.perimeter_vertices_in {
            validate_perimeter_vertices(verts)?;
        }
        if let Some(err_in) = self.loop_closure_error_in {
            check_range("loopClosureErrorIn", err_in, 0.0, 120.0)?;
        }
        if let Some(materials) = &self.sampled_materials {
            if materials.len() > MAX_SAMPLED_MATERIALS {
                return Err(ValidationError(format!(
                    "sampledMaterials exceeds maximum of {MAX_SAMPLED_MATERIALS}"
                )));
            }
            for swatch in materials {
                swatch.validate()?;
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CameraIntrinsics {
    pub fx: f64,
    pub fy: f64,
    pub cx: f64,
    pub cy: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_height: Option<u32>,
}

impl CameraIntrinsics {
    pub fn validate(&self) -> Result<(), ValidationError> {
        check_range("intrinsics.fx", self.fx, 10.0, 20_000.0)?;
        check_range("intrinsics.fy", self.fy, 10.0, 20_000.0)?;
        check_range("intrinsics.cx", self.cx, -1_000.0, 16_384.0)?;
        check_range("intrinsics.cy", self.cy, -1_000.0, 16_384.0)?;
        if let Some(w) = self.image_width {
            if w == 0 || w > 8192 {
                return Err(ValidationError(
                    "intrinsics.imageWidth must be between 1 and 8192".to_string(),
                ));
            }
        }
        if let Some(h) = self.image_height {
            if h == 0 || h > 8192 {
                return Err(ValidationError(
                    "intrinsics.imageHeight must be between 1 and 8192".to_string(),
                ));
            }
        }
        Ok(())
    }

    pub fn scaled(&self, sx: f64, sy: f64) -> Self {
        Self {
            fx: self.fx * sx,
            fy: self.fy * sy,
            cx: self.cx * sx,
            cy: self.cy * sy,
            image_width: self.image_width.map(|w| ((w as f64) * sx).round() as u32),
            image_height: self.image_height.map(|h| ((h as f64) * sy).round() as u32),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CameraPose {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation_quaternion: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gravity_in_camera: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch_deg: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roll_deg: Option<f64>,
}

impl CameraPose {
    pub fn validate(&self) -> Result<(), ValidationError> {
        if let Some(pos) = self.position {
            if !pos.iter().all(|v| v.is_finite() && v.abs() < 10_000.0) {
                return Err(ValidationError(
                    "cameraPose.position is invalid".to_string(),
                ));
            }
        }
        if let Some(q) = self.rotation_quaternion {
            if !q.iter().all(|v| v.is_finite()) {
                return Err(ValidationError(
                    "cameraPose.rotationQuaternion must be finite".to_string(),
                ));
            }
        }
        if let Some(g) = self.gravity_in_camera {
            if !g.iter().all(|v| v.is_finite()) {
                return Err(ValidationError(
                    "cameraPose.gravityInCamera must be finite".to_string(),
                ));
            }
        }
        if let Some(pitch) = self.pitch_deg {
            check_range("cameraPose.pitchDeg", pitch, -180.0, 180.0)?;
        }
        if let Some(roll) = self.roll_deg {
            check_range("cameraPose.rollDeg", roll, -180.0, 180.0)?;
        }
        Ok(())
    }

    /// Projects camera-frame gravity-up vector onto the 2D image plane direction if non-degenerate.
    /// When `gravity_in_camera` is absent and `rotation_quaternion` `[qx, qy, qz, qw]` is present,
    /// rotates world gravity `(0.0, -1.0, 0.0)` by the inverse unit quaternion `(-qx, -qy, -qz, qw)`.
    pub fn image_up_direction(&self) -> Option<[f64; 2]> {
        let g = self.gravity_in_camera.or_else(|| {
            let [qx, qy, qz, qw] = self.rotation_quaternion?;
            let norm_sq = qx * qx + qy * qy + qz * qz + qw * qw;
            if !norm_sq.is_finite() || norm_sq < 1e-12 {
                return None;
            }
            let q_inv = nalgebra::UnitQuaternion::new_normalize(nalgebra::Quaternion::new(
                qw, -qx, -qy, -qz,
            ));
            let rotated = q_inv.transform_vector(&nalgebra::Vector3::new(0.0, -1.0, 0.0));
            let out = [rotated.x, rotated.y, rotated.z];
            out.iter().all(|v| v.is_finite()).then_some(out)
        })?;
        // In standard image coords (+X right, +Y down), "up" is opposite downward gravity.
        let ux = -g[0];
        let uy = -g[1];
        let norm = ux.hypot(uy);
        if norm > 0.15 && norm.is_finite() {
            Some([ux / norm, uy / norm])
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoughFeatureHint {
    pub kind: FeatureKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bottom_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height_in: Option<f64>,
    /// Normalized `[ymin, xmin, ymax, xmax]` in `0..=1000` on the rectified wall image.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub box_2d: Option<[f64; 4]>,
    /// Normalized RGB tap coordinate X in `0.0..=1.0`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    /// Normalized RGB tap coordinate Y in `0.0..=1.0`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hinge_side: Option<HingeSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_cols: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_rows: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
}

impl RoughFeatureHint {
    pub fn validate(&self) -> Result<(), ValidationError> {
        if let Some(label) = &self.label {
            check_str_len("roughHint.label", label, 0, 80)?;
        }
        let has_inches = self.offset_in.is_some()
            && self.bottom_in.is_some()
            && self.width_in.is_some()
            && self.height_in.is_some();
        let has_box = self.box_2d.is_some();
        if self.x.is_some() != self.y.is_some() {
            return Err(ValidationError(
                "roughHint.x and roughHint.y must either both be provided or both be omitted"
                    .to_string(),
            ));
        }
        let has_tap = self.x.is_some() && self.y.is_some();
        if !has_inches && !has_box && !has_tap {
            return Err(ValidationError(
                "roughHint must provide (offsetIn, bottomIn, widthIn, heightIn), box2d, or (x, y)"
                    .to_string(),
            ));
        }
        if has_inches {
            check_range(
                "roughHint.offsetIn",
                self.offset_in.unwrap_or(0.0),
                0.0,
                480.0,
            )?;
            check_range(
                "roughHint.bottomIn",
                self.bottom_in.unwrap_or(0.0),
                0.0,
                240.0,
            )?;
            check_range(
                "roughHint.widthIn",
                self.width_in.unwrap_or(0.0),
                1.0,
                480.0,
            )?;
            check_range(
                "roughHint.heightIn",
                self.height_in.unwrap_or(0.0),
                1.0,
                240.0,
            )?;
        }
        if let Some(b) = self.box_2d {
            if !b.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1000.0) {
                return Err(ValidationError(
                    "roughHint.box2d coordinates must be within 0..=1000".to_string(),
                ));
            }
            if b[2] <= b[0] || b[3] <= b[1] {
                return Err(ValidationError(
                    "roughHint.box2d must satisfy ymax > ymin and xmax > xmin".to_string(),
                ));
            }
        }
        if let Some(x) = self.x {
            check_range("roughHint.x", x, 0.0, 1.0)?;
        }
        if let Some(y) = self.y {
            check_range("roughHint.y", y, 0.0, 1.0)?;
        }
        if let Some(cols) = self.grid_cols {
            if !(1..=12).contains(&cols) {
                return Err(ValidationError(
                    "roughHint.gridCols must be between 1 and 12".to_string(),
                ));
            }
        }
        if let Some(rows) = self.grid_rows {
            if !(1..=12).contains(&rows) {
                return Err(ValidationError(
                    "roughHint.gridRows must be between 1 and 12".to_string(),
                ));
            }
        }
        if let Some(conf) = self.confidence {
            check_range("roughHint.confidence", conf, 0.0, 1.0)?;
        }
        Ok(())
    }

    /// Projects a tap-only normalized RGB hint `(x, y)` through the wall homography to seed
    /// metric wall-inch architectural prior bounds clamped within `[0..wall_w_in, 0..wall_h_in]`.
    /// Returns `Some(self.clone())` unchanged if the hint already specifies inches or `box_2d`.
    pub fn resolve_tap_with_homography(
        &self,
        rgb_w: u32,
        rgb_h: u32,
        h_img_to_wall: &nalgebra::Matrix3<f64>,
        wall_w_in: f64,
        wall_h_in: f64,
    ) -> Option<RoughFeatureHint> {
        let has_inches = self.offset_in.is_some()
            && self.bottom_in.is_some()
            && self.width_in.is_some()
            && self.height_in.is_some();
        if has_inches || self.box_2d.is_some() {
            return Some(self.clone());
        }

        let (nx, ny) = (self.x?, self.y?);
        if rgb_w == 0
            || rgb_h == 0
            || !wall_w_in.is_finite()
            || !wall_h_in.is_finite()
            || wall_w_in < 1.0
            || wall_h_in < 1.0
            || !nx.is_finite()
            || !ny.is_finite()
            || !(0.0..=1.0).contains(&nx)
            || !(0.0..=1.0).contains(&ny)
        {
            return None;
        }

        let tap_px = Point2D::new(nx * rgb_w as f64, ny * rgb_h as f64);
        let wall_pt = crate::math::homography::project_point(h_img_to_wall, tap_px)?;
        let (wx_in, wy_in) = (wall_pt.x, wall_pt.y);

        let (offset_in, bottom_in, width_in, height_in) = match self.kind {
            FeatureKind::Baseboard => (0.0, 0.0, wall_w_in, 4.5_f64.min(wall_h_in)),
            _ => {
                let (prior_w, prior_h, floor_anchored): (f64, f64, bool) = match self.kind {
                    FeatureKind::Door => (32.0, 80.0, true),
                    FeatureKind::ClosetDoor => (30.0, 68.0, true),
                    FeatureKind::Window => (30.0, 42.0, false),
                    FeatureKind::GlassBlockWindow => (18.0, 24.0, false),
                    FeatureKind::Bookcase => (36.0, 48.0, false),
                    FeatureKind::Radiator => (36.0, 12.0, true),
                    FeatureKind::Baseboard => unreachable!(),
                    FeatureKind::DoorTrim | FeatureKind::WindowTrim | FeatureKind::FurnitureBox => {
                        (28.0, 28.0, false)
                    }
                };
                let w = prior_w.min(wall_w_in);
                let h = prior_h.min(wall_h_in);
                let off = (wx_in - w * 0.5).clamp(0.0, (wall_w_in - w).max(0.0));
                let bot = if floor_anchored {
                    0.0
                } else {
                    (wy_in - h * 0.5).clamp(0.0, (wall_h_in - h).max(0.0))
                };
                (off, bot, w, h)
            }
        };

        let mut resolved = self.clone();
        resolved.offset_in = Some(offset_in);
        resolved.bottom_in = Some(bottom_in);
        resolved.width_in = Some(width_in);
        resolved.height_in = Some(height_in);
        Some(resolved)
    }

    /// Converts hint bounds into `(offset_in, bottom_in, width_in, height_in)` metric wall inches.
    pub fn to_wall_inches(
        &self,
        wall_width_in: f64,
        wall_height_in: f64,
    ) -> Option<(f64, f64, f64, f64)> {
        if let (Some(o), Some(b), Some(w), Some(h)) = (
            self.offset_in,
            self.bottom_in,
            self.width_in,
            self.height_in,
        ) {
            return Some((o, b, w, h));
        }
        let [ymin, xmin, ymax, xmax] = self.box_2d?;
        // Gemini box_2d is top-down [ymin, xmin, ymax, xmax] on 0..1000.
        let offset = (xmin / 1000.0) * wall_width_in;
        let width = ((xmax - xmin) / 1000.0) * wall_width_in;
        let bottom = ((1000.0 - ymax) / 1000.0) * wall_height_in;
        let height = ((ymax - ymin) / 1000.0) * wall_height_in;
        if width >= 1.0 && height >= 1.0 {
            Some((offset, bottom, width, height))
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WallSolveMetadata {
    pub wall_id: WallId,
    pub room_dims_in: RoomDimsIn,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall_width_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall_height_in: Option<f64>,
    pub intrinsics: CameraIntrinsics,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camera_pose: Option<CameraPose>,
    /// Ordered clockwise in image coordinates: `[TL, TR, BR, BL]`.
    pub wall_corner_pixels: [Point2D; 4],
    #[serde(default)]
    pub rough_hints: Vec<RoughFeatureHint>,
    #[serde(default)]
    pub allow_gemini: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_mode: Option<SourceMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth_coverage_ratio: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth_height: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub perimeter_vertices_in: Option<Vec<PerimeterVertexIn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loop_closure_error_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tape_calibrated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient_color_correction_rgba: Option<[f64; 4]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub white_balance_reference_rgb: Option<[u8; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sample_wall_swatch: Option<bool>,
}

impl WallSolveMetadata {
    pub fn resolved_wall_dims(&self) -> (f64, f64) {
        let (default_w, default_h) = self.room_dims_in.wall_dimensions(self.wall_id);
        (
            self.wall_width_in.unwrap_or(default_w),
            self.wall_height_in.unwrap_or(default_h),
        )
    }

    pub fn validate(&self) -> Result<(), ValidationError> {
        self.room_dims_in.validate()?;
        let (w, h) = self.resolved_wall_dims();
        check_range("wallWidthIn", w, 12.0, 480.0)?;
        check_range("wallHeightIn", h, 24.0, 240.0)?;
        self.intrinsics.validate()?;
        if let Some(pose) = &self.camera_pose {
            pose.validate()?;
        }
        for pt in &self.wall_corner_pixels {
            if !pt.is_finite() {
                return Err(ValidationError(
                    "wallCornerPixels must contain finite coordinates".to_string(),
                ));
            }
        }
        if self.rough_hints.len() > MAX_FEATURES_PER_WALL {
            return Err(ValidationError(format!(
                "roughHints exceeds maximum of {MAX_FEATURES_PER_WALL}"
            )));
        }
        for hint in &self.rough_hints {
            hint.validate()?;
        }
        if let Some(model) = &self.device_model {
            check_str_len("deviceModel", model, 0, 64)?;
        }
        if let Some(ratio) = self.depth_coverage_ratio {
            check_range("depthCoverageRatio", ratio, 0.0, 1.0)?;
        }
        if let Some(dw) = self.depth_width {
            if dw == 0 || dw > 4096 {
                return Err(ValidationError(
                    "depthWidth must be between 1 and 4096".to_string(),
                ));
            }
        }
        if let Some(dh) = self.depth_height {
            if dh == 0 || dh > 4096 {
                return Err(ValidationError(
                    "depthHeight must be between 1 and 4096".to_string(),
                ));
            }
        }
        if let Some(verts) = &self.perimeter_vertices_in {
            validate_perimeter_vertices(verts)?;
        }
        if let Some(err_in) = self.loop_closure_error_in {
            check_range("loopClosureErrorIn", err_in, 0.0, 120.0)?;
        }
        if let Some(rgba) = self.ambient_color_correction_rgba {
            check_ambient_color_correction("ambientColorCorrectionRgba", rgba)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolvedWallResponse {
    pub schema_version: u32,
    pub scan_id: String,
    pub created_at: String,
    pub source_mode: SourceMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_model: Option<String>,
    pub room_dims_in: RoomDimsIn,
    pub wall: SolvedWall,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub handoff_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub handoff_expires_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub perimeter_vertices_in: Option<Vec<PerimeterVertexIn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loop_closure_error_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tape_calibrated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sampled_materials: Option<Vec<SampledMaterialSwatch>>,
}

impl SolvedWallResponse {
    pub fn validate(&self) -> Result<(), ValidationError> {
        if !(1..=2).contains(&self.schema_version) {
            return Err(ValidationError("schemaVersion must be 1 or 2".to_string()));
        }
        check_str_len("scanId", &self.scan_id, 1, 64)?;
        check_str_len("createdAt", &self.created_at, 1, 64)?;
        if let Some(model) = &self.device_model {
            check_str_len("deviceModel", model, 0, 64)?;
        }
        self.room_dims_in.validate()?;
        self.wall.validate()?;
        if let Some(code) = &self.handoff_code {
            check_str_len("handoffCode", code, 1, 32)?;
        }
        if let Some(exp) = &self.handoff_expires_at {
            check_str_len("handoffExpiresAt", exp, 1, 64)?;
        }
        if let Some(verts) = &self.perimeter_vertices_in {
            validate_perimeter_vertices(verts)?;
        }
        if let Some(err_in) = self.loop_closure_error_in {
            check_range("loopClosureErrorIn", err_in, 0.0, 120.0)?;
        }
        if let Some(materials) = &self.sampled_materials {
            if materials.len() > MAX_SAMPLED_MATERIALS {
                return Err(ValidationError(format!(
                    "sampledMaterials exceeds maximum of {MAX_SAMPLED_MATERIALS}"
                )));
            }
            for swatch in materials {
                swatch.validate()?;
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffCreateResponse {
    pub code: String,
    pub expires_at: String,
    pub ttl_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub status: String,
    pub version: String,
    pub gemini_enabled: bool,
    pub gemini_model: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorEnvelope {
    pub code: String,
    pub message: String,
    pub request_id: String,
}

fn check_range(name: &str, value: f64, min: f64, max: f64) -> Result<(), ValidationError> {
    if !value.is_finite() || value < min || value > max {
        return Err(ValidationError(format!(
            "{name} must be a finite number in [{min}, {max}]"
        )));
    }
    Ok(())
}

fn check_positive_upper(name: &str, value: f64, max: f64) -> Result<(), ValidationError> {
    if !value.is_finite() || value <= 0.0 || value > max {
        return Err(ValidationError(format!(
            "{name} must be a finite number in (0, {max}]"
        )));
    }
    Ok(())
}

fn check_ambient_color_correction(name: &str, rgba: [f64; 4]) -> Result<(), ValidationError> {
    for (idx, &v) in rgba.iter().enumerate() {
        if !v.is_finite() || !(0.05..=5.0).contains(&v) {
            return Err(ValidationError(format!(
                "{name}[{idx}] must be a finite number in [0.05, 5.0]"
            )));
        }
    }
    Ok(())
}

fn check_safe_id(name: &str, value: &str, min: usize, max: usize) -> Result<(), ValidationError> {
    if value.len() < min || value.len() > max {
        return Err(ValidationError(format!(
            "{name} length must be between {min} and {max} characters"
        )));
    }
    if !value
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return Err(ValidationError(format!(
            "{name} must match ^[A-Za-z0-9_-]{{1,64}}$"
        )));
    }
    Ok(())
}

fn check_hex_color(name: &str, value: &str) -> Result<(), ValidationError> {
    let bytes = value.as_bytes();
    if bytes.len() != 7
        || bytes[0] != b'#'
        || !bytes[1..]
            .iter()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    {
        return Err(ValidationError(format!(
            "{name} must be a lowercase 6-digit hex color (^#[0-9a-f]{{6}}$)"
        )));
    }
    Ok(())
}

fn check_str_len(name: &str, value: &str, min: usize, max: usize) -> Result<(), ValidationError> {
    let len = value.chars().count();
    if len < min || len > max {
        return Err(ValidationError(format!(
            "{name} length must be between {min} and {max} characters"
        )));
    }
    if value.chars().any(|c| c.is_control()) {
        return Err(ValidationError(format!(
            "{name} must not contain control characters"
        )));
    }
    Ok(())
}

pub fn round_tenth(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

pub fn sanitize_short_text(raw: &str, max_len: usize) -> String {
    raw.chars()
        .filter(|c| !c.is_control())
        .take(max_len)
        .collect::<String>()
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_fields_and_invalid_schema_version() {
        let bad_json = r#"{
            "schemaVersion": 3,
            "sourceMode": "photo_only",
            "roomDimsIn": { "width": 120, "length": 144, "ceilingH": 96 },
            "walls": [{
                "wallId": "north",
                "wallWidthIn": 144,
                "wallHeightIn": 96,
                "scalePxPerIn": 10,
                "reprojectionErrorPx": 0.2,
                "features": []
            }]
        }"#;
        let bundle: RoomScanBundle = serde_json::from_str(bad_json).expect("parses");
        assert!(bundle.validate().is_err());

        let extra_field = r#"{
            "schemaVersion": 1,
            "sourceMode": "photo_only",
            "extra": true,
            "roomDimsIn": { "width": 120, "length": 144, "ceilingH": 96 },
            "walls": []
        }"#;
        assert!(serde_json::from_str::<RoomScanBundle>(extra_field).is_err());
    }

    #[test]
    fn validates_n_gon_perimeter_and_whole_house_bounds() {
        // 6-vertex L-shaped room
        let l_verts = vec![
            PerimeterVertexIn::new(0.0, 0.0),
            PerimeterVertexIn::new(180.0, 0.0),
            PerimeterVertexIn::new(180.0, 96.0),
            PerimeterVertexIn::new(96.0, 96.0),
            PerimeterVertexIn::new(96.0, 168.0),
            PerimeterVertexIn::new(0.0, 168.0),
        ];
        validate_perimeter_vertices(&l_verts).expect("valid L-shaped room");

        // Whole-house closet (36x36) and great room (480x480, 240" ceiling)
        let closet = RoomDimsIn {
            width: 36.0,
            length: 36.0,
            ceiling_h: 60.0,
            knee_wall_h: Some(24.0),
        };
        closet.validate().expect("valid closet dims");

        let great_room = RoomDimsIn {
            width: 480.0,
            length: 480.0,
            ceiling_h: 240.0,
            knee_wall_h: Some(180.0),
        };
        great_room.validate().expect("valid great room dims");

        // Reject < 3 vertices
        assert!(validate_perimeter_vertices(&l_verts[..2]).is_err());

        // Reject > 16 vertices
        let too_many: Vec<PerimeterVertexIn> = (0..17)
            .map(|i| {
                let a = (i as f64) * std::f64::consts::TAU / 17.0;
                PerimeterVertexIn::new(100.0 * a.cos(), 100.0 * a.sin())
            })
            .collect();
        assert!(validate_perimeter_vertices(&too_many).is_err());

        // Reject collinear zero-area polygon
        let collinear = vec![
            PerimeterVertexIn::new(0.0, 0.0),
            PerimeterVertexIn::new(60.0, 0.0),
            PerimeterVertexIn::new(120.0, 0.0),
        ];
        assert!(validate_perimeter_vertices(&collinear).is_err());

        // Reject short edge (< 6")
        let short_edge = vec![
            PerimeterVertexIn::new(0.0, 0.0),
            PerimeterVertexIn::new(4.0, 0.0),
            PerimeterVertexIn::new(100.0, 100.0),
        ];
        assert!(validate_perimeter_vertices(&short_edge).is_err());

        // Reject coordinate out of [-600, 600]
        let out_of_range = vec![
            PerimeterVertexIn::new(0.0, 0.0),
            PerimeterVertexIn::new(650.0, 0.0),
            PerimeterVertexIn::new(0.0, 100.0),
        ];
        assert!(validate_perimeter_vertices(&out_of_range).is_err());
    }

    #[test]
    fn validates_camel_case_schema_bundle() {
        let json = r#"{
            "schemaVersion": 1,
            "scanId": "scan-1",
            "createdAt": "2026-12-29T00:00:00Z",
            "sourceMode": "arcore_depth_fused",
            "deviceModel": "Pixel 10a",
            "roomDimsIn": { "width": 120, "length": 144, "ceilingH": 96, "kneeWallH": 60 },
            "walls": [{
                "wallId": "north",
                "wallWidthIn": 144,
                "wallHeightIn": 96,
                "scalePxPerIn": 10,
                "reprojectionErrorPx": 0.2,
                "depthCoverageRatio": 0.85,
                "detectorUsed": "edge_depth_v1",
                "baseboard": { "heightIn": 4.2, "protrusionIn": 0.6, "confidence": 0.9 },
                "features": [{
                    "id": "f1",
                    "kind": "glass_block_window",
                    "label": "Glass block window",
                    "offsetIn": 24,
                    "widthIn": 30,
                    "heightIn": 24,
                    "bottomIn": 48,
                    "depthDeltaIn": -4.0,
                    "trimWidthIn": 2.5,
                    "gridCols": 4,
                    "gridRows": 3,
                    "confidence": 0.88
                }],
                "warnings": []
            }]
        }"#;
        let bundle: RoomScanBundle = serde_json::from_str(json).expect("valid bundle");
        bundle.validate().expect("passes validation");
        assert_eq!(
            bundle.room_dims_in.wall_dimensions(WallId::South),
            (144.0, 60.0)
        );
        assert_eq!(
            bundle.room_dims_in.wall_dimensions(WallId::East),
            (120.0, 96.0)
        );
    }

    #[test]
    fn converts_box2d_to_wall_inches() {
        let hint = RoughFeatureHint {
            kind: FeatureKind::Door,
            label: Some("Entry".to_string()),
            offset_in: None,
            bottom_in: None,
            width_in: None,
            height_in: None,
            box_2d: Some([166.6667, 100.0, 1000.0, 400.0]),
            x: None,
            y: None,
            hinge_side: Some(HingeSide::Left),
            grid_cols: None,
            grid_rows: None,
            confidence: Some(0.8),
        };
        let (off, bot, w, h) = hint.to_wall_inches(100.0, 96.0).expect("converted");
        assert!((off - 10.0).abs() < 0.01);
        assert!(bot.abs() < 0.01);
        assert!((w - 30.0).abs() < 0.01);
        assert!((h - 80.0).abs() < 0.01);
    }

    #[test]
    fn validates_camera_pose_angles_and_derives_up_from_quaternion() {
        let mut pose = CameraPose {
            position: Some([0.0, 1.5, -2.0]),
            rotation_quaternion: Some([0.0, 0.0, 0.0, 1.0]),
            gravity_in_camera: None,
            pitch_deg: Some(15.0),
            roll_deg: Some(-10.0),
        };
        pose.validate().expect("valid pose");
        let up = pose.image_up_direction().expect("derived from quaternion");
        assert!(up[0].abs() < 1e-6);
        assert!((up[1] - 1.0).abs() < 1e-6);

        // 90 deg roll about +Z: q = [0, 0, sin(45), cos(45)]
        let s = std::f64::consts::FRAC_1_SQRT_2;
        pose.rotation_quaternion = Some([0.0, 0.0, s, s]);
        let rolled_up = pose.image_up_direction().expect("rolled up");
        assert!((rolled_up[0] - 1.0).abs() < 1e-6);
        assert!(rolled_up[1].abs() < 1e-6);

        // Reject out-of-range pitch/roll
        pose.pitch_deg = Some(181.0);
        assert!(pose.validate().is_err());
        pose.pitch_deg = Some(0.0);
        pose.roll_deg = Some(-180.5);
        assert!(pose.validate().is_err());
    }

    #[test]
    fn resolves_tap_hints_with_homography_and_priors() {
        // Axis-aligned wall in 1000x1000 image: [0..1000]x[0..1000] -> [0..144]x[96..0]
        let corners = [
            Point2D::new(0.0, 0.0),
            Point2D::new(1000.0, 0.0),
            Point2D::new(1000.0, 1000.0),
            Point2D::new(0.0, 1000.0),
        ];
        let h = crate::math::homography::solve_wall_homography(&corners, 144.0, 96.0, None)
            .expect("homography");

        let make_tap = |kind: FeatureKind, x: f64, y: f64| RoughFeatureHint {
            kind,
            label: None,
            offset_in: None,
            bottom_in: None,
            width_in: None,
            height_in: None,
            box_2d: None,
            x: Some(x),
            y: Some(y),
            hinge_side: None,
            grid_cols: None,
            grid_rows: None,
            confidence: None,
        };

        let cases = [
            (FeatureKind::Door, 0.5, 0.5, (56.0, 0.0, 32.0, 80.0)),
            (FeatureKind::ClosetDoor, 0.5, 0.5, (57.0, 0.0, 30.0, 68.0)),
            (FeatureKind::Window, 0.5, 0.5, (57.0, 27.0, 30.0, 42.0)),
            (
                FeatureKind::GlassBlockWindow,
                0.5,
                0.5,
                (63.0, 36.0, 18.0, 24.0),
            ),
            (FeatureKind::Bookcase, 0.5, 0.5, (54.0, 24.0, 36.0, 48.0)),
            (FeatureKind::Radiator, 0.5, 0.5, (54.0, 0.0, 36.0, 12.0)),
            (FeatureKind::Baseboard, 0.5, 0.9, (0.0, 0.0, 144.0, 4.5)),
            (
                FeatureKind::FurnitureBox,
                0.5,
                0.5,
                (58.0, 34.0, 28.0, 28.0),
            ),
        ];

        for (kind, tx, ty, expected) in cases {
            let hint = make_tap(kind, tx, ty);
            hint.validate().expect("valid tap hint");
            let resolved = hint
                .resolve_tap_with_homography(1000, 1000, &h.h_img_to_wall, 144.0, 96.0)
                .expect("resolved");
            let got = resolved.to_wall_inches(144.0, 96.0).expect("wall inches");
            assert!(
                (got.0 - expected.0).abs() < 0.1
                    && (got.1 - expected.1).abs() < 0.1
                    && (got.2 - expected.2).abs() < 0.1
                    && (got.3 - expected.3).abs() < 0.1,
                "{kind:?}: got {got:?}, expected {expected:?}"
            );
        }

        // Clamps near edge taps inside [0..wall_w_in, 0..wall_h_in]
        let edge_win = make_tap(FeatureKind::Window, 0.01, 0.01);
        let resolved_edge = edge_win
            .resolve_tap_with_homography(1000, 1000, &h.h_img_to_wall, 144.0, 96.0)
            .expect("clamped");
        let (off, bot, w, ht) = resolved_edge.to_wall_inches(144.0, 96.0).unwrap();
        assert!(off >= 0.0 && off + w <= 144.0 + 1e-6);
        assert!(bot >= 0.0 && bot + ht <= 96.0 + 1e-6);

        // Passthrough when inches already present
        let explicit = RoughFeatureHint {
            kind: FeatureKind::Door,
            label: None,
            offset_in: Some(10.0),
            bottom_in: Some(0.0),
            width_in: Some(30.0),
            height_in: Some(80.0),
            box_2d: None,
            x: None,
            y: None,
            hinge_side: None,
            grid_cols: None,
            grid_rows: None,
            confidence: None,
        };
        assert_eq!(
            explicit.resolve_tap_with_homography(1000, 1000, &h.h_img_to_wall, 144.0, 96.0),
            Some(explicit)
        );
    }
}
