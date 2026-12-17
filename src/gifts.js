// Danh sách quà TikTok (tên, giá xu, ảnh). Có sẵn vài quà phổ biến để dùng ngay cả khi chưa tải được danh sách.
import { TikTokLiveConnection } from 'tiktok-live-connector';

const IMG = 'https://p16-webcast.tiktokcdn.com/img/';
export const DEFAULT_GIFTS = [
  { id: '5655', name: 'Rose', coins: 1, combo: true, image: IMG + 'maliva/webcast-va/eba3a9bb85c33e017f3648eaf88d7189~tplv-obj.webp' },
  { id: '5269', name: 'TikTok', coins: 1, combo: true, image: IMG + 'maliva/webcast-va/802a21ae29f9fae5abe3693de9f874bd~tplv-obj.webp' },
  { id: '6064', name: 'GG', coins: 1, combo: true, image: IMG + 'maliva/webcast-va/3f02fa9594bd1495ff4e8aa5ae265eef~tplv-obj.webp' },
  { id: '15232', name: "You're awesome", coins: 1, combo: true, image: IMG + 'alisg/webcast-sg/resource/e9cafce8279220ed26016a71076d6a8a.png~tplv-obj.webp' },
  { id: '5487', name: 'Finger Heart', coins: 5, combo: true, image: IMG + 'maliva/webcast-va/a4c4dc437fd3a6632aba149769491f49.png~tplv-obj.webp' },
  { id: '8825', name: 'Lucky Pig', coins: 10, combo: true, image: IMG + 'maliva/webcast-va/resource/d53125bd5416e6f2f6ab61da02ddd302.png~tplv-obj.webp' },
  { id: '1564231', name: 'Carol Cookie', coins: 10, combo: true, image: IMG + 'alisg/webcast-sg/resource/b5d01768c7ab22acf76135606e56b581.png~tplv-obj.webp' },
  { id: '17465', name: 'little kisses', coins: 20, combo: true, image: IMG + 'alisg/webcast-sg/resource/0a5db92508ee667339289b2f87bc3123.png~tplv-obj.webp' },
  { id: '1564463', name: 'Embrace Destiny', coins: 20, combo: true, image: IMG + 'alisg/webcast-sg/resource/56596e734ba499bd1e45582ec1f30788.png~tplv-obj.webp' },
  { id: '5658', name: 'Perfume', coins: 20, combo: true, image: IMG + 'maliva/webcast-va/20b8f61246c7b6032777bb81bf4ee055~tplv-obj.webp' },
  { id: '5879', name: 'Doughnut', coins: 30, combo: true, image: IMG + 'maliva/webcast-va/4e7ad6bdf0a1d860c538f38026d4e812~tplv-obj.webp' },
  { id: '6427', name: 'Hat and Mustache', coins: 99, combo: false, image: IMG + 'maliva/webcast-va/2f1e4f3f5c728ffbfa35705b480fdc92~tplv-obj.webp' },
  { id: '5659', name: 'Paper Crane', coins: 99, combo: true, image: IMG + 'alisg/webcast-sg/0f158a08f7886189cdabf496e8a07c21~tplv-obj.webp' },
  { id: '6267', name: 'Corgi', coins: 299, combo: true, image: IMG + 'maliva/webcast-va/148eef0884fdb12058d1c6897d1e02b9~tplv-obj.webp' }
];

const firstUrl = (img) => img?.urlList?.[0] || img?.url_list?.[0] || '';

export function normGift(g) {
  if (!g) return null;
  return {
    id: String(g.id ?? ''),
    name: g.name || g.describe || '',
    coins: Number(g.diamondCount ?? g.diamond_count ?? g.coins ?? 0),
    image: g.image && typeof g.image === 'string' ? g.image : (firstUrl(g.image) || firstUrl(g.icon) || ''),
    combo: (g.type ?? g.giftType) === 1 || g.combo === true
  };
}

// Tải danh sách quà hiện trên thanh quà TikTok (không cần đang live)
export async function fetchGiftCatalog() {
  const conn = new TikTokLiveConnection('tiktok', { fetchRoomInfoOnConnect: false });
  const raw = await conn.fetchAvailableGifts('7000000000000000000');
  const arr = Array.isArray(raw) ? raw : (raw?.gifts || []);
  // (khi không có phòng live thật, cờ "hiện trên thanh quà" luôn false nên không lọc theo nó)
  const seen = new Set();
  return arr.map(normGift).filter((g) => {
    if (!g || !g.name || !g.image || seen.has(g.id)) return false;
    seen.add(g.id);
    return true;
  });
}
