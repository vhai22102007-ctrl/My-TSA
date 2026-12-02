/**
 * Common question renderers for the static TSA exam system.
 * Supports:
 * single_choice, single_choice_2, multiple_choice, true_false, fill_blank, numeric_answer, drag_drop.
 */
(function (global) {
  "use strict";

  // Global auto-fallback for broken relative images (redirect to CDN)
  window.addEventListener('error', function(e) {
    if (e.target && e.target.tagName === 'IMG') {
      var img = e.target;
      if (img.dataset.failedOnce) return;
      img.dataset.failedOnce = 'true';
      var src = img.getAttribute('src') || '';
      if (src && src.indexOf('http://') !== 0 && src.indexOf('https://') !== 0 && src.indexOf('data:') !== 0) {
        if (src.indexOf('assets/') === 0) {
          img.src = 'https://assets.tmastudy.io.vn/' + src;
        } else {
          img.src = 'https://assets.tmastudy.io.vn/assets/' + src;
        }
      }
    }
  }, true);

  function preprocessMathContent(text) {
    if (!text) return "";
    var str = String(text);

    // Parse short image tag: [IMG: filename] or [IMG: filename | width]
    str = str.replace(/\[IMG:\s*([^\]\|]+)(?:\|\s*([^\]]+))?\]/gi, function(match, file, width) {
      file = file.trim();
      width = (width || "48%").trim();
      
      // If no file extension, default to .png
      var filename = file;
      if (!filename.includes(".") && !filename.startsWith("data:")) {
        filename += ".png";
      }

      var src = filename;
      if (!src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:") && !src.startsWith("assets/")) {
        var folder = (function() {
          var code = new URLSearchParams(window.location.search).get("exam") || 
                     window.currentExamCode || 
                     window.examCode || 
                     "TSA_PRACTICE_FULL_01";
          return String(code).trim().toUpperCase().replace(/_TEACHER_DRAFT/g, "");
        })();
        src = "assets/" + folder + "/" + filename;
      }

      if (window.location.protocol !== "file:" && !src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:")) {
        if (src.startsWith("assets/")) {
          src = "https://assets.tmastudy.io.vn/" + src;
        } else {
          src = "https://assets.tmastudy.io.vn/assets/" + src;
        }
      }

      return '<img class="tsa-auto-img" loading="eager" fetchpriority="high" decoding="async" style="width: ' + width + '; max-width: 100%; height: auto; display: block; margin: 15px auto;" src="' + src + '">';
    });

    // Strip Markdown bold **text** or ++text++ -> <strong>text</strong>
    str = str.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    str = str.replace(/\+\+(.*?)\+\+/g, '<strong>$1</strong>');

    // Unify pure numeric cells in HTML data tables to MathJax style (matching inline numbers like $1,5$)
    str = str.replace(/<td>\s*(-?\d+(?:[.,]\d+)?)\s*<\/td>/gi, function (_m, num) {
      return "<td>$" + num + "$</td>";
    });

    // Clean up double escaped backslashes
    str = str.replace(/\\\\/g, '\\');
    
    // Auto-prepend \displaystyle and auto-append \limits to operators for spacious display
    str = str.replace(/\$\$/g, '___DOUBLE_DOLLAR___');
    str = str.replace(/\\\(/g, '\\(\\displaystyle ')
             .replace(/\$([^$]+)\$/g, '$\\displaystyle $1$')
             .replace(/\\frac(?![a-zA-Z])/g, '\\dfrac')
             .replace(/\\int(?!\\limits)(?![a-zA-Z])/g, '\\int\\limits')
             .replace(/\\sum(?!\\limits)(?![a-zA-Z])/g, '\\sum\\limits')
             .replace(/\\prod(?!\\limits)(?![a-zA-Z])/g, '\\prod\\limits')
             .replace(/\\lim(?!\\limits)(?![a-zA-Z])/g, '\\lim\\limits');
    str = str.replace(/___DOUBLE_DOLLAR___/g, '$$$$');

    // Replace asterisks * or bullets • used in text with a clean bullet on a new line
    str = str.replace(/([^\n])\s*[\*•]\s+/g, '$1<br>&bull; ');
    str = str.replace(/(^|\n)\s*[\*•]\s+/g, '$1&bull; ');

    // Force clean line break before numbered steps like " 2. ", " 3. ", " 4. "
    str = str.replace(/([^0-9,\n])\s*([1-9]\.\s+)(?=[A-ZÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ])/g, '$1<br><br><strong>$2</strong>');

    return str;
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character];
    });
  }

  function sanitizeContentHTML(html) {
    var source = String(html == null ? "" : html);
    if (typeof DOMPurify !== "undefined" && DOMPurify.sanitize) {
      return DOMPurify.sanitize(source, {
        USE_PROFILES: { html: true, svg: true, mathMl: true },
        FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "form", "input", "button", "textarea", "select", "option", "link", "meta", "base"],
        FORBID_ATTR: ["srcdoc", "formaction"],
        ADD_ATTR: ["style", "stroke-dasharray", "marker-end", "orient", "refX", "refY", "markerWidth", "markerHeight"]
      });
    }
    // If the sanitizer cannot load, display text rather than trusting raw HTML.
    return escapeHTML(source);
  }

  function sanitizeHTML(html) {
    return sanitizeContentHTML(preprocessMathContent(html));
  }

  function typesetMath(elements) {
    var mathJax = global.MathJax;
    var targets = ensureArray(elements).filter(Boolean);
    if (!mathJax || !targets.length) return;

    if (typeof mathJax.typesetPromise === "function") {
      mathJax.typesetPromise(targets).catch(function () {});
      return;
    }

    if (mathJax.startup && mathJax.startup.promise) {
      mathJax.startup.promise.then(function () {
        if (typeof mathJax.typesetPromise === "function") {
          return mathJax.typesetPromise(targets);
        }
        return null;
      }).catch(function () {});
    }
  }

  function ensureArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function getType(question) {
    return (question && (question.question_type || question.type)) || "single_choice";
  }

  function getQuestionId(question) {
    return String((question && (question.question_no || question.id)) || Math.random().toString(36).slice(2));
  }

  function clear(node) {
    if (node) node.innerHTML = "";
  }

  function openImageZoomModal(url) {
    var existing = document.getElementById("global-image-zoom-modal");
    if (existing) existing.remove();

    var modal = document.createElement("div");
    modal.id = "global-image-zoom-modal";
    modal.style.cssText = "position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.75); display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 99999; backdrop-filter: blur(4px); user-select: none;";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    closeBtn.style.cssText = "position: absolute; top: 20px; right: 20px; background: transparent; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; transition: transform 0.2s;";
    closeBtn.onclick = function() {
      modal.remove();
    };

    var imgWrapper = document.createElement("div");
    imgWrapper.style.cssText = "max-width: 90%; max-height: 80%; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; border-radius: 8px;";

    var largeImg = document.createElement("img");
    largeImg.src = url;
    largeImg.style.cssText = "max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 8px; transition: transform 0.25s ease; background: #ffffff; padding: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); cursor: zoom-in;";
    imgWrapper.appendChild(largeImg);

    var toolbar = document.createElement("div");
    toolbar.style.cssText = "position: absolute; bottom: 30px; display: flex; align-items: center; gap: 16px; background: rgba(255, 255, 255, 0.95); padding: 8px 20px; border-radius: 30px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 100000;";

    var currentZoom = 1.0;
    var currentRotation = 0;
    var isDragging = false;
    var startX = 0, startY = 0;
    var translateX = 0, translateY = 0;

    function updateTransform(useTransition) {
      if (useTransition) {
        largeImg.style.transition = "transform 0.25s ease";
      } else {
        largeImg.style.transition = "none";
      }
      largeImg.style.transform = "translate(" + translateX + "px, " + translateY + "px) scale(" + currentZoom + ") rotate(" + currentRotation + "deg)";
    }

    // Drag-to-pan events
    largeImg.addEventListener("mousedown", function(e) {
      if (currentZoom <= 1.0) return;
      e.preventDefault();
      isDragging = true;
      startX = e.clientX - translateX;
      startY = e.clientY - translateY;
      largeImg.style.cursor = "grabbing";
    });

    window.addEventListener("mousemove", function(e) {
      if (!isDragging) return;
      translateX = e.clientX - startX;
      translateY = e.clientY - startY;
      updateTransform(false); // No transition during drag for fluid responsiveness
    });

    window.addEventListener("mouseup", function() {
      if (isDragging) {
        isDragging = false;
        largeImg.style.cursor = "grab";
      }
    });

    // Support touch devices for dragging
    largeImg.addEventListener("touchstart", function(e) {
      if (currentZoom <= 1.0) return;
      var touch = e.touches[0];
      isDragging = true;
      startX = touch.clientX - translateX;
      startY = touch.clientY - translateY;
    });

    window.addEventListener("touchmove", function(e) {
      if (!isDragging) return;
      var touch = e.touches[0];
      translateX = touch.clientX - startX;
      translateY = touch.clientY - startY;
      updateTransform(false);
    });

    window.addEventListener("touchend", function() {
      isDragging = false;
    });

    function createToolBtn(iconSvg, title, onClick) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = iconSvg;
      btn.title = title;
      btn.style.cssText = "background: transparent; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; color: #334155; border-radius: 50%; transition: all 0.2s; padding: 0;";
      btn.addEventListener("mouseenter", function() {
        btn.style.background = "#e2e8f0";
        btn.style.color = "#000";
      });
      btn.addEventListener("mouseleave", function() {
        btn.style.background = "transparent";
        btn.style.color = "#334155";
      });
      btn.onclick = onClick;
      return btn;
    }

    var btnZoomIn = createToolBtn(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-zoom-in"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
      "Phóng to",
      function(e) {
        e.stopPropagation();
        currentZoom = Math.min(3.0, currentZoom + 0.25);
        if (currentZoom > 1.0) {
          largeImg.style.cursor = "grab";
        }
        updateTransform(true);
      }
    );

    var btnZoomOut = createToolBtn(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-zoom-out"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
      "Thu nhỏ",
      function(e) {
        e.stopPropagation();
        currentZoom = Math.max(0.5, currentZoom - 0.25);
        if (currentZoom <= 1.0) {
          translateX = 0;
          translateY = 0;
          largeImg.style.cursor = "zoom-in";
        } else {
          largeImg.style.cursor = "grab";
        }
        updateTransform(true);
      }
    );

    var btnRotateLeft = createToolBtn(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-rotate-ccw"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
      "Xoay trái",
      function(e) {
        e.stopPropagation();
        currentRotation -= 90;
        updateTransform(true);
      }
    );

    var btnRotateRight = createToolBtn(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-rotate-cw"><path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>',
      "Xoay phải",
      function(e) {
        e.stopPropagation();
        currentRotation += 90;
        updateTransform(true);
      }
    );

    modal.onclick = function() {
      modal.remove();
    };

    imgWrapper.onclick = function(e) {
      e.stopPropagation();
    };

    toolbar.onclick = function(e) {
      e.stopPropagation();
    };

    toolbar.appendChild(btnRotateLeft);
    toolbar.appendChild(btnRotateRight);
    toolbar.appendChild(btnZoomOut);
    toolbar.appendChild(btnZoomIn);

    modal.appendChild(closeBtn);
    modal.appendChild(imgWrapper);
    modal.appendChild(toolbar);

    document.body.appendChild(modal);
  }

  function applyZoomToAllImages() {
    var selectors = [
      "#question-body img", 
      "#passage-pane img", 
      ".stimulus-card img",
      ".question-text-content img"
    ];
    selectors.forEach(function(sel) {
      var root = document;
      root.querySelectorAll(sel).forEach(function(img) {
        if (img.classList.contains("zoomed-enabled") || img.classList.contains("choice-image") || img.classList.contains("tma-matching-num")) {
          return;
        }
        
        img.classList.add("zoomed-enabled");
        img.style.cursor = "zoom-in";
        
        img.onclick = function() {
          openImageZoomModal(img.src);
        };
        
        var parent = img.parentNode;
        if (parent && !parent.classList.contains("zoom-img-wrapper")) {
          var outer = document.createElement("div");
          outer.className = "zoom-img-outer";
          outer.style.cssText = "display: block; text-align: center; margin: 15px auto; width: 100%;";

          var wrapper = document.createElement("div");
          wrapper.className = "zoom-img-wrapper";
          
          var imgWidth = img.style.width || (img.getAttribute("width") ? img.getAttribute("width") + "px" : "auto");
          wrapper.style.cssText = "position: relative; display: inline-block; max-width: 100%; width: " + imgWidth + "; text-align: center;";
          
          img.style.width = "100%";
          img.style.margin = "0";
          img.style.display = "block";
          
          parent.insertBefore(outer, img);
          outer.appendChild(wrapper);
          wrapper.appendChild(img);
          
          var zoomBtn = document.createElement("button");
          zoomBtn.type = "button";
          zoomBtn.className = "image-zoom-btn";
          zoomBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-zoom-in"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';
          zoomBtn.style.cssText = "position: absolute; bottom: 8px; right: 8px; width: 28px; height: 28px; background: rgba(255,255,255,0.9); border: 1px solid #cbd5e1; border-radius: 6px; display: flex; align-items: center; justify-content: center; color: #334155; cursor: pointer; transition: all 0.2s ease; z-index: 10; box-shadow: 0 1px 3px rgba(0,0,0,0.1); padding: 0;";
          
          zoomBtn.addEventListener("mouseenter", function() {
            zoomBtn.style.background = "#ffffff";
            zoomBtn.style.color = "#000000";
            zoomBtn.style.transform = "scale(1.05)";
          });
          zoomBtn.addEventListener("mouseleave", function() {
            zoomBtn.style.background = "rgba(255,255,255,0.9)";
            zoomBtn.style.color = "#334155";
            zoomBtn.style.transform = "scale(1.0)";
          });
          
          zoomBtn.onclick = function(e) {
            e.stopPropagation();
            e.preventDefault();
            openImageZoomModal(img.src);
          };
          
          wrapper.appendChild(zoomBtn);
        }
      });
    });
  }

  function createImage(url, altText, widthPercent) {
    var holder = document.createElement("div");
    holder.className = "question-image-wrap";
    holder.style.textAlign = "center"; // Center align by default

    var finalUrl = url || "";
    if (finalUrl && window.location.protocol !== "file:" && !finalUrl.startsWith("http://") && !finalUrl.startsWith("https://") && !finalUrl.startsWith("data:")) {
      if (finalUrl.startsWith("assets/")) {
        finalUrl = "https://assets.tmastudy.io.vn/" + finalUrl;
      } else {
        finalUrl = "https://assets.tmastudy.io.vn/assets/" + finalUrl;
      }
    }

    var img = document.createElement("img");
    img.src = finalUrl;
    img.alt = altText || "Ảnh câu hỏi";
    img.loading = "eager";
    img.fetchPriority = "high";
    img.decoding = "async";
    img.draggable = false;

    if (widthPercent) {
      img.style.width = widthPercent + "%";
      img.style.maxWidth = "100%";
      img.style.height = "auto";
    } else {
      img.style.maxWidth = "100%";
      img.style.height = "auto";
    }

    img.addEventListener("error", function () {
      img.remove();
      var error = document.createElement("div");
      error.className = "image-error";
      error.textContent = "Không tìm thấy ảnh";
      holder.appendChild(error);
    }, { once: true });

    holder.appendChild(img);
    return holder;
  }

  function extractMultipleChoiceInstruction(question, rawText) {
    var type = (question && (question.question_type || question.type)) || "";
    var instruction = "";
    
    var regex = /(?:\(?(?:Chọn\s+(?:nhiều|hai|ba|bốn|các|hai|ba|bốn|HAI|BA|BỐN|\d+)\s+đáp\s+án(?:\s+đúng)?)\)?\.?)\s*$/i;
    var match = rawText.match(regex);
    if (match) {
      instruction = match[0].trim();
      rawText = rawText.replace(regex, "").trim();
    } else if (type === "multiple_choice") {
      instruction = "Chọn nhiều đáp án.";
    }
    
    return {
      cleanText: rawText,
      instruction: instruction
    };
  }

  function renderQuestionText(question, bodyEl) {
    if (!bodyEl) return;
    clear(bodyEl);

    var lead = document.createElement("div");
    lead.className = "question-lead";
    
    var rawText = (question && (question.question || question.prompt)) || "";
    
    var res = extractMultipleChoiceInstruction(question, rawText);
    rawText = res.cleanText;
    
    var qType = (question && (question.question_type || question.type)) || "";
    if (qType === "fill_blank") {
      var hasInstruction = false;
      var cleanLower = rawText.trim().toLowerCase();
      var instructionKeywords = [
        "điền từ", "điền số", "điền đáp án", "điền cụm từ", "kéo thả", "chọn từ", "chọn đáp án", "chọn cụm từ", "điền vào chỗ trống"
      ];
      for (var k = 0; k < instructionKeywords.length; k++) {
        if (cleanLower.indexOf(instructionKeywords[k]) === 0 || cleanLower.includes("<strong>" + instructionKeywords[k])) {
          hasInstruction = true;
          break;
        }
      }
      if (!hasInstruction) {
        rawText = '<div class="default-instruction" style="margin-bottom: 8px; font-family: inherit; font-weight: 700; color: #1e293b;">Điền từ/cụm từ thích hợp vào chỗ trống:</div>' + rawText;
      }
    }

    // Auto bold instruction headers/titles
    var phrasesToBold = [
      "Điền từ/cụm từ thích hợp vào chỗ trống:",
      "Điền từ/ cụm từ thích hợp vào chỗ trống:",
      "Điền từ hoặc cụm từ thích hợp vào chỗ trống:",
      "Điền từ/cụm từ thích hợp vào ô trống:",
      "Điền từ/ cụm từ thích hợp vào ô trống:",
      "Điền từ hoặc cụm từ thích hợp vào ô trống:",
      "Điền từ/cụm từ thích hợp vào các ô trống:",
      "Điền từ/cụm từ thích hợp vào các chỗ trống:",
      "Kéo thả từ/ cụm từ phù hợp vào chỗ trống:",
      "Kéo thả từ/cụm từ phù hợp vào chỗ trống:",
      "Điền số nguyên thích hợp vào chỗ trống:",
      "Điền số thích hợp vào chỗ trống:",
      "Xét tính đúng/sai của các mệnh đề sau:",
      "Xét tính đúng sai của các mệnh đề sau:",
      "Xác định tính đúng sai của các nhận định dưới đây dựa vào văn bản.",
      "Chọn cụm từ phù hợp vào các chỗ trống để hoàn thiện câu tóm tắt.",
      "Xét tính đúng sai của các phát biểu sau về thuyết tiến hóa của Darwin.",
      "Chọn cụm từ phù hợp vào các chỗ trống để hoàn thiện nhận định khoa học."
    ];

    phrasesToBold.forEach(function (phrase) {
      var regex = new RegExp("(" + phrase + ")", "gi");
      rawText = rawText.replace(regex, "<strong>$1</strong>");
    });

    lead.innerHTML = sanitizeHTML(rawText);
    bodyEl.appendChild(lead);

    if (res.instruction) {
      var instDiv = document.createElement("div");
      instDiv.className = "question-instruction";
      instDiv.style.cssText = "font-size: 14.5px; font-weight: 400; color: #475569; margin-top: 6px; margin-bottom: 6px; padding-left: 0;";
      instDiv.innerHTML = sanitizeHTML(res.instruction);
      bodyEl.appendChild(instDiv);
    }

    if (question && question.image_url && !hasInlineImageUrl(rawText, question.image_url)) {
      bodyEl.appendChild(createImage(question.image_url, "Ảnh câu hỏi " + (question.question_no || ""), question.image_width));
    }
  }

  function hasInlineImageUrl(rawText, imageUrl) {
    if (!rawText || !imageUrl) return false;
    var target = String(imageUrl).trim();
    if (!target) return false;
    if (rawText.indexOf(target) !== -1) return true;
    var tail = target.split("/").pop().split("?")[0];
    return !!(tail && rawText.indexOf(tail) !== -1 && (/\[IMG:/i.test(rawText) || /<img/i.test(rawText)));
  }

  function isSolutionHighlighted(options) {
    return !!(options && (options.showSolution === true || options.showAnswers === true || options.isTeacherPreview === true));
  }

  function parseCorrectAnswerValue(question) {
    var corr = question ? question.correct_answer : undefined;
    if (typeof corr === "string") {
      var trimmed = corr.trim();
      if ((trimmed.startsWith("{") && trimmed.endsWith("}")) ||
          (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
          (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
        try { return JSON.parse(trimmed); } catch (e) {}
      }
    }
    return corr;
  }

  function normalizeAnswerKeySet(rawCorr) {
    var list = Array.isArray(rawCorr)
      ? rawCorr
      : String(rawCorr == null ? "" : rawCorr).split(/[\s,|;]+/);
    var set = new Set();
    list.forEach(function (item) {
      var k = String(item == null ? "" : item).trim().toUpperCase();
      if (k) set.add(k);
    });
    return set;
  }

  function parseKeyedAnswerMap(rawCorr) {
    if (!rawCorr) return {};
    if (typeof rawCorr === "object" && !Array.isArray(rawCorr)) return rawCorr;
    var out = {};
    var str = String(rawCorr).trim();
    if (!str) return out;
    if (str.indexOf("=") !== -1) {
      str.split("|").forEach(function (pair) {
        var idx = pair.indexOf("=");
        if (idx !== -1) {
          var k = pair.slice(0, idx).trim();
          var v = pair.slice(idx + 1).trim();
          if (k) out[k] = v;
        }
      });
    } else {
      out.o1 = str;
      out.blank = str;
    }
    return out;
  }

  function parseStatementExpectedBool(val) {
    if (val === true || val === 1) return true;
    if (val === false || val === 0) return false;
    if (typeof val === "string") {
      var low = val.trim().toLowerCase();
      if (low === "true" || low === "t" || low === "đ" || low === "d" || low === "đúng" || low === "1") return true;
      if (low === "false" || low === "f" || low === "s" || low === "sai" || low === "0") return false;
    }
    return null;
  }

  function applyChoiceLayoutClasses(wrap, question, optsCount) {
    var layout = (question && question.options_layout) || "vertical";
    if (layout === "horizontal") {
      wrap.classList.add("is-layout-horizontal");
      wrap.style.setProperty("--tma-choice-cols", String(Math.max(1, optsCount || 4)));
    } else if (layout === "grid_2") {
      wrap.classList.add("is-layout-grid-2");
    } else {
      wrap.classList.add("is-layout-vertical");
    }
  }

  function notify(onAnswerChange, value) {
    if (typeof onAnswerChange === "function") onAnswerChange(value);
  }

  function renderSingleChoice(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var wrap = document.createElement("div");
    wrap.className = "choices-container is-single-choice";
    if (question.question_type === "single_choice_2") {
      wrap.classList.add("is-single-choice-2");
    }

    var optsList = ensureArray(question.options);
    var isImageOptions = question.options_are_images === true;
    if (isImageOptions) {
      wrap.classList.add("has-image-options");
      wrap.style.cssText = "display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; width: 100%; margin-top: 10px;";
    } else {
      applyChoiceLayoutClasses(wrap, question, optsList.length);
    }

    var showSol = isSolutionHighlighted(options);
    var correctKey = showSol ? String(parseCorrectAnswerValue(question) || "").trim().toUpperCase() : "";
    var savedKey = savedAnswer == null ? "" : String(savedAnswer).trim().toUpperCase();

    optsList.forEach(function (opt) {
      var key = opt.key || "";
      var keyUpper = String(key).trim().toUpperCase();
      var label = document.createElement("label");
      label.className = "choice-item";
      if (isImageOptions) {
        label.style.cssText = "display: flex; align-items: center; padding: 10px 14px; border: 1px solid var(--border); border-radius: 8px; cursor: pointer; transition: all 0.2s;";
      }
      if (savedKey && savedKey === keyUpper) label.classList.add("is-selected");
      if (showSol && correctKey) {
        if (keyUpper === correctKey) {
          label.classList.add("is-solution-correct");
        } else if (savedKey && savedKey === keyUpper) {
          label.classList.add("is-solution-wrong");
        }
      }

      var input = document.createElement("input");
      input.type = "radio";
      input.name = "single_" + getQuestionId(question);
      input.value = key;
      input.checked = savedKey !== "" && savedKey === keyUpper;
      input.className = "choice-input";

      var text = document.createElement("span");
      text.className = "choice-text";
      
      if (isImageOptions) {
        var img = document.createElement("img");
        img.src = opt.text || "";
        img.className = "choice-image";
        img.style.cssText = "max-height: 120px; width: auto; max-width: 100%; object-fit: contain; display: block; border-radius: 4px; transition: transform 0.15s ease;";
        img.addEventListener("mouseenter", function() { img.style.transform = "scale(1.05)"; });
        img.addEventListener("mouseleave", function() { img.style.transform = "scale(1.0)"; });
        text.appendChild(img);
      } else {
        text.innerHTML = sanitizeHTML(opt.text || "");
      }

      input.addEventListener("change", function () {
        wrap.querySelectorAll(".choice-item").forEach(function (item) { item.classList.remove("is-selected"); });
        label.classList.add("is-selected");
        notify(onAnswerChange, key);
      });

      label.append(input, text);
      wrap.appendChild(label);
    });

    container.appendChild(wrap);
  }

  function renderMultipleChoice(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var current = new Set(Array.isArray(savedAnswer) ? savedAnswer.map(function (v) { return String(v).trim().toUpperCase(); }) : []);
    var wrap = document.createElement("div");
    wrap.className = "choices-container is-multiple-choice";

    var optsList = ensureArray(question.options);
    var isImageOptions = question.options_are_images === true;
    if (isImageOptions) {
      wrap.classList.add("has-image-options");
      wrap.style.cssText = "display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; width: 100%; margin-top: 10px;";
    } else {
      applyChoiceLayoutClasses(wrap, question, optsList.length);
    }

    var showSol = isSolutionHighlighted(options);
    var correctSet = showSol ? normalizeAnswerKeySet(parseCorrectAnswerValue(question)) : new Set();

    optsList.forEach(function (opt) {
      var key = opt.key || "";
      var keyUpper = String(key).trim().toUpperCase();
      var label = document.createElement("label");
      label.className = "choice-item";
      if (isImageOptions) {
        label.style.cssText = "display: flex; align-items: center; padding: 10px 14px; border: 1px solid var(--border); border-radius: 8px; cursor: pointer; transition: all 0.2s;";
      }
      if (current.has(keyUpper)) label.classList.add("is-selected");
      if (showSol && correctSet.size > 0) {
        if (correctSet.has(keyUpper)) {
          label.classList.add("is-solution-correct");
        } else if (current.has(keyUpper)) {
          label.classList.add("is-solution-wrong");
        }
      }

      var input = document.createElement("input");
      input.type = "checkbox";
      input.name = "multiple_" + getQuestionId(question) + "_" + key;
      input.value = key;
      input.checked = current.has(keyUpper);
      input.className = "choice-input";

      var text = document.createElement("span");
      text.className = "choice-text";
      
      if (isImageOptions) {
        var img = document.createElement("img");
        img.src = opt.text || "";
        img.className = "choice-image";
        img.style.cssText = "max-height: 120px; width: auto; max-width: 100%; object-fit: contain; display: block; border-radius: 4px; transition: transform 0.15s ease;";
        img.addEventListener("mouseenter", function() { img.style.transform = "scale(1.05)"; });
        img.addEventListener("mouseleave", function() { img.style.transform = "scale(1.0)"; });
        text.appendChild(img);
      } else {
        text.innerHTML = sanitizeHTML(opt.text || "");
      }

      input.addEventListener("change", function () {
        if (input.checked) {
          current.add(keyUpper);
          label.classList.add("is-selected");
        } else {
          current.delete(keyUpper);
          label.classList.remove("is-selected");
        }
        notify(onAnswerChange, Array.from(current));
      });

      label.append(input, text);
      wrap.appendChild(label);
    });

    container.appendChild(wrap);
  }

  function renderTrueFalse(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var current = savedAnswer && typeof savedAnswer === "object" && !Array.isArray(savedAnswer)
      ? Object.assign({}, savedAnswer)
      : {};

    var showSol = isSolutionHighlighted(options);
    var parsedCorr = showSol ? parseCorrectAnswerValue(question) : null;
    var corrObj = (parsedCorr && typeof parsedCorr === "object" && !Array.isArray(parsedCorr)) ? parsedCorr : null;

    var shell = document.createElement("div");
    shell.className = "true-false-answer-shell";

    // Header outside the statement box
    var headerOutside = document.createElement("div");
    headerOutside.className = "statement-header-outside";

    var dummyCell = document.createElement("div");
    
    var trueLabel = document.createElement("div");
    trueLabel.className = "statement-header-label";
    trueLabel.textContent = "Đúng";

    var falseLabel = document.createElement("div");
    falseLabel.className = "statement-header-label";
    falseLabel.textContent = "Sai";

    headerOutside.append(dummyCell, trueLabel, falseLabel);
    shell.appendChild(headerOutside);

    // Statement container wrapper
    var tableWrap = document.createElement("div");
    tableWrap.className = "statement-table";
    tableWrap.setAttribute("role", "table");

    ensureArray(question.statements).forEach(function (statement, index) {
      var id = statement.id || "";
      var row = document.createElement("div");
      row.className = "statement-row";
      row.setAttribute("role", "row");

      var textCell = document.createElement("div");
      textCell.className = "statement-cell-text";
      textCell.innerHTML = sanitizeHTML(statement.text || ""); // Removed A), B), C), D) prefix
      textCell.setAttribute("role", "cell");

      var trueCell = document.createElement("div");
      trueCell.className = "statement-cell-btn";
      trueCell.setAttribute("role", "cell");

      var trueBtn = document.createElement("button");
      trueBtn.type = "button";
      trueBtn.className = "statement-btn";
      trueBtn.setAttribute("aria-label", "Chọn Đúng cho mệnh đề " + (index + 1));
      trueBtn.setAttribute("aria-pressed", current[id] === true ? "true" : "false");
      if (current[id] === true) trueBtn.classList.add("is-active");

      var falseCell = document.createElement("div");
      falseCell.className = "statement-cell-btn";
      falseCell.setAttribute("role", "cell");

      var falseBtn = document.createElement("button");
      falseBtn.type = "button";
      falseBtn.className = "statement-btn";
      falseBtn.setAttribute("aria-label", "Chọn Sai cho mệnh đề " + (index + 1));
      falseBtn.setAttribute("aria-pressed", current[id] === false ? "true" : "false");
      if (current[id] === false) falseBtn.classList.add("is-active");

      if (showSol && corrObj) {
        var rawExpected = corrObj.hasOwnProperty(id)
          ? corrObj[id]
          : (corrObj.hasOwnProperty(String(id).toLowerCase()) ? corrObj[String(id).toLowerCase()] : corrObj[String(id).toUpperCase()]);
        var expectedBool = parseStatementExpectedBool(rawExpected);
        if (expectedBool === true) {
          trueBtn.classList.add("is-solution-correct");
          if (current[id] === false) falseBtn.classList.add("is-solution-wrong");
        } else if (expectedBool === false) {
          falseBtn.classList.add("is-solution-correct");
          if (current[id] === true) trueBtn.classList.add("is-solution-wrong");
        }
      }

      trueBtn.addEventListener("click", function () {
        if (current[id] === true) {
          delete current[id];
        } else {
          current[id] = true;
        }
        updateRowState();
        notify(onAnswerChange, Object.assign({}, current));
      });

      falseBtn.addEventListener("click", function () {
        if (current[id] === false) {
          delete current[id];
        } else {
          current[id] = false;
        }
        updateRowState();
        notify(onAnswerChange, Object.assign({}, current));
      });

      function updateRowState() {
        trueBtn.classList.remove("is-active");
        falseBtn.classList.remove("is-active");
        if (current[id] === true) {
          trueBtn.classList.add("is-active");
        } else if (current[id] === false) {
          falseBtn.classList.add("is-active");
        }
        trueBtn.setAttribute("aria-pressed", current[id] === true ? "true" : "false");
        falseBtn.setAttribute("aria-pressed", current[id] === false ? "true" : "false");
      }

      trueCell.appendChild(trueBtn);
      falseCell.appendChild(falseBtn);
      row.append(textCell, trueCell, falseCell);
      tableWrap.appendChild(row);
    });

    shell.appendChild(tableWrap);
    container.appendChild(shell);
  }

  function appendSolutionInlineBadge(parentEl, textVal) {
    if (!parentEl || !textVal) return;
    var badge = document.createElement("span");
    badge.className = "solution-inline-correct";
    badge.innerHTML = sanitizeHTML(String(textVal));
    parentEl.appendChild(badge);
  }

  function renderFillBlank(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var wrap = document.createElement("div");
    wrap.className = "short-answer";
    wrap.innerHTML = "<span>Điền đáp án:</span>";

    var input = document.createElement("input");
    input.type = "text";
    input.value = savedAnswer == null ? "" : savedAnswer;
    input.placeholder = ""; // Removed underscores to prevent double underline overlap
    input.addEventListener("input", function () { notify(onAnswerChange, input.value); });

    wrap.appendChild(input);

    if (isSolutionHighlighted(options)) {
      var corrVal = parseCorrectAnswerValue(question);
      var expectedText = (corrVal && typeof corrVal === "object")
        ? Object.keys(corrVal).map(function (k) { return corrVal[k]; }).filter(Boolean).join(" | ")
        : (corrVal == null ? "" : String(corrVal));
      if (expectedText.trim()) {
        var userTrim = String(input.value || "").trim().toLowerCase();
        var expTrim = expectedText.trim().toLowerCase();
        if (userTrim && userTrim === expTrim) {
          input.classList.add("is-solution-correct");
        } else {
          if (userTrim) input.classList.add("is-solution-wrong");
          else input.classList.add("is-solution-correct");
          if (!userTrim) input.value = expectedText;
          else appendSolutionInlineBadge(wrap, "Đáp án đúng: " + expectedText);
        }
      }
    }

    container.appendChild(wrap);
  }

  function renderNumericAnswer(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var wrap = document.createElement("div");
    wrap.className = "short-answer";
    wrap.innerHTML = "<span>Điền đáp án:</span>";

    var input = document.createElement("input");
    input.type = "text"; // Use text type to avoid input clearing on space key press
    input.value = savedAnswer == null ? "" : savedAnswer;
    input.placeholder = ""; // Removed underscores to prevent double underline overlap
    input.addEventListener("input", function () {
      notify(onAnswerChange, input.value);
    });

    wrap.appendChild(input);

    if (isSolutionHighlighted(options)) {
      var corrVal = parseCorrectAnswerValue(question);
      var expectedText = corrVal == null ? "" : String(corrVal).trim();
      if (expectedText) {
        var userStr = String(input.value || "").trim();
        var uNum = Number(userStr.replace(",", "."));
        var eNum = Number(expectedText.replace(",", "."));
        var tol = Number(question && question.tolerance) || 0;
        var isMatch = userStr !== "" && (userStr === expectedText || (!isNaN(uNum) && !isNaN(eNum) && Math.abs(uNum - eNum) <= tol));
        if (isMatch) {
          input.classList.add("is-solution-correct");
        } else if (userStr === "") {
          input.value = expectedText;
          input.classList.add("is-solution-correct");
        } else {
          input.classList.add("is-solution-wrong");
          appendSolutionInlineBadge(wrap, "Đáp án đúng: " + expectedText);
        }
      }
    }

    container.appendChild(wrap);
  }

  function resolveDragCorrectItemId(question, rawExpectedVal) {
    if (!rawExpectedVal) return "";
    var items = ensureArray(question && question.items);
    var found = items.find(function (it) {
      return it.id === rawExpectedVal ||
             it.text === rawExpectedVal ||
             (typeof rawExpectedVal === "string" && it.id.replace("item", "i") === rawExpectedVal.toLowerCase());
    });
    return found ? found.id : String(rawExpectedVal);
  }

  function renderDragDrop(question, savedAnswer, onAnswerChange, container, options) {
    if (!container) return;
    var current = savedAnswer && typeof savedAnswer === "object" && !Array.isArray(savedAnswer)
      ? Object.assign({}, savedAnswer)
      : {};
    var showSol = isSolutionHighlighted(options);
    var solCorrMap = showSol ? parseKeyedAnswerMap(parseCorrectAnswerValue(question)) : {};

    function openMatchingSelectionModal(blankId, rowNum) {
      var overlay = document.createElement("div");
      overlay.style.cssText = "position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(15, 23, 42, 0.6); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 99999; animation: tmaFadeIn 0.2s ease;";

      var modal = document.createElement("div");
      modal.style.cssText = "background: #fff; border-radius: 16px; width: 520px; max-width: 90%; padding: 24px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1); border: 1.5px solid #cbd5e1; box-sizing: border-box; position: relative; animation: tmaScaleUp 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);";

      var header = document.createElement("div");
      header.style.cssText = "display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 12px; border-bottom: 1.5px solid #f1f5f9;";

      var title = document.createElement("div");
      title.style.cssText = "display: flex; align-items: center; gap: 8px; font-weight: 750; font-size: 16px; color: #1e293b;";
      
      var titleText = document.createElement("span");
      titleText.textContent = "Chọn đáp án cho";
      title.appendChild(titleText);

      var titleCircle = document.createElement("span");
      titleCircle.style.cssText = "display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; background: #1769d8; color: #fff; border-radius: 50%; font-size: 12px; font-weight: 800; flex-shrink: 0; box-shadow: 0 1px 3px rgba(0,0,0,0.1);";
      titleCircle.textContent = rowNum;
      title.appendChild(titleCircle);

      header.appendChild(title);

      var closeBtn = document.createElement("button");
      closeBtn.innerHTML = "&times;";
      closeBtn.style.cssText = "background: none; border: none; font-size: 24px; color: #94a3b8; cursor: pointer; transition: color 0.15s ease; padding: 4px; line-height: 1; display: inline-flex; align-items: center; justify-content: center;";
      closeBtn.onclick = function() {
        document.body.removeChild(overlay);
      };
      header.appendChild(closeBtn);
      modal.appendChild(header);

      var grid = document.createElement("div");
      grid.style.cssText = "display: grid; grid-template-columns: 1fr 1fr; gap: 12px; max-height: 350px; overflow-y: auto; padding-right: 4px;";

      var usedItemIds = new Set();
      Object.keys(current).forEach(function (key) {
        if (current[key]) {
          usedItemIds.add(current[key]);
        }
      });

      ensureArray(question.items).forEach(function (item, idx) {
        var isUsedByAnother = usedItemIds.has(item.id) && current[blankId] !== item.id;
        if (isUsedByAnother) return;

        var optionBtn = document.createElement("button");
        var isCurrentSelection = current[blankId] === item.id;
        optionBtn.style.cssText = "display: flex; align-items: center; justify-content: flex-start; gap: 12px; padding: 12px 16px; border: 1.5px solid " + (isCurrentSelection ? "#1769d8" : "#e2e8f0") + "; border-radius: 8px; background: " + (isCurrentSelection ? "#eff6ff" : "#fff") + "; cursor: pointer; text-align: left; transition: all 0.15s ease; font-weight: 600; font-size: 14px; color: #334155; width: 100%; box-sizing: border-box;";
        
        optionBtn.addEventListener("mouseover", function() {
          optionBtn.style.borderColor = "#1769d8";
          optionBtn.style.background = "#eff6ff";
        });
        optionBtn.addEventListener("mouseout", function() {
          if (!isCurrentSelection) {
            optionBtn.style.borderColor = "#e2e8f0";
            optionBtn.style.background = "#fff";
          }
        });

        var letterCircle = document.createElement("span");
        var letterLabel = String.fromCharCode(65 + idx);
        letterCircle.style.cssText = "display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; background: #1769d8; color: #fff; border-radius: 50%; font-size: 12px; font-weight: 800; flex-shrink: 0;";
        letterCircle.textContent = letterLabel;
        optionBtn.appendChild(letterCircle);

        var textSpan = document.createElement("span");
        textSpan.style.cssText = "font-size: 13.5px; color: #334155; line-height: 1.4;";
        var displayText = item.text || "";
        if (typeof displayText === "string" && /^\d+\/\d+$/.test(displayText.trim())) {
          displayText = "\\(\\dfrac{" + displayText.split("/")[0].trim() + "}{" + displayText.split("/")[1].trim() + "}\\)";
        }
        textSpan.innerHTML = sanitizeHTML(displayText);
        optionBtn.appendChild(textSpan);

        optionBtn.onclick = function() {
          if (current[blankId] === item.id) {
            // Deselect
            delete current[blankId];
          } else {
            // Clear item from any other blanks it was selected in, then set it here
            Object.keys(current).forEach(function (bId) {
              if (current[bId] === item.id) {
                delete current[bId];
              }
            });
            current[blankId] = item.id;
          }
          notify(onAnswerChange, Object.assign({}, current));
          container.innerHTML = "";
          renderDragDrop(question, current, onAnswerChange, container, options);
          typesetMath([container]);
          document.body.removeChild(overlay);
        };

        grid.appendChild(optionBtn);
      });

      modal.appendChild(grid);

      overlay.appendChild(modal);
      document.body.appendChild(overlay);

      if (!document.getElementById("tma-matching-animations")) {
        var styleEl = document.createElement("style");
        styleEl.id = "tma-matching-animations";
        styleEl.innerHTML = "@keyframes tmaFadeIn { from { opacity: 0; } to { opacity: 1; } }\n@keyframes tmaScaleUp { from { transform: scale(0.95); opacity: 0; } to { transform: scale(1); opacity: 1; } }";
        document.head.appendChild(styleEl);
      }
    }

    // If there are no items for dragging, render as inline text inputs directly
    if (!question.items || question.items.length === 0) {
      var textBlock = document.createElement("div");
      textBlock.className = "drag-drop-text";

      ensureArray(question.body).forEach(function (part) {
        if (part.type === "blank") {
          var input = document.createElement("input");
          input.type = "text";
          input.className = "inline-blank-input";
          input.value = current[part.id] || "";
          input.placeholder = "";

          input.style.width = "120px";

          if (showSol && solCorrMap[part.id] !== undefined) {
            var expText = String(solCorrMap[part.id] || "").trim();
            var curText = String(input.value || "").trim();
            if (!curText && expText) {
              input.value = expText;
              input.classList.add("is-solution-correct");
            } else if (curText.toLowerCase() === expText.toLowerCase()) {
              input.classList.add("is-solution-correct");
            } else {
              input.classList.add("is-solution-wrong");
            }
          }

          input.addEventListener("input", function () {
            current[part.id] = input.value;
            notify(onAnswerChange, Object.assign({}, current));
          });

          textBlock.appendChild(input);
          if (showSol && solCorrMap[part.id] !== undefined) {
            var expVal = String(solCorrMap[part.id] || "").trim();
            var userVal = String(current[part.id] || "").trim();
            if (userVal && expVal && userVal.toLowerCase() !== expVal.toLowerCase()) {
              appendSolutionInlineBadge(textBlock, expVal);
            }
          }
          return;
        }

        var span = document.createElement("span");
        span.innerHTML = sanitizeHTML(part.content || "");
        textBlock.appendChild(span);
      });

      container.appendChild(textBlock);
      return;
    }

    var isMatchingLayout = false;
    var bodyParts = ensureArray(question.body);
    for (var i = 0; i < bodyParts.length; i++) {
      if (bodyParts[i] && bodyParts[i].type === "text" && /(?:→|->|=>|—>)/.test(bodyParts[i].content || "")) {
        isMatchingLayout = true;
        break;
      }
    }

    var mainWrap = document.createElement("div");
    mainWrap.className = "drag-drop-container";

    var pool = document.createElement("div");
    pool.className = "drag-pool";

    if (isMatchingLayout) {
      // Style pool as a flexbox column with padding and background border
      pool.style.cssText = "background-color: #fff5f5; border: 1.5px solid #fee2e2; border-radius: 12px; padding: 18px 20px; width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px;";
      
      var poolHeader = document.createElement("div");
      poolHeader.className = "tma-matching-pool-header";
      poolHeader.style.cssText = "display: flex; align-items: center; justify-content: space-between; width: 100%; box-sizing: border-box; margin-bottom: 4px;";

      var poolTitle = document.createElement("div");
      poolTitle.className = "tma-matching-pool-title";
      poolTitle.textContent = "Danh sách";
      poolTitle.style.cssText = "font-size: 16px; font-weight: 800; color: #c2272d; font-family: inherit; margin: 0;";
      poolHeader.appendChild(poolTitle);

      // Move bookmark button inside the pink table header if found
      var qRow = container.closest(".split-question-row");
      if (qRow) {
        var bookmarkBtn = qRow.querySelector(".bookmark-button");
        if (bookmarkBtn) {
          // Clear any custom overrides to let it use the standard stylesheet styles (gray background, gray flag)
          bookmarkBtn.removeAttribute("style");
          bookmarkBtn.style.margin = "0";
          bookmarkBtn.style.flexShrink = "0";
          
          poolHeader.appendChild(bookmarkBtn);
        }
      }

      pool.appendChild(poolHeader);

      var chipsGrid = document.createElement("div");
      chipsGrid.className = "tma-matching-chips-grid";
      chipsGrid.style.cssText = "display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; width: 100%; box-sizing: border-box;";
      pool.appendChild(chipsGrid);

      mainWrap.appendChild(pool);
    } else {
      var poolTitle = document.createElement("div");
      poolTitle.className = "drag-pool-title";
      poolTitle.textContent = "Các phương án lựa chọn (Kéo hoặc click để chọn):";
      mainWrap.appendChild(poolTitle);
      mainWrap.appendChild(pool);
    }

    var usedItemIds = new Set();
    Object.keys(current).forEach(function (blankId) {
      if (current[blankId]) usedItemIds.add(current[blankId]);
    });

    function formatDragChipText(rawText) {
      var text = rawText == null ? "" : String(rawText);
      var trimmed = text.trim();
      if (/^[+-]?\d+\/\d+$/.test(trimmed)) {
        var sign = "";
        var body = trimmed;
        if (body.charAt(0) === "-" || body.charAt(0) === "+") {
          sign = body.charAt(0);
          body = body.slice(1);
        }
        var parts = body.split("/");
        return "\\(" + sign + "\\dfrac{" + parts[0].trim() + "}{" + parts[1].trim() + "}\\)";
      }
      if (/^[+-]?\d+(?:[.,]\d+)?%?$/.test(trimmed)) {
        return "\\(" + trimmed.replace(/,/g, "{,}").replace(/%$/, "\\%") + "\\)";
      }
      return text;
    }

    var selectedChipId = null;

    ensureArray(question.items).forEach(function (item, idx) {
      var chip = document.createElement("div");
      chip.className = "drag-chip";
      
      var displayText = formatDragChipText(item.text);

      if (isMatchingLayout) {
        chip.style.cssText = "background: #fff; border: 1.5px solid #e2e8f0; border-radius: 8px; padding: 10px 16px; display: flex; align-items: center; gap: 12px; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,0.02); transition: all 0.2s ease; margin: 0; min-height: 48px; box-sizing: border-box;";
        
        var letterLabel = String.fromCharCode(65 + idx); // A, B, C...
        var letterCircle = document.createElement("span");
        letterCircle.className = "tma-matching-letter-circle";
        letterCircle.style.cssText = "display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; background: #c2272d; color: #fff; border-radius: 50%; font-size: 13.5px; font-weight: 800; flex-shrink: 0;";
        letterCircle.textContent = letterLabel;
        chip.appendChild(letterCircle);
        
        var chipText = document.createElement("span");
        chipText.style.cssText = "font-size: 14px; color: #334155; font-weight: 600; line-height: 1.4; flex-grow: 1;";
        chipText.innerHTML = sanitizeHTML(displayText);
        chip.appendChild(chipText);
      } else {
        chip.innerHTML = sanitizeHTML(displayText);
      }

      if (isMatchingLayout) {
        chip.setAttribute("draggable", "false");
        chip.dataset.id = item.id;
        if (usedItemIds.has(item.id)) {
          chip.style.display = "none";
        }
      } else {
        chip.setAttribute("draggable", "true");
        chip.dataset.id = item.id;
        if (usedItemIds.has(item.id)) {
          chip.classList.add("is-used");
          chip.setAttribute("draggable", "false");
        }
      }

      chip.addEventListener("dragstart", function (e) {
        if (isMatchingLayout) {
          e.preventDefault();
          return;
        }
        if (usedItemIds.has(item.id)) {
          e.preventDefault();
          return;
        }
        chip.classList.add("is-dragging");
        e.dataTransfer.setData("text/plain", item.id);
        e.dataTransfer.effectAllowed = "move";
      });

      chip.addEventListener("dragend", function () {
        chip.classList.remove("is-dragging");
      });

      chip.addEventListener("click", function () {
        if (isMatchingLayout) return;
        if (usedItemIds.has(item.id)) return;
        
        if (selectedChipId === item.id) {
          selectedChipId = null;
          chip.classList.remove("is-selected");
        } else {
          pool.querySelectorAll(".drag-chip").forEach(function (c) {
            c.classList.remove("is-selected");
          });
          selectedChipId = item.id;
          chip.classList.add("is-selected");
        }
      });

      if (isMatchingLayout) {
        chipsGrid.appendChild(chip);
      } else {
        pool.appendChild(chip);
      }
    });

    function bindZoneEvents(zone, blankId, placedItemId) {
      zone.addEventListener("dragover", function (e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        zone.classList.add("hovered");
      });

      zone.addEventListener("dragleave", function () {
        zone.classList.remove("hovered");
      });

      zone.addEventListener("drop", function (e) {
        e.preventDefault();
        zone.classList.remove("hovered");
        var itemId = e.dataTransfer.getData("text/plain");
        if (!itemId) return;

        Object.keys(current).forEach(function (bId) {
          if (current[bId] === itemId) {
            delete current[bId];
          }
        });

        current[blankId] = itemId;
        notify(onAnswerChange, Object.assign({}, current));
        container.innerHTML = "";
        renderDragDrop(question, current, onAnswerChange, container, options);
        typesetMath([container]);
      });

      zone.addEventListener("click", function () {
        if (placedItemId) {
          delete current[blankId];
          notify(onAnswerChange, Object.assign({}, current));
          container.innerHTML = "";
          renderDragDrop(question, current, onAnswerChange, container, options);
          typesetMath([container]);
        } else if (selectedChipId) {
          var itemId = selectedChipId;
          selectedChipId = null;

          Object.keys(current).forEach(function (bId) {
            if (current[bId] === itemId) {
              delete current[bId];
            }
          });

          current[blankId] = itemId;
          notify(onAnswerChange, Object.assign({}, current));
          container.innerHTML = "";
          renderDragDrop(question, current, onAnswerChange, container, options);
          typesetMath([container]);
        }
      });
    }

    function parseMatchingText(text) {
      let clean = String(text || "").trim();
      clean = clean.replace(/^[\r\n\s]+/, "");
      
      let num = "";
      const numMatch = clean.match(/^([0-9❶❷❸❹❺❻❼❽❾❿]+)[\.\)\s\-\:]*/);
      if (numMatch) {
        num = numMatch[1];
        clean = clean.substring(numMatch[0].length).trim();
      }
      
      clean = clean.replace(/\s*(?:→|->|=>|—>)\s*$/, "").trim();
      return { num: num, clean: clean };
    }

    var isMatchingLayout = false;
    var bodyParts = ensureArray(question.body);
    for (var i = 0; i < bodyParts.length; i++) {
      if (bodyParts[i] && bodyParts[i].type === "text" && /(?:→|->|=>|—>)/.test(bodyParts[i].content || "")) {
        isMatchingLayout = true;
        break;
      }
    }

    if (isMatchingLayout) {
      var rowsContainer = document.createElement("div");
      rowsContainer.className = "tma-matching-container";
      rowsContainer.style.cssText = "display: flex; flex-direction: column; gap: 14px; margin-top: 0px; margin-bottom: 20px; width: 100%;";

      var currentTextPart = "";
      var matchingRowIndex = 0;
      for (var i = 0; i < bodyParts.length; i++) {
        var part = bodyParts[i];
        if (!part) continue;

        if (part.type === "text") {
          currentTextPart += (part.content || "");
        } else if (part.type === "blank") {
          matchingRowIndex++;
          (function (rowNum, blankId, textContent) {
            var cleanText = textContent.trim();
            cleanText = cleanText.replace(/^[\r\n\s]+/, "");
            // Strip any leading numbers/bullets if they exist
            cleanText = cleanText.replace(/^([0-9❶❷❸❹❺❻❼❽❾❿]+)[\.\)\s\-\:]*/, "").trim();
            // Strip trailing arrows
            cleanText = cleanText.replace(/\s*(?:→|->|=>|—>)\s*$/, "").trim();

            var row = document.createElement("div");
            row.className = "tma-matching-row";
            row.style.cssText = "display: flex; align-items: center; gap: 15px; width: 100%; flex-wrap: nowrap;";

            var leftCard = document.createElement("div");
            leftCard.className = "tma-matching-left";
            leftCard.style.cssText = "position: relative; display: flex; align-items: center; gap: 12px; background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 10px 16px 10px 30px; width: 300px; flex-shrink: 0; min-height: 56px; box-shadow: 0 1px 2px rgba(0,0,0,0.02); transition: all 0.2s ease; box-sizing: border-box;";

            var numCircle = document.createElement("span");
            numCircle.className = "tma-matching-num";
            numCircle.style.cssText = "position: absolute; left: -15px; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; background: #c2272d; color: #fff; border-radius: 50%; font-size: 13.5px; font-weight: 800; flex-shrink: 0; z-index: 5; box-shadow: 0 1px 3px rgba(0,0,0,0.1);";
            numCircle.textContent = rowNum;
            leftCard.appendChild(numCircle);

            var contentSpan = document.createElement("div");
            contentSpan.className = "tma-matching-content";
            contentSpan.style.cssText = "font-size: 14px; color: #334155; font-weight: 600; line-height: 1.5; flex-grow: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;";
            contentSpan.innerHTML = sanitizeHTML(cleanText);
            
            contentSpan.querySelectorAll("img").forEach(function(img) {
              img.style.cssText = "max-height: 120px; max-width: 100%; height: auto; width: auto; display: block; margin: 4px auto; border-radius: 6px;";
            });
            
            leftCard.appendChild(contentSpan);
            row.appendChild(leftCard);

            var arrow = document.createElement("div");
            arrow.className = "tma-matching-arrow";
            arrow.style.cssText = "font-size: 18px; color: #94a3b8; font-weight: bold; flex-shrink: 0;";
            arrow.textContent = "→";
            row.appendChild(arrow);

            var zone = document.createElement("span");
            zone.className = "drop-zone";
            zone.dataset.blankId = blankId;
            zone.style.cssText = "position: relative; flex-grow: 1; flex-shrink: 1; min-width: 150px; min-height: 56px; display: inline-flex; align-items: center; justify-content: flex-start; border: 2px dashed #cbd5e1; border-radius: 8px; background: #fff; cursor: pointer; transition: all 0.2s ease; margin: 0; padding-left: 30px; padding-right: 12px; box-sizing: border-box;";

            var emptyCircle = document.createElement("span");
            emptyCircle.className = "tma-matching-empty-circle";
            emptyCircle.style.cssText = "position: absolute; left: -15px; top: 50%; transform: translateY(-50%); width: 30px; height: 30px; border: 2px dashed #cbd5e1; border-radius: 50%; background: #fff; box-sizing: border-box; z-index: 2;";
            zone.appendChild(emptyCircle);

             var placedItemId = current[blankId];
             var expectedItemId = showSol && solCorrMap[blankId] ? resolveDragCorrectItemId(question, solCorrMap[blankId]) : "";
             var displayItemId = placedItemId || (showSol ? expectedItemId : "");
            if (displayItemId) {
              zone.classList.add("has-item");
              zone.style.borderStyle = "solid";
              if (showSol && expectedItemId) {
                var isMatchedRight = displayItemId === expectedItemId;
                zone.classList.add(isMatchedRight ? "is-solution-correct" : "is-solution-wrong");
                zone.style.borderColor = isMatchedRight ? "#16a34a" : "#dc2626";
                zone.style.background = isMatchedRight ? "#f0fdf4" : "#fef2f2";
              } else {
                zone.style.borderColor = "#cbd5e1";
              }
              emptyCircle.style.display = "none";

              var matchedItem = ensureArray(question.items).find(function (item) {
                return item.id === displayItemId;
              });
              if (matchedItem) {
                var matchedIdx = ensureArray(question.items).findIndex(function(it) {
                  return it.id === matchedItem.id;
                });
                if (matchedIdx !== -1) {
                  var letterLabel = String.fromCharCode(65 + matchedIdx);
                  var letterCircle = document.createElement("span");
                  letterCircle.className = "tma-matching-num";
                  var circleColor = (showSol && expectedItemId) ? (displayItemId === expectedItemId ? "#16a34a" : "#dc2626") : "#c2272d";
                  letterCircle.style.cssText = "position: absolute; left: -15px; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; background: " + circleColor + "; color: #fff; border-radius: 50%; font-size: 13.5px; font-weight: 800; flex-shrink: 0; z-index: 5; box-shadow: 0 1px 3px rgba(0,0,0,0.1);";
                  letterCircle.textContent = letterLabel;
                  zone.appendChild(letterCircle);
                }
                
                var textSpan = document.createElement("span");
                textSpan.style.cssText = "font-size: 14px; color: #334155; font-weight: 600; line-height: 1.4; text-align: left; white-space: normal; word-break: break-word; flex-grow: 1;";
                textSpan.innerHTML = sanitizeHTML(formatDragChipText(matchedItem.text));
                zone.appendChild(textSpan);
              }
            } else {
              var placeholderText = document.createElement("span");
              placeholderText.className = "tma-matching-placeholder-text";
              placeholderText.style.cssText = "font-size: 14px; color: #94a3b8; font-weight: 500; font-style: italic; line-height: 1.4; user-select: none;";
              placeholderText.textContent = "Bấm chọn đáp án";
              zone.appendChild(placeholderText);
            }

            zone.onclick = function() {
              openMatchingSelectionModal(blankId, rowNum);
            };
            row.appendChild(zone);
            if (showSol && expectedItemId && placedItemId && placedItemId !== expectedItemId) {
              var expMatchingItem = ensureArray(question.items).find(function (it) { return it.id === expectedItemId; });
              appendSolutionInlineBadge(row, "Đúng: " + (expMatchingItem ? expMatchingItem.text : expectedItemId));
            }
            rowsContainer.appendChild(row);
          })(matchingRowIndex, part.id, currentTextPart);
          currentTextPart = "";
        }
      }

      var dragInstruction = document.createElement("div");
      dragInstruction.className = "drag-drop-instruction-text";
      dragInstruction.innerHTML = "<strong><em>Kéo thả từ/ cụm từ phù hợp vào chỗ trống:</em></strong>";
      dragInstruction.style.cssText = "font-size: 15px; color: #1e293b; margin: 0; font-family: inherit;";
      mainWrap.appendChild(dragInstruction);

      mainWrap.appendChild(rowsContainer);
      container.appendChild(mainWrap);
      return;
    }

    var textBlock = document.createElement("div");
    textBlock.className = "drag-drop-text";

    ensureArray(question.body).forEach(function (part) {
      if (part.type === "blank") {
        var zone = document.createElement("span");
        zone.className = "drop-zone";
        zone.dataset.blankId = part.id;

        var placedItemId = current[part.id];
        var expectedItemId = showSol && solCorrMap[part.id] ? resolveDragCorrectItemId(question, solCorrMap[part.id]) : "";
        var displayItemId = placedItemId || (showSol ? expectedItemId : "");
        if (displayItemId) {
          zone.classList.add("has-item");
          if (showSol && expectedItemId) {
            zone.classList.add(displayItemId === expectedItemId ? "is-solution-correct" : "is-solution-wrong");
          }
          var matchedItem = ensureArray(question.items).find(function (item) {
            return item.id === displayItemId;
          });
          if (matchedItem) {
            var placedChip = document.createElement("div");
            placedChip.className = "drag-chip";
            placedChip.innerHTML = sanitizeHTML(formatDragChipText(matchedItem.text));
            zone.appendChild(placedChip);
          }
        }

        bindZoneEvents(zone, part.id, placedItemId);
        textBlock.appendChild(zone);
        if (showSol && expectedItemId && placedItemId && placedItemId !== expectedItemId) {
          var expItem = ensureArray(question.items).find(function (it) { return it.id === expectedItemId; });
          appendSolutionInlineBadge(textBlock, "Đúng: " + (expItem ? expItem.text : expectedItemId));
        }
        return;
      }

      var span = document.createElement("span");
      span.innerHTML = sanitizeHTML(part.content || "");
      textBlock.appendChild(span);
    });

    var dragInstruction = document.createElement("div");
    dragInstruction.className = "drag-drop-instruction-text";
    dragInstruction.innerHTML = "<strong><em>Kéo thả từ/ cụm từ phù hợp vào chỗ trống:</em></strong>";
    dragInstruction.style.cssText = "font-size: 15px; color: #1e293b; margin: 0; font-family: inherit;";
    mainWrap.appendChild(dragInstruction);

    mainWrap.appendChild(textBlock);
    container.appendChild(mainWrap);
  }

  var QUESTION_RENDERERS = {
    single_choice: renderSingleChoice,
    single_choice_2: renderSingleChoice,
    multiple_choice: renderMultipleChoice,
    true_false: renderTrueFalse,
    fill_blank: renderFillBlank,
    numeric_answer: renderNumericAnswer,
    drag_drop: renderDragDrop
  };

  function preprocessQuestionMath(obj) {
    if (obj && typeof obj === "object") {
      for (var key in obj) {
        if (obj.hasOwnProperty(key)) {
          if (typeof obj[key] === "string") {
            obj[key] = obj[key].replace(/\\frac/g, '\\dfrac');
          } else if (typeof obj[key] === "object") {
            preprocessQuestionMath(obj[key]);
          }
        }
      }
    }
    return obj;
  }

  function renderQuestionTo(question, savedAnswer, onAnswerChange, bodyEl, answerEl, options) {
    options = options || {};
    question = JSON.parse(JSON.stringify(question));
    preprocessQuestionMath(question);

    var type = getType(question);
    var rawText = question.question || question.prompt || "";
    
    var hasInlineBlanks = (type === "fill_blank" && /\[(o\d+|blank)\]/.test(rawText));
    if (hasInlineBlanks) {
      var hasInstruction = false;
      var cleanLower = rawText.trim().toLowerCase();
      var instructionKeywords = [
        "điền từ", "điền số", "điền đáp án", "điền cụm từ", "kéo thả", "chọn từ", "chọn đáp án", "chọn cụm từ", "điền vào chỗ trống"
      ];
      for (var k = 0; k < instructionKeywords.length; k++) {
        if (cleanLower.indexOf(instructionKeywords[k]) === 0 || cleanLower.includes("<strong>" + instructionKeywords[k])) {
          hasInstruction = true;
          break;
        }
      }
      if (!hasInstruction) {
        rawText = '<div class="default-instruction" style="margin-bottom: 8px; font-family: inherit; font-weight: 700; color: #1e293b;">Điền từ/cụm từ thích hợp vào chỗ trống:</div>' + rawText;
      }

      if (bodyEl) {
        bodyEl.style.display = "";
        clear(bodyEl);
        
        var lead = document.createElement("div");
        lead.className = "question-lead";
        
        var phrasesToBold = [
          "\\(Chọn nhiều đáp án\\)",
          "Chọn nhiều đáp án",
          "Điền từ/cụm từ thích hợp vào chỗ trống:",
          "Điền từ/ cụm từ thích hợp vào chỗ trống:",
          "Điền từ hoặc cụm từ thích hợp vào chỗ trống:",
          "Điền từ/cụm từ thích hợp vào ô trống:",
          "Điền từ/ cụm từ thích hợp vào ô trống:",
          "Điền từ hoặc cụm từ thích hợp vào ô trống:",
          "Điền từ/cụm từ thích hợp vào các ô trống:",
          "Điền từ/cụm từ thích hợp vào các chỗ trống:",
          "Kéo thả từ/ cụm từ phù hợp vào chỗ trống:",
          "Kéo thả từ/cụm từ phù hợp vào chỗ trống:",
          "Điền số nguyên thích hợp vào chỗ trống:",
          "Điền số thích hợp vào chỗ trống:",
          "Xét tính đúng/sai của các mệnh đề sau:",
          "Xét tính đúng sai của các mệnh đề sau:",
          "Xác định tính đúng sai của các nhận định dưới đây dựa vào văn bản.",
          "Chọn cụm từ phù hợp vào các chỗ trống để hoàn thiện câu tóm tắt.",
          "Xét tính đúng sai của các phát biểu sau về thuyết tiến hóa của Darwin.",
          "Chọn cụm từ phù hợp vào các chỗ trống để hoàn thiện nhận định khoa học."
        ];
        phrasesToBold.forEach(function (phrase) {
          var r = new RegExp("(" + phrase + ")", "gi");
          rawText = rawText.replace(r, "<strong>$1</strong>");
        });

        var matches = [];
        var tempMatch;
        var tempRegex = /\[(o\d+|blank)\]/g;
        while ((tempMatch = tempRegex.exec(rawText)) !== null) {
          matches.push({ id: tempMatch[1], index: tempMatch.index });
        }
        var isMultiBlank = (matches.length > 1);

        var currentAnswers = {};
        if (isMultiBlank) {
          currentAnswers = (savedAnswer && typeof savedAnswer === "object" && !Array.isArray(savedAnswer))
            ? Object.assign({}, savedAnswer)
            : {};
        } else {
          var singleId = matches[0] ? matches[0].id : "blank";
          currentAnswers[singleId] = (savedAnswer && typeof savedAnswer === "object")
            ? (savedAnswer[singleId] || "")
            : (savedAnswer || "");
        }

        var showInlineSol = isSolutionHighlighted(options);
        var inlineCorrMap = showInlineSol ? parseKeyedAnswerMap(parseCorrectAnswerValue(question)) : {};
        var lastIdx = 0;
        var regex = /\[(o\d+|blank)\]/g;
        var match;
        while ((match = regex.exec(rawText)) !== null) {
          var textBefore = rawText.substring(lastIdx, match.index);
          if (textBefore) {
            var span = document.createElement("span");
            span.innerHTML = sanitizeHTML(textBefore);
            lead.appendChild(span);
          }

          var blankId = match[1];
          (function (bId) {
            var input = document.createElement("input");
            input.type = "text";
            input.className = "inline-blank-input";
            input.value = currentAnswers[bId] || "";
            input.placeholder = "";
            input.style.width = "120px";

            var expInline = inlineCorrMap[bId] !== undefined ? inlineCorrMap[bId] : (inlineCorrMap.o1 !== undefined ? inlineCorrMap.o1 : inlineCorrMap.blank);
            var expInlineStr = expInline == null ? "" : String(expInline).trim();
            var userInlineStr = String(input.value || "").trim();
            if (showInlineSol && expInlineStr) {
              if (!userInlineStr) {
                input.value = expInlineStr;
                input.classList.add("is-solution-correct");
              } else if (userInlineStr.toLowerCase() === expInlineStr.toLowerCase()) {
                input.classList.add("is-solution-correct");
              } else {
                input.classList.add("is-solution-wrong");
              }
            }

            input.addEventListener("input", function () {
              if (isMultiBlank) {
                currentAnswers[bId] = input.value;
                notify(onAnswerChange, Object.assign({}, currentAnswers));
              } else {
                currentAnswers[bId] = input.value;
                notify(onAnswerChange, input.value);
              }
            });
            lead.appendChild(input);
            if (showInlineSol && expInlineStr && userInlineStr && userInlineStr.toLowerCase() !== expInlineStr.toLowerCase()) {
              appendSolutionInlineBadge(lead, expInlineStr);
            }
          })(blankId);

          lastIdx = regex.lastIndex;
        }

        var textAfter = rawText.substring(lastIdx);
        if (textAfter) {
          var span = document.createElement("span");
          span.innerHTML = sanitizeHTML(textAfter);
          lead.appendChild(span);
        }

        bodyEl.appendChild(lead);
        if (question.image_url && !hasInlineImageUrl(rawText, question.image_url)) {
          bodyEl.appendChild(createImage(question.image_url, "Ảnh câu hỏi " + (question.question_no || ""), question.image_width));
        }
      }
      if (answerEl) {
        clear(answerEl);
      }
    } else {
      if (type === "drag_drop") {
        if (bodyEl) {
          clear(bodyEl);
          bodyEl.style.display = "none";
        }
      } else {
        if (bodyEl) {
          bodyEl.style.display = "";
        }
        renderQuestionText(question, bodyEl);
      }
      if (answerEl) {
        clear(answerEl);
        var renderer = Object.prototype.hasOwnProperty.call(QUESTION_RENDERERS, type) ? QUESTION_RENDERERS[type] : null;
        if (typeof renderer === "function") {
          renderer(question, savedAnswer, onAnswerChange, answerEl, options);
        } else {
          answerEl.innerHTML = '<div class="render-error">Không hỗ trợ dạng câu hỏi: ' + escapeHTML(type) + '</div>';
        }
      }
    }

    // Check if answer container is provided and solution should be shown (ONLY when options.showSolution is true)
    if (answerEl && isSolutionHighlighted(options)) {
      var previewControls = document.createElement("div");
      previewControls.className = "preview-answer-drawer-container";
      previewControls.style.cssText = "margin-top: 18px; padding-top: 10px; width: 100%; font-family: inherit;";

      var rawExp = (question.explanation || question.solution_details || question.solution_detail || question.solution || "").trim() || "Chưa có lời giải chi tiết.";
      var safeExplanation = sanitizeHTML(rawExp);

      if (window.isAnswerDrawerOpen === undefined) {
        window.isAnswerDrawerOpen = true;
      }
      var isDrawerOpen = window.isAnswerDrawerOpen;
      var displayStyle = isDrawerOpen ? "block" : "none";
      var btnLabel = isDrawerOpen ? "Lời giải ▴" : "Lời giải ▾";

      previewControls.innerHTML = `
        <button type="button" class="btn" style="background: #a81c21; color: #ffffff; font-weight: 700; font-size: 13.5px; padding: 7px 14px; border-radius: 6px; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s; margin-bottom: 6px;" onmouseover="this.style.background='#881317';" onmouseout="this.style.background='#a81c21';" onclick="window.togglePreviewAnswerDrawer(this)">
          ${btnLabel}
        </button>
        <div class="preview-answer-content" style="display: ${displayStyle}; background: transparent; border: none; border-radius: 0; padding: 6px 0 0; margin-top: 4px; font-family: inherit;">
          <div class="solution-centered-title" style="text-align: center; font-weight: 800; font-size: 15px; color: #0f172a; text-transform: uppercase; letter-spacing: 0.04em; margin: 6px 0 14px;">Lời giải chi tiết</div>
          <div class="explanation-text-body" style="font-size: 14.5px; color: #1e293b; line-height: 1.8; text-align: left; word-break: break-word; white-space: pre-wrap;">${safeExplanation}</div>
        </div>
      `;
      answerEl.appendChild(previewControls);

      window.togglePreviewAnswerDrawer = function(btn) {
        var content = btn.nextElementSibling;
        if (content.style.display === "none") {
          content.style.display = "block";
          window.isAnswerDrawerOpen = true;
          btn.innerHTML = `Lời giải ▴`;
          typesetMath([content]);
        } else {
          content.style.display = "none";
          window.isAnswerDrawerOpen = false;
          btn.innerHTML = `Lời giải ▾`;
        }
      };
    }

    if (options.typeset !== false) {
      typesetMath([bodyEl, answerEl]);
    }
    
    // Auto apply zoom lightbox overlay to all images
    setTimeout(applyZoomToAllImages, 100);
  }

  function renderQuestion(question, savedAnswer, onAnswerChange, options) {
    options = options || {};
    var root = options.root || document;
    var bodyEl = options.bodyEl || options.target || root.querySelector("#question-body") || root.querySelector("[data-question-body]");
    var answerEl = options.answerEl || options.answerTarget || root.querySelector("#answer-area") || root.querySelector("[data-answer-area]");
    renderQuestionTo(question, savedAnswer, onAnswerChange, bodyEl, answerEl, options);
  }

  function renderStimulusGroup(group, options) {
    options = options || {};
    var box = document.createElement("article");
    box.className = "stimulus-card";

    // 1. Dòng chữ Dựa vào thông tin...
    if (group && group.rangeText) {
      var prefix = document.createElement("div");
      prefix.className = "stimulus-range-prefix";
      prefix.textContent = group.rangeText;
      prefix.style.cssText = "font-weight:700; font-size:16px; color:#1e293b; margin-bottom:12px; line-height:1.5;";
      box.appendChild(prefix);
    }

    // 2. Tiêu đề chính (Centered, bold, large)
    var mainTitleText = (group && group.title) || "";
    if (mainTitleText && !/^ngữ liệu\s*\d*$/i.test(mainTitleText) && !/^đọc hiểu\s*\d*$/i.test(mainTitleText)) {
      var mainTitle = document.createElement("h2");
      mainTitle.className = "stimulus-main-title";
      mainTitle.textContent = mainTitleText;
      mainTitle.style.cssText = "text-align:center; font-weight:700; font-size:18px; color:#0f172a; margin:15px 0 20px 0; line-height:1.5;";
      box.appendChild(mainTitle);
    } else {
      // Nếu không có tiêu đề cụ thể và không có rangeText, giữ h3 mặc định làm khoảng cách hoặc ẩn
      if (!group || !group.rangeText) {
        var title = document.createElement("h3");
        title.textContent = mainTitleText || "Ngữ liệu";
        box.appendChild(title);
      }
    }

    var content = document.createElement("div");
    content.className = "stimulus-content";
    var rawStimulus = (group && group.stimulus && group.stimulus.content) || "";
    rawStimulus = String(rawStimulus).replace(/(^|>|\n)\s*(\[\d+\])(?=\s|$|<)/gm, "$1<strong>$2</strong>");
    content.innerHTML = sanitizeHTML(rawStimulus);
    box.appendChild(content);

    if (group && group.stimulus && group.stimulus.image_url) {
      box.appendChild(createImage(group.stimulus.image_url, group.title || "Ảnh ngữ liệu", group.stimulus.image_width));
    }

    if (options.target) {
      clear(options.target);
      options.target.appendChild(box);
    }

    if (options.typeset !== false) {
      typesetMath([box]);
    }

    // Auto apply zoom lightbox overlay to all images in stimulus
    setTimeout(applyZoomToAllImages, 100);

    return box;
  }

  // Preload and pre-decode all exam images into RAM (Memory Cache) for instant 0ms rendering
  function preloadAllExamImages(examData) {
    if (!examData) return;
    global.__tmaExamImageCache = global.__tmaExamImageCache || new Map();

    var isLocal = (window.location.protocol === "file:");
    var folder = (examData.exam_code || (new URLSearchParams(window.location.search).get("exam")) || "TSA_PRACTICE_FULL_01").trim().toUpperCase().replace(/_TEACHER_DRAFT/g, "");
    var urls = new Set();

    function normalizeUrl(src) {
      if (!src || typeof src !== "string") return null;
      src = src.trim();
      if (!src || src.startsWith("data:")) return null;

      if (src.startsWith("http://") || src.startsWith("https://")) {
        if (isLocal && src.startsWith("https://assets.tmastudy.io.vn/assets/")) {
          return src.replace("https://assets.tmastudy.io.vn/", "");
        }
        return src;
      }

      if (isLocal) {
        return src.startsWith("assets/") ? src : ("assets/" + src);
      }

      if (src.startsWith("assets/")) {
        return "https://assets.tmastudy.io.vn/" + src;
      }
      return "https://assets.tmastudy.io.vn/assets/" + src;
    }

    function scanText(str) {
      if (!str || typeof str !== "string") return;

      var imgRegex = /<img\s+[^>]*?src=["']([^"'\s]+)["']/gi;
      var m;
      while ((m = imgRegex.exec(str)) !== null) {
        var u = normalizeUrl(m[1]);
        if (u) urls.add(u);
      }

      var shortImgRegex = /\[IMG:\s*([^\]\|]+)/gi;
      while ((m = shortImgRegex.exec(str)) !== null) {
        var fn = m[1].trim();
        if (!fn.includes(".") && !fn.startsWith("data:")) {
          fn += ".png";
        }
        var fullSrc = (fn.startsWith("http") || fn.startsWith("assets/")) 
          ? fn 
          : ("assets/" + folder + "/" + fn);
        var u2 = normalizeUrl(fullSrc);
        if (u2) urls.add(u2);
      }
    }

    function scanObject(obj) {
      if (!obj) return;
      if (typeof obj === "string") {
        scanText(obj);
        return;
      }
      if (Array.isArray(obj)) {
        for (var i = 0; i < obj.length; i++) {
          scanObject(obj[i]);
        }
        return;
      }
      if (typeof obj === "object") {
        if (obj.image_url) {
          var u = normalizeUrl(obj.image_url);
          if (u) urls.add(u);
        }
        if (obj.passage_image_url) {
          var uPassage = normalizeUrl(obj.passage_image_url);
          if (uPassage) urls.add(uPassage);
        }
        for (var key in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, key)) {
            if (key === "question" || key === "prompt" || key === "passage" || key === "content" || key === "explanation" || key === "solution" || key === "text" || key === "body" || key === "options" || key === "statements" || key === "questions" || key === "sections" || key === "groups" || key === "stimulus") {
              scanObject(obj[key]);
            }
          }
        }
      }
    }

    try {
      scanObject(examData);
    } catch (err) {
      console.warn("Lỗi khi quét ảnh đề thi để preload:", err);
    }

    urls.forEach(function (url) {
      if (global.__tmaExamImageCache.has(url)) return;
      try {
        var img = new Image();
        img.decoding = "async";
        img.src = url;
        if (typeof img.decode === "function") {
          img.decode().catch(function () {});
        }
        global.__tmaExamImageCache.set(url, img);
      } catch (e) {}
    });

    if (urls.size > 0) {
      console.log("[TMA Preload] Đã nạp trước " + urls.size + " ảnh vào RAM để hiển thị tức thì.");
    }
  }

  global.TMASanitizeHTML = sanitizeContentHTML;
  global.TMAParseRichHTML = sanitizeHTML;
  global.preloadAllExamImages = preloadAllExamImages;
  global.QUESTION_RENDERERS = QUESTION_RENDERERS;
  global.renderQuestion = renderQuestion;
  global.renderQuestionTo = renderQuestionTo;
  global.renderSingleChoice = renderSingleChoice;
  global.renderMultipleChoice = renderMultipleChoice;
  global.renderTrueFalse = renderTrueFalse;
  global.renderFillBlank = renderFillBlank;
  global.renderNumericAnswer = renderNumericAnswer;
  global.renderDragDrop = renderDragDrop;
  global.renderStimulusGroup = renderStimulusGroup;
})(window);
