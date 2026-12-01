import * as THREE from 'three';
import * as xb from 'xrblocks';

import {ANDROID_APPS, type AndroidAppDefinition} from '../os/AndroidAppsCatalog.ts';
import type {CameraTouchSensor, HandRayState} from '../sensors/CameraTouchSensor.ts';
import type {
  ConnectedDeviceInfo,
  DisplaySourceMode,
  DisplayTelemetry,
  TouchPointerEvent,
} from '../types.ts';

const TARGET_4K_WIDTH = 3840;
const TARGET_4K_HEIGHT = 2160;
const SCREEN_WIDTH_M = 2.4;
const SCREEN_HEIGHT_M = 1.35; // 16:9 cinema aspect ratio
const MESH_SEGMENTS_X = 48;
const MESH_SEGMENTS_Y = 8;

interface DrawStrokePoint {
  x: number;
  y: number;
}

interface TouchRipple {
  x: number;
  y: number;
  age: number;
  color: string;
}

interface CanvasTabRect {
  id: 'paint' | 'calibration' | 'castinfo';
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

// Pre-allocated scratch helpers (zero GC in update)
const _raycaster = new THREE.Raycaster();
const _localHit = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _localTip = new THREE.Vector3();
const _targetScreenNormal = new THREE.Vector3();
const _worldLookTarget = new THREE.Vector3();
const _lastLayerPos = new THREE.Vector3();

/**
 * True 4K (3840x2160) Spatial Virtual Monitor with:
 * - Dynamic curvature morphing (flat to 1500R cinema curve)
 * - Contrast-Adaptive Sharpening GLSL shader
 * - WebXR Composition Layer promotion (xb.VideoLayer) for lossless clarity
 * - Built-in 4K interactive touch workspace & calibration suite
 * - Dual optical hand-touch + XR controller/mouse interaction
 */
export class Virtual4KDisplay extends xb.Script {
  private sourceMode: DisplaySourceMode = 'androidos';
  private canvasSubView: 'paint' | 'calibration' | 'castinfo' = 'paint';
  private curvature = 0.25;
  private sharpness = 0.45;
  private screenWidthM = SCREEN_WIDTH_M;
  private screenHeightM = SCREEN_HEIGHT_M;

  // 4K Canvas backing texture
  private canvas4k!: HTMLCanvasElement;
  private ctx4k!: CanvasRenderingContext2D;
  private canvasTexture!: THREE.CanvasTexture;
  private canvasWidth = TARGET_4K_WIDTH;
  private canvasHeight = TARGET_4K_HEIGHT;
  private canvasDirty = true;
  private lastCanvasRedrawMs = 0;

  // Live video backing texture (ScreenShare / PhoneCast / Camera)
  private activeVideo: HTMLVideoElement | null = null;
  private videoTexture: THREE.VideoTexture | null = null;
  private readonly layerManager = new xb.LayerManager();
  private videoLayer: xb.VideoLayer | null = null;
  private videoLayerAttached = false;

  // 3D Composite Hardware Assembly
  private screenGeometry!: THREE.PlaneGeometry;
  private basePositions!: Float32Array;
  private screenMaterial!: THREE.ShaderMaterial;
  private screenMesh!: THREE.Mesh;
  private bezelTop!: THREE.Mesh;
  private bezelBottom!: THREE.Mesh;
  private bezelLeft!: THREE.Mesh;
  private bezelRight!: THREE.Mesh;
  private bezelMaterial!: THREE.MeshStandardMaterial;
  private trimMaterial!: THREE.MeshStandardMaterial;
  private backlightMesh!: THREE.Mesh;
  private surroundMaskMesh!: THREE.Mesh;
  private grabHandle!: THREE.Mesh;
  private cursorMesh!: THREE.Mesh;
  private cursorRingMesh!: THREE.Mesh;
  private cinemaMode = false;
  private cinemaBlend = 0;

  // Drawing & interactive canvas state
  private readonly strokes: Array<{color: string; points: DrawStrokePoint[]}> = [];
  private activeStrokes: Record<string, {color: string; points: DrawStrokePoint[]} | null> = {};
  private activeBrushColor = '#22d3ee';
  private readonly brushPalette = ['#22d3ee', '#34d399', '#f472b6', '#facc15', '#ffffff'];
  private readonly ripples: TouchRipple[] = [];
  private readonly prevTouchPressed: Record<string, boolean> = {};
  private readonly xrPointerPressed: Record<string, boolean> = {};

  // Paired cast & Android OS state rendered inside 4K canvas
  private castRoomCode = '----';
  private castQrImage: HTMLImageElement | null = null;
  private castStatusText = 'Waiting for phone connection...';
  private activeApp: AndroidAppDefinition | null = null;
  private connectedDevice: ConnectedDeviceInfo | null = null;

  // Touch sensor link & outbound callbacks
  private touchSensor: CameraTouchSensor | null = null;
  onPointerOutput?: (event: TouchPointerEvent) => void;
  onLaunchApp?: (app: AndroidAppDefinition, target: 'web' | 'phone') => void;
  onConnectDeviceRequested?: () => void;

  private fpsCounter = 0;
  private fpsStart = performance.now();
  private measuredFps = 60;
  private ready = false;

  // Smooth thumb-index caliper & two-hand pinch scaling state
  private targetScale = 1.0;
  private currentScale = 1.0;
  private zoomActive = false;
  private zoomMode: 'none' | 'single-hand' | 'two-hand' = 'none';
  private zoomAnchorScale = 1.0;
  private zoomAnchorRatio = 0;
  private twoHandAnchorDist = 0;
  private twoHandAnchorScale = 1.0;
  private zoomHoldFrames = 0;
  private lastLayerScale = 1.0;

  private readonly tabRects: CanvasTabRect[] = [
    {id: 'paint', x: 180, y: 180, w: 460, h: 110, label: '4K Touch Canvas'},
    {id: 'calibration', x: 670, y: 180, w: 500, h: 110, label: '4K UHD Test Grid'},
    {id: 'castinfo', x: 1200, y: 180, w: 480, h: 110, label: 'Phone Cast Pairing'},
  ];

  init(): void {
    this.name = 'Virtual 4K Spatial Display';
    this.position.set(0, 1.98, -2.05);

    this.xb = {
      manipulation: {
        actions: {
          translate: {
            faceCamera: true,
            smoothing: 0.9,
            scaleWithDistance: true,
            pushPull: true,
            minDistance: 0.65,
            maxDistance: 5.0,
          },
          scale: {minScale: 0.45, maxScale: 2.5},
        },
        handle: {action: 'translate'},
      },
    };

    this.init4KCanvas();
    this.buildCompositeMonitor();
    this.applyCurvature(this.curvature);
    this.ready = true;
  }

  attachTouchSensor(sensor: CameraTouchSensor): void {
    this.touchSensor = sensor;
  }

  private init4KCanvas(): void {
    const renderer = xb.core?.renderer;
    const maxTex =
      renderer && 'capabilities' in renderer
        ? renderer.capabilities.maxTextureSize
        : 4096;
    const maxAnisotropy =
      renderer && 'capabilities' in renderer
        ? renderer.capabilities.getMaxAnisotropy()
        : 8;

    // Maintain true 4K 3840x2160 whenever GPU maxTextureSize >= 3840
    if (maxTex < TARGET_4K_WIDTH) {
      const ratio = maxTex / TARGET_4K_WIDTH;
      this.canvasWidth = Math.floor(TARGET_4K_WIDTH * ratio);
      this.canvasHeight = Math.floor(TARGET_4K_HEIGHT * ratio);
    }

    this.canvas4k = document.createElement('canvas');
    this.canvas4k.width = this.canvasWidth;
    this.canvas4k.height = this.canvasHeight;
    const ctx = this.canvas4k.getContext('2d', {alpha: false});
    if (!ctx) throw new Error('Could not initialize 4K 2D canvas context');
    this.ctx4k = ctx;

    this.canvasTexture = new THREE.CanvasTexture(this.canvas4k);
    this.canvasTexture.colorSpace = THREE.SRGBColorSpace;
    this.canvasTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.canvasTexture.magFilter = THREE.LinearFilter;
    this.canvasTexture.generateMipmaps = true;
    this.canvasTexture.anisotropy = Math.min(16, maxAnisotropy);
    this.redraw4KCanvas(true);
  }

  private buildCompositeMonitor(): void {
    // 1. Primary morphable 4K screen surface
    this.screenGeometry = new THREE.PlaneGeometry(
      this.screenWidthM,
      this.screenHeightM,
      MESH_SEGMENTS_X,
      MESH_SEGMENTS_Y
    );
    const posAttr = this.screenGeometry.attributes.position;
    this.basePositions = new Float32Array(posAttr.array.length);
    this.basePositions.set(posAttr.array as Float32Array);

    this.screenMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMap: {value: this.canvasTexture},
        uTexelSize: {
          value: new THREE.Vector2(1 / this.canvasWidth, 1 / this.canvasHeight),
        },
        uSharpness: {value: this.sharpness},
        uBrightness: {value: 1.0},
        uMirrorX: {value: 0.0},
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec2 uTexelSize;
        uniform float uSharpness;
        uniform float uBrightness;
        uniform float uMirrorX;
        varying vec2 vUv;

        void main() {
          vec2 uv = vec2(uMirrorX > 0.5 ? (1.0 - vUv.x) : vUv.x, vUv.y);
          vec3 c = texture2D(uMap, uv).rgb;
          if (uSharpness > 0.001) {
            vec3 n = texture2D(uMap, uv + vec2(0.0, uTexelSize.y)).rgb;
            vec3 s = texture2D(uMap, uv - vec2(0.0, uTexelSize.y)).rgb;
            vec3 e = texture2D(uMap, uv + vec2(uTexelSize.x, 0.0)).rgb;
            vec3 w = texture2D(uMap, uv - vec2(uTexelSize.x, 0.0)).rgb;
            vec3 blur = (n + s + e + w) * 0.25;
            vec3 sharpened = c + (c - blur) * (uSharpness * 1.15);
            c = clamp(sharpened, 0.0, 1.0);
          }
          gl_FragColor = vec4(c * uBrightness, 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: THREE.FrontSide,
    });

    this.screenMesh = new THREE.Mesh(this.screenGeometry, this.screenMaterial);
    this.screenMesh.name = '4K Display Panel';
    this.add(this.screenMesh);

    // 2. Anodized titanium chassis & bezel accents
    this.bezelMaterial = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.85,
      roughness: 0.24,
    });
    this.trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.72,
      roughness: 0.35,
    });
    const bezelMat = this.bezelMaterial;
    const trimMat = this.trimMaterial;

    const bezelThickness = 0.022;
    const bezelDepth = 0.026;
    this.bezelTop = new THREE.Mesh(
      new THREE.BoxGeometry(this.screenWidthM + bezelThickness * 2, bezelThickness, bezelDepth),
      bezelMat
    );
    this.bezelBottom = new THREE.Mesh(
      new THREE.BoxGeometry(this.screenWidthM + bezelThickness * 2, bezelThickness * 1.4, bezelDepth),
      bezelMat
    );
    this.bezelLeft = new THREE.Mesh(
      new THREE.BoxGeometry(bezelThickness, this.screenHeightM, bezelDepth),
      bezelMat
    );
    this.bezelRight = new THREE.Mesh(
      new THREE.BoxGeometry(bezelThickness, this.screenHeightM, bezelDepth),
      bezelMat
    );
    this.bezelTop.xb = {pointerEvents: 'none'};
    this.bezelBottom.xb = {pointerEvents: 'none'};
    this.bezelLeft.xb = {pointerEvents: 'none'};
    this.bezelRight.xb = {pointerEvents: 'none'};
    this.add(this.bezelTop, this.bezelBottom, this.bezelLeft, this.bezelRight);

    // 3. Ergonomic top manipulation handle bar
    this.grabHandle = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.012, 0.42, 8, 16),
      trimMat
    );
    this.grabHandle.rotation.z = Math.PI / 2;
    this.grabHandle.position.set(0, this.screenHeightM * 0.5 + 0.052, 0.01);
    this.grabHandle.name = 'Display Move Handle';
    this.grabHandle.xb = {manipulationHandle: {action: 'translate'}};
    this.add(this.grabHandle);

    // 4. Subtle ambient cinema backlight behind monitor
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 256;
    glowCanvas.height = 256;
    const gctx = glowCanvas.getContext('2d')!;
    const grad = gctx.createRadialGradient(128, 128, 18, 128, 128, 128);
    grad.addColorStop(0, 'rgba(34, 211, 238, 0.42)');
    grad.addColorStop(0.55, 'rgba(59, 130, 246, 0.16)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 256, 256);

    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    this.backlightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.screenWidthM * 1.35, this.screenHeightM * 1.45),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.backlightMesh.position.set(0, 0, -0.06);
    this.backlightMesh.xb = {pointerEvents: 'none'};
    this.add(this.backlightMesh);

    // 4b. Cinema theater blackout mask behind screen (eliminates distractions around video)
    this.surroundMaskMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 9),
      new THREE.MeshBasicMaterial({
        color: 0x010204,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    this.surroundMaskMesh.position.set(0, 0, -0.09);
    this.surroundMaskMesh.visible = false;
    this.surroundMaskMesh.xb = {pointerEvents: 'none'};
    this.add(this.surroundMaskMesh);

    // 5. On-screen optical touch cursor & contact ring
    this.cursorMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.011, 24),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      })
    );
    this.cursorRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.016, 0.024, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      })
    );
    this.cursorMesh.renderOrder = 20;
    this.cursorRingMesh.renderOrder = 21;
    this.cursorMesh.visible = false;
    this.cursorRingMesh.visible = false;
    this.cursorMesh.xb = {pointerEvents: 'none'};
    this.cursorRingMesh.xb = {pointerEvents: 'none'};
    this.add(this.cursorMesh, this.cursorRingMesh);
  }

  setCurvature(value: number): void {
    const clamped = THREE.MathUtils.clamp(value, 0, 1);
    if (Math.abs(clamped - this.curvature) < 0.001) return;
    this.curvature = clamped;
    if (this.ready) {
      this.applyCurvature(clamped);
    }
  }

  private applyCurvature(curvature: number): void {
    const posAttr = this.screenGeometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const halfW = this.screenWidthM * 0.5;
    const maxBendDepth = curvature * 0.28;

    for (let i = 0; i < arr.length; i += 3) {
      const bx = this.basePositions[i];
      const by = this.basePositions[i + 1];
      const normX = bx / halfW; // -1 .. +1
      // Parabolic-cylindrical curve that keeps center at z=0 and curves edges toward viewer
      const curveZ = normX * normX * maxBendDepth;
      arr[i] = bx;
      arr[i + 1] = by;
      arr[i + 2] = curveZ;
    }
    posAttr.needsUpdate = true;
    this.screenGeometry.computeVertexNormals();

    const edgeZ = maxBendDepth;
    const halfH = this.screenHeightM * 0.5;
    this.bezelTop.position.set(0, halfH + 0.011, edgeZ * 0.5 - 0.006);
    this.bezelBottom.position.set(0, -halfH - 0.015, edgeZ * 0.5 - 0.006);
    this.bezelLeft.position.set(-halfW - 0.011, 0, edgeZ - 0.006);
    this.bezelRight.position.set(halfW + 0.011, 0, edgeZ - 0.006);
  }

  setSharpness(value: number): void {
    this.sharpness = THREE.MathUtils.clamp(value, 0, 1);
    if (this.ready) {
      this.screenMaterial.uniforms.uSharpness.value = this.sharpness;
    }
  }

  setCastPairingInfo(roomCode: string, qrDataUrl: string | null, status: string): void {
    this.castRoomCode = roomCode;
    this.castStatusText = status;
    if (qrDataUrl) {
      const img = new Image();
      img.onload = () => {
        this.castQrImage = img;
        this.canvasDirty = true;
      };
      img.src = qrDataUrl;
    }
    this.canvasDirty = true;
  }

  setConnectedDevice(device: ConnectedDeviceInfo): void {
    this.connectedDevice = device;
    this.canvasDirty = true;
  }

  setCinemaMode(enabled: boolean): void {
    if (this.cinemaMode === enabled) return;
    this.cinemaMode = enabled;
    this.canvasDirty = true;
  }

  isCinemaMode(): boolean {
    return this.cinemaMode;
  }

  setScreenScale(scale: number): void {
    this.targetScale = THREE.MathUtils.clamp(scale, 0.45, 2.5);
    this.canvasDirty = true;
  }

  getScreenScale(): number {
    return this.currentScale;
  }

  openApp(app: AndroidAppDefinition | null): void {
    if (app?.id === 'paint') {
      this.activeApp = null;
      this.setSourceMode('canvas4k');
      this.setCanvasSubView('paint');
      return;
    }
    this.activeApp = app;
    if (this.sourceMode !== 'androidos') {
      this.setSourceMode('androidos');
    } else {
      this.canvasDirty = true;
    }
  }

  setSourceMode(mode: DisplaySourceMode, video?: HTMLVideoElement | null): void {
    this.sourceMode = mode;
    if (!this.ready) return;

    if (mode === 'androidos' || mode === 'canvas4k') {
      this.detachVideoLayer();
      this.activeVideo = null;
      this.screenMaterial.uniforms.uMap.value = this.canvasTexture;
      this.screenMaterial.uniforms.uTexelSize.value.set(
        1 / this.canvasWidth,
        1 / this.canvasHeight
      );
      this.screenMaterial.uniforms.uMirrorX.value = 0.0;
      this.canvasDirty = true;
      return;
    }

    if (video) {
      this.bindVideoElement(video, mode === 'camera');
    } else if (mode === 'phonecast') {
      // Show QR pairing prompt on the 4K canvas while waiting for phone stream
      this.detachVideoLayer();
      this.activeVideo = null;
      this.canvasSubView = 'castinfo';
      this.screenMaterial.uniforms.uMap.value = this.canvasTexture;
      this.screenMaterial.uniforms.uTexelSize.value.set(
        1 / this.canvasWidth,
        1 / this.canvasHeight
      );
      this.screenMaterial.uniforms.uMirrorX.value = 0.0;
      this.canvasDirty = true;
    }
  }

  bindVideoElement(video: HTMLVideoElement, mirrorX = false): void {
    if (this.activeVideo !== video) {
      this.videoTexture?.dispose();
      this.videoTexture = new THREE.VideoTexture(video);
      this.videoTexture.colorSpace = THREE.SRGBColorSpace;
      this.videoTexture.minFilter = THREE.LinearFilter;
      this.videoTexture.magFilter = THREE.LinearFilter;
      this.videoTexture.generateMipmaps = false;

      const renderer = xb.core?.renderer;
      if (renderer && 'capabilities' in renderer) {
        this.videoTexture.anisotropy = Math.min(
          16,
          renderer.capabilities.getMaxAnisotropy()
        );
      }
      this.activeVideo = video;
    }

    this.screenMaterial.uniforms.uMap.value = this.videoTexture;
    const vw = video.videoWidth || TARGET_4K_WIDTH;
    const vh = video.videoHeight || TARGET_4K_HEIGHT;
    this.screenMaterial.uniforms.uTexelSize.value.set(1 / vw, 1 / vh);
    this.screenMaterial.uniforms.uMirrorX.value = mirrorX ? 1.0 : 0.0;

    // Attempt WebXR QuadLayer hardware compositor attachment when inside a headset
    this.tryAttachVideoLayer(video);
  }

  onXRSessionStarted(): void {
    const renderer = xb.core?.renderer;
    const session = renderer?.xr?.getSession?.();
    if (!session || !renderer || !('getContext' in renderer)) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const binding =
      typeof XRWebGLBinding !== 'undefined'
        ? new XRWebGLBinding(session, gl)
        : null;
    this.layerManager.setSession(session, binding, gl);
    const baseLayer = session.renderState?.baseLayer ?? null;
    if (baseLayer) {
      this.layerManager.setBaseLayer(baseLayer);
    }
    if (this.activeVideo) {
      this.tryAttachVideoLayer(this.activeVideo);
    }
  }

  onXRSessionEnded(): void {
    this.detachVideoLayer();
    this.layerManager.setSession(null);
  }

  private tryAttachVideoLayer(video: HTMLVideoElement): void {
    const session = xb.core?.renderer?.xr?.getSession?.();
    const space = xb.core?.renderer?.xr?.getReferenceSpace?.();
    if (!session || !space || !this.layerManager.isSupported()) {
      return;
    }
    if (!video.videoWidth || !video.videoHeight) return;

    if (!this.videoLayer) {
      this.videoLayer = new xb.VideoLayer(this.layerManager);
    }

    this.getWorldPosition(_worldPos);
    this.getWorldQuaternion(_worldQuat);
    this.videoLayerAttached = this.videoLayer.attach(video, session, space, {
      position: _worldPos,
      quaternion: _worldQuat,
      width: this.screenWidthM * this.scale.x,
      height: this.screenHeightM * this.scale.y,
    });
  }

  private detachVideoLayer(): void {
    if (this.videoLayerAttached && this.videoLayer) {
      this.videoLayer.detach();
    }
    this.videoLayerAttached = false;
  }

  clear4KCanvas(): void {
    this.strokes.length = 0;
    this.activeStrokes = {};
    this.canvasDirty = true;
  }

  setCanvasSubView(view: 'paint' | 'calibration' | 'castinfo'): void {
    this.canvasSubView = view;
    this.canvasDirty = true;
  }

  // Native XR Blocks pointer/touch events on the 4K monitor
  onObjectSelectStart(event: xb.SelectEvent): void {
    if (event.surface !== this.screenMesh || !event.intersection?.uv) return;
    const hand: 'left' | 'right' =
      event.source.handedness === 'left' ? 'left' : 'right';
    const id = `xr-${hand}-${event.source.controller?.userData?.id ?? 0}`;
    this.xrPointerPressed[id] = true;
    this.handleScreenPointer(
      id,
      hand,
      event.intersection.uv.x,
      event.intersection.uv.y,
      true,
      true,
      false,
      event.intersection.distance,
      'xr-ray'
    );
    event.stopPropagation();
  }

  onObjectSelecting(event: xb.SelectEvent): void {
    if (event.surface !== this.screenMesh || !event.intersection?.uv) return;
    const hand: 'left' | 'right' =
      event.source.handedness === 'left' ? 'left' : 'right';
    const id = `xr-${hand}-${event.source.controller?.userData?.id ?? 0}`;
    if (!this.xrPointerPressed[id]) return;
    this.handleScreenPointer(
      id,
      hand,
      event.intersection.uv.x,
      event.intersection.uv.y,
      true,
      false,
      false,
      event.intersection.distance,
      'xr-ray'
    );
    event.stopPropagation();
  }

  onObjectSelectEnd(event: xb.SelectEvent): void {
    const hand: 'left' | 'right' =
      event.source.handedness === 'left' ? 'left' : 'right';
    const id = `xr-${hand}-${event.source.controller?.userData?.id ?? 0}`;
    if (this.xrPointerPressed[id]) {
      this.xrPointerPressed[id] = false;
      const uv = event.intersection?.uv;
      this.handleScreenPointer(
        id,
        hand,
        uv?.x ?? 0.5,
        uv?.y ?? 0.5,
        false,
        false,
        true,
        event.intersection?.distance ?? 1,
        'xr-ray'
      );
    }
  }

  onObjectHover(event: xb.HoverEvent): void {
    if (event.surface !== this.screenMesh || !event.intersection?.uv) return;
    this.updateCursorMesh(event.intersection.uv.x, event.intersection.uv.y, false);
  }

  update(): void {
    if (!this.ready) return;
    const dt = Math.min(xb.getDeltaTime(), 0.05);
    const now = performance.now();
    this.fpsCounter++;
    if (now - this.fpsStart >= 500) {
      this.measuredFps = Math.round((this.fpsCounter * 1000) / (now - this.fpsStart));
      this.fpsCounter = 0;
      this.fpsStart = now;
    }

    // Smoothly transition screen chassis & cinema blackout mask
    const targetCinema = this.cinemaMode ? 1 : 0;
    if (Math.abs(this.cinemaBlend - targetCinema) > 0.002) {
      this.cinemaBlend +=
        (targetCinema - this.cinemaBlend) * (1 - Math.exp(-6 * dt));
      if (Math.abs(this.cinemaBlend - targetCinema) <= 0.002) {
        this.cinemaBlend = targetCinema;
      }
      const b = this.cinemaBlend;
      const backMat = this.backlightMesh.material as THREE.MeshBasicMaterial;
      backMat.opacity = 0.75 * (1 - b * 0.94);

      const maskMat = this.surroundMaskMesh.material as THREE.MeshBasicMaterial;
      maskMat.opacity = b * 0.96;
      this.surroundMaskMesh.visible = b > 0.01;

      this.bezelMaterial.roughness = 0.24 + b * 0.7;
      this.bezelMaterial.metalness = 0.85 * (1 - b * 0.85);
      this.trimMaterial.roughness = 0.35 + b * 0.6;
      this.trimMaterial.metalness = 0.72 * (1 - b * 0.85);
      this.screenMaterial.uniforms.uBrightness.value = 1.0 + b * 0.06;
    }

    // Update WebXR QuadLayer if active and keep pose synced if screen moved
    if (this.videoLayerAttached && this.videoLayer) {
      if (this.activeVideo) {
        this.getWorldPosition(_worldPos);
        if (_worldPos.distanceToSquared(_lastLayerPos) > 0.0004) {
          _lastLayerPos.copy(_worldPos);
          this.tryAttachVideoLayer(this.activeVideo);
        }
      }
      const frame = xb.core?.renderer?.xr?.getFrame?.();
      if (frame) {
        this.videoLayer.update(frame);
      }
    }

    // Keep video texel size synced if video dimensions arrive asynchronously
    if (
      this.activeVideo &&
      this.activeVideo.videoWidth > 0 &&
      this.activeVideo.videoHeight > 0
    ) {
      const texel = this.screenMaterial.uniforms.uTexelSize.value as THREE.Vector2;
      const expectedX = 1 / this.activeVideo.videoWidth;
      if (Math.abs(texel.x - expectedX) > 1e-6) {
        texel.set(expectedX, 1 / this.activeVideo.videoHeight);
        this.tryAttachVideoLayer(this.activeVideo);
      }
    }

    // Smooth thumb-index finger caliper & two-hand pinch-zoom scaling
    this.processThumbIndexZoom(dt);

    // Process high-precision optical hand-touch rays from CameraTouchSensor
    this.processOpticalHandTouches();

    // Update touch ripples & redraw 4K canvas on demand
    if (this.ripples.length > 0) {
      const dt = xb.getDeltaTime();
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        this.ripples[i].age += dt;
        if (this.ripples[i].age > 0.55) {
          this.ripples.splice(i, 1);
        }
      }
      this.canvasDirty = true;
    }

    if (
      this.sourceMode === 'androidos' ||
      this.sourceMode === 'canvas4k' ||
      (this.sourceMode === 'phonecast' && !this.activeVideo)
    ) {
      // Immediate redraw on interaction/zoom, or gentle 1.5s refresh for clock/FPS
      if (this.canvasDirty || now - this.lastCanvasRedrawMs > 1500) {
        this.redraw4KCanvas(false);
        this.lastCanvasRedrawMs = now;
        this.canvasDirty = false;
      }
    }
  }

  private processThumbIndexZoom(dt: number): void {
    const left = this.touchSensor?.handsState[0];
    const right = this.touchSensor?.handsState[1];
    const twoHandPinch = Boolean(
      left?.active && right?.active && left.pinching && right.pinching
    );

    if (twoHandPinch && left && right) {
      const handDist = Math.max(0.06, left.tipWorld.distanceTo(right.tipWorld));
      if (this.zoomMode !== 'two-hand') {
        this.zoomMode = 'two-hand';
        this.twoHandAnchorDist = handDist;
        this.twoHandAnchorScale = this.currentScale;
        this.zoomHoldFrames = 0;
      } else {
        const ratio = handDist / Math.max(0.06, this.twoHandAnchorDist);
        this.targetScale = THREE.MathUtils.clamp(
          this.twoHandAnchorScale * ratio,
          0.45,
          2.5
        );
      }
      this.zoomActive = true;
    } else {
      const zoomHand =
        right?.active && right.zoomPose
          ? right
          : left?.active && left.zoomPose
            ? left
            : null;

      if (zoomHand) {
        this.zoomHoldFrames++;
        if (this.zoomHoldFrames >= 2) {
          if (this.zoomMode !== 'single-hand') {
            this.zoomMode = 'single-hand';
            this.zoomAnchorRatio = zoomHand.thumbIndexRatio;
            this.zoomAnchorScale = this.currentScale;
          } else {
            const delta = zoomHand.thumbIndexRatio - this.zoomAnchorRatio;
            if (Math.abs(delta) > 0.025) {
              const adj = delta > 0 ? delta - 0.025 : delta + 0.025;
              this.targetScale = THREE.MathUtils.clamp(
                this.zoomAnchorScale * Math.exp(adj * 1.15),
                0.45,
                2.5
              );
            }
          }
          this.zoomActive = true;
        } else {
          this.zoomActive = false;
        }
      } else {
        this.zoomMode = 'none';
        this.zoomHoldFrames = 0;
        this.zoomActive = false;

        // Keep synced if user resized via XR Blocks built-in corner handle
        if (Math.abs(this.scale.x - this.currentScale) > 0.015) {
          this.currentScale = THREE.MathUtils.clamp(this.scale.x, 0.45, 2.5);
          this.targetScale = this.currentScale;
        }
      }
    }

    if (Math.abs(this.targetScale - this.currentScale) > 0.001) {
      const prevPct = Math.round(this.currentScale * 100);
      this.currentScale +=
        (this.targetScale - this.currentScale) * (1 - Math.exp(-12 * dt));
      if (Math.abs(this.targetScale - this.currentScale) <= 0.001) {
        this.currentScale = this.targetScale;
      }
      this.scale.setScalar(this.currentScale);
      const nextPct = Math.round(this.currentScale * 100);
      if (nextPct !== prevPct) {
        this.canvasDirty = true;
      }
      if (
        this.videoLayerAttached &&
        this.activeVideo &&
        Math.abs(this.currentScale - this.lastLayerScale) > 0.02
      ) {
        this.lastLayerScale = this.currentScale;
        this.tryAttachVideoLayer(this.activeVideo);
      }
    }
  }

  private processOpticalHandTouches(): void {
    if (!this.touchSensor) return;
    let anyTouching = false;
    let cursorUpdated = false;

    this.getWorldPosition(_worldPos);
    this.getWorldQuaternion(_worldQuat);
    _invQuat.copy(_worldQuat).invert();
    const directThresh = this.touchSensor.getDirectTouchThreshold();

    for (let h = 0; h < this.touchSensor.handsState.length; h++) {
      const hand: HandRayState = this.touchSensor.handsState[h];
      const key = `cam-${hand.hand}`;

      if (!hand.active || this.zoomActive || hand.zoomPose) {
        if (this.prevTouchPressed[key]) {
          this.prevTouchPressed[key] = false;
          this.activeStrokes[key] = null;
        }
        continue;
      }

      // 1. Check direct spatial fingertip-to-screen proximity touch
      _localTip.copy(hand.tipWorld).sub(_worldPos).applyQuaternion(_invQuat);
      const halfW = (this.screenWidthM * this.scale.x) * 0.5;
      const halfH = (this.screenHeightM * this.scale.y) * 0.5;
      const inBounds =
        Math.abs(_localTip.x) <= halfW && Math.abs(_localTip.y) <= halfH;
      const distToSurface = Math.abs(_localTip.z);

      if (inBounds && distToSurface <= directThresh) {
        const uvX = (_localTip.x + halfW) / (2 * halfW);
        const uvY = (_localTip.y + halfH) / (2 * halfH);
        const pressed = distToSurface <= 0.025 || hand.pinching;
        const wasPressed = Boolean(this.prevTouchPressed[key]);
        this.prevTouchPressed[key] = pressed;
        anyTouching = anyTouching || pressed;
        if (!cursorUpdated) {
          this.updateCursorMesh(uvX, uvY, pressed);
          cursorUpdated = true;
        }
        this.handleScreenPointer(
          key,
          hand.hand,
          uvX,
          uvY,
          pressed,
          pressed && !wasPressed,
          !pressed && wasPressed,
          distToSurface,
          'direct-touch'
        );
        continue;
      }

      // 2. Otherwise use precision fingertip raycast against the curved 4K screen mesh
      _raycaster.set(hand.rayOrigin, hand.rayDir);
      const hits = _raycaster.intersectObject(this.screenMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        const uvX = hits[0].uv.x;
        const uvY = hits[0].uv.y;
        const pressed = hand.pinching;
        const wasPressed = Boolean(this.prevTouchPressed[key]);
        this.prevTouchPressed[key] = pressed;
        anyTouching = anyTouching || pressed;
        if (!cursorUpdated) {
          this.updateCursorMesh(uvX, uvY, pressed);
          cursorUpdated = true;
        }
        this.handleScreenPointer(
          key,
          hand.hand,
          uvX,
          uvY,
          pressed,
          pressed && !wasPressed,
          !pressed && wasPressed,
          hits[0].distance,
          'laser-pinch'
        );
      } else if (this.prevTouchPressed[key]) {
        this.prevTouchPressed[key] = false;
        this.activeStrokes[key] = null;
      }
    }

    this.touchSensor.touchingScreen = anyTouching;
    if (!cursorUpdated && !Object.values(this.xrPointerPressed).some(Boolean)) {
      this.cursorMesh.visible = false;
      this.cursorRingMesh.visible = false;
    }
  }

  private updateCursorMesh(uvX: number, uvY: number, pressed: boolean): void {
    const x = (uvX - 0.5) * this.screenWidthM;
    const y = (uvY - 0.5) * this.screenHeightM;
    const normX = x / (this.screenWidthM * 0.5);
    const z = normX * normX * (this.curvature * 0.28) + 0.008;

    this.cursorMesh.position.set(x, y, z);
    this.cursorRingMesh.position.set(x, y, z + 0.001);
    // Tangent normal alignment for curved screen (zero allocation)
    _targetScreenNormal.set(-normX * this.curvature * 0.4, 0, 1).normalize();
    _worldLookTarget.set(x, y, z).add(_targetScreenNormal);
    this.localToWorld(_worldLookTarget);
    this.cursorMesh.lookAt(_worldLookTarget);
    this.cursorRingMesh.quaternion.copy(this.cursorMesh.quaternion);

    const mat = this.cursorMesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(pressed ? 0x10b981 : 0x22d3ee);
    this.cursorMesh.scale.setScalar(pressed ? 1.35 : 1.0);
    this.cursorRingMesh.scale.setScalar(pressed ? 0.78 : 1.15);
    this.cursorMesh.visible = true;
    this.cursorRingMesh.visible = true;
  }

  private handleScreenPointer(
    pointerId: string,
    hand: 'left' | 'right',
    uvX: number,
    uvY: number,
    pressed: boolean,
    justPressed: boolean,
    justReleased: boolean,
    distanceMeters: number,
    mode: 'direct-touch' | 'laser-pinch' | 'xr-ray'
  ): void {
    const px = THREE.MathUtils.clamp(uvX, 0, 1) * this.canvasWidth;
    const py = (1 - THREE.MathUtils.clamp(uvY, 0, 1)) * this.canvasHeight;

    this.onPointerOutput?.({
      hand,
      uvX,
      uvY,
      pressed,
      justPressed,
      justReleased,
      confidence: 0.98,
      distanceMeters,
      mode,
    });

    if (justPressed) {
      this.ripples.push({x: px, y: py, age: 0, color: this.activeBrushColor});
      xb.core?.sound?.soundSynthesizer?.playPresetTone?.('CLICK');

      const scaleX = this.canvasWidth / TARGET_4K_WIDTH;
      const scaleY = this.canvasHeight / TARGET_4K_HEIGHT;
      const cx = px / scaleX;
      const cy = py / scaleY;

      if (this.sourceMode === 'androidos') {
        this.handleAndroidOSClick(cx, cy);
        return;
      }

      // Check 4K canvas tab clicks & brush palette clicks
      if (this.sourceMode === 'canvas4k') {
        for (const tab of this.tabRects) {
          if (cx >= tab.x && cx <= tab.x + tab.w && cy >= tab.y && cy <= tab.y + tab.h) {
            this.canvasSubView = tab.id;
            this.canvasDirty = true;
            return;
          }
        }

        // Brush color swatches along top-right of 4K toolbar
        for (let i = 0; i < this.brushPalette.length; i++) {
          const sx = 2480 + i * 150;
          const sy = 235;
          if (Math.hypot(cx - sx, cy - sy) <= 56) {
            this.activeBrushColor = this.brushPalette[i];
            this.canvasDirty = true;
            return;
          }
        }

        // Clear button on 4K canvas
        if (cx >= 3320 && cx <= 3660 && cy >= 180 && cy <= 290) {
          this.clear4KCanvas();
          return;
        }
      }
    }

    if (this.sourceMode === 'canvas4k' && this.canvasSubView === 'paint') {
      if (justPressed) {
        const stroke = {color: this.activeBrushColor, points: [{x: px, y: py}]};
        this.strokes.push(stroke);
        if (this.strokes.length > 240) this.strokes.shift();
        this.activeStrokes[pointerId] = stroke;
        this.canvasDirty = true;
      } else if (pressed && this.activeStrokes[pointerId]) {
        const pts = this.activeStrokes[pointerId]!.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(px - last.x, py - last.y) >= 6) {
          pts.push({x: px, y: py});
          this.canvasDirty = true;
        }
      } else if (justReleased) {
        this.activeStrokes[pointerId] = null;
      }
    }
  }

  private redraw4KCanvas(_force: boolean): void {
    const ctx = this.ctx4k;
    const W = this.canvasWidth;
    const H = this.canvasHeight;
    const sx = W / TARGET_4K_WIDTH;
    const sy = H / TARGET_4K_HEIGHT;

    ctx.save();
    ctx.scale(sx, sy);

    // Deep OLED obsidian gradient background (pure #000000 in Cinema Mode)
    if (this.cinemaMode) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TARGET_4K_WIDTH, TARGET_4K_HEIGHT);
    } else {
      const bg = ctx.createLinearGradient(0, 0, TARGET_4K_WIDTH, TARGET_4K_HEIGHT);
      bg.addColorStop(0, '#040814');
      bg.addColorStop(0.5, '#071124');
      bg.addColorStop(1, '#050915');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, TARGET_4K_WIDTH, TARGET_4K_HEIGHT);

      // Subtle 4K precision reference grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= TARGET_4K_WIDTH; x += 160) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, TARGET_4K_HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y <= TARGET_4K_HEIGHT; y += 160) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(TARGET_4K_WIDTH, y);
        ctx.stroke();
      }
    }

    const sensorStats = this.touchSensor?.getTelemetry();
    const sensorLabel =
      sensorStats?.activeSource === 'webxr-hands'
        ? 'XR HANDS ACTIVE'
        : sensorStats?.activeSource === 'mediapipe-camera'
          ? `CAMERA SENSOR (${sensorStats.latencyMs}ms)`
          : 'TOUCH READY';

    if (this.sourceMode === 'androidos') {
      this.drawAndroidSpatialOS(ctx, W, H, sensorLabel);
    } else {
      // Top 4K Header Bar
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(120, 48, 3600, 108);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(120, 48, 3600, 108);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 48px "Google Sans", Arial, sans-serif';
      ctx.fillText('HOLOSCREEN 4K UHD', 175, 118);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 36px "Google Sans", Arial, sans-serif';
      ctx.fillText(
        `${W}×${H} • ${this.measuredFps} FPS • ${sensorLabel}`,
        1880,
        115
      );

      // Navigation Tabs
      for (const tab of this.tabRects) {
        const active =
          this.sourceMode === 'phonecast'
            ? tab.id === 'castinfo'
            : this.canvasSubView === tab.id;
        ctx.fillStyle = active ? 'rgba(14, 165, 233, 0.28)' : 'rgba(15, 23, 42, 0.8)';
        ctx.strokeStyle = active ? '#38bdf8' : 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = active ? 4 : 2;
        ctx.beginPath();
        ctx.roundRect(tab.x, tab.y, tab.w, tab.h, 22);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = active ? '#ffffff' : '#cbd5e1';
        ctx.font = 'bold 34px "Google Sans", Arial, sans-serif';
        ctx.fillText(tab.label, tab.x + 42, tab.y + 68);
      }

      // Active Content View
      const effectiveView =
        this.sourceMode === 'phonecast' ? 'castinfo' : this.canvasSubView;

      if (effectiveView === 'paint') {
      // Brush Swatches & Clear Button
      for (let i = 0; i < this.brushPalette.length; i++) {
        const cx = 2480 + i * 150;
        const cy = 235;
        ctx.fillStyle = this.brushPalette[i];
        ctx.beginPath();
        ctx.arc(cx, cy, 42, 0, Math.PI * 2);
        ctx.fill();
        if (this.activeBrushColor === this.brushPalette[i]) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(cx, cy, 52, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.fillStyle = 'rgba(239, 68, 68, 0.24)';
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(3320, 180, 340, 110, 22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 34px "Google Sans", Arial, sans-serif';
      ctx.fillText('Clear 4K', 3415, 248);

      // Paint Area Frame
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 4;
      ctx.strokeRect(180, 340, 3480, 1680);

      if (this.strokes.length === 0) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
        ctx.font = '600 56px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          'Pinch or Touch with Camera Hand Sensor to Draw at True 4K',
          860,
          1120
        );
        ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.font = '400 40px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          'ارسم بيدك مباشرة أمام الكاميرا أو باستخدام حساسات اللمس بدقة 4K فائقة السرعة',
          960,
          1210
        );
      }

      // Draw crisp 4K user strokes
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const stroke of this.strokes) {
        if (stroke.points.length < 2) continue;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x / sx, stroke.points[0].y / sy);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x / sx, stroke.points[i].y / sy);
        }
        ctx.stroke();
      }
      } else if (effectiveView === 'calibration') {
        this.draw4KCalibrationPattern(ctx);
      } else {
        this.drawPhoneCastPairingView(ctx);
      }
    }

    // Touch Ripples
    for (const r of this.ripples) {
      const progress = r.age / 0.55;
      const radius = 28 + progress * 150;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, 1 - progress);
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(r.x / sx, r.y / sy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
    this.canvasTexture.needsUpdate = true;
  }

  private draw4KCalibrationPattern(ctx: CanvasRenderingContext2D): void {
    // 4K Sharpness Checkerboard + Color Gamut + Fine Pixel Lines
    ctx.fillStyle = '#0b1324';
    ctx.fillRect(180, 340, 3480, 1680);

    // 10-step luminance ramp
    for (let i = 0; i < 10; i++) {
      const v = Math.round((i / 9) * 255);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(240 + i * 336, 400, 320, 180);
    }

    // Vibrant HDR-style color gamut bars
    const gamut = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899'];
    for (let i = 0; i < gamut.length; i++) {
      ctx.fillStyle = gamut[i];
      ctx.fillRect(240 + i * 420, 620, 400, 220);
    }

    // Ultra-fine 1px / 2px / 4px 4K resolution test lines
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 42px "Google Sans", Arial, sans-serif';
    ctx.fillText('3840 × 2160 SUBPIXEL SHARPNESS & LINE PAIR MATRIX', 240, 930);

    for (let block = 0; block < 4; block++) {
      const bx = 240 + block * 850;
      const spacing = (block + 1) * 3;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, block + 1);
      for (let x = bx; x < bx + 780; x += spacing * 2) {
        ctx.beginPath();
        ctx.moveTo(x, 970);
        ctx.lineTo(x, 1460);
        ctx.stroke();
      }
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 34px monospace';
      ctx.fillText(`${spacing}px PITCH`, bx, 1525);
    }

    // Micro-typography readability test
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '400 28px monospace';
    ctx.fillText(
      '4K MICRO-TEXT TEST (28px @ 3840x2160): ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 — اختبار دقة النص العربي 4K',
      240,
      1660
    );
    ctx.font = '400 20px monospace';
    ctx.fillText(
      '4K ULTRA-MICRO TEST (20px @ 3840x2160): Contrast-Adaptive Sharpening + Native XR Composition Layer Support Enabled.',
      240,
      1730
    );
  }

  private drawPhoneCastPairingView(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(240, 380, 3360, 1560, 42);
    ctx.fill();
    ctx.stroke();

    // QR Code Card on left
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(380, 520, 920, 920, 36);
    ctx.fill();

    if (this.castQrImage) {
      ctx.drawImage(this.castQrImage, 420, 560, 840, 840);
    }

    // Instructions on right
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 64px "Google Sans", Arial, sans-serif';
    ctx.fillText('WIRELESS PHONE SCREEN CAST', 1460, 620);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 54px "Google Sans", Arial, sans-serif';
    ctx.fillText('1. امسح رمز QR بكاميرا التلفون لمشاركة الشاشة فوراً', 1460, 760);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '400 42px "Google Sans", Arial, sans-serif';
    ctx.fillText('Scan the QR code with your phone camera, or open:', 1460, 860);

    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 42px monospace';
    ctx.fillText(`${window.location.origin}/?cast=${this.castRoomCode}`, 1460, 950);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 46px "Google Sans", Arial, sans-serif';
    ctx.fillText(`ROOM CODE: ${this.castRoomCode}`, 1460, 1110);

    ctx.fillStyle = '#34d399';
    ctx.font = '500 42px "Google Sans", Arial, sans-serif';
    ctx.fillText(`Status: ${this.castStatusText}`, 1460, 1240);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '400 38px "Google Sans", Arial, sans-serif';
    ctx.fillText(
      '• Supports WebRTC 4K 60fps direct peer-to-peer stream + touch laser feedback',
      1460,
      1380
    );
  }

  private handleAndroidOSClick(cx: number, cy: number): void {
    // 1. Top Status Bar Connect Phone Pill
    if (cx >= 1860 && cx <= 2780 && cy >= 54 && cy <= 138) {
      this.onConnectDeviceRequested?.();
      return;
    }

    // 2. Android Bottom Navigation Bar (Back, Home, 4K Paint)
    if (cy >= 1925 && cy <= 2035) {
      if (cx >= 1120 && cx <= 1580) {
        this.activeApp = null;
        this.canvasDirty = true;
        return;
      }
      if (cx >= 1690 && cx <= 2150) {
        this.activeApp = null;
        this.canvasDirty = true;
        return;
      }
      if (cx >= 2260 && cx <= 2720) {
        this.activeApp = null;
        this.setSourceMode('canvas4k');
        this.setCanvasSubView('paint');
        return;
      }
    }

    if (this.activeApp) {
      // Close App button
      if (cx >= 3310 && cx <= 3540 && cy >= 235 && cy <= 335) {
        this.activeApp = null;
        this.canvasDirty = true;
        return;
      }
      // Open Interactive App button
      if (cx >= 420 && cx <= 1800 && cy >= 1460 && cy <= 1620) {
        this.onLaunchApp?.(this.activeApp, 'web');
        return;
      }
      // Launch on Connected Phone / Connect Phone button
      if (cx >= 1960 && cx <= 3340 && cy >= 1460 && cy <= 1620) {
        if (this.connectedDevice?.connected) {
          this.onLaunchApp?.(this.activeApp, 'phone');
        } else {
          this.onConnectDeviceRequested?.();
        }
        return;
      }
      return;
    }

    // 3. Hero Banner Connect / Mirror Phone button
    if (cx >= 3040 && cx <= 3600 && cy >= 196 && cy <= 316) {
      this.onConnectDeviceRequested?.();
      return;
    }

    // 4. 4x3 Android Apps Grid hit test
    const startX = 240;
    const startY = 390;
    const cellW = 810;
    const cellH = 470;
    const gapX = 40;
    const gapY = 36;

    for (let i = 0; i < ANDROID_APPS.length; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = startX + col * (cellW + gapX);
      const y = startY + row * (cellH + gapY);
      if (cx >= x && cx <= x + cellW && cy >= y && cy <= y + cellH) {
        const app = ANDROID_APPS[i];
        this.openApp(app);
        if (app.id !== 'paint') {
          this.onLaunchApp?.(
            app,
            this.connectedDevice?.connected ? 'phone' : 'web'
          );
        }
        return;
      }
    }
  }

  private drawAndroidSpatialOS(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    sensorLabel: string
  ): void {
    // 1. Top Android Status Bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.beginPath();
    ctx.roundRect(120, 40, 3600, 112, 28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const clock = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 44px "Google Sans", Arial, sans-serif';
    ctx.fillText(`ANDROID SPATIAL OS  •  ${clock}`, 175, 112);

    // Connect / Recognized Phone Pill
    const isConnected = Boolean(this.connectedDevice?.connected);
    ctx.fillStyle = isConnected
      ? 'rgba(16, 185, 129, 0.24)'
      : 'rgba(14, 165, 233, 0.25)';
    ctx.strokeStyle = isConnected ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(1860, 54, 920, 84, 42);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isConnected ? '#a7f3d0' : '#e0f2fe';
    ctx.font = 'bold 34px "Google Sans", Arial, sans-serif';
    if (isConnected && this.connectedDevice) {
      const bat =
        this.connectedDevice.batteryLevel !== null
          ? ` • ${this.connectedDevice.batteryLevel}%`
          : '';
      ctx.fillText(
        `📱 ${this.connectedDevice.deviceLabel}${bat}`.slice(0, 34),
        1905,
        108
      );
    } else {
      ctx.fillText('🔗 Connect Phone / اتصال بالهاتف', 1935, 108);
    }

    const scalePct = Math.round(this.currentScale * 100);
    ctx.fillStyle = this.zoomActive ? '#facc15' : '#94a3b8';
    ctx.font = '500 32px "Google Sans", Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${W}×${H} • ${scalePct}% • ${this.measuredFps} FPS • ${sensorLabel}`,
      3670,
      108
    );
    ctx.textAlign = 'left';

    if (this.activeApp) {
      this.drawAndroidAppWindow(ctx, this.activeApp);
    } else {
      // 2. Device Recognition & Quick Pair Hero Strip
      ctx.fillStyle = isConnected
        ? 'rgba(6, 78, 59, 0.42)'
        : 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = isConnected
        ? 'rgba(52, 211, 153, 0.45)'
        : 'rgba(56, 189, 248, 0.3)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(180, 178, 3480, 156, 30);
      ctx.fill();
      ctx.stroke();

      if (isConnected && this.connectedDevice) {
        const resInfo =
          this.connectedDevice.screenWidth > 0
            ? ` • ${this.connectedDevice.screenWidth}×${this.connectedDevice.screenHeight}`
            : '';
        const batInfo =
          this.connectedDevice.batteryLevel !== null
            ? ` • 🔋 ${this.connectedDevice.batteryLevel}%`
            : '';
        ctx.fillStyle = '#34d399';
        ctx.font = 'bold 42px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          `✓ تم التعرف على الجهاز: ${this.connectedDevice.deviceLabel}`,
          240,
          242
        );
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '400 32px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          `${this.connectedDevice.osName} (${this.connectedDevice.browserName})${resInfo}${batInfo} • Via ${this.connectedDevice.connectedVia.toUpperCase()}`,
          240,
          298
        );
      } else {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 42px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          'تطبيقات أندرويد 4K الجاهزة (يوتيوب • جوجل • فيسبوك • واتساب • خرائط)',
          240,
          242
        );
        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 32px "Google Sans", Arial, sans-serif';
        ctx.fillText(
          'اضغط على أي تطبيق لتشغيله فوراً أو اضغط "اتصال بالهاتف" لربط جهازك الأندرويد والتعرف عليه',
          240,
          298
        );
      }

      // Hero Connect Button
      ctx.fillStyle = isConnected ? '#10b981' : '#0ea5e9';
      ctx.beginPath();
      ctx.roundRect(3040, 196, 560, 120, 26);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "Google Sans", Arial, sans-serif';
      ctx.fillText(
        isConnected ? 'عرض شاشة الهاتف 4K' : 'اتصال بالهاتف / USB',
        3120,
        268
      );

      // 3. 4x3 Android Apps Grid
      const startX = 240;
      const startY = 390;
      const cellW = 810;
      const cellH = 470;
      const gapX = 40;
      const gapY = 36;

      for (let i = 0; i < ANDROID_APPS.length; i++) {
        const app = ANDROID_APPS[i];
        const col = i % 4;
        const row = Math.floor(i / 4);
        const x = startX + col * (cellW + gapX);
        const y = startY + row * (cellH + gapY);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x, y, cellW, cellH, 34);
        ctx.fill();
        ctx.stroke();

        // App icon gradient badge
        const iconGrad = ctx.createLinearGradient(x + 60, y + 60, x + 230, y + 230);
        iconGrad.addColorStop(0, app.primaryColor);
        iconGrad.addColorStop(1, app.secondaryColor);
        ctx.fillStyle = iconGrad;
        ctx.beginPath();
        ctx.roundRect(x + 60, y + 58, 172, 172, 42);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 84px "Google Sans", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(app.glyph, x + 146, y + 174);
        ctx.textAlign = 'left';

        // Category pill
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.roundRect(x + 265, y + 72, 230, 56, 28);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 28px "Google Sans", Arial, sans-serif';
        ctx.fillText(app.category.toUpperCase(), x + 295, y + 110);

        // App Name + Arabic Name
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 46px "Google Sans", Arial, sans-serif';
        ctx.fillText(app.name, x + 60, y + 312);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '600 34px "Google Sans", Arial, sans-serif';
        ctx.fillText(app.arabicName, x + 60, y + 368);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 26px "Google Sans", Arial, sans-serif';
        ctx.fillText(app.description.slice(0, 42), x + 60, y + 422);
      }
    }

    // 4. Bottom Android Spatial Navigation Bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(1060, 1920, 1720, 120, 60);
    ctx.fill();
    ctx.stroke();

    const navButtons = [
      {x: 1120, label: '◁  رجوع / Back'},
      {x: 1690, label: '○  الرئيسية / Home'},
      {x: 2260, label: '✎  الرسم 4K Paint'},
    ];
    for (const btn of navButtons) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.beginPath();
      ctx.roundRect(btn.x, 1936, 460, 88, 44);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 34px "Google Sans", Arial, sans-serif';
      ctx.fillText(btn.label, btn.x + 68, 1992);
    }
  }

  private drawAndroidAppWindow(
    ctx: CanvasRenderingContext2D,
    app: AndroidAppDefinition
  ): void {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = app.primaryColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(240, 200, 3360, 1650, 46);
    ctx.fill();
    ctx.stroke();

    // Window title bar gradient
    const headerGrad = ctx.createLinearGradient(240, 200, 3600, 420);
    headerGrad.addColorStop(0, app.primaryColor);
    headerGrad.addColorStop(1, app.secondaryColor);
    ctx.fillStyle = headerGrad;
    ctx.beginPath();
    ctx.roundRect(240, 200, 3360, 220, [46, 46, 0, 0]);
    ctx.fill();

    // App Icon
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.roundRect(310, 235, 150, 150, 36);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 80px "Google Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(app.glyph, 385, 340);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px "Google Sans", Arial, sans-serif';
    ctx.fillText(`${app.name} — ${app.arabicName}`, 510, 305);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '400 34px monospace';
    ctx.fillText(`${app.packageName} • ${app.webUrl}`, 510, 368);

    // Close X button
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    ctx.roundRect(3310, 240, 230, 96, 24);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px "Google Sans", Arial, sans-serif';
    ctx.fillText('✕ Close', 3355, 300);

    // App body card
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 52px "Google Sans", Arial, sans-serif';
    ctx.fillText(app.description, 420, 620);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 38px "Google Sans", Arial, sans-serif';
    ctx.fillText(
      `Android Intent: ${app.androidIntentUrl}`,
      420,
      730
    );

    if (this.connectedDevice?.connected) {
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 42px "Google Sans", Arial, sans-serif';
      ctx.fillText(
        `✓ الهاتف المتصل: ${this.connectedDevice.deviceLabel} (${this.connectedDevice.osName}) جاهز لاستقبال أمر التشغيل`,
        420,
        900
      );
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 40px "Google Sans", Arial, sans-serif';
      ctx.fillText(
        'يمكنك تشغيل التطبيق مباشرة الآن داخل المتصفح أو ربط هاتفك الأندرويد لبث التطبيق على شاشة 4K',
        420,
        900
      );
    }

    // Action Button 1: Open Interactive App
    ctx.fillStyle = app.primaryColor;
    ctx.beginPath();
    ctx.roundRect(420, 1460, 1380, 160, 32);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px "Google Sans", Arial, sans-serif';
    ctx.fillText('▶ تشغيل التطبيق التفاعلي الآن', 690, 1555);

    // Action Button 2: Launch on Connected Phone / Connect Phone
    ctx.fillStyle = this.connectedDevice?.connected ? '#10b981' : '#0284c7';
    ctx.beginPath();
    ctx.roundRect(1960, 1460, 1380, 160, 32);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px "Google Sans", Arial, sans-serif';
    ctx.fillText(
      this.connectedDevice?.connected
        ? '📱 فتح وبث التطبيق من الهاتف المتصل'
        : '🔗 اتصال بهاتف أندرويد والتعرف عليه',
      2210,
      1555
    );
  }

  getTelemetry(): DisplayTelemetry {
    return {
      mode: this.sourceMode,
      widthPx: this.activeVideo?.videoWidth || this.canvasWidth,
      heightPx: this.activeVideo?.videoHeight || this.canvasHeight,
      usingXRLayer: this.videoLayerAttached,
      curvature: this.curvature,
      sharpness: this.sharpness,
      fps: this.measuredFps,
      activeAppName: this.activeApp?.name ?? null,
      cinemaMode: this.cinemaMode,
      scalePercent: Math.round(this.currentScale * 100),
    };
  }

  dispose(): void {
    this.detachVideoLayer();
    this.videoTexture?.dispose();
    this.canvasTexture.dispose();
    this.screenGeometry.dispose();
    this.screenMaterial.dispose();
    this.bezelTop.geometry.dispose();
    this.bezelBottom.geometry.dispose();
    this.bezelLeft.geometry.dispose();
    this.bezelRight.geometry.dispose();
    this.bezelMaterial.dispose();
    this.grabHandle.geometry.dispose();
    this.trimMaterial.dispose();
    this.backlightMesh.geometry.dispose();
    (this.backlightMesh.material as THREE.Material).dispose();
    this.surroundMaskMesh.geometry.dispose();
    (this.surroundMaskMesh.material as THREE.Material).dispose();
    this.cursorMesh.geometry.dispose();
    (this.cursorMesh.material as THREE.Material).dispose();
    this.cursorRingMesh.geometry.dispose();
    (this.cursorRingMesh.material as THREE.Material).dispose();
  }
}
