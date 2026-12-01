package com.example.tracking

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.example.model.HandLandmarkPoint
import com.example.model.HandTrackingState
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Dual-engine real-time Hand & Pinch Tracker running on CameraX ImageAnalysis frames.
 * - Uses MediaPipe HandLandmarker (21 3D landmarks, LIVE_STREAM) automatically if `hand_landmarker.task` is bundled in assets.
 * - Otherwise executes a zero-allocation YUV_420_888 Optical CV Hand & Pinch Estimator directly on camera frames.
 * - Enforces configurable FPS throttling (15/20/30 FPS) to keep Camera passthrough & Compose UI at 60+ FPS.
 */
class HandTrackingAnalyzer(private val context: Context) : ImageAnalysis.Analyzer {

    private val _handState = MutableStateFlow(HandTrackingState())
    val handState: StateFlow<HandTrackingState> = _handState.asStateFlow()

    @Volatile var enabled: Boolean = true
    @Volatile var targetFpsCap: Int = 15
    @Volatile var sensitivity: Float = 1.0f

    private var lastProcessedMs = 0L
    private var fpsWindowStartMs = 0L
    private var processedFramesInWindow = 0
    private var measuredFps = 0

    // Smoothed pointer & pinch filter state
    private var smoothX = 0.5f
    private var smoothY = 0.5f
    private var smoothPinch = 0f
    private var currentlyPinching = false
    private var missedFramesCount = 0

    // MediaPipe HandLandmarker (active if assets/hand_landmarker.task exists)
    private var handLandmarker: HandLandmarker? = null
    private var mediaPipeAvailable = false

    // Reusable buffers for Optical CV path (zero per-frame heap churn)
    private val gridW = 80
    private val gridH = 60
    private val skinMask = BooleanArray(gridW * gridH)
    private val colCounts = IntArray(gridW)
    private val rowCounts = IntArray(gridH)

    init {
        initMediaPipeIfBundled()
    }

    private fun initMediaPipeIfBundled() {
        val hasAsset = runCatching {
            context.assets.list("")?.contains("hand_landmarker.task") == true
        }.getOrDefault(false)

        if (!hasAsset) {
            mediaPipeAvailable = false
            return
        }

        runCatching {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath("hand_landmarker.task")
                .setDelegate(Delegate.GPU)
                .build()

            val options = HandLandmarker.HandLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.LIVE_STREAM)
                .setNumHands(1)
                .setMinHandDetectionConfidence(0.5f)
                .setMinHandPresenceConfidence(0.5f)
                .setMinTrackingConfidence(0.5f)
                .setResultListener { result, _ ->
                    onMediaPipeResult(result)
                }
                .setErrorListener { error ->
                    Log.w("HandTracking", "MediaPipe warning: ${error.message}")
                }
                .build()

            handLandmarker = HandLandmarker.createFromOptions(context, options)
            mediaPipeAvailable = true
        }.onFailure {
            mediaPipeAvailable = false
        }
    }

    override fun analyze(image: ImageProxy) {
        if (!enabled) {
            image.close()
            return
        }

        val nowMs = SystemClock.elapsedRealtime()
        val minIntervalMs = (1000L / targetFpsCap.coerceIn(5, 30))
        if (nowMs - lastProcessedMs < minIntervalMs) {
            image.close()
            return
        }
        lastProcessedMs = nowMs
        updateFpsCounter(nowMs)

        try {
            if (mediaPipeAvailable && handLandmarker != null) {
                runMediaPipeFrame(image, nowMs)
            } else {
                runOpticalCvFrame(image)
            }
        } catch (_: Throwable) {
            // Keep analyzer resilient across format/rotation transitions
        } finally {
            image.close()
        }
    }

    private fun runMediaPipeFrame(image: ImageProxy, timestampMs: Long) {
        val landmarker = handLandmarker ?: return
        val bitmap = image.toBitmap()
        val rotation = image.imageInfo.rotationDegrees
        val orientedBitmap = if (rotation != 0) {
            val matrix = Matrix().apply { postRotate(rotation.toFloat()) }
            Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, false)
        } else {
            bitmap
        }
        val mpImage = BitmapImageBuilder(orientedBitmap).build()
        landmarker.detectAsync(mpImage, timestampMs)
    }

    private fun onMediaPipeResult(result: HandLandmarkerResult) {
        val landmarks = result.landmarks().firstOrNull()
        if (landmarks == null || landmarks.size < 21) {
            handleNoHand("MediaPipe 21-Point", isLowLight = false)
            return
        }

        val wrist = landmarks[0]
        val thumbTip = landmarks[4]
        val indexTip = landmarks[8]
        val middleMcp = landmarks[9]

        val palmScale = hypot(
            (middleMcp.x() - wrist.x()).toDouble(),
            (middleMcp.y() - wrist.y()).toDouble()
        ).toFloat().coerceAtLeast(0.06f)

        val pinchDist = hypot(
            (thumbTip.x() - indexTip.x()).toDouble(),
            (thumbTip.y() - indexTip.y()).toDouble()
        ).toFloat()

        val pinchRatio = (pinchDist / palmScale)
        val rawPinchStrength = (1f - ((pinchRatio - 0.18f) / 0.45f)).coerceIn(0f, 1f)

        // Midpoint between thumb tip and index tip feels most natural when pinching
        val targetX = ((thumbTip.x() + indexTip.x()) * 0.5f).coerceIn(0.04f, 0.96f)
        val targetY = ((thumbTip.y() + indexTip.y()) * 0.5f).coerceIn(0.04f, 0.96f)

        val points = landmarks.map { HandLandmarkPoint(it.x(), it.y(), it.z()) }
        updateFilteredHandState(
            rawX = targetX,
            rawY = targetY,
            rawPinchStrength = rawPinchStrength,
            confidence = 0.94f,
            landmarks = points,
            engineLabel = "MediaPipe 21-Point",
            isLowLight = false
        )
    }

    private fun runOpticalCvFrame(image: ImageProxy) {
        val planes = image.planes
        if (planes.size < 3) return

        val width = image.width
        val height = image.height
        val yPlane = planes[0]
        val uPlane = planes[1]
        val vPlane = planes[2]

        val yBuf = yPlane.buffer
        val uBuf = uPlane.buffer
        val vBuf = vPlane.buffer

        val yRowStride = yPlane.rowStride
        val yPixStride = yPlane.pixelStride
        val uvRowStride = uPlane.rowStride
        val uvPixStride = uPlane.pixelStride

        colCounts.fill(0)
        rowCounts.fill(0)
        skinMask.fill(false)

        var totalLuma = 0L
        var sampledPixels = 0
        var skinPixelCount = 0

        // Sensitivity adjusts Cb/Cr skin tolerance cleanly
        val tol = ((sensitivity - 1.0f) * 14f).toInt()
        val cbMin = (77 - tol).coerceIn(60, 95)
        val cbMax = (128 + tol).coerceIn(115, 148)
        val crMin = (133 - tol).coerceIn(118, 145)
        val crMax = (175 + tol).coerceIn(160, 195)

        for (gy in 0 until gridH) {
            val py = (gy * height) / gridH
            val uvY = py / 2
            for (gx in 0 until gridW) {
                val px = (gx * width) / gridW
                val uvX = px / 2

                val yIdx = py * yRowStride + px * yPixStride
                val uvIdx = uvY * uvRowStride + uvX * uvPixStride

                val yVal = safeByte(yBuf, yIdx)
                val cbVal = safeByte(uBuf, uvIdx)
                val crVal = safeByte(vBuf, uvIdx)

                totalLuma += yVal
                sampledPixels++

                val isSkin = yVal > 42 && cbVal in cbMin..cbMax && crVal in crMin..crMax
                if (isSkin) {
                    skinMask[gy * gridW + gx] = true
                    colCounts[gx]++
                    rowCounts[gy]++
                    skinPixelCount++
                }
            }
        }

        val avgLuma = if (sampledPixels > 0) (totalLuma / sampledPixels).toInt() else 128
        val isLowLight = avgLuma < 48

        // Reject noisy background / empty frame
        val minHandCells = (gridW * gridH * 0.015f).toInt()
        if (skinPixelCount < minHandCells) {
            handleNoHand("Optical CV Hand", isLowLight)
            return
        }

        // Compute weighted bounding box around dense skin region
        var minX = gridW; var maxX = 0
        var minY = gridH; var maxY = 0
        var sumX = 0f; var sumY = 0f
        var validCount = 0

        for (gy in 0 until gridH) {
            for (gx in 0 until gridW) {
                if (!skinMask[gy * gridW + gx]) continue
                // Require at least 1 neighbor so isolated noise specks are ignored
                val hasNeighbor =
                    (gx > 0 && skinMask[gy * gridW + (gx - 1)]) ||
                        (gx < gridW - 1 && skinMask[gy * gridW + (gx + 1)]) ||
                        (gy > 0 && skinMask[(gy - 1) * gridW + gx])
                if (hasNeighbor) {
                    if (gx < minX) minX = gx
                    if (gx > maxX) maxX = gx
                    if (gy < minY) minY = gy
                    if (gy > maxY) maxY = gy
                    sumX += gx
                    sumY += gy
                    validCount++
                }
            }
        }

        if (validCount < minHandCells) {
            handleNoHand("Optical CV Hand", isLowLight)
            return
        }

        val boxW = (maxX - minX).coerceAtLeast(4)
        val boxH = (maxY - minY).coerceAtLeast(4)

        // Upper-third fingertip cluster vs palm center
        val upperLimitY = minY + (boxH * 0.38f).toInt().coerceAtLeast(2)
        var tipSumX = 0f
        var tipSumY = 0f
        var tipCount = 0
        var tipMinX = gridW
        var tipMaxX = 0

        for (gy in minY..upperLimitY.coerceAtMost(gridH - 1)) {
            for (gx in minX..maxX) {
                if (skinMask[gy * gridW + gx]) {
                    tipSumX += gx
                    tipSumY += gy
                    tipCount++
                    if (gx < tipMinX) tipMinX = gx
                    if (gx > tipMaxX) tipMaxX = gx
                }
            }
        }

        val pointerNormX = if (tipCount > 0) (tipSumX / tipCount) / gridW else (sumX / validCount) / gridW
        val pointerNormY = if (tipCount > 0) (tipSumY / tipCount) / gridH else (sumY / validCount) / gridH

        // Pinch heuristic: when thumb & index pinch together, upper-tip spread narrows relative to palm width
        val tipSpreadRatio = if (tipCount > 2) {
            ((tipMaxX - tipMinX).toFloat() / boxW.toFloat()).coerceIn(0f, 1.2f)
        } else {
            0.5f
        }
        val rawPinch = (1f - ((tipSpreadRatio - 0.22f) / 0.45f)).coerceIn(0f, 1f)

        val palmCx = (sumX / validCount) / gridW
        val palmCy = (sumY / validCount) / gridH
        val syntheticLandmarks = buildArticulatedPreviewLandmarks(
            wristX = palmCx,
            wristY = (maxY.toFloat() / gridH).coerceIn(0.1f, 0.98f),
            palmX = palmCx,
            palmY = palmCy,
            tipX = pointerNormX,
            tipY = pointerNormY,
            pinchStrength = rawPinch
        )

        val confidence = (validCount.toFloat() / (gridW * gridH * 0.16f)).coerceIn(0.35f, 0.92f)

        updateFilteredHandState(
            rawX = pointerNormX.coerceIn(0.05f, 0.95f),
            rawY = pointerNormY.coerceIn(0.05f, 0.95f),
            rawPinchStrength = rawPinch,
            confidence = confidence,
            landmarks = syntheticLandmarks,
            engineLabel = "Optical CV Hand",
            isLowLight = isLowLight
        )
    }

    private fun buildArticulatedPreviewLandmarks(
        wristX: Float,
        wristY: Float,
        palmX: Float,
        palmY: Float,
        tipX: Float,
        tipY: Float,
        pinchStrength: Float
    ): List<HandLandmarkPoint> {
        val thumbSpread = (1f - pinchStrength) * 0.075f + 0.012f
        val wrist = HandLandmarkPoint(wristX, wristY)
        val mcp = HandLandmarkPoint(palmX, palmY)
        val thumbTip = HandLandmarkPoint((tipX - thumbSpread).coerceIn(0f, 1f), (tipY + 0.03f).coerceIn(0f, 1f))
        val indexTip = HandLandmarkPoint((tipX + thumbSpread * 0.4f).coerceIn(0f, 1f), tipY)
        val middleTip = HandLandmarkPoint((palmX + 0.045f).coerceIn(0f, 1f), (tipY + 0.02f).coerceIn(0f, 1f))
        val ringTip = HandLandmarkPoint((palmX + 0.085f).coerceIn(0f, 1f), (tipY + 0.055f).coerceIn(0f, 1f))
        val pinkyTip = HandLandmarkPoint((palmX + 0.12f).coerceIn(0f, 1f), (tipY + 0.095f).coerceIn(0f, 1f))
        return listOf(wrist, mcp, thumbTip, indexTip, middleTip, ringTip, pinkyTip)
    }

    private fun updateFilteredHandState(
        rawX: Float,
        rawY: Float,
        rawPinchStrength: Float,
        confidence: Float,
        landmarks: List<HandLandmarkPoint>,
        engineLabel: String,
        isLowLight: Boolean
    ) {
        missedFramesCount = 0

        // Adaptive exponential filter: fast on large moves, silky smooth on micro-tremor
        val dist = hypot((rawX - smoothX).toDouble(), (rawY - smoothY).toDouble()).toFloat()
        val alpha = if (dist > 0.08f) 0.55f else 0.28f
        smoothX += (rawX - smoothX) * alpha
        smoothY += (rawY - smoothY) * alpha
        smoothPinch += (rawPinchStrength - smoothPinch) * 0.42f

        // Hysteresis prevents rapid pinch flicker
        currentlyPinching = if (currentlyPinching) {
            smoothPinch >= 0.50f
        } else {
            smoothPinch >= 0.68f
        }

        _handState.value = HandTrackingState(
            isHandDetected = true,
            pointerX = smoothX,
            pointerY = smoothY,
            isPinching = currentlyPinching,
            pinchStrength = smoothPinch,
            confidence = confidence,
            landmarks = landmarks,
            engineLabel = engineLabel,
            analyzerFps = measuredFps,
            isLowLight = isLowLight
        )
    }

    private fun handleNoHand(engineLabel: String, isLowLight: Boolean) {
        missedFramesCount++
        if (missedFramesCount >= 4) {
            currentlyPinching = false
            smoothPinch *= 0.6f
            _handState.value = _handState.value.copy(
                isHandDetected = false,
                isPinching = false,
                pinchStrength = smoothPinch,
                landmarks = emptyList(),
                engineLabel = engineLabel,
                analyzerFps = measuredFps,
                isLowLight = isLowLight
            )
        } else {
            _handState.value = _handState.value.copy(
                analyzerFps = measuredFps,
                isLowLight = isLowLight
            )
        }
    }

    private fun safeByte(buffer: ByteBuffer, index: Int): Int {
        if (index < 0 || index >= buffer.limit()) return 0
        return buffer.get(index).toInt() and 0xFF
    }

    private fun updateFpsCounter(nowMs: Long) {
        if (fpsWindowStartMs == 0L) fpsWindowStartMs = nowMs
        processedFramesInWindow++
        val elapsed = nowMs - fpsWindowStartMs
        if (elapsed >= 1000L) {
            measuredFps = ((processedFramesInWindow * 1000L) / elapsed).toInt()
            processedFramesInWindow = 0
            fpsWindowStartMs = nowMs
        }
    }

    fun close() {
        runCatching { handLandmarker?.close() }
        handLandmarker = null
    }
}
