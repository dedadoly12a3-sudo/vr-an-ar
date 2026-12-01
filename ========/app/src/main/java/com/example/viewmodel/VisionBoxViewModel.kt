package com.example.viewmodel

import android.app.Application
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.camera.CameraSelectorHelper
import com.example.camera.LensDiscoveryResult
import com.example.data.SettingsRepository
import com.example.model.CameraLensMode
import com.example.model.DeviceTelemetry
import com.example.model.HandTrackingState
import com.example.model.HeadPoseState
import com.example.model.MediaPlayerState
import com.example.model.PerformanceStats
import com.example.model.SpatialAppId
import com.example.model.SpatialInputMode
import com.example.model.SpatialWindowState
import com.example.model.VrOpticalPreset
import com.example.model.VrSettings
import com.example.model.WorkspaceTab
import com.example.sensors.HeadTracker
import com.example.tracking.HandTrackingAnalyzer
import com.example.tracking.SpatialInteractionController
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.sin

class VisionBoxViewModel(application: Application) : AndroidViewModel(application) {

    private val settingsRepo = SettingsRepository(application)
    val headTracker = HeadTracker(application)
    val handAnalyzer = HandTrackingAnalyzer(application)
    val interactionController = SpatialInteractionController()

    val lensDiscovery: LensDiscoveryResult = CameraSelectorHelper.discoverBackLenses(application)

    private val _settings = MutableStateFlow(VrSettings())
    val settings: StateFlow<VrSettings> = _settings.asStateFlow()

    private val _isVrModeActive = MutableStateFlow(false)
    val isVrModeActive: StateFlow<Boolean> = _isVrModeActive.asStateFlow()

    private val _windows = MutableStateFlow(
        listOf(
            SpatialWindowState(
                id = SpatialAppId.WORKSPACE,
                title = "الفضاء والمتصفح",
                isOpen = true,
                offsetX = -158f,
                offsetY = -14f,
                zOrder = 1,
                depthDp = 10f
            ),
            SpatialWindowState(
                id = SpatialAppId.MEDIA_PLAYER,
                title = "مشغل الوسائط المكاني",
                isOpen = true,
                offsetX = 158f,
                offsetY = -14f,
                zOrder = 2,
                depthDp = 12f
            ),
            SpatialWindowState(
                id = SpatialAppId.CALIBRATION_SETTINGS,
                title = "المعايرة والتحكم",
                isOpen = false,
                offsetX = 0f,
                offsetY = -6f,
                zOrder = 3,
                depthDp = 14f
            )
        )
    )
    val windows: StateFlow<List<SpatialWindowState>> = _windows.asStateFlow()

    private val _activeWorkspaceTab = MutableStateFlow(WorkspaceTab.OVERVIEW)
    val activeWorkspaceTab: StateFlow<WorkspaceTab> = _activeWorkspaceTab.asStateFlow()

    private val _activeBookmarkIndex = MutableStateFlow(0)
    val activeBookmarkIndex: StateFlow<Int> = _activeBookmarkIndex.asStateFlow()

    private val _mediaState = MutableStateFlow(MediaPlayerState())
    val mediaState: StateFlow<MediaPlayerState> = _mediaState.asStateFlow()

    private val _telemetry = MutableStateFlow(
        CameraSelectorHelper.readDeviceTelemetry(
            application,
            lensDiscovery.summary,
            lensDiscovery.hasDistinctUltrawideId
        )
    )
    val telemetry: StateFlow<DeviceTelemetry> = _telemetry.asStateFlow()

    private val _perfStats = MutableStateFlow(PerformanceStats())
    val perfStats: StateFlow<PerformanceStats> = _perfStats.asStateFlow()

    val headPose: StateFlow<HeadPoseState> = headTracker.headPose
    val handState: StateFlow<HandTrackingState> = handAnalyzer.handState

    private var logicalUltrawideDetected = false
    private var mediaTickerJob: Job? = null
    private var audioSynthJob: Job? = null
    private var topZCounter = 5

    init {
        viewModelScope.launch {
            settingsRepo.settingsFlow.collect { loaded ->
                _settings.value = loaded
                syncAnalyzerSettings(loaded)
            }
        }

        // Low-overhead telemetry & FPS aggregator
        viewModelScope.launch {
            while (isActive) {
                delay(2000L)
                val ctx = getApplication<Application>()
                val hasUltra = lensDiscovery.hasDistinctUltrawideId || logicalUltrawideDetected
                _telemetry.value = CameraSelectorHelper.readDeviceTelemetry(
                    ctx,
                    lensDiscovery.summary,
                    hasUltra
                )
                _perfStats.update { current ->
                    current.copy(
                        handAnalyzerFps = handAnalyzer.handState.value.analyzerFps,
                        sensorHz = headTracker.headPose.value.sensorRateHz
                    )
                }
            }
        }
    }

    fun markLogicalUltrawideSupported(supported: Boolean) {
        logicalUltrawideDetected = supported
    }

    fun updateRenderFps(fps: Int) {
        _perfStats.update { it.copy(renderFps = fps) }
    }

    fun enterVrMode() {
        headTracker.start()
        _isVrModeActive.value = true
    }

    fun exitVrMode() {
        _isVrModeActive.value = false
        headTracker.stop()
        stopAudioSynth()
        _mediaState.update { it.copy(isPlaying = false) }
    }

    fun recenterHeadView() {
        headTracker.recenter()
    }

    fun updateSettings(transform: (VrSettings) -> VrSettings) {
        val updated = transform(_settings.value)
        _settings.value = updated
        syncAnalyzerSettings(updated)
        viewModelScope.launch(Dispatchers.IO) {
            settingsRepo.saveSettings(updated)
        }
    }

    fun applyOpticalPreset(preset: VrOpticalPreset) {
        updateSettings {
            it.copy(
                ipdMm = preset.ipdMm,
                fovScale = preset.fovScale,
                barrelDistortionK1 = preset.k1,
                barrelDistortionK2 = preset.k2
            )
        }
    }

    fun toggleInputMode() {
        updateSettings {
            val next = if (it.inputMode == SpatialInputMode.HAND_TRACKING) {
                SpatialInputMode.GAZE_DWELL
            } else {
                SpatialInputMode.HAND_TRACKING
            }
            it.copy(inputMode = next)
        }
    }

    fun toggleCameraLens() {
        updateSettings {
            val next = if (it.cameraLensMode == CameraLensMode.STANDARD_1X) {
                CameraLensMode.ULTRAWIDE_05X
            } else {
                CameraLensMode.STANDARD_1X
            }
            it.copy(cameraLensMode = next)
        }
    }

    fun toggleWindow(appId: SpatialAppId) {
        _windows.update { list ->
            topZCounter++
            list.map { w ->
                if (w.id == appId) {
                    w.copy(isOpen = !w.isOpen, zOrder = topZCounter)
                } else {
                    w
                }
            }
        }
    }

    fun openAndFocusWindow(appId: SpatialAppId) {
        _windows.update { list ->
            topZCounter++
            list.map { w ->
                if (w.id == appId) w.copy(isOpen = true, zOrder = topZCounter) else w
            }
        }
    }

    fun closeWindow(appId: SpatialAppId) {
        _windows.update { list ->
            list.map { w -> if (w.id == appId) w.copy(isOpen = false) else w }
        }
    }

    fun dragWindowBy(appId: SpatialAppId, dxDp: Float, dyDp: Float) {
        _windows.update { list ->
            topZCounter++
            list.map { w ->
                if (w.id == appId) {
                    w.copy(
                        offsetX = (w.offsetX + dxDp).coerceIn(-290f, 290f),
                        offsetY = (w.offsetY + dyDp).coerceIn(-130f, 130f),
                        zOrder = topZCounter
                    )
                } else {
                    w
                }
            }
        }
    }

    fun resetWindowPositions() {
        _windows.update { list ->
            list.map { w ->
                when (w.id) {
                    SpatialAppId.WORKSPACE -> w.copy(offsetX = -158f, offsetY = -14f, isOpen = true)
                    SpatialAppId.MEDIA_PLAYER -> w.copy(offsetX = 158f, offsetY = -14f, isOpen = true)
                    SpatialAppId.CALIBRATION_SETTINGS -> w.copy(offsetX = 0f, offsetY = -6f)
                }
            }
        }
    }

    fun selectWorkspaceTab(tab: WorkspaceTab) {
        _activeWorkspaceTab.value = tab
    }

    fun selectBookmark(index: Int) {
        _activeBookmarkIndex.value = index
    }

    fun togglePlayPause() {
        val nextPlaying = !_mediaState.value.isPlaying
        _mediaState.update { it.copy(isPlaying = nextPlaying) }
        if (nextPlaying) {
            startMediaTicker()
            if (_mediaState.value.audioOutputEnabled) startAudioSynth()
        } else {
            mediaTickerJob?.cancel()
            stopAudioSynth()
        }
    }

    fun nextTrack() {
        _mediaState.update {
            val nextIdx = (it.trackIndex + 1) % it.tracks.size
            it.copy(trackIndex = nextIdx, elapsedSec = 0)
        }
    }

    fun previousTrack() {
        _mediaState.update {
            val prevIdx = if (it.trackIndex - 1 < 0) it.tracks.lastIndex else it.trackIndex - 1
            it.copy(trackIndex = prevIdx, elapsedSec = 0)
        }
    }

    fun adjustVolume(delta: Float) {
        _mediaState.update { it.copy(volume = (it.volume + delta).coerceIn(0f, 1f)) }
    }

    fun adjustSpatialBalance(delta: Float) {
        _mediaState.update { it.copy(spatialBalance = (it.spatialBalance + delta).coerceIn(-1f, 1f)) }
    }

    fun toggleAudioOutput() {
        val next = !_mediaState.value.audioOutputEnabled
        _mediaState.update { it.copy(audioOutputEnabled = next) }
        if (next && _mediaState.value.isPlaying) {
            startAudioSynth()
        } else {
            stopAudioSynth()
        }
    }

    private fun startMediaTicker() {
        mediaTickerJob?.cancel()
        mediaTickerJob = viewModelScope.launch {
            while (isActive) {
                delay(1000L)
                _mediaState.update { state ->
                    if (!state.isPlaying) state
                    else {
                        val nextSec = state.elapsedSec + 1
                        if (nextSec >= state.currentTrack.durationSec) {
                            val nextIdx = (state.trackIndex + 1) % state.tracks.size
                            state.copy(trackIndex = nextIdx, elapsedSec = 0)
                        } else {
                            state.copy(elapsedSec = nextSec)
                        }
                    }
                }
            }
        }
    }

    /**
     * Gentle stereo spatial ambient chord generator so Media Player play/pause & L/R balance
     * provide immediate tactile stereo audio inside VR headphones.
     */
    private fun startAudioSynth() {
        audioSynthJob?.cancel()
        audioSynthJob = viewModelScope.launch(Dispatchers.Default) {
            val sampleRate = 22050
            val bufferSamples = 2048
            val audioTrack = runCatching {
                AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                            .build()
                    )
                    .setBufferSizeInBytes(bufferSamples * 4)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
            }.getOrNull() ?: return@launch

            val pcm = ShortArray(bufferSamples * 2)
            var phase = 0.0
            runCatching {
                audioTrack.play()
                while (isActive && _mediaState.value.isPlaying && _mediaState.value.audioOutputEnabled) {
                    val state = _mediaState.value
                    val baseHz = state.currentTrack.baseFreqHz.toDouble()
                    val vol = state.volume * 0.14f
                    val bal = state.spatialBalance
                    val leftGain = ((1f - bal.coerceAtLeast(0f)) * vol)
                    val rightGain = ((1f + bal.coerceAtMost(0f)) * vol)

                    for (i in 0 until bufferSamples) {
                        val s1 = sin(phase * baseHz)
                        val s2 = 0.55 * sin(phase * baseHz * 1.498) // fifth
                        val s3 = 0.35 * sin(phase * baseHz * 1.25)  // major third
                        val mod = 0.78 + 0.22 * sin(phase * 0.45)
                        val sample = ((s1 + s2 + s3) * 0.5 * mod).coerceIn(-1.0, 1.0)
                        pcm[i * 2] = (sample * leftGain * Short.MAX_VALUE).toInt().toShort()
                        pcm[i * 2 + 1] = (sample * rightGain * Short.MAX_VALUE).toInt().toShort()
                        phase += 1.0 / sampleRate
                    }
                    audioTrack.write(pcm, 0, pcm.size)
                }
            }
            runCatching {
                audioTrack.stop()
                audioTrack.release()
            }
        }
    }

    private fun stopAudioSynth() {
        audioSynthJob?.cancel()
        audioSynthJob = null
    }

    private fun syncAnalyzerSettings(s: VrSettings) {
        handAnalyzer.enabled = s.inputMode == SpatialInputMode.HAND_TRACKING
        handAnalyzer.targetFpsCap = s.handTrackingFpsCap
        handAnalyzer.sensitivity = s.handSensitivity
    }

    override fun onCleared() {
        super.onCleared()
        headTracker.stop()
        handAnalyzer.close()
        stopAudioSynth()
    }
}
