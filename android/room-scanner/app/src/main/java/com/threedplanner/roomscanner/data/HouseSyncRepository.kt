package com.threedplanner.roomscanner.data

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.threedplanner.roomscanner.auth.HouseRole
import com.threedplanner.roomscanner.auth.sanitizeAuthDisplayName
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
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
import java.util.Collections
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

interface HouseSyncRepository {
  suspend fun listUserHouses(uid: String): Result<List<HouseSummary>>

  suspend fun createDefaultHouse(
    uid: String,
    displayName: String,
    houseName: String = "My House",
    defaultCeilingHeightIn: Double = 96.0,
  ): Result<HouseSummary>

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

  fun buildScanDoc(
    uid: String,
    floorId: String,
    roomId: String,
    bundle: RoomScanBundle,
    tapeCalibrated: Boolean = false,
    loopClosureErrorIn: Double? = null,
    serverTimestamp: Any,
  ): Map<String, Any?> {
    val safeUid = uid.trim().take(128)
    require(safeUid.isNotEmpty()) { "Authenticated uid is required." }
    val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128) ?: DEFAULT_FLOOR_ID
    val safeRoomId = DeepLinkContract.sanitizeIdentifier(roomId, maxLength = 128) ?: DEFAULT_ROOM_ID
    val bundleMap = roomScanBundleToMap(bundle)
    val sourceModeWire = (bundleMap["sourceMode"] as? String)?.take(40) ?: "arcore_depth_fused"
    val safeDeviceModel = sanitizeAuthDisplayName(bundle.deviceModel, fallback = "Android ARCore").take(80)
    val safeLoopClosure = loopClosureErrorIn?.takeIf { it.isFinite() && it in -10000.0..10000.0 }

    return mapOf(
      "roomId" to safeRoomId,
      "floorId" to safeFloorId,
      "sourceMode" to sourceModeWire,
      "deviceModel" to safeDeviceModel,
      "loopClosureErrorIn" to safeLoopClosure,
      "tapeCalibrated" to tapeCalibrated,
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
    tapeCalibrated: Boolean = false,
    loopClosureErrorIn: Double? = null,
    serverTimestamp: Any,
  ): Map<String, Any?> {
    val safeFloorId = DeepLinkContract.sanitizeIdentifier(floorId, maxLength = 128) ?: DEFAULT_FLOOR_ID
    val safeRoomId = DeepLinkContract.sanitizeIdentifier(roomId, maxLength = 128) ?: DEFAULT_ROOM_ID
    val bundleMap = roomScanBundleToMap(bundle)
    val sourceModeWire = (bundleMap["sourceMode"] as? String)?.take(40) ?: "arcore_depth_fused"
    val safeDeviceModel = sanitizeAuthDisplayName(bundle.deviceModel, fallback = "Android ARCore").take(80)
    val safeLoopClosure = loopClosureErrorIn?.takeIf { it.isFinite() && it in -10000.0..10000.0 }

    return mapOf(
      "roomId" to safeRoomId,
      "floorId" to safeFloorId,
      "sourceMode" to sourceModeWire,
      "deviceModel" to safeDeviceModel,
      "loopClosureErrorIn" to safeLoopClosure,
      "tapeCalibrated" to tapeCalibrated,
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
      val createPayload = FirestoreHousePayloads.buildScanDoc(
        uid = uid,
        floorId = safeFloorId,
        roomId = safeRoomId,
        bundle = bundle,
        tapeCalibrated = tapeCalibrated,
        loopClosureErrorIn = null,
        serverTimestamp = serverTs,
      )
      val updatePayload = FirestoreHousePayloads.buildScanUpdateDoc(
        floorId = safeFloorId,
        roomId = safeRoomId,
        bundle = bundle,
        tapeCalibrated = tapeCalibrated,
        loopClosureErrorIn = null,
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
