/** 기록을 글로 보이게 하는 작은 순수 함수들(번호 이름표·잰 값·끝내기 전 확인 수). 화면과 무관. */
import type { Measure, Pin, ProcessRow, Project } from './types';

/** 보고서 번호: 앞자리-번호(예: ①-3). 앞자리가 없으면 번호만 */
export function pinLabel(prefix: string, number: number): string {
  return prefix ? `${prefix}-${number}` : String(number);
}

export function formatMeasure(m: Measure): string {
  const v = m.value.trim();
  return `${m.name.trim() || '잰 값'} ${v}${v && m.unit ? ` ${m.unit}` : ''}`;
}

/** 채운 잰 값만 */
export function filledMeasures(p: Pick<Pin, 'measures'>): Measure[] {
  return (p.measures ?? []).filter((m) => m.value.trim() !== '');
}

/** 글의 첫 줄(빈 줄은 건너뜀) */
export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((s) => s.trim())
      .find(Boolean) ?? ''
  );
}

export interface EndCheckSummary {
  /** 결과가 빈 핀(번호 순) */
  emptyResult: Pin[];
  /** 공정이 빈 핀(번호 순) */
  emptyProcess: Pin[];
  /** 공정 표에 없는 공정을 고른 핀(공정 표에서 지운 공정 · 다른 휴대폰에서 온 공정) */
  unknownProcess: Pin[];
  /** 답이 빈 공정 */
  unanswered: ProcessRow[];
  /** 보완 요청 핀(번호 순) */
  requests: Pin[];
  /** 보완 요청인데 출처를 안 고른 핀 수 */
  requestsWithoutSource: number;
}

/** 끝내기 전 확인 화면의 숫자들 — 막지는 않고 보여 주기만 한다 */
export function endCheckSummary(project: Pick<Project, 'processes'>, pins: Pin[]): EndCheckSummary {
  const sorted = [...pins].sort((a, b) => a.number - b.number);
  const requests = sorted.filter((p) => p.result === '보완 요청');
  const names = new Set(project.processes.map((r) => r.name));
  return {
    emptyResult: sorted.filter((p) => !p.result),
    emptyProcess: sorted.filter((p) => !(p.process ?? '').trim()),
    unknownProcess: sorted.filter((p) => !!(p.process ?? '').trim() && !names.has((p.process ?? '').trim())),
    unanswered: project.processes.filter((r) => !r.answer),
    requests,
    requestsWithoutSource: requests.filter((p) => !p.source).length,
  };
}

/** 끝내기 전 확인 · PC로 보내기 화면의 빨간 수(0이면 화면에서 빨갛게 하지 않는다). 막지는 않는다. */
export function gapTexts(s: EndCheckSummary): { key: 'emptyResult' | 'emptyProcess' | 'unknownProcess' | 'unanswered'; count: number; text: string }[] {
  return [
    { key: 'emptyResult', count: s.emptyResult.length, text: `결과가 빈 번호 ${s.emptyResult.length}곳` },
    { key: 'emptyProcess', count: s.emptyProcess.length, text: `공정이 빈 번호 ${s.emptyProcess.length}곳` },
    { key: 'unknownProcess', count: s.unknownProcess.length, text: `공정 표에 없는 공정 ${s.unknownProcess.length}곳` },
    { key: 'unanswered', count: s.unanswered.length, text: `답 없는 공정 ${s.unanswered.length}개` },
  ];
}
