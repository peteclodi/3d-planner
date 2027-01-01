package com.threedplanner.roomscanner.ar

import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import java.nio.ByteBuffer
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Pure, JVM-testable Raw Depth encoding, Depth-from-Motion (DfM) parallax warmup gating,
 * perimeter validation, RGB scaling math, gravity attitude math, and Crockford Base32 helpers.
 */
object DepthFrameEncoder {
  /** ARCore Raw Depth confidence threshold (C >= 128 on unsigned 0..255 scale). */
  const val DFM_CONFIDENCE_THRESHOLD: Int = 128

  /**
   * Minimum fraction of wall-ROI pixels with C >= 128 required before unlocking Capture
   * on DfM-based devices (Pixel 7 Pro, Pixel 10a).
   */
  const val DFM_READY_COVERAGE_RATIO: Double = 0.60

  /** Maximum edge length in pixels for uploaded EXIF-free RGB JPEG frames. */
  const val MAX_RGB_DIMENSION_PX: Int = 2048

  /** Crockford Base32 6-character handoff code regex matching src/domain/roomScan.js. */
  val HANDOFF_CODE_PATTERN: Regex = Regex("^[0-9A-HJ-NP-TV-Z]{6}$")

  val DEFAULT_WALL_ROI: NormalizedRect = NormalizedRect(0.15f, 0.15f, 0.85f, 0.85f)

  /**
   * Evaluates the DfM Parallax Warmup Gate over a region of interest in ARCore's
   * 8-bit Raw Depth confidence plane. Handles arbitrary row/pixel strides cleanly.
   */
  fun evaluateDfmWarmup(
    confidenceBytes: ByteArray,
    width: Int,
    height: Int,
    rowStride: Int = width,
    pixelStride: Int = 1,
    roi: NormalizedRect = DEFAULT_WALL_ROI,
    confidenceThreshold: Int = DFM_CONFIDENCE_THRESHOLD,
    readyCoverageRatio: Double = DFM_READY_COVERAGE_RATIO,
  ): DepthWarmupStatus {
    if (width <= 0 || height <= 0 || rowStride <= 0 || pixelStride <= 0 || confidenceBytes.isEmpty()) {
      return DepthWarmupStatus(
        coverageRatio = 0.0,
        validPixelCount = 0,
        totalRoiPixels = 0,
        isReady = false,
        guidanceMessage = "Sweep 1-2 ft sideways to build raw depth",
      )
    }

    val minX = floor(roi.left.coerceIn(0f, 1f) * width).toInt().coerceIn(0, width - 1)
    val maxX = ceil(roi.right.coerceIn(0f, 1f) * width).toInt().coerceIn(minX + 1, width)
    val minY = floor(roi.top.coerceIn(0f, 1f) * height).toInt().coerceIn(0, height - 1)
    val maxY = ceil(roi.bottom.coerceIn(0f, 1f) * height).toInt().coerceIn(minY + 1, height)

    var validPixels = 0
    var totalPixels = 0

    for (y in minY until maxY) {
      val rowBase = y * rowStride
      for (x in minX until maxX) {
        val index = rowBase + x * pixelStride
        if (index < confidenceBytes.size) {
          totalPixels += 1
          val confidence = confidenceBytes[index].toInt() and 0xFF
          if (confidence >= confidenceThreshold) {
            validPixels += 1
          }
        }
      }
    }

    val ratio = if (totalPixels > 0) validPixels.toDouble() / totalPixels.toDouble() else 0.0
    val isReady = totalPixels > 0 && ratio >= readyCoverageRatio
    val pct = (ratio * 100.0).roundToInt().coerceIn(0, 100)
    val targetPct = (readyCoverageRatio * 100.0).roundToInt()

    val guidance = if (isReady) {
      "Depth locked ($pct%) — ready to capture"
    } else {
      "Sweep 1-2 ft sideways to build depth ($pct% / $targetPct%)"
    }

    return DepthWarmupStatus(
      coverageRatio = ratio,
      validPixelCount = validPixels,
      totalRoiPixels = totalPixels,
      isReady = isReady,
      guidanceMessage = guidance,
    )
  }

  /**
   * Evaluates DfM coverage directly from an ARCore ByteBuffer plane without mutating its position.
   */
  fun evaluateDfmWarmupFromBuffer(
    confidenceBuffer: ByteBuffer,
    width: Int,
    height: Int,
    rowStride: Int,
    pixelStride: Int,
    roi: NormalizedRect = DEFAULT_WALL_ROI,
  ): DepthWarmupStatus {
    val contiguous = packConfidenceBytes(confidenceBuffer, width, height, rowStride, pixelStride)
    return evaluateDfmWarmup(
      confidenceBytes = contiguous,
      width = width,
      height = height,
      rowStride = width,
      pixelStride = 1,
      roi = roi,
    )
  }

  /**
   * Packs an ARCore 16-bit Raw Depth plane (uint16 millimeters, native/little-endian) into a
   * contiguous little-endian ByteArray of length `width * height * 2`, stripping row padding.
   */
  fun packRawDepth16Le(
    depthBuffer: ByteBuffer,
    width: Int,
    height: Int,
    rowStride: Int,
    pixelStride: Int,
  ): ByteArray {
    require(width > 0 && height > 0) { "Depth dimensions must be positive." }
    require(rowStride >= width * 2 || pixelStride > 0) { "Invalid depth row/pixel stride." }
    val source = depthBuffer.duplicate()
    val output = ByteArray(width * height * 2)
    var outIdx = 0

    for (y in 0 until height) {
      val rowBase = y * rowStride
      for (x in 0 until width) {
        val srcIdx = rowBase + x * pixelStride
        if (srcIdx + 1 < source.limit()) {
          val low = source.get(srcIdx)
          val high = source.get(srcIdx + 1)
          output[outIdx] = low
          output[outIdx + 1] = high
        }
        outIdx += 2
      }
    }
    return output
  }

  /**
   * Packs an array of 16-bit millimeter depth values into a contiguous little-endian ByteArray.
   */
  fun packMillimetersToLeBytes(depthMm: IntArray): ByteArray {
    val out = ByteArray(depthMm.size * 2)
    var outIdx = 0
    for (value in depthMm) {
      val clamped = value.coerceIn(0, 0xFFFF)
      out[outIdx] = (clamped and 0xFF).toByte()
      out[outIdx + 1] = ((clamped ushr 8) and 0xFF).toByte()
      outIdx += 2
    }
    return out
  }

  /**
   * Packs an ARCore 8-bit Raw Depth confidence plane into a contiguous `width * height` ByteArray.
   */
  fun packConfidenceBytes(
    confidenceBuffer: ByteBuffer,
    width: Int,
    height: Int,
    rowStride: Int,
    pixelStride: Int,
  ): ByteArray {
    require(width > 0 && height > 0) { "Confidence dimensions must be positive." }
    val source = confidenceBuffer.duplicate()
    val output = ByteArray(width * height)
    var outIdx = 0

    for (y in 0 until height) {
      val rowBase = y * rowStride
      for (x in 0 until width) {
        val srcIdx = rowBase + x * pixelStride
        if (srcIdx < source.limit()) {
          output[outIdx] = source.get(srcIdx)
        }
        outIdx += 1
      }
    }
    return output
  }

  /**
   * Downsamples an 8-bit confidence array into a small row-major float grid (`0f..1f`)
   * suitable for rendering the live Compose Raw Depth heatmap overlay with negligible GC pressure.
   */
  fun buildHeatmapGrid(
    confidenceBytes: ByteArray,
    width: Int,
    height: Int,
    gridCols: Int = 20,
    gridRows: Int = 15,
  ): FloatArray {
    if (width <= 0 || height <= 0 || confidenceBytes.isEmpty() || gridCols <= 0 || gridRows <= 0) {
      return FloatArray(0)
    }
    val grid = FloatArray(gridCols * gridRows)
    for (gy in 0 until gridRows) {
      val srcY = ((gy + 0.5f) / gridRows * height).toInt().coerceIn(0, height - 1)
      val rowOffset = srcY * width
      for (gx in 0 until gridCols) {
        val srcX = ((gx + 0.5f) / gridCols * width).toInt().coerceIn(0, width - 1)
        val idx = rowOffset + srcX
        if (idx < confidenceBytes.size) {
          grid[gy * gridCols + gx] = (confidenceBytes[idx].toInt() and 0xFF) / 255f
        }
      }
    }
    return grid
  }

  /**
   * Computes aspect-preserving target dimensions capped at `maxDimensionPx` without upscaling.
   */
  fun computeTargetDimensions(
    srcWidth: Int,
    srcHeight: Int,
    maxDimensionPx: Int = MAX_RGB_DIMENSION_PX,
  ): Pair<Int, Int> {
    require(srcWidth > 0 && srcHeight > 0) { "Source dimensions must be positive." }
    require(maxDimensionPx >= 1) { "maxDimensionPx must be >= 1." }
    val longest = max(srcWidth, srcHeight)
    if (longest <= maxDimensionPx) {
      return srcWidth to srcHeight
    }
    val scale = maxDimensionPx.toDouble() / longest.toDouble()
    val targetW = max(1, min(maxDimensionPx, (srcWidth * scale).roundToInt()))
    val targetH = max(1, min(maxDimensionPx, (srcHeight * scale).roundToInt()))
    return targetW to targetH
  }

  /**
   * Validates room perimeter dimensions against docs/schemas/room-vision-v1.json bounds.
   */
  fun validatePerimeter(
    widthIn: Double?,
    lengthIn: Double?,
    ceilingHIn: Double?,
    kneeWallHIn: Double? = null,
  ): List<String> {
    val errors = mutableListOf<String>()
    if (widthIn == null || !widthIn.isFinite() ||
      widthIn < RoomPerimeterLimits.WIDTH_MIN_IN || widthIn > RoomPerimeterLimits.WIDTH_MAX_IN
    ) {
      errors += "Width must be ${RoomPerimeterLimits.WIDTH_MIN_IN.toInt()}-${RoomPerimeterLimits.WIDTH_MAX_IN.toInt()} in."
    }
    if (lengthIn == null || !lengthIn.isFinite() ||
      lengthIn < RoomPerimeterLimits.LENGTH_MIN_IN || lengthIn > RoomPerimeterLimits.LENGTH_MAX_IN
    ) {
      errors += "Length must be ${RoomPerimeterLimits.LENGTH_MIN_IN.toInt()}-${RoomPerimeterLimits.LENGTH_MAX_IN.toInt()} in."
    }
    if (ceilingHIn == null || !ceilingHIn.isFinite() ||
      ceilingHIn < RoomPerimeterLimits.CEILING_MIN_IN || ceilingHIn > RoomPerimeterLimits.CEILING_MAX_IN
    ) {
      errors += "Ceiling height must be ${RoomPerimeterLimits.CEILING_MIN_IN.toInt()}-${RoomPerimeterLimits.CEILING_MAX_IN.toInt()} in."
    }
    if (kneeWallHIn != null) {
      if (!kneeWallHIn.isFinite() ||
        kneeWallHIn < RoomPerimeterLimits.KNEE_WALL_MIN_IN || kneeWallHIn > RoomPerimeterLimits.KNEE_WALL_MAX_IN
      ) {
        errors += "Knee wall height must be ${RoomPerimeterLimits.KNEE_WALL_MIN_IN.toInt()}-${RoomPerimeterLimits.KNEE_WALL_MAX_IN.toInt()} in."
      } else if (ceilingHIn != null && ceilingHIn.isFinite() && kneeWallHIn > ceilingHIn) {
        errors += "Knee wall height cannot exceed ceiling height."
      }
    }
    return errors
  }

  /**
   * Normalizes an ephemeral 6-character Crockford Base32 handoff code (matching web domain).
   * Returns null if invalid.
   */
  fun normalizeHandoffCode(rawCode: String?): String? {
    if (rawCode == null) return null
    val compact = rawCode
      .uppercase()
      .replace(Regex("[\\s-]+"), "")
      .replace('O', '0')
      .replace('I', '1')
      .replace('L', '1')
    return if (HANDOFF_CODE_PATTERN.matches(compact)) compact else null
  }

  fun isValidHandoffCode(rawCode: String?): Boolean = normalizeHandoffCode(rawCode) != null

  /**
   * Formats a validated 6-character code as `ABC-123` for quick visual dictation.
   */
  fun formatHandoffCodeDisplay(rawCode: String): String {
    val normalized = normalizeHandoffCode(rawCode) ?: return rawCode
    return "${normalized.substring(0, 3)}-${normalized.substring(3, 6)}"
  }

  /**
   * Rotates world gravity `(0.0, -1.0, 0.0)` into the camera coordinate frame using the
   * inverse unit quaternion `(-x, -y, -z, w)` of ARCore's camera-to-world pose quaternion.
   * When `q = (0, 0, 0, 1)`, returns `[0.0, -1.0, 0.0]`.
   */
  fun computeGravityInCamera(
    qx: Float,
    qy: Float,
    qz: Float,
    qw: Float,
  ): List<Double> {
    val dx = qx.toDouble()
    val dy = qy.toDouble()
    val dz = qz.toDouble()
    val dw = qw.toDouble()
    val norm = sqrt(dx * dx + dy * dy + dz * dz + dw * dw)
    if (norm < 1e-6) return listOf(0.0, -1.0, 0.0)
    val x = dx / norm
    val y = dy / norm
    val z = dz / norm
    val w = dw / norm

    // g_cam = q^{-1} * (0, -1, 0) * q with q^{-1} = (-x, -y, -z, w).
    val gx = -2.0 * (x * y + w * z)
    val gy = -(1.0 - 2.0 * (x * x + z * z))
    val gz = -2.0 * (y * z - w * x)

    return listOf(
      if (gx == 0.0) 0.0 else gx,
      if (gy == 0.0) 0.0 else gy,
      if (gz == 0.0) 0.0 else gz,
    )
  }

  /**
   * Computes camera gravity pitch & roll (degrees) relative to a vertical upright wall target.
   * For ARCore's right-handed camera frame (+Y up, -Z forward), holding the phone upright
   * facing a wall yields pitch ≈ 0° and roll ≈ 0°.
   */
  fun computeGravityPitchRollDeg(
    qx: Float,
    qy: Float,
    qz: Float,
    qw: Float,
  ): Pair<Double, Double> {
    val dx = qx.toDouble()
    val dy = qy.toDouble()
    val dz = qz.toDouble()
    val dw = qw.toDouble()
    val norm = sqrt(dx * dx + dy * dy + dz * dz + dw * dw)
    if (norm < 1e-6) return 0.0 to 0.0
    val x = dx / norm
    val y = dy / norm
    val z = dz / norm
    val w = dw / norm

    // Rotate camera forward vector (0, 0, -1) and right vector (1, 0, 0) into gravity world (+Y up).
    val forwardY = -2.0 * (y * z - w * x)
    val rightY = 2.0 * (x * y + w * z)
    val upY = 1.0 - 2.0 * (x * x + z * z)

    val pitchRad = asin(forwardY.coerceIn(-1.0, 1.0))
    val rollRad = atan2(rightY, upY)
    return Math.toDegrees(pitchRad) to Math.toDegrees(rollRad)
  }
}

data class NormalizedRect(
  val left: Float,
  val top: Float,
  val right: Float,
  val bottom: Float,
)

data class DepthWarmupStatus(
  val coverageRatio: Double = 0.0,
  val validPixelCount: Int = 0,
  val totalRoiPixels: Int = 0,
  val isReady: Boolean = false,
  val guidanceMessage: String = "Sweep 1-2 ft sideways to build raw depth",
) {
  val percent: Int get() = (coverageRatio * 100.0).roundToInt().coerceIn(0, 100)
}
