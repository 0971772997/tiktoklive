(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const socket = io({ transports: ['websocket', 'polling'] });
  let S = null, CFG = null, GIFTS = [], LAN = [];
  const clock = { base: 0, at: performance.now(), playing: false, uid: null };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (sec) => { sec = Math.max(0, Math.floor(sec || 0)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
  const num = (n) => Number(n || 0).toLocaleString('vi-VN');
  const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  const admin = (action, p = {}) => socket.emit('admin', { action, ...p });

  function note(text, bad = false) {
    const el = document.createElement('div');
    el.textContent = text;
    if (bad) el.className = 'bad';
    $('toast').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  // ---------------------------------------------------------- tabs
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('on', p.id === 'page-' + b.dataset.tab));
    if (b.dataset.tab === 'stats') socket.emit('admin:history');
  }));

  // ---------------------------------------------------------- socket
  socket.on('connect', () => {
    $('sockState').className = 'conn ok';
    $('sockState').lastElementChild.textContent = 'Máy chủ đang chạy';
    socket.emit('hello', { role: 'dashboard', password: sessionStorage.getItem('adminPassword') || '' });
  });
  socket.on('disconnect', () => {
    $('sockState').className = 'conn bad';
    $('sockState').lastElementChild.textContent = 'Mất kết nối máy chủ — phần mềm đã tắt?';
  });
  socket.on('denied', (msg) => {
    if (!$('authGate').hidden) {
      sessionStorage.removeItem('adminPassword');
      $('adminPassword').value = '';
      $('authError').textContent = msg;
      return;
    }
    $('denied').hidden = false;
    $('denied').textContent = msg;
  });
  socket.on('auth-required', ({ invalid } = {}) => {
    $('denied').hidden = true;
    $('authGate').hidden = false;
    if (invalid) {
      sessionStorage.removeItem('adminPassword');
      $('adminPassword').value = '';
      $('authError').textContent = 'Mật khẩu chưa đúng, thử lại nhé.';
    } else {
      $('authError').textContent = '';
    }
    $('adminPassword').focus();
  });
  socket.on('admin:auth-ok', () => { $('authGate').hidden = true; $('authError').textContent = ''; $('adminPassword').value = ''; });
  socket.on('state', (st) => { S = st; renderState(); });
  socket.on('settings', ({ settings, giftList }) => { CFG = settings; if (giftList) GIFTS = giftList; renderSettings(); });
  socket.on('progress', (p) => {
    if (!S?.current || p.uid !== S.current.uid) return;
    clock.base = p.position; clock.at = performance.now(); clock.playing = !!p.playing;
  });
  socket.on('logs', (list) => { $('logList').innerHTML = ''; list.forEach(addLog); });
  socket.on('log', addLog);
  socket.on('chat', addChat);
  socket.on('history', renderHistory);
  socket.on('lan', (urls) => { LAN = urls || []; renderLinks(); });

  $('authForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const password = $('adminPassword').value;
    sessionStorage.setItem('adminPassword', password);
    $('authError').textContent = '';
    socket.emit('hello', { role: 'dashboard', password });
  });

  // ---------------------------------------------------------- state render
  function renderState() {
    const t = S.tiktok || {};
    const labels = { disconnected: 'Chưa kết nối', connecting: 'Đang kết nối…', connected: 'Đã kết nối ✓', waiting: 'Đang chờ…', error: 'Lỗi' };
    $('ttPill').textContent = labels[t.status] || t.status;
    $('ttPill').className = 'pill ' + t.status;
    $('ttViewers').textContent = t.status === 'connected' ? `👀 ${num(t.viewers)} người xem · @${t.username}` : '';
    $('ttError').textContent = t.error || '';
    $('noPlayer').hidden = !!S.hasPlayer;
    // rạp nhạc: ai đang ngồi, ai sắp bị mời ra, ai đang chờ
    const H = S.seats;
    if (H) {
      $('seatCount').textContent = H.on ? `${H.seated}/${H.cap}` : 'tắt';
      const seated = [...H.seats].sort((a, b) => a.since - b.since);
      $('seatList').innerHTML = !H.on ? '<li class="muted">Rạp đang tắt</li>' : seated.length
        ? seated.map((x) => `<li class="${x.warn ? 'warn' : ''}">${x.u.avatar ? `<img src="${esc(x.u.avatar)}" referrerpolicy="no-referrer" alt="">` : '<span class="sa">💺</span>'}<b>${x.shield ? '🛡️ ' : ''}${x.coins > 0 ? '👑 ' : ''}${esc(x.u.nickname || x.u.uniqueId)}</b>${x.warn ? '<small>💤 sắp nhường ghế</small>' : ''}<button class="ib" title="Mời rời ghế" data-kick="${esc(x.u.uniqueId)}">✕</button></li>`).join('')
        : '<li class="muted">Chưa có ai ngồi — người xem gõ “Tham gia” để vào ghế</li>';
      $('seatWaitList').innerHTML = H.on && H.waitCount ? `⏳ Đang chờ ghế (${H.waitCount}): ${H.waiting.map((u) => '@' + esc(u.uniqueId)).join(', ')}${H.waitCount > H.waiting.length ? '…' : ''}` : '';
    }
    const pl = S.player;
    $('playerBlocked').hidden = !(pl && pl.blocked && !pl.obs);
    $('playerWhere').textContent = !pl ? '' : (pl.obs ? '🔊 Đang phát tiếng trong OBS / LIVE Studio' : '🔊 Đang phát tiếng trong tab overlay của trình duyệt')
      + (pl.count > 1 ? ` · ${pl.count - 1} overlay khác chỉ hiển thị` : '');

    const cur = S.current;
    if (clock.uid !== (cur?.uid || null)) { clock.uid = cur?.uid || null; clock.base = S.position || 0; clock.at = performance.now(); }
    $('dNpTitle').textContent = cur ? (cur.name || cur.title) : 'Chưa có bài nào';
    $('dNpMeta').innerHTML = cur ? `${esc(cur.artist || cur.author || '')}${cur.requester ? ' · oder bởi <b>@' + esc(cur.requester.uniqueId) + '</b>' : ' · nhạc dự phòng'}` : 'Hàng chờ trống';
    $('dNpArt').src = cur ? thumb(cur.videoId) : 'data:,'; $('dNpArt').style.visibility = cur ? 'visible' : 'hidden';
    $('dDur').textContent = fmt(cur?.duration);
    $('dVotes').textContent = cur && S.voteSkip.votes ? `🗳 ${S.voteSkip.votes}/${S.voteSkip.needed}` : '';
    $('dToggle').textContent = S.paused ? '▶ Phát tiếp' : '⏸ Tạm dừng';
    if (document.activeElement !== $('dVol')) { $('dVol').value = S.volume; $('dVolV').textContent = S.volume; }
    $('dAccept').checked = !!S.accepting;
    const L = S.lyrics;
    const off = L?.offset || 0;
    $('lyrOff').textContent = (off > 0 ? '+' : '') + off.toFixed(1) + 's';
    const outputOff = Number(S.lyricOutputOffset) || 0;
    $('lyrOutputOff').textContent = (outputOff > 0 ? '+' : '') + outputOff.toFixed(1) + 's';
    const lyrState = !cur ? 'Phụ đề YouTube:' : !L || L.status === 'loading' ? 'Đang lấy phụ đề YouTube…' : L.data?.synced ? 'Phụ đề YouTube:' : 'YouTube không có phụ đề:';
    $('lyrInfo').textContent = lyrState;
    $('lyrAdj').classList.toggle('warn-on', !!L?.data?.approx);
    renderQueue();
    renderStats();
  }

  setInterval(() => {
    if (!S?.current) { $('dSeekFill').style.width = '0%'; $('dCur').textContent = '0:00'; return; }
    const pos = clock.playing && !S.paused ? clock.base + (performance.now() - clock.at) / 1000 : clock.base;
    const dur = S.current.duration || 0;
    $('dSeekFill').style.width = dur ? Math.min(100, pos / dur * 100) + '%' : '0%';
    $('dCur').textContent = fmt(pos);
  }, 250);

  function songRow(s, acts, i) {
    const by = s.requester ? `@${esc(s.requester.uniqueId)}` : (s.source === 'backup' ? 'dự phòng' : '');
    return `${i != null ? `<span class="qi">${i + 1}</span>` : ''}<img src="${thumb(s.videoId)}" alt="" loading="lazy">
      <div style="min-width:0"><div class="it-title" title="${esc(s.title)}">${esc(s.name || s.title)}${s.priority ? '<span class="badge gold">ƯU TIÊN</span>' : ''}${s.source === 'admin' ? '<span class="badge blue">CHỦ PHÒNG</span>' : ''}</div>
      <div class="it-meta">${esc(s.artist || s.author || '')}${s.duration ? ' · ' + fmt(s.duration) : ''}${by ? ' · ' + by : ''}</div></div>
      <div class="it-acts">${acts}</div>`;
  }

  let dragUid = null;
  function renderQueue() {
    const q = S.queue || [];
    $('qCount').textContent = q.length;
    $('dQueueEmpty').hidden = q.length > 0;
    $('dQueue').innerHTML = q.map((s, i) => `<li draggable="true" data-uid="${s.uid}" class="${s.priority ? 'prio' : ''}">${songRow(s, `
      <button class="ib" title="Đẩy lên đầu" data-act="top">🚀</button>
      <button class="ib" title="Phát ngay" data-act="playnow">▶</button>
      <button class="ib" title="Xoá" data-act="remove">✕</button>
      ${s.requester && s.source === 'chat' ? `<button class="ib" title="Chặn @${esc(s.requester.uniqueId)}" data-act="ban" data-user="${esc(s.requester.uniqueId)}">⛔</button>` : ''}`, i)}</li>`).join('');
  }
  $('dQueue').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const uid = b.closest('li').dataset.uid;
    if (b.dataset.act === 'ban') {
      if (confirm(`Chặn @${b.dataset.user}? Mọi bài của người này sẽ bị xoá khỏi hàng chờ.`)) admin('ban', { uniqueId: b.dataset.user });
      return;
    }
    admin(b.dataset.act, { uid });
  });
  $('dQueue').addEventListener('dragstart', (e) => { const li = e.target.closest('li'); dragUid = li?.dataset.uid; li?.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
  $('dQueue').addEventListener('dragend', () => { dragUid = null; document.querySelectorAll('.queue li').forEach((l) => l.classList.remove('drag', 'over')); });
  $('dQueue').addEventListener('dragover', (e) => {
    e.preventDefault();
    const li = e.target.closest('li');
    document.querySelectorAll('#dQueue li').forEach((l) => l.classList.toggle('over', l === li));
  });
  $('dQueue').addEventListener('drop', (e) => {
    e.preventDefault();
    const li = e.target.closest('li');
    if (!dragUid) return;
    const items = [...$('dQueue').children].map((l) => l.dataset.uid).filter((u) => u !== dragUid);
    let to = li ? items.indexOf(li.dataset.uid) : items.length;
    if (to < 0) to = items.length;
    admin('move', { uid: dragUid, to });
  });
  $('qClear').onclick = () => { if (S.queue.length && confirm('Xoá toàn bộ hàng chờ?')) admin('clear'); };

  // ---------------------------------------------------------- controls
  $('ttConnect').onclick = () => {
    const username = $('ttUser').value.trim();
    if (!username) return note('Nhập tên tài khoản TikTok trước', true);
    socket.emit('admin:connect', { username, apiKey: $('ttKey').value.trim() });
  };
  $('ttUser').addEventListener('keydown', (e) => e.key === 'Enter' && $('ttConnect').click());
  $('ttDisconnect').onclick = () => socket.emit('admin:disconnect');
  $('dToggle').onclick = () => admin('toggle');
  $('dSkip').onclick = () => admin('skip');
  $('dVol').oninput = (e) => { $('dVolV').textContent = e.target.value; admin('volume', { value: +e.target.value }); };
  $('dAccept').onchange = (e) => admin('accept', { value: e.target.checked });
  $('lyrAdj').addEventListener('click', (e) => { const b = e.target.closest('[data-off]'); if (b) admin('lyricOffset', { delta: +b.dataset.off }); });
  $('lyrOff').ondblclick = () => admin('lyricOffset', { reset: true });
  document.querySelector('.lyr-row').addEventListener('click', (e) => {
    const b = e.target.closest('[data-global-off], [data-global-reset]');
    if (!b) return;
    admin('lyricOutputOffset', b.hasAttribute('data-global-reset') ? { reset: true } : { delta: +b.dataset.globalOff });
  });
  $('dSeek').onclick = (e) => {
    if (!S?.current?.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    const v = Math.round(((e.clientX - r.left) / r.width) * S.current.duration);
    admin('seek', { value: v });
    clock.base = v; clock.at = performance.now();
  };

  // ---------------------------------------------------------- search & add
  function bindSearch(formId, inputId, listId, mode) {
    $(formId).addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $(inputId).value.trim();
      if (!q) return;
      $(listId).innerHTML = '<li class="muted" style="display:block">Đang tìm…</li>';
      socket.emit('admin:search', q, (r) => {
        if (!r?.ok) { $(listId).innerHTML = `<li class="muted" style="display:block">Lỗi: ${esc(r?.error || 'không tìm được')}</li>`; return; }
        $(listId)._data = r.list;
        $(listId).innerHTML = r.list.map((v, i) => `<li data-i="${i}">${songRow(v, mode === 'backup'
          ? '<button class="ib t" data-add="backup">★ Thêm</button>'
          : '<button class="ib t" data-add="queue">+ Chờ</button><button class="ib" title="Lên đầu" data-add="top">🚀</button><button class="ib" title="Phát ngay" data-add="now">▶</button><button class="ib" title="Thêm vào nhạc dự phòng" data-add="backup">★</button>')}</li>`).join('') || '<li class="muted" style="display:block">Không có kết quả</li>';
      });
    });
    $(listId).addEventListener('click', (e) => {
      const b = e.target.closest('[data-add]');
      if (!b) return;
      const v = $(listId)._data[+b.closest('li').dataset.i];
      if (b.dataset.add === 'backup') { admin('backupAdd', { song: v }); note('Đã thêm vào nhạc dự phòng'); return; }
      b.disabled = true;
      socket.emit('admin:add', { song: v, mode: b.dataset.add }, (r) => {
        b.disabled = false;
        if (r?.ok) note(`Đã thêm: ${v.title}`); else note(r?.reason || 'Không thêm được', true);
      });
    });
  }
  bindSearch('searchForm', 'searchQ', 'results', 'queue');
  bindSearch('bSearchForm', 'bSearchQ', 'bResults', 'backup');
  // dán link YouTube rồi Enter -> thêm thẳng
  $('searchQ').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && /youtu\.?be/.test($('searchQ').value)) {
      e.preventDefault();
      socket.emit('admin:add', { query: $('searchQ').value.trim() }, (r) => note(r?.ok ? 'Đã thêm: ' + r.song.title : (r?.reason || 'Lỗi'), !r?.ok));
      $('searchQ').value = '';
    }
  });

  // ---------------------------------------------------------- simulator
  const simUser = () => ({ user: $('simUser').value.trim() || 'ban_xem_thu', isMod: $('simMod').checked });
  $('simChatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('simText').value.trim();
    if (!text) return;
    socket.emit('admin:simulate', { type: 'chat', text, ...simUser() });
    $('simText').value = '';
  });
  $('simQuick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chat]');
    if (b) socket.emit('admin:simulate', { type: 'chat', text: b.dataset.chat, ...simUser() });
  });
  $('simGiftBtn').onclick = () => socket.emit('admin:simulate', { type: 'gift', giftName: $('simGift').value.trim() || 'Rose', coins: +$('simCoins').value || 0, count: +$('simCount').value || 1, ...simUser() });
  $('simGiftQuick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-gift]');
    if (!b) return;
    $('simGift').value = b.dataset.gift; $('simCoins').value = b.dataset.coins;
    socket.emit('admin:simulate', { type: 'gift', giftName: b.dataset.gift, coins: +b.dataset.coins, count: +$('simCount').value || 1, ...simUser() });
  });
  $('simGift').addEventListener('change', () => { const g = GIFTS.find((x) => x.name.toLowerCase() === $('simGift').value.trim().toLowerCase()); if (g) $('simCoins').value = g.coins; });
  document.querySelectorAll('[data-sim]').forEach((b) => b.onclick = () => socket.emit('admin:simulate', { type: b.dataset.sim, count: Number(b.dataset.count) || 15, ...simUser() }));
  $('seatClear').onclick = () => { if (confirm('Mời tất cả khán giả rời ghế và xoá hàng chờ ghế?')) socket.emit('admin', { action: 'seatClear' }); };
  $('seatList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kick]');
    if (b) socket.emit('admin', { action: 'seatKick', uniqueId: b.dataset.kick });
  });

  // ---------------------------------------------------------- log
  function addLog(e) {
    const li = document.createElement('li');
    li.innerHTML = `<time>${new Date(e.time).toLocaleTimeString('vi-VN')}</time><span class="${e.level}-l">${esc(e.text)}</span>`;
    const list = $('logList');
    list.prepend(li);
    while (list.children.length > 200) list.lastElementChild.remove();
  }
  function addChat(e) {
    const li = document.createElement('li');
    li.innerHTML = `<time>${new Date().toLocaleTimeString('vi-VN')}</time><span><b>${esc(e.user.nickname || e.user.uniqueId)}</b>${e.simulated ? ' <small>(giả lập)</small>' : ''}: ${esc(e.text)}</span>`;
    const list = $('chatList');
    list.prepend(li);
    while (list.children.length > 200) list.lastElementChild.remove();
  }
  $('logTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    [...$('logTabs').children].forEach((x) => x.classList.toggle('on', x === b));
    $('logList').hidden = b.dataset.v !== 'log';
    $('chatList').hidden = b.dataset.v !== 'chat';
  });

  // ---------------------------------------------------------- settings binding (data-path)
  const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function patchFor(path, value) {
    const out = {};
    const keys = path.split('.');
    let cur = out;
    keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = value; else cur = cur[k] = {}; });
    return out;
  }
  function readInput(el) {
    const t = el.dataset.type;
    if (t === 'bool') return el.checked;
    if (t === 'num') return Number(el.value) || 0;
    if (t === 'list') return el.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    return el.value;
  }
  function writeInput(el, v) {
    if (document.activeElement === el) return;
    const t = el.dataset.type;
    if (t === 'bool') el.checked = !!v;
    else if (t === 'list') el.value = (v || []).join(', ');
    else el.value = v ?? '';
  }
  const timers = new Map();
  function bindInputs(root = document) {
    root.querySelectorAll('[data-path]').forEach((el) => {
      if (el._bound) return;
      el._bound = true;
      const send = () => socket.emit('admin:settings', patchFor(el.dataset.path, readInput(el)));
      const evt = el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'color' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        clearTimeout(timers.get(el));
        timers.set(el, setTimeout(send, evt === 'input' ? 500 : 0));
      });
    });
  }

  function renderSettings() {
    if (!CFG) return;
    if (document.activeElement !== $('ttUser')) $('ttUser').value = CFG.tiktokUsername || '';
    if (document.activeElement !== $('ttKey')) $('ttKey').value = CFG.eulerApiKey || '';
    renderGiftCfg();
    document.querySelectorAll('[data-path]').forEach((el) => writeInput(el, getPath(CFG, el.dataset.path)));
    bindInputs();
    $('banList').innerHTML = (CFG.bannedUsers || []).map((u) => `<button data-u="${esc(u)}" title="Bỏ chặn">@${esc(u)}</button>`).join('') || '<span class="muted">Chưa chặn ai</span>';
    if (renderSettings._gifts !== GIFTS) {
      renderSettings._gifts = GIFTS;
      $('giftNames').innerHTML = GIFTS.map((g) => `<option value="${esc(g.name)}">${g.coins} xu</option>`).join('');
      $('giftCount').textContent = GIFTS.length;
    }
    // nút tặng nhanh trong khung giả lập: Rose + các quà đang gán hành động + 1 quà lớn
    const quick = ['Rose', ...ACTIONS.flatMap((a) => CFG.gifts[a.key].by === 'name' ? CFG.gifts[a.key].names || [] : []), 'Corgi'];
    const qsig = quick.join('|') + GIFTS.length;
    if ($('simGiftQuick').dataset.sig !== qsig) {
      $('simGiftQuick').dataset.sig = qsig;
      $('simGiftQuick').innerHTML = [...new Set(quick.map((n) => n.toLowerCase()))].map((n) => {
        const g = findGift(n);
        return g ? `<button data-gift="${esc(g.name)}" data-coins="${g.coins}">${giftImg(g, 20)} ${esc(g.name)} · ${g.coins}</button>` : '';
      }).join('');
    }
    const bl = CFG.backupPlaylist || [];
    $('bCount').textContent = bl.length;
    $('bEmpty').hidden = bl.length > 0;
    $('bList').innerHTML = bl.map((s) => `<li data-v="${esc(s.videoId)}" style="cursor:default">${songRow(s, '<button class="ib" title="Bỏ" data-rm>✕</button>')}</li>`).join('');
    $('previewBox').classList.toggle('land', CFG.overlay.layout === 'landscape');
    $('bgiV').textContent = Math.round((CFG.overlay.bgIntensity ?? 0.85) * 100);
    renderLinks();
  }
  document.querySelector('[data-path="overlay.bgIntensity"]').addEventListener('input', (e) => { $('bgiV').textContent = Math.round(e.target.value * 100); });
  $('banBtn').onclick =() => { const u = $('banInput').value.trim().replace(/^@/, ''); if (u) { admin('ban', { uniqueId: u }); $('banInput').value = ''; } };
  $('banList').addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) admin('unban', { uniqueId: b.dataset.u }); });
  $('bList').addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) admin('backupRemove', { videoId: e.target.closest('li').dataset.v }); });

  const ACTIONS = [
    { key: 'priority', icon: '🚀', title: 'Đẩy bài lên đầu' },
    { key: 'skip', icon: '⏭️', title: 'Skip bài đang phát' },
    { key: 'playnow', icon: '⚡', title: 'Phát ngay bài của mình' }
  ];
  let giftCfgBuilt = false;
  const findGift = (name) => { const n = String(name || '').toLowerCase().trim(); return GIFTS.find((g) => g.name.toLowerCase() === n && g.image) || GIFTS.find((g) => g.name.toLowerCase() === n) || null; };
  const giftImg = (g, size = 44) => g?.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" width="${size}" height="${size}" referrerpolicy="no-referrer">` : '<span class="gp-emo">🎁</span>';
  function renderGiftCfg() {
    if (!giftCfgBuilt) {
      giftCfgBuilt = true;
      $('giftCfg').innerHTML = ACTIONS.map((a) => `<div class="gcfg" data-k="${a.key}">
        <h4><span>${a.icon} ${a.title}</span><label class="switch"><input type="checkbox" data-path="gifts.${a.key}.enabled" data-type="bool"><span></span></label></h4>
        <div class="field f-name"><label>Quà kích hoạt (bấm “Đổi quà” để chọn bằng ảnh)</label>
          <div class="gsel"></div>
          <button class="btn sm" data-pick="${a.key}">🎁 Đổi quà</button></div>
        <div class="field f-coins"><label>Tổng xu tối thiểu (quà bất kỳ, tính cả combo)</label><input type="number" min="1" data-path="gifts.${a.key}.coins" data-type="num"></div>
        <div class="field"><label>Chữ hiển thị trên overlay</label><input data-path="gifts.${a.key}.label"></div>
        <div class="field"><label>Cách tính</label><select data-path="gifts.${a.key}.by"><option value="name">Quà cụ thể — mỗi quà tặng ra là chạy ngay</option><option value="coins">Theo số xu — quà bất kỳ đủ xu là chạy</option></select></div>
      </div>`).join('');
    }
    for (const a of ACTIONS) {
      const box = $('giftCfg').querySelector(`[data-k="${a.key}"]`);
      const cfg = CFG.gifts[a.key];
      box.querySelector('.f-coins').hidden = cfg.by !== 'coins';
      box.querySelector('.f-name').hidden = cfg.by !== 'name';
      box.querySelector('.gsel').innerHTML = (cfg.names || []).map((n) => {
        const g = findGift(n);
        return `<div class="gchip">${giftImg(g, 52)}<div><b>${esc(g?.name || n)}</b><small>${g ? `🪙 ${g.coins} xu` : 'chưa có trong danh sách quà'}</small></div><button class="ib" title="Bỏ quà này" data-unpick="${a.key}" data-name="${esc(n)}">✕</button></div>`;
      }).join('') || '<span class="muted">Chưa chọn quà</span>';
    }
  }
  $('giftCfg').addEventListener('click', (e) => {
    const p = e.target.closest('[data-pick]');
    if (p) return openGiftPicker(p.dataset.pick);
    const u = e.target.closest('[data-unpick]');
    if (u) {
      const k = u.dataset.unpick;
      socket.emit('admin:settings', { gifts: { [k]: { names: (CFG.gifts[k].names || []).filter((n) => n !== u.dataset.name) } } });
    }
  });

  // ---- bảng chọn quà bằng ảnh
  let pickFor = null;
  function openGiftPicker(key) {
    pickFor = key;
    const a = ACTIONS.find((x) => x.key === key);
    $('gpTitle').textContent = `${a.icon} Chọn quà để “${CFG.gifts[key].label || a.title}”`;
    $('gpSearch').value = '';
    $('giftPicker').hidden = false;
    renderPicker();
    setTimeout(() => $('gpSearch').focus(), 30);
  }
  function renderPicker() {
    if (!pickFor) return;
    const q = $('gpSearch').value.trim().toLowerCase();
    const chosen = new Set((CFG.gifts[pickFor].names || []).map((n) => n.toLowerCase()));
    const seen = new Set();
    const list = GIFTS.filter((g) => g.image && (!q || g.name.toLowerCase().includes(q) || String(g.coins) === q) && !seen.has(g.name.toLowerCase()) && seen.add(g.name.toLowerCase()))
      .sort((x, y) => x.coins - y.coins);
    $('gpCount').textContent = `${list.length} quà`;
    $('gpGrid').innerHTML = list.slice(0, 400).map((g) => `<button class="gp-item${chosen.has(g.name.toLowerCase()) ? ' on' : ''}" data-g="${esc(g.name)}" title="${esc(g.name)}">${giftImg(g, 56)}<span>${esc(g.name)}</span><b>🪙 ${g.coins}</b></button>`).join('') || '<div class="muted">Không có quà nào khớp</div>';
  }
  $('gpSearch').addEventListener('input', renderPicker);
  $('gpClose').onclick = () => { $('giftPicker').hidden = true; pickFor = null; };
  $('giftPicker').addEventListener('click', (e) => { if (e.target === $('giftPicker')) $('gpClose').click(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('giftPicker').hidden) $('gpClose').click(); });
  $('gpGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b || !pickFor) return;
    const name = b.dataset.g;
    const cur = CFG.gifts[pickFor].names || [];
    // bấm thường = dùng quà này; giữ Ctrl/Shift = thêm quà thứ 2
    const multi = e.ctrlKey || e.shiftKey || e.metaKey;
    const names = multi ? (cur.some((n) => n.toLowerCase() === name.toLowerCase()) ? cur.filter((n) => n.toLowerCase() !== name.toLowerCase()) : [...cur, name].slice(-2)) : [name];
    CFG.gifts[pickFor].names = names;
    socket.emit('admin:settings', { gifts: { [pickFor]: { names, by: 'name' } } });
    if (!multi) { $('gpClose').click(); note(`Đã chọn ${name}`); } else renderPicker();
  });

  function renderLinks() {
    const o = location.origin;
    const rows = [
      ['OBS / LIVE Studio', `${o}/overlay`],
      ['Ép bố cục dọc', `${o}/overlay?layout=portrait`],
      ['Ép bố cục ngang', `${o}/overlay?layout=landscape`],
      ['Nền trong suốt (đè camera)', `${o}/overlay?bg=transparent`],
      ['Chỉ xem (tắt tiếng)', `${o}/overlay?mute=1`],
      ...LAN.map((u) => ['Điện thoại (cùng wifi)', `${u}/overlay?mute=1&bg=aurora`])
    ];
    $('links').innerHTML = rows.map(([k, v]) => `<div class="link"><span>${esc(k)}</span><input readonly value="${esc(v)}"><button class="btn sm" data-copy="${esc(v)}">Copy</button><a class="btn sm ghost" href="${esc(v)}" target="_blank">Mở</a></div>`).join('');
  }
  $('links').addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    navigator.clipboard?.writeText(b.dataset.copy).then(() => note('Đã copy link'), () => note('Bôi đen ô link rồi Ctrl+C nhé', true));
  });
  $('reloadPreview').onclick = () => { $('preview').src = $('preview').src; };
  $('lowPower').onclick = () => {
    socket.emit('admin:settings', {
      overlay: { background: 'transparent', bgParticles: false, videoMode: 'off', showHearts: false, showJoins: false },
      seats: { enabled: false }
    });
    note('Đã bật chế độ nhẹ; nhạc và sub vẫn giữ nguyên.');
  };

  // ---------------------------------------------------------- stats & history
  function renderStats() {
    const st = S.stats;
    const cards = [['❤️', 'Tim', st.likes], ['💖', 'Follow mới', st.follows], ['🔁', 'Chia sẻ', st.shares], ['🪙', 'Xu quà', st.totalCoins], ['🎵', 'Lượt oder', st.requests], ['▶', 'Bài đã phát', st.played], ['👀', 'Người xem', st.viewers]];
    $('statCards').innerHTML = cards.map(([i, l, v]) => `<div class="stat"><span>${i} ${l}</span><b>${num(v)}</b></div>`).join('');
    const medals = ['🥇', '🥈', '🥉'];
    $('topList').innerHTML = (st.topGifters || []).map((g, i) => `<li><span>${medals[i] || i + 1}</span><span class="av" style="background:#2a2f52">${esc((g.nickname || '?')[0])}${g.avatar ? `<img src="${esc(g.avatar)}" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span><span>${esc(g.nickname)} <small>@${esc(g.uniqueId)}</small></span><b>${num(g.coins)} xu</b></li>`).join('') || '<li class="muted" style="display:block">Chưa có quà</li>';
    const cr = Object.entries(S.credits || {});
    $('creditsList').innerHTML = cr.length ? cr.map(([u, c]) => `@${esc(u)}: ${c.priority ? `🚀×${c.priority} ` : ''}${c.playnow ? `⚡×${c.playnow}` : ''}`).join('<br>') : 'Không có';
  }
  function renderHistory(list) {
    $('histList').innerHTML = (list || []).map((s, i) => `<li data-i="${i}" style="cursor:default">${songRow(s, '<button class="ib t" data-re>+ Phát lại</button>')}</li>`).join('') || '<li class="muted" style="display:block">Chưa có</li>';
    $('histList')._data = list || [];
  }
  $('histList').addEventListener('click', (e) => {
    if (!e.target.closest('[data-re]')) return;
    const s = $('histList')._data[+e.target.closest('li').dataset.i];
    socket.emit('admin:add', { song: s, mode: 'queue' }, (r) => note(r?.ok ? 'Đã thêm lại: ' + s.title : (r?.reason || 'Lỗi'), !r?.ok));
  });
  $('resetStats').onclick = () => confirm('Reset tim, follow, quà, top tặng quà của phiên live?') && admin('resetStats');
  $('clearHistory').onclick = () => admin('clearHistory');
  $('creditsClear').onclick = () => admin('creditsClear');
})();
