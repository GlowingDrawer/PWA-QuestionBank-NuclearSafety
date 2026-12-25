const VERSION = 'e431af44adfa';
// tools/build_bank.py 自动更新版本和离线资源清单。
const ASSET_HASHES = {
  "index.html": "713c9c0eec08eee56cd65d65cbdc54768d11d97e38a5e08c4c6ee3f95ca5f75c",
  "app.js": "05278443519e2a01915023638cbe4d134446ae6c7bf86be9c30553b5d6c54866",
  "styles.css": "8d84215b2fb19628e01ecc9b0fd5122b07b61a6f841076c0211d379a702d6658",
  "manifest.webmanifest": "0fde5bd3bddc19e65240c7be9d48dfdea195f2ff3c70fe3c809adef71da86aea",
  "icons/icon-180.png": "b9206ccdbb22922291873334e49096d2dcc876858ce12a3d283d4456b2839e60",
  "icons/icon-192.png": "2a9c3ae4a9c1114fa4b8cfc5010ec802ea514051666fa57620d7b9eb4cc7d4af",
  "icons/icon-512.png": "8c171ee153ce5ff9624066f1760de6a3661a49c6e125f7d8402c6fa15f3f0271",
  "icons/icon.svg": "730161c9e9e900bed9dbfc7eaffd19f358de83fc4eea52ee32fe18b3031d2f2e",
  "data/law.json": "80fb05c6b1c7dad792dbe2355732c42f1a1413d9f3dfd4eb5069643ef7205382",
  "data/general.json": "355e4f66f084df6ba9a27e0270d7cca2b2e9ecb90f7d19f53dc33a1a1de080e1",
  "data/practice.json": "31d06eb597a27417b91534171bab75ee3ce7ea1fc7d1df818cbe3e4d2555899d",
  "data/case.json": "6d7af481493dd122e5126fb1f7c2da8cb0c071b6d61a68cd2e4e3d3715f1e2db",
  "data/index.json": "e495021e69fcdcc729874509e75683049c3c804d0f3accb465ac7cd2efcac2ee"
};

// CacheStorage 是同源共享的，同一域名可以在多个子目录分别部署题库。
const SCOPE = self.registration.scope;
const PREFIX = 'nuclear-qbank:' + SCOPE + ':';
const CACHE = PREFIX + VERSION;
const SHELL = SCOPE + 'index.html';
const ASSETS = new Map(Object.entries(ASSET_HASHES).map(([file, hash]) => [SCOPE + file, hash]));

function ownsCache(name) {
  return name.startsWith(PREFIX) && /^[a-f0-9]{12}$/.test(name.slice(PREFIX.length));
}

// 与构建端保持一致，允许 Git 在 Windows 和发布服务器之间转换文本换行。
async function matchesRelease(url, response) {
  if (!response || response.status !== 200 || response.redirected) return false;
  const bytes = url.endsWith('.png') ? await response.clone().arrayBuffer()
    : new TextEncoder().encode((await response.clone().text()).replace(/\r\n/g, '\n'));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') === ASSETS.get(url);
}

async function download(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, { cache: 'reload', redirect: 'error', signal: controller.signal });
    if (!await matchesRelease(url, response)) throw new Error('离线资源版本不一致 ' + url);
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function installRelease() {
  if (!ASSETS.has(SHELL)) throw new Error('请先构建离线资源清单');
  const names = await caches.keys();
  const previous = names.reverse().find(name => ownsCache(name) && name !== CACHE);
  const old = previous && await caches.open(previous);
  // 先验证再写入。服务器只发布了一部分文件时，已有版本仍然可以整套使用。
  const entries = await Promise.all([...ASSETS.keys()].map(async url => {
    const cached = old && await old.match(url);
    const response = await matchesRelease(url, cached) ? cached : await download(url);
    return [url, response];
  }));
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
  } catch (error) {
    if (!names.includes(CACHE)) await caches.delete(CACHE);
    throw error;
  }
}

self.addEventListener('install', event => event.waitUntil(installRelease()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map(async name => {
      if (name === CACHE) return;
      if (ownsCache(name)) return caches.delete(name);
      // 旧版未区分部署目录。仅在内容完全归属本站时清理，保留其它站点的所有缓存。
      if (!/^nuclear-qbank-[a-f0-9]{10}$/.test(name)) return;
      const keys = await (await caches.open(name)).keys();
      if (keys.some(req => req.url === SHELL) && keys.some(req => req.url === SCOPE + 'data/index.json')
          && keys.every(req => ASSETS.has(assetURL(req.url)))) await caches.delete(name);
    }));
    await self.clients.claim();
  })());
});

function assetURL(url) {
  const u = new URL(url);
  const key = u.origin + u.pathname;
  return key === SCOPE ? SHELL : key;
}

async function serveAsset(url) {
  try {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url);
    if (cached) return cached;
    // 存储被回收后，仅补齐本版本的缺项。禁止混入另一版题库、登录页或错误页。
    const response = await download(url);
    await cache.put(url, response.clone()).catch(() => {});
    return response;
  } catch {
    if (url === SHELL) {
      return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>核安全题库</title>' +
        '<main style="margin:12vh auto;padding:24px;max-width:30em;font:1rem/1.7 system-ui">' +
        '<h1>离线文件不完整</h1><p>请联网后重新加载题库。</p><a href="./">重新加载</a></main></html>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response(null, { status: 503 });
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = assetURL(event.request.url);
  if (ASSETS.has(url)) event.respondWith(serveAsset(url));
});

// 新版本默认等待所有旧页面关闭。只有用户主动确认，且没有其它题库窗口时才提前启用。
self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port || !event.source || assetURL(event.source.url) !== SHELL) return;
  event.waitUntil((async () => {
    try {
      if (event.data === 'PREPARE_UPDATE' || event.data === 'APPLY_UPDATE') {
        const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        if (tabs.some(tab => tab.id !== event.source.id && assetURL(tab.url) === SHELL)) {
          return port.postMessage('other-window');
        }
        if (event.data === 'APPLY_UPDATE') {
          await self.skipWaiting();
          return port.postMessage('applying');
        }
      }
      if (['CHECK_CACHE', 'REPAIR_CACHE', 'PREPARE_UPDATE'].includes(event.data)) {
        const cache = await caches.open(CACHE);
        const keys = new Set((await cache.keys()).map(req => req.url));
        const missing = [...ASSETS.keys()].filter(url => !keys.has(url));
        if (missing.length && event.data === 'CHECK_CACHE') return port.postMessage('missing');
        await Promise.all(missing.map(async url => cache.put(url, await download(url))));
        return port.postMessage('ready');
      }
    } catch {
      port.postMessage('error');
    }
  })());
});
