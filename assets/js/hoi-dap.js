/*
 * Khối hỏi đáp theo bài đăng (social-media/docs/PLAN-hoi-dap-theo-bai.md mục 3.5), dùng chung cho
 * xem-bai-giang.html, chi-tiet-tai-lieu.html và tin-nhan.html. Cần assets/js/api.js nạp trước,
 * CSS: assets/css/hoi-dap.css.
 *
 * KTL.qa.mount(container, options) → { refresh(), setMembership(data), destroy() }
 *   options: postId (bắt buộc), title ("Hỏi đáp"), showCount (mặc định true: "Hỏi đáp (5)"),
 *            fill (true: chiếm hết chiều cao cột, dùng ở tin-nhan.html),
 *            onCount(n) số tin, onRoom(room), onRead() vừa đánh dấu đã đọc,
 *            onFollow(following), onMute(muted), onPresence(members), onLastMessage(message)
 *
 * - Tin mới đến ngay qua realtime (assets/js/realtime.js) khi đã đăng nhập; không có realtime (khách,
 *   server chưa bật Ably, mất kết nối) thì hỏi lại server mỗi 10 giây (khách 30 giây) khi khối đang hiện.
 * - Chỉ kết nối realtime khi khối đang hiện trên màn hình và tab đang mở; tab ẩn quá 2 phút thì ngắt,
 *   mở lại thì lấy bù.
 * - Nội dung tin đưa vào trang bằng textContent; link http(s) dựng bằng DOM.
 */
(function () {
  "use strict";

  var PAGE_SIZE = 30;
  var POLL_USER_MS = 10000;
  var POLL_GUEST_MS = 30000;
  var HIDDEN_LEAVE_MS = 2 * 60 * 1000;
  var NEAR_BOTTOM_PX = 80;
  var NEAR_TOP_PX = 60;
  var MAX_LENGTH = 2000;
  var COUNT_FROM = 1800;
  var READ_DELAY_MS = 1500;
  var TIME_REFRESH_MS = 60 * 1000;
  var FLASH_MS = 6000;
  var EXCERPT_LENGTH = 80;
  var MAX_REVEAL_PAGES = 20;
  var URL_PATTERN = /https?:\/\/[^\s<>"]+/g;

  var LOCKED_TEXT = {
    closed: "Người đăng đã tắt hỏi đáp cho bài này.",
    blocked: "Bạn đã bị người đăng chặn gửi tin trong phần hỏi đáp này.",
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

  function button(className, text, iconName, onClick) {
    var node = el("button", className);
    node.type = "button";
    if (iconName) node.appendChild(icon(iconName));
    if (text) node.appendChild(document.createTextNode(text));
    if (onClick) node.addEventListener("click", onClick);
    return node;
  }

  function noop() {}

  // Màu avatar cố định theo tên (av-1 ... av-8), giống các trang khác
  function avatarColor(name) {
    var sum = 0;
    String(name || "").split("").forEach(function (char) { sum += char.charCodeAt(0); });
    return "av-" + ((sum % 8) + 1);
  }

  function excerptOf(text) {
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    return clean.length > EXCERPT_LENGTH ? clean.slice(0, EXCERPT_LENGTH - 1) + "…" : clean;
  }

  function pad(number) {
    return number < 10 ? "0" + number : String(number);
  }

  function sameDay(a, b) {
    var x = new Date(a);
    var y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }

  function dayLabel(date) {
    var day = new Date(date);
    var today = new Date();
    var yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (sameDay(day, today)) return "Hôm nay";
    if (sameDay(day, yesterday)) return "Hôm qua";
    return pad(day.getDate()) + "/" + pad(day.getMonth() + 1) + "/" + day.getFullYear();
  }

  // "Vừa xong", "5 phút trước"; trong ngày: "08:42"; ngày khác: "21/12 08:42"
  function timeText(date) {
    var time = new Date(date);
    if (isNaN(time)) return "";
    var seconds = (Date.now() - time.getTime()) / 1000;
    if (seconds < 60) return "Vừa xong";
    if (seconds < 3600) return Math.floor(seconds / 60) + " phút trước";
    var clock = pad(time.getHours()) + ":" + pad(time.getMinutes());
    if (sameDay(time, new Date())) return clock;
    return pad(time.getDate()) + "/" + pad(time.getMonth() + 1) + " " + clock;
  }

  function fullTime(date) {
    var time = new Date(date);
    return isNaN(time) ? "" : time.toLocaleString("vi-VN");
  }

  // Chữ thuần + link http(s) thành thẻ a (dựng bằng DOM, không innerHTML)
  function linkify(text) {
    var fragment = document.createDocumentFragment();
    var value = String(text || "");
    var last = 0;
    value.replace(URL_PATTERN, function (match, offset) {
      var url = match.replace(/[.,;:!?)\]}'»]+$/, "");
      if (offset > last) fragment.appendChild(document.createTextNode(value.slice(last, offset)));
      var link = el("a", null, url);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener nofollow";
      fragment.appendChild(link);
      last = offset + url.length;
      return match;
    });
    if (last < value.length) fragment.appendChild(document.createTextNode(value.slice(last)));
    return fragment;
  }

  // Lỗi khi gọi API → câu tiếng Việt
  function errorMessage(error) {
    var status = error && error.status;
    var message = (error && error.message) || "";
    if (status === 401) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    if (status === 403) {
      if (/blocked/i.test(message)) return LOCKED_TEXT.blocked;
      if (/turned off/i.test(message)) return LOCKED_TEXT.closed;
      return "Bạn không có quyền làm việc này.";
    }
    if (status === 404) return "Tin nhắn hoặc bài đăng không còn nữa.";
    if (status === 409) return "Chỉ ghim được tối đa 3 tin, hãy bỏ ghim một tin trước.";
    if (status === 429) return "Bạn thao tác quá nhanh, vui lòng đợi một chút rồi thử lại.";
    if (status === 503) return "Máy chủ đang bận, vui lòng thử lại sau.";
    if (status === 400) return "Nội dung không hợp lệ, vui lòng kiểm tra lại.";
    if (!status) return message || "Mất kết nối mạng, vui lòng thử lại.";
    return "Có lỗi xảy ra, vui lòng thử lại.";
  }

  /* ---------- Khối hỏi đáp ---------- */

  function mount(container, options) {
    options = options || {};
    var postId = options.postId;
    var user = KTL.getUser();
    var tempSeq = 0;

    var state = {
      items: [], // tin, cũ → mới (có cả tin đang gửi: id "tmp-N")
      byId: {},
      hasMore: false,
      pinned: [],
      room: null,
      me: null,
      replyTo: null,
      blockedKeys: {}, // userKey → true: người chủ bài vừa chặn trong phiên này (để menu hiện "Bỏ chặn")
      presence: [],
      loaded: false,
      loadingOlder: false,
      catching: false,
      realtime: null,
      realtimeUp: false,
      realtimeOff: false, // server không có realtime: không thử lại nữa
      joining: false,
      joinedOnce: false,
      visible: false,
      destroyed: false,
    };
    var timers = { poll: null, read: null, leave: null, time: null, flash: null };

    /* --- Dựng khung --- */

    var root = el("section", "qa" + (options.fill ? " qa-fill" : ""));
    root.setAttribute("aria-label", options.title || "Hỏi đáp");

    var head = el("div", "qa-head");
    var headText = el("div", "qa-head-text");
    var titleEl = el("b", null, options.title || "Hỏi đáp");
    var presenceEl = el("small", "qa-presence");
    presenceEl.hidden = true;
    headText.append(titleEl, presenceEl);
    var headActions = el("div", "qa-head-actions");
    var followBtn = button("btn btn-sm qa-follow", "", null, toggleFollow);
    var muteBtn = button("btn btn-sm qa-mute", "", null, toggleMute);
    headActions.append(followBtn, muteBtn);
    head.append(headText, headActions);

    var pinnedEl = el("div", "qa-pinned");
    pinnedEl.hidden = true;

    var body = el("div", "qa-body");
    var list = el("div", "qa-messages");
    list.setAttribute("role", "log");
    list.setAttribute("aria-live", "polite");
    list.tabIndex = 0;
    var olderBtn = button("btn btn-sm qa-older", "Xem tin cũ hơn", "chevron-down", function () { loadOlder(); });
    var newBtn = button("btn btn-primary btn-sm qa-new", "Có tin mới", "arrow-down", function () { scrollToBottom(true); });
    newBtn.hidden = true;
    body.append(list, newBtn);

    var flashEl = el("div", "qa-flash");
    flashEl.hidden = true;
    flashEl.setAttribute("role", "status");
    var noteEl = el("div", "qa-note");
    noteEl.hidden = true;

    var replyBar = el("div", "qa-reply-bar");
    replyBar.hidden = true;
    var replyText = el("span");
    replyBar.append(icon("reply"), replyText, button("icon-btn", "", "x", clearReply));
    replyBar.lastChild.setAttribute("aria-label", "Hủy trả lời");

    var form = el("form", "qa-composer");
    var textarea = el("textarea", "input");
    textarea.rows = 1;
    textarea.maxLength = MAX_LENGTH;
    textarea.placeholder = "Đặt câu hỏi hoặc trả lời...";
    textarea.setAttribute("aria-label", "Nội dung câu hỏi");
    var countEl = el("small", "qa-count");
    countEl.hidden = true;
    var sendBtn = el("button", "btn btn-primary btn-icon");
    sendBtn.type = "submit";
    sendBtn.setAttribute("aria-label", "Gửi");
    sendBtn.appendChild(icon("send-horizontal"));
    form.append(textarea, countEl, sendBtn);
    form.hidden = true;

    var locked = el("div", "qa-locked");
    locked.hidden = true;

    root.append(head, pinnedEl, body, flashEl, noteEl, replyBar, form, locked);
    container.replaceChildren(root);

    /* --- Trạng thái tải --- */

    function showState(kind, error) {
      var box = el("div", "qa-state" + (kind === "error" ? " is-error" : ""));
      if (kind === "loading") {
        box.append(icon("message-circle"), el("span", null, "Đang tải hỏi đáp..."));
      } else if (kind === "error") {
        box.append(icon("triangle-alert"), el("span", null, errorMessage(error)),
          button("btn btn-sm", "Thử lại", "rotate-ccw", function () { load(); }));
      } else {
        box.append(icon("message-circle"), el("b", null, "Chưa có câu hỏi nào"),
          el("span", null, state.room && state.room.canSend ? "Hãy là người đầu tiên đặt câu hỏi!" : "Câu hỏi và trả lời sẽ hiện ở đây."));
      }
      list.replaceChildren(box);
    }

    /* --- Dữ liệu --- */

    function isMine(message) {
      return Boolean(state.me && message.author && message.author.userKey === state.me.userKey);
    }

    function isOwner() {
      return Boolean(state.room && state.room.isOwner);
    }

    function canReact(message) {
      return Boolean(state.me) && !message.deleted && !message.pending && !message.failed &&
        !(state.room && state.room.reason === "blocked");
    }

    function indexItems() {
      state.byId = {};
      state.items.forEach(function (message) { state.byId[message.id] = message; });
    }

    function lastRealId() {
      for (var i = state.items.length - 1; i >= 0; i--) {
        if (!state.items[i].pending && !state.items[i].failed) return state.items[i].id;
      }
      return null;
    }

    function firstRealId() {
      for (var i = 0; i < state.items.length; i++) {
        if (!state.items[i].pending && !state.items[i].failed) return state.items[i].id;
      }
      return null;
    }

    function renderTitle() {
      var title = options.title || "Hỏi đáp";
      var count = state.room ? state.room.messageCount : 0;
      titleEl.textContent = options.showCount !== false && count ? title + " (" + count + ")" : title;
    }

    function setCount(count) {
      if (!state.room) return;
      state.room.messageCount = Math.max(0, count);
      renderTitle();
      if (options.onCount) options.onCount(state.room.messageCount);
    }

    // room, me, pinned từ GET messages
    function applyMeta(data) {
      var before = state.room && state.room.canSend + ":" + state.room.reason + ":" + state.room.allowQuestions;
      var wasAllowed = state.room ? state.room.allowQuestions : undefined;
      state.room = data.room;
      state.me = data.me;
      state.pinned = data.pinned || [];
      renderPinned();
      renderActions();
      renderComposer();
      renderTitle();
      if (options.onCount) options.onCount(state.room.messageCount);
      if (options.onRoom) options.onRoom(state.room);
      var after = state.room.canSend + ":" + state.room.reason + ":" + state.room.allowQuestions;
      if (before && before !== after) renderAll(); // menu "Trả lời" đổi theo quyền gửi
      // Chủ bài vừa bật / tắt hỏi đáp (hộp Sửa bài): chế độ giả báo các tab khác (Ably: server đã đẩy, echo không làm gì)
      if (state.room.isOwner && wasAllowed !== undefined && wasAllowed !== state.room.allowQuestions) {
        echo("room.updated", { allowQuestions: state.room.allowQuestions });
      }
    }

    function load() {
      showState("loading");
      return KTL.chat.messages(postId, { limit: PAGE_SIZE }).then(
        function (data) {
          if (state.destroyed) return;
          state.loaded = true;
          state.items = data.items.slice();
          state.hasMore = data.hasMore;
          indexItems();
          applyMeta(data);
          renderAll();
          scrollToBottom(true);
          markReadSoon();
          startLive();
        },
        function (error) {
          if (!state.destroyed) showState("error", error);
        }
      );
    }

    /* --- Vẽ tin --- */

    function daySep(date) {
      return el("span", "day-sep", dayLabel(date));
    }

    function deletedText(message) {
      return message.deletedBy === "owner" && !isMine(message) ? "Tin nhắn đã bị người đăng xóa" : "Tin nhắn đã bị xóa";
    }

    function quoteButton(replyTo) {
      var quote = button("qa-quote" + (replyTo.deleted ? " is-deleted" : ""), "", "reply", function () {
        revealMessage(replyTo.id);
      });
      quote.appendChild(el("span", null, replyTo.deleted
        ? "Trả lời tin nhắn đã bị xóa"
        : (replyTo.authorName || "Ẩn danh") + ": " + replyTo.excerpt));
      quote.title = "Xem tin được trả lời";
      return quote;
    }

    // Menu thả xuống mở ngay dưới tin (details); mở cái này thì đóng các cái khác
    function tool(iconName, label, panelClass, items) {
      var details = el("details", "qa-tool");
      var summary = el("summary");
      summary.appendChild(icon(iconName));
      summary.setAttribute("aria-label", label);
      summary.title = label;
      var panel = el("div", "qa-tool-panel " + (panelClass || ""));
      items.forEach(function (item) { panel.appendChild(item); });
      details.append(summary, panel);
      details.addEventListener("toggle", function () {
        if (!details.open) return;
        root.querySelectorAll("details.qa-tool[open]").forEach(function (other) {
          if (other !== details) other.open = false;
        });
      });
      return details;
    }

    function closeTools() {
      root.querySelectorAll("details.qa-tool[open]").forEach(function (details) { details.open = false; });
    }

    function renderMessage(message) {
      var mine = isMine(message);
      var classes = ["msg", "qa-msg"];
      if (mine) classes.push("me");
      if (message.deleted) classes.push("is-deleted");
      if (message.pending) classes.push("is-pending");
      if (message.failed) classes.push("is-failed");
      var node = el("div", classes.join(" "));
      node.dataset.id = message.id;

      var avatar = el("span", "avatar avatar-sm " + avatarColor(message.author.name));
      KTL.fillAvatar(avatar, message.author);

      var msgBody = el("div", "msg-body");
      if (!mine || message.author.isPostOwner) {
        var name = el("span", "msg-name", mine ? "Bạn" : message.author.name || "Ẩn danh");
        if (message.author.isPostOwner) {
          name.appendChild(el("span", "badge badge-primary", "Người đăng"));
        }
        msgBody.appendChild(name);
      }
      if (message.replyTo && !message.deleted) msgBody.appendChild(quoteButton(message.replyTo));

      var bubble = el("div", "msg-bubble");
      if (message.deleted) {
        bubble.textContent = deletedText(message);
      } else {
        bubble.appendChild(linkify(message.content));
      }
      msgBody.appendChild(bubble);

      var meta = el("div", "qa-meta");
      if (message.pending) {
        meta.appendChild(el("span", "msg-time", "Đang gửi..."));
      } else if (message.failed) {
        var failed = el("span", "qa-failed-actions", message.error || "Gửi không được.");
        failed.append(
          button("", "Gửi lại", null, function () { retrySend(message); }),
          button("", "Bỏ", null, function () { removeItem(message.id); })
        );
        meta.appendChild(failed);
      } else {
        var time = el("span", "msg-time", timeText(message.createdAt));
        time.dataset.at = message.createdAt;
        time.title = fullTime(message.createdAt);
        meta.appendChild(time);
      }
      if (message.pinned && !message.deleted) {
        var pinMark = el("span", "qa-pin-mark", "Đã ghim");
        pinMark.prepend(icon("pin"));
        meta.appendChild(pinMark);
      }

      if (!message.deleted && message.reactions && message.reactions.length) {
        var reactions = el("div", "qa-reactions");
        message.reactions.forEach(function (reaction) {
          var mineReaction = Boolean(state.me) && reaction.userKeys.indexOf(state.me.userKey) >= 0;
          var chip = button("qa-chip" + (mineReaction ? " mine" : ""), reaction.emoji + " " + reaction.count, null, function () {
            toggleReaction(message, reaction.emoji, !mineReaction);
          });
          chip.disabled = !canReact(message);
          chip.setAttribute("aria-pressed", mineReaction ? "true" : "false");
          chip.title = mineReaction ? "Bỏ cảm xúc của bạn" : "Thả " + reaction.emoji;
          reactions.appendChild(chip);
        });
        meta.appendChild(reactions);
      }

      if (canReact(message)) {
        meta.appendChild(tool("smile", "Thả cảm xúc", "qa-emoji-panel", KTL.chat.EMOJIS.map(function (emoji) {
          return button("", emoji, null, function () {
            closeTools();
            toggleReaction(message, emoji, true);
          });
        })));
      }

      var menu = messageMenu(message, mine);
      if (menu.length) meta.appendChild(tool("ellipsis", "Thao tác với tin", "", menu));

      msgBody.appendChild(meta);
      node.append(avatar, msgBody);
      return node;
    }

    function messageMenu(message, mine) {
      var items = [];
      if (!state.me || message.pending || message.failed) return items;
      if (!message.deleted && state.room && state.room.canSend) {
        items.push(button("", "Trả lời", "reply", function () { closeTools(); startReply(message); }));
      }
      if (!message.deleted && isOwner()) {
        items.push(button("", message.pinned ? "Bỏ ghim" : "Ghim", "pin", function () {
          closeTools();
          pinMessage(message, !message.pinned);
        }));
      }
      if (!message.deleted && (mine || isOwner())) {
        items.push(button("is-danger", "Xóa", "trash-2", function () { closeTools(); deleteMessage(message); }));
      }
      if (isOwner() && !mine) {
        var blocked = Boolean(state.blockedKeys[message.author.userKey]);
        items.push(button("is-danger", blocked ? "Bỏ chặn người này" : "Chặn người này", "ban", function () {
          closeTools();
          blockAuthor(message, !blocked);
        }));
      }
      return items;
    }

    function renderAll() {
      var fragment = document.createDocumentFragment();
      if (state.hasMore) fragment.appendChild(olderBtn);
      if (!state.items.length) {
        list.replaceChildren(fragment);
        showState("empty");
        if (state.hasMore) list.prepend(olderBtn);
        return;
      }
      var previous = null;
      state.items.forEach(function (message) {
        if (!previous || !sameDay(previous.createdAt, message.createdAt)) fragment.appendChild(daySep(message.createdAt));
        fragment.appendChild(renderMessage(message));
        previous = message;
      });
      list.replaceChildren(fragment);
    }

    function nodeOf(id) {
      return list.querySelector('[data-id="' + CSS.escape(id) + '"]');
    }

    function nearBottom() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_BOTTOM_PX;
    }

    function scrollToBottom(force) {
      if (force || nearBottom()) list.scrollTop = list.scrollHeight;
      newBtn.hidden = true;
    }

    // Thêm tin vào cuối danh sách
    function addItem(message) {
      var wasNearBottom = nearBottom();
      var previous = state.items[state.items.length - 1];
      state.items.push(message);
      state.byId[message.id] = message;
      if (state.items.length === 1) {
        renderAll();
      } else {
        if (!previous || !sameDay(previous.createdAt, message.createdAt)) list.appendChild(daySep(message.createdAt));
        list.appendChild(renderMessage(message));
      }
      if (wasNearBottom || isMine(message)) {
        scrollToBottom(true);
      } else {
        newBtn.hidden = false;
      }
    }

    function replaceItem(id, message) {
      var index = state.items.findIndex(function (item) { return item.id === id; });
      if (index < 0) return;
      state.items[index] = message;
      delete state.byId[id];
      state.byId[message.id] = message;
      var node = nodeOf(id);
      if (node) node.replaceWith(renderMessage(message));
    }

    function updateItem(id, changes) {
      var message = state.byId[id];
      if (!message) return;
      replaceItem(id, Object.assign({}, message, changes));
    }

    function removeItem(id) {
      var index = state.items.findIndex(function (item) { return item.id === id; });
      if (index < 0) return;
      state.items.splice(index, 1);
      delete state.byId[id];
      renderAll();
    }

    /* --- Tin ghim, người đang xem, nút theo dõi, ô soạn --- */

    function renderPinned() {
      pinnedEl.replaceChildren();
      pinnedEl.hidden = !state.pinned.length;
      state.pinned.forEach(function (message) {
        var item = button("qa-pinned-item", "", "pin", function () { revealMessage(message.id); });
        item.appendChild(el("span", null, (message.author.name || "Ẩn danh") + ": " + excerptOf(message.content)));
        item.title = "Xem tin đã ghim";
        pinnedEl.appendChild(item);
      });
    }

    function renderPresence() {
      if (!state.realtime || !state.realtimeUp || !state.presence.length) {
        presenceEl.hidden = true;
        if (options.onPresence) options.onPresence([]);
        return;
      }
      var myKey = state.me && state.me.userKey;
      var typing = state.presence.filter(function (member) { return member.typing && member.userKey !== myKey; });
      presenceEl.replaceChildren(el("span", "live-dot"), document.createTextNode(state.presence.length + " người đang xem"));
      if (typing.length) {
        var names = typing.length === 1
          ? typing[0].name + " đang soạn tin..."
          : typing.length === 2
            ? typing[0].name + " và " + typing[1].name + " đang soạn tin..."
            : typing.length + " người đang soạn tin...";
        presenceEl.append(document.createTextNode(" · "), el("span", "qa-typing", names));
      }
      presenceEl.hidden = false;
      if (options.onPresence) options.onPresence(state.presence.slice());
    }

    function setButton(node, text, iconName, on) {
      node.replaceChildren(icon(iconName), document.createTextNode(text));
      node.classList.toggle("is-on", Boolean(on));
      node.setAttribute("aria-pressed", on ? "true" : "false");
    }

    function renderActions() {
      if (!state.me) {
        headActions.hidden = true;
        return;
      }
      headActions.hidden = false;
      setButton(followBtn, state.me.following ? "Đang theo dõi" : "Theo dõi", state.me.following ? "check" : "bell", state.me.following);
      followBtn.title = state.me.following ? "Bấm để bỏ theo dõi (không hiện trong hộp tin nữa)" : "Theo dõi để thấy câu hỏi mới trong hộp tin";
      muteBtn.hidden = !state.me.following;
      setButton(muteBtn, state.me.muted ? "Bật thông báo" : "Tắt thông báo", state.me.muted ? "bell" : "bell-off", state.me.muted);
    }

    function renderComposer() {
      var room = state.room;
      noteEl.hidden = true;
      if (!room) return;
      if (room.canSend) {
        form.hidden = false;
        locked.hidden = true;
        if (room.isOwner && !room.allowQuestions) {
          noteEl.textContent = "Bạn đã tắt hỏi đáp cho bài này: người khác không gửi được, chỉ bạn còn gửi được.";
          noteEl.hidden = false;
        }
        return;
      }
      form.hidden = true;
      clearReply();
      locked.replaceChildren();
      if (room.reason === "login") {
        locked.append(el("span", null, "Đăng nhập để đặt câu hỏi và trả lời."),
          button("btn btn-primary btn-sm", "Đăng nhập để hỏi", "key-round", function () { KTL.requireLogin(); }));
      } else {
        locked.append(icon("lock"), el("span", null, LOCKED_TEXT[room.reason] || "Bạn chưa gửi được tin trong phần hỏi đáp này."));
      }
      locked.hidden = false;
    }

    function flash(text, isInfo, actionText, action) {
      clearTimeout(timers.flash);
      flashEl.replaceChildren(document.createTextNode(text));
      flashEl.classList.toggle("is-info", Boolean(isInfo));
      if (actionText) {
        flashEl.appendChild(button("", actionText, null, function () {
          flashEl.hidden = true;
          action();
        }));
      }
      flashEl.hidden = false;
      timers.flash = setTimeout(function () { flashEl.hidden = true; }, FLASH_MS);
    }

    function flashError(error) {
      flash(errorMessage(error));
    }

    /* --- Trả lời --- */

    function startReply(message) {
      state.replyTo = message;
      replyText.replaceChildren(document.createTextNode("Đang trả lời "), el("b", null, message.author.name || "Ẩn danh"),
        document.createTextNode(": " + excerptOf(message.content)));
      replyBar.hidden = false;
      textarea.focus();
    }

    function clearReply() {
      state.replyTo = null;
      replyBar.hidden = true;
    }

    /* --- Gửi tin --- */

    function autosize() {
      textarea.style.height = "auto";
      var next = Math.min(textarea.scrollHeight, 140);
      textarea.style.height = next + "px";
      textarea.style.overflowY = textarea.scrollHeight > 140 ? "auto" : "hidden";
    }

    function updateCount() {
      var length = textarea.value.length;
      countEl.hidden = length < COUNT_FROM;
      countEl.textContent = length + "/" + MAX_LENGTH;
      countEl.classList.toggle("is-over", length >= MAX_LENGTH);
    }

    function setTyping(value) {
      if (state.realtime) state.realtime.setTyping(Boolean(value));
    }

    function echo(name, data) {
      if (state.realtime && state.realtime.echo) state.realtime.echo(name, data);
    }

    function send() {
      var text = textarea.value.replace(/\r\n?/g, "\n").trim();
      if (!text || text.length > MAX_LENGTH || !state.room || !state.room.canSend || !state.me) return;
      var replyTo = state.replyTo;
      var temp = {
        id: "tmp-" + (++tempSeq),
        content: text,
        author: {
          name: (user && user.name) || "",
          picture: (user && user.picture) || "",
          userKey: state.me.userKey,
          isPostOwner: isOwner(),
        },
        replyTo: replyTo
          ? { id: replyTo.id, authorName: replyTo.author.name, excerpt: excerptOf(replyTo.content), deleted: false }
          : null,
        replyToId: replyTo ? replyTo.id : null,
        reactions: [],
        pinned: false,
        deleted: false,
        deletedBy: null,
        createdAt: new Date().toISOString(),
        pending: true,
      };
      textarea.value = "";
      autosize();
      updateCount();
      clearReply();
      setTyping(false);
      if (!lastRealId() && !state.items.some(function (item) { return item.pending || item.failed; })) {
        list.replaceChildren(); // bỏ "Chưa có câu hỏi nào"
      }
      addItem(temp);
      postTemp(temp);
    }

    function postTemp(temp) {
      KTL.chat.send(postId, temp.content, temp.replyToId).then(
        function (message) {
          settleTemp(temp.id, message);
          echo("message.created", message);
          if (state.me && !state.me.following) {
            state.me.following = true;
            renderActions();
            if (options.onFollow) options.onFollow(true);
          }
        },
        function (error) {
          updateItem(temp.id, { pending: false, failed: true, error: errorMessage(error) });
          // Bị chặn / bị tắt hỏi đáp trong lúc đang mở: lấy lại quyền để đổi ô soạn
          if (error && error.status === 403) catchUp();
        }
      );
    }

    // Tin vừa gửi có kết quả: thay tin tạm bằng tin thật (sự kiện realtime có thể tới trước kết quả)
    function settleTemp(tempId, message) {
      if (state.byId[message.id]) {
        if (state.byId[tempId]) removeItem(tempId);
        return;
      }
      if (!state.byId[tempId]) {
        addItem(message);
      } else {
        replaceItem(tempId, message);
      }
      setCount(state.room.messageCount + 1);
      if (options.onLastMessage) options.onLastMessage(message);
    }

    function retrySend(message) {
      updateItem(message.id, { pending: true, failed: false, error: null });
      postTemp(state.byId[message.id]);
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      send();
    });
    textarea.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        send();
      }
    });
    textarea.addEventListener("input", function () {
      autosize();
      updateCount();
      setTyping(textarea.value.trim());
    });

    /* --- Thao tác với tin --- */

    function toggleReaction(message, emoji, on) {
      KTL.chat.react(message.id, emoji, on).then(function (data) {
        updateItem(data.id, { reactions: data.reactions });
        echo("message.reactions", data);
      }, flashError);
    }

    function applyDeleted(id, deletedBy) {
      var message = state.byId[id];
      var wasDeleted = message && message.deleted;
      if (message) {
        updateItem(id, { deleted: true, deletedBy: deletedBy, content: "", replyTo: null, reactions: [], pinned: false });
      }
      // Tin trả lời tin này: bỏ đoạn trích
      state.items.forEach(function (item) {
        if (item.replyTo && item.replyTo.id === id && !item.replyTo.deleted) {
          updateItem(item.id, { replyTo: Object.assign({}, item.replyTo, { excerpt: "", deleted: true }) });
        }
      });
      if (state.pinned.some(function (item) { return item.id === id; })) {
        state.pinned = state.pinned.filter(function (item) { return item.id !== id; });
        renderPinned();
      }
      if (state.replyTo && state.replyTo.id === id) clearReply();
      if (message && !wasDeleted) setCount(state.room.messageCount - 1);
    }

    function deleteMessage(message) {
      if (!window.confirm("Xóa tin nhắn này? Mọi người sẽ thấy \"Tin nhắn đã bị xóa\".")) return;
      KTL.chat.remove(message.id).then(function (deleted) {
        applyDeleted(deleted.id, deleted.deletedBy);
        echo("message.deleted", { id: deleted.id, deletedBy: deleted.deletedBy });
      }, flashError);
    }

    function pinMessage(message, pinned) {
      KTL.chat.pin(message.id, pinned).then(function (updated) {
        updateItem(updated.id, { pinned: updated.pinned });
        refreshPinned();
        echo("message.pinned", { id: updated.id, pinned: updated.pinned });
      }, flashError);
    }

    function blockAuthor(message, blocked) {
      var name = message.author.name || "người này";
      if (blocked && !window.confirm("Chặn " + name + " gửi tin và thả cảm xúc trong phần hỏi đáp của bài này?")) return;
      KTL.chat.blockAuthor(message.id, blocked).then(function (data) {
        state.blockedKeys[data.userKey] = data.blocked;
        renderAll();
        if (data.blocked) {
          flash("Đã chặn " + name + ".", true, "Hoàn tác", function () { blockAuthor(message, false); });
        } else {
          flash("Đã bỏ chặn " + name + ".", true);
        }
      }, flashError);
    }

    // Tin ghim mới nhất từ server (tin ghim có thể chưa nằm trong các tin đã tải)
    function refreshPinned() {
      return KTL.chat.messages(postId, { limit: 1 }).then(function (data) {
        if (state.destroyed) return;
        state.pinned = data.pinned || [];
        renderPinned();
      }, noop);
    }

    function toggleFollow() {
      if (!state.me) return;
      var following = !state.me.following;
      KTL.chat.membership(postId, { following: following }).then(function (data) {
        state.me.following = data.following;
        state.me.muted = data.muted;
        renderActions();
        KTL.chat.refreshBadge();
        if (options.onFollow) options.onFollow(data.following);
      }, flashError);
    }

    function toggleMute() {
      if (!state.me) return;
      KTL.chat.membership(postId, { muted: !state.me.muted }).then(function (data) {
        state.me.following = data.following;
        state.me.muted = data.muted;
        renderActions();
        KTL.chat.refreshBadge();
        if (options.onMute) options.onMute(data.muted);
      }, flashError);
    }

    /* --- Tin cũ hơn, nhảy tới tin --- */

    function loadOlder() {
      var firstId = firstRealId();
      if (state.loadingOlder || !state.hasMore || !firstId) return Promise.resolve();
      state.loadingOlder = true;
      olderBtn.disabled = true;
      return KTL.chat.messages(postId, { before: firstId, limit: PAGE_SIZE }).then(
        function (data) {
          state.loadingOlder = false;
          olderBtn.disabled = false;
          if (state.destroyed) return;
          var older = data.items.filter(function (message) { return !state.byId[message.id]; });
          var oldHeight = list.scrollHeight;
          var oldTop = list.scrollTop;
          state.items = older.concat(state.items);
          state.hasMore = data.hasMore;
          indexItems();
          renderAll();
          list.scrollTop = list.scrollHeight - oldHeight + oldTop; // giữ nguyên chỗ đang đọc
        },
        function (error) {
          state.loadingOlder = false;
          olderBtn.disabled = false;
          flashError(error);
        }
      );
    }

    function revealMessage(id, pages) {
      var node = nodeOf(id);
      if (node) {
        node.scrollIntoView({ block: "center", behavior: "smooth" });
        node.classList.remove("is-flash");
        void node.offsetWidth; // chạy lại hiệu ứng
        node.classList.add("is-flash");
        return;
      }
      pages = pages || 0;
      if (!state.hasMore || pages >= MAX_REVEAL_PAGES) {
        flash("Không tìm thấy tin này (có thể đã bị xóa).", true);
        return;
      }
      loadOlder().then(function () { revealMessage(id, pages + 1); });
    }

    list.addEventListener("scroll", function () {
      if (list.scrollTop < NEAR_TOP_PX && state.hasMore && state.loaded) loadOlder();
      if (nearBottom()) newBtn.hidden = true;
    });

    /* --- Đánh dấu đã đọc --- */

    function isActive() {
      return document.visibilityState === "visible" && state.visible && !state.destroyed;
    }

    function markReadSoon() {
      if (!state.me || !isActive()) return;
      clearTimeout(timers.read);
      timers.read = setTimeout(function () {
        KTL.chat.read(postId).then(function () {
          KTL.chat.refreshBadge();
          if (options.onRead) options.onRead();
        }, noop);
      }, READ_DELAY_MS);
    }

    /* --- Sự kiện realtime --- */

    function onEvent(name, data) {
      if (state.destroyed || !data) return;
      if (name === "message.created") {
        if (state.byId[data.id]) return;
        if (isMine(data)) {
          // Tin mình vừa gửi: sự kiện tới trước kết quả POST
          var temp = state.items.filter(function (item) { return item.pending && item.content === data.content; })[0];
          if (temp) return settleTemp(temp.id, data);
        }
        if (!lastRealId() && !state.items.length) list.replaceChildren();
        addItem(data);
        setCount(state.room.messageCount + 1);
        if (options.onLastMessage) options.onLastMessage(data);
        if (!isMine(data)) markReadSoon();
      } else if (name === "message.deleted") {
        applyDeleted(data.id, data.deletedBy);
      } else if (name === "message.reactions") {
        updateItem(data.id, { reactions: data.reactions || [] });
      } else if (name === "message.pinned") {
        updateItem(data.id, { pinned: Boolean(data.pinned) });
        refreshPinned();
      } else if (name === "room.updated") {
        catchUp(); // quyền gửi (canSend, reason) tính ở server
      }
    }

    /* --- Lấy bù / hỏi lại server --- */

    function sameMessage(a, b) {
      return a.deleted === b.deleted && a.pinned === b.pinned && a.content === b.content &&
        JSON.stringify(a.reactions) === JSON.stringify(b.reactions) && JSON.stringify(a.replyTo) === JSON.stringify(b.replyTo);
    }

    // Tin mới hơn tin cuối đã có (trang này nối trang kia tới hết)
    function fetchAfter(afterId) {
      return KTL.chat.messages(postId, { after: afterId, limit: 50 }).then(function (data) {
        data.items.forEach(addFromServer);
        if (data.hasMore && data.items.length) return fetchAfter(data.items[data.items.length - 1].id);
        return null;
      });
    }

    function addFromServer(message) {
      if (state.byId[message.id]) return;
      if (isMine(message)) {
        var temp = state.items.filter(function (item) { return item.pending && item.content === message.content; })[0];
        if (temp) return settleTemp(temp.id, message);
      }
      addItem(message);
      if (options.onLastMessage) options.onLastMessage(message);
      if (!isMine(message)) markReadSoon();
    }

    // 30 tin mới nhất: cập nhật tin đã có (cảm xúc, xóa, ghim), thêm tin mới, quyền gửi, tin ghim.
    // Hở khoảng (quá 30 tin mới) thì lấy nối bằng after.
    function catchUp() {
      if (!state.loaded || state.catching || state.destroyed) return Promise.resolve();
      state.catching = true;
      var lastId = lastRealId();
      return KTL.chat.messages(postId, { limit: PAGE_SIZE })
        .then(function (data) {
          if (state.destroyed) return null;
          applyMeta(data);
          var known = data.items.filter(function (message) { return state.byId[message.id]; });
          var fresh = data.items.filter(function (message) { return !state.byId[message.id]; });
          known.forEach(function (message) {
            if (!sameMessage(state.byId[message.id], message)) replaceItem(message.id, message);
          });
          if (fresh.length && !known.length && lastId) return fetchAfter(lastId);
          if (fresh.length && !state.items.length) list.replaceChildren();
          fresh.forEach(addFromServer);
          return null;
        })
        .then(
          function () { state.catching = false; },
          function () { state.catching = false; }
        );
    }

    function pollEvery() {
      return state.me ? POLL_USER_MS : POLL_GUEST_MS;
    }

    // Hỏi lại server khi không có realtime (khách, server chưa bật Ably, mất kết nối)
    function schedulePoll() {
      clearTimeout(timers.poll);
      if (state.destroyed) return;
      if (state.realtime && state.realtimeUp) return;
      timers.poll = setTimeout(function () {
        if (isActive()) catchUp();
        schedulePoll();
      }, pollEvery());
    }

    var realtimeHandlers = {
      onEvent: onEvent,
      onPresence: function (members) {
        state.presence = members || [];
        renderPresence();
      },
      onStatus: function (status) {
        state.realtimeUp = status === "up";
        renderPresence();
        schedulePoll();
      },
      onReconnect: function () {
        catchUp();
      },
    };

    function ensureRealtime() {
      if (!state.me || state.realtime || state.joining || state.realtimeOff || !isActive()) return;
      state.joining = true;
      KTL.loadRealtime()
        .then(function (realtime) {
          return realtime.join(postId, realtimeHandlers, { userKey: state.me.userKey });
        })
        .then(
          function (handle) {
            state.joining = false;
            if (state.destroyed) {
              if (handle) handle.leave();
              return;
            }
            if (!handle) {
              state.realtimeOff = true; // server không bật realtime: hỏi lại server
            } else {
              state.realtime = handle;
              state.realtimeUp = true;
              if (state.joinedOnce) catchUp(); // vào lại sau khi tab ẩn lâu: lấy bù
              state.joinedOnce = true;
            }
            renderPresence();
            schedulePoll();
          },
          function () {
            state.joining = false;
            schedulePoll();
          }
        );
    }

    function leaveRealtime() {
      if (state.realtime) state.realtime.leave();
      state.realtime = null;
      state.realtimeUp = false;
      state.presence = [];
      renderPresence();
    }

    function startLive() {
      ensureRealtime();
      schedulePoll();
      clearInterval(timers.time);
      timers.time = setInterval(function () {
        list.querySelectorAll(".msg-time[data-at]").forEach(function (time) {
          time.textContent = timeText(time.dataset.at);
        });
      }, TIME_REFRESH_MS);
    }

    // Tab ẩn quá 2 phút thì ngắt realtime; mở lại thì vào lại và lấy bù
    function onVisibility() {
      if (state.destroyed) return;
      if (document.visibilityState === "hidden") {
        setTyping(false);
        clearTimeout(timers.leave);
        timers.leave = setTimeout(leaveRealtime, HIDDEN_LEAVE_MS);
        return;
      }
      clearTimeout(timers.leave);
      if (!state.loaded) return;
      if (state.realtime) {
        markReadSoon();
      } else {
        catchUp();
        ensureRealtime();
      }
    }
    document.addEventListener("visibilitychange", onVisibility);

    // Chỉ kết nối realtime khi khối đang hiện trên màn hình
    var observer = null;
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(function (entries) {
        state.visible = entries.some(function (entry) { return entry.isIntersecting; });
        if (state.visible && state.loaded) {
          ensureRealtime();
          markReadSoon();
        }
      });
      observer.observe(root);
    } else {
      state.visible = true;
    }

    load();

    return {
      refresh: function () {
        return catchUp();
      },
      setMembership: function (data) {
        if (!state.me || !data) return;
        if (typeof data.following === "boolean") state.me.following = data.following;
        if (typeof data.muted === "boolean") state.me.muted = data.muted;
        renderActions();
      },
      destroy: function () {
        state.destroyed = true;
        Object.keys(timers).forEach(function (name) {
          clearTimeout(timers[name]);
          clearInterval(timers[name]);
        });
        if (observer) observer.disconnect();
        document.removeEventListener("visibilitychange", onVisibility);
        setTyping(false);
        leaveRealtime();
      },
    };
  }

  window.KTL.qa = {
    mount: mount,
  };
})();
