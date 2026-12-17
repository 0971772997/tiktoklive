// Cài đặt mặc định. Mọi thay đổi trên trang điều khiển được lưu vào data/settings.json
export const SETTINGS_VERSION = 3;

export const DEFAULT_SETTINGS = {
  settingsVersion: SETTINGS_VERSION,
  port: 3939,

  // ---- Kết nối TikTok ----
  tiktokUsername: '',
  eulerApiKey: '',            // không bắt buộc; có key thì ít bị giới hạn kết nối
  autoReconnect: true,        // mất kết nối / chưa live thì tự thử lại mỗi 30 giây
  autoConnectOnStart: false,  // mở phần mềm là tự kết nối tài khoản đã lưu

  // ---- Lệnh chat (không phân biệt hoa thường) ----
  commands: {
    request: ['!sr', '!oder', '!order', '!yc', '!play', 'oder', 'order'],
    skip: ['!skip', '!next', '!qua'],
    remove: ['!xoa', '!wrong', '!huy'],
    song: ['!bai', '!song', '!nhac'],
    queue: ['!list', '!ds', '!queue', '!vitri']
  },

  // ---- Luật oder ----
  acceptRequests: true,
  requestMode: 'free',        // free | follower | gift
  requestMinCoins: 1,         // chế độ gift: tổng xu đã tặng trong phiên live để được oder
  maxPerUser: 1,              // số bài mỗi người được có cùng lúc (tính cả bài đang phát):
                              // 1 = phải đợi bài của mình phát xong mới oder tiếp
  maxQueue: 40,
  maxDurationMin: 5,          // bài dài hơn số phút này sẽ không nhận
  userCooldownSec: 0,
  blockDuplicates: true,
  recentBlockMin: 30,         // bài vừa phát trong bấy nhiêu phút thì người xem chưa oder lại được (0 = tắt)
  voteSkipNeeded: 5,          // số người gõ !skip để bỏ qua bài
  modsCanSkip: true,          // mod/chủ phòng gõ !skip là skip ngay
  requesterCanSkip: true,     // người oder gõ !skip bài của mình là skip ngay
  bannedUsers: [],
  bannedWords: [],
  searchSuffix: '',           // vd " lyrics" để ưu tiên bản lyric (ít bị chặn nhúng hơn)
  lyricOutputOffset: 0,       // hiệu chỉnh độ trễ âm thanh capture lên LIVE, áp dụng mọi bài

  // ---- Quà tặng -> hành động ----
  // by = "name": đúng quà đó (tên tiếng Anh như TikTok, vd "Rose", "Doughnut") — mỗi quà tặng ra là chạy ngay
  // by = "coins": quà bất kỳ, chạy ngay khi combo đạt đủ số xu
  gifts: {
    priority: { enabled: true, by: 'name', coins: 5, names: ['Finger Heart'], label: 'Đẩy bài lên đầu' },
    skip:     { enabled: true, by: 'name', coins: 30, names: ['Doughnut'], label: 'Skip lập tức' },
    playnow:  { enabled: true, by: 'name', coins: 99, names: ['Hat and Mustache'], label: 'Phát ngay bài oder' }
  },

  // ---- Ghế khán giả (rạp nhạc phía dưới overlay) ----
  // TikTok không báo khi ai rời live → không tương tác (chat/tim/quà/chia sẻ) coi như đã rời
  seats: {
    enabled: true,
    rows: 3,                    // số dãy ghế ở bố cục dọc (1-4): 5, 6, 7, 8 ghế mỗi dãy; bố cục ngang 1 dãy 14 ghế
    joinWords: ['Tham gia', 'thamgia', '!thamgia', '!join', '!ghe'],
    leaveWords: ['Rời ghế', '!roighe', '!leave'],
    idleSec: 30,                // có người đang chờ ghế: không tương tác bấy nhiêu giây thì nhường ghế
    idleSecNoQueue: 300,        // không ai chờ: ngồi yên tối đa bấy nhiêu giây
    bubbles: true,              // hiện lời chat của người đang ngồi thành bong bóng trên đầu nhân vật
    stealEnabled: true,         // tặng quà dưới đây để cướp ghế (đang ngồi thì được khiên chống cướp)
    stealGift: 'Rose',          // tên quà TikTok (tiếng Anh), mặc định Rose 1 xu
    shieldSec: 60               // khiên chống cướp sau khi cướp ghế / tặng thêm quà khi đang ngồi
  },

  // ---- Nhạc dự phòng khi hết bài ----
  useBackup: true,
  interruptBackup: true,      // có người oder thì dừng nhạc dự phòng, phát bài oder luôn
  backupPlaylist: [],

  // ---- Giao diện overlay ----
  overlay: {
    layout: 'portrait',         // portrait (1080x1920) | landscape (1920x1080)
    background: 'aurora',       // transparent (đè lên camera) | aurora (nền động) | green (phông xanh)
    bgEffect: 'aurora',         // kiểu nền động: aurora | galaxy | neon | waves | bokeh | cover
    bgParticles: true,          // nốt nhạc bay phía sau (cả khi nền trong suốt)
    bgIntensity: 0.85,          // độ sáng nền động 0.2 - 1
    accent: '#ff3d7f',
    accent2: '#22d3ee',
    lyricStyle: 'code',         // code | karaoke
    videoMode: 'background',    // background (MV mờ sau lời) | pip (khung nhỏ góc) | off
    showQueue: true,
    showGiftPanel: true,
    showLikeGoal: true,
    showTicker: true,
    showHearts: true,
    showJoins: false,
    showStatus: true,
    showGuide: true,            // khung "Cách oder" ở cuối danh sách chờ
    guideExample: 'Nơi này có anh - Sơn Tùng', // bài ví dụ trong khung hướng dẫn
    tickerText: 'Mn cho mình 1 tim và 1 fl nhé! ❤️  Gõ  !sr tên bài - ca sĩ  để oder nhạc  🎵  Mỗi người 1 bài, phát xong mới oder tiếp  🎁  Tặng quà để đẩy bài / skip / phát ngay',
    openText: 'Gõ !sr tên bài - ca sĩ để oder 🎵',
    closedText: 'Ngưng nhận bài mới, hết list nhạc xuống live',
    likeGoal: 5000,
    fileName: 'tiktok-live.lyrics.html'
  },

  allowLanAdmin: false          // cho phép điều khiển từ máy khác trong mạng LAN
};

// Nâng cấp cài đặt đã lưu từ bản cũ (giữ nguyên các tuỳ chỉnh khác của người dùng)
const OLD_OPEN = 'Gõ !sr + tên bài để oder 🎵';
const OLD_TICKER = 'Mn cho mình 1 tim và 1 fl nhé! ❤️  Gõ  !sr <tên bài>  để oder nhạc  🎵  Tặng quà để đẩy bài / skip / phát ngay';
export function migrateSettings(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const v = Number(s.settingsVersion) || 1;
  if (v < 2) {
    // v2: mỗi người 1 bài ≤ 5 phút; quà thật (theo tên) chạy ngay; bỏ bảng Top tặng quà
    s.maxPerUser = 1;
    s.maxDurationMin = 5;
    for (const k of ['priority', 'skip', 'playnow']) {
      const g = s.gifts?.[k];
      if (!g) continue;
      g.by = 'name';
      if (!Array.isArray(g.names) || !g.names.length) g.names = [...DEFAULT_SETTINGS.gifts[k].names];
    }
    if (s.overlay) {
      delete s.overlay.showLeaderboard;
      if (!s.overlay.openText || s.overlay.openText === OLD_OPEN) s.overlay.openText = DEFAULT_SETTINGS.overlay.openText;
      if (s.overlay.tickerText === OLD_TICKER) s.overlay.tickerText = DEFAULT_SETTINGS.overlay.tickerText;
    }
  }
  if (v < 3) {
    // v3: thêm nền động phía sau — bật nền động thay cho nền trong suốt
    if (s.overlay && (!s.overlay.background || s.overlay.background === 'transparent')) s.overlay.background = 'aurora';
  }
  const migrated = v < SETTINGS_VERSION;
  s.settingsVersion = SETTINGS_VERSION;
  return { settings: s, migrated };
}

export function mergeDeep(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      for (const k of Object.keys(extra)) {
        out[k] = k in base ? mergeDeep(base[k], extra[k]) : extra[k];
      }
    }
    return out;
  }
  return extra === undefined ? base : extra;
}
