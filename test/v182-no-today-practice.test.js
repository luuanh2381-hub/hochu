#!/usr/bin/env node
// test/v182-no-today-practice.test.js — Xác nhận đã loại bỏ hoàn toàn luyện bổ sung trong "Hôm nay học":
//   A. Tab "Hôm nay học" (js/lesson.js): không còn khối nút Luyện từng kỹ năng / Chỉ chạm chọn / tuỳ chọn "chỉ luyện bổ sung" / Sắp xếp câu.
//   B. Chỉ giữ 2 chế độ ôn chính thức theo lịch FSRS (Theo lịch FSRS + Học từ mới).
//   C. Phiên "Bắt đầu học" (js/review.js): thuần thẻ FSRS chính thức — không chèn extra/order/tone/match, từ mới xem xong đi thẳng sang thẻ FSRS, trả lời sai không chèn câu 'redo' bổ sung, khôi phục phiên cũ lọc sạch câu bổ sung.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✅ ' + name); }
  catch (e) { failed++; console.log('  ❌ ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n     ') : e)); }
}

console.log('\n[A] Tab "Hôm nay học" (js/lesson.js)');

test('renderToday() và renderTodayPanel() không còn nút/mục luyện bổ sung', () => {
  const store = {};
  const ctx = {
    currentTab: 'today',
    isLoggedIn: () => true,
    progressState: { ui: { unlimitedStudy: false, dailyReviewLimit: 50, dailyNewLimit: 10, newOnlyAfterDue: true } },
    rvManualRating: () => false,
    rvSentenceCountSetting: () => 'all',
    escapeHtml: (s) => String(s == null ? '' : s),
    escapeJsAttr: (s) => String(s == null ? '' : s),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    WORDS: [],
    Date, Math, Number, String, Array, Object, JSON,
  };
  vm.createContext(ctx);
  vm.runInContext(read('js/lesson.js'), ctx);

  const todayHtml = vm.runInContext('renderToday()', ctx);
  assert.ok(!todayHtml.includes('chỉ luyện bổ sung'), 'không còn option 0 (chỉ luyện bổ sung)');
  assert.ok(!todayHtml.includes('value="0"'), 'dropdown số thẻ mỗi buổi không còn giá trị 0');

  const sample = {
    ok: true, hasScope: true, dueCount: 5, dueInScope: 5, newInCurrentLesson: 3, currentLesson: 2, weakCount: 1,
    blockedByBacklog: false, totalDue: 5,
    breakdown: { knownWords: 20, due: 5, reinforce: 2, weakSkill: 4, delayed: 2, overlap: { weakAndDue: 0, reinforceAndDue: 0 }, uniqueWords: 10, delayedAfterDays: 7 },
    progress: { officialAnswers: 3, practiceAnswers: 0, durationSeconds: 120 },
    daily: { reviewLimit: 50, newLimit: 10, unlimited: false, reviewToday: 3, newToday: 0 },
    memory: null,
  };
  const panelHtml = vm.runInContext(`renderTodayPanel(${JSON.stringify(sample)})`, ctx);
  assert.ok(panelHtml.includes("startStudyMode('due')"), 'giữ chế độ ôn FSRS đến hạn');
  assert.ok(panelHtml.includes("startStudyMode('new')"), 'giữ chế độ học từ mới FSRS');
  for (const removed of [
    'Luyện từng kỹ năng',
    'Luyện bổ sung',
    'Chỉ chạm chọn',
    'skStartPractice(',
    'rvStartMatchDrill(',
    'rvSetOrderPerSession(',
    'rvSetTypedEnabled(',
  ]) {
    assert.ok(!panelHtml.includes(removed), 'renderTodayPanel không được còn: ' + removed);
  }

  const emptyHtml = vm.runInContext(`renderTodayPanel(${JSON.stringify(Object.assign({}, sample, { dueCount: 0, dueInScope: 0, newInCurrentLesson: 0 }))})`, ctx);
  assert.ok(!emptyHtml.includes('luyện bổ sung'), 'màn hình hết thẻ không còn nhắc luyện bổ sung');
});

console.log('\n[B] Phiên học "Hôm nay học" (js/review.js) thuần FSRS');

test('js/review.js: startStudySession không chèn extra/order/tone/match, rvIntroDone đi thẳng thẻ FSRS, sai không chèn redo', () => {
  const src = read('js/review.js');
  const startFn = src.slice(src.indexOf('async function startStudySession'), src.indexOf('async function rvRelearnFromStart'));
  for (const bad of ['rvAddExtras(', 'rvInsertOrderSentence(', 'rvInsertToneRecognition(', 'rvInsertMatch(']) {
    assert.ok(!startFn.includes(bad), 'startStudySession không được gọi ' + bad);
  }
  assert.ok(startFn.includes('.filter(rvIsOfficialItem)'), 'khôi phục phiên cũ phải lọc bỏ câu luyện bổ sung');

  const introFn = src.slice(src.indexOf('function rvIntroDone()'), src.indexOf('function rvClearCountdown()'));
  assert.ok(!introFn.includes("type: 'check'"), 'rvIntroDone không được chuyển từ mới thành câu check bổ sung');
  assert.ok(introFn.includes("type: 'new'") && introFn.includes('introExposurePending: true'));

  const advFn = src.slice(src.indexOf('function rvAdvanceQueue()'), src.indexOf('async function rvFetchWeakWords'));
  assert.ok(!advFn.includes("type: 'redo'"), 'rvAdvanceQueue không được tự chèn câu redo bổ sung khi trả lời sai');

  const startHtmlFn = src.slice(src.indexOf('function rvStartHtml()'), src.indexOf('function rvSummaryHtml()'));
  assert.ok(!startHtmlFn.includes('rvStartWeakPractice()'), 'màn bắt đầu không còn nút luyện bổ sung');
  assert.ok(!startHtmlFn.includes('chỉ còn câu luyện bổ sung'));

  const summaryHtmlFn = src.slice(src.indexOf('function rvSummaryHtml()'), src.indexOf('function renderReview()'));
  assert.ok(!summaryHtmlFn.includes('rvStartRedoWrong()'), 'tổng kết không còn nút luyện lại câu sai bổ sung');
});

test('rvSentenceCountSetting không trả về 0 (không cho tắt thẻ FSRS)', () => {
  const src = read('js/review.js');
  const a = src.indexOf('function rvSentenceCountSetting()');
  const b = src.indexOf('// Chỉ tự chọn rating');
  const store = { rvSessionCardsV2: '0' };
  const ctx = {
    rvLsGet: (k) => (k in store ? store[k] : null),
    rvLsSet: (k, v) => { store[k] = String(v); },
    parseInt, Number, Math, String, Infinity,
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(a, b), ctx);
  assert.strictEqual(vm.runInContext('rvSentenceCountSetting()', ctx), 'all');
  vm.runInContext('rvSetSentenceCount(0)', ctx);
  assert.strictEqual(store.rvSessionCardsV2, 'all');
  vm.runInContext('rvSetSentenceCount(6)', ctx);
  assert.strictEqual(vm.runInContext('rvSentenceCountSetting()', ctx), 6);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
