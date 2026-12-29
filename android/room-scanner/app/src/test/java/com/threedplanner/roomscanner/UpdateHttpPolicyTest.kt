package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.security.UpdateHttpPolicy
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger

class UpdateHttpPolicyTest {

  private fun sha256Hex(bytes: ByteArray): String =
    UpdateHttpPolicy.bytesToHex(MessageDigest.getInstance("SHA-256").digest(bytes))

  @Test
  fun allowsTrustedHttpsRedirects() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    assertEquals(
      "objects.githubusercontent.com",
      UpdateHttpPolicy.resolveAndValidateRedirect(
        origin,
        "https://objects.githubusercontent.com/asset/app.apk",
        0,
      ).host,
    )
    assertEquals(
      "release-assets.githubusercontent.com",
      UpdateHttpPolicy.resolveAndValidateRedirect(
        origin,
        "https://release-assets.githubusercontent.com/123/app.apk",
        0,
      ).host,
    )
    assertEquals(
      "github-releases.githubusercontent.com",
      UpdateHttpPolicy.resolveAndValidateRedirect(
        origin,
        "https://github-releases.githubusercontent.com/123/app.apk",
        0,
      ).host,
    )
    val rel = UpdateHttpPolicy.resolveAndValidateRedirect(origin, "/other/path.apk", 4)
    assertEquals("github.com", rel.host)
    assertEquals("https", rel.protocol)
  }

  @Test(expected = SecurityException::class)
  fun rejectsHttpDowngrade() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(origin, "http://github.com/downgrade.apk", 0)
  }

  @Test(expected = SecurityException::class)
  fun rejectsUntrustedHost() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(origin, "https://evil.example/app.apk", 0)
  }

  @Test(expected = SecurityException::class)
  fun rejectsSubdomainSpoof() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(
      origin,
      "https://github.com.evil.example/app.apk",
      0,
    )
  }

  @Test(expected = SecurityException::class)
  fun rejectsUserInfoConfusion() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(
      origin,
      "https://github.com@evil.example/app.apk",
      0,
    )
  }

  @Test(expected = SecurityException::class)
  fun rejectsTooManyRedirectHops() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(
      origin,
      "https://objects.githubusercontent.com/app.apk",
      UpdateHttpPolicy.MAX_REDIRECT_HOPS,
    )
  }

  @Test(expected = SecurityException::class)
  fun rejectsBlankLocationHeader() {
    val origin = URL("https://github.com/peteclodi/3d-planner/releases/download/latest/app.apk")
    UpdateHttpPolicy.resolveAndValidateRedirect(origin, "   ", 0)
  }

  @Test
  fun readsUtf8WithinLimit() {
    val payload = "{\"schemaVersion\":1}"
    val result = UpdateHttpPolicy.readUtf8WithLimit(
      ByteArrayInputStream(payload.toByteArray(StandardCharsets.UTF_8)),
    )
    assertEquals(payload, result)
  }

  @Test(expected = SecurityException::class)
  fun rejectsOversizedManifestStream() {
    val oversized = ByteArray(UpdateHttpPolicy.MAX_MANIFEST_BYTES + 1)
    UpdateHttpPolicy.readUtf8WithLimit(ByteArrayInputStream(oversized))
  }

  @Test
  fun isNewerReleaseMatrixNeverDowngrades() {
    assertTrue(
      UpdateHttpPolicy.isNewerRelease(
        "1.0.10", "aaa", "10", "2026-12-28T17:00:00Z",
        "1.0.11", "bbb", "11", "2026-12-28T18:00:00Z",
      ),
    )
    assertFalse(
      UpdateHttpPolicy.isNewerRelease(
        "1.0.11", "bbb", "11", "2026-12-28T18:00:00Z",
        "1.0.10", "aaa", "99", "2026-12-28T19:00:00Z",
      ),
    )
    assertTrue(
      UpdateHttpPolicy.isNewerRelease(
        "1.0.11", "aaa", "11", "2026-12-28T17:00:00Z",
        "1.0.11", "aaa", "11", "2026-12-28T18:00:00Z",
      ),
    )
    assertFalse(
      UpdateHttpPolicy.isNewerRelease(
        "1.0.11", "aaa", "11", "2026-12-28T18:00:00Z",
        "1.0.11", "bbb", "11", "2026-12-28T17:00:00Z",
      ),
    )
    assertFalse(
      UpdateHttpPolicy.isNewerRelease(
        "1.0.11", "aaa", "11", "2026-12-28T18:00:00Z",
        "1.0.11", "aaa", "11", "2026-12-28T18:00:00Z",
      ),
    )
  }

  @Test
  fun loopbackDownloadFollowsRedirectAndVerifiesSha256() {
    val payload = "3d-planner-apk-test-bytes-".repeat(2048).toByteArray(StandardCharsets.UTF_8)
    val expectedSha = sha256Hex(payload)
    val server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse = when (request.path) {
        "/latest/app.apk" -> MockResponse()
          .setResponseCode(302)
          .addHeader("Location", "/release-assets/app.apk")
        "/release-assets/app.apk" -> MockResponse()
          .setResponseCode(200)
          .addHeader("Content-Type", "application/vnd.android.package-archive")
          .setBody(Buffer().write(payload))
        else -> MockResponse().setResponseCode(404)
      }
    }
    server.start()
    val tmp = File.createTempFile("room-scanner-ok-", ".tmp")
    val progressCalls = AtomicInteger(0)
    try {
      val bytes = UpdateHttpPolicy.downloadAndVerifyFile(
        initialUrl = server.url("/latest/app.apk").toString(),
        tmpFile = tmp,
        expectedSha256 = expectedSha,
        expectedSizeBytes = payload.size.toLong(),
        maxBytes = 10L * 1024L * 1024L,
        allowedHosts = setOf("127.0.0.1", "localhost"),
        allowHttpLoopback = true,
        onProgress = { progressCalls.incrementAndGet() },
      )
      assertEquals(payload.size.toLong(), bytes)
      assertTrue(progressCalls.get() > 0)
      assertEquals(expectedSha, sha256Hex(tmp.readBytes()))
    } finally {
      server.shutdown()
      tmp.delete()
    }
  }

  @Test
  fun loopbackDownloadDeletesTamperedFileAndBlocksUntrustedRedirect() {
    val payload = "tampered-apk-data".toByteArray(StandardCharsets.UTF_8)
    val wrongSha = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    val server = MockWebServer()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse = when (request.path) {
        "/bad.apk" -> MockResponse().setResponseCode(200).setBody(Buffer().write(payload))
        "/evil.apk" -> MockResponse()
          .setResponseCode(302)
          .addHeader("Location", "https://evil.example/evil.apk")
        else -> MockResponse().setResponseCode(404)
      }
    }
    server.start()
    val badTmp = File.createTempFile("room-scanner-bad-", ".tmp")
    val evilTmp = File(System.getProperty("java.io.tmpdir"), "room-scanner-evil-${System.nanoTime()}.tmp")
    try {
      var threwTamper = false
      try {
        UpdateHttpPolicy.downloadAndVerifyFile(
          initialUrl = server.url("/bad.apk").toString(),
          tmpFile = badTmp,
          expectedSha256 = wrongSha,
          expectedSizeBytes = payload.size.toLong(),
          maxBytes = 10L * 1024L * 1024L,
          allowedHosts = setOf("127.0.0.1", "localhost"),
          allowHttpLoopback = true,
        )
      } catch (_: SecurityException) {
        threwTamper = true
      }
      assertTrue(threwTamper)
      assertFalse(badTmp.exists())

      var threwRedirect = false
      try {
        UpdateHttpPolicy.downloadAndVerifyFile(
          initialUrl = server.url("/evil.apk").toString(),
          tmpFile = evilTmp,
          expectedSha256 = wrongSha,
          expectedSizeBytes = 100L,
          maxBytes = 10L * 1024L * 1024L,
          allowedHosts = UpdateHttpPolicy.ALLOWED_REDIRECT_HOSTS,
          allowHttpLoopback = true,
        )
      } catch (_: SecurityException) {
        threwRedirect = true
      }
      assertTrue(threwRedirect)
      assertFalse(evilTmp.exists())
    } finally {
      server.shutdown()
      badTmp.delete()
      evilTmp.delete()
    }
  }
}
