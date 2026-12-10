// 오프라인 확인: 배포용 결과물(npm run preview)을 진짜 Edge로 한 번 연 뒤, 인터넷을 끊고 다시 열어 본다.
// 시험 방문 하나를 만들어 두고, 끊은 뒤에도 목록과 현장 화면(도면)이 열리는지 본다.
// 사용: npm run build && npm run preview  (다른 창, 5281)  →  node scripts/offline-check.mjs [주소]
import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:5281/';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
});
// 서비스 워커가 페이지를 맡을 때까지(clients.claim) 기다린다 — 새로고침 없이
await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
const cache = await page.evaluate(async () => {
  const keys = await caches.keys();
  const name = keys.find((k) => k.startsWith('theboda-check-app-'));
  const c = name ? await caches.open(name) : null;
  return { names: keys, files: c ? (await c.keys()).length : 0 };
});

// 화면으로 시험 방문 하나(도면 없는 곳 + 기록 하나) — 지어낸 이름
await page.getByRole('button', { name: '새 진단 체크 만들기' }).click();
await page.getByLabel('현장 이름').fill('오프라인 시험');
await page.getByRole('button', { name: /^중간 ②/ }).click();
await page.getByRole('button', { name: '만들고 도면 넣기' }).click();
await page.getByRole('button', { name: '+ 공용 배관', exact: true }).click();
await page.getByRole('button', { name: '기록하러 가기' }).click();
await page.getByRole('button', { name: '+ 기록 더하기' }).click();
await page.getByRole('button', { name: '목록으로', exact: true }).click();
const fieldUrl = page.url();

await ctx.setOffline(true);
await page.goto(url);
const h1 = await page.locator('h1').first().textContent({ timeout: 10000 });
const rowText = await page.getByTestId('project-row').first().textContent({ timeout: 10000 });
await page.goto(fieldUrl);
const recordRow = await page.locator('.noplan-list .row-btn').first().textContent({ timeout: 10000 });
await page.screenshot({ path: 'test-output/offline-reopen.png' });
console.log(JSON.stringify({ controlled, cache, offlineTitle: h1, offlineRow: rowText, offlineFieldRow: recordRow, errors }, null, 1));
await browser.close();
