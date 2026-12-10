/**
 * 핀(번호) 하나의 기록 — 현장에서 적는 칸만(docs/07 4장):
 * 사진(여러 장) → 공정(하나) → 결과(다섯 말) → 출처(보완 요청일 때) → 잰 값 → 본 것(말로 입력) → 자리 이름.
 * 입력은 멈추면 바로 저장된다(저장 단추 없음).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { canDictate, startDictation, type Dictation } from '../lib/dictation';
import { blobUrl } from '../lib/browser';
import { addPhoto, deletePhoto, newId, updatePhoto, updatePin } from '../lib/db';
import { makeThumb } from '../lib/images';
import { pinLabel } from '../lib/record';
import { RESULTS, SOURCES, type Photo, type Pin, type Project, type Result, type Sheet, type Source } from '../lib/types';
import { useDebouncedSave, useOnHidden } from '../hooks';
import { PhotoViewer } from './PhotoViewer';
import { readExifTakenAt } from '../lib/exif';
import { LiveCamera } from './LiveCamera';
import { UnsavedPhotos } from './UnsavedPhotos';
import { ChoiceChips } from './Chips';
import { MeasureFields } from './MeasureFields';
import { askMotionPermission, canLiveCamera } from '../lib/camera';
import { confirmDialog, errorText, toast } from './ui';

interface Props {
  project: Project;
  pin: Pin;
  sheet: Sheet;
  photos: Photo[];
  locationSuggestions: string[];
  /** 받아쓰기가 진행 중인지 알려 준다(닫기 전에 멈추려고) */
  onBusyChange?(busy: boolean): void;
  registerStop?(fn: () => Promise<void>): void;
}

/** 카메라를 여는 동안 브라우저가 꺼졌는지 알기 위한 표시(더보다 앱 이름으로 — 다른 앱과 섞이지 않게) */
export const CAMERA_MARK = 'theboda-check-camera-open';

/**
 * 원본을 **먼저** 저장하고(작은 그림 자리에는 원본을 잠시 둠), 작은 그림은 그다음에 만든다.
 * 큰 사진을 줄이는 동안 브라우저가 꺼져도 원본은 남게.
 */
export async function savePhotoFiles(files: File[], pin: Pin): Promise<number> {
  const saved: { id: string; file: File }[] = [];
  for (const f of files) {
    if (!f.type.startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp)$/i.test(f.name)) continue;
    const now = Date.now();
    const id = newId();
    await addPhoto({
      id,
      projectId: pin.projectId,
      pinId: pin.id,
      blob: f,
      thumb: f,
      mime: f.type || 'image/jpeg',
      origName: f.name,
      size: f.size,
      takenAt: f.lastModified || now,
      createdAt: now + saved.length,
    });
    saved.push({ id, file: f });
  }
  // 원본이 저장되면 「저장됨」이다 — 아래(촬영 시각·작은 그림)가 실패해도 오류로 알리지 않는다(같은 사진을 또 찍지 않게)
  for (const { id, file } of saved) {
    try {
      // 앨범에서 고른 사진은 파일 시각이 받은 때일 수 있어, 사진 속 촬영 정보(EXIF)로 고친다(원본 저장 뒤에)
      const exifAt = await readExifTakenAt(file);
      if (exifAt !== null) await updatePhoto(id, { takenAt: exifAt });
    } catch {
      /* 촬영 시각은 파일 시각 그대로 */
    }
    try {
      await updatePhoto(id, { thumb: await makeThumb(file) });
    } catch {
      /* 브라우저가 못 여는 형식(HEIC 등) — 작은 그림 없이 원본만 둔다 */
    }
  }
  return saved.length;
}

/** 아이폰 · 일부 안드로이드의 기본 사진 형식(HEIC) — 보고서(PDF)에 넣을 수 없다 */
export const isHeic = (f: { type: string; name: string }) => /image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
export const HEIC_WARNING = 'HEIC 사진은 보고서에 넣을 수 없어요 — 카메라 설정에서 JPG로 바꿔 주세요.';

const isImageFile = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name);

/**
 * 고른 · 찍은 파일(휴대폰 카메라 앱 · 앨범)을 한 장씩 저장한다. 저장 못 한 파일은 버리지 않고 돌려준다
 * (화면이 「다시 저장」 · 「휴대폰에 내려받기」를 고르게 — 앱 안 카메라와 같은 안전장치).
 */
export async function savePickedFiles(files: File[], pin: Pin): Promise<{ saved: number; failed: File[]; heic: number; notImage: number; message: string }> {
  let saved = 0;
  let heic = 0;
  let notImage = 0;
  let message = '';
  const failed: File[] = [];
  for (const f of files) {
    if (!isImageFile(f)) {
      notImage += 1;
      continue;
    }
    if (isHeic(f)) heic += 1;
    try {
      saved += await savePhotoFiles([f], pin);
    } catch (e) {
      failed.push(f);
      message = errorText(e);
    }
  }
  return { saved, failed, heic, notImage, message };
}

export function PinRecord(props: Props) {
  const { pin, sheet, project } = props;
  const label = pinLabel(project.prefix, pin.number);
  const [location, setLocation] = useState(pin.location);
  const [memo, setMemo] = useState(pin.memo);
  const [result, setResult] = useState<Result>(pin.result ?? '');
  const [viewer, setViewer] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const [dict, setDict] = useState<Dictation | null>(null);
  const [interim, setInterim] = useState('');
  const [unsaved, setUnsaved] = useState<{ files: File[]; message: string } | null>(null);
  const memoRef = useRef(memo);
  memoRef.current = memo;
  const camRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);

  // 다른 핀으로 바뀌면 입력칸을 새로 채운다
  useEffect(() => {
    setLocation(pin.location);
    setMemo(pin.memo);
  }, [pin.id]);
  useEffect(() => {
    setResult(pin.result ?? '');
  }, [pin.id, pin.result]);

  const saveLoc = useDebouncedSave<string>((v) => updatePin(pin.id, { location: v.trim() }));
  const saveMemo = useDebouncedSave<string>((v) => updatePin(pin.id, { memo: v }));

  const stopAll = async () => {
    saveLoc.flush();
    saveMemo.flush();
    dict?.stop();
  };
  const stopAllRef = useRef(stopAll);
  stopAllRef.current = stopAll;
  useEffect(() => {
    props.registerStop?.(() => stopAllRef.current());
  }, []);
  useEffect(() => {
    props.onBusyChange?.(!!dict);
  }, [dict]);
  useEffect(
    () => () => {
      stopAllRef.current();
    },
    [],
  );
  useOnHidden(() => {
    stopAllRef.current();
  });

  const openPicker = (input: HTMLInputElement | null, camera: boolean) => {
    if (!input) return;
    if (camera) {
      try {
        sessionStorage.setItem(CAMERA_MARK, JSON.stringify({ projectId: pin.projectId, sheetId: pin.sheetId, pinId: pin.id, label: `${label}번`, at: Date.now() }));
      } catch {
        /* 저장 못 해도 사진 찍기는 계속 */
      }
    }
    input.click();
  };

  /** 사진 찍기: 앱 안 카메라(여러 장 연속) — 못 쓰는 브라우저면 휴대폰 카메라 앱 */
  const startCamera = () => {
    if (canLiveCamera()) {
      dict?.stop();
      askMotionPermission();
      setLive(true);
    } else openPicker(camRef.current, true);
  };

  const clearCameraMark = () => {
    try {
      sessionStorage.removeItem(CAMERA_MARK);
    } catch {
      /* 무시 */
    }
  };

  const onFiles = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) {
      clearCameraMark();
      return;
    }
    const res = await savePickedFiles(files, pin);
    clearCameraMark();
    if (res.failed.length) setUnsaved({ files: res.failed, message: res.message });
    const parts: string[] = [];
    if (res.saved) parts.push(`사진 ${res.saved}장 저장됨.`);
    if (res.notImage) parts.push(`사진 파일이 아닌 ${res.notImage}개는 넣지 않았어요.`);
    if (res.heic) parts.push(HEIC_WARNING);
    if (parts.length) toast(parts.join(' '), !!(res.heic || res.notImage));
  };

  const toggleDictation = () => {
    if (dict) {
      dict.stop();
      return;
    }
    const d = startDictation({
      onInterim: setInterim,
      onFinal: (text) => {
        if (!text) return;
        const cur = memoRef.current;
        const next = cur && !/\s$/.test(cur) ? `${cur} ${text}` : cur + text;
        setMemo(next);
        saveMemo.schedule(next);
      },
      onError: (m) => toast(m, true),
      onEnd: () => {
        setDict(null);
        setInterim('');
      },
    });
    setDict(d);
  };

  const viewerItems = useMemo(() => props.photos.map((p, i) => ({ photo: p, fileName: `${label} 사진 ${i + 1}` })), [props.photos, label]);

  const removePhoto = async (p: Photo) => {
    const ok = await confirmDialog({ title: '이 사진을 지울까요?', message: '지운 사진은 되돌릴 수 없어요.', confirmLabel: '사진 지우기', danger: true });
    if (!ok) return;
    await deletePhoto(p.id);
    setViewer(null);
    toast('사진을 지웠어요');
  };

  /** 이 사진을 첫 사진으로(순서 = 넣은 시각 — 가장 이른 것보다 1 앞으로) */
  const makeFirst = async (p: Photo) => {
    const first = props.photos[0];
    if (!first || first.id === p.id) return;
    await updatePhoto(p.id, { createdAt: first.createdAt - 1 });
    toast('첫 사진으로 옮겼어요');
  };

  const listId = `loc-${pin.id}`;
  const processNames = project.processes.map((r) => r.name);
  return (
    <div>
      {/* 1. 사진 — 가장 먼저, 가장 크게 */}
      <button class="btn btn-primary btn-block btn-big" type="button" onClick={startCamera}>
        사진 찍기{props.photos.length ? ` (${props.photos.length}장)` : ''}
      </button>
      {props.photos.length > 0 ? (
        <div class="thumbs">
          {props.photos.map((p, i) => (
            <button key={p.id} type="button" class="thumb" onClick={() => setViewer(i)} aria-label={`사진 ${i + 1} 크게 보기`}>
              <img src={blobUrl(`thumb:${p.id}`, p.thumb)} alt={`사진 ${i + 1}`} loading="lazy" />
              <span class="n num">{i + 1}</span>
            </button>
          ))}
        </div>
      ) : (
        <p class="cap" style="margin:8px 0 0">
          누를 때마다 한 장씩 저장돼요. 덮일 곳은 괜찮아도 찍어요.
        </p>
      )}
      <div class="link-row">
        <button class="link" type="button" onClick={() => openPicker(albumRef.current, false)}>
          앨범에서 고르기
        </button>
        {canLiveCamera() && (
          <button class="link" type="button" onClick={() => openPicker(camRef.current, true)}>
            휴대폰 카메라 앱으로 찍기
          </button>
        )}
      </div>
      {live && (
        <LiveCamera
          label={`${label} · ${sheet.name}`}
          onShot={async (f) => {
            await savePhotoFiles([f], pin);
          }}
          onClose={(n) => {
            setLive(false);
            if (n) toast(`사진 ${n}장 저장됨`);
          }}
          onFallback={() => {
            setLive(false);
            openPicker(camRef.current, true);
          }}
        />
      )}
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={onFiles} onCancel={clearCameraMark} data-testid="camera-input" />
      <input ref={albumRef} type="file" accept="image/*" multiple hidden onChange={onFiles} data-testid="album-input" />

      {/* 2. 공정 — 하나 */}
      <ChoiceChips id={pin.id} name="공정" label="공정" options={processNames} value={pin.process ?? ''} onSave={(v) => updatePin(pin.id, { process: v })} />

      {/* 3. 결과 — 다섯 말, 하나 */}
      <ChoiceChips
        id={pin.id}
        name="결과"
        label="결과"
        options={RESULTS}
        value={pin.result ?? ''}
        onSave={(v) => {
          setResult(v as Result);
          return updatePin(pin.id, { result: v as Result });
        }}
      />

      {/* 4. 출처 — 보완 요청일 때만 */}
      {result === '보완 요청' && (
        <ChoiceChips
          id={pin.id}
          name="출처"
          label="출처"
          options={SOURCES}
          value={pin.source ?? ''}
          onSave={(v) => updatePin(pin.id, { source: v as Source })}
          note={<p class="field-note">업체가 받은 문서가 없으면 참고 의견으로</p>}
        />
      )}

      {/* 5. 잰 값 */}
      <MeasureFields pin={pin} />

      {/* 6. 본 것 — 말로 입력 */}
      <label class="field">
        <span>본 것</span>
        <textarea
          class="textarea"
          value={memo}
          rows={3}
          placeholder="본 그대로 + 본 범위. 예: 욕실 배관 연결까지 됨, 방수 전"
          onInput={(e) => {
            const v = e.currentTarget.value;
            setMemo(v);
            saveMemo.schedule(v);
          }}
          onBlur={() => saveMemo.flush()}
        />
      </label>
      {canDictate() ? (
        <>
          <button class={`btn ${dict ? 'btn-danger' : 'btn-secondary'} btn-block`} style="margin-top:8px" type="button" onClick={toggleDictation}>
            {dict ? '다 말했어요' : '말로 적기'}
          </button>
          <p class="interim" aria-live="polite">
            {dict ? interim || '듣고 있어요. 말해 주세요…' : ''}
          </p>
        </>
      ) : (
        <p class="field-note">키보드의 마이크 단추를 누르고 말해도 글로 들어가요.</p>
      )}

      {/* 7. 자리 이름 */}
      <label class="field">
        <span>자리 이름</span>
        <input
          class="input"
          value={location}
          list={listId}
          placeholder="예: 욕실 — 문 맞은편 벽"
          enterKeyHint="done"
          onInput={(e) => {
            const v = e.currentTarget.value;
            setLocation(v);
            saveLoc.schedule(v);
          }}
          onBlur={() => saveLoc.flush()}
        />
        <datalist id={listId}>
          {props.locationSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>

      {viewer !== null && <PhotoViewer items={viewerItems} start={viewer} onClose={() => setViewer(null)} onDelete={removePhoto} onMakeFirst={makeFirst} />}
      {unsaved && (
        <UnsavedPhotos
          files={unsaved.files}
          message={unsaved.message}
          retry={async (fs) => {
            const res = await savePickedFiles(fs, pin);
            return { failed: res.failed, message: res.message };
          }}
          onClose={(n) => {
            setUnsaved(null);
            if (n) toast(`사진 ${n}장 저장됨`);
          }}
        />
      )}
    </div>
  );
}
