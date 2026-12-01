const ICE_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
];

interface NavigatorWithDeviceHints extends Navigator {
  userAgentData?: {
    platform?: string;
    mobile?: boolean;
    getHighEntropyValues?: (
      hints: string[]
    ) => Promise<{model?: string; platform?: string; platformVersion?: string}>;
  };
  getBattery?: () => Promise<{level: number; charging: boolean}>;
}

interface LaunchAppPayload {
  id: string;
  name: string;
  arabicName: string;
  packageName: string;
  webUrl: string;
  androidIntentUrl: string;
}

async function detectPhoneProfile() {
  const nav = navigator as NavigatorWithDeviceHints;
  const ua = navigator.userAgent;
  let osName = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac/i.test(ua)
          ? 'macOS'
          : 'Mobile OS';
  let deviceLabel = /Android/i.test(ua)
    ? 'Android Phone'
    : /iPhone/i.test(ua)
      ? 'iPhone'
      : 'Connected Device';

  try {
    const high = await nav.userAgentData?.getHighEntropyValues?.([
      'model',
      'platform',
      'platformVersion',
    ]);
    if (high?.model) {
      deviceLabel = high.model;
    }
    if (high?.platform) {
      osName = high.platformVersion
        ? `${high.platform} ${high.platformVersion}`
        : high.platform;
    }
  } catch {
    // High-entropy UA hints optional
  }

  let batteryLevel: number | null = null;
  let charging: boolean | null = null;
  try {
    const battery = await nav.getBattery?.();
    if (battery) {
      batteryLevel = Math.round(battery.level * 100);
      charging = battery.charging;
    }
  } catch {
    // Battery API optional
  }

  const browserName = /Chrome/i.test(ua)
    ? 'Chrome'
    : /Safari/i.test(ua)
      ? 'Safari'
      : /Firefox/i.test(ua)
        ? 'Firefox'
        : 'Browser';

  return {
    deviceLabel,
    osName,
    browserName,
    screenWidth: Math.round(window.screen.width * (window.devicePixelRatio || 1)),
    screenHeight: Math.round(window.screen.height * (window.devicePixelRatio || 1)),
    batteryLevel,
    charging,
  };
}

/**
 * Mobile-friendly Phone Cast Sender UI rendered when visiting /?cast=ROOM.
 * Immediately announces the phone's device profile so the XR app recognizes it,
 * streams 4K video via WebRTC, and displays instant Android app launch banners
 * requested from inside the glasses.
 */
export function mountPhoneCastSender(roomCode: string): void {
  const cleanRoom = roomCode.toUpperCase().slice(0, 12);
  document.body.innerHTML = '';

  const shell = document.createElement('div');
  shell.className = 'cast-shell';
  shell.innerHTML = `
    <div class="cast-card">
      <span class="cast-badge">HoloScreen 4K XR • Phone Bridge</span>
      <h1 class="cast-title">تم ربط الهاتف بنظام النظارة</h1>
      <p class="cast-subtitle">
        يتعرف البرنامج الآن على جهازك تلقائياً. ابدأ مشاركة الشاشة لتشغيل يوتيوب وجوجل وفيسبوك وتطبيقات الأندرويد داخل النظارة بدقة 4K.
      </p>

      <div class="cast-room-box">
        <span style="color:#94a3b8;font-size:13px;">Room Code / رمز الغرفة</span>
        <span class="cast-room-code">${cleanRoom}</span>
      </div>

      <div class="cast-status" id="deviceProfileBadge">جاري التعرف على بيانات الجهاز...</div>

      <div id="remoteLaunchCard" style="display:none;padding:14px;border-radius:14px;background:rgba(14,165,233,0.16);border:1px solid rgba(56,189,248,0.45);flex-direction:column;gap:8px;">
        <div style="font-size:14px;font-weight:700;color:#38bdf8;" id="remoteLaunchTitle"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a id="remoteLaunchAppLink" href="#" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;padding:10px 14px;border-radius:10px;background:#0ea5e9;color:#fff;font-weight:700;font-size:14px;">فتح التطبيق الآن</a>
          <a id="remoteLaunchWebLink" href="#" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;padding:10px 14px;border-radius:10px;background:rgba(51,65,85,0.9);color:#f1f5f9;font-weight:600;font-size:14px;">فتح في المتصفح</a>
        </div>
      </div>

      <div class="cast-preview-wrap">
        <video class="cast-preview-video" playsinline autoplay muted></video>
        <div class="cast-remote-cursor"></div>
      </div>

      <div class="cast-status" id="castStatus">متصل بالغرفة — اضغط مشاركة الشاشة للبدء</div>

      <div class="cast-actions">
        <button class="cast-btn cast-btn-primary" id="btnShareScreen">
          مشاركة شاشة الهاتف (Screen Share 4K)
        </button>
        <button class="cast-btn cast-btn-secondary" id="btnShareCamera">
          بث كاميرا الهاتف (Camera Stream)
        </button>
        <button class="cast-btn cast-btn-danger" id="btnStopCast" disabled>
          إيقاف البث (Stop Casting)
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(shell);

  const profileEl = shell.querySelector('#deviceProfileBadge') as HTMLDivElement;
  const statusEl = shell.querySelector('#castStatus') as HTMLDivElement;
  const videoEl = shell.querySelector('.cast-preview-video') as HTMLVideoElement;
  const cursorEl = shell.querySelector('.cast-remote-cursor') as HTMLDivElement;
  const launchCard = shell.querySelector('#remoteLaunchCard') as HTMLDivElement;
  const launchTitle = shell.querySelector('#remoteLaunchTitle') as HTMLDivElement;
  const launchAppLink = shell.querySelector('#remoteLaunchAppLink') as HTMLAnchorElement;
  const launchWebLink = shell.querySelector('#remoteLaunchWebLink') as HTMLAnchorElement;
  const btnScreen = shell.querySelector('#btnShareScreen') as HTMLButtonElement;
  const btnCamera = shell.querySelector('#btnShareCamera') as HTMLButtonElement;
  const btnStop = shell.querySelector('#btnStopCast') as HTMLButtonElement;

  let pc: RTCPeerConnection | null = null;
  let localStream: MediaStream | null = null;
  let pendingCandidates: RTCIceCandidateInit[] = [];
  const isAndroid = /Android/i.test(navigator.userAgent);

  const bc =
    typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(`holoscreen-cast-${cleanRoom}`)
      : null;

  const sendSignal = async (type: string, payload: unknown) => {
    bc?.postMessage({
      room: cleanRoom,
      from: 'phone',
      to: 'host',
      type,
      payload,
    });
    try {
      await fetch('/api/signal', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          room: cleanRoom,
          from: 'phone',
          to: 'host',
          type,
          payload,
        }),
      });
    } catch {
      // BroadcastChannel fallback active
    }
  };

  const showLaunchPrompt = (app: LaunchAppPayload) => {
    launchCard.style.display = 'flex';
    launchTitle.textContent = `طلب تشغيل من النظارة: ${app.arabicName} (${app.name})`;
    launchAppLink.href = isAndroid ? app.androidIntentUrl : app.webUrl;
    launchWebLink.href = app.webUrl;
  };

  const handleIncomingSignal = async (type: string, payload: unknown) => {
    if (type === 'answer' && pc) {
      await pc.setRemoteDescription(payload as RTCSessionDescriptionInit);
      for (const candidate of pendingCandidates) {
        await pc.addIceCandidate(candidate);
      }
      pendingCandidates = [];
      statusEl.textContent = 'متصل! يتم الآن عرض شاشتك داخل النظارة بدقة عالية.';
    } else if (type === 'ice' && payload) {
      const candidate = payload as RTCIceCandidateInit;
      if (pc?.remoteDescription) {
        await pc.addIceCandidate(candidate);
      } else {
        pendingCandidates.push(candidate);
      }
    } else if (type === 'launch-app' && payload) {
      showLaunchPrompt(payload as LaunchAppPayload);
    }
  };

  const es = new EventSource(
    `/api/signal?room=${encodeURIComponent(cleanRoom)}&role=phone`
  );
  es.addEventListener('signal', (ev) => {
    try {
      const msg = JSON.parse((ev as MessageEvent).data) as {
        from: string;
        type: string;
        payload: unknown;
      };
      if (msg.from !== 'phone') {
        void handleIncomingSignal(msg.type, msg.payload);
      }
    } catch {
      // Ignore malformed signal
    }
  });

  if (bc) {
    bc.onmessage = (ev) => {
      const msg = ev.data as {from: string; type: string; payload: unknown};
      if (msg.from !== 'phone') {
        void handleIncomingSignal(msg.type, msg.payload);
      }
    };
  }

  // Send device identity immediately so the XR app recognizes this phone
  void detectPhoneProfile().then((profile) => {
    const bat =
      profile.batteryLevel !== null ? ` • بطارية ${profile.batteryLevel}%` : '';
    profileEl.textContent = `الجهاز المتعرف عليه: ${profile.deviceLabel} (${profile.osName}) • ${profile.screenWidth}×${profile.screenHeight}${bat}`;
    void sendSignal('device-info', profile);
  });

  const stopStream = async (notifyHost = true) => {
    const hadResources = Boolean(localStream || pc);
    if (localStream) {
      for (const track of localStream.getTracks()) {
        track.stop();
      }
      localStream = null;
    }
    pc?.close();
    pc = null;
    pendingCandidates = [];
    videoEl.srcObject = null;
    cursorEl.style.display = 'none';
    btnStop.disabled = true;
    btnScreen.disabled = false;
    btnCamera.disabled = false;
    if (notifyHost && hadResources) {
      statusEl.textContent = 'تم إيقاف البث.';
      await sendSignal('stop', null);
    }
  };

  const startWebRTCStream = async (stream: MediaStream, label: string) => {
    await stopStream(false);
    localStream = stream;
    videoEl.srcObject = stream;
    await videoEl.play();

    btnStop.disabled = false;
    btnScreen.disabled = true;
    btnCamera.disabled = true;
    statusEl.textContent = `جاري البث للنظارة (${label})...`;

    pc = new RTCPeerConnection({iceServers: ICE_SERVERS});
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void sendSignal('ice', ev.candidate.toJSON());
      }
    };

    const touchChannel = pc.createDataChannel('touch');
    touchChannel.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as {
          type?: string;
          x?: number;
          y?: number;
          pressed?: boolean;
          payload?: LaunchAppPayload;
        };
        if (msg.type === 'launch-app' && msg.payload) {
          showLaunchPrompt(msg.payload);
          return;
        }
        if (typeof msg.x === 'number' && typeof msg.y === 'number') {
          cursorEl.style.display = 'block';
          cursorEl.style.left = `${msg.x * 100}%`;
          cursorEl.style.top = `${msg.y * 100}%`;
          cursorEl.style.background = msg.pressed
            ? 'rgba(16, 185, 129, 0.7)'
            : 'rgba(34, 211, 238, 0.35)';
        }
      } catch {
        // Ignore malformed packet
      }
    };

    for (const track of stream.getTracks()) {
      if (track.kind === 'video') {
        track.contentHint = 'detail';
        track.onended = () => {
          void stopStream();
        };
      }
      const sender = pc.addTrack(track, stream);
      if (track.kind === 'video') {
        const params = sender.getParameters();
        params.encodings = params.encodings?.length
          ? params.encodings
          : [{}];
        params.encodings[0].maxBitrate = 16_000_000;
        params.degradationPreference = 'maintain-resolution';
        void sender.setParameters(params).catch(() => {});
      }
    }

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal('offer', offer);
  };

  btnScreen.addEventListener('click', async () => {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        statusEl.textContent =
          'متصفح هذا الهاتف لا يدعم مشاركة الشاشة مباشرة — جرّب زر بث الكاميرا بالأسفل.';
        return;
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: {ideal: 3840},
          height: {ideal: 2160},
          frameRate: {ideal: 60},
        },
        audio: true,
      });
      await startWebRTCStream(stream, '4K Screen');
    } catch (error) {
      statusEl.textContent =
        error instanceof Error
          ? `تعذر بدء مشاركة الشاشة: ${error.message}`
          : 'تم إلغاء مشاركة الشاشة.';
    }
  });

  btnCamera.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: {ideal: 3840},
          height: {ideal: 2160},
          frameRate: {ideal: 60},
          facingMode: 'environment',
        },
        audio: false,
      });
      await startWebRTCStream(stream, 'Camera 4K');
    } catch (error) {
      statusEl.textContent =
        error instanceof Error
          ? `تعذر فتح الكاميرا: ${error.message}`
          : 'تعذر الوصول إلى الكاميرا.';
    }
  });

  btnStop.addEventListener('click', () => {
    void stopStream();
  });

  window.addEventListener('beforeunload', () => {
    es.close();
    bc?.close();
    void stopStream();
  });
}
