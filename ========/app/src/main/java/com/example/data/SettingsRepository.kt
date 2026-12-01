package com.example.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.example.model.CameraLensMode
import com.example.model.SpatialInputMode
import com.example.model.VrSettings
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.vrDataStore: DataStore<Preferences> by preferencesDataStore(name = "visionbox_vr_settings")

class SettingsRepository(private val context: Context) {

    private object Keys {
        val IPD_MM = floatPreferencesKey("ipd_mm")
        val FOV_SCALE = floatPreferencesKey("fov_scale")
        val BARREL_K1 = floatPreferencesKey("barrel_k1")
        val BARREL_K2 = floatPreferencesKey("barrel_k2")
        val CAMERA_LENS = stringPreferencesKey("camera_lens")
        val INPUT_MODE = stringPreferencesKey("input_mode")
        val HAND_FPS_CAP = intPreferencesKey("hand_fps_cap")
        val HAND_SENSITIVITY = floatPreferencesKey("hand_sensitivity")
        val DWELL_MS = longPreferencesKey("dwell_ms")
        val STEREO_DEPTH_DP = floatPreferencesKey("stereo_depth_dp")
        val SHOW_PERF = booleanPreferencesKey("show_perf")
        val SHOW_SKELETON = booleanPreferencesKey("show_skeleton")
    }

    val settingsFlow: Flow<VrSettings> = context.vrDataStore.data.map { prefs ->
        VrSettings(
            ipdMm = prefs[Keys.IPD_MM] ?: 63f,
            fovScale = prefs[Keys.FOV_SCALE] ?: 0.92f,
            barrelDistortionK1 = prefs[Keys.BARREL_K1] ?: 0.18f,
            barrelDistortionK2 = prefs[Keys.BARREL_K2] ?: 0.06f,
            cameraLensMode = prefs[Keys.CAMERA_LENS]?.let {
                runCatching { CameraLensMode.valueOf(it) }.getOrNull()
            } ?: CameraLensMode.STANDARD_1X,
            inputMode = prefs[Keys.INPUT_MODE]?.let {
                runCatching { SpatialInputMode.valueOf(it) }.getOrNull()
            } ?: SpatialInputMode.HAND_TRACKING,
            handTrackingFpsCap = prefs[Keys.HAND_FPS_CAP] ?: 15,
            handSensitivity = prefs[Keys.HAND_SENSITIVITY] ?: 1.0f,
            dwellDurationMs = prefs[Keys.DWELL_MS] ?: 1100L,
            stereoUiDepthDp = prefs[Keys.STEREO_DEPTH_DP] ?: 10f,
            showPerfOverlay = prefs[Keys.SHOW_PERF] ?: true,
            showHandSkeleton = prefs[Keys.SHOW_SKELETON] ?: true
        )
    }

    suspend fun saveSettings(settings: VrSettings) {
        context.vrDataStore.edit { prefs ->
            prefs[Keys.IPD_MM] = settings.ipdMm
            prefs[Keys.FOV_SCALE] = settings.fovScale
            prefs[Keys.BARREL_K1] = settings.barrelDistortionK1
            prefs[Keys.BARREL_K2] = settings.barrelDistortionK2
            prefs[Keys.CAMERA_LENS] = settings.cameraLensMode.name
            prefs[Keys.INPUT_MODE] = settings.inputMode.name
            prefs[Keys.HAND_FPS_CAP] = settings.handTrackingFpsCap
            prefs[Keys.HAND_SENSITIVITY] = settings.handSensitivity
            prefs[Keys.DWELL_MS] = settings.dwellDurationMs
            prefs[Keys.STEREO_DEPTH_DP] = settings.stereoUiDepthDp
            prefs[Keys.SHOW_PERF] = settings.showPerfOverlay
            prefs[Keys.SHOW_SKELETON] = settings.showHandSkeleton
        }
    }
}
