import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fillTopic, TOPIC_USED, TOPIC_SKILL_NAME, ASKED, DERIVED } from '../scripts/fill.mjs';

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
  assert.ok(head.includes('@sample.shop(샘플 \\"가게\\") 주제 지정 릴스 기획'));
  assert.equal(head.split('\n').length, 3);
});

test('레퍼런스 수집·다른 쓰기는 막혀 있다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('`/api/ref-search`, `/api/ref-add`는 부르지 않는다'));
  assert.ok(out.includes('https://dash.example.com/#scripts'));
  assert.ok(out.includes("d.origin === 'reels_tab'"));
  assert.ok(out.includes('  1. 훅: 오늘 구운 빵 한 장면\n  2. 마무리: 맺음말'));
});

test('틱톡·외국어 답이면 번역 병기 규칙과 틱톡 출처 규칙이 들어간다', () => {
  const out = fillTopic(template, { ...base(), '플랫폼': 'tiktok', '대사 언어': '영어', '번역 병기': true });
  assert.ok(out.includes('주제 지정 틱톡 영상 기획'));
  assert.ok(out.includes('`영어 대사 / 한국어 번역` 꼴'));
  assert.ok(out.includes('card와 url을 비우고 주소는 note에'));
});

test('답이 덜 찼으면 스킬을 만들지 않는다', () => {
  assert.throws(() => fillTopic(template, { ...base(), '시청자': '' }), /답이 덜 찼다/);
});

test('라이브러리 대본 구조와 주인 이야기를 대사에 넣는 규칙(1.5.0)을 주제 기획도 따른다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('`kind`가 `structure`인 것만 모은다'));
  assert.ok(out.includes('"where": "라이브러리(대본 구조)"'));
  assert.ok(out.includes('같은 라이브러리 구조는 5개 중 2개까지만'));
  assert.ok(out.includes('대사 한두 군데에 실제로 녹인다'));
});

test('후킹마다 도입부(introMd)를 쓰고 bodyMd 가 추천 도입부로 시작하게 한다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('"introMd": "**[도입]**'));
  assert.ok(out.includes('추천 후킹의 `introMd` + 빈 줄로 정확히 시작한다'));
  assert.ok(out.includes('대사 줄(화자 표기: `사장:`·`자막:`)'));
});

test('주제 기획: 대화창에 먼저 보여 주고, 고른 것만 검토할 초안 맨 앞에 올린다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('**대화창에 보여 준다.**'));
  assert.ok(out.includes('올리라는 말이 없으면 대시보드에는 아무것도 쓰지 않는다'));
  assert.ok(out.includes('## 6. 대화창에 보여 주기 (대시보드에 올리지 않는다)'));
  assert.ok(out.includes('## 7. 디벨롭'));
  assert.ok(out.includes('## 8. 올리기 (사용자가 올리라고 했을 때만)'));
  assert.ok(out.includes('`<date>-z<올리는 시각 HHMMSS>-<9 - 순서>`'));
  assert.ok(out.includes('"id": "",'));
  assert.ok(!out.includes('-t1'), '옛 -t 번호 방식이 남았다');
  assert.ok(!out.includes('검토할 초안으로 올린다'), '바로 올리던 옛 문구가 남았다');
  assert.ok(out.includes('**넓은 리서치는 사용자가 요청했을 때 한다**'));
  assert.ok(out.includes('(내 결과: 세 개 끝내는 데 걸린 시간)'));
  assert.ok(!out.includes('그럴듯한 예시로 채우고, bodyMd 첫 줄에'), '도입부와 부딪히는 예시 표시 규칙이 남았다');
});

test('주제 기획: z-id는 서버 정렬(date+id 역순)에서 오늘 다른 초안보다 앞에 오고 고른 순서를 지킨다', () => {
  const d = '2026-01-05';
  const ids = [`${d}-t5`, `${d}-r3`, `${d}-z153012-9`, `${d}-z153012-8`, `2026-01-04-z235959-9`, `${d}-z090000-9`];
  const sorted = ids.map((id) => ({ id, date: id.slice(0, 10) })).sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).map((p) => p.id);
  assert.deepEqual(sorted.slice(0, 3), [`${d}-z153012-9`, `${d}-z153012-8`, `${d}-z090000-9`]);
});

test('주제 기획: 대화창에는 대본 → 기획의도 → 참고 자료 순서로, 대사를 감싸지 않고 펼쳐 쓴다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('기획마다 **대본과 기획의도만** 채팅에 바로 펼쳐 쓴다. 순서는 제목 → `### 대본` → `### 기획의도` → **참고 자료**다'));
  assert.ok(out.includes('글 전체를 코드 블록·텍스트 박스에 넣지 않는다'));
  assert.ok(out.includes('화면 표기는 대사를 이해하는 데 꼭 필요한 것'));
  assert.ok(out.includes('후킹 3안, 촬영 전 확인할 것, 한눈에 보기 표는 대화창에 쓰지 않는다'));
  assert.ok(out.includes('기획의도 아래 맨 끝에 **참고 자료**를 짧게 단다'));
});

test('주제 기획: 기획마다 터진 원본에 묶고, 후보를 넓게 뽑아 버림 메모로 거르고, 내 영상 활용은 터진 이유를 옮긴다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('**기획마다 이미 터진 원본 영상 하나에 묶어서**'));
  assert.ok(out.includes('**원본이 모자라면 인스타그램에서 찾는다.**'));
  assert.ok(out.includes('그래도 원본이 없는 각도는 쓰지 않는다'));
  assert.ok(out.includes('## 4. 후보를 넓게 뽑고 걸러서 고르기'));
  assert.ok(out.includes('**후보 10~15개를 먼저 뽑는다.**'));
  assert.ok(out.includes('**버림·채택 메모로 거른다.**'));
  assert.ok(out.includes('**5개를 억지로 채우지 않는다.**'));
  assert.ok(out.includes('그 영상이 왜 터졌는지를 새 기획에 옮기라는 뜻으로 읽는다'));
  assert.ok(out.includes('옛 영상을 아는 사람만 알아듣는 말'));
  assert.ok(out.includes('`sources`의 첫 줄은 그 기획을 묶은 **원본**이다'));
  assert.ok(!out.includes('## 4. 다섯 각도 정하기'));
});

test('주제 기획: 이어지는 요청은 주제를 잇고, 원본은 인스타에서 평소 배율까지 재서 고른다', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('**이어지는 요청은 앞의 주제를 그대로 잇는다.**'));
  assert.ok(out.includes('내 영상 활용은 주제를 바꾸는 말이 아니라'));
  assert.ok(out.includes('https://www.instagram.com/explore/search/keyword/?q=<낱말>'));
  assert.ok(out.includes('https://www.instagram.com/<아이디>/reels/'));
  assert.ok(out.includes('**평소의 3배가 안 되면 원본으로 쓰지 않는다.**'));
  assert.ok(out.includes('원본 찾기는 인스타그램으로 충분하다. 유튜브·스레드·웹은 원본 찾기로 돌지 않는다.'));
  assert.ok(out.includes('새 기능·뉴스 주제라도 요청이 없으면 5번의 인스타 원본 찾기까지만 한다.'));
  assert.ok(out.includes('줘야 하는 권한, 따로 드는 비용을 확인한다'));
  assert.ok(out.includes('사용자가 마음에 안 든다고 한 기획과 같은 각도도 뺀다'));
  assert.ok(!out.includes('인스타그램 키워드 검색과 유튜브(국내·해외)에서'));
});

test('새 기능·뉴스 이름만 주제로 오면 그 기능 자체를 소개하는 기획으로 쓴다(1.6.3)', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('그 기능 자체를 소개하는 기획으로 쓴다'));
  assert.ok(out.includes('"활용법", "써먹는 법", "실험"처럼 말했을 때만 쓴다'));
  assert.ok(out.includes('누가 어디서 쓸 수 있는지(기기·요금제·지역)'));
});

test('방향이 열려 있으면 한 가지만 먼저 묻고, 이어지는 요청에선 다시 묻지 않는다(1.6.6)', () => {
  const out = fillTopic(template, base());
  assert.ok(out.includes('쓰기 전에 한 가지만 먼저 묻는다'));
  assert.ok(out.includes('### Q. 어떤 방향으로 주제를 잡으면 좋을지 느낌을 구체적으로 말씀해 주세요!\n\n    최대한 그 방향으로 기획해 보겠습니다.'));
  assert.ok(out.includes('이어지는 요청(다시 뽑기, 디벨롭, ○번 반영)에서는 다시 묻지 않는다'));
  assert.ok(out.includes('예시 답안') && out.includes('사용자가 그대로 골라 보내도 되는 말로'));
  assert.ok(!out.includes('그 밖에는 묻지 않는다') && !out.includes('2. 누가 보면 좋겠어요?'));
  assert.ok(out.split('\n---\n')[0].includes('어떤 방향으로 잡을지 한 가지만 먼저 묻고'));
});

test('기획의도는 네 칸(어떤 레퍼런스 영상인가·왜 터졌나·내 버전·기획의도)으로 쓰게 한다', () => {
  for (const name of ['매일할일.md', '주제기획.md']) {
    const text = fs.readFileSync(new URL(`../prompts/${name}`, import.meta.url), 'utf8');
    for (const label of ['어떤 레퍼런스 영상인가:', '왜 터졌나:', '내 버전:', '기획의도:']) assert.ok(text.includes(label), `${name}: ${label}`);
    assert.ok(!text.includes('기획의도 3~4줄'), `${name}: 예전 형식이 남아 있다`);
    assert.ok(!text.includes('칸마다 한 문장(공백 포함 80자'), `${name}: 너무 짧게 쓰던 규칙이 남아 있다`);
  }
});

test('왜 터졌나는 2~3문장 구체적으로, 기획의도는 3~4문장, 근거·중복·확인은 다른 칸에 쓰게 한다', () => {
  for (const name of ['매일할일.md', '주제기획.md']) {
    const text = fs.readFileSync(new URL(`../prompts/${name}`, import.meta.url), 'utf8');
    const line = text.split('\n').find((l) => l.includes('"intent":'));
    assert.ok(line.includes('왜 터졌나: 2~3문장') && line.includes('기획의도: 3~4문장') && line.includes('제목을 베끼거나'), name);
    assert.ok(line.includes('여기 쓰지 않고 sources·materials에 쓴다'), name);
  }
});
