/*
 * Trang chủ (index.html): khối "Tiếp tục học" = video đang xem dở (đã xem hơn 5%, chưa tới 95%), mới xem nhất trước.
 * Đã đăng nhập: tiến độ trên tài khoản (GET /progress); khách: trong trình duyệt (KTL.progress.fetchList, api.js).
 * Không có video nào, hoặc lỗi, thì ẩn cả khối. Các khối khác của trang vẫn là dữ liệu mẫu.
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  // Bằng số ô của khối mẫu
  var LIMIT = 2;

  var els = {
    card: document.getElementById("resume-card"),
    list: document.getElementById("resume-list"),
    template: document.getElementById("resume-template"),
  };
  if (!els.card) return;

  // Thanh tiến độ: style="--value: 27.8%"
  function setBar(node, ratio) {
    node.style.setProperty("--value", Math.round(ratio * 1000) / 10 + "%");
  }

  function item(progress) {
    var node = els.template.content.firstElementChild.cloneNode(true);
    var url = "xem-bai-giang.html?id=" + encodeURIComponent(progress.id);
    var title = progress.title || "Bài giảng";
    var ratio = KTL.progress.ratio(progress);

    var thumb = node.querySelector(".video-thumb");
    thumb.href = url;
    thumb.classList.add("sub-" + (progress.subject || "khac"));
    thumb.setAttribute("aria-label", "Xem tiếp " + title);
    if (progress.thumbnailUrl) {
      var image = document.createElement("img");
      image.src = progress.thumbnailUrl;
      image.alt = "";
      image.loading = "lazy";
      image.onerror = function () { image.remove(); }; // lỗi thì quay về nền màu theo môn
      thumb.insertBefore(image, thumb.firstChild);
    }
    setBar(thumb.querySelector(".watch-progress > span"), ratio);

    node.querySelector("h4").textContent = title;
    node.querySelector(".resume-at").textContent = KTL.formatDuration(progress.t);
    node.querySelector(".resume-total").textContent = KTL.formatDuration(progress.d);
    setBar(node.querySelector(".progress > span"), ratio);
    return node;
  }

  var requestId = 0;

  function load() {
    var id = ++requestId;
    KTL.progress.fetchList({ status: "watching", limit: LIMIT }).then(function (data) {
      if (id !== requestId) return;
      var items = (data && data.items) || [];
      els.list.replaceChildren.apply(els.list, items.map(item));
      els.card.hidden = !items.length;
    }, function () {
      if (id === requestId) els.card.hidden = true; // lỗi thì chỉ ẩn khối
    });
  }

  // Quay lại trang bằng nút Back (trang nằm trong bộ nhớ đệm): cập nhật phút vừa xem
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) load();
  });

  load();
})();
