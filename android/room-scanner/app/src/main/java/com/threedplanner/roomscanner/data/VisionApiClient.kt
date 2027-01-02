package com.threedplanner.roomscanner.data

import android.content.Context
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HealthResponse
import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.SolvedWallResponseDto
import com.threedplanner.roomscanner.model.SwatchSampleMetadata
import com.threedplanner.roomscanner.model.SwatchSampleResponseDto
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.AppCheckInterceptor
import com.threedplanner.roomscanner.security.AppCheckTokenProvider
import com.threedplanner.roomscanner.security.IdTokenProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Synchronized, EXIF-free in-memory capture frame sent to `/api/vision/v1/solve-wall`.
 * Zero frame bytes are written to disk or logged.
 */
data class CapturedWallFrame(
  val rgbJpegBytes: ByteArray,
  val rawDepth16LeBytes: ByteArray? = null,
  val depthConfidenceBytes: ByteArray? = null,
  val depthWidth: Int? = null,
  val depthHeight: Int? = null,
) {
  override fun equals(other: Any?): Boolean {
    if (this === other) return true
    if (other !is CapturedWallFrame) return false
    return rgbJpegBytes.contentEquals(other.rgbJpegBytes) &&
      rawDepth16LeBytes.contentEquals(other.rawDepth16LeBytes) &&
      depthConfidenceBytes.contentEquals(other.depthConfidenceBytes) &&
      depthWidth == other.depthWidth &&
      depthHeight == other.depthHeight
  }

  override fun hashCode(): Int {
    var result = rgbJpegBytes.contentHashCode()
    result = 31 * result + (rawDepth16LeBytes?.contentHashCode() ?: 0)
    result = 31 * result + (depthConfidenceBytes?.contentHashCode() ?: 0)
    result = 31 * result + (depthWidth ?: 0)
    result = 31 * result + (depthHeight ?: 0)
    return result
  }
}

interface RoomVisionApi {
  suspend fun checkHealth(baseUrl: String): Result<HealthResponse>

  suspend fun solveWall(
    baseUrl: String,
    capture: CapturedWallFrame,
    metadata: WallSolveMetadata,
  ): Result<SolvedWall>

  suspend fun solveWallEnvelope(
    baseUrl: String,
    capture: CapturedWallFrame,
    metadata: WallSolveMetadata,
  ): Result<SolvedWallResponseDto> =
    solveWall(baseUrl, capture, metadata).map { wall ->
      SolvedWallResponseDto(
        sourceMode = metadata.sourceMode,
        deviceModel = metadata.deviceModel,
        roomDimsIn = metadata.roomDimsIn,
        wall = wall,
      )
    }

  suspend fun sampleSurfaceSwatch(
    baseUrl: String,
    rgbJpegBytes: ByteArray,
    metadata: SwatchSampleMetadata,
  ): Result<SwatchSampleResponseDto> =
    Result.failure(UnsupportedOperationException("Swatch sampling not implemented by stub."))

  suspend fun createHandoff(
    baseUrl: String,
    bundle: RoomScanBundle,
  ): Result<HandoffResponse>
}

/**
 * OkHttp3 client communicating with the Rust Cloud Run Vision Solver under `/api/vision/`.
 * Strictly enforces HTTPS for non-loopback hosts and never logs request/response bodies or tokens.
 */
class VisionApiClient(
  tokenProvider: AppCheckTokenProvider,
  idTokenProvider: IdTokenProvider? = null,
  client: OkHttpClient? = null,
) : RoomVisionApi {

  private val httpClient: OkHttpClient = client ?: OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(45, TimeUnit.SECONDS)
    .writeTimeout(30, TimeUnit.SECONDS)
    .retryOnConnectionFailure(true)
    .addInterceptor(AppCheckInterceptor(tokenProvider, idTokenProvider))
    .build()

  override suspend fun checkHealth(baseUrl: String): Result<HealthResponse> =
    withContext(Dispatchers.IO) {
      runCatching {
        val url = validateAndResolveUrl(baseUrl, "/api/vision/healthz")
        val request = Request.Builder().url(url).get().build()
        httpClient.newCall(request).execute().use { response ->
          val body = response.body?.string().orEmpty()
          if (!response.isSuccessful) {
            throw IOException("Health check failed (${response.code}): ${extractErrorSnippet(body)}")
          }
          RoomScanJson.compact.decodeFromString(HealthResponse.serializer(), body)
        }
      }
    }

  override suspend fun solveWall(
    baseUrl: String,
    capture: CapturedWallFrame,
    metadata: WallSolveMetadata,
  ): Result<SolvedWall> =
    solveWallEnvelope(baseUrl, capture, metadata).map { it.wall }

  override suspend fun solveWallEnvelope(
    baseUrl: String,
    capture: CapturedWallFrame,
    metadata: WallSolveMetadata,
  ): Result<SolvedWallResponseDto> =
    withContext(Dispatchers.IO) {
      runCatching {
        require(capture.rgbJpegBytes.isNotEmpty()) { "Captured RGB frame is empty." }
        val url = validateAndResolveUrl(baseUrl, "/api/vision/v1/solve-wall")
        val metadataJson = RoomScanJson.compact.encodeToString(WallSolveMetadata.serializer(), metadata)

        val multipart = MultipartBody.Builder()
          .setType(MultipartBody.FORM)
          .addFormDataPart(
            name = "rgb",
            filename = "wall.jpg",
            body = capture.rgbJpegBytes.toRequestBody(MEDIA_TYPE_JPEG),
          )
          .addFormDataPart(
            name = "metadata",
            filename = "metadata.json",
            body = metadataJson.toRequestBody(MEDIA_TYPE_JSON),
          )

        val rawDepth = capture.rawDepth16LeBytes
        val confidence = capture.depthConfidenceBytes
        if (rawDepth != null && rawDepth.isNotEmpty()) {
          multipart.addFormDataPart(
            name = "rawDepth16",
            filename = "raw_depth.bin",
            body = rawDepth.toRequestBody(MEDIA_TYPE_OCTET_STREAM),
          )
        }
        if (confidence != null && confidence.isNotEmpty()) {
          multipart.addFormDataPart(
            name = "depthConfidence",
            filename = "depth_confidence.bin",
            body = confidence.toRequestBody(MEDIA_TYPE_OCTET_STREAM),
          )
        }

        val request = Request.Builder()
          .url(url)
          .post(multipart.build())
          .build()

        httpClient.newCall(request).execute().use { response ->
          val body = response.body?.string().orEmpty()
          if (!response.isSuccessful) {
            throw IOException("Wall solve failed (${response.code}): ${extractErrorSnippet(body)}")
          }
          RoomScanJson.compact.decodeFromString(SolvedWallResponseDto.serializer(), body)
        }
      }
    }

  override suspend fun sampleSurfaceSwatch(
    baseUrl: String,
    rgbJpegBytes: ByteArray,
    metadata: SwatchSampleMetadata,
  ): Result<SwatchSampleResponseDto> =
    withContext(Dispatchers.IO) {
      runCatching {
        require(rgbJpegBytes.isNotEmpty()) { "Captured RGB frame is empty." }
        val url = validateAndResolveUrl(baseUrl, "/api/vision/v1/sample-swatch")
        val metadataJson = RoomScanJson.compact.encodeToString(SwatchSampleMetadata.serializer(), metadata)
        val multipart = MultipartBody.Builder()
          .setType(MultipartBody.FORM)
          .addFormDataPart(
            name = "rgb",
            filename = "swatch.jpg",
            body = rgbJpegBytes.toRequestBody(MEDIA_TYPE_JPEG),
          )
          .addFormDataPart(
            name = "metadata",
            filename = "metadata.json",
            body = metadataJson.toRequestBody(MEDIA_TYPE_JSON),
          )
          .build()

        val request = Request.Builder()
          .url(url)
          .post(multipart)
          .build()

        httpClient.newCall(request).execute().use { response ->
          val body = response.body?.string().orEmpty()
          if (!response.isSuccessful) {
            throw IOException("Swatch sample failed (${response.code}): ${extractErrorSnippet(body)}")
          }
          RoomScanJson.compact.decodeFromString(SwatchSampleResponseDto.serializer(), body)
        }
      }
    }

  override suspend fun createHandoff(
    baseUrl: String,
    bundle: RoomScanBundle,
  ): Result<HandoffResponse> =
    withContext(Dispatchers.IO) {
      runCatching {
        val url = validateAndResolveUrl(baseUrl, "/api/vision/v1/handoff")
        val payload = RoomScanJson.compact.encodeToString(RoomScanBundle.serializer(), bundle)
        val payloadBytes = payload.toByteArray(Charsets.UTF_8)
        require(payloadBytes.size <= RoomPerimeterLimits.MAX_HANDOFF_BYTES) {
          "Geometry bundle exceeds 64 KB handoff limit."
        }

        val request = Request.Builder()
          .url(url)
          .post(payloadBytes.toRequestBody(MEDIA_TYPE_JSON))
          .build()

        httpClient.newCall(request).execute().use { response ->
          val body = response.body?.string().orEmpty()
          if (!response.isSuccessful) {
            throw IOException("Handoff upload failed (${response.code}): ${extractErrorSnippet(body)}")
          }
          val parsed = RoomScanJson.compact.decodeFromString(HandoffResponse.serializer(), body)
          val normalizedCode = DepthFrameEncoder.normalizeHandoffCode(parsed.code)
            ?: throw IOException("Server returned an invalid handoff code format.")
          parsed.copy(code = normalizedCode)
        }
      }
    }

  companion object {
    private val MEDIA_TYPE_JPEG = "image/jpeg".toMediaType()
    private val MEDIA_TYPE_JSON = "application/json; charset=utf-8".toMediaType()
    private val MEDIA_TYPE_OCTET_STREAM = "application/octet-stream".toMediaType()
    private val LOOPBACK_HOSTS = setOf("127.0.0.1", "localhost", "10.0.2.2")

    /**
     * Enforces HTTPS for all non-loopback endpoints.
     */
    fun validateAndResolveUrl(baseUrl: String, path: String): HttpUrl {
      val trimmed = baseUrl.trim().trimEnd('/')
      val parsed = trimmed.toHttpUrlOrNull()
        ?: throw IllegalArgumentException("Invalid vision solver URL.")
      if (parsed.scheme == "http" && parsed.host !in LOOPBACK_HOSTS) {
        throw SecurityException("Cleartext HTTP is only permitted for local loopback development.")
      }
      if (parsed.scheme != "https" && parsed.scheme != "http") {
        throw IllegalArgumentException("Unsupported URL scheme: ${parsed.scheme}")
      }
      return parsed.newBuilder()
        .encodedPath(path)
        .query(null)
        .fragment(null)
        .build()
    }

    /**
     * Formats the canonical geometry-only RoomScanBundle JSON for sharing or offline import.
     */
    fun exportScanBundleJson(bundle: RoomScanBundle): String =
      RoomScanJson.pretty.encodeToString(RoomScanBundle.serializer(), bundle)

    /**
     * Writes the geometry-only `.json` scan file into private cache dir `scan_exports/`
     * for sharing via `FileProvider` + `Intent.ACTION_SEND`. Zero photos are ever stored.
     */
    fun writeShareableScanFile(context: Context, bundle: RoomScanBundle): File {
      val exportDir = File(context.cacheDir, "scan_exports").apply { mkdirs() }
      val safeScanId = (bundle.scanId ?: "room-scan")
        .replace(Regex("[^A-Za-z0-9_-]"), "")
        .take(40)
        .ifEmpty { "room-scan" }
      val file = File(exportDir, "$safeScanId.json")
      file.writeText(exportScanBundleJson(bundle), Charsets.UTF_8)
      return file
    }

    private fun extractErrorSnippet(body: String): String =
      body.trim().replace(Regex("\\s+"), " ").take(140).ifEmpty { "empty response" }
  }
}
