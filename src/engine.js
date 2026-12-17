// Bộ xử lý chính: hàng chờ, lệnh chat, quà tặng, vote skip, nhạc dự phòng, thống kê
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { searchYouTube, getVideoInfo, getYouTubeCaptions, parseYouTubeId, thumb, YouTubeRateLimitError } from './youtube.js';
import { cleanTitle, normText } from './lyrics.js';
import { DEFAULT_SETTINGS, mergeDeep, migrateSettings } from './defaults.js';
import { DEFAULT_GIFTS } from './gifts.js';
import { Seats } from './seats.js';

const newId = () => crypto.randomBytes(5).toString('hex');
const lc = (s) => String(s || '').toLowerCase().trim();
const fold = (s) => lc(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const freshStats = () => ({ likes: 0, follows: 0, shares: 0, joins: 0, totalCoins: 0, gifters: {}, requests: 0, played: 0, startedAt: Date.now() });
const HOST = { uniqueId: 'host', nickname: 'Chủ phòng', avatar: '', isHost: true, isMod: true, isFollower: true };
const ACTION_ORDER = ['playnow', 'skip', 'priority'];
const BAD_VERSION = /\b(karaoke|beat|instrumental|tone nam|tone nu|ha tong|nhac nen|remix|cover|lofi|speed up|sped up|nightcore|8d|1 hour|1 gio|reaction|mashup|slowed|reverb|live|the voice|giong hat viet|x factor|got talent|audition|hat lai)\b/;

export class Engine extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    const { settings: saved, migrated } = migrateSettings(store.load('settings', {}));
    this.settings = mergeDeep(structuredClone(DEFAULT_SETTINGS), saved);
    delete this.settings.overlay.showVideo;
    delete this.settings.overlay.showLeaderboard;
    if (migrated) this.saveSettings();
    const s = store.load('session', {});
    this.current = s.current || null;
    this.queue = Array.isArray(s.queue) ? s.queue : [];
    this.history = Array.isArray(s.history) ? s.history : [];
    this.stats = { ...freshStats(), ...(s.stats || {}) };
    this.credits = s.credits || {};
    this.volume = Number.isFinite(s.volume) ? s.volume : 80;
    // quà có sẵn + danh sách quà TikTok đã tải lần trước
    const gm = new Map();
    for (const g of [...DEFAULT_GIFTS, ...(store.load('gifts', []) || [])]) if (g?.name) gm.set(String(g.id || g.name), g);
    this.giftList = [...gm.values()].sort((a, b) => a.coins - b.coins);
    this.lyricOffsets = store.load('lyric-offsets', {}); // videoId -> giây (lời sớm/trễ)
    this.paused = false;
    this.position = 0;
    this.skipVotes = new Set();
    this.pending = new Map();      // số lượt tìm bài đang chạy theo user
    this.lastRequestAt = new Map();
    this.lyrics = new Map();       // videoId -> {status, data}
    this.backupRecent = [];
    this.hasPlayer = false;
    this.playerInfo = null; // overlay đang phát tiếng: { obs, blocked, count }
    this.tiktok = { status: 'disconnected', username: '', viewers: 0, error: '' };
    this.likeGoalHit = Math.floor(this.stats.likes / Math.max(1, this.settings.overlay.likeGoal));
    if (this.current) this.ensureLyrics(this.current);
    // ghế khán giả (chỉ giữ trong phiên chạy, khởi động lại là ghế trống)
    this.seats = new Seats({
      settings: () => this.settings.seats,
      layout: () => this.settings.overlay.layout,
      onFx: (d) => this.fx(d),
      onChange: () => this.changed()
    });
    this.seatTimer = setInterval(() => this.seats.tick(), 2000);
    this.seatTimer.unref?.();
  }

  // ---------------------------------------------------------------- state
  changed() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.emit('state'), 30);
    this.store.save('session', () => this.sessionData(), 800);
  }

  sessionData() {
    return { current: this.current, queue: this.queue, history: this.history.slice(0, 100), stats: this.stats, credits: this.credits, volume: this.volume };
  }

  saveSettings() {
    this.store.save('settings', () => this.settings, 200);
  }

  log(text, level = 'info') {
    this.emit('log', { time: Date.now(), level, text });
  }

  fx(data) {
    this.emit('fx', { id: newId(), time: Date.now(), ...data });
  }

  pub(song) {
    if (!song) return null;
    const { alternates, ...rest } = song;
    return rest;
  }

  topGifters(n = 5) {
    return Object.entries(this.stats.gifters)
      .map(([uniqueId, g]) => ({ uniqueId, ...g }))
      .sort((a, b) => b.coins - a.coins)
      .slice(0, n);
  }

  // Bảng quà trên overlay: mỗi quà thật một ô (ảnh, tên, giá, hành động)
  giftActions() {
    const out = [];
    for (const key of ['priority', 'skip', 'playnow']) {
      const a = this.settings.gifts[key];
      if (!a?.enabled) continue;
      if (a.by === 'name') {
        for (const n of (a.names || []).filter(Boolean).slice(0, 2)) {
          const g = this.findGift(n);
          out.push({ key, label: a.label, by: 'name', giftName: g?.name || n, image: g?.image || '', coins: g?.coins ?? null });
        }
      } else {
        out.push({ key, label: a.label, by: 'coins', giftName: '', image: '', coins: Math.max(1, Number(a.coins) || 1) });
      }
    }
    const st = this.settings.seats;
    if (st?.enabled && st.stealEnabled !== false && st.stealGift) {
      const g = this.findGift(st.stealGift);
      out.push({ key: 'steal', label: 'Cướp ghế', by: 'name', giftName: g?.name || st.stealGift, image: g?.image || '', coins: g?.coins ?? null });
    }
    return out;
  }

  findGift(name) {
    const n = fold(name);
    if (!n) return null;
    return this.giftList.find((g) => fold(g.name) === n && g.image) || this.giftList.find((g) => fold(g.name) === n) || null;
  }

  snapshot() {
    const cur = this.current;
    const ly = cur ? this.lyrics.get(cur.videoId) : null;
    return {
      current: this.pub(cur),
      lyrics: cur ? { status: ly?.status || 'loading', data: ly?.data || null, offset: this.lyricOffsets[cur.videoId] || 0 } : null,
      lyricOutputOffset: Number(this.settings.lyricOutputOffset) || 0,
      queue: this.queue.map((s) => this.pub(s)),
      paused: this.paused,
      volume: this.volume,
      position: this.position,
      accepting: this.settings.acceptRequests,
      requestCmd: this.settings.commands.request[0] || '!sr',
      cmds: { skip: this.settings.commands.skip[0] || '', remove: this.settings.commands.remove[0] || '', queue: this.settings.commands.queue[0] || '' },
      rules: { perUser: Number(this.settings.maxPerUser) || 0, maxMin: Number(this.settings.maxDurationMin) || 0 },
      overlay: this.settings.overlay,
      giftActions: this.giftActions(),
      voteSkip: { votes: this.skipVotes.size, needed: this.settings.voteSkipNeeded },
      stats: {
        likes: this.stats.likes, follows: this.stats.follows, shares: this.stats.shares,
        totalCoins: this.stats.totalCoins, requests: this.stats.requests, played: this.stats.played,
        viewers: this.tiktok.viewers || 0, topGifters: this.topGifters(5)
      },
      tiktok: this.tiktok,
      hasPlayer: this.hasPlayer,
      player: this.playerInfo,
      seats: this.seatSnapshot(),
      credits: this.credits
    };
  }

  // ---------------------------------------------------------------- lyrics
  // Tên hiển thị gọn: bỏ "(Official MV)", "| Lyrics"...; có lời bài hát thì dùng tên chuẩn
  decorate(song) {
    if (!song) return song;
    const clean = cleanTitle(song.title) || song.title;
    let name = clean, artist = (song.author || '').replace(/\s*-\s*topic$/i, '').replace(/\s+(official|vevo|channel|music)$/i, '').trim();
    const parts = clean.split(/\s[-–—]\s/).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 2) {
      const au = normText(artist);
      const hit = (p) => au && (au.includes(normText(p)) || normText(p).includes(au));
      if (hit(parts[1]) && !hit(parts[0])) { name = parts[0]; artist = parts[1]; } // "Tên bài - Ca sĩ"
      else { artist = parts[0]; name = parts[1]; }                                // "Ca sĩ - Tên bài"
    }
    // tên bài + ca sĩ chuẩn từ kho lời bài hát (lời đã tải, hoặc bản khớp độ dài lúc tìm bài)
    const ly = this.lyrics.get(song.videoId)?.data;
    for (const m of [ly, song.meta]) {
      if (m?.track && normText(m.track) !== normText(m.artist) && normText(clean).includes(normText(m.track))) {
        name = m.track;
        if (m.artist) artist = this.tidyArtist(m.artist, song.title + ' ' + song.author) || artist;
        break;
      }
    }
    song.name = name;
    song.artist = artist;
    return song;
  }

  // Kho lời hay ghi nhiều tên "A; B; C" → giữ các tên có trong tiêu đề/kênh video, tối đa 2 tên
  tidyArtist(artist, hay) {
    const names = String(artist || '').split(/\s*(?:;|,|&|\/|\bfeat\.?|\bft\.?|\sx\s)\s*/i).map((s) => s.trim()).filter(Boolean);
    if (names.length < 2) return String(artist || '').trim();
    const h = normText(hay);
    const inTitle = names.filter((n) => normText(n) && h.includes(normText(n)));
    return (inTitle.length ? inTitle : names).slice(0, 2).join(', ');
  }

  ensureLyrics(song) {
    if (!song) return;
    this.decorate(song);
    if (this.lyrics.has(song.videoId)) return;
    this.lyrics.set(song.videoId, { status: 'loading', data: null });
    getYouTubeCaptions(song.videoId)
      .catch(() => null)
      .then((captions) => captions?.lines?.length
        ? { synced: captions.lines, source: 'youtube', language: captions.language }
        : null)
      .then((data) => this.lyrics.set(song.videoId, { status: data ? 'found' : 'none', data }))
      .catch(() => this.lyrics.set(song.videoId, { status: 'none', data: null }))
      .finally(() => {
        if (this.lyrics.size > 80) this.lyrics.delete(this.lyrics.keys().next().value);
        for (const s of [this.current, ...this.queue]) if (s?.videoId === song.videoId) this.decorate(s);
        this.changed();
      });
  }

  // ---------------------------------------------------------------- playback
  startSong(song) {
    this.current = song;
    this.position = 0;
    this.paused = false;
    this.skipVotes.clear();
    if (song) {
      song.startedAt = Date.now();
      this.stats.played++;
      this.ensureLyrics(song);
      if (this.queue[0]) this.ensureLyrics(this.queue[0]);
      this.fx({ type: 'nowPlaying', song: this.pub(song) });
      this.log(`▶ Đang phát: ${song.title}${song.requester ? ' — oder bởi @' + song.requester.uniqueId : ''}`);
    }
    this.changed();
  }

  retire(reason) {
    if (!this.current) return;
    this.history.unshift({ ...this.pub(this.current), endedAt: Date.now(), endedReason: reason });
    if (this.history.length > 100) this.history.length = 100;
    if (this.current.source === 'backup') {
      this.backupRecent.unshift(this.current.videoId);
      this.backupRecent.length = Math.min(this.backupRecent.length, 10);
    }
    this.current = null;
  }

  pickBackup() {
    const list = this.settings.useBackup ? this.settings.backupPlaylist || [] : [];
    if (!list.length) return null;
    const avoid = new Set(this.backupRecent.slice(0, Math.max(0, Math.min(5, list.length - 1))));
    const pool = list.filter((s) => !avoid.has(s.videoId));
    const pick = (pool.length ? pool : list)[Math.floor(Math.random() * (pool.length || list.length))];
    return this.decorate({ ...pick, uid: newId(), thumbnail: pick.thumbnail || thumb(pick.videoId), requester: null, source: 'backup', priority: false, addedAt: Date.now(), alternates: [] });
  }

  playNext(reason = 'ended') {
    this.retire(reason);
    const next = this.queue.shift() || this.pickBackup();
    this.startSong(next || null);
  }

  skip(user, via = 'admin') {
    if (!this.current) return false;
    const song = this.pub(this.current);
    this.fx({ type: 'skip', user, song, via });
    this.log(`⏭ Bỏ qua: ${song.title} (${via}${user ? ' @' + user.uniqueId : ''})`);
    this.playNext('skipped');
    return true;
  }

  playNowSong(song, user, via = 'admin') {
    if (!song) return;
    this.queue = this.queue.filter((s) => s.uid !== song.uid);
    if (this.current && this.current.source !== 'backup') {
      // bài đang phát bị chen ngang -> quay lại đầu hàng chờ để phát lại sau
      const back = this.current;
      back.priority = true;
      this.current = null;
      this.queue.unshift(back);
      this.log(`↩ "${back.title}" được đưa lại lên đầu hàng chờ`);
    } else {
      this.retire('interrupted');
    }
    this.fx({ type: 'playnow', user, song: this.pub(song), via });
    this.startSong(song);
  }

  boostSong(song, user, via = 'gift') {
    if (!song) return;
    this.queue = this.queue.filter((s) => s.uid !== song.uid);
    song.priority = true;
    song.boostedAt = Date.now();
    let idx = 0;
    while (idx < this.queue.length && this.queue[idx].priority) idx++;
    this.queue.splice(idx, 0, song);
    this.fx({ type: 'boost', user, song: this.pub(song), pos: idx + 1, via });
    this.log(`🚀 Đẩy lên #${idx + 1}: ${song.title}${user ? ' (@' + user.uniqueId + ')' : ''}`);
    this.changed();
  }

  // ---------------------------------------------------------------- requests
  userQueued(uniqueId) {
    return this.queue.filter((s) => s.requester?.uniqueId === uniqueId);
  }

  reject(user, reason, notify = true) {
    if (notify) this.fx({ type: 'reject', user, reason });
    this.log(`✖ @${user?.uniqueId}: ${reason}`, 'warn');
    return { ok: false, reason };
  }

  isBanned(user) {
    const b = this.settings.bannedUsers.map(lc);
    return b.includes(lc(user.uniqueId)) || b.includes(lc(user.nickname));
  }

  hasBannedWord(text) {
    const t = fold(text);
    return this.settings.bannedWords.some((w) => w && t.includes(fold(w)));
  }

  async resolveSong(query, maxMin = this.settings.maxDurationMin) {
    const lim = Math.max(1, Number(maxMin) || 5);
    const maxDur = lim * 60;
    const tooLong = `Bài dài hơn ${lim} phút — chọn bài ngắn hơn nhé`;
    const id = parseYouTubeId(query);
    if (id) {
      const info = await getVideoInfo(id);
      if (!info.playable) throw new Error('Video không phát được: ' + (info.reason || 'bị chặn'));
      if (!info.playableInEmbed) throw new Error('Video này không cho phát nhúng');
      if (info.isLive) throw new Error('Không nhận video đang livestream');
      if (info.duration > maxDur) throw new Error(tooLong);
      const captions = await getYouTubeCaptions(id, info.captionTracks).catch(() => null);
      return { ...info, captions, captionsLoaded: true, alternates: [] };
    }
    const q = (query + ' ' + (this.settings.searchSuffix || '')).trim();
    const searches = [q];
    if (!/\blyrics?\b/i.test(q)) searches.push((query + ' lyrics').trim());
    const searchAttempts = await Promise.allSettled(searches.map((term) => searchYouTube(term, 10)));
    const resultSets = searchAttempts.filter((x) => x.status === 'fulfilled').map((x) => x.value);
    if (!resultSets.length) {
      const limited = searchAttempts.find((x) => x.status === 'rejected' && x.reason instanceof YouTubeRateLimitError);
      if (limited) throw limited.reason;
      throw new Error('Không đọc được kết quả tìm kiếm YouTube');
    }
    const seenResults = new Set();
    const results = resultSets.flat().filter((r) => r.videoId && !seenResults.has(r.videoId) && seenResults.add(r.videoId));
    const qn = normText(query);
    const qWords = qn.split(' ').filter((w) => w.length > 1);
    const relevance = (c) => {
      const hay = normText(c.title + ' ' + c.author);
      return qWords.length ? qWords.filter((w) => hay.includes(w)).length / qWords.length : 1;
    };
    // Chỉ xét các kết quả đúng bài người xem gõ; bài đúng mà dài quá giới hạn thì báo luôn
    // (không lấy đại một bài khác ngắn hơn)
    // bản karaoke / beat / remix / cover / live... (trừ khi người xem ghi rõ)
    const unwanted = (c) => {
      const m = normText(c.title).match(BAD_VERSION);
      return m && !qn.includes(m[0]);
    };
    const all = results.filter((r) => !r.isLive && r.duration >= 20);
    const best = all.reduce((m, r) => Math.max(m, relevance(r)), 0);
    const near = (r) => relevance(r) >= best - 0.25;
    let candidates = all.filter((r) => r.duration <= maxDur && near(r));
    const longWanted = all.some((r) => r.duration > maxDur && near(r) && !unwanted(r));
    // bản chuẩn dài quá giới hạn thì từ chối, không lấy bản remix/live/cắt ngắn thay vào
    if (longWanted && !candidates.some((c) => !unwanted(c))) throw new Error(tooLong);
    if (!candidates.length) {
      if (all.some((r) => r.duration > maxDur && near(r))) throw new Error(tooLong);
      throw new Error('Không tìm thấy bài phù hợp');
    }
    // Ưu tiên video lyric, sau đó thử các kết quả khác để tìm bản có caption YouTube.
    candidates = [...candidates.filter((c) => !unwanted(c)), ...candidates.filter(unwanted)];
    candidates.sort((a, b) => Number(/\blyrics?\b/i.test(b.title)) - Number(/\blyrics?\b/i.test(a.title)));
    const checks = await Promise.allSettled(candidates.slice(0, 6).map(async (candidate, index) => {
      const info = await getVideoInfo(candidate.videoId);
      if (!info.playable || !info.playableInEmbed || (info.duration && info.duration > maxDur)) return null;
      const captions = await getYouTubeCaptions(candidate.videoId, info.captionTracks).catch((error) => {
        if (error instanceof YouTubeRateLimitError) throw error;
        return null;
      });
      return { candidate, index, info, captions };
    }));
    const checked = checks.map((x) => x.status === 'fulfilled' ? x.value : null);
    const withCaptions = checked.find((x) => x?.captions?.lines?.length);
    if (!withCaptions) {
      const playable = checked.find(Boolean);
      if (playable) {
        return { ...playable.candidate, duration: playable.info.duration || playable.candidate.duration, captionsLoaded: true, alternates: [] };
      }
      const limited = checks.find((x) => x.status === 'rejected' && x.reason instanceof YouTubeRateLimitError);
      if (limited) throw limited.reason;
      throw new Error('Các video tìm được không phát được hoặc không cho nhúng');
    }
    const { candidate, info, captions } = withCaptions;
    const captionAlternates = checked.filter((x) => x?.captions?.lines?.length && x.candidate.videoId !== candidate.videoId).slice(0, 3);
    return {
      ...candidate,
      duration: info.duration || candidate.duration,
      meta: null,
      captions,
      captionsLoaded: true,
      alternates: captionAlternates.map((x) => x.candidate.videoId),
      captionAlternates: captionAlternates.map((x) => ({ videoId: x.candidate.videoId, captions: x.captions }))
    };
  }

  async request(user, query, source = 'chat', mode = 'queue') {
    query = String(query || '').trim().slice(0, 200);
    if (!query) return this.reject(user, `Gõ ${this.settings.commands.request[0] || '!sr'} + tên bài nhé`);
    const isHost = source !== 'chat' || !!user.isHost;
    const isStaff = isHost || !!user.isMod;
    const s = this.settings;
    if (source === 'chat') {
      if (this.isBanned(user)) return this.reject(user, 'Bạn đang bị chặn oder', false);
      if (!s.acceptRequests && !isStaff) return this.reject(user, s.overlay.closedText || 'Đang ngưng nhận bài');
      if (!isStaff) {
        if (s.requestMode === 'follower' && !user.isFollower) return this.reject(user, 'Follow kênh để được oder nhạc nhé ❤️');
        if (s.requestMode === 'gift') {
          const coins = this.stats.gifters[user.uniqueId]?.coins || 0;
          const c = this.credits[user.uniqueId] || {};
          if (coins < s.requestMinCoins && !c.priority && !c.playnow) return this.reject(user, `Tặng quà ≥ ${s.requestMinCoins} xu để được oder 🎁`);
        }
        if (this.queue.length >= s.maxQueue) return this.reject(user, 'Hàng chờ đã đầy');
      }
      if (!isHost) {
        // Mỗi người chỉ có tối đa N bài cùng lúc, TÍNH CẢ BÀI ĐANG PHÁT:
        // bài của mình phát xong (chuyển sang bài người khác) mới được oder tiếp
        const limit = Number(s.maxPerUser) || 0;
        const playing = this.current?.requester?.uniqueId === user.uniqueId ? 1 : 0;
        const queued = this.userQueued(user.uniqueId);
        const searching = this.pending.get(user.uniqueId) || 0;
        if (limit > 0 && playing + queued.length + searching >= limit) {
          let why;
          if (searching) why = 'Đang tìm bài bạn vừa oder, đợi xíu nhé';
          else if (limit === 1 && playing) why = 'Bài của bạn đang phát — hết bài mới oder tiếp được nhé 🎧';
          else if (limit === 1) why = `Bạn đã có 1 bài ở vị trí #${this.queue.indexOf(queued[0]) + 1} — phát xong mới oder tiếp nhé`;
          else why = `Mỗi người tối đa ${limit} bài — đợi bài của bạn phát xong rồi oder tiếp nhé`;
          return this.reject(user, why);
        }
        const last = this.lastRequestAt.get(user.uniqueId) || 0;
        const wait = s.userCooldownSec * 1000 - (Date.now() - last);
        if (wait > 0) return this.reject(user, `Đợi ${Math.ceil(wait / 1000)} giây nữa rồi oder tiếp nhé`);
      }
      if (this.hasBannedWord(query)) return this.reject(user, 'Bài này không được phép');
    }

    this.pending.set(user.uniqueId, (this.pending.get(user.uniqueId) || 0) + 1);
    this.fx({ type: 'searching', user, query });
    let found;
    try {
      // chủ phòng thêm bài từ trang điều khiển thì không bị giới hạn độ dài của người xem
      found = await this.resolveSong(query, isHost ? Math.max(60, Number(s.maxDurationMin) || 0) : s.maxDurationMin);
    } catch (e) {
      return this.reject(user, e.message || 'Lỗi tìm bài');
    } finally {
      const n = (this.pending.get(user.uniqueId) || 1) - 1;
      if (n > 0) this.pending.set(user.uniqueId, n); else this.pending.delete(user.uniqueId);
    }

    if (source === 'chat' && this.hasBannedWord(found.title)) return this.reject(user, 'Bài này không được phép');
    if (s.blockDuplicates) {
      if (this.current?.videoId === found.videoId) return this.reject(user, `"${found.title}" đang phát rồi`);
      const at = this.queue.findIndex((q) => q.videoId === found.videoId);
      if (at >= 0) return this.reject(user, `"${found.title}" đã có ở vị trí #${at + 1}`);
    }
    // bài vừa phát (do người xem oder) trong recentBlockMin phút gần đây thì chưa cho oder lại; chủ phòng thêm thì không chặn
    const recentMin = Number(s.recentBlockMin) || 0;
    if (source === 'chat' && recentMin > 0) {
      const ago = this.history.find((h) => h.videoId === found.videoId && h.source !== 'backup' && Date.now() - (h.endedAt || 0) < recentMin * 60000);
      if (ago) {
        const left = Math.max(1, Math.ceil((ago.endedAt + recentMin * 60000 - Date.now()) / 60000));
        return this.reject(user, `"${found.name || found.title}" vừa phát xong — ${left} phút nữa mới oder lại được, chọn bài khác nhé`);
      }
    }

    const song = {
      uid: newId(),
      videoId: found.videoId,
      title: found.title,
      author: found.author,
      duration: found.duration || 0,
      thumbnail: found.thumbnail || thumb(found.videoId),
      requester: { uniqueId: user.uniqueId, nickname: user.nickname, avatar: user.avatar || '' },
      source,
      priority: false,
      addedAt: Date.now(),
      query,
      meta: found.meta || null,
      alternates: found.alternates || []
    };
    this.lastRequestAt.set(user.uniqueId, Date.now());
    this.stats.requests++;
    if (found.captionsLoaded) {
      const captions = found.captions;
      const data = captions?.lines?.length
        ? { synced: captions.lines, source: 'youtube', language: captions.language }
        : null;
      this.lyrics.set(song.videoId, { status: data ? 'found' : 'none', data });
    }
    for (const alt of found.captionAlternates || []) {
      if (alt.videoId && alt.captions?.lines?.length) this.lyrics.set(alt.videoId, { status: 'found', data: { synced: alt.captions.lines, source: 'youtube', language: alt.captions.language } });
    }
    this.ensureLyrics(song);

    // dùng lượt quà đã tặng trước (nếu có)
    const cr = this.credits[user.uniqueId];
    if (mode === 'queue' && cr?.playnow > 0) { cr.playnow--; mode = 'now'; this.cleanCredits(user.uniqueId); }
    else if (mode === 'queue' && cr?.priority > 0) { cr.priority--; mode = 'top'; this.cleanCredits(user.uniqueId); }

    if (mode === 'now') {
      this.playNowSong(song, user, source === 'chat' ? 'credit' : 'admin');
      return { ok: true, song: this.pub(song), pos: 0 };
    }

    if (mode === 'top') {
      this.queue.push(song);
      this.boostSong(song, user, source === 'chat' ? 'credit' : 'admin');
    } else {
      this.queue.push(song);
    }
    const pos = this.queue.indexOf(song) + 1;
    this.fx({ type: 'request', user, song: this.pub(song), pos });
    this.log(`🎵 @${user.uniqueId} oder: ${song.name || song.title}${song.artist ? ' — ' + song.artist : ''} → #${pos}`);

    if (!this.current) this.playNext('idle');
    else if (this.current.source === 'backup' && s.interruptBackup !== false) this.playNext('replaced');
    else this.changed();
    return { ok: true, song: this.pub(song), pos };
  }

  cleanCredits(id) {
    const c = this.credits[id];
    if (c && !c.priority && !c.playnow) delete this.credits[id];
  }

  addCredit(user, key, n = 1) {
    const c = (this.credits[user.uniqueId] ||= { priority: 0, playnow: 0, nickname: user.nickname });
    c[key] = (c[key] || 0) + n;
    this.fx({ type: 'credit', user, action: key, label: this.settings.gifts[key]?.label, n: c[key], cmd: this.settings.commands.request[0] || '!sr' });
    this.log(`🎟 @${user.uniqueId} có ${c[key]} lượt "${this.settings.gifts[key]?.label}" (chưa có bài trong hàng chờ)`);
    this.changed();
  }

  // ---------------------------------------------------------------- chat
  matchCmd(lower, list) {
    return (list || []).map(lc).filter(Boolean).sort((a, b) => b.length - a.length)
      .find((c) => lower === c || lower.startsWith(c + ' '));
  }

  onChat({ user, text }) {
    const raw = String(text || '').trim();
    const lower = raw.toLowerCase();
    const c = this.settings.commands;
    let cmd;
    this.seats.touch(user);
    if (!this.isBanned(user)) {
      if (this.seats.isJoin(raw)) return void this.seats.join(user);
      if (this.seats.isLeave(raw)) return void this.seats.leave(user);
      // người đang ngồi ghế: lời chat hiện thành bong bóng trên đầu nhân vật
      if (this.settings.seats.bubbles && this.seats.seatOf(user.uniqueId) >= 0 && raw) {
        this.fx({ type: 'say', uniqueId: user.uniqueId, text: raw.slice(0, 60) });
      }
    }
    if ((cmd = this.matchCmd(lower, c.request))) {
      return this.request(user, raw.slice(cmd.length).trim(), 'chat');
    }
    if (this.isBanned(user)) return;
    if (this.matchCmd(lower, c.skip)) return this.voteSkip(user);
    if (this.matchCmd(lower, c.remove)) return this.removeLast(user);
    if (this.matchCmd(lower, c.song)) {
      if (this.current) this.fx({ type: 'info', user, icon: '🎧', text: `Đang phát: ${this.current.title}` });
      return;
    }
    if (this.matchCmd(lower, c.queue)) {
      const mine = this.queue.map((s, i) => ({ s, i })).filter((x) => x.s.requester?.uniqueId === user.uniqueId);
      const text = mine.length
        ? mine.map((x) => `#${x.i + 1} ${x.s.title}`).join(' · ')
        : `Bạn chưa có bài nào. Hàng chờ: ${this.queue.length} bài`;
      this.fx({ type: 'info', user, icon: '📜', text });
    }
  }

  voteSkip(user) {
    if (!this.current) return;
    const s = this.settings;
    if ((s.modsCanSkip && (user.isMod || user.isHost)) ) return this.skip(user, 'mod');
    if (s.requesterCanSkip && this.current.requester?.uniqueId === user.uniqueId) return this.skip(user, 'requester');
    this.skipVotes.add(user.uniqueId);
    const needed = Math.max(1, Number(s.voteSkipNeeded) || 5);
    if (this.skipVotes.size >= needed) return this.skip(user, 'vote');
    this.fx({ type: 'vote', user, votes: this.skipVotes.size, needed });
    this.changed();
  }

  removeLast(user) {
    const mine = this.userQueued(user.uniqueId);
    const last = mine[mine.length - 1];
    if (!last) return;
    this.queue = this.queue.filter((s) => s.uid !== last.uid);
    this.fx({ type: 'removed', user, song: this.pub(last) });
    this.log(`🗑 @${user.uniqueId} tự xoá: ${last.title}`);
    this.changed();
  }

  // ---------------------------------------------------------------- gifts
  // count = số quà MỚI trong sự kiện này; streak = tổng quà của combo tính tới giờ
  matchGiftAction(gift, count = 1, streak = count) {
    const acts = this.settings.gifts;
    const name = fold(gift.name);
    // Theo tên quà: mỗi quà tặng ra = 1 lượt, chạy ngay
    for (const key of ACTION_ORDER) {
      const a = acts[key];
      if (a?.enabled && a.by === 'name' && name && (a.names || []).some((n) => fold(n) === name)) return { key, units: count };
    }
    // Theo số xu: chạy ngay lúc tổng xu của combo vừa vượt ngưỡng
    const coins = Number(gift.coins) || 0;
    const now = coins * streak, before = coins * Math.max(0, streak - count);
    let best = null, bestCoins = -1;
    for (const key of ACTION_ORDER) {
      const a = acts[key];
      const t = Math.max(1, Number(a?.coins) || 0);
      if (a?.enabled && a.by === 'coins' && now >= t && before < t && t > bestCoins) { best = key; bestCoins = t; }
    }
    return best ? { key: best, units: 1 } : null;
  }

  onGift({ user, gift, count = 1, streak }) {
    this.seats.touch(user);
    count = Math.max(1, Number(count) || 1);
    streak = Math.max(count, Number(streak) || count);
    const coins = Number(gift.coins) || 0;
    const total = coins * count;
    const g = (this.stats.gifters[user.uniqueId] ||= { nickname: user.nickname, avatar: user.avatar, coins: 0 });
    g.coins += total;
    g.nickname = user.nickname;
    if (user.avatar) g.avatar = user.avatar;
    this.stats.totalCoins += total;
    if (!gift.image) gift.image = this.findGift(gift.name)?.image || '';

    const match = this.matchGiftAction(gift, count, streak);
    const label = match ? this.settings.gifts[match.key].label : '';
    const seatSteal = this.seats.isStealGift(gift);
    this.fx({ type: 'gift', user, gift, count, streak, total, streakTotal: coins * streak, action: match?.key || null, actionLabel: label, seatSteal });
    // quà cướp ghế (mặc định Rose): mỗi quà một lượt — quà đầu cướp/lấy ghế, quà sau cộng thêm khiên
    if (seatSteal) for (let i = 0; i < count; i++) this.seats.steal(user);
    this.log(`🎁 @${user.uniqueId} tặng ${gift.name} x${count}${streak > count ? ` (combo x${streak})` : ''} — ${total} xu${label ? ' → ' + label : ''}`);
    if (!match) return this.changed();

    const units = match.units;
    if (match.key === 'skip') {
      // mỗi quà skip 1 bài; quà thứ 2 trở đi trong combo không skip bài của chính người tặng
      for (let i = 0; i < units && this.current; i++) {
        const nth = streak - count + i;
        if (nth > 0 && this.current.requester?.uniqueId === user.uniqueId) {
          this.log(`⏭ Không skip tiếp vì đang phát bài của chính @${user.uniqueId}`);
          break;
        }
        this.skip(user, 'gift');
      }
      this.changed();
      return;
    }
    if (match.key === 'playnow') {
      let left = units;
      const mine = this.userQueued(user.uniqueId);
      if (mine[0]) { this.playNowSong(mine[0], user, 'gift'); left--; }
      if (left > 0) this.addCredit(user, 'playnow', left);
      else this.changed();
      return;
    }
    if (match.key === 'priority') {
      let left = units;
      for (const song of this.userQueued(user.uniqueId).filter((s) => !s.priority)) {
        if (!left) break;
        this.boostSong(song, user, 'gift');
        left--;
      }
      if (left > 0) this.addCredit(user, 'priority', left);
      this.changed();
    }
  }

  // ---------------------------------------------------------------- social
  onLike({ user, count, total }) {
    this.seats.touch(user);
    this.stats.likes = Math.max(this.stats.likes + count, total || 0);
    this.fx({ type: 'like', user, count });
    const goal = Math.max(1, Number(this.settings.overlay.likeGoal) || 5000);
    const hit = Math.floor(this.stats.likes / goal);
    if (hit > this.likeGoalHit) {
      this.likeGoalHit = hit;
      this.fx({ type: 'goal', likes: this.stats.likes, goal });
    }
    this.changedLight();
  }

  // cập nhật số liệu nhỏ không cần lưu ngay
  changedLight() {
    if (this._lt) return;
    this._lt = setTimeout(() => { this._lt = null; this.changed(); }, 1000);
  }

  onFollow({ user }) {
    this.seats.touch(user);
    this.stats.follows++;
    this.fx({ type: 'follow', user });
    this.changedLight();
  }

  onShare({ user }) {
    this.seats.touch(user);
    this.stats.shares++;
    this.fx({ type: 'share', user });
    this.changedLight();
  }

  onMember({ user }) {
    this.seats.touch(user);
    this.stats.joins++;
    if (this.settings.overlay.showJoins) this.fx({ type: 'join', user });
  }

  // ghế + số xu từng người đã tặng trong phiên (người tặng quà đội vương miện)
  seatSnapshot() {
    const snap = this.seats.snapshot();
    for (const x of snap.seats) x.coins = this.stats.gifters[x.u.uniqueId]?.coins || 0;
    return snap;
  }

  // danh sách người xem nổi bật TikTok gửi định kỳ — có tên là vẫn đang xem
  onPresence(users) {
    for (const u of users || []) this.seats.touch(u);
  }

  // ---------------------------------------------------------------- player feedback
  playerProgress({ uid, position, duration, playing }) {
    if (!this.current || uid !== this.current.uid) return false;
    this.position = Number(position) || 0;
    if (duration > 0 && Math.abs((this.current.duration || 0) - duration) > 2) {
      this.current.duration = Math.round(duration);
      this.changed();
    }
    return true;
  }

  playerEnded({ uid }) {
    if (this.current && uid === this.current.uid) this.playNext('ended');
  }

  playerError({ uid, videoId, code }) {
    if (!this.current || uid !== this.current.uid || videoId !== this.current.videoId) return;
    const alt = (this.current.alternates || []).shift();
    if (alt) {
      this.log(`⚠ Video ${videoId} lỗi (${code}) — thử bản khác`, 'warn');
      this.current.videoId = alt;
      this.current.thumbnail = thumb(alt);
      this.current.duration = 0;
      this.position = 0;
      this.changed();
      getVideoInfo(alt).then((info) => {
        if (this.current?.videoId === alt) { this.current.title = info.title || this.current.title; this.current.author = info.author || this.current.author; this.current.duration = info.duration; this.ensureLyrics(this.current); this.changed(); }
      }).catch(() => {});
      return;
    }
    this.fx({ type: 'info', icon: '⚠️', text: `Không phát được "${this.current.title}", chuyển bài` });
    this.log(`⚠ Không phát được ${this.current.title} (lỗi ${code})`, 'warn');
    this.playNext('error');
  }

  // ---------------------------------------------------------------- admin
  findSong(uid) {
    return this.queue.find((s) => s.uid === uid) || null;
  }

  admin(action, p = {}) {
    switch (action) {
      case 'skip': return this.skip(HOST, 'admin');
      case 'pause': this.paused = true; break;
      case 'resume': this.paused = false; if (!this.current) this.playNext('idle'); break;
      case 'toggle': this.paused = !this.paused; if (!this.current) this.playNext('idle'); break;
      case 'volume': this.volume = Math.max(0, Math.min(100, Number(p.value) || 0)); break;
      case 'seek': this.emit('player', { cmd: 'seek', value: Number(p.value) || 0 }); return;
      case 'remove': this.queue = this.queue.filter((s) => s.uid !== p.uid); break;
      case 'top': { const s = this.findSong(p.uid); if (s) this.boostSong(s, HOST, 'admin'); return; }
      case 'playnow': { const s = this.findSong(p.uid); if (s) this.playNowSong(s, HOST, 'admin'); return; }
      case 'move': {
        const from = this.queue.findIndex((s) => s.uid === p.uid);
        if (from < 0) return;
        const [s] = this.queue.splice(from, 1);
        const to = Math.max(0, Math.min(this.queue.length, Number(p.to)));
        this.queue.splice(to, 0, s);
        break;
      }
      case 'clear': this.queue = []; break;
      case 'accept': this.settings.acceptRequests = !!p.value; this.saveSettings(); this.fx({ type: 'status', accepting: this.settings.acceptRequests }); break;
      case 'ban': {
        const id = String(p.uniqueId || '').trim();
        if (id && !this.settings.bannedUsers.map(lc).includes(lc(id))) this.settings.bannedUsers.push(id);
        this.queue = this.queue.filter((s) => lc(s.requester?.uniqueId) !== lc(id));
        this.seats.kick(id);
        this.saveSettings();
        this.log(`⛔ Đã chặn @${id}`);
        break;
      }
      case 'unban': this.settings.bannedUsers = this.settings.bannedUsers.filter((u) => lc(u) !== lc(p.uniqueId)); this.saveSettings(); break;
      case 'resetStats': this.stats = freshStats(); this.credits = {}; this.likeGoalHit = 0; this.log('Đã reset thống kê phiên live'); break;
      case 'clearHistory': this.history = []; break;
      case 'backupAdd': {
        const v = p.song;
        if (v?.videoId && !this.settings.backupPlaylist.some((x) => x.videoId === v.videoId)) {
          this.settings.backupPlaylist.push({ videoId: v.videoId, title: v.title, author: v.author, duration: v.duration || 0, thumbnail: v.thumbnail || thumb(v.videoId) });
          this.saveSettings();
        }
        break;
      }
      case 'backupRemove': this.settings.backupPlaylist = this.settings.backupPlaylist.filter((x) => x.videoId !== p.videoId); this.saveSettings(); break;
      case 'creditsClear': this.credits = {}; break;
      case 'seatKick': this.seats.kick(String(p.uniqueId || '')); return;
      case 'seatClear': this.seats.clear(); this.log('Đã mời tất cả khán giả rời ghế'); return;
      case 'lyricOffset': {
        // dương = lời hiện muộn hơn (dùng khi lời chạy nhanh hơn nhạc)
        if (!this.current) return;
        const id = this.current.videoId;
        const v = p.reset ? 0 : (this.lyricOffsets[id] || 0) + (Number(p.delta) || 0);
        if (Math.abs(v) < 0.05) delete this.lyricOffsets[id]; else this.lyricOffsets[id] = Math.round(v * 10) / 10;
        this.store.save('lyric-offsets', () => this.lyricOffsets, 500);
        break;
      }
      case 'lyricOutputOffset': {
        const v = p.reset ? 0 : (Number(this.settings.lyricOutputOffset) || 0) + (Number(p.delta) || 0);
        this.settings.lyricOutputOffset = Math.round(Math.max(-10, Math.min(10, v)) * 10) / 10;
        this.saveSettings();
        break;
      }
      default: return;
    }
    this.changed();
  }

  async adminAdd({ query, song, mode = 'queue' }) {
    if (song?.videoId) query = 'https://www.youtube.com/watch?v=' + song.videoId;
    return this.request(HOST, query, 'admin', mode);
  }

  updateSettings(patch) {
    const before = this.settings;
    const next = mergeDeep(before, patch || {});
    // chuẩn hoá vài giá trị số
    for (const k of ['recentBlockMin', 'maxPerUser', 'maxQueue', 'maxDurationMin', 'userCooldownSec', 'voteSkipNeeded', 'requestMinCoins', 'port']) {
      next[k] = Math.max(0, Number(next[k]) || 0);
    }
    for (const k of Object.keys(next.gifts)) next.gifts[k].coins = Math.max(0, Number(next.gifts[k].coins) || 0);
    next.seats.rows = Math.max(1, Math.min(4, Math.round(Number(next.seats.rows) || 3)));
    next.seats.idleSec = Math.max(10, Math.min(3600, Number(next.seats.idleSec) || 30));
    next.seats.shieldSec = Math.max(0, Math.min(3600, Number(next.seats.shieldSec ?? 60) || 0));
    next.seats.stealGift = String(next.seats.stealGift || '').trim();
    next.seats.idleSecNoQueue = Math.max(next.seats.idleSec, Math.min(7200, Number(next.seats.idleSecNoQueue) || 300));
    for (const k of ['joinWords', 'leaveWords']) next.seats[k] = (Array.isArray(next.seats[k]) ? next.seats[k] : String(next.seats[k] || '').split(',')).map((w) => String(w).trim()).filter(Boolean);
    next.overlay.bgIntensity = Math.max(0.2, Math.min(1, Number(next.overlay.bgIntensity) || 0.85));
    next.overlay.likeGoal = Math.max(1, Number(next.overlay.likeGoal) || 5000);
    this.settings = next;
    this.likeGoalHit = Math.floor(this.stats.likes / next.overlay.likeGoal);
    if (!next.seats.enabled) this.seats.clear();
    this.seats.resize();
    this.saveSettings();
    this.changed();
  }

  setGiftList(list) {
    const map = new Map(this.giftList.map((g) => [g.id, g]));
    for (const g of list) map.set(g.id, g);
    this.giftList = [...map.values()].sort((a, b) => a.coins - b.coins);
    this.store.save('gifts', () => this.giftList, 500);
    this.changed();
  }
}
