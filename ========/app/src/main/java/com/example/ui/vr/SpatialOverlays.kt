package com.example.ui.vr

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CenterFocusStrong
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.RemoveRedEye
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.example.model.HandTrackingState
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import com.example.model.SpatialWindowState
import com.example.tracking.SpatialInteractionController
import com.example.ui.theme.SpatialAmber
import com.example.ui.theme.SpatialCyan
import com.example.ui.theme.SpatialCyanGlow
import com.example.ui.theme.SpatialMint
import com.example.ui.theme.SpatialTextPrimary

@Composable
fun SpatialFloatingDock(
    windows: List<SpatialWindowState>,
    inputMode: SpatialInputMode,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    controller: SpatialInteractionController,
    onToggleWindow: (SpatialAppId) -> Unit,
    onRecenter: () -> Unit,
    onToggleInputMode: () -> Unit,
    modifier: Modifier = Modifier
) {
    val openMap = windows.associateBy { it.id }

    Surface(
        modifier = modifier
            .clip(RoundedCornerShape(24.dp))
            .background(Color(0xAA0E172C))
            .border(1.dp, Color.White.copy(alpha = 0.25f), RoundedCornerShape(24.dp)),
        color = Color.Transparent,
        shape = RoundedCornerShape(24.dp)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            SpatialIconCircleButton(
                targetId = "dock_workspace",
                icon = Icons.Rounded.Dashboard,
                contentDescription = "الفضاء والمتصفح",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = 50,
                controller = controller,
                selected = openMap[SpatialAppId.WORKSPACE]?.isOpen == true,
                onClick = { onToggleWindow(SpatialAppId.WORKSPACE) },
                size = 34.dp
            )
            SpatialIconCircleButton(
                targetId = "dock_media",
                icon = Icons.Rounded.MusicNote,
                contentDescription = "مشغل الوسائط",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = 50,
                controller = controller,
                selected = openMap[SpatialAppId.MEDIA_PLAYER]?.isOpen == true,
                onClick = { onToggleWindow(SpatialAppId.MEDIA_PLAYER) },
                size = 34.dp
            )
            SpatialIconCircleButton(
                targetId = "dock_settings",
                icon = Icons.Rounded.Tune,
                contentDescription = "المعايرة والإعدادات",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = 50,
                controller = controller,
                selected = openMap[SpatialAppId.CALIBRATION_SETTINGS]?.isOpen == true,
                onClick = { onToggleWindow(SpatialAppId.CALIBRATION_SETTINGS) },
                size = 34.dp
            )
            Box(
                modifier = Modifier
                    .width(1.dp)
                    .size(width = 1.dp, height = 20.dp)
                    .background(Color.White.copy(alpha = 0.22f))
            )
            SpatialIconCircleButton(
                targetId = "dock_recenter",
                icon = Icons.Rounded.CenterFocusStrong,
                contentDescription = "إعادة ضبط المركز",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = 50,
                controller = controller,
                onClick = onRecenter,
                size = 34.dp
            )
            SpatialIconCircleButton(
                targetId = "dock_input_mode",
                icon = if (inputMode == SpatialInputMode.HAND_TRACKING) {
                    Icons.Rounded.PanTool
                } else {
                    Icons.Rounded.RemoveRedEye
                },
                contentDescription = "تبديل وضع التفاعل",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = 50,
                controller = controller,
                selected = true,
                onClick = onToggleInputMode,
                size = 34.dp
            )
        }
    }
}

@Composable
fun SpatialPointerAndHandOverlay(
    inputMode: SpatialInputMode,
    handState: HandTrackingState,
    showSkeleton: Boolean,
    cursorNormX: Float,
    cursorNormY: Float,
    isPinching: Boolean,
    dwellProgress: Float,
    isHoveringAny: Boolean,
    modifier: Modifier = Modifier
) {
    Box(modifier = modifier.fillMaxSize()) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height

            // Optional Hand Landmarks Skeleton (MediaPipe 21-pt or Optical CV 7-pt)
            if (inputMode == SpatialInputMode.HAND_TRACKING && showSkeleton && handState.isHandDetected) {
                val pts = handState.landmarks
                if (pts.size >= 21) {
                    val connections = listOf(
                        0 to 1, 1 to 2, 2 to 3, 3 to 4,
                        0 to 5, 5 to 6, 6 to 7, 7 to 8,
                        0 to 9, 9 to 10, 10 to 11, 11 to 12,
                        0 to 13, 13 to 14, 14 to 15, 15 to 16,
                        0 to 17, 17 to 18, 18 to 19, 19 to 20,
                        5 to 9, 9 to 13, 13 to 17
                    )
                    connections.forEach { (a, b) ->
                        drawLine(
                            color = SpatialCyan.copy(alpha = 0.55f),
                            start = Offset(pts[a].x * w, pts[a].y * h),
                            end = Offset(pts[b].x * w, pts[b].y * h),
                            strokeWidth = 2.dp.toPx(),
                            cap = StrokeCap.Round
                        )
                    }
                    pts.forEachIndexed { idx, p ->
                        val isTip = idx == 4 || idx == 8
                        drawCircle(
                            color = if (isTip) SpatialMint else SpatialCyanGlow,
                            radius = if (isTip) 4.5.dp.toPx() else 2.5.dp.toPx(),
                            center = Offset(p.x * w, p.y * h)
                        )
                    }
                } else if (pts.size >= 7) {
                    // Optical CV articulated skeleton (0=wrist, 1=palm, 2=thumb, 3=index, 4..6=other tips)
                    val wrist = Offset(pts[0].x * w, pts[0].y * h)
                    val palm = Offset(pts[1].x * w, pts[1].y * h)
                    drawLine(SpatialCyan.copy(alpha = 0.45f), wrist, palm, strokeWidth = 2.5.dp.toPx())
                    for (i in 2 until pts.size) {
                        val tip = Offset(pts[i].x * w, pts[i].y * h)
                        val isPinchPair = i == 2 || i == 3
                        drawLine(
                            color = if (isPinchPair) SpatialCyanGlow.copy(alpha = 0.7f) else SpatialCyan.copy(alpha = 0.35f),
                            start = palm,
                            end = tip,
                            strokeWidth = 2.dp.toPx()
                        )
                        drawCircle(
                            color = if (isPinchPair) SpatialMint else SpatialCyan.copy(alpha = 0.7f),
                            radius = if (isPinchPair) 4.5.dp.toPx() else 2.5.dp.toPx(),
                            center = tip
                        )
                    }
                }
            }

            // Spatial Cursor / Reticle
            val cx = cursorNormX * w
            val cy = cursorNormY * h
            val baseRadius = when {
                isPinching -> 6.dp.toPx()
                isHoveringAny -> 12.dp.toPx()
                else -> 9.dp.toPx()
            }
            val reticleColor = when {
                isPinching -> SpatialMint
                isHoveringAny -> SpatialCyanGlow
                else -> Color.White.copy(alpha = 0.85f)
            }

            // Outer halo
            drawCircle(
                color = reticleColor.copy(alpha = 0.25f),
                radius = baseRadius + 5.dp.toPx(),
                center = Offset(cx, cy)
            )
            // Ring
            drawCircle(
                color = reticleColor,
                radius = baseRadius,
                center = Offset(cx, cy),
                style = Stroke(width = 2.dp.toPx())
            )
            // Center dot
            drawCircle(
                color = reticleColor,
                radius = if (isPinching) 3.5.dp.toPx() else 2.dp.toPx(),
                center = Offset(cx, cy)
            )

            // Gaze Dwell radial progress arc
            if (inputMode == SpatialInputMode.GAZE_DWELL && dwellProgress > 0.02f) {
                val arcRadius = baseRadius + 4.dp.toPx()
                drawArc(
                    color = SpatialMint,
                    startAngle = -90f,
                    sweepAngle = 360f * dwellProgress,
                    useCenter = false,
                    topLeft = Offset(cx - arcRadius, cy - arcRadius),
                    size = Size(arcRadius * 2f, arcRadius * 2f),
                    style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
                )
            }
        }

        // Low-light warning badge for Hand Tracking
        if (inputMode == SpatialInputMode.HAND_TRACKING && handState.isLowLight) {
            Row(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 34.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(SpatialAmber.copy(alpha = 0.22f))
                    .border(1.dp, SpatialAmber.copy(alpha = 0.7f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.WarningAmber,
                    contentDescription = null,
                    tint = SpatialAmber,
                    modifier = Modifier.size(12.dp)
                )
                Spacer(Modifier.width(4.dp))
                Text(
                    text = "إضاءة ضعيفة • جرّب Gaze",
                    style = MaterialTheme.typography.labelSmall,
                    color = SpatialTextPrimary
                )
            }
        }
    }
}
