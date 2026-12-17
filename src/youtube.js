// Tìm bài trên YouTube (đọc trang kết quả tìm kiếm, không cần API key)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'user-agent': UA,
  'accept-language': 'vi-VN,vi;q=0.9,en;q=0.8',
  cookie: 'CONSENT=YES+cb; SOCS=CAI'
};
const SEARCH_CACHE_MS = 5 * 60 * 1000;
const MIN_REQUEST_GAP_MS = 500;
const DEFAULT_COOLDOWN_MS = 2 * 60 * 1000;
const MAX_COOLDOWN_MS = 60 * 60 * 1000;
const searchCache = new Map();
const searchInFlight = new Map();
let requestTail = Promise.resolve();
let nextRequestAt = 0;
let cooldownUntil = 0;
let consecutiveRateLimits = 0;

export class YouTubeRateLimitError extends Error {
  constructor() {
    const seconds = Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
    super(`YouTube đang giới hạn yêu cầu (HTTP 429). Vui lòng thử lại sau khoảng ${Math.ceil(seconds / 60)} phút.`);
    this.name = 'YouTubeRateLimitError';
  }
}

export function parseYouTubeId(text) {
  const m = String(text || '').match(
    /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?v=)([A-Za-z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

export function parseDuration(str) {
  if (!str) return 0;
  const parts = String(str).trim().split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function thumb(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function extractJson(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  let i = html.indexOf('{', start);
  if (i < 0) return null;
  // Đếm ngoặc để cắt đúng object JSON (bỏ qua ngoặc nằm trong chuỗi)
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(i, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function textOf(t) {
  if (!t) return '';
  if (typeof t === 'string') return t;
  if (t.simpleText) return t.simpleText;
  if (t.content) return t.content;
  if (Array.isArray(t.runs)) return t.runs.map((r) => r.text).join('');
  return '';
}

function isNonMusicVideo(title) {
  const normalized = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\b(?:full\s+(?:movie|film|episode|drama)|movie\s+(?:recap|explained|clip)|film\s+scene|(?:official\s+)?trailer|teaser|(?:tap|episode)\s*\d+|s\d{1,2}\s*e\d{1,2}|season\s+\d+|phim\s+(?:full|bo|ngan)|full\s+tap|tap\s+phim|tron\s+bo)\b/.test(normalized);
}

function collect(node, out, limit) {
  if (!node || typeof node !== 'object' || out.length >= limit) return;
  if (Array.isArray(node)) {
    for (const n of node) collect(n, out, limit);
    return;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const v = node.videoRenderer;
    const lengthText = textOf(v.lengthText);
    out.push({
      videoId: v.videoId,
      title: textOf(v.title),
      author: textOf(v.ownerText) || textOf(v.longBylineText) || textOf(v.shortBylineText),
      duration: parseDuration(lengthText),
      isLive: !lengthText,
      thumbnail: thumb(v.videoId)
    });
    return;
  }
  if (node.lockupViewModel && node.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
    const l = node.lockupViewModel;
    const meta = l.metadata?.lockupMetadataViewModel;
    const json = JSON.stringify(l);
    const dur = json.match(/"text":"(\d{1,2}:\d{2}(?::\d{2})?)"/);
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const author = rows[0]?.metadataParts?.[0]?.text?.content || '';
    out.push({
      videoId: l.contentId,
      title: meta?.title?.content || '',
      author,
      duration: dur ? parseDuration(dur[1]) : 0,
      isLive: !dur,
      thumbnail: thumb(l.contentId)
    });
    return;
  }
  for (const k of Object.keys(node)) collect(node[k], out, limit);
}

async function getText(url, timeoutMs = 10000) {
  const previous = requestTail;
  let release;
  requestTail = new Promise((resolve) => { release = resolve; });
  await previous;
  try {
    const delay = Math.max(0, nextRequestAt - Date.now());
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (cooldownUntil > Date.now()) throw new YouTubeRateLimitError();

    nextRequestAt = Date.now() + MIN_REQUEST_GAP_MS;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let response;
    try {
      response = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      consecutiveRateLimits++;
      const backoffMs = Math.min(
        DEFAULT_COOLDOWN_MS * (2 ** (consecutiveRateLimits - 1)),
        MAX_COOLDOWN_MS
      );
      const retryAfter = response.headers.get('retry-after')?.trim() || '';
      const seconds = Number(retryAfter);
      const retryAt = retryAfter && Number.isFinite(seconds)
        ? Date.now() + Math.max(1, seconds) * 1000
        : Date.parse(retryAfter);
      cooldownUntil = Math.max(
        cooldownUntil,
        Date.now() + backoffMs,
        Number.isFinite(retryAt) ? retryAt : 0
      );
      throw new YouTubeRateLimitError();
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    consecutiveRateLimits = 0;
    return await response.text();
  } finally {
    release();
  }
}

export async function searchYouTube(query, limit = 10) {
  const normalizedQuery = String(query || '').normalize('NFKC').trim().toLowerCase();
  const key = `${limit}:${normalizedQuery}`;
  const cached = searchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results.map((item) => ({ ...item }));

  let request = searchInFlight.get(key);
  if (!request) {
    request = (async () => {
      const searchText = String(query || '').trim();
      const normalizedText = searchText.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const searchQuery = /\b(?:music|song|audio|nhac|bai hat)\b/i.test(normalizedText) ? searchText : `${searchText} music`;
      const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(searchQuery) + '&sp=EgIQAQ%253D%253D&hl=vi&gl=VN';
      const html = await getText(url);
      const data = extractJson(html, 'var ytInitialData');
      if (!data) throw new Error('Không đọc được kết quả YouTube');
      const out = [];
      collect(data, out, limit * 4);
      const seen = new Set();
      const results = out
        .filter((v) => v.videoId && !isNonMusicVideo(v.title) && !seen.has(v.videoId) && seen.add(v.videoId))
        .slice(0, limit);
      searchCache.set(key, { results, expiresAt: Date.now() + SEARCH_CACHE_MS });
      if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
      return results;
    })();
    searchInFlight.set(key, request);
  }
  try {
    return (await request).map((item) => ({ ...item }));
  } finally {
    if (searchInFlight.get(key) === request) searchInFlight.delete(key);
  }
}

// Lấy thông tin 1 video: tiêu đề, thời lượng, có cho nhúng (embed) không
export async function getVideoInfo(videoId) {
  const html = await getText('https://www.youtube.com/watch?v=' + videoId + '&hl=vi');
  const pr = extractJson(html, 'var ytInitialPlayerResponse');
  if (!pr) throw new Error('Không đọc được thông tin video');
  const d = pr.videoDetails || {};
  const ps = pr.playabilityStatus || {};
  const captionTracks = pr.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  return {
    videoId,
    title: d.title || '',
    author: d.author || '',
    duration: parseInt(d.lengthSeconds || '0', 10) || 0,
    isLive: !!d.isLiveContent && !(parseInt(d.lengthSeconds || '0', 10) > 0),
    playable: ps.status === 'OK',
    playableInEmbed: ps.playableInEmbed !== false,
    reason: ps.reason || '',
    captionTracks,
    thumbnail: thumb(videoId)
  };
}

// Lấy caption track của chính video và mốc thời gian YouTube (JSON3).
// Không suy diễn lời từ kho ngoài; thiếu caption thì trả null.
export async function getYouTubeCaptions(videoId, tracks = null) {
  if (!tracks) {
    const html = await getText('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=vi');
    const pr = extractJson(html, 'var ytInitialPlayerResponse');
    tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  }
  if (!Array.isArray(tracks) || !tracks.length) return null;

  const selected = [...tracks].sort((a, b) => {
    const rank = (t) => (String(t.languageCode || '').toLowerCase().startsWith('vi') ? 100 : 0) + (t.kind === 'asr' ? 0 : 20);
    return rank(b) - rank(a);
  })[0];
  if (!selected?.baseUrl) return null;

  const url = new URL(selected.baseUrl);
  url.searchParams.set('fmt', 'json3');
  const response = await getText(url.toString(), 4000);
  let data;
  try { data = JSON.parse(response); } catch { return null; }
  const lines = [];
  for (const event of data.events || []) {
    if (!Array.isArray(event.segs) || !Number.isFinite(Number(event.tStartMs))) continue;
    const text = event.segs.map((seg) => seg.utf8 || '').join('').replace(/\u200b/g, '').trim();
    if (!text) continue;
    const t = Math.max(0, Number(event.tStartMs) / 1000);
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(prev.t - t) < 0.01 && prev.text === text) continue;
    lines.push({ t: Math.round(t * 100) / 100, text });
  }
  return lines.length ? { lines, language: selected.languageCode || '', track: selected.name?.simpleText || selected.name?.runs?.map((x) => x.text).join('') || '' } : null;
}
