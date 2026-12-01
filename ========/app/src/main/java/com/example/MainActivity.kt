package com.example

import android.content.pm.ActivityInfo
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.ui.setup.SetupAndCalibrationScreen
import com.example.ui.theme.VisionBoxTheme
import com.example.ui.vr.StereoscopicVrScreen
import com.example.viewmodel.VisionBoxViewModel

class MainActivity : ComponentActivity() {

    private val viewModel: VisionBoxViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val isVrMode by viewModel.isVrModeActive.collectAsStateWithLifecycle()

            LaunchedEffect(isVrMode) {
                configureVrWindowState(isVrMode)
            }

            VisionBoxTheme {
                if (isVrMode) {
                    StereoscopicVrScreen(
                        viewModel = viewModel,
                        onExitVr = { viewModel.exitVrMode() }
                    )
                } else {
                    SetupAndCalibrationScreen(
                        viewModel = viewModel,
                        onEnterVrMode = { viewModel.enterVrMode() }
                    )
                }
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (viewModel.isVrModeActive.value) {
            when (keyCode) {
                KeyEvent.KEYCODE_VOLUME_UP -> {
                    // Instant trigger for Gaze + Dwell or VR Box physical button click
                    if (viewModel.interactionController.triggerHardwareClick()) {
                        return true
                    }
                }
                KeyEvent.KEYCODE_VOLUME_DOWN -> {
                    viewModel.recenterHeadView()
                    return true
                }
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onResume() {
        super.onResume()
        if (viewModel.isVrModeActive.value) {
            viewModel.headTracker.start()
        }
    }

    override fun onPause() {
        super.onPause()
        viewModel.headTracker.stop()
    }

    private fun configureVrWindowState(vrActive: Boolean) {
        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE

        if (vrActive) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            insetsController.hide(WindowInsetsCompat.Type.systemBars())
            viewModel.headTracker.displayRotation = display?.rotation ?: android.view.Surface.ROTATION_90
        } else {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            insetsController.show(WindowInsetsCompat.Type.systemBars())
        }
    }
}
