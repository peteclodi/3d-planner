package com.threedplanner.roomscanner.security

import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import com.threedplanner.roomscanner.model.WallId
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Validated, sanitized incoming scan request launched from the Web 3D Planner
 * via `threedplanner://scan?...` or `https://three-d-planner-c9d93.web.app/app/scan?...`.
 */
data class IncomingScanDeepLink(
  val houseId: String? = null,
  val floorId: String? = null,
  val roomId: String? = null,
  val roomName: String? = null,
  val wallId: WallId? = null,
  val widthIn: Double? = null,
  val lengthIn: Double? = null,
  val ceilingHIn: Double? = null,
  val kneeWallHIn: Double? = null,
  val clearKneeWall: Boolean = false,
  val returnOrigin: String = DeepLinkContract.DEFAULT_RETURN_ORIGIN,
) {
  val displayRoomName: String
    get() = roomName ?: roomId ?: "Bedroom"
}

/**
 * Pure-JVM deep-link parsing, sanitization, open-redirect allow-listing (CWE-601),
 * return URL construction, and architectural feet-and-inches formatting.
 */
object DeepLinkContract {
  const val CUSTOM_SCHEME: String = "threedplanner"
  const val CUSTOM_HOST: String = "scan"
  const val APP_LINK_PATH_PREFIX: String = "/app/scan"
  const val DEFAULT_RETURN_ORIGIN: String = "https://three-d-planner-c9d93.web.app"

  private const val MAX_URI_LENGTH: Int = 2048
  private const val MAX_ID_LENGTH: Int = 64
  private const val MAX_LABEL_LENGTH: Int = 64

  val ALLOWED_HTTPS_RETURN_HOSTS: Set<String> = setOf(
    "three-d-planner-c9d93.web.app",
    "three-d-planner-c9d93.firebaseapp.com",
  )

  val LOOPBACK_RETURN_HOSTS: Set<String> = setOf(
    "127.0.0.1",
    "localhost",
  )

  /**
   * Parses and validates an incoming `threedplanner://scan?...` or
   * `https://three-d-planner-c9d93.web.app/app/scan?...` URI string.
   * Returns `null` if the URI is missing, malformed, oversized, or targets another route.
   */
  fun parseIncomingDeepLink(
    rawUri: String?,
    fallbackReturnOrigin: String = DEFAULT_RETURN_ORIGIN,
  ): IncomingScanDeepLink? {
    val trimmed = rawUri?.trim() ?: return null
    if (trimmed.isEmpty() || trimmed.length > MAX_URI_LENGTH) return null

    // Strip any fragment and split off rawQuery before RFC-2396 URI authority/path validation
    // so lenient android.net.Uri / WHATWG query strings are parsed and sanitized rather than dropped.
    val withoutFragment = trimmed.substringBefore('#')
    val qIdx = withoutFragment.indexOf('?')
    val basePart = if (qIdx >= 0) withoutFragment.substring(0, qIdx) else withoutFragment
    val rawQuery = if (qIdx >= 0) withoutFragment.substring(qIdx + 1) else null

    val uri = try {
      URI(basePart)
    } catch (_: Exception) {
      return null
    }

    if (uri.rawUserInfo != null) return null

    val scheme = uri.scheme?.lowercase(Locale.US) ?: return null
    val host = uri.host?.lowercase(Locale.US) ?: return null
    val path = uri.path.orEmpty()

    val isCustomScan = scheme == CUSTOM_SCHEME &&
      host == CUSTOM_HOST &&
      (path.isEmpty() || path == "/")

    val isVerifiedAppLink = scheme == "https" &&
      host in ALLOWED_HTTPS_RETURN_HOSTS &&
      (uri.port == -1 || uri.port == 443) &&
      (path == APP_LINK_PATH_PREFIX || path.startsWith("$APP_LINK_PATH_PREFIX/"))

    if (!isCustomScan && !isVerifiedAppLink) {
      return null
    }

    val params = parseQueryParameters(rawQuery)

    val houseId = sanitizeIdentifier(params["houseId"])
    val floorId = sanitizeIdentifier(params["floorId"])
    val roomId = sanitizeIdentifier(params["roomId"])
    val roomName = sanitizeLabel(params["roomName"])
    val wallId = parseWallId(params["wallId"])

    val widthIn = parseBoundedDimension(
      raw = params["widthIn"],
      min = RoomPerimeterLimits.WIDTH_MIN_IN,
      max = RoomPerimeterLimits.WIDTH_MAX_IN,
    )
    val lengthIn = parseBoundedDimension(
      raw = params["lengthIn"],
      min = RoomPerimeterLimits.LENGTH_MIN_IN,
      max = RoomPerimeterLimits.LENGTH_MAX_IN,
    )
    val ceilingHIn = parseBoundedDimension(
      raw = params["ceilingHIn"],
      min = RoomPerimeterLimits.CEILING_MIN_IN,
      max = RoomPerimeterLimits.CEILING_MAX_IN,
    )

    val rawKnee = params["kneeWallHIn"]?.trim()
    val clearKneeWall = rawKnee != null && (
      rawKnee.equals("none", ignoreCase = true) ||
        rawKnee.equals("null", ignoreCase = true) ||
        rawKnee.toDoubleOrNull() == 0.0
      )

    val maxKnee = ceilingHIn ?: RoomPerimeterLimits.KNEE_WALL_MAX_IN
    val kneeWallHIn = if (clearKneeWall) {
      null
    } else {
      parseBoundedDimension(
        raw = rawKnee,
        min = RoomPerimeterLimits.KNEE_WALL_MIN_IN,
        max = minOf(RoomPerimeterLimits.KNEE_WALL_MAX_IN, maxKnee),
      )
    }

    val validatedOrigin = validateReturnOrigin(
      rawOrigin = params["returnOrigin"],
      fallbackOrigin = fallbackReturnOrigin,
    )

    return IncomingScanDeepLink(
      houseId = houseId,
      floorId = floorId,
      roomId = roomId,
      roomName = roomName,
      wallId = wallId,
      widthIn = widthIn,
      lengthIn = lengthIn,
      ceilingHIn = ceilingHIn,
      kneeWallHIn = kneeWallHIn,
      clearKneeWall = clearKneeWall,
      returnOrigin = validatedOrigin,
    )
  }

  /**
   * Strictly validates `returnOrigin` against the production HTTPS allow-list and local loopback
   * (`127.0.0.1` / `localhost`) to prevent CWE-601 open-redirect attacks.
   * Reconstructs the origin purely from validated `(scheme, host, port)` components.
   */
  fun validateReturnOrigin(
    rawOrigin: String?,
    fallbackOrigin: String = DEFAULT_RETURN_ORIGIN,
  ): String {
    parseStrictOriginOrNull(rawOrigin)?.let { return it }
    parseStrictOriginOrNull(fallbackOrigin)?.let { return it }
    return DEFAULT_RETURN_ORIGIN
  }

  private fun parseStrictOriginOrNull(candidate: String?): String? {
    val trimmed = candidate?.trim()?.trimEnd('/') ?: return null
    if (trimmed.isEmpty() || trimmed.length > 256) return null

    val uri = try {
      URI(trimmed)
    } catch (_: Exception) {
      return null
    }

    if (uri.rawUserInfo != null) return null
    if (!uri.path.isNullOrEmpty() && uri.path != "/") return null
    if (uri.rawQuery != null || uri.rawFragment != null) return null

    val scheme = uri.scheme?.lowercase(Locale.US) ?: return null
    val host = uri.host?.lowercase(Locale.US) ?: return null
    val port = uri.port

    if (scheme == "https" && host in ALLOWED_HTTPS_RETURN_HOSTS && (port == -1 || port == 443)) {
      return "https://$host"
    }

    if ((scheme == "http" || scheme == "https") && host in LOOPBACK_RETURN_HOSTS) {
      if (port == -1 || (scheme == "http" && port == 80) || (scheme == "https" && port == 443)) {
        return "$scheme://$host"
      }
      if (port in 1..65535) {
        return "$scheme://$host:$port"
      }
    }

    return null
  }

  /**
   * Builds the validated outbound Web 3D Planner return URL carrying the 6-character
   * Crockford Base32 `handoffCode` and optional `roomId`, `houseId`, `floorId`, and `scanId`.
   */
  fun buildReturnWebUrl(
    rawHandoffCode: String?,
    returnOrigin: String?,
    roomId: String? = null,
    houseId: String? = null,
    floorId: String? = null,
    scanId: String? = null,
    fallbackReturnOrigin: String = DEFAULT_RETURN_ORIGIN,
  ): String? {
    val normalizedCode = DepthFrameEncoder.normalizeHandoffCode(rawHandoffCode) ?: return null
    val safeOrigin = validateReturnOrigin(returnOrigin, fallbackReturnOrigin)

    val queryParts = mutableListOf("handoffCode=${encodeQueryComponent(normalizedCode)}")
    sanitizeIdentifier(roomId)?.let { queryParts += "roomId=${encodeQueryComponent(it)}" }
    sanitizeIdentifier(houseId)?.let { queryParts += "houseId=${encodeQueryComponent(it)}" }
    sanitizeIdentifier(floorId)?.let { queryParts += "floorId=${encodeQueryComponent(it)}" }
    sanitizeIdentifier(scanId)?.let { queryParts += "scanId=${encodeQueryComponent(it)}" }

    return "$safeOrigin/?${queryParts.joinToString("&")}"
  }

  fun sanitizeIdentifier(raw: String?, maxLength: Int = MAX_ID_LENGTH): String? {
    if (raw == null) return null
    val cleaned = buildString(raw.length.coerceAtMost(maxLength)) {
      for (ch in raw) {
        if (isDisallowedChar(ch) || ch.isWhitespace()) continue
        if (ch in '<'..'>' || ch == '"' || ch == '\'' || ch == '`' || ch == '\\') continue
        append(ch)
        if (length >= maxLength) break
      }
    }
    return cleaned.takeIf { it.isNotEmpty() }
  }

  fun sanitizeLabel(raw: String?, maxLength: Int = MAX_LABEL_LENGTH): String? {
    if (raw == null) return null
    val sb = StringBuilder()
    var lastWasSpace = true
    for (ch in raw) {
      if (isDisallowedChar(ch)) continue
      if (ch == '<' || ch == '>' || ch == '`' || ch == '\\') continue
      if (ch.isWhitespace()) {
        if (!lastWasSpace) {
          sb.append(' ')
          lastWasSpace = true
        }
      } else {
        sb.append(ch)
        lastWasSpace = false
      }
      if (sb.length >= maxLength) break
    }
    return sb.toString().trim().takeIf { it.isNotEmpty() }
  }

  fun parseWallId(raw: String?): WallId? =
    when (raw?.trim()?.lowercase(Locale.US)) {
      "north" -> WallId.NORTH
      "south" -> WallId.SOUTH
      "east" -> WallId.EAST
      "west" -> WallId.WEST
      else -> null
    }

  /**
   * Formats a clean numeric input string without trailing `.0` clutter (e.g. `120.0` -> `"120"`).
   */
  fun formatDimensionInput(inches: Double): String {
    if (!inches.isFinite()) return ""
    val roundedInt = inches.roundToInt()
    return if (abs(inches - roundedInt.toDouble()) < 1e-4) {
      roundedInt.toString()
    } else {
      String.format(Locale.US, "%.2f", inches).trimEnd('0').trimEnd('.')
    }
  }

  /**
   * Formats decimal inches as architectural feet-and-inches (e.g. `120.0` -> `10' 0"`, `118.5` -> `9' 10.5"`).
   */
  fun formatFeetAndInches(inches: Double): String {
    if (!inches.isFinite() || inches < 0.0) return "—"
    val totalTenths = (inches * 10.0).roundToInt()
    val wholeFeet = totalTenths / 120
    val remTenths = totalTenths % 120
    val remInchesStr = if (remTenths % 10 == 0) {
      "${remTenths / 10}"
    } else {
      String.format(Locale.US, "%.1f", remTenths / 10.0)
    }
    return "${wholeFeet}' ${remInchesStr}\""
  }

  private fun parseBoundedDimension(raw: String?, min: Double, max: Double): Double? {
    val parsed = raw?.trim()?.takeIf { it.isNotEmpty() }?.toDoubleOrNull() ?: return null
    if (!parsed.isFinite() || parsed < min || parsed > max) return null
    return floor(parsed * 100.0 + 0.5) / 100.0
  }

  private fun parseQueryParameters(rawQuery: String?): Map<String, String> {
    if (rawQuery.isNullOrEmpty()) return emptyMap()
    val out = LinkedHashMap<String, String>()
    for (pair in rawQuery.split('&')) {
      if (pair.isEmpty()) continue
      val eqIdx = pair.indexOf('=')
      val rawKey = if (eqIdx >= 0) pair.substring(0, eqIdx) else pair
      val rawVal = if (eqIdx >= 0) pair.substring(eqIdx + 1) else ""
      val key = decodeQueryComponent(rawKey)?.trim().orEmpty()
      if (key.isEmpty() || key in out) continue
      val value = decodeQueryComponent(rawVal) ?: continue
      out[key] = value
    }
    return out
  }

  private fun decodeQueryComponent(raw: String): String? =
    try {
      URLDecoder.decode(raw, StandardCharsets.UTF_8.name())
    } catch (_: Exception) {
      null
    }

  private fun encodeQueryComponent(value: String): String =
    URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")

  private fun isDisallowedChar(ch: Char): Boolean {
    val code = ch.code
    if (code <= 0x1F || code in 0x7F..0x9F) return true
    return Character.getType(ch) == Character.FORMAT.toInt()
  }
}
