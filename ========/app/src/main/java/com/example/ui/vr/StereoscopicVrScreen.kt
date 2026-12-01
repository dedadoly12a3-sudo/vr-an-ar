package com.example.ui.vr

import android.view.Surface
import androidx.activity.compose.BackHandler
import androidx.camera.core.Camera
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CenterFocusStrong
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.RemoveRedEye
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.zIndex
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.camera.CameraSelectorHelper
import com.example.gl.VrPassthroughGlView
import com.example.model.DeviceTelemetry
import com.example.model.HandTrackingState
import com.example.model.HeadPoseState
import com.example.model.MediaPlayerState
import com.example.model.PerformanceStats
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import com.example.model.SpatialWindowState
import com.example.model.VrSettings
import com.example.model.WorkspaceTab
import com.example.ui.theme.SpatialCyanGlow
import com.example.ui.theme.SpatialMint
import com.example.ui.theme.SpatialTextPrimary
import com.example.viewmodel.VisionBoxViewModel
import java.util.concurrent.Executors
import kotlin.math.roundToInt

@Composable
fun StereoscopicVrScreen(
    viewModel: VisionBoxViewModel,
    onExitVr: () -> Unit
) {
    BackHandler {
        onExitVr()
    }

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val windows by viewModel.windows.collectAsStateWithLifecycle()
    val headPose by viewModel.headPose.collectAsStateWithLifecycle()
    val handState by viewModel.handState.collectAsStateWithLifecycle()
    val activeTab by viewModel.activeWorkspaceTab.collectAsStateWithLifecycle()
    val bookmarkIndex by viewModel.activeBookmarkIndex.collectAsStateWithLifecycle()
    val mediaState by viewModel.mediaState.collectAsStateWithLifecycle()
    val telemetry by viewModel.telemetry.collectAsStateWithLifecycle()
    val perfStats by viewModel.perfStats.collectAsStateWithLifecycle()

    var cameraSurface by remember { mutableStateOf<Surface?>(null) }
    var glViewRef by remember { mutableStateOf<VrPassthroughGlView?>(null) }
    var boundCamera by remember { mutableStateOf<Camera?>(null) }
    val analyzerExecutor = remember { Executors.newSingleThreadExecutor() }

    // Keep OpenGL uniforms synced with settings
    LaunchedEffect(settings, glViewRef) {
        glViewRef?.updateOptics(settings)
    }

    // 60Hz Interaction loop for Hand Pinch & Gaze Dwell
    LaunchedEffect(settings.inputMode, settings.dwellDurationMs) {
        while (true) {
            withFrameMillis { frameMs ->
                viewModel.interactionController.updateFrame(
                    inputMode = settings.inputMode,
                    handState = viewModel.handState.value,
                    dwellDurationMs = settings.dwellDurationMs,
                    nowMs = frameMs
                )
            }
        }
    }

    // Bind CameraX Preview (GL SurfaceTexture) + ImageAnalysis (Hand Tracker)
    DisposableEffect(cameraSurface, settings.cameraLensMode, lifecycleOwner) {
        val surface = cameraSurface
        var cameraProvider: ProcessCameraProvider? = null
        var activePreview: Preview? = null

        if (surface != null) {
            val providerFuture = ProcessCameraProvider.getInstance(context)
            providerFuture.addListener(
                {
                    runCatching {
                        val provider = providerFuture.get()
                        cameraProvider = provider

                        val preview = Preview.Builder()
                            .build()
                            .also { prev ->
                                prev.setSurfaceProvider(analyzerExecutor) { request ->
                                    request.provideSurface(surface, analyzerExecutor) { }
                                }
                            }
                        activePreview = preview

                        val resolutionSelector = ResolutionSelector.Builder()
                            .setResolutionStrategy(
                                ResolutionStrategy(
                                    android.util.Size(640, 480),
                                    ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER
                                )
                            )
                            .build()

                        val imageAnalysis = ImageAnalysis.Builder()
                            .setResolutionSelector(resolutionSelector)
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_YUV_420_888)
                            .build()
                            .also { analysis ->
                                analysis.setAnalyzer(analyzerExecutor, viewModel.handAnalyzer)
                            }

                        val selector = CameraSelectorHelper.buildCameraSelector(
                            lensMode = settings.cameraLensMode,
                            discovery = viewModel.lensDiscovery
                        )

                        provider.unbindAll()
                        val camera = provider.bindToLifecycle(
                            lifecycleOwner,
                            selector,
                            preview,
                            imageAnalysis
                        )
                        boundCamera = camera
                        viewModel.markLogicalUltrawideSupported(
                            CameraSelectorHelper.supportsLogicalUltrawide(camera)
                        )
                        CameraSelectorHelper.applyLogicalZoomForLens(
                            camera = camera,
                            lensMode = settings.cameraLensMode,
                            discovery = viewModel.lensDiscovery
                        )
                    }
                },
                ContextCompat.getMainExecutor(context)
            )
        }

        onDispose {
            activePreview?.surfaceProvider = null
            cameraProvider?.unbindAll()
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            viewModel.interactionController.clearAll()
            glViewRef?.releaseResources()
            analyzerExecutor.shutdown()
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        // Layer 1: Low-latency OpenGL ES Stereoscopic Camera Passthrough
        AndroidView(
            factory = { ctx ->
                VrPassthroughGlView(
                    context = ctx,
                    onCameraSurfaceReady = { surface -> cameraSurface = surface },
                    onFpsUpdated = { fps -> viewModel.updateRenderFps(fps) }
                ).also { view ->
                    glViewRef = view
                    view.updateOptics(settings)
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        // Layer 2: Dual-Eye Synchronized VisionOS Glassmorphic UI
        Row(modifier = Modifier.fillMaxSize()) {
            EyeSpatialViewport(
                isPrimaryEye = true,
                eyeSign = -1f,
                settings = settings,
                windows = windows,
                headPose = headPose,
                handState = handState,
                activeTab = activeTab,
                bookmarkIndex = bookmarkIndex,
                mediaState = mediaState,
                telemetry = telemetry,
                perfStats = perfStats,
                viewModel = viewModel,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clipToBounds()
            )

            // Subtle VR Center Nose-Bridge Divider
            Box(
                modifier = Modifier
                    .width(2.dp)
                    .fillMaxHeight()
                    .background(Color.Black.copy(alpha = 0.85f))
            )

            EyeSpatialViewport(
                isPrimaryEye = false,
                eyeSign = 1f,
                settings = settings,
                windows = windows,
                headPose = headPose,
                handState = handState,
                activeTab = activeTab,
                bookmarkIndex = bookmarkIndex,
                mediaState = mediaState,
                telemetry = telemetry,
                perfStats = perfStats,
                viewModel = viewModel,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clipToBounds()
            )
        }

        // Layer 3: Compact Top Bridge Quick Controls (accessible outside headset too)
        Row(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .padding(top = 4.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Color(0xBB0A1122))
                .border(1.dp, Color.White.copy(alpha = 0.22f), RoundedCornerShape(20.dp))
                .padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            BridgeQuickChip(
                icon = Icons.AutoMirrored.Rounded.ArrowBack,
                contentDescription = "خروج من وضع VR",
                testTag = "bridge_exit_vr",
                onClick = onExitVr
            )
            BridgeQuickChip(
                icon = Icons.Rounded.CenterFocusStrong,
                contentDescription = "إعادة ضبط المركز",
                testTag = "bridge_recenter",
                onClick = { viewModel.recenterHeadView() }
            )
            BridgeQuickChip(
                icon = if (settings.inputMode == SpatialInputMode.HAND_TRACKING) {
                    Icons.Rounded.PanTool
                } else {
                    Icons.Rounded.RemoveRedEye
                },
                contentDescription = "تبديل اليد / النظر",
                testTag = "bridge_toggle_input",
                onClick = { viewModel.toggleInputMode() }
            )
            if (settings.showPerfOverlay) {
                Text(
                    text = "${perfStats.renderFps}fps | H:${handState.analyzerFps}",
                    style = MaterialTheme.typography.labelSmall,
                    color = SpatialMint
                )
            }
        }
    }
}

@Composable
private fun BridgeQuickChip(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    testTag: String,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .size(30.dp)
            .clip(CircleShape)
            .background(Color.White.copy(alpha = 0.12f))
            .clickable(onClick = onClick)
            .testTag(testTag),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = SpatialTextPrimary,
            modifier = Modifier.size(16.dp)
        )
    }
}

@Composable
private fun EyeSpatialViewport(
    isPrimaryEye: Boolean,
    eyeSign: Float,
    settings: VrSettings,
    windows: List<SpatialWindowState>,
    headPose: HeadPoseState,
    handState: HandTrackingState,
    activeTab: WorkspaceTab,
    bookmarkIndex: Int,
    mediaState: MediaPlayerState,
    telemetry: DeviceTelemetry,
    perfStats: PerformanceStats,
    viewModel: VisionBoxViewModel,
    modifier: Modifier = Modifier
) {
    val density = LocalDensity.current
    var eyeSize by remember { mutableStateOf(IntSize.Zero) }
    val controller = viewModel.interactionController

    // 3DoF Head Tracking parallax translation (stabilizes virtual UI in real room space)
    val headShiftXDp = -headPose.yawDeg * 6.2f
    val headShiftYDp = headPose.pitchDeg * 5.0f
    val ipdShiftDp = eyeSign * (settings.ipdMm - 63f) * 0.65f

    Box(
        modifier = modifier.onSizeChanged { eyeSize = it }
    ) {
        // Floating Windows Layer (sorted by Z-order)
        val sortedWindows = remember(windows) { windows.sortedBy { it.zOrder } }
        sortedWindows.forEach { win ->
            if (!win.isOpen) return@forEach

            val stereoDepthOffsetDp = -eyeSign * win.depthDp * 0.45f
            val totalX = win.offsetX + headShiftXDp + ipdShiftDp + stereoDepthOffsetDp
            val totalY = win.offsetY + headShiftYDp

            val xPx = with(density) { totalX.dp.roundToPx() }
            val yPx = with(density) { totalY.dp.roundToPx() }

            val onDragNorm: (Float, Float) -> Unit = { dxNorm, dyNorm ->
                if (eyeSize.width > 0 && eyeSize.height > 0) {
                    val dxDp = with(density) { (dxNorm * eyeSize.width).toDp().value }
                    val dyDp = with(density) { (dyNorm * eyeSize.height).toDp().value }
                    viewModel.dragWindowBy(win.id, dxDp, dyDp)
                }
            }

            Box(
                modifier = Modifier
                    .align(Alignment.Center)
                    .offset { IntOffset(xPx, yPx) }
                    .zIndex(win.zOrder.toFloat())
            ) {
                when (win.id) {
                    SpatialAppId.WORKSPACE -> SpatialWorkspaceWindow(
                        zPriority = win.zOrder * 10,
                        activeTab = activeTab,
                        bookmarkIndex = bookmarkIndex,
                        headPose = headPose,
                        telemetry = telemetry,
                        perfStats = perfStats,
                        handState = handState,
                        isPrimaryEye = isPrimaryEye,
                        eyeViewportSize = eyeSize,
                        controller = controller,
                        onSelectTab = viewModel::selectWorkspaceTab,
                        onSelectBookmark = viewModel::selectBookmark,
                        onDragDeltaNorm = onDragNorm,
                        onClose = { viewModel.closeWindow(SpatialAppId.WORKSPACE) }
                    )

                    SpatialAppId.MEDIA_PLAYER -> SpatialMediaWindow(
                        zPriority = win.zOrder * 10,
                        mediaState = mediaState,
                        isPrimaryEye = isPrimaryEye,
                        eyeViewportSize = eyeSize,
                        controller = controller,
                        onTogglePlay = viewModel::togglePlayPause,
                        onPrevTrack = viewModel::previousTrack,
                        onNextTrack = viewModel::nextTrack,
                        onAdjustVolume = viewModel::adjustVolume,
                        onAdjustBalance = viewModel::adjustSpatialBalance,
                        onToggleAudioOutput = viewModel::toggleAudioOutput,
                        onDragDeltaNorm = onDragNorm,
                        onClose = { viewModel.closeWindow(SpatialAppId.MEDIA_PLAYER) }
                    )

                    SpatialAppId.CALIBRATION_SETTINGS -> SpatialSettingsWindow(
                        zPriority = win.zOrder * 10,
                        settings = settings,
                        hasUltrawide = telemetry.hasUltrawideLens,
                        isPrimaryEye = isPrimaryEye,
                        eyeViewportSize = eyeSize,
                        controller = controller,
                        onUpdateSettings = viewModel::updateSettings,
                        onApplyPreset = viewModel::applyOpticalPreset,
                        onResetWindowLayout = viewModel::resetWindowPositions,
                        onDragDeltaNorm = onDragNorm,
                        onClose = { viewModel.closeWindow(SpatialAppId.CALIBRATION_SETTINGS) }
                    )
                }
            }
        }

        // VisionOS Floating Bottom Dock (anchored near bottom of view with subtle stereo depth)
        val dockXOffset = with(density) { (ipdShiftDp + (-eyeSign * 4f)).dp.roundToPx() }
        SpatialFloatingDock(
            windows = windows,
            inputMode = settings.inputMode,
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeSize,
            controller = controller,
            onToggleWindow = viewModel::toggleWindow,
            onRecenter = viewModel::recenterHeadView,
            onToggleInputMode = viewModel::toggleInputMode,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 14.dp)
                .offset { IntOffset(dockXOffset, 0) }
                .zIndex(90f)
        )

        // Subtle Per-Eye Status Pill (Engine & Pinch indicator)
        if (settings.showPerfOverlay) {
            Row(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = 12.dp, bottom = 14.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0x880B1221))
                    .padding(horizontal = 7.dp, vertical = 3.dp)
                    .zIndex(95f),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (settings.inputMode == SpatialInputMode.HAND_TRACKING) {
                        if (handState.isHandDetected) {
                            "${handState.engineLabel} • ${if (handState.isPinching) "PINCH" else "READY"}"
                        } else {
                            "${handState.engineLabel} • أشر بيدك"
                        }
                    } else {
                        "Gaze + Dwell (${settings.dwellDurationMs}ms)"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = if (handState.isPinching) SpatialMint else SpatialCyanGlow
                )
            }
        }

        // Spatial Pointer Reticle + Hand Skeleton Overlay
        SpatialPointerAndHandOverlay(
            inputMode = settings.inputMode,
            handState = handState,
            showSkeleton = settings.showHandSkeleton,
            cursorNormX = controller.cursorNormX,
            cursorNormY = controller.cursorNormY,
            isPinching = controller.isPinchActive,
            dwellProgress = controller.dwellProgress,
            isHoveringAny = controller.hoveredTargetId != null,
            modifier = Modifier
                .fillMaxSize()
                .zIndex(100f)
        )
    }
}
