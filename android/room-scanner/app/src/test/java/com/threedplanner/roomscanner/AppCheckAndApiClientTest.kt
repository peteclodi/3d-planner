package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedFeature
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.AppCheckInterceptor
import com.threedplanner.roomscanner.security.AppCheckTokenProvider
import com.threedplanner.roomscanner.security.DebugLoopbackTokenProvider
import com.threedplanner.roomscanner.security.IdTokenProvider
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class AppCheckAndApiClientTest {

  private lateinit var server: MockWebServer

  @Before
  fun setUp() {
    server = MockWebServer()
    server.start()
  }

  @After
  fun tearDown() {
    server.shutdown()
  }

  @Test
  fun solveWall_attachesAppCheckHeaderAndMultipartFields() = runTest {
    server.enqueue(
      MockResponse()
        .setResponseCode(200)
        .setHeader("Content-Type", "application/json")
        .setBody(
          """
          {
            "schemaVersion": 1,
            "scanId": "scan_test_0001",
            "createdAt": "2027-01-01T20:00:00Z",
            "sourceMode": "arcore_depth_fused",
            "deviceModel": "Google Pixel 10a",
            "roomDimsIn": {"width": 120.0, "length": 144.0, "ceilingH": 96.0},
            "wall": {
              "wallId": "north",
              "wallWidthIn": 144.0,
              "wallHeightIn": 96.0,
              "scalePxPerIn": 10.0,
              "reprojectionErrorPx": 0.35,
              "depthCoverageRatio": 0.81,
              "detectorUsed": "edge_depth",
              "baseboard": {"heightIn": 4.25, "confidence": 0.9},
              "features": []
            },
            "handoffCode": "AB3K7M",
            "handoffExpiresAt": "2027-01-01T20:15:00Z"
          }
          """.trimIndent(),
        ),
    )

    val client = VisionApiClient(tokenProvider = DebugLoopbackTokenProvider("test-jwt-token-123"))
    val baseUrl = server.url("/").toString()
    val result = client.solveWall(
      baseUrl = baseUrl,
      capture = CapturedWallFrame(
        rgbJpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte()),
        rawDepth16LeBytes = byteArrayOf(0x01, 0x05, 0x02, 0x05),
        depthConfidenceBytes = byteArrayOf(0xC0.toByte(), 0xFF.toByte()),
        depthWidth = 2,
        depthHeight = 1,
      ),
      metadata = WallSolveMetadata(
        wallId = WallId.NORTH,
        wallWidthIn = 144.0,
        wallHeightIn = 96.0,
        roomDimsIn = RoomDimsIn(120.0, 144.0, 96.0),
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
          Point2DDto(1000.0, 10.0),
          Point2DDto(1000.0, 700.0),
          Point2DDto(10.0, 700.0),
        ),
      ),
    )

    assertTrue(result.isSuccess)
    assertEquals(WallId.NORTH, result.getOrThrow().wallId)

    val recorded = server.takeRequest()
    assertEquals("/api/vision/v1/solve-wall", recorded.path)
    assertEquals("test-jwt-token-123", recorded.getHeader(AppCheckInterceptor.HEADER_NAME))
    val body = recorded.body.readUtf8()
    assertTrue(body.contains("name=\"rgb\""))
    assertTrue(body.contains("name=\"rawDepth16\""))
    assertTrue(body.contains("name=\"depthConfidence\""))
    assertTrue(body.contains("name=\"metadata\""))
    assertTrue(body.contains("\"rotationQuaternion\""))
    assertTrue(body.contains("\"gravityInCamera\""))
  }

  @Test
  fun createHandoff_omitsBlankTokenAndValidatesCode() = runTest {
    server.enqueue(
      MockResponse()
        .setResponseCode(200)
        .setBody("""{"code":"k7m-9p2","ttlSeconds":900}"""),
    )

    val client = VisionApiClient(tokenProvider = DebugLoopbackTokenProvider("   "))
    val bundle = RoomScanBundle(
      sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
      roomDimsIn = RoomDimsIn(120.0, 144.0, 96.0),
      walls = listOf(
        SolvedWall(
          wallId = WallId.WEST,
          wallWidthIn = 120.0,
          wallHeightIn = 96.0,
          scalePxPerIn = 10.0,
          reprojectionErrorPx = 0.25,
          features = listOf(
            SolvedFeature("w1", ScanFeatureKind.WINDOW, offsetIn = 20.0, widthIn = 36.0, heightIn = 48.0, bottomIn = 30.0, confidence = 0.9),
          ),
        ),
      ),
    )

    val response = client.createHandoff(server.url("/").toString(), bundle).getOrThrow()
    assertEquals("K7M9P2", response.code)

    val recorded = server.takeRequest()
    assertEquals("/api/vision/v1/handoff", recorded.path)
    assertNull(recorded.getHeader(AppCheckInterceptor.HEADER_NAME))
    val body = recorded.body.readUtf8()
    assertTrue(body.contains("\"schemaVersion\":1"))
    assertTrue(body.contains("\"wallId\":\"west\""))
  }

  @Test
  fun validateAndResolveUrl_rejectsCleartextForRemoteHost() {
    var threw = false
    try {
      VisionApiClient.validateAndResolveUrl("http://three-d-planner-c9d93.web.app", "/api/vision/healthz")
    } catch (_: SecurityException) {
      threw = true
    }
    assertTrue("Remote HTTP URLs must be rejected", threw)

    val loopback = VisionApiClient.validateAndResolveUrl("http://127.0.0.1:5001", "/api/vision/healthz")
    assertEquals("http://127.0.0.1:5001/api/vision/healthz", loopback.toString())
  }

  @Test
  fun bearerIdToken_attachesAlongsideAppCheckAndSurvivesPlayIntegrityFailureOnSideload() = runTest {
    server.enqueue(
      MockResponse()
        .setResponseCode(200)
        .setHeader("Content-Type", "application/json")
        .setBody("""{"status":"ok","version":"2.0.0","geminiEnabled":true}"""),
    )
    server.enqueue(
      MockResponse()
        .setResponseCode(200)
        .setHeader("Content-Type", "application/json")
        .setBody("""{"status":"ok","version":"2.0.0","geminiEnabled":true}"""),
    )

    // Case 1: Both Bearer ID token and App Check token present
    val dualClient = VisionApiClient(
      tokenProvider = DebugLoopbackTokenProvider("app-check-jwt"),
      idTokenProvider = IdTokenProvider { "firebase-id-jwt-rs256" },
    )
    val health1 = dualClient.checkHealth(server.url("/").toString()).getOrThrow()
    assertEquals("ok", health1.status)
    val req1 = server.takeRequest()
    assertEquals("Bearer firebase-id-jwt-rs256", req1.getHeader(AppCheckInterceptor.AUTHORIZATION_HEADER))
    assertEquals("app-check-jwt", req1.getHeader(AppCheckInterceptor.HEADER_NAME))

    // Case 2: Play Integrity fails (throws) on a sideloaded device, but valid Firebase ID token is present
    val failingAppCheck = object : AppCheckTokenProvider {
      override val providerName: String = "failing_play_integrity"
      override suspend fun getToken(forceRefresh: Boolean): String? {
        throw IllegalStateException("Play Integrity unavailable on sideloaded APK")
      }
    }
    val sideloadClient = VisionApiClient(
      tokenProvider = failingAppCheck,
      idTokenProvider = IdTokenProvider { "firebase-id-jwt-sideload" },
    )
    val health2 = sideloadClient.checkHealth(server.url("/").toString()).getOrThrow()
    assertEquals("ok", health2.status)
    val req2 = server.takeRequest()
    assertEquals("Bearer firebase-id-jwt-sideload", req2.getHeader(AppCheckInterceptor.AUTHORIZATION_HEADER))
    assertNull(req2.getHeader(AppCheckInterceptor.HEADER_NAME))
  }
}
