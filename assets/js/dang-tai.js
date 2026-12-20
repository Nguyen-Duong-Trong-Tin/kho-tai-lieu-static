/*
 * Trang đăng tài liệu & video (dang-tai.html).
 * Phần tải tệp: chọn loại, kéo thả, tải thẳng lên kho có %, hủy tệp, dung lượng đã dùng.
 * Trạng thái giữ trong object state (bước FE-3 dùng khi bấm Đăng).
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  if (!KTL.requireLogin()) return;

  var MAX_ATTACHMENTS = 3;

  // Tên dễ đọc cho nhóm định dạng (chữ gợi ý trên thẻ chọn loại)
  var FORMAT_GROUPS = {
    pdf: "PDF", doc: "Word", docx: "Word", ppt: "PowerPoint", pptx: "PowerPoint",
    xls: "Excel", xlsx: "Excel", jpg: "ảnh", jpeg: "ảnh", png: "ảnh", webp: "ảnh",
    mp4: "MP4", webm: "WebM",
  };

  var form = document.querySelector(".upload-form");
  var typeDoc = document.getElementById("type-doc");
  var typeVideo = document.getElementById("type-video");
  var usageBox = document.getElementById("upload-usage");

  // Mỗi tệp: { file, purpose, status: "preparing" | "uploading" | "done" | "error",
  //           key, task, percent, etaSeconds, error, row }
  var state = {
    kind: typeVideo.checked ? "video" : "document",
    main: null,
    attachments: [],
    durationSec: null,
    config: null,
  };

  var zones = {
    main: {
      dropzone: document.getElementById("main-dropzone"),
      input: document.getElementById("main-file"),
      error: document.getElementById("main-error"),
      list: document.getElementById("main-list"),
    },
    attach: {
      dropzone: document.getElementById("attach-dropzone"),
      input: document.getElementById("attach-file"),
      error: document.getElementById("attach-error"),
      list: document.getElementById("attach-list"),
    },
  };

  /* ---------- Tiện ích ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    return el("i", "i i-" + name);
  }

  function extOf(name) {
    var dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  }

  function mainPurpose() {
    return state.kind === "video" ? "video" : "document";
  }

  function maxBytes(purpose) {
    return Math.floor(state.config.limits[purpose] * 1024 * 1024);
  }

  // "còn khoảng 2 phút"
  function etaText(seconds) {
    if (seconds == null) return "";
    if (seconds < 60) return "còn khoảng " + Math.max(5, Math.ceil(seconds / 5) * 5) + " giây";
    if (seconds < 3600) return "còn khoảng " + Math.ceil(seconds / 60) + " phút";
    var hours = Math.floor(seconds / 3600);
    var minutes = Math.ceil((seconds % 3600) / 60);
    return "còn khoảng " + hours + " giờ" + (minutes ? " " + minutes + " phút" : "");
  }

  // Lỗi từ server / mạng → câu tiếng Việt dễ hiểu
  function errorMessage(error) {
    var message = (error && error.message) || "";
    var status = error && error.status;
    if (status === 401) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    if (status === 403 && /not allowed to upload/i.test(message)) return "Tài khoản của bạn chưa được phép đăng tài liệu.";
    if (status === 413 && /quota exceeded/i.test(message)) {
      var used = message.match(/used (.+) of (.+)$/i);
      return "Bạn đã dùng hết dung lượng được cấp" + (used ? " (" + used[1] + " / " + used[2] + ")" : "") + ". Hãy xóa bớt bài cũ.";
    }
    if (status === 413 && /storage is full/i.test(message)) return "Kho lưu trữ đã đầy, vui lòng liên hệ quản trị viên.";
    if (status === 413) return "Tệp quá lớn.";
    if (status === 400 && /file type/i.test(message)) return "Định dạng tệp không được hỗ trợ.";
    if (status === 503) return "Máy chủ đang bận, vui lòng thử lại sau.";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.";
    if (status === 403) return "Kho lưu trữ từ chối tệp, vui lòng thử lại.";
    if (!status && /failed to fetch|network/i.test(message)) return "Mất kết nối mạng, vui lòng thử lại.";
    return message || "Có lỗi xảy ra, vui lòng thử lại.";
  }

  function showError(zone, message) {
    zone.error.textContent = message || "";
    zone.error.hidden = !message;
  }

  /* ---------- Cấu hình: định dạng, dung lượng ---------- */

  function formatList(exts) {
    return exts.map(function (ext) { return ext.toUpperCase(); }).join(", ");
  }

  function friendlyFormats(exts) {
    var names = [];
    exts.forEach(function (ext) {
      var name = FORMAT_GROUPS[ext] || ext.toUpperCase();
      if (names.indexOf(name) < 0) names.push(name);
    });
    return names.join(", ");
  }

  function acceptOf(exts) {
    return exts.map(function (ext) { return "." + ext; }).join(",");
  }

  function applyConfig(config) {
    var f = config.formats;
    var limit = function (purpose) { return KTL.formatBytes(maxBytes(purpose)); };
    // Trên thẻ chọn loại: chỉ xuống dòng sau dấu "·", "tối đa 50 MB" luôn nằm trọn 1 dòng (khoảng trắng không ngắt)
    var cardLimit = function (purpose) { return "\u00a0· tối\u00a0đa\u00a0" + limit(purpose).replace(" ", "\u00a0"); };

    document.getElementById("type-doc-hint").textContent = friendlyFormats(f.document) + cardLimit("document");
    document.getElementById("type-video-hint").textContent = friendlyFormats(f.video) + cardLimit("video") + ", kèm tài liệu";
    document.getElementById("doc-formats").textContent = "Hỗ trợ " + formatList(f.document) + " · tối đa " + limit("document");
    document.getElementById("video-formats").textContent = "Hỗ trợ " + formatList(f.video) + " · tối đa " + limit("video");
    document.getElementById("attach-formats").textContent = formatList(f.attachment) + " · tối đa " + limit("attachment") + " mỗi tệp";
    document.getElementById("attach-limit").textContent = "(không bắt buộc, tối đa " + MAX_ATTACHMENTS + " tệp)";
    zones.attach.input.accept = acceptOf(f.attachment);
    updateMainAccept();
  }

  function updateMainAccept() {
    if (state.config) zones.main.input.accept = acceptOf(state.config.formats[mainPurpose()]);
  }

  function setZonesEnabled(enabled) {
    [zones.main, zones.attach].forEach(function (zone) {
      zone.input.disabled = !enabled;
      zone.dropzone.classList.toggle("is-disabled", !enabled);
    });
  }

  /* ---------- Dung lượng đã dùng ---------- */

  function refreshUsage() {
    KTL.request("/uploads/usage")
      .then(function (usage) {
        usageBox.textContent = usage.quotaBytes == null
          ? "Đã dùng " + KTL.formatBytes(usage.usedBytes)
          : "Đã dùng " + KTL.formatBytes(usage.usedBytes) + " / " + KTL.formatBytes(usage.quotaBytes);
        usageBox.hidden = false;
      })
      .catch(function () { usageBox.hidden = true; });
  }

  /* ---------- Dòng tệp trong danh sách ---------- */

  // Dòng chữ dưới tên tệp: "2,4 MB · đang tải lên 64% · còn khoảng 2 phút"
  function statusText(item) {
    var size = KTL.formatBytes(item.file.size);
    if (item.status === "preparing") return size + " · đang chuẩn bị...";
    if (item.status === "done") return size + " · đã tải lên";
    if (item.status === "error") return item.error || "Tải lên thất bại";
    if (item.percent >= 100) return size + " · đang hoàn tất...";
    var parts = [size, "đang tải lên " + (item.percent || 0) + "%"];
    var eta = etaText(item.etaSeconds);
    if (eta) parts.push(eta);
    return parts.join(" · ");
  }

  function barValue(item) {
    return (item.status === "done" ? 100 : item.status === "uploading" ? item.percent || 0 : 0) + "%";
  }

  // Cập nhật %: chỉ đổi chữ và thanh, không dựng lại nút (dựng lại liên tục thì bấm X không ăn)
  function updateItem(item) {
    if (item.renderedStatus !== item.status) return renderItem(item);
    item.textEl.textContent = statusText(item);
    if (item.barEl) item.barEl.style.setProperty("--value", barValue(item));
  }

  function renderItem(item) {
    var row = item.row;
    item.renderedStatus = item.status;
    row.className = "upload-item" + (item.status === "error" ? " is-error" : "");
    row.replaceChildren();

    row.appendChild(KTL.fileIcon(extOf(item.file.name)));

    var info = el("div");
    info.appendChild(el("b", "", item.file.name));
    item.textEl = info.appendChild(el("small", "", statusText(item)));
    item.barEl = null;
    if (item.status !== "error") {
      var progress = el("div", "progress" + (item.status === "done" ? " success" : ""));
      item.barEl = progress.appendChild(el("span"));
      item.barEl.style.setProperty("--value", barValue(item));
      info.appendChild(progress);
    }
    row.appendChild(info);

    if (item.status === "done") {
      row.appendChild(icon("circle-check")).classList.add("done-icon");
    }
    if (item.status === "error") {
      var retry = el("button", "icon-btn");
      retry.type = "button";
      retry.setAttribute("aria-label", "Thử lại");
      retry.title = "Thử lại";
      retry.appendChild(icon("rotate-cw"));
      retry.addEventListener("click", function () { startUpload(item); });
      row.appendChild(retry);
    }

    var remove = el("button", "icon-btn");
    remove.type = "button";
    remove.setAttribute("aria-label", item.status === "done" ? "Xóa tệp" : "Hủy");
    remove.title = item.status === "done" ? "Xóa tệp" : "Hủy";
    remove.appendChild(icon("x"));
    remove.addEventListener("click", function () { removeItem(item); });
    row.appendChild(remove);
  }

  /* ---------- Tải lên, hủy ---------- */

  function startUpload(item) {
    // Phiên đăng nhập đã hết (lỗi 401 trước đó): đưa sang trang đăng nhập rồi quay lại
    if (!KTL.requireLogin()) return;
    item.status = "preparing";
    item.error = null;
    item.percent = 0;
    item.etaSeconds = null;
    item.key = null;
    renderItem(item);

    item.task = KTL.uploadFile(item.file, item.purpose, function (progress) {
      if (item.removed) return;
      item.status = "uploading";
      item.percent = progress.percent;
      item.etaSeconds = progress.etaSeconds;
      updateItem(item);
    });

    item.task.promise.then(
      function (result) {
        if (item.removed) return;
        item.status = "done";
        item.key = result.key;
        item.task = null;
        renderItem(item);
        refreshUsage();
        fireChange();
      },
      function (error) {
        if (item.removed || error.name === "AbortError") return;
        item.status = "error";
        item.error = errorMessage(error);
        item.task = null;
        renderItem(item);
        fireChange();
      }
    );
    fireChange();
  }

  function addItem(file, purpose, zone) {
    var item = { file: file, purpose: purpose, zone: zone, status: "preparing", row: el("div", "upload-item") };
    zone.list.appendChild(item.row);
    startUpload(item);
    return item;
  }

  // Hủy 1 tệp: đang tải thì dừng (api.js tự trả lại dung lượng); đã tải xong thì xóa trên kho.
  function discard(item) {
    item.removed = true;
    item.row.remove();
    if (item.task) {
      item.task.abort();
      return Promise.resolve();
    }
    if (item.status === "done" && item.key) {
      return KTL.cancelUpload(item.key).then(refreshUsage, function (error) {
        // Tệp đã dùng cho bài (409) thì thôi; lỗi khác thì báo cho người dùng biết
        if (error.status !== 409) showError(item.zone, "Không xóa được tệp \"" + item.file.name + "\" trên máy chủ: " + errorMessage(error));
      });
    }
    return Promise.resolve();
  }

  function removeItem(item) {
    if (item === state.main) {
      state.main = null;
      state.durationSec = null;
    } else {
      state.attachments = state.attachments.filter(function (other) { return other !== item; });
    }
    discard(item);
    fireChange();
  }

  function clearAll() {
    if (state.main) discard(state.main);
    state.attachments.forEach(discard);
    state.main = null;
    state.attachments = [];
    state.durationSec = null;
    showError(zones.main, "");
    showError(zones.attach, "");
    fireChange();
  }

  /* ---------- Thời lượng video ---------- */

  // Đọc thời lượng bằng thẻ <video> ẩn; không đọc được thì trả null.
  function readDuration(file) {
    return new Promise(function (resolve) {
      var video = document.createElement("video");
      var url = URL.createObjectURL(file);
      var timer = setTimeout(function () { finish(null); }, 15000);
      function finish(value) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        video.removeAttribute("src");
        resolve(value);
      }
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = function () {
        finish(isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null);
      };
      video.onerror = function () { finish(null); };
      video.src = url;
    });
  }

  /* ---------- Chọn tệp ---------- */

  // Kiểm tra đuôi và dung lượng ở trình duyệt, chưa gọi API. Trả về câu lỗi hoặc "".
  function validate(file, purpose) {
    var exts = state.config.formats[purpose];
    var ext = extOf(file.name);
    if (exts.indexOf(ext) < 0) {
      return "Tệp \"" + file.name + "\" không đúng định dạng. Chỉ nhận " + formatList(exts) + ".";
    }
    if (file.size <= 0) return "Tệp \"" + file.name + "\" rỗng.";
    if (file.size > maxBytes(purpose)) {
      return "Tệp \"" + file.name + "\" (" + KTL.formatBytes(file.size) + ") vượt quá " + KTL.formatBytes(maxBytes(purpose)) + ".";
    }
    return "";
  }

  function pickMain(files) {
    var zone = zones.main;
    showError(zone, "");
    if (!files.length) return;
    if (files.length > 1) return showError(zone, "Mỗi lần chỉ chọn 1 tệp.");

    var file = files[0];
    var purpose = mainPurpose();
    var problem = validate(file, purpose);
    if (problem) return showError(zone, problem);

    if (state.main && !confirm("Thay tệp \"" + state.main.file.name + "\" bằng \"" + file.name + "\"?")) return;
    if (state.main) discard(state.main);

    state.durationSec = null;
    state.main = addItem(file, purpose, zone);
    if (purpose === "video") {
      var item = state.main;
      readDuration(file).then(function (seconds) {
        if (state.main === item) state.durationSec = seconds;
      });
    }
  }

  function pickAttachments(files) {
    var zone = zones.attach;
    showError(zone, "");
    if (!files.length) return;
    if (state.attachments.length + files.length > MAX_ATTACHMENTS) {
      return showError(zone, "Tối đa " + MAX_ATTACHMENTS + " tài liệu kèm video.");
    }
    for (var i = 0; i < files.length; i++) {
      var problem = validate(files[i], "attachment");
      if (problem) return showError(zone, problem);
    }
    for (var j = 0; j < files.length; j++) {
      state.attachments.push(addItem(files[j], "attachment", zone));
    }
  }

  function setupZone(zone, onFiles) {
    zone.input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(zone.input.files || []);
      zone.input.value = ""; // chọn lại đúng tệp đó vẫn nhận
      if (state.config) onFiles(files);
    });

    zone.dropzone.addEventListener("dragover", function (event) {
      event.preventDefault();
      if (!zone.input.disabled) zone.dropzone.classList.add("is-dragover");
    });
    zone.dropzone.addEventListener("dragleave", function (event) {
      if (!zone.dropzone.contains(event.relatedTarget)) zone.dropzone.classList.remove("is-dragover");
    });
    zone.dropzone.addEventListener("drop", function (event) {
      event.preventDefault();
      zone.dropzone.classList.remove("is-dragover");
      if (zone.input.disabled || !state.config) return;
      onFiles(Array.prototype.slice.call(event.dataTransfer.files || []));
    });
  }

  // Thả tệp lệch ra ngoài ô thì trình duyệt không mở tệp đó (mất trang đang điền)
  window.addEventListener("dragover", function (event) { event.preventDefault(); });
  window.addEventListener("drop", function (event) { event.preventDefault(); });

  /* ---------- Loại nội dung ---------- */

  function onTypeChange() {
    var next = typeVideo.checked ? "video" : "document";
    if (next === state.kind) return;

    var hasFiles = state.main || state.attachments.length;
    if (hasFiles && !confirm("Đổi loại nội dung sẽ hủy các tệp đã chọn. Tiếp tục?")) {
      // Giữ loại cũ
      (state.kind === "video" ? typeVideo : typeDoc).checked = true;
      return;
    }
    clearAll();
    state.kind = next;
    updateMainAccept();
    fireChange();
  }

  /* ---------- Thông báo thay đổi cho phần còn lại của trang (FE-3) ---------- */

  function isBusy() {
    return [state.main].concat(state.attachments).some(function (item) {
      return item && (item.status === "preparing" || item.status === "uploading");
    });
  }

  function fireChange() {
    form.dispatchEvent(new CustomEvent("upload-change", { detail: state }));
  }

  // Còn tệp đang tải hoặc đã tải mà chưa đăng: rời trang thì hỏi lại
  window.addEventListener("beforeunload", function (event) {
    if (isBusy() || state.main || state.attachments.length) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  // Chưa làm phần Đăng (FE-3): chặn Enter gửi form làm tải lại trang
  form.addEventListener("submit", function (event) { event.preventDefault(); });

  /* ---------- Khởi động ---------- */

  setupZone(zones.main, pickMain);
  setupZone(zones.attach, pickAttachments);
  typeDoc.addEventListener("change", onTypeChange);
  typeVideo.addEventListener("change", onTypeChange);
  setZonesEnabled(false);

  KTL.getUploadConfig()
    .then(function (config) {
      if (!config.storageConfigured) throw Object.assign(new Error("storage"), { status: 503 });
      state.config = config;
      applyConfig(config);
      setZonesEnabled(true);
      refreshUsage();
    })
    .catch(function (error) {
      showError(zones.main, "Chưa tải được cấu hình đăng tệp: " + errorMessage(error) + " Hãy tải lại trang.");
    });

  // Cho FE-3 và để kiểm tra trên Console
  KTL.uploadState = state;
  KTL.uploadIsBusy = isBusy;
})();
