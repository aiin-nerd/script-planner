// 회차 끝 소식 남기기 (1.17.0), 스토리보드를 뺀 뒤의 예전 답 (1.31.0)
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fill, check, fillTopic, fillDaily } from '../scripts/fill.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8').replace(/\r\n/g, '\n');
const daily = read('prompts', '매일할일.md'), topic = read('prompts', '주제기획.md');

const base = () => ({
  '플랫폼': 'instagram', '계정 아이디': 'sample.shop', '계정 이름': '샘플 가게', '대시보드 주소': 'https://dash.example.com',
  '실행 시각': '매일 아침 7시 30분(한국 시간)', '시간대': 'Asia/Seoul', '모델': 'Claude Opus 5.5', '생각 수준': 'high',
  '주요 주제': '동네 빵집의 하루와 빵 만드는 과정', '주인 이야기 이름': '내 이야기', '호칭·말투 규칙': '손님은 "단골님"',
  '화자 목록': '`사장:`·`자막:`', '시청자': '동네 손님', '대사 언어': '한국어', '번역 병기': false,
  '분량 기준': '40~60초 분량', '반복 금지 마무리 예시': '예: "내일도 문 엽니다"', '확인된 것만 쓰는 사실': '가격·영업 시간',
  '분야 안전 규칙': '따로 없음',
});

test('예전 답에 콘티 개수가 남아 있어도 그대로 돌고, 지시문에는 들어가지 않는다', () => {
  assert.ok(!('촬영 콘티 개수' in JSON.parse(read('config', 'account.example.json'))));
  const old = { ...base(), '촬영 콘티 개수': 3 };
  assert.deepEqual(check(old), []);
  for (const out of [fill(daily, old), fillTopic(topic, old), fillDaily((f) => read('prompts', f), old)]) assert.ok(!/콘티|스토리보드/.test(out));
  assert.match(fill(daily, old), /\n- 올린 뒤 [^\n]+확인한다\.\n\n## 대시보드에 소식 남기기\n/);
});

// ── 회차 끝 소식 ──
const newsOf = (text) => [...text.matchAll(/^(잘 끝남|멈춤):\s*(\{.*\})$/gm)].map((m) => [m[1], JSON.parse(m[2])]);
test('소식 두 줄은 그대로 보낼 수 있는 모양이고, 이미 도는 루틴에 붙이는 글과 똑같다', () => {
  const news = newsOf(daily);
  assert.deepEqual(news.map(([k]) => k), ['잘 끝남', '멈춤']);
  for (const [, n] of news) assert.deepEqual([n.action, n.source, n.heartbeat.staleAfterHours], ['report', '대본 자동기획', 50]);
  assert.deepEqual(news[0][1].resolve, ['run']);
  assert.equal(news[1][1].alerts[0].key, 'run', '멈춤 알림은 다음에 잘 끝나면 같은 이름으로 풀린다');
  assert.deepEqual(newsOf(read('docs', '기존_루틴_고치기.md')), news);
  const cards = newsOf(read('prompts', '매일기획.md'));
  assert.deepEqual(cards.map(([k, n]) => [k, n.source, n.heartbeat.staleAfterHours]), [['잘 끝남', '대본 자동기획', 50], ['멈춤', '대본 자동기획', 50]]);
  assert.ok(daily.includes('404면 인박스를 끈 대시보드이니 건너뛴다'));
});

test('기둥을 끈 대시보드의 견본 기둥을 진짜로 읽지 않는다', () => {
  for (const text of [daily, read('설치.md')]) assert.match(text, /`kit\.modules\.pillars` ?(가|이) `false` ?면[^\n]*견본/);
  for (const text of [daily, topic]) assert.match(text, /"pillar": "[^"]*기둥이 없거나 (kit\.modules\.pillars가 false면|기둥을 쓰지 않는 대시보드면)[^"]*한 낱말/);
});

test('리서처가 도는 시간에 맞춰 실행 시각을 권한다', () => {
  const install = read('설치.md');
  assert.ok(install.includes('리서처는 한 번에 최대 5시간 돈다') && install.includes('5시간 반 뒤'));
  assert.ok(!install.includes('최대 4시간') && !install.includes('기본은 아침 6시'));
});
