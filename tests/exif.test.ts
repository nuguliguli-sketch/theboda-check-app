/** 사진 속 촬영 시각(EXIF) 읽기 — 점검 기록 앱에서 이어 옴 */
import { describe, expect, it } from 'vitest';
import { parseExifTakenAt } from '../src/lib/exif';

/** 최소 JPEG: SOI + APP1(Exif, TIFF) + EOI */
function jpegWithExif(dateTime: string, offset: string | null, le = true): Uint8Array {
  const tiff: number[] = [];
  const w16 = (v: number) => (le ? tiff.push(v & 0xff, v >> 8) : tiff.push(v >> 8, v & 0xff));
  const w32 = (v: number) => (le ? tiff.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24) : tiff.push(v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff));
  tiff.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d]));
  w16(42);
  w32(8); // IFD0
  // IFD0: 항목 1개(0x8769 → Exif IFD)
  w16(1);
  const exifIfdAt = 8 + 2 + 12 + 4;
  w16(0x8769), w16(4), w32(1), w32(exifIfdAt);
  w32(0);
  // Exif IFD
  const entries = offset ? 2 : 1;
  w16(entries);
  const dataAt = exifIfdAt + 2 + entries * 12 + 4;
  const dt = [...dateTime].map((c) => c.charCodeAt(0)).concat([0]);
  w16(0x9003), w16(2), w32(dt.length), w32(dataAt);
  const off = offset ? [...offset].map((c) => c.charCodeAt(0)).concat([0]) : [];
  if (offset) w16(0x9011), w16(2), w32(off.length), w32(dataAt + dt.length);
  w32(0);
  tiff.push(...dt, ...off);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xd9]);
}

describe('촬영 시각(EXIF)', () => {
  it('시각대가 있으면 그대로(한국 +09:00)', () => {
    expect(parseExifTakenAt(jpegWithExif('2026:12:09 14:30:05', '+09:00'))).toBe(Date.UTC(2026, 11, 9, 5, 30, 5));
  });
  it('시각대가 없으면 이 기기 시각대로, 빅엔디언도', () => {
    expect(parseExifTakenAt(jpegWithExif('2026:12:09 14:30:05', null, false))).toBe(new Date(2026, 11, 9, 14, 30, 5).getTime());
  });
  it('말이 안 되는 시각은 버린다(99시·2월 31일·먼 미래)', () => {
    expect(parseExifTakenAt(jpegWithExif('2026:02:31 10:00:00', null))).toBeNull();
    expect(parseExifTakenAt(jpegWithExif('2026:03:01 99:99:99', null))).toBeNull();
    expect(parseExifTakenAt(jpegWithExif('9999:01:01 00:00:00', null))).toBeNull();
  });
  it('JPEG가 아니거나 EXIF가 없으면 null', () => {
    expect(parseExifTakenAt(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(parseExifTakenAt(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
  });
});

