package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedFeature
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.ui.ScanStep
import com.threedplanner.roomscanner.ui.WallScanViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class WallScanViewModelTest {

  private val testDispatcher = StandardTestDispatcher()
  private lateinit var fakeApi: FakeRoomVisionApi
  private lateinit var viewModel: WallScanViewModel

  @Before
  fun setUp() {
    Dispatchers.setMain(testDispatcher)
    fakeApi = FakeRoomVisionApi()
    viewModel = WallScanViewModel(fakeApi)
  }

  @After
  fun tearDown() {
    Dispatchers.resetMain()
  }

  @Test
  fun perimeterValidation_gatesTransitionToCapture() {
    viewModel.updateWidth("40") // below 84 in min
    viewModel.proceedToCapture()
    assertEquals(ScanStep.PERIMETER_SETUP, viewModel.uiState.value.currentStep)
    assertTrue(viewModel.uiState.value.perimeterErrors.isNotEmpty())

    viewModel.updateWidth("120")
    viewModel.proceedToCapture()
    assertEquals(ScanStep.AR_CAPTURE, viewModel.uiState.value.currentStep)
    assertTrue(viewModel.uiState.value.perimeterErrors.isEmpty())
  }

  @Test
  fun fullFourStepFlow_enforcesDfmGateSolvesAndProducesHandoffCode() = runTest {
    viewModel.proceedToCapture()
    assertEquals(ScanStep.AR_CAPTURE, viewModel.uiState.value.currentStep)

    // Capture locked while DfM coverage < 60%
    viewModel.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.42, validPixelCount = 42, totalRoiPixels = 100, isReady = false),
    )
    assertFalse(viewModel.uiState.value.canCaptureNow)

    // Attempt capture while locked is rejected cleanly
    val capture = sampleCapture()
    viewModel.submitCapturedFrame(capture)
    assertEquals(0, fakeApi.solveCalls)

    // Add tap hint, toggle offline geometry, and unlock DfM >= 60%
    viewModel.setActiveHintKind(ScanFeatureKind.DOOR)
    viewModel.addTapHint(0.5, 0.5)
    assertEquals(1, viewModel.uiState.value.roughHints.size)
    viewModel.setAllowGemini(false)
    viewModel.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.65, validPixelCount = 65, totalRoiPixels = 100, isReady = true),
    )
    assertTrue(viewModel.uiState.value.canCaptureNow)

    // Solve -> AR_VERIFY
    viewModel.submitCapturedFrame(capture)
    advanceUntilIdle()
    assertEquals(1, fakeApi.solveCalls)
    assertFalse(fakeApi.lastMetadata!!.allowGemini)
    assertEquals(ScanStep.AR_VERIFY, viewModel.uiState.value.currentStep)
    assertNotNull(viewModel.uiState.value.pendingSolvedWall)

    // Accept -> HANDOFF_SHARE
    viewModel.acceptCurrentWallAndContinue(goToHandoff = true)
    assertEquals(ScanStep.HANDOFF_SHARE, viewModel.uiState.value.currentStep)
    assertEquals(1, viewModel.uiState.value.solvedWalls.size)

    // Request 6-char handoff code
    viewModel.requestHandoffCode()
    advanceUntilIdle()
    assertEquals("A7K-9M2", viewModel.uiState.value.formattedHandoffCode)
    assertNotNull(viewModel.uiState.value.exportJsonPreview)
  }

  private fun sampleCapture(): SynchronizedArCapture = SynchronizedArCapture(
    frame = CapturedWallFrame(rgbJpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte())),
    intrinsics = CameraIntrinsicsDto(1000.0, 1000.0, 640.0, 360.0, 1280, 720),
    cameraPose = CameraPoseDto(
      position = listOf(0.0, 1.0, 2.0),
      rotationQuaternion = listOf(0.0, 0.0, 0.0, 1.0),
      gravityInCamera = listOf(0.0, -1.0, 0.0),
      pitchDeg = 0.0,
      rollDeg = 0.0,
    ),
    wallCornerPixels = listOf(
      Point2DDto(10.0, 10.0),
      Point2DDto(1200.0, 10.0),
      Point2DDto(1200.0, 700.0),
      Point2DDto(10.0, 700.0),
    ),
    depthCoverageRatio = 0.65,
    sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
    deviceModel = "Google Pixel 7 Pro",
  )

  private class FakeRoomVisionApi : RoomVisionApi {
    var solveCalls = 0
    var lastMetadata: WallSolveMetadata? = null

    override suspend fun checkHealth(baseUrl: String): Result<HealthResponse> =
      Result.success(HealthResponse(status = "ok", version = "1.0.0", geminiEnabled = true, geminiModel = "gemini-3-flash-preview"))

    override suspend fun solveWall(
      baseUrl: String,
      capture: CapturedWallFrame,
      metadata: WallSolveMetadata,
    ): Result<SolvedWall> {
      solveCalls += 1
      lastMetadata = metadata
      return Result.success(
        SolvedWall(
          wallId = metadata.wallId,
          wallWidthIn = metadata.wallWidthIn,
          wallHeightIn = metadata.wallHeightIn,
          scalePxPerIn = 10.0,
          reprojectionErrorPx = 0.3,
          depthCoverageRatio = metadata.depthCoverageRatio,
          detectorUsed = if (metadata.allowGemini) "gemini+edge_depth" else "edge_depth",
          features = listOf(
            SolvedFeature(
              id = "door_1",
              kind = ScanFeatureKind.DOOR,
              offsetIn = 24.0,
              widthIn = 32.0,
              heightIn = 80.0,
              bottomIn = 0.0,
              confidence = 0.92,
            ),
          ),
        ),
      )
    }

    override suspend fun createHandoff(baseUrl: String, bundle: RoomScanBundle): Result<HandoffResponse> =
      Result.success(HandoffResponse(code = "A7K9M2", ttlSeconds = 900))
  }
}
