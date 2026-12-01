import {lookup} from 'node:dns/promises';
import type {IncomingMessage, ServerResponse} from 'node:http';
import net from 'node:net';
import {defineConfig, type Plugin} from 'vite';

interface SignalMessage {
  room: string;
  from: string;
  to?: string;
  type: string;
  payload: unknown;
  ts: number;
}

interface RoomPeer {
  role: string;
  res: ServerResponse;
  pingTimer: ReturnType<typeof setInterval>;
}

interface RoomState {
  peers: Map<string, RoomPeer>;
  backlog: SignalMessage[];
  updatedAt: number;
}

const rooms = new Map<string, RoomState>();

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
};

const CURATED_YT_VIDEOS = [
  {
    id: 'LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (Ultra HD)',
    channel: 'Jacob + Katie Schwarz',
    duration: '5:14',
  },
  {
    id: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K - Blender Open Movie',
    channel: 'Blender Foundation',
    duration: '10:34',
  },
  {
    id: 'KLuTLF3x9sA',
    title: 'Norway 4K • Scenic Relaxation Film Ultra HD',
    channel: 'Relaxation Film',
    duration: '3:00:00',
  },
  {
    id: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio 📚 beats to relax/study to',
    channel: 'Lofi Girl',
    duration: 'LIVE',
  },
  {
    id: '5PQYM_KSXag',
    title: '3 Hours of Incredible 4K Nature Footage | BBC Earth',
    channel: 'BBC Earth',
    duration: '3:00:00',
  },
  {
    id: 'Bey4XXJAqS8',
    title: '4K HDR Ambient Tropical Fish & Coral Reef',
    channel: 'TheSilentWatcher',
    duration: '1:00:00',
  },
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .trim();
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS URLs are supported');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Private or local hostnames are not allowed');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Private IP addresses are not allowed');
    }
    return parsed;
  }
  const resolved = await lookup(host, {all: true});
  if (!resolved.length || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
    throw new Error('Target host resolves to a restricted IP address');
  }
  return parsed;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}

async function handleYouTubeSearch(query: string, res: ServerResponse) {
  const q = query.trim() || '4k hdr cinematic nature';
  try {
    const response = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(7000),
      }
    );
    const html = await response.text();
    const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    const videos: Array<{
      id: string;
      title: string;
      channel: string;
      duration: string;
      thumbnail: string;
    }> = [];

    if (match) {
      const data = JSON.parse(match[1]) as unknown;
      const seen = new Set<string>();
      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object' || videos.length >= 16) return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        const obj = node as Record<string, unknown>;
        const vid = (obj.videoRenderer ?? obj.compactVideoRenderer) as
          | Record<string, unknown>
          | undefined;
        if (vid && typeof vid.videoId === 'string' && !seen.has(vid.videoId)) {
          seen.add(vid.videoId);
          const titleObj = vid.title as
            | {runs?: Array<{text?: string}>; simpleText?: string}
            | undefined;
          const ownerObj = (vid.ownerText ?? vid.longBylineText) as
            | {runs?: Array<{text?: string}>}
            | undefined;
          const lengthObj = vid.lengthText as {simpleText?: string} | undefined;
          const title =
            titleObj?.runs?.map((r) => r.text ?? '').join('') ||
            titleObj?.simpleText ||
            'YouTube Video';
          const channel = ownerObj?.runs?.[0]?.text || 'YouTube';
          const duration = lengthObj?.simpleText || 'HD';
          videos.push({
            id: vid.videoId,
            title,
            channel,
            duration,
            thumbnail: `https://i.ytimg.com/vi/${vid.videoId}/hqdefault.jpg`,
          });
          return;
        }
        for (const key of Object.keys(obj)) {
          walk(obj[key]);
        }
      };
      walk(data);
    }

    if (videos.length === 0) {
      sendJson(res, 200, {
        query: q,
        videos: CURATED_YT_VIDEOS.map((v) => ({
          ...v,
          thumbnail: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        })),
      });
      return;
    }

    sendJson(res, 200, {query: q, videos});
  } catch {
    sendJson(res, 200, {
      query: q,
      videos: CURATED_YT_VIDEOS.map((v) => ({
        ...v,
        thumbnail: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      })),
    });
  }
}

function decodeBingTargetUrl(rawHref: string): string {
  const clean = decodeHtmlEntities(rawHref);
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/')) {
      const encoded = parsed.searchParams.get('u');
      if (encoded && encoded.startsWith('a1')) {
        const b64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          return decoded;
        }
      }
    }
  } catch {
    // Keep clean href
  }
  return clean;
}

async function handleWebSearch(query: string, res: ServerResponse) {
  const q = query.trim();
  if (!q) {
    sendJson(res, 200, {query: '', results: []});
    return;
  }

  const results: Array<{
    title: string;
    url: string;
    snippet: string;
    domain: string;
  }> = [];
  const seenUrls = new Set<string>();

  try {
    const [bingRes, wikiRes] = await Promise.allSettled([
      fetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}`, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(6000),
      }).then((r) => r.text()),
      fetch(
        `https://${/[\u0600-\u06FF]/.test(q) ? 'ar' : 'en'}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=3`,
        {signal: AbortSignal.timeout(4000)}
      ).then((r) => r.json() as Promise<{query?: {search?: Array<{title: string; snippet: string}>}}>),
    ]);

    if (bingRes.status === 'fulfilled') {
      const html = bingRes.value;
      const matches = html.matchAll(
        /<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g
      );
      for (const m of matches) {
        if (results.length >= 10) break;
        const url = decodeBingTargetUrl(m[1]);
        if (!url.startsWith('http') || seenUrls.has(url)) continue;
        seenUrls.add(url);
        const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
        const snippet = decodeHtmlEntities((m[3] ?? '').replace(/<[^>]+>/g, ''));
        let domain = '';
        try {
          domain = new URL(url).hostname.replace(/^www\./, '');
        } catch {
          domain = 'web';
        }
        if (title) {
          results.push({title, url, snippet, domain});
        }
      }
    }

    if (wikiRes.status === 'fulfilled') {
      const lang = /[\u0600-\u06FF]/.test(q) ? 'ar' : 'en';
      const wikiItems = wikiRes.value?.query?.search ?? [];
      for (const item of wikiItems) {
        const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
        if (seenUrls.has(url)) continue;
        seenUrls.add(url);
        results.push({
          title: `${item.title} — Wikipedia`,
          url,
          snippet: decodeHtmlEntities(item.snippet.replace(/<[^>]+>/g, '')),
          domain: `${lang}.wikipedia.org`,
        });
      }
    }
  } catch {
    // Fallback below if offline
  }

  sendJson(res, 200, {query: q, results});
}

async function handleBrowseReader(rawUrl: string, res: ServerResponse) {
  try {
    const safeUrl = await assertPublicHttpUrl(rawUrl);
    let upstream = await fetch(safeUrl.href, {
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(7000),
      redirect: 'follow',
    });
    if (upstream.status === 403 || upstream.status === 429) {
      upstream = await fetch(safeUrl.href, {
        headers: {
          'User-Agent': 'HoloScreen4KReader/1.0 (+https://localhost)',
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(7000),
        redirect: 'follow',
      });
    }
    const finalUrl = await assertPublicHttpUrl(upstream.url || safeUrl.href);
    const rawHtml = (await upstream.text()).slice(0, 450_000);

    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch
      ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ''))
      : finalUrl.hostname;

    const links: Array<{label: string; url: string}> = [];
    const seen = new Set<string>();
    for (const m of rawHtml.matchAll(/<a[^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      if (links.length >= 16) break;
      const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).slice(0, 72);
      if (label.length < 3) continue;
      try {
        const resolved = new URL(decodeHtmlEntities(m[1]), finalUrl.href);
        if (
          (resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
          !seen.has(resolved.href)
        ) {
          seen.add(resolved.href);
          links.push({label, url: resolved.href});
        }
      } catch {
        // Ignore invalid relative links
      }
    }

    const stripped = rawHtml
      .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|article|section|br)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    const textContent = decodeHtmlEntities(stripped)
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .slice(0, 12000);

    sendJson(res, 200, {
      ok: true,
      title,
      url: finalUrl.href,
      textContent: textContent || 'لا يوجد نص مقروء في هذه الصفحة — يمكنك فتحها في المتصفح الكامل.',
      links,
    });
  } catch (error) {
    sendJson(res, 400, {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to load page',
    });
  }
}

function cleanupStaleRooms() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, room] of rooms.entries()) {
    if (room.peers.size === 0 && room.updatedAt < cutoff) {
      rooms.delete(id);
    }
  }
}

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    room = {peers: new Map(), backlog: [], updatedAt: Date.now()};
    rooms.set(roomId, room);
  }
  room.updatedAt = Date.now();
  return room;
}

function sendSse(res: ServerResponse, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function handleApiMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void
) {
  const urlStr = req.url ?? '';
  if (!urlStr.startsWith('/api/')) {
    next();
    return;
  }

  const parsedUrl = new URL(urlStr, 'http://localhost');

  if (parsedUrl.pathname === '/api/yt-search' && req.method === 'GET') {
    void handleYouTubeSearch(parsedUrl.searchParams.get('q') ?? '', res);
    return;
  }

  if (parsedUrl.pathname === '/api/web-search' && req.method === 'GET') {
    void handleWebSearch(parsedUrl.searchParams.get('q') ?? '', res);
    return;
  }

  if (parsedUrl.pathname === '/api/browse' && req.method === 'GET') {
    void handleBrowseReader(parsedUrl.searchParams.get('url') ?? '', res);
    return;
  }

  if (parsedUrl.pathname !== '/api/signal') {
    next();
    return;
  }

  if (req.method === 'GET') {
    const roomId = (parsedUrl.searchParams.get('room') ?? '').toUpperCase().slice(0, 12);
    const role = parsedUrl.searchParams.get('role') ?? 'guest';
    if (!roomId) {
      res.statusCode = 400;
      res.end('Missing room parameter');
      return;
    }

    cleanupStaleRooms();
    const room = getOrCreateRoom(roomId);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const existing = room.peers.get(role);
    if (existing) {
      clearInterval(existing.pingTimer);
      try {
        existing.res.end();
      } catch {
        // Ignore already-closed peer stream
      }
    }

    const pingTimer = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(pingTimer);
      }
    }, 15000);

    room.peers.set(role, {role, res, pingTimer});
    sendSse(res, 'connected', {room: roomId, role});

    // Deliver any queued messages intended for this peer
    const remaining: SignalMessage[] = [];
    for (const msg of room.backlog) {
      if (!msg.to || msg.to === role) {
        if (msg.from !== role) sendSse(res, 'signal', msg);
      } else {
        remaining.push(msg);
      }
    }
    room.backlog = remaining;

    // Notify other peers that this peer is online
    for (const [peerRole, peer] of room.peers.entries()) {
      if (peerRole !== role) {
        sendSse(peer.res, 'signal', {
          room: roomId,
          from: role,
          to: peerRole,
          type: 'peer-joined',
          payload: {role},
          ts: Date.now(),
        });
      }
    }

    req.on('close', () => {
      clearInterval(pingTimer);
      const current = room.peers.get(role);
      if (current?.res === res) {
        room.peers.delete(role);
      }
    });
    return;
  }

  if (req.method === 'POST') {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Partial<SignalMessage>;
        const roomId = String(body.room ?? '').toUpperCase().slice(0, 12);
        const from = String(body.from ?? 'unknown');
        const to = body.to ? String(body.to) : undefined;
        const type = String(body.type ?? '');

        if (!roomId || !type) {
          res.statusCode = 400;
          res.end(JSON.stringify({error: 'Invalid signal payload'}));
          return;
        }

        const room = getOrCreateRoom(roomId);
        const msg: SignalMessage = {
          room: roomId,
          from,
          to,
          type,
          payload: body.payload ?? null,
          ts: Date.now(),
        };

        let delivered = false;
        for (const [peerRole, peer] of room.peers.entries()) {
          if (peerRole !== from && (!to || to === peerRole)) {
            sendSse(peer.res, 'signal', msg);
            delivered = true;
          }
        }

        if (!delivered) {
          room.backlog.push(msg);
          if (room.backlog.length > 32) {
            room.backlog.shift();
          }
        }

        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({ok: true, delivered}));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({error: 'Malformed JSON'}));
      }
    });
    return;
  }

  res.statusCode = 405;
  res.end('Method not allowed');
}

function signalRelayPlugin(): Plugin {
  return {
    name: 'holoscreen-api-and-signal-relay',
    configureServer(server) {
      server.middlewares.use(handleApiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApiMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [signalRelayPlugin()],
  server: {
    host: '0.0.0.0',
    port: 3000,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
  },
});
