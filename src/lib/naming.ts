/** 이름 규칙 — 층 이름 짐작, 파일 이름 다듬기, 날짜·크기 글. 화면과 무관한 순수 함수만 둔다. */

/** 도면 파일 이름에서 층 이름을 짐작한다. 예: plan_B1.png → 지하1층, 3F.pdf → 3층, RF → 옥상 */
export function guessFloorName(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '').trim();
  let m = stem.match(/지하\s*(\d+)\s*층/);
  if (m) return `지하${Number(m[1])}층`;
  m = stem.match(/(\d+)\s*층/);
  if (m) return `${Number(m[1])}층`;
  if (/옥상|지붕|옥탑/.test(stem)) return '옥상';
  m = stem.match(/(?:^|[^a-z])b\s*(\d+)\s*f?(?:$|[^a-z0-9])/i);
  if (m) return `지하${Number(m[1])}층`;
  if (/(?:^|[^a-z])(?:rf|r|ph)(?:$|[^a-z0-9])/i.test(stem)) return '옥상';
  m = stem.match(/(?:^|[^a-z0-9])(\d+)\s*f(?:$|[^a-z])/i) || stem.match(/(?:^|[^a-z0-9])f\s*(\d+)(?:$|[^a-z0-9])/i);
  if (m) return `${Number(m[1])}층`;
  const cleaned = stem.replace(/^check[_-]?/i, '').trim();
  return cleaned || '도면';
}

/** 층 순서: 지하 깊은 층 → 지상 → 옥상 → 그 밖 */
export function floorSortKey(name: string): number {
  let m = name.match(/^지하(\d+)층$/);
  if (m) return -Number(m[1]);
  m = name.match(/^(\d+)층$/);
  if (m) return Number(m[1]);
  if (name === '옥상') return 1000;
  return 2000;
}

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/** 파일 이름에 쓸 수 있게 다듬는다: 금지 글자·빈칸을 빼고 길이를 줄인다. */
export function cleanForFileName(text: string, maxLen = 30): string {
  const s = text
    .normalize('NFC')
    .replace(FORBIDDEN, '')
    .replace(/\s+/g, '')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return Array.from(s).slice(0, maxLen).join('');
}

export function padNumber(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

const IMAGE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
};

/** 형식을 모를 때 원래 파일 이름에서 가져와도 되는 확장자(그림만 — 실행 파일 이름이 되지 않게) */
const SAFE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif']);

export function extFromMime(mime: string, fallbackName = ''): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (IMAGE_EXT[base]) return IMAGE_EXT[base];
  const m = fallbackName.match(/\.([a-z0-9]{1,5})$/i);
  if (m && SAFE_EXT.has(m[1].toLowerCase())) return m[1].toLowerCase();
  return 'jpg';
}

/** 2026-12-02 → 2026.12.02 */
export function formatDate(iso: string): string {
  return iso.replace(/-/g, '.');
}

export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = padNumber(now.getMonth() + 1);
  const d = padNumber(now.getDate());
  return `${y}-${m}-${d}`;
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${todayIso(d).replace(/-/g, '.')} ${padNumber(d.getHours())}:${padNumber(d.getMinutes())}`;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))}KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)}MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)}GB`;
}
