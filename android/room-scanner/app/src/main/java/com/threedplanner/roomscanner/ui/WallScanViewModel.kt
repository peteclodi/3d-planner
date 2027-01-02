package com.threedplanner.roomscanner.ui

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.threedplanner.roomscanner.BuildConfig
import com.threedplanner.roomscanner.ar.ArPerimeterTracker
import com.threedplanner.roomscanner.ar.ArTelemetryState
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.LiveRubberBandPreview
import com.threedplanner.roomscanner.ar.PerimeterLoopSolver
import com.threedplanner.roomscanner.ar.SolvedPerimeter
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.auth.AuthRepository
import com.threedplanner.roomscanner.auth.AuthUserSummary
import com.threedplanner.roomscanner.data.AppUpdateManager
import com.threedplanner.roomscanner.data.AppUpdateState
import com.threedplanner.roomscanner.data.AppUpdateStatus
import com.threedplanner.roomscanner.data.FloorSummary
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.HouseSyncRepository
import com.threedplanner.roomscanner.data.RoomSummary
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.data.UploadedScanRecord
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.MaterialCategoryDto
import com.threedplanner.roomscanner.model.PerimeterVertexInDto
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoughFeatureHintDto
import com.threedplanner.roomscanner.model.SampledMaterialSwatchDto
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.SwatchSampleMetadata
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.model.WallSolveMetadata
import com.threedplanner.roomscanner.security.DeepLinkContract
import com.threedplanner.roomscanner.security.IncomingScanDeepLink
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.UUID

enum class ScanStep(val stepNumber: Int, val label: String) {
  PERIMETER_SETUP(1, "Perimeter"),
  AR_CAPTURE(2, "Capture"),
  AR_VERIFY(3, "Verify"),
  HANDOFF_SHARE(4, "Handoff"),
}

enum class PerimeterField(val label: String) {
  WIDTH("Width"),
  LENGTH("Length"),
  CEILING("Ceiling"),
  KNEE_WALL("Knee Wall"),
}

enum class PerimeterInputMode(val label: String) {
  GUIDED_AR_PERIMETER("Guided AR Perimeter"),
  MANUAL_TAPE("Manual Tape Entry"),
}

data class WallScanUiState(
  val currentStep: ScanStep = ScanStep.PERIMETER_SETUP,
  val perimeterInputMode: PerimeterInputMode = PerimeterInputMode.MANUAL_TAPE,
  val pinnedCornersIn: List<PerimeterVertexInDto> = emptyList(),
  val lastClosingResightIn: PerimeterVertexInDto? = null,
  val pinnedCeilingHIn: Double? = null,
  val pinnedKneeWallHIn: Double? = null,
  val snapManhattanAngles: Boolean = true,
  val solvedPerimeter: SolvedPerimeter? = null,
  val selectedCalibrationEdgeIndex: Int = 0,
  val widthInput: String = "120",
  val lengthInput: String = "144",
  val ceilingHInput: String = "96",
  val kneeWallHInput: String = "60",
  val perimeterErrors: List<String> = emptyList(),
  val selectedWall: WallId = WallId.NORTH,
  val allowGemini: Boolean = true,
  val forcePhotoOnly: Boolean = false,
  val showDepthHeatmap: Boolean = false,
  val isHintModeArmed: Boolean = false,
  val activeHintKind: ScanFeatureKind = ScanFeatureKind.DOOR,
  val roughHints: List<RoughFeatureHintDto> = emptyList(),
  val whiteBalanceReferenceRgb: List<Int>? = null,
  val showSwatchSamplerBar: Boolean = false,
  val activeSwatchCategory: MaterialCategoryDto = MaterialCategoryDto.WALL_PAINT,
  val isSamplingSwatch: Boolean = false,
  val collectedSwatches: List<SampledMaterialSwatchDto> = emptyList(),
  val approvedSwatchIds: Set<String> = emptySet(),
  val linkedWebContext: IncomingScanDeepLink? = null,
  val authUser: AuthUserSummary? = null,
  val isAuthBusy: Boolean = false,
  val houses: List<HouseSummary> = emptyList(),
  val selectedHouseId: String? = null,
  val floors: List<FloorSummary> = emptyList(),
  val rooms: List<RoomSummary> = emptyList(),
  val selectedFloorId: String? = null,
  val selectedRoomId: String? = null,
  val isLoadingHierarchy: Boolean = false,
  val isCreatingFloor: Boolean = false,
  val isCreatingRoom: Boolean = false,
  val isLoadingHouses: Boolean = false,
  val isCreatingHouse: Boolean = false,
  val isUploadingScanToHouse: Boolean = false,
  val lastUploadedScan: UploadedScanRecord? = null,
  val serverBaseUrl: String = BuildConfig.VISION_API_BASE_URL,
  val hasCameraPermission: Boolean = false,
  val arTelemetry: ArTelemetryState = ArTelemetryState(),
  val isSolvingWall: Boolean = false,
  val pendingSolvedWall: SolvedWall? = null,
  val solvedWalls: Map<WallId, SolvedWall> = emptyMap(),
  val lastDeviceModel: String = "Android ARCore",
  val lastSourceMode: ScanSourceMode = ScanSourceMode.ARCORE_DEPTH_FUSED,
  val activeScanId: String = generateScanId(),
  val isCreatingHandoff: Boolean = false,
  val handoffResponse: HandoffResponse? = null,
  val statusMessage: String? = null,
  val errorMessage: String? = null,
  val showSettingsDialog: Boolean = false,
  val appUpdate: AppUpdateState = AppUpdateState(),
) {
  val parsedRoomDims: RoomDimsIn?
    get() {
      val width = widthInput.toDoubleOrNull()
      val length = lengthInput.toDoubleOrNull()
      val ceiling = ceilingHInput.toDoubleOrNull()
      val knee = kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
      if (kneeWallHInput.isNotBlank() && knee == null) return null
      if (DepthFrameEncoder.validatePerimeter(width, length, ceiling, knee).isNotEmpty()) {
        return null
      }
      return RoomDimsIn(width = width!!, length = length!!, ceilingH = ceiling!!, kneeWallH = knee)
    }

  val isDepthRequiredForCapture: Boolean
    get() = arTelemetry.isRawDepthSupported && !forcePhotoOnly

  val canCaptureNow: Boolean
    get() = !isSolvingWall && (!isDepthRequiredForCapture || arTelemetry.dfmWarmup.isReady)

  val needsLiveArCamera: Boolean
    get() = currentStep == ScanStep.AR_CAPTURE ||
      (currentStep == ScanStep.PERIMETER_SETUP &&
        perimeterInputMode == PerimeterInputMode.GUIDED_AR_PERIMETER &&
        solvedPerimeter == null)

  val liveRubberBandPreview: LiveRubberBandPreview?
    get() = ArPerimeterTracker.computeLiveRubberBandPreview(
      pinnedCornersIn = pinnedCornersIn,
      liveFloorHitIn = arTelemetry.liveFloorHitIn,
    )

  val effectiveSourceMode: ScanSourceMode
    get() = if (arTelemetry.isRawDepthSupported && !forcePhotoOnly) {
      ScanSourceMode.ARCORE_DEPTH_FUSED
    } else {
      ScanSourceMode.PHOTO_ONLY
    }

  val approvedSwatches: List<SampledMaterialSwatchDto>
    get() = collectedSwatches.filter { it.id in approvedSwatchIds }

  fun buildRoomScanBundle(nowIso: String = Instant.now().toString()): RoomScanBundle? {
    val dims = parsedRoomDims ?: return null
    if (solvedWalls.isEmpty()) return null
    return RoomScanBundle(
      scanId = activeScanId,
      createdAt = nowIso,
      sourceMode = lastSourceMode,
      deviceModel = lastDeviceModel,
      roomDimsIn = dims,
      walls = WallId.entries.mapNotNull { solvedWalls[it] },
      perimeterVerticesIn = solvedPerimeter?.verticesIn,
      loopClosureErrorIn = solvedPerimeter?.rawClosureErrorIn,
      tapeCalibrated = solvedPerimeter?.tapeCalibrated,
      sampledMaterials = approvedSwatches.takeIf { it.isNotEmpty() },
    )
  }

  val formattedHandoffCode: String?
    get() = handoffResponse?.code?.let { DepthFrameEncoder.formatHandoffCodeDisplay(it) }

  val liveFeetInchesSummary: String
    get() {
      val w = widthInput.toDoubleOrNull()?.let(DeepLinkContract::formatFeetAndInches) ?: "—"
      val l = lengthInput.toDoubleOrNull()?.let(DeepLinkContract::formatFeetAndInches) ?: "—"
      val c = ceilingHInput.toDoubleOrNull()?.let(DeepLinkContract::formatFeetAndInches) ?: "—"
      val kneeVal = kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
      val base = "$w × $l • Ceil $c"
      return if (kneeVal != null) {
        "$base • Knee ${DeepLinkContract.formatFeetAndInches(kneeVal)}"
      } else {
        base
      }
    }

  val selectedHouse: HouseSummary?
    get() = houses.firstOrNull { it.houseId == selectedHouseId }

  val hasAnyEditableHouse: Boolean
    get() = houses.any { it.canEditAndScan }

  val canUploadScanToSelectedHouse: Boolean
    get() = authUser != null &&
      selectedHouse?.canEditAndScan == true &&
      solvedWalls.isNotEmpty() &&
      !needsRoomSelection &&
      !isUploadingScanToHouse

  val selectedFloor: FloorSummary?
    get() = floors.firstOrNull { it.floorId == selectedFloorId }

  val selectedRoom: RoomSummary?
    get() = rooms.firstOrNull { it.roomId == selectedRoomId }

  val roomsOnSelectedFloor: List<RoomSummary>
    get() = rooms.filter { it.floorId == selectedFloorId }

  /** Target floor id: explicit picker selection, else linked web floor, else house default. */
  val effectiveFloorId: String?
    get() = selectedFloorId ?: linkedWebContext?.floorId ?: selectedHouse?.defaultFloorId

  /** Target room id: explicit picker selection, else linked web room (may be null). */
  val effectiveRoomId: String?
    get() = selectedRoomId ?: linkedWebContext?.roomId

  /** True when the selected floor has rooms but no target room has been chosen yet. */
  val needsRoomSelection: Boolean
    get() = effectiveRoomId == null && roomsOnSelectedFloor.isNotEmpty()

  /** `House › Floor › Room` label for Step 4 target summary. */
  val targetSummary: String?
    get() {
      val house = selectedHouse ?: return null
      val floorLabel = selectedFloor?.name ?: effectiveFloorId ?: "Floor"
      val roomLabel = selectedRoom?.name
        ?: linkedWebContext?.displayRoomName?.takeIf { selectedRoomId == null && effectiveRoomId != null }
        ?: "Room not selected"
      return "${house.name} › $floorLabel › $roomLabel"
    }

  fun buildReturnWebPlannerUrl(): String? {
    val code = handoffResponse?.code ?: return null
    val linked = linkedWebContext
    val uploaded = lastUploadedScan
    val editableHouse = selectedHouse?.takeIf { it.canEditAndScan }
    return DeepLinkContract.buildReturnWebUrl(
      rawHandoffCode = code,
      returnOrigin = linked?.returnOrigin ?: serverBaseUrl,
      roomId = uploaded?.roomId ?: effectiveRoomId,
      houseId = uploaded?.houseId ?: editableHouse?.houseId ?: linked?.houseId,
      floorId = uploaded?.floorId ?: effectiveFloorId,
      scanId = uploaded?.scanId,
      fallbackReturnOrigin = BuildConfig.VISION_API_BASE_URL,
    )
  }

  val exportJsonPreview: String?
    get() = buildRoomScanBundle()?.let { VisionApiClient.exportScanBundleJson(it) }

  companion object {
    fun generateScanId(): String =
      "scan_${UUID.randomUUID().toString().replace("-", "").take(12)}"
  }
}

/**
 * Pre-fills Step 1 perimeter inputs from a room's stored dimensions (zero re-typing when
 * re-scanning or adding walls to an existing room). No-op when the room has no stored dims.
 */
fun WallScanUiState.withRoomDimensions(room: RoomSummary): WallScanUiState {
  if (!room.hasStoredDimensions) return this
  return copy(
    widthInput = DeepLinkContract.formatDimensionInput(room.widthIn!!),
    lengthInput = DeepLinkContract.formatDimensionInput(room.lengthIn!!),
    ceilingHInput = DeepLinkContract.formatDimensionInput(room.ceilingHIn!!),
    kneeWallHInput = room.kneeWallHIn?.let(DeepLinkContract::formatDimensionInput).orEmpty(),
  )
}

/**
 * Pure `House → Floor → Room` selection resolver applied after floors/rooms load.
 * Priority: linked deep-link room/floor → current picker selection → house default floor → first floor.
 * Auto-selects a room only when it is the sole room on the floor (or the linked room);
 * never overwrites linked dimensions provided by the web deep link.
 */
internal fun resolveHierarchySelection(
  current: WallScanUiState,
  floors: List<FloorSummary>,
  rooms: List<RoomSummary>,
): WallScanUiState {
  val linked = current.linkedWebContext
  val floorIds = floors.map { it.floorId }.toSet()
  val linkedRoom = linked?.roomId?.let { id -> rooms.firstOrNull { it.roomId == id } }

  val floorId = when {
    linkedRoom != null -> linkedRoom.floorId
    linked?.floorId != null && linked.floorId in floorIds -> linked.floorId
    current.selectedFloorId != null && current.selectedFloorId in floorIds -> current.selectedFloorId
    current.selectedHouse?.defaultFloorId in floorIds -> current.selectedHouse?.defaultFloorId
    else -> floors.firstOrNull()?.floorId
  }
  val roomsOnFloor = rooms.filter { it.floorId == floorId }
  val room = when {
    linkedRoom != null && linkedRoom.floorId == floorId -> linkedRoom
    // A linked room id that does not exist in this house (e.g. web-local 'default-room') must never
    // fall back to a stale or arbitrary picker room; the upload targets the linked id instead.
    linked?.roomId != null -> null
    current.selectedRoomId != null && roomsOnFloor.any { it.roomId == current.selectedRoomId } ->
      roomsOnFloor.first { it.roomId == current.selectedRoomId }
    roomsOnFloor.size == 1 -> roomsOnFloor.first()
    else -> null
  }

  val linkedHasDims = linked?.widthIn != null || linked?.lengthIn != null || linked?.ceilingHIn != null
  val base = current.copy(
    floors = floors,
    rooms = rooms,
    selectedFloorId = floorId,
    selectedRoomId = room?.roomId,
    isLoadingHierarchy = false,
  )
  return if (linkedRoom != null && room == linkedRoom && !linkedHasDims && base.solvedWalls.isEmpty()) {
    base.withRoomDimensions(linkedRoom)
  } else {
    base
  }
}

class WallScanViewModel(
  private val apiClient: RoomVisionApi,
  private val updateManager: AppUpdateManager? = null,
  private val authRepository: AuthRepository? = null,
  private val houseSyncRepository: HouseSyncRepository? = null,
) : ViewModel() {

  private val _uiState = MutableStateFlow(WallScanUiState())
  val uiState: StateFlow<WallScanUiState> = _uiState.asStateFlow()

  init {
    authRepository?.let { repo ->
      viewModelScope.launch {
        repo.authState.collect { user ->
          val prevUid = _uiState.value.authUser?.uid
          if (user == null) {
            _uiState.update {
              it.copy(
                authUser = null,
                houses = emptyList(),
                selectedHouseId = null,
                floors = emptyList(),
                rooms = emptyList(),
                selectedFloorId = null,
                selectedRoomId = null,
                isLoadingHouses = false,
                isLoadingHierarchy = false,
                isCreatingHouse = false,
                isUploadingScanToHouse = false,
                lastUploadedScan = null,
              )
            }
          } else {
            _uiState.update { it.copy(authUser = user) }
            if (prevUid != user.uid) {
              refreshHouses()
            }
          }
        }
      }
    }
  }

  fun updateWidth(value: String) = updatePerimeterField { copy(widthInput = value) }
  fun updateLength(value: String) = updatePerimeterField { copy(lengthInput = value) }
  fun updateCeilingH(value: String) = updatePerimeterField { copy(ceilingHInput = value) }
  fun updateKneeWallH(value: String) = updatePerimeterField { copy(kneeWallHInput = value) }

  fun setPerimeterInputMode(mode: PerimeterInputMode) {
    _uiState.update { it.copy(perimeterInputMode = mode, errorMessage = null) }
  }

  fun pinPerimeterCorner() {
    val hit = _uiState.value.arTelemetry.liveFloorHitIn
    if (hit == null) {
      _uiState.update {
        it.copy(
          errorMessage = if (it.arTelemetry.hasFloorPlane) {
            "Aim the center reticle downward at a floor corner to pin it."
          } else {
            "Move phone slowly over the floor until the floor plane locks."
          },
        )
      }
      return
    }
    pinPerimeterCornerAt(hit)
  }

  fun pinPerimeterCornerAt(pointIn: PerimeterVertexInDto) {
    _uiState.update { state ->
      if (state.pinnedCornersIn.size >= com.threedplanner.roomscanner.model.RoomPerimeterLimits.MAX_PERIMETER_VERTICES) {
        return@update state.copy(
          errorMessage = "Maximum ${com.threedplanner.roomscanner.model.RoomPerimeterLimits.MAX_PERIMETER_VERTICES} corners reached; close the loop.",
        )
      }
      val updated = state.pinnedCornersIn + pointIn
      state.copy(
        pinnedCornersIn = updated,
        solvedPerimeter = null,
        errorMessage = null,
        statusMessage = "Pinned corner ${updated.size}.",
      )
    }
  }

  fun undoPerimeterCorner() {
    _uiState.update { state ->
      if (state.pinnedCornersIn.isEmpty()) return@update state
      state.copy(
        pinnedCornersIn = state.pinnedCornersIn.dropLast(1),
        solvedPerimeter = null,
        errorMessage = null,
      )
    }
  }

  fun resetGuidedPerimeter() {
    _uiState.update {
      it.copy(
        pinnedCornersIn = emptyList(),
        lastClosingResightIn = null,
        pinnedCeilingHIn = null,
        pinnedKneeWallHIn = null,
        solvedPerimeter = null,
        selectedCalibrationEdgeIndex = 0,
        errorMessage = null,
      )
    }
  }

  fun pinPerimeterCeilingHeight() = pinWallHeightInternal(isKneeWall = false)

  fun pinPerimeterKneeWallHeight() = pinWallHeightInternal(isKneeWall = true)

  private fun pinWallHeightInternal(isKneeWall: Boolean) {
    val state = _uiState.value
    val pose = state.arTelemetry.liveCameraPose
    val floorY = state.arTelemetry.floorYWorldMeters
    val edge = when {
      state.pinnedCornersIn.size >= 2 ->
        state.pinnedCornersIn[state.pinnedCornersIn.size - 2] to state.pinnedCornersIn.last()
      state.solvedPerimeter != null && state.solvedPerimeter.edges.isNotEmpty() ->
        state.solvedPerimeter.edges.first().start to state.solvedPerimeter.edges.first().end
      else -> null
    }
    if (pose == null || floorY == null || edge == null) {
      _uiState.update {
        it.copy(errorMessage = "Pin at least 2 floor corners along a wall before pinning wall height.")
      }
      return
    }
    val heightIn = ArPerimeterTracker.intersectCameraRayWithWallPlaneHeightIn(
      pose = pose,
      floorYWorldMeters = floorY,
      edgeStartIn = edge.first,
      edgeEndIn = edge.second,
    )
    if (heightIn == null) {
      _uiState.update {
        it.copy(errorMessage = "Aim directly at the ceiling or knee-wall line above the last wall.")
      }
      return
    }
    updatePerimeterField {
      if (isKneeWall) {
        copy(
          pinnedKneeWallHIn = heightIn,
          kneeWallHInput = DeepLinkContract.formatDimensionInput(heightIn),
          statusMessage = "Pinned knee wall: ${DeepLinkContract.formatFeetAndInches(heightIn)}",
        )
      } else {
        copy(
          pinnedCeilingHIn = heightIn,
          ceilingHInput = DeepLinkContract.formatDimensionInput(heightIn),
          statusMessage = "Pinned ceiling: ${DeepLinkContract.formatFeetAndInches(heightIn)}",
        )
      }
    }
  }

  fun closePerimeterLoop(explicitResightCorner0In: PerimeterVertexInDto? = null) {
    val state = _uiState.value
    val resight = explicitResightCorner0In ?: state.arTelemetry.liveFloorHitIn?.takeIf { hit ->
      val first = state.pinnedCornersIn.firstOrNull() ?: return@takeIf false
      kotlin.math.hypot(hit.xIn - first.xIn, hit.zIn - first.zIn) <= 36.0
    }
    val ceilingH = state.pinnedCeilingHIn
      ?: state.ceilingHInput.toDoubleOrNull()
      ?: 96.0
    val kneeH = state.pinnedKneeWallHIn
      ?: state.kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()

    PerimeterLoopSolver.solve(
      rawCornersIn = state.pinnedCornersIn,
      closingResightCorner0In = resight,
      ceilingHIn = ceilingH,
      kneeWallHIn = kneeH,
      snapManhattanAngles = state.snapManhattanAngles,
    ).onSuccess { solved ->
      updatePerimeterField {
        copy(
          lastClosingResightIn = resight,
          solvedPerimeter = solved,
          selectedCalibrationEdgeIndex = 0,
          widthInput = DeepLinkContract.formatDimensionInput(solved.roomDimsIn.width),
          lengthInput = DeepLinkContract.formatDimensionInput(solved.roomDimsIn.length),
          ceilingHInput = DeepLinkContract.formatDimensionInput(solved.roomDimsIn.ceilingH),
          kneeWallHInput = solved.roomDimsIn.kneeWallH?.let(DeepLinkContract::formatDimensionInput).orEmpty(),
          statusMessage = "Solved ${solved.verticesIn.size}-corner perimeter (${solved.accuracyTier.label}).",
        )
      }
    }.onFailure { err ->
      _uiState.update {
        it.copy(errorMessage = err.message ?: "Unable to close perimeter loop.")
      }
    }
  }

  fun setSnapManhattanAngles(enabled: Boolean) {
    _uiState.update { it.copy(snapManhattanAngles = enabled) }
    val state = _uiState.value
    if (state.solvedPerimeter != null && state.pinnedCornersIn.size >= 3) {
      closePerimeterLoop(explicitResightCorner0In = state.lastClosingResightIn)
    }
  }

  fun selectCalibrationEdge(edgeIndex: Int) {
    _uiState.update { it.copy(selectedCalibrationEdgeIndex = edgeIndex.coerceAtLeast(0)) }
  }

  fun calibratePerimeterWithTape(edgeIndex: Int, tapeLengthIn: Double) {
    val currentSolved = _uiState.value.solvedPerimeter ?: return
    PerimeterLoopSolver.calibrateWithSingleTapeMeasurement(
      solved = currentSolved,
      edgeIndex = edgeIndex,
      tapeLengthIn = tapeLengthIn,
    ).onSuccess { calibrated ->
      updatePerimeterField {
        copy(
          solvedPerimeter = calibrated,
          selectedCalibrationEdgeIndex = edgeIndex,
          widthInput = DeepLinkContract.formatDimensionInput(calibrated.roomDimsIn.width),
          lengthInput = DeepLinkContract.formatDimensionInput(calibrated.roomDimsIn.length),
          statusMessage = "Calibrated wall ${edgeIndex + 1} to ${DeepLinkContract.formatFeetAndInches(tapeLengthIn)} (Excellent).",
        )
      }
    }.onFailure { err ->
      _uiState.update {
        it.copy(errorMessage = err.message ?: "Invalid tape calibration measurement.")
      }
    }
  }

  private fun updatePerimeterField(transform: WallScanUiState.() -> WallScanUiState) {
    _uiState.update { current ->
      val next = current.transform()
      val knee = next.kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
      val kneeErrors = if (next.kneeWallHInput.isNotBlank() && knee == null) {
        listOf("Knee wall height must be a valid number.")
      } else {
        emptyList()
      }
      val errors = kneeErrors + DepthFrameEncoder.validatePerimeter(
        widthIn = next.widthInput.toDoubleOrNull(),
        lengthIn = next.lengthInput.toDoubleOrNull(),
        ceilingHIn = next.ceilingHInput.toDoubleOrNull(),
        kneeWallHIn = knee,
      )
      next.copy(perimeterErrors = errors, errorMessage = null)
    }
  }

  fun selectWall(wallId: WallId) {
    _uiState.update {
      it.copy(
        selectedWall = wallId,
        isHintModeArmed = false,
        roughHints = emptyList(),
        pendingSolvedWall = null,
        errorMessage = null,
      )
    }
  }

  fun applyIncomingDeepLink(deepLink: IncomingScanDeepLink) {
    val houseBefore = _uiState.value.selectedHouseId
    updatePerimeterField {
      val preferredHouseId = deepLink.houseId?.takeIf { targetId ->
        houses.any { it.houseId == targetId && it.canEditAndScan }
      }
      copy(
        currentStep = ScanStep.PERIMETER_SETUP,
        linkedWebContext = deepLink,
        selectedHouseId = preferredHouseId ?: selectedHouseId,
        widthInput = deepLink.widthIn?.let(DeepLinkContract::formatDimensionInput) ?: widthInput,
        lengthInput = deepLink.lengthIn?.let(DeepLinkContract::formatDimensionInput) ?: lengthInput,
        ceilingHInput = deepLink.ceilingHIn?.let(DeepLinkContract::formatDimensionInput) ?: ceilingHInput,
        kneeWallHInput = when {
          deepLink.clearKneeWall -> ""
          deepLink.kneeWallHIn != null -> DeepLinkContract.formatDimensionInput(deepLink.kneeWallHIn)
          else -> kneeWallHInput
        },
        selectedWall = deepLink.wallId ?: selectedWall,
        isHintModeArmed = false,
        statusMessage = "Linked from Web Planner: ${deepLink.displayRoomName}",
      )
    }
    val after = _uiState.value
    if (after.selectedHouseId != houseBefore) {
      _uiState.update {
        it.copy(floors = emptyList(), rooms = emptyList(), selectedFloorId = null, selectedRoomId = null)
      }
      loadHierarchyForSelectedHouse()
    } else if (after.floors.isNotEmpty()) {
      _uiState.update { resolveHierarchySelection(it, it.floors, it.rooms) }
    }
  }

  fun clearLinkedWebContext() {
    _uiState.update { it.copy(linkedWebContext = null) }
  }

  fun signInWithGoogle(activityContext: Context) {
    val repo = authRepository ?: return
    if (_uiState.value.isAuthBusy) return
    _uiState.update { it.copy(isAuthBusy = true, errorMessage = null) }
    viewModelScope.launch {
      repo.signInWithGoogle(activityContext)
        .onSuccess { user ->
          _uiState.update {
            it.copy(
              isAuthBusy = false,
              authUser = user,
              statusMessage = "Signed in as ${user.maskedEmail.ifEmpty { user.displayName }}",
              errorMessage = null,
            )
          }
          refreshHouses()
        }
        .onFailure { err ->
          _uiState.update {
            it.copy(
              isAuthBusy = false,
              errorMessage = err.message ?: "Google sign-in failed.",
            )
          }
        }
    }
  }

  fun signOut() {
    val repo = authRepository ?: return
    viewModelScope.launch {
      repo.signOut()
      _uiState.update {
        it.copy(
          authUser = null,
          houses = emptyList(),
          selectedHouseId = null,
          floors = emptyList(),
          rooms = emptyList(),
          selectedFloorId = null,
          selectedRoomId = null,
          lastUploadedScan = null,
          statusMessage = "Signed out.",
          errorMessage = null,
        )
      }
    }
  }

  fun refreshHouses() {
    val repo = houseSyncRepository ?: return
    val uid = _uiState.value.authUser?.uid ?: return
    _uiState.update { it.copy(isLoadingHouses = true) }
    viewModelScope.launch {
      repo.listUserHouses(uid)
        .onSuccess { fetched ->
          var houseChanged = false
          _uiState.update { current ->
            val linkedId = current.linkedWebContext?.houseId
            val chosen = fetched.firstOrNull { it.houseId == linkedId && it.canEditAndScan }?.houseId
              ?: fetched.firstOrNull { it.houseId == current.selectedHouseId && it.canEditAndScan }?.houseId
              ?: fetched.firstOrNull { it.canEditAndScan }?.houseId
            houseChanged = chosen != current.selectedHouseId || current.floors.isEmpty()
            current.copy(
              houses = fetched,
              selectedHouseId = chosen,
              isLoadingHouses = false,
            )
          }
          if (houseChanged) {
            loadHierarchyForSelectedHouse()
          }
        }
        .onFailure { err ->
          _uiState.update {
            it.copy(
              isLoadingHouses = false,
              errorMessage = err.message ?: "Unable to load shared houses.",
            )
          }
        }
    }
  }

  fun selectHouse(houseId: String) {
    val target = _uiState.value.houses.firstOrNull { it.houseId == houseId } ?: return
    if (!target.canEditAndScan) {
      _uiState.update {
        it.copy(
          errorMessage = "${target.name} is Viewer (Read-Only). Select an Owner or Editor house to save scans.",
        )
      }
      return
    }
    _uiState.update {
      it.copy(
        selectedHouseId = target.houseId,
        floors = emptyList(),
        rooms = emptyList(),
        selectedFloorId = null,
        selectedRoomId = null,
        lastUploadedScan = null,
        errorMessage = null,
      )
    }
    loadHierarchyForSelectedHouse()
  }

  /** Loads floors + rooms of the selected house and resolves the `House → Floor → Room` target. */
  private fun loadHierarchyForSelectedHouse() {
    val repo = houseSyncRepository ?: return
    val house = _uiState.value.selectedHouse ?: return
    _uiState.update { it.copy(isLoadingHierarchy = true) }
    viewModelScope.launch {
      val floorsResult = repo.listFloors(house.houseId)
      val roomsResult = repo.listRooms(house.houseId)
      val floors = floorsResult.getOrDefault(emptyList())
      val rooms = roomsResult.getOrDefault(emptyList())
      val failure = floorsResult.exceptionOrNull() ?: roomsResult.exceptionOrNull()
      _uiState.update { current ->
        if (current.selectedHouseId != house.houseId) return@update current
        val resolved = resolveHierarchySelection(current, floors, rooms)
        if (failure != null && floors.isEmpty() && rooms.isEmpty()) {
          resolved.copy(errorMessage = failure.message ?: "Unable to load floors and rooms.")
        } else {
          resolved
        }
      }
    }
  }

  fun selectFloor(floorId: String) {
    val state = _uiState.value
    val floor = state.floors.firstOrNull { it.floorId == floorId } ?: return
    val roomsOnFloor = state.rooms.filter { it.floorId == floor.floorId }
    val keepRoom = roomsOnFloor.firstOrNull { it.roomId == state.selectedRoomId }
    val nextRoom = keepRoom ?: roomsOnFloor.singleOrNull()
    _uiState.update {
      it.copy(
        selectedFloorId = floor.floorId,
        selectedRoomId = nextRoom?.roomId,
        lastUploadedScan = null,
        errorMessage = null,
      )
    }
  }

  fun selectRoom(roomId: String) {
    val state = _uiState.value
    val room = state.rooms.firstOrNull { it.roomId == roomId } ?: return
    val prefill = state.solvedWalls.isEmpty() && room.hasStoredDimensions
    updatePerimeterField {
      val next = copy(
        selectedFloorId = room.floorId,
        selectedRoomId = room.roomId,
        lastUploadedScan = null,
      )
      if (prefill) next.withRoomDimensions(room) else next
    }
  }

  /** Explicit "Load Room Dims" action: pre-fills Step 1 perimeter inputs from the selected room. */
  fun loadSelectedRoomDimensions() {
    val room = _uiState.value.selectedRoom ?: return
    if (!room.hasStoredDimensions) {
      _uiState.update {
        it.copy(errorMessage = "${room.name} has no stored dimensions yet; enter them manually.")
      }
      return
    }
    updatePerimeterField { withRoomDimensions(room) }
    _uiState.update { it.copy(statusMessage = "Loaded dimensions from ${room.name}.") }
  }

  fun createFloor(name: String, levelIndex: Int) {
    val repo = houseSyncRepository ?: return
    val state = _uiState.value
    val house = state.selectedHouse ?: return
    if (!house.canEditAndScan) {
      _uiState.update { it.copy(errorMessage = "Viewer role is read-only; cannot add floors.") }
      return
    }
    if (state.isCreatingFloor) return
    val ceiling = state.parsedRoomDims?.ceilingH ?: 96.0
    _uiState.update { it.copy(isCreatingFloor = true, errorMessage = null) }
    viewModelScope.launch {
      repo.createFloor(house.houseId, house.role, name, levelIndex, ceiling)
        .onSuccess { created ->
          _uiState.update { current ->
            current.copy(
              floors = (current.floors.filterNot { it.floorId == created.floorId } + created)
                .sortedWith(compareBy<FloorSummary> { it.levelIndex }.thenBy { it.name.lowercase() }),
              selectedFloorId = created.floorId,
              selectedRoomId = null,
              isCreatingFloor = false,
              lastUploadedScan = null,
              statusMessage = "Added floor '${created.name}'.",
              errorMessage = null,
            )
          }
        }
        .onFailure { err ->
          _uiState.update {
            it.copy(isCreatingFloor = false, errorMessage = err.message ?: "Unable to add floor.")
          }
        }
    }
  }

  /** Creates a room on the selected floor using the current (validated) Step 1 perimeter inputs. */
  fun createRoom(name: String, roomType: String) {
    val repo = houseSyncRepository ?: return
    val state = _uiState.value
    val house = state.selectedHouse ?: return
    val user = state.authUser ?: return
    if (!house.canEditAndScan) {
      _uiState.update { it.copy(errorMessage = "Viewer role is read-only; cannot add rooms.") }
      return
    }
    val floorId = state.selectedFloorId ?: run {
      _uiState.update { it.copy(errorMessage = "Select or add a floor before creating a room.") }
      return
    }
    val dims = state.parsedRoomDims ?: run {
      _uiState.update { it.copy(errorMessage = "Fix room perimeter dimensions before creating a room.") }
      return
    }
    if (state.isCreatingRoom) return
    _uiState.update { it.copy(isCreatingRoom = true, errorMessage = null) }
    viewModelScope.launch {
      repo.createRoom(house.houseId, house.role, user.uid, floorId, name, roomType, dims)
        .onSuccess { created ->
          _uiState.update { current ->
            current.copy(
              rooms = (current.rooms.filterNot { it.roomId == created.roomId } + created)
                .sortedWith(compareBy<RoomSummary> { it.floorId }.thenBy { it.name.lowercase() }),
              selectedFloorId = created.floorId,
              selectedRoomId = created.roomId,
              isCreatingRoom = false,
              lastUploadedScan = null,
              statusMessage = "Added room '${created.name}'.",
              errorMessage = null,
            )
          }
        }
        .onFailure { err ->
          _uiState.update {
            it.copy(isCreatingRoom = false, errorMessage = err.message ?: "Unable to add room.")
          }
        }
    }
  }

  fun createDefaultHouse(houseName: String = "My House") {
    val repo = houseSyncRepository ?: return
    val user = _uiState.value.authUser ?: return
    if (_uiState.value.isCreatingHouse) return
    val ceilingH = _uiState.value.parsedRoomDims?.ceilingH ?: 96.0
    _uiState.update { it.copy(isCreatingHouse = true, errorMessage = null) }
    viewModelScope.launch {
      repo.createDefaultHouse(
        uid = user.uid,
        displayName = user.displayName,
        houseName = houseName,
        defaultCeilingHeightIn = ceilingH,
      ).onSuccess { created ->
        _uiState.update { current ->
          val updatedList = listOf(created) + current.houses.filterNot { it.houseId == created.houseId }
          current.copy(
            houses = updatedList,
            selectedHouseId = created.houseId,
            floors = emptyList(),
            rooms = emptyList(),
            selectedFloorId = null,
            selectedRoomId = null,
            isCreatingHouse = false,
            statusMessage = "Created cloud house '${created.name}'.",
            errorMessage = null,
          )
        }
        loadHierarchyForSelectedHouse()
      }.onFailure { err ->
        _uiState.update {
          it.copy(
            isCreatingHouse = false,
            errorMessage = err.message ?: "Unable to create cloud house.",
          )
        }
      }
    }
  }

  fun uploadScanToCloudHouse() {
    val repo = houseSyncRepository ?: return
    val state = _uiState.value
    val user = state.authUser ?: run {
      _uiState.update { it.copy(errorMessage = "Sign in with Google before saving a scan to Cloud House.") }
      return
    }
    val house = state.selectedHouse ?: run {
      _uiState.update { it.copy(errorMessage = "Select or create an editable house first.") }
      return
    }
    if (!house.canEditAndScan) {
      _uiState.update {
        it.copy(errorMessage = "Viewer role is read-only; select an Owner or Editor house to save scans.")
      }
      return
    }
    val bundle = state.buildRoomScanBundle() ?: run {
      _uiState.update { it.copy(errorMessage = "Accept at least one solved wall before saving to Cloud House.") }
      return
    }
    if (state.isUploadingScanToHouse) return

    val targetFloorId = state.effectiveFloorId ?: house.defaultFloorId
    val targetRoomId = state.effectiveRoomId ?: run {
      if (state.roomsOnSelectedFloor.isNotEmpty()) {
        _uiState.update { it.copy(errorMessage = "Select a target room before saving to Cloud House.") }
        return
      }
      HouseSummary.DEFAULT_ROOM_ID
    }

    _uiState.update { it.copy(isUploadingScanToHouse = true, errorMessage = null) }
    viewModelScope.launch {
      // Upload approved <= 64 KB WebP swatches to Firebase Storage + /materials/{id} first,
      // replacing inlineWebpBase64 with lean swatchStoragePath references before /scans/{id} write.
      var updatedSwatches = _uiState.value.collectedSwatches
      val approvedIds = _uiState.value.approvedSwatchIds
      for (swatch in updatedSwatches) {
        if (swatch.id !in approvedIds) continue
        val uploadedSwatch = repo.uploadMaterialSwatch(
          houseId = house.houseId,
          role = house.role,
          uid = user.uid,
          swatch = swatch,
        ).getOrElse { err ->
          _uiState.update { current ->
            current.copy(
              isUploadingScanToHouse = false,
              errorMessage = err.message ?: "Unable to upload material swatch '${swatch.name}'.",
            )
          }
          return@launch
        }
        updatedSwatches = updatedSwatches.map { if (it.id == swatch.id) uploadedSwatch else it }
      }
      _uiState.update { it.copy(collectedSwatches = updatedSwatches) }

      val leanBundle = _uiState.value.buildRoomScanBundle() ?: bundle
      repo.uploadScanBundle(
        uid = user.uid,
        house = house,
        floorId = targetFloorId,
        roomId = targetRoomId,
        bundle = com.threedplanner.roomscanner.data.FirestoreHousePayloads.stripInlineWebpForFirestoreScan(leanBundle),
        tapeCalibrated = state.solvedPerimeter?.tapeCalibrated == true,
      ).onSuccess { record ->
        _uiState.update { current ->
          current.copy(
            isUploadingScanToHouse = false,
            lastUploadedScan = record,
            statusMessage = "Saved scan to ${house.name} (offline sync ready).",
            errorMessage = null,
          )
        }
      }.onFailure { err ->
        _uiState.update { current ->
          current.copy(
            isUploadingScanToHouse = false,
            errorMessage = err.message ?: "Unable to save scan to Cloud House.",
          )
        }
      }
    }
  }

  fun nudgeDimension(field: PerimeterField, deltaInches: Double) {
    updatePerimeterField {
      when (field) {
        PerimeterField.WIDTH -> {
          val base = widthInput.toDoubleOrNull() ?: 120.0
          val next = (base + deltaInches).coerceIn(
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.WIDTH_MIN_IN,
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.WIDTH_MAX_IN,
          )
          copy(widthInput = DeepLinkContract.formatDimensionInput(next))
        }
        PerimeterField.LENGTH -> {
          val base = lengthInput.toDoubleOrNull() ?: 144.0
          val next = (base + deltaInches).coerceIn(
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.LENGTH_MIN_IN,
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.LENGTH_MAX_IN,
          )
          copy(lengthInput = DeepLinkContract.formatDimensionInput(next))
        }
        PerimeterField.CEILING -> {
          val base = ceilingHInput.toDoubleOrNull() ?: 96.0
          val next = (base + deltaInches).coerceIn(
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.CEILING_MIN_IN,
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.CEILING_MAX_IN,
          )
          copy(ceilingHInput = DeepLinkContract.formatDimensionInput(next))
        }
        PerimeterField.KNEE_WALL -> {
          val base = kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull() ?: 60.0
          val maxCeiling = ceilingHInput.toDoubleOrNull()
            ?: com.threedplanner.roomscanner.model.RoomPerimeterLimits.KNEE_WALL_MAX_IN
          val next = (base + deltaInches).coerceIn(
            com.threedplanner.roomscanner.model.RoomPerimeterLimits.KNEE_WALL_MIN_IN,
            minOf(com.threedplanner.roomscanner.model.RoomPerimeterLimits.KNEE_WALL_MAX_IN, maxCeiling),
          )
          copy(kneeWallHInput = DeepLinkContract.formatDimensionInput(next))
        }
      }
    }
  }

  fun setAllowGemini(enabled: Boolean) {
    _uiState.update { it.copy(allowGemini = enabled) }
  }

  fun setForcePhotoOnly(enabled: Boolean) {
    _uiState.update { it.copy(forcePhotoOnly = enabled) }
  }

  fun toggleDepthHeatmap() {
    _uiState.update { it.copy(showDepthHeatmap = !it.showDepthHeatmap) }
  }

  fun toggleHintMode() {
    _uiState.update { it.copy(isHintModeArmed = !it.isHintModeArmed) }
  }

  fun toggleSwatchSamplerBar() {
    _uiState.update { it.copy(showSwatchSamplerBar = !it.showSwatchSamplerBar) }
  }

  fun setActiveSwatchCategory(category: MaterialCategoryDto) {
    _uiState.update { it.copy(activeSwatchCategory = category) }
  }

  fun calibrateWhiteTrimFromJpeg(rgbJpegBytes: ByteArray) {
    val medianRgb = DepthFrameEncoder.sampleWhiteTrimReferenceRgb(rgbJpegBytes)
    if (medianRgb == null || medianRgb.size != 3) {
      _uiState.update {
        it.copy(errorMessage = "Unable to read white trim patch — aim center reticle at unclipped white trim.")
      }
      return
    }
    _uiState.update {
      it.copy(
        whiteBalanceReferenceRgb = medianRgb,
        statusMessage = "White trim calibrated (RGB ${medianRgb[0]}, ${medianRgb[1]}, ${medianRgb[2]}).",
        errorMessage = null,
      )
    }
  }

  fun clearWhiteTrimCalibration() {
    _uiState.update {
      it.copy(
        whiteBalanceReferenceRgb = null,
        statusMessage = "Reset white-trim balance to automatic Planckian HDR.",
      )
    }
  }

  fun submitSwatchCapture(capture: SynchronizedArCapture) {
    val state = _uiState.value
    if (state.isSamplingSwatch) return
    val metadata = SwatchSampleMetadata(
      category = state.activeSwatchCategory,
      label = "${state.selectedWall.shortLabel} ${state.activeSwatchCategory.displayName}",
      patchSpanWidthIn = 8.0,
      patchSpanHeightIn = 8.0,
      ambientColorCorrectionRgba = capture.ambientColorCorrectionRgba
        ?: state.arTelemetry.ambientColorCorrectionRgba,
      whiteBalanceReferenceRgb = state.whiteBalanceReferenceRgb,
    )
    _uiState.update {
      it.copy(
        isSamplingSwatch = true,
        errorMessage = null,
        statusMessage = "Sampling ${state.activeSwatchCategory.displayName} swatch…",
      )
    }
    viewModelScope.launch {
      apiClient.sampleSurfaceSwatch(
        baseUrl = state.serverBaseUrl,
        rgbJpegBytes = capture.frame.rgbJpegBytes,
        metadata = metadata,
      ).onSuccess { res ->
        val tagged = if (state.activeSwatchCategory == MaterialCategoryDto.WALL_PAINT && res.swatch.targetWallId == null) {
          res.swatch.copy(targetWallId = state.selectedWall)
        } else {
          res.swatch
        }
        _uiState.update { current ->
          val merged = mergeSwatches(current.collectedSwatches, listOf(tagged))
          current.copy(
            isSamplingSwatch = false,
            collectedSwatches = merged,
            approvedSwatchIds = current.approvedSwatchIds + tagged.id,
            statusMessage = "Sampled ${tagged.name} (${tagged.baseColorHex}, ${kotlin.math.round(res.illuminantKelvinEstimate).toInt()}K).",
            errorMessage = null,
          )
        }
      }.onFailure { err ->
        _uiState.update { current ->
          current.copy(
            isSamplingSwatch = false,
            errorMessage = err.message ?: "Unable to sample material swatch.",
          )
        }
      }
    }
  }

  fun toggleSwatchApproval(swatchId: String) {
    _uiState.update { current ->
      val nextApproved = if (swatchId in current.approvedSwatchIds) {
        current.approvedSwatchIds - swatchId
      } else {
        current.approvedSwatchIds + swatchId
      }
      current.copy(approvedSwatchIds = nextApproved, lastUploadedScan = null)
    }
  }

  fun removeSwatch(swatchId: String) {
    _uiState.update { current ->
      current.copy(
        collectedSwatches = current.collectedSwatches.filterNot { it.id == swatchId },
        approvedSwatchIds = current.approvedSwatchIds - swatchId,
        lastUploadedScan = null,
      )
    }
  }

  private fun mergeSwatches(
    existing: List<SampledMaterialSwatchDto>,
    incoming: List<SampledMaterialSwatchDto>,
  ): List<SampledMaterialSwatchDto> {
    if (incoming.isEmpty()) return existing
    val incomingById = incoming.associateBy { it.id }
    val kept = existing.map { prev -> incomingById[prev.id] ?: prev }
    val existingIds = existing.map { it.id }.toSet()
    val appended = incoming.filterNot { it.id in existingIds }
    return (kept + appended).take(16)
  }

  fun setHintModeArmed(armed: Boolean) {
    _uiState.update { it.copy(isHintModeArmed = armed) }
  }

  fun setActiveHintKind(kind: ScanFeatureKind) {
    _uiState.update { it.copy(activeHintKind = kind) }
  }

  fun addTapHint(normalizedX: Double, normalizedY: Double) {
    val clampedX = normalizedX.coerceIn(0.0, 1.0)
    val clampedY = normalizedY.coerceIn(0.0, 1.0)
    _uiState.update { state ->
      if (!state.isHintModeArmed) return@update state
      if (state.roughHints.size >= 16) return@update state
      val hint = RoughFeatureHintDto(
        kind = state.activeHintKind,
        x = clampedX,
        y = clampedY,
        label = state.activeHintKind.displayName,
      )
      state.copy(roughHints = state.roughHints + hint)
    }
  }

  fun undoLastHint() {
    _uiState.update { state ->
      if (state.roughHints.isEmpty()) state else state.copy(roughHints = state.roughHints.dropLast(1))
    }
  }

  fun clearHints() {
    _uiState.update { it.copy(roughHints = emptyList()) }
  }

  fun setCameraPermissionGranted(granted: Boolean) {
    _uiState.update { it.copy(hasCameraPermission = granted) }
  }

  fun updateArTelemetry(telemetry: ArTelemetryState) {
    _uiState.update { current ->
      val newError = telemetry.lastError?.takeIf { it.isNotBlank() && it != current.arTelemetry.lastError }
      current.copy(
        arTelemetry = telemetry,
        errorMessage = newError ?: current.errorMessage,
      )
    }
  }

  fun reportArError(message: String) {
    val clean = message.trim()
    if (clean.isEmpty()) return
    _uiState.update { it.copy(errorMessage = clean) }
  }

  fun updateDfmWarmupForTesting(warmup: DepthWarmupStatus, rawDepthSupported: Boolean = true) {
    _uiState.update {
      it.copy(
        arTelemetry = it.arTelemetry.copy(
          isRawDepthSupported = rawDepthSupported,
          dfmWarmup = warmup,
        ),
      )
    }
  }

  fun setShowSettingsDialog(visible: Boolean) {
    _uiState.update { it.copy(showSettingsDialog = visible) }
  }

  fun updateServerBaseUrl(url: String) {
    _uiState.update { it.copy(serverBaseUrl = url.trim(), errorMessage = null) }
  }

  fun dismissError() {
    _uiState.update { it.copy(errorMessage = null) }
  }

  fun proceedToCapture() {
    val state = _uiState.value
    val knee = state.kneeWallHInput.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    val errors = DepthFrameEncoder.validatePerimeter(
      widthIn = state.widthInput.toDoubleOrNull(),
      lengthIn = state.lengthInput.toDoubleOrNull(),
      ceilingHIn = state.ceilingHInput.toDoubleOrNull(),
      kneeWallHIn = knee,
    )
    if (errors.isNotEmpty()) {
      _uiState.update { it.copy(perimeterErrors = errors, errorMessage = errors.first()) }
      return
    }
    _uiState.update {
      it.copy(
        currentStep = ScanStep.AR_CAPTURE,
        perimeterErrors = emptyList(),
        errorMessage = null,
      )
    }
  }

  fun goToStep(step: ScanStep) {
    _uiState.update { state ->
      val allowed = when (step) {
        ScanStep.PERIMETER_SETUP -> true
        ScanStep.AR_CAPTURE -> state.parsedRoomDims != null
        ScanStep.AR_VERIFY -> state.pendingSolvedWall != null || state.solvedWalls.isNotEmpty()
        ScanStep.HANDOFF_SHARE -> state.solvedWalls.isNotEmpty()
      }
      if (allowed) state.copy(currentStep = step, errorMessage = null) else state
    }
  }

  fun submitCapturedFrame(capture: SynchronizedArCapture) {
    val state = _uiState.value
    val dims = state.parsedRoomDims ?: run {
      _uiState.update { it.copy(errorMessage = "Fix room perimeter dimensions before capturing.") }
      return
    }

    if (state.isDepthRequiredForCapture && !state.arTelemetry.dfmWarmup.isReady) {
      _uiState.update {
        it.copy(errorMessage = state.arTelemetry.dfmWarmup.guidanceMessage)
      }
      return
    }

    val (wallWidthIn, wallHeightIn) = dims.wallDimensions(state.selectedWall)
    val metadata = WallSolveMetadata(
      wallId = state.selectedWall,
      wallWidthIn = wallWidthIn,
      wallHeightIn = wallHeightIn,
      roomDimsIn = dims,
      intrinsics = capture.intrinsics,
      cameraPose = capture.cameraPose,
      wallCornerPixels = capture.wallCornerPixels.ifEmpty {
        listOf(
          Point2DDto(0.14 * capture.intrinsics.imageWidth, 0.14 * capture.intrinsics.imageHeight),
          Point2DDto(0.86 * capture.intrinsics.imageWidth, 0.14 * capture.intrinsics.imageHeight),
          Point2DDto(0.86 * capture.intrinsics.imageWidth, 0.86 * capture.intrinsics.imageHeight),
          Point2DDto(0.14 * capture.intrinsics.imageWidth, 0.86 * capture.intrinsics.imageHeight),
        )
      },
      roughHints = state.roughHints,
      allowGemini = state.allowGemini,
      sourceMode = if (state.forcePhotoOnly) ScanSourceMode.PHOTO_ONLY else capture.sourceMode,
      deviceModel = capture.deviceModel,
      depthCoverageRatio = capture.depthCoverageRatio,
      depthWidth = capture.frame.depthWidth,
      depthHeight = capture.frame.depthHeight,
      perimeterVerticesIn = state.solvedPerimeter?.verticesIn,
      loopClosureErrorIn = state.solvedPerimeter?.rawClosureErrorIn,
      tapeCalibrated = state.solvedPerimeter?.tapeCalibrated,
      ambientColorCorrectionRgba = capture.ambientColorCorrectionRgba
        ?: state.arTelemetry.ambientColorCorrectionRgba,
      whiteBalanceReferenceRgb = state.whiteBalanceReferenceRgb,
      sampleWallSwatch = true,
    )

    _uiState.update {
      it.copy(
        isSolvingWall = true,
        errorMessage = null,
        statusMessage = if (state.allowGemini) {
          "Solving ${state.selectedWall.displayName} (RGB + Depth + Gemini)..."
        } else {
          "Solving ${state.selectedWall.displayName} (Offline Geometry)..."
        },
      )
    }

    viewModelScope.launch {
      val result = apiClient.solveWallEnvelope(
        baseUrl = state.serverBaseUrl,
        capture = capture.frame,
        metadata = metadata,
      )
      result.onSuccess { envelope ->
        val solvedWall = envelope.wall
        val incomingSwatches = envelope.sampledMaterials.orEmpty()
        _uiState.update { current ->
          val mergedSwatches = mergeSwatches(current.collectedSwatches, incomingSwatches)
          val newlyApproved = current.approvedSwatchIds + incomingSwatches.map { it.id }
          current.copy(
            isSolvingWall = false,
            pendingSolvedWall = solvedWall,
            collectedSwatches = mergedSwatches,
            approvedSwatchIds = newlyApproved,
            lastDeviceModel = capture.deviceModel,
            lastSourceMode = metadata.sourceMode,
            currentStep = ScanStep.AR_VERIFY,
            statusMessage = "Solved ${solvedWall.wallId.displayName} (${solvedWall.features.size} features).",
            errorMessage = null,
          )
        }
      }.onFailure { error ->
        _uiState.update { current ->
          current.copy(
            isSolvingWall = false,
            statusMessage = null,
            errorMessage = error.message ?: "Failed to solve wall geometry.",
          )
        }
      }
    }
  }

  fun acceptCurrentWallAndContinue(goToHandoff: Boolean = false) {
    _uiState.update { state ->
      val wall = state.pendingSolvedWall ?: return@update state
      val updatedWalls = state.solvedWalls + (wall.wallId to wall)
      val nextUnscanned = WallId.entries.firstOrNull { it !in updatedWalls.keys }
      val shouldHandoff = goToHandoff || nextUnscanned == null
      state.copy(
        solvedWalls = updatedWalls,
        pendingSolvedWall = null,
        isHintModeArmed = false,
        roughHints = emptyList(),
        selectedWall = nextUnscanned ?: state.selectedWall,
        currentStep = if (shouldHandoff) ScanStep.HANDOFF_SHARE else ScanStep.AR_CAPTURE,
        handoffResponse = null,
        lastUploadedScan = null,
        statusMessage = "Saved ${wall.wallId.displayName} (${updatedWalls.size}/4 walls).",
        errorMessage = null,
      )
    }
  }

  fun rescanCurrentWall() {
    _uiState.update {
      it.copy(
        pendingSolvedWall = null,
        isHintModeArmed = false,
        roughHints = emptyList(),
        currentStep = ScanStep.AR_CAPTURE,
        errorMessage = null,
      )
    }
  }

  fun requestHandoffCode() {
    createHandoffInternal(onReady = null)
  }

  fun openInWebPlanner(onLaunchUrl: (String) -> Unit) {
    val existingUrl = _uiState.value.buildReturnWebPlannerUrl()
    if (existingUrl != null) {
      onLaunchUrl(existingUrl)
      return
    }
    createHandoffInternal {
      _uiState.value.buildReturnWebPlannerUrl()?.let(onLaunchUrl)
    }
  }

  private fun createHandoffInternal(onReady: (() -> Unit)?) {
    val state = _uiState.value
    if (state.isCreatingHandoff) return
    val bundle = state.buildRoomScanBundle() ?: run {
      _uiState.update { it.copy(errorMessage = "Accept at least one solved wall before creating a handoff code.") }
      return
    }

    _uiState.update { it.copy(isCreatingHandoff = true, errorMessage = null) }
    viewModelScope.launch {
      val result = apiClient.createHandoff(state.serverBaseUrl, bundle)
      result.onSuccess { response ->
        _uiState.update { current ->
          current.copy(
            isCreatingHandoff = false,
            handoffResponse = response,
            statusMessage = "Handoff code ready (${response.ttlSeconds / 60}-min TTL, geometry only).",
          )
        }
        onReady?.invoke()
      }.onFailure { error ->
        _uiState.update { current ->
          current.copy(
            isCreatingHandoff = false,
            errorMessage = error.message ?: "Unable to reach handoff server. You can still share the .json file offline.",
          )
        }
      }
    }
  }

  fun startNewRoomScan() {
    _uiState.update { current ->
      // A new room scan must not silently reuse the previous room target: clear the linked web
      // context and room selection, then re-resolve (auto-selecting only a sole room on the floor).
      val reset = current.copy(
        currentStep = ScanStep.PERIMETER_SETUP,
        pinnedCornersIn = emptyList(),
        lastClosingResightIn = null,
        pinnedCeilingHIn = null,
        pinnedKneeWallHIn = null,
        solvedPerimeter = null,
        selectedCalibrationEdgeIndex = 0,
        selectedWall = WallId.NORTH,
        isHintModeArmed = false,
        roughHints = emptyList(),
        pendingSolvedWall = null,
        solvedWalls = emptyMap(),
        collectedSwatches = emptyList(),
        approvedSwatchIds = emptySet(),
        whiteBalanceReferenceRgb = null,
        showSwatchSamplerBar = false,
        handoffResponse = null,
        lastUploadedScan = null,
        linkedWebContext = null,
        selectedRoomId = null,
        activeScanId = WallScanUiState.generateScanId(),
        statusMessage = null,
        errorMessage = null,
      )
      if (reset.floors.isNotEmpty()) {
        resolveHierarchySelection(reset, reset.floors, reset.rooms)
      } else {
        reset
      }
    }
  }

  fun checkServerHealth() {
    val baseUrl = _uiState.value.serverBaseUrl
    viewModelScope.launch {
      apiClient.checkHealth(baseUrl)
        .onSuccess { health ->
          val mode = if (health.geminiEnabled) {
            "Gemini enabled (${health.geminiModel ?: "default"})"
          } else {
            "Deterministic edge/depth only"
          }
          _uiState.update {
            it.copy(
              statusMessage = "Solver online: ${health.status} — $mode",
              errorMessage = null,
            )
          }
        }
        .onFailure { error ->
          _uiState.update {
            it.copy(errorMessage = error.message ?: "Health check failed.")
          }
        }
    }
  }

  fun checkForAppUpdate() {
    val manager = updateManager ?: return
    _uiState.update {
      it.copy(
        appUpdate = it.appUpdate.copy(
          status = AppUpdateStatus.CHECKING,
          message = "Checking for updates…",
        ),
      )
    }
    viewModelScope.launch {
      val next = manager.checkForUpdate()
      _uiState.update { it.copy(appUpdate = next) }
    }
  }

  fun downloadAndInstallAppUpdate(onReadyToInstall: () -> Unit) {
    val manager = updateManager ?: return
    val artifact = _uiState.value.appUpdate.availableArtifact ?: return
    _uiState.update {
      it.copy(
        appUpdate = it.appUpdate.copy(
          status = AppUpdateStatus.DOWNLOADING,
          downloadProgress = 0f,
          message = "Downloading v${it.appUpdate.availableVersion}…",
        ),
      )
    }
    viewModelScope.launch {
      manager.downloadVerifiedUpdate(artifact) { progress ->
        _uiState.update { current ->
          current.copy(
            appUpdate = current.appUpdate.copy(
              status = AppUpdateStatus.DOWNLOADING,
              downloadProgress = progress,
            ),
          )
        }
      }.onSuccess {
        _uiState.update { current ->
          current.copy(
            appUpdate = current.appUpdate.copy(
              status = AppUpdateStatus.READY_TO_INSTALL,
              downloadProgress = 1f,
              message = "Verified SHA-256. Ready to install.",
            ),
          )
        }
        onReadyToInstall()
      }.onFailure { err ->
        _uiState.update { current ->
          current.copy(
            appUpdate = current.appUpdate.copy(
              status = AppUpdateStatus.ERROR,
              downloadProgress = 0f,
              message = err.message ?: "Update download failed.",
            ),
          )
        }
      }
    }
  }
}
