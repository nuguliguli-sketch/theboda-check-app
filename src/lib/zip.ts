/**
 * zip 만들기·읽기.
 *
 * 사진은 이미 압축된 파일이라 다시 압축하지 않고(STORE) 이어 붙이기만 한다.
 * 이렇게 하면 원본 Blob을 메모리에 복사하지 않고 그대로 묶을 수 있어서
 * 사진 수백 장(1GB 가까이)도 휴대폰에서 멈추지 않는다. 읽을 때도 파일 일부만 잘라 읽는다.
 * 4GB가 넘는 묶음(ZIP64)은 만들지 않는다.
 */
import { inflateSync } from 'fflate';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32Update(crc: number, data: Uint8Array): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const CHUNK = 4 * 1024 * 1024;

/** Blob을 4MB씩 읽어 CRC를 구한다(전체를 메모리에 올리지 않음). */
export async function crc32OfBlob(blob: Blob): Promise<number> {
  let crc = 0;
  for (let off = 0; off < blob.size; off += CHUNK) {
    const part = new Uint8Array(await blob.slice(off, Math.min(off + CHUNK, blob.size)).arrayBuffer());
    crc = crc32Update(crc, part);
  }
  return crc;
}

export interface ZipInput {
  /** 묶음 안 경로(폴더는 / 로). 한글 가능 */
  path: string;
  data: Blob;
  modified?: Date;
  /** 미리 구한 CRC(있으면 다시 읽지 않음) */
  crc?: number;
}

/** 한 묶음에 넣을 수 있는 파일 수(ZIP64 없이 우리 리더가 읽을 수 있는 만큼) */
export const MAX_ENTRIES = 0xfffe;

const LIMIT = 0xffffffff;
const encoder = new TextEncoder();

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export class ZipTooLargeError extends Error {
  constructor() {
    super('기록이 4GB를 넘어 파일 하나로 만들 수 없어요. 겹쳐 찍은 사진을 지운 뒤 다시 만들어 주세요.');
  }
}

/** 압축 없이(STORE) zip을 만든다. onProgress(끝낸 개수, 전체 개수) */
export async function buildStoredZip(
  entries: ZipInput[],
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  if (entries.length > MAX_ENTRIES) throw new ZipTooLargeError();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let done = 0;
  for (const e of entries) {
    const name = encoder.encode(e.path);
    const crc = e.crc ?? (await crc32OfBlob(e.data));
    const size = e.data.size;
    if (size >= LIMIT || offset + 30 + name.length + size >= LIMIT) throw new ZipTooLargeError();
    const { time, date } = dosDateTime(e.modified ?? new Date());

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // 필요한 버전
    lv.setUint16(6, 0x0800, true); // 파일 이름 UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);

    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);

    parts.push(local, e.data);
    central.push(cd);
    offset += local.length + size;
    done += 1;
    onProgress?.(done, entries.length);
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  if (offset + cdSize + 22 >= LIMIT) throw new ZipTooLargeError();
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

export interface ZipEntryRef {
  path: string;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
  /** 내용을 Blob으로(STORE면 원본 파일의 일부를 잘라낸 것이라 메모리를 거의 쓰지 않음) */
  blob(type?: string): Promise<Blob>;
}

export class ZipReadError extends Error {}

/** zip 목록을 읽는다. 내용은 필요할 때 entry.blob()으로 꺼낸다. */
export async function readZip(file: Blob): Promise<Map<string, ZipEntryRef>> {
  const tailLen = Math.min(file.size, 22 + 0xffff);
  const tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipReadError('zip 파일이 아니거나 내용이 잘렸어요.');
  const ev = new DataView(tail.buffer, tail.byteOffset + eocd, 22);
  const count = ev.getUint16(10, true);
  const cdSize = ev.getUint32(12, true);
  const cdOffset = ev.getUint32(16, true);
  if (cdOffset === LIMIT || count === 0xffff) throw new ZipReadError('4GB가 넘는 묶음은 열 수 없어요.');
  if (cdOffset + cdSize > file.size) throw new ZipReadError('zip 파일 내용이 잘렸어요. 파일을 다시 옮겨 주세요.');
  const cd = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const utf8 = new TextDecoder('utf-8');
  let legacy: TextDecoder | null = null;
  const out = new Map<string, ZipEntryRef>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipReadError('zip 목록을 읽을 수 없어요.');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const nameBytes = cd.subarray(p + 46, p + 46 + nameLen);
    let path: string;
    if (flags & 0x0800) path = utf8.decode(nameBytes);
    else {
      try {
        legacy ??= new TextDecoder('euc-kr');
        path = legacy.decode(nameBytes);
      } catch {
        path = utf8.decode(nameBytes);
      }
    }
    p += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith('/')) continue;
    const ref: ZipEntryRef = {
      path,
      method,
      compressedSize,
      size,
      crc,
      async blob(type = '') {
        const lh = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
        if (lh.getUint32(0, true) !== 0x04034b50) throw new ZipReadError('zip 내용을 읽을 수 없어요.');
        const start = localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
        const raw = file.slice(start, start + compressedSize, type);
        if (method === 0) return raw;
        if (method === 8) {
          const data = inflateSync(new Uint8Array(await raw.arrayBuffer()), { out: new Uint8Array(size) });
          return new Blob([data as BlobPart], { type });
        }
        throw new ZipReadError('지원하지 않는 압축 방식이에요.');
      },
    };
    out.set(path, ref);
  }
  return out;
}
