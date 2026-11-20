import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fill, check, ASKED, DERIVED } from '../scripts/fill.mjs';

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
  '기존 영상 틀': '  1. 훅: 오늘 구운 빵 한 장면\n  2. 마무리: 맺음말', '구체적으로 쓸 것': '재료·양·시간을 구체적으로 적는다.',
  '분야 안전 규칙': '따로 없음', '잘된 후킹 방식': '결과 먼저 보여 주기',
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
  assert.ok(out.includes('  1. 훅: 오늘 구운 빵 한 장면\n  2. 마무리: 맺음말'));
});

test('틱톡·외국어 답이면 틱톡 주소와 번역 병기 규칙이 들어간다', () => {
  const out = fill(template, { ...base(), '플랫폼': 'tiktok', '대사 언어': '영어', '번역 병기': true, '화자 목록': '`나:`·`자막:`' });
  assert.ok(out.includes('https://www.tiktok.com/@sample.shop/video/<영상 번호>'));
  assert.ok(out.includes('틱톡 영상 기획 5개'));
  assert.ok(out.includes('`→ `로 시작하는 한국어 번역'));
  assert.ok(out.includes('`영어 대사 / 한국어 번역` 꼴'));
  assert.ok(out.includes('shortcode 칸에 영상 번호'));
  assert.ok(out.includes('"url": "", "note": "M-### · 조회수 · 한 줄 · https://www.tiktok.com/@sample.shop/video/<영상 번호>"'));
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
  assert.ok(out.includes('items:[5개]'));
});

test('설명글이 그대로거나 빈 답은 무엇이 비었는지 알려 주고 멈춘다', () => {
  assert.throws(() => fill(template, example), /답이 덜 찼다/);
  const problems = check({ ...base(), '주요 주제': '', '대시보드 주소': 'https://dash.example.com/', '계정 아이디': '@sample' });
  assert.equal(problems.length, 3);
  assert.ok(check({ ...base(), '번역 병기': true }).some((p) => p.startsWith('번역 병기')));
  assert.ok(check({ ...base(), '플랫폼': 'youtube' }).some((p) => p.startsWith('플랫폼')));
});
