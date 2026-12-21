# Kho Tài Liệu · bản giao diện tĩnh (HTML/CSS)

Giao diện mẫu cho website chia sẻ tài liệu, đề thi và video bài giảng ôn thi THPTQG.
Giao diện dùng **HTML và CSS**. Một số chức năng đã nối với backend thật bằng JavaScript thuần
(xem mục [Kết nối backend](#kết-nối-backend)): **đăng nhập bằng Google**, **trò chuyện với Trợ lý AI**,
**đăng tài liệu / video**, **kho tài liệu**, **chi tiết tài liệu**, **danh sách và trang xem bài giảng**,
**nhớ phút đã xem theo tài khoản** (khối "Tiếp tục học" ở trang chủ, "Lịch sử xem bài giảng" ở trang cá nhân),
và **hỏi đáp theo bài đăng** (khối hỏi đáp ở trang xem bài giảng / chi tiết tài liệu, hộp hỏi đáp `tin-nhan.html`, realtime qua Ably).
Các phần khác vẫn dùng dữ liệu giả (xem mục [Những gì vẫn còn giả](#những-gì-vẫn-còn-giả)).

## Cách xem

- Chỉ xem giao diện: mở file `index.html` bằng trình duyệt (bấm đúp là được, không cần cài gì).
- Dùng các chức năng nối backend (đăng nhập, đăng tệp, kho tài liệu, bài giảng...): phải chạy qua web server,
  ví dụ `npx serve . -l 8080` hoặc `python3 -m http.server 8080`, rồi mở `http://localhost:8080`.
  Nên dùng đúng cổng 8080: kho lưu tệp chỉ cho phép trình duyệt tải lên / xem tệp từ các địa chỉ đã khai (xem mục Kết nối backend).

Nên dùng bản mới của Chrome, Edge, Firefox hoặc Safari (Chrome/Edge 114+, Firefox 125+, Safari 17+),
vì trang dùng các tính năng mới như `popover`, `:has()` và `@property`.

## Các trang

| File | Trang | Chức năng thể hiện |
|---|---|---|
| `index.html` | Trang chủ | **Tiếp tục học: dữ liệu thật** (video đang xem dở). Đếm ngược THPTQG, tài liệu nổi bật, bài giảng mới, vinh danh: dữ liệu giả |
| `dang-nhap.html` | Đăng nhập | Đăng nhập email / **Google (thật)** / tài khoản trường |
| `dang-ky.html` | Đăng ký | Chọn vai trò Học sinh / Giáo viên (ô nhập tự đổi theo vai trò) |
| `trang-gioi-thieu.html` | Giới thiệu | Tính năng, quy trình đăng – học, câu hỏi thường gặp |
| `tai-lieu.html` | Kho tài liệu | **Dữ liệu thật**: lọc theo môn, lớp, loại, định dạng, có đáp án; tìm không dấu; sắp xếp; phân trang. `?mine=1` = **Bài đăng của tôi** (cả bài "Chỉ mình tôi" và video) |
| `chi-tiet-tai-lieu.html` | Chi tiết tài liệu | **Dữ liệu thật**: xem trước PDF / ảnh / Word, PowerPoint, Excel; tải xuống đúng tên tệp; sao chép liên kết; chủ bài **sửa / xóa** (có bật / tắt hỏi đáp); tài liệu tương tự, bài giảng liên quan; **hỏi đáp về tài liệu** (realtime) |
| `bai-giang.html` | Video bài giảng | **Dữ liệu thật**: lọc theo môn, tìm, sắp xếp, phân trang; **Tiếp tục xem** từ phút đã dừng |
| `xem-bai-giang.html` | Xem bài giảng | **Dữ liệu thật**: phát video, **nhớ phút đã xem** (đăng nhập thì xem tiếp được ở máy khác), **cửa sổ nhỏ hiện tài liệu kèm ngay trên video** (nút "Tài liệu"), tải video / tài liệu kèm, chủ bài sửa / xóa (có bật / tắt hỏi đáp), video cùng môn, **tab Hỏi đáp** (realtime) |
| `dang-tai.html` | Đăng tài liệu / video | **Dữ liệu thật**: kéo thả, tải tệp có %, thông tin, quyền xem, **cho phép hỏi đáp**; **bấm "Đăng" là hiện ngay** (không có duyệt), "Lưu nháp" = chỉ mình tôi thấy |
| `tin-nhan.html` | Hộp hỏi đáp | **Dữ liệu thật** (cần đăng nhập Google): các phòng hỏi đáp bạn theo dõi (`Tất cả` / `Chưa đọc` / `Bài của tôi`), trả lời ngay trong hộp, cột thông tin bài, người đang xem (realtime), tắt thông báo, bỏ theo dõi |
| `tro-ly-ai.html` | Trợ lý AI | **Trò chuyện thật với AI** theo 4 chế độ, nhớ lịch sử trong tab, xuất / xóa hội thoại. Hội thoại mẫu có trích nguồn và **quiz tự chấm** vẫn nằm trong HTML làm bản thiết kế |
| `phong-thi-nghiem.html` | Phòng thí nghiệm ảo | **Bấm vào đèn cồn, bóng đèn, phễu để làm thí nghiệm**, bật "Hướng dẫn từng bước" |
| `bang-xep-hang.html` | Bảng vinh danh | Top xem bài giảng lâu nhất / nhiều nhất |
| `ca-nhan.html` | Trang cá nhân | **Lịch sử xem bài giảng và ô "Bài giảng đã xem": dữ liệu thật** (xem tiếp, xóa từng video, xóa toàn bộ). Hồ sơ, thời gian học, tài liệu được chia sẻ: dữ liệu giả |
| `quan-tri.html` | Quản trị | Bản thiết kế màn duyệt bài và tiến độ học sinh. **Bản thật không có bước duyệt bài** |
| `quan-tri-giao-dien.html` | Quản trị · Giao diện sự kiện | **Đổi nền theo sự kiện** (Giáng sinh, Tết, Trung thu) có xem trước và nhạc nền |

Ngoài ra, mọi trang học sinh đều có nút nổi **"Hỏi trợ lý AI"** ở góc phải dưới và nút **"Nhạc nền"** trên dải sự kiện.
Thanh đầu trang hiện nút **"Đăng nhập"** khi chưa đăng nhập; đăng nhập rồi thì menu tài khoản có **"Đăng tài liệu mới"**,
**"Bài đăng của tôi"** và mục **"Xem giao diện vai trò khác"** (học sinh / quản trị viên, để xem các màn thiết kế).

## Cấu trúc thư mục

```
kho-tai-lieu-static/
├── *.html                    16 trang
├── assets/
│   ├── css/
│   │   ├── base.css          biến màu, reset, chữ
│   │   ├── icons.css         bộ icon (nhúng sẵn, chạy cả khi offline)
│   │   ├── components.css    nút, thẻ, form, avatar, tab, popup, đồng hồ đếm ngược...
│   │   ├── layout.css        thanh đầu trang, chân trang, khung trang quản trị
│   │   ├── themes.css        giao diện sự kiện (trang trí lắc lư, tuyết, hoa rơi)
│   │   ├── hoi-dap.css       khối hỏi đáp theo bài đăng (dùng chung 3 trang)
│   │   └── pages/            CSS riêng từng nhóm trang
│   ├── js/
│   │   ├── api.js            địa chỉ backend, tên app, phiên đăng nhập, thanh đầu trang, tải tệp lên,
│   │   │                     tải xuống, tiến độ xem video theo tài khoản (KTL.progress), API hỏi đáp (KTL.chat) + badge, định dạng số / ngày
│   │   ├── vendor/ably.min.js  Ably JS SDK v2 rút gọn (chỉ tải khi server bật Ably)
│   │   ├── realtime.js       bọc Ably (presence, đang soạn tin, mất kết nối) + chế độ giả BroadcastChannel
│   │   ├── hoi-dap.js        khối hỏi đáp dùng chung (KTL.qa.mount)
│   │   ├── tin-nhan.js       hộp hỏi đáp ba cột (tin-nhan.html)
│   │   ├── dang-nhap.js      đăng nhập bằng Google, quay lại trang cũ sau khi đăng nhập
│   │   ├── tro-ly-ai.js      trò chuyện với AI
│   │   ├── dang-tai.js       trang đăng tài liệu / video
│   │   ├── tai-lieu.js       kho tài liệu, bài đăng của tôi
│   │   ├── chi-tiet-tai-lieu.js  chi tiết tài liệu
│   │   ├── bai-giang.js      danh sách bài giảng, tiếp tục xem
│   │   ├── xem-bai-giang.js  trình phát video, tài liệu kèm
│   │   ├── sua-bai.js        hộp Sửa và nút Xóa của chủ bài (dùng chung 2 trang chi tiết)
│   │   ├── index.js          trang chủ: khối "Tiếp tục học"
│   │   └── ca-nhan.js        trang cá nhân: lịch sử xem bài giảng
│   ├── audio/                nhạc nền sự kiện (.wav)
│   └── img/logo.svg
└── README.md
```

JavaScript viết thuần, không thư viện, không bước build. Mỗi trang một file, nạp sau `api.js`.
Dữ liệu từ API luôn đưa vào trang bằng `textContent` hoặc thuộc tính, không dùng `innerHTML`.

## Đổi giao diện sự kiện

Mỗi trang có class chủ đề trên thẻ `<body>`:

```html
<body class="theme-giang-sinh">   <!-- Giáng sinh (đang dùng) -->
<body class="theme-tet">          <!-- Tết Nguyên Đán -->
<body class="theme-trung-thu">    <!-- Trung thu -->
<body>                            <!-- Mặc định, không trang trí -->
```

Đồ trang trí nằm phía sau nội dung nên không che chữ. Nếu máy bật "giảm chuyển động", hiệu ứng tự tắt.

## Làm tương tác mà không cần JavaScript

- **Popup** (trợ lý AI, chia sẻ, cửa sổ tài liệu trên video, nhạc nền): thuộc tính `popover` của HTML.
- **Tab, bộ lọc, chọn vai trò, thí nghiệm, quiz, duyệt bài, xem trước chủ đề**: checkbox / radio ẩn kết hợp selector `:has()`.
- **Menu thả xuống**: thẻ `<details>`.
- **Đồng hồ đếm ngược**: animation trên biến số nguyên khai báo bằng `@property`.
- **Cửa sổ tài liệu trên video** đổi được kích thước nhờ thuộc tính CSS `resize`.

Ở các trang đã nối backend, phần nào chưa có dữ liệu thật thì được **ẩn bằng thuộc tính `hidden`**, không xóa khỏi HTML,
để sau này làm tiếp vẫn còn bản thiết kế.

## Những gì vẫn còn giả

Các phần sau vẫn là hình minh họa, dữ liệu cố định trong HTML:

- Đăng nhập bằng email / tài khoản trường, đăng ký.
- Trang chủ: tài liệu nổi bật, bài giảng mới, vinh danh, số liệu thống kê, mục tiêu học trong tuần (đã ẩn).
- Trang cá nhân: thông tin hồ sơ, chuỗi ngày học, thời gian học (tổng phút, biểu đồ 7 ngày), tài liệu đã tải, hạng tuần, tài liệu được chia sẻ.
- Bảng xếp hạng, chuông thông báo và số đếm trên biểu tượng chuông (số trên biểu tượng **Tin nhắn** là dữ liệu thật).
- Trang quản trị (duyệt bài, tiến độ học sinh). Bản thật không có bước duyệt: bấm "Đăng" là bài hiện ngay.
- Đánh giá sao, chương và ghi chú trong bài giảng, chia sẻ cho từng người / từng lớp: đã **ẩn** ở các trang dùng dữ liệu thật.
- Nút nổi "Hỏi trợ lý AI" ở các trang khác vẫn là hình minh họa; muốn hỏi AI thật thì vào trang `tro-ly-ai.html`.
- Đồng hồ đếm ngược không chạy theo giờ thật: số ngày cố định và mỗi lần mở trang lại bắt đầu từ 17:20:16. Ngày thi 11/06/2027 chỉ là dự kiến.
- Nhạc nền phải bấm ▶ mới phát, vì trình duyệt chặn tự phát âm thanh.
- Chủ đề sự kiện chọn trong trang quản trị chỉ để xem trước; muốn đổi thật thì sửa class trên `<body>`.

## Hỏi đáp theo bài đăng

- **Mỗi bài đăng (tài liệu hoặc video)** có một phòng hỏi đáp riêng: hiện ở tab **Hỏi đáp** của `xem-bai-giang.html`, khối **Hỏi đáp về tài liệu** của `chi-tiet-tai-lieu.html`, và gom lại trong hộp hỏi đáp `tin-nhan.html` (các phòng bạn theo dõi, lọc **Tất cả / Chưa đọc / Bài của tôi**).
- **Quyền:** khách (chưa đăng nhập) đọc được hỏi đáp của bài công khai; cần **đăng nhập Google** để gửi câu hỏi, trả lời, thả cảm xúc (👍 ❤️ 😂 😮 😢 🙏), theo dõi và nhận hộp tin. **Người đăng bài** có nhãn "Người đăng" và quản lý phòng: ghim tối đa 3 tin, xóa tin bất kỳ, chặn / bỏ chặn người gửi, tắt / bật hỏi đáp (`allowQuestions` ở `dang-tai.html` và hộp Sửa bài).
- **Realtime (Ably):** người đã đăng nhập kết nối Ably khi khối hỏi đáp đang hiện (có "N người đang xem" và "đang soạn tin..."); tab ẩn quá 2 phút tự ngắt, mở lại tự lấy bù. Khách không kết nối Ably (tiết kiệm hạn mức gói miễn phí). Khi server chưa cấu hình Ably hoặc mất kết nối, trình duyệt tự hỏi lại server mỗi 10 giây (khách 30 giây) khi khối đang hiện.
- **Quyền riêng tư & an toàn:** backend không trả `id` Google hay email ra ngoài (chỉ dùng mã ẩn danh `userKey`). Nội dung tin đưa vào trang bằng `textContent`, link `http(s)://` dựng bằng DOM (`rel="noopener nofollow" target="_blank"`).
- **Chạy thử nhiều tab không cần Ably:** mở Console gõ `localStorage.setItem("ktl.realtime", "fake")` (dùng `BroadcastChannel` giữa các tab cùng máy; xóa khóa đó để quay về mặc định).
- Thiết kế đầy đủ: `docs/PLAN-hoi-dap-theo-bai.md` trong repo social-media.

## Nhớ phút đã xem

- **Đã đăng nhập Google:** phút đã xem của từng video lưu **trên tài khoản**, mở ở máy khác vẫn xem tiếp đúng chỗ.
  Trình duyệt ghi mỗi 5 giây vào hàng chờ (`localStorage` `ktl.progressOutbox.<id tài khoản>`) và gửi lên server
  tối đa 1 lần / phút, cùng lúc tạm dừng, xem hết, chuyển tab, rời trang. Mất mạng thì giữ hàng chờ, gửi lần sau.
  Hai máy cùng xem một video thì bản xem sau cùng thắng.
- **Khách (chưa đăng nhập):** lưu trong trình duyệt (`localStorage` `ktl.progress.<id video>`); đổi máy hoặc xóa dữ liệu
  trình duyệt thì mất. Đăng nhập xong, tiến độ lúc còn là khách được gộp lên tài khoản rồi xóa khỏi trình duyệt.
- **Đăng xuất** (bấm trong menu): gửi nốt phần chưa gửi, rồi xóa mọi tiến độ khỏi trình duyệt (máy dùng chung không lộ lịch sử).
- Thiết kế đầy đủ: `docs/PLAN-luu-tien-do-xem.md` trong repo social-media.

## Kết nối backend

Các chức năng dưới đây gọi **API public** của dự án [social-media](https://github.com/Nguyen-Duong-Trong-Tin/social-media).
Tài liệu API đầy đủ: [`docs/public-api.md`](https://github.com/Nguyen-Duong-Trong-Tin/social-media/blob/main/docs/public-api.md) trong repo đó.

| Chức năng | Trang | API (gốc `/v1/public`) | Ghi chú |
|---|---|---|---|
| Đăng nhập bằng Google | mọi trang | `GET /auth/google?redirect=...`, `GET /auth/me` | Token lưu trong `localStorage`, hết hạn sau 7 ngày. Hết hạn hoặc sai thì tự đăng xuất, thanh đầu trang hiện lại nút "Đăng nhập" |
| Trò chuyện với AI | `tro-ly-ai.html` | `POST /ai/chat` | Lịch sử lưu trong `sessionStorage` của tab, đóng tab là mất |
| Đăng tài liệu / video | `dang-tai.html` | `GET /uploads/config`, `GET /uploads/usage`, `POST /uploads/sign`, `DELETE /uploads`, `POST /posts`, `GET /posts?mine=1` | Tệp đi **thẳng từ trình duyệt lên kho** bằng link ký sẵn (có thanh %), không qua server. Video kèm tối đa 3 tài liệu |
| Kho tài liệu | `tai-lieu.html` | `GET /posts?kind=document&...` | Bộ lọc ghi lên URL, tải lại trang vẫn giữ |
| Chi tiết tài liệu | `chi-tiet-tai-lieu.html?id=` | `GET /posts/:id`, `POST /posts/:id/view`, `POST /posts/:id/download`, `PATCH`, `DELETE /posts/:id` | Đếm lượt xem 1 lần mỗi phiên; sửa / xóa chỉ chủ bài |
| Bài giảng | `bai-giang.html` | `GET /posts?kind=video&...` | |
| Xem bài giảng | `xem-bai-giang.html?id=` | như chi tiết tài liệu, `POST /posts/:id/download?attachment=<i>` cho tài liệu kèm | Link video hết hạn thì tự lấy link mới rồi tua về chỗ cũ |
| Tiến độ xem (đã đăng nhập) | xem bài giảng, bài giảng, trang chủ, trang cá nhân | `PUT /progress`, `GET /progress`, `DELETE /progress/:postId`, `DELETE /progress`; `myProgress` trong `GET /posts`, `GET /posts/:id` | Xem mục [Nhớ phút đã xem](#nhớ-phút-đã-xem) |
| Hỏi đáp theo bài đăng | xem bài giảng, chi tiết tài liệu, hộp hỏi đáp `tin-nhan.html`, badge thanh đầu trang | `GET/POST /chat/posts/:postId/messages`, `DELETE /chat/messages/:id`, `PUT /chat/messages/:id/{reactions,pin,block-author}`, `PUT /chat/posts/:postId/membership`, `POST /chat/posts/:postId/read`, `GET /chat/inbox`, `GET /chat/unread`, `POST /chat/realtime-token` | Xem mục [Hỏi đáp theo bài đăng](#hỏi-đáp-theo-bài-đăng) |

- **Tên app:** mọi request gửi header `X-App-Name: kho-tai-lieu-static` (hằng `APP_NAME` trong `assets/js/api.js`).
  Backend tách dữ liệu theo tên này: bài đăng của app này không lẫn với app khác dùng chung backend.
- **Nơi lưu tệp:** kho **Backblaze B2** riêng (bucket private) của backend, không phải Cloudinary của social-media.
  Link xem / tải tệp là link ký sẵn **có hạn** (xem 6 giờ, tải xuống 10 phút): muốn chia sẻ thì gửi link trang, đừng gửi link tệp.
- Gói miễn phí của kho giới hạn tổng dung lượng và lượt tải xuống mỗi ngày (xem mục 2 của `docs/PLAN-dang-tai-file-video.md` trong repo social-media).
- **Xem trước Word / PowerPoint / Excel** dùng Office viewer của Microsoft: link tệp (có hạn) được gửi cho Microsoft, kể cả tài liệu "Chỉ mình tôi".
- **Video:** nên dùng MP4 (H.264) hoặc WebM. Video HEVC quay từ iPhone (`.mov`) chưa đăng được và có thể không phát được trên một số máy.
- Đăng nhập Google và AI chat **không cần database**; tài liệu & video cần MongoDB và kho lưu tệp của backend; tiến độ xem và hỏi đáp cần MongoDB (realtime tức thì cần thêm `ABLY_API_KEY` ở backend, thiếu thì trình duyệt tự hỏi lại server định kỳ).
  Khi những thứ đó chưa sẵn sàng, các trang báo máy chủ đang bận và cho thử lại.

Chạy thử trên máy:

- Địa chỉ backend mặc định: `https://social-media-taupe-pi.vercel.app/v1/public` (sửa trong `assets/js/api.js`).
- Đăng nhập Google **không chạy khi mở file trực tiếp** (`file://`): hãy chạy web server (mục [Cách xem](#cách-xem)).
- Kho lưu tệp chỉ cho trình duyệt tải lên / xem tệp từ `https://kho-tai-lieu-static.vercel.app`, `http://localhost:8080`,
  `http://127.0.0.1:8080`, `http://localhost:5500`, `http://127.0.0.1:5500` và các địa chỉ khai trong `PUBLIC_REDIRECT_ORIGINS`
  của backend (CORS của bucket, đặt bằng `scripts/publicStorageCors.ts` trong social-media). Chạy ở địa chỉ khác thì tải tệp lên sẽ lỗi.
- Muốn trỏ sang backend chạy local: mở Console của trình duyệt, gõ
  `localStorage.setItem("ktl.apiBase", "http://localhost:3000/v1/public")` rồi tải lại trang
  (gõ `localStorage.removeItem("ktl.apiBase")` để quay về mặc định).

## Nguồn tài nguyên

- Font **Be Vietnam Pro** (Google Fonts, giấy phép OFL), tải qua mạng; khi không có mạng, trang dùng font hệ thống.
- Icon **Lucide** (https://lucide.dev, giấy phép ISC), đã nhúng sẵn trong `assets/css/icons.css`.
- Nhạc nền được tổng hợp bằng code: "Jingle Bells" (James Lord Pierpont, 1857) đã thuộc phạm vi công cộng;
  nhạc Trung thu và Tết là giai điệu ngũ cung tự sáng tác.
