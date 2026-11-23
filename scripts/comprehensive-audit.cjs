const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
console.log('--- CHẠY KHÁM BỆNH TOÀN DIỆN (COMPREHENSIVE AUDIT) TMA TSA ---');

const report = {
  summary: {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  },
  items: []
};

function addIssue(level, category, title, file, desc, impact, solution) {
  report.summary[level.toLowerCase()]++;
  report.items.push({ level, category, title, file, desc, impact, solution });
}

// 1. Kiểm tra HTML Link & Script & Image integrity
const htmlFiles = fs.readdirSync(root).filter(f => f.endsWith('.html'));

htmlFiles.forEach(file => {
  const content = fs.readFileSync(path.join(root, file), 'utf8');

  // Check broken <a>
  const aRegex = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = aRegex.exec(content)) !== null) {
    const href = match[1];
    if (href.startsWith('http') || href.startsWith('//') || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    const clean = href.split('?')[0].split('#')[0];
    if (clean && !fs.existsSync(path.resolve(root, clean.startsWith('/') ? clean.slice(1) : clean))) {
      addIssue('HIGH', 'Broken Link (HTML)', `Link hỏng dẫn đến 404: "${href}"`, file,
        `Thẻ <a href="${href}"> dẫn tới đường dẫn không tồn tại trên hệ thống.`,
        'Người dùng click vào link sẽ bị lỗi 404 hoặc trang trắng.',
        `Cập nhật hoặc xóa href="${href}" cho đúng trang đích.`);
    }
  }

  // Check broken <script>
  const scriptRegex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  while ((match = scriptRegex.exec(content)) !== null) {
    const src = match[1];
    if (src.startsWith('http') || src.startsWith('//')) continue;
    const clean = src.split('?')[0].split('#')[0];
    if (clean && !fs.existsSync(path.resolve(root, clean.startsWith('/') ? clean.slice(1) : clean))) {
      addIssue('CRITICAL', 'Missing Asset (Script)', `Script không tồn tại: "${src}"`, file,
        `Thẻ <script src="${src}"> không tìm thấy file.`,
        'Trang sẽ báo lỗi 404 trong Console và các chức năng phụ thuộc vào script này bị chết đứng (Uncaught ReferenceError).',
        `Tạo file còn thiếu hoặc chỉnh lại đường dẫn thẻ <script>.`);
    }
  }

  // Check broken <link rel="stylesheet">
  const linkRegex = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  while ((match = linkRegex.exec(content)) !== null) {
    const href = match[1];
    if (href.startsWith('http') || href.startsWith('//') || href.startsWith('data:')) continue;
    const clean = href.split('?')[0].split('#')[0];
    if (clean && !fs.existsSync(path.resolve(root, clean.startsWith('/') ? clean.slice(1) : clean))) {
      addIssue('HIGH', 'Missing Asset (CSS)', `Stylesheet không tồn tại: "${href}"`, file,
        `Thẻ <link href="${href}"> không tìm thấy file CSS.`,
        'Giao diện bị vỡ layout, mất màu sắc font chữ.',
        `Kiểm tra lại đường dẫn CSS.`);
    }
  }
});

// 2. Bệnh "Đè nén code" (Code Bloat & Specificity Wars)
const selectCss = fs.readFileSync(path.join(root, 'css', 'select-page.css'), 'utf8');
const importantMatches = (selectCss.match(/!important/g) || []).length;
if (importantMatches > 500) {
  addIssue('HIGH', 'Code Bloat / CSS Overrides', `Tập tin select-page.css bị đè nén nghiêm trọng (${importantMatches} lần !important, 282 KB)`, 'css/select-page.css',
    `File có tới ${importantMatches} lần dùng !important và 10.607 dòng code. Các rule cũ và mới đè lên nhau liên tục (ví dụ .lib-doc-pdf-icon bị khai báo lặp lại 13 lần).`,
    'Tăng kích thước tải ban đầu, trình duyệt mất nhiều thời gian để tính toán lại layout/cascade, gây hiện tượng giật/lag khi cuộn trên thiết bị di động hoặc máy cấu hình yếu.',
    'Chạy refactor/cleanup CSS, xóa các selector trùng lặp, dùng cấu trúc BEM hoặc CSS variables thay vì liên tục append code đè lên nhau.');
}

// 3. Vấn đề Timer Drift trong phòng thi (Exam Room)
const examRoomJs = fs.readFileSync(path.join(root, 'js', 'exam-room.js'), 'utf8');
if (examRoomJs.includes('remainingSeconds -= 1') && !examRoomJs.includes('targetEndTime') && !examRoomJs.includes('Date.now()')) {
  addIssue('HIGH', 'Exam Logic / Anti-Cheat', 'Đồng hồ đếm ngược phòng thi bị trôi thời gian khi ẩn tab (Timer Drift)', 'js/exam-room.js (Dòng ~1404)',
    'Hàm startTimer() chỉ sử dụng setInterval(() => remainingSeconds -= 1, 1000). Khi thí sinh chuyển sang tab khác hoặc thu nhỏ trình duyệt, trình duyệt sẽ throttle setInterval (chạy chậm lại 1 phút/lần).',
    'Thí sinh có thể gian lận giờ làm bài: mở tab khác tra tài liệu trong 10 phút nhưng đồng hồ trong phòng thi chỉ mới đếm lùi vài giây. Ngoài ra không bắt sự kiện document.visibilitychange để cảnh báo gian lận.',
    'Chuyển sang cơ chế tính giờ theo mốc tuyệt đối: targetEndTime = Date.now() + remainingSeconds * 1000. Trong setInterval chỉ tính: remainingSeconds = Math.max(0, Math.round((targetEndTime - Date.now()) / 1000)). Đồng thời lắng nghe visibilitychange.');
}

// 4. Fallback TSA001 bị xóa khi deploy
const prepareDeployScript = fs.readFileSync(path.join(root, 'scripts', 'prepare-deploy.ps1'), 'utf8');
if (prepareDeployScript.includes('Remove-Item -LiteralPath $embeddedExamFallback') && examRoomJs.includes('js/tsa001-fallback.js')) {
  addIssue('MEDIUM', 'Deployment / Offline Fallback', 'File dự phòng tsa001-fallback.js bị xóa khỏi bản build deploy', 'scripts/prepare-deploy.ps1 & js/exam-room.js',
    'Trong prepare-deploy.ps1 cố tình xóa js/tsa001-fallback.js để giảm dung lượng build, nhưng trong exam-room.js (dòng 717) và teacher-page.js (dòng 5537) lại có code tạo <script src="js/tsa001-fallback.js"> khi không tải được đề từ R2/database.',
    'Nếu mạng R2 gặp sự cố hoặc học sinh làm đề TSA001 ở chế độ fallback, console sẽ báo lỗi 404 Failed to load resource: js/tsa001-fallback.js và kỳ thi không khởi tạo được.',
    'Hoặc là giữ lại file fallback đã làm sạch (sanitized) trong deploy package, hoặc là loại bỏ lời gọi tải script động này và hiển thị thông báo lỗi mạng rõ ràng cho người dùng.');
}

// 5. Code Monolith quá lớn (Architecture)
const teacherJs = fs.readFileSync(path.join(root, 'js', 'teacher-page.js'), 'utf8');
const teacherSizeKb = Math.round(teacherJs.length / 1024);
if (teacherSizeKb > 500) {
  addIssue('MEDIUM', 'Architecture / Monolith', `teacher-page.js quá lớn (${teacherSizeKb} KB, ~12.373 dòng code)`, 'js/teacher-page.js',
    'Gần như toàn bộ chức năng quản lý giáo viên (học sinh, ngân hàng câu hỏi, soạn thảo đề, upload R2, chấm điểm, thống kê) đều dồn vào một file JS duy nhất.',
    'Rủi ro một lỗi nhỏ (syntax/runtime exception) ở module con sẽ làm chết toàn bộ trang của giáo viên. Khó bảo trì và kiểm thử đơn vị.',
    'Chia nhỏ thành các module tính năng độc lập theo domain (ví dụ: teacher-students.js, teacher-editor.js, teacher-analytics.js).');
}

const selectJs = fs.readFileSync(path.join(root, 'js', 'select-page.js'), 'utf8');
const selectSizeKb = Math.round(selectJs.length / 1024);
if (selectSizeKb > 350) {
  addIssue('MEDIUM', 'Architecture / Monolith', `select-page.js quá lớn (${selectSizeKb} KB, ~8.279 dòng code)`, 'js/select-page.js',
    'Chứa đồng thời logic render khóa học, tài liệu thư viện, lịch sử làm bài, cây danh mục bài giảng, tìm kiếm.',
    'Trang tải chậm trên mạng 3G/4G, thời gian parse/compile JS của trình duyệt tăng cao.',
    'Tách phần xử lý thư viện tài liệu và lịch sử làm bài thành các file JS tải theo nhu cầu (lazy load).');
}

// 6. 135 Inline SVG trong select.html
const selectHtml = fs.readFileSync(path.join(root, 'select.html'), 'utf8');
const svgCount = (selectHtml.match(/<svg[\s\S]*?<\/svg>/gi) || []).length;
if (svgCount > 100) {
  addIssue('MEDIUM', 'DOM Bloat / Performance', `select.html nhúng trực tiếp ${svgCount} biểu tượng SVG inline (~201 KB HTML)`, 'select.html',
    'Trang HTML có tới 135 thẻ <svg> viết inline lặp đi lặp lại (icon sách, pdf, checkmark, clock...).',
    'DOM tree bị phình to (DOM size lớn), tốn bộ nhớ RAM trình duyệt, không tận dụng được bộ nhớ đệm (browser cache) cho hình ảnh/icon.',
    'Chuyển các SVG sang một file SVG sprite (dùng <use href="icons.svg#icon-pdf">) hoặc dùng CSS background/mask.');
}

// 7. Thư mục rác TSA_PRACTICE_FULL_O1
const badFolder = path.join(root, 'assets', 'TSA_PRACTICE_FULL_O1');
if (fs.existsSync(badFolder) && fs.readdirSync(badFolder).length === 0) {
  addIssue('LOW', 'Project Hygiene', 'Thư mục rỗng dễ nhầm lẫn assets/TSA_PRACTICE_FULL_O1', 'assets/TSA_PRACTICE_FULL_O1',
    'Tồn tại thư mục TSA_PRACTICE_FULL_O1 (chữ O) rỗng song song với TSA_PRACTICE_FULL_01 (số 0).',
    'Dễ khiến lập trình viên gõ nhầm đường dẫn ảnh đề thi, dẫn đến lỗi 404 khi deploy lên Linux.',
    'Xóa thư mục rỗng TSA_PRACTICE_FULL_O1.');
}

// 8. Thiếu xử lý lỗi localStorage đầy trong exam-room.js
if (!examRoomJs.includes('QuotaExceededError')) {
  addIssue('LOW', 'Robustness', 'Chưa try-catch bắt lỗi QuotaExceededError khi lưu trạng thái bài làm', 'js/exam-room.js',
    'Khi thí sinh làm bài, các câu trả lời được lưu vào localStorage liên tục. Nếu trình duyệt đầy bộ nhớ hoặc dùng Private Browsing có hạn mức thấp, hàm setItem sẽ throw lỗi.',
    'Có thể làm ngắt quãng luồng làm bài nếu không bắt lỗi kịp thời.',
    'Bọc localStorage.setItem bằng helper function có try/catch an toàn.');
}

// 9. Lộ wildcard CORS trong Cloudflare Worker
const cfIndex = fs.readFileSync(path.join(root, 'cloudflare', 'r2-gateway', 'src', 'index.js'), 'utf8');
if (cfIndex.includes('request.headers.get("Origin") || "*"')) {
  addIssue('LOW', 'Backend Security', 'CORS Origin mặc định cho phép wildcard (*)', 'cloudflare/r2-gateway/src/index.js',
    'Hàm corsHeaders() phản hồi Origin từ request hoặc dấu sao (*).',
    'Bất kỳ website nào cũng có thể gửi request tới Worker endpoint (dù các route nhạy cảm vẫn có JWT/HMAC bảo vệ).',
    'Nên whitelist danh sách các origin được phép: tmastudy.io.vn, mytsa.netlify.app, localhost.');
}

fs.writeFileSync(path.join(root, 'scripts', 'comprehensive-audit.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('Xong! Tổng kết:');
console.log(`- CRITICAL: ${report.summary.critical}`);
console.log(`- HIGH: ${report.summary.high}`);
console.log(`- MEDIUM: ${report.summary.medium}`);
console.log(`- LOW: ${report.summary.low}`);

