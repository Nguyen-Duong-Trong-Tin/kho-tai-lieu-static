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
  // Tên app gửi kèm mọi request (header X-App-Name): backend tách dữ liệu theo tên này
  var APP_NAME = "kho-tai-lieu-static";
  var TOKEN_KEY = "ktl.token";
  var USER_KEY = "ktl.user";
  var RETURN_TO_KEY = "ktl.returnTo";
  var UPLOAD_CONFIG_KEY = "ktl.uploadConfig";
  var NETWORK_ERROR = "Mất kết nối mạng, vui lòng thử lại.";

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

  function httpError(message, status) {
    var error = new Error(message);
    error.status = status;
    return error;
  }

  // Object → "?a=1&b=x,y". Bỏ giá trị rỗng / null / undefined; mảng nối bằng dấu phẩy.
  function toQueryString(query) {
    var params = new URLSearchParams();
    Object.keys(query || {}).forEach(function (name) {
      var value = query[name];
      if (Array.isArray(value)) value = value.filter(function (item) { return item !== "" && item != null; }).join(",");
      if (value === "" || value == null) return;
      params.append(name, String(value));
    });
    var text = params.toString();
    return text ? "?" + text : "";
  }

  // Gọi API, trả về phần "data". Lỗi thì ném Error có thêm .status.
  // options: { method, body, query, token } (token mặc định lấy từ phiên đăng nhập)
  function request(path, options) {
    options = options || {};
    var headers = { Accept: "application/json", "X-App-Name": APP_NAME };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    var token = options.token || getToken();
    if (token) headers.Authorization = "Bearer " + token;

    return fetch(API_BASE + path + toQueryString(options.query), {
      method: options.method || "GET",
      headers: headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    }).catch(function () {
      // Lỗi mạng: mỗi trình duyệt báo một kiểu ("Failed to fetch", Safari "Load failed"...),
      // đổi thành một câu tiếng Việt chung; error.status để trống như trước
      throw new Error(NETWORK_ERROR);
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok || json.status === false) {
          // Token hết hạn hoặc sai: xóa phiên đăng nhập, thanh đầu trang hiện lại nút Đăng nhập
          if (res.status === 401 && token && !options.token) {
            logout();
            renderUserMenu();
          }
          throw httpError(json.message || "HTTP " + res.status, res.status);
        }
        return json.data;
      });
    });
  }

  // Chưa đăng nhập thì nhớ trang hiện tại rồi chuyển sang trang đăng nhập; đăng nhập xong quay lại đây.
  function requireLogin() {
    if (getUser()) return true;
    sessionStorage.setItem(RETURN_TO_KEY, location.href);
    location.href = "dang-nhap.html";
    return false;
  }

  /* ---------- Tài liệu & video ---------- */

  // Giới hạn, định dạng, danh sách môn / loại tài liệu / lớp. Lưu trong sessionStorage cho cả phiên.
  function getUploadConfig() {
    var cacheKey = UPLOAD_CONFIG_KEY + ":" + API_BASE;
    try {
      var cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
      if (cached) return Promise.resolve(cached);
    } catch (e) { /* cache hỏng thì lấy lại */ }

    return request("/uploads/config").then(function (config) {
      if (config && config.storageConfigured) sessionStorage.setItem(cacheKey, JSON.stringify(config));
      return config;
    });
  }

  // Xóa tệp đã tải lên nhưng chưa đăng (nút X, Hủy), trả lại dung lượng
  function cancelUpload(key) {
    return request("/uploads", { method: "DELETE", body: { key: key } });
  }

  function abortError() {
    var error = new Error("Đã hủy tải lên");
    error.name = "AbortError";
    return error;
  }

  // Tải 1 tệp lên kho: xin URL ký sẵn rồi PUT thẳng tới kho bằng XMLHttpRequest để có %.
  // onProgress nhận { loaded, total, percent, etaSeconds }.
  // Trả về { promise, abort }: promise trả { key, name, size }; abort() hủy và trả lại dung lượng
  // (promise khi đó bị reject với error.name = "AbortError").
  function uploadFile(file, purpose, onProgress) {
    var xhr = null;
    var aborted = false;
    var key = null;

    function report(loaded, total, etaSeconds) {
      if (!onProgress) return;
      onProgress({
        loaded: loaded,
        total: total,
        percent: total ? Math.min(100, Math.floor((loaded / total) * 100)) : 0,
        etaSeconds: etaSeconds,
      });
    }

    var promise = request("/uploads/sign", {
      method: "POST",
      body: { purpose: purpose, fileName: file.name, size: file.size },
    })
      .then(function (sign) {
        key = sign.key;
        if (aborted) throw abortError();

        return new Promise(function (resolve, reject) {
          var startedAt = Date.now();
          xhr = new XMLHttpRequest();
          xhr.open(sign.method || "PUT", sign.uploadUrl);
          // Phải gửi đúng header server trả về (Content-Type đã ký vào URL), sai thì kho trả 403
          Object.keys(sign.headers || {}).forEach(function (name) {
            xhr.setRequestHeader(name, sign.headers[name]);
          });
          xhr.upload.onprogress = function (event) {
            var total = event.lengthComputable ? event.total : file.size;
            var elapsed = (Date.now() - startedAt) / 1000;
            var speed = elapsed > 0 ? event.loaded / elapsed : 0;
            report(event.loaded, total, speed > 0 && elapsed >= 1 ? Math.ceil((total - event.loaded) / speed) : null);
          };
          xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) return resolve();
            reject(httpError("Không tải được tệp lên kho lưu trữ (HTTP " + xhr.status + ")", xhr.status));
          };
          xhr.onerror = function () { reject(new Error("Mất kết nối khi tải tệp lên. Vui lòng thử lại.")); };
          xhr.onabort = function () { reject(abortError()); };
          xhr.send(file);
        });
      })
      .then(
        function () {
          report(file.size, file.size, 0);
          return { key: key, name: file.name, size: file.size };
        },
        function (error) {
          // Đã xin URL nhưng không tải lên xong: xóa bản ghi để không chiếm dung lượng
          if (key) cancelUpload(key).catch(function () {});
          throw error;
        }
      );

    return {
      promise: promise,
      abort: function () {
        aborted = true;
        if (xhr) xhr.abort();
      },
    };
  }

  // Tải xuống tệp chính hoặc tài liệu kèm thứ attachmentIndex (đếm từ 0).
  // Kho B2 trả đúng Content-Disposition kèm tên gốc (docs PLAN mục 3.4, "Kết quả kiểm chứng B2"),
  // nên chỉ cần mở url là trình duyệt lưu tệp với tên tiếng Việt. Trả về { url, fileName, size }.
  function download(postId, attachmentIndex) {
    var query = attachmentIndex == null ? undefined : { attachment: attachmentIndex };
    return request("/posts/" + encodeURIComponent(postId) + "/download", { method: "POST", query: query })
      .then(function (data) {
        var link = document.createElement("a");
        link.href = data.url;
        link.rel = "noopener";
        document.body.appendChild(link);
        link.click();
        link.remove();
        return data;
      });
  }

  /* ---------- Tiến độ xem video (lưu trên trình duyệt này) ----------
     localStorage "ktl.progress.<id>" = { t: giây đã xem, d: thời lượng, title, subject, updatedAt, done }
     done = đã từng xem quá 95% (giữ nguyên khi xem lại từ đầu). */

  var PROGRESS_KEY = "ktl.progress.";
  var WATCHED_RATIO = 0.95;

  function getProgress(id) {
    try {
      var value = JSON.parse(localStorage.getItem(PROGRESS_KEY + id) || "null");
      if (value && typeof value.t === "number" && value.d > 0) return value;
    } catch (e) { /* dữ liệu hỏng thì coi như chưa xem */ }
    return null;
  }

  function saveProgress(id, value) {
    try {
      localStorage.setItem(PROGRESS_KEY + id, JSON.stringify(value));
    } catch (e) { /* bộ nhớ trình duyệt đầy: bỏ qua */ }
  }

  function removeProgress(id) {
    localStorage.removeItem(PROGRESS_KEY + id);
  }

  // Mọi video đã lưu tiến độ, mới nhất trước: [{ id, t, d, title, subject, updatedAt, done }]
  function listProgress() {
    var items = [];
    for (var index = 0; index < localStorage.length; index++) {
      var key = localStorage.key(index);
      if (!key || key.indexOf(PROGRESS_KEY) !== 0) continue;
      var id = key.slice(PROGRESS_KEY.length);
      var value = getProgress(id);
      if (value) items.push(Object.assign({ id: id }, value));
    }
    return items.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  }

  // Phần đã xem, từ 0 tới 1
  function progressRatio(value) {
    return value && value.d > 0 ? Math.max(0, Math.min(1, value.t / value.d)) : 0;
  }

  // Đã xem hết: từng xem quá 95%
  function isWatched(value) {
    return Boolean(value && (value.done || progressRatio(value) >= WATCHED_RATIO));
  }

  /* ---------- Định dạng hiển thị ---------- */

  // Số thập phân kiểu Việt: 1.4 → "1,4"; bỏ ",0"
  function decimal(value) {
    return String(Math.round(value * 10) / 10).replace(".", ",");
  }

  // 880640 → "860 KB", 1503238553 → "1,4 GB"
  function formatBytes(bytes) {
    var units = ["B", "KB", "MB", "GB", "TB"];
    var value = Number(bytes) || 0;
    var unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return (unit === 0 || value >= 10 ? String(Math.round(value)) : decimal(value)) + " " + units[unit];
  }

  // Giây → "45:10" hoặc "1:02:05"
  function formatDuration(seconds) {
    if (seconds == null || isNaN(seconds)) return "";
    var total = Math.max(0, Math.round(seconds));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  }

  // 999 → "999", 12400 → "12,4k", 2500000 → "2,5tr"
  function formatNumber(number) {
    var value = Number(number) || 0;
    if (value < 1000) return String(Math.round(value));
    if (value < 1000000) return decimal(value / 1000) + "k";
    return decimal(value / 1000000) + "tr";
  }

  // "Vừa xong", "5 phút trước", "3 giờ trước", "Hôm qua", "3 ngày trước", "2 tuần trước", rồi ngày "05/10/2026"
  function timeAgo(date) {
    var time = new Date(date);
    if (isNaN(time)) return "";
    var seconds = (Date.now() - time.getTime()) / 1000;
    if (seconds < 60) return "Vừa xong";
    if (seconds < 3600) return Math.floor(seconds / 60) + " phút trước";
    if (seconds < 86400) return Math.floor(seconds / 3600) + " giờ trước";

    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var day = new Date(time);
    day.setHours(0, 0, 0, 0);
    var days = Math.round((today - day) / 86400000);
    if (days <= 1) return "Hôm qua";
    if (days < 7) return days + " ngày trước";
    if (days < 30) return Math.floor(days / 7) + " tuần trước";
    return time.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  // Ô nhãn định dạng tệp: <span class="file-icon docx">DOCX</span>. Màu theo CSS có sẵn:
  // mặc định (PDF và các loại khác), docx (Word), mp4 (video).
  function fileIcon(ext) {
    var name = String(ext || "").toLowerCase();
    var span = document.createElement("span");
    span.className = "file-icon";
    if (name === "doc" || name === "docx") span.classList.add("docx");
    if (name === "mp4" || name === "webm") span.classList.add("mp4");
    span.textContent = name ? name.toUpperCase() : "TỆP";
    return span;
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

  // Nút "Đăng nhập" thay cho menu tài khoản khi chưa đăng nhập; đăng nhập xong quay lại trang đang xem.
  function loginButton(menu) {
    var button = document.querySelector(".header-login");
    if (button) return button;
    button = document.createElement("a");
    button.className = "btn btn-primary btn-sm header-login";
    button.href = "dang-nhap.html";
    var icon = document.createElement("i");
    icon.className = "i i-key-round";
    button.appendChild(icon);
    button.appendChild(document.createTextNode("Đăng nhập"));
    button.addEventListener("click", function (event) {
      event.preventDefault();
      requireLogin();
    });
    menu.parentNode.insertBefore(button, menu);
    return button;
  }

  // Thanh đầu trang: đã đăng nhập thì thay người dùng mẫu bằng tài khoản Google,
  // chưa đăng nhập (hoặc vừa hết phiên) thì ẩn menu mẫu và hiện nút "Đăng nhập".
  function renderUserMenu() {
    var user = getUser();
    var menu = document.querySelector(".user-menu");
    if (!menu) return;

    if (!user) {
      menu.open = false;
      menu.style.display = "none";
      loginButton(menu).style.display = "";
      return;
    }
    menu.style.display = "";
    var button = document.querySelector(".header-login");
    if (button) button.style.display = "none";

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
    if (logoutLink && !logoutLink.dataset.ktlLogout) {
      logoutLink.dataset.ktlLogout = "1"; // gắn 1 lần dù hàm này chạy lại
      logoutLink.addEventListener("click", function () {
        logout();
      });
    }
  }

  window.KTL = {
    API_BASE: API_BASE,
    APP_NAME: APP_NAME,
    RETURN_TO_KEY: RETURN_TO_KEY,
    request: request,
    getToken: getToken,
    getUser: getUser,
    saveSession: saveSession,
    logout: logout,
    requireLogin: requireLogin,
    googleLoginUrl: googleLoginUrl,
    initials: initials,
    fillAvatar: fillAvatar,
    getUploadConfig: getUploadConfig,
    uploadFile: uploadFile,
    cancelUpload: cancelUpload,
    download: download,
    formatBytes: formatBytes,
    formatDuration: formatDuration,
    formatNumber: formatNumber,
    timeAgo: timeAgo,
    fileIcon: fileIcon,
    progress: {
      WATCHED_RATIO: WATCHED_RATIO,
      get: getProgress,
      save: saveProgress,
      remove: removeProgress,
      list: listProgress,
      ratio: progressRatio,
      isWatched: isWatched,
    },
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderUserMenu);
  } else {
    renderUserMenu();
  }
})();
