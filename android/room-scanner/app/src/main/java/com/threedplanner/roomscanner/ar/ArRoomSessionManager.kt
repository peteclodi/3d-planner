package com.threedplanner.roomscanner.ar

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.Image
import android.opengl.Matrix
import android.os.Build
import android.view.Surface
import android.view.WindowManager
import androidx.core.graphics.scale
import com.google.ar.core.Config
import com.google.ar.core.Frame
import com.google.ar.core.Plane
import com.google.ar.core.Session
import com.google.ar.core.TrackingState
import com.google.ar.core.exceptions.CameraNotAvailableException
import com.google.ar.core.exceptions.NotYetAvailableException
import com.google.ar.core.exceptions.UnavailableException
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.ScanSourceMode
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicReference

/**
 * Snapshot emitted at low allocation rate from ARCore GL thread to the Compose HUD.
 */
data class ArTelemetryState(
  val isSessionActive: Boolean = false,
  val isRawDepthSupported: Boolean = true,
  val trackingState: String = "INITIALIZING",
  val hasVerticalPlane: Boolean = false,
  val dfmWarmup: DepthWarmupStatus = DepthWarmupStatus(),
  val pitchDeg: Double = 0.0,
  val rollDeg: Double = 0.0,
  val wallCornersNormalized: List<Point2DDto> = DEFAULT_WALL_CORNERS,
  val depthHeatmapGrid: FloatArray = FloatArray(0),
  val heatmapCols: Int = 20,
  val heatmapRows: Int = 15,
  val lastError: String? = null,
) {
  override fun equals(other: Any?): Boolean {
    if (this === other) return true
    if (other !is ArTelemetryState) return false
    return isSessionActive == other.isSessionActive &&
      isRawDepthSupported == other.isRawDepthSupported &&
      trackingState == other.trackingState &&
      hasVerticalPlane == other.hasVerticalPlane &&
      dfmWarmup == other.dfmWarmup &&
      pitchDeg == other.pitchDeg &&
      rollDeg == other.rollDeg &&
      wallCornersNormalized == other.wallCornersNormalized &&
      depthHeatmapGrid.contentEquals(other.depthHeatmapGrid) &&
      heatmapCols == other.heatmapCols &&
      heatmapRows == other.heatmapRows &&
      lastError == other.lastError
  }

  override fun hashCode(): Int {
    var result = isSessionActive.hashCode()
    result = 31 * result + isRawDepthSupported.hashCode()
    result = 31 * result + trackingState.hashCode()
    result = 31 * result + hasVerticalPlane.hashCode()
    result = 31 * result + dfmWarmup.hashCode()
    result = 31 * result + pitchDeg.hashCode()
    result = 31 * result + rollDeg.hashCode()
    result = 31 * result + wallCornersNormalized.hashCode()
    result = 31 * result + depthHeatmapGrid.contentHashCode()
    result = 31 * result + heatmapCols
    result = 31 * result + heatmapRows
    result = 31 * result + (lastError?.hashCode() ?: 0)
    return result
  }

  companion object {
    val DEFAULT_WALL_CORNERS: List<Point2DDto> = listOf(
      Point2DDto(0.14, 0.14),
      Point2DDto(0.86, 0.14),
      Point2DDto(0.86, 0.86),
      Point2DDto(0.14, 0.86),
    )
  }
}

/**
 * Complete synchronized capture package containing EXIF-free RGB JPEG, optional 16-bit Raw Depth
 * + 8-bit confidence buffers, calibrated CameraIntrinsics, 6-DoF gravity pose, and corner pins.
 */
data class SynchronizedArCapture(
  val frame: CapturedWallFrame,
  val intrinsics: CameraIntrinsicsDto,
  val cameraPose: CameraPoseDto,
  val wallCornerPixels: List<Point2DDto>,
  val depthCoverageRatio: Double,
  val sourceMode: ScanSourceMode,
  val deviceModel: String,
)

/**
 * Manages ARCore `Session` configured with `DepthMode.RAW_DEPTH_ONLY` (guarded by `isSupported`),
 * `PlaneFindingMode.HORIZONTAL_AND_VERTICAL`, `FocusMode.AUTO`, calibrated `CameraIntrinsics`,
 * 6-DoF gravity pose, and synchronized off-main-thread RGB + Raw Depth frame extraction.
 */
class ArRoomSessionManager(
  private val context: Context,
) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private val sessionLock = Any()

  @Volatile
  private var session: Session? = null

  @Volatile
  private var cameraTextureId: Int = -1

  @Volatile
  private var viewportWidth: Int = 1080

  @Volatile
  private var viewportHeight: Int = 1920

  @Volatile
  private var rawDepthSupported: Boolean = true

  @Volatile
  private var lastDepthSampleMs: Long = 0L

  @Volatile
  private var lastTelemetryEmitMs: Long = 0L

  private val pendingCapture = AtomicReference<CompletableDeferred<Result<SynchronizedArCapture>>?>(null)

  private val _telemetry = MutableStateFlow(ArTelemetryState())
  val telemetry: StateFlow<ArTelemetryState> = _telemetry.asStateFlow()

  fun resume(): Boolean = synchronized(sessionLock) {
    try {
      val current = session ?: createAndConfigureSession().also { session = it }
      if (cameraTextureId >= 0) {
        current.setCameraTextureName(cameraTextureId)
      }
      current.setDisplayGeometry(currentDisplayRotation(), viewportWidth, viewportHeight)
      current.resume()
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = true,
        isRawDepthSupported = rawDepthSupported,
        lastError = null,
      )
      true
    } catch (e: UnavailableException) {
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "ARCore unavailable on this device: ${e.message ?: e::class.simpleName}",
      )
      false
    } catch (e: CameraNotAvailableException) {
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "Camera unavailable: ${e.message ?: "in use by another app"}",
      )
      false
    }
  }

  fun pause() = synchronized(sessionLock) {
    try {
      session?.pause()
    } catch (_: IllegalStateException) {
      // Session already closed or paused.
    }
    _telemetry.value = _telemetry.value.copy(isSessionActive = false)
  }

  fun close() = synchronized(sessionLock) {
    pendingCapture.getAndSet(null)?.complete(Result.failure(IllegalStateException("AR session closed.")))
    try {
      session?.close()
    } catch (_: IllegalStateException) {
      // Safe close guard.
    }
    session = null
    _telemetry.value = _telemetry.value.copy(isSessionActive = false)
  }

  fun attachCameraTexture(textureId: Int) = synchronized(sessionLock) {
    cameraTextureId = textureId
    session?.setCameraTextureName(textureId)
  }

  fun onViewportChanged(width: Int, height: Int) = synchronized(sessionLock) {
    viewportWidth = width.coerceAtLeast(1)
    viewportHeight = height.coerceAtLeast(1)
    session?.setDisplayGeometry(currentDisplayRotation(), viewportWidth, viewportHeight)
  }

  /**
   * Requests a synchronized RGB + 16-bit Raw Depth + confidence capture on the next GL frame.
   * Heavy encoding (JPEG compression & buffer packing) runs off the main/GL threads.
   */
  suspend fun captureWallSnapshot(timeoutMs: Long = 3500L): Result<SynchronizedArCapture> {
    val deferred = CompletableDeferred<Result<SynchronizedArCapture>>()
    val previous = pendingCapture.getAndSet(deferred)
    previous?.complete(Result.failure(IllegalStateException("Capture superseded by a newer request.")))

    return withTimeoutOrNull(timeoutMs) {
      deferred.await()
    } ?: run {
      pendingCapture.compareAndSet(deferred, null)
      Result.failure(IllegalStateException("Timed out waiting for synchronized ARCore frame."))
    }
  }

  /**
   * Advances ARCore once per GL draw call and throttles telemetry/depth analysis.
   */
  fun updateFrameOnGlThread(): Frame? {
    val activeSession = synchronized(sessionLock) { session } ?: return null
    val frame = try {
      activeSession.setDisplayGeometry(currentDisplayRotation(), viewportWidth, viewportHeight)
      activeSession.update()
    } catch (_: CameraNotAvailableException) {
      return null
    } catch (_: Throwable) {
      return null
    }

    val nowMs = System.currentTimeMillis()
    val captureDeferred = pendingCapture.getAndSet(null)

    if (captureDeferred != null) {
      handleCaptureOnGlThread(frame, captureDeferred)
    }

    if (nowMs - lastTelemetryEmitMs >= TELEMETRY_INTERVAL_MS) {
      lastTelemetryEmitMs = nowMs
      emitTelemetry(activeSession, frame, nowMs)
    }

    return frame
  }

  private fun createAndConfigureSession(): Session {
    val arSession = Session(context)
    val config = Config(arSession).apply {
      updateMode = Config.UpdateMode.LATEST_CAMERA_IMAGE
      planeFindingMode = Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL
      focusMode = Config.FocusMode.AUTO

      val supportsRawDepth = arSession.isDepthModeSupported(Config.DepthMode.RAW_DEPTH_ONLY)
      rawDepthSupported = supportsRawDepth
      depthMode = if (supportsRawDepth) {
        Config.DepthMode.RAW_DEPTH_ONLY
      } else {
        Config.DepthMode.DISABLED
      }
    }
    arSession.configure(config)
    return arSession
  }

  private fun emitTelemetry(arSession: Session, frame: Frame, nowMs: Long) {
    val camera = frame.camera
    val pose = camera.pose
    val (pitchDeg, rollDeg) = DepthFrameEncoder.computeGravityPitchRollDeg(
      qx = pose.qx(),
      qy = pose.qy(),
      qz = pose.qz(),
      qw = pose.qw(),
    )

    val verticalPlanes = arSession.getAllTrackables(Plane::class.java)
      .filter { it.type == Plane.Type.VERTICAL && it.trackingState == TrackingState.TRACKING }

    val cornersNormalized = projectLargestVerticalPlane(
      verticalPlanes = verticalPlanes,
      camera = camera,
    ) ?: ArTelemetryState.DEFAULT_WALL_CORNERS

    var warmup = _telemetry.value.dfmWarmup
    var heatmap = _telemetry.value.depthHeatmapGrid

    if (rawDepthSupported && nowMs - lastDepthSampleMs >= DEPTH_SAMPLE_INTERVAL_MS) {
      lastDepthSampleMs = nowMs
      try {
        frame.acquireRawDepthConfidenceImage().use { confidenceImage ->
          val plane = confidenceImage.planes[0]
          val packed = DepthFrameEncoder.packConfidenceBytes(
            confidenceBuffer = plane.buffer,
            width = confidenceImage.width,
            height = confidenceImage.height,
            rowStride = plane.rowStride,
            pixelStride = plane.pixelStride,
          )
          warmup = DepthFrameEncoder.evaluateDfmWarmup(
            confidenceBytes = packed,
            width = confidenceImage.width,
            height = confidenceImage.height,
            rowStride = confidenceImage.width,
            pixelStride = 1,
          )
          heatmap = DepthFrameEncoder.buildHeatmapGrid(
            confidenceBytes = packed,
            width = confidenceImage.width,
            height = confidenceImage.height,
            gridCols = HEATMAP_COLS,
            gridRows = HEATMAP_ROWS,
          )
        }
      } catch (_: NotYetAvailableException) {
        // Expected during initial DfM warmup frames before baseline parallax accrues.
      }
    }

    _telemetry.value = _telemetry.value.copy(
      isSessionActive = true,
      isRawDepthSupported = rawDepthSupported,
      trackingState = camera.trackingState.name,
      hasVerticalPlane = verticalPlanes.isNotEmpty(),
      dfmWarmup = warmup,
      pitchDeg = pitchDeg,
      rollDeg = rollDeg,
      wallCornersNormalized = cornersNormalized,
      depthHeatmapGrid = heatmap,
      heatmapCols = HEATMAP_COLS,
      heatmapRows = HEATMAP_ROWS,
    )
  }

  private fun handleCaptureOnGlThread(
    frame: Frame,
    deferred: CompletableDeferred<Result<SynchronizedArCapture>>,
  ) {
    val camera = frame.camera
    val intrinsics = camera.imageIntrinsics
    val focal = intrinsics.focalLength
    val principal = intrinsics.principalPoint
    val imgDims = intrinsics.imageDimensions
    val pose = camera.pose
    val (pitchDeg, rollDeg) = DepthFrameEncoder.computeGravityPitchRollDeg(
      qx = pose.qx(),
      qy = pose.qy(),
      qz = pose.qz(),
      qw = pose.qw(),
    )

    val rgbNv21: ByteArray
    val rgbWidth: Int
    val rgbHeight: Int
    try {
      frame.acquireCameraImage().use { image ->
        rgbWidth = image.width
        rgbHeight = image.height
        rgbNv21 = yuv420888ToNv21(image)
      }
    } catch (e: NotYetAvailableException) {
      deferred.complete(Result.failure(IllegalStateException("Camera image not yet available. Hold steady and retry.")))
      return
    } catch (e: Throwable) {
      deferred.complete(Result.failure(e))
      return
    }

    var rawDepthBytes: ByteArray? = null
    var confidenceBytes: ByteArray? = null
    var depthWidth: Int? = null
    var depthHeight: Int? = null
    var coverageRatio = 0.0

    if (rawDepthSupported) {
      try {
        frame.acquireRawDepthImage16Bits().use { depthImg ->
          val plane = depthImg.planes[0]
          depthWidth = depthImg.width
          depthHeight = depthImg.height
          rawDepthBytes = DepthFrameEncoder.packRawDepth16Le(
            depthBuffer = plane.buffer,
            width = depthImg.width,
            height = depthImg.height,
            rowStride = plane.rowStride,
            pixelStride = plane.pixelStride,
          )
        }
        frame.acquireRawDepthConfidenceImage().use { confImg ->
          val plane = confImg.planes[0]
          val packedConf = DepthFrameEncoder.packConfidenceBytes(
            confidenceBuffer = plane.buffer,
            width = confImg.width,
            height = confImg.height,
            rowStride = plane.rowStride,
            pixelStride = plane.pixelStride,
          )
          confidenceBytes = packedConf
          coverageRatio = DepthFrameEncoder.evaluateDfmWarmup(
            confidenceBytes = packedConf,
            width = confImg.width,
            height = confImg.height,
            rowStride = confImg.width,
            pixelStride = 1,
          ).coverageRatio
        }
      } catch (_: NotYetAvailableException) {
        rawDepthBytes = null
        confidenceBytes = null
      }
    }

    val cornersNormalized = _telemetry.value.wallCornersNormalized
    val poseDto = CameraPoseDto(
      tx = pose.tx().toDouble(),
      ty = pose.ty().toDouble(),
      tz = pose.tz().toDouble(),
      qx = pose.qx().toDouble(),
      qy = pose.qy().toDouble(),
      qz = pose.qz().toDouble(),
      qw = pose.qw().toDouble(),
      pitchDeg = pitchDeg,
      rollDeg = rollDeg,
    )
    val baseFocalX = focal[0].toDouble()
    val baseFocalY = focal[1].toDouble()
    val basePrincipalX = principal[0].toDouble()
    val basePrincipalY = principal[1].toDouble()
    val baseImgW = imgDims[0].coerceAtLeast(1)
    val baseImgH = imgDims[1].coerceAtLeast(1)

    // Encode EXIF-free JPEG & downscale off the GL thread to prevent dropped frames.
    scope.launch {
      val result = runCatching {
        val (jpegBytes, outW, outH) = encodeExifFreeJpeg(rgbNv21, rgbWidth, rgbHeight)
        val scaleX = outW.toDouble() / baseImgW.toDouble()
        val scaleY = outH.toDouble() / baseImgH.toDouble()

        val scaledIntrinsics = CameraIntrinsicsDto(
          fx = baseFocalX * scaleX,
          fy = baseFocalY * scaleY,
          cx = basePrincipalX * scaleX,
          cy = basePrincipalY * scaleY,
          imageWidth = outW,
          imageHeight = outH,
        )

        val cornerPixels = cornersNormalized.map { pt ->
          Point2DDto(
            x = (pt.x * outW).coerceIn(0.0, outW.toDouble()),
            y = (pt.y * outH).coerceIn(0.0, outH.toDouble()),
          )
        }

        val hasDepth = rawDepthBytes != null && confidenceBytes != null
        SynchronizedArCapture(
          frame = CapturedWallFrame(
            rgbJpegBytes = jpegBytes,
            rawDepth16LeBytes = rawDepthBytes,
            depthConfidenceBytes = confidenceBytes,
            depthWidth = if (hasDepth) depthWidth else null,
            depthHeight = if (hasDepth) depthHeight else null,
          ),
          intrinsics = scaledIntrinsics,
          cameraPose = poseDto,
          wallCornerPixels = cornerPixels,
          depthCoverageRatio = coverageRatio,
          sourceMode = if (hasDepth) ScanSourceMode.ARCORE_DEPTH_FUSED else ScanSourceMode.PHOTO_ONLY,
          deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(64),
        )
      }
      deferred.complete(result)
    }
  }

  private fun projectLargestVerticalPlane(
    verticalPlanes: List<Plane>,
    camera: com.google.ar.core.Camera,
  ): List<Point2DDto>? {
    val best = verticalPlanes.maxByOrNull { it.extentX * it.extentZ } ?: return null
    val halfX = (best.extentX * 0.5f).coerceAtLeast(0.25f)
    val halfZ = (best.extentZ * 0.5f).coerceAtLeast(0.25f)

    val viewMatrix = FloatArray(16)
    val projMatrix = FloatArray(16)
    val viewProj = FloatArray(16)
    val modelMatrix = FloatArray(16)
    val mvp = FloatArray(16)

    camera.getViewMatrix(viewMatrix, 0)
    camera.getProjectionMatrix(projMatrix, 0, 0.1f, 50f)
    Matrix.multiplyMM(viewProj, 0, projMatrix, 0, viewMatrix, 0)
    best.centerPose.toMatrix(modelMatrix, 0)
    Matrix.multiplyMM(mvp, 0, viewProj, 0, modelMatrix, 0)

    val localCorners = arrayOf(
      floatArrayOf(-halfX, 0f, -halfZ, 1f),
      floatArrayOf(halfX, 0f, -halfZ, 1f),
      floatArrayOf(halfX, 0f, halfZ, 1f),
      floatArrayOf(-halfX, 0f, halfZ, 1f),
    )

    val clip = FloatArray(4)
    val projected = mutableListOf<Point2DDto>()
    for (corner in localCorners) {
      Matrix.multiplyMV(clip, 0, mvp, 0, corner, 0)
      if (clip[3] <= 0.05f) return null
      val ndcX = clip[0] / clip[3]
      val ndcY = clip[1] / clip[3]
      val normX = ((ndcX + 1f) * 0.5f).toDouble().coerceIn(0.02, 0.98)
      val normY = ((1f - ndcY) * 0.5f).toDouble().coerceIn(0.02, 0.98)
      projected += Point2DDto(normX, normY)
    }
    return projected
  }

  @Suppress("DEPRECATION")
  private fun currentDisplayRotation(): Int {
    val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      context.display?.rotation ?: wm?.defaultDisplay?.rotation ?: Surface.ROTATION_0
    } else {
      wm?.defaultDisplay?.rotation ?: Surface.ROTATION_0
    }
  }

  private fun yuv420888ToNv21(image: Image): ByteArray {
    val width = image.width
    val height = image.height
    val ySize = width * height
    val uvSize = ySize / 2
    val nv21 = ByteArray(ySize + uvSize)

    val yPlane = image.planes[0]
    val uPlane = image.planes[1]
    val vPlane = image.planes[2]

    val yBuffer = yPlane.buffer.duplicate()
    val uBuffer = uPlane.buffer.duplicate()
    val vBuffer = vPlane.buffer.duplicate()

    var outIdx = 0
    for (row in 0 until height) {
      val rowOffset = row * yPlane.rowStride
      for (col in 0 until width) {
        nv21[outIdx++] = yBuffer.get(rowOffset + col * yPlane.pixelStride)
      }
    }

    val chromaHeight = height / 2
    val chromaWidth = width / 2
    for (row in 0 until chromaHeight) {
      val vRowOffset = row * vPlane.rowStride
      val uRowOffset = row * uPlane.rowStride
      for (col in 0 until chromaWidth) {
        nv21[outIdx++] = vBuffer.get(vRowOffset + col * vPlane.pixelStride)
        nv21[outIdx++] = uBuffer.get(uRowOffset + col * uPlane.pixelStride)
      }
    }
    return nv21
  }

  /**
   * Re-encodes NV21 -> Bitmap -> JPEG (`<= 2048px`), which strips all EXIF/XMP/IPTC/GPS metadata.
   */
  private fun encodeExifFreeJpeg(
    nv21: ByteArray,
    width: Int,
    height: Int,
  ): Triple<ByteArray, Int, Int> {
    val rawStream = ByteArrayOutputStream()
    val yuv = YuvImage(nv21, ImageFormat.NV21, width, height, null)
    yuv.compressToJpeg(Rect(0, 0, width, height), 92, rawStream)
    val rawJpeg = rawStream.toByteArray()

    val (targetW, targetH) = DepthFrameEncoder.computeTargetDimensions(
      srcWidth = width,
      srcHeight = height,
      maxDimensionPx = DepthFrameEncoder.MAX_RGB_DIMENSION_PX,
    )

    val decoded = BitmapFactory.decodeByteArray(rawJpeg, 0, rawJpeg.size)
      ?: throw IllegalStateException("Failed to decode ARCore camera frame.")

    val finalBitmap = if (decoded.width != targetW || decoded.height != targetH) {
      decoded.scale(targetW, targetH).also {
        decoded.recycle()
      }
    } else {
      decoded
    }

    return try {
      val cleanOut = ByteArrayOutputStream()
      finalBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, cleanOut)
      Triple(cleanOut.toByteArray(), finalBitmap.width, finalBitmap.height)
    } finally {
      finalBitmap.recycle()
    }
  }

  companion object {
    private const val TELEMETRY_INTERVAL_MS = 60L
    private const val DEPTH_SAMPLE_INTERVAL_MS = 200L
    private const val HEATMAP_COLS = 20
    private const val HEATMAP_ROWS = 15
    private const val JPEG_QUALITY = 88
  }
}
