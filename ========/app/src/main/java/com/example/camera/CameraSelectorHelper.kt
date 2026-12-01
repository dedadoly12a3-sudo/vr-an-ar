package com.example.camera

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import com.example.model.CameraLensMode
import com.example.model.DeviceTelemetry
import kotlin.math.atan

data class LensDiscoveryResult(
    val hasDistinctUltrawideId: Boolean,
    val ultrawideCameraId: String?,
    val standardCameraId: String?,
    val summary: String
)

object CameraSelectorHelper {

    fun discoverBackLenses(context: Context): LensDiscoveryResult {
        val manager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            ?: return LensDiscoveryResult(false, null, null, "Standard 1.0x")

        data class CamSpec(val id: String, val hfovDeg: Float, val minFocal: Float)
        val backSpecs = mutableListOf<CamSpec>()

        runCatching {
            for (camId in manager.cameraIdList) {
                val chars = manager.getCameraCharacteristics(camId)
                val facing = chars.get(CameraCharacteristics.LENS_FACING)
                if (facing != CameraCharacteristics.LENS_FACING_BACK) continue

                val focals = chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)
                val sensorSize = chars.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)
                val minFocal = focals?.minOrNull() ?: 4.0f
                val hfov = if (sensorSize != null && minFocal > 0f) {
                    Math.toDegrees(2.0 * atan((sensorSize.width / 2.0) / minFocal)).toFloat()
                } else {
                    65f
                }
                backSpecs.add(CamSpec(camId, hfov, minFocal))
            }
        }

        if (backSpecs.isEmpty()) {
            return LensDiscoveryResult(false, null, null, "Standard 1.0x")
        }

        val sortedByFov = backSpecs.sortedByDescending { it.hfovDeg }
        val widest = sortedByFov.first()
        val standard = backSpecs.minByOrNull { kotlin.math.abs(it.hfovDeg - 68f) } ?: backSpecs.first()

        val distinctUltrawide = backSpecs.size > 1 && widest.id != standard.id && widest.hfovDeg >= 88f
        val summary = if (distinctUltrawide) {
            "1.0x + 0.5x (${widest.hfovDeg.toInt()}°)"
        } else {
            "1.0x (${standard.hfovDeg.toInt()}°) / ZoomRange"
        }

        return LensDiscoveryResult(
            hasDistinctUltrawideId = distinctUltrawide,
            ultrawideCameraId = if (distinctUltrawide) widest.id else null,
            standardCameraId = standard.id,
            summary = summary
        )
    }

    @OptIn(ExperimentalCamera2Interop::class)
    fun buildCameraSelector(
        lensMode: CameraLensMode,
        discovery: LensDiscoveryResult
    ): CameraSelector {
        val targetId = when (lensMode) {
            CameraLensMode.ULTRAWIDE_05X -> discovery.ultrawideCameraId
            CameraLensMode.STANDARD_1X -> discovery.standardCameraId
        }

        if (targetId == null) {
            return CameraSelector.DEFAULT_BACK_CAMERA
        }

        return CameraSelector.Builder()
            .requireLensFacing(CameraSelector.LENS_FACING_BACK)
            .addCameraFilter { cameraInfos: List<CameraInfo> ->
                val matched = cameraInfos.filter { info ->
                    runCatching {
                        Camera2CameraInfo.from(info).cameraId == targetId
                    }.getOrDefault(false)
                }
                matched.ifEmpty { cameraInfos.take(1) }
            }
            .build()
    }

    /**
     * On devices where Ultrawide (0.5x) is unified inside a logical back camera,
     * applying CameraX's minZoomRatio (e.g. 0.5f or 0.6f) switches directly to the ultrawide sensor.
     */
    fun applyLogicalZoomForLens(camera: Camera, lensMode: CameraLensMode, discovery: LensDiscoveryResult) {
        val zoomState = camera.cameraInfo.zoomState.value ?: return
        val targetZoom = when (lensMode) {
            CameraLensMode.ULTRAWIDE_05X -> {
                if (discovery.hasDistinctUltrawideId) 1.0f else zoomState.minZoomRatio.coerceAtLeast(0.5f)
            }
            CameraLensMode.STANDARD_1X -> 1.0f.coerceIn(zoomState.minZoomRatio, zoomState.maxZoomRatio)
        }
        camera.cameraControl.setZoomRatio(targetZoom)
    }

    fun supportsLogicalUltrawide(camera: Camera?): Boolean {
        val minZoom = camera?.cameraInfo?.zoomState?.value?.minZoomRatio ?: 1.0f
        return minZoom < 0.85f
    }

    fun readDeviceTelemetry(context: Context, lensSummary: String, hasUltrawide: Boolean): DeviceTelemetry {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) ?: 100
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100)?.coerceAtLeast(1) ?: 100
        val pct = ((level * 100f) / scale).toInt().coerceIn(0, 100)
        val tempTenths = batteryIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 310) ?: 310
        val tempC = tempTenths / 10f

        val thermalLabel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            when (pm?.currentThermalStatus) {
                PowerManager.THERMAL_STATUS_NONE -> "بارد / مثالي"
                PowerManager.THERMAL_STATUS_LIGHT -> "دافئ خفيف"
                PowerManager.THERMAL_STATUS_MODERATE -> "متوسط (مراقب)"
                PowerManager.THERMAL_STATUS_SEVERE,
                PowerManager.THERMAL_STATUS_CRITICAL -> "حرارة مرتفعة"
                else -> "طبيعي"
            }
        } else {
            if (tempC > 41f) "دافئ" else "طبيعي"
        }

        return DeviceTelemetry(
            batteryPercent = pct,
            batteryTempC = tempC,
            thermalStatus = thermalLabel,
            availableLensesSummary = lensSummary,
            hasUltrawideLens = hasUltrawide
        )
    }
}
