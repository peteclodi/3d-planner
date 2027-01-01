package com.threedplanner.roomscanner.ui

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.threedplanner.roomscanner.BuildConfig
import com.threedplanner.roomscanner.ar.ArTelemetryState
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.DepthWarmupStatus
import com.threedplanner.roomscanner.ar.SynchronizedArCapture
import com.threedplanner.roomscanner.auth.AuthRepository
import com.threedplanner.roomscanner.auth.AuthUserSummary
import com.threedplanner.roomscanner.data.AppUpdateManager
import com.threedplanner.roomscanner.data.AppUpdateState
import com.threedplanner.roomscanner.data.AppUpdateStatus
import com.threedplanner.roomscanner.data.HouseSummary
import com.threedplanner.roomscanner.data.HouseSyncRepository
import com.threedplanner.roomscanner.data.RoomVisionApi
import com.threedplanner.roomscanner.data.UploadedScanRecord
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.model.HandoffResponse
import com.threedplanner.roomscanner.model.Point2DDto
import com.threedplanner.roomscanner.model.RoomDimsIn
import com.threedplanner.roomscanner.model.RoomScanBundle
import com.threedplanner.roomscanner.model.RoughFeatureHintDto
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.ScanSourceMode
import com.threedplanner.roomscanner.model.SolvedWall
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

data class WallScanUiState(
  val currentStep: ScanStep = ScanStep.PERIMETER_SETUP,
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
  val linkedWebContext: IncomingScanDeepLink? = null,
  val authUser: AuthUserSummary? = null,
  val isAuthBusy: Boolean = false,
  val houses: List<HouseSummary> = emptyList(),
  val selectedHouseId: String? = null,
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

  val effectiveSourceMode: ScanSourceMode
    get() = if (arTelemetry.isRawDepthSupported && !forcePhotoOnly) {
      ScanSourceMode.ARCORE_DEPTH_FUSED
    } else {
      ScanSourceMode.PHOTO_ONLY
    }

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
      !isUploadingScanToHouse

  fun buildReturnWebPlannerUrl(): String? {
    val code = handoffResponse?.code ?: return null
    val linked = linkedWebContext
    val uploaded = lastUploadedScan
    val editableHouse = selectedHouse?.takeIf { it.canEditAndScan }
    return DeepLinkContract.buildReturnWebUrl(
      rawHandoffCode = code,
      returnOrigin = linked?.returnOrigin ?: serverBaseUrl,
      roomId = uploaded?.roomId ?: linked?.roomId,
      houseId = uploaded?.houseId ?: editableHouse?.houseId ?: linked?.houseId,
      floorId = uploaded?.floorId ?: linked?.floorId ?: editableHouse?.defaultFloorId,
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
                isLoadingHouses = false,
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
          _uiState.update { current ->
            val linkedId = current.linkedWebContext?.houseId
            val chosen = fetched.firstOrNull { it.houseId == linkedId && it.canEditAndScan }?.houseId
              ?: fetched.firstOrNull { it.houseId == current.selectedHouseId && it.canEditAndScan }?.houseId
              ?: fetched.firstOrNull { it.canEditAndScan }?.houseId
            current.copy(
              houses = fetched,
              selectedHouseId = chosen,
              isLoadingHouses = false,
            )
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
        lastUploadedScan = null,
        errorMessage = null,
      )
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
            isCreatingHouse = false,
            statusMessage = "Created cloud house '${created.name}'.",
            errorMessage = null,
          )
        }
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

    val targetFloorId = state.linkedWebContext?.floorId ?: house.defaultFloorId
    val targetRoomId = state.linkedWebContext?.roomId ?: HouseSummary.DEFAULT_ROOM_ID

    _uiState.update { it.copy(isUploadingScanToHouse = true, errorMessage = null) }
    viewModelScope.launch {
      repo.uploadScanBundle(
        uid = user.uid,
        house = house,
        floorId = targetFloorId,
        roomId = targetRoomId,
        bundle = bundle,
        tapeCalibrated = false,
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
      val result = apiClient.solveWall(
        baseUrl = state.serverBaseUrl,
        capture = capture.frame,
        metadata = metadata,
      )
      result.onSuccess { solvedWall ->
        _uiState.update { current ->
          current.copy(
            isSolvingWall = false,
            pendingSolvedWall = solvedWall,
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
      current.copy(
        currentStep = ScanStep.PERIMETER_SETUP,
        selectedWall = WallId.NORTH,
        isHintModeArmed = false,
        roughHints = emptyList(),
        pendingSolvedWall = null,
        solvedWalls = emptyMap(),
        handoffResponse = null,
        lastUploadedScan = null,
        activeScanId = WallScanUiState.generateScanId(),
        statusMessage = null,
        errorMessage = null,
      )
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
