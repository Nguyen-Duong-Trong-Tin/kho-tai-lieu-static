# Kho Tài Liệu · bản giao diện tĩnh (HTML/CSS)

Giao diện mẫu cho website chia sẻ tài liệu, đề thi và video bài giảng ôn thi THPTQG.
Giao diện dùng **HTML và CSS**. Riêng **đăng nhập bằng Google** và **trò chuyện với Trợ lý AI** đã nối với backend thật
bằng một ít JavaScript (xem mục [Kết nối backend](#kết-nối-backend)). Các dữ liệu khác trên trang (tên người, tài liệu, số liệu) đều là dữ liệu giả.

## Cách xem

Mở file `index.html` bằng trình duyệt (bấm đúp là được, không cần cài gì).
Nên dùng bản mới của Chrome, Edge, Firefox hoặc Safari (Chrome/Edge 114+, Firefox 125+, Safari 17+),
vì trang dùng các tính năng mới như `popover`, `:has()` và `@property`.

## Các trang

| File | Trang | Chức năng thể hiện |
|---|---|---|
| `index.html` | Trang chủ | Đếm ngược THPTQG, tiếp tục học, tài liệu nổi bật, bài giảng mới, vinh danh |
| `dang-nhap.html` | Đăng nhập | Đăng nhập email / **Google (thật)** / tài khoản trường |
| `dang-ky.html` | Đăng ký | Chọn vai trò Học sinh / Giáo viên (ô nhập tự đổi theo vai trò) |
| `trang-gioi-thieu.html` | Giới thiệu | Tính năng, quy trình đăng – duyệt – học, câu hỏi thường gặp |
| `tai-lieu.html` | Kho tài liệu | Bộ lọc, đổi dạng lưới / danh sách, người đang xem |
| `chi-tiet-tai-lieu.html` | Chi tiết tài liệu | Xem trước đề thi, tải xuống, **người đang xem cùng (realtime)**, **chia sẻ & phân quyền xem / chỉnh sửa** |
| `bai-giang.html` | Video bài giảng | Tiếp tục xem từ phút đã dừng, lọc theo môn |
| `xem-bai-giang.html` | Xem bài giảng | **Nhớ phút đã xem**, **cửa sổ nhỏ hiện tài liệu ngay trên video** (bấm nút "Tài liệu"), chương, ghi chú, hỏi đáp |
| `dang-tai.html` | Đăng tài liệu (giáo viên) | Tải tệp, thông tin, phân quyền, **gửi quản trị viên duyệt** |
| `tin-nhan.html` | Tin nhắn | Nhóm lớp, nhắn với thầy cô, gửi tài liệu |
| `tro-ly-ai.html` | Trợ lý AI | **Trò chuyện thật với AI** theo 4 chế độ, nhớ lịch sử trong tab, xuất / xóa hội thoại. Hội thoại mẫu có trích nguồn và **quiz tự chấm** vẫn nằm trong HTML làm bản thiết kế |
| `phong-thi-nghiem.html` | Phòng thí nghiệm ảo | **Bấm vào đèn cồn, bóng đèn, phễu để làm thí nghiệm**, bật "Hướng dẫn từng bước" |
| `bang-xep-hang.html` | Bảng vinh danh | Top xem bài giảng lâu nhất / nhiều nhất |
| `ca-nhan.html` | Trang cá nhân | Lịch sử xem (phút đã dừng của từng video), thời gian học, tài liệu được chia sẻ |
| `quan-tri.html` | Quản trị | **Duyệt / từ chối bài đăng**, tiến độ xem bài giảng của từng học sinh |
| `quan-tri-giao-dien.html` | Quản trị · Giao diện sự kiện | **Đổi nền theo sự kiện** (Giáng sinh, Tết, Trung thu) có xem trước và nhạc nền |

Ngoài ra, mọi trang học sinh đều có nút nổi **"Hỏi trợ lý AI"** ở góc phải dưới, nút **"Nhạc nền"** trên dải sự kiện,
và menu tài khoản có mục **"Xem giao diện vai trò khác"** để chuyển qua lại giữa giao diện học sinh, giáo viên và quản trị viên.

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
│   │   └── pages/            CSS riêng từng nhóm trang
│   ├── js/
│   │   ├── api.js            địa chỉ backend, phiên đăng nhập, hiện tài khoản trên thanh đầu trang
│   │   ├── dang-nhap.js      đăng nhập bằng Google
│   │   └── tro-ly-ai.js      trò chuyện với AI
│   ├── audio/                nhạc nền sự kiện (.wav)
│   └── img/logo.svg
└── README.md
```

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

- **Popup** (trợ lý AI, chia sẻ & phân quyền, cửa sổ tài liệu trên video, nhạc nền): thuộc tính `popover` của HTML.
- **Tab, bộ lọc, chọn vai trò, thí nghiệm, quiz, duyệt bài, xem trước chủ đề**: checkbox / radio ẩn kết hợp selector `:has()`.
- **Menu thả xuống**: thẻ `<details>`.
- **Đồng hồ đếm ngược**: animation trên biến số nguyên khai báo bằng `@property`.
- **Cửa sổ tài liệu trên video** đổi được kích thước nhờ thuộc tính CSS `resize`.

## Những gì cần JavaScript / backend khi làm thật

Đây là bản giao diện, nên các phần sau chỉ là hình minh họa:

- Đăng nhập bằng email, đăng ký, tải tệp lên, nhắn tin, người đang xem realtime, lưu phút đã xem, bảng xếp hạng: dữ liệu cố định.
- Nút nổi "Hỏi trợ lý AI" ở các trang khác vẫn là hình minh họa; muốn hỏi AI thật thì vào trang `tro-ly-ai.html`.
- Đồng hồ đếm ngược không chạy theo giờ thật: số ngày cố định và mỗi lần mở trang lại bắt đầu từ 17:20:16. Ngày thi 11/06/2027 chỉ là dự kiến.
- Nhạc nền phải bấm ▶ mới phát, vì trình duyệt chặn tự phát âm thanh.
- Chủ đề sự kiện chọn trong trang quản trị chỉ để xem trước; muốn đổi thật thì sửa class trên `<body>`.

## Kết nối backend

Hai chức năng gọi **API public** của dự án [social-media](https://github.com/Nguyen-Duong-Trong-Tin/social-media)
(tài liệu API: `docs/public-api.md` trong repo đó). API này không cần database.

| Chức năng | API | Ghi chú |
|---|---|---|
| Đăng nhập bằng Google | `GET /v1/public/auth/google?redirect=...`, `GET /v1/public/auth/me` | Token lưu trong `localStorage`, hết hạn sau 7 ngày. Đăng nhập xong, tên, email và ảnh Google hiện trên thanh đầu trang của mọi trang |
| Trò chuyện với AI | `POST /v1/public/ai/chat` | Lịch sử lưu trong `sessionStorage` của tab, đóng tab là mất |

- Địa chỉ backend mặc định: `https://social-media-taupe-pi.vercel.app/v1/public` (sửa trong `assets/js/api.js`).
- Chạy thử trên máy: đăng nhập Google **không chạy khi mở file trực tiếp** (`file://`). Hãy chạy web server, ví dụ
  `npx serve .` hoặc `python3 -m http.server 8080`, rồi mở `http://localhost:8080`.
- Muốn trỏ sang backend chạy local: mở Console của trình duyệt, gõ
  `localStorage.setItem("ktl.apiBase", "http://localhost:3000/v1/public")` rồi tải lại trang
  (gõ `localStorage.removeItem("ktl.apiBase")` để quay về mặc định).

## Nguồn tài nguyên

- Font **Be Vietnam Pro** (Google Fonts, giấy phép OFL), tải qua mạng; khi không có mạng, trang dùng font hệ thống.
- Icon **Lucide** (https://lucide.dev, giấy phép ISC), đã nhúng sẵn trong `assets/css/icons.css`.
- Nhạc nền được tổng hợp bằng code: "Jingle Bells" (James Lord Pierpont, 1857) đã thuộc phạm vi công cộng;
  nhạc Trung thu và Tết là giai điệu ngũ cung tự sáng tác.
