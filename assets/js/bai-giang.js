/*
 * Danh sách bài giảng (bai-giang.html): GET /posts?kind=video kèm lọc môn, tìm kiếm, sắp xếp, phân trang.
 * Bộ lọc ghi lên URL (?subject=ly&q=...&sort=views&page=2) nên tải lại trang hay gửi link vẫn giữ nguyên.
 * "Tiếp tục xem" và thanh đã xem trên thẻ: tiến độ xem (KTL.progress, api.js) trên tài khoản khi đã đăng nhập
 * (myProgress của từng bài, GET /progress), trong trình duyệt khi là khách.
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  var LIMIT = 12;
  var SEARCH_DELAY_MS = 400;
  var MAX_SEARCH_LENGTH = 100;
  var SORTS = ["newest", "views"];
  // "Tiếp tục xem": video đã xem hơn 5% và chưa tới 95% (status "watching"), mới nhất trước
  var MAX_CONTINUE = 8;

  var els = {
    search: document.getElementById("lecture-q"),
    sort: document.getElementById("lecture-sort"),
    subjects: Array.prototype.slice.call(document.querySelectorAll('input[name="lecture-subject"]')),
    results: document.getElementById("lecture-results"),
    count: document.getElementById("results-count"),
    state: document.getElementById("lecture-state"),
    grid: document.getElementById("video-grid"),
    pagination: document.getElementById("pagination"),
    template: document.getElementById("video-card-template"),
    continueSection: document.getElementById("continue-section"),
    continueRow: document.getElementById("continue-row"),
    continueTemplate: document.getElementById("continue-template"),
  };

  var applied = { subject: "", q: "", sort: "newest", page: 1 };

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

  function button(text, className, onClick, iconName) {
    var node = el("button", className);
    node.type = "button";
    if (iconName) node.appendChild(icon(iconName));
    node.appendChild(document.createTextNode(text));
    node.addEventListener("click", onClick);
    return node;
  }

  // Màu avatar cố định theo tên (av-1 ... av-8), giống tai-lieu.js
  function avatarColor(name) {
    var sum = 0;
    String(name || "").split("").forEach(function (char) { sum += char.charCodeAt(0); });
    return (sum % 8) + 1;
  }

  function watchUrl(id) {
    return "xem-bai-giang.html?id=" + encodeURIComponent(id);
  }

  // Thanh tiến độ: style="--value: 27.8%"
  function setBar(node, ratio) {
    node.style.setProperty("--value", Math.round(ratio * 1000) / 10 + "%");
  }

  // Ảnh bìa (nếu có) nằm dưới các nhãn trên thẻ; ảnh lỗi thì quay về nền màu theo môn
  function addThumbnail(thumb, url, titleNode) {
    if (!url) return;
    var image = el("img", "vt-image");
    image.src = url;
    image.alt = "";
    image.loading = "lazy";
    image.onerror = function () {
      image.remove();
      if (titleNode) titleNode.hidden = false;
    };
    thumb.insertBefore(image, thumb.firstChild);
    if (titleNode) titleNode.hidden = true;
  }

  function hasFilters() {
    return Boolean(applied.subject || applied.q);
  }

  function subjectLabel(value) {
    var input = els.subjects.filter(function (item) { return item.value === value; })[0];
    return input ? input.parentElement.textContent.trim() : value;
  }

  // Lỗi khi tải danh sách → câu tiếng Việt
  function errorMessage(error) {
    var status = error && error.status;
    var message = (error && error.message) || "";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.";
    if (status === 503) return "Máy chủ đang bận, vui lòng thử lại sau.";
    if (!status && /failed to fetch|network|load failed/i.test(message)) return "Mất kết nối mạng, vui lòng thử lại.";
    return message || "Có lỗi xảy ra, vui lòng thử lại.";
  }

  /* ---------- URL ↔ bộ lọc ---------- */

  function readUrl() {
    var params = new URLSearchParams(location.search);
    var subject = (params.get("subject") || "").trim().toLowerCase();
    applied.subject = els.subjects.some(function (input) { return input.value === subject; }) ? subject : "";
    applied.q = (params.get("q") || "").trim().slice(0, MAX_SEARCH_LENGTH);
    var sort = params.get("sort");
    applied.sort = SORTS.indexOf(sort) >= 0 ? sort : "newest";
    var page = parseInt(params.get("page"), 10);
    applied.page = page > 0 ? page : 1;
  }

  function writeForm() {
    els.subjects.forEach(function (input) { input.checked = input.value === applied.subject; });
    els.search.value = applied.q;
    els.sort.value = applied.sort;
  }

  function pageHref(page) {
    var params = new URLSearchParams();
    if (applied.subject) params.set("subject", applied.subject);
    if (applied.q) params.set("q", applied.q);
    if (applied.sort !== "newest") params.set("sort", applied.sort);
    if (page > 1) params.set("page", page);
    var text = params.toString();
    return location.pathname + (text ? "?" + text : "");
  }

  /* ---------- Tải danh sách ---------- */

  var requestId = 0;

  function load() {
    var id = ++requestId;
    history.replaceState(null, "", pageHref(applied.page));
    showLoading();

    KTL.request("/posts", {
      query: { kind: "video", subject: applied.subject, q: applied.q, sort: applied.sort, page: applied.page, limit: LIMIT },
    }).then(
      function (data) {
        if (id !== requestId) return; // đã có yêu cầu mới hơn
        var pagination = data.pagination || {};
        // Trang trong URL lớn hơn số trang hiện có: về trang cuối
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

  function reload() {
    applied.page = 1;
    load();
  }

  /* ---------- Hiển thị ---------- */

  function showLoading() {
    els.results.setAttribute("aria-busy", "true");
    els.count.textContent = "Đang tải...";
    if (els.grid.children.length) {
      els.grid.classList.add("is-loading");
    } else {
      showState("circle-play", "Đang tải bài giảng...");
    }
  }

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

  function uploadLink() {
    var link = el("a", "btn btn-primary");
    link.href = "dang-tai.html";
    link.appendChild(icon("cloud-upload"));
    link.appendChild(document.createTextNode("Đăng bài giảng"));
    return link;
  }

  function showError(error) {
    els.results.removeAttribute("aria-busy");
    els.grid.classList.remove("is-loading");
    els.grid.replaceChildren();
    els.pagination.hidden = true;
    els.count.textContent = "";
    showState("triangle-alert", "Không tải được danh sách", errorMessage(error), [button("Thử lại", "btn", load, "rotate-cw")], true);
  }

  function render(items, pagination) {
    els.results.removeAttribute("aria-busy");
    els.grid.classList.remove("is-loading");
    // Tiến độ trên tài khoản của từng bài vào bộ nhớ tạm trước khi vẽ thanh đã xem
    items.forEach(function (post) {
      KTL.progress.remember(post.id, post.myProgress, { title: post.title, subject: post.subject });
    });
    els.grid.replaceChildren.apply(els.grid, items.map(card));

    var total = pagination.total || 0;
    var parts = [document.createTextNode("Tìm thấy "), el("b", "", total.toLocaleString("vi-VN")), document.createTextNode(" bài giảng")];
    if (applied.subject) parts.push(document.createTextNode(" · " + subjectLabel(applied.subject)));
    els.count.replaceChildren.apply(els.count, parts);

    if (items.length) {
      els.state.hidden = true;
    } else {
      var actions = hasFilters() ? [button("Xóa bộ lọc", "btn", clearAll, "rotate-ccw")] : [];
      actions.push(uploadLink());
      showState(
        "search",
        hasFilters() ? "Chưa có bài giảng nào phù hợp" : "Chưa có bài giảng nào",
        hasFilters() ? "Thử chọn môn khác hoặc tìm bằng từ khóa khác." : "Bài giảng giáo viên đăng sẽ hiện ở đây.",
        actions
      );
    }
    renderPagination(pagination.page || applied.page, pagination.totalPages || 0);
  }

  // "Đã xem tới 12:34" / "Đã xem hết"; chưa xem thì null
  function resumeText(progress) {
    if (!progress) return null;
    if (KTL.progress.ratio(progress) >= KTL.progress.WATCHED_RATIO) return "Đã xem hết";
    if (progress.t < 1) return null;
    return "Đã xem tới " + KTL.formatDuration(progress.t);
  }

  // Thẻ video dựng từ <template id="video-card-template">
  function card(post) {
    var node = els.template.content.firstElementChild.cloneNode(true);
    var url = watchUrl(post.id);
    var progress = KTL.progress.get(post.id);

    var thumb = node.querySelector(".video-thumb");
    thumb.href = url;
    thumb.classList.add("sub-" + post.subject);
    // Ảnh bìa trùng link với tiêu đề: bỏ khỏi thứ tự Tab và trình đọc màn hình
    thumb.tabIndex = -1;
    thumb.setAttribute("aria-hidden", "true");
    node.querySelector(".vt-subject").textContent = (post.subjectLabel || "Khác") + (post.grade ? " " + post.grade : "");
    var thumbTitle = node.querySelector(".vt-title");
    thumbTitle.textContent = post.title;
    addThumbnail(thumb, post.thumbnailUrl, thumbTitle);

    var duration = node.querySelector(".duration");
    duration.textContent = post.durationSec ? KTL.formatDuration(post.durationSec) : "";
    duration.hidden = !post.durationSec;

    var bar = node.querySelector(".watch-progress");
    var ratio = KTL.progress.ratio(progress);
    setBar(bar.firstElementChild, ratio);
    bar.hidden = ratio <= 0;

    var title = node.querySelector(".video-title a");
    title.href = url;
    title.textContent = post.title;

    var owner = post.owner || {};
    var avatar = node.querySelector(".avatar");
    avatar.className = "avatar avatar-xs av-" + avatarColor(owner.name);
    KTL.fillAvatar(avatar, owner);
    var views = (post.stats && post.stats.views) || 0;
    node.querySelector(".video-meta-text").textContent = (owner.name || "Ẩn danh") + " · " + KTL.formatNumber(views) + " lượt xem";

    var resume = node.querySelector(".video-resume");
    var text = resumeText(progress);
    resume.querySelector(".video-resume-text").textContent = text || "";
    resume.hidden = !text;
    return node;
  }

  /* ---------- Tiếp tục xem ---------- */

  var continueRequest = 0;

  // Đã đăng nhập: GET /progress?status=watching; khách: lọc trong trình duyệt. Lỗi thì ẩn khối,
  // không ảnh hưởng danh sách bên dưới.
  function renderContinue() {
    var id = ++continueRequest;
    KTL.progress.fetchList({ status: "watching", limit: MAX_CONTINUE }).then(function (data) {
      if (id === continueRequest) drawContinue((data && data.items) || []);
    }, function () {
      if (id === continueRequest) els.continueSection.hidden = true;
    });
  }

  function drawContinue(items) {
    els.continueRow.replaceChildren.apply(els.continueRow, items.map(function (item) {
      var node = els.continueTemplate.content.firstElementChild.cloneNode(true);
      var url = watchUrl(item.id);
      var ratio = KTL.progress.ratio(item);
      var title = item.title || "Bài giảng";

      var thumb = node.querySelector(".video-thumb");
      thumb.href = url;
      thumb.classList.add("sub-" + (item.subject || "khac"));
      thumb.setAttribute("aria-label", "Xem tiếp " + title);
      addThumbnail(thumb, item.thumbnailUrl);
      setBar(thumb.querySelector(".watch-progress > span"), ratio);

      node.querySelector("h3").textContent = title;
      node.querySelector(".continue-at").textContent = KTL.formatDuration(item.t);
      node.querySelector(".continue-total").textContent = KTL.formatDuration(item.d);
      var minutesLeft = Math.ceil((item.d - item.t) / 60);
      node.querySelector(".continue-left").textContent = minutesLeft > 0 ? " · còn " + minutesLeft + " phút" : "";
      setBar(node.querySelector(".progress > span"), ratio);
      node.querySelector(".btn").href = url;
      return node;
    }));
    els.continueSection.hidden = !items.length;
  }

  function clearAll() {
    applied.subject = "";
    applied.q = "";
    writeForm();
    reload();
  }

  /* ---------- Phân trang (giống tai-lieu.js) ---------- */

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

  function scrollToResults() {
    var header = document.querySelector(".site-header");
    var top = els.results.getBoundingClientRect().top + window.scrollY - (header ? header.offsetHeight : 0) - 16;
    if (top < window.scrollY) window.scrollTo({ top: top, behavior: "smooth" });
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

  els.sort.addEventListener("change", function () {
    applied.sort = SORTS.indexOf(els.sort.value) >= 0 ? els.sort.value : "newest";
    reload();
  });

  els.subjects.forEach(function (input) {
    input.addEventListener("change", function () {
      if (!input.checked) return;
      applied.subject = input.value;
      reload();
    });
  });

  // Quay lại trang bằng nút Back (trang được giữ trong bộ nhớ đệm): cập nhật tiến độ vừa xem
  window.addEventListener("pageshow", function (event) {
    if (!event.persisted) return;
    renderContinue();
    load();
  });

  /* ---------- Khởi động ---------- */

  readUrl();
  writeForm();
  renderContinue();
  load();
})();
