/*
 * Kho tài liệu (tai-lieu.html): GET /posts kèm bộ lọc, tìm kiếm, sắp xếp, phân trang.
 * Bộ lọc ghi lên URL (?subject=ly,hoa&grade=12&q=...) nên tải lại trang hay gửi link vẫn giữ nguyên.
 * ?mine=1 = "Bài đăng của tôi" (cần đăng nhập): gồm cả video và bài "Chỉ mình tôi".
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  var LIMIT = 12;
  var SEARCH_DELAY_MS = 400;
  var MAX_SEARCH_LENGTH = 100;
  var LIST_FILTERS = ["subject", "grade", "docType", "ext"];
  var SORTS = ["newest", "views", "downloads"];
  // Biểu tượng trên ảnh bìa theo môn
  var SUBJECT_ICONS = {
    toan: "calculator", ly: "atom", hoa: "flask-conical", sinh: "leaf", van: "feather",
    anh: "languages", su: "landmark", dia: "globe", gdcd: "scale", tin: "monitor",
  };

  var urlParams = new URLSearchParams(location.search);
  var mine = urlParams.get("mine") === "1";
  if (mine && !KTL.requireLogin()) return;

  var els = {
    filters: document.querySelector(".filters"),
    search: document.getElementById("filter-q"),
    apply: document.getElementById("apply-filters"),
    sort: document.getElementById("sort"),
    results: document.getElementById("lib-results"),
    count: document.getElementById("results-count"),
    chips: document.getElementById("active-filters"),
    state: document.getElementById("lib-state"),
    grid: document.getElementById("doc-grid"),
    pagination: document.getElementById("pagination"),
    template: document.getElementById("doc-card-template"),
  };

  // Bộ lọc đang áp dụng. Ô tick mà chưa bấm "Áp dụng bộ lọc" thì chưa vào đây.
  // ext giữ value của từng ô Định dạng, ví dụ ["pdf", "doc,docx"].
  var applied = emptyFilters();
  applied.sort = "newest";
  applied.page = 1;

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

  function emptyFilters() {
    return { subject: [], grade: [], docType: [], ext: [], hasAnswer: false, q: "" };
  }

  function inputs(name) {
    return Array.prototype.slice.call(els.filters.querySelectorAll('input[name="' + name + '"]'));
  }

  function splitList(value) {
    return String(value || "").split(",").map(function (item) { return item.trim().toLowerCase(); }).filter(Boolean);
  }

  // Chữ trên ô lọc: "Vật lí", "Lớp 12", "PDF"
  function labelOf(name, value) {
    var input = inputs(name).filter(function (item) { return item.value === value; })[0];
    return input ? input.parentElement.textContent.trim() : value;
  }

  function hasFilters() {
    return LIST_FILTERS.some(function (name) { return applied[name].length; }) || applied.hasAnswer || Boolean(applied.q);
  }

  // Lỗi khi tải danh sách → câu tiếng Việt
  function errorMessage(error) {
    var status = error && error.status;
    var message = (error && error.message) || "";
    if (status === 401) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.";
    if (status === 503) return "Máy chủ đang bận, vui lòng thử lại sau.";
    if (!status && /failed to fetch|network/i.test(message)) return "Mất kết nối mạng, vui lòng thử lại.";
    return message || "Có lỗi xảy ra, vui lòng thử lại.";
  }

  /* ---------- URL ↔ bộ lọc ↔ các ô trên trang ---------- */

  // Đọc bộ lọc từ URL; giá trị không có trên trang thì bỏ qua
  function readUrl() {
    LIST_FILTERS.forEach(function (name) {
      var values = splitList(urlParams.get(name));
      applied[name] = inputs(name)
        .filter(function (input) {
          // Ô Định dạng ứng với nhiều đuôi: có một đuôi trong URL là tick
          return splitList(input.value).some(function (value) { return values.indexOf(value) >= 0; });
        })
        .map(function (input) { return input.value; });
    });
    applied.hasAnswer = ["1", "true"].indexOf(urlParams.get("hasAnswer")) >= 0;
    applied.q = (urlParams.get("q") || "").trim().slice(0, MAX_SEARCH_LENGTH);
    var sort = urlParams.get("sort");
    applied.sort = SORTS.indexOf(sort) >= 0 ? sort : "newest";
    var page = parseInt(urlParams.get("page"), 10);
    applied.page = page > 0 ? page : 1;
  }

  // Tick các ô theo bộ lọc đang áp dụng
  function writeForm() {
    LIST_FILTERS.forEach(function (name) {
      inputs(name).forEach(function (input) { input.checked = applied[name].indexOf(input.value) >= 0; });
    });
    inputs("hasAnswer")[0].checked = applied.hasAnswer;
    els.search.value = applied.q;
    els.sort.value = applied.sort;
  }

  // Lấy bộ lọc từ các ô đang tick (bấm "Áp dụng bộ lọc")
  function readForm() {
    LIST_FILTERS.forEach(function (name) {
      applied[name] = inputs(name).filter(function (input) { return input.checked; }).map(function (input) { return input.value; });
    });
    applied.hasAnswer = inputs("hasAnswer")[0].checked;
    applied.q = els.search.value.trim().slice(0, MAX_SEARCH_LENGTH);
  }

  // Tham số chung cho URL trang và API
  function filterParams(page) {
    return {
      mine: mine ? 1 : undefined,
      subject: applied.subject,
      grade: applied.grade,
      docType: applied.docType,
      ext: applied.ext,
      hasAnswer: applied.hasAnswer ? 1 : undefined,
      q: applied.q,
      sort: applied.sort === "newest" ? undefined : applied.sort,
      page: page > 1 ? page : undefined,
    };
  }

  function pageHref(page) {
    var params = new URLSearchParams();
    var values = filterParams(page);
    Object.keys(values).forEach(function (name) {
      var value = values[name];
      if (Array.isArray(value)) value = value.join(",");
      if (value !== undefined && value !== "") params.set(name, value);
    });
    var text = params.toString().replace(/%2C/g, ",");
    return location.pathname + (text ? "?" + text : "");
  }

  /* ---------- Tải danh sách ---------- */

  var requestId = 0;

  function load() {
    var id = ++requestId;
    history.replaceState(null, "", pageHref(applied.page));
    renderChips();
    showLoading();

    var query = filterParams(applied.page);
    query.kind = mine ? undefined : "document"; // trang của tôi: cả tài liệu lẫn video
    query.sort = applied.sort;
    query.page = applied.page;
    query.limit = LIMIT;

    KTL.request("/posts", { query: query }).then(
      function (data) {
        if (id !== requestId) return; // đã có yêu cầu mới hơn
        var pagination = data.pagination || {};
        // Trang trong URL lớn hơn số trang hiện có (vd sau khi lọc): về trang cuối
        if (!data.items.length && pagination.total > 0 && applied.page > pagination.totalPages) {
          applied.page = pagination.totalPages;
          return load();
        }
        render(data.items, pagination);
      },
      function (error) {
        if (id !== requestId) return;
        showError(error);
      }
    );
  }

  // Áp dụng thay đổi: về trang 1, tải lại, cuộn tới đầu danh sách (xem scrollToResults)
  function reload(evenDown) {
    applied.page = 1;
    load();
    scrollToResults(evenDown);
  }

  /* ---------- Hiển thị ---------- */

  function showLoading() {
    els.results.setAttribute("aria-busy", "true");
    els.count.textContent = "Đang tải...";
    if (els.grid.children.length) {
      els.grid.classList.add("is-loading");
    } else {
      showState("file-text", "Đang tải " + (mine ? "bài đăng" : "tài liệu") + "...");
    }
  }

  // Khung giữa trang: đang tải / lỗi / không có kết quả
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
  }

  function button(text, className, onClick, iconName) {
    var node = el("button", className);
    node.type = "button";
    if (iconName) node.appendChild(icon(iconName));
    node.appendChild(document.createTextNode(text));
    node.addEventListener("click", onClick);
    return node;
  }

  function uploadLink() {
    var link = el("a", "btn btn-primary");
    link.href = "dang-tai.html";
    link.appendChild(icon("cloud-upload"));
    link.appendChild(document.createTextNode("Đăng tài liệu"));
    return link;
  }

  function showError(error) {
    els.results.removeAttribute("aria-busy");
    els.grid.classList.remove("is-loading");
    els.grid.replaceChildren();
    els.pagination.hidden = true;
    els.count.textContent = "";
    var actions = [button("Thử lại", "btn", load, "rotate-cw")];
    if (error && error.status === 401) {
      actions.unshift(button("Đăng nhập", "btn btn-primary", function () { KTL.requireLogin(); }, "key-round"));
    }
    showState("triangle-alert", "Không tải được danh sách", errorMessage(error), actions, true);
  }

  function render(items, pagination) {
    els.results.removeAttribute("aria-busy");
    els.grid.classList.remove("is-loading");
    els.grid.replaceChildren();
    items.forEach(function (post) { els.grid.appendChild(card(post)); });

    var total = pagination.total || 0;
    els.count.replaceChildren(
      document.createTextNode(mine ? "Bạn có " : "Tìm thấy "),
      el("b", "", total.toLocaleString("vi-VN")),
      document.createTextNode(mine ? " bài đăng" : " tài liệu")
    );

    if (items.length) {
      els.state.hidden = true;
    } else if (mine && !hasFilters()) {
      showState("folder-open", "Bạn chưa có bài đăng nào", "Tài liệu và video bạn đăng sẽ hiện ở đây.", [uploadLink()]);
    } else {
      var actions = hasFilters() ? [button("Xóa bộ lọc", "btn", clearAll, "rotate-ccw")] : [];
      actions.push(uploadLink());
      showState("search", "Chưa có tài liệu nào phù hợp", "Thử bỏ bớt bộ lọc hoặc tìm bằng từ khóa khác.", actions);
    }
    renderPagination(pagination.page || applied.page, pagination.totalPages || 0);
  }

  // Màu avatar cố định theo tên (av-1 ... av-8)
  function avatarColor(name) {
    var sum = 0;
    String(name || "").split("").forEach(function (char) { sum += char.charCodeAt(0); });
    return (sum % 8) + 1;
  }

  // "Lớp 12 · Đề thi thử", "Lớp 11 · Video · 45:10", "2,4 MB"
  function metaText(post) {
    var parts = [];
    if (post.grade) parts.push("Lớp " + post.grade);
    if (post.kind === "video") {
      parts.push("Video");
      if (post.durationSec) parts.push(KTL.formatDuration(post.durationSec));
    } else if (post.docTypeLabel) {
      parts.push(post.docTypeLabel);
    } else if (post.file && post.file.size) {
      parts.push(KTL.formatBytes(post.file.size));
    }
    return parts.join(" · ");
  }

  // Thẻ tài liệu dựng từ <template id="doc-card-template">
  function card(post) {
    var node = els.template.content.firstElementChild.cloneNode(true);
    var isVideo = post.kind === "video";
    var url = (isVideo ? "xem-bai-giang.html" : "chi-tiet-tai-lieu.html") + "?id=" + encodeURIComponent(post.id);
    var subjectClass = "sub-" + post.subject;
    var ext = (post.file && post.file.ext) || "";

    var thumb = node.querySelector(".doc-thumb");
    thumb.href = url;
    thumb.classList.add(subjectClass);
    // Ảnh bìa trùng link với tiêu đề: bỏ khỏi thứ tự Tab và trình đọc màn hình
    thumb.tabIndex = -1;
    thumb.setAttribute("aria-hidden", "true");
    node.querySelector(".doc-type").textContent = ext ? ext.toUpperCase() : isVideo ? "VIDEO" : "TỆP";
    node.querySelector(".paper-mini .i").className = "i i-" + (isVideo ? "circle-play" : SUBJECT_ICONS[post.subject] || "file-text");
    if (post.visibility === "private") {
      var badge = el("span", "badge doc-private");
      badge.appendChild(icon("lock"));
      badge.appendChild(document.createTextNode("Chỉ mình tôi"));
      thumb.appendChild(badge);
    }

    var subject = node.querySelector(".subject");
    subject.classList.add(subjectClass);
    subject.textContent = post.subjectLabel || "Khác";
    node.querySelector(".doc-meta-text").textContent = metaText(post);

    var title = node.querySelector(".doc-title a");
    title.href = url;
    title.textContent = post.title;

    var owner = post.owner || {};
    var avatar = node.querySelector(".avatar");
    avatar.className = "avatar avatar-xs av-" + avatarColor(owner.name);
    KTL.fillAvatar(avatar, owner);
    node.querySelector(".doc-author-name").textContent = owner.name || "Ẩn danh";

    var stats = post.stats || {};
    node.querySelector(".doc-views").textContent = KTL.formatNumber(stats.views || 0);
    node.querySelector(".doc-downloads").textContent = KTL.formatNumber(stats.downloads || 0);
    return node;
  }

  /* ---------- Chip bộ lọc đang áp dụng ---------- */

  function chip(text, onRemove) {
    var node = el("button", "chip active", text + " ");
    node.type = "button";
    node.setAttribute("aria-label", "Bỏ lọc " + text);
    node.appendChild(icon("x"));
    node.addEventListener("click", onRemove);
    return node;
  }

  function renderChips() {
    var chips = [];
    LIST_FILTERS.forEach(function (name) {
      if (!applied[name].length) return;
      var text = applied[name].map(function (value) { return labelOf(name, value); }).join(", ");
      chips.push(chip(text, function () {
        applied[name] = [];
        writeForm();
        reload();
      }));
    });
    if (applied.hasAnswer) {
      chips.push(chip("Có đáp án", function () {
        applied.hasAnswer = false;
        writeForm();
        reload();
      }));
    }
    if (applied.q) {
      chips.push(chip("Từ khóa: " + applied.q, function () {
        applied.q = "";
        writeForm();
        reload();
      }));
    }
    if (chips.length) chips.push(button("Xóa tất cả", "chip", clearAll, "rotate-ccw"));
    els.chips.replaceChildren.apply(els.chips, chips);
    els.chips.hidden = !chips.length;
  }

  function clearAll() {
    var keep = { sort: applied.sort };
    applied = emptyFilters();
    applied.sort = keep.sort;
    writeForm();
    reload();
  }

  /* ---------- Phân trang ---------- */

  // 1 … 4 5 6 … 20
  function pageNumbers(page, totalPages) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, function (_, index) { return index + 1; });
    }
    var pages = [1];
    var start = Math.max(2, page - 1);
    var end = Math.min(totalPages - 1, page + 1);
    if (page <= 3) end = 4;
    if (page >= totalPages - 2) start = totalPages - 3;
    if (start > 2) pages.push("…");
    for (var number = start; number <= end; number++) pages.push(number);
    if (end < totalPages - 1) pages.push("…");
    pages.push(totalPages);
    return pages;
  }

  function pageLink(page, content, label, disabled, current) {
    var link = el("a");
    if (typeof content === "string") link.textContent = content;
    else link.appendChild(content);
    if (label) link.setAttribute("aria-label", label);
    if (current) link.setAttribute("aria-current", "page");
    if (disabled) {
      link.setAttribute("aria-disabled", "true");
      return link;
    }
    link.href = pageHref(page);
    link.addEventListener("click", function (event) {
      event.preventDefault();
      if (current) return;
      applied.page = page;
      load();
      scrollToResults();
    });
    return link;
  }

  function renderPagination(page, totalPages) {
    els.pagination.replaceChildren();
    els.pagination.hidden = totalPages <= 1;
    if (totalPages <= 1) return;

    els.pagination.appendChild(pageLink(page - 1, icon("chevron-left"), "Trang trước", page <= 1));
    pageNumbers(page, totalPages).forEach(function (number) {
      if (number === "…") {
        var gap = el("a", "ellipsis", "…");
        gap.setAttribute("aria-disabled", "true");
        els.pagination.appendChild(gap);
      } else {
        els.pagination.appendChild(pageLink(number, String(number), "Trang " + number, false, number === page));
      }
    });
    els.pagination.appendChild(pageLink(page + 1, icon("chevron-right"), "Trang sau", page >= totalPages));
  }

  // Đầu danh sách đã cuộn qua thì cuộn lên. evenDown: cả khi nó còn ở nửa dưới màn hình
  // (điện thoại: bộ lọc nằm trên danh sách, bấm "Áp dụng bộ lọc" xong thì cuộn xuống kết quả).
  function scrollToResults(evenDown) {
    var header = document.querySelector(".site-header");
    var top = els.results.getBoundingClientRect().top + window.scrollY - (header ? header.offsetHeight : 0) - 16;
    if (top < window.scrollY || (evenDown && top > window.scrollY + window.innerHeight / 2)) {
      window.scrollTo({ top: top, behavior: "smooth" });
    }
  }

  /* ---------- Sự kiện ---------- */

  var searchTimer = null;

  function applySearch() {
    clearTimeout(searchTimer);
    var q = els.search.value.trim().slice(0, MAX_SEARCH_LENGTH);
    if (q === applied.q) return;
    applied.q = q;
    reload();
  }

  // Ngừng gõ 400 ms thì tìm; Enter hoặc bấm X trong ô thì tìm ngay
  els.search.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applySearch, SEARCH_DELAY_MS);
  });
  els.search.addEventListener("search", applySearch);

  els.apply.addEventListener("click", function () {
    readForm();
    reload(true);
  });

  els.sort.addEventListener("change", function () {
    applied.sort = SORTS.indexOf(els.sort.value) >= 0 ? els.sort.value : "newest";
    reload();
  });

  /* ---------- Khởi động ---------- */

  if (mine) {
    document.getElementById("page-title").textContent = "Bài đăng của tôi";
    document.getElementById("page-desc").textContent = "Tài liệu và video bạn đã đăng, gồm cả bài để chế độ Chỉ mình tôi.";
    var crumb = document.querySelector(".breadcrumb span");
    if (crumb) crumb.textContent = "Bài đăng của tôi";
    els.search.placeholder = "Tìm trong bài của tôi...";
    document.title = "Bài đăng của tôi · Kho Tài Liệu";
  }

  readUrl();
  writeForm();
  load();
})();
