package com.threedplanner.roomscanner.ar

import com.google.ar.core.Plane
import com.google.ar.core.Session
import com.google.ar.core.TrackingState
import com.threedplanner.roomscanner.model.PerimeterVertexInDto
import com.threedplanner.roomscanner.security.DeepLinkContract
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Pure-JVM camera world pose in ARCore right-handed meters (`+Y` up, camera looks along local `-Z`).
 */
data class WorldCameraPose(
  val tx: Double,
  val ty: Double,
  val tz: Double,
  val qx: Double,
  val qy: Double,
  val qz: Double,
  val qw: Double,
)

data class Vec3d(
  val x: Double,
  val y: Double,
  val z: Double,
)

/**
 * Vertical wall plane equation `nx * xIn + nz * zIn + d = 0` in floor-plane inches,
 * where `(nx, nz)` is a unit horizontal normal.
 */
data class VerticalWallPlaneEq(
  val nx: Double,
  val nz: Double,
  val d: Double,
)

data class FloorRayHit(
  val pointIn: PerimeterVertexInDto,
  val distanceMeters: Double,
  val creaseRefined: Boolean = false,
)

data class LiveRubberBandPreview(
  val fromCornerIn: PerimeterVertexInDto,
  val toCursorIn: PerimeterVertexInDto,
  val edgeLengthIn: Double,
  val formattedLength: String,
  val closingDistanceToCorner0In: Double? = null,
  val formattedClosingDistance: String? = null,
)

/**
 * Pure projective ray-plane math + lightweight ARCore `Session` plane extractors for
 * app-assisted room perimeter capture. All math functions are 100% JVM unit-testable
 * without ARCore native libraries.
 */
object ArPerimeterTracker {
  const val METERS_TO_INCHES: Double = 39.37007874015748
  const val MIN_FLOOR_PLANE_AREA_SQ_M: Double = 0.25
  const val MIN_RAY_DOWNWARD_DY: Double = -0.05
  const val MIN_WALL_RAY_DENOM: Double = 0.08
  const val MIN_RAY_DISTANCE_M: Double = 0.15
  const val MAX_RAY_DISTANCE_M: Double = 18.0
  const val MIN_HEIGHT_IN: Double = 24.0
  const val MAX_HEIGHT_IN: Double = 240.0
  const val DEFAULT_CREASE_SNAP_RADIUS_IN: Double = 4.0

  /**
   * Rotates ARCore camera forward vector `(0, 0, -1)` into world coordinates via unit quaternion.
   * Returns `null` if the quaternion is degenerate or non-finite.
   */
  fun computeCameraForwardRayWorld(pose: WorldCameraPose): Vec3d? {
    if (!pose.qx.isFinite() || !pose.qy.isFinite() || !pose.qz.isFinite() || !pose.qw.isFinite()) {
      return null
    }
    val qNorm = sqrt(
      pose.qx * pose.qx + pose.qy * pose.qy + pose.qz * pose.qz + pose.qw * pose.qw,
    )
    if (qNorm < 1e-6) return null
    val x = pose.qx / qNorm
    val y = pose.qy / qNorm
    val z = pose.qz / qNorm
    val w = pose.qw / qNorm

    // R(q) * (0, 0, -1)
    val dx = -2.0 * (x * z + w * y)
    val dy = -2.0 * (y * z - w * x)
    val dz = -(1.0 - 2.0 * (x * x + y * y))
    val len = sqrt(dx * dx + dy * dy + dz * dz)
    if (len < 1e-6) return null
    return Vec3d(dx / len, dy / len, dz / len)
  }

  /**
   * Intersects the camera center ray with the locked horizontal floor plane `Y = floorYWorldMeters`.
   * Works even when beds or dressers occlude the physical baseboard corner because the ray
   * intersects the infinite mathematical floor plane rather than an occluded depth hit.
   *
   * Optionally refines the hit onto the 2D crease intersection of two adjacent vertical wall planes
   * when both meet within [creaseSnapRadiusIn] of the ray-floor hit.
   */
  fun intersectCameraRayWithFloorPlane(
    pose: WorldCameraPose,
    floorYWorldMeters: Double,
    adjacentVerticalPlanes: List<VerticalWallPlaneEq> = emptyList(),
    creaseSnapRadiusIn: Double = DEFAULT_CREASE_SNAP_RADIUS_IN,
  ): FloorRayHit? {
    if (!floorYWorldMeters.isFinite() || !pose.tx.isFinite() || !pose.ty.isFinite() || !pose.tz.isFinite()) {
      return null
    }
    val dir = computeCameraForwardRayWorld(pose) ?: return null
    if (dir.y >= MIN_RAY_DOWNWARD_DY) return null

    val t = (floorYWorldMeters - pose.ty) / dir.y
    if (!t.isFinite() || t < MIN_RAY_DISTANCE_M || t > MAX_RAY_DISTANCE_M) return null

    val pxMeters = pose.tx + t * dir.x
    val pzMeters = pose.tz + t * dir.z
    val rawPointIn = PerimeterVertexInDto(
      xIn = pxMeters * METERS_TO_INCHES,
      zIn = pzMeters * METERS_TO_INCHES,
    )

    val refined = refineCornerWithVerticalPlanes(rawPointIn, adjacentVerticalPlanes, creaseSnapRadiusIn)
    return if (refined != null) {
      FloorRayHit(pointIn = refined, distanceMeters = t, creaseRefined = true)
    } else {
      FloorRayHit(pointIn = rawPointIn, distanceMeters = t, creaseRefined = false)
    }
  }

  /**
   * Refines a floor-plane ray hit onto the nearest intersection crease of two non-parallel
   * tracked vertical wall planes when within [snapRadiusIn].
   */
  fun refineCornerWithVerticalPlanes(
    rawHitIn: PerimeterVertexInDto,
    verticalPlanes: List<VerticalWallPlaneEq>,
    snapRadiusIn: Double = DEFAULT_CREASE_SNAP_RADIUS_IN,
  ): PerimeterVertexInDto? {
    if (verticalPlanes.size < 2 || snapRadiusIn <= 0.0) return null
    var bestPt: PerimeterVertexInDto? = null
    var bestDist = snapRadiusIn

    for (i in 0 until verticalPlanes.size - 1) {
      val a = verticalPlanes[i]
      for (j in i + 1 until verticalPlanes.size) {
        val b = verticalPlanes[j]
        val det = a.nx * b.nz - a.nz * b.nx
        if (abs(det) < 0.35) continue // nearly parallel walls cannot define a corner crease
        val ix = (a.nz * b.d - b.nz * a.d) / det
        val iz = (b.nx * a.d - a.nx * b.d) / det
        if (!ix.isFinite() || !iz.isFinite()) continue
        val dist = hypot(ix - rawHitIn.xIn, iz - rawHitIn.zIn)
        if (dist <= bestDist) {
          bestDist = dist
          bestPt = PerimeterVertexInDto(ix, iz)
        }
      }
    }
    return bestPt
  }

  /**
   * Intersects the camera center ray with the vertical wall plane passing through floor edge
   * `edgeStartIn -> edgeEndIn` to measure ceiling height (`ceilingH`) or knee-wall height (`kneeWallH`)
   * in inches above [floorYWorldMeters].
   */
  fun intersectCameraRayWithWallPlaneHeightIn(
    pose: WorldCameraPose,
    floorYWorldMeters: Double,
    edgeStartIn: PerimeterVertexInDto,
    edgeEndIn: PerimeterVertexInDto,
  ): Double? {
    if (!floorYWorldMeters.isFinite() || !pose.tx.isFinite() || !pose.ty.isFinite() || !pose.tz.isFinite()) {
      return null
    }
    val dir = computeCameraForwardRayWorld(pose) ?: return null

    val p0x = edgeStartIn.xIn / METERS_TO_INCHES
    val p0z = edgeStartIn.zIn / METERS_TO_INCHES
    val p1x = edgeEndIn.xIn / METERS_TO_INCHES
    val p1z = edgeEndIn.zIn / METERS_TO_INCHES
    val ex = p1x - p0x
    val ez = p1z - p0z
    val edgeLen = hypot(ex, ez)
    if (!edgeLen.isFinite() || edgeLen < 1e-4) return null

    // Unit horizontal normal to vertical wall plane
    val nx = -ez / edgeLen
    val nz = ex / edgeLen

    val denom = dir.x * nx + dir.z * nz
    if (abs(denom) <= MIN_WALL_RAY_DENOM) return null

    val numer = (p0x - pose.tx) * nx + (p0z - pose.tz) * nz
    val t = numer / denom
    if (!t.isFinite() || t < MIN_RAY_DISTANCE_M || t > MAX_RAY_DISTANCE_M) return null

    val heightMeters = pose.ty + t * dir.y - floorYWorldMeters
    val heightIn = heightMeters * METERS_TO_INCHES
    if (!heightIn.isFinite() || heightIn <= 0.0) return null

    val clamped = heightIn.coerceIn(MIN_HEIGHT_IN, MAX_HEIGHT_IN)
    return (clamped * 10.0).roundToInt() / 10.0
  }

  /**
   * Computes live rubber-band edge preview from the last pinned corner to the live floor reticle,
   * plus the live closing distance to Corner 1 once at least 3 corners are pinned.
   */
  fun computeLiveRubberBandPreview(
    pinnedCornersIn: List<PerimeterVertexInDto>,
    liveFloorHitIn: PerimeterVertexInDto?,
  ): LiveRubberBandPreview? {
    if (pinnedCornersIn.isEmpty() || liveFloorHitIn == null) return null
    val from = pinnedCornersIn.last()
    val edgeLen = hypot(liveFloorHitIn.xIn - from.xIn, liveFloorHitIn.zIn - from.zIn)
    val closingDist = if (pinnedCornersIn.size >= 3) {
      val first = pinnedCornersIn.first()
      hypot(liveFloorHitIn.xIn - first.xIn, liveFloorHitIn.zIn - first.zIn)
    } else {
      null
    }
    return LiveRubberBandPreview(
      fromCornerIn = from,
      toCursorIn = liveFloorHitIn,
      edgeLengthIn = edgeLen,
      formattedLength = DeepLinkContract.formatFeetAndInches(edgeLen),
      closingDistanceToCorner0In = closingDist,
      formattedClosingDistance = closingDist?.let(DeepLinkContract::formatFeetAndInches),
    )
  }

  /**
   * Selects the dominant tracked `HORIZONTAL_UPWARD_FACING` ARCore plane (`subsumedBy == null`,
   * area >= 0.25 m²) and returns its world Y height in meters.
   */
  fun detectDominantFloorPlaneYMeters(arSession: Session): Double? {
    val best = arSession.getAllTrackables(Plane::class.java)
      .asSequence()
      .filter {
        it.type == Plane.Type.HORIZONTAL_UPWARD_FACING &&
          it.trackingState == TrackingState.TRACKING &&
          it.subsumedBy == null
      }
      .map { plane -> plane to (plane.extentX.toDouble() * plane.extentZ.toDouble()) }
      .filter { (_, area) -> area >= MIN_FLOOR_PLANE_AREA_SQ_M }
      .maxByOrNull { (_, area) -> area }
      ?.first
      ?: return null

    return best.centerPose.ty().toDouble()
  }

  /**
   * Extracts tracked `VERTICAL` ARCore planes as horizontal 2D line equations in inches
   * for optional corner-crease refinement.
   */
  fun extractVerticalWallPlanesIn(arSession: Session): List<VerticalWallPlaneEq> {
    val axis = FloatArray(3)
    return arSession.getAllTrackables(Plane::class.java)
      .asSequence()
      .filter {
        it.type == Plane.Type.VERTICAL &&
          it.trackingState == TrackingState.TRACKING &&
          it.subsumedBy == null
      }
      .mapNotNull { plane ->
        val center = plane.centerPose
        // ARCore Plane local +Y axis (index 1) is the unit plane normal.
        center.getTransformedAxis(1, 1f, axis, 0)
        val nx = axis[0].toDouble()
        val nz = axis[2].toDouble()
        val norm = hypot(nx, nz)
        if (norm < 0.5) return@mapNotNull null
        val unx = nx / norm
        val unz = nz / norm
        val pxIn = center.tx().toDouble() * METERS_TO_INCHES
        val pzIn = center.tz().toDouble() * METERS_TO_INCHES
        VerticalWallPlaneEq(
          nx = unx,
          nz = unz,
          d = -(unx * pxIn + unz * pzIn),
        )
      }
      .toList()
  }
}
