import {ANDROID_APPS, type AndroidAppDefinition} from '../os/AndroidAppsCatalog.ts';

interface YouTubeVideoItem {
  id: string;
  title: string;
  channel: string;
  duration: string;
  thumbnail: string;
}

interface WebSearchItem {
  title: string;
  url: string;
  snippet: string;
  domain: string;
}

interface BrowsePageData {
  ok: boolean;
  title?: string;
  url?: string;
  textContent?: string;
  links?: Array<{label: string; url: string}>;
  error?: string;
}

/**
 * Fully interactive Android & Web App runner overlay with:
 * - Real YouTube search (/api/yt-search) + youtube-nocookie playback + direct URL support
 * - Real Google / Chrome live search (/api/web-search) + safe built-in Web Reader (/api/browse)
 * - Live Google Maps & OpenStreetMap interactive search
 * - Live Spotify Web Player & TikTok video embedder
 * - Interactive Play Store launcher + Phone Cast / Screen Mirroring bridges
 * - Keyboard/pointer isolation so typing never triggers XR Simulator hotkeys
 */
export class AppOverlayModal {
  private container: HTMLDivElement | null = null;
  private cardEl: HTMLDivElement | null = null;
  private headerEl: HTMLDivElement | null = null;
  private searchBarEl: HTMLFormElement | null = null;
  private cinemaBtn: HTMLButtonElement | null = null;
  private cinemaMode = false;

  onMirrorTabRequested?: () => void;
  onConnectPhoneRequested?: () => void;
  onLaunchOnPhoneRequested?: (app: AndroidAppDefinition) => void;
  onCinemaToggle?: (enabled: boolean) => void;
  onSwitchApp?: (app: AndroidAppDefinition) => void;

  setCinemaMode(enabled: boolean): void {
    this.cinemaMode = enabled;
    this.applyCinemaStyles();
  }

  private applyCinemaStyles(): void {
    if (!this.container || !this.cardEl || !this.headerEl || !this.cinemaBtn) {
      return;
    }
    const c = this.cinemaMode;
    this.container.style.background = c
      ? 'rgba(0, 0, 0, 0.99)'
      : 'rgba(2, 6, 23, 0.78)';
    this.cardEl.style.background = c ? '#000000' : '#0f172a';
    this.cardEl.style.border = c
      ? '1px solid rgba(255, 255, 255, 0.06)'
      : '1px solid rgba(56, 189, 248, 0.35)';
    this.cardEl.style.boxShadow = c
      ? '0 0 120px rgba(0, 0, 0, 1)'
      : '0 24px 72px rgba(0, 0, 0, 0.75)';
    this.headerEl.style.background = c ? '#020305' : '#090f1d';
    this.headerEl.style.opacity = c ? '0.45' : '1';
    this.headerEl.style.borderBottom = c
      ? '1px solid rgba(255, 255, 255, 0.05)'
      : '1px solid rgba(148, 163, 184, 0.18)';

    if (this.searchBarEl) {
      this.searchBarEl.style.background = c ? '#020305' : '#0b1324';
      this.searchBarEl.style.opacity = c ? '0.65' : '1';
    }

    this.cinemaBtn.textContent = c ? '🎬 Cinema ON' : '🎬 مود سينما';
    this.cinemaBtn.style.background = c
      ? 'rgba(245, 158, 11, 0.32)'
      : 'rgba(148, 163, 184, 0.14)';
    this.cinemaBtn.style.borderColor = c
      ? 'rgba(251, 191, 36, 0.6)'
      : 'rgba(148, 163, 184, 0.28)';
    this.cinemaBtn.style.color = c ? '#fbbf24' : '#e2e8f0';
  }

  open(app: AndroidAppDefinition, onClose?: () => void): void {
    this.close();

    const isMobile =
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      window.innerWidth <= 640;
    const isAndroid = /Android/i.test(navigator.userAgent);
    const canScreenShare = Boolean(navigator.mediaDevices?.getDisplayMedia);

    const overlay = document.createElement('div');
    overlay.style.cssText = `position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;background:rgba(2,6,23,0.78);padding:${isMobile ? '6px' : '18px'};padding-top:max(${isMobile ? '6px' : '18px'},env(safe-area-inset-top));padding-bottom:max(${isMobile ? '6px' : '18px'},env(safe-area-inset-bottom));transition:background 0.35s ease;pointer-events:auto;touch-action:pan-y;`;

    // Prevent XR Simulator / Three.js hotkeys from intercepting typing or scrolling
    const stopEvent = (ev: Event) => {
      ev.stopPropagation();
    };
    overlay.addEventListener('keydown', stopEvent);
    overlay.addEventListener('keyup', stopEvent);
    overlay.addEventListener('keypress', stopEvent);
    overlay.addEventListener('pointerdown', stopEvent);
    overlay.addEventListener('wheel', stopEvent);

    const card = document.createElement('div');
    card.style.cssText = isMobile
      ? 'width:100%;height:min(94dvh,780px);background:#0f172a;border:1px solid rgba(56,189,248,0.35);border-radius:16px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 72px rgba(0,0,0,0.75);transition:background 0.35s ease,border-color 0.35s ease;'
      : 'width:min(1040px,95vw);height:min(740px,88vh);background:#0f172a;border:1px solid rgba(56,189,248,0.35);border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 72px rgba(0,0,0,0.75);transition:background 0.35s ease,border-color 0.35s ease;';

    const header = document.createElement('div');
    header.style.cssText = isMobile
      ? 'display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#090f1d;border-bottom:1px solid rgba(148,163,184,0.18);gap:8px;flex-wrap:wrap;transition:opacity 0.25s ease,background 0.35s ease;flex-shrink:0;'
      : 'display:flex;align-items:center;justify-content:space-between;padding:12px 18px;background:#090f1d;border-bottom:1px solid rgba(148,163,184,0.18);gap:10px;flex-wrap:wrap;transition:opacity 0.25s ease,background 0.35s ease;flex-shrink:0;';
    header.onmouseenter = () => {
      header.style.opacity = '1';
    };
    header.onmouseleave = () => {
      if (this.cinemaMode) header.style.opacity = '0.45';
    };

    const titleWrap = document.createElement('div');
    titleWrap.style.cssText = `display:flex;align-items:center;gap:${isMobile ? '8px' : '12px'};min-width:0;`;

    const badge = document.createElement('span');
    badge.textContent = app.glyph;
    badge.style.cssText = `width:${isMobile ? '34px' : '38px'};height:${isMobile ? '34px' : '38px'};border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:${isMobile ? '18px' : '20px'};font-weight:700;background:${app.primaryColor};color:#fff;flex-shrink:0;`;

    const titleText = document.createElement('div');
    const titleMain = document.createElement('div');
    titleMain.textContent = `${app.name} • ${app.arabicName}`;
    titleMain.style.cssText = `font-weight:700;font-size:${isMobile ? '14px' : '16px'};color:#f8fafc;`;
    const titleSub = document.createElement('div');
    titleSub.textContent = app.packageName;
    titleSub.style.cssText = `font-size:11px;color:#94a3b8;${isMobile ? 'display:none;' : ''}`;
    titleText.append(titleMain, titleSub);
    titleWrap.append(badge, titleText);

    const actions = document.createElement('div');
    actions.style.cssText = `display:flex;align-items:center;gap:${isMobile ? '6px' : '8px'};flex-wrap:wrap;`;

    const btnPad = isMobile ? '7px 10px' : '8px 13px';
    const btnFont = isMobile ? '12px' : '13px';

    const cinemaBtn = document.createElement('button');
    cinemaBtn.style.cssText =
      `padding:${btnPad};border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(148,163,184,0.14);color:#e2e8f0;font-size:${btnFont};font-weight:600;`;
    cinemaBtn.onclick = () => {
      const next = !this.cinemaMode;
      this.setCinemaMode(next);
      this.onCinemaToggle?.(next);
    };

    const openExternal = document.createElement('a');
    openExternal.href = app.webUrl;
    openExternal.target = '_blank';
    openExternal.rel = 'noopener noreferrer';
    openExternal.textContent = isMobile ? 'فتح ↗' : 'Open Full App ↗';
    openExternal.style.cssText =
      `padding:${btnPad};border-radius:10px;background:#0ea5e9;color:#fff;font-size:${btnFont};font-weight:600;text-decoration:none;`;

    let secondaryHeaderControl: HTMLElement;
    if (canScreenShare) {
      const mirrorBtn = document.createElement('button');
      mirrorBtn.textContent = isMobile ? 'بث 4K' : 'Cast to 4K Screen';
      mirrorBtn.style.cssText =
        `padding:${btnPad};border-radius:10px;border:1px solid rgba(56,189,248,0.4);background:rgba(56,189,248,0.16);color:#38bdf8;font-size:${btnFont};font-weight:600;`;
      mirrorBtn.onclick = () => {
        this.close();
        this.onMirrorTabRequested?.();
      };
      secondaryHeaderControl = mirrorBtn;
    } else {
      const nativeAppLink = document.createElement('a');
      nativeAppLink.href = isAndroid ? app.androidIntentUrl : app.webUrl;
      nativeAppLink.target = isAndroid ? '_self' : '_blank';
      nativeAppLink.rel = 'noopener noreferrer';
      nativeAppLink.textContent = 'تطبيق الهاتف 📱';
      nativeAppLink.style.cssText =
        `padding:${btnPad};border-radius:10px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.16);color:#34d399;font-size:${btnFont};font-weight:600;text-decoration:none;`;
      secondaryHeaderControl = nativeAppLink;
    }

    const closeBtn = document.createElement('button');
    closeBtn.textContent = isMobile ? '✕' : '✕ Close';
    closeBtn.style.cssText =
      `padding:${btnPad};border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:#1e293b;color:#e2e8f0;font-size:${btnFont};font-weight:600;`;
    closeBtn.onclick = () => {
      this.close();
      onClose?.();
    };

    actions.append(cinemaBtn, openExternal, secondaryHeaderControl, closeBtn);
    header.append(titleWrap, actions);

    const body = document.createElement('div');
    body.style.cssText =
      'flex:1;min-height:0;position:relative;background:#020617;display:flex;flex-direction:column;overflow:hidden;';

    this.searchBarEl = null;

    if (app.id === 'youtube') {
      this.renderYouTubeApp(body, openExternal, isMobile);
    } else if (app.id === 'google' || app.id === 'chrome') {
      this.renderBrowserSearchApp(body, app, openExternal, isMobile);
    } else if (app.id === 'maps') {
      this.renderMapsApp(body, app, openExternal, isMobile);
    } else if (app.id === 'spotify') {
      this.renderSpotifyApp(body, app, openExternal, isMobile);
    } else if (app.id === 'tiktok') {
      this.renderTikTokApp(body, app, openExternal, isMobile, canScreenShare, isAndroid);
    } else if (app.id === 'playstore') {
      this.renderPlayStoreApp(body, onClose, isMobile);
    } else {
      this.renderSocialOrMailApp(body, app, openExternal, isMobile, canScreenShare, isAndroid);
    }

    card.append(header, body);
    overlay.append(card);
    document.body.appendChild(overlay);
    this.container = overlay;
    this.cardEl = card;
    this.headerEl = header;
    this.cinemaBtn = cinemaBtn;
    this.applyCinemaStyles();
  }

  private renderYouTubeApp(
    body: HTMLDivElement,
    openExternal: HTMLAnchorElement,
    isMobile: boolean
  ): void {
    const searchBar = document.createElement('form');
    searchBar.style.cssText = isMobile
      ? 'display:flex;gap:6px;padding:8px 10px;background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);transition:opacity 0.25s ease,background 0.35s ease;flex-shrink:0;'
      : 'display:flex;gap:8px;padding:10px 16px;background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);transition:opacity 0.25s ease,background 0.35s ease;flex-shrink:0;';
    searchBar.onmouseenter = () => {
      searchBar.style.opacity = '1';
    };
    searchBar.onmouseleave = () => {
      if (this.cinemaMode) searchBar.style.opacity = '0.65';
    };

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = isMobile
      ? 'ابحث في يوتيوب أو الصق رابط فيديو...'
      : 'ابحث في يوتيوب بالاسم أو الصق أي رابط فيديو YouTube...';
    input.style.cssText = `flex:1;min-width:0;padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#020617;color:#f8fafc;font-size:${isMobile ? '16px' : '14px'};outline:none;`;

    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.textContent = isMobile ? 'بحث' : 'بحث / تشغيل';
    goBtn.style.cssText =
      `padding:${isMobile ? '9px 14px' : '10px 18px'};border-radius:10px;border:none;background:#ef4444;color:#fff;font-weight:700;font-size:13px;flex-shrink:0;`;

    searchBar.append(input, goBtn);
    this.searchBarEl = searchBar;

    const playerWrap = document.createElement('div');
    playerWrap.style.cssText = isMobile
      ? 'position:relative;flex:1;min-height:190px;background:#000000;display:flex;flex-direction:column;'
      : 'position:relative;flex:1;min-height:260px;background:#000000;display:flex;flex-direction:column;';

    const iframe = document.createElement('iframe');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
    iframe.allowFullscreen = true;
    iframe.style.cssText = 'flex:1;width:100%;height:100%;border:none;';
    playerWrap.append(iframe);

    const statusLine = document.createElement('div');
    statusLine.style.cssText = isMobile
      ? 'padding:6px 10px;font-size:11px;color:#94a3b8;background:#070d1c;border-top:1px solid rgba(148,163,184,0.12);border-bottom:1px solid rgba(148,163,184,0.12);display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;align-items:center;flex-shrink:0;'
      : 'padding:6px 16px;font-size:12px;color:#94a3b8;background:#070d1c;border-top:1px solid rgba(148,163,184,0.12);border-bottom:1px solid rgba(148,163,184,0.12);display:flex;justify-content:space-between;align-items:center;flex-shrink:0;';
    const statusLabel = document.createElement('span');
    statusLabel.textContent = 'جاهز للتشغيل — اختر فيديو أو ابحث بالأعلى';
    const quickChips = document.createElement('div');
    quickChips.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
    statusLine.append(statusLabel, quickChips);

    const resultsStrip = document.createElement('div');
    resultsStrip.style.cssText = isMobile
      ? 'display:flex;gap:8px;padding:8px 10px;overflow-x:auto;touch-action:pan-x;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;background:#060b16;flex-shrink:0;min-height:118px;align-items:stretch;'
      : 'display:flex;gap:10px;padding:10px 14px;overflow-x:auto;touch-action:pan-x;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;background:#060b16;flex-shrink:0;min-height:132px;align-items:stretch;';

    const playVideo = (videoId: string, title?: string) => {
      iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&playsinline=1`;
      openExternal.href = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      statusLabel.textContent = title ? `▶ ${title}` : `▶ Playing YouTube ID: ${videoId}`;
    };

    const renderVideos = (videos: YouTubeVideoItem[]) => {
      resultsStrip.replaceChildren();
      for (const video of videos) {
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        itemBtn.style.cssText =
          `width:${isMobile ? '156px' : '190px'};flex-shrink:0;display:flex;flex-direction:column;gap:6px;padding:6px;border-radius:12px;border:1px solid rgba(148,163,184,0.2);background:#0f172a;text-align:left;cursor:pointer;`;

        const thumbWrap = document.createElement('div');
        thumbWrap.style.cssText =
          'position:relative;width:100%;height:86px;border-radius:8px;overflow:hidden;background:#020617;';
        const img = document.createElement('img');
        img.src = video.thumbnail;
        img.alt = video.title;
        img.setAttribute('referrerpolicy', 'no-referrer');
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;';
        const durBadge = document.createElement('span');
        durBadge.textContent = video.duration;
        durBadge.style.cssText =
          'position:absolute;bottom:4px;right:4px;padding:1px 5px;border-radius:4px;background:rgba(0,0,0,0.8);color:#fff;font-size:10px;font-weight:700;';
        thumbWrap.append(img, durBadge);

        const t = document.createElement('div');
        t.textContent = video.title;
        t.style.cssText =
          'font-size:12px;font-weight:600;color:#f1f5f9;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;';

        const ch = document.createElement('div');
        ch.textContent = video.channel;
        ch.style.cssText =
          'font-size:11px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

        itemBtn.append(thumbWrap, t, ch);
        itemBtn.onclick = () => playVideo(video.id, video.title);
        resultsStrip.append(itemBtn);
      }
    };

    const runSearch = async (query: string, autoPlayFirst = false) => {
      statusLabel.textContent = `جاري البحث في يوتيوب عن "${query}"...`;
      try {
        const resp = await fetch(`/api/yt-search?q=${encodeURIComponent(query)}`);
        const data = (await resp.json()) as {videos?: YouTubeVideoItem[]};
        const videos = data.videos ?? [];
        renderVideos(videos);
        if (videos.length > 0) {
          statusLabel.textContent = `تم العثور على ${videos.length} فيديو — اضغط على أي فيديو للتشغيل`;
          if (autoPlayFirst) {
            playVideo(videos[0].id, videos[0].title);
          }
        } else {
          statusLabel.textContent = 'لم يتم العثور على نتائج مطابقة';
        }
      } catch {
        statusLabel.textContent = 'تعذر الاتصال بالبحث — جرب لصق رابط الفيديو مباشرة';
      }
    };

    for (const preset of ['4K HDR', 'أفلام وثائقية 4K', 'موسيقى هادئة', 'مباريات وملخصات']) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = preset;
      chip.style.cssText =
        'padding:3px 9px;border-radius:999px;border:1px solid rgba(239,68,68,0.35);background:rgba(239,68,68,0.12);color:#fca5a5;font-size:11px;font-weight:600;';
      chip.onclick = () => {
        input.value = preset;
        void runSearch(preset, true);
      };
      quickChips.append(chip);
    }

    searchBar.onsubmit = (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      const ytMatch = q.match(
        /(?:v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/
      );
      if (ytMatch) {
        playVideo(ytMatch[1]);
      } else {
        void runSearch(q, true);
      }
    };

    body.append(searchBar, playerWrap, statusLine, resultsStrip);
    playVideo('LXb3EKWsInQ', 'COSTA RICA IN 4K 60fps HDR');
    void runSearch('4k hdr nature', false);
  }

  private renderBrowserSearchApp(
    body: HTMLDivElement,
    app: AndroidAppDefinition,
    openExternal: HTMLAnchorElement,
    isMobile: boolean
  ): void {
    const searchBar = document.createElement('form');
    searchBar.style.cssText = isMobile
      ? 'display:flex;gap:6px;padding:8px 10px;background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);flex-shrink:0;'
      : 'display:flex;gap:8px;padding:12px 16px;background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);flex-shrink:0;';
    this.searchBarEl = searchBar;

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = isMobile ? '←' : '← رجوع';
    backBtn.disabled = true;
    backBtn.style.cssText =
      `padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#1e293b;color:#e2e8f0;font-size:13px;font-weight:600;flex-shrink:0;`;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder =
      app.id === 'chrome'
        ? 'رابط موقع أو بحث في الويب...'
        : 'ابحث في جوجل...';
    input.style.cssText =
      `flex:1;min-width:0;padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#020617;color:#f8fafc;font-size:${isMobile ? '16px' : '14px'};outline:none;`;

    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.textContent = isMobile ? 'بحث' : 'بحث / فتح';
    goBtn.style.cssText = `padding:${isMobile ? '9px 13px' : '10px 18px'};border-radius:10px;border:none;background:${app.primaryColor};color:#fff;font-weight:700;font-size:13px;flex-shrink:0;`;

    searchBar.append(backBtn, input, goBtn);

    const bookmarksBar = document.createElement('div');
    bookmarksBar.style.cssText =
      `display:flex;gap:8px;padding:${isMobile ? '8px 10px' : '8px 16px'};background:#070d1c;border-bottom:1px solid rgba(148,163,184,0.12);overflow-x:auto;touch-action:pan-x;-webkit-overflow-scrolling:touch;flex-shrink:0;`;

    const contentArea = document.createElement('div');
    contentArea.style.cssText =
      `flex:1;overflow-y:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:${isMobile ? '12px' : '18px'};display:flex;flex-direction:column;gap:12px;background:#030712;`;

    let lastResults: WebSearchItem[] = [];
    let lastQuery = '';

    const showSearchResults = (query: string, items: WebSearchItem[]) => {
      lastResults = items;
      lastQuery = query;
      backBtn.disabled = true;
      contentArea.replaceChildren();

      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:#94a3b8;padding:24px;text-align:center;';
        empty.textContent = `لا توجد نتائج لـ "${query}" — جرب كلمات أخرى أو اضغط Open Full App ↗`;
        contentArea.append(empty);
        return;
      }

      const headerInfo = document.createElement('div');
      headerInfo.style.cssText = 'font-size:13px;color:#94a3b8;';
      headerInfo.textContent = `نتائج البحث الحية عن "${query}" (${items.length}):`;
      contentArea.append(headerInfo);

      for (const item of items) {
        const row = document.createElement('div');
        row.style.cssText =
          'padding:14px 16px;border-radius:14px;background:#0f172a;border:1px solid rgba(148,163,184,0.18);display:flex;flex-direction:column;gap:6px;';

        const domainEl = document.createElement('div');
        domainEl.textContent = item.domain;
        domainEl.style.cssText = 'font-size:12px;color:#34d399;font-weight:600;';

        const titleBtn = document.createElement('button');
        titleBtn.type = 'button';
        titleBtn.textContent = item.title;
        titleBtn.style.cssText =
          'background:none;border:none;padding:0;text-align:left;font-size:16px;font-weight:700;color:#38bdf8;cursor:pointer;';
        titleBtn.onclick = () => void openReaderUrl(item.url);

        const snippetEl = document.createElement('div');
        snippetEl.textContent = item.snippet || item.url;
        snippetEl.style.cssText = 'font-size:13px;color:#cbd5e1;line-height:1.5;';

        const rowActions = document.createElement('div');
        rowActions.style.cssText = 'display:flex;gap:10px;margin-top:4px;';

        const readBtn = document.createElement('button');
        readBtn.type = 'button';
        readBtn.textContent = '📖 قراءة داخل الشاشة';
        readBtn.style.cssText =
          'padding:6px 12px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.14);color:#7dd3fc;font-size:12px;font-weight:600;';
        readBtn.onclick = () => void openReaderUrl(item.url);

        const extLink = document.createElement('a');
        extLink.href = item.url;
        extLink.target = '_blank';
        extLink.rel = 'noopener noreferrer';
        extLink.textContent = 'فتح الموقع الأصلي ↗';
        extLink.style.cssText =
          'padding:6px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.25);background:#1e293b;color:#e2e8f0;font-size:12px;font-weight:600;text-decoration:none;';

        rowActions.append(readBtn, extLink);
        row.append(domainEl, titleBtn, snippetEl, rowActions);
        contentArea.append(row);
      }
    };

    const openReaderUrl = async (targetUrl: string) => {
      openExternal.href = targetUrl;
      backBtn.disabled = lastResults.length === 0;
      contentArea.replaceChildren();
      const loading = document.createElement('div');
      loading.style.cssText = 'color:#38bdf8;padding:24px;font-size:14px;';
      loading.textContent = `جاري تحميل ${targetUrl}...`;
      contentArea.append(loading);

      try {
        const resp = await fetch(`/api/browse?url=${encodeURIComponent(targetUrl)}`);
        const data = (await resp.json()) as BrowsePageData;
        contentArea.replaceChildren();

        if (!data.ok) {
          const errBox = document.createElement('div');
          errBox.style.cssText =
            'padding:20px;border-radius:14px;background:#0f172a;border:1px solid rgba(248,113,113,0.4);color:#fca5a5;';
          errBox.textContent = `تعذر تحميل الصفحة داخل القارئ: ${data.error ?? 'Blocked'} — اضغط "Open Full App ↗" لفتحها في المتصفح.`;
          contentArea.append(errBox);
          return;
        }

        const pageTitle = document.createElement('h2');
        pageTitle.textContent = data.title ?? targetUrl;
        pageTitle.style.cssText = 'margin:0;color:#f8fafc;font-size:20px;';

        const pageUrl = document.createElement('div');
        pageUrl.textContent = data.url ?? targetUrl;
        pageUrl.style.cssText = 'font-size:12px;color:#34d399;word-break:break-all;';

        const article = document.createElement('pre');
        article.textContent = data.textContent ?? '';
        article.style.cssText =
          'margin:0;white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.75;color:#e2e8f0;background:#0b1220;padding:16px;border-radius:14px;border:1px solid rgba(148,163,184,0.16);';

        contentArea.append(pageTitle, pageUrl, article);

        if (data.links && data.links.length > 0) {
          const linksTitle = document.createElement('div');
          linksTitle.textContent = 'روابط داخل الصفحة:';
          linksTitle.style.cssText = 'font-size:13px;font-weight:700;color:#94a3b8;margin-top:6px;';
          const linksWrap = document.createElement('div');
          linksWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
          for (const link of data.links) {
            const lb = document.createElement('button');
            lb.type = 'button';
            lb.textContent = link.label;
            lb.style.cssText =
              'padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.3);background:rgba(15,23,42,0.9);color:#7dd3fc;font-size:12px;';
            lb.onclick = () => void openReaderUrl(link.url);
            linksWrap.append(lb);
          }
          contentArea.append(linksTitle, linksWrap);
        }
      } catch {
        contentArea.replaceChildren();
        const err = document.createElement('div');
        err.style.cssText = 'color:#fca5a5;padding:20px;';
        err.textContent = 'حدث خطأ أثناء تحميل الصفحة.';
        contentArea.append(err);
      }
    };

    const runSearch = async (query: string) => {
      openExternal.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      contentArea.replaceChildren();
      const loading = document.createElement('div');
      loading.style.cssText = 'color:#38bdf8;padding:24px;font-size:14px;';
      loading.textContent = `جاري البحث عن "${query}"...`;
      contentArea.append(loading);

      try {
        const resp = await fetch(`/api/web-search?q=${encodeURIComponent(query)}`);
        const data = (await resp.json()) as {results?: WebSearchItem[]};
        showSearchResults(query, data.results ?? []);
      } catch {
        contentArea.replaceChildren();
        const err = document.createElement('div');
        err.style.cssText = 'color:#fca5a5;padding:20px;';
        err.textContent = 'تعذر الاتصال بخدمة البحث الآن.';
        contentArea.append(err);
      }
    };

    backBtn.onclick = () => {
      if (lastResults.length > 0) {
        showSearchResults(lastQuery, lastResults);
      }
    };

    const bookmarks: Array<{label: string; action: () => void}> = [
      {label: 'أخبار مصر والعالم', action: () => void runSearch('أخبار اليوم')},
      {label: 'ويكيبيديا العربية', action: () => void openReaderUrl('https://ar.wikipedia.org/wiki/الصفحة_الرئيسية')},
      {label: 'BBC Arabic', action: () => void openReaderUrl('https://www.bbc.com/arabic')},
      {label: 'التقنية والذكاء الاصطناعي', action: () => void runSearch('artificial intelligence news')},
    ];
    for (const bm of bookmarks) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = bm.label;
      chip.style.cssText =
        'padding:5px 12px;border-radius:999px;border:1px solid rgba(56,189,248,0.3);background:rgba(15,23,42,0.85);color:#7dd3fc;font-size:12px;font-weight:600;flex-shrink:0;';
      chip.onclick = bm.action;
      bookmarksBar.append(chip);
    }

    searchBar.onsubmit = (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      if (/^https?:\/\//i.test(val) || /^[a-z0-9-]+\.[a-z]{2,}(\/.*)?$/i.test(val)) {
        const url = /^https?:\/\//i.test(val) ? val : `https://${val}`;
        void openReaderUrl(url);
      } else {
        void runSearch(val);
      }
    };

    body.append(searchBar, bookmarksBar, contentArea);
    void runSearch(app.id === 'chrome' ? 'أحدث أخبار التكنولوجيا' : 'مصر');
  }

  private renderMapsApp(
    body: HTMLDivElement,
    app: AndroidAppDefinition,
    openExternal: HTMLAnchorElement,
    isMobile: boolean
  ): void {
    const searchBar = document.createElement('form');
    searchBar.style.cssText =
      `display:flex;gap:${isMobile ? '6px' : '8px'};padding:${isMobile ? '8px 10px' : '10px 16px'};background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);flex-shrink:0;flex-wrap:wrap;`;
    this.searchBarEl = searchBar;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = isMobile
      ? 'ابحث في خرائط جوجل...'
      : 'ابحث عن مدينة أو مكان في خرائط جوجل (مثال: Cairo, Pyramids, Dubai)...';
    input.value = 'Cairo';
    input.style.cssText =
      `flex:1;min-width:150px;padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#020617;color:#f8fafc;font-size:${isMobile ? '16px' : '14px'};outline:none;`;

    let satellite = false;
    const satBtn = document.createElement('button');
    satBtn.type = 'button';
    satBtn.textContent = '🛰 قمر صناعي';
    satBtn.style.cssText =
      `padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(16,185,129,0.4);background:rgba(16,185,129,0.14);color:#6ee7b7;font-size:${isMobile ? '12px' : '13px'};font-weight:600;`;

    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.textContent = isMobile ? 'عرض' : 'عرض الخريطة';
    goBtn.style.cssText =
      `padding:${isMobile ? '9px 14px' : '10px 18px'};border-radius:10px;border:none;background:#10b981;color:#fff;font-weight:700;font-size:13px;`;

    searchBar.append(input, satBtn, goBtn);

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'flex:1;width:100%;border:none;background:#0f172a;';

    const loadMap = () => {
      const q = input.value.trim() || 'Cairo';
      const layer = satellite ? 'k' : '';
      iframe.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&t=${layer}&z=13&ie=UTF8&iwloc=&output=embed`;
      openExternal.href = `${app.webUrl}/?q=${encodeURIComponent(q)}`;
    };

    satBtn.onclick = () => {
      satellite = !satellite;
      satBtn.textContent = satellite ? '🗺 خريطة عادية' : '🛰 قمر صناعي';
      loadMap();
    };
    searchBar.onsubmit = (e) => {
      e.preventDefault();
      loadMap();
    };

    body.append(searchBar, iframe);
    loadMap();
  }

  private renderSpotifyApp(
    body: HTMLDivElement,
    app: AndroidAppDefinition,
    openExternal: HTMLAnchorElement,
    isMobile: boolean
  ): void {
    const bar = document.createElement('form');
    bar.style.cssText =
      `display:flex;gap:${isMobile ? '6px' : '8px'};padding:${isMobile ? '8px 10px' : '10px 16px'};background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);flex-shrink:0;flex-wrap:wrap;align-items:center;`;
    this.searchBarEl = bar;

    const presets: Array<{label: string; path: string}> = [
      {label: 'Today Top Hits', path: 'playlist/37i9dQZF1DXcBWIGoYBM5M'},
      {label: 'Arabic Pop', path: 'playlist/37i9dQZF1DX4JAvHpjipBk'},
      {label: 'Lo-Fi Beats', path: 'playlist/37i9dQZF1DWWQRwui0ExPn'},
      {label: 'Cinema Soundtracks', path: 'playlist/37i9dQZF1DX4OzrY981I1W'},
    ];

    const iframe = document.createElement('iframe');
    iframe.allow =
      'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    iframe.style.cssText = 'flex:1;width:100%;border:none;background:#121212;';

    const setSpotifyEmbed = (path: string) => {
      const clean = path.replace(/^\/+/, '');
      iframe.src = `https://open.spotify.com/embed/${clean}?utm_source=generator&theme=0`;
      openExternal.href = `https://open.spotify.com/${clean}`;
    };

    for (const p of presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = p.label;
      chip.style.cssText =
        `padding:${isMobile ? '5px 10px' : '7px 12px'};border-radius:999px;border:1px solid rgba(22,163,74,0.45);background:rgba(22,163,74,0.18);color:#86efac;font-size:${isMobile ? '11px' : '12px'};font-weight:700;`;
      chip.onclick = () => setSpotifyEmbed(p.path);
      bar.append(chip);
    }

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'الصق أي رابط أغنية أو قائمة Spotify...';
    input.style.cssText =
      `flex:1;min-width:${isMobile ? '160px' : '220px'};padding:8px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#020617;color:#f8fafc;font-size:${isMobile ? '16px' : '13px'};outline:none;`;

    const playBtn = document.createElement('button');
    playBtn.type = 'submit';
    playBtn.textContent = 'تشغيل';
    playBtn.style.cssText =
      'padding:8px 16px;border-radius:10px;border:none;background:#16a34a;color:#fff;font-size:13px;font-weight:700;';

    bar.append(input, playBtn);
    bar.onsubmit = (e) => {
      e.preventDefault();
      const val = input.value.trim();
      const m = val.match(/open\.spotify\.com\/((?:track|album|playlist|episode)\/[A-Za-z0-9]+)/);
      if (m) setSpotifyEmbed(m[1]);
    };

    body.append(bar, iframe);
    iframe.src = app.embedUrl!;
  }

  private renderTikTokApp(
    body: HTMLDivElement,
    app: AndroidAppDefinition,
    openExternal: HTMLAnchorElement,
    isMobile: boolean,
    canScreenShare: boolean,
    isAndroid: boolean
  ): void {
    const bar = document.createElement('form');
    bar.style.cssText =
      `display:flex;gap:${isMobile ? '6px' : '8px'};padding:${isMobile ? '8px 10px' : '10px 16px'};background:#0b1324;border-bottom:1px solid rgba(148,163,184,0.14);flex-shrink:0;`;
    this.searchBarEl = bar;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = isMobile
      ? 'الصق رابط فيديو TikTok...'
      : 'الصق رابط فيديو TikTok (مثل .../video/732...) لتشغيله هنا...';
    input.style.cssText =
      `flex:1;min-width:0;padding:${isMobile ? '9px 11px' : '10px 14px'};border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:#020617;color:#f8fafc;font-size:${isMobile ? '16px' : '13px'};outline:none;`;

    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.textContent = isMobile ? 'تشغيل' : 'تشغيل الفيديو';
    goBtn.style.cssText =
      `padding:${isMobile ? '9px 14px' : '10px 18px'};border-radius:10px;border:none;background:#06b6d4;color:#020617;font-weight:700;font-size:13px;flex-shrink:0;`;

    bar.append(input, goBtn);

    const frameWrap = document.createElement('div');
    frameWrap.style.cssText =
      'flex:1;display:flex;align-items:center;justify-content:center;background:#020617;padding:16px;gap:20px;flex-wrap:wrap;overflow-y:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;';

    const infoBox = document.createElement('div');
    infoBox.style.cssText =
      'max-width:440px;display:flex;flex-direction:column;gap:12px;text-align:right;';
    const h = document.createElement('h3');
    h.textContent = 'تيك توك 4K • TikTok';
    h.style.cssText = 'margin:0;font-size:22px;color:#f8fafc;';
    const p = document.createElement('p');
    p.textContent =
      'الصق رابط أي فيديو TikTok بالأعلى لتشغيله مباشرة داخل النظارة، أو افتح تيك توك الكامل وبثه على شاشة الـ 4K أو من هاتفك الأندرويد.';
    p.style.cssText = 'margin:0;color:#94a3b8;line-height:1.6;font-size:14px;';

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;';

    const openLink = document.createElement('a');
    openLink.href = app.webUrl;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = 'فتح TikTok في المتصفح ↗';
    openLink.style.cssText =
      'padding:10px 16px;border-radius:10px;background:#06b6d4;color:#020617;font-weight:700;font-size:13px;text-decoration:none;';

    let secondaryControl: HTMLElement;
    if (canScreenShare) {
      const mirrorBtn = document.createElement('button');
      mirrorBtn.type = 'button';
      mirrorBtn.textContent = '📺 بث على الشاشة 4K';
      mirrorBtn.style.cssText =
        'padding:10px 16px;border-radius:10px;border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.16);color:#38bdf8;font-weight:700;font-size:13px;';
      mirrorBtn.onclick = () => {
        this.close();
        this.onMirrorTabRequested?.();
      };
      secondaryControl = mirrorBtn;
    } else {
      const nativeLink = document.createElement('a');
      nativeLink.href = isAndroid ? app.androidIntentUrl : app.webUrl;
      nativeLink.target = isAndroid ? '_self' : '_blank';
      nativeLink.rel = 'noopener noreferrer';
      nativeLink.textContent = '📱 فتح تطبيق TikTok';
      nativeLink.style.cssText =
        'padding:10px 16px;border-radius:10px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.16);color:#34d399;font-weight:700;font-size:13px;text-decoration:none;';
      secondaryControl = nativeLink;
    }

    btnRow.append(openLink, secondaryControl);
    infoBox.append(h, p, btnRow);

    const playerBox = document.createElement('iframe');
    playerBox.style.cssText =
      `width:${isMobile ? '100%' : '325px'};max-width:325px;height:${isMobile ? '440px' : '540px'};border:none;border-radius:16px;background:#000;display:none;`;
    playerBox.allow = 'autoplay; encrypted-media; fullscreen';

    bar.onsubmit = (e) => {
      e.preventDefault();
      const val = input.value.trim();
      const m = val.match(/\/video\/(\d+)/);
      if (m) {
        playerBox.src = `https://www.tiktok.com/embed/v2/${m[1]}`;
        playerBox.style.display = 'block';
        openExternal.href = val;
      }
    };

    frameWrap.append(infoBox, playerBox);
    body.append(bar, frameWrap);
  }

  private renderPlayStoreApp(
    body: HTMLDivElement,
    onClose?: () => void,
    isMobile = false
  ): void {
    const wrap = document.createElement('div');
    wrap.style.cssText =
      `flex:1;overflow-y:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:${isMobile ? '12px' : '20px'};display:flex;flex-direction:column;gap:14px;`;

    const head = document.createElement('div');
    head.textContent = 'متجر تطبيقات HoloScreen Android — اضغط على أي تطبيق لتشغيله فوراً';
    head.style.cssText = `font-size:${isMobile ? '14px' : '15px'};font-weight:700;color:#5eead4;`;
    wrap.append(head);

    const grid = document.createElement('div');
    grid.style.cssText =
      `display:grid;grid-template-columns:repeat(auto-fill,minmax(${isMobile ? '152px' : '210px'},1fr));gap:${isMobile ? '10px' : '12px'};`;

    for (const item of ANDROID_APPS) {
      if (item.id === 'playstore') continue;
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.style.cssText =
        `display:flex;align-items:center;gap:${isMobile ? '10px' : '12px'};padding:${isMobile ? '10px' : '12px'};border-radius:14px;border:1px solid rgba(148,163,184,0.22);background:#0f172a;text-align:left;cursor:pointer;`;

      const ic = document.createElement('span');
      ic.textContent = item.glyph;
      ic.style.cssText = `width:${isMobile ? '38px' : '44px'};height:${isMobile ? '38px' : '44px'};border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:${isMobile ? '19px' : '22px'};font-weight:700;background:${item.primaryColor};color:#fff;flex-shrink:0;`;

      const info = document.createElement('div');
      info.style.cssText = 'min-width:0;';
      const n = document.createElement('div');
      n.textContent = `${item.name} • ${item.arabicName}`;
      n.style.cssText = `font-size:${isMobile ? '13px' : '14px'};font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
      const d = document.createElement('div');
      d.textContent = item.category;
      d.style.cssText = 'font-size:12px;color:#94a3b8;';
      info.append(n, d);

      tile.append(ic, info);
      tile.onclick = () => {
        if (this.onSwitchApp) {
          this.onSwitchApp(item);
        } else {
          this.open(item, onClose);
        }
      };
      grid.append(tile);
    }

    wrap.append(grid);
    body.append(wrap);
  }

  private renderSocialOrMailApp(
    body: HTMLDivElement,
    app: AndroidAppDefinition,
    openExternal: HTMLAnchorElement,
    isMobile: boolean,
    canScreenShare: boolean,
    isAndroid: boolean
  ): void {
    const container = document.createElement('div');
    container.style.cssText =
      `flex:1;overflow-y:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${isMobile ? '14px' : '18px'};padding:${isMobile ? '18px' : '28px'};text-align:center;`;

    const bigBadge = document.createElement('div');
    bigBadge.textContent = app.glyph;
    bigBadge.style.cssText = `width:${isMobile ? '64px' : '78px'};height:${isMobile ? '64px' : '78px'};border-radius:20px;display:flex;align-items:center;justify-content:center;font-size:${isMobile ? '32px' : '40px'};font-weight:700;background:${app.primaryColor};color:#fff;flex-shrink:0;`;

    const heading = document.createElement('h2');
    heading.textContent = `${app.name} — ${app.arabicName}`;
    heading.style.cssText = `margin:0;color:#f8fafc;font-size:${isMobile ? '20px' : '24px'};`;

    const desc = document.createElement('p');
    desc.textContent =
      `تطبيق ${app.arabicName} (${app.packageName}) محمي من مواقع التواصل بوضع الخصوصية ولا يسمح بالعرض المباشر داخل نافذة فرعية. يمكنك فتحه وتشغيله فوراً بإحدى الطرق التالية:`;
    desc.style.cssText = 'margin:0;color:#94a3b8;max-width:580px;line-height:1.65;font-size:14px;';

    const actionsGrid = document.createElement('div');
    actionsGrid.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center;width:100%;max-width:520px;';

    const openAppLink = document.createElement('a');
    openAppLink.href = app.webUrl;
    openAppLink.target = '_blank';
    openAppLink.rel = 'noopener noreferrer';
    openAppLink.textContent = `1. فتح ${app.arabicName} في المتصفح ↗`;
    openAppLink.style.cssText = `padding:12px 18px;border-radius:12px;background:${app.primaryColor};color:#fff;font-size:14px;font-weight:700;text-decoration:none;flex:1 1 220px;`;
    openExternal.href = app.webUrl;

    let secondControl: HTMLElement;
    if (canScreenShare) {
      const mirrorNowBtn = document.createElement('button');
      mirrorNowBtn.type = 'button';
      mirrorNowBtn.textContent = '2. عرض النافذة على شاشة الـ 4K';
      mirrorNowBtn.style.cssText =
        'padding:12px 18px;border-radius:12px;border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.16);color:#38bdf8;font-size:14px;font-weight:700;flex:1 1 220px;';
      mirrorNowBtn.onclick = () => {
        this.close();
        this.onMirrorTabRequested?.();
      };
      secondControl = mirrorNowBtn;
    } else {
      const nativeAppBtn = document.createElement('a');
      nativeAppBtn.href = isAndroid ? app.androidIntentUrl : app.webUrl;
      nativeAppBtn.target = isAndroid ? '_self' : '_blank';
      nativeAppBtn.rel = 'noopener noreferrer';
      nativeAppBtn.textContent = `2. فتح تطبيق ${app.arabicName} المثبت على الهاتف 📱`;
      nativeAppBtn.style.cssText =
        'padding:12px 18px;border-radius:12px;border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.16);color:#38bdf8;font-size:14px;font-weight:700;text-decoration:none;flex:1 1 220px;';
      secondControl = nativeAppBtn;
    }

    const phoneBtn = document.createElement('button');
    phoneBtn.type = 'button';
    phoneBtn.textContent = '3. بث شاشة هاتف لنظارة XR 📡';
    phoneBtn.style.cssText =
      'padding:12px 18px;border-radius:12px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.18);color:#34d399;font-size:14px;font-weight:700;flex:1 1 220px;';
    phoneBtn.onclick = () => {
      this.close();
      this.onLaunchOnPhoneRequested?.(app);
      this.onConnectPhoneRequested?.();
    };

    actionsGrid.append(openAppLink, secondControl, phoneBtn);
    container.append(bigBadge, heading, desc, actionsGrid);
    body.append(container);
  }

  close(): void {
    if (this.container) {
      this.container.remove();
      this.container = null;
      this.cardEl = null;
      this.headerEl = null;
      this.searchBarEl = null;
      this.cinemaBtn = null;
    }
  }
}
