import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Seats, seatRows, seatOrder, normText } from '../src/seats.js';
import { DEFAULT_SETTINGS } from '../src/defaults.js';

function make(over = {}) {
  let t = 1_000_000;
  const cfg = { ...structuredClone(DEFAULT_SETTINGS.seats), ...over };
  let layout = 'portrait';
  const fx = [];
  const s = new Seats({ settings: () => cfg, layout: () => layout, now: () => t, onFx: (d) => fx.push(d) });
  return {
    s, fx, cfg,
    adv(sec) { t += sec * 1000; s.tick(); },
    setLayout(l) { layout = l; s.resize(); }
  };
}
const U = (id) => ({ uniqueId: id, nickname: id, avatar: '' });

test('số ghế theo bố cục và thứ tự xếp từ giữa dãy đầu', () => {
  assert.deepEqual(seatRows('portrait', 3), [5, 6, 7]);
  assert.deepEqual(seatRows('portrait', 9), [5, 6, 7, 8]);
  assert.deepEqual(seatRows('landscape', 3), [14]);
  assert.deepEqual(seatOrder([5, 6]).slice(0, 5), [2, 1, 3, 0, 4]);
  assert.equal(seatOrder([5, 6])[5], 7); // dãy 2 bắt đầu từ ghế giữa (5 + 2)
});

test('gõ "Tham gia" (có dấu / không dấu / thêm chữ) đều vào ghế', () => {
  const { s } = make();
  for (const t of ['Tham gia', 'THAM GIA!', 'tham gia ạ', 'thamgia', '!join']) assert.equal(s.isJoin(t), true, t);
  for (const t of ['tham gia cho vui đi', 'mình tham gia', 'ok']) assert.equal(s.isJoin(t), t === 'tham gia cho vui đi');
  assert.equal(normText('Rời Ghế'), 'roi ghe');
  assert.equal(s.isLeave('rời ghế'), true);
});

test('vào ghế, hết ghế thì xếp hàng chờ, gõ lại không bị trùng', () => {
  const { s, fx } = make({ rows: 1 }); // 5 ghế
  const r = s.join(U('a'));
  assert.equal(r.status, 'seated');
  assert.equal(r.seat, 2); // ghế giữa dãy đầu
  assert.equal(s.join(U('a')).status, 'already');
  for (const id of ['b', 'c', 'd', 'e']) assert.equal(s.join(U(id)).status, 'seated');
  assert.deepEqual(s.join(U('f')), { status: 'waiting', pos: 1 });
  assert.equal(s.join(U('f')).again, true);
  assert.equal(s.waiting.length, 1);
  assert.ok(fx.some((d) => d.action === 'join') && fx.some((d) => d.action === 'waiting'));
  const snap = s.snapshot();
  assert.equal(snap.cap, 5);
  assert.equal(snap.seated, 5);
  assert.equal(snap.waitCount, 1);
});

test('có người chờ: 30 giây không tương tác thì nhường ghế (có cảnh báo trước)', () => {
  const { s, adv, fx } = make({ rows: 1 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) s.join(U(id));
  adv(10);
  for (const id of ['b', 'c', 'd', 'e']) s.touch(U(id)); // a im lặng
  s.join(U('f'));
  adv(12); // a im 22s → bị cảnh báo
  assert.equal(s.seats[s.seatOf('a')].warn, true);
  assert.equal(s.seats[s.seatOf('b')].warn, false); // chỉ mời đúng số người cần
  adv(10); // a im 32s
  assert.equal(s.seatOf('a'), -1);
  assert.ok(s.seatOf('f') >= 0, 'f lên ghế');
  assert.equal(s.waiting.length, 0);
  assert.ok(fx.some((d) => d.action === 'leave' && d.reason === 'idle' && d.user.uniqueId === 'a'));
  assert.ok(fx.some((d) => d.action === 'join' && d.fromQueue && d.user.uniqueId === 'f'));
});

test('thả tim / chat giữ ghế, hết cảnh báo', () => {
  const { s, adv } = make({ rows: 1 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) s.join(U(id));
  s.join(U('f'));
  adv(24);
  assert.ok(s.seats.some((x) => x?.warn));
  for (const id of ['a', 'b', 'c', 'd', 'e']) s.touch(U(id));
  assert.ok(!s.seats.some((x) => x?.warn));
  adv(20);
  assert.equal(s.count(), 5);
  assert.equal(s.waiting.length, 1);
});

test('không ai chờ: ngồi yên được tới 5 phút', () => {
  const { s, adv } = make({ rows: 1 });
  s.join(U('a'));
  adv(120);
  assert.ok(s.seatOf('a') >= 0);
  for (let i = 0; i < 10; i++) adv(20); // tổng 320s
  assert.equal(s.seatOf('a'), -1);
});

test('rời ghế bằng lệnh, người chờ lâu không tương tác bị bỏ qua', () => {
  const { s, adv } = make({ rows: 1 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) s.join(U(id));
  s.join(U('ghost'));
  s.join(U('g'));
  // ghost im lặng hơn 5 phút trong hàng chờ, g vẫn thả tim; người ngồi đều tương tác
  for (let i = 0; i < 16; i++) { t20(); }
  function t20() { adv(20); for (const id of ['a', 'b', 'c', 'd', 'e', 'g']) s.touch(U(id)); }
  assert.equal(s.waitPos('ghost'), -1, 'ghost bị bỏ khỏi hàng chờ');
  assert.equal(s.leave(U('c')).status, 'left');
  assert.ok(s.seatOf('g') >= 0);
});

test('đổi số dãy ghế: người ngồi được giữ, thừa thì lên đầu hàng chờ', () => {
  const { s, cfg, setLayout } = make({ rows: 2 }); // 11 ghế
  for (let i = 0; i < 11; i++) s.join(U('u' + i));
  s.join(U('w'));
  cfg.rows = 1;
  s.resize();
  assert.equal(s.seats.length, 5);
  assert.equal(s.count(), 5);
  assert.equal(s.waiting[0].user.uniqueId, 'u5');
  assert.equal(s.waiting.at(-1).user.uniqueId, 'w');
  setLayout('landscape');
  assert.equal(s.seats.length, 14);
  assert.equal(s.count(), 5); // resize không tự kéo người chờ lên
  s.tick();
  assert.equal(s.count(), 12);
});

test('engine: chat "Tham gia" lên ghế, người ngồi chat hiện bong bóng, người bị chặn không vào được', async () => {
  const { Engine } = await import('../src/engine.js');
  const store = { load: (k, d) => d, save: () => {} };
  const e = new Engine(store);
  const fx = [];
  e.on('fx', (d) => fx.push(d));
  e.onChat({ user: U('viewer1'), text: 'Tham gia' });
  assert.equal(e.snapshot().seats.seated, 1);
  e.onChat({ user: U('viewer1'), text: 'hay quá' });
  assert.ok(fx.some((d) => d.type === 'say' && d.text === 'hay quá'));
  e.settings.bannedUsers = ['xau'];
  e.onChat({ user: U('xau'), text: 'tham gia' });
  assert.equal(e.snapshot().seats.seated, 1);
  e.admin('ban', { uniqueId: 'viewer1' });
  assert.equal(e.snapshot().seats.seated, 0);
  e.updateSettings({ seats: { enabled: false } });
  e.onChat({ user: U('viewer2'), text: 'tham gia' });
  assert.equal(e.snapshot().seats.on, false);
  assert.equal(e.snapshot().seats.seated, 0);
});

const ROSE = { name: 'Rose', coins: 1 };

test('Rose: còn ghế thì ngồi, hết ghế thì cướp ghế người im lặng lâu nhất', () => {
  const { s, adv, fx } = make({ rows: 1 });
  assert.equal(s.isStealGift(ROSE), true);
  assert.equal(s.isStealGift({ name: 'Doughnut' }), false);
  for (const id of ['a', 'b', 'c', 'd', 'e']) s.join(U(id));
  adv(5);
  for (const id of ['a', 'c', 'd', 'e']) s.touch(U(id)); // b im lặng lâu nhất
  const seatB = s.seatOf('b');
  const r = s.steal(U('thief'));
  assert.equal(r.status, 'stolen');
  assert.equal(r.victim, 'b');
  assert.equal(s.seatOf('thief'), seatB);
  assert.equal(s.waiting[0].user.uniqueId, 'b', 'người bị cướp lên đầu hàng chờ');
  assert.ok(fx.some((d) => d.action === 'steal' && d.victim.uniqueId === 'b'));
  assert.equal(s.snapshot().seats.find((x) => x.u.uniqueId === 'thief').shield, true);
});

test('Rose: khiên chống cướp và không bị mời ra vì im lặng; hết khiên thì bình thường', () => {
  const { s, adv } = make({ rows: 1, shieldSec: 60 });
  for (const id of ['a', 'b', 'c', 'd']) s.join(U(id));
  s.steal(U('t1')); // còn ghế trống → ngồi + khiên
  assert.equal(s.snapshot().seats.find((x) => x.u.uniqueId === 't1').shield, true);
  adv(2);
  for (const id of ['a', 'b', 'c', 'd']) s.touch(U(id));
  // t1 im lặng nhất nhưng có khiên → người khác bị cướp
  assert.notEqual(s.steal(U('t2')).victim, 't1');
  // ai cũng có khiên → người tặng xếp đầu hàng chờ
  for (const id of ['a', 'b', 'c', 'd', 'e']) if (s.seatOf(id) >= 0) s.steal(U(id));
  const r = s.steal(U('late'));
  assert.equal(r.status, 'waiting');
  assert.equal(s.waiting[0].user.uniqueId, 'late');
  // có người chờ, t1 im 40s nhưng vẫn trong khiên → không bị mời ra
  adv(20); adv(20);
  assert.ok(s.seatOf('t1') >= 0);
  // hết khiên (60s) + im lặng → nhường ghế
  for (let k = 0; k < 4; k++) { adv(10); for (const id of ['a', 'b', 'c', 'd', 't2']) s.touch(U(id)); }
  assert.equal(s.seatOf('t1'), -1);
});

test('Rose khi đang ngồi cộng dồn khiên; tắt luật thì Rose không cướp', () => {
  const { s, cfg } = make({ rows: 1, shieldSec: 60 });
  s.join(U('a'));
  assert.equal(s.steal(U('a')).status, 'shield');
  s.steal(U('a'));
  const st = s.seats[s.seatOf('a')];
  assert.ok(st.shieldUntil - 1_000_000 >= 119_000);
  cfg.stealEnabled = false;
  assert.equal(s.isStealGift(ROSE), false);
});

test('engine: tặng Rose khi hết ghế là cướp ghế, bảng quà có thẻ Cướp ghế', async () => {
  const { Engine } = await import('../src/engine.js');
  const e = new Engine({ load: (k, d) => d, save: () => {} });
  e.updateSettings({ seats: { rows: 1 } });
  for (const id of ['a', 'b', 'c', 'd', 'e']) e.onChat({ user: U(id), text: 'tham gia' });
  e.onGift({ user: U('rich'), gift: { id: '5655', name: 'Rose', coins: 1 }, count: 1, streak: 1 });
  const snap = e.snapshot();
  assert.ok(snap.seats.seats.some((x) => x.u.uniqueId === 'rich' && x.shield));
  assert.equal(snap.seats.waitCount, 1);
  assert.ok(snap.giftActions.some((g) => g.key === 'steal' && g.giftName === 'Rose' && g.coins === 1 && g.image));
});
