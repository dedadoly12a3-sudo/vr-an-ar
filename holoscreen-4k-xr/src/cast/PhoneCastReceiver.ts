import QRCode from 'qrcode';

import type {AndroidAppDefinition} from '../os/AndroidAppsCatalog.ts';
import type {
  CastConnectionState,
  ConnectedDeviceInfo,
  TouchPointerEvent,
} from '../types.ts';

const ICE_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

interface UsbNavigatorLike {
  usb?: {
    requestDevice: (options: {
      filters: Array<{vendorId?: number; classCode?: number}>;
    }) => Promise<{
      productName?: string;
      manufacturerName?: string;
      vendorId: number;
      serialNumber?: string;
    }>;
  };
}

/**
 * Receives a real wireless WebRTC stream + device identity profile from a
 * paired phone, supports USB Android device recognition via WebUSB, and sends
 * remote Android app launch commands back to the connected phone.
 */
export class PhoneCastReceiver {
  readonly roomCode: string;
  readonly castUrl: string;
  state: CastConnectionState = 'idle';
  qrDataUrl: string | null = null;
  statusMessage = 'Ready to connect phone';

  deviceInfo: ConnectedDeviceInfo = {
    connected: false,
    deviceLabel: 'No Phone Connected',
    osName: 'Waiting...',
    browserName: '',
    screenWidth: 0,
    screenHeight: 0,
    batteryLevel: null,
    charging: null,
    connectedVia: 'none',
    connectedAt: 0,
  };

  private pc: RTCPeerConnection | null = null;
  private eventSource: EventSource | null = null;
  private broadcast: BroadcastChannel | null = null;
  private touchChannel: RTCDataChannel | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private disposed = false;

  onStateChange?: (state: CastConnectionState, message: string) => void;
  onDeviceRecognized?: (device: ConnectedDeviceInfo) => void;
  onStreamReady?: (video: HTMLVideoElement) => void;
  onStreamEnded?: () => void;

  constructor(roomCode = generateRoomCode()) {
    this.roomCode = roomCode.toUpperCase();
    this.castUrl = `${window.location.origin}/?cast=${this.roomCode}`;
  }

  async init(): Promise<void> {
    this.qrDataUrl = await QRCode.toDataURL(this.castUrl, {
      width: 512,
      margin: 2,
      color: {dark: '#030712', light: '#ffffff'},
    });
    this.startSignaling();
  }

  private setState(state: CastConnectionState, msg: string): void {
    this.state = state;
    this.statusMessage = msg;
    this.onStateChange?.(state, msg);
  }

  private startSignaling(): void {
    if (this.disposed) return;
    this.setState('waiting', `Scan QR or open ${this.castUrl}`);

    try {
      const es = new EventSource(
        `/api/signal?room=${encodeURIComponent(this.roomCode)}&role=host`
      );
      es.addEventListener('signal', (ev) => {
        try {
          const msg = JSON.parse((ev as MessageEvent).data) as {
            from: string;
            type: string;
            payload: unknown;
          };
          void this.handleSignal(msg.type, msg.payload);
        } catch {
          // Ignore malformed signaling frame
        }
      });
      this.eventSource = es;
    } catch {
      // SSE unavailable
    }

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(`holoscreen-cast-${this.roomCode}`);
      bc.onmessage = (ev) => {
        const msg = ev.data as {from: string; type: string; payload: unknown};
        if (msg.from !== 'host') {
          void this.handleSignal(msg.type, msg.payload);
        }
      };
      this.broadcast = bc;
    }
  }

  private async sendSignal(type: string, payload: unknown): Promise<void> {
    this.broadcast?.postMessage({
      room: this.roomCode,
      from: 'host',
      to: 'phone',
      type,
      payload,
    });

    try {
      await fetch('/api/signal', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          room: this.roomCode,
          from: 'host',
          to: 'phone',
          type,
          payload,
        }),
      });
    } catch {
      // Local broadcast already attempted
    }
  }

  async recognizeUsbAndroidDevice(): Promise<ConnectedDeviceInfo | null> {
    const usbApi = (navigator as unknown as UsbNavigatorLike).usb;
    if (!usbApi) {
      this.setState('waiting', 'USB unsupported here — scan QR on phone');
      return null;
    }
    try {
      const device = await usbApi.requestDevice({
        filters: [
          {vendorId: 0x18d1}, // Google Pixel / Android
          {vendorId: 0x04e8}, // Samsung Galaxy
          {vendorId: 0x2717}, // Xiaomi
          {vendorId: 0x2a70}, // OnePlus
          {vendorId: 0x12d1}, // Huawei
          {vendorId: 0x22b8}, // Motorola
          {classCode: 0xff},  // Android ADB / MTP class
        ],
      });
      const label = [device.manufacturerName, device.productName]
        .filter(Boolean)
        .join(' ') || `Android USB (0x${device.vendorId.toString(16)})`;
      this.deviceInfo = {
        connected: true,
        deviceLabel: label,
        osName: 'Android USB',
        browserName: device.serialNumber ? `SN:${device.serialNumber.slice(0, 8)}` : 'ADB Ready',
        screenWidth: 0,
        screenHeight: 0,
        batteryLevel: null,
        charging: null,
        connectedVia: 'usb',
        connectedAt: Date.now(),
      };
      this.setState('streaming', `Recognized USB: ${label}`);
      this.onDeviceRecognized?.(this.deviceInfo);
      return this.deviceInfo;
    } catch {
      return null;
    }
  }

  private ensurePeerConnection(): RTCPeerConnection {
    if (this.pc) return this.pc;
    const pc = new RTCPeerConnection({iceServers: ICE_SERVERS});
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void this.sendSignal('ice', ev.candidate.toJSON());
      }
    };

    pc.ondatachannel = (ev) => {
      if (ev.channel.label === 'touch') {
        this.touchChannel = ev.channel;
        this.touchChannel.onmessage = (msgEv) => {
          try {
            const parsed = JSON.parse(msgEv.data as string) as {
              type?: string;
              payload?: unknown;
            };
            if (parsed.type === 'device-info') {
              this.applyDeviceInfo(parsed.payload);
            }
          } catch {
            // Ignore
          }
        };
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      if (!this.videoElement) {
        const video = document.createElement('video');
        video.playsInline = true;
        video.autoplay = true;
        video.muted = true;
        this.videoElement = video;
      }
      if (this.videoElement.srcObject !== stream) {
        const video = this.videoElement;
        let readyFired = false;
        const notifyIfReady = () => {
          void video.play().catch(() => {});
          if (!readyFired && video.videoWidth > 0) {
            readyFired = true;
            this.setState(
              'streaming',
              `${this.deviceInfo.deviceLabel} • ${video.videoWidth}×${video.videoHeight}`
            );
            this.onStreamReady?.(video);
          }
        };
        video.srcObject = stream;
        video.onloadedmetadata = notifyIfReady;
        video.onresize = notifyIfReady;
      }
      if (ev.track.kind === 'video') {
        ev.track.onended = () => {
          this.resetPeer();
          this.setState('waiting', 'Phone stream ended — still paired');
          this.onStreamEnded?.();
        };
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.setState('streaming', `${this.deviceInfo.deviceLabel} connected`);
      } else if (
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed'
      ) {
        this.resetPeer();
        this.setState('waiting', 'Phone stream paused. Ready to reconnect.');
        this.onStreamEnded?.();
      }
    };

    return pc;
  }

  private applyDeviceInfo(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const data = raw as Partial<ConnectedDeviceInfo>;
    this.deviceInfo = {
      connected: true,
      deviceLabel: data.deviceLabel || 'Android Phone',
      osName: data.osName || 'Android',
      browserName: data.browserName || 'Mobile Browser',
      screenWidth: Number(data.screenWidth) || 0,
      screenHeight: Number(data.screenHeight) || 0,
      batteryLevel:
        typeof data.batteryLevel === 'number' ? data.batteryLevel : null,
      charging: typeof data.charging === 'boolean' ? data.charging : null,
      connectedVia: 'webrtc',
      connectedAt: Date.now(),
    };
    const batteryLabel =
      this.deviceInfo.batteryLevel !== null
        ? ` • ${this.deviceInfo.batteryLevel}%`
        : '';
    this.setState(
      this.state === 'streaming' ? 'streaming' : 'connecting',
      `Recognized: ${this.deviceInfo.deviceLabel}${batteryLabel}`
    );
    this.onDeviceRecognized?.(this.deviceInfo);
  }

  private async handleSignal(type: string, payload: unknown): Promise<void> {
    if (this.disposed) return;

    if (type === 'peer-joined') {
      this.setState('connecting', 'Phone connected — identifying device...');
      return;
    }

    if (type === 'device-info') {
      this.applyDeviceInfo(payload);
      return;
    }

    if (type === 'offer') {
      this.resetPeer();
      const pc = this.ensurePeerConnection();
      this.setState('connecting', 'Negotiating 4K WebRTC stream...');
      await pc.setRemoteDescription(payload as RTCSessionDescriptionInit);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.sendSignal('answer', answer);

      for (const candidate of this.pendingCandidates) {
        await pc.addIceCandidate(candidate);
      }
      this.pendingCandidates = [];
      return;
    }

    if (type === 'ice' && payload) {
      const candidate = payload as RTCIceCandidateInit;
      if (this.pc?.remoteDescription) {
        await this.pc.addIceCandidate(candidate);
      } else {
        this.pendingCandidates.push(candidate);
      }
      return;
    }

    if (type === 'stop') {
      this.resetPeer();
      this.setState('waiting', 'Phone stopped screen share.');
      this.onStreamEnded?.();
    }
  }

  sendAppLaunchCommand(app: AndroidAppDefinition): void {
    const cmd = {
      type: 'launch-app',
      payload: {
        id: app.id,
        name: app.name,
        arabicName: app.arabicName,
        packageName: app.packageName,
        webUrl: app.webUrl,
        androidIntentUrl: app.androidIntentUrl,
      },
    };
    if (this.touchChannel?.readyState === 'open') {
      try {
        this.touchChannel.send(JSON.stringify(cmd));
      } catch {
        // Ignore transient datachannel errors
      }
    }
    void this.sendSignal('launch-app', cmd.payload);
  }

  sendTouchPointer(event: TouchPointerEvent): void {
    if (this.touchChannel?.readyState !== 'open') return;
    try {
      this.touchChannel.send(
        JSON.stringify({
          type: 'pointer',
          x: Number(event.uvX.toFixed(4)),
          y: Number((1 - event.uvY).toFixed(4)),
          pressed: event.pressed,
        })
      );
    } catch {
      // Ignore transient datachannel buffer full
    }
  }

  private resetPeer(): void {
    this.touchChannel?.close();
    this.touchChannel = null;
    this.pc?.close();
    this.pc = null;
    this.pendingCandidates = [];
  }

  dispose(): void {
    this.disposed = true;
    this.resetPeer();
    this.eventSource?.close();
    this.eventSource = null;
    this.broadcast?.close();
    this.broadcast = null;
    if (this.videoElement) {
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }
  }
}
