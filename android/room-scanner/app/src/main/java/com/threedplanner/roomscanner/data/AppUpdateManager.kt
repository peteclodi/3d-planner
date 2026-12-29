package com.threedplanner.roomscanner.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.threedplanner.roomscanner.BuildConfig
import com.threedplanner.roomscanner.security.UpdateHttpPolicy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
data class ReleaseArtifactDto(
  val id: String,
  val platform: String,
  val format: String,
  val label: String,
  val filename: String,
  val url: String,
  val arch: String,
  val contentType: String,
  val sizeBytes: Long,
  val sha256: String,
  val recommended: Boolean = false,
)

@Serializable
data class ReleaseManifestDto(
  val schemaVersion: Int,
  val appVersion: String,
  val commitSha: String,
  val shortSha: String,
  val builtAt: String,
  val runId: String? = null,
  val runNumber: Int? = null,
  val androidSigningMode: String? = null,
  val runUrl: String? = null,
  val artifacts: List<ReleaseArtifactDto> = emptyList(),
)

enum class AppUpdateStatus {
  IDLE,
  CHECKING,
  UP_TO_DATE,
  AVAILABLE,
  DOWNLOADING,
  READY_TO_INSTALL,
  ERROR,
}

data class AppUpdateState(
  val status: AppUpdateStatus = AppUpdateStatus.IDLE,
  val localVersion: String = BuildConfig.APP_VERSION,
  val localShortSha: String = BuildConfig.COMMIT_SHA.take(7).ifEmpty { "dev" },
  val availableVersion: String? = null,
  val availableShortSha: String? = null,
  val availableArtifact: ReleaseArtifactDto? = null,
  val downloadProgress: Float = 0f,
  val message: String? = null,
)

class AppUpdateManager(
  private val appContext: Context,
  private val manifestUrl: String = BuildConfig.DOWNLOADS_MANIFEST_URL,
  private val allowHttpLoopback: Boolean = BuildConfig.DEBUG,
) {
  private val json = Json { ignoreUnknownKeys = true }

  suspend fun checkForUpdate(): AppUpdateState = withContext(Dispatchers.IO) {
    try {
      val sep = if (manifestUrl.contains('?')) '&' else '?'
      val urlWithBust = "${manifestUrl}${sep}t=${System.currentTimeMillis()}"
      val conn = UpdateHttpPolicy.openValidatedConnection(
        initialUrl = urlWithBust,
        allowHttpLoopback = allowHttpLoopback,
      )
      val body = try {
        val code = conn.responseCode
        if (code !in 200..299) {
          return@withContext AppUpdateState(
            status = AppUpdateStatus.ERROR,
            message = "Update check returned HTTP $code",
          )
        }
        conn.inputStream.use { UpdateHttpPolicy.readUtf8WithLimit(it) }
      } finally {
        conn.disconnect()
      }

      val manifest = json.decodeFromString(ReleaseManifestDto.serializer(), body)
      if (manifest.schemaVersion != 1) {
        return@withContext AppUpdateState(
          status = AppUpdateStatus.ERROR,
          message = "Unsupported manifest schema v${manifest.schemaVersion}",
        )
      }

      val apk = manifest.artifacts.firstOrNull {
        it.platform == "android" && it.format == "apk"
      } ?: return@withContext AppUpdateState(
        status = AppUpdateStatus.UP_TO_DATE,
        message = "No Android APK listed in manifest.",
      )

      val hasNewer = UpdateHttpPolicy.isNewerRelease(
        localVer = BuildConfig.APP_VERSION,
        localCommit = BuildConfig.COMMIT_SHA,
        localRun = BuildConfig.BUILD_NUMBER,
        localBuiltAt = BuildConfig.BUILT_AT,
        remoteVer = manifest.appVersion,
        remoteCommit = manifest.commitSha,
        remoteRun = manifest.runNumber?.toString() ?: manifest.runId,
        remoteBuiltAt = manifest.builtAt,
      )

      if (hasNewer) {
        AppUpdateState(
          status = AppUpdateStatus.AVAILABLE,
          availableVersion = manifest.appVersion,
          availableShortSha = manifest.shortSha,
          availableArtifact = apk,
          message = "Update v${manifest.appVersion} (${manifest.shortSha}) available.",
        )
      } else {
        AppUpdateState(
          status = AppUpdateStatus.UP_TO_DATE,
          message = "Up to date (v${BuildConfig.APP_VERSION})",
        )
      }
    } catch (err: Exception) {
      AppUpdateState(
        status = AppUpdateStatus.ERROR,
        message = err.message ?: "Unable to check for updates.",
      )
    }
  }

  suspend fun downloadVerifiedUpdate(
    artifact: ReleaseArtifactDto,
    onProgress: (Float) -> Unit,
  ): Result<File> = withContext(Dispatchers.IO) {
    runCatching {
      val updatesDir = File(appContext.filesDir, ApkUpdateProvider.UPDATES_DIR_NAME).apply {
        mkdirs()
      }
      val tmpFile = File(updatesDir, "${ApkUpdateProvider.UPDATE_APK_NAME}.part")
      val targetFile = File(updatesDir, ApkUpdateProvider.UPDATE_APK_NAME)
      UpdateHttpPolicy.downloadAndVerifyFile(
        initialUrl = artifact.url,
        tmpFile = tmpFile,
        expectedSha256 = artifact.sha256,
        expectedSizeBytes = artifact.sizeBytes,
        allowHttpLoopback = allowHttpLoopback,
        onProgress = { frac -> onProgress(frac.toFloat()) },
      )
      if (!tmpFile.renameTo(targetFile)) {
        tmpFile.copyTo(targetFile, overwrite = true)
        tmpFile.delete()
      }
      targetFile
    }
  }

  fun launchInstaller(activityContext: Context): Boolean {
    if (!activityContext.packageManager.canRequestPackageInstalls()) {
      val settingsIntent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${activityContext.packageName}"),
      ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
      runCatching { activityContext.startActivity(settingsIntent) }
      return false
    }

    val authority = "${activityContext.packageName}.apkprovider"
    val contentUri = Uri.parse("content://$authority/${ApkUpdateProvider.UPDATE_APK_NAME}")
    val installIntent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(contentUri, ApkUpdateProvider.APK_MIME_TYPE)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    return runCatching {
      activityContext.startActivity(installIntent)
      true
    }.getOrDefault(false)
  }
}
