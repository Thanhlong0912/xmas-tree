# 🎄 Xmas Tree: Ultra Premium Christmas Experience

Cây thông Noel 3D bằng hạt sáng, điều khiển bằng **cử chỉ tay** qua webcam (hoặc chuột, bàn phím, cảm ứng). Có nhạc nền phản ứng theo nhịp, ảnh kỷ niệm trong khung kính 3D bay quanh cây, chế độ lễ hội với pháo hoa và cực quang, và một màn kết thúc gửi lời chúc riêng cho người nhận.

Bạn đổi được **ảnh, nhạc, người nhận, lời chúc, chữ ký, lời nhắn, màu cây, màu đèn, bầu trời, tuyết, tốc độ, mật độ hạt, độ sáng** ngay trên trang. Mọi thay đổi hiện ra tức thì và được lưu vào `config.json`.

> 🔒 Webcam chỉ dùng để nhận diện tay **ngay trên máy bạn** (MediaPipe chạy trong trình duyệt). Không có khung hình nào được gửi lên server hay đi đâu khác.

---

## 1️⃣ Cài Node.js (chỉ làm một lần)

Vào https://nodejs.org, tải bản **LTS** rồi cài như phần mềm bình thường. Cần Node **18 trở lên**. Dự án **không cần `npm install`** vì không có thư viện npm nào.

## 2️⃣ Tải dự án

- **ZIP:** mở https://github.com/qbao0111/xmas-tree → **`<> Code`** → **Download ZIP** → giải nén.
- **git:** `git clone https://github.com/qbao0111/xmas-tree.git`

## 3️⃣ Chạy

### Windows

Nhấp đúp **`start.bat`**. Hoặc mở PowerShell trong thư mục dự án:

```powershell
npm start
```

### macOS

Nhấp đúp **`start.command`**. Lần đầu nếu Mac chặn: chuột phải vào file → **Open** → **Open**. Hoặc trong Terminal:

```bash
npm start
```

Trình duyệt tự mở `http://localhost:3000` (cổng bận thì tự chuyển sang 3001, 3002…). Giữ cửa sổ dòng lệnh mở trong lúc dùng, vì nó phục vụ trang và lưu thay đổi.

Tuỳ chọn: `PORT=8080 npm start` để đổi cổng, `NO_OPEN=1 npm start` để không tự mở trình duyệt. Server **chỉ lắng nghe 127.0.0.1**, máy khác trong mạng không truy cập được.

Trình duyệt khuyên dùng: Chrome, Edge, Safari 16+ hoặc Firefox bản mới (cần WebGL2). Cần có mạng lần đầu để tải Three.js và MediaPipe từ CDN.

---

## ✋ Điều khiển

### Cử chỉ tay (webcam)

| Cử chỉ | Tác dụng |
|---|---|
| Di chuyển bàn tay | Xoay và nghiêng camera quanh cây |
| ✋ Xoè bàn tay | Hạt sáng, quà và ảnh **bung ra** thành đám mây |
| ✊ Nắm tay | **Thu lại** thành cây. Giữ ~1,5 giây trong chế độ lễ hội để vào **màn kết** |
| 🤏 Chụm ngón cái + ngón trỏ | Chọn ảnh gần tay nhất; giữ ~1,2 giây để **mở toàn màn hình** |
| 👋 Vuốt ngang nhanh | Quay cây; khi đang xem ảnh thì **chuyển ảnh** |
| ✌️ Chữ V (giữ ~0,5 giây) | Bật/tắt **chế độ lễ hội** |
| ☝️ Chỉ một ngón | Bắn **pháo hoa** tại đầu ngón tay; trong màn kết thì hạt sáng ghép thành hình đặc biệt |

Khi đang xem ảnh toàn màn hình: chụm tay để phóng to, xoè tay giữ để về 100%, nắm tay giữ để đóng.

Thẻ camera ở góc phải luôn cho biết trạng thái: *đang tải mô hình*, *đang chạy*, *không thấy tay*, *chưa được cấp quyền* (có nút **Thử lại**), *không có camera*. Bấm **?** hoặc phím **H** để xem hướng dẫn cử chỉ có hình minh hoạ.

### Chuột, cảm ứng, bàn phím (dùng được cả khi tắt webcam)

| Thao tác | Tác dụng |
|---|---|
| Kéo chuột / vuốt | Xoay camera (có quán tính) |
| Lăn chuột / chụm 2 ngón | Phóng to, thu nhỏ |
| Bấm vào ảnh | Mở ảnh toàn màn hình |
| Bấm lên trời (chế độ lễ hội) | Bắn pháo hoa |
| `Space` | Bung / thu hạt sáng |
| `F` | Chế độ lễ hội |
| `E` | Màn kết |
| `N` | (trong màn kết) hạt ghép thành hình đặc biệt |
| `G` | Mở thư viện ảnh |
| `← →` | Quay cây; trong trình xem ảnh thì chuyển ảnh |
| `↑ ↓` | Phóng to, thu nhỏ |
| `+ -` | Phóng to/thu nhỏ ảnh đang xem |
| `P` / `M` | Phát/tạm dừng nhạc / bật tắt âm thanh |
| `C` | Bật/tắt webcam |
| `S` | Mở Cài đặt |
| `H` hoặc `?` | Hướng dẫn |
| `Esc` | Đóng cửa sổ đang mở / thoát màn kết |

---

## ⚙️ Cài đặt (nút ☰ góc trên phải, phím `S`)

| Thẻ | Nội dung |
|---|---|
| **Lời chúc** | Tên người nhận, lời chúc, lời nhắn riêng, chữ ký, hình màn kết (trái tim / ngôi sao), nút xem thử màn kết |
| **Giao diện** | Màu cây (8 màu + tự chọn), màu đèn LED (nhiều màu, ấm áp, vàng, băng, tự chọn), bầu trời (Emerald, Midnight, Aurora, Cổ điển), tuyết (tắt → bão tuyết), mật độ hạt (tự động → tối đa), tốc độ chuyển động, độ sáng |
| **Ảnh** | Tải nhiều ảnh cùng lúc (kéo thả được), JPG/PNG/WEBP/GIF động, kéo để sắp xếp lại, xoá có xác nhận |
| **Nhạc** | Bật/tắt âm thanh, âm lượng, danh sách bài, chọn bài, tải bài mới (MP3/M4A/OGG/WAV/AAC), xoá bài |
| **Thiết bị** | Bật/tắt điều khiển bằng webcam, thông số hiệu năng (FPS, cấu hình, số hạt, draw call, độ phân giải) |

Mọi thay đổi **tự lưu** sau nửa giây (chip "Đã lưu vào config.json" ở cuối ngăn). Tải lại trang vẫn giữ nguyên.

### Dữ liệu nằm ở đâu?

| Thứ | Vị trí |
|---|---|
| Ảnh | `assets/photos/` |
| Nhạc | `assets/music/` |
| Toàn bộ tuỳ chọn và thứ tự ảnh | `config.json` |

Định dạng `config.json` cũ vẫn đọc được; các khoá mới được tự thêm với giá trị mặc định. Bạn vẫn có thể chép ảnh/nhạc thẳng vào thư mục, lần mở sau chúng tự xuất hiện. Muốn tặng ai, chỉ cần nén cả thư mục gửi đi.

Mở trang bằng một static server khác (không phải `server.js`): trang vẫn chạy và đọc `config.json`; chữ và màu sắc được lưu trong trình duyệt (localStorage), còn tải/xoá ảnh nhạc bị khoá.

> 🎵 **Bản quyền nhạc:** chỉ dùng những bài bạn có quyền sử dụng. Các file trong `assets/music/` đến từ dự án gốc; nếu chia sẻ công khai, hãy thay bằng nhạc của bạn hoặc nhạc có giấy phép phù hợp.

---

## ✨ Những gì đã nâng cấp so với bản gốc

**Hình ảnh và hiệu ứng**
- Màn mở đầu điện ảnh: tuyết 3D, chữ *Merry Christmas* hiện từng ký tự, hạt sáng xoáy từ trời xuống **ghép thành cây**, camera lùi dần, nút *Enter Christmas Experience* kiểu kính mờ.
- Cây thông dựng lại theo 9 tầng cành rủ: 22k–80k hạt lá tô bóng theo hướng sáng, tuyết đọng trên cành, gió lay theo cơn; dây đèn LED xoắn chạy hiệu ứng đuổi; dây kim tuyến; quả châu vàng/đỏ/bạc kim loại (InstancedMesh, phản chiếu môi trường); ngôi sao phát sáng có tia; hộp quà dưới gốc; bóng đổ mềm.
- Hậu kỳ: bloom (UnrealBloom), tone mapping ACES, chỉnh màu split-tone, vignette, hạt phim.
- Bầu trời thủ tục: dải màu, sao lấp lánh, **cực quang** động; sương, bụi vàng, tia lấp lánh, vệt sáng bay quanh cây, cột sáng mờ.
- Pháo hoa 3D chạy hoàn toàn trên GPU (cầu, vòng, trái tim, liễu, kim tuyến), có tiếng nổ tổng hợp bằng Web Audio, luôn nổ phía sau cây theo hướng camera.
- Đèn, ánh hào quang và độ bloom **nhún theo nhịp nhạc** (phân tích bass/mid/treble, bắt beat).

**Chế độ lễ hội:** trời đêm xanh, cực quang mạnh, tuyết dày hơn, pháo hoa liên tục, cáp treo phát sáng, mô hình `longcat2.glb` (tải lười), camera bay lượn chậm.

**Màn kết:** cây tan thành hạt rồi ghép lại thành **trái tim hoặc ngôi sao** viền đèn LED; tuyết rơi chậm; pháo hoa phía sau; lời chúc hiện từng dòng (*Merry Christmas & Happy New Year* → người nhận → lời chúc → lời nhắn → chữ ký); nút *Xem lại* và *Về cây thông*. Cử chỉ một ngón (hoặc phím `N`) vẫn ghép hình `nick.png` như bản gốc.

**Thư viện ảnh:** khung kính 3D viền vàng bay quanh cây, rê chuột để sáng lên, bấm để xem toàn màn hình (phóng to, kéo, chuyển ảnh, vuốt trên điện thoại), GIF động chạy cả trong khung 3D.

**Trình phát nhạc:** phát/tạm dừng, bài trước/sau, thanh tiến trình tua được, âm lượng, tên bài, danh sách, tải bài mới.

**Cử chỉ tay:** bộ phân loại mới không phụ thuộc cỡ tay hay góc nghiêng, có chống rung (bộ lọc One Euro), xác nhận/nhả cử chỉ theo thời gian để không nhảy lung tung, nhận diện vuốt; tự chuyển GPU → CPU nếu cần; giới hạn ~30 khung hình/giây cho nhận diện để không làm giật hình.

**Giao diện:** phong cách sang trọng (xanh ngọc lục bảo, vàng champagne, xanh nửa đêm, trắng tuyết), kính mờ, thanh công cụ dọc trên máy tính, thanh dưới trên điện thoại, không che cây; hỗ trợ tai thỏ (safe-area), chế độ giảm chuyển động.

**Hiệu năng**
- Tự nhận cấu hình máy (nhẹ/vừa/cao) theo GPU, số nhân, RAM, thiết bị di động.
- Tự hạ chất lượng nếu FPS thấp kéo dài (độ phân giải → mật độ hạt → bloom → bóng đổ); bỏ qua khi tab bị ẩn.
- Hạt được dựng bằng shader (mỗi nhóm một draw call); ảnh được thu nhỏ ≤1024px khi nạp; MediaPipe, GLTF và gifuct chỉ tải khi cần.
- Xử lý mất ngữ cảnh WebGL (hiện thông báo, tự khôi phục), đổi kích thước cửa sổ, giải phóng tài nguyên khi đổi ảnh.

**Server và bảo mật**
- API giữ nguyên: `GET/POST /api/config`, `POST/DELETE /api/photos?name=`, `POST/DELETE /api/music?name=`.
- Kiểm tra **nội dung thật** của file (magic bytes), không chỉ đuôi file; file giả mạo bị từ chối (415), đuôi sai được sửa theo nội dung.
- Giới hạn dung lượng: ảnh 20 MB, nhạc 60 MB, JSON 256 KB; tên file được làm sạch, không ghi đè.
- Chỉ nhận Host là `localhost`/`127.0.0.1` (chặn DNS rebinding), chỉ nhận ghi từ chính trang (chặn POST chéo trang).
- Không phục vụ mã server, thư mục test, file ẩn; chặn path traversal; header bảo mật (`nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` chỉ cho phép camera trên chính trang); ghi `config.json` nguyên tử.
- Dữ liệu cấu hình được kiểm tra và chuẩn hoá ở cả server lẫn trình duyệt (`src/shared/config-schema.js`).

---

## 📦 Thư viện

Không thêm thư viện mới và không nâng cấp phiên bản. Tất cả tải từ CDN qua import map trong `index.html`, giống bản gốc:

| Thư viện | Phiên bản | Dùng cho |
|---|---|---|
| three | 0.160.0 | WebGL, kèm addons EffectComposer, UnrealBloomPass, OutputPass, ShaderPass, RoomEnvironment, GLTFLoader |
| @mediapipe/tasks-vision | 0.10.3 | Nhận diện bàn tay (tải lười khi bật webcam) |
| gifuct-js | 2.1.2 | Giải mã GIF động cho khung ảnh 3D (tải lười) |

Server và test chỉ dùng module có sẵn của Node.

---

## 🗂️ Cấu trúc

```
├── start.bat / start.command    # nhấp đúp để chạy
├── server.js                    # điểm khởi động: 127.0.0.1, tự chọn cổng, mở trình duyệt
├── server/app.js                # HTTP server: static + API + kiểm tra upload
├── config.json                  # tuỳ chọn của bạn
├── index.html                   # khung giao diện, import map, icon SVG
├── src/
│   ├── main.js                  # khởi động, thanh tải, bắt lỗi
│   ├── app.js                   # điều phối: chế độ, cử chỉ, phím, vòng lặp khung hình
│   ├── shared/config-schema.js  # mặc định + kiểm tra cấu hình (dùng chung server/trình duyệt)
│   ├── core/                    # events, animation, settings store, adaptive quality
│   ├── scene/                   # stage, sky, tree, environment, atmosphere, fireworks,
│   │                            # gallery3d, festival, image-morph, camera-director
│   ├── input/                   # gesture-classifier, hand-tracker, pointer-controls
│   ├── audio/player.js          # trình phát + phân tích nhịp
│   ├── ui/                      # landing, player, lightbox, settings panel, finale
│   └── styles/main.css
├── tests/                       # node --test
└── assets/ photos/ music/ longcat2.glb nick.png
```

Chạy test: `npm test`

---

## 🧪 Báo cáo kiểm thử (17/12/2026)

Môi trường: macOS, Apple M4, Node 26, trình duyệt Chromium tích hợp (khung 1024×768 và giả lập điện thoại 375×812).

**Tự động: `npm test` → 22/22 đạt**
- 13 test bộ nhận diện cử chỉ: xoè, nắm, chữ V, chỉ tay, chụm (hai kiểu), bất biến theo cỡ/góc tay, chống rung, nhả cử chỉ, vuốt, bộ lọc One Euro.
- 9 test server (trên thư mục tạm, không đụng dữ liệu thật): đọc/ghi config, kẹp giá trị, bỏ khoá lạ, JSON hỏng → 400, POST chéo trang → 403, upload ảnh/nhạc thật, file giả → 415, đuôi lạ → 400, trùng tên, xoá, path traversal, ẩn mã server/file ẩn, Host lạ → 421, nhận dạng magic bytes.

**Thủ công trên trình duyệt (`npm start`)**

| Hạng mục | Kết quả |
|---|---|
| Màn mở đầu, chữ động, hạt ghép cây, nút Enter | ✅ |
| Cây, đèn, quả châu, sao, quà, tuyết, bóng | ✅ |
| Bung/thu hạt (Space, nút) | ✅ (đã sửa lỗi hạt bay sát camera gây loá trắng) |
| Chế độ lễ hội: cực quang, cáp treo, mô hình 3D, pháo hoa | ✅ (đã sửa pháo hoa nổ sau lưng camera, giảm sương mờ) |
| Màn kết trái tim và ngôi sao, lời chúc từng dòng, Xem lại / Về cây thông, phím N | ✅ (đã sửa hình bị cháy sáng, đường nối cực quang) |
| Thư viện ảnh: mở, chuyển ảnh, phóng to, đóng | ✅ |
| Cài đặt: đổi tên, màu cây, màu đèn, bầu trời, hình kết → thấy ngay, lưu `config.json`, tải lại vẫn giữ | ✅ |
| Ảnh: tải lên, hiện trong khung 3D, sắp xếp, xoá (file bị xoá thật) | ✅ |
| Nhạc: tải lên, bài trước/sau, xoá | ✅ |
| Từ chối camera → thẻ báo "Chưa được cấp quyền", nút Thử lại, vẫn điều khiển bằng chuột/phím | ✅ |
| Điện thoại 375×812: mở đầu, màn chính, thanh dưới, màn kết | ✅ (đã sửa tiêu đề tràn, ẩn trình phát trong màn kết) |
| Console | Không có lỗi, ngoài lỗi quyền camera (do khung trình duyệt chặn) và các mã 404/415 cố ý gây ra khi test |

**Hiệu năng đo được** (Apple M4, bộ đệm 2048×1536, DPR 2, cấu hình Cao): khoảng **9,5 ms/khung** khi ép GPU đồng bộ, tức còn dư nhiều so với 60 FPS; khoảng 177 draw call mỗi khung (gồm bóng đổ và chuỗi bloom), khoảng 68k điểm sáng. Trên máy yếu hơn, chất lượng tự hạ theo các bước kể trên.

### Chưa làm được / giới hạn

- **Cử chỉ tay chưa được thử với camera thật** trong đợt kiểm thử này, vì trình duyệt dùng để test chặn camera. Logic nhận diện được kiểm bằng unit test với dữ liệu điểm mốc bàn tay mô phỏng, và đường xử lý khi bị từ chối quyền đã được kiểm trên giao diện. Hãy thử lại với webcam thật trên Chrome/Edge.
- Bố cục điện thoại mới chỉ thử bằng giả lập, chưa thử trên máy thật (iOS Safari, Android Chrome).
- Số FPS trong khung trình duyệt tích hợp bị giới hạn khi khung bị ẩn, nên con số hiệu năng ở trên đo bằng thời gian dựng khung chứ không bằng FPS thực.
- Hiệu ứng "tuyết băng" của đoạn kết bản gốc được thay bằng màn kết mới (tuyết rơi chậm, hình trái tim/ngôi sao, pháo hoa). Mô hình `longcat1.glb` không được dùng, như ở bản gốc.
- Cần mạng để tải thư viện từ CDN; chưa có bản chạy offline hoàn toàn.

---

## ❓ Gặp lỗi?

| Vấn đề | Cách xử lý |
|---|---|
| Cửa sổ báo *Chua cai Node.js* | Cài Node.js (bước 1) rồi chạy lại |
| Cửa sổ hiện rồi tắt ngay | Giải nén ZIP trước, đừng chạy trong file nén |
| Thẻ camera báo *chưa được cấp quyền* | Bấm biểu tượng camera trên thanh địa chỉ → Cho phép → bấm **Thử lại** |
| Tay không được nhận | Ngồi chỗ đủ sáng, để cả bàn tay trong khung; đóng ứng dụng khác đang dùng webcam |
| Không có tiếng | Bấm vào trang một lần (trình duyệt chặn tự phát), kiểm tra phím `M` / âm lượng |
| Không tải ảnh/nhạc được | Phải mở bằng `start.bat` / `start.command` / `npm start`; kiểm tra định dạng và dung lượng |
| Máy chạy giật | Cài đặt → Giao diện → Mật độ hạt *Thấp*; dùng ảnh nhẹ hơn |
| Màn hình báo mất đồ hoạ | Trang tự khôi phục; nếu không, tải lại trang |
