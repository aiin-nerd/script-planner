import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fill, fillDaily, fillDraft, check, ASKED, DERIVED, fillCard, checkCard, wantsCard, CARD_ASKED, CARD_DERIVED } from '../scripts/fill.mjs';
import { spawnSync } from 'node:child_process';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = fs.readFileSync(path.join(KIT, 'prompts', '매일할일.md'), 'utf8');
const example = JSON.parse(fs.readFileSync(path.join(KIT, 'config', 'account.example.json'), 'utf8'));

const base = () => ({
  '플랫폼': 'instagram', '계정 아이디': 'sample.shop', '계정 이름': '샘플 가게', '대시보드 주소': 'https://dash.example.com',
  '실행 시각': '매일 아침 6시(한국 시간)', '시간대': 'Asia/Seoul', '모델': 'Claude Opus 5.5', '생각 수준': 'high',
  '주요 주제': '동네 빵집의 하루와 빵 만드는 과정', '주인 이야기 이름': '내 이야기', '호칭·말투 규칙': '손님은 "단골님"',
  '화자 목록': '`사장:`·`자막:`', '시청자': '동네 손님', '대사 언어': '한국어', '번역 병기': false,
  '분량 기준': '40~60초 분량(대사·자막 공백 제외 250~400자)', '반복 금지 마무리 예시': '예: "내일도 문 엽니다"',
  '확인된 것만 쓰는 사실': '가격·영업 시간',
  '분야 안전 규칙': '따로 없음',
});

test('지시문의 [ ] 자리는 답하는 칸·만들어 내는 칸과 하나도 빠짐없이 맞는다', () => {
  for (const k of [...ASKED, ...DERIVED]) assert.ok(template.includes(`[${k}]`), `지시문에 [${k}] 자리가 없다`);
  for (const k of ASKED) assert.ok(k in example, `예시 설정에 "${k}" 칸이 없다`);
  for (const k of ['플랫폼', '대사 언어', '번역 병기']) assert.ok(k in example);
});

test('인스타그램 답으로 채우면 채울 자리가 남지 않고 주소가 릴스 꼴이 된다', () => {
  const out = fill(template, base());
  for (const k of [...ASKED, ...DERIVED]) assert.ok(!out.includes(`[${k}]`));
  assert.match(out, /@sample\.shop\(샘플 가게\) 릴스 기획 5개/);
  assert.ok(out.includes('https://www.instagram.com/sample.shop/reel/<shortcode>/'));
  assert.ok(out.includes('https://dash.example.com/#scripts'));
  assert.ok(out.includes('대사와 자막은 한국어로 쓴다.'));
  assert.ok(!out.includes('한국어 번역'));
  assert.ok(out.includes('"url": "https://www.instagram.com/sample.shop/reel/<shortcode>/"'));
  assert.ok(out.includes('같은 계정 레퍼런스들의 조회수 중앙값'));
  assert.ok(!out.includes('tiktok.com'));
});

test('틱톡·외국어 답이면 틱톡 주소와 번역 병기 규칙이 들어간다', () => {
  const out = fill(template, { ...base(), '플랫폼': 'tiktok', '대사 언어': '영어', '번역 병기': true, '화자 목록': '`나:`·`자막:`' });
  assert.ok(out.includes('https://www.tiktok.com/@sample.shop/video/<영상 번호>'));
  assert.ok(out.includes('틱톡 영상 기획 5개'));
  assert.ok(out.includes('`→ `로 시작하는 한국어 번역'));
  assert.ok(out.includes('`영어 대사 / 한국어 번역` 꼴'));
  assert.ok(out.includes('shortcode 칸에 영상 번호'));
  assert.ok(out.includes('"url": "", "note": "M-### · 조회수 · 참고한 점 · https://www.tiktok.com/@sample.shop/video/<영상 번호>"'));
  assert.ok(out.includes('card와 url을 비우고 주소는 note에'));
  assert.ok(out.includes('[data-e2e="video-views"]'));
});

test('같은 날 다시 돌 때 번호를 이어 쓰고, 레퍼런스 수집은 하지 않는다는 규칙이 들어 있다', () => {
  const out = fill(template, base());
  assert.ok(out.includes('가장 큰 번호 다음부터 이어 쓴다'));
  assert.ok(out.includes('`/api/ref-search`, `/api/ref-add`는 부르지 않는다'));
});

test('대본 형식에 쓰는 대괄호(구간 이름·올릴 목록)는 그대로 남는다', () => {
  const out = fill(template, base());
  assert.ok(out.includes('`**[이름]**`'));
  assert.ok(out.includes('items:[만든 것]'));
});

test('설명글이 그대로거나 빈 답은 무엇이 비었는지 알려 주고 멈춘다', () => {
  assert.throws(() => fill(template, example), /답이 덜 찼다/);
  const problems = check({ ...base(), '주요 주제': '', '대시보드 주소': 'https://dash.example.com/', '계정 아이디': '@sample' });
  assert.equal(problems.length, 3);
  assert.ok(check({ ...base(), '번역 병기': true }).some((p) => p.startsWith('번역 병기')));
  // 하위 주소에 붙은 대시보드(1.3.1): 경로는 받고, 끝의 / 와 ?·# 는 막는다
  assert.equal(check({ ...base(), '대시보드 주소': 'https://portal.example.com/content' }).length, 0);
  for (const bad of ['https://portal.example.com/content/', 'https://portal.example.com/content#scripts', 'https://dash.example.com?x=1', 'http://dash.example.com'])
    assert.ok(check({ ...base(), '대시보드 주소': bad }).some((p) => p.startsWith('대시보드 주소')), bad);
  assert.ok(check({ ...base(), '플랫폼': 'youtube' }).some((p) => p.startsWith('플랫폼')));
});

// ── 카드 대본 루틴 (골라 쓰는 것) ──
const cardTemplate = fs.readFileSync(path.join(KIT, 'prompts', '카드대본.md'), 'utf8');
const cardBase = () => ({ ...base(), '카드 대본 단계 이름': '대본 써 주세요', '카드 확인 주기': '6시간마다(0시·6시·12시·18시)' });

test('단계 이름을 비워 두면 카드 대본 루틴은 쓰지 않는 것으로 본다', () => {
  assert.equal(wantsCard(base()), false);
  assert.equal(wantsCard({ ...base(), '카드 대본 단계 이름': '' }), false);
  assert.equal(wantsCard(cardBase()), true);
  assert.equal(wantsCard(example), false, '예시 설정은 기본이 안 쓰는 것');
  assert.deepEqual(check(base()), [], '매일 지시문은 카드 칸 없이도 채워진다');
});

test('카드 대본 지시문을 채우면 채울 자리가 남지 않고 이 PC 의 폴더·명령이 들어간다', () => {
  for (const k of [...CARD_ASKED, ...CARD_DERIVED]) assert.ok(cardTemplate.includes(`[${k}]`), `지시문에 [${k}] 자리가 없다`);
  for (const k of CARD_ASKED) assert.ok(k in example, `예시 설정에 "${k}" 칸이 없다`);
  const out = fillCard(cardTemplate, cardBase(), { kitDir: 'C:\\Users\\me\\script-planner', python: 'python' });
  assert.equal(/\[[^\]\n]{1,20}\]/.test(out.replace(/\[초안 완료\]|\[이름\]|\[원문 \+ 새 구역\]|\[카드ID[^\]]*\]|\[\{[^\n]*?\}\]|\["[^\n]*?"\]|\[설정[^\]]*\]|\[카드 대본\]/g, '')), false, '채우지 못한 [ ] 가 남았다');
  assert.ok(out.includes(`'대본 써 주세요' 칸`));
  assert.ok(out.includes('python "C:/Users/me/script-planner/scripts/card_script.py"'));
  assert.ok(out.includes('주기는 6시간마다(0시·6시·12시·18시)'));
  assert.ok(out.includes('@sample.shop(샘플 가게)'));
  assert.ok(!out.includes('→'.repeat(2)));
});

test('외국어 계정이면 카드 대본의 후킹도 번역을 같이 쓰게 한다', () => {
  const out = fillCard(cardTemplate, { ...cardBase(), '플랫폼': 'tiktok', '대사 언어': '영어', '번역 병기': true }, { kitDir: '/home/me/kit', python: 'python3' });
  assert.ok(out.includes('후킹은 `영어 대사 / 한국어 번역` 꼴로 한 줄에 쓴다.'));
  assert.ok(out.includes('바로 아랫줄에 `→ `로 시작하는 한국어 번역'));
});

test('카드 대본 답이 덜 찼으면 무엇이 비었는지 알려 준다', () => {
  assert.ok(checkCard({ ...cardBase(), '카드 확인 주기': '' }).some((m) => m.startsWith('카드 확인 주기')));
  assert.ok(checkCard({ ...cardBase(), '카드 대본 단계 이름': '가'.repeat(13) }).some((m) => m.includes('12자')));
  assert.throws(() => fillCard(cardTemplate, { ...cardBase(), '카드 확인 주기': '' }), /답이 덜 찼다/);
});

test('카드 대본 지시문에는 운영자 쪽 전용 연결이 섞여 있지 않다', () => {
  for (const word of ['보고 연결', 'report-company', 'AppData', 'G:/', 'c_trf4nv']) assert.ok(!cardTemplate.includes(word), word);
  assert.ok(cardTemplate.includes('도우미 말고 다른 방법으로 카드에 쓰지 않는다'));
  assert.ok(cardTemplate.includes('한 글자도 바꾸지 않고'));
});

test('도우미의 자체 시험이 통과한다 (파이썬이 있는 PC 에서만)', (t) => {
  const py = ['python3', 'python'].find((c) => spawnSync(c, ['--version']).status === 0);
  if (!py) return t.skip('파이썬이 없다');
  const r = spawnSync(py, [path.join(KIT, 'scripts', 'card_script.py'), 'selftest'], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true, JSON.stringify(j.tests.filter((x) => !x.pass)));
  assert.ok(j.tests.length >= 15);
});

// ── 채널 정체성에서 옮겨 온 답의 마크다운 기호 (1.3.2) ──
test('답에 섞인 마크다운 제목·굵게 기호는 지시문에 넣을 때 걷어 내고, 적어 둔 답은 그대로 둔다', () => {
  const answers = { ...cardBase(), '주요 주제': '## 동네 빵집의 하루\n**빵 만드는 과정**', '분야 안전 규칙': '  1. **칼**: 조심\n  * *결과* 먼저 #빵스타그램 2**3' };
  const before = structuredClone(answers);
  const card = fillCard(cardTemplate, answers, { kitDir: '/kit', python: 'python3' });
  for (const out of [fill(template, answers), card]) {
    assert.ok(out.includes('동네 빵집의 하루\n빵 만드는 과정'));
    assert.ok(!out.includes('## 동네 빵집') && !out.includes('**빵 만드는'));
    assert.ok(out.includes('`사장:`·`자막:`') && out.includes('`**[이름]**`'), '형식을 가리키는 기호는 그대로다');
  }
  assert.ok(card.includes('1. 칼: 조심\n  - 결과 먼저 #빵스타그램 2**3'), '해시태그와 셈은 그대로다');
  assert.deepEqual(answers, before);
  const code = fillCard(cardTemplate, { ...cardBase(), '분야 안전 규칙': '구간 이름은 `**[훅]**` 꼴로 쓴다.', '계정 아이디': '__my_id__' });
  assert.ok(code.includes('구간 이름은 `**[훅]**` 꼴로 쓴다.') && code.includes('@__my_id__(샘플 가게)'));
});

test('지시문과 설치 안내는 채널 정체성의 기호를 빼고 읽되 저장된 글은 고치지 않게 한다', () => {
  const install = fs.readFileSync(path.join(KIT, '설치.md'), 'utf8');
  for (const t of [template, install]) assert.match(t, /채널 정체성[^\n]*`##`·`\*\*`[^\n]*기호는 빼고[^\n]*고치지 않는다/);
});

// ── 날짜는 한국 시간 (1.3.2) ──
test('매일 지시문이 알려 주는 식으로 오늘을 구하면 한국 날짜가 나온다', () => {
  const out = fill(template, base());
  const line = out.split('\n').find((l) => l.startsWith('- 오늘 날짜는'));
  const code = /`(new Intl\.DateTimeFormat[^`]+)`/.exec(line)?.[1];
  assert.ok(code, '날짜 구하는 식이 있다');
  const at = (iso) => new Function('Date', `return ${code}`)(class extends Date { constructor() { super(iso); } });
  assert.equal(at('2026-12-10T16:30:00Z'), '2026-12-11');
  assert.equal(at('2026-12-10T14:59:59Z'), '2026-12-10');
  assert.ok(line.includes('`toISOString()` 의 날짜는 쓰지 않는다'));
});

test('다른 지시문과 설치 안내가 적게 하는 날짜도 한국 날짜다', () => {
  const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8');
  assert.ok(cardTemplate.includes('`YYYYMMDD-HHMM`(한국 시간) 꼴'));
  assert.ok(read('prompts', '주인이야기_첫채움.md').includes('날짜는 모두 한국 시간 기준이다'));
  assert.ok(read('설치.md').includes('한 줄 남긴다: 날짜(한국 시간)'));
});

// ── 출처 메모는 줄이지 않고 전부 (1.3.2) ──
test('채운 지시문의 출처 예시는 내 영상까지 메모를 한 줄로 쓰라고 하지 않는다', () => {
  for (const platform of ['instagram', 'tiktok']) {
    const out = fill(template, { ...base(), '플랫폼': platform });
    const notes = out.split('\n').filter((l) => l.trim().startsWith('{"where":'));
    assert.equal(notes.length, 2, platform);
    for (const l of notes) { assert.ok(/참고한 점|맞는 까닭|살린 곳/.test(l), l); assert.ok(!l.includes('한 줄'), l); }
  }
});

// ── 소재는 리서처 카드에서만 (1.4.0) ──
const poolOf = (platform, list) => {
  const out = fill(template, { ...base(), '플랫폼': platform });
  const code = /const pool = (list\.filter\(.+\));/.exec(out)?.[1];
  assert.ok(code, '골라내는 식이 있다');
  return new Function('list', `return ${code}`)(list).map((d) => d.id);
};

test('인스타그램: 리서처가 담은 카드만 남고 자동 수집·직접 추가·틱톡 키워드 수집은 빠진다', () => {
  const ig = 'https://www.instagram.com/reel/abc/';
  assert.deepEqual(poolOf('instagram', [
    { id: 'kit', origin: 'keyword', note: '피드/Q1 · 기둥 · 8점', url: ig }, { id: 'tab', origin: 'reels_tab', note: null, url: ig },
    { id: 'source', origin: 'source', note: null, url: ig, starred: true, views: 9e6 }, { id: 'manual', origin: 'manual', note: '피드에서 봄', url: ig },
    { id: 'tiktok', origin: 'keyword', note: '빵', url: 'https://www.tiktok.com/@a/video/1' }, { id: 'none', url: ig },
  ]), ['kit', 'tab']);
});

test('틱톡: 대시보드의 키워드 검색으로 담긴 카드는 메모 첫머리로 가려 뺀다', () => {
  const url = 'https://www.tiktok.com/@a/video/1';
  assert.deepEqual(poolOf('tiktok', [
    { id: 'feed', origin: 'keyword', note: '피드/Q1 · 기둥', url }, { id: 'search', origin: 'keyword', note: '검색 · Q2 · 기둥', url },
    { id: 'word', origin: 'keyword', note: '빵 만들기', url }, { id: 'word2', origin: 'keyword', note: '검색 잘되는 법', url },
    { id: 'empty', origin: 'keyword', note: null, url }, { id: 'source', origin: 'source', note: null, url }, { id: 'manual', origin: 'manual', note: '피드/Q1', url },
  ]), ['feed', 'search']);
});

test('다른 레퍼런스로 채우지 않고, 출처 자리에도 다른 종류가 남아 있지 않다', () => {
  const out = fill(template, base());
  assert.ok(out.includes('있는 만큼만 만든다') && out.includes('다른 레퍼런스로 채우지 않는다'));
  assert.ok(out.includes('"where": "리서처 레퍼런스"'));
  for (const old of ['유행 포맷|', '`trends.formats`', 'reelLibrary의 kind', '두루 살펴봐']) assert.ok(!out.includes(old), old);
});

// ── 원본 하나에 충실하게, 요소를 끼우지 않는다 (1.26.0) ──
const read1 = (f) => fs.readFileSync(new URL('../prompts/' + f, import.meta.url), 'utf8');
const borrowed = ['분명히 나을 때만', '여는 방식을 가져온다', '가장 센 것에서 가져오고', 'library.hook', 'library.structure', '"where": "라이브러리', '여럿을 섞어도'];
test('완성 대본·주제 대본·카드 대본은 원본의 후킹과 전개를 따르고 다른 영상의 요소를 끼우지 않는다', () => {
  for (const f of ['매일할일.md', '주제기획.md', '카드대본.md']) {
    const text = fs.readFileSync(new URL('../prompts/' + f, import.meta.url), 'utf8');
    assert.ok(/골라 끼우지 않는다/.test(text), f);
    assert.ok(/그대로 따른다|그대로 따르고/.test(text), f);
    for (const old of borrowed) assert.ok(!text.includes(old), f + ': ' + old);
  }
});

test('"대본 쓰자"는 쓰는 법을 자기 글 안에 담고 있다(1.31.0)', () => {
  const t = read1('주제기획.md');
  assert.ok(t.includes('**스크립트 쓰는 법.**') && t.includes('초, 구간 이름, 화살표는 적지 않는다'));
  assert.ok(!t.includes('"스크립트 쓰는 법"을 그대로 따른다'), '없어진 글을 가리킨다');
});

// ── 판단을 한쪽으로 기울게 하는 것을 넣지 않는다 (1.28.0) ──
test('따라 쓰게 되는 본보기, 늘 쓰던 틀, 채택·버림에서 읽은 취향을 지시문에 넣지 않는다', () => {
  for (const f of ['기획초안.md', '매일기획.md', '매일할일.md', '주제기획.md', '카드대본.md'])
    for (const old of ['본보기', '기존 영상 틀', '잘된 후킹 방식', '취향을 읽', '버림 메모의 이유는 피하고', '눈금으로 삼는다']) assert.ok(!read1(f).includes(old), f + ': ' + old);
  const basis = fs.readFileSync(new URL('../docs/선별기준.md', import.meta.url), 'utf8');
  for (const old of ['메모를 따른다', '채택 메모에 적힌 방향']) assert.ok(!basis.includes(old), old);
  // 예전 답에 없어진 칸이 남아 있어도 그대로 돌고, 그 글은 지시문에 들어가지 않는다
  const old = { ...cardBase(), '기존 영상 틀': '옛틀옛틀', '구체적으로 쓸 것': '옛글옛글', '잘된 후킹 방식': '옛훅옛훅' };
  assert.deepEqual(checkCard(old), []);
  assert.ok(!/옛틀|옛글|옛훅/.test(fillCard(cardTemplate, old, { kitDir: '/kit', python: 'python3' }) + fill(template, old)));
});

test('주인 이야기는 들어맞으면 대사에 넣고, 안 맞으면 끼우지 않는다', () => {
  const out = fill(template, { ...base(), '주인 이야기 이름': '내 이야기' });
  assert.ok(out.includes('내 이야기는 들어맞을 때 대사에 녹인다') && out.includes('안 맞으면 억지로 끼우지 않는다'));
});

test('힘쓰는 순서는 후킹·주제·내용이고, 말투는 가볍게만 맞춘다(1.20.0)', () => {
  const out = fill(template, base());
  for (const must of ['① 후킹 ② 주제 ③ 풀 스크립트의 내용', '원본에 충실하게 간다', '말투는 가볍게만 맞춘다']) assert.ok(out.includes(must), must);
});

// ── 틀에 끼우는 규칙을 뺐다 (1.16.0) ──
test('매일 지시문은 방법을 모델에 맡기고, 끼워 맞추게 하던 규칙을 다시 늘리지 않는다', () => {
  const out = fill(template, base());
  for (const must of ['네가 판단한다', '개수를 채우려고 덜 좋은 것을 넣지 않는다', '터진 포인트를 살린다', '후킹이 억지스러우면 그 대본은 내지 않는다', '어디가 실제고 어디가 예시인지']) assert.ok(out.includes(must), must);
  for (const old of ['구간 6~8개', '대사 2~4줄', '꺾임', '2번까지만', '2개까지만']) assert.ok(!out.includes(old), old);
  assert.ok(template.length < 7000, `지시문이 다시 길어졌다(${template.length}자)`);
});

// ── 매일 올리는 것은 기획 카드 (1.25.0) ──
const readPrompt = (f) => fs.readFileSync(path.join(KIT, 'prompts', f), 'utf8');
// ── 짧은 부탁 하나로 만든다 (1.31.0) ──
test('매일 기획과 "기획해 줘"는 같은 짧은 부탁을 쓰고, 계정 답에서 규칙을 끌어오지 않는다', () => {
  const env = { kitDir: 'C:\\키트' }, rules = { '호칭·말투 규칙': '호칭규칙표', '분야 안전 규칙': '안전규칙표', '분량 기준': '분량표', '시청자': '시청자표', '주요 주제': '주제표' };
  const daily = fillDaily(readPrompt, { ...base(), ...rules }, env), ask = fillDraft(readPrompt('기획초안.md'), { ...base(), ...rules }, env);
  const pick = (t) => t.split('## 1. 고르기')[1].split('어떻게 고를지는 네 판단에 맡길게')[0], write = (t) => t.split('## 2. 대본 쓰기')[1].split('\n## 3.')[0];
  assert.equal(pick(daily), pick(ask)); assert.equal(write(daily), write(ask));
  for (const out of [daily, ask]) {
    for (const must of ['@sample.shop', '총 5개', '후킹은 그 주제에 맞고 어울리는 걸로', "d.origin === 'reels_tab'", 'https://www.instagram.com/reel/<shortcode>/', 'Asia/Seoul']) assert.ok(out.includes(must), must);
    for (const k of [...ASKED, ...DERIVED, '키트 폴더']) assert.ok(!out.includes('[' + k + ']'), k);
    for (const mark of Object.values(rules)) assert.ok(!out.includes(mark), mark);
    assert.ok(!/콘티|스토리보드|채택|버림/.test(out));
    assert.ok(out.length < 3600, '다시 길어졌다: ' + out.length);
  }
  assert.ok(daily.includes('[매일 할 일]') && daily.includes('"source":"대본 자동기획"'));
  assert.ok(ask.includes('올리라고 한 것만'));
});
// ── 고르기와 쓰기를 나눈다 (1.32.0) ──
test('고를 때는 대본을 쓰지 않고, 대본은 영상마다 따로 쓰게 맡긴 뒤 받은 그대로 낸다', () => {
  for (const out of [fillDaily(readPrompt, base()), fillDraft(readPrompt('기획초안.md'), base())]) {
    const [pick, rest] = out.split('## 2. 대본 쓰기'), ask = rest.split('\n---\n')[1];
    assert.ok(pick.includes('여기서는 대본을 쓰지 마') && pick.includes('주제에는 넣지 마') && !pick.includes('후킹'));
    assert.ok(rest.includes('새 하위 에이전트(subagent)를 하나씩') && rest.includes('하위 에이전트를 열 수 없으면') && rest.includes('pillars는 뺀다'));
    for (const must of ['릴스 대본 하나를 써줘.', '@sample.shop', '<계정.json 경로>', '<원본 파일 경로>', '<주제 한 줄>', '<저장할 파일 경로>', '후킹은 그 주제에 맞고 어울리는 걸로', '대시보드에는 올리지 마', '# 기획의도', '# 스크립트']) assert.ok(ask.includes(must), must);
    assert.ok(/고치거나 줄이지 말고/.test(rest.split('\n---\n')[2]));
  }
});
test('틱톡 계정은 카드 고르는 조건과 주소 꼴이 틱톡 것으로 들어간다', () => {
  const out = fillDaily(readPrompt, { ...base(), '플랫폼': 'tiktok' });
  assert.ok(out.includes('tiktok.com/@') && out.includes('shortcode 칸에 영상 번호') && out.includes('틱톡 영상 대본 하나를 써줘.') && !out.includes('instagram.com'));
});
test('완성 대본을 고른 계정만 전처럼 완성 대본을 받고, 틀린 낱말은 알려 준다', () => {
  assert.equal(fillDaily(readPrompt, { ...base(), '매일 기획 방식': '완성 대본' }), fill(template, { ...base(), '매일 기획 방식': '완성 대본' }));
  assert.ok(check({ ...base(), '매일 기획 방식': '대본' }).some((m) => m.startsWith('매일 기획 방식')));
});
