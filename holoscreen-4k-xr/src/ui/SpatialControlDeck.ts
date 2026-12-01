import * as THREE from 'three';
import * as xb from 'xrblocks';

import type {
  ConnectedDeviceInfo,
  DisplaySourceMode,
  DisplayTelemetry,
  SensorTelemetry,
} from '../types.ts';

export interface ControlDeckCallbacks {
  onSelectMode: (mode: DisplaySourceMode) => void;
  onConnectDevice: () => void;
  onRecognizeUsb: () => void;
  onQuickLaunchApp: (appId: string) => void;
  onToggleCinema: (enabled: boolean) => void;
  onCurvatureChange: (value: number) => void;
  onSharpnessChange: (value: number) => void;
  onSensitivityChange: (value: number) => void;
  onSensorToggle: (enabled: boolean) => void;
  onToggleHandZoom: (enabled: boolean) => void;
  onResetScale: () => void;
  onRecenter: () => void;
  onToggleCalibration: () => void;
  onClearCanvas: () => void;
}

const EMPTY_QR =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

/**
 * Spatial Control Deck built strictly with XR Blocks semantic UI components.
 */
export class SpatialControlDeck extends xb.Script {
  private consoleCard!: xb.UICard;
  private qrCard!: xb.UICard;

  private telemetryText!: xb.UIText;
  private sensorStatusText!: xb.UIText;
  private deviceBadgeText!: xb.UIText;
  private curveValueText!: xb.UIText;
  private sharpValueText!: xb.UIText;
  private sensValueText!: xb.UIText;

  private btnAndroidOS!: xb.UIButton;
  private btnCanvas!: xb.UIButton;
  private btnShare!: xb.UIButton;
  private btnCast!: xb.UIButton;
  private btnCamera!: xb.UIButton;
  private btnConnectPhone!: xb.UIButton;
  private btnCinema!: xb.UIButton;
  private btnHandZoom!: xb.UIButton;
  private btnResetScale!: xb.UIButton;
  private sensorToggle!: xb.UIToggle;

  private qrImage!: xb.UIImage;
  private qrRoomText!: xb.UIText;
  private qrStatusText!: xb.UIText;
  private qrUrlText!: xb.UIText;

  private activeMode: DisplaySourceMode = 'androidos';
  private cinemaEnabled = false;
  private handZoomLocked = false;
  private lastTelemetryUpdateMs = 0;

  constructor(private readonly callbacks: ControlDeckCallbacks) {
    super();
    this.buildConsoleCard();
    this.buildQrCard();
    this.setActiveMode('androidos');
  }

  init(): void {
    xb.ui.theme = 'grayGlass';
  }

  private buildConsoleCard(): void {
    this.telemetryText = new xb.UIText({
      text: '3840×2160 • 4K UHD • 60 FPS',
      style: {fontSize: 15, color: '#38bdf8', fontWeight: 'medium'},
    });

    this.sensorStatusText = new xb.UIText({
      text: 'Sensor: Initializing camera touch...',
      style: {fontSize: 14, color: '#94a3b8'},
    });

    this.deviceBadgeText = new xb.UIText({
      text: 'No phone paired — tap Connect Phone to scan & identify',
      style: {fontSize: 13, color: '#94a3b8'},
    });

    this.btnAndroidOS = new xb.UIButton({
      label: 'Android OS',
      icon: 'apps',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => this.callbacks.onSelectMode('androidos'),
    });
    this.btnCanvas = new xb.UIButton({
      label: '4K Paint',
      icon: 'brush',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => this.callbacks.onSelectMode('canvas4k'),
    });
    this.btnShare = new xb.UIButton({
      label: 'Share Screen',
      icon: 'screen_share',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => this.callbacks.onSelectMode('screenshare'),
    });
    this.btnCast = new xb.UIButton({
      label: 'Phone Cast',
      icon: 'phonelink',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => this.callbacks.onSelectMode('phonecast'),
    });
    this.btnCamera = new xb.UIButton({
      label: 'Cam Feed',
      icon: 'videocam',
      style: {flexGrow: 1, flexBasis: 0},
      onClick: () => this.callbacks.onSelectMode('camera'),
    });

    this.btnConnectPhone = new xb.UIButton({
      label: 'Connect Phone',
      icon: 'phonelink_setup',
      style: {
        backgroundColor: 'rgba(14, 165, 233, 0.45)',
        color: '#ffffff',
      },
      onClick: () => this.callbacks.onConnectDevice(),
    });

    this.btnCinema = new xb.UIButton({
      label: 'Cinema Mode',
      icon: 'theaters',
      style: {
        flexGrow: 1,
        flexBasis: 0,
        backgroundColor: 'rgba(225, 226, 232, 0.08)',
      },
      onClick: () => this.callbacks.onToggleCinema(!this.cinemaEnabled),
    });

    this.btnHandZoom = new xb.UIButton({
      label: 'Pinch Zoom',
      icon: 'zoom_out_map',
      style: {
        backgroundColor: 'rgba(225, 226, 232, 0.08)',
      },
      onClick: () => this.callbacks.onToggleHandZoom(!this.handZoomLocked),
    });

    this.btnResetScale = new xb.UIButton({
      label: '100%',
      icon: 'aspect_ratio',
      style: {
        backgroundColor: 'rgba(225, 226, 232, 0.08)',
      },
      onClick: () => this.callbacks.onResetScale(),
    });

    this.sensorToggle = new xb.UIToggle({
      ariaLabel: 'Enable camera hand touch sensor',
      checked: true,
      onChange: (checked) => this.callbacks.onSensorToggle(checked),
    });

    this.curveValueText = new xb.UIText({
      text: '25%',
      style: {fontSize: 15, fontWeight: 'bold', color: '#e2e8f0'},
    });
    const curveSlider = new xb.UISlider({
      ariaLabel: 'Screen curvature',
      min: 0,
      max: 100,
      step: 5,
      value: 25,
      style: {width: '100%', height: 28},
      onInput: (val) => {
        this.curveValueText.text = `${Math.round(val)}%`;
        this.callbacks.onCurvatureChange(val / 100);
      },
    });

    this.sharpValueText = new xb.UIText({
      text: '45%',
      style: {fontSize: 15, fontWeight: 'bold', color: '#e2e8f0'},
    });
    const sharpSlider = new xb.UISlider({
      ariaLabel: '4K sharpness boost',
      min: 0,
      max: 100,
      step: 5,
      value: 45,
      style: {width: '100%', height: 28},
      onInput: (val) => {
        this.sharpValueText.text = `${Math.round(val)}%`;
        this.callbacks.onSharpnessChange(val / 100);
      },
    });

    this.sensValueText = new xb.UIText({
      text: '1.0x',
      style: {fontSize: 15, fontWeight: 'bold', color: '#e2e8f0'},
    });
    const sensSlider = new xb.UISlider({
      ariaLabel: 'Touch sensor sensitivity',
      min: 0.5,
      max: 2.0,
      step: 0.1,
      value: 1.0,
      style: {width: '100%', height: 28},
      onInput: (val) => {
        this.sensValueText.text = `${val.toFixed(1)}x`;
        this.callbacks.onSensitivityChange(val);
      },
    });

    this.consoleCard = new xb.UICard({
      size: {width: 0.94, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 18,
        borderRadius: 22,
      },
      children: [
        // Header row
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          },
          children: [
            new xb.UIPanel({
              style: {flexDirection: 'row', alignItems: 'center', gap: 10},
              children: [
                new xb.UIIcon({
                  icon: 'tv',
                  style: {width: 26, height: 26, color: '#38bdf8'},
                }),
                new xb.UIText({
                  text: 'HoloScreen 4K • Android OS',
                  style: {fontSize: 22, fontWeight: 'bold', color: '#f8fafc'},
                }),
              ],
            }),
            this.telemetryText,
          ],
        }),

        // Source mode buttons
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [
            this.btnAndroidOS,
            this.btnCanvas,
            this.btnShare,
            this.btnCast,
            this.btnCamera,
          ],
        }),

        // Connect Phone & Device Recognition Row
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            padding: 10,
            borderRadius: 12,
            backgroundColor: 'rgba(14, 165, 233, 0.12)',
          },
          children: [
            new xb.UIPanel({
              style: {flexGrow: 1, flexBasis: 0, flexDirection: 'column', gap: 2},
              children: [
                new xb.UIText({
                  text: 'Device Bridge & Auto Recognition',
                  style: {fontSize: 15, fontWeight: 'medium', color: '#e0f2fe'},
                }),
                this.deviceBadgeText,
              ],
            }),
            new xb.UIPanel({
              style: {flexDirection: 'row', gap: 8, alignItems: 'center'},
              children: [
                this.btnConnectPhone,
                new xb.UIButton({
                  label: 'USB Scan',
                  icon: 'usb',
                  onClick: () => this.callbacks.onRecognizeUsb(),
                }),
              ],
            }),
          ],
        }),

        // Quick Android Apps Row
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [
            new xb.UIButton({
              label: 'YouTube',
              icon: 'smart_display',
              style: {flexGrow: 1, flexBasis: 0, backgroundColor: 'rgba(239, 68, 68, 0.34)'},
              onClick: () => this.callbacks.onQuickLaunchApp('youtube'),
            }),
            new xb.UIButton({
              label: 'Google',
              icon: 'search',
              style: {flexGrow: 1, flexBasis: 0, backgroundColor: 'rgba(59, 130, 246, 0.34)'},
              onClick: () => this.callbacks.onQuickLaunchApp('google'),
            }),
            new xb.UIButton({
              label: 'Facebook',
              icon: 'public',
              style: {flexGrow: 1, flexBasis: 0, backgroundColor: 'rgba(37, 99, 235, 0.34)'},
              onClick: () => this.callbacks.onQuickLaunchApp('facebook'),
            }),
            new xb.UIButton({
              label: 'All Apps',
              icon: 'apps',
              style: {flexGrow: 1, flexBasis: 0},
              onClick: () => this.callbacks.onQuickLaunchApp('home'),
            }),
          ],
        }),

        // Sensor toggle & thumb-index zoom row
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            padding: 10,
            borderRadius: 12,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
          },
          children: [
            new xb.UIPanel({
              style: {flexGrow: 1, flexBasis: 0, flexDirection: 'column', gap: 2},
              children: [
                new xb.UIText({
                  text: 'Camera Touch & Thumb-Index Zoom',
                  style: {fontSize: 16, fontWeight: 'medium', color: '#f1f5f9'},
                }),
                this.sensorStatusText,
              ],
            }),
            new xb.UIPanel({
              style: {flexDirection: 'row', gap: 8, alignItems: 'center'},
              children: [this.btnHandZoom, this.btnResetScale, this.sensorToggle],
            }),
          ],
        }),

        // Sliders row
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 14},
          children: [
            this.createSliderBox('Curvature', this.curveValueText, curveSlider),
            this.createSliderBox('4K Clarity', this.sharpValueText, sharpSlider),
            this.createSliderBox('Touch Gain', this.sensValueText, sensSlider),
          ],
        }),

        // Utility actions row
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 10},
          children: [
            this.btnCinema,
            new xb.UIButton({
              label: 'Recenter',
              icon: 'center_focus_strong',
              style: {flexGrow: 1, flexBasis: 0},
              onClick: () => this.callbacks.onRecenter(),
            }),
            new xb.UIButton({
              label: '4K Test Grid',
              icon: 'grid_on',
              style: {flexGrow: 1, flexBasis: 0},
              onClick: () => this.callbacks.onToggleCalibration(),
            }),
            new xb.UIButton({
              label: 'Clear Canvas',
              icon: 'delete_sweep',
              style: {flexGrow: 1, flexBasis: 0},
              onClick: () => this.callbacks.onClearCanvas(),
            }),
          ],
        }),

        new xb.UIExitButton(),
      ],
    });

    this.consoleCard.name = 'Spatial Control Deck';
    this.consoleCard.position.set(0, 0.94, -1.48);
    this.consoleCard.scale.setScalar(0.82);
    this.consoleCard.rotation.x = -0.22;
    this.add(this.consoleCard);
  }

  private createSliderBox(
    label: string,
    valueText: xb.UIText,
    slider: xb.UISlider
  ): xb.UIPanel {
    return new xb.UIPanel({
      style: {
        flexGrow: 1,
        flexBasis: 0,
        flexDirection: 'column',
        gap: 4,
        padding: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
      },
      children: [
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          },
          children: [
            new xb.UIText({
              text: label,
              style: {fontSize: 14, color: '#cbd5e1'},
            }),
            valueText,
          ],
        }),
        slider,
      ],
    });
  }

  private buildQrCard(): void {
    this.qrImage = new xb.UIImage({
      src: EMPTY_QR,
      ariaLabel: 'Phone screen cast QR code',
      style: {
        width: 190,
        height: 190,
        borderRadius: 14,
        backgroundColor: '#ffffff',
      },
    });

    this.qrRoomText = new xb.UIText({
      text: 'ROOM: ----',
      style: {fontSize: 22, fontWeight: 'bold', color: '#22d3ee', textAlign: 'center'},
    });

    this.qrStatusText = new xb.UIText({
      text: 'Scan with phone to cast screen',
      style: {fontSize: 14, color: '#cbd5e1', textAlign: 'center', lineHeight: 1.3},
    });

    this.qrUrlText = new xb.UIText({
      text: '',
      style: {fontSize: 12, color: '#94a3b8', textAlign: 'center', lineHeight: 1.25},
    });

    this.qrCard = new xb.UICard({
      size: {width: 0.36, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        padding: 16,
        borderRadius: 20,
      },
      children: [
        new xb.UIText({
          text: 'Phone Screen Cast',
          style: {fontSize: 18, fontWeight: 'bold', color: '#f8fafc', textAlign: 'center'},
        }),
        this.qrImage,
        this.qrRoomText,
        this.qrStatusText,
        this.qrUrlText,
      ],
    });

    this.qrCard.name = 'Phone Cast QR Card';
    this.qrCard.position.set(1.36, 1.38, -1.55);
    this.qrCard.rotation.y = -0.35;
    this.qrCard.visible = false;
    this.add(this.qrCard);
  }

  setActiveMode(mode: DisplaySourceMode): void {
    this.activeMode = mode;
    const buttons: Array<[DisplaySourceMode, xb.UIButton]> = [
      ['androidos', this.btnAndroidOS],
      ['canvas4k', this.btnCanvas],
      ['screenshare', this.btnShare],
      ['phonecast', this.btnCast],
      ['camera', this.btnCamera],
    ];
    for (const [m, btn] of buttons) {
      btn.style.backgroundColor =
        m === mode ? 'rgba(14, 165, 233, 0.55)' : 'rgba(225, 226, 232, 0.08)';
    }
    this.qrCard.visible = mode === 'phonecast';
  }

  setCinemaMode(enabled: boolean): void {
    this.cinemaEnabled = enabled;
    this.btnCinema.label = enabled ? 'Cinema ON' : 'Cinema Mode';
    this.btnCinema.style.backgroundColor = enabled
      ? 'rgba(245, 158, 11, 0.5)'
      : 'rgba(225, 226, 232, 0.08)';
    this.consoleCard.style.backgroundColor = enabled
      ? 'rgba(2, 3, 7, 0.94)'
      : undefined;
    this.consoleCard.style.opacity = enabled ? 0.85 : 1.0;
  }

  setHandZoomLocked(locked: boolean): void {
    this.handZoomLocked = locked;
    this.btnHandZoom.label = locked ? 'Zoom Lock ON' : 'Pinch Zoom';
    this.btnHandZoom.style.backgroundColor = locked
      ? 'rgba(250, 204, 21, 0.35)'
      : 'rgba(225, 226, 232, 0.08)';
  }

  setConnectedDevice(device: ConnectedDeviceInfo): void {
    if (!device.connected) return;
    const res =
      device.screenWidth > 0 ? ` • ${device.screenWidth}×${device.screenHeight}` : '';
    const bat = device.batteryLevel !== null ? ` • ${device.batteryLevel}%` : '';
    this.deviceBadgeText.text = `✓ ${device.deviceLabel} (${device.osName})${res}${bat} [${device.connectedVia.toUpperCase()}]`;
    this.deviceBadgeText.style.color = '#34d399';
    this.btnConnectPhone.label = 'Phone Linked';
    this.btnConnectPhone.style.backgroundColor = 'rgba(16, 185, 129, 0.45)';
  }

  setQrData(roomCode: string, castUrl: string, qrDataUrl: string | null): void {
    this.qrRoomText.text = `ROOM: ${roomCode}`;
    this.qrUrlText.text = castUrl;
    if (qrDataUrl) {
      this.qrImage.src = qrDataUrl;
    }
  }

  setCastStatus(status: string): void {
    this.qrStatusText.text = status;
  }

  setControlPositionNearHead(camera: THREE.Camera): void {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();

    const yaw = Math.atan2(-forward.x, -forward.z);
    const camPos = camera.position;
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const isPortrait = width < height;
    const deckDist = isPortrait ? 1.85 : 1.48;
    const deckYOffset = isPortrait ? -0.58 : -0.66;
    const deckScale = isPortrait ? 0.72 : 0.82;

    this.consoleCard.position.set(
      camPos.x + forward.x * deckDist,
      camPos.y + deckYOffset,
      camPos.z + forward.z * deckDist
    );
    this.consoleCard.scale.setScalar(deckScale);
    this.consoleCard.rotation.set(-0.22, yaw, 0, 'YXZ');

    const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      yaw
    );
    if (isPortrait) {
      this.qrCard.position.set(
        camPos.x + forward.x * 1.9,
        camPos.y - 1.06,
        camPos.z + forward.z * 1.9
      );
      this.qrCard.scale.setScalar(0.68);
      this.qrCard.rotation.set(-0.18, yaw, 0, 'YXZ');
    } else {
      this.qrCard.position.set(
        camPos.x + forward.x * 1.6 + right.x * 1.35,
        camPos.y - 0.18,
        camPos.z + forward.z * 1.6 + right.z * 1.35
      );
      this.qrCard.scale.setScalar(0.92);
      this.qrCard.rotation.set(0, yaw - 0.35, 0, 'YXZ');
    }
  }

  updateTelemetry(display: DisplayTelemetry, sensor: SensorTelemetry): void {
    const now = performance.now();
    if (now - this.lastTelemetryUpdateMs < 250) return;
    this.lastTelemetryUpdateMs = now;

    const layerBadge = display.usingXRLayer ? ' • XR Layer' : '';
    const resLabel =
      display.widthPx >= 3840
        ? `${display.widthPx}×${display.heightPx} 4K`
        : `${display.widthPx}×${display.heightPx}`;
    this.telemetryText.text = `${resLabel} • ${display.scalePercent}%${layerBadge} • ${display.fps} FPS`;

    const zoomBadge = sensor.zoomPoseActive
      ? ' • ZOOMING'
      : this.handZoomLocked
        ? ' • ZOOM LOCKED'
        : '';
    const touchBadge = sensor.touchingScreen ? ' • TOUCHING' : '';

    if (sensor.activeSource === 'webxr-hands') {
      this.sensorStatusText.text = `WebXR Hands • ${sensor.handsDetected} hand(s)${zoomBadge || touchBadge}`;
      this.sensorStatusText.style.color = sensor.zoomPoseActive
        ? '#facc15'
        : '#34d399';
    } else if (sensor.activeSource === 'mediapipe-camera') {
      this.sensorStatusText.text = `Camera Sensor • ${sensor.handsDetected} hand(s) • ${sensor.latencyMs}ms${zoomBadge || touchBadge}`;
      this.sensorStatusText.style.color = sensor.zoomPoseActive
        ? '#facc15'
        : '#38bdf8';
    } else if (sensor.cameraError) {
      this.sensorStatusText.text = sensor.cameraError;
      this.sensorStatusText.style.color = '#fbbf24';
    } else {
      this.sensorStatusText.text =
        'Make L-pose (thumb + index) to resize, or pinch to click';
      this.sensorStatusText.style.color = '#94a3b8';
    }
  }
}
