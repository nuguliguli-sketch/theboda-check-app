/**
 * 번호 규칙(docs/07 4장): 방문 하나에 한 줄로 이어 매긴다(층이 여러 장이어도 한 줄).
 * 다시 매기지 않고, 지운 번호는 다시 쓰지 않는다 — 현장 책임자에게 말한 번호와 보고서 번호가 같게.
 */
import type { Pin, Project } from './types';

/** 다음 번호: 방문의 nextNumber 와 남아 있는 핀의 가장 큰 번호 + 1 중 큰 것(가져오기 등으로 어긋나도 겹치지 않게) */
export function nextNumberFor(project: Pick<Project, 'nextNumber'>, pins: Pick<Pin, 'number'>[]): number {
  let max = 0;
  for (const p of pins) if (p.number > max) max = p.number;
  return Math.max(1, Math.round(project.nextNumber || 1), max + 1);
}

export interface ConflictOptions {
  /** 가져오기 전 이 휴대폰의 다음 번호(이 방문이 처음이면 1) — 이보다 작은 번호는 이 휴대폰이 이미 썼거나 지운 번호 */
  localNext: number;
  /** 파일에 적힌 다음 번호 */
  incomingNext: number;
  /** 지운 핀의 번호(이 휴대폰 + 파일의 지운 기록) — 다시 주지 않는다 */
  deletedNumbers?: Iterable<number>;
}

/**
 * 다른 휴대폰에서 만든 파일을 열 때 번호 정리(방문 하나에 한 줄이라 층 상관없이 본다).
 * - 이 휴대폰에 이미 있는 핀(같은 id)은 이 휴대폰 번호 그대로 — 파일을 다시 열 때마다 번호가 옮겨 다니지 않게.
 * - 새로 들어오는 핀은 번호가 (가져오기 전) 이 휴대폰의 다음 번호보다 작거나, 이미 쓰는 번호 · 지운 번호이면 겹침 → 다음 번호를 준다.
 * 돌려주는 nextNumber 는 남은 번호 · 지운 번호 모두보다 크다(방문의 nextNumber 로 저장).
 */
export function resolveNumberConflicts(existing: Pin[], incoming: Pin[], opts: ConflictOptions): { pins: Pin[]; changed: number; nextNumber: number } {
  const existingById = new Map(existing.map((p) => [p.id, p]));
  const taken = new Set<number>(existing.map((p) => p.number));
  for (const n of opts.deletedNumbers ?? []) if (Number.isFinite(n)) taken.add(n);
  let max = 0;
  for (const n of taken) if (n > max) max = n;
  for (const p of incoming) if (!existingById.has(p.id) && p.number > max) max = p.number;
  let next = Math.max(1, Math.round(opts.localNext || 1), Math.round(opts.incomingNext || 1), max + 1);
  const localNext = Math.round(opts.localNext || 1);
  let changed = 0;
  const out: Pin[] = [];
  for (const p of [...incoming].sort((a, b) => a.number - b.number || a.createdAt - b.createdAt)) {
    const cur = existingById.get(p.id);
    if (cur) {
      out.push(p.number === cur.number ? p : { ...p, number: cur.number });
      continue;
    }
    if (!Number.isInteger(p.number) || p.number < 1 || p.number < localNext || taken.has(p.number)) {
      const moved = { ...p, number: next };
      next += 1;
      taken.add(moved.number);
      out.push(moved);
      changed += 1;
    } else {
      taken.add(p.number);
      out.push(p);
    }
  }
  return { pins: out, changed, nextNumber: next };
}
