/**
 * PC로 보내기: 기록 전체를 zip 하나로 만들어 저장하거나 공유한다. 빈 곳이 있어도 막지 않는다.
 * 브라우저는 저장·공유가 정말 끝났는지 알려 주지 않는다 → "보냈다"고 단정하지 않고
 * "파일을 만든 때"만 기록하며, 이 휴대폰에서 지우기 전에는 PC에서 열어 봤는지 꼭 확인받는다.
 */
import { useEffect, useState } from 'preact/hooks';
import { canShareFile, isIos, saveFile, shareFile } from '../lib/browser';
import { markExported, summarizeProject, type ProjectSummary } from '../lib/db';
import { formatBytes, formatDateTime } from '../lib/naming';
import { exportProjectPackage, type ExportResult } from '../lib/pkg';
import { endCheckSummary, gapTexts } from '../lib/record';
import type { ProjectData } from '../lib/types';
import { go } from '../hooks';
import { errorText, runBusy, toast } from './ui';

export function SendView({ data }: { data: ProjectData }) {
  const { project } = data;
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [made, setMade] = useState<ExportResult | null>(null);
  const check = endCheckSummary(project, data.pins);

  useEffect(() => {
    summarizeProject(project.id).then(setSummary);
  }, [project.id, project.updatedAt]);

  // 내용이 바뀌면 만든 파일은 버린다(옛 파일을 보내지 않게)
  useEffect(() => setMade(null), [project.updatedAt]);

  const make = async () => {
    const out = await runBusy('PC로 보낼 파일 만드는 중', (progress) => exportProjectPackage(project.id, (d, t) => progress('PC로 보낼 파일 만드는 중', d, t)));
    if (out) {
      setMade(out);
      if (out.skipped) toast(`이 휴대폰에서 읽지 못한 파일 ${out.skipped}개는 빠졌어요. 나머지는 모두 들어갔어요.`, true);
    }
  };

  const save = async () => {
    if (!made) return;
    saveFile(made.blob, made.fileName);
    await markExported(project.id, made.builtAt);
    toast('저장을 시작했어요. 「내 파일 → 다운로드」에 파일이 생겼는지 확인해 주세요.');
  };

  const share = async () => {
    if (!made) return;
    try {
      const ok = await shareFile(made.blob, made.fileName);
      if (ok) {
        await markExported(project.id, made.builtAt);
        toast('보낼 앱으로 넘겼어요. 받은 쪽에서 파일이 열리는지 확인해 주세요.');
      }
    } catch (e) {
      toast(errorText(e) + ' 「파일로 저장하기」를 써 주세요.', true);
    }
  };

  const changed = project.updatedAt > (project.lastExportedAt ?? 0);
  const shareable = made ? canShareFile(made.blob, made.fileName) : false;
  const ios = isIos();
  const gaps = gapTexts(check).reduce((n, g) => n + g.count, 0);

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
      <h1>PC로 보내기</h1>
      {summary && (
        <p class="lead num">
          도면 {summary.sheets}장 · 핀 {summary.pins}곳 · 사진 {summary.photos}장 · 약 {formatBytes(summary.bytes)}
        </p>
      )}
      {gaps > 0 && (
        <p class="small" style="margin:0 0 12px">
          <span class="warn">
            {gapTexts(check)
              .filter((g) => g.count > 0)
              .map((g) => g.text)
              .join(' · ')}
          </span>{' '}
          — 그래도 보낼 수 있어요.{' '}
          <button class="link" type="button" style="min-height:0;padding:0" onClick={() => go(`/p/${project.id}/check`)}>
            끝내기 전 확인 보기
          </button>
        </p>
      )}
      <p style="margin:0 0 16px">
        {changed ? (
          <span class="status">파일로 만든 뒤 바뀐 기록이 있어요</span>
        ) : (
          <span class="muted">마지막으로 파일을 만든 때 {project.lastExportedAt ? formatDateTime(project.lastExportedAt) : '-'} · 그 뒤 바뀐 기록 없음</span>
        )}
      </p>
      <div class="box">
        <p>
          <strong>1.</strong> 아래 단추로 파일 하나(zip)를 만들어요. 사진 원본이 모두 들어가요.
        </p>
        <p>
          <strong>2.</strong>{' '}
          {ios
            ? '「다른 앱으로 보내기」를 누르고 「파일에 저장」이나 구글 드라이브로 보내요(PC가 윈도라 에어드롭은 안 돼요).'
            : '「파일로 저장하기」를 누르면 휴대폰의 「내 파일 → 다운로드」에 저장돼요. USB 케이블로 PC에 옮기거나, 그 파일을 길게 눌러 공유 → Quick Share로 PC에 보내요.'}
        </p>
        <p>
          <strong>3.</strong> PC에서 사진 수가 맞는지 확인한 뒤에만 휴대폰에서 지워요.
        </p>
      </div>
      <p class="field-note">압축을 풀지 않고 그대로 옮겨 주세요. 카카오톡은 큰 파일이 안 갈 수 있어요. 휴대폰의 기록은 그대로 남아요.</p>

      {made && (
        <div style="margin-top:24px">
          <h2 style="margin-top:0">파일이 준비됐어요</h2>
          <p class="small num" style="word-break:break-all">
            {made.fileName} · {formatBytes(made.blob.size)}
            <br />
            도면 {made.counts.sheets}장 · 핀 {made.counts.pins}곳 · 사진 {made.counts.photos}장
          </p>
          <div class="btn-row">
            {shareable && (
              <button class="btn btn-secondary" type="button" onClick={share}>
                다른 앱으로 보내기
              </button>
            )}
            <button class="btn btn-secondary" type="button" onClick={make}>
              파일 다시 만들기
            </button>
          </div>
        </div>
      )}

      <div class="bottombar">
        <div class="inner">
          {made ? (
            <button class="btn btn-primary" type="button" onClick={save}>
              파일로 저장하기
            </button>
          ) : (
            <button class="btn btn-primary" type="button" onClick={make}>
              PC로 보낼 파일 만들기
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
