import * as THREE from 'three';
import * as xb from 'xrblocks';

import {PhoneCastReceiver} from '../cast/PhoneCastReceiver.ts';
import {Virtual4KDisplay} from '../display/Virtual4KDisplay.ts';
import {ANDROID_APPS, type AndroidAppDefinition} from '../os/AndroidAppsCatalog.ts';
import {CameraTouchSensor} from '../sensors/CameraTouchSensor.ts';
import type {DisplaySourceMode} from '../types.ts';
import {AppOverlayModal} from '../ui/AppOverlayModal.ts';
import {SpatialControlDeck} from '../ui/SpatialControlDeck.ts';

const _forward = new THREE.Vector3();

/**
 * Top-level XR Blocks orchestrator script uniting:
 * - Virtual4KDisplay (3840x2160 screen + Android Spatial OS + WebXR VideoLayer)
 * - CameraTouchSensor (MediaPipe GPU optical hand tracking + native WebXR hands)
 * - PhoneCastReceiver (Wireless WebRTC phone screen sharing, USB & device recognition)
 * - SpatialControlDeck (XR Blocks semantic spatial UI)
 */
export class HoloScreenStudio extends xb.Script {
  private display!: Virtual4KDisplay;
  private sensor!: CameraTouchSensor;
  private castReceiver!: PhoneCastReceiver;
  private deck!: SpatialControlDeck;
  private overlayModal!: AppOverlayModal;

  private screenShareStream: MediaStream | null = null;
  private screenShareVideo: HTMLVideoElement | null = null;
  private castVideo: HTMLVideoElement | null = null;
  private calibrationActive = false;
  private inImmersiveXR = false;
  private cinemaMode = false;
  private cinemaDim = 0;

  private hemiLight: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private cinemaFog = new THREE.FogExp2(0x010205, 0.001);
  private savedFog: THREE.Fog | THREE.FogExp2 | null = null;

  constructor() {
    super();
    this.sensor = new CameraTouchSensor();
    this.display = new Virtual4KDisplay();
    this.display.attachTouchSensor(this.sensor);

    this.overlayModal = new AppOverlayModal();
    this.overlayModal.onMirrorTabRequested = () => {
      void this.switchMode('screenshare');
    };
    this.overlayModal.onConnectPhoneRequested = () => {
      void this.switchMode('phonecast');
    };
    this.overlayModal.onLaunchOnPhoneRequested = (app) => {
      if (this.castReceiver.deviceInfo.connected) {
        this.castReceiver.sendAppLaunchCommand(app);
      }
    };
    this.overlayModal.onSwitchApp = (app) => {
      this.display.openApp(app);
      this.handleLaunchApp(app, 'web');
    };
    this.overlayModal.onCinemaToggle = (enabled) => {
      this.setCinemaMode(enabled);
    };

    this.castReceiver = new PhoneCastReceiver();
    this.castReceiver.onStateChange = (_state, message) => {
      this.deck.setCastStatus(message);
      this.display.setCastPairingInfo(
        this.castReceiver.roomCode,
        this.castReceiver.qrDataUrl,
        message
      );
    };
    this.castReceiver.onDeviceRecognized = (device) => {
      this.deck.setConnectedDevice(device);
      this.display.setConnectedDevice(device);
    };
    this.castReceiver.onStreamReady = (video) => {
      this.castVideo = video;
      this.deck.setActiveMode('phonecast');
      this.display.setSourceMode('phonecast', video);
    };
    this.castReceiver.onStreamEnded = () => {
      this.castVideo = null;
      this.display.setSourceMode('phonecast', null);
    };

    this.display.onPointerOutput = (pointer) => {
      this.castReceiver.sendTouchPointer(pointer);
    };
    this.display.onConnectDeviceRequested = () => {
      void this.switchMode('phonecast');
    };
    this.display.onLaunchApp = (app, target) => {
      this.handleLaunchApp(app, target);
    };

    this.deck = new SpatialControlDeck({
      onSelectMode: (mode) => void this.switchMode(mode),
      onConnectDevice: () => void this.switchMode('phonecast'),
      onRecognizeUsb: () => void this.castReceiver.recognizeUsbAndroidDevice(),
      onQuickLaunchApp: (appId) => this.quickLaunchApp(appId),
      onToggleCinema: (enabled) => this.setCinemaMode(enabled),
      onCurvatureChange: (val) => this.display.setCurvature(val),
      onSharpnessChange: (val) => this.display.setSharpness(val),
      onSensitivityChange: (val) => this.sensor.setSensitivity(val),
      onSensorToggle: (enabled) => {
        this.sensor.enabled = enabled;
        if (enabled) void this.sensor.ensureMediaPipeReady();
      },
      onToggleHandZoom: (enabled) => {
        this.sensor.handZoomLocked = enabled;
        this.deck.setHandZoomLocked(enabled);
      },
      onResetScale: () => {
        this.display.setScreenScale(1.0);
      },
      onRecenter: () => this.recenterWorkspace(),
      onToggleCalibration: () => {
        this.calibrationActive = !this.calibrationActive;
        this.deck.setActiveMode('canvas4k');
        this.display.setSourceMode('canvas4k');
        this.display.setCanvasSubView(
          this.calibrationActive ? 'calibration' : 'paint'
        );
      },
      onClearCanvas: () => {
        this.display.clear4KCanvas();
      },
    });

    this.add(this.display, this.sensor, this.deck);
  }

  private readonly onViewportResize = (): void => {
    if (!this.visible || this.inImmersiveXR) return;
    this.recenterWorkspace();
  };

  init(): void {
    // Keep 3D workspace hidden behind the landing screen until Enter XR / Enter Simulator starts
    this.visible = Boolean(xb.core?.simulatorRunning || this.inImmersiveXR);
    window.addEventListener('resize', this.onViewportResize);
    window.addEventListener('orientationchange', this.onViewportResize);

    this.addLights();
    void this.recognizeHostPhoneIfMobile();

    void this.castReceiver.init().then(() => {
      this.deck.setQrData(
        this.castReceiver.roomCode,
        this.castReceiver.castUrl,
        this.castReceiver.qrDataUrl
      );
      this.display.setCastPairingInfo(
        this.castReceiver.roomCode,
        this.castReceiver.qrDataUrl,
        this.castReceiver.statusMessage
      );
    });
  }

  private async recognizeHostPhoneIfMobile(): Promise<void> {
    const ua = navigator.userAgent;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
    if (!isMobile) return;

    interface NavHints {
      userAgentData?: {
        getHighEntropyValues?: (
          hints: string[]
        ) => Promise<{model?: string; platform?: string; platformVersion?: string}>;
      };
      getBattery?: () => Promise<{level: number; charging: boolean}>;
    }
    const nav = navigator as unknown as NavHints;
    let label = /Android/i.test(ua) ? 'Android Phone' : 'iPhone';
    let osName = /Android/i.test(ua) ? 'Android' : 'iOS';
    let batteryLevel: number | null = null;
    let charging: boolean | null = null;

    try {
      const high = await nav.userAgentData?.getHighEntropyValues?.([
        'model',
        'platform',
        'platformVersion',
      ]);
      if (high?.model) label = high.model;
      if (high?.platform) {
        osName = high.platformVersion
          ? `${high.platform} ${high.platformVersion}`
          : high.platform;
      }
    } catch {
      // Optional high-entropy hints
    }

    try {
      const bat = await nav.getBattery?.();
      if (bat) {
        batteryLevel = Math.round(bat.level * 100);
        charging = bat.charging;
      }
    } catch {
      // Optional battery info
    }

    const hostDevice = {
      connected: true,
      deviceLabel: label,
      osName,
      browserName: /Chrome/i.test(ua) ? 'Chrome Mobile' : 'Mobile Browser',
      screenWidth: Math.round(window.screen.width * (window.devicePixelRatio || 1)),
      screenHeight: Math.round(window.screen.height * (window.devicePixelRatio || 1)),
      batteryLevel,
      charging,
      connectedVia: 'webrtc' as const,
      connectedAt: Date.now(),
    };
    this.castReceiver.deviceInfo = hostDevice;
    this.deck.setConnectedDevice(hostDevice);
    this.display.setConnectedDevice(hostDevice);
  }

  private quickLaunchApp(appId: string): void {
    this.stopScreenShare();
    this.deck.setActiveMode('androidos');

    if (appId === 'home') {
      this.display.openApp(null);
      return;
    }

    const app = ANDROID_APPS.find((item) => item.id === appId);
    if (!app) return;

    this.display.openApp(app);
    this.handleLaunchApp(
      app,
      this.castReceiver.deviceInfo.connected ? 'phone' : 'web'
    );
  }

  private handleLaunchApp(
    app: AndroidAppDefinition,
    target: 'web' | 'phone'
  ): void {
    if (app.id === 'paint') {
      this.deck.setActiveMode('canvas4k');
      this.display.setSourceMode('canvas4k');
      this.display.setCanvasSubView('paint');
      return;
    }

    if (this.castReceiver.deviceInfo.connected) {
      this.castReceiver.sendAppLaunchCommand(app);
    }

    if (target === 'phone' && this.castVideo) {
      this.deck.setActiveMode('phonecast');
      this.display.setSourceMode('phonecast', this.castVideo);
      return;
    }

    if (!this.inImmersiveXR) {
      this.overlayModal.open(app);
    } else if (target === 'phone' || !this.castReceiver.deviceInfo.connected) {
      this.deck.setActiveMode('phonecast');
      this.display.setSourceMode('phonecast', this.castVideo);
    }
  }

  setCinemaMode(enabled: boolean): void {
    this.cinemaMode = enabled;
    this.display.setCinemaMode(enabled);
    this.deck.setCinemaMode(enabled);
    this.overlayModal.setCinemaMode(enabled);

    const transition = xb.core?.transition;
    if (transition) {
      if (enabled) {
        transition.toVR({targetAlpha: 0.985, color: 0x010205});
      } else {
        transition.toAR();
      }
    }

    const scene = xb.core?.scene;
    if (scene && enabled && scene.fog !== this.cinemaFog) {
      this.savedFog = scene.fog;
      scene.fog = this.cinemaFog;
    }
  }

  private addLights(): void {
    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 2.4);
    this.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    this.keyLight.position.set(1.5, 3.2, 2.2);
    this.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    this.rimLight.position.set(-2.0, 1.8, -2.5);
    this.add(this.rimLight);
  }

  async switchMode(mode: DisplaySourceMode): Promise<void> {
    if (mode !== 'screenshare') {
      this.stopScreenShare();
    }

    if (mode === 'androidos') {
      this.calibrationActive = false;
      this.deck.setActiveMode('androidos');
      this.display.setSourceMode('androidos');
      return;
    }

    if (mode === 'canvas4k') {
      this.calibrationActive = false;
      this.deck.setActiveMode('canvas4k');
      this.display.setSourceMode('canvas4k');
      this.display.setCanvasSubView('paint');
      return;
    }

    if (mode === 'phonecast') {
      this.deck.setActiveMode('phonecast');
      this.display.setSourceMode('phonecast', this.castVideo);
      return;
    }

    if (mode === 'camera') {
      await this.sensor.ensureCameraFeed();
      const camVideo = this.sensor.getCameraVideo();
      if (camVideo) {
        this.deck.setActiveMode('camera');
        this.display.setSourceMode('camera', camVideo);
      } else {
        this.deck.setActiveMode('androidos');
        this.display.setSourceMode('androidos');
      }
      return;
    }

    if (mode === 'screenshare') {
      await this.startLocalScreenShare();
    }
  }

  private async startLocalScreenShare(): Promise<void> {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (this.castVideo) {
        this.deck.setActiveMode('phonecast');
        this.display.setSourceMode('phonecast', this.castVideo);
        return;
      }
      if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        await this.switchMode('camera');
        this.deck.setCastStatus('كاميرا الهاتف نشطة على 4K (متصفح الهاتف لا يدعم التقاط التبويب)');
        return;
      }
      // Fall back to Wireless Phone Cast pairing if local getDisplayMedia is unavailable
      this.deck.setActiveMode('phonecast');
      this.display.setSourceMode('phonecast', null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: {ideal: 3840},
          height: {ideal: 2160},
          frameRate: {ideal: 60},
        },
        audio: true,
      });
      this.stopScreenShare();
      this.screenShareStream = stream;

      const video = document.createElement('video');
      video.playsInline = true;
      video.autoplay = true;
      video.muted = false;
      video.srcObject = stream;
      await video.play();
      this.screenShareVideo = video;

      const [videoTrack] = stream.getVideoTracks();
      if (videoTrack) {
        videoTrack.contentHint = 'detail';
        videoTrack.onended = () => {
          this.stopScreenShare();
          this.deck.setActiveMode('androidos');
          this.display.setSourceMode('androidos');
        };
      }

      this.deck.setActiveMode('screenshare');
      this.display.setSourceMode('screenshare', video);
    } catch {
      // User canceled picker; keep Android OS active cleanly
      this.deck.setActiveMode('androidos');
      this.display.setSourceMode('androidos');
    }
  }

  private stopScreenShare(): void {
    if (this.screenShareStream) {
      for (const track of this.screenShareStream.getTracks()) {
        track.stop();
      }
      this.screenShareStream = null;
    }
    if (this.screenShareVideo) {
      this.screenShareVideo.srcObject = null;
      this.screenShareVideo = null;
    }
  }

  private recenterWorkspace(): void {
    const cam = xb.core.camera;
    _forward.set(0, 0, -1).applyQuaternion(cam.quaternion);
    _forward.y = 0;
    if (_forward.lengthSq() < 0.001) _forward.set(0, 0, -1);
    _forward.normalize();

    const yaw = Math.atan2(-_forward.x, -_forward.z);
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const aspect = width / height;
    const isPortrait = width < height;
    const displayDist = isPortrait
      ? THREE.MathUtils.clamp(1.42 / Math.max(0.38, aspect), 2.55, 3.6)
      : 2.05;
    const displayY = isPortrait ? 0.58 : 0.38;

    this.display.position.set(
      cam.position.x + _forward.x * displayDist,
      cam.position.y + displayY,
      cam.position.z + _forward.z * displayDist
    );
    this.display.rotation.set(0, yaw, 0, 'YXZ');
    this.deck.setControlPositionNearHead(cam);
  }

  onXRSessionStarted(): void {
    this.visible = true;
    this.inImmersiveXR = true;
    this.overlayModal.close();
    this.recenterWorkspace();
  }

  onXRSessionEnded(): void {
    this.inImmersiveXR = false;
    if (!xb.core?.simulatorRunning) {
      this.visible = false;
    }
  }

  onSimulatorStarted(): void {
    this.visible = true;
    this.inImmersiveXR = false;
    this.recenterWorkspace();
  }

  update(): void {
    const dt = Math.min(xb.getDeltaTime(), 0.05);
    const target = this.cinemaMode ? 1 : 0;
    if (Math.abs(this.cinemaDim - target) > 0.002) {
      this.cinemaDim += (target - this.cinemaDim) * (1 - Math.exp(-6 * dt));
      if (Math.abs(this.cinemaDim - target) <= 0.002) {
        this.cinemaDim = target;
      }

      const d = this.cinemaDim;
      if (this.hemiLight) this.hemiLight.intensity = 2.4 * (1 - d * 0.94);
      if (this.keyLight) this.keyLight.intensity = 2.0 * (1 - d * 0.95);
      if (this.rimLight) this.rimLight.intensity = 1.1 * (1 - d * 0.97);
      this.cinemaFog.density = d * 0.42;

      if (d === 0 && xb.core?.scene && xb.core.scene.fog === this.cinemaFog) {
        xb.core.scene.fog = this.savedFog;
      }
    }

    this.deck.updateTelemetry(
      this.display.getTelemetry(),
      this.sensor.getTelemetry()
    );
  }

  dispose(): void {
    window.removeEventListener('resize', this.onViewportResize);
    window.removeEventListener('orientationchange', this.onViewportResize);
    if (xb.core?.scene && xb.core.scene.fog === this.cinemaFog) {
      xb.core.scene.fog = this.savedFog;
    }
    this.overlayModal.close();
    this.stopScreenShare();
    this.castReceiver.dispose();
  }
}
