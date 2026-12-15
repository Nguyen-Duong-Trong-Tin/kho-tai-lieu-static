/*
 * Trang Trợ lý AI: trò chuyện thật với AI qua API public của backend (POST /ai/chat).
 * Lịch sử trò chuyện lưu trong sessionStorage của tab và gửi kèm mỗi câu hỏi.
 */
(function () {
  "use strict";

  var HISTORY_KEY = "ktl.aiHistory";
  var MAX_HISTORY_SENT = 20;

  var BASE_PROMPT =
    "Bạn là Trợ lý AI của Kho Tài Liệu, website giúp học sinh Việt Nam ôn thi THPT Quốc gia. " +
    "Trả lời bằng tiếng Việt, thân thiện, ngắn gọn, đúng kiến thức chương trình THPT. " +
    "Đi thẳng vào nội dung, không chào hỏi hay chúc ở đầu và cuối mỗi câu trả lời. " +
    "Viết công thức bằng ký tự thường (ví dụ T = 2π√(m/k), dùng dấu × cho phép nhân), không dùng LaTeX. " +
    "Định dạng bằng Markdown đơn giản: **in đậm**, danh sách đánh số hoặc gạch đầu dòng.";

  var MODE_PROMPTS = {
    explain: "Chế độ Giải thích khái niệm: giải thích từng bước, dễ hiểu, kèm một ví dụ minh họa.",
    solve: "Chế độ Giải bài tập: tóm tắt đề, nêu công thức cần dùng, giải từng bước rồi kết luận đáp án.",
    summarize: "Chế độ Tóm tắt tài liệu: tóm tắt nội dung người dùng gửi thành các ý chính ngắn gọn.",
    quiz: "Chế độ Tạo đề trắc nghiệm: tạo câu hỏi có 4 đáp án A, B, C, D; cuối cùng ghi đáp án đúng kèm giải thích ngắn cho từng câu.",
  };

  var SUGGESTIONS = [
    "Vì sao chu kì con lắc lò xo không phụ thuộc vào biên độ?",
    "Tạo 3 câu trắc nghiệm về este",
    "Lập dàn ý nghị luận xã hội về lòng biết ơn",
  ];

  var thread = document.querySelector(".ai-thread");
  var form = document.querySelector(".ai-composer");
  var input = form.querySelector("textarea");
  var sendBtn = form.querySelector('button[type="submit"]');

  var user = KTL.getUser();
  var history = loadHistory();
  var busy = false;

  /* ---------- Lịch sử ---------- */

  function loadHistory() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory() {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-40)));
  }

  function systemPrompt() {
    var checked = document.querySelector('input[name="ai-mode"]:checked');
    var mode = checked ? checked.value : "explain";
    var prompt = BASE_PROMPT + " " + (MODE_PROMPTS[mode] || "");
    if (user) prompt += " Người đang hỏi tên là " + user.name + ".";
    return prompt;
  }

  /* ---------- Markdown -> HTML (luôn escape trước nên không chèn được HTML lạ) ---------- */

  function escapeHtml(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var SYMBOLS = {
    pi: "π", omega: "ω", Omega: "Ω", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ",
    lambda: "λ", varphi: "φ", phi: "φ", theta: "θ", mu: "μ", rho: "ρ", sigma: "σ",
    cdot: "·", times: "×", approx: "≈", le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠",
    pm: "±", infty: "∞", rightarrow: "→", Rightarrow: "⇒", to: "→", circ: "°", degree: "°",
  };
  var SUPERSCRIPT = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "-": "⁻" };

  function wrap(part) {
    return /^[\w.,√]+$/.test(part) ? part : "(" + part + ")";
  }

  // Phòng khi AI vẫn trả LaTeX ($...$): đổi các lệnh hay gặp sang ký tự thường.
  function cleanMath(text) {
    var out = text.replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, "$1").replace(/\\left|\\right|\\,|\\;|\\!/g, "");
    for (var i = 0; i < 3; i++) {
      out = out
        .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, function (_, a, b) { return wrap(a) + "/" + wrap(b); })
        .replace(/\\sqrt\{([^{}]*)\}/g, function (_, a) { return "√" + wrap(a); });
    }
    out = out
      .replace(/\^\{?(-?\d+)\}?/g, function (_, n) {
        return n.split("").map(function (c) { return SUPERSCRIPT[c]; }).join("");
      })
      .replace(/\\([a-zA-Z]+)/g, function (match, name) { return SYMBOLS[name] || name; });
    return out.replace(/[{}]/g, "");
  }

  function inline(text) {
    return text
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\$\$?([^$]+?)\$\$?/g, function (_, math) { return '<span class="math">' + cleanMath(math) + "</span>"; })
      .replace(/\*\*([^*]+?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g, "$1<i>$2</i>");
  }

  function renderTable(rows) {
    var cells = rows
      .filter(function (row) { return !/^\|?[\s:|-]+\|?$/.test(row); })
      .map(function (row) {
        return row.replace(/^\||\|$/g, "").split("|").map(function (cell) { return inline(cell.trim()); });
      });
    var head = cells.shift() || [];
    return "<table><thead><tr><th>" + head.join("</th><th>") + "</th></tr></thead><tbody>" +
      cells.map(function (row) { return "<tr><td>" + row.join("</td><td>") + "</td></tr>"; }).join("") +
      "</tbody></table>";
  }

  function renderMarkdown(text) {
    var lines = escapeHtml(text).split(/\r?\n/);
    var html = [];
    var paragraph = [];
    var table = [];
    var list = null;
    var code = null;

    function flushParagraph() {
      if (paragraph.length) html.push("<p>" + inline(paragraph.join("<br>")) + "</p>");
      paragraph = [];
    }
    function flushTable() {
      if (table.length) html.push(renderTable(table));
      table = [];
    }
    function closeList() {
      if (list) html.push("</" + list + ">");
      list = null;
    }
    function closeAll() {
      flushParagraph();
      flushTable();
      closeList();
    }

    lines.forEach(function (line) {
      var match;

      if (code !== null) {
        if (/^\s*```/.test(line)) {
          html.push("<pre><code>" + code.join("\n") + "</code></pre>");
          code = null;
        } else {
          code.push(line);
        }
        return;
      }
      if (/^\s*```/.test(line)) {
        closeAll();
        code = [];
        return;
      }
      if (/^\s*\|.*\|\s*$/.test(line)) {
        flushParagraph();
        closeList();
        table.push(line.trim());
        return;
      }
      flushTable();

      if ((match = line.match(/^\s*#{1,6}\s+(.*)$/))) {
        closeAll();
        html.push("<h4>" + inline(match[1]) + "</h4>");
      } else if ((match = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) {
        flushParagraph();
        if (list !== "ol") {
          closeList();
          html.push(match[1] === "1" ? "<ol>" : '<ol start="' + match[1] + '">');
          list = "ol";
        }
        html.push("<li>" + inline(match[2]) + "</li>");
      } else if ((match = line.match(/^\s*[-*•]\s+(.*)$/))) {
        flushParagraph();
        if (list !== "ul") {
          closeList();
          html.push("<ul>");
          list = "ul";
        }
        html.push("<li>" + inline(match[1]) + "</li>");
      } else if (!line.trim()) {
        closeAll();
      } else if (list && /^\s{2,}\S/.test(line)) {
        html[html.length - 1] = html[html.length - 1].replace(/<\/li>$/, "<br>" + inline(line.trim()) + "</li>");
      } else {
        closeList();
        paragraph.push(line);
      }
    });

    if (code !== null) html.push("<pre><code>" + code.join("\n") + "</code></pre>");
    closeAll();
    return html.join("");
  }

  /* ---------- Giao diện ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function botAvatar() {
    var avatar = el("span", "avatar avatar-sm bot-avatar");
    avatar.appendChild(el("i", "i i-bot"));
    return avatar;
  }

  function userAvatar() {
    var avatar = el("span", "avatar avatar-sm av-3", "MK");
    if (user) KTL.fillAvatar(avatar, user);
    return avatar;
  }

  function scrollToBottom() {
    thread.scrollTop = thread.scrollHeight;
  }

  function addTurn(role, body) {
    var turn = el("div", "turn " + role);
    turn.append(role === "user" ? userAvatar() : botAvatar(), body);
    thread.appendChild(turn);
    scrollToBottom();
    return turn;
  }

  function button(label, icon, className) {
    var btn = el("button", "btn btn-sm " + (className || "btn-ghost"));
    btn.type = "button";
    if (icon) btn.appendChild(el("i", "i " + icon));
    btn.append(label);
    return btn;
  }

  function addUserTurn(text) {
    addTurn("user", el("div", "turn-body", text));
  }

  function addBotReply(text) {
    var body = el("div", "turn-body md");
    body.innerHTML = renderMarkdown(text || "(AI không trả lời được câu này, bạn thử hỏi cách khác nhé.)");

    var actions = el("div", "turn-actions");
    var copy = button("Sao chép", "i-copy");
    copy.addEventListener("click", function () {
      navigator.clipboard.writeText(text).then(function () {
        copy.lastChild.textContent = "Đã chép";
        setTimeout(function () { copy.lastChild.textContent = "Sao chép"; }, 1500);
      });
    });
    actions.appendChild(copy);
    body.appendChild(actions);

    addTurn("bot", body);
  }

  function addGreeting() {
    var body = el("div", "turn-body");
    var name = user ? " " + user.name : "";
    body.appendChild(el("p", "", "Chào bạn" + name + "! Mình là Trợ lý AI của Kho Tài Liệu. Bạn cứ hỏi bài, dán đề cần giải hoặc nhờ mình tóm tắt tài liệu nhé."));

    var actions = el("div", "turn-actions");
    SUGGESTIONS.forEach(function (text) {
      var chip = button(text, "", "btn-soft");
      chip.addEventListener("click", function () { send(text); });
      actions.appendChild(chip);
    });
    body.appendChild(actions);

    addTurn("bot", body);
  }

  function addTyping() {
    var typing = el("div", "typing");
    typing.setAttribute("aria-label", "AI đang trả lời");
    typing.append(el("span"), el("span"), el("span"));
    return addTurn("bot", typing);
  }

  function errorMessage(error) {
    if (!error.status) return "Không kết nối được máy chủ AI. Bạn kiểm tra mạng rồi thử lại nhé.";
    if (error.status === 429) return "Bạn hỏi nhanh quá hoặc AI đang quá tải. Đợi khoảng 1 phút rồi thử lại nhé.";
    return "AI đang gặp lỗi: " + error.message;
  }

  function addError(error, message) {
    var body = el("div", "turn-body is-error", errorMessage(error));
    var actions = el("div", "turn-actions");
    var retry = button("Thử lại", "i-rotate-ccw", "btn-soft");
    var turn;
    retry.addEventListener("click", function () {
      if (busy) return;
      turn.remove();
      ask(message);
    });
    actions.appendChild(retry);
    body.appendChild(actions);
    turn = addTurn("bot", body);
  }

  function renderAll() {
    thread.replaceChildren();
    addGreeting();
    history.forEach(function (turn) {
      if (turn.role === "user") addUserTurn(turn.content);
      else addBotReply(turn.content);
    });
  }

  function setBusy(value) {
    busy = value;
    sendBtn.disabled = value;
  }

  function autosize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 140) + "px";
  }

  /* ---------- Gửi câu hỏi ---------- */

  function ask(message) {
    setBusy(true);
    var typing = addTyping();

    KTL.request("/ai/chat", {
      method: "POST",
      body: {
        message: message,
        history: history.slice(-MAX_HISTORY_SENT),
        system: systemPrompt(),
      },
    })
      .then(function (data) {
        typing.remove();
        history.push({ role: "user", content: message }, { role: "model", content: data.reply });
        saveHistory();
        addBotReply(data.reply);
      })
      .catch(function (error) {
        typing.remove();
        addError(error, message);
      })
      .finally(function () {
        setBusy(false);
        input.focus();
      });
  }

  function send(text) {
    var message = (text || "").trim();
    if (!message || busy) return;
    addUserTurn(message);
    ask(message);
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (busy) return;
    var message = input.value;
    input.value = "";
    autosize();
    send(message);
  });

  // Enter để gửi, Shift + Enter để xuống dòng (bỏ qua khi bộ gõ tiếng Việt đang ghép chữ).
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  input.addEventListener("input", autosize);

  document.getElementById("ai-clear").addEventListener("click", function () {
    if (busy) return;
    history = [];
    saveHistory();
    renderAll();
  });

  document.getElementById("ai-new").addEventListener("click", function () {
    sessionStorage.removeItem(HISTORY_KEY);
  });

  document.getElementById("ai-export").addEventListener("click", function () {
    if (!history.length) return;
    var text = history
      .map(function (turn) { return (turn.role === "user" ? "Bạn: " : "Trợ lý AI: ") + turn.content; })
      .join("\n\n");
    var link = el("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    link.download = "tro-ly-ai.txt";
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  });

  // Thay hội thoại mẫu trong HTML bằng hội thoại thật.
  renderAll();
})();
