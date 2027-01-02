package com.threedplanner.roomscanner

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.opengl.GLSurfaceView
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.lifecycleScope
import com.google.ar.core.ArCoreApk
import com.threedplanner.roomscanner.ar.ArRoomSessionManager
import com.threedplanner.roomscanner.auth.FirebaseCredentialAuthRepository
import com.threedplanner.roomscanner.data.AppUpdateManager
import com.threedplanner.roomscanner.data.FirestoreHouseSyncRepository
import com.threedplanner.roomscanner.data.VisionApiClient
import com.threedplanner.roomscanner.security.CompositeAppCheckTokenProvider
import com.threedplanner.roomscanner.security.DebugLoopbackTokenProvider
import com.threedplanner.roomscanner.security.DeepLinkContract
import com.threedplanner.roomscanner.security.IdTokenProvider
import com.threedplanner.roomscanner.security.PlayIntegrityAppCheckProvider
import com.threedplanner.roomscanner.ui.PerimeterInputMode
import com.threedplanner.roomscanner.ui.ScanStep
import com.threedplanner.roomscanner.ui.WallScanUiState
import com.threedplanner.roomscanner.ui.WallScanViewModel
import com.threedplanner.roomscanner.ui.hud.WallScanScreen
import com.threedplanner.roomscanner.ui.theme.RoomScannerTheme
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

  private lateinit var arSessionManager: ArRoomSessionManager
  private lateinit var viewModel: WallScanViewModel
  private var glSurfaceView: GLSurfaceView? = null
  private var hasAttemptedArInstall: Boolean = false
  private var isActivityResumed: Boolean = false

  private val cameraPermissionLauncher = registerForActivityResult(
    ActivityResultContracts.RequestPermission(),
  ) { granted ->
    viewModel.setCameraPermissionGranted(granted)
    syncArSessionState()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    arSessionManager = ArRoomSessionManager(applicationContext)

    val authRepository = FirebaseCredentialAuthRepository(applicationContext)
    val houseSyncRepository = FirestoreHouseSyncRepository(applicationContext)
    val playIntegrityProvider = PlayIntegrityAppCheckProvider(applicationContext)
    val tokenProvider = if (BuildConfig.DEBUG && BuildConfig.DEBUG_APP_CHECK_TOKEN.isNotBlank()) {
      CompositeAppCheckTokenProvider(
        primary = playIntegrityProvider,
        fallback = DebugLoopbackTokenProvider(BuildConfig.DEBUG_APP_CHECK_TOKEN),
      )
    } else {
      playIntegrityProvider
    }
    val apiClient = VisionApiClient(
      tokenProvider = tokenProvider,
      idTokenProvider = IdTokenProvider { forceRefresh -> authRepository.getIdToken(forceRefresh) },
    )
    val updateManager = AppUpdateManager(applicationContext)

    viewModel = ViewModelProvider(
      this,
      object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
          WallScanViewModel(
            apiClient = apiClient,
            updateManager = updateManager,
            authRepository = authRepository,
            houseSyncRepository = houseSyncRepository,
          ) as T
      },
    )[WallScanViewModel::class.java]

    viewModel.setCameraPermissionGranted(hasCameraPermission())
    if (savedInstanceState == null) {
      handleIncomingDeepLink(intent)
    }
    viewModel.checkForAppUpdate()

    lifecycleScope.launch {
      arSessionManager.telemetry.collect { telemetry ->
        viewModel.updateArTelemetry(telemetry)
      }
    }

    lifecycleScope.launch {
      viewModel.uiState
        .map { it.needsLiveArCamera to it.hasCameraPermission }
        .distinctUntilChanged()
        .collect {
          syncArSessionState()
        }
    }

    setContent {
      RoomScannerTheme {
        val uiState by viewModel.uiState.collectAsState()
        WallScanScreen(
          state = uiState,
          arSessionManager = arSessionManager,
          onAttachGlSurfaceView = { view -> glSurfaceView = view },
          onRequestCameraPermission = {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
          },
          onUpdateWidth = viewModel::updateWidth,
          onUpdateLength = viewModel::updateLength,
          onUpdateCeilingH = viewModel::updateCeilingH,
          onUpdateKneeWallH = viewModel::updateKneeWallH,
          onNudgeDimension = viewModel::nudgeDimension,
          onSetPerimeterMode = { mode ->
            viewModel.setPerimeterInputMode(mode)
            if (mode == PerimeterInputMode.GUIDED_AR_PERIMETER && !hasCameraPermission()) {
              cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
          },
          onPinPerimeterCorner = viewModel::pinPerimeterCorner,
          onUndoPerimeterCorner = viewModel::undoPerimeterCorner,
          onClosePerimeterLoop = { viewModel.closePerimeterLoop() },
          onPinPerimeterCeiling = viewModel::pinPerimeterCeilingHeight,
          onPinPerimeterKneeWall = viewModel::pinPerimeterKneeWallHeight,
          onResetGuidedPerimeter = viewModel::resetGuidedPerimeter,
          onSetSnapManhattan = viewModel::setSnapManhattanAngles,
          onSelectCalibrationEdge = viewModel::selectCalibrationEdge,
          onCalibrateWithTape = viewModel::calibratePerimeterWithTape,
          onClearLinkedRoom = viewModel::clearLinkedWebContext,
          onSelectWall = viewModel::selectWall,
          onSetAllowGemini = viewModel::setAllowGemini,
          onSetForcePhotoOnly = viewModel::setForcePhotoOnly,
          onToggleHeatmap = viewModel::toggleDepthHeatmap,
          onToggleHintMode = viewModel::toggleHintMode,
          onSelectHintKind = viewModel::setActiveHintKind,
          onAddTapHint = viewModel::addTapHint,
          onUndoHint = viewModel::undoLastHint,
          onCalibrateWhiteTrim = {
            lifecycleScope.launch {
              arSessionManager.captureWallSnapshot()
                .onSuccess { capture -> viewModel.calibrateWhiteTrimFromJpeg(capture.frame.rgbJpegBytes) }
                .onFailure { error ->
                  Toast.makeText(
                    this@MainActivity,
                    error.message ?: "Unable to sample white trim.",
                    Toast.LENGTH_SHORT,
                  ).show()
                }
            }
          },
          onClearWhiteTrim = viewModel::clearWhiteTrimCalibration,
          onToggleSwatchBar = viewModel::toggleSwatchSamplerBar,
          onSelectSwatchCategory = viewModel::setActiveSwatchCategory,
          onCaptureSwatch = {
            lifecycleScope.launch {
              arSessionManager.captureWallSnapshot()
                .onSuccess { capture -> viewModel.submitSwatchCapture(capture) }
                .onFailure { error ->
                  Toast.makeText(
                    this@MainActivity,
                    error.message ?: "Unable to capture surface swatch.",
                    Toast.LENGTH_SHORT,
                  ).show()
                }
            }
          },
          onToggleSwatchApproval = viewModel::toggleSwatchApproval,
          onRemoveSwatch = viewModel::removeSwatch,
          onProceedToCapture = {
            viewModel.proceedToCapture()
            if (viewModel.uiState.value.currentStep == ScanStep.AR_CAPTURE && !hasCameraPermission()) {
              cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
          },
          onGoToStep = { step ->
            viewModel.goToStep(step)
            if (viewModel.uiState.value.currentStep == ScanStep.AR_CAPTURE && !hasCameraPermission()) {
              cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
          },
          onTriggerCapture = {
            lifecycleScope.launch {
              arSessionManager.captureWallSnapshot()
                .onSuccess { capture -> viewModel.submitCapturedFrame(capture) }
                .onFailure { error ->
                  Toast.makeText(
                    this@MainActivity,
                    error.message ?: "Capture failed.",
                    Toast.LENGTH_SHORT,
                  ).show()
                }
            }
          },
          onAcceptWall = viewModel::acceptCurrentWallAndContinue,
          onRescanWall = viewModel::rescanCurrentWall,
          onRequestHandoffCode = viewModel::requestHandoffCode,
          onOpenInWebPlanner = { viewModel.openInWebPlanner(::openWebPlannerReturnUrl) },
          onSignInWithGoogle = { viewModel.signInWithGoogle(this@MainActivity) },
          onSignOut = viewModel::signOut,
          onSelectHouse = viewModel::selectHouse,
          onCreateMyHouse = { viewModel.createDefaultHouse() },
          onSelectFloor = viewModel::selectFloor,
          onSelectRoom = viewModel::selectRoom,
          onLoadRoomDims = viewModel::loadSelectedRoomDimensions,
          onCreateFloor = viewModel::createFloor,
          onCreateRoom = viewModel::createRoom,
          onUploadScanToCloudHouse = viewModel::uploadScanToCloudHouse,
          onCopyHandoffCode = ::copyToClipboard,
          onShareJson = ::shareScanBundleJson,
          onStartNewRoom = viewModel::startNewRoomScan,
          onShowSettings = viewModel::setShowSettingsDialog,
          onUpdateServerUrl = viewModel::updateServerBaseUrl,
          onCheckHealth = viewModel::checkServerHealth,
          onCheckForUpdate = viewModel::checkForAppUpdate,
          onInstallUpdate = {
            if (uiState.appUpdate.status == com.threedplanner.roomscanner.data.AppUpdateStatus.READY_TO_INSTALL) {
              val launched = updateManager.launchInstaller(this@MainActivity)
              if (!launched) {
                Toast.makeText(
                  this@MainActivity,
                  "Allow 'Install unknown apps' to finish updating.",
                  Toast.LENGTH_LONG,
                ).show()
              }
            } else {
              viewModel.downloadAndInstallAppUpdate {
                val launched = updateManager.launchInstaller(this@MainActivity)
                if (!launched) {
                  Toast.makeText(
                    this@MainActivity,
                    "Allow 'Install unknown apps' to finish updating.",
                    Toast.LENGTH_LONG,
                  ).show()
                }
              }
            }
          },
          onDismissError = viewModel::dismissError,
        )
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleIncomingDeepLink(intent)
  }

  override fun onResume() {
    super.onResume()
    isActivityResumed = true
    viewModel.setCameraPermissionGranted(hasCameraPermission())
    syncArSessionState()
    glSurfaceView?.onResume()
  }

  override fun onPause() {
    isActivityResumed = false
    glSurfaceView?.onPause()
    arSessionManager.pause()
    super.onPause()
  }

  override fun onDestroy() {
    arSessionManager.close()
    super.onDestroy()
  }

  private fun hasCameraPermission(): Boolean =
    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
      PackageManager.PERMISSION_GRANTED

  private fun syncArSessionState(state: WallScanUiState = viewModel.uiState.value) {
    if (isActivityResumed && state.needsLiveArCamera && hasCameraPermission()) {
      resumeArIfReady()
    } else {
      arSessionManager.pause()
    }
  }

  private fun resumeArIfReady() {
    if (!hasCameraPermission()) return
    try {
      val installStatus = ArCoreApk.getInstance().requestInstall(this, !hasAttemptedArInstall)
      hasAttemptedArInstall = true
      if (installStatus == ArCoreApk.InstallStatus.INSTALLED) {
        arSessionManager.resume()
      }
    } catch (e: Exception) {
      val detail = e.message?.takeIf { it.isNotBlank() }
        ?: "Google Play Services for AR is unavailable or declined."
      viewModel.reportArError(detail)
    }
  }

  private fun handleIncomingDeepLink(incomingIntent: Intent?) {
    if (incomingIntent?.action != Intent.ACTION_VIEW) return
    val parsed = DeepLinkContract.parseIncomingDeepLink(
      rawUri = incomingIntent.dataString,
      fallbackReturnOrigin = BuildConfig.VISION_API_BASE_URL,
    ) ?: return
    viewModel.applyIncomingDeepLink(parsed)
  }

  private fun openWebPlannerReturnUrl(url: String) {
    val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
      addCategory(Intent.CATEGORY_BROWSABLE)
    }
    runCatching {
      startActivity(browserIntent)
    }.onFailure { error ->
      Toast.makeText(
        this,
        error.message ?: "Unable to open Web 3D Planner.",
        Toast.LENGTH_SHORT,
      ).show()
    }
  }

  private fun copyToClipboard(code: String) {
    val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    clipboard.setPrimaryClip(ClipData.newPlainText("Room Scan Handoff Code", code))
    Toast.makeText(this, "Copied handoff code $code", Toast.LENGTH_SHORT).show()
  }

  private fun shareScanBundleJson() {
    val bundle = viewModel.uiState.value.buildRoomScanBundle() ?: run {
      Toast.makeText(this, "No solved walls to export yet.", Toast.LENGTH_SHORT).show()
      return
    }
    val jsonFile = VisionApiClient.writeShareableScanFile(applicationContext, bundle)
    val uri = FileProvider.getUriForFile(
      this,
      "${BuildConfig.APPLICATION_ID}.fileprovider",
      jsonFile,
    )
    val shareIntent = Intent(Intent.ACTION_SEND).apply {
      type = "application/json"
      putExtra(Intent.EXTRA_STREAM, uri)
      putExtra(Intent.EXTRA_SUBJECT, "3D Room Scan (${bundle.walls.size} walls)")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    runCatching {
      startActivity(
        Intent.createChooser(shareIntent, getString(R.string.share_scan_chooser_title)),
      )
    }.onFailure { error ->
      Toast.makeText(
        this,
        error.message ?: "Unable to open share sheet.",
        Toast.LENGTH_SHORT,
      ).show()
    }
  }
}
