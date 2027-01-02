package com.threedplanner.roomscanner

import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.NormalizedRect
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import kotlin.math.abs

class DepthFrameEncoderTest {

  @Test
  fun evaluateDfmWarmup_locksBelow60PercentAndUnlocksAtOrAbove60Percent() {
    val fullRoi = NormalizedRect(0f, 0f, 1f, 1f)

    // 59 high-confidence pixels (value 128..255, testing unsigned byte semantics!) + 41 low-conf
    val belowBytes = ByteArray(100) { idx ->
      if (idx < 59) 200.toByte() else 127.toByte()
    }
    val below = DepthFrameEncoder.evaluateDfmWarmup(
      confidenceBytes = belowBytes,
      width = 10,
      height = 10,
      roi = fullRoi,
    )
    assertFalse("59% coverage must keep capture locked", below.isReady)
    assertEquals(0.59, below.coverageRatio, 0.0001)
    assertEquals(59, below.percent)
    assertTrue(below.guidanceMessage.contains("59%"))

    // Exactly 60% high-confidence including boundary unsigned value 128 (-128 signed Byte)
    val exactBytes = ByteArray(100) { idx ->
      if (idx < 60) 128.toByte() else 0.toByte()
    }
    val exact = DepthFrameEncoder.evaluateDfmWarmup(
      confidenceBytes = exactBytes,
      width = 10,
      height = 10,
      roi = fullRoi,
    )
    assertTrue("60% coverage at C >= 128 must unlock capture", exact.isReady)
    assertEquals(0.60, exact.coverageRatio, 0.0001)
    assertEquals(60, exact.validPixelCount)
    assertEquals(100, exact.totalRoiPixels)
  }

  @Test
  fun evaluateDfmWarmup_respectsRowStridePixelStrideAndWallRoi() {
    // 4x4 logical image with pixelStride=2 and rowStride=10 (2 trailing padding bytes per row)
    val width = 4
    val height = 4
    val pixelStride = 2
    val rowStride = 10
    val raw = ByteArray(height * rowStride)
    // Fill border pixels with 0, center 2x2 ROI (1..2, 1..2) with 255
    for (y in 1..2) {
      for (x in 1..2) {
        raw[y * rowStride + x * pixelStride] = 255.toByte()
      }
    }

    val status = DepthFrameEncoder.evaluateDfmWarmup(
      confidenceBytes = raw,
      width = width,
      height = height,
      rowStride = rowStride,
      pixelStride = pixelStride,
      roi = NormalizedRect(0.25f, 0.25f, 0.75f, 0.75f),
    )
    assertTrue(status.isReady)
    assertEquals(1.0, status.coverageRatio, 0.0001)
    assertEquals(4, status.validPixelCount)
  }

  @Test
  fun packRawDepth16Le_stripsPaddingAndPreservesLittleEndianMillimeters() {
    // 2x2 uint16 image with rowStride=6 (2 bytes padding at end of each row)
    val buffer = ByteBuffer.allocate(12)
    // Row 0: 1500 mm (0x05DC -> DC 05), 2500 mm (0x09C4 -> C4 09), pad AA BB
    buffer.put(byteArrayOf(0xDC.toByte(), 0x05, 0xC4.toByte(), 0x09, 0xAA.toByte(), 0xBB.toByte()))
    // Row 1: 0 mm (invalid), 3210 mm (0x0C8A -> 8A 0C), pad CC DD
    buffer.put(byteArrayOf(0x00, 0x00, 0x8A.toByte(), 0x0C, 0xCC.toByte(), 0xDD.toByte()))
    buffer.flip()

    val packed = DepthFrameEncoder.packRawDepth16Le(
      depthBuffer = buffer,
      width = 2,
      height = 2,
      rowStride = 6,
      pixelStride = 2,
    )
    val expected = DepthFrameEncoder.packMillimetersToLeBytes(intArrayOf(1500, 2500, 0, 3210))
    assertArrayEquals(expected, packed)
  }

  @Test
  fun computeTargetDimensions_clampsTo2048WithoutUpscaling() {
    assertEquals(1920 to 1080, DepthFrameEncoder.computeTargetDimensions(1920, 1080))
    assertEquals(2048 to 1536, DepthFrameEncoder.computeTargetDimensions(4096, 3072))
    assertEquals(1024 to 2048, DepthFrameEncoder.computeTargetDimensions(2000, 4000))
  }

  @Test
  fun validatePerimeter_enforcesRoomVisionV1Bounds() {
    assertTrue(DepthFrameEncoder.validatePerimeter(120.0, 144.0, 96.0, 60.0).isEmpty())
    assertTrue(DepthFrameEncoder.validatePerimeter(48.0, 72.0, 96.0, null).isEmpty())
    assertTrue(DepthFrameEncoder.validatePerimeter(300.0, 420.0, 144.0, 48.0).isEmpty())

    val errors = DepthFrameEncoder.validatePerimeter(20.0, 500.0, 48.0, 200.0)
    assertEquals(4, errors.size)
  }

  @Test
  fun handoffCode_normalizesCrockfordBase32AndRejectsInvalid() {
    assertEquals("0112A9", DepthFrameEncoder.normalizeHandoffCode(" oil-2a9 "))
    assertTrue(DepthFrameEncoder.isValidHandoffCode("A7K9M2"))
    assertEquals("A7K-9M2", DepthFrameEncoder.formatHandoffCodeDisplay("a7k 9m2"))
    assertNull(DepthFrameEncoder.normalizeHandoffCode("ABC12")) // too short
    assertNull(DepthFrameEncoder.normalizeHandoffCode("ABC12U")) // 'U' excluded in Crockford Base32
  }

  @Test
  fun computeGravityPitchRollDeg_identityQuaternionIsLevel() {
    val (pitch, roll) = DepthFrameEncoder.computeGravityPitchRollDeg(0f, 0f, 0f, 1f)
    assertTrue(abs(pitch) < 0.001)
    assertTrue(abs(roll) < 0.001)
  }

  @Test
  fun computeGravityInCamera_rotatesWorldDownIntoCameraFrame() {
    assertEquals(
      listOf(0.0, -1.0, 0.0),
      DepthFrameEncoder.computeGravityInCamera(0f, 0f, 0f, 1f),
    )

    // 90-degree pitch up around +X: camera -Z points to +Y_world, so +Z_cam points down (-Y_world)
    val s = kotlin.math.sqrt(0.5).toFloat()
    val pitchedUp = DepthFrameEncoder.computeGravityInCamera(s, 0f, 0f, s)
    assertEquals(0.0, pitchedUp[0], 1e-6)
    assertEquals(0.0, pitchedUp[1], 1e-6)
    assertEquals(1.0, pitchedUp[2], 1e-6)

    // 90-degree roll around +Z: camera +X points to +Y_world, so -X_cam points down (-Y_world)
    val rolled = DepthFrameEncoder.computeGravityInCamera(0f, 0f, s, s)
    assertEquals(-1.0, rolled[0], 1e-6)
    assertEquals(0.0, rolled[1], 1e-6)
    assertEquals(0.0, rolled[2], 1e-6)
  }
}
