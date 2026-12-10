/**
 * 「PC로 보낼 파일」 — 방문 하나를 zip 하나(압축 없음)로 내보내고, 다른 기기에서 다시 연다.
 * 사무실 도구(theboda-renovation `tools/app_to_report.py`)가 이 파일을 읽는다 — 약속은 docs/07 13장.
 *
 * 묶음 안 경로는 모두 영문·숫자(id)라 어떤 프로그램으로 옮겨도 이름이 깨지지 않는다.
 *   record.json       목록(방문·도면·핀·사진 정보)
 *   sheets/<id>.png   도면(도면 없는 곳은 파일 없음, file = "")
 *   photos/<id>.jpg   원본 사진(찍은 그대로)
 *   thumbs/<id>.jpg   작은 그림(없을 수 있음)
 *   README.txt        안내
 *
 * record.json 칸(형식 이름 theboda-check-package, 판 1):
 *   format, version, exportedAt,
 *   project  { id, name, date, stage, prefix, nextNumber, processes[{name, cover, coverDate, answer, note}],
 *              createdAt, updatedAt, lastExportedAt?, metaUpdatedAt?, processesUpdatedAt? }
 *   sheets   [{ id, projectId, name, order, kind, file, mime, width, height, createdAt, updatedAt }]
 *   pins     [{ id, projectId, sheetId, number, x, y, location, memo, measures[{name, value, unit}],
 *              process, result, source, createdAt, updatedAt }]
 *   photos   [{ id, projectId, pinId, file, thumbFile?, mime, origName, size, takenAt, createdAt, updatedAt? }]
 *   tombstones [{ id, projectId, kind, deletedAt, number? }]   지운 기록(다른 휴대폰에서 열 때 되살아나지 않게, 지운 핀 번호는 다시 안 줌)
 *   missing    [{ kind, id }]                         이 기기에서 읽지 못해 빠진 파일
 * 새 칸을 더하면 PACKAGE_VERSION 을 올리고 예전 판 읽기를 남긴다. 새 칸은 normalize() 에도 꼭 더한다.
 */
import { getDb, emitChange } from './db';
import { cleanForFileName, extFromMime } from './naming';
import { resolveNumberConflicts } from './numbering';
import {
  PROCESS_ANSWERS,
  RESULTS,
  SOURCES,
  isNoPlan,
  isStage,
  prefixOf,
  type ItemKind,
  type Photo,
  type Pin,
  type ProcessAnswer,
  type ProcessRow,
  type Project,
  type Result,
  type Sheet,
  type Source,
  type Tombstone,
} from './types';
import { buildStoredZip, crc32OfBlob, readZip, type ZipEntryRef, type ZipInput } from './zip';

export const PACKAGE_FORMAT = 'theboda-check-package';
export const PACKAGE_VERSION = 1;
export const MANIFEST_NAME = 'record.json';

/** 도면·사진으로 받아들이는 그림 형식 */
const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif']);
const SHEET_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

type Meta<T> = Omit<T, 'blob' | 'thumb'> & { file: string; thumbFile?: string };

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT;
  version: number;
  exportedAt: number;
  project: Project;
  sheets: Meta<Sheet>[];
  pins: Pin[];
  photos: Meta<Photo>[];
  tombstones: Tombstone[];
  /** 기기에서 읽지 못해 빠진 파일 */
  missing?: { kind: ItemKind; id: string }[];
}

const README = `이 파일은 「더보다 진단 체크 기록」 앱의 현장 기록입니다.

- 압축을 풀지 말고 그대로 PC로 옮기세요.
- 다른 휴대폰에서 이어 쓰려면 앱 첫 화면의 「기록 파일 열기」로 여세요.
- 안에 든 것: record.json(목록) · sheets/(도면) · photos/(원본 사진) · thumbs/(작은 그림)
- 휴대폰에서 지우기 전에, PC에서 사진 수가 맞는지 확인하세요.
`;

/** 진단체크_<현장>_<진단 체크 날>_<파일 만든 시각 HHMM>.zip — 같은 날 여러 번 만들어도 이름이 겹치지 않게 */
export function packageFileName(project: Pick<Project, 'name' | 'date'>, builtAt: number): string {
  const t = new Date(builtAt);
  const hhmm = String(t.getHours()).padStart(2, '0') + String(t.getMinutes()).padStart(2, '0');
  return `진단체크_${cleanForFileName(project.name, 40) || '현장'}_${project.date}_${hhmm}.zip`;
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  /** 파일을 만든 시각(읽기 시작 전) — 저장 · 공유하면 이 시각으로 「보냄」을 적는다 */
  builtAt: number;
  /** 기기에서 읽지 못해 빠진 사진·도면 수 */
  skipped: number;
  counts: { sheets: number; pins: number; photos: number };
}

/** 파일을 읽어 CRC를 구한다. 읽지 못하면 null(그 파일만 빼고 나머지는 내보낸다) */
async function tryCrc(blob: Blob): Promise<number | null> {
  try {
    return await crc32OfBlob(blob);
  } catch {
    return null;
  }
}

/** 내보낼 때 핀 칸을 약속대로 빠짐없이(빈 값도) 적는다 */
function pinOut(p: Pin): Pin {
  return {
    id: p.id,
    projectId: p.projectId,
    sheetId: p.sheetId,
    number: p.number,
    x: p.x,
    y: p.y,
    location: p.location,
    memo: p.memo,
    measures: (p.measures ?? []).map((m) => ({ name: m.name, value: m.value, unit: m.unit })),
    process: p.process ?? '',
    result: p.result ?? '',
    source: p.result === '보완 요청' ? (p.source ?? '') : '',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function projectOut(p: Project): Project {
  return {
    ...p,
    processes: p.processes.map((r) => ({ name: r.name, cover: r.cover, coverDate: r.coverDate, answer: r.answer, note: r.note })),
  };
}

export async function exportProjectPackage(projectId: string, onProgress?: (done: number, total: number) => void): Promise<ExportResult> {
  // 읽기 전에 시각을 정한다 — 만드는 중에 고친 기록은 「아직 보내지 않은 기록」으로 남게
  const builtAt = Date.now();
  const db = await getDb();
  const project = await db.get('projects', projectId);
  if (!project) throw new Error('방문 기록을 찾을 수 없어요.');
  const [sheets, pins, photos, tombstones] = await Promise.all([
    db.getAllFromIndex('sheets', 'projectId', projectId),
    db.getAllFromIndex('pins', 'projectId', projectId),
    db.getAllFromIndex('photos', 'projectId', projectId),
    db.getAllFromIndex('tombstones', 'projectId', projectId),
  ]);
  sheets.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  pins.sort((a, b) => a.number - b.number);
  photos.sort((a, b) => a.createdAt - b.createdAt);
  const total = sheets.length + photos.length * 2;
  let done = 0;
  const tick = () => onProgress?.(++done, total * 2);
  const files: ZipInput[] = [];
  const missing: { kind: ItemKind; id: string }[] = [];
  const modified = new Date();

  const sheetMeta: Meta<Sheet>[] = [];
  for (const { blob, ...rest } of sheets) {
    if (rest.kind === 'noplan') {
      // 도면 없는 곳 — 그림 파일 없음
      tick();
      sheetMeta.push({ ...rest, kind: 'noplan', file: '' });
      continue;
    }
    const crc = await tryCrc(blob);
    tick();
    if (crc === null) {
      missing.push({ kind: 'sheet', id: rest.id });
      continue;
    }
    const file = `sheets/${rest.id}.${extFromMime(rest.mime)}`;
    files.push({ path: file, data: blob, modified, crc });
    sheetMeta.push({ ...rest, kind: 'plan', file });
  }
  const photoMeta: Meta<Photo>[] = [];
  for (const { blob, thumb, ...rest } of photos) {
    const crc = await tryCrc(blob);
    tick();
    if (crc === null) {
      missing.push({ kind: 'photo', id: rest.id });
      tick();
      continue;
    }
    const file = `photos/${rest.id}.${extFromMime(rest.mime, rest.origName)}`;
    files.push({ path: file, data: blob, modified: new Date(rest.takenAt || rest.createdAt), crc });
    // 작은 그림은 없어도 된다(가져올 때 원본으로 대신)
    const tcrc = thumb === blob ? crc : await tryCrc(thumb);
    tick();
    if (tcrc !== null && thumb.size !== blob.size) {
      const thumbFile = `thumbs/${rest.id}.jpg`;
      files.push({ path: thumbFile, data: thumb, modified, crc: tcrc });
      photoMeta.push({ ...rest, file, thumbFile });
    } else photoMeta.push({ ...rest, file });
  }
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    exportedAt: builtAt,
    project: projectOut(project),
    sheets: sheetMeta,
    pins: pins.map(pinOut),
    photos: photoMeta,
    tombstones,
    missing,
  };
  const head: ZipInput[] = [
    { path: MANIFEST_NAME, data: new Blob([JSON.stringify(manifest, null, 1)], { type: 'application/json' }), modified },
    { path: 'README.txt', data: new Blob([README], { type: 'text/plain' }), modified },
  ];
  const all = [...head, ...files];
  const blob = await buildStoredZip(all, (d) => onProgress?.(total + Math.round((d / all.length) * total), total * 2));
  return {
    blob,
    fileName: packageFileName(project, builtAt),
    builtAt,
    skipped: missing.length,
    counts: { sheets: sheetMeta.length, pins: pins.length, photos: photoMeta.length },
  };
}

export class PackageError extends Error {}

export interface ImportResult {
  projectId: string;
  projectName: string;
  merged: boolean;
  added: { pins: number; photos: number; sheets: number };
  renumbered: number;
  deleted: number;
  /** 보낸 기기에서 읽지 못해 빠져 있던 파일 수 */
  missingInPackage: number;
}

// ── 들어온 내용 확인(조작되거나 깨진 파일 막기) ───────────────────────────

const str = (v: unknown, max = 5000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const baseMime = (m: unknown) => str(m, 100).split(';')[0].trim().toLowerCase();
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const isPath = (v: unknown): v is string => typeof v === 'string' && /^(sheets|photos|thumbs)\/[A-Za-z0-9_-]{1,64}\.[a-z0-9]{1,5}$/.test(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | '' => (list.includes(v as T) ? (v as T) : '');

function bad(what: string): never {
  throw new PackageError(`기록 파일 안의 ${what} 정보가 올바르지 않아요. 휴대폰에서 파일을 다시 만들어 옮겨 주세요.`);
}

function normalizeProcesses(v: unknown): ProcessRow[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: ProcessRow[] = [];
  for (const r of v.slice(0, 60)) {
    const name = str(r?.name, 40).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      cover: str(r?.cover, 40),
      coverDate: str(r?.coverDate, 40),
      answer: oneOf(PROCESS_ANSWERS, r?.answer) as ProcessAnswer,
      note: str(r?.note, 500),
    });
  }
  return out;
}

function normalize(m: PackageManifest): PackageManifest {
  if (!m || typeof m !== 'object' || !m.project || !isId(m.project.id)) bad('방문');
  const pid = m.project.id;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const stage = isStage(m.project.stage) ? m.project.stage : bad('단계');
  const project: Project = {
    id: pid,
    name: str(m.project.name, 200) || '이름 없는 현장',
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(m.project.date)) ? m.project.date : new Date().toISOString().slice(0, 10),
    stage,
    // 앞자리는 단계에서 정한다(파일 안 글자와 다르면 단계가 맞음)
    prefix: prefixOf(stage),
    nextNumber: Math.max(1, Math.round(num(m.project.nextNumber, 1))),
    processes: normalizeProcesses(m.project.processes),
    createdAt: num(m.project.createdAt, Date.now()),
    updatedAt: num(m.project.updatedAt, Date.now()),
    lastExportedAt: m.project.lastExportedAt === undefined ? undefined : num(m.project.lastExportedAt),
    metaUpdatedAt: m.project.metaUpdatedAt === undefined ? undefined : num(m.project.metaUpdatedAt),
    processesUpdatedAt: m.project.processesUpdatedAt === undefined ? undefined : num(m.project.processesUpdatedAt),
  };
  const sheets = arr<Meta<Sheet>>(m.sheets).map((s) => {
    if (s?.kind === 'noplan') {
      if (!isId(s.id)) bad('도면');
      return { id: s.id, projectId: pid, name: str(s.name, 40) || '도면 없는 곳', order: num(s.order), kind: 'noplan' as const, file: '', mime: '', width: 0, height: 0, createdAt: num(s.createdAt), updatedAt: num(s.updatedAt) };
    }
    if (!isId(s?.id) || !isPath(s.file)) bad('도면');
    const mime = baseMime(s.mime);
    if (!SHEET_MIMES.has(mime)) bad('도면 그림 형식');
    return {
      id: s.id,
      projectId: pid,
      name: str(s.name, 40) || '도면',
      order: num(s.order),
      kind: 'plan' as const,
      file: s.file,
      mime,
      width: Math.max(1, num(s.width, 1)),
      height: Math.max(1, num(s.height, 1)),
      createdAt: num(s.createdAt),
      updatedAt: num(s.updatedAt),
    };
  });
  const pins = arr<Pin>(m.pins).map((p) => {
    if (!isId(p?.id) || !isId(p.sheetId)) bad('핀');
    const result = 'result' in p ? (oneOf(RESULTS, p.result) as Result) : undefined;
    return {
      id: p.id,
      projectId: pid,
      sheetId: p.sheetId,
      number: Math.max(1, Math.round(num(p.number, 1))),
      x: clamp01(num(p.x, 0.5)),
      y: clamp01(num(p.y, 0.5)),
      location: str(p.location, 200),
      memo: str(p.memo, 5000),
      // 칸이 아예 없으면 undefined(합칠 때 이 기기 값 유지), 칸이 있으면 빈 값도 그대로(지운 것도 전해지게)
      measures: Array.isArray(p.measures)
        ? p.measures.slice(0, 30).map((x) => ({ name: str(x?.name, 30), value: str(x?.value, 30), unit: str(x?.unit, 10) }))
        : undefined,
      process: 'process' in p ? str(p.process, 40) : undefined,
      result,
      source: 'source' in p ? (result === '보완 요청' ? (oneOf(SOURCES, p.source) as Source) : '') : undefined,
      createdAt: num(p.createdAt),
      updatedAt: num(p.updatedAt),
    };
  });
  const photos = arr<Meta<Photo>>(m.photos).map((p) => {
    if (!isId(p?.id) || !isId(p.pinId) || !isPath(p.file) || (p.thumbFile !== undefined && !isPath(p.thumbFile))) bad('사진');
    const mime = baseMime(p.mime);
    return {
      id: p.id,
      projectId: pid,
      pinId: p.pinId,
      file: p.file,
      thumbFile: p.thumbFile,
      // 그림이 아닌 형식(html·svg 등)은 받지 않는다
      mime: IMAGE_MIMES.has(mime) ? mime : 'application/octet-stream',
      origName: str(p.origName, 200),
      size: num(p.size),
      takenAt: num(p.takenAt),
      createdAt: num(p.createdAt),
      updatedAt: p.updatedAt === undefined ? undefined : num(p.updatedAt),
    };
  });
  const kinds: ItemKind[] = ['sheet', 'pin', 'photo'];
  const tombstones = arr<Tombstone>(m.tombstones)
    .filter((t) => isId(t?.id) && kinds.includes(t.kind) && t.projectId === pid)
    .map((t) => {
      const n = Number(t.number);
      return { id: t.id, projectId: pid, kind: t.kind, deletedAt: num(t.deletedAt), ...(t.kind === 'pin' && Number.isInteger(n) && n > 0 ? { number: n } : {}) };
    });
  return { format: PACKAGE_FORMAT, version: m.version, exportedAt: num(m.exportedAt), project, sheets, pins, photos, tombstones, missing: arr(m.missing) };
}

/** 압축을 풀었다가 폴더째 다시 묶은 경우에도 찾는다(가장 얕은 record.json) */
function findManifest(entries: Map<string, ZipEntryRef>): { entry: ZipEntryRef; prefix: string } | null {
  let best: { entry: ZipEntryRef; prefix: string } | null = null;
  for (const [path, entry] of entries) {
    if (path !== MANIFEST_NAME && !path.endsWith('/' + MANIFEST_NAME)) continue;
    const prefix = path.slice(0, path.length - MANIFEST_NAME.length);
    if (!best || prefix.length < best.prefix.length) best = { entry, prefix };
  }
  return best;
}

/** 값이 undefined 인 칸은 빼고(합칠 때 이 기기 값을 덮지 않게) */
function definedOnly<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/**
 * 기록 파일을 연다. 같은 방문이 이미 있으면 합친다:
 * - 방문 이름·날짜·단계: 더 나중에 고친 쪽(metaUpdatedAt) / 공정 표: 더 나중에 고친 쪽(processesUpdatedAt)
 * - 도면·핀: 더 나중에 고친 쪽을 남긴다
 * - 사진: 없는 것만 더한다(원본은 바뀌지 않음)
 * - 지운 기록: 지운 뒤에 이 기기에서 고친 적이 없을 때만 여기서도 지운다
 * - 다른 기기 핀이 이 기기의 다른 핀과 같은 번호면 그 핀에 다음 번호(nextNumber)를 준다
 * - 쓰기 전에 모든 파일의 CRC를 확인한다(옮기다 깨진 파일을 원본으로 들이지 않게)
 */
export async function importProjectPackage(file: Blob, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  let entries: Map<string, ZipEntryRef>;
  try {
    entries = await readZip(file);
  } catch (e) {
    throw new PackageError(e instanceof Error ? e.message : '파일을 읽을 수 없어요.');
  }
  const found = findManifest(entries);
  if (!found) throw new PackageError('진단 체크 기록 파일이 아니에요. 「PC로 보내기」로 만든 zip을 골라 주세요.');
  let raw: PackageManifest;
  try {
    raw = JSON.parse(await (await found.entry.blob()).text());
  } catch {
    throw new PackageError('기록 목록이 손상됐어요. 파일을 다시 옮겨 주세요.');
  }
  if (raw?.format !== PACKAGE_FORMAT) throw new PackageError('진단 체크 기록 파일이 아니에요.');
  if (num(raw.version) > PACKAGE_VERSION) throw new PackageError('더 새 버전의 앱에서 만든 파일이에요. 앱을 새 버전으로 다시 연 뒤 열어 주세요.');
  const manifest = normalize(raw);

  const need = (path: string) => {
    const e = entries.get(found.prefix + path);
    if (!e) throw new PackageError(`파일 안에 ${path} 가 없어요. 파일이 덜 옮겨졌을 수 있어요.`);
    return e;
  };
  const wanted: { path: string; mime: string }[] = [
    ...manifest.sheets.filter((s) => s.kind !== 'noplan').map((s) => ({ path: s.file, mime: s.mime })),
    ...manifest.photos.flatMap((p) => [{ path: p.file, mime: p.mime }, ...(p.thumbFile ? [{ path: p.thumbFile, mime: 'image/jpeg' }] : [])]),
  ];
  const total = wanted.length + manifest.sheets.length + manifest.photos.length + 1;
  let done = 0;
  const step = () => onProgress?.(++done, total);

  // 1) 모든 파일이 있고 깨지지 않았는지 먼저 확인(반쯤 들어가는 일을 막는다)
  const blobs = new Map<string, Blob>();
  for (const w of wanted) {
    const e = need(w.path);
    const b = await e.blob(w.mime);
    if ((await crc32OfBlob(b)) !== e.crc) throw new PackageError(`파일이 옮기는 중에 깨졌어요(${w.path}). 휴대폰에서 파일을 다시 옮겨 주세요.`);
    blobs.set(w.path, b);
    step();
  }

  const db = await getDb();
  const projectId = manifest.project.id;
  const existingProject = await db.get('projects', projectId);
  const merged = !!existingProject;

  // 2) 지운 기록 — 핀·사진 먼저, 층은 마지막(층 위에 살아남은 핀이 있으면 층을 지우지 않음)
  const localTombList = await db.getAllFromIndex('tombstones', 'projectId', projectId);
  const localTombs = new Set(localTombList.map((t) => t.id));
  const applied = new Set<string>();
  let deleted = 0;
  const storeOf = (k: ItemKind) => (k === 'sheet' ? 'sheets' : k === 'pin' ? 'pins' : 'photos');
  const order: ItemKind[] = ['photo', 'pin', 'sheet'];
  for (const kind of order) {
    for (const t of manifest.tombstones.filter((x) => x.kind === kind)) {
      const store = storeOf(kind);
      const cur = (await db.get(store, t.id)) as { projectId: string; updatedAt?: number; createdAt: number } | undefined;
      if (cur && cur.projectId !== projectId) continue; // 다른 방문의 기록은 건드리지 않는다
      if (cur && (cur.updatedAt ?? cur.createdAt) > t.deletedAt) continue; // 지운 뒤에 여기서 고침 → 남긴다
      if (cur && kind === 'pin') {
        // 핀을 지우면 그 핀의 사진도
        for (const k of await db.getAllKeysFromIndex('photos', 'pinId', t.id)) {
          await db.delete('photos', k);
          await db.put('tombstones', { id: k, projectId, kind: 'photo', deletedAt: t.deletedAt });
        }
      }
      if (cur && kind === 'sheet') {
        const survivors = (await db.getAllFromIndex('pins', 'sheetId', t.id)).filter((p) => !applied.has(p.id));
        if (survivors.length) continue; // 이 층에 아직 핀이 있으면 층을 남긴다
      }
      if (cur) {
        await db.delete(store, t.id);
        deleted += 1;
      }
      await db.put('tombstones', t);
      applied.add(t.id);
    }
  }
  const isDeleted = (id: string) => localTombs.has(id) || applied.has(id);

  // 3) 층
  const added = { pins: 0, photos: 0, sheets: 0 };
  for (const s of manifest.sheets) {
    step();
    if (isDeleted(s.id)) continue;
    const cur = await db.get('sheets', s.id);
    if (cur && (cur.projectId !== projectId || cur.updatedAt >= s.updatedAt)) continue;
    const { file, ...meta } = s;
    if (cur && meta.kind === 'noplan' && !isNoPlan(cur)) {
      // 이 기기에서 「그림 넣기」를 한 곳인데 들어온 쪽은 아직 도면 없는 곳 → 이름·순서만 받고 그림은 지킨다
      await db.put('sheets', { ...cur, name: meta.name, order: meta.order, updatedAt: meta.updatedAt });
      continue;
    }
    await db.put('sheets', { ...meta, blob: meta.kind === 'noplan' ? new Blob([]) : blobs.get(file)! });
    if (!cur) added.sheets += 1;
  }

  // 4) 핀(번호 충돌 정리 — 방문 하나에 한 줄이라 층 상관없이 본다)
  const existingPins = await db.getAllFromIndex('pins', 'projectId', projectId);
  const existingById = new Map(existingPins.map((p) => [p.id, p]));
  const toWrite: Pin[] = [];
  for (const p of manifest.pins) {
    if (isDeleted(p.id) || isDeleted(p.sheetId)) continue;
    const cur = existingById.get(p.id) ?? (await db.get('pins', p.id));
    if (cur && (cur.projectId !== projectId || cur.updatedAt >= p.updatedAt)) continue;
    // 파일에 없는 칸은 이 기기 값을 지킨다. 번호는 이 휴대폰 번호 그대로(다시 열 때마다 옮겨 다니지 않게)
    toWrite.push(cur ? { ...cur, ...definedOnly(p), number: cur.number } : p);
  }
  // 지운 번호(이 휴대폰 + 파일) — 다시 주지 않는다
  const deletedNumbers = [...localTombList, ...manifest.tombstones].filter((t) => t.kind === 'pin' && t.number !== undefined).map((t) => t.number!);
  const { pins: resolved, changed: renumbered, nextNumber } = resolveNumberConflicts(existingPins, toWrite, {
    localNext: existingProject?.nextNumber ?? 1,
    incomingNext: manifest.project.nextNumber,
    deletedNumbers,
  });
  for (const p of resolved) {
    if (!existingById.has(p.id)) added.pins += 1;
    await db.put('pins', p);
  }

  // 5) 사진(한 장씩 따로 저장 — 큰 묶음도 메모리를 적게 쓴다). 핀이 없는 사진은 들이지 않는다.
  const pinExists = async (id: string) => !!(await db.getKey('pins', id));
  for (const ph of manifest.photos) {
    step();
    if (isDeleted(ph.id) || isDeleted(ph.pinId) || !(await pinExists(ph.pinId))) continue;
    if (await db.getKey('photos', ph.id)) continue;
    const { file, thumbFile, ...meta } = ph;
    const blob = blobs.get(file)!;
    const thumb = thumbFile ? blobs.get(thumbFile)! : blob;
    await db.put('photos', { ...meta, blob, thumb } as Photo);
    added.photos += 1;
  }

  // 6) 방문 정보(가져온 뒤 바뀐 것이 없으므로 '파일로 만든 뒤 바뀐 기록 없음' 상태로 둔다)
  // 단, 이 기기에 아직 파일로 만들지 않은 변경이 있었다면 그 표시는 그대로 남긴다.
  const incoming = manifest.project;
  const base = existingProject && existingProject.updatedAt >= incoming.updatedAt ? existingProject : incoming;
  // 이름·날짜·단계는 그것을 고친 시각으로, 공정 표도 따로 — 기록만 고친 기기의 옛 값이 새 값을 덮지 않게
  const metaAt = (p: Project) => p.metaUpdatedAt ?? p.createdAt;
  const procAt = (p: Project) => p.processesUpdatedAt ?? p.createdAt;
  const metaFrom = existingProject && metaAt(existingProject) !== metaAt(incoming) ? (metaAt(existingProject) > metaAt(incoming) ? existingProject : incoming) : base;
  const procFrom = existingProject && procAt(existingProject) !== procAt(incoming) ? (procAt(existingProject) > procAt(incoming) ? existingProject : incoming) : base;
  const maxOf = (a?: number, b?: number) => {
    const v = [a, b].filter((x): x is number => x !== undefined);
    return v.length ? Math.max(...v) : undefined;
  };
  const now = Date.now();
  const localPending = !!existingProject && existingProject.updatedAt > (existingProject.lastExportedAt ?? 0);
  await db.put('projects', {
    ...base,
    name: metaFrom.name,
    date: metaFrom.date,
    stage: metaFrom.stage,
    prefix: prefixOf(metaFrom.stage),
    metaUpdatedAt: maxOf(existingProject?.metaUpdatedAt, incoming.metaUpdatedAt),
    processes: procFrom.processes,
    processesUpdatedAt: maxOf(existingProject?.processesUpdatedAt, incoming.processesUpdatedAt),
    nextNumber,
    createdAt: existingProject?.createdAt ?? incoming.createdAt,
    updatedAt: now,
    lastExportedAt: localPending ? existingProject!.lastExportedAt : now,
  });
  step();
  emitChange(projectId);
  return { projectId, projectName: metaFrom.name, merged, added, renumbered, deleted, missingInPackage: manifest.missing?.length ?? 0 };
}
