const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
console.log('Target Root:', rootDir);

const results = {
  critical: [],
  high: [],
  medium: [],
  low: [],
  stats: {}
};

// 1. Kiểm tra folder naming anomaly
console.log('--- 1. Kiểm tra thư mục assets ---');
const assetsDir = path.join(rootDir, 'assets');
if (fs.existsSync(assetsDir)) {
  const assetFolders = fs.readdirSync(assetsDir);
  const tsaFolders = assetFolders.filter(f => f.toUpperCase().includes('TSA_PRACTICE'));
  console.log('TSA Practice folders found:', tsaFolders);
  if (tsaFolders.includes('TSA_PRACTICE_FULL_01') && tsaFolders.includes('TSA_PRACTICE_FULL_O1')) {
    results.high.push({
      title: 'Trùng lặp & Nhầm lẫn tên thư mục (01 số không vs O1 chữ O)',
      file: 'assets/TSA_PRACTICE_FULL_01 & assets/TSA_PRACTICE_FULL_O1',
      desc: 'Tồn tại đồng thời thư mục TSA_PRACTICE_FULL_01 (chữ số 0) và TSA_PRACTICE_FULL_O1 (chữ O in hoa). Nếu code frontend gọi nhầm đường dẫn sẽ bị 404 trên hosting Linux/Netlify/Cloudflare (vốn phân biệt chữ hoa/thường).'
    });
  }
}

// 2. Kiểm tra HTML broken links & scripts
console.log('--- 2. Kiểm tra HTML broken links & scripts ---');
const htmlFiles = fs.readdirSync(rootDir).filter(f => f.endsWith('.html'));
htmlFiles.forEach(file => {
  const filePath = path.join(rootDir, file);
  const content = fs.readFileSync(filePath, 'utf8');
  
  const scriptRegex = /<script\b[^>]*\bsrc=["']([^"']+)["']/gi;
  const linkRegex = /<link\b[^>]*\bhref=["']([^"']+)["']/gi;
  const imgRegex = /<img\b[^>]*\bsrc=["']([^"']+)["']/gi;
  
  let match;
  while ((match = scriptRegex.exec(content)) !== null) {
    checkRef(file, 'script', match[1]);
  }
  while ((match = linkRegex.exec(content)) !== null) {
    checkRef(file, 'link', match[1]);
  }
  while ((match = imgRegex.exec(content)) !== null) {
    checkRef(file, 'img', match[1]);
  }
});

function checkRef(htmlFile, tag, ref) {
  if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('//') || ref.startsWith('data:') || ref.startsWith('#') || ref.startsWith('javascript:')) return;
  const cleanRef = ref.split('?')[0].split('#')[0];
  const localPath = path.resolve(rootDir, cleanRef.startsWith('/') ? cleanRef.slice(1) : cleanRef);
  if (!fs.existsSync(localPath)) {
    results.high.push({
      title: `Broken reference in HTML (${tag})`,
      file: htmlFile,
      desc: `Tham chiếu tới file không tồn tại: "${ref}" (đường dẫn thực: ${localPath})`
    });
  }
}

// 3. Kiểm tra JSON files (malformed, escape, schema)
console.log('--- 3. Kiểm tra file JSON trong data/ và assets/ ---');
function scanJsonFiles(dir) {
  if (!fs.existsSync(dir)) return;
  const items = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      scanJsonFiles(fullPath);
    } else if (item.name.endsWith('.json')) {
      checkJsonFile(fullPath);
    }
  }
}

function checkJsonFile(filePath) {
  const relPath = path.relative(rootDir, filePath);
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    results.critical.push({
      title: 'Không thể đọc file JSON',
      file: relPath,
      desc: err.message
    });
    return;
  }

  // Check valid JSON
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    results.critical.push({
      title: 'Malformed JSON (Lỗi cú pháp JSON)',
      file: relPath,
      desc: err.message
    });
    return;
  }

  // Check rule AGENTS.md: \right carriage return bug in raw string
  // If in raw JSON text there is "\right" where \ is not escaped as "\\"
  // Specifically: regex for [^\\]\\right
  const unescapedRight = raw.match(/[^\\]\\right/g);
  if (unescapedRight) {
    results.high.push({
      title: 'Vi phạm quy tắc LaTeX AGENTS.md: lệnh \\right chưa escape đúng',
      file: relPath,
      desc: `Tìm thấy ${unescapedRight.length} chỗ xuất hiện unescaped '\\right' (dễ bị biến thành ký tự carriage return \\r).`
    });
  }
}

scanJsonFiles(path.join(rootDir, 'data'));
scanJsonFiles(path.join(rootDir, 'assets'));

// 4. Kiểm tra dung lượng file và code bloat
console.log('--- 4. Kiểm tra file sizes & Code Bloat ---');
const jsDir = path.join(rootDir, 'js');
const cssDir = path.join(rootDir, 'css');

function checkFileSizes(dir, ext) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(file => {
    if (file.endsWith(ext)) {
      const p = path.join(dir, file);
      const stat = fs.statSync(p);
      const kb = Math.round(stat.size / 1024);
      if (kb > 200) {
        results.medium.push({
          title: `File ${ext.toUpperCase()} dung lượng khổng lồ (${kb} KB)`,
          file: path.relative(rootDir, p),
          desc: `File nặng ${kb} KB. Việc load nguyên khối file JS/CSS hàng trăm KB mà không chia nhỏ hoặc nén minified sẽ chặn rendering (render-blocking) và tiêu tốn bộ nhớ di động.`
        });
      }
    }
  });
}
checkFileSizes(jsDir, '.js');
checkFileSizes(cssDir, '.css');

// 5. Kiểm tra Console.log, debugger, hardcoded sensitive tokens
console.log('--- 5. Kiểm tra mã nguồn JS (secrets, debugger, console) ---');
function checkJsFiles(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(file => {
    if (!file.endsWith('.js')) return;
    const p = path.join(dir, file);
    const content = fs.readFileSync(p, 'utf8');
    const rel = path.relative(rootDir, p);

    // check debugger
    if (/\bdebugger\b/.test(content)) {
      results.medium.push({
        title: 'Có chứa từ khóa "debugger"',
        file: rel,
        desc: 'Từ khóa debugger có thể làm dừng trang web nếu dev tools đang mở.'
      });
    }

    // check hardcoded service role or private keys
    if (/service_role|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g.test(content)) {
      // check if it's service role or public anon key
      if (content.includes('service_role')) {
        results.critical.push({
          title: 'Khả năng lộ Supabase Service Role Key trong client JS',
          file: rel,
          desc: 'Phát hiện chuỗi "service_role" trong code client. Service role key có quyền bypass toàn bộ RLS của cơ sở dữ liệu!'
        });
      }
    }

    // check eval
    if (/\beval\s*\(/.test(content)) {
      results.high.push({
        title: 'Sử dụng hàm eval() nguy hiểm',
        file: rel,
        desc: 'Sử dụng eval() trong mã nguồn dễ tạo lỗ hổng XSS và giảm hiệu năng do JS engine không tối ưu hóa được.'
      });
    }
  });
}
checkJsFiles(jsDir);

// 6. Kiểm tra Backend Cloudflare / Supabase
console.log('--- 6. Kiểm tra Backend Configs ---');
const wranglerPath = path.join(rootDir, 'wrangler.jsonc');
if (fs.existsSync(wranglerPath)) {
  const content = fs.readFileSync(wranglerPath, 'utf8');
  // check compatibility_date, route, kv, vars
  console.log('wrangler.jsonc exists');
}

const supabaseFn = path.join(rootDir, 'supabase', 'functions', 'tma-ai', 'index.ts');
if (fs.existsSync(supabaseFn)) {
  const content = fs.readFileSync(supabaseFn, 'utf8');
  if (content.includes('*') && content.includes('Access-Control-Allow-Origin')) {
    results.low.push({
      title: 'CORS Allow Origin wildcard (*)',
      file: 'supabase/functions/tma-ai/index.ts',
      desc: 'Edge function cho phép CORS "*". Cần kiểm tra xem có cần giới hạn domain sản xuất không.'
    });
  }
}

// Lưu báo cáo trung gian
fs.writeFileSync(path.join(__dirname, 'audit-results.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE AUDIT RUN. Total issues:', 
  results.critical.length + results.high.length + results.medium.length + results.low.length
);

