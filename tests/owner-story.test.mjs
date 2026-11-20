import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const first = fs.readFileSync(path.join(KIT, 'prompts', '주인이야기_첫채움.md'), 'utf8');
const daily = fs.readFileSync(path.join(KIT, 'prompts', '매일할일.md'), 'utf8');
const install = fs.readFileSync(path.join(KIT, '설치.md'), 'utf8');

test('매일 지시문이 이름으로 찾는 절이 첫 채움의 제목에 그대로 있다', () => {
  for (const h of ['말투와 자주 쓰는 표현', '아직 영상으로 덜 다룬 이야기']) {
    assert.ok(daily.includes(`'${h}'`), `매일 지시문이 '${h}' 를 찾지 않는다`);
    assert.ok(first.includes(`\n## ${h}\n`), `첫 채움에 "## ${h}" 제목이 없다`);
  }
});

test('대시보드가 요약에 남기는 절(한 줄·철학·강점·말투)이 제목에 들어 있다', () => {
  const heads = [...first.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  for (const word of ['한 줄', '철학', '강점', '말투']) assert.ok(heads.some((h) => h.includes(word)), `"${word}" 가 든 제목이 없다`);
});

test('첫 채움은 비어 있을 때만 하고, 넣기 직전에 다시 확인하며, 9,000자를 넘기지 않는다', () => {
  assert.ok(first.includes('한 글자라도 있으면 아무것도 하지 않고 끝낸다'));
  assert.ok(first.includes('여전히 비어 있는지'));
  assert.ok(first.includes('9,000자를 넘기지 않는다'));
  assert.ok(first.includes("type:'ownerStory'"));
});

test('설치 안내가 첫 채움을 질문보다 먼저 부르고, 매일 지시문은 그 칸을 쓰지 않는다', () => {
  assert.ok(install.indexOf('prompts/주인이야기_첫채움.md') < install.indexOf('## 2. 질문'));
  assert.ok(!daily.includes("type:'ownerStory'"));
});
