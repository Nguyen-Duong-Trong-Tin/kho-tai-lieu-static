/*
 * Trang đăng tài liệu & video (dang-tai.html).
 * - Tải tệp: chọn loại, kéo thả, tải thẳng lên kho có %, hủy tệp, dung lượng đã dùng.
 *   Trạng thái tệp giữ trong object state.
 * - Đăng: thông tin bài (tiêu đề, môn, lớp, thẻ...), quyền xem, nút Đăng / Lưu nháp,
 *   các bước trên stepper, card "Bài đăng của tôi".
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  if (!KTL.requireLogin()) return;

  var MAX_ATTACHMENTS = 3;
  var MAX_TAGS = 10;
  var MAX_TAG_LENGTH = 30;
  var MAX_TITLE_LENGTH = 200;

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

  // Các ô thông tin, quyền xem, nút đăng
  var fields = {
    title: document.getElementById("up-title"),
    description: document.getElementById("up-desc"),
    subject: document.getElementById("up-subject"),
    grade: document.getElementById("up-grade"),
    docType: document.getElementById("up-doctype"),
    hasAnswer: document.getElementById("up-has-answer"),
    tagBox: document.getElementById("tag-box"),
    tagInput: document.getElementById("up-tag"),
    tagError: document.getElementById("tag-error"),
    attachPick: document.getElementById("attach-pick"),
    attachSelect: document.getElementById("up-attach"),
    accessPublic: document.getElementById("access-public"),
    accessPrivate: document.getElementById("access-private"),
    allowDownload: document.getElementById("allow-download"),
    allowQuestions: document.getElementById("allow-questions"),
    publish: document.getElementById("publish"),
    draft: document.getElementById("save-draft"),
    status: document.getElementById("publish-status"),
    stepper: document.getElementById("stepper"),
    myPosts: document.getElementById("my-posts"),
    modal: document.getElementById("sent-modal"),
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

  // Khai cả đuôi lẫn MIME (vd ".mp4,video/mp4"): điện thoại mở đúng thư viện ảnh / video thay vì trình quản lý tệp.
  // Đuôi tệp vẫn được kiểm tra lại trước khi tải lên.
  var MIME_TYPES = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp4: "video/mp4",
    webm: "video/webm",
  };

  function acceptOf(exts) {
    var list = [];
    exts.forEach(function (ext) {
      list.push("." + ext);
      var mime = MIME_TYPES[ext];
      if (mime && list.indexOf(mime) < 0) list.push(mime);
    });
    return list.join(",");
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

    fillOptions(fields.subject, config.subjects);
    fillOptions(fields.grade, config.grades);
    fillOptions(fields.docType, config.docTypes);
  }

  // Thêm <option> sau dòng đầu ("Chọn môn" / "Không chọn")
  function fillOptions(select, options) {
    while (select.options.length > 1) select.remove(1);
    (options || []).forEach(function (option) {
      select.add(new Option(option.label, String(option.value)));
    });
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

  // Tạo dòng cho tệp. Người gọi ghi tệp vào state trước rồi mới startUpload,
  // để mọi lần cập nhật (nút Đăng, tiêu đề...) đều thấy tệp này
  function newItem(file, purpose, zone) {
    var item = { file: file, purpose: purpose, zone: zone, status: "preparing", row: el("div", "upload-item") };
    zone.list.appendChild(item.row);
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
        // Tệp đã dùng cho bài (409) hoặc server đã xóa (404) thì thôi; lỗi khác thì báo cho người dùng biết
        if (error.status !== 409 && error.status !== 404) showError(item.zone, "Không xóa được tệp \"" + item.file.name + "\" trên máy chủ: " + errorMessage(error));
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
    var item = state.main = newItem(file, purpose, zone);
    startUpload(item);
    if (purpose === "video") {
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
      var item = newItem(files[j], "attachment", zone);
      state.attachments.push(item);
      startUpload(item);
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

  /* ---------- Trạng thái tệp ---------- */

  function allItems() {
    return (state.main ? [state.main] : []).concat(state.attachments);
  }

  function isBusy() {
    return allItems().some(function (item) {
      return item.status === "preparing" || item.status === "uploading";
    });
  }

  // Tệp đổi trạng thái (chọn, tải xong, lỗi, xóa): cập nhật tiêu đề, ô tài liệu kèm, stepper, nút đăng
  function fireChange() {
    postError = "";
    syncTitle();
    renderAttachPick();
    refreshForm();
    form.dispatchEvent(new CustomEvent("upload-change", { detail: state }));
  }

  // Còn tệp đang tải hoặc đã tải mà chưa đăng: rời trang thì hỏi lại
  window.addEventListener("beforeunload", function (event) {
    if (allItems().length) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  /* ---------- Tiêu đề ---------- */

  // true = tiêu đề đang là tên tệp tự điền (người dùng chưa gõ gì), đổi tệp thì đổi theo
  var titleIsAuto = true;

  // "de_thi_thu (ban 2).pdf" → "de thi thu (ban 2)"
  function titleFromFileName(name) {
    var dot = name.lastIndexOf(".");
    var base = dot > 0 ? name.slice(0, dot) : name;
    return base.replace(/_/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH);
  }

  function syncTitle() {
    if (!titleIsAuto) return;
    fields.title.value = state.main ? titleFromFileName(state.main.file.name) : "";
  }

  /* ---------- Thẻ ---------- */

  var tags = [];

  function showTagError(message) {
    fields.tagError.textContent = message || "";
    fields.tagError.hidden = !message;
  }

  // Giống server: bỏ khoảng trắng thừa, viết thường, không trùng
  function addTags(text) {
    var problem = "";
    String(text || "").split(",").forEach(function (part) {
      var tag = part.trim().toLowerCase().replace(/\s+/g, " ");
      if (!tag || tags.indexOf(tag) >= 0) return;
      if (tag.length > MAX_TAG_LENGTH) { problem = "Mỗi thẻ tối đa " + MAX_TAG_LENGTH + " ký tự."; return; }
      if (tags.length >= MAX_TAGS) { problem = "Tối đa " + MAX_TAGS + " thẻ."; return; }
      tags.push(tag);
    });
    showTagError(problem);
    renderTags();
  }

  function removeTag(tag) {
    tags = tags.filter(function (other) { return other !== tag; });
    showTagError("");
    renderTags();
    fields.tagInput.focus();
  }

  function renderTags() {
    Array.prototype.slice.call(fields.tagBox.querySelectorAll(".tag")).forEach(function (chip) { chip.remove(); });
    tags.forEach(function (tag) {
      var chip = el("span", "tag", tag);
      var remove = el("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "Xóa thẻ " + tag);
      remove.appendChild(icon("x"));
      remove.addEventListener("click", function () { removeTag(tag); });
      chip.appendChild(remove);
      fields.tagBox.insertBefore(chip, fields.tagInput);
    });
    fields.tagInput.placeholder = tags.length >= MAX_TAGS ? "Đã đủ " + MAX_TAGS + " thẻ" : tags.length ? "Thêm thẻ..." : "VD: thptqg";
  }

  // Thẻ đang gõ dở (chưa bấm Enter) cũng được tính
  function commitTagInput() {
    if (fields.tagInput.value.trim()) addTags(fields.tagInput.value);
    fields.tagInput.value = "";
  }

  fields.tagInput.addEventListener("keydown", function (event) {
    if (event.isComposing) return; // đang gõ dấu bằng bộ gõ
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commitTagInput();
    } else if (event.key === "Backspace" && !fields.tagInput.value && tags.length) {
      removeTag(tags[tags.length - 1]);
    }
  });
  // Dán "a, b, c" thì tách thành nhiều thẻ, phần sau dấu phẩy cuối giữ lại để gõ tiếp
  fields.tagInput.addEventListener("input", function () {
    var value = fields.tagInput.value;
    var last = value.lastIndexOf(",");
    if (last < 0) return;
    addTags(value.slice(0, last));
    fields.tagInput.value = value.slice(last + 1).trimStart();
  });
  fields.tagInput.addEventListener("blur", commitTagInput);
  fields.tagBox.addEventListener("click", function (event) {
    if (event.target === fields.tagBox) fields.tagInput.focus();
  });

  /* ---------- Tài liệu hiển thị kèm video ---------- */

  // Liệt kê tài liệu kèm đã tải xong; giữ lựa chọn cũ nếu tệp đó vẫn còn
  function renderAttachPick() {
    var select = fields.attachSelect;
    var selected = select.value;
    var ready = state.attachments.filter(function (item) { return item.status === "done"; });
    select.replaceChildren();
    ready.forEach(function (item) {
      select.add(new Option(item.file.name + " (vừa tải lên)", item.key));
    });
    if (ready.some(function (item) { return item.key === selected; })) select.value = selected;
    fields.attachPick.hidden = state.kind !== "video" || !ready.length;
  }

  /* ---------- Stepper, nút đăng ---------- */

  var posting = false;
  var postError = "";
  var configFailed = false;

  function missingInfo() {
    var missing = [];
    if (!fields.title.value.trim()) missing.push("tiêu đề");
    if (!fields.subject.value) missing.push("môn");
    return missing;
  }

  // Lý do chưa đăng được; "" = đăng được
  function blocker() {
    if (!state.config) return configFailed ? "Chưa tải được cấu hình, hãy tải lại trang." : "Đang tải...";
    if (!state.main) return "Chọn " + (state.kind === "video" ? "video" : "tài liệu") + " để đăng.";
    if (isBusy()) return "Đợi tệp tải lên xong...";
    if (allItems().some(function (item) { return item.status === "error"; })) {
      return "Có tệp tải lên bị lỗi: bấm Thử lại hoặc xóa tệp đó.";
    }
    var missing = missingInfo();
    if (missing.length) return "Còn thiếu: " + missing.join(", ") + ".";
    return "";
  }

  function filesReady() {
    return allItems().length > 0 && allItems().every(function (item) { return item.status === "done"; });
  }

  // 1 Chọn loại → 2 Tải tệp lên → 3 Thông tin → 4 Đăng. Bước xong có dấu tích, bước đầu tiên chưa xong là bước hiện tại.
  function updateStepper() {
    var done = [Boolean(state.main), filesReady()];
    done.push(done[1] && !missingInfo().length, false);
    var current = done.indexOf(false);
    Array.prototype.forEach.call(fields.stepper.children, function (step, index) {
      step.classList.toggle("done", done[index]);
      step.classList.toggle("current", index === current);
      var badge = step.querySelector("span");
      if (done[index]) badge.replaceChildren(icon("check"));
      else badge.textContent = String(index + 1);
    });
  }

  function refreshForm() {
    var reason = posting ? "Đang đăng..." : blocker();
    fields.publish.disabled = fields.draft.disabled = Boolean(reason);
    var message = posting ? reason : postError || reason;
    fields.status.textContent = message;
    fields.status.classList.toggle("is-error", !posting && Boolean(postError));
    updateStepper();
  }

  // Sửa bất kỳ ô nào: bỏ lỗi đăng cũ, tính lại nút / stepper
  function onFieldChange(event) {
    if (event.target === fields.title) titleIsAuto = !fields.title.value.trim();
    postError = "";
    refreshForm();
  }

  /* ---------- Đăng bài ---------- */

  function visibility() {
    return fields.accessPrivate.checked ? "private" : "public";
  }

  // Body cho POST /posts (docs/public-api.md của social-media)
  function buildBody(visibilityValue) {
    var body = {
      kind: state.kind,
      title: fields.title.value.trim(),
      description: fields.description.value.trim(),
      subject: fields.subject.value,
      grade: fields.grade.value ? Number(fields.grade.value) : null,
      tags: tags.slice(),
      visibility: visibilityValue,
      allowDownload: fields.allowDownload.checked,
      allowQuestions: fields.allowQuestions.checked,
      file: { key: state.main.key, name: state.main.file.name },
    };
    if (state.kind === "document") {
      body.docType = fields.docType.value || null;
      body.hasAnswer = fields.hasAnswer.checked;
    } else {
      // Tài liệu chọn ở ô "Tài liệu hiển thị kèm video" đứng đầu
      var first = fields.attachSelect.value;
      body.attachments = state.attachments
        .slice()
        .sort(function (a, b) { return (b.key === first) - (a.key === first); })
        .map(function (item) { return { key: item.key, name: item.file.name }; });
      body.durationSec = state.durationSec;
    }
    return body;
  }

  // Lỗi khi đăng → câu tiếng Việt, 400 thì nêu trường sai
  function postErrorMessage(error) {
    var message = (error && error.message) || "";
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi tải tệp lên lần nữa.";
    if (error.status === 400) {
      if (/^title/.test(message)) return "Tiêu đề phải từ 1 đến " + MAX_TITLE_LENGTH + " ký tự.";
      if (/^description/.test(message)) return "Mô tả tối đa 5000 ký tự.";
      if (/^subject/.test(message)) return "Hãy chọn môn.";
      if (/^grade/.test(message)) return "Lớp không hợp lệ, hãy chọn lại.";
      if (/^docType/.test(message)) return "Loại tài liệu không hợp lệ, hãy chọn lại.";
      if (/^tags must have/.test(message)) return "Tối đa " + MAX_TAGS + " thẻ.";
      if (/^each tag/.test(message)) return "Mỗi thẻ tối đa " + MAX_TAG_LENGTH + " ký tự.";
      if (/upload again|only be used once/i.test(message)) {
        return "Có tệp không còn dùng được (hết hạn hoặc đã đăng ở bài khác). Hãy xóa tệp đó rồi tải lên lại.";
      }
      return "Thông tin chưa đúng: " + message;
    }
    return errorMessage(error);
  }

  function submit(visibilityValue, isDraft) {
    commitTagInput();
    if (posting || blocker()) return refreshForm();
    if (!KTL.requireLogin()) return; // hết phiên: sang trang đăng nhập

    posting = true;
    postError = "";
    refreshForm();
    KTL.request("/posts", { method: "POST", body: buildBody(visibilityValue) })
      .then(function (post) {
        posting = false;
        onPosted(post, isDraft);
      }, function (error) {
        posting = false;
        postError = postErrorMessage(error);
        refreshForm();
      });
  }

  // Tệp đã thuộc bài đăng: bỏ khỏi trang, không xóa trên kho
  function forgetFiles() {
    allItems().forEach(function (item) {
      item.removed = true;
      item.row.remove();
    });
    state.main = null;
    state.attachments = [];
    state.durationSec = null;
  }

  function resetForm() {
    forgetFiles();
    titleIsAuto = true;
    fields.title.value = "";
    fields.description.value = "";
    fields.subject.value = "";
    fields.grade.value = "";
    fields.docType.value = "";
    fields.hasAnswer.checked = false;
    tags = [];
    fields.tagInput.value = "";
    showTagError("");
    renderTags();
    fields.accessPublic.checked = true;
    fields.allowDownload.checked = true;
    fields.allowQuestions.checked = true;
    showError(zones.main, "");
    showError(zones.attach, "");
    fireChange();
  }

  function detailUrl(post) {
    return (post.kind === "video" ? "xem-bai-giang.html" : "chi-tiet-tai-lieu.html") + "?id=" + encodeURIComponent(post.id);
  }

  function onPosted(post, isDraft) {
    var isPrivate = post.visibility === "private";
    document.getElementById("sent-title").textContent = isDraft ? "Đã lưu nháp!" : "Đã đăng!";
    document.getElementById("sent-text").textContent = isPrivate
      ? "\"" + post.title + "\" được lưu ở chế độ Chỉ mình tôi, người khác không thấy."
      : "\"" + post.title + "\" đã hiện trong kho " + (post.kind === "video" ? "bài giảng" : "tài liệu") + ", học sinh xem được ngay.";
    document.getElementById("sent-view").href = detailUrl(post);
    resetForm();
    fields.modal.showPopover();
    loadMyPosts();
  }

  /* ---------- Bài đăng của tôi ---------- */

  function postRow(post) {
    var row = el("div", "post-row");
    var badge = el("span", post.visibility === "private" ? "badge" : "badge badge-success");
    badge.appendChild(icon(post.visibility === "private" ? "lock" : "globe"));
    badge.appendChild(document.createTextNode(post.visibility === "private" ? "Chỉ mình tôi" : "Công khai"));
    row.appendChild(badge);

    var title = el("b");
    var link = el("a", "", post.title);
    link.href = detailUrl(post);
    title.appendChild(link);
    row.appendChild(title);

    var views = (post.stats && post.stats.views) || 0;
    row.appendChild(el("small", "text-muted", [
      post.kind === "video" ? "Video" : "Tài liệu",
      KTL.formatNumber(views) + " lượt xem",
      KTL.timeAgo(post.createdAt),
    ].filter(Boolean).join(" · ")));
    return row;
  }

  function messageRow(text) {
    var row = el("div", "post-row");
    row.appendChild(el("small", "text-muted", text));
    return row;
  }

  function loadMyPosts() {
    KTL.request("/posts", { query: { mine: 1, limit: 5 } })
      .then(function (data) {
        var items = (data && data.items) || [];
        fields.myPosts.replaceChildren();
        if (!items.length) return fields.myPosts.appendChild(messageRow("Bạn chưa có bài đăng nào."));
        items.forEach(function (post) { fields.myPosts.appendChild(postRow(post)); });
      })
      .catch(function (error) {
        var row = messageRow("Không tải được bài đăng: " + errorMessage(error) + " ");
        var retry = el("button", "link-more", "Thử lại");
        retry.type = "button";
        retry.addEventListener("click", loadMyPosts);
        row.appendChild(retry);
        fields.myPosts.replaceChildren(row);
      });
  }

  /* ---------- Khởi động ---------- */

  setupZone(zones.main, pickMain);
  setupZone(zones.attach, pickAttachments);
  typeDoc.addEventListener("change", onTypeChange);
  typeVideo.addEventListener("change", onTypeChange);
  setZonesEnabled(false);

  form.addEventListener("input", onFieldChange);
  form.addEventListener("change", onFieldChange);
  fields.publish.addEventListener("click", function () { submit(visibility(), false); });
  fields.draft.addEventListener("click", function () { submit("private", true); });
  // Enter trong ô nhập không gửi form (tải lại trang)
  form.addEventListener("submit", function (event) { event.preventDefault(); });
  // Đóng hộp "Đã đăng!" (nút "Đăng bài khác") → lên đầu trang để đăng tiếp
  fields.modal.addEventListener("toggle", function (event) {
    if (event.newState === "closed") window.scrollTo({ top: 0, behavior: "smooth" });
  });

  renderTags();
  refreshForm();
  loadMyPosts();

  KTL.getUploadConfig()
    .then(function (config) {
      if (!config.storageConfigured) throw Object.assign(new Error("storage"), { status: 503 });
      state.config = config;
      applyConfig(config);
      setZonesEnabled(true);
      refreshUsage();
      refreshForm();
    })
    .catch(function (error) {
      configFailed = true;
      showError(zones.main, "Chưa tải được cấu hình đăng tệp: " + errorMessage(error) + " Hãy tải lại trang.");
      refreshForm();
    });

  // Để kiểm tra trên Console
  KTL.uploadState = state;
  KTL.uploadIsBusy = isBusy;
})();
