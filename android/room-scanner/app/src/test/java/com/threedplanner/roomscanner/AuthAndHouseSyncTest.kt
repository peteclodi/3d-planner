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
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.HouseSyncRepository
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
  ) : HouseSyncRepository {
    private val houses = initialHouses.toMutableList()
    private val existingScanKeys = mutableSetOf<String>()
    val uploadedRecords = mutableListOf<UploadedScanRecord>()
    var createOps = 0
    var updateOps = 0
    var lastUpdatePayload: Map<String, Any?>? = null

    override suspend fun listUserHouses(uid: String): Result<List<HouseSummary>> =
      Result.success(houses.toList())

    override suspend fun createDefaultHouse(
      uid: String,
      displayName: String,
      houseName: String,
      defaultCeilingHeightIn: Double,
    ): Result<HouseSummary> {
      val created = HouseSummary("house_created_${houses.size}", houseName, HouseRole.OWNER)
      houses.add(0, created)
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
