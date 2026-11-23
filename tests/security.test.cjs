const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const modules = process.env.TMA_SECURITY_TEST_MODULES || path.join(os.homedir(), '.codex', 'security-tools', 'tma', 'node_modules');
const { JSDOM } = require(path.join(modules, 'jsdom'));
const root = path.resolve(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

function workerFixture(role = 'teacher') {
  const writes = [];
  const calls = [];
  const sandbox = {
    Request, Response, Headers, URL, TextEncoder, TextDecoder, Uint8Array,
    crypto: webcrypto, console, structuredClone,
    caches: { default: { match: async () => undefined, put: async () => {} } },
    handleMockExamRequest: async () => null,
    fetch: async (url) => {
      calls.push(url);
      if (url.endsWith('/auth/v1/user')) {
        return Response.json(role === 'invalid' ? {} : { email: 'teacher@example.invalid' }, { status: role === 'invalid' ? 401 : 200 });
      }
      if (url.includes('/rest/v1/students')) return Response.json(role === 'teacher' ? [{ role: 'teacher' }] : []);
      throw new Error('Unexpected network request in test: ' + url);
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(source('cloudflare/r2-gateway/src/index.js')
    .replace(/^import[^\n]+\n/, '')
    .replace('export default {', 'globalThis.worker = {'), sandbox);
  const env = {
    SUPABASE_URL: 'https://auth.example.invalid', SUPABASE_ANON_KEY: 'test-public-key',
    PUBLIC_BASE_URL: 'https://assets.example.invalid',
    BUCKET: { put: async (key, body, metadata) => writes.push({ key, body, metadata }) }
  };
  return { writes, calls, env, run: request => sandbox.worker.fetch(request, env, { waitUntil: promise => promise.catch(() => {}) }) };
}

function uploadRequest(authorization, extra = {}) {
  return new Request('https://worker.example.invalid/', {
    method: 'POST', body: 'test image', ...extra,
    headers: { 'Content-Type': 'image/png', 'X-File-Path': 'questions/test', 'X-File-Name': 'image.png',
      ...(authorization ? { Authorization: 'Bearer ' + authorization } : {}), ...(extra.headers || {}) }
  });
}

test('legacy image headers cannot bypass authentication', async () => {
  for (const folder of ['questions/test', 'passages/test', 'data/exams']) {
    const fixture = workerFixture();
    const response = await fixture.run(uploadRequest('', { headers: { 'X-File-Path': folder } }));
    assert.equal(response.status, 401);
    assert.equal(fixture.writes.length, 0);
    assert.equal(fixture.calls.length, 0);
  }
});

test('invalid sessions and valid non-teachers cannot upload', async () => {
  for (const [role, status] of [['invalid', 401], ['student', 403]]) {
    const fixture = workerFixture(role);
    assert.equal((await fixture.run(uploadRequest('test-token'))).status, status);
    assert.equal(fixture.writes.length, 0);
  }
});

test('teacher upload keeps encoded Vietnamese paths and file contents', async () => {
  const fixture = workerFixture();
  const response = await fixture.run(uploadRequest('test-token', { headers: { 'X-File-Path': encodeURIComponent('questions/Đề thi') } }));
  assert.equal(response.status, 200);
  assert.equal(fixture.writes[0].key, 'questions/Đề thi/image.png');
  assert.equal(new TextDecoder().decode(fixture.writes[0].body), 'test image');
});

test('malformed encoded headers and disallowed paths do not write objects', async () => {
  for (const folder of ['%', 'private/test']) {
    const fixture = workerFixture();
    assert.equal((await fixture.run(uploadRequest('test-token', { headers: { 'X-File-Path': folder } }))).status, 400);
    assert.equal(fixture.writes.length, 0);
  }
});

test('actual upload size is enforced without trusting Content-Length', async () => {
  const fixture = workerFixture();
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(14 * 1024 * 1024));
    controller.enqueue(new Uint8Array(1));
    controller.close();
  } });
  const response = await fixture.run(uploadRequest('test-token', { body: stream, duplex: 'half', headers: { 'Content-Length': '1' } }));
  assert.equal(response.status, 413);
  assert.equal(fixture.writes.length, 0);
});

test('AI health remains teacher-only and rejects invalid JSON values', async () => {
  const fixture = workerFixture();
  const request = (body, authorized = true) => new Request('https://worker.example.invalid/ai', {
    method: 'POST', body, headers: { 'Content-Type': 'application/json', ...(authorized ? { Authorization: 'Bearer test-token' } : {}) }
  });
  assert.equal((await fixture.run(request('{"action":"health"}', false))).status, 401);
  const health = await fixture.run(request('{"action":"health"}'));
  assert.equal(health.status, 200);
  assert.equal((await health.json()).configured, false);
  for (const value of ['null', '[]', '{']) assert.equal((await fixture.run(request(value))).status, 400);
});

function browserFixture(t, { purify = true, html = '' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', { url: 'https://tests.example.invalid/', runScripts: 'dangerously' });
  t.after(() => dom.window.close());
  dom.window.fetch = async () => { throw new Error('Real network disabled in tests'); };
  if (purify) dom.window.eval(source('js/vendor/dompurify-3.4.17.min.js'));
  dom.window.eval(source('js/question-renderers.js'));
  return dom.window;
}

function assertNoActiveMarkup(node) {
  assert.equal(node.querySelectorAll('script,style,iframe,object,embed,form,base').length, 0);
  for (const element of node.querySelectorAll('*')) {
    for (const attribute of element.attributes) {
      assert.ok(!/^on/i.test(attribute.name), attribute.name + ' survived sanitization');
      assert.ok(!/^(?:javascript|vbscript):/i.test(attribute.value.replace(/[\u0000-\u0020]/g, '')), 'executable URL survived');
    }
  }
}

test('HTML sanitizer removes event handlers, executable URLs, frames and page styles', t => {
  const window = browserFixture(t);
  const payloads = [
    '<img src=x onerror=window.__xss=1><svg onload="window.__xss=1"></svg>',
    '<a href="java&#x73;cript:window.__xss=1">click</a>',
    '<iframe srcdoc="<script>window.__xss=1</script>"></iframe><style>body{display:none}</style>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--><img src=x onerror=window.__xss=1>">'
  ];
  for (const html of payloads) {
    const container = window.document.createElement('div');
    container.innerHTML = window.TMASanitizeHTML(html);
    window.document.body.append(container);
    assertNoActiveMarkup(container);
    assert.equal(window.__xss, undefined);
    container.remove();
  }
});

test('safe formatting, LaTeX and SVG diagrams survive sanitization', t => {
  const window = browserFixture(t);
  const latex = '\\(\\frac{1}{2}\\)';
  const container = window.document.createElement('div');
  container.innerHTML = window.TMASanitizeHTML('<p><strong>Toán</strong> ' + latex + '</p><img src="https://assets.example.invalid/a.png" style="width:50%"><svg viewBox="0 0 20 20"><path d="M0 0L10 10" stroke="red"/></svg>');
  assert.equal(container.querySelector('strong').textContent, 'Toán');
  assert.ok(container.textContent.includes(latex));
  assert.equal(container.querySelector('img').style.width, '50%');
  assert.ok(container.querySelector('svg path'));
});

test('missing sanitizer fails closed and unknown question types remain text', t => {
  const window = browserFixture(t, { purify: false });
  const body = window.document.createElement('div');
  const answers = window.document.createElement('div');
  body.innerHTML = window.TMASanitizeHTML('<img src=x onerror=window.__xss=1>');
  assert.equal(body.querySelector('img'), null);
  for (const question_type of ['<img src=x onerror=window.__xss=1>', '__proto__', 'constructor']) {
    window.renderQuestionTo({ question_no: 1, question_type, question: 'Question' }, null, null, body, answers);
    assert.equal(answers.querySelector('img'), null);
    assert.ok(answers.textContent.includes(question_type));
  }
});

function questionBankFixture(t) {
  const window = browserFixture(t, { html: '<div id="question-form"></div><div id="preview-area"></div><div id="list-view"></div><div id="editor-view"></div>' });
  const addEventListener = window.addEventListener.bind(window);
  window.addEventListener = (name, ...args) => { if (name !== 'DOMContentLoaded') addEventListener(name, ...args); };
  window.localStorage.setItem('teacherInfo', JSON.stringify({ role: 'teacher', token: 'test-token' }));
  const hook = 'window.__bankTest = { setState: function(value, subject, group, index) { examObj = value; selectedSubject = subject; selectedGroupId = group; selectedQuestionIdx = index; }, loadQuestionToEditor: loadQuestionToEditor, renderPassageOnlyForm: renderPassageOnlyForm };';
  window.eval(source('js/question-bank-page.js').replace(/\}\)\(\);\s*$/, hook + '\n})();'));
  return window;
}

test('question editor preserves raw input without textarea or attribute breakout', t => {
  const window = questionBankFixture(t);
  const payload = '</textarea><img id="injected" src=x onerror=window.__xss=1>';
  const option = '\" autofocus onfocus=window.__xss=1 x=\"';
  const question = { question_no: 1, question_type: 'single_choice', question: payload, explanation: payload, topic: option,
    options: [{ key: 'A', text: option }, { key: 'B', text: 'B' }, { key: 'C', text: 'C' }, { key: 'D', text: 'D' }], correct_answer: 'A' };
  window.__bankTest.setState({ sections: [{ section_id: 'math', questions: [question] }] }, 'math', null, 0);
  window.__bankTest.loadQuestionToEditor(question);
  const form = window.document.getElementById('question-form');
  assert.equal(form.querySelector('#injected'), null);
  assert.equal(form.querySelector('#q-text').value, payload);
  assert.equal(form.querySelector('#q-explanation').value, payload);
  assert.equal(form.querySelector('#opt-A').value, option);
  assert.equal(form.querySelector('#opt-A').hasAttribute('autofocus'), false);
  assertNoActiveMarkup(window.document.getElementById('preview-area'));
});

test('passage names, source text and IDs cannot become editor scripts', t => {
  const window = questionBankFixture(t);
  const id = "g');window.__xss=1;//";
  const group = { group_id: id, title: '<img id="bad-title" src=x onerror=window.__xss=1>', passage: '</textarea><img id="bad-passage" src=x onerror=window.__xss=1>', questions: [] };
  window.__bankTest.setState({ sections: [{ section_id: 'reading', groups: [group] }] }, 'reading', id, null);
  window.__bankTest.renderPassageOnlyForm(group);
  const form = window.document.getElementById('question-form');
  assert.equal(form.querySelector('#bad-title,#bad-passage'), null);
  assert.equal(form.querySelector('#g-title').value, group.title);
  assert.equal(form.querySelector('#g-passage').value, group.passage);
  let selected;
  window.togglePassageCollapse = value => { selected = value; };
  form.querySelector('.passage-collapse-header').click();
  assert.equal(selected, id);
  assert.equal(window.__xss, undefined);
});

test('comment author names are data rather than JavaScript arguments', t => {
  const window = browserFixture(t);
  const code = source('js/select-page.js');
  const escape = code.match(/function esc\(str\) \{[\s\S]*?\n      \}/)[0];
  const render = code.slice(code.indexOf('function renderSingleComment('), code.indexOf('\n        let html = "";', code.indexOf('function renderSingleComment(')));
  window.eval(escape + '\nvar studentEmail="other@example.invalid"; function getRelativeTime(){return "now";}\n' + render + '\nwindow.__renderComment=renderSingleComment;');
  const name = "O'Connor');window.__xss=1;//";
  const row = { id: 'comment-1', user_name: name, user_email: 'student@example.invalid', parsedText: '<img src=x onerror=window.__xss=1>', created_at: new Date().toISOString() };
  window.document.body.innerHTML = window.__renderComment(row);
  let received;
  window.showReplyInput = (id, author) => { received = { id, author }; };
  window.document.querySelector('button').click();
  assert.deepEqual(received, { id: 'comment-1', author: name });
  assert.equal(window.document.querySelector('img'), null);
  assert.equal(window.__xss, undefined);
});

test('AI removes old browser keys and uses the authenticated gateway only', async t => {
  const window = browserFixture(t);
  window.localStorage.setItem('tma_gemini_api_key', 'old-browser-key');
  window.localStorage.setItem('tma_gemini_model', 'old-model');
  window.TMA_AI_CONFIG = { endpoint: 'https://worker.example.invalid/ai' };
  window.supabaseClient = { auth: { getSession: async () => ({ data: { session: { access_token: 'teacher-jwt' } } }) } };
  const calls = [];
  window.fetch = async (url, options) => { calls.push({ url, options }); return Response.json({ ok: true }); };
  window.eval(source('js/ai-service.js'));
  await window.TMA_AI.generate({ contents: [{ parts: [{ text: 'Test' }] }] });
  assert.equal(window.localStorage.getItem('tma_gemini_api_key'), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, window.TMA_AI_CONFIG.endpoint);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer teacher-jwt');
});

test('updated SheetJS still reads and writes candidate spreadsheets', t => {
  const window = browserFixture(t);
  window.eval(source('js/vendor/xlsx-0.20.3.min.js'));
  assert.equal(window.XLSX.version, '0.20.3');
  const rows = [['Họ và tên', 'Số điện thoại'], ['Nguyễn Văn A', '0901234567']];
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.aoa_to_sheet(rows), 'Candidates');
  const bytes = window.XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  const parsed = window.XLSX.read(bytes, { type: 'array' });
  const actual = window.XLSX.utils.sheet_to_json(parsed.Sheets.Candidates, { header: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), rows);
});

test('exam portal accepts messages only from its own same-origin exam frame', t => {
  const ids = ['lobby-ui', 'loading-ui', 'code-form', 'code-input', 'submit-btn', 'error-msg', 'phone-entry-panel', 'exam-select-panel', 'exam-option-list', 'exam-select-back'];
  const window = browserFixture(t, { html: ids.map(id => '<div id="' + id + '"></div>').join('') + '<iframe id="portal-iframe"></iframe>' });
  let exits = 0;
  window.document.exitFullscreen = async () => { exits++; };
  window.eval(source('js/exam-page.js'));
  const frame = window.document.getElementById('portal-iframe');
  function message(origin, sender) {
    window.dispatchEvent(new window.MessageEvent('message', { origin, source: sender, data: { type: 'tsa-exam-exit' } }));
  }
  message('https://attacker.example.invalid', frame.contentWindow);
  message(window.location.origin, window);
  assert.equal(exits, 0);
  message(window.location.origin, frame.contentWindow);
  assert.equal(exits, 1);
});

test('teacher portal does not grant access when verification fails', async () => {
  const code = source('js/teacher-page.js');
  const block = code.slice(code.indexOf('// Khởi tạo Supabase Client'), code.indexOf('      var QUESTION_TYPES ='));
  for (const sdkAvailable of [true, false]) {
    let initCalls = 0;
    const classes = new Set(['authenticated']);
    const chain = { select() { return this; }, eq() { return this; }, maybeSingle: async () => { throw new Error('Network unavailable'); } };
    const window = { SUPABASE_CONFIG: { url: 'https://auth.example.invalid', anonKey: 'test-key' },
      isTeacherAuthenticated: true, runTeacherInit: () => initCalls++, location: { href: '' } };
    const sandbox = { window, console: { error() {} }, localStorage: { getItem: () => JSON.stringify({ token: 'test-token', email: 'teacher@example.invalid' }), removeItem() {} },
      document: { body: { classList: { add: value => classes.add(value), remove: value => classes.delete(value) } } } };
    if (sdkAvailable) sandbox.supabase = { createClient: () => ({ from: () => chain }) };
    vm.createContext(sandbox);
    vm.runInContext(block, sandbox);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(window.isTeacherAuthenticated, false);
    assert.equal(classes.has('authenticated'), false);
    assert.equal(initCalls, 0);
    assert.equal(window.location.href, 'login.html#teacher');
  }
});

test('pages using question renderers include the pinned local sanitizer', () => {
  for (const file of fs.readdirSync(root).filter(name => name.endsWith('.html'))) {
    const html = source(file);
    assert.ok(!html.includes('dompurify/3.0.8') && !html.includes('xlsx@0.18.5'), file);
    if (html.includes('src="js/question-renderers.js')) assert.ok(html.includes('js/vendor/dompurify-3.4.17.min.js'), file);
  }
});
