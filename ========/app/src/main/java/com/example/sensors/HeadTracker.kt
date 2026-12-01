package com.example.sensors

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.view.Surface
import com.example.model.HeadPoseState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2

/**
 * 3DoF Head Tracking engine using Game Rotation Vector (drift-free without magnetometer spikes)
 * with fallback to Rotation Vector or raw Gyroscope integration.
 */
class HeadTracker(context: Context) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private val rotationSensor: Sensor? =
        sensorManager?.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
            ?: sensorManager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    private val gyroSensor: Sensor? = if (rotationSensor == null) {
        sensorManager?.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    } else null

    private val _headPose = MutableStateFlow(
        HeadPoseState(isGyroAvailable = rotationSensor != null || gyroSensor != null)
    )
    val headPose: StateFlow<HeadPoseState> = _headPose.asStateFlow()

    private val currentMatrix = FloatArray(9)
    private val remappedMatrix = FloatArray(9)
    private val referenceMatrix = FloatArray(9).apply {
        this[0] = 1f; this[4] = 1f; this[8] = 1f
    }
    private val relativeMatrix = FloatArray(9)
    private var hasReference = false
    private var needsRecenter = true

    private var smoothYaw = 0f
    private var smoothPitch = 0f
    private var smoothRoll = 0f

    // Fallback gyroscope integration state
    private var lastGyroTimestampNs = 0L
    private var gyroYawRad = 0f
    private var gyroPitchRad = 0f
    private var gyroRollRad = 0f

    // Sensor rate metering
    private var rateWindowStartNs = 0L
    private var rateSampleCount = 0
    private var measuredHz = 0

    var displayRotation: Int = Surface.ROTATION_90

    fun start() {
        val sm = sensorManager ?: return
        hasReference = false
        needsRecenter = true
        lastGyroTimestampNs = 0L
        rateWindowStartNs = 0L
        rateSampleCount = 0

        if (rotationSensor != null) {
            sm.registerListener(this, rotationSensor, SensorManager.SENSOR_DELAY_GAME)
        } else if (gyroSensor != null) {
            sm.registerListener(this, gyroSensor, SensorManager.SENSOR_DELAY_GAME)
        }
    }

    fun stop() {
        sensorManager?.unregisterListener(this)
    }

    fun recenter() {
        needsRecenter = true
        gyroYawRad = 0f
        gyroPitchRad = 0f
        gyroRollRad = 0f
    }

    override fun onSensorChanged(event: SensorEvent) {
        updateRateMeter(event.timestamp)

        when (event.sensor.type) {
            Sensor.TYPE_GAME_ROTATION_VECTOR,
            Sensor.TYPE_ROTATION_VECTOR -> handleRotationVector(event.values)
            Sensor.TYPE_GYROSCOPE -> handleGyroscope(event.values, event.timestamp)
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun handleRotationVector(values: FloatArray) {
        SensorManager.getRotationMatrixFromVector(currentMatrix, values)

        when (displayRotation) {
            Surface.ROTATION_90 -> SensorManager.remapCoordinateSystem(
                currentMatrix,
                SensorManager.AXIS_Y,
                SensorManager.AXIS_MINUS_X,
                remappedMatrix
            )
            Surface.ROTATION_270 -> SensorManager.remapCoordinateSystem(
                currentMatrix,
                SensorManager.AXIS_MINUS_Y,
                SensorManager.AXIS_X,
                remappedMatrix
            )
            else -> System.arraycopy(currentMatrix, 0, remappedMatrix, 0, 9)
        }

        if (!hasReference || needsRecenter) {
            System.arraycopy(remappedMatrix, 0, referenceMatrix, 0, 9)
            hasReference = true
            needsRecenter = false
            smoothYaw = 0f
            smoothPitch = 0f
            smoothRoll = 0f
        }

        // Compute R_rel = R_ref^T * R_curr
        for (row in 0 until 3) {
            for (col in 0 until 3) {
                relativeMatrix[row * 3 + col] =
                    referenceMatrix[0 * 3 + row] * remappedMatrix[0 * 3 + col] +
                        referenceMatrix[1 * 3 + row] * remappedMatrix[1 * 3 + col] +
                        referenceMatrix[2 * 3 + row] * remappedMatrix[2 * 3 + col]
            }
        }

        val yawRad = atan2(relativeMatrix[1].toDouble(), relativeMatrix[0].toDouble()).toFloat()
        val pitchRad = asin((-relativeMatrix[6].coerceIn(-1f, 1f)).toDouble()).toFloat()
        val rollRad = atan2(relativeMatrix[7].toDouble(), relativeMatrix[8].toDouble()).toFloat()

        val rawYawDeg = Math.toDegrees(yawRad.toDouble()).toFloat()
        val rawPitchDeg = Math.toDegrees(pitchRad.toDouble()).toFloat()
        val rawRollDeg = Math.toDegrees(rollRad.toDouble()).toFloat()

        emitSmoothedPose(rawYawDeg, rawPitchDeg, rawRollDeg)
    }

    private fun handleGyroscope(values: FloatArray, timestampNs: Long) {
        if (lastGyroTimestampNs != 0L) {
            val dt = (timestampNs - lastGyroTimestampNs) * 1e-9f
            if (dt in 0.0001f..0.2f) {
                gyroPitchRad += values[0] * dt
                gyroYawRad += values[1] * dt
                gyroRollRad += values[2] * dt
            }
        }
        lastGyroTimestampNs = timestampNs
        emitSmoothedPose(
            Math.toDegrees(gyroYawRad.toDouble()).toFloat(),
            Math.toDegrees(gyroPitchRad.toDouble()).toFloat(),
            Math.toDegrees(gyroRollRad.toDouble()).toFloat()
        )
    }

    private fun emitSmoothedPose(rawYaw: Float, rawPitch: Float, rawRoll: Float) {
        val alpha = 0.28f
        val nextYaw = smoothYaw + (rawYaw - smoothYaw) * alpha
        val nextPitch = smoothPitch + (rawPitch - smoothPitch) * alpha
        val nextRoll = smoothRoll + (rawRoll - smoothRoll) * alpha

        if (abs(nextYaw - smoothYaw) > 0.03f) smoothYaw = nextYaw
        if (abs(nextPitch - smoothPitch) > 0.03f) smoothPitch = nextPitch
        if (abs(nextRoll - smoothRoll) > 0.04f) smoothRoll = nextRoll

        _headPose.value = HeadPoseState(
            yawDeg = smoothYaw.coerceIn(-75f, 75f),
            pitchDeg = smoothPitch.coerceIn(-55f, 55f),
            rollDeg = smoothRoll.coerceIn(-35f, 35f),
            isGyroAvailable = true,
            sensorRateHz = measuredHz
        )
    }

    private fun updateRateMeter(nowNs: Long) {
        if (rateWindowStartNs == 0L) {
            rateWindowStartNs = nowNs
        }
        rateSampleCount++
        val elapsedNs = nowNs - rateWindowStartNs
        if (elapsedNs >= 1_000_000_000L) {
            measuredHz = ((rateSampleCount * 1_000_000_000L) / elapsedNs).toInt()
            rateSampleCount = 0
            rateWindowStartNs = nowNs
        }
    }
}
