// TikTok LIVE Music — máy chủ chính
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { JsonStore, PostgresStore } from './src/store.js';
import { Engine } from './src/engine.js';
import { TikTokBridge } from './src/tiktok.js';
import { searchYouTube } from './src/youtube.js';
import { fetchGiftCatalog } from './src/gifts.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && !Object.hasOwn(process.env, match[1])) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (ADMIN_PASSWORD && ADMIN_PASSWORD.length < 16) {
  throw new Error('ADMIN_PASSWORD phải có ít nhất 16 ký tự khi bật đăng nhập điều khiển từ xa.');
}
const store = process.env.DATABASE_URL
  ? await PostgresStore.open(process.env.DATABASE_URL, DATA_DIR)
  : new JsonStore(DATA_DIR);
const engine = new Engine(store);
const tiktok = new TikTokBridge();
const PORT = Number(process.env.PORT) || engine.settings.port || 3939;

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.get('/', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'dashboard.html')));
app.get('/overlay', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'overlay.html')));
app.get('/api/state', (_req, res) => res.json(engine.snapshot()));
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ------------------------------------------------------------------ logs
const logs = [];
function pushLog(entry) {
  logs.push(entry);
  if (logs.length > 300) logs.shift();
  io.to('admin').emit('log', entry);
  const t = new Date(entry.time).toLocaleTimeString('vi-VN');
  console.log(`[${t}] ${entry.text}`);
}
engine.on('log', pushLog);
tiktok.on('log', (text) => pushLog({ time: Date.now(), level: 'info', text }));

// ------------------------------------------------------------------ engine -> clients
engine.on('state', () => {
  io.emit('state', engine.snapshot());
});
engine.on('fx', (fx) => io.emit('fx', fx));
engine.on('player', (cmd) => {
  if (masterId) io.to(masterId).emit('player', cmd);
});
// danh sách quà (~800 quà) chỉ gửi khi trang điều khiển mở hoặc khi danh sách đổi
const sendAdminSettings = (withGifts = false) => io.to('admin').emit('settings', withGifts ? { settings: engine.settings, giftList: engine.giftList } : { settings: engine.settings });

async function refreshGiftCatalog() {
  try {
    const list = await fetchGiftCatalog();
    if (!list.length) return;
    engine.setGiftList(list);
    sendAdminSettings(true);
    pushLog({ time: Date.now(), level: 'info', text: `🎁 Đã tải ${list.length} quà TikTok (ảnh + giá)` });
  } catch (e) {
    pushLog({ time: Date.now(), level: 'warn', text: 'Chưa tải được danh sách quà TikTok (dùng danh sách có sẵn): ' + (e.message || e) });
  }
}

// ------------------------------------------------------------------ tiktok -> engine
let lastTikTokWarn = '';
tiktok.on('status', (info) => {
  engine.tiktok = info;
  engine.changed();
  if (info.status === 'error' || info.status === 'waiting') {
    // chờ live thì thử lại mỗi 30 giây — chỉ ghi nhật ký khi nội dung đổi, không lặp cùng một dòng
    if (info.error !== lastTikTokWarn) pushLog({ time: Date.now(), level: 'warn', text: 'TikTok: ' + info.error });
    lastTikTokWarn = info.error;
  } else if (info.status === 'connected' || info.status === 'disconnected') lastTikTokWarn = '';
});
tiktok.on('chat', (e) => { io.to('admin').emit('chat', e); engine.onChat(e); });
tiktok.on('gift', (e) => engine.onGift(e));
tiktok.on('like', (e) => engine.onLike(e));
tiktok.on('follow', (e) => engine.onFollow(e));
tiktok.on('share', (e) => engine.onShare(e));
tiktok.on('member', (e) => engine.onMember(e));
tiktok.on('present', (users) => engine.onPresence(users));
tiktok.on('viewers', (n) => { engine.tiktok = tiktok.info(); engine.changedLight(); });
tiktok.on('giftList', (list) => { engine.setGiftList(list); sendAdminSettings(true); });

// ------------------------------------------------------------------ player master
// Chỉ 1 overlay được phát tiếng, các overlay khác chỉ hiển thị. Thứ tự ưu tiên:
// OBS / LIVE Studio trước trình duyệt; overlay bị trình duyệt chặn tự phát tiếng xếp sau; cùng hạng thì cái mở trước.
let players = []; // { id, obs, blocked }
let masterId = null;
const playerRank = (p) => (p.obs ? 0 : 2) + (p.blocked ? 1 : 0);
function electMaster() {
  let best = null;
  for (const p of players) if (!best || playerRank(p) < playerRank(best)) best = p;
  const next = best?.id || null;
  if (next !== masterId) {
    masterId = next;
    for (const p of players) io.to(p.id).emit('role', { master: p.id === masterId });
    if (best) pushLog({ time: Date.now(), level: 'info', text: best.obs ? '🔊 Nhạc phát trong OBS / LIVE Studio' : '🔊 Nhạc phát trong tab overlay của trình duyệt' });
  }
  const info = best ? { obs: best.obs, blocked: best.blocked, count: players.length } : null;
  if (engine.hasPlayer !== !!best || JSON.stringify(engine.playerInfo) !== JSON.stringify(info)) {
    engine.hasPlayer = !!best;
    engine.playerInfo = info;
    engine.changed();
  }
}

const isLocal = (socket) => {
  const a = socket.handshake.address || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1' || engine.settings.allowLanAdmin;
};

function hasValidAdminPassword(candidate) {
  if (!ADMIN_PASSWORD) return false;
  const expected = Buffer.from(ADMIN_PASSWORD);
  const actual = Buffer.from(String(candidate || ''));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ------------------------------------------------------------------ sockets
let simCounter = 0;
const avatarColors = ['ff3d7f', '22d3ee', 'a78bfa', 'f59e0b', '34d399', 'f472b6'];
function fakeUser(name, extra = {}) {
  const uniqueId = String(name || 'khach' + (++simCounter)).trim().replace(/^@/, '').replace(/\s+/g, '_').slice(0, 24) || 'khach';
  return { uniqueId, nickname: extra.nickname || uniqueId, avatar: '', isMod: !!extra.isMod, isHost: false, isFollower: extra.isFollower !== false, color: avatarColors[uniqueId.length % avatarColors.length] };
}

io.on('connection', (socket) => {
  socket.emit('state', engine.snapshot());

  socket.on('hello', (h = {}) => {
    if (h.role === 'overlay' && h.player) {
      if (!players.some((p) => p.id === socket.id)) players.push({ id: socket.id, obs: !!h.obs, blocked: false });
      socket.emit('role', { master: false });
      electMaster();
      if (socket.id === masterId) socket.emit('role', { master: true });
    }
    if (h.role === 'dashboard') {
      if (ADMIN_PASSWORD) {
        if (!hasValidAdminPassword(h.password)) {
          socket.emit('auth-required', { invalid: !!h.password });
          return;
        }
      } else if (!isLocal(socket)) {
        socket.emit('denied', 'Chỉ điều khiển được trên máy chạy phần mềm (bật allowLanAdmin để mở cho mạng LAN).');
        return;
      }
      socket.join('admin');
      socket.emit('admin:auth-ok');
      socket.emit('settings', { settings: engine.settings, giftList: engine.giftList });
      socket.emit('logs', logs);
      socket.emit('history', engine.history.slice(0, 50));
      socket.emit('lan', lanUrls());
    }
  });

  socket.on('disconnect', () => {
    if (players.some((p) => p.id === socket.id)) {
      players = players.filter((p) => p.id !== socket.id);
      electMaster();
    }
  });
  // overlay báo trình duyệt chặn / hết chặn tự phát tiếng
  socket.on('player:blocked', (b = {}) => {
    const p = players.find((x) => x.id === socket.id);
    if (!p || p.blocked === !!b.blocked) return;
    p.blocked = !!b.blocked;
    electMaster();
  });

  // ---- phản hồi từ trình phát (chỉ nhận từ master)
  socket.on('player:progress', (p) => {
    if (socket.id !== masterId) return;
    if (engine.playerProgress(p)) socket.broadcast.volatile.emit('progress', { uid: p.uid, position: p.position, duration: p.duration, playing: p.playing });
  });
  socket.on('player:ended', (p) => socket.id === masterId && engine.playerEnded(p || {}));
  socket.on('player:error', (p) => socket.id === masterId && engine.playerError(p || {}));

  // ---- điều khiển
  const guard = (fn) => (...args) => {
    if (!socket.rooms.has('admin')) return;
    try { fn(...args); } catch (e) { pushLog({ time: Date.now(), level: 'error', text: 'Lỗi: ' + e.message }); }
  };

  socket.on('admin', guard((p = {}) => {
    engine.admin(p.action, p);
    if (['ban', 'unban', 'backupAdd', 'backupRemove', 'accept'].includes(p.action)) sendAdminSettings();
    if (['clearHistory'].includes(p.action)) io.to('admin').emit('history', engine.history.slice(0, 50));
  }));

  socket.on('admin:add', guard(async (p, ack) => {
    const r = await engine.adminAdd(p || {});
    if (typeof ack === 'function') ack(r);
  }));

  socket.on('admin:search', guard(async (q, ack) => {
    try {
      const list = await searchYouTube(String(q || ''), 12);
      ack?.({ ok: true, list: list.filter((v) => !v.isLive) });
    } catch (e) {
      ack?.({ ok: false, error: e.message });
    }
  }));

  socket.on('admin:settings', guard((patch) => {
    engine.updateSettings(patch);
    sendAdminSettings();
  }));

  socket.on('admin:connect', guard((p = {}) => {
    const patch = {};
    if (p.username !== undefined) patch.tiktokUsername = String(p.username).trim();
    if (p.apiKey !== undefined) patch.eulerApiKey = String(p.apiKey).trim();
    engine.updateSettings(patch);
    sendAdminSettings();
    tiktok.start({ username: engine.settings.tiktokUsername, apiKey: engine.settings.eulerApiKey, autoReconnect: engine.settings.autoReconnect });
  }));

  socket.on('admin:disconnect', guard(() => tiktok.stop()));

  socket.on('admin:history', guard(() => socket.emit('history', engine.history.slice(0, 50))));

  // ---- giả lập sự kiện để thử khi chưa live
  socket.on('admin:simulate', guard((p = {}) => {
    const user = fakeUser(p.user, p);
    switch (p.type) {
      case 'chat': engine.onChat({ user, text: p.text || '' }); io.to('admin').emit('chat', { user, text: p.text, simulated: true }); break;
      case 'gift': {
        const known = engine.findGift(p.giftName);
        const gift = { id: known?.id || 'sim-' + (p.giftName || 'gift'), name: known?.name || p.giftName || 'Gift', coins: Number(p.coins ?? known?.coins ?? 1), image: known?.image || '', combo: !!known?.combo };
        const n = Math.max(1, Math.min(50, Number(p.count) || 1));
        if (!gift.combo || n === 1) { engine.onGift({ user, gift, count: n, streak: n }); break; }
        // quà combo: giống TikTok — từng quà đến liên tiếp, mỗi quà chạy hành động ngay
        for (let i = 1; i <= n; i++) setTimeout(() => engine.onGift({ user, gift: { ...gift }, count: 1, streak: i }), (i - 1) * 350);
        break;
      }
      case 'like': engine.onLike({ user, count: Math.max(1, Number(p.count) || 15), total: 0 }); break;
      case 'follow': engine.onFollow({ user }); break;
      case 'share': engine.onShare({ user }); break;
      case 'join': engine.onMember({ user }); break;
      case 'leaveLive': engine.seats.kick(user.uniqueId); break;
      case 'fillSeats': {
        // thử nhanh: n khách ảo lần lượt gõ "Tham gia"
        const names = ['minh_anh', 'thu_trang', 'hoang_nam', 'bao_ngoc', 'quoc_huy', 'lan_chi', 'duc_anh', 'mai_phuong', 'tuan_kiet', 'ha_vy', 'gia_bao', 'khanh_linh', 'phuc_an', 'thanh_tam', 'ngoc_han', 'viet_hoang', 'my_duyen', 'trung_kien', 'bich_ngoc', 'an_khang', 'kim_ngan', 'dang_khoa', 'yen_nhi', 'long_vu', 'cam_tu', 'son_lam', 'tra_my', 'hai_dang'];
        const n = Math.max(1, Math.min(40, Number(p.count) || 5));
        const used = new Set([...engine.seats.seats.filter(Boolean).map((s) => s.user.uniqueId), ...engine.seats.waiting.map((w) => w.user.uniqueId)]);
        const pool = names.filter((x) => !used.has(x));
        for (let i = 0; i < n; i++) {
          const name = pool[i] || 'khach_' + Math.random().toString(36).slice(2, 6);
          setTimeout(() => engine.onChat({ user: fakeUser(name), text: 'Tham gia' }), i * 450);
        }
        break;
      }
    }
  }));
});

function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal && !/^169\.254\./.test(n.address)) out.push(`http://${n.address}:${PORT}`);
    }
  }
  return out;
}

// gửi lịch sử mới cho dashboard mỗi khi đổi bài
let lastCur = null;
engine.on('state', () => {
  const uid = engine.current?.uid || null;
  if (uid !== lastCur) { lastCur = uid; io.to('admin').emit('history', engine.history.slice(0, 50)); }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n==============================================');
  console.log('  TikTok LIVE Music đang chạy');
  console.log(`  Trang điều khiển : http://localhost:${PORT}`);
  console.log(`  Overlay (OBS)    : http://localhost:${PORT}/overlay`);
  for (const u of lanUrls()) console.log(`  Điện thoại (LAN) : ${u}/overlay`);
  console.log('  Đóng cửa sổ này để tắt phần mềm.');
  console.log('==============================================\n');
  if (process.env.GIFTS !== '0') refreshGiftCatalog();
  if (engine.settings.tiktokUsername && process.env.AUTOCONNECT !== '0' && engine.settings.autoConnectOnStart) {
    tiktok.start({ username: engine.settings.tiktokUsername, apiKey: engine.settings.eulerApiKey, autoReconnect: engine.settings.autoReconnect });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\nCổng ${PORT} đang bị chương trình khác dùng (có thể phần mềm đã mở sẵn). Mở http://localhost:${PORT} để dùng, hoặc tắt cửa sổ cũ.`);
    process.exit(1);
  }
  throw e;
});

async function shutdown() {
  io.emit('server:shutdown');
  try {
    await Promise.all([
      store.flush('session', () => engine.sessionData()),
      store.flush('settings', () => engine.settings),
    ]);
    await store.close?.();
  } catch (e) {
    console.error('[store] shutdown save failed:', e.message);
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
