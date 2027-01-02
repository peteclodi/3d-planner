package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.security.DeepLinkContract
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeepLinkContractTest {

  @Test
  fun parseIncomingDeepLink_acceptsCustomSchemeWithFullRoomContext() {
    val link = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?houseId=house-42&floorId=floor-2&roomId=master-bed&roomName=Primary+Bedroom" +
        "&wallId=south&widthIn=118.5&lengthIn=156&ceilingHIn=96&kneeWallHIn=58" +
        "&returnOrigin=https%3A%2F%2Fthree-d-planner-c9d93.web.app",
    )
    assertNotNull(link)
    assertEquals("house-42", link!!.houseId)
    assertEquals("floor-2", link.floorId)
    assertEquals("master-bed", link.roomId)
    assertEquals("Primary Bedroom", link.roomName)
    assertEquals("Primary Bedroom", link.displayRoomName)
    assertEquals(WallId.SOUTH, link.wallId)
    assertEquals(118.5, link.widthIn!!, 1e-4)
    assertEquals(156.0, link.lengthIn!!, 1e-4)
    assertEquals(96.0, link.ceilingHIn!!, 1e-4)
    assertEquals(58.0, link.kneeWallHIn!!, 1e-4)
    assertFalse(link.clearKneeWall)
    assertEquals("https://three-d-planner-c9d93.web.app", link.returnOrigin)
  }

  @Test
  fun parseIncomingDeepLink_acceptsVerifiedHttpsAppLinkAndRejectsOtherPaths() {
    val valid = DeepLinkContract.parseIncomingDeepLink(
      "https://three-d-planner-c9d93.web.app/app/scan?roomId=default-room&roomName=Guest%20Room" +
        "&wallId=east&widthIn=108&lengthIn=144&ceilingHIn=108&kneeWallHIn=0" +
        "&returnOrigin=http%3A%2F%2F127.0.0.1%3A4310",
    )
    assertNotNull(valid)
    assertEquals("default-room", valid!!.roomId)
    assertEquals("Guest Room", valid.roomName)
    assertEquals(WallId.EAST, valid.wallId)
    assertEquals(108.0, valid.widthIn!!, 1e-4)
    assertNull(valid.kneeWallHIn)
    assertTrue(valid.clearKneeWall)
    assertEquals("http://127.0.0.1:4310", valid.returnOrigin)

    // Root '/' and '/downloads' must NOT be treated as incoming scan deep links
    assertNull(DeepLinkContract.parseIncomingDeepLink("https://three-d-planner-c9d93.web.app/?handoffCode=AB3K7M"))
    assertNull(DeepLinkContract.parseIncomingDeepLink("https://three-d-planner-c9d93.web.app/downloads?handoff=1"))
    assertNull(DeepLinkContract.parseIncomingDeepLink("http://three-d-planner-c9d93.web.app/app/scan?widthIn=120"))
    assertNull(DeepLinkContract.parseIncomingDeepLink("https://evil.example/app/scan?widthIn=120"))
  }

  @Test
  fun validateReturnOrigin_blocksOpenRedirectsAndAllowsProductionAndLoopback() {
    val fallback = "https://three-d-planner-c9d93.web.app"

    // Allowed origins
    assertEquals(
      "https://three-d-planner-c9d93.web.app",
      DeepLinkContract.validateReturnOrigin("https://three-d-planner-c9d93.web.app/", fallback),
    )
    assertEquals(
      "https://three-d-planner-c9d93.firebaseapp.com",
      DeepLinkContract.validateReturnOrigin("https://three-d-planner-c9d93.firebaseapp.com:443", fallback),
    )
    assertEquals(
      "http://localhost:4300",
      DeepLinkContract.validateReturnOrigin("http://localhost:4300", fallback),
    )
    assertEquals(
      "http://127.0.0.1:4600",
      DeepLinkContract.validateReturnOrigin("http://127.0.0.1:4600/", fallback),
    )

    // Disallowed CWE-601 open-redirect attack vectors -> must fall back safely
    val attacks = listOf(
      "https://evil.example",
      "https://three-d-planner-c9d93.web.app.evil.example",
      "https://three-d-planner-c9d93.web.app@evil.example",
      "http://three-d-planner-c9d93.web.app",
      "https://three-d-planner-c9d93.web.app:8443",
      "https://three-d-planner-c9d93.web.app/phish?next=evil",
      "javascript:alert(1)",
      "intent://evil.example#Intent;scheme=https;end",
      "data:text/html,<script>alert(1)</script>",
      "",
      null,
    )
    for (attack in attacks) {
      assertEquals(
        "Untrusted returnOrigin '$attack' must fall back safely",
        fallback,
        DeepLinkContract.validateReturnOrigin(attack, fallback),
      )
    }
  }

  @Test
  fun sanitizeAndBoundsValidation_stripsControlCharsAndDropsOutOfRangeDimensions() {
    val link = DeepLinkContract.parseIncomingDeepLink(
      "threedplanner://scan?roomId=room%00%0A<script>_1&roomName=%07Attic%09%20%20< Loft >" +
        "&widthIn=999&lengthIn=20&ceilingHIn=NaN&kneeWallHIn=200&wallId=ceiling" +
        "&returnOrigin=https%3A%2F%2Fattacker.invalid",
    )
    assertNotNull(link)
    assertEquals("roomscript_1", link!!.roomId)
    assertEquals("Attic Loft", link.roomName)
    assertNull(link.wallId)
    assertNull(link.widthIn)
    assertNull(link.lengthIn)
    assertNull(link.ceilingHIn)
    assertNull(link.kneeWallHIn)
    assertEquals(DeepLinkContract.DEFAULT_RETURN_ORIGIN, link.returnOrigin)
  }

  @Test
  fun buildReturnWebUrl_normalizesCrockfordCodeAndEncodesRoomContext() {
    val url = DeepLinkContract.buildReturnWebUrl(
      rawHandoffCode = "ab3-k7m",
      returnOrigin = "https://evil.example",
      roomId = "room-1",
      houseId = "house-a",
      floorId = "floor-2",
      fallbackReturnOrigin = "https://three-d-planner-c9d93.web.app",
    )
    assertEquals(
      "https://three-d-planner-c9d93.web.app/?handoffCode=AB3K7M&roomId=room-1&houseId=house-a&floorId=floor-2",
      url,
    )

    val urlWithScanId = DeepLinkContract.buildReturnWebUrl(
      rawHandoffCode = "AB3K7M",
      returnOrigin = "https://three-d-planner-c9d93.web.app",
      roomId = "room-main",
      houseId = "house_abc123",
      floorId = "floor-main",
      scanId = "scan_xyz789",
    )
    assertEquals(
      "https://three-d-planner-c9d93.web.app/?handoffCode=AB3K7M&roomId=room-main&houseId=house_abc123&floorId=floor-main&scanId=scan_xyz789",
      urlWithScanId,
    )

    // Invalid handoff code fails closed
    assertNull(
      DeepLinkContract.buildReturnWebUrl(
        rawHandoffCode = "BAD",
        returnOrigin = "https://three-d-planner-c9d93.web.app",
      ),
    )
  }

  @Test
  fun formatFeetAndInches_handlesWholeFractionalAndCarryBoundaries() {
    assertEquals("10' 0\"", DeepLinkContract.formatFeetAndInches(120.0))
    assertEquals("12' 0\"", DeepLinkContract.formatFeetAndInches(144.0))
    assertEquals("8' 0\"", DeepLinkContract.formatFeetAndInches(96.0))
    assertEquals("9' 10.5\"", DeepLinkContract.formatFeetAndInches(118.5))
    assertEquals("10' 0\"", DeepLinkContract.formatFeetAndInches(119.98))
    assertEquals("120", DeepLinkContract.formatDimensionInput(120.0))
    assertEquals("118.5", DeepLinkContract.formatDimensionInput(118.5))
  }
}
