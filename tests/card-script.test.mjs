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
    posts: 0, loggedIn: false, sawKey: null,
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
      const p = body ? JSON.parse(body) : {};
      if (req.url === '/api/login') { db.sawKey = p.key; db.loggedIn = p.key === 'test-key'; return db.loggedIn ? send(200, { ok: true }, { 'Set-Cookie': 'sid=1; Path=/' }) : send(401, { error: 'no' }); }
      if (!/sid=1/.test(req.headers.cookie || '')) return send(401, { error: '로그인 필요' });
      if (req.method === 'GET' && req.url === '/api/state') return send(200, { scriptPlans: db.plans, config: { accounts: [{ ownerStory: '## 한 줄 소개\n빵 굽는 사람', brief: '동네 빵집', pillars: [] }] }, analytics: { my: { posts: [{ shortcode: 'AAA', views: 10, timestamp: '2026-01-01', transcript: '안녕하세요 단골님' }] } }, cardNumbers: { AAA: 'M-001' } });
      if (req.method === 'POST' && req.url === '/api/state') {
        if (p.type === 'scriptPlanStages' && !p.action) return send(200, { ok: true, stages: db.stages });
        if (p.type === 'scriptPlan') {
          db.posts++;
          const card = db.plans.find((x) => x.id === p.id);
          if (!card) return send(400, { error: '없음' });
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
