/*
 * Kết nối backend: API public của dự án social-media.
 * Tài liệu API: docs/public-api.md trong repo social-media.
 *
 * Muốn trỏ sang backend khác (vd chạy local), mở Console của trình duyệt và gõ:
 *   localStorage.setItem("ktl.apiBase", "http://localhost:3000/v1/public")
 */
(function () {
  "use strict";

  var DEFAULT_API_BASE = "https://social-media-taupe-pi.vercel.app/v1/public";
  var API_BASE = localStorage.getItem("ktl.apiBase") || DEFAULT_API_BASE;
  var TOKEN_KEY = "ktl.token";
  var USER_KEY = "ktl.user";

  function decodeJwt(token) {
    try {
      var payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      var bytes = Uint8Array.from(atob(payload), function (c) { return c.charCodeAt(0); });
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      return null;
    }
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  // Token còn hạn thì trả về, hết hạn thì xóa phiên đăng nhập.
  function getToken() {
    var token = localStorage.getItem(TOKEN_KEY);
    if (!token) return null;

    var payload = decodeJwt(token);
    if (!payload || (payload.exp && payload.exp * 1000 < Date.now())) {
      logout();
      return null;
    }
    return token;
  }

  function getUser() {
    if (!getToken()) return null;
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function saveSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  // Gọi API, trả về phần "data". Lỗi thì ném Error có thêm .status.
  // options: { method, body, token } (token mặc định lấy từ phiên đăng nhập)
  function request(path, options) {
    options = options || {};
    var headers = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    var token = options.token || getToken();
    if (token) headers.Authorization = "Bearer " + token;

    return fetch(API_BASE + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok || json.status === false) {
          var error = new Error(json.message || "HTTP " + res.status);
          error.status = res.status;
          throw error;
        }
        return json.data;
      });
    });
  }

  function googleLoginUrl(redirect) {
    return API_BASE + "/auth/google?redirect=" + encodeURIComponent(redirect);
  }

  function initials(name) {
    var words = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 2);
    return words[words.length - 2][0] + words[words.length - 1][0];
  }

  // Hiện ảnh Google trong ô avatar; ảnh lỗi thì giữ chữ viết tắt.
  function fillAvatar(el, user) {
    if (!el) return;
    el.textContent = initials(user.name);
    if (!user.picture) return;

    var img = document.createElement("img");
    img.src = user.picture;
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.onload = function () {
      el.textContent = "";
      el.appendChild(img);
    };
  }

  // Thay người dùng mẫu trên thanh đầu trang bằng tài khoản Google đã đăng nhập.
  function renderUserMenu() {
    var user = getUser();
    var menu = document.querySelector(".user-menu");
    if (!user || !menu) return;

    fillAvatar(menu.querySelector("summary .avatar"), user);
    var metaName = menu.querySelector(".user-meta b");
    var metaSub = menu.querySelector(".user-meta small");
    if (metaName) metaName.textContent = user.name;
    if (metaSub) metaSub.textContent = "Tài khoản Google";

    fillAvatar(menu.querySelector(".menu-profile .avatar"), user);
    var profileName = menu.querySelector(".menu-profile b");
    var profileEmail = menu.querySelector(".menu-profile small");
    if (profileName) profileName.textContent = user.name;
    if (profileEmail) profileEmail.textContent = user.email;

    var logoutLink = menu.querySelector('a[href="dang-nhap.html"]');
    if (logoutLink) {
      logoutLink.addEventListener("click", function () {
        logout();
      });
    }
  }

  window.KTL = {
    API_BASE: API_BASE,
    request: request,
    getToken: getToken,
    getUser: getUser,
    saveSession: saveSession,
    logout: logout,
    googleLoginUrl: googleLoginUrl,
    initials: initials,
    fillAvatar: fillAvatar,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderUserMenu);
  } else {
    renderUserMenu();
  }
})();
