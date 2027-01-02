package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.ar.ArPerimeterTracker
import com.threedplanner.roomscanner.ar.ArTelemetryState
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.PerimeterAccuracyTier
import com.threedplanner.roomscanner.ar.PerimeterLoopSolver
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.ar.VerticalWallPlaneEq
import com.threedplanner.roomscanner.ar.WorldCameraPose
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.FirestoreHousePayloads
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.PerimeterVertexInDto
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.ui.PerimeterInputMode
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

@OptIn(ExperimentalCoroutinesApi::class)
class PerimeterLoopSolverTest {

  private val testDispatcher = StandardTestDispatcher()

  @Before
  fun setUp() {
    Dispatchers.setMain(testDispatcher)
  }

  @After
  fun tearDown() {
    Dispatchers.resetMain()
  }

  /** Helper quaternion for pitch (around +X, negative = look down) followed by yaw (around +Y). */
  private fun poseLookingAt(
    tx: Double,
    ty: Double,
    tz: Double,
    pitchDeg: Double,
    yawDeg: Double = 0.0,
  ): WorldCameraPose {
    val hp = Math.toRadians(pitchDeg) * 0.5
    val hy = Math.toRadians(yawDeg) * 0.5
    // q = q_yaw * q_pitch
    val sp = sin(hp)
    val cp = cos(hp)
    val sy = sin(hy)
    val cy = cos(hy)
    return WorldCameraPose(
      tx = tx,
      ty = ty,
      tz = tz,
      qx = cy * sp,
      qy = sy * cp,
      qz = -sy * sp,
      qw = cy * cp,
    )
  }

  @Test
  fun rayFloorIntersection_hitsOccludedCornerPlaneAndRejectsUpwardRays() {
    // Camera at height 1.50m above floor (y = 0.0), pitched 45 deg down along -Z -> hits (0, 0, -1.5m)
    val downPose = poseLookingAt(tx = 0.0, ty = 1.5, tz = 0.0, pitchDeg = -45.0)
    val hit = ArPerimeterTracker.intersectCameraRayWithFloorPlane(
      pose = downPose,
      floorYWorldMeters = 0.0,
    )
    assertNotNull(hit)
    assertEquals(0.0, hit!!.pointIn.xIn, 1e-4)
    assertEquals(-1.5 * ArPerimeterTracker.METERS_TO_INCHES, hit.pointIn.zIn, 1e-4)
    assertEquals(1.5 * kotlin.math.sqrt(2.0), hit.distanceMeters, 1e-4)
    assertFalse(hit.creaseRefined)

    // Optional vertical wall crease refinement snaps hit onto exact orthogonal corner (x=1.2", z=-60.0")
    val wallX = VerticalWallPlaneEq(nx = 1.0, nz = 0.0, d = -1.2)
    val wallZ = VerticalWallPlaneEq(nx = 0.0, nz = 1.0, d = 60.0)
    val refined = ArPerimeterTracker.intersectCameraRayWithFloorPlane(
      pose = downPose,
      floorYWorldMeters = 0.0,
      adjacentVerticalPlanes = listOf(wallX, wallZ),
      creaseSnapRadiusIn = 4.0,
    )
    assertNotNull(refined)
    assertTrue(refined!!.creaseRefined)
    assertEquals(1.2, refined.pointIn.xIn, 1e-6)
    assertEquals(-60.0, refined.pointIn.zIn, 1e-6)

    // Upward and near-horizontal rays must be rejected cleanly
    assertNull(
      ArPerimeterTracker.intersectCameraRayWithFloorPlane(
        pose = poseLookingAt(0.0, 1.5, 0.0, pitchDeg = 15.0),
        floorYWorldMeters = 0.0,
      ),
    )
    assertNull(
      ArPerimeterTracker.intersectCameraRayWithFloorPlane(
        pose = poseLookingAt(0.0, 1.5, 0.0, pitchDeg = -1.0),
        floorYWorldMeters = 0.0,
      ),
    )
  }

  @Test
  fun verticalRayWallHeight_measuresCeilingAndKneeWallAndRejectsParallelRays() {
    // Wall along z = -2.0 m (x from 0 to 144 in), camera at (1.0m, 1.4m, 0.0m) -> 2.0m from wall
    val zWallIn = -2.0 * ArPerimeterTracker.METERS_TO_INCHES
    val start = PerimeterVertexInDto(0.0, zWallIn)
    val end = PerimeterVertexInDto(144.0, zWallIn)

    // Target ceiling at 96 in = 2.4384 m -> deltaY = +1.0384 m over 2.0 m -> atan(1.0384/2.0) = 27.438 deg
    val targetCeilM = 96.0 / ArPerimeterTracker.METERS_TO_INCHES
    val pitchCeilDeg = Math.toDegrees(kotlin.math.atan2(targetCeilM - 1.4, 2.0))
    val ceilH = ArPerimeterTracker.intersectCameraRayWithWallPlaneHeightIn(
      pose = poseLookingAt(1.0, 1.4, 0.0, pitchDeg = pitchCeilDeg),
      floorYWorldMeters = 0.0,
      edgeStartIn = start,
      edgeEndIn = end,
    )
    assertNotNull(ceilH)
    assertEquals(96.0, ceilH!!, 0.15)

    // Target knee wall at 54 in = 1.3716 m -> slightly below camera eye height
    val targetKneeM = 54.0 / ArPerimeterTracker.METERS_TO_INCHES
    val pitchKneeDeg = Math.toDegrees(kotlin.math.atan2(targetKneeM - 1.4, 2.0))
    val kneeH = ArPerimeterTracker.intersectCameraRayWithWallPlaneHeightIn(
      pose = poseLookingAt(1.0, 1.4, 0.0, pitchDeg = pitchKneeDeg),
      floorYWorldMeters = 0.0,
      edgeStartIn = start,
      edgeEndIn = end,
    )
    assertNotNull(kneeH)
    assertEquals(54.0, kneeH!!, 0.15)

    // Ray parallel to wall (yaw = 90 deg, looking along -X) must return null
    assertNull(
      ArPerimeterTracker.intersectCameraRayWithWallPlaneHeightIn(
        pose = poseLookingAt(1.0, 1.4, 0.0, pitchDeg = 10.0, yawDeg = 90.0),
        floorYWorldMeters = 0.0,
        edgeStartIn = start,
        edgeEndIn = end,
      ),
    )
  }

  @Test
  fun liveRubberBandPreview_computesEdgeAndClosingDistances() {
    val corners = listOf(
      PerimeterVertexInDto(0.0, 0.0),
      PerimeterVertexInDto(144.0, 0.0),
      PerimeterVertexInDto(144.0, 120.0),
    )
    val preview = ArPerimeterTracker.computeLiveRubberBandPreview(
      pinnedCornersIn = corners,
      liveFloorHitIn = PerimeterVertexInDto(0.0, 120.0),
    )
    assertNotNull(preview)
    assertEquals(144.0, preview!!.edgeLengthIn, 1e-6)
    assertEquals("12' 0\"", preview.formattedLength)
    assertEquals(120.0, preview.closingDistanceToCorner0In!!, 1e-6)
    assertEquals("10' 0\"", preview.formattedClosingDistance)
  }

  @Test
  fun solver_recoversNoisyRectangularAndSixCornerLShapedAlcoveWithinSubHalfInchAfterTapeCalibration() {
    // True 6-corner L-shaped room (inches):
    // (0,0) -> (144,0) [144"] -> (144,120) [120"] -> (84,120) [60"] -> (84,60) [60"] -> (0,60) [84"] -> (0,0) [60"]
    val trueEdges = listOf(144.0, 120.0, 60.0, 60.0, 84.0, 60.0)
    val trueAnglesDeg = listOf(0.0, 90.0, 180.0, -90.0, 180.0, -90.0)
    val angleJittersDeg = listOf(2.2, -1.9, 2.4, -2.1, 1.8, -2.3)

    // Inject 2% VIO scale drift + +/-2.5 deg per-wall jitter + ~3.5" cumulative loop-closure drift
    val scaleDrift = 1.02
    val roomYawRad = Math.toRadians(17.0) // arbitrary room orientation in ARCore world frame
    val totalRawLen = trueEdges.sum() * scaleDrift
    val driftVecX = 2.8
    val driftVecZ = -2.1 // hypot(2.8, -2.1) = 3.5"

    val noisyCorners = mutableListOf<PerimeterVertexInDto>()
    var cx = 25.0
    var cz = -15.0
    var cumLen = 0.0
    for (i in trueEdges.indices) {
      val frac = cumLen / totalRawLen
      noisyCorners.add(PerimeterVertexInDto(cx + frac * driftVecX, cz + frac * driftVecZ))
      val len = trueEdges[i] * scaleDrift
      val theta = roomYawRad + Math.toRadians(trueAnglesDeg[i] + angleJittersDeg[i])
      cx += len * cos(theta)
      cz += len * sin(theta)
      cumLen += len
    }
    val resightCorner0 = PerimeterVertexInDto(cx + driftVecX, cz + driftVecZ)

    val solved = PerimeterLoopSolver.solve(
      rawCornersIn = noisyCorners,
      closingResightCorner0In = resightCorner0,
      ceilingHIn = 96.0,
      kneeWallHIn = 60.0,
      snapManhattanAngles = true,
    ).getOrThrow()

    assertEquals(6, solved.verticesIn.size)
    assertFalse(solved.tapeCalibrated)
    assertTrue("Raw closure drift should be honestly reported", solved.rawClosureErrorIn > 1.0)

    // Every orthogonal wall angle must recover within < 0.5 deg of exact 90 deg multiples
    for (edge in solved.edges) {
      val mod90 = abs(edge.angleDeg % 90.0)
      val errToOrthogonal = minOf(mod90, 90.0 - mod90)
      assertTrue("Edge ${edge.index} angle ${edge.angleDeg} must be orthogonal (< 0.5 deg)", errToOrthogonal < 0.5)
    }

    // Apply single 10-second tape calibration on Wall 1 (true length 144.0")
    val calibrated = PerimeterLoopSolver.calibrateWithSingleTapeMeasurement(
      solved = solved,
      edgeIndex = 0,
      tapeLengthIn = 144.0,
    ).getOrThrow()

    assertTrue(calibrated.tapeCalibrated)
    assertEquals(PerimeterAccuracyTier.EXCELLENT, calibrated.accuracyTier)
    assertEquals(144.0, calibrated.edges[0].lengthIn, 0.15)

    // Verify edge MAE across all 6 walls of the L-shaped room is < 0.5"
    val mae = calibrated.edges.zip(trueEdges).map { (e, truth) -> abs(e.lengthIn - truth) }.average()
    assertTrue("Calibrated 6-corner L-shaped edge MAE ($mae\") must be < 0.5\"", mae < 0.5)

    // Verify bounding RoomDimsIn and origin normalization (minX == 0, minZ == 0)
    assertEquals(0.0, calibrated.verticesIn.minOf { it.xIn }, 1e-6)
    assertEquals(0.0, calibrated.verticesIn.minOf { it.zIn }, 1e-6)
    assertEquals(144.0, calibrated.roomDimsIn.width, 0.5)
    assertEquals(120.0, calibrated.roomDimsIn.length, 0.5)
    assertEquals(96.0, calibrated.roomDimsIn.ceilingH, 0.1)
    assertEquals(60.0, calibrated.roomDimsIn.kneeWallH!!, 0.1)
  }

  @Test
  fun solver_accuracyTiersAndDegeneratePolygonRejections() {
    assertEquals(PerimeterAccuracyTier.EXCELLENT, PerimeterLoopSolver.classifyAccuracyTier(0.005, false))
    assertEquals(PerimeterAccuracyTier.EXCELLENT, PerimeterLoopSolver.classifyAccuracyTier(0.04, true))
    assertEquals(PerimeterAccuracyTier.GOOD, PerimeterLoopSolver.classifyAccuracyTier(0.015, false))
    assertEquals(
      PerimeterAccuracyTier.RECOMMEND_TAPE_CALIBRATION,
      PerimeterLoopSolver.classifyAccuracyTier(0.03, false),
    )

    // Self-intersecting bow-tie polygon must fail closed
    val bowtie = listOf(
      PerimeterVertexInDto(0.0, 0.0),
      PerimeterVertexInDto(120.0, 120.0),
      PerimeterVertexInDto(120.0, 0.0),
      PerimeterVertexInDto(0.0, 120.0),
    )
    assertTrue(PerimeterLoopSolver.solve(bowtie, snapManhattanAngles = false).isFailure)

    // Too few corners (< 3) must fail closed
    assertTrue(
      PerimeterLoopSolver.solve(
        listOf(PerimeterVertexInDto(0.0, 0.0), PerimeterVertexInDto(100.0, 0.0)),
      ).isFailure,
    )
  }

  @Test
  fun jsonAndFirestoreSerialization_preservesPerimeterVerticesLoopClosureAndTapeCalibration() = runTest {
    val corners = listOf(
      PerimeterVertexInDto(0.0, 0.0),
      PerimeterVertexInDto(144.0, 0.0),
      PerimeterVertexInDto(144.0, 120.0),
      PerimeterVertexInDto(0.0, 120.0),
    )
    val vm = WallScanViewModel(apiClient = StubVisionApi())
    vm.setPerimeterInputMode(PerimeterInputMode.GUIDED_AR_PERIMETER)
    corners.forEach { vm.pinPerimeterCornerAt(it) }

    // Simulate camera looking at ceiling (96") above last wall
    val floorY = 0.0
    vm.updateArTelemetry(
      ArTelemetryState(
        isRawDepthSupported = true,
        hasFloorPlane = true,
        floorYWorldMeters = floorY,
        liveCameraPose = poseLookingAt(
          tx = 1.8,
          ty = 1.4,
          tz = 1.5,
          pitchDeg = Math.toDegrees(kotlin.math.atan2(96.0 / ArPerimeterTracker.METERS_TO_INCHES - 1.4, 1.548)),
          yawDeg = 180.0,
        ),
        dfmWarmup = DepthWarmupStatus(coverageRatio = 0.85, validPixelCount = 85, totalRoiPixels = 100, isReady = true),
      ),
    )
    vm.closePerimeterLoop(explicitResightCorner0In = PerimeterVertexInDto(0.8, 0.6))
    assertNotNull(vm.uiState.value.solvedPerimeter)
    assertEquals(1.0, vm.uiState.value.solvedPerimeter!!.rawClosureErrorIn, 0.1)

    vm.calibratePerimeterWithTape(edgeIndex = 0, tapeLengthIn = 144.0)
    assertTrue(vm.uiState.value.solvedPerimeter!!.tapeCalibrated)

    vm.proceedToCapture()
    vm.submitCapturedFrame(
      SynchronizedArCapture(
        frame = CapturedWallFrame(rgbJpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte())),
        intrinsics = CameraIntrinsicsDto(1000.0, 1000.0, 640.0, 360.0, 1280, 720),
        cameraPose = CameraPoseDto(
          position = listOf(0.0, 1.4, 2.0),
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
        depthCoverageRatio = 0.85,
        sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
        deviceModel = "Google Pixel 10a",
      ),
    )
    advanceUntilIdle()
    vm.acceptCurrentWallAndContinue(goToHandoff = true)

    val bundle = vm.uiState.value.buildRoomScanBundle()!!
    assertEquals(4, bundle.perimeterVerticesIn?.size)
    assertEquals(true, bundle.tapeCalibrated)
    assertEquals(1.0, bundle.loopClosureErrorIn!!, 0.1)

    val json = RoomScanJson.compact.encodeToString(RoomScanBundle.serializer(), bundle)
    assertTrue(json.contains("\"perimeterVerticesIn\""))
    assertTrue(json.contains("\"loopClosureErrorIn\""))
    assertTrue(json.contains("\"tapeCalibrated\":true"))
    val decoded = RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), json)
    assertEquals(bundle, decoded)

    val scanDoc = FirestoreHousePayloads.buildScanDoc(
      uid = "uid_owner",
      floorId = "floor-main",
      roomId = "room-main",
      bundle = bundle,
      serverTimestamp = "SERVER_TS",
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_SCAN_KEYS, scanDoc.keys)
    assertEquals(true, scanDoc["tapeCalibrated"])
    assertEquals(1.0, scanDoc["loopClosureErrorIn"] as Double, 0.1)
    @Suppress("UNCHECKED_CAST")
    val bundleMap = scanDoc["bundle"] as Map<String, Any?>
    @Suppress("UNCHECKED_CAST")
    val verts = bundleMap["perimeterVerticesIn"] as List<Map<String, Any?>>
    assertEquals(4, verts.size)
    assertEquals(0.0, verts.minOf { (it["xIn"] as Number).toDouble() }, 1e-6)
    assertEquals(144.0, verts.maxOf { (it["xIn"] as Number).toDouble() }, 0.5)
    assertEquals(0.0, verts.minOf { (it["zIn"] as Number).toDouble() }, 1e-6)
    assertEquals(120.0, verts.maxOf { (it["zIn"] as Number).toDouble() }, 0.5)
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
