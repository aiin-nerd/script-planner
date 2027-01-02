import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const answers = {
  '플랫폼': 'instagram', '계정 아이디': 'sample.shop', '계정 이름': '샘플 가게', '대시보드 주소': 'https://dash.example.com',
  '실행 시각': '매일 아침 7시 30분', '시간대': 'Asia/Seoul', '모델': '모델', '생각 수준': 'high', '주요 주제': '빵', '주인 이야기 이름': '내 이야기',
  '호칭·말투 규칙': '손님은 단골님', '화자 목록': '사장', '시청자': '동네 손님', '대사 언어': '한국어', '번역 병기': false, '분량 기준': '40초',
  '확인된 것만 쓰는 사실': '가격', '분야 안전 규칙': '따로 없음',
};
function pc(ans = answers) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-')); const kit = path.join(home, '키트');
  for (const d of ['scripts', 'prompts', 'config']) fs.cpSync(path.join(KIT, d), path.join(kit, d), { recursive: true, filter: (f) => !/account\.json|storyboard$/.test(f) || /example/.test(f) });
  fs.copyFileSync(path.join(KIT, 'VERSION'), path.join(kit, 'VERSION'));
  if (ans) fs.writeFileSync(path.join(kit, 'config', 'account.json'), JSON.stringify(ans));
  const run = (...a) => JSON.parse(spawnSync(process.execPath, [path.join(kit, 'scripts', 'after-update.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } }).stdout);
  const skill = (u, who) => { const f = path.join(home, '.aside', 'u', u, 'skills', 'user', 'topic-script-plans', 'SKILL.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `---\ndescription: "@${who}(가게) 옛 스킬"\n---\n`); return f; };
  return { home, kit, run, skill };
}

test('받은 뒤 지시문을 다시 채우고, 이 계정의 스킬만 바꾸고, 자리를 적는다', () => {
  const p = pc(); const mine = p.skill('0', 'sample.shop'); const other = p.skill('1', 'other.shop');
  const r = p.run('--from', '1.21.0'); assert.equal(r.ok, true, r.error);
  assert.equal(fs.readFileSync(mine, 'utf8'), fs.readFileSync(path.join(p.kit, 'routine', '주제기획', 'SKILL.md'), 'utf8'));
  assert.match(fs.readFileSync(other, 'utf8'), /옛 스킬/);
  assert.equal(fs.realpathSync(JSON.parse(fs.readFileSync(path.join(p.home, '.config', 'second-brain-tools', 'script-planner.json'), 'utf8')).path), fs.realpathSync(p.kit));
  assert.match(r.todo.join(), /루틴을 짧은 지시로 바꾸기/);
  assert.deepEqual(p.run('--registered').todo, []); assert.deepEqual(p.run().todo, []);
});

test('루틴에 등록하는 글은 짧고, 가리키는 파일이 실제로 있다', () => {
  const p = pc(); p.run(); const t = fs.readFileSync(path.join(p.kit, 'routine', '루틴_지시문.md'), 'utf8');
  assert.ok(t.length < 700); assert.ok(!t.includes('카드 대본')); const f = t.match(/(\S+매일할일_채움\.md)/)[1];
  assert.match(fs.readFileSync(f, 'utf8'), /\[매일 할 일\]/);
});

test('답이 모자라면 전 지시문을 남기고 물을 것을 알린다. 설치 전 폴더는 실패로 말한다', () => {
  const p = pc(); p.run(); const f = path.join(p.kit, 'routine', '매일할일_채움.md'); fs.writeFileSync(f, '전 지시문');
  fs.writeFileSync(path.join(p.kit, 'config', 'account.json'), JSON.stringify({ ...answers, '시청자': '' }));
  const r = p.run(); assert.equal(r.ok, true); assert.match(r.todo[0], /새로 답할 칸.*시청자/); assert.equal(fs.readFileSync(f, 'utf8'), '전 지시문');
  assert.equal(pc(null).run().ok, false); assert.equal(p.run('--busy').busy, false);
});

test('기획 카드가 채워지고, 스킬을 안 깐 PC 에는 깔지 한 번만 묻는다', () => {
  const p = pc(); const r = p.run('--registered'); assert.equal(r.ok, true, r.error);
  assert.match(fs.readFileSync(path.join(p.kit, 'routine', '기획초안_채움.md'), 'utf8'), /@sample\.shop/);
  assert.equal(r.todo.length, 1); assert.match(r.todo[0], /기획 스킬이 깔려 있지 않다/);
  assert.deepEqual(p.run().todo, []);
  const q = pc(); const f = q.skill('0', 'sample.shop'); assert.deepEqual(q.run('--registered').todo, []);
  assert.match(fs.readFileSync(f, 'utf8'), /기획초안_채움\.md/);
});

test('업데이트하면 루틴에 쌓인 메모를 비우라고 한 번만 알린다(1.31.1)', () => {
  const memo = (r) => r.todo.filter((x) => x.includes('전용 기억을 비운다')).length;
  const p = pc(); assert.equal(memo(p.run()), 1); assert.equal(memo(p.run()), 0);
  const q = pc(); assert.equal(memo(q.run('--registered')), 0); // 새로 깔 때는 비울 것이 없다
});
