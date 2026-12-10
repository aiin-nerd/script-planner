// 카드 대본 도우미를 가짜 대시보드에 붙여 처음부터 끝까지 돌려 본다 (파이썬이 있는 PC 에서만).
// 가짜 대시보드는 이 PC 안에서만 뜨고, 실제 대시보드와 같은 꼴로 로그인·읽기·카드 저장·단계 목록에 답한다.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY = ['python3', 'python'].find((c) => spawnSync(c, ['--version']).status === 0);
const USER_DOC = '<h2>브리프</h2><p>이 주제로 써 줘 <a href="https://example.com/a">참고</a></p>';

function fakeDashboard() {
  const db = {
    stages: [{ key: 'plan', label: '기획' }, { key: 'c_write1', label: '대본 써 주세요' }, { key: 'done', label: '완료' }],
    plans: [
      { id: 'm-1', status: 'adopted', stage: 'c_write1', title: '제목 없음', memo: '', bodyMd: '', hooks: [], sources: [], materials: [], my: { title: '블로그 자동화', topic: '', doc: USER_DOC } },
      { id: 'm-2', status: 'adopted', stage: 'plan', title: '다른 칸 카드', bodyMd: '', hooks: [], sources: [], materials: [], my: { title: '', topic: '', doc: '<p>건드리면 안 됨</p>' } },
    ],
    posts: 0, loggedIn: false, sawKey: null, brief: '동네 빵집',
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
      const p = body ? JSON.parse(body) : {};
      if (req.url === '/api/login') { db.sawKey = p.key; db.loggedIn = p.key === 'test-key'; return db.loggedIn ? send(200, { ok: true }, { 'Set-Cookie': 'sid=1; Path=/' }) : send(401, { error: 'no' }); }
      if (!/sid=1/.test(req.headers.cookie || '')) return send(401, { error: '로그인 필요' });
      if (req.method === 'GET' && req.url === '/api/state') return send(200, { scriptPlans: db.plans, config: { accounts: [{ ownerStory: '## 한 줄 소개\n빵 굽는 사람', brief: db.brief, pillars: [] }] }, analytics: { my: { posts: [{ shortcode: 'AAA', views: 10, timestamp: '2026-01-01', transcript: '안녕하세요 단골님' }] } }, cardNumbers: { AAA: 'M-001' } });
      if (req.method === 'POST' && req.url === '/api/state') {
        if (p.type === 'scriptPlanStages' && !p.action) return send(200, { ok: true, stages: db.stages });
        if (p.type === 'scriptPlan') {
          db.posts++;
          const card = db.plans.find((x) => x.id === p.id);
          if (!card) return send(400, { error: '없음' });
          if (db.failPost) return send(500, { error: 'boom' });
          if (db.dropPost) return send(200, { ok: true }); // 받았다고 하고 저장하지 않는다
          if (db.failTitle && p.my && p.my.title !== card.my.title) return send(500, { error: 'boom' });
          if (p.my) card.my = { ...card.my, ...p.my };
          card.editedAt = new Date().toISOString();
          return send(200, { ok: true });
        }
        return send(400, { error: '알 수 없는 type' });
      }
      send(404, { error: 'x' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ db, server, url: `http://127.0.0.1:${server.address().port}` })));
}

test('가짜 대시보드에서 새 카드에 초안을 붙이고, 원문을 지키고, 다시 돌리면 건너뛴다', { skip: !PY && '파이썬이 없다' }, async () => {
  const { db, server, url } = await fakeDashboard();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'card-script-'));
  const envFile = path.join(tmp, 'conf', 'dashboard.env');
  fs.mkdirSync(path.dirname(envFile));
  fs.writeFileSync(envFile, `DASH_URL=${url}\nDASH_KEY=test-key\n`);
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', SCRIPT_PLANNER_ENV: envFile, SCRIPT_PLANNER_HOME: path.join(tmp, 'home') };
  const run = (...args) => new Promise((resolve) => {
    const c = spawn(PY, [path.join(KIT, 'scripts', 'card_script.py'), ...args], { env });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => { let json = null; try { json = JSON.parse(out); } catch { /* 아래에서 원문으로 본다 */ } resolve({ code, json, out }); });
  });
  try {
    // 단계를 정하기 전에는 멈춘다
    assert.equal((await run('list')).code, 2);
    assert.equal((await run('setup', '없는 단계')).json.ok, false);
    assert.deepEqual((await run('setup', '대본 써 주세요')).json, { ok: true, stageKey: 'c_write1', stageLabel: '대본 써 주세요' });
    assert.equal((await run('check')).json.ok, true);

    // 대상은 그 칸의 카드 하나뿐
    let list = (await run('list')).json;
    assert.equal(list.targetCount, 1);
    assert.equal(list.targets[0].id, 'm-1');
    assert.equal(list.targets[0].status, 'new');
    const fp = list.targets[0].fp;

    const dump = (await run('dump', 'm-1')).json;
    assert.deepEqual(dump.links, ['https://example.com/a']);
    const ctx = (await run('context')).json;
    assert.equal(ctx.ok, true);
    assert.equal(ctx.myPosts, 1);
    const ctxText = fs.readFileSync(ctx.contextJson, 'utf8');
    assert.ok(ctxText.includes('빵 굽는 사람') && !ctxText.includes('test-key'), '참고 파일에 키가 들어가면 안 된다');

    const draft = path.join(dump.workDir, 'draft.json');
    fs.writeFileSync(draft, JSON.stringify({ hooks: ['하나', '둘', '셋'], script: '**[훅]**\n(화면)\n나: 첫 대사 <b>', intent: '의도', sources: [{ name: '카드 원문', status: '읽음' }], needsCheck: [] }));

    // 잠금 없이는 쓰지 않는다
    assert.equal((await run('write', 'm-1', fp, draft, 'r1')).code, 5);
    assert.equal(db.posts, 0);
    assert.equal((await run('lock', 'r1')).json.ok, true);
    assert.equal((await run('lock', 'r2')).code, 5, '다른 회차는 잠금을 못 얻는다');

    const w = await run('write', 'm-1', fp, draft, 'r1');
    assert.equal(w.code, 0, w.out);
    assert.equal(w.json.v, 1);
    assert.equal(db.posts, 2, '저장 요청은 대본 1번 + 제목 표시 1번');
    const card = db.plans[0];
    assert.ok(card.my.doc.startsWith(USER_DOC), '사용자 원문이 한 글자도 바뀌지 않는다');
    assert.ok(card.my.doc.includes('▼ AI 작성 초안 v1') && card.my.doc.includes('▲ AI 작성 초안 v1 끝'));
    assert.ok(card.my.doc.includes('&lt;b&gt;'), '초안 안의 태그는 글자로 바뀐다');
    assert.equal(card.my.title, '[초안 완료] 블로그 자동화');
    assert.equal(db.plans[1].my.doc, '<p>건드리면 안 됨</p>', '다른 칸의 카드는 그대로다');

    // 같은 입력이면 다시 쓰지 않는다
    list = (await run('list')).json;
    assert.equal(list.targets[0].status, 'done');
    assert.equal(list.targets[0].fp, fp, '자기가 쓴 것 때문에 지문이 바뀌지 않는다');
    assert.equal((await run('write', 'm-1', fp, draft, 'r1')).code, 3);
    assert.equal(db.posts, 2);

    // 사용자가 내용을 더하면 새 판으로 덧붙이고 지난 것은 남긴다
    card.my.doc += '<p>더 짧게 다시</p>';
    list = (await run('list')).json;
    assert.equal(list.targets[0].status, 'changed');
    const before = card.my.doc;
    const w2 = await run('write', 'm-1', list.targets[0].fp, draft, 'r1');
    assert.equal(w2.code, 0, w2.out);
    assert.equal(w2.json.v, 2);
    assert.ok(card.my.doc.startsWith(before) && card.my.doc.includes('▼ AI 작성 초안 v2'));
    assert.equal(card.my.title, '[초안 완료] 블로그 자동화', '완료 표시는 한 번만 붙는다');

    // 쓰려는 사이에 카드가 다른 칸으로 가면 쓰지 않는다
    card.my.doc += '<p>또 바꿈</p>';
    const fp3 = (await run('list')).json.targets[0].fp;
    card.stage = 'done';
    const posts = db.posts;
    assert.equal((await run('write', 'm-1', fp3, draft, 'r1')).code, 3);
    assert.equal(db.posts, posts);
    assert.equal((await run('list')).json.targetCount, 0);

    // 단계 이름이 바뀌면 그 회차는 멈춘다
    db.stages[1].label = '이름 바뀜';
    assert.equal((await run('list')).code, 2);

    assert.equal((await run('unlock', 'r1')).json.ok, true);
    assert.equal(db.sawKey, 'test-key');
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 같은 카드가 같은 까닭으로 계속 막힐 때 (1.3.2) ──
const DRAFT = { hooks: ['하나', '둘', '셋'], script: '나: 첫 대사', intent: '의도', sources: [{ name: '카드 원문', status: '읽음' }], needsCheck: [] };
async function bench(fn) {
  const { db, server, url } = await fakeDashboard();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'card-script-'));
  const envFile = path.join(tmp, 'dashboard.env');
  fs.writeFileSync(envFile, `DASH_URL=${url}\nDASH_KEY=test-key\n`);
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', SCRIPT_PLANNER_ENV: envFile, SCRIPT_PLANNER_HOME: path.join(tmp, 'home') };
  const run = (...args) => new Promise((resolve) => {
    const c = spawn(PY, [path.join(KIT, 'scripts', 'card_script.py'), ...args], { env });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => { let json = null; try { json = JSON.parse(out); } catch { /* 원문으로 본다 */ } resolve({ code, json, out }); });
  });
  const file = (name, obj) => { const f = path.join(tmp, name); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
  // 한 회차: 잠그고 목록을 보고, 할 일을 하고, 기록을 남기고 푼다
  const round = async (name, work = async () => {}) => {
    assert.equal((await run('lock', name)).code, 0);
    const list = (await run('list')).json;
    const did = await work(list.targets[0]);
    assert.equal((await run('runlog', file('run.json', { run: name }))).code, 0);
    await run('unlock', name);
    return { list, card: list.targets[0], did };
  };
  try { await run('setup', '대본 써 주세요'); await fn({ db, run, file, round }); } finally { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
}
const skip = !PY && '파이썬이 없다';

test('저장이 같은 까닭으로 두 번 실패한 카드는 세 번째부터 빼고, 한 번 알린 뒤에는 조용하다', { skip }, () => bench(async ({ db, run, file, round }) => {
  const draft = file('draft.json', DRAFT);
  db.failPost = true;
  const write = (name) => (c) => run('write', c.id, c.fp, draft, name);
  const a = await round('r1', write('r1'));
  assert.equal(a.card.status, 'new');
  assert.equal(a.did.code, 6);
  assert.deepEqual([a.did.json.failCount, a.did.json.stopped], [1, false]);
  const b = await round('r2', write('r2'));
  assert.equal(b.card.status, 'new', '한 번 실패한 카드는 썼다고 치지 않고 다시 해 본다');
  assert.deepEqual([b.did.json.failCount, b.did.json.stopped], [2, true]);
  const c = await round('r3', write('r3'));
  assert.equal(c.card.status, 'skip_repeat');
  assert.equal(c.list.todoCount, 0, '할 일로 다시 세지 않는다');
  assert.equal(c.card.quiet, true, '두 번째 회차에 이미 알렸다');
  assert.ok(c.card.reason);
  assert.equal(c.did.code, 3, '도우미도 쓰지 않는다');
  // 카드가 바뀌면 다시 본다. 이번에는 성공하고 실패 기록이 지워진다
  db.failPost = false;
  db.plans[0].my.doc += '<p>한 줄 더</p>';
  const d = await round('r4', write('r4'));
  assert.equal(d.card.status, 'new');
  assert.equal(d.did.code, 0, d.did.out);
  assert.equal(d.did.json.v, 1, '저장되지 않은 초안은 판 번호를 쓰지 않는다');
  assert.equal((await round('r5')).card.status, 'done');
}));

test('한 회차 안에서 여러 번 실패해도 한 번으로 세고, 까닭이 달라지면 처음부터 센다', { skip }, () => bench(async ({ db, run, file, round }) => {
  const bad = file('bad.json', { ...DRAFT, hooks: ['하나'] });
  const good = file('draft.json', DRAFT);
  const a = await round('r1', async (c) => { await run('write', c.id, c.fp, bad, 'r1'); return run('write', c.id, c.fp, bad, 'r1'); });
  assert.deepEqual([a.did.code, a.did.json.failCount], [4, 1]);
  db.failPost = true;
  const b = await round('r2', async (c) => { await run('write', c.id, c.fp, bad, 'r2'); return run('write', c.id, c.fp, good, 'r2'); });
  assert.deepEqual([b.did.code, b.did.json.failCount], [6, 1]);
  // 초안을 고쳐 다시 하느라 중간에 다른 실패가 끼어도, 회차의 마지막 까닭이 같으면 이어서 센다
  const c = await round('r3', async (t) => { await run('write', t.id, t.fp, bad, 'r3'); return run('write', t.id, t.fp, good, 'r3'); });
  assert.deepEqual([c.did.json.failCount, c.did.json.stopped], [2, true]);
}));

test('두 번째 회차에서 초안 형식이 또 틀려도, 그 회차 안에서 고쳐 다시 쓸 수 있다', { skip }, () => bench(async ({ run, file, round }) => {
  const bad = file('bad.json', { ...DRAFT, hooks: ['하나'] });
  await round('r1', (c) => run('write', c.id, c.fp, bad, 'r1'));
  const b = await round('r2', async (c) => { assert.equal((await run('write', c.id, c.fp, bad, 'r2')).json.stopped, true); return run('write', c.id, c.fp, file('draft.json', DRAFT), 'r2'); });
  assert.equal(b.did.code, 0, b.did.out);
  assert.equal((await round('r3')).card.status, 'done');
}));

test('자료를 못 열어 미룬 카드도 두 번이면 쉬고, 카드가 바뀌면 다시 본다', { skip }, () => bench(async ({ db, run, round }) => {
  const hold = (name, why) => (c) => run('hold', c.id, c.fp, name, why);
  assert.equal((await run('hold', 'm-1', 'x', 'r0', '이유')).code, 5, '잠금 없이는 기록하지 않는다');
  const a = await round('r1', hold('r1', '참고 문서가 비공개예요'));
  assert.deepEqual([a.did.code, a.did.json.failCount, a.did.json.stopped], [0, 1, false]);
  const b = await round('r2', hold('r2', '참고 문서를 열 권한이 없어요'));
  assert.deepEqual([b.did.json.failCount, b.did.json.stopped], [2, true], '말이 조금 달라도 같은 까닭이다');
  const c = await round('r3');
  assert.deepEqual([c.card.status, c.card.quiet, c.card.reason], ['skip_repeat', true, '참고 문서를 열 권한이 없어요']);
  db.plans[0].my.doc += '<p>문서를 공개로 바꿨어요</p>';
  assert.equal((await round('r4')).card.status, 'new');
  assert.equal(db.posts, 0, '미룸 기록은 이 PC 에만 남고 대시보드에는 쓰지 않는다');
}));

test('처음부터 쓸 수 없는 카드는 한 번만 알리고, 기록을 남기지 못한 회차는 알린 것으로 치지 않는다', { skip }, () => bench(async ({ db, run, round }) => {
  db.plans[0].my.doc = ''; db.plans[0].bodyMd = '자동 기획 대본';
  await run('lock', 'r0');
  assert.equal((await run('list')).json.targets[0].quiet, false);
  await run('unlock', 'r0'); // 기록 없이 끊긴 회차
  const a = await round('r1');
  assert.deepEqual([a.card.status, a.card.quiet, a.list.todoCount], ['hold_bodymd_only', false, 0]);
  assert.equal((await round('r2')).card.quiet, true);
  db.plans[0].bodyMd = '고친 자동 기획 대본';
  assert.equal((await round('r3')).card.quiet, false, '카드가 바뀌면 다시 알린다');
}));

test('저장 확인에 실패한 카드는 썼다고 하지 않고, 겹쳐 쓰지 않도록 바로 쉰다', { skip }, () => bench(async ({ db, run, file, round }) => {
  const draft = file('draft.json', DRAFT);
  db.dropPost = true;
  const a = await round('r1', (c) => run('write', c.id, c.fp, draft, 'r1'));
  assert.deepEqual([a.did.code, a.did.json.stopped], [6, true]);
  const b = await round('r2');
  assert.deepEqual([b.card.status, b.card.quiet], ['skip_repeat', true]);
}));

test('제목 표시만 두 번 실패한 카드도 세 번째부터 쉰다', { skip }, () => bench(async ({ db, run, file, round }) => {
  const draft = file('draft.json', DRAFT);
  db.failTitle = true;
  const a = await round('r1', (c) => run('write', c.id, c.fp, draft, 'r1'));
  assert.deepEqual([a.did.code, a.did.json.failCount], [7, 1]);
  const b = await round('r2', (c) => run('prefix', c.id, c.fp, 'r2'));
  assert.deepEqual([b.card.status, b.list.todoCount, b.did.json.stopped], ['need_prefix', 1, true]);
  assert.equal((await round('r3')).card.status, 'skip_repeat');
}));

test('지시문: 같은 까닭으로 쉬는 카드는 오류로 다시 보고하지 않고, 다시 보게 하는 법을 알려 준다', () => {
  const t = fs.readFileSync(path.join(KIT, 'prompts', '카드대본.md'), 'utf8');
  for (const s of ['`skip_repeat`', '`hold <카드ID> <fp> <회차>', '`quiet: true`', '카드에 한 줄 더하면 다시 볼게요']) assert.ok(t.includes(s), s);
});

// ── 보고 문장은 쉬운 말로 (1.3.2) ──
// 사람에게 보이는 칸(report·error·reason)에는 카드·칸의 내부 번호나 오류 코드가 없다. 기술 내용은 detail 에만 있다.
const INTERNAL = /m-\d|c_write1|\b[0-9a-f]{16}\b|HTTP|\bfp\b|\bkey\b|stage|\/api\/|boom|hold_|need_|skip_|done/;
const plain = (j) => {
  const lines = [j.report, j.error, j.reason, j.prefix?.error, ...(j.targets || []).map((t) => t.reason)].filter(Boolean);
  for (const l of lines) { assert.equal(typeof l, 'string'); assert.doesNotMatch(l, INTERNAL); assert.match(l, /요\./); }
  return lines;
};

test('목록의 보고 문장은 카드 수만 쉬운 말로 알린다', { skip }, () => bench(async ({ db, run, file }) => {
  const report = async () => { const j = (await run('list')).json; plain(j); return j.report; };
  assert.equal(await report(), '대본이 필요한 카드 1개를 찾았어요. 2개 중 1개예요.');
  for (let i = 3; i <= 175; i++) db.plans.push({ ...db.plans[1], id: 'm-' + i });
  assert.equal(await report(), '대본이 필요한 카드 1개를 찾았어요. 175개 중 1개예요.');
  db.failTitle = true;
  await run('lock', 'r1');
  const c = (await run('list')).json.targets[0];
  await run('write', c.id, c.fp, file('draft.json', DRAFT), 'r1');
  assert.equal(await report(), '대본이 필요한 카드가 없어요. 175개를 확인했어요. 제목 표시만 남은 카드가 1개 있어요.');
  db.failTitle = false;
  await run('prefix', c.id, c.fp, 'r1');
  assert.equal(await report(), '대본이 필요한 카드가 없어요. 175개를 확인했어요.');
}));

test('멈추거나 실패한 까닭도 쉬운 말이고, 내부 번호와 오류 코드는 detail 에만 있다', { skip }, () => bench(async ({ db, run, file }) => {
  const draft = file('draft.json', DRAFT);
  const failed = async (code, ...args) => { const r = await run(...args); assert.equal(r.code, code, r.out); assert.ok(plain(r.json).length, r.out); return r.json; };
  const fp = (await run('list')).json.targets[0].fp;
  await failed(5, 'write', 'm-1', fp, draft, 'r1');
  await run('lock', 'r1');
  await failed(5, 'lock', 'r2');
  await failed(5, 'unlock', 'r2');
  await failed(5, 'write', 'm-1', fp, draft, 'r2');
  await failed(3, 'dump', 'm-999');
  await failed(3, 'write', 'm-999', fp, draft, 'r1');
  await failed(3, 'write', 'm-1', '0123456789abcdef', draft, 'r1');
  await failed(4, 'write', 'm-1', fp, file('bad.json', { ...DRAFT, hooks: [] }), 'r1');
  db.failPost = true;
  assert.match((await failed(6, 'write', 'm-1', fp, draft, 'r1')).detail, /HTTP 500/);
  db.failPost = false; db.failTitle = true;
  await failed(7, 'write', 'm-1', fp, draft, 'r1');
  await failed(7, 'prefix', 'm-1', fp, 'r1');
  db.failTitle = false;
  await run('prefix', 'm-1', fp, 'r1');
  await failed(3, 'write', 'm-1', fp, draft, 'r1');
  db.plans[0].stage = 'plan';
  await failed(3, 'write', 'm-1', fp, draft, 'r1');
  db.stages[1].label = '이름 바뀜';
  assert.match((await failed(2, 'list')).error, /'대본 써 주세요'.*'이름 바뀜'/);
  await failed(2, 'check');
  db.stages.splice(1, 1);
  await failed(2, 'list');
}));

test('지시문의 보고 규칙: 내부 번호를 적지 않고 실패한 까닭을 쉬운 말로 적는다', () => {
  for (const name of ['카드대본.md', '매일할일.md']) {
    const t = fs.readFileSync(path.join(KIT, 'prompts', name), 'utf8');
    const report = t.slice(t.lastIndexOf('\n## '));
    assert.match(report, /보고/);
    assert.ok(report.includes('보고에 적지 않는다'), name);
    assert.ok(report.includes('까닭을 쉬운 말로'), name);
    assert.ok(!report.includes('[카드ID'), name);
  }
});

// ── 채널 정체성은 기호 없는 보통 글로 읽는다 (1.3.2) ──
const RAW = '## 1. 어떤 채널인가\n**빵을 쉽게** 알려 주는 채널이에요.\n\n\n---\n### **강점**\n* 시연 중심\n- 무료 자료 `레시피`\n> 인용한 말\n##붙은 제목 ##';
const CLEAN = '1. 어떤 채널인가\n빵을 쉽게 알려 주는 채널이에요.\n\n강점\n- 시연 중심\n- 무료 자료 레시피\n인용한 말\n붙은 제목';
const NOT_MARKDOWN = '#빵 #동네빵집 해시태그\n3 * 4 * 5 = 60\n@__my_id__ 계정\nsnake_case_name\n1. 첫째\n가로*세로*높이\n저장**2 + 공유**2\n2**3 + 4**2\nhttps://example.com/__a__/b';

test('참고 파일의 채널 정체성은 마크다운 기호를 걷어 내고, 주인 이야기의 제목과 대시보드 원문은 그대로 둔다', { skip }, () => bench(async ({ db, run }) => {
  const read = async (brief) => { db.brief = brief; const r = await run('context'); assert.equal(r.code, 0, r.out); return JSON.parse(fs.readFileSync(r.json.contextJson, 'utf8')); };
  const ctx = await read(RAW);
  assert.equal(ctx.brief, CLEAN);
  assert.equal(ctx.ownerStory, '## 한 줄 소개\n빵 굽는 사람', '주인 이야기는 제목(##)으로 절을 찾는다');
  assert.equal((await read(NOT_MARKDOWN)).brief, NOT_MARKDOWN);
  assert.equal((await read(CLEAN)).brief, CLEAN);
  assert.equal((await read(null)).brief, '');
  assert.equal(db.posts, 0);
}));

// ── 출처 메모는 줄이지 않고 전부 (1.3.2) ──
test('긴 출처 메모와 여러 줄 메모가 카드에 끝까지 들어간다', { skip }, () => bench(async ({ db, run, file }) => {
  const long = '첫 3초에 결과 화면을 먼저 보여 주고 과정을 거꾸로 풀어 가는 구성이 좋았어요. '.repeat(12) + '마지막 문장까지 보여야 해요.';
  const draft = file('draft.json', { ...DRAFT, sources: [{ name: '참고 영상', url: 'https://example.com/a', status: '읽음', note: long + '\n댓글에는 비용 질문이 많았어요 <b>.\n' }] });
  await run('lock', 'r1');
  const c = (await run('list')).json.targets[0];
  const w = await run('write', c.id, c.fp, draft, 'r1');
  assert.equal(w.code, 0, w.out);
  assert.ok(db.plans[0].my.doc.includes(`<li>참고 영상 — 읽음 · https://example.com/a · ${long}<br>댓글에는 비용 질문이 많았어요 &lt;b&gt;.</li>`));
}));

test('지시문: 출처 메모를 한 줄로 줄이거나 끊지 않고, 대시보드가 받는 길이 안에서 끝맺게 한다', () => {
  const daily = fs.readFileSync(path.join(KIT, 'prompts', '매일할일.md'), 'utf8');
  const card = fs.readFileSync(path.join(KIT, 'prompts', '카드대본.md'), 'utf8');
  for (const t of [daily, card]) assert.match(t, /출처 메모\(`note`\)는 한 줄로 줄이거나 "…"로 끊지 않고 끝까지 쓴다/);
  assert.match(daily, /출처 메모\(`note`\)[^\n]*300자/);
  assert.ok(!daily.includes('그 계정 평소 N배 · 한 줄"'));
});

// ── 날짜는 한국 시간 (1.3.2) ──
test('도우미가 적는 날짜는 PC 시간대와 상관없이 한국 날짜다', { skip }, () => {
  const code = 'import sys, datetime as d; sys.path.insert(0, sys.argv[1]); sys.dont_write_bytecode = True; import card_script as c; '
    + 'print(*[c.now_kst(d.datetime(*t, tzinfo=d.timezone.utc)).isoformat() for t in [(2026,12,10,16,30), (2026,12,10,14,59), (2026,12,31,15,0)]], c.now_kst().utcoffset())';
  const r = spawnSync(PY, ['-c', code, path.join(KIT, 'scripts')], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC0' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '2026-12-11T01:30:00+09:00 2026-12-10T23:59:00+09:00 2027-01-01T00:00:00+09:00 9:00:00');
  const src = fs.readFileSync(path.join(KIT, 'scripts', 'card_script.py'), 'utf8');
  assert.doesNotMatch(src, /now_local|utcnow|\.astimezone\(\)/);
});
