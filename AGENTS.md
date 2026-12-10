# AGENTS.md — 더보다 진단 체크 기록(현장 휴대폰 앱) · Claude·Codex 공용 매뉴얼

현장 진단 체크(사전 · 중간 ① · 중간 ② · 마무리)에서 도면 핀 · 사진 · 공정 · 결과 · 본 것을 휴대폰에 남기고, zip 하나로 PC에 보내는 앱. 서버 · 로그인 · 동기화 없음(이 휴대폰 안에만 저장).
설계 근거: `C:/work/theboda-renovation/docs/07_중간진단체크-도면기록-설계.md`(4장 기록 칸 · 5장 끝내기 전 확인 · 9장 공정 표 · 13장 PC로 보낼 파일 약속). 진행 상황은 `HANDOFF.md`.

## 꼭 지킬 것
- **공개 저장소가 될 수 있다 — 실제 고객 · 주소 · 단지 이름 · 업체 이름 · 동호수 · 사진을 어디에도 넣지 않는다**(코드 · 시험 · 예시 글 · 시험 그림 모두). 시험 자료는 지어낸 이름(예: 「한빛아파트 시험」)과 스크립트로 그린 시험 평면도만. `test-output/` · `test-fixtures/`는 git에 넣지 않는다.
- **이 앱은 다른 회사의 점검 기록 앱을 복사해 만들었다. 원본은 그 회사의 제품이다** — 원본 폴더는 읽기만 하고 고치지 않는다. 원본 회사 이름 · 로고 · 색 · 그 회사 고객 자료를 이 저장소에 넣지 않는다(코드 · 주석 · 문서 · 그림 모두). 넣기 전에 `src` · `public` · `index.html`에서 원본 회사 이름을 검색해 0건인지 확인한다.
- **배포 · push는 사장님 승인 뒤에만.** 커밋도 요청이 있을 때만.
- 주소 = https://nuguliguli-sketch.github.io/theboda-check-app/ (저장소 `nuguliguli-sketch/theboda-check-app` 공개, 사장님 승인 2026-12-10 "그 주소로 올려"). 배포 = 커밋 뒤 `npm run deploy`(`scripts/deploy-pages.mjs` — 시험 · 빌드 뒤 `dist`만 `gh-pages` 가지로 올림). GitHub Actions 자동 배포는 쓰지 않는다(지금 로그인에 workflow 권한이 없음). 커밋 이메일은 이 저장소 설정의 GitHub noreply 주소(개인 메일을 공개 기록에 남기지 않게).
- 내부 이름은 더보다 것만: 저장소(IndexedDB) `theboda-check`, 오프라인 저장본 `theboda-check-app-*` · `theboda-check-extra`, 파일 형식 `theboda-check-package` 판 1, zip 안 목록 `record.json`, 내보낸 파일 이름 `진단체크_<현장>_<날짜>_<HHMM>.zip`, 주소는 상대 경로(`base: './'`).
- `record.json` 칸을 바꾸면 `PACKAGE_VERSION`을 올리고 예전 판 읽기를 남기며, `normalize()`와 사무실 도구(theboda-renovation `tools/` — 읽는 쪽) · docs/07 13장을 같이 맞춘다.

## 화면 원칙(더보다 디자인 규칙 v2 — 더보다 `THEBODA-DESIGN-RULES.md`(VibeCoding 폴더))
- 색: 바탕 paper `#f6f4ef`, 묶음 paper-2 `#ece8df`, 선 `#e2ded5` · 입력칸 테두리 `#857f75`, 글자 `#2a2a28` · 보조 `#6b675f`, 남색 `#1a3669`(제목 · 주 버튼 · 링크 — 넓은 면 금지), 경고 글자 `#9a3a2e`. 그라데이션 · 그림자 금지(하단 시트 · 확인 창만 `0 4px 16px rgba(42,42,40,0.08)`).
- 글꼴 `"Pretendard Variable", "Noto Sans KR", sans-serif`(글꼴 파일은 넣지 않음). 로고 = 왼쪽 위 가로형 남색(`public/theboda-logo.svg`, 높이 28px). 아이콘 = `scripts/make-icons.mjs`.
- 현장용: 글자 17px · 단추 52px, 한 화면에 주 버튼 하나, 쉬운 우리말(영어 · 줄임말 금지). 기능은 늘리기보다 뺀다.

## 확인(“됐다”는 실행 증거 후에만)
- `npm test` · `npx tsc --noEmit` · `npm run build`
- 진짜 Edge 375px: `node scripts/screens-check.mjs`(preview 5281) · `node scripts/offline-check.mjs`(preview) · `node scripts/camera-check.mjs`(dev 5280). 휴대폰 실제 기기(카메라 방향 · 화질 · 설치)는 스크립트로 대신할 수 없다 — 실제 안드로이드로 확인한다.
- 이 노트북의 `python`은 윈도 스토어 껍데기라 멈춘다. 파이썬이 필요하면 `C:/work/modeling/.venv/Scripts/python.exe`(그 폴더는 고치지 않음).
