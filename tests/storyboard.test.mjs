// 촬영 콘티(골라 쓰는 것)와 회차 끝 소식 남기기 (1.17.0)
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fill, check, fillTopic } from '../scripts/fill.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8').replace(/\r\n/g, '\n');
const daily = read('prompts', '매일할일.md'), topic = read('prompts', '주제기획.md'), guide = read('prompts', '촬영콘티.md');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const base = () => ({
  '플랫폼': 'instagram', '계정 아이디': 'sample.shop', '계정 이름': '샘플 가게', '대시보드 주소': 'https://dash.example.com',
  '실행 시각': '매일 아침 7시 30분(한국 시간)', '시간대': 'Asia/Seoul', '모델': 'Claude Opus 5.5', '생각 수준': 'high',
  '주요 주제': '동네 빵집의 하루와 빵 만드는 과정', '주인 이야기 이름': '내 이야기', '호칭·말투 규칙': '손님은 "단골님"',
  '화자 목록': '`사장:`·`자막:`', '시청자': '동네 손님', '대사 언어': '한국어', '번역 병기': false,
  '분량 기준': '40~60초 분량', '반복 금지 마무리 예시': '예: "내일도 문 엽니다"', '확인된 것만 쓰는 사실': '가격·영업 시간',
  '기존 영상 틀': '  1. 훅: 오늘 구운 빵 한 장면', '구체적으로 쓸 것': '재료·양·시간을 구체적으로 적는다.',
  '분야 안전 규칙': '따로 없음', '잘된 후킹 방식': '결과 먼저 보여 주기',
});

// ── 켜고 끄기 ──
test('개수를 0 으로 적으면 지시문에 흔적도 빈 줄도 남지 않는다', () => {
  assert.equal(JSON.parse(read('config', 'account.example.json'))['촬영 콘티 개수'], 1);
  const none = { ...base(), '촬영 콘티 개수': 0 };
  for (const answers of [none]) {
    assert.deepEqual(check(answers), [], '예전 답 파일(칸 없음)도 그대로 채워진다');
    const out = fill(daily, answers);
    assert.ok(!out.includes('촬영 콘티:') && !out.includes('촬영콘티.md') && !out.includes('[촬영 콘티 순서]'));
    assert.match(out, /\n- 올린 뒤 [^\n]+확인한다\.\n\n## 대시보드에 소식 남기기\n/);
  }
  // 윈도우에서 받은 줄바꿈(CRLF)이어도 빈 줄이 남지 않는다
  assert.match(fill(daily.replace(/\n/g, '\r\n'), none).replace(/\r\n/g, '\n'), /\n- 올린 뒤 [^\n]+확인한다\.\n\n## 대시보드에 소식 남기기\n/);
});

test('GPT 가 연결된 대시보드에서만, 기획을 다 올린 뒤에 정한 개수만큼 붙이게 하고, 이 PC 의 폴더가 들어간다', () => {
  const env = { kitDir: 'C:\\Users\\me\\script-planner' };
  const two = fill(daily, { ...base(), '촬영 콘티 개수': 2 }, env), all = fill(daily, { ...base(), '촬영 콘티 개수': 5 }, env);
  assert.ok(two.includes('올린 기획 중 먼저 찍으면 좋을 2개에') && all.includes('올린 기획 모두에'));
  assert.ok(fill(daily, base(), env).includes('먼저 찍으면 좋을 1개에'), '칸이 없으면 하루 1개');
  for (const out of [two, all]) {
    assert.ok(out.includes('`health.env.OPENAI_API_KEY`가 `true`일 때만 하고, 아니면 말없이 건너뛴다'));
    assert.ok(out.includes('`C:/Users/me/script-planner/prompts/촬영콘티.md`'));
    const at = ["type:'scriptPlans', items:", '\n- 올린 뒤 `/api/state`를 다시 읽어', '\n- 촬영 콘티: 기획을 다 올리고 확인한 뒤에', '\n## 대시보드에 소식 남기기'].map((k) => out.indexOf(k));
    assert.ok(at.every((v, i) => v > 0 && (i === 0 || v > at[i - 1])), '올리기 → 확인 → 콘티 → 소식 순서');
  }
});

test('개수는 0~5 숫자만 받는다', () => {
  for (const bad of [6, -1, 1.5, '2', true, null, '']) assert.ok(check({ ...base(), '촬영 콘티 개수': bad }).some((p) => p.startsWith('촬영 콘티 개수')), String(bad));
  for (const ok of [0, 1, 5]) assert.deepEqual(check({ ...base(), '촬영 콘티 개수': ok }), []);
});

test('주제 기획 스킬에는 끝에 한 줄이 붙고, 개수가 0 이면 없다', () => {
  const env = { kitDir: '/Users/me/script-planner' };
  const off = fillTopic(topic, { ...base(), '촬영 콘티 개수': 0 }, env), on = fillTopic(topic, { ...base(), '촬영 콘티 개수': 1 }, env);
  assert.ok(!off.includes('촬영콘티.md') && !topic.includes('촬영콘티.md'));
  assert.equal(on, off + '\n## 스토리보드\n사용자가 스토리보드(콘티)도 붙여 달라고 하면, 올린 뒤에 `/Users/me/script-planner/prompts/촬영콘티.md`를 읽고 그대로 한다.\n');
});

// ── 붙이는 순서 ──
test('스토리보드 순서: 글은 고치지 않고, 원본 캡처·다른 사람 사진을 쓰지 않으며, 참고 사진은 이 PC 에만 남는다', () => {
  for (const must of ['글은 이미 끝난 것이다', '캡처로 대신하지도 않는다', '계정 주인 본인(성인)', '늘 가상의 인물로 그린다', '게시물로 쓰지 않는다', '돌아가는 길을 찾지 않는다']) assert.ok(guide.includes(must), must);
  assert.ok(read('.gitignore').split('\n').includes('config/storyboard/'));
  const rule = /const LOCAL_ONLY = (\/.+\/);/.exec(read('tools', 'release.mjs'))[1];
  assert.ok(new Function('return ' + rule)().test('config/storyboard/face-front.jpg'), '내보내기 검사도 참고 사진을 막는다');
});

test('그림은 대시보드에 맡긴다: 참고 사진을 줄여 넘기고, 사진이 없으면 골라 둔 표지를 쓰게 두고, 옛 대시보드면 만들지 않는다', async () => {
  const blocks = [...guide.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 2);
  const run = async (files, SpStory) => {
    const asked = []; const win = SpStory ? { SpStory: { make: async (...a) => { asked.push(a); } } } : {};
    const page = { evaluate: (fn, arg) => new Function('window', 'SpStory', 'Image', 'document', `return (${fn})`)(win, win.SpStory,
      class { naturalWidth = 4000; naturalHeight = 2000; set src(v) { queueMicrotask(() => this.onload()); } },
      { createElement: () => { const c = { getContext: () => ({ drawImage() {} }), toDataURL: () => `small:${c.width}x${c.height}` }; return c; } })(arg) };
    const code = blocks[0].replace('const files = [];', `const files = ${JSON.stringify(files)};`).replace('<기획 id>', 'p1') + '\nreturn begun;';
    return [await new AsyncFunction('fs', 'page', code)({ readFile: async () => Buffer.from('x') }, page), asked];
  };
  assert.deepEqual(await run(['a.png', 'b.jpg'], true), ['시작', [['p1', ['small:1024x512', 'small:1024x512']]]]);
  assert.deepEqual(await run([], true), ['시작', [['p1', undefined]]]);
  assert.deepEqual(await run([], false), ['옛 대시보드', []]);
  new AsyncFunction('page', blocks[1]);
  assert.ok(guide.includes('네가 사진을 골라 넣지 않는다'));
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
