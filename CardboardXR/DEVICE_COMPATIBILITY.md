# Device compatibility and validation

## Input modes

| Capability | 6DoF mode | 3DoF fallback |
|---|---|---|
| Head orientation | Motion sensors fused with AR pose | Motion sensors |
| Head position | ARCore on Android / ARKit on iOS | Not available |
| Rear camera | AR Foundation camera stream | WebCamTexture |
| 21-joint hand skeleton | Yes, when AR tracking and inference are working | No |
| Thumb-index pinch | Yes | Yes |
| Gaze click | Yes | Yes |
| 3D pointing ray and object grabbing | Yes | No; pinch clicks gaze target |
| Non-ARCore Android | No 6DoF; use fallback | Intended to work if camera + inference are supported |

## Physical-device validation

Run on each physical phone model; emulator results do not validate camera or IMU behavior.

1. Fresh install; verify first-run camera permission prompt and denial/regrant behavior.
2. 3DoF: verify stable gyro head rotation, rear-camera startup, hand detection and pinch click.
3. Background/resume the app and verify the camera restarts without stale frames.
4. 6DoF on an ARCore-certified phone: verify AR session, room tracking, 21 joints, ray, pinch, grab and release.
5. Switch modes and verify the previous camera pipeline releases the camera before the next starts.
6. Run a 10-minute session; record inference FPS, Unity frame time, thermal throttling and memory.
7. Repeat in bright, indoor and dim lighting; record the minimum usable light.

## Acceptance criteria

- No camera pipeline claims success until fresh frames arrive.
- No full 3D hand interaction is advertised in 3DoF.
- A pinch must close and reopen without sticking after the hand leaves the camera view.
- Mode switching must not leave the camera held by both AR Foundation and WebCamTexture.
- A device is marked supported only after the physical-device protocol passes.

## Known constraints

The current no-ARCore route detects a pinch from 2D landmarks and uses it as a gaze click. It does not
produce depth or a 3D skeleton. Full hand interaction depends on AR Foundation camera poses and the
AR provider. Camera availability, inference speed and thermal behavior vary by manufacturer and OS.
