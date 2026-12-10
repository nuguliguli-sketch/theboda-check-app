/**
 * 방문 정보 · 공정 표(docs/07 9장): 현장 이름 · 날짜 · 단계, 그리고 공정 표 —
 * 표준 목록에서 없는 공정만 지우고, 필요하면 더하고, 공정마다 덮는 공정과 날짜(업체 일정표 글 그대로).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { updateProcesses, updateProject } from '../lib/db';
import { STAGES, type ProcessRow, type ProjectData, type Stage } from '../lib/types';
import { go, useDebouncedSave } from '../hooks';
import { confirmDialog, toast } from './ui';

export function ProcessEditor({ data }: { data: ProjectData }) {
  const { project, pins } = data;
  const [name, setName] = useState(project.name);
  const [date, setDate] = useState(project.date);
  const [adding, setAdding] = useState('');
  const [addError, setAddError] = useState('');
  // 적는 대로 저장(칸을 떠날 때만이 아니라) — 입력 중에는 저장된 값으로 칸을 되돌리지 않는다
  const editingMeta = useRef(false);
  useEffect(() => {
    if (editingMeta.current) return;
    setName(project.name);
    setDate(project.date);
  }, [project.metaUpdatedAt]);
  const saveName = useDebouncedSave<string>((v) => {
    const t = v.trim();
    if (t) void updateProject(project.id, { name: t });
  });
  const saveDate = useDebouncedSave<string>((v) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) void updateProject(project.id, { date: v });
  });

  const changeStage = async (stage: Stage) => {
    if (stage === project.stage) return;
    if (pins.length) {
      const to = STAGES.find((s) => s.stage === stage)!.prefix;
      const ok = await confirmDialog({
        title: `단계를 「${stage}」로 바꿀까요?`,
        message: `번호 앞자리가 ${project.prefix}에서 ${to}로 바뀌어요(예: ${project.prefix}-1 → ${to}-1). 현장 책임자에게 이미 번호를 말했다면 바꾸지 마세요.`,
        confirmLabel: '단계 바꾸기',
      });
      if (!ok) return;
    }
    await updateProject(project.id, { stage });
    toast(`단계를 「${stage}」로 바꿨어요`);
  };

  const addProcess = async (e: Event) => {
    e.preventDefault();
    const n = adding.trim();
    if (!n) {
      setAddError('공정 이름을 적어 주세요.');
      return;
    }
    if (project.processes.some((r) => r.name === n)) {
      setAddError('이미 있는 공정이에요.');
      return;
    }
    await updateProcesses(project.id, (rows) => (rows.some((r) => r.name === n) ? rows : [...rows, { name: n, cover: '', coverDate: '', answer: '', note: '' }]));
    setAdding('');
    toast(`「${n}」을 더했어요`);
  };

  const removeProcess = async (r: ProcessRow) => {
    const used = pins.filter((p) => p.process === r.name).length;
    const ok = await confirmDialog({
      title: `「${r.name}」 공정을 지울까요?`,
      message: used
        ? `${used}곳이 이 공정을 골랐어요. 지워도 그 번호들의 공정 글은 남고, 끝내기 전 확인에 「공정 표에 없는 공정」으로 보여요.`
        : '이 현장에 없는 공정이면 지워요. 다시 더할 수 있어요.',
      confirmLabel: '공정 지우기',
      danger: true,
    });
    if (!ok) return;
    await updateProcesses(project.id, (rows) => rows.filter((x) => x.name !== r.name));
  };

  const listId = `proc-names-${project.id}`;
  return (
    <div class="page">
      <div class="topbar" style="padding-left:0;padding-right:0">
        <button class="back" type="button" onClick={() => go(`/p/${project.id}`)}>
          ‹ 도면
        </button>
        <span class="title">{project.name}</span>
      </div>
      <h1>방문 정보 · 공정 표</h1>

      <h2 style="margin-top:16px">방문 정보</h2>
      <label class="field">
        <span>현장 이름</span>
        <input
          class="input"
          value={name}
          onFocus={() => (editingMeta.current = true)}
          onInput={(e) => {
            setName(e.currentTarget.value);
            saveName.schedule(e.currentTarget.value);
          }}
          onBlur={() => {
            editingMeta.current = false;
            saveName.flush();
            if (!name.trim()) setName(project.name);
          }}
        />
      </label>
      <label class="field">
        <span>진단 체크 날</span>
        <input
          class="input"
          type="date"
          value={date}
          onFocus={() => (editingMeta.current = true)}
          onInput={(e) => {
            setDate(e.currentTarget.value);
            saveDate.schedule(e.currentTarget.value);
          }}
          onBlur={() => {
            editingMeta.current = false;
            saveDate.flush();
          }}
        />
      </label>
      <div class="field-group">
        <span class="group-label" id="stage-label">
          단계 <span class="cap">번호 앞자리 {project.prefix}</span>
        </span>
        <div class="chips" role="group" aria-labelledby="stage-label">
          {STAGES.map((s) => (
            <button key={s.stage} type="button" class="chip" aria-pressed={project.stage === s.stage} onClick={() => changeStage(s.stage)}>
              {s.stage}
            </button>
          ))}
        </div>
      </div>

      <h2>
        공정 표 <span class="num">{project.processes.length}</span>개
      </h2>
      <p class="small muted" style="margin:0 0 8px">
        이 현장에 없는 공정만 지워요. 덮는 공정과 날짜는 업체 일정표대로 적고, 진단 체크 날에는 바뀐 날짜만 고쳐요.
      </p>
      <datalist id={listId}>
        {project.processes.map((r) => (
          <option key={r.name} value={r.name} />
        ))}
      </datalist>
      <ul class="list">
        {project.processes.map((r) => (
          <li key={r.name} class="proc-row">
            <ProcessRowEditor projectId={project.id} row={r} listId={listId} onRemove={() => removeProcess(r)} />
          </li>
        ))}
      </ul>
      <form onSubmit={addProcess} style="margin-top:16px">
        <label class="field">
          <span>공정 더하기</span>
          <input
            class="input"
            value={adding}
            placeholder="예: 줄눈"
            onInput={(e) => {
              setAdding(e.currentTarget.value);
              setAddError('');
            }}
          />
        </label>
        {addError && <p class="field-error">{addError}</p>}
        <button class="btn btn-secondary btn-block" style="margin-top:8px" type="submit">
          이 공정 더하기
        </button>
      </form>

      <div class="bottombar">
        <div class="inner">
          <button class="btn btn-primary" type="button" onClick={() => go(`/p/${project.id}`)}>
            기록하러 가기
          </button>
        </div>
      </div>
    </div>
  );
}

function ProcessRowEditor(props: { projectId: string; row: ProcessRow; listId: string; onRemove(): void }) {
  const { row } = props;
  const [cover, setCover] = useState(row.cover);
  const [coverDate, setCoverDate] = useState(row.coverDate);
  const editing = useRef(false);
  useEffect(() => {
    if (editing.current) return;
    setCover(row.cover);
    setCoverDate(row.coverDate);
  }, [row.cover, row.coverDate]);
  const save = useDebouncedSave<{ cover: string; coverDate: string }>((v) =>
    updateProcesses(props.projectId, (rows) => rows.map((r) => (r.name === row.name ? { ...r, cover: v.cover.trim(), coverDate: v.coverDate.trim() } : r))),
  );
  const focus = {
    onFocus: () => (editing.current = true),
    onBlur: () => {
      editing.current = false;
      save.flush();
    },
  };
  return (
    <div>
      <div class="proc-head">
        <span class="proc-name">{row.name}</span>
        <button class="link danger" type="button" onClick={props.onRemove}>
          지우기
        </button>
      </div>
      <div class="proc-cover">
        <label class="field" style="margin:0">
          <span>덮는 공정</span>
          <input
            class="input"
            list={props.listId}
            value={cover}
            placeholder="예: 방수"
            {...focus}
            onInput={(e) => {
              setCover(e.currentTarget.value);
              save.schedule({ cover: e.currentTarget.value, coverDate });
            }}
          />
        </label>
        <label class="field" style="margin:0">
          <span>덮는 날</span>
          <input
            class="input"
            value={coverDate}
            placeholder="예: 12/22"
            {...focus}
            onInput={(e) => {
              setCoverDate(e.currentTarget.value);
              save.schedule({ cover, coverDate: e.currentTarget.value });
            }}
          />
        </label>
      </div>
    </div>
  );
}
