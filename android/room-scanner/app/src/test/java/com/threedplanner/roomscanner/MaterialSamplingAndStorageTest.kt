package com.threedplanner.roomscanner

import android.content.Context
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.auth.AuthRepository
import com.threedplanner.roomscanner.auth.AuthUserSummary
import com.threedplanner.roomscanner.auth.HouseRole
import com.threedplanner.roomscanner.data.CapturedWallFrame
import com.threedplanner.roomscanner.data.FirestoreHousePayloads
import com.threedplanner.roomscanner.data.FloorSummary
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.HouseSyncRepository
import com.threedplanner.roomscanner.data.RoomSummary
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.data.UploadedScanRecord
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.MaterialCategoryDto
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.SampledMaterialSwatchDto
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.SolvedWallResponseDto
import com.threedplanner.roomscanner.model.SwatchSampleMetadata
import com.threedplanner.roomscanner.model.SwatchSampleResponseDto
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.DebugLoopbackTokenProvider
import com.threedplanner.roomscanner.security.IdTokenProvider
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
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.util.Base64

@OptIn(ExperimentalCoroutinesApi::class)
class MaterialSamplingAndStorageTest {

  private val testDispatcher = StandardTestDispatcher()

  @Before
  fun setUp() {
    Dispatchers.setMain(testDispatcher)
  }

  @After
  fun tearDown() {
    Dispatchers.resetMain()
  }

  private fun validMinimalWebpBytes(payloadExtraBytes: Int = 16): ByteArray {
    val total = 12 + payloadExtraBytes
    val out = ByteArray(total)
    // "RIFF" + 4-byte LE size + "WEBP"
    out[0] = 'R'.code.toByte()
    out[1] = 'I'.code.toByte()
    out[2] = 'F'.code.toByte()
    out[3] = 'F'.code.toByte()
    val chunkSize = total - 8
    out[4] = (chunkSize and 0xFF).toByte()
    out[5] = ((chunkSize ushr 8) and 0xFF).toByte()
    out[6] = 0
    out[7] = 0
    out[8] = 'W'.code.toByte()
    out[9] = 'E'.code.toByte()
    out[10] = 'B'.code.toByte()
    out[11] = 'P'.code.toByte()
    return out
  }

  @Test
  fun webpMagicByteAndSizeEnforcement_acceptsValidWebpAndRejectsTamperedOrOversized() {
    val validWebp = validMinimalWebpBytes(128)
    assertTrue(FirestoreHousePayloads.isValidWebpMagicBytes(validWebp))

    val encoded = Base64.getEncoder().encodeToString(validWebp)
    val decoded = FirestoreHousePayloads.decodeAndValidateSwatchWebp(encoded)
    assertEquals(validWebp.size, decoded.size)

    // Reject PNG/JPEG disguised as WebP
    val fakePng = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0, 0, 0)
    assertFalse(FirestoreHousePayloads.isValidWebpMagicBytes(fakePng))
    var rejectedBadMagic = false
    try {
      FirestoreHousePayloads.decodeAndValidateSwatchWebp(Base64.getEncoder().encodeToString(fakePng))
    } catch (_: SecurityException) {
      rejectedBadMagic = true
    }
    assertTrue("Non-RIFF/WEBP magic bytes must fail closed", rejectedBadMagic)

    // Reject >= 65536 bytes (>= 64 KB storage.rules cap)
    val oversized = validMinimalWebpBytes(65_536)
    assertFalse(FirestoreHousePayloads.isValidWebpMagicBytes(oversized))
    var rejectedOversized = false
    try {
      FirestoreHousePayloads.decodeAndValidateSwatchWebp(Base64.getEncoder().encodeToString(oversized))
    } catch (_: SecurityException) {
      rejectedOversized = true
    }
    assertTrue("WebP >= 64 KB must fail closed", rejectedOversized)
  }

  @Test
  fun materialFirestorePayloadsAndStoragePaths_matchFirestoreRulesIsValidMaterial1To1() {
    val houseId = "house_abc123"
    val path = FirestoreHousePayloads.buildSwatchStoragePath(houseId, "oak_floor-01")
    assertEquals("houses/house_abc123/swatches/oak_floor-01.webp", path)
    assertTrue(FirestoreHousePayloads.isValidSwatchStoragePath(path, houseId))

    // Cross-house traversal & wrong extensions must be rejected
    assertFalse(FirestoreHousePayloads.isValidSwatchStoragePath("houses/other_house/swatches/oak_floor-01.webp", houseId))
    assertFalse(FirestoreHousePayloads.isValidSwatchStoragePath("houses/house_abc123/swatches/oak.png", houseId))
    assertFalse(FirestoreHousePayloads.isValidSwatchStoragePath("houses/house_abc123/swatches/../secret.webp", houseId))

    val swatch = SampledMaterialSwatchDto(
      id = "oak_floor-01",
      name = "Natural White Oak",
      category = MaterialCategoryDto.WOOD,
      targetWallId = WallId.NORTH,
      baseColorHex = "#C49A6C",
      secondaryColorHex = "#9E7447",
      roughness = 0.42,
      metalness = 0.0,
      repeatWidthIn = 24.0,
      repeatHeightIn = 24.0,
      confidence = 0.91,
    )

    val createDoc = FirestoreHousePayloads.buildMaterialDoc(
      houseId = houseId,
      uid = "uid_owner",
      swatch = swatch,
      swatchStoragePath = path,
      serverTimestamp = "SERVER_TS",
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_MATERIAL_KEYS, createDoc.keys)
    assertEquals("Natural White Oak", createDoc["name"])
    assertEquals("wood", createDoc["category"])
    assertEquals("#c49a6c", createDoc["baseColorHex"])
    assertEquals("#9e7447", createDoc["secondaryColorHex"])
    assertEquals(0.42, createDoc["roughness"])
    assertEquals(0.0, createDoc["metalness"])
    assertEquals(24.0, createDoc["repeatWidthIn"])
    assertEquals(24.0, createDoc["repeatHeightIn"])
    assertEquals(path, createDoc["swatchStoragePath"])
    assertEquals("uid_owner", createDoc["updatedByUid"])
    assertEquals("SERVER_TS", createDoc["createdAt"])
    assertEquals("SERVER_TS", createDoc["updatedAt"])

    val updateDoc = FirestoreHousePayloads.buildMaterialUpdateDoc(
      houseId = houseId,
      uid = "uid_editor",
      swatch = swatch,
      swatchStoragePath = path,
      serverTimestamp = "SERVER_TS_2",
    )
    assertEquals(FirestoreHousePayloads.ALLOWED_MATERIAL_UPDATE_KEYS, updateDoc.keys)
    assertFalse("Material update payload must omit immutable createdAt", updateDoc.containsKey("createdAt"))

    // Viewer role is blocked fail-closed
    assertNotNull(FirestoreHousePayloads.writeAccessError(HouseRole.VIEWER, "upload material swatches"))
  }

  @Test
  fun whiteTrimSpotMeter_extracts24x24CenterPatchSrgbMedianFromJpegBytes() {
    // 1. Verify ambient HDR normalization clamping
    val normAmbient = DepthFrameEncoder.normalizeAmbientColorCorrection(1.18f, 1.0f, 0.82f, 6.5f)
    assertEquals(listOf(1.18, 1.0, 0.82, 4.0), normAmbient?.map { kotlin.math.round(it * 100.0) / 100.0 })
    assertNull(DepthFrameEncoder.normalizeAmbientColorCorrection(Float.NaN, 1f, 1f, 1f))

    // 2. 64x64 image: blue outer border (#3060A0), warm-illuminated white trim 24x24 center (#F0E2C8)
    val outer = (0xFF shl 24) or (0x30 shl 16) or (0x60 shl 8) or 0xA0
    val centerTrim = (0xFF shl 24) or (0xF0 shl 16) or (0xE2 shl 8) or 0xC8
    val clippedWhite = (0xFF shl 24) or 0xFFFFFF
    val pixels = IntArray(64 * 64)
    for (y in 0 until 64) {
      for (x in 0 until 64) {
        val inCenter = x in 20 until 44 && y in 20 until 44
        pixels[y * 64 + x] = if (inCenter) centerTrim else outer
      }
    }
    // Inject specular clipped pixels (255,255,255) inside the center patch to verify median robustness
    pixels[32 * 64 + 32] = clippedWhite
    pixels[31 * 64 + 31] = clippedWhite

    val directMedian = DepthFrameEncoder.sampleCenterPatchMedianRgbFromPixels(pixels, 64, 64, 24)
    assertEquals(listOf(0xF0, 0xE2, 0xC8), directMedian)

    // 3. End-to-end JPEG decode via JVM ImageIO reflection (matching Android bootclasspath constraints)
    val bufClass = Class.forName("java.awt.image.BufferedImage")
    val typeIntRgb = bufClass.getField("TYPE_INT_RGB").getInt(null)
    val img = bufClass
      .getConstructor(Int::class.javaPrimitiveType, Int::class.javaPrimitiveType, Int::class.javaPrimitiveType)
      .newInstance(64, 64, typeIntRgb)
    val setRgb = bufClass.getMethod(
      "setRGB",
      Int::class.javaPrimitiveType,
      Int::class.javaPrimitiveType,
      Int::class.javaPrimitiveType,
    )
    for (y in 0 until 64) {
      for (x in 0 until 64) {
        setRgb.invoke(img, x, y, pixels[y * 64 + x] and 0xFFFFFF)
      }
    }

    val jpegOut = ByteArrayOutputStream()
    val renderedImgClass = Class.forName("java.awt.image.RenderedImage")
    val imageIoClass = Class.forName("javax.imageio.ImageIO")
    val writeMethod = imageIoClass.getMethod("write", renderedImgClass, String::class.java, OutputStream::class.java)
    writeMethod.invoke(null, img, "jpg", jpegOut)

    val median = DepthFrameEncoder.sampleWhiteTrimReferenceRgb(jpegOut.toByteArray())
    assertNotNull(median)
    assertEquals(3, median!!.size)
    // JPEG compression is within +/-6 of (240, 226, 200) and completely unaffected by outer blue border
    assertTrue("Expected R near 240, got ${median[0]}", kotlin.math.abs(median[0] - 0xF0) <= 6)
    assertTrue("Expected G near 226, got ${median[1]}", kotlin.math.abs(median[1] - 0xE2) <= 6)
    assertTrue("Expected B near 200, got ${median[2]}", kotlin.math.abs(median[2] - 0xC8) <= 6)
  }

  @Test
  fun sampleSurfaceSwatch_roundTripsViaMockWebServerWithBearerAndPhotometricMetadata() = runTest {
    val server = MockWebServer()
    server.start()
    try {
      val webpBase64 = Base64.getEncoder().encodeToString(validMinimalWebpBytes(64))
      server.enqueue(
        MockResponse()
          .setResponseCode(200)
          .setHeader("Content-Type", "application/json")
          .setBody(
            """
            {
              "swatch": {
                "id": "swatch_sky_01",
                "name": "Sky Blue Paint",
                "category": "wall_paint",
                "baseColorHex": "#a8d5ee",
                "roughness": 0.68,
                "metalness": 0.0,
                "repeatWidthIn": 8.0,
                "repeatHeightIn": 8.0,
                "inlineWebpBase64": "$webpBase64",
                "confidence": 0.93
              },
              "illuminantKelvinEstimate": 3150.0,
              "webpByteLen": 76
            }
            """.trimIndent(),
          ),
      )

      val client = VisionApiClient(
        tokenProvider = DebugLoopbackTokenProvider("app-check-test"),
        idTokenProvider = IdTokenProvider { "bearer-id-test" },
      )
      val response = client.sampleSurfaceSwatch(
        baseUrl = server.url("/").toString(),
        rgbJpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte()),
        metadata = SwatchSampleMetadata(
          category = MaterialCategoryDto.WALL_PAINT,
          label = "North Wall Paint",
          ambientColorCorrectionRgba = listOf(1.12, 1.0, 0.86, 0.95),
          whiteBalanceReferenceRgb = listOf(240, 226, 200),
        ),
      ).getOrThrow()

      assertEquals("swatch_sky_01", response.swatch.id)
      assertEquals("#a8d5ee", response.swatch.baseColorHex)
      assertEquals(3150.0, response.illuminantKelvinEstimate, 1e-4)

      val req = server.takeRequest()
      assertEquals("/api/vision/v1/sample-swatch", req.path)
      assertEquals("Bearer bearer-id-test", req.getHeader("Authorization"))
      val bodyText = req.body.readUtf8()
      assertTrue(bodyText.contains("\"category\":\"wall_paint\""))
      assertTrue(bodyText.contains("\"whiteBalanceReferenceRgb\":[240,226,200]"))
    } finally {
      server.shutdown()
    }
  }

  @Test
  fun viewModel_uploadsApprovedSwatchesToStorageAndStripsInlineBase64FromFirestoreScanDoc() = runTest {
    val webpBase64 = Base64.getEncoder().encodeToString(validMinimalWebpBytes(48))
    val fakeSync = FakeSwatchHouseSyncRepo()
    val vm = WallScanViewModel(
      apiClient = SwatchStubVisionApi(webpBase64),
      authRepository = FakeAuthRepo(),
      houseSyncRepository = fakeSync,
    )
    advanceUntilIdle()

    vm.proceedToCapture()
    vm.updateDfmWarmupForTesting(
      DepthWarmupStatus(coverageRatio = 0.82, validPixelCount = 82, totalRoiPixels = 100, isReady = true),
    )

    val capture = SynchronizedArCapture(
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
      depthCoverageRatio = 0.82,
      sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
      deviceModel = "Google Pixel 10a",
      ambientColorCorrectionRgba = listOf(1.1, 1.0, 0.9, 1.0),
    )

    // Sample a dedicated carpet swatch + a wood swatch, then un-approve the wood swatch
    vm.setActiveSwatchCategory(MaterialCategoryDto.CARPET)
    vm.submitSwatchCapture(capture)
    advanceUntilIdle()
    vm.setActiveSwatchCategory(MaterialCategoryDto.WOOD)
    vm.submitSwatchCapture(capture)
    advanceUntilIdle()
    assertEquals(2, vm.uiState.value.collectedSwatches.size)
    vm.toggleSwatchApproval("swatch_wood")

    // Solve wall (also emits automatic wall_paint swatch) and accept -> Step 4
    vm.submitCapturedFrame(capture)
    advanceUntilIdle()
    assertEquals("#a8d5ee", vm.uiState.value.pendingSolvedWall?.sampledWallColorHex)
    vm.acceptCurrentWallAndContinue(goToHandoff = true)

    // Upload to Cloud House -> uploads ONLY approved swatches (carpet + wall_paint) and strips inlineWebpBase64!
    vm.uploadScanToCloudHouse()
    advanceUntilIdle()

    assertEquals(listOf("swatch_carpet", "swatch_wall_auto"), fakeSync.uploadedSwatchIds)
    val savedBundle = fakeSync.lastScanBundle!!
    assertEquals(2, savedBundle.sampledMaterials?.size)
    for (mat in savedBundle.sampledMaterials!!) {
      assertNull("Firestore /scans bundle must strip inlineWebpBase64", mat.inlineWebpBase64)
      assertEquals("houses/house_1/swatches/${mat.id}.webp", mat.swatchStoragePath)
    }

    val scanDoc = FirestoreHousePayloads.buildScanDoc(
      uid = "uid_1",
      floorId = "floor-main",
      roomId = "room-main",
      bundle = savedBundle,
      serverTimestamp = "TS",
    )
    assertFalse(scanDoc.toString().contains(webpBase64))
  }

  private class FakeAuthRepo : AuthRepository {
    private val _state = MutableStateFlow<AuthUserSummary?>(
      AuthUserSummary("uid_1", "Pete", "p***@gmail.com"),
    )
    override val authState: StateFlow<AuthUserSummary?> = _state.asStateFlow()
    override suspend fun signInWithGoogle(activityContext: Context): Result<AuthUserSummary> =
      Result.success(_state.value!!)
    override suspend fun getIdToken(forceRefresh: Boolean): String = "id-token"
    override suspend fun signOut() {
      _state.value = null
    }
  }

  private class FakeSwatchHouseSyncRepo : HouseSyncRepository {
    val uploadedSwatchIds = mutableListOf<String>()
    var lastScanBundle: RoomScanBundle? = null

    override suspend fun listUserHouses(uid: String): Result<List<HouseSummary>> =
      Result.success(listOf(HouseSummary("house_1", "My House", HouseRole.OWNER)))

    override suspend fun listFloors(houseId: String): Result<List<FloorSummary>> =
      Result.success(listOf(FloorSummary("floor-main", "Main Floor", 1, 96.0)))

    override suspend fun listRooms(houseId: String): Result<List<RoomSummary>> =
      Result.success(listOf(RoomSummary("room-main", "floor-main", "Main Room", "bedroom", 120.0, 144.0, 96.0, 60.0)))

    override suspend fun createFloor(
      houseId: String,
      role: HouseRole,
      name: String,
      levelIndex: Int,
      defaultCeilingHeightIn: Double,
    ): Result<FloorSummary> = Result.failure(UnsupportedOperationException())

    override suspend fun createRoom(
      houseId: String,
      role: HouseRole,
      uid: String,
      floorId: String,
      name: String,
      roomType: String,
      dims: RoomDimsIn,
    ): Result<RoomSummary> = Result.failure(UnsupportedOperationException())

    override suspend fun createDefaultHouse(
      uid: String,
      displayName: String,
      houseName: String,
      defaultCeilingHeightIn: Double,
    ): Result<HouseSummary> = Result.failure(UnsupportedOperationException())

    override suspend fun uploadMaterialSwatch(
      houseId: String,
      role: HouseRole,
      uid: String,
      swatch: SampledMaterialSwatchDto,
    ): Result<SampledMaterialSwatchDto> {
      FirestoreHousePayloads.writeAccessError(role, "upload")?.let { return Result.failure(it) }
      FirestoreHousePayloads.decodeAndValidateSwatchWebp(swatch.inlineWebpBase64)
      val path = FirestoreHousePayloads.buildSwatchStoragePath(houseId, swatch.id)
      uploadedSwatchIds += swatch.id
      return Result.success(swatch.copy(swatchStoragePath = path, inlineWebpBase64 = null))
    }

    override suspend fun uploadScanBundle(
      uid: String,
      house: HouseSummary,
      floorId: String,
      roomId: String,
      bundle: RoomScanBundle,
      tapeCalibrated: Boolean,
    ): Result<UploadedScanRecord> {
      lastScanBundle = bundle
      return Result.success(UploadedScanRecord(house.houseId, floorId, roomId, bundle.scanId ?: "scan_1"))
    }
  }

  private class SwatchStubVisionApi(private val webpBase64: String) : RoomVisionApi {
    override suspend fun checkHealth(baseUrl: String): Result<HealthResponse> =
      Result.success(HealthResponse(status = "ok"))

    override suspend fun solveWall(
      baseUrl: String,
      capture: CapturedWallFrame,
      metadata: WallSolveMetadata,
    ): Result<SolvedWall> = solveWallEnvelope(baseUrl, capture, metadata).map { it.wall }

    override suspend fun solveWallEnvelope(
      baseUrl: String,
      capture: CapturedWallFrame,
      metadata: WallSolveMetadata,
    ): Result<SolvedWallResponseDto> = Result.success(
      SolvedWallResponseDto(
        roomDimsIn = metadata.roomDimsIn,
        wall = SolvedWall(
          wallId = metadata.wallId,
          wallWidthIn = metadata.wallWidthIn,
          wallHeightIn = metadata.wallHeightIn,
          scalePxPerIn = 10.0,
          reprojectionErrorPx = 0.3,
          features = emptyList(),
          sampledWallColorHex = "#a8d5ee",
          sampledTrimColorHex = "#f4f1ea",
          estimatedRoughness = 0.65,
          colorConfidence = 0.92,
        ),
        sampledMaterials = listOf(
          SampledMaterialSwatchDto(
            id = "swatch_wall_auto",
            name = "North Sky Blue Paint",
            category = MaterialCategoryDto.WALL_PAINT,
            targetWallId = metadata.wallId,
            baseColorHex = "#a8d5ee",
            roughness = 0.65,
            repeatWidthIn = 8.0,
            repeatHeightIn = 8.0,
            inlineWebpBase64 = webpBase64,
            confidence = 0.92,
          ),
        ),
      ),
    )

    override suspend fun sampleSurfaceSwatch(
      baseUrl: String,
      rgbJpegBytes: ByteArray,
      metadata: SwatchSampleMetadata,
    ): Result<SwatchSampleResponseDto> = Result.success(
      SwatchSampleResponseDto(
        swatch = SampledMaterialSwatchDto(
          id = "swatch_${metadata.category.wireValue}",
          name = metadata.label ?: metadata.category.displayName,
          category = metadata.category,
          baseColorHex = "#b89f82",
          roughness = 0.82,
          repeatWidthIn = 8.0,
          repeatHeightIn = 8.0,
          inlineWebpBase64 = webpBase64,
          confidence = 0.9,
        ),
        illuminantKelvinEstimate = 4200.0,
        webpByteLen = 60,
      ),
    )

    override suspend fun createHandoff(baseUrl: String, bundle: RoomScanBundle): Result<HandoffResponse> =
      Result.success(HandoffResponse(code = "A7K9M2", ttlSeconds = 900))
  }
}
