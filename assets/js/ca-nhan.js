/*
 * Trang cá nhân (ca-nhan.html): khối "Lịch sử xem bài giảng" và ô "Bài giảng đã xem".
 * Lịch sử lấy bằng KTL.progress.fetchList (api.js): đã đăng nhập → trên tài khoản (GET /progress),
 * khách → trong trình duyệt (kèm lời mời đăng nhập). Mới xem nhất trước, mỗi lần 10 video ("Xem thêm").
 * Xóa một dòng → KTL.progress.remove; "Xóa toàn bộ lịch sử" → KTL.progress.clear.
 * Các khối khác của trang vẫn là dữ liệu mẫu (MR-4 của PLAN-dang-tai-file-video.md).
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  var PAGE_SIZE = 10;
  // Khách: tiến độ trong trình duyệt chỉ có mã môn, không có nhãn từ server
  var SUBJECT_LABELS = {
    toan: "Toán", ly: "Vật lí", hoa: "Hóa học", sinh: "Sinh học", van: "Ngữ văn", anh: "Tiếng Anh",
    su: "Lịch sử", dia: "Địa lí", gdcd: "GDCD", tin: "Tin học", khac: "Khác",
  };

  function byId(id) {
    return document.getElementById(id);
  }

  var els = {
    stat: byId("stat-watched"),
    badge: byId("history-badge"),
    guest: byId("history-guest"),
    login: byId("history-login"),
    state: byId("history-state"),
    list: byId("history-list"),
    template: byId("history-template"),
    foot: byId("history-foot"),
    more: byId("history-more"),
    clear: byId("history-clear"),
  };
  if (!els.list) return;

  var shown = []; // id video đang hiện, theo thứ tự
  var total = 0; // tổng số video trong lịch sử (server / trình duyệt)
  var summary = null; // { total, watching, done }
  var loading = false;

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

  function setBar(node, ratio) {
    node.style.setProperty("--value", Math.round(ratio * 1000) / 10 + "%");
  }

  function lowerFirst(text) {
    return text ? text.charAt(0).toLowerCase() + text.slice(1) : "";
  }

  function isGuest() {
    return !KTL.getUser();
  }

  // Lỗi khi gọi API → câu tiếng Việt
  function errorMessage(error) {
    var status = error && error.status;
    if (status === 401) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.";
    if (status >= 500) return "Máy chủ đang bận, vui lòng thử lại sau.";
    return (error && error.message) || "Có lỗi xảy ra, vui lòng thử lại.";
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

  /* ---------- Chế độ khách / đã đăng nhập ---------- */

  function renderMode() {
    var guest = isGuest();
    els.guest.hidden = !guest;
    iconText(els.badge, "cloud-check", guest ? "Lưu trên trình duyệt này" : "Lưu trên tài khoản");
  }

  // Đăng nhập xong quay lại đúng khối lịch sử
  els.login.addEventListener("click", function (event) {
    event.preventDefault();
    if (location.hash !== "#lich-su-xem") history.replaceState(null, "", location.pathname + location.search + "#lich-su-xem");
    KTL.requireLogin();
  });

  /* ---------- Một dòng lịch sử ---------- */

  // "Vật lí 12 · Cô Trần Thu Hà · xem lần cuối 2 giờ trước"
  function metaText(item) {
    var subject = item.subjectLabel || SUBJECT_LABELS[item.subject] || "";
    var parts = [];
    if (subject) parts.push(subject + (item.grade ? " " + item.grade : ""));
    if (item.ownerName) parts.push(item.ownerName);
    var ago = item.updatedAt ? KTL.timeAgo(item.updatedAt) : "";
    if (ago) parts.push("xem lần cuối " + lowerFirst(ago));
    return parts.join(" · ");
  }

  function row(item) {
    var node = els.template.content.firstElementChild.cloneNode(true);
    var url = "xem-bai-giang.html?id=" + encodeURIComponent(item.id);
    var title = item.title || "Bài giảng";
    var ratio = KTL.progress.ratio(item);
    var finished = ratio >= KTL.progress.WATCHED_RATIO;

    var thumb = node.querySelector(".video-thumb");
    thumb.href = url;
    thumb.classList.add("sub-" + (item.subject || "khac"));
    thumb.setAttribute("aria-label", (finished ? "Xem lại " : "Xem tiếp ") + title);
    if (item.thumbnailUrl) {
      var image = el("img");
      image.src = item.thumbnailUrl;
      image.alt = "";
      image.loading = "lazy";
      image.onerror = function () { image.remove(); };
      thumb.insertBefore(image, thumb.firstChild);
    }
    setBar(thumb.querySelector(".watch-progress > span"), ratio);

    node.querySelector("h3").textContent = title;
    node.querySelector(".meta").textContent = metaText(item);

    var stopAt = node.querySelector(".stop-at");
    if (finished) {
      var badge = el("span", "badge badge-success");
      iconText(badge, "circle-check", "Đã xem hết " + KTL.formatDuration(item.d));
      stopAt.replaceChildren(badge);
    } else {
      stopAt.replaceChildren(
        document.createTextNode("Dừng ở "),
        el("b", "", KTL.formatDuration(item.t)),
        document.createTextNode(" / " + KTL.formatDuration(item.d) + " (" + Math.round(ratio * 100) + "%)")
      );
    }

    var open = node.querySelector(".history-open");
    open.href = url;
    if (finished) {
      open.className = "btn btn-sm history-open";
      iconText(open, "rotate-ccw", "Xem lại");
    } else {
      iconText(open, "play", "Xem tiếp từ " + KTL.formatDuration(item.t));
    }

    var remove = node.querySelector(".history-remove");
    remove.setAttribute("aria-label", "Xóa \"" + title + "\" khỏi lịch sử");
    remove.addEventListener("click", function () { removeRow(item, node, remove); });
    return node;
  }

  /* ---------- Tải, xem thêm ---------- */

  function setMoreBusy(busy) {
    els.more.disabled = busy;
    iconText(els.more, busy ? "rotate-cw" : "chevron-down", busy ? "Đang tải..." : "Xem thêm");
  }

  // Trang kế tiếp tính theo số dòng đang hiện, bỏ dòng đã có: xóa vài dòng rồi "Xem thêm" không bị sót video.
  // Một lần bấm thêm tối đa 10 dòng: trang lấy về toàn dòng đã có (vì vừa xóa) thì lấy tiếp trang sau.
  function load(reset) {
    if (loading) return;
    loading = true;
    if (reset) {
      shown = [];
      els.list.replaceChildren();
      els.foot.hidden = true;
      showState("history", "Đang tải lịch sử xem...");
    }
    setMoreBusy(true);
    fetchPage(0, 0);
  }

  function fetchPage(added, rounds) {
    KTL.progress.fetchList({ status: "all", page: Math.floor(shown.length / PAGE_SIZE) + 1, limit: PAGE_SIZE }).then(
      function (data) {
        summary = data.summary || summary;
        total = (data.pagination && data.pagination.total) || 0;
        (data.items || []).forEach(function (item) {
          if (shown.indexOf(item.id) >= 0 || added >= PAGE_SIZE) return;
          shown.push(item.id);
          els.list.appendChild(row(item));
          added++;
        });
        if (added < PAGE_SIZE && shown.length < total && rounds < 2) return fetchPage(added, rounds + 1);
        loading = false;
        setMoreBusy(false);
        render();
      },
      function (error) {
        loading = false;
        setMoreBusy(false);
        // Lỗi chỉ trong khối này, phần còn lại của trang vẫn dùng được
        showState("triangle-alert", "Không tải được lịch sử xem", errorMessage(error), [
          button("Thử lại", "btn", function () { load(!shown.length); }, "rotate-cw"),
        ], true);
        if (!shown.length) els.stat.textContent = "–";
      }
    );
  }

  function render() {
    els.stat.textContent = summary ? Number(summary.done || 0).toLocaleString("vi-VN") : "–";
    if (!shown.length) {
      var browse = el("a", "btn btn-primary");
      browse.href = "bai-giang.html";
      iconText(browse, "circle-play", "Xem bài giảng");
      showState("circle-play", "Bạn chưa xem bài giảng nào", "Video bạn xem sẽ hiện ở đây, kèm phút đã dừng để xem tiếp.", [browse]);
      els.foot.hidden = true;
      return;
    }
    els.state.hidden = true;
    els.foot.hidden = false;
    els.more.hidden = shown.length >= total;
  }

  els.more.addEventListener("click", function () { load(false); });

  /* ---------- Xóa ---------- */

  function removeRow(item, node, removeButton) {
    removeButton.disabled = true;
    iconText(removeButton, "rotate-cw", "Đang xóa...");
    KTL.progress.remove(item.id).then(function () {
      node.remove();
      shown = shown.filter(function (id) { return id !== item.id; });
      total = Math.max(0, total - 1);
      if (summary) {
        summary.total = Math.max(0, summary.total - 1);
        if (KTL.progress.isWatched(item)) summary.done = Math.max(0, summary.done - 1);
      }
      // Hết dòng trên màn hình mà vẫn còn video: tải tiếp
      if (!shown.length && total > 0) load(true);
      else render();
    }, function (error) {
      removeButton.disabled = false;
      iconText(removeButton, "x", "Xóa khỏi lịch sử");
      window.alert("Không xóa được khỏi lịch sử. " + errorMessage(error));
    });
  }

  els.clear.addEventListener("click", function () {
    var where = isGuest() ? " trên trình duyệt này" : " trên mọi thiết bị";
    if (!window.confirm("Xóa toàn bộ lịch sử xem bài giảng?\n\nPhút đã xem của mọi video" + where + " sẽ mất, không khôi phục được.")) return;
    els.clear.disabled = true;
    KTL.progress.clear().then(function () {
      els.clear.disabled = false;
      shown = [];
      total = 0;
      summary = { total: 0, watching: 0, done: 0 };
      els.list.replaceChildren();
      render();
    }, function (error) {
      els.clear.disabled = false;
      window.alert("Không xóa được lịch sử. " + errorMessage(error));
    });
  });

  /* ---------- Khởi động ---------- */

  // Quay lại trang bằng nút Back (trang nằm trong bộ nhớ đệm): tải lại lịch sử
  window.addEventListener("pageshow", function (event) {
    if (!event.persisted) return;
    renderMode();
    load(true);
  });

  renderMode();
  load(true);
})();
