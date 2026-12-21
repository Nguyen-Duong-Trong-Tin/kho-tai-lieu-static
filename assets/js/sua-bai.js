/*
 * Sửa và xóa bài đăng (chỉ chủ bài), dùng chung cho chi-tiet-tai-lieu.html và xem-bai-giang.html.
 * - Hộp Sửa: <form id="edit-modal" class="modal edit-modal" popover> có các ô id edit-* (xem chi-tiet-tai-lieu.html).
 *   Chỉ gửi trường đã đổi (PATCH /posts/:id). Ô Loại tài liệu / Có đáp án chỉ dùng cho bài tài liệu;
 *   trang video không có hai ô này.
 * - Nút Xóa: hỏi lại rồi DELETE /posts/:id, xong chuyển về "Bài đăng của tôi".
 * Cách dùng: KTL.postEditor.setup({ getPost, openButton, deleteButton, onSaved, onDeleted }).
 * Cần assets/js/api.js nạp trước.
 */
(function () {
  "use strict";

  var MAX_TITLE_LENGTH = 200;
  var MAX_TAGS = 10;
  var MAX_TAG_LENGTH = 30;
  var AFTER_DELETE_URL = "tai-lieu.html?mine=1";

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

  function iconText(node, iconName, text) {
    node.replaceChildren(icon(iconName), document.createTextNode(text));
    return node;
  }

  // "tài liệu" / "bài giảng"
  function kindName(post) {
    return post && post.kind === "video" ? "bài giảng" : "tài liệu";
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

  function saveErrorMessage(error, post) {
    var message = (error && error.message) || "";
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi sửa lần nữa.";
    if (error.status === 403) return "Bạn không phải người đăng " + kindName(post) + " này.";
    if (error.status === 404) return "Bài không còn tồn tại.";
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

  // Thêm <option> sau dòng đầu ("Không chọn"); ô Môn không có dòng đầu vì môn là bắt buộc
  function fillOptions(select, options, keepFirst) {
    if (!select) return;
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

  // options:
  //   getPost()        → bài đang hiện (kết quả GET /posts/:id)
  //   openButton       → nút "Sửa"
  //   deleteButton     → nút "Xóa"
  //   onSaved(updated) → sau khi PATCH thành công (trang vẽ lại thông tin)
  //   onDeleted(post)  → ngay trước khi chuyển trang sau khi xóa (vd xóa tiến độ xem)
  function setup(options) {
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
      allowQuestions: byId("edit-allow-questions"), // có thể không có
      status: byId("edit-status"),
      save: byId("edit-save"),
    };
    var editTags = [];
    var saving = false;
    var configLoaded = false;

    function current() {
      return options.getPost();
    }

    // Bài tài liệu và trang có ô Loại tài liệu / Có đáp án
    function hasDocFields(post) {
      return post.kind === "document" && Boolean(edit.docType && edit.hasAnswer);
    }

    // Hộp Sửa không tự đóng khi bấm ra ngoài (tránh mất chữ đang sửa): Esc hoặc nút Hủy / X để đóng
    edit.modal.setAttribute("popover", "manual");

    function setEditStatus(text, isError) {
      edit.status.replaceChildren();
      if (text) edit.status.textContent = text;
      edit.status.classList.toggle("is-error", Boolean(isError));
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
      var post = current();
      edit.title.value = post.title;
      edit.desc.value = post.description || "";
      selectValue(edit.subject, post.subject, post.subjectLabel);
      selectValue(edit.grade, post.grade, post.grade ? "Lớp " + post.grade : "");
      if (hasDocFields(post)) {
        selectValue(edit.docType, post.docType, post.docTypeLabel);
        edit.hasAnswer.checked = Boolean(post.hasAnswer);
      }
      editTags = (post.tags || []).slice();
      edit.tagInput.value = "";
      showTagError("");
      renderEditTags();
      (post.visibility === "private" ? edit.accessPrivate : edit.accessPublic).checked = true;
      edit.allowDownload.checked = Boolean(post.allowDownload);
      if (edit.allowQuestions) edit.allowQuestions.checked = post.allowQuestions !== false;
    }

    function setSaving(busy) {
      saving = busy;
      edit.save.disabled = busy;
      iconText(edit.save, busy ? "rotate-cw" : "save", busy ? "Đang lưu..." : "Lưu thay đổi");
    }

    function openEdit() {
      var post = current();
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

    options.openButton.addEventListener("click", openEdit);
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

    function formValues(post) {
      var values = {
        title: edit.title.value.trim(),
        description: edit.desc.value.trim(),
        subject: edit.subject.value,
        grade: edit.grade.value ? Number(edit.grade.value) : null,
        tags: editTags.slice(),
        visibility: edit.accessPrivate.checked ? "private" : "public",
        allowDownload: edit.allowDownload.checked,
      };
      if (edit.allowQuestions) values.allowQuestions = edit.allowQuestions.checked;
      if (hasDocFields(post)) {
        values.docType = edit.docType.value || null;
        values.hasAnswer = edit.hasAnswer.checked;
      }
      return values;
    }

    function changedFields(post, values) {
      var before = {
        title: post.title,
        description: (post.description || "").trim(),
        subject: post.subject,
        grade: post.grade || null,
        docType: post.docType || null,
        hasAnswer: Boolean(post.hasAnswer),
        tags: (post.tags || []).slice(),
        visibility: post.visibility,
        allowDownload: Boolean(post.allowDownload),
        allowQuestions: post.allowQuestions !== false, // bài cũ không có trường này = bật
      };
      var patch = {};
      Object.keys(values).forEach(function (name) {
        var same = Array.isArray(values[name])
          ? values[name].join("\n") === before[name].join("\n")
          : values[name] === before[name];
        if (!same) patch[name] = values[name];
      });
      return patch;
    }

    edit.modal.addEventListener("submit", function (event) {
      event.preventDefault();
      var post = current();
      if (saving || !configLoaded || !post) return;
      commitTagInput();

      var values = formValues(post);
      if (!values.title) {
        setEditStatus("Hãy nhập tiêu đề.", true);
        edit.title.focus();
        return;
      }
      var patch = changedFields(post, values);
      if (!Object.keys(patch).length) return closeEdit();

      setSaving(true);
      setEditStatus("");
      KTL.request("/posts/" + encodeURIComponent(post.id), { method: "PATCH", body: patch }).then(
        function (updated) {
          setSaving(false);
          options.onSaved(updated);
          closeEdit();
        },
        function (error) {
          setSaving(false);
          setEditStatus(saveErrorMessage(error, post), true);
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

    /* Xóa */

    var deleteButton = options.deleteButton;
    deleteButton.addEventListener("click", function () {
      var post = current();
      if (!post || !post.isOwner || deleteButton.disabled) return;
      var what = post.kind === "video" ? "Video và tài liệu kèm" : "Tệp";
      var ok = window.confirm(
        "Xóa " + kindName(post) + " \"" + post.title + "\"?\n\n" + what + " sẽ bị xóa khỏi kho lưu trữ và không khôi phục được."
      );
      if (!ok) return;

      deleteButton.disabled = true;
      iconText(deleteButton, "rotate-cw", "Đang xóa...");
      KTL.request("/posts/" + encodeURIComponent(post.id), { method: "DELETE" }).then(
        function () {
          if (options.onDeleted) options.onDeleted(post);
          location.href = AFTER_DELETE_URL;
        },
        function (error) {
          deleteButton.disabled = false;
          iconText(deleteButton, "trash-2", "Xóa");
          window.alert("Không xóa được " + kindName(post) + ". " + saveErrorMessage(error, post));
        }
      );
    });
  }

  KTL.postEditor = { setup: setup };
})();
