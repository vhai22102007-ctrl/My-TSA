const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const modules = process.env.TMA_SECURITY_TEST_MODULES || path.join(os.homedir(), '.codex', 'security-tools', 'tma', 'node_modules');
const acorn = require(path.join(modules, 'acorn'));
const postcss = require(path.join(modules, 'postcss'));
const { JSDOM } = require(path.join(modules, 'jsdom'));
const root = path.resolve(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8');

function findFunctions(file, name) {
  const code = source(file);
  const found = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id.name === name) found.push(code.slice(node.start, node.end));
    for (const [key, value] of Object.entries(node)) {
      if (['start', 'end'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(acorn.parse(code, { ecmaVersion: 'latest' }));
  return found;
}

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

test('course loading preserves lesson order, typed IDs and enrollments', async () => {
  const courses = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 1, title: 'Number' }, { id: '1', title: 'Text' }, { id: '__proto__', title: 'Named ID' }];
  const lessons = [
    { id: 'a1', course_id: 'a' }, { id: 'b1', course_id: 'b' }, { id: 'a2', course_id: 'a' },
    { id: 'numeric', course_id: 1 }, { id: 'textual', course_id: '1' }, { id: 'named', course_id: '__proto__' }
  ];
  const requests = [];
  const datasets = { courses, lessons, enrollments: [{ course_id: 'b' }] };
  const sandbox = { console, sessionStorage: storage(), localStorage: storage(),
    studentInfo: { email: 'test@example.invalid', username: 'test' }, MOCK_COURSES_DEFAULTS: [],
    COURSES_DATA: [], enrolledCourseIds: [], seedSupabaseDatabase: async () => assert.fail('unexpected seed'),
    supabaseClient: { from(table) {
      requests.push(table);
      return { select() { return this; }, order() { return this; }, eq() { return this; },
        then(resolve, reject) { return Promise.resolve({ data: datasets[table], error: null }).then(resolve, reject); } };
    } }
  };
  vm.createContext(sandbox);
  vm.runInContext(findFunctions('js/select-page.js', 'loadCoursesAndEnrollments')[0], sandbox);
  await sandbox.loadCoursesAndEnrollments();
  const actual = JSON.parse(JSON.stringify(sandbox.COURSES_DATA));
  assert.deepEqual(actual.map(course => course.lessons.map(lesson => lesson.id)), [['a1', 'a2'], ['b1'], ['numeric'], ['textual'], ['named']]);
  assert.deepEqual([...sandbox.enrolledCourseIds], ['b']);
  assert.deepEqual(requests, ['courses', 'lessons', 'enrollments']);
  await sandbox.loadCoursesAndEnrollments();
  assert.equal(requests.length, 3, 'cached loading must not repeat database reads');
});

test('student cards render with one student query and no unused enrollment query', async t => {
  const dom = new JSDOM('<div id="approved-students-grid"></div>');
  t.after(() => dom.window.close());
  const requests = [];
  const students = [{ name: 'Nguyễn Văn A', email: 'a@example.invalid' }, { name: 'Trần Thị B', email: 'b@example.invalid' }];
  const window = { supabaseClient: { from(table) {
    requests.push(table);
    assert.equal(table, 'students');
    return { select: async () => ({ data: students, error: null }) };
  } } };
  const sandbox = { window, document: dom.window.document, console, localStorage: storage(), approvedStudents: [] };
  vm.createContext(sandbox);
  for (const name of ['esc', 'loadStudents', 'renderStudents']) vm.runInContext(findFunctions('js/teacher-page.js', name)[0], sandbox);
  await sandbox.renderStudents();
  assert.deepEqual(requests, ['students']);
  assert.equal(dom.window.document.querySelectorAll('.student-card').length, 2);
  assert.ok(dom.window.document.body.textContent.includes('Nguyễn Văn A'));
  assert.ok(dom.window.document.body.textContent.includes('Trần Thị B'));
});

test('history grouping and exam labels retain the active date format', () => {
  const sandbox = {};
  vm.createContext(sandbox);
  for (const name of ['getGroupDateKey', 'getExamCategoryLabel']) {
    const functions = findFunctions('js/select-page.js', name);
    assert.equal(functions.length, 1);
    vm.runInContext(functions[0], sandbox);
  }
  assert.equal(sandbox.getGroupDateKey('2026-11-05T12:00:00'), '05/11/2026');
  assert.equal(sandbox.getGroupDateKey('invalid'), 'Không rõ ngày');
  for (const [code, expected] of [['TMA001', 'TSA'], ['hsa_01', 'HSA'], ['THPT_01', 'THPTQG'], ['', 'Luyện tập']]) {
    assert.equal(sandbox.getExamCategoryLabel(code), expected);
  }
});

test('sidebar toggle still persists its state', t => {
  const dom = new JSDOM('<div class="teacher-shell"></div>');
  t.after(() => dom.window.close());
  const localStorage = storage();
  const sandbox = { document: dom.window.document, localStorage };
  vm.createContext(sandbox);
  const functions = findFunctions('js/teacher-page.js', 'toggleSidebar');
  assert.equal(functions.length, 1);
  vm.runInContext(functions[0], sandbox);
  sandbox.toggleSidebar();
  assert.equal(localStorage.getItem('tma_teacher_sidebar_collapsed'), 'true');
  sandbox.toggleSidebar();
  assert.equal(localStorage.getItem('tma_teacher_sidebar_collapsed'), 'false');
});

test('optimized stylesheets parse without malformed rules', () => {
  for (const file of fs.readdirSync(path.join(root, 'css')).filter(name => name.endsWith('.css'))) {
    assert.doesNotThrow(() => postcss.parse(source('css/' + file), { from: file }));
  }
});
