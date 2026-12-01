// sw.js — Service Worker chống kẹt mở app trên tablet/điện thoại (PWA 学中文)
// - Tuyệt đối không chặn /api/* (giữ nguyên FSRS API, auth, và COOP/COEP WASM Optimizer)
// - Điều hướng HTML ('/' / navigate): Network-first có timeout 4s → tự lùi về cache (không treo màn hình trắng khi Wi-Fi tablet mới thức dậy)
// - Tài nguyên tĩnh (/js/*, /css/*, /icons/*, /manifest.json): Cache-first + cập nhật nền (Stale-While-Revalidate) để mở app tức thì thay vì đợi 50+ request nối tiếp
// - Không bao giờ cache hay trả về response lỗi (5xx) / redirected khi đã có bản cache hợp lệ
const CACHE_NAME = 'xuezhongwen-shell-v2';
const NAV_TIMEOUT_MS = 4000;
const ASSET_TIMEOUT_MS = 6000;

const SHELL_PRECACHE = [
  '/',
  '/manifest.json',
  '/icons/app-icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/css/styles.css',
  '/css/conversation-v155.css',
  '/css/design-guofeng.css',
  '/js/resilience.js',
  '/js/theme.js',
  '/js/auth.js',
  '/js/ui.js',
  '/js/nav.js',
  '/js/navigation.js',
  '/js/lesson.js',
  '/js/app.js',
];

function isCacheable(res) {
  return !!(res && res.ok && res.type === 'basic' && !res.redirected);
}

function fetchWithTimeout(req, ms) {
  if (typeof AbortController === 'undefined') return fetch(req);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return fetch(req, { signal: ctl.signal }).finally(() => clearTimeout(timer));
}

function offlineFallbackHtml() {
  return new Response(
    '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>学中文 · Đang mất kết nối</title>' +
    '<style>body{font-family:system-ui,-apple-system,sans-serif;background:#F7F3EA;color:#2c241b;display:flex;min-height:100vh;margin:0;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}' +
    '.box{max-width:380px;background:#fff;border:1px solid #e5dfd3;border-radius:16px;padding:24px;text-align:center;box-shadow:0 8px 28px rgba(0,0,0,.08)}' +
    'h1{font-size:1.15rem;margin:8px 0}p{font-size:.9rem;color:#6b5e50;line-height:1.5;margin:0 0 18px}' +
    'button{background:#B9382C;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:.95rem;font-weight:700;cursor:pointer;width:100%}</style></head>' +
    '<body><div class="box"><div style="font-size:2rem">📡</div><h1>Chưa kết nối được máy chủ</h1>' +
    '<p>Mạng trên thiết bị đang chập chờn hoặc chưa sẵn sàng. Hãy kiểm tra Wi-Fi/4G rồi bấm mở lại.</p>' +
    '<button onclick="location.reload()">🔄 Mở lại ứng dụng</button></div></body></html>',
    {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    }
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(
        SHELL_PRECACHE.map((u) => fetchWithTimeout(new Request(u, { cache: 'reload' }), 8000)
          .then((res) => (isCacheable(res) ? cache.put(u, res) : null))
          .catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Lỗi trình duyệt Chromium: request 'only-if-cached' với mode !== 'same-origin' sẽ ném TypeError nếu SW gọi fetch()
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // KHÔNG bao giờ can thiệp /api/* (giữ nguyên FSRS API, auth, và COOP/COEP WASM Optimizer)
  if (url.pathname.startsWith('/api/')) return;
  // Không chặn chính /sw.js để trình duyệt luôn kiểm tra bản cập nhật SW trực tiếp
  if (url.pathname === '/sw.js') return;

  const isNavigate = req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html';
  const isStaticAsset = url.pathname === '/manifest.json'
    || url.pathname.startsWith('/css/')
    || url.pathname.startsWith('/js/')
    || url.pathname.startsWith('/icons/');

  if (isNavigate) {
    // Điều hướng trang chính: Network-first có giới hạn 4 giây; nếu mạng treo / 5xx / redirect → mở ngay từ cache '/'
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const netRes = await fetchWithTimeout(req, NAV_TIMEOUT_MS);
        if (isCacheable(netRes)) {
          cache.put('/', netRes.clone()).catch(() => {});
          return netRes;
        }
        const cached = await cache.match('/');
        if (cached) return cached;
        // Safari/WebKit cấm trả về redirected response cho navigate từ SW nếu không sạch → thử trả netRes khi không redirected
        if (netRes && !netRes.redirected) return netRes;
      } catch (_) {
        const cached = await cache.match('/');
        if (cached) return cached;
      }
      return offlineFallbackHtml();
    })());
    return;
  }

  if (!isStaticAsset) return;

  // Tài nguyên tĩnh (/js, /css, /icons, /manifest.json): Stale-While-Revalidate
  // → Trả ngay bản cache để app mở tức thì trên tablet (không đợi 50+ request nối tiếp), đồng thời cập nhật ngầm cho lần mở sau.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    const revalidate = fetchWithTimeout(req, ASSET_TIMEOUT_MS)
      .then((res) => {
        if (isCacheable(res)) {
          cache.put(req, res.clone()).catch(() => {});
          return res;
        }
        return null;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(revalidate);
      return cached;
    }
    const fresh = await revalidate;
    if (fresh) return fresh;
    return Response.error();
  })());
});
