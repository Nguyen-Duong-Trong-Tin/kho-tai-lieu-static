/*
 * Chi tiết tài liệu (chi-tiet-tai-lieu.html?id=<id>): GET /posts/:id rồi điền vào trang.
 * - Xem trước: pdf → <iframe>; ảnh → <img>; Word / PowerPoint / Excel → Office viewer của Microsoft.
 * - Tải xuống: KTL.download (POST /posts/:id/download), khóa nút khi người đăng không cho tải.
 * - Đếm lượt xem: POST /posts/:id/view một lần mỗi phiên (sessionStorage).
 * - Chủ bài: Sửa (PATCH /posts/:id) và Xóa (DELETE /posts/:id).
 * - Tài liệu tương tự, bài giảng liên quan: GET /posts cùng môn.
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  var MB = 1024 * 1024;
  // Office viewer: nhúng trong trang (embed) và mở cả trang (view)
  var OFFICE_EMBED_URL = "https://view.officeapps.live.com/op/embed.aspx?src=";
  var OFFICE_VIEW_URL = "https://view.officeapps.live.com/op/view.aspx?src=";
  var IMAGE_EXTS = ["jpg", "jpeg", "png", "webp"];
  // Cỡ tệp lớn nhất Office viewer mở được: Word, PowerPoint 10 MB; Excel 5 MB
  var OFFICE_LIMITS = { doc: 10 * MB, docx: 10 * MB, ppt: 10 * MB, pptx: 10 * MB, xls: 5 * MB, xlsx: 5 * MB };
  var MAX_TITLE_LENGTH = 200;
  var MAX_TAGS = 10;
  var MAX_TAG_LENGTH = 30;
  var VIEWED_KEY = "ktl.viewed.";
  // Biểu tượng trên ảnh bìa theo môn (giống tai-lieu.js)
  var SUBJECT_ICONS = {
    toan: "calculator", ly: "atom", hoa: "flask-conical", sinh: "leaf", van: "feather",
    anh: "languages", su: "landmark", dia: "globe", gdcd: "scale", tin: "monitor",
  };

  var postId = (new URLSearchParams(location.search).get("id") || "").trim();
  var post = null; // bài đang hiện: kết quả GET /posts/:id (docs/public-api.md của social-media)

  function byId(id) {
    return document.getElementById(id);
  }

  var els = {
    state: byId("doc-state"),
    header: byId("doc-header"),
    body: byId("doc-body"),
    crumbSubject: byId("crumb-subject"),
    crumbSep: byId("crumb-subject-sep"),
    crumbTitle: byId("crumb-title"),
    badges: byId("doc-badges"),
    title: byId("doc-title"),
    ownerAvatar: byId("doc-owner-avatar"),
    ownerName: byId("doc-owner-name"),
    date: byId("doc-date"),
    views: byId("doc-views"),
    downloads: byId("doc-downloads"),
    downloadTop: byId("download-top"),
    downloadSide: byId("download-side"),
    downloadStatus: byId("download-status"),
    editOpen: byId("edit-open"),
    deleteButton: byId("delete-post"),
    viewerFile: byId("viewer-file"),
    viewerOpen: byId("viewer-open"),
    viewerNote: byId("viewer-note"),
    stage: byId("viewer-stage"),
    about: byId("doc-about"),
    desc: byId("doc-desc"),
    tags: byId("doc-tags"),
    dlIcon: byId("dl-icon"),
    dlName: byId("dl-name"),
    dlMeta: byId("dl-meta"),
    permBadge: byId("perm-badge"),
    permText: byId("perm-text"),
    info: byId("doc-info"),
    relatedVideos: byId("related-videos"),
    relatedVideoList: byId("related-video-list"),
    miniVideoTemplate: byId("mini-video-template"),
    similar: byId("similar-docs"),
    similarGrid: byId("similar-grid"),
    similarMore: byId("similar-more"),
    cardTemplate: byId("doc-card-template"),
    shareLink: byId("share-link"),
    shareAccess: byId("share-access"),
    shareAccessIcon: byId("share-access-icon"),
    shareAccessNote: byId("share-access-note"),
    copyLink: byId("copy-link"),
    copyStatus: byId("copy-status"),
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

  // <button> hoặc <a> có biểu tượng đứng trước chữ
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

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date)) return "";
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function formatDateTime(value) {
    var date = new Date(value);
    if (isNaN(date)) return "";
    return formatDate(date) + " " + date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }

  function fileExt() {
    return String((post.file && post.file.ext) || "").toLowerCase();
  }

  function detailUrl(id) {
    return "chi-tiet-tai-lieu.html?id=" + encodeURIComponent(id);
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
    els.header.hidden = true;
    els.body.hidden = true;
    els.similar.hidden = true;
  }

  function showNotFound() {
    document.title = "Không tìm thấy tài liệu · Kho Tài Liệu";
    els.crumbTitle.textContent = "Không tìm thấy";
    var actions = [link("Về kho tài liệu", "btn btn-primary", "tai-lieu.html", "book-open")];
    var text = "Tài liệu có thể đã bị xóa, đường liên kết bị sai, hoặc người đăng để ở chế độ Chỉ mình tôi.";
    if (!KTL.getUser()) {
      // Bài "Chỉ mình tôi" chỉ người đăng xem được: đăng nhập xong quay lại đúng trang này
      actions.push(button("Đăng nhập", "btn", function () { KTL.requireLogin(); }, "key-round"));
      text += " Nếu bạn là người đăng, hãy đăng nhập để xem.";
    }
    showState("search", "Không tìm thấy tài liệu", text, actions, true);
  }

  function showLoadError(error) {
    showState("triangle-alert", "Không tải được tài liệu", errorMessage(error), [
      button("Thử lại", "btn", load, "rotate-cw"),
      link("Về kho tài liệu", "btn", "tai-lieu.html", "book-open"),
    ], true);
  }

  /* ---------- Tải bài ---------- */

  function load() {
    if (!postId) return showNotFound();
    showState("file-text", "Đang tải tài liệu...");

    KTL.request("/posts/" + encodeURIComponent(postId)).then(
      function (data) {
        // Video có trang xem riêng
        if (data.kind === "video") {
          location.replace("xem-bai-giang.html?id=" + encodeURIComponent(data.id));
          return;
        }
        post = data;
        els.state.hidden = true;
        els.header.hidden = false;
        els.body.hidden = false;
        renderViewer();
        renderInfo();
        countView();
        loadRelated();
      },
      function (error) {
        if (error.status === 404) return showNotFound();
        showLoadError(error);
      }
    );
  }

  /* ---------- Thông tin bài (vẽ lại sau khi sửa) ---------- */

  function renderInfo() {
    document.title = post.title + " · Kho Tài Liệu";

    var subjectHref = "tai-lieu.html?subject=" + encodeURIComponent(post.subject);
    els.crumbSubject.href = subjectHref;
    els.crumbSubject.textContent = post.subjectLabel || "Khác";
    els.crumbSubject.hidden = false;
    els.crumbSep.hidden = false;
    els.crumbTitle.textContent = post.title.length > 60 ? post.title.slice(0, 57) + "…" : post.title;

    renderBadges();
    els.title.textContent = post.title;

    var owner = post.owner || {};
    els.ownerAvatar.className = "avatar avatar-xs av-" + avatarColor(owner.name);
    KTL.fillAvatar(els.ownerAvatar, owner);
    els.ownerName.textContent = owner.name || "Ẩn danh";

    var ago = KTL.timeAgo(post.createdAt);
    els.date.textContent = "Đăng " + ago.charAt(0).toLowerCase() + ago.slice(1);
    els.date.parentElement.title = "Đăng lúc " + formatDateTime(post.createdAt);
    renderCounts();

    renderAbout();
    renderDownload();
    renderPermission();
    renderInfoList();
    renderShare();

    els.editOpen.hidden = !post.isOwner;
    els.deleteButton.hidden = !post.isOwner;
  }

  function badge(text, className, iconName) {
    var node = el("span", "badge" + (className ? " " + className : ""));
    if (iconName) node.appendChild(icon(iconName));
    node.appendChild(document.createTextNode(text));
    return node;
  }

  function renderBadges() {
    var subject = el("span", "subject sub-" + post.subject, post.subjectLabel || "Khác");
    var badges = [subject];
    if (post.grade) badges.push(badge("Lớp " + post.grade));
    if (post.docTypeLabel) badges.push(badge(post.docTypeLabel));
    if (post.hasAnswer) badges.push(badge("Có đáp án", "badge-success", "circle-check"));
    if (post.visibility === "private") badges.push(badge("Chỉ mình tôi", "badge-warning", "lock"));
    els.badges.replaceChildren.apply(els.badges, badges);
  }

  function renderCounts() {
    var stats = post.stats || {};
    els.views.textContent = (stats.views || 0).toLocaleString("vi-VN") + " lượt xem";
    els.downloads.textContent = (stats.downloads || 0).toLocaleString("vi-VN") + " lượt tải";
  }

  function renderAbout() {
    var description = (post.description || "").trim();
    els.desc.textContent = description;
    els.desc.hidden = !description;

    els.tags.replaceChildren.apply(els.tags, (post.tags || []).map(function (tag) {
      var chip = el("a", "chip", "#" + tag);
      chip.href = "tai-lieu.html?q=" + encodeURIComponent(tag);
      chip.title = "Tìm tài liệu có thẻ " + tag;
      return chip;
    }));
    els.tags.hidden = !(post.tags || []).length;
    els.about.hidden = els.desc.hidden && els.tags.hidden;
  }

  function renderDownload() {
    var ext = fileExt();
    var fileIcon = KTL.fileIcon(ext);
    fileIcon.id = "dl-icon";
    els.dlIcon.replaceWith(fileIcon);
    els.dlIcon = fileIcon;
    els.dlName.textContent = post.file.name;
    els.dlMeta.textContent = (ext ? ext.toUpperCase() + " · " : "") + KTL.formatBytes(post.file.size);

    var blocked = !post.canDownload;
    [els.downloadTop, els.downloadSide].forEach(function (node) {
      node.disabled = blocked || downloading;
      node.title = blocked ? "Người đăng không cho tải xuống" : "";
    });
    if (blocked) {
      setDownloadStatus("Người đăng không cho tải xuống.");
    } else if (post.isOwner && !post.allowDownload) {
      setDownloadStatus("Chỉ bạn tải được: bạn đã tắt tải xuống với học sinh khác.");
    } else if (!downloadError) {
      setDownloadStatus("");
    }
  }

  function renderPermission() {
    if (post.isOwner) {
      els.permBadge.className = "badge badge-success";
      iconText(els.permBadge, "user-round", "Người đăng");
      els.permText.textContent = "Bạn là người đăng tài liệu này: có thể sửa thông tin, đổi quyền xem hoặc xóa bài.";
    } else {
      els.permBadge.className = "badge badge-info";
      iconText(els.permBadge, "eye", "Người xem");
      els.permText.textContent = post.canDownload
        ? "Bạn có thể xem và tải tài liệu này."
        : "Bạn có thể xem tài liệu này. Người đăng không cho tải xuống.";
    }
  }

  function renderInfoList() {
    var rows = [
      ["Môn", post.subjectLabel || "Khác"],
      ["Lớp", post.grade ? String(post.grade) : "Không ghi"],
      ["Loại", post.docTypeLabel || "Không ghi"],
      ["Đáp án / lời giải", post.hasAnswer ? "Có" : "Không"],
      ["Định dạng", fileExt().toUpperCase() || "Không rõ"],
      ["Dung lượng", KTL.formatBytes(post.file.size)],
      ["Ngày đăng", formatDate(post.createdAt)],
    ];
    // Đã sửa thông tin sau khi đăng (lượt xem, lượt tải không đổi updatedAt)
    if (post.updatedAt && new Date(post.updatedAt) - new Date(post.createdAt) > 60000) {
      rows.push(["Cập nhật", formatDate(post.updatedAt)]);
    }
    rows.push(["Ai xem được", post.visibility === "private" ? "Chỉ mình tôi" : "Tất cả học sinh"]);
    rows.push(["Tải xuống", post.allowDownload ? "Cho phép" : "Không cho phép"]);

    els.info.replaceChildren.apply(els.info, rows.map(function (row) {
      var item = el("div");
      item.appendChild(el("dt", "", row[0]));
      item.appendChild(el("dd", "", row[1]));
      return item;
    }));
  }

  function renderShare() {
    els.shareLink.value = location.origin + location.pathname + "?id=" + encodeURIComponent(post.id);
    var isPrivate = post.visibility === "private";
    els.shareAccessIcon.classList.toggle("is-private", isPrivate);
    els.shareAccessIcon.replaceChildren(icon(isPrivate ? "lock" : "globe"));
    els.shareAccess.textContent = isPrivate ? "Chỉ mình tôi" : "Tất cả học sinh trên Kho Tài Liệu";

    var note;
    if (isPrivate) note = "Người khác mở liên kết sẽ thấy \"Không tìm thấy tài liệu\".";
    else if (post.allowDownload) note = "Ai có liên kết đều xem và tải xuống được.";
    else note = "Ai có liên kết đều xem được, nhưng không tải xuống được.";
    if (post.isOwner) note += " Đổi trong mục Sửa.";
    els.shareAccessNote.textContent = note;
  }

  /* ---------- Xem trước ---------- */

  function frame(src, title) {
    var node = el("iframe", "viewer-frame");
    node.src = src;
    node.title = title;
    node.setAttribute("allowfullscreen", "");
    return node;
  }

  function showViewerNote(text) {
    els.viewerNote.textContent = text;
    els.viewerNote.hidden = !text;
  }

  // Không xem trước được: khung báo + nút tải xuống / mở tab mới
  function viewerFallback(title, text) {
    els.stage.classList.remove("has-frame");
    var box = el("div", "lib-state");
    box.appendChild(icon("file-text"));
    box.appendChild(el("b", "", title));
    box.appendChild(el("p", "", text));
    var actions = el("div", "state-actions");
    var open = link("Mở trong tab mới", "btn", els.viewerOpen.href, "external-link");
    open.target = "_blank";
    open.rel = "noopener";
    actions.appendChild(open);
    if (post.canDownload) actions.appendChild(button("Tải xuống", "btn btn-primary", startDownload, "download"));
    box.appendChild(actions);
    els.stage.replaceChildren(box);
  }

  // Chỉ vẽ một lần khi mở trang (sửa thông tin không đổi tệp, không cần nạp lại khung xem)
  function renderViewer() {
    var ext = fileExt();
    var url = post.fileUrl;
    var name = post.file.name;
    var label = "Xem trước " + name;
    els.viewerFile.textContent = name;
    els.viewerFile.title = name;
    els.viewerOpen.href = url;
    els.stage.replaceChildren();
    els.stage.classList.remove("has-frame");
    showViewerNote("");

    if (ext === "pdf") {
      // Điện thoại (vd Chrome Android) không hiện PDF trong khung: mời mở tab mới hoặc tải xuống
      if (navigator.pdfViewerEnabled === false) {
        return viewerFallback("Trình duyệt này không xem PDF ngay trong trang", "Bấm \"Mở trong tab mới\" để xem, hoặc tải tệp xuống.");
      }
      els.stage.classList.add("has-frame");
      els.stage.appendChild(frame(url, label));
    } else if (IMAGE_EXTS.indexOf(ext) >= 0) {
      var image = el("img", "viewer-image");
      image.src = url;
      image.alt = post.title;
      image.onerror = function () {
        viewerFallback("Không tải được ảnh xem trước", "Liên kết xem có thể đã hết hạn. Hãy tải lại trang.");
      };
      els.stage.appendChild(image);
    } else if (OFFICE_LIMITS[ext]) {
      // Microsoft tải tệp về máy chủ của họ qua link có hạn để hiển thị
      els.viewerOpen.href = OFFICE_VIEW_URL + encodeURIComponent(url);
      els.stage.classList.add("has-frame");
      els.stage.appendChild(frame(OFFICE_EMBED_URL + encodeURIComponent(url), label));
      if (post.file.size > OFFICE_LIMITS[ext]) showViewerNote("Tệp lớn có thể không xem trước được, hãy tải xuống.");
    } else {
      viewerFallback("Chưa xem trước được định dạng này", "Hãy tải tệp xuống để xem.");
    }
  }

  /* ---------- Tải xuống ---------- */

  var downloading = false;
  var downloadError = false;

  function setDownloadStatus(text, isError) {
    els.downloadStatus.textContent = text || "";
    els.downloadStatus.classList.toggle("is-error", Boolean(isError));
    els.downloadStatus.hidden = !text;
  }

  function setDownloadBusy(busy) {
    downloading = busy;
    [els.downloadTop, els.downloadSide].forEach(function (node) {
      node.disabled = busy || !post.canDownload;
    });
    iconText(els.downloadTop, busy ? "rotate-cw" : "download", busy ? "Đang chuẩn bị..." : "Tải xuống");
    iconText(els.downloadSide, busy ? "rotate-cw" : "download", busy ? "Đang tải" : "Tải");
  }

  function downloadErrorMessage(error) {
    if (error.status === 403) return "Người đăng không cho tải xuống.";
    if (error.status === 404) return "Không tìm thấy tệp, có thể tài liệu vừa bị xóa hoặc chuyển sang Chỉ mình tôi.";
    return "Không tải xuống được: " + errorMessage(error);
  }

  function startDownload() {
    if (!post || downloading || !post.canDownload) return;
    downloadError = false;
    setDownloadStatus("");
    setDownloadBusy(true);

    KTL.download(post.id).then(
      function () {
        post.stats.downloads = (post.stats.downloads || 0) + 1;
        renderCounts();
        setDownloadBusy(false);
      },
      function (error) {
        if (error.status === 403) post.canDownload = false;
        setDownloadBusy(false);
        renderDownload();
        downloadError = true;
        setDownloadStatus(downloadErrorMessage(error), true);
      }
    );
  }

  els.downloadTop.addEventListener("click", startDownload);
  els.downloadSide.addEventListener("click", startDownload);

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
          renderCounts();
        }
      },
      function () {
        sessionStorage.removeItem(key); // lần sau mở lại thì đếm lại
      }
    );
  }

  /* ---------- Tài liệu tương tự, bài giảng liên quan ---------- */

  // Thẻ tài liệu dựng từ <template id="doc-card-template"> (giống tai-lieu.js)
  function docCard(item) {
    var node = els.cardTemplate.content.firstElementChild.cloneNode(true);
    var url = detailUrl(item.id);
    var subjectClass = "sub-" + item.subject;
    var ext = (item.file && item.file.ext) || "";

    var thumb = node.querySelector(".doc-thumb");
    thumb.href = url;
    thumb.classList.add(subjectClass);
    thumb.tabIndex = -1;
    thumb.setAttribute("aria-hidden", "true");
    node.querySelector(".doc-type").textContent = ext ? ext.toUpperCase() : "TỆP";
    node.querySelector(".paper-mini .i").className = "i i-" + (SUBJECT_ICONS[item.subject] || "file-text");

    var subject = node.querySelector(".subject");
    subject.classList.add(subjectClass);
    subject.textContent = item.subjectLabel || "Khác";
    var meta = [];
    if (item.grade) meta.push("Lớp " + item.grade);
    if (item.docTypeLabel) meta.push(item.docTypeLabel);
    else if (item.file && item.file.size) meta.push(KTL.formatBytes(item.file.size));
    node.querySelector(".doc-meta-text").textContent = meta.join(" · ");

    var title = node.querySelector(".doc-title a");
    title.href = url;
    title.textContent = item.title;

    var owner = item.owner || {};
    var avatar = node.querySelector(".avatar");
    avatar.className = "avatar avatar-xs av-" + avatarColor(owner.name);
    KTL.fillAvatar(avatar, owner);
    node.querySelector(".doc-author-name").textContent = owner.name || "Ẩn danh";

    var stats = item.stats || {};
    node.querySelector(".doc-views").textContent = KTL.formatNumber(stats.views || 0);
    node.querySelector(".doc-downloads").textContent = KTL.formatNumber(stats.downloads || 0);
    return node;
  }

  function miniVideo(item) {
    var node = els.miniVideoTemplate.content.firstElementChild.cloneNode(true);
    node.href = "xem-bai-giang.html?id=" + encodeURIComponent(item.id);
    var thumb = node.querySelector(".video-thumb");
    thumb.classList.add("sub-" + item.subject);
    if (item.thumbnailUrl) {
      var image = el("img");
      image.src = item.thumbnailUrl;
      image.alt = "";
      image.loading = "lazy";
      image.onerror = function () { image.remove(); };
      thumb.insertBefore(image, thumb.firstChild);
    }
    node.querySelector("b").textContent = item.title;
    var meta = [];
    if (item.durationSec) meta.push(KTL.formatDuration(item.durationSec));
    if (item.owner && item.owner.name) meta.push(item.owner.name);
    node.querySelector("small").textContent = meta.join(" · ");
    return node;
  }

  var relatedSubject = null;

  // Lỗi khi tải hai khối phụ này thì chỉ ẩn khối, không báo lỗi
  function loadRelated() {
    if (post.subject === relatedSubject) return;
    var subject = relatedSubject = post.subject;

    KTL.request("/posts", {
      query: { kind: "document", subject: subject, exclude: post.id, limit: 4, sort: "views" },
    }).then(function (data) {
      if (subject !== relatedSubject) return;
      var items = (data && data.items) || [];
      els.similarGrid.replaceChildren.apply(els.similarGrid, items.map(docCard));
      els.similarMore.href = "tai-lieu.html?subject=" + encodeURIComponent(subject) + "&sort=views";
      els.similar.hidden = !items.length;
    }, function () {
      els.similar.hidden = true;
    });

    KTL.request("/posts", { query: { kind: "video", subject: subject, limit: 3 } }).then(function (data) {
      if (subject !== relatedSubject) return;
      var items = (data && data.items) || [];
      els.relatedVideoList.replaceChildren.apply(els.relatedVideoList, items.map(miniVideo));
      els.relatedVideos.hidden = !items.length;
    }, function () {
      els.relatedVideos.hidden = true;
    });
  }

  /* ---------- Chia sẻ ---------- */

  var copyTimer = null;

  function setCopyStatus(text, isError) {
    clearTimeout(copyTimer);
    els.copyStatus.textContent = text;
    els.copyStatus.classList.toggle("is-error", Boolean(isError));
    if (text && !isError) copyTimer = setTimeout(function () { els.copyStatus.textContent = ""; }, 3000);
  }

  // Cách cũ khi trình duyệt không có navigator.clipboard (trang không chạy trên https / localhost)
  function copyBySelection() {
    els.shareLink.focus();
    els.shareLink.select();
    try {
      return document.execCommand("copy");
    } catch (e) {
      return false;
    }
  }

  els.copyLink.addEventListener("click", function () {
    var text = els.shareLink.value;
    if (!text) return;
    var done = function () { setCopyStatus("Đã sao chép liên kết."); };
    var fail = function () {
      if (copyBySelection()) return done();
      setCopyStatus("Không sao chép được, hãy chọn liên kết rồi bấm Ctrl+C.", true);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fail);
    } else {
      fail();
    }
  });

  els.shareLink.addEventListener("focus", function () { els.shareLink.select(); });

  /* ---------- Sửa (chủ bài) ---------- */

  var edit = {
    modal: byId("edit-modal"),
    title: byId("edit-title"),
    desc: byId("edit-desc"),
    subject: byId("edit-subject"),
    grade: byId("edit-grade"),
    docType: byId("edit-doctype"),
    hasAnswer: byId("edit-has-answer"),
    tagBox: byId("edit-tag-box"),
    tagInput: byId("edit-tag"),
    tagError: byId("edit-tag-error"),
    accessPublic: byId("edit-access-public"),
    accessPrivate: byId("edit-access-private"),
    allowDownload: byId("edit-allow-download"),
    status: byId("edit-status"),
    save: byId("edit-save"),
  };
  var editTags = [];
  var saving = false;
  var configLoaded = false;

  // Hộp Sửa không tự đóng khi bấm ra ngoài (tránh mất chữ đang sửa): Esc hoặc nút Hủy / X để đóng
  edit.modal.setAttribute("popover", "manual");

  function setEditStatus(text, isError) {
    edit.status.replaceChildren();
    if (text) edit.status.textContent = text;
    edit.status.classList.toggle("is-error", Boolean(isError));
  }

  // Thêm <option> sau dòng đầu ("Không chọn"); ô Môn không có dòng đầu vì môn là bắt buộc
  function fillOptions(select, options, keepFirst) {
    while (select.options.length > (keepFirst ? 1 : 0)) select.remove(select.options.length - 1);
    (options || []).forEach(function (option) {
      select.add(new Option(option.label, String(option.value)));
    });
  }

  // Giá trị hiện tại chưa có trong danh sách (vd danh sách đổi sau khi đăng): thêm vào để không mất
  function selectValue(select, value, label) {
    var text = value == null ? "" : String(value);
    var exists = Array.prototype.some.call(select.options, function (option) { return option.value === text; });
    if (!exists && text) select.add(new Option(label || text, text));
    select.value = text;
  }

  function loadEditConfig() {
    if (configLoaded) return Promise.resolve();
    return KTL.getUploadConfig().then(function (config) {
      fillOptions(edit.subject, config.subjects, false);
      fillOptions(edit.grade, config.grades, true);
      fillOptions(edit.docType, config.docTypes, true);
      configLoaded = true;
    });
  }

  function fillEditForm() {
    edit.title.value = post.title;
    edit.desc.value = post.description || "";
    selectValue(edit.subject, post.subject, post.subjectLabel);
    selectValue(edit.grade, post.grade, post.grade ? "Lớp " + post.grade : "");
    selectValue(edit.docType, post.docType, post.docTypeLabel);
    edit.hasAnswer.checked = Boolean(post.hasAnswer);
    editTags = (post.tags || []).slice();
    edit.tagInput.value = "";
    showTagError("");
    renderEditTags();
    (post.visibility === "private" ? edit.accessPrivate : edit.accessPublic).checked = true;
    edit.allowDownload.checked = Boolean(post.allowDownload);
  }

  function setSaving(busy) {
    saving = busy;
    edit.save.disabled = busy;
    iconText(edit.save, busy ? "rotate-cw" : "save", busy ? "Đang lưu..." : "Lưu thay đổi");
  }

  function openEdit() {
    if (!post || !post.isOwner) return;
    setSaving(false);
    setEditStatus("Đang tải danh sách môn...");
    edit.save.disabled = true;
    edit.modal.showPopover();
    loadEditConfig().then(
      function () {
        fillEditForm();
        setEditStatus("");
        edit.save.disabled = false;
        edit.title.focus();
      },
      function (error) {
        setEditStatus("Không tải được danh sách môn: " + errorMessage(error), true);
      }
    );
  }

  function closeEdit() {
    if (edit.modal.matches(":popover-open")) edit.modal.hidePopover();
  }

  els.editOpen.addEventListener("click", openEdit);
  // Nghe ở document: bấm Lưu xong nút bị khóa nên mất focus, phím Esc không còn đi qua form
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !event.isComposing && edit.modal.matches(":popover-open")) {
      event.preventDefault();
      closeEdit();
    }
  });

  /* Thẻ: giống dang-tai.js (Enter hoặc dấu phẩy để thêm, X hoặc Backspace để xóa) */

  function showTagError(message) {
    edit.tagError.textContent = message || "";
    edit.tagError.hidden = !message;
  }

  function addTags(text) {
    var problem = "";
    String(text || "").split(",").forEach(function (part) {
      var tag = part.trim().toLowerCase().replace(/\s+/g, " ");
      if (!tag || editTags.indexOf(tag) >= 0) return;
      if (tag.length > MAX_TAG_LENGTH) { problem = "Mỗi thẻ tối đa " + MAX_TAG_LENGTH + " ký tự."; return; }
      if (editTags.length >= MAX_TAGS) { problem = "Tối đa " + MAX_TAGS + " thẻ."; return; }
      editTags.push(tag);
    });
    showTagError(problem);
    renderEditTags();
  }

  function removeTag(tag) {
    editTags = editTags.filter(function (other) { return other !== tag; });
    showTagError("");
    renderEditTags();
    edit.tagInput.focus();
  }

  function renderEditTags() {
    Array.prototype.slice.call(edit.tagBox.querySelectorAll(".tag")).forEach(function (chip) { chip.remove(); });
    editTags.forEach(function (tag) {
      var chip = el("span", "tag", tag);
      var remove = el("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "Xóa thẻ " + tag);
      remove.appendChild(icon("x"));
      remove.addEventListener("click", function () { removeTag(tag); });
      chip.appendChild(remove);
      edit.tagBox.insertBefore(chip, edit.tagInput);
    });
    edit.tagInput.placeholder = editTags.length >= MAX_TAGS ? "Đã đủ " + MAX_TAGS + " thẻ" : editTags.length ? "Thêm thẻ..." : "VD: thptqg";
  }

  function commitTagInput() {
    if (edit.tagInput.value.trim()) addTags(edit.tagInput.value);
    edit.tagInput.value = "";
  }

  edit.tagInput.addEventListener("keydown", function (event) {
    if (event.isComposing) return; // đang gõ dấu bằng bộ gõ
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commitTagInput();
    } else if (event.key === "Backspace" && !edit.tagInput.value && editTags.length) {
      removeTag(editTags[editTags.length - 1]);
    }
  });
  edit.tagInput.addEventListener("input", function () {
    var value = edit.tagInput.value;
    var last = value.lastIndexOf(",");
    if (last < 0) return;
    addTags(value.slice(0, last));
    edit.tagInput.value = value.slice(last + 1).trimStart();
  });
  edit.tagInput.addEventListener("blur", commitTagInput);
  edit.tagBox.addEventListener("click", function (event) {
    if (event.target === edit.tagBox) edit.tagInput.focus();
  });

  /* Lưu: chỉ gửi trường đã đổi */

  function formValues() {
    return {
      title: edit.title.value.trim(),
      description: edit.desc.value.trim(),
      subject: edit.subject.value,
      grade: edit.grade.value ? Number(edit.grade.value) : null,
      docType: edit.docType.value || null,
      hasAnswer: edit.hasAnswer.checked,
      tags: editTags.slice(),
      visibility: edit.accessPrivate.checked ? "private" : "public",
      allowDownload: edit.allowDownload.checked,
    };
  }

  function changedFields(values) {
    var current = {
      title: post.title,
      description: (post.description || "").trim(),
      subject: post.subject,
      grade: post.grade || null,
      docType: post.docType || null,
      hasAnswer: Boolean(post.hasAnswer),
      tags: (post.tags || []).slice(),
      visibility: post.visibility,
      allowDownload: Boolean(post.allowDownload),
    };
    var patch = {};
    Object.keys(values).forEach(function (name) {
      var same = Array.isArray(values[name])
        ? values[name].join("\n") === current[name].join("\n")
        : values[name] === current[name];
      if (!same) patch[name] = values[name];
    });
    return patch;
  }

  function saveErrorMessage(error) {
    var message = (error && error.message) || "";
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi sửa lần nữa.";
    if (error.status === 403) return "Bạn không phải người đăng tài liệu này.";
    if (error.status === 404) return "Tài liệu không còn tồn tại.";
    if (error.status === 400) {
      if (/^title/.test(message)) return "Tiêu đề phải từ 1 đến " + MAX_TITLE_LENGTH + " ký tự.";
      if (/^description/.test(message)) return "Mô tả tối đa 5000 ký tự.";
      if (/^subject/.test(message)) return "Hãy chọn môn.";
      if (/^grade/.test(message)) return "Lớp không hợp lệ, hãy chọn lại.";
      if (/^docType/.test(message)) return "Loại tài liệu không hợp lệ, hãy chọn lại.";
      if (/^tags must have/.test(message)) return "Tối đa " + MAX_TAGS + " thẻ.";
      if (/^each tag/.test(message)) return "Mỗi thẻ tối đa " + MAX_TAG_LENGTH + " ký tự.";
      return "Thông tin chưa đúng: " + message;
    }
    return errorMessage(error);
  }

  edit.modal.addEventListener("submit", function (event) {
    event.preventDefault();
    if (saving || !configLoaded) return;
    commitTagInput();

    var values = formValues();
    if (!values.title) {
      setEditStatus("Hãy nhập tiêu đề.", true);
      edit.title.focus();
      return;
    }
    var patch = changedFields(values);
    if (!Object.keys(patch).length) return closeEdit();

    setSaving(true);
    setEditStatus("");
    KTL.request("/posts/" + encodeURIComponent(post.id), { method: "PATCH", body: patch }).then(
      function (updated) {
        setSaving(false);
        // fileUrl mới ký lại; khung xem trước giữ nguyên link cũ (vẫn còn hạn)
        post = updated;
        renderInfo();
        loadRelated(); // đổi môn thì tải lại tài liệu tương tự
        closeEdit();
      },
      function (error) {
        setSaving(false);
        setEditStatus(saveErrorMessage(error), true);
        if (error.status === 401) {
          edit.status.appendChild(document.createTextNode(" "));
          var login = el("a", "", "Đăng nhập");
          login.href = "dang-nhap.html";
          login.addEventListener("click", function (clickEvent) {
            clickEvent.preventDefault();
            KTL.requireLogin();
          });
          edit.status.appendChild(login);
        }
      }
    );
  });

  /* ---------- Xóa (chủ bài) ---------- */

  els.deleteButton.addEventListener("click", function () {
    if (!post || !post.isOwner || els.deleteButton.disabled) return;
    var ok = window.confirm(
      "Xóa tài liệu \"" + post.title + "\"?\n\nTệp sẽ bị xóa khỏi kho lưu trữ và không khôi phục được."
    );
    if (!ok) return;

    els.deleteButton.disabled = true;
    iconText(els.deleteButton, "rotate-cw", "Đang xóa...");
    KTL.request("/posts/" + encodeURIComponent(post.id), { method: "DELETE" }).then(
      function () {
        location.href = "tai-lieu.html?mine=1";
      },
      function (error) {
        els.deleteButton.disabled = false;
        iconText(els.deleteButton, "trash-2", "Xóa");
        var message = error.status === 404 ? "Tài liệu không còn tồn tại." : saveErrorMessage(error);
        window.alert("Không xóa được tài liệu. " + message);
      }
    );
  });

  /* ---------- Khởi động ---------- */

  load();
})();
