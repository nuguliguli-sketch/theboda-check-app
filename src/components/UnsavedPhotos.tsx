/**
 * 저장하지 못한 사진(「휴대폰 카메라 앱으로 찍기」 · 「앨범에서 고르기」로 들어온 것) — 앱 안 카메라와 같은 안전장치:
 * 버리지 않고 들고 있다가 「다시 저장」 · 「휴대폰에 내려받기」를 고르게 하고, 닫기는 두 번 눌러야 한다.
 * 안드로이드 「뒤로」로도 그냥 닫히지 않는다(같은 주소의 기록을 하나 넣어 두고 빠질 때 다시 넣음).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { isIos, saveFile } from '../lib/browser';
import { errorText, toast } from './ui';

export function UnsavedPhotos(props: {
  files: File[];
  message: string;
  /** 다시 저장 — 여전히 저장 못 한 파일을 돌려준다 */
  retry(files: File[]): Promise<{ failed: File[]; message: string }>;
  onClose(saved: number): void;
}) {
  const [files, setFiles] = useState(props.files);
  const [message, setMessage] = useState(props.message);
  const [busy, setBusy] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [discardAsk, setDiscardAsk] = useState(false);
  const doneRef = useRef(false);
  const savedRef = useRef(0);

  const close = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    if ((history.state as { unsavedPhotos?: boolean } | null)?.unsavedPhotos) history.back();
    props.onClose(savedRef.current);
  };

  useEffect(() => {
    const mark = { unsavedPhotos: true };
    history.pushState(mark, '', location.href);
    const onPop = () => {
      if (doneRef.current) return;
      history.pushState(mark, '', location.href);
      setDiscardAsk(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const retry = async () => {
    setBusy(true);
    try {
      const before = files.length;
      const res = await props.retry(files);
      savedRef.current += before - res.failed.length;
      if (!res.failed.length) {
        close();
        return;
      }
      setFiles(res.failed);
      setMessage(res.message);
    } finally {
      setBusy(false);
    }
  };

  const saveToPhone = async () => {
    const nav = navigator as Navigator & { canShare?(d: ShareData): boolean };
    try {
      if (isIos() && nav.share && nav.canShare?.({ files })) await nav.share({ files });
      else
        for (const [i, f] of files.entries()) {
          if (i) await new Promise((r) => setTimeout(r, 700));
          saveFile(f, f.name || `사진_${i + 1}.jpg`);
        }
      setDownloaded(true);
      setDiscardAsk(false);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast(errorText(e), true);
    }
  };

  const n = files.length;
  return (
    <>
      <div class="scrim dialog-scrim" />
      <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title">
        <h2 id="unsaved-title">사진 {n}장을 저장하지 못했어요.</h2>
        <p>{message || '휴대폰 저장 공간을 확인해 주세요.'} 사진은 아직 버리지 않았어요.</p>
        <div class="btn-row">
          <button class="btn btn-primary" type="button" disabled={busy} onClick={() => void retry()}>
            다시 저장
          </button>
          <button class="btn btn-secondary" type="button" disabled={busy} onClick={() => void saveToPhone()}>
            휴대폰에 내려받기
          </button>
        </div>
        {downloaded && (
          <p class="small" style="margin:12px 0 0">
            휴대폰({isIos() ? '사진 앱' : '「다운로드」 폴더'})에 {n}장이 다 있는지 확인해 주세요. 나중에 「앨범에서 고르기」로 이 기록에 넣을 수 있어요.
          </p>
        )}
        <div style="margin-top:12px">
          {discardAsk ? (
            <button class={downloaded ? 'btn btn-secondary btn-block' : 'btn btn-danger btn-block'} type="button" onClick={close}>
              {downloaded ? `받은 ${n}장을 휴대폰에서 확인했어요 — 닫기` : `정말 버리고 닫기(${n}장 사라짐)`}
            </button>
          ) : (
            <button class="link" type="button" onClick={() => setDiscardAsk(true)}>
              {downloaded ? '닫기' : '저장하지 않고 닫기'}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
