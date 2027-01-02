package com.threedplanner.roomscanner.model

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Shared JSON serializer matching docs/schemas/room-vision-v1.json 1:1.
 * `explicitNulls = false` omits absent optional fields so generated JSON passes
 * strict Draft 2020-12 schema checks where optional properties disallow `null`.
 */
@OptIn(ExperimentalSerializationApi::class)
object RoomScanJson {
  val compact: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
  }

  val pretty: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
    prettyPrint = true
  }
}

/**
 * Bounds mirrored verbatim from docs/schemas/room-vision-v1.json.
 */
object RoomPerimeterLimits {
  const val SCHEMA_VERSION: Int = 1
  const val WIDTH_MIN_IN: Double = 36.0
  const val WIDTH_MAX_IN: Double = 480.0
  const val LENGTH_MIN_IN: Double = 36.0
  const val LENGTH_MAX_IN: Double = 480.0
  const val CEILING_MIN_IN: Double = 60.0
  const val CEILING_MAX_IN: Double = 240.0
  const val KNEE_WALL_MIN_IN: Double = 24.0
  const val KNEE_WALL_MAX_IN: Double = 180.0
  const val MAX_HANDOFF_BYTES: Int = 64 * 1024
  const val MAX_WALLS: Int = 16
  const val MAX_FEATURES_PER_WALL: Int = 64
  const val MIN_PERIMETER_VERTICES: Int = 3
  const val MAX_PERIMETER_VERTICES: Int = 16
}

@Serializable
data class PerimeterVertexInDto(
  val xIn: Double,
  val zIn: Double,
)

@Serializable
enum class WallId(val displayName: String, val shortLabel: String) {
  @SerialName("north")
  NORTH("North Wall", "N"),

  @SerialName("south")
  SOUTH("South Knee Wall", "S"),

  @SerialName("east")
  EAST("East Wall", "E"),

  @SerialName("west")
  WEST("West Wall", "W"),
}

@Serializable
enum class ScanSourceMode {
  @SerialName("arcore_depth_fused")
  ARCORE_DEPTH_FUSED,

  @SerialName("photo_only")
  PHOTO_ONLY,
}

@Serializable
enum class ScanFeatureKind(val displayName: String) {
  @SerialName("baseboard")
  BASEBOARD("Baseboard"),

  @SerialName("door")
  DOOR("Entry Door"),

  @SerialName("closet_door")
  CLOSET_DOOR("Closet Door"),

  @SerialName("door_trim")
  DOOR_TRIM("Door Trim"),

  @SerialName("window")
  WINDOW("Window"),

  @SerialName("glass_block_window")
  GLASS_BLOCK_WINDOW("Glass Block"),

  @SerialName("window_trim")
  WINDOW_TRIM("Window Trim"),

  @SerialName("bookcase")
  BOOKCASE("Bookcase"),

  @SerialName("radiator")
  RADIATOR("Radiator"),

  @SerialName("furniture_box")
  FURNITURE_BOX("Furniture"),
}

@Serializable
enum class HingeSide {
  @SerialName("left")
  LEFT,

  @SerialName("right")
  RIGHT,
}

@Serializable
enum class MaterialCategoryDto(val displayName: String, val wireValue: String) {
  @SerialName("wall_paint")
  WALL_PAINT("Wall Paint", "wall_paint"),

  @SerialName("wood")
  WOOD("Wood Floor/Trim", "wood"),

  @SerialName("carpet")
  CARPET("Carpet/Rug", "carpet"),

  @SerialName("tile")
  TILE("Tile", "tile"),

  @SerialName("upholstery")
  UPHOLSTERY("Upholstery", "upholstery"),

  @SerialName("trim")
  TRIM("Trim", "trim"),
}

@Serializable
data class SampledMaterialSwatchDto(
  val id: String,
  val name: String,
  val category: MaterialCategoryDto,
  val targetWallId: WallId? = null,
  val baseColorHex: String,
  val secondaryColorHex: String? = null,
  val roughness: Double,
  val metalness: Double = 0.0,
  val repeatWidthIn: Double,
  val repeatHeightIn: Double,
  val swatchStoragePath: String? = null,
  val inlineWebpBase64: String? = null,
  val confidence: Double,
)

@Serializable
data class RoomDimsIn(
  val width: Double,
  val length: Double,
  val ceilingH: Double,
  val kneeWallH: Double? = null,
) {
  fun wallDimensions(wallId: WallId): Pair<Double, Double> =
    when (wallId) {
      WallId.NORTH -> length to ceilingH
      WallId.SOUTH -> length to (kneeWallH ?: ceilingH)
      WallId.EAST, WallId.WEST -> width to ceilingH
    }
}

@Serializable
data class SolvedBaseboard(
  val heightIn: Double,
  val protrusionIn: Double? = null,
  val confidence: Double,
)

@Serializable
data class SolvedFeature(
  val id: String,
  val kind: ScanFeatureKind,
  val label: String? = null,
  val offsetIn: Double,
  val widthIn: Double,
  val heightIn: Double,
  val bottomIn: Double,
  val depthDeltaIn: Double? = null,
  val trimWidthIn: Double? = null,
  val hingeSide: HingeSide? = null,
  val gridCols: Int? = null,
  val gridRows: Int? = null,
  val confidence: Double,
)

@Serializable
data class SolvedWall(
  val wallId: WallId,
  val wallWidthIn: Double,
  val wallHeightIn: Double,
  val scalePxPerIn: Double,
  val reprojectionErrorPx: Double,
  val depthCoverageRatio: Double? = null,
  val detectorUsed: String? = null,
  val baseboard: SolvedBaseboard? = null,
  val features: List<SolvedFeature>,
  val warnings: List<String>? = null,
  val sampledWallColorHex: String? = null,
  val sampledTrimColorHex: String? = null,
  val estimatedRoughness: Double? = null,
  val colorConfidence: Double? = null,
)

@Serializable
data class SolvedWallResponseDto(
  val schemaVersion: Int = RoomPerimeterLimits.SCHEMA_VERSION,
  val scanId: String? = null,
  val createdAt: String? = null,
  val sourceMode: ScanSourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
  val deviceModel: String? = null,
  val roomDimsIn: RoomDimsIn,
  val wall: SolvedWall,
  val handoffCode: String? = null,
  val handoffExpiresAt: String? = null,
  val perimeterVerticesIn: List<PerimeterVertexInDto>? = null,
  val loopClosureErrorIn: Double? = null,
  val tapeCalibrated: Boolean? = null,
  val sampledMaterials: List<SampledMaterialSwatchDto>? = null,
)

@Serializable
data class RoomScanBundle(
  val schemaVersion: Int = RoomPerimeterLimits.SCHEMA_VERSION,
  val scanId: String? = null,
  val createdAt: String? = null,
  val sourceMode: ScanSourceMode,
  val deviceModel: String? = null,
  val roomDimsIn: RoomDimsIn,
  val walls: List<SolvedWall>,
  val perimeterVerticesIn: List<PerimeterVertexInDto>? = null,
  val loopClosureErrorIn: Double? = null,
  val tapeCalibrated: Boolean? = null,
  val sampledMaterials: List<SampledMaterialSwatchDto>? = null,
)

@Serializable
data class CameraIntrinsicsDto(
  val fx: Double,
  val fy: Double,
  val cx: Double,
  val cy: Double,
  val imageWidth: Int,
  val imageHeight: Int,
)

@Serializable
data class CameraPoseDto(
  val position: List<Double>? = null,
  val rotationQuaternion: List<Double>? = null,
  val gravityInCamera: List<Double>? = null,
  val pitchDeg: Double? = null,
  val rollDeg: Double? = null,
)

@Serializable
data class Point2DDto(
  val x: Double,
  val y: Double,
)

@Serializable
data class RoughFeatureHintDto(
  val kind: ScanFeatureKind,
  val x: Double,
  val y: Double,
  val label: String? = null,
)

@Serializable
data class WallSolveMetadata(
  val wallId: WallId,
  val wallWidthIn: Double,
  val wallHeightIn: Double,
  val roomDimsIn: RoomDimsIn,
  val intrinsics: CameraIntrinsicsDto,
  val cameraPose: CameraPoseDto,
  val wallCornerPixels: List<Point2DDto>,
  val roughHints: List<RoughFeatureHintDto> = emptyList(),
  val allowGemini: Boolean = true,
  val sourceMode: ScanSourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
  val deviceModel: String? = null,
  val depthCoverageRatio: Double? = null,
  val depthWidth: Int? = null,
  val depthHeight: Int? = null,
  val perimeterVerticesIn: List<PerimeterVertexInDto>? = null,
  val loopClosureErrorIn: Double? = null,
  val tapeCalibrated: Boolean? = null,
  val ambientColorCorrectionRgba: List<Double>? = null,
  val whiteBalanceReferenceRgb: List<Int>? = null,
  val sampleWallSwatch: Boolean? = null,
)

@Serializable
data class SwatchSampleMetadata(
  val category: MaterialCategoryDto,
  val label: String? = null,
  val patchBoxNormalized: List<Double>? = null,
  val patchSpanWidthIn: Double? = 8.0,
  val patchSpanHeightIn: Double? = 8.0,
  val ambientColorCorrectionRgba: List<Double>? = null,
  val whiteBalanceReferenceRgb: List<Int>? = null,
)

@Serializable
data class SwatchSampleResponseDto(
  val swatch: SampledMaterialSwatchDto,
  val illuminantKelvinEstimate: Double = 6500.0,
  val webpByteLen: Int = 0,
)

@Serializable
data class HandoffResponse(
  val code: String,
  val expiresAt: String? = null,
  val ttlSeconds: Int = 900,
)

@Serializable
data class HealthResponse(
  val status: String,
  val version: String? = null,
  val geminiEnabled: Boolean = false,
  val geminiModel: String? = null,
)
