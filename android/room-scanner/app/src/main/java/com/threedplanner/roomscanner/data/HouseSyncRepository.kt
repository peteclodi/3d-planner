package com.threedplanner.roomscanner.data

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.threedplanner.roomscanner.auth.HouseRole
import com.threedplanner.roomscanner.auth.sanitizeAuthDisplayName
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
import com.threedplanner.roomscanner.model.SampledMaterialSwatchDto
import com.threedplanner.roomscanner.security.DeepLinkContract
import kotlinx.coroutines.tasks.await
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.util.Base64
import java.util.Collections
import java.util.Locale
import java.util.UUID

data class HouseSummary(
  val houseId: String,
  val name: String,
  val role: HouseRole,
  val defaultFloorId: String = DEFAULT_FLOOR_ID,
) {
  val canEditAndScan: Boolean
    get() = role.canEditAndScan

  companion object {
    const val DEFAULT_FLOOR_ID: String = "floor-main"
    const val DEFAULT_ROOM_ID: String = "room-main"
  }
}

data class UploadedScanRecord(
  val houseId: String,
  val floorId: String,
  val roomId: String,
  val scanId: String,
)

/** Floor level listed from `/houses/{houseId}/floors` (sorted by `levelIndex`). */
data class FloorSummary(
  val floorId: String,
  val name: String,
  val levelIndex: Int,
  val defaultCeilingHeightIn: Double,
)

/** Room listed from `/houses/{houseId}/rooms` with optional stored perimeter dimensions. */
data class RoomSummary(
  val roomId: String,
  val floorId: String,
  val name: String,
  val roomType: String,
  val widthIn: Double? = null,
  val lengthIn: Double? = null,
  val ceilingHIn: Double? = null,
  val kneeWallHIn: Double? = null,
) {
  /** True when the stored room carries enough dimensions to pre-fill Step 1 perimeter inputs. */
  val hasStoredDimensions: Boolean
    get() = widthIn != null && lengthIn != null && ceilingHIn != null
}

/** Quick-add floor presets offered from the Android HUD (`levelIndex` matches web conventions). */
enum class FloorPreset(val displayName: String, val levelIndex: Int) {
  BASEMENT("Basement", 0),
  MAIN_FLOOR("Main Floor", 1),
  UPPER_FLOOR("Upper Floor", 2),
}

/** Quick-add room type presets; wire values match the web `RoomType` enum 1:1. */
enum class RoomTypePreset(val wireValue: String, val displayName: String) {
  BEDROOM("bedroom", "Bedroom"),
  LIVING_ROOM("living_room", "Living Room"),
  KITCHEN("kitchen", "Kitchen"),
  DINING_ROOM("dining_room", "Dining"),
  BATHROOM("bathroom", "Bathroom"),
  OFFICE("office", "Office"),
  HALLWAY("hallway", "Hallway"),
  CLOSET("closet", "Closet"),
}

interface HouseSyncRepository {
  suspend fun listUserHouses(uid: String): Result<List<HouseSummary>>

  suspend fun listFloors(houseId: String): Result<List<FloorSummary>>

  suspend fun listRooms(houseId: String): Result<List<RoomSummary>>

  suspend fun createFloor(
    houseId: String,
    role: HouseRole,
    name: String,
    levelIndex: Int,
    defaultCeilingHeightIn: Double = 96.0,
  ): Result<FloorSummary>

  suspend fun createRoom(
    houseId: String,
    role: HouseRole,
    uid: String,
    floorId: String,
    name: String,
    roomType: String,
    dims: RoomDimsIn,
  ): Result<RoomSummary>

  suspend fun createDefaultHouse(
    uid: String,
    displayName: String,
    houseName: String = "My House",
    defaultCeilingHeightIn: Double = 96.0,
  ): Result<HouseSummary>

  suspend fun uploadMaterialSwatch(
    houseId: String,
    role: HouseRole,
    uid: String,
    swatch: SampledMaterialSwatchDto,
  ): Result<SampledMaterialSwatchDto> =
    Result.failure(UnsupportedOperationException("Material swatch upload not implemented by stub."))

  suspend fun uploadScanBundle(
    uid: String,
    house: HouseSummary,
    floorId: String,
    roomId: String,
    bundle: RoomScanBundle,
    tapeCalibrated: Boolean = false,
  ): Result<UploadedScanRecord>
}

/**
 * Pure-JVM Firestore document payload builders & parsers strictly matching `firestore.rules`
 * `hasOnly(...)` whitelists for `/houses/{houseId}`, `/floors/floor-main`, `/rooms/room-main`,
 * and `/scans/{scanId}`.
 */
object FirestoreHousePayloads {
  const val SCHEMA_VERSION: Int = 2
  const val DEFAULT_FLOOR_ID: String = HouseSummary.DEFAULT_FLOOR_ID
  const val DEFAULT_ROOM_ID: String = HouseSummary.DEFAULT_ROOM_ID

  val ALLOWED_HOUSE_KEYS: Set<String> = setOf(
    "ownerUid",
    "name",
    "schemaVersion",
    "memberUids",
    "members",
    "floorOrder",
    "activeDefaultFloorId",
    "createdAt",
    "updatedAt",
  )

  val ALLOWED_MEMBER_KEYS: Set<String> = setOf(
    "role",
    "displayName",
    "joinedAt",
  )

  val ALLOWED_FLOOR_KEYS: Set<String> = setOf(
    "name",
    "levelIndex",
    "elevationIn",
    "defaultCeilingHeightIn",
    "floorThicknessIn",
    "openings",
    "createdAt",
    "updatedAt",
  )

  val ALLOWED_ROOM_KEYS: Set<String> = setOf(
    "floorId",
    "name",
    "roomType",
    "updatedByUid",
    "createdAt",
    "updatedAt",
  )

  /** Keys written for user-created rooms (`isValidRoom` whitelist subset incl. furniture + legacyRoomConfig). */
  val ALLOWED_NEW_ROOM_KEYS: Set<String> = setOf(
    "floorId",
    "name",
    "roomType",
    "furniture",
    "legacyRoomConfig",
    "updatedByUid",
    "createdAt",
    "updatedAt",
  )

  /** Maximum floors per house (`firestore.rules` `isValidFloorOrderList`). */
  const val MAX_FLOORS_PER_HOUSE: Int = 16

  val ALLOWED_SCAN_KEYS: Set<String> = setOf(
    "roomId",
    "floorId",
    "sourceMode",
    "deviceModel",
    "loopClosureErrorIn",
    "tapeCalibrated",
    "bundle",
    "createdByUid",
    "createdAt",
    "updatedAt",
  )

  val ALLOWED_SCAN_UPDATE_KEYS: Set<String> = setOf(
    "roomId",
    "floorId",
    "sourceMode",
    "deviceModel",
    "loopClosureErrorIn",
    "tapeCalibrated",
    "bundle",
    "updatedAt",
  )

  const val MAX_SWATCH_WEBP_BYTES: Int = 65_535
  private val SWATCH_ID_PATTERN: Regex = Regex("^[A-Za-z0-9_-]{1,64}$")
  private val HEX_COLOR_PATTERN: Regex = Regex("^#[0-9a-fA-F]{6}$")

  val ALLOWED_MATERIAL_KEYS: Set<String> = setOf(
    "name",
    "category",
    "baseColorHex",
    "secondaryColorHex",
    "roughness",
    "metalness",
    "repeatWidthIn",
    "repeatHeightIn",
    "swatchStoragePath",
    "provenance",
    "updatedByUid",
    "createdAt",
    "updatedAt",
  )

  val ALLOWED_MATERIAL_UPDATE_KEYS: Set<String> = ALLOWED_MATERIAL_KEYS - "createdAt"

  fun sanitizeHouseName(raw: String?, fallback: String = "My House"): String =
    DeepLinkContract.sanitizeLabel(raw, maxLength = 120) ?: fallback

  fun buildNewHouseDoc(
    uid: String,
    displayName: String,
    houseName: String,
    joinedAt: Any,
    serverTimestamp: Any,
  ): Map<String, Any> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    val safeName = sanitizeHouseName(houseName)
    val safeMemberName = sanitizeAuthDisplayName(displayName)
    return mapOf(
      "ownerUid" to safeUid,
      "name" to safeName,
      "schemaVersion" to SCHEMA_VERSION,
      "memberUids" to listOf(safeUid),
      "members" to mapOf(
        safeUid to mapOf(
          "role" to HouseRole.OWNER.wireValue,
          "displayName" to safeMemberName,
          "joinedAt" to joinedAt,
        ),
      ),
      "floorOrder" to listOf(DEFAULT_FLOOR_ID),
      "activeDefaultFloorId" to DEFAULT_FLOOR_ID,
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  fun buildDefaultFloorDoc(
    defaultCeilingHeightIn: Double = 96.0,
    serverTimestamp: Any,
  ): Map<String, Any> {
    val safeCeiling = if (defaultCeilingHeightIn.isFinite()) {
      defaultCeilingHeightIn.coerceIn(48.0, 360.0)
    } else {
      96.0
    }
    return mapOf(
      "name" to "Main Floor",
      "levelIndex" to 1,
      "elevationIn" to 0.0,
      "defaultCeilingHeightIn" to safeCeiling,
      "floorThicknessIn" to 10.0,
      "openings" to emptyList<Any>(),
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  fun buildDefaultRoomDoc(
    uid: String,
    serverTimestamp: Any,
  ): Map<String, Any> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    return mapOf(
      "floorId" to DEFAULT_FLOOR_ID,
      "name" to "Main Room",
      "roomType" to "bedroom",
      "updatedByUid" to safeUid,
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  /**
   * Builds a user-created floor document (`isValidFloor`): `levelIndex` int in -5..20,
   * `name` 1..80 chars, `defaultCeilingHeightIn` 48..360, `floorThicknessIn` 0..48.
   */
  fun buildFloorDoc(
    name: String,
    levelIndex: Int,
    defaultCeilingHeightIn: Double = 96.0,
    serverTimestamp: Any,
  ): Map<String, Any> {
    val safeName = DeepLinkContract.sanitizeLabel(name, maxLength = 80) ?: "Floor"
    val safeLevel = levelIndex.coerceIn(-5, 20)
    val safeCeiling = if (defaultCeilingHeightIn.isFinite()) {
      defaultCeilingHeightIn.coerceIn(48.0, 360.0)
    } else {
      96.0
    }
    val floorThickness = 10.0
    return mapOf(
      "name" to safeName,
      "levelIndex" to safeLevel,
      "elevationIn" to (safeLevel - 1) * (safeCeiling + floorThickness),
      "defaultCeilingHeightIn" to safeCeiling,
      "floorThicknessIn" to floorThickness,
      "openings" to emptyList<Any>(),
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  /**
   * Builds a user-created room document (`isValidRoom`): `name` 1..120, `roomType` 1..40,
   * `legacyRoomConfig` map (`width`/`length`/`ceilingH`/`kneeWallH`), empty `furniture`,
   * `updatedByUid == request.auth.uid`.
   */
  fun buildNewRoomDoc(
    uid: String,
    floorId: String,
    name: String,
    roomType: String,
    dims: RoomDimsIn,
    serverTimestamp: Any,
  ): Map<String, Any> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128)
      ?: DEFAULT_FLOOR_ID
    val safeName = DeepLinkContract.sanitizeLabel(name, maxLength = 120) ?: "New Room"
    val safeType = sanitizeRoomType(roomType)
    val legacyConfig = mutableMapOf<String, Any>(
      "width" to dims.width,
      "length" to dims.length,
      "ceilingH" to dims.ceilingH,
    )
    dims.kneeWallH?.let { legacyConfig["kneeWallH"] = it }
    return mapOf(
      "floorId" to safeFloorId,
      "name" to safeName,
      "roomType" to safeType,
      "furniture" to emptyList<Any>(),
      "legacyRoomConfig" to legacyConfig,
      "updatedByUid" to safeUid,
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  /**
   * Local fail-closed RBAC guard mirroring `firestore.rules` `canEditHouse`: only `OWNER` and
   * `EDITOR` may write floors, rooms, or scans. Returns `null` when the write is allowed.
   */
  fun writeAccessError(role: HouseRole, action: String): SecurityException? =
    if (role.canEditAndScan) {
      null
    } else {
      SecurityException("Viewer role is read-only; cannot $action.")
    }

  fun sanitizeRoomType(raw: String?): String {
    val cleaned = buildString {
      for (ch in raw.orEmpty().trim().lowercase()) {
        if (ch in 'a'..'z' || ch in '0'..'9' || ch == '_') append(ch)
        if (length >= 40) break
      }
    }
    return cleaned.ifEmpty { "bedroom" }
  }

  fun parseFloorSummary(floorId: String, data: Map<String, Any?>?): FloorSummary? {
    if (data == null || floorId.isBlank()) return null
    val name = DeepLinkContract.sanitizeLabel(data["name"] as? String, maxLength = 80) ?: return null
    val levelIndex = (data["levelIndex"] as? Number)?.toInt() ?: return null
    val ceiling = (data["defaultCeilingHeightIn"] as? Number)?.toDouble() ?: 96.0
    return FloorSummary(
      floorId = floorId,
      name = name,
      levelIndex = levelIndex,
      defaultCeilingHeightIn = ceiling,
    )
  }

  /**
   * Parses a room document, extracting dimensions from `legacyRoomConfig` (`width`/`length`/
   * `ceilingH`/`kneeWallH`) when present, else from `perimeter.vertices` bounds and
   * `ceilingProfile.ceilingHIn`/`kneeWallHIn`.
   */
  fun parseRoomSummary(roomId: String, data: Map<String, Any?>?): RoomSummary? {
    if (data == null || roomId.isBlank()) return null
    val floorId = DeepLinkContract.sanitizeIdentifier(data["floorId"] as? String, maxLength = 128)
      ?: return null
    val name = DeepLinkContract.sanitizeLabel(data["name"] as? String, maxLength = 120) ?: "Room"
    val roomType = sanitizeRoomType(data["roomType"] as? String)

    val legacy = data["legacyRoomConfig"] as? Map<*, *>
    var width = (legacy?.get("width") as? Number)?.toDouble()
    var length = (legacy?.get("length") as? Number)?.toDouble()
    var ceilingH = (legacy?.get("ceilingH") as? Number)?.toDouble()
    var kneeWallH = (legacy?.get("kneeWallH") as? Number)?.toDouble()

    if (width == null || length == null) {
      val perimeter = data["perimeter"] as? Map<*, *>
      val vertices = (perimeter?.get("vertices") as? List<*>)
        ?.mapNotNull { v ->
          val m = v as? Map<*, *> ?: return@mapNotNull null
          val x = (m["xIn"] as? Number)?.toDouble() ?: return@mapNotNull null
          val z = (m["zIn"] as? Number)?.toDouble() ?: return@mapNotNull null
          x to z
        }.orEmpty()
      if (vertices.size >= 3) {
        width = width ?: (vertices.maxOf { it.first } - vertices.minOf { it.first })
        length = length ?: (vertices.maxOf { it.second } - vertices.minOf { it.second })
      }
    }
    if (ceilingH == null || kneeWallH == null) {
      val profile = data["ceilingProfile"] as? Map<*, *>
      ceilingH = ceilingH ?: (profile?.get("ceilingHIn") as? Number)?.toDouble()
      kneeWallH = kneeWallH ?: (profile?.get("kneeWallHIn") as? Number)?.toDouble()
    }

    fun Double?.finitePositive(): Double? = this?.takeIf { it.isFinite() && it > 0.0 }
    return RoomSummary(
      roomId = roomId,
      floorId = floorId,
      name = name,
      roomType = roomType,
      widthIn = width.finitePositive(),
      lengthIn = length.finitePositive(),
      ceilingHIn = ceilingH.finitePositive(),
      kneeWallHIn = kneeWallH.finitePositive(),
    )
  }

  fun buildScanDoc(
    uid: String,
    floorId: String,
    roomId: String,
    bundle: RoomScanBundle,
    tapeCalibrated: Boolean = bundle.tapeCalibrated == true,
    loopClosureErrorIn: Double? = bundle.loopClosureErrorIn,
    serverTimestamp: Any,
  ): Map<String, Any?> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128) ?: DEFAULT_FLOOR_ID
    val safeRoomId = DeepLinkContract.sanitizeIdentifier(roomId, maxLength = 128) ?: DEFAULT_ROOM_ID
    val leanBundle = stripInlineWebpForFirestoreScan(bundle)
    val bundleMap = roomScanBundleToMap(leanBundle)
    val sourceModeWire = (bundleMap["sourceMode"] as? String)?.take(40) ?: "arcore_depth_fused"
    val safeDeviceModel = sanitizeAuthDisplayName(bundle.deviceModel, fallback = "Android ARCore").take(80)
    val safeLoopClosure = loopClosureErrorIn?.takeIf { it.isFinite() && it in -10000.0..10000.0 }
    val effectiveTapeCalibrated = tapeCalibrated || bundle.tapeCalibrated == true

    return mapOf(
      "roomId" to safeRoomId,
      "floorId" to safeFloorId,
      "sourceMode" to sourceModeWire,
      "deviceModel" to safeDeviceModel,
      "loopClosureErrorIn" to safeLoopClosure,
      "tapeCalibrated" to effectiveTapeCalibrated,
      "bundle" to bundleMap,
      "createdByUid" to safeUid,
      "createdAt" to serverTimestamp,
      "updatedAt" to serverTimestamp,
    )
  }

  /**
   * Builds the mutable update payload for an existing `/houses/{houseId}/scans/{scanId}` document,
   * strictly omitting immutable `createdAt` and `createdByUid` fields so `firestore.rules`
   * `allow update` preserves original authorship and creation timestamp.
   */
  fun buildScanUpdateDoc(
    floorId: String,
    roomId: String,
    bundle: RoomScanBundle,
    tapeCalibrated: Boolean = bundle.tapeCalibrated == true,
    loopClosureErrorIn: Double? = bundle.loopClosureErrorIn,
    serverTimestamp: Any,
  ): Map<String, Any?> {
    val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128) ?: DEFAULT_FLOOR_ID
    val safeRoomId = DeepLinkContract.sanitizeIdentifier(roomId, maxLength = 128) ?: DEFAULT_ROOM_ID
    val leanBundle = stripInlineWebpForFirestoreScan(bundle)
    val bundleMap = roomScanBundleToMap(leanBundle)
    val sourceModeWire = (bundleMap["sourceMode"] as? String)?.take(40) ?: "arcore_depth_fused"
    val safeDeviceModel = sanitizeAuthDisplayName(bundle.deviceModel, fallback = "Android ARCore").take(80)
    val safeLoopClosure = loopClosureErrorIn?.takeIf { it.isFinite() && it in -10000.0..10000.0 }
    val effectiveTapeCalibrated = tapeCalibrated || bundle.tapeCalibrated == true

    return mapOf(
      "roomId" to safeRoomId,
      "floorId" to safeFloorId,
      "sourceMode" to sourceModeWire,
      "deviceModel" to safeDeviceModel,
      "loopClosureErrorIn" to safeLoopClosure,
      "tapeCalibrated" to effectiveTapeCalibrated,
      "bundle" to bundleMap,
      "updatedAt" to serverTimestamp,
    )
  }

  /**
   * Serializes a `RoomScanBundle` via `RoomScanJson.compact` into native Map/List primitives
   * matching `room-vision-v1.json` without reflection (100% R8-safe).
   */
  @Suppress("UNCHECKED_CAST")
  fun roomScanBundleToMap(bundle: RoomScanBundle): Map<String, Any?> {
    val element = RoomScanJson.compact.encodeToJsonElement(RoomScanBundle.serializer(), bundle)
    return (jsonElementToNative(element) as? Map<String, Any?>).orEmpty()
  }

  /**
   * Strips transient `inlineWebpBase64` blobs from `sampledMaterials` before saving `/scans/{scanId}`
   * to Cloud Firestore so scan documents hold only lean geometry + `swatchStoragePath` references.
   */
  fun stripInlineWebpForFirestoreScan(bundle: RoomScanBundle): RoomScanBundle {
    val materials = bundle.sampledMaterials ?: return bundle
    return bundle.copy(
      sampledMaterials = materials.map { it.copy(inlineWebpBase64 = null) },
    )
  }

  fun sanitizeSwatchId(raw: String?): String? {
    val cleaned = buildString {
      for (ch in raw.orEmpty().trim()) {
        if (ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' || ch == '_' || ch == '-') {
          append(ch)
          if (length >= 64) break
        }
      }
    }
    return cleaned.takeIf { SWATCH_ID_PATTERN.matches(it) }
  }

  fun normalizeHexColor(raw: String?, fallback: String = "#d8d3c8"): String {
    val trimmed = raw?.trim().orEmpty()
    return if (HEX_COLOR_PATTERN.matches(trimmed)) trimmed.lowercase(Locale.US) else fallback
  }

  /**
   * Validates `RIFF....WEBP` magic bytes and strict `12..65535` byte size (`< 64 KB` `storage.rules`).
   */
  fun isValidWebpMagicBytes(bytes: ByteArray?): Boolean {
    if (bytes == null || bytes.size !in 12..MAX_SWATCH_WEBP_BYTES) return false
    return bytes[0] == 'R'.code.toByte() &&
      bytes[1] == 'I'.code.toByte() &&
      bytes[2] == 'F'.code.toByte() &&
      bytes[3] == 'F'.code.toByte() &&
      bytes[8] == 'W'.code.toByte() &&
      bytes[9] == 'E'.code.toByte() &&
      bytes[10] == 'B'.code.toByte() &&
      bytes[11] == 'P'.code.toByte()
  }

  fun decodeAndValidateSwatchWebp(inlineBase64: String?): ByteArray {
    val clean = inlineBase64?.trim()?.takeIf { it.isNotEmpty() }
      ?: throw SecurityException("Swatch WebP payload is empty.")
    val decoded = try {
      Base64.getDecoder().decode(clean)
    } catch (_: IllegalArgumentException) {
      throw SecurityException("Swatch WebP Base64 encoding is malformed.")
    }
    if (decoded.isEmpty() || decoded.size > MAX_SWATCH_WEBP_BYTES) {
      throw SecurityException("Swatch WebP size (${decoded.size} B) exceeds 64 KB storage limit.")
    }
    if (!isValidWebpMagicBytes(decoded)) {
      throw SecurityException("Swatch payload failed RIFF/WEBP magic-byte verification.")
    }
    return decoded
  }

  fun buildSwatchStoragePath(houseId: String, swatchId: String): String {
    val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
      "Invalid houseId for swatch storage path."
    }
    require('/' !in safeHouseId && ".." !in safeHouseId) { "Disallowed houseId segment." }
    val safeSwatchId = requireNotNull(sanitizeSwatchId(swatchId)) {
      "Invalid swatchId for swatch storage path."
    }
    val path = "houses/$safeHouseId/swatches/$safeSwatchId.webp"
    require(isValidSwatchStoragePath(path, safeHouseId)) {
      "Generated swatch storage path exceeds firestore.rules constraints."
    }
    return path
  }

  fun isValidSwatchStoragePath(path: String?, expectedHouseId: String): Boolean {
    if (path == null || path.length > 256) return false
    val parts = path.split('/')
    if (parts.size != 4) return false
    if (parts[0] != "houses" || parts[1] != expectedHouseId || parts[2] != "swatches") return false
    if (!parts[3].endsWith(".webp")) return false
    val stem = parts[3].removeSuffix(".webp")
    return SWATCH_ID_PATTERN.matches(stem)
  }

  /**
   * Builds a `/houses/{houseId}/materials/{materialId}` create payload strictly matching
   * `firestore.rules` `isValidMaterial` `hasOnly(...)` whitelist.
   */
  fun buildMaterialDoc(
    houseId: String,
    uid: String,
    swatch: SampledMaterialSwatchDto,
    swatchStoragePath: String?,
    serverTimestamp: Any,
  ): Map<String, Any?> =
    buildMaterialMutableFields(houseId, uid, swatch, swatchStoragePath, serverTimestamp) +
      ("createdAt" to serverTimestamp)

  /**
   * Builds a `/houses/{houseId}/materials/{materialId}` update payload omitting immutable `createdAt`.
   */
  fun buildMaterialUpdateDoc(
    houseId: String,
    uid: String,
    swatch: SampledMaterialSwatchDto,
    swatchStoragePath: String?,
    serverTimestamp: Any,
  ): Map<String, Any?> =
    buildMaterialMutableFields(houseId, uid, swatch, swatchStoragePath, serverTimestamp)

  private fun buildMaterialMutableFields(
    houseId: String,
    uid: String,
    swatch: SampledMaterialSwatchDto,
    swatchStoragePath: String?,
    serverTimestamp: Any,
  ): Map<String, Any?> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
      "Invalid houseId."
    }
    val safeName = DeepLinkContract.sanitizeLabel(swatch.name, maxLength = 80)
      ?: swatch.category.displayName
    val safeCategory = swatch.category.wireValue.take(40)
    val safeBaseHex = normalizeHexColor(swatch.baseColorHex)
    val safeSecondaryHex = swatch.secondaryColorHex
      ?.takeIf { HEX_COLOR_PATTERN.matches(it.trim()) }
      ?.trim()
      ?.lowercase(Locale.US)
    val safeRoughness = if (swatch.roughness.isFinite()) swatch.roughness.coerceIn(0.0, 1.0) else 0.65
    val safeMetalness = if (swatch.metalness.isFinite()) swatch.metalness.coerceIn(0.0, 1.0) else 0.0
    val safeRepeatW = if (swatch.repeatWidthIn.isFinite() && swatch.repeatWidthIn > 0.0) {
      swatch.repeatWidthIn.coerceIn(0.5, 600.0)
    } else {
      8.0
    }
    val safeRepeatH = if (swatch.repeatHeightIn.isFinite() && swatch.repeatHeightIn > 0.0) {
      swatch.repeatHeightIn.coerceIn(0.5, 600.0)
    } else {
      8.0
    }
    val validatedPath = swatchStoragePath?.takeIf { isValidSwatchStoragePath(it, safeHouseId) }
    val provenance = buildMap<String, Any> {
      put("source", "android_arcore_sampler")
      put("confidence", if (swatch.confidence.isFinite()) swatch.confidence.coerceIn(0.0, 1.0) else 0.8)
      swatch.targetWallId?.let { put("targetWallId", it.name.lowercase(Locale.US)) }
    }

    return mapOf(
      "name" to safeName,
      "category" to safeCategory,
      "baseColorHex" to safeBaseHex,
      "secondaryColorHex" to safeSecondaryHex,
      "roughness" to safeRoughness,
      "metalness" to safeMetalness,
      "repeatWidthIn" to safeRepeatW,
      "repeatHeightIn" to safeRepeatH,
      "swatchStoragePath" to validatedPath,
      "provenance" to provenance,
      "updatedByUid" to safeUid,
      "updatedAt" to serverTimestamp,
    )
  }

  fun parseHouseSummary(
    houseId: String,
    data: Map<String, Any?>?,
    uid: String,
  ): HouseSummary? {
    if (data == null || houseId.isBlank()) return null
    val members = data["members"] as? Map<*, *> ?: return null
    val memberEntry = members[uid] as? Map<*, *> ?: return null
    val role = HouseRole.fromWireValue(memberEntry["role"] as? String) ?: return null
    val name = sanitizeHouseName(data["name"] as? String, fallback = "Shared House")
    val defaultFloor = DeepLinkContract.sanitizeIdentifier(
      data["activeDefaultFloorId"] as? String,
      maxLength = 128,
    ) ?: DEFAULT_FLOOR_ID
    return HouseSummary(
      houseId = houseId,
      name = name,
      role = role,
      defaultFloorId = defaultFloor,
    )
  }

  private fun jsonElementToNative(element: JsonElement): Any? =
    when (element) {
      JsonNull -> null
      is JsonObject -> element.entries.associate { (k, v) -> k to jsonElementToNative(v) }
      is JsonArray -> element.map { jsonElementToNative(it) }
      is JsonPrimitive -> when {
        element.isString -> element.content
        element.booleanOrNull != null -> element.booleanOrNull
        element.longOrNull != null -> element.longOrNull
        element.doubleOrNull != null -> element.doubleOrNull
        else -> element.content
      }
    }
}

/**
 * Cloud Firestore implementation with offline disk persistence enabled by default in Android SDK.
 */
class FirestoreHouseSyncRepository(
  private val appContext: Context,
) : HouseSyncRepository {

  private val createdScanKeys: MutableSet<String> = Collections.synchronizedSet(mutableSetOf())
  private val createdMaterialKeys: MutableSet<String> = Collections.synchronizedSet(mutableSetOf())

  private fun getStorageOrNull(): FirebaseStorage? {
    if (FirebaseApp.getApps(appContext).isEmpty()) {
      runCatching { FirebaseApp.initializeApp(appContext) }
    }
    if (FirebaseApp.getApps(appContext).isEmpty()) return null
    return runCatching { FirebaseStorage.getInstance() }.getOrNull()
  }

  private fun getDbOrNull(): FirebaseFirestore? {
    if (FirebaseApp.getApps(appContext).isEmpty()) {
      runCatching { FirebaseApp.initializeApp(appContext) }
    }
    if (FirebaseApp.getApps(appContext).isEmpty()) return null
    return runCatching { FirebaseFirestore.getInstance() }.getOrNull()
  }

  override suspend fun listUserHouses(uid: String): Result<List<HouseSummary>> =
    runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val snapshot = db.collection("houses")
        .whereArrayContains("memberUids", uid)
        .get()
        .await()
      snapshot.documents
        .mapNotNull { doc -> FirestoreHousePayloads.parseHouseSummary(doc.id, doc.data, uid) }
        .sortedWith(
          compareByDescending<HouseSummary> { it.canEditAndScan }
            .thenBy { it.role.ordinal }
            .thenBy { it.name.lowercase() },
        )
    }

  override suspend fun listFloors(houseId: String): Result<List<FloorSummary>> =
    runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
        "Invalid house id."
      }
      db.collection("houses").document(safeHouseId).collection("floors")
        .get()
        .await()
        .documents
        .mapNotNull { doc -> FirestoreHousePayloads.parseFloorSummary(doc.id, doc.data) }
        .sortedWith(compareBy<FloorSummary> { it.levelIndex }.thenBy { it.name.lowercase() })
    }

  override suspend fun listRooms(houseId: String): Result<List<RoomSummary>> =
    runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
        "Invalid house id."
      }
      db.collection("houses").document(safeHouseId).collection("rooms")
        .get()
        .await()
        .documents
        .mapNotNull { doc -> FirestoreHousePayloads.parseRoomSummary(doc.id, doc.data) }
        .sortedWith(compareBy<RoomSummary> { it.floorId }.thenBy { it.name.lowercase() })
    }

  override suspend fun createFloor(
    houseId: String,
    role: HouseRole,
    name: String,
    levelIndex: Int,
    defaultCeilingHeightIn: Double,
  ): Result<FloorSummary> {
    FirestoreHousePayloads.writeAccessError(role, "add floors")?.let { return Result.failure(it) }
    return runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
        "Invalid house id."
      }
      val houseRef = db.collection("houses").document(safeHouseId)
      val houseSnap = houseRef.get().await()
      val currentOrder = (houseSnap.get("floorOrder") as? List<*>).orEmpty()
      require(currentOrder.size < FirestoreHousePayloads.MAX_FLOORS_PER_HOUSE) {
        "This house already has the maximum of ${FirestoreHousePayloads.MAX_FLOORS_PER_HOUSE} floors."
      }

      val floorId = "floor_${UUID.randomUUID().toString().replace("-", "").take(12)}"
      val serverTs = FieldValue.serverTimestamp()
      val floorDoc = FirestoreHousePayloads.buildFloorDoc(
        name = name,
        levelIndex = levelIndex,
        defaultCeilingHeightIn = defaultCeilingHeightIn,
        serverTimestamp = serverTs,
      )
      val floorRef = houseRef.collection("floors").document(floorId)
      db.batch().apply {
        set(floorRef, floorDoc)
        update(
          houseRef,
          mapOf(
            "floorOrder" to FieldValue.arrayUnion(floorId),
            "updatedAt" to serverTs,
          ),
        )
      }.commit().await()

      FloorSummary(
        floorId = floorId,
        name = floorDoc["name"] as String,
        levelIndex = floorDoc["levelIndex"] as Int,
        defaultCeilingHeightIn = floorDoc["defaultCeilingHeightIn"] as Double,
      )
    }
  }

  override suspend fun createRoom(
    houseId: String,
    role: HouseRole,
    uid: String,
    floorId: String,
    name: String,
    roomType: String,
    dims: RoomDimsIn,
  ): Result<RoomSummary> {
    FirestoreHousePayloads.writeAccessError(role, "add rooms")?.let { return Result.failure(it) }
    return runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
        "Invalid house id."
      }
      val roomId = "room_${UUID.randomUUID().toString().replace("-", "").take(12)}"
      val roomDoc = FirestoreHousePayloads.buildNewRoomDoc(
        uid = uid,
        floorId = floorId,
        name = name,
        roomType = roomType,
        dims = dims,
        serverTimestamp = FieldValue.serverTimestamp(),
      )
      db.collection("houses").document(safeHouseId)
        .collection("rooms").document(roomId)
        .set(roomDoc)
        .await()

      RoomSummary(
        roomId = roomId,
        floorId = roomDoc["floorId"] as String,
        name = roomDoc["name"] as String,
        roomType = roomDoc["roomType"] as String,
        widthIn = dims.width,
        lengthIn = dims.length,
        ceilingHIn = dims.ceilingH,
        kneeWallHIn = dims.kneeWallH,
      )
    }
  }

  override suspend fun createDefaultHouse(
    uid: String,
    displayName: String,
    houseName: String,
    defaultCeilingHeightIn: Double,
  ): Result<HouseSummary> =
    runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val houseId = "house_${UUID.randomUUID().toString().replace("-", "").take(12)}"
      val nowTs = Timestamp.now()
      val serverTs = FieldValue.serverTimestamp()

      val houseDoc = FirestoreHousePayloads.buildNewHouseDoc(
        uid = uid,
        displayName = displayName,
        houseName = houseName,
        joinedAt = nowTs,
        serverTimestamp = serverTs,
      )
      val floorDoc = FirestoreHousePayloads.buildDefaultFloorDoc(
        defaultCeilingHeightIn = defaultCeilingHeightIn,
        serverTimestamp = serverTs,
      )
      val roomDoc = FirestoreHousePayloads.buildDefaultRoomDoc(
        uid = uid,
        serverTimestamp = serverTs,
      )

      val houseRef = db.collection("houses").document(houseId)
      val floorRef = houseRef.collection("floors").document(FirestoreHousePayloads.DEFAULT_FLOOR_ID)
      val roomRef = houseRef.collection("rooms").document(FirestoreHousePayloads.DEFAULT_ROOM_ID)

      db.batch().apply {
        set(houseRef, houseDoc)
        set(floorRef, floorDoc)
        set(roomRef, roomDoc)
      }.commit().await()

      HouseSummary(
        houseId = houseId,
        name = houseDoc["name"] as String,
        role = HouseRole.OWNER,
        defaultFloorId = FirestoreHousePayloads.DEFAULT_FLOOR_ID,
      )
    }

  override suspend fun uploadMaterialSwatch(
    houseId: String,
    role: HouseRole,
    uid: String,
    swatch: SampledMaterialSwatchDto,
  ): Result<SampledMaterialSwatchDto> {
    FirestoreHousePayloads.writeAccessError(role, "upload material swatches")
      ?.let { return Result.failure(it) }
    return runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val safeHouseId = requireNotNull(DeepLinkContract.sanitizeIdentifier(houseId, 128)) {
        "Invalid house id."
      }
      val safeSwatchId = FirestoreHousePayloads.sanitizeSwatchId(swatch.id)
        ?: "swatch_${UUID.randomUUID().toString().replace("-", "").take(12)}"

      var storagePath: String? = swatch.swatchStoragePath?.takeIf {
        FirestoreHousePayloads.isValidSwatchStoragePath(it, safeHouseId)
      }

      if (!swatch.inlineWebpBase64.isNullOrBlank()) {
        val webpBytes = FirestoreHousePayloads.decodeAndValidateSwatchWebp(swatch.inlineWebpBase64)
        val targetPath = FirestoreHousePayloads.buildSwatchStoragePath(safeHouseId, safeSwatchId)
        val storage = getStorageOrNull()
          ?: error("Firebase Storage is not initialized for this build.")
        val metadata = StorageMetadata.Builder()
          .setContentType("image/webp")
          .build()
        storage.reference.child(targetPath).putBytes(webpBytes, metadata).await()
        storagePath = targetPath
      }

      val serverTs = FieldValue.serverTimestamp()
      val createDoc = FirestoreHousePayloads.buildMaterialDoc(
        houseId = safeHouseId,
        uid = uid,
        swatch = swatch,
        swatchStoragePath = storagePath,
        serverTimestamp = serverTs,
      )
      val updateDoc = FirestoreHousePayloads.buildMaterialUpdateDoc(
        houseId = safeHouseId,
        uid = uid,
        swatch = swatch,
        swatchStoragePath = storagePath,
        serverTimestamp = serverTs,
      )

      val docRef = db.collection("houses")
        .document(safeHouseId)
        .collection("materials")
        .document(safeSwatchId)
      val matKey = "$safeHouseId/$safeSwatchId"
      val existing = runCatching { docRef.get().await() }.getOrNull()

      if ((existing != null && existing.exists()) || matKey in createdMaterialKeys) {
        try {
          docRef.update(updateDoc).await()
        } catch (err: FirebaseFirestoreException) {
          if (err.code == FirebaseFirestoreException.Code.NOT_FOUND) {
            docRef.set(createDoc).await()
          } else {
            throw err
          }
        }
        createdMaterialKeys.add(matKey)
      } else {
        docRef.set(createDoc).await()
        createdMaterialKeys.add(matKey)
      }

      swatch.copy(
        id = safeSwatchId,
        swatchStoragePath = storagePath,
        inlineWebpBase64 = null,
      )
    }
  }

  override suspend fun uploadScanBundle(
    uid: String,
    house: HouseSummary,
    floorId: String,
    roomId: String,
    bundle: RoomScanBundle,
    tapeCalibrated: Boolean,
  ): Result<UploadedScanRecord> {
    if (!house.canEditAndScan) {
      return Result.failure(
        SecurityException("Viewer role is read-only; select an Owner or Editor house to save scans."),
      )
    }
    return runCatching {
      val db = getDbOrNull() ?: error("Cloud Firestore is not initialized for this build.")
      val rawScanId = bundle.scanId?.takeIf { it.isNotBlank() }
        ?: "scan_${UUID.randomUUID().toString().replace("-", "").take(12)}"
      val safeScanId = DeepLinkContract.sanitizeIdentifier(rawScanId, maxLength = 64)
        ?: "scan_${UUID.randomUUID().toString().replace("-", "").take(12)}"
      val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128)
        ?: house.defaultFloorId
      val safeRoomId = DeepLinkContract.sanitizeIdentifier(roomId, maxLength = 128)
        ?: FirestoreHousePayloads.DEFAULT_ROOM_ID

      val serverTs = FieldValue.serverTimestamp()
      val effectiveTapeCalibrated = tapeCalibrated || bundle.tapeCalibrated == true
      val createPayload = FirestoreHousePayloads.buildScanDoc(
        uid = uid,
        floorId = safeFloorId,
        roomId = safeRoomId,
        bundle = bundle,
        tapeCalibrated = effectiveTapeCalibrated,
        loopClosureErrorIn = bundle.loopClosureErrorIn,
        serverTimestamp = serverTs,
      )
      val updatePayload = FirestoreHousePayloads.buildScanUpdateDoc(
        floorId = safeFloorId,
        roomId = safeRoomId,
        bundle = bundle,
        tapeCalibrated = effectiveTapeCalibrated,
        loopClosureErrorIn = bundle.loopClosureErrorIn,
        serverTimestamp = serverTs,
      )

      val docRef = db.collection("houses")
        .document(house.houseId)
        .collection("scans")
        .document(safeScanId)
      val scanKey = "${house.houseId}/$safeScanId"
      val existing = runCatching { docRef.get().await() }.getOrNull()

      if ((existing != null && existing.exists()) || scanKey in createdScanKeys) {
        try {
          docRef.update(updatePayload).await()
        } catch (err: FirebaseFirestoreException) {
          if (err.code == FirebaseFirestoreException.Code.NOT_FOUND) {
            docRef.set(createPayload).await()
          } else {
            throw err
          }
        }
        createdScanKeys.add(scanKey)
      } else {
        docRef.set(createPayload).await()
        createdScanKeys.add(scanKey)
      }

      UploadedScanRecord(
        houseId = house.houseId,
        floorId = safeFloorId,
        roomId = safeRoomId,
        scanId = safeScanId,
      )
    }
  }
}
