/** PC로 보낼 파일(record.json, docs/07 13장) — 내보내고 다시 열어도 칸이 그대로 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import * as db from '../src/lib/db';
import { exportProjectPackage, importProjectPackage, MANIFEST_NAME, PACKAGE_FORMAT, PACKAGE_VERSION } from '../src/lib/pkg';
import { buildStoredZip, readZip } from '../src/lib/zip';
import type { Sheet } from '../src/lib/types';

type G = { indexedDB: IDBFactory };
const g = globalThis as unknown as G;
const fresh = () => {
  db.resetDbConnection();
  g.indexedDB = new IDBFactory();
  return g.indexedDB;
};
const use = (f: IDBFactory) => {
  db.resetDbConnection();
  g.indexedDB = f;
};

async function seed() {
  const p = await db.createProject('한빛아파트 욕실', '2026-12-22', '중간 ①');
  const now = Date.now();
  const plan: Sheet = {
    id: db.newId(), projectId: p.id, name: '평면도', order: 0,
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), mime: 'image/png',
    width: 100, height: 50, createdAt: now, updatedAt: now,
  };
  const noplan: Sheet = { id: db.newId(), projectId: p.id, name: '공용 배관', order: 1, kind: 'noplan', blob: new Blob([]), mime: '', width: 0, height: 0, createdAt: now, updatedAt: now };
  await db.putSheet(plan);
  await db.putSheet(noplan);
  const mk = () => db.createPin({ id: db.newId(), projectId: p.id, sheetId: plan.id, x: 0.25, y: 0.75, location: '', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
  const a = await mk();
  const b = await mk();
  const c = await db.createPin({ id: db.newId(), projectId: p.id, sheetId: noplan.id, x: 0.5, y: 0.5, location: '', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
  await db.updatePin(a.id, {
    location: '욕실 — 문 맞은편 벽',
    memo: '배관 연결까지 됨\n방수 전',
    process: '설비',
    result: '보완 요청',
    source: '최종 설계',
    measures: [{ name: '높이', value: '1780', unit: 'mm' }],
  });
  await db.updatePin(b.id, { process: '전기', result: '기준 충족' });
  // 출처를 골랐다가 결과를 바꾸면 출처는 빈칸이 된다
  await db.updatePin(c.id, { process: '설비', result: '보완 요청', source: '협의 자료' });
  await db.updatePin(c.id, { result: '참고 의견' });
  // 지운 번호는 다시 안 씀 → nextNumber 5
  const d = await mk();
  await db.deletePin(d.id);
  await db.updateProcesses(p.id, (rows) =>
    rows
      .filter((r) => r.name !== '가구')
      .map((r) => (r.name === '설비' ? { ...r, cover: '방수', coverDate: '12/24', answer: '봄', note: '욕실 배관 연결까지' } : r.name === '전기' ? { ...r, answer: '일부 봄', note: '안방 천장 못 봄 — 업체 사진' } : r)),
  );
  const photoBytes = new Uint8Array(50_000).map((_, i) => i & 0xff);
  await db.addPhoto({
    id: db.newId(), projectId: p.id, pinId: a.id,
    blob: new Blob([photoBytes], { type: 'image/jpeg' }), thumb: new Blob([new Uint8Array([9])], { type: 'image/jpeg' }),
    mime: 'image/jpeg', origName: 'IMG_0001.jpg', size: photoBytes.length, takenAt: now, createdAt: now,
  });
  return { p, plan, noplan, a, b, c, photoBytes };
}

describe('PC로 보낼 파일', () => {
  beforeEach(() => {
    fresh();
  });

  it('record.json 에 약속한 칸이 모두 있다', async () => {
    const { p, a, noplan } = await seed();
    const { blob, fileName, counts } = await exportProjectPackage(p.id);
    expect(fileName).toMatch(/^진단체크_한빛아파트욕실_2026-12-22_\d{4}\.zip$/);
    expect(counts).toEqual({ sheets: 2, pins: 3, photos: 1 });
    const entries = await readZip(blob);
    expect([...entries.keys()].some((k) => k === MANIFEST_NAME)).toBe(true);
    expect([...entries.keys()].some((k) => k === 'README.txt')).toBe(true);
    const m = JSON.parse(await (await entries.get(MANIFEST_NAME)!.blob()).text());
    expect(m.format).toBe(PACKAGE_FORMAT);
    expect(m.format).toBe('theboda-check-package');
    expect(m.version).toBe(PACKAGE_VERSION);
    expect(m.project).toMatchObject({ name: '한빛아파트 욕실', date: '2026-12-22', stage: '중간 ①', prefix: '①', nextNumber: 5 });
    expect(m.project.processes.map((r: { name: string }) => r.name)).toEqual(['철거', '설비', '방수', '전기', '목공', '바닥', '타일', '창호', '도장', '도배', '기타']);
    expect(m.project.processes[1]).toEqual({ name: '설비', cover: '방수', coverDate: '12/24', answer: '봄', note: '욕실 배관 연결까지' });
    const np = m.sheets.find((s: { id: string }) => s.id === noplan.id);
    expect(np).toMatchObject({ kind: 'noplan', file: '' });
    expect(m.sheets.find((s: { id: string }) => s.id !== noplan.id)).toMatchObject({ kind: 'plan', file: expect.stringMatching(/^sheets\//), width: 100, height: 50 });
    const pa = m.pins.find((x: { id: string }) => x.id === a.id);
    expect(Object.keys(pa).sort()).toEqual(['createdAt', 'id', 'location', 'measures', 'memo', 'number', 'process', 'projectId', 'result', 'sheetId', 'source', 'updatedAt', 'x', 'y']);
    expect(pa).toMatchObject({ number: 1, process: '설비', result: '보완 요청', source: '최종 설계', measures: [{ name: '높이', value: '1780', unit: 'mm' }] });
    expect(m.photos[0]).toMatchObject({ pinId: a.id, file: expect.stringMatching(/^photos\//), mime: 'image/jpeg', origName: 'IMG_0001.jpg' });
  });

  it('내보내고 다른 휴대폰(빈 저장소)에서 열어도 단계·앞자리·다음 번호·공정 표·공정·결과·출처가 그대로', async () => {
    const { p, a, b, c, photoBytes } = await seed();
    const before = (await db.loadProjectData(p.id))!;
    const { blob } = await exportProjectPackage(p.id);

    fresh();
    const res = await importProjectPackage(blob);
    expect(res.merged).toBe(false);
    expect(res.added).toEqual({ pins: 3, photos: 1, sheets: 2 });
    const data = (await db.loadProjectData(p.id))!;
    expect(data.project.stage).toBe('중간 ①');
    expect(data.project.prefix).toBe('①');
    expect(data.project.nextNumber).toBe(5);
    expect(data.project.processes).toEqual(before.project.processes);
    const byId = Object.fromEntries(data.pins.map((x) => [x.id, x]));
    expect(byId[a.id]).toMatchObject({ number: 1, process: '설비', result: '보완 요청', source: '최종 설계', location: '욕실 — 문 맞은편 벽', memo: '배관 연결까지 됨\n방수 전', x: 0.25, y: 0.75 });
    expect(byId[a.id].measures).toEqual([{ name: '높이', value: '1780', unit: 'mm' }]);
    expect(byId[b.id]).toMatchObject({ number: 2, process: '전기', result: '기준 충족', source: '' });
    expect(byId[c.id]).toMatchObject({ number: 3, process: '설비', result: '참고 의견', source: '' });
    const back = new Uint8Array(await data.photos[0].blob.arrayBuffer());
    expect(back).toEqual(photoBytes);

    // 연 휴대폰에서 새로 찍어도 지운 번호(4)를 다시 쓰지 않는다
    const e = await db.createPin({ id: db.newId(), projectId: p.id, sheetId: a.sheetId, x: 0.1, y: 0.1, location: '', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(e.number).toBe(5);
  });

  it('같은 파일을 두 번 열어도 늘어나지 않는다', async () => {
    const { p } = await seed();
    const { blob } = await exportProjectPackage(p.id);
    fresh();
    await importProjectPackage(blob);
    const again = await importProjectPackage(blob);
    expect(again.merged).toBe(true);
    expect(again.added).toEqual({ pins: 0, photos: 0, sheets: 0 });
    const data = (await db.loadProjectData(p.id))!;
    expect(data.pins.length).toBe(3);
    expect(data.photos.length).toBe(1);
  });

  it('두 휴대폰이 같은 번호를 쓰면 가져온 쪽을 다음 번호로 옮긴다(층이 달라도)', async () => {
    const { p, plan, noplan } = await seed();
    const base = await exportProjectPackage(p.id);
    const phoneA = g.indexedDB;
    fresh();
    await importProjectPackage(base.blob);
    // 휴대폰 B: 공용 배관에 5번
    const pb = await db.createPin({ id: 'pin-b', projectId: p.id, sheetId: noplan.id, x: 0.5, y: 0.5, location: 'B의 핀', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(pb.number).toBe(5);
    const fromB = await exportProjectPackage(p.id);

    use(phoneA);
    // 휴대폰 A: 평면도에 5번
    const pa = await db.createPin({ id: 'pin-a', projectId: p.id, sheetId: plan.id, x: 0.5, y: 0.5, location: 'A의 핀', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(pa.number).toBe(5);
    const res = await importProjectPackage(fromB.blob);
    expect(res.renumbered).toBe(1);
    const data = (await db.loadProjectData(p.id))!;
    expect(data.pins.filter((x) => x.location.endsWith('의 핀')).map((x) => `${x.number}:${x.location}`)).toEqual(['5:A의 핀', '6:B의 핀']);
    expect(data.project.nextNumber).toBe(7);
    const next = await db.createPin({ id: db.newId(), projectId: p.id, sheetId: plan.id, x: 0.5, y: 0.5, location: '', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(next.number).toBe(7);
  });

  it('휴대폰에서 지운 번호는 다른 쪽에서도 지워진다', async () => {
    const { p, a } = await seed();
    const first = await exportProjectPackage(p.id);
    const phone = g.indexedDB;
    fresh();
    await importProjectPackage(first.blob);
    const pc = g.indexedDB;

    use(phone);
    await new Promise((r) => setTimeout(r, 5));
    await db.deletePin(a.id);
    const second = await exportProjectPackage(p.id);

    use(pc);
    const res = await importProjectPackage(second.blob);
    expect(res.deleted).toBeGreaterThanOrEqual(1);
    const data = (await db.loadProjectData(p.id))!;
    expect(data.pins.map((x) => x.number)).toEqual([2, 3]);
    expect(data.photos.length).toBe(0);
  });

  it('형식 이름이 다른 파일(다른 앱의 파일)은 열지 않는다', async () => {
    const { p } = await seed();
    const { blob } = await exportProjectPackage(p.id);
    const entries = await readZip(blob);
    const m = JSON.parse(await (await entries.get(MANIFEST_NAME)!.blob()).text());
    m.format = 'other-app-package';
    const files = await Promise.all([...entries.values()].map(async (e) => ({ path: e.path, data: e.path === MANIFEST_NAME ? new Blob([JSON.stringify(m)]) : await e.blob() })));
    fresh();
    await expect(importProjectPackage(await buildStoredZip(files))).rejects.toThrow(/진단 체크 기록 파일이 아니/);
  });

  it('이미 있는 핀은 파일을 다시 열어도 번호가 옮겨 다니지 않는다(다른 쪽에서 고친 내용은 받음)', async () => {
    const { p, plan } = await seed();
    const base = await exportProjectPackage(p.id);
    const phoneA = g.indexedDB;
    fresh();
    await importProjectPackage(base.blob);
    // 휴대폰 B: 새 핀(5번)
    const pb = await db.createPin({ id: 'pin-b', projectId: p.id, sheetId: plan.id, x: 0.5, y: 0.5, location: 'B의 핀', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(pb.number).toBe(5);
    const fromB1 = await exportProjectPackage(p.id);
    const phoneB = g.indexedDB;

    use(phoneA);
    // 휴대폰 A도 그사이 5번을 씀 → B의 핀은 6번으로
    await db.createPin({ id: 'pin-a', projectId: p.id, sheetId: plan.id, x: 0.5, y: 0.5, location: 'A의 핀', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect((await importProjectPackage(fromB1.blob)).renumbered).toBe(1);
    expect((await db.getPin('pin-b'))?.number).toBe(6);

    // B에서 그 핀의 「본 것」을 고쳐 다시 보냄(파일에는 여전히 5번) → A에서는 6번 그대로, 고친 글은 받음
    use(phoneB);
    await new Promise((r) => setTimeout(r, 5));
    await db.updatePin('pin-b', { memo: 'B에서 나중에 고침' });
    const fromB2 = await exportProjectPackage(p.id);
    use(phoneA);
    const res = await importProjectPackage(fromB2.blob);
    expect(res.renumbered).toBe(0);
    const pinB = await db.getPin('pin-b');
    expect(pinB).toMatchObject({ number: 6, memo: 'B에서 나중에 고침' });
    expect((await db.getPin('pin-a'))?.number).toBe(5);
    // 같은 파일을 또 열어도 그대로
    await importProjectPackage(fromB2.blob);
    expect((await db.getPin('pin-b'))?.number).toBe(6);
    const data = (await db.loadProjectData(p.id))!;
    expect(new Set(data.pins.map((x) => x.number)).size).toBe(data.pins.length);
  });

  it('지운 핀 번호는 지운 기록에 남고, 파일의 다음 번호가 틀려도 다시 주지 않는다', async () => {
    const { p, plan } = await seed();
    // seed 에서 4번을 지움 → 지운 기록에 번호 4
    const tombs = await db.listTombstones(p.id);
    expect(tombs.filter((t) => t.kind === 'pin').map((t) => t.number)).toEqual([4]);
    const { blob } = await exportProjectPackage(p.id);
    const entries = await readZip(blob);
    const m = JSON.parse(await (await entries.get(MANIFEST_NAME)!.blob()).text());
    expect(m.tombstones.find((t: { kind: string }) => t.kind === 'pin')).toMatchObject({ number: 4 });
    // 다음 번호가 틀린 파일(옛 판 · 손상)이어도
    m.project.nextNumber = 1;
    const files = await Promise.all([...entries.values()].map(async (e) => ({ path: e.path, data: e.path === MANIFEST_NAME ? new Blob([JSON.stringify(m)]) : await e.blob() })));
    fresh();
    await importProjectPackage(await buildStoredZip(files));
    expect((await db.getProject(p.id))?.nextNumber).toBe(5);
    const next = await db.createPin({ id: db.newId(), projectId: p.id, sheetId: plan.id, x: 0.5, y: 0.5, location: '', memo: '', createdAt: Date.now(), updatedAt: Date.now() });
    expect(next.number).toBe(5);
  });

  it('파일을 만든 시각으로 「보냄」을 적는다 — 만든 뒤 고친 기록은 아직 안 보낸 것으로 남는다', async () => {
    const { p, a } = await seed();
    const made = await exportProjectPackage(p.id);
    await new Promise((r) => setTimeout(r, 5));
    await db.updatePin(a.id, { memo: '파일을 만든 뒤 고침' });
    await db.markExported(p.id, made.builtAt);
    const after = (await db.getProject(p.id))!;
    expect(after.lastExportedAt).toBe(made.builtAt);
    expect(after.updatedAt).toBeGreaterThan(after.lastExportedAt!);
  });

  it('zip 이 아니면 알기 쉬운 오류', async () => {
    await expect(importProjectPackage(new Blob(['nope']))).rejects.toThrow(/zip 파일이 아니/);
  });
});
