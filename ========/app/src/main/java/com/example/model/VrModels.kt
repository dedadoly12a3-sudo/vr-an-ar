package com.example.model

enum class CameraLensMode(val labelAr: String, val labelEn: String) {
    STANDARD_1X("العدسة القياسية 1.0x", "Standard 1.0x"),
    ULTRAWIDE_05X("العدسة الواسعة 0.5x", "Ultrawide 0.5x")
}

enum class SpatialInputMode(val labelAr: String, val labelEn: String) {
    HAND_TRACKING("تتبع اليد والأصابع (Pinch)", "Hand Tracking (Pinch)"),
    GAZE_DWELL("مؤشر حركة الرأس (Gaze + Dwell)", "Head Gaze + Dwell")
}

enum class VrOpticalPreset(
    val title: String,
    val ipdMm: Float,
    val fovScale: Float,
    val k1: Float,
    val k2: Float
) {
    VR_BOX_CLASSIC("VR Box القياسي", 63f, 0.92f, 0.18f, 0.06f),
    WIDE_IMMERSION("مجال رؤية واسع", 64f, 1.04f, 0.24f, 0.08f),
    FLAT_DEV("بدون تشويه (للاختبار)", 62f, 1.00f, 0.00f, 0.00f)
}

data class VrSettings(
    val ipdMm: Float = 63f,
    val fovScale: Float = 0.92f,
    val barrelDistortionK1: Float = 0.18f,
    val barrelDistortionK2: Float = 0.06f,
    val cameraLensMode: CameraLensMode = CameraLensMode.STANDARD_1X,
    val inputMode: SpatialInputMode = SpatialInputMode.HAND_TRACKING,
    val handTrackingFpsCap: Int = 15,
    val handSensitivity: Float = 1.0f,
    val dwellDurationMs: Long = 1100L,
    val stereoUiDepthDp: Float = 10f,
    val showPerfOverlay: Boolean = true,
    val showHandSkeleton: Boolean = true
)

enum class SpatialAppId {
    WORKSPACE,
    MEDIA_PLAYER,
    CALIBRATION_SETTINGS
}

data class SpatialWindowState(
    val id: SpatialAppId,
    val title: String,
    val isOpen: Boolean = true,
    val offsetX: Float = 0f,
    val offsetY: Float = 0f,
    val zOrder: Int = 0,
    val depthDp: Float = 8f,
    val isDragging: Boolean = false
)

data class HeadPoseState(
    val yawDeg: Float = 0f,
    val pitchDeg: Float = 0f,
    val rollDeg: Float = 0f,
    val isGyroAvailable: Boolean = true,
    val sensorRateHz: Int = 0
)

data class HandLandmarkPoint(
    val x: Float,
    val y: Float,
    val z: Float = 0f
)

data class HandTrackingState(
    val isHandDetected: Boolean = false,
    val pointerX: Float = 0.5f,
    val pointerY: Float = 0.5f,
    val isPinching: Boolean = false,
    val pinchStrength: Float = 0f,
    val confidence: Float = 0f,
    val landmarks: List<HandLandmarkPoint> = emptyList(),
    val engineLabel: String = "Optical CV Hand",
    val analyzerFps: Int = 0,
    val isLowLight: Boolean = false
)

enum class WorkspaceTab(val title: String) {
    OVERVIEW("نظرة عامة"),
    SPATIAL_WEB("متصفح مكاني"),
    TELEMETRY("الأداء والحرارة")
}

data class MediaTrack(
    val title: String,
    val artist: String,
    val durationSec: Int,
    val baseFreqHz: Float
)

data class MediaPlayerState(
    val trackIndex: Int = 0,
    val isPlaying: Boolean = false,
    val elapsedSec: Int = 18,
    val volume: Float = 0.72f,
    val spatialBalance: Float = 0f,
    val audioOutputEnabled: Boolean = true,
    val tracks: List<MediaTrack> = listOf(
        MediaTrack("Aurora Horizon (Spatial Mix)", "VisionOS Soundscapes", 214, 220f),
        MediaTrack("Glass Pavilion Ambient", "Kyoto Binaural Lab", 186, 261.63f),
        MediaTrack("Deep Orbit Drift", "Subtle Synth Collective", 248, 196f)
    )
) {
    val currentTrack: MediaTrack get() = tracks[trackIndex.coerceIn(tracks.indices)]
}

data class DeviceTelemetry(
    val batteryPercent: Int = 100,
    val batteryTempC: Float = 31.5f,
    val thermalStatus: String = "طبيعي",
    val availableLensesSummary: String = "Standard 1.0x",
    val hasUltrawideLens: Boolean = false
)

data class PerformanceStats(
    val renderFps: Int = 60,
    val handAnalyzerFps: Int = 0,
    val sensorHz: Int = 0
)
