# CardboardXR 1.0.1 — integration staging

This folder is the integration point for the independent Unity CardboardXR project. The original
VisionBox MR project at the repository root is intentionally untouched.

The matching Unity project package is supplied separately in this conversation as
`CardboardXR-1.0.1-Compatibility-Improved.zip`. Import the folder inside that archive into Unity
Hub using Unity Editor **6000.6.0f1**.

## What this version clarifies

- ARCore/ARKit-backed 6DoF provides 21-joint hand tracking, pointing, pinch, and 3D grabbing.
- The non-ARCore 3DoF path uses the rear camera and MediaPipe-style ONNX models for pinch-to-click.
- The 3DoF fallback does not claim to provide a 3D skeleton, depth, or object grabbing.
- A physical-device validation checklist is included in [DEVICE_COMPATIBILITY.md](DEVICE_COMPATIBILITY.md).

## Build status

This is a Unity source project, not an APK. A verified Android APK still requires a Unity 6000.6.0f1
installation with Android Build Support and a physical-device test. No APK is represented as built
or device-tested by this staging commit.
