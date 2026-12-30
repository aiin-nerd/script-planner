#!/usr/bin/env node
// 새 판 내보내기 (고치는 사람 컴퓨터에서 실행). Node 표준 기능 + git 만 쓴다.
//
// 저장소는 하나다. 고치는 일은 dev 줄기에서 하고, 받는 쪽은 main 줄기만 받는다.
// 이 도구가 검사를 통과한 dev 를 main 으로 넘긴다.
//
//   node tools/release.mjs --dry    검사만 하고 넘기지 않는다
//   node tools/release.mjs          검사 → dev 올리기 → main 으로 넘기기
//
// 검사: 시험 전부 통과 · 키로 보이는 값 없음 · 섞이면 안 되는 이름 없음 · 커밋에 개인 메일 없음 ·
//       이 PC 에만 남아야 하는 파일(답·참고 사진·채운 지시문)이 저장소에 없음 · VERSION 과 변경 기록·새소식·package.json 이 맞음.
// 이름 목록은 저장소에 두지 않는다. 환경 변수 KIT_FORBIDDEN 이 가리키는 파일(낱말을 공백·줄바꿈으로 구분)을 쓴다.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEAK = /(sk-ant-|eyJ[A-Za-z0-9_-]{10,}\.eyJ|AIza|ghp_|gho_|github_pat_|xox[bp]-|sb_secret_|sbp_)[A-Za-z0-9_\-]{12,}/;
const OK_MAIL = /@users\.noreply\.github\.com$/;
const LOCAL_ONLY = /^(config\/account\.json|config\/storyboard\/|routine\/|logs\/)/;
const stop = (m) => { console.error('멈춤: ' + m); process.exit(1); };
const git = (...a) => { try { return execFileSync('git', a, { cwd: KIT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { stop(`git ${a.join(' ')} 실패\n${String(e.stderr || e.message).trim()}`); } };
const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

const dry = process.argv.includes('--dry');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'dev') stop('dev 줄기에서 실행한다 (git switch dev)');
if (git('status', '--porcelain')) stop('저장하지 않은 변경이 있다. 먼저 커밋한다');

const listFile = expand(process.env.KIT_FORBIDDEN || '');
if (!listFile || !fs.existsSync(listFile)) stop('섞이면 안 되는 이름 목록이 없다 (KIT_FORBIDDEN)');
const words = fs.readFileSync(listFile, 'utf8').split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());

for (const f of git('-c', 'core.quotepath=off', 'ls-files', '-z').split('\0').filter(Boolean)) {
  if (LOCAL_ONLY.test(f)) stop(`이 PC 에만 남아야 하는 파일이 저장소에 들어 있다 — ${f}`);
  const buf = fs.readFileSync(path.join(KIT, f));
  if (buf.includes(0)) { const hit = words.filter((w) => f.toLowerCase().includes(w)); if (hit.length) stop(`섞이면 안 되는 이름이 파일 이름에 있다 [${hit[0]}] — ${f}`); continue; }
  const text = buf.toString('utf8');
  if (LEAK.test(text)) stop(`키·토큰으로 보이는 값이 있다 — ${f}`);
  const low = (f + '\n' + text).toLowerCase();
  const hit = words.filter((w) => low.includes(w));
  if (hit.length) stop(`섞이면 안 되는 이름이 있다 [${hit.slice(0, 3).join(', ')}] — ${f}`);
}

const mails = [...new Set(git('log', '--format=%ae%n%ce').split('\n').filter(Boolean))].filter((m) => !OK_MAIL.test(m));
if (mails.length) stop('커밋에 개인 메일이 남아 있다 (noreply 주소로 다시 커밋한다)');

const version = fs.readFileSync(path.join(KIT, 'VERSION'), 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) stop('VERSION 이 1.2.3 꼴이 아니다');
if (!fs.readFileSync(path.join(KIT, 'CHANGELOG.md'), 'utf8').includes(`## ${version} `)) stop(`CHANGELOG.md 에 ${version} 줄이 없다`);
let news;
try { news = JSON.parse(fs.readFileSync(path.join(KIT, '새소식.json'), 'utf8')); } catch (e) { stop('새소식.json 을 읽지 못했다: ' + e.message); }
const told = (news.versions || []).find((v) => v.version === version);
if (!news.name || !told || !Array.isArray(told.items)) stop(`새소식.json 에 ${version} 이 없다. 사용자에게 알릴 것을 쉬운 말로 적는다(없으면 items 를 빈 목록으로)`);
if (told.dashboard !== undefined && !/^\d+\.\d+\.\d+$/.test(told.dashboard)) stop('새소식.json 의 dashboard 는 1.2.3 꼴로 적는다');
const pkg = JSON.parse(fs.readFileSync(path.join(KIT, 'package.json'), 'utf8'));
if (pkg.version !== version) stop(`package.json 의 version(${pkg.version}) 이 VERSION(${version}) 과 다르다`);

const t = spawnSync('npm', ['test', '--silent'], { cwd: KIT, encoding: 'utf8', shell: process.platform === 'win32' });
if (t.status !== 0) stop('시험이 통과하지 못했다\n' + String(t.stdout + t.stderr).slice(-1500));

if (dry) { console.log(`검사 통과 (${version}). 넘기지 않음`); process.exit(0); }
git('push', '-q', 'origin', 'dev'); git('push', '-q', 'origin', 'dev:main');
git('tag', '-f', 'v' + version); git('push', '-q', '-f', 'origin', 'v' + version);
console.log(`내보냄: ${version} (main)`);
