// Kết nối TikTok LIVE và chuẩn hoá sự kiện (chat, quà, tim, follow, share, vào phòng, số người xem)
import { EventEmitter } from 'node:events';
import { TikTokLiveConnection, WebcastEvent, ControlEvent, SignConfig } from 'tiktok-live-connector';
import { normGift } from './gifts.js';

const firstUrl = (img) => img?.urlList?.[0] || img?.url_list?.[0] || img?.url?.[0] || '';

export function normUser(u, identity) {
  if (!u) return { uniqueId: 'unknown', nickname: 'Ẩn danh', avatar: '', isMod: false, isFollower: false, isHost: false };
  const uniqueId = u.uniqueId || u.displayId || u.display_id || String(u.id || u.userId || 'unknown');
  return {
    uniqueId,
    nickname: u.nickname || uniqueId,
    avatar: firstUrl(u.avatarThumb) || firstUrl(u.avatar_thumb) || u.profilePictureUrl || '',
    isMod: !!identity?.isModeratorOfAnchor,
    isHost: !!identity?.isAnchor,
    isFollower: !!(identity?.isFollowerOfAnchor || identity?.isMutualFollowingWithAnchor || Number(u.followInfo?.followStatus) >= 1)
  };
}

export class TikTokBridge extends EventEmitter {
  constructor() {
    super();
    this.conn = null;
    this.status = 'disconnected'; // disconnected | connecting | connected | waiting | error
    this.username = '';
    this.wanted = false;
    this.retryTimer = null;
    this.viewers = 0;
    this.error = '';
    this.giftMap = new Map();
    this.combos = new Map();
    // dọn combo bị bỏ dở (không nhận được sự kiện kết thúc)
    setInterval(() => {
      const old = Date.now() - 60000;
      for (const [k, v] of this.combos) if (v.at < old) this.combos.delete(k);
    }, 30000).unref();
  }

  info() {
    return { status: this.status, username: this.username, viewers: this.viewers, error: this.error, roomId: this.conn?.roomId || '' };
  }

  setStatus(status, error = '') {
    this.status = status;
    this.error = error;
    this.emit('status', this.info());
  }

  async start({ username, apiKey, autoReconnect }) {
    await this.stop();
    this.username = String(username || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?tiktok\.com\/@/i, '').split(/[/?]/)[0];
    if (!this.username) return this.setStatus('error', 'Chưa nhập tên tài khoản TikTok');
    this.wanted = true;
    this.autoReconnect = autoReconnect !== false;
    if (apiKey) SignConfig.apiKey = apiKey;
    this.connectOnce();
  }

  async stop() {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    const c = this.conn;
    this.conn = null;
    if (c) {
      c.removeAllListeners();
      try { await c.disconnect(); } catch { /* ignore */ }
    }
    this.viewers = 0;
    if (this.status !== 'disconnected') this.setStatus('disconnected');
  }

  scheduleRetry(msg, waitingMsg = msg + ' — tự thử lại sau 30 giây') {
    if (!this.wanted || !this.autoReconnect) return this.setStatus('error', msg);
    this.setStatus('waiting', waitingMsg);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.wanted && this.connectOnce(), 30000);
  }

  async connectOnce() {
    this.setStatus('connecting');
    const conn = new TikTokLiveConnection(this.username, { processInitialData: false, enableExtendedGiftInfo: true });
    this.conn = conn;
    this.attach(conn);
    try {
      const state = await conn.connect();
      if (this.conn !== conn) return;
      this.setStatus('connected');
      this.emit('log', `Đã kết nối phòng live @${this.username} (room ${state.roomId})`);
      this.loadGifts(conn, state);
    } catch (err) {
      if (this.conn !== conn) return;
      conn.removeAllListeners();
      this.conn = null;
      const name = err?.constructor?.name || '';
      let msg = err?.message || String(err);
      if (/Offline/i.test(name) || /isn't online|offline|not live/i.test(msg)) return this.scheduleRetry(`@${this.username} chưa phát live`, `@${this.username} chưa phát live — bấm Phát LIVE là phần mềm tự kết nối trong vòng 30 giây`);
      else if (/RateLimit/i.test(name) || /rate limit|429/i.test(msg)) msg = 'Máy chủ ký (Euler Stream) đang giới hạn lượt kết nối — đợi một lát hoặc nhập API key';
      this.scheduleRetry(msg);
    }
  }

  async loadGifts(conn, state) {
    try {
      let list = state?.availableGifts || conn.availableGifts;
      if (!list) list = await conn.fetchAvailableGifts();
      const arr = Array.isArray(list) ? list : (list?.gifts || list?.data?.gifts || []);
      const gifts = arr.map(normGift).filter((g) => g && g.name);
      for (const g of gifts) this.giftMap.set(g.id, g);
      if (gifts.length) this.emit('giftList', gifts);
    } catch (e) {
      this.emit('log', 'Không tải được danh sách quà: ' + e.message);
    }
  }

  attach(conn) {
    conn.on(ControlEvent.DISCONNECTED, () => {
      if (this.conn !== conn) return;
      conn.removeAllListeners();
      this.conn = null;
      this.viewers = 0;
      this.scheduleRetry('Mất kết nối phòng live');
    });
    conn.on(ControlEvent.ERROR, (e) => {
      // "chưa live" đã được báo ở trạng thái — không ghi thêm dòng lỗi chung "Error while connecting"
      const ex = e?.exception;
      if (/Offline/i.test(ex?.constructor?.name || '') || /isn't online|offline/i.test(ex?.message || '')) return;
      const detail = ex?.message && e?.info ? `${e.info}: ${ex.message}` : (e?.info || e?.message || ex?.message || JSON.stringify(e));
      this.emit('log', 'Lỗi TikTok: ' + String(detail).slice(0, 200));
    });
    conn.on(WebcastEvent.STREAM_END, () => {
      this.emit('log', 'Phiên live đã kết thúc');
      this.emit('streamEnd');
    });

    conn.on(WebcastEvent.CHAT, (d) => {
      this.emit('chat', { user: normUser(d.user, d.userIdentity), text: String(d.comment ?? d.content ?? '') });
    });

    conn.on(WebcastEvent.GIFT, (d) => {
      const known = this.giftMap.get(String(d.giftId ?? d.gift?.id ?? ''));
      const named = (x) => { const r = normGift(x); return r?.name ? r : null; };
      const g = named(d.gift) || named(d.extendedGiftInfo) || (known && { ...known }) || { id: String(d.giftId), name: 'Gift', coins: 0, image: '', combo: false };
      if (!g.image) g.image = known?.image || '';
      if (!g.coins && known?.coins) g.coins = known.coins;
      const user = normUser(d.user, d.userIdentity);
      const total = Math.max(1, Number(d.repeatCount || d.comboCount || 1));
      if (!g.combo) {
        this.emit('gift', { user, gift: g, count: total, streak: total, first: true });
        return;
      }
      // Quà combo: TikTok gửi nhiều sự kiện với tổng tăng dần (1, 2, 3...).
      // Xử lý NGAY từng quà mới thay vì đợi người xem ngừng bấm.
      const key = user.uniqueId + ':' + g.id + ':' + (d.groupId || '');
      const prev = this.combos.get(key)?.count || 0;
      const delta = total - prev;
      if (d.repeatEnd) this.combos.delete(key);
      else this.combos.set(key, { count: Math.max(prev, total), at: Date.now() });
      if (delta > 0) this.emit('gift', { user, gift: g, count: delta, streak: total, first: prev === 0 });
    });

    conn.on(WebcastEvent.LIKE, (d) => {
      this.emit('like', { user: normUser(d.user), count: Number(d.count || 1), total: Number(d.total || 0) });
    });
    conn.on(WebcastEvent.FOLLOW, (d) => this.emit('follow', { user: normUser(d.user) }));
    conn.on(WebcastEvent.SHARE, (d) => this.emit('share', { user: normUser(d.user) }));
    conn.on(WebcastEvent.MEMBER, (d) => this.emit('member', { user: normUser(d.user) }));
    conn.on(WebcastEvent.ROOM_USER, (d) => {
      const n = Number(d.total || d.totalUser || 0);
      if (n) { this.viewers = n; this.emit('viewers', n); }
      // người xem nổi bật đang có mặt → dùng để biết ai còn ở live (giữ ghế)
      const present = [...(d.ranks || []), ...(d.seats || [])].map((c) => c?.user).filter(Boolean).map((u) => normUser(u));
      if (present.length) this.emit('present', present);
    });
  }
}
