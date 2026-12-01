package com.example.ui.vr

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.Camera
import androidx.compose.material.icons.rounded.CenterFocusStrong
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material.icons.rounded.Thermostat
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.CameraLensMode
import com.example.model.DeviceTelemetry
import com.example.model.HandTrackingState
import com.example.model.HeadPoseState
import com.example.model.MediaPlayerState
import com.example.model.PerformanceStats
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import com.example.model.VrOpticalPreset
import com.example.model.VrSettings
import com.example.model.WorkspaceTab
import com.example.tracking.SpatialInteractionController
import com.example.ui.theme.SpatialAmber
import com.example.ui.theme.SpatialCyan
import com.example.ui.theme.SpatialCyanGlow
import com.example.ui.theme.SpatialIndigo
import com.example.ui.theme.SpatialMint
import com.example.ui.theme.SpatialTextPrimary
import com.example.ui.theme.SpatialTextSecondary
import kotlin.math.abs
import kotlin.math.sin

private data class SpatialFeedArticle(
    val url: String,
    val title: String,
    val summary: String
)

private val spatialFeedArticles = listOf(
    SpatialFeedArticle(
        url = "spatial://optics/vr-box-calibration",
        title = "معايرة عدسات VR Box",
        summary = "تعديل المسافة بين العينين (IPD) ومعامل تشويه البرميل K1/K2 يزيل ازدواجية الرؤية ويمنح وضوحاً مريحاً للعين."
    ),
    SpatialFeedArticle(
        url = "spatial://passthrough/ultrawide",
        title = "بث الكاميرا الواسعة 0.5x",
        summary = "استخدام العدسة الواسعة مع OpenGL OES Texture يوفر مجال رؤية طبيعي بدون تأخير وبمعدل 60 إطار/ث."
    ),
    SpatialFeedArticle(
        url = "spatial://input/pinch-and-gaze",
        title = "التفاعل بدون لمس الشاشة",
        summary = "ضم السبابة والإبهام (Pinch) للنقر والسحب، أو فعّل وضع Gaze + Dwell عند الإضاءة المنخفضة."
    )
)

@Composable
fun SpatialWorkspaceWindow(
    zPriority: Int,
    activeTab: WorkspaceTab,
    bookmarkIndex: Int,
    headPose: HeadPoseState,
    telemetry: DeviceTelemetry,
    perfStats: PerformanceStats,
    handState: HandTrackingState,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    controller: SpatialInteractionController,
    onSelectTab: (WorkspaceTab) -> Unit,
    onSelectBookmark: (Int) -> Unit,
    onDragDeltaNorm: (Float, Float) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier
) {
    SpatialGlassWindowFrame(
        windowId = SpatialAppId.WORKSPACE,
        title = "الفضاء والمتصفح",
        zPriority = zPriority,
        width = 232.dp,
        isPrimaryEye = isPrimaryEye,
        eyeViewportSize = eyeViewportSize,
        controller = controller,
        onDragDeltaNorm = onDragDeltaNorm,
        onClose = onClose,
        modifier = modifier
    ) {
        // Tab switcher
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            WorkspaceTab.entries.forEach { tab ->
                SpatialPillButton(
                    targetId = "ws_tab_${tab.name}",
                    label = tab.title,
                    isPrimaryEye = isPrimaryEye,
                    eyeViewportSize = eyeViewportSize,
                    zPriority = zPriority + 1,
                    controller = controller,
                    onClick = { onSelectTab(tab) },
                    selected = activeTab == tab,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        when (activeTab) {
            WorkspaceTab.OVERVIEW -> {
                Image(
                    painter = painterResource(id = R.drawable.img_spatial_hero_vista),
                    contentDescription = "مشهد فضائي",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(74.dp)
                        .clip(RoundedCornerShape(12.dp))
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "بيئة RealityOS المختلطة",
                    style = MaterialTheme.typography.titleSmall,
                    color = SpatialTextPrimary
                )
                Text(
                    text = "تثبيت مكاني 3DoF: Yaw ${headPose.yawDeg.toInt()}° | Pitch ${headPose.pitchDeg.toInt()}°",
                    style = MaterialTheme.typography.labelSmall,
                    color = SpatialCyanGlow
                )
            }

            WorkspaceTab.SPATIAL_WEB -> {
                val article = spatialFeedArticles[bookmarkIndex.coerceIn(spatialFeedArticles.indices)]
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Public,
                        contentDescription = null,
                        tint = SpatialCyanGlow,
                        modifier = Modifier.size(13.dp)
                    )
                    Spacer(Modifier.width(5.dp))
                    Text(
                        text = article.url,
                        style = MaterialTheme.typography.labelSmall,
                        color = SpatialTextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = article.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = SpatialTextPrimary
                )
                Spacer(Modifier.height(3.dp))
                Text(
                    text = article.summary,
                    style = MaterialTheme.typography.bodySmall,
                    color = SpatialTextSecondary,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    spatialFeedArticles.forEachIndexed { idx, _ ->
                        SpatialPillButton(
                            targetId = "ws_page_$idx",
                            label = "${idx + 1}",
                            isPrimaryEye = isPrimaryEye,
                            eyeViewportSize = eyeViewportSize,
                            zPriority = zPriority + 1,
                            controller = controller,
                            onClick = { onSelectBookmark(idx) },
                            selected = idx == bookmarkIndex,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            WorkspaceTab.TELEMETRY -> {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    TelemetryRow(
                        icon = Icons.Rounded.Camera,
                        label = "الرسم / الكاميرا",
                        value = "${perfStats.renderFps} FPS • ${telemetry.availableLensesSummary}"
                    )
                    TelemetryRow(
                        icon = Icons.Rounded.CenterFocusStrong,
                        label = "تتبع اليد / الحساس",
                        value = "${handState.analyzerFps} FPS • ${headPose.sensorRateHz} Hz"
                    )
                    TelemetryRow(
                        icon = Icons.Rounded.Thermostat,
                        label = "الحرارة",
                        value = "${telemetry.batteryTempC}°C (${telemetry.thermalStatus})",
                        valueColor = if (telemetry.batteryTempC > 40f) SpatialAmber else SpatialMint
                    )
                    TelemetryRow(
                        icon = Icons.Rounded.BatteryChargingFull,
                        label = "البطارية",
                        value = "${telemetry.batteryPercent}%"
                    )
                }
            }
        }
    }
}

@Composable
private fun TelemetryRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    value: String,
    valueColor: Color = SpatialCyanGlow
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(Color.White.copy(alpha = 0.06f))
            .padding(horizontal = 8.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = SpatialTextSecondary, modifier = Modifier.size(13.dp))
            Spacer(Modifier.width(5.dp))
            Text(text = label, style = MaterialTheme.typography.bodySmall, color = SpatialTextSecondary)
        }
        Text(
            text = value,
            style = MaterialTheme.typography.labelSmall,
            color = valueColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun SpatialMediaWindow(
    zPriority: Int,
    mediaState: MediaPlayerState,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    controller: SpatialInteractionController,
    onTogglePlay: () -> Unit,
    onPrevTrack: () -> Unit,
    onNextTrack: () -> Unit,
    onAdjustVolume: (Float) -> Unit,
    onAdjustBalance: (Float) -> Unit,
    onToggleAudioOutput: () -> Unit,
    onDragDeltaNorm: (Float, Float) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier
) {
    val track = mediaState.currentTrack
    val progress = (mediaState.elapsedSec.toFloat() / track.durationSec.coerceAtLeast(1)).coerceIn(0f, 1f)

    SpatialGlassWindowFrame(
        windowId = SpatialAppId.MEDIA_PLAYER,
        title = "مشغل الوسائط المكاني",
        zPriority = zPriority,
        width = 216.dp,
        isPrimaryEye = isPrimaryEye,
        eyeViewportSize = eyeViewportSize,
        controller = controller,
        onDragDeltaNorm = onDragDeltaNorm,
        onClose = onClose,
        modifier = modifier
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(
                painter = painterResource(id = R.drawable.img_spatial_album_art),
                contentDescription = "غلاف المقطع",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(46.dp)
                    .clip(RoundedCornerShape(12.dp))
            )
            Spacer(Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = track.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = SpatialTextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = track.artist,
                    style = MaterialTheme.typography.bodySmall,
                    color = SpatialTextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            SpatialIconCircleButton(
                targetId = "media_mute_toggle",
                icon = if (mediaState.audioOutputEnabled) {
                    Icons.AutoMirrored.Rounded.VolumeUp
                } else {
                    Icons.AutoMirrored.Rounded.VolumeOff
                },
                contentDescription = "تبديل الصوت المكاني",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = onToggleAudioOutput,
                selected = mediaState.audioOutputEnabled,
                size = 28.dp
            )
        }

        Spacer(Modifier.height(6.dp))

        // Live 60fps reactive spatial waveform bars
        SpatialWaveformBar(isPlaying = mediaState.isPlaying)

        Spacer(Modifier.height(4.dp))
        LinearProgressIndicator(
            progress = { progress },
            modifier = Modifier
                .fillMaxWidth()
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp)),
            color = SpatialCyan,
            trackColor = Color.White.copy(alpha = 0.15f)
        )

        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            SpatialIconCircleButton(
                targetId = "media_prev",
                icon = Icons.Rounded.SkipPrevious,
                contentDescription = "السابق",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = onPrevTrack,
                size = 32.dp
            )
            SpatialIconCircleButton(
                targetId = "media_play_pause",
                icon = if (mediaState.isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                contentDescription = if (mediaState.isPlaying) "إيقاف مؤقت" else "تشغيل",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = onTogglePlay,
                selected = mediaState.isPlaying,
                size = 38.dp
            )
            SpatialIconCircleButton(
                targetId = "media_next",
                icon = Icons.Rounded.SkipNext,
                contentDescription = "التالي",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = onNextTrack,
                size = 32.dp
            )
        }

        Spacer(Modifier.height(4.dp))
        SpatialStepperRow(
            idPrefix = "media_vol",
            label = "مستوى الصوت",
            valueText = "${(mediaState.volume * 100).toInt()}%",
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = { onAdjustVolume(-0.1f) },
            onIncrement = { onAdjustVolume(0.1f) }
        )
        SpatialStepperRow(
            idPrefix = "media_bal",
            label = "توازن مكاني L/R",
            valueText = when {
                abs(mediaState.spatialBalance) < 0.08f -> "وسط"
                mediaState.spatialBalance < 0f -> "L ${(-mediaState.spatialBalance * 100).toInt()}%"
                else -> "R ${(mediaState.spatialBalance * 100).toInt()}%"
            },
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = { onAdjustBalance(-0.2f) },
            onIncrement = { onAdjustBalance(0.2f) }
        )
    }
}

@Composable
private fun SpatialWaveformBar(isPlaying: Boolean) {
    var phase by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(isPlaying) {
        if (!isPlaying) return@LaunchedEffect
        var lastNs = 0L
        while (true) {
            withFrameNanos { ns ->
                if (lastNs != 0L) {
                    phase += (ns - lastNs) * 1e-9f * 4.5f
                }
                lastNs = ns
            }
        }
    }

    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(20.dp)
    ) {
        val barCount = 18
        val gap = 4.dp.toPx()
        val barW = ((size.width - gap * (barCount - 1)) / barCount).coerceAtLeast(2f)
        for (i in 0 until barCount) {
            val norm = if (isPlaying) {
                (0.28f + 0.65f * abs(sin(phase + i * 0.55f))).coerceIn(0.15f, 1f)
            } else {
                0.2f
            }
            val barH = size.height * norm
            val x = i * (barW + gap)
            val y = (size.height - barH) * 0.5f
            drawRoundRect(
                color = if (i % 2 == 0) SpatialCyan else SpatialIndigo,
                topLeft = Offset(x, y),
                size = Size(barW, barH),
                cornerRadius = CornerRadius(barW / 2f, barW / 2f)
            )
        }
    }
}

@Composable
fun SpatialSettingsWindow(
    zPriority: Int,
    settings: VrSettings,
    hasUltrawide: Boolean,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    controller: SpatialInteractionController,
    onUpdateSettings: ((VrSettings) -> VrSettings) -> Unit,
    onApplyPreset: (VrOpticalPreset) -> Unit,
    onResetWindowLayout: () -> Unit,
    onDragDeltaNorm: (Float, Float) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier
) {
    SpatialGlassWindowFrame(
        windowId = SpatialAppId.CALIBRATION_SETTINGS,
        title = "المعايرة والتحكم",
        zPriority = zPriority,
        width = 246.dp,
        isPrimaryEye = isPrimaryEye,
        eyeViewportSize = eyeViewportSize,
        controller = controller,
        onDragDeltaNorm = onDragDeltaNorm,
        onClose = onClose,
        modifier = modifier
    ) {
        // Lens optics controls
        SpatialStepperRow(
            idPrefix = "cfg_ipd",
            label = "IPD المسافة",
            valueText = "${settings.ipdMm.toInt()} mm",
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = { onUpdateSettings { it.copy(ipdMm = (it.ipdMm - 1f).coerceIn(56f, 74f)) } },
            onIncrement = { onUpdateSettings { it.copy(ipdMm = (it.ipdMm + 1f).coerceIn(56f, 74f)) } }
        )
        SpatialStepperRow(
            idPrefix = "cfg_fov",
            label = "مجال الرؤية FOV",
            valueText = "${(settings.fovScale * 100).toInt()}%",
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = { onUpdateSettings { it.copy(fovScale = (it.fovScale - 0.04f).coerceIn(0.65f, 1.15f)) } },
            onIncrement = { onUpdateSettings { it.copy(fovScale = (it.fovScale + 0.04f).coerceIn(0.65f, 1.15f)) } }
        )
        SpatialStepperRow(
            idPrefix = "cfg_k1",
            label = "تشويه العدسة K1",
            valueText = String.format("%.2f", settings.barrelDistortionK1),
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = {
                onUpdateSettings {
                    it.copy(barrelDistortionK1 = (it.barrelDistortionK1 - 0.03f).coerceIn(0f, 0.45f))
                }
            },
            onIncrement = {
                onUpdateSettings {
                    it.copy(barrelDistortionK1 = (it.barrelDistortionK1 + 0.03f).coerceIn(0f, 0.45f))
                }
            }
        )
        SpatialStepperRow(
            idPrefix = "cfg_hand_fps",
            label = "تردد تتبع اليد",
            valueText = "${settings.handTrackingFpsCap} FPS",
            isPrimaryEye = isPrimaryEye,
            eyeViewportSize = eyeViewportSize,
            zPriority = zPriority + 1,
            controller = controller,
            onDecrement = {
                onUpdateSettings {
                    val next = when (it.handTrackingFpsCap) {
                        30 -> 20
                        20 -> 15
                        else -> 15
                    }
                    it.copy(handTrackingFpsCap = next)
                }
            },
            onIncrement = {
                onUpdateSettings {
                    val next = when (it.handTrackingFpsCap) {
                        15 -> 20
                        20 -> 30
                        else -> 30
                    }
                    it.copy(handTrackingFpsCap = next)
                }
            }
        )

        Spacer(Modifier.height(5.dp))

        // Camera Lens + Input Mode toggles
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            SpatialPillButton(
                targetId = "cfg_lens_1x",
                label = "1.0x قياسية",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                selected = settings.cameraLensMode == CameraLensMode.STANDARD_1X,
                onClick = { onUpdateSettings { it.copy(cameraLensMode = CameraLensMode.STANDARD_1X) } },
                modifier = Modifier.weight(1f)
            )
            SpatialPillButton(
                targetId = "cfg_lens_05x",
                label = if (hasUltrawide) "0.5x واسعة" else "0.5x (تقريب)",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                selected = settings.cameraLensMode == CameraLensMode.ULTRAWIDE_05X,
                onClick = { onUpdateSettings { it.copy(cameraLensMode = CameraLensMode.ULTRAWIDE_05X) } },
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            SpatialPillButton(
                targetId = "cfg_mode_hand",
                label = "اليد Pinch",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                selected = settings.inputMode == SpatialInputMode.HAND_TRACKING,
                onClick = { onUpdateSettings { it.copy(inputMode = SpatialInputMode.HAND_TRACKING) } },
                modifier = Modifier.weight(1f)
            )
            SpatialPillButton(
                targetId = "cfg_mode_gaze",
                label = "النظر Gaze",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                selected = settings.inputMode == SpatialInputMode.GAZE_DWELL,
                onClick = { onUpdateSettings { it.copy(inputMode = SpatialInputMode.GAZE_DWELL) } },
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            SpatialPillButton(
                targetId = "cfg_preset_classic",
                label = "VR Box",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = { onApplyPreset(VrOpticalPreset.VR_BOX_CLASSIC) },
                modifier = Modifier.weight(1f)
            )
            SpatialPillButton(
                targetId = "cfg_preset_flat",
                label = "مسطح",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = { onApplyPreset(VrOpticalPreset.FLAT_DEV) },
                modifier = Modifier.weight(1f)
            )
            SpatialPillButton(
                targetId = "cfg_reset_layout",
                label = "ترتيب النوافذ",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority + 1,
                controller = controller,
                onClick = onResetWindowLayout,
                modifier = Modifier.weight(1.2f)
            )
        }
    }
}
