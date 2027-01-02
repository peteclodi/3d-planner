package com.threedplanner.roomscanner.ui.hud

import android.opengl.GLSurfaceView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddLocationAlt
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.threedplanner.roomscanner.ar.ArCameraGlRenderer
import com.threedplanner.roomscanner.ar.ArRoomSessionManager
import com.threedplanner.roomscanner.ar.ArTelemetryState
import com.threedplanner.roomscanner.ar.DepthFrameEncoder
import com.threedplanner.roomscanner.ar.PerimeterAccuracyTier
import com.threedplanner.roomscanner.ar.SolvedPerimeter
import com.threedplanner.roomscanner.data.AppUpdateState
import com.threedplanner.roomscanner.data.AppUpdateStatus
import com.threedplanner.roomscanner.data.FloorPreset
import com.threedplanner.roomscanner.data.RoomTypePreset
import com.threedplanner.roomscanner.model.MaterialCategoryDto
import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import com.threedplanner.roomscanner.model.RoughFeatureHintDto
import com.threedplanner.roomscanner.model.SampledMaterialSwatchDto
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
import com.threedplanner.roomscanner.security.DeepLinkContract
import com.threedplanner.roomscanner.ui.PerimeterField
import com.threedplanner.roomscanner.ui.PerimeterInputMode
import com.threedplanner.roomscanner.ui.ScanStep
import com.threedplanner.roomscanner.ui.WallScanUiState
import com.threedplanner.roomscanner.ui.theme.ScannerPalette
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

private val HINT_KINDS = listOf(
  ScanFeatureKind.DOOR,
  ScanFeatureKind.CLOSET_DOOR,
  ScanFeatureKind.WINDOW,
  ScanFeatureKind.GLASS_BLOCK_WINDOW,
  ScanFeatureKind.BOOKCASE,
  ScanFeatureKind.RADIATOR,
)

private val SWATCH_CATEGORIES = listOf(
  MaterialCategoryDto.WALL_PAINT,
  MaterialCategoryDto.WOOD,
  MaterialCategoryDto.CARPET,
  MaterialCategoryDto.TILE,
  MaterialCategoryDto.UPHOLSTERY,
)

@Composable
fun WallScanScreen(
  state: WallScanUiState,
  arSessionManager: ArRoomSessionManager,
  onAttachGlSurfaceView: (GLSurfaceView?) -> Unit,
  onRequestCameraPermission: () -> Unit,
  onUpdateWidth: (String) -> Unit,
  onUpdateLength: (String) -> Unit,
  onUpdateCeilingH: (String) -> Unit,
  onUpdateKneeWallH: (String) -> Unit,
  onNudgeDimension: (PerimeterField, Double) -> Unit,
  onSetPerimeterMode: (PerimeterInputMode) -> Unit,
  onPinPerimeterCorner: () -> Unit,
  onUndoPerimeterCorner: () -> Unit,
  onClosePerimeterLoop: () -> Unit,
  onPinPerimeterCeiling: () -> Unit,
  onPinPerimeterKneeWall: () -> Unit,
  onResetGuidedPerimeter: () -> Unit,
  onSetSnapManhattan: (Boolean) -> Unit,
  onSelectCalibrationEdge: (Int) -> Unit,
  onCalibrateWithTape: (Int, Double) -> Unit,
  onClearLinkedRoom: () -> Unit,
  onSelectWall: (WallId) -> Unit,
  onSetAllowGemini: (Boolean) -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onToggleHeatmap: () -> Unit,
  onToggleHintMode: () -> Unit,
  onSelectHintKind: (ScanFeatureKind) -> Unit,
  onAddTapHint: (Double, Double) -> Unit,
  onUndoHint: () -> Unit,
  onCalibrateWhiteTrim: () -> Unit,
  onClearWhiteTrim: () -> Unit,
  onToggleSwatchBar: () -> Unit,
  onSelectSwatchCategory: (MaterialCategoryDto) -> Unit,
  onCaptureSwatch: () -> Unit,
  onToggleSwatchApproval: (String) -> Unit,
  onRemoveSwatch: (String) -> Unit,
  onProceedToCapture: () -> Unit,
  onGoToStep: (ScanStep) -> Unit,
  onTriggerCapture: () -> Unit,
  onAcceptWall: (Boolean) -> Unit,
  onRescanWall: () -> Unit,
  onRequestHandoffCode: () -> Unit,
  onOpenInWebPlanner: () -> Unit,
  onSignInWithGoogle: () -> Unit,
  onSignOut: () -> Unit,
  onSelectHouse: (String) -> Unit,
  onCreateMyHouse: () -> Unit,
  onSelectFloor: (String) -> Unit,
  onSelectRoom: (String) -> Unit,
  onLoadRoomDims: () -> Unit,
  onCreateFloor: (String, Int) -> Unit,
  onCreateRoom: (String, String) -> Unit,
  onUploadScanToCloudHouse: () -> Unit,
  onCopyHandoffCode: (String) -> Unit,
  onShareJson: () -> Unit,
  onStartNewRoom: () -> Unit,
  onShowSettings: (Boolean) -> Unit,
  onUpdateServerUrl: (String) -> Unit,
  onCheckHealth: () -> Unit,
  onCheckForUpdate: () -> Unit,
  onInstallUpdate: () -> Unit,
  onDismissError: () -> Unit,
) {
  val haptic = LocalHapticFeedback.current
  val materialCallbacks = MaterialSwatchCallbacks(
    onCalibrateWhiteTrim = onCalibrateWhiteTrim,
    onClearWhiteTrim = onClearWhiteTrim,
    onToggleSwatchBar = onToggleSwatchBar,
    onSelectCategory = onSelectSwatchCategory,
    onCaptureSwatch = onCaptureSwatch,
    onToggleApproval = onToggleSwatchApproval,
    onRemoveSwatch = onRemoveSwatch,
  )
  val targetCallbacks = HouseTargetCallbacks(
    onSelectFloor = onSelectFloor,
    onSelectRoom = onSelectRoom,
    onLoadRoomDims = onLoadRoomDims,
    onCreateFloor = onCreateFloor,
    onCreateRoom = onCreateRoom,
  )
  val guidedPerimeterCallbacks = GuidedPerimeterCallbacks(
    onSetMode = onSetPerimeterMode,
    onPinCorner = onPinPerimeterCorner,
    onUndoCorner = onUndoPerimeterCorner,
    onCloseLoop = onClosePerimeterLoop,
    onPinCeiling = onPinPerimeterCeiling,
    onPinKneeWall = onPinPerimeterKneeWall,
    onReset = onResetGuidedPerimeter,
    onSetSnapManhattan = onSetSnapManhattan,
    onSelectCalibrationEdge = onSelectCalibrationEdge,
    onCalibrateWithTape = onCalibrateWithTape,
  )

  // Subtle haptic confirmation when DfM Raw Depth warmup unlocks (false -> true) during live AR.
  var prevDfmReady by remember { mutableStateOf(state.arTelemetry.dfmWarmup.isReady) }
  LaunchedEffect(state.arTelemetry.dfmWarmup.isReady, state.currentStep) {
    val readyNow = state.arTelemetry.dfmWarmup.isReady
    if (state.currentStep == ScanStep.AR_CAPTURE && !prevDfmReady && readyNow) {
      haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
    }
    prevDfmReady = readyNow
  }

  // Subtle haptic confirmation when a wall solve completes and arrives for verification.
  var lastSolvedKey by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(state.pendingSolvedWall) {
    val solved = state.pendingSolvedWall
    val key = solved?.let { "${it.wallId.name}:${it.features.size}:${it.reprojectionErrorPx}" }
    if (key != null && key != lastSolvedKey) {
      haptic.performHapticFeedback(HapticFeedbackType.LongPress)
    }
    lastSolvedKey = key
  }

  if (state.currentStep == ScanStep.AR_CAPTURE) {
    // Full-bleed edge-to-edge AR camera & Compose HUD overlay (Pixel 7 Pro & Pixel 10a)
    ArCaptureStep(
      state = state,
      arSessionManager = arSessionManager,
      onAttachGlSurfaceView = onAttachGlSurfaceView,
      onRequestCameraPermission = onRequestCameraPermission,
      onGoToStep = onGoToStep,
      onOpenSettings = { onShowSettings(true) },
      onSelectWall = onSelectWall,
      onToggleHeatmap = onToggleHeatmap,
      onToggleHintMode = onToggleHintMode,
      onSelectHintKind = onSelectHintKind,
      onAddTapHint = onAddTapHint,
      onUndoHint = onUndoHint,
      materialCallbacks = materialCallbacks,
      onSetForcePhotoOnly = onSetForcePhotoOnly,
      onTriggerCapture = onTriggerCapture,
      onDismissError = onDismissError,
    )
  } else if (state.currentStep == ScanStep.PERIMETER_SETUP &&
    state.perimeterInputMode == PerimeterInputMode.GUIDED_AR_PERIMETER &&
    state.solvedPerimeter == null
  ) {
    GuidedArPerimeterCaptureScreen(
      state = state,
      arSessionManager = arSessionManager,
      onAttachGlSurfaceView = onAttachGlSurfaceView,
      onRequestCameraPermission = onRequestCameraPermission,
      callbacks = guidedPerimeterCallbacks,
      onDismissError = onDismissError,
    )
  } else {
    Column(
      modifier = Modifier
        .fillMaxSize()
        .background(ScannerPalette.Background)
        .safeDrawingPadding(),
    ) {
      TopStepperHeader(
        currentStep = state.currentStep,
        solvedCount = state.solvedWalls.size,
        appUpdate = state.appUpdate,
        onGoToStep = onGoToStep,
        onOpenSettings = { onShowSettings(true) },
      )

      if (state.appUpdate.status == AppUpdateStatus.AVAILABLE ||
        state.appUpdate.status == AppUpdateStatus.DOWNLOADING ||
        state.appUpdate.status == AppUpdateStatus.READY_TO_INSTALL
      ) {
        AppUpdateBanner(
          update = state.appUpdate,
          onAction = onInstallUpdate,
        )
      }

      state.errorMessage?.let { error ->
        StatusBanner(
          text = error,
          isError = true,
          onDismiss = onDismissError,
        )
      }

      Box(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth(),
      ) {
        when (state.currentStep) {
          ScanStep.PERIMETER_SETUP -> PerimeterSetupStep(
            state = state,
            onUpdateWidth = onUpdateWidth,
            onUpdateLength = onUpdateLength,
            onUpdateCeilingH = onUpdateCeilingH,
            onUpdateKneeWallH = onUpdateKneeWallH,
            onNudgeDimension = onNudgeDimension,
            onClearLinkedRoom = onClearLinkedRoom,
            onSignInWithGoogle = onSignInWithGoogle,
            onSignOut = onSignOut,
            onSelectHouse = onSelectHouse,
            onCreateMyHouse = onCreateMyHouse,
            targetCallbacks = targetCallbacks,
            guidedCallbacks = guidedPerimeterCallbacks,
            onSelectWall = onSelectWall,
            onSetAllowGemini = onSetAllowGemini,
            onSetForcePhotoOnly = onSetForcePhotoOnly,
            onRequestCameraPermission = onRequestCameraPermission,
            onProceedToCapture = onProceedToCapture,
          )

          ScanStep.AR_CAPTURE -> Unit

          ScanStep.AR_VERIFY -> ArVerifyStep(
            state = state,
            materialCallbacks = materialCallbacks,
            onAcceptAndNext = { onAcceptWall(false) },
            onAcceptAndHandoff = { onAcceptWall(true) },
            onRescan = onRescanWall,
          )

          ScanStep.HANDOFF_SHARE -> HandoffShareStep(
            state = state,
            onRequestHandoffCode = onRequestHandoffCode,
            onOpenInWebPlanner = onOpenInWebPlanner,
            onSignInWithGoogle = onSignInWithGoogle,
            onSignOut = onSignOut,
            onSelectHouse = onSelectHouse,
            onCreateMyHouse = onCreateMyHouse,
            targetCallbacks = targetCallbacks,
            materialCallbacks = materialCallbacks,
            onUploadScanToCloudHouse = onUploadScanToCloudHouse,
            onCopyHandoffCode = onCopyHandoffCode,
            onShareJson = onShareJson,
            onScanAnotherWall = { onGoToStep(ScanStep.AR_CAPTURE) },
            onStartNewRoom = onStartNewRoom,
          )
        }
      }
    }
  }

  if (state.showSettingsDialog) {
    SettingsDialog(
      serverUrl = state.serverBaseUrl,
      allowGemini = state.allowGemini,
      forcePhotoOnly = state.forcePhotoOnly,
      statusMessage = state.statusMessage,
      appUpdate = state.appUpdate,
      onUpdateServerUrl = onUpdateServerUrl,
      onSetAllowGemini = onSetAllowGemini,
      onSetForcePhotoOnly = onSetForcePhotoOnly,
      onCheckHealth = onCheckHealth,
      onCheckForUpdate = onCheckForUpdate,
      onInstallUpdate = onInstallUpdate,
      onDismiss = { onShowSettings(false) },
    )
  }
}

@Composable
private fun TopStepperHeader(
  currentStep: ScanStep,
  solvedCount: Int,
  appUpdate: AppUpdateState,
  onGoToStep: (ScanStep) -> Unit,
  onOpenSettings: () -> Unit,
) {
  Surface(
    color = ScannerPalette.Surface,
    tonalElevation = 2.dp,
  ) {
    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Column {
          Text(
            text = "3D Room Scanner",
            style = MaterialTheme.typography.titleMedium,
            color = ScannerPalette.TextPrimary,
          )
          Text(
            text = "$solvedCount/4 walls • v${appUpdate.localVersion} (${appUpdate.localShortSha})",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.TextSecondary,
          )
        }
        IconButton(
          onClick = onOpenSettings,
          modifier = Modifier.size(48.dp),
        ) {
          Icon(
            imageVector = Icons.Filled.Settings,
            contentDescription = "Scanner settings",
            tint = ScannerPalette.TextSecondary,
          )
        }
      }

      Spacer(modifier = Modifier.height(6.dp))

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
      ) {
        ScanStep.entries.forEach { step ->
          val active = step == currentStep
          val completed = step.stepNumber < currentStep.stepNumber
          Surface(
            modifier = Modifier
              .weight(1f)
              .heightIn(min = 48.dp)
              .clip(RoundedCornerShape(10.dp))
              .clickable { onGoToStep(step) },
            color = when {
              active -> ScannerPalette.CyanDark
              completed -> ScannerPalette.EmeraldDark
              else -> ScannerPalette.SurfaceElevated
            },
            border = BorderStroke(
              width = 1.dp,
              color = when {
                active -> ScannerPalette.Cyan
                completed -> ScannerPalette.Emerald.copy(alpha = 0.6f)
                else -> ScannerPalette.Outline
              },
            ),
          ) {
            Box(
              contentAlignment = Alignment.Center,
              modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp),
            ) {
              Text(
                text = "${step.stepNumber}. ${step.label}",
                style = MaterialTheme.typography.labelMedium,
                color = when {
                  active -> ScannerPalette.Cyan
                  completed -> ScannerPalette.Emerald
                  else -> ScannerPalette.TextSecondary
                },
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
              )
            }
          }
        }
      }
    }
  }
}

@Composable
private fun StatusBanner(
  text: String,
  isError: Boolean,
  onDismiss: () -> Unit,
  modifier: Modifier = Modifier,
) {
  Row(
    modifier = modifier
      .fillMaxWidth()
      .background(if (isError) ScannerPalette.DangerDark else ScannerPalette.EmeraldDark)
      .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Icon(
      imageVector = if (isError) Icons.Filled.Warning else Icons.Filled.CheckCircle,
      contentDescription = null,
      tint = if (isError) ScannerPalette.Danger else ScannerPalette.Emerald,
      modifier = Modifier.size(18.dp),
    )
    Spacer(modifier = Modifier.width(8.dp))
    Text(
      text = text,
      style = MaterialTheme.typography.bodyMedium,
      color = ScannerPalette.TextPrimary,
      modifier = Modifier.weight(1f),
    )
    IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
      Icon(
        imageVector = Icons.Filled.Close,
        contentDescription = "Dismiss message",
        tint = ScannerPalette.TextSecondary,
        modifier = Modifier.size(18.dp),
      )
    }
  }
}

@Composable
private fun PerimeterSetupStep(
  state: WallScanUiState,
  onUpdateWidth: (String) -> Unit,
  onUpdateLength: (String) -> Unit,
  onUpdateCeilingH: (String) -> Unit,
  onUpdateKneeWallH: (String) -> Unit,
  onNudgeDimension: (PerimeterField, Double) -> Unit,
  onClearLinkedRoom: () -> Unit,
  onSignInWithGoogle: () -> Unit,
  onSignOut: () -> Unit,
  onSelectHouse: (String) -> Unit,
  onCreateMyHouse: () -> Unit,
  targetCallbacks: HouseTargetCallbacks,
  guidedCallbacks: GuidedPerimeterCallbacks,
  onSelectWall: (WallId) -> Unit,
  onSetAllowGemini: (Boolean) -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onRequestCameraPermission: () -> Unit,
  onProceedToCapture: () -> Unit,
) {
  var activeField by remember { mutableStateOf(PerimeterField.WIDTH) }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    GoogleAccountAndHouseCard(
      state = state,
      onSignInWithGoogle = onSignInWithGoogle,
      onSignOut = onSignOut,
      onSelectHouse = onSelectHouse,
      onCreateMyHouse = onCreateMyHouse,
      targetCallbacks = targetCallbacks,
    )

    state.linkedWebContext?.let { linked ->
      Surface(
        color = ScannerPalette.CyanDark,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, ScannerPalette.Cyan),
        modifier = Modifier.fillMaxWidth(),
      ) {
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Icon(
            imageVector = Icons.Filled.Link,
            contentDescription = null,
            tint = ScannerPalette.Cyan,
            modifier = Modifier.size(18.dp),
          )
          Spacer(modifier = Modifier.width(8.dp))
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = "Linked from Web Planner: ${linked.displayRoomName}",
              style = MaterialTheme.typography.titleMedium,
              color = ScannerPalette.Cyan,
            )
            Text(
              text = "Return target: ${linked.returnOrigin}",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.TextSecondary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          }
          IconButton(
            onClick = onClearLinkedRoom,
            modifier = Modifier.size(48.dp),
          ) {
            Icon(
              imageVector = Icons.Filled.Close,
              contentDescription = "Unlink Web Planner room",
              tint = ScannerPalette.TextSecondary,
              modifier = Modifier.size(18.dp),
            )
          }
        }
      }
    }

    Text(
      text = "Room Perimeter (Inches)",
      style = MaterialTheme.typography.titleLarge,
      color = ScannerPalette.TextPrimary,
    )

    // Segmented mode switcher: Guided AR Perimeter vs Manual Tape Entry (>= 48.dp targets)
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      PerimeterInputMode.entries.forEach { mode ->
        val selected = state.perimeterInputMode == mode
        Surface(
          color = if (selected) ScannerPalette.CyanDark else ScannerPalette.SurfaceElevated,
          shape = RoundedCornerShape(10.dp),
          border = BorderStroke(1.dp, if (selected) ScannerPalette.Cyan else ScannerPalette.Outline),
          modifier = Modifier
            .weight(1f)
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable { guidedCallbacks.onSetMode(mode) },
        ) {
          Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
          ) {
            Text(
              text = mode.label,
              style = MaterialTheme.typography.labelMedium,
              color = if (selected) ScannerPalette.Cyan else ScannerPalette.TextPrimary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          }
        }
      }
    }

    state.solvedPerimeter?.let { solved ->
      SolvedPerimeterCalibrationCard(
        solved = solved,
        selectedEdgeIndex = state.selectedCalibrationEdgeIndex,
        snapManhattan = state.snapManhattanAngles,
        callbacks = guidedCallbacks,
      )
    }

    Text(
      text = "Anchoring tape-measured or AR-closed wall dimensions removes VIO scale drift for sub-inch trim & door accuracy.",
      style = MaterialTheme.typography.bodyMedium,
      color = ScannerPalette.TextSecondary,
    )

    Card(
      colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
    ) {
      Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        // Live architectural feet-and-inches conversion readout
        Surface(
          color = ScannerPalette.SurfaceElevated,
          shape = RoundedCornerShape(8.dp),
          border = BorderStroke(1.dp, ScannerPalette.Outline),
          modifier = Modifier.fillMaxWidth(),
        ) {
          Text(
            text = state.liveFeetInchesSummary,
            style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
            color = if (state.perimeterErrors.isEmpty()) ScannerPalette.Cyan else ScannerPalette.Amber,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
          )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          DimensionField(
            label = "Width (in)",
            supporting = "${RoomPerimeterLimits.WIDTH_MIN_IN.toInt()}–${RoomPerimeterLimits.WIDTH_MAX_IN.toInt()}\"",
            value = state.widthInput,
            onValueChange = onUpdateWidth,
            onFocused = { activeField = PerimeterField.WIDTH },
            modifier = Modifier.weight(1f),
          )
          DimensionField(
            label = "Length (in)",
            supporting = "${RoomPerimeterLimits.LENGTH_MIN_IN.toInt()}–${RoomPerimeterLimits.LENGTH_MAX_IN.toInt()}\"",
            value = state.lengthInput,
            onValueChange = onUpdateLength,
            onFocused = { activeField = PerimeterField.LENGTH },
            modifier = Modifier.weight(1f),
          )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          DimensionField(
            label = "Ceiling H (in)",
            supporting = "${RoomPerimeterLimits.CEILING_MIN_IN.toInt()}–${RoomPerimeterLimits.CEILING_MAX_IN.toInt()}\"",
            value = state.ceilingHInput,
            onValueChange = onUpdateCeilingH,
            onFocused = { activeField = PerimeterField.CEILING },
            modifier = Modifier.weight(1f),
          )
          DimensionField(
            label = "Knee Wall H",
            supporting = "Optional ${RoomPerimeterLimits.KNEE_WALL_MIN_IN.toInt()}–${RoomPerimeterLimits.KNEE_WALL_MAX_IN.toInt()}\"",
            value = state.kneeWallHInput,
            onValueChange = onUpdateKneeWallH,
            onFocused = { activeField = PerimeterField.KNEE_WALL },
            modifier = Modifier.weight(1f),
          )
        }

        // Quick nudge & architectural preset chips (>= 48.dp touch targets)
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Text(
            text = "Quick adjust (${activeField.label}):",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.TextSecondary,
          )
          Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
          ) {
            listOf(-6.0 to "-6\"", -1.0 to "-1\"", 1.0 to "+1\"", 6.0 to "+6\"").forEach { (delta, label) ->
              AssistChip(
                onClick = { onNudgeDimension(activeField, delta) },
                label = { Text(label) },
                modifier = Modifier.heightIn(min = 48.dp),
                colors = AssistChipDefaults.assistChipColors(
                  containerColor = ScannerPalette.SurfaceElevated,
                  labelColor = ScannerPalette.TextPrimary,
                ),
              )
            }
            AssistChip(
              onClick = {
                activeField = PerimeterField.CEILING
                onUpdateCeilingH("96")
              },
              label = { Text("8' Ceil") },
              modifier = Modifier.heightIn(min = 48.dp),
            )
            AssistChip(
              onClick = {
                activeField = PerimeterField.CEILING
                onUpdateCeilingH("108")
              },
              label = { Text("9' Ceil") },
              modifier = Modifier.heightIn(min = 48.dp),
            )
            if (state.kneeWallHInput.isNotBlank()) {
              AssistChip(
                onClick = { onUpdateKneeWallH("") },
                label = { Text("Clear Knee Wall") },
                modifier = Modifier.heightIn(min = 48.dp),
              )
            }
          }
        }

        if (state.perimeterErrors.isNotEmpty()) {
          state.perimeterErrors.forEach { msg ->
            Text(
              text = "• $msg",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.Danger,
            )
          }
        }
      }
    }

    Text(
      text = "Select Starting Wall",
      style = MaterialTheme.typography.titleMedium,
      color = ScannerPalette.TextPrimary,
    )
    Row(
      modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      WallId.entries.forEach { wall ->
        val solved = wall in state.solvedWalls
        FilterChip(
          selected = state.selectedWall == wall,
          onClick = { onSelectWall(wall) },
          label = { Text(if (solved) "${wall.shortLabel} ✓" else wall.displayName) },
          modifier = Modifier.heightIn(min = 48.dp),
        )
      }
    }

    Card(
      colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
    ) {
      Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(
              text = "AI Feature Labeling (Gemini)",
              style = MaterialTheme.typography.titleMedium,
              color = ScannerPalette.TextPrimary,
            )
            Text(
              text = if (state.allowGemini) {
                "Sends EXIF-stripped wall crop to Gemini for doors, trim & glass-block labels; depth math snaps exact inches."
              } else {
                "Offline Geometry Only — deterministic RGB + Raw Depth solver with zero external AI egress."
              },
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.TextSecondary,
            )
          }
          Switch(checked = state.allowGemini, onCheckedChange = onSetAllowGemini)
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(
              text = "Photo-Only Fallback",
              style = MaterialTheme.typography.titleMedium,
              color = ScannerPalette.TextPrimary,
            )
            Text(
              text = "Bypasses the 60% DfM Raw Depth gate (lower accuracy on white-on-white trim).",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.TextSecondary,
            )
          }
          Switch(checked = state.forcePhotoOnly, onCheckedChange = onSetForcePhotoOnly)
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
          Icon(
            imageVector = Icons.Filled.Lock,
            contentDescription = null,
            tint = ScannerPalette.Emerald,
            modifier = Modifier.size(16.dp),
          )
          Spacer(modifier = Modifier.width(6.dp))
          Text(
            text = "Zero photo persistence • EXIF stripped • Play Integrity attested",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.Emerald,
          )
        }
      }
    }

    if (!state.hasCameraPermission) {
      OutlinedButton(
        onClick = onRequestCameraPermission,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
      ) {
        Icon(imageVector = Icons.Filled.CameraAlt, contentDescription = null)
        Spacer(modifier = Modifier.width(8.dp))
        Text("Grant Camera Permission for AR")
      }
    }

    Button(
      onClick = onProceedToCapture,
      enabled = state.parsedRoomDims != null,
      modifier = Modifier.fillMaxWidth().height(54.dp),
      colors = ButtonDefaults.buttonColors(
        containerColor = ScannerPalette.Cyan,
        contentColor = Color(0xFF04141D),
      ),
    ) {
      Text("Start Live AR Capture (${state.selectedWall.displayName})")
    }
  }
}

@Composable
private fun DimensionField(
  label: String,
  supporting: String,
  value: String,
  onValueChange: (String) -> Unit,
  onFocused: () -> Unit,
  modifier: Modifier = Modifier,
) {
  OutlinedTextField(
    value = value,
    onValueChange = onValueChange,
    label = { Text(label) },
    supportingText = { Text(supporting, maxLines = 1) },
    singleLine = true,
    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    modifier = modifier.onFocusChanged { focusState ->
      if (focusState.isFocused) {
        onFocused()
      }
    },
  )
}

@Composable
private fun ArCaptureStep(
  state: WallScanUiState,
  arSessionManager: ArRoomSessionManager,
  onAttachGlSurfaceView: (GLSurfaceView?) -> Unit,
  onRequestCameraPermission: () -> Unit,
  onGoToStep: (ScanStep) -> Unit,
  onOpenSettings: () -> Unit,
  onSelectWall: (WallId) -> Unit,
  onToggleHeatmap: () -> Unit,
  onToggleHintMode: () -> Unit,
  onSelectHintKind: (ScanFeatureKind) -> Unit,
  onAddTapHint: (Double, Double) -> Unit,
  onUndoHint: () -> Unit,
  materialCallbacks: MaterialSwatchCallbacks,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onTriggerCapture: () -> Unit,
  onDismissError: () -> Unit,
) {
  val telemetry = state.arTelemetry

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(ScannerPalette.Background),
  ) {
    if (state.hasCameraPermission) {
      AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { viewContext ->
          GLSurfaceView(viewContext).apply {
            preserveEGLContextOnPause = true
            setEGLContextClientVersion(2)
            setEGLConfigChooser(8, 8, 8, 8, 16, 0)
            setRenderer(ArCameraGlRenderer(arSessionManager))
            renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
            onAttachGlSurfaceView(this)
          }
        },
        onRelease = { view ->
          view.onPause()
          onAttachGlSurfaceView(null)
        },
      )
    } else {
      Box(
        modifier = Modifier
          .fillMaxSize()
          .background(ScannerPalette.Background),
        contentAlignment = Alignment.Center,
      ) {
        Column(
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.spacedBy(12.dp),
          modifier = Modifier.padding(24.dp),
        ) {
          Icon(
            imageVector = Icons.Filled.CameraAlt,
            contentDescription = null,
            tint = ScannerPalette.Cyan,
            modifier = Modifier.size(48.dp),
          )
          Text(
            text = "Camera permission is required for ARCore Raw Depth capture.",
            style = MaterialTheme.typography.titleMedium,
            color = ScannerPalette.TextPrimary,
          )
          Button(
            onClick = onRequestCameraPermission,
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Text("Enable Camera")
          }
        }
      }
    }

    // 60 FPS full-bleed density-independent Compose AR HUD overlay.
    // Screen tap gesture is ONLY attached when hint mode is explicitly armed.
    val overlayModifier = if (state.isHintModeArmed) {
      Modifier
        .fillMaxSize()
        .pointerInput(true) {
          detectTapGestures { offset ->
            if (size.width > 0 && size.height > 0) {
              onAddTapHint(
                (offset.x / size.width.toFloat()).toDouble(),
                (offset.y / size.height.toFloat()).toDouble(),
              )
            }
          }
        }
    } else {
      Modifier.fillMaxSize()
    }

    ArHudCanvasOverlay(
      telemetry = telemetry,
      showHeatmap = state.showDepthHeatmap,
      hints = state.roughHints,
      modifier = overlayModifier,
    )

    // Translucent top HUD bar inset below status bar / camera cutout
    Column(
      modifier = Modifier
        .align(Alignment.TopCenter)
        .fillMaxWidth()
        .windowInsetsPadding(
          WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal),
        )
        .padding(horizontal = 10.dp, vertical = 8.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        // Back to Perimeter Setup (48.dp touch target)
        Surface(
          color = ScannerPalette.Surface.copy(alpha = 0.84f),
          shape = CircleShape,
          border = BorderStroke(1.dp, ScannerPalette.Outline),
        ) {
          IconButton(
            onClick = { onGoToStep(ScanStep.PERIMETER_SETUP) },
            modifier = Modifier.size(48.dp),
          ) {
            Icon(
              imageVector = Icons.AutoMirrored.Filled.ArrowBack,
              contentDescription = "Back to room perimeter setup",
              tint = ScannerPalette.TextPrimary,
            )
          }
        }

        // Wall switcher pills (N / S / E / W, >= 48.dp touch targets)
        Row(
          modifier = Modifier
            .weight(1f)
            .padding(horizontal = 8.dp)
            .horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          WallId.entries.forEach { wall ->
            val selected = wall == state.selectedWall
            val solved = wall in state.solvedWalls
            Surface(
              color = when {
                selected -> ScannerPalette.CyanDark.copy(alpha = 0.92f)
                solved -> ScannerPalette.EmeraldDark.copy(alpha = 0.90f)
                else -> ScannerPalette.Surface.copy(alpha = 0.82f)
              },
              shape = RoundedCornerShape(14.dp),
              border = BorderStroke(
                1.dp,
                when {
                  selected -> ScannerPalette.Cyan
                  solved -> ScannerPalette.Emerald.copy(alpha = 0.7f)
                  else -> ScannerPalette.Outline
                },
              ),
              modifier = Modifier
                .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                .clip(RoundedCornerShape(14.dp))
                .clickable { onSelectWall(wall) },
            ) {
              Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
              ) {
                Text(
                  text = if (solved) "${wall.shortLabel} ✓" else wall.shortLabel,
                  color = when {
                    selected -> ScannerPalette.Cyan
                    solved -> ScannerPalette.Emerald
                    else -> ScannerPalette.TextPrimary
                  },
                  style = MaterialTheme.typography.titleMedium,
                )
              }
            }
          }
        }

        // Heatmap toggle (48.dp) & Settings button (48.dp)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Surface(
            color = ScannerPalette.Surface.copy(alpha = 0.84f),
            shape = CircleShape,
            border = BorderStroke(
              1.dp,
              if (state.showDepthHeatmap) ScannerPalette.Cyan else ScannerPalette.Outline,
            ),
          ) {
            IconButton(
              onClick = onToggleHeatmap,
              modifier = Modifier.size(48.dp),
            ) {
              Icon(
                imageVector = Icons.Filled.Layers,
                contentDescription = "Toggle raw depth confidence heatmap",
                tint = if (state.showDepthHeatmap) ScannerPalette.Cyan else ScannerPalette.TextPrimary,
              )
            }
          }
          Surface(
            color = ScannerPalette.Surface.copy(alpha = 0.84f),
            shape = CircleShape,
            border = BorderStroke(1.dp, ScannerPalette.Outline),
          ) {
            IconButton(
              onClick = onOpenSettings,
              modifier = Modifier.size(48.dp),
            ) {
              Icon(
                imageVector = Icons.Filled.Settings,
                contentDescription = "Scanner settings",
                tint = ScannerPalette.TextPrimary,
              )
            }
          }
        }
      }

      // Compact status badges row
      val levelOk = abs(telemetry.pitchDeg) < 4.0 && abs(telemetry.rollDeg) < 4.0
      Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        HudBadge(
          text = if (state.isDepthRequiredForCapture) "RAW DEPTH" else "PHOTO ONLY",
          color = if (state.isDepthRequiredForCapture) ScannerPalette.Cyan else ScannerPalette.Amber,
        )
        HudBadge(
          text = if (telemetry.hasVerticalPlane) "WALL PLANE" else telemetry.trackingState,
          color = if (telemetry.hasVerticalPlane) ScannerPalette.Emerald else ScannerPalette.Amber,
        )
        HudBadge(
          text = String.format(
            Locale.US,
            "P %+.1f° R %+.1f°",
            telemetry.pitchDeg,
            telemetry.rollDeg,
          ),
          color = if (levelOk) ScannerPalette.Emerald else ScannerPalette.Amber,
        )
        if (state.solvedWalls.isNotEmpty()) {
          Surface(
            color = ScannerPalette.EmeraldDark.copy(alpha = 0.90f),
            shape = RoundedCornerShape(8.dp),
            border = BorderStroke(1.dp, ScannerPalette.Emerald),
            modifier = Modifier
              .clip(RoundedCornerShape(8.dp))
              .clickable { onGoToStep(ScanStep.HANDOFF_SHARE) },
          ) {
            Text(
              text = "${state.solvedWalls.size}/4 Done →",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.Emerald,
              modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            )
          }
        }
      }

      state.errorMessage?.let { error ->
        StatusBanner(
          text = error,
          isError = true,
          onDismiss = onDismissError,
          modifier = Modifier.clip(RoundedCornerShape(10.dp)),
        )
      }
    }

    // Streamlined thumb-zone bottom capture dock respecting gesture navigation bar insets
    Surface(
      color = ScannerPalette.Surface.copy(alpha = 0.92f),
      shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
      modifier = Modifier
        .align(Alignment.BottomCenter)
        .fillMaxWidth(),
    ) {
      Column(
        modifier = Modifier
          .windowInsetsPadding(
            WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal),
          )
          .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
      ) {
        DfmWarmupMeter(
          coveragePercent = telemetry.dfmWarmup.percent,
          isReady = telemetry.dfmWarmup.isReady,
          guidance = if (state.isDepthRequiredForCapture) {
            telemetry.dfmWarmup.guidanceMessage
          } else {
            "Photo-only mode active — DfM gate bypassed"
          },
          rawDepthActive = state.isDepthRequiredForCapture,
        )

        // Expandable surface material swatch sampler bar (>= 48.dp touch targets)
        if (state.showSwatchSamplerBar) {
          Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
              horizontalArrangement = Arrangement.spacedBy(6.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              SWATCH_CATEGORIES.forEach { cat ->
                FilterChip(
                  selected = state.activeSwatchCategory == cat,
                  onClick = { materialCallbacks.onSelectCategory(cat) },
                  label = { Text(cat.displayName, style = MaterialTheme.typography.labelMedium) },
                  modifier = Modifier.heightIn(min = 48.dp),
                )
              }
            }
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween,
            ) {
              val latest = state.collectedSwatches.lastOrNull()
              if (latest != null) {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.spacedBy(8.dp),
                  modifier = Modifier.weight(1f),
                ) {
                  HexSwatchDot(hex = latest.baseColorHex)
                  Text(
                    text = "${latest.name} • ${latest.baseColorHex} • R=${String.format(Locale.US, "%.2f", latest.roughness)}",
                    style = MaterialTheme.typography.labelMedium,
                    color = ScannerPalette.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                  )
                }
              } else {
                Text(
                  text = "Aim center reticle at surface patch (~8\"×8\")",
                  style = MaterialTheme.typography.labelMedium,
                  color = ScannerPalette.TextSecondary,
                  modifier = Modifier.weight(1f),
                )
              }
              OutlinedButton(
                onClick = materialCallbacks.onCaptureSwatch,
                enabled = !state.isSamplingSwatch && state.hasCameraPermission,
                modifier = Modifier.heightIn(min = 48.dp),
              ) {
                Text(if (state.isSamplingSwatch) "Sampling…" else "Capture Swatch")
              }
            }
          }
        }

        // Photometric White-Trim WB + Sample Swatch quick chip strip (>= 48.dp targets)
        Row(
          modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          val wb = state.whiteBalanceReferenceRgb
          FilterChip(
            selected = wb != null,
            onClick = {
              if (wb != null) {
                materialCallbacks.onClearWhiteTrim()
              } else {
                materialCallbacks.onCalibrateWhiteTrim()
              }
            },
            label = {
              Text(
                text = if (wb != null) "White Trim WB ✓ (Reset)" else "White Trim WB",
                style = MaterialTheme.typography.labelMedium,
              )
            },
            modifier = Modifier.heightIn(min = 48.dp),
          )
          FilterChip(
            selected = state.showSwatchSamplerBar,
            onClick = materialCallbacks.onToggleSwatchBar,
            leadingIcon = {
              Icon(
                imageVector = Icons.Filled.Palette,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
              )
            },
            label = {
              Text(
                text = if (state.collectedSwatches.isEmpty()) {
                  "Sample Swatch"
                } else {
                  "Swatches (${state.collectedSwatches.size})"
                },
                style = MaterialTheme.typography.labelMedium,
              )
            },
            modifier = Modifier.heightIn(min = 48.dp),
          )
        }

        // Expandable feature-hint kind chips ONLY shown while hint mode is explicitly armed
        if (state.isHintModeArmed) {
          Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
              text = "Tap wall to pin ${state.activeHintKind.displayName} (${state.roughHints.size}/16):",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.Cyan,
            )
            Row(
              modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
              horizontalArrangement = Arrangement.spacedBy(6.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              HINT_KINDS.forEach { kind ->
                FilterChip(
                  selected = state.activeHintKind == kind,
                  onClick = { onSelectHintKind(kind) },
                  label = { Text(kind.displayName, style = MaterialTheme.typography.labelMedium) },
                  modifier = Modifier.heightIn(min = 48.dp),
                )
              }
            }
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          // Explicit "+ Hint" / "Hints (N)" arming toggle (>= 48.dp touch target)
          FilterChip(
            selected = state.isHintModeArmed,
            onClick = onToggleHintMode,
            leadingIcon = {
              Icon(
                imageVector = Icons.Filled.AddLocationAlt,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
              )
            },
            label = {
              Text(
                text = when {
                  state.isHintModeArmed -> "Hint On (${state.roughHints.size})"
                  state.roughHints.isNotEmpty() -> "Hints (${state.roughHints.size})"
                  else -> "+ Hint"
                },
                style = MaterialTheme.typography.labelMedium,
              )
            },
            modifier = Modifier.heightIn(min = 48.dp),
          )

          if (state.roughHints.isNotEmpty()) {
            Surface(
              color = ScannerPalette.SurfaceElevated,
              shape = CircleShape,
              border = BorderStroke(1.dp, ScannerPalette.Outline),
            ) {
              IconButton(
                onClick = onUndoHint,
                modifier = Modifier.size(48.dp),
              ) {
                Icon(
                  imageVector = Icons.AutoMirrored.Filled.Undo,
                  contentDescription = "Undo last feature hint",
                  tint = ScannerPalette.TextPrimary,
                )
              }
            }
          }

          Spacer(modifier = Modifier.weight(1f))

          if (state.isDepthRequiredForCapture && !telemetry.dfmWarmup.isReady) {
            TextButton(
              onClick = { onSetForcePhotoOnly(true) },
              modifier = Modifier.heightIn(min = 48.dp),
            ) {
              Text("Use Photo", style = MaterialTheme.typography.labelMedium)
            }
          }

          Button(
            onClick = onTriggerCapture,
            enabled = state.canCaptureNow && state.hasCameraPermission,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.heightIn(min = 52.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            colors = ButtonDefaults.buttonColors(
              containerColor = if (state.canCaptureNow) ScannerPalette.Emerald else ScannerPalette.SurfaceElevated,
              contentColor = if (state.canCaptureNow) Color(0xFF041B0D) else ScannerPalette.TextSecondary,
            ),
          ) {
            if (state.isSolvingWall) {
              CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = ScannerPalette.TextPrimary,
              )
              Spacer(modifier = Modifier.width(8.dp))
              Text("Solving...")
            } else {
              Icon(
                imageVector = Icons.Filled.CameraAlt,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
              )
              Spacer(modifier = Modifier.width(8.dp))
              Text(if (state.canCaptureNow) "Capture" else "Sweep...")
            }
          }
        }
      }
    }
  }
}

@Composable
private fun DfmWarmupMeter(
  coveragePercent: Int,
  isReady: Boolean,
  guidance: String,
  rawDepthActive: Boolean,
) {
  val accent = when {
    !rawDepthActive -> ScannerPalette.Amber
    isReady -> ScannerPalette.Emerald
    else -> ScannerPalette.Amber
  }
  val targetPct = (DepthFrameEncoder.DFM_READY_COVERAGE_RATIO * 100.0).roundToInt()

  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text(
        text = guidance,
        style = MaterialTheme.typography.labelMedium,
        color = accent,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.weight(1f),
      )
      Text(
        text = "Target $targetPct%",
        style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
        color = ScannerPalette.TextSecondary,
      )
    }
    Box(modifier = Modifier.fillMaxWidth().height(8.dp)) {
      LinearProgressIndicator(
        progress = { (coveragePercent / 100f).coerceIn(0f, 1f) },
        color = accent,
        trackColor = ScannerPalette.SurfaceElevated,
        modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(4.dp)),
      )
      Canvas(modifier = Modifier.fillMaxSize()) {
        val x = size.width * DepthFrameEncoder.DFM_READY_COVERAGE_RATIO.toFloat()
        drawLine(
          color = Color.White,
          start = Offset(x, 0f),
          end = Offset(x, size.height),
          strokeWidth = 2.dp.toPx(),
        )
      }
    }
  }
}

@Composable
private fun ArHudCanvasOverlay(
  telemetry: ArTelemetryState,
  showHeatmap: Boolean,
  hints: List<RoughFeatureHintDto>,
  modifier: Modifier = Modifier,
) {
  Canvas(modifier = modifier) {
    // Density-independent stroke, dash, pin, and reticle dimensions (Pixel 7 Pro 3.5x & Pixel 10a 2.625x)
    val quadStrokePx = 2.dp.toPx()
    val dashOnPx = 10.dp.toPx()
    val dashOffPx = 7.dp.toPx()
    val cornerOuterRadiusPx = 6.dp.toPx()
    val cornerInnerRadiusPx = 2.5.dp.toPx()
    val reticleRadiusPx = 24.dp.toPx()
    val reticleStrokePx = 1.5.dp.toPx()
    val crosshairHalfLenPx = 32.dp.toPx()
    val crosshairStrokePx = 1.dp.toPx()
    val bubbleRadiusPx = 7.dp.toPx()
    val bubbleDegScalePx = 2.2.dp.toPx()
    val maxBubbleOffsetPx = 30.dp.toPx()
    val hintHaloRadiusPx = 14.dp.toPx()
    val hintRingRadiusPx = 9.dp.toPx()
    val hintRingStrokePx = 2.dp.toPx()
    val hintDotRadiusPx = 2.5.dp.toPx()

    // Optional raw depth confidence heatmap grid
    if (showHeatmap && telemetry.depthHeatmapGrid.isNotEmpty()) {
      val cellW = size.width / telemetry.heatmapCols
      val cellH = size.height / telemetry.heatmapRows
      for (r in 0 until telemetry.heatmapRows) {
        for (c in 0 until telemetry.heatmapCols) {
          val conf = telemetry.depthHeatmapGrid[r * telemetry.heatmapCols + c]
          val color = if (conf >= 0.5f) {
            ScannerPalette.Emerald.copy(alpha = 0.08f + conf * 0.24f)
          } else {
            ScannerPalette.Amber.copy(alpha = 0.05f + conf * 0.16f)
          }
          drawRect(
            color = color,
            topLeft = Offset(c * cellW, r * cellH),
            size = Size(cellW, cellH),
          )
        }
      }
    }

    // Wall corner quad & pins
    val pts = telemetry.wallCornersNormalized.map {
      Offset(it.x.toFloat() * size.width, it.y.toFloat() * size.height)
    }
    if (pts.size == 4) {
      val path = Path().apply {
        moveTo(pts[0].x, pts[0].y)
        lineTo(pts[1].x, pts[1].y)
        lineTo(pts[2].x, pts[2].y)
        lineTo(pts[3].x, pts[3].y)
        close()
      }
      val quadColor = if (telemetry.hasVerticalPlane) ScannerPalette.Emerald else ScannerPalette.Cyan
      drawPath(
        path = path,
        color = quadColor.copy(alpha = 0.08f),
      )
      drawPath(
        path = path,
        color = quadColor,
        style = Stroke(
          width = quadStrokePx,
          pathEffect = PathEffect.dashPathEffect(floatArrayOf(dashOnPx, dashOffPx)),
        ),
      )
      pts.forEach { corner ->
        drawCircle(color = quadColor, radius = cornerOuterRadiusPx, center = corner)
        drawCircle(color = Color.White, radius = cornerInnerRadiusPx, center = corner)
      }
    }

    // Gravity pitch/roll leveler bubble centered on screen
    val center = Offset(size.width / 2f, size.height / 2f)
    val levelOk = abs(telemetry.pitchDeg) < 4.0 && abs(telemetry.rollDeg) < 4.0
    val bubbleColor = if (levelOk) ScannerPalette.Emerald else ScannerPalette.Amber
    val bubbleOffset = Offset(
      x = (telemetry.rollDeg.toFloat() * bubbleDegScalePx).coerceIn(-maxBubbleOffsetPx, maxBubbleOffsetPx),
      y = (telemetry.pitchDeg.toFloat() * bubbleDegScalePx).coerceIn(-maxBubbleOffsetPx, maxBubbleOffsetPx),
    )
    drawCircle(
      color = Color.White.copy(alpha = 0.45f),
      radius = reticleRadiusPx,
      center = center,
      style = Stroke(width = reticleStrokePx),
    )
    drawLine(
      color = Color.White.copy(alpha = 0.35f),
      start = Offset(center.x - crosshairHalfLenPx, center.y),
      end = Offset(center.x + crosshairHalfLenPx, center.y),
      strokeWidth = crosshairStrokePx,
    )
    drawLine(
      color = Color.White.copy(alpha = 0.35f),
      start = Offset(center.x, center.y - crosshairHalfLenPx),
      end = Offset(center.x, center.y + crosshairHalfLenPx),
      strokeWidth = crosshairStrokePx,
    )
    drawCircle(
      color = bubbleColor.copy(alpha = 0.9f),
      radius = bubbleRadiusPx,
      center = center + bubbleOffset,
    )

    // User tap-to-hint markers
    hints.forEach { hint ->
      val p = Offset(hint.x.toFloat() * size.width, hint.y.toFloat() * size.height)
      drawCircle(color = ScannerPalette.Cyan.copy(alpha = 0.3f), radius = hintHaloRadiusPx, center = p)
      drawCircle(
        color = ScannerPalette.Cyan,
        radius = hintRingRadiusPx,
        center = p,
        style = Stroke(width = hintRingStrokePx, cap = StrokeCap.Round),
      )
      drawCircle(color = Color.White, radius = hintDotRadiusPx, center = p)
    }
  }
}

@Composable
private fun HudBadge(text: String, color: Color) {
  Surface(
    color = ScannerPalette.Background.copy(alpha = 0.80f),
    shape = RoundedCornerShape(6.dp),
    border = BorderStroke(1.dp, color.copy(alpha = 0.8f)),
  ) {
    Text(
      text = text,
      style = MaterialTheme.typography.labelMedium,
      color = color,
      modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
    )
  }
}

@Composable
private fun ArVerifyStep(
  state: WallScanUiState,
  materialCallbacks: MaterialSwatchCallbacks,
  onAcceptAndNext: () -> Unit,
  onAcceptAndHandoff: () -> Unit,
  onRescan: () -> Unit,
) {
  val wall = state.pendingSolvedWall ?: state.solvedWalls[state.selectedWall]
  if (wall == null) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text("No solved wall yet.", color = ScannerPalette.TextSecondary)
        Spacer(modifier = Modifier.height(10.dp))
        Button(
          onClick = onRescan,
          modifier = Modifier.heightIn(min = 48.dp),
        ) {
          Text("Back to Capture")
        }
      }
    }
    return
  }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Text(
      text = "Verify ${wall.wallId.displayName}",
      style = MaterialTheme.typography.titleLarge,
      color = ScannerPalette.TextPrimary,
    )
    Text(
      text = String.format(
        Locale.US,
        "%.1f\" × %.1f\" • Reproj %.2f px • Depth %.0f%% • %s",
        wall.wallWidthIn,
        wall.wallHeightIn,
        wall.reprojectionErrorPx,
        (wall.depthCoverageRatio ?: 0.0) * 100.0,
        wall.detectorUsed ?: "edge_depth",
      ),
      style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
      color = ScannerPalette.Emerald,
    )

    Card(
      colors = CardDefaults.cardColors(containerColor = Color(0xFF0A1412)),
      border = BorderStroke(1.dp, ScannerPalette.Emerald.copy(alpha = 0.6f)),
    ) {
      Box(
        modifier = Modifier
          .fillMaxWidth()
          .height(250.dp)
          .padding(14.dp),
      ) {
        WallWireframePreview(wall = wall, modifier = Modifier.fillMaxSize())
      }
    }

    wall.baseboard?.let { bb ->
      Card(
        colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
        border = BorderStroke(1.dp, ScannerPalette.Outline),
      ) {
        Row(
          modifier = Modifier.fillMaxWidth().padding(12.dp),
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Text("Baseboard", style = MaterialTheme.typography.titleMedium, color = ScannerPalette.TextPrimary)
          Text(
            text = String.format(
              Locale.US,
              "%.2f\" H  (%.0f%% conf)",
              bb.heightIn,
              bb.confidence * 100.0,
            ),
            style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace),
            color = ScannerPalette.Emerald,
          )
        }
      }
    }

    if (wall.sampledWallColorHex != null || wall.sampledTrimColorHex != null) {
      Card(
        colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
        border = BorderStroke(1.dp, ScannerPalette.Cyan.copy(alpha = 0.5f)),
      ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(
            text = "Sampled Wall & Trim Palette (De-Lit Oklab)",
            style = MaterialTheme.typography.titleMedium,
            color = ScannerPalette.TextPrimary,
          )
          Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            wall.sampledWallColorHex?.let { hex ->
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                HexSwatchDot(hex = hex)
                Text("Wall $hex", style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace))
              }
            }
            wall.sampledTrimColorHex?.let { hex ->
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                HexSwatchDot(hex = hex)
                Text("Trim $hex", style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace))
              }
            }
            wall.estimatedRoughness?.let { rough ->
              Text(
                text = String.format(Locale.US, "Roughness %.2f", rough),
                style = MaterialTheme.typography.labelMedium,
                color = ScannerPalette.TextSecondary,
              )
            }
          }
        }
      }
    }

    if (state.collectedSwatches.isNotEmpty()) {
      CollectedMaterialSwatchesCard(
        swatches = state.collectedSwatches,
        approvedIds = state.approvedSwatchIds,
        callbacks = materialCallbacks,
      )
    }

    if (!wall.warnings.isNullOrEmpty()) {
      Card(
        colors = CardDefaults.cardColors(containerColor = ScannerPalette.AmberDark),
        border = BorderStroke(1.dp, ScannerPalette.Amber),
      ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
          wall.warnings.forEach { warn ->
            Text("⚠ $warn", style = MaterialTheme.typography.bodyMedium, color = ScannerPalette.TextPrimary)
          }
        }
      }
    }

    Text(
      text = "Detected Features (${wall.features.size})",
      style = MaterialTheme.typography.titleMedium,
      color = ScannerPalette.TextPrimary,
    )
    wall.features.forEach { feature ->
      Card(
        colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
        border = BorderStroke(1.dp, ScannerPalette.Outline),
      ) {
        Row(
          modifier = Modifier.fillMaxWidth().padding(12.dp),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = feature.label ?: feature.kind.displayName,
              style = MaterialTheme.typography.titleMedium,
              color = ScannerPalette.TextPrimary,
            )
            Text(
              text = String.format(
                Locale.US,
                "Offset %.1f\" • Bottom %.1f\" • %.1f\" W × %.1f\" H",
                feature.offsetIn,
                feature.bottomIn,
                feature.widthIn,
                feature.heightIn,
              ),
              style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
              color = ScannerPalette.TextSecondary,
            )
          }
          Text(
            text = "${(feature.confidence * 100).roundToInt()}%",
            style = MaterialTheme.typography.titleMedium.copy(fontFamily = FontFamily.Monospace),
            color = if (feature.confidence >= 0.75) ScannerPalette.Emerald else ScannerPalette.Amber,
          )
        }
      }
    }

    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      OutlinedButton(
        onClick = onRescan,
        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
      ) {
        Icon(imageVector = Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text("Rescan")
      }
      Button(
        onClick = onAcceptAndNext,
        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
        colors = ButtonDefaults.buttonColors(
          containerColor = ScannerPalette.Emerald,
          contentColor = Color(0xFF041B0D),
        ),
      ) {
        Text("Accept & Next")
      }
    }

    Button(
      onClick = onAcceptAndHandoff,
      modifier = Modifier.fillMaxWidth().height(50.dp),
      colors = ButtonDefaults.buttonColors(
        containerColor = ScannerPalette.Cyan,
        contentColor = Color(0xFF04141D),
      ),
    ) {
      Text("Accept & Send to 3D Planner")
    }
  }
}

@Composable
private fun WallWireframePreview(wall: SolvedWall, modifier: Modifier = Modifier) {
  Canvas(modifier = modifier) {
    val wallStrokePx = 2.dp.toPx()
    val baseboardLinePx = 1.5.dp.toPx()
    val featureStrokePx = 1.75.dp.toPx()
    val gridLinePx = 1.dp.toPx()

    val scaleX = size.width / wall.wallWidthIn.toFloat().coerceAtLeast(1f)
    val scaleY = size.height / wall.wallHeightIn.toFloat().coerceAtLeast(1f)
    val scale = minOf(scaleX, scaleY)
    val drawW = wall.wallWidthIn.toFloat() * scale
    val drawH = wall.wallHeightIn.toFloat() * scale
    val originX = (size.width - drawW) / 2f
    val originY = (size.height - drawH) / 2f

    drawRect(
      color = ScannerPalette.Emerald,
      topLeft = Offset(originX, originY),
      size = Size(drawW, drawH),
      style = Stroke(width = wallStrokePx),
    )

    wall.baseboard?.let { bb ->
      val bbH = bb.heightIn.toFloat() * scale
      drawRect(
        color = ScannerPalette.Emerald.copy(alpha = 0.25f),
        topLeft = Offset(originX, originY + drawH - bbH),
        size = Size(drawW, bbH),
      )
      drawLine(
        color = ScannerPalette.Emerald,
        start = Offset(originX, originY + drawH - bbH),
        end = Offset(originX + drawW, originY + drawH - bbH),
        strokeWidth = baseboardLinePx,
      )
    }

    wall.features.forEach { feat ->
      val x = originX + feat.offsetIn.toFloat() * scale
      val w = feat.widthIn.toFloat() * scale
      val h = feat.heightIn.toFloat() * scale
      val y = originY + drawH - (feat.bottomIn.toFloat() + feat.heightIn.toFloat()) * scale
      val strokeColor = if (feat.confidence >= 0.75) ScannerPalette.Emerald else ScannerPalette.Amber
      drawRect(
        color = strokeColor.copy(alpha = 0.2f),
        topLeft = Offset(x, y),
        size = Size(w, h),
      )
      drawRect(
        color = strokeColor,
        topLeft = Offset(x, y),
        size = Size(w, h),
        style = Stroke(width = featureStrokePx),
      )

      val cols = feat.gridCols ?: 0
      val rows = feat.gridRows ?: 0
      if (cols in 2..12 && rows in 2..12) {
        for (c in 1 until cols) {
          val gx = x + w * c / cols
          drawLine(strokeColor.copy(alpha = 0.65f), Offset(gx, y), Offset(gx, y + h), gridLinePx)
        }
        for (r in 1 until rows) {
          val gy = y + h * r / rows
          drawLine(strokeColor.copy(alpha = 0.65f), Offset(x, gy), Offset(x + w, gy), gridLinePx)
        }
      }
    }
  }
}

@Composable
private fun HandoffShareStep(
  state: WallScanUiState,
  onRequestHandoffCode: () -> Unit,
  onOpenInWebPlanner: () -> Unit,
  onSignInWithGoogle: () -> Unit,
  onSignOut: () -> Unit,
  onSelectHouse: (String) -> Unit,
  onCreateMyHouse: () -> Unit,
  targetCallbacks: HouseTargetCallbacks,
  materialCallbacks: MaterialSwatchCallbacks,
  onUploadScanToCloudHouse: () -> Unit,
  onCopyHandoffCode: (String) -> Unit,
  onShareJson: () -> Unit,
  onScanAnotherWall: () -> Unit,
  onStartNewRoom: () -> Unit,
) {
  var showRawJson by remember { mutableStateOf(false) }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    Text(
      text = "Send to 3D Planner",
      style = MaterialTheme.typography.titleLarge,
      color = ScannerPalette.TextPrimary,
    )

    GoogleAccountAndHouseCard(
      state = state,
      onSignInWithGoogle = onSignInWithGoogle,
      onSignOut = onSignOut,
      onSelectHouse = onSelectHouse,
      onCreateMyHouse = onCreateMyHouse,
      targetCallbacks = targetCallbacks,
    )

    state.linkedWebContext?.let { linked ->
      Text(
        text = "Target room: ${linked.displayRoomName} (${linked.returnOrigin})",
        style = MaterialTheme.typography.labelMedium,
        color = ScannerPalette.Cyan,
      )
    }

    if (state.collectedSwatches.isNotEmpty()) {
      CollectedMaterialSwatchesCard(
        swatches = state.collectedSwatches,
        approvedIds = state.approvedSwatchIds,
        callbacks = materialCallbacks,
      )
    }

    state.targetSummary?.let { summary ->
      Text(
        text = "Save target: $summary",
        style = MaterialTheme.typography.titleMedium,
        color = if (state.needsRoomSelection) ScannerPalette.Amber else ScannerPalette.Emerald,
      )
      if (state.needsRoomSelection) {
        Text(
          text = "Select a target room in the picker above before saving to Cloud House.",
          style = MaterialTheme.typography.labelMedium,
          color = ScannerPalette.Amber,
        )
      }
    }

    if (state.authUser != null) {
      val uploaded = state.lastUploadedScan
      Button(
        onClick = onUploadScanToCloudHouse,
        enabled = state.canUploadScanToSelectedHouse,
        modifier = Modifier.fillMaxWidth().height(54.dp),
        colors = ButtonDefaults.buttonColors(
          containerColor = if (uploaded != null) ScannerPalette.EmeraldDark else ScannerPalette.Emerald,
          contentColor = if (uploaded != null) ScannerPalette.Emerald else Color(0xFF041B0D),
        ),
      ) {
        if (state.isUploadingScanToHouse) {
          CircularProgressIndicator(
            modifier = Modifier.size(18.dp),
            strokeWidth = 2.dp,
            color = Color(0xFF041B0D),
          )
          Spacer(modifier = Modifier.width(8.dp))
          Text("Saving Scan to Cloud House…", fontWeight = FontWeight.SemiBold)
        } else {
          Icon(
            imageVector = if (uploaded != null) Icons.Filled.CheckCircle else Icons.Filled.CloudUpload,
            contentDescription = null,
            modifier = Modifier.size(18.dp),
          )
          Spacer(modifier = Modifier.width(8.dp))
          Text(
            text = if (uploaded != null) {
              "Saved to ${state.selectedHouse?.name ?: "Cloud House"} ✓"
            } else {
              "Save Scan to Cloud House"
            },
            fontWeight = FontWeight.SemiBold,
          )
        }
      }
    }

    // Primary one-tap return deep-link CTA to Web 3D Planner
    Button(
      onClick = onOpenInWebPlanner,
      enabled = !state.isCreatingHandoff && state.solvedWalls.isNotEmpty(),
      modifier = Modifier.fillMaxWidth().height(54.dp),
      colors = ButtonDefaults.buttonColors(
        containerColor = ScannerPalette.Cyan,
        contentColor = Color(0xFF04141D),
      ),
    ) {
      if (state.isCreatingHandoff) {
        CircularProgressIndicator(
          modifier = Modifier.size(18.dp),
          strokeWidth = 2.dp,
          color = Color(0xFF04141D),
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text("Preparing Web Handoff…", fontWeight = FontWeight.SemiBold)
      } else {
        Icon(
          imageVector = Icons.AutoMirrored.Filled.OpenInNew,
          contentDescription = null,
          modifier = Modifier.size(18.dp),
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text("Open in Web 3D Planner →", fontWeight = FontWeight.SemiBold)
      }
    }

    Card(
      colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
      border = BorderStroke(1.dp, ScannerPalette.Cyan.copy(alpha = 0.6f)),
    ) {
      Column(
        modifier = Modifier.fillMaxWidth().padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        Text(
          text = "6-CHARACTER HANDOFF CODE",
          style = MaterialTheme.typography.labelMedium,
          color = ScannerPalette.Cyan,
        )

        val formatted = state.formattedHandoffCode
        if (formatted != null) {
          Text(
            text = formatted,
            style = MaterialTheme.typography.displaySmall,
            color = ScannerPalette.TextPrimary,
            modifier = Modifier
              .border(1.dp, ScannerPalette.Emerald, RoundedCornerShape(12.dp))
              .background(ScannerPalette.EmeraldDark, RoundedCornerShape(12.dp))
              .padding(horizontal = 24.dp, vertical = 12.dp),
          )
          Text(
            text = "Expires in ${(state.handoffResponse?.ttlSeconds ?: 900) / 60} min • Geometry JSON only (zero photos)",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.Emerald,
          )
          OutlinedButton(
            onClick = { state.handoffResponse?.code?.let(onCopyHandoffCode) },
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Icon(imageVector = Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Copy Code")
          }
        } else {
          Text(
            text = "Or generate a standalone 6-character code for desktop browser entry.",
            style = MaterialTheme.typography.bodyMedium,
            color = ScannerPalette.TextSecondary,
          )
          OutlinedButton(
            onClick = onRequestHandoffCode,
            enabled = !state.isCreatingHandoff && state.solvedWalls.isNotEmpty(),
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Text("Generate Handoff Code")
          }
        }
      }
    }

    Button(
      onClick = onShareJson,
      enabled = state.solvedWalls.isNotEmpty(),
      modifier = Modifier.fillMaxWidth().height(50.dp),
      colors = ButtonDefaults.buttonColors(
        containerColor = ScannerPalette.Emerald,
        contentColor = Color(0xFF041B0D),
      ),
    ) {
      Icon(imageVector = Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(18.dp))
      Spacer(modifier = Modifier.width(8.dp))
      Text("Share .json File (Offline Handoff)")
    }

    Card(
      colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
    ) {
      Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
          text = "Solved Walls Summary (${state.solvedWalls.size}/4)",
          style = MaterialTheme.typography.titleMedium,
          color = ScannerPalette.TextPrimary,
        )
        WallId.entries.forEach { wallId ->
          val solved = state.solvedWalls[wallId]
          if (solved != null) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
            ) {
              Text(wallId.displayName, color = ScannerPalette.TextPrimary)
              Text(
                "${solved.features.size} features • ${"%.1f".format(Locale.US, solved.wallWidthIn)}\"×${"%.1f".format(Locale.US, solved.wallHeightIn)}\"",
                style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
                color = ScannerPalette.Emerald,
              )
            }
          }
        }

        TextButton(
          onClick = { showRawJson = !showRawJson },
          modifier = Modifier.heightIn(min = 48.dp),
        ) {
          Text(if (showRawJson) "Hide JSON Preview" else "Show room-vision-v1 JSON Preview")
        }
        if (showRawJson) {
          val preview = state.exportJsonPreview.orEmpty()
          Text(
            text = preview,
            fontFamily = FontFamily.Monospace,
            fontSize = 11.sp,
            lineHeight = 15.sp,
            color = ScannerPalette.TextSecondary,
            modifier = Modifier
              .fillMaxWidth()
              .background(ScannerPalette.Background, RoundedCornerShape(8.dp))
              .padding(10.dp),
          )
        }
      }
    }

    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      OutlinedButton(
        onClick = onScanAnotherWall,
        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
      ) {
        Text("Scan Another Wall")
      }
      OutlinedButton(
        onClick = onStartNewRoom,
        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
      ) {
        Text("New Room")
      }
    }
  }
}

@Composable
private fun GoogleAccountAndHouseCard(
  state: WallScanUiState,
  onSignInWithGoogle: () -> Unit,
  onSignOut: () -> Unit,
  onSelectHouse: (String) -> Unit,
  onCreateMyHouse: () -> Unit,
  targetCallbacks: HouseTargetCallbacks,
) {
  Card(
    colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
    border = BorderStroke(
      1.dp,
      if (state.authUser != null) ScannerPalette.Cyan.copy(alpha = 0.5f) else ScannerPalette.Outline,
    ),
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      val user = state.authUser
      if (user == null) {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          Icon(
            imageVector = Icons.Filled.AccountCircle,
            contentDescription = null,
            tint = ScannerPalette.Cyan,
            modifier = Modifier.size(22.dp),
          )
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = "Google Account & Cloud House",
              style = MaterialTheme.typography.titleMedium,
              color = ScannerPalette.TextPrimary,
            )
            Text(
              text = "Sign in to sync scans directly to your household and authenticate solver calls on sideloaded builds.",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.TextSecondary,
            )
          }
        }
        Button(
          onClick = onSignInWithGoogle,
          enabled = !state.isAuthBusy,
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
          colors = ButtonDefaults.buttonColors(
            containerColor = ScannerPalette.Cyan,
            contentColor = Color(0xFF04141D),
          ),
        ) {
          if (state.isAuthBusy) {
            CircularProgressIndicator(
              modifier = Modifier.size(16.dp),
              strokeWidth = 2.dp,
              color = Color(0xFF04141D),
            )
            Spacer(modifier = Modifier.width(8.dp))
          }
          Text("Sign in with Google", fontWeight = FontWeight.SemiBold)
        }
      } else {
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f),
          ) {
            Icon(
              imageVector = Icons.Filled.AccountCircle,
              contentDescription = null,
              tint = ScannerPalette.Emerald,
              modifier = Modifier.size(24.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
              Text(
                text = user.displayName,
                style = MaterialTheme.typography.titleMedium,
                color = ScannerPalette.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
              )
              if (user.maskedEmail.isNotEmpty()) {
                Text(
                  text = user.maskedEmail,
                  style = MaterialTheme.typography.labelMedium,
                  color = ScannerPalette.TextSecondary,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis,
                )
              }
            }
          }
          TextButton(
            onClick = onSignOut,
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Text("Sign Out", color = ScannerPalette.TextSecondary)
          }
        }

        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          Icon(
            imageVector = Icons.Filled.Home,
            contentDescription = null,
            tint = ScannerPalette.Cyan,
            modifier = Modifier.size(16.dp),
          )
          Text(
            text = "Target Cloud House",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.Cyan,
          )
        }

        if (state.isLoadingHouses) {
          LinearProgressIndicator(
            modifier = Modifier.fillMaxWidth().height(4.dp),
            color = ScannerPalette.Cyan,
            trackColor = ScannerPalette.SurfaceElevated,
          )
        } else if (state.houses.isNotEmpty()) {
          Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
          ) {
            state.houses.forEach { house ->
              val isSelected = house.houseId == state.selectedHouseId
              val roleLabel = if (house.canEditAndScan) {
                house.role.displayName
              } else {
                "Viewer (Read-Only)"
              }
              FilterChip(
                selected = isSelected,
                enabled = house.canEditAndScan,
                onClick = { onSelectHouse(house.houseId) },
                label = { Text("${house.name} • $roleLabel") },
                modifier = Modifier.heightIn(min = 48.dp),
              )
            }
          }
        }

        val hasViewerHouse = state.houses.any { !it.canEditAndScan }
        if (hasViewerHouse) {
          Text(
            text = "Viewer houses are read-only and disabled as scan upload targets. Select an Owner or Editor house.",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.Amber,
          )
        }

        state.selectedHouse?.let { house ->
          if (house.canEditAndScan) {
            HouseFloorRoomPicker(state = state, callbacks = targetCallbacks)
          } else {
            Text(
              text = "${house.name} is read-only (Viewer). Floors and rooms cannot be added or scanned into.",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.Amber,
            )
          }
        }

        if (!state.isLoadingHouses && !state.hasAnyEditableHouse) {
          OutlinedButton(
            onClick = onCreateMyHouse,
            enabled = !state.isCreatingHouse,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
          ) {
            if (state.isCreatingHouse) {
              CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
              Spacer(modifier = Modifier.width(8.dp))
            } else {
              Icon(imageVector = Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
              Spacer(modifier = Modifier.width(6.dp))
            }
            Text("+ Create My House")
          }
        }
      }
    }
  }
}

private data class MaterialSwatchCallbacks(
  val onCalibrateWhiteTrim: () -> Unit,
  val onClearWhiteTrim: () -> Unit,
  val onToggleSwatchBar: () -> Unit,
  val onSelectCategory: (MaterialCategoryDto) -> Unit,
  val onCaptureSwatch: () -> Unit,
  val onToggleApproval: (String) -> Unit,
  val onRemoveSwatch: (String) -> Unit,
)

@Composable
private fun HexSwatchDot(hex: String) {
  val parsedColor = remember(hex) {
    runCatching {
      val clean = hex.trim().removePrefix("#")
      if (clean.length == 6) Color(0xFF000000 or clean.toLong(16)) else ScannerPalette.Cyan
    }.getOrDefault(ScannerPalette.Cyan)
  }
  Box(
    modifier = Modifier
      .size(22.dp)
      .clip(CircleShape)
      .background(parsedColor)
      .border(1.dp, Color.White.copy(alpha = 0.7f), CircleShape),
  )
}

@Composable
private fun CollectedMaterialSwatchesCard(
  swatches: List<SampledMaterialSwatchDto>,
  approvedIds: Set<String>,
  callbacks: MaterialSwatchCallbacks,
) {
  Card(
    colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
    border = BorderStroke(1.dp, ScannerPalette.Outline),
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      Text(
        text = "Material Swatches (${approvedIds.size}/${swatches.size} approved)",
        style = MaterialTheme.typography.titleMedium,
        color = ScannerPalette.TextPrimary,
      )
      swatches.forEach { swatch ->
        val approved = swatch.id in approvedIds
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          HexSwatchDot(hex = swatch.baseColorHex)
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = swatch.name,
              style = MaterialTheme.typography.bodyMedium,
              color = ScannerPalette.TextPrimary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
            val syncTag = if (swatch.swatchStoragePath != null) " • Cloud WebP ✓" else ""
            Text(
              text = "${swatch.category.displayName} • ${swatch.baseColorHex} • ${swatch.repeatWidthIn.toInt()}\"×${swatch.repeatHeightIn.toInt()}\"$syncTag",
              style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
              color = ScannerPalette.TextSecondary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          }
          FilterChip(
            selected = approved,
            onClick = { callbacks.onToggleApproval(swatch.id) },
            label = { Text(if (approved) "Approved" else "Skip") },
            modifier = Modifier.heightIn(min = 48.dp),
          )
          IconButton(
            onClick = { callbacks.onRemoveSwatch(swatch.id) },
            modifier = Modifier.size(48.dp),
          ) {
            Icon(
              imageVector = Icons.Filled.Delete,
              contentDescription = "Remove swatch ${swatch.name}",
              tint = ScannerPalette.TextSecondary,
            )
          }
        }
      }
    }
  }
}

private data class GuidedPerimeterCallbacks(
  val onSetMode: (PerimeterInputMode) -> Unit,
  val onPinCorner: () -> Unit,
  val onUndoCorner: () -> Unit,
  val onCloseLoop: () -> Unit,
  val onPinCeiling: () -> Unit,
  val onPinKneeWall: () -> Unit,
  val onReset: () -> Unit,
  val onSetSnapManhattan: (Boolean) -> Unit,
  val onSelectCalibrationEdge: (Int) -> Unit,
  val onCalibrateWithTape: (Int, Double) -> Unit,
)

@Composable
private fun GuidedArPerimeterCaptureScreen(
  state: WallScanUiState,
  arSessionManager: ArRoomSessionManager,
  onAttachGlSurfaceView: (GLSurfaceView?) -> Unit,
  onRequestCameraPermission: () -> Unit,
  callbacks: GuidedPerimeterCallbacks,
  onDismissError: () -> Unit,
) {
  val telemetry = state.arTelemetry
  val rubberBand = state.liveRubberBandPreview

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(ScannerPalette.Background),
  ) {
    if (state.hasCameraPermission) {
      AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { viewContext ->
          GLSurfaceView(viewContext).apply {
            preserveEGLContextOnPause = true
            setEGLContextClientVersion(2)
            setEGLConfigChooser(8, 8, 8, 8, 16, 0)
            setRenderer(ArCameraGlRenderer(arSessionManager))
            renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
            onAttachGlSurfaceView(this)
          }
        },
        onRelease = { view ->
          view.onPause()
          onAttachGlSurfaceView(null)
        },
      )
    } else {
      Box(
        modifier = Modifier.fillMaxSize().background(ScannerPalette.Background),
        contentAlignment = Alignment.Center,
      ) {
        Column(
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.spacedBy(12.dp),
          modifier = Modifier.padding(24.dp),
        ) {
          Icon(
            imageVector = Icons.Filled.CameraAlt,
            contentDescription = null,
            tint = ScannerPalette.Cyan,
            modifier = Modifier.size(48.dp),
          )
          Text(
            text = "Camera permission is required for Guided AR Perimeter capture.",
            style = MaterialTheme.typography.titleMedium,
            color = ScannerPalette.TextPrimary,
          )
          Button(
            onClick = onRequestCameraPermission,
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Text("Enable Camera")
          }
        }
      }
    }

    // Center corner reticle + live 2D mini-polygon HUD preview (100% dp.toPx())
    Canvas(modifier = Modifier.fillMaxSize()) {
      val center = Offset(size.width / 2f, size.height / 2f)
      val reticleRadius = 22.dp.toPx()
      val crossLen = 30.dp.toPx()
      val reticleStroke = 2.dp.toPx()
      val dotRadius = 5.dp.toPx()
      val hasHit = telemetry.liveFloorHitIn != null
      val reticleColor = when {
        telemetry.liveFloorHitCreaseRefined -> ScannerPalette.Emerald
        hasHit -> ScannerPalette.Cyan
        else -> ScannerPalette.Amber
      }

      drawCircle(
        color = reticleColor.copy(alpha = 0.85f),
        radius = reticleRadius,
        center = center,
        style = Stroke(width = reticleStroke),
      )
      drawLine(
        color = reticleColor.copy(alpha = 0.7f),
        start = Offset(center.x - crossLen, center.y),
        end = Offset(center.x + crossLen, center.y),
        strokeWidth = 1.25.dp.toPx(),
      )
      drawLine(
        color = reticleColor.copy(alpha = 0.7f),
        start = Offset(center.x, center.y - crossLen),
        end = Offset(center.x, center.y + crossLen),
        strokeWidth = 1.25.dp.toPx(),
      )
      drawCircle(color = reticleColor, radius = dotRadius, center = center)

      // 2D mini-polygon preview box (top-right safe area below top HUD)
      val allPts = buildList {
        addAll(state.pinnedCornersIn)
        telemetry.liveFloorHitIn?.let { add(it) }
      }
      if (allPts.isNotEmpty()) {
        val mapSize = 112.dp.toPx()
        val pad = 12.dp.toPx()
        val boxLeft = size.width - mapSize - 14.dp.toPx()
        val boxTop = 126.dp.toPx()
        drawRect(
          color = ScannerPalette.Background.copy(alpha = 0.78f),
          topLeft = Offset(boxLeft, boxTop),
          size = Size(mapSize, mapSize),
        )
        drawRect(
          color = ScannerPalette.Outline,
          topLeft = Offset(boxLeft, boxTop),
          size = Size(mapSize, mapSize),
          style = Stroke(width = 1.dp.toPx()),
        )

        val minX = allPts.minOf { it.xIn }
        val maxX = allPts.maxOf { it.xIn }
        val minZ = allPts.minOf { it.zIn }
        val maxZ = allPts.maxOf { it.zIn }
        val span = maxOf(maxX - minX, maxZ - minZ, 24.0)
        val inner = mapSize - pad * 2f
        val scale = (inner / span).toFloat()

        fun toMap(pt: com.threedplanner.roomscanner.model.PerimeterVertexInDto): Offset =
          Offset(
            x = boxLeft + pad + ((pt.xIn - minX) * scale).toFloat(),
            y = boxTop + pad + ((pt.zIn - minZ) * scale).toFloat(),
          )

        val pinnedOffsets = state.pinnedCornersIn.map(::toMap)
        for (i in 0 until pinnedOffsets.size - 1) {
          drawLine(
            color = ScannerPalette.Emerald,
            start = pinnedOffsets[i],
            end = pinnedOffsets[i + 1],
            strokeWidth = 2.dp.toPx(),
          )
        }
        val liveHit = telemetry.liveFloorHitIn
        if (pinnedOffsets.isNotEmpty() && liveHit != null) {
          val cursorOff = toMap(liveHit)
          drawLine(
            color = ScannerPalette.Cyan,
            start = pinnedOffsets.last(),
            end = cursorOff,
            strokeWidth = 2.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())),
          )
          if (pinnedOffsets.size >= 3) {
            drawLine(
              color = ScannerPalette.Amber.copy(alpha = 0.7f),
              start = cursorOff,
              end = pinnedOffsets.first(),
              strokeWidth = 1.5.dp.toPx(),
              pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())),
            )
          }
          drawCircle(color = ScannerPalette.Cyan, radius = 3.5.dp.toPx(), center = cursorOff)
        }
        pinnedOffsets.forEachIndexed { idx, pt ->
          drawCircle(
            color = if (idx == 0) ScannerPalette.Amber else ScannerPalette.Emerald,
            radius = 4.dp.toPx(),
            center = pt,
          )
        }
      }
    }

    // Top HUD bar
    Column(
      modifier = Modifier
        .align(Alignment.TopCenter)
        .fillMaxWidth()
        .windowInsetsPadding(
          WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal),
        )
        .padding(horizontal = 10.dp, vertical = 8.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        OutlinedButton(
          onClick = { callbacks.onSetMode(PerimeterInputMode.MANUAL_TAPE) },
          modifier = Modifier.heightIn(min = 48.dp),
        ) {
          Text("Manual Tape")
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          HudBadge(
            text = if (telemetry.hasFloorPlane) "FLOOR LOCKED" else "SCAN FLOOR",
            color = if (telemetry.hasFloorPlane) ScannerPalette.Emerald else ScannerPalette.Amber,
          )
          HudBadge(
            text = "${state.pinnedCornersIn.size} CORNERS",
            color = ScannerPalette.Cyan,
          )
        }
      }

      if (rubberBand != null) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          HudBadge(
            text = "EDGE ${rubberBand.formattedLength}",
            color = ScannerPalette.Cyan,
          )
          rubberBand.formattedClosingDistance?.let { closeStr ->
            HudBadge(
              text = "TO C1 $closeStr",
              color = ScannerPalette.Amber,
            )
          }
        }
      }

      state.errorMessage?.let { err ->
        StatusBanner(
          text = err,
          isError = true,
          onDismiss = onDismissError,
          modifier = Modifier.clip(RoundedCornerShape(10.dp)),
        )
      }
    }

    // Bottom thumb-zone perimeter dock
    Surface(
      color = ScannerPalette.Surface.copy(alpha = 0.92f),
      shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
      modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth(),
    ) {
      Column(
        modifier = Modifier
          .windowInsetsPadding(
            WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal),
          )
          .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
      ) {
        Row(
          modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          OutlinedButton(
            onClick = callbacks.onPinCeiling,
            enabled = state.pinnedCornersIn.size >= 2,
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            val ceilLabel = state.pinnedCeilingHIn?.let(DeepLinkContract::formatFeetAndInches)
            Text(if (ceilLabel != null) "Ceil $ceilLabel" else "Pin Ceiling")
          }
          OutlinedButton(
            onClick = callbacks.onPinKneeWall,
            enabled = state.pinnedCornersIn.size >= 2,
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            val kneeLabel = state.pinnedKneeWallHIn?.let(DeepLinkContract::formatFeetAndInches)
            Text(if (kneeLabel != null) "Knee $kneeLabel" else "Pin Knee Wall")
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          OutlinedButton(
            onClick = callbacks.onUndoCorner,
            enabled = state.pinnedCornersIn.isNotEmpty(),
            modifier = Modifier.heightIn(min = 48.dp),
          ) {
            Icon(
              imageVector = Icons.AutoMirrored.Filled.Undo,
              contentDescription = "Undo last corner",
              modifier = Modifier.size(18.dp),
            )
            Spacer(modifier = Modifier.width(4.dp))
            Text("Undo")
          }
          Button(
            onClick = callbacks.onPinCorner,
            enabled = telemetry.liveFloorHitIn != null,
            modifier = Modifier.weight(1f).heightIn(min = 52.dp),
            colors = ButtonDefaults.buttonColors(
              containerColor = ScannerPalette.Cyan,
              contentColor = Color(0xFF04141D),
            ),
          ) {
            Text("Pin Corner", fontWeight = FontWeight.SemiBold)
          }
          Button(
            onClick = callbacks.onCloseLoop,
            enabled = state.pinnedCornersIn.size >= 3,
            modifier = Modifier.heightIn(min = 52.dp),
            colors = ButtonDefaults.buttonColors(
              containerColor = ScannerPalette.Emerald,
              contentColor = Color(0xFF041B0D),
            ),
          ) {
            Text("Close Loop", fontWeight = FontWeight.SemiBold)
          }
        }
      }
    }
  }
}

@Composable
private fun SolvedPerimeterCalibrationCard(
  solved: SolvedPerimeter,
  selectedEdgeIndex: Int,
  snapManhattan: Boolean,
  callbacks: GuidedPerimeterCallbacks,
) {
  val safeEdgeIdx = selectedEdgeIndex.coerceIn(0, (solved.edges.size - 1).coerceAtLeast(0))
  var tapeInput by remember(solved, safeEdgeIdx) {
    mutableStateOf(
      solved.edges.getOrNull(safeEdgeIdx)?.lengthIn?.let(DeepLinkContract::formatDimensionInput).orEmpty(),
    )
  }

  val tierColor = when (solved.accuracyTier) {
    PerimeterAccuracyTier.EXCELLENT -> ScannerPalette.Emerald
    PerimeterAccuracyTier.GOOD -> ScannerPalette.Cyan
    PerimeterAccuracyTier.RECOMMEND_TAPE_CALIBRATION -> ScannerPalette.Amber
  }

  Card(
    colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
    border = BorderStroke(1.dp, tierColor.copy(alpha = 0.7f)),
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(
          text = "Solved ${solved.verticesIn.size}-Corner Perimeter",
          style = MaterialTheme.typography.titleMedium,
          color = ScannerPalette.TextPrimary,
        )
        val driftPct = String.format(Locale.US, "%.1f%%", solved.closureRatio * 100.0)
        val badgeText = if (solved.tapeCalibrated) {
          "Tape Calibrated · ${solved.accuracyTier.label}"
        } else {
          "Loop drift: ${solved.rawClosureErrorIn}\" ($driftPct) · ${solved.accuracyTier.label}"
        }
        HudBadge(text = badgeText, color = tierColor)
      }

      // 2D solved polygon diagram (dp.toPx())
      Canvas(
        modifier = Modifier
          .fillMaxWidth()
          .height(170.dp)
          .background(ScannerPalette.Background, RoundedCornerShape(10.dp)),
      ) {
        val pad = 18.dp.toPx()
        val maxX = solved.verticesIn.maxOf { it.xIn }.coerceAtLeast(1.0)
        val maxZ = solved.verticesIn.maxOf { it.zIn }.coerceAtLeast(1.0)
        val scale = minOf((size.width - pad * 2f) / maxX.toFloat(), (size.height - pad * 2f) / maxZ.toFloat())
        val drawW = maxX.toFloat() * scale
        val drawH = maxZ.toFloat() * scale
        val ox = (size.width - drawW) / 2f
        val oy = (size.height - drawH) / 2f

        val pts = solved.verticesIn.map { v ->
          Offset(ox + v.xIn.toFloat() * scale, oy + v.zIn.toFloat() * scale)
        }
        if (pts.size >= 3) {
          val polyPath = Path().apply {
            moveTo(pts[0].x, pts[0].y)
            for (i in 1 until pts.size) lineTo(pts[i].x, pts[i].y)
            close()
          }
          drawPath(polyPath, color = ScannerPalette.Emerald.copy(alpha = 0.10f))
          pts.forEachIndexed { idx, a ->
            val b = pts[(idx + 1) % pts.size]
            val selected = idx == safeEdgeIdx
            drawLine(
              color = if (selected) ScannerPalette.Cyan else ScannerPalette.Emerald,
              start = a,
              end = b,
              strokeWidth = if (selected) 3.5.dp.toPx() else 2.dp.toPx(),
            )
            drawCircle(color = Color.White, radius = 3.5.dp.toPx(), center = a)
          }
        }
      }

      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text(
          text = "Manhattan 90°/45° Snap",
          style = MaterialTheme.typography.bodyMedium,
          color = ScannerPalette.TextPrimary,
        )
        Switch(checked = snapManhattan, onCheckedChange = callbacks.onSetSnapManhattan)
      }

      Text(
        text = "Calibrate 1 Wall with Tape (optional — tap any wall):",
        style = MaterialTheme.typography.labelMedium,
        color = ScannerPalette.Cyan,
      )
      Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
      ) {
        solved.edges.forEach { edge ->
          FilterChip(
            selected = edge.index == safeEdgeIdx,
            onClick = { callbacks.onSelectCalibrationEdge(edge.index) },
            label = { Text("W${edge.index + 1}: ${edge.formattedLength}") },
            modifier = Modifier.heightIn(min = 48.dp),
          )
        }
      }

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        OutlinedTextField(
          value = tapeInput,
          onValueChange = { tapeInput = it },
          label = { Text("Wall ${safeEdgeIdx + 1} tape (in)") },
          singleLine = true,
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
          modifier = Modifier.weight(1f),
        )
        Button(
          onClick = {
            tapeInput.toDoubleOrNull()?.let { len ->
              callbacks.onCalibrateWithTape(safeEdgeIdx, len)
            }
          },
          enabled = tapeInput.toDoubleOrNull() != null,
          modifier = Modifier.heightIn(min = 48.dp),
        ) {
          Text("Calibrate")
        }
      }

      OutlinedButton(
        onClick = callbacks.onReset,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
      ) {
        Text("Re-Capture AR Perimeter")
      }
    }
  }
}

/** Floor/Room picker callbacks bundled to keep Step 1 / Step 4 card signatures compact. */
private data class HouseTargetCallbacks(
  val onSelectFloor: (String) -> Unit,
  val onSelectRoom: (String) -> Unit,
  val onLoadRoomDims: () -> Unit,
  val onCreateFloor: (String, Int) -> Unit,
  val onCreateRoom: (String, String) -> Unit,
)

@Composable
private fun HouseFloorRoomPicker(
  state: WallScanUiState,
  callbacks: HouseTargetCallbacks,
) {
  var showAddFloor by remember { mutableStateOf(false) }
  var showAddRoom by remember { mutableStateOf(false) }

  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (state.isLoadingHierarchy) {
      LinearProgressIndicator(
        modifier = Modifier.fillMaxWidth().height(4.dp),
        color = ScannerPalette.Cyan,
        trackColor = ScannerPalette.SurfaceElevated,
      )
    }

    Text(
      text = "Floor",
      style = MaterialTheme.typography.labelMedium,
      color = ScannerPalette.Cyan,
    )
    Row(
      modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      state.floors.forEach { floor ->
        FilterChip(
          selected = floor.floorId == state.selectedFloorId,
          onClick = { callbacks.onSelectFloor(floor.floorId) },
          label = { Text(floor.name) },
          modifier = Modifier.heightIn(min = 48.dp),
        )
      }
      AssistChip(
        onClick = { showAddFloor = true },
        enabled = !state.isCreatingFloor,
        label = { Text("+ Floor") },
        modifier = Modifier.heightIn(min = 48.dp),
      )
    }

    Text(
      text = "Room",
      style = MaterialTheme.typography.labelMedium,
      color = ScannerPalette.Cyan,
    )
    Row(
      modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      state.roomsOnSelectedFloor.forEach { room ->
        FilterChip(
          selected = room.roomId == state.selectedRoomId,
          onClick = { callbacks.onSelectRoom(room.roomId) },
          label = { Text(room.name) },
          modifier = Modifier.heightIn(min = 48.dp),
        )
      }
      AssistChip(
        onClick = { showAddRoom = true },
        enabled = !state.isCreatingRoom && state.selectedFloorId != null,
        label = { Text("+ New Room") },
        modifier = Modifier.heightIn(min = 48.dp),
      )
    }

    val selectedRoom = state.selectedRoom
    if (selectedRoom != null && selectedRoom.hasStoredDimensions) {
      TextButton(
        onClick = callbacks.onLoadRoomDims,
        modifier = Modifier.heightIn(min = 48.dp),
      ) {
        Text(
          text = "Load Room Dims (${DeepLinkContract.formatDimensionInput(selectedRoom.widthIn!!)}\" × " +
            "${DeepLinkContract.formatDimensionInput(selectedRoom.lengthIn!!)}\")",
        )
      }
    }

    if (state.needsRoomSelection) {
      Text(
        text = "Select a target room (or add one) before saving scans.",
        style = MaterialTheme.typography.labelMedium,
        color = ScannerPalette.Amber,
      )
    }
  }

  if (showAddFloor) {
    AddFloorDialog(
      onDismiss = { showAddFloor = false },
      onConfirm = { name, levelIndex ->
        showAddFloor = false
        callbacks.onCreateFloor(name, levelIndex)
      },
    )
  }
  if (showAddRoom) {
    AddRoomDialog(
      dimsSummary = state.liveFeetInchesSummary,
      onDismiss = { showAddRoom = false },
      onConfirm = { name, roomType ->
        showAddRoom = false
        callbacks.onCreateRoom(name, roomType)
      },
    )
  }
}

@Composable
private fun AddFloorDialog(
  onDismiss: () -> Unit,
  onConfirm: (String, Int) -> Unit,
) {
  var preset by remember { mutableStateOf(FloorPreset.MAIN_FLOOR) }
  var name by remember { mutableStateOf(FloorPreset.MAIN_FLOOR.displayName) }

  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text("Add Floor") },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
          modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          FloorPreset.entries.forEach { option ->
            FilterChip(
              selected = option == preset,
              onClick = {
                preset = option
                name = option.displayName
              },
              label = { Text(option.displayName) },
              modifier = Modifier.heightIn(min = 48.dp),
            )
          }
        }
        OutlinedTextField(
          value = name,
          onValueChange = { name = it.take(80) },
          label = { Text("Floor name") },
          singleLine = true,
        )
      }
    },
    confirmButton = {
      TextButton(
        onClick = { onConfirm(name, preset.levelIndex) },
        enabled = name.isNotBlank(),
        modifier = Modifier.heightIn(min = 48.dp),
      ) {
        Text("Add Floor")
      }
    },
    dismissButton = {
      TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
        Text("Cancel")
      }
    },
  )
}

@Composable
private fun AddRoomDialog(
  dimsSummary: String,
  onDismiss: () -> Unit,
  onConfirm: (String, String) -> Unit,
) {
  var type by remember { mutableStateOf(RoomTypePreset.BEDROOM) }
  var name by remember { mutableStateOf(RoomTypePreset.BEDROOM.displayName) }

  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text("New Room on Floor") },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
          modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
          RoomTypePreset.entries.forEach { option ->
            FilterChip(
              selected = option == type,
              onClick = {
                if (name.isBlank() || name == type.displayName) {
                  name = option.displayName
                }
                type = option
              },
              label = { Text(option.displayName) },
              modifier = Modifier.heightIn(min = 48.dp),
            )
          }
        }
        OutlinedTextField(
          value = name,
          onValueChange = { name = it.take(120) },
          label = { Text("Room name") },
          singleLine = true,
        )
        Text(
          text = "Uses current perimeter: $dimsSummary",
          style = MaterialTheme.typography.labelMedium,
          color = ScannerPalette.TextSecondary,
        )
      }
    },
    confirmButton = {
      TextButton(
        onClick = { onConfirm(name, type.wireValue) },
        enabled = name.isNotBlank(),
        modifier = Modifier.heightIn(min = 48.dp),
      ) {
        Text("Add Room")
      }
    },
    dismissButton = {
      TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
        Text("Cancel")
      }
    },
  )
}

@Composable
private fun AppUpdateBanner(
  update: AppUpdateState,
  onAction: () -> Unit,
) {
  Surface(
    color = ScannerPalette.CyanDark,
    modifier = Modifier.fillMaxWidth(),
  ) {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .padding(horizontal = 12.dp, vertical = 6.dp),
      verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text(
          text = when (update.status) {
            AppUpdateStatus.DOWNLOADING ->
              "Downloading v${update.availableVersion}… ${(update.downloadProgress * 100).roundToInt()}%"
            AppUpdateStatus.READY_TO_INSTALL ->
              "Update v${update.availableVersion} verified"
            else ->
              "Update v${update.availableVersion} (${update.availableShortSha ?: "latest"}) ready"
          },
          style = MaterialTheme.typography.labelMedium,
          color = ScannerPalette.Cyan,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.weight(1f),
        )
        TextButton(
          onClick = onAction,
          enabled = update.status != AppUpdateStatus.DOWNLOADING,
          modifier = Modifier.heightIn(min = 48.dp),
          contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        ) {
          Text(
            text = if (update.status == AppUpdateStatus.READY_TO_INSTALL) "Install" else "Update",
            color = ScannerPalette.TextPrimary,
            fontWeight = FontWeight.SemiBold,
          )
        }
      }
      if (update.status == AppUpdateStatus.DOWNLOADING) {
        LinearProgressIndicator(
          progress = { update.downloadProgress.coerceIn(0f, 1f) },
          modifier = Modifier.fillMaxWidth().height(4.dp),
          color = ScannerPalette.Cyan,
          trackColor = ScannerPalette.SurfaceElevated,
        )
      }
    }
  }
}

@Composable
private fun SettingsDialog(
  serverUrl: String,
  allowGemini: Boolean,
  forcePhotoOnly: Boolean,
  statusMessage: String?,
  appUpdate: AppUpdateState,
  onUpdateServerUrl: (String) -> Unit,
  onSetAllowGemini: (Boolean) -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onCheckHealth: () -> Unit,
  onCheckForUpdate: () -> Unit,
  onInstallUpdate: () -> Unit,
  onDismiss: () -> Unit,
) {
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text("Scanner Settings") },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(
          value = serverUrl,
          onValueChange = onUpdateServerUrl,
          label = { Text("Vision API Base URL") },
          singleLine = true,
          supportingText = { Text("HTTPS required (loopback allowed in debug)") },
        )
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Text("AI Labeling (Gemini)")
          Switch(checked = allowGemini, onCheckedChange = onSetAllowGemini)
        }
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Text("Force Photo-Only Mode")
          Switch(checked = forcePhotoOnly, onCheckedChange = onSetForcePhotoOnly)
        }
        OutlinedButton(
          onClick = onCheckHealth,
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) {
          Text("Test Solver Healthz")
        }
        OutlinedButton(
          onClick = if (appUpdate.status == AppUpdateStatus.AVAILABLE ||
            appUpdate.status == AppUpdateStatus.READY_TO_INSTALL
          ) {
            onInstallUpdate
          } else {
            onCheckForUpdate
          },
          enabled = appUpdate.status != AppUpdateStatus.CHECKING &&
            appUpdate.status != AppUpdateStatus.DOWNLOADING,
          modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) {
          Text(
            when (appUpdate.status) {
              AppUpdateStatus.CHECKING -> "Checking for Updates…"
              AppUpdateStatus.DOWNLOADING -> "Downloading ${(appUpdate.downloadProgress * 100).roundToInt()}%…"
              AppUpdateStatus.AVAILABLE -> "Download Update v${appUpdate.availableVersion}"
              AppUpdateStatus.READY_TO_INSTALL -> "Install Update v${appUpdate.availableVersion}"
              else -> "Check for App Updates (v${appUpdate.localVersion})"
            },
          )
        }
        appUpdate.message?.let {
          Text(
            text = it,
            style = MaterialTheme.typography.labelMedium,
            color = if (appUpdate.status == AppUpdateStatus.ERROR) {
              ScannerPalette.Danger
            } else {
              ScannerPalette.Cyan
            },
          )
        }
        statusMessage?.let {
          Text(
            text = it,
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.Emerald,
          )
        }
      }
    },
    confirmButton = {
      TextButton(
        onClick = onDismiss,
        modifier = Modifier.heightIn(min = 48.dp),
      ) {
        Text("Done")
      }
    },
  )
}
