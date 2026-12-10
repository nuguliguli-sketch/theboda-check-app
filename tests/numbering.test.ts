/** 번호: 방문 하나에 한 줄(층 상관없이), 다시 매기지 않고, 지운 번호는 다시 안 씀(docs/07 4장) */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import * as db from '../src/lib/db';
import { nextNumberFor, resolveNumberConflicts } from '../src/lib/numbering';
import { pinLabel } from '../src/lib/record';
import type { Pin, Sheet } from '../src/lib/types';

type G = { indexedDB: IDBFactory };
const g = globalThis as unknown as G;
const fresh = () => {
  db.resetDbConnection();
  g.indexedDB = new IDBFactory();
};

const pin = (id: string, sheetId: string, number: number, createdAt = number): Pin => ({
  id, projectId: 'p', sheetId, number, x: 0.5, y: 0.5, location: '', memo: '', createdAt, updatedAt: createdAt,
});

function sheet(projectId: string, name: string, order: number): Sheet {
  const now = Date.now();
  return { id: db.newId(), projectId, name, order, blob: new Blob([new Uint8Array([1])], { type: 'image/png' }), mime: 'image/png', width: 10, height: 10, createdAt: now, updatedAt: now };
}

async function place(projectId: string, sheetId: string): Promise<Pin> {
  const now = Date.now();
  return db.createPin({ id: db.newId(), projectId, sheetId, x: 0.5, y: 0.5, location: '', memo: '', createdAt: now, updatedAt: now });
}

describe('번호 — 순수 함수', () => {
  it('다음 번호 = nextNumber 와 (가장 큰 번호 + 1) 중 큰 것', () => {
    expect(nextNumberFor({ nextNumber: 1 }, [])).toBe(1);
    expect(nextNumberFor({ nextNumber: 7 }, [pin('a', 's1', 2)])).toBe(7);
    expect(nextNumberFor({ nextNumber: 2 }, [pin('a', 's1', 5)])).toBe(6);
  });
  it('다른 기기 핀과 번호가 겹치면 층이 달라도 뒤 번호로', () => {
    const existing = [pin('a', 's1', 1), pin('b', 's2', 2)];
    const incoming = [pin('a', 's1', 1), pin('x', 's1', 2), pin('y', 's1', 3), pin('z', 's2', 1)];
    const { pins, changed, nextNumber } = resolveNumberConflicts(existing, incoming, { localNext: 3, incomingNext: 4 });
    const byId = Object.fromEntries(pins.map((p) => [p.id, p.number]));
    // 번호 순으로: z(1)는 a(1)와 겹침 → 4, x(2)는 b(2, 다른 층)와 겹침 → 5. a는 같은 핀이라 그대로
    expect(byId).toEqual({ a: 1, x: 5, y: 3, z: 4 });
    expect(changed).toBe(2);
    expect(nextNumber).toBe(6);
  });
  it('이 휴대폰에 이미 있는 핀은 파일의 번호가 달라도 이 휴대폰 번호 그대로(다시 열 때마다 옮겨 다니지 않음)', () => {
    const existing = [pin('a', 's1', 5), pin('b', 's1', 2)];
    const incoming = [pin('a', 's1', 2), pin('b', 's1', 2)];
    const { pins, changed, nextNumber } = resolveNumberConflicts(existing, incoming, { localNext: 6, incomingNext: 3 });
    expect(Object.fromEntries(pins.map((p) => [p.id, p.number]))).toEqual({ a: 5, b: 2 });
    expect(changed).toBe(0);
    expect(nextNumber).toBe(6);
  });
  it('새 핀의 번호가 이 휴대폰의 (가져오기 전) 다음 번호보다 작으면 — 비어 있어도 — 다음 번호로', () => {
    // 이 휴대폰은 1~3을 썼다가 2 · 3을 지움(다음 번호 4). 다른 휴대폰의 새 핀 2는 지운 번호와 같으므로 옮긴다
    const existing = [pin('a', 's1', 1)];
    const { pins, changed, nextNumber } = resolveNumberConflicts(existing, [pin('n', 's1', 2)], { localNext: 4, incomingNext: 3 });
    expect(pins[0].number).toBe(4);
    expect(changed).toBe(1);
    expect(nextNumber).toBe(5);
  });
  it('지운 번호(지운 기록에 남은 번호)는 다시 주지 않는다', () => {
    const { pins, nextNumber } = resolveNumberConflicts([], [pin('n', 's1', 3), pin('m', 's1', 1)], { localNext: 1, incomingNext: 4, deletedNumbers: [3, 7] });
    const byId = Object.fromEntries(pins.map((p) => [p.id, p.number]));
    expect(byId).toEqual({ m: 1, n: 8 });
    expect(nextNumber).toBe(9);
  });
  it('번호 이름표 = 앞자리-번호', () => {
    expect(pinLabel('①', 3)).toBe('①-3');
    expect(pinLabel('사', 12)).toBe('사-12');
  });
});

describe('번호 — 저장소(층이 여러 장, 지우기)', () => {
  beforeEach(fresh);

  it('층이 달라도 한 줄로 이어 매기고, 지운 번호는 다시 쓰지 않는다', async () => {
    const p = await db.createProject('시험 현장', '2026-12-22', '중간 ①');
    expect(p.prefix).toBe('①');
    expect(p.nextNumber).toBe(1);
    const s1 = sheet(p.id, '1층', 0);
    const s2 = sheet(p.id, '2층', 1);
    await db.putSheet(s1);
    await db.putSheet(s2);

    const a = await place(p.id, s1.id);
    const b = await place(p.id, s2.id);
    const c = await place(p.id, s1.id);
    expect([a.number, b.number, c.number]).toEqual([1, 2, 3]);

    // 마지막 번호(3)를 지워도 다음은 4 — 지운 번호를 다시 주지 않는다
    await db.deletePin(c.id);
    const d = await place(p.id, s2.id);
    expect(d.number).toBe(4);

    // 가운데 번호(2)를 지워도 남은 번호는 그대로(다시 매기지 않음)
    await db.deletePin(b.id);
    const e = await place(p.id, s1.id);
    expect(e.number).toBe(5);
    const data = (await db.loadProjectData(p.id))!;
    expect(data.pins.map((x) => x.number)).toEqual([1, 4, 5]);
    expect(data.project.nextNumber).toBe(6);
  });

  it('동시에 두 번 찍어도 번호가 겹치지 않는다', async () => {
    const p = await db.createProject('시험 현장', '2026-12-22', '사전');
    const s1 = sheet(p.id, '1층', 0);
    await db.putSheet(s1);
    const got = await Promise.all([place(p.id, s1.id), place(p.id, s1.id), place(p.id, s1.id)]);
    expect(got.map((x) => x.number).sort()).toEqual([1, 2, 3]);
  });

  it('지운 뒤 방문의 모든 핀이 없어도 번호는 이어진다', async () => {
    const p = await db.createProject('시험 현장', '2026-12-22', '마무리');
    const s1 = sheet(p.id, '1층', 0);
    await db.putSheet(s1);
    const a = await place(p.id, s1.id);
    const b = await place(p.id, s1.id);
    await db.deletePin(a.id);
    await db.deletePin(b.id);
    const c = await place(p.id, s1.id);
    expect(c.number).toBe(3);
  });
});
