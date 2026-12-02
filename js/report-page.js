(function () {
  "use strict";

  function byId(id) {
    return document.getElementById(id);
  }

  function setText(id, value) {
    var element = byId(id);
    if (element) element.textContent = value == null || value === "" ? "--" : String(value);
  }

  function formatDate(value) {
    if (!value) return "--";
    var text = String(value).trim();
    if (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}$/.test(text)) return text.replace(/[/.]/g, "-");
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return text;
    return [String(date.getDate()).padStart(2, "0"), String(date.getMonth() + 1).padStart(2, "0"), date.getFullYear()].join("-");
  }

  function issueDates(value) {
    var date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) date = new Date();
    return {
      vi: String(date.getDate()).padStart(2, "0") + " tháng " + String(date.getMonth() + 1).padStart(2, "0") + " năm " + date.getFullYear(),
      en: date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    };
  }

  function formatScore(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) return "--";
    return number.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(number) ? 0 : 2, maximumFractionDigits: 2 });
  }

  function isFemale(value) {
    var gender = String(value || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    return gender === "nu" || gender === "female" || gender === "f" || gender.indexOf("nu ") === 0;
  }

  function makeReportNumber(data) {
    var candidate = data.candidate || {};
    var source = [data.exam && data.exam.examCode, candidate.phone, data.submittedAt].join("|");
    var hash = 0;
    for (var index = 0; index < source.length; index++) hash = ((hash << 5) - hash + source.charCodeAt(index)) | 0;
    var date = new Date(data.submittedAt || Date.now());
    var dateCode = String(date.getFullYear()).slice(-2) + String(date.getMonth() + 1).padStart(2, "0") + String(date.getDate()).padStart(2, "0");
    return "TMA-" + dateCode + "-" + String(candidate.phone || "0000").slice(-4) + "-" + String(Math.abs(hash) % 10000).padStart(4, "0");
  }

  function sectionLabel(key) {
    var labels = {
      math: ["Tư duy Toán học", "Mathematical thinking skills"],
      reading: ["Tư duy Đọc hiểu", "Reading comprehension skills"],
      science: ["Tư duy Khoa học/Giải quyết vấn\u00A0đề", "Scientific thinking skills/\nProblem-solving thinking skills"]
    };
    return labels[key] || ["Phần " + String(key || "Tổng hợp"), "Exam section"];
  }

  function renderSections(data) {
    var container = byId("report-sections");
    var sections = data.sections && typeof data.sections === "object" ? data.sections : {};
    var entries = Object.keys(sections).filter(function (key) { return sections[key] && typeof sections[key] === "object"; });
    if (!entries.length) entries = ["overall"];
    container.innerHTML = "";
    entries.slice(0, 4).forEach(function (key) {
      var section = key === "overall" ? { correctCount: data.correctCount, totalQuestions: data.totalQuestions } : sections[key];
      var label = key === "overall" ? ["Kết quả tổng hợp", "Overall performance"] : sectionLabel(key);
      var row = document.createElement("div");
      row.className = "section-score-row";
      row.dataset.section = key;
      row.innerHTML = '<div class="section-score-value"><strong></strong><span></span></div><div class="section-score-label"><strong></strong><i></i></div>';
      row.querySelector(".section-score-value strong").textContent = Number(section.correctCount) || 0;
      row.querySelector(".section-score-value span").textContent = "0 - " + (Number(section.totalQuestions) || 0);
      row.querySelector(".section-score-label strong").textContent = label[0];
      row.querySelector(".section-score-label i").textContent = label[1];
      container.appendChild(row);
    });
  }

  function renderQr(reportNumber, data) {
    var container = byId("report-qr");
    var payload = ["TMA-STUDY", reportNumber, data.exam && data.exam.examCode, data.score, data.maxScore].join("|");
    try {
      if (typeof window.qrcode !== "function") throw new Error("QR library unavailable");
      var qr = window.qrcode(0, "M");
      qr.addData(payload);
      qr.make();
      container.innerHTML = qr.createSvgTag(3, 0);
    } catch (error) {
      container.textContent = reportNumber;
      container.style.fontSize = "10px";
      container.style.overflowWrap = "anywhere";
    }
  }

  var data = null;
  try {
    data = JSON.parse(sessionStorage.getItem("tmaReleasedReport") || "null");
    if (!data || data.status !== "released") {
      data = JSON.parse(localStorage.getItem("tmaReleasedReport") || "null");
    }
  } catch (error) {
    data = null;
  }
  if (!data || data.status !== "released") {
    window.location.replace("result.html");
    return;
  }

  var candidate = data.candidate || { name: data.candidateName || "", candidateId: "" };
  var female = isFemale(candidate.gender);
  var reportNumber = makeReportNumber(data);
  var issued = issueDates(new Date(data.submittedAt || Date.now()));
  setText("report-name", candidate.name || data.candidateName || "Nguyễn Văn Hải");
  setText("report-dob", formatDate(candidate.dateOfBirth || candidate.dob || "2007-05-15"));
  setText("report-gender", female ? "Nữ - Female" : "Nam - Male");
  setText("report-id-number", candidate.idNumber || candidate.cccd || "001207012345");
  setText("report-test-date", formatDate(data.submittedAt || Date.now()));
  setText("report-candidate-id", candidate.candidateId || candidate.phone || "TMA507905");
  setText("report-score", formatScore(data.score));
  setText("report-max-score", "0 - " + formatScore(data.maxScore || 100));
  var rawCertExamTitle = (data.exam && data.exam.title) || data.examTitle || "";
  var cleanCertExamTitle = String(rawCertExamTitle).replace(/\s*-\s*Tư duy\s+(?:Toán học|Đọc hiểu|Khoa học).*$/i, "").trim();
  if (!cleanCertExamTitle || /^Đề ngẫu nhiên số 01$/i.test(cleanCertExamTitle)) {
    cleanCertExamTitle = "Thi thử Đánh giá tư duy";
  }
  setText("report-exam-title", cleanCertExamTitle);
  setText("report-number", reportNumber);
  setText("report-issue-date", issued.vi);
  setText("report-issue-date-en", issued.en);
  setText("report-rank", "#" + (Number(data.rank) || 1));
  setText("report-participants", (Number(data.participantCount) || 1) + " thí sinh");
  byId("report-avatar").src = female
    ? "https://assets.tmastudy.io.vn/assets/nu.png"
    : "https://assets.tmastudy.io.vn/assets/nam.png";
  byId("report-avatar").alt = female ? "Ảnh đại diện thí sinh nữ" : "Ảnh đại diện thí sinh nam";
  function renderSummaryCard(data) {
    var rawExamTitle = (data.exam && data.exam.title) || data.examTitle || sessionStorage.getItem("currentExamTitle") || "Thi thử Đánh giá tư duy";
    var examTitle = String(rawExamTitle).replace(/\s*-\s*Tư duy\s+(?:Toán học|Đọc hiểu|Khoa học).*$/i, "").trim();
    if (!examTitle || /^Đề ngẫu nhiên số 01$/i.test(examTitle)) {
      examTitle = "Thi thử Đánh giá tư duy";
    }
    var examCode = (data.exam && data.exam.examCode) || sessionStorage.getItem("currentExamCode") || "TSA001";
    var subDate = new Date(data.submittedAt || Date.now());
    if (Number.isNaN(subDate.getTime())) subDate = new Date();

    var timeStr = [
      String(subDate.getHours()).padStart(2, "0"),
      String(subDate.getMinutes()).padStart(2, "0"),
      String(subDate.getSeconds()).padStart(2, "0")
    ].join(":");
    var dateStr = [
      subDate.getDate(),
      subDate.getMonth() + 1,
      subDate.getFullYear()
    ].join("/");

    var candObj = data.candidate || {};
    var candName = candObj.name || data.candidateName || "Thí sinh";
    var candId = candObj.candidateId || candObj.phone || "TMA507905";
    var durMins = data.elapsedMinutes != null ? Number(data.elapsedMinutes) : (data.durationMinutes != null ? Number(data.durationMinutes) : 150);
    var durText = (Number.isFinite(durMins) && durMins >= 0 ? durMins : 150) + " phút";

    setText("summary-exam-title", examTitle);
    setText("summary-candidate-name", candName);
    setText("summary-candidate-id", candId);
    setText("summary-duration", durText);
    setText("summary-time", timeStr);
    setText("summary-date", dateStr);

    var sections = data.sections && typeof data.sections === "object" ? data.sections : {};
    var sectionKeys = Object.keys(sections).filter(function (k) {
      return sections[k] && typeof sections[k] === "object";
    });
    if (!sectionKeys.length) {
      sectionKeys = ["math", "reading", "science"];
    }

    var sumCorrect = 0;
    var sumTotal = 0;
    sectionKeys.forEach(function (k) {
      var s = sections[k] || {};
      sumCorrect += Number(s.correctCount) || 0;
      sumTotal += Number(s.totalQuestions) || (k === "reading" ? 20 : 40);
    });

    var totalCorrect = data.correctCount != null ? Number(data.correctCount) : sumCorrect;
    var totalQuestions = data.totalQuestions != null && Number(data.totalQuestions) > 0 ? Number(data.totalQuestions) : (sumTotal || 100);
    setText("summary-correct-total", totalCorrect + "/" + totalQuestions);

    var circleEl = byId("summary-circle");
    if (circleEl) {
      var circumference = 2 * Math.PI * 112;
      var pct = totalQuestions > 0 ? Math.max(0, Math.min(1, totalCorrect / totalQuestions)) : 0;
      circleEl.style.strokeDasharray = circumference.toFixed(2);
      setTimeout(function () {
        circleEl.style.strokeDashoffset = (circumference * (1 - pct)).toFixed(2);
      }, 60);
    }

    var listEl = byId("summary-subjects");
    if (listEl) {
      listEl.innerHTML = "";
      var displayNames = {
        math: "Tư duy Toán học",
        reading: "Tư duy Đọc hiểu",
        science: "Tư duy Khoa học"
      };
      var fileMap = {
        math: "exam-math.html",
        reading: "exam-reading.html",
        science: "exam-science.html"
      };

      var isMockPortal = false;
      try {
        isMockPortal = Boolean(sessionStorage.getItem("tmaMockExamSession"));
      } catch (e) {}

      sectionKeys.forEach(function (key) {
        var sec = sections[key] || {};
        var corr = Number(sec.correctCount) || 0;
        var tot = Number(sec.totalQuestions) || (key === "reading" ? 20 : 40);
        var pctWidth = tot > 0 ? Math.max(0, Math.min(100, Math.round((corr / tot) * 100))) : 0;

        var row = document.createElement("div");
        row.className = "summary-subject-row";

        var infoDiv = document.createElement("div");
        infoDiv.className = "summary-subject-info";

        var headDiv = document.createElement("div");
        headDiv.className = "summary-subject-head";

        var nameSpan = document.createElement("span");
        nameSpan.className = "summary-subject-name";
        nameSpan.textContent = displayNames[key] || ("Phần " + key);

        var scoreStrong = document.createElement("strong");
        scoreStrong.className = "summary-subject-score";
        scoreStrong.textContent = corr + "/" + tot;

        headDiv.appendChild(nameSpan);
        headDiv.appendChild(scoreStrong);

        var trackDiv = document.createElement("div");
        trackDiv.className = "summary-bar-track";

        var fillDiv = document.createElement("div");
        fillDiv.className = "summary-bar-fill";
        trackDiv.appendChild(fillDiv);

        setTimeout(function () {
          fillDiv.style.width = pctWidth + "%";
        }, 80);

        infoDiv.appendChild(headDiv);
        infoDiv.appendChild(trackDiv);

        var detailBtn = document.createElement("button");
        detailBtn.type = "button";
        detailBtn.className = "summary-detail-btn";
        detailBtn.textContent = "CHI TIẾT";
        detailBtn.addEventListener("click", function () {
          var targetFile = fileMap[key] || "exam-math.html";
          window.location.href = targetFile + "?exam=" + encodeURIComponent(examCode) + "&view_solution=true" + (isMockPortal ? "&from_portal=true" : "");
        });

        row.appendChild(infoDiv);
        row.appendChild(detailBtn);
        listEl.appendChild(row);
      });
    }
  }

  document.body.classList.add("is-summary-view");
  renderSummaryCard(data);

  var backLink = byId("report-back-home");
  var summaryHomeBtn = byId("summary-home-btn");
  try {
    if (sessionStorage.getItem("tmaMockExamSession")) {
      if (backLink) backLink.href = "exam.html";
      if (summaryHomeBtn) summaryHomeBtn.href = "exam.html";
    }
  } catch (e) {}

  var toggleBtn = byId("toggle-certificate-btn");
  var summaryCertBtn = byId("summary-cert-btn");
  var printBtn = byId("print-certificate-btn");
  var summaryView = byId("summary-view");
  var reportViewer = byId("report-viewer");

  function openCertificateView() {
    if (!summaryView || !reportViewer) return;
    summaryView.hidden = true;
    reportViewer.hidden = false;
    document.body.classList.remove("is-summary-view");
    if (toggleBtn) toggleBtn.textContent = "Quay lại kết quả tổng hợp";
    if (printBtn) printBtn.hidden = false;
  }

  function openSummaryView() {
    if (!summaryView || !reportViewer) return;
    reportViewer.hidden = true;
    summaryView.hidden = false;
    document.body.classList.add("is-summary-view");
    if (toggleBtn) toggleBtn.textContent = "Xem phiếu chứng nhận A4";
    if (printBtn) printBtn.hidden = true;
  }

  if (summaryCertBtn) {
    summaryCertBtn.addEventListener("click", openCertificateView);
  }

  if (toggleBtn && summaryView && reportViewer) {
    toggleBtn.addEventListener("click", function () {
      if (!summaryView.hidden) openCertificateView();
      else openSummaryView();
    });
  }

  renderSections(data);
  renderQr(reportNumber, data);
})();
