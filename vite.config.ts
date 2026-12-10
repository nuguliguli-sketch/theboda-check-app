import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

// public/ 폴더에서 그대로 복사되는 파일 — 오프라인 저장 목록에 같이 넣는다.
const PUBLIC_FILES = ['manifest.webmanifest', 'theboda-logo.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

/**
 * 오프라인 저장소 이름 — 더보다 것만(같은 주소의 다른 앱 저장소와 섞이지 않게, 지울 때도 이 이름만 지운다).
 * main.tsx 는 이 이름을 쓰지 않는다(서비스 워커 안에서만).
 */
const CACHE_PREFIX = 'theboda-check-app-';
const EXTRA_CACHE = 'theboda-check-extra';

/**
 * 보안 규칙(CSP) 메타 태그 — 바깥 스크립트·바깥 연결 0(서버 기능 없음). 사진·도면은 이 기기 안(blob:)에서만.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'theboda-check-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const dev = !!ctx.server;
        const policy = [
          "default-src 'self'",
          "script-src 'self' 'wasm-unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' blob: data:",
          "media-src 'self' blob: data:",
          "font-src 'self' data:",
          ["connect-src 'self'", ...(dev ? ['ws:'] : [])].join(' '),
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ');
        // 글자 인코딩 바로 다음(스크립트보다 앞)에
        return html.replace(/(<meta charset="utf-8">)/i, `$1\n<meta http-equiv="Content-Security-Policy" content="${policy}">`);
      },
    },
  };
}

/**
 * PDF 도면용 pdf.js 부품(글꼴·cMap·wasm·색 정보)을 바깥 CDN 대신 앱 안 `pdfjs/` 에 둔다.
 * 개발 서버에서는 node_modules 에서 바로 주고, 빌드 때는 dist/pdfjs/ 로 복사한다.
 */
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
function pdfjsAssets(): Plugin {
  const root = resolve('node_modules/pdfjs-dist');
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  return {
    name: 'theboda-check-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        const [dir] = rel.split('/');
        if (!PDFJS_DIRS.includes(dir) || rel.includes('..')) return next();
        try {
          const body = readFileSync(join(root, rel));
          res.setHeader('content-type', extname(rel) === '.wasm' ? 'application/wasm' : 'application/octet-stream');
          res.end(body);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const dir of PDFJS_DIRS)
        for (const file of walk(join(root, dir))) {
          const rel = file.slice(root.length + 1).replace(/\\/g, '/');
          this.emitFile({ type: 'asset', fileName: `pdfjs/${rel}`, source: readFileSync(file) });
        }
    },
  };
}

/**
 * 오프라인용 서비스 워커(sw.js)를 빌드 결과에 맞춰 만든다.
 * - 앱 파일은 처음 열 때 모두 저장해 두고, 인터넷이 없어도 저장본으로 연다.
 * - pdf.js 부품은 크므로 처음에 다 받지 않고, 쓸 때 받아 저장해 둔다.
 * - 새 버전은 사용자가 「다시 열기」를 눌렀을 때만 바뀐다(입력 중 갑자기 새로고침되지 않게).
 * - 다른 주소 요청은 건드리지 않는다.
 */
function serviceWorker(): Plugin {
  return {
    name: 'theboda-check-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'sw.js');
      const precache = built.filter((f) => !f.startsWith('pdfjs/'));
      // index.html 은 이 단계 뒤에 만들어지므로 직접 넣는다
      const assets = Array.from(new Set(['./', './index.html', ...precache.map((f) => './' + f), ...PUBLIC_FILES.map((f) => './' + f)]));
      const hash = createHash('sha256');
      for (const name of built.sort()) {
        const item = bundle[name];
        hash.update(name);
        hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      for (const f of PUBLIC_FILES) hash.update(readFileSync(resolve('public', f)));
      const version = hash.digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, assets) });
    },
  };
}

function swSource(version: string, assets: string[]): string {
  return `// 자동 생성 파일 — vite.config.ts 의 serviceWorker() 가 만든다.
const VERSION = ${JSON.stringify(version)};
const PREFIX = ${JSON.stringify(CACHE_PREFIX)};
const CACHE = PREFIX + VERSION;
const EXTRA_CACHE = ${JSON.stringify(EXTRA_CACHE)};
const ASSETS = ${JSON.stringify(assets)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // 이 앱의 옛 판 저장본만 지운다(같은 주소의 다른 앱 저장소는 건드리지 않는다)
    await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const opts = { ignoreSearch: true, ignoreVary: true };
      const hit = (await caches.match(req, opts)) || (await caches.match('./', opts)) || (await caches.match('./index.html', opts));
      return hit || fetch(req);
    })());
    return;
  }
  // pdf.js 부품: 쓸 때 받아 저장(다음부터는 인터넷 없이도)
  if (url.pathname.includes('/pdfjs/')) {
    event.respondWith((async () => {
      const cache = await caches.open(EXTRA_CACHE);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  // ignoreVary: 서버가 'Vary: Origin' 을 붙이면 모듈 스크립트 요청(Origin 포함)과 저장본이 안 맞는 문제를 피한다
  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
`;
}

export default defineConfig({
  // 상대 주소 — GitHub Pages 의 하위 주소가 아직 정해지지 않아서
  base: './',
  plugins: [preact(), contentSecurityPolicy(), pdfjsAssets(), serviceWorker()],
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
