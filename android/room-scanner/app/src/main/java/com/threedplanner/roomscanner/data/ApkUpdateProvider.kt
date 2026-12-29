package com.threedplanner.roomscanner.data

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

/**
 * Minimal read-only ContentProvider serving only the SHA-256-verified in-app update APK
 * from app-internal `files/updates/` with strict canonical boundary validation.
 */
class ApkUpdateProvider : ContentProvider() {

  override fun onCreate(): Boolean = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val ctx = context ?: throw FileNotFoundException("Provider context unavailable")
    if (uri.lastPathSegment != UPDATE_APK_NAME) {
      throw FileNotFoundException("Disallowed APK path")
    }
    val updatesDir = File(ctx.filesDir, UPDATES_DIR_NAME)
    val apkFile = File(updatesDir, UPDATE_APK_NAME)
    try {
      val dirCanonical = updatesDir.canonicalPath + File.separator
      val fileCanonical = apkFile.canonicalPath
      if (!fileCanonical.startsWith(dirCanonical) || !apkFile.isFile) {
        throw FileNotFoundException("Update APK missing or outside updates directory")
      }
    } catch (err: IOException) {
      throw FileNotFoundException("Failed to verify APK path: ${err.message}")
    }
    return ParcelFileDescriptor.open(apkFile, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun getType(uri: Uri): String = APK_MIME_TYPE

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<out String>?,
  ): Int = 0

  companion object {
    const val UPDATES_DIR_NAME: String = "updates"
    const val UPDATE_APK_NAME: String = "room-scanner-update.apk"
    const val APK_MIME_TYPE: String = "application/vnd.android.package-archive"
  }
}
