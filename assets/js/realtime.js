/*
 * Realtime cho hỏi đáp theo bài đăng (social-media/docs/PLAN-hoi-dap-theo-bai.md mục 3.4, 3.5).
 * Nạp bằng KTL.loadRealtime(); SDK Ably (assets/js/vendor/ably.min.js) chỉ tải khi thật sự kết nối.
 *
 * KTL.realtime.join(postId, handlers, options) → Promise<handle | null>
 *   handlers: onEvent(name, data)   message.created | message.deleted | message.reactions | message.pinned | room.updated
 *             onPresence(members)   [{ userKey, name, picture, typing }] (gồm cả mình)
 *             onStatus(status)      "up" (đang nhận tin ngay) | "down" (mất kết nối, trang tự hỏi lại server)
 *             onReconnect()         vừa kết nối lại sau khi mất: trang lấy bù tin (after)
 *   options:  { userKey }           mã ẩn danh của mình (từ me.userKey), dùng ở chế độ giả
 *   handle:   leave(), setTyping(bool), echo(name, data), mode ("ably" | "fake")
 * Trả null khi không có realtime (khách, server chưa cấu hình Ably, không tải được SDK): trang tự hỏi lại server.
 *
 * Chế độ giả, để thử trên máy không tới được Ably: localStorage["ktl.realtime"] = "fake".
 * Các tab cùng máy báo nhau qua BroadcastChannel; tab vừa làm (gửi, xóa, thả cảm xúc...) gọi handle.echo()
 * để các tab khác nhận như sự kiện từ server.
 */
(function () {
  "use strict";

  var FAKE_KEY = "ktl.realtime";
  var ABLY_SRC = "assets/js/vendor/ably.min.js";
  var EVENTS = ["message.created", "message.deleted", "message.reactions", "message.pinned", "room.updated"];
  // "Đang soạn tin": bật khi bắt đầu gõ (tối đa 1 lần / 3 giây), tự tắt sau 5 giây không gõ
  var TYPING_EVERY_MS = 3000;
  var TYPING_IDLE_MS = 5000;
  // Chế độ giả: mỗi tab báo "còn đây" mỗi 4 giây, quá 12 giây không báo thì coi như đã rời
  var FAKE_HEARTBEAT_MS = 4000;
  var FAKE_EXPIRE_MS = 12000;

  function isFake() {
    return localStorage.getItem(FAKE_KEY) === "fake";
  }

  function noop() {}

  function call(handlers, name) {
    var fn = handlers && handlers[name];
    if (typeof fn !== "function") return;
    try {
      fn.apply(null, Array.prototype.slice.call(arguments, 2));
    } catch (error) {
      console.error("KTL.realtime handler " + name + ":", error);
    }
  }

  // Bật / tắt "đang soạn tin" có giới hạn tần suất; update(bool) gửi thật
  function typingController(update) {
    var typing = false;
    var lastOnAt = 0;
    var idleTimer = null;
    var pendingTimer = null;

    function turnOn() {
      pendingTimer = null;
      typing = true;
      lastOnAt = Date.now();
      update(true);
    }

    function set(value) {
      clearTimeout(idleTimer);
      if (value) {
        idleTimer = setTimeout(function () { set(false); }, TYPING_IDLE_MS);
        if (typing || pendingTimer) return;
        var wait = TYPING_EVERY_MS - (Date.now() - lastOnAt);
        if (wait > 0) {
          pendingTimer = setTimeout(turnOn, wait);
        } else {
          turnOn();
        }
        return;
      }
      clearTimeout(pendingTimer);
      pendingTimer = null;
      if (typing) {
        typing = false;
        update(false);
      }
    }

    function stop() {
      clearTimeout(idleTimer);
      clearTimeout(pendingTimer);
    }

    return { set: set, stop: stop };
  }

  // Gộp theo userKey: 1 người mở 2 tab vẫn là 1 người; đang soạn ở tab nào cũng tính
  function uniqueMembers(list) {
    var byKey = {};
    var result = [];
    list.forEach(function (member) {
      if (!member || !member.userKey) return;
      var existing = byKey[member.userKey];
      if (existing) {
        existing.typing = existing.typing || Boolean(member.typing);
        return;
      }
      byKey[member.userKey] = {
        userKey: member.userKey,
        name: member.name || "",
        picture: member.picture || "",
        typing: Boolean(member.typing),
      };
      result.push(byKey[member.userKey]);
    });
    return result;
  }

  function profile() {
    var user = KTL.getUser() || {};
    return { name: user.name || "", picture: user.picture || "" };
  }

  /* ---------- Ably ---------- */

  var ablyPromise = null;
  function loadAbly() {
    if (window.Ably) return Promise.resolve(window.Ably);
    if (!ablyPromise) {
      ablyPromise = KTL.loadScript(ABLY_SRC).then(
        function () { return window.Ably; },
        function (error) {
          ablyPromise = null;
          throw error;
        }
      );
    }
    return ablyPromise;
  }

  // first: kết quả POST /chat/realtime-token lúc vào (dùng luôn cho lần xin token đầu tiên)
  function joinAbly(postId, handlers, first, Ably) {
    var pendingToken = first.tokenRequest;
    var me = profile();
    var left = false;
    var attachedOnce = false;
    var down = false;

    var client = new Ably.Realtime({
      authCallback: function (_params, callback) {
        if (pendingToken) {
          var token = pendingToken;
          pendingToken = null;
          return callback(null, token);
        }
        KTL.chat.realtimeToken(postId).then(
          function (data) {
            if (data && data.enabled) return callback(null, data.tokenRequest);
            callback("Realtime is disabled", null);
          },
          function (error) {
            callback((error && error.message) || "Cannot get realtime token", null);
          }
        );
      },
      closeOnUnload: true,
    });
    var channel = client.channels.get(first.channel);

    function setDown(value) {
      if (down === value) return;
      down = value;
      call(handlers, "onStatus", value ? "down" : "up");
    }

    // Mất kết nối lâu (suspended / failed / disconnected) → trang tự hỏi lại server; có lại → lấy bù
    client.connection.on(function (change) {
      if (left) return;
      var state = change.current;
      if (state === "connected") {
        setDown(false);
      } else if (state === "disconnected" || state === "suspended" || state === "failed") {
        setDown(true);
      }
    });

    channel.on("attached", function (change) {
      if (left) return;
      if (attachedOnce && !change.resumed) call(handlers, "onReconnect");
      attachedOnce = true;
    });

    channel.subscribe(function (message) {
      if (left || EVENTS.indexOf(message.name) < 0) return;
      call(handlers, "onEvent", message.name, message.data);
    });

    function refreshPresence() {
      if (left) return;
      channel.presence.get().then(
        function (members) {
          if (left) return;
          call(handlers, "onPresence", uniqueMembers(members.map(function (member) {
            var data = member.data || {};
            return { userKey: member.clientId, name: data.name, picture: data.picture, typing: data.typing };
          })));
        },
        noop
      );
    }
    channel.presence.subscribe(refreshPresence);
    channel.presence.enter({ name: me.name, picture: me.picture, typing: false }).then(refreshPresence, noop);

    var typing = typingController(function (value) {
      if (left) return;
      channel.presence.update({ name: me.name, picture: me.picture, typing: value }).catch(noop);
    });

    return {
      mode: "ably",
      setTyping: typing.set,
      echo: noop, // server đã đẩy sự kiện
      leave: function () {
        if (left) return;
        left = true;
        typing.stop();
        // Rời presence rồi đóng kết nối (không chờ: trang có thể đang đóng)
        try {
          channel.presence.leave().catch(noop);
          channel.unsubscribe();
          client.close();
        } catch (error) {
          /* đã đóng */
        }
      },
    };
  }

  /* ---------- Chế độ giả (BroadcastChannel) ---------- */

  function joinFake(postId, handlers, options) {
    var me = profile();
    var mine = {
      userKey: (options && options.userKey) || "fake-" + (KTL.getUser() || {}).email,
      name: me.name,
      picture: me.picture,
      typing: false,
    };
    var tabId = Math.random().toString(36).slice(2);
    var bus = new BroadcastChannel("ktl-qa-" + KTL.APP_NAME + "-" + postId);
    var others = {}; // tabId → { member, at }
    var left = false;

    function send(type, payload) {
      if (!left) bus.postMessage({ type: type, tabId: tabId, payload: payload });
    }

    function emitPresence() {
      var now = Date.now();
      var list = [mine];
      Object.keys(others).forEach(function (id) {
        if (now - others[id].at > FAKE_EXPIRE_MS) {
          delete others[id];
        } else {
          list.push(others[id].member);
        }
      });
      call(handlers, "onPresence", uniqueMembers(list));
    }

    bus.onmessage = function (event) {
      var message = event.data || {};
      if (left || message.tabId === tabId) return;
      if (message.type === "event" && message.payload && EVENTS.indexOf(message.payload.name) >= 0) {
        call(handlers, "onEvent", message.payload.name, message.payload.data);
      } else if (message.type === "presence") {
        others[message.tabId] = { member: message.payload, at: Date.now() };
        emitPresence();
      } else if (message.type === "hello") {
        send("presence", mine);
      } else if (message.type === "leave") {
        delete others[message.tabId];
        emitPresence();
      }
    };

    var heartbeat = setInterval(function () {
      send("presence", mine);
      emitPresence();
    }, FAKE_HEARTBEAT_MS);

    var typing = typingController(function (value) {
      mine.typing = value;
      send("presence", mine);
      emitPresence();
    });

    send("hello");
    send("presence", mine);
    setTimeout(function () { call(handlers, "onStatus", "up"); emitPresence(); }, 0);

    return {
      mode: "fake",
      setTyping: typing.set,
      echo: function (name, data) {
        send("event", { name: name, data: data });
      },
      leave: function () {
        if (left) return;
        send("leave");
        left = true;
        typing.stop();
        clearInterval(heartbeat);
        bus.close();
      },
    };
  }

  /* ---------- Vào kênh của 1 bài ---------- */

  function join(postId, handlers, options) {
    if (!KTL.getUser()) return Promise.resolve(null);
    if (isFake()) {
      return Promise.resolve(typeof BroadcastChannel === "function" ? joinFake(postId, handlers, options) : null);
    }
    return KTL.chat
      .realtimeToken(postId)
      .then(function (data) {
        if (!data || !data.enabled) return null;
        return loadAbly().then(function (Ably) {
          return joinAbly(postId, handlers, data, Ably);
        });
      })
      .catch(function (error) {
        console.warn("KTL.realtime: không kết nối được, trang sẽ hỏi lại server.", error && error.message);
        return null;
      });
  }

  window.KTL.realtime = {
    join: join,
    isFake: isFake,
  };
})();
