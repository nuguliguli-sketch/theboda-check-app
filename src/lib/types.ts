/** 진단 체크 기록의 자료 모양. 내보내는 파일(record.json)의 약속은 `src/lib/pkg.ts` 맨 위 설명. */

/** 진단 체크 단계 — 앞자리(번호 앞에 붙는 글자)와 짝 */
export const STAGES = [
  { stage: '사전', prefix: '사' },
  { stage: '중간 ①', prefix: '①' },
  { stage: '중간 ②', prefix: '②' },
  { stage: '마무리', prefix: '마' },
] as const;
export type Stage = (typeof STAGES)[number]['stage'];

export function prefixOf(stage: Stage): string {
  return STAGES.find((s) => s.stage === stage)?.prefix ?? '';
}

export function isStage(v: unknown): v is Stage {
  return STAGES.some((s) => s.stage === v);
}

/** 표준 공정 목록(처음 값) — 현장에서 없는 것만 지운다 */
export const DEFAULT_PROCESSES = ['철거', '설비', '방수', '전기', '목공', '바닥', '타일', '창호', '가구', '도장', '도배', '기타'] as const;

/** 끝내기 전 확인의 답 */
export const PROCESS_ANSWERS = ['봄', '일부 봄', '못 봄', '없음'] as const;
export type ProcessAnswer = '' | (typeof PROCESS_ANSWERS)[number];

/** 공정 표 한 줄 */
export interface ProcessRow {
  /** 공정 이름(방문 안에서 겹치지 않음) */
  name: string;
  /** 이 공정을 덮는 공정(예: 설비 → 방수) */
  cover: string;
  /** 덮는 날(업체 일정표 글 그대로, 예: 12/22) */
  coverDate: string;
  /** 끝내기 전 확인: 봄 · 일부 봄 · 못 봄 · 없음(빈칸 = 아직 답 안 함) */
  answer: ProcessAnswer;
  /** 한 줄(본 모습 · 못 본 곳 · 이유 · 다음에 볼 방법) */
  note: string;
}

/** 진단 체크 한 번(한 현장의 한 번 방문). */
export interface Project {
  id: string;
  /** 현장 이름 */
  name: string;
  /** 진단 체크 날 YYYY-MM-DD */
  date: string;
  /** 단계: 사전 · 중간 ① · 중간 ② · 마무리 */
  stage: Stage;
  /** 번호 앞자리: 사 · ① · ② · 마 */
  prefix: string;
  /** 다음 핀 번호 — 방문 하나에 한 줄로 이어 매기고, 지운 번호는 다시 쓰지 않는다 */
  nextNumber: number;
  /** 공정 표 */
  processes: ProcessRow[];
  createdAt: number;
  updatedAt: number;
  /** 마지막으로 「PC로 보낼 파일」을 만든 시각 */
  lastExportedAt?: number;
  /** 이름·날짜·단계를 마지막으로 고친 시각(없으면 만든 때) — 가져올 때 옛 값이 새 값을 덮지 않게 */
  metaUpdatedAt?: number;
  /** 공정 표를 마지막으로 고친 시각(없으면 만든 때) */
  processesUpdatedAt?: number;
}

/** 층 하나의 도면 그림. */
export interface Sheet {
  id: string;
  projectId: string;
  /** 층 이름(예: 1층, 도면 없는 곳이면 「공용 배관」 등) */
  name: string;
  order: number;
  /**
   * 'plan' = 도면 그림이 있는 층(기본, 없으면 plan으로 본다)
   * 'noplan' = 도면 없는 곳(공용 배관·관리사무소 등) — 그림 없이 기록 목록만. blob 은 빈 Blob, 크기 0.
   */
  kind?: 'plan' | 'noplan';
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  createdAt: number;
  updatedAt: number;
}

export function isNoPlan(s: Pick<Sheet, 'kind'>): boolean {
  return s.kind === 'noplan';
}

/** 잰 값(이름: 값 단위) — 예: 높이 1780 mm */
export interface Measure {
  name: string;
  value: string;
  unit: string;
}

/** 현장에서 자주 재는 값 — 빠른 단추 */
export const QUICK_MEASURES: { name: string; unit: string }[] = [
  { name: '높이', unit: 'mm' },
  { name: '깊이', unit: 'mm' },
  { name: '폭', unit: 'mm' },
  { name: '기울기', unit: '%' },
  { name: '수분 배율', unit: '배' },
  { name: '시간', unit: '분' },
];

/** 결과 — 06 안내 · 02 협조확인서와 같은 다섯 말 */
export const RESULTS = ['기준 충족', '보완 요청', '참고 의견', '확인 못 함', '기록'] as const;
export type Result = '' | (typeof RESULTS)[number];

/** 보완 요청의 출처 — 업체가 받은 문서만 */
export const SOURCES = ['최종 설계', '협의 자료', '제품 설명서'] as const;
export type Source = '' | (typeof SOURCES)[number];

/** 도면 위 핀(= 기록 하나). 위치는 도면 크기에 대한 비율(0~1). 도면 없는 곳이면 x·y 는 쓰지 않는다. */
export interface Pin {
  id: string;
  projectId: string;
  sheetId: string;
  /** 방문 하나에 한 줄로 이어 매긴 번호(보고서 번호 = 앞자리-번호, 예: ①-3) */
  number: number;
  x: number;
  y: number;
  /** 자리 이름(예: 욕실 — 문 맞은편 벽) */
  location: string;
  /** 본 것 */
  memo: string;
  /** 잰 값 */
  measures?: Measure[];
  /** 공정(방문의 공정 표 이름 하나) */
  process?: string;
  /** 결과 */
  result?: Result;
  /** 출처(보완 요청일 때만) */
  source?: Source;
  createdAt: number;
  updatedAt: number;
}

export interface Photo {
  id: string;
  projectId: string;
  pinId: string;
  /** 찍은 원본 그대로 */
  blob: Blob;
  /** 화면용 작은 그림 */
  thumb: Blob;
  mime: string;
  origName: string;
  size: number;
  takenAt: number;
  createdAt: number;
  /** 작은 그림·촬영 시각을 나중에 고친 시각(없으면 createdAt) */
  updatedAt?: number;
}

export type ItemKind = 'sheet' | 'pin' | 'photo';

/** 지운 기록 — 다른 기기에서 파일을 다시 열어도 지운 것이 되살아나지 않게. */
export interface Tombstone {
  id: string;
  projectId: string;
  kind: ItemKind;
  deletedAt: number;
  /** 지운 핀의 번호(kind 'pin'만) — 다른 휴대폰에서 파일을 열어도 그 번호를 다시 주지 않게 */
  number?: number;
}

export interface ProjectData {
  project: Project;
  sheets: Sheet[];
  pins: Pin[];
  photos: Photo[];
}

/** 새 방문의 공정 표(표준 목록) */
export function defaultProcesses(): ProcessRow[] {
  return DEFAULT_PROCESSES.map((name) => ({ name, cover: '', coverDate: '', answer: '', note: '' }));
}
