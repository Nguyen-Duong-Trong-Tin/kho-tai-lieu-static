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
  // options: { method, body, query, token, keepalive } (token mặc định lấy từ phiên đăng nhập;
  // keepalive: request vẫn gửi xong khi trang đóng / chuyển đi)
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
      keepalive: Boolean(options.keepalive),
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

  /* ---------- Tiến độ xem video (docs/PLAN-luu-tien-do-xem.md của social-media, mục 3.3) ----------
     Dạng dữ liệu dùng trong trang: { t: giây đã xem, d: thời lượng, title, subject, updatedAt, done }
     (done = đã từng xem quá 95%, giữ nguyên khi xem lại từ đầu; updatedAt = lúc xem tới t, mili giây).
     - Khách (chưa đăng nhập): localStorage "ktl.progress.<id>", như trước.
     - Đã đăng nhập: lưu trên tài khoản (server). Trang nạp bản của server bằng remember(); bản mới chưa gửi
       nằm trong hàng chờ localStorage "ktl.progressOutbox.<userId>" = { <id>: value }, gửi tối đa 1 lần / 60 giây.
       Gửi hỏng (mất mạng, server lỗi, hết phiên) thì giữ hàng chờ, gửi lần sau. */

  var PROGRESS_KEY = "ktl.progress.";
  var OUTBOX_KEY = "ktl.progressOutbox.";
  var WATCHED_RATIO = 0.95;
  // "Đang xem dở" = 5% < t/d < 95% (giống "Tiếp tục xem" của bai-giang.js và server)
  var WATCHING_MIN_RATIO = 0.05;
  var FLUSH_EVERY_MS = 60 * 1000;
  // Server nhận tối đa 100 mục mỗi lần PUT /progress
  var MAX_ITEMS_PER_REQUEST = 100;

  // Phần đã xem, từ 0 tới 1
  function progressRatio(value) {
    return value && value.d > 0 ? Math.max(0, Math.min(1, value.t / value.d)) : 0;
  }

  // Đã xem hết: từng xem quá 95%
  function isWatched(value) {
    return Boolean(value && (value.done || progressRatio(value) >= WATCHED_RATIO));
  }

  function isWatching(value) {
    var ratio = progressRatio(value);
    return ratio > WATCHING_MIN_RATIO && ratio < WATCHED_RATIO;
  }

  function isProgressValue(value) {
    return Boolean(value && typeof value.t === "number" && value.d > 0);
  }

  // id tài khoản đang đăng nhập (lấy từ token); chưa đăng nhập hoặc hết phiên → null
  function sessionUserId() {
    var token = getToken();
    if (!token) return null;
    // Token public: { type, user: { id, ... }, sub: id }; thiếu thì lấy từ ktl.user
    var payload = decodeJwt(token) || {};
    var user = getUser() || {};
    return payload.sub || (payload.user && payload.user.id) || user.id || null;
  }

  function readJson(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch (e) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* bộ nhớ trình duyệt đầy: bỏ qua */ }
  }

  // Khóa localStorage có tiền tố cho trước
  function keysWithPrefix(prefix) {
    var keys = [];
    for (var index = 0; index < localStorage.length; index++) {
      var key = localStorage.key(index);
      if (key && key.indexOf(prefix) === 0) keys.push(key);
    }
    return keys;
  }

  /* Khách: ktl.progress.<id> */

  function readGuest(id) {
    var value = readJson(PROGRESS_KEY + id);
    return isProgressValue(value) ? value : null;
  }

  // Mọi tiến độ của khách: [{ id, t, d, title, subject, updatedAt, done }], mới nhất trước
  function guestEntries() {
    return keysWithPrefix(PROGRESS_KEY)
      .map(function (key) {
        var id = key.slice(PROGRESS_KEY.length);
        var value = readGuest(id);
        return value ? Object.assign({ id: id }, value) : null;
      })
      .filter(Boolean)
      .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  }

  /* Đã đăng nhập: hàng chờ + bộ nhớ tạm của trang */

  var remembered = {}; // id → value của server (null = server chưa có), chỉ trong trang này

  function readOutbox(userId) {
    var outbox = readJson(OUTBOX_KEY + userId);
    return outbox && typeof outbox === "object" && !Array.isArray(outbox) ? outbox : {};
  }

  function writeOutbox(userId, outbox) {
    if (Object.keys(outbox).length) writeJson(OUTBOX_KEY + userId, outbox);
    else localStorage.removeItem(OUTBOX_KEY + userId);
  }

  // Bản mới hơn (theo updatedAt) trong các bản đưa vào
  function newest() {
    var best = null;
    Array.prototype.forEach.call(arguments, function (value) {
      if (isProgressValue(value) && (!best || (value.updatedAt || 0) > (best.updatedAt || 0))) best = value;
    });
    return best;
  }

  // myProgress của server { position, duration, done, watchedAt } → dạng dùng trong trang
  function fromServer(progress, extra) {
    if (!progress || typeof progress.position !== "number" || !(progress.duration > 0)) return null;
    return Object.assign({
      t: progress.position,
      d: progress.duration,
      done: Boolean(progress.done),
      updatedAt: Number(progress.watchedAt) || 0,
    }, extra || {});
  }

  // Dạng dùng trong trang → 1 mục của PUT /progress; dữ liệu hỏng thì null
  function toServer(id, value) {
    if (!isProgressValue(value) || !isFinite(value.t) || !isFinite(value.d) || value.d < 1 || value.t < 0) return null;
    return {
      postId: id,
      position: Math.min(value.t, value.d),
      duration: value.d,
      done: isWatched(value),
      watchedAt: Number(value.updatedAt) || Date.now(),
    };
  }

  // Lỗi không thể khỏi khi gửi lại (dữ liệu sai cả request...): bỏ khỏi hàng chờ để không gửi lặp mãi.
  // Mất mạng, 5xx, 429 (gửi quá nhiều), 401 (hết phiên), 408: giữ lại gửi sau.
  function isPermanentError(error) {
    var status = error && error.status;
    return status >= 400 && status < 500 && [401, 408, 429].indexOf(status) < 0;
  }

  // Đọc tiến độ (đồng bộ). Khách: localStorage. Đã đăng nhập: bản mới nhất giữa hàng chờ, bản server
  // đã nạp bằng remember(), và tiến độ lúc còn là khách chưa kịp gộp lên tài khoản.
  function getProgress(id) {
    var userId = sessionUserId();
    if (!userId) return readGuest(id);
    return newest(readOutbox(userId)[id], remembered[id], readGuest(id));
  }

  // Nạp myProgress của server (GET /posts, GET /posts/:id) vào bộ nhớ tạm trước khi vẽ.
  // Giữ bản updatedAt mới hơn (như server: bản mới hơn thắng); server null thì không xóa bản vừa lưu trong trang.
  // extra: thêm trường cho value, vd { title, subject }.
  function rememberProgress(id, myProgress, extra) {
    if (!sessionUserId()) return;
    var incoming = fromServer(myProgress, extra);
    remembered[id] = incoming ? newest(remembered[id], incoming) : remembered[id] || null;
  }

  var flushTimer = null;
  var lastFlushAt = 0;
  var inFlight = null;
  var flushAgain = false;

  // Hẹn gửi hàng chờ: tối đa 1 lần mỗi 60 giây
  function scheduleFlush() {
    if (flushTimer) return;
    var wait = Math.max(0, lastFlushAt + FLUSH_EVERY_MS - Date.now());
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flushProgress();
    }, wait);
  }

  // Ghi tiến độ. Khách: localStorage. Đã đăng nhập: hàng chờ + bộ nhớ tạm, rồi hẹn gửi lên server.
  function saveProgress(id, value) {
    var userId = sessionUserId();
    if (!userId) {
      writeJson(PROGRESS_KEY + id, value);
      return;
    }
    var outbox = readOutbox(userId);
    outbox[id] = value;
    writeOutbox(userId, outbox);
    // Bộ nhớ tạm giữ bản mới nhất (gửi xong, bản trong hàng chờ bị bỏ nhưng trang vẫn đọc được)
    remembered[id] = newest(remembered[id], value) || value;
    scheduleFlush();
  }

  // Gửi ngay cả hàng chờ (PUT /progress). Mỗi lần chỉ một request đang chạy (trừ keepalive lúc rời trang).
  // Mục nhận saved / stale / skipped thì bỏ khỏi hàng chờ, trừ khi trong lúc gửi đã có bản mới hơn.
  // Luôn resolve { sent, left, error? } để trang gọi mà không phải bắt lỗi.
  function flushProgress(options) {
    options = options || {};
    var userId = sessionUserId();
    if (!userId) return Promise.resolve({ sent: 0, left: 0 });
    if (inFlight && !options.keepalive) {
      flushAgain = true;
      return inFlight;
    }

    var outbox = readOutbox(userId);
    var ids = Object.keys(outbox);
    var items = [];
    var sentAt = {};
    ids.forEach(function (id) {
      var item = toServer(id, outbox[id]);
      if (!item) {
        delete outbox[id]; // dữ liệu hỏng: bỏ, không gửi lặp mãi
        return;
      }
      if (items.length < MAX_ITEMS_PER_REQUEST) {
        items.push(item);
        sentAt[id] = outbox[id].updatedAt;
      }
    });
    if (items.length < ids.length) writeOutbox(userId, outbox);
    if (!items.length) return Promise.resolve({ sent: 0, left: 0 });

    lastFlushAt = Date.now();
    // Bỏ các mục đã gửi xong khỏi hàng chờ của đúng tài khoản đã gửi
    function dropSent(postIds) {
      var current = readOutbox(userId);
      postIds.forEach(function (id) {
        // Bản trong hàng chờ vẫn là bản đã gửi (không có bản mới hơn trong lúc gửi)
        if (current[id] && current[id].updatedAt === sentAt[id]) delete current[id];
      });
      writeOutbox(userId, current);
      return Object.keys(current).length;
    }

    var promise = request("/progress", { method: "PUT", body: { items: items }, keepalive: options.keepalive })
      .then(function (data) {
        var done = ((data && data.items) || []).map(function (result) { return result.postId; });
        return { sent: done.length, left: dropSent(done) };
      }, function (error) {
        var left = isPermanentError(error)
          ? dropSent(items.map(function (item) { return item.postId; }))
          : Object.keys(readOutbox(userId)).length;
        return { sent: 0, left: left, error: error };
      })
      .then(function (result) {
        if (!options.keepalive) inFlight = null;
        // Còn mục (quá 100 mục, hoặc có bản mới trong lúc gửi): hẹn gửi tiếp
        if (flushAgain || (result.left && !result.error)) {
          flushAgain = false;
          scheduleFlush();
        }
        return result;
      });
    if (!options.keepalive) inFlight = promise;
    return promise;
  }

  // Gộp tiến độ lúc còn là khách (ktl.progress.*) lên tài khoản, mỗi lần 100 mục.
  // Mục nhận saved / stale / skipped thì xóa khỏi localStorage; lỗi thì giữ, lần sau mở trang gộp tiếp.
  function mergeGuest() {
    var userId = sessionUserId();
    if (!userId) return Promise.resolve({ merged: 0 });
    dropOtherOutboxes(userId);

    var items = [];
    var sentAt = {}; // updatedAt của bản khách lúc gửi (có thể không có)
    guestEntries().forEach(function (entry) {
      var item = toServer(entry.id, entry);
      if (!item) {
        localStorage.removeItem(PROGRESS_KEY + entry.id); // dữ liệu hỏng
        return;
      }
      items.push(item);
      sentAt[entry.id] = entry.updatedAt;
    });
    // Mục hỏng (đọc không được) cũng dọn
    keysWithPrefix(PROGRESS_KEY).forEach(function (key) {
      if (!readGuest(key.slice(PROGRESS_KEY.length))) localStorage.removeItem(key);
    });

    var merged = 0;
    var chunks = [];
    for (var start = 0; start < items.length; start += MAX_ITEMS_PER_REQUEST) {
      chunks.push(items.slice(start, start + MAX_ITEMS_PER_REQUEST));
    }
    // Xóa bản khách đã gửi xong; bản mới hơn được ghi vào trong lúc gửi thì giữ lại cho lần sau
    function dropMerged(postIds) {
      postIds.forEach(function (id) {
        var now = readGuest(id);
        if (now && now.updatedAt === sentAt[id]) {
          localStorage.removeItem(PROGRESS_KEY + id);
          merged++;
        }
      });
    }

    return chunks.reduce(function (chain, chunk) {
      return chain.then(function () {
        return request("/progress", { method: "PUT", body: { items: chunk } }).then(function (data) {
          dropMerged(((data && data.items) || []).map(function (result) { return result.postId; }));
        }, function (error) {
          // Lỗi không thể khỏi khi gửi lại: bỏ để không gộp lặp mỗi lần mở trang; lỗi khác thì dừng, lần sau gộp tiếp
          if (!isPermanentError(error)) throw error;
          dropMerged(chunk.map(function (item) { return item.postId; }));
        });
      });
    }, Promise.resolve()).then(function () {
      return { merged: merged };
    }, function (error) {
      return { merged: merged, error: error };
    });
  }

  // Đăng nhập tài khoản khác: hàng chờ của tài khoản cũ (hết phiên chưa kịp gửi) bị xóa
  function dropOtherOutboxes(userId) {
    keysWithPrefix(OUTBOX_KEY).forEach(function (key) {
      if (key !== OUTBOX_KEY + userId) localStorage.removeItem(key);
    });
  }

  // Lọc + chia trang tại chỗ (khách), cùng luật với GET /progress
  function localList(entries, status, page, limit) {
    var summary = {
      total: entries.length,
      watching: entries.filter(isWatching).length,
      done: entries.filter(isWatched).length,
    };
    var filtered = status === "watching" ? entries.filter(isWatching)
      : status === "done" ? entries.filter(isWatched)
      : entries;
    var items = filtered.slice((page - 1) * limit, page * limit).map(function (entry) {
      return Object.assign({ thumbnailUrl: null, ownerName: "", subjectLabel: null, grade: null }, entry);
    });
    return {
      items: items,
      pagination: { page: page, limit: limit, total: filtered.length, totalPages: Math.ceil(filtered.length / limit) },
      summary: summary,
    };
  }

  // Lịch sử xem: Promise { items, pagination, summary }.
  // Mỗi item = value + id, thumbnailUrl, ownerName, subjectLabel, grade.
  // Khách: đọc localStorage. Đã đăng nhập: gửi hàng chờ trước rồi GET /progress (lỗi thì reject).
  function fetchProgressList(options) {
    options = options || {};
    var status = ["watching", "done", "all"].indexOf(options.status) >= 0 ? options.status : "all";
    var page = options.page > 0 ? Math.floor(options.page) : 1;
    var limit = options.limit > 0 ? Math.min(50, Math.floor(options.limit)) : 12;

    if (!sessionUserId()) return Promise.resolve(localList(guestEntries(), status, page, limit));

    return flushProgress().then(function () {
      return request("/progress", { query: { status: status, page: page, limit: limit } });
    }).then(function (data) {
      var items = (data.items || []).map(function (item) {
        var post = item.post || {};
        var value = fromServer(item, { title: post.title || "", subject: post.subject || "khac" });
        rememberProgress(item.postId, item, { title: value.title, subject: value.subject });
        return Object.assign({
          id: item.postId,
          thumbnailUrl: post.thumbnailUrl || null,
          ownerName: (post.owner && post.owner.name) || "",
          subjectLabel: post.subjectLabel || null,
          grade: post.grade == null ? null : post.grade,
          durationSec: post.durationSec == null ? null : post.durationSec,
        }, value);
      });
      return { items: items, pagination: data.pagination, summary: data.summary };
    });
  }

  // Xóa 1 video khỏi lịch sử. Khách: localStorage. Đã đăng nhập: DELETE /progress/:id.
  function removeProgress(id) {
    localStorage.removeItem(PROGRESS_KEY + id);
    var userId = sessionUserId();
    if (!userId) return Promise.resolve();
    var outbox = readOutbox(userId);
    delete outbox[id];
    writeOutbox(userId, outbox);
    remembered[id] = null;
    return request("/progress/" + encodeURIComponent(id), { method: "DELETE" });
  }

  // Xóa toàn bộ lịch sử xem. Khách: localStorage. Đã đăng nhập: DELETE /progress.
  function clearProgress() {
    keysWithPrefix(PROGRESS_KEY).forEach(function (key) { localStorage.removeItem(key); });
    var userId = sessionUserId();
    if (!userId) return Promise.resolve();
    localStorage.removeItem(OUTBOX_KEY + userId);
    remembered = {};
    return request("/progress", { method: "DELETE" });
  }

  // Người dùng bấm "Đăng xuất": gửi nốt hàng chờ khi token còn dùng được (keepalive, kịp cả khi trang chuyển đi),
  // rồi xóa token, hàng chờ của tài khoản và tiến độ khách: máy dùng chung không lộ lịch sử người trước.
  // (Hết phiên thì chỉ gọi logout(): hàng chờ giữ theo userId để lần sau đăng nhập lại gửi tiếp.)
  function signOut() {
    var userId = sessionUserId();
    if (userId) {
      flushProgress({ keepalive: true });
      localStorage.removeItem(OUTBOX_KEY + userId);
    }
    clearTimeout(flushTimer);
    flushTimer = null;
    keysWithPrefix(PROGRESS_KEY).forEach(function (key) { localStorage.removeItem(key); });
    remembered = {};
    logout();
  }

  // Mỗi lần mở trang (đã đăng nhập): gộp tiến độ khách, gửi hàng chờ còn sót
  function syncProgressOnLoad() {
    if (!sessionUserId()) return;
    mergeGuest().then(function () { return flushProgress(); });
  }

  /* ---------- Hỏi đáp theo bài đăng (/chat) ----------
     API: social-media/docs/public-api.md mục 5. Realtime (Ably) nằm ở assets/js/realtime.js,
     nạp khi trang cần bằng KTL.loadRealtime(). */

  var CHAT_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
  var BADGE_EVERY_MS = 2 * 60 * 1000;
  var badgeAt = 0;
  var badgeTimer = null;

  function chatRequest(path, options) {
    return request("/chat" + path, options);
  }

  function postPath(postId, rest) {
    return "/posts/" + encodeURIComponent(postId) + rest;
  }

  function messagePath(messageId, rest) {
    return "/messages/" + encodeURIComponent(messageId) + (rest || "");
  }

  // Số trên biểu tượng "Tin nhắn" ở thanh đầu trang: số phòng có tin chưa đọc (không tính phòng tắt thông báo)
  function setBadge(count) {
    document.querySelectorAll('a[href="tin-nhan.html"] .count').forEach(function (badge) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.style.display = count > 0 ? "" : "none";
    });
  }

  // Khách: ẩn số. Lỗi mạng: giữ số cũ.
  function refreshBadge() {
    badgeAt = Date.now();
    if (!getUser()) {
      setBadge(0);
      return Promise.resolve(0);
    }
    return chatRequest("/unread").then(
      function (data) {
        setBadge(data.unreadRooms || 0);
        return data.unreadRooms || 0;
      },
      function () { return null; }
    );
  }

  // Mở trang, mỗi 2 phút khi tab đang hiện, và khi quay lại tab sau hơn 2 phút
  function startBadge() {
    setBadge(0); // bỏ số mẫu trong HTML trước khi có số thật
    refreshBadge();
    clearInterval(badgeTimer);
    badgeTimer = setInterval(function () {
      if (document.visibilityState === "visible") refreshBadge();
    }, BADGE_EVERY_MS);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && Date.now() - badgeAt >= BADGE_EVERY_MS) refreshBadge();
    });
  }

  var chat = {
    EMOJIS: CHAT_EMOJIS,
    // query: { before, after, limit } → { items, hasMore, pinned, room, me }
    messages: function (postId, query) {
      return chatRequest(postPath(postId, "/messages"), { query: query });
    },
    send: function (postId, content, replyToId) {
      return chatRequest(postPath(postId, "/messages"), {
        method: "POST",
        body: { content: content, replyToId: replyToId || undefined },
      });
    },
    remove: function (messageId) {
      return chatRequest(messagePath(messageId), { method: "DELETE" });
    },
    react: function (messageId, emoji, on) {
      return chatRequest(messagePath(messageId, "/reactions"), { method: "PUT", body: { emoji: emoji, on: on } });
    },
    pin: function (messageId, pinned) {
      return chatRequest(messagePath(messageId, "/pin"), { method: "PUT", body: { pinned: pinned } });
    },
    blockAuthor: function (messageId, blocked) {
      return chatRequest(messagePath(messageId, "/block-author"), { method: "PUT", body: { blocked: blocked } });
    },
    // input: { following?, muted? }
    membership: function (postId, input) {
      return chatRequest(postPath(postId, "/membership"), { method: "PUT", body: input });
    },
    read: function (postId) {
      return chatRequest(postPath(postId, "/read"), { method: "POST", body: {} });
    },
    // query: { filter: "all" | "unread" | "mine", page, limit }
    inbox: function (query) {
      return chatRequest("/inbox", { query: query });
    },
    unread: function () {
      return chatRequest("/unread");
    },
    realtimeToken: function (postId) {
      return chatRequest("/realtime-token", { method: "POST", body: { postId: postId } });
    },
    refreshBadge: refreshBadge,
  };

  // Nạp 1 file JS (một lần cho mỗi src)
  var scriptPromises = {};
  function loadScript(src) {
    if (!scriptPromises[src]) {
      scriptPromises[src] = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = src;
        script.async = true;
        script.onload = function () { resolve(); };
        script.onerror = function () {
          delete scriptPromises[src];
          reject(new Error("Không tải được " + src));
        };
        document.head.appendChild(script);
      });
    }
    return scriptPromises[src];
  }

  // KTL.realtime (assets/js/realtime.js). SDK Ably chỉ được tải khi thật sự kết nối.
  function loadRealtime() {
    if (window.KTL && window.KTL.realtime) return Promise.resolve(window.KTL.realtime);
    return loadScript("assets/js/realtime.js").then(function () { return window.KTL.realtime; });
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
      setBadge(0); // khách / vừa hết phiên: không có số tin chưa đọc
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
      // Người dùng tự đăng xuất: gửi nốt tiến độ xem rồi dọn khỏi trình duyệt
      logoutLink.addEventListener("click", function () {
        signOut();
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
    signOut: signOut,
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
    loadScript: loadScript,
    loadRealtime: loadRealtime,
    chat: chat,
    progress: {
      WATCHED_RATIO: WATCHED_RATIO,
      get: getProgress,
      remember: rememberProgress,
      save: saveProgress,
      flush: flushProgress,
      fetchList: fetchProgressList,
      remove: removeProgress,
      clear: clearProgress,
      mergeGuest: mergeGuest,
      ratio: progressRatio,
      isWatched: isWatched,
    },
  };

  function onReady() {
    renderUserMenu();
    startBadge();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady);
  } else {
    onReady();
  }

  syncProgressOnLoad();
})();
