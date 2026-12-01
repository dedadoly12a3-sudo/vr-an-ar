package com.example.ui.setup

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CenterFocusStrong
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.RemoveRedEye
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.R
import com.example.model.CameraLensMode
import com.example.model.SpatialInputMode
import com.example.model.VrOpticalPreset
import com.example.ui.theme.SpatialCyan
import com.example.ui.theme.SpatialCyanGlow
import com.example.ui.theme.SpatialIndigo
import com.example.ui.theme.SpatialMint
import com.example.ui.theme.SpatialObsidian
import com.example.ui.theme.SpatialTextPrimary
import com.example.ui.theme.SpatialTextSecondary
import com.example.ui.theme.SpatialVoid
import com.example.viewmodel.VisionBoxViewModel

@Composable
fun SetupAndCalibrationScreen(
    viewModel: VisionBoxViewModel,
    onEnterVrMode: () -> Unit
) {
    val context = LocalContext.current
    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val telemetry by viewModel.telemetry.collectAsStateWithLifecycle()
    val headPose by viewModel.headPose.collectAsStateWithLifecycle()

    val backdropBrush = Brush.radialGradient(
        colors = listOf(
            Color(0xFF142449),
            SpatialObsidian,
            SpatialVoid
        )
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(backdropBrush)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 640.dp)
                .align(Alignment.Center)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Hero Header
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = Color(0xAA111B33),
                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.img_app_icon),
                        contentDescription = "شعار VisionBox MR",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(16.dp))
                    )
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(id = R.string.app_name),
                            style = MaterialTheme.typography.headlineSmall,
                            color = SpatialTextPrimary
                        )
                        Text(
                            text = "واقع مختلط لنظارة VR Box بأسلوب VisionOS",
                            style = MaterialTheme.typography.bodyMedium,
                            color = SpatialTextSecondary
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            HardwareBadge(
                                text = if (headPose.isGyroAvailable) "3DoF Gyro جاهز" else "لا يوجد Gyro",
                                active = headPose.isGyroAvailable
                            )
                            HardwareBadge(
                                text = telemetry.availableLensesSummary,
                                active = true
                            )
                        }
                    }
                }
            }

            // Camera Permission Banner (if not yet granted)
            if (!hasCameraPermission) {
                Surface(
                    shape = RoundedCornerShape(22.dp),
                    color = Color(0xFF1F2848),
                    border = BorderStroke(1.dp, SpatialCyan.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Rounded.CameraAlt,
                                contentDescription = null,
                                tint = SpatialCyanGlow
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = stringResource(id = R.string.camera_permission_title),
                                style = MaterialTheme.typography.titleMedium,
                                color = SpatialTextPrimary
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = stringResource(id = R.string.camera_permission_desc),
                            style = MaterialTheme.typography.bodyMedium,
                            color = SpatialTextSecondary
                        )
                        Spacer(Modifier.height(12.dp))
                        Button(
                            onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                            colors = ButtonDefaults.buttonColors(containerColor = SpatialCyan),
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .testTag("grant_camera_button")
                        ) {
                            Text(
                                text = stringResource(id = R.string.grant_camera_permission),
                                color = Color(0xFF021A20),
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            // Optical Calibration Card
            SetupGlassSection(
                title = "معايرة عدسات VR Box والأبعاد",
                icon = Icons.Rounded.Visibility
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    VrOpticalPreset.entries.forEach { preset ->
                        val isMatch = kotlin.math.abs(settings.ipdMm - preset.ipdMm) < 0.5f &&
                            kotlin.math.abs(settings.barrelDistortionK1 - preset.k1) < 0.02f
                        FilterChip(
                            selected = isMatch,
                            onClick = { viewModel.applyOpticalPreset(preset) },
                            label = {
                                Text(
                                    text = preset.title,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = SpatialCyan.copy(alpha = 0.25f),
                                selectedLabelColor = SpatialCyanGlow
                            ),
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                SliderRow(
                    label = "المسافة بين العينين (IPD)",
                    valueLabel = "${settings.ipdMm.toInt()} mm",
                    value = settings.ipdMm,
                    range = 56f..74f,
                    onValueChange = { v -> viewModel.updateSettings { it.copy(ipdMm = v) } }
                )
                SliderRow(
                    label = "تكبير/تصغير مجال الرؤية (FOV)",
                    valueLabel = "${(settings.fovScale * 100).toInt()}%",
                    value = settings.fovScale,
                    range = 0.65f..1.15f,
                    onValueChange = { v -> viewModel.updateSettings { it.copy(fovScale = v) } }
                )
                SliderRow(
                    label = "تشويه العدسة (Barrel K1)",
                    valueLabel = String.format("%.2f", settings.barrelDistortionK1),
                    value = settings.barrelDistortionK1,
                    range = 0f..0.45f,
                    onValueChange = { v -> viewModel.updateSettings { it.copy(barrelDistortionK1 = v) } }
                )
            }

            // Camera Passthrough & Hand Tracking Card
            SetupGlassSection(
                title = "الكاميرا والتحكم بدون لمس",
                icon = Icons.Rounded.Tune
            ) {
                Text(
                    text = "اختيار العدسة الخلفية",
                    style = MaterialTheme.typography.titleSmall,
                    color = SpatialTextSecondary
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    CameraLensMode.entries.forEach { lens ->
                        FilterChip(
                            selected = settings.cameraLensMode == lens,
                            onClick = { viewModel.updateSettings { it.copy(cameraLensMode = lens) } },
                            label = { Text(lens.labelAr, style = MaterialTheme.typography.bodySmall) },
                            leadingIcon = {
                                Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = SpatialCyan.copy(alpha = 0.25f),
                                selectedLabelColor = SpatialCyanGlow
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("setup_lens_${lens.name}")
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))
                Text(
                    text = "طريقة التفاعل داخل النظارة",
                    style = MaterialTheme.typography.titleSmall,
                    color = SpatialTextSecondary
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    SpatialInputMode.entries.forEach { mode ->
                        FilterChip(
                            selected = settings.inputMode == mode,
                            onClick = { viewModel.updateSettings { it.copy(inputMode = mode) } },
                            label = { Text(mode.labelAr, style = MaterialTheme.typography.bodySmall) },
                            leadingIcon = {
                                Icon(
                                    imageVector = if (mode == SpatialInputMode.HAND_TRACKING) {
                                        Icons.Rounded.PanTool
                                    } else {
                                        Icons.Rounded.RemoveRedEye
                                    },
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = SpatialIndigo.copy(alpha = 0.3f),
                                selectedLabelColor = Color.White
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("setup_input_${mode.name}")
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Rounded.Speed,
                            contentDescription = null,
                            tint = SpatialMint,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "حد معالجة اليد (للحفاظ على الحرارة)",
                            style = MaterialTheme.typography.bodyMedium,
                            color = SpatialTextPrimary
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(15, 20, 30).forEach { fps ->
                            FilterChip(
                                selected = settings.handTrackingFpsCap == fps,
                                onClick = { viewModel.updateSettings { it.copy(handTrackingFpsCap = fps) } },
                                label = { Text("$fps", style = MaterialTheme.typography.labelMedium) }
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "إظهار هيكل مفاصل اليد ومؤشر الأداء",
                        style = MaterialTheme.typography.bodyMedium,
                        color = SpatialTextSecondary
                    )
                    Switch(
                        checked = settings.showHandSkeleton,
                        onCheckedChange = { checked ->
                            viewModel.updateSettings {
                                it.copy(showHandSkeleton = checked, showPerfOverlay = checked)
                            }
                        }
                    )
                }
            }

            // Primary Launch VR Box CTA
            Button(
                onClick = {
                    if (hasCameraPermission) {
                        onEnterVrMode()
                    } else {
                        permissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = SpatialCyan,
                    contentColor = Color(0xFF031921)
                ),
                shape = RoundedCornerShape(18.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .testTag("enter_vr_button")
            ) {
                Icon(Icons.Rounded.PlayArrow, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (hasCameraPermission) {
                        stringResource(id = R.string.enter_vr_mode)
                    } else {
                        "امنح إذن الكاميرا أولاً ثم ادخل الوضع المجسم"
                    },
                    style = MaterialTheme.typography.titleMedium
                )
            }

            OutlinedButton(
                onClick = { viewModel.resetWindowPositions() },
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.22f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.CenterFocusStrong,
                    contentDescription = null,
                    tint = SpatialCyanGlow,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "إعادة ترتيب النوافذ الافتراضية للمنتصف",
                    color = SpatialTextPrimary
                )
            }

            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun HardwareBadge(text: String, active: Boolean) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) SpatialMint.copy(alpha = 0.16f) else Color.White.copy(alpha = 0.1f))
            .border(
                1.dp,
                if (active) SpatialMint.copy(alpha = 0.45f) else Color.White.copy(alpha = 0.2f),
                RoundedCornerShape(10.dp)
            )
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(if (active) SpatialMint else SpatialTextSecondary)
        )
        Spacer(Modifier.width(5.dp))
        Text(text = text, style = MaterialTheme.typography.labelSmall, color = SpatialTextPrimary)
    }
}

@Composable
private fun SetupGlassSection(
    title: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    content: @Composable () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = Color(0x99121C35),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, contentDescription = null, tint = SpatialCyanGlow, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(text = title, style = MaterialTheme.typography.titleMedium, color = SpatialTextPrimary)
            }
            Spacer(Modifier.height(10.dp))
            content()
        }
    }
}

@Composable
private fun SliderRow(
    label: String,
    valueLabel: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(text = label, style = MaterialTheme.typography.bodyMedium, color = SpatialTextSecondary)
            Text(text = valueLabel, style = MaterialTheme.typography.labelMedium, color = SpatialCyanGlow)
        }
        Slider(
            value = value,
            onValueChange = onValueChange,
            valueRange = range,
            colors = SliderDefaults.colors(
                thumbColor = SpatialCyanGlow,
                activeTrackColor = SpatialCyan,
                inactiveTrackColor = Color.White.copy(alpha = 0.18f)
            )
        )
    }
}
