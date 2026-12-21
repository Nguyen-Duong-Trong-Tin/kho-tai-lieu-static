/*
 * Xem bài giảng (xem-bai-giang.html?id=<id>): GET /posts/:id rồi phát video và điền thông tin.
 * - <video controls preload="metadata" playsinline>: src = fileUrl (link ký sẵn, hạn 6 giờ), poster = thumbnailUrl.
 * - Nhớ phút đã xem (KTL.progress, api.js): đã đăng nhập thì lưu trên tài khoản (xem tiếp ở máy khác được),
 *   khách thì lưu trong trình duyệt. Ghi mỗi 5 giây; gửi lên server tối đa 1 lần / phút, và ngay khi tạm dừng,
 *   xem hết, chuyển tab, rời trang. Mở lại thì tua tới chỗ cũ (bản mới nhất giữa máy này và server), hiện
 *   "Đang xem tiếp từ 12:34" kèm nút "Xem từ đầu". Xem quá 95% = đã xem xong.
 * - Video báo lỗi (thường do link hết hạn): lấy link mới bằng GET /posts/:id rồi tua về chỗ cũ, thử 1 lần.
 * - Tài liệu kèm: nút "Tài liệu" mở cửa sổ nhỏ #pip-doc; luật xem trước giống chi-tiet-tai-lieu.js.
 * - Đếm lượt xem 1 lần mỗi phiên; tải video / tài liệu kèm bằng KTL.download khi được phép.
 * - Chủ bài: Sửa / Xóa (assets/js/sua-bai.js). Cột phải: tiến độ, tài liệu kèm, video cùng môn.
 * Cần assets/js/api.js và assets/js/sua-bai.js nạp trước.
 */
(function () {
  "use strict";

  var MB = 1024 * 1024;
  // Xem trước tài liệu kèm (giống chi-tiet-tai-lieu.js)
  var OFFICE_EMBED_URL = "https://view.officeapps.live.com/op/embed.aspx?src=";
  var OFFICE_VIEW_URL = "https://view.officeapps.live.com/op/view.aspx?src=";
  var IMAGE_EXTS = ["jpg", "jpeg", "png", "webp"];
  var OFFICE_LIMITS = { doc: 10 * MB, docx: 10 * MB, ppt: 10 * MB, pptx: 10 * MB, xls: 5 * MB, xlsx: 5 * MB };

  var SAVE_EVERY_MS = 5000;
  // Dừng trước giây thứ 5 thì lần sau xem từ đầu
  var MIN_RESUME_SEC = 5;
  // Lệch dưới mức này so với lần ghi trước thì coi như vị trí không đổi
  var POSITION_EPSILON_SEC = 0.2;
  var TOAST_MS = 10000;
  var PLAYLIST_LIMIT = 8;
  var VIEWED_KEY = "ktl.viewed.";

  var postId = (new URLSearchParams(location.search).get("id") || "").trim();
  var post = null; // bài đang xem: kết quả GET /posts/:id (docs/public-api.md của social-media)

  function byId(id) {
    return document.getElementById(id);
  }

  var els = {
    state: byId("watch-state"),
    body: byId("watch-body"),
    crumbSubject: byId("crumb-subject"),
    crumbSep: byId("crumb-subject-sep"),
    crumbTitle: byId("crumb-title"),
    video: byId("player-video"),
    playerError: byId("player-error"),
    resumeToast: byId("resume-toast"),
    resumeAt: byId("resume-at"),
    resumeRestart: byId("resume-restart"),
    resumeClose: byId("resume-close"),
    docToggle: byId("doc-toggle"),
    title: byId("watch-title"),
    ownerAvatar: byId("owner-avatar"),
    ownerName: byId("owner-name"),
    sub: byId("watch-sub"),
    privateBadge: byId("private-badge"),
    downloadVideo: byId("download-video"),
    shareCopy: byId("share-copy"),
    editOpen: byId("edit-open"),
    deleteButton: byId("delete-post"),
    status: byId("watch-status"),
    desc: byId("watch-desc"),
    descText: byId("watch-desc-text"),
    tags: byId("watch-tags"),
    progressRing: byId("progress-ring"),
    progressPercent: byId("progress-percent"),
    progressText: byId("progress-text"),
    attachCard: byId("attach-card"),
    attachList: byId("attach-list"),
    attachTemplate: byId("attach-template"),
    attachStatus: byId("attach-status"),
    playlistCard: byId("playlist-card"),
    playlistTitle: byId("playlist-title"),
    playlistCount: byId("playlist-count"),
    playlist: byId("playlist"),
    playlistTemplate: byId("playlist-template"),
    pip: byId("pip-doc"),
    pipTitle: byId("pip-title"),
    pipMeta: byId("pip-meta"),
    pipOpen: byId("pip-open"),
    pipPickRow: byId("pip-pick-row"),
    pipPick: byId("pip-pick"),
    pipNote: byId("pip-note"),
    pipBody: byId("pip-body"),
    pipDownload: byId("pip-download"),
  };
  var video = els.video;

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

  function iconText(node, iconName, text) {
    node.replaceChildren(icon(iconName), document.createTextNode(text));
    return node;
  }

  function button(text, className, onClick, iconName) {
    var node = el("button", className);
    node.type = "button";
    iconText(node, iconName, text);
    node.addEventListener("click", onClick);
    return node;
  }

  function link(text, className, href, iconName) {
    var node = el("a", className);
    node.href = href;
    return iconText(node, iconName, text);
  }

  // Màu avatar cố định theo tên (av-1 ... av-8), giống tai-lieu.js
  function avatarColor(name) {
    var sum = 0;
    String(name || "").split("").forEach(function (char) { sum += char.charCodeAt(0); });
    return (sum % 8) + 1;
  }

  function formatDateTime(value) {
    var date = new Date(value);
    if (isNaN(date)) return "";
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) + " " +
      date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }

  function fileMeta(file) {
    var ext = String(file.ext || "").toUpperCase();
    return (ext ? ext + " · " : "") + KTL.formatBytes(file.size);
  }

  function setBar(node, ratio) {
    node.style.setProperty("--value", Math.round(ratio * 1000) / 10 + "%");
  }

  // Dòng trạng thái nhỏ (đã sao chép, lỗi khi tải...); thông báo thường tự ẩn sau 4 giây
  var statusTimers = {};
  function setStatus(node, text, isError) {
    clearTimeout(statusTimers[node.id]);
    node.textContent = text || "";
    node.classList.toggle("is-error", Boolean(isError));
    node.hidden = !text;
    if (text && !isError) statusTimers[node.id] = setTimeout(function () { node.hidden = true; }, 4000);
  }

  // Lỗi khi gọi API → câu tiếng Việt
  function errorMessage(error) {
    var status = error && error.status;
    var message = (error && error.message) || "";
    if (status === 401) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.";
    if (status === 503) return "Máy chủ đang bận, vui lòng thử lại sau.";
    if (!status && /failed to fetch|network|load failed/i.test(message)) return "Mất kết nối mạng, vui lòng thử lại.";
    return message || "Có lỗi xảy ra, vui lòng thử lại.";
  }

  /* ---------- Đang tải / không tìm thấy / lỗi ---------- */

  function showState(iconName, title, text, actions, isError) {
    els.state.replaceChildren(icon(iconName), el("b", "", title));
    if (text) els.state.appendChild(el("p", "", text));
    if (actions && actions.length) {
      var box = el("div", "state-actions");
      actions.forEach(function (action) { box.appendChild(action); });
      els.state.appendChild(box);
    }
    els.state.classList.toggle("is-error", Boolean(isError));
    els.state.hidden = false;
    els.body.hidden = true;
  }

  function showNotFound() {
    document.title = "Không tìm thấy bài giảng · Kho Tài Liệu";
    els.crumbTitle.textContent = "Không tìm thấy";
    var actions = [link("Về danh sách bài giảng", "btn btn-primary", "bai-giang.html", "circle-play")];
    var text = "Bài giảng có thể đã bị xóa, đường liên kết bị sai, hoặc người đăng để ở chế độ Chỉ mình tôi.";
    if (!KTL.getUser()) {
      // Bài "Chỉ mình tôi" chỉ người đăng xem được: đăng nhập xong quay lại đúng trang này
      actions.push(button("Đăng nhập", "btn", function () { KTL.requireLogin(); }, "key-round"));
      text += " Nếu bạn là người đăng, hãy đăng nhập để xem.";
    }
    showState("search", "Không tìm thấy bài giảng", text, actions, true);
  }

  function showLoadError(error) {
    showState("triangle-alert", "Không tải được bài giảng", errorMessage(error), [
      button("Thử lại", "btn", load, "rotate-cw"),
      link("Về danh sách bài giảng", "btn", "bai-giang.html", "circle-play"),
    ], true);
  }

  /* ---------- Tải bài ---------- */

  function load() {
    if (!postId) return showNotFound();
    showState("circle-play", "Đang tải bài giảng...");

    KTL.request("/posts/" + encodeURIComponent(postId)).then(
      function (data) {
        // Tài liệu có trang chi tiết riêng
        if (data.kind !== "video") {
          location.replace("chi-tiet-tai-lieu.html?id=" + encodeURIComponent(data.id));
          return;
        }
        post = data;
        // Tiến độ trên tài khoản (myProgress) vào bộ nhớ tạm trước khi dựng trình phát
        KTL.progress.remember(post.id, post.myProgress, { title: post.title, subject: post.subject });
        els.state.hidden = true;
        els.body.hidden = false;
        setupPlayer();
        renderInfo();
        renderAttachments();
        renderProgress();
        countView();
        loadPlaylist();
        mountQa();
      },
      function (error) {
        if (error.status === 404) return showNotFound();
        showLoadError(error);
      }
    );
  }

  /* ---------- Trình phát + nhớ phút đã xem ---------- */

  var lastSaveAt = 0;
  var lastTime = 0; // vị trí gần nhất đã biết (dùng khi phải nạp lại link video)
  var seekOnLoad = 0; // tua tới đây khi video nạp xong thông tin
  var toastOnSeek = false;
  var wasPlaying = false;
  var recovered = false; // đã thử lấy link mới 1 lần
  var recovering = false;
  var toastTimer = null;
  // Vị trí đã ghi gần nhất (hoặc chỗ vừa tua tới khi mở trang). Chỉ ghi khi vị trí đổi so với đây:
  // tab đang dừng mà rời trang / chuyển tab thì không ghi lại với giờ mới, để không đè bản mới hơn
  // vừa xem tiếp ở máy khác.
  var savedPosition = 0;

  function setupPlayer() {
    var saved = KTL.progress.get(post.id);
    savedPosition = 0;
    if (saved && saved.t >= MIN_RESUME_SEC && KTL.progress.ratio(saved) < KTL.progress.WATCHED_RATIO) {
      seekOnLoad = saved.t;
      toastOnSeek = true;
      savedPosition = saved.t;
    }
    if (post.thumbnailUrl) video.poster = post.thumbnailUrl;
    video.src = post.fileUrl;
  }

  function duration() {
    var value = video.duration;
    if (isFinite(value) && value > 0) return value;
    var saved = post && KTL.progress.get(post.id);
    return (post && post.durationSec) || (saved && saved.d) || 0;
  }

  function saveProgress(ended) {
    if (!post || recovering) return;
    var total = duration();
    var time = ended === true ? total : video.currentTime || 0;
    // Chưa xem gì, hoặc vừa mở và chưa tua tới chỗ cũ: không ghi đè tiến độ đã lưu
    if (!total || time < 1) return;
    // Vị trí không đổi từ lần ghi trước (đang dừng, chỉ lệch chút do tua): giữ bản cũ, không đóng giờ mới
    if (ended !== true && Math.abs(time - savedPosition) < POSITION_EPSILON_SEC) return;
    var old = KTL.progress.get(post.id);
    var watched = time / total >= KTL.progress.WATCHED_RATIO;
    KTL.progress.save(post.id, {
      t: watched ? Math.round(total * 10) / 10 : Math.round(time * 10) / 10, // xem quá 95% = xem xong
      d: Math.round(total * 10) / 10,
      title: post.title,
      subject: post.subject,
      updatedAt: Date.now(),
      done: watched || Boolean(old && old.done),
    });
    lastSaveAt = Date.now();
    savedPosition = watched ? total : time;
    renderProgress();
  }

  function showResumeToast(at) {
    els.resumeAt.textContent = KTL.formatDuration(at);
    els.resumeToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideResumeToast, TOAST_MS);
  }

  function hideResumeToast() {
    clearTimeout(toastTimer);
    els.resumeToast.hidden = true;
  }

  video.addEventListener("loadedmetadata", function () {
    if (seekOnLoad > 0) {
      var target = Math.min(seekOnLoad, Math.max(0, duration() - 1));
      video.currentTime = target;
      lastTime = target;
      if (toastOnSeek) {
        savedPosition = target;
        showResumeToast(target);
      }
    }
    seekOnLoad = 0;
    toastOnSeek = false;
    renderProgress();
  });

  video.addEventListener("timeupdate", function () {
    if (recovering) return;
    if (video.currentTime > 0) lastTime = video.currentTime;
    if (!video.paused && Date.now() - lastSaveAt >= SAVE_EVERY_MS) saveProgress();
  });
  video.addEventListener("play", function () {
    wasPlaying = true;
    els.playerError.hidden = true;
  });
  // Tạm dừng, xem hết, chuyển tab, khóa máy (điện thoại): lưu và gửi lên tài khoản ngay
  // (khách: flush không làm gì). Rời trang: gửi keepalive để request không bị hủy khi tab đóng.
  video.addEventListener("pause", function () {
    if (!video.ended) wasPlaying = false;
    saveProgress();
    KTL.progress.flush();
  });
  video.addEventListener("ended", function () {
    wasPlaying = false;
    saveProgress(true);
    KTL.progress.flush();
  });
  window.addEventListener("pagehide", function () {
    saveProgress();
    KTL.progress.flush({ keepalive: true });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "hidden") return;
    saveProgress();
    KTL.progress.flush();
  });

  els.resumeRestart.addEventListener("click", function () {
    hideResumeToast();
    video.currentTime = 0;
    lastTime = 0;
    video.play().catch(function () { /* trình duyệt chặn tự phát: người xem bấm ▶ */ });
  });
  els.resumeClose.addEventListener("click", hideResumeToast);

  // Link video có hạn 6 giờ: lỗi khi phát → lấy link mới rồi tua về chỗ cũ (1 lần)
  video.addEventListener("error", function () {
    if (!post || recovering) return;
    if (recovered) return showPlayerError();
    recovered = true;
    recovering = true;
    // Link hỏng ngay khi mở trang: chưa kịp tua tới phút đã xem, giữ lại vị trí đang chờ tua
    var at = lastTime || seekOnLoad;
    var resume = wasPlaying;
    KTL.request("/posts/" + encodeURIComponent(post.id)).then(
      function (fresh) {
        recovering = false;
        post.fileUrl = fresh.fileUrl;
        post.thumbnailUrl = fresh.thumbnailUrl;
        post.attachments = fresh.attachments; // link tài liệu kèm cũng ký lại
        KTL.progress.remember(post.id, fresh.myProgress, { title: post.title, subject: post.subject });
        seekOnLoad = at;
        video.src = fresh.fileUrl;
        video.load();
        if (resume) video.play().catch(function () {});
      },
      function () {
        recovering = false;
        showPlayerError();
      }
    );
  });

  function showPlayerError() {
    hideResumeToast();
    var box = els.playerError;
    box.replaceChildren(
      icon("triangle-alert"),
      el("b", "", "Không phát được video"),
      el("p", "", "Mạng có thể đang chập chờn, hoặc video dùng định dạng trình duyệt này không phát được (vd HEVC quay từ iPhone).")
    );
    var actions = el("div", "state-actions");
    actions.appendChild(button("Tải lại trang", "btn btn-primary", function () { location.reload(); }, "rotate-cw"));
    if (post && post.canDownload) {
      var downloadButton = button("Tải video", "btn", function () {
        downloadFile(null, downloadButton, els.status, "download", "Tải video");
      }, "download");
      actions.appendChild(downloadButton);
    }
    box.appendChild(actions);
    box.hidden = false;
  }

  /* ---------- Thông tin bài (vẽ lại sau khi sửa) ---------- */

  function renderInfo() {
    document.title = post.title + " · Kho Tài Liệu";

    els.crumbSubject.href = "bai-giang.html?subject=" + encodeURIComponent(post.subject);
    els.crumbSubject.textContent = (post.subjectLabel || "Khác") + (post.grade ? " " + post.grade : "");
    els.crumbSubject.hidden = false;
    els.crumbSep.hidden = false;
    els.crumbTitle.textContent = post.title.length > 60 ? post.title.slice(0, 57) + "…" : post.title;

    els.title.textContent = post.title;
    var owner = post.owner || {};
    els.ownerAvatar.className = "avatar av-" + avatarColor(owner.name);
    KTL.fillAvatar(els.ownerAvatar, owner);
    els.ownerName.textContent = owner.name || "Ẩn danh";
    renderSub();
    els.privateBadge.hidden = post.visibility !== "private";

    els.downloadVideo.hidden = !post.canDownload;
    els.editOpen.hidden = !post.isOwner;
    els.deleteButton.hidden = !post.isOwner;

    var description = (post.description || "").trim();
    els.descText.textContent = description;
    els.descText.hidden = !description;
    els.tags.replaceChildren.apply(els.tags, (post.tags || []).map(function (tag) {
      var chip = el("a", "chip", "#" + tag);
      chip.href = "bai-giang.html?q=" + encodeURIComponent(tag);
      chip.title = "Tìm bài giảng có thẻ " + tag;
      return chip;
    }));
    els.tags.hidden = !(post.tags || []).length;
    els.desc.hidden = els.descText.hidden && els.tags.hidden;
  }

  // "Vật lí · Lớp 12 · 15.204 lượt xem · đăng 3 ngày trước"
  function renderSub() {
    var parts = [post.subjectLabel || "Khác"];
    if (post.grade) parts.push("Lớp " + post.grade);
    parts.push(((post.stats && post.stats.views) || 0).toLocaleString("vi-VN") + " lượt xem");
    var ago = KTL.timeAgo(post.createdAt);
    if (ago) parts.push("đăng " + ago.charAt(0).toLowerCase() + ago.slice(1));
    els.sub.textContent = parts.join(" · ");
    els.sub.title = "Đăng lúc " + formatDateTime(post.createdAt);
  }

  /* ---------- Tiến độ (cột phải) ---------- */

  function renderProgress() {
    if (!post) return;
    var saved = KTL.progress.get(post.id);
    var total = duration();
    var ratio = KTL.progress.ratio(saved);
    var percent = Math.round(ratio * 100);
    els.progressRing.style.setProperty("--p", percent + "%");
    els.progressPercent.textContent = percent + "%";

    if (!saved || saved.t < 1) {
      els.progressText.textContent = "Chưa xem" + (total ? " · dài " + KTL.formatDuration(total) : "");
    } else if (ratio >= KTL.progress.WATCHED_RATIO) {
      els.progressText.textContent = "Đã xem hết · " + KTL.formatDuration(saved.d);
    } else {
      els.progressText.replaceChildren(
        document.createTextNode("Đã xem tới "),
        el("b", "", KTL.formatDuration(saved.t)),
        document.createTextNode(" / " + KTL.formatDuration(saved.d))
      );
    }
  }

  /* ---------- Lượt xem: 1 lần mỗi phiên ---------- */

  function countView() {
    // Server chỉ đếm bài công khai
    if (post.visibility !== "public") return;
    var key = VIEWED_KEY + post.id;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");

    KTL.request("/posts/" + encodeURIComponent(post.id) + "/view", { method: "POST" }).then(
      function (data) {
        if (data && typeof data.views === "number") {
          post.stats.views = data.views;
          renderSub();
        }
      },
      function () {
        sessionStorage.removeItem(key); // lần sau mở lại thì đếm lại
      }
    );
  }

  /* ---------- Tải xuống: video (index = null) hoặc tài liệu kèm thứ index ---------- */

  function downloadErrorMessage(error) {
    if (error.status === 403) return "Người đăng không cho tải xuống.";
    if (error.status === 404) return "Không tìm thấy tệp, có thể bài vừa bị xóa hoặc chuyển sang Chỉ mình tôi.";
    return "Không tải xuống được: " + errorMessage(error);
  }

  function downloadFile(index, buttonNode, statusNode, iconName, label) {
    if (!post || buttonNode.disabled) return;
    buttonNode.disabled = true;
    iconText(buttonNode, "rotate-cw", "Đang chuẩn bị...");
    // Chỉ ẩn lỗi của lần trước, giữ các dòng thông tin (ghi chú tệp lớn, "Chỉ bạn tải được"...)
    if (statusNode && statusNode.classList.contains("is-error")) statusNode.hidden = true;

    KTL.download(post.id, index).then(
      function () {
        buttonNode.disabled = false;
        iconText(buttonNode, iconName, label);
      },
      function (error) {
        buttonNode.disabled = false;
        iconText(buttonNode, iconName, label);
        if (error.status === 403) {
          post.canDownload = false;
          renderInfo();
          renderAttachments();
        }
        if (statusNode) setStatus(statusNode, downloadErrorMessage(error), true);
      }
    );
  }

  els.downloadVideo.addEventListener("click", function () {
    downloadFile(null, els.downloadVideo, els.status, "download", "Tải video");
  });

  /* ---------- Chia sẻ: sao chép liên kết ---------- */

  els.shareCopy.addEventListener("click", function () {
    if (!post) return;
    var url = location.origin + location.pathname + "?id=" + encodeURIComponent(post.id);
    var note = post.visibility === "private" ? " Bài đang ở chế độ Chỉ mình tôi nên người khác chưa xem được." : "";
    var done = function () { setStatus(els.status, "Đã sao chép liên kết tới bài giảng." + note); };
    // Không có navigator.clipboard (trang không chạy trên https / localhost): hiện link để tự chép
    var fail = function () { window.prompt("Sao chép liên kết này:", url); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, fail);
    } else {
      fail();
    }
  });

  /* ---------- Tài liệu kèm ---------- */

  function renderAttachments() {
    var files = post.attachments || [];
    els.attachList.replaceChildren.apply(els.attachList, files.map(function (file, index) {
      var node = els.attachTemplate.content.firstElementChild.cloneNode(true);
      node.querySelector(".file-icon").replaceWith(KTL.fileIcon(file.ext));
      node.querySelector("b").textContent = file.name;
      node.querySelector("small").textContent = fileMeta(file);

      var openButton = node.querySelector('[data-action="open"]');
      openButton.addEventListener("click", function () { openDoc(index); });
      var downloadButton = node.querySelector('[data-action="download"]');
      downloadButton.hidden = !post.canDownload;
      downloadButton.addEventListener("click", function () {
        downloadFile(index, downloadButton, els.attachStatus, "download", "Tải xuống");
      });
      return node;
    }));
    els.attachCard.hidden = !files.length;
    els.docToggle.hidden = !files.length;

    if (!files.length) {
      els.attachStatus.hidden = true;
    } else if (!post.canDownload) {
      els.attachStatus.textContent = "Người đăng không cho tải xuống.";
      els.attachStatus.classList.remove("is-error");
      els.attachStatus.hidden = false;
    } else if (post.isOwner && !post.allowDownload) {
      els.attachStatus.textContent = "Chỉ bạn tải được: bạn đã tắt tải xuống với học sinh khác.";
      els.attachStatus.classList.remove("is-error");
      els.attachStatus.hidden = false;
    } else {
      els.attachStatus.hidden = true;
    }

    // Nhiều tài liệu kèm: ô chọn trong cửa sổ nhỏ
    els.pipPick.replaceChildren.apply(els.pipPick, files.map(function (file, index) {
      return new Option(file.name, String(index));
    }));
    els.pipPickRow.hidden = files.length < 2;
    if (pipIndex >= 0) els.pipPick.value = String(pipIndex);
    els.pipDownload.hidden = !post.canDownload;
  }

  /* Cửa sổ nhỏ: chỉ nạp tài liệu khi mở (đỡ tốn lượt tải của kho lưu trữ) */

  var pipIndex = -1; // tài liệu đang hiện trong cửa sổ nhỏ

  function frame(src, title) {
    var node = el("iframe", "viewer-frame");
    node.src = src;
    node.title = title;
    return node;
  }

  // Xem trước 1 tệp trong container, luật giống renderViewer() của chi-tiet-tai-lieu.js.
  // Trả về { openUrl, note }
  function previewInto(container, file) {
    var ext = String(file.ext || "").toLowerCase();
    var url = file.url;
    container.replaceChildren();
    container.classList.remove("has-frame");

    if (ext === "pdf" && navigator.pdfViewerEnabled !== false) {
      container.classList.add("has-frame");
      container.appendChild(frame(url, "Xem " + file.name));
      return { openUrl: url, note: "" };
    }
    if (IMAGE_EXTS.indexOf(ext) >= 0) {
      var image = el("img", "viewer-image");
      image.src = url;
      image.alt = file.name;
      container.appendChild(image);
      return { openUrl: url, note: "" };
    }
    if (OFFICE_LIMITS[ext]) {
      // Microsoft tải tệp về máy chủ của họ qua link có hạn để hiển thị
      container.classList.add("has-frame");
      container.appendChild(frame(OFFICE_EMBED_URL + encodeURIComponent(url), "Xem " + file.name));
      return {
        openUrl: OFFICE_VIEW_URL + encodeURIComponent(url),
        note: file.size > OFFICE_LIMITS[ext] ? "Tệp lớn có thể không xem trước được, hãy tải xuống." : "",
      };
    }
    // Không xem trước được trong cửa sổ (vd điện thoại không hiện PDF trong trang)
    var box = el("div", "pip-empty");
    box.appendChild(icon("file-text"));
    box.appendChild(el("b", "", ext === "pdf" ? "Trình duyệt này không xem PDF ngay trong trang" : "Chưa xem trước được định dạng này"));
    var open = link("Mở trong tab mới", "btn btn-sm", url, "external-link");
    open.target = "_blank";
    open.rel = "noopener";
    box.appendChild(open);
    container.appendChild(box);
    return { openUrl: url, note: "" };
  }

  function showPipNote(text) {
    els.pipNote.textContent = text || "";
    els.pipNote.hidden = !text;
  }

  function renderPip(index) {
    var file = post.attachments[index];
    if (!file) return;
    els.pipPick.value = String(index);
    if (index === pipIndex) return;
    pipIndex = index;
    els.pipTitle.textContent = file.name;
    els.pipMeta.textContent = fileMeta(file);
    var result = previewInto(els.pipBody, file);
    els.pipOpen.href = result.openUrl;
    showPipNote(result.note);
  }

  function openDoc(index) {
    renderPip(index);
    if (!els.pip.matches(":popover-open")) els.pip.showPopover();
  }

  els.docToggle.addEventListener("click", function () {
    if (els.pip.matches(":popover-open")) return els.pip.hidePopover();
    openDoc(pipIndex >= 0 ? pipIndex : 0);
  });
  els.pip.addEventListener("toggle", function (event) {
    els.docToggle.setAttribute("aria-expanded", String(event.newState === "open"));
  });
  els.pipPick.addEventListener("change", function () {
    renderPip(Number(els.pipPick.value));
  });
  els.pipDownload.addEventListener("click", function () {
    if (pipIndex < 0) return;
    downloadFile(pipIndex, els.pipDownload, els.pipNote, "download", "Tải xuống");
  });

  /* ---------- Video cùng môn ---------- */

  var playlistSubject = null;
  var playlistItems = [];

  function loadPlaylist() {
    if (post.subject === playlistSubject) return;
    var subject = playlistSubject = post.subject;
    KTL.request("/posts", {
      query: { kind: "video", subject: subject, exclude: post.id, limit: PLAYLIST_LIMIT },
    }).then(function (data) {
      if (subject !== playlistSubject) return;
      playlistItems = (data && data.items) || [];
      // Dấu đang xem / đã xem theo tiến độ trên tài khoản (khách: trong trình duyệt)
      playlistItems.forEach(function (item) {
        KTL.progress.remember(item.id, item.myProgress, { title: item.title, subject: item.subject });
      });
      renderPlaylist();
    }, function () {
      els.playlistCard.hidden = true; // lỗi thì chỉ ẩn khối, không báo lỗi
    });
  }

  function renderPlaylist() {
    els.playlist.replaceChildren.apply(els.playlist, playlistItems.map(function (item, index) {
      var node = els.playlistTemplate.content.firstElementChild.cloneNode(true);
      node.href = "xem-bai-giang.html?id=" + encodeURIComponent(item.id);
      var saved = KTL.progress.get(item.id);
      var ratio = KTL.progress.ratio(saved);
      var watched = ratio >= KTL.progress.WATCHED_RATIO;

      var number = node.querySelector(".pl-no");
      if (watched) number.appendChild(icon("circle-check"));
      else number.textContent = String(index + 1);

      var thumb = node.querySelector(".video-thumb");
      thumb.classList.add("sub-" + item.subject);
      if (item.thumbnailUrl) {
        var image = el("img", "vt-image");
        image.src = item.thumbnailUrl;
        image.alt = "";
        image.loading = "lazy";
        image.onerror = function () { image.remove(); };
        thumb.insertBefore(image, thumb.firstChild);
      }
      var durationBadge = node.querySelector(".duration");
      durationBadge.textContent = item.durationSec ? KTL.formatDuration(item.durationSec) : "";
      durationBadge.hidden = !item.durationSec;
      var bar = node.querySelector(".watch-progress");
      setBar(bar.firstElementChild, ratio);
      bar.hidden = ratio <= 0;

      node.querySelector("b").textContent = item.title;
      var small = node.querySelector("small");
      if (watched) small.textContent = "Đã xem hết";
      else if (saved && saved.t >= 1) small.textContent = "Đang xem · " + KTL.formatDuration(saved.t);
      else small.textContent = "Chưa xem";
      return node;
    }));
    els.playlistTitle.textContent = "Cùng môn " + (post.subjectLabel || "Khác");
    els.playlistCount.textContent = playlistItems.length + " bài";
    els.playlistCard.hidden = !playlistItems.length;
  }

  /* ---------- Hỏi đáp (assets/js/hoi-dap.js) ---------- */

  var qa = null;
  var qaTabs = byId("qa-tabs");
  var qaTabText = byId("qa-tab-text");

  function mountQa() {
    if (qa || !KTL.qa) return;
    qaTabs.hidden = false;
    qa = KTL.qa.mount(byId("qa-panel"), {
      postId: post.id,
      title: "Hỏi đáp về bài giảng",
      showCount: false, // số tin hiện trên tab
      onCount: function (count) {
        qaTabText.textContent = count ? "Hỏi đáp (" + count + ")" : "Hỏi đáp";
      },
    });
  }

  /* ---------- Sửa, xóa (chủ bài): assets/js/sua-bai.js ---------- */

  KTL.postEditor.setup({
    getPost: function () { return post; },
    openButton: els.editOpen,
    deleteButton: els.deleteButton,
    onSaved: function (updated) {
      // Giữ link video đang phát; link mới chỉ cần khi link cũ hết hạn (xem phần "error" ở trên)
      updated.fileUrl = post.fileUrl;
      post = updated;
      renderInfo();
      renderAttachments();
      loadPlaylist(); // đổi môn thì tải lại video cùng môn
      if (qa) qa.refresh(); // bật / tắt hỏi đáp
    },
    onDeleted: function (deleted) {
      // Ngừng lưu tiến độ trước khi rời trang (pagehide sẽ ghi lại bài vừa xóa vào "Tiếp tục xem")
      post = null;
      video.pause();
      if (qa) qa.destroy();
      // Đã đăng nhập thì gọi DELETE /progress/:id (server cũng đã tự xóa khi xóa bài): lỗi thì bỏ qua
      KTL.progress.remove(deleted.id).catch(function () {});
    },
  });

  /* ---------- Khởi động ---------- */

  load();
})();
