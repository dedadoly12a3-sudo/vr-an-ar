package com.example.gl

import android.content.Context
import android.opengl.GLSurfaceView
import android.view.Surface
import com.example.model.VrSettings

class VrPassthroughGlView(
    context: Context,
    onCameraSurfaceReady: (Surface) -> Unit,
    onFpsUpdated: (Int) -> Unit
) : GLSurfaceView(context) {

    private val renderer: VrPassthroughRenderer

    init {
        setEGLContextClientVersion(2)
        preserveEGLContextOnPause = true
        renderer = VrPassthroughRenderer(
            onSurfaceReady = onCameraSurfaceReady,
            onFpsUpdated = onFpsUpdated
        )
        setRenderer(renderer)
        renderMode = RENDERMODE_CONTINUOUSLY
    }

    fun updateOptics(settings: VrSettings) {
        // Convert IPD in mm (56..74, center 63) into normalized per-eye convergence shift
        renderer.ipdNormalizedShift = ((settings.ipdMm - 63f) * 0.0045f) + 0.014f
        renderer.fovScale = settings.fovScale
        renderer.k1 = settings.barrelDistortionK1
        renderer.k2 = settings.barrelDistortionK2
    }

    fun releaseResources() {
        queueEvent {
            renderer.release()
        }
    }
}
