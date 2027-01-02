package com.threedplanner.roomscanner.ar

import com.threedplanner.roomscanner.model.PerimeterVertexInDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import com.threedplanner.roomscanner.security.DeepLinkContract
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.round
import kotlin.math.roundToInt
import kotlin.math.sin

enum class PerimeterAccuracyTier(val label: String) {
  EXCELLENT("Excellent"),
  GOOD("Good"),
  RECOMMEND_TAPE_CALIBRATION("Recommend Tape Calibration"),
}

data class SolvedPerimeterEdge(
  val index: Int,
  val start: PerimeterVertexInDto,
  val end: PerimeterVertexInDto,
  val lengthIn: Double,
  val formattedLength: String,
  val angleDeg: Double,
)

data class SolvedPerimeter(
  val verticesIn: List<PerimeterVertexInDto>,
  val edges: List<SolvedPerimeterEdge>,
  val roomDimsIn: RoomDimsIn,
  val rawClosureErrorIn: Double,
  val closureRatio: Double,
  val perimeterLengthIn: Double,
  val areaSqIn: Double,
  val manhattanSnapped: Boolean,
  val tapeCalibrated: Boolean,
  val accuracyTier: PerimeterAccuracyTier,
)

/**
 * Pure-JVM closed-polygon room perimeter solver:
 * - Step A: Proportional loop-closure drift distribution (Bowditch/compass rule)
 * - Step B: Length-weighted dominant-axis alignment + soft Manhattan (90°/45° ±7.5°) snapping
 *           + exact weighted least-squares closed-loop projection (`sum(L_i * u_i) = 0`)
 * - Step C: Optional 10-second single-wall or doorway uniform tape calibration
 * - Step D: Honest accuracy tier classification (`EXCELLENT` / `GOOD` / `RECOMMEND_TAPE_CALIBRATION`)
 */
object PerimeterLoopSolver {
  const val MANHATTAN_SNAP_TOLERANCE_DEG: Double = 7.5
  const val MIN_EDGE_LENGTH_IN: Double = 12.0
  const val MIN_POLYGON_AREA_SQ_IN: Double = 144.0
  const val EXCELLENT_CLOSURE_RATIO: Double = 0.008
  const val GOOD_CLOSURE_RATIO: Double = 0.020
  private const val MIN_TAPE_SCALE: Double = 0.25
  private const val MAX_TAPE_SCALE: Double = 4.0

  fun classifyAccuracyTier(
    closureRatio: Double,
    tapeCalibrated: Boolean,
  ): PerimeterAccuracyTier =
    when {
      tapeCalibrated || closureRatio <= EXCELLENT_CLOSURE_RATIO -> PerimeterAccuracyTier.EXCELLENT
      closureRatio <= GOOD_CLOSURE_RATIO -> PerimeterAccuracyTier.GOOD
      else -> PerimeterAccuracyTier.RECOMMEND_TAPE_CALIBRATION
    }

  /**
   * Solves a clean, closed, non-self-intersecting room floor polygon in inches from pinned
   * ARCore floor corners and an optional 360° loop-closure resight of Corner 1.
   */
  fun solve(
    rawCornersIn: List<PerimeterVertexInDto>,
    closingResightCorner0In: PerimeterVertexInDto? = null,
    ceilingHIn: Double = 96.0,
    kneeWallHIn: Double? = null,
    snapManhattanAngles: Boolean = true,
  ): Result<SolvedPerimeter> = runCatching {
    require(rawCornersIn.size in RoomPerimeterLimits.MIN_PERIMETER_VERTICES..RoomPerimeterLimits.MAX_PERIMETER_VERTICES) {
      "Perimeter requires ${RoomPerimeterLimits.MIN_PERIMETER_VERTICES}..${RoomPerimeterLimits.MAX_PERIMETER_VERTICES} corners."
    }
    for (pt in rawCornersIn) {
      require(pt.xIn.isFinite() && pt.zIn.isFinite()) { "Corner coordinates must be finite." }
    }
    if (closingResightCorner0In != null) {
      require(closingResightCorner0In.xIn.isFinite() && closingResightCorner0In.zIn.isFinite()) {
        "Closing resight coordinates must be finite."
      }
    }

    val n = rawCornersIn.size

    // Step A: Cumulative arc length & proportional loop-closure drift distribution.
    val arcLengths = DoubleArray(n)
    var cumArc = 0.0
    for (i in 1 until n) {
      val seg = hypot(
        rawCornersIn[i].xIn - rawCornersIn[i - 1].xIn,
        rawCornersIn[i].zIn - rawCornersIn[i - 1].zIn,
      )
      require(seg >= 2.0) { "Consecutive corners ${i} and ${i + 1} are too close (< 2 in)." }
      cumArc += seg
      arcLengths[i] = cumArc
    }
    val closingTarget = closingResightCorner0In ?: rawCornersIn[0]
    val closingSeg = hypot(
      closingTarget.xIn - rawCornersIn[n - 1].xIn,
      closingTarget.zIn - rawCornersIn[n - 1].zIn,
    )
    require(closingSeg >= 2.0) { "Closing wall segment is too short (< 2 in)." }
    val rawPerimeterIn = cumArc + closingSeg
    require(rawPerimeterIn >= 36.0) { "Room perimeter is too small (< 36 in)." }

    val distributed = if (closingResightCorner0In != null) {
      val driftX = closingResightCorner0In.xIn - rawCornersIn[0].xIn
      val driftZ = closingResightCorner0In.zIn - rawCornersIn[0].zIn
      List(n) { i ->
        val frac = arcLengths[i] / rawPerimeterIn
        PerimeterVertexInDto(
          xIn = rawCornersIn[i].xIn - frac * driftX,
          zIn = rawCornersIn[i].zIn - frac * driftZ,
        )
      }
    } else {
      rawCornersIn
    }

    // Step B: Dominant wall alignment & soft Manhattan (90°/45° ±7.5°) snapping.
    val measuredLengths = DoubleArray(n)
    val rawAnglesRad = DoubleArray(n)
    var longestIdx = 0
    for (i in 0 until n) {
      val a = distributed[i]
      val b = distributed[(i + 1) % n]
      val dx = b.xIn - a.xIn
      val dz = b.zIn - a.zIn
      val len = hypot(dx, dz)
      require(len >= 6.0) { "Wall ${i + 1} is too short (${roundTenth(len)} in)." }
      measuredLengths[i] = len
      rawAnglesRad[i] = atan2(dz, dx)
      if (len > measuredLengths[longestIdx]) {
        longestIdx = i
      }
    }

    val dominantBaseAngleRad = computeDominantAxisAngleRad(rawAnglesRad, measuredLengths, longestIdx)

    val unitX = DoubleArray(n)
    val unitZ = DoubleArray(n)
    for (i in 0 until n) {
      val relDeg = wrapDegrees(Math.toDegrees(rawAnglesRad[i] - dominantBaseAngleRad))
      val finalDeg = if (snapManhattanAngles) {
        val nearest45 = round(relDeg / 45.0) * 45.0
        val delta = abs(wrapDegrees(relDeg - nearest45))
        if (delta <= MANHATTAN_SNAP_TOLERANCE_DEG) {
          wrapDegrees(nearest45)
        } else {
          relDeg
        }
      } else {
        relDeg
      }
      val rad = Math.toRadians(finalDeg)
      unitX[i] = cos(rad)
      unitZ[i] = sin(rad)
    }

    // Residual closure error before closed-loop projection
    var resX = 0.0
    var resZ = 0.0
    for (i in 0 until n) {
      resX += measuredLengths[i] * unitX[i]
      resZ += measuredLengths[i] * unitZ[i]
    }
    val rawClosureErrorIn = if (closingResightCorner0In != null) {
      hypot(
        closingResightCorner0In.xIn - rawCornersIn[0].xIn,
        closingResightCorner0In.zIn - rawCornersIn[0].zIn,
      )
    } else {
      hypot(resX, resZ)
    }
    val closureRatio = rawClosureErrorIn / rawPerimeterIn

    // Weighted least-squares exact closed-loop projection: sum(L_i * u_i) = 0 with L_i >= MIN_EDGE_LENGTH_IN.
    val closedLengths = projectEdgeLengthsToClosedLoop(measuredLengths, unitX, unitZ)

    // Reconstruct closed vertices from (0, 0)
    val built = ArrayList<PerimeterVertexInDto>(n)
    var curX = 0.0
    var curZ = 0.0
    for (i in 0 until n) {
      built.add(PerimeterVertexInDto(curX, curZ))
      curX += closedLengths[i] * unitX[i]
      curZ += closedLengths[i] * unitZ[i]
    }

    val normalized = normalizeToOriginAndRound(built)
    validateSimpleNonDegeneratePolygon(normalized)

    buildSolvedPerimeter(
      verticesIn = normalized,
      ceilingHIn = ceilingHIn,
      kneeWallHIn = kneeWallHIn,
      rawClosureErrorIn = roundTenth(rawClosureErrorIn),
      closureRatio = closureRatio,
      manhattanSnapped = snapManhattanAngles,
      tapeCalibrated = false,
    )
  }

  /**
   * Scales all vertices & wall lengths uniformly by `tapeLengthIn / currentEdgeLengthIn`
   * using a single 10-second tape measurement on any chosen wall edge or doorway.
   */
  fun calibrateWithSingleTapeMeasurement(
    solved: SolvedPerimeter,
    edgeIndex: Int,
    tapeLengthIn: Double,
  ): Result<SolvedPerimeter> = runCatching {
    require(edgeIndex in solved.edges.indices) { "Selected wall edge index is out of range." }
    require(tapeLengthIn.isFinite() && tapeLengthIn in MIN_EDGE_LENGTH_IN..RoomPerimeterLimits.WIDTH_MAX_IN) {
      "Tape measurement must be ${MIN_EDGE_LENGTH_IN.toInt()}–${RoomPerimeterLimits.WIDTH_MAX_IN.toInt()} in."
    }
    val currentEdgeLen = solved.edges[edgeIndex].lengthIn
    require(currentEdgeLen >= 6.0) { "Selected wall edge is too short to calibrate." }
    val alpha = tapeLengthIn / currentEdgeLen
    require(alpha in MIN_TAPE_SCALE..MAX_TAPE_SCALE) {
      "Tape scale factor (${String.format(java.util.Locale.US, "%.2f", alpha)}x) is outside safe bounds."
    }

    val scaled = solved.verticesIn.map { v ->
      PerimeterVertexInDto(v.xIn * alpha, v.zIn * alpha)
    }
    val normalized = normalizeToOriginAndRound(scaled)
    validateSimpleNonDegeneratePolygon(normalized)

    buildSolvedPerimeter(
      verticesIn = normalized,
      ceilingHIn = solved.roomDimsIn.ceilingH,
      kneeWallHIn = solved.roomDimsIn.kneeWallH,
      rawClosureErrorIn = solved.rawClosureErrorIn,
      closureRatio = solved.closureRatio,
      manhattanSnapped = solved.manhattanSnapped,
      tapeCalibrated = true,
    )
  }

  /**
   * Computes length-weighted circular mean of `4 * theta` across walls near orthogonal multiples
   * of the longest edge so per-corner VIO jitter averages out instead of biasing the room frame.
   */
  private fun computeDominantAxisAngleRad(
    anglesRad: DoubleArray,
    lengths: DoubleArray,
    longestIdx: Int,
  ): Double {
    val anchor = anglesRad[longestIdx]
    var sumSin = 0.0
    var sumCos = 0.0
    for (i in anglesRad.indices) {
      val diffDeg = abs(wrapDegrees(Math.toDegrees(anglesRad[i] - anchor)))
      val nearest90 = round(diffDeg / 90.0) * 90.0
      if (abs(diffDeg - nearest90) <= 15.0) {
        val w = lengths[i]
        val fourTheta = 4.0 * anglesRad[i]
        sumSin += w * sin(fourTheta)
        sumCos += w * cos(fourTheta)
      }
    }
    if (hypot(sumCos, sumSin) < 1e-6) return anchor
    val meanMod90 = atan2(sumSin, sumCos) / 4.0
    // Pick the 90° quadrant closest to the longest edge's original direction
    val delta = wrapRadians(anchor - meanMod90)
    val k = round(delta / (PI / 2.0))
    return meanMod90 + k * (PI / 2.0)
  }

  /**
   * Weighted Lagrange projection onto `sum(L_i * u_i) = 0` enforcing `L_i >= MIN_EDGE_LENGTH_IN`
   * via active-set clamping.
   */
  private fun projectEdgeLengthsToClosedLoop(
    measured: DoubleArray,
    ux: DoubleArray,
    uz: DoubleArray,
  ): DoubleArray {
    val n = measured.size
    val lengths = measured.copyOf()
    val locked = BooleanArray(n)

    repeat(n + 2) {
      var rx = 0.0
      var rz = 0.0
      var mxx = 0.0
      var mxz = 0.0
      var mzz = 0.0
      for (i in 0 until n) {
        rx += lengths[i] * ux[i]
        rz += lengths[i] * uz[i]
        if (!locked[i]) {
          val w = measured[i].coerceAtLeast(MIN_EDGE_LENGTH_IN)
          mxx += w * ux[i] * ux[i]
          mxz += w * ux[i] * uz[i]
          mzz += w * uz[i] * uz[i]
        }
      }
      if (hypot(rx, rz) < 1e-9) return lengths

      val det = mxx * mzz - mxz * mxz
      require(abs(det) > 1e-6) {
        "Pinned corners are collinear or degenerate; walk around all walls of the room."
      }
      val lamX = (mzz * rx - mxz * rz) / det
      val lamZ = (-mxz * rx + mxx * rz) / det

      var clampedAny = false
      for (i in 0 until n) {
        if (locked[i]) continue
        val w = measured[i].coerceAtLeast(MIN_EDGE_LENGTH_IN)
        val candidate = lengths[i] - w * (ux[i] * lamX + uz[i] * lamZ)
        if (candidate < MIN_EDGE_LENGTH_IN) {
          lengths[i] = MIN_EDGE_LENGTH_IN
          locked[i] = true
          clampedAny = true
        } else {
          lengths[i] = candidate
        }
      }
      if (!clampedAny) return lengths
    }

    var finalRx = 0.0
    var finalRz = 0.0
    for (i in 0 until n) {
      finalRx += lengths[i] * ux[i]
      finalRz += lengths[i] * uz[i]
    }
    require(hypot(finalRx, finalRz) < 1.0) {
      "Unable to close room perimeter with valid wall lengths (>= ${MIN_EDGE_LENGTH_IN.toInt()} in)."
    }
    return lengths
  }

  private fun normalizeToOriginAndRound(vertices: List<PerimeterVertexInDto>): List<PerimeterVertexInDto> {
    val minX = vertices.minOf { it.xIn }
    val minZ = vertices.minOf { it.zIn }
    return vertices.map { v ->
      val nx = roundTenth(v.xIn - minX)
      val nz = roundTenth(v.zIn - minZ)
      PerimeterVertexInDto(
        xIn = if (nx == 0.0) 0.0 else nx,
        zIn = if (nz == 0.0) 0.0 else nz,
      )
    }
  }

  fun computeSignedAreaSqIn(vertices: List<PerimeterVertexInDto>): Double {
    if (vertices.size < 3) return 0.0
    var sum = 0.0
    for (i in vertices.indices) {
      val a = vertices[i]
      val b = vertices[(i + 1) % vertices.size]
      sum += a.xIn * b.zIn - b.xIn * a.zIn
    }
    return sum * 0.5
  }

  private fun validateSimpleNonDegeneratePolygon(vertices: List<PerimeterVertexInDto>) {
    val n = vertices.size
    for (i in 0 until n) {
      val a = vertices[i]
      val b = vertices[(i + 1) % n]
      val len = hypot(b.xIn - a.xIn, b.zIn - a.zIn)
      require(len >= MIN_EDGE_LENGTH_IN - 0.15) {
        "Wall ${i + 1} length (${roundTenth(len)}\") is below minimum ${MIN_EDGE_LENGTH_IN.toInt()}\"."
      }
    }
    val area = abs(computeSignedAreaSqIn(vertices))
    require(area >= MIN_POLYGON_AREA_SQ_IN) {
      "Solved room area (${roundTenth(area)} sq in) is too small (< 1 sq ft)."
    }
    for (i in 0 until n) {
      val a1 = vertices[i]
      val a2 = vertices[(i + 1) % n]
      for (j in i + 2 until n) {
        if (i == 0 && j == n - 1) continue // adjacent at wraparound
        val b1 = vertices[j]
        val b2 = vertices[(j + 1) % n]
        require(!segmentsProperlyIntersect(a1, a2, b1, b2)) {
          "Pinned corners form a self-intersecting polygon; undo and re-pin in perimeter order."
        }
      }
    }
  }

  private fun segmentsProperlyIntersect(
    a1: PerimeterVertexInDto,
    a2: PerimeterVertexInDto,
    b1: PerimeterVertexInDto,
    b2: PerimeterVertexInDto,
  ): Boolean {
    fun cross(o: PerimeterVertexInDto, p: PerimeterVertexInDto, q: PerimeterVertexInDto): Double =
      (p.xIn - o.xIn) * (q.zIn - o.zIn) - (p.zIn - o.zIn) * (q.xIn - o.xIn)

    val d1 = cross(a1, a2, b1)
    val d2 = cross(a1, a2, b2)
    val d3 = cross(b1, b2, a1)
    val d4 = cross(b1, b2, a2)
    val eps = 1e-6
    return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  }

  private fun buildSolvedPerimeter(
    verticesIn: List<PerimeterVertexInDto>,
    ceilingHIn: Double,
    kneeWallHIn: Double?,
    rawClosureErrorIn: Double,
    closureRatio: Double,
    manhattanSnapped: Boolean,
    tapeCalibrated: Boolean,
  ): SolvedPerimeter {
    val n = verticesIn.size
    val edges = List(n) { i ->
      val start = verticesIn[i]
      val end = verticesIn[(i + 1) % n]
      val dx = end.xIn - start.xIn
      val dz = end.zIn - start.zIn
      val len = roundTenth(hypot(dx, dz))
      SolvedPerimeterEdge(
        index = i,
        start = start,
        end = end,
        lengthIn = len,
        formattedLength = DeepLinkContract.formatFeetAndInches(len),
        angleDeg = roundTenth(wrapDegrees(Math.toDegrees(atan2(dz, dx)))),
      )
    }
    val perimeterLen = roundTenth(edges.sumOf { it.lengthIn })
    val area = roundTenth(abs(computeSignedAreaSqIn(verticesIn)))
    val maxX = verticesIn.maxOf { it.xIn }
    val maxZ = verticesIn.maxOf { it.zIn }

    val boundedWidth = maxX.coerceIn(RoomPerimeterLimits.WIDTH_MIN_IN, RoomPerimeterLimits.WIDTH_MAX_IN)
    val boundedLength = maxZ.coerceIn(RoomPerimeterLimits.LENGTH_MIN_IN, RoomPerimeterLimits.LENGTH_MAX_IN)
    val boundedCeiling = ceilingHIn.coerceIn(RoomPerimeterLimits.CEILING_MIN_IN, RoomPerimeterLimits.CEILING_MAX_IN)
    val boundedKnee = kneeWallHIn
      ?.takeIf { it.isFinite() }
      ?.coerceIn(
        RoomPerimeterLimits.KNEE_WALL_MIN_IN,
        minOf(RoomPerimeterLimits.KNEE_WALL_MAX_IN, boundedCeiling),
      )

    return SolvedPerimeter(
      verticesIn = verticesIn,
      edges = edges,
      roomDimsIn = RoomDimsIn(
        width = roundTenth(boundedWidth),
        length = roundTenth(boundedLength),
        ceilingH = roundTenth(boundedCeiling),
        kneeWallH = boundedKnee?.let(::roundTenth),
      ),
      rawClosureErrorIn = rawClosureErrorIn,
      closureRatio = closureRatio,
      perimeterLengthIn = perimeterLen,
      areaSqIn = area,
      manhattanSnapped = manhattanSnapped,
      tapeCalibrated = tapeCalibrated,
      accuracyTier = classifyAccuracyTier(closureRatio, tapeCalibrated),
    )
  }

  private fun roundTenth(value: Double): Double = (value * 10.0).roundToInt() / 10.0

  private fun wrapDegrees(deg: Double): Double {
    var d = ((deg + 180.0) % 360.0 + 360.0) % 360.0 - 180.0
    if (d <= -180.0) d += 360.0
    return d
  }

  private fun wrapRadians(rad: Double): Double {
    val twoPi = 2.0 * PI
    var r = ((rad + PI) % twoPi + twoPi) % twoPi - PI
    if (r <= -PI) r += twoPi
    return r
  }
}
