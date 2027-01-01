import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fillDraft, fillTopic, TOPIC_USED, TOPIC_SKILL_NAME, ASKED, DERIVED } from '../scripts/fill.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = fs.readFileSync(path.join(KIT, 'prompts', '주제기획.md'), 'utf8');

const base = () => ({
  '플랫폼': 'instagram', '계정 아이디': 'sample.shop', '계정 이름': '샘플 "가게"', '대시보드 주소': 'https://dash.example.com',
  '실행 시각': '매일 아침 6시(한국 시간)', '시간대': 'Asia/Seoul', '모델': 'Claude Opus 5.5', '생각 수준': 'high',
  '주요 주제': '동네 빵집의 하루와 빵 만드는 과정', '주인 이야기 이름': '내 이야기', '호칭·말투 규칙': '손님은 "단골님"',
  '화자 목록': '`사장:`·`자막:`', '시청자': '동네 손님', '대사 언어': '한국어', '번역 병기': false,
  '분량 기준': '40~60초 분량(대사·자막 공백 제외 250~400자)', '반복 금지 마무리 예시': '예: "내일도 문 엽니다"',
  '확인된 것만 쓰는 사실': '가격·영업 시간',
  '기존 영상 틀': '  1. 훅: 오늘 구운 빵 한 장면\n  2. 마무리: 맺음말', '구체적으로 쓸 것': '재료·양·시간을 구체적으로 적는다.',
  '분야 안전 규칙': '따로 없음', '잘된 후킹 방식': '결과 먼저 보여 주기',
});

test('주제 기획 지시문은 쓰는 칸을 모두 담고, 채우면 빈 자리가 남지 않는다', () => {
  for (const k of TOPIC_USED) assert.ok(template.includes(`[${k}]`), `주제 기획 지시문에 [${k}] 자리가 없다`);
  const out = fillTopic(template, base());
  for (const k of [...ASKED, ...DERIVED]) assert.ok(!out.includes(`[${k}]`), `[${k}] 가 남았다`);
});

test('스킬 머리말이 붙고 큰따옴표가 들어간 계정 이름도 한 줄로 안전하게 들어간다', () => {
  const out = fillTopic(template, base());
  const head = out.split('\n---\n')[0];
  assert.ok(out.startsWith('---\nname: "' + TOPIC_SKILL_NAME + '"\ndescription: "'));
  assert.ok(head.includes('@sample.shop(샘플 \\"가게\\") 주제 지정 릴스 기획과 대본'));
  assert.equal(head.split('\n').length, 3);
});

test('레퍼런스 수집·다른 쓰기는 막혀 있다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('`/api/ref-search`, `/api/ref-add`는 부르지 않는다'));
  assert.ok(out.includes('https://dash.example.com/#scripts'));
  assert.ok(out.includes("d.origin === 'reels_tab'"));
});

test('틱톡·외국어 답이면 번역 병기 규칙과 틱톡 출처 규칙이 들어간다', () => {
  const out = fillTopic(template, { ...base(), '플랫폼': 'tiktok', '대사 언어': '영어', '번역 병기': true });
  assert.ok(out.includes('주제 지정 틱톡 영상 기획과 대본'));
  assert.ok(out.includes('`영어 대사 / 한국어 번역` 꼴'));
  assert.ok(out.includes('card와 url을 비우고 주소는 note에'));
});

test('답이 덜 찼으면 스킬을 만들지 않는다', () => {
  assert.throws(() => fillTopic(template, { ...base(), '시청자': '' }), /답이 덜 찼다/);
});

test('주제 기획: z-id는 서버 정렬(date+id 역순)에서 오늘 다른 초안보다 앞에 오고 고른 순서를 지킨다', () => {
  const d = '2026-01-05';
  const ids = [`${d}-t5`, `${d}-r3`, `${d}-z153012-9`, `${d}-z153012-8`, `2026-01-04-z235959-9`, `${d}-z090000-9`];
  const sorted = ids.map((id) => ({ id, date: id.slice(0, 10) })).sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).map((p) => p.id);
  assert.deepEqual(sorted.slice(0, 3), [`${d}-z153012-9`, `${d}-z153012-8`, `${d}-z090000-9`]);
});

test('기획의도는 네 칸(레퍼런스·왜 터졌나·내 버전·기획의도)으로 쓰게 한다', () => {
  for (const name of ['매일할일.md', '주제기획.md']) {
    const text = fs.readFileSync(new URL(`../prompts/${name}`, import.meta.url), 'utf8');
    for (const label of ['레퍼런스:', '왜 터졌나:', '내 버전:', '기획의도:']) assert.ok(text.includes(label), `${name}: ${label}`);
    assert.ok(!text.includes('기획의도 3~4줄'), `${name}: 예전 형식이 남아 있다`);
    assert.ok(!text.includes('칸마다 한 문장(공백 포함 80자'), `${name}: 너무 짧게 쓰던 규칙이 남아 있다`);
  }
});

test('왜 터졌나는 짧은 줄글 3~4줄, 기획의도는 3~5줄, 목록·카드 번호 없이', () => {
  for (const name of ['매일할일.md', '주제기획.md']) {
    const text = fs.readFileSync(new URL(`../prompts/${name}`, import.meta.url), 'utf8');
    const line = text.split('\n').find((l) => l.includes('"intent":'));
    assert.ok(line.includes('짧은 줄글로(3~4줄)') && line.includes('기획의도: 3~5줄') && line.includes('카드 번호 없이'), name);
  }
});

test('주제 기획: 묻는 것은 주제 하나이고, 예시는 그 계정에 맞추고, 스스로 주제를 정하지 않는다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('### Q. 어떤 주제로 만들까요?') && out.includes('주제만 적으셔도 돼요.'));
  assert.ok(out.includes('다루는 것: 동네 빵집의 하루와 빵 만드는 과정. 보는 사람: 동네 손님.'));
  assert.ok(out.includes('묻는 것은 주제 하나다') && out.includes('스스로 주제를 정해 넘어가지 않는다'));
  assert.ok(!out.includes('어떤 느낌으로 만들까요') && !out.includes('어떤 방향으로 주제를'));
  assert.ok(out.split('\n---\n')[0].includes('대본을 쓸 때 주제가 없으면 주제만 묻는다'));
});

test('주제 기획: 단계와 걸리는 시간을 먼저 알리고, 완성 대본 3~5개를 바로 보여 주고, 올리라고 한 것만 올린다', () => {
  const out = fillTopic(template, base());
  for (const n of [1, 2, 3]) assert.ok(out.includes(`**[${n}/3] `), `${n}단계 안내가 없다`);
  assert.ok(out.includes('도구를 쓰기 전에 걸리는 시간부터 알리고') && out.includes('보통 8~12분 걸려요'));
  assert.ok(out.includes('더 묻거나 고르게 하지 않고 완성 대본까지 바로 간다') && out.includes('완성 대본 3~5개를 보여 준다') && out.includes('좋은 것이 3개면 3개로 끝낸다'));
  assert.ok(!out.includes('몇 번으로 쓸까요') && !out.includes('하나 골라 주세요'));
  assert.ok(out.includes('**고칠 곳을 말해 주세요. 마음에 드는 것은 "1번 올려 줘"라고 해 주세요.**'));
  assert.ok(out.includes('올리라고 하기 전에는 대시보드에 아무것도 쓰지 않는다'));
  const order = ['**이 대본은** ·', '**참고한 영상** ·', '**찍기 전에 챙길 것**', '**새로 넣은 사실의 근거**'].map((k) => out.indexOf(k));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])));
});

test('주제 기획: 의도가 먼저이고 터진 영상은 재료이며, 지어내지 않는다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('**의도가 먼저다.**') && out.includes('**터진 포인트를 살린다. 못 살리면 그 영상은 쓰지 않는다.**') && out.includes('**후킹이 억지스러우면 그 대본은 내지 않는다.**'));
  assert.ok(out.includes('자기 얘기라고 느낄 말로 연다') && out.includes('레퍼런싱 요소에 담긴 후킹') && out.includes('문장은 이 주제로 새로 쓴다'));
  assert.ok(out.includes('없는 경험·결과·숫자·고객 사례를 지어내지 않는다'));
  for (const m of ['로그인한 뒤 **계속**이라고', '**그냥 찾아 줘**라고', '**△△**로 넓혀서']) assert.ok(out.includes(m), m);
});

test('주제 기획: 진행 상황을 중간중간 알리고, 남은 시간은 실제로 걸린 시간으로 셈한다(1.13.0)', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('**진행 상황을 꼭 알린다.**') && out.includes('2~3분마다 한 번 알린다') && out.includes('1분 넘게 도는 일은 뒤에서 돌려'));
  assert.ok(out.includes('숫자는 실제로 한 만큼만 쓰고') && out.includes('늦어지면 까닭과 새로 걸릴 시간을 바로 말한다'));
});

test('주제 기획: 기다리지 않아도 되는 일은 겹쳐서 한다(1.14.0)', () => {
  const out = fillTopic(template, base());
  for (const m of ['**빨리 끝내는 법.**', '탭 5개씩 한꺼번에', '앞 60초만, 가벼운 모델(whisper base)로', '여러 개 동시에 켜면 오히려 느리다', '대시보드에 이미 있는 영상은 다시 받아쓰지 않는다', '대시보드에 있는 걸로만']) assert.ok(out.includes(m), m);
});

test('주제 기획: 형식·바탕 영상 수를 강제하지 않는다(1.15.0)', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('형식은 서로 달라도 되고 같아도 된다') && out.includes('개수를 채우려고 덜 좋은 것을 넣지 않는다'));
  for (const old of ['형식이 서로 달라야', '영상 하나에 대본 하나', '대본 하나에 바탕 영상 하나', '영상 5개를', '후보 8개']) assert.ok(!out.includes(old), old);
});

test('주제 기획: 대시보드가 읽는 저장 꼴은 그대로다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('"introMd": "**[도입]**') && out.includes('`recommended: true`인 후킹의 `introMd` + 빈 줄로 정확히 시작하고'));
  assert.ok(out.includes('`<date>-z<올리는 시각 HHMMSS>-<9 - 순서>`') && out.includes("{type:'scriptPlans', items:[고른 것]}"));
  for (const k of ['id', 'date', 'title', 'pillar', 'topic', 'intent', 'newStructure', 'why', 'apply', 'sources', 'materials', 'hooks', 'bodyMd']) assert.ok(out.includes(`"${k}":`), k);
});

test('주제 기획: 대본을 틀에 끼우는 규칙을 다시 늘리지 않는다(1.12.0)', () => {
  const out = fillTopic(template, base());
  for (const old of ['구간 6~8개', '대사 2~4줄', '꺾임(', '후보 10~15개', '구조 후보 3~5개', '2번까지만', '2개까지만']) assert.ok(!out.includes(old), old);
  assert.ok(out.includes('무엇을 참고하고, 어떤 형식으로, 몇 개를 쓸지는 네가 판단한다'));
  assert.ok(template.length < 8600, `지시문이 다시 길어졌다(${template.length}자)`);
});

test('후킹: 남의 첫 문장에 소재만 바꿔 끼우기, 3안 채우기, 안마다 출처 적기를 다시 넣지 않는다(1.18.0)', () => {
  for (const name of ['매일할일.md', '주제기획.md']) {
    const text = fs.readFileSync(new URL(`../prompts/${name}`, import.meta.url), 'utf8');
    for (const old of ['소재만 바꾼다', '후킹 3안', '후킹 안마다 출처']) assert.ok(!text.includes(old), `${name}: ${old}`);
    assert.ok(text.includes('후킹은 제일 좋은 것 하나면 된다'), name);
  }
});

// ── 기획 카드 (1.24.0) ──
const draft = fs.readFileSync(path.join(KIT, 'prompts', '기획초안.md'), 'utf8').replace(/\r\n/g, '\n');
test('"기획해 줘"는 기획 카드 문서로 보내고, 채우면 빈 자리가 남지 않는다', () => {
  const env = { kitDir: 'C:\\Users\\me\\script-planner' };
  const skill = fillTopic(template, base(), env), out = fillDraft(draft, base(), env);
  assert.ok(skill.includes('`C:/Users/me/script-planner/routine/기획초안_채움.md`'));
  assert.ok(skill.indexOf('## 먼저 볼 것') < skill.indexOf('## 대본을 부탁받았을 때'));
  assert.ok(skill.split('\n---\n')[0].includes('\\"기획해 줘\\"'));
  for (const k of [...ASKED, ...DERIVED, '키트 폴더']) assert.ok(!out.includes(`[${k}]`) && !skill.includes(`[${k}]`), k);
  assert.ok(out.includes('@sample.shop') && out.includes("d.origin === 'reels_tab'") && out.includes('C:/Users/me/script-planner/prompts/촬영콘티.md'));
});
test('기획 카드: 네 가지만 적고, 자료가 비어도 지어내지 않으며, 본보기가 한 분야로 쏠리지 않는다', () => {
  for (const must of ['말로 하는 대본은 쓰지 않는다', '카드는 최소 3개', '카드마다 다른 기둥', '비어 있는 것이 있으면 지어내지 말고', '버림 메모는 읽지 않는다', '제목도 마찬가지다', '모양만 본다', '올리라고 한 것만']) assert.ok(draft.includes(must), must);
  assert.ok(draft.includes('1 · 흥미유발') && draft.includes('2 · 가게 이야기'));
  assert.ok(draft.length < 6500, '길어지면 따르지 못한다: ' + draft.length);
});
