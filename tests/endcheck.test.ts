/** 끝내기 전 확인의 숫자(docs/07 5장) — 결과가 빈 번호 · 답 없는 공정 · 보완 요청 */
import { describe, expect, it } from 'vitest';
import { endCheckSummary, firstLine, formatMeasure, gapTexts } from '../src/lib/record';
import { defaultProcesses, type Pin } from '../src/lib/types';

const pin = (number: number, more: Partial<Pin> = {}): Pin => ({
  id: `p${number}`, projectId: 'p', sheetId: 's', number, x: 0.5, y: 0.5, location: '', memo: '', createdAt: number, updatedAt: number, ...more,
});

describe('끝내기 전 확인', () => {
  it('결과가 빈 번호 · 답 없는 공정 · 보완 요청을 센다', () => {
    const processes = defaultProcesses().map((r, i) => (i < 3 ? { ...r, answer: '봄' as const } : r));
    const pins = [
      pin(4, { result: '보완 요청', source: '최종 설계' }),
      pin(1, { result: '' }),
      pin(2, { result: '기준 충족' }),
      pin(3),
      pin(5, { result: '보완 요청' }),
      pin(6, { result: '기록' }),
    ];
    const s = endCheckSummary({ processes }, pins);
    expect(s.emptyResult.map((p) => p.number)).toEqual([1, 3]);
    expect(s.unanswered.length).toBe(12 - 3);
    expect(s.requests.map((p) => p.number)).toEqual([4, 5]);
    expect(s.requestsWithoutSource).toBe(1);
  });

  it('공정이 빈 번호 · 공정 표에 없는 공정도 센다(막지는 않음)', () => {
    const processes = defaultProcesses().filter((r) => r.name !== '가구');
    const pins = [pin(1, { process: '설비' }), pin(2), pin(3, { process: '가구' }), pin(4, { process: '  ' }), pin(5, { process: '줄눈' })];
    const s = endCheckSummary({ processes }, pins);
    expect(s.emptyProcess.map((p) => p.number)).toEqual([2, 4]);
    expect(s.unknownProcess.map((p) => p.number)).toEqual([3, 5]);
    expect(gapTexts(s).map((g) => g.text)).toEqual(['결과가 빈 번호 5곳', '공정이 빈 번호 2곳', '공정 표에 없는 공정 2곳', '답 없는 공정 11개']);
  });

  it('모두 채우면 0', () => {
    const processes = defaultProcesses().map((r) => ({ ...r, answer: '없음' as const }));
    const s = endCheckSummary({ processes }, [pin(1, { result: '참고 의견', process: '설비' })]);
    expect([s.emptyResult.length, s.unanswered.length, s.requests.length, s.emptyProcess.length, s.unknownProcess.length]).toEqual([0, 0, 0, 0, 0]);
  });

  it('기본 공정 표 12개', () => {
    expect(defaultProcesses().map((r) => r.name)).toEqual(['철거', '설비', '방수', '전기', '목공', '바닥', '타일', '창호', '가구', '도장', '도배', '기타']);
    expect(defaultProcesses()[0]).toEqual({ name: '철거', cover: '', coverDate: '', answer: '', note: '' });
  });

  it('글 도우미', () => {
    expect(firstLine('\n  배관 연결까지 됨 \n방수 전')).toBe('배관 연결까지 됨');
    expect(formatMeasure({ name: '높이', value: '1780', unit: 'mm' })).toBe('높이 1780 mm');
  });
});
