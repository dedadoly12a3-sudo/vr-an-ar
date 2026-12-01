import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import * as THREE from 'three';
import * as xb from 'xrblocks';

import {OneEuroFilter3D} from '../filters/OneEuroFilter.ts';
import type {SensorTelemetry, TouchSensorSource} from '../types.ts';

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm';
const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const JOINTS_PER_HAND = 21;
const MAX_HANDS = 2;
const TOTAL_JOINTS = JOINTS_PER_HAND * MAX_HANDS;
const TOTAL_BONES = HAND_CONNECTIONS.length * MAX_HANDS;

const WEBXR_JOINT_ORDER: readonly xb.JointName[] = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip',
];

const PINCH_RATIO_ON = 0.34;
const PINCH_RATIO_OFF = 0.48;
const DIRECT_TOUCH_THRESHOLD_M = 0.055;

export interface HandRayState {
  active: boolean;
  hand: 'left' | 'right';
  tipWorld: THREE.Vector3;
  thumbWorld: THREE.Vector3;
  wristWorld: THREE.Vector3;
  rayOrigin: THREE.Vector3;
  rayDir: THREE.Vector3;
  pinching: boolean;
  justPinched: boolean;
  justReleased: boolean;
  pinchStrength: number;
  thumbIndexRatio: number;
  zoomPose: boolean;
  confidence: number;
}

// Pre-allocated scratch math helpers (zero GC inside update)
const _dummy = new THREE.Object3D();
const _camPos = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();

/**
 * Dual-source optical & WebXR hand touch sensor.
 * Uses MediaPipe GPU HandLandmarker from the live camera feed AND seamlessly
 * elevates to native 25-joint WebXR hands inside an XR headset.
 */
export class CameraTouchSensor extends xb.Script {
  enabled = true;
  mirrorCameraX = true;
  sensitivity = 1.0;
  handZoomLocked = false;

  private handLandmarker: HandLandmarker | null = null;
  private loadingModel = false;
  private cameraVideo: HTMLVideoElement | null = null;
  private ownedStream: MediaStream | null = null;
  private lastVideoTime = -1;
  private activeSource: TouchSensorSource = 'none';
  private cameraError: string | null = null;
  private cameraStarting = false;
  private lastLatencyMs = 0;

  // Per-hand smoothing filters & state
  private readonly tipFilters: [OneEuroFilter3D, OneEuroFilter3D] = [
    new OneEuroFilter3D(1.8, 0.12),
    new OneEuroFilter3D(1.8, 0.12),
  ];
  private readonly thumbFilters: [OneEuroFilter3D, OneEuroFilter3D] = [
    new OneEuroFilter3D(1.8, 0.12),
    new OneEuroFilter3D(1.8, 0.12),
  ];
  private readonly wristFilters: [OneEuroFilter3D, OneEuroFilter3D] = [
    new OneEuroFilter3D(1.4, 0.08),
    new OneEuroFilter3D(1.4, 0.08),
  ];

  readonly handsState: [HandRayState, HandRayState] = [
    this.createEmptyHandState('left'),
    this.createEmptyHandState('right'),
  ];

  private readonly jointPositions: THREE.Vector3[] = Array.from(
    {length: TOTAL_JOINTS},
    () => new THREE.Vector3()
  );
  private readonly jointVisible: boolean[] = new Array(TOTAL_JOINTS).fill(false);

  // 3D Visualization rig (zero-allocation InstancedMesh + LineSegments + laser cursors)
  private jointInstancedMesh!: THREE.InstancedMesh;
  private boneLines!: THREE.LineSegments;
  private bonePositions!: Float32Array;
  private readonly fingertipRings: THREE.Mesh[] = [];
  private readonly laserLines: THREE.Line[] = [];
  private readonly laserGeometries: THREE.BufferGeometry[] = [];
  private readonly laserPositions: Float32Array[] = [];
  private readonly caliperLines: THREE.Line[] = [];
  private readonly caliperGeometries: THREE.BufferGeometry[] = [];
  private readonly caliperPositions: Float32Array[] = [];

  private fpsCounter = 0;
  private fpsWindowStart = performance.now();
  private measuredFps = 60;
  private rigReady = false;
  touchingScreen = false;

  private createEmptyHandState(hand: 'left' | 'right'): HandRayState {
    return {
      active: false,
      hand,
      tipWorld: new THREE.Vector3(),
      thumbWorld: new THREE.Vector3(),
      wristWorld: new THREE.Vector3(),
      rayOrigin: new THREE.Vector3(),
      rayDir: new THREE.Vector3(0, 0, -1),
      pinching: false,
      justPinched: false,
      justReleased: false,
      pinchStrength: 0,
      thumbIndexRatio: 0.7,
      zoomPose: false,
      confidence: 0,
    };
  }

  init(): void {
    this.buildHandRig();
    this.rigReady = true;
    // Start MediaPipe HandLandmarker asynchronously so the 3D scene boots at 60fps immediately.
    void this.ensureMediaPipeReady();
  }

  private buildHandRig(): void {
    const jointGeo = new THREE.SphereGeometry(0.0085, 12, 10);
    const jointMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.4,
    });
    this.jointInstancedMesh = new THREE.InstancedMesh(
      jointGeo,
      jointMat,
      TOTAL_JOINTS
    );
    this.jointInstancedMesh.frustumCulled = false;
    this.jointInstancedMesh.xb = {pointerEvents: 'none'};
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();
    for (let i = 0; i < TOTAL_JOINTS; i++) {
      this.jointInstancedMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.jointInstancedMesh.instanceMatrix.needsUpdate = true;
    this.add(this.jointInstancedMesh);

    this.bonePositions = new Float32Array(TOTAL_BONES * 2 * 3);
    const boneGeo = new THREE.BufferGeometry();
    const boneAttr = new THREE.BufferAttribute(this.bonePositions, 3);
    boneAttr.setUsage(THREE.DynamicDrawUsage);
    boneGeo.setAttribute('position', boneAttr);
    const boneMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.72,
    });
    this.boneLines = new THREE.LineSegments(boneGeo, boneMat);
    this.boneLines.frustumCulled = false;
    this.boneLines.xb = {pointerEvents: 'none'};
    this.add(this.boneLines);

    for (let h = 0; h < MAX_HANDS; h++) {
      const ringGeo = new THREE.RingGeometry(0.011, 0.017, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.visible = false;
      ring.xb = {pointerEvents: 'none'};
      this.fingertipRings.push(ring);
      this.add(ring);

      const laserArr = new Float32Array(6);
      const laserGeo = new THREE.BufferGeometry();
      const laserAttr = new THREE.BufferAttribute(laserArr, 3);
      laserAttr.setUsage(THREE.DynamicDrawUsage);
      laserGeo.setAttribute('position', laserAttr);
      const laserMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
      });
      const laserLine = new THREE.Line(laserGeo, laserMat);
      laserLine.visible = false;
      laserLine.frustumCulled = false;
      laserLine.xb = {pointerEvents: 'none'};
      this.laserPositions.push(laserArr);
      this.laserGeometries.push(laserGeo);
      this.laserLines.push(laserLine);
      this.add(laserLine);

      // Thumb-to-index caliper line for visual screen resize feedback
      const calArr = new Float32Array(6);
      const calGeo = new THREE.BufferGeometry();
      const calAttr = new THREE.BufferAttribute(calArr, 3);
      calAttr.setUsage(THREE.DynamicDrawUsage);
      calGeo.setAttribute('position', calAttr);
      const calMat = new THREE.LineBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.9,
      });
      const calLine = new THREE.Line(calGeo, calMat);
      calLine.visible = false;
      calLine.frustumCulled = false;
      calLine.xb = {pointerEvents: 'none'};
      this.caliperPositions.push(calArr);
      this.caliperGeometries.push(calGeo);
      this.caliperLines.push(calLine);
      this.add(calLine);
    }
  }

  async ensureMediaPipeReady(): Promise<void> {
    if (this.handLandmarker || this.loadingModel) return;
    this.loadingModel = true;
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      try {
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_LANDMARKER_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.65,
          minHandPresenceConfidence: 0.65,
          minTrackingConfidence: 0.65,
        });
      } catch {
        // Fallback to CPU delegate if WebGL/GPU delegate is unavailable
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_LANDMARKER_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.65,
          minHandPresenceConfidence: 0.65,
          minTrackingConfidence: 0.65,
        });
      }
      await this.ensureCameraFeed();
    } catch (error) {
      this.cameraError =
        error instanceof Error ? error.message : 'Camera hand model unavailable';
    } finally {
      this.loadingModel = false;
    }
  }

  async ensureCameraFeed(): Promise<void> {
    if (this.cameraVideo || this.cameraStarting) return;
    this.cameraStarting = true;
    try {
      // Prefer XR Blocks deviceCamera if already streaming a real camera
      const deviceCam = xb.core?.deviceCamera;
      if (deviceCam?.video && deviceCam.state === 'streaming') {
        this.cameraVideo = deviceCam.video;
        this.cameraError = null;
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        this.cameraError = 'Camera API unavailable in this browser.';
        return;
      }
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: {ideal: isMobile ? 640 : 1280},
          height: {ideal: isMobile ? 480 : 720},
          frameRate: {ideal: isMobile ? 30 : 60},
          facingMode: 'user',
        },
        audio: false,
      });
      this.ownedStream = stream;
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      this.cameraVideo = video;
      this.cameraError = null;
    } catch (error) {
      this.cameraError =
        error instanceof Error
          ? error.message
          : 'Camera permission needed for optical touch';
    } finally {
      this.cameraStarting = false;
    }
  }

  getCameraVideo(): HTMLVideoElement | null {
    const deviceCam = xb.core?.deviceCamera;
    if (deviceCam?.video && deviceCam.state === 'streaming') {
      return deviceCam.video;
    }
    return this.cameraVideo;
  }

  setSensitivity(value: number): void {
    this.sensitivity = THREE.MathUtils.clamp(value, 0.5, 2.0);
    const cutoff = 1.2 + this.sensitivity * 0.7;
    const beta = 0.06 + this.sensitivity * 0.05;
    this.tipFilters[0].setParams(cutoff, beta);
    this.tipFilters[1].setParams(cutoff, beta);
    this.thumbFilters[0].setParams(cutoff, beta);
    this.thumbFilters[1].setParams(cutoff, beta);
  }

  update(): void {
    if (!this.rigReady) return;
    const nowMs = performance.now();
    const nowSec = nowMs * 0.001;

    this.fpsCounter++;
    if (nowMs - this.fpsWindowStart >= 500) {
      this.measuredFps = Math.round(
        (this.fpsCounter * 1000) / (nowMs - this.fpsWindowStart)
      );
      this.fpsCounter = 0;
      this.fpsWindowStart = nowMs;
    }

    // Reset per-frame edge triggers
    for (let h = 0; h < MAX_HANDS; h++) {
      this.handsState[h].justPinched = false;
      this.handsState[h].justReleased = false;
    }

    if (!this.enabled) {
      this.activeSource = 'none';
      for (let h = 0; h < MAX_HANDS; h++) {
        this.handsState[h].active = false;
        this.handsState[h].pinching = false;
        this.handsState[h].zoomPose = false;
      }
      this.hideAllRig();
      return;
    }

    // 1. Prefer native WebXR hand tracking when hands are actively visible
    const xrHands = xb.user?.hands;
    const hasLeftXR = Boolean(xrHands?.isValid(xb.Handedness.LEFT));
    const hasRightXR = Boolean(xrHands?.isValid(xb.Handedness.RIGHT));

    if (hasLeftXR || hasRightXR) {
      this.activeSource = 'webxr-hands';
      this.updateFromWebXRHands(xrHands!, hasLeftXR, hasRightXR, nowSec);
      this.syncRigVisuals();
      return;
    }

    // 2. Otherwise run MediaPipe GPU camera-based hand touch sensor
    const video = this.getCameraVideo();
    if (
      this.handLandmarker &&
      video &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      video.videoHeight > 0
    ) {
      if (video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        const t0 = performance.now();
        const result = this.handLandmarker.detectForVideo(video, t0);
        this.lastLatencyMs = Math.max(1, Math.round(performance.now() - t0));
        this.activeSource = 'mediapipe-camera';
        this.updateFromMediaPipe(result, nowSec);
      }
    } else {
      this.activeSource = 'none';
      this.handsState[0].active = false;
      this.handsState[1].active = false;
      this.jointVisible.fill(false);
    }

    this.syncRigVisuals();
  }

  private updateFromWebXRHands(
    xrHands: xb.Hands,
    hasLeft: boolean,
    hasRight: boolean,
    nowSec: number
  ): void {
    this.jointVisible.fill(false);
    const activeFlags = [hasLeft, hasRight];
    const handednessList = [xb.Handedness.LEFT, xb.Handedness.RIGHT];

    for (let h = 0; h < MAX_HANDS; h++) {
      const state = this.handsState[h];
      if (!activeFlags[h]) {
        state.active = false;
        state.pinching = false;
        state.zoomPose = false;
        continue;
      }

      const handedness = handednessList[h];
      const baseIdx = h * JOINTS_PER_HAND;
      for (let j = 0; j < JOINTS_PER_HAND; j++) {
        const jointObj = xrHands.getJoint(WEBXR_JOINT_ORDER[j], handedness);
        if (jointObj) {
          jointObj.getWorldPosition(this.jointPositions[baseIdx + j]);
          this.jointVisible[baseIdx + j] = true;
        }
      }

      const tipRaw = this.jointPositions[baseIdx + 8];
      const thumbRaw = this.jointPositions[baseIdx + 4];
      const wristRaw = this.jointPositions[baseIdx + 0];
      const indexMcp = this.jointPositions[baseIdx + 5];

      this.tipFilters[h].filterInto(
        tipRaw.x,
        tipRaw.y,
        tipRaw.z,
        nowSec,
        state.tipWorld
      );
      this.thumbFilters[h].filterInto(
        thumbRaw.x,
        thumbRaw.y,
        thumbRaw.z,
        nowSec,
        state.thumbWorld
      );
      this.wristFilters[h].filterInto(
        wristRaw.x,
        wristRaw.y,
        wristRaw.z,
        nowSec,
        state.wristWorld
      );

      const palmScale = Math.max(0.05, state.wristWorld.distanceTo(indexMcp));
      const pinchDist = state.tipWorld.distanceTo(state.thumbWorld);
      const ratio = pinchDist / palmScale;
      state.thumbIndexRatio = ratio;
      this.applyPinchHysteresis(state, ratio);
      state.zoomPose = this.detectZoomPose(baseIdx);

      state.rayOrigin.copy(state.tipWorld);
      // Aim ray from wrist/knuckle through index tip
      state.rayDir.copy(state.tipWorld).sub(indexMcp).normalize();
      if (state.rayDir.lengthSq() < 0.001) {
        state.rayDir.set(0, 0, -1);
      }
      state.confidence = 0.99;
      state.active = true;
    }
  }

  private updateFromMediaPipe(result: HandLandmarkerResult, nowSec: number): void {
    this.jointVisible.fill(false);
    const seen = [false, false];

    const cam = xb.core.camera;
    cam.getWorldPosition(_camPos);
    cam.getWorldQuaternion(_camQuat);

    const landmarksList = result.landmarks ?? [];
    const handednessList = result.handedness ?? [];

    for (let i = 0; i < landmarksList.length && i < MAX_HANDS; i++) {
      const lm = landmarksList[i];
      if (!lm || lm.length < JOINTS_PER_HAND) continue;

      const label = handednessList[i]?.[0]?.categoryName?.toLowerCase();
      let slot = label === 'left' ? 0 : label === 'right' ? 1 : i;
      if (seen[slot]) {
        slot = slot === 0 ? 1 : 0;
      }
      if (seen[slot]) continue;
      seen[slot] = true;

      const state = this.handsState[slot];
      const baseIdx = slot * JOINTS_PER_HAND;

      // Map normalized camera frame [0..1] into ergonomic reach volume in front of viewer
      const camVideo = this.getCameraVideo();
      const isPortraitFeed =
        Boolean(camVideo && camVideo.videoHeight > camVideo.videoWidth);
      const spanX = isPortraitFeed ? 0.68 : 0.85;
      const spanY = isPortraitFeed ? 0.78 : 0.62;

      for (let j = 0; j < JOINTS_PER_HAND; j++) {
        const pt = lm[j];
        const nx = this.mirrorCameraX ? 0.5 - pt.x : pt.x - 0.5;
        const ny = 0.5 - pt.y;
        const nz = pt.z ?? 0;

        // Place hand 0.44m in front of camera with responsive depth offset
        _vA.set(
          nx * spanX * this.sensitivity,
          ny * spanY * this.sensitivity - 0.08,
          -0.44 + nz * 0.55
        );
        _vA.applyQuaternion(_camQuat).add(_camPos);
        this.jointPositions[baseIdx + j].copy(_vA);
        this.jointVisible[baseIdx + j] = true;
      }

      const wristRaw = this.jointPositions[baseIdx + 0];
      const thumbRaw = this.jointPositions[baseIdx + 4];
      const indexMcp = this.jointPositions[baseIdx + 5];
      const tipRaw = this.jointPositions[baseIdx + 8];

      this.tipFilters[slot].filterInto(
        tipRaw.x,
        tipRaw.y,
        tipRaw.z,
        nowSec,
        state.tipWorld
      );
      this.thumbFilters[slot].filterInto(
        thumbRaw.x,
        thumbRaw.y,
        thumbRaw.z,
        nowSec,
        state.thumbWorld
      );
      this.wristFilters[slot].filterInto(
        wristRaw.x,
        wristRaw.y,
        wristRaw.z,
        nowSec,
        state.wristWorld
      );

      const palmScale = Math.max(0.04, state.wristWorld.distanceTo(indexMcp));
      const pinchDist = state.tipWorld.distanceTo(state.thumbWorld);
      const ratio = pinchDist / palmScale;
      state.thumbIndexRatio = ratio;
      this.applyPinchHysteresis(state, ratio);
      state.zoomPose = this.detectZoomPose(baseIdx);

      // Smooth laser ray from eye-shoulder midpoint through fingertip for natural pointing
      _vMid.set(slot === 0 ? -0.14 : 0.14, -0.18, -0.05).applyQuaternion(_camQuat).add(_camPos);
      state.rayOrigin.copy(state.tipWorld);
      state.rayDir.copy(state.tipWorld).sub(_vMid).normalize();
      state.confidence = handednessList[i]?.[0]?.score ?? 0.9;
      state.active = true;
    }

    for (let h = 0; h < MAX_HANDS; h++) {
      if (!seen[h]) {
        const state = this.handsState[h];
        if (state.pinching) {
          state.justReleased = true;
        }
        state.active = false;
        state.pinching = false;
        state.zoomPose = false;
        state.pinchStrength = 0;
        this.tipFilters[h].reset();
        this.thumbFilters[h].reset();
        this.wristFilters[h].reset();
      }
    }
  }

  private detectZoomPose(baseIdx: number): boolean {
    if (this.handZoomLocked) return true;
    if (
      !this.jointVisible[baseIdx + 0] ||
      !this.jointVisible[baseIdx + 5] ||
      !this.jointVisible[baseIdx + 8] ||
      !this.jointVisible[baseIdx + 9] ||
      !this.jointVisible[baseIdx + 12]
    ) {
      return false;
    }

    const wrist = this.jointPositions[baseIdx + 0];
    const indexExtended =
      this.jointPositions[baseIdx + 8].distanceTo(wrist) >
      this.jointPositions[baseIdx + 5].distanceTo(wrist) * 1.2;

    if (!indexExtended) return false;

    let curledCount = 0;
    const checkPairs: ReadonlyArray<readonly [number, number]> = [
      [9, 12],
      [13, 16],
      [17, 20],
    ];
    for (let i = 0; i < checkPairs.length; i++) {
      const [mcpIdx, tipIdx] = checkPairs[i];
      if (!this.jointVisible[baseIdx + mcpIdx] || !this.jointVisible[baseIdx + tipIdx]) {
        continue;
      }
      const mcpDist = this.jointPositions[baseIdx + mcpIdx].distanceTo(wrist);
      const tipDist = this.jointPositions[baseIdx + tipIdx].distanceTo(wrist);
      if (tipDist < mcpDist * 1.42) {
        curledCount++;
      }
    }

    return curledCount >= 2;
  }

  private applyPinchHysteresis(state: HandRayState, ratio: number): void {
    const wasPinching = state.pinching;
    const clampedStrength = THREE.MathUtils.clamp(
      1 - (ratio - 0.18) / 0.4,
      0,
      1
    );
    state.pinchStrength = clampedStrength;

    if (!wasPinching && ratio < PINCH_RATIO_ON) {
      state.pinching = true;
      state.justPinched = true;
    } else if (wasPinching && ratio > PINCH_RATIO_OFF) {
      state.pinching = false;
      state.justReleased = true;
    }
  }

  private hideAllRig(): void {
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();
    for (let i = 0; i < TOTAL_JOINTS; i++) {
      this.jointInstancedMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.jointInstancedMesh.instanceMatrix.needsUpdate = true;
    this.boneLines.visible = false;
    for (let h = 0; h < MAX_HANDS; h++) {
      this.fingertipRings[h].visible = false;
      this.laserLines[h].visible = false;
      this.caliperLines[h].visible = false;
    }
  }

  private syncRigVisuals(): void {
    let anyJointVisible = false;
    for (let i = 0; i < TOTAL_JOINTS; i++) {
      if (this.jointVisible[i]) {
        anyJointVisible = true;
        const isTip = i % JOINTS_PER_HAND === 8 || i % JOINTS_PER_HAND === 4;
        _dummy.position.copy(this.jointPositions[i]);
        _dummy.scale.setScalar(isTip ? 1.25 : 0.82);
      } else {
        _dummy.scale.setScalar(0);
      }
      _dummy.updateMatrix();
      this.jointInstancedMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.jointInstancedMesh.instanceMatrix.needsUpdate = true;

    this.boneLines.visible = anyJointVisible;
    if (anyJointVisible) {
      let ptr = 0;
      for (let h = 0; h < MAX_HANDS; h++) {
        const base = h * JOINTS_PER_HAND;
        for (let c = 0; c < HAND_CONNECTIONS.length; c++) {
          const [a, b] = HAND_CONNECTIONS[c];
          if (this.jointVisible[base + a] && this.jointVisible[base + b]) {
            const pA = this.jointPositions[base + a];
            const pB = this.jointPositions[base + b];
            this.bonePositions[ptr++] = pA.x;
            this.bonePositions[ptr++] = pA.y;
            this.bonePositions[ptr++] = pA.z;
            this.bonePositions[ptr++] = pB.x;
            this.bonePositions[ptr++] = pB.y;
            this.bonePositions[ptr++] = pB.z;
          } else {
            this.bonePositions[ptr++] = 0;
            this.bonePositions[ptr++] = 0;
            this.bonePositions[ptr++] = 0;
            this.bonePositions[ptr++] = 0;
            this.bonePositions[ptr++] = 0;
            this.bonePositions[ptr++] = 0;
          }
        }
      }
      (
        this.boneLines.geometry.attributes.position as THREE.BufferAttribute
      ).needsUpdate = true;
    }

    for (let h = 0; h < MAX_HANDS; h++) {
      const state = this.handsState[h];
      const ring = this.fingertipRings[h];
      const laser = this.laserLines[h];
      const caliper = this.caliperLines[h];
      if (!state.active) {
        ring.visible = false;
        laser.visible = false;
        caliper.visible = false;
        continue;
      }

      ring.visible = true;
      ring.position.copy(state.tipWorld);
      ring.lookAt(xb.core.camera.position);
      const ringMat = ring.material as THREE.MeshBasicMaterial;
      if (state.zoomPose) {
        ringMat.color.setHex(0xfacc15);
        ring.scale.setScalar(1.45);
      } else if (state.pinching) {
        ringMat.color.setHex(0x10b981);
        ring.scale.setScalar(1.35);
      } else {
        ringMat.color.setHex(0x22d3ee);
        ring.scale.setScalar(1.0);
      }

      // Draw thumb-to-index caliper line
      caliper.visible = true;
      const calArr = this.caliperPositions[h];
      calArr[0] = state.thumbWorld.x;
      calArr[1] = state.thumbWorld.y;
      calArr[2] = state.thumbWorld.z;
      calArr[3] = state.tipWorld.x;
      calArr[4] = state.tipWorld.y;
      calArr[5] = state.tipWorld.z;
      (
        this.caliperGeometries[h].attributes.position as THREE.BufferAttribute
      ).needsUpdate = true;
      const calMat = caliper.material as THREE.LineBasicMaterial;
      calMat.color.setHex(state.zoomPose ? 0xfacc15 : 0x38bdf8);
      calMat.opacity = state.zoomPose ? 0.95 : 0.32;

      laser.visible = !state.zoomPose;
      if (laser.visible) {
        _vB.copy(state.rayOrigin).addScaledVector(state.rayDir, 2.5);
        const arr = this.laserPositions[h];
        arr[0] = state.rayOrigin.x;
        arr[1] = state.rayOrigin.y;
        arr[2] = state.rayOrigin.z;
        arr[3] = _vB.x;
        arr[4] = _vB.y;
        arr[5] = _vB.z;
        (
          this.laserGeometries[h].attributes.position as THREE.BufferAttribute
        ).needsUpdate = true;
        (laser.material as THREE.LineBasicMaterial).color.setHex(
          state.pinching ? 0x10b981 : 0x38bdf8
        );
      }
    }
  }

  getDirectTouchThreshold(): number {
    return DIRECT_TOUCH_THRESHOLD_M;
  }

  getTelemetry(): SensorTelemetry {
    const handsDetected =
      (this.handsState[0].active ? 1 : 0) + (this.handsState[1].active ? 1 : 0);
    return {
      activeSource: this.activeSource,
      cameraReady: Boolean(this.getCameraVideo()),
      cameraError: this.cameraError,
      handsDetected,
      leftPinching: this.handsState[0].pinching,
      rightPinching: this.handsState[1].pinching,
      touchingScreen: this.touchingScreen,
      zoomPoseActive:
        (this.handsState[0].active && this.handsState[0].zoomPose) ||
        (this.handsState[1].active && this.handsState[1].zoomPose),
      fps: this.measuredFps,
      latencyMs: this.lastLatencyMs,
    };
  }

  dispose(): void {
    if (this.ownedStream) {
      for (const track of this.ownedStream.getTracks()) {
        track.stop();
      }
      this.ownedStream = null;
    }
    if (this.cameraVideo) {
      this.cameraVideo.srcObject = null;
      this.cameraVideo = null;
    }
    this.handLandmarker?.close();
    this.handLandmarker = null;
    this.jointInstancedMesh.geometry.dispose();
    (this.jointInstancedMesh.material as THREE.Material).dispose();
    this.boneLines.geometry.dispose();
    (this.boneLines.material as THREE.Material).dispose();
    for (const ring of this.fingertipRings) {
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
    }
    for (const geo of this.laserGeometries) {
      geo.dispose();
    }
    for (const line of this.laserLines) {
      (line.material as THREE.Material).dispose();
    }
    for (const geo of this.caliperGeometries) {
      geo.dispose();
    }
    for (const line of this.caliperLines) {
      (line.material as THREE.Material).dispose();
    }
  }
}
