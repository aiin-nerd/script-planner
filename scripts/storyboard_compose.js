// 촬영 콘티 한 줄 — 그림 3장(한 장에 두 컷)을 여섯 컷 한 줄로 잇고 번호·제목·자막·구도 글을 얹는다.
// 이 파일은 함수 하나뿐이다. 대시보드 탭에서 글째로 부른다(prompts/촬영콘티.md 4절). 끝에 세미콜론을 붙이지 않는다.
//   images: 그림 주소(data URL) 3개 — 1·2컷, 3·4컷, 5·6컷
//   cuts:   컷 6개 { scene: 장면 이름, caption: 아래 자막, shot: 구도 }
//           골라 쓰는 칸 { title: 위쪽 제목, titleY: 제목 높이, cropY: 0(위)~1(아래),
//                          face: { image, crop }, compare: { image, crop, y }, score: [{ name, value }] }
//           crop 은 [왼쪽, 위, 너비, 높이] — 그림의 너비를 1024 로 볼 때의 값
async ({ images, cuts }) => {
  const W = 230, H = 440, GAP = 4, FOOT = 34; // 여섯 컷이면 너비 1400 — 대시보드가 저장하는 너비와 같다
  const FONT = getComputedStyle(document.body).fontFamily + ', "Malgun Gothic", "Noto Sans KR", sans-serif';
  const words = cuts.map((c) => [c.scene, c.title, c.caption, c.shot, ...(c.score || []).flatMap((s) => [s.name, s.value])].join(' ')).join(' ') + ' 0123456789/';
  await Promise.all([600, 700, 800].map((w) => document.fonts.load(`${w} 20px ${FONT}`, words).catch(() => {})));
  const pics = await Promise.all(images.map((src) => new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error('그림을 읽지 못했어요'));
    im.src = src;
  })));

  const c = document.createElement('canvas');
  c.width = cuts.length * W + (cuts.length - 1) * GAP;
  c.height = H + FOOT;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.lineJoin = 'round';

  const box = (left, top, w, h, r) => { x.beginPath(); x.roundRect(left, top, w, h, r); };
  const use = (weight, size) => { x.font = `${weight} ${size}px ${FONT}`; };
  // 한 줄이 넘치면 두 줄의 길이가 가장 비슷한 띄어쓰기에서 나누고, 그래도 넘치면 글씨를 줄인다
  const lay = (text, weight, size, max) => {
    use(weight, size);
    const wide = (s) => x.measureText(s).width;
    let rows = String(text ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
    if (rows.length === 1 && wide(rows[0]) > max) {
      const parts = rows[0].split(/\s+/);
      const cutsAt = parts.slice(1).map((_, i) => [parts.slice(0, i + 1).join(' '), parts.slice(i + 1).join(' ')]);
      if (cutsAt.length) rows = cutsAt.reduce((a, b) => (Math.abs(wide(b[0]) - wide(b[1])) < Math.abs(wide(a[0]) - wide(a[1])) ? b : a));
    }
    while (size > 11 && rows.some((s) => wide(s) > max)) use(weight, --size);
    return { rows, size, width: Math.max(0, ...rows.map(wide)) };
  };
  // 한 줄로만 쓰는 글(장면 이름·구도) — 넘치면 글씨를 줄인다
  const one = (text, weight, size, max) => {
    const s = String(text ?? '').replace(/\s*\n\s*/g, ' ');
    use(weight, size);
    while (size > 10 && x.measureText(s).width > max) use(weight, --size);
    return s;
  };
  // 작은 얼굴·비교 사진 — 칸 모양에 맞춰 가운데를 자른다(찌그러지지 않게)
  const small = (spec, left, top, w, h) => {
    const im = pics[spec.image || 0], k = im.width / 1024;
    let [a, b, cw, ch] = spec.crop.map((n) => n * k);
    if (cw / ch > w / h) { a += (cw - ch * w / h) / 2; cw = ch * w / h; } else { b += (ch - cw * h / w) / 2; ch = cw * h / w; }
    x.save(); box(left, top, w, h, 8); x.clip(); x.drawImage(im, a, b, cw, ch, left, top, w, h); x.restore();
    x.strokeStyle = '#fff'; x.lineWidth = 2; box(left, top, w, h, 8); x.stroke();
  };

  cuts.forEach((cut, i) => {
    const im = pics[Math.floor(i / 2)], left = i * (W + GAP), mid = left + W / 2;
    // 그림의 왼쪽·오른쪽 반에서 가운데 흰 줄을 피해 세로로 긴 칸만큼 자른다
    const half = im.width / 2;
    let sw = half * 0.976, sh = sw * H / W;
    if (sh > im.height) { sh = im.height; sw = sh * W / H; }
    x.save();
    x.beginPath(); x.rect(left, 0, W, H); x.clip();
    x.drawImage(im, (i % 2 ? half : 0) + (half - sw) / 2, (im.height - sh) * (cut.cropY ?? 0.5), sw, sh, left, 0, W, H);

    if (cut.face) small(cut.face, left + 8, H - 100, 74, 92);
    if (cut.compare) small(cut.compare, left + 8, cut.compare.y ?? 256, 78, 104);

    x.textAlign = 'center';
    if (cut.title) {
      const t = lay(cut.title, 800, 18, W - 34), step = t.size + 5, top = cut.titleY ?? 38;
      x.fillStyle = 'rgba(255,255,255,.94)';
      box(mid - t.width / 2 - 9, top, t.width + 18, t.rows.length * step + 9, 7); x.fill();
      x.fillStyle = '#161616';
      t.rows.forEach((s, n) => x.fillText(s, mid, top + t.size + 4 + n * step));
    }
    (cut.score || []).slice(0, 2).forEach((s, n, all) => {
      const w = 94, top = cut.face ? 232 : 288, a = left + (all.length === 1 ? (W - w) / 2 : n ? W - w - 14 : 14), v = Number(s.value);
      x.fillStyle = Number.isFinite(v) ? (v < 6 ? '#dc3b3b' : '#2f9e57') : '#6b7280';
      box(a, top, w, 44, 9); x.fill();
      x.fillStyle = '#fff';
      use(700, 12); x.fillText(s.name, a + 19, top + 27);
      use(800, 20); x.fillText(`${s.value}/10`, a + 62, top + 30);
    });
    if (cut.caption) {
      const t = lay(cut.caption, 800, 21, W - 18), step = t.size + 5;
      const bottom = cut.face ? H - 114 : H - 22; // 작은 얼굴이 있으면 그 위로
      x.lineWidth = 5; x.strokeStyle = 'rgba(0,0,0,.82)'; x.fillStyle = '#fff';
      t.rows.forEach((s, n) => { const y = bottom - (t.rows.length - 1 - n) * step; x.strokeText(s, mid, y); x.fillText(s, mid, y); });
    }
    const tag = one(`${i + 1}  ${cut.scene || ''}`.trim(), 700, 14, W - 28);
    x.textAlign = 'left';
    x.fillStyle = 'rgba(20,23,28,.88)';
    box(left + 6, 6, x.measureText(tag).width + 16, 24, 6); x.fill();
    x.fillStyle = '#fff'; x.fillText(tag, left + 14, 23);
    x.restore();

    x.fillStyle = '#14171c'; x.fillRect(left, H, W, FOOT);
    x.fillStyle = '#fff'; x.textAlign = 'center';
    x.fillText(one(cut.shot, 600, 15, W - 12), mid, H + 22);
  });
  return c.toDataURL('image/jpeg', 0.92);
}
