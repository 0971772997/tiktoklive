import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import { parseLRC, cleanTitle } from '../src/lyrics.js';
import { parseYouTubeId, parseDuration } from '../src/youtube.js';

// Kho giả: không ghi file
const memStore = () => ({ load: (_n, fb) => fb, save() {}, flush() {}, saveNow() {} });

let e, fx;
const user = (id, extra = {}) => ({ uniqueId: id, nickname: id, avatar: '', isMod: false, isHost: false, isFollower: true, ...extra });

beforeEach(() => {
  e = new Engine(memStore());
  let n = 0;
  e.resolveSong = async (q) => ({ videoId: 'vid' + q.replace(/\W/g, '').slice(0, 8) + (n++ >= 0 ? '' : ''), title: q.toUpperCase() + ' (Official MV)', author: 'Ca sĩ', duration: 200, thumbnail: '', alternates: ['alt1'] });
  fx = [];
  e.on('fx', (f) => fx.push(f));
});

const types = () => fx.map((f) => f.type);

test('mỗi người order được khi bài người khác phát, nhưng bài của mình chưa phát xong thì chưa order tiếp', async () => {
  const first = await e.onChat({ user: user('a'), text: '!sr bai mot' });
  assert.equal(first.ok, true);
  const second = await e.onChat({ user: user('b'), text: '!sr bai hai' });
  assert.equal(second.ok, true);
  const again = await e.onChat({ user: user('b'), text: '!sr bai ba' });
  assert.equal(again.ok, false);
  assert.match(again.reason, /#1|đang phát|phát xong/i);
  e.playerEnded({ uid: e.current.uid });
  assert.equal(e.current.requester.uniqueId, 'b');
  e.playerEnded({ uid: e.current.uid });
  const third = await e.onChat({ user: user('b'), text: '!sr bai ba' });
  assert.equal(third.ok, true);
});

test('oder bài đầu tiên phát ngay, bài sau vào hàng chờ', async () => {
  await e.onChat({ user: user('a'), text: '!sr bai mot' });
  assert.equal(e.current.title, 'BAI MOT (Official MV)');
  assert.equal(e.current.name, 'BAI MOT');
  await e.onChat({ user: user('b'), text: 'oder bai hai' });
  await e.onChat({ user: user('c'), text: '!SR bai ba' });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['b', 'c']);
});

test('không nhận chat thường, không nhận lệnh rỗng', async () => {
  await e.onChat({ user: user('a'), text: 'order gì đó vui ghê' }); // "order" + khoảng trắng -> vẫn tính là oder
  await e.onChat({ user: user('b'), text: 'hello mn' });
  await e.onChat({ user: user('c'), text: '!sr' });
  assert.equal(e.current?.requester.uniqueId, 'a');
  assert.equal(e.queue.length, 0);
  assert.ok(types().includes('reject'));
});

test('giới hạn số bài mỗi người và chặn trùng', async () => {
  e.settings.maxPerUser = 2;
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr mot' });
  await e.onChat({ user: user('a'), text: '!sr hai' });
  const r = await e.onChat({ user: user('a'), text: '!sr ba' });
  assert.equal(r.ok, false);
  const d = await e.onChat({ user: user('b'), text: '!sr mot' });
  assert.equal(d.ok, false);
  assert.match(d.reason, /vị trí #1/);
});

test('quà đẩy bài: bài của người tặng lên đầu (sau các bài ưu tiên khác)', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  for (const id of ['a', 'b', 'c']) await e.onChat({ user: user(id), text: '!sr bai ' + id });
  e.onGift({ user: user('c'), gift: { id: '1', name: 'Finger Heart', coins: 5, image: '' }, count: 1 });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['c', 'a', 'b']);
  e.onGift({ user: user('b'), gift: { id: '1', name: 'Finger Heart', coins: 5, image: '' }, count: 1 });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['c', 'b', 'a']);
  assert.ok(e.queue[0].priority && e.queue[1].priority && !e.queue[2].priority);
});

test('quà skip: bỏ bài đang phát', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr tiep theo' });
  e.onGift({ user: user('g'), gift: { id: '2', name: 'Doughnut', coins: 30, image: '' }, count: 1 });
  assert.equal(e.current.requester.uniqueId, 'a');
  assert.equal(e.history[0].endedReason, 'skipped');
});

test('quà phát ngay: bài của người tặng phát luôn, bài bị chen quay lại đầu hàng', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  await e.onChat({ user: user('b'), text: '!sr bai b' });
  e.onGift({ user: user('b'), gift: { id: '3', name: 'Hat and Mustache', coins: 99, image: '' }, count: 1 });
  assert.equal(e.current.requester.uniqueId, 'b');
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['x', 'a']);
});

test('chưa có bài mà tặng quà -> giữ lượt, oder sau tự dùng', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  e.onGift({ user: user('z'), gift: { id: '1', name: 'Finger Heart', coins: 5, image: '' }, count: 1 });
  assert.equal(e.credits.z.priority, 1);
  await e.onChat({ user: user('z'), text: '!sr bai z' });
  assert.equal(e.queue[0].requester.uniqueId, 'z');
  assert.equal(e.credits.z, undefined);
});

test('quà theo tên: combo x3 = 3 lượt', async () => {
  e.settings.gifts.priority = { enabled: true, by: 'name', names: ['Rose'], coins: 0, label: 'Đẩy bài' };
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  e.onGift({ user: user('r'), gift: { id: '5', name: 'rose', coins: 1, image: '' }, count: 3 });
  assert.equal(e.credits.r.priority, 3);
});

test('quà nhỏ không đủ xu thì chỉ cảm ơn, có cộng bảng xếp hạng', async () => {
  e.onGift({ user: user('q'), gift: { id: '9', name: 'Rose', coins: 1, image: '' }, count: 2 });
  assert.equal(e.stats.gifters.q.coins, 2);
  const g = fx.filter((d) => d.type === 'gift').at(-1);
  assert.equal(g.action, null); // không đổi bài; Rose chỉ dùng để cướp ghế trong rạp
  assert.equal(g.seatSteal, true);
});

test('vote skip đủ phiếu thì bỏ bài; người oder tự skip được', async () => {
  e.settings.voteSkipNeeded = 3;
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  e.onChat({ user: user('v1'), text: '!skip' });
  e.onChat({ user: user('v2'), text: '!skip' });
  e.onChat({ user: user('v2'), text: '!skip' }); // trùng người không tính
  assert.equal(e.current.requester.uniqueId, 'x');
  e.onChat({ user: user('v3'), text: '!skip' });
  assert.equal(e.current.requester.uniqueId, 'a');
  e.onChat({ user: user('a'), text: '!skip' });
  assert.equal(e.current, null);
});

test('mod skip ngay; !xoa xoá bài mình', async () => {
  e.settings.maxPerUser = 2;
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  await e.onChat({ user: user('a'), text: '!sr bai a2' });
  e.onChat({ user: user('a'), text: '!xoa' });
  assert.deepEqual(e.queue.map((s) => s.name), ['BAI A']);
  e.onChat({ user: user('m', { isMod: true }), text: '!skip' });
  assert.equal(e.current.name, 'BAI A');
});

test('chế độ chỉ follower / phải tặng quà', async () => {
  e.settings.requestMode = 'follower';
  const r = await e.onChat({ user: user('nf', { isFollower: false }), text: '!sr abc' });
  assert.equal(r.ok, false);
  e.settings.requestMode = 'gift';
  e.settings.requestMinCoins = 10;
  assert.equal((await e.onChat({ user: user('g1'), text: '!sr abc' })).ok, false);
  e.onGift({ user: user('g1'), gift: { id: '9', name: 'Rose', coins: 1, image: '' }, count: 10 });
  assert.equal((await e.onChat({ user: user('g1'), text: '!sr abc' })).ok, true);
});

test('ngưng nhận bài và chặn người dùng', async () => {
  e.admin('accept', { value: false });
  assert.equal((await e.onChat({ user: user('a'), text: '!sr abc' })).ok, false);
  e.admin('accept', { value: true });
  e.admin('ban', { uniqueId: 'bad' });
  assert.equal((await e.onChat({ user: user('bad'), text: '!sr abc' })).ok, false);
});

test('hết bài thì phát nhạc dự phòng; có người oder thì thay luôn', async () => {
  e.settings.backupPlaylist = [{ videoId: 'bk1', title: 'Backup One', author: 'x', duration: 100 }];
  e.playNext('idle');
  assert.equal(e.current.source, 'backup');
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  assert.equal(e.current.requester.uniqueId, 'a');
});

test('trình phát báo hết bài / lỗi -> chuyển bản dự phòng rồi chuyển bài', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  await e.onChat({ user: user('a'), text: '!sr bai a' });
  const cur = e.current;
  e.playerError({ uid: cur.uid, videoId: cur.videoId, code: 150 });
  assert.equal(e.current.uid, cur.uid);
  e.playerError({ uid: cur.uid, videoId: 'alt1', code: 150 });
  assert.equal(e.current.uid, cur.uid);
});

test('admin: di chuyển, đẩy lên đầu, xoá', async () => {
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  for (const id of ['a', 'b', 'c']) await e.onChat({ user: user(id), text: '!sr bai ' + id });
  const c = e.queue[2];
  e.admin('move', { uid: c.uid, to: 0 });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['c', 'a', 'b']);
  e.admin('top', { uid: e.queue[2].uid });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['b', 'c', 'a']);
  e.admin('remove', { uid: e.queue[0].uid });
  assert.equal(e.queue.length, 2);
});

test('mục tiêu tim bắn hiệu ứng khi đạt', () => {
  e.settings.overlay.likeGoal = 100;
  e.likeGoalHit = 0;
  e.onLike({ user: user('l'), count: 60, total: 0 });
  e.onLike({ user: user('l'), count: 60, total: 0 });
  assert.ok(types().includes('goal'));
});

test('tiện ích: LRC, tên bài, link YouTube', () => {
  const l = parseLRC('[00:12.50]Dòng một\n[00:15.00][01:00.00]Lặp\n[00:20.1]');
  assert.deepEqual(l.map((x) => x.t), [12.5, 15, 20.1, 60]);
  assert.equal(cleanTitle('NƠI NÀY CÓ ANH | OFFICIAL MUSIC VIDEO | SƠN TÙNG M-TP'), 'NƠI NÀY CÓ ANH');
  assert.equal(cleanTitle('SIVAN - chấm xám ft. Bảo Hân Helia (Official Music Video)'), 'SIVAN - chấm xám');
  assert.equal(parseYouTubeId('https://youtu.be/XFkzRNyygfk?si=1'), 'XFkzRNyygfk');
  assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=XFkzRNyygfk&t=3'), 'XFkzRNyygfk');
  assert.equal(parseYouTubeId('creep radiohead'), null);
  assert.equal(parseDuration('1:02:03'), 3723);
});

test('không tìm thấy lời vẫn giữ bài và đánh dấu chưa có lời', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([], { status: 200 });
  try {
    const engine = new Engine(memStore());
    const song = await engine.resolveSong('bai xot nhat');
    assert.equal(song.title, 'bai xot nhat');
    assert.equal(song.duration > 0, true);
    assert.equal(song.lyrics.synced, null);
    assert.equal(song.lyrics.plain, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('tìm tên bài lấy lời và âm thanh YouTube, không gọi metadata hoặc phụ đề', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return Response.json([{
      id: 123,
      trackName: 'Creep',
      artistName: 'Radiohead',
      duration: 236,
      instrumental: false,
      syncedLyrics: '[00:12.50]When you were here before\n[00:15.00]Couldn’t look you in the eye',
      plainLyrics: null
    }], { status: 200 });
  };

  try {
    const engine = new Engine(memStore());
    const song = await engine.resolveSong('creep radiohead');
    assert.equal(song.videoId.startsWith('lrclib:'), true);
    assert.equal(song.title, 'Creep');
    assert.equal(song.author, 'Radiohead');
    assert.ok(calls.some((url) => /lrclib\.net\/api\/search/.test(url)));
    assert.ok(calls.some((url) => /youtube\.com\/results/.test(url)));
    assert.ok(song.lyrics?.synced);

    await assert.rejects(engine.resolveSong('https://youtu.be/XFkzRNyygfk'), /không nhận link YouTube/i);
    assert.ok(calls.length >= 2);

    const added = await engine.adminAdd({ song });
    assert.equal(added.ok, true);
    assert.equal(engine.current.videoId, song.videoId);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(calls.every((url) => url.includes('lrclib.net') || url.includes('youtube.com')));
    assert.equal('lyrics' in engine.snapshot(), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------- luật mới
test('oder lại bài cũ sau khi bài phát xong', async () => {
  assert.equal(e.settings.recentBlockMin, 0);
  await e.onChat({ user: user('a'), text: '!sr bai mot' });
  const firstUid = e.current.uid;
  e.playerEnded({ uid: firstUid });
  assert.equal(e.current, null);
  const again = await e.onChat({ user: user('a'), text: '!sr bai mot' });
  assert.equal(again.ok, true);
});

test('mỗi người 1 bài: bài đang phát hoặc đang chờ thì chưa được oder tiếp', async () => {
  assert.equal(e.settings.maxPerUser, 1);
  assert.equal(e.settings.maxDurationMin, 5);
  await e.onChat({ user: user('a'), text: '!sr bai a' });           // phát luôn
  let r = await e.onChat({ user: user('a'), text: '!sr bai a2' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /đang phát/);
  await e.onChat({ user: user('b'), text: '!sr bai b' });           // b vào hàng chờ
  r = await e.onChat({ user: user('b'), text: '!sr bai b2' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /#1/);
  // mod cũng chỉ 1 bài; chủ phòng (trang điều khiển) không giới hạn
  await e.onChat({ user: user('m', { isMod: true }), text: '!sr bai m' });
  r = await e.onChat({ user: user('m', { isMod: true }), text: '!sr bai m2' });
  assert.equal(r.ok, false);
  assert.equal((await e.adminAdd({ query: 'bai host 1' })).ok, true);
  assert.equal((await e.adminAdd({ query: 'bai host 2' })).ok, true);
  // bài của a xong -> chuyển sang bài b -> a oder tiếp được
  e.playerEnded({ uid: e.current.uid });
  assert.equal(e.current.requester.uniqueId, 'b');
  r = await e.onChat({ user: user('a'), text: '!sr bai a2' });
  assert.equal(r.ok, true);
  // !xoa bài đang chờ thì oder lại được
  e.onChat({ user: user('a'), text: '!xoa' });
  r = await e.onChat({ user: user('a'), text: '!sr bai a3' });
  assert.equal(r.ok, true);
});

test('quà combo: mỗi quà chạy ngay, không đợi hết combo', () => {
  return (async () => {
    await e.onChat({ user: user('x'), text: '!sr dang phat' });
    for (const id of ['a', 'g', 'c']) await e.onChat({ user: user(id), text: '!sr bai ' + id });
    const heart = { id: '5487', name: 'Finger Heart', coins: 5, image: '' };
    e.onGift({ user: user('c'), gift: heart, count: 1, streak: 1 });   // quà 1: đẩy bài c lên đầu ngay
    assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['c', 'a', 'g']);
    e.onGift({ user: user('c'), gift: heart, count: 1, streak: 2 });   // quà 2: giữ lượt
    assert.equal(e.credits.c.priority, 1);
    const donut = { id: '5879', name: 'Doughnut', coins: 30, image: '' };
    e.onGift({ user: user('a'), gift: donut, count: 1, streak: 1 });   // skip x -> c phát
    assert.equal(e.current.requester.uniqueId, 'c');
    e.onGift({ user: user('a'), gift: donut, count: 1, streak: 2 });   // skip c -> a phát (bài của người tặng)
    assert.equal(e.current.requester.uniqueId, 'a');
    e.onGift({ user: user('a'), gift: donut, count: 1, streak: 3 });   // không tự skip bài mình trong combo
    assert.equal(e.current.requester.uniqueId, 'a');
    // quà đầu tiên (không phải combo nối tiếp) thì skip được cả bài của mình
    e.onGift({ user: user('a'), gift: donut, count: 1, streak: 1 });
    assert.equal(e.current.requester.uniqueId, 'g');
  })();
});

test('theo số xu: combo vừa đủ ngưỡng là chạy ngay, chỉ 1 lần', async () => {
  e.settings.gifts.priority.by = 'coins';
  e.settings.gifts.priority.coins = 5;
  e.settings.gifts.skip.enabled = false;
  e.settings.gifts.playnow.enabled = false;
  await e.onChat({ user: user('x'), text: '!sr dang phat' });
  for (const id of ['a', 'r']) await e.onChat({ user: user(id), text: '!sr bai ' + id });
  const rose = { id: '5655', name: 'Rose', coins: 1, image: '' };
  for (let i = 1; i <= 4; i++) e.onGift({ user: user('r'), gift: rose, count: 1, streak: i });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['a', 'r']);
  e.onGift({ user: user('r'), gift: rose, count: 1, streak: 5 });
  assert.deepEqual(e.queue.map((s) => s.requester.uniqueId), ['r', 'a']);
  e.onGift({ user: user('r'), gift: rose, count: 1, streak: 6 });
  assert.equal(fx.filter((f) => f.type === 'gift' && f.action === 'priority').length, 1);
});

test('bảng quà dùng quà thật (ảnh + giá) và nâng cấp cài đặt cũ', async () => {
  const acts = e.giftActions();
  assert.deepEqual(acts.map((a) => [a.key, a.giftName, a.coins]), [['priority', 'Finger Heart', 5], ['skip', 'Doughnut', 30], ['playnow', 'Hat and Mustache', 99], ['steal', 'Rose', 1]]);
  assert.ok(acts.slice(0, 2).every((a) => a.image.startsWith('https://')));
  const { migrateSettings } = await import('../src/defaults.js');
  const { settings, migrated } = migrateSettings({ maxPerUser: 2, maxDurationMin: 10, gifts: { skip: { by: 'coins', names: [] } }, overlay: { showLeaderboard: true, openText: 'Gõ !sr + tên bài để oder 🎵' }, backupPlaylist: [{ videoId: 'k' }] });
  assert.equal(migrated, true);
  assert.equal(settings.maxPerUser, 1);
  assert.equal(settings.maxDurationMin, 5);
  assert.equal(settings.gifts.skip.by, 'name');
  assert.deepEqual(settings.gifts.skip.names, ['Doughnut']);
  assert.equal(settings.overlay.showLeaderboard, undefined);
  assert.match(settings.overlay.openText, /ca sĩ/);
  assert.equal(settings.backupPlaylist.length, 1);
  assert.equal(migrateSettings(settings).migrated, false);
});

test('tên ca sĩ gọn: nhiều tên thì giữ tên có trong tiêu đề video', () => {
  assert.equal(e.tidyArtist('Don Raemo; Double X; Nguyễn Trọng Tài', 'HONGKONG1 (Official) - Nguyễn Trọng Tài x San Ji x Double X PLAN B'), 'Double X, Nguyễn Trọng Tài');
  assert.equal(e.tidyArtist('Sơn Tùng M-TP', 'Nơi này có anh'), 'Sơn Tùng M-TP');
  assert.equal(e.tidyArtist('A; B; C', 'không khớp'), 'A, B');
});

test('nâng cấp v3: nền trong suốt -> nền động', async () => {
  const { migrateSettings, SETTINGS_VERSION } = await import('../src/defaults.js');
  assert.equal(SETTINGS_VERSION, 3);
  const a = migrateSettings({ settingsVersion: 2, maxPerUser: 3, overlay: { background: 'transparent' } });
  assert.equal(a.migrated, true);
  assert.equal(a.settings.overlay.background, 'aurora');
  assert.equal(a.settings.maxPerUser, 3); // luật đã chỉnh ở v2 giữ nguyên
  const b = migrateSettings({ settingsVersion: 2, overlay: { background: 'green' } });
  assert.equal(b.settings.overlay.background, 'green');
  assert.equal(e.settings.overlay.bgEffect, 'aurora');
  e.updateSettings({ overlay: { bgIntensity: 5 } });
  assert.equal(e.settings.overlay.bgIntensity, 1);
});

test('độ trễ lời được gửi sang overlay', () => {
  e.settings.lyricOffsetSec = 1.5;
  assert.equal(e.snapshot().lyricOffsetSec, 1.5);
  e.settings.lyricOffsetSec = -10;
  assert.equal(e.snapshot().lyricOffsetSec, -10);
});

test('nudge lời được lưu riêng cho bài đang phát', async () => {
  await e.onChat({ user: user('a'), text: '!sr bai mot' });
  e.admin('lyricNudge', { value: 0.25 });
  e.admin('lyricNudge', { value: 0.25 });
  assert.equal(e.snapshot().lyricOffsetSec, 0.5);
  e.admin('lyricOffsetReset');
  assert.equal(e.snapshot().lyricOffsetSec, 0);
});

test('bài vừa phát xong có thể được oder lại ngay', async () => {
  const { Engine } = await import('../src/engine.js');
  const e2 = new Engine({ load: (k, d) => d, save: () => {} });
  const fx2 = [];
  e2.on('fx', (d) => fx2.push(d));
  const found = { videoId: 'vid1', title: 'Bài cũ', duration: 200 };
  e2.resolveSong = async () => found;
  const ownerRequest = await e2.request(user('p1'), 'bài cũ', 'chat');
  assert.equal(ownerRequest.ok, true);
  assert.equal(e2.current?.videoId, 'vid1');

  e2.playerEnded({ uid: e2.current.uid });
  assert.equal(e2.current, null);

  const ownerRepeat = await e2.request(user('p1'), 'bài cũ', 'chat');
  assert.equal(ownerRepeat.ok, true);
  e2.playerEnded({ uid: e2.current.uid });

  const otherRepeat = await e2.request(user('p2'), 'bài cũ', 'chat');
  assert.equal(otherRepeat.ok, true);
});
