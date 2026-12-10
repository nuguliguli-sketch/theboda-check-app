import { describe, expect, it } from 'vitest';
import { cleanForFileName, extFromMime, floorSortKey, guessFloorName } from '../src/lib/naming';
import { packageFileName } from '../src/lib/pkg';

describe('guessFloorName', () => {
  it.each([
    ['check_B1.png', '지하1층'],
    ['check_B3.png', '지하3층'],
    ['check_F1.png', '1층'],
    ['check_F7.png', '7층'],
    ['check_R.png', '옥상'],
    ['지하2층 평면도.pdf', '지하2층'],
    ['3층평면도.png', '3층'],
    ['B1F.png', '지하1층'],
    ['1F.jpg', '1층'],
    ['12F_plan.png', '12층'],
    ['RF.png', '옥상'],
    ['옥탑 평면.png', '옥상'],
    ['평면도.png', '평면도'],
    ['floor.png', 'floor'],
  ])('%s → %s', (input, want) => {
    expect(guessFloorName(input)).toBe(want);
  });
});

describe('floorSortKey', () => {
  it('지하 → 지상 → 옥상 → 기타', () => {
    const names = ['옥상', '2층', '지하1층', '도면', '1층', '지하3층'];
    expect([...names].sort((a, b) => floorSortKey(a) - floorSortKey(b))).toEqual(['지하3층', '지하1층', '1층', '2층', '옥상', '도면']);
  });
});

describe('파일 이름', () => {
  it('금지 글자·빈칸 제거', () => {
    expect(cleanForFileName(' 남자 화장실/천장 : "누수"? ')).toBe('남자화장실천장누수');
  });
  it('PC로 보낼 파일 이름 = 진단체크_<현장>_<날짜>_<만든 시각>.zip', () => {
    const at = new Date(2026, 11, 22, 14, 30).getTime();
    expect(packageFileName({ name: '한빛아파트 욕실', date: '2026-12-22' }, at)).toBe('진단체크_한빛아파트욕실_2026-12-22_1430.zip');
    expect(packageFileName({ name: '///', date: '2026-12-22' }, new Date(2026, 11, 22, 9, 5).getTime())).toBe('진단체크_현장_2026-12-22_0905.zip');
  });
  it('확장자(그림만)', () => {
    expect(extFromMime('image/jpeg')).toBe('jpg');
    expect(extFromMime('', 'IMG_1.HEIC')).toBe('heic');
    expect(extFromMime('', 'run.exe')).toBe('jpg');
  });
});
