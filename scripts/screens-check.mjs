// 화면 확인 + 견본 zip: 진짜 Edge(375×812) + 가짜 카메라로 처음부터 끝까지 손으로 하듯 눌러 본다.
//   처음 화면 → 새 진단 체크(단계 고르기) → 도면 넣기(지어낸 평면도) → 핀 3개(사진 · 공정 · 결과 · 출처 · 잰 값 · 본 것 · 자리 이름)
//   → 끝내기 전 확인 → PC로 보내기(zip 저장) → 빈 브라우저에서 그 zip 을 「기록 파일 열기」로 다시 연다.
// 화면 사진과 견본 zip 은 test-output/ 에(git 에 넣지 않음). 실제 고객 · 주소 · 이름은 쓰지 않는다.
// 사용: npm run build && npm run preview (다른 창, 5281) → node scripts/screens-check.mjs [주소]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5281/';
const out = (f) => resolve('test-output', f);
mkdirSync(resolve('test-output'), { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

// ── 지어낸 시험 평면도(방 이름만, 주소 · 단지 이름 없음) ──
async function makePlan() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.setContent(`<html><body style="margin:0;background:#fff">
  <svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000" font-family="sans-serif">
    <rect x="60" y="60" width="1480" height="880" fill="#fff" stroke="#222" stroke-width="14"/>
    <g stroke="#222" stroke-width="8" fill="none">
      <line x1="620" y1="60" x2="620" y2="560"/><line x1="60" y1="560" x2="1000" y2="560"/>
      <line x1="1000" y1="60" x2="1000" y2="940"/><line x1="1000" y1="420" x2="1540" y2="420"/>
      <line x1="380" y1="560" x2="380" y2="940"/><line x1="1260" y1="420" x2="1260" y2="940"/>
    </g>
    <g fill="#444" font-size="44" text-anchor="middle">
      <text x="340" y="320">거실</text><text x="810" y="320">주방</text><text x="1270" y="250">안방</text>
      <text x="220" y="760">욕실 1</text><text x="690" y="760">작은방</text><text x="1130" y="700">욕실 2</text><text x="1400" y="700">드레스룸</text>
    </g>
    <text x="800" y="990" fill="#888" font-size="22" text-anchor="middle">시험용으로 지어낸 평면도</text>
  </svg></body></html>`);
  const buf = await page.screenshot({ type: 'png' });
  await page.close();
  writeFileSync(out('test-plan.png'), buf);
  return buf;
}
const planPng = await makePlan();

const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, permissions: ['camera'], acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
await page.locator('h1').first().waitFor();

// 1. 처음 화면(빈 상태)
await page.screenshot({ path: out('01-home-empty.png') });

// 2. 새 진단 체크 — 단계 고르기
await page.getByRole('button', { name: '새 진단 체크 만들기' }).click();
await page.getByLabel('현장 이름').fill('한빛아파트 시험');
await page.getByRole('button', { name: /^중간 ①/ }).click();
await page.screenshot({ path: out('02-new-visit.png') });
await page.getByRole('button', { name: '만들고 도면 넣기' }).click();

// 3. 도면 넣기: 지어낸 평면도 + 도면 없는 곳(공용 배관)
await page.getByTestId('sheet-input').setInputFiles({ name: '평면도.png', mimeType: 'image/png', buffer: planPng });
await page.getByText(/1,?600×1,?000px/).waitFor({ timeout: 15000 });
await page.getByRole('button', { name: '+ 공용 배관', exact: true }).click();
await page.screenshot({ path: out('03-sheets.png') });
await page.getByRole('button', { name: '기록하러 가기' }).click();
await page.locator('.plan-wrap').waitFor();
await page.waitForTimeout(500);

async function shoot(n) {
  await page.getByRole('button', { name: /^사진 찍기/ }).click();
  await page.waitForFunction(() => document.querySelector('.cam video')?.videoWidth > 0, null, { timeout: 15000 });
  for (let i = 0; i < n; i++) {
    await page.getByRole('button', { name: '찍기', exact: true }).click();
    await page.waitForTimeout(250);
  }
  await page.getByRole('button', { name: '다 찍었어요' }).click();
  await page.locator('.cam').waitFor({ state: 'detached', timeout: 15000 });
  await page.waitForFunction((k) => document.querySelectorAll('.thumbs .thumb').length >= k, n, { timeout: 15000 });
}

async function placePin(fx, fy) {
  await page.getByRole('button', { name: '+ 핀 찍기' }).click();
  // 도면 그림 위 비율 자리(그림은 화면 가운데에 맞춰 줄어 있다)
  const box = await page.locator('.plan-wrap img.sheet').boundingBox();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.locator('.sheet-panel').waitFor();
}

// 알림 띠가 사라진 뒤에 화면 사진을 찍는다(가리지 않게)
const noToast = (pg = page) => pg.locator('.toast').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
const chip = (name) => page.locator('.sheet-panel').getByRole('button', { name, exact: true });

// 4. 핀 1: 욕실 — 설비 · 보완 요청 · 최종 설계 · 잰 값 · 사진 3장
await placePin(0.3, 0.72);
await shoot(3);
await chip('설비').click();
await chip('보완 요청').click();
await chip('최종 설계').click();
await chip('+ 높이 mm').click();
await page.getByLabel('높이 값').fill('1780');
await page.getByLabel('본 것').fill('배관 연결까지 됨, 방수 전\n벽 안 배관 고정 간격 넓음');
await page.getByLabel('자리 이름').fill('욕실 1 — 문 맞은편 벽');
await page.getByLabel('자리 이름').blur();
await page.waitForTimeout(800);
// 공정 · 결과 · 출처가 보이게 조금 내린다
await page.locator('.sheet-panel .field-group').first().scrollIntoViewIfNeeded();
await noToast();
await page.screenshot({ path: out('04-pin-record.png') });
await page.locator('.sheet-panel').getByLabel('본 것').scrollIntoViewIfNeeded();
await page.screenshot({ path: out('04b-pin-record-lower.png') });
await page.getByRole('button', { name: '도면으로' }).click();

// 핀 2: 안방 천장 — 전기 · 기준 충족 · 사진 1장
await placePin(0.78, 0.25);
await shoot(1);
await chip('전기').click();
await chip('기준 충족').click();
await page.getByLabel('본 것').fill('안방 천장 배선 정리됨');
await page.getByLabel('본 것').blur();
await page.waitForTimeout(800);
await page.getByRole('button', { name: '도면으로' }).click();

// 핀 3: 작은방 — 목공, 결과는 일부러 비움(끝내기 전 확인에서 빨갛게 보이는지)
await placePin(0.43, 0.75);
await shoot(1);
await chip('목공').click();
await page.getByLabel('자리 이름').fill('작은방 — 창 아래');
await page.getByLabel('자리 이름').blur();
await page.waitForTimeout(800);
await page.getByRole('button', { name: '도면으로' }).click();
await page.waitForTimeout(300);
await noToast();
await page.screenshot({ path: out('05-field-3pins.png') });

// 목록(번호 이름표 ①-1 …)
await page.getByRole('button', { name: '목록', exact: true }).click();
await page.locator('.sheet-panel .row-btn').first().waitFor();
const listRows = await page.locator('.sheet-panel .row-btn .name').allTextContents();
await page.screenshot({ path: out('05b-field-list.png') });
await page.getByRole('button', { name: '끝내기 전 확인' }).click();

// 6. 끝내기 전 확인: 공정 몇 개만 답
await page.getByRole('heading', { name: '끝내기 전 확인' }).waitFor();
const countsBefore = await page.getByTestId('end-counts').textContent();
const answer = async (proc, word, note) => {
  const li = page.locator('li.proc-check').filter({ has: page.locator('.proc-name', { hasText: new RegExp(`^${proc}$`) }) });
  await li.getByRole('button', { name: word, exact: true }).click();
  if (note) {
    await li.getByRole('textbox').fill(note);
    await li.getByRole('textbox').blur();
  }
};
await answer('철거', '없음');
await answer('설비', '봄', '욕실 배관 연결까지 됨, 방수 전');
await answer('전기', '일부 봄', '안방 천장만 봄 — 작은방은 업체 사진으로');
await page.waitForTimeout(800);
const countsAfter = await page.getByTestId('end-counts').textContent();
const requestRows = await page.getByTestId('request-list').locator('.row-btn').allTextContents();
await page.evaluate(() => window.scrollTo(0, 0));
await noToast();
await page.screenshot({ path: out('06-end-check.png') });
await page.screenshot({ path: out('06b-end-check-full.png'), fullPage: true });

// 7. PC로 보내기 → zip 저장
await page.getByRole('button', { name: 'PC로 보내기' }).click();
await page.getByRole('heading', { name: 'PC로 보내기' }).waitFor();
await page.getByRole('button', { name: 'PC로 보낼 파일 만들기' }).click();
await page.getByRole('button', { name: '파일로 저장하기' }).waitFor({ timeout: 30000 });
const dlP = page.waitForEvent('download', { timeout: 30000 });
await page.getByRole('button', { name: '파일로 저장하기' }).click();
const dl = await dlP;
const zipPath = out('sample-export.zip');
await dl.saveAs(zipPath);
await noToast();
await page.screenshot({ path: out('07-send.png') });

// 7b. 기록이 있는 도면 지우기 — 핀 · 사진 수 + 「PC에서 확인했어요」 체크가 있어야(여기서는 지우지 않고 그대로 두기)
await page.getByRole('button', { name: '‹ 도면' }).click();
await page.getByRole('button', { name: '메뉴' }).click();
await page.getByRole('button', { name: /도면 넣기 · 고치기/ }).click();
await page.getByRole('heading', { name: '도면 넣기' }).waitFor();
await page.getByRole('button', { name: '지우기', exact: true }).first().click();
const sheetDlg = page.getByRole('alertdialog');
const sheetDlgText = await sheetDlg.textContent();
await sheetDlg.getByRole('button', { name: '도면 지우기' }).click();
const sheetBlocked = await page.getByText('위 문장을 확인하고 체크해 주세요.').isVisible();
await page.waitForTimeout(500);
await page.screenshot({ path: out('10-sheet-delete-guard.png') });
await sheetDlg.getByRole('button', { name: '그대로 두기' }).click();
const sheetGuard = { text: sheetDlgText, blockedWithoutCheck: sheetBlocked };

// 처음 화면(기록 하나)
await page.goto(url);
await page.getByTestId('project-row').first().waitFor();
const homeRow = await page.getByTestId('project-row').first().textContent();
await page.screenshot({ path: out('01-home.png') });

// 8. 빈 브라우저(다른 휴대폰)에서 그 zip 열기
const ctx2 = await browser.newContext({ viewport: { width: 375, height: 812 } });
const p2 = await ctx2.newPage();
p2.on('pageerror', (e) => errors.push('2: ' + String(e)));
await p2.goto(url);
await p2.locator('h1').first().waitFor();
await p2.getByTestId('import-input').setInputFiles(zipPath);
await p2.locator('.plan-wrap').waitFor({ timeout: 30000 });
const importToast = await p2.locator('.toast').first().textContent({ timeout: 5000 }).catch(() => '');
await p2.getByRole('button', { name: '목록', exact: true }).click();
await p2.locator('.sheet-panel .row-btn').first().waitFor();
const importedRows = await p2.locator('.sheet-panel .row-btn').allTextContents();
await p2.screenshot({ path: out('08-imported.png') });
await p2.goto(url + '#/');
const importedHome = await p2.getByTestId('project-row').first().textContent();

// 9. 지우기 안전장치: 이 휴대폰에서 새로 고친 기록(아직 안 보냄) → 경고 + 체크해야 지워짐
await p2.getByTestId('project-row').first().click();
await p2.locator('.plan-wrap img.sheet').waitFor();
await p2.getByRole('button', { name: '+ 핀 찍기' }).click();
{
  const box = await p2.locator('.plan-wrap img.sheet').boundingBox();
  await p2.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.75);
}
await p2.locator('.sheet-panel').waitFor();
const newLabel = await p2.locator('.sheet-panel h2, .sheet-panel .sheet-title').first().textContent().catch(() => '');
await p2.getByRole('button', { name: '도면으로' }).click();
await p2.getByRole('button', { name: '메뉴' }).click();
await p2.getByRole('button', { name: /이 기록 지우기/ }).click();
await p2.locator('#manage').waitFor();
const unsentBadge = await p2.locator('#manage .status').first().textContent();
await p2.locator('#manage').getByRole('button', { name: '지우기', exact: true }).click();
const dlgText = await p2.getByRole('alertdialog').textContent();
await p2.getByRole('button', { name: '이 휴대폰에서 지우기' }).click();
const blockedWithoutCheck = await p2.getByText('위 문장을 확인하고 체크해 주세요.').isVisible();
await p2.screenshot({ path: out('09-delete-guard.png') });
await p2.getByRole('alertdialog').getByRole('checkbox').check();
await p2.getByRole('button', { name: '이 휴대폰에서 지우기' }).click();
await p2.getByText('아직 기록이 없어요.').waitFor({ timeout: 10000 });
const deleteGuard = { newLabel, unsentBadge, warnsUnsent: /아직 PC로 보내지 않은 기록이 있어요/.test(dlgText), blockedWithoutCheck, deleted: true };

console.log(
  JSON.stringify(
    { download: dl.suggestedFilename(), zipPath, listRows, countsBefore, countsAfter, requestRows, homeRow, importToast, importedRows, importedHome, deleteGuard, sheetGuard, errors },
    null,
    1,
  ),
);
await browser.close();
