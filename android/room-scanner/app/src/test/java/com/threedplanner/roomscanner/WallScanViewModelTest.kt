package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.auth.HouseRole
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.FloorSummary
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.RoomSummary
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.data.UploadedScanRecord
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
import com.threedplanner.roomscanner.security.DeepLinkContract
import com.threedplanner.roomscanner.ui.PerimeterField
import com.threedplanner.roomscanner.ui.ScanStep
import com.threedplanner.roomscanner.ui.WallScanUiState
import com.threedplanner.roomscanner.ui.WallScanViewModel
import com.threedplanner.roomscanner.ui.resolveHierarchySelection
import com.threedplanner.roomscanner.ui.withRoomDimensions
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
import org.junit.Assert.assertNull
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
  fun perimeterValidation_gatesTransitionToCaptureAndFormatsFeetInches() {
    assertEquals("10' 0\" × 12' 0\" • Ceil 8' 0\" • Knee 5' 0\"", viewModel.uiState.value.liveFeetInchesSummary)

    viewModel.updateWidth("20") // below 36 in min
    viewModel.proceedToCapture()
    assertEquals(ScanStep.PERIMETER_SETUP, viewModel.uiState.value.currentStep)
    assertTrue(viewModel.uiState.value.perimeterErrors.isNotEmpty())

    viewModel.updateWidth("120")
    viewModel.nudgeDimension(PerimeterField.LENGTH, 6.0)
    assertEquals("150", viewModel.uiState.value.lengthInput)
    viewModel.proceedToCapture()
    assertEquals(ScanStep.AR_CAPTURE, viewModel.uiState.value.currentStep)
    assertTrue(viewModel.uiState.value.perimeterErrors.isEmpty())
  }

  @Test
  fun hintModeArming_blocksUnarmedScreenTapsAndResetsAcrossWalls() {
    assertFalse(viewModel.uiState.value.isHintModeArmed)

    // Accidental screen taps while disarmed add zero hints
    viewModel.setActiveHintKind(ScanFeatureKind.DOOR)
    viewModel.addTapHint(0.5, 0.5)
    assertTrue(viewModel.uiState.value.roughHints.isEmpty())

    // Arm hint mode -> tap places hint
    viewModel.toggleHintMode()
    assertTrue(viewModel.uiState.value.isHintModeArmed)
    viewModel.addTapHint(0.5, 0.5)
    assertEquals(1, viewModel.uiState.value.roughHints.size)

    // Disarm hint mode -> existing hint stays, further taps ignored
    viewModel.toggleHintMode()
    assertFalse(viewModel.uiState.value.isHintModeArmed)
    viewModel.addTapHint(0.25, 0.75)
    assertEquals(1, viewModel.uiState.value.roughHints.size)

    // Selecting another wall resets hints and disarms hint mode
    viewModel.toggleHintMode()
    viewModel.selectWall(WallId.EAST)
    assertFalse(viewModel.uiState.value.isHintModeArmed)
    assertTrue(viewModel.uiState.value.roughHints.isEmpty())
  }

  @Test
  fun incomingDeepLink_prefillsDimensionsSelectsWallAndAutoLaunchesReturnUrl() = runTest {
    val incoming = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=h1&floorId=f2&roomId=studio-1&roomName=Attic+Studio" +
        "&wallId=south&widthIn=108&lengthIn=168&ceilingHIn=96&kneeWallHIn=54" +
        "&returnOrigin=http%3A%2F%2F127.0.0.1%3A4310",
    )!!

    viewModel.applyIncomingDeepLink(incoming)
    val prefilled = viewModel.uiState.value
    assertEquals("Attic Studio", prefilled.linkedWebContext?.displayRoomName)
    assertEquals("108", prefilled.widthInput)
    assertEquals("168", prefilled.lengthInput)
    assertEquals("96", prefilled.ceilingHInput)
    assertEquals("54", prefilled.kneeWallHInput)
    assertEquals(WallId.SOUTH, prefilled.selectedWall)
    assertTrue(prefilled.perimeterErrors.isEmpty())

    viewModel.proceedToCapture()
    viewModel.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.72, validPixelCount = 72, totalRoiPixels = 100, isReady = true),
    )
    viewModel.submitCapturedFrame(sampleCapture())
    advanceUntilIdle()
    viewModel.acceptCurrentWallAndContinue(goToHandoff = true)
    assertEquals(ScanStep.HANDOFF_SHARE, viewModel.uiState.value.currentStep)
    assertNull(viewModel.uiState.value.handoffResponse)

    // Tapping "Open in Web 3D Planner ->" without an existing handoff code automatically requests one first
    var launchedUrl: String? = null
    viewModel.openInWebPlanner { url -> launchedUrl = url }
    advanceUntilIdle()

    assertEquals(1, fakeApi.handoffCalls)
    assertEquals(
      "http://127.0.0.1:4310/?handoffCode=A7K9M2&roomId=studio-1&houseId=h1&floorId=f2",
      launchedUrl,
    )

    // Tapping again reuses the existing handoff code without a duplicate POST
    var secondLaunchedUrl: String? = null
    viewModel.openInWebPlanner { url -> secondLaunchedUrl = url }
    assertEquals(1, fakeApi.handoffCalls)
    assertEquals(launchedUrl, secondLaunchedUrl)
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

    // Arm hint mode, add tap hint, toggle offline geometry, and unlock DfM >= 60%
    viewModel.setActiveHintKind(ScanFeatureKind.DOOR)
    viewModel.toggleHintMode()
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

    // Accept -> HANDOFF_SHARE (also disarms hint mode)
    viewModel.acceptCurrentWallAndContinue(goToHandoff = true)
    assertEquals(ScanStep.HANDOFF_SHARE, viewModel.uiState.value.currentStep)
    assertFalse(viewModel.uiState.value.isHintModeArmed)
    assertEquals(1, viewModel.uiState.value.solvedWalls.size)

    // Request 6-char handoff code
    viewModel.requestHandoffCode()
    advanceUntilIdle()
    assertEquals("A7K-9M2", viewModel.uiState.value.formattedHandoffCode)
    assertNotNull(viewModel.uiState.value.exportJsonPreview)
  }

  private val pickerHouse = HouseSummary("house_a", "Family House", HouseRole.OWNER, defaultFloorId = "f1")
  private val pickerFloors = listOf(
    FloorSummary("f1", "Main Floor", 1, 96.0),
    FloorSummary("f2", "Upper Floor", 2, 96.0),
  )
  private val pickerRooms = listOf(
    RoomSummary("r1", "f1", "Kitchen", "kitchen", 100.0, 150.0, 96.0, null),
    RoomSummary("r2", "f2", "Attic", "bedroom", 110.0, 160.0, 100.0, 50.0),
  )

  private fun pickerState(): WallScanUiState =
    WallScanUiState(houses = listOf(pickerHouse), selectedHouseId = pickerHouse.houseId)

  @Test
  fun withRoomDimensions_prefillsPerimeterInputsAndIgnoresRoomsWithoutDimensions() {
    val filled = pickerState().withRoomDimensions(pickerRooms[1])
    assertEquals("110", filled.widthInput)
    assertEquals("160", filled.lengthInput)
    assertEquals("100", filled.ceilingHInput)
    assertEquals("50", filled.kneeWallHInput)
    assertNotNull(filled.parsedRoomDims)

    val flat = pickerState().withRoomDimensions(pickerRooms[0])
    assertEquals("", flat.kneeWallHInput)

    val untouched = pickerState().withRoomDimensions(
      RoomSummary("rx", "f1", "Empty", "custom"),
    )
    assertEquals("120", untouched.widthInput)
    assertEquals("60", untouched.kneeWallHInput)
  }

  @Test
  fun resolveHierarchySelection_prioritizesLinkedRoomThenDefaultFloorAndNeverGuessesAmongRooms() {
    // No deep link: house default floor f1 with a single room -> sole room auto-selected, dims untouched
    val plain = resolveHierarchySelection(pickerState(), pickerFloors, pickerRooms)
    assertEquals("f1", plain.selectedFloorId)
    assertEquals("r1", plain.selectedRoomId)
    assertEquals("120", plain.widthInput)

    // Two rooms on the default floor -> must NOT guess
    val twoRooms = pickerRooms + RoomSummary("r1b", "f1", "Den", "living_room", 130.0, 200.0, 96.0, null)
    val ambiguous = resolveHierarchySelection(pickerState(), pickerFloors, twoRooms)
    assertEquals("f1", ambiguous.selectedFloorId)
    assertNull(ambiguous.selectedRoomId)
    assertTrue(ambiguous.needsRoomSelection)

    // Linked room without dimensions: select house/floor/room and pre-fill from the room
    val linkedNoDims = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f2&roomId=r2",
    )!!
    val linked = resolveHierarchySelection(
      pickerState().copy(linkedWebContext = linkedNoDims),
      pickerFloors,
      pickerRooms,
    )
    assertEquals("f2", linked.selectedFloorId)
    assertEquals("r2", linked.selectedRoomId)
    assertEquals("110", linked.widthInput)
    assertEquals("50", linked.kneeWallHInput)

    // Linked room WITH dimensions: preserve the deep-link dimensions already applied to inputs
    val linkedDims = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f2&roomId=r2&widthIn=125&lengthIn=170&ceilingHIn=99",
    )!!
    val preserved = resolveHierarchySelection(
      pickerState().copy(linkedWebContext = linkedDims, widthInput = "125", lengthInput = "170", ceilingHInput = "99"),
      pickerFloors,
      pickerRooms,
    )
    assertEquals("r2", preserved.selectedRoomId)
    assertEquals("125", preserved.widthInput)
    assertEquals("170", preserved.lengthInput)
    assertEquals("99", preserved.ceilingHInput)

    // Linked floor exists but the room id is unknown: keep floor, never fall back to another room
    val linkedUnknownRoom = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f2&roomId=default-room",
    )!!
    val unknown = resolveHierarchySelection(
      pickerState().copy(linkedWebContext = linkedUnknownRoom, selectedRoomId = "r1"),
      pickerFloors,
      pickerRooms,
    )
    assertEquals("f2", unknown.selectedFloorId)
    assertNull(unknown.selectedRoomId)
    assertEquals("default-room", unknown.effectiveRoomId)
  }

  @Test
  fun buildReturnWebPlannerUrl_carriesHouseFloorRoomAndScanIdFromPickerAndUpload() {
    val base = pickerState().copy(
      floors = pickerFloors,
      rooms = pickerRooms,
      selectedFloorId = "f2",
      selectedRoomId = "r2",
      handoffResponse = HandoffResponse(code = "A7K9M2", ttlSeconds = 900),
    )
    val beforeUpload = base.buildReturnWebPlannerUrl()!!
    assertTrue(beforeUpload.contains("/?handoffCode=A7K9M2&roomId=r2&houseId=house_a&floorId=f2"))
    assertFalse(beforeUpload.contains("scanId="))
    assertEquals("Family House › Upper Floor › Attic", base.targetSummary)

    val afterUpload = base.copy(
      lastUploadedScan = UploadedScanRecord("house_a", "f2", "r2", "scan_abc123"),
    ).buildReturnWebPlannerUrl()!!
    assertTrue(
      afterUpload.contains("/?handoffCode=A7K9M2&roomId=r2&houseId=house_a&floorId=f2&scanId=scan_abc123"),
    )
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
    var handoffCalls = 0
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

    override suspend fun createHandoff(baseUrl: String, bundle: RoomScanBundle): Result<HandoffResponse> {
      handoffCalls += 1
      return Result.success(HandoffResponse(code = "A7K9M2", ttlSeconds = 900))
    }
  }
}
