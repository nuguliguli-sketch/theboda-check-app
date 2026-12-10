// 앱 아이콘(PNG) 만들기: scripts/theboda-mark-navy.svg 를 미색 종이 바탕 가운데에 여백을 두고 그린다.
// 사용: node scripts/make-icons.mjs  (Edge 필요 — playwright-core 의 channel 'msedge')
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const svg = readFileSync(resolve('scripts/theboda-mark-navy.svg'), 'utf8');
const sizes = [
  ['public/icon-512.png', 512],
  ['public/icon-192.png', 192],
  ['public/apple-touch-icon.png', 180],
];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const [file, size] of sizes) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    // 가운데 60% — 둥근 모양으로 잘리는 아이콘(maskable)에서도 표시가 잘리지 않게
    const mark = Math.round(size * 0.6);
    await page.setContent(
      `<html><body style="margin:0;width:${size}px;height:${size}px;background:#f6f4ef;display:flex;align-items:center;justify-content:center">` +
        `<div style="width:${mark}px;height:${mark}px">${svg.replace('<svg ', `<svg width="${mark}" height="${mark}" `)}</div></body></html>`,
    );
    await page.screenshot({ path: resolve(file), omitBackground: false });
    await page.close();
    console.log('만듦', file, size);
  }
} finally {
  await browser.close();
}
