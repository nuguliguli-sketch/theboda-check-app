/** 현장 화면: 층 탭 → 도면(확대·축소) → 「핀 찍기」 → 핀 기록. 번호는 방문 하나에 한 줄(①-3). */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { blobUrl } from '../lib/browser';
import { createPin, deletePin, newId, updatePin } from '../lib/db';
import { firstLine, pinLabel } from '../lib/record';
import { isNoPlan, type Pin, type ProjectData } from '../lib/types';
import { go } from '../hooks';
import { PinRecord } from './PinRecord';
import { PlanViewer } from './PlanViewer';
import { BottomSheet, confirmDialog, errorText, toast } from './ui';

type Mode = { kind: 'view' } | { kind: 'place' } | { kind: 'move'; pinId: string } | { kind: 'list' } | { kind: 'menu' };

export function FieldView(props: { data: ProjectData; sheetParam: string | null; pinParam: string | null }) {
  const { data } = props;
  const { project, sheets, pins, photos } = data;
  const sheet = sheets.find((s) => s.id === props.sheetParam) ?? sheets[0];
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [openPinId, setOpenPinId] = useState<string | null>(props.pinParam);
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null);
  const stopRef = useRef<() => Promise<void>>(async () => {});
  const [dictBusy, setDictBusy] = useState(false);
  // 빠르게 두 번 톡 해도 핀이 하나만 생기게
  const placingBusy = useRef(false);

  useEffect(() => {
    setOpenPinId(props.pinParam);
  }, [props.pinParam]);

  const photoCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of photos) m.set(p.pinId, (m.get(p.pinId) ?? 0) + 1);
    return m;
  }, [photos]);

  const sheetPins = useMemo(() => (sheet ? pins.filter((p) => p.sheetId === sheet.id) : []), [pins, sheet?.id]);
  const noPlan = !!sheet && isNoPlan(sheet);
  const openPin = pins.find((p) => p.id === openPinId) ?? null;
  const locationSuggestions = useMemo(
    () => Array.from(new Set(pins.map((p) => p.location.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko')),
    [pins],
  );
  const label = (p: Pin) => pinLabel(project.prefix, p.number);

  const selectSheet = (id: string) => {
    setMode({ kind: 'view' });
    go(`/p/${project.id}?sheet=${id}`);
  };

  if (!sheet) {
    return (
      <div class="page">
        <div class="topbar">
          <button class="back" type="button" onClick={() => go('/')}>
            ‹ 목록
          </button>
          <span class="title">{project.name}</span>
        </div>
        <div class="empty">
          <p>아직 도면이 없어요. 평면도 그림이나 PDF를 넣어 주세요.</p>
        </div>
        <div class="bottombar">
          <div class="inner">
            <button class="btn btn-primary" type="button" onClick={() => go(`/p/${project.id}/sheets`)}>
              도면 넣기
            </button>
          </div>
        </div>
      </div>
    );
  }

  const placePin = async (x: number, y: number) => {
    if (placingBusy.current) return;
    placingBusy.current = true;
    setMode({ kind: 'view' });
    try {
      const now = Date.now();
      // 번호는 저장할 때 정한다(방문의 다음 번호 — 층 상관없이 한 줄, 지운 번호는 다시 안 씀)
      const pin = await createPin({
        id: newId(),
        projectId: project.id,
        sheetId: sheet.id,
        x,
        y,
        location: '',
        memo: '',
        measures: [],
        process: '',
        result: '',
        source: '',
        createdAt: now,
        updatedAt: now,
      });
      setOpenPinId(pin.id);
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      placingBusy.current = false;
    }
  };

  const movePin = async (pinId: string, x: number, y: number) => {
    if (placingBusy.current) return;
    placingBusy.current = true;
    setMode({ kind: 'view' });
    try {
      await updatePin(pinId, { x, y });
      toast('핀을 옮겼어요');
    } finally {
      placingBusy.current = false;
    }
  };

  const closePin = async () => {
    await stopRef.current();
    setOpenPinId(null);
    if (props.pinParam) go(`/p/${project.id}?sheet=${sheet.id}`);
  };

  const removePin = async (pin: Pin) => {
    const nPhoto = photoCount.get(pin.id) ?? 0;
    const ok = await confirmDialog({
      title: `「${label(pin)}」 기록을 지울까요?`,
      message: `되돌릴 수 없어요.${nPhoto ? ` 사진 ${nPhoto}장도 함께 지워져요.` : ''} 지운 번호는 다시 쓰지 않아요.`,
      confirmLabel: '이 번호 지우기',
      danger: true,
    });
    if (!ok) return;
    await stopRef.current();
    await deletePin(pin.id);
    setOpenPinId(null);
    if (props.pinParam) go(`/p/${project.id}?sheet=${sheet.id}`);
    toast(`「${label(pin)}」을 지웠어요`);
  };

  const hint =
    mode.kind === 'place' ? '핀을 놓을 자리를 누르세요' : mode.kind === 'move' ? '핀을 옮길 새 자리를 누르세요' : sheetPins.length === 0 ? '두 손가락으로 키우고 줄일 수 있어요' : undefined;

  const pinRow = (p: Pin, onClick: () => void) => (
    <li key={p.id}>
      <button class="row-btn" type="button" onClick={onClick}>
        <span class={`pin${(photoCount.get(p.id) ?? 0) > 0 ? '' : ' nophoto'}`} style="position:static;margin:0;flex:none">
          {p.number}
        </span>
        <span class="main">
          <span class="name">
            <span class="num">{label(p)}</span> {p.location || <span class="muted">자리 이름 없음</span>}
          </span>
          <span class="sub">
            {p.process || '공정 없음'} · {p.result ? p.result : <span class="warn">결과 빈칸</span>} · 사진 {photoCount.get(p.id) ?? 0}장
            {p.memo.trim() ? ` · ${firstLine(p.memo)}` : ''}
          </span>
        </span>
      </button>
    </li>
  );

  return (
    <div class="field-screen">
      <div class="topbar">
        <button class="back" type="button" onClick={() => go('/')} aria-label="기록 목록으로">
          ‹ 목록
        </button>
        <span class="title">
          {project.stage} · {project.name}
        </span>
        <button class="btn btn-secondary btn-sm" type="button" onClick={() => setMode({ kind: 'menu' })}>
          메뉴
        </button>
      </div>
      <div class="tabs" role="tablist" aria-label="층">
        {sheets.map((s) => {
          const n = pins.filter((p) => p.sheetId === s.id).length;
          return (
            <button key={s.id} class="tab" role="tab" type="button" aria-selected={s.id === sheet.id} onClick={() => selectSheet(s.id)}>
              {s.name}
              {n > 0 && <span class="count num">{n}</span>}
            </button>
          );
        })}
      </div>
      {noPlan ? (
        <div class="noplan-list">
          {sheetPins.length === 0 ? (
            <div class="noplan-box">
              <p style="margin:0">도면에 없는 곳이에요. 「+ 기록 더하기」로 사진·본 것을 남겨 주세요.</p>
            </div>
          ) : (
            <ul class="list">{sheetPins.map((p) => pinRow(p, () => setOpenPinId(p.id)))}</ul>
          )}
        </div>
      ) : (
        <div class="plan-wrap">
          <PlanViewer
            label={`${sheet.name} 도면`}
            src={blobUrl(`sheet:${sheet.id}:${sheet.width}x${sheet.height}`, sheet.blob)}
            width={sheet.width}
            height={sheet.height}
            resetKey={sheet.id}
            pins={sheetPins.map((p) => ({ id: p.id, number: p.number, x: p.x, y: p.y, hasPhoto: (photoCount.get(p.id) ?? 0) > 0 }))}
            selectedId={openPinId}
            movingId={mode.kind === 'move' ? mode.pinId : null}
            placing={mode.kind === 'place' || mode.kind === 'move'}
            onPlace={(x, y) => (mode.kind === 'move' ? movePin(mode.pinId, x, y) : placePin(x, y))}
            onPinTap={(id) => setOpenPinId(id)}
            focus={focus}
            hint={hint}
          />
        </div>
      )}
      <div class="field-bottom">
        {noPlan ? (
          <>
            <button class="btn btn-secondary" type="button" onClick={() => go(`/p/${project.id}/check`)}>
              끝내기 전 확인
            </button>
            <button class="btn btn-primary" type="button" onClick={() => placePin(0.5, 0.5)}>
              + 기록 더하기
            </button>
          </>
        ) : mode.kind === 'place' || mode.kind === 'move' ? (
          <>
            <span class="hint" style="flex:1;font-weight:600;color:var(--navy)">
              {mode.kind === 'place' ? '도면에서 자리를 누르세요' : '새 자리를 누르세요'}
            </span>
            <button class="btn btn-secondary" type="button" onClick={() => setMode({ kind: 'view' })}>
              그만두기
            </button>
          </>
        ) : (
          <>
            <button class="btn btn-secondary" type="button" onClick={() => setMode({ kind: 'list' })}>
              목록
            </button>
            <button class="btn btn-primary" type="button" onClick={() => setMode({ kind: 'place' })}>
              + 핀 찍기
            </button>
          </>
        )}
      </div>

      {openPin && (
        <BottomSheet title={`${label(openPin)} · ${sheets.find((s) => s.id === openPin.sheetId)?.name ?? sheet.name}`} onClose={closePin} closeLabel={dictBusy ? '멈추고 닫기' : noPlan ? '목록으로' : '도면으로'}>
          <PinRecord
            key={openPin.id}
            project={project}
            pin={openPin}
            sheet={sheets.find((s) => s.id === openPin.sheetId) ?? sheet}
            photos={photos.filter((p) => p.pinId === openPin.id)}
            locationSuggestions={locationSuggestions}
            registerStop={(fn) => (stopRef.current = fn)}
            onBusyChange={setDictBusy}
          />
          <div class="btn-row" style="margin-top:32px">
            {!isNoPlan(sheets.find((s) => s.id === openPin.sheetId) ?? sheet) && (
              <button
                class="btn btn-secondary"
                type="button"
                onClick={async () => {
                  await stopRef.current();
                  const id = openPin.id;
                  setOpenPinId(null);
                  setMode({ kind: 'move', pinId: id });
                }}
              >
                핀 자리 옮기기
              </button>
            )}
            <button class="btn btn-danger" type="button" onClick={() => removePin(openPin)}>
              이 번호 지우기
            </button>
          </div>
        </BottomSheet>
      )}

      {mode.kind === 'list' && (
        <BottomSheet title={`${sheet.name} 핀 ${sheetPins.length}개`} onClose={() => setMode({ kind: 'view' })}>
          {sheetPins.length === 0 ? (
            <p class="empty">아직 핀이 없어요. 「+ 핀 찍기」로 자리를 표시해 주세요.</p>
          ) : (
            <ul class="list">
              {sheetPins.map((p) =>
                pinRow(p, () => {
                  setMode({ kind: 'view' });
                  setFocus({ id: p.id, nonce: Date.now() });
                  setOpenPinId(p.id);
                }),
              )}
            </ul>
          )}
          <button class="btn btn-secondary btn-block" style="margin-top:16px" type="button" onClick={() => go(`/p/${project.id}/check`)}>
            끝내기 전 확인
          </button>
        </BottomSheet>
      )}

      {mode.kind === 'menu' && (
        <BottomSheet title="메뉴" onClose={() => setMode({ kind: 'view' })}>
          <ul class="list">
            <li>
              <button class="row-btn" type="button" onClick={() => go(`/p/${project.id}/check`)}>
                <span class="main">
                  <span class="name">끝내기 전 확인</span>
                  <span class="sub">현장을 떠나기 전에 공정마다 봤는지 · 보완 요청 목록</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
            <li>
              <button class="row-btn" type="button" onClick={() => go(`/p/${project.id}/send`)}>
                <span class="main">
                  <span class="name">PC로 보내기</span>
                  <span class="sub">기록 전체를 파일 하나로 만들어 PC로 옮겨요</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
            <li>
              <button class="row-btn" type="button" onClick={() => go(`/p/${project.id}/processes`)}>
                <span class="main">
                  <span class="name">방문 정보 · 공정 표 고치기</span>
                  <span class="sub">현장 이름 · 날짜 · 단계, 공정 지우기 · 더하기, 덮는 공정과 날짜</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
            <li>
              <button class="row-btn" type="button" onClick={() => go(`/p/${project.id}/sheets`)}>
                <span class="main">
                  <span class="name">도면 넣기 · 고치기</span>
                  <span class="sub">층 더하기, 층 이름 고치기, 도면에 없는 곳</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
            <li>
              <button class="row-btn" type="button" onClick={() => go(`/?del=${encodeURIComponent(project.id)}`)}>
                <span class="main">
                  <span class="name" style="color:var(--danger)">이 기록 지우기</span>
                  <span class="sub">이 휴대폰에서 이 방문 기록을 지워요(지우기 전에 한 번 더 물어요)</span>
                </span>
                <span class="go">›</span>
              </button>
            </li>
          </ul>
          <p class="field-note">번호 하나는 핀을 눌러 맨 아래 「이 번호 지우기」, 사진 한 장은 사진을 눌러 「사진 지우기」로 지워요.</p>
        </BottomSheet>
      )}
    </div>
  );
}
