package com.threedplanner.roomscanner

import android.content.Context
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.auth.AuthRepository
import com.threedplanner.roomscanner.auth.AuthUserSummary
import com.threedplanner.roomscanner.auth.HouseRole
import com.threedplanner.roomscanner.auth.maskEmailForDisplay
import com.threedplanner.roomscanner.auth.sanitizeAuthDisplayName
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.FirestoreHousePayloads
import com.threedplanner.roomscanner.data.FloorSummary
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.HouseSyncRepository
import com.threedplanner.roomscanner.data.RoomSummary
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.data.UploadedScanRecord
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedFeature
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.DeepLinkContract
import com.threedplanner.roomscanner.ui.WallScanViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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
class AuthAndHouseSyncTest {

  private val testDispatcher = StandardTestDispatcher()

  @Before
  fun setUp() {
    Dispatchers.setMain(testDispatcher)
  }

  @After
  fun tearDown() {
    Dispatchers.resetMain()
  }

  @Test
  fun maskEmailForDisplay_masksPiiAndNeverReturnsRawAddress() {
    assertEquals("p***@gmail.com", maskEmailForDisplay("pete.clodi@gmail.com"))
    assertEquals("a***@example.com", maskEmailForDisplay("  Alice@EXAMPLE.COM "))
    assertEquals("x***@domain.org", maskEmailForDisplay("x@domain.org"))
    assertEquals("", maskEmailForDisplay(null))
    assertEquals("", maskEmailForDisplay("   "))
    assertEquals("", maskEmailForDisplay("not-an-email"))
    assertEquals("", maskEmailForDisplay("@nodomain.com"))
    assertEquals("", maskEmailForDisplay("bad@a@b.com"))
    assertEquals("Pete script", sanitizeAuthDisplayName("\u0000  Pete  <script>"))
  }

  @Test
  fun houseRole_enforcesWriteEligibilityAndParsesWireStrings() {
    assertEquals(HouseRole.OWNER, HouseRole.fromWireValue("owner"))
    assertEquals(HouseRole.EDITOR, HouseRole.fromWireValue("EDITOR"))
    assertEquals(HouseRole.VIEWER, HouseRole.fromWireValue(" viewer "))
    assertNull(HouseRole.fromWireValue("admin"))
    assertNull(HouseRole.fromWireValue(null))

    assertTrue(HouseRole.OWNER.canEditAndScan)
    assertTrue(HouseRole.EDITOR.canEditAndScan)
    assertFalse("VIEWER role must never be eligible for scan uploads", HouseRole.VIEWER.canEditAndScan)
  }

  @Test
  fun firestorePayloads_matchFirestoreRulesHasOnlyWhitelists1To1() {
    val uid = "uid_owner_123"
    val sentinelTs = "SERVER_TIMESTAMP"
    val joinedTs = "JOINED_TIMESTAMP"

    val houseDoc = FirestoreHousePayloads.buildNewHouseDoc(
      uid = uid,
      displayName = "Pete Clodi",
      houseName = "Clodi Home",
      joinedAt = joinedTs,
      serverTimestamp = sentinelTs,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_HOUSE_KEYS, houseDoc.keys)
    assertEquals(uid, houseDoc["ownerUid"])
    assertEquals(2, houseDoc["schemaVersion"])
    assertEquals(listOf(uid), houseDoc["memberUids"])
    assertEquals(listOf("floor-main"), houseDoc["floorOrder"])
    assertEquals("floor-main", houseDoc["activeDefaultFloorId"])
    @Suppress("UNCHECKED_CAST")
    val members = houseDoc["members"] as Map<String, Map<String, Any>>
    assertEquals(setOf(uid), members.keys)
    assertEquals(FirestoreHousePayloads.ALLOWED_MEMBER_KEYS, members[uid]!!.keys)
    assertEquals("owner", members[uid]!!["role"])

    val floorDoc = FirestoreHousePayloads.buildDefaultFloorDoc(
      defaultCeilingHeightIn = 96.0,
      serverTimestamp = sentinelTs,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_FLOOR_KEYS, floorDoc.keys)
    assertEquals(1, floorDoc["levelIndex"])
    assertEquals(0.0, floorDoc["elevationIn"])
    assertEquals(96.0, floorDoc["defaultCeilingHeightIn"])
    assertEquals(10.0, floorDoc["floorThicknessIn"])
    assertEquals(emptyList<Any>(), floorDoc["openings"])

    val roomDoc = FirestoreHousePayloads.buildDefaultRoomDoc(
      uid = uid,
      serverTimestamp = sentinelTs,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_ROOM_KEYS, roomDoc.keys)
    assertEquals("floor-main", roomDoc["floorId"])
    assertEquals("bedroom", roomDoc["roomType"])
    assertEquals(uid, roomDoc["updatedByUid"])

    val bundle = RoomScanBundle(
      scanId = "scan_test_01",
      createdAt = "2027-01-01T20:00:00Z",
      sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
      deviceModel = "Google Pixel 10a",
      roomDimsIn = RoomDimsIn(120.0, 144.0, 96.0, 60.0),
      walls = listOf(
        SolvedWall(
          wallId = WallId.NORTH,
          wallWidthIn = 144.0,
          wallHeightIn = 96.0,
          scalePxPerIn = 10.0,
          reprojectionErrorPx = 0.4,
          features = listOf(
            SolvedFeature(
              id = "door-1",
              kind = ScanFeatureKind.DOOR,
              offsetIn = 12.0,
              widthIn = 30.0,
              heightIn = 80.0,
              bottomIn = 0.0,
              confidence = 0.92,
            ),
          ),
        ),
      ),
    )

    val scanDoc = FirestoreHousePayloads.buildScanDoc(
      uid = uid,
      floorId = "floor-main",
      roomId = "room-main",
      bundle = bundle,
      tapeCalibrated = false,
      loopClosureErrorIn = null,
      serverTimestamp = sentinelTs,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_SCAN_KEYS, scanDoc.keys)
    assertEquals("room-main", scanDoc["roomId"])
    assertEquals("floor-main", scanDoc["floorId"])
    assertEquals("arcore_depth_fused", scanDoc["sourceMode"])
    assertEquals("Google Pixel 10a", scanDoc["deviceModel"])
    assertNull(scanDoc["loopClosureErrorIn"])
    assertEquals(false, scanDoc["tapeCalibrated"])
    assertEquals(uid, scanDoc["createdByUid"])
    @Suppress("UNCHECKED_CAST")
    val bundleMap = scanDoc["bundle"] as Map<String, Any?>
    assertEquals(1L, bundleMap["schemaVersion"])
    assertEquals("arcore_depth_fused", bundleMap["sourceMode"])

    // Update payload omits immutable createdAt and createdByUid while staying strictly inside isValidScan whitelist
    val scanUpdateDoc = FirestoreHousePayloads.buildScanUpdateDoc(
      floorId = "floor-main",
      roomId = "room-main",
      bundle = bundle,
      tapeCalibrated = true,
      loopClosureErrorIn = 0.25,
      serverTimestamp = sentinelTs,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_SCAN_UPDATE_KEYS, scanUpdateDoc.keys)
    assertTrue(FirestoreHousePayloads.ALLOWED_SCAN_KEYS.containsAll(scanUpdateDoc.keys))
    assertFalse("Update payload must omit immutable createdAt", scanUpdateDoc.containsKey("createdAt"))
    assertFalse("Update payload must omit immutable createdByUid", scanUpdateDoc.containsKey("createdByUid"))
    assertEquals("room-main", scanUpdateDoc["roomId"])
    assertEquals("floor-main", scanUpdateDoc["floorId"])
    assertEquals("arcore_depth_fused", scanUpdateDoc["sourceMode"])
    assertEquals("Google Pixel 10a", scanUpdateDoc["deviceModel"])
    assertEquals(0.25, scanUpdateDoc["loopClosureErrorIn"])
    assertEquals(true, scanUpdateDoc["tapeCalibrated"])
    assertEquals(sentinelTs, scanUpdateDoc["updatedAt"])
    assertNotNull(scanUpdateDoc["bundle"])

    // Parse house summary back from Firestore document map
    val parsedSummary = FirestoreHousePayloads.parseHouseSummary("house_1", houseDoc, uid)
    assertNotNull(parsedSummary)
    assertEquals(HouseRole.OWNER, parsedSummary!!.role)
    assertEquals("Clodi Home", parsedSummary.name)
    assertEquals("floor-main", parsedSummary.defaultFloorId)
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
    depthCoverageRatio = 0.75,
    sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
    deviceModel = "Google Pixel 10a",
  )

  private val editorHouse = HouseSummary("house_a", "Family House", HouseRole.EDITOR, defaultFloorId = "f1")
  private val multiFloors = mapOf(
    "house_a" to listOf(
      FloorSummary("f2", "Upper Floor", 2, 96.0),
      FloorSummary("f1", "Main Floor", 1, 96.0),
      FloorSummary("f0", "Basement", 0, 90.0),
    ),
  )
  private val multiRooms = mapOf(
    "house_a" to listOf(
      RoomSummary("r1", "f1", "Kitchen", "kitchen", 100.0, 150.0, 96.0, null),
      RoomSummary("r1b", "f1", "Living Room", "living_room", 130.0, 200.0, 96.0, null),
      RoomSummary("r2", "f2", "Attic Bedroom", "bedroom", 110.0, 160.0, 100.0, 50.0),
      RoomSummary("r0", "f0", "Rec Room", "custom", null, null, null, null),
    ),
  )

  private fun newMultiRoomVm(
    fakeSync: FakeHouseSyncRepository,
  ): WallScanViewModel =
    WallScanViewModel(
      apiClient = StubVisionApi(),
      authRepository = FakeAuthRepository(AuthUserSummary("uid_editor", "Editor", "e***@gmail.com")),
      houseSyncRepository = fakeSync,
    )

  @Test
  fun floorAndRoomPayloads_matchFirestoreRulesWhitelistsAndCaps() {
    val ts = "SERVER_TS"
    val floorDoc = FirestoreHousePayloads.buildFloorDoc(
      name = "Basement",
      levelIndex = 0,
      defaultCeilingHeightIn = 90.0,
      serverTimestamp = ts,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_FLOOR_KEYS, floorDoc.keys)
    assertEquals("Basement", floorDoc["name"])
    assertEquals(0, floorDoc["levelIndex"])
    assertEquals(-100.0, floorDoc["elevationIn"])
    assertEquals(90.0, floorDoc["defaultCeilingHeightIn"])
    assertEquals(10.0, floorDoc["floorThicknessIn"])
    assertEquals(emptyList<Any>(), floorDoc["openings"])

    val clamped = FirestoreHousePayloads.buildFloorDoc("x".repeat(200), 99, 9999.0, ts)
    assertEquals(80, (clamped["name"] as String).length)
    assertEquals(20, clamped["levelIndex"])
    assertEquals(360.0, clamped["defaultCeilingHeightIn"])

    val dims = RoomDimsIn(width = 120.0, length = 144.0, ceilingH = 96.0, kneeWallH = 60.0)
    val roomDoc = FirestoreHousePayloads.buildNewRoomDoc(
      uid = "uid_editor",
      floorId = "f1",
      name = "Guest Bedroom",
      roomType = "bedroom",
      dims = dims,
      serverTimestamp = ts,
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_NEW_ROOM_KEYS, roomDoc.keys)
    assertTrue(FirestoreHousePayloads.ALLOWED_NEW_ROOM_KEYS.containsAll(FirestoreHousePayloads.ALLOWED_ROOM_KEYS))
    assertEquals("f1", roomDoc["floorId"])
    assertEquals("bedroom", roomDoc["roomType"])
    assertEquals(emptyList<Any>(), roomDoc["furniture"])
    assertEquals("uid_editor", roomDoc["updatedByUid"])
    @Suppress("UNCHECKED_CAST")
    val legacy = roomDoc["legacyRoomConfig"] as Map<String, Any>
    assertEquals(setOf("width", "length", "ceilingH", "kneeWallH"), legacy.keys)
    assertEquals(120.0, legacy["width"])
    assertEquals(60.0, legacy["kneeWallH"])

    val flat = FirestoreHousePayloads.buildNewRoomDoc(
      uid = "uid_editor",
      floorId = "f1",
      name = "N".repeat(300),
      roomType = "Living Room!",
      dims = RoomDimsIn(108.0, 168.0, 96.0),
      serverTimestamp = ts,
    )
    assertEquals(120, (flat["name"] as String).length)
    assertEquals("livingroom", flat["roomType"])
    @Suppress("UNCHECKED_CAST")
    val flatLegacy = flat["legacyRoomConfig"] as Map<String, Any>
    assertFalse(flatLegacy.containsKey("kneeWallH"))
  }

  @Test
  fun writeAccessGuard_blocksViewerAndAllowsOwnerAndEditor() {
    assertNull(FirestoreHousePayloads.writeAccessError(HouseRole.OWNER, "add floors"))
    assertNull(FirestoreHousePayloads.writeAccessError(HouseRole.EDITOR, "add rooms"))
    val blocked = FirestoreHousePayloads.writeAccessError(HouseRole.VIEWER, "add rooms")
    assertNotNull(blocked)
    assertTrue(blocked is SecurityException)
    assertTrue(blocked!!.message!!.contains("Viewer"))
  }

  @Test
  fun floorAndRoomSummaries_parseLegacyPerimeterAndMissingDimensions() {
    val floor = FirestoreHousePayloads.parseFloorSummary(
      "f9",
      mapOf("name" to "Upper Floor", "levelIndex" to 2L, "defaultCeilingHeightIn" to 96L),
    )
    assertEquals(FloorSummary("f9", "Upper Floor", 2, 96.0), floor)
    assertNull(FirestoreHousePayloads.parseFloorSummary("bad", mapOf("name" to "No level")))

    val legacyRoom = FirestoreHousePayloads.parseRoomSummary(
      "r1",
      mapOf(
        "floorId" to "f1",
        "name" to "Primary Bedroom",
        "roomType" to "primary_bedroom",
        "legacyRoomConfig" to mapOf(
          "width" to 132L,
          "length" to 168.5,
          "ceilingH" to 96L,
          "kneeWallH" to 54.0,
        ),
      ),
    )
    assertNotNull(legacyRoom)
    assertEquals(132.0, legacyRoom!!.widthIn!!, 1e-9)
    assertEquals(168.5, legacyRoom.lengthIn!!, 1e-9)
    assertEquals(54.0, legacyRoom.kneeWallHIn!!, 1e-9)
    assertTrue(legacyRoom.hasStoredDimensions)

    val perimeterRoom = FirestoreHousePayloads.parseRoomSummary(
      "r2",
      mapOf(
        "floorId" to "f1",
        "name" to "L Den",
        "roomType" to "living_room",
        "perimeter" to mapOf(
          "vertices" to listOf(
            mapOf("xIn" to 10L, "zIn" to 20L),
            mapOf("xIn" to 150.0, "zIn" to 20L),
            mapOf("xIn" to 150.0, "zIn" to 230L),
            mapOf("xIn" to 10L, "zIn" to 230L),
          ),
        ),
        "ceilingProfile" to mapOf("ceilingHIn" to 102L, "kneeWallHIn" to 48L),
      ),
    )
    assertEquals(140.0, perimeterRoom!!.widthIn!!, 1e-9)
    assertEquals(210.0, perimeterRoom.lengthIn!!, 1e-9)
    assertEquals(102.0, perimeterRoom.ceilingHIn!!, 1e-9)
    assertEquals(48.0, perimeterRoom.kneeWallHIn!!, 1e-9)

    val noDims = FirestoreHousePayloads.parseRoomSummary(
      "r3",
      mapOf("floorId" to "f1", "name" to "Main Room", "roomType" to "bedroom"),
    )
    assertFalse(noDims!!.hasStoredDimensions)
    assertNull(FirestoreHousePayloads.parseRoomSummary("r4", mapOf("name" to "No floor")))
  }

  @Test
  fun viewModel_selectsFloorsRoomsAndPrefillsDimensionsUntilWallsAreSolved() = runTest {
    val fakeSync = FakeHouseSyncRepository(listOf(editorHouse), multiFloors, multiRooms)
    val vm = newMultiRoomVm(fakeSync)
    advanceUntilIdle()

    // Floors sorted by level; default floor f1 preselected; two rooms on f1 -> no silent auto-select
    assertEquals(listOf("f0", "f1", "f2"), vm.uiState.value.floors.map { it.floorId })
    assertEquals("f1", vm.uiState.value.selectedFloorId)
    assertNull(vm.uiState.value.selectedRoomId)
    assertTrue(vm.uiState.value.needsRoomSelection)
    assertFalse(vm.uiState.value.canUploadScanToSelectedHouse)

    // Manual room selection pre-fills Step 1 perimeter (no walls solved yet)
    vm.selectRoom("r1b")
    assertEquals("130", vm.uiState.value.widthInput)
    assertEquals("200", vm.uiState.value.lengthInput)
    assertEquals("96", vm.uiState.value.ceilingHInput)
    assertEquals("", vm.uiState.value.kneeWallHInput)
    assertFalse(vm.uiState.value.needsRoomSelection)

    // Floor switch moves to the only room on f2 and keeps it selected; knee wall from stored dims
    vm.selectFloor("f2")
    assertEquals("f2", vm.uiState.value.selectedFloorId)
    assertEquals("r2", vm.uiState.value.selectedRoomId)
    vm.loadSelectedRoomDimensions()
    assertEquals("110", vm.uiState.value.widthInput)
    assertEquals("160", vm.uiState.value.lengthInput)
    assertEquals("100", vm.uiState.value.ceilingHInput)
    assertEquals("50", vm.uiState.value.kneeWallHInput)

    // Once walls are solved, manual room selection must NOT overwrite captured perimeter inputs
    vm.proceedToCapture()
    vm.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.8, validPixelCount = 80, totalRoiPixels = 100, isReady = true),
    )
    vm.submitCapturedFrame(sampleCapture())
    advanceUntilIdle()
    vm.acceptCurrentWallAndContinue(goToHandoff = true)
    vm.selectFloor("f1")
    vm.selectRoom("r1")
    assertEquals("110", vm.uiState.value.widthInput)
    assertEquals("r1", vm.uiState.value.selectedRoomId)

    // A room without stored dimensions reports a clear message instead of blanking inputs
    vm.selectFloor("f0")
    vm.selectRoom("r0")
    vm.loadSelectedRoomDimensions()
    assertEquals("110", vm.uiState.value.widthInput)
    assertTrue(vm.uiState.value.errorMessage!!.contains("no stored dimensions"))
  }

  @Test
  fun deepLink_selectsHouseFloorRoomOnceLoadedAndPreservesLinkedDimensions() = runTest {
    val fakeSync = FakeHouseSyncRepository(listOf(editorHouse), multiFloors, multiRooms)
    val vm = newMultiRoomVm(fakeSync)

    // Deep link arrives BEFORE houses/floors/rooms finish loading (cold start via intent)
    val linkedWithDims = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f2&roomId=r2&roomName=Attic+Bedroom" +
        "&widthIn=112&lengthIn=164&ceilingHIn=98&kneeWallHIn=52&wallId=south",
    )!!
    vm.applyIncomingDeepLink(linkedWithDims)
    advanceUntilIdle()

    var state = vm.uiState.value
    assertEquals("house_a", state.selectedHouseId)
    assertEquals("f2", state.selectedFloorId)
    assertEquals("r2", state.selectedRoomId)
    // Linked dimensions win over the room's stored dimensions (110 x 160 x 100 / knee 50)
    assertEquals("112", state.widthInput)
    assertEquals("164", state.lengthInput)
    assertEquals("98", state.ceilingHInput)
    assertEquals("52", state.kneeWallHInput)
    assertEquals(WallId.SOUTH, state.selectedWall)

    // Deep link WITHOUT dimensions pre-fills from the matched room's stored dimensions
    val linkedNoDims = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f1&roomId=r1b",
    )!!
    vm.applyIncomingDeepLink(linkedNoDims)
    advanceUntilIdle()
    state = vm.uiState.value
    assertEquals("f1", state.selectedFloorId)
    assertEquals("r1b", state.selectedRoomId)
    assertEquals("130", state.widthInput)
    assertEquals("200", state.lengthInput)

    // Unknown linked room id (e.g. web-local 'default-room') never auto-picks a different room
    val linkedUnknown = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house_a&floorId=f1&roomId=default-room",
    )!!
    vm.applyIncomingDeepLink(linkedUnknown)
    advanceUntilIdle()
    assertNull(vm.uiState.value.selectedRoomId)
    assertEquals("default-room", vm.uiState.value.effectiveRoomId)
  }

  @Test
  fun upload_and_returnUrl_recordSelectedHouseFloorRoomAndScanId() = runTest {
    val fakeSync = FakeHouseSyncRepository(listOf(editorHouse), multiFloors, multiRooms)
    val vm = newMultiRoomVm(fakeSync)
    advanceUntilIdle()

    // Multiple rooms on the selected floor and none chosen: upload is blocked with a clear message
    vm.proceedToCapture()
    vm.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.8, validPixelCount = 80, totalRoiPixels = 100, isReady = true),
    )
    vm.submitCapturedFrame(sampleCapture())
    advanceUntilIdle()
    vm.acceptCurrentWallAndContinue(goToHandoff = true)
    assertFalse(vm.uiState.value.canUploadScanToSelectedHouse)
    vm.uploadScanToCloudHouse()
    advanceUntilIdle()
    assertEquals(0, fakeSync.uploadedRecords.size)
    assertTrue(vm.uiState.value.errorMessage!!.contains("target room"))

    vm.selectFloor("f2")
    assertEquals("r2", vm.uiState.value.selectedRoomId)
    assertTrue(vm.uiState.value.canUploadScanToSelectedHouse)
    assertEquals("Family House › Upper Floor › Attic Bedroom", vm.uiState.value.targetSummary)

    vm.uploadScanToCloudHouse()
    advanceUntilIdle()
    val record = fakeSync.uploadedRecords.single()
    assertEquals("house_a", record.houseId)
    assertEquals("f2", record.floorId)
    assertEquals("r2", record.roomId)

    var launchedUrl: String? = null
    vm.openInWebPlanner { url -> launchedUrl = url }
    advanceUntilIdle()
    assertNotNull(launchedUrl)
    assertTrue(launchedUrl!!.contains("houseId=house_a"))
    assertTrue(launchedUrl!!.contains("floorId=f2"))
    assertTrue(launchedUrl!!.contains("roomId=r2"))
    assertTrue(launchedUrl!!.contains("scanId=${record.scanId}"))
    assertTrue(launchedUrl!!.contains("handoffCode=A7K9M2"))
  }

  @Test
  fun createFloorAndRoom_updateSelectionAndCreateRoomUsesCurrentPerimeter() = runTest {
    val fakeSync = FakeHouseSyncRepository(listOf(editorHouse), multiFloors, multiRooms)
    val vm = newMultiRoomVm(fakeSync)
    advanceUntilIdle()

    vm.createFloor("Attic", 3)
    advanceUntilIdle()
    assertEquals(1, fakeSync.floorCreates)
    assertEquals("Attic", vm.uiState.value.selectedFloor?.name)
    assertNull(vm.uiState.value.selectedRoomId)
    assertEquals(listOf(0, 1, 2, 3), vm.uiState.value.floors.map { it.levelIndex })

    vm.updateWidth("126")
    vm.updateLength("150")
    vm.createRoom("Reading Nook", "office")
    advanceUntilIdle()
    assertEquals(1, fakeSync.roomCreates)
    val created = vm.uiState.value.selectedRoom
    assertNotNull(created)
    assertEquals("Reading Nook", created!!.name)
    assertEquals("office", created.roomType)
    assertEquals(126.0, created.widthIn!!, 1e-9)
    assertEquals(150.0, created.lengthIn!!, 1e-9)
    assertEquals(vm.uiState.value.selectedFloorId, created.floorId)

    // Invalid perimeter dimensions block room creation locally
    vm.updateWidth("10")
    vm.createRoom("Broken", "bedroom")
    advanceUntilIdle()
    assertEquals(1, fakeSync.roomCreates)
    assertTrue(vm.uiState.value.errorMessage!!.contains("perimeter"))
  }

  @Test
  fun viewModel_blocksViewerUploadsAllowsHouseCreationAndEmitsScanIdInReturnUrl() = runTest {
    val fakeAuth = FakeAuthRepository(
      AuthUserSummary(
        uid = "uid_son",
        displayName = "Son",
        maskedEmail = maskEmailForDisplay("son@gmail.com"),
      ),
    )
    val fakeSync = FakeHouseSyncRepository(
      initialHouses = listOf(
        HouseSummary("house_viewer", "Parents House", HouseRole.VIEWER),
      ),
    )
    val vm = WallScanViewModel(
      apiClient = StubVisionApi(),
      authRepository = fakeAuth,
      houseSyncRepository = fakeSync,
    )
    advanceUntilIdle()

    // Viewer house is listed but NOT selected as an editable upload target
    assertEquals(1, vm.uiState.value.houses.size)
    assertNull(vm.uiState.value.selectedHouseId)
    assertFalse(vm.uiState.value.hasAnyEditableHouse)

    // Attempting to select the Viewer house is rejected cleanly
    vm.selectHouse("house_viewer")
    assertNull(vm.uiState.value.selectedHouseId)
    assertTrue(vm.uiState.value.errorMessage!!.contains("Viewer"))

    // Create own house -> automatically selected as OWNER
    vm.createDefaultHouse("My Dorm")
    advanceUntilIdle()
    assertEquals("house_created_1", vm.uiState.value.selectedHouseId)
    assertEquals(HouseRole.OWNER, vm.uiState.value.selectedHouse?.role)
    assertTrue(vm.uiState.value.hasAnyEditableHouse)

    // Solve 1 wall and save directly to Cloud House
    vm.proceedToCapture()
    vm.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.75, validPixelCount = 75, totalRoiPixels = 100, isReady = true),
    )
    vm.submitCapturedFrame(
      SynchronizedArCapture(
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
        depthCoverageRatio = 0.75,
        sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
        deviceModel = "Google Pixel 10a",
      ),
    )
    advanceUntilIdle()
    vm.acceptCurrentWallAndContinue(goToHandoff = true)

    assertTrue(vm.uiState.value.canUploadScanToSelectedHouse)
    vm.uploadScanToCloudHouse()
    advanceUntilIdle()
    assertEquals(1, fakeSync.uploadedRecords.size)
    assertEquals(1, fakeSync.createOps)
    assertEquals(0, fakeSync.updateOps)
    val firstScanId = vm.uiState.value.lastUploadedScan?.scanId
    assertEquals("house_created_1", vm.uiState.value.lastUploadedScan?.houseId)
    assertNotNull(firstScanId)

    // Scan Wall 2 in the same room session and re-save: must update existing scanId without rewriting createdAt/createdByUid
    vm.selectWall(WallId.SOUTH)
    vm.submitCapturedFrame(
      SynchronizedArCapture(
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
        depthCoverageRatio = 0.78,
        sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
        deviceModel = "Google Pixel 10a",
      ),
    )
    advanceUntilIdle()
    vm.acceptCurrentWallAndContinue(goToHandoff = true)
    assertNull(vm.uiState.value.lastUploadedScan)
    assertEquals(2, vm.uiState.value.solvedWalls.size)

    vm.uploadScanToCloudHouse()
    advanceUntilIdle()
    assertEquals(2, fakeSync.uploadedRecords.size)
    assertEquals(1, fakeSync.createOps)
    assertEquals(1, fakeSync.updateOps)
    assertEquals(firstScanId, vm.uiState.value.lastUploadedScan?.scanId)
    assertFalse(fakeSync.lastUpdatePayload!!.containsKey("createdAt"))
    assertFalse(fakeSync.lastUpdatePayload!!.containsKey("createdByUid"))

    // Open in Web 3D Planner emits houseId, floorId, roomId, scanId, and handoffCode
    var launchedUrl: String? = null
    vm.openInWebPlanner { url -> launchedUrl = url }
    advanceUntilIdle()
    assertNotNull(launchedUrl)
    assertTrue(launchedUrl!!.contains("handoffCode=A7K9M2"))
    assertTrue(launchedUrl!!.contains("houseId=house_created_1"))
    assertTrue(launchedUrl!!.contains("floorId=floor-main"))
    assertTrue(launchedUrl!!.contains("roomId=room-main"))
    assertTrue(launchedUrl!!.contains("scanId="))
  }

  private class FakeAuthRepository(initialUser: AuthUserSummary?) : AuthRepository {
    private val _state = MutableStateFlow(initialUser)
    override val authState: StateFlow<AuthUserSummary?> = _state.asStateFlow()

    override suspend fun signInWithGoogle(activityContext: Context): Result<AuthUserSummary> =
      Result.success(
        AuthUserSummary("uid_new", "New User", "n***@gmail.com").also { _state.value = it },
      )

    override suspend fun getIdToken(forceRefresh: Boolean): String? =
      _state.value?.let { "fake-rs256-id-token" }

    override suspend fun signOut() {
      _state.value = null
    }
  }

  private class FakeHouseSyncRepository(
    initialHouses: List<HouseSummary>,
    initialFloors: Map<String, List<FloorSummary>> = emptyMap(),
    initialRooms: Map<String, List<RoomSummary>> = emptyMap(),
  ) : HouseSyncRepository {
    private val floorsByHouse: MutableMap<String, MutableList<FloorSummary>> =
      initialFloors.mapValues { it.value.toMutableList() }.toMutableMap()
    private val roomsByHouse: MutableMap<String, MutableList<RoomSummary>> =
      initialRooms.mapValues { it.value.toMutableList() }.toMutableMap()
    var floorCreates = 0
    var roomCreates = 0
    private val houses = initialHouses.toMutableList()
    private val existingScanKeys = mutableSetOf<String>()
    val uploadedRecords = mutableListOf<UploadedScanRecord>()
    var createOps = 0
    var updateOps = 0
    var lastUpdatePayload: Map<String, Any?>? = null

    override suspend fun listUserHouses(uid: String): Result<List<HouseSummary>> =
      Result.success(houses.toList())

    override suspend fun listFloors(houseId: String): Result<List<FloorSummary>> =
      Result.success(
        floorsByHouse[houseId].orEmpty().sortedBy { it.levelIndex },
      )

    override suspend fun listRooms(houseId: String): Result<List<RoomSummary>> =
      Result.success(roomsByHouse[houseId].orEmpty().toList())

    override suspend fun createFloor(
      houseId: String,
      role: HouseRole,
      name: String,
      levelIndex: Int,
      defaultCeilingHeightIn: Double,
    ): Result<FloorSummary> {
      FirestoreHousePayloads.writeAccessError(role, "add floors")?.let { return Result.failure(it) }
      floorCreates += 1
      val doc = FirestoreHousePayloads.buildFloorDoc(name, levelIndex, defaultCeilingHeightIn, "TS")
      assertEquals(FirestoreHousePayloads.ALLOWED_FLOOR_KEYS, doc.keys)
      val created = FloorSummary(
        floorId = "floor_new_$floorCreates",
        name = doc["name"] as String,
        levelIndex = doc["levelIndex"] as Int,
        defaultCeilingHeightIn = doc["defaultCeilingHeightIn"] as Double,
      )
      floorsByHouse.getOrPut(houseId) { mutableListOf() }.add(created)
      return Result.success(created)
    }

    override suspend fun createRoom(
      houseId: String,
      role: HouseRole,
      uid: String,
      floorId: String,
      name: String,
      roomType: String,
      dims: RoomDimsIn,
    ): Result<RoomSummary> {
      FirestoreHousePayloads.writeAccessError(role, "add rooms")?.let { return Result.failure(it) }
      roomCreates += 1
      val doc = FirestoreHousePayloads.buildNewRoomDoc(uid, floorId, name, roomType, dims, "TS")
      assertEquals(FirestoreHousePayloads.ALLOWED_NEW_ROOM_KEYS, doc.keys)
      val created = FirestoreHousePayloads.parseRoomSummary("room_new_$roomCreates", doc)!!
      roomsByHouse.getOrPut(houseId) { mutableListOf() }.add(created)
      return Result.success(created)
    }

    override suspend fun createDefaultHouse(
      uid: String,
      displayName: String,
      houseName: String,
      defaultCeilingHeightIn: Double,
    ): Result<HouseSummary> {
      val created = HouseSummary("house_created_${houses.size}", houseName, HouseRole.OWNER)
      houses.add(0, created)
      floorsByHouse[created.houseId] = mutableListOf(FloorSummary("floor-main", "Main Floor", 1, 96.0))
      roomsByHouse[created.houseId] = mutableListOf(
        RoomSummary("room-main", "floor-main", "Main Room", "bedroom"),
      )
      return Result.success(created)
    }

    override suspend fun uploadScanBundle(
      uid: String,
      house: HouseSummary,
      floorId: String,
      roomId: String,
      bundle: RoomScanBundle,
      tapeCalibrated: Boolean,
    ): Result<UploadedScanRecord> {
      if (!house.canEditAndScan) {
        return Result.failure(SecurityException("Viewer role is read-only"))
      }
      val scanId = bundle.scanId ?: "scan_uploaded_1"
      val scanKey = "${house.houseId}/$scanId"
      if (scanKey in existingScanKeys) {
        updateOps += 1
        lastUpdatePayload = FirestoreHousePayloads.buildScanUpdateDoc(
          floorId = floorId,
          roomId = roomId,
          bundle = bundle,
          tapeCalibrated = tapeCalibrated,
          serverTimestamp = "SERVER_TS",
        )
      } else {
        createOps += 1
        existingScanKeys += scanKey
      }
      val rec = UploadedScanRecord(
        houseId = house.houseId,
        floorId = floorId,
        roomId = roomId,
        scanId = scanId,
      )
      uploadedRecords += rec
      return Result.success(rec)
    }
  }

  private class StubVisionApi : RoomVisionApi {
    override suspend fun checkHealth(baseUrl: String): Result<HealthResponse> =
      Result.success(HealthResponse(status = "ok"))

    override suspend fun solveWall(
      baseUrl: String,
      capture: CapturedWallFrame,
      metadata: WallSolveMetadata,
    ): Result<SolvedWall> = Result.success(
      SolvedWall(
        wallId = metadata.wallId,
        wallWidthIn = metadata.wallWidthIn,
        wallHeightIn = metadata.wallHeightIn,
        scalePxPerIn = 10.0,
        reprojectionErrorPx = 0.25,
        features = emptyList(),
      ),
    )

    override suspend fun createHandoff(baseUrl: String, bundle: RoomScanBundle): Result<HandoffResponse> =
      Result.success(HandoffResponse(code = "A7K9M2", ttlSeconds = 900))
  }
}
