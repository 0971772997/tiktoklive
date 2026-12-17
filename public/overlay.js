/* Overlay TikTok LIVE Music
 * Tham số URL:
 *   ?layout=portrait|landscape   ép bố cục
 *   ?bg=transparent|aurora|green ép nền (aurora = nền động)
 *   ?fx=aurora|galaxy|neon|waves|bokeh|cover  ép kiểu nền động
 *   ?mute=1  (hoặc ?preview=1)   chỉ hiển thị, không phát tiếng
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const MUTE = params.has('mute') || params.has('preview');
  const P_LAYOUT = params.get('layout');
  const P_BG = params.get('bg');
  const stage = $('stage');
  const body = document.body;
  const socket = io({ transports: ['websocket', 'polling'] });

  let S = null;
  let isMaster = false;
  let curKey = null;
  let scale = 1;
  const clock = { base: 0, at: performance.now(), playing: false, raw: -1 };

  // ------------------------------------------------------------ helpers
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (sec) => {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  };
  const num = (n) => Number(n || 0).toLocaleString('vi-VN');
  const lc = (s) => String(s || '').toLowerCase().trim();
  const hue = (str) => { let h = 0; for (const c of String(str || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
  const nick = (u) => esc(u?.nickname || u?.uniqueId || 'Ẩn danh');
  function avatar(u, cls = '') {
    const name = u?.nickname || u?.uniqueId || '?';
    const h = hue(u?.uniqueId || name);
    const img = u?.avatar ? `<img src="${esc(u.avatar)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : '';
    return `<span class="av ${cls}" style="background:linear-gradient(135deg,hsl(${h} 80% 55%),hsl(${(h + 50) % 360} 80% 45%))">${esc([...name][0]?.toUpperCase() || '?')}${img}</span>`;
  }
  const isLandscape = () => body.classList.contains('landscape');

  // ------------------------------------------------------------ layout & fit
  function fit() {
    const W = isLandscape() ? 1920 : 1080, H = isLandscape() ? 1080 : 1920;
    scale = Math.min(innerWidth / W, innerHeight / H);
    stage.style.setProperty('--s', scale);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    sizeCanvas($('fxCanvas'));
    if (typeof resizeBg === 'function') resizeBg();
  }
  function sizeCanvas(c) {
    const W = isLandscape() ? 1920 : 1080, H = isLandscape() ? 1080 : 1920;
    if (c.width !== W) { c.width = W; c.height = H; }
  }
  addEventListener('resize', fit);

  let lastOverlaySig = '';
  function applyOverlay(o) {
    const sig = JSON.stringify(o);
    if (sig === lastOverlaySig) return;
    lastOverlaySig = sig;
    const layout = P_LAYOUT || o.layout || 'portrait';
    body.classList.toggle('landscape', layout === 'landscape');
    const bg = P_BG || o.background || 'transparent';
    body.classList.remove('bg-transparent', 'bg-aurora', 'bg-green');
    body.classList.add('bg-' + bg);
    document.documentElement.style.setProperty('--a1', o.accent || '#ff3d7f');
    document.documentElement.style.setProperty('--a2', o.accent2 || '#22d3ee');
    $('screen').classList.toggle('karaoke', o.lyricStyle === 'karaoke');
    const vm = o.videoMode || (o.showVideo === false ? 'off' : 'background');
    body.classList.toggle('video-pip', vm === 'pip');
    body.classList.toggle('video-off', vm === 'off');
    body.classList.toggle('hide-queue', !o.showQueue);
    body.classList.toggle('hide-gift', !o.showGiftPanel);
    body.classList.toggle('hide-goal', !o.showLikeGoal);
    body.classList.toggle('hide-ticker', !o.showTicker);
    body.classList.toggle('hide-status', o.showStatus === false);
    body.classList.toggle('hide-guide', o.showGuide === false);
    $('fname').textContent = o.fileName || 'tiktok-live.lyrics.html';
    const tt = o.tickerText || '';
    $('tickerText').textContent = tt;
    $('tickerTrack').style.animationDuration = Math.max(10, tt.length * 0.22) + 's';
    fit();
    setupBg(o);
  }

  // ------------------------------------------------------------ status headline
  let lastStatus = '';
  function ruleText() {
    const r = S.rules || {};
    const parts = [];
    if (r.perUser > 0) parts.push(`Mỗi người ${r.perUser} bài`);
    if (r.maxMin > 0) parts.push(`tối đa ${r.maxMin} phút`);
    if (r.perUser > 0) parts.push('phát xong mới oder tiếp');
    return parts.length ? '🎶 ' + parts.join(' · ') : '';
  }
  function renderStatus() {
    const o = S.overlay;
    const text = S.accepting ? (o.openText || '') : (o.closedText || '');
    const sub = ruleText();
    if (text + '|' + sub === lastStatus) return;
    lastStatus = text + '|' + sub;
    const el = $('status');
    $('statusText').textContent = text;
    $('statusSub').textContent = sub;
    el.classList.toggle('closed', !S.accepting);
    el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
  }

  // ------------------------------------------------------------ gift panel
  const ACTION_EMO = { priority: '🚀', skip: '⏭️', playnow: '⚡', steal: '🌹' };
  let lastGiftSig = '';
  function renderGifts() {
    const list = S.giftActions || [];
    const sig = JSON.stringify(list);
    if (sig === lastGiftSig) return;
    lastGiftSig = sig;
    $('giftRows').style.setProperty('--n', Math.max(1, list.length));
    $('gpTip').textContent = list.some((a) => a.by === 'name') ? 'mỗi quà = 1 lượt' : '';
    $('giftRows').innerHTML = list.map((a, i) => {
      const icon = a.image ? `<img src="${esc(a.image)}" alt="" referrerpolicy="no-referrer">` : `<span class="emo">${ACTION_EMO[a.key] || '🎁'}</span>`;
      const name = a.by === 'name' ? esc(a.giftName) : 'Quà bất kỳ';
      const price = a.coins != null ? `<span class="g-price"><i class="coin"></i>${a.by === 'coins' ? '≥ ' : ''}${num(a.coins)}</span>` : '';
      return `<div class="g-row a-${a.key}" data-key="${a.key}" data-gift="${esc(lc(a.giftName))}" style="--d:${(-i * 0.7).toFixed(1)}s">
        <div class="g-ico">${icon}</div><div class="g-name">${name}</div>${price}<div class="g-label">${ACTION_EMO[a.key] || ''} ${esc(a.label)}</div></div>`;
    }).join('');
  }
  function hitGiftRow(key, giftName) {
    if (!key) return;
    const rows = [...document.querySelectorAll(`.g-row[data-key="${key}"]`)];
    const exact = rows.filter((r) => r.dataset.gift && r.dataset.gift === lc(giftName));
    for (const row of exact.length ? exact : rows) { row.classList.remove('hit'); void row.offsetWidth; row.classList.add('hit'); }
  }

  // ------------------------------------------------------------ queue (FLIP)
  function renderQueue() {
    const q = S.queue || [];
    const max = 40; // hiện tối đa 40 bài; dài hơn khung thì danh sách tự cuộn (xem fitQueue)
    const list = $('queueList');
    const first = new Map();
    for (const el of list.children) first.set(el.dataset.uid, el.getBoundingClientRect().top);
    const shown = q.slice(0, max);
    const keep = new Set(shown.map((s) => s.uid));
    for (const el of [...list.children]) if (!keep.has(el.dataset.uid)) el.remove();
    shown.forEach((s, i) => {
      let el = list.querySelector(`[data-uid="${s.uid}"]`);
      if (!el) {
        el = document.createElement('li');
        el.className = 'q-item enter';
        el.dataset.uid = s.uid;
        el.addEventListener('animationend', (e) => { if (e.animationName === 'qIn') el.classList.remove('enter'); });
      }
      const art = s.artist || s.author ? `<span class="q-art">🎤 ${esc(s.artist || s.author)}</span><span class="q-sep">·</span>` : '';
      const by = art + (s.requester ? `${avatar(s.requester)}<span class="q-nick">@${esc(s.requester.nickname || s.requester.uniqueId)}</span>` : '<span class="q-nick">🎧 nhạc dự phòng</span>');
      const html = `<span class="q-idx">${i + 1}</span><div style="min-width:0"><div class="q-title">${esc(s.name || s.title)}</div><div class="q-by">${by}${s.priority ? '<span class="pill">ƯU TIÊN</span>' : ''}</div></div>`;
      if (el.dataset.sig !== html) { el.innerHTML = html; el.dataset.sig = html; }
      el.classList.toggle('prio', !!s.priority);
      const at = list.children[i];
      if (at !== el) list.insertBefore(el, at || null);
    });
    for (const el of list.children) {
      const t0 = first.get(el.dataset.uid);
      if (t0 == null) continue;
      const dy = (t0 - el.getBoundingClientRect().top) / scale;
      if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 650, easing: 'cubic-bezier(.2,.9,.3,1)' });
    }
    list.parentElement.classList.toggle('empty', q.length === 0);
    fitQueue();
    renderGuide();
  }
  // Chỉ hiện các bài vừa khung (khung hướng dẫn luôn nằm cuối); số bài còn lại ghi ở ô đếm đầu khung
  function fitQueue() {
    const list = $('queueList');
    const total = (S?.queue || []).length;
    const H = list.clientHeight;
    void H;
    for (const el of list.children) el.classList.remove('clip');
    $('qCount').textContent = `${total} bài`;
  }
  // danh sách dài hơn khung: tự cuộn đều xuống cuối, dừng 2.5s, quay lên (người xem live không vuốt được).
  // Cuộn liên tục bằng scrollTop nên có bài mới cũng không bị giật về đầu.
  const qs = { pos: 0, dir: 1, hold: 2500, last: 0 };
  function queueScroll(t) {
    const list = $('queueList');
    const max = list.scrollHeight - list.clientHeight;
    const dt = Math.min(100, t - (qs.last || t));
    qs.last = t;
    if (max > 4) {
      qs.pos = Math.min(qs.pos, max);
      if (qs.hold > 0) qs.hold -= dt;
      else {
        qs.pos += qs.dir * dt * 0.028; // ~28px/giây
        if (qs.pos >= max) { qs.pos = max; qs.dir = -1; qs.hold = 2500; }
        else if (qs.pos <= 0) { qs.pos = 0; qs.dir = 1; qs.hold = 2500; }
      }
    } else { qs.pos = 0; qs.dir = 1; }
    if (Math.abs(list.scrollTop - qs.pos) >= 0.5) list.scrollTop = qs.pos;
    requestAnimationFrame(queueScroll);
  }
  requestAnimationFrame(queueScroll);

  // ------------------------------------------------------------ hướng dẫn oder (trong khung danh sách chờ)
  const guide = { tips: [], sig: '', i: 0 };
  function renderGuide() {
    const o = S.overlay || {};
    const r = S.rules || {}, c = S.cmds || {};
    const cmd = S.requestCmd || '!sr';
    const box = $('qGuide');
    box.classList.toggle('closed', !S.accepting);
    $('qgLbl').innerHTML = S.accepting ? '📝 <span class="qg-long">CÁCH ODER: </span>GÕ' : '⛔ TẠM NGƯNG ODER';
    $('qgCmd').textContent = `${cmd} tên bài - ca sĩ`;
    let tips;
    if (!S.accepting) {
      tips = [esc(o.closedText || 'Đang ngưng nhận bài mới'), 'Mở lại sẽ báo ngay trên màn hình 💖'];
    } else {
      tips = [`💬 VD: <b>${esc(cmd)} ${esc(o.guideExample || 'Nơi này có anh - Sơn Tùng')}</b>`];
      const rule = [r.perUser > 0 ? `Mỗi người ${r.perUser} bài` : '', r.maxMin > 0 ? `tối đa ${r.maxMin} phút` : ''].filter(Boolean).join(' · ');
      if (rule) tips.push(`📏 ${rule}`);
      if (r.perUser > 0) tips.push('⏳ Bài của bạn phát xong mới oder tiếp');
      const mgmt = [c.remove ? `<b>${esc(c.remove)}</b> huỷ bài` : '', c.queue ? `<b>${esc(c.queue)}</b> xem vị trí` : ''].filter(Boolean).join(' · ');
      if (mgmt) tips.push(`✋ ${mgmt}`);
      if (c.skip) tips.push(`⏭️ <b>${esc(c.skip)}</b> — đủ ${S.voteSkip?.needed || 5} người là bỏ bài`);
      for (const a of S.giftActions || []) {
        const ico = a.image ? `<img src="${esc(a.image)}" alt="" referrerpolicy="no-referrer">` : '🎁';
        tips.push(`${ico} ${a.by === 'name' ? esc(a.giftName) : `Quà ≥ ${a.coins} xu`} → <b>${esc(a.label)}</b>`);
      }
    }
    const sig = tips.join('|');
    if (sig === guide.sig) return;
    guide.sig = sig;
    guide.tips = tips;
    guide.i = 0;
    showTip();
  }
  function showTip() {
    if (!guide.tips.length) return;
    const t = guide.tips[guide.i % guide.tips.length];
    $('qgTip').innerHTML = `<span class="in">${t}</span>`;
  }
  setInterval(() => { if (guide.tips.length > 1) { guide.i = (guide.i + 1) % guide.tips.length; showTip(); } }, 3800);
  document.fonts?.ready.then(() => S && fitQueue());
  function markBoosted(uid) {
    setTimeout(() => {
      const el = $('queueList').querySelector(`[data-uid="${uid}"]`);
      if (!el) return;
      el.classList.remove('boosted'); void el.offsetWidth; el.classList.add('boosted');
      setTimeout(() => el.classList.remove('boosted'), 1400);
    }, 80);
  }

  // ------------------------------------------------------------ now playing
  function renderNow() {
    const cur = S.current;
    const key = cur ? cur.uid + ':' + cur.videoId : null;
    body.classList.toggle('has-song', !!cur);
    if (key !== curKey) {
      curKey = key;
      bgSong(cur);
      clock.base = S.position || 0; clock.at = performance.now(); clock.raw = -1;
      const t = $('npTitle');
      t.textContent = cur ? (cur.name || cur.title) : 'Chưa có bài nào';
      $('npArtist').textContent = cur ? (cur.artist || cur.author || '') : `Gõ ${S.requestCmd} + tên bài để oder`;
      $('npReq').innerHTML = cur?.requester ? `${avatar(cur.requester)}@${esc(cur.requester.nickname || cur.requester.uniqueId)}` : (cur ? '🎧 Nhạc dự phòng' : '');
      const art = cur ? `https://i.ytimg.com/vi/${cur.videoId}/hqdefault.jpg` : '';
      $('npArt').src = art || 'data:,';
      $('npArt').style.visibility = art ? 'visible' : 'hidden';
      $('videoThumb').src = art || 'data:,';
      const bg = $('bgArt');
      bg.classList.remove('on');
      if (art) setTimeout(() => { bg.style.backgroundImage = `url("${art}")`; bg.classList.add('on'); }, 300);
      const titleBox = t.parentElement;
      titleBox.classList.remove('scroll', 'swap'); void titleBox.offsetWidth; titleBox.classList.add('swap');
      setTimeout(() => {
        const over = t.scrollWidth - titleBox.clientWidth;
        titleBox.classList.remove('swap');
        if (over > 10) {
          titleBox.style.setProperty('--dist', -(over + 60) + 'px');
          titleBox.style.setProperty('--dur', Math.max(8, over / 40 + 6) + 's');
          titleBox.classList.add('scroll');
        }
      }, 750);
      const scr = $('screen');
      scr.classList.remove('swap'); void scr.offsetWidth; scr.classList.add('swap');
      const now = $('now');
      now.classList.remove('swap'); void now.offsetWidth; now.classList.add('swap');
      if (cur) burst(isLandscape() ? 300 : 260, isLandscape() ? 860 : 1160, 40, ['#22d3ee', '#ff3d7f', '#ffffff']);
    }
    $('npBadge').textContent = cur?.priority ? 'ƯU TIÊN' : (cur?.source === 'backup' ? 'DỰ PHÒNG' : '');
    $('npBadge').classList.toggle('on', !!(cur && (cur.priority || cur.source === 'backup')));
    $('npDur').textContent = fmt(cur?.duration || 0);
    const v = S.voteSkip;
    $('npVote').textContent = cur && v.votes > 0 ? `🗳 ${v.votes}/${v.needed} skip` : (S.paused && cur ? '⏸ tạm dừng' : '');
  }

  // ------------------------------------------------------------ lyrics
  const lyr = { sig: '', lines: [], mode: 'idle', active: -2, lastCycle: 0 };
  const P = (c, t) => `<span class="${c}">${t}</span>`;
  function verse(text) {
    return `${P('tag', '&lt;p')} ${P('attr', 'class')}=${P('str', '"verse"')}${P('tag', '&gt;')}<span class="txt">${esc(text)}</span>${P('tag', '&lt;/p&gt;')}`;
  }
  function infoLines(cur, comment) {
    const kv = (k, v, last) => `&nbsp;&nbsp;${P('prop', k)}${P('pun', ':')} ${P('val', '"' + esc(v) + '"')}${last ? '' : P('pun', ',')}`;
    return [
      `${P('kw', 'const')} ${P('prop', 'nowPlaying')} ${P('pun', '= {')}`,
      kv('title', cur.name || cur.title),
      kv('artist', cur.artist || cur.author || '—'),
      kv('requestedBy', cur.requester ? '@' + (cur.requester.nickname || cur.requester.uniqueId) : 'playlist'),
      kv('duration', fmt(cur.duration), true),
      P('pun', '};'),
      `<span class="cm">${esc(comment)}</span>`,
      `<span class="cm">// ♪ ♫ ♪ ♫ ♪</span>`
    ].map((html) => ({ html }));
  }
  function idleLines() {
    const cmd = esc(S.requestCmd || '!sr');
    return [
      `<span class="cm">// 🎵 TikTok LIVE Music — nhạc theo yêu cầu</span>`,
      `<span class="cm">// Hàng chờ đang trống, oder ngay nào!</span>`,
      `${P('kw', 'function')} ${P('prop', 'oderNhac')}${P('pun', '(')}${P('val', '"tên bài"')}${P('pun', ', ')}${P('val', '"ca sĩ"')}${P('pun', ') {')}`,
      `&nbsp;&nbsp;${P('prop', 'chat')}${P('pun', '(')}${P('val', `"${cmd} Nơi này có anh - Sơn Tùng"`)}${P('pun', ');')}`,
      `&nbsp;&nbsp;${P('prop', 'tangQua')}${P('pun', '(')}${P('val', '"🎁"')}${P('pun', ');')} <span class="cm">// đẩy bài · skip · phát ngay</span>`,
      P('pun', '}')
    ].map((html) => ({ html }));
  }
  function buildLyrics() {
    const cur = S.current;
    const L = S.lyrics;
    const sig = (curKey || 'none') + '|' + (L?.status || '') + '|' + (L?.data?.synced?.length || (L?.data?.plain ? 'p' : '')) + '|' + S.requestCmd;
    if (sig === lyr.sig) return;
    lyr.sig = sig;
    let lines, mode;
    if (!cur) { mode = 'cycle'; lines = idleLines(); }
    else if (!L || L.status === 'loading') { mode = 'cycle'; lines = infoLines(cur, '// đang tìm lời bài hát…'); }
    else if (L.data?.synced?.length) { mode = 'synced'; lines = L.data.synced.map((l) => ({ t: l.t, html: verse(l.text || '♪ ♪ ♪') })); }
    else if (L.data?.plain) { mode = 'plain'; lines = L.data.plain.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((t) => ({ html: verse(t) })); }
    else { mode = 'cycle'; lines = infoLines(cur, '// YouTube không có phụ đề cho bài này'); }
    lyr.lines = lines; lyr.mode = mode; lyr.active = -2; lyr.lastCycle = performance.now();
    const inner = $('lyricsInner');
    inner.innerHTML = lines.map((l, i) => `<div class="ln enter" style="animation-delay:${Math.min(i, 12) * 40}ms"><span class="no">${i + 1}</span><span class="code">${l.html}</span></div>`).join('');
    inner.style.transform = 'translateY(0)';
    lyr.els = [...inner.children];
    $('lySrc').textContent = mode === 'synced' ? `YouTube · synced${L?.data?.language ? ' · ' + esc(L.data.language) : ''}` : 'YouTube không có phụ đề';
    $('lnInfo').textContent = `Ln 1 / ${lines.length}`;
  }
  function setActive(idx) {
    if (idx === lyr.active) return;
    lyr.active = idx;
    lyr.els.forEach((el, i) => {
      el.classList.toggle('on', i === idx);
      el.classList.toggle('past', i < idx);
    });
    const box = $('lyrics');
    const el = lyr.els[Math.max(0, idx)];
    if (el) {
      const target = el.offsetTop - box.clientHeight * 0.38 + el.offsetHeight / 2;
      $('lyricsInner').style.transform = `translateY(${-Math.max(0, target)}px)`;
    }
    $('lnInfo').textContent = `Ln ${Math.max(1, idx + 1)} / ${lyr.lines.length}`;
  }
  function updateLyrics(pos, dur, now) {
    if (!lyr.els || !lyr.els.length) return;
    let idx = -1, p = 0;
    if (lyr.mode === 'synced') {
      const L = lyr.lines;
      // Offset riêng bài xử lý sai khác bản thu; offset đầu ra xử lý trễ audio capture lên LIVE.
      pos -= (S.lyrics?.offset || 0) + (S.lyricOutputOffset || 0);
      for (let i = 0; i < L.length; i++) { if (L[i].t <= pos) idx = i; else break; }
      if (idx >= 0) {
        const t0 = L[idx].t, t1 = L[idx + 1]?.t ?? (t0 + 4);
        p = Math.min(1, Math.max(0, (pos - t0) / Math.max(0.5, (t1 - t0) * 0.85)));
      }
    } else if (lyr.mode === 'plain') {
      const n = lyr.lines.length;
      if (dur > 0) {
        const start = dur * 0.07, span = dur * 0.88;
        const f = (pos - start) / span * n;
        idx = Math.min(n - 1, Math.floor(f));
        p = f - Math.floor(f);
      }
    } else {
      if (now - lyr.lastCycle > 2200) { lyr.lastCycle = now; lyr.cyc = ((lyr.cyc ?? -1) + 1) % lyr.lines.length; }
      idx = lyr.cyc ?? 0; p = 1;
    }
    setActive(idx);
    const el = lyr.els[idx];
    if (el) el.style.setProperty('--p', (p * 100).toFixed(1) + '%');
  }

  // ------------------------------------------------------------ like goal
  function renderGoal() {
    const goal = Math.max(1, Number(S.overlay.likeGoal) || 5000);
    const likes = S.stats.likes || 0;
    const base = Math.floor(likes / goal) * goal;
    $('lgFill').style.width = ((likes - base) / goal * 100).toFixed(2) + '%';
    $('lgText').textContent = `${num(likes)} / ${num(base + goal)} tim`;
    const ex = [];
    if (S.stats.viewers) ex.push(`👀 ${num(S.stats.viewers)}`);
    if (S.stats.follows) ex.push(`💖 +${num(S.stats.follows)}`);
    $('lgExtra').textContent = ex.join('   ');
  }

  // ------------------------------------------------------------ equalizer
  const EQN = 22;
  const eq = $('eq');
  eq.innerHTML = '<i></i>'.repeat(EQN);
  const bars = [...eq.children];
  const eqv = new Array(EQN).fill(0.06), eqt = new Array(EQN).fill(0.06);
  let eqLast = 0;
  function updateEq(now, playing) {
    if (now - eqLast > 110) {
      eqLast = now;
      for (let i = 0; i < EQN; i++) {
        const shape = 0.55 + 0.45 * Math.sin((i / EQN) * Math.PI * 0.9 + 0.3);
        eqt[i] = playing ? Math.min(1, 0.12 + Math.random() * 0.88 * shape + (Math.random() < 0.08 ? 0.3 : 0)) : 0.05;
      }
    }
    for (let i = 0; i < EQN; i++) {
      eqv[i] += (eqt[i] - eqv[i]) * (playing ? 0.32 : 0.12);
      bars[i].style.transform = `scaleY(${eqv[i].toFixed(3)})`;
    }
  }

  // ------------------------------------------------------------ clock + main loop
  function curPos() {
    return clock.playing ? clock.base + (performance.now() - clock.at) / 1000 : clock.base;
  }
  let lastSec = -1;
  function frame(now) {
    if (S) {
      if (isMaster && ytReady && player?.getCurrentTime) {
        const raw = player.getCurrentTime() || 0;
        const st = player.getPlayerState?.();
        const playing = st === 1;
        if (raw !== clock.raw || playing !== clock.playing) { clock.raw = raw; clock.base = raw; clock.at = now; clock.playing = playing; }
      }
      const cur = S.current;
      const playing = !!cur && clock.playing && !S.paused;
      body.classList.toggle('playing', playing);
      const pos = cur ? curPos() : 0;
      const dur = cur?.duration || (isMaster && player?.getDuration ? player.getDuration() : 0) || 0;
      $('npBar').style.width = dur ? Math.min(100, (pos / dur) * 100).toFixed(2) + '%' : '0%';
      const sec = Math.floor(pos);
      if (sec !== lastSec) { lastSec = sec; $('npCur').textContent = fmt(pos); }
      updateLyrics(pos, dur, now);
      updateEq(now, playing);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ------------------------------------------------------------ YouTube player (chỉ overlay "master")
  let player = null, ytReady = false, playerKey = null, endedFor = null, ytLoading = false, autoplayTimer = null;
  // báo máy chủ khi trình duyệt chặn tự phát tiếng → máy chủ chuyển việc phát cho overlay khác (vd OBS)
  let blockedSent = false;
  function setBlocked(b) {
    if (b === blockedSent) return;
    blockedSent = b;
    socket.emit('player:blocked', { blocked: b });
  }
  function loadYT() {
    if (window.YT?.Player) return createPlayer();
    if (ytLoading) return;
    ytLoading = true;
    window.onYouTubeIframeAPIReady = createPlayer;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  }
  function createPlayer() {
    if (player || !isMaster) return;
    player = new YT.Player('yt', {
      width: '100%', height: '100%',
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1, origin: location.origin },
      events: {
        onReady: () => { ytReady = true; syncPlayer(); },
        onStateChange: onYtState,
        onError: (e) => {
          const cur = S?.current;
          if (cur) socket.emit('player:error', { uid: cur.uid, videoId: cur.videoId, code: e.data });
        }
      }
    });
  }
  function destroyPlayer() {
    try { player?.destroy(); } catch { /* ignore */ }
    player = null; ytReady = false; playerKey = null;
    $('ytHolder').innerHTML = '<div id="yt"></div>';
  }
  function stopPlayback() {
    clearTimeout(autoplayTimer);
    clock.playing = false;
    try { player?.mute(); player?.stopVideo(); } catch { /* player may already be gone */ }
    destroyPlayer();
    isMaster = false;
    body.classList.add('mirror');
    $('unmute').hidden = true;
  }
  function onYtState(e) {
    const cur = S?.current;
    if (e.data === 1) {
      $('unmute').hidden = true;
      setBlocked(false);
      if (S?.paused) player.pauseVideo();
    }
    if (e.data === 0 && cur && endedFor !== playerKey) {
      endedFor = playerKey;
      socket.emit('player:ended', { uid: cur.uid });
    }
  }
  function syncPlayer() {
    if (!isMaster || !ytReady || !S) return;
    const cur = S.current;
    if (!cur) {
      if (playerKey) { player.stopVideo(); playerKey = null; }
      return;
    }
    const key = cur.uid + ':' + cur.videoId;
    if (key !== playerKey) {
      playerKey = key;
      endedFor = null;
      const start = S.position > 2 ? Math.floor(S.position) : 0;
      // Không để đồng hồ của bài trước tiếp tục chạy trong lúc YouTube tải bài mới.
      // Đồng hồ sẽ được chốt lại từ getCurrentTime khi player bắt đầu phát.
      clock.base = start;
      clock.at = performance.now();
      clock.raw = -1;
      clock.playing = false;
      player.loadVideoById({ videoId: cur.videoId, startSeconds: start });
      clearTimeout(autoplayTimer);
      autoplayTimer = setTimeout(() => {
        const st = player?.getPlayerState?.();
        if (isMaster && S?.current && !S.paused && st !== 1 && st !== 3) { $('unmute').hidden = false; setBlocked(true); }
      }, 3500);
    }
    player.setVolume(S.volume);
    const st = player.getPlayerState();
    if (S.paused && (st === 1 || st === 3)) player.pauseVideo();
    if (!S.paused && st === 2) player.playVideo();
  }
  $('unmute').addEventListener('click', () => {
    $('unmute').hidden = true;
    try { player?.unMute(); player?.playVideo(); } catch { /* ignore */ }
  });
  setInterval(() => {
    if (!isMaster || !ytReady || !S?.current || !player?.getCurrentTime) return;
    const cur = S.current;
    if (playerKey !== cur.uid + ':' + cur.videoId) return;
    socket.emit('player:progress', { uid: cur.uid, position: player.getCurrentTime() || 0, duration: player.getDuration() || 0, playing: player.getPlayerState() === 1 });
  }, 1000);

  // ------------------------------------------------------------ toasts
  const toastMap = new Map();
  function toast(type, icon, top, sub = '', pos = '', life = 5200, key = null) {
    const box = $('toasts');
    let el = key ? toastMap.get(key) : null;
    const ico = /^https?:/.test(icon) ? `<img class="t-gift" src="${esc(icon)}" referrerpolicy="no-referrer" alt="">` : `<span class="t-ico">${icon}</span>`;
    const html = `${ico}<div class="t-body"><div class="t-top">${top}</div>${sub ? `<div class="t-sub">${sub}</div>` : ''}</div>${pos ? `<span class="t-pos">${pos}</span>` : ''}`;
    if (el) {
      el.innerHTML = html;
      clearTimeout(el._t);
    } else {
      el = document.createElement('div');
      el.className = 'toast ' + type;
      el.innerHTML = html;
      box.prepend(el);
      if (key) toastMap.set(key, el);
      while (box.children.length > 4) box.lastElementChild.remove();
    }
    el.style.setProperty('--life', life + 'ms');
    el._t = setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => { el.remove(); if (key) toastMap.delete(key); }, 400);
    }, life);
  }

  // ------------------------------------------------------------ big alerts
  const bigQueue = [];
  let bigBusy = false;
  function big(cls, iconHtml, who, what, act, effect) {
    if (bigQueue.length > 6) bigQueue.shift();
    bigQueue.push({ cls, iconHtml, who, what, act, effect });
    if (!bigBusy) nextBig();
  }
  function nextBig() {
    const b = bigQueue.shift();
    if (!b) { bigBusy = false; return; }
    bigBusy = true;
    const host = $('bigAlert');
    host.innerHTML = `<div class="big ${b.cls}">${b.iconHtml}<div class="b-who">${b.who}</div>${b.what ? `<div class="b-what">${b.what}</div>` : ''}${b.act ? `<div class="b-act">${b.act}</div>` : ''}</div>`;
    b.effect?.();
    setTimeout(() => {
      host.firstElementChild?.classList.add('out');
      setTimeout(() => { host.innerHTML = ''; nextBig(); }, 420);
    }, 3300);
  }
  function shake() { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); setTimeout(() => stage.classList.remove('shake'), 600); }
  function flash() { const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
  const center = () => (isLandscape() ? [960, 480] : [540, 960]);

  // ------------------------------------------------------------ confetti
  const fxc = $('fxCanvas');
  const fctx = fxc.getContext('2d');
  let parts = [];
  let fxRunning = false;
  function burst(x, y, n = 120, colors = ['#ff3d7f', '#22d3ee', '#ffd166', '#a78bfa', '#ffffff', '#34d399']) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * 16;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8, g: 0.38 + Math.random() * 0.2, w: 8 + Math.random() * 10, h: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[i % colors.length], life: 1, star: Math.random() < 0.18 });
    }
    if (!fxRunning) { fxRunning = true; requestAnimationFrame(fxLoop); }
  }
  function fxLoop() {
    fctx.clearRect(0, 0, fxc.width, fxc.height);
    parts = parts.filter((p) => p.life > 0 && p.y < fxc.height + 50);
    for (const p of parts) {
      p.vx *= 0.985; p.vy = p.vy * 0.985 + p.g; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= 0.006;
      fctx.save();
      fctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.5));
      fctx.translate(p.x, p.y); fctx.rotate(p.r);
      fctx.fillStyle = p.c;
      if (p.star) { fctx.font = '26px serif'; fctx.fillText('✦', -8, 8); }
      else fctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      fctx.restore();
    }
    if (parts.length) requestAnimationFrame(fxLoop); else { fxRunning = false; fctx.clearRect(0, 0, fxc.width, fxc.height); }
  }

  // ------------------------------------------------------------ hearts
  const HEARTS = ['❤️', '💖', '💗', '💜', '🧡', '💙', '🩷', '💕'];
  let heartCount = 0;
  function hearts(n) {
    if (S && S.overlay.showHearts === false) return;
    n = Math.min(n, 6);
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        if (heartCount > 45) return;
        const h = document.createElement('span');
        h.className = 'heart';
        h.textContent = HEARTS[Math.floor(Math.random() * HEARTS.length)];
        h.style.left = (40 + Math.random() * 120) + 'px';
        h.style.setProperty('--x', (Math.random() * 120 - 60) + 'px');
        h.style.setProperty('--r', (Math.random() * 60 - 30) + 'deg');
        h.style.setProperty('--t', (2.2 + Math.random() * 1.4) + 's');
        h.style.fontSize = (30 + Math.random() * 26) + 'px';
        heartCount++;
        h.addEventListener('animationend', () => { h.remove(); heartCount--; });
        $('hearts').appendChild(h);
      }, i * 110);
    }
  }

  // ------------------------------------------------------------ animated background (nền động)
  // Kiểu nền: aurora | galaxy | neon | waves | bokeh | cover. Nhún theo nhịp (mô phỏng: trình phát YouTube
  // không cho đọc âm thanh), đổi tông màu + toả sóng khi đổi bài, nốt nhạc bay (kể cả khi nền trong suốt).
  const FX_MODES = ['aurora', 'galaxy', 'neon', 'waves', 'bokeh', 'cover'];
  const P_FX = params.get('fx');
  const fxCv = $('bgfx'), g = fxCv.getContext('2d');
  const BG = { full: false, notesOn: true, hall: false, mode: 'aurora', W: 1080, H: 1920, R: 0.6, I: 0.85, t: 0, last: 0, running: false,
    beat: 0, phase: 0, bpm: 110, hueOff: 0, hueNow: 0, swapAt: -99, songKey: '', stars: [], bokeh: [], dust: [], notes: [], shoot: null, nextShoot: 3, gridOff: 0, noteClock: 0 };
  let hues = [335, 188, 265];
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const col = (i, l, a, s = 90) => `hsla(${((hues[i % 3] + BG.hueNow) % 360 + 360) % 360}, ${s}%, ${l}%, ${Math.max(0, Math.min(1, a))})`;
  function hexHue(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return 0;
    const n = parseInt(m[1], 16), r = (n >> 16) / 255, gg = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
    if (!d) return 0;
    const h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
    return (h * 60 + 360) % 360;
  }
  const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

  function setupBg(o) {
    const bgMode = P_BG || o.background || 'transparent';
    const mode = P_FX || o.bgEffect || 'aurora';
    BG.full = bgMode === 'aurora';
    BG.mode = FX_MODES.includes(mode) ? mode : 'aurora';
    BG.notesOn = bgMode !== 'green' && o.bgParticles !== false;
    BG.I = Math.max(0.2, Math.min(1, Number(o.bgIntensity ?? 0.85)));
    if (BG.full) body.dataset.fx = BG.mode; else delete body.dataset.fx;
    $('bg').style.setProperty('--bgi', BG.I);
    hues = [hexHue(o.accent || '#ff3d7f'), hexHue(o.accent2 || '#22d3ee'), 265];
    resizeBg();
    startBgLoop();
  }
  function startBgLoop() {
    if ((BG.full || BG.notesOn || BG.hall) && !BG.running) { BG.running = true; BG.last = performance.now(); requestAnimationFrame(bgLoop); }
  }
  function resizeBg() {
    const W = isLandscape() ? 1920 : 1080, H = isLandscape() ? 1080 : 1920;
    if (W === BG.W && fxCv.width === Math.round(W * BG.R)) return;
    BG.W = W; BG.H = H;
    fxCv.width = Math.round(W * BG.R); fxCv.height = Math.round(H * BG.R);
    seedBg();
  }
  function seedBg() {
    const { W, H } = BG;
    BG.stars = Array.from({ length: 240 }, () => ({ x: rnd(-W, W), y: rnd(-H, H), z: rnd(0.15, 1), tw: rnd(0, TAU) }));
    BG.bokeh = Array.from({ length: 34 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(40, 170), vy: rnd(8, 26), sw: rnd(0, TAU), c: Math.floor(rnd(0, 3)), a: rnd(0.12, 0.32) }));
    BG.dust = Array.from({ length: 80 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.8, 2.6), vy: rnd(8, 30), a: rnd(0, TAU) }));
    BG.notes = [];
  }
  // đổi bài: tông màu mới theo bài, nhịp mới, sóng toả ra
  function bgSong(cur) {
    const key = cur ? cur.uid + cur.videoId : '';
    if (key === BG.songKey) return;
    BG.songKey = key;
    if (!cur) return;
    const h = hash(cur.videoId);
    BG.hueOff = (h % 70) - 35;
    BG.bpm = 92 + (h % 37);
    BG.swapAt = BG.t;
    for (let i = 0; i < 8; i++) spawnNote(true);
  }

  function bgLoop(now) {
    if (!(BG.full || BG.notesOn || BG.hall)) { BG.running = false; g.clearRect(0, 0, fxCv.width, fxCv.height); return; }
    requestAnimationFrame(bgLoop);
    if (now - BG.last < 32) return; // ~30 khung hình/giây là đủ mượt, nhẹ cho OBS
    const dt = Math.min(0.1, (now - BG.last) / 1000);
    BG.last = now;
    BG.t += dt;
    // nhịp: nhún mạnh khi đang phát, thở nhẹ khi dừng
    const playing = !!(S?.current && !S.paused);
    BG.phase += dt * BG.bpm / 60;
    const kick = Math.exp(-(BG.phase % 1) * 5.5);
    const energy = 0.65 + 0.35 * Math.sin(BG.t / 7.3) * Math.sin(BG.t / 3.1 + 1);
    const target = playing ? kick * energy : 0.12 + 0.08 * Math.sin(BG.t * 1.3);
    BG.beat += (target - BG.beat) * Math.min(1, dt * (target > BG.beat ? 22 : 6));
    BG.hueNow += (BG.hueOff - BG.hueNow) * Math.min(1, dt * 0.8);
    if (BG.full) $('bg').style.setProperty('--beat', BG.beat.toFixed(3));
    if (BG.hall) hallEl.style.setProperty('--beat', BG.beat.toFixed(3)); // khán giả nhún theo nhạc

    g.setTransform(BG.R, 0, 0, BG.R, 0, 0);
    g.clearRect(0, 0, BG.W, BG.H);
    if (BG.full) {
      g.globalCompositeOperation = 'lighter';
      DRAW[BG.mode]?.(dt, playing);
      drawSwapRipple();
      g.globalCompositeOperation = 'source-over';
    }
    if (BG.notesOn) drawNotes(dt, playing);
  }

  const DRAW = {
    aurora(dt) { drawSpots(1.6); drawDust(dt, 0.6); },
    cover(dt) { drawDust(dt, 0.7); drawSpots(); },
    galaxy(dt, playing) {
      const { W, H } = BG, cx = W / 2, cy = H * 0.42, t = BG.t;
      // tinh vân
      for (let i = 0; i < 3; i++) {
        const a = t * 0.05 + i * 2.1, r = Math.max(W, H) * 0.55;
        const x = cx + Math.cos(a) * W * 0.28, y = cy + Math.sin(a * 1.3) * H * 0.22;
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, col(i, 55, (0.13 + BG.beat * 0.07) * BG.I));
        grd.addColorStop(1, col(i, 40, 0));
        g.fillStyle = grd; g.fillRect(0, 0, W, H);
      }
      // sao bay tới (nhanh hơn khi nhạc dồn)
      const speed = (playing ? 0.18 : 0.06) + BG.beat * 0.35;
      for (const s of BG.stars) {
        s.x *= 1 + speed * dt * s.z; s.y *= 1 + speed * dt * s.z;
        const x = cx + s.x * 0.5, y = cy + s.y * 0.5;
        if (x < -20 || x > W + 20 || y < -20 || y > H + 20) { s.x = rnd(-W * 0.3, W * 0.3); s.y = rnd(-H * 0.3, H * 0.3); s.z = rnd(0.15, 1); continue; }
        const d = Math.hypot(s.x, s.y) / Math.max(W, H);
        const a = (0.35 + 0.65 * Math.abs(Math.sin(t * 2 + s.tw))) * Math.min(1, d * 4) * BG.I;
        g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        const r = 0.6 + s.z * 2.2 + BG.beat * 0.8;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      // sao băng
      if (!BG.shoot && t > BG.nextShoot) BG.shoot = { x: rnd(0, W), y: rnd(0, H * 0.4), vx: rnd(-900, -500), vy: rnd(260, 420), life: 1 };
      const sh = BG.shoot;
      if (sh) {
        sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.life -= dt * 0.9;
        const grd = g.createLinearGradient(sh.x, sh.y, sh.x - sh.vx * 0.25, sh.y - sh.vy * 0.25);
        grd.addColorStop(0, `rgba(255,255,255,${(0.9 * sh.life * BG.I).toFixed(3)})`); grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.strokeStyle = grd; g.lineWidth = 3; g.beginPath(); g.moveTo(sh.x, sh.y); g.lineTo(sh.x - sh.vx * 0.25, sh.y - sh.vy * 0.25); g.stroke();
        if (sh.life <= 0) { BG.shoot = null; BG.nextShoot = t + rnd(3, 8); }
      }
    },
    neon(dt, playing) {
      const { W, H } = BG, t = BG.t;
      // dọc: chân trời ở vùng trống phía dưới (không bị khung lời che); ngang: giữa màn hình
      const hz = H * (isLandscape() ? 0.56 : 0.8), cx = W / 2;
      // sao trên trời
      for (let i = 0; i < 70; i++) {
        const s = BG.stars[i];
        const x = ((s.x / W + 1) / 2) * W, y = ((s.y / H + 1) / 2) * hz * 0.95;
        g.fillStyle = `rgba(255,255,255,${((0.2 + 0.5 * Math.abs(Math.sin(t * 1.7 + s.tw))) * BG.I).toFixed(3)})`;
        g.fillRect(x, y, 2, 2);
      }
      // mặt trời sọc
      const R = Math.min(W, H) * (isLandscape() ? 0.3 : 0.26) * (1 + BG.beat * 0.03), sy = hz - R * 0.32;
      const halo = g.createRadialGradient(cx, sy, R * 0.6, cx, sy, R * 2.1);
      halo.addColorStop(0, col(0, 60, (0.35 + BG.beat * 0.25) * BG.I)); halo.addColorStop(1, col(0, 50, 0));
      g.fillStyle = halo; g.fillRect(0, 0, W, hz);
      g.save();
      g.beginPath(); g.rect(0, 0, W, hz); g.clip();
      const sun = g.createLinearGradient(0, sy - R, 0, sy + R);
      sun.addColorStop(0, `rgba(255,214,102,${0.95 * BG.I})`); sun.addColorStop(0.55, col(0, 62, 0.95 * BG.I)); sun.addColorStop(1, col(2, 45, 0.9 * BG.I));
      g.fillStyle = sun;
      g.beginPath(); g.arc(cx, sy, R, 0, TAU); g.fill();
      g.beginPath(); g.arc(cx, sy, R + 1, 0, TAU); g.clip();
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 7; i++) {
        const k = ((i + (t * 0.35) % 1) / 7);
        const y = sy + R * (0.05 + k * 0.95), h = 3 + k * R * 0.07;
        g.fillRect(cx - R, y, R * 2, h);
      }
      g.restore();
      g.globalCompositeOperation = 'lighter';
      // lưới sàn chạy tới
      BG.gridOff = (BG.gridOff + dt * ((playing ? 0.55 : 0.2) + BG.beat * 0.9)) % 1;
      g.strokeStyle = col(1, 62, (0.5 + BG.beat * 0.45) * BG.I);
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const z = (i + BG.gridOff) / 16;
        const y = hz + (H - hz) * z * z;
        g.moveTo(0, y); g.lineTo(W, y);
      }
      for (let i = -14; i <= 14; i++) {
        g.moveTo(cx + i * W * 0.012, hz);
        g.lineTo(cx + i * W * 0.16, H);
      }
      g.stroke();
      const fog = g.createLinearGradient(0, hz, 0, hz + (H - hz) * 0.35);
      fog.addColorStop(0, col(0, 55, 0.45 * BG.I)); fog.addColorStop(1, col(0, 40, 0));
      g.fillStyle = fog; g.fillRect(0, hz, W, (H - hz) * 0.35);
    },
    waves(dt, playing) {
      const { W, H } = BG, t = BG.t;
      const amp0 = (playing ? 40 : 18) + BG.beat * 70;
      // sóng ở đáy và đỉnh màn hình
      for (const [base, dir] of [[H * 0.8, 1], [H * 0.16, -1]]) {
        for (let k = 0; k < 4; k++) {
          const y0 = base + dir * k * 46, amp = amp0 * (1 - k * 0.15), sp = 0.6 + k * 0.25;
          g.beginPath();
          g.moveTo(0, dir > 0 ? H : 0);
          for (let x = 0; x <= W + 24; x += 24) {
            const y = y0 + Math.sin(x * 0.006 + t * sp + k) * amp + Math.sin(x * 0.017 - t * sp * 1.7 + k * 2) * amp * 0.35;
            g.lineTo(x, y);
          }
          g.lineTo(W, dir > 0 ? H : 0);
          g.closePath();
          const grd = g.createLinearGradient(0, 0, W, 0);
          grd.addColorStop(0, col(k, 55, 0.13 * BG.I)); grd.addColorStop(1, col(k + 1, 55, 0.13 * BG.I));
          g.fillStyle = grd; g.fill();
          g.strokeStyle = col(k, 65, (0.35 + BG.beat * 0.3) * BG.I); g.lineWidth = 2.5; g.stroke();
        }
      }
      // cột phổ nhạc giả lập dọc đáy
      const n = isLandscape() ? 64 : 40, bw = W / n;
      for (let i = 0; i < n; i++) {
        const v = 0.5 + 0.5 * Math.sin(i * 0.7 + t * 3.1) * Math.sin(i * 0.23 - t * 1.7);
        const h = (playing ? 30 + v * 170 : 12 + v * 30) * (0.7 + BG.beat * 0.6);
        const grd = g.createLinearGradient(0, H - h, 0, H);
        grd.addColorStop(0, col(i % 2, 65, 0.5 * BG.I)); grd.addColorStop(1, col(i % 2, 50, 0.04));
        g.fillStyle = grd; g.fillRect(i * bw + 3, H - h, bw - 6, h);
      }
    },
    bokeh(dt) {
      const { W, H } = BG;
      for (const b of BG.bokeh) {
        b.y -= b.vy * dt; b.sw += dt * 0.5;
        if (b.y < -b.r) { b.y = H + b.r; b.x = rnd(0, W); }
        const x = b.x + Math.sin(b.sw) * 30, r = b.r * (1 + BG.beat * 0.12);
        const grd = g.createRadialGradient(x, b.y, 0, x, b.y, r);
        grd.addColorStop(0, col(b.c, 65, b.a * BG.I));
        grd.addColorStop(0.7, col(b.c, 55, b.a * 0.55 * BG.I));
        grd.addColorStop(1, col(b.c, 50, 0));
        g.fillStyle = grd; g.beginPath(); g.arc(x, b.y, r, 0, TAU); g.fill();
      }
      drawDust(dt, 0.35);
    }
  };
  function drawDust(dt, alpha) {
    for (const d of BG.dust) {
      d.y -= d.vy * dt * (1 + BG.beat); d.a += dt * 0.6;
      if (d.y < -10) { d.y = BG.H + 10; d.x = rnd(0, BG.W); }
      g.fillStyle = `rgba(255,255,255,${((0.25 + 0.45 * Math.abs(Math.sin(d.a))) * alpha * BG.I).toFixed(3)})`;
      g.beginPath(); g.arc(d.x, d.y, d.r, 0, TAU); g.fill();
    }
  }
  function drawSpots(k = 1) {
    const { W, H } = BG, t = BG.t;
    for (let i = 0; i < 3; i++) {
      const x = W * (0.5 + 0.38 * Math.sin(t * 0.13 + i * 2)), y = H * (0.5 + 0.38 * Math.cos(t * 0.11 + i * 1.7)), r = Math.min(W, H) * 0.5 * (k > 1 ? 1.3 : 1);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, col(i, 60, (0.08 + BG.beat * 0.08) * k * BG.I)); grd.addColorStop(1, col(i, 50, 0));
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
    }
  }
  function drawSwapRipple() {
    const k = (BG.t - BG.swapAt) / 1.6;
    if (k < 0 || k > 1) return;
    const { W, H } = BG, R = Math.hypot(W, H) * 0.6 * (1 - Math.pow(1 - k, 3));
    for (let i = 0; i < 2; i++) {
      g.strokeStyle = col(i, 70, (1 - k) * 0.7 * BG.I);
      g.lineWidth = 14 * (1 - k) + 2;
      g.beginPath(); g.arc(W / 2, H * 0.45, Math.max(1, R - i * 60), 0, TAU); g.stroke();
    }
  }
  // nốt nhạc bay lên
  const GLYPHS = ['♪', '♫', '♬', '♩'];
  function spawnNote(burstFromCenter = false) {
    const { W, H } = BG;
    const big = BG.full ? 1 : 0.8;
    BG.notes.push({
      x: burstFromCenter ? W / 2 + rnd(-200, 200) : rnd(30, W - 30), y: burstFromCenter ? H * 0.5 : H + 40,
      vy: rnd(50, 110), sw: rnd(0, TAU), swa: rnd(14, 40), s: rnd(28, 58) * big, r: rnd(-0.4, 0.4), c: Math.floor(rnd(0, 3)),
      ch: GLYPHS[Math.floor(rnd(0, GLYPHS.length))], life: 0, max: rnd(7, 12)
    });
  }
  function drawNotes(dt, playing) {
    const cap = BG.full ? 18 : 9;
    BG.noteClock -= dt;
    if (BG.noteClock <= 0 && BG.notes.length < cap) { spawnNote(); BG.noteClock = playing ? rnd(0.35, 0.9) : rnd(1.5, 3); }
    g.globalCompositeOperation = 'source-over';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    BG.notes = BG.notes.filter((n) => n.life < n.max && n.y > -60);
    for (const n of BG.notes) {
      n.life += dt; n.y -= n.vy * dt * (1 + BG.beat * 0.6); n.sw += dt * 1.6;
      const fade = Math.min(1, n.life / 0.8, (n.max - n.life) / 1.5);
      const a = fade * (BG.full ? 0.55 : 0.4) * (0.8 + BG.beat * 0.4) * BG.I;
      const size = n.s * (1 + BG.beat * 0.15);
      g.save();
      g.translate(n.x + Math.sin(n.sw) * n.swa, n.y); g.rotate(n.r + Math.sin(n.sw) * 0.15);
      g.font = `700 ${size.toFixed(0)}px "Segoe UI Symbol", "Be Vietnam Pro", sans-serif`;
      g.fillStyle = col(n.c, 72, a);
      g.shadowColor = col(n.c, 60, a); g.shadowBlur = 16;
      g.fillText(n.ch, 0, 0);
      g.restore();
    }
  }

  // ------------------------------------------------------------ rạp nhạc: ghế khán giả + nhân vật 3D
  // Ghế 176x226 (đơn vị gốc), dãy đầu to nhất, dãy sau nhỏ dần như nhìn từ màn chiếu xuống khán phòng.
  const SEAT_W = 176, SEAT_H = 226;
  const SKINS = ['#f6d3b8', '#efc29f', '#e2aa83', '#c98e68', '#a5714f'];
  const HAIRS = ['#2a1b12', '#4b2d1b', '#121014', '#7b4b2b', '#d8a441', '#7c3aed', '#e2557a'];
  const hall = { key: '', seats: [], users: [], first: true };
  const hallEl = $('hall');
  function hallRegion() {
    return isLandscape() ? { x: 0, y: 4, w: 1920, h: 146 } : { x: 0, y: 58, w: 1080, h: 612 };
  }
  // overlay bị ép bố cục khác cài đặt (?layout=...) thì tự chia lại hàng ghế cho vừa khung
  function clientRows(rows) {
    const total = rows.reduce((a, b) => a + b, 0);
    if (isLandscape()) return total <= 18 ? [total] : [Math.ceil(total / 2), Math.floor(total / 2)];
    if (rows.length > 1 || rows[0] <= 8) return rows;
    const out = [];
    for (let left = total, n = 5; left > 0; n++) { out.push(Math.min(n, left)); left -= n; }
    return out;
  }
  function buildSeats(serverRows, joinWord) {
    const rows = clientRows(serverRows);
    const box = $('seatRows'), fxBox = $('seatFx');
    box.innerHTML = ''; fxBox.innerHTML = '';
    hall.seats = []; hall.users = [];
    const R = hallRegion();
    const k = rows.map((_, r) => Math.pow(0.84, r));
    const bottoms = [];
    let acc = 0;
    rows.forEach((_, r) => { bottoms.push(acc); acc += SEAT_H * k[r] * 0.58; });
    const totalH = Math.max(...rows.map((_, r) => bottoms[r] + SEAT_H * k[r]));
    const maxW = Math.max(...rows.map((n, r) => n * SEAT_W * k[r] * 1.04));
    const g = Math.min(R.h / totalH, (R.w * 0.97) / maxW, 1.2);
    const pad = isLandscape() ? 0 : Math.min(110, (R.h - totalH * g) * 0.7);
    const front = R.y + R.h - pad;
    rows.forEach((n, r) => {
      const s = g * k[r], w = SEAT_W * s, gap = w * 0.04;
      const x0 = R.x + (R.w - (n * w + (n - 1) * gap)) / 2;
      const yb = front - bottoms[r] * g;
      const z = 10 + (rows.length - r) * 3;
      const step = document.createElement('div');
      step.className = 'row-step';
      step.style.cssText = `top:${(yb - 6).toFixed(1)}px;z-index:${z - 1}`;
      box.appendChild(step);
      for (let c = 0; c < n; c++) {
        const mid = (n - 1) / 2;
        const curve = Math.pow((c - mid) / Math.max(1, mid), 2) * 12 * s; // dãy ghế hơi cong
        const x = x0 + c * (w + gap), y = yb - SEAT_H * s - curve;
        const el = document.createElement('div');
        el.className = 'seat';
        el.style.cssText = `transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s.toFixed(4)});z-index:${z}` + (r ? `;filter:brightness(${(1 - r * 0.1).toFixed(2)})` : '');
        el.innerHTML = `<div class="ch-shadow"></div><div class="ch-back"><span class="ch-label">＋<small>${esc(joinWord)}</small></span></div><div class="ch-pan"></div><div class="seat-slot"></div><div class="ch-seat"></div><div class="ch-arm l"></div><div class="ch-arm r"></div>`;
        box.appendChild(el);
        // điểm neo trên đầu nhân vật (bảng tên, bong bóng chat)
        const f = document.createElement('div');
        f.className = 'sf';
        f.style.transform = `translate(${(x + w / 2).toFixed(1)}px,${(y + 12 * s).toFixed(1)}px) translate(-50%,-100%) scale(${s.toFixed(4)})`;
        f.innerHTML = '<div class="sf-name"></div><div class="sf-say"><span></span></div><div class="sf-zz">💤 Thả tim để giữ ghế</div>';
        fxBox.appendChild(f);
        hall.seats.push({ el, f, x, y, s, slot: el.querySelector('.seat-slot'), name: f.querySelector('.sf-name'), say: f.querySelector('.sf-say'), pp: null });
        hall.users.push(null);
      }
    });
  }
  function makePerson(u) {
    const h = hue(u.uniqueId);
    const acc = ['hp', 'hp', 'cap', 'hp', 'none'][h % 5];
    const el = document.createElement('div');
    el.className = 'pp';
    el.style.cssText = `--c:hsl(${h} 72% 52%);--hp:hsl(${(h + 150) % 360} 85% 58%);--skin:${SKINS[(h >> 4) % SKINS.length]};--hair:${HAIRS[(h >> 7) % HAIRS.length]};--bob:${3 + (h % 6)};--tilt:${((h >> 3) % 7) - 3};--d:-${h % 3000}ms`;
    const img = u.avatar ? `<img src="${esc(u.avatar)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : '';
    el.innerHTML = `<div class="pp-body"></div><div class="pp-arm l"></div><div class="pp-arm r"></div>`
      + `<div class="pp-top"><div class="pp-head"><div class="pp-face"><i></i><i></i><b></b></div><div class="pp-hair"></div>${img}</div>`
      + (acc === 'hp' ? '<div class="pp-hp"></div>' : acc === 'cap' ? '<div class="pp-cap"></div>' : '') + '</div>';
    el.addEventListener('animationend', (e) => { if (e.animationName === 'ppIn') el.classList.remove('in'); });
    return el;
  }
  function renderHall() {
    const H = S?.seats;
    const on = !!(H && H.on);
    body.classList.toggle('seats-on', on);
    hallEl.hidden = !on;
    if (BG.hall !== on) { BG.hall = on; startBgLoop(); }
    if (!on) {
      if (hall.key) { $('seatRows').innerHTML = ''; $('seatFx').innerHTML = ''; hall.key = ''; hall.seats = []; hall.users = []; }
      return;
    }
    const key = H.rows.join(',') + '|' + (isLandscape() ? 'L' : 'P') + '|' + H.joinWord;
    if (key !== hall.key) { hall.key = key; buildSeats(H.rows, H.joinWord); hall.first = true; }
    const by = new Map(H.seats.map((s) => [s.i, s]));
    hall.seats.forEach((seat, i) => {
      const s = by.get(i);
      const id = s ? s.u.uniqueId : null;
      if (id !== hall.users[i]) {
        const stolen = seat.stealAt && Date.now() - seat.stealAt < 4000;
        if (seat.pp) {
          const old = seat.pp;
          old.classList.remove('in');
          old.classList.add(stolen ? 'kicked' : 'out');
          setTimeout(() => old.remove(), 1100);
          seat.pp = null;
          seat.say.classList.remove('on');
        }
        if (s) {
          const p = makePerson(s.u);
          if (!hall.first) p.classList.add('in');
          if (stolen) seat.stealAt = 0;
          seat.slot.appendChild(p);
          seat.pp = p;
        }
        hall.users[i] = id;
      }
      seat.name.textContent = s ? ((s.shield ? '🛡️ ' : '') + (s.coins > 0 ? '👑 ' : '') + (s.u.nickname || s.u.uniqueId)) : '';
      seat.f.classList.toggle('shield', !!s?.shield);
      seat.pp?.classList.toggle('thief', !!s?.shield); // cầm hoa hồng khi đang có khiên
      seat.el.classList.toggle('busy', !!s);
      seat.el.classList.toggle('warn', !!s?.warn);
      seat.f.classList.toggle('warn', !!s?.warn);
      seat.f.classList.toggle('vip', (s?.coins || 0) > 0);
    });
    hall.first = false;
    const next = H.next ?? -1;
    hall.seats.forEach((seat, i) => seat.el.classList.toggle('next', i === next));
    const jw = esc(H.joinWord);
    $('hallInfo').innerHTML = H.seated < H.cap
      ? `💺 <b>${H.seated}/${H.cap}</b> ghế · Gõ <b>“${jw}”</b> để vào ghế`
      : `💺 <b>Hết ghế</b> · Gõ <b>“${jw}”</b> để xếp hàng` + (H.steal ? ` · 🌹 Tặng <b>${esc(H.steal)}</b> để cướp ghế` : '');
    $('hallWait').innerHTML = H.waitCount ? `⏳ Chờ ${H.waitCount}${H.waiting.slice(0, 5).map((u) => avatar(u, 'sm')).join('')}` : '';
  }
  const seatOf = (id) => (id ? hall.users.indexOf(id) : -1);
  function seatPoint(i) {
    const st = hall.seats[i];
    return st ? [st.x + (SEAT_W * st.s) / 2, hallEl.offsetTop + st.y + SEAT_H * st.s * 0.3] : center();
  }
  function seatSay(i, text) {
    const st = hall.seats[i];
    if (!st) return;
    st.say.firstElementChild.textContent = text;
    st.say.classList.remove('on'); void st.say.offsetWidth; st.say.classList.add('on');
    clearTimeout(st.sayT);
    st.sayT = setTimeout(() => st.say.classList.remove('on'), 4500);
  }
  function seatAnim(i, cls, ms) {
    const p = hall.seats[i]?.pp;
    if (!p) return;
    p.classList.remove(cls); void p.offsetWidth; p.classList.add(cls);
    clearTimeout(p['_' + cls]);
    p['_' + cls] = setTimeout(() => p.classList.remove(cls), ms);
  }
  function seatHeart(i) {
    const st = hall.seats[i];
    if (!st || Date.now() - (st.heartAt || 0) < 600) return;
    st.heartAt = Date.now();
    const h = document.createElement('span');
    h.className = 'sf-heart';
    h.textContent = ['❤️', '💖', '💗', '💕'][Math.floor(Math.random() * 4)];
    h.style.setProperty('--hx', (Math.random() * 40 - 20).toFixed(0) + 'px');
    st.f.appendChild(h);
    setTimeout(() => h.remove(), 1300);
  }
  let hallLiveT = null;
  function hallLive(html) {
    const el = $('hallLive');
    el.innerHTML = html;
    el.classList.add('on');
    clearTimeout(hallLiveT);
    hallLiveT = setTimeout(() => el.classList.remove('on'), 4000);
  }

  // ------------------------------------------------------------ fx events
  const ACTION_TEXT ={ priority: '🚀 ĐẨY BÀI LÊN ĐẦU', skip: '⏭️ SKIP LẬP TỨC', playnow: '⚡ PHÁT NGAY' };
  const bigShown = new Map();
  function handleFx(fx) {
    const u = fx.user;
    const songT = fx.song ? esc(fx.song.name || fx.song.title) : '';
    const artT = fx.song && (fx.song.artist || fx.song.author) ? ` <span class="t-art">— ${esc(fx.song.artist || fx.song.author)}</span>` : '';
    switch (fx.type) {
      case 'searching':
        toast('info', '🔎', `<b>${nick(u)}</b> đang tìm bài…`, esc(fx.query), '', 2600);
        break;
      case 'request':
        toast('request', '🎵', `<b>${nick(u)}</b> đã oder`, `<b>${songT}</b>${artT}`, '#' + fx.pos);
        break;
      case 'reject':
        toast('reject', '🚫', `<b>${nick(u)}</b>`, esc(fx.reason), '', 4500);
        break;
      case 'gift': {
        // quà đến là chạy ngay; combo thì quà đầu hiện thông báo lớn, các quà sau cộng dồn ×N
        hitGiftRow(fx.action, fx.gift.name);
        if (seatOf(u?.uniqueId) >= 0) {
          const si = seatOf(u.uniqueId);
          seatAnim(si, 'cheer', 1200);
          const [sx, sy] = seatPoint(si);
          burst(sx, sy, 30, ['#ffd166', '#fff1a8', '#ff3d7f']);
        }
        const streak = fx.streak || fx.count || 1;
        const key = 'combo:' + u.uniqueId + ':' + fx.gift.name;
        const img = fx.gift.image ? `<img class="b-img" src="${esc(fx.gift.image)}" referrerpolicy="no-referrer" alt="">` : `<div class="b-emo">🎁</div>`;
        const act = ACTION_TEXT[fx.action] || esc(fx.actionLabel);
        if (fx.action) {
          const now = Date.now();
          const recent = now - (bigShown.get(key) || 0) < 6000;
          bigShown.set(key, now);
          if (!recent) {
            big('gift ' + fx.action, img, `${avatar(u, 'lg')}<span><b>${nick(u)}</b> tặng ${esc(fx.gift.name)}${streak > 1 ? ' ×' + streak : ''}</span>`, '', act, () => {
              const [x, y] = center();
              burst(x, y - 120, 160);
              if (fx.action === 'skip') shake();
              if (fx.action === 'playnow') flash();
            });
          } else {
            toast('gift', fx.gift.image || '🎁', `<b>${nick(u)}</b> tặng ${esc(fx.gift.name)}`, act, '×' + streak, 4200, key);
            const [x, y] = center();
            burst(x, y - 220, 60);
            if (fx.action === 'skip') shake();
            if (fx.action === 'playnow') flash();
          }
        } else if (fx.seatSteal) {
          hitGiftRow('steal', fx.gift.name); // hiệu ứng cướp ghế / khiên hiện riêng ở rạp
        } else {
          const coins = fx.streakTotal || fx.total;
          toast('gift', fx.gift.image || '🎁', `<b>${nick(u)}</b> tặng ${esc(fx.gift.name)}`, `+${num(coins)} xu · cảm ơn bạn nhiều 💛`, '×' + streak, 4200, key);
          if (fx.total >= 5) { const [x, y] = center(); burst(x, y - 260, Math.min(120, 20 + fx.total * 2)); }
        }
        break;
      }
      case 'skip':
        if (fx.via === 'gift') break; // đã có hiệu ứng quà
        shake();
        toast('vote', '⏭️', `Đã skip <b>${songT}</b>`, fx.via === 'vote' ? 'Đủ phiếu bầu skip' : fx.via === 'requester' ? `${nick(u)} tự skip bài của mình` : fx.via === 'mod' ? `Mod ${nick(u)} skip` : 'Chủ phòng skip', '', 3500);
        break;
      case 'playnow':
        flash();
        if (fx.via === 'gift') break;
        big('playnow', `<div class="b-emo">⚡</div>`, `${avatar(u, 'lg')}<span><b>${nick(u)}</b></span>`, songT, 'PHÁT NGAY', () => { const [x, y] = center(); burst(x, y - 120, 120); });
        break;
      case 'boost':
        markBoosted(fx.song.uid);
        if (fx.via !== 'gift') toast('gift', '🚀', `<b>${nick(u)}</b> đẩy bài lên đầu`, songT, '#' + fx.pos, 4200);
        break;
      case 'credit':
        toast('credit', '🎟️', `<b>${nick(u)}</b> có ${fx.n} lượt "${esc(fx.label)}"`, `Lần oder tới sẽ tự dùng — gõ ${esc(fx.cmd)} tên bài`, '', 6000, 'credit:' + u.uniqueId + ':' + fx.action);
        break;
      case 'vote':
        toast('vote', '🗳️', `<b>${nick(u)}</b> muốn skip bài`, `Cần ${fx.needed} phiếu — gõ !skip`, `${fx.votes}/${fx.needed}`, 3500, 'vote');
        break;
      case 'removed':
        toast('info', '🗑️', `<b>${nick(u)}</b> đã huỷ bài`, songT, '', 3500);
        break;
      case 'info':
        toast('info', fx.icon || 'ℹ️', u ? `<b>${nick(u)}</b>` : esc(fx.text), u ? esc(fx.text) : '', '', 5000);
        break;
      case 'like':
        hearts(Math.max(1, Math.ceil((fx.count || 1) / 3)));
        if (seatOf(u?.uniqueId) >= 0) seatHeart(seatOf(u.uniqueId));
        break;
      case 'seat': {
        const i = fx.seat;
        if (fx.action === 'join') {
          toast('request', '🎟️', `<b>${nick(u)}</b> đã vào ghế`, fx.fromQueue ? 'Tới lượt bạn rồi — mời vào rạp! 🍿' : 'Chào mừng vào rạp nhạc 🍿', '', 3200, 'seat:' + u.uniqueId);
          setTimeout(() => { const [x, y] = seatPoint(i); burst(x, y, 40, ['#ffd166', '#ff3d7f', '#22d3ee', '#ffffff']); }, 620);
        } else if (fx.action === 'steal') {
          if (hall.seats[i]) hall.seats[i].stealAt = Date.now();
          toast('gift', '🌹', `<b>${nick(u)}</b> cướp ghế của <b>${nick(fx.victim)}</b>!`, `${nick(fx.victim)} được xếp đầu hàng chờ · 🛡️ khiên chống cướp`, '', 4500, 'steal:' + u.uniqueId);
          shake();
          setTimeout(() => { const [x, y] = seatPoint(i); burst(x, y, 70, ['#ff4d6d', '#ff8fa3', '#c9184a', '#ffffff', '#ffd166']); }, 560);
        } else if (fx.action === 'shield') {
          seatSay(i, `🛡️ Khiên chống cướp ${fx.sec}s`);
          seatAnim(i, 'cheer', 1200);
        } else if (fx.action === 'waiting') {
          toast('vote', '⏳', `<b>${nick(u)}</b> đang chờ ghế`, fx.allShielded ? 'Ghế nào cũng đang có khiên — bạn được xếp đầu hàng chờ' : 'Hết ghế rồi — có người rời ghế là bạn lên ngay', '#' + fx.pos, 4200, 'seatw:' + u.uniqueId);
        } else if (fx.action === 'wave') {
          seatAnim(i, 'wave', 1900);
          seatSay(i, '👋 Mình đây nè!');
        }
        break;
      }
      case 'say': {
        const i = seatOf(fx.uniqueId);
        if (i >= 0) seatSay(i, fx.text);
        break;
      }
      case 'follow':
        toast('follow', '💖', `<b>${nick(u)}</b> vừa follow`, 'Cảm ơn bạn nhiều nha!', '', 4000);
        hearts(6);
        break;
      case 'share':
        toast('share', '🔁', `<b>${nick(u)}</b> đã chia sẻ live`, 'Iu bạn 💕', '', 4000);
        break;
      case 'join': {
        const el = document.createElement('div');
        el.className = 'join';
        el.innerHTML = `${avatar(u)}<span><b>${nick(u)}</b> vừa vào live</span>`;
        if (body.classList.contains('seats-on')) hallLive(`👋 <b>${nick(u)}</b> vừa vào live — gõ “${esc(S?.seats?.joinWord || 'Tham gia')}” để có ghế`);
        $('joinFeed').appendChild(el);
        while ($('joinFeed').children.length > 3) $('joinFeed').firstElementChild.remove();
        setTimeout(() => el.remove(), 4200);
        break;
      }
      case 'goal':
        big('goal', `<div class="b-emo">🎉</div>`, '<span>Cả nhà quá đỉnh!</span>', `Đã đạt ${num(fx.likes)} tim`, 'ĐẠT MỤC TIÊU TIM', () => {
          const [x, y] = center(); burst(x - 200, y, 140); setTimeout(() => burst(x + 200, y, 140), 250);
        });
        break;
    }
  }

  // ------------------------------------------------------------ socket
  // OBS (nguồn Browser) có window.obsstudio và "OBS/x.y" trong user agent — máy chủ ưu tiên cho OBS phát tiếng
  const IN_OBS = !!window.obsstudio || /\bOBS\//.test(navigator.userAgent);
  socket.on('connect', () => { blockedSent = false; socket.emit('hello', { role: 'overlay', player: !MUTE, obs: IN_OBS }); });
  socket.on('disconnect', stopPlayback);
  socket.on('server:shutdown', stopPlayback);
  window.addEventListener('pagehide', stopPlayback);
  socket.on('role', ({ master }) => {
    if (master === isMaster) return;
    isMaster = master;
    body.classList.toggle('mirror', !master);
    if (master) loadYT(); else { destroyPlayer(); $('unmute').hidden = true; clearTimeout(autoplayTimer); }
  });
  body.classList.add('mirror');
  socket.on('state', (st) => {
    const previousUid = S?.current?.uid;
    S = st;
    applyOverlay(S.overlay);
    renderStatus();
    renderGifts();
    renderQueue();
    renderNow();
    renderHall();
    buildLyrics();
    renderGoal();
    if (!isMaster) {
      // Chờ progress từ master của bài mới, không nội suy thời gian bài cũ.
      if (S.current?.uid !== previousUid) {
        clock.base = Number(S.position) || 0;
        clock.at = performance.now();
        clock.playing = false;
      }
      if (S.paused) clock.playing = false;
    }
    syncPlayer();
  });
  socket.on('progress', (p) => {
    if (isMaster || !S?.current || p.uid !== S.current.uid) return;
    clock.base = p.position; clock.at = performance.now(); clock.playing = !!p.playing;
  });
  socket.on('player', (cmd) => {
    if (cmd.cmd === 'seek' && isMaster && ytReady) player.seekTo(cmd.value, true);
  });
  socket.on('fx', handleFx);
  fit();
})();
