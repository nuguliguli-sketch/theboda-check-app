import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { buildStoredZip, crc32Update, readZip } from '../src/lib/zip';

describe('zip', () => {
  it('CRC32 표준값', () => {
    expect(crc32Update(0, new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('만든 zip을 다른 프로그램(fflate)도 읽고, 우리도 다시 읽는다', async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 123).map((_, i) => (i * 7) & 0xff);
    const blob = await buildStoredZip([
      { path: 'record.json', data: new Blob(['{"a":1}']) },
      { path: 'photos/abc.jpg', data: new Blob([big]) },
      { path: 'empty.txt', data: new Blob([]) },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const other = unzipSync(bytes);
    expect(Object.keys(other).sort()).toEqual(['empty.txt', 'record.json', 'photos/abc.jpg'].sort());
    expect(other['photos/abc.jpg'].length).toBe(big.length);

    const ours = await readZip(blob);
    const photo = await ours.get('photos/abc.jpg')!.blob('image/jpeg');
    expect(photo.type).toBe('image/jpeg');
    const back = new Uint8Array(await photo.arrayBuffer());
    expect(back.length).toBe(big.length);
    expect(crc32Update(0, back)).toBe(crc32Update(0, big));
    expect(await (await ours.get('record.json')!.blob()).text()).toBe('{"a":1}');
  });

  it('압축된(deflate) zip도 읽는다', async () => {
    const z = zipSync({ 'a.txt': strToU8('가나다'.repeat(100)) }, { level: 9 });
    const ours = await readZip(new Blob([z as BlobPart]));
    expect(await (await ours.get('a.txt')!.blob()).text()).toBe('가나다'.repeat(100));
  });

  it('zip이 아니면 알기 쉬운 오류', async () => {
    await expect(readZip(new Blob(['hello']))).rejects.toThrow(/zip 파일이 아니/);
  });
});
