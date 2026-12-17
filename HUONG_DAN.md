# 🎵 TikTok LIVE Music — Hướng dẫn sử dụng

Hệ thống phát nhạc theo yêu cầu cho TikTok LIVE:

- Người xem **gõ chat** để oder bài → tự tìm trên YouTube, xếp vào hàng chờ, phát lần lượt.
- **Tặng quà** để **đẩy bài lên đầu**, **skip bài đang phát** hoặc **phát ngay bài mình oder**.
- Overlay có hiệu ứng: lời bài hát chạy theo nhạc (kiểu code `<p class="verse">` hoặc karaoke), video MV mờ phía sau lời, đĩa than xoay, equalizer, hàng chờ có animation (tên bài + ca sĩ), bảng quà thật (ảnh + giá), mục tiêu tim, tim bay, pháo giấy, rung màn hình khi skip, lóe sáng khi phát ngay…
- Trang điều khiển cho chủ phòng: kết nối TikTok, tạm dừng/skip/âm lượng, kéo thả hàng chờ, chặn người, chỉnh quà và luật, đổi giao diện, nhạc dự phòng, thống kê, và **giả lập người xem** để thử khi chưa live.

Thư mục cài đặt: `D:\TikTokLiveMusic`

---

## 1. Mở phần mềm

1. Vào `D:\TikTokLiveMusic`, bấm đúp **`KhoiDong.bat`**.
2. Một cửa sổ đen hiện ra (đó là máy chủ, **đừng tắt** khi đang live) và trình duyệt tự mở trang điều khiển `http://localhost:3939`.
3. Lần đầu Windows có thể hỏi tường lửa cho Node.js → chọn **Allow / Cho phép** (cần nếu muốn mở overlay trên điện thoại cùng wifi).

> Máy cần có Node.js (máy bạn đang có bản 24). Máy khác chưa có thì cài bản LTS ở https://nodejs.org rồi chạy lại `KhoiDong.bat` — lần đầu nó tự cài thư viện.

Tắt phần mềm: đóng cửa sổ đen. Hàng chờ, cài đặt, thống kê được lưu trong `data\` và còn nguyên khi mở lại.

Nếu có `DATABASE_URL` trong tệp `.env` ở thư mục dự án, hàng chờ, cài đặt, thống kê, danh sách quà và căn chỉnh lời sẽ được lưu trên Neon Postgres. Khi chạy lần đầu, dữ liệu JSON hiện có trong `data\` được chép lên database nếu khóa tương ứng chưa có. Tệp `data\` được giữ lại làm bản sao cục bộ; dữ liệu mới sẽ ghi vào database.

---

## 2. Thử trước khi live (không cần lên live)

1. Ở trang điều khiển bấm **↗ Mở overlay** (góc trái dưới). Tab overlay này sẽ là nơi **phát nhạc**.
   Nếu trình duyệt hiện nút **“🔊 Bấm vào đây để bật nhạc”** thì bấm một lần (trình duyệt chặn tự phát tiếng; trong OBS / LIVE Studio không bị).
2. Quay lại trang điều khiển → khung **🧪 Giả lập người xem**:
   - đổi tên người xem, bấm `!sr Nơi này có anh` → bài được tìm và phát (gõ thêm lần nữa cùng tên người xem sẽ bị chặn vì mỗi người 1 bài);
   - bấm các quà `🫰 Finger Heart 5`, `🍩 Doughnut 30`, `🎩 Hat 99` để xem hiệu ứng đẩy bài / skip / phát ngay;
   - `❤️ Thả 15 tim`, `💖 Follow`, `🔁 Share` để xem tim bay và thông báo.

---

## 3. Lệnh chat cho người xem

| Người xem gõ | Tác dụng |
|---|---|
| `!sr tên bài - ca sĩ` hoặc `oder tên bài - ca sĩ` (cũng nhận `!oder`, `!order`, `!yc`, `!play`, `order`) | Oder bài. Ghi thêm ca sĩ để tìm đúng bài hơn (vd `!sr Nơi này có anh - Sơn Tùng`). Có thể dán link YouTube thay cho tên bài. Overlay hiện **tên bài + ca sĩ** ở thông báo oder, hàng chờ và khung đang phát. |
| `!skip` | Bầu skip (mặc định 5 người). Người oder bài đó gõ là skip ngay; mod/chủ phòng gõ là skip ngay. |
| `!xoa` | Huỷ bài mình vừa oder. |
| `!list` | Xem bài mình đang ở vị trí mấy. |
| `!bai` | Hỏi bài đang phát. |

**Luật oder mặc định:** mỗi người chỉ có **1 bài** cùng lúc, bài dài **tối đa 5 phút**. Bài của mình đang chờ hoặc đang phát thì chưa oder thêm được — phát xong (chuyển sang bài người khác) mới oder tiếp. Gõ `!xoa` huỷ bài đang chờ thì oder lại được. Áp dụng cho cả mod; chủ phòng thêm bài từ trang điều khiển thì không giới hạn. Nếu bản chuẩn của bài dài hơn 5 phút thì bị từ chối (không lấy bản remix/live/cắt ngắn thay vào). **Bài vừa phát:** bài người xem oder đã phát xong trong **30 phút** gần đây thì chưa oder lại được. Overlay báo “… vừa phát xong — N phút nữa mới oder lại được”. Nhạc dự phòng và bài chủ phòng thêm từ trang điều khiển không bị tính. Đổi số phút (0 = tắt) ở cùng chỗ với luật bài trùng.

Đổi 2 con số này ở tab **🎁 Quà & luật oder → Luật oder**.

**Khung “Cách oder” trên màn hình live:** cuối khung *Danh sách chờ* luôn có ô hướng dẫn `📝 Gõ !sr tên bài - ca sĩ`, bên dưới là các mẹo chạy luân phiên: ví dụ oder, luật 1 bài ≤ 5 phút, `!xoa` / `!list` / `!skip`, quà nào làm gì (kèm ảnh quà). Khi tắt nhận bài, khung đổi thành “⛔ Tạm ngưng oder”. Đổi bài ví dụ hoặc tắt khung ở tab **🎨 Giao diện overlay**. Danh sách chờ hiện 3 bài vừa khung, số bài còn lại ghi ở ô đếm (vd “5 bài · +2 nữa”).

Bot không trả lời được vào khung chat TikTok (thư viện chỉ đọc chat), nên mọi phản hồi (đã thêm bài #3, bài quá dài, đã đủ phiếu skip…) hiện thành **thông báo trên overlay** — người xem nhìn thấy trên màn hình live.

Đổi lệnh ở tab **🎁 Quà & luật oder → Lệnh chat**.

---

## 4. Tặng quà → hành động

Dùng **quà thật của TikTok**: overlay hiện bảng quà có ảnh, tên, giá xu và hành động. Người xem tặng đúng quà đó là hành động chạy **ngay lập tức** (không đợi hết combo). Mặc định:

| Quà | Giá | Hành động |
|---|---|---|
| Finger Heart | 5 xu | 🚀 **Đẩy bài lên đầu** — bài của người tặng nhảy lên đầu hàng chờ (sau các bài ưu tiên trước đó) |
| Doughnut | 30 xu | ⏭️ **Skip lập tức** — bỏ bài đang phát |
| Hat and Mustache | 99 xu | ⚡ **Phát ngay bài oder** — bài của người tặng phát luôn; bài bị chen quay lại đầu hàng chờ |

- **Đổi quà**: tab **🎁 Quà & luật oder** → bấm **🎁 Đổi quà** → chọn bằng ảnh trong danh sách ~800 quà (gõ tên hoặc số xu để tìm). Giữ **Ctrl** khi bấm để dùng thêm quà thứ 2 cho cùng hành động. Danh sách quà (ảnh + giá) được tải tự động từ TikTok mỗi lần mở phần mềm.
- **Combo**: mỗi quà trong combo = 1 lượt và chạy ngay khi quà tới. Quà đầu hiện thông báo lớn + pháo giấy, các quà sau cộng dồn ×2, ×3… Riêng skip: từ quà thứ 2 trong combo sẽ không skip bài của chính người tặng.
- Người tặng **chưa có bài** trong hàng chờ → được **giữ lượt**; lần oder tiếp theo tự dùng (đẩy lên đầu / phát ngay).
- Muốn tính theo **số xu** (quà bất kỳ): đổi “Cách tính” sang “Theo số xu” — hành động chạy ngay lúc combo vừa đủ số xu.

Luật oder khác: chỉ người follow / phải tặng quà mới được oder, số bài tối đa mỗi người, độ dài tối đa, thời gian chờ giữa 2 lần oder, chặn bài trùng, từ khoá cấm, chặn người dùng.

---

## 4b. Rạp nhạc — ghế khán giả

Phần dưới overlay là một **rạp chiếu** với các dãy ghế nhung đỏ. Người xem gõ **`Tham gia`** (có dấu hay không dấu, hoa hay thường đều được) để có **nhân vật 3D ngồi ghế**. Mặt nhân vật là **ảnh đại diện TikTok** của họ, và bảng tên hiện trên đầu.

| Người xem làm | Trên rạp |
|---|---|
| Gõ `Tham gia` | Nhân vật rơi xuống ghế trống kèm pháo giấy (dãy đầu, ghế giữa được xếp trước). Hết ghế thì vào **hàng chờ**, overlay báo số thứ tự. |
| Gõ lại `Tham gia` khi đã có ghế | Nhân vật vẫy tay “👋 Mình đây nè!” |
| Chat bất kỳ khi đang ngồi | Lời chat hiện thành **bong bóng** trên đầu nhân vật |
| Thả tim | Tim bay lên từ đầu nhân vật |
| Tặng quà | Nhân vật nhảy lên giơ tay, bảng tên có **👑** suốt phiên live |
| Gõ `Rời ghế` | Nhường ghế cho người chờ |
| **Tặng 1 bông Rose (1 xu)** khi chưa có ghế | Còn ghế trống thì ngồi luôn. **Hết ghế thì cướp ghế**: người im lặng lâu nhất (không có khiên) bị hất văng ra **đầu hàng chờ**, người tặng ngồi vào kèm hoa hồng và được 🛡️ **khiên 60 giây** (không bị cướp lại, không bị mời ra vì im lặng). |
| **Tặng Rose khi đang ngồi** | Cộng thêm 60 giây khiên chống cướp cho ghế của mình |

**Rời live:** TikTok **không báo** khi một người thoát khỏi live. Vì vậy phần mềm coi **không tương tác** (chat, thả tim, tặng quà, chia sẻ, follow, vào lại phòng) là đã rời:
- **Có người đang chờ ghế:** ai im lặng **30 giây** sẽ nhường ghế cho người chờ đầu tiên. Người ít tương tác nhất bị mời ra trước, và chỉ mời ra đúng số ghế cần.
- **Không ai chờ:** được ngồi yên tối đa **5 phút** để rạp không bị trống.
- **10 giây trước khi bị mời ra**, nhân vật gục đầu ngủ gật kèm dòng **“💤 Thả tim để giữ ghế”**. Chỉ cần thả tim hoặc chat là giữ được ghế.
- Người trong hàng chờ mà im lặng quá 5 phút sẽ bị bỏ qua khi tới lượt.

Nếu ghế nào cũng đang có khiên thì người tặng Rose được xếp **đầu hàng chờ**. Khi hết ghế, dòng trên rạp nhắc “🌹 Tặng Rose để cướp ghế”, và bảng quà trên overlay có thêm thẻ **Rose · Cướp ghế**. Đổi quà cướp ghế, số giây khiên hoặc tắt luật này ở khung 💺 Rạp nhạc.

**Trang điều khiển → khung 💺 Rạp nhạc:** bật/tắt rạp, xem ai đang ngồi (người sắp bị mời ra có viền đỏ), bấm ✕ để mời một người ra, **Mời hết ra**, chọn số dãy ghế (dọc: 1–4 dãy = 5 / 11 / 18 / 26 ghế; ngang: 1 dãy 14 ghế), đổi 2 mốc thời gian, đổi lệnh vào/rời ghế, bật/tắt bong bóng chat. Khung giả lập có nút **💺 Tham gia** và **💺 +5 khách vào ghế** để thử khi chưa live.

Khi bật rạp, phần trên overlay (bảng quà, dòng chữ lớn, khung lời bài hát) được thu gọn một chút để rạp có chỗ. Ghế chỉ giữ trong lúc phần mềm chạy: khởi động lại thì rạp trống.

> Trên điện thoại người xem, bình luận và nút quà của TikTok hiện đè lên phần dưới màn hình, nên dãy ghế đầu có thể bị che một phần. Dãy ghế đã được đặt cách đáy một khoảng để bớt bị che.

---

## 5. Đưa overlay lên TikTok LIVE

Overlay: `http://localhost:3939/overlay` — kích thước **1080×1920** (dọc) hoặc **1920×1080** (ngang).

| Thêm vào link | Tác dụng |
|---|---|
| `?layout=landscape` / `?layout=portrait` | Ép bố cục ngang / dọc |
| `?bg=aurora` | Nền động (mặc định) |
| `?fx=galaxy` | Ép kiểu nền động: `aurora`, `galaxy`, `neon`, `waves`, `bokeh`, `cover` |
| `?bg=transparent` | Nền trong suốt — đè overlay lên camera |
| `?bg=green` | Phông xanh để tách nền (chroma key) |
| `?mute=1` | Chỉ hiển thị, không phát tiếng |

Có thể ghép nhiều tham số: `http://localhost:3939/overlay?layout=landscape&fx=neon`

### Nền động phía sau

Mặc định overlay có **nền động** phía sau. Đổi kiểu ở trang điều khiển → **Giao diện overlay → Kiểu nền động**:

| Kiểu | Trông như thế nào |
|---|---|
| 🌌 Aurora | Đốm màu lớn trôi chậm, tia sáng xoay, bụi sáng bay lên |
| ✨ Thiên hà | Bay xuyên qua các vì sao, tinh vân đổi màu, thỉnh thoảng có sao băng |
| 🌇 Neon synthwave | Mặt trời sọc kiểu thập niên 80 + lưới sàn neon chạy về phía trước |
| 🌊 Sóng nhạc | Sóng màu uốn lượn trên và dưới, cột phổ nhạc nhảy ở đáy |
| 🔮 Đèn bokeh | Đốm đèn mờ to nhỏ trôi lên như đèn phố ban đêm |
| 💿 Ảnh bài hát | Ảnh bìa bài đang phát phóng to, làm mờ, tia sáng xoay phía sau |

- Nền **nhún theo nhịp** khi đang phát nhạc (nhanh/chậm khác nhau theo từng bài) và **dịu lại** khi dừng hoặc chưa có bài.
- Mỗi khi đổi bài: tông màu nền lệch nhẹ theo bài mới, có **vòng sóng toả ra** và một chùm nốt nhạc bay lên.
- Màu nền đi theo **Màu chính / Màu phụ** bạn chọn.
- **Độ sáng nền động**: kéo thấp nếu thấy nền làm chữ khó đọc.
- **Nốt nhạc bay phía sau**: ♪ ♫ bay lên nhẹ nhàng; vẫn chạy khi chọn nền trong suốt (đè lên camera). Tắt nếu muốn hình camera sạch.
- Nền vẽ 30 khung hình/giây, mỗi khung tốn khoảng 1 ms nên OBS / LIVE Studio không bị nặng máy.

> Nhịp nhún là **mô phỏng** — trình phát YouTube không cho đọc âm thanh nên nền không bắt đúng từng tiếng trống.

> **Chỉ một overlay phát tiếng.** Overlay trong **OBS luôn được ưu tiên**. Nếu không có OBS thì overlay mở trước sẽ phát. Overlay bị trình duyệt chặn tự phát tiếng sẽ tự nhường cho overlay khác. Các overlay còn lại (xem trước trong trang điều khiển, điện thoại…) chỉ hiển thị để không bị phát trùng. Dưới mục **🎧 Đang phát** của trang điều khiển có dòng cho biết nhạc đang phát ở đâu (“trong OBS / LIVE Studio” hay “trong tab overlay của trình duyệt”). Nếu chưa mở overlay nào, trang báo “⚠️ Chưa có overlay nào phát nhạc”.

### Cách A — TikTok LIVE Studio + OBS Virtual Camera (khuyên dùng, không cần stream key)

TikTok LIVE Studio có nguồn “Link/Liên kết” nhưng hay lỗi (khung 0×0, mất khi PK), nên ổn định nhất là làm cảnh trong OBS rồi đưa sang LIVE Studio bằng camera ảo:

1. Cài **OBS Studio** (obsproject.com) và **TikTok LIVE Studio** (tiktok.com/studio).
2. OBS → **Settings → Video**: Base và Output **1080×1920** (live dọc).
3. Tạo cảnh: thêm **Video Capture Device** (webcam) nếu có, rồi **+ → Browser**:
   - ô **URL** dán đúng `http://localhost:3939/overlay` (không ghi kích thước vào ô này), ô **Width** = **1080**, ô **Height** = **1920**;
   - **bật** “Control audio via OBS” để âm thanh nhạc vào mixer OBS, không phát vòng qua loa máy;
   - đặt nguồn Browser **trên** webcam.
4. OBS → **Start Virtual Camera**.
5. TikTok LIVE Studio → thêm nguồn **Camera** → chọn **OBS Virtual Camera**, kéo full khung.
6. Đưa âm thanh OBS vào LIVE Studio bằng một thiết bị âm thanh ảo (ví dụ VB-CABLE): trong OBS đặt thiết bị monitor là **CABLE Input**, rồi ở **Advanced Audio Properties** của Browser chọn **Monitor and Output**. Trong LIVE Studio chọn **CABLE Output** làm nguồn âm thanh và bật mic riêng nếu cần. Tai nghe giúp tránh mic thu lại tiếng loa. Không để Desktop Audio và CABLE cùng thu một bản nhạc, nếu không sẽ nghe tiếng vọng.
7. Bấm **Phát LIVE** trong LIVE Studio, rồi kết nối bot theo **mục 6** bên dưới.

**Zalo báo tin nhắn nhưng nhạc vẫn phải sạch trên LIVE:** chỉ đưa tiếng Browser của overlay vào OBS/VB-CABLE. Tắt **Desktop Audio** trong OBS và không chọn tiếng hệ thống/desktop làm nguồn nhạc trong LIVE Studio. Nếu dùng VB-CABLE, để Browser ở **Monitor and Output**, chọn **CABLE Input** làm thiết bị monitor trong OBS, rồi chọn **CABLE Output** trong LIVE Studio. Zalo có thể phát ra tai nghe/loa riêng trên máy nhưng không bị trộn vào nguồn nhạc live; thông báo Zalo sẽ không phát lên live. Nếu muốn người xem cũng nghe tiếng báo Zalo, hãy thêm nó thành một nguồn âm thanh riêng và chỉnh âm lượng riêng.

### Cách B — TikTok LIVE Studio dùng trực tiếp (nhanh, có thể lỗi tuỳ phiên bản)

- Thêm nguồn **Link / Liên kết** với URL `http://localhost:3939/overlay`, kích thước 1080×1920. Nếu khung trống/0×0, xoá đi thêm lại hoặc dùng Cách A.
- Hoặc: chạy **`MoOverlayCuaSoRieng.bat`** (mở overlay trong cửa sổ Edge riêng, tự phát tiếng, nền động) → trong LIVE Studio thêm **Window capture / Chụp cửa sổ** chọn cửa sổ đó, và bật âm thanh máy tính. (`MoOverlayCuaSoRieng.bat ngang` để mở bố cục ngang.)

### Cách C — OBS phát thẳng lên TikTok (cần stream key)

Chỉ dùng được nếu tài khoản có quyền lấy **Server URL + Stream key** (TikTok không cấp cho mọi tài khoản; thường cần đủ tuổi 18+ và điều kiện LIVE của TikTok).

1. Trên máy tính vào **LIVE Center / LIVE Producer** của TikTok, tạo phiên live → copy **Server URL** và **Stream key** (mỗi phiên có thể là key mới).
2. OBS → **Settings → Stream** → Service **Custom**, dán Server và Stream Key.
3. Nguồn Browser như Cách A và **tick** “Control audio via OBS”. Nhạc vào mixer OBS cùng cảnh hình, không cần thu lại loa máy.
4. **Start Streaming** trong OBS, rồi bấm Go LIVE trên trang TikTok.

### Cách D — Chỉ có điện thoại

Overlay mở được trên điện thoại cùng wifi với máy tính (máy tính vẫn phải chạy `KhoiDong.bat`):

1. Tab **🎨 Giao diện overlay** có link dạng `http://192.168.x.x:3939/overlay?...` → mở trên điện thoại.
   Muốn **điện thoại phát nhạc** thì bỏ `mute=1` khỏi link và **không** mở overlay nào khác trên máy tính trước đó.
2. Live bằng chế độ **chia sẻ màn hình / Live game (Mobile gaming)** của TikTok để phát màn hình overlay. Tuỳ máy và phiên bản TikTok, chế độ này có thể không thu được tiếng của trình duyệt — nên ưu tiên Cách A nếu có máy tính.

---

## 6. Kết nối bot với phòng live

1. **Lên live trước** (bot chỉ kết nối được khi tài khoản đang live).
2. Trang điều khiển → **📡 Kết nối TikTok LIVE** → nhập tên tài khoản (vd `@lion`) → **Kết nối**.
3. Thấy **“Đã kết nối ✓”** kèm số người xem là xong. Từ giờ chat/quà/tim/follow trong phòng sẽ điều khiển nhạc.

- “Đang chờ… chưa phát live”: bật live rồi đợi, bot tự thử lại mỗi 30 giây.
- “Euler Stream đang giới hạn lượt kết nối”: thư viện đọc chat TikTok dùng máy chủ ký miễn phí của Euler Stream, có giới hạn số lần kết nối. Đợi vài phút, hoặc tạo API key miễn phí/trả phí ở eulerstream.com rồi dán vào **Nâng cao → Euler Stream API key**.
- Tick **Nâng cao → Mở phần mềm là tự kết nối** nếu muốn khỏi bấm mỗi lần.

---

## 7. Trong lúc live

- **Tạm dừng / Skip / Âm lượng**: khung 🎧 Đang phát. Bấm vào thanh tiến trình để tua.
- **Nhận bài oder mới**: tắt khi muốn ngưng nhận (overlay hiện “Ngưng nhận bài mới, hết list nhạc xuống live” — sửa chữ ở tab Giao diện).
- **Hàng chờ**: kéo thả để đổi thứ tự; 🚀 đẩy lên đầu, ▶ phát ngay, ✕ xoá, ⛔ chặn người oder.
- **Thêm bài (chủ phòng)**: tìm tên bài hoặc dán link YouTube.
- **Sub chạy trước lời ở nhiều bài**: xem replay của LIVE, rồi bấm **+0.5s** hoặc **+1s** ở mục **Chỉnh sub mọi bài** để làm tất cả lời hiện muộn hơn; giá trị được lưu. Nếu chỉ một vài bài lệch, dùng `1s »` hoặc `0.3 ›` cạnh “Lời đồng bộ” để chỉnh riêng bài đó; bấm đúp số lệch riêng để đặt về 0. Phần chỉnh riêng được lưu theo video YouTube. Đừng căn theo loa nghe tại chỗ — hãy so với replay vì tiếng gửi lên live có thể trễ hơn hình.
- **Nguồn phụ đề**: ưu tiên phụ đề có mốc thời gian từ chính video YouTube; kết quả tìm kiếm sẽ ưu tiên video có phụ đề. Nếu video không có phụ đề, overlay ghi rõ **“YouTube không có phụ đề”**, không lấy lời từ nguồn khác hay tự ước lượng. Có thể chỉnh độ lệch chung hoặc riêng từng video; phụ đề tự tạo của YouTube vẫn có thể nhận sai lời.
- **Nhạc dự phòng**: tab 📀 — thêm vài bài để khi hết hàng chờ live không bị im lặng. Có người oder thì nhạc dự phòng tự nhường.
- **Thống kê**: tab 📊 — tim, follow, xu quà, top tặng quà, lịch sử bài (bấm “+ Phát lại”). Đầu mỗi phiên live bấm **Reset thống kê phiên live**.

---

## 8. Giao diện

Tab **🎨 Giao diện overlay** (đổi là overlay cập nhật ngay, không cần tải lại OBS):
bố cục dọc/ngang, nền (nền động 6 kiểu / trong suốt / phông xanh), độ sáng nền, nốt nhạc bay, kiểu lời (code hoặc karaoke), video MV (nền mờ sau lời / khung nhỏ / ẩn), 2 màu chủ đạo, chữ chạy, dòng chữ lớn, mục tiêu tim, bật/tắt từng khối. Bên phải có khung xem trước.

Máy yếu có thể bấm **🪶 Bật chế độ nhẹ** trong tab này: nền động, nốt bay, hình MV, tim bay và rạp ghế tắt; nhạc, sub và danh sách chờ vẫn chạy. Cũng nên đóng tab xem trước/overlay thừa để máy chỉ vẽ một overlay.

Vùng an toàn bố cục dọc: overlay chừa phần trên (tên kênh, bảng xếp hạng của TikTok) và phần dưới (khung bình luận) để không bị che.

---

## 9. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| OBS chỉ hiện khung đen | Chuột phải nguồn Browser → **Properties**: ô URL phải là `http://localhost:3939/overlay` (có `http://`), không phải `1080×1920`. Kiểm tra cửa sổ máy chủ (KhoiDong.bat) còn mở. Xong bấm **Refresh**. |
| Bài đứng yên ở 0:00, không có tiếng | Xem dòng 🔊 dưới mục **Đang phát** ở trang điều khiển. Nếu ghi “tab overlay của trình duyệt”, mở tab đó bấm **🔊 Bấm vào đây để bật nhạc**, hoặc đóng tab đó để OBS phát. Nếu OBS đang mở mà vẫn ghi “trình duyệt”, bấm **Refresh** nguồn Browser trong OBS. |
| Không có tiếng | Có đúng **một** overlay đang phát không? Tab overlay trên trình duyệt có hiện nút “Bấm để bật nhạc” không? Cách A: kiểm tra Browser trong OBS có tiếng ở mixer, thiết bị CABLE đang được LIVE Studio chọn đúng chiều **CABLE Output**, và không mute nguồn đó. |
| Nhạc phát 2 lần, vọng | Đang mở overlay ở 2 nơi đều phát tiếng → đóng bớt, hoặc thêm `?mute=1` cho chỗ chỉ để xem. Cách A: tắt Desktop Audio trong LIVE Studio nếu đã nhận nhạc từ CABLE. |
| Nhạc vẫn phát sau khi tắt `KhoiDong.bat` | Tiếng phát trong player của overlay/OBS, nên đóng cửa sổ Edge overlay hoặc mute/xóa nguồn Browser trong OBS để dừng ngay. Bản mới tự dừng player khi mất kết nối server; nếu OBS còn mở từ trước khi cập nhật, bấm **Refresh** nguồn Browser một lần. |
| “Không phát được …, chuyển bài” | Video bị chủ sở hữu chặn phát nhúng. Phần mềm tự thử 3 bản khác rồi mới bỏ qua. Có thể đặt “Thêm chữ khi tìm YouTube” = `lyrics` để ưu tiên bản lyric (ít bị chặn hơn). |
| Thỉnh thoảng có quảng cáo YouTube | Trình phát nhúng của YouTube có thể chèn quảng cáo, phần mềm không tắt được. |
| Không có phụ đề | Video YouTube được chọn không cung cấp caption. Thử tên bài kèm ca sĩ để tìm video khác có phụ đề. |
| `Cổng 3939 đang bị chương trình khác dùng` | Phần mềm đang chạy sẵn ở cửa sổ khác — dùng luôn cửa sổ đó, hoặc tắt nó rồi mở lại. |
| Điện thoại không mở được link LAN | Máy tính và điện thoại phải cùng wifi; cho phép Node.js qua tường lửa Windows (Private network). |
| Kết nối TikTok báo lỗi | Xem mục 6. Thư viện đọc chat TikTok là không chính thức, TikTok đổi hệ thống thì cập nhật: mở cửa sổ lệnh trong thư mục và chạy `npm update tiktok-live-connector`. |

---

## 10. Lưu ý bản quyền

Phát nhạc có bản quyền trên TikTok LIVE có thể bị **tắt tiếng, dừng live hoặc cảnh cáo tài khoản**. Phần mềm chỉ phát qua trình phát nhúng chính thức của YouTube (không tải nhạc về máy). Bạn tự chịu trách nhiệm về nội dung phát trên kênh của mình; nên dùng nhạc được phép sử dụng khi có thể.

---

## 11. Chạy máy chủ trên VPS

VPS chạy **bot, hàng chờ và trang điều khiển**. Máy tính đang live vẫn mở OBS/LIVE Studio và phát overlay; VPS không tự phát tiếng hoặc thay thế máy stream. Nhờ vậy có thể tắt cửa sổ server trên máy tính, nhưng máy tính stream, OBS/LIVE Studio và nguồn Browser phải tiếp tục chạy.

1. Dùng VPS Linux có Docker Compose, gán tên miền bằng bản ghi DNS **A** về IP VPS, và mở cổng **80/443 TCP** trong firewall của nhà cung cấp.
2. Dùng WinSCP/SFTP đưa các file dự án lên VPS: `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.example`, `package.json`, `package-lock.json`, `server.js`, `src/` và `public/`. Không đưa `node_modules/` hoặc `.env` lên nơi công khai. Nếu muốn giữ cài đặt/lịch sử hiện tại, chép cả thư mục `data/` lên cùng thư mục dự án trên VPS trước khi chạy.
3. Trong SSH, vào thư mục dự án, chạy `cp .env.example .env`, rồi sửa `.env`: điền domain thật và mật khẩu quản trị ngẫu nhiên dài ít nhất 16 ký tự (có thể tạo bằng `openssl rand -hex 24`). Không chia sẻ hoặc đăng `.env`. Nếu dùng Neon, điền thêm `DATABASE_URL`.
4. Tạo `data/` nếu chưa có và cấp quyền ghi cho UID 1000 (tài khoản Node trong container), rồi chạy các lệnh sau:

   ```sh
   mkdir -p data
   sudo chown -R 1000:1000 data
   docker compose up -d --build
   docker compose ps
   docker compose logs -f app
   ```

   Caddy tự cấp HTTPS khi domain đã trỏ đúng và cổng 80/443 mở.
5. Mở `https://ten-mien-cua-ban/` để đăng nhập dashboard bằng mật khẩu VPS. Trong OBS trên máy live, đặt URL Browser source là `https://ten-mien-cua-ban/overlay` và bật **Control audio via OBS**. TikTok LIVE Studio/OBS vẫn cần chạy trên máy stream để gửi hình và tiếng lên TikTok.

Endpoint `https://ten-mien-cua-ban/api/health` trả `{"ok":true}` khi máy chủ hoạt động. Docker giữ dữ liệu trong `data/`; hãy sao lưu thư mục này định kỳ. Không mở trực tiếp cổng 3939 ra Internet — Caddy phục vụ HTTPS qua cổng 443 và dashboard yêu cầu mật khẩu.

## 12. Miễn phí, không cần thẻ (Render)

Render Free là hosting ứng dụng Node, **không phải VPS có SSH**. Dùng khi không thể xác minh thẻ cho cloud VPS:

1. Đưa mã nguồn lên một repository GitHub, GitLab hoặc Bitbucket. Giữ repository private nếu có thể; `.env` và `data/` đã bị `.gitignore` loại khỏi Git.
2. Tạo một Neon Postgres Free không cần thẻ, lấy connection string có `sslmode=require`. Dự án đã hỗ trợ lưu cài đặt, hàng chờ và căn sub lên Postgres qua `DATABASE_URL`.
3. Trong Render chọn **New → Blueprint**, kết nối repository có `render.yaml`, rồi nhập `DATABASE_URL` và mật khẩu quản trị dài ít nhất 16 ký tự. Không đưa các giá trị này vào repository.
4. Khi deploy xong, dùng URL `https://<ten-dich-vu>.onrender.com/` cho dashboard và `https://<ten-dich-vu>.onrender.com/overlay` trong OBS Browser source.

Giới hạn cần tính trước: Render Free ngủ sau 15 phút không nhận HTTP/WebSocket traffic, khởi động lại có thể xảy ra bất kỳ lúc nào, và một dịch vụ được cấp 750 giờ mỗi tháng. Overlay mở trong OBS gửi tiến trình phát bài lên server trong lúc có nhạc nên thường giữ dịch vụ thức khi đang live; khi dịch vụ ngủ, bot có thể mất kết nối TikTok cho tới khi có request đánh thức nó. Render không giữ file cục bộ, vì vậy `DATABASE_URL` là cần thiết; Neon Free hiện có 100 giờ compute mỗi tháng, 1 GB dữ liệu và 5 GB transfer cho mỗi project. Đây là phương án thử/ngân sách 0, không cam kết chạy 24/7 như VPS trả phí.

## Cấu trúc thư mục

```
D:\TikTokLiveMusic
├─ KhoiDong.bat              mở phần mềm
├─ MoOverlayCuaSoRieng.bat   mở overlay trong cửa sổ Edge riêng (cho Chụp cửa sổ)
├─ HUONG_DAN.md              file này
├─ server.js                 máy chủ (web + realtime)
├─ src\                      engine (hàng chờ, lệnh, quà), kết nối TikTok, tìm YouTube, lời bài hát
├─ public\                   overlay.* (màn hình live) và dashboard.* (trang điều khiển)
├─ test\                     kiểm thử tự động: npm test
└─ data\                     cài đặt, hàng chờ, thống kê đã lưu (xoá thư mục này = về mặc định)
```
