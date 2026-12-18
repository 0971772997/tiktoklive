// Tiện ích tên bài và parser LRC dùng trong kiểm thử/chuẩn hóa.

const JUNK = /\b(official|music\s*video|mv|m\/v|lyrics?|lyric\s*video|audio|video|visuali[sz]er|hd|4k|8d|remaster(ed)?|ver(sion)?\.?|tiktok|vietsub|engsub|kara(oke)?|live\s*session|teaser|performance|prod\.?.*)\b/i;

export function cleanTitle(raw) {
  let s = String(raw || '');
  // bỏ ngoặc chứa chữ rác: (Official MV), [Lyrics], 【MV】...
  s = s.replace(/[(\[【「](.*?)[)\]】」]/g, (m, inner) => (JUNK.test(inner) ? ' ' : m));
  s = s.split(/\s[|｜]\s?|\s#/)[0];
  s = s.replace(/["“”]/g, ' ').replace(/(^|\s)['‘’]+|['‘’]+(?=\s|$)/g, '$1');
  s = s.replace(/\b(ft\.?|feat\.?|featuring)\s.*$/i, ' ');
  s = s.replace(/\s+x\s+[^-–]*$/i, ' ');
  s = s.replace(/\b(official|mv|lyrics?|audio)\b/gi, ' ');
  return s.replace(/\s{2,}/g, ' ').replace(/^[\s\-–]+|[\s\-–]+$/g, '').trim();
}

export function parseLRC(lrc) {
  if (!lrc) return null;
  const lines = [];
  for (const row of String(lrc).split(/\r?\n/)) {
    const tags = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const text = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) {
      const sec = parseInt(t[1], 10) * 60 + parseFloat(t[2].replace(':', '.'));
      lines.push({ t: Math.round(sec * 100) / 100, text });
    }
  }
  lines.sort((x, y) => x.t - y.t);
  // gộp các dòng trống liền nhau thành 1 dấu nhạc
  const out = [];
  for (const l of lines) {
    if (!l.text && out.length && !out[out.length - 1].text) continue;
    out.push(l);
  }
  return out.length ? out : null;
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Fallback đời cũ: tìm lời theo tên bài trong LRCLIB khi video YouTube không có caption.
async function getJson(url, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'TikTokLiveMusic/1.0' }, signal: ctrl.signal });
    return res.ok ? await res.json() : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

function lyricScore(item, words, duration) {
  if (!item || item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) return -1;
  let score = item.syncedLyrics ? 50 : 10;
  if (duration && item.duration) {
    const diff = Math.abs(item.duration - duration);
    if (diff <= 3) score += 40;
    else if (diff <= 8) score += 25;
    else if (diff <= 20) score += 5;
    else score -= 30;
  }
  const hay = norm(item.trackName + ' ' + item.artistName);
  const hits = words.filter((w) => hay.includes(w)).length;
  return score + (words.length ? Math.round(hits / words.length * 40) : 0);
}

export async function findLyrics({ title, author = '', duration = 0 }) {
  const clean = cleanTitle(title);
  if (!clean) return null;
  const parts = clean.split(/\s[-–—]\s/).map((x) => x.trim()).filter(Boolean);
  const queries = [`https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`];
  if (parts.length > 1) queries.push(`https://lrclib.net/api/search?track_name=${encodeURIComponent(parts.slice(1).join(' '))}&artist_name=${encodeURIComponent(parts[0])}`);
  else if (author) queries.push(`https://lrclib.net/api/search?track_name=${encodeURIComponent(clean)}&artist_name=${encodeURIComponent(author)}`);
  const words = norm(clean).split(' ').filter((w) => w.length > 1);
  const lists = await Promise.all(queries.map((url) => getJson(url)));
  let best = null, bestScore = 44;
  for (const list of lists) for (const item of Array.isArray(list) ? list.slice(0, 15) : []) {
    const score = lyricScore(item, words, duration);
    if (score > bestScore) { best = item; bestScore = score; }
  }
  if (!best) return null;
  const synced = parseLRC(best.syncedLyrics);
  return {
    track: best.trackName || '', artist: best.artistName || '',
    duration: Number(best.duration) || 0,
    synced,
    plain: synced ? null : (best.plainLyrics || null),
    approx: !!(duration && best.duration && Math.abs(best.duration - duration) > 6)
  };
}

export async function searchLyrics(query, limit = 12) {
  const clean = cleanTitle(query);
  if (!clean) return [];
  const list = await getJson(`https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`);
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) continue;
    const key = `${norm(item.trackName)}|${norm(item.artistName)}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      videoId: `lrclib:${item.id}`,
      title: item.trackName || clean,
      author: item.artistName || '',
      duration: Number(item.duration) || 0,
      thumbnail: '',
      lyrics: {
        track: item.trackName || '',
        artist: item.artistName || '',
        synced: parseLRC(item.syncedLyrics),
        plain: item.syncedLyrics ? null : (item.plainLyrics || null),
        approx: false
      }
    });
    if (out.length >= limit) break;
  }
  return out;
}

export { norm as normText };
