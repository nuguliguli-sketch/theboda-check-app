// GitHub Pages 올리기 — 이 컴퓨터에서 빌드한 dist 만 gh-pages 가지에 올린다(자동 배포 설정 없이).
// 사용: npm run deploy   (사장님 승인 뒤에만 — AGENTS.md "배포")
// 하는 일: 시험 → 빌드 → 임시 폴더에 dist 복사 → gh-pages 가지로 강제 올림(그 가지는 빌드 결과만 담음).
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd, cwd = process.cwd()) => execSync(cmd, { cwd, stdio: 'inherit' });
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

const dirty = out('git status --porcelain');
if (dirty) {
  console.error('커밋 안 한 변경이 있습니다 — 먼저 커밋하세요(올린 판과 코드가 같게).');
  process.exit(1);
}
const remote = out('git remote get-url origin');
const head = out('git rev-parse --short HEAD');
run('npm test');
run('npm run build');
const tmp = mkdtempSync(join(tmpdir(), 'theboda-pages-'));
try {
  cpSync('dist', tmp, { recursive: true });
  writeFileSync(join(tmp, '.nojekyll'), '');
  run('git init -q -b gh-pages', tmp);
  run(`git config user.name "${out('git config user.name')}"`, tmp);
  run(`git config user.email "${out('git config user.email')}"`, tmp);
  run('git add -A', tmp);
  run(`git commit -q -m "배포: main ${head}"`, tmp);
  run(`git push -f "${remote}" gh-pages`, tmp);
  console.log(`올림: main ${head} → gh-pages`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
