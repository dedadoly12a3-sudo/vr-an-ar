package com.example.tracking

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import com.example.model.HandTrackingState
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import java.util.concurrent.ConcurrentHashMap

sealed interface SpatialTargetAction {
    data class Click(val onClick: () -> Unit) : SpatialTargetAction
    data class DragWindow(val windowId: SpatialAppId, val onDrag: (dxNorm: Float, dyNorm: Float) -> Unit) : SpatialTargetAction
}

data class RegisteredSpatialTarget(
    val id: String,
    val zPriority: Int,
    val boundsInEyeNorm: Rect,
    val action: SpatialTargetAction
)

/**
 * Coordinates contactless spatial interaction for BOTH:
 * 1. Hand Tracking (Pinch to Click & Pinch-Hold to Drag floating windows)
 * 2. Gaze + Dwell Fallback (Center Reticle + Dwell Ring timer + Volume key instant trigger)
 */
@Stable
class SpatialInteractionController {

    private val targets = ConcurrentHashMap<String, RegisteredSpatialTarget>()

    var cursorNormX by mutableFloatStateOf(0.5f)
        private set
    var cursorNormY by mutableFloatStateOf(0.5f)
        private set
    var hoveredTargetId by mutableStateOf<String?>(null)
        private set
    var dwellProgress by mutableFloatStateOf(0f)
        private set
    var isPinchActive by mutableStateOf(false)
        private set
    var isDraggingWindowId by mutableStateOf<SpatialAppId?>(null)
        private set

    private var wasPinching = false
    private var prevCursorX = 0.5f
    private var prevCursorY = 0.5f
    private var activeDragTarget: RegisteredSpatialTarget? = null

    private var dwellTargetId: String? = null
    private var dwellStartMs = 0L
    private var dwellTriggeredForCurrentHover = false

    fun registerTarget(target: RegisteredSpatialTarget) {
        targets[target.id] = target
    }

    fun unregisterTarget(id: String) {
        targets.remove(id)
    }

    fun clearAll() {
        targets.clear()
        hoveredTargetId = null
        activeDragTarget = null
        isDraggingWindowId = null
    }

    fun updateFrame(
        inputMode: SpatialInputMode,
        handState: HandTrackingState,
        dwellDurationMs: Long,
        nowMs: Long
    ) {
        when (inputMode) {
            SpatialInputMode.HAND_TRACKING -> {
                if (handState.isHandDetected) {
                    cursorNormX = handState.pointerX
                    cursorNormY = handState.pointerY
                }
                isPinchActive = handState.isHandDetected && handState.isPinching
                dwellProgress = 0f
                dwellTargetId = null

                val hovered = findTopTargetAt(cursorNormX, cursorNormY)
                hoveredTargetId = hovered?.id

                // Handle Pinch-Drag continuation
                val currentDrag = activeDragTarget
                if (isPinchActive && currentDrag != null && currentDrag.action is SpatialTargetAction.DragWindow) {
                    val dx = cursorNormX - prevCursorX
                    val dy = cursorNormY - prevCursorY
                    currentDrag.action.onDrag(dx, dy)
                    isDraggingWindowId = currentDrag.action.windowId
                } else if (isPinchActive && !wasPinching && hovered != null) {
                    // Pinch Just Pressed
                    when (val action = hovered.action) {
                        is SpatialTargetAction.Click -> action.onClick()
                        is SpatialTargetAction.DragWindow -> {
                            activeDragTarget = hovered
                            isDraggingWindowId = action.windowId
                        }
                    }
                } else if (!isPinchActive) {
                    activeDragTarget = null
                    isDraggingWindowId = null
                }

                wasPinching = isPinchActive
                prevCursorX = cursorNormX
                prevCursorY = cursorNormY
            }

            SpatialInputMode.GAZE_DWELL -> {
                cursorNormX = 0.5f
                cursorNormY = 0.5f
                isPinchActive = false
                wasPinching = false
                activeDragTarget = null
                isDraggingWindowId = null

                val hovered = findTopTargetAt(0.5f, 0.5f)
                hoveredTargetId = hovered?.id

                if (hovered != null && hovered.action is SpatialTargetAction.Click) {
                    if (dwellTargetId != hovered.id) {
                        dwellTargetId = hovered.id
                        dwellStartMs = nowMs
                        dwellTriggeredForCurrentHover = false
                        dwellProgress = 0f
                    } else if (!dwellTriggeredForCurrentHover) {
                        val elapsed = (nowMs - dwellStartMs).coerceAtLeast(0L)
                        val progress = (elapsed.toFloat() / dwellDurationMs.coerceAtLeast(400L)).coerceIn(0f, 1f)
                        dwellProgress = progress
                        if (progress >= 1f) {
                            dwellTriggeredForCurrentHover = true
                            dwellProgress = 0f
                            hovered.action.onClick()
                        }
                    }
                } else {
                    dwellTargetId = null
                    dwellProgress = 0f
                    dwellTriggeredForCurrentHover = false
                }
            }
        }
    }

    /**
     * Hardware button (e.g. Volume Up/Down on VR Box / Bluetooth remote) instant trigger
     * for Gaze mode or quick testing.
     */
    fun triggerHardwareClick(): Boolean {
        val target = findTopTargetAt(cursorNormX, cursorNormY) ?: return false
        return if (target.action is SpatialTargetAction.Click) {
            target.action.onClick()
            dwellProgress = 0f
            dwellTriggeredForCurrentHover = true
            true
        } else {
            false
        }
    }

    private fun findTopTargetAt(normX: Float, normY: Float): RegisteredSpatialTarget? {
        val pt = Offset(normX, normY)
        return targets.values
            .filter { it.boundsInEyeNorm.contains(pt) }
            .maxByOrNull { it.zPriority }
    }
}
