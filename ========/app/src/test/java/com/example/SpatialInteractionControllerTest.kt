package com.example

import androidx.compose.ui.geometry.Rect
import com.example.model.HandTrackingState
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import com.example.tracking.RegisteredSpatialTarget
import com.example.tracking.SpatialInteractionController
import com.example.tracking.SpatialTargetAction
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpatialInteractionControllerTest {

    @Test
    fun pinchOnButton_triggersClickOncePerPinch() {
        val controller = SpatialInteractionController()
        var clicks = 0

        controller.registerTarget(
            RegisteredSpatialTarget(
                id = "btn_play",
                zPriority = 10,
                boundsInEyeNorm = Rect(0.4f, 0.4f, 0.6f, 0.6f),
                action = SpatialTargetAction.Click { clicks++ }
            )
        )

        // Hover without pinch
        controller.updateFrame(
            inputMode = SpatialInputMode.HAND_TRACKING,
            handState = HandTrackingState(isHandDetected = true, pointerX = 0.5f, pointerY = 0.5f, isPinching = false),
            dwellDurationMs = 1000L,
            nowMs = 100L
        )
        assertEquals(0, clicks)

        // Start pinch -> triggers click
        controller.updateFrame(
            inputMode = SpatialInputMode.HAND_TRACKING,
            handState = HandTrackingState(isHandDetected = true, pointerX = 0.5f, pointerY = 0.5f, isPinching = true),
            dwellDurationMs = 1000L,
            nowMs = 150L
        )
        assertEquals(1, clicks)

        // Hold pinch -> must not re-fire
        controller.updateFrame(
            inputMode = SpatialInputMode.HAND_TRACKING,
            handState = HandTrackingState(isHandDetected = true, pointerX = 0.5f, pointerY = 0.5f, isPinching = true),
            dwellDurationMs = 1000L,
            nowMs = 200L
        )
        assertEquals(1, clicks)
    }

    @Test
    fun pinchOnDragBar_movesWindowDelta() {
        val controller = SpatialInteractionController()
        var totalDx = 0f
        var totalDy = 0f

        controller.registerTarget(
            RegisteredSpatialTarget(
                id = "drag_workspace",
                zPriority = 10,
                boundsInEyeNorm = Rect(0.2f, 0.2f, 0.4f, 0.3f),
                action = SpatialTargetAction.DragWindow(SpatialAppId.WORKSPACE) { dx, dy ->
                    totalDx += dx
                    totalDy += dy
                }
            )
        )

        controller.updateFrame(
            SpatialInputMode.HAND_TRACKING,
            HandTrackingState(isHandDetected = true, pointerX = 0.3f, pointerY = 0.25f, isPinching = false),
            1000L,
            100L
        )
        controller.updateFrame(
            SpatialInputMode.HAND_TRACKING,
            HandTrackingState(isHandDetected = true, pointerX = 0.3f, pointerY = 0.25f, isPinching = true),
            1000L,
            140L
        )
        controller.updateFrame(
            SpatialInputMode.HAND_TRACKING,
            HandTrackingState(isHandDetected = true, pointerX = 0.45f, pointerY = 0.35f, isPinching = true),
            1000L,
            180L
        )

        assertEquals(0.15f, totalDx, 0.001f)
        assertEquals(0.10f, totalDy, 0.001f)
    }

    @Test
    fun gazeDwellFallback_triggersAfterDwellDuration() {
        val controller = SpatialInteractionController()
        var clicked = false

        controller.registerTarget(
            RegisteredSpatialTarget(
                id = "dock_recenter",
                zPriority = 50,
                boundsInEyeNorm = Rect(0.45f, 0.45f, 0.55f, 0.55f),
                action = SpatialTargetAction.Click { clicked = true }
            )
        )

        controller.updateFrame(SpatialInputMode.GAZE_DWELL, HandTrackingState(), 1000L, 0L)
        controller.updateFrame(SpatialInputMode.GAZE_DWELL, HandTrackingState(), 1000L, 500L)
        assertEquals(0.5f, controller.dwellProgress, 0.01f)
        assertTrue(!clicked)

        controller.updateFrame(SpatialInputMode.GAZE_DWELL, HandTrackingState(), 1000L, 1050L)
        assertTrue(clicked)
    }
}
