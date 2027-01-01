package com.threedplanner.roomscanner.auth

import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.threedplanner.roomscanner.R
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.tasks.await
import java.util.Locale

/**
 * Household RBAC role matching `firestore.rules` and web `HouseRole` enum 1:1.
 */
enum class HouseRole(val wireValue: String, val displayName: String) {
  OWNER("owner", "Owner"),
  EDITOR("editor", "Editor"),
  VIEWER("viewer", "Viewer");

  val canEditAndScan: Boolean
    get() = this == OWNER || this == EDITOR

  companion object {
    fun fromWireValue(raw: String?): HouseRole? =
      when (raw?.trim()?.lowercase(Locale.US)) {
        "owner" -> OWNER
        "editor" -> EDITOR
        "viewer" -> VIEWER
        else -> null
      }
  }
}

/**
 * Privacy-preserving signed-in user summary. Never stores or exposes raw unmasked email PII.
 */
data class AuthUserSummary(
  val uid: String,
  val displayName: String,
  val maskedEmail: String,
)

/**
 * Masks email PII before any UI rendering (e.g. `"pete.clodi@gmail.com"` -> `"p***@gmail.com"`).
 * Never returns the raw unmasked email address.
 */
fun maskEmailForDisplay(email: String?): String {
  val trimmed = email?.trim() ?: return ""
  if (trimmed.isEmpty()) return ""
  val atIdx = trimmed.indexOf('@')
  if (atIdx <= 0 || atIdx >= trimmed.length - 1) return ""
  val local = trimmed.substring(0, atIdx)
  val domain = trimmed.substring(atIdx + 1).lowercase(Locale.US)
  if (domain.isEmpty() || domain.contains('@') || domain.any { it.isWhitespace() }) return ""
  val firstChar = local.first().lowercaseChar()
  return "$firstChar***@$domain"
}

/**
 * Sanitizes a display name to conform with `firestore.rules` (`displayName.size() <= 80`).
 */
fun sanitizeAuthDisplayName(raw: String?, fallback: String = "Scanner User"): String {
  if (raw == null) return fallback
  val sb = StringBuilder()
  var lastWasSpace = true
  for (ch in raw) {
    val code = ch.code
    if (code <= 0x1F || code in 0x7F..0x9F || Character.getType(ch) == Character.FORMAT.toInt()) {
      continue
    }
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
    if (sb.length >= 80) break
  }
  return sb.toString().trim().ifEmpty { fallback }
}

interface AuthRepository {
  val authState: StateFlow<AuthUserSummary?>

  suspend fun signInWithGoogle(activityContext: Context): Result<AuthUserSummary>

  suspend fun getIdToken(forceRefresh: Boolean = false): String?

  suspend fun signOut()
}

/**
 * Android Credential Manager + Firebase Auth Google SSO repository.
 * Never logs raw ID tokens, credential payloads, or unmasked email addresses.
 */
class FirebaseCredentialAuthRepository(
  private val appContext: Context,
) : AuthRepository {

  // TODO(security): Optional MFA enrollment/enforcement is deferred to upstream Google Account 2SV/Passkeys for consumer v1.

  private val _authState = MutableStateFlow<AuthUserSummary?>(null)
  override val authState: StateFlow<AuthUserSummary?> = _authState.asStateFlow()

  private var authListenerRegistered: Boolean = false

  init {
    ensureAuthListener()
  }

  private fun getFirebaseAuthOrNull(): FirebaseAuth? {
    if (FirebaseApp.getApps(appContext).isEmpty()) {
      runCatching { FirebaseApp.initializeApp(appContext) }
    }
    if (FirebaseApp.getApps(appContext).isEmpty()) {
      return null
    }
    return runCatching { FirebaseAuth.getInstance() }.getOrNull()
  }

  private fun ensureAuthListener() {
    if (authListenerRegistered) return
    val auth = getFirebaseAuthOrNull() ?: return
    _authState.value = auth.currentUser?.toAuthSummary()
    auth.addAuthStateListener { firebaseAuth ->
      _authState.value = firebaseAuth.currentUser?.toAuthSummary()
    }
    authListenerRegistered = true
  }

  override suspend fun signInWithGoogle(activityContext: Context): Result<AuthUserSummary> =
    runCatching {
      ensureAuthListener()
      val auth = getFirebaseAuthOrNull()
        ?: error("Firebase Auth is not initialized for this build.")
      val webClientId = activityContext.getString(R.string.default_web_client_id).trim()
      require(webClientId.isNotEmpty()) {
        "Missing default_web_client_id from google-services.json."
      }

      val googleIdOption = GetGoogleIdOption.Builder()
        .setFilterByAuthorizedAccounts(false)
        .setServerClientId(webClientId)
        .setAutoSelectEnabled(false)
        .build()

      val request = GetCredentialRequest.Builder()
        .addCredentialOption(googleIdOption)
        .build()

      val credentialManager = CredentialManager.create(activityContext)
      val response = try {
        credentialManager.getCredential(
          context = activityContext,
          request = request,
        )
      } catch (_: GetCredentialCancellationException) {
        throw IllegalStateException("Google sign-in was cancelled.")
      }

      val credential = response.credential
      if (credential !is CustomCredential ||
        credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
      ) {
        error("Unsupported credential type returned by Credential Manager.")
      }

      val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
      val firebaseCredential = GoogleAuthProvider.getCredential(googleCredential.idToken, null)
      val result = auth.signInWithCredential(firebaseCredential).await()
      val user = result.user ?: error("Google sign-in did not yield a Firebase user.")
      val summary = user.toAuthSummary()
      _authState.value = summary
      summary
    }

  override suspend fun getIdToken(forceRefresh: Boolean): String? {
    val user = getFirebaseAuthOrNull()?.currentUser ?: return null
    return runCatching {
      user.getIdToken(forceRefresh).await().token?.trim()?.takeIf { it.isNotEmpty() }
    }.getOrNull()
  }

  override suspend fun signOut() {
    runCatching { getFirebaseAuthOrNull()?.signOut() }
    runCatching {
      CredentialManager.create(appContext).clearCredentialState(ClearCredentialStateRequest())
    }
    _authState.value = null
  }

  private fun FirebaseUser.toAuthSummary(): AuthUserSummary =
    AuthUserSummary(
      uid = uid,
      displayName = sanitizeAuthDisplayName(displayName),
      maskedEmail = maskEmailForDisplay(email),
    )
}
