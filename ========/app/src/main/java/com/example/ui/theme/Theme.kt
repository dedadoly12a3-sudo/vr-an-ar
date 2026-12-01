package com.example.ui.theme

import android.os.Build
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

private val SpatialDarkColorScheme = darkColorScheme(
    primary = SpatialCyan,
    onPrimary = Color(0xFF002026),
    primaryContainer = Color(0xFF143846),
    onPrimaryContainer = SpatialCyanGlow,
    secondary = SpatialIndigo,
    onSecondary = Color(0xFF091030),
    secondaryContainer = Color(0xFF1E264D),
    onSecondaryContainer = Color(0xFFDDE1FF),
    tertiary = SpatialMint,
    background = SpatialVoid,
    onBackground = SpatialTextPrimary,
    surface = SpatialObsidian,
    onSurface = SpatialTextPrimary,
    surfaceVariant = Color(0xFF17223B),
    onSurfaceVariant = SpatialTextSecondary,
    outline = SpatialGlassBorder,
    error = SpatialRose
)

@Composable
fun VisionBoxTheme(
    dynamicColor: Boolean = false,
    content: @Composable () -> Unit
) {
    val colorScheme = if (dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        dynamicDarkColorScheme(LocalContext.current)
    } else {
        SpatialDarkColorScheme
    }

    MaterialTheme(
        colorScheme = colorScheme,
        typography = Typography,
        content = content
    )
}
