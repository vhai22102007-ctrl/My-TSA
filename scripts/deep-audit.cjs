const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
console.log('--- RUNNING DEEP AUDIT FOR TMA TSA PROJECT ---');

const findings = [];

function report(level, category, title, file, desc, suggestion) {
  findings.push({ level, category, title, file, desc, suggestion });
}

// 1. Check HTML script order and missing dependencies
console.log('1. Checking HTML dependencies...');
const htmlFiles = fs.readdirSync(root).filter(f => f.endsWith('.html'));

htmlFiles.forEach(file => {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  const scripts = [];
  const scriptRegex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = scriptRegex.exec(content)) !== null) {
    scripts.push(m[1]);
  }

  // Check if question-renderers is used without purify.min.js
  const hasRenderers = scripts.some(s => s.includes('question-renderers.js'));
  const hasPurify = scripts.some(s => s.includes('purify') || s.includes('DOMPurify'));
  if (hasRenderers && !hasPurify) {
    report('HIGH', 'Security / Rendering', 'Thiếu thư viện DOMPurify trước question-renderers.js', file,
      'File HTML có nhúng question-renderers.js nhưng không nhúng purify.min.js. Nếu không có DOMPurify, nội dung rich text / đề thi có thể bị lỗi hoặc mở ra nguy cơ XSS.',
      'Thêm <script src="js/vendor/purify.min.js"></script> trước question-renderers.js');
  }

  // Check viewport meta
  if (!content.includes('name="viewport"') && !content.includes("name='viewport'")) {
    report('MEDIUM', 'Mobile UX', 'Thiếu thẻ meta viewport', file,
      'Không tìm thấy thẻ <meta name="viewport" content="...">. Giao diện trên thiết bị di động có thể bị zoom nhỏ như trên desktop.',
      'Thêm <meta name="viewport" content="width=device-width, initial-scale=1.0"> vào <head>');
  }

  // Check charset meta
  if (!content.includes('charset="utf-8"') && !content.includes("charset='utf-8'") && !content.includes('charset=UTF-8')) {
    report('LOW', 'Encoding', 'Thiếu hoặc sai thẻ meta charset UTF-8', file,
      'Trang web có thể bị lỗi hiển thị tiếng Việt nếu web server không gửi đúng header Content-Type UTF-8.',
      'Thêm <meta charset="UTF-8"> ở đầu thẻ <head>');
  }
});

// 2. Kiểm tra exam-room.js (Interval, LocalStorage, Race Conditions)
console.log('2. Inspecting js/exam-room.js...');
const examRoomPath = path.join(root, 'js', 'exam-room.js');
if (fs.existsSync(examRoomPath)) {
  const code = fs.readFileSync(examRoomPath, 'utf8');
  
  // Kiểm tra clearInterval
  const setIntervals = (code.match(/setInterval\s*\(/g) || []).length;
  const clearIntervals = (code.match(/clearInterval\s*\(/g) || []).length;
  if (setIntervals > clearIntervals) {
    report('MEDIUM', 'Performance / Memory Leak', 'Khả năng rò rỉ Timer (setInterval không được clearInterval triệt để)', 'js/exam-room.js',
      `Tìm thấy ${setIntervals} lần gọi setInterval nhưng chỉ có ${clearIntervals} lần gọi clearInterval. Nếu thí sinh thoát phòng thi hoặc chuyển trang, timer ngầm có thể vẫn chạy gây tốn CPU và lỗi state.`,
      'Đảm bảo lưu timer ID vào biến và gọi clearInterval trong event beforeunload hoặc hàm cleanup/destroy phòng thi.');
  }

  // Kiểm tra localStorage quota exception handling
  if (code.includes('localStorage.setItem') && !code.includes('QuotaExceededError')) {
    report('LOW', 'Robustness', 'Chưa bắt lỗi QuotaExceededError khi lưu localStorage', 'js/exam-room.js',
      'Trên các trình duyệt di động hoặc chế độ ẩn danh (Safari Private Mode), localStorage có dung lượng hạn chế hoặc có thể ném exception khi đầy.',
      'Bọc các lời gọi localStorage.setItem trong try/catch để tránh crash cả app nếu bộ nhớ đầy.');
  }
}

// 3. Phân tích Code Bloat và Trùng lặp (CSS / JS)
console.log('3. Inspecting Code Bloat & Overrides...');
const selectCssPath = path.join(root, 'css', 'select-page.css');
if (fs.existsSync(selectCssPath)) {
  const css = fs.readFileSync(selectCssPath, 'utf8');
  // Check !important abuse
  const importantCount = (css.match(/!important/g) || []).length;
  if (importantCount > 100) {
    report('HIGH', 'Code Health / Đè nén CSS', `Lạm dụng quá nhiều !important (${importantCount} lần) trong CSS`, 'css/select-page.css',
      `Tập tin select-page.css có tới ${importantCount} khai báo !important. Đây là dấu hiệu của việc "đè nén code" - các style mới liên tục dùng !important để đè style cũ bị lỗi, khiến CSS ngày càng phình to (282 KB) và cực kỳ khó bảo trì.`,
      'Refactor lại CSS, xóa bỏ các selector thừa bị duplicate (như .lib-doc-pdf-icon, .course-card) và gỡ bỏ dần các !important không cần thiết.');
  }
}

const teacherJsPath = path.join(root, 'js', 'teacher-page.js');
if (fs.existsSync(teacherJsPath)) {
  const js = fs.readFileSync(teacherJsPath, 'utf8');
  const sizeKb = Math.round(js.length / 1024);
  report('MEDIUM', 'Architecture / Code Organization', `Tệp monolith teacher-page.js quá lớn (${sizeKb} KB, ~12.000 dòng)`, 'js/teacher-page.js',
    'Toàn bộ logic quản lý học sinh, ngân hàng câu hỏi, soạn thảo đề thi, chấm thi, xuất nhập Excel đều nằm dồn trong một file duy nhất. Khi xảy ra lỗi cú pháp hoặc runtime error ở một module nhỏ có thể làm tê liệt toàn bộ cổng giáo viên.',
    'Nên tách file này thành các module ES6 hoặc các file nhỏ theo tính năng: teacher-students.js, teacher-question-editor.js, teacher-materials.js, teacher-mock-admin.js.');
}

const selectJsPath = path.join(root, 'js', 'select-page.js');
if (fs.existsSync(selectJsPath)) {
  const js = fs.readFileSync(selectJsPath, 'utf8');
  const sizeKb = Math.round(js.length / 1024);
  report('MEDIUM', 'Architecture / Code Organization', `Tệp select-page.js quá lớn (${sizeKb} KB, ~8.000 dòng)`, 'js/select-page.js',
    'Trang chọn đề thi chứa khối lượng code JS và dữ liệu nhúng quá lớn, làm chậm thời gian tải trang ban đầu (Time to Interactive).',
    'Tách các phần render khóa học, tài liệu thư viện, và cây thư mục bài giảng ra các file độc lập.');
}

// 4. Kiểm tra Backend & Auth Security
console.log('4. Checking Auth & Security...');
const loginPath = path.join(root, 'login.html');
if (fs.existsSync(loginPath)) {
  const loginHtml = fs.readFileSync(loginPath, 'utf8');
  if (loginHtml.includes('localStorage.setItem("user"') || loginHtml.includes("localStorage.setItem('user'")) {
    report('HIGH', 'Security / Auth', 'Lưu trữ thông tin xác thực nhạy cảm trong localStorage', 'login.html',
      'Nếu lưu trữ mật khẩu đã hash hoặc token dài hạn trong localStorage mà không có cơ chế bảo vệ phù hợp, các cuộc tấn công XSS từ bên thứ ba (hoặc CDN script bị nhiễm) có thể đọc trộm phiên làm việc của học sinh/giáo viên.',
      'Khuyến nghị dùng Supabase Auth Session tiêu chuẩn kết hợp httpOnly cookies nếu có backend server, hoặc chỉ lưu access token ngắn hạn và refresh khi cần.');
  }
}

// 5. Kiểm tra tài nguyên và asset rác
console.log('5. Checking Orphan / Duplicate Assets...');
const badFolder = path.join(root, 'assets', 'TSA_PRACTICE_FULL_O1');
if (fs.existsSync(badFolder)) {
  const files = fs.readdirSync(badFolder);
  if (files.length === 0) {
    report('LOW', 'Cleanliness / File System', 'Thư mục rác rỗng assets/TSA_PRACTICE_FULL_O1', 'assets/TSA_PRACTICE_FULL_O1',
      'Thư mục này rỗng và có tên gần như trùng với TSA_PRACTICE_FULL_01 (chữ O in hoa thay vì số 0). Rất dễ gây nhầm lẫn khi dev tìm kiếm file hình ảnh minh họa đề thi.',
      'Xóa thư mục rỗng TSA_PRACTICE_FULL_O1 để tránh nhầm lẫn.');
  }
}

// 6. Kiểm tra các console.log trong production code
console.log('6. Checking console.log in core files...');
const coreJsFiles = ['js/exam-room.js', 'js/question-renderers.js', 'js/question-graders.js', 'js/ai-service.js'];
coreJsFiles.forEach(f => {
  const p = path.join(root, f);
  if (fs.existsSync(p)) {
    const c = fs.readFileSync(p, 'utf8');
    const logMatches = (c.match(/console\.log\s*\(/g) || []).length;
    if (logMatches > 20) {
      report('LOW', 'Code Cleanliness', `Còn quá nhiều console.log debug (${logMatches} lần)`, f,
        `Tập tin có ${logMatches} lệnh console.log. Việc ghi log liên tục trong quá trình làm bài thi hoặc render câu hỏi có thể làm chậm giao diện (đặc biệt khi mở F12) và làm lộ luồng xử lý nội bộ.`,
        'Bọc các lệnh console.log qua một logger flag (ví dụ: if (DEBUG) console.log(...)) hoặc gỡ bỏ trước khi deploy lên production.');
    }
  }
});

// Ghi kết quả
fs.writeFileSync(path.join(root, 'scripts', 'deep-audit-report.json'), JSON.stringify(findings, null, 2), 'utf8');
console.log(`\n=== DEEP AUDIT COMPLETED: ${findings.length} FINDINGS ===`);
findings.forEach((f, i) => {
  console.log(`[${f.level}] [${f.category}] ${f.title} (${f.file})`);
});

