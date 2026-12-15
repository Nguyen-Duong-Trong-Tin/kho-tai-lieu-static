/* Trang đăng nhập: đăng nhập bằng Google qua API public của backend. */
(function () {
  "use strict";

  var statusBox = document.getElementById("auth-status");
  var googleBtn = document.getElementById("google-login");

  var ERRORS = {
    access_denied: "Bạn đã hủy đăng nhập bằng Google.",
    missing_code: "Google không trả về mã đăng nhập. Vui lòng thử lại.",
    token_exchange_failed: "Không xác thực được với Google. Vui lòng thử lại.",
    missing_access_token: "Không xác thực được với Google. Vui lòng thử lại.",
    user_info_failed: "Không lấy được thông tin tài khoản Google.",
    missing_email: "Tài khoản Google này không có email.",
    email_not_verified: "Email Google của bạn chưa được xác minh.",
    unknown_error: "Có lỗi xảy ra khi đăng nhập. Vui lòng thử lại.",
  };

  function show(type, parts) {
    statusBox.hidden = false;
    statusBox.className = "auth-alert" + (type ? " is-" + type : "");
    statusBox.replaceChildren.apply(statusBox, [].concat(parts));
  }

  // Nút Google: đi qua backend rồi quay lại đúng trang này.
  if (location.protocol === "file:") {
    googleBtn.addEventListener("click", function (event) {
      event.preventDefault();
      show("error", "Đăng nhập Google cần mở trang qua web server (vd: npx serve .), không mở trực tiếp file.");
    });
  } else {
    googleBtn.href = KTL.googleLoginUrl(location.origin + location.pathname);
  }

  // Backend trả kết quả sau dấu #: #token=... hoặc #error=...
  var params = new URLSearchParams(location.hash.slice(1));
  var token = params.get("token");
  var error = params.get("error");
  if (token || error) {
    history.replaceState(null, "", location.pathname + location.search);
  }

  if (error) {
    show("error", ERRORS[error] || "Đăng nhập bằng Google thất bại (" + error + ").");
    return;
  }

  if (token) {
    show("", "Đang đăng nhập...");
    KTL.request("/auth/me", { token: token })
      .then(function (user) {
        KTL.saveSession(token, user);
        show("success", "Xin chào " + user.name + "! Đang chuyển về trang chủ...");
        setTimeout(function () { location.replace("index.html"); }, 800);
      })
      .catch(function (err) {
        show("error", "Không xác thực được tài khoản: " + err.message);
      });
    return;
  }

  var user = KTL.getUser();
  if (user) {
    var home = document.createElement("a");
    home.href = "index.html";
    home.textContent = "Vào trang chủ";

    var logout = document.createElement("a");
    logout.href = "dang-nhap.html";
    logout.textContent = "Đăng xuất";
    logout.addEventListener("click", function () { KTL.logout(); });

    show("success", ["Bạn đang đăng nhập với " + user.email + ". ", home, " · ", logout]);
  }
})();
