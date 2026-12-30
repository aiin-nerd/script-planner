#!/usr/bin/env python3
# 카드 대본 루틴 전용 도우미. 파이썬 표준 기능만 쓴다(3.8 이상).
# - 대상: 콘텐츠 대시보드 대본기획 보드에서 사용자가 정한 단계 한 칸만. 단계는 setup 명령으로 한 번 정한다.
# - 접속: 사용자 홈의 ~/.config/script-planner/dashboard.env (DASH_URL, DASH_KEY). 이 파일은 사용자가 직접 만든다.
#         이 도우미는 값을 읽어 로그인에만 쓰고, 화면이나 기록에 내보내지 않는다.
# - 저장: 대시보드가 이미 쓰는 개별 카드 저장 POST /api/state {type:'scriptPlan', id, my:{...}} 만 쓴다.
#         전체 목록 올리기(type:'scriptPlans')는 절대 쓰지 않는다.
# - 사용자 원문 my.doc(HTML)은 한 글자도 바꾸지 않고, 그 뒤에 구분된 AI 작성 초안 구역을 붙인다.
# - 서버는 겹쳐 쓰기를 알아채지 못한다(목록을 읽고-고치고-통째로 저장). 그래서 쓰기 직전·직후에 다시 읽어 확인한다.
#
#   card_script.py check                     접속과 대상 단계 확인 (아무것도 쓰지 않음)
#   card_script.py setup "<단계 이름>"        대상 단계를 정한다 (보드에 그 이름의 단계가 있어야 한다)
#   card_script.py lock <회차>               실행 잠금 (3시간 지나면 오래된 잠금으로 보고 교체)
#   card_script.py unlock <회차>
#   card_script.py list                      단계 확인 + 대상 카드 목록·상태(JSON)
#   card_script.py dump <카드ID>             카드 원문 전체를 work/<카드ID>/card.json 으로 저장 + 자료 목록 출력
#   card_script.py context                   말투·사실 참고 자료를 work/_context.json 으로 저장 (주인 이야기·채널 정체성·내 영상 대본)
#   card_script.py write <카드ID> <fp> <draft.json> <회차>   초안 구역 추가 → 다시 읽어 확인 → [초안 완료] 붙이기 → 다시 읽어 확인
#   card_script.py prefix <카드ID> <fp> <회차>               (구역은 저장됐는데 제목 표시만 실패했던 카드) 표시만
#   card_script.py hold <카드ID> <fp> <회차> "<이유 한 줄>"    꼭 읽어야 할 자료를 못 열어 미룬 카드를 이 PC 에 적어 둔다 (대시보드에는 쓰지 않음)
#   card_script.py runlog <summary.json>     회차 기록 추가 (runs.jsonl) + 이번에 알린 카드를 알린 것으로 표시
#   card_script.py selftest                  접속 없이 도는 자체 시험 (대시보드에 쓰지 않음)
import copy, datetime, hashlib, html, http.cookiejar, json, os, re, sys, time, urllib.error, urllib.request

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.environ.get('SCRIPT_PLANNER_HOME') or os.path.join(KIT, 'routine', 'card-script')   # 이 PC 에만 남는 상태·잠금·기록·작업 폴더
ENV_FILE = os.path.expanduser(os.environ.get('SCRIPT_PLANNER_ENV') or '~/.config/script-planner/dashboard.env')
TARGET = os.path.join(HOME, 'target.json')
PREFIX = '[초안 완료] '
STATE = os.path.join(HOME, 'state.json')
LOCK = os.path.join(HOME, 'run.lock')
RUNS = os.path.join(HOME, 'runs.jsonl')
WORK = os.path.join(HOME, 'work')
DOC_LIMIT = 180000  # 대시보드 화면 저장 한도와 같다
STOP_AFTER = 2      # 같은 카드가 같은 까닭으로 이만큼 이어서 실패하면 카드가 바뀔 때까지 쉰다

START_TXT = '▼ AI 작성 초안 v{v} (자동 생성 · 사용자 원문 아님)'
END_TXT = '▲ AI 작성 초안 v{v} 끝'
BLOCK_RE = re.compile(r'<h3>▼ AI 작성 초안 v(\d+) \(자동 생성 · 사용자 원문 아님\)</h3>(.*?)<p>▲ AI 작성 초안 v\1 끝</p>', re.S)
META_RE = re.compile(r'\[ai-draft\] v=(\d+) · card=([^ <]+) · fp=([0-9a-f]{16})')
FP_FIELDS = ('bodyMd', 'hooks', 'sources', 'materials', 'why', 'apply', 'pillar', 'ideaId', 'newStructure', 'memo')

TARGET_STAGE = None   # setup 으로 정한 단계의 key
TARGET_LABEL = None   # 그때의 단계 이름 — 이름이 바뀌면 그 회차는 멈춘다


# 내보내는 값 중 report·error·reason 은 사람에게 그대로 보여 줄 쉬운 말이다. 내부 번호·오류 코드는 detail 에만 넣는다.
def out(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False, indent=1))
    sys.exit(code)


KST = datetime.timezone(datetime.timedelta(hours=9))


def now_kst(now=None):
    """기록과 초안에 적는 시각은 PC 시간대와 상관없이 한국 시간이다"""
    return (now or datetime.datetime.now(datetime.timezone.utc)).astimezone(KST)


# ── 접속 (키는 읽어서 로그인에만 쓴다. 내보내지 않는다) ──
_conn = None


def conn():
    global _conn
    if _conn is not None:
        return _conn
    if not os.path.exists(ENV_FILE):
        out({'ok': False, 'error': '대시보드 접속 파일이 없어요 (%s). 설치 안내의 카드 대본 루틴 단계대로 사용자가 직접 만들어요.' % ENV_FILE}, 2)
    env = {}
    for line in open(ENV_FILE, encoding='utf-8'):
        line = line.strip().lstrip('\ufeff')
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    base, key = (env.get('DASH_URL') or '').rstrip('/'), env.get('DASH_KEY') or ''
    # 주소는 https 만 받는다(이 PC 안에서 도는 시험용 주소 http://127.0.0.1 은 예외)
    if not re.match(r'^(https://[^\s/]+|http://127\.0\.0\.1:\d+)$', base) or not key:
        out({'ok': False, 'error': '접속 파일에 DASH_URL(https:// 로 시작, 끝에 / 없이)과 DASH_KEY 두 줄이 있어야 해요.'}, 2)
    cache = os.path.dirname(ENV_FILE)
    jar = http.cookiejar.MozillaCookieJar(os.path.join(cache, 'cookie.txt'))
    try:
        jar.load(ignore_discard=True)
    except Exception:
        pass
    _conn = {'base': base, 'key': key, 'jar': jar, 'opener': urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))}
    return _conn


def _req(path, data=None):
    c = conn()
    req = urllib.request.Request(c['base'] + path, data=json.dumps(data).encode() if data is not None else None,
                                 headers={'Content-Type': 'application/json'})
    return c['opener'].open(req, timeout=90)


def login():
    c = conn()
    try:
        _req('/api/login', {'key': c['key']}).read()
    except Exception as e:
        out({'ok': False, 'error': '대시보드 로그인에 실패했어요. 접속 파일의 주소와 키를 확인해 주세요.', 'detail': str(e)[:120]}, 2)
    try:
        c['jar'].save(ignore_discard=True)
        os.chmod(c['jar'].filename, 0o600)
    except Exception:
        pass


def get_json(path):
    for attempt in (1, 2):
        try:
            return json.loads(_req(path).read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 401 and attempt == 1:
                login(); continue
            out({'ok': False, 'error': '대시보드가 자료를 보내 주지 못했어요. 다음 확인 때 다시 해 볼게요.', 'detail': 'HTTP %s %s' % (e.code, path)}, 2)
        except Exception as e:
            out({'ok': False, 'error': '대시보드에 연결하지 못했어요. 다음 확인 때 다시 해 볼게요.', 'detail': str(e)[:200]}, 2)


def load_target():
    global TARGET_STAGE, TARGET_LABEL
    try:
        t = json.load(open(TARGET, encoding='utf-8'))
        TARGET_STAGE, TARGET_LABEL = t['key'], t['label']
    except Exception:
        out({'ok': False, 'error': '대상 단계를 아직 정하지 않았어요. 먼저 setup "<단계 이름>" 을 실행해요.'}, 2)


# ── 원문 구분 ──
def strip_ai(doc):
    """AI 블록을 뺀 사용자 본문, 블록 메타 목록, 마커 손상 여부"""
    doc = doc or ''
    metas = []
    for m in BLOCK_RE.finditer(doc):
        mm = META_RE.search(m.group(2))
        metas.append({'v': int(m.group(1)), 'card': mm.group(2) if mm else None, 'fp': mm.group(3) if mm else None})
    user = BLOCK_RE.sub('', doc)
    broken = ('▼ AI 작성 초안 v' in user) or ('▲ AI 작성 초안 v' in user) or ('[ai-draft]' in user)
    return user, metas, broken


def strip_prefix(t):
    t = t or ''
    while t.startswith(PREFIX.strip()):
        t = t[len(PREFIX.strip()):].lstrip()
    return t


def display_title(p):
    return (p.get('my') or {}).get('title') or p.get('title') or '제목 없음'


def fingerprint(p):
    my = p.get('my') or {}
    user_doc, _, _ = strip_ai(my.get('doc'))
    basis = {
        'displayTitle': strip_prefix(display_title(p)),
        'title': strip_prefix(p.get('title') or ''),
        'topic': my.get('topic') or p.get('topic') or '',
        'doc': user_doc,
    }
    for k in FP_FIELDS:
        basis[k] = p.get(k)
    raw = json.dumps(basis, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()[:16]


def protected_view(p):
    """쓰기 전후에 그대로여야 하는 값 (my.doc 는 따로 접두 일치로 본다, my.title 은 접두사만 허용)"""
    q = copy.deepcopy(p)
    for k in ('editedAt',):
        q.pop(k, None)
    my = q.get('my') or {}
    my.pop('doc', None)
    my.pop('title', None)
    q['my'] = my
    return q


# ── 서버 ──
def fresh_state():
    return get_json('/api/state')  # 캐시 없이 매번 새로


def post(payload):
    def go():
        return json.loads(_req('/api/state', payload).read().decode('utf-8'))
    try:
        try:
            return go()
        except urllib.error.HTTPError as e:
            if e.code != 401:
                raise
            login()
            return go()
    except urllib.error.HTTPError as e:
        return {'ok': False, 'detail': 'HTTP %s %s' % (e.code, e.read().decode('utf-8', 'replace')[:300])}
    except Exception as e:  # 연결 오류
        return {'ok': False, 'detail': str(e)[:300]}


def post_detail(r):
    return str(r.get('detail') or r.get('error') or r)[:300]


def read_stages():
    r = post({'type': 'scriptPlanStages'})  # 화면이 탭을 열 때 쓰는 읽기 요청 (action 없음 = 변경 없음)
    stages = r.get('stages') if r.get('ok') else None
    if not stages:
        return None, {'ok': False, 'error': '보드의 단계 목록을 읽지 못했어요. 단계를 더하고 없앨 수 있는 판의 대시보드여야 해요.', 'detail': post_detail(r)}
    return stages, None


def check_stage():
    load_target()
    stages, err = read_stages()
    if err:
        return err
    hit = [s for s in stages if s.get('key') == TARGET_STAGE]
    if not hit or hit[0].get('label') != TARGET_LABEL:
        why = "보드의 '%s' 칸 이름이 '%s'(으)로 바뀌었어요." % (TARGET_LABEL, hit[0].get('label')) if hit else "보드에 '%s' 칸이 없어요." % TARGET_LABEL
        return {'ok': False, 'error': why + ' 이번에는 아무것도 쓰지 않았어요.', 'stages': stages}
    return {'ok': True, 'stages': stages}


# ── 상태 파일 ──
def load_state():
    try:
        return json.load(open(STATE, encoding='utf-8'))
    except Exception:
        return {'cards': {}}


def save_state(st):
    os.makedirs(HOME, exist_ok=True)
    tmp = STATE + '.tmp'
    json.dump(st, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    os.replace(tmp, STATE)


HOLD_REASON = {
    'hold_marker_broken': '초안 구역의 시작·끝 표시가 바뀌어서 직접 쓴 글과 초안을 가를 수 없어요. 표시가 깨진 초안 구역을 지워 주세요.',
    'hold_bodymd_only': '직접 쓴 본문 없이 자동 기획 대본만 있어서 뒤에 붙일 수 없어요. 본문에 원하는 점을 한 줄 더해 주세요.',
}


def lock_run():
    try:
        return json.load(open(LOCK, encoding='utf-8')).get('run')
    except Exception:
        return None


def told_before(rec, fp, what, run_id):
    """같은 카드의 같은 사정을 이미 알렸는가. 처음이면 이번 회차가 알릴 것으로 적어 두고, 그 회차가 runlog 를 남기면 알린 것이 된다"""
    n = rec.get('note') or {}
    if (n.get('fp'), n.get('what')) != (fp, what):
        n = {'fp': fp, 'what': what, 'told': False}
    if run_id and not n['told']:
        rec['note'] = dict(n, run=run_id)
    return n['told']


def note_fail(cid, fp, run_id, kind, reason, title=None):
    """카드별 실패 기록. 한 회차는 마지막 까닭 하나로 한 번만 센다"""
    st = load_state()
    rec = st.setdefault('cards', {}).setdefault(cid, {'versions': []})
    if title:
        rec['title'] = title
    old = rec.get('fail') or {}
    before = old.get('before') if old.get('run') == run_id else {k: old.get(k) for k in ('fp', 'kind', 'count')}
    before = before or {}
    count = before['count'] + 1 if (before.get('fp'), before.get('kind')) == (fp, kind) else 1
    stopped = count >= STOP_AFTER or kind == 'verify'
    rec['fail'] = {'fp': fp, 'kind': kind, 'reason': reason, 'count': count, 'run': run_id, 'at': now_kst().isoformat(), 'before': before}
    if stopped:
        told_before(rec, fp, 'skip_repeat:' + kind, run_id)
    save_state(st)
    return {'error': reason, 'reason': reason, 'failCount': count, 'stopped': stopped}


def classify(p, st, run_id=None):
    fp = fingerprint(p)
    my = p.get('my') or {}
    user_doc, metas, broken = strip_ai(my.get('doc'))
    rec = (st.get('cards') or {}).get(p['id']) or {}
    done_fps = {x['fp'] for x in rec.get('versions', []) if x.get('fp') and x.get('step') != 'post_failed'}  # 저장 요청이 실패한 것은 쓴 것이 아니다
    fail = rec.get('fail') or {}
    kind = fail.get('kind') if fail.get('fp') == fp else None
    # 저장 확인에 실패한 카드는 겹쳐 쓸 수 있어 바로 쉬고, 나머지는 같은 까닭이 이어질 때 쉰다(그 회차 안에서 초안을 고쳐 다시 하는 것은 된다)
    stopped = kind == 'verify' or bool(kind and fail['count'] >= STOP_AFTER and fail.get('run') != run_id)
    card_fps = {m['fp'] for m in metas if m.get('card') == p['id']}
    has_prefix = display_title(p).startswith(PREFIX.strip())
    if broken:
        status = 'hold_marker_broken'
    elif fp in card_fps:
        status = 'done' if has_prefix else 'skip_repeat' if stopped and kind == 'prefix' else 'need_prefix'
    elif kind == 'verify':
        status = 'skip_repeat'
    elif fp in done_fps:
        status = 'done_state_only'  # 상태 파일엔 성공, 카드에선 블록이 지워짐 — 사용자 입력이 같으면 다시 쓰지 않는다
    elif not (my.get('doc') or '').strip() and (p.get('bodyMd') or '').strip():
        status = 'hold_bodymd_only'
    elif stopped:
        status = 'skip_repeat'
    else:
        status = 'changed' if (metas or done_fps) else 'new'
    return {'id': p['id'], 'title': display_title(p), 'fp': fp, 'status': status,
            'reason': fail['reason'] if status == 'skip_repeat' else HOLD_REASON.get(status),
            'what': 'skip_repeat:' + kind if status == 'skip_repeat' else status,
            'versions': sorted(m['v'] for m in metas), 'origin': p.get('origin'), 'statusField': p.get('status'),
            'editedAt': p.get('editedAt'), 'docLen': len(my.get('doc') or ''), 'userDocLen': len(user_doc)}


# ── 자료 추출 ──
def materials_of(p):
    my = p.get('my') or {}
    user_doc, _, _ = strip_ai(my.get('doc'))
    hrefs = re.findall(r'<a\b[^>]*href="([^"]+)"', user_doc)
    imgs = re.findall(r'<img\b[^>]*src="([^"]+)"', user_doc)
    text = html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'<br\s*/?>|</p>|</h\d>|</li>', '\n', user_doc)))
    text = re.sub(r'[ \t]+', ' ', text).strip()
    bare = [u for u in re.findall(r'https?://[^\s<>"\')]+', text) if u not in hrefs]
    other = []
    for k in ('memo', 'why', 'apply', 'bodyMd'):
        other += re.findall(r'https?://[^\s<>"\')]+', str(p.get(k) or ''))
    for s in p.get('sources') or []:
        other += re.findall(r'https?://[^\s<>"\')]+', json.dumps(s, ensure_ascii=False))
    return {'links': list(dict.fromkeys(hrefs + bare + other)), 'images': list(dict.fromkeys(imgs)), 'userText': text}


# ── 초안 HTML ──
def esc(s):
    return html.escape(str(s or ''), quote=False)


def inline(s):
    return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', esc(s))


def md_html(md):
    lines = str(md or '').replace('\r', '').split('\n')
    out_, i = [], 0
    while i < len(lines):
        ln = lines[i]
        if re.match(r'^\s*[-*] ', ln):
            items = []
            while i < len(lines) and re.match(r'^\s*[-*] ', lines[i]):
                items.append(re.sub(r'^\s*[-*] ', '', lines[i])); i += 1
            out_.append('<ul>' + ''.join('<li>%s</li>' % inline(x) for x in items) + '</ul>'); continue
        h = re.match(r'^#{1,4}\s+(.*)$', ln)
        if h:
            out_.append('<p><strong>%s</strong></p>' % inline(h.group(1))); i += 1; continue
        if not ln.strip():
            i += 1; continue
        para = []
        while i < len(lines) and lines[i].strip() and not re.match(r'^\s*[-*] ', lines[i]) and not re.match(r'^#{1,4}\s', lines[i]):
            para.append(inline(lines[i])); i += 1
        out_.append('<p>%s</p>' % '<br>'.join(para))
    return ''.join(out_)


def plain_text(v):
    """마크다운 기호(##, ** 등)를 걷어 낸 보통 글. 해시태그·셈·아이디 속 기호와 번호·'- ' 목록은 남긴다"""
    out_ = []
    for ln in re.sub(r'\r\n?', '\n', str(v or '')).split('\n'):
        if re.match(r'^\s*(```.*|([-*_])(\s*\2){2,}\s*)$', ln):  # 코드 울타리, 구분선
            continue
        ln = re.sub(r'^\s{0,3}(?:#{1,6}\s+|#{2,6}(?=[^#\s]))(.*?)(?:\s+#+)?\s*$', r'\1', ln)
        ln = re.sub(r'^\s{0,3}>\s?', '', ln)
        ln = re.sub(r'^(\s*)\*\s+', r'\1- ', ln)
        ln = re.sub(r'(?<!\d)(?!(?<=[^\W\d_])\*+\d)(\*{2,3})(?=\S)(.+?)(?<=\S)\1', r'\2', ln)
        ln = re.sub(r'(?<![\w@./])__(?=\S)(.+?)__(?![A-Za-z0-9_])', r'\1', ln)
        ln = re.sub(r'(?<![\w*])\*(?=[^\s*])([^*]*?[^\s*])\*(?![*A-Za-z0-9_])', r'\1', ln)
        out_.append(re.sub(r'`([^`]+)`', r'\1', ln))
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out_))


def validate_draft(d):
    errs = []
    hooks = d.get('hooks')
    if not (isinstance(hooks, list) and len(hooks) == 3 and all(isinstance(h, str) and h.strip() for h in hooks)):
        errs.append('hooks 는 비어 있지 않은 문자열 정확히 3개')
    if not str(d.get('script') or '').strip():
        errs.append('script(완성 대본) 비어 있음')
    if not str(d.get('intent') or '').strip():
        errs.append('intent(기획 의도) 비어 있음')
    srcs = d.get('sources')
    if not isinstance(srcs, list) or not srcs:
        errs.append('sources 목록 필요 (카드 원문 포함, 각 항목 name/status)')
    else:
        for s in srcs:
            if not isinstance(s, dict) or not s.get('name') or s.get('status') not in ('읽음', '일부 읽음', '접근 불가', '읽지 않음'):
                errs.append('sources 항목 형식 오류: %r' % (s,)); break
    if not isinstance(d.get('needsCheck', []), list):
        errs.append('needsCheck 는 목록')
    blob = json.dumps(d, ensure_ascii=False)
    if '▼ AI 작성 초안' in blob or '▲ AI 작성 초안' in blob or '[ai-draft]' in blob:
        errs.append('초안 안에 블록 마커 문자열을 넣지 말 것')
    return errs


def render_block(d, v, card_id, fp, run_id, at):
    parts = ['<h3>%s</h3>' % START_TXT.format(v=v),
             '<p>[ai-draft] v=%d · card=%s · fp=%s · 작성=%s · run=%s</p>' % (v, esc(card_id), fp, at.strftime('%Y-%m-%d %H:%M %z'), esc(run_id)),
             '<p><strong>후킹 3안</strong></p>',
             '<ul>' + ''.join('<li>%s</li>' % inline(h) for h in d['hooks']) + '</ul>',
             '<p><strong>완성 대본</strong></p>', md_html(d['script']),
             '<p><strong>기획 의도</strong></p>', md_html(d['intent']),
             '<p><strong>출처 · 읽음 상태</strong></p>',
             '<ul>' + ''.join('<li>%s — %s%s%s</li>' % (esc(s['name']), esc(s['status']), (' · ' + esc(s['url'])) if s.get('url') else '', (' · ' + '<br>'.join(esc(s['note']).strip().splitlines())) if s.get('note') else '') for s in d['sources']) + '</ul>']
    nc = [x for x in d.get('needsCheck') or [] if str(x).strip()]
    parts += ['<p><strong>확인 필요</strong></p>', ('<ul>' + ''.join('<li>%s</li>' % inline(x) for x in nc) + '</ul>') if nc else '<p>없음</p>',
              '<p>%s</p>' % END_TXT.format(v=v)]
    return ''.join(parts)


# ── 잠금 ──
def cmd_lock(run_id):
    os.makedirs(HOME, exist_ok=True)
    if os.path.exists(LOCK):
        try:
            info = json.load(open(LOCK, encoding='utf-8'))
        except Exception:
            info = {}
        age = time.time() - os.path.getmtime(LOCK)
        if age < 3 * 3600 and info.get('run') != run_id:
            out({'ok': False, 'locked': True, 'error': '앞선 실행이 아직 끝나지 않아서 이번에는 건너뛰었어요.', 'by': info, 'ageMin': round(age / 60)}, 5)
        os.remove(LOCK)
    fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    os.write(fd, json.dumps({'run': run_id, 'at': now_kst().isoformat(), 'pid': os.getpid()}).encode())
    os.close(fd)
    out({'ok': True, 'lock': LOCK})


def cmd_unlock(run_id):
    if os.path.exists(LOCK):
        try:
            info = json.load(open(LOCK, encoding='utf-8'))
        except Exception:
            info = {}
        if info.get('run') not in (run_id, None):
            out({'ok': False, 'error': '다른 실행이 쓰는 중이라 잠금을 풀지 않았어요.', 'by': info}, 5)
        os.remove(LOCK)
    out({'ok': True})


def require_lock(run_id):
    try:
        info = json.load(open(LOCK, encoding='utf-8'))
    except Exception:
        out({'ok': False, 'error': '실행 잠금을 먼저 얻어야 쓸 수 있어요.'}, 5)
    if info.get('run') != run_id:
        out({'ok': False, 'error': '다른 실행이 쓰는 중이라 쓰지 않았어요.', 'by': info}, 5)


# ── 명령 ──
def find(stj, cid):
    return next((x for x in stj.get('scriptPlans') or [] if x.get('id') == cid), None)


def cmd_list():
    sc = check_stage()
    if not sc['ok']:
        out(sc, 2)
    stj = fresh_state()
    plans = stj.get('scriptPlans') or []
    st = load_state()
    run_id = lock_run()
    targets = [classify(p, st, run_id) for p in plans if p.get('stage') == TARGET_STAGE]
    for t in targets:
        what = t.pop('what')
        if t['reason']:
            t['quiet'] = told_before(st.setdefault('cards', {}).setdefault(t['id'], {'versions': []}), t['fp'], what, run_id)
    if run_id:
        save_state(st)
    write = sum(t['status'] in ('new', 'changed') for t in targets)
    report = '대본이 필요한 카드 %d개를 찾았어요. %d개 중 %d개예요.' % (write, len(plans), write) if write else '대본이 필요한 카드가 없어요. %d개를 확인했어요.' % len(plans)
    title_only = sum(t['status'] == 'need_prefix' for t in targets)
    if title_only:
        report += ' 제목 표시만 남은 카드가 %d개 있어요.' % title_only
    out({'ok': True, 'report': report, 'stageKey': TARGET_STAGE, 'stageLabel': TARGET_LABEL, 'totalPlans': len(plans),
         'targetCount': len(targets), 'todoCount': write + title_only, 'targets': targets, 'checkedAt': now_kst().isoformat()})


def cmd_dump(cid):
    load_target()
    stj = fresh_state()
    p = find(stj, cid)
    if not p:
        out({'ok': False, 'error': '카드를 찾지 못했어요.'}, 3)
    d = os.path.join(WORK, re.sub(r'[^\w.-]', '_', cid))
    os.makedirs(d, exist_ok=True)
    json.dump(p, open(os.path.join(d, 'card.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    my = p.get('my') or {}
    mats = materials_of(p)
    out({'ok': True, 'id': cid, 'stage': p.get('stage'), 'fp': fingerprint(p), 'cardJson': os.path.join(d, 'card.json'),
         'workDir': d, 'displayTitle': display_title(p), 'myTitle': my.get('title'), 'title': p.get('title'),
         'topic': my.get('topic') or p.get('topic'), 'memo': p.get('memo'), 'origin': p.get('origin'),
         'hasBodyMd': bool((p.get('bodyMd') or '').strip()), 'hooksCount': len(p.get('hooks') or []),
         'sourcesCount': len(p.get('sources') or []), 'materialsCount': len(p.get('materials') or []),
         'links': mats['links'], 'images': mats['images'], 'userText': mats['userText'][:6000],
         'userTextLen': len(mats['userText'])})


def precheck(stj, cid, fp):
    p = find(stj, cid)
    if not p:
        return None, '카드가 보드에서 없어졌어요.'
    if p.get('stage') != TARGET_STAGE:
        return p, '카드가 다른 칸으로 옮겨져서 쓰지 않았어요.'
    if fingerprint(p) != fp:
        return p, '그사이 카드 내용이 바뀌어서 쓰지 않았어요. 다음 확인 때 다시 볼게요.'
    return p, None


def record(cid, title, fp, v, run_id, step, extra=None):
    st = load_state()
    rec = st.setdefault('cards', {}).setdefault(cid, {'versions': []})
    rec['title'] = title
    ent = next((x for x in rec['versions'] if x['fp'] == fp), None)
    if not ent:
        ent = {'fp': fp, 'v': v}
        rec['versions'].append(ent)
    ent.update({'step': step, 'run': run_id, 'at': now_kst().isoformat()})
    if step == 'done':
        rec.pop('fail', None)
        rec.pop('note', None)
    if extra:
        ent.update(extra)
    save_state(st)


PREFIX_FAILED = '대본은 카드에 들어갔는데 제목에 [초안 완료]를 붙이지 못했어요.'


def set_prefix(cid, fp, run_id, v):
    stj = fresh_state()
    p, err = precheck(stj, cid, fp)
    if err:
        return {'ok': False, 'step': 'prefix_precheck', 'error': err}
    _, metas, _ = strip_ai((p.get('my') or {}).get('doc'))
    if not any(m['fp'] == fp and m['card'] == cid for m in metas):
        return {'ok': False, 'step': 'prefix_precheck', 'error': '카드에 저장된 초안이 없어서 제목 표시를 붙이지 않았어요.'}
    cur = display_title(p)
    if cur.startswith(PREFIX.strip()):
        return {'ok': True, 'step': 'prefix', 'note': '이미 접두사 있음', 'title': cur}
    before = protected_view(p)
    before_doc = (p.get('my') or {}).get('doc')
    new_title = PREFIX + cur
    my = dict(p.get('my') or {})
    my['title'] = new_title
    r = post({'type': 'scriptPlan', 'id': cid, 'my': my})
    if not r.get('ok'):
        return {'ok': False, 'step': 'prefix_post', 'error': PREFIX_FAILED, 'detail': post_detail(r)}
    after = find(fresh_state(), cid)
    probs = []
    if not after:
        probs.append('저장 뒤 카드가 안 보임')
    else:
        if display_title(after) != new_title: probs.append('제목이 기대와 다름: %r' % display_title(after))
        if (after.get('my') or {}).get('doc') != before_doc: probs.append('본문이 바뀜')
        if protected_view(after) != before: probs.append('다른 필드가 바뀜')
        if fingerprint(after) != fp: probs.append('fp 가 바뀜')
    if probs:
        return {'ok': False, 'step': 'prefix_verify', 'error': PREFIX_FAILED, 'detail': '; '.join(probs)}
    return {'ok': True, 'step': 'prefix', 'title': new_title}


def prefix_fail(cid, fp, run_id, pr):
    if pr['ok'] or pr['step'] == 'prefix_precheck':  # 그사이 카드가 바뀐 것은 되풀이되는 실패가 아니다
        return {}
    return note_fail(cid, fp, run_id, 'prefix', PREFIX_FAILED)


def cmd_write(cid, fp, draft_path, run_id):
    load_target()
    require_lock(run_id)
    d = json.load(open(draft_path, encoding='utf-8'))
    errs = validate_draft(d)
    if errs:
        out({'ok': False, 'step': 'validate', 'errors': errs, **note_fail(cid, fp, run_id, 'draft', '초안이 정해진 형식에 맞지 않아 넣지 못했어요.')}, 4)
    stj = fresh_state()
    p, err = precheck(stj, cid, fp)
    if err:
        out({'ok': False, 'step': 'precheck', 'error': err}, 3)
    cls = classify(p, load_state(), run_id)
    if cls['status'] not in ('new', 'changed'):
        out({'ok': False, 'step': 'precheck', 'error': cls['reason'] or '이미 같은 내용으로 초안을 쓴 카드라 다시 쓰지 않았어요.', 'detail': cls['status']}, 3)
    my0 = dict(p.get('my') or {})
    base = my0.get('doc') or ''
    _, metas, _ = strip_ai(base)
    v = max([m['v'] for m in metas] + [x.get('v', 0) for x in ((load_state().get('cards') or {}).get(cid) or {}).get('versions', []) if x.get('step') != 'post_failed'] + [0]) + 1
    at = now_kst()
    block = render_block(d, v, cid, fp, run_id, at)
    new_doc = base + block
    if len(new_doc) > DOC_LIMIT:
        out({'ok': False, 'step': 'size', 'detail': '본문 %d자' % len(new_doc),
             **note_fail(cid, fp, run_id, 'size', '카드 글이 너무 길어서 초안을 더 붙일 수 없어요.', display_title(p))}, 4)
    before = protected_view(p)
    before_title = display_title(p)
    # 쓰기 직전 한 번 더 재조회
    p2, err = precheck(fresh_state(), cid, fp)
    if err or (p2.get('my') or {}).get('doc') != base or protected_view(p2) != before:
        out({'ok': False, 'step': 'precheck2', 'error': err or '그사이 카드가 바뀌어서 쓰지 않았어요. 다음 확인 때 다시 볼게요.'}, 3)
    my = dict(p2.get('my') or {})
    my['doc'] = new_doc
    r = post({'type': 'scriptPlan', 'id': cid, 'my': my})
    if not r.get('ok'):
        record(cid, before_title, fp, v, run_id, 'post_failed', {'error': post_detail(r)})
        out({'ok': False, 'step': 'post', 'detail': post_detail(r),
             **note_fail(cid, fp, run_id, 'post', '대시보드가 초안을 저장하지 못했어요.', before_title)}, 6)
    after = find(fresh_state(), cid)
    probs = []
    if not after:
        probs.append('저장 뒤 카드가 안 보임')
    else:
        ad = (after.get('my') or {}).get('doc') or ''
        if ad != new_doc: probs.append('저장된 본문이 기대와 다름 (len %d vs %d)' % (len(ad), len(new_doc)))
        if not ad.startswith(base): probs.append('원문 접두가 보존되지 않음')
        if display_title(after) != before_title: probs.append('제목이 바뀜')
        if protected_view(after) != before: probs.append('다른 필드가 바뀜')
        if fingerprint(after) != fp: probs.append('fp 가 바뀜')
    if probs:
        record(cid, before_title, fp, v, run_id, 'verify_failed', {'error': '; '.join(probs)})
        out({'ok': False, 'step': 'verify', 'detail': '; '.join(probs), 'v': v,
             **note_fail(cid, fp, run_id, 'verify', '저장한 뒤 다시 읽어 보니 카드 내용이 달랐어요. 카드를 한 번 봐 주세요.', before_title)}, 6)
    record(cid, before_title, fp, v, run_id, 'block_verified', {'docLen': len(new_doc), 'baseLen': len(base)})
    pr = set_prefix(cid, fp, run_id, v)
    record(cid, before_title, fp, v, run_id, 'done' if pr['ok'] else 'need_prefix', {'prefix': pr})
    out({'ok': pr['ok'], 'id': cid, 'v': v, 'fp': fp, 'blockVerified': True, 'prefix': pr,
         'baseLen': len(base), 'docLen': len(new_doc), **prefix_fail(cid, fp, run_id, pr)}, 0 if pr['ok'] else 7)


def cmd_prefix(cid, fp, run_id):
    load_target()
    require_lock(run_id)
    p = find(fresh_state(), cid)
    if not p:
        out({'ok': False, 'error': '카드를 찾지 못했어요.'}, 3)
    _, metas, _ = strip_ai((p.get('my') or {}).get('doc'))
    v = max([m['v'] for m in metas if m['fp'] == fp] + [0])
    pr = set_prefix(cid, fp, run_id, v)
    record(cid, display_title(p), fp, v, run_id, 'done' if pr['ok'] else 'need_prefix', {'prefix': pr})
    out({**pr, **prefix_fail(cid, fp, run_id, pr)}, 0 if pr['ok'] else 7)


def cmd_hold(cid, fp, run_id, reason):
    load_target()
    require_lock(run_id)
    if not reason.strip():
        out({'ok': False, 'error': '미룬 이유를 한 줄 적어요.'}, 4)
    p, err = precheck(fresh_state(), cid, fp)
    if err:
        out({'ok': False, 'step': 'precheck', 'error': err}, 3)
    n = note_fail(cid, fp, run_id, 'material', ' '.join(reason.split()), display_title(p))
    out({'ok': True, 'reason': n['reason'], 'failCount': n['failCount'], 'stopped': n['stopped']})


def cmd_runlog(path):
    os.makedirs(HOME, exist_ok=True)
    s = json.load(open(path, encoding='utf-8'))
    s.setdefault('loggedAt', now_kst().isoformat())
    with open(RUNS, 'a', encoding='utf-8') as f:
        f.write(json.dumps(s, ensure_ascii=False) + '\n')
    st, run_id = load_state(), s.get('run') or lock_run()
    notes = [c['note'] for c in (st.get('cards') or {}).values() if run_id and (c.get('note') or {}).get('run') == run_id]
    for n in notes:
        n['told'] = True
    if notes:
        save_state(st)
    out({'ok': True, 'runs': RUNS})


def cmd_check():
    sc = check_stage()
    out({'ok': sc['ok'], 'stageKey': TARGET_STAGE, 'stageLabel': TARGET_LABEL, 'error': sc.get('error'), 'detail': sc.get('detail'),
         'stages': [s.get('label') for s in sc.get('stages') or []]}, 0 if sc['ok'] else 2)


def cmd_setup(label):
    label = (label or '').strip()
    stages, err = read_stages()
    if err:
        out(err, 2)
    hit = [s for s in stages if s.get('label') == label]
    if len(hit) != 1:
        out({'ok': False, 'error': '보드에 "%s" 단계가 없어요. 지금 있는 단계: %s' % (label, ', '.join(s.get('label', '') for s in stages))}, 2)
    os.makedirs(HOME, exist_ok=True)
    json.dump({'key': hit[0]['key'], 'label': label, 'at': now_kst().isoformat()}, open(TARGET, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    out({'ok': True, 'stageKey': hit[0]['key'], 'stageLabel': label})


def library_of(stj):
    """레퍼런싱 요소에 담긴 후킹과 대본 구조. 레퍼런스는 분석을 100개씩 나눠 받고, 내 영상은 받아 둔 분석을 쓴다. 못 받으면 비워 두고 넘어간다."""
    res = {'hook': [], 'structure': []}
    hooks = {'visual': '시각 후킹', 'line': '멘트 후킹', 'hook': '후킹'}  # hook 은 대시보드 0.30.0 전 판의 이름
    items = [x for x in stj.get('reelLibrary') or [] if (x.get('kind') in hooks or x.get('kind') == 'structure') and x.get('sc')]
    refs = list(dict.fromkeys(x['sc'] for x in items if x.get('src') == 'ref'))
    an, why = {}, {}
    for i in range(0, len(refs), 100):
        try:
            for r in get_json('/api/discoveries?scs=' + ','.join(refs[i:i + 100])) or []:
                an[r.get('shortcode')] = r.get('analysis') or {}
                why[r.get('shortcode')] = (r.get('point') or '').split('\n')
        except Exception:
            pass
    mine = stj.get('reelAnalysis') or {}
    for x in items:
        a = (an.get(x['sc']) if x.get('src') == 'ref' else (mine.get(x['sc']) or {}).get('analysis')) or {}
        row = {'sc': x['sc'], 'card': (stj.get('cardNumbers') or {}).get(x['sc'])}
        if x['kind'] in hooks and (a.get('후킹대사') or (x['kind'] == 'visual' and a.get('후킹첫장면'))):
            # 대시보드 0.32.0: 멘트 후킹 줄에는 빈칸 템플릿, 시각 후킹 줄에는 장치 이름과 쓰는 법이 있다
            line = next((t for t in why.get(x['sc'], []) if t.startswith(hooks[x['kind']] + ':')), '')
            res['hook'].append(dict(row, 칸=hooks[x['kind']], 가져올것=line, **{k: a.get(k) or '' for k in ('후킹유형', '후킹대사', '후킹첫장면', '후킹이유')}))
        if x['kind'] == 'structure' and a.get('대본구조'):
            res['structure'].append(dict(row, 주제=a.get('주제') or '', 대본구조=a['대본구조']))
    return res


def cmd_context():
    """말투·사실 참고 자료 — 주인 이야기, 채널 정체성, 내 영상 대본(조회수 상위 + 최근), 사용자가 고친 기획 글"""
    stj = fresh_state()
    acc = ((stj.get('config') or {}).get('accounts') or [{}])[0] or {}
    posts = [p for p in (((stj.get('analytics') or {}).get('my') or {}).get('posts') or []) if (p.get('transcript') or '').strip()]
    pick = lambda p: {'shortcode': p.get('shortcode'), 'views': p.get('views'), 'timestamp': p.get('timestamp'),
                      'card': (stj.get('cardNumbers') or {}).get(p.get('shortcode')), 'caption': (p.get('caption') or '')[:300], 'transcript': p.get('transcript')}
    top = sorted(posts, key=lambda p: p.get('views') or 0, reverse=True)[:15]
    recent = sorted(posts, key=lambda p: str(p.get('timestamp') or ''), reverse=True)[:10]
    seen, mine = set(), []
    for p in top + recent:
        if p.get('shortcode') not in seen:
            seen.add(p.get('shortcode')); mine.append(pick(p))
    edited = []
    for p in stj.get('scriptPlans') or []:
        my = p.get('my') or {}
        user_doc, metas, _ = strip_ai(my.get('doc'))
        if p.get('status') == 'adopted' and user_doc.strip() and my.get('docBase'):
            edited.append({'id': p.get('id'), 'title': strip_prefix(display_title(p)), 'doc': user_doc[:20000]})
    lib = library_of(stj)
    ctx = {'library': lib, 'ownerStory': acc.get('ownerStory') or '', 'brief': plain_text(acc.get('brief')), 'pillars': acc.get('pillars') or [],
           'myPosts': mine, 'editedPlans': edited[-10:],
           'otherPlans': [{'id': p.get('id'), 'title': strip_prefix(display_title(p)), 'topic': (p.get('my') or {}).get('topic') or p.get('topic') or '', 'status': p.get('status'), 'stage': p.get('stage')} for p in stj.get('scriptPlans') or []]}
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, '_context.json')
    json.dump(ctx, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    out({'ok': True, 'contextJson': path, 'ownerStoryLen': len(ctx['ownerStory']), 'briefLen': len(ctx['brief']),
         'libraryHooks': len(lib['hook']), 'libraryStructures': len(lib['structure']), 'myPosts': len(mine), 'editedPlans': len(ctx['editedPlans']), 'otherPlans': len(ctx['otherPlans'])})


def cmd_selftest():
    global TARGET_STAGE, TARGET_LABEL
    TARGET_STAGE, TARGET_LABEL = 'c_test01', '대본 써 주세요'
    ok = []
    card = {'id': 'm-test', 'stage': TARGET_STAGE, 'title': '제목 없음', 'memo': '메모', 'bodyMd': '', 'hooks': [], 'sources': [], 'materials': [],
            'my': {'title': '블로그 자동화', 'topic': '', 'doc': '<h2>원문</h2><p>내 메모 <a href="https://example.com/a">링크</a></p><p><img src="https://x/y.png"></p>'}}
    fp0 = fingerprint(card)
    d = {'hooks': ['후킹 하나', '후킹 둘', '후킹 셋'], 'script': '첫 줄\n둘째 줄\n\n- 목록 <b>태그</b>', 'intent': '의도', 'sources': [{'name': '카드 원문', 'status': '읽음'}, {'name': 'https://example.com/a', 'status': '접근 불가', 'note': '403'}], 'needsCheck': ['수치 확인']}
    ok.append(('validate', validate_draft(d) == []))
    blk = render_block(d, 1, 'm-test', fp0, 'run1', now_kst())
    c1 = copy.deepcopy(card); c1['my']['doc'] += blk
    ok.append(('원문 접두 보존', c1['my']['doc'].startswith(card['my']['doc'])))
    ok.append(('블록 추가 뒤 fp 동일', fingerprint(c1) == fp0))
    ok.append(('태그 이스케이프', '&lt;b&gt;' in blk))
    c1['my']['title'] = PREFIX + display_title(c1)
    ok.append(('접두사 뒤 fp 동일', fingerprint(c1) == fp0))
    ok.append(('완료 판정', classify(c1, {'cards': {}})['status'] == 'done'))
    c1b = copy.deepcopy(c1); c1b['my']['title'] = card['my']['title']
    ok.append(('블록만 있고 접두사 없음 → need_prefix', classify(c1b, {'cards': {}})['status'] == 'need_prefix'))
    c2 = copy.deepcopy(c1); c2['my']['doc'] += '<p>추가 요청: 더 짧게 다시</p>'
    fp2 = fingerprint(c2)
    ok.append(('새 사용자 입력 → changed', fp2 != fp0 and classify(c2, {'cards': {}})['status'] == 'changed'))
    c3 = copy.deepcopy(c2); c3['my']['doc'] += render_block(d, 2, 'm-test', fp2, 'run2', now_kst())
    ok.append(('v2 뒤 v1·원문 보존', c3['my']['doc'].startswith(c2['my']['doc']) and len(strip_ai(c3['my']['doc'])[1]) == 2 and fingerprint(c3) == fp2))
    c4 = copy.deepcopy(c1); c4['my']['doc'] = c4['my']['doc'].replace('<p>▲ AI 작성 초안 v1 끝</p>', '')
    ok.append(('마커 손상 → hold', classify(c4, {'cards': {}})['status'] == 'hold_marker_broken'))
    c5 = copy.deepcopy(card); c5['my']['doc'] = ''; c5['bodyMd'] = '기존 생성 대본'
    ok.append(('bodyMd 만 있는 카드 → hold', classify(c5, {'cards': {}})['status'] == 'hold_bodymd_only'))
    st = {'cards': {'m-test': {'versions': [{'fp': fp0, 'v': 1}]}}}
    ok.append(('상태파일만 성공·블록 삭제 → 재작성 안 함', classify(card, st)['status'] == 'done_state_only'))
    ok.append(('새 카드 → new', classify(card, {'cards': {}})['status'] == 'new'))
    m = materials_of(card)
    ok.append(('링크·이미지 추출', m['links'] == ['https://example.com/a'] and m['images'] == ['https://x/y.png']))
    bad = dict(d, hooks=['a', 'b'])
    ok.append(('후킹 3개 아니면 거부', validate_draft(bad) != []))
    out({'ok': all(x[1] for x in ok), 'tests': [{'name': n, 'pass': p} for n, p in ok]}, 0 if all(x[1] for x in ok) else 1)


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        out({'ok': False, 'error': '명령 필요'}, 1)
    c = a[0]
    if c == 'check': cmd_check()
    elif c == 'setup': cmd_setup(a[1] if len(a) > 1 else '')
    elif c == 'context': cmd_context()
    elif c == 'lock': cmd_lock(a[1])
    elif c == 'unlock': cmd_unlock(a[1])
    elif c == 'list': cmd_list()
    elif c == 'dump': cmd_dump(a[1])
    elif c == 'write': cmd_write(a[1], a[2], a[3], a[4])
    elif c == 'prefix': cmd_prefix(a[1], a[2], a[3])
    elif c == 'hold': cmd_hold(a[1], a[2], a[3], a[4] if len(a) > 4 else '')
    elif c == 'runlog': cmd_runlog(a[1])
    elif c == 'selftest': cmd_selftest()
    else: out({'ok': False, 'error': '모르는 명령 %s' % c}, 1)
