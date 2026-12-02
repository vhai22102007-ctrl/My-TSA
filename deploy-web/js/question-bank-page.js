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

  function safeRichHtml(value) {
    if (typeof window.TMAParseRichHTML === "function") return window.TMAParseRichHTML(value);
    return safeHtml(value);
  }

  var targetCode = "TMA_RANDOM_001";
  var examObj = null;
  var indexList = [];

  // Active view state
  var selectedSubject = "math"; // 'math', 'reading', 'science'
  var activeListTab = "math"; // 'math', 'reading', 'science', 'pending'
  var lastBankSubject = "math";
  var modalTargetSubject = "math";
  var editingPendingId = null;
  var pendingQueue = [];
  
  // Selected state for editor
  var selectedGroupId = null; 
  var selectedQuestionIdx = null; 

  // Search/Filter state
  var currentPage = 1;
  var itemsPerPage = 8;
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
  function triggerMathJax(targets) {
    var mj = window.MathJax;
    if (!mj) return;
    var els = Array.isArray(targets) ? targets.filter(Boolean) : undefined;
    if (typeof mj.typesetPromise === "function") {
      mj.typesetPromise(els).catch(function (err) {
        console.warn("MathJax render error:", err);
      });
      return;
    }
    if (mj.startup && mj.startup.promise) {
      mj.startup.promise.then(function () {
        if (typeof mj.typesetPromise === "function") {
          return mj.typesetPromise(els);
        }
        return null;
      }).catch(function () {});
    }
  }

  // Init page
  window.addEventListener("DOMContentLoaded", async function () {
    if (!window.supabaseClient && window.supabase && typeof window.supabase.createClient === "function" && window.SUPABASE_CONFIG) {
      window.supabaseClient = window.supabase.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
    }
    if (window.lucide) window.lucide.createIcons();
    checkAiHealth();
    loadPendingQueue();
    await loadExamData();
    updatePendingCountBadge();
    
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
        var r2Url = window.TMAR2.examUrl(targetCode + ".json") + "?t=" + Date.now();
        var res = await fetch(r2Url, { cache: "no-store" });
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

    (examObj.sections || []).forEach(function (sec) {
      if (sec && Array.isArray(sec.groups)) {
        sec.groups.forEach(function (g, idx) {
          if (g && !g.group_id) {
            g.group_id = g.id || ("g_" + (sec.section_id || "sec") + "_" + (idx + 1));
          }
        });
      }
    });

    try {
      var idxRes = await fetch(window.TMAR2.examUrl("index.json") + "?t=" + Date.now(), { cache: "no-store" });
      if (idxRes.ok) indexList = await idxRes.json();
    } catch (e) {}
  }

  function getSection(id) {
    return (examObj.sections || []).find(s => s.section_id === id);
  }

  function getPendingStorageKey() {
    return "tma_qb_pending_v1_" + targetCode;
  }

  function loadPendingQueue() {
    try {
      var raw = localStorage.getItem(getPendingStorageKey());
      var parsed = raw ? JSON.parse(raw) : [];
      pendingQueue = Array.isArray(parsed) ? parsed.filter(function (x) { return x && x.id && x.data; }) : [];
    } catch (e) {
      pendingQueue = [];
    }
  }

  function savePendingQueue() {
    try {
      localStorage.setItem(getPendingStorageKey(), JSON.stringify(pendingQueue));
    } catch (e) {
      console.warn("Save pending queue error:", e);
    }
    updatePendingCountBadge();
  }

  function updatePendingCountBadge() {
    var pill = document.getElementById("pending-count-pill");
    if (!pill) return;
    var count = Array.isArray(pendingQueue) ? pendingQueue.length : 0;
    pill.textContent = String(count);
    pill.style.display = count > 0 ? "inline-flex" : "none";
  }

  function findPendingItem(pendingId) {
    if (!pendingId) return null;
    return pendingQueue.find(function (x) { return x && x.id === pendingId; }) || null;
  }

  function syncEditorHeaderSaveButtons(isPending) {
    var saveBtn = document.getElementById("editor-save-btn");
    var draftBtn = document.getElementById("editor-save-pending-draft-btn");
    if (draftBtn) {
      draftBtn.style.display = isPending ? "inline-flex" : "none";
    }
    if (saveBtn) {
      if (isPending) {
        saveBtn.style.background = "#16a34a";
        saveBtn.style.borderColor = "#16a34a";
        saveBtn.innerHTML = `<i data-lucide="check-circle-2"></i><span>Lưu vào ngân hàng</span>`;
      } else {
        saveBtn.style.background = "";
        saveBtn.style.borderColor = "";
        saveBtn.innerHTML = `<i data-lucide="save"></i><span>Lưu câu hỏi</span>`;
      }
      if (window.lucide) window.lucide.createIcons();
    }
  }

  function getActiveGroup() {
    if (editingPendingId) {
      var pItem = findPendingItem(editingPendingId);
      return (pItem && pItem.kind === "passage") ? pItem.data : null;
    }
    if (selectedSubject === "math") return null;
    var section = getSection(selectedSubject);
    if (!section || !Array.isArray(section.groups)) return null;
    return section.groups.find(g => g.group_id === selectedGroupId);
  }

  function getActiveQuestion() {
    if (editingPendingId) {
      var pItem = findPendingItem(editingPendingId);
      if (!pItem) return null;
      if (pItem.kind === "math_q") return pItem.data;
      return (pItem.data && Array.isArray(pItem.data.questions)) ? pItem.data.questions[selectedQuestionIdx] : null;
    }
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
    activeListTab = sub;
    editingPendingId = null;
    if (sub !== "pending") {
      selectedSubject = sub;
      lastBankSubject = sub;
      modalTargetSubject = sub;
    } else {
      selectedSubject = lastBankSubject || "math";
    }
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
    var approveAllBtn = document.getElementById("header-approve-all-btn");
    var clearPendingBtn = document.getElementById("header-clear-pending-btn");

    if (sub === "pending") {
      if (pageTitle) pageTitle.textContent = "VỪA NHẬP GẦN ĐÂY (CHỜ DUYỆT)";
      if (addMathBtn) addMathBtn.style.display = "none";
      if (addPassageBtn) addPassageBtn.style.display = "none";
      if (approveAllBtn) approveAllBtn.style.display = "inline-flex";
      if (clearPendingBtn) clearPendingBtn.style.display = "inline-flex";

      document.getElementById("filter-difficulty-wrapper").style.display = "flex";
      document.getElementById("filter-type-wrapper").style.display = "flex";
    } else if (sub === "math") {
      if (pageTitle) pageTitle.textContent = "TƯ DUY TOÁN HỌC";
      if (addMathBtn) addMathBtn.style.display = "inline-flex";
      if (addPassageBtn) addPassageBtn.style.display = "none";
      if (approveAllBtn) approveAllBtn.style.display = "none";
      if (clearPendingBtn) clearPendingBtn.style.display = "none";

      // Show difficulty and type filters for Math
      document.getElementById("filter-difficulty-wrapper").style.display = "flex";
      document.getElementById("filter-type-wrapper").style.display = "flex";
    } else {
      var subText = sub === "reading" ? "TƯ DUY ĐỌC HIỂU" : "TƯ DUY KHOA HỌC";
      if (pageTitle) pageTitle.textContent = subText;
      if (addMathBtn) addMathBtn.style.display = "none";
      if (addPassageBtn) addPassageBtn.style.display = "inline-flex";
      if (approveAllBtn) approveAllBtn.style.display = "none";
      if (clearPendingBtn) clearPendingBtn.style.display = "none";

      // Hide difficulty and type filters (passages contain multiple question types & difficulties)
      document.getElementById("filter-difficulty-wrapper").style.display = "none";
      document.getElementById("filter-type-wrapper").style.display = "none";
    }

    // Refresh Topic Dropdown & Apply Filters
    populateTopicDropdown();
    applyFilters();
  };

  // Populate dynamic topics dropdown
  function populateTopicDropdown() {
    var topicSelect = document.getElementById("filter-topic");
    if (!topicSelect) return;

    var topicsSet = new Set();
    if (activeListTab === "pending") {
      (pendingQueue || []).forEach(function (item) {
        if (!item || !item.data) return;
        if (item.kind === "math_q") {
          if (item.data.topic) topicsSet.add(String(item.data.topic).trim());
        } else {
          if (item.data.topic) topicsSet.add(String(item.data.topic).trim());
          (item.data.questions || []).forEach(function (q) {
            if (q && q.topic) topicsSet.add(String(q.topic).trim());
          });
        }
      });
    } else {
      var section = getSection(selectedSubject);
      if (section) {
        if (selectedSubject === "math") {
          (section.questions || []).forEach(q => {
            if (q.topic) topicsSet.add(q.topic.trim());
          });
        } else {
          (section.groups || []).forEach(g => {
            (g.questions || []).forEach(q => {
              if (q.topic) topicsSet.add(q.topic.trim());
            });
          });
        }
      }
    }

    topicSelect.innerHTML = `<option value="all">Tất cả phân loại (${topicsSet.size})</option>`;
    var sortedTopics = Array.from(topicsSet).sort();
    sortedTopics.forEach(function (topic) {
      var option = document.createElement("option");
      option.value = topic;
      option.textContent = topic;
      topicSelect.appendChild(option);
    });
  }

  // Filter Items (questions for math, groups for passages, or pending queue)
  window.applyFilters = function () {
    var query = (document.getElementById("search-input")?.value || "").toLowerCase().trim();
    var fTopic = document.getElementById("filter-topic")?.value || "all";
    var fDiff = document.getElementById("filter-difficulty")?.value || "all";
    var fType = document.getElementById("filter-type")?.value || "all";

    if (activeListTab === "pending") {
      filteredItems = (pendingQueue || []).map(function (pItem, idx) {
        return {
          type: pItem.kind === "math_q" ? "pending_math" : "pending_passage",
          pendingId: pItem.id,
          subject: pItem.subject || "math",
          ref: pItem.data,
          index: idx,
          codeLabel: "Chờ #" + padZero(idx + 1, 2)
        };
      }).filter(function (item) {
        var data = item.ref || {};
        if (item.type === "pending_math") {
          if (fTopic !== "all" && data.topic !== fTopic) return false;
          if (fDiff !== "all" && String(data.difficulty || 1) !== fDiff) return false;
          if (fType !== "all" && data.question_type !== fType) return false;
          if (query) {
            var codeMatch = item.codeLabel.toLowerCase().includes(query);
            var textMatch = (data.question || "").toLowerCase().includes(query);
            var topicMatch = (data.topic || "").toLowerCase().includes(query);
            if (!codeMatch && !textMatch && !topicMatch) return false;
          }
          return true;
        }
        if (fDiff !== "all" && String(data.difficulty || 1) !== fDiff) return false;
        if (fType !== "all" && !(data.questions || []).some(function (q) { return q.question_type === fType; })) return false;
        if (fTopic !== "all") {
          var hasT = (data.topic === fTopic) || (data.questions || []).some(function (q) { return q.topic === fTopic; });
          if (!hasT) return false;
        }
        if (query) {
          var cMatch = item.codeLabel.toLowerCase().includes(query);
          var tMatch = (data.title || "").toLowerCase().includes(query);
          var pMatch = (data.passage || "").toLowerCase().includes(query);
          var tpMatch = (data.questions || []).some(function (q) { return (q.topic || "").toLowerCase().includes(query); });
          if (!cMatch && !tMatch && !pMatch && !tpMatch) return false;
        }
        return true;
      });
      currentPage = 1;
      renderDatatable();
      return;
    }

    var section = getSection(selectedSubject);
    if (!section) return;

    if (selectedSubject === "math") {
      var list = section.questions || [];
      var mapped = list.map((q, idx) => ({
        type: "math_q",
        ref: q,
        index: idx,
        codeLabel: "Math " + padZero(idx + 1, 3)
      }));
      filteredItems = mapped.filter(function (item) {
        var q = item.ref;
        // Filter by topic
        if (fTopic !== "all" && q.topic !== fTopic) return false;
        // Filter by difficulty
        if (fDiff !== "all" && String(q.difficulty || 1) !== fDiff) return false;
        // Filter by type
        if (fType !== "all" && q.question_type !== fType) return false;
        // Search query (ID + text + topic)
        if (query) {
          var cleanQuery = query.replace(/\s+/g, "");
          var codeLower = item.codeLabel.toLowerCase();
          var codeCompact = codeLower.replace(/\s+/g, "");
          var numShort = "math" + (item.index + 1);
          var idMatch =
            codeLower.includes(query) ||
            codeCompact.includes(cleanQuery) ||
            numShort === cleanQuery ||
            String(q.id || "").toLowerCase().includes(query) ||
            String(q.question_no || "") === cleanQuery;
          var textMatch = (q.question || "").toLowerCase().includes(query);
          var topicMatch = (q.topic || "").toLowerCase().includes(query);
          if (!idMatch && !textMatch && !topicMatch) return false;
        }
        return true;
      });
    } else {
      var list = section.groups || [];
      var prefix = selectedSubject === "reading" ? "Read " : "Sci ";
      var mapped = list.map((g, idx) => {
        if (g && !g.group_id) g.group_id = g.id || ("g_" + selectedSubject + "_" + (idx + 1));
        return {
          type: "passage",
          ref: g,
          id: g.group_id,
          index: idx,
          codeLabel: prefix + padZero(idx + 1, 3)
        };
      });
      filteredItems = mapped.filter(function (item) {
        var g = item.ref;
        // Search query (ID + passage title + passage content + topic)
        if (query) {
          var cleanQuery = query.replace(/\s+/g, "");
          var codeLower = item.codeLabel.toLowerCase();
          var codeCompact = codeLower.replace(/\s+/g, "");
          var numShort = prefix.trim().toLowerCase() + (item.index + 1);
          var idMatch =
            codeLower.includes(query) ||
            codeCompact.includes(cleanQuery) ||
            numShort === cleanQuery ||
            String(g.group_id || "").toLowerCase().includes(query);
          var titleMatch = (g.title || "").toLowerCase().includes(query);
          var passageMatch = (g.passage || "").toLowerCase().includes(query);
          var topicMatch = (g.questions || []).some(q => (q.topic || "").toLowerCase().includes(query));
          if (!idMatch && !titleMatch && !passageMatch && !topicMatch) return false;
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

  function truncateSnippetPreservingMath(str, maxLen) {
    if (!str || str.length <= maxLen) return str;
    var inDollar = false;
    var inParen = false;
    var lastSafeOpenIdx = -1;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === "\\" && i + 1 < str.length) {
        var next = str[i + 1];
        if (next === "(" && !inDollar) {
          if (!inParen) lastSafeOpenIdx = i;
          inParen = true;
          i++;
          continue;
        }
        if (next === ")" && inParen) {
          inParen = false;
          i++;
          if (i + 1 >= maxLen) {
            return str.slice(0, i + 1).trim() + (i + 1 < str.length ? "..." : "");
          }
          continue;
        }
        i++;
        continue;
      }
      if (ch === "$") {
        if (!inDollar) {
          lastSafeOpenIdx = i;
          inDollar = true;
        } else {
          inDollar = false;
          if (i + 1 >= maxLen) {
            return str.slice(0, i + 1).trim() + (i + 1 < str.length ? "..." : "");
          }
        }
      }
      if (i >= maxLen && !inDollar && !inParen) {
        return str.slice(0, maxLen).trim() + "...";
      }
      if (i >= maxLen + 140 && (inDollar || inParen)) {
        var cut = lastSafeOpenIdx > 0 ? lastSafeOpenIdx : maxLen;
        return str.slice(0, cut).trim() + "...";
      }
    }
    if (inDollar || inParen) {
      var cutEnd = lastSafeOpenIdx > 0 ? lastSafeOpenIdx : maxLen;
      return str.slice(0, cutEnd).trim() + "...";
    }
    return str.slice(0, maxLen).trim() + "...";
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

    clean = truncateSnippetPreservingMath(clean, maxLen);

    var snippetHtml = safeHtml(clean);
    if (hasImage) {
      snippetHtml = '<span class="qb-media-badge" title="Câu hỏi có kèm hình ảnh/đồ thị minh họa"><i data-lucide="image" style="width:11px;height:11px;"></i> Hình</span> ' + snippetHtml;
    }
    return snippetHtml;
  }

  // Render datatable list items
  function renderDatatable() {
    var barsHeader = document.getElementById("qb-bars-header");
    var tbody = document.getElementById("qb-table-body");
    var pagBar = document.getElementById("pagination-bar");
    var pagInfo = document.getElementById("pagination-info");
    var prevBtn = document.getElementById("prev-page-btn");
    var nextBtn = document.getElementById("next-page-btn");
    if (!tbody) return;

    if (barsHeader) {
      if (activeListTab === "pending") {
        barsHeader.innerHTML = `
          <span>CHỜ DUYỆT</span>
          <span>MÔN / PHÂN LOẠI</span>
          <span>NỘI DUNG VỪA NHẬP</span>
          <span>DẠNG / SỐ CÂU</span>
          <span>MỨC ĐỘ</span>
          <span class="qb-col-right">THAO TÁC</span>
        `;
      } else if (selectedSubject === "math") {
        barsHeader.innerHTML = `
          <span>ID</span>
          <span>PHÂN LOẠI</span>
          <span>NỘI DUNG CÂU HỎI</span>
          <span>DẠNG CÂU</span>
          <span>MỨC ĐỘ</span>
          <span class="qb-col-right">THAO TÁC</span>
        `;
      } else {
        barsHeader.innerHTML = `
          <span>ID</span>
          <span>PHÂN LOẠI</span>
          <span>NỘI DUNG NGỮ LIỆU</span>
          <span>SỐ CÂU</span>
          <span>MỨC ĐỘ</span>
          <span class="qb-col-right">THAO TÁC</span>
        `;
      }
    }

    tbody.innerHTML = "";

    var totalItems = filteredItems.length;
    var totalPages = Math.ceil(totalItems / itemsPerPage) || 1;

    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    if (pagBar) pagBar.style.display = totalItems === 0 ? "none" : "flex";
    if (prevBtn) prevBtn.disabled = (currentPage === 1 || totalItems === 0);
    if (nextBtn) nextBtn.disabled = (currentPage === totalPages || totalItems === 0);
    renderPaginationControls(totalItems === 0 ? 0 : totalPages);

    if (pagInfo) {
      var unitLabel = activeListTab === "pending" ? "mục chờ duyệt" : (selectedSubject === "math" ? "câu hỏi" : "ngữ liệu");
      pagInfo.innerHTML = `Hiển thị <strong>${totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, totalItems)}</strong> trong tổng số <strong>${totalItems}</strong> ${unitLabel}.`;
    }

    if (totalItems === 0) {
      var emptyMsg = activeListTab === "pending"
        ? "Chưa có câu hỏi nào đang chờ duyệt. Khi bạn Quét đề AI hoặc Dán JSON, câu hỏi sẽ xuất hiện tại đây để bạn kiểm tra trước khi lưu vào ngân hàng."
        : "Không tìm thấy kết quả nào phù hợp với bộ lọc.";
      tbody.innerHTML = `<div class="qb-empty-bars">${emptyMsg}</div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    var startIdx = (currentPage - 1) * itemsPerPage;
    var endIdx = Math.min(startIdx + itemsPerPage, totalItems);

    for (var i = startIdx; i < endIdx; i++) {
      var item = filteredItems[i];
      var card = document.createElement("div");
      card.className = "qb-bar-card";

      var codeLabel = item.codeLabel || "";
      if (!codeLabel) {
        if (item.type === "math_q") {
          codeLabel = "Math " + padZero(item.index + 1, 3);
        } else {
          var prefix = selectedSubject === "reading" ? "Read " : "Sci ";
          codeLabel = prefix + padZero(item.index + 1, 3);
        }
      }

      if (item.type === "pending_math" || item.type === "pending_passage") {
        var pSubjLabel = item.subject === "reading" ? "Đọc hiểu" : (item.subject === "science" ? "Khoa học" : "Toán");
        var pData = item.ref || {};
        var isPendingPassage = (item.type === "pending_passage");
        var pTopicTxt = isPendingPassage
          ? ((pData.questions && pData.questions[0] && pData.questions[0].topic) || pData.topic || pSubjLabel)
          : (pData.topic || "Toán học");
        var pDiff = isPendingPassage
          ? ((pData.questions && pData.questions[0] && Number(pData.questions[0].difficulty)) || Number(pData.difficulty) || 1)
          : (Number(pData.difficulty) || 1);
        var pDiffLabel = pDiff === 3 ? "M3" : (pDiff === 2 ? "M2" : "M1");
        var pDiffClass = pDiff === 3 ? "level-3" : (pDiff === 2 ? "level-2" : "level-1");

        var pTypeBadge = "";
        var pContentHtml = "";
        if (isPendingPassage) {
          var pQCount = Array.isArray(pData.questions) ? pData.questions.length : 0;
          pTypeBadge = `<span class="badge-type">${pQCount} câu</span>`;
          var pClean = getPlainSnippet(pData.passage || "", 110);
          pContentHtml = `
            <div class="qb-bar-title">${escapeHtml(pData.title || "Ngữ liệu mới")}</div>
            <div class="qb-bar-snippet-line">${escapeHtml(pClean || "Không có nội dung văn bản...")}</div>
          `;
        } else {
          var ptLabel = "Trắc nghiệm";
          if (pData.question_type === "true_false") ptLabel = "Đúng / Sai";
          else if (pData.question_type === "numeric_answer" || pData.question_type === "short_answer") ptLabel = "Trả lời ngắn";
          else if (pData.question_type === "fill_blank") ptLabel = "Điền khuyết";
          else if (pData.question_type === "drag_drop") ptLabel = isMatchingDragDropQuestion(pData) ? "Ghép cặp" : "Kéo thả";
          pTypeBadge = `<span class="badge-type type-${pData.question_type || 'single_choice'}">${escapeHtml(ptLabel)}</span>`;
          pContentHtml = `<div class="qb-bar-title" title="${escapeHtml(getPlainSnippet(pData.question || '', 300))}">${getTableSnippet(pData.question || "", 150)}</div>`;
        }

        card.dataset.pendingId = item.pendingId;
        card.onclick = (function(pid) {
          return function() { window.editPendingItem(pid); };
        })(item.pendingId);

        card.innerHTML = `
          <div class="qb-cell qb-cell-id"><span class="qb-bar-id is-pending">${codeLabel}</span></div>
          <div class="qb-cell qb-cell-topic"><span class="qb-topic-pill" title="${escapeHtml(pSubjLabel + ' • ' + pTopicTxt)}">${escapeHtml(pSubjLabel)}: ${escapeHtml(pTopicTxt)}</span></div>
          <div class="qb-cell qb-cell-content">${pContentHtml}</div>
          <div class="qb-cell qb-cell-type">${pTypeBadge}</div>
          <div class="qb-cell qb-cell-diff"><span class="badge-diff ${pDiffClass}"><span class="diff-dot">●</span> ${pDiffLabel}</span></div>
          <div class="qb-cell qb-cell-actions">
            <button type="button" class="qb-bar-approve-btn" onclick="event.stopPropagation(); window.approvePendingItem('${escapeHtml(item.pendingId)}')" title="Lưu ngay vào Ngân hàng câu hỏi">✓ Lưu</button>
            <button type="button" class="qb-bar-detail-btn" onclick="event.stopPropagation(); window.editPendingItem('${escapeHtml(item.pendingId)}')">Kiểm tra &rarr;</button>
            <button type="button" class="qb-action-btn delete-btn" onclick="event.stopPropagation(); window.deletePendingItem('${escapeHtml(item.pendingId)}')" title="Xóa khỏi hàng chờ" aria-label="Xóa"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
          </div>
        `;
      } else if (item.type === "math_q") {
        var q = item.ref;
        var diffNum = Number(q.difficulty) || 1;
        var diffLabel = diffNum === 3 ? "M3" : (diffNum === 2 ? "M2" : "M1");
        var diffTitle = diffNum === 3 ? "Khó" : (diffNum === 2 ? "Trung bình" : "Dễ");
        var diffClass = diffNum === 3 ? "level-3" : (diffNum === 2 ? "level-2" : "level-1");

        var typeLabel = "Trắc nghiệm";
        if (q.question_type === "true_false") typeLabel = "Đúng / Sai";
        else if (q.question_type === "numeric_answer" || q.question_type === "short_answer") typeLabel = "Trả lời ngắn";
        else if (q.question_type === "fill_blank") typeLabel = "Điền khuyết";
        else if (q.question_type === "drag_drop") typeLabel = isMatchingDragDropQuestion(q) ? "Ghép cặp" : "Kéo thả";

        card.onclick = (function(idx) {
          return function() { window.editMathQuestion(idx); };
        })(item.index);

        card.innerHTML = `
          <div class="qb-cell qb-cell-id"><span class="qb-bar-id is-math">${codeLabel}</span></div>
          <div class="qb-cell qb-cell-topic"><span class="qb-topic-pill" title="${escapeHtml(q.topic || 'Khác')}">${escapeHtml(q.topic || "Khác")}</span></div>
          <div class="qb-cell qb-cell-content">
            <div class="qb-bar-title" title="${escapeHtml(getPlainSnippet(q.question, 300))}">${getTableSnippet(q.question || "", 150)}</div>
          </div>
          <div class="qb-cell qb-cell-type"><span class="badge-type type-${q.question_type || 'single_choice'}">${escapeHtml(typeLabel)}</span></div>
          <div class="qb-cell qb-cell-diff"><span class="badge-diff ${diffClass}" title="${diffTitle}"><span class="diff-dot">●</span> ${diffLabel}</span></div>
          <div class="qb-cell qb-cell-actions">
            <button type="button" class="qb-bar-detail-btn" onclick="event.stopPropagation(); window.editMathQuestion(${item.index})">Chi tiết &rarr;</button>
            <button type="button" class="qb-action-btn delete-btn" onclick="event.stopPropagation(); window.deleteMathQuestion(${item.index})" title="Xóa câu hỏi" aria-label="Xóa câu hỏi"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
          </div>
        `;
      } else {
        // Passage Group Row
        var g = item.ref;
        var qList = g.questions || [];
        var qCount = qList.length;
        var pTopic = (qList[0] && qList[0].topic) ? qList[0].topic : (selectedSubject === "science" ? "Khoa học" : "Đọc hiểu");
        var pDiffNum = (qList[0] && Number(qList[0].difficulty)) ? Number(qList[0].difficulty) : 1;
        var pDiffLabel = pDiffNum === 3 ? "M3" : (pDiffNum === 2 ? "M2" : "M1");
        var pDiffTitle = pDiffNum === 3 ? "Khó" : (pDiffNum === 2 ? "Trung bình" : "Dễ");
        var pDiffClass = pDiffNum === 3 ? "level-3" : (pDiffNum === 2 ? "level-2" : "level-1");
        var badgeToneClass = selectedSubject === "reading" ? "is-reading" : "is-science";
        var cleanSnippet = getPlainSnippet(g.passage, 110);
        var cleanTooltip = getPlainSnippet(g.passage, 300);

        card.dataset.groupId = g.group_id || "";
        card.onclick = function() {
          if (this.dataset.groupId) window.editPassage(this.dataset.groupId);
        };

        card.innerHTML = `
          <div class="qb-cell qb-cell-id"><span class="qb-bar-id ${badgeToneClass}">${codeLabel}</span></div>
          <div class="qb-cell qb-cell-topic"><span class="qb-topic-pill" title="${escapeHtml(pTopic)}">${escapeHtml(pTopic)}</span></div>
          <div class="qb-cell qb-cell-content">
            <div class="qb-bar-title" title="${escapeHtml(g.title || 'Chưa đặt tên')}">${escapeHtml(g.title || "Chưa đặt tên")}</div>
            <div class="qb-bar-snippet-line" title="${escapeHtml(cleanTooltip)}">${escapeHtml(cleanSnippet || "Không có nội dung văn bản...")}</div>
          </div>
          <div class="qb-cell qb-cell-type"><span class="badge-type">${qCount} câu</span></div>
          <div class="qb-cell qb-cell-diff"><span class="badge-diff ${pDiffClass}" title="${pDiffTitle}"><span class="diff-dot">●</span> ${pDiffLabel}</span></div>
          <div class="qb-cell qb-cell-actions">
            <button type="button" class="qb-bar-detail-btn" data-group-id="${escapeHtml(g.group_id)}" onclick="event.stopPropagation(); window.editPassage(this.dataset.groupId)">Chi tiết &rarr;</button>
            <button type="button" class="qb-action-btn delete-btn" data-group-id="${escapeHtml(g.group_id)}" data-group-idx="${item.index}" onclick="event.stopPropagation(); window.deletePassage(this.dataset.groupId, Number(this.dataset.groupIdx))" title="Xóa ngữ liệu" aria-label="Xóa ngữ liệu"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
          </div>
        `;
      }

      tbody.appendChild(card);
    }

    if (window.lucide) window.lucide.createIcons();
    triggerMathJax();
  }

  function buildPaginationSequence(current, total) {
    if (total <= 7) {
      var all = [];
      for (var p = 1; p <= total; p++) all.push(p);
      return all;
    }
    var pages = [1];
    var left = Math.max(2, current - 1);
    var right = Math.min(total - 1, current + 1);

    if (current <= 3) right = Math.max(right, 4);
    if (current >= total - 2) left = Math.min(left, total - 3);

    if (left > 2) pages.push("...");
    for (var i = left; i <= right; i++) pages.push(i);
    if (right < total - 1) pages.push("...");
    pages.push(total);
    return pages;
  }

  function renderPaginationControls(totalPages) {
    var container = document.getElementById("pagination-pages");
    if (!container) return;
    container.innerHTML = "";
    if (!totalPages || totalPages < 1) return;

    var seq = buildPaginationSequence(currentPage, totalPages);
    seq.forEach(function (token) {
      if (token === "...") {
        var dots = document.createElement("span");
        dots.className = "qb-page-ellipsis";
        dots.textContent = "...";
        container.appendChild(dots);
        return;
      }
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "qb-page-btn" + (token === currentPage ? " active" : "");
      btn.textContent = String(token);
      btn.setAttribute("aria-label", "Trang " + token);
      if (token === currentPage) {
        btn.setAttribute("aria-current", "page");
      }
      btn.addEventListener("click", function () {
        window.goToPage(token);
      });
      container.appendChild(btn);
    });
  }

  window.goToPage = function (page) {
    var totalPages = Math.ceil(filteredItems.length / itemsPerPage) || 1;
    var target = Math.max(1, Math.min(totalPages, Number(page) || 1));
    if (target === currentPage) return;
    currentPage = target;
    renderDatatable();
  };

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
    editingPendingId = null;
    selectedSubject = "math";
    selectedGroupId = null;
    selectedQuestionIdx = idx;

    document.getElementById("list-view").style.display = "none";
    document.getElementById("editor-view").style.display = "flex";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "none";

    syncEditorHeaderSaveButtons(false);
    var section = getSection("math");
    loadQuestionToEditor(section.questions[idx]);
  };

  window.editPendingItem = function (pendingId) {
    var pItem = findPendingItem(pendingId);
    if (!pItem) return;
    editingPendingId = pendingId;
    selectedSubject = pItem.subject || "math";

    if (pItem.kind === "passage") {
      var grp = pItem.data;
      if (!grp.group_id) grp.group_id = "g_pending_" + Date.now();
      ensureDefaultPassageQuestions(grp, selectedSubject);
      selectedGroupId = grp.group_id;
      selectedQuestionIdx = (grp.questions && grp.questions.length > 0) ? 0 : null;
    } else {
      selectedGroupId = null;
      selectedQuestionIdx = 0;
    }

    document.getElementById("list-view").style.display = "none";
    document.getElementById("editor-view").style.display = "flex";

    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "none";

    syncEditorHeaderSaveButtons(true);
    if (pItem.kind === "passage") {
      loadQuestionToEditor(selectedQuestionIdx !== null ? pItem.data.questions[selectedQuestionIdx] : null, pItem.data);
    } else {
      loadQuestionToEditor(pItem.data);
    }
  };

  function commitPendingItemToBank(pItem) {
    if (!pItem || !pItem.data) return;
    var subj = pItem.subject || "math";
    var sec = ensureTargetSection(subj);
    var cloned = JSON.parse(JSON.stringify(pItem.data));

    if (subj === "math" || pItem.kind === "math_q") {
      cleanTmaQuestionData(cloned, "math");
      cloned.question_no = sec.questions.length + 1;
      sec.questions.push(cloned);
    } else {
      if (!Array.isArray(sec.groups)) sec.groups = [];
      var collision = sec.groups.some(function (g) { return g && g.group_id === cloned.group_id; });
      if (!cloned.group_id || collision) {
        cloned.group_id = "g_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      }
      normalizeGroupData(cloned, subj, cloned.title || "Ngữ liệu");
      sec.groups.push(cloned);
    }
  }

  window.approvePendingItem = function (pendingId) {
    var pItem = findPendingItem(pendingId);
    if (!pItem) return;
    commitPendingItemToBank(pItem);
    pendingQueue = pendingQueue.filter(function (x) { return x.id !== pendingId; });
    savePendingQueue();
    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    populateTopicDropdown();
    applyFilters();
    showToast("✓ Đã duyệt và lưu vào Ngân hàng câu hỏi!");
  };

  window.deletePendingItem = function (pendingId) {
    showConfirmModal("Xóa mục này khỏi hàng chờ duyệt?", function () {
      pendingQueue = pendingQueue.filter(function (x) { return x.id !== pendingId; });
      savePendingQueue();
      populateTopicDropdown();
      applyFilters();
      showToast("✓ Đã xóa khỏi mục Vừa nhập gần đây!");
    });
  };

  window.approveAllPendingItems = function () {
    if (!pendingQueue || pendingQueue.length === 0) {
      showToast("Không có câu hỏi nào trong hàng chờ.");
      return;
    }
    var totalPending = pendingQueue.length;
    showConfirmModal("Duyệt và lưu toàn bộ " + totalPending + " mục đang chờ vào Ngân hàng câu hỏi?", function () {
      pendingQueue.forEach(function (pItem) {
        commitPendingItemToBank(pItem);
      });
      pendingQueue = [];
      savePendingQueue();
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
      populateTopicDropdown();
      applyFilters();
      showToast("✓ Đã duyệt và lưu " + totalPending + " mục vào Ngân hàng câu hỏi!");
    });
  };

  window.clearPendingQueue = function () {
    if (!pendingQueue || pendingQueue.length === 0) return;
    showConfirmModal("Xóa toàn bộ câu hỏi trong mục Vừa nhập gần đây? (Không ảnh hưởng Ngân hàng câu hỏi đã lưu)", function () {
      pendingQueue = [];
      savePendingQueue();
      populateTopicDropdown();
      applyFilters();
      showToast("✓ Đã dọn trống hàng chờ!");
    });
  };

  function createDefaultPassageQuestion(questionNo, subj) {
    return {
      question_no: questionNo,
      question_type: "single_choice",
      question: "",
      difficulty: 1,
      topic: subj === "science" ? "Khoa học" : "Đọc hiểu",
      options: [
        { key: "A", text: "" },
        { key: "B", text: "" },
        { key: "C", text: "" },
        { key: "D", text: "" }
      ],
      correct_answer: "A",
      explanation: "",
      points: 1
    };
  }

  function ensureDefaultPassageQuestions(group, subj) {
    if (!group || (subj !== "reading" && subj !== "science")) return;
    var defaultCount = subj === "reading" ? 10 : 5;
    if (!Array.isArray(group.questions)) group.questions = [];
    if (group.questions.length === 0) {
      for (var i = 1; i <= defaultCount; i++) {
        group.questions.push(createDefaultPassageQuestion(i, subj));
      }
    }
  }

  window.editPassage = function (groupId) {
    editingPendingId = null;
    selectedGroupId = groupId;
    
    var section = getSection(selectedSubject);
    var group = section.groups.find(g => g.group_id === groupId);
    if (!group) return;

    ensureDefaultPassageQuestions(group, selectedSubject);

    // Default to editing first question of group, or empty passage screen
    selectedQuestionIdx = (group.questions && group.questions.length > 0) ? 0 : null;

    document.getElementById("list-view").style.display = "none";
    document.getElementById("editor-view").style.display = "flex";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "none";

    syncEditorHeaderSaveButtons(false);
    loadQuestionToEditor(selectedQuestionIdx !== null ? group.questions[0] : null, group);
  };

  window.backToListView = function () {
    editingPendingId = null;
    syncEditorHeaderSaveButtons(false);
    document.getElementById("editor-view").style.display = "none";
    document.getElementById("list-view").style.display = "block";
    
    var mainHeader = document.querySelector(".studio-header");
    if (mainHeader) mainHeader.style.display = "flex";
    
    if (activeListTab === "pending") {
      selectedSubject = lastBankSubject || "math";
    }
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
      question: "",
      difficulty: 1,
      topic: "Khảo sát hàm số",
      options: [
        { key: "A", text: "" },
        { key: "B", text: "" },
        { key: "C", text: "" },
        { key: "D", text: "" }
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
    var section = getSection(selectedSubject);
    if (!section) return;

    if (!Array.isArray(section.groups)) section.groups = [];
    var newGroupId = "g_" + Date.now();
    var newGroup = {
      group_id: newGroupId,
      title: "",
      passage: "",
      questions: []
    };
    ensureDefaultPassageQuestions(newGroup, selectedSubject);

    section.groups.push(newGroup);
    localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
    localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

    window.editPassage(newGroupId);
  };

  function showConfirmModal(message, onConfirm) {
    var old = document.getElementById("qb-confirm-modal");
    if (old) old.remove();

    var backdrop = document.createElement("div");
    backdrop.id = "qb-confirm-modal";
    backdrop.className = "qb-confirm-backdrop";

    var box = document.createElement("div");
    box.className = "qb-confirm-box";

    var p = document.createElement("p");
    p.className = "qb-confirm-msg";
    p.textContent = message;

    var actions = document.createElement("div");
    actions.className = "qb-confirm-actions";

    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "qb-confirm-cancel";
    cancelBtn.textContent = "Hủy";
    cancelBtn.onclick = function () { backdrop.remove(); };

    var okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "qb-confirm-ok";
    okBtn.textContent = "Xóa";
    okBtn.onclick = function () {
      backdrop.remove();
      if (typeof onConfirm === "function") onConfirm();
    };

    backdrop.addEventListener("click", function (ev) {
      if (ev.target === backdrop) backdrop.remove();
    });

    actions.append(cancelBtn, okBtn);
    box.append(p, actions);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
  }

  // Delete items
  window.deleteMathQuestion = function (idx) {
    showConfirmModal("Bạn có chắc chắn muốn xóa câu hỏi Toán này?", function () {
      var section = getSection("math");
      if (section && Array.isArray(section.questions) && idx >= 0 && idx < section.questions.length) {
        section.questions.splice(idx, 1);
        section.questions.forEach(function (q, i) { q.question_no = i + 1; });
      }

      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

      var savedPage = currentPage;
      populateTopicDropdown();
      applyFilters();
      var maxPages = Math.ceil(filteredItems.length / itemsPerPage) || 1;
      currentPage = Math.min(savedPage, maxPages);
      renderDatatable();
      showToast("✓ Đã xóa câu hỏi Toán!");
    });
  };

  window.deletePassage = function (groupId, fallbackIdx) {
    showConfirmModal("Xóa ngữ liệu này cùng toàn bộ các câu hỏi con?", function () {
      var section = getSection(selectedSubject);
      if (section && Array.isArray(section.groups)) {
        var beforeLen = section.groups.length;
        if (groupId) {
          section.groups = section.groups.filter(function (g) { return g.group_id !== groupId; });
        }
        if (section.groups.length === beforeLen && typeof fallbackIdx === "number" && !isNaN(fallbackIdx) && fallbackIdx >= 0 && fallbackIdx < section.groups.length) {
          section.groups.splice(fallbackIdx, 1);
        }
      }

      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));

      var savedPage = currentPage;
      populateTopicDropdown();
      applyFilters();
      var maxPages = Math.ceil(filteredItems.length / itemsPerPage) || 1;
      currentPage = Math.min(savedPage, maxPages);
      renderDatatable();
      showToast("✓ Đã xóa Ngữ liệu!");
    });
  };

  function unwrapMjxContainers(rawText) {
    if (!rawText || typeof rawText !== "string") return "";
    if (rawText.indexOf("<mjx-container") === -1) return rawText;
    return rawText.replace(/<mjx-container\b[^>]*>[\s\S]*?<mjx-assistive-mml[^>]*>([\s\S]*?)<\/mjx-assistive-mml>[\s\S]*?<\/mjx-container>/gi, function (_m, innerMath) {
      return innerMath || "";
    });
  }

  function stripTemplateDummy(val, regex) {
    if (typeof val !== "string") return "";
    return regex.test(val.trim()) ? "" : val;
  }

  function isMatchingDragDropQuestion(q) {
    if (!q || typeof q !== "object") return false;
    var rawType = String(q.question_type || "").toLowerCase();
    if (rawType === "matching_drag_drop" || rawType === "matching") return true;
    if (rawType !== "drag_drop") return false;
    var bodyParts = Array.isArray(q.body) ? q.body : [];
    for (var i = 0; i < bodyParts.length; i++) {
      if (bodyParts[i] && bodyParts[i].type === "text" && /(?:→|->|=>|—>)/.test(bodyParts[i].content || "")) {
        return true;
      }
    }
    return false;
  }

  function questionTextForEditor(q) {
    if (!q || typeof q !== "object") return "";
    var raw = unwrapMjxContainers(q.question || "");
    if (q.question_type === "drag_drop" && !isMatchingDragDropQuestion(q) && Array.isArray(q.body) && q.body.length > 0) {
      var bodyStr = q.body.map(function (blk) {
        if (!blk) return "";
        if (blk.type === "blank") return "[" + (blk.id || "o1") + "]";
        return unwrapMjxContainers(blk.content || "");
      }).join("");
      if (!raw) {
        raw = bodyStr;
      } else if (!/\[o\d+\]/i.test(raw) && bodyStr) {
        raw = raw.trim() + "\n" + bodyStr;
      }
    } else if (!raw && Array.isArray(q.body) && q.body.length > 0 && !isMatchingDragDropQuestion(q)) {
      raw = q.body.map(function (blk) {
        if (!blk) return "";
        if (blk.type === "blank") return "[" + (blk.id || "o1") + "]";
        return unwrapMjxContainers(blk.content || "");
      }).join("");
    }
    return stripTemplateDummy(raw, /^(?:Nội dung câu hỏi (?:Toán|con) mới\.\.\.)$/i);
  }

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
    if (editingPendingId) {
      var pendingIdx = pendingQueue.findIndex(function (x) { return x && x.id === editingPendingId; });
      codeLabel = "Chờ #" + padZero(pendingIdx !== -1 ? (pendingIdx + 1) : 1, 2);
    } else if (selectedSubject === "math") {
      codeLabel = "Math " + padZero(selectedQuestionIdx + 1, 3);
    } else {
      var section = getSection(selectedSubject);
      var gIdx = section.groups.findIndex(g => g.group_id === selectedGroupId);
      var prefix = selectedSubject === "reading" ? "Read " : "Sci ";
      codeLabel = prefix + padZero(gIdx + 1, 3);
    }
    
    var editorSub = document.getElementById("editor-subtitle");
    if (editorSub) {
      var subTitleTxt = selectedSubject === "math" ? "TƯ DUY TOÁN HỌC" : (selectedSubject === "reading" ? "TƯ DUY ĐỌC HIỂU" : "TƯ DUY KHOA HỌC");
      editorSub.textContent = editingPendingId ? ("CHỜ DUYỆT • " + subTitleTxt) : subTitleTxt;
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
      var cleanGroupTitle = stripTemplateDummy(group.title || "", /^(?:Ngữ liệu (?:Đọc hiểu|Khoa học) số \d+|Ngữ liệu bài đọc mới|Bài đọc số \d+|Chưa đặt tên)$/i);
      var cleanGroupPassage = stripTemplateDummy(group.passage || "", /^Dán đoạn văn ngữ liệu bài đọc mới vào đây\.\.\.$/i);
      
      passageSectionHtml = `
        <div style="border-bottom: 2px solid var(--line); padding-bottom: 12px; margin-bottom: 12px;">
          <div class="passage-collapse-header" data-group-id="${escapeHtml(group.group_id)}" onclick="window.togglePassageCollapse(this.dataset.groupId)">
            <h4 id="qb-passage-collapse-heading" style="margin: 0; font-size: 13.5px; font-weight: 800; color: #1e293b; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="${isCollapsed ? 'chevron-right' : 'chevron-down'}" style="width: 16px; height: 16px;"></i>
              <span>1. Ngữ liệu bài đọc${cleanGroupTitle ? ': ' + escapeHtml(cleanGroupTitle) : ''}</span>
            </h4>
            <span style="font-size: 12px; color: #135c97; font-weight: 700;">${isCollapsed ? 'Hiện' : 'Ẩn'}</span>
          </div>
          <div id="passage-editor-body" style="display: ${isCollapsed ? 'none' : 'block'}; margin-top: 10px;">
            <label class="field" style="margin-bottom: 10px;">
              <span>Tiêu đề bài đọc</span>
              <input type="text" id="g-title" value="${escapeHtml(cleanGroupTitle)}" placeholder="Nhập tiêu đề bài đọc..." style="font-weight: 700; height: 38px;" oninput="window.syncPassageMetaLive()">
            </label>
            <label class="field">
              <span>Đoạn văn ngữ liệu</span>
              <textarea id="g-passage" rows="6" style="min-height: 100px; font-family: inherit; font-size: 13px;" placeholder="Nhập đoạn văn ngữ liệu..." oninput="window.syncPassageMetaLive()">${escapeHtml(cleanGroupPassage)}</textarea>
            </label>
          </div>
        </div>
      `;
    }

    var qType = q.question_type || "single_choice";
    var isMatchingMode = isMatchingDragDropQuestion(q);
    var uiQType = isMatchingMode ? "matching_drag_drop" : qType;
    var diff = q.difficulty || 1;
    var topic = q.topic || "";
    var pillsBarHeaderHtml = "";

    var showExtraMeta = (selectedSubject === "math");
    var gridStyle = showExtraMeta 
      ? 'display: grid; grid-template-columns: 1.3fr 0.85fr 1.25fr; gap: 12px; margin-bottom: 14px;' 
      : 'display: block; margin-bottom: 14px;';

    var formHtml = `
      ${passageSectionHtml}
      
      <div>
        ${pillsBarHeaderHtml}

        <div style="${gridStyle}">
          <label class="field" style="${showExtraMeta ? '' : 'max-width: 340px;'}">
            <span>Dạng câu hỏi</span>
            <select id="q-type" onchange="window.onEditorQTypeChange()" class="filter-control" style="cursor: pointer; height: 38px;">
              <option value="single_choice" ${uiQType === "single_choice" ? "selected" : ""}>Trắc nghiệm 4 lựa chọn</option>
              <option value="multiple_choice" ${uiQType === "multiple_choice" ? "selected" : ""}>Trắc nghiệm nhiều lựa chọn</option>
              <option value="true_false" ${uiQType === "true_false" ? "selected" : ""}>Trắc nghiệm Đúng/Sai</option>
              <option value="numeric_answer" ${uiQType === "numeric_answer" ? "selected" : ""}>Điền số tự do</option>
              <option value="fill_blank" ${uiQType === "fill_blank" ? "selected" : ""}>Điền khuyết ô trống</option>
              <option value="drag_drop" ${uiQType === "drag_drop" ? "selected" : ""}>Kéo thả thẻ từ</option>
              <option value="matching_drag_drop" ${uiQType === "matching_drag_drop" ? "selected" : ""}>Kéo thả ghép cặp (A, B → 1, 2)</option>
            </select>
          </label>
          <div style="display: ${showExtraMeta ? 'block' : 'none'};">
            <label class="field">
              <span>Độ khó</span>
              <select id="q-difficulty" class="filter-control" style="cursor: pointer; height: 38px;">
                <option value="1" ${diff === 1 ? "selected" : ""}>M1 (Dễ)</option>
                <option value="2" ${diff === 2 ? "selected" : ""}>M2 (Trung bình)</option>
                <option value="3" ${diff === 3 ? "selected" : ""}>M3 (Khó)</option>
              </select>
            </label>
          </div>
          <div style="display: ${showExtraMeta ? 'block' : 'none'};">
            <label class="field">
              <span>Chuyên đề</span>
              <input type="text" id="q-topic" value="${escapeHtml(topic || (selectedSubject === 'math' ? 'Toán học' : (selectedSubject === 'science' ? 'Khoa học' : 'Đọc hiểu')))}" class="filter-control" placeholder="Chuyên đề..." style="height: 38px;">
            </label>
          </div>
        </div>

        <div id="q-text-field-wrap" class="field" style="margin-bottom: 14px; display: ${uiQType === 'matching_drag_drop' ? 'none' : 'block'};">
          <div class="qb-field-label-row">
            <span>Đề bài</span>
            <button type="button" id="qb-insert-blank-btn" class="qb-insert-blank-btn" style="display: ${(uiQType === 'drag_drop' || uiQType === 'fill_blank') ? 'inline-flex' : 'none'}; align-items: center;" onclick="window.insertBlankIntoQuestionText()">+ Chèn ô trống</button>
          </div>
          <textarea id="q-text" rows="4" style="min-height: 90px; font-size: 13.5px; font-family: inherit; width: 100%;" placeholder="Nhập đề bài..." oninput="window.onEditorQuestionTextInput()">${escapeHtml(questionTextForEditor(q))}</textarea>
        </div>

        <div id="q-fields-container" style="margin-bottom: 14px;"></div>

        <div class="field" style="margin-bottom: 4px;">
          <div class="qb-field-label-row">
            <span>Lời giải chi tiết</span>
            <div class="qb-exp-actions">
              <input type="file" id="qb-exp-img-input" accept="image/*" style="display: none;" onchange="window.handleExplanationImageUpload(this)">
              <button type="button" class="qb-exp-img-btn" onclick="window.triggerExplanationImageUpload()" title="Chọn hoặc dán ảnh (Ctrl+V) vào lời giải chi tiết">
                <i data-lucide="image-plus" style="width:13px;height:13px;"></i>
                <span>Chèn ảnh</span>
              </button>
              <button type="button" id="qb-ai-solve-btn" class="qb-ai-solve-btn" onclick="window.runQbAiSolveOneClick()" title="AI tự động giải chi tiết chuẩn form Word">
                <i data-lucide="sparkles"></i>
                <span>AI Giải chi tiết</span>
              </button>
            </div>
          </div>
          <textarea id="q-explanation" rows="5" style="min-height: 110px; font-size: 13px; font-family: inherit; width: 100%;" placeholder="Nhập lời giải chi tiết, dán ảnh (Ctrl+V) hoặc bấm AI Giải chi tiết..." oninput="window.updateLivePreview()">${escapeHtml(unwrapMjxContainers(q.explanation || q.solution_details || ""))}</textarea>
        </div>
      </div>
    `;

    qForm.innerHTML = formHtml;
    if (window.lucide) window.lucide.createIcons();

    // Populate question-type fields defensively
    populateTypeFields(q, uiQType);

    // Live preview update
    updateLivePreview();
  }

  function renderPassageOnlyForm(group) {
    var isCollapsed = localStorage.getItem("tma_qb_passage_collapsed_" + group.group_id) === "true";
    var cleanGroupTitle = stripTemplateDummy(group.title || "", /^(?:Ngữ liệu (?:Đọc hiểu|Khoa học) số \d+|Ngữ liệu bài đọc mới|Bài đọc số \d+|Chưa đặt tên)$/i);
    var cleanGroupPassage = stripTemplateDummy(group.passage || "", /^Dán đoạn văn ngữ liệu bài đọc mới vào đây\.\.\.$/i);
    var formHtml = `
      <div style="border-bottom: 2px solid var(--line); padding-bottom: 12px; margin-bottom: 12px;">
        <div class="passage-collapse-header" data-group-id="${escapeHtml(group.group_id)}" onclick="window.togglePassageCollapse(this.dataset.groupId)">
          <h4 id="qb-passage-collapse-heading" style="margin: 0; font-size: 13.5px; font-weight: 800; color: #1e293b; display: flex; align-items: center; gap: 6px;">
            <i data-lucide="${isCollapsed ? 'chevron-right' : 'chevron-down'}" style="width: 16px; height: 16px;"></i>
            <span>1. Ngữ liệu bài đọc${cleanGroupTitle ? ': ' + escapeHtml(cleanGroupTitle) : ''}</span>
          </h4>
          <span style="font-size: 12px; color: #135c97; font-weight: 700;">${isCollapsed ? 'Hiện' : 'Ẩn'}</span>
        </div>
        <div id="passage-editor-body" style="display: ${isCollapsed ? 'none' : 'block'}; margin-top: 10px;">
          <label class="field" style="margin-bottom: 10px;">
            <span>Tiêu đề bài đọc</span>
            <input type="text" id="g-title" value="${escapeHtml(cleanGroupTitle)}" placeholder="Nhập tiêu đề bài đọc..." style="font-weight: 700; height: 38px;" oninput="window.syncPassageMetaLive()">
          </label>
          <label class="field">
            <span>Đoạn văn ngữ liệu</span>
            <textarea id="g-passage" rows="7" style="min-height: 120px; font-family: inherit; font-size: 13px;" placeholder="Nhập đoạn văn ngữ liệu..." oninput="window.syncPassageMetaLive()">${escapeHtml(cleanGroupPassage)}</textarea>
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
    if (group && selectedQuestionIdx !== null && document.getElementById("q-type")) {
      group.questions[selectedQuestionIdx] = collectFormQuestion();
    }
    var q = getActiveQuestion();
    loadQuestionToEditor(q, group);
  };

  // Sync Passage Live
  window.syncPassageMetaLive = function () {
    var group = getActiveGroup();
    if (group) {
      var tEl = document.getElementById("g-title");
      var pEl = document.getElementById("g-passage");
      if (tEl) group.title = tEl.value;
      if (pEl) group.passage = pEl.value;
      if (group.stimulus) group.stimulus.content = group.passage;
      var headingSpan = document.querySelector("#qb-passage-collapse-heading span");
      if (headingSpan) {
        headingSpan.textContent = "1. Ngữ liệu bài đọc" + (group.title ? ": " + group.title : "");
      }
      window.updateLivePreview();
    }
  };

  // Render question tabs horizontally
  function renderQuestionPills(questions) {
    if (!Array.isArray(questions)) return "";
    var pillsHtml = "";
    
    questions.forEach(function (q, idx) {
      var isSelected = (selectedQuestionIdx === idx);
      var diffLabel = q.difficulty === 3 ? "M3" : (q.difficulty === 2 ? "M2" : "M1");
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
    var group = getActiveGroup();
    if (group && selectedQuestionIdx !== null && selectedQuestionIdx !== idx && document.getElementById("q-type")) {
      group.questions[selectedQuestionIdx] = collectFormQuestion();
    }
    selectedQuestionIdx = idx;
    var q = getActiveQuestion();
    loadQuestionToEditor(q, group);
    var activeRow = document.querySelector("#preview-area .split-question-row.is-active-row");
    if (activeRow && typeof activeRow.scrollIntoView === "function") {
      activeRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  // Add new question through pills bar
  window.addNewQuestionPill = function () {
    var section = getSection(selectedSubject);
    if (!section) return;

    var newQ = {
      question_no: 1,
      question_type: "single_choice",
      question: "",
      difficulty: 1,
      topic: selectedSubject === "math" ? "Toán học" : "Đọc hiểu",
      options: [
        { key: "A", text: "" },
        { key: "B", text: "" },
        { key: "C", text: "" },
        { key: "D", text: "" }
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

    if (editingPendingId) {
      savePendingQueue();
    } else {
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
    }
    showToast("✓ Đã thêm câu hỏi con mới!");
  };

  // Delete current question pill
  window.deleteCurrentQuestionPill = function () {
    if (selectedQuestionIdx === null) return;
    if (!confirm("Bạn có chắc chắn muốn xóa câu hỏi con này?")) return;

    if (editingPendingId) {
      var pItem = findPendingItem(editingPendingId);
      if (pItem && pItem.kind === "passage" && pItem.data && Array.isArray(pItem.data.questions)) {
        pItem.data.questions.splice(selectedQuestionIdx, 1);
        pItem.data.questions.forEach(function (q, idx) { q.question_no = idx + 1; });
        selectedQuestionIdx = pItem.data.questions.length > 0 ? 0 : null;
        loadQuestionToEditor(pItem.data.questions[0] || null, pItem.data);
        savePendingQueue();
        showToast("✓ Đã xóa câu hỏi con!");
      }
      return;
    }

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

  function renderDragDropEditorState(itemsList, blankMap, blankIds) {
    var container = document.getElementById("q-fields-container");
    if (!container) return;

    var cleanItems = (itemsList || []).filter(function (s) { return s !== null && s !== undefined; });
    if (cleanItems.length === 0) cleanItems = ["", ""];

    var hiddenItemsStr = cleanItems.map(function (s) { return s.trim(); }).filter(Boolean).join(" | ");
    var corrPairs = [];
    blankIds.forEach(function (bid) {
      if (blankMap[bid]) corrPairs.push(bid + "=" + blankMap[bid]);
    });

    var chipsHtml = cleanItems.map(function (txt, idx) {
      var safeVal = escapeHtml(txt);
      var sizeCh = Math.max(6, Math.min(24, (txt || "").length + 2));
      return `
        <span class="drag-chip qb-dd-chip-item" data-chip-idx="${idx}">
          <input type="text" class="qb-dd-chip-input" value="${safeVal}" size="${sizeCh}" data-chip-idx="${idx}" oninput="window.onDragChipTextInput(this)" placeholder="Nhãn ${idx + 1}">
          <button type="button" class="qb-dd-chip-del" onclick="window.removeDragChip(${idx})" title="Xóa thẻ" aria-label="Xóa thẻ">&times;</button>
        </span>
      `;
    }).join("");

    var blanksHtml = blankIds.map(function (bid, bIdx) {
      var assigned = blankMap[bid] || "";
      var choiceBtns = cleanItems.map(function (txt, idx) {
        var trimmed = (txt || "").trim();
        var itemId = "item" + (idx + 1);
        var shortId = "i" + (idx + 1);
        var isSelected = assigned && (assigned === trimmed || assigned === itemId || assigned === shortId);
        return `
          <button type="button" class="drag-chip qb-dd-choice-chip ${isSelected ? 'is-selected' : ''}" onclick="window.assignDragBlankByIdx(${bIdx}, ${idx})">
            ${escapeHtml(trimmed || ("Thẻ " + (idx + 1)))}
          </button>
        `;
      }).join("");

      return `
        <div class="qb-dd-blank-row">
          <span class="qb-dd-blank-badge">Ô ${bIdx + 1} (${escapeHtml(bid)})</span>
          <div class="qb-dd-blank-choices">${choiceBtns}</div>
        </div>
      `;
    }).join("");

    container.innerHTML = `
      <div class="qb-dd-editor">
        <input type="hidden" id="drag-items" value="${escapeHtml(hiddenItemsStr)}">
        <input type="hidden" id="drag-corr" value="${escapeHtml(corrPairs.join(" | "))}">
        <div>
          <div class="qb-dd-section-head">
            <span class="qb-dd-section-title">Thẻ kéo thả</span>
            <button type="button" class="qb-dd-add-btn" onclick="window.addDragChip()">+ Thêm thẻ</button>
          </div>
          <div class="drag-pool qb-dd-pool-editor">${chipsHtml}</div>
        </div>
        <div>
          <div class="qb-dd-section-head">
            <span class="qb-dd-section-title">Đáp án từng ô trống ([o1], [o2]...)</span>
          </div>
          <div class="qb-dd-blanks-list">${blanksHtml}</div>
        </div>
      </div>
    `;
  }

  function resolveMatchingBlankIdx(rawVal, origItems, itemsList) {
    if (rawVal === undefined || rawVal === null || rawVal === "") return -1;
    var valStr = String(rawVal).trim();
    if (Array.isArray(origItems)) {
      var origIdx = origItems.findIndex(function (it) { return it && String(it.id) === valStr; });
      if (origIdx !== -1 && origIdx < itemsList.length) return origIdx;
    }
    var m = valStr.match(/^(?:i|item)?(\d+)$/i);
    if (m) {
      var numIdx = parseInt(m[1], 10) - 1;
      if (numIdx >= 0 && numIdx < itemsList.length) return numIdx;
    }
    var txtIdx = itemsList.findIndex(function (t) { return (t || "").trim() === valStr; });
    return txtIdx;
  }

  function extractMatchingRowsFromQuestion(q) {
    var rows = [];
    var bodyParts = Array.isArray(q && q.body) ? q.body : [];
    var acc = "";
    bodyParts.forEach(function (part) {
      if (!part) return;
      if (part.type === "text") {
        acc += (part.content || "");
      } else if (part.type === "blank") {
        var cleanPrompt = String(acc || "").trim()
          .replace(/^[\r\n\s]+/, "")
          .replace(/^([0-9❶❷❸❹❺❻❼❽❾❿]+)[\.\)\s\-\:]*/, "")
          .replace(/\s*(?:→|->|=>|—>)\s*$/, "")
          .trim();
        rows.push({
          blankId: part.id || ("o" + (rows.length + 1)),
          prompt: cleanPrompt
        });
        acc = "";
      }
    });
    return rows;
  }

  function renderMatchingDragDropEditorState(itemsList, matchingRows, blankMap) {
    var container = document.getElementById("q-fields-container");
    if (!container) return;

    var cleanItems = Array.isArray(itemsList) ? itemsList.slice() : [];
    while (cleanItems.length < 2) cleanItems.push("");

    var cleanRows = Array.isArray(matchingRows) ? matchingRows.slice() : [];
    if (cleanRows.length === 0) {
      cleanRows = [
        { blankId: "o1", prompt: "" },
        { blankId: "o2", prompt: "" },
        { blankId: "o3", prompt: "" },
        { blankId: "o4", prompt: "" }
      ];
    }

    var optCardsHtml = cleanItems.map(function (txt, idx) {
      var letter = String.fromCharCode(65 + idx);
      return `
        <div class="qb-mm-opt-card" data-opt-idx="${idx}">
          <span class="qb-mm-circle">${letter}</span>
          <input type="text" class="qb-mm-opt-input" data-opt-idx="${idx}" value="${escapeHtml(txt || "")}" placeholder="Phương án ${letter}..." oninput="window.onMatchingOptionInput(this)">
          <button type="button" class="qb-dd-chip-del" onclick="window.removeMatchingOption(${idx})" title="Xóa phương án" aria-label="Xóa phương án">&times;</button>
        </div>
      `;
    }).join("");

    var rowsHtml = cleanRows.map(function (row, rIdx) {
      var rowNum = rIdx + 1;
      var bid = row.blankId || ("o" + rowNum);
      var assignedRaw = (blankMap && blankMap[bid]) || "";
      var assignedIdx = resolveMatchingBlankIdx(assignedRaw, null, cleanItems);

      var letterBtns = cleanItems.map(function (optTxt, optIdx) {
        var letter = String.fromCharCode(65 + optIdx);
        var isSel = (assignedIdx === optIdx);
        var optTitle = (optTxt || "").trim() || ("Phương án " + letter);
        return `<button type="button" class="qb-mm-letter-btn ${isSel ? 'is-selected' : ''}" data-opt-idx="${optIdx}" title="${escapeHtml(optTitle)}" onclick="window.assignMatchingAnswer(${rIdx}, ${optIdx})">${letter}</button>`;
      }).join("");

      return `
        <div class="qb-mm-row" data-row-idx="${rIdx}" data-blank-id="${escapeHtml(bid)}">
          <div class="qb-mm-row-left">
            <span class="qb-mm-circle">${rowNum}</span>
            <input type="text" class="qb-mm-prompt-input" data-row-idx="${rIdx}" value="${escapeHtml(row.prompt || "")}" placeholder="Vế trái dòng ${rowNum}..." oninput="window.onMatchingRowPromptInput()">
          </div>
          <span class="qb-mm-arrow" aria-hidden="true">→</span>
          <div class="qb-mm-answer-pills">${letterBtns}</div>
          <button type="button" class="qb-dd-chip-del qb-mm-row-del" onclick="window.removeMatchingRow(${rIdx})" title="Xóa dòng" aria-label="Xóa dòng">&times;</button>
        </div>
      `;
    }).join("");

    container.innerHTML = `
      <div class="qb-mm-editor">
        <div class="qb-mm-pool-box">
          <div class="qb-dd-section-head">
            <span class="qb-dd-section-title" style="color: #c2272d;">Danh sách thẻ đáp án (A, B, C...)</span>
            <button type="button" class="qb-dd-add-btn" onclick="window.addMatchingOption()">+ Thêm phương án</button>
          </div>
          <div class="qb-mm-options-grid">${optCardsHtml}</div>
        </div>
        <div class="qb-mm-rows-box">
          <div class="qb-dd-section-head">
            <span class="qb-dd-section-title">Các dòng ghép nối & đáp án đúng (1, 2, 3...)</span>
            <button type="button" class="qb-dd-add-btn" onclick="window.addMatchingRow()">+ Thêm dòng</button>
          </div>
          <div class="qb-mm-rows-list">${rowsHtml}</div>
        </div>
      </div>
    `;
  }

  function readCurrentMatchingEditorData() {
    var itemsList = Array.from(document.querySelectorAll(".qb-mm-opt-input")).map(function (el) {
      return el.value;
    });
    var matchingRows = [];
    var blankMap = {};
    document.querySelectorAll(".qb-mm-row").forEach(function (rowEl, rIdx) {
      var bid = rowEl.getAttribute("data-blank-id") || ("o" + (rIdx + 1));
      var promptVal = rowEl.querySelector(".qb-mm-prompt-input")?.value || "";
      matchingRows.push({ blankId: bid, prompt: promptVal });
      var selBtn = rowEl.querySelector(".qb-mm-letter-btn.is-selected");
      if (selBtn) {
        var optIdx = Number(selBtn.getAttribute("data-opt-idx"));
        if (Number.isFinite(optIdx)) {
          blankMap[bid] = "i" + (optIdx + 1);
        }
      }
    });
    return { itemsList: itemsList, matchingRows: matchingRows, blankMap: blankMap };
  }

  window.onMatchingOptionInput = function (el) {
    if (el) {
      var idx = Number(el.getAttribute("data-opt-idx"));
      var letter = String.fromCharCode(65 + idx);
      var newTitle = (el.value || "").trim() || ("Phương án " + letter);
      document.querySelectorAll('.qb-mm-letter-btn[data-opt-idx="' + idx + '"]').forEach(function (btn) {
        btn.title = newTitle;
      });
    }
    window.updateLivePreview();
  };

  window.onMatchingRowPromptInput = function () {
    window.updateLivePreview();
  };

  window.addMatchingOption = function () {
    var data = readCurrentMatchingEditorData();
    data.itemsList.push("");
    renderMatchingDragDropEditorState(data.itemsList, data.matchingRows, data.blankMap);
    window.updateLivePreview();
  };

  window.removeMatchingOption = function (idx) {
    var data = readCurrentMatchingEditorData();
    if (data.itemsList.length <= 2) return;
    data.itemsList.splice(idx, 1);
    var nextMap = {};
    Object.keys(data.blankMap).forEach(function (bid) {
      var m = String(data.blankMap[bid] || "").match(/^(?:i|item)?(\d+)$/i);
      if (!m) return;
      var oldIdx = parseInt(m[1], 10) - 1;
      if (oldIdx < idx) nextMap[bid] = "i" + (oldIdx + 1);
      else if (oldIdx > idx) nextMap[bid] = "i" + oldIdx;
    });
    renderMatchingDragDropEditorState(data.itemsList, data.matchingRows, nextMap);
    window.updateLivePreview();
  };

  window.addMatchingRow = function () {
    var data = readCurrentMatchingEditorData();
    var maxNum = 0;
    data.matchingRows.forEach(function (r) {
      var m = String(r.blankId || "").match(/^o(\d+)$/i);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    });
    data.matchingRows.push({ blankId: "o" + (Math.max(maxNum, data.matchingRows.length) + 1), prompt: "" });
    renderMatchingDragDropEditorState(data.itemsList, data.matchingRows, data.blankMap);
    window.updateLivePreview();
  };

  window.removeMatchingRow = function (rIdx) {
    var data = readCurrentMatchingEditorData();
    if (data.matchingRows.length <= 1) return;
    var removed = data.matchingRows.splice(rIdx, 1)[0];
    if (removed && removed.blankId) delete data.blankMap[removed.blankId];
    renderMatchingDragDropEditorState(data.itemsList, data.matchingRows, data.blankMap);
    window.updateLivePreview();
  };

  window.assignMatchingAnswer = function (rIdx, optIdx) {
    var data = readCurrentMatchingEditorData();
    var row = data.matchingRows[rIdx];
    if (!row || !row.blankId) return;
    var targetId = "i" + (optIdx + 1);
    if (data.blankMap[row.blankId] === targetId) {
      delete data.blankMap[row.blankId];
    } else {
      Object.keys(data.blankMap).forEach(function (otherBid) {
        if (data.blankMap[otherBid] === targetId) delete data.blankMap[otherBid];
      });
      data.blankMap[row.blankId] = targetId;
    }
    renderMatchingDragDropEditorState(data.itemsList, data.matchingRows, data.blankMap);
    window.updateLivePreview();
  };

  function readCurrentDragEditorData() {
    var inputs = Array.from(document.querySelectorAll(".qb-dd-chip-input"));
    var itemsList = inputs.map(function (el) { return el.value; });
    var corrInput = document.getElementById("drag-corr");
    var blankMap = {};
    if (corrInput && corrInput.value) {
      corrInput.value.split("|").forEach(function (pair) {
        var parts = pair.split("=");
        if (parts.length === 2) blankMap[parts[0].trim()] = parts[1].trim();
      });
    }
    var blankIds = detectBlankIdsFromForm(blankMap);
    return { itemsList: itemsList, blankMap: blankMap, blankIds: blankIds };
  }

  function detectBlankIdsFromForm(blankMap) {
    var qTextVal = document.getElementById("q-text")?.value || "";
    var found = [];
    var rx = /\[(o\d+)\]/gi;
    var m;
    while ((m = rx.exec(qTextVal)) !== null) {
      var bid = m[1].toLowerCase();
      if (found.indexOf(bid) === -1) found.push(bid);
    }
    if (blankMap && typeof blankMap === "object") {
      Object.keys(blankMap).forEach(function (k) {
        if (found.indexOf(k) === -1) found.push(k);
      });
    }
    if (found.length === 0) found.push("o1");
    return found;
  }

  window.onDragChipTextInput = function (el) {
    if (el) el.size = Math.max(6, Math.min(24, (el.value || "").length + 2));
    var data = readCurrentDragEditorData();
    var hiddenItems = document.getElementById("drag-items");
    if (hiddenItems) {
      hiddenItems.value = data.itemsList.map(function (s) { return s.trim(); }).filter(Boolean).join(" | ");
    }
    document.querySelectorAll(".qb-dd-blank-row").forEach(function (row, bIdx) {
      var bid = data.blankIds[bIdx];
      var btns = row.querySelectorAll(".qb-dd-choice-chip");
      data.itemsList.forEach(function (txt, idx) {
        if (btns[idx]) btns[idx].textContent = (txt || "").trim() || ("Thẻ " + (idx + 1));
      });
    });
    window.updateLivePreview();
  };

  window.addDragChip = function () {
    var data = readCurrentDragEditorData();
    data.itemsList.push("");
    renderDragDropEditorState(data.itemsList, data.blankMap, data.blankIds);
    window.updateLivePreview();
  };

  window.removeDragChip = function (idx) {
    var data = readCurrentDragEditorData();
    if (data.itemsList.length <= 1) return;
    data.itemsList.splice(idx, 1);
    renderDragDropEditorState(data.itemsList, data.blankMap, data.blankIds);
    window.updateLivePreview();
  };

  window.assignDragBlankByIdx = function (blankIdx, itemIdx) {
    var data = readCurrentDragEditorData();
    var blankId = data.blankIds[blankIdx];
    var itemId = "item" + (itemIdx + 1);
    if (!blankId) return;
    if (data.blankMap[blankId] === itemId) {
      delete data.blankMap[blankId];
    } else {
      data.blankMap[blankId] = itemId;
    }
    renderDragDropEditorState(data.itemsList, data.blankMap, data.blankIds);
    window.updateLivePreview();
  };

  window.insertBlankIntoQuestionText = function () {
    var textarea = document.getElementById("q-text");
    if (!textarea) return;
    var existing = detectBlankIdsFromForm({});
    var maxNum = 0;
    var rx = /\[o(\d+)\]/gi;
    var m;
    while ((m = rx.exec(textarea.value)) !== null) {
      var n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
    var nextTag = "[o" + (maxNum + 1) + "]";
    var start = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
    var end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : textarea.value.length;
    var prefix = start > 0 && !/\s$/.test(textarea.value.slice(0, start)) ? " " : "";
    var suffix = end < textarea.value.length && !/^\s/.test(textarea.value.slice(end)) ? " " : "";
    textarea.value = textarea.value.slice(0, start) + prefix + nextTag + suffix + textarea.value.slice(end);
    textarea.focus();
    window.onEditorQuestionTextInput();
  };

  window.triggerExplanationImageUpload = function () {
    var input = document.getElementById("qb-exp-img-input");
    if (input) {
      input.value = "";
      input.click();
    }
  };

  window.handleExplanationImageUpload = function (input) {
    var file = input && input.files && input.files[0];
    var expEl = document.getElementById("q-explanation");
    if (!file || !expEl) return;
    uploadAndInsertImageIntoTextarea(expEl, file);
    input.value = "";
  };

  window.triggerOptionImageUpload = function (optKey) {
    var input = document.getElementById("qb-opt-img-input-" + optKey);
    if (input) {
      input.value = "";
      input.click();
    }
  };

  window.handleOptionImageUpload = function (optKey, input) {
    var file = input && input.files && input.files[0];
    var optEl = document.getElementById("opt-" + optKey);
    if (!file || !optEl) return;
    uploadAndInsertImageIntoTextarea(optEl, file);
    input.value = "";
  };

  function buildChoiceRowHtml(optKey, txt, isSelected, isMulti) {
    var safeKey = escapeHtml(optKey);
    var dotClass = isMulti ? "qb-choice-dot is-square" : "qb-choice-dot";
    var dotClick = isMulti ? ("window.toggleMultiCorrectOption('" + safeKey + "')") : ("window.selectSingleCorrectOption('" + safeKey + "')");
    var hiddenCheckbox = isMulti ? (`<input type="checkbox" id="opt-multi-${safeKey}" ${isSelected ? "checked" : ""} style="display: none;">`) : "";
    return `
      <div class="qb-choice-row">
        <button type="button" class="${dotClass} ${isSelected ? 'is-selected' : ''}" data-opt-key="${safeKey}" aria-pressed="${isSelected ? 'true' : 'false'}" title="Chọn làm đáp án đúng" onclick="${dotClick}"></button>
        ${hiddenCheckbox}
        <input type="text" id="opt-${safeKey}" class="qb-choice-input" value="${escapeHtml(txt)}" placeholder="Phương án ${safeKey} (hoặc Ctrl+V dán ảnh)" oninput="window.updateLivePreview()">
        <input type="file" id="qb-opt-img-input-${safeKey}" accept="image/*" style="display: none;" onchange="window.handleOptionImageUpload('${safeKey}', this)">
        <button type="button" class="qb-opt-img-btn" onclick="window.triggerOptionImageUpload('${safeKey}')" title="Chèn hoặc dán ảnh (Ctrl+V) vào phương án ${safeKey}" aria-label="Chèn ảnh phương án ${safeKey}">
          <i data-lucide="image-plus" style="width:14px;height:14px;"></i>
        </button>
      </div>
    `;
  }

  function attachCroppedImageLink(targetObj, newUrl, box, previousUrl) {
    if (!targetObj || !newUrl) return;
    var cleanUrl = String(newUrl).trim();
    if (!cleanUrl) return;

    var curText = String(targetObj.question || "");
    if (previousUrl) {
      var prevEsc = String(previousUrl).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (prevEsc) {
        curText = curText.replace(new RegExp("\\n?\\[IMG:\\s*" + prevEsc + "[^\\]]*\\]", "gi"), "");
      }
    }
    if (curText.indexOf(cleanUrl) === -1) {
      curText = curText.replace(/\s+$/, "");
      curText = curText ? (curText + "\n[IMG: " + cleanUrl + "]") : ("[IMG: " + cleanUrl + "]");
    }
    targetObj.question = curText;
    targetObj.image_url = "";
    targetObj.has_image = true;
    if (box) targetObj.image_box = box;

    var activeQ = getActiveQuestion();
    if (activeQ && targetObj === activeQ) {
      var qTextEl = document.getElementById("q-text");
      if (qTextEl) qTextEl.value = curText;
      var input = document.getElementById("q-image-url");
      if (input) input.value = "";
      var thumbContainer = document.getElementById("q-image-thumb-container");
      var removeBtn = document.getElementById("q-image-remove-btn");
      if (thumbContainer) thumbContainer.style.display = "none";
      if (removeBtn) removeBtn.style.display = "none";
    }
  }

  function buildOptionsHeaderHtml(currentLayout) {
    var layout = currentLayout || "vertical";
    return `
      <div class="qb-options-header-row">
        <span style="font-weight: 700; font-size: 12px; color: #344054;">Phương án lựa chọn</span>
        <div class="qb-layout-pills" role="group" aria-label="Kiểu xếp đáp án">
          <button type="button" class="qb-layout-pill ${layout === "vertical" ? "is-active" : ""}" data-layout="vertical" onclick="window.selectOptionsLayout('vertical')">4 hàng</button>
          <button type="button" class="qb-layout-pill ${layout === "grid_2" ? "is-active" : ""}" data-layout="grid_2" onclick="window.selectOptionsLayout('grid_2')">2 hàng</button>
          <button type="button" class="qb-layout-pill ${layout === "horizontal" ? "is-active" : ""}" data-layout="horizontal" onclick="window.selectOptionsLayout('horizontal')">1 hàng</button>
        </div>
        <input type="hidden" id="opt-layout" value="${escapeHtml(layout)}">
      </div>
    `;
  }

  window.selectOptionsLayout = function (layout) {
    var normalized = (layout === "horizontal" || layout === "grid_2") ? layout : "vertical";
    var hidden = document.getElementById("opt-layout");
    if (hidden) hidden.value = normalized;
    document.querySelectorAll(".qb-layout-pill[data-layout]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-layout") === normalized);
    });
    var q = getActiveQuestion();
    if (q) q.options_layout = normalized;
    window.updateLivePreview();
  };

  window.selectSingleCorrectOption = function (key) {
    var hiddenCorr = document.getElementById("opt-correct");
    if (hiddenCorr) hiddenCorr.value = key;
    document.querySelectorAll(".qb-choice-dot[data-opt-key]").forEach(function (btn) {
      var isSel = btn.getAttribute("data-opt-key") === key;
      btn.classList.toggle("is-selected", isSel);
      btn.setAttribute("aria-pressed", isSel ? "true" : "false");
    });
    window.updateLivePreview();
  };

  window.toggleMultiCorrectOption = function (key) {
    var cb = document.getElementById("opt-multi-" + key);
    if (cb) cb.checked = !cb.checked;
    var btn = document.querySelector('.qb-choice-dot[data-opt-key="' + key + '"]');
    if (btn && cb) {
      btn.classList.toggle("is-selected", cb.checked);
      btn.setAttribute("aria-pressed", cb.checked ? "true" : "false");
    }
    window.updateLivePreview();
  };

  window.setStatementTruth = function (stId, isTrue) {
    var hiddenInput = document.getElementById("stmt-corr-" + stId);
    if (hiddenInput) hiddenInput.value = isTrue ? "T" : "F";
    var row = hiddenInput ? hiddenInput.closest(".statement-row") : null;
    if (row) {
      var btns = row.querySelectorAll(".statement-btn");
      if (btns[0]) {
        btns[0].classList.toggle("is-active", isTrue);
        btns[0].setAttribute("aria-pressed", isTrue ? "true" : "false");
      }
      if (btns[1]) {
        btns[1].classList.toggle("is-active", !isTrue);
        btns[1].setAttribute("aria-pressed", !isTrue ? "true" : "false");
      }
    }
    window.updateLivePreview();
  };

  window.onEditorQuestionTextInput = function () {
    var qType = document.getElementById("q-type")?.value;
    if (qType === "drag_drop") {
      var data = readCurrentDragEditorData();
      var currentCount = document.querySelectorAll(".qb-dd-blank-row").length;
      if (data.blankIds.length !== currentCount) {
        renderDragDropEditorState(data.itemsList, data.blankMap, data.blankIds);
      }
    }
    window.updateLivePreview();
  };

  // Defensive rendering of question options / statements
  function populateTypeFields(q, forcedType) {
    var container = document.getElementById("q-fields-container");
    if (!container) return;

    var qType = forcedType || (isMatchingDragDropQuestion(q) ? "matching_drag_drop" : (q.question_type || "single_choice"));
    var opts = q.options || [];

    if (qType === "single_choice" || qType === "multiple_choice") {
      var optA = "", optB = "", optC = "", optD = "";
      if (Array.isArray(opts) && opts.length > 0) {
        optA = stripTemplateDummy((opts.find(o => o && o.key === "A")?.text || "").trim(), /^Phương án A$/);
        optB = stripTemplateDummy((opts.find(o => o && o.key === "B")?.text || "").trim(), /^Phương án B$/);
        optC = stripTemplateDummy((opts.find(o => o && o.key === "C")?.text || "").trim(), /^Phương án C$/);
        optD = stripTemplateDummy((opts.find(o => o && o.key === "D")?.text || "").trim(), /^Phương án D$/);
      }
      if (qType === "single_choice") {
        var corr = String(q.correct_answer || "A").toUpperCase();
        var singleRows = ["A", "B", "C", "D"].map(function (k) {
          var txt = k === "A" ? optA : (k === "B" ? optB : (k === "C" ? optC : optD));
          return buildChoiceRowHtml(k, txt, corr === k, false);
        }).join("");
        container.innerHTML = `
          ${buildOptionsHeaderHtml(q.options_layout)}
          <input type="hidden" id="opt-correct" value="${escapeHtml(corr)}">
          <div class="qb-choices-list">${singleRows}</div>
        `;
      } else {
        var corrList = Array.isArray(q.correct_answer)
          ? q.correct_answer.map(function (x) { return String(x).trim().toUpperCase(); })
          : String(q.correct_answer || "A").split(/[\s,|]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
        var multiRows = ["A", "B", "C", "D"].map(function (k) {
          var txt = k === "A" ? optA : (k === "B" ? optB : (k === "C" ? optC : optD));
          return buildChoiceRowHtml(k, txt, corrList.indexOf(k) !== -1, true);
        }).join("");
        container.innerHTML = `
          ${buildOptionsHeaderHtml(q.options_layout)}
          <div class="qb-choices-list">${multiRows}</div>
        `;
      }
    } else if (qType === "true_false") {
      var stmts = Array.isArray(q.statements) ? q.statements : [];
      if (stmts.length === 0) {
        stmts = [
          { id: "a", text: "" },
          { id: "b", text: "" },
          { id: "c", text: "" },
          { id: "d", text: "" }
        ];
      }
      var corrObj = (q.correct_answer && typeof q.correct_answer === "object") ? q.correct_answer : { a: true, b: false, c: true, d: false };

      var stmtsRowsHtml = "";
      stmts.forEach(function (st) {
        var stId = String(st.id || "").toLowerCase();
        var isT = corrObj[stId] === true;
        var stTxt = stripTemplateDummy(unwrapMjxContainers(st.text || ""), new RegExp("^Mệnh đề " + stId + "$", "i"));
        stmtsRowsHtml += `
          <div class="statement-row" role="row">
            <div class="statement-cell-text" role="cell">
              <span class="qb-tf-id-tag">${escapeHtml(stId)}</span>
              <input type="text" id="stmt-text-${escapeHtml(stId)}" class="qb-stmt-input" value="${escapeHtml(stTxt)}" placeholder="Mệnh đề ${escapeHtml(stId)}" oninput="window.updateLivePreview()">
              <input type="hidden" id="stmt-corr-${escapeHtml(stId)}" value="${isT ? 'T' : 'F'}">
            </div>
            <div class="statement-cell-btn" role="cell">
              <button type="button" class="statement-btn ${isT ? 'is-active' : ''}" aria-pressed="${isT ? 'true' : 'false'}" aria-label="Đúng" onclick="window.setStatementTruth('${escapeHtml(stId)}', true)"></button>
            </div>
            <div class="statement-cell-btn" role="cell">
              <button type="button" class="statement-btn ${!isT ? 'is-active' : ''}" aria-pressed="${!isT ? 'true' : 'false'}" aria-label="Sai" onclick="window.setStatementTruth('${escapeHtml(stId)}', false)"></button>
            </div>
          </div>
        `;
      });

      container.innerHTML = `
        <div class="qb-tf-editor">
          <div class="true-false-answer-shell">
            <div class="statement-header-outside">
              <div></div>
              <div class="statement-header-label">Đúng</div>
              <div class="statement-header-label">Sai</div>
            </div>
            <div class="statement-table" role="table">
              ${stmtsRowsHtml}
            </div>
          </div>
        </div>
      `;
    } else if (qType === "numeric_answer") {
      var numCorr = q.correct_answer !== undefined && q.correct_answer !== null ? q.correct_answer : "";
      var tol = q.tolerance || 0;
      container.innerHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <label class="field">
            <span>Đáp án số đúng</span>
            <input type="number" id="num-corr" step="any" value="${escapeHtml(numCorr)}" oninput="window.updateLivePreview()">
          </label>
          <label class="field">
            <span>Sai số cho phép</span>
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
          <span>Đáp án điền khuyết</span>
          <input type="text" id="fill-corr" value="${escapeHtml(corrStr)}" placeholder="Ví dụ: o1=phân số | o2=đạo hàm" oninput="window.updateLivePreview()">
        </label>
      `;
    } else if (qType === "drag_drop" || qType === "matching_drag_drop") {
      var itemsArr = Array.isArray(q.items) ? q.items : [];
      var itemTexts = itemsArr.map(function (it) { return it && it.text ? String(it.text) : ""; }).filter(Boolean);

      var blankMap = {};
      if (q.correct_answer && typeof q.correct_answer === "object") {
        Object.keys(q.correct_answer).forEach(function (bk) {
          blankMap[bk] = q.correct_answer[bk];
        });
      } else if (typeof q.correct_answer === "string" && q.correct_answer.trim()) {
        q.correct_answer.split("|").forEach(function (pair) {
          var parts = pair.split("=");
          if (parts.length === 2) blankMap[parts[0].trim()] = parts[1].trim();
        });
      }

      if (qType === "matching_drag_drop") {
        if (itemTexts.length === 0) itemTexts = ["", "", "", ""];
        var normalizedBlankMap = {};
        Object.keys(blankMap).forEach(function (bk) {
          var resolvedIdx = resolveMatchingBlankIdx(blankMap[bk], itemsArr, itemTexts);
          if (resolvedIdx !== -1) normalizedBlankMap[bk] = "i" + (resolvedIdx + 1);
        });
        var mRows = extractMatchingRowsFromQuestion(q);
        renderMatchingDragDropEditorState(itemTexts, mRows, normalizedBlankMap);
      } else {
        if (itemTexts.length === 0) itemTexts = ["", ""];
        var blankIds = detectBlankIdsFromForm(blankMap);
        renderDragDropEditorState(itemTexts, blankMap, blankIds);
      }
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

  function appendPreviewSolutionBlock(parentEl, explanationText) {
    if (!parentEl || !explanationText || !explanationText.trim()) return;
    var expDiv = document.createElement("div");
    expDiv.className = "qb-preview-solution";
    expDiv.innerHTML = `
      <div class="qb-preview-solution-title">Lời giải chi tiết</div>
      <div class="qb-preview-solution-body">${safeRichHtml(explanationText.trim())}</div>
    `;
    parentEl.appendChild(expDiv);
  }

  // Live preview matching student exam UI
  window.updateLivePreview = function () {
    var previewEl = document.getElementById("preview-area");
    if (!previewEl) return;

    var selectedQ = collectFormQuestion();
    if (!selectedQ) return;

    if (selectedSubject === "math") {
      previewEl.innerHTML = "";

      var qCard = document.createElement("div");
      qCard.className = "question-card";

      var qRow = document.createElement("div");
      qRow.className = "question-layout-row";

      var qNumCircle = document.createElement("div");
      qNumCircle.className = "question-number-circle";
      qNumCircle.textContent = selectedQuestionIdx !== null ? (selectedQuestionIdx + 1) : (selectedQ.question_no || 1);
      qRow.appendChild(qNumCircle);

      var qContent = document.createElement("div");
      qContent.className = "question-text-content";

      var qBody = document.createElement("div");
      qBody.className = "question-body";
      qBody.id = "q-body-preview-math";
      qContent.appendChild(qBody);

      var qAns = document.createElement("div");
      qAns.className = "answer-area";
      qAns.id = "q-ans-preview-math";
      qContent.appendChild(qAns);

      qRow.appendChild(qContent);

      var qActionCol = document.createElement("div");
      qActionCol.className = "question-action-column";
      qActionCol.innerHTML = `
        <button class="bookmark-button" type="button" aria-label="Đánh dấu">
          <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
            <path fill="currentColor" d="m19 18 2 1V3c0-1.1-.9-2-2-2H8.99C7.89 1 7 1.9 7 3h10c1.1 0 2 .9 2 2zM15 5H5c-1.1 0-2 .9-2 2v16l7-3 7 3V7c0-1.1-.9-2-2-2"></path>
          </svg>
        </button>
      `;
      qRow.appendChild(qActionCol);
      qCard.appendChild(qRow);
      previewEl.appendChild(qCard);

      if (window.renderQuestionTo) {
        var previewAns = prepareSavedAnswerForPreview(selectedQ);
        window.renderQuestionTo(selectedQ, previewAns, null, qBody, qAns, { showSolution: false, typeset: false });
      }

      appendPreviewSolutionBlock(previewEl, selectedQ.explanation);
    } else {
      var group = getActiveGroup();
      if (!group) return;

      previewEl.innerHTML = "";

      function resolveExamAssetUrl(src) {
        if (!src || typeof src !== "string") return "";
        var clean = src.trim();
        if (!clean) return "";
        var isLocalFile = (window.location.protocol === "file:");
        var folder = (examObj && examObj.exam_code && examObj.exam_code !== "TMA_RANDOM_001") ? examObj.exam_code : "TSA_PRACTICE_FULL_01";
        if (clean.indexOf("http://") === 0 || clean.indexOf("https://") === 0 || clean.indexOf("data:") === 0) {
          if (isLocalFile && clean.indexOf("https://assets.tmastudy.io.vn/assets/") === 0) {
            return clean.replace("https://assets.tmastudy.io.vn/", "");
          }
          return clean;
        }
        if (isLocalFile) {
          return clean.indexOf("assets/") === 0 ? clean : ("assets/" + folder + "/" + clean.replace(/^\/+/, ""));
        }
        return clean.indexOf("assets/") === 0
          ? ("https://assets.tmastudy.io.vn/" + clean)
          : ("https://assets.tmastudy.io.vn/assets/" + folder + "/" + clean.replace(/^\/+/, ""));
      }

      function fixPassageHtmlForPreview(html) {
        if (!html) return "";
        var fixed = String(html).replace(/<img\s+([^>]*?\s+)?src=(["'])([^"'\s]+)\2/gi, function (_m, prefix, quote, src) {
          return "<img " + (prefix || "") + "src=" + quote + resolveExamAssetUrl(src) + quote;
        });
        // Add clean paragraph breaks before [2], [3]... if stored inline without line breaks
        fixed = fixed.replace(/([^\n>])\s*((?:<strong>\s*)?\[\d+\](?:\s*<\/strong>)?)/g, "$1\n\n$2");
        return fixed;
      }

      var isPassageCollapsed = localStorage.getItem("tma_qb_passage_collapsed_" + group.group_id) === "true";
      var rawPassageHtml = group.passage || (group.stimulus && group.stimulus.content) || "";
      var fixedPassageHtml = fixPassageHtmlForPreview(rawPassageHtml);
      var rawStimImg = group.passage_image_url || (group.stimulus && group.stimulus.image_url) || group.image_url || "";
      var fixedStimImg = resolveExamAssetUrl(rawStimImg);

      if (Array.isArray(group.images) && group.images.length > 0) {
        group.images.forEach(function (imgItem) {
          var u = typeof imgItem === "string" ? imgItem : (imgItem && (imgItem.url || imgItem.image_url));
          var resolved = resolveExamAssetUrl(u);
          if (resolved && fixedPassageHtml.indexOf(resolved) === -1 && fixedPassageHtml.indexOf(u) === -1) {
            fixedPassageHtml += '<br><img src="' + resolved + '" style="max-width: 100%; height: auto; display: block; margin: 12px auto;">';
          }
        });
      }

      if (!isPassageCollapsed && (fixedPassageHtml || fixedStimImg || group.title)) {
        if (window.renderStimulusGroup) {
          var stimObj = {
            title: group.title || "",
            rangeText: group.rangeText || "",
            stimulus: {
              content: fixedPassageHtml,
              image_url: fixedStimImg,
              image_width: (group.stimulus && group.stimulus.image_width) || group.image_width || undefined
            }
          };
          var stimBox = window.renderStimulusGroup(stimObj, { typeset: false });
          previewEl.appendChild(stimBox);
        }
      }

      var questionsWrap = document.createElement("div");
      questionsWrap.className = "qb-reading-questions-card";

      var tempQuestions = (group.questions || []).map(function (origQ, idx) {
        return idx === selectedQuestionIdx ? selectedQ : origQ;
      });

      tempQuestions.forEach(function (q, idx) {
        var qRow = document.createElement("div");
        qRow.className = "split-question-row" + (idx === selectedQuestionIdx ? " is-active-row" : "");
        qRow.addEventListener("click", function (ev) {
          if (idx !== selectedQuestionIdx) {
            window.selectQuestionPill(idx);
          }
        });

        var qNumBox = document.createElement("div");
        qNumBox.className = "split-q-num-box";
        qNumBox.textContent = idx + 1;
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
        qActionBox.innerHTML = `
          <button type="button" class="bookmark-button" aria-label="Đánh dấu">
            <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
              <path fill="currentColor" d="m19 18 2 1V3c0-1.1-.9-2-2-2H8.99C7.89 1 7 1.9 7 3h10c1.1 0 2 .9 2 2zM15 5H5c-1.1 0-2 .9-2 2v16l7-3 7 3V7c0-1.1-.9-2-2-2"></path>
            </svg>
          </button>
        `;
        qRow.appendChild(qActionBox);
        questionsWrap.appendChild(qRow);

        if (window.renderQuestionTo) {
          var previewAns = prepareSavedAnswerForPreview(q);
          window.renderQuestionTo(q, previewAns, null, qBody, qAns, { showSolution: false, typeset: false });
        }

        appendPreviewSolutionBlock(qMiddle, q.explanation);
      });

      previewEl.appendChild(questionsWrap);
    }

    triggerMathJax([previewEl]);
    initLiveEditing();
  };

  function initLiveEditing() {
    var previewEl = document.getElementById("preview-area");
    if (!previewEl) return;

    // Image Click Resize Overlay only (never inject contentEditable HTML into LaTeX inputs)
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

    if (qType === "multiple_choice") {
      if (Array.isArray(corr)) return corr;
      return String(corr).split(/[\s,|]+/).map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean);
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
      q._source_page_idx = vcActivePageIndex;
      var cropBox = [
        Math.round((vcCurrentCrop.y / targetCanvas.height) * 1000),
        Math.round((vcCurrentCrop.x / targetCanvas.width) * 1000),
        Math.round(((vcCurrentCrop.y + vcCurrentCrop.h) / targetCanvas.height) * 1000),
        Math.round(((vcCurrentCrop.x + vcCurrentCrop.w) / targetCanvas.width) * 1000)
      ];
      attachCroppedImageLink(q, finalUrl, cropBox, q.image_url);
    }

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
      attachCroppedImageLink(q, url, newBox, q.image_url);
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
    attachCroppedImageLink(q, url, null, q.image_url);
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

    if (qType === "single_choice" || qType === "multiple_choice") {
      var optLayoutEl = document.getElementById("opt-layout");
      base.options_layout = optLayoutEl ? (optLayoutEl.value || "vertical") : (activeQ?.options_layout || "vertical");
      var hasOptInputs = !!document.getElementById("opt-A");
      if (hasOptInputs) {
        var allFourOpts = [
          { key: "A", text: (document.getElementById("opt-A")?.value || "").trim() },
          { key: "B", text: (document.getElementById("opt-B")?.value || "").trim() },
          { key: "C", text: (document.getElementById("opt-C")?.value || "").trim() },
          { key: "D", text: (document.getElementById("opt-D")?.value || "").trim() }
        ];
        if ((allFourOpts[0].text || allFourOpts[1].text) && !allFourOpts[2].text && !allFourOpts[3].text) {
          base.options = allFourOpts.slice(0, 2);
        } else {
          base.options = allFourOpts;
        }
        if (qType === "single_choice") {
          base.correct_answer = document.getElementById("opt-correct")?.value || "A";
        } else {
          var selectedKeys = ["A", "B", "C", "D"].filter(function (k) {
            return document.getElementById("opt-multi-" + k)?.checked;
          });
          base.correct_answer = selectedKeys.join(", ");
        }
      } else {
        base.options = Array.isArray(activeQ?.options) ? activeQ.options : [
          { key: "A", text: "" },
          { key: "B", text: "" },
          { key: "C", text: "" },
          { key: "D", text: "" }
        ];
        base.correct_answer = activeQ?.correct_answer || "A";
      }
    } else if (qType === "true_false") {
      var hasStmtInputs = !!document.getElementById("stmt-text-a");
      if (hasStmtInputs) {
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
      } else {
        base.statements = Array.isArray(activeQ?.statements) ? activeQ.statements : [
          { id: "a", text: "" },
          { id: "b", text: "" },
          { id: "c", text: "" },
          { id: "d", text: "" }
        ];
        base.correct_answer = (activeQ?.correct_answer && typeof activeQ.correct_answer === "object")
          ? activeQ.correct_answer
          : { a: true, b: false, c: true, d: false };
      }
    } else if (qType === "numeric_answer") {
      var numCorrEl = document.getElementById("num-corr");
      base.correct_answer = numCorrEl ? Number(numCorrEl.value || 0) : (activeQ?.correct_answer || 0);
      base.tolerance = Number(document.getElementById("num-tol")?.value || activeQ?.tolerance || 0);
    } else if (qType === "fill_blank") {
      var fillCorrEl = document.getElementById("fill-corr");
      if (fillCorrEl) {
        var corrVal = fillCorrEl.value.trim();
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
      } else {
        base.correct_answer = activeQ?.correct_answer || "";
        base.accepted_answers = Array.isArray(activeQ?.accepted_answers) ? activeQ.accepted_answers : [];
      }
    } else if (qType === "matching_drag_drop") {
      base.question_type = "drag_drop";
      if (!base.question) base.question = "Kéo thả từ/ cụm từ phù hợp vào chỗ trống:";

      var optInputs = Array.from(document.querySelectorAll(".qb-mm-opt-input"));
      var rowEls = Array.from(document.querySelectorAll(".qb-mm-row"));

      if (optInputs.length > 0) {
        var rawItems = optInputs.map(function (el) { return el.value.trim(); });
        var oldIdxToNewId = {};
        var items = [];
        rawItems.forEach(function (txt, oldIdx) {
          if (txt) {
            var newId = "i" + (items.length + 1);
            items.push({ id: newId, text: txt });
            oldIdxToNewId[oldIdx] = newId;
          }
        });
        if (items.length === 0) {
          items = rawItems.map(function (txt, idx) {
            var newId = "i" + (idx + 1);
            oldIdxToNewId[idx] = newId;
            return { id: newId, text: txt };
          });
        }
        base.items = items;

        var bodyBlocks = [];
        var correct_answer = {};
        rowEls.forEach(function (rowEl, rIdx) {
          var bid = rowEl.getAttribute("data-blank-id") || ("o" + (rIdx + 1));
          var promptVal = (rowEl.querySelector(".qb-mm-prompt-input")?.value || "").trim();
          bodyBlocks.push({ type: "text", content: (promptVal ? promptVal + " " : "") + "→ " });
          bodyBlocks.push({ type: "blank", id: bid });
          var selBtn = rowEl.querySelector(".qb-mm-letter-btn.is-selected");
          if (selBtn) {
            var selOptIdx = Number(selBtn.getAttribute("data-opt-idx"));
            if (Number.isFinite(selOptIdx) && oldIdxToNewId[selOptIdx]) {
              correct_answer[bid] = oldIdxToNewId[selOptIdx];
            }
          }
        });
        base.body = bodyBlocks;
        base.correct_answer = correct_answer;
      } else {
        base.items = Array.isArray(activeQ?.items) ? activeQ.items : [];
        base.body = Array.isArray(activeQ?.body) ? activeQ.body : [];
        base.correct_answer = (activeQ?.correct_answer && typeof activeQ.correct_answer === "object")
          ? activeQ.correct_answer
          : {};
      }
    } else if (qType === "drag_drop") {
      var dragItemsEl = document.getElementById("drag-items");
      var dragCorrEl = document.getElementById("drag-corr");
      var items = [];
      if (dragItemsEl) {
        var rawItems = (dragItemsEl.value || "").split("|").map(function (s) { return s.trim(); }).filter(Boolean);
        items = rawItems.map(function (text, idx) { return { id: "item" + (idx + 1), text: text }; });
      } else if (Array.isArray(activeQ?.items) && activeQ.items.length > 0) {
        items = activeQ.items;
      } else {
        items = [{ id: "item1", text: "" }, { id: "item2", text: "" }];
      }
      base.items = items;

      if (dragCorrEl) {
        var corrVal = (dragCorrEl.value || "").trim();
        var correct_answer = {};
        corrVal.split("|").forEach(function (pair) {
          var parts = pair.split("=");
          if (parts.length === 2) {
            var blankId = parts[0].trim();
            var matchText = parts[1].trim();
            var foundItem = items.find(function (it) { return it.text === matchText; });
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
      } else {
        base.correct_answer = (activeQ?.correct_answer && typeof activeQ.correct_answer === "object")
          ? activeQ.correct_answer
          : {};
      }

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

  function applyFormChangesToActiveTarget() {
    if (editingPendingId) {
      var pItem = findPendingItem(editingPendingId);
      if (!pItem) return null;
      if (pItem.kind === "math_q") {
        pItem.data = collectFormQuestion();
      } else {
        var grp = pItem.data;
        var titleEl = document.getElementById("g-title");
        var passageEl = document.getElementById("g-passage");
        if (titleEl) grp.title = titleEl.value;
        if (passageEl) grp.passage = passageEl.value;
        if (!grp.stimulus) grp.stimulus = { type: "passage", content: grp.passage };
        else grp.stimulus.content = grp.passage;
        if (selectedQuestionIdx !== null && Array.isArray(grp.questions)) {
          grp.questions[selectedQuestionIdx] = collectFormQuestion();
        }
      }
      return pItem;
    }

    var section = getSection(selectedSubject);
    if (!section) return null;

    if (selectedSubject === "math") {
      section.questions[selectedQuestionIdx] = collectFormQuestion();
    } else {
      var group = getActiveGroup();
      if (group) {
        var titleEl = document.getElementById("g-title");
        var passageEl = document.getElementById("g-passage");
        if (titleEl) group.title = titleEl.value;
        if (passageEl) group.passage = passageEl.value;
        if (group.stimulus) group.stimulus.content = group.passage;

        if (selectedQuestionIdx !== null) {
          group.questions[selectedQuestionIdx] = collectFormQuestion();
        }
      }
    }
    return true;
  }

  window.savePendingDraftOnly = function () {
    if (!editingPendingId) return;
    var updated = applyFormChangesToActiveTarget();
    if (!updated) return;
    savePendingQueue();
    showToast("✓ Đã lưu tạm vào mục Vừa nhập gần đây!");
    var activeGrp = getActiveGroup();
    var activeQ = getActiveQuestion();
    loadQuestionToEditor(activeQ, activeGrp);
  };

  // Save active changes in-memory (or approve pending item into main Question Bank)
  window.saveActiveQuestionChanges = function () {
    if (selectedQuestionIdx === null && selectedSubject === "math") return;

    if (editingPendingId) {
      var pItem = applyFormChangesToActiveTarget();
      if (!pItem) return;
      commitPendingItemToBank(pItem);
      var removedId = editingPendingId;
      pendingQueue = pendingQueue.filter(function (x) { return x.id !== removedId; });
      savePendingQueue();
      localStorage.setItem("tma_tsa_exam_" + targetCode, JSON.stringify(examObj));
      localStorage.setItem("tma_tsa_teacher_draft_" + targetCode, JSON.stringify(examObj));
      showToast("✓ Đã kiểm tra và lưu vào Ngân hàng câu hỏi!");
      window.backToListView();
      return;
    }

    if (!applyFormChangesToActiveTarget()) return;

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

  var SOLVER_AI_PROFILE = {
    id: "tma-qb-word-solver-v1",
    name: "TMA TSA Word Solution Writer",
    systemPrompt: "Bạn là giáo viên luyện thi Đánh giá tư duy TSA Bách Khoa. Nhiệm vụ là viết lời giải chi tiết CHÍNH XÁC 100%, văn phong chuẩn tài liệu Word chuyên nghiệp, hành văn liền mạch và hạn chế tối đa xuống dòng thừa.",
    latexRules: "Mọi biểu thức toán học, ký hiệu, số đo, đơn vị ghép công thức phải bọc trong cặp $ ... $ (nội dòng). Tuyệt đối KHÔNG dùng $$ ... $$ hay \\[ ... \\] để tách công thức thành dòng riêng.",
    outputRules: "Chỉ trả về nội dung lời giải thuần văn bản kết hợp LaTeX nội dòng $...$. Không chào hỏi, không Markdown (** / * / #), không bọc JSON hay code block.",
    examples: "",
    temperature: 0.15
  };

  function normalizeWordStandardSolution(rawText) {
    if (!rawText || typeof rawText !== "string") return "";
    var s = rawText.trim();
    s = s.replace(/^```[a-zA-Z]*\s*\n?/i, "").replace(/\n?```$/i, "").trim();
    s = repairLatexString(s);
    s = s.replace(/\*\*(.*?)\*\*/g, "$1");
    s = s.replace(/^\s*#{1,6}\s+/gm, "");
    s = s.replace(/^\s*[-*•]\s+(?![a-d]\))/gmi, "");

    // Convert display math $$...$$ or \[...\] into inline $...$ unless multiline environment
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, function (full, inner) {
      if (/\\begin\{(?:cases|aligned|align|array|matrix|pmatrix|bmatrix)\}/.test(inner)) {
        return full;
      }
      return "$" + inner.replace(/\s*\n\s*/g, " ").trim() + "$";
    });
    s = s.replace(/\\\[([\s\S]*?)\\\]/g, function (full, inner) {
      if (/\\begin\{(?:cases|aligned|align|array|matrix|pmatrix|bmatrix)\}/.test(inner)) {
        return full;
      }
      return "$" + inner.replace(/\s*\n\s*/g, " ").trim() + "$";
    });

    var rawLines = s.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var merged = [];
    var sectionStartRx = /^(?:[a-d]\)|Ý\s*[a-d]\b|Mệnh đề\s*[a-d]\b|Bước\s*\d+\s*:|Cách\s*\d+\s*:|Phần\s*\d+|Ô\s*\d+\s*[:=]|Dòng\s*\d+\s*[:=])/i;
    var finalSentenceRx = /^(?:Vậy\b|Chọn\s+(?:đáp\s+án\s+)?[A-D]\b|Kết\s+luận\s*:)/i;

    rawLines.forEach(function (line) {
      if (merged.length === 0) {
        merged.push(line);
        return;
      }
      var prev = merged[merged.length - 1];
      var startsWithFormula = /^\$/.test(line) || /^\\\(/.test(line);
      var prevEndsConnector = /(?:[:,;=⇒⇔→]|suy ra|do đó|ta có|nên|vì|với|là|bằng)$/i.test(prev);
      var isNewSection = sectionStartRx.test(line);
      var isFinalLine = finalSentenceRx.test(line) && prev.length > 180;

      if (isNewSection || isFinalLine) {
        merged.push(line);
      } else if (startsWithFormula || prevEndsConnector || !/[.!?]$/.test(prev) || prev.length < 220) {
        merged[merged.length - 1] = prev + " " + line;
      } else {
        merged.push(line);
      }
    });

    return merged.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function extractImageUrlsFromQuestionContext(q, group) {
    var urls = [];
    function scanText(txt) {
      if (!txt || typeof txt !== "string") return;
      var rx = /\[IMG:\s*([^\]]+)\]/gi;
      var m;
      while ((m = rx.exec(txt)) !== null) {
        var u = (m[1] || "").trim();
        if (u && urls.indexOf(u) === -1) urls.push(u);
      }
    }
    if (q) {
      if (q.image_url) urls.push(String(q.image_url).trim());
      scanText(q.question);
      if (Array.isArray(q.body)) {
        q.body.forEach(function (b) { if (b && b.content) scanText(b.content); });
      }
    }
    if (group) {
      if (group.passage_image_url) urls.push(String(group.passage_image_url).trim());
      if (group.stimulus && group.stimulus.image_url) urls.push(String(group.stimulus.image_url).trim());
      scanText(group.passage);
    }
    return urls.filter(Boolean).slice(0, 2);
  }

  async function urlToInlineImagePart(url) {
    if (!url || typeof url !== "string") return null;
    if (url.indexOf("data:image/") === 0) {
      var m = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) return { inlineData: { mimeType: m[1], data: m[2] } };
      return null;
    }
    if (url.indexOf("http://") !== 0 && url.indexOf("https://") !== 0) return null;
    try {
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 4500) : null;
      var res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (timer) clearTimeout(timer);
      if (!res.ok) return null;
      var blob = await res.blob();
      var dataUrl = await new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function (ev) { resolve(ev.target.result); };
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      var m2 = String(dataUrl || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m2) return { inlineData: { mimeType: m2[1], data: m2[2] } };
    } catch (_e) {}
    return null;
  }

  function formatQuestionContextForSolver(q, group) {
    var parts = [];
    parts.push("Môn: " + getSubjectDisplayName(selectedSubject));

    if (selectedSubject !== "math" && group) {
      var pTitle = (document.getElementById("g-title")?.value || group.title || "").trim();
      var pBody = (document.getElementById("g-passage")?.value || group.passage || "").trim();
      if (pTitle) parts.push("Tiêu đề ngữ liệu: " + pTitle);
      if (pBody) parts.push("Nội dung ngữ liệu tham chiếu:\n" + pBody);
    }

    var qType = q.question_type || "single_choice";
    parts.push("Dạng câu hỏi: " + qType);
    if (q.question) parts.push("Đề bài:\n" + q.question);

    if (qType === "single_choice" || qType === "multiple_choice") {
      if (Array.isArray(q.options) && q.options.length > 0) {
        parts.push("Các phương án:\n" + q.options.map(function (o) { return o.key + ". " + o.text; }).join("\n"));
      }
      if (q.correct_answer) {
        parts.push("Đáp án đang chọn: " + (Array.isArray(q.correct_answer) ? q.correct_answer.join(", ") : q.correct_answer));
      }
    } else if (qType === "true_false") {
      if (Array.isArray(q.statements) && q.statements.length > 0) {
        parts.push("Các mệnh đề:\n" + q.statements.map(function (st) {
          var ansTag = "";
          if (q.correct_answer && typeof q.correct_answer === "object" && q.correct_answer.hasOwnProperty(st.id)) {
            ansTag = q.correct_answer[st.id] ? " [Đang chọn: Đúng]" : " [Đang chọn: Sai]";
          }
          return st.id + ") " + st.text + ansTag;
        }).join("\n"));
      }
    } else if (qType === "numeric_answer" || qType === "fill_blank") {
      if (q.correct_answer !== undefined && q.correct_answer !== null && q.correct_answer !== "") {
        var ansStr = typeof q.correct_answer === "object" ? JSON.stringify(q.correct_answer) : String(q.correct_answer);
        parts.push("Đáp án đang điền: " + ansStr);
      }
    } else if (qType === "drag_drop") {
      if (Array.isArray(q.items) && q.items.length > 0) {
        parts.push("Danh sách thẻ chọn:\n" + q.items.map(function (it, idx) {
          return String.fromCharCode(65 + idx) + " (" + it.id + "): " + it.text;
        }).join("\n"));
      }
      if (Array.isArray(q.body) && q.body.length > 0) {
        var bodyTxt = q.body.map(function (b) { return b.type === "blank" ? "[" + b.id + "]" : (b.content || ""); }).join("");
        parts.push("Nội dung cần ghép / điền:\n" + bodyTxt);
      }
      if (q.correct_answer && typeof q.correct_answer === "object") {
        parts.push("Đáp án ghép đang chọn: " + JSON.stringify(q.correct_answer));
      }
    }

    return parts.join("\n\n");
  }

  window.runQbAiSolveOneClick = async function () {
    if (!window.TMA_AI || typeof window.TMA_AI.generate !== "function") {
      showToast("❌ Dịch vụ AI chưa sẵn sàng.", true);
      return;
    }
    var q = collectFormQuestion();
    if (!q) return;
    var group = selectedSubject !== "math" ? getActiveGroup() : null;

    var hasStem = Boolean((q.question || "").trim()) ||
      (Array.isArray(q.statements) && q.statements.some(function (s) { return s && s.text && s.text.trim(); })) ||
      (Array.isArray(q.body) && q.body.some(function (b) { return b && b.content && b.content.replace(/→/g, "").trim(); })) ||
      Boolean((q.image_url || "").trim());

    if (!hasStem) {
      showToast("Vui lòng nhập nội dung câu hỏi trước khi giải AI.", true);
      return;
    }

    var solveBtn = document.getElementById("qb-ai-solve-btn");
    if (solveBtn) {
      solveBtn.disabled = true;
      solveBtn.innerHTML = `<span>⏳ Đang giải...</span>`;
    }
    setAiStatus("⏳ AI đang giải chi tiết chuẩn Word...");

    try {
      var qContext = formatQuestionContextForSolver(q, group);
      var prompt = [
        "Hãy giải chi tiết câu hỏi TSA sau đây theo đúng chuẩn văn bản Word ôn thi chuyên nghiệp:",
        "",
        qContext,
        "",
        "QUY TẮC TRÌNH BÀY BẮT BUỘC (PHẢI TUÂN THỦ TUYỆT ĐỐI):",
        "1. HẠN CHẾ XUỐNG DÒNG TỐI ĐA — KHÔNG ĐƯỢC TÁCH 1 CÔNG THỨC THÀNH 1 DÒNG RIÊNG: Các bước tính toán và biểu thức phải viết nối tiếp liền mạch ngay trên cùng một dòng văn bản bằng từ nối tự nhiên (ta có, suy ra, do đó, khi đó, nên...).",
        "2. TUYỆT ĐỐI KHÔNG DÙNG $$ ... $$ HAY \\[ ... \\] (vì sẽ đẩy công thức xuống dòng riêng). Mọi công thức, phân số \\dfrac{a}{b}, căn thức \\sqrt{...}, tích phân, vectơ đều phải viết nội dòng bằng $ ... $ (trừ khi thực sự là hệ phương trình nhiều dòng \\begin{cases}...\\end{cases}).",
        "3. VÍ DỤ CHUẨN WORD PHẢI BẮT CHƯỚC:",
        "   - ĐÚNG: Gọi $I$ là trung điểm $AB$, ta có $I\\left(\\dfrac{1}{2}; \\dfrac{1}{2}; 0\\right)$ và $\\overrightarrow{AB} = (-3; 3; -6)$ nên $AB = 3\\sqrt{6}$. Áp dụng bất đẳng thức tam giác, ta được $|AM - BN| \\le 3\\sqrt{5}$. Chọn đáp án A.",
        "   - SAI (CẤM): Xuống dòng riêng chỉ để viết $AB = 3\\sqrt{6}$ hoặc dùng $$AB = 3\\sqrt{6}$$.",
        "4. KHÔNG DÙNG MARKDOWN: Tuyệt đối không dùng **, *, #, gạch đầu dòng lộn xộn. Chỉ viết chữ tiếng Việt thuần kết hợp $...$.",
        "5. FORM CHỐT ĐÁP ÁN THEO TỪNG DẠNG:",
        "   - Trắc nghiệm (1 hoặc nhiều lựa chọn): Viết 1–2 đoạn văn liền mạch súc tích, câu cuối ghi rõ \"Chọn đáp án ...\" (tự kiểm tra tính toán thật chính xác).",
        "   - Đúng/Sai: Giải lần lượt từng ý a), b), c), d); mỗi ý viết gọn trên ĐÚNG 1 dòng liền mạch, cuối ý chốt \"Mệnh đề a) đúng.\" hoặc \"Mệnh đề a) sai.\" (chỉ xuống dòng giữa a, b, c, d).",
        "   - Điền số / Điền khuyết / Kéo thả / Ghép cặp: Giải thích mạch lạc trên 1 đoạn liền và chốt rõ đáp án từng ô ở cuối câu.",
        "6. CHỈ TRẢ VỀ NỘI DUNG LỜI GIẢI THUẦN VĂN BẢN (không chào hỏi, không bọc JSON hay ```)."
      ].join("\n");

      var parts = [{ text: prompt }];
      var imgUrls = extractImageUrlsFromQuestionContext(q, group);
      if (imgUrls.length > 0) {
        var imgParts = await Promise.all(imgUrls.map(urlToInlineImagePart));
        imgParts.forEach(function (p) { if (p) parts.push(p); });
      }

      var payload = {
        contents: [{ role: "user", parts: parts }],
        generationConfig: { temperature: 0.15 }
      };

      var response = await window.TMA_AI.generate(payload, { profile: SOLVER_AI_PROFILE });
      if (!response.ok) {
        throw await extractWorkerError(response);
      }

      var resData = await response.json();
      var rawAiText = resData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (!rawAiText.trim()) {
        throw new Error("AI không trả về nội dung lời giải.");
      }

      var formatted = normalizeWordStandardSolution(rawAiText);
      var expArea = document.getElementById("q-explanation");
      if (expArea) {
        expArea.value = formatted;
        window.updateLivePreview();
      }

      setAiStatus("✅ Đã tạo xong lời giải chuẩn Word!");
      showToast("✓ Đã tạo xong lời giải chi tiết!");
    } catch (err) {
      console.error("AI Solve Error:", err);
      if (!promptReloginIfExpired(err)) {
        setAiStatus("❌ Lỗi AI: " + (err.message || err));
        showToast("❌ Lỗi AI giải bài: " + (err.message || err), true);
      }
    } finally {
      if (solveBtn) {
        solveBtn.disabled = false;
        solveBtn.innerHTML = `<i data-lucide="sparkles"></i><span>AI Giải chi tiết</span>`;
        if (window.lucide) window.lucide.createIcons();
      }
    }
  };

  window.triggerAiSolver = window.runQbAiSolveOneClick;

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
        syncBtn.innerHTML = `<i data-lucide="cloud-lightning"></i><span>Đồng bộ Cloud</span>`;
        if (window.lucide) window.lucide.createIcons();
      }
    }
  };

  function clearAllLocalExamStorage() {
    var keysToDelete = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k) continue;
      if (
        k.indexOf("tma_tsa_") === 0 ||
        k.indexOf("tmaTsaJsonCache") === 0 ||
        k.indexOf("tma_exam_") === 0 ||
        k.indexOf("tma_qb_") === 0 ||
        k === "tsaCompletedSubjects" ||
        k === "tmaReleasedReport"
      ) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach(function (k) {
      localStorage.removeItem(k);
    });
    return keysToDelete.length;
  }

  async function executeFullBankAndCloudWipe() {
    var resetBtn = document.getElementById("reset-all-btn");
    if (resetBtn) {
      resetBtn.disabled = true;
      resetBtn.innerHTML = `<span>⏳ Đang dọn...</span>`;
    }

    var deletedR2Count = 0;
    var deletedExamCodes = new Set([targetCode]);

    try {
      if (window.TMAR2 && typeof window.TMAR2.list === "function" && typeof window.TMAR2.remove === "function") {
        var prefixes = ["data/exams/", "passages/", "questions/", "assets/TSA_PRACTICE_FULL_01/"];
        var keepKeys = new Set(["data/exams/index.json", "data/exams/drive_links.json"]);

        for (var pIdx = 0; pIdx < prefixes.length; pIdx++) {
          var prefix = prefixes[pIdx];
          for (var round = 0; round < 20; round++) {
            var res = await window.TMAR2.list(prefix);
            var objs = Array.isArray(res && res.objects) ? res.objects : [];
            var targets = objs
              .map(function (o) { return o && o.key ? String(o.key) : ""; })
              .filter(function (k) { return k && !keepKeys.has(k); });

            if (targets.length === 0) break;

            for (var i = 0; i < targets.length; i += 6) {
              var batch = targets.slice(i, i + 6);
              await Promise.all(batch.map(function (key) {
                var codeMatch = key.match(/^data\/exams\/([^/]+)\.json$/i);
                if (codeMatch && codeMatch[1]) deletedExamCodes.add(codeMatch[1]);
                return window.TMAR2.remove(key).then(function () {
                  deletedR2Count++;
                });
              }));
            }

            if (objs.length < 200) break;
          }
        }

        await window.TMAR2.putJson("data/exams/index.json", []);
      }

      if (window.supabaseClient && deletedExamCodes.size > 0) {
        try {
          await window.supabaseClient.from("exam_answers").delete().in("exam_code", Array.from(deletedExamCodes));
        } catch (sbErr) {
          console.warn("Supabase exam_answers cleanup warning:", sbErr);
        }
      }

      clearAllLocalExamStorage();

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
      indexList = [];
      selectedGroupId = null;
      selectedQuestionIdx = null;
      currentPage = 1;

      window.switchSubjectTab(selectedSubject || "math");
      showToast("✓ Đã xóa sạch toàn bộ câu hỏi và " + deletedR2Count + " tệp cũ trên Cloud!");
    } catch (err) {
      console.error("Reset bank & cloud error:", err);
      showToast("❌ Lỗi khi xóa trên Cloud: " + (err.message || err), true);
    } finally {
      if (resetBtn) {
        resetBtn.disabled = false;
        resetBtn.innerHTML = `<i data-lucide="trash-2"></i><span>Xóa sạch web</span>`;
        if (window.lucide) window.lucide.createIcons();
      }
    }
  }

  window.openResetBankModal = function () {
    showConfirmModal(
      "Xóa SẠCH toàn bộ câu hỏi, đề thi cũ và ảnh rác (trên máy bạn + Cloudflare R2) để nhập lại từ đầu?\n(Không xóa tài khoản, khóa học và link tài liệu)",
      function () {
        executeFullBankAndCloudWipe();
      }
    );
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
    var qType = document.getElementById("q-type")?.value || "single_choice";
    var qTextWrap = document.getElementById("q-text-field-wrap");
    if (qTextWrap) {
      qTextWrap.style.display = (qType === "matching_drag_drop") ? "none" : "block";
    }
    var insertBtn = document.getElementById("qb-insert-blank-btn");
    if (insertBtn) {
      insertBtn.style.display = (qType === "drag_drop" || qType === "fill_blank") ? "inline-flex" : "none";
    }
    var q = collectFormQuestion();
    populateTypeFields(q, qType);
    if (window.lucide) window.lucide.createIcons();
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

  var EXTRACTOR_AI_PROFILE = {
    id: "tma-qb-extractor-v2",
    name: "TMA TSA Question Extractor",
    systemPrompt: "Bạn là chuyên gia khảo thí Đánh giá Tư duy TSA (Đại học Bách khoa Hà Nội). Nhiệm vụ là bóc tách đề thi chính xác 100%, giữ nguyên dữ kiện gốc, tách đúng từng câu hỏi và phân loại chính xác dạng bài, mức độ, chuyên đề. Chỉ bóc tách đề, KHÔNG tự giải bài hay tự viết lời giải chi tiết.",
    latexRules: "Mọi biểu thức toán học bọc trong $ ... $ (nội dòng). Escape backslash đúng chuẩn JSON: \\\\frac, \\\\dfrac, \\\\left, \\\\right, \\\\sqrt, \\\\int, \\\\sum, \\\\vec. Tuyệt đối không bọc văn bản tiếng Việt thuần túy vào trong dấu $.",
    outputRules: "Chỉ trả về duy nhất JSON hợp lệ đúng schema được yêu cầu. Không thêm markdown, không lời chào, không giải thích ngoài JSON.",
    examples: "",
    temperature: 0.1
  };

  function repairLatexString(value) {
    if (typeof value !== "string") return value;
    var s = value
      .replace(/\\*text(?:slash|backslash)/gi, "\\")
      .replace(/extbackslash/gi, "\\");
    // Repair accidental JSON control characters created when Gemini unescapes \frac, \right, \text, \beta...
    s = s
      .replace(/\u000c(?=[a-zA-Z])/g, "\\f")
      .replace(/\r(?=(?:ight|ho))/g, "\\r")
      .replace(/\t(?=(?:ext|imes|heta|an|o|riangle|au))/g, "\\t")
      .replace(/\u0008(?=(?:eta|egin|inom|ar|ig))/g, "\\b")
      .replace(/\\n(?!(?:abla|atural|eq?|eg|ewline|i(?![a-zA-Z])|mid|ot(?:in)?|u(?:ll)?|vdash|parallel|geq|leq|leftrightarrow|rightarrow|Rightarrow)\b)/g, "\n");
    return s;
  }

  function inferTopicFallback(question, targetSubject) {
    var text = ((question && question.question) || "").toLowerCase();
    if (targetSubject === "reading") return "Đọc hiểu văn bản";
    if (targetSubject === "science") {
      if (/điện|mạch|từ trường|quang|sóng|dao động|nhiệt|cơ học|gia tốc|vận tốc|lực/.test(text)) return "Vật lí";
      if (/mol|phản ứng|dung dịch|axit|bazo|este|oxi hóa|hóa học|kim loại|khí/.test(text)) return "Hóa học";
      if (/gen|adn|arn|tế bào|di truyền|sinh thái|quần thể|enzyme|quang hợp/.test(text)) return "Sinh học";
      return "Khoa học tổng hợp";
    }
    if (/nguyên hàm|tích phân|\\int/.test(text)) return "Nguyên hàm & Tích phân";
    if (/oxyz|mặt phẳng|mặt cầu|đường thẳng.*không gian|tọa độ trong không gian/.test(text)) return "Tọa độ Oxyz";
    if (/hình chóp|lăng trụ|thể tích|khoảng cách|góc giữa|hình trụ|hình nón|mặt nón/.test(text)) return "Hình học không gian";
    if (/xác suất|tổ hợp|chỉnh hợp|hoán vị|nhị thức|biến cố/.test(text)) return "Tổ hợp & Xác suất";
    if (/log|mũ|lũy thừa|\\ln/.test(text)) return "Mũ & Logarit";
    if (/đạo hàm|cực trị|đồng biến|nghịch biến|tiệm cận|bảng biến thiên|đồ thị hàm số/.test(text)) return "Hàm số & Đạo hàm";
    if (/cấp số|dãy số|giới hạn|\\lim/.test(text)) return "Dãy số & Giới hạn";
    if (/lượng giác|\\sin|\\cos|\\tan/.test(text)) return "Lượng giác";
    return "Toán học tổng hợp";
  }

  function normalizeQuestionType(rawType, question) {
    var t = String(rawType || "").trim().toLowerCase();
    if (t === "single" || t === "mcq" || t === "multiple_choice_single") return "single_choice";
    if (t === "multi" || t === "multiple" || t === "multiple_select") return "multiple_choice";
    if (t === "tf" || t === "true/false" || t === "dung_sai") return "true_false";
    if (t === "short_answer" || t === "numeric" || t === "number") return "numeric_answer";
    if (t === "fill" || t === "fill_in_blank" || t === "blank") return "fill_blank";
    if (t === "drag" || t === "matching") return "drag_drop";
    if (["single_choice", "multiple_choice", "true_false", "drag_drop", "fill_blank", "numeric_answer"].indexOf(t) !== -1) {
      return t;
    }
    if (question && Array.isArray(question.statements) && question.statements.length > 0) return "true_false";
    if (question && Array.isArray(question.items) && question.items.length > 0) return "drag_drop";
    if (question && Array.isArray(question.options) && question.options.length > 0) return "single_choice";
    return "single_choice";
  }

  function normalizeDifficultyValue(rawDiff) {
    if (typeof rawDiff === "number" && Number.isFinite(rawDiff)) {
      if (rawDiff >= 3) return 3;
      if (rawDiff === 2) return 2;
      return 1;
    }
    var s = String(rawDiff || "").trim().toLowerCase();
    if (/3|khó|vận dụng cao|vdc/.test(s)) return 3;
    if (/2|trung bình|tb|vận dụng/.test(s)) return 2;
    return 1;
  }

  function cleanTmaQuestionData(question, targetSubject) {
    if (!question || typeof question !== "object") return;
    if (question.hasOwnProperty("question_no")) {
      var qNum = Number(question.question_no);
      if (Number.isFinite(qNum) && qNum > 0) question.question_no = qNum;
    }

    question.question_type = normalizeQuestionType(question.question_type, question);
    question.difficulty = normalizeDifficultyValue(question.difficulty);

    if (typeof question.question === "string") {
      question.question = repairLatexString(question.question).trim();
    }
    if (typeof question.topic === "string") {
      question.topic = repairLatexString(question.topic).trim();
    }
    if (!question.topic || /^chủ đề kiến thức$/i.test(question.topic)) {
      question.topic = inferTopicFallback(question, targetSubject || selectedSubject);
    }

    if (Array.isArray(question.options)) {
      question.options = question.options.map(function (opt, idx) {
        var key = (opt && opt.key) ? String(opt.key).trim().toUpperCase() : ["A", "B", "C", "D"][idx] || String(idx + 1);
        var txt = (opt && typeof opt.text === "string") ? repairLatexString(opt.text).trim() : String((opt && opt.text) || "");
        txt = txt.replace(/^[A-D][.)]\s*/i, "");
        return { key: key, text: txt };
      });
    }

    if (Array.isArray(question.statements)) {
      question.statements = question.statements.map(function (st, idx) {
        var id = (st && st.id) ? String(st.id).trim().toLowerCase() : ["a", "b", "c", "d"][idx] || String.fromCharCode(97 + idx);
        var txt = (st && typeof st.text === "string") ? repairLatexString(st.text).trim() : String((st && st.text) || "");
        txt = txt.replace(/^(?:mệnh\s*đề\s*)?[a-d][.):]\s*/i, "");
        return { id: id, text: txt };
      });
    }

    if (Array.isArray(question.items)) {
      question.items = question.items.map(function (it, idx) {
        var id = (it && it.id) ? String(it.id).trim() : ("i" + (idx + 1));
        var txt = (it && typeof it.text === "string") ? repairLatexString(it.text).trim() : String((it && it.text) || "");
        return { id: id, text: txt };
      });
    }

    if (Array.isArray(question.body)) {
      question.body = question.body.map(function (part) {
        if (part && part.type === "text" && typeof part.content === "string") {
          return { type: "text", content: repairLatexString(part.content) };
        }
        return part;
      });
    }

    if (question.question_type === "true_false" && typeof question.correct_answer === "string") {
      var tfAns = {};
      question.correct_answer.split(/[|;,]/).forEach(function(pair) {
        var parts = pair.split(/[=:]/);
        if (parts.length === 2) {
          var stId = parts[0].trim().toLowerCase();
          var val = parts[1].trim().toLowerCase();
          tfAns[stId] = (val === "t" || val === "true" || val === "đ" || val === "đúng" || val === "dung" || val === "1");
        }
      });
      question.correct_answer = tfAns;
    }

    if (question.question_type === "drag_drop" && typeof question.correct_answer === "string") {
      var ddAns = {};
      var rawAns = question.correct_answer.trim();
      var separator = rawAns.includes("|") ? "|" : (rawAns.includes(";") ? ";" : ",");
      rawAns.split(separator).forEach(function(pair, idx) {
        pair = pair.trim();
        if (!pair) return;
        var eqSign = pair.includes("=") ? "=" : (pair.includes(":") ? ":" : null);
        if (eqSign) {
          var parts = pair.split(eqSign);
          if (parts.length === 2) ddAns[parts[0].trim()] = parts[1].trim();
        } else {
          ddAns["o" + (idx + 1)] = pair;
        }
      });
      question.correct_answer = ddAns;
    }

    if (question.question_type === "fill_blank") {
      if (typeof question.question === "string") {
        var blankSeq = 0;
        question.question = question.question.replace(/_{3,}|\.\.\.\s*\(\d+\)|\[blank\]/gi, function () {
          blankSeq++;
          return "[o" + blankSeq + "]";
        });
      }
      if (typeof question.correct_answer === "string") {
        var fbAns = {};
        var rawFb = repairLatexString(question.correct_answer).trim();
        var isMulti = /\[(o\d+|blank)\]/.test(question.question || question.prompt || "");
        if (isMulti || rawFb.includes("=") || rawFb.includes(":")) {
          var sepFb = rawFb.includes("|") ? "|" : (rawFb.includes(";") ? ";" : ",");
          rawFb.split(sepFb).forEach(function(pair, idx) {
            pair = pair.trim();
            if (!pair) return;
            var eqSign = pair.includes("=") ? "=" : (pair.includes(":") ? ":" : null);
            if (eqSign) {
              var parts = pair.split(eqSign);
              if (parts.length === 2) fbAns[parts[0].trim()] = parts[1].trim();
            } else {
              fbAns["o" + (idx + 1)] = pair;
            }
          });
          question.correct_answer = fbAns;
        } else {
          question.correct_answer = rawFb;
        }
      }
    }

    if (!question.explanation) {
      question.explanation = question.solution_details || question.solution_detail || question.solution || question.answer_explanation || "";
    }
    if (typeof question.explanation === "string") {
      question.explanation = repairLatexString(question.explanation).trim();
      question.solution_details = question.explanation;
    }
  }

  function safeParseGeminiJson(rawText) {
    if (!rawText || typeof rawText !== "string") return {};
    var clean = rawText.trim()
      .replace(/^```(?:json)?\s*/gi, "")
      .replace(/\s*```$/gi, "")
      .trim();

    var firstBrace = clean.indexOf("{");
    var lastBrace = clean.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      clean = clean.slice(firstBrace, lastBrace + 1);
    }

    try {
      return JSON.parse(clean);
    } catch (e) {
      var repaired = clean
        .replace(/,\s*([}\]])/g, "$1")
        .replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
      try {
        return JSON.parse(repaired);
      } catch (err) {
        return {};
      }
    }
  }

  function getSubjectDisplayName(subj) {
    if (subj === "reading") return "Tư duy Đọc hiểu";
    if (subj === "science") return "Tư duy Khoa học";
    return "Tư duy Toán học";
  }

  window.onQbModalSubjectChange = function(val) {
    modalTargetSubject = (val === "reading" || val === "science") ? val : "math";
    var targetBadge = document.getElementById("qb-modal-target-badge");
    if (targetBadge) targetBadge.textContent = getSubjectDisplayName(modalTargetSubject);
    var rawTextarea = document.getElementById("qb-ai-raw-text");
    if (rawTextarea) {
      if (modalTargetSubject === "reading" || modalTargetSubject === "science") {
        rawTextarea.placeholder = "Dán ngữ liệu và các câu hỏi Đọc hiểu / Khoa học hoặc JSON...\nVí dụ:\n[1] Nội dung đoạn văn...\nCâu 1. ...\nA. ...  B. ...  C. ...  D. ...";
      } else {
        rawTextarea.placeholder = "Dán đề thi Toán (nhiều câu cùng lúc), văn bản thô hoặc JSON vào đây...";
      }
    }
  };

  window.openQuestionBankModal = function() {
    var modal = document.getElementById("modal-question-bank-manager");
    if (modal) modal.style.display = "flex";
    modalTargetSubject = (activeListTab === "reading" || activeListTab === "science") ? activeListTab : (lastBankSubject || "math");
    var subSelect = document.getElementById("qb-modal-subject-select");
    if (subSelect) subSelect.value = modalTargetSubject;
    window.onQbModalSubjectChange(modalTargetSubject);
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
      dropzone.classList.add("is-dragover");
    });
    dropzone.addEventListener("dragleave", function(e) {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("is-dragover");
    });
    dropzone.addEventListener("drop", function(e) {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("is-dragover");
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
      if (btnFile) btnFile.classList.add("active");
      if (btnText) btnText.classList.remove("active");
    } else {
      if (fileBox) fileBox.style.display = "none";
      if (textBox) textBox.style.display = "flex";
      if (btnText) btnText.classList.add("active");
      if (btnFile) btnFile.classList.remove("active");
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
          responseMimeType: "application/json",
          temperature: 0.1
        }
      };

      var res = await window.TMA_AI.generate(payload, { profile: EXTRACTOR_AI_PROFILE });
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
          responseMimeType: "application/json",
          temperature: 0.1
        }
      };

      var res = await window.TMA_AI.generate(payload, { profile: EXTRACTOR_AI_PROFILE });
      if (res.status === 401) {
        var authErr = new Error("Phiên đăng nhập giáo viên đã hết hạn. Vui lòng đăng nhập lại.");
        authErr.status = 401;
        authErr.code = "AUTH_EXPIRED";
        throw authErr;
      }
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
      if (err && (err.status === 401 || err.code === "AUTH_EXPIRED")) throw err;
      console.warn("extractPageFigures error on page " + pageIdx + ":", err);
      return [];
    }
  }

  async function extractWorkerError(res) {
    var raw = await res.text().catch(function () { return ""; });
    var msg = "";
    try {
      var parsed = JSON.parse(raw);
      msg = parsed && parsed.error && parsed.error.message ? parsed.error.message : (parsed.message || "");
    } catch (_e) {
      msg = raw;
    }
    var err = new Error(msg || ("Lỗi gọi Gemini AI (HTTP " + res.status + ")"));
    err.status = res.status;
    if (res.status === 401) err.code = "AUTH_EXPIRED";
    return err;
  }

  function promptReloginIfExpired(err) {
    var msg = String((err && err.message) || "");
    var isExpired = (err && (err.status === 401 || err.code === "AUTH_EXPIRED")) ||
      /het han|khong hop le|401|AUTH_EXPIRED/i.test(msg);
    if (!isExpired) return false;
    if (window.confirm("Phiên đăng nhập giáo viên đã hết hạn.\nNhấn OK để chuyển sang trang đăng nhập lại.")) {
      localStorage.removeItem("teacherInfo");
      window.location.href = "login.html#teacher";
    }
    return true;
  }

  function buildTsaExtractionPrompt(targetSubject, opts) {
    var o = opts || {};
    var subjectRules = "";
    if (targetSubject === "math") {
      subjectRules = [
        "- Đây là phần TƯ DUY TOÁN HỌC. Tách từng câu hỏi riêng lẻ đưa vào mảng \"questions\" theo đúng thứ tự đọc (nếu trang chia 2 cột thì đọc hết cột trái từ trên xuống rồi sang cột phải).",
        "- \"topic\" phải thuộc nhóm chuyên đề Toán TSA chuẩn (ví dụ: \"Hàm số & Đạo hàm\", \"Mũ & Logarit\", \"Nguyên hàm & Tích phân\", \"Hình học không gian\", \"Tọa độ Oxyz\", \"Tổ hợp & Xác suất\", \"Dãy số & Giới hạn\", \"Lượng giác\", \"Số học & Tư duy logic\")."
      ].join("\n");
    } else {
      var subjLabel = targetSubject === "reading" ? "TƯ DUY ĐỌC HIỂU" : "TƯ DUY KHOA HỌC";
      var topicExamples = targetSubject === "reading"
        ? "\"Đọc hiểu Khoa học\", \"Đọc hiểu Công nghệ\", \"Đọc hiểu Xã hội & Kinh tế\", \"Đọc hiểu Văn học & Nghệ thuật\""
        : "\"Vật lí\", \"Hóa học\", \"Sinh học\", \"Khoa học liên môn\"";
      subjectRules = [
        "- Đây là phần " + subjLabel + ". Gom ngữ liệu bài đọc / thí nghiệm cùng chùm câu hỏi đi kèm vào mảng \"groups\". Nếu trang/văn bản có nhiều bài đọc khác nhau, tách thành nhiều object trong \"groups\".",
        "- Giữ nguyên ký hiệu đoạn [0], [1], [2] ở đầu đoạn văn dạng <strong>[1]</strong> ...",
        "- \"topic\" phân loại chuẩn theo lĩnh vực (" + topicExamples + ").",
        o.previousGroupTitle
          ? ("- NGỮ CẢNH TRANG TRƯỚC: Trang trước đang dở bài đọc \"" + o.previousGroupTitle + "\". Nếu phần đầu trang này chỉ có các câu hỏi nối tiếp mà KHÔNG có đoạn văn ngữ liệu mới, đặt \"continues_previous_group\": true cho nhóm đó.")
          : ""
      ].filter(Boolean).join("\n");
    }

    var figureRules = "";
    if (o.isVision) {
      figureRules = [
        "3. ĐỐI CHIẾU & CẮT HÌNH MINH HỌA / ĐỒ THỊ / BẢNG BIỂU:",
        "   - Nếu câu hỏi hoặc ngữ liệu có hình vẽ, đồ thị, sơ đồ mạch, bảng biến thiên hoặc nhắc \"hình vẽ bên\", \"đồ thị bên\", \"hình dưới\", \"sơ đồ bên\": đặt \"has_image\": true và trả về \"image_box\": [ymin, xmin, ymax, xmax] (chuẩn hoá 0..1000) bao trọn hình đó.",
        "   - Nếu không có hình: \"has_image\": false, \"image_box\": null."
      ].join("\n");
      if (Array.isArray(o.pageFigures) && o.pageFigures.length > 0) {
        figureRules += "\n   - CÁC HÌNH ĐÃ TÁCH SẴN TRÊN TRANG:\n" +
          o.pageFigures.map(function (f) { return "     * " + f.figure_id + ": " + f.description; }).join("\n") +
          "\n   - Câu hỏi dùng hình nào BẮT BUỘC gán \"figure_id\": \"<mã hình>\" (ví dụ \"fig_1\").";
      }
    }

    return [
      "Bạn là chuyên gia khảo thí Đánh giá Tư duy TSA. Hãy bóc tách CHÍNH XÁC 100% nội dung sang JSON hợp lệ theo schema dưới đây.",
      "",
      "QUY TẮC BÓC TÁCH & PHÂN LOẠI:",
      subjectRules,
      "1. DẠNG CÂU HỎI (question_type):",
      "   - \"single_choice\": Trắc nghiệm 4 lựa chọn A, B, C, D (options: [{\"key\":\"A\",\"text\":\"...\"}, ...], correct_answer: \"A\"). Bỏ tiền tố A./B./C./D. trong text.",
      "   - \"multiple_choice\": Trắc nghiệm chọn nhiều đáp án (options + correct_answer: \"A, B\").",
      "   - \"true_false\": Đúng/Sai a, b, c, d (statements: [{\"id\":\"a\",\"text\":\"...\"}, ...], correct_answer: {\"a\": true, \"b\": false, ...}). Không kèm tiền tố a./Mệnh đề a trong text.",
      "   - \"drag_drop\" (Kéo thả thẻ từ hoặc Ghép nối A, B, C -> 1, 2, 3):",
      "     + items: [{\"id\":\"i1\",\"text\":\"...\"}, ...]. Nếu đề có khung chữ cái đỏ A, B, C, D, E... phía trên thì giữ đúng thứ tự A=i1, B=i2... và BỎ chữ cái A, B, C đầu dòng.",
      "     + body (dạng điền vào câu): [{\"type\":\"text\",\"content\":\"...\"}, {\"type\":\"blank\",\"id\":\"o1\"}, ...].",
      "     + body (dạng ghép nối 1, 2, 3... → Bấm chọn đáp án): mỗi dòng ghép nối PHẢI gồm 1 text kết thúc bằng \" → \" và 1 blank (vd: [{\"type\":\"text\",\"content\":\"Cytochrome → \"}, {\"type\":\"blank\",\"id\":\"o1\"}, {\"type\":\"text\",\"content\":\"Đại thực bào → \"}, {\"type\":\"blank\",\"id\":\"o2\"}]). BỎ số thứ tự 1, 2, 3... đầu dòng.",
      "     + correct_answer: \"o1=i1 | o2=i2\".",
      "   - \"fill_blank\": Điền khuyết (question chứa [o1], [o2], correct_answer: \"o1=... | o2=...\").",
      "   - \"numeric_answer\": Trả lời ngắn dạng số (correct_answer: số hoặc chuỗi số).",
      "2. MỨC ĐỘ (difficulty): 1 = M1 (Nhận biết/Thông hiểu), 2 = M2 (Vận dụng), 3 = M3 (Vận dụng cao).",
      "3. LATEX & ESCAPE JSON: Bọc mọi công thức toán bằng $ ... $. Tuyệt đối escape backslash trong chuỗi JSON: \\\\frac, \\\\dfrac, \\\\left, \\\\right, \\\\sqrt, \\\\int. Không bọc chữ tiếng Việt thuần túy vào $.",
      figureRules,
      "4. KHÔNG TỰ ĐỘNG GIẢI BÀI: Khi quét từ ảnh, PDF hoặc văn bản thô, CHỈ trích xuất đề bài, các phương án và đáp án (nếu trên tài liệu có in sẵn bảng đáp án). TUYỆT ĐỐI để \"explanation\": \"\" (chuỗi rỗng), KHÔNG tự giải hoặc viết tóm tắt lời giải chi tiết.",
      "",
      "JSON SCHEMA:",
      "{",
      "  \"section_id\": \"" + targetSubject + "\",",
      "  \"questions\": [",
      "    {",
      "      \"question_no\": 1,",
      "      \"question_type\": \"single_choice\",",
      "      \"question\": \"Nội dung câu hỏi...\",",
      "      \"has_image\": false,",
      "      \"image_box\": null,",
      "      \"figure_id\": null,",
      "      \"options\": [{\"key\":\"A\",\"text\":\"...\"}],",
      "      \"statements\": [],",
      "      \"items\": [],",
      "      \"body\": [],",
      "      \"correct_answer\": \"A\",",
      "      \"difficulty\": 2,",
      "      \"topic\": \"Tên chuyên đề\",",
      "      \"explanation\": \"\"",
      "    }",
      "  ],",
      "  \"groups\": [",
      "    {",
      "      \"title\": \"Tiêu đề ngữ liệu\",",
      "      \"topic\": \"Chủ đề ngữ liệu\",",
      "      \"difficulty\": 2,",
      "      \"continues_previous_group\": false,",
      "      \"passage\": \"Nội dung đoạn văn ngữ liệu...\",",
      "      \"has_image\": false,",
      "      \"image_box\": null,",
      "      \"figure_id\": null,",
      "      \"questions\": []",
      "    }",
      "  ]",
      "}"
    ].filter(Boolean).join("\n");
  }

  function ensureTargetSection(targetSubject) {
    var sec = getSection(targetSubject);
    if (!sec) {
      sec = {
        section_id: targetSubject,
        section_label: getSubjectDisplayName(targetSubject),
        layout: targetSubject === "math" ? "single" : "passage"
      };
      if (targetSubject === "math") sec.questions = []; else sec.groups = [];
      if (!examObj.sections) examObj.sections = [];
      examObj.sections.push(sec);
    }
    if (targetSubject === "math" && !Array.isArray(sec.questions)) sec.questions = [];
    if (targetSubject !== "math" && !Array.isArray(sec.groups)) sec.groups = [];
    return sec;
  }

  function extractGroupsFromParsed(parsed) {
    if (!parsed || typeof parsed !== "object") return [];
    if (Array.isArray(parsed.groups) && parsed.groups.length > 0) return parsed.groups;
    if (parsed.group && typeof parsed.group === "object") return [parsed.group];
    if (parsed.data) {
      if (Array.isArray(parsed.data.groups) && parsed.data.groups.length > 0) return parsed.data.groups;
      if (parsed.data.group && typeof parsed.data.group === "object") return [parsed.data.group];
    }
    return [];
  }

  function extractQuestionsFromParsed(parsed) {
    if (!parsed || typeof parsed !== "object") return [];
    if (Array.isArray(parsed.questions)) return parsed.questions;
    if (parsed.data && Array.isArray(parsed.data.questions)) return parsed.data.questions;
    return [];
  }

  function normalizeGroupData(group, targetSubject, fallbackTitle) {
    if (!group || typeof group !== "object") return null;
    if (!group.group_id) {
      group.group_id = "g_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    }
    group.title = repairLatexString(String(group.title || fallbackTitle || "Ngữ liệu bài đọc")).trim();
    group.passage = repairLatexString(String(group.passage || (group.stimulus && group.stimulus.content) || "")).trim();
    if (!group.stimulus) group.stimulus = { type: "passage", content: group.passage };
    else group.stimulus.content = group.passage;

    if (!Array.isArray(group.questions)) group.questions = [];
    group.questions.forEach(function (gq, idx) {
      cleanTmaQuestionData(gq, targetSubject);
      if (!gq.question_no) gq.question_no = idx + 1;
    });

    if (!group.topic && group.questions[0] && group.questions[0].topic) {
      group.topic = group.questions[0].topic;
    } else if (group.topic) {
      group.topic = repairLatexString(String(group.topic)).trim();
    } else {
      group.topic = inferTopicFallback({ question: group.passage }, targetSubject);
    }
    group.difficulty = normalizeDifficultyValue(group.difficulty || (group.questions[0] && group.questions[0].difficulty) || 1);
    return group;
  }

  function enqueuePendingGroups(targetSubject, rawGroups, standaloneQuestions, fallbackTitle, lastPendingGroup) {
    var addedQuestionsCount = 0;
    var latestGroup = lastPendingGroup || null;

    rawGroups.forEach(function (grp) {
      var normalized = normalizeGroupData(grp, targetSubject, fallbackTitle);
      if (!normalized) return;

      if (normalized.continues_previous_group && latestGroup && (!normalized.passage || normalized.passage.length < 40)) {
        normalized.questions.forEach(function (gq) {
          gq.question_no = latestGroup.questions.length + 1;
          latestGroup.questions.push(gq);
          addedQuestionsCount++;
        });
        return;
      }

      if (!normalized.passage && normalized.questions.length === 0) return;
      pendingQueue.push({
        id: "pq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        subject: targetSubject,
        kind: "passage",
        data: normalized,
        createdAt: Date.now()
      });
      latestGroup = normalized;
      addedQuestionsCount += normalized.questions.length;
    });

    if (Array.isArray(standaloneQuestions) && standaloneQuestions.length > 0) {
      standaloneQuestions.forEach(function (sq) { cleanTmaQuestionData(sq, targetSubject); });
      if (latestGroup && rawGroups.length === 0) {
        standaloneQuestions.forEach(function (sq) {
          sq.question_no = latestGroup.questions.length + 1;
          latestGroup.questions.push(sq);
          addedQuestionsCount++;
        });
      } else {
        var autoGroup = normalizeGroupData({
          title: fallbackTitle || "Ngữ liệu vừa nhập",
          passage: "",
          questions: standaloneQuestions
        }, targetSubject, fallbackTitle);
        if (autoGroup) {
          pendingQueue.push({
            id: "pq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
            subject: targetSubject,
            kind: "passage",
            data: autoGroup,
            createdAt: Date.now()
          });
          latestGroup = autoGroup;
          addedQuestionsCount += autoGroup.questions.length;
        }
      }
    }

    return { addedCount: addedQuestionsCount, latestGroup: latestGroup };
  }

  function enqueuePendingMathQuestions(rawQuestions) {
    var count = 0;
    (rawQuestions || []).forEach(function (mq) {
      cleanTmaQuestionData(mq, "math");
      pendingQueue.push({
        id: "pq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        subject: "math",
        kind: "math_q",
        data: mq,
        createdAt: Date.now()
      });
      count++;
    });
    return count;
  }

  function ingestGroupsIntoSection(sec, targetSubject, rawGroups, standaloneQuestions, fallbackTitle, lastActiveGroup) {
    var addedQuestionsCount = 0;
    var stagedKey = "tma_tsa_staged_" + targetSubject;
    var stagedGroups = [];
    try { stagedGroups = JSON.parse(localStorage.getItem(stagedKey) || "[]"); } catch (e) {}

    var latestGroup = lastActiveGroup || null;

    rawGroups.forEach(function (grp) {
      var normalized = normalizeGroupData(grp, targetSubject, fallbackTitle);
      if (!normalized) return;

      if (normalized.continues_previous_group && latestGroup && (!normalized.passage || normalized.passage.length < 40)) {
        normalized.questions.forEach(function (gq) {
          gq.question_no = latestGroup.questions.length + 1;
          latestGroup.questions.push(gq);
          addedQuestionsCount++;
        });
        return;
      }

      if (!normalized.passage && normalized.questions.length === 0) return;
      sec.groups.push(normalized);
      stagedGroups.push(normalized);
      latestGroup = normalized;
      addedQuestionsCount += normalized.questions.length;
    });

    if (Array.isArray(standaloneQuestions) && standaloneQuestions.length > 0) {
      standaloneQuestions.forEach(function (sq) { cleanTmaQuestionData(sq, targetSubject); });
      if (latestGroup && rawGroups.length === 0) {
        standaloneQuestions.forEach(function (sq) {
          sq.question_no = latestGroup.questions.length + 1;
          latestGroup.questions.push(sq);
          addedQuestionsCount++;
        });
      } else {
        var autoGroup = normalizeGroupData({
          title: fallbackTitle || "Ngữ liệu trích xuất AI",
          passage: "",
          questions: standaloneQuestions
        }, targetSubject, fallbackTitle);
        if (autoGroup) {
          sec.groups.push(autoGroup);
          stagedGroups.push(autoGroup);
          latestGroup = autoGroup;
          addedQuestionsCount += autoGroup.questions.length;
        }
      }
    }

    localStorage.setItem(stagedKey, JSON.stringify(stagedGroups));
    return { addedCount: addedQuestionsCount, latestGroup: latestGroup };
  }

  async function matchQuestionOrGroupFigures(itemCanvas, targetObj, pageFigures, labelText, onStatus) {
    if (!targetObj) return 0;
    var cropped = 0;
    var matchedFig = null;

    if (targetObj.figure_id && pageFigures.length > 0) {
      matchedFig = pageFigures.find(function (f) { return f.figure_id === targetObj.figure_id; });
    }
    var refText = targetObj.question || targetObj.passage || targetObj.title || "";
    if (!matchedFig && pageFigures.length > 0 && DIAGRAM_REGEX.test(refText)) {
      matchedFig = findBestMatchingFigure(refText, pageFigures);
    }

    if (matchedFig) {
      if (targetObj.hasOwnProperty("passage")) {
        targetObj.passage_image_url = matchedFig.image_url;
        if (!targetObj.stimulus) targetObj.stimulus = {};
        targetObj.stimulus.image_url = matchedFig.image_url;
      } else {
        attachCroppedImageLink(targetObj, matchedFig.image_url, matchedFig.box, targetObj.image_url);
      }
      if (onStatus) onStatus("Khớp hình " + matchedFig.figure_id + " (" + labelText + ")");
      return 1;
    }

    var rawBox = (targetObj.has_image && targetObj.image_box) ? targetObj.image_box : null;
    var needsTargetedLocalization = (!rawBox && DIAGRAM_REGEX.test(refText)) ||
      (rawBox && DIAGRAM_REGEX.test(refText) && Array.isArray(rawBox) && (rawBox[2] - rawBox[0] > 350));

    if (needsTargetedLocalization) {
      if (onStatus) onStatus("Đang định vị hình vẽ (" + labelText + ")...");
      var betterBox = await locateDiagramBoxForQuestion(itemCanvas, refText, labelText);
      if (betterBox) rawBox = betterBox;
    }

    if (rawBox) {
      var croppedUrl = await cropAndUploadImage(itemCanvas, rawBox);
      if (croppedUrl) {
        if (targetObj.hasOwnProperty("passage")) {
          targetObj.passage_image_url = croppedUrl;
          if (!targetObj.stimulus) targetObj.stimulus = {};
          targetObj.stimulus.image_url = croppedUrl;
        } else {
          attachCroppedImageLink(targetObj, croppedUrl, rawBox, targetObj.image_url);
        }
        cropped = 1;
      }
    }
    return cropped;
  }

  window.processAiFileExtract = async function() {
    if (!qbSelectedFiles || qbSelectedFiles.length === 0) {
      window.alert("Vui lòng chọn hoặc kéo thả tệp PDF / ảnh đề thi trước khi quét.");
      return;
    }

    var targetSubject = modalTargetSubject || selectedSubject || "math";

    var progressContainer = document.getElementById("qb-file-progress-container");
    var progressBar = document.getElementById("qb-file-progress-bar");
    var progressLabel = document.getElementById("qb-file-progress-label");
    var progressPct = document.getElementById("qb-file-progress-pct");
    var logEl = document.getElementById("qb-file-log");
    var scanBtn = document.getElementById("qb-start-scan-btn");

    if (progressContainer) progressContainer.style.display = "flex";
    if (logEl) logEl.innerHTML = "";
    if (scanBtn) scanBtn.disabled = true;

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
      setProgress(2, "Đang xác thực phiên AI...", "Kiểm tra kết nối và phiên đăng nhập giáo viên...");
      if (window.TMA_AI && typeof window.TMA_AI.health === "function") {
        await window.TMA_AI.health();
      }
      setProgress(5, "Đang chuẩn bị tệp...", "Bắt đầu quét " + qbSelectedFiles.length + " tệp cho " + getSubjectDisplayName(targetSubject) + "...");

      var pagesToProcess = [];

      for (var fi = 0; fi < qbSelectedFiles.length; fi++) {
        var file = qbSelectedFiles[fi];
        var fName = file.name || "Tệp";
        var isPdf = file.type === "application/pdf" || fName.toLowerCase().endsWith(".pdf");

        if (isPdf) {
          setProgress(10, "Đang đọc PDF: " + fName, "Giải mã các trang PDF...");
          var pdfLib = await loadPdfJsLib();
          var arrayBuffer = await new Promise(function(res, rej) {
            var reader = new FileReader();
            reader.onload = function(e) { res(e.target.result); };
            reader.onerror = rej;
            reader.readAsArrayBuffer(file);
          });
          var pdfDoc = await pdfLib.getDocument({ data: arrayBuffer }).promise;
          var numPages = pdfDoc.numPages;
          setProgress(15, "Đang kết xuất PDF (" + numPages + " trang)...", fName + ": " + numPages + " trang.");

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
          setProgress(10, "Đang đọc ảnh: " + fName, "Chuyển ảnh sang canvas...");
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
      window.qbExtractedFigures = [];

      var sec = ensureTargetSection(targetSubject);
      var lastActiveGroup = null;

      for (var idx = 0; idx < pagesToProcess.length; idx++) {
        var item = pagesToProcess[idx];
        var basePct = 20 + Math.round((idx / pagesToProcess.length) * 70);

        var pageFigures = await extractPageFigures(item.canvas, idx, setProgress, basePct);
        if (pageFigures.length > 0) {
          setProgress(basePct + 2, "Đã tách " + pageFigures.length + " hình trang " + (idx + 1), "Đang đối chiếu hình với câu hỏi...");
        }

        setProgress(basePct + 3, "AI đang phân tích: " + item.label + "...", "Bóc tách & phân loại trang " + (idx + 1) + "/" + pagesToProcess.length + "...");

        var currentVisionPrompt = buildTsaExtractionPrompt(targetSubject, {
          isVision: true,
          pageFigures: pageFigures,
          previousGroupTitle: lastActiveGroup ? lastActiveGroup.title : ""
        });

        var pageJpegUrl = item.canvas.toDataURL("image/jpeg", 0.88);
        var b64 = pageJpegUrl.split(",")[1];

        var payload = {
          contents: [
            {
              role: "user",
              parts: [
                { text: currentVisionPrompt },
                { inlineData: { mimeType: "image/jpeg", data: b64 } },
                { text: "Hãy trích xuất toàn bộ nội dung trang này sang JSON chuẩn TMA TSA." }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1
          }
        };

        var response = await window.TMA_AI.generate(payload, { profile: EXTRACTOR_AI_PROFILE });
        if (!response.ok) {
          throw await extractWorkerError(response);
        }
        var resData = await response.json();
        var jsonText = resData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        var parsed = safeParseGeminiJson(jsonText);

        var pageQuestions = extractQuestionsFromParsed(parsed);
        var pageGroups = extractGroupsFromParsed(parsed);

        for (var qi = 0; qi < pageQuestions.length; qi++) {
          var q = pageQuestions[qi];
          q._source_page_idx = idx;
          totalCroppedImages += await matchQuestionOrGroupFigures(
            item.canvas,
            q,
            pageFigures,
            q.question_no || (qi + 1),
            function (msg) { setProgress(basePct + 4, msg); }
          );
          cleanTmaQuestionData(q, targetSubject);
          q.explanation = "";
          q.solution_details = "";
        }

        for (var gi = 0; gi < pageGroups.length; gi++) {
          var grp = pageGroups[gi];
          totalCroppedImages += await matchQuestionOrGroupFigures(
            item.canvas,
            grp,
            pageFigures,
            grp.title || "Ngữ liệu"
          );
          if (Array.isArray(grp.questions)) {
            for (var gqi = 0; gqi < grp.questions.length; gqi++) {
              var gq = grp.questions[gqi];
              gq._source_page_idx = idx;
              totalCroppedImages += await matchQuestionOrGroupFigures(
                item.canvas,
                gq,
                pageFigures,
                gq.question_no || (gqi + 1)
              );
              cleanTmaQuestionData(gq, targetSubject);
              gq.explanation = "";
              gq.solution_details = "";
            }
          }
        }

        if (targetSubject === "math") {
          var mathFromGroups = [];
          pageGroups.forEach(function (g) {
            if (Array.isArray(g.questions)) mathFromGroups = mathFromGroups.concat(g.questions);
          });
          var combinedMath = pageQuestions.concat(mathFromGroups);
          totalExtractedQuestions += enqueuePendingMathQuestions(combinedMath);
          setProgress(basePct + 5, "Trang " + (idx + 1) + " xong!", "Đã tách " + combinedMath.length + " câu hỏi từ " + item.label + " (chờ duyệt).");
        } else {
          var resIngest = enqueuePendingGroups(targetSubject, pageGroups, pageQuestions, item.label, lastActiveGroup);
          lastActiveGroup = resIngest.latestGroup;
          totalExtractedQuestions += resIngest.addedCount;
          setProgress(basePct + 5, "Trang " + (idx + 1) + " xong!", "Đã tách " + resIngest.addedCount + " câu hỏi thuộc ngữ liệu từ " + item.label + " (chờ duyệt).");
        }
      }

      savePendingQueue();

      setProgress(100, "Hoàn tất!", "Đã đưa " + totalExtractedQuestions + " câu hỏi và " + totalCroppedImages + " hình vào mục Vừa nhập gần đây.");

      setTimeout(function() {
        window.closeQuestionBankModal();
        window.switchSubjectTab("pending");
        if (window.lucide) window.lucide.createIcons();
        showToast("✓ Đã đưa " + totalExtractedQuestions + " câu vào mục Vừa nhập gần đây. Kiểm tra xong hãy bấm Lưu để đưa vào Ngân hàng!");
      }, 650);

    } catch (err) {
      console.error("AI File extract error:", err);
      setProgress(0, "Lỗi quét đề thi", "❌ " + (err.message || err));
      if (!promptReloginIfExpired(err)) {
        window.alert("❌ Đã xảy ra lỗi khi quét đề thi: " + (err.message || err));
      }
    } finally {
      if (scanBtn) scanBtn.disabled = false;
    }
  };

  window.processAiSmartExtract = async function() {
    var rawText = document.getElementById("qb-ai-raw-text")?.value || "";
    var statusEl = document.getElementById("qb-ai-status");
    var submitBtn = document.getElementById("qb-start-text-btn");
    if (!rawText.trim()) {
      window.alert("Vui lòng dán nội dung câu hỏi hoặc JSON trước khi nhập.");
      return;
    }

    var targetSubject = modalTargetSubject || selectedSubject || "math";
    var cleanInput = repairLatexString(rawText.trim());
    var directParsed = null;
    if (cleanInput.startsWith("{") && cleanInput.endsWith("}")) {
      directParsed = safeParseGeminiJson(cleanInput);
    }

    if (directParsed && (directParsed.section_id || directParsed.questions || directParsed.groups || directParsed.group || directParsed.data)) {
      if (directParsed.section_id === "math" || directParsed.section_id === "reading" || directParsed.section_id === "science") {
        targetSubject = directParsed.section_id;
      }
      var directQuestions = extractQuestionsFromParsed(directParsed);
      var directGroups = extractGroupsFromParsed(directParsed);
      var count = 0;

      if (targetSubject === "math") {
        directGroups.forEach(function (g) {
          if (Array.isArray(g.questions)) directQuestions = directQuestions.concat(g.questions);
        });
        count = enqueuePendingMathQuestions(directQuestions);
      } else {
        count = enqueuePendingGroups(targetSubject, directGroups, directQuestions, "Ngữ liệu JSON", null).addedCount;
      }

      savePendingQueue();
      window.closeQuestionBankModal();
      window.switchSubjectTab("pending");
      showToast("✓ Đã đưa " + count + " câu vào mục Vừa nhập gần đây để kiểm tra trước khi lưu!");
      return;
    }

    if (statusEl) {
      statusEl.style.display = "block";
      statusEl.style.color = "#135c97";
      statusEl.textContent = "Đang phân tích và tách câu hỏi...";
    }
    if (submitBtn) submitBtn.disabled = true;

    try {
      var prompt = buildTsaExtractionPrompt(targetSubject, { isVision: false }) +
        "\n\nVĂN BẢN ĐỀ THI CẦN BÓC TÁCH:\n" + rawText;
      var payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1
        }
      };
      var res = await window.TMA_AI.generate(payload, { profile: EXTRACTOR_AI_PROFILE });
      if (!res.ok) {
        throw await extractWorkerError(res);
      }
      var resData = await res.json();
      var jsonText = resData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      var parsed = safeParseGeminiJson(jsonText);

      var parsedQuestions = extractQuestionsFromParsed(parsed);
      var parsedGroups = extractGroupsFromParsed(parsed);
      var importedCount = 0;

      if (targetSubject === "math") {
        parsedGroups.forEach(function (g) {
          if (Array.isArray(g.questions)) parsedQuestions = parsedQuestions.concat(g.questions);
        });
        importedCount = enqueuePendingMathQuestions(parsedQuestions);
      } else {
        importedCount = enqueuePendingGroups(targetSubject, parsedGroups, parsedQuestions, "Ngữ liệu AI", null).addedCount;
      }

      if (importedCount === 0) {
        throw new Error("AI chưa trích xuất được câu hỏi nào. Vui lòng kiểm tra lại đoạn văn bản đầu vào.");
      }

      savePendingQueue();
      if (statusEl) statusEl.style.display = "none";
      window.closeQuestionBankModal();
      window.switchSubjectTab("pending");
      showToast("✓ Đã đưa " + importedCount + " câu vào mục Vừa nhập gần đây!");
    } catch(err) {
      if (statusEl) {
        statusEl.style.display = "block";
        statusEl.style.color = "#dc2626";
        statusEl.textContent = "Lỗi: " + (err.message || err);
      }
      promptReloginIfExpired(err);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  };

  function getImageExtension(file, defaultExt) {
    if (file && file.type) {
      if (file.type === "image/png") return ".png";
      if (file.type === "image/gif") return ".gif";
      if (file.type === "image/webp") return ".webp";
      if (file.type === "image/svg+xml") return ".svg";
    }
    if (file && file.name) {
      var match = file.name.match(/\.[^/.]+$/);
      if (match) return match[0];
    }
    return defaultExt || ".jpg";
  }

  function compressClipboardImage(file) {
    return new Promise(function (resolve) {
      if (!file || !file.type || file.type.indexOf("image") === -1) {
        resolve(file);
        return;
      }
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var canvas = document.createElement("canvas");
          var maxWidth = 1000;
          var width = img.width;
          var height = img.height;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);

          // Auto-invert dark-background screenshots (e.g. dark mode formulas/diagrams) into light clean diagrams
          var forcePng = false;
          try {
            var imgData = ctx.getImageData(0, 0, width, height);
            var data = imgData.data;
            var borderPixels = [
              { x: 0, y: 0 },
              { x: Math.floor(width / 2), y: 0 },
              { x: width - 1, y: 0 },
              { x: 0, y: Math.floor(height / 2) },
              { x: width - 1, y: Math.floor(height / 2) },
              { x: 0, y: height - 1 },
              { x: Math.floor(width / 2), y: height - 1 },
              { x: width - 1, y: height - 1 }
            ];
            var darkPoints = 0;
            var totalOpaquePoints = 0;
            borderPixels.forEach(function (pt) {
              var idx = (pt.y * width + pt.x) * 4;
              if (idx >= 0 && idx < data.length - 3 && data[idx + 3] > 100) {
                totalOpaquePoints++;
                var brightness = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
                if (brightness < 80) darkPoints++;
              }
            });
            if (totalOpaquePoints > 0 && (darkPoints / totalOpaquePoints) > 0.6) {
              forcePng = true;
              for (var i = 0; i < data.length; i += 4) {
                if (data[i + 3] > 0) {
                  var br = (data[i] + data[i + 1] + data[i + 2]) / 3;
                  if (br < 50) {
                    data[i + 3] = 0;
                  } else {
                    data[i] = 255 - data[i];
                    data[i + 1] = 255 - data[i + 1];
                    data[i + 2] = 255 - data[i + 2];
                  }
                }
              }
              ctx.putImageData(imgData, 0, 0);
            }
          } catch (_ex) {}

          var isPng = forcePng || (file.type === "image/png" || file.type === "image/gif" || file.type === "image/svg+xml");
          var mimeType = isPng ? "image/png" : "image/jpeg";
          var ext = isPng ? ".png" : ".jpg";
          canvas.toBlob(function (blob) {
            if (blob) {
              resolve(new File([blob], (file.name ? file.name.replace(/\.[^/.]+$/, ext) : ("image" + ext)), {
                type: mimeType,
                lastModified: Date.now()
              }));
            } else {
              resolve(file);
            }
          }, mimeType, isPng ? undefined : 0.75);
        };
        img.onerror = function () { resolve(file); };
        img.src = e.target.result;
      };
      reader.onerror = function () { resolve(file); };
      reader.readAsDataURL(file);
    });
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (ev) { resolve(ev.target.result); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function uploadAndInsertImageIntoTextarea(textarea, rawFile) {
    if (!textarea || !rawFile) return;
    var start = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
    var end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : textarea.value.length;
    var text = textarea.value;
    var loadingTag = "[IMG: Tải ảnh...]";
    textarea.value = text.substring(0, start) + loadingTag + text.substring(end);
    textarea.selectionStart = textarea.selectionEnd = start + loadingTag.length;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));

    compressClipboardImage(rawFile).then(async function (file) {
      var folderCode = String((examObj && examObj.exam_code) || targetCode || "temp").trim().replace(/_TEACHER_DRAFT/g, "");
      var fileName = Date.now() + getImageExtension(file, ".jpg");
      var finalUrl = "";

      if (window.TMAR2 && typeof window.TMAR2.upload === "function") {
        try {
          var objectKey = "passages/" + folderCode + "/" + fileName;
          var res = await window.TMAR2.upload(objectKey, file, file.type || "image/jpeg");
          finalUrl = (res && res.url) ? res.url : (window.TMAR2.publicUrl ? window.TMAR2.publicUrl(objectKey) : "");
        } catch (uploadErr) {
          console.warn("R2 upload error, fallback to DataURL:", uploadErr);
        }
      }

      if (!finalUrl) {
        finalUrl = await fileToDataUrl(file);
      }

      var finalTag = "[IMG: " + finalUrl + "]";
      textarea.value = textarea.value.replace(loadingTag, finalTag);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      showToast("✓ Đã chèn ảnh vào nội dung!");
    }).catch(function (err) {
      console.error("Paste image error:", err);
      textarea.value = textarea.value.replace(loadingTag, "");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      showToast("❌ Không thể chèn ảnh: " + (err.message || err), true);
    });
  }

  function isImageDropOrPasteTarget(target) {
    if (!target) return false;
    if (target.tagName === "TEXTAREA" && target.id !== "qb-ai-raw-text") return true;
    if (target.tagName === "INPUT" && target.classList && target.classList.contains("qb-choice-input")) return true;
    return false;
  }

  document.addEventListener("paste", function (e) {
    var target = e.target;
    if (!isImageDropOrPasteTarget(target)) return;
    var clipboard = e.clipboardData || (e.originalEvent && e.originalEvent.clipboardData);
    var items = clipboard && clipboard.items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf("image") === 0) {
        var file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          uploadAndInsertImageIntoTextarea(target, file);
          break;
        }
      }
    }
  }, true);

  document.addEventListener("dragover", function (e) {
    var target = e.target;
    if (!isImageDropOrPasteTarget(target)) return;
    var types = e.dataTransfer && e.dataTransfer.types;
    if (types && Array.prototype.indexOf.call(types, "Files") !== -1) {
      e.preventDefault();
    }
  }, true);

  document.addEventListener("drop", function (e) {
    var target = e.target;
    if (!isImageDropOrPasteTarget(target)) return;
    var files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0 && files[0].type && files[0].type.indexOf("image") === 0) {
      e.preventDefault();
      uploadAndInsertImageIntoTextarea(target, files[0]);
    }
  }, true);

})();
