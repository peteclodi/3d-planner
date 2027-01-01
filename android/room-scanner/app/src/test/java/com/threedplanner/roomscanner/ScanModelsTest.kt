package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.model.CameraIntrinsicsDto
import com.threedplanner.roomscanner.model.CameraPoseDto
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.HingeSide
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoomScanJson
import com.threedplanner.roomscanner.model.RoughFeatureHintDto
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedBaseboard
import com.threedplanner.roomscanner.model.SolvedFeature
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ScanModelsTest {

  @Test
  fun roomScanBundle_serializesExactRoomVisionV1KeysAndOmitsNullOptionals() {
    val bundle = RoomScanBundle(
      scanId = "scan_abc123",
      createdAt = "2026-12-29T03:00:00Z",
      sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
      deviceModel = "Google Pixel 10a",
      roomDimsIn = RoomDimsIn(width = 118.5, length = 148.0, ceilingH = 96.0, kneeWallH = 60.0),
      walls = listOf(
        SolvedWall(
          wallId = WallId.SOUTH,
          wallWidthIn = 148.0,
          wallHeightIn = 60.0,
          scalePxPerIn = 10.0,
          reprojectionErrorPx = 0.42,
          depthCoverageRatio = 0.78,
          detectorUsed = "gemini+edge_depth",
          baseboard = SolvedBaseboard(heightIn = 4.5, protrusionIn = 0.625, confidence = 0.94),
          features = listOf(
            SolvedFeature(
              id = "gb_1",
              kind = ScanFeatureKind.GLASS_BLOCK_WINDOW,
              label = "Glass Block Window",
              offsetIn = 12.5,
              widthIn = 24.0,
              heightIn = 24.0,
              bottomIn = 22.0,
              depthDeltaIn = -4.0,
              trimWidthIn = 0.0,
              gridCols = 4,
              gridRows = 4,
              confidence = 0.91,
            ),
            SolvedFeature(
              id = "door_1",
              kind = ScanFeatureKind.CLOSET_DOOR,
              offsetIn = 52.0,
              widthIn = 28.0,
              heightIn = 56.0,
              bottomIn = 0.0,
              hingeSide = HingeSide.RIGHT,
              confidence = 0.88,
            ),
          ),
          warnings = listOf("Partial occlusion near floor"),
        ),
      ),
    )

    val jsonText = RoomScanJson.compact.encodeToString(RoomScanBundle.serializer(), bundle)
    val root = RoomScanJson.compact.parseToJsonElement(jsonText).jsonObject

    assertEquals(1, root["schemaVersion"]?.jsonPrimitive?.content?.toInt())
    assertEquals("arcore_depth_fused", root["sourceMode"]?.jsonPrimitive?.content)
    assertEquals("scan_abc123", root["scanId"]?.jsonPrimitive?.content)

    val dims = root["roomDimsIn"]!!.jsonObject
    assertEquals(118.5, dims["width"]!!.jsonPrimitive.content.toDouble(), 0.001)
    assertEquals(148.0, dims["length"]!!.jsonPrimitive.content.toDouble(), 0.001)
    assertEquals(96.0, dims["ceilingH"]!!.jsonPrimitive.content.toDouble(), 0.001)
    assertEquals(60.0, dims["kneeWallH"]!!.jsonPrimitive.content.toDouble(), 0.001)

    val wallObj = (root["walls"] as JsonArray).first().jsonObject
    assertEquals("south", wallObj["wallId"]!!.jsonPrimitive.content)
    val features = wallObj["features"] as JsonArray
    val gb = features[0].jsonObject
    assertEquals("glass_block_window", gb["kind"]!!.jsonPrimitive.content)
    assertEquals(4, gb["gridCols"]!!.jsonPrimitive.content.toInt())
    assertFalse("Optional null hingeSide must be omitted", gb.containsKey("hingeSide"))

    val door = features[1].jsonObject
    assertEquals("closet_door", door["kind"]!!.jsonPrimitive.content)
    assertEquals("right", door["hingeSide"]!!.jsonPrimitive.content)
    assertFalse("Optional null label must be omitted", door.containsKey("label"))

    val roundTrip = RoomScanJson.compact.decodeFromString(RoomScanBundle.serializer(), jsonText)
    assertEquals(bundle, roundTrip)
  }

  @Test
  fun solvedWall_allowsNullBaseboardAndIgnoresUnknownFields() {
    val raw = """
      {
        "wallId": "north",
        "wallWidthIn": 144,
        "wallHeightIn": 96,
        "scalePxPerIn": 10,
        "reprojectionErrorPx": 0.3,
        "baseboard": null,
        "features": [
          {
            "id": "entry_1",
            "kind": "door",
            "offsetIn": 24,
            "widthIn": 32,
            "heightIn": 80,
            "bottomIn": 0,
            "confidence": 0.95,
            "futureExtraField": "ignored"
          }
        ]
      }
    """.trimIndent()

    val decoded = RoomScanJson.compact.decodeFromString(SolvedWall.serializer(), raw)
    assertEquals(WallId.NORTH, decoded.wallId)
    assertNull(decoded.baseboard)
    assertEquals(ScanFeatureKind.DOOR, decoded.features.single().kind)
  }

  @Test
  fun wallSolveMetadataAndHandoffResponse_roundTrip() {
    val meta = WallSolveMetadata(
      wallId = WallId.WEST,
      wallWidthIn = 120.0,
      wallHeightIn = 96.0,
      roomDimsIn = RoomDimsIn(120.0, 144.0, 96.0),
      intrinsics = CameraIntrinsicsDto(1250.0, 1252.0, 960.0, 540.0, 1920, 1080),
      cameraPose = CameraPoseDto(
        position = listOf(0.0, 1.2, 2.5),
        rotationQuaternion = listOf(0.0, 0.0, 0.0, 1.0),
        gravityInCamera = listOf(0.0, -1.0, 0.0),
        pitchDeg = 0.5,
        rollDeg = -0.3,
      ),
      wallCornerPixels = listOf(
        Point2DDto(100.0, 100.0),
        Point2DDto(1800.0, 100.0),
        Point2DDto(1800.0, 980.0),
        Point2DDto(100.0, 980.0),
      ),
      roughHints = listOf(RoughFeatureHintDto(ScanFeatureKind.WINDOW, 0.45, 0.38, "Exterior Window")),
      allowGemini = false,
      sourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
      depthCoverageRatio = 0.72,
      depthWidth = 160,
      depthHeight = 90,
    )

    val encoded = RoomScanJson.compact.encodeToString(WallSolveMetadata.serializer(), meta)
    assertTrue(encoded.contains("\"allowGemini\":false"))
    assertTrue(encoded.contains("\"wallId\":\"west\""))
    val decoded = RoomScanJson.compact.decodeFromString(WallSolveMetadata.serializer(), encoded)
    assertEquals(meta, decoded)

    val handoff = RoomScanJson.compact.decodeFromString(
      HandoffResponse.serializer(),
      """{"code":"A7K9M2","ttlSeconds":900}""",
    )
    assertEquals("A7K9M2", handoff.code)
    assertEquals(900, handoff.ttlSeconds)
  }
}
