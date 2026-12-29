package com.threedplanner.roomscanner.security

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale

/**
 * Pure-JVM HTTP security policy, download verification, and release comparison helpers
 * for the Android sideload auto-updater (matching Gravitation's UpdateHttpPolicy paradigm).
 *
 * Enforces HTTPS-only redirect allowlists, hop caps, bounded manifest reads,
 * and fail-closed SHA-256 verification before install handoff.
 */
object UpdateHttpPolicy {
  const val MAX_REDIRECT_HOPS: Int = 5
  const val MAX_MANIFEST_BYTES: Int = 256 * 1024
  const val MAX_APK_BYTES: Long = 128L * 1024L * 1024L

  val ALLOWED_REDIRECT_HOSTS: Set<String> = setOf(
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
    "three-d-planner-c9d93.web.app",
  )

  fun isRedirectStatus(statusCode: Int): Boolean =
    statusCode == 301 || statusCode == 302 || statusCode == 303 || statusCode == 307 || statusCode == 308

  fun resolveAndValidateRedirect(
    currentUrl: URL,
    locationHeader: String?,
    hopIndex: Int,
    allowedHosts: Set<String> = ALLOWED_REDIRECT_HOSTS,
    allowHttpLoopback: Boolean = false,
  ): URL {
    if (hopIndex >= MAX_REDIRECT_HOPS) {
      throw SecurityException("Too many redirects (max $MAX_REDIRECT_HOPS)")
    }
    if (locationHeader.isNullOrBlank()) {
      throw SecurityException("Redirect response missing Location header")
    }
    val target = URL(currentUrl, locationHeader.trim())
    validateAllowedHttpsUrl(target, allowedHosts, allowHttpLoopback)
    return target
  }

  fun validateAllowedHttpsUrl(
    url: URL,
    allowedHosts: Set<String> = ALLOWED_REDIRECT_HOSTS,
    allowHttpLoopback: Boolean = false,
  ) {
    if (url.userInfo != null) {
      throw SecurityException("Blocked URL containing userInfo")
    }
    val host = url.host
    if (host.isNullOrEmpty()) {
      throw SecurityException("Blocked redirect URL with empty host")
    }
    val normalizedHost = host.lowercase(Locale.US)
    val protocol = url.protocol
    if (allowHttpLoopback &&
      protocol.equals("http", ignoreCase = true) &&
      (normalizedHost == "127.0.0.1" || normalizedHost == "localhost")
    ) {
      return
    }
    if (!protocol.equals("https", ignoreCase = true)) {
      throw SecurityException("Blocked non-HTTPS redirect protocol: $protocol")
    }
    if (normalizedHost !in allowedHosts) {
      throw SecurityException("Blocked redirect to untrusted host: $normalizedHost")
    }
  }

  fun openValidatedConnection(
    initialUrl: String,
    allowedHosts: Set<String> = ALLOWED_REDIRECT_HOSTS,
    allowHttpLoopback: Boolean = false,
  ): HttpURLConnection {
    var currentUrl = URL(initialUrl)
    validateAllowedHttpsUrl(currentUrl, allowedHosts, allowHttpLoopback)
    for (hop in 0..MAX_REDIRECT_HOPS) {
      val conn = (currentUrl.openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 60_000
        instanceFollowRedirects = false
      }
      val code = conn.responseCode
      if (!isRedirectStatus(code)) {
        return conn
      }
      val location = conn.getHeaderField("Location")
      conn.disconnect()
      currentUrl = resolveAndValidateRedirect(currentUrl, location, hop, allowedHosts, allowHttpLoopback)
    }
    throw SecurityException("Too many redirects (max $MAX_REDIRECT_HOPS)")
  }

  fun downloadAndVerifyFile(
    initialUrl: String,
    tmpFile: File,
    expectedSha256: String,
    expectedSizeBytes: Long,
    maxBytes: Long = MAX_APK_BYTES,
    allowedHosts: Set<String> = ALLOWED_REDIRECT_HOSTS,
    allowHttpLoopback: Boolean = false,
    onProgress: ((Double) -> Unit)? = null,
  ): Long {
    if (!isValidSha256Hex(expectedSha256)) {
      throw SecurityException("Expected SHA-256 hash is invalid")
    }
    if (expectedSizeBytes <= 0L || expectedSizeBytes > maxBytes) {
      throw SecurityException("Expected update size is invalid")
    }
    val conn = openValidatedConnection(initialUrl, allowedHosts, allowHttpLoopback)
    try {
      val code = conn.responseCode
      if (code !in 200..299) {
        throw IOException("Download HTTP $code")
      }
      val digest = MessageDigest.getInstance("SHA-256")
      var downloaded = 0L
      var lastPct = 0
      val buf = ByteArray(64 * 1024)
      conn.inputStream.use { input ->
        FileOutputStream(tmpFile).use { output ->
          while (true) {
            val n = input.read(buf)
            if (n == -1) break
            downloaded += n
            if (downloaded > maxBytes) {
              throw SecurityException("Download exceeded maximum size limit")
            }
            digest.update(buf, 0, n)
            output.write(buf, 0, n)
            val frac = (downloaded.toDouble() / expectedSizeBytes.coerceAtLeast(1L)).coerceAtMost(1.0)
            val pct = Math.round(frac * 100.0).toInt()
            if (onProgress != null && (pct >= lastPct + 3 || pct == 100)) {
              lastPct = pct
              onProgress(frac)
            }
          }
          output.flush()
        }
      }

      val computedSha = bytesToHex(digest.digest())
      if (!computedSha.equals(expectedSha256, ignoreCase = true)) {
        tmpFile.delete()
        throw SecurityException("SHA-256 mismatch — update deleted")
      }
      return downloaded
    } catch (err: Exception) {
      if (tmpFile.exists()) {
        tmpFile.delete()
      }
      throw err
    } finally {
      conn.disconnect()
    }
  }

  fun isNewerRelease(
    localVer: String?,
    localCommit: String?,
    localRun: String?,
    localBuiltAt: String?,
    remoteVer: String?,
    remoteCommit: String?,
    remoteRun: String?,
    remoteBuiltAt: String?,
  ): Boolean {
    val lv = parseSemver(localVer)
    val rv = parseSemver(remoteVer)
    if (lv != null && rv != null) {
      for (i in 0..2) {
        if (rv[i] > lv[i]) return true
        if (rv[i] < lv[i]) return false
      }
    }
    val lr = localRun?.trim()?.toLongOrNull()
    val rr = remoteRun?.trim()?.toLongOrNull()
    if (lr != null && rr != null) {
      if (rr > lr) return true
      if (rr < lr) return false
    }
    val builtOrd = compareIsoBuiltAt(localBuiltAt, remoteBuiltAt)
    if (builtOrd != null) {
      if (builtOrd > 0) return true
      if (builtOrd < 0) return false
    }
    if (!localCommit.isNullOrEmpty() &&
      !localCommit.equals("dev", ignoreCase = true) &&
      !localCommit.equals("unknown", ignoreCase = true) &&
      !remoteCommit.isNullOrEmpty() &&
      !remoteCommit.equals("unknown", ignoreCase = true)
    ) {
      return !remoteCommit.equals(localCommit, ignoreCase = true)
    }
    return false
  }

  fun compareIsoBuiltAt(localIso: String?, remoteIso: String?): Int? {
    val l = normalizeIsoPrefix(localIso) ?: return null
    val r = normalizeIsoPrefix(remoteIso) ?: return null
    return r.compareTo(l)
  }

  private fun normalizeIsoPrefix(iso: String?): String? {
    val trimmed = iso?.trim() ?: return null
    return if (trimmed.length >= 19 && trimmed[10] == 'T') trimmed.substring(0, 19) else null
  }

  fun parseSemver(raw: String?): IntArray? {
    val clean = raw?.trim()?.removePrefix("v")?.removePrefix("V") ?: return null
    val parts = clean.split('.')
    if (parts.size < 3) return null
    return try {
      intArrayOf(
        parts[0].toInt(),
        parts[1].toInt(),
        parts[2].substringBefore('-').toInt(),
      )
    } catch (_: NumberFormatException) {
      null
    }
  }

  fun isValidSha256Hex(hash: String?): Boolean {
    if (hash == null || hash.length != 64) return false
    return hash.all { c -> c in '0'..'9' || c in 'a'..'f' || c in 'A'..'F' }
  }

  fun bytesToHex(bytes: ByteArray): String {
    val hex = "0123456789abcdef".toCharArray()
    val out = CharArray(bytes.size * 2)
    for (i in bytes.indices) {
      val v = bytes[i].toInt() and 0xFF
      out[i * 2] = hex[v ushr 4]
      out[i * 2 + 1] = hex[v and 0x0F]
    }
    return String(out)
  }

  fun readUtf8WithLimit(input: InputStream, maxBytes: Int = MAX_MANIFEST_BYTES): String {
    require(maxBytes > 0) { "maxBytes must be positive" }
    val out = ByteArrayOutputStream()
    val buf = ByteArray(16 * 1024)
    var total = 0
    while (true) {
      val n = input.read(buf)
      if (n == -1) break
      total += n
      if (total > maxBytes) {
        throw SecurityException("Response exceeded maximum byte limit of $maxBytes")
      }
      out.write(buf, 0, n)
    }
    return out.toString(StandardCharsets.UTF_8.name())
  }
}
