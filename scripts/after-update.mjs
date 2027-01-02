#!/usr/bin/env node
// 새 판을 받은 뒤 할 일 — 지시문을 다시 채우고, 깔아 둔 주제 기획 스킬을 새 것으로 바꾸고, 이 폴더의 자리를 이 PC 에 적어 둔다.
// 세컨드브레인 관리자가 "받기" 뒤에 부르고, 설치할 때도 한 번 돌린다. 결과는 JSON 한 줄이다. 대시보드에는 아무것도 쓰지 않는다.
//
//   node scripts/after-update.mjs                 다시 채우고 자리를 적는다
//   node scripts/after-update.mjs --registered    매일 루틴을 짧은 지시문(routine/루틴_지시문.md)으로 등록했다고 적는다
//   node scripts/after-update.mjs --busy          지금 도는 중인지(이 키트는 시작할 때 지시문을 다 읽으므로 늘 아니다)
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = 'topic-script-plans';
const HOME = process.env.HOME && process.platform !== 'win32' ? process.env.HOME : (process.env.USERPROFILE || os.homedir());
const at = (...p) => path.join(KIT, ...p);
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const say = (o) => { console.log(JSON.stringify(o)); process.exit(o.ok ? 0 : 1); };

if (process.argv.includes('--busy')) say({ ok: true, busy: false });

// 깔린 주제 기획 스킬의 자리: 적어 둔 곳(routine/스킬_자리.txt) + Aside 계정 폴더. 다른 계정의 스킬은 건드리지 않는다.
function installedSkills(handle) {
  const found = new Set(read(at('routine', '스킬_자리.txt')).split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  const base = path.join(HOME, '.aside', 'u');
  try { for (const u of fs.readdirSync(base)) found.add(path.join(base, u, 'skills', 'user', SKILL, 'SKILL.md')); } catch { /* Aside 폴더가 다른 데 있으면 적어 둔 곳만 본다 */ }
  return [...found].filter((f) => read(f).slice(0, 600).includes(`@${handle}(`));
}

try {
  if (!fs.existsSync(at('config', 'account.json'))) throw new Error('config/account.json 이 없다. 아직 설치하지 않은 폴더다');
  const todo = [];
  const mark = at('routine', '짧은지시로_등록됨.txt');
  if (process.argv.includes('--registered')) { fs.mkdirSync(at('routine'), { recursive: true }); fs.writeFileSync(mark, new Date().toISOString() + '\n'); }

  const r = spawnSync(process.execPath, [...process.execArgv, at('scripts', 'fill.mjs')], { cwd: KIT, encoding: 'utf8' });
  const said = String(r.stderr || '').trim();
  if (r.status !== 0) {
    // 답이 모자라면 전에 채운 지시문이 그대로 남아 있어 루틴은 계속 돈다
    if (!said.startsWith('답이 덜 찼다')) throw new Error(said || '지시문을 채우지 못했다');
    todo.push(`새로 답할 칸이 있다. 사용자에게 물어 config/account.json 에 채운 뒤 node scripts/after-update.mjs 를 다시 돌린다. 그때까지 루틴은 전 지시문으로 돈다. ${said.replace(/\s*\n\s*/g, ' ')}`);
  } else {
    if (!String(r.stdout).includes('채움')) throw new Error('지시문 채우기가 아무 말도 하지 않았다');
    const { ['계정 아이디']: handle } = JSON.parse(read(at('config', 'account.json')));
    const skills = installedSkills(String(handle).trim());
    for (const f of skills) fs.copyFileSync(at('routine', '주제기획', 'SKILL.md'), f);
    // 스킬을 안 깐 PC 는 "기획해 줘"가 안 통한다 — 한 번만 묻게 한다 (1.24.0)
    const asked = at('routine', '기획스킬_물음.txt');
    if (!skills.length && !fs.existsSync(asked)) {
      todo.push('기획 스킬이 깔려 있지 않다. 사용자에게 "기획해 줘라고 하면 기획 카드를 바로 보여 주는 스킬을 깔까요?"라고 한 번만 묻고, 깐다고 하면 설치.md 8단계의 2번대로 넣는다.');
      fs.writeFileSync(asked, new Date().toISOString() + '\n');
    }
  }
  if (!fs.existsSync(mark)) todo.push('어사이드의 매일 루틴이 아직 지시문 전체를 담은 옛 방식이면 새 판을 따라오지 못한다. 사용자에게 이 말을 어사이드에 붙여 넣어 달라고 한다: "' + KIT.replace(/\\/g, '/') + '/설치.md 의 [루틴을 짧은 지시로 바꾸기]대로 해 줘"');

  // 루틴이 회차마다 스스로 적어 둔 메모는 찾지 않아도 다음 회차에 딸려 들어간다 — 업데이트할 때 한 번만 비우게 한다 (1.31.1)
  const memo = at('routine', '루틴메모_비움.txt');
  if (!fs.existsSync(memo)) {
    if (!process.argv.includes('--registered')) todo.push("매일 루틴의 전용 기억을 비운다. REPL 에서 aside.routines.get('<매일 루틴 ID>').metadata.memoryPath 로 파일을 찾아, 제목 줄 말고 적힌 것이 있으면 routine/ 에 사본을 두고 제목 줄만 남긴다. 비어 있으면 넘어간다.");
    fs.mkdirSync(at('routine'), { recursive: true }); fs.writeFileSync(memo, new Date().toISOString() + '\n');
  }

  const reg = path.join(HOME, '.config', 'second-brain-tools'); fs.mkdirSync(reg, { recursive: true });
  fs.writeFileSync(path.join(reg, 'script-planner.json'), JSON.stringify({ path: KIT }) + '\n');
  say({ ok: true, version: read(at('VERSION')).trim(), todo });
} catch (e) { say({ ok: false, error: e.message }); }
