package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.ReleaseArtifactDto
import com.threedplanner.roomscanner.data.ReleaseManifestDto
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.model.HingeSide
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedWallResponseDto
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.DebugLoopbackTokenProvider
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.sqrt

class GoldenContractFixturesTest {

  private fun loadSchemaFixture(fileName: String): String {
    val startDir = File(System.getProperty("user.dir") ?: ".").canonicalFile
    var cursor: File? = startDir
    repeat(8) {
      val dir = cursor ?: return@repeat
      val candidate = File(dir, "docs/schemas/fixtures/$fileName")
      if (candidate.isFile) {
        return candidate.readText(Charsets.UTF_8)
      }
      cursor = dir.parentFile
    }
    throw IllegalStateException(
      "Unable to locate docs/schemas/fixtures/$fileName starting from user.dir=${startDir.path}",
    )
  }

  @Test
  fun wallSolveMetadataV1Fixture_deserializesAndRoundTripsWithExactWireFields() {
    val rawJson = loadSchemaFixture("wall-solve-metadata-v1.json")
    val meta = RoomScanJson.compact.decodeFromString(WallSolveMetadata.serializer(), rawJson)

    assertEquals(WallId.NORTH, meta.wallId)
    assertEquals(144.0, meta.wallWidthIn, 1e-6)
    assertEquals(96.0, meta.wallHeightIn, 1e-6)
    assertEquals(RoomDimsIn(width = 120.0, length = 144.0, ceilingH = 96.0, kneeWallH = 60.0), meta.roomDimsIn)
    assertTrue(
      DepthFrameEncoder.validatePerimeter(
        meta.roomDimsIn.width,
        meta.roomDimsIn.length,
        meta.roomDimsIn.ceilingH,
        meta.roomDimsIn.kneeWallH,
      ).isEmpty(),
    )

    assertEquals(1120.5, meta.intrinsics.fx, 1e-6)
    assertEquals(1121.0, meta.intrinsics.fy, 1e-6)
    assertEquals(720.0, meta.intrinsics.cx, 1e-6)
    assertEquals(960.0, meta.intrinsics.cy, 1e-6)
    assertEquals(1440, meta.intrinsics.imageWidth)
    assertEquals(1920, meta.intrinsics.imageHeight)

    assertEquals(listOf(0.12, 1.42, -2.35), meta.cameraPose.position)
    assertEquals(listOf(0.01, -0.02, 0.005, 0.9997), meta.cameraPose.rotationQuaternion)
    assertEquals(listOf(-0.01, -0.9995, -0.02), meta.cameraPose.gravityInCamera)
    assertEquals(1.15, meta.cameraPose.pitchDeg!!, 1e-6)
    assertEquals(-0.57, meta.cameraPose.rollDeg!!, 1e-6)

    assertEquals(4, meta.wallCornerPixels.size)
    assertEquals(180.0, meta.wallCornerPixels[0].x, 1e-6)
    assertEquals(240.0, meta.wallCornerPixels[0].y, 1e-6)
    assertEquals(160.0, meta.wallCornerPixels[3].x, 1e-6)
    assertEquals(1690.0, meta.wallCornerPixels[3].y, 1e-6)

    assertEquals(1, meta.roughHints.size)
    val hint = meta.roughHints.single()
    assertEquals(ScanFeatureKind.DOOR, hint.kind)
    assertEquals("Entry Door", hint.label)
    assertEquals(0.72, hint.x, 1e-6)
    assertEquals(0.58, hint.y, 1e-6)

    assertTrue(meta.allowGemini)
    assertEquals(ScanSourceMode.ARCORE_DEPTH_FUSED, meta.sourceMode)
    assertEquals("Google Pixel 10a", meta.deviceModel)
    assertEquals(0.82, meta.depthCoverageRatio!!, 1e-6)
    assertEquals(160, meta.depthWidth)
    assertEquals(120, meta.depthHeight)

    val reEncoded = RoomScanJson.compact.encodeToString(WallSolveMetadata.serializer(), meta)
    val poseJson = RoomScanJson.compact.parseToJsonElement(reEncoded).jsonObject["cameraPose"]!!.jsonObject
    assertTrue(poseJson.containsKey("position"))
    assertTrue(poseJson.containsKey("rotationQuaternion"))
    assertTrue(poseJson.containsKey("gravityInCamera"))
    assertFalse(poseJson.containsKey("tx"))
    assertFalse(poseJson.containsKey("qx"))

    val roundTrip = RoomScanJson.compact.decodeFromString(WallSolveMetadata.serializer(), reEncoded)
    assertEquals(meta, roundTrip)
  }

  @Test
  fun solvedWallResponseV1Fixture_deserializesEnvelopeAndDecodesViaVisionApiClient() = runTest {
    val rawJson = loadSchemaFixture("solved-wall-response-v1.json")
    val metaJson = loadSchemaFixture("wall-solve-metadata-v1.json")
    val metadata = RoomScanJson.compact.decodeFromString(WallSolveMetadata.serializer(), metaJson)

    val dto = RoomScanJson.compact.decodeFromString(SolvedWallResponseDto.serializer(), rawJson)
    assertEquals(1, dto.schemaVersion)
    assertEquals("scan_fixture_0001", dto.scanId)
    assertEquals("2027-01-01T20:00:00Z", dto.createdAt)
    assertEquals(ScanSourceMode.ARCORE_DEPTH_FUSED, dto.sourceMode)
    assertEquals("Google Pixel 10a", dto.deviceModel)
    assertEquals(RoomDimsIn(120.0, 144.0, 96.0, 60.0), dto.roomDimsIn)
    assertEquals("AB3K7M", dto.handoffCode)
    assertEquals("AB3K7M", DepthFrameEncoder.normalizeHandoffCode(dto.handoffCode))
    assertEquals("2027-01-01T20:15:00Z", dto.handoffExpiresAt)

    val wall = dto.wall
    assertEquals(WallId.NORTH, wall.wallId)
    assertEquals(144.0, wall.wallWidthIn, 1e-6)
    assertEquals(96.0, wall.wallHeightIn, 1e-6)
    assertEquals(10.0, wall.scalePxPerIn, 1e-6)
    assertEquals(0.42, wall.reprojectionErrorPx, 1e-6)
    assertEquals(0.85, wall.depthCoverageRatio!!, 1e-6)
    assertEquals("edge_depth_v1", wall.detectorUsed)
    assertNotNull(wall.baseboard)
    assertEquals(4.2, wall.baseboard!!.heightIn, 1e-6)
    assertEquals(0.6, wall.baseboard!!.protrusionIn!!, 1e-6)
    assertEquals(0.92, wall.baseboard!!.confidence, 1e-6)

    val door = wall.features.single()
    assertEquals("door-1", door.id)
    assertEquals(ScanFeatureKind.DOOR, door.kind)
    assertEquals("Entry Door", door.label)
    assertEquals(8.0, door.offsetIn, 1e-6)
    assertEquals(30.0, door.widthIn, 1e-6)
    assertEquals(80.0, door.heightIn, 1e-6)
    assertEquals(0.0, door.bottomIn, 1e-6)
    assertEquals(-2.1, door.depthDeltaIn!!, 1e-6)
    assertEquals(2.5, door.trimWidthIn!!, 1e-6)
    assertEquals(HingeSide.RIGHT, door.hingeSide)
    assertEquals(0.94, door.confidence, 1e-6)
    assertEquals(emptyList<String>(), wall.warnings)

    val server = MockWebServer()
    server.start()
    try {
      server.enqueue(
        MockResponse()
          .setResponseCode(200)
          .setHeader("Content-Type", "application/json")
          .setBody(rawJson),
      )
      val client = VisionApiClient(tokenProvider = DebugLoopbackTokenProvider("golden-token"))
      val solved = client.solveWall(
        baseUrl = server.url("/").toString(),
        capture = CapturedWallFrame(rgbJpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte())),
        metadata = metadata,
      ).getOrThrow()
      assertEquals(wall, solved)
    } finally {
      server.shutdown()
    }
  }

  @Test
  fun roomScanBundleV1Fixture_deserializesBothWallsAndAllFourFeatures() {
    val rawJson = loadSchemaFixture("room-scan-bundle-v1.json")
    val bundle = RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), rawJson)

    assertEquals(1, bundle.schemaVersion)
    assertEquals("scan_fixture_bundle_01", bundle.scanId)
    assertEquals("2027-01-01T20:00:00Z", bundle.createdAt)
    assertEquals(ScanSourceMode.ARCORE_DEPTH_FUSED, bundle.sourceMode)
    assertEquals("Google Pixel 7 Pro", bundle.deviceModel)
    assertEquals(RoomDimsIn(108.0, 168.0, 96.0, 60.0), bundle.roomDimsIn)
    assertEquals(2, bundle.walls.size)

    val north = bundle.walls[0]
    assertEquals(WallId.NORTH, north.wallId)
    assertEquals(168.0, north.wallWidthIn, 1e-6)
    assertEquals(96.0, north.wallHeightIn, 1e-6)
    assertEquals(3.5, north.baseboard!!.heightIn, 1e-6)
    assertEquals(1, north.features.size)
    assertEquals("entry-door-1", north.features[0].id)
    assertEquals(ScanFeatureKind.DOOR, north.features[0].kind)
    assertEquals(30.0, north.features[0].widthIn, 1e-6)
    assertEquals(HingeSide.RIGHT, north.features[0].hingeSide)

    val south = bundle.walls[1]
    assertEquals(WallId.SOUTH, south.wallId)
    assertEquals(168.0, south.wallWidthIn, 1e-6)
    assertEquals(60.0, south.wallHeightIn, 1e-6)
    assertNull(south.baseboard)
    assertEquals(3, south.features.size)

    val gb = south.features[0]
    assertEquals("gb-1", gb.id)
    assertEquals(ScanFeatureKind.GLASS_BLOCK_WINDOW, gb.kind)
    assertEquals(2, gb.gridCols)
    assertEquals(4, gb.gridRows)
    assertEquals(-3.5, gb.depthDeltaIn!!, 1e-6)

    val closet = south.features[1]
    assertEquals("closet-1", closet.id)
    assertEquals(ScanFeatureKind.CLOSET_DOOR, closet.kind)
    assertEquals(30.0, closet.widthIn, 1e-6)
    assertEquals(56.0, closet.heightIn, 1e-6)
    assertEquals(HingeSide.LEFT, closet.hingeSide)

    val bookcase = south.features[2]
    assertEquals("bookcase-1", bookcase.id)
    assertEquals(ScanFeatureKind.BOOKCASE, bookcase.kind)
    assertEquals(48.0, bookcase.widthIn, 1e-6)
    assertEquals(48.0, bookcase.heightIn, 1e-6)
    assertEquals(8.0, bookcase.bottomIn, 1e-6)
    assertEquals(-10.0, bookcase.depthDeltaIn!!, 1e-6)

    val reEncoded = RoomScanJson.compact.encodeToString(RoomScanBundle.serializer(), bundle)
    val roundTrip = RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), reEncoded)
    assertEquals(bundle, roundTrip)
  }

  @Test
  fun roomScanBundleV2LShapeFixture_deserializesSixCornerPerimeterAndCalibration() {
    val rawJson = loadSchemaFixture("room-scan-bundle-v2-lshape.json")
    val bundle = RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), rawJson)

    assertEquals(2, bundle.schemaVersion)
    assertEquals("scan_fixture_lshape_v2_01", bundle.scanId)
    assertEquals(1.2, bundle.loopClosureErrorIn!!, 1e-6)
    assertEquals(true, bundle.tapeCalibrated)
    assertEquals(6, bundle.perimeterVerticesIn?.size)
    assertEquals(0.0, bundle.perimeterVerticesIn!![0].xIn, 1e-6)
    assertEquals(144.0, bundle.perimeterVerticesIn!![1].xIn, 1e-6)
    assertEquals(108.0, bundle.perimeterVerticesIn!![2].zIn, 1e-6)
    assertEquals(96.0, bundle.perimeterVerticesIn!![3].xIn, 1e-6)
    assertEquals(168.0, bundle.perimeterVerticesIn!![4].zIn, 1e-6)
    assertEquals(2, bundle.walls.size)
    assertEquals(WallId.NORTH, bundle.walls[0].wallId)
    assertEquals(WallId.WEST, bundle.walls[1].wallId)

    val reEncoded = RoomScanJson.compact.encodeToString(RoomScanBundle.serializer(), bundle)
    assertEquals(bundle, RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), reEncoded))
  }

  @Test
  fun computeGravityInCamera_preservesUnitNormInvarianceAndSafeFallbacks() {
    // Identity quaternion -> [0.0, -1.0, 0.0]
    assertEquals(listOf(0.0, -1.0, 0.0), DepthFrameEncoder.computeGravityInCamera(0f, 0f, 0f, 1f))

    // Non-unit scaled identity & zero-norm degenerate input
    assertEquals(listOf(0.0, -1.0, 0.0), DepthFrameEncoder.computeGravityInCamera(0f, 0f, 0f, 3.5f))
    assertEquals(listOf(0.0, -1.0, 0.0), DepthFrameEncoder.computeGravityInCamera(0f, 0f, 0f, 0f))

    // Pure yaw around world +Y leaves gravity (0, -1, 0) unchanged in camera frame
    val yawGravity = DepthFrameEncoder.computeGravityInCamera(0f, 0.6f, 0f, 0.8f)
    assertEquals(0.0, yawGravity[0], 1e-9)
    assertEquals(-1.0, yawGravity[1], 1e-9)
    assertEquals(0.0, yawGravity[2], 1e-9)

    // Arbitrary 3D orientation preserves unit norm ||g_cam|| == 1
    val g = DepthFrameEncoder.computeGravityInCamera(0.15f, -0.28f, 0.09f, 0.94f)
    assertEquals(3, g.size)
    val norm = sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2])
    assertEquals(1.0, norm, 1e-9)
  }

  @Test
  fun releaseManifestDto_roundTripsForUpdateDeserializerSafety() {
    val manifest = ReleaseManifestDto(
      schemaVersion = 1,
      appVersion = "1.0.2",
      commitSha = "abcdef1234567890",
      shortSha = "abcdef1",
      builtAt = "2027-01-01T20:00:00Z",
      artifacts = listOf(
        ReleaseArtifactDto(
          id = "android-apk",
          platform = "android",
          format = "apk",
          label = "Android ARCore APK",
          filename = "room-scanner-release.apk",
          url = "https://three-d-planner-c9d93.web.app/downloads/room-scanner-release.apk",
          arch = "arm64-v8a",
          contentType = "application/vnd.android.package-archive",
          sizeBytes = 12_345_678L,
          sha256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          recommended = true,
        ),
      ),
    )
    val jsonText = RoomScanJson.compact.encodeToString(ReleaseManifestDto.serializer(), manifest)
    val parsed = RoomScanJson.compact.decodeFromString(ReleaseManifestDto.serializer(), jsonText)
    assertEquals(manifest, parsed)
  }
}
