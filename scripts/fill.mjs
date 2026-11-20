#!/usr/bin/env node
// 지시문 채우기 — config/account.json 의 답으로 prompts/매일할일.md 의 [ ] 자리를 채워
// routine/매일할일_채움.md 를 만든다. Node 표준 기능만 쓴다.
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
  '주인 이야기 이름', '호칭·말투 규칙', '화자 목록', '시청자', '분량 기준', '반복 금지 마무리 예시', '확인된 것만 쓰는 사실'];
// 답에서 만들어 내는 칸
export const DERIVED = ['영상 부르는 말', '레퍼런스 주소 형식', '내 영상 주소 형식', '플랫폼 참고', '대사 언어 규칙', '후킹 언어 규칙'];

const PLATFORM = {
  instagram: {
    word: '릴스',
    ref: () => 'https://www.instagram.com/reel/<shortcode>/',
    mine: (id) => `https://www.instagram.com/${id}/reel/<shortcode>/`,
    note: '',
  },
  tiktok: {
    word: '틱톡 영상',
    ref: () => 'https://www.tiktok.com/@<계정>/video/<영상 번호>',
    mine: (id) => `https://www.tiktok.com/@${id}/video/<영상 번호>`,
    note: '틱톡 대시보드에서는 shortcode 칸에 영상 번호가 들어 있다.',
  },
};

const blank = (v) => typeof v !== 'string' || !v.trim() || /^\[.*\]$/s.test(v.trim());

export function check(answers) {
  const problems = [];
  if (!PLATFORM[answers['플랫폼']]) problems.push('플랫폼: instagram 또는 tiktok 중 하나로 적는다');
  for (const k of ASKED) if (blank(answers[k])) problems.push(`${k}: 비어 있거나 설명글이 그대로다`);
  const url = String(answers['대시보드 주소'] || '');
  if (!blank(url) && !/^https:\/\/[^\s/]+$/.test(url)) problems.push('대시보드 주소: https:// 로 시작하고 끝에 / 나 경로가 없어야 한다');
  const id = String(answers['계정 아이디'] || '');
  if (!blank(id) && /^@|\s/.test(id)) problems.push('계정 아이디: @ 와 빈칸 없이 적는다');
  if (typeof answers['번역 병기'] !== 'boolean') problems.push('번역 병기: true 또는 false');
  if (blank(answers['대사 언어'])) problems.push('대사 언어: 비어 있다');
  if (answers['번역 병기'] === true && /^한국어$/.test(String(answers['대사 언어']).trim())) problems.push('번역 병기: 대사 언어가 한국어면 false 로 둔다');
  return problems;
}

export function values(answers) {
  const p = PLATFORM[answers['플랫폼']];
  const lang = String(answers['대사 언어']).trim();
  const both = answers['번역 병기'] === true;
  const out = {};
  for (const k of ASKED) out[k] = String(answers[k]).trim();
  out['영상 부르는 말'] = p.word;
  out['레퍼런스 주소 형식'] = p.ref();
  out['내 영상 주소 형식'] = p.mine(out['계정 아이디']);
  out['플랫폼 참고'] = p.note;
  out['대사 언어 규칙'] = both
    ? `대사와 자막은 ${lang}로 쓰고, 대사·자막 줄마다 바로 아랫줄에 \`→ \`로 시작하는 한국어 번역을 붙인다. 번역은 낱말을 옮기지 말고 뜻이 통하게 쓴다.`
    : `대사와 자막은 ${lang}로 쓴다.`;
  out['후킹 언어 규칙'] = both ? `\`line\`은 \`${lang} 대사 / 한국어 번역\` 꼴로 한 줄에 쓴다.` : '';
  return out;
}

export function fill(template, answers) {
  const problems = check(answers);
  if (problems.length) throw new Error('답이 덜 찼다\n- ' + problems.join('\n- '));
  const v = values(answers);
  let text = template;
  for (const [k, val] of Object.entries(v)) text = text.split(`[${k}]`).join(val);
  const left = [...ASKED, ...DERIVED].filter((k) => text.includes(`[${k}]`));
  if (left.length) throw new Error('채우지 못한 자리가 남았다: ' + left.join(', '));
  return text.replace(/[ \t]+$/gm, '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(KIT, 'config', 'account.json');
  if (!fs.existsSync(file)) { console.error('config/account.json 이 없다. config/account.example.json 을 복사해 채운다'); process.exit(1); }
  let answers;
  try { answers = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('config/account.json 을 읽지 못했다: ' + e.message); process.exit(1); }
  try {
    const text = fill(fs.readFileSync(path.join(KIT, 'prompts', '매일할일.md'), 'utf8'), answers);
    if (process.argv.includes('--check')) { console.log('답이 다 찼다'); process.exit(0); }
    const dir = path.join(KIT, 'routine'); fs.mkdirSync(dir, { recursive: true });
    const version = fs.readFileSync(path.join(KIT, 'VERSION'), 'utf8').trim();
    fs.writeFileSync(path.join(dir, '매일할일_채움.md'), text);
    fs.writeFileSync(path.join(dir, '바탕_판.txt'), version + '\n');
    console.log(`채움: routine/매일할일_채움.md (바탕 판 ${version})`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
