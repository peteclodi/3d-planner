package com.threedplanner.roomscanner.ar

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.hardware.display.DisplayManager
import android.media.Image
import android.opengl.Matrix
import android.os.Build
import android.view.Display
import android.view.Surface
import android.view.WindowManager
import androidx.core.content.ContextCompat
import androidx.core.graphics.scale
import com.google.ar.core.Config
import com.google.ar.core.Frame
import com.google.ar.core.LightEstimate
import com.google.ar.core.Plane
import com.google.ar.core.Session
import com.google.ar.core.TrackingState
import com.google.ar.core.exceptions.CameraNotAvailableException
import com.google.ar.core.exceptions.NotYetAvailableException
import com.google.ar.core.exceptions.UnavailableException
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.PerimeterVertexInDto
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
  val hasFloorPlane: Boolean = false,
  val floorYWorldMeters: Double? = null,
  val liveCameraPose: WorldCameraPose? = null,
  val liveFloorHitIn: PerimeterVertexInDto? = null,
  val liveFloorHitCreaseRefined: Boolean = false,
  val ambientColorCorrectionRgba: List<Double>? = null,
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
      hasFloorPlane == other.hasFloorPlane &&
      floorYWorldMeters == other.floorYWorldMeters &&
      liveCameraPose == other.liveCameraPose &&
      liveFloorHitIn == other.liveFloorHitIn &&
      liveFloorHitCreaseRefined == other.liveFloorHitCreaseRefined &&
      ambientColorCorrectionRgba == other.ambientColorCorrectionRgba &&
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
    result = 31 * result + hasFloorPlane.hashCode()
    result = 31 * result + (floorYWorldMeters?.hashCode() ?: 0)
    result = 31 * result + (liveCameraPose?.hashCode() ?: 0)
    result = 31 * result + (liveFloorHitIn?.hashCode() ?: 0)
    result = 31 * result + liveFloorHitCreaseRefined.hashCode()
    result = 31 * result + (ambientColorCorrectionRgba?.hashCode() ?: 0)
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
  val ambientColorCorrectionRgba: List<Double>? = null,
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
  private var isSessionResumed: Boolean = false

  @Volatile
  private var cameraTextureId: Int = -1

  private var attachedTextureId: Int = -1

  @Volatile
  private var viewportWidth: Int = 1080

  @Volatile
  private var viewportHeight: Int = 1920

  @Volatile
  private var rawDepthSupported: Boolean = true

  @Volatile
  private var activeLightMode: Config.LightEstimationMode =
    Config.LightEstimationMode.ENVIRONMENTAL_HDR

  @Volatile
  private var lastDepthSampleMs: Long = 0L

  @Volatile
  private var lastTelemetryEmitMs: Long = 0L

  private val pendingCapture = AtomicReference<CompletableDeferred<Result<SynchronizedArCapture>>?>(null)

  private val _telemetry = MutableStateFlow(ArTelemetryState())
  val telemetry: StateFlow<ArTelemetryState> = _telemetry.asStateFlow()

  fun resume(): Boolean = synchronized(sessionLock) {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      isSessionResumed = false
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "Camera permission is required for AR capture.",
      )
      return false
    }

    try {
      val current = session ?: createAndConfigureSession().also {
        session = it
        attachedTextureId = -1
      }
      current.setDisplayGeometry(currentDisplayRotation(), viewportWidth, viewportHeight)
      current.resume()
      isSessionResumed = true
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = true,
        isRawDepthSupported = rawDepthSupported,
        lastError = null,
      )
      true
    } catch (e: UnavailableException) {
      isSessionResumed = false
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "ARCore unavailable on this device: ${e.message ?: e::class.simpleName}",
      )
      false
    } catch (e: CameraNotAvailableException) {
      isSessionResumed = false
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "Camera unavailable: ${e.message ?: "in use by another app"}",
      )
      false
    } catch (e: SecurityException) {
      isSessionResumed = false
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "Camera permission denied: ${e.message ?: "grant camera access in Settings"}",
      )
      false
    } catch (e: RuntimeException) {
      isSessionResumed = false
      _telemetry.value = _telemetry.value.copy(
        isSessionActive = false,
        lastError = "ARCore failed to start: ${e.message ?: e::class.simpleName}",
      )
      false
    }
  }

  fun pause() = synchronized(sessionLock) {
    isSessionResumed = false
    try {
      session?.pause()
    } catch (_: Exception) {
      // Session already closed, paused, or in a transient error state.
    }
    _telemetry.value = _telemetry.value.copy(isSessionActive = false)
  }

  fun close() = synchronized(sessionLock) {
    isSessionResumed = false
    attachedTextureId = -1
    pendingCapture.getAndSet(null)?.complete(Result.failure(IllegalStateException("AR session closed.")))
    try {
      session?.close()
    } catch (_: Exception) {
      // Safe close guard.
    }
    session = null
    _telemetry.value = _telemetry.value.copy(isSessionActive = false)
  }

  fun attachCameraTexture(textureId: Int) = synchronized(sessionLock) {
    if (cameraTextureId != textureId) {
      attachedTextureId = -1
    }
    cameraTextureId = textureId
  }

  fun onViewportChanged(width: Int, height: Int) = synchronized(sessionLock) {
    viewportWidth = width.coerceAtLeast(1)
    viewportHeight = height.coerceAtLeast(1)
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
  fun updateFrameOnGlThread(): Frame? = synchronized(sessionLock) {
    val activeSession = session ?: return null
    if (!isSessionResumed || cameraTextureId < 0) {
      return null
    }

    val frame = try {
      if (attachedTextureId != cameraTextureId) {
        activeSession.setCameraTextureName(cameraTextureId)
        attachedTextureId = cameraTextureId
      }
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
      try {
        emitTelemetry(activeSession, frame, nowMs)
      } catch (_: Throwable) {
        // Never allow telemetry exceptions on GLThread to terminate the process.
      }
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
      lightEstimationMode = Config.LightEstimationMode.ENVIRONMENTAL_HDR
    }
    try {
      arSession.configure(config)
      activeLightMode = Config.LightEstimationMode.ENVIRONMENTAL_HDR
    } catch (_: RuntimeException) {
      config.lightEstimationMode = Config.LightEstimationMode.AMBIENT_INTENSITY
      arSession.configure(config)
      activeLightMode = Config.LightEstimationMode.AMBIENT_INTENSITY
    }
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

    val floorYWorldMeters = ArPerimeterTracker.detectDominantFloorPlaneYMeters(arSession)
      ?: _telemetry.value.floorYWorldMeters
    val liveCameraPose = WorldCameraPose(
      tx = pose.tx().toDouble(),
      ty = pose.ty().toDouble(),
      tz = pose.tz().toDouble(),
      qx = pose.qx().toDouble(),
      qy = pose.qy().toDouble(),
      qz = pose.qz().toDouble(),
      qw = pose.qw().toDouble(),
    )
    val verticalPlaneEqs = ArPerimeterTracker.extractVerticalWallPlanesIn(arSession)
    val liveFloorHit = floorYWorldMeters?.let { floorY ->
      ArPerimeterTracker.intersectCameraRayWithFloorPlane(
        pose = liveCameraPose,
        floorYWorldMeters = floorY,
        adjacentVerticalPlanes = verticalPlaneEqs,
      )
    }
    val ambientRgba = extractAmbientColorCorrectionRgba(frame)
      ?: _telemetry.value.ambientColorCorrectionRgba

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
          if (confidenceImage.planes.isNotEmpty()) {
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
        }
      } catch (_: NotYetAvailableException) {
        // Expected during initial DfM warmup frames before baseline parallax accrues.
      } catch (_: Throwable) {
        // Guard against transient ARCore depth errors on GLThread.
      }
    }

    _telemetry.value = _telemetry.value.copy(
      isSessionActive = true,
      isRawDepthSupported = rawDepthSupported,
      trackingState = camera.trackingState.name,
      hasVerticalPlane = verticalPlanes.isNotEmpty(),
      hasFloorPlane = floorYWorldMeters != null,
      floorYWorldMeters = floorYWorldMeters,
      liveCameraPose = liveCameraPose,
      liveFloorHitIn = liveFloorHit?.pointIn,
      liveFloorHitCreaseRefined = liveFloorHit?.creaseRefined == true,
      ambientColorCorrectionRgba = ambientRgba,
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
    val baseFocalX: Double
    val baseFocalY: Double
    val basePrincipalX: Double
    val basePrincipalY: Double
    val baseImgW: Int
    val baseImgH: Int
    val poseDto: CameraPoseDto
    val rgbNv21: ByteArray
    val rgbWidth: Int
    val rgbHeight: Int

    try {
      val camera = frame.camera
      val intrinsics = camera.imageIntrinsics
      val focal = intrinsics.focalLength
      val principal = intrinsics.principalPoint
      val imgDims = intrinsics.imageDimensions
      val pose = camera.pose
      val qx = pose.qx()
      val qy = pose.qy()
      val qz = pose.qz()
      val qw = pose.qw()
      val (pitchDeg, rollDeg) = DepthFrameEncoder.computeGravityPitchRollDeg(
        qx = qx,
        qy = qy,
        qz = qz,
        qw = qw,
      )
      poseDto = CameraPoseDto(
        position = listOf(pose.tx().toDouble(), pose.ty().toDouble(), pose.tz().toDouble()),
        rotationQuaternion = listOf(qx.toDouble(), qy.toDouble(), qz.toDouble(), qw.toDouble()),
        gravityInCamera = DepthFrameEncoder.computeGravityInCamera(qx, qy, qz, qw),
        pitchDeg = pitchDeg,
        rollDeg = rollDeg,
      )
      baseFocalX = focal[0].toDouble()
      baseFocalY = focal[1].toDouble()
      basePrincipalX = principal[0].toDouble()
      basePrincipalY = principal[1].toDouble()
      baseImgW = imgDims[0].coerceAtLeast(1)
      baseImgH = imgDims[1].coerceAtLeast(1)

      frame.acquireCameraImage().use { image ->
        rgbWidth = image.width
        rgbHeight = image.height
        rgbNv21 = yuv420888ToNv21(image)
      }
    } catch (_: NotYetAvailableException) {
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
          if (depthImg.planes.isNotEmpty()) {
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
        }
        frame.acquireRawDepthConfidenceImage().use { confImg ->
          if (confImg.planes.isNotEmpty()) {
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
        }
      } catch (_: NotYetAvailableException) {
        rawDepthBytes = null
        confidenceBytes = null
      } catch (_: Throwable) {
        rawDepthBytes = null
        confidenceBytes = null
      }
    }

    val cornersNormalized = _telemetry.value.wallCornersNormalized
    val captureAmbientRgba = extractAmbientColorCorrectionRgba(frame)
      ?: _telemetry.value.ambientColorCorrectionRgba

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
          ambientColorCorrectionRgba = captureAmbientRgba,
        )
      }
      deferred.complete(result)
    }
  }

  private fun extractAmbientColorCorrectionRgba(frame: Frame): List<Double>? =
    runCatching {
      val estimate = frame.lightEstimate
      if (estimate.state != LightEstimate.State.VALID) return@runCatching null
      if (activeLightMode == Config.LightEstimationMode.ENVIRONMENTAL_HDR) {
        val main = estimate.environmentalHdrMainLightIntensity
        val sh = estimate.environmentalHdrAmbientSphericalHarmonics
        val r = main[0].coerceAtLeast(0f) + (if (sh.size >= 3) (0.282095f * sh[0]).coerceAtLeast(0f) else 0f)
        val g = main[1].coerceAtLeast(0f) + (if (sh.size >= 3) (0.282095f * sh[1]).coerceAtLeast(0f) else 0f)
        val b = main[2].coerceAtLeast(0f) + (if (sh.size >= 3) (0.282095f * sh[2]).coerceAtLeast(0f) else 0f)
        if (g > 1e-3f) {
          DepthFrameEncoder.normalizeAmbientColorCorrection(r / g, 1.0f, b / g, g)
        } else {
          null
        }
      } else {
        val rgba = FloatArray(4)
        estimate.getColorCorrection(rgba, 0)
        DepthFrameEncoder.normalizeAmbientColorCorrection(rgba[0], rgba[1], rgba[2], rgba[3])
      }
    }.getOrNull()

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

  private fun currentDisplayRotation(): Int = resolveDisplayRotation(context)

  private fun yuv420888ToNv21(image: Image): ByteArray {
    val width = image.width
    val height = image.height
    val ySize = width * height
    val uvSize = ((width + 1) / 2) * ((height + 1) / 2) * 2
    val nv21 = ByteArray(ySize + uvSize)

    val yPlane = image.planes[0]
    val uPlane = image.planes[1]
    val vPlane = image.planes[2]

    val yBuffer = yPlane.buffer.duplicate()
    val uBuffer = uPlane.buffer.duplicate()
    val vBuffer = vPlane.buffer.duplicate()

    val yLimit = yBuffer.limit()
    val uLimit = uBuffer.limit()
    val vLimit = vBuffer.limit()

    var outIdx = 0
    for (row in 0 until height) {
      val rowOffset = row * yPlane.rowStride
      for (col in 0 until width) {
        val srcIdx = rowOffset + col * yPlane.pixelStride
        if (srcIdx in 0 until yLimit && outIdx < nv21.size) {
          nv21[outIdx++] = yBuffer.get(srcIdx)
        } else if (outIdx < nv21.size) {
          nv21[outIdx++] = 0
        }
      }
    }

    val chromaHeight = height / 2
    val chromaWidth = width / 2
    for (row in 0 until chromaHeight) {
      val vRowOffset = row * vPlane.rowStride
      val uRowOffset = row * uPlane.rowStride
      for (col in 0 until chromaWidth) {
        val vIdx = vRowOffset + col * vPlane.pixelStride
        val uIdx = uRowOffset + col * uPlane.pixelStride
        if (outIdx < nv21.size) {
          nv21[outIdx++] = if (vIdx in 0 until vLimit) vBuffer.get(vIdx) else 128.toByte()
        }
        if (outIdx < nv21.size) {
          nv21[outIdx++] = if (uIdx in 0 until uLimit) uBuffer.get(uIdx) else 128.toByte()
        }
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

    internal fun resolveDisplayRotationFromValues(
      displayManagerRotation: Int?,
      fallbackContextRotation: () -> Int?,
    ): Int {
      if (displayManagerRotation != null) {
        return displayManagerRotation
      }
      return try {
        fallbackContextRotation() ?: Surface.ROTATION_0
      } catch (_: UnsupportedOperationException) {
        Surface.ROTATION_0
      } catch (_: Throwable) {
        Surface.ROTATION_0
      }
    }

    @Suppress("DEPRECATION")
    internal fun resolveDisplayRotation(context: Context): Int {
      val displayManagerRotation = try {
        val dm = context.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        dm?.getDisplay(Display.DEFAULT_DISPLAY)?.rotation
      } catch (_: Throwable) {
        null
      }
      return resolveDisplayRotationFromValues(
        displayManagerRotation = displayManagerRotation,
        fallbackContextRotation = {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            context.display?.rotation
          } else {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
            wm?.defaultDisplay?.rotation
          }
        },
      )
    }
  }
}
