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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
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
import com.threedplanner.roomscanner.data.AppUpdateState
import com.threedplanner.roomscanner.data.AppUpdateStatus
import com.threedplanner.roomscanner.model.RoomPerimeterLimits
import com.threedplanner.roomscanner.model.ScanFeatureKind
import com.threedplanner.roomscanner.model.SolvedWall
import com.threedplanner.roomscanner.model.WallId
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
  onSelectWall: (WallId) -> Unit,
  onSetAllowGemini: (Boolean) -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onToggleHeatmap: () -> Unit,
  onSelectHintKind: (ScanFeatureKind) -> Unit,
  onAddTapHint: (Double, Double) -> Unit,
  onUndoHint: () -> Unit,
  onProceedToCapture: () -> Unit,
  onGoToStep: (ScanStep) -> Unit,
  onTriggerCapture: () -> Unit,
  onAcceptWall: (Boolean) -> Unit,
  onRescanWall: () -> Unit,
  onRequestHandoffCode: () -> Unit,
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
          onSelectWall = onSelectWall,
          onSetAllowGemini = onSetAllowGemini,
          onSetForcePhotoOnly = onSetForcePhotoOnly,
          onRequestCameraPermission = onRequestCameraPermission,
          onProceedToCapture = onProceedToCapture,
        )

        ScanStep.AR_CAPTURE -> ArCaptureStep(
          state = state,
          arSessionManager = arSessionManager,
          onAttachGlSurfaceView = onAttachGlSurfaceView,
          onRequestCameraPermission = onRequestCameraPermission,
          onSelectWall = onSelectWall,
          onToggleHeatmap = onToggleHeatmap,
          onSelectHintKind = onSelectHintKind,
          onAddTapHint = onAddTapHint,
          onUndoHint = onUndoHint,
          onSetForcePhotoOnly = onSetForcePhotoOnly,
          onTriggerCapture = onTriggerCapture,
        )

        ScanStep.AR_VERIFY -> ArVerifyStep(
          state = state,
          onAcceptAndNext = { onAcceptWall(false) },
          onAcceptAndHandoff = { onAcceptWall(true) },
          onRescan = onRescanWall,
        )

        ScanStep.HANDOFF_SHARE -> HandoffShareStep(
          state = state,
          onRequestHandoffCode = onRequestHandoffCode,
          onCopyHandoffCode = onCopyHandoffCode,
          onShareJson = onShareJson,
          onScanAnotherWall = { onGoToStep(ScanStep.AR_CAPTURE) },
          onStartNewRoom = onStartNewRoom,
        )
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
    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp)) {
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
        IconButton(onClick = onOpenSettings) {
          Icon(
            imageVector = Icons.Filled.Settings,
            contentDescription = "Scanner settings",
            tint = ScannerPalette.TextSecondary,
          )
        }
      }

      Spacer(modifier = Modifier.height(8.dp))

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
              .clip(RoundedCornerShape(8.dp))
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
              modifier = Modifier.padding(horizontal = 6.dp, vertical = 6.dp),
            )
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
) {
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .background(if (isError) ScannerPalette.DangerDark else ScannerPalette.EmeraldDark)
      .padding(horizontal = 12.dp, vertical = 8.dp),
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
    IconButton(onClick = onDismiss, modifier = Modifier.size(28.dp)) {
      Icon(
        imageVector = Icons.Filled.Close,
        contentDescription = "Dismiss message",
        tint = ScannerPalette.TextSecondary,
        modifier = Modifier.size(16.dp),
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
  onSelectWall: (WallId) -> Unit,
  onSetAllowGemini: (Boolean) -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onRequestCameraPermission: () -> Unit,
  onProceedToCapture: () -> Unit,
) {
  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    Text(
      text = "Room Perimeter (Inches)",
      style = MaterialTheme.typography.titleLarge,
      color = ScannerPalette.TextPrimary,
    )
    Text(
      text = "Anchoring tape-measured wall dimensions removes ARCore VIO scale drift for sub-inch trim & door accuracy.",
      style = MaterialTheme.typography.bodyMedium,
      color = ScannerPalette.TextSecondary,
    )

    Card(
      colors = CardDefaults.cardColors(containerColor = ScannerPalette.Surface),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
    ) {
      Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          DimensionField(
            label = "Width (in)",
            supporting = "${RoomPerimeterLimits.WIDTH_MIN_IN.toInt()}–${RoomPerimeterLimits.WIDTH_MAX_IN.toInt()}\"",
            value = state.widthInput,
            onValueChange = onUpdateWidth,
            modifier = Modifier.weight(1f),
          )
          DimensionField(
            label = "Length (in)",
            supporting = "${RoomPerimeterLimits.LENGTH_MIN_IN.toInt()}–${RoomPerimeterLimits.LENGTH_MAX_IN.toInt()}\"",
            value = state.lengthInput,
            onValueChange = onUpdateLength,
            modifier = Modifier.weight(1f),
          )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          DimensionField(
            label = "Ceiling H (in)",
            supporting = "${RoomPerimeterLimits.CEILING_MIN_IN.toInt()}–${RoomPerimeterLimits.CEILING_MAX_IN.toInt()}\"",
            value = state.ceilingHInput,
            onValueChange = onUpdateCeilingH,
            modifier = Modifier.weight(1f),
          )
          DimensionField(
            label = "Knee Wall H",
            supporting = "Optional ${RoomPerimeterLimits.KNEE_WALL_MIN_IN.toInt()}–${RoomPerimeterLimits.KNEE_WALL_MAX_IN.toInt()}\"",
            value = state.kneeWallHInput,
            onValueChange = onUpdateKneeWallH,
            modifier = Modifier.weight(1f),
          )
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
        modifier = Modifier.fillMaxWidth(),
      ) {
        Icon(imageVector = Icons.Filled.CameraAlt, contentDescription = null)
        Spacer(modifier = Modifier.width(8.dp))
        Text("Grant Camera Permission for AR")
      }
    }

    Button(
      onClick = onProceedToCapture,
      enabled = state.parsedRoomDims != null,
      modifier = Modifier.fillMaxWidth().height(52.dp),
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
  modifier: Modifier = Modifier,
) {
  OutlinedTextField(
    value = value,
    onValueChange = onValueChange,
    label = { Text(label) },
    supportingText = { Text(supporting, maxLines = 1) },
    singleLine = true,
    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    modifier = modifier,
  )
}

@Composable
private fun ArCaptureStep(
  state: WallScanUiState,
  arSessionManager: ArRoomSessionManager,
  onAttachGlSurfaceView: (GLSurfaceView?) -> Unit,
  onRequestCameraPermission: () -> Unit,
  onSelectWall: (WallId) -> Unit,
  onToggleHeatmap: () -> Unit,
  onSelectHintKind: (ScanFeatureKind) -> Unit,
  onAddTapHint: (Double, Double) -> Unit,
  onUndoHint: () -> Unit,
  onSetForcePhotoOnly: (Boolean) -> Unit,
  onTriggerCapture: () -> Unit,
) {
  val context = LocalContext.current
  val telemetry = state.arTelemetry

  Box(modifier = Modifier.fillMaxSize()) {
    if (state.hasCameraPermission) {
      AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = {
          GLSurfaceView(context).apply {
            preserveEGLContextOnPause = true
            setEGLContextClientVersion(2)
            setEGLConfigChooser(8, 8, 8, 8, 16, 0)
            setRenderer(ArCameraGlRenderer(arSessionManager))
            renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
            onAttachGlSurfaceView(this)
          }
        },
        onRelease = { onAttachGlSurfaceView(null) },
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
          Button(onClick = onRequestCameraPermission) {
            Text("Enable Camera")
          }
        }
      }
    }

    // 60 FPS Compose AR HUD overlay: heatmap, wall corners, gravity bubble, tap-to-hint markers
    ArHudCanvasOverlay(
      telemetry = telemetry,
      showHeatmap = state.showDepthHeatmap,
      hints = state.roughHints,
      modifier = Modifier
        .fillMaxSize()
        .pointerInput(Unit) {
          detectTapGestures { offset ->
            if (size.width > 0 && size.height > 0) {
              onAddTapHint(
                (offset.x / size.width.toFloat()).toDouble(),
                (offset.y / size.height.toFloat()).toDouble(),
              )
            }
          }
        },
    )

    // Top HUD telemetry chips
    Column(
      modifier = Modifier
        .align(Alignment.TopStart)
        .fillMaxWidth()
        .padding(12.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          HudBadge(
            text = if (state.isDepthRequiredForCapture) "RAW DEPTH" else "PHOTO ONLY",
            color = if (state.isDepthRequiredForCapture) ScannerPalette.Cyan else ScannerPalette.Amber,
          )
          HudBadge(
            text = if (telemetry.hasVerticalPlane) "WALL PLANE" else telemetry.trackingState,
            color = if (telemetry.hasVerticalPlane) ScannerPalette.Emerald else ScannerPalette.Amber,
          )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
          Surface(
            color = ScannerPalette.Surface.copy(alpha = 0.85f),
            shape = CircleShape,
            border = BorderStroke(
              1.dp,
              if (state.showDepthHeatmap) ScannerPalette.Cyan else ScannerPalette.Outline,
            ),
          ) {
            IconButton(onClick = onToggleHeatmap, modifier = Modifier.size(38.dp)) {
              Icon(
                imageVector = Icons.Filled.Layers,
                contentDescription = "Toggle raw depth confidence heatmap",
                tint = if (state.showDepthHeatmap) ScannerPalette.Cyan else ScannerPalette.TextPrimary,
                modifier = Modifier.size(20.dp),
              )
            }
          }
          Surface(
            color = ScannerPalette.Surface.copy(alpha = 0.85f),
            shape = CircleShape,
            border = BorderStroke(1.dp, ScannerPalette.Outline),
          ) {
            IconButton(
              onClick = onUndoHint,
              enabled = state.roughHints.isNotEmpty(),
              modifier = Modifier.size(38.dp),
            ) {
              Icon(
                imageVector = Icons.AutoMirrored.Filled.Undo,
                contentDescription = "Undo last feature hint",
                tint = if (state.roughHints.isNotEmpty()) ScannerPalette.TextPrimary else ScannerPalette.Outline,
                modifier = Modifier.size(20.dp),
              )
            }
          }
        }
      }

      // Wall switcher pills
      Row(
        modifier = Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
      ) {
        WallId.entries.forEach { wall ->
          val selected = wall == state.selectedWall
          val solved = wall in state.solvedWalls
          Surface(
            color = when {
              selected -> ScannerPalette.CyanDark.copy(alpha = 0.92f)
              solved -> ScannerPalette.EmeraldDark.copy(alpha = 0.9f)
              else -> ScannerPalette.Surface.copy(alpha = 0.78f)
            },
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, if (selected) ScannerPalette.Cyan else ScannerPalette.Outline),
            modifier = Modifier.clickable { onSelectWall(wall) },
          ) {
            Text(
              text = if (solved) "${wall.shortLabel} ✓" else wall.shortLabel,
              color = if (selected) ScannerPalette.Cyan else ScannerPalette.TextPrimary,
              style = MaterialTheme.typography.labelMedium,
              modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            )
          }
        }
      }
    }

    // Bottom floating capture dock with DfM Parallax Warmup Meter
    Surface(
      color = ScannerPalette.Surface.copy(alpha = 0.92f),
      shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
      border = BorderStroke(1.dp, ScannerPalette.Outline),
      modifier = Modifier
        .align(Alignment.BottomCenter)
        .fillMaxWidth(),
    ) {
      Column(
        modifier = Modifier.padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
      ) {
        // DfM Parallax Warmup Gate progress meter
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

        // Tap-to-hint selector row
        Row(
          modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(6.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            text = "Tap hint:",
            style = MaterialTheme.typography.labelMedium,
            color = ScannerPalette.TextSecondary,
          )
          HINT_KINDS.forEach { kind ->
            FilterChip(
              selected = state.activeHintKind == kind,
              onClick = { onSelectHintKind(kind) },
              label = { Text(kind.displayName, style = MaterialTheme.typography.labelMedium) },
            )
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
          val levelOk = abs(telemetry.pitchDeg) < 4.0 && abs(telemetry.rollDeg) < 4.0
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = String.format(
                Locale.US,
                "Pitch %+.1f°  •  Roll %+.1f°",
                telemetry.pitchDeg,
                telemetry.rollDeg,
              ),
              style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Monospace),
              color = if (levelOk) ScannerPalette.Emerald else ScannerPalette.TextSecondary,
            )
            Text(
              text = "${state.roughHints.size} hint(s) • ${if (state.allowGemini) "Gemini + Depth" else "Offline Geometry"}",
              style = MaterialTheme.typography.labelMedium,
              color = ScannerPalette.TextSecondary,
            )
          }

          if (state.isDepthRequiredForCapture && !telemetry.dfmWarmup.isReady) {
            TextButton(onClick = { onSetForcePhotoOnly(true) }) {
              Text("Use Photo", style = MaterialTheme.typography.labelMedium)
            }
          }

          Button(
            onClick = onTriggerCapture,
            enabled = state.canCaptureNow && state.hasCameraPermission,
            shape = RoundedCornerShape(14.dp),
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
              Icon(imageVector = Icons.Filled.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp))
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
      // 60% lock threshold marker
      Canvas(modifier = Modifier.fillMaxSize()) {
        val x = size.width * DepthFrameEncoder.DFM_READY_COVERAGE_RATIO.toFloat()
        drawLine(
          color = Color.White,
          start = Offset(x, 0f),
          end = Offset(x, size.height),
          strokeWidth = 3f,
        )
      }
    }
  }
}

@Composable
private fun ArHudCanvasOverlay(
  telemetry: ArTelemetryState,
  showHeatmap: Boolean,
  hints: List<com.threedplanner.roomscanner.model.RoughFeatureHintDto>,
  modifier: Modifier = Modifier,
) {
  Canvas(modifier = modifier) {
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
          width = 3f,
          pathEffect = PathEffect.dashPathEffect(floatArrayOf(18f, 12f)),
        ),
      )
      pts.forEach { corner ->
        drawCircle(color = quadColor, radius = 12f, center = corner)
        drawCircle(color = Color.White, radius = 5f, center = corner)
      }
    }

    // Gravity pitch/roll leveler bubble centered on screen
    val center = Offset(size.width / 2f, size.height / 2f)
    val levelOk = abs(telemetry.pitchDeg) < 4.0 && abs(telemetry.rollDeg) < 4.0
    val bubbleColor = if (levelOk) ScannerPalette.Emerald else ScannerPalette.Amber
    val bubbleOffset = Offset(
      x = (telemetry.rollDeg.toFloat() * 4f).coerceIn(-60f, 60f),
      y = (telemetry.pitchDeg.toFloat() * 4f).coerceIn(-60f, 60f),
    )
    drawCircle(
      color = Color.White.copy(alpha = 0.45f),
      radius = 44f,
      center = center,
      style = Stroke(width = 2.5f),
    )
    drawLine(
      color = Color.White.copy(alpha = 0.35f),
      start = Offset(center.x - 56f, center.y),
      end = Offset(center.x + 56f, center.y),
      strokeWidth = 2f,
    )
    drawLine(
      color = Color.White.copy(alpha = 0.35f),
      start = Offset(center.x, center.y - 56f),
      end = Offset(center.x, center.y + 56f),
      strokeWidth = 2f,
    )
    drawCircle(
      color = bubbleColor.copy(alpha = 0.9f),
      radius = 12f,
      center = center + bubbleOffset,
    )

    // User tap-to-hint markers
    hints.forEach { hint ->
      val p = Offset(hint.x.toFloat() * size.width, hint.y.toFloat() * size.height)
      drawCircle(color = ScannerPalette.Cyan.copy(alpha = 0.3f), radius = 26f, center = p)
      drawCircle(
        color = ScannerPalette.Cyan,
        radius = 16f,
        center = p,
        style = Stroke(width = 3f, cap = StrokeCap.Round),
      )
      drawCircle(color = Color.White, radius = 4f, center = p)
    }
  }
}

@Composable
private fun HudBadge(text: String, color: Color) {
  Surface(
    color = ScannerPalette.Background.copy(alpha = 0.78f),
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
        Button(onClick = onRescan) { Text("Back to Capture") }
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

    // Scaled wireframe confirmation canvas representing the solved wall in inches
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
      OutlinedButton(onClick = onRescan, modifier = Modifier.weight(1f)) {
        Icon(imageVector = Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text("Rescan")
      }
      Button(
        onClick = onAcceptAndNext,
        modifier = Modifier.weight(1f),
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
      modifier = Modifier.fillMaxWidth().height(48.dp),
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
    val scaleX = size.width / wall.wallWidthIn.toFloat().coerceAtLeast(1f)
    val scaleY = size.height / wall.wallHeightIn.toFloat().coerceAtLeast(1f)
    val scale = minOf(scaleX, scaleY)
    val drawW = wall.wallWidthIn.toFloat() * scale
    val drawH = wall.wallHeightIn.toFloat() * scale
    val originX = (size.width - drawW) / 2f
    val originY = (size.height - drawH) / 2f

    // Outer wall frame
    drawRect(
      color = ScannerPalette.Emerald,
      topLeft = Offset(originX, originY),
      size = Size(drawW, drawH),
      style = Stroke(width = 3f),
    )

    // Baseboard strip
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
        strokeWidth = 2f,
      )
    }

    // Features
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
        style = Stroke(width = 2.5f),
      )

      // Glass block grid subdivisions if available
      val cols = feat.gridCols ?: 0
      val rows = feat.gridRows ?: 0
      if (cols in 2..12 && rows in 2..12) {
        for (c in 1 until cols) {
          val gx = x + w * c / cols
          drawLine(strokeColor.copy(alpha = 0.65f), Offset(gx, y), Offset(gx, y + h), 1.5f)
        }
        for (r in 1 until rows) {
          val gy = y + h * r / rows
          drawLine(strokeColor.copy(alpha = 0.65f), Offset(x, gy), Offset(x + w, gy), 1.5f)
        }
      }
    }
  }
}

@Composable
private fun HandoffShareStep(
  state: WallScanUiState,
  onRequestHandoffCode: () -> Unit,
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
          ) {
            Icon(imageVector = Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Copy Code")
          }
        } else {
          Text(
            text = "Generate an ephemeral 6-character code to pull this geometry directly into the desktop 3D Planner.",
            style = MaterialTheme.typography.bodyMedium,
            color = ScannerPalette.TextSecondary,
          )
          Button(
            onClick = onRequestHandoffCode,
            enabled = !state.isCreatingHandoff && state.solvedWalls.isNotEmpty(),
            colors = ButtonDefaults.buttonColors(
              containerColor = ScannerPalette.Cyan,
              contentColor = Color(0xFF04141D),
            ),
          ) {
            if (state.isCreatingHandoff) {
              CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
              Spacer(modifier = Modifier.width(8.dp))
            }
            Text("Generate Handoff Code")
          }
        }
      }
    }

    // Share JSON offline sheet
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

        TextButton(onClick = { showRawJson = !showRawJson }) {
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
      OutlinedButton(onClick = onScanAnotherWall, modifier = Modifier.weight(1f)) {
        Text("Scan Another Wall")
      }
      OutlinedButton(onClick = onStartNewRoom, modifier = Modifier.weight(1f)) {
        Text("New Room")
      }
    }
  }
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
        .padding(horizontal = 12.dp, vertical = 8.dp),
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
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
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
        OutlinedButton(onClick = onCheckHealth, modifier = Modifier.fillMaxWidth()) {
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
          modifier = Modifier.fillMaxWidth(),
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
      TextButton(onClick = onDismiss) { Text("Done") }
    },
  )
}
