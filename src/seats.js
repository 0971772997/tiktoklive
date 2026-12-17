// Ghế khán giả ("rạp nhạc"): người xem gõ "Tham gia" để lên ghế, hết ghế thì xếp hàng chờ.
//
// TikTok KHÔNG báo khi một người rời live, nên "đã rời" được suy ra từ việc không còn tương tác
// (bình luận, thả tim, tặng quà, chia sẻ, follow, vào lại phòng, có tên trong danh sách người xem nổi bật):
//  - đang có người chờ ghế: không tương tác idleSec giây (mặc định 30) → nhường ghế cho người chờ
//  - không ai chờ: được ngồi yên tối đa idleSecNoQueue giây (mặc định 300) rồi mới rời ghế
// Trước khi bị mời ra, nhân vật ngủ gật kèm dòng "Thả tim để giữ ghế" trong WARN_SEC giây.
//
// Cướp ghế: tặng quà stealGift (mặc định Rose 1 xu)
//  - chưa có ghế: còn ghế trống thì ngồi luôn; hết ghế thì hất người im lặng lâu nhất (không có khiên)
//    ra đầu hàng chờ và ngồi vào chỗ đó
//  - đang ngồi: được khiên chống cướp shieldSec giây (cũng không bị mời ra vì im lặng)
//  - người vừa cướp được ghế cũng có khiên shieldSec giây để không bị cướp lại ngay

export const WARN_SEC = 10;

// "Tham Gia!", "tham gia ạ", "THAMGIA" đều khớp
export function normText(s) {
  const t = String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}!\s]/gu, ' ').trim();
  // chỉ giữ "!" ở đầu (tiền tố lệnh), dấu ! ở giữa / cuối bỏ đi
  const rest = t.replace(/!/g, ' ').replace(/\s+/g, ' ').trim();
  return t.startsWith('!') ? '!' + rest : rest;
}

// số ghế từng dãy, dãy đầu (gần màn hình nhất) trước
export function seatRows(layout, rows) {
  if (layout === 'landscape') return [14];
  const n = Math.max(1, Math.min(4, Math.round(Number(rows) || 3)));
  return [5, 6, 7, 8].slice(0, n);
}

// thứ tự xếp chỗ: dãy đầu trước, trong một dãy thì từ giữa ra hai bên
export function seatOrder(rows) {
  const order = [];
  let base = 0;
  for (const n of rows) {
    const mid = (n - 1) / 2;
    const cols = [...Array(n).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
    for (const c of cols) order.push(base + c);
    base += n;
  }
  return order;
}

export class Seats {
  /**
   * @param {object} o
   * @param {() => object} o.settings  trả về settings.seats hiện tại
   * @param {() => string} o.layout    'portrait' | 'landscape'
   */
  constructor({ settings, layout, now = Date.now, onFx = () => {}, onChange = () => {} }) {
    this.cfg = settings;
    this.layout = layout;
    this.now = now;
    this.onFx = onFx;
    this.onChange = onChange;
    this.rows = [];
    this.order = [];
    this.seats = [];   // null | { user, since, last, warn, warnAt }
    this.waiting = []; // { user, since, last }
    this.resize();
  }

  get on() { return this.cfg()?.enabled !== false; }

  matches(text, list) {
    const t = normText(text);
    if (!t) return false;
    return (list || []).map(normText).filter(Boolean).some((w) => t === w || t.startsWith(w + ' '));
  }
  isJoin(text) { return this.on && this.matches(text, this.cfg().joinWords); }
  isLeave(text) { return this.on && this.matches(text, this.cfg().leaveWords); }

  seatOf(id) { return this.seats.findIndex((s) => s && s.user.uniqueId === id); }
  waitPos(id) { return this.waiting.findIndex((w) => w.user.uniqueId === id); }
  freeSeat() { return this.order.find((i) => !this.seats[i]) ?? -1; }
  count() { return this.seats.filter(Boolean).length; }

  slim(u) {
    return { uniqueId: u.uniqueId, nickname: u.nickname || u.uniqueId, avatar: u.avatar || '', color: u.color || '' };
  }

  // có tương tác → vẫn đang xem live
  touch(user) {
    if (!user?.uniqueId || !this.on) return;
    const t = this.now();
    const i = this.seatOf(user.uniqueId);
    if (i >= 0) {
      const s = this.seats[i];
      s.last = t;
      if (user.avatar && !s.user.avatar) s.user.avatar = user.avatar;
      if (s.warn) { s.warn = false; s.warnAt = 0; this.onChange(); }
    }
    const w = this.waitPos(user.uniqueId);
    if (w >= 0) this.waiting[w].last = t;
  }

  join(user) {
    if (!this.on || !user?.uniqueId) return { status: 'off' };
    const t = this.now();
    let i = this.seatOf(user.uniqueId);
    if (i >= 0) {
      this.touch(user);
      this.onFx({ type: 'seat', action: 'wave', seat: i, user: this.seats[i].user });
      return { status: 'already', seat: i };
    }
    const w = this.waitPos(user.uniqueId);
    if (w >= 0) {
      this.waiting[w].last = t;
      this.onFx({ type: 'seat', action: 'waiting', user: this.waiting[w].user, pos: w + 1, again: true });
      return { status: 'waiting', pos: w + 1, again: true };
    }
    i = this.freeSeat();
    if (i >= 0) {
      this.sit(i, this.slim(user), t, false);
      return { status: 'seated', seat: i };
    }
    this.waiting.push({ user: this.slim(user), since: t, last: t });
    this.onFx({ type: 'seat', action: 'waiting', user: this.slim(user), pos: this.waiting.length });
    this.onChange();
    return { status: 'waiting', pos: this.waiting.length };
  }

  sit(i, user, t, fromQueue, shieldMs = 0, fx = 'join') {
    this.seq = (this.seq || 0) + 1;
    this.seats[i] = { user, since: t, seq: this.seq, last: t, warn: false, warnAt: 0, shieldUntil: shieldMs ? t + shieldMs : 0 };
    if (fx) this.onFx({ type: 'seat', action: fx, seat: i, user, fromQueue });
    this.onChange();
  }

  shielded(s, t = this.now()) { return !!s && s.shieldUntil > t; }

  isStealGift(gift) {
    const c = this.cfg();
    return this.on && c.stealEnabled !== false && !!c.stealGift && normText(gift?.name) === normText(c.stealGift);
  }

  steal(user) {
    if (!this.on || !user?.uniqueId) return { status: 'off' };
    const t = this.now();
    const shieldMs = Math.max(0, Number(this.cfg().shieldSec ?? 60)) * 1000;
    let i = this.seatOf(user.uniqueId);
    if (i >= 0) {
      const s = this.seats[i];
      s.last = t; s.warn = false; s.warnAt = 0;
      s.shieldUntil = Math.max(s.shieldUntil || 0, t) + shieldMs;
      this.onFx({ type: 'seat', action: 'shield', seat: i, user: s.user, sec: Math.round((s.shieldUntil - t) / 1000) });
      this.onChange();
      return { status: 'shield', seat: i };
    }
    const w = this.waitPos(user.uniqueId);
    if (w >= 0) this.waiting.splice(w, 1);
    const me = this.slim(user);
    i = this.freeSeat();
    if (i >= 0) { this.sit(i, me, t, false, shieldMs, 'join'); return { status: 'seated', seat: i }; }
    const victims = this.seats.map((s, k) => (s && !this.shielded(s, t) ? k : -1)).filter((k) => k >= 0)
      .sort((a, b) => this.seats[a].last - this.seats[b].last || this.seats[a].seq - this.seats[b].seq);
    if (!victims.length) {
      // ghế nào cũng có khiên → được xếp đầu hàng chờ
      this.waiting.unshift({ user: me, since: t, last: t });
      this.onFx({ type: 'seat', action: 'waiting', user: me, pos: 1, allShielded: true });
      this.onChange();
      return { status: 'waiting', pos: 1 };
    }
    const v = victims[0];
    const old = this.seats[v];
    this.waiting.unshift({ user: old.user, since: t, last: t }); // người bị cướp lên đầu hàng chờ
    this.sit(v, me, t, false, shieldMs, null);
    this.onFx({ type: 'seat', action: 'steal', seat: v, user: me, victim: old.user });
    return { status: 'stolen', seat: v, victim: old.user.uniqueId };
  }

  release(i, reason) {
    const s = this.seats[i];
    if (!s) return;
    this.seats[i] = null;
    this.onFx({ type: 'seat', action: 'leave', seat: i, user: s.user, reason });
    this.onChange();
  }

  leave(user, reason = 'self') {
    const i = this.seatOf(user?.uniqueId);
    if (i >= 0) { this.release(i, reason); this.fill(); return { status: 'left', seat: i }; }
    const w = this.waitPos(user?.uniqueId);
    if (w >= 0) { this.waiting.splice(w, 1); this.onChange(); return { status: 'unqueued' }; }
    return { status: 'none' };
  }

  // người chờ lên ghế trống; ai chờ mà lâu không tương tác thì coi như đã rời live
  fill() {
    const t = this.now();
    const stale = this.staleMs();
    let i;
    let changed = false;
    while (this.waiting.length && (i = this.freeSeat()) >= 0) {
      const w = this.waiting.shift();
      changed = true;
      if (t - w.last > stale) continue;
      this.sit(i, w.user, t, true);
    }
    if (changed) this.onChange();
  }

  staleMs() {
    const c = this.cfg();
    return Math.max(c.idleSec, c.idleSecNoQueue) * 1000;
  }

  tick() {
    if (!this.on) return;
    const t = this.now();
    const c = this.cfg();
    let changed = false;
    const stale = this.staleMs();
    const n = this.waiting.length;
    this.waiting = this.waiting.filter((w) => t - w.last <= stale);
    if (this.waiting.length !== n) changed = true;

    const busy = this.waiting.length > 0;
    const limit = (busy ? c.idleSec : c.idleSecNoQueue) * 1000;
    const warnMs = Math.min(WARN_SEC * 1000, limit / 2);
    for (const s of this.seats) if (s?.shieldUntil && s.shieldUntil <= t) { s.shieldUntil = 0; changed = true; }
    // người có khiên (vừa tặng quà cướp ghế) không bị mời ra vì im lặng
    const occupied = this.seats.map((s, i) => (s && !this.shielded(s, t) ? i : -1)).filter((i) => i >= 0)
      .sort((a, b) => this.seats[a].last - this.seats[b].last);
    // có người chờ: chỉ mời ra đúng số ghế cần, người ít tương tác nhất trước
    let cand = occupied.filter((i) => t - this.seats[i].last >= limit - warnMs);
    if (busy) cand = cand.slice(0, this.waiting.length);
    const pick = new Set(cand);
    for (const i of occupied) {
      const s = this.seats[i];
      if (!pick.has(i)) {
        if (s.warn) { s.warn = false; s.warnAt = 0; changed = true; }
        continue;
      }
      if (!s.warn) { s.warn = true; s.warnAt = t; changed = true; }
      if (t - s.last >= limit && t - s.warnAt >= warnMs) this.release(i, 'idle');
    }
    this.fill();
    if (changed) this.onChange();
  }

  // đổi số dãy ghế / bố cục: xếp lại chỗ, ai không còn chỗ thì lên đầu hàng chờ
  resize() {
    const rows = seatRows(this.layout(), this.cfg()?.rows);
    if (rows.join() === this.rows.join()) return false;
    const people = this.seats.filter(Boolean).sort((a, b) => a.seq - b.seq);
    this.rows = rows;
    this.order = seatOrder(rows);
    this.seats = Array(rows.reduce((a, b) => a + b, 0)).fill(null);
    const overflow = [];
    for (const p of people) {
      const i = this.freeSeat();
      if (i >= 0) this.seats[i] = p; else overflow.push({ user: p.user, since: p.since, last: p.last });
    }
    this.waiting.unshift(...overflow);
    this.onChange();
    return true;
  }

  kick(uniqueId) {
    const i = this.seatOf(uniqueId);
    if (i >= 0) { this.release(i, 'kick'); this.fill(); return true; }
    const w = this.waitPos(uniqueId);
    if (w >= 0) { this.waiting.splice(w, 1); this.onChange(); return true; }
    return false;
  }

  clear() {
    this.seats = this.seats.map(() => null);
    this.waiting = [];
    this.onChange();
  }

  snapshot() {
    const c = this.cfg() || {};
    return {
      on: this.on,
      rows: this.rows,
      cap: this.seats.length,
      seated: this.count(),
      seats: this.seats.map((s, i) => (s ? { i, u: s.user, warn: s.warn, since: s.since, shield: this.shielded(s) } : null)).filter(Boolean),
      waiting: this.waiting.slice(0, 8).map((w) => w.user),
      waitCount: this.waiting.length,
      next: this.freeSeat(),
      steal: c.stealEnabled !== false && c.stealGift ? c.stealGift : '',
      joinWord: (c.joinWords || [])[0] || 'Tham gia',
      idleSec: c.idleSec
    };
  }
}
