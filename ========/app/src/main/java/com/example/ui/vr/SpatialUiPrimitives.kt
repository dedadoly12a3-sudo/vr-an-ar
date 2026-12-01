package com.example.ui.vr

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DragIndicator
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.example.model.SpatialAppId
import com.example.tracking.RegisteredSpatialTarget
import com.example.tracking.SpatialInteractionController
import com.example.tracking.SpatialTargetAction
import com.example.ui.theme.SpatialCyan
import com.example.ui.theme.SpatialCyanGlow
import com.example.ui.theme.SpatialGlassDark
import com.example.ui.theme.SpatialTextPrimary
import com.example.ui.theme.SpatialTextSecondary

/**
 * Registers normalized hitboxes from the canonical Left Eye viewport so Hand Pinch
 * and Gaze Dwell operate with exact coordinates regardless of 3DoF head pose or window drag.
 */
fun Modifier.spatialInteractive(
    targetId: String,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    zPriority: Int,
    controller: SpatialInteractionController,
    action: SpatialTargetAction
): Modifier = composed {
    if (isPrimaryEye) {
        DisposableEffect(targetId) {
            onDispose {
                controller.unregisterTarget(targetId)
            }
        }
        onGloballyPositioned { coords ->
            if (eyeViewportSize.width > 0 && eyeViewportSize.height > 0 && coords.isAttached) {
                val rect = coords.boundsInWindow()
                val w = eyeViewportSize.width.toFloat()
                val h = eyeViewportSize.height.toFloat()
                val normRect = Rect(
                    left = (rect.left / w).coerceIn(0f, 1f),
                    top = (rect.top / h).coerceIn(0f, 1f),
                    right = (rect.right / w).coerceIn(0f, 1f),
                    bottom = (rect.bottom / h).coerceIn(0f, 1f)
                )
                controller.registerTarget(
                    RegisteredSpatialTarget(
                        id = targetId,
                        zPriority = zPriority,
                        boundsInEyeNorm = normRect,
                        action = action
                    )
                )
            }
        }
    } else {
        this
    }
}

@Composable
fun SpatialGlassWindowFrame(
    windowId: SpatialAppId,
    title: String,
    zPriority: Int,
    width: Dp,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    controller: SpatialInteractionController,
    onDragDeltaNorm: (dxNorm: Float, dyNorm: Float) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    val dragTargetId = "drag_${windowId.name}"
    val closeTargetId = "close_${windowId.name}"
    val isDraggingThis = controller.isDraggingWindowId == windowId
    val isHoveringDrag = controller.hoveredTargetId == dragTargetId

    val borderColor by animateColorAsState(
        targetValue = when {
            isDraggingThis -> SpatialCyan
            isHoveringDrag -> SpatialCyanGlow.copy(alpha = 0.85f)
            else -> Color.White.copy(alpha = 0.28f)
        },
        label = "windowBorder"
    )
    val borderWidth by animateDpAsState(
        targetValue = if (isDraggingThis || isHoveringDrag) 1.5.dp else 1.dp,
        animationSpec = spring(),
        label = "windowBorderWidth"
    )

    val glassBrush = Brush.verticalGradient(
        colors = listOf(
            Color(0xBB16223D),
            SpatialGlassDark,
            Color(0xBB0B1325)
        )
    )

    Surface(
        modifier = modifier
            .width(width)
            .clip(RoundedCornerShape(20.dp))
            .background(glassBrush)
            .border(borderWidth, borderColor, RoundedCornerShape(20.dp)),
        color = Color.Transparent,
        shape = RoundedCornerShape(20.dp)
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            // Top VisionOS Window Header + Pinch Drag Bar
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 32.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(
                            if (isDraggingThis || isHoveringDrag) {
                                SpatialCyan.copy(alpha = 0.22f)
                            } else {
                                Color.White.copy(alpha = 0.08f)
                            }
                        )
                        .spatialInteractive(
                            targetId = dragTargetId,
                            isPrimaryEye = isPrimaryEye,
                            eyeViewportSize = eyeViewportSize,
                            zPriority = zPriority + 2,
                            controller = controller,
                            action = SpatialTargetAction.DragWindow(windowId, onDragDeltaNorm)
                        )
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DragIndicator,
                        contentDescription = "سحب النافذة",
                        tint = if (isDraggingThis || isHoveringDrag) SpatialCyanGlow else SpatialTextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleSmall,
                        color = SpatialTextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(Modifier.width(6.dp))

                SpatialIconCircleButton(
                    targetId = closeTargetId,
                    icon = Icons.Rounded.Close,
                    contentDescription = "إغلاق $title",
                    isPrimaryEye = isPrimaryEye,
                    eyeViewportSize = eyeViewportSize,
                    zPriority = zPriority + 3,
                    controller = controller,
                    onClick = onClose,
                    size = 28.dp
                )
            }

            Spacer(Modifier.height(8.dp))
            content()
        }
    }
}

@Composable
fun SpatialPillButton(
    targetId: String,
    label: String,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    zPriority: Int,
    controller: SpatialInteractionController,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    selected: Boolean = false,
    accentColor: Color = SpatialCyan,
    contentPadding: PaddingValues = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
) {
    val isHovered = controller.hoveredTargetId == targetId
    val bgColor by animateColorAsState(
        targetValue = when {
            isHovered -> accentColor.copy(alpha = 0.34f)
            selected -> accentColor.copy(alpha = 0.22f)
            else -> Color.White.copy(alpha = 0.10f)
        },
        label = "pillBg"
    )
    val borderColor = when {
        isHovered -> accentColor
        selected -> accentColor.copy(alpha = 0.7f)
        else -> Color.White.copy(alpha = 0.22f)
    }

    Surface(
        modifier = modifier
            .heightIn(min = 32.dp)
            .clip(RoundedCornerShape(14.dp))
            .spatialInteractive(
                targetId = targetId,
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority,
                controller = controller,
                action = SpatialTargetAction.Click(onClick)
            )
            .clickable(onClick = onClick)
            .testTag(targetId),
        color = bgColor,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(if (isHovered) 1.5.dp else 1.dp, borderColor)
    ) {
        Row(
            modifier = Modifier.padding(contentPadding),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (selected || isHovered) SpatialCyanGlow else SpatialTextPrimary,
                    modifier = Modifier.size(14.dp)
                )
                Spacer(Modifier.width(4.dp))
            }
            Text(
                text = label,
                style = MaterialTheme.typography.bodySmall,
                color = SpatialTextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun SpatialIconCircleButton(
    targetId: String,
    icon: ImageVector,
    contentDescription: String,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    zPriority: Int,
    controller: SpatialInteractionController,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    size: Dp = 36.dp
) {
    val isHovered = controller.hoveredTargetId == targetId
    val bg by animateColorAsState(
        targetValue = when {
            isHovered -> SpatialCyan.copy(alpha = 0.36f)
            selected -> SpatialCyan.copy(alpha = 0.22f)
            else -> Color.White.copy(alpha = 0.12f)
        },
        label = "circleBtnBg"
    )

    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(bg)
            .border(
                width = if (isHovered) 1.5.dp else 1.dp,
                color = if (isHovered || selected) SpatialCyanGlow else Color.White.copy(alpha = 0.25f),
                shape = CircleShape
            )
            .spatialInteractive(
                targetId = targetId,
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority,
                controller = controller,
                action = SpatialTargetAction.Click(onClick)
            )
            .clickable(onClick = onClick)
            .testTag(targetId),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = if (isHovered || selected) SpatialCyanGlow else SpatialTextPrimary,
            modifier = Modifier.size(size * 0.52f)
        )
    }
}

@Composable
fun SpatialStepperRow(
    idPrefix: String,
    label: String,
    valueText: String,
    isPrimaryEye: Boolean,
    eyeViewportSize: IntSize,
    zPriority: Int,
    controller: SpatialInteractionController,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = SpatialTextSecondary,
            modifier = Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            SpatialIconCircleButton(
                targetId = "${idPrefix}_dec",
                icon = Icons.Rounded.Remove,
                contentDescription = "إنقاص $label",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority,
                controller = controller,
                onClick = onDecrement,
                size = 26.dp
            )
            Text(
                text = valueText,
                style = MaterialTheme.typography.labelMedium,
                color = SpatialCyanGlow
            )
            SpatialIconCircleButton(
                targetId = "${idPrefix}_inc",
                icon = Icons.Rounded.Add,
                contentDescription = "زيادة $label",
                isPrimaryEye = isPrimaryEye,
                eyeViewportSize = eyeViewportSize,
                zPriority = zPriority,
                controller = controller,
                onClick = onIncrement,
                size = 26.dp
            )
        }
    }
}
