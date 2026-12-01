(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character];
    });
  }

  function safeHtml(value) {
    return typeof window.TMASanitizeHTML === "function" ? window.TMASanitizeHTML(value) : escapeHtml(value);
  }

  var targetCode = "TMA_RANDOM_001";
  var examObj = null;
  var indexList = [];

  // Active view state
  var selectedSubject = "math"; // 'math', 'reading', 'science'
  
  // Selected state for editor
  var selectedGroupId = null; 
  var selectedQuestionIdx = null; 

  // Search/Filter state
  var currentPage = 1;
  var itemsPerPage = 15;
  var filteredItems = []; // Can be questions (for math) or groups (for reading/science)

  // Check login state
  try {
    var teacher = JSON.parse(localStorage.getItem("teacherInfo") || "null");
    if (!teacher || teacher.role !== "teacher" || !teacher.token) {
      window.location.replace("login.html#teacher");
      return;
    }
  } catch (error) {
    window.location.replace("login.html#teacher");
    return;
  }

  // DOM Elements
  var statusText = document.getElementById("backend-state-text");
  var statusDot = document.getElementById("backend-state");
  var syncBtn = document.getElementById("sync-btn");
  var qForm = document.getElementById("question-form");
  var activeQTitle = document.getElementById("editor-heading");
  var aiStatusEl = document.getElementById("ai-status-text");

  // MathJax utility
  function triggerMathJax() {
    if (window.MathJax && typeof window.MathJax.typesetPromise === "function") {
      window.MathJax.typesetPromise().catch(function (err) {
        console.warn("MathJax render error:", err);
      });
    }
  }

  // Init page
  window.addEventListener("DOMContentLoaded", async function () {
    if (window.lucide) window.lucide.createIcons();
    checkAiHealth();
    await loadExamData();
    
    // Default load Math tab
    window.switchSubjectTab("math");
  });

  async function checkAiHealth() {
    if (statusDot) {
      statusDot.className = "backend-state checking";
      if (statusText) statusText.textContent = "Đang kiểm tra AI...";
    }
    if (window.TMA_AI && typeof window.TMA_AI.health === "function") {
      try {
        await window.TMA_AI.health();
        if (statusDot) statusDot.className = "backend-state ready";
        if (statusText) statusText.textContent = "AI Sẵn sàng";
      } catch (err) {
        if (statusDot) statusDot.className = "backend-state error";
        if (statusText) statusText.textContent = "Lỗi kết nối AI";
      }
    } else {
      if (statusDot) statusDot.className = "backend-state error";
      if (statusText) statusText.textContent = "Thiếu dịch vụ AI";
    }
  }

  async function loadExamData() {
    var local = localStorage.getItem("tma_tsa_exam_" + targetCode) || localStorage.getItem("tma_tsa_teacher_draft_" + targetCode);
    if (local) {
      try { examObj = JSON.parse(local); } catch (e) {}
    }

    if (!examObj) {
      try {
        var r2Url = window.TMAR2.examUrl(targetCode + ".json");
        var res = await fetch(r2Url);
        if (res.ok) {
          examObj = await res.json();
          localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
          localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
        }
      } catch (err) {
        console.warn("R2 fetch error:", err);
      }
    }

    if (!examObj) {
      examObj = {
        exam_code: targetCode,
        title: "Đề ngẫu nhiên số 01",
        duration_minutes: 150,
        status: "published",
        sections: [
          { section_id: "math", section_label: "Tư duy Toán học", layout: "single", questions: [] },
          { section_id: "reading", section_label: "Tư duy Đọc hiểu", layout: "passage", groups: [] },
          { section_id: "science", section_label: "Tư duy Khoa học", layout: "passage", groups: [] }
        ]
      };
    }

    if (!Array.isArray(examObj.sections)) {
      examObj.sections = [
        { section_id: "math", section_label: "Tư duy Toán học", layout: "single", questions: [] },
        { section_id: "reading", section_label: "Tư duy Đọc hiểu", layout: "passage", groups: [] },
        { section_id: "science", section_label: "Tư duy Khoa học", layout: "passage", groups: [] }
      ];
    }

    try {
      var idxRes = await fetch(window.TMAR2.examUrl("index.json"));
      if (idxRes.ok) indexList = await idxRes.json();
    } catch (e) {}
  }

  function getSection(id) {
    return (examObj.sections || []).find(s => s.section_id === id);
  }

  function getActiveGroup() {
    if (selectedSubject === "math") return null;
    var section = getSection(selectedSubject);
    if (!section || !Array.isArray(section.groups)) return null;
    return section.groups.find(g => g.group_id === selectedGroupId);
  }

  function getActiveQuestion() {
    var section = getSection(selectedSubject);
    if (!section) return null;
    if (selectedSubject === "math") {
      return (section.questions || [])[selectedQuestionIdx];
    } else {
      var group = getActiveGroup();
      return group ? (group.questions || [])[selectedQuestionIdx] : null;
    }
  }

  // Switch large top navigation tabs
  window.switchSubjectTab = function (sub) {
    selectedSubject = sub;
    currentPage = 1;

    // Toggle tab active styles
    document.querySelectorAll(".subject-tab").forEach(function (btn) {
      if (btn.id === "tab-" + sub) btn.classList.add("active");
      else btn.classList.remove("active");
    });

    // Update Header buttons and page title
    var pageTitle = document.getElementById("page-title");
    var addMathBtn = document.getElementById("header-add-math-btn");
    var addPassageBtn = document.getElementById("header-add-passage-btn");

    if (sub === "math") {
      if (pageTitle) pageTitle.textContent = "Ngân hàng câu hỏi Toán học";
      if (addMathBtn) addMathBtn.style.display = "inline-flex";
      if (addPassageBtn) addPassageBtn.style.display = "none";

      // Show difficulty and type filters for Math
      document.getElementById("filter-difficulty-wrapper").style.display = "flex";
      document.getElementById("filter-type-wrapper").style.display = "flex";
    } else {
      var subText = sub === "reading" ? "Đọc hiểu" : "Khoa học";
      if (pageTitle) pageTitle.textContent = "Ngân hàng ngữ liệu " + subText;
      if (addMathBtn) addMathBtn.style.display = "none";
      if (addPassageBtn) addPassageBtn.style.display = "inline-flex";

      // Hide difficulty and type filters (passages contain multiple question types & difficulties)
      document.getElementById("filter-difficulty-wrapper").style.display = "none";
      document.getElementById("filter-type-wrapper").style.display = "none";
    }

    // Render Table Header dynamically
    var tableHeader = document.getElementById("qb-table-header");
    if (tableHeader) {
      if (sub === "math") {
        tableHeader.innerHTML = `
          <tr>
            <th style="width: 85px;">Mã ID</th>
            <th style="width: 135px;">Chuyên đề</th>
            <th>Nội dung câu hỏi / Xem trước</th>
            <th style="width: 90px;">Độ khó</th>
            <th style="width: 110px;">Dạng câu hỏi</th>
            <th style="width: 75px; text-align: center;">Thao tác</th>
          </tr>
        `;
      } else {
        tableHeader.innerHTML = `
          <tr>
            <th style="width: 85px;">Mã ID</th>
            <th style="width: 175px;">Tiêu đề ngữ liệu</th>
            <th>Nội dung đoạn văn / Tóm tắt</th>
            <th style="width: 95px; text-align: center;">Số câu con</th>
            <th style="width: 135px;">Chuyên đề</th>
            <th style="width: 75px; text-align: center;">Thao tác</th>
          </tr>
        `;
      }
    }

    // Reset Search field
    var searchInput = document.getElementById("search-input");
    if (searchInput) searchInput.value = "";

    // Refresh Topic Dropdown & Apply Filters
    populateTopicDropdown();
    applyFilters();
  };

  // Populate dynamic topics dropdown
  function populateTopicDropdown() {
    var topicSelect = document.getElementById("filter-topic");
    if (!topicSelect) return;

    var topicsSet = new Set();
    var section = getSection(selectedSubject);
    if (section) {
      if (selectedSubject === "math") {
        (section.questions || []).forEach(q => {
          if (q.topic) topicsSet.add(q.topic.trim());
        });
      } else {
        (section.groups || []).forEach(g => {
          // Check passage level topic or search question topic
          (g.questions || []).forEach(q => {
            if (q.topic) topicsSet.add(q.topic.trim());
          });
        });
      }
    }

    topicSelect.innerHTML = `<option value="all">Tất cả chuyên đề (${topicsSet.size})</option>`;
    var sortedTopics = Array.from(topicsSet).sort();
    sortedTopics.forEach(function (topic) {
      var option = document.createElement("option");
      option.value = topic;
      option.textContent = topic;
      topicSelect.appendChild(option);
    });
  }

  // Filter Items (questions for math, groups for passages)
  window.applyFilters = function () {
    var query = (document.getElementById("search-input")?.value || "").toLowerCase().trim();
    var fTopic = document.getElementById("filter-topic")?.value || "all";
    var fDiff = document.getElementById("filter-difficulty")?.value || "all";
    var fType = document.getElementById("filter-type")?.value || "all";

    var section = getSection(selectedSubject);
    if (!section) return;

    if (selectedSubject === "math") {
      var list = section.questions || [];
      var mapped = list.map((q, idx) => ({ type: "math_q", ref: q, index: idx }));
      filteredItems = mapped.filter(function (item) {
        var q = item.ref;
        // Filter by topic
        if (fTopic !== "all" && q.topic !== fTopic) return false;
        // Filter by difficulty
        if (fDiff !== "all" && String(q.difficulty) !== fDiff) return false;
        // Filter by type
        if (fType !== "all" && q.question_type !== fType) return false;
        // Search query
        if (query) {
          var textMatch = (q.question || "").toLowerCase().includes(query);
          var topicMatch = (q.topic || "").toLowerCase().includes(query);
          if (!textMatch && !topicMatch) return false;
        }
        return true;
      });
    } else {
      var list = section.groups || [];
      var mapped = list.map((g, idx) => ({ type: "passage", ref: g, id: g.group_id, index: idx }));
      filteredItems = mapped.filter(function (item) {
        var g = item.ref;
        // Search query (passage title, passage content)
        if (query) {
          var titleMatch = (g.title || "").toLowerCase().includes(query);
          var passageMatch = (g.passage || "").toLowerCase().includes(query);
          var topicMatch = (g.questions || []).some(q => (q.topic || "").toLowerCase().includes(query));
          if (!titleMatch && !passageMatch && !topicMatch) return false;
        }
        // Filter by topic
        if (fTopic !== "all") {
          var hasTopic = (g.questions || []).some(q => q.topic === fTopic);
          if (!hasTopic) return false;
        }
        return true;
      });
    }

    currentPage = 1;
    renderDatatable();
  };

  function padZero(num, size) {
    var s = num + "";
    while (s.length < size) s = "0" + s;
    return s;
  }

  function getPlainSnippet(htmlString, maxLength) {
    if (!htmlString) return "";
    // Remove all HTML tags
    var text = htmlString.replace(/<\/?[^>]+(>|$)/g, "");
    // Collapse multiple spaces/newlines
    text = text.replace(/\s+/g, " ").trim();
    if (text.length > maxLength) {
      return text.substring(0, maxLength) + "...";
    }
    return text;
  }

  function getTableSnippet(rawText, maxLength) {
    if (!rawText) return '<span style="color:var(--muted);font-style:italic;">Chưa có nội dung...</span>';
    var maxLen = maxLength || 140;

    // Detect if content includes an image/diagram
    var hasImage = /<img\b|!\[.*?\]\(.*?\)|https?:\/\/[^\s<]+?\.(?:png|jpe?g|webp|gif|svg)/i.test(rawText);

    // Strip images from inline table preview so rows stay ultra compact
    var clean = rawText.replace(/<img\b[^>]*>/gi, "");
    clean = clean.replace(/!\[.*?\]\(.*?\)/g, "");

    // Convert display block math to inline math so MathJax doesn't inject 1em block margins
    clean = clean.replace(/\$\$/g, " $ ");
    clean = clean.replace(/\\\[/g, " \\(").replace(/\\\]/g, "\\) ");

    // Replace block tags with a space
    clean = clean.replace(/<\/?(?:p|br|div|h[1-6]|ul|ol|li|blockquote|table|thead|tbody|tr|td|th)[^>]*>/gi, " ");

    // Collapse whitespace
    clean = clean.replace(/[ \t\r\n]+/g, " ").trim();

    if (clean.length > maxLen) {
      clean = clean.substring(0, maxLen) + "...";
    }

    var snippetHtml = safeHtml(clean);
    if (hasImage) {
      snippetHtml = '<span class="qb-media-badge" title="Câu hỏi có kèm hình ảnh/đồ thị minh họa"><i data-lucide="image" style="width:11px;height:11px;"></i> Hình</span> ' + snippetHtml;
    }
    return snippetHtml;
  }

  // Render datatable list items
  function renderDatatable() {
    var tbody = document.getElementById("qb-table-body");
    var pagInfo = document.getElementById("pagination-info");
    var prevBtn = document.getElementById("prev-page-btn");
    var nextBtn = document.getElementById("next-page-btn");
    if (!tbody) return;

    tbody.innerHTML = "";

    var totalItems = filteredItems.length;
    var totalPages = Math.ceil(totalItems / itemsPerPage) || 1;

    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    if (prevBtn) prevBtn.disabled = (currentPage === 1);
    if (nextBtn) nextBtn.disabled = (currentPage === totalPages);

    if (pagInfo) {
      pagInfo.innerHTML = `Hiển thị <strong>${totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, totalItems)}</strong> trong tổng số <strong>${totalItems}</strong> ${selectedSubject === 'math' ? 'câu hỏi' : 'ngữ liệu'}.`;
    }

    if (totalItems === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--muted); padding: 40px;">Không tìm thấy kết quả nào phù hợp với bộ lọc.</td></tr>`;
      return;
    }

    var startIdx = (currentPage - 1) * itemsPerPage;
    var endIdx = Math.min(startIdx + itemsPerPage, totalItems);

    for (var i = startIdx; i < endIdx; i++) {
      var item = filteredItems[i];
      var tr = document.createElement("tr");

      var codeLabel = "";
      if (item.type === "math_q") {
        codeLabel = "Math " + padZero(item.index + 1, 3);
      } else {
        var prefix = selectedSubject === "reading" ? "Read " : "Sci ";
        codeLabel = prefix + padZero(item.index + 1, 3);
      }

      if (item.type === "math_q") {
        var q = item.ref;
        var diffLabel = q.difficulty === 3 ? "Khó" : (q.difficulty === 2 ? "Trung bình" : "Dễ");
        var diffClass = q.difficulty === 3 ? "level-3" : (q.difficulty === 2 ? "level-2" : "level-1");
        
        var typeLabel = "Trắc nghiệm";
        if (q.question_type === "true_false") typeLabel = "Đúng / Sai";
        else if (q.question_type === "numeric_answer") typeLabel = "Điền số";
        else if (q.question_type === "fill_blank") typeLabel = "Điền khuyết";
        else if (q.question_type === "drag_drop") typeLabel = "Kéo thả";

        tr.innerHTML = `
          <td><span class="qb-id-pill">${codeLabel}</span></td>
          <td><span class="qb-topic-pill" title="${escapeHtml(q.topic || 'Khác')}">${escapeHtml(q.topic || "Khác")}</span></td>
          <td><div class="snippet-col" title="${escapeHtml(getPlainSnippet(q.question, 300))}">${getTableSnippet(q.question || "", 140)}</div></td>
          <td><span class="badge-diff ${diffClass}"><span class="diff-dot">●</span> ${diffLabel}</span></td>
          <td><span class="badge-type type-${q.question_type || 'single_choice'}">${escapeHtml(typeLabel)}</span></td>
          <td style="text-align: center;">
            <div style="display: flex; gap: 4px; justify-content: center;">
              <button class="qb-action-btn edit-btn" onclick="window.editMathQuestion(${item.index})" title="Sửa câu hỏi"><i data-lucide="edit-3" style="width:13px; height:13px;"></i></button>
              <button class="qb-action-btn delete-btn" onclick="window.deleteMathQuestion(${item.index})" title="Xóa câu hỏi"><i data-lucide="trash-2" style="width:13px; height:13px;"></i></button>
            </div>
          </td>
        `;
      } else {
        // Passage Group Row
        var g = item.ref;
        var qCount = (g.questions || []).length;
        var pTopic = (g.questions && g.questions[0] && g.questions[0].topic) ? g.questions[0].topic : (selectedSubject === "science" ? "Khoa học" : "Đọc hiểu");
        
        var cleanSnippet = getPlainSnippet(g.passage, 130);
        var cleanTooltip = getPlainSnippet(g.passage, 300);

        tr.innerHTML = `
          <td><span class="qb-id-pill">${codeLabel}</span></td>
          <td style="font-weight: 650; color: #1e293b;"><span class="qb-topic-pill" style="background:#f1f5f9; color:#1e293b; border-color:#e2e8f0;" title="${escapeHtml(g.title || 'Chưa đặt tên')}">📰 ${escapeHtml(g.title || "Chưa đặt tên")}</span></td>
          <td><div class="snippet-col" title="${escapeHtml(cleanTooltip)}">${escapeHtml(cleanSnippet || "Không có nội dung văn bản...")}</div></td>
          <td style="text-align: center;">
            <span style="font-size: 11px; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; padding: 2px 7px; border-radius: 9999px; font-weight: 700;">
              ${qCount} Câu
            </span>
          </td>
          <td><span class="qb-topic-pill" title="${escapeHtml(pTopic)}">${escapeHtml(pTopic)}</span></td>
          <td style="text-align: center;">
            <div style="display: flex; gap: 4px; justify-content: center;">
              <button class="qb-action-btn edit-btn" data-group-id="${escapeHtml(g.group_id)}" onclick="window.editPassage(this.dataset.groupId)" title="Chỉnh sửa ngữ liệu & câu hỏi con"><i data-lucide="edit-3" style="width:13px; height:13px;"></i></button>
              <button class="qb-action-btn delete-btn" data-group-id="${escapeHtml(g.group_id)}" onclick="window.deletePassage(this.dataset.groupId)" title="Xóa ngữ liệu"><i data-lucide="trash-2" style="width:13px; height:13px;"></i></button>
            </div>
          </td>
        `;
      }

      tbody.appendChild(tr);
    }

    if (window.lucide) window.lucide.createIcons();
    triggerMathJax();
  }

  window.prevPage = function () {
    if (currentPage > 1) {
      currentPage--;
      renderDatatable();
    }
  };

  window.nextPage = function () {
    var totalPages = Math.ceil(filteredItems.length / itemsPerPage) || 1;
    if (currentPage < totalPages) {
      currentPage++;
      renderDatatable();
    }
  };

  // Switch to Editor Mode
  window.editMathQuestion = function (idx) {
    selectedSubject = "math";
    selectedGroupId = null;
    selectedQuestionIdx = idx;

    document.getElementById("list-view").style.display = "none";
    document.getElementById("editor-view").style.display = "flex";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "none";

    var section = getSection("math");
    loadQuestionToEditor(section.questions[idx]);
  };

  window.editPassage = function (groupId) {
    selectedGroupId = groupId;
    
    var section = getSection(selectedSubject);
    var group = section.groups.find(g => g.group_id === groupId);
    if (!group) return;

    // Default to editing first question of group, or empty passage screen
    selectedQuestionIdx = (group.questions && group.questions.length > 0) ? 0 : null;

    document.getElementById("list-view").style.display = "none";
    document.getElementById("editor-view").style.display = "flex";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "none";

    loadQuestionToEditor(selectedQuestionIdx !== null ? group.questions[0] : null, group);
  };

  window.backToListView = function () {
    document.getElementById("editor-view").style.display = "none";
    document.getElementById("list-view").style.display = "block";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "flex";
    
    populateTopicDropdown();
    applyFilters();
  };

  // Add items
  window.addNewMathQuestion = function () {
    var section = getSection("math");
    if (!section) return;

    if (!Array.isArray(section.questions)) section.questions = [];
    var newQ = {
      question_no: section.questions.length + 1,
      question_type: "single_choice",
      question: "Nội dung câu hỏi Toán mới...",
      difficulty: 1,
      topic: "Khảo sát hàm số",
      options: [
        { key: "A", text: "Phương án A" },
        { key: "B", text: "Phương án B" },
        { key: "C", text: "Phương án C" },
        { key: "D", text: "Phương án D" }
      ],
      correct_answer: "A",
      explanation: "",
      points: 1
    };

    section.questions.push(newQ);
    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    window.editMathQuestion(section.questions.length - 1);
  };

  window.addNewPassage = function () {
    var title = prompt("Nhập tiêu đề cho Ngữ liệu mới:", "Bài đọc số " + (Date.now() % 1000));
    if (title === null) return;
    if (!title.trim()) title = "Ngữ liệu bài đọc mới";

    var section = getSection(selectedSubject);
    if (!section) return;

    if (!Array.isArray(section.groups)) section.groups = [];
    var newGroupId = "g_" + Date.now();
    var newGroup = {
      group_id: newGroupId,
      title: title.trim(),
      passage: "Dán đoạn văn ngữ liệu bài đọc mới vào đây...",
      questions: []
    };

    section.groups.push(newGroup);
    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    window.editPassage(newGroupId);
  };

  // Delete items
  window.deleteMathQuestion = function (idx) {
    if (!confirm("Bạn có chắc chắn muốn xóa câu hỏi Toán này?")) return;

    var section = getSection("math");
    if (section) {
      section.questions.splice(idx, 1);
      section.questions.forEach((q, i) => q.question_no = i + 1);
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    showToast("✓ Đã xóa câu hỏi Toán!");
    applyFilters();
  };

  window.deletePassage = function (groupId) {
    if (!confirm("Cảnh báo: Hành động này sẽ xóa Ngữ liệu cùng toàn bộ các câu hỏi con của nó. Bạn có chắc chắn?")) return;

    var section = getSection(selectedSubject);
    if (section && Array.isArray(section.groups)) {
      section.groups = section.groups.filter(g => g.group_id !== groupId);
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    showToast("✓ Đã xóa Ngữ liệu!");
    applyFilters();
  };

  // Load question to form inputs
  function loadQuestionToEditor(q, group) {
    if (!qForm) return;

    if (!q) {
      if (selectedSubject !== "math" && group) {
        renderPassageOnlyForm(group);
      } else {
        clearForm();
      }
      return;
    }

    var codeLabel = "";
    if (selectedSubject === "math") {
      codeLabel = "Math " + padZero(selectedQuestionIdx + 1, 3);
    } else {
      var section = getSection(selectedSubject);
      var gIdx = section.groups.findIndex(g => g.group_id === selectedGroupId);
      var prefix = selectedSubject === "reading" ? "Read " : "Sci ";
      codeLabel = prefix + padZero(gIdx + 1, 3);
    }
    
    var editorSub = document.getElementById("editor-subtitle");
    if (editorSub) {
      editorSub.textContent = selectedSubject === "math" ? "TƯ DUY TOÁN HỌC" : (selectedSubject === "reading" ? "TƯ DUY ĐỌC HIỂU" : "TƯ DUY KHOA HỌC");
    }
    var editorIdEl = document.getElementById("editor-question-id");
    if (editorIdEl) {
      editorIdEl.textContent = codeLabel;
    }
    var editorNoEl = document.getElementById("editor-question-no-text");
    if (editorNoEl) {
      editorNoEl.textContent = selectedSubject === "math" ? " (Câu hỏi độc lập)" : " (Câu hỏi số " + (selectedQuestionIdx + 1) + ")";
    }

    var isPassageType = (selectedSubject !== "math");
    var passageSectionHtml = "";
    
    if (isPassageType && group) {
      var isCollapsed = localStorage.getItem("tma_qb_passage_collapsed_" + group.group_id) === "true";
      
      passageSectionHtml = `
        <div style="border-bottom: 2px solid var(--line); padding-bottom: 12px; margin-bottom: 12px;">
          <div class="passage-collapse-header" data-group-id="${escapeHtml(group.group_id)}" onclick="window.togglePassageCollapse(this.dataset.groupId)">
            <h4 style="margin: 0; font-size: 13.5px; font-weight: 800; color: #1e293b; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="${isCollapsed ? 'chevron-right' : 'chevron-down'}" style="width: 16px; height: 16px;"></i>
              1. Ngữ liệu bài đọc: ${escapeHtml(group.title || "Chưa đặt tên")}
            </h4>
            <span style="font-size: 11px; color: var(--muted); font-weight: 600;">${isCollapsed ? 'Hiện văn bản' : 'Thu gọn'}</span>
          </div>
          <div id="passage-editor-body" style="display: ${isCollapsed ? 'none' : 'block'}; margin-top: 10px;">
            <label class="field" style="margin-bottom: 10px;">
              <span>Tiêu đề bài đọc</span>
              <input type="text" id="g-title" value="${escapeHtml(group.title || "")}" style="font-weight: 700; height: 38px;" oninput="window.syncPassageMetaLive()">
            </label>
            <label class="field">
              <span>Đoạn văn ngữ liệu</span>
              <textarea id="g-passage" rows="6" style="min-height: 100px; font-family: inherit; font-size: 13px;" oninput="window.syncPassageMetaLive()">${escapeHtml(group.passage || "")}</textarea>
            </label>
          </div>
        </div>
      `;
    }

    var qType = q.question_type || "single_choice";
    var diff = q.difficulty || 1;
    var topic = q.topic || "";
    
    // Render Horizontal Pills navigation
    var sectionObj = getSection(selectedSubject);
    var questionsList = selectedSubject === "math" ? (sectionObj.questions || []) : (group ? (group.questions || []) : []);
    var pillsBarHtml = renderQuestionPills(questionsList);

    var pillsBarHeaderHtml = "";
    if (selectedSubject !== "math") {
      pillsBarHeaderHtml = `
        <h4 style="margin: 0 0 10px; font-size: 13.5px; font-weight: 800; color: #1e293b;">
          2. Các câu hỏi thuộc Ngữ liệu
        </h4>
        ${pillsBarHtml}
      `;
    }

    var showExtraMeta = (selectedSubject === "math");
    var gridStyle = showExtraMeta 
      ? 'display: grid; grid-template-columns: 1.2fr 0.8fr 1.2fr 1fr; gap: 12px; margin-bottom: 14px;' 
      : 'display: block; margin-bottom: 14px;';

    var formHtml = `
      ${passageSectionHtml}
      
      <div>
        ${pillsBarHeaderHtml}

        <div style="${gridStyle}">
          <label class="field" style="${showExtraMeta ? '' : 'max-width: 320px;'}">
            <span>Dạng câu hỏi</span>
            <select id="q-type" onchange="window.onEditorQTypeChange()" class="filter-control" style="cursor: pointer; height: 38px;">
              <option value="single_choice" ${qType === "single_choice" ? "selected" : ""}>Trắc nghiệm 4 lựa chọn</option>
              <option value="true_false" ${qType === "true_false" ? "selected" : ""}>Trắc nghiệm Đúng/Sai</option>
              <option value="numeric_answer" ${qType === "numeric_answer" ? "selected" : ""}>Điền số tự do</option>
              <option value="fill_blank" ${qType === "fill_blank" ? "selected" : ""}>Điền khuyết ô trống</option>
              <option value="drag_drop" ${qType === "drag_drop" ? "selected" : ""}>Kéo thả thẻ từ</option>
            </select>
          </label>
          <div style="display: ${showExtraMeta ? 'block' : 'none'};">
            <label class="field">
              <span>Độ khó</span>
              <select id="q-difficulty" class="filter-control" style="cursor: pointer; height: 38px;">
                <option value="1" ${diff === 1 ? "selected" : ""}>Mức 1 (Dễ)</option>
                <option value="2" ${diff === 2 ? "selected" : ""}>Mức 2 (Trung bình)</option>
                <option value="3" ${diff === 3 ? "selected" : ""}>Mức 3 (Khó)</option>
              </select>
            </label>
          </div>
          <div style="display: ${showExtraMeta ? 'block' : 'none'};">
            <label class="field">
              <span>Chuyên đề / Topic</span>
              <input type="text" id="q-topic" value="${escapeHtml(topic || (selectedSubject === 'math' ? 'Toán học' : (selectedSubject === 'science' ? 'Khoa học' : 'Đọc hiểu')))}" class="filter-control" placeholder="Chuyên đề..." style="height: 38px;">
            </label>
          </div>
          <div style="display: ${showExtraMeta ? 'block' : 'none'};">
            <label class="field">
              <span>Đoạn thi thử (Môn)</span>
              <select id="q-subject" onchange="window.onEditorSubjectChange()" class="filter-control" style="cursor: pointer; height: 38px;">
                <option value="math" ${selectedSubject === "math" ? "selected" : ""}>Toán học</option>
                <option value="reading" ${selectedSubject === "reading" ? "selected" : ""}>Đọc hiểu</option>
                <option value="science" ${selectedSubject === "science" ? "selected" : ""}>Khoa học</option>
              </select>
            </label>
          </div>
        </div>

        <label class="field" style="margin-bottom: 14px;">
          <span>Đề bài (Hỗ trợ định dạng LaTeX dùng $)</span>
          <textarea id="q-text" rows="4" style="min-height: 90px; font-size: 13.5px; font-family: inherit; width: 100%;" oninput="window.updateLivePreview()">${escapeHtml(q.question || "")}</textarea>
        </label>

        <!-- Image Control for Question -->
        <div class="field" style="margin-bottom: 14px; background: #f8fafc; border: 1.5px dashed #cbd5e1; border-radius: 8px; padding: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-weight: 750; font-size: 13.5px; color: #1e293b; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="image" style="width: 16px; height: 16px; color: #c2272d;"></i>
              Hình vẽ / Đồ thị minh họa
            </span>
            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
              <button type="button" class="button secondary" style="height: 28px; padding: 0 9px; font-size: 12px; cursor: pointer; background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe;" onclick="window.openVisualCropper()" title="Mở trang đề gốc và tự khoanh vùng cắt trực quan">
                <i data-lucide="crop" style="width: 13px; height: 13px;"></i> Cắt từ đề gốc
              </button>
              <button type="button" class="button secondary" style="height: 28px; padding: 0 9px; font-size: 12px; cursor: pointer; background: #ecfdf5; color: #047857; border-color: #a7f3d0;" onclick="window.openFigureGallery()" title="Xem tất cả hình vẽ sạch đã được AI tách sẵn từ đề thi">
                <i data-lucide="images" style="width: 13px; height: 13px;"></i> Kho ảnh đã tách
              </button>
              <button type="button" class="button secondary" style="height: 28px; padding: 0 9px; font-size: 12px; cursor: pointer; background: #fdf2f8; color: #be185d; border-color: #fbcfe8;" onclick="window.triggerAiSmartCrop()" title="AI định vị lại toạ độ chính xác 100% của hình vẽ">
                <i data-lucide="sparkles" style="width: 13px; height: 13px;"></i> AI Cắt lại
              </button>
              <button type="button" class="button secondary" style="height: 28px; padding: 0 9px; font-size: 12px; cursor: pointer;" onclick="document.getElementById('q-image-file-input').click()">
                <i data-lucide="upload" style="width: 13px; height: 13px;"></i> Tải ảnh lên
              </button>
              <button type="button" class="button secondary" style="height: 28px; padding: 0 7px; font-size: 12px; color: #dc2626; cursor: pointer; display: ${q.image_url ? 'inline-flex' : 'none'};" id="q-image-remove-btn" onclick="window.removeQuestionImage()">
                <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i> Xóa ảnh
              </button>
            </div>
          </div>
          <input type="file" id="q-image-file-input" accept="image/*" style="display: none;" onchange="window.handleQuestionImageUpload(this.files)">
          <div style="display: flex; gap: 8px; align-items: center; margin-bottom: 8px;">
            <input type="text" id="q-image-url" value="${escapeHtml(q.image_url || "")}" placeholder="Dán link ảnh (https://... hoặc data:image/...)" class="filter-control" style="height: 34px; font-size: 12.5px; flex: 1;" oninput="window.onQuestionImageUrlChange()">
            <div style="display: flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 12px; color: #64748b; font-weight: 600;">
              <span>Rộng:</span>
              <input type="range" id="q-image-width" min="20" max="100" value="${q.image_width || 60}" style="width: 70px; cursor: pointer;" oninput="window.onQuestionImageWidthChange(this.value)">
              <span id="q-image-width-val">${q.image_width || 60}%</span>
            </div>
          </div>
          <div id="q-image-thumb-container" style="display: ${q.image_url ? 'block' : 'none'}; text-align: center; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px;">
            <img id="q-image-thumb" src="${escapeHtml(q.image_url || '')}" style="max-height: 160px; max-width: 100%; object-fit: contain; border-radius: 4px;">
          </div>
        </div>

        <div id="q-fields-container" style="margin-bottom: 14px;"></div>

        <label class="field" style="margin-bottom: 14px;">
          <span>Lời giải chi tiết (LaTeX dùng $)</span>
          <textarea id="q-explanation" rows="4" style="min-height: 90px; font-size: 13px; font-family: inherit; width: 100%;" oninput="window.updateLivePreview()">${escapeHtml(q.explanation || q.solution_details || "")}</textarea>
        </label>
        
        <div style="display: flex; gap: 8px; justify-content: flex-end; border-top: 1px solid var(--line); padding-top: 12px; margin-top: 12px;">
          <button class="button secondary" type="button" onclick="window.duplicateCurrentQuestion()"><i data-lucide="copy"></i> Nhân bản</button>
          <button class="button primary" type="button" onclick="window.saveActiveQuestionChanges()"><i data-lucide="save"></i> Lưu câu hỏi</button>
        </div>
      </div>
    `;

    qForm.innerHTML = formHtml;
    if (window.lucide) window.lucide.createIcons();

    // Populate question-type fields defensively
    populateTypeFields(q);

    // Live preview update
    updateLivePreview();
  }

  function renderPassageOnlyForm(group) {
    var isCollapsed = localStorage.getItem("tma_qb_passage_collapsed_" + group.group_id) === "true";
    var formHtml = `
      <div style="border-bottom: 2px solid var(--line); padding-bottom: 12px; margin-bottom: 12px;">
        <div class="passage-collapse-header" data-group-id="${escapeHtml(group.group_id)}" onclick="window.togglePassageCollapse(this.dataset.groupId)">
          <h4 style="margin: 0; font-size: 13.5px; font-weight: 800; color: #1e293b; display: flex; align-items: center; gap: 6px;">
            <i data-lucide="${isCollapsed ? 'chevron-right' : 'chevron-down'}" style="width: 16px; height: 16px;"></i>
            1. Ngữ liệu bài đọc: ${escapeHtml(group.title || "Chưa đặt tên")}
          </h4>
          <span style="font-size: 11px; color: var(--muted); font-weight: 600;">${isCollapsed ? 'Hiện văn bản' : 'Thu gọn'}</span>
        </div>
        <div id="passage-editor-body" style="display: ${isCollapsed ? 'none' : 'block'}; margin-top: 10px;">
          <label class="field" style="margin-bottom: 10px;">
            <span>Tiêu đề bài đọc</span>
            <input type="text" id="g-title" value="${escapeHtml(group.title || "")}" style="font-weight: 700; height: 38px;" oninput="window.syncPassageMetaLive()">
          </label>
          <label class="field">
            <span>Đoạn văn ngữ liệu</span>
            <textarea id="g-passage" rows="7" style="min-height: 120px; font-family: inherit; font-size: 13px;" oninput="window.syncPassageMetaLive()">${escapeHtml(group.passage || "")}</textarea>
          </label>
        </div>
      </div>
      
      <div style="text-align: center; padding: 30px; background: #fafafa; border-radius: 8px; border: 1.5px dashed var(--line);">
        <p style="color: var(--muted); font-size: 13px; font-weight: 500; margin-bottom: 14px;">Ngữ liệu này chưa có câu hỏi trắc nghiệm nào đi kèm.</p>
        <button type="button" class="button primary" onclick="window.addNewQuestionPill()">
          <i data-lucide="plus"></i> Thêm câu hỏi đầu tiên
        </button>
      </div>
    `;
    qForm.innerHTML = formHtml;
    if (window.lucide) window.lucide.createIcons();
    document.getElementById("preview-area").innerHTML = `<div style="padding: 40px; text-align: center; color: var(--muted);">Nhấn nút thêm câu hỏi con để bắt đầu biên soạn.</div>`;
  }

  // Toggle Collapse
  window.togglePassageCollapse = function (groupId) {
    var key = "tma_qb_passage_collapsed_" + groupId;
    var collapsed = localStorage.getItem(key) === "true";
    localStorage.setItem(key, collapsed ? "false" : "true");
    
    var group = getActiveGroup();
    var q = getActiveQuestion();
    loadQuestionToEditor(q, group);
  };

  // Sync Passage Live
  window.syncPassageMetaLive = function () {
    var group = getActiveGroup();
    if (group) {
      group.title = document.getElementById("g-title")?.value || "";
      group.passage = document.getElementById("g-passage")?.value || "";
      if (group.stimulus) group.stimulus.content = group.passage;
    }
  };

  // Render question tabs horizontally
  function renderQuestionPills(questions) {
    if (!Array.isArray(questions)) return "";
    var pillsHtml = "";
    
    questions.forEach(function (q, idx) {
      var isSelected = (selectedQuestionIdx === idx);
      var diffLabel = q.difficulty === 3 ? "Khó" : (q.difficulty === 2 ? "TB" : "Dễ");
      var diffClass = q.difficulty === 3 ? "level-3" : (q.difficulty === 2 ? "level-2" : "level-1");
      pillsHtml += `
        <button type="button" class="qb-pill-btn ${isSelected ? 'selected' : ''} ${diffClass}" onclick="window.selectQuestionPill(${idx})">
          Câu ${idx + 1} (${diffLabel})
        </button>
      `;
    });

    pillsHtml += `
      <button type="button" class="qb-pill-btn qb-pill-action" onclick="window.addNewQuestionPill()">
        <i data-lucide="plus" style="width: 14px; height: 14px; margin-right: 2px;"></i> Thêm Câu
      </button>
    `;

    if (questions.length > 0) {
      pillsHtml += `
        <button type="button" class="qb-pill-btn qb-pill-delete" onclick="window.deleteCurrentQuestionPill()" title="Xóa câu hỏi đang chọn">
          <i data-lucide="trash-2" style="width: 14px; height: 14px; margin-right: 2px;"></i> Xóa Câu
        </button>
      `;
    }

    return `<div class="qb-pills-bar">${pillsHtml}</div>`;
  }

  window.selectQuestionPill = function (idx) {
    selectedQuestionIdx = idx;
    var group = getActiveGroup();
    var q = getActiveQuestion();
    loadQuestionToEditor(q, group);
  };

  // Add new question through pills bar
  window.addNewQuestionPill = function () {
    var section = getSection(selectedSubject);
    if (!section) return;

    var newQ = {
      question_no: 1,
      question_type: "single_choice",
      question: "Nội dung câu hỏi con mới...",
      difficulty: 1,
      topic: selectedSubject === "math" ? "Toán học" : "Đọc hiểu",
      options: [
        { key: "A", text: "Phương án A" },
        { key: "B", text: "Phương án B" },
        { key: "C", text: "Phương án C" },
        { key: "D", text: "Phương án D" }
      ],
      correct_answer: "A",
      explanation: "",
      points: 1
    };

    if (selectedSubject === "math") {
      if (!Array.isArray(section.questions)) section.questions = [];
      newQ.question_no = section.questions.length + 1;
      section.questions.push(newQ);
      selectedQuestionIdx = section.questions.length - 1;
      selectedGroupId = null;
      loadQuestionToEditor(newQ);
    } else {
      var group = getActiveGroup();
      if (!group) {
        alert("Vui lòng chọn hoặc tạo một Ngữ liệu bài đọc trước.");
        return;
      }
      if (!Array.isArray(group.questions)) group.questions = [];
      newQ.question_no = group.questions.length + 1;
      group.questions.push(newQ);
      selectedQuestionIdx = group.questions.length - 1;
      loadQuestionToEditor(newQ, group);
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    showToast("✓ Đã thêm câu hỏi con mới!");
  };

  // Delete current question pill
  window.deleteCurrentQuestionPill = function () {
    if (selectedQuestionIdx === null) return;
    if (!confirm("Bạn có chắc chắn muốn xóa câu hỏi con này?")) return;

    var section = getSection(selectedSubject);
    if (!section) return;

    if (selectedSubject === "math") {
      section.questions.splice(selectedQuestionIdx, 1);
      section.questions.forEach((q, idx) => q.question_no = idx + 1);
      selectedQuestionIdx = section.questions.length > 0 ? 0 : null;
      var newQ = getActiveQuestion();
      loadQuestionToEditor(newQ || null);
    } else {
      var group = getActiveGroup();
      if (group) {
        group.questions.splice(selectedQuestionIdx, 1);
        group.questions.forEach((q, idx) => q.question_no = idx + 1);
        selectedQuestionIdx = group.questions.length > 0 ? 0 : null;
        loadQuestionToEditor(group.questions[0] || null, group);
      }
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    showToast("✓ Đã xóa câu hỏi!");
  };

  // Defensive rendering of question options / statements
  function populateTypeFields(q) {
    var container = document.getElementById("q-fields-container");
    if (!container) return;

    var qType = q.question_type || "single_choice";
    var opts = q.options || [];

    if (qType === "single_choice") {
      var optA = "";
      var optB = "";
      var optC = "";
      var optD = "";
      if (Array.isArray(opts)) {
        optA = (opts.find(o => o && o.key === "A")?.text || "Phương án A").trim();
        optB = (opts.find(o => o && o.key === "B")?.text || "Phương án B").trim();
        optC = (opts.find(o => o && o.key === "C")?.text || "Phương án C").trim();
        optD = (opts.find(o => o && o.key === "D")?.text || "Phương án D").trim();
      } else {
        optA = "Phương án A";
        optB = "Phương án B";
        optC = "Phương án C";
        optD = "Phương án D";
      }
      var corr = q.correct_answer || "A";

      container.innerHTML = `
        <span style="font-weight: 700; font-size: 11.5px; color: #344054; display: block; margin-bottom: 8px;">Các phương án lựa chọn và đáp án đúng</span>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <div class="option-field ${corr === 'A' ? 'is-correct' : ''}">
            <div class="option-badge">A</div>
            <input type="text" id="opt-A" value="${escapeHtml(optA)}" oninput="window.updateLivePreview()">
          </div>
          <div class="option-field ${corr === 'B' ? 'is-correct' : ''}">
            <div class="option-badge">B</div>
            <input type="text" id="opt-B" value="${escapeHtml(optB)}" oninput="window.updateLivePreview()">
          </div>
          <div class="option-field ${corr === 'C' ? 'is-correct' : ''}">
            <div class="option-badge">C</div>
            <input type="text" id="opt-C" value="${escapeHtml(optC)}" oninput="window.updateLivePreview()">
          </div>
          <div class="option-field ${corr === 'D' ? 'is-correct' : ''}">
            <div class="option-badge">D</div>
            <input type="text" id="opt-D" value="${escapeHtml(optD)}" oninput="window.updateLivePreview()">
          </div>
        </div>
        <label class="field" style="margin-top: 10px;">
          <span>Chọn đáp án đúng</span>
          <select id="opt-correct" onchange="window.updateOptCorrectDisplay()" style="height: 38px; border: 1px solid var(--line-strong); border-radius: 6px; background: white; padding: 0 8px; font-weight: 700;">
            <option value="A" ${corr === 'A' ? "selected" : ""}>Đáp án A</option>
            <option value="B" ${corr === 'B' ? "selected" : ""}>Đáp án B</option>
            <option value="C" ${corr === 'C' ? "selected" : ""}>Đáp án C</option>
            <option value="D" ${corr === 'D' ? "selected" : ""}>Đáp án D</option>
          </select>
        </label>
      `;
    } else if (qType === "true_false") {
      var stmts = Array.isArray(q.statements) ? q.statements : [];
      if (stmts.length === 0) {
        stmts = [
          { id: "a", text: "Mệnh đề a" },
          { id: "b", text: "Mệnh đề b" },
          { id: "c", text: "Mệnh đề c" },
          { id: "d", text: "Mệnh đề d" }
        ];
      }
      var corrObj = (q.correct_answer && typeof q.correct_answer === "object") ? q.correct_answer : { a: true, b: false, c: true, d: false };

      var stmtsHtml = "";
      stmts.forEach(function (st) {
        var isT = corrObj[st.id] === true;
        stmtsHtml += `
          <div style="display: flex; gap: 8px; align-items: center; border: 1px solid var(--line); border-radius: 6px; padding: 8px; background: #fafafa;">
            <span style="font-weight: 800; font-size: 11px; background: #e2e8f0; color: #475569; width: 22px; height: 22px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; text-transform: uppercase;">${escapeHtml(st.id)}</span>
            <input type="text" id="stmt-text-${escapeHtml(st.id)}" value="${escapeHtml(st.text || "")}" style="flex: 1; border: 1px solid var(--line-strong); border-radius: 5px; height: 32px; padding: 0 8px;" oninput="window.updateLivePreview()">
            <select id="stmt-corr-${escapeHtml(st.id)}" style="height: 32px; border: 1px solid var(--line-strong); border-radius: 5px; font-weight: 700; width: 76px;" onchange="window.updateLivePreview()">
              <option value="T" ${isT ? "selected" : ""}>ĐÚNG</option>
              <option value="F" ${!isT ? "selected" : ""}>SAI</option>
            </select>
          </div>
        `;
      });

      container.innerHTML = `
        <span style="font-weight: 700; font-size: 11.5px; color: #344054; display: block; margin-bottom: 8px;">Nhập các mệnh đề phát biểu và đáp án Đúng/Sai</span>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          ${stmtsHtml}
        </div>
      `;
    } else if (qType === "numeric_answer") {
      var numCorr = q.correct_answer || "";
      var tol = q.tolerance || 0;
      container.innerHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <label class="field">
            <span>Đáp án số đúng</span>
            <input type="number" id="num-corr" step="any" value="${escapeHtml(numCorr)}" oninput="window.updateLivePreview()">
          </label>
          <label class="field">
            <span>Sai số cho phép (Tolerance)</span>
            <input type="number" id="num-tol" step="any" value="${escapeHtml(tol)}" oninput="window.updateLivePreview()">
          </label>
        </div>
      `;
    } else if (qType === "fill_blank") {
      var corrStr = "";
      if (typeof q.correct_answer === "object" && q.correct_answer !== null) {
        var pairs = [];
        for (var k in q.correct_answer) {
          pairs.push(k + "=" + q.correct_answer[k]);
        }
        corrStr = pairs.join(" | ");
      } else {
        corrStr = String(q.correct_answer || "");
      }
      container.innerHTML = `
        <label class="field">
          <span>Đáp án điền khuyết (Ngăn cách nhiều ô bằng dấu gạch đứng |)</span>
          <input type="text" id="fill-corr" value="${escapeHtml(corrStr)}" placeholder="Ví dụ: o1=phân số | o2=đạo hàm" oninput="window.updateLivePreview()">
        </label>
      `;
    } else if (qType === "drag_drop") {
      var itemsArr = q.items || [];
      var itemsStr = itemsArr.map(it => it.text).join(" | ");
      
      var corrStr = "";
      if (typeof q.correct_answer === "object" && q.correct_answer !== null) {
        var pairs = [];
        for (var k in q.correct_answer) {
          pairs.push(k + "=" + q.correct_answer[k]);
        }
        corrStr = pairs.join(" | ");
      } else {
        corrStr = String(q.correct_answer || "");
      }

      container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <label class="field">
            <span>Danh sách nhãn kéo thả (phân cách bằng dấu gạch đứng |)</span>
            <input type="text" id="drag-items" value="${escapeHtml(itemsStr)}" placeholder="Ví dụ: điện năng | hóa năng | cơ năng" oninput="window.updateLivePreview()">
          </label>
          <label class="field">
            <span>Đáp án ghép nối (dạng o1=i1 | o2=i2...)</span>
            <input type="text" id="drag-corr" value="${escapeHtml(corrStr)}" placeholder="Ví dụ: o1=item1 | o2=item2" oninput="window.updateLivePreview()">
          </label>
        </div>
      `;
    }
  }

  // Update correct option highlights
  window.updateOptCorrectDisplay = function () {
    var val = document.getElementById("opt-correct")?.value;
    document.querySelectorAll(".option-field").forEach(function (f) {
      f.classList.remove("is-correct");
    });
    if (val) {
      var targetInput = document.getElementById("opt-" + val);
      if (targetInput) {
        targetInput.parentElement.classList.add("is-correct");
      }
    }
    window.updateLivePreview();
  };

  // Live preview math rendering
  window.updateLivePreview = function () {
    var previewEl = document.getElementById("preview-area");
    if (!previewEl) return;

    var selectedQ = collectFormQuestion();
    if (!selectedQ) return;

    if (selectedSubject === "math") {
      // Single Math question preview (using renderQuestionTo)
      previewEl.innerHTML = "";
      
      var qRow = document.createElement("div");
      qRow.className = "split-question-row";
      qRow.style.cssText = "padding: 16px 20px; border: 1.5px solid #3b82f6; border-radius: 8px; background: #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.05);";
      
      var qNumBox = document.createElement("div");
      qNumBox.className = "split-q-num-box";
      qNumBox.style.cssText = "background-color: #3b82f6; color: #ffffff;";
      qNumBox.textContent = selectedQ.question_no || 1;
      qRow.appendChild(qNumBox);
      
      var qMiddle = document.createElement("div");
      qMiddle.className = "split-q-middle";
      qMiddle.style.cssText = "flex: 1; min-width: 0;";
      
      var qBody = document.createElement("div");
      qBody.className = "question-body";
      qBody.id = "q-body-preview-math";
      qMiddle.appendChild(qBody);
      
      var qAns = document.createElement("div");
      qAns.className = "answer-area";
      qAns.id = "q-ans-preview-math";
      qMiddle.appendChild(qAns);
      
      qRow.appendChild(qMiddle);
      
      var qActionBox = document.createElement("div");
      qActionBox.className = "split-q-action-box";
      var qBookmarkBtn = document.createElement("button");
      qBookmarkBtn.type = "button";
      qBookmarkBtn.className = "bookmark-button";
      qBookmarkBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
          <path fill="currentColor" d="m19 18 2 1V3c0-1.1-.9-2-2-2H8.99C7.89 1 7 1.9 7 3h10c1.1 0 2 .9 2 2zM15 5H5c-1.1 0-2 .9-2 2v16l7-3 7 3V7c0-1.1-.9-2-2-2"></path>
        </svg>
      `;
      qActionBox.appendChild(qBookmarkBtn);
      qRow.appendChild(qActionBox);
      
      previewEl.appendChild(qRow);
      
      if (window.renderQuestionTo) {
        var previewAns = prepareSavedAnswerForPreview(selectedQ);
        window.renderQuestionTo(selectedQ, previewAns, null, qBody, qAns, { showSolution: false });
      }

      // Append solution explanation if present
      if (selectedQ.explanation && selectedQ.explanation.trim()) {
        var expDiv = document.createElement("div");
        expDiv.style.cssText = "margin-top: 16px; border-top: 1.5px dashed var(--line-strong); padding-top: 16px;";
        expDiv.innerHTML = `
          <h5 style="margin: 0 0 8px; font-size: 13.5px; font-weight: 800; color: var(--green); display: flex; align-items: center; gap: 4px;">
            💡 Lời giải chi tiết:
          </h5>
          <div style="font-size: 13.5px; line-height: 1.7; color: #475569;">
            ${safeHtml(selectedQ.explanation.replace(/\n/g, "<br>"))}
          </div>
        `;
        qMiddle.appendChild(expDiv);
      }
    } else {
      // Grouped Scrolling View for Reading and Science
      var group = getActiveGroup();
      if (!group) return;

      previewEl.innerHTML = "";

      // 1. Render the passage stimulus at the top
      if (group.passage) {
        var passageCard = document.createElement("div");
        passageCard.className = "stimulus-card";
        passageCard.style.cssText = "margin-bottom: 24px; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.02);";
        
        var passageTitle = document.createElement("h3");
        passageTitle.style.cssText = "text-align: center; font-weight: 700; font-size: 17px; margin: 0 0 16px; color: #0f172a; line-height: 1.4;";
        passageTitle.textContent = group.title || "Chưa đặt tên";
        passageCard.appendChild(passageTitle);
        
        var passageBody = document.createElement("div");
        passageBody.className = "passage-body";
        passageBody.style.cssText = "font-size: 14.5px; line-height: 1.8; color: #334155; max-height: 400px; overflow-y: auto; padding-right: 8px;";
        
        // Custom image url resolver inside the HTML string to fetch CDN assets correctly
        var passageHtml = group.passage || "";
        var isLocalFile = (window.location.protocol === "file:");
        passageHtml = passageHtml.replace(/<img\s+([^>]*\s+)?src=(["'])([^"\'\s]+)\2/gi, function(match, prefix, quote, src) {
          var newSrc = src;
          if (src.indexOf("http://") !== 0 && src.indexOf("https://") !== 0 && src.indexOf("data:") !== 0) {
            if (isLocalFile) {
              newSrc = src.indexOf("assets/") === 0 ? src : "assets/" + src;
            } else {
              newSrc = src.indexOf("assets/") === 0 ? "https://assets.tmastudy.io.vn/" + src : "https://assets.tmastudy.io.vn/assets/" + src;
            }
          }
          return '<img ' + (prefix || '') + 'src=' + quote + newSrc + quote;
        });

        passageBody.innerHTML = safeHtml(passageHtml);
        passageCard.appendChild(passageBody);
        previewEl.appendChild(passageCard);
        
        var hr = document.createElement("hr");
        hr.style.cssText = "border: none; border-top: 2px dashed #cbd5e1; margin: 24px 0;";
        previewEl.appendChild(hr);
      }

      // 2. Render all sub-questions of the passage group stacked vertically
      var tempQuestions = (group.questions || []).map((origQ, idx) => {
        if (idx === selectedQuestionIdx) {
          return selectedQ; // Use current live unsaved state from form inputs
        }
        return origQ;
      });

      tempQuestions.forEach((q, idx) => {
        var qRow = document.createElement("div");
        qRow.className = "split-question-row";
        
        // Active sub-question has border highlight
        var isActive = (idx === selectedQuestionIdx);
        qRow.style.cssText = `
          padding: 16px 20px; 
          border: 1.5px solid ${isActive ? '#3b82f6' : '#e2e8f0'}; 
          border-radius: 8px; 
          background: #ffffff; 
          margin-bottom: 24px; 
          box-shadow: ${isActive ? '0 4px 12px rgba(59,130,246,0.08)' : '0 1px 3px rgba(0,0,0,0.02)'};
          transition: all 0.2s ease;
        `;
        
        var qNumBox = document.createElement("div");
        qNumBox.className = "split-q-num-box";
        if (isActive) {
          qNumBox.style.cssText = "background-color: #3b82f6; color: #ffffff;";
        }
        qNumBox.textContent = q.question_no || (idx + 1);
        qRow.appendChild(qNumBox);
        
        var qMiddle = document.createElement("div");
        qMiddle.className = "split-q-middle";
        qMiddle.style.cssText = "flex: 1; min-width: 0;";
        
        var qBody = document.createElement("div");
        qBody.className = "question-body";
        qBody.id = "q-body-preview-" + idx;
        qMiddle.appendChild(qBody);
        
        var qAns = document.createElement("div");
        qAns.className = "answer-area";
        qAns.id = "q-ans-preview-" + idx;
        qMiddle.appendChild(qAns);
        
        qRow.appendChild(qMiddle);
        
        var qActionBox = document.createElement("div");
        qActionBox.className = "split-q-action-box";
        var qBookmarkBtn = document.createElement("button");
        qBookmarkBtn.type = "button";
        qBookmarkBtn.className = "bookmark-button";
        qBookmarkBtn.innerHTML = `
          <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
            <path fill="currentColor" d="m19 18 2 1V3c0-1.1-.9-2-2-2H8.99C7.89 1 7 1.9 7 3h10c1.1 0 2 .9 2 2zM15 5H5c-1.1 0-2 .9-2 2v16l7-3 7 3V7c0-1.1-.9-2-2-2"></path>
          </svg>
        `;
        qActionBox.appendChild(qBookmarkBtn);
        qRow.appendChild(qActionBox);
        
        previewEl.appendChild(qRow);
        
        if (window.renderQuestionTo) {
          var previewAns = prepareSavedAnswerForPreview(q);
          window.renderQuestionTo(q, previewAns, null, qBody, qAns, { showSolution: false });
        }

        // Render explanation for this question
        if (q.explanation && q.explanation.trim()) {
          var expDiv = document.createElement("div");
          expDiv.style.cssText = "margin-top: 16px; border-top: 1.5px dashed var(--line-strong); padding-top: 16px;";
          expDiv.innerHTML = `
            <h5 style="margin: 0 0 8px; font-size: 13.5px; font-weight: 800; color: var(--green); display: flex; align-items: center; gap: 4px;">
              💡 Lời giải chi tiết:
            </h5>
            <div style="font-size: 13.5px; line-height: 1.7; color: #475569;">
              ${safeHtml(q.explanation.replace(/\n/g, "<br>"))}
            </div>
          `;
          qMiddle.appendChild(expDiv);
        }
      });
    }

    triggerMathJax();
    initLiveEditing();
  };

  function initLiveEditing() {
    var previewEl = document.getElementById("preview-area");
    if (!previewEl) return;

    // 1. Passage body editing in place
    var passageBody = previewEl.querySelector(".passage-body");
    if (passageBody) {
      passageBody.contentEditable = "true";
      passageBody.title = "Nhấp chuột để sửa văn bản trực tiếp";

      // On focus, temporarily restore raw LaTeX / HTML source for editing
      passageBody.addEventListener("focus", function () {
        var textarea = document.getElementById("g-passage");
        if (textarea) {
          passageBody.innerHTML = safeHtml(textarea.value);
        }
      });

      // On input, sync raw changes to the left textarea
      passageBody.addEventListener("input", function () {
        var textarea = document.getElementById("g-passage");
        if (textarea) {
          textarea.value = passageBody.innerHTML;
          window.syncPassageMetaLive();
        }
      });

      // On blur, re-trigger full live preview to compile math symbols
      passageBody.addEventListener("blur", function () {
        window.updateLivePreview();
      });
    }

    // 2. Active question prompt editing in place
    var activeRow = previewEl.querySelectorAll(".split-question-row")[selectedQuestionIdx];
    if (activeRow) {
      var qBody = activeRow.querySelector(".question-body");
      if (qBody) {
        qBody.contentEditable = "true";
        qBody.title = "Nhấp chuột để sửa câu hỏi trực tiếp";

        // On focus, temporarily restore raw LaTeX for editing
        qBody.addEventListener("focus", function () {
          var textarea = document.getElementById("q-text");
          if (textarea) {
            qBody.innerHTML = safeHtml(textarea.value);
          }
        });

        // On input, sync raw changes to the left textarea
        qBody.addEventListener("input", function () {
          var textarea = document.getElementById("q-text");
          if (textarea) {
            textarea.value = qBody.innerHTML;
          }
        });

        // On blur, re-render to compile math symbols
        qBody.addEventListener("blur", function () {
          window.updateLivePreview();
        });
      }
    }

    // 3. Image Click Resize Overlay
    previewEl.querySelectorAll("img").forEach(function (img) {
      img.style.cursor = "pointer";
      img.title = "Click để điều chỉnh kích thước ảnh";
      
      img.addEventListener("click", function (e) {
        e.stopPropagation();
        
        // Remove existing overlay if any
        var oldOverlay = document.getElementById("tma-img-resize-ctrl");
        if (oldOverlay) oldOverlay.remove();
        
        // Create new overlay
        var ctrl = document.createElement("div");
        ctrl.id = "tma-img-resize-ctrl";
        ctrl.style.cssText = "position: absolute; display: flex; gap: 8px; background: #0f172a; padding: 6px 10px; border-radius: 8px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -2px rgba(0,0,0,0.05); z-index: 9999; align-items: center; border: 1px solid #334155; color: white; font-family: Inter, sans-serif; font-size: 12px; font-weight: 600;";
        
        // Buttons
        var btnDec = document.createElement("button");
        btnDec.type = "button";
        btnDec.textContent = "Co lại ( - )";
        btnDec.style.cssText = "background: #1e293b; border: 1px solid #475569; color: white; border-radius: 4px; padding: 3px 8px; cursor: pointer; font-size: 11px;";
        
        var labelWidth = document.createElement("span");
        var initialWidth = img.getAttribute("width") || img.style.width || img.width || "100%";
        labelWidth.textContent = initialWidth;
        labelWidth.style.cssText = "margin: 0 4px; color: #94a3b8;";
        
        var btnInc = document.createElement("button");
        btnInc.type = "button";
        btnInc.textContent = "Giãn ra ( + )";
        btnInc.style.cssText = "background: #1e293b; border: 1px solid #475569; color: white; border-radius: 4px; padding: 3px 8px; cursor: pointer; font-size: 11px;";

        var btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.textContent = "Xóa ảnh";
        btnDel.style.cssText = "background: #bd2632; border: 1px solid #bd2632; color: white; border-radius: 4px; padding: 3px 8px; cursor: pointer; font-size: 11px; margin-left: 8px;";
        
        ctrl.appendChild(btnDec);
        ctrl.appendChild(labelWidth);
        ctrl.appendChild(btnInc);
        ctrl.appendChild(btnDel);
        
        // Positioning
        previewEl.appendChild(ctrl);
        var rect = img.getBoundingClientRect();
        var containerRect = previewEl.getBoundingClientRect();
        var top = rect.top - containerRect.top + previewEl.scrollTop - 44;
        var left = rect.left - containerRect.left + (rect.width / 2) - 120;
        
        ctrl.style.top = top + "px";
        ctrl.style.left = Math.max(10, left) + "px";
        
        // Functions
        function triggerParentSync() {
          var parentEditable = img.closest("[contenteditable='true']");
          if (parentEditable) {
            var event = new Event("input", { bubbles: true });
            parentEditable.dispatchEvent(event);
          }
        }
        
        btnDec.addEventListener("click", function (ev) {
          ev.stopPropagation();
          var widthStr = img.getAttribute("width") || img.style.width || "100%";
          var isPercent = widthStr.includes("%");
          var val = parseInt(widthStr, 10) || 100;
          
          if (isPercent) {
            val = Math.max(10, val - 10);
            img.setAttribute("width", val + "%");
            img.style.width = val + "%";
          } else {
            val = Math.max(50, val - 50);
            img.setAttribute("width", val + "");
            img.style.width = val + "px";
          }
          labelWidth.textContent = val + (isPercent ? "%" : "px");
          triggerParentSync();
        });
        
        btnInc.addEventListener("click", function (ev) {
          ev.stopPropagation();
          var widthStr = img.getAttribute("width") || img.style.width || "100%";
          var isPercent = widthStr.includes("%");
          var val = parseInt(widthStr, 10) || 100;
          
          if (isPercent) {
            val = Math.min(100, val + 10);
            img.setAttribute("width", val + "%");
            img.style.width = val + "%";
          } else {
            val = Math.min(1200, val + 50);
            img.setAttribute("width", val + "");
            img.style.width = val + "px";
          }
          labelWidth.textContent = val + (isPercent ? "%" : "px");
          triggerParentSync();
        });
        
        btnDel.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (confirm("Bạn có chắc chắn muốn xóa ảnh này khỏi nội dung?")) {
            var parent = img.parentNode;
            img.remove();
            if (parent) {
              var event = new Event("input", { bubbles: true });
              parent.dispatchEvent(event);
            }
            ctrl.remove();
          }
        });
      });
    });

    // Dismiss overlay on clicking anywhere else
    document.addEventListener("click", function (e) {
      var ctrl = document.getElementById("tma-img-resize-ctrl");
      if (ctrl && !ctrl.contains(e.target)) {
        ctrl.remove();
      }
    }, { once: true });
  }

  function prepareSavedAnswerForPreview(q) {
    var qType = q.question_type || q.type;
    var corr = q.correct_answer;
    if (!corr) return null;

    if (qType === "single_choice" || qType === "numeric_answer") {
      return corr; // Keep as string/number
    }

    if (qType === "true_false") {
      if (typeof corr === "object") return corr;
      var obj = {};
      if (typeof corr === "string") {
        corr.split("|").forEach(function (part) {
          var sub = part.split("=");
          if (sub.length === 2) {
            var k = sub[0].trim();
            var v = sub[1].trim().toLowerCase();
            obj[k] = (v === "t" || v === "true" || v === "1");
          }
        });
        return obj;
      }
      return corr;
    }

    if (qType === "fill_blank" || qType === "drag_drop") {
      if (typeof corr === "object") return corr;
      var obj = {};
      if (typeof corr === "string") {
        if (corr.indexOf("=") !== -1) {
          corr.split("|").forEach(function (part) {
            var sub = part.split("=");
            if (sub.length === 2) {
              obj[sub[0].trim()] = sub[1].trim();
            }
          });
          return obj;
        } else {
          return corr;
        }
      }
      return corr;
    }

    return corr;
  };

  // Question Image Control Helpers
  window.handleQuestionImageUpload = async function (files) {
    if (!files || files.length === 0) return;
    var file = files[0];
    var reader = new FileReader();
    reader.onload = async function (e) {
      var dataUrl = e.target.result;
      var finalUrl = dataUrl;
      if (window.TMAR2 && typeof window.TMAR2.upload === "function") {
        try {
          var fileName = "user_q_" + Date.now() + "_" + Math.random().toString(36).substr(2, 6) + ".webp";
          var objectKey = "data/exams/images/" + fileName;
          var res = await window.TMAR2.upload(objectKey, file, file.type || "image/webp");
          if (res && res.url) finalUrl = res.url;
        } catch (err) {
          console.warn("Upload image error:", err);
        }
      }
      var input = document.getElementById("q-image-url");
      if (input) input.value = finalUrl;
      var thumb = document.getElementById("q-image-thumb");
      var thumbContainer = document.getElementById("q-image-thumb-container");
      var removeBtn = document.getElementById("q-image-remove-btn");
      if (thumb) thumb.src = finalUrl;
      if (thumbContainer) thumbContainer.style.display = "block";
      if (removeBtn) removeBtn.style.display = "inline-flex";
      window.updateLivePreview();
    };
    reader.readAsDataURL(file);
  };

  window.removeQuestionImage = function () {
    var input = document.getElementById("q-image-url");
    if (input) input.value = "";
    var thumbContainer = document.getElementById("q-image-thumb-container");
    var removeBtn = document.getElementById("q-image-remove-btn");
    if (thumbContainer) thumbContainer.style.display = "none";
    if (removeBtn) removeBtn.style.display = "none";
    window.updateLivePreview();
  };

  window.onQuestionImageUrlChange = function () {
    var input = document.getElementById("q-image-url");
    var url = (input ? input.value : "").trim();
    var thumb = document.getElementById("q-image-thumb");
    var thumbContainer = document.getElementById("q-image-thumb-container");
    var removeBtn = document.getElementById("q-image-remove-btn");
    if (url) {
      if (thumb) thumb.src = url;
      if (thumbContainer) thumbContainer.style.display = "block";
      if (removeBtn) removeBtn.style.display = "inline-flex";
    } else {
      if (thumbContainer) thumbContainer.style.display = "none";
      if (removeBtn) removeBtn.style.display = "none";
    }
    window.updateLivePreview();
  };

  window.onQuestionImageWidthChange = function (val) {
    var lbl = document.getElementById("q-image-width-val");
    if (lbl) lbl.textContent = val + "%";
    window.updateLivePreview();
  };

  // Visual Cropper Engine
  window.qbExamSourcePages = window.qbExamSourcePages || [];
  var vcActivePageIndex = 0;
  var vcCurrentCrop = { x: 50, y: 50, w: 200, h: 150 };
  var vcIsInteracting = false;
  var vcDragMode = null; // "move" | "draw" | "resize"
  var vcActiveHandle = null;
  var vcDragStart = { x: 0, y: 0 };
  var vcInitialBox = { x: 0, y: 0, w: 0, h: 0 };

  window.openVisualCropper = function (requestedPageIdx) {
    var modal = document.getElementById("modal-visual-cropper");
    if (!modal) return;
    modal.style.display = "flex";

    var q = getActiveQuestion();
    var badge = document.getElementById("vc-question-badge");
    if (badge && q) {
      badge.textContent = "Đang cắt cho: Câu " + (q.question_no || (selectedQuestionIdx !== null ? selectedQuestionIdx + 1 : 1));
    }

    var emptyPrompt = document.getElementById("vc-empty-prompt");
    var stage = document.getElementById("vc-stage");

    if (!window.qbExamSourcePages || window.qbExamSourcePages.length === 0) {
      if (emptyPrompt) emptyPrompt.style.display = "block";
      if (stage) stage.style.display = "none";
      return;
    }

    if (emptyPrompt) emptyPrompt.style.display = "none";
    if (stage) stage.style.display = "inline-block";

    // Populate page select dropdown
    var pageSelect = document.getElementById("vc-page-select");
    if (pageSelect) {
      pageSelect.innerHTML = "";
      window.qbExamSourcePages.forEach(function (p, idx) {
        var opt = document.createElement("option");
        opt.value = idx;
        opt.textContent = p.label || ("Trang " + (idx + 1));
        pageSelect.appendChild(opt);
      });
    }

    var pageIdx = (requestedPageIdx !== undefined && requestedPageIdx !== null) ? Number(requestedPageIdx) : (q && q._source_page_idx !== undefined ? q._source_page_idx : 0);
    if (pageIdx < 0 || pageIdx >= window.qbExamSourcePages.length) pageIdx = 0;
    vcActivePageIndex = pageIdx;
    if (pageSelect) pageSelect.value = String(pageIdx);

    renderVisualCropCanvas(pageIdx);
    initVisualCropInteractions();
    if (window.lucide) window.lucide.createIcons();
  };

  window.closeVisualCropper = function () {
    var modal = document.getElementById("modal-visual-cropper");
    if (modal) modal.style.display = "none";
  };

  window.onVisualCropPageChange = function (val) {
    vcActivePageIndex = Number(val) || 0;
    renderVisualCropCanvas(vcActivePageIndex);
  };

  function renderVisualCropCanvas(pageIdx) {
    var pageItem = window.qbExamSourcePages[pageIdx];
    if (!pageItem || !pageItem.canvas) return;

    var targetCanvas = document.getElementById("vc-page-canvas");
    var stage = document.getElementById("vc-stage");
    if (!targetCanvas || !stage) return;

    var srcCanvas = pageItem.canvas;
    targetCanvas.width = srcCanvas.width;
    targetCanvas.height = srcCanvas.height;
    var ctx = targetCanvas.getContext("2d");
    ctx.drawImage(srcCanvas, 0, 0);

    var q = getActiveQuestion();
    var cropBoxEl = document.getElementById("vc-crop-box");
    if (!cropBoxEl) return;

    if (q && q.image_box) {
      var norm = normalizeBoundingBox(q.image_box, srcCanvas.width, srcCanvas.height);
      if (norm) {
        vcCurrentCrop = { x: norm.x0, y: norm.y0, w: norm.width, h: norm.height };
      } else {
        vcCurrentCrop = {
          x: Math.round(srcCanvas.width * 0.15),
          y: Math.round(srcCanvas.height * 0.15),
          w: Math.round(srcCanvas.width * 0.4),
          h: Math.round(srcCanvas.height * 0.25)
        };
      }
    } else {
      vcCurrentCrop = {
        x: Math.round(srcCanvas.width * 0.15),
        y: Math.round(srcCanvas.height * 0.15),
        w: Math.round(srcCanvas.width * 0.4),
        h: Math.round(srcCanvas.height * 0.25)
      };
    }

    updateCropBoxDOM();
    updateCropPreview();
  }

  function updateCropBoxDOM() {
    var cropBoxEl = document.getElementById("vc-crop-box");
    var targetCanvas = document.getElementById("vc-page-canvas");
    if (!cropBoxEl || !targetCanvas) return;

    vcCurrentCrop.x = Math.max(0, Math.min(targetCanvas.width - 20, vcCurrentCrop.x));
    vcCurrentCrop.y = Math.max(0, Math.min(targetCanvas.height - 20, vcCurrentCrop.y));
    vcCurrentCrop.w = Math.max(20, Math.min(targetCanvas.width - vcCurrentCrop.x, vcCurrentCrop.w));
    vcCurrentCrop.h = Math.max(20, Math.min(targetCanvas.height - vcCurrentCrop.y, vcCurrentCrop.h));

    cropBoxEl.style.display = "block";
    cropBoxEl.style.left = vcCurrentCrop.x + "px";
    cropBoxEl.style.top = vcCurrentCrop.y + "px";
    cropBoxEl.style.width = vcCurrentCrop.w + "px";
    cropBoxEl.style.height = vcCurrentCrop.h + "px";

    var badge = document.getElementById("vc-dim-badge");
    if (badge) {
      badge.textContent = "Kích thước: " + Math.round(vcCurrentCrop.w) + " × " + Math.round(vcCurrentCrop.h) + " px";
    }
  }

  function updateCropPreview() {
    var targetCanvas = document.getElementById("vc-page-canvas");
    var thumb = document.getElementById("vc-mini-thumb");
    if (!targetCanvas || !thumb || vcCurrentCrop.w < 10 || vcCurrentCrop.h < 10) return;

    var tempCanvas = document.createElement("canvas");
    tempCanvas.width = vcCurrentCrop.w;
    tempCanvas.height = vcCurrentCrop.h;
    var ctx = tempCanvas.getContext("2d");
    ctx.drawImage(targetCanvas, vcCurrentCrop.x, vcCurrentCrop.y, vcCurrentCrop.w, vcCurrentCrop.h, 0, 0, vcCurrentCrop.w, vcCurrentCrop.h);
    thumb.src = tempCanvas.toDataURL("image/webp", 0.7);
  }

  function initVisualCropInteractions() {
    var stage = document.getElementById("vc-stage");
    var cropBox = document.getElementById("vc-crop-box");
    var canvas = document.getElementById("vc-page-canvas");
    if (!stage || stage._cropBound) return;
    stage._cropBound = true;

    function getCanvasCoords(e) {
      var rect = canvas.getBoundingClientRect();
      var scaleX = canvas.width / rect.width;
      var scaleY = canvas.height / rect.height;
      var clientX = e.clientX || (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      var clientY = e.clientY || (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
      };
    }

    stage.addEventListener("mousedown", onPointerDown);
    stage.addEventListener("touchstart", onPointerDown, { passive: false });

    function onPointerDown(e) {
      var target = e.target;
      var coords = getCanvasCoords(e);
      vcDragStart = { x: coords.x, y: coords.y };
      vcInitialBox = { x: vcCurrentCrop.x, y: vcCurrentCrop.y, w: vcCurrentCrop.w, h: vcCurrentCrop.h };

      if (target.classList && target.classList.contains("vc-handle")) {
        vcDragMode = "resize";
        vcActiveHandle = target.dataset.handle;
        vcIsInteracting = true;
        e.preventDefault();
      } else if (target === cropBox) {
        vcDragMode = "move";
        vcIsInteracting = true;
        e.preventDefault();
      } else if (target === canvas) {
        vcDragMode = "draw";
        vcCurrentCrop = { x: coords.x, y: coords.y, w: 10, h: 10 };
        vcIsInteracting = true;
        updateCropBoxDOM();
        e.preventDefault();
      }
    }

    window.addEventListener("mousemove", onPointerMove);
    window.addEventListener("touchmove", onPointerMove, { passive: false });

    function onPointerMove(e) {
      if (!vcIsInteracting) return;
      var coords = getCanvasCoords(e);
      var dx = coords.x - vcDragStart.x;
      var dy = coords.y - vcDragStart.y;

      if (vcDragMode === "move") {
        vcCurrentCrop.x = vcInitialBox.x + dx;
        vcCurrentCrop.y = vcInitialBox.y + dy;
      } else if (vcDragMode === "draw") {
        var x0 = Math.min(vcDragStart.x, coords.x);
        var y0 = Math.min(vcDragStart.y, coords.y);
        var w = Math.abs(coords.x - vcDragStart.x);
        var h = Math.abs(coords.y - vcDragStart.y);
        vcCurrentCrop = { x: x0, y: y0, w: Math.max(15, w), h: Math.max(15, h) };
      } else if (vcDragMode === "resize") {
        var hdl = vcActiveHandle;
        var newX = vcInitialBox.x;
        var newY = vcInitialBox.y;
        var newW = vcInitialBox.w;
        var newH = vcInitialBox.h;

        if (hdl.includes("e")) newW = Math.max(20, vcInitialBox.w + dx);
        if (hdl.includes("s")) newH = Math.max(20, vcInitialBox.h + dy);
        if (hdl.includes("w")) {
          var clampedDx = Math.min(dx, vcInitialBox.w - 20);
          newX = vcInitialBox.x + clampedDx;
          newW = vcInitialBox.w - clampedDx;
        }
        if (hdl.includes("n")) {
          var clampedDy = Math.min(dy, vcInitialBox.h - 20);
          newY = vcInitialBox.y + clampedDy;
          newH = vcInitialBox.h - clampedDy;
        }
        vcCurrentCrop = { x: newX, y: newY, w: newW, h: newH };
      }

      updateCropBoxDOM();
    }

    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("touchend", onPointerUp);

    function onPointerUp() {
      if (vcIsInteracting) {
        vcIsInteracting = false;
        vcDragMode = null;
        vcActiveHandle = null;
        updateCropBoxDOM();
        updateCropPreview();
      }
    }
  }

  window.visualCropResetBox = function () {
    var targetCanvas = document.getElementById("vc-page-canvas");
    if (!targetCanvas) return;
    vcCurrentCrop = {
      x: Math.round(targetCanvas.width * 0.15),
      y: Math.round(targetCanvas.height * 0.15),
      w: Math.round(targetCanvas.width * 0.4),
      h: Math.round(targetCanvas.height * 0.25)
    };
    updateCropBoxDOM();
    updateCropPreview();
  };

  window.visualCropAutoSnap = function () {
    var targetCanvas = document.getElementById("vc-page-canvas");
    if (!targetCanvas) return;
    var rawBox = {
      x0: vcCurrentCrop.x,
      y0: vcCurrentCrop.y,
      x1: vcCurrentCrop.x + vcCurrentCrop.w,
      y1: vcCurrentCrop.y + vcCurrentCrop.h,
      width: vcCurrentCrop.w,
      height: vcCurrentCrop.h
    };
    var refined = refineDiagramCropBox(targetCanvas, rawBox);
    if (refined) {
      vcCurrentCrop = {
        x: refined.x0,
        y: refined.y0,
        w: refined.width,
        h: refined.height
      };
      updateCropBoxDOM();
      updateCropPreview();
      showToast("✓ Đã tự động căn chỉnh mép sát hình vẽ!");
    }
  };

  window.applyVisualCropToQuestion = async function () {
    var targetCanvas = document.getElementById("vc-page-canvas");
    if (!targetCanvas || vcCurrentCrop.w < 15 || vcCurrentCrop.h < 15) {
      window.alert("Vui lòng khoanh vùng hình vẽ hợp lệ trước khi áp dụng.");
      return;
    }

    var cropCanvas = document.createElement("canvas");
    cropCanvas.width = vcCurrentCrop.w;
    cropCanvas.height = vcCurrentCrop.h;
    var ctx = cropCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, vcCurrentCrop.w, vcCurrentCrop.h);
    ctx.drawImage(
      targetCanvas,
      vcCurrentCrop.x, vcCurrentCrop.y, vcCurrentCrop.w, vcCurrentCrop.h,
      0, 0, vcCurrentCrop.w, vcCurrentCrop.h
    );

    var blob = await new Promise(function (res) {
      cropCanvas.toBlob(res, "image/webp", 0.92);
    });

    var finalUrl = "";
    if (window.TMAR2 && typeof window.TMAR2.upload === "function") {
      try {
        var fileName = "vcrop_" + Date.now() + "_" + Math.random().toString(36).substr(2, 6) + ".webp";
        var objectKey = "data/exams/images/" + fileName;
        var r2Res = await window.TMAR2.upload(objectKey, blob, "image/webp");
        finalUrl = r2Res.url || (window.TMAR2.publicUrl ? window.TMAR2.publicUrl(objectKey) : "");
      } catch (err) {
        console.warn("Upload R2 error, fallback to DataURL:", err);
      }
    }
    if (!finalUrl) {
      finalUrl = cropCanvas.toDataURL("image/webp", 0.85);
    }

    var q = getActiveQuestion();
    if (q) {
      q.image_url = finalUrl;
      q.has_image = true;
      q._source_page_idx = vcActivePageIndex;
      q.image_box = [
        Math.round((vcCurrentCrop.y / targetCanvas.height) * 1000),
        Math.round((vcCurrentCrop.x / targetCanvas.width) * 1000),
        Math.round(((vcCurrentCrop.y + vcCurrentCrop.h) / targetCanvas.height) * 1000),
        Math.round(((vcCurrentCrop.x + vcCurrentCrop.w) / targetCanvas.width) * 1000)
      ];
    }

    var input = document.getElementById("q-image-url");
    if (input) input.value = finalUrl;
    var thumb = document.getElementById("q-image-thumb");
    var thumbContainer = document.getElementById("q-image-thumb-container");
    var removeBtn = document.getElementById("q-image-remove-btn");
    if (thumb) thumb.src = finalUrl;
    if (thumbContainer) thumbContainer.style.display = "block";
    if (removeBtn) removeBtn.style.display = "inline-flex";

    window.updateLivePreview();
    window.closeVisualCropper();
    showToast("✓ Đã cắt và cập nhật hình vẽ vào câu hỏi thành công!");
  };

  window.handleVisualCropFileUpload = async function (files) {
    if (!files || files.length === 0) return;
    var file = files[0];
    var isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (isPdf) {
      var pdfLib = await loadPdfJsLib();
      var arrayBuffer = await new Promise(function(res, rej) {
        var reader = new FileReader();
        reader.onload = function(e) { res(e.target.result); };
        reader.onerror = rej;
        reader.readAsArrayBuffer(file);
      });
      var pdfDoc = await pdfLib.getDocument({ data: arrayBuffer }).promise;
      var numPages = pdfDoc.numPages;
      window.qbExamSourcePages = [];
      for (var p = 1; p <= numPages; p++) {
        var page = await pdfDoc.getPage(p);
        var viewport = page.getViewport({ scale: 2.0 });
        var cv = document.createElement("canvas");
        cv.width = viewport.width;
        cv.height = viewport.height;
        var ctx = cv.getContext("2d");
        await page.render({ canvasContext: ctx, viewport: viewport }).promise;
        window.qbExamSourcePages.push({
          canvas: cv,
          label: file.name + " - Trang " + p
        });
      }
    } else {
      var dataUrl = await new Promise(function(res, rej) {
        var reader = new FileReader();
        reader.onload = function(e) { res(e.target.result); };
        reader.onerror = rej;
        reader.readAsDataURL(file);
      });
      var img = new Image();
      await new Promise(function(res, rej) {
        img.onload = res;
        img.onerror = rej;
        img.src = dataUrl;
      });
      var cv = document.createElement("canvas");
      cv.width = img.naturalWidth || img.width;
      cv.height = img.naturalHeight || img.height;
      var ctx = cv.getContext("2d");
      ctx.drawImage(img, 0, 0);
      window.qbExamSourcePages = [{
        canvas: cv,
        label: file.name
      }];
    }

    window.openVisualCropper(0);
  };

  window.triggerAiSmartCrop = async function () {
    var q = getActiveQuestion();
    if (!q) {
      window.alert("Vui lòng chọn câu hỏi cần cắt hình.");
      return;
    }

    var targetCanvas = null;
    if (window.qbExamSourcePages && window.qbExamSourcePages.length > 0) {
      var pIdx = q._source_page_idx || 0;
      targetCanvas = window.qbExamSourcePages[pIdx] ? window.qbExamSourcePages[pIdx].canvas : window.qbExamSourcePages[0].canvas;
    }

    if (!targetCanvas) {
      var shouldUpload = window.confirm("Chưa có trang đề thi gốc trong bộ nhớ. Bạn có muốn chọn tệp đề thi để AI cắt lại không?");
      if (shouldUpload) {
        document.getElementById("vc-file-input").click();
      }
      return;
    }

    showToast("⚡ AI đang định vị lại hình vẽ chính xác 100%...");
    var newBox = await locateDiagramBoxForQuestion(targetCanvas, q.question, q.question_no);
    if (!newBox) {
      showToast("⚠ AI không tìm thấy toạ độ mới. Bạn hãy bấm 'Cắt từ đề gốc' để tự kéo chọn nhanh trong 2 giây.");
      return;
    }

    var url = await cropAndUploadImage(targetCanvas, newBox);
    if (url) {
      q.image_url = url;
      q.has_image = true;
      q.image_box = newBox;
      var input = document.getElementById("q-image-url");
      if (input) input.value = url;
      var thumb = document.getElementById("q-image-thumb");
      var thumbContainer = document.getElementById("q-image-thumb-container");
      var removeBtn = document.getElementById("q-image-remove-btn");
      if (thumb) thumb.src = url;
      if (thumbContainer) thumbContainer.style.display = "block";
      if (removeBtn) removeBtn.style.display = "inline-flex";
      window.updateLivePreview();
      showToast("✓ AI đã cắt lại hình vẽ chuẩn xác thành công!");
    } else {
      showToast("⚠ Lỗi xử lý ảnh cắt.");
    }
  };

  window.qbExtractedFigures = [];
  try {
    var savedFigs = localStorage.getItem("tma_tsa_extracted_figures");
    if (savedFigs) window.qbExtractedFigures = JSON.parse(savedFigs);
  } catch(e) {}

  window.openFigureGallery = function () {
    var modal = document.getElementById("modal-figure-gallery");
    if (!modal) return;

    var grid = document.getElementById("fg-grid");
    var empty = document.getElementById("fg-empty");
    var figures = window.qbExtractedFigures || [];

    if (!figures || figures.length === 0) {
      if (grid) grid.innerHTML = "";
      if (empty) empty.style.display = "block";
    } else {
      if (empty) empty.style.display = "none";
      if (grid) {
        grid.innerHTML = figures.map(function (fig, idx) {
          var desc = fig.description ? escapeHtml(fig.description) : ("Hình vẽ #" + (idx + 1));
          var pageBadge = (fig.pageIdx !== undefined && fig.pageIdx !== null) ? ("Trang " + (fig.pageIdx + 1)) : "Đề thi";
          var figIdBadge = fig.figure_id ? escapeHtml(fig.figure_id) : ("Hình " + (idx + 1));
          var safeUrl = encodeURI(fig.image_url || "");
          return `
            <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
              <div style="height: 190px; background: #f8fafc; display: flex; align-items: center; justify-content: center; padding: 10px; border-bottom: 1px solid #f1f5f9; overflow: hidden;">
                <img src="${fig.image_url}" alt="${desc}" style="max-height: 100%; max-width: 100%; object-fit: contain; border-radius: 4px;" />
              </div>
              <div style="padding: 12px; flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 8px;">
                <div>
                  <div style="display: flex; gap: 6px; align-items: center; margin-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; background: #fee2e2; color: #991b1b; padding: 2px 7px; border-radius: 4px;">${figIdBadge}</span>
                    <span style="font-size: 11px; font-weight: 600; background: #e0f2fe; color: #0369a1; padding: 2px 7px; border-radius: 4px;">${pageBadge}</span>
                  </div>
                  <p style="margin: 0; font-size: 12.5px; color: #334155; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;" title="${desc}">
                    ${desc}
                  </p>
                </div>
                <button type="button" class="btn" onclick="window.selectFigureForActiveQuestion('${safeUrl}')" style="width: 100%; background: #c2272d; color: white; font-weight: 650; padding: 7px 12px; font-size: 12.5px; border-radius: 6px; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;">
                  <i data-lucide="check" style="width: 14px; height: 14px;"></i> Gán vào câu hỏi này
                </button>
              </div>
            </div>
          `;
        }).join("");
      }
    }

    modal.style.display = "flex";
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  };

  window.closeFigureGallery = function () {
    var modal = document.getElementById("modal-figure-gallery");
    if (modal) modal.style.display = "none";
  };

  window.selectFigureForActiveQuestion = function (encodedUrl) {
    var url = decodeURI(encodedUrl);
    var q = getActiveQuestion();
    if (!q) {
      showToast("⚠ Vui lòng chọn câu hỏi trong danh sách trước khi gán ảnh.");
      return;
    }
    q.image_url = url;
    q.has_image = true;
    var input = document.getElementById("q-image-url");
    if (input) input.value = url;
    var thumb = document.getElementById("q-image-thumb");
    var thumbContainer = document.getElementById("q-image-thumb-container");
    var removeBtn = document.getElementById("q-image-remove-btn");
    if (thumb) thumb.src = url;
    if (thumbContainer) thumbContainer.style.display = "block";
    if (removeBtn) removeBtn.style.display = "inline-flex";
    window.updateLivePreview();
    window.closeFigureGallery();
    showToast("✓ Đã gán hình vẽ vào câu hỏi thành công!");
  };

  function findBestMatchingFigure(questionText, figuresList) {
    if (!figuresList || figuresList.length === 0) return null;
    if (!questionText) return figuresList.length === 1 ? figuresList[0] : null;

    var textLower = questionText.toLowerCase();

    // 1. Explicit figure number match in question text: e.g. "hình 1", "hình 2", "fig 1", "fig_1", "hình vẽ 1", "sơ đồ 1", "đồ thị 1"
    var numMatch = textLower.match(/(?:hình|h\u00ecnh|fig|sơ đồ|đồ thị)\s*(?:vẽ|minh họa)?\s*([0-9]+)/i);
    if (numMatch) {
      var figNum = parseInt(numMatch[1], 10);
      var matchedByNum = figuresList.find(function (f) {
        var fIdNum = (f.figure_id || "").match(/[0-9]+/);
        return fIdNum && parseInt(fIdNum[0], 10) === figNum;
      });
      if (matchedByNum) return matchedByNum;
      if (figuresList[figNum - 1]) return figuresList[figNum - 1];
    }

    // 2. Keyword overlap scoring against figure descriptions
    var stopWords = new Set([
      "hình", "vẽ", "trong", "cho", "của", "với", "được", "trên", "dưới", "như", "theo", 
      "bên", "sau", "đây", "này", "biết", "tính", "các", "một", "và", "là", "có", "đoạn", 
      "thẳng", "điểm", "mặt", "phẳng", "khi", "đến", "giá", "trị", "bằng", "thì"
    ]);

    var bestFig = null;
    var highestScore = 0;

    figuresList.forEach(function (fig) {
      if (!fig.description) return;
      var descWords = fig.description.toLowerCase().split(/[\s,.;:()_/-]+/).filter(function (w) {
        return w.length >= 3 && !stopWords.has(w);
      });
      var score = 0;
      descWords.forEach(function (w) {
        if (textLower.includes(w)) {
          score += 2;
        }
      });
      var mathSymbols = (fig.description.match(/[A-Z]{2,4}|Oxyz|cosh|sinh|parabol|elip/gi) || []);
      mathSymbols.forEach(function (sym) {
        if (questionText.includes(sym)) score += 3;
      });

      if (score > highestScore) {
        highestScore = score;
        bestFig = fig;
      }
    });

    if (highestScore >= 3) return bestFig;

    // 3. If there is only one figure on this page, and the question mentions diagram references
    if (figuresList.length === 1 && DIAGRAM_REGEX.test(questionText)) {
      return figuresList[0];
    }

    return null;
  }

  // Collect question details from form
  function collectFormQuestion() {
    var qType = document.getElementById("q-type").value;
    var diff = Number(document.getElementById("q-difficulty").value);
    var topic = document.getElementById("q-topic").value.trim();
    var qText = document.getElementById("q-text").value.trim();
    var expText = document.getElementById("q-explanation").value.trim();

    var imgUrlInput = document.getElementById("q-image-url");
    var imgWidthInput = document.getElementById("q-image-width");
    var activeQ = getActiveQuestion();

    var base = {
      question_no: selectedQuestionIdx !== null ? (selectedQuestionIdx + 1) : 1,
      question_type: qType,
      question: qText,
      difficulty: diff,
      topic: topic,
      explanation: expText,
      solution_details: expText,
      points: 1,
      image_url: imgUrlInput ? imgUrlInput.value.trim() : (activeQ?.image_url || ""),
      image_width: imgWidthInput ? Number(imgWidthInput.value) : (activeQ?.image_width || 60)
    };

    if (qType === "single_choice") {
      base.options = [
        { key: "A", text: (document.getElementById("opt-A")?.value || "").trim() },
        { key: "B", text: (document.getElementById("opt-B")?.value || "").trim() },
        { key: "C", text: (document.getElementById("opt-C")?.value || "").trim() },
        { key: "D", text: (document.getElementById("opt-D")?.value || "").trim() }
      ];
      base.correct_answer = document.getElementById("opt-correct").value;
    } else if (qType === "true_false") {
      var stmts = [];
      var correct_answer = {};
      ["a", "b", "c", "d"].forEach(function (id) {
        var txtInput = document.getElementById("stmt-text-" + id);
        var corrSel = document.getElementById("stmt-corr-" + id);
        if (txtInput) {
          stmts.push({ id: id, text: txtInput.value.trim() });
          correct_answer[id] = (corrSel ? corrSel.value === "T" : true);
        }
      });
      base.statements = stmts;
      base.correct_answer = correct_answer;
    } else if (qType === "numeric_answer") {
      base.correct_answer = Number(document.getElementById("num-corr")?.value || 0);
      base.tolerance = Number(document.getElementById("num-tol")?.value || 0);
    } else if (qType === "fill_blank") {
      var corrVal = document.getElementById("fill-corr").value.trim();
      if (corrVal.includes("=")) {
        var correct_answer = {};
        corrVal.split("|").forEach(function (pair) {
          var parts = pair.split("=");
          if (parts.length === 2) {
            correct_answer[parts[0].trim()] = parts[1].trim();
          }
        });
        base.correct_answer = correct_answer;
        base.accepted_answers = [];
      } else {
        base.correct_answer = corrVal;
        base.accepted_answers = [corrVal];
      }
    } else if (qType === "drag_drop") {
      var rawItems = (document.getElementById("drag-items").value || "").split("|").map(s => s.trim()).filter(Boolean);
      var items = rawItems.map((text, idx) => ({ id: "item" + (idx + 1), text: text }));
      base.items = items;

      var corrVal = (document.getElementById("drag-corr").value || "").trim();
      var correct_answer = {};
      corrVal.split("|").forEach(function (pair) {
        var parts = pair.split("=");
        if (parts.length === 2) {
          var blankId = parts[0].trim();
          var matchText = parts[1].trim();
          var foundItem = items.find(it => it.text === matchText);
          if (!foundItem) {
            var numMatch = matchText.match(/^(?:i|item)?(\d+)$/i);
            if (numMatch) {
              var idx = parseInt(numMatch[1], 10) - 1;
              if (idx >= 0 && idx < items.length) foundItem = items[idx];
            }
          }
          correct_answer[blankId] = foundItem ? foundItem.id : matchText;
        }
      });
      base.correct_answer = correct_answer;

      // Body layout
      var bodyStr = qText;
      var bodyBlocks = [];
      var lastIdx = 0;
      var regex = /\[(o\d+)\]/g;
      var match;
      while ((match = regex.exec(bodyStr)) !== null) {
        var textBefore = bodyStr.substring(lastIdx, match.index);
        if (textBefore) bodyBlocks.push({ type: "text", content: textBefore });
        bodyBlocks.push({ type: "blank", id: match[1] });
        lastIdx = regex.lastIndex;
      }
      var textAfter = bodyStr.substring(lastIdx);
      if (textAfter) bodyBlocks.push({ type: "text", content: textAfter });
      base.body = bodyBlocks;
    }

    return base;
  }

  // Save active changes in-memory
  window.saveActiveQuestionChanges = function () {
    if (selectedQuestionIdx === null && selectedSubject === "math") return;
    
    var section = getSection(selectedSubject);
    if (!section) return;

    if (selectedSubject === "math") {
      var updatedQ = collectFormQuestion();
      section.questions[selectedQuestionIdx] = updatedQ;
    } else {
      var group = getActiveGroup();
      if (group) {
        group.title = document.getElementById("g-title")?.value || group.title;
        group.passage = document.getElementById("g-passage")?.value || group.passage;
        if (group.stimulus) group.stimulus.content = group.passage;

        if (selectedQuestionIdx !== null) {
          var updatedQ = collectFormQuestion();
          group.questions[selectedQuestionIdx] = updatedQ;
        }
      }
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    showToast("✓ Đã lưu thay đổi câu hỏi thành công!");
    
    var activeGrp = getActiveGroup();
    var activeQ = getActiveQuestion();
    loadQuestionToEditor(activeQ, activeGrp);
  };

  // Duplicate active question
  window.duplicateCurrentQuestion = function () {
    if (selectedQuestionIdx === null) return;

    var section = getSection(selectedSubject);
    if (!section) return;

    var currentQ = collectFormQuestion();
    var cloned = JSON.parse(JSON.stringify(currentQ));
    
    if (selectedSubject === "math") {
      cloned.question_no = section.questions.length + 1;
      section.questions.push(cloned);
      selectedQuestionIdx = section.questions.length - 1;
      loadQuestionToEditor(cloned);
    } else {
      var group = getActiveGroup();
      if (group) {
        cloned.question_no = group.questions.length + 1;
        group.questions.push(cloned);
        selectedQuestionIdx = group.questions.length - 1;
        loadQuestionToEditor(cloned, group);
      }
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    showToast("✓ Nhân bản câu hỏi thành công!");
  };

  // Switch subject inside Editor
  window.onEditorSubjectChange = function() {
    var newSub = document.getElementById("q-subject").value;
    if (newSub === selectedSubject) return;

    if (!confirm("Bấm đồng ý sẽ chuyển câu hỏi này sang Môn học khác. Bạn có chắc chắn muốn đổi?")) {
      document.getElementById("q-subject").value = selectedSubject;
      return;
    }

    var currentQ = collectFormQuestion();
    var section = getSection(selectedSubject);
    
    if (selectedSubject === "math") {
      section.questions.splice(selectedQuestionIdx, 1);
      section.questions.forEach((q, i) => q.question_no = i + 1);
    } else {
      var group = getActiveGroup();
      if (group) {
        group.questions.splice(selectedQuestionIdx, 1);
        group.questions.forEach((q, i) => q.question_no = i + 1);
      }
    }

    var targetSec = getSection(newSub);
    if (newSub === "math") {
      if (!Array.isArray(targetSec.questions)) targetSec.questions = [];
      currentQ.question_no = targetSec.questions.length + 1;
      targetSec.questions.push(currentQ);
      
      selectedSubject = "math";
      selectedGroupId = null;
      selectedQuestionIdx = targetSec.questions.length - 1;
      loadQuestionToEditor(currentQ);
    } else {
      if (!Array.isArray(targetSec.groups)) targetSec.groups = [];
      var group = targetSec.groups[0];
      if (!group) {
        group = {
          group_id: "g_" + Date.now(),
          title: "Bài đọc mới",
          passage: "Vui lòng nhập văn bản ngữ liệu mới...",
          questions: []
        };
        targetSec.groups.push(group);
      }
      currentQ.question_no = group.questions.length + 1;
      group.questions.push(currentQ);

      selectedSubject = newSub;
      selectedGroupId = group.group_id;
      selectedQuestionIdx = group.questions.length - 1;
      loadQuestionToEditor(currentQ, group);
    }

    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    showToast("✓ Đã chuyển đổi môn thành công!");
  };

  // AI Classifier
  window.triggerAiClassifier = async function () {
    var qText = document.getElementById("q-text")?.value || "";
    var qType = document.getElementById("q-type")?.value || "single_choice";
    if (!qText.trim()) {
      alert("Vui lòng nhập nội dung câu hỏi trước.");
      return;
    }

    setAiStatus("⏳ AI đang phân loại...");
    
    var prompt = `Hãy đóng vai trò một giáo viên chuyên môn cao. Phân tích nội dung câu hỏi sau:\n"${qText}"\n\nDạng câu hỏi: ${qType}.\n\nYêu cầu đầu ra dạng JSON chính xác có các thuộc tính sau:\n- difficulty: số nguyên đại diện mức độ (1: Dễ; 2: Trung bình; 3: Khó).\n- topic: Chuỗi tên chuyên đề hẹp của toán/đọc hiểu/khoa học cấp THPT.\n- reason: Chuỗi ngắn gọn giải thích lý do.\n\nJSON đầu ra:`;

    try {
      var payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      };
      
      var response = await window.TMA_AI.generate(payload);
      if (response.ok) {
        var resData = await response.json();
        var aiText = resData.candidates[0].content.parts[0].text;
        var parsed = JSON.parse(aiText);

        if (parsed.difficulty) document.getElementById("q-difficulty").value = String(parsed.difficulty);
        if (parsed.topic) document.getElementById("q-topic").value = parsed.topic;
        
        var reasonBox = document.getElementById("ai-reason-box");
        var reasonText = document.getElementById("ai-reason-text");
        if (reasonBox && reasonText) {
          reasonText.textContent = parsed.reason || "AI đã phân tích thành công.";
          reasonBox.style.display = "block";
        }
        
        setAiStatus("✅ AI đã phân loại xong!");
        showToast("✓ Phân loại AI thành công!");
      } else {
        throw new Error("Mã lỗi " + response.status);
      }
    } catch (err) {
      console.error(err);
      setAiStatus("❌ Lỗi AI: " + err.message);
    }
  };

  // AI Solver
  window.triggerAiSolver = async function () {
    var qText = document.getElementById("q-text")?.value || "";
    var qType = document.getElementById("q-type")?.value || "single_choice";
    
    var optionsContext = "";
    if (qType === "single_choice") {
      optionsContext = `\nCác phương án lựa chọn:\nA: ${document.getElementById("opt-A")?.value}\nB: ${document.getElementById("opt-B")?.value}\nC: ${document.getElementById("opt-C")?.value}\nD: ${document.getElementById("opt-D")?.value}\nĐáp án đúng: ${document.getElementById("opt-correct")?.value}`;
    }

    if (!qText.trim()) {
      alert("Vui lòng nhập nội dung câu hỏi trước.");
      return;
    }

    setAiStatus("⏳ AI đang giải chi tiết (LaTeX)...");

    var prompt = `Hãy viết lời giải chi tiết cho câu hỏi sau:\n"${qText}"\n\nDạng đề: ${qType}${optionsContext}\n\nYêu cầu lời giải:\n- Viết bằng tiếng Việt.\n- Trình bày từng bước rõ ràng.\n- Công thức toán bọc trong đô-la $...$ (ví dụ: $x^2$, $\\dfrac{a}{b}$).\n- KHÔNG dùng dấu sao ** để bôi đậm.\n- Trả về lời giải thô không kèm chào hỏi.`;

    try {
      var payload = { contents: [{ parts: [{ text: prompt }] }] };
      var response = await window.TMA_AI.generate(payload);
      if (response.ok) {
        var resData = await response.json();
        var aiText = resData.candidates[0].content.parts[0].text;
        
        var expArea = document.getElementById("q-explanation");
        if (expArea) {
          expArea.value = aiText.trim();
          window.updateLivePreview();
        }
        
        setAiStatus("✅ Đã tạo xong lời giải!");
        showToast("✓ Lời giải LaTeX đã tạo!");
      } else {
        throw new Error("Mã lỗi " + response.status);
      }
    } catch (err) {
      console.error(err);
      setAiStatus("❌ Lỗi AI: " + err.message);
    }
  };

  function setAiStatus(msg) {
    if (aiStatusEl) aiStatusEl.textContent = msg;
  }

  function showToast(msg, isError) {
    var toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.className = "toast show" + (isError ? " error" : "");
    setTimeout(function () { toast.className = "toast"; }, 2500);
  }

  function clearForm() {
    if (activeQTitle) activeQTitle.textContent = "Chưa chọn mục soạn thảo";
    if (qForm) qForm.innerHTML = `<div style="padding: 40px; text-align: center; color: var(--muted); font-weight: 500;">Chọn một Ngữ liệu hoặc Câu hỏi ngoài Danh sách để biên tập.</div>`;
    document.getElementById("preview-area").innerHTML = `<div style="padding: 40px; text-align: center; color: var(--muted);">Xem hiển thị LaTeX sẽ hiện ở đây.</div>`;
  }

  async function updateIndexInR2() {
    var exists = indexList.some(e => e.exam_code === targetCode);
    if (!exists) {
      indexList.push({
        exam_code: targetCode,
        title: "Đề ngẫu nhiên số 01",
        status: "published",
        duration_minutes: 150,
        is_open: true,
        subject: "tong-hop",
        file: "data/exams/TMA_RANDOM_001.json"
      });
      try {
        await window.TMAR2.putJson("data/exams/index.json", indexList);
        localStorage.setItem("tma_tsa_exam_index", JSON.stringify(indexList));
      } catch (err) {
        console.warn("Sync index failed:", err);
      }
    }
  }

  window.syncQuestionBankToCloud = async function () {
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.innerHTML = `<span>⏳ Đang đồng bộ...</span>`;
    }

    try {
      await updateIndexInR2();
      await window.TMAR2.putJson("data/exams/" + targetCode + ".json", examObj);
      
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

      showToast("✓ Đã đồng bộ Ngân hàng câu hỏi lên Cloudflare R2 thành công!");
    } catch (err) {
      console.error(err);
      showToast("❌ Lỗi đồng bộ: " + err.message, true);
    } finally {
      if (syncBtn) {
        syncBtn.disabled = false;
        syncBtn.innerHTML = `<i data-lucide="cloud-lightning"></i><span>Đồng bộ R2 Cloud</span>`;
        if (window.lucide) window.lucide.createIcons();
      }
    }
  };

  window.switchRightPanelTab = function (tabId) {
    document.querySelectorAll(".output-tab").forEach(function (tab) {
      var id = tab.getAttribute("data-output-tab");
      if (id === tabId) tab.classList.add("active");
      else tab.classList.remove("active");
    });

    document.querySelectorAll(".output-panel").forEach(function (panel) {
      var id = panel.getAttribute("id");
      if (id === "panel-" + tabId) panel.classList.add("active");
      else panel.classList.remove("active");
    });

    if (tabId === "preview") {
      window.updateLivePreview();
    }
  };

  window.onEditorQTypeChange = function () {
    var q = collectFormQuestion();
    populateTypeFields(q);
    window.updateLivePreview();
  };

  // AI Chatbot Widget Event Handlers
  // AI Chatbot Widget Event Handlers
  window.toggleAiChatbot = function () {
    var panel = document.getElementById("ai-chatbot-panel");
    if (panel) {
      panel.classList.toggle("active");
    }
  };

  function formatChatbotMessageText(text) {
    // 1. Escape HTML first
    var div = document.createElement("div");
    div.textContent = text;
    var html = div.innerHTML;

    // 2. Format Markdown bold **text** -> <strong>text</strong>
    html = html.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");

    // 3. Format Bullet Lists
    html = html.replace(/^[*-]\s+(.*?)$/gm, "• $1");

    // 4. Linebreaks
    html = html.replace(/\n/g, "<br>");

    return html;
  }

  function appendChatbotMessage(sender, text) {
    var body = document.getElementById("ai-chatbot-body");
    if (!body) return;
    var msgDiv = document.createElement("div");
    msgDiv.className = "ai-chatbot-message " + sender;
    
    if (sender === "assistant") {
      msgDiv.innerHTML = formatChatbotMessageText(text);
    } else {
      msgDiv.textContent = text;
    }
    
    body.appendChild(msgDiv);
    body.scrollTop = body.scrollHeight;

    // Compile MathJax equations in the new message
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise([msgDiv]).catch(function (err) {
        console.warn("MathJax error in chat message:", err);
      });
    }
  }

  function updateChatbotThinkingDiv(thinkingDiv, text) {
    if (!thinkingDiv) return;
    thinkingDiv.innerHTML = formatChatbotMessageText(text);
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise([thinkingDiv]).catch(function (err) {
        console.warn("MathJax error in thinking message:", err);
      });
    }
  }

  window.sendChatbotMessage = async function () {
    var input = document.getElementById("ai-chatbot-input");
    if (!input) return;
    var text = input.value.trim();
    if (!text) return;

    input.value = "";
    appendChatbotMessage("user", text);

    // AI thinking state placeholder
    appendChatbotMessage("assistant", "⏳ AI đang suy nghĩ...");
    var thinkingMsgs = document.querySelectorAll(".ai-chatbot-message.assistant");
    var thinkingDiv = thinkingMsgs[thinkingMsgs.length - 1];

    var systemText = "Bạn là Trợ Lý AI Soạn Đề, một trợ lý AI thông minh chuyên nghiệp hỗ trợ thầy cô giáo biên soạn, phân loại câu hỏi và viết lời giải LaTeX cho đề thi đánh giá tư duy TMA TSA (Đại học Bách Khoa). Bạn được phát triển dựa trên nền tảng công nghệ API Gemini của Google. Khi trả lời thầy cô:\n1. Hãy giữ thái độ lịch sự, xưng hô 'Tôi' và 'Thầy cô'.\n2. Hỗ trợ giải thích hoặc gợi ý đề bài, chỉnh sửa công thức LaTeX (bọc bằng dấu đô-la $...$).\n3. Khi được hỏi về danh tính hoặc bạn là con AI nào, hãy trả lời rõ ràng: 'Tôi là Trợ Lý AI Soạn Đề thuộc hệ thống TMA TSA, hoạt động dựa trên mô hình ngôn ngữ lớn Gemini của Google.'";

    var chatbotProfile = {
      id: "tma-chatbot-assistant",
      name: "Trợ Lý AI Chatbot",
      systemPrompt: systemText,
      latexRules: "Dùng đô-la $...$ cho công thức nội dòng.",
      outputRules: "Trả lời lịch sự, thân thiện, khoa học.",
      examples: "",
      temperature: 0.3
    };

    try {
      var payload = {
        systemInstruction: {
          parts: [{ text: systemText }]
        },
        contents: [{ parts: [{ text: text }] }]
      };
      var response = await window.TMA_AI.generate(payload, { profile: chatbotProfile });
      if (response.ok) {
        var resData = await response.json();
        var aiText = resData.candidates[0].content.parts[0].text.trim();
        updateChatbotThinkingDiv(thinkingDiv, aiText);
      } else {
        throw new Error("Lỗi kết nối API");
      }
    } catch (err) {
      updateChatbotThinkingDiv(thinkingDiv, "❌ Lỗi: " + err.message);
    }
  };

  window.runChatbotClassifier = async function () {
    appendChatbotMessage("user", "Yêu cầu: Phân loại câu hỏi này.");
    appendChatbotMessage("assistant", "⏳ AI đang phân loại câu hỏi...");
    var thinkingMsgs = document.querySelectorAll(".ai-chatbot-message.assistant");
    var thinkingDiv = thinkingMsgs[thinkingMsgs.length - 1];

    var qText = document.getElementById("q-text")?.value || "";
    var qType = document.getElementById("q-type")?.value || "single_choice";
    if (!qText.trim()) {
      updateChatbotThinkingDiv(thinkingDiv, "❌ Không tìm thấy nội dung câu hỏi nào trong form để phân loại.");
      return;
    }

    var prompt = `Hãy phân tích nội dung câu hỏi sau:\n"${qText}"\n\nDạng câu hỏi: ${qType}.\n\nYêu cầu đầu ra dạng JSON chính xác có các thuộc tính sau:\n- difficulty: số nguyên đại diện mức độ (1: Dễ; 2: Trung bình; 3: Khó).\n- topic: Chuỗi tên chuyên đề hẹp của toán/đọc hiểu/khoa học cấp THPT.\n- reason: Chuỗi ngắn gọn giải thích lý do.\n\nJSON đầu ra:`;

    try {
      var payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      };
      
      var response = await window.TMA_AI.generate(payload);
      if (response.ok) {
        var resData = await response.json();
        var aiText = resData.candidates[0].content.parts[0].text;
        var parsed = JSON.parse(aiText);

        if (parsed.difficulty) document.getElementById("q-difficulty").value = String(parsed.difficulty);
        if (parsed.topic) document.getElementById("q-topic").value = parsed.topic;
        
        var msg = "🎯 Phân loại thành công:\n- Chuyên đề: " + (parsed.topic || "") + "\n- Độ khó: Mức " + (parsed.difficulty || "") + "\n- Lý do: " + (parsed.reason || "");
        updateChatbotThinkingDiv(thinkingDiv, msg);
        showToast("✓ Phân loại AI thành công!");
        window.updateLivePreview();
      } else {
        throw new Error("Mã lỗi " + response.status);
      }
    } catch (err) {
      updateChatbotThinkingDiv(thinkingDiv, "❌ Lỗi AI: " + err.message);
    }
  };

  window.runChatbotSolver = async function () {
    appendChatbotMessage("user", "Yêu cầu: Viết lời giải LaTeX cho câu hỏi.");
    appendChatbotMessage("assistant", "⏳ AI đang tính toán lời giải LaTeX...");
    var thinkingMsgs = document.querySelectorAll(".ai-chatbot-message.assistant");
    var thinkingDiv = thinkingMsgs[thinkingMsgs.length - 1];

    var qText = document.getElementById("q-text")?.value || "";
    var qType = document.getElementById("q-type")?.value || "single_choice";
    
    var optionsContext = "";
    if (qType === "single_choice") {
      optionsContext = `\nCác phương án lựa chọn:\nA: ${document.getElementById("opt-A")?.value}\nB: ${document.getElementById("opt-B")?.value}\nC: ${document.getElementById("opt-C")?.value}\nD: ${document.getElementById("opt-D")?.value}\nĐáp án đúng: ${document.getElementById("opt-correct")?.value}`;
    }

    if (!qText.trim()) {
      updateChatbotThinkingDiv(thinkingDiv, "❌ Không tìm thấy nội dung đề bài để giải.");
      return;
    }

    var prompt = `Hãy viết lời giải chi tiết cho câu hỏi sau:\n"${qText}"\n\nDạng đề: ${qType}${optionsContext}\n\nYêu cầu lời giải:\n- Viết bằng tiếng Việt.\n- Trình bày từng bước rõ ràng.\n- Công thức toán bọc trong đô-la $...$ (ví dụ: $x^2$, $\\dfrac{a}{b}$).\n- KHÔNG dùng dấu sao ** để bôi đậm.\n- Trả về lời giải thô không kèm chào hỏi.`;

    try {
      var payload = { contents: [{ parts: [{ text: prompt }] }] };
      var response = await window.TMA_AI.generate(payload);
      if (response.ok) {
        var resData = await response.json();
        var aiText = resData.candidates[0].content.parts[0].text;
        
        var expArea = document.getElementById("q-explanation");
        if (expArea) {
          expArea.value = aiText.trim();
        }
        
        updateChatbotThinkingDiv(thinkingDiv, "✅ Đã tạo xong lời giải chi tiết và điền trực tiếp vào ô Lời giải phía dưới.");
        showToast("✓ Lời giải LaTeX đã tạo!");
        window.updateLivePreview();
      } else {
        throw new Error("Mã lỗi " + response.status);
      }
    } catch (err) {
      updateChatbotThinkingDiv(thinkingDiv, "❌ Lỗi AI: " + err.message);
    }
  };

  // ==========================================
  // TMA SMART AI EXAM EXTRACTOR & QUESTION BANK MODAL
  // ==========================================
  var qbSelectedFiles = [];

  function cleanTmaQuestionData(question) {
    if (!question || typeof question !== "object") return;
    if (question.hasOwnProperty("question_no")) {
      question.question_no = Number(question.question_no);
    }
    if (question.question_type === "true_false" && typeof question.correct_answer === "string") {
      var tfAns = {};
      question.correct_answer.split("|").forEach(function(pair) {
        var parts = pair.split("=");
        if (parts.length === 2) {
          var stId = parts[0].trim().toLowerCase();
          var val = parts[1].trim().toLowerCase();
          tfAns[stId] = (val === "t" || val === "true" || val === "đúng" || val === "dung");
        }
      });
      question.correct_answer = tfAns;
    }
    if (question.question_type === "drag_drop" && typeof question.correct_answer === "string") {
      var ddAns = {};
      var rawAns = question.correct_answer.trim();
      var separator = rawAns.includes("|") ? "|" : (rawAns.includes(";") ? ";" : ",");
      var pairs = rawAns.split(separator);
      pairs.forEach(function(pair, idx) {
        pair = pair.trim();
        if (!pair) return;
        var eqSign = pair.includes("=") ? "=" : (pair.includes(":") ? ":" : null);
        if (eqSign) {
          var parts = pair.split(eqSign);
          if (parts.length === 2) {
            ddAns[parts[0].trim()] = parts[1].trim();
          }
        } else {
          ddAns["o" + (idx + 1)] = pair;
        }
      });
      question.correct_answer = ddAns;
    }
    if (question.question_type === "fill_blank" && typeof question.correct_answer === "string") {
      var fbAns = {};
      var rawAns = question.correct_answer.trim();
      var isMulti = /\[(o\d+|blank)\]/.test(question.question || question.prompt || "");
      if (isMulti || rawAns.includes("=") || rawAns.includes(":")) {
        var separator = rawAns.includes("|") ? "|" : (rawAns.includes(";") ? ";" : ",");
        var pairs = rawAns.split(separator);
        pairs.forEach(function(pair, idx) {
          pair = pair.trim();
          if (!pair) return;
          var eqSign = pair.includes("=") ? "=" : (pair.includes(":") ? ":" : null);
          if (eqSign) {
            var parts = pair.split(eqSign);
            if (parts.length === 2) {
              fbAns[parts[0].trim()] = parts[1].trim();
            }
          } else {
            fbAns["o" + (idx + 1)] = pair;
          }
        });
        question.correct_answer = fbAns;
      }
    }
    if (!question.explanation) {
      question.explanation = question.solution_details || question.solution_detail || question.solution || question.answer_explanation || "";
    }
  }

  function safeParseGeminiJson(rawText) {
    if (!rawText || typeof rawText !== "string") return {};
    var clean = rawText.trim();
    clean = clean.replace(/^```(?:json)?\s*/gi, "").replace(/\s*```$/gi, "").trim();
    try {
      return JSON.parse(clean);
    } catch(e) {
      var fixed = clean.replace(/\\([a-zA-Z])/g, "\\\\$1");
      try {
        return JSON.parse(fixed);
      } catch(err) {
        return {};
      }
    }
  }

  window.openQuestionBankModal = function() {
    var modal = document.getElementById("modal-question-bank-manager");
    if (modal) modal.style.display = "flex";
    initQbDropzoneEvents();
  };

  window.closeQuestionBankModal = function() {
    var modal = document.getElementById("modal-question-bank-manager");
    if (modal) modal.style.display = "none";
  };

  function initQbDropzoneEvents() {
    var dropzone = document.getElementById("qb-file-dropzone");
    if (!dropzone || dropzone._dragBound) return;
    dropzone._dragBound = true;
    dropzone.addEventListener("dragover", function(e) {
      e.preventDefault();
      e.stopPropagation();
      dropzone.style.borderColor = "#c2272d";
      dropzone.style.background = "#fff5f6";
    });
    dropzone.addEventListener("dragleave", function(e) {
      e.preventDefault();
      e.stopPropagation();
      dropzone.style.borderColor = "#cbd5e1";
      dropzone.style.background = "#f8fafc";
    });
    dropzone.addEventListener("drop", function(e) {
      e.preventDefault();
      e.stopPropagation();
      dropzone.style.borderColor = "#cbd5e1";
      dropzone.style.background = "#f8fafc";
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        window.handleQbFileSelect(e.dataTransfer.files);
      }
    });
  }

  window.switchQbAiTab = function(tab) {
    var fileBox = document.getElementById("qb-mode-file-box");
    var textBox = document.getElementById("qb-mode-ai-box");
    var btnFile = document.getElementById("qb-tab-btn-file");
    var btnText = document.getElementById("qb-tab-btn-text");

    if (tab === "file") {
      if (fileBox) fileBox.style.display = "flex";
      if (textBox) textBox.style.display = "none";
      if (btnFile) {
        btnFile.style.border = "1.5px solid #c2272d";
        btnFile.style.background = "#fff5f6";
        btnFile.style.color = "#c2272d";
      }
      if (btnText) {
        btnText.style.border = "1.5px solid #e2e8f0";
        btnText.style.background = "#ffffff";
        btnText.style.color = "#64748b";
      }
    } else {
      if (fileBox) fileBox.style.display = "none";
      if (textBox) textBox.style.display = "flex";
      if (btnText) {
        btnText.style.border = "1.5px solid #c2272d";
        btnText.style.background = "#fff5f6";
        btnText.style.color = "#c2272d";
      }
      if (btnFile) {
        btnFile.style.border = "1.5px solid #e2e8f0";
        btnFile.style.background = "#ffffff";
        btnFile.style.color = "#64748b";
      }
    }
  };

  window.handleQbFileSelect = function(files) {
    if (!files || files.length === 0) return;
    qbSelectedFiles = Array.from(files);
    var nameDisplay = document.getElementById("qb-file-name-display");
    if (nameDisplay) {
      if (qbSelectedFiles.length === 1) {
        nameDisplay.innerHTML = "📄 <strong>" + qbSelectedFiles[0].name + "</strong> (" + (qbSelectedFiles[0].size / 1024).toFixed(1) + " KB)";
      } else {
        nameDisplay.innerHTML = "📚 Đã chọn <strong>" + qbSelectedFiles.length + " tệp</strong> (" + qbSelectedFiles.map(function(f) { return f.name; }).join(", ") + ")";
      }
    }
  };

  async function loadPdfJsLib() {
    if (window.pdfjsLib) return window.pdfjsLib;
    return new Promise(function(resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = function() {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
          resolve(window.pdfjsLib);
        } else {
          reject(new Error("Không thể khởi tạo pdfjsLib"));
        }
      };
      s.onerror = function() {
        reject(new Error("Lỗi tải PDF.js từ máy chủ CDN. Vui lòng kiểm tra kết nối mạng."));
      };
      document.head.appendChild(s);
    });
  }

  var DIAGRAM_REGEX = /(?:như\s+)?(?:hình\s+vẽ\s+bên|hình\s+bên|đồ\s+thị\s+bên|hình\s+vẽ|xem\s+hình|sơ\s+đồ\s+bên|hình\s+dưới|đồ\s+thị\s+hàm\s+số|bảng\s+biến\s+thiên|bảng\s+số\s+liệu|mô\s+hình\s+bên|cho\s+hình\s+vẽ|trên\s+hình)/i;

  function normalizeBoundingBox(rawBox, canvasWidth, canvasHeight) {
    if (!rawBox) return null;
    var ymin, xmin, ymax, xmax;

    if (Array.isArray(rawBox)) {
      if (rawBox.length === 4) {
        ymin = Number(rawBox[0]);
        xmin = Number(rawBox[1]);
        ymax = Number(rawBox[2]);
        xmax = Number(rawBox[3]);
      } else {
        return null;
      }
    } else if (typeof rawBox === "object") {
      if (Array.isArray(rawBox.box_2d) && rawBox.box_2d.length === 4) {
        return normalizeBoundingBox(rawBox.box_2d, canvasWidth, canvasHeight);
      }
      ymin = Number(rawBox.ymin !== undefined ? rawBox.ymin : (rawBox.top !== undefined ? rawBox.top : rawBox.y0));
      xmin = Number(rawBox.xmin !== undefined ? rawBox.xmin : (rawBox.left !== undefined ? rawBox.left : rawBox.x0));
      ymax = Number(rawBox.ymax !== undefined ? rawBox.ymax : (rawBox.bottom !== undefined ? rawBox.bottom : rawBox.y1));
      xmax = Number(rawBox.xmax !== undefined ? rawBox.xmax : (rawBox.right !== undefined ? rawBox.right : rawBox.x1));
    } else {
      return null;
    }

    if (isNaN(ymin) || isNaN(xmin) || isNaN(ymax) || isNaN(xmax)) return null;

    if (ymin > ymax) { var ty = ymin; ymin = ymax; ymax = ty; }
    if (xmin > xmax) { var tx = xmin; xmin = xmax; xmax = tx; }

    var maxVal = Math.max(ymin, xmin, ymax, xmax);
    var normYmin, normXmin, normYmax, normXmax;

    if (maxVal <= 1.2) {
      normYmin = ymin;
      normXmin = xmin;
      normYmax = ymax;
      normXmax = xmax;
    } else if (maxVal <= 1050) {
      normYmin = ymin / 1000;
      normXmin = xmin / 1000;
      normYmax = ymax / 1000;
      normXmax = xmax / 1000;
    } else {
      normYmin = ymin / (canvasHeight || 1);
      normXmin = xmin / (canvasWidth || 1);
      normYmax = ymax / (canvasHeight || 1);
      normXmax = xmax / (canvasWidth || 1);
    }

    normYmin = Math.max(0, Math.min(1, normYmin));
    normXmin = Math.max(0, Math.min(1, normXmin));
    normYmax = Math.max(0, Math.min(1, normYmax));
    normXmax = Math.max(0, Math.min(1, normXmax));

    var cW = canvasWidth || 1000;
    var cH = canvasHeight || 1000;
    var padX = Math.round(cW * 0.012);
    var padY = Math.round(cH * 0.012);

    var x0 = Math.max(0, Math.round(normXmin * cW) - padX);
    var y0 = Math.max(0, Math.round(normYmin * cH) - padY);
    var x1 = Math.min(cW, Math.round(normXmax * cW) + padX);
    var y1 = Math.min(cH, Math.round(normYmax * cH) + padY);

    var w = x1 - x0;
    var h = y1 - y0;

    if (w < 15 || h < 15) return null;

    return { x0: x0, y0: y0, x1: x1, y1: y1, width: w, height: h };
  }

  function refineDiagramCropBox(canvas, b) {
    if (!canvas || !b) return b;
    try {
      var W = canvas.width;
      var H = canvas.height;
      var ctx = canvas.getContext("2d");
      
      var x0 = b.x0, y0 = b.y0, x1 = b.x1, y1 = b.y1;
      
      // Expand search window to detect cut-off left/right diagram parts
      var marginX = Math.round(W * 0.15);
      var marginY = Math.round(H * 0.04);
      var sX0 = Math.max(0, x0 - marginX);
      var sX1 = Math.min(W, x1 + marginX);
      var sY0 = Math.max(0, y0 - marginY);
      var sY1 = Math.min(H, y1 + marginY);
      var sW = sX1 - sX0;
      var sH = sY1 - sY0;
      if (sW <= 10 || sH <= 10) return b;

      var imgData = ctx.getImageData(sX0, sY0, sW, sH);
      var data = imgData.data;

      function hasInk(rx, ry) {
        if (rx < 0 || rx >= sW || ry < 0 || ry >= sH) return false;
        var i = (ry * sW + rx) * 4;
        var r = data[i], g = data[i + 1], b_col = data[i + 2];
        return (r < 232 || g < 232 || b_col < 232);
      }

      var relX0 = x0 - sX0;
      var relX1 = x1 - sX0;
      var relY0 = y0 - sY0;
      var relY1 = y1 - sY0;

      // 1. Refine bottom edge: detect horizontal white separation gap between diagram and subsequent question
      var minH = Math.min(45, Math.round((relY1 - relY0) * 0.35));
      var blankRun = 0;
      var cutRelY1 = relY1;
      var hitGraphic = false;

      for (var ry = relY0 + minH; ry < relY1; ry++) {
        var inkInRow = 0;
        for (var rx = relX0; rx < relX1; rx++) {
          if (hasInk(rx, ry)) inkInRow++;
        }
        if (inkInRow <= 3) {
          blankRun++;
          if (blankRun >= 6 && hitGraphic) {
            cutRelY1 = ry - blankRun + 2;
            break;
          }
        } else {
          hitGraphic = true;
          blankRun = 0;
        }
      }

      // 1.5. Detect vertical white gutter between diagram and adjacent text column (e.g. 2-column layout)
      var curW = relX1 - relX0;
      if (curW >= 80) {
        var colInks = [];
        for (var rx = relX0; rx < relX1; rx++) {
          var inkCnt = 0;
          for (var ry = relY0; ry < cutRelY1; ry++) {
            if (hasInk(rx, ry)) inkCnt++;
          }
          colInks.push(inkCnt);
        }

        var minC = Math.round(curW * 0.15);
        var maxC = Math.round(curW * 0.85);
        var bestGutterStart = -1, bestGutterLen = 0, curStart = -1, curLen = 0;

        for (var c = minC; c <= maxC; c++) {
          if (colInks[c] <= 2) {
            if (curStart === -1) curStart = c;
            curLen++;
            if (curLen > bestGutterLen) {
              bestGutterLen = curLen;
              bestGutterStart = curStart;
            }
          } else {
            curStart = -1;
            curLen = 0;
          }
        }

        if (bestGutterLen >= 8) {
          var splitX = relX0 + bestGutterStart;
          var gutterEndX = splitX + bestGutterLen;

          function countTextLineStripes(xStart, xEnd) {
            var transitions = 0, prevWasInk = false;
            for (var ry = relY0; ry < cutRelY1; ry++) {
              var rowInk = 0;
              for (var rx = xStart; rx < xEnd; rx++) {
                if (hasInk(rx, ry)) rowInk++;
              }
              var isInk = rowInk > 3;
              if (isInk !== prevWasInk) transitions++;
              prevWasInk = isInk;
            }
            return transitions;
          }

          var leftStripes = countTextLineStripes(relX0, splitX);
          var rightStripes = countTextLineStripes(gutterEndX, relX1);

          // Left side has text lines (alternating lines of text with spaces), right side is graphic
          if (leftStripes >= 8 && leftStripes > rightStripes + 2) {
            relX0 = gutterEndX;
          } else if (rightStripes >= 8 && rightStripes > leftStripes + 2) {
            relX1 = splitX;
          }
        }
      }

      // 2. Expand left if graphic extends left beyond x0 (e.g. curve was sliced)
      var expRelX0 = relX0;
      var blankLeft = 0;
      for (var rx = relX0 - 1; rx >= 0; rx--) {
        var colInk = 0;
        for (var ry = relY0; ry < cutRelY1; ry++) {
          if (hasInk(rx, ry)) colInk++;
        }
        if (colInk > 2) {
          expRelX0 = rx;
          blankLeft = 0;
        } else {
          blankLeft++;
          if (blankLeft >= 7) break;
        }
      }

      // 3. Expand right if graphic extends right beyond x1
      var expRelX1 = relX1;
      var blankRight = 0;
      for (var rx = relX1 + 1; rx < sW; rx++) {
        var colInk = 0;
        for (var ry = relY0; ry < cutRelY1; ry++) {
          if (hasInk(rx, ry)) colInk++;
        }
        if (colInk > 2) {
          expRelX1 = rx;
          blankRight = 0;
        } else {
          blankRight++;
          if (blankRight >= 7) break;
        }
      }

      var pad = 6;
      var resX0 = Math.max(0, sX0 + expRelX0 - pad);
      var resY0 = Math.max(0, sY0 + relY0 - pad);
      var resX1 = Math.min(W, sX0 + expRelX1 + pad);
      var resY1 = Math.min(H, sY0 + cutRelY1 + pad);
      var w = resX1 - resX0;
      var h = resY1 - resY0;

      if (w >= 20 && h >= 20) {
        return { x0: resX0, y0: resY0, x1: resX1, y1: resY1, width: w, height: h };
      }
    } catch (e) {
      console.warn("refineDiagramCropBox error:", e);
    }
    return b;
  }

  async function locateDiagramBoxForQuestion(canvas, questionText, questionNo) {
    if (!canvas || !window.TMA_AI || typeof window.TMA_AI.generate !== "function") return null;
    try {
      var qSnippet = (questionText || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
      var targetText = (questionNo ? "Câu " + questionNo + ": " : "") + qSnippet;
      var prompt = `Trong hình ảnh trang đề thi này, hãy xác định toạ độ hộp bao (bounding box) của hình vẽ, đồ thị hàm số, bảng biến thiên, bảng số liệu hoặc sơ đồ minh hoạ thuộc về câu hỏi:
"${targetText}"

QUY TẮC CẮT CHUẨN XÁC 100% (CỰC KỲ QUAN TRỌNG):
1. ĐẦY ĐỦ BỀ NGANG (xmin, xmax): Phải bao trọn TOÀN BỘ bề ngang của hình vẽ (gồm cả trục tung Oy bên trái, mọi nhánh đường cong đồ thị, và toàn bộ cột điện/vật thể bên phải). TUYỆT ĐỐI KHÔNG cắt cụt một nửa hình.
2. DỪNG LẠI TẠI CHÂN HÌNH (ymax): Toạ độ ymax PHẢI DỪNG LẠI NGAY tại đường chân / trục hoành Ox của hình vẽ. CẤM kéo dài xuống phần chữ câu hỏi khác bên dưới.
3. KHÔNG LẤY ĐỀ BÀI CÂU KHÁC: Hộp bao chỉ chứa duy nhất hình vẽ minh hoạ, không chứa văn bản câu hỏi bên dưới.
4. TUYỆT ĐỐI KHÔNG BAO GỒM CỘT CHỮ VĂN BẢN ĐỀ BÀI: Nếu đề bài in văn bản ở một cột và hình vẽ ở cột bên cạnh, toạ độ xmin/xmax BẮT BUỘC chỉ bao quanh cột hình vẽ, không được lấn sang cột chữ.

Trả về DUY NHẤT một JSON theo đúng cấu trúc:
{
  "found": true,
  "image_box": [ymin, xmin, ymax, xmax]
}
Quy ước: toạ độ ymin, xmin, ymax, xmax chuẩn hoá từ 0 đến 1000 bao trọn vùng hình ảnh (không bao gồm dòng chữ đề bài).
Nếu câu hỏi này KHÔNG có hình minh hoạ kèm theo trong trang, trả về:
{
  "found": false,
  "image_box": null
}`;

      var pageJpegUrl = canvas.toDataURL("image/jpeg", 0.85);
      var b64 = pageJpegUrl.split(",")[1];
      var payload = {
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "image/jpeg", data: b64 } }
            ]
          }
        ],
        generationConfig: {
          responseMimeType: "application/json"
        }
      };

      var res = await window.TMA_AI.generate(payload);
      if (!res.ok) return null;
      var data = await res.json();
      var rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) return null;
      var parsed = safeParseGeminiJson(rawText);
      if (parsed && (parsed.found === true || parsed.image_box)) {
        return parsed.image_box || parsed.box_2d || null;
      }
    } catch (err) {
      console.warn("locateDiagramBoxForQuestion error:", err);
    }
    return null;
  }

  async function cropAndUploadImage(canvas, box) {
    if (!canvas) return "";
    var b = normalizeBoundingBox(box, canvas.width, canvas.height);
    if (!b) return "";

    // Automatically refine crop box against canvas graphic bounds & whitespace separations
    b = refineDiagramCropBox(canvas, b);

    var cropCanvas = document.createElement("canvas");
    cropCanvas.width = b.width;
    cropCanvas.height = b.height;
    var ctx = cropCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, b.width, b.height);
    ctx.drawImage(canvas, b.x0, b.y0, b.width, b.height, 0, 0, b.width, b.height);

    var blob = await new Promise(function(resolve) {
      cropCanvas.toBlob(resolve, "image/webp", 0.92);
    });

    if (window.TMAR2 && typeof window.TMAR2.upload === "function") {
      try {
        var fileName = "crop_" + Date.now() + "_" + Math.random().toString(36).substr(2, 6) + ".webp";
        var objectKey = "data/exams/images/" + fileName;
        var res = await window.TMAR2.upload(objectKey, blob, "image/webp");
        return res.url || (window.TMAR2.publicUrl ? window.TMAR2.publicUrl(objectKey) : "");
      } catch(e) {
        console.warn("Upload R2 error, fallback to DataURL:", e);
        return cropCanvas.toDataURL("image/webp", 0.85);
      }
    }
    return cropCanvas.toDataURL("image/webp", 0.85);
  }

  async function extractPageFigures(canvas, pageIdx, setProgress, basePct) {
    if (!canvas || !window.TMA_AI || typeof window.TMA_AI.generate !== "function") return [];

    try {
      if (setProgress) {
        setProgress(basePct, "AI đang bóc tách hình vẽ trên trang " + (pageIdx + 1) + "...", "Khảo sát bố cục và tách riêng toàn bộ hình minh họa, đồ thị...");
      }

      var jpegUrl = canvas.toDataURL("image/jpeg", 0.85);
      var b64 = jpegUrl.split(",")[1];

      var figurePrompt = `Bạn là chuyên gia phân tích bố cục tài liệu (Document Layout Analysis / OCR AI) chuyên bóc tách đề thi.
Nhiệm vụ: Phát hiện và trích xuất TOÀN BỘ các hình vẽ minh họa, đồ thị hàm số, hình học không gian, sơ đồ mạch điện, bảng biến thiên, bảng số liệu dạng ảnh trong trang tài liệu này.

QUY TẮC BẮT BUỘC ĐỂ CẮT HÌNH VẼ SẠCH 100%:
1. CHỈ KHOANH VÙNG PHẦN HÌNH VẼ NGUYÊN BẢN (drawing / geometry / chart / plot / diagram / schema).
2. TUYỆT ĐỐI KHÔNG BAO GỒM CÁC CỘT CHỮ VĂN BẢN, ĐOẠN VĂN ĐỀ BÀI HOẶC PHƯƠNG ÁN A,B,C,D NẰM CẠNH HÌNH.
3. Nếu đề bài in cột chữ bên trái và hình vẽ 3D/đồ thị bên phải (hoặc ngược lại):
   - TUYỆT ĐỐI CHỈ BAO QUANH CỘT HÌNH VẼ.
   - Biên ngang (xmin, xmax) phải cắt sát mép hình vẽ, cách ly hoàn toàn với cột chữ.
4. Toạ độ chuẩn hoá [ymin, xmin, ymax, xmax] từ 0 đến 1000 bao trọn toàn bộ nét vẽ và ký hiệu của hình.
5. Mô tả chi tiết hình vẽ (các chữ cái đỉnh, trục toạ độ, đặc điểm nhận dạng) để đối chiếu chính xác với câu hỏi.

Nếu trang này KHÔNG có hình vẽ/đồ thị nào: Trả về danh sách rỗng { "figures": [] }.

JSON FORMAT:
{
  "figures": [
    {
      "figure_id": "fig_1",
      "description": "Hình vẽ nắp giếng trời 3D với hệ trục tọa độ Oxyz và góc alpha",
      "box": [ymin, xmin, ymax, xmax]
    }
  ]
}`;

      var payload = {
        contents: [
          {
            role: "user",
            parts: [
              { text: figurePrompt },
              {
                inlineData: {
                  mimeType: "image/jpeg",
                  data: b64
                }
              },
              { text: "Hãy tìm và trả về danh sách tất cả các hình vẽ sạch trên trang này dưới dạng JSON." }
            ]
          }
        ],
        generationConfig: {
          responseMimeType: "application/json"
        }
      };

      var res = await window.TMA_AI.generate(payload);
      if (!res.ok) return [];

      var data = await res.json();
      var rawTxt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawTxt) return [];

      var parsed = safeParseGeminiJson(rawTxt);
      var rawFigs = Array.isArray(parsed.figures) ? parsed.figures : (Array.isArray(parsed) ? parsed : []);

      var extracted = [];
      for (var fi = 0; fi < rawFigs.length; fi++) {
        var rf = rawFigs[fi];
        var box = rf.box || rf.image_box || rf.box_2d;
        if (!box || !Array.isArray(box) || box.length < 4) continue;

        if (setProgress) {
          setProgress(basePct + 1, "Đang xử lý hình vẽ " + (rf.figure_id || (fi + 1)) + "...", "Cắt ảnh độc lập không lẫn chữ...");
        }

        var uploadedUrl = await cropAndUploadImage(canvas, box);
        if (uploadedUrl) {
          var figItem = {
            id: "fig_p" + (pageIdx + 1) + "_" + (rf.figure_id || (fi + 1)),
            figure_id: rf.figure_id || ("fig_" + (fi + 1)),
            description: rf.description || ("Hình vẽ " + (fi + 1) + " trang " + (pageIdx + 1)),
            pageIdx: pageIdx,
            box: box,
            image_url: uploadedUrl
          };
          extracted.push(figItem);
          if (!window.qbExtractedFigures) window.qbExtractedFigures = [];
          window.qbExtractedFigures.push(figItem);
        }
      }

      try {
        localStorage.setItem("tma_tsa_extracted_figures", JSON.stringify(window.qbExtractedFigures || []));
      } catch(e) {}

      return extracted;
    } catch (err) {
      console.warn("extractPageFigures error on page " + pageIdx + ":", err);
      return [];
    }
  }

  window.processAiFileExtract = async function() {
    if (!qbSelectedFiles || qbSelectedFiles.length === 0) {
      window.alert("Vui lòng kéo thả hoặc chọn tệp PDF / ảnh đề thi trước khi quét.");
      return;
    }

    var subjRadio = document.querySelector('input[name="qb-file-subject"]:checked');
    var targetSubject = subjRadio ? subjRadio.value : (selectedSubject || "math");

    var progressContainer = document.getElementById("qb-file-progress-container");
    var progressBar = document.getElementById("qb-file-progress-bar");
    var progressLabel = document.getElementById("qb-file-progress-label");
    var progressPct = document.getElementById("qb-file-progress-pct");
    var logEl = document.getElementById("qb-file-log");
    var scanBtn = document.getElementById("qb-start-scan-btn");

    if (progressContainer) progressContainer.style.display = "flex";
    if (logEl) logEl.innerHTML = "";
    if (scanBtn) {
      scanBtn.disabled = true;
      scanBtn.style.opacity = "0.6";
    }

    function setProgress(pct, label, logMsg) {
      if (progressBar) progressBar.style.width = pct + "%";
      if (progressPct) progressPct.textContent = pct + "%";
      if (progressLabel && label) progressLabel.textContent = label;
      if (logEl && logMsg) {
        var entry = document.createElement("div");
        entry.style.marginBottom = "3px";
        entry.textContent = "• " + logMsg;
        logEl.appendChild(entry);
        logEl.scrollTop = logEl.scrollHeight;
      }
    }

    var totalExtractedQuestions = 0;
    var totalCroppedImages = 0;

    try {
      setProgress(5, "Đang chuẩn bị tệp...", "Bắt đầu bóc tách " + qbSelectedFiles.length + " tệp đính kèm...");

      var pagesToProcess = [];

      for (var fi = 0; fi < qbSelectedFiles.length; fi++) {
        var file = qbSelectedFiles[fi];
        var fName = file.name || "Tệp";
        var isPdf = file.type === "application/pdf" || fName.toLowerCase().endsWith(".pdf");

        if (isPdf) {
          setProgress(10, "Đang đọc file PDF: " + fName, "Nạp PDF engine và giải mã các trang...");
          var pdfLib = await loadPdfJsLib();
          var arrayBuffer = await new Promise(function(res, rej) {
            var reader = new FileReader();
            reader.onload = function(e) { res(e.target.result); };
            reader.onerror = rej;
            reader.readAsArrayBuffer(file);
          });
          var pdfDoc = await pdfLib.getDocument({ data: arrayBuffer }).promise;
          var numPages = pdfDoc.numPages;
          setProgress(15, "Đang kết xuất PDF (" + numPages + " trang)...", fName + ": có " + numPages + " trang.");

          for (var p = 1; p <= numPages; p++) {
            var page = await pdfDoc.getPage(p);
            var viewport = page.getViewport({ scale: 2.0 });
            var cv = document.createElement("canvas");
            cv.width = viewport.width;
            cv.height = viewport.height;
            var ctx = cv.getContext("2d");
            await page.render({ canvasContext: ctx, viewport: viewport }).promise;
            pagesToProcess.push({
              canvas: cv,
              label: fName + " - Trang " + p
            });
          }
        } else {
          setProgress(10, "Đang đọc ảnh: " + fName, "Kết xuất hình ảnh sang canvas...");
          var dataUrl = await new Promise(function(res, rej) {
            var reader = new FileReader();
            reader.onload = function(e) { res(e.target.result); };
            reader.onerror = rej;
            reader.readAsDataURL(file);
          });
          var img = new Image();
          await new Promise(function(res, rej) {
            img.onload = res;
            img.onerror = rej;
            img.src = dataUrl;
          });
          var cv = document.createElement("canvas");
          cv.width = img.naturalWidth || img.width;
          cv.height = img.naturalHeight || img.height;
          var ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0);
          pagesToProcess.push({
            canvas: cv,
            label: fName
          });
        }
      }

      if (pagesToProcess.length === 0) {
        throw new Error("Không tìm thấy trang nào để phân tích.");
      }

      window.qbExamSourcePages = pagesToProcess;

      var visionPrompt = `Bạn là một trợ lý AI EdTech chuyên khảo thí và bóc tách đề thi đánh giá tư duy TMA TSA Bách Khoa cao cấp.
Nhiệm vụ của bạn là phân tích hình ảnh trang đề thi này và trích xuất TOÀN BỘ câu hỏi sang định dạng JSON có cấu trúc chuẩn xác 100%.

QUY TẮC BẮT BUỘC:
1. PHÂN LOẠI DẠNG CÂU HỎI (question_type):
   - "single_choice": Trắc nghiệm 4 lựa chọn A, B, C, D (options: [{"key":"A","text":"..."}, ...], correct_answer: "A").
   - "multiple_choice": Trắc nghiệm chọn nhiều đáp án đúng (correct_answer: "A, B" hoặc mảng).
   - "true_false": Đúng/Sai gồm các mệnh đề a, b, c, d (trường statements: [{"id":"a","text":"..."}, ...], correct_answer: {"a": true, "b": false, ...}). TUYỆT ĐỐI không thêm tiền tố "Mệnh đề a:" vào text.
   - "drag_drop": Kéo thả các thẻ từ (items: [{"id":"i1","text":"..."}, ...], body: [{"type":"text","content":"..."}, {"type":"blank","id":"o1"}], correct_answer: "o1=i1 | o2=i2").
   - "fill_blank": Điền từ/cụm từ hoặc số tự do vào ô trống (question chứa [o1], [o2], correct_answer: "o1=... | o2=...").
   - "numeric_answer": Điền số kết quả (correct_answer: số hoặc chuỗi).

2. CÔNG THỨC TOÁN & LATEX (CỰC KỲ QUAN TRỌNG):
   - Toàn bộ công thức, ký hiệu, biểu thức toán học BẮT BUỘC bọc trong dấu đô-la $ ... $ (ví dụ $f(x) = x^2 + 1$).
   - Tuyệt đối không bọc chữ tiếng Việt thông thường vào khối LaTeX.
   - Escape đúng dấu gạch chéo ngược: dùng \\\\dfrac, \\\\left, \\\\right.

3. TỰ ĐỘNG PHÁT HIỆN HÌNH MINH HỌA & ĐỒ THỊ ĐỂ CẮT (ĐẶC BIỆT CHÚ Ý):
   - Nếu trong câu hỏi có hình vẽ hình học, đồ thị hàm số, sơ đồ mạch điện, bảng biến thiên, bảng số liệu hoặc các cụm từ tham chiếu hình như "(như hình vẽ bên)", "(hình bên)", "(đồ thị bên)", "(xem hình)", "(sơ đồ bên)":
     + BẮT BUỘC đặt "has_image": true
     + BẮT BUỘC trả về "image_box": [ymin, xmin, ymax, xmax] theo toạ độ chuẩn hoá từ 0 đến 1000 bao quanh trọn vẹn toàn bộ vùng hình vẽ đó.
   - Nếu không có hình: "has_image": false, "image_box": null.

4. BÀI ĐỌC / NGỮ LIỆU CHÙM (reading / science):
   - Nếu có đoạn văn ngữ liệu nền đọc chung, đặt vào "group": {"title": "...", "passage": "...", "questions": [...]}.
   - Giữ nguyên các ký hiệu [0], [1], [2] ở đầu các đoạn văn dạng <strong>[1]</strong>.

5. LỜI GIẢI CHI TIẾT ("explanation"):
   - Viết từng bước ngắn gọn, rõ ràng theo kiến thức THPT, có kết luận đáp án rõ ràng.

JSON SCHEMA:
{
  "section_id": "` + targetSubject + `",
  "questions": [
    {
      "question_no": 1,
      "question_type": "single_choice",
      "question": "Nội dung câu hỏi...",
      "has_image": false,
      "image_box": null,
      "options": [{"key":"A","text":"Phương án A"}],
      "statements": [],
      "items": [],
      "body": [],
      "correct_answer": "A",
      "difficulty": 2,
      "topic": "Chủ đề kiến thức",
      "explanation": "Lời giải từng bước..."
    }
  ],
  "group": null
}`;

      window.qbExtractedFigures = [];

      for (var idx = 0; idx < pagesToProcess.length; idx++) {
        var item = pagesToProcess[idx];
        var basePct = 20 + Math.round((idx / pagesToProcess.length) * 70);

        // BƯỚC 1: TÁCH RIÊNG TOÀN BỘ HÌNH VẼ SẠCH TRƯỚC (NHƯ WORD / DOCUMENT LAYOUT ANALYSIS)
        var pageFigures = await extractPageFigures(item.canvas, idx, setProgress, basePct);
        if (pageFigures.length > 0) {
          setProgress(basePct + 2, "Đã tách xong " + pageFigures.length + " hình vẽ sạch trang " + (idx + 1), "Bắt đầu đối chiếu hình vẽ với câu hỏi...");
        }

        // BƯỚC 2: TRÍCH XUẤT CÂU HỎI VÀ ĐỐI CHIẾU HÌNH VẼ
        setProgress(basePct + 3, "AI đang bóc tách câu hỏi: " + item.label + "...", "Gửi ảnh trang (" + (idx + 1) + "/" + pagesToProcess.length + ") tới Gemini Vision...");

        var currentVisionPrompt = visionPrompt;
        if (pageFigures.length > 0) {
          var figListStr = pageFigures.map(function(f) {
            return "- " + f.figure_id + ": " + f.description;
          }).join("\n");
          currentVisionPrompt += "\n\nDANH SÁCH CÁC HÌNH VẼ ĐÃ ĐƯỢC TÁCH RIÊNG TRÊN TRANG NÀY (ĐÃ CÓ SẴN):\n" + figListStr + 
            "\nNẾU CÂU HỎI SỬ DỤNG HÌNH NÀO, BẮT BUỘC ĐẶT \"figure_id\": \"<mã hình tương ứng>\" (ví dụ \"fig_1\").\nNẾU KHÔNG CÓ HÌNH: ĐẶT \"figure_id\": null, \"has_image\": false.";
        }

        var pageJpegUrl = item.canvas.toDataURL("image/jpeg", 0.85);
        var b64 = pageJpegUrl.split(",")[1];

        var payload = {
          contents: [
            {
              role: "user",
              parts: [
                { text: currentVisionPrompt },
                {
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: b64
                  }
                },
                { text: "Hãy trích xuất toàn bộ câu hỏi trong ảnh trang này sang định dạng JSON theo đúng cấu trúc TMA TSA." }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json"
          }
        };

        var response = await window.TMA_AI.generate(payload);
        if (!response.ok) {
          var errBody = await response.text().catch(function() { return ""; });
          throw new Error("Lỗi gọi Gemini AI (HTTP " + response.status + "): " + errBody);
        }
        var resData = await response.json();
        var jsonText = resData.candidates[0].content.parts[0].text;
        if (jsonText) {
          jsonText = jsonText.replace(/\\*text(slash|backslash)/gi, "\\\\")
                             .replace(/extbackslash/gi, "\\\\");
        }
        var parsed = safeParseGeminiJson(jsonText);

        var pageQuestions = [];
        if (Array.isArray(parsed.questions)) {
          pageQuestions = parsed.questions;
        } else if (parsed.data && Array.isArray(parsed.data.questions)) {
          pageQuestions = parsed.data.questions;
        }

        var pageGroup = parsed.group || (parsed.data ? parsed.data.group : null);

        // Process auto crop & figure matching for questions
        for (var qi = 0; qi < pageQuestions.length; qi++) {
          var q = pageQuestions[qi];
          q._source_page_idx = idx;

          var matchedFig = null;
          // 1. Check if AI matched figure_id
          if (q.figure_id && pageFigures.length > 0) {
            matchedFig = pageFigures.find(function(f) {
              return f.figure_id === q.figure_id;
            });
          }

          // 2. Semantic matching against figure descriptions or diagram regex
          if (!matchedFig && pageFigures.length > 0 && DIAGRAM_REGEX.test(q.question || "")) {
            matchedFig = findBestMatchingFigure(q.question, pageFigures);
          }

          if (matchedFig) {
            q.image_url = matchedFig.image_url;
            q.has_image = true;
            q.image_box = matchedFig.box;
            totalCroppedImages++;
            setProgress(basePct + 4, "Khớp hình vẽ " + matchedFig.figure_id + " vào câu " + (q.question_no || (qi + 1)), "Đã đối chiếu thành công hình vẽ sạch!");
          } else {
            // Fallback: If no pre-extracted figure matched, but question has image box or diagram reference
            var rawBox = (q.has_image && q.image_box) ? q.image_box : null;
            var needsTargetedLocalization = (!rawBox && DIAGRAM_REGEX.test(q.question || "")) || 
                                            (rawBox && DIAGRAM_REGEX.test(q.question || "") && Array.isArray(rawBox) && (rawBox[2] - rawBox[0] > 350));

            if (needsTargetedLocalization) {
              setProgress(basePct + 4, "AI đang định vị lại hình vẽ câu " + (q.question_no || (qi + 1)) + "...", "Phát hiện câu hỏi có đồ thị/hình vẽ. Đang tìm toạ độ chính xác 100%...");
              var betterBox = await locateDiagramBoxForQuestion(item.canvas, q.question, q.question_no || (qi + 1));
              if (betterBox) rawBox = betterBox;
            }

            if (rawBox) {
              var croppedUrl = await cropAndUploadImage(item.canvas, rawBox);
              if (croppedUrl) {
                q.image_url = croppedUrl;
                q.has_image = true;
                q.image_box = rawBox;
                totalCroppedImages++;
              }
            }
          }
          cleanTmaQuestionData(q);
        }

        // Process auto crop & figure matching for group passage
        if (pageGroup) {
          var grpFig = null;
          if (pageGroup.figure_id && pageFigures.length > 0) {
            grpFig = pageFigures.find(function(f) { return f.figure_id === pageGroup.figure_id; });
          }
          if (!grpFig && pageFigures.length > 0 && DIAGRAM_REGEX.test(pageGroup.passage || "")) {
            grpFig = findBestMatchingFigure(pageGroup.passage || pageGroup.title || "", pageFigures);
          }
          if (grpFig) {
            pageGroup.passage_image_url = grpFig.image_url;
            if (!pageGroup.stimulus) pageGroup.stimulus = {};
            pageGroup.stimulus.image_url = grpFig.image_url;
            totalCroppedImages++;
          } else {
            var grpBox = (pageGroup.has_image && pageGroup.image_box) ? pageGroup.image_box : null;
            if (!grpBox && DIAGRAM_REGEX.test(pageGroup.passage || "")) {
              grpBox = await locateDiagramBoxForQuestion(item.canvas, pageGroup.passage || pageGroup.title || "Bài đọc", "Ngữ liệu");
            }
            if (grpBox) {
              var grpImg = await cropAndUploadImage(item.canvas, grpBox);
              if (grpImg) {
                pageGroup.passage_image_url = grpImg;
                if (!pageGroup.stimulus) pageGroup.stimulus = {};
                pageGroup.stimulus.image_url = grpImg;
                totalCroppedImages++;
              }
            }
          }

          if (Array.isArray(pageGroup.questions)) {
            for (var gqi = 0; gqi < pageGroup.questions.length; gqi++) {
              var gq = pageGroup.questions[gqi];
              var gqFig = null;
              if (gq.figure_id && pageFigures.length > 0) {
                gqFig = pageFigures.find(function(f) { return f.figure_id === gq.figure_id; });
              }
              if (!gqFig && pageFigures.length > 0 && DIAGRAM_REGEX.test(gq.question || "")) {
                gqFig = findBestMatchingFigure(gq.question, pageFigures);
              }
              if (gqFig) {
                gq.image_url = gqFig.image_url;
                gq.has_image = true;
                totalCroppedImages++;
              } else {
                var gqBox = (gq.has_image && gq.image_box) ? gq.image_box : null;
                if (!gqBox && DIAGRAM_REGEX.test(gq.question || "")) {
                  gqBox = await locateDiagramBoxForQuestion(item.canvas, gq.question, gq.question_no || (gqi + 1));
                }
                if (gqBox) {
                  var croppedUrl = await cropAndUploadImage(item.canvas, gqBox);
                  if (croppedUrl) {
                    gq.image_url = croppedUrl;
                    gq.has_image = true;
                    totalCroppedImages++;
                  }
                }
              }
              cleanTmaQuestionData(gq);
            }
          }
        }

        // Ingest into examObj sections
        var sec = getSection(targetSubject);
        if (!sec) {
          sec = {
            section_id: targetSubject,
            section_label: targetSubject === "math" ? "Tư duy Toán học" : (targetSubject === "reading" ? "Tư duy Đọc hiểu" : "Tư duy Khoa học"),
            layout: targetSubject === "math" ? "single" : "passage"
          };
          if (targetSubject === "math") sec.questions = []; else sec.groups = [];
          if (!examObj.sections) examObj.sections = [];
          examObj.sections.push(sec);
        }

        if (targetSubject === "math") {
          if (!Array.isArray(sec.questions)) sec.questions = [];
          var stagedMath = [];
          try { stagedMath = JSON.parse(localStorage.getItem("tma_tsa_staged_math") || "[]"); } catch(e) {}
          pageQuestions.forEach(function(q) {
            q.question_no = sec.questions.length + 1;
            sec.questions.push(q);
            stagedMath.push(q);
            totalExtractedQuestions++;
          });
          localStorage.setItem("tma_tsa_staged_math", JSON.stringify(stagedMath));
        } else {
          // reading or science
          if (!Array.isArray(sec.groups)) sec.groups = [];
          var stagedKey = "tma_tsa_staged_" + targetSubject;
          var stagedGroups = [];
          try { stagedGroups = JSON.parse(localStorage.getItem(stagedKey) || "[]"); } catch(e) {}

          if (pageGroup) {
            sec.groups.push(pageGroup);
            stagedGroups.push(pageGroup);
            totalExtractedQuestions += (pageGroup.questions ? pageGroup.questions.length : 0);
          } else if (pageQuestions.length > 0) {
            var autoGroup = {
              group_id: "g_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5),
              title: item.label,
              passage: "",
              questions: pageQuestions
            };
            sec.groups.push(autoGroup);
            stagedGroups.push(autoGroup);
            totalExtractedQuestions += pageQuestions.length;
          }
          localStorage.setItem(stagedKey, JSON.stringify(stagedGroups));
        }

        setProgress(basePct + 5, "Trang " + (idx + 1) + " thành công!", "Đã bóc tách " + pageQuestions.length + " câu hỏi từ " + item.label + ".");
      }

      // Persist changes to local storage
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

      setProgress(100, "Hoàn tất xuất sắc!", "Tổng cộng: " + totalExtractedQuestions + " câu hỏi, " + totalCroppedImages + " hình vẽ minh hoạ đã cắt & lưu trữ.");

      setTimeout(function() {
        window.closeQuestionBankModal();
        if (selectedSubject !== targetSubject) {
          window.switchSubjectTab(targetSubject);
        } else {
          window.applyFilters();
        }
        if (window.lucide) window.lucide.createIcons();
        window.alert("🎉 AI BÓC TÁCH ĐỀ THI THÀNH CÔNG!\n\n" +
          "• Tổng số câu hỏi: " + totalExtractedQuestions + " câu\n" +
          "• Đồ thị / hình vẽ tự cắt: " + totalCroppedImages + " ảnh (đã đồng bộ Cloudflare R2)\n" +
          "• Đã nạp thành công vào Ngân hàng câu hỏi " + (targetSubject === "math" ? "Toán học" : (targetSubject === "reading" ? "Đọc hiểu" : "Khoa học")) + "!");
      }, 800);

    } catch (err) {
      console.error("AI File extract error:", err);
      setProgress(0, "Lỗi quét đề thi", "❌ " + (err.message || err));
      window.alert("❌ Đã xảy ra lỗi khi quét đề thi: " + (err.message || err));
    } finally {
      if (scanBtn) {
        scanBtn.disabled = false;
        scanBtn.style.opacity = "1";
      }
    }
  };

  window.processAiSmartExtract = async function() {
    var rawText = document.getElementById("qb-ai-raw-text")?.value || "";
    var statusEl = document.getElementById("qb-ai-status");
    if (!rawText.trim()) {
      window.alert("Vui lòng dán nội dung câu hỏi hoặc JSON trước khi bấm nạp.");
      return;
    }
    var cleanInput = rawText.trim().replace(/\\*text(slash|backslash)/gi, "\\\\").replace(/extbackslash/gi, "\\\\");
    var directParsed = null;
    if (cleanInput.startsWith("{") && cleanInput.endsWith("}")) {
      directParsed = safeParseGeminiJson(cleanInput);
    }
    if (directParsed && (directParsed.section_id || directParsed.questions || directParsed.data)) {
      var sId = directParsed.section_id || selectedSubject || "math";
      var sec = getSection(sId);
      if (!sec) {
        sec = { section_id: sId, section_label: sId === "math" ? "Tư duy Toán học" : (sId === "reading" ? "Tư duy Đọc hiểu" : "Tư duy Khoa học"), layout: sId === "math" ? "single" : "passage" };
        if (sId === "math") sec.questions = []; else sec.groups = [];
        examObj.sections.push(sec);
      }
      var count = 0;
      if (sId === "math") {
        var list = directParsed.questions || (directParsed.data ? directParsed.data.questions : []);
        list.forEach(function(q) {
          cleanTmaQuestionData(q);
          q.question_no = sec.questions.length + 1;
          sec.questions.push(q);
          count++;
        });
      } else {
        var groups = directParsed.groups || (directParsed.data && directParsed.data.group ? [directParsed.data.group] : (directParsed.group ? [directParsed.group] : []));
        groups.forEach(function(g) {
          if (Array.isArray(g.questions)) {
            g.questions.forEach(cleanTmaQuestionData);
          }
          sec.groups.push(g);
          count += (g.questions ? g.questions.length : 1);
        });
      }
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
      window.closeQuestionBankModal();
      if (selectedSubject !== sId) {
        window.switchSubjectTab(sId);
      } else {
        window.applyFilters();
      }
      window.alert("✓ Đã nạp thành công " + count + " câu hỏi / ngữ liệu vào Ngân hàng câu hỏi!");
      return;
    }

    if (statusEl) {
      statusEl.style.display = "block";
      statusEl.style.color = "#2563eb";
      statusEl.textContent = "⏳ AI đang phân tích văn bản...";
    }
    try {
      var prompt = "Hãy bóc tách câu hỏi sau sang JSON theo quy chuẩn TMA TSA (bọc công thức $...$, phân loại question_type single_choice, multiple_choice, true_false, drag_drop, fill_blank, numeric_answer):\n" + rawText;
      var payload = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } };
      var res = await window.TMA_AI.generate(payload);
      var resData = await res.json();
      var jsonText = resData.candidates[0].content.parts[0].text;
      var parsed = safeParseGeminiJson(jsonText);
      var sId = parsed.section_id || selectedSubject || "math";
      var sec = getSection(sId);
      if (!sec) {
        sec = { section_id: sId, section_label: sId === "math" ? "Tư duy Toán học" : (sId === "reading" ? "Tư duy Đọc hiểu" : "Tư duy Khoa học"), layout: sId === "math" ? "single" : "passage" };
        if (sId === "math") sec.questions = []; else sec.groups = [];
        examObj.sections.push(sec);
      }
      var count = 0;
      var list = parsed.questions || (parsed.data ? parsed.data.questions : []);
      list.forEach(function(q) {
        cleanTmaQuestionData(q);
        if (sId === "math") {
          q.question_no = sec.questions.length + 1;
          sec.questions.push(q);
        }
        count++;
      });
      if (sId !== "math" && list.length > 0) {
        sec.groups.push({
          group_id: "g_" + Date.now(),
          title: "Ngữ liệu trích xuất AI",
          passage: "",
          questions: list
        });
      }
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
      window.closeQuestionBankModal();
      if (selectedSubject !== sId) {
        window.switchSubjectTab(sId);
      } else {
        window.applyFilters();
      }
      window.alert("✓ Đã phân tích và nạp thành công " + count + " câu hỏi vào Ngân hàng câu hỏi!");
    } catch(err) {
      if (statusEl) {
        statusEl.style.display = "block";
        statusEl.style.color = "#ef4444";
        statusEl.textContent = "❌ Lỗi: " + err.message;
      }
    }
  };

})();
