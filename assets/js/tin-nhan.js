/*
 * Trang tin-nhan.html: hộp hỏi đáp theo bài đăng (social-media/docs/PLAN-hoi-dap-theo-bai.md mục HD-6).
 * Cần assets/js/api.js và assets/js/hoi-dap.js nạp trước.
 *
 * - Cột trái: GET /chat/inbox (filter: all | unread | mine), "Xem thêm", tự làm mới mỗi 60 giây khi tab hiện.
 * - Cột giữa: KTL.qa.mount(..., { fill: true }). Đổi phòng thì destroy phòng cũ trước. Ghi ?post=<id> lên URL.
 * - Cột phải: thông tin bài đăng, link "Mở bài", người đang xem (presence), Tắt / Bật thông báo, Bỏ theo dõi.
 * - Điện thoại (≤ 860px): vào trang không có ?post thì chỉ hiện danh sách; chọn phòng thì hiện khung chat + nút quay lại.
 */
(function () {
  "use strict";

  if (!KTL.requireLogin()) return;

  var PAGE_LIMIT = 20;
  var REFRESH_EVERY_MS = 60 * 1000;
  var MOBILE_MAX_PX = 860;
  var EXCERPT_LENGTH = 80;

  var SUBJECT_SHORT = {
    toan: "TO",
    ly: "LÍ",
    hoa: "HÓ",
    sinh: "SI",
    van: "VĂ",
    anh: "AN",
    su: "SỬ",
    dia: "ĐỊ",
    gdcd: "GD",
    tin: "TI",
    khac: "KH",
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    return el("i", "i i-" + name);
  }

  function isMobile() {
    return window.innerWidth <= MOBILE_MAX_PX;
  }

  function postHref(post) {
    var page = post.kind === "video" ? "xem-bai-giang.html" : "chi-tiet-tai-lieu.html";
    return page + "?id=" + encodeURIComponent(post.id);
  }

  function subjectShort(post) {
    if (post && post.subject && SUBJECT_SHORT[post.subject]) return SUBJECT_SHORT[post.subject];
    var label = (post && post.subjectLabel) || "KH";
    return label.slice(0, 2).toUpperCase();
  }

  function avatarColor(name) {
    var sum = 0;
    String(name || "").split("").forEach(function (ch) { sum += ch.charCodeAt(0); });
    return "av-" + ((sum % 8) + 1);
  }

  function excerptOf(text) {
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    return clean.length > EXCERPT_LENGTH ? clean.slice(0, EXCERPT_LENGTH - 1) + "…" : clean;
  }

  function formatRoomTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date)) return "";
    var diff = (Date.now() - date.getTime()) / 1000;
    if (diff < 60) return "Vừa xong";
    var now = new Date();
    if (date.toDateString() === now.toDateString()) {
      return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
    }
    return KTL.timeAgo(iso);
  }

  function fillThumb(node, post, isLarge) {
    node.className = "conv-thumb" + (isLarge ? " is-lg" : "") + (post && post.subject ? " sub-" + post.subject : "");
    node.replaceChildren();
    if (post && post.thumbnailUrl) {
      var img = document.createElement("img");
      img.src = post.thumbnailUrl;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", function () {
        node.textContent = subjectShort(post);
      });
      node.appendChild(img);
    } else {
      node.textContent = subjectShort(post);
    }
  }

  function urlPostId() {
    return new URLSearchParams(location.search).get("post") || "";
  }

  function setUrlPost(postId, replace) {
    var url = new URL(location.href);
    if (postId) url.searchParams.set("post", postId);
    else url.searchParams.delete("post");
    if (replace) history.replaceState({ post: postId || "" }, "", url.toString());
    else history.pushState({ post: postId || "" }, "", url.toString());
  }

  /* ---------- DOM ---------- */

  var els = {
    app: byId("inbox-app"),
    tabs: byId("inbox-tabs"),
    list: byId("inbox-list"),
    moreWrap: byId("inbox-more"),
    moreBtn: byId("inbox-more-btn"),
    bar: byId("inbox-bar"),
    back: byId("inbox-back"),
    barTitle: byId("inbox-bar-title"),
    barOpen: byId("inbox-bar-open"),
    empty: byId("chat-empty"),
    mount: byId("qa-mount"),
    infoContent: byId("info-content"),
    infoThumb: byId("info-thumb"),
    infoTitle: byId("info-title"),
    infoOwner: byId("info-owner"),
    infoOpen: byId("info-open"),
    infoKind: byId("info-kind"),
    infoCount: byId("info-count"),
    presenceSection: byId("info-presence-section"),
    presenceTitle: byId("info-presence-title"),
    presenceList: byId("info-presence-list"),
    mute: byId("info-mute"),
    unfollow: byId("info-unfollow"),
  };

  /* ---------- Trạng thái ---------- */

  var state = {
    filter: "all",
    items: [],
    page: 1,
    totalPages: 1,
    loading: false,
    loaded: false,
    activeId: urlPostId(),
    activeItem: null, // mục của phòng đang mở (có thể không nằm trong items khi mở link ?post=)
    qa: null,
    refreshTimer: null,
    requestSeq: 0,
  };

  function findItem(postId) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].post && state.items[i].post.id === postId) return state.items[i];
    }
    return null;
  }

  /* ---------- Vẽ danh sách phòng (cột trái) ---------- */

  function renderEmptyState() {
    var box = el("div", "inbox-state");
    box.appendChild(icon("message-circle"));
    var title = state.filter === "unread"
      ? "Không có phòng chưa đọc"
      : state.filter === "mine"
        ? "Chưa có hỏi đáp ở bài của bạn"
        : "Chưa có hỏi đáp nào";
    box.appendChild(el("b", null, title));
    box.appendChild(el("span", null, "Mở một bài giảng hoặc tài liệu để đặt câu hỏi hoặc bấm Theo dõi."));
    var links = el("div", "inbox-state-links");
    var vidLink = el("a", "btn btn-sm", "Xem bài giảng");
    vidLink.href = "bai-giang.html";
    var docLink = el("a", "btn btn-sm", "Xem tài liệu");
    docLink.href = "tai-lieu.html";
    links.append(vidLink, docLink);
    box.appendChild(links);
    els.list.replaceChildren(box);
  }

  function renderErrorState() {
    var box = el("div", "inbox-state");
    box.append(icon("triangle-alert"), el("b", null, "Không tải được danh sách hỏi đáp"));
    var retry = el("button", "btn btn-sm", "Thử lại");
    retry.type = "button";
    retry.addEventListener("click", function () { loadInbox(1, false); });
    box.appendChild(retry);
    els.list.replaceChildren(box);
  }

  function renderRow(item) {
    var post = item.post;
    var row = el("button", "conv");
    row.type = "button";
    row.dataset.postId = post.id;
    if (item.unread > 0) row.classList.add("unread");
    if (post.id === state.activeId) row.classList.add("active");

    var thumb = el("span", "conv-thumb");
    fillThumb(thumb, post, false);

    var body = el("div", "conv-body");
    var top = el("div", "conv-top");
    top.append(el("b", null, post.title), el("small", null, formatRoomTime(item.lastMessageAt)));

    var last = el("div", "conv-last");
    var preview = item.lastMessage
      ? (item.lastMessage.authorName ? item.lastMessage.authorName + ": " : "") + (item.lastMessage.excerpt || "Tin nhắn đã bị xóa")
      : "Chưa có câu hỏi nào";
    last.appendChild(el("p", null, preview));

    var icons = el("span", "conv-last-icons");
    if (item.muted) {
      var mutedIcon = icon("bell-off");
      mutedIcon.classList.add("conv-muted");
      mutedIcon.title = "Đã tắt thông báo";
      icons.appendChild(mutedIcon);
    }
    if (item.unread > 0) {
      icons.appendChild(el("span", "unread-count", item.unread > 99 ? "99+" : String(item.unread)));
    }
    if (icons.childNodes.length) last.appendChild(icons);

    body.append(top, last);
    row.append(thumb, body);
    row.addEventListener("click", function () { openRoom(post.id, item, true); });
    return row;
  }

  function renderList() {
    if (!state.items.length) {
      renderEmptyState();
      els.moreWrap.hidden = true;
      return;
    }
    var frag = document.createDocumentFragment();
    state.items.forEach(function (item) { frag.appendChild(renderRow(item)); });
    els.list.replaceChildren(frag);
    els.moreWrap.hidden = state.page >= state.totalPages;
  }

  function updateRowElement(item) {
    if (!item || !item.post) return;
    var existing = els.list.querySelector('[data-post-id="' + CSS.escape(item.post.id) + '"]');
    if (existing) existing.replaceWith(renderRow(item));
  }

  /* ---------- Cột phải (thông tin bài) ---------- */

  function renderPresence(members) {
    var list = members || [];
    els.presenceSection.hidden = !list.length;
    if (!list.length) return;
    els.presenceTitle.textContent = "Đang xem (" + list.length + ")";
    var frag = document.createDocumentFragment();
    list.forEach(function (member) {
      var row = el("div", "member");
      var av = el("span", "avatar avatar-sm " + avatarColor(member.name));
      KTL.fillAvatar(av, member);
      var dot = el("span", "presence");
      av.appendChild(dot);
      var meta = el("span", null, member.name || "Ẩn danh");
      if (member.typing) meta.appendChild(el("small", null, "Đang soạn tin..."));
      row.append(av, meta);
      frag.appendChild(row);
    });
    els.presenceList.replaceChildren(frag);
  }

  function renderInfo() {
    var item = state.activeItem;
    if (!item || !item.post) {
      els.infoContent.hidden = true;
      els.bar.classList.remove("is-shown");
      return;
    }
    var post = item.post;
    var href = postHref(post);
    fillThumb(els.infoThumb, post, true);
    els.infoTitle.textContent = post.title;
    els.infoOwner.textContent = post.owner && post.owner.name ? "Người đăng: " + post.owner.name : "";
    els.infoOpen.href = href;
    els.infoKind.textContent = post.kind === "video" ? "Bài giảng" : "Tài liệu";
    els.infoCount.textContent = String(item.messageCount || 0);
    els.mute.checked = Boolean(item.muted);
    els.infoContent.hidden = false;

    els.barTitle.textContent = post.title;
    els.barOpen.href = href;
    els.bar.classList.add("is-shown");
  }

  /* ---------- Mở / đóng phòng (cột giữa) ---------- */

  function destroyRoom() {
    if (state.qa) {
      state.qa.destroy();
      state.qa = null;
    }
    els.mount.replaceChildren();
    renderPresence([]);
  }

  function clearRoom(updateUrl) {
    destroyRoom();
    state.activeId = "";
    state.activeItem = null;
    els.app.classList.remove("has-room");
    els.mount.hidden = true;
    els.empty.hidden = false;
    renderInfo();
    renderList();
    if (updateUrl) setUrlPost("", false);
  }

  function moveToTop(postId, message) {
    var idx = state.items.findIndex(function (it) { return it.post && it.post.id === postId; });
    if (idx < 0) return;
    var item = state.items[idx];
    item.lastMessage = {
      authorName: (message.author && message.author.name) || "",
      excerpt: excerptOf(message.content),
      userKey: (message.author && message.author.userKey) || "",
    };
    item.lastMessageAt = message.createdAt || new Date().toISOString();
    state.items.splice(idx, 1);
    state.items.unshift(item);
    renderList();
  }

  function mountRoom(postId, item) {
    destroyRoom();
    state.activeId = postId;
    state.activeItem = item || { post: { id: postId, kind: "video", title: "Đang tải...", subject: "", owner: {} }, unread: 0, muted: false, messageCount: 0 };
    els.app.classList.add("has-room");
    els.empty.hidden = true;
    els.mount.hidden = false;
    renderInfo();
    renderList();

    state.qa = KTL.qa.mount(els.mount, {
      postId: postId,
      title: (item && item.post && item.post.title) || "Hỏi đáp",
      showCount: false,
      fill: true,
      onCount: function (count) {
        if (state.activeItem && state.activeItem.post.id === postId) {
          state.activeItem.messageCount = count;
          els.infoCount.textContent = String(count);
        }
        var found = findItem(postId);
        if (found) found.messageCount = count;
      },
      onRead: function () {
        var found = findItem(postId);
        if (found && found.unread > 0) {
          found.unread = 0;
          updateRowElement(found);
        }
        if (state.activeItem && state.activeItem.post.id === postId) state.activeItem.unread = 0;
      },
      onPresence: function (members) {
        if (state.activeId === postId) renderPresence(members);
      },
      onMute: function (muted) {
        if (state.activeItem && state.activeItem.post.id === postId) {
          state.activeItem.muted = muted;
          els.mute.checked = Boolean(muted);
        }
        var found = findItem(postId);
        if (found) {
          found.muted = muted;
          updateRowElement(found);
        }
      },
      onFollow: function (following) {
        if (!following) removeRoomFromList(postId);
      },
      onLastMessage: function (message) {
        moveToTop(postId, message);
      },
    });

    // Nếu mở trực tiếp bằng ?post=<id> mà bài chưa có trong danh sách thì tải thông tin bài
    if (!item || !item.post || item.post.title === "Đang tải...") {
      KTL.request("/posts/" + encodeURIComponent(postId)).then(
        function (post) {
          if (state.activeId !== postId || findItem(postId)) return;
          state.activeItem = {
            post: {
              id: post.id,
              kind: post.kind,
              title: post.title,
              subject: post.subject,
              subjectLabel: post.subjectLabel,
              thumbnailUrl: post.thumbnailUrl,
              owner: post.owner || {},
            },
            lastMessage: null,
            lastMessageAt: null,
            messageCount: state.activeItem ? state.activeItem.messageCount : 0,
            unread: 0,
            muted: state.activeItem ? state.activeItem.muted : false,
            isOwner: Boolean(post.isOwner),
          };
          renderInfo();
        },
        function () { /* KTL.qa đã hiện lỗi nếu bài không tồn tại */ }
      );
    }
  }

  function openRoom(postId, item, pushHistory) {
    if (!postId) return;
    if (pushHistory) setUrlPost(postId, false);
    mountRoom(postId, item || findItem(postId));
  }

  function removeRoomFromList(postId) {
    state.items = state.items.filter(function (it) { return it.post && it.post.id !== postId; });
    KTL.chat.refreshBadge();
    if (state.activeId === postId) {
      if (!isMobile() && state.items.length) {
        setUrlPost(state.items[0].post.id, true);
        mountRoom(state.items[0].post.id, state.items[0]);
      } else {
        clearRoom(true);
      }
    } else {
      renderList();
    }
  }

  /* ---------- Tải danh sách hộp tin ---------- */

  function loadInbox(page, append, silent) {
    if (state.loading && append) return Promise.resolve();
    var seq = ++state.requestSeq;
    state.loading = true;
    els.moreBtn.disabled = true;
    if (!silent && !append && !state.items.length) {
      els.list.replaceChildren(el("div", "inbox-state", "Đang tải danh sách..."));
    }
    return KTL.chat.inbox({ filter: state.filter, page: page, limit: PAGE_LIMIT }).then(
      function (data) {
        if (seq !== state.requestSeq) return;
        state.loading = false;
        state.loaded = true;
        els.moreBtn.disabled = false;
        var incoming = data.items || [];
        if (append) {
          var seen = {};
          state.items.forEach(function (it) { seen[it.post.id] = true; });
          incoming.forEach(function (it) { if (!seen[it.post.id]) state.items.push(it); });
          state.page = data.pagination.page;
        } else {
          state.items = incoming;
          state.page = data.pagination.page;
        }
        state.totalPages = data.pagination.totalPages || 1;
        renderList();

        // Cập nhật lại metadata phòng đang mở nếu nằm trong danh sách
        if (state.activeId) {
          var found = findItem(state.activeId);
          if (found) {
            state.activeItem = found;
            renderInfo();
          }
        }

        // Lần mở đầu: chưa có ?post trên URL thì máy tính tự mở phòng đầu danh sách
        if (!silent && !append && !state.activeId && !isMobile() && state.items.length) {
          setUrlPost(state.items[0].post.id, true);
          mountRoom(state.items[0].post.id, state.items[0]);
        }
      },
      function () {
        if (seq !== state.requestSeq) return;
        state.loading = false;
        els.moreBtn.disabled = false;
        if (!silent && !append && !state.items.length) renderErrorState();
      }
    );
  }

  /* ---------- Sự kiện ---------- */

  els.tabs.addEventListener("change", function (event) {
    var input = event.target;
    if (!input || input.name !== "conv-tab") return;
    state.filter = input.value;
    state.items = [];
    state.page = 1;
    state.totalPages = 1;
    loadInbox(1, false);
  });

  els.moreBtn.addEventListener("click", function () {
    if (state.page < state.totalPages) loadInbox(state.page + 1, true);
  });

  els.back.addEventListener("click", function () {
    clearRoom(true);
  });

  els.mute.addEventListener("change", function () {
    if (!state.activeId) return;
    var postId = state.activeId;
    var muted = els.mute.checked;
    els.mute.disabled = true;
    KTL.chat.membership(postId, { muted: muted }).then(
      function (data) {
        els.mute.disabled = false;
        if (state.activeItem && state.activeItem.post.id === postId) state.activeItem.muted = data.muted;
        var found = findItem(postId);
        if (found) {
          found.muted = data.muted;
          updateRowElement(found);
        }
        if (state.qa && state.activeId === postId) state.qa.setMembership(data);
        KTL.chat.refreshBadge();
      },
      function () {
        els.mute.disabled = false;
        els.mute.checked = !muted;
      }
    );
  });

  els.unfollow.addEventListener("click", function () {
    if (!state.activeId) return;
    var postId = state.activeId;
    if (!window.confirm("Bỏ theo dõi phòng hỏi đáp này? Phòng sẽ không còn hiện trong hộp tin của bạn.")) return;
    els.unfollow.disabled = true;
    KTL.chat.membership(postId, { following: false }).then(
      function () {
        els.unfollow.disabled = false;
        removeRoomFromList(postId);
      },
      function () {
        els.unfollow.disabled = false;
      }
    );
  });

  window.addEventListener("popstate", function () {
    var nextId = urlPostId();
    if (nextId === state.activeId) return;
    if (!nextId) clearRoom(false);
    else mountRoom(nextId, findItem(nextId));
  });

  // Tự làm mới danh sách mỗi 60 giây khi tab đang hiện
  function startRefresh() {
    clearInterval(state.refreshTimer);
    state.refreshTimer = setInterval(function () {
      if (document.visibilityState === "visible") loadInbox(1, false, true);
    }, REFRESH_EVERY_MS);
  }

  /* ---------- Khởi chạy ---------- */

  if (state.activeId) {
    mountRoom(state.activeId, null);
  }
  loadInbox(1, false);
  startRefresh();
})();
