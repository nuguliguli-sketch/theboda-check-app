/** 처음 화면: 방문 기록 목록, 새 진단 체크 만들기, 기록 파일 열기(다른 휴대폰에서 이어 쓰기), 지우기. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { inAppBrowserName, isIos, isPersisted, isStandalone, requestPersistentStorage, storageEstimate } from '../lib/browser';
import { createProject, deleteProject, listProjects, onDbChange, summarizeProject, type ProjectSummary } from '../lib/db';
import { formatBytes, formatDate, formatDateTime, todayIso } from '../lib/naming';
import { importProjectPackage } from '../lib/pkg';
import { STAGES, type Project, type Stage } from '../lib/types';
import { go, useRoute } from '../hooks';
import { BottomSheet, Logo, confirmDialog, runBusy, toast } from './ui';

interface Row {
  project: Project;
  summary: ProjectSummary;
}

const unsent = (r: Row) => r.summary.pins > 0 && r.project.updatedAt > (r.project.lastExportedAt ?? 0);

export function Home(props: { updateReady: boolean; onUpdate(): void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [creating, setCreating] = useState(false);
  // 현장 화면 메뉴 「이 기록 지우기」 → #/?del=<방문 id>
  const delId = useRoute().params.get('del');
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  // 저장 공간 보존(브라우저가 공간이 모자라도 지우지 않음) 결과 — 알 수 없으면 null
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    const ps = await listProjects();
    setRows(await Promise.all(ps.map(async (project) => ({ project, summary: await summarizeProject(project.id) }))));
    setUsage(await storageEstimate());
    setPersisted(await isPersisted());
  };
  useEffect(() => {
    load();
    return onDbChange(() => load());
  }, []);

  const onImport = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await requestPersistentStorage();
    const res = await runBusy('기록 파일 여는 중', (progress) => importProjectPackage(file, (d, t) => progress('기록 파일 여는 중', d, t)));
    if (!res) return;
    const parts = [`번호 ${res.added.pins}곳`, `사진 ${res.added.photos}장`];
    const head = res.merged ? `「${res.projectName}」 기록에 합쳤어요 — 새 ${parts.join(', ')}` : `「${res.projectName}」 기록을 열었어요 — ${parts.join(', ')}`;
    const renum = res.renumbered ? `. 이 휴대폰과 번호가 겹친 ${res.renumbered}곳은 다음 번호로 옮겼어요` : '';
    const miss = res.missingInPackage ? `. 보낸 휴대폰에서 읽지 못해 빠진 파일이 ${res.missingInPackage}개 있어요` : '';
    toast(head + renum + miss, !!res.missingInPackage);
    go(`/p/${res.projectId}`);
  };

  const ios = isIos() && !isStandalone();
  const inApp = inAppBrowserName();
  const pending = rows?.filter(unsent) ?? [];

  return (
    <div class="page">
      <header class="topbar" style="padding-left:0;padding-right:0">
        <Logo />
      </header>
      {props.updateReady && (
        <div class="update-bar" role="status">
          <span>새 버전이 있어요.</span>
          <button class="btn btn-secondary btn-sm" type="button" onClick={props.onUpdate}>
            새 버전으로 다시 열기
          </button>
        </div>
      )}
      <h1>진단 체크 기록</h1>
      <p class="lead">도면에서 자리를 누르고 사진 · 공정 · 결과를 남겨요. 기록은 이 휴대폰 안에만 저장돼요.</p>
      {inApp ? (
        <p class="notice" style="margin-bottom:16px">
          지금은 {inApp} 안의 브라우저예요. 여기서 남긴 기록은 크롬에서 보이지 않고 지워질 수 있어요. 메뉴에서 「다른 브라우저로 열기」를 눌러 주세요.
        </p>
      ) : (
        ios && (
          <p class="notice" style="margin-bottom:16px">
            아이폰은 사파리 아래 공유 단추 → 「홈 화면에 추가」로 설치한 뒤, 그 아이콘 안에서만 기록해 주세요. 그래야 기록이 지워지지 않아요.
          </p>
        )
      )}
      {pending.length > 0 && (
        <div class="box" style="margin-bottom:16px">
          <p>
            <strong>아직 PC로 보내지 않은 기록이 {pending.length}건 있어요.</strong> 앱에서 찍은 사진은 갤러리에 따로 저장되지 않으니, 그날 꼭 「PC로 보내기」를 해 주세요.
          </p>
        </div>
      )}
      <hr class="rule" />
      {rows === null ? (
        <p class="empty">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <p class="empty">아직 기록이 없어요. 「새 진단 체크 만들기」로 시작하세요.</p>
      ) : (
        <ul class="list">
          {rows.map((r) => {
            const { project, summary } = r;
            return (
              <li key={project.id} data-testid="project-row">
                <button class="row-btn" type="button" onClick={() => go(`/p/${project.id}`)}>
                  <span class="main">
                    <span class="name">
                      {project.stage} · {project.name}
                    </span>
                    <span class="sub num">
                      {formatDate(project.date)} · 핀 {summary.pins}곳 · 사진 {summary.photos}장 · {formatBytes(summary.bytes)}
                    </span>
                    {unsent(r) ? (
                      <span class="status">아직 PC로 보내지 않은 기록 있음</span>
                    ) : project.lastExportedAt ? (
                      <span class="sub">PC로 보낼 파일 만든 때 {formatDateTime(project.lastExportedAt)}</span>
                    ) : null}
                  </span>
                  <span class="go">열기 ›</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows && rows.length > 0 && <ManageList rows={rows} only={delId} />}
      <div style="margin-top:24px" class="btn-row">
        <button class="btn btn-secondary" type="button" onClick={() => fileRef.current?.click()}>
          기록 파일 열기
        </button>
      </div>
      <p class="field-note">다른 휴대폰에서 「PC로 보내기」로 만든 zip 파일을 고르면 이 휴대폰에서 이어서 기록할 수 있어요.</p>
      <input ref={fileRef} type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden onChange={onImport} data-testid="import-input" />
      {usage && rows && rows.length > 0 && usage.usage > 0 && (
        <p class="cap" style="margin-top:24px">
          이 휴대폰에 저장된 기록 {formatBytes(usage.usage)}
          {usage.quota ? ` (쓸 수 있는 공간 약 ${formatBytes(usage.quota)})` : ''}
        </p>
      )}
      {rows && rows.length > 0 && persisted !== null && (
        <p class={persisted ? 'cap' : 'notice'} style={persisted ? 'margin-top:4px' : 'margin-top:12px'}>
          {persisted
            ? '저장 공간 보존: 켜짐 — 휴대폰 공간이 모자라도 브라우저가 기록을 지우지 않아요.'
            : '저장 공간 보존: 꺼짐 — 휴대폰 공간이 모자라면 브라우저가 기록을 지울 수 있어요. 크롬 메뉴(⋮) → 「홈 화면에 추가」로 설치해 쓰면 켜질 수 있어요. 그 전까지는 현장이 끝나면 바로 PC로 보내 주세요.'}
        </p>
      )}

      <div class="bottombar">
        <div class="inner">
          <button class="btn btn-primary" type="button" onClick={() => setCreating(true)}>
            새 진단 체크 만들기
          </button>
        </div>
      </div>
      {creating && <CreateSheet onClose={() => setCreating(false)} />}
    </div>
  );
}

/**
 * 이 휴대폰에서 지우기. only = 현장 화면 메뉴 「이 기록 지우기」로 온 방문 하나만.
 * 「PC에서 사진 N장 확인함」 체크가 있어야 지운다(브라우저는 파일이 PC에 도착했는지 알려 주지 않음).
 */
function ManageList({ rows, only }: { rows: Row[]; only: string | null }) {
  const [open, setOpen] = useState(!!only);
  useEffect(() => {
    if (only) setOpen(true);
  }, [only]);
  if (!open)
    return (
      <button class="btn btn-secondary btn-sm" style="margin-top:16px" type="button" onClick={() => setOpen(true)}>
        기록 지우기
      </button>
    );
  const shown = only && rows.some((r) => r.project.id === only) ? rows.filter((r) => r.project.id === only) : rows;
  return (
    <div style="margin-top:16px" id="manage">
      <h2>이 휴대폰에서 지우기</h2>
      <p class="small muted">PC로 보내고, PC에서 사진 수가 맞는 것을 확인한 뒤에 휴대폰 공간을 비울 때 써요. 지우면 되돌릴 수 없어요.</p>
      <ul class="list">
        {shown.map((r) => {
          const { project, summary } = r;
          return (
            <li key={project.id} style="display:flex;align-items:center;gap:12px;padding:8px 0;flex-wrap:wrap">
              <span style="flex:1;min-width:160px">
                {project.stage} · {project.name} <span class="cap">{formatDate(project.date)}</span>
                {unsent(r) && (
                  <span class="status" style="display:block">
                    아직 PC로 보내지 않은 기록 있음
                  </span>
                )}
              </span>
              <button
                class="btn btn-danger btn-sm"
                type="button"
                onClick={async () => {
                  const lastFile = project.lastExportedAt ? `마지막으로 파일을 만든 때: ${formatDateTime(project.lastExportedAt)}.` : '아직 PC로 보낼 파일을 만든 적이 없어요.';
                  const ok = await confirmDialog({
                    title: `「${project.name}」 기록을 이 휴대폰에서 지울까요?`,
                    message: `${unsent(r) ? '아직 PC로 보내지 않은 기록이 있어요! ' : ''}${lastFile} 사진 ${summary.photos}장을 포함한 기록이 모두 지워지고 되돌릴 수 없어요.`,
                    requireCheck: `PC에서 이 기록 파일을 열어 사진 ${summary.photos}장이 모두 있는 것을 확인했어요.`,
                    confirmLabel: '이 휴대폰에서 지우기',
                    danger: true,
                  });
                  if (ok) {
                    await deleteProject(project.id);
                    toast('지웠어요');
                    if (only) go('/');
                  }
                }}
              >
                지우기
              </button>
            </li>
          );
        })}
      </ul>
      <button
        class="link"
        type="button"
        onClick={() => {
          setOpen(false);
          if (only) go('/');
        }}
      >
        접기
      </button>
    </div>
  );
}

function CreateSheet(props: { onClose(): void }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayIso());
  const [stage, setStage] = useState<Stage | ''>('');
  const [error, setError] = useState('');
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('현장 이름을 적어 주세요.');
      return;
    }
    if (!stage) {
      setError('단계를 하나 골라 주세요.');
      return;
    }
    requestPersistentStorage();
    const p = await createProject(name, date || todayIso(), stage);
    props.onClose();
    go(`/p/${p.id}/sheets`);
  };
  return (
    <BottomSheet title="새 진단 체크 만들기" onClose={props.onClose} closeLabel="그만두기">
      <form onSubmit={submit}>
        <label class="field">
          <span>현장 이름</span>
          <input
            class="input"
            value={name}
            placeholder="예: 34평 욕실 · 주방 공사"
            autoFocus
            onInput={(e) => {
              setName(e.currentTarget.value);
              setError('');
            }}
          />
        </label>
        <label class="field">
          <span>진단 체크 날</span>
          <input class="input" type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
        </label>
        <div class="field-group">
          <span class="group-label" id="new-stage">
            단계 <span class="cap">번호 앞자리가 정해져요</span>
          </span>
          <div class="chips stage-chips" role="group" aria-labelledby="new-stage">
            {STAGES.map((s) => (
              <button
                key={s.stage}
                type="button"
                class="chip"
                aria-pressed={stage === s.stage}
                onClick={() => {
                  setStage(s.stage);
                  setError('');
                }}
              >
                {s.stage} <span class="cap">{s.prefix}-1</span>
              </button>
            ))}
          </div>
        </div>
        {error && <p class="field-error">{error}</p>}
        <button class="btn btn-primary btn-block" style="margin-top:24px" type="submit">
          만들고 도면 넣기
        </button>
      </form>
    </BottomSheet>
  );
}
