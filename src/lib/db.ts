/**
 * 기기 안 저장소(IndexedDB). 서버 없이 이 브라우저 안에만 저장한다.
 * 저장할 때마다 방문(project)의 updatedAt 을 올려 "PC로 보내지 않은 변경"을 알 수 있게 한다.
 * 저장소 이름은 더보다 것(`theboda-check`) — 같은 휴대폰의 다른 앱 기록과 섞이지 않게.
 */
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { nextNumberFor } from './numbering';
import { defaultProcesses, prefixOf, type ItemKind, type Photo, type Pin, type ProcessRow, type Project, type ProjectData, type Sheet, type Stage, type Tombstone } from './types';

interface CheckDB extends DBSchema {
  projects: { key: string; value: Project };
  sheets: { key: string; value: Sheet; indexes: { projectId: string } };
  pins: { key: string; value: Pin; indexes: { projectId: string; sheetId: string } };
  photos: { key: string; value: Photo; indexes: { projectId: string; pinId: string } };
  tombstones: { key: string; value: Tombstone; indexes: { projectId: string } };
}

export const DB_NAME = 'theboda-check';
let dbPromise: Promise<IDBPDatabase<CheckDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<CheckDB>> {
  dbPromise ??= openDB<CheckDB>(DB_NAME, 1, {
    upgrade(db, oldVersion) {
      // 저장소 모양을 바꿀 땐 판 번호를 올리고 `if (oldVersion < 2) { … }` 를 아래에 더한다.
      if (oldVersion >= 1) return;
      db.createObjectStore('projects', { keyPath: 'id' });
      const sheets = db.createObjectStore('sheets', { keyPath: 'id' });
      sheets.createIndex('projectId', 'projectId');
      const pins = db.createObjectStore('pins', { keyPath: 'id' });
      pins.createIndex('projectId', 'projectId');
      pins.createIndex('sheetId', 'sheetId');
      const photos = db.createObjectStore('photos', { keyPath: 'id' });
      photos.createIndex('projectId', 'projectId');
      photos.createIndex('pinId', 'pinId');
      const tomb = db.createObjectStore('tombstones', { keyPath: 'id' });
      tomb.createIndex('projectId', 'projectId');
    },
    blocking() {
      // 다른 탭에서 새 버전을 열려고 하면 이 연결을 닫아 준다.
      dbPromise?.then((d) => d.close());
      dbPromise = null;
    },
    terminated() {
      // 브라우저가 연결을 끊으면 다음 저장 때 다시 연다.
      dbPromise = null;
    },
  });
  const p = dbPromise;
  // 여는 데 실패하면 다음번에 다시 시도할 수 있게 비워 둔다
  p.catch(() => {
    if (dbPromise === p) dbPromise = null;
  });
  return p;
}

/** 테스트에서 DB를 새로 열 때 */
export function resetDbConnection(): void {
  dbPromise?.then((d) => d.close());
  dbPromise = null;
}

// ── 바뀜 알림 ────────────────────────────────────────────
type Listener = (projectId: string | null) => void;
const listeners = new Set<Listener>();
export function onDbChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function emitChange(projectId: string | null): void {
  for (const fn of listeners) fn(projectId);
}

export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type StoreName = 'projects' | 'sheets' | 'pins' | 'photos' | 'tombstones';
type WriteTx = IDBPTransaction<CheckDB, StoreName[], 'readwrite'>;

/** 여러 저장소를 한 거래로 쓴다(방문 시각 올리기까지 같이 — 기록만 저장되고 시각은 안 올라가는 일이 없게) */
async function writeTx<T>(stores: StoreName[], fn: (tx: WriteTx) => Promise<T>): Promise<T> {
  const db = await getDb();
  const tx = db.transaction(Array.from(new Set<StoreName>([...stores, 'projects'])), 'readwrite');
  const out = await fn(tx);
  await tx.done;
  return out;
}

/** 거래 안에서 방문 updatedAt 올리기 — 「PC로 보낼 파일」 판단의 기준 */
async function touchIn(tx: WriteTx, projectId: string, at = Date.now()): Promise<void> {
  const ps = tx.objectStore('projects');
  const p = await ps.get(projectId);
  if (p) await ps.put({ ...p, updatedAt: Math.max(at, p.updatedAt + 1) });
}

// ── 방문(진단 체크 한 번) ───────────────────────────────
export async function listProjects(): Promise<Project[]> {
  const db = await getDb();
  const all = await db.getAll('projects');
  return all.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

export async function getProject(id: string): Promise<Project | undefined> {
  return (await getDb()).get('projects', id);
}

export async function createProject(name: string, date: string, stage: Stage): Promise<Project> {
  const now = Date.now();
  const p: Project = {
    id: newId(),
    name: name.trim(),
    date,
    stage,
    prefix: prefixOf(stage),
    nextNumber: 1,
    processes: defaultProcesses(),
    createdAt: now,
    updatedAt: now,
    metaUpdatedAt: now,
    processesUpdatedAt: now,
  };
  await (await getDb()).put('projects', p);
  emitChange(p.id);
  return p;
}

/** 이름·날짜·단계 고치기(단계를 바꾸면 앞자리도 같이 바뀐다) */
export async function updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'date' | 'stage'>>): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('projects', 'readwrite');
  const p = await tx.store.get(id);
  if (!p) {
    await tx.done;
    return;
  }
  const now = Date.now();
  const next: Project = { ...p, ...patch, updatedAt: Math.max(now, p.updatedAt + 1), metaUpdatedAt: Math.max(now, (p.metaUpdatedAt ?? 0) + 1) };
  if (patch.stage) next.prefix = prefixOf(patch.stage);
  await tx.store.put(next);
  await tx.done;
  emitChange(id);
}

/** 공정 표 고치기 — 읽기·쓰기를 한 거래로(끝내기 전 확인의 답과 한 줄이 동시에 저장돼도 서로 덮지 않게) */
export async function updateProcesses(id: string, change: (rows: ProcessRow[]) => ProcessRow[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('projects', 'readwrite');
  const p = await tx.store.get(id);
  if (!p) {
    await tx.done;
    return;
  }
  const now = Date.now();
  await tx.store.put({
    ...p,
    processes: change(p.processes.map((r) => ({ ...r }))),
    updatedAt: Math.max(now, p.updatedAt + 1),
    processesUpdatedAt: Math.max(now, (p.processesUpdatedAt ?? 0) + 1),
  });
  await tx.done;
  emitChange(id);
}

/**
 * PC로 보낼 파일을 저장 · 공유했다고 적는다. builtAt = 그 파일을 만든 시각(누른 시각이 아니라) —
 * 파일을 만든 뒤 고친 기록이 있으면 「아직 보내지 않은 기록」으로 남게. 읽기 · 쓰기를 한 거래로.
 */
export async function markExported(id: string, builtAt: number): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('projects', 'readwrite');
  const p = await tx.store.get(id);
  if (p) await tx.store.put({ ...p, lastExportedAt: Math.max(builtAt, p.lastExportedAt ?? 0) });
  await tx.done;
  if (p) emitChange(id);
}

/** 방문 지우기(이 기기에서). ifUpdatedAt 을 주면 같은 거래 안에서 updatedAt 이 그 값일 때만 지운다(아니면 false) */
export async function deleteProject(id: string, opts: { ifUpdatedAt?: number } = {}): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction(['projects', 'sheets', 'pins', 'photos', 'tombstones'], 'readwrite');
  if (opts.ifUpdatedAt !== undefined) {
    const cur = await tx.objectStore('projects').get(id);
    if (!cur || cur.updatedAt !== opts.ifUpdatedAt) {
      tx.abort();
      await tx.done.catch(() => {});
      return false;
    }
  }
  for (const store of ['sheets', 'pins', 'photos', 'tombstones'] as const) {
    const keys = await tx.objectStore(store).index('projectId').getAllKeys(id);
    for (const k of keys) await tx.objectStore(store).delete(k);
  }
  await tx.objectStore('projects').delete(id);
  await tx.done;
  emitChange(id);
  return true;
}

export async function loadProjectData(id: string): Promise<ProjectData | null> {
  const db = await getDb();
  const project = await db.get('projects', id);
  if (!project) return null;
  const [sheets, pins, photos] = await Promise.all([
    db.getAllFromIndex('sheets', 'projectId', id),
    db.getAllFromIndex('pins', 'projectId', id),
    db.getAllFromIndex('photos', 'projectId', id),
  ]);
  sheets.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  pins.sort((a, b) => a.number - b.number);
  photos.sort((a, b) => a.createdAt - b.createdAt);
  return { project, sheets, pins, photos };
}

export interface ProjectSummary {
  sheets: number;
  pins: number;
  photos: number;
  bytes: number;
}

export async function summarizeProject(id: string): Promise<ProjectSummary> {
  const db = await getDb();
  const [sheets, pins, photos] = await Promise.all([
    db.getAllFromIndex('sheets', 'projectId', id),
    db.countFromIndex('pins', 'projectId', id),
    db.getAllFromIndex('photos', 'projectId', id),
  ]);
  const bytes = sheets.reduce((s, x) => s + x.blob.size, 0) + photos.reduce((s, x) => s + x.blob.size + (x.thumb === x.blob ? 0 : x.thumb.size), 0);
  return { sheets: sheets.length, pins, photos: photos.length, bytes };
}

// ── 도면 ──────────────────────────────────────────────
export async function putSheet(sheet: Sheet): Promise<void> {
  await writeTx(['sheets'], async (tx) => {
    await tx.objectStore('sheets').put(sheet);
    await touchIn(tx, sheet.projectId, sheet.updatedAt);
  });
  emitChange(sheet.projectId);
}

export async function renameSheet(id: string, name: string): Promise<void> {
  const db = await getDb();
  const s = await db.get('sheets', id);
  if (!s) return;
  // 휴대폰 시계가 뒤로 맞춰져도 고친 것이 이기게
  await putSheet({ ...s, name: name.trim() || s.name, updatedAt: Math.max(Date.now(), s.updatedAt + 1) });
}

export async function reorderSheets(projectId: string, orderedIds: string[]): Promise<void> {
  const now = Date.now();
  await writeTx(['sheets'], async (tx) => {
    const store = tx.objectStore('sheets');
    for (let i = 0; i < orderedIds.length; i++) {
      const s = await store.get(orderedIds[i]);
      if (s && s.order !== i) await store.put({ ...s, order: i, updatedAt: Math.max(now, s.updatedAt + 1) });
    }
    await touchIn(tx, projectId, now);
  });
  emitChange(projectId);
}

async function addTombstoneIn(tx: WriteTx, projectId: string, kind: ItemKind, id: string, at: number, number?: number): Promise<void> {
  await tx.objectStore('tombstones').put({ id, projectId, kind, deletedAt: at, ...(number !== undefined ? { number } : {}) });
}

const ALL_STORES: StoreName[] = ['sheets', 'pins', 'photos', 'tombstones'];

/** 도면과 그 위의 핀·사진을 지운다. (지운 핀 번호는 다시 쓰지 않는다 — 방문의 nextNumber 는 그대로) */
export async function deleteSheet(id: string): Promise<void> {
  const projectId = await writeTx(ALL_STORES, async (tx) => {
    const s = await tx.objectStore('sheets').get(id);
    if (!s) return null;
    const now = Date.now();
    const pins = await tx.objectStore('pins').index('sheetId').getAll(id);
    for (const p of pins) await deletePinIn(tx, p, now);
    await tx.objectStore('sheets').delete(id);
    await addTombstoneIn(tx, s.projectId, 'sheet', id, now);
    await touchIn(tx, s.projectId, now);
    return s.projectId;
  });
  if (projectId) emitChange(projectId);
}

// ── 핀 ───────────────────────────────────────────────
/**
 * 새 핀 — 번호는 여기서 정한다(방문의 nextNumber, 층 상관없이 한 줄).
 * 번호 정하기·nextNumber 올리기·핀 저장을 한 거래로 해서 빠르게 두 번 눌러도 번호가 겹치지 않는다.
 */
export async function createPin(pin: Omit<Pin, 'number'>): Promise<Pin> {
  const out = await writeTx(['pins'], async (tx) => {
    const ps = tx.objectStore('projects');
    const project = await ps.get(pin.projectId);
    if (!project) throw new Error('방문 기록을 찾을 수 없어요.');
    const pins = await tx.objectStore('pins').index('projectId').getAll(pin.projectId);
    const number = nextNumberFor(project, pins);
    const full: Pin = { ...pin, number };
    await tx.objectStore('pins').put(full);
    const now = Date.now();
    await ps.put({ ...project, nextNumber: number + 1, updatedAt: Math.max(now, pin.updatedAt, project.updatedAt + 1) });
    return full;
  });
  emitChange(pin.projectId);
  return out;
}

/** 이미 번호가 있는 핀을 그대로 넣는다(시험·가져오기용 — 화면에서는 createPin) */
export async function putPin(pin: Pin): Promise<void> {
  await writeTx(['pins'], async (tx) => {
    await tx.objectStore('pins').put(pin);
    const ps = tx.objectStore('projects');
    const p = await ps.get(pin.projectId);
    if (p) await ps.put({ ...p, nextNumber: Math.max(p.nextNumber, pin.number + 1), updatedAt: Math.max(pin.updatedAt, p.updatedAt + 1) });
  });
  emitChange(pin.projectId);
}

export async function getPin(id: string): Promise<Pin | undefined> {
  return (await getDb()).get('pins', id);
}

export type PinPatch = Partial<Pick<Pin, 'location' | 'memo' | 'x' | 'y' | 'measures' | 'process' | 'result' | 'source'>>;

export async function updatePin(id: string, patch: PinPatch): Promise<Pin | undefined> {
  // 읽기와 쓰기를 한 거래 안에서 — 여러 칸이 동시에 저장돼도 서로 덮지 않게(방문 시각도 같은 거래)
  const next = await writeTx(['pins'], async (tx) => {
    const store = tx.objectStore('pins');
    const p = await store.get(id);
    if (!p) return undefined;
    const n: Pin = { ...p, ...patch, updatedAt: Math.max(Date.now(), p.updatedAt + 1) };
    // 출처는 보완 요청일 때만 — 결과를 바꾸면 비운다
    if (n.result !== '보완 요청') n.source = '';
    await store.put(n);
    await touchIn(tx, n.projectId, n.updatedAt);
    return n;
  });
  if (next) emitChange(next.projectId);
  return next;
}

/** 사진의 작은 그림·촬영 시각만 나중에 바꾼다(원본은 그대로) */
/** createdAt = 핀 안 사진 순서(첫 사진 = 가장 이른 것 — 사무실 도구도 이 순서로 첫 사진을 고른다) */
export async function updatePhoto(id: string, patch: Partial<Pick<Photo, 'thumb' | 'takenAt' | 'createdAt'>>): Promise<void> {
  const ph = await writeTx(['photos'], async (tx) => {
    const store = tx.objectStore('photos');
    const cur = await store.get(id);
    if (!cur) return undefined;
    const now = Date.now();
    await store.put({ ...cur, ...patch, updatedAt: Math.max(now, (cur.updatedAt ?? cur.createdAt) + 1) });
    await touchIn(tx, cur.projectId, now);
    return cur;
  });
  if (ph) emitChange(ph.projectId);
}

async function deletePinIn(tx: WriteTx, pin: Pin, at: number): Promise<void> {
  const photos = await tx.objectStore('photos').index('pinId').getAllKeys(pin.id);
  for (const k of photos) {
    await tx.objectStore('photos').delete(k);
    await addTombstoneIn(tx, pin.projectId, 'photo', k, at);
  }
  await tx.objectStore('pins').delete(pin.id);
  // 번호도 남긴다 — 지운 번호는 어느 휴대폰에서도 다시 주지 않는다
  await addTombstoneIn(tx, pin.projectId, 'pin', pin.id, at, pin.number);
}

/** 핀 지우기 — 그 번호는 다시 쓰지 않는다(nextNumber 는 그대로) */
export async function deletePin(id: string): Promise<void> {
  const projectId = await writeTx(ALL_STORES, async (tx) => {
    const p = await tx.objectStore('pins').get(id);
    if (!p) return null;
    const now = Date.now();
    await deletePinIn(tx, p, now);
    await touchIn(tx, p.projectId, now);
    return p.projectId;
  });
  if (projectId) emitChange(projectId);
}

// ── 사진 ─────────────────────────────────────────────
export async function addPhoto(photo: Photo): Promise<void> {
  await writeTx(['photos'], async (tx) => {
    await tx.objectStore('photos').put(photo);
    await touchIn(tx, photo.projectId, photo.createdAt);
  });
  emitChange(photo.projectId);
}

export async function deletePhoto(id: string): Promise<void> {
  const projectId = await writeTx(['photos', 'tombstones'], async (tx) => {
    const ph = await tx.objectStore('photos').get(id);
    if (!ph) return null;
    const now = Date.now();
    await tx.objectStore('photos').delete(id);
    await addTombstoneIn(tx, ph.projectId, 'photo', id, now);
    await touchIn(tx, ph.projectId, now);
    return ph.projectId;
  });
  if (projectId) emitChange(projectId);
}

export async function listTombstones(projectId: string): Promise<Tombstone[]> {
  return (await getDb()).getAllFromIndex('tombstones', 'projectId', projectId);
}
