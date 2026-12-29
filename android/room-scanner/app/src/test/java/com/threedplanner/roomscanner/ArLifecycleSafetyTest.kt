package com.threedplanner.roomscanner

import android.view.Surface
import com.threedplanner.roomscanner.ar.ArRoomSessionManager
import com.threedplanner.roomscanner.ar.ArTelemetryState
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.ui.WallScanViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ArLifecycleSafetyTest {

  private val testDispatcher = StandardTestDispatcher()
  private lateinit var viewModel: WallScanViewModel

  @Before
  fun setUp() {
    Dispatchers.setMain(testDispatcher)
    viewModel = WallScanViewModel(NoopVisionApi())
  }

  @After
  fun tearDown() {
    Dispatchers.resetMain()
  }

  @Test
  fun resolveDisplayRotationFromValues_prefersDisplayManagerRotation() {
    val result = ArRoomSessionManager.resolveDisplayRotationFromValues(
      displayManagerRotation = Surface.ROTATION_90,
      fallbackContextRotation = { throw UnsupportedOperationException("non-visual context") },
    )
    assertEquals(Surface.ROTATION_90, result)
  }

  @Test
  fun resolveDisplayRotationFromValues_swallowsUnsupportedOperationOnApplicationContext() {
    val result = ArRoomSessionManager.resolveDisplayRotationFromValues(
      displayManagerRotation = null,
      fallbackContextRotation = { throw UnsupportedOperationException("Application context has no display") },
    )
    assertEquals(Surface.ROTATION_0, result)
  }

  @Test
  fun resolveDisplayRotationFromValues_fallsBackToZeroWhenNullOrThrowing() {
    assertEquals(
      Surface.ROTATION_0,
      ArRoomSessionManager.resolveDisplayRotationFromValues(null) { null },
    )
    assertEquals(
      Surface.ROTATION_0,
      ArRoomSessionManager.resolveDisplayRotationFromValues(null) { throw IllegalStateException("no display") },
    )
  }

  @Test
  fun reportArErrorAndTelemetryError_surfaceAndDismissCleanly() {
    viewModel.reportArError("  ARCore service unavailable  ")
    assertEquals("ARCore service unavailable", viewModel.uiState.value.errorMessage)

    viewModel.dismissError()
    assertNull(viewModel.uiState.value.errorMessage)

    viewModel.updateArTelemetry(
      ArTelemetryState(
        isSessionActive = false,
        lastError = "Camera permission is required for AR capture.",
      ),
    )
    assertEquals("Camera permission is required for AR capture.", viewModel.uiState.value.errorMessage)

    // Dismissing hides the error banner until a distinct new error arrives.
    viewModel.dismissError()
    assertNull(viewModel.uiState.value.errorMessage)

    viewModel.updateArTelemetry(
      ArTelemetryState(
        isSessionActive = false,
        lastError = "Camera permission is required for AR capture.",
      ),
    )
    assertNull(viewModel.uiState.value.errorMessage)

    viewModel.updateArTelemetry(
      ArTelemetryState(
        isSessionActive = false,
        lastError = "Camera unavailable: in use by another app",
      ),
    )
    assertEquals("Camera unavailable: in use by another app", viewModel.uiState.value.errorMessage)
  }

  @Test
  fun emptyAndMalformedDepthInputs_failClosedWithoutCrashing() {
    val warmup = DepthFrameEncoder.evaluateDfmWarmup(
      confidenceBytes = ByteArray(0),
      width = 160,
      height = 120,
      rowStride = 0,
      pixelStride = 0,
    )
    assertFalse(warmup.isReady)
    assertEquals(0.0, warmup.coverageRatio, 1e-6)

    val grid = DepthFrameEncoder.buildHeatmapGrid(
      confidenceBytes = ByteArray(0),
      width = 0,
      height = 0,
    )
    assertTrue(grid.isEmpty())

    viewModel.updateArTelemetry(
      ArTelemetryState(
        isRawDepthSupported = true,
        dfmWarmup = DepthWarmupStatus(coverageRatio = 0.0, isReady = false),
        lastError = "ARCore unavailable",
      ),
    )
    assertFalse(viewModel.uiState.value.canCaptureNow)
  }

  private class NoopVisionApi : RoomVisionApi {
    override suspend fun checkHealth(baseUrl: String): Result<HealthResponse> =
      Result.failure(UnsupportedOperationException())

    override suspend fun solveWall(
      baseUrl: String,
      capture: CapturedWallFrame,
      metadata: WallSolveMetadata,
    ): Result<SolvedWall> = Result.failure(UnsupportedOperationException())

    override suspend fun createHandoff(baseUrl: String, bundle: RoomScanBundle): Result<HandoffResponse> =
      Result.failure(UnsupportedOperationException())
  }
}
