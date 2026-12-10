/**
 * 끝내기 전 확인(docs/07 5장) — 현장을 떠나기 전 한 화면:
 * 공정마다 봄 · 일부 봄 · 못 봄 · 없음 + 한 줄, 그 아래 보완 요청 목록, 빈 곳 수(빨갛게).
 * 아무것도 막지 않는다 — 「PC로 보내기」는 언제나 된다.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { updateProcesses } from '../lib/db';
import { endCheckSummary, firstLine, gapTexts, pinLabel } from '../lib/record';
import { PROCESS_ANSWERS, type ProcessAnswer, type ProcessRow, type ProjectData } from '../lib/types';
import { go, useDebouncedSave } from '../hooks';
import { ChoiceChips } from './Chips';

const NOTE_HINT: Record<ProcessAnswer, string> = {
  '': '한 줄 — 본 모습 · 못 본 곳 · 이유',
  봄: '그날 본 모습. 예: 욕실 배관 연결까지 됨, 방수 전',
  '일부 봄': '본 모습 + 못 본 곳 + 다음에 볼 방법',
  '못 봄': '이유(시작 전 · 이미 덮임 · 못 들어감) + 다음에 볼 방법',
  없음: '적지 않아도 돼요',
};

export function EndCheck({ data }: { data: ProjectData }) {
  const { project, pins, sheets } = data;
  const sum = endCheckSummary(project, pins);
  const openPin = (pinId: string) => {
    const p = pins.find((x) => x.id === pinId);
    if (p) go(`/p/${project.id}?sheet=${p.sheetId}&pin=${p.id}`);
  };
  const sheetName = (id: string) => sheets.find((s) => s.id === id)?.name ?? '';
  const gaps = gapTexts(sum);
  const pinGroups = [
    { label: '결과가 빈 번호', pins: sum.emptyResult, showProcess: false },
    { label: '공정이 빈 번호', pins: sum.emptyProcess, showProcess: false },
    { label: '공정 표에 없는 공정', pins: sum.unknownProcess, showProcess: true },
  ];

  return (
    <div class="page">
      <div class="topbar" style="padding-left:0;padding-right:0">
        <button class="back" type="button" onClick={() => go(`/p/${project.id}`)}>
          ‹ 도면
        </button>
        <span class="title">
          {project.stage} · {project.name}
        </span>
      </div>
      <h1>끝내기 전 확인</h1>
      <p class="count-line num" data-testid="end-counts">
        {gaps.map((g, i) => (
          <span key={g.key}>
            {i > 0 && ' · '}
            <span class={g.count ? 'warn' : ''}>{g.text}</span>
          </span>
        ))}
      </p>
      {pinGroups
        .filter((g) => g.pins.length > 0)
        .map((g) => (
          <div key={g.label} class="gap-group">
            <span class="cap">{g.label} — 누르면 그 번호가 열려요</span>
            <div class="chips" aria-label={g.label}>
              {g.pins.map((p) => (
                <button key={p.id} type="button" class="chip num" onClick={() => openPin(p.id)}>
                  {pinLabel(project.prefix, p.number)}
                  {g.showProcess && p.process ? ` ${p.process}` : ''}
                </button>
              ))}
            </div>
          </div>
        ))}
      <p class="lead" style="margin-top:12px">
        빈 곳이 있어도 「PC로 보내기」는 언제나 돼요. 인쇄한 지침의 꼭 찍을 자리를 다 봤는지도 스스로 확인해 주세요.
      </p>

      <h2>공정마다 오늘 본 것</h2>
      <div class="box small-box">
        <p>
          <strong>봄</strong> 그날 본 모습 · <strong>일부 봄</strong> 본 모습 + 못 본 곳 · <strong>못 봄</strong> 이유 + 다음에 볼 방법 · <strong>없음</strong> 이 현장에 없거나 이번에 볼 것 없음
        </p>
      </div>
      {project.processes.length === 0 && <p class="empty">공정 표가 비어 있어요.</p>}
      <ul class="list">
        {project.processes.map((r) => (
          <li key={r.name} class="proc-check">
            <ProcessCheck projectId={project.id} row={r} />
          </li>
        ))}
      </ul>
      <button class="link" type="button" onClick={() => go(`/p/${project.id}/processes`)}>
        공정 표 고치기 ›
      </button>

      <h2>
        보완 요청 <span class="num">{sum.requests.length}</span>곳
      </h2>
      <p class="small muted" style="margin:0 0 8px">
        떠나기 전에 현장 책임자와 번호로 같이 봐요. 보고서에서 처음 알게 되는 보완 요청은 없게.
      </p>
      {sum.requests.length === 0 ? (
        <p class="muted">보완 요청이 없어요.</p>
      ) : (
        <ul class="list" data-testid="request-list">
          {sum.requests.map((p) => (
            <li key={p.id}>
              <button class="row-btn" type="button" onClick={() => openPin(p.id)}>
                <span class="pin" style="position:static;margin:0;flex:none">
                  {p.number}
                </span>
                <span class="main">
                  <span class="name">
                    <span class="num">{pinLabel(project.prefix, p.number)}</span> {p.location || <span class="muted">자리 이름 없음 ({sheetName(p.sheetId)})</span>}
                  </span>
                  <span class="sub">{firstLine(p.memo) || '본 것 없음'}</span>
                  <span class="sub">출처: {p.source ? p.source : <span class="warn">안 고름</span>}</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div class="bottombar">
        <div class="inner">
          <button class="btn btn-primary" type="button" onClick={() => go(`/p/${project.id}/send`)}>
            PC로 보내기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 공정 한 줄: 이름 · 덮는 공정 · 답 네 개 · 한 줄 */
function ProcessCheck({ projectId, row }: { projectId: string; row: ProcessRow }) {
  const [note, setNote] = useState(row.note);
  const [answer, setAnswer] = useState<ProcessAnswer>(row.answer);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setNote(row.note);
  }, [row.note]);
  useEffect(() => setAnswer(row.answer), [row.answer]);
  const saveNote = useDebouncedSave<string>((v) => updateProcesses(projectId, (rows) => rows.map((r) => (r.name === row.name ? { ...r, note: v } : r))));
  const cover = [row.cover && `덮는 공정: ${row.cover}`, row.coverDate].filter(Boolean).join(' · ');
  return (
    <div>
      <ChoiceChips
        id={`${projectId}-${row.name}`}
        name={`${row.name} 답`}
        label={
          <>
            <span class="proc-name">{row.name}</span>
            {cover && <span class="cap"> {cover}</span>}
          </>
        }
        options={PROCESS_ANSWERS}
        value={row.answer}
        onSave={(v) => {
          setAnswer(v as ProcessAnswer);
          return updateProcesses(projectId, (rows) => rows.map((r) => (r.name === row.name ? { ...r, answer: v as ProcessAnswer } : r)));
        }}
      />
      <input
        class="input"
        style="margin-top:8px"
        aria-label={`${row.name} 한 줄`}
        value={note}
        placeholder={NOTE_HINT[answer]}
        onFocus={() => (editing.current = true)}
        onBlur={() => {
          editing.current = false;
          saveNote.flush();
        }}
        onInput={(e) => {
          setNote(e.currentTarget.value);
          saveNote.schedule(e.currentTarget.value);
        }}
      />
    </div>
  );
}
