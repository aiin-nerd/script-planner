#!/usr/bin/env node
// 지시문 채우기 — config/account.json 의 답으로 prompts/매일할일.md 의 [ ] 자리를 채워
// routine/매일할일_채움.md 를 만든다. Node 표준 기능만 쓴다.
// 답에 "카드 대본 단계 이름"이 있으면 prompts/카드대본.md 도 채워 routine/카드대본_채움.md 를 만든다(카드 대본 루틴은 골라 쓰는 것).
// 매일 올리는 것은 기획 카드다(prompts/매일기획.md → routine/매일할일_채움.md, 1.25.0). 답에 "매일 기획 방식": "완성 대본"이라고 적은 계정만 prompts/매일할일.md 를 쓴다.
// prompts/기획초안.md 도 늘 채워 routine/기획초안_채움.md 를 만든다(스크립트까지 쓴 기획 카드 — 주제 기획 스킬이 읽는다).
// prompts/주제기획.md 는 늘 채워 routine/주제기획/SKILL.md 를 만든다(주제 기획 스킬 — 깔지는 골라서. 새로 답할 칸 없음).
// 매일 지시문에는 콘티 붙이는 순서가 들어가고, 대시보드에 GPT 가 연결됐을 때만 돈다(만드는 법은 prompts/촬영콘티.md). "촬영 콘티 개수"를 0 으로 적으면 아예 뺀다.
//
// 루틴에 등록하는 것은 routine/루틴_지시문.md 의 짧은 글이다. 돌 때마다 채운 파일을 읽으므로, 새 판을 받아 다시 채우면 루틴도 따라온다.
//
//   node scripts/fill.mjs            채워서 routine/ 에 쓴다
//   node scripts/fill.mjs --check    쓰지 않고 답이 다 찼는지만 본다
//
// 답이 비었거나 설명글([ … ])이 그대로 남아 있으면 무엇이 비었는지 알려 주고 멈춘다.
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 사용자가 답하는 칸
export const ASKED = ['계정 아이디', '계정 이름', '대시보드 주소', '실행 시각', '시간대', '모델', '생각 수준', '주요 주제',
  '주인 이야기 이름', '호칭·말투 규칙', '화자 목록', '시청자', '분량 기준', '확인된 것만 쓰는 사실', '분야 안전 규칙'];
// 답에서 만들어 내는 칸
export const DERIVED = ['영상 부르는 말', '레퍼런스 주소 형식', '플랫폼 참고', '대사 언어 규칙', '후킹 언어 규칙',
  '평소 대비 확인법', '내 영상 출처 예시', '내 영상 출처 규칙', '리서처 카드 조건', '촬영 콘티 순서'];

// 매일 루틴이 올리는 것 — 칸이 없으면 기획 카드(1.25.0)
export const DAILY_WAYS = ['기획 카드', '완성 대본'];

// 카드 대본 루틴(골라 쓰는 것)의 칸 — 단계 이름을 적었을 때만 본다
// 기존 영상 틀·구체적으로 쓸 것·잘된 후킹 방식은 1.16.0 부터 매일 지시문이 쓰지 않아 카드 대본에만 남았다
export const CARD_STYLE = ['기존 영상 틀', '구체적으로 쓸 것', '잘된 후킹 방식'];
export const CARD_ASKED = ['카드 대본 단계 이름', '카드 확인 주기', ...CARD_STYLE];
export const CARD_DERIVED = ['카드 후킹 언어 규칙', '키트 폴더', '파이썬 명령'];
// 주제 기획 스킬(골라 쓰는 것)이 쓰는 칸 — 매일 지시문과 같은 답만 쓴다
export const TOPIC_SKILL_NAME = 'topic-script-plans';
export const TOPIC_USED = ['계정 아이디', '계정 이름', '대시보드 주소', '시간대', '주요 주제', '주인 이야기 이름', '호칭·말투 규칙',
  '화자 목록', '시청자', '분량 기준', '확인된 것만 쓰는 사실', '분야 안전 규칙', '영상 부르는 말', '레퍼런스 주소 형식', '플랫폼 참고',
  '대사 언어 규칙', '후킹 언어 규칙', '평소 대비 확인법', '내 영상 출처 예시', '내 영상 출처 규칙', '리서처 카드 조건'];

// 카드 대본 지시문이 매일 지시문과 같이 쓰는 칸
const CARD_SHARED = ['계정 아이디', '계정 이름', '대시보드 주소', '모델', '생각 수준', '주요 주제', '주인 이야기 이름', '호칭·말투 규칙',
  '화자 목록', '분량 기준', '확인된 것만 쓰는 사실', '기존 영상 틀', '구체적으로 쓸 것', '분야 안전 규칙', '잘된 후킹 방식', '대사 언어 규칙'];

// 레퍼런스 리서처가 담은 카드만 골라내는 조건(1.4.0). 대시보드가 카드마다 담긴 길(origin)과 메모(note)를 준다.
//   reels_tab = 리서처 전용 표시가 있는 대시보드 · keyword = 통합판에서 리서처가 쓰는 표시 · manual = 링크로 직접 추가 · source = 등록 계정 자동 수집
// 틱톡은 대시보드의 키워드 검색도 keyword 로 담으므로, 리서처가 메모 맨 앞에 적는 "피드" 또는 "검색"까지 본다.
const PLATFORM = {
  instagram: {
    word: '릴스',
    pool: "d.origin === 'reels_tab' || (d.origin === 'keyword' && /instagram\\.com/.test(d.url || ''))",
    ref: () => 'https://www.instagram.com/reel/<shortcode>/',
    note: '',
    // 주소에 계정 아이디가 들어간 꼴은 대시보드가 레퍼런스 카드로 읽지 않아 그냥 영상 링크로 열린다
    mineSource: (id, story) => `{"where": "내 터진 영상|${story}", "card": "", "url": "https://www.instagram.com/${id}/reel/<shortcode>/", "note": "M-### · 조회수 · 참고한 점"}`,
    mineRule: () => '내 영상(M-###)을 출처로 넣을 때는 card를 비우고 위처럼 계정 아이디가 들어간 내 영상 주소를 쓴다(대시보드 카드 상세가 레퍼런스 전용이라).',
    usual: () => '리서처가 메모(note)에 적어 둔 배율이 있으면 그것을 쓴다. 없으면 대시보드에 있는 같은 계정 레퍼런스들의 조회수 중앙값과 견준다(이 셈에만 `pool` 밖의 카드 숫자를 써도 된다). 같은 계정 영상이 하나뿐이면 "평소 대비 정보 없음"으로 적는다.',
  },
  tiktok: {
    word: '틱톡 영상',
    pool: "d.origin === 'reels_tab' || (d.origin === 'keyword' && /^\\s*(추천\\s*)?(피드|검색)\\s*[/·:|]/.test(d.note || ''))",
    ref: () => 'https://www.tiktok.com/@<계정>/video/<영상 번호>',
    note: '틱톡 대시보드에서는 shortcode 칸에 영상 번호가 들어 있다.',
    // 틱톡 주소는 대시보드가 레퍼런스 카드로 읽어 빈 상세가 뜨므로 url 을 비우고 주소는 note 에 적는다
    mineSource: (id, story) => `{"where": "내 터진 영상|${story}", "card": "", "url": "", "note": "M-### · 조회수 · 참고한 점 · https://www.tiktok.com/@${id}/video/<영상 번호>"}`,
    mineRule: () => '내 영상(M-###)을 출처로 넣을 때는 card와 url을 비우고 주소는 note에 적는다(대시보드 카드 상세가 레퍼런스 전용이라 url을 넣으면 빈 상세가 뜬다).',
    usual: () => '리서처가 메모(note)에 적어 둔 배율이 있으면 그것을 쓴다. 없으면 어사이드 브라우저로 `https://www.tiktok.com/@<source_handle>` 프로필을 새 탭으로 열어 `[data-e2e="video-views"]` 조회수들과 `[data-e2e="followers-count"]`를 읽고, 최근 영상 조회수 중앙값과 견준다. 다 보면 그 탭은 닫는다. 프로필 숫자는 브라우저 탭으로 열어야 나온다. 연달아 열다 403이나 빈 화면이 나오면 잠깐 기다렸다 한 번 더 해 보고, 그래도 안 되면 대시보드에 있는 같은 계정 영상들의 중앙값으로 대신하고, 그것도 없으면 "평소 대비 정보 없음"으로 적는다. 틱톡 사이트는 이 프로필 확인 말고는 열지 않는다.',
  },
};

const blank = (v) => typeof v !== 'string' || !v.trim() || /^\[.*\]$/s.test(v.trim());

// 채널 정체성 글을 보고 쓰는 답에는 마크다운 기호(##, **)가 따라올 수 있다. 지시문에 넣을 때만 걷어 낸다(account.json 은 그대로).
// ` ` 안은 대본 형식을 가리키는 글이라 두고, 해시태그·셈(2**3)도 둔다.
const FROM_BRIEF = ['주요 주제', '호칭·말투 규칙', '화자 목록', '시청자', '확인된 것만 쓰는 사실',
  '기존 영상 틀', '구체적으로 쓸 것', '분야 안전 규칙', '잘된 후킹 방식'];
const unmark = (s) => s
  .replace(/^ {0,3}(?:#{1,6}[ \t]+|#{2,6}(?=[^#\s]))/gm, '')
  .replace(/^( *)\* +/gm, '$1- ')
  .split(/(`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part
    .replace(/(?<!\p{N})(?!(?<=\p{L})\*+\d)(\*{2,3})(?=\S)(.+?)(?<=\S)\1/gu, '$2')
    .replace(/(?<![\p{L}\p{N}_*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/gu, '$1'))).join('');

export function check(answers) {
  const problems = [];
  if (!PLATFORM[answers['플랫폼']]) problems.push('플랫폼: instagram 또는 tiktok 중 하나로 적는다');
  for (const k of ASKED) if (blank(answers[k])) problems.push(`${k}: 비어 있거나 설명글이 그대로다`);
  const url = String(answers['대시보드 주소'] || '');
  // 대시보드가 하위 주소(예: https://예시.com/content)에 있을 수 있다 — 경로까지는 받고, 끝의 / 와 ?·# 만 막는다 (1.3.1)
  if (!blank(url) && !/^https:\/\/[^\s/?#]+(?:\/[^\s/?#]+)*$/.test(url)) problems.push('대시보드 주소: https:// 로 시작하고 끝에 / 가 없어야 한다(하위 주소면 그 경로까지, ?·# 없이)');
  const id = String(answers['계정 아이디'] || '');
  if (!blank(id) && /^@|\s/.test(id)) problems.push('계정 아이디: @ 와 빈칸 없이 적는다');
  if (typeof answers['번역 병기'] !== 'boolean') problems.push('번역 병기: true 또는 false');
  if (blank(answers['대사 언어'])) problems.push('대사 언어: 비어 있다');
  if (answers['번역 병기'] === true && /^한국어$/.test(String(answers['대사 언어']).trim())) problems.push('번역 병기: 대사 언어가 한국어면 false 로 둔다');
  if (answers['매일 기획 방식'] !== undefined && !DAILY_WAYS.includes(answers['매일 기획 방식'])) problems.push('매일 기획 방식: "기획 카드" 또는 "완성 대본"');
  const n = answers['촬영 콘티 개수'];
  if (n !== undefined && !(Number.isInteger(n) && n >= 0 && n <= 5)) problems.push('촬영 콘티 개수: 0(GPT 를 연결해도 안 만듦)부터 5(모두)까지의 숫자');
  return problems;
}

const kitDir = (env) => String(env?.kitDir || KIT).replace(/\\/g, '/');
// 촬영 콘티 — GPT 를 연결한 대시보드에서만 돈다(1.19.0). 칸이 없으면 하루 1개, 0 이면 지시문에 아무것도 넣지 않는다
const storyboards = (answers) => answers['촬영 콘티 개수'] ?? 1;
const storyboardStep = (n, dir) => (n
  ? `- 촬영 콘티: 기획을 다 올리고 확인한 뒤에 한다. \`/api/state\`의 \`health.env.OPENAI_API_KEY\`가 \`true\`일 때만 하고, 아니면 말없이 건너뛴다. 올린 기획 ${n >= 5 ? '모두' : `중 먼저 찍으면 좋을 ${n}개`}에 \`${dir}/prompts/촬영콘티.md\` 를 읽고 그대로 콘티를 붙인다. 못 만든 것은 콘티 없이 두고 까닭을 보고에 한 줄 적는다.`
  : '');

export function values(answers, env = {}) {
  const p = PLATFORM[answers['플랫폼']];
  const lang = String(answers['대사 언어']).trim();
  const both = answers['번역 병기'] === true;
  const out = {};
  // 여러 줄 답(기존 영상 틀)은 줄 앞 들여쓰기를 살린다
  for (const k of [...ASKED, ...CARD_STYLE]) out[k] = k === '기존 영상 틀' ? String(answers[k] ?? '').replace(/^\n+|\s+$/g, '') : String(answers[k] ?? '').trim();
  for (const k of FROM_BRIEF) out[k] = unmark(out[k]);
  out['영상 부르는 말'] = p.word;
  out['레퍼런스 주소 형식'] = p.ref();
  out['플랫폼 참고'] = p.note;
  out['평소 대비 확인법'] = p.usual();
  out['내 영상 출처 예시'] = p.mineSource(out['계정 아이디'], out['주인 이야기 이름']);
  out['내 영상 출처 규칙'] = p.mineRule();
  out['리서처 카드 조건'] = p.pool;
  out['촬영 콘티 순서'] = storyboardStep(storyboards(answers), kitDir(env));
  out['대사 언어 규칙'] = both
    ? `대사와 자막은 실제 영상에서 말할 ${lang}로 쓰고, 대사·자막 줄마다 바로 아랫줄에 \`→ \`로 시작하는 한국어 번역을 붙인다. 문장은 내 영상 대본처럼 짧고 쉬운 구어체로, 번역은 낱말을 옮기지 말고 뜻이 통하게 쓴다.`
    : `대사와 자막은 ${lang}로 쓴다.`;
  out['후킹 언어 규칙'] = both ? `\`line\`은 \`${lang} 대사 / 한국어 번역\` 꼴로 한 줄에 쓴다.` : '';
  return out;
}

export function fill(template, answers, env = {}) {
  const problems = check(answers);
  if (problems.length) throw new Error('답이 덜 찼다\n- ' + problems.join('\n- '));
  const v = values(answers, env);
  let text = v['촬영 콘티 순서'] ? template : template.replace(/^\[촬영 콘티 순서\]\r?\n/m, ''); // 안 쓰면 빈 줄도 남기지 않는다
  for (const [k, val] of Object.entries(v)) text = text.split(`[${k}]`).join(val);
  const left = [...ASKED, ...DERIVED].filter((k) => text.includes(`[${k}]`));
  if (left.length) throw new Error('채우지 못한 자리가 남았다: ' + left.join(', '));
  return text.replace(/[ \t]+$/gm, '');
}

// 기획 초안 카드 — 주제 기획 스킬이 "기획해 줘"에서 읽는다 (1.24.0)
export function fillDraft(template, answers, env = {}) {
  const problems = check(answers);
  if (problems.length) throw new Error('답이 덜 찼다\n- ' + problems.join('\n- '));
  let text = template;
  for (const [k, val] of Object.entries({ ...values(answers, env), '키트 폴더': kitDir(env) })) text = text.split(`[${k}]`).join(val);
  const left = [...ASKED, ...DERIVED, '키트 폴더'].filter((k) => text.includes(`[${k}]`));
  if (left.length) throw new Error('채우지 못한 자리가 남았다: ' + left.join(', '));
  return text.replace(/[ \t]+$/gm, '');
}

// 매일 루틴의 지시문 — read 는 prompts/ 의 파일을 읽어 주는 함수
export function fillDaily(read, answers, env = {}) {
  if (answers['매일 기획 방식'] === '완성 대본') return fill(read('매일할일.md'), answers, env);
  const t = read('매일기획.md');
  return fillDraft(storyboards(answers) ? t : t.replace(/^\[촬영 콘티 순서\]\r?\n/m, ''), answers, env);
}

// 주제 기획 스킬 — 지시문 앞에 Aside 스킬 머리말을 붙여 SKILL.md 로 만든다
const yamlStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s*\n\s*/g, ' ') + '"';
export function fillTopic(template, answers, env = {}) {
  const problems = check(answers);
  if (problems.length) throw new Error('답이 덜 찼다\n- ' + problems.join('\n- '));
  const v = values(answers, env);
  let text = template.split('[키트 폴더]').join(kitDir(env));
  for (const [k, val] of Object.entries(v)) text = text.split(`[${k}]`).join(val);
  const left = [...ASKED, ...DERIVED].filter((k) => text.includes(`[${k}]`));
  if (left.length) throw new Error('채우지 못한 자리가 남았다: ' + left.join(', '));
  const desc = `@${v['계정 아이디']}(${v['계정 이름']}) 주제 지정 ${v['영상 부르는 말']} 기획과 대본. "기획해 줘", "기획 뽑아 줘"라고 하면 스크립트까지 쓴 기획 카드 3개 이상을 보여 준다. 사용자가 영상 주제나 참고 영상 링크, 조건(시청자, 길이, 포맷, 꼭 넣을 것 등)을 주고 대본을 써 달라고 할 때, 또는 "대본 쓰자"라고만 할 때도 쓴다. 대본을 쓸 때 주제가 없으면 주제만 묻는다. 사용자의 의도와 주제에 맞는 완성 대본 3~5개(개수를 말하면 그 수)를 터진 영상을 참고해 바로 보여 준다. 걸리는 시간과 진행 상황을 중간중간 알린다. 고칠 곳을 고치고, 올려 달라고 한 것만 콘텐츠 대시보드 대본기획 탭의 검토할 초안 맨 앞에 올린다.`;
  const head = `---\nname: ${yamlStr(TOPIC_SKILL_NAME)}\ndescription: ${yamlStr(desc)}\n---\n\n`;
  // 지시문은 늘리지 않고 끝에 한 줄만 붙인다
  const story = storyboards(answers) ? `\n## 스토리보드\n사용자가 스토리보드(콘티)도 붙여 달라고 하면, 올린 뒤에 \`${kitDir(env)}/prompts/촬영콘티.md\`를 읽고 그대로 한다.\n` : '';
  return head + text.replace(/[ \t]+$/gm, '').trimEnd() + '\n' + story;
}

// 루틴에 등록하는 짧은 글 — 채운 파일을 읽고 그대로 하게 한다
export function pointer(env = {}, card = false) {
  const dir = kitDir(env);
  const one = (name, file, head, stop) => `# ${name}\n\n\`\`\`text\n${dir}/routine/${file} 를 처음부터 끝까지 읽고, [${head}] 아래를 그대로 한다. 맨 위 [설정]은 등록할 때만 쓰는 것이니 건너뛴다. 그 파일의 규칙이 이 글보다 우선한다.\n파일을 못 찾거나 끝까지 읽지 못하면 대시보드에 아무것도 쓰지 말고 "${stop}"라고 보고하고 멈춘다.\n\`\`\`\n`;
  return one('매일 루틴', '매일할일_채움.md', '매일 할 일', '대본 루틴 파일을 찾지 못했어요')
    + (card ? '\n' + one('카드 대본 루틴', '카드대본_채움.md', '카드 대본', '카드 대본 루틴 파일을 찾지 못했어요') : '');
}

// 카드 대본 루틴을 쓰는가 — 단계 이름을 적었을 때만
export const wantsCard = (answers) => !blank(answers['카드 대본 단계 이름']);

export function checkCard(answers) {
  const problems = check(answers);
  for (const k of CARD_ASKED) if (blank(answers[k])) problems.push(`${k}: 비어 있거나 설명글이 그대로다`);
  const name = String(answers['카드 대본 단계 이름'] || '').trim();
  if (!blank(name) && name.length > 12) problems.push('카드 대본 단계 이름: 보드의 단계 이름 그대로 적는다(12자까지)');
  return problems;
}

// env.kitDir · env.python 은 이 PC 의 값이다(채우는 순간에 정한다)
export function fillCard(template, answers, env = {}) {
  const problems = checkCard(answers);
  if (problems.length) throw new Error('답이 덜 찼다\n- ' + problems.join('\n- '));
  const v = values(answers);
  for (const k of CARD_ASKED) if (!CARD_STYLE.includes(k)) v[k] = String(answers[k]).trim(); // 틀·후킹 답은 values() 가 이미 다듬었다
  v['카드 후킹 언어 규칙'] = answers['번역 병기'] === true ? `후킹은 \`${String(answers['대사 언어']).trim()} 대사 / 한국어 번역\` 꼴로 한 줄에 쓴다.` : '';
  v['키트 폴더'] = kitDir(env);
  v['파이썬 명령'] = blank(answers['파이썬 명령']) ? (env.python || (process.platform === 'win32' ? 'python' : 'python3')) : String(answers['파이썬 명령']).trim();
  let text = template;
  for (const [k, val] of Object.entries(v)) text = text.split(`[${k}]`).join(val);
  const left = [...CARD_SHARED, ...CARD_ASKED, ...CARD_DERIVED].filter((k) => text.includes(`[${k}]`));
  if (left.length) throw new Error('채우지 못한 자리가 남았다: ' + left.join(', '));
  return text.replace(/[ \t]+$/gm, '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(KIT, 'config', 'account.json');
  if (!fs.existsSync(file)) { console.error('config/account.json 이 없다. config/account.example.json 을 복사해 채운다'); process.exit(1); }
  let answers;
  try { answers = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('config/account.json 을 읽지 못했다: ' + e.message); process.exit(1); }
  try {
    const text = fillDaily((f) => fs.readFileSync(path.join(KIT, 'prompts', f), 'utf8'), answers);
    const card = wantsCard(answers) ? fillCard(fs.readFileSync(path.join(KIT, 'prompts', '카드대본.md'), 'utf8'), answers) : null;
    const draft = fillDraft(fs.readFileSync(path.join(KIT, 'prompts', '기획초안.md'), 'utf8'), answers);
    const topic = fillTopic(fs.readFileSync(path.join(KIT, 'prompts', '주제기획.md'), 'utf8'), answers);
    if (process.argv.includes('--check')) { console.log('답이 다 찼다' + (card ? ' (카드 대본 루틴 포함)' : '')); process.exit(0); }
    const dir = path.join(KIT, 'routine'); fs.mkdirSync(dir, { recursive: true });
    const version = fs.readFileSync(path.join(KIT, 'VERSION'), 'utf8').trim();
    fs.writeFileSync(path.join(dir, '매일할일_채움.md'), text);
    fs.writeFileSync(path.join(dir, '바탕_판.txt'), version + '\n');
    fs.writeFileSync(path.join(dir, '루틴_지시문.md'), pointer({}, !!card));
    console.log(`채움: routine/매일할일_채움.md (바탕 판 ${version})`);
    if (card) { fs.writeFileSync(path.join(dir, '카드대본_채움.md'), card); console.log('채움: routine/카드대본_채움.md'); }
    fs.writeFileSync(path.join(dir, '기획초안_채움.md'), draft); console.log('채움: routine/기획초안_채움.md (기획 카드)');
    fs.mkdirSync(path.join(dir, '주제기획'), { recursive: true });
    fs.writeFileSync(path.join(dir, '주제기획', 'SKILL.md'), topic);
    console.log('채움: routine/주제기획/SKILL.md (주제 기획 스킬)');
  } catch (e) { console.error(e.message); process.exit(1); }
}
