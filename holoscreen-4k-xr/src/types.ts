export type DisplaySourceMode =
  | 'androidos'
  | 'canvas4k'
  | 'screenshare'
  | 'phonecast'
  | 'camera';

export type TouchSensorSource = 'none' | 'webxr-hands' | 'mediapipe-camera';

export type CastConnectionState =
  | 'idle'
  | 'waiting'
  | 'connecting'
  | 'streaming'
  | 'error';

export interface ConnectedDeviceInfo {
  connected: boolean;
  deviceLabel: string;
  osName: string;
  browserName: string;
  screenWidth: number;
  screenHeight: number;
  batteryLevel: number | null;
  charging: boolean | null;
  connectedVia: 'webrtc' | 'usb' | 'none';
  connectedAt: number;
}

export interface TouchPointerEvent {
  hand: 'left' | 'right';
  uvX: number;
  uvY: number;
  pressed: boolean;
  justPressed: boolean;
  justReleased: boolean;
  confidence: number;
  distanceMeters: number;
  mode: 'direct-touch' | 'laser-pinch' | 'xr-ray';
}

export interface SensorTelemetry {
  activeSource: TouchSensorSource;
  cameraReady: boolean;
  cameraError: string | null;
  handsDetected: number;
  leftPinching: boolean;
  rightPinching: boolean;
  touchingScreen: boolean;
  zoomPoseActive: boolean;
  fps: number;
  latencyMs: number;
}

export interface DisplayTelemetry {
  mode: DisplaySourceMode;
  widthPx: number;
  heightPx: number;
  usingXRLayer: boolean;
  curvature: number;
  sharpness: number;
  fps: number;
  activeAppName: string | null;
  cinemaMode: boolean;
  scalePercent: number;
}
