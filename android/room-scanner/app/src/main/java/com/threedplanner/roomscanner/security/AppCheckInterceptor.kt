package com.threedplanner.roomscanner.security

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Interceptor
import okhttp3.Response
import kotlin.coroutines.resume

/**
 * Abstraction for Firebase App Check token acquisition.
 * Allows Play Integrity hardware attestation in production and loopback tokens in local dev/tests.
 */
interface AppCheckTokenProvider {
  val providerName: String

  suspend fun getToken(forceRefresh: Boolean = false): String?
}

/**
 * Firebase App Check Play Integrity provider.
 * Checks `FirebaseApp.getApps(context)` safely so debug builds compile and launch cleanly
 * even before `google-services.json` is provisioned for a developer machine or CI runner.
 */
class PlayIntegrityAppCheckProvider(
  private val context: Context,
) : AppCheckTokenProvider {
  override val providerName: String = "play_integrity"

  @Volatile
  private var initialized: Boolean = false

  private fun ensureInitialized(): Boolean {
    if (initialized) return true
    if (FirebaseApp.getApps(context).isEmpty()) {
      return false
    }
    return try {
      val appCheck = FirebaseAppCheck.getInstance()
      appCheck.installAppCheckProviderFactory(PlayIntegrityAppCheckProviderFactory.getInstance())
      initialized = true
      true
    } catch (_: IllegalStateException) {
      false
    }
  }

  override suspend fun getToken(forceRefresh: Boolean): String? {
    if (!ensureInitialized()) return null
    return suspendCancellableCoroutine { continuation ->
      val task = FirebaseAppCheck.getInstance().getAppCheckToken(forceRefresh)
      task.addOnSuccessListener { result ->
        if (continuation.isActive) {
          continuation.resume(result.token.takeIf { it.isNotBlank() })
        }
      }
      task.addOnFailureListener {
        if (continuation.isActive) {
          continuation.resume(null)
        }
      }
    }
  }
}

/**
 * Debug/test token provider used strictly for loopback local solver verification.
 */
class DebugLoopbackTokenProvider(
  private val staticToken: String?,
) : AppCheckTokenProvider {
  override val providerName: String = "debug_loopback"

  override suspend fun getToken(forceRefresh: Boolean): String? =
    staticToken?.trim()?.takeIf { it.isNotEmpty() }
}

/**
 * Composite provider that uses Play Integrity when Firebase is configured, and falls back
 * to an optional debug token only when explicitly provided.
 */
class CompositeAppCheckTokenProvider(
  private val primary: AppCheckTokenProvider,
  private val fallback: AppCheckTokenProvider? = null,
) : AppCheckTokenProvider {
  override val providerName: String
    get() = primary.providerName

  override suspend fun getToken(forceRefresh: Boolean): String? =
    primary.getToken(forceRefresh) ?: fallback?.getToken(forceRefresh)
}

/**
 * OkHttp interceptor attaching the Firebase App Check JWT header without ever logging token values.
 */
class AppCheckInterceptor(
  private val tokenProvider: AppCheckTokenProvider,
  private val headerName: String = HEADER_NAME,
) : Interceptor {

  override fun intercept(chain: Interceptor.Chain): Response {
    val token = runBlocking { tokenProvider.getToken(forceRefresh = false) }
      ?.trim()
      ?.takeIf { it.isNotEmpty() }

    val request = if (token != null) {
      chain.request()
        .newBuilder()
        .header(headerName, token)
        .build()
    } else {
      chain.request()
    }

    return chain.proceed(request)
  }

  companion object {
    const val HEADER_NAME: String = "X-Firebase-AppCheck"
  }
}
