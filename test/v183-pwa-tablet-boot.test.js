#!/usr/bin/env node
// test/v183-pwa-tablet-boot.test.js — Kiểm tra sửa lỗi PWA cài trực tiếp trên tablet nhiều lúc không mở được:
//   A. manifest.json: có id, orientation='any' (không khoá dọc trên tablet ngang), đủ icon PNG 192/512 hợp lệ.
//   B. sw.js: nâng cache v2, precache từng file an toàn (Promise.allSettled), có timeout chống treo Wi-Fi,
//      lọc response 5xx/redirected, Stale-While-Revalidate cho JS/CSS, offline fallback HTML có nút mở lại,
//      không chặn /api/* hay /sw.js, bảo vệ lỗi Chromium only-if-cached.
//   C. index.html & js/app.js: Google Fonts không chặn render, apple-touch-icon PNG 180x180,
//      watchdog khôi phục sau 8s nếu treo màn hình trắng, khôi phục khi resume từ bfcache/ngủ trên tablet.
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

console.log('\n[A] manifest.json & PNG icons');

test('manifest.json hợp lệ cho tablet: orientation=any, id="/", đủ icon PNG 192 & 512 tồn tại thật', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.strictEqual(m.id, '/');
  assert.strictEqual(m.start_url, '/');
  assert.strictEqual(m.orientation, 'any');
  assert.strictEqual(m.display, 'standalone');
  for (const sz of ['192x192', '512x512']) {
    const ic = m.icons.find(x => x.type === 'image/png' && x.sizes === sz);
    assert.ok(ic, 'thiếu icon PNG ' + sz);
    const full = path.join(ROOT, ic.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(full), 'không thấy file ' + ic.src);
    const buf = fs.readFileSync(full);
    assert.strictEqual(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', ic.src + ' không phải PNG hợp lệ');
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'icons/apple-touch-icon.png')), 'thiếu apple-touch-icon.png');
});

console.log('\n[B] Service Worker (sw.js)');

test('sw.js biên dịch sạch và có đủ cơ chế chống kẹt khi mở PWA trên tablet', () => {
  const sw = read('sw.js');
  new vm.Script(sw, { filename: 'sw.js' });
  assert.ok(sw.includes("xuezhongwen-shell-v2"), 'phải nâng tên cache để xoá cache cũ');
  assert.ok(sw.includes('Promise.allSettled'), 'precache từng file để 1 file lỗi không huỷ cả cache');
  assert.ok(sw.includes('fetchWithTimeout'), 'phải có timeout chống treo Wi-Fi tablet');
  assert.ok(sw.includes('!res.redirected'), 'không cache/trả về response redirected gây lỗi Safari/WebKit');
  assert.ok(sw.includes("req.cache === 'only-if-cached'"), 'tránh lỗi Chromium only-if-cached');
  assert.ok(sw.includes("url.pathname.startsWith('/api/')"), 'tuyệt đối không chặn /api/*');
  assert.ok(sw.includes("url.pathname === '/sw.js'"), 'không tự chặn /sw.js');
  assert.ok(sw.includes('offlineFallbackHtml'), 'phải có trang fallback offline thay vì Response.error() cho navigate');
});

console.log('\n[C] index.html & js/app.js');

test('index.html: Google Fonts không chặn render, có apple-touch-icon PNG và watchdog khôi phục', () => {
  const html = read('index.html');
  assert.ok(html.includes('href="/icons/apple-touch-icon.png"'), 'apple-touch-icon phải là PNG');
  assert.ok(/fonts\.googleapis\.com[^>]*media="print"\s+onload="this\.media='all'"/.test(html), 'Google Fonts không được chặn render');
  assert.ok(html.includes('id="boot-splash"'), 'phải có trạng thái mở app ngay lập tức');
  assert.ok(html.includes('window.__pwaResetAndReload'), 'phải có nút tự làm mới bộ nhớ đệm khi kẹt');
});

test('js/app.js: biên dịch sạch, đăng ký SW với updateViaCache:none và khôi phục khi pageshow/visibilitychange', () => {
  const app = read('js/app.js');
  new vm.Script(app, { filename: 'js/app.js' });
  assert.ok(app.includes("updateViaCache: 'none'"));
  assert.ok(app.includes('window.__appBooted = true'));
  assert.ok(app.includes('pwaEnsureAlive'));
  assert.ok(app.includes("'pageshow'"));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
