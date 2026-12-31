// 実写風の 3D クラリネット。単位は mm。x = リード先端からの距離、+z = 手前 (キィ側)、+y = 上
function make3D(canvas) {
  const T = THREE, R3 = new T.WebGLRenderer({ canvas, antialias: true });
  R3.outputColorSpace = T.SRGBColorSpace; R3.toneMapping = T.ACESFilmicToneMapping; R3.toneMappingExposure = 1.05;
  R3.shadowMap.enabled = true; R3.shadowMap.type = T.VSMShadowMap; R3.shadowMap.autoUpdate = false; // 影は draw() が必要なときだけ作り直す
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(16, 3, 100, 12000), orb = new T.Group(), inst = new T.Group(), roll = new T.Group();
  scene.add(orb); orb.add(inst); inst.add(roll);

  // 撮影スタジオの照明 (銀と黒檀への映り込み)
  { const s = new T.Scene(); s.add(new T.Mesh(new T.BoxGeometry(100, 100, 100), new T.MeshBasicMaterial({ color: 0x0d0a0b, side: T.BackSide })));
    const panel = (w, h, x, y, z, c, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    panel(90, 13, 0, 40, 22, 0xfff6ea, 9); panel(80, 5, 0, 8, 48, 0xffffff, 2.2); panel(90, 8, 0, -38, 24, 0xffd9d2, 1.6); panel(16, 60, -46, 8, 10, 0xeaf2ff, 3); panel(16, 60, 46, 8, 10, 0xfff0e0, 3); panel(90, 30, 0, 20, -45, 0x8c2a40, .8);
    const pm = new T.PMREMGenerator(R3); scene.environment = pm.fromScene(s, .015).texture; }
  const sun = new T.DirectionalLight(0xfff4e6, 2.6); sun.position.set(230, 430, 760); sun.target.position.set(335, 0, 0); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -520, right: 520, top: 330, bottom: -330, near: 100, far: 1900 }); sun.shadow.mapSize.set(2048, 1024); sun.shadow.radius = 4.5; sun.shadow.blurSamples = 13; sun.shadow.bias = -.0006; sun.shadow.normalBias = .4;
  scene.add(sun, sun.target, new T.HemisphereLight(0xffece6, 0x5a1a2a, .9));

  // 手描きのテクスチャ: 木目と布
  const tex = (w, h, f, rx = 1, ry = 1, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const grain = (base, dark, light, n) => (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { const y = rnd() * h, L = w * (.08 + rnd() * .5), x = rnd() * w; g.strokeStyle = rnd() < .55 ? dark : light; g.globalAlpha = .06 + rnd() * .22; g.lineWidth = .4 + rnd() * 1.5; for (const o of [0, -w]) { g.beginPath(); g.moveTo(x + o, y); g.bezierCurveTo(x + o + L * .3, y + rnd() * 5 - 2.5, x + o + L * .6, y + rnd() * 5 - 2.5, x + o + L, y); g.stroke(); } } g.globalAlpha = 1; };
  const bumpT = tex(1024, 512, grain('#808080', '#404040', '#b0b0b0', 1500), 1, 1, false);
  const wood = new T.MeshPhysicalMaterial({ map: tex(1024, 512, grain('#1d1411', '#070403', '#4a2f24', 1500)), bumpMap: bumpT, bumpScale: .25, roughness: .4, clearcoat: .25, clearcoatRoughness: .25, envMapIntensity: .5, side: T.DoubleSide });
  const ebon = new T.MeshPhysicalMaterial({ color: 0x0a0a0b, roughness: .22, clearcoat: .6, clearcoatRoughness: .12, side: T.DoubleSide });
  const silver = new T.MeshStandardMaterial({ color: 0xebe6dc, metalness: 1, roughness: .27, envMapIntensity: 1.35, side: T.DoubleSide });
  const cork = new T.MeshStandardMaterial({ color: 0xd9b98a, roughness: .9 }), cane = new T.MeshStandardMaterial({ color: 0xe0c07a, roughness: .55 }), hole = new T.MeshBasicMaterial({ color: 0x020101 }), cutW = new T.MeshStandardMaterial({ color: 0x1c110c, roughness: .8, envMapIntensity: .6 }), rimW = new T.MeshStandardMaterial({ color: 0x191311, roughness: .55, envMapIntensity: .7, side: T.DoubleSide });

  // 部品の名札。p = どの部品か (キィの部品は key() が付ける名前が優先)、t = 種類 (pad・cork・spring・rod)
  const KEYS = ['ring2', 'ring1', 'kB', 'kCs', 'kG', 'kFs', 'tr1', 'tr2', 'tr3', 'tr4', 'reg', 'thumb', 'rings', 'trE', 'rD', 'rE', 'rEb', 'rFs', 'lEb', 'lD', 'lE', 'lFs'], pivots = [];
  let at0 = 'mp'; const as = (p, f) => (...a) => { const o = at0; at0 = p; const q = f(...a); at0 = o; return q; };
  const add = (geo, mat, par = roll, shadow = true) => { const m = new T.Mesh(geo, mat); m.userData.p = at0; m.castShadow = m.receiveShadow = shadow; par.add(m); return m; };
  // x 軸まわりの回転体。角を少し丸めるため点は呼び出し側で細かく置く
  const lathe = (p, mat, seg = 96) => { const g = new T.LatheGeometry(p.map(([x, r]) => new T.Vector2(r, x)), seg); g.rotateZ(-Math.PI / 2); const a = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < a.count; i++) u.setXY(i, a.getX(i) / 190, u.getX(i) * 1); return add(g, mat); };
  const ring = (x, w, r) => lathe([[x, r - 1.5], [x, r - .35], [x + .35, r], [x + w - .35, r], [x + w, r - .35], [x + w, r - 1.5]], silver);
  const spline = (pts, n = 40) => new T.SplineCurve(pts.map(p => new T.Vector2(...p))).getPoints(n).map(v => [v.x, v.y]);

  // 管体の外形
  const LB = [[330, 14.3], [333.7, 14.3], [333.8, 14.72], [350, 14.74], [395, 14.7], [430, 14.65], [480, 14.65], [510, 14.8], [530, 15.1], [545, 15.45], [560, 15.95], [566, 16.15], [568.4, 16]]; // 下管の外形 (写真の輪郭から)
  const RO = x => { if (x <= 330) return 14.3; for (let i = 1; i < LB.length; i++) if (x <= LB[i][0]) { const [a, p] = LB[i - 1], [b, q] = LB[i]; return p + (q - p) * (x - a) / (b - a); } return 16; };
  { const g = lathe([[0, 0], ...spline([[0, 7.2], [12, 8.6], [36, 11.4], [58, 12.7], [70, 13.2], [74, 13.3]])], ebon).geometry, a = g.attributes.position, tb = x => x > 70 ? 99 : 9.6 + x * .012 - 1.1 * Math.max(0, 1 - x / 17.5) ** 2;
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), R = Math.hypot(a.getY(i), a.getZ(i)), z = a.getZ(i) * (a.getZ(i) < 0 && x < 70 ? Math.max(1, tb(x) / Math.sqrt(Math.max(4, R * R - 38.4))) : 1), top = -6.6 + 20 * Math.pow(Math.max(0, Math.min(1, x / 38)), .85); a.setZ(i, Math.max(-tb(x), x < 38 ? Math.min(z, top) : z)); } g.computeVertexNormals();
    const P = [], I = [], n = 40; for (let i = 0; i <= n; i++) { const x = 1.6 + 31.4 * i / n, w = Math.min(5.2 - 1.2 * i / n, 4.2 * Math.sqrt(Math.max(0, 1 - ((x - 29) / 4) ** 2)) + (x < 29 ? 9 : 0)); P.push(x, -w, -tb(x) - .03, x, w, -tb(x) - .03); if (i) I.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1); }
    const q = new T.BufferGeometry(), k = hole.clone(); k.side = T.DoubleSide; q.setAttribute('position', new T.Float32BufferAttribute(P, 3)); q.setIndex(I); add(q, k, roll, false); }
  // つなぎ目の差し込み部とコルク、内径。組んだ姿では隠れていて、鑑賞モードで隣の部品を外すと見える。内径の両端はノギスの値、差し込みの長さと太さは一般的な寸法からの仮の値
  const jc = cork.clone(); jc.side = T.DoubleSide; const wrapC = (a, b, q) => { lathe([[a, q - .5], [a + .3, q - .05], [a + .9, q], [b - .9, q], [b - .3, q - .05], [b, q - .5]], jc).userData.t = 'cork'; };
  lathe([[73.9, 13.2], [73.9, 11.1], [90.4, 11.1], [90.8, 10.8], [90.8, 7.4], [50, 7]], ebon); lathe([[50, 7.1], [50, 0]], hole, 32); wrapC(76.5, 88.5, 11.35); at0 = 'reed';
  { const g = new T.BoxGeometry(68, 12.5, 2.8, 24, 1, 1), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i) + 34; a.setY(i, a.getY(i) * (1.02 - x * .002)); if (a.getZ(i) < 0) a.setZ(i, x < 32 ? -.2 - x * .065 : -2.4); } g.computeVertexNormals(); add(g, cane).position.set(35, 0, -10.6); }
  at0 = 'lig'; lathe([[40, 13.1], [40, 14], [41, 14.4], [46, 14.2], [47, 13.7], [56, 13.8], [57, 14.4], [62, 14.6], [63, 14.2], [63, 13.2]], silver);
  for (const x of [44, 59]) { const c = add(new T.CylinderGeometry(1.5, 1.5, 34, 20), silver); c.position.set(x, 0, -13.5); const k = add(new T.CylinderGeometry(3.2, 3.2, 5, 14), silver); k.position.set(x, -17, -13.5); }
  at0 = 'barrel';
  // バレル (現物の写真 5764aa02・50ac8245・689e315e から、2026-12-27)。全長 65 mm。上の輪のすぐ下がいちばん細く、下から 3 分の 1 あたりでいちばんふくらみ、下の輪へ少しすぼまる。太さは上管の径 (14.3) との比で合わせた。音の計算は変えていない
  const BP = [[78.8, 13.7], [82, 13.75], [86, 13.9], [94, 14.25], [102, 14.72], [110, 15.14], [118, 15.33], [126, 15.12], [130.6, 14.88]], BR = x => { let i = 1; while (i < BP.length - 1 && x > BP[i][0]) i++; const [a, p] = BP[i - 1], [b, q] = BP[i]; return p + (q - p) * (x - a) / (b - a); };
  // 金属の輪。3 か所とも同じ形: 縁に細い返し、わずかにくぼんだ帯 2 本、その間に丸い山。x0 = 上の端、d = 細くする量
  const band = (x0, d, r0, k = 1) => { const h = [[0, 15.6], [.1, 15.72], [.3, 15.72], [.42, 15.6], [.8, 15.46], [1.4, 15.4], [2, 15.46], [2.38, 15.55], [2.46, 15.5], [2.5, 15.3], [2.68, 15.3], [2.74, 15.52], [2.9, 15.72], [3.12, 15.87], [3.35, 15.95], [3.55, 15.97]].map(([x, r]) => [x, r - d]); h.unshift([0, r0]); lathe([...h, ...h.slice(0, -1).reverse().map(([x, r]) => [7.1 - x, r])].map(([x, r]) => [x0 + x * k, r]), silver); };
  lathe([[137.3, 13.2], [137.3, 11.4], [119.6, 11.4], [119.6, 7.33], [91, 7.6], [91, 11.4], [72.45, 11.4]], wood); lathe([[72.45, 11.4], [72.45, 13.2], [78.8, 13.2], ...spline(BP, 80), [130.6, 13.2], [137.3, 13.2]], wood); band(72.3, 1.62, 12.9); band(130.2, .8, 13);
  // 上管の彫り込み (RC Prestige の現物を分解した写真から)。トリルキィの軸の下に丸く平らな座ぐりが 3 つ、下 2 本の板ばねの先に細い溝が 2 本。
  // t = 横へのずれ (トリルキィの向き TP が基準)、返す値 = 底の高さ (管の中心から)。深さは目測
  const TP = -85, TA = TP * Math.PI / 180; at0 = 'up'; lathe([[137.5, 13.6], [137.5, 11.1], [120.5, 11.1], [120.2, 10.8], [120.2, 7.33], [235, 7.28], [350.2, 7.2], [350.2, 10.9], [349.9, 11.2], [330.4, 11.2], [330.4, 13.1]], wood); wrapC(123, 134.5, 11.35); wrapC(333, 346.5, 11.36);
  const pit = (x, t, c, tc, r, d) => { const q = Math.hypot(x - c, t - tc); if (q > r) return 99; const a = Math.asin(tc / 14.3), f = (d - t * Math.sin(a)) / Math.cos(a), top = Math.sqrt(14.3 ** 2 - t * t); return q < r - .6 ? f : Math.min(top, f + (top - f) * (q - r + .6) / .6); };
  const groove = (x, t, x0, x1, tc, w, d) => { const q = t - tc; if (Math.abs(q) >= w) return 99; const e = Math.sqrt(w * w - q * q); return x > x0 + w - e && x < x1 - w + e ? d : 99; };
  const dent = (x, t) => Math.min(pit(x, t, 258.6, 3.6, 5.5, 13.2), pit(x, t, 281.4, 2.4, 5, 13.5), pit(x, t, 310.6, 1.6, 3.6, 13.5), groove(x, t, 277.6, 302.2, -.5, 1.1, 13), groove(x, t, 306, 330, -3.5, 1.1, 13),
    pit(x, t, 296.7, -4.2, 1.45, 13.1)); // いちばん下のトリルの、板ばねの留めねじの頭が管に当たらないための逃げ
  // G キィ (正面、φ -4) とレジスターキィ (裏、φ 180) の板ばねの溝。claw = 薬指の C♯ キィ (φ 58.8) の、針ばねの爪が管に当たらないための丸い逃げ。中心がもう一段深い
  const slot = (x, t) => Math.abs(t) < 1.1 && x > 210.9 - Math.sqrt(1.21 - t * t) + 1.1 && x < 225.7 ? 13.2 : 99, claw = (x, t) => Math.min(pit(x, t, 280.3, 0, 1.75, 13.75), pit(x, t, 280.3, 0, 1, 13.15)), slotR = (x, t) => groove(x, t, 205.2, 218.7, 0, 1.1, 13.2);
  { const xs = [150, 200, 240]; const fine = (a, b, d) => { for (let x = a; x < b; x += d) xs.push(x); }; fine(204.9, 206.7, .2); fine(210.6, 212.4, .2); fine(213, 217, 1.5); fine(217, 219.2, .2); fine(221, 225, 1.5); xs.push(225.68, 225.72);
    fine(252.8, 264.4, .2); fine(276.1, 286.7, .2); fine(289, 295, 2); fine(295, 298.4, .2); xs.push(299.5); fine(300.9, 302.6, .2); fine(305.8, 314.6, .2); fine(316, 323.9, 1.5);
    const g = lathe([[137.3, 13], [137.3, 13.7], [138.1, 14.15], [139.5, 14.3], ...xs.sort((a, b) => a - b).map(x => [x, 14.3]), [330.4, 14.3], [330.4, 13]], wood, 384).geometry, p = g.attributes.position, S = Math.sin(TA), C = Math.cos(TA);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = y * S + z * C, t = y * C - z * S, f = up > 0 ? dent(x, t) : 99; if (up > f) { p.setY(i, S * f + C * t); p.setZ(i, C * f - S * t); }
      for (const [d, fn] of [[-4, slot], [58.8, claw], [180, slotR]]) { const a = d * Math.PI / 180, S2 = Math.sin(a), C2 = Math.cos(a), u2 = y * S2 + z * C2, t2 = y * C2 - z * S2, f2 = u2 > 0 ? fn(x, t2) : 99; if (u2 > f2) { p.setY(i, S2 * f2 + C2 * t2); p.setZ(i, C2 * f2 - S2 * t2); } } }
    g.computeVertexNormals(); }
  at0 = 'low'; lathe([[330, 13.1], [330, 11.4], [350.4, 11.4], [350.4, 7.2], [440, 7.3], [500, 7.7], [529.6, 8.2]], wood); wrapC(573, 586, 13.4);
  // 下管の彫り込み (現物の写真から): 左手小指の支点の小板のわきのえぐれ 2 つ、左手 E♭ の針ばね受けが入る浅い丸、右手 E キィの針ばねの溝 (3 段に細くなる)。返す値 = 深さ。s = 中心からの弧の長さ
  const cutL = (x, f) => { const s = d => (f - d) * Math.PI / 180 * 14.7, a = s(47), b = Math.abs(s(0)), box = (x0, x1, w, d, r) => { const u = Math.max(x0 + r - x, x - x1 + r, 0), v = Math.max(b - w + r, 0); return Math.hypot(u, v) < r ? d : 0; }, bowl = (c, r) => { const q = Math.hypot(x - c, a * 1.4) / r; return a > 0 && q < 1 ? 3 * (1 - q ** 1.6) : 0; };
    return Math.max(bowl(389, 7.4), bowl(401.2, 5.8), Math.min(.8, Math.max(0, (2.25 - Math.hypot(x - 432.4, s(38.5))) * 1.8)), box(481, 486.4, 1.75, 1.5, .6), box(486, 499.4, 1, 1.3, .4), box(499, 509, .5, 1.1, .4)); };
  { const xs = LB.map(q => q[0]).slice(0, -1); for (const [a, b, d] of [[381, 408, .3], [429.8, 435, .15], [480.6, 487, .15], [488, 498, 1], [498.6, 500, .15], [501, 508, 1], [508.4, 509.4, .15]]) for (let x = a; x < b; x += d) xs.push(x);
    const g = lathe([[330, 13], ...[...new Set(xs)].sort((a, b) => a - b).map(x => [x, RO(x)]), LB[LB.length - 1], [569.4, 15.2], [569.4, 13]], wood, 480).geometry, q = g.attributes.position;
    for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i), z = q.getZ(i), r = Math.hypot(y, z); if (x < 380 || x > 510 || r < 14) continue; const d = cutL(x, Math.atan2(y, z) * 180 / Math.PI); if (d) { q.setY(i, y * (1 - d / r)); q.setZ(i, z * (1 - d / r)); } } g.computeVertexNormals(); }
  // つなぎ目の輪は 1 つ: 縁に細い返し、わずかにくぼんだ帯 2 本、その間に両脇を溝で切った丸い山 (写真 a5dd6ecb, 519706c1)。上下の木は輪までまっすぐで、輪は上管の木から 0.3〜0.9 mm 出るだけ (ユーザーの指摘 2026-12-27)
  { const h = [[0, 14], [0, 15.6], [.1, 15.72], [.3, 15.72], [.42, 15.6], [.8, 15.46], [1.4, 15.4], [2, 15.46], [2.38, 15.55], [2.46, 15.5], [2.5, 15.3], [2.68, 15.3], [2.74, 15.52], [2.9, 15.72], [3.12, 15.87], [3.35, 15.95], [3.55, 15.97]]; lathe([...h, ...h.slice(0, -1).reverse().map(([x, r]) => [7.1 - x, r])].map(([x, r]) => [326.8 + x, r > 15 ? r - .75 : r]), silver); }
  // 金色の刻印。架空の図柄 (管の中の定在波 3 本と文字)。実在のメーカーのロゴは使わない
  let bellMark;
  { const W = 1300, H = 1602, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const txt = (s, y, size, w, font) => { g.save(); g.translate(W / 2, y); g.font = font.replace('{}', size); g.scale(w / g.measureText(s).width, 1); g.fillText(s, 0, 0); g.restore(); };
    [1, 3, 5].forEach((n, k) => { for (const q of [1, -1]) { g.lineWidth = 15 - k * 2; g.beginPath(); for (let i = 0; i <= 160; i++) { const u = i / 160, x = 250 + 800 * u, y = 330 + k * 190 + q * (78 - k * 12) * Math.cos(n * Math.PI * u / 2); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); } });
    g.lineWidth = 16; for (const x of [205, 1095]) { g.beginPath(); g.moveTo(x, 240); g.lineTo(x, 790); g.stroke(); }
    txt('VClarinet', 985, 215, 1010, '{}px Georgia, "Times New Roman", serif'); g.lineWidth = 9; g.beginPath(); g.moveTo(420, 1125); g.lineTo(880, 1125); g.stroke(); txt('PHYSICAL MODEL', 1225, 92, 830, 'bold {}px Arial, Helvetica, sans-serif');
    const tx = new T.CanvasTexture(c); tx.anisotropy = 8;
    const RO0 = RO; const patch = (x0, x1, a0, u0, u1, mat, RO = RO0) => { const nx = 40, na = 64, p = [], uv = [], ix = [], R = RO(x0) + .75 * (RO(x1) - RO(x0));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= na; j++) { const x = x0 + (x1 - x0) * i / nx, a = a0 * Math.PI / 180 + (u0 + (u1 - u0) * j / na) / R, r = RO(x) + .03; p.push(x, r * Math.sin(a), r * Math.cos(a)); uv.push(j / na, 1 - i / nx); if (i < nx && j < na) { const k = i * (na + 1) + j; ix.push(k, k + 1, k + na + 1, k + 1, k + na + 2, k + na + 1); } }
      const G = new T.BufferGeometry(); G.setAttribute('position', new T.Float32BufferAttribute(p, 3)); G.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); G.setIndex(ix); G.computeVertexNormals(); add(G, mat).castShadow = false; };
    const gilt = o => new T.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: T.DoubleSide, ...o });
    patch(516.26, 540.53, 4.1, -10.6, 10.03, gilt({ color: 0xd9b25a, metalness: .55, roughness: .42, alphaMap: tx }));
    // 上管にも同じ刻印がある。金色は落ちて、彫りだけが薄く残っている (写真 v3 = 上管の正面)
    at0 = 'up'; patch(153.26, 177.53, 3.6, -10.6, 10.03, gilt({ color: 0x9a8b78, metalness: 0, roughness: .8, alphaMap: tx, opacity: .3 }));
    // バレルの刻印も同じ図柄で、金色の無い彫りだけ (写真 5764aa02。楕円の中心は上の端から約 21 mm)
    at0 = 'barrel'; patch(82.8, 107.07, 0, -10.6, 10.03, gilt({ color: 0xa89a88, metalness: 0, roughness: .6, alphaMap: tx, opacity: .42 }), BR);
    // ベルの刻印は細い金色 (写真 6b790991。楕円の中心はベルの端から約 37 mm)
    at0 = 'up'; bellMark = R => patch(595.8, 620.07, 0, -10.6, 10.03, gilt({ color: 0xcda45c, metalness: .5, roughness: .45, alphaMap: tx, opacity: .75 }), R);
    // 上管の銘板: 角の丸い銀の板に、架空の頭文字と波
    { const c = document.createElement('canvas'), K = 60; c.width = 18 * K; c.height = 12 * K; const g = c.getContext('2d'); g.scale(K, K); g.lineCap = g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const box = (d, r) => { g.beginPath(); g.roundRect(3.6 + d, 2.4 + d, 10.8 - 2 * d, 7.2 - 2 * d, r); }; box(0, 1.6); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = g.fillStyle = '#15100c'; g.lineWidth = .24; g.stroke(); box(.65, 1.1); g.lineWidth = .12; g.stroke();
      g.font = 'bold 3.3px Georgia, "Times New Roman", serif'; g.fillText('VC', 9, 5.35); g.lineWidth = .2; g.beginPath(); for (let i = 0; i <= 80; i++) { const x = 5.6 + 6.8 * i / 80, y = 7.85 + .42 * Math.sin(i / 80 * Math.PI * 6) * Math.sin(i / 80 * Math.PI); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      const px = new T.CanvasTexture(c); px.anisotropy = 8; px.colorSpace = T.SRGBColorSpace; patch(181.3, 193.3, 0, -9, 9, gilt({ color: 0xcfc3a6, metalness: .75, roughness: .45, map: px })); } }
  // ベル (現物の写真 10 枚から、2026-12-27。立てた写真 8921b6ea と真横 6b790991 で実寸を計算)。BL = 上の端の x、全長 106.6 mm。[端からの距離, 半径]
  at0 = 'bell'; const BL = 569.6, sh = P => P.map(([s, r]) => [BL + s, r]), BO = [[8.9, 16.15], [22, 17], [35.4, 18.2], [48.7, 19.7], [62.3, 21.6], [75.2, 23.7], [84.2, 25.9], [89.5, 27.9], [95, 31.2], [99, 34.8], [101.3, 37.6]];
  const bellR = x => { const s = x - BL; let i = 1; while (i < BO.length - 1 && s > BO[i][0]) i++; const [a, p] = BO[i - 1], [b, q] = BO[i]; return p + (q - p) * (s - a) / (b - a); };
  // 内側: 差し込み口の奥に段があり、段を越えるといったん少しふくらんでから (ユーザーの説明と写真 ef7d5082)、朝顔へ広がる。口の縁は外へ丸く折り返す
  lathe(sh([[.2, 13.5], [.2, 15], [8.9, 15], ...spline(BO, 90), [101.4, 38.7], [106.4, 38.7], ...spline([[106.4, 38.7], [106.6, 37.3], [106.35, 35.4], [105.3, 33.5], [103, 32.1], [99, 30.6], [94, 28.4], [87, 24.8], [75, 20], [62, 16.6], [50, 14.4], [41, 13], [34, 12.4], [28, 12.55], [24, 12.1], [21.6, 11.1], [20.7, 10.8]], 110), [20.5, 10.8], [20.5, 13.5]]), wood, 128);
  lathe(sh([[.2, 13.5], [20.5, 13.5]]), wood, 64); at0 = 'low'; lathe(sh([[-.2, 14.8], [-.2, 13.2], [19.9, 13.2], [20.2, 12.9], [20.2, 10.3], [0, 9.4], [-40, 8.2]]), wood, 64); at0 = 'bell'; // 差し込まれた下管の端
  band(BL, -.73, 14, 9 / 7.1); // ベルの輪は、ほかの輪より幅が広い (約 9 mm)
  bellMark(bellR);
  const brass = silver.clone(); brass.color = new T.Color(0xd8cda6); brass.roughness = .36; lathe(sh([[101.2, 37.4], [101.1, 39.2], ...spline([[101.1, 39.2], [101.7, 40.2], [103, 40.7], [104.6, 40.55], [105.8, 39.9], [106.45, 38.95]], 24), [106.5, 38.65], [105, 38.6]]), brass, 128); // 口の輪は、現物では黄みがかっている

  // ---- キィ。配置は RC Prestige と R13 の写真から読み取り、孔の位置は実測表に合わせた ----
  at0 = 'post';
  // φ: 0 = 手前、正 = 上 (奏者の左手側)、負 = 奏者の右手側。h = 管の表面からの高さ
  const V = (...a) => new T.Vector3(...a), pol = (x, phi, h) => { const a = phi * Math.PI / 180, r = RO(x) + h; return V(x, r * Math.sin(a), r * Math.cos(a)); };
  const at = (x, phi, par) => { const g = new T.Group(); g.position.x = x; g.rotation.x = -phi * Math.PI / 180; par.add(g); return g; }; // 局所 +z = 外向き
  const lz = (p, mat, par, seg = 40) => { const g = new T.LatheGeometry(p.map(([r, z]) => new T.Vector2(r, z)), seg); g.rotateX(Math.PI / 2); return add(g, mat, par); };
  const cyl = (a, b, r, par, mat = silver) => { const m = add(new T.CylinderGeometry(r, r, a.distanceTo(b), 18), mat, par); m.position.copy(a).add(b).multiplyScalar(.5); const d = b.clone().sub(a).normalize(); m.quaternion.setFromUnitVectors(V(0, 1, 0), d); if (par === roll) Object.assign(m.userData, { t: 'rod', d }); return m; };
  // 丸い座と玉のついた支柱
  // ポスト: 小さな台座からラッパ形にすぼまり、球の下に細い輪が付く (写真 ea7a5a91)
  const post = (x, phi, h) => { const g = at(x, phi, roll), R = RO(x), n = Math.min(1.35, h - 2.45); lz([[0, R - 1], [2.4, R - 1], [2.4, R + .1], [2.25, R + .22], [1.75, R + n * .35], [1.35, R + n * .65], [1.1, R + n], [1.08, R + h - 2.35], [1.15, R + h - 2.15], [1.5, R + h - 2.05], [1.55, R + h - 1.92], [1.5, R + h - 1.78], [1.2, R + h - 1.7], [0, R + h - 1.4]], silver, g, 28); add(new T.SphereGeometry(2.15, 24, 16), silver, g).position.z = R + h; };
  // 平たい棒: 点列に沿って幅 w(u) と厚み t を持ち、面はいつも管の外を向く。端は丸める
  const bar = (P, w, t, par, sq = .85, blunt = false, mat = silver) => {
    const c = new T.CatmullRomCurve3(P, false, 'centripetal'), L = c.getLength(), n = Math.max(24, Math.round(L / .9)), M = 18, pos = [], ix = [], wf = typeof w === 'function' ? w : () => w;
    for (let i = 0; i <= n; i++) {
      const u = .5 - .5 * Math.cos(Math.PI * i / n), p = c.getPointAt(u), tg = c.getTangentAt(u), N = V(0, p.y, p.z).normalize(); N.addScaledVector(tg, -N.dot(tg)).normalize(); const B = V().crossVectors(tg, N), ww = wf(u), th = typeof t === 'function' ? t(u) : t, d = Math.min(u, 1 - u) * L, e = !blunt && d < ww ? Math.sqrt(Math.max(0, 1 - (1 - d / ww) ** 2)) : 1, tt = th * Math.min(1, .25 + e);
      for (let k = 0; k < M; k++) { const a = k / M * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), q = p.clone().addScaledVector(B, ww * e * Math.sign(ca) * Math.abs(ca) ** (sq < .85 ? .5 : .75)).addScaledVector(N, (i === 0 || i === n ? 0 : tt) * Math.sign(sa) * Math.abs(sa) ** sq); pos.push(q.x, q.y, q.z); }
      if (i) for (let k = 0; k < M; k++) { const a = (i - 1) * M + k, b = (i - 1) * M + (k + 1) % M; ix.push(a, a + M, b, b, a + M, b + M); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, par);
  };
  // 触れ板と腕: 上の面は丸くふくらみ、側面は平らで縁が立ち、裏は平ら。w = 半幅、e = 縁の半厚、c = ふくらみ。どれも (管に沿った位置 x, 弧長の割合 u) の関数
  const leaf = (P, w, e, c, par, mat = silver, up = null, round = false, join = false, cut = null) => { // cut = 裏の面の点を動かす関数 (ポストをよける溝など)。 join = 根元の断面を slab の棒とそろえる。 round = かまぼこ型 (裏は平らで、側面から外側へ半円につながる)
    const cv = new T.CatmullRomCurve3(P, false, 'centripetal'), n = cut ? 200 : 90, S = [];
    for (let i = 0; i <= n; i++) { const u = .5 - .5 * Math.cos(Math.PI * i / n), p = cv.getPointAt(u), t = cv.getTangentAt(u), N = V(0, p.y, p.z).normalize(); if (up) (typeof up === 'function' ? up(N, p) : N.lerp(up, 1 - ss(.08, .35, u))).normalize(); if (up && up.even) t.set(1, 0, 0); N.addScaledVector(t, -N.dot(t)).normalize(); const B = V().crossVectors(t, N), W = Math.max(.02, w(p.x, u)), E = e(p.x, u), C = c(p.x, u) * Math.min(1, W), J = join ? 1 - ss(.02, .3, u) : 0, b = round ? 0 : Math.min(.35, W * .3) * (1 - .97 * J), pt = (q, h) => p.clone().addScaledVector(B, q).addScaledVector(N, h).toArray(), top = []; 
      for (let k = 0; k <= 14; k++) { const q = 1 - k / 7; top.push(round ? pt(W * Math.cos(k * Math.PI / 14), E + C * Math.sin(k * Math.PI / 14)) : pt(q * (W - b), E + C * ((1 - q * q) * (1 - J) + Math.min(1, (1 - Math.abs(q)) / .85) * J))); }
      S.push([[pt(W, -E), pt(W, E - b)], [pt(W, E - b), pt(W - b * .3, E - b * .3), pt(W - b, E)], top, [pt(b - W, E), pt(b * .3 - W, E - b * .3), pt(-W, E - b)], [pt(-W, E - b), pt(-W, -E)], cut ? Array.from({ length: 25 }, (_, i) => cut(pt(W * (i / 12 - 1), -E))) : [pt(-W, -E), pt(W, -E)]]); }
    const pos = [], ix = []; for (let f = 0; f < 6; f++) { const o = pos.length / 3, m = S[0][f].length; S.forEach((r, i) => { r[f].forEach(v => pos.push(...v)); if (i) for (let k = 1; k < m; k++) { const q = o + i * m + k; ix.push(q - m - 1, q - 1, q - m, q - m, q - 1, q); } }); }
    for (const r of [S[0], S[n]]) { const l = [...r[0], ...r[2], ...r[4]], o = pos.length / 3; l.forEach(v => pos.push(...v)); for (let k = 1; k < l.length - 1; k++) r === S[n] ? ix.push(o, o + k + 1, o + k) : ix.push(o, o + k, o + k + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, par); };
  // 稜のある腕: 断面は、平らな側面の上に切妻屋根をのせた形。稜は端で鋭くとがる。w = 半幅、e = 側面の半分の高さ、c = 屋根の高さ (どれも弧長の割合 u の関数)
  const gable = (P, w, e, c, par, mat = silver) => {
    const cv = new T.CatmullRomCurve3(P, false, 'centripetal'), n = 60, S = [];
    for (let i = 0; i <= n; i++) { const u = i / n, p = cv.getPointAt(u), t = cv.getTangentAt(u), N = V(0, p.y, p.z).normalize(); N.addScaledVector(t, -N.dot(t)).normalize(); const B = V().crossVectors(t, N), W = w(u), E = e(u), pt = (q, h) => p.clone().addScaledVector(B, q).addScaledVector(N, h).toArray(), a = pt(W, -E), b = pt(W, E), k = pt(W * .15, E + c(u)), k2 = pt(-W * .15, E + c(u)), d = pt(-W, E), f = pt(-W, -E); S.push([[a, b], [b, k], [k, k2], [k2, d], [d, f], [f, a]]); }
    const pos = [], ix = []; for (let f = 0; f < 6; f++) { const o = pos.length / 3; S.forEach((r, i) => { r[f].forEach(v => pos.push(...v)); if (i) { const q = o + i * 2 + 1; ix.push(q - 3, q - 1, q - 2, q - 2, q - 1, q); } }); }
    for (const r of [S[0], S[n]]) { const l = r.map(v => v[0]), o = pos.length / 3; l.forEach(v => pos.push(...v)); for (let k = 1; k < 5; k++) ix.push(o, o + k, o + k + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, par); };
  // 横顔を写真から写し取った腕。断面は gable と同じ切妻。稜と肩はなめらかな曲線、下の縁は折れ線 (切れ込みや段の角が立つ)
  const profile = (x, phi, h, L, par, mat = silver) => {
    const O = pol(x, phi, h), U = V().subVectors(pol(x, phi + 1, h), pol(x, phi - 1, h)).normalize(), N = V(0, O.y, O.z).normalize(), X = V(L[0][0][0] > L[L.length - 1][0][0] ? -1 : 1, 0, 0), m = 8, S = [];
    const cr = i => new T.CatmullRomCurve3(L.map(l => V(l[i][0], l[i][1], 0)), false, 'centripetal'), top = cr(0), sh = cr(1), M = L.length - 1;
    const pt = (c, q) => O.clone().addScaledVector(U, c.x).addScaledVector(N, c.y).addScaledVector(X, q).toArray();
    for (let i = 0; i <= M * m; i++) { const t = i / (M * m), a = Math.min(M - 1, Math.floor(i / m)), f = i / m - a, mix = g => g(L[a]) + (g(L[a + 1]) - g(L[a])) * f, W = mix(l => l[3]), tw = mix(l => l[4] === undefined ? .15 : l[4]), r = top.getPoint(t), c = sh.getPoint(t), b = V(mix(l => l[2][0]), mix(l => l[2][1]), 0); S.push([pt(b, W), pt(c, W), pt(r, W * tw), pt(r, -W * tw), pt(c, -W), pt(b, -W)]); }
    const pos = [], ix = [];
    for (let f = 0; f < 5; f++) { const o = pos.length / 3; S.forEach((r, i) => { pos.push(...r[f], ...r[f + 1]); if (i) { const q = o + i * 2 + 1; ix.push(q - 3, q - 1, q - 2, q - 2, q - 1, q); } }); }
    for (let i = 1; i < S.length; i++) { const o = pos.length / 3; pos.push(...S[i - 1][5], ...S[i - 1][0], ...S[i][5], ...S[i][0]); ix.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    for (const r of [S[0], S[S.length - 1]]) { const o = pos.length / 3; r.forEach(v => pos.push(...v)); for (let k = 1; k < 5; k++) ix.push(o, o + k, o + k + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, par); };
  // 管に沿って伸びるキィ (G) の本体。u = 支点からの管に沿った距離、v = 支点からの高さ。rd = 稜、sh = 肩 (側面の上の縁)、bt = 下の縁、hw = 半幅、dm = 上面の丸み (0 = 切妻、1 = 丸いふくらみ)、cut = [[u0, u1, 平らに落とす高さ]]、md = 真ん中の横へのずれ、org = 支点を直に渡すとき (phi は面の向きだけになる)
  const sq = (G, w) => { const o = { ...G }; for (const n of ['rd', 'sh', 'bt', 'hw', 'dm', 'md']) if (G[n]) o[n] = u => G[n](w(u)); return o; }; // 長さだけを縮める
  const spine = (x0, phi, h, k, { rd, sh, bt, hw, dm, cut = [], md = () => 0, org }, u0, u1, mat = silver) => {
    const q = 12, pos = [], ix = [], ends = [u0, ...cut.flatMap(c => [c[0], c[1]]), u1];
    for (let e = 1; e < ends.length; e++) {
      const a = ends[e - 1], b = ends[e], n = Math.max(6, Math.ceil((b - a) * 4)), fl = cut.find(c => c[0] === a && c[1] === b), S = [];
      for (let i = 0; i <= n; i++) { const u = a + (b - a) * (.5 - .5 * Math.cos(Math.PI * i / n)), W = Math.max(.02, hw(u)), s = sh(u), d = dm(u), pt = (t, v) => { const f = phi * Math.PI / 180, g = org ? V(x0 + u, org.y + v * Math.sin(f), org.z + v * Math.cos(f)) : pol(x0 + u, phi, h + v), w = W * t + md(u); return [g.x, g.y + w * Math.cos(f), g.z - w * Math.sin(f)]; };
        const up = t => { const z = s + (rd(u) - s) * ((1 - d) * (1 - Math.abs(t)) + d * (1 - t * t)); return pt(t, fl ? Math.min(z, fl[2]) : z); }, L = [], R2 = []; for (let j = 0; j <= q; j++) { L.push(up(j / q - 1)); R2.push(up(j / q)); }
        const c = Math.min(bt(u), s); S.push([[pt(-1, c), pt(-1, s)], L, R2, [pt(1, s), pt(1, c)], [pt(1, c), pt(-1, c)]]); }
      for (let f = 0; f < 5; f++) { const o = pos.length / 3, m = S[0][f].length; S.forEach((r, i) => { r[f].forEach(v => pos.push(...v)); if (i) for (let j = 1; j < m; j++) { const z = o + i * m + j; ix.push(z - m - 1, z - 1, z - m, z - m, z - 1, z); } }); }
      for (const r of [S[0], S[n]]) { const l = [r[0][0], ...r[1], ...r[2].slice(1), r[3][1]], o = pos.length / 3; l.forEach(v => pos.push(...v)); for (let j = 1; j < l.length - 1; j++) ix.push(o, o + j, o + j + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, k.g); };
  // 筒をまたぐ付け根。稜は筒の向こう側へ少し突き出してとがる
  const over = ([x, f, h], to) => { const d = Math.sign(f - to) || 1; return [[x, f + d * 9, h - .9], [x, f + d * 4.5, h + 1.1], [x, f - d * 3, h + 1.9]].map(q => pol(...q)); };
  const via = T2 => x => { if (x <= T2[0][0]) return T2[0][1]; for (let i = 1; i < T2.length; i++) if (x <= T2[i][0]) { const [a, p] = T2[i - 1], [b, q] = T2[i], u = (x - a) / (b - a); return p + (q - p) * u; } return T2[T2.length - 1][1]; };
  const smooth = T2 => { const f = spline(T2, 120); return via(f); };
  const ss = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const spoon = (bw, tw, a, b = a + .3) => u => bw + (tw - bw) * ss(a, b, u);   // 棒の先がさじ形に広がる
  const i1 = HOLES.findIndex(h => h[0] === 1), i2 = HOLES.findIndex(h => h[0] === 2), H = {}, B = Object.fromEntries(HOLES.map(h => [h[0], h[0] === 9 ? [9, h[1] - 1.1, ...h.slice(2)] : h])) /* 孔 9 は現物の位置 (絵だけ) */, glows = {}, rings = [], levers = [], follow = [];
  const glow = (id, g, z, r) => { const m = add(new T.CircleGeometry(r, 32), new T.MeshBasicMaterial({ color: 0x7ff5df, transparent: true, opacity: 0, toneMapped: false }), g, false); m.position.z = z; glows[id] = m; };
  // 動く部品。軸の 1 点と向きを決め、その中には管の座標のまま部品を置く
  const key = (c, ax) => { const piv = new T.Group(), g = new T.Group(); piv.position.copy(c); g.position.copy(c).negate(); piv.add(g); roll.add(piv); piv.userData.k = KEYS[pivots.length]; pivots.push([c.clone(), ax.clone().normalize()]); return g.userData.key = { g, c, piv, ax: ax.normalize(), set(a) { piv.setRotationFromAxisAngle(this.ax, a); } }; };
  const hinge = (phi, h) => key(pol(300, phi, h), V(1, 0, 0));                 // 管に平行な軸
  const rocker = (x, phi, h) => { const a = phi * Math.PI / 180; return key(pol(x, phi, h), V(0, Math.cos(a), -Math.sin(a))); }; // 管を横切る軸
  // 軸の棒は先だけがねじで、反対の端はポストの玉の横にマイナス溝の頭が見える。c = 玉の中心、d = 頭の向く方向
  const heads = [], slotHead = (c, d, ang = .5) => heads.push([c.clone(), d.clone().normalize(), ang, 1.12]); // 頭は、ポストが全部できてからまとめて付ける
  // end = ねじ頭が見える端 (-1: マウスピース側、1: ベル側、2: 両端、0: なし)。芯金を通す側は分解写真とユーザーの説明による。2 は両端がピボットスクリュー
  const rod = (phi, h, x0, x1, ps = [x0, x1], r = 1.5, end = x0 < 335 ? -1 : 1) => { const a = pol(x0, phi, h), b = pol(x1, phi, h); b.y = a.y; b.z = a.z; cyl(a, b, r, roll); if (end < 0 || end > 1) slotHead(a, V(-1, 0, 0), .9); if (end > 0) slotHead(b, V(1, 0, 0)); ps.forEach(x => post(x, phi, a.clone().setX(0).length() - RO(x))); };
  // キィの筒。球より少し細く、両端は支柱の球にそのまま突き当たる (間に芯金は見えない)。x0, x1 = 支柱の位置
  const sleeve = (phi, h, x0, x1, k) => cyl(pol(x0 + 1.1, phi, h), pol(x1 - 1.1, phi, h), 1.75, k.g);
  // 孔とパッドの皿。k に付けると、孔が開くとき皿が外へ動く
  const PH = {};
  // 管の丸みに沿った黒いザグリ (孔のまわりの浅いくぼみ)
  const recess = as('tube', (x, phi, r0, r1, mat = r0 ? cutW : hole) => { const m = new T.RingGeometry(r0, r1, 56, 5), p = m.attributes.position, R = RO(x); for (let i = 0; i < p.count; i++) p.setZ(i, Math.sqrt(R * R - p.getY(i) ** 2) + .07); m.computeVertexNormals(); add(m, mat, at(x, phi, roll), false); });
  const seat = as('tube', (id, phi, dy = 0) => { recess(B[id][1], phi, B[id][2], pr(id) + .35); const [, x, b] = B[id], R = RO(x), g = at(x, phi, roll); PH[id] = phi; lz([[b, R - 3], [b, R + .7 + dy], [b + .8, R + .7 + dy], [b + 1.4, R - 1.2]], rimW, g); add(new T.CircleGeometry(b, 28), hole, g, false).position.z = R - .4; glow(id, g, R + .4, b + .5); });
  const PR = { 9: 6.25, 7: 6.6, 4: 7.6, 3: 8.4, 2: 8.5, 1: 8.7 }, pr = id => PR[id] ? PR[id] : id === 19 ? 4.85 : Math.max(5.15, B[id][2] + (B[id][2] > 5 ? 2.9 : 2.1)), cupTop = id => 4.1;
  const cup = (id, phi, k, lift, ap, dy = 0) => { // ap = 円すいの頂点の高さ (省くと低い円すい)、dy = 孔の座と皿の高さのずれ
    seat(id, phi, dy); const [, x] = B[id], R = RO(x) + dy, p = pr(id), g = at(x, phi, k.g);
    lz(ap ? [[0, R + ap], [p * .94, R + 3.15]] : [[0, R + 4.05], [p * .5, R + 3.55], [p * .94, R + 3.1]], silver, g); lz([[p * .94, R + 3.1], [p, R + 2.95], [p, R + 1.5], [p - .25, R + 1.3], [p - 1, R + 1.3]], silver, g); const q = add(new T.CylinderGeometry(p - .45, p - .7, 1, 32), cork, g); q.userData.t = 'pad'; q.rotation.x = Math.PI / 2; q.position.z = R + 1.1;
    const P = pol(x, phi, 2), out = V(0, P.y, P.z).normalize(), mv = V().crossVectors(k.ax, P.clone().sub(k.c)).dot(out), am = (lift || (B[id][2] > 5 ? 3 : 2.2)) / mv; H[id] = o => k.set(am * o); return am;
  };
  // 腕の付け根で軸を包むこぶ。[x, φ, 高さ] は軸の上の点
  const hub = ([x, phi, h], k, w = 1.3, r = 2.45) => { const g = new T.LatheGeometry([[1.7, -w - .1], [r - .3, -w], [r, -w + .3], [r, w - .3], [r - .5, w], [1.7, w + .1]].map(q => new T.Vector2(...q)), 32); g.rotateZ(-Math.PI / 2); add(g, silver, k.g).position.copy(pol(x, phi, h - .2)); };
  // 皿の中心まで伸びる腕 (先が細い)
  const armTo = (id, phi, k, P) => { hub(P[0], k); gable([...over(P[0], phi), ...P.slice(1).map(p => pol(...p)), pol(B[id][1], phi, 4)], via([[0, .35], [.12, 1.2], [.45, 1.5], [.7, 1.35], [1, .12]]), via([[0, .45], [.15, .85], [.6, .85], [1, .25]]), via([[0, .7], [.2, 1], [.7, 1], [1, .3]]), k.g); };
  // 指でふさぐ孔
  const finger = as('tube', (id, phi, ringed) => { const [, x, b] = B[id], R = RO(x), g = at(x, phi, roll); lz((id === 16 || id === 18 || id === 14) ? [[b, R - 3], [b, R + 1.5], [b + .15, R + 1.7], [b + 1, R + 1.7], [b + 1.15, R + 1.5], [b + 1.15, R - 1.4]] : (w => [[b, R - 3], [b, R + 1.56], [b + .03, R + 1.64], [b + .12, R + 1.7], [b + .2, R + 1.7], [b + w - .2, R + 1.7], [b + w - .12, R + 1.7], [b + w - .03, R + 1.64], [b + w, R + 1.56], [b + w, R - 1.4]])(id < 9 ? 1.45 : 2.1), id === 18 ? silver : ringed ? rimW : hole, g).visible = ringed; if (ringed) recess(x, phi, b, id < 9 ? b + 3.7 : b + 4.9); if (!ringed) lz([[b, R - 3], [b, R - .3], [b + .7, R + .12]], rimW, g); recess(x, phi, 0, b + .1); glow(id, g, R + .2, b); });
  const ringK = (id, phi, k, P, d = 14) => { const [, x, b] = B[id], R = RO(x), g = at(x, phi, k.g), a = b + 2.6; lz([[a, R + .8], [a, R + 2.7], [a + .25, R + 3.05], [a + .85, R + 3.2], [a + 1.45, R + 3.05], [a + 1.75, R + 2.7], [a + 1.75, R + .8], [a, R + .8]], silver, g, 56); const s = Math.sign(P[1] - phi) || 1, e = (a + 1) / (R + 2) * 180 / Math.PI; hub(P, k); gable([...over(P, phi), pol(x, phi + s * (e + d), P[2] > 6 ? 5 : 3.5), pol(x, phi + s * (e + d * .45), P[2] > 6 ? 3 : 2.4), pol(x, phi + s * e, 2)], u => via([[0, .35], [.15, 1.2], [1, 1.3]])(u) + 2.5 * ss(.68, 1, u) ** 1.3, u => .8, u => via([[0, .7], [.25, .95], [.65, .7], [1, .1]])(u), k.g); };

  // 現物どおりの輪と腕 (2026-12-27 の写真)。輪 = 上は丸く厚い縁、内側は下へ広がり、外側はほぼまっすぐ。腕 = 筒を包むこぶから稜が下り、輪の手前で平らになって広がる。ri, ro = 輪の内・外の半径、fl = 輪に付く所の半幅
  const ringArm = (id, phi, x, A, h, k, ri, ro, fl) => { const [, X] = B[id], R = RO(X), g = at(X, phi, k.g);
    lz([[ro - .75, R + .15], [ro - .4, R + .15], [ro - .3, R + .35], [ro, R + 1.7], [ro - .1, R + 2.2], [ro - .45, R + 2.6], [(ri + ro) / 2, R + 2.75], [ri + .25, R + 2.6], [ri, R + 2.3], [ri + .1, R + 1.7], [ro - .75, R + .15]], silver, g, 72);
    const a = A * Math.PI / 180, f = phi * Math.PI / 180, sd = Math.sign(phi - A) || 1, r = R + 1.45, o = pol(X, A, h), y = r * Math.sin(f) - sd * ro * Math.cos(f) - o.y, z = r * Math.cos(f) + sd * ro * Math.sin(f) - o.z, u = y * Math.cos(a) - z * Math.sin(a), v = y * Math.sin(a) + z * Math.cos(a), D = Math.hypot(u, v), e = [u / D, v / D], m = [-e[1] * sd, e[0] * sd];
    const q = (s, t) => [e[0] * s + m[0] * t, e[1] * s + m[1] * t], L = [[-2.3, -2.4, -1.6, -1.8, -.9, -1.3, .9], [-3.7, -.4, -2.1, -.3, -1.2, -1, 1.25], [-2.6, 2.15, -1.7, 1.4, -.8, -1.2, 1.35], [0, 3.18, 0, 2, 0, -1.3, 1.35], [1.9, 2.7, 1.6, 1.5, 1.7, -1.6, 1.35], [D * .26, 2.45, D * .26, 1.4, D * .26, -1.4, 1.34, .15], ...[[.36, 0, .15, 1.3], [.42, .02, .3, 1.25], [.5, .05, .48, 1.2], [.6, .1, .7, 1.15], [.7, .2, .85, 1.1], [.78, .32, .95, 1.05], [.86, .5, 1, .97], [.93, .72, 1, .84]].map(([k, w, tw, c]) => { const s = id > 9 ? .5 + (k - .36) * .78 : k, v = 2.45 - 1.75 * (s - .26) / .74; return [D * s, v, D * s, Math.min(c, v - .02), D * s, -.95, 1.32 + (fl - 1.32) * w, tw]; }), [D, .72, D, .7, D, -.95, 1.32 + (fl - 1.32) * .92, 1], [D + .7, .58, D + .7, .55, D + .7, -1.05, fl, 1]];
    profile(x, A, h, L.map(l => [q(l[0], l[1]), q(l[2], l[3]), q(l[4], l[5]), l[6], l[7]]), k.g); };
  // 写し取った横顔 L の下の縁に沿って貼ったコルクや革。a〜b = 点の番号、t = 厚み、s = 管側の向き (1 か -1)
  const strip = (x, A, h, L, a, b, t, w, s, k) => { const Q = L.slice(a, b + 1).map(l => l[2]); profile(x, A, h, Q.map((q, i) => { const p = Q[Math.max(0, i - 1)], n = Q[Math.min(Q.length - 1, i + 1)], d = Math.hypot(n[0] - p[0], n[1] - p[1]), N = [s * (n[1] - p[1]) / d, -s * (n[0] - p[0]) / d], z = j => [q[0] + N[0] * j, q[1] + N[1] * j]; return [z(-.12), z(-.1), z(t), w]; }), k.g, cork); };

  // 上管と下管をつなぐ腕の平たい板 (面は管の真横を向く)。行 = [前寄りの縁の x, z, 裏寄りの縁の x, z, 外の面の y, 前寄りの厚み, 裏寄りの厚み]。外の角は落としてある
  const link = (L, k, mat = silver) => { const S = [], m = 6, M = L.length - 1, b = .28;
    for (let i = 0; i <= M * m; i++) { const j = Math.min(M - 1, Math.floor(i / m)), f = i / m - j, g = c => { const q = n => L[Math.max(0, Math.min(M, n))][c], p0 = q(j - 1), p1 = q(j), p2 = q(j + 1), p3 = q(j + 2), t1 = (p2 - p1) * (p1 - p0) > 0 ? (p2 - p0) / 2 : 0, t2 = (p3 - p2) * (p2 - p1) > 0 ? (p3 - p1) / 2 : 0, f2 = f * f, f3 = f2 * f; return (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * t1 + (3 * f2 - 2 * f3) * p2 + (f3 - f2) * t2; };
      const [xb, zb, xa, za, y, tb, ta] = [0, 1, 2, 3, 4, 5, 6].map(g), d = Math.hypot(xa - xb, za - zb), ex = (xa - xb) / d * b, ez = (za - zb) / d * b; S.push([[xb, y + tb, zb], [xb, y + b, zb], [xb + ex, y, zb + ez], [xa - ex, y, za - ez], [xa, y + b, za], [xa, y + ta, za]]); }
    const pos = [], ix = []; for (let f = 0; f < 6; f++) { const o = pos.length / 3; S.forEach((r, i) => { pos.push(...r[f], ...r[(f + 1) % 6]); if (i) { const q = o + i * 2 + 1; ix.push(q - 3, q - 2, q - 1, q - 2, q, q - 1); } }); }
    [S[0], S[S.length - 1]].forEach((r, e) => { const o = pos.length / 3; r.forEach(q => pos.push(...q)); for (let i = 1; i < 5; i++) ix.push(o, o + i, o + i + 1); });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, mat, k.g); };
  // 角の丸い板。x0〜x1、z0〜z1、管の中心からの距離 r0〜r1
  const pad = (x0, x1, z0, z1, r0, r1, c, bv, k, mat = silver) => { const s = new T.Shape(), a = x0 + bv, b = x1 - bv, d = z0 + bv, e = z1 - bv, h = Math.PI / 2; s.absarc(b - c, d + c, c, -h, 0); s.absarc(b - c, e - c, c, 0, h); s.absarc(a + c, e - c, c, h, 2 * h); s.absarc(a + c, d + c, c, 2 * h, 3 * h); add(new T.ExtrudeGeometry(s, { depth: r1 - r0 - 2 * bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelSegments: 4, curveSegments: 10 }), mat, at(0, -90, k.g)).position.z = r0 + bv; };

  // ばね。板ばね = 皿寄りの裏に小ねじで留まり、支点の筒の下を通って、反った先が管の溝を押す (動画の分解部品から)
  const steel = new T.MeshStandardMaterial({ color: 0x3a4250, metalness: 1, roughness: .34, envMapIntensity: .9, side: T.DoubleSide });
  // しなるばね。post = 根元がポストに留まり、先を受けが押す (針ばね)。key = 根元がキィに留まり、先が管に当たったままたわむ (板ばねと、右手 E キィの針ばね)
  const springs = [], flat = (P, par, w = .85) => { springs.push({ k: par.userData.key, m: bar(P, w, .13, par, .4, true, steel), M: 18, s0: 2.5 }); };
  // 針ばね = ポストの首の、ごく小さな貫通穴に差した細い針。根元ほど太いテーパーで穴に食い込んで止まり、反対側の面には針の尻が点になって見える (ユーザーの説明 2026-12-27、写真 25311cf0)。筒の下を通り、先は筒の管側に付いた受けの溝の横に当たって押す (写真 85e4eeba, 6e5d33ba, 20e8ecdb, 2c41330b)。
  // 受けは糸巻き形: 太い首、V 字の溝、丸くふくらんだ頭 (径 約 2.3)。x0 = 生えているポスト、x1 = 受け、side = 針が受けのどちら側にあるか (+1 = φ の増える側。開くキィは皿と反対側、閉じるキィは皿の側)、
  // h = 受けの所での軸の高さ、lean = 受けの傾き (度)、pit = 管の逃げの深さ、hook = 糸巻きでなく、羽根の側へ先の曲がったかぎ (右手 E♭ だけ。写真 29269aab)
  const pins = [];
  const needle = (phi, h, x0, x1, side, k, lean = 0, pit = 0, hook = false) => {
    const s = Math.sign(x1 - x0), c = pol(x1, phi, h), n = pol(x1, phi + lean, .8).sub(c).normalize(), t = V(0, -n.z, n.y), P = (u, v) => c.clone().addScaledVector(t, u).addScaledVector(n, v);
    const S = Math.min(1, (h + pit - .12 - 1.75) / 2.2), z = v => 1.75 + v * S;
    if (hook) slice([[-1.45, .9], [-1.3, 2.4], [-1.05, 3.8], [-.7, 4.2], [-.1, 4.35], [.9, 4.3], [1.4, 4], [1.6, 3.5], [1.45, 3.4], [1.05, 3.6], [.65, 3.5], [.5, 3.1], [.6, 2.75], [.95, 2.45], [1.2, 1.9], [1.2, .9]].map(([u, v]) => { const q = P(u * side, v); return [q.y, q.z]; }), x1 - .9, x1 + .9, k, silver, .1);
    else { const g = new T.Group(); g.position.copy(c); g.quaternion.setFromUnitVectors(V(0, 0, 1), n); k.g.add(g);
      lz([[1.12, 1.3], [1.08, z(.25)], [1.03, z(.6)], [.98, z(.78)], [.74, z(1.02)], [.72, z(1.12)], [.76, z(1.22)], [1.08, z(1.4)], [1.15, z(1.5)], [1.17, z(1.66)], [1.12, z(1.84)], [.98, z(2)], [.72, z(2.12)], [.4, z(2.18)], [0, z(2.2)]], silver, g, 40); }
    const a = hook ? .8 : .97, v = hook ? 3.05 : z(1.12), e = P(side * a, v), m = P(side * a * .8, v), b = pol(x0, phi, h + RO(x1) - RO(x0) - Math.min(2.8, h - .9)); pins.push([b, s]); m.x = x0 + (x1 - x0) * .5; const f = e.clone(); f.x += s * 1.7;
    const L = new T.CatmullRomCurve3([b, b.clone().add(V(s * 2.4, 0, 0)), m, e, f]), G = new T.TubeGeometry(L, 40, .27, 10), q = G.attributes.position; for (let i = 0; i <= 40; i++) { const o = L.getPointAt(i / 40), w = 1.1 - .5 * i / 40; for (let j = 0; j <= 10; j++) { const y = i * 11 + j; q.setXYZ(y, o.x + (q.getX(y) - o.x) * w, o.y + (q.getY(y) - o.y) * w, o.z + (q.getZ(y) - o.z) * w); } }
    { const m = add(G, steel, roll), tip = add(new T.SphereGeometry(.162, 10, 8), steel, roll); tip.position.copy(f); springs.push({ k: k.g.userData.key, m, tip, e, M: 11, s0: 2.4, side, t }); } };
  // 板ばねの留めねじ (現物の実測: 頭の径 2.3、頭の厚み 1、ねじ部は径 1.2 で長さ 2.2 mm)。丸頭にすり割り。g = 管の外向きが z の座標、z = 頭の付け根
  const springScrew = (g, z) => { lz([[0, z - 1], [.45, z - .96], [.85, z - .82], [1.08, z - .6], [1.15, z - .42], [1.15, z]], silver, g, 32).userData.t = 'spring'; const m = add(new T.BoxGeometry(.3, 2.2, .34), hole, g, false); m.userData.t = 'spring'; m.position.z = z - .86; m.rotation.z = .5; };
  // 台座の金具は、磨かれた球より鈍い、少し黄色みのある色
  const dull = silver.clone(); dull.color = new T.Color(0xd0c6a8); dull.roughness = .5; dull.envMapIntensity = .55;
  // 平らな小ねじの頭
  const screw = (x, phi, h, r, ang) => { const g = at(x, phi, roll), z = RO(x) + h; add(new T.CylinderGeometry(r, r, .3, 28), dull, g).rotation.x = Math.PI / 2; g.children[0].position.z = z; const m = add(new T.BoxGeometry(r * 1.8, .34, .06), hole, g, false); m.position.z = z + .15; m.rotation.z = ang; };
  // 芯金のねじ側の端。ポストの球の横に抜けた穴の奥に、円すい形の先が見える。sd = 端の向き
  const rodTip = (phi, h, x, sd) => rodEnd(pol(x, phi, h), V(sd, 0, 0)), rodEnd = (c, d) => heads.push([c.clone(), d.clone().normalize(), 0, .86]);
  // 球の上を平らに落とした背の低いポスト (真上をリングキィの軸が通るため)
  const flatPost = (x, phi, h) => { const R = RO(x), g = at(x, phi, roll), P = [[0, R], [1.5, R + .6], [1.2, R + h - 1.8]]; for (let a = -56; a <= 48; a += 8) P.push([2.15 * Math.cos(a * Math.PI / 180), R + h + 2.15 * Math.sin(a * Math.PI / 180)]); const q = P[P.length - 1]; P.push([q[0] - .1, q[1] + .1], [0, q[1] + .1]); lz(P, silver, g, 28).userData.cap = V(0, 0, R + h); };

  // 上管: 左手のリング (人差し指と中指。薬指は孔だけ)。軸は奏者の右手側
  const LP = -57.4, LH = 8.3; // リングキィの軸
  finger(16, 0, true); finger(14, 0, true); finger(11, 0, false);
  // 人差し指側はマウスピース側から芯金を通し、その先端が中央のポストを抜けて中指側の軸受けになる。中指側のベル端はピボットスクリュー
  { rod(LP, LH, 227.4, 261, [227.4, 257.8, 323.3], 1.5, -1); slotHead(pol(323.3, LP, LH), V(1, 0, 0)); cyl(pol(320.8, LP, LH), pol(323.3, LP, LH), 1, roll);
    // 中央のポストは、下の球がトリルキィの軸、上の球がリングキィの軸を受ける。回り止めの小さな耳を、ねじで管に留める
    lz([[0, 14], [2.7, 14], [2.7, 14.75], [2.5, 14.95], [0, 14.95]], dull, at(253, LP, roll), 32); bar([pol(253, LP, .3), pol(257.8, LP, .3)], 1.9, .35, roll, .4, true, dull); screw(253, LP, .7, 1.7, .7);
    const k2 = hinge(LP, LH); cup(15, 0, k2, 2, 4.9); profile(271.38, LP, LH, [[[16.19, -12.24], [15.76, -12.29], [15.2, -12.38], 0.12], [[14.93, -10.28], [13.24, -10.86], [12.56, -11.01], 0.8], [[13.99, -9.02], [10.97, -9.33], [10.08, -9.99], 1.3], [[12.17, -6.74], [9.64, -7.55], [7.33, -7.96], 1.35], [[8.74, -4.52], [6.66, -5.48], [4.96, -6.56], 1.35], [[6.2, -2.43], [4.76, -3.73], [2.34, -5.01], 1.35], [[4.96, -0.77], [3.57, -2.09], [2.2, -4.56], 1.35], [[4.04, 0.69], [2.69, -0.64], [1.85, -3.3], 1.35], [[3.15, 2.11], [1.96, 0.84], [0.77, -2.23], 1.35], [[1.24, 3.14], [0.7, 1.96], [0.16, -1.46], 1.35], [[-1.06, 3.26], [-0.94, 1.91], [-0.08, -2.08], 1.35], [[-2.39, 2.3], [-2.04, 1.3], [-0.17, -2.76], 1.35], [[-3.1, -0.4], [-2.1, -0.3], [-1.2, -1.6], 1.25], [[-1.9, -2.3], [-1.4, -1.7], [-0.9, -1.5], 0.9]], k2.g); ringArm(14, 0, 285.12, LP, LH, k2, 5.1, 6.95, 2.6); sleeve(LP, LH, 257.8, 323.3, k2);
    // 人差し指のリングと、喉の A キィの真下にある孔 19 のパッドは 1 つの部品。裏へ伸びるバーの先を、親指リングの腕が下から押し上げて閉じる
    // 形は 2026-12-27 の現物写真から: 皿の腕とレバーの横顔 71bda989、真上 618e1a84、裏 bc862461、組み付け 1b5edc18〜68a36a81
    const k1 = hinge(LP, LH), LV = [[[15.21, -10.89], [14.82, -10.94], [14.3, -11.04], 0.12], [[14.0, -9.11], [12.46, -9.69], [11.84, -9.84], 0.8], [[13.11, -7.97], [10.33, -8.33], [9.53, -8.96], 1.3], [[11.38, -5.92], [9.06, -6.72], [7.12, -7.34], 1.35], [[8.24, -3.99], [6.48, -5.05], [4.99, -6.25], 1.35], [[6.01, -2.17], [4.74, -3.52], [2.47, -4.95], 1.35], [[4.85, -0.62], [3.59, -1.98], [2.32, -4.5], 1.35], [[3.97, 0.78], [2.71, -0.57], [1.94, -3.25], 1.35], [[3.09, 2.19], [1.94, 0.89], [0.83, -2.21], 1.35], [[1.16, 3.17], [0.65, 1.98], [0.2, -1.46], 1.35], [[-1.14, 3.23], [-0.99, 1.88], [-0.03, -2.08], 1.35], [[-2.45, 2.24], [-2.07, 1.25], [-0.1, -2.76], 1.35], [[-2.53, 0.78], [-2.72, -0.21], [-0.97, -4.33], 1.35], [[-4.12, -1.83], [-4.47, -2.25], [-2.56, -4.87], 1.35], [[-6.12, -2.86], [-5.99, -3.11], [-4.89, -5.27], 1.35], [[-8.45, -2.99], [-8.29, -3.56], [-7.16, -5.76], 1.4], [[-11.33, -3.12], [-11.31, -3.7], [-9.66, -6.36], 1.45], [[-13.45, -3.93], [-13.18, -4.45], [-12.08, -7.13], 1.45], [[-15.3, -5.78], [-15.09, -6.2], [-14.46, -7.98], 1.4], [[-16.75, -8.1], [-16.6, -8.35], [-16.2, -8.85], 1.36], [[-17.3, -9], [-17.2, -9.1], [-16.95, -9.1], 1.1], [[-17.6, -9.35], [-17.55, -9.42], [-17.45, -9.52], .5]];
    cup(19, -5, k1, 1.8, 4.9); profile(231.14, LP, LH, LV, k1.g); strip(231.14, LP, LH, LV, 13, 15, .8, 1.25, -1, k1); strip(231.14, LP, LH, LV, 16, 19, .8, 1.25, -1, k1); ringArm(16, 0, 252.9, LP, LH, k1, 4.35, 6.1, 2.2); sleeve(LP, LH, 227.4, 257.8, k1);
    // 連動の腕 (上管側): 皿・輪と一体。筒の横に沿って付き、Z 形に管の真横へ下り、つなぎ目の輪を越えて T 字の板になる。形と角度は 2026-12-27 の単体 4cf1a0ab, ed332d50 と、組み付けの真横 14f9e7c6, 3ebe2add から
    link([[308, 11.1, 308, 8.3, -21.1, 1.9, 1.9], [311, 11.1, 311, 8.3, -21.1, 1.9, 1.9], [314, 11.1, 313, 8.3, -21.1, 1.9, .9], [317.5, 11.1, 315, 7.6, -21.2, 1.9, .9], [319.6, 10.51, 316.6, 6.013, -21.4, 1.9, 1.2], [321, 8.319, 318.2, 3.619, -21.8, 1.9, 1.7], [322.6, 5.638, 320, 1.437, -22.1, 1.9, 1.9], [324.2, 3.8, 322, -1.1, -22.3, 1.9, 1.9], [326, 3.3, 324.3, -1.7, -22.3, 1.9, 1.9], [328.5, 3.3, 328, -1.7, -22.3, 1.9, 1.9], [335, 3.3, 335, -1.7, -22.3, 1.9, 1.9], [339.7, 3.3, 339.7, -1.7, -22.3, 1.9, 1.9]], k2);
    pad(334.6, 339.9, -4.8, 6.4, 20.4, 22.05, 1.1, .35, k2); pad(334.5, 340, -4.9, 6.5, 19, 20.45, 1.2, .15, k2, cork);
    needle(LP, LH, 227.4, 252.2, -1, k1); needle(LP, LH, 257.8, 276.5, -1, k2); }
  // 左手小指の B キィ (記譜 C♯/G♯)。軸はリングキィの軸の真下。ポストは管に直接ではなく、ねじ 2 本で留めた細長い台座に立ち、ベル側のポストの上の球はリングキィの軸の端を受ける
  { const h = 3.9, a = pol(304.6, LP, h), b = pol(323.3, LP, h); cyl(a, b, 1, roll); flatPost(304.6, LP, h); post(323.3, LP, h); slotHead(b, V(1, 0, 0));
    { // 台座は 1 枚の板。マウスピース側の端は丸く、ベル側は管の端まで届いて四角い (現物の写真 c85b5c60)
      const g = at(0, LP, roll), q = new T.Shape(); q.moveTo(325.8, -2.4); q.lineTo(325.8, 2.4); q.lineTo(304.7, 2.4); q.absarc(304.7, 0, 2.4, Math.PI / 2, Math.PI * 1.5, false); q.lineTo(325.8, -2.4);
      add(new T.ExtrudeGeometry(q, { depth: 1.4, bevelEnabled: true, bevelThickness: .15, bevelSize: .15, bevelSegments: 2, curveSegments: 20 }), dull, g).position.z = 13.7;
rodTip(LP, h, 304.6, -1); } screw(310, LP, .85, 1.5, .5); screw(317.6, LP, .85, 1.5, 2.1);
    const k = hinge(LP, h); cup(10, -126, k); sleeve(LP, h, 304.6, 323.3, k); needle(LP, h, 323.3, 309.8, -1, k);
    // 形は、軸の端から撮った写真 (a42e3946) の断面を、管の中心からの角度と高さに直して写し取ったもの
    hub([314.9, LP, h + .2], k, 1.45, 2.2);
    gable([pol(314.9, LP - 3, h), pol(315.3, -67, 4), pol(316.3, -85, 3.7), pol(317.1, -99, 4), pol(318, -114, 4.3), pol(318.88, -127, 4.5)], via([[0, 1.5], [.6, 1.5], [1, .15]]), via([[0, 1.05], [.7, 1.15], [1, .35]]), via([[0, .06], [.27, .06], [.4, .9], [.8, .9], [1, .3]]), k.g); // 根元は上面が平ら、途中から稜が立つ
    const tp = [[306.3, -49, 4.2], [313.3, -48.1, 4.7], [318.4, -42, 5.4], [321.3, -30, 6.7], [321.9, -12.6, 7.6], [320.8, 3.4, 7], [319, 18.2, 5.9], [317.5, 35.2, 6.2], [316.9, 49, 7.2], [316.7, 58.4, 8.2]];
    leaf(tp.map(q => pol(...q)), (x, u) => smooth([[0, 1.35], [.5, 1.55], [.64, 1.65], [.71, 2], [.79, 3.8], [.87, 4.8], [.93, 4.5], [.97, 3.4], [.99, 2], [1, .3]])(u), (x, u) => 1.15 - .6 * ss(.7, .75, u), (x, u) => .5 - .25 * ss(.69, .73, u) + 1.15 * ss(.74, .85, u) - 1.2 * ss(.88, 1, u), k.g);
    leaf([[319, 17.5, 5], [317.5, 35.2, 5.35], [316.9, 49, 6.35], [316.7, 57.2, 7.25]].map(q => pol(...q)), (x, u) => smooth([[0, 2], [.25, 3.5], [.52, 4.6], [.75, 4.2], [.92, 2.7], [1, .3]])(u), () => .38, () => 0, k.g, cork); }
  // E♭/B♭ のスライバー (左手薬指): 孔 11 と 14 の間の細い板
  // 断面は、軸の端から撮った写真 (5313655b) から。支点の高さは、組み付けた正面の写真 (937e0c9e) でポストが管の輪郭に立って見えるところから
  { const h = 3.25, F = 58.8; rod(F, h, 276.2, 295.2); const k = hinge(F, h); cup(13, 108, k, 1.8); sleeve(F, h, 276.2, 295.2, k); needle(F, h, 295.2, 280.3, 1, k, 0, .5); rodTip(F, h, 295.2, 1);
    // 皿の腕: 筒の上をまたいだ先が槍のようにとがり、稜が皿の中心まで通る
    // 横顔は、軸の端から撮った組み付け写真 (9e23c48e) から写し取った。[稜, 肩, 下の縁, 半幅]。座標は支点からの [φ が増える向き, 管の外向き] mm。
    // 下の縁は、筒のすぐ脇で切れ込み、段になって一段厚くなり、皿の縁まで平らに続く
    profile(287.6, F, h, [[[-3.2, 1.9], [-3.15, 1.5], [-2.9, .9], .12], [[-2.2, 3.1], [-2.1, 2.2], [-1.6, .5], .8], [[-.2, 4], [-.1, 2.7], [-.2, 0], 1.3], [[1.4, 3.75], [1.2, 2.35], [1.5, -.9], 1.42], [[2.6, 3.15], [2.4, 1.8], [2.45, -1.2], 1.45], [[3.2, 2.8], [2.95, 1.45], [2.95, -1.4], 1.45], [[3.9, 2.45], [3.6, 1.1], [3.6, -2.4], 1.45], [[5.5, 1.95], [5.2, .5], [5.2, -2.75], 1.42], [[7.2, 1.5], [6.9, .05], [6.9, -3.15], 1.38], [[8.3, .9], [7.9, -.6], [8, -3], 1.3], [[11.2, -2.15], [10.9, -3], [10.8, -4.3], .8], [[13.85, -5.25], [13.8, -5.4], [13.75, -5.65], .12]], k.g);
    // 触れ板の腕: 筒に沿う部分は筒よりずっと細く (幅は筒のおよそ半分、高さは 7 割。写真 04f0c167)、断面は管側が平らで外側が半円のかまぼこ型、筒の横にぴったり付く。筒のマウスピース側の端から筒に沿い、皿の腕を過ぎて正面へ回り込む細長い葉の形
    const q = [[277.9, 51.2, 2.8], [283, 51.2, 2.8], [287.4, 50.4, 3], [290.6, 40, 3.5], [293, 28, 4.4], [294.9, 14.5, 4.9], [296.1, 4, 4.95], [297, -6.3, 4.7], [297.7, -14.5, 4.25], [298.1, -19.8, 3.85]];
    leaf(q.map(v => pol(...v)), (x, u) => smooth([[0, 1], [.25, 1], [.36, 1.12], [.5, 1.45], [.64, 1.65], [.8, 1.55], [.92, 1.3], [.97, 1.1], [.99, .85], [1, .45]])(u), (x, u) => .7 + .15 * ss(.3, .5, u), (x, u) => 1.25 - .25 * ss(.35, .6, u) - .6 * ss(.92, 1, u), k.g, silver, null, true);
    leaf([[293.1, 27, 3.15], [294.9, 14.5, 3.55], [296.1, 4, 3.65], [297, -6.3, 3.4], [297.95, -18.6, 2.6]].map(v => pol(...v)), (x, u) => smooth([[0, 1.1], [.3, 1.25], [.7, 1.15], [.93, .9], [1, .4]])(u), () => .5, () => 0, k.g, cork); }
  // 喉の A と G♯ (左手人差し指)
  // G キィ: 2026-12-27 の現物写真から (組み付けは ea7a5a91〜97a4d8f8。芯金のねじ頭は F♯ の孔の側)。横顔 9bf13334、真上 645583c0、裏 16180911。支点は皿の中心から 18.8 mm (本体の写真 237b3c3b, a1c9e532 とも一致)
  // 皿の中心から稜が立ち、F♯ キィの腕の下だけ上面が平らに落とされ、支点を越えて持ち上がり、大きなしずく形の触れ板になる
  { const X = 222.3, F = -2, ph = 3.6, pw = 20.1, a = pol(X, F - pw, ph), b = pol(X, F + pw, ph), h = (RO(X) + ph) * Math.cos(pw * Math.PI / 180) - RO(X), k = rocker(X, F, h), m = t => a.clone().lerp(b, t);
    post(X, F - pw, ph); post(X, F + pw, ph); cyl(a, b, 1, roll); slotHead(m(-.022), a.clone().sub(b)); rodEnd(b, b.clone().sub(a)); cyl(m(.102), m(.898), 1.75, k.g);
    cup(21, F, k, 0, 5, -.44);
    const G = { rd: smooth([[-18.8, 2.15], [-18.2, 2.35], [-15.9, 2.55], [-13.3, 2.55], [-9.6, 2.7], [-6.1, 3.13], [-2.1, 4.45], [1.1, 6.2], [3.5, 7.65], [5.2, 8], [8.8, 7.85], [12.5, 7], [17.3, 5.3], [20.9, 3.2], [22.4, 2.05]]),
      sh: smooth([[-18.8, 2.1], [-15.9, 1.75], [-13.4, 1.54], [-9.3, 1.53], [-5.7, 2.15], [-2.1, 3.3], [2.8, 5.05], [5.2, 6.3], [8.8, 6.2], [12.5, 5.3], [16.1, 3.9], [20.5, 2.45], [22.4, 1.95]]),
      bt: via([[-18.8, 1], [-13.9, .3], [-13.7, -.75], [-8.1, -.62], [-3.3, -.5], [-2.6, -.7], [-2.2, -1.15], [-1.6, -1.6], [-.8, -1.9], [0, -2], [.8, -1.85], [1.5, -1.45], [2, -.8], [2.5, .3], [2.9, 1.5], [3.3, 2.45], [3.8, 3.2], [4.5, 3.95], [5.5, 4.55], [6.7, 4.85], [8.8, 4.9], [12.5, 4.25], [16.3, 3.1], [20, 1.9], [22.4, 1.45]]),
      hw: smooth([[-18.8, .05], [-17.6, .6], [-16, 1.12], [-14, 1.42], [-10, 1.5], [-4, 1.53], [0, 1.62], [2, 1.85], [4.5, 2.45], [7, 3.4], [9.5, 4.3], [12, 4.87], [14, 5.07], [16.7, 4.86], [19.2, 4.05], [21, 2.85], [21.9, 1.75], [22.3, .85], [22.4, .3]]),
      dm: u => ss(2.5, 8, u), cut: [[-13.3, -6.1, 1.95]] };
    const GW = u => u < 3 ? u : 3 + (u - 3) / .897; spine(X, F, h, k, sq(G, GW), -18.8, 20.4);
    // 触れ板の先の裏のコルク: 先へ厚く、下の面は平ら
    spine(X, F, h, k, sq({ rd: u => G.bt(u) + .05, sh: u => G.bt(u) + .05, bt: via([[17, 2.6], [18.4, -1.1], [21.4, -1.15], [22.2, 1]]), hw: u => G.hw(u) * .86, dm: () => 0 }, GW), 15.6, 20.2, cork);
    // 板ばね: 皿のそばのねじで腕の裏に留まり、支点の筒の下をくぐって、溝の銀の板に先が当たる
    flat([[-12.6, -.85], [-9, -.8], [-6.2, -.85], [-4.2, -1.5], [-2.4, -2.6], [-.6, -2.75], [1.6, -3.2]].map(([u, v]) => pol(X + u, F, h + v)), k.g, .75); springScrew(at(X - 10.8, F, k.g), RO(X) + h - .95);
    { const g = at(223.4, F, roll), m = add(new T.BoxGeometry(4.6, 2.1, .4), silver, g); m.position.z = 13.25; m.userData.p = 'tube'; } }
  // F♯ キィ: 2026-12-27 の現物写真から。真上 65d0a4fb、裏 7b232d1a、腕の裏 4d241265、組み付け a07278eb〜cbfd4d93。軸と皿の開きは約 63° (組み上がりの正面 237b3c3b と単体の写真の両方から)
  { const A = 32, D = -31, h = 3.8; rod(A, h, 203.9, 225.6); const k = hinge(A, h); cup(20, D, k, 0, 5); sleeve(A, h, 203.9, 225.6, k); rodTip(A, h, 225.6, 1);
    // 腕: 筒をまたぎ、G キィの上で山になって、皿の中心へまっすぐ下りる。裏は、筒のすぐ脇で切れ込み、段になって一段厚くなる
    const c = (f, v) => { const q = pol(0, f, v), o = pol(0, A, h), a = A * Math.PI / 180, y = q.y - o.y, z = q.z - o.z; return [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; };
    profile(213.74, A, h, [[41, 3.9, 3.7, 41, 3.3, .12], [37.5, 6.2, 5.2, 37, 3.2, .8], [32, 7, 6, 32, 3.3, 1.35], [27, 7.2, 6.2, 26.5, 3.6, 1.45], [23, 7.45, 6.45, 23, 3.8, 1.45], [19, 7.95, 6.95, 19.5, 5.9, 1.45], [16, 8.35, 7.35, 17, 5.9, 1.45], [12.5, 8.9, 7.9, 12.5, 5.3, 1.45], [7, 9.6, 8.6, 6, 5.95, 1.45], [1, 9.9, 8.9, 0, 6.1, 1.45], [-4, 9.7, 8.7, -5, 5.9, 1.45], [-9, 8.9, 7.9, -10, 5.2, 1.42], [-15, 7.6, 6.6, -15, 4.3, 1.38], [-20, 6.55, 5.6, -20, 3.5, 1.2], [-26, 5.6, 4.9, -26, 3.3, .65], [-31, 5, 4.95, -31, 4, .1]].map(([f, a, b, g, d, w]) => [c(f, a), c(f, b), c(g, d), w]), k.g);
    // 触れ板: 筒の外側に端から端まで付き、筒の先で首になって外へ開き、木の葉形に広がる。u = 筒の端からの距離、外・内の縁は軸からの距離
    const ou = smooth([[0, 3.3], [5, 3.35], [10.3, 3.8], [13.8, 4.7], [18.9, 7.2], [24, 10.2], [27.4, 11.9], [33.3, 13.5], [39.4, 13.75], [44.1, 13], [47.4, 11.8], [49, 10.6], [49.75, 9.5], [50, 8.6]]), nu = smooth([[0, 1.2], [14, 1.2], [17.2, 1.9], [18.4, 2.9], [19.5, 4.1], [20.9, 4.9], [23.9, 5.15], [27, 4.7], [31.1, 3.6], [34.8, 3.1], [39.5, 3.05], [43.9, 3.65], [47.4, 5.3], [49, 6.6], [49.75, 7.55], [50, 8.3]]);
    const org = pol(0, A, h), Q = 41, bt = smooth([[0, -1], [12, -.95], [20, -.4], [30, -.6], [40, -1], [47, -1.4], [50, -1.65]]);
    spine(205.1, Q, h, k, sq({ org, md: u => (ou(u) + nu(u)) / 2, hw: u => (ou(u) - nu(u)) / 2, bt, sh: smooth([[0, .45], [12, .5], [20, .75], [30, .2], [40, -.2], [47, -.75], [50, -1.15]]), rd: smooth([[0, 1.35], [12, 1.45], [20, 2], [30, 1.95], [40, 1.55], [45, .95], [48, .2], [49.4, -.4], [50, -1]]), dm: () => 1 }, u => u / .965), 0, 48.25);
    // 裏の丸い受け皿に貼ったコルク
    { const n = V(0, Math.sin(Q * Math.PI / 180), Math.cos(Q * Math.PI / 180)), t = V(0, n.z, -n.y), P = v => V(240.4, org.y, org.z).addScaledVector(t, 7.4).addScaledVector(n, v); cyl(P(-.7), P(-2), 2.8, k.g); cyl(P(-2), P(-2.65), 2.7, k.g, cork); }
    // 交差点の調整ねじ: 腕の上寄りの縁に円柱が付き、クリーム色のねじが中を通って、先が円柱の下の端とほぼ同じ高さに出る。G キィを押すと、これを押し上げて 2 枚とも開く
    { const nylon = new T.MeshStandardMaterial({ color: 0xe6dcc2, roughness: .45, metalness: 0 }), g = at(211.05, -1, k.g), z = RO(211); lz([[1.3, z + 5.05], [1.3, z + 4.9], [1.6, z + 4.9], [1.75, z + 5.05], [1.75, z + 10.35], [1.65, z + 10.5], [1.42, z + 10.5], [1.42, z + 10.2]], silver, g, 36); lz([[0, z + 4.75], [1.15, z + 4.78], [1.2, z + 5.2]], nylon, g, 36); lz([[1.42, z + 10.3], [1.36, z + 10.42], [0, z + 10.5]], nylon, g, 36); const m = add(new T.BoxGeometry(.34, 2.6, .3), hole, g, false); m.position.z = z + 10.38; m.rotation.z = .5; }
    needle(A, h, 203.9, 217.9, -1, k); }
  // 肉厚なレバー: 管から離れる向きに厚い板を、上の縁 top(x) と下の縁 bot(x) で切り出す。下の縁の切り欠き slots = [[中心, 半幅, 天井の高さ]]
  // トリルキィ 4 本に共通の向き。管の中心からの放射ではなく、どれもこの向きに平行に立つ。s = 横へのずれ (mm、正 = 正面側)、h = 高さ
  const ft = (x, s, h) => { const r = 14.3 + h; return V(x, Math.sin(TA) * r + Math.cos(TA) * s, Math.cos(TA) * r - Math.sin(TA) * s); };
  const tg = (x, s, par) => { const g = new T.Group(); g.position.y = s; at(x, TP, par).add(g); return g; };
  const tubeAt = (x, s, par) => { const g = new T.Group(); g.position.copy(ft(x, s, 2.7)); g.quaternion.setFromUnitVectors(V(0, 0, 1), V(0, Math.cos(TA), -Math.sin(TA))); par.add(g); return g; };
  const slab = (x0, x1, s, w, top, bot, slots, par) => {
    const xs = []; for (let x = x0; x < x1; x += .5) xs.push(x); xs.push(x1);
    const S = xs.filter(x => !slots.some(([c, h]) => Math.abs(x - c) < h + .05)).map(x => [x, bot(x)]);
    for (const [c, h, z] of slots) { S.push([c - h, bot(c - h)], [c - h + 1e-4, z - h * .8], [c + h - 1e-4, z - h * .8], [c + h, bot(c + h)]); for (let i = 1; i < 12; i++) { const a = Math.PI * i / 12; S.push([c - h * Math.cos(a), z - h * .8 * (1 - Math.sin(a))]); } }
    S.sort((a, b) => a[0] - b[0]);
    // 断面: 側面は平ら。上の縁だけ両側を斜めに落とし、細くとがらせる
    const sec = S.map(([x, b]) => { const q = top(x), c = .9, e = w - 1.1, pt = (t, h) => ft(x, s + t, h).toArray(), P = [[w, b], [w, q - c], [e, q], [-e, q], [-w, q - c], [-w, b]].map(v => pt(...v)); return P.map((v, i) => [v, P[(i + 1) % 6]]); });
    const pos = [], ix = [];
    for (let f = 0; f < 6; f++) { const o = pos.length / 3, n = 2; sec.forEach((q, i) => { q[f].forEach(v => pos.push(...v)); if (i) for (let k = 1; k < n; k++) { const m = o + i * n + k; ix.push(m - n - 1, m - 1, m - n, m - n, m - 1, m); } }); }
    for (const q of [sec[0], sec[sec.length - 1]]) { const o = pos.length / 3, r = q.map(e => e[0]); r.forEach(v => pos.push(...v)); for (let k = 1; k < r.length - 1; k++) ix.push(o, o + k, o + k + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, thick, par);
  };
  const crook = (xa, x0, s, sp, top, bot, ha, straight, par) => {
    const d = sp - s, P = straight ? [[xa, s], [x0 + 5, s], [x0 + 3.2, s], [x0 + 2, s + d * .12], [x0 + 1, s + d * .5], [x0, sp]] : [[xa, s], [x0 + 5, s], [x0 + 3.3, s - .05], [x0 + 2, s - .45], [x0 + 1.35, s - 1.4], [x0 + .9, s + d * .45], [x0 + .45, s + d * .75], [x0, sp]];
    const c = new T.CatmullRomCurve3(P.map(([x, y]) => V(x, y, 0)), false, 'centripetal'), n = 48, S = [], a = top(xa), b = bot(xa), u0 = straight ? .55 : .5;
    for (let i = 0; i <= n; i++) { const u = i / n, p = c.getPointAt(u), t = c.getTangentAt(u), f = Math.max(0, (u - u0) / (1 - u0)), q = a + (ha + .12 - a) * f ** 1.25, B = b + (ha - 1.5 - b) * ss(.25, .8, u), w = 1.3 * (1 - .93 * f ** 1.1), e = Math.min(w * .85, .2), C = Math.min(.9, w * .7 + .1), pt = (v, h) => ft(p.x + t.y * v, p.y - t.x * v, h).toArray(), R = [[w, B], [w, q - C], [e, q], [-e, q], [-w, q - C], [-w, B]].map(v => pt(...v)); S.push(R.map((v, i) => [v, R[(i + 1) % 6]])); }
    const pos = [], ix = []; for (let f = 0; f < 6; f++) { const o = pos.length / 3; S.forEach((q, i) => { q[f].forEach(v => pos.push(...v)); if (i) { const m = o + i * 2 + 1; ix.push(m - 3, m - 1, m - 2, m - 2, m - 1, m); } }); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return add(g, thick, par);
  };
  const thick = silver.clone(); thick.side = T.DoubleSide; thick.roughness = .3; thick.envMapIntensity = 1.5;
  // 右手人差し指のトリルキィ 4 本 (上から C、B♭、F♯/C♯、E♭/B♭)。上 2 本は親指リングの腕 (231) と 2 本目の軸 (281.4) を、
  // 3 本目は上 2 本の軸 (257.8) を、下の縁の切り欠きでまたぎ、その上が山になる。[孔, 皿の φ, 支点 x, 横の位置 s, 指の板の x]
  // 輪郭は、キィを横に寝かせた写真 (efe91487) を、皿と支点の位置で縮尺を合わせて写し取ったもの。bot = 管側の縁、top = 外側の稜
  { const hill = (x, c, w) => Math.exp(-((Math.abs(x - c) / w) ** 1.5)), pf = (o, P) => smooth(P.map(([x, y]) => [x, y + o])), t23 = pf(2.5, [[160, 5.2], [222, 5.2], [240, 5.3], [268, 5.4], [288, 5.7], [295, 6.8], [300, 8.7], [305, 11.3], [310, 13], [315, 14.2], [321, 14.9]]), t22 = pf(2.5, [[190, 5.9], [220, 5.9], [245, 5.7], [270, 5.5], [290, 5.7], [296, 6.4], [300, 7.5], [305, 10], [310, 11.8], [315, 12.9], [320, 13.6], [328, 14]]), t17 = pf(2.4, [[240, 4.5], [250, 4.7], [258, 5.6], [266, 5.7], [280, 5.5], [290, 5.6], [297, 6.4], [303, 7.9], [308, 10], [312, 11.7], [318, 13.5], [325, 14.5], [329, 14.5], [333, 13.9]]);
    const E = {
      23: { top: x => t23(x) + 4.1 * hill(x, 230.7, 4.2) + 3.1 * hill(x, 281.2, 4), bot: pf(2.5, [[160, 2.1], [172, 2], [200, 1.2], [228, .6], [256, .4], [297.6, .4], [298.4, .6], [300.5, 2.4], [303, 4.6], [306, 6.6], [310, 8.6], [314, 9.7], [318, 10.1], [322, 10.1]]), slots: [[231, 1.9, 7.9], [281.2, 2.3, 6.5]], end: 318.9 },
      22: { top: x => t22(x) + 4.1 * hill(x, 230.5, 4.2) + 2.9 * hill(x, 280.8, 4), bot: pf(2.5, [[190, 1.7], [205, 1.4], [228, .9], [256, .5], [302, .3], [303.4, .6], [306, 3.7], [310, 7], [314, 8.8], [318, 9.5], [329, 9.7]]), slots: [[230.9, 1.9, 8.2], [280.9, 2.3, 6.4]], end: 326.9 },
      17: { top: x => t17(x) + 3 * hill(x, 258.2, 5), bot: pf(2.4, [[240, 1.4], [255, .9], [262, .5], [280, .1], [304, -.2], [305, .1], [309, 4.5], [312, 7], [316, 9.2], [320, 10.4], [325, 11], [333, 10.8]]), slots: [[258.1, 2.9, 6.5]], end: 328.7 },
      12: { top: pf(0, [[288, 6.5], [294, 6.6], [298, 7], [301.5, 7.8], [305.5, 9.6], [309.4, 11.8], [313, 13.5], [317, 14.8], [323, 15.6], [330, 16.1], [336, 16.7], [344, 17.3]]), bot: pf(0, [[288, 1.4], [300, 1.45], [309, 1.5], [312, 1.6], [312.9, 3.2], [314.2, 6.4], [316.4, 8.9], [319.5, 10.5], [325.8, 11.9], [332, 13], [338.3, 14], [344, 14.5]]), slots: [], end: 338.2 } };
    for (const [id, phi, xp, s, xt] of [[23, -76, 257.8, 4.5, 316.3], [22, -101, 257.8, 1.5, 324.5], [17, -107, 281.4, -1.5, 332.8], [12, -119, 311, -4.2, 342.4]]) {
      const k = rocker(xp, TP, 2.7), x0 = B[id][1], e = E[id]; cup(id, phi, k, id === 12 ? 3.41 : 2);
      const ja = x0 + 7;
      // 棒の端。上の 2 本は端がそのまま反り上がって、押す所を支える首になる (端の面は平ら)
      const nk = id > 20, up = nk ? x => { const t = e.top(x), u = Math.max(0, Math.min(1, (x - e.end + 8.4) / 4)); return t + (18.6 - t) * u ** 2.4; } : e.top;
      slab(ja, e.end, s, 1.3, up, nk ? x => e.bot(x) - 1.9 * Math.exp(-((Math.abs(x - xp) / 3.6) ** 2)) : e.bot, e.slots, k.g);
      // 皿へ曲がる腕: 棒と同じ角ばった断面のまま、角をはっきり折って、円すいの頂点へ 1 本の稜になって細く消える
      crook(ja, x0, s, (RO(x0) + 4) * Math.sin((phi - TP) * Math.PI / 180), e.top, e.bot, (RO(x0) + 4) * Math.cos((phi - TP) * Math.PI / 180) - 14.3, id === 23, k.g);
      // 筒: C の細い筒が B♭ の太い筒の中に差し込まれ、2 本が 1 本の軸を分け合う。ほかの 2 本は両側に伸びる普通の筒
      const tube = (a, b, r) => { cyl(ft(xp, a, 2.7), ft(xp, b, 2.7), r, k.g); for (const e of [a, b]) cyl(ft(xp, e - .18, 2.7), ft(xp, e + .18, 2.7), r - .22, k.g); };
      if (id === 23) { tube(7.9, 3.2, 2.2); cyl(ft(xp, 6.8, 2.7), ft(xp, -6.9, 2.7), 1.3, k.g); } else if (id === 22) { tube(2.92, -7.6, 2.2); lz([[1.3, 0], [2.4, 0], [2.4, .5], [1.3, .5]], silver, tubeAt(xp, 2.4, k.g), 28); } else if (id === 17) tube(7.9, -7.6, 1.5); else tube(4.7, -10.3, 1.5);
      if (id === 23 || id === 22) { const g = tg(xt, id === 23 ? 5.9 : 6.2, k.g), q = new T.Group(); q.position.z = 14.3 + 18.4; q.scale.set(3.75, 6.2, 2.5); g.add(q); lz([[0, 0], [.86, 0], [.95, .05], [.995, .18], [1, .32], [.96, .52], [.86, .7], [.7, .84], [.5, .93], [.25, .985], [0, 1]], silver, q, 48); } // 裏が平らなきのこ形
      else { // 棒の先がそのまま正面側へ直角に曲がり、しずく形の板になる。裏にコルク
        const E0 = (e.top(e.end) - .9 - e.bot(e.end)) / 2, h0 = e.bot(e.end) + E0, h = h0 + .45, L = (id === 17 ? 11.4 : 12.3) - s, q = (dx, t, dh = 0) => ft(xt + dx, s + t * L, h + dh);
        leaf([ft(e.end - .05, s, h0), ft(xt - 3, s + .05, h0 + .05), ft(xt - .9, s + 1, h0 + .4), q(.1, .22, .3), q(.4, .5, .6), q(.4, .78, .5), q(.3, 1, -.2)], (x, u) => { const M = id === 17 ? 3.55 : 3.9, a = smooth([[0, 1.3], [.12, 1.4], [.24, 2], [.4, id === 17 ? 3 : 2.6], [.58, M]]); return u < .58 ? a(u) : M * Math.sqrt(Math.max(.0004, 1 - ((u - .58) / .42) ** 2.4)); }, (x, u) => (E0 + (.85 - E0) * ss(.1, .5, u)) * (1 - .6 * ss(.9, 1, u)), (x, u) => .9 + .15 * ss(.3, .6, u) - .5 * ss(.88, 1, u), k.g, thick, V(0, Math.sin(TA), Math.cos(TA)), false, true);
        // 裏のコルクは厚く (約 2.5 mm)、板の縁まで。押すと先寄りが、下管の連動の軸のポストの球 (x 345.1) に当たって止まる (ユーザーの説明 2026-12-27、球の跡は写真 519706c1、厚みは 350c9c04)
        if (id === 12) leaf([q(.15, .25, -1.47), q(.4, .5, -1.5), q(.4, .78, -1.57), q(.3, .985, -1.72)], (x, u) => u < .55 ? smooth([[0, 1.9], [.3, 3.1], [.55, 3.8]])(u) : 3.8 * Math.sqrt(Math.max(.0004, 1 - ((u - .55) / .45) ** 2.4)), () => 1.27, () => 0, k.g, cork, V(0, Math.sin(TA), Math.cos(TA))).name = 'cork12'; }
      // コルク: 上の 3 本は棒の下の縁に細長く、いちばん下の 1 本は触れ板の裏いっぱいに貼る
      const cz = { 23: [284, 298], 22: [283.6, 302.6], 17: [294.6, 304.6] }[id]; if (cz) { const m = add(new T.BoxGeometry(cz[1] - cz[0], 2.4, 1.6), cork, tg((cz[0] + cz[1]) / 2, s, k.g)); m.position.z = 14.3 + 2.3; }
      // 板ばね: 支点の座ぐりを通り、先が下の丸いピンや細い板を押す
      // 上の 2 本は支点のすぐベル側、3 本目は切り欠きのそば、4 本目は皿のそばに小ねじで留まる
const fs = { 23: [[261.6, 4.5, 2.7], [265.5, 4.6, 2.4], [271, 4.8, 1.2], [276.6, 5, .15]], 22: [[261.6, 1.5, 2.7], [265.5, 1.5, 2.4], [271, 1.5, 1.2], [276.6, 1.5, .25]], 17: [[262.4, -1.5, 2.55], [270, -1.45, 2.4], [275.6, -1.3, 2.1], [277.6, -1.2, .75], [282, -1, .25], [290, -.6, -.45], [298.4, -.5, -1.05]], 12: [[295.2, -4.2, 1], [300, -4.1, .95], [304.9, -4, .8], [307.4, -3.9, .3], [311, -3.75, 0], [317, -3.6, -.5], [324, -3.5, -1.12]] }[id]; flat(fs.map(q => ft(...q)), k.g, .85);
      springScrew(tg(fs[0][0] + 1.5, s, k.g), 14.3 + fs[0][2]);
// 棒は先へ行くほど正面側へゆるく曲がる (写真 2670c6c6, 5746c34b, 4 本そろった 3 枚目)。[曲がり始め, 長さ, 先の寄り, 押す板の先の下がり]
      const BD = { 17: [296, 33, 2.7, 1.6], 12: [309, 29, 3.2, .9], 23: [285, 30, 3.7, 0], 22: [285, 35, 3.2, 0] }[id];
      if (BD) { k.g.updateMatrixWorld(true); const gi = k.g.matrixWorld.clone().invert(), d = ft(320, s + 1, 5).sub(ft(320, s, 5)), up = ft(320, s, 6).sub(ft(320, s, 5)), v = new T.Vector3(), O0 = ft(0, s, 0); k.g.traverse(o => { if (!o.isMesh) return; const hd = o.parent.scale.y > 6, m = gi.clone().multiply(o.matrixWorld), im = m.clone().invert(), p = o.geometry.attributes.position; let hit = 0; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); const u = ((hd ? xt : v.x) - BD[0]) / BD[1]; if (u <= 0) continue; hit = 1; const c = v.clone().sub(O0).dot(d) / 11; v.addScaledVector(d, BD[2] * u ** 1.35); if (BD[3] && c > .15 && v.x > xt - 6) v.addScaledVector(up, -BD[3] * (c - .15) ** 1.5); v.applyMatrix4(im); p.setXYZ(i, v.x, v.y, v.z); } if (hit) { p.needsUpdate = true; o.geometry.computeVertexNormals(); } }); }
    }
    // 管体に埋まった、ばね受けの丸いピンと細い板
    for (const [x, t, h] of [[276.5, 5, -.75], [276.5, 1.5, .1]]) lz([[0, RO(x) + h], [1.25, RO(x) + h], [1.45, RO(x) + h - .2], [1.45, RO(x) - 3]], silver, tg(x, t, roll), 24).userData.p = 'tube';
    for (const [x, t, l] of [[299.4, -.5, 5], [321.6, -3.5, 4.6]]) { const m = add(new T.BoxGeometry(l, 2.1, .4), silver, tg(x, t, roll)); m.position.z = 13.05; m.userData.p = 'tube'; }
    // 板の下を横切る支点の軸 (棒の向きに直角) と、裏寄りの玉の支柱
    // ポストはどれも管に垂直 (中心から外向き)。3 本の軸を、同じ幅で並んだ 2 本ずつのポストが両側から支えるので、軸も 4 本のキィも平行になる。
    // 軸の棒はキィ側の筒を貫く。ねじ頭の溝は裏側のポストに見える (写真で確認)
    for (const [x, p, q] of [[257.8, 8.9, -8.6], [281.4, 8.9, -8.6], [311, 5.7, -11.3]]) { cyl(ft(x, p, 2.7), ft(x, q, 2.7), .85, roll); slotHead(ft(x, q, 2.7), ft(x, q, 2.7).sub(ft(x, p, 2.7)), x < 258 ? .9 : x < 282 ? 1.5 : 1.2); for (const b of [p, q]) { const r = RO(x) + 2.7; post(x, TP + Math.atan2(b, r) * 180 / Math.PI, Math.hypot(b, r) - RO(x)); } }
    // 上の 2 本が横へずれないためのガイド: 背の高いドームの真ん中を 2 本分の幅で削り、先の丸い壁を両脇に残した形。底は管と同じ高さの平らな面
    { const g = tg(206.6, 3, roll), z0 = RO(206) - 1.4, r0 = 5.1, hw = 2.95, H0 = 9.3, pw = 3.6, rz = z => r0 * Math.sqrt(1 - (z / H0) ** pw), zt = H0 * (1 - (hw / r0) ** 2) ** (1 / pw), N = 28, M = 32;
      lz([[0, z0 - 4], [r0, z0 - 4], [r0, z0 + 1.45], [r0 - .15, z0 + 1.6], [0, z0 + 1.6]], silver, g, 56);
      const grid = f => { const v = [], ix = []; for (let a = 0; a <= N; a++) for (let b = 0; b <= M; b++) v.push(...f(zt * Math.sin(a / N * Math.PI / 2), b / M)); for (let a = 0; a < N; a++) for (let b = 0; b < M; b++) { const q = a * (M + 1) + b; ix.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1); } const m = new T.BufferGeometry(); m.setAttribute('position', new T.Float32BufferAttribute(v, 3)); m.setIndex(ix); m.computeVertexNormals(); return m; };
      for (const turn of [0, Math.PI]) for (const f of [
        (z, u) => { const r = Math.max(hw, rz(z)), a = Math.asin(Math.min(1, hw / r)), t = a + (Math.PI - 2 * a) * u; return [r * Math.cos(t), r * Math.sin(t), z0 + z]; },
        (z, u) => { const c = Math.sqrt(Math.max(0, rz(z) ** 2 - hw * hw)); return [c * (2 * u - 1), hw, z0 + z]; }]) { const e = grid(f); e.rotateZ(turn); add(e, silver, g); } } }
  // 裏側: レジスターキィと親指
  // レジスターキィ: 2026-12-27 の現物写真から。横顔 53127caf、真上 b46d15fa、裏 e2ec1624。孔の位置は本体の裏の写真 fcbfd95b と、キィの長さ (皿の中心から支点まで約 45 mm) から
  { const X = 196.6, h = 2.65, L = 43.6, RW = u => u < 0 ? u / .969 : u / .958, k = rocker(X, 180, h), x = X - L, R = RO(x), o = R + h; PH[24] = 180; const SG = Math.sign(V().crossVectors(k.ax, V(-L, 0, 0)).dot(V(0, 0, -1)));
    // 孔: 平らにさらった浅い座の真ん中に、真鍮の管が立つ
    { at0 = 'tube'; const g = at(x, 180, roll); recess(x, 180, 2.3, 5.1); lz([[1.35, R - 3], [1.35, R + .45], [1.55, R + .7], [2.1, R + .7], [2.35, R + .45], [2.35, R - 1.2]], dull, g); add(new T.CircleGeometry(1.4, 28), hole, g, false).position.z = R - .3; glow(24, g, R + .4, 2); at0 = 'post'; }
    { const g = at(x, 180, k.g); lz([[0, o + 2.65], [4.75, o + 1], [5, o + .8], [5, o - 1.1], [4.85, o - 1.25], [4, o - 1.25]], silver, g, 56); lz([[0, o - 2.8], [4.5, o - 2.8], [4.7, o - 2.65], [4.7, o - 1.2]], cork, g, 56).userData.t = 'pad'; }
    // 閉じた形でも皿の側がわずかに (1°) 持ち上がり、触れ板の革は管から約 1.5 mm。いっぱいに押すと革が管に触れる寸前まで下がり、皿は約 1.9 mm 開く (開閉の写真 4fb0dee5、35bf604b)
    H[24] = o => k.set(SG * (.0175 + 1.9 / L * o));
    const hw = smooth([[-45, .08], [-42.5, .8], [-40, 1.35], [-30, 1.4], [-16, 1.4], [0, 1.5], [3.5, 1.55], [7, 1.95], [12.5, 3.05], [17.5, 4], [23, 4.55], [27, 4.6], [31, 3.85], [33.5, 2.8], [35, 1.7], [35.8, .7], [36, .05]]), bt = via([[-45, 1.4], [-40.4, 1.2], [-39.9, -.8], [-28, -1], [-16, -1.2], [-5, -1.7], [0, -1.8], [3.4, -1.55], [7.2, -1], [12, -.5], [16.7, -.25], [21.5, 0], [28.6, .1], [35.7, 0], [36, 0]]);
    spine(X, 180, h, k, sq({ rd: smooth([[-45, 2.65], [-42, 2.8], [-36, 2.9], [-16, 3.1], [0, 3.3], [12, 3.4], [21, 3.3], [28.6, 2.9], [33.4, 2], [35.5, 1.1], [36, .6]]), sh: smooth([[-45, 2.5], [-40, 1.9], [-36, 1.9], [-10, 1.9], [0, 1.85], [5, 1.75], [12, 1.4], [21, 1.05], [28.6, .75], [34, .35], [36, .1]]), bt, hw, dm: u => ss(0, 14, u) }, RW), -43.6, 34.49);
    // 触れ板の先の裏に貼った革
    spine(X, 180, h, k, sq({ rd: u => bt(u) + .05, sh: u => bt(u) + .05, bt: u => bt(u) - .5, hw: u => hw(u) * .97, dm: () => 0 }, RW), 21.85, 34.4, cork);
    // 軸は 2 本のポストの玉を結ぶ直線 (管の丸みには沿わない)
    { const f = 26.4, H2 = 4.8, a = pol(X, 180 - f, H2), b = pol(X, 180 + f, H2), m = t => a.clone().lerp(b, t); post(X, 180 - f, H2); post(X, 180 + f, H2); cyl(a, b, .85, roll); slotHead(a, a.clone().sub(b)); rodEnd(b, b.clone().sub(a)); cyl(m(.11), m(.89), 1.8, k.g); }
    // 板ばね: 腕の中ほどに小ねじで留まり、筒のすぐ下を通って、先が溝の底を押す
    flat([[-18.5, -1.3], [-13, -1.45], [-7, -1.8], [0, -2.1], [6, -2.55], [12, -3.05], [18, -3.4], [20.5, -3.4]].map(([u, v]) => pol(X + u, 180, h + v)), k.g, u => 1.1 - .55 * u); springScrew(at(X - 17, 180, k.g), RO(X - 17) + h - 1.35); }
  finger(18, 180, true);
  // 親指のリングキィ: 現物写真 ef43b00b〜ad5dd3e2 (横顔 c91f6790)、組み付け c691ece3〜68a36a81。レバーは筒の脇で切れ込み、段のあと平らな刃になって、人差し指側のレバーの下へもぐる。管側に革が貼ってある
  { const A = -136, h = 5.7; rod(A, h, 226.7, 247.1); const k = hinge(A, h), LV = [[[-2.03, -2.21], [-1.65, -2.29], [-0.88, -2.57], 0.9], [[-2.81, -1.58], [-1.87, -0.82], [-0.66, -1.97], 1.3], [[-3.19, 0.08], [-2.0, -0.0], [-0.38, -1.2], 1.35], [[-2.27, 2.21], [-1.39, 1.37], [0.08, -0.95], 1.35], [[-0.37, 3.16], [-0.11, 1.87], [0.45, -1.3], 1.35], [[1.46, 2.91], [1.02, 1.49], [0.22, -1.89], 1.35], [[3.11, 1.5], [2.27, 0.38], [0.18, -2.66], 1.35], [[4.05, 0.73], [3.21, -0.38], [1.21, -2.96], 1.35], [[5.66, -0.17], [4.74, -1.6], [3.48, -3.63], 1.35], [[7.38, -0.86], [6.43, -2.4], [4.97, -4.35], 1.35], [[8.51, -1.58], [8.16, -2.75], [6.19, -5.03], 1.35], [[9.39, -2.58], [9.24, -2.77], [7.02, -5.49], 1.35], [[11.26, -4.59], [11.18, -4.68], [9.28, -6.55], 1.35], [[12.81, -6.58], [12.73, -6.65], [11.48, -7.89], 1.35], [[13.62, -8.12], [13.56, -8.18], [12.88, -8.84], 1.3], [[13.92, -9.19], [13.9, -9.22], [13.69, -9.33], 1]]; ringArm(18, -180, 239.7, A, h, k, 5.45, 7.55, 2.75); sleeve(A, h, 226.7, 247.1, k); rodTip(A, h, 247.1, 1); rings.push([k, 'T', .13]);
    profile(231.2, A, h, LV, k.g); strip(231.2, A, h, LV, 8, 15, .45, 1.3, 1, k); }

  // ---- 下管。RC Prestige の現物を 7 方向から写した写真を同時に合わせ、部品の立体位置を計算した値 (2026-12-27、誤差 約 0.5〜1 mm)。x = 位置、φ = 周方向、r = 管の中心からの距離 ----
  const ab = (x, phi, r) => { const a = phi * Math.PI / 180; return V(x, r * Math.sin(a), r * Math.cos(a)); }, hin = (phi, r) => key(ab(300, phi, r), V(1, 0, 0)), rh = (x, r) => r - RO(x);
  const tubeA = (phi, r, x0, x1, k, R = 1.75) => cyl(ab(x0, phi, r), ab(x1, phi, r), R, k ? k.g : roll);
  // 角の丸い稜の腕。点は写真で読んだ位置のまま
  const arch = (P, k, w = 1.35, e = .8, c = .9, tip = false) => gable(P, tip ? via([[0, w], [.6, w], [1, .12]]) : () => w, tip ? via([[0, e], [.7, e], [1, .25]]) : () => e, tip ? via([[0, c], [.75, c], [1, .3]]) : () => c, k.g);
  // 休みの姿勢 (皿が開いた形) で読んだ形を、閉じた姿勢を基準にした部品の中へ置く
  const atRest = (k, a) => { const p = new T.Group(), g = new T.Group(); p.position.copy(k.c); g.position.copy(k.c).negate(); p.setRotationFromAxisAngle(k.ax, -a); p.add(g); k.g.add(p); return { g, c: k.c, ax: k.ax }; };
  // 触れ板。[x, φ, 上の面の r]
  const touch = (P, w, e, c, k) => leaf(P.map(([x, f, r]) => ab(x, f, r - e(x) - c(x))), w, e, c, k.g);
  // 触れ板は裏が平面 (ユーザーの指摘 2026-12-27)。n = その面の向き。奏者の右へ y0 から y1 まで進む間に、面の向きを n にそろえる
  const even = (n, y0, y1) => (N, p) => N.lerp(n, ss(y0, y1, -p.y));
  const dome = (d, D) => { const v = Math.min(1, Math.max(0, d / D)); return Math.sqrt(1 - (1 - v) ** 2); }, crown = (f, D = .1) => (x, u) => f(x, u) * dome(1 - u, D), tipW = (T2, D = .13) => { const f = smooth(T2); return (x, u) => f(u) * dome(1 - u, D) + .02; }; // 指の当たる端は丸い
  for (const id of [8, 6, 5]) finger(id, 0, true);
  // 右手のリングキィ (2026-12-27 の現物写真から。単体 953d5953、横顔 eb10b8b4、組み付け 7e01a86f、開閉 93c78bf7 と 1c05cfd3)
  // 横顔の腕が筒を包む所。上管のリングキィと同じ形
  const wrap = [[[1.24, 3.14], [.7, 1.96], [.16, -1.46], 1.35], [[-1.06, 3.26], [-.94, 1.91], [-.08, -2.08], 1.35], [[-2.39, 2.3], [-2.04, 1.3], [-.17, -2.76], 1.35], [[-3.1, -.4], [-2.1, -.3], [-1.2, -1.6], 1.25], [[-1.9, -2.3], [-1.4, -1.7], [-.9, -1.5], .9]];
  // ポストの台座と留めねじの座は 1 枚の板で、円が 2 つ、くびれでつながった 8 の字 (ユーザーの指摘 2026-12-27、写真 bdb653f4・8c96c650・ad065c84)。xp = ポスト、xs = ねじ
  const tab = (xp, xs, phi, ang) => { const R0 = RO((xp + xs) / 2), s = Math.sign(xs - xp), D = Math.abs(xs - xp), Rp = 2.65, Rs = 2.9, H = .42, G = at(0, phi, roll), g = new T.BufferGeometry(), P = [], I = [], N = 96, warp = g => { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const t = a.getY(i) / R0, r = R0 + a.getZ(i); a.setXYZ(i, a.getX(i), r * Math.sin(t), r * Math.cos(t)); } g.computeVertexNormals(); return g; };
    const C = (d, r) => Math.sqrt(Math.max(0, r * r - d * d)), W = u => Math.max(C(u, Rp), C(u - D, Rs), u > 0 && u < D ? Math.min(2.6, 1.85 + .27 * (u - (D + Rp - Rs) / 2) ** 2) : 0); let m = 0;
    for (let i = 0; i <= N; i++) { const t = i / N, u = -Rp + (D + Rp + Rs) * (t - Math.sin(4 * Math.PI * t) / (4 * Math.PI) * .7), w = i % N ? W(u) : 0, b = Math.min(w, .14), row = [[-w, -.5], [-w, H - .14], [-w, H - .14], [-w + b, H], [-w + b, H]]; for (let j = 1; j < 24; j++) { const v = (w - b) * (j / 12 - 1); row.push([v, Math.hypot(u - D, v) < 1.8 ? -.3 : H]); } row.push([w - b, H], [w - b, H], [w, H - .14], [w, H - .14], [w, -.5]); m = row.length; for (const [v, z] of row) P.push(xp + s * u, v, z); }
    for (let i = 0; i < N; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; s > 0 ? I.push(a, b, a + 1, b, b + 1, a + 1) : I.push(a, a + 1, b, b, a + 1, b + 1); }
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); add(warp(g), silver, G);
    const L = (p, mat) => { const q = new T.LatheGeometry(p.map(([r, z]) => new T.Vector2(r, z)), 40); q.rotateX(Math.PI / 2); q.translate(xs, 0, 0); add(warp(q), mat, G); };
    L([[1.36, -.1], [1.56, H - .02], [1.56, H - .02], [1.62, H + .012], [1.62, H + .012], [2.15, H + .012], [2.2, H - .05]].reverse(), silver); // ねじの沈む皿穴の縁
    L([[1.4, .02], [1.3, .1], [.8, .15], [0, .17]], dull); const sl = add(new T.BoxGeometry(2.5, .34, .06), hole, G, false); sl.position.set(xs, 0, R0 + .15); sl.rotation.z = ang; };
  // 右手 E♭・D♭ キィの軸のポストの首: 広い台座からなめらかにすぼまり、球のすぐ下に細い輪。針ばねの貫通穴が輪の下にある (写真 25311cf0、83da5e92)
  const neck = (x, phi, r) => { const g = at(x, phi, roll), R = RO(x); lz([[0, R - 1], [2.7, R - 1], [2.7, R + .15], [2.55, R + .32], [2.1, R + .95], [1.72, R + 1.9], [1.48, R + 3.1], [1.4, R + 4.4], [1.42, r - 2.6], [1.5, r - 2.2], [1.78, r - 2.08], [1.82, r - 1.9], [1.74, r - 1.72], [0, r - 1.6]], dull, g, 40); return g; };
  // 球を載せたあと、上の部分を軸と同じ向きの円筒に削ったポスト (ユーザーの説明と写真 7ba62723、872c12ae、99728856)。B = 球の半径、c = 円筒の半径、e = 端の面の位置 (球と円筒が出会う所)。
  // 角度は管の真外から右手側へ測る。削ってあるのは p0 から p1 まで: 左手側 (管体の外側) は 70 度までで球が大きく残り、右手側 (長い軸の側) は首の近くまで回り込む
  const lathed = new T.MeshStandardMaterial({ color: 0xb9ab6e, metalness: 1, roughness: .42, envMapIntensity: .6, side: T.DoubleSide });
  const core = new T.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 1, roughness: .26, envMapIntensity: .8 }); // 芯金の鋼
  const cpost = (x, phi, r) => { neck(x, phi, r); const B = 2.65, c = 1.6, e = Math.sqrt(B * B - c * c), al = Math.asin(e / B), D = Math.PI / 180, p0 = -70 * D, p1 = 128 * D, a = phi * D, out = V(0, Math.sin(a), Math.cos(a)), ax = V(1, 0, 0), g = new T.Group();
    g.position.copy(ab(x, phi, r)); g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V().crossVectors(ax, out), ax, out)); roll.add(g);
    add(new T.LatheGeometry(Array.from({ length: 25 }, (_, i) => { const t = al * (i / 12 - 1); return new T.Vector2(B * Math.cos(t), B * Math.sin(t)); }), 32, p1, 2 * Math.PI + p0 - p1), dull, g);
    add(new T.LatheGeometry(Array.from({ length: 41 }, (_, i) => new T.Vector2(c - (i % 2) * .02, e * (i / 20 - 1))), 44, p0, p1 - p0), lathed, g); // 旋盤の削り目が細い輪になって残る
    for (const q of [p0, p1]) { const sh = new T.Shape(); sh.absarc(0, 0, B, -al, al, false); sh.closePath(); const f = new T.ShapeGeometry(sh, 24); f.rotateY(q - Math.PI / 2); add(f, lathed, g); } // 境の段
    for (const q of [-1, 1]) { const m = add(new T.CircleGeometry(c, 36), lathed, g); m.rotation.x = -q * Math.PI / 2; m.position.y = q * e; } };
  // 管に直角な断面 (y, z の多角形) を x の向きへ伸ばした部品
  const slice = (P, x0, x1, par, mat = silver, bv = .2) => { const m = add(new T.ExtrudeGeometry(new T.Shape(P.map(q => new T.Vector2(...q))), { depth: x1 - x0 - 2 * bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 2 }), mat, par.g); m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, 1), V(1, 0, 0))); m.position.x = x0 + bv; return m; };
  const nylon = new T.MeshStandardMaterial({ color: 0xece6d6, roughness: .45, metalness: 0 });
  { const A = -44.2, h = rh(382, 22.3), k = hinge(A, h); rod(A, h, 345.1, 418.4, [345.1, 418.4], 1.4, 2); sleeve(A, h, 345.1, 418.4, k);
    cup(9, -1, k, 1.9); // 皿の腕: ゆるい S 字。筒のすぐ先の管側の段は、下を通る針ばねの逃げ
    profile(349.5, A, h, [[[12.9, -8.4], [12.6, -8.5], [12.1, -8.75], .12], [[12, -6.9], [10.9, -7.5], [10.3, -7.9], .8], [[10.9, -5.5], [9.5, -6.5], [8.6, -7.3], 1.3], [[8.8, -3.5], [7.7, -4.8], [6.3, -6.3], 1.4], [[6.5, -1.8], [5.5, -3.1], [4.3, -5.1], 1.45], [[5, -.5], [4.2, -1.8], [3.3, -4.6], 1.45], [[4.3, .2], [3.3, -1], [3, -2.5], 1.45], [[3.3, 1.7], [2.2, .5], [1.4, -2.1], 1.4], ...wrap], k.g);
    for (const [id, x, ri, ro] of [[8, 365.7, 6, 7.5], [6, 391.9, 5.8, 7.45], [5, 414, 6.65, 8]]) ringArm(id, 0, x, A, h, k, ri, ro, 3);
    // 連動の腕 (下管側): 上管側と鏡写しの Z 形。先の薄い舌が上管側の T 字の板の下に入り、右手の輪を押さえると板を外へ押して上管の皿も閉じる
    link([[342.2, 4.6, 342.2, -0.4, -21.9, 3.95, 3.95], [345, 4.6, 345, -0.4, -21.9, 3.95, 3.95], [349, 4.8, 350, -0.4, -21.9, 3.95, 3.95], [350.8, 6.673, 352.2, 2.073, -21.5, 3, 3], [352.4, 9.655, 354.4, 5.255, -20.8, 2.2, 2.2], [353.8, 12.34, 356.4, 8.738, -20.2, 2, 2], [355.4, 14.13, 358.4, 11.13, -19.6, 2, 2], [358, 15.2, 360.6, 12.4, -19.2, 2, 2], [365, 15.3, 365, 12.7, -19, 2.2, 2.2]], k);
    pad(334.8, 343.5, -.3, 4.5, 17.9, 18.95, .8, .2, k); pad(334.9, 349.6, -.2, 4.4, 16.9, 18, .5, .1, k, cork); // 管側のコルクは、離したとき管に載って輪の高さを決める
    needle(A, h, 345.1, 374.6, -1, k); tab(345.1, 351.3, A, .6); tab(418.4, 412.2, A, 1.4); }
  // 右手薬指の E トリルキィ (実音 A / E)。筒の両脇に棒をろう付けし、片方が輪の間へ、片方が皿へ伸びる。触れ板の根元の低い所は、上を通るリングキィの筒の逃げ
  { const A = -60.7, h = rh(389, 20.7), k = hinge(A, h); rod(A, h, 374.9, 402.9, [374.9, 402.9], 1.4, -1); sleeve(A, h, 374.9, 402.9, k); cup(7, -95.2, k, 2.2, 6, .5);
    const P = [[376.2, -53.6, 20.3], [388, -53.4, 20.2], [396, -52, 19.7], [400.2, -44, 18.5], [401.3, -36, 18.2], [401.5, -28.5, 18.9], [401.9, -20, 19.4], [402.3, -9, 19.6], [402.7, 1, 19.6], [402.9, 12.3, 19.4]];
    leaf(P.map(q => ab(...q)), (x, u) => via([[0, .95], [.5, 1.05], [.68, 1.3], [.8, 1.5], [.92, 1.4], [.97, 1.05], [1, .3]])(u), () => .55, (x, u) => .35 + .75 * ss(.66, .76, u) - .5 * ss(.94, 1, u), k.g, silver, null, true);
    leaf(P.slice(5).map(([x, f, r]) => ab(x, f === 12.3 ? 14.6 : f, r - 1)), (x, u) => via([[0, 1.15], [.4, 1.35], [.85, 1.25], [.95, .85], [1, .3]])(u), () => .48, () => 0, k.g, cork);
    arch([ab(401.6, -67, 20.1), ab(391, -67.2, 19.9), ab(384.5, -68.5, 19.8), ab(379.5, -73, 20.1), ab(375.4, -80, 20.6), ab(372.4, -88, 21), ab(370.36, -95.2, RO(370) + 6.3)], k, 1.6, .7, .7, true);
    needle(A, h, 374.9, 396, -1, k); }

  // 低音側の 4 本の軸。LR = 右手 D (孔 1)、その真下の VR = 右手 E (孔 2)、斜め上の UF = 右手 E♭ (孔 3) と D♭ キィ (孔 4、実音 F♯)、TF = 左手 E♭ の長い筒。キィ名はどれも実音
  // 動きの連動 (ユーザーが確定): 右手 D と左手 2、右手 E と左手 3 はいつも一緒。右手 D・E は V 字の板で右手 E♭ も下げる。左手 1 は右手 E♭ を押し上げて閉じる。左手 4 は引っ掛けてあるだけなので、右手の D♭ キィでは動かない
  const LR = 23, VR = 18.4, UF = 12, UR = 23.9, TF = 31, TR = 19.9;
  // 球が 2 段のポストと、D♭ キィの回転止めの棒
  add(new T.SphereGeometry(2.1, 24, 16), silver).position.copy(ab(427.6, 0, VR)); { const a = V(427.6, 0, 20.7), b = V(428.3, -11.2, 20.8); cyl(a, b, 1.1, roll).userData.t = ''; add(new T.SphereGeometry(1.1, 18, 12), silver).position.copy(b); }
  { rod(0, rh(428, LR), 427.6, 547.9, [427.6, 547.9], 1.4, 2); const k = hin(0, LR), a = cup(1, -53.5, k, 3), q = atRest(k, a); tubeA(0, LR, 429.2, 546, k);
    hub([B[1][1], 0, rh(B[1][1], LR) + .2], k); arch([ab(B[1][1], 9, 24.2), ab(B[1][1], 2, 25.1), ab(B[1][1], -12, 25.4), ab(B[1][1], -27, 25), ab(B[1][1], -41, 24), ab(B[1][1], -53.5, 22.4)], q, 1.4, .8, .9, true);
    // 外側の下の触れ板
    leaf([[468.7, -3, 22.3], [458, -3.1, 22.2], [451, -4.1, 21.5], [447.6, -6.3, 20.3], [445.2, -9.6, 18.2], [443.4, -13.8, 16.6], [442, -20, 15.1], [440.5, -28, 13.3], [439.8, -33.2, 12.2]].map(p => V(...p)), tipW([[0, .9], [.4, 1.1], [.49, 1.8], [.57, 3], [.67, 4.5], [.77, 5.3], [.87, 5.5], [1, 5.2]], .2), (x, u) => .8 - .55 * ss(.4, .7, u), crown((x, u) => .3 + 1.15 * ss(.45, .72, u), .2), q.g, silver, even(V(0, -.218, .976), 9, 14), true);
    // かぎ形の腕: 左手 E♭ の長い筒を上からまたぎ、先は離したとき管に埋めた丸いコルクに載って、皿の開く量を決める
    profile(430.9, 0, rh(430.9, LR), [[[-1.9, -2.3], [-1.4, -1.7], [-.9, -1.5], .8], [[-2.8, -.4], [-2, -.3], [-1.2, -1.6], 1.05], [[-2, 1.5], [-1.6, 1], [-.3, -1.8], 1.1], [[.4, 2.1], [.4, 1.6], [.6, -1.9], 1.1], [[4, 1.9], [3.8, 1.2], [3.4, -1.7], 1.1], [[7.4, 1.4], [7, .6], [6.6, -2.4], 1.1], [[10.8, .1], [10.2, -.7], [9.4, -3.6], 1.1], [[13.8, -1.9], [13, -2.5], [11.6, -3.9], 1.1], [[16, -5.2], [15, -5.4], [12.7, -6], 1.1], [[16.6, -9], [15.7, -8.9], [12.2, -8.6], 1.1], [[15.7, -12], [14.9, -11.6], [11.6, -11.2], 1.1], [[14.2, -13.4], [13.8, -13], [11.8, -13], 1]], q.g);
    needle(0, rh(521, LR), 547.9, 521, 1, k); tab(547.9, 542.2, 0, .8); tab(427.6, 433.2, 0, 2.2); }
  { rod(0, rh(428, VR), 427.6, 510.6, [], 1.3, 2); flatPost(510.6, 0, rh(510.6, VR)); tab(510.6, 505, 0, .5); const k = hin(0, VR), P = [506, 0, rh(506, VR)]; cup(2, 56, k, 2.6); tubeA(0, VR, 429.6, 509, k, 1.65);
    arch([ab(B[2][1], -8, 18.9), ab(B[2][1], 4, 20.3), ab(B[2][1], 16, 21.5), ab(B[2][1], 32, 22), ab(B[2][1], 46, 20.6), ab(B[2][1], 56, RO(505) + 3.9)], k, 1.4, .7, .8, true);
    // 外側の上の触れ板
    leaf([[450, -2.4, 18.6], [442, -2.6, 18.6], [436, -4, 18.6], [431.6, -7.6, 18.3], [428.8, -12, 17.1], [427.2, -18.5, 15.5], [426.3, -24.5, 13.9], [425.7, -29.4, 12.6]].map(p => V(...p)), tipW([[0, .9], [.38, 1.2], [.48, 1.8], [.56, 2.9], [.66, 4.3], [.77, 5.1], [.87, 5.3], [1, 5]], .21), (x, u) => .8 - .55 * ss(.4, .7, u), crown((x, u) => .3 + 1.15 * ss(.45, .72, u), .21), k.g, silver, even(V(0, -.25, .968), 7, 12), true);
    profile(434.9, 0, rh(434.9, VR), [[[-1.8, -2.1], [-1.4, -1.6], [-.9, -1.4], .8], [[-2.6, -.4], [-1.9, -.3], [-1.2, -1.5], 1.05], [[-1.8, 1.6], [-1.5, 1.1], [-.2, -1.6], 1.1], [[.6, 2.2], [.6, 1.7], [1, -1.5], 1.1], [[3.6, 3], [3.6, 2.2], [4, -.6], 1.1], [[7, 4.3], [7.1, 3.4], [7.6, .9], 1.1], [[11, 4.7], [10.9, 3.8], [10.3, 1.3], 1.1], [[15, 3.3], [14.4, 2.6], [12.8, .3], 1.1], [[17.8, 0], [16.9, -.2], [13.6, -2], 1.1], [[18.8, -4], [17.9, -4], [14, -5], 1.1], [[18.4, -8], [17.6, -7.8], [14.2, -8.2], 1.1], [[17.2, -9.6], [16.8, -9.2], [14.8, -9.2], 1]], k.g);
    // 針ばねはキィの側に付き、管の溝を押す
    cyl(ab(483.8, 0, VR - 1.4), ab(483.8, 0, 14.6), 1.25, k.g); springs.push({ k: k.g.userData.key, m: add(new T.TubeGeometry(new T.CatmullRomCurve3([V(484.6, 0, 15.1), V(492, 0, 14.7), V(500, 0, 14)]), 20, .27, 8), steel, k.g), M: 9, s0: 1 }); }
  // 右手 E♭ と D♭ キィは、ベル側の球のポストからねじ込む 1 本の芯金を分け合う。上管側の 2 本のポストは頭が短い円筒
  { rod(UF, rh(457, UR), 438.5, 477.9, [], .85, 1); cyl(ab(440, UF, UR), ab(476, UF, UR), .9, roll, core); neck(477.9, UF, UR); add(new T.SphereGeometry(2.3, 28, 18), silver).position.copy(ab(477.9, UF, UR)); cpost(438.5, UF, UR); cyl(ab(436.4, UF, UR), ab(436.7, UF, UR), .62, roll, hole); cyl(ab(436.37, UF, UR), ab(436.7, UF, UR), .42, roll, core); // 芯金の先は、上管側のポストの端の面の小さな孔からのぞく (写真 99728856)
    cpost(457.2, UF, UR);
    const k = hin(UF, UR), a = cup(3, -58.4, k, 3), q = atRest(k, a); tubeA(UF, UR, 459.5, 476.6, k);
    // 棒の裏は、D♭ キィの触れ板の付け根のえぐれと平行に、同じすき間で反り上がってから触れ板へ曲がる (ユーザーの説明と写真 75b6c224)
    // 内側の下の触れ板。太い棒のまま軸の上を走り、先の腕が長い軸をまたいで皿へ下りる。皿へのアームは軸と直角の一直線 (ユーザーの指摘 2026-12-27。孔 1〜4 とも)
    // 断面は、下の縁から頂まで一続きの丸い面。高さは真横の写真 4acabd85 に重ねて合わせた
    const under = smooth([[438, 30.4], [440, 29.9], [442, 29], [444, 28.1], [446.5, 27.05], [449.5, 26.2], [452, 25.9], [456, 25.7]]), nest = ([x, y, z]) => [x, y, x > 456 || y < 1 ? z : z + Math.min(.7, Math.max(0, under(x) + .12 * Math.max(0, 5 - y) - z)) * ss(1, 2, y)];
    leaf([[474, 5, 25.5], [464, 5, 25.6], [459, 5, 25.8], [455, 5, 26.1], [452, 5, 26.4], [449.5, 4.9, 26.85], [447.2, 4.2, 27.55], [445.3, 2.2, 28.4], [444, -1.1, 28.3], [442.8, -6.2, 26.8], [441.6, -12.8, 24.8], [440.3, -19.6, 22.7]].map(p => V(...p)), tipW([[0, 2], [.44, 2.1], [.55, 3.1], [.68, 4.6], [.8, 5.2], [.9, 5.4], [1, 5.2]], .125), (x, u) => .4 - .15 * ss(.55, .75, u), crown((x, u) => smooth([[0, 1.3], [.185, 1.5], [.28, 1.8], [.35, 1.95], [.41, 2.2], [.455, 2.5], [.5, 2.6], [.55, 2.3], [.625, 1.85], [.74, 1.65], [.87, 1.5], [1, 1.4]])(u), .15), q.g, silver, even(V(0, -.29, .957), 1, 6), true, false, nest);
    arch([ab(B[3][1], 17, 24.6), ab(B[3][1], 12, 27.4), ab(B[3][1], 4, 29.5), ab(B[3][1], -8, 30.3), ab(B[3][1], -22, 29.2), ab(B[3][1], -38.3, 26.6), ab(B[3][1], -58.4, 21.3)], q, 1.5, .9, 1, true);
    // 左手 E♭ に押し上げられる小さな羽根と、その裏のコルク
    // 上の面は屋根形で真ん中に尾根が通り、途中で折れて下を向く。横は詰まった板 (写真 4acabd85、7658c4df)
    gable([[5.5, 25.9], [7.2, 25.2], [8.8, 24.4], [9.9, 23.6], [10.8, 22.5], [11.4, 21.4], [11.75, 20.6]].map(q => V(463.9, ...q)), () => 1.5, () => .45, () => .75, q.g);
    slice([[5, 25.4], [8.7, 24.3], [10.6, 22.5], [11.6, 20.7], [9.5, 21.2], [6.4, 22.3]], 462.4, 465.4, q, silver, .05); slice([[11.8, 20.72], [11.7, 20.25], [9.3, 20.6], [6.6, 21.6], [6.5, 22.25], [9.5, 21.2]], 462.5, 465.3, q, cork, .1);
    needle(UF, rh(463.5, UR), 477.9, 463.5, 1, k, 0, 0, true);
    // 外側の 2 枚の下へ回る丸棒と、V 字の切り欠きのある丸い板。D か E を押すと、板ごとこのキィも下がる
    // 板は 2 枚の触れ板の裏に隠れ、正面からはすき間に切れ込みだけが見える (写真 8211a2b5)。板の面は触れ板の裏とおよそ向き合い、傾きは約 6 度ゆるい (写真 684c4d65)
    { const c = new T.CatmullRomCurve3([[443.6, -5, 26.6], [441.6, -9.5, 23.8], [439, -14.6, 21.2], [436.4, -18.4, 18.4], [434.9, -20.2, 15.6], [434.6, -20.3, 12.4]].map(p => V(...p)), false, 'centripetal'); add(new T.TubeGeometry(c, 40, 1.15, 12), silver, q.g);
      const s = new T.Shape(), g = new T.Group(); s.moveTo(0, -1.6); s.lineTo(-2.2, -4.1); s.absarc(0, 0, 4.7, -Math.PI / 2 - .48, Math.PI * 1.5 - 2 * Math.PI + .48, true); s.lineTo(0, -1.6);
      g.position.set(434.7, -19.6, .5); g.rotation.x = .11; q.g.add(g);
      for (const [d, z, m] of [[1.6, 11.05, silver], [.5, 12.85, cork]]) add(new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: .12, bevelSize: .12, bevelSegments: 2, curveSegments: 24 }), m, g).position.z = z; } }
  // D♭ キィ (実音 F♯ / C♯): 触れ板・短い筒・左手 E♭ の筒をまたぐ腕・皿が一体。押すと皿が開く
  { const k = hin(UF, UR); tubeA(UF, UR, 440.8, 454.9, k); cup(4, 71, k, 2.2, 4.9, -.4); needle(UF, rh(443, UR), 457.2, 443, 1, k);
    // 触れ板の棒は、筒のベル側の端から筒に沿って細く始まり、上管側のポストの真上で厚くなって触れ板へ曲がる。
    // 付け根の裏は、削ったポストの円筒と同じ中心の丸い溝。軸のまわりに回っても、ポストをよけたまま動く (ユーザーの説明と写真 bc470055、fdc3b240)
    const O = ab(438.5, UF, UR), groove = ([x, y, z]) => { const d = x < 436.2 ? (436.2 - x) / 1.5 : Math.max(0, x - 440.8) / .5, R = d < 1 ? 1.85 * Math.sqrt(1 - d * d) : 0, dy = y - O.y, h = Math.sqrt(Math.max(0, R * R - dy * dy)); return [x, y, Math.max(z, O.z + (Math.abs(dy) < R ? h : -99))]; };
    // 表も、上管側のポストの上の山からベル側のポストへ向かってえぐれた曲線で下り、ポストの手前で筒と同じ高さになる。断面は下の縁から頂まで一続きの丸い面 (写真 b3578761、4acabd85)
    leaf([[454.9, 5, 24.65], [452, 4.9, 24.7], [449.5, 4.75, 24.75], [446.5, 4.6, 24.9], [443.5, 4.7, 25], [441, 4.7, 25.1], [438.4, 4.2, 25.3], [435.7, 2.7, 25.9], [433.2, -.5, 27.3], [431.3, -4.9, 27.9], [430, -10, 27.6], [429, -16.7, 27.1]].map(p => V(...p)),
      tipW([[0, .8], [.08, 1], [.14, 1.15], [.21, 1.5], [.29, 2.1], [.35, 2.5], [.41, 2.65], [.5, 2.95], [.6, 3.9], [.72, 5], [.85, 5.25], [1, 5.2]], .14), (x, u) => via([[0, .25], [.21, .4], [.41, .5], [.55, .5], [.72, .25]])(u), crown((x, u) => smooth([[0, .25], [.08, .2], [.14, .55], [.21, 1.2], [.285, 2.3], [.35, 3.3], [.41, 4], [.49, 4.25], [.58, 3.4], [.69, 2.45], [.82, 1.85], [1, 1.4]])(u), .16), k.g, silver, even(V(0, -.075, .997), 2, 7), true, false, groove);
    leaf([[431.2, -5.4, 26.95], [430, -10, 26.6], [429.2, -15.4, 26.2]].map(p => V(...p)), (x, u) => via([[0, 2.6], [.5, 4.2], [.8, 4], [1, .5]])(u), () => .8, () => 0, k.g, cork);
    arch([V(B[4][1], 5, 24.2), V(B[4][1], 8, 24.1), V(B[4][1], 12, 22.8), V(B[4][1], 15.1, 19.6), V(B[4][1], 16.6, 16.1), V(B[4][1], 17, 12), ab(B[4][1], 71, RO(446) + 4.7)], k, 1.4, .8, .9, true);
    // 皿の縁の上に立つ門の形の輪。両足は皿に付き、左手 4 の先の白い丸棒を上からまたぐ (写真 e3d0bb9e、f2e7a1c0 から位置を計算)
    { const c = new T.CatmullRomCurve3([[14.2, 8.6], [15.2, 10.6], [17, 11.7], [19.1, 11.5], [20.5, 9.9], [20.8, 7.6], [19.8, 5.2], [18.4, 3.6], [16.6, 2]].map(p => V(...p, 0)), false, 'centripetal'), Q = c.getPoints(48), n = Q.map((p, i) => { const d = V().subVectors(Q[Math.min(48, i + 1)], Q[Math.max(0, i - 1)]).normalize(); return V(-d.y, d.x, 0); }), s = new T.Shape([...Q.map((p, i) => p.clone().addScaledVector(n[i], .55)), ...Q.map((p, i) => p.clone().addScaledVector(n[i], -.55)).reverse()].map(p => new T.Vector2(p.x, p.y)));
      const g = new T.ExtrudeGeometry(s, { depth: 1.8, bevelEnabled: true, bevelThickness: .12, bevelSize: .12, bevelOffset: -.12, bevelSegments: 2 }), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getX(i), z = a.getY(i), x = a.getZ(i); a.setXYZ(i, 437.3 + x + .45 * Math.max(0, 20.6 - Math.hypot(y, z)), y, z); } g.computeVertexNormals(); add(g, silver, k.g); } }
  // 左手 1 (E♭): 触れ板と 1 本の長い筒、先の小さな金具。金具の足は管のコルクに載って止まり、肩が右手 E♭ の羽根を押し上げる
  { const h = rh(400, TR), k = hinge(TF, h); rod(TF, h, 345.7, 467.4, [345.7, 467.4], 1.4, 2); tubeA(TF, TR, 346.8, 466.3, k);
    slice([[2.7, 15.35], [5.9, 14.3], [7.2, 15.4], [9, 14.9], [12, 15.6], [13, 17.6], [12.2, 19.9], [8, 20.2], [7, 18.2], [3.4, 17]], 462.4, 465.3, k);
    // 棒は触れ板と同じ向きの平たい板から出て、筒のわきへ段で寄る。触れ板は平らで、裏は平面 (ユーザーの指摘。位置と向きは写真 4 方向から計算)
    { const n1 = V(.029, .552, .833); leaf([[375.2, 12.6, 15.6], [366, 12.7, 15.6], [357.6, 12.8, 15.5], [355.9, 14.7, 14.1], [354.2, 16.6, 12.7], [345, 16.8, 12.5], [337.5, 16.9, 12.3], [334, 17.1, 11.9], [331.3, 17.8, 10.7], [329.9, 19.2, 9.5], [328.9, 22.9, 6.9], [327.6, 29.3, 2.6]].map(p => V(...p)), tipW([[0, 1.15], [.64, 1.15], [.71, 1.7], [.77, 3.3], [.82, 4.5], [.88, 4.85], [.94, 4.6], [1, 4.3]], .07), (x, t) => 1.3 - .8 * ss(.64, .8, t), crown((x, t) => .35 + .65 * ss(.68, .82, t), .1), k.g, silver, N => N.copy(n1)); }
    needle(TF, rh(432.4, TR), 467.4, 432.4, -1, k, 7.5, .7); levers.push([k, 'F:L', -.2]); tab(345.7, 351.6, TF, .9); tab(467.4, 461.6, TF, .3); }
  at0 = 'tube';
  // 管に埋めた、足の受けの丸いコルク。真ん中の四角い所は足の当たった凹み
  for (const [x, f] of [[463, 17], [431.4, 51.5]]) { const g = at(x, f, roll), R = RO(x); lz([[0, R + .35], [2.1, R + .35], [2.3, R + .2], [2.3, R - 1]], cork, g, 32); const m = add(new T.BoxGeometry(1.7, 1.7, .1), new T.MeshStandardMaterial({ color: 0x9c7a50, roughness: 1 }), g, false); m.position.z = R + .33; }
  at0 = 'post';
  // 左手小指 2・3・4 (D・E・F♯)。支点の軸は、裏寄りの球のポストから、管に埋めた半円の小板のねじ孔へ斜めに通る。支点から先は背の高い平たい棒で、先に白い樹脂の丸棒
  // P = 触れ板から S 字の所までの上の面 [x, φ, r]、Q = 支点から先の上の面 [x, 支点からの高さ]。a = 軸に沿った棒の位置 (球の中心から)、gaps = 隣の支点の逃げ
  { const lev = (xp, rb, P, Q, a, w, th, c, gaps, bt, x1, pin, brl) => { const low = rb < 22, B = ab(xp, 84, rb), C = low ? ab(xp, 47, 13.6) : ab(xp, 45, 15.8), A = B.clone().sub(C).normalize(), N = V(0, -A.z, A.y), k = key(B.clone().add(C).multiplyScalar(.5), A.clone()), pt = (x, n, q = a) => B.clone().addScaledVector(A, q).addScaledVector(N, n).setX(x), n0 = via(Q);
      const f0 = smooth(w), W = x => f0(x) * dome(x - P[0][0], 5.4) + .02, c0 = smooth(c), Y = x => c0(x) * dome(x - P[0][0], 7), t0 = smooth(th), E = x => (t0(x) - c0(x)) / 2; // 身は触れ板から支点までひと続き。th = 厚み
      const top = new T.CatmullRomCurve3([...P.map(([x, f, r, s]) => s ? pt(x, r, f) : ab(x, f, r)), ...Q.map(([x, n]) => pt(x, n))], false, 'centripetal').getPoints(140); // 上の面の頂の線。先の丸みでは縁の高さを保ち、頂のほうを縁へ下ろす (前は逆で、端から見ると縁が波打っていた。ユーザーの指摘 2026-12-27)。細かく刻んでから厚みを引くので、厚みが変わる所でも上の面はなめらか
      leaf(top.map(p => p.addScaledVector(N, -E(p.x) - c0(p.x))), W, E, Y, k.g, silver, Object.assign(M => M.copy(N), { even: true }));
      // 背の高い平たい棒: 上の縁は触れ板の続き、下の縁に隣の支点の丸い逃げ
      const s = new T.Shape(), xs = []; for (let x = Q[0][0]; x < x1; x += 1) xs.push(x); xs.push(x1); xs.forEach((x, i) => s[i ? 'lineTo' : 'moveTo'](x, n0(x) - .5)); s.lineTo(x1, bt[bt.length - 1][1]);
      const cuts = [...bt.map(([x, n]) => [x, n]), ...gaps.flatMap(g => { const b = via(bt)(g), R = 2.05; return b > 2.2 ? [] : Array.from({ length: 13 }, (_, i) => { const t = Math.PI * i / 12; return [g - R * Math.cos(t), b + Math.max(0, 2.5 - b) * Math.sin(t)]; }); })].filter(([x, n], i) => i >= bt.length || !gaps.some(g => Math.abs(x - g) < 2.05)).sort((p, q) => q[0] - p[0]); cuts.forEach(([x, n]) => { if (x < x1) s.lineTo(x, n); });
      const hw = 1.22, m = add(new T.ExtrudeGeometry(s, { depth: 2 * hw - .3, bevelEnabled: true, bevelThickness: .15, bevelSize: .15, bevelOffset: -.15, bevelSegments: 2 }), silver, k.g); m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(1, 0, 0), N, A.clone().negate())); m.position.copy(pt(0, 0, a + hw - .15));
      cyl(pt(x1 - 1, pin[0]), pt(pin[1], pin[0]), .95, k.g, nylon); add(new T.SphereGeometry(.95, 18, 12), nylon, k.g).position.copy(pt(pin[1], pin[0]));
      cyl(pt(xp, 0, brl[0]), pt(xp, 0, brl[1]), 1.65, k.g); cyl(C.clone().addScaledVector(A, -.8), B, .95, roll);
      // 高いポスト: 太い首が球へ細くなる
      { const g = at(xp, 84, roll), R = RO(xp); lz([[0, R - 1], [2.85, R - 1], [2.85, R + .1], [2.65, R + .35], [1.95, R + 1.1], [1.7, R + 1.9], [1.95, (R + rb) / 2], [2.2, rb - 2], [0, rb - 1]], dull, g, 32); add(new T.SphereGeometry(2.7, 28, 18), silver, g).position.z = rb; } slotHead(B.clone().addScaledVector(A, .55), A, .6);
      { const s = new T.Shape(); s.absarc(0, 0, 1.95, Math.PI, 2 * Math.PI, false); s.closePath(); const g = at(xp, 47, roll); add(new T.ExtrudeGeometry(s, { depth: 4.9, bevelEnabled: false, curveSegments: 24 }), dull, g).position.z = low ? 10.05 : 12.1; }
      return { k, pt }; };
    // 左手 2 (D)。押すと右手 D の腕を持ち上げて孔 1 を閉じる
    const l2 = lev(385.2, 24.1, [[328.3, -18.2, 14.8, 1], [335, -18.3, 15.1, 1], [343, -17.5, 14.8, 1], [350, -16.4, 14.2, 1], [358, -15.5, 13.4, 1], [365, -15.05, 12.6, 1]], [[370, 12], [374.1, 11.4], [379.2, 10.5], [384.3, 9.3], [389.4, 7.95], [394.5, 6.7], [399.6, 6.1], [406, 5.8], [429.6, 5.9]], -14.95, [[328.3, 4.2], [334, 5.4], [341, 5.5], [350, 3.9], [358, 2.15], [365, 1.5], [374, 1.3], [431, 1.25]], [[328, 2.2], [336, 2.9], [350, 3.5], [362, 4], [370, 4.9], [374, 5.5], [378, 5.6], [384, 2.4], [431, 2.4]], [[328, 1], [350, .9], [365, .4], [431, .25]], [392.9, 400.6], [[370, 7.3], [372.3, 6.1], [377, 4.4], [380, 2.6], [383.4, -.5], [387.2, -.6], [429.6, -.6]], 429.6, [2.4, 433.4], [-16.2, -2.6]);
    follow.push([l2.k, HOLES.findIndex(h => h[0] === 1), o => -.066 * (1 - o)]);
    // 左手 3 (E)。押すと右手 E の腕を持ち上げて孔 2 を開く
    const l3 = lev(392.9, 24.1, [[333.2, -7, 12.6, 1], [341, -7.1, 13.3, 1], [350, -8.6, 13.75, 1], [358, -10.1, 13.6, 1], [368, -10.7, 12.65, 1], [374, -10.75, 11.45, 1]], [[379, 10.2], [383.7, 8.85], [388.8, 7.15], [393.8, 5.85], [398.9, 5], [404, 4.5], [410, 4.25], [433.6, 4.2]], -10.75, [[333.2, 4.8], [340, 5.8], [350, 3.9], [358, 1.9], [368, 1.5], [378, 1.3], [434, 1.25]], [[333, 2], [341, 2.7], [352, 3], [362, 3.2], [372, 3.7], [377, 4.5], [379, 5.5], [382, 5.8], [387, 2.4], [434, 2.4]], [[333, 1], [354, .9], [368, .4], [434, .25]], [385.2, 400.6], [[379, 4.6], [381, 2.2], [383, -.8], [388, -1.4], [396, -2], [404, -2.2], [433.6, -2.2]], 433.6, [2.8, 436.2], [-14.6, -2.6]);
    follow.push([l3.k, HOLES.findIndex(h => h[0] === 2), o => -.08 * o]);
    // 左手 4 (F♯)。先の丸棒は皿の輪に引っ掛かるだけ。足のコルクが管に直に載って止まる
    const l4 = lev(400.4, 20.4, [[341.7, 41, 38.2], [346, 40.8, 39.9], [352, 40, 39.9], [360, 40.1, 39.4], [367, 40.6, 38.3], [373, 41.3, 36.7], [380, 43.9, 34.7], [388, 51.6, 31.7]], [[394, 12.8], [398, 10.1], [402.7, 7.7], [407.4, 6.6], [412, 6.15], [420, 5.95], [435, 6.05]], -4.1, [[341.7, 4.3], [347, 4.8], [352, 4.9], [360, 3], [367, 1.9], [374, 1.55], [388, 1.3], [436, 1.25]], [[341, 2.4], [346, 3], [354, 3.6], [362, 4.1], [380, 4.3], [390, 4.3], [394, 5], [398, 5], [403, 2.4], [436, 2.4]], [[341, 1], [360, .8], [380, .4], [436, .25]], [], [[394, 6.8], [396, 4.4], [397.6, 1.9], [399, -1], [402.4, -1.4], [405.2, -.9], [405.3, -2], [431.6, -2], [431.8, -3.1], [436, -3.1]], 436, [4.2, 439.6], [-10.2, -2.6]);
    { const q = l4.pt(434, -3.4), g = new T.Group(); const m = add(new T.BoxGeometry(4, 2.3, .6), cork, l4.k.g); m.position.copy(q); m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(1, 0, 0), l4.k.ax, V().crossVectors(V(1, 0, 0), l4.k.ax))); }
    levers.push([l4.k, 'Ab:L', -.056]); }

  at0 = 'rest';
  // 親指掛け。管に巻いた菱形の台座を小ねじ 2 本で留め、つまみねじをゆるめると溝の付いた板ごと上下に動く
  { const worn = silver.clone(), S = []; worn.color = new T.Color(0xc9c6be); worn.roughness = .38;  for (let i = 0; i <= 48; i++) { const t = -Math.cos(Math.PI * i / 48), f = 182.5 + 40.5 * t, w = Math.max(.15, 5.4 * Math.pow(1 - Math.abs(t) ** 2.4, .5)), r1 = 14.8 + 1.7 * Math.min(1, w / 1.4); S.push([ab(365.3 - w, f, 14.4), ab(365.3 - w, f, r1 - .35), ab(365.3 - w + Math.min(.4, w * .3), f, r1), ab(365.3 + w - Math.min(.4, w * .3), f, r1), ab(365.3 + w, f, r1 - .35), ab(365.3 + w, f, 14.4)]); }
    const pos = [], ix = []; for (let c = 0; c < 5; c++) { const o = pos.length / 3; S.forEach((r, i) => { pos.push(...r[c].toArray(), ...r[c + 1].toArray()); if (i) { const q = o + i * 2 + 1; ix.push(q - 3, q - 2, q - 1, q - 2, q, q - 1); } }); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = worn.clone(); m.side = T.DoubleSide; add(g, m);
    screw(365.3, 156.5, 1.7, 1.7, .5); screw(365.3, -151.5, 1.7, 1.7, -.4);
    const q = at(360.1, 182.5, roll), s = new T.Shape(); s.moveTo(-11.3, -3.3); s.lineTo(11, -3.3); s.lineTo(11, 3.3); s.lineTo(-11.3, 3.3); s.closePath(); const o = new T.Path(); o.absarc(-6.6, 0, 1.6, Math.PI / 2, 3 * Math.PI / 2); o.absarc(8, 0, 1.6, -Math.PI / 2, Math.PI / 2); o.closePath(); s.holes.push(o);
    add(new T.ExtrudeGeometry(s, { depth: 2.5, bevelEnabled: true, bevelThickness: .2, bevelSize: .2, bevelSegments: 2, curveSegments: 16 }), worn, q).position.z = 16.6;
    const n = at(363.5, 182.5, roll), kn = []; for (let i = 0; i < 144; i++) kn.push(new T.Vector2(...[Math.cos, Math.sin].map(f => f(i / 144 * 2 * Math.PI) * (i % 2 ? 5.1 : 4.87)))); lz([[0, 14], [1.25, 14], [1.25, 19.35], [2.2, 19.4], [2.6, 19.8], [3.5, 20.3], [4.8, 20.75]], worn, n, 28); add(new T.ExtrudeGeometry(new T.Shape(kn), { depth: 2.2, bevelEnabled: true, bevelThickness: .4, bevelSize: .35, bevelOffset: -.35, bevelSegments: 3 }), worn, n).position.z = 20.6;
    const hk = at(371.2, 182.5, roll), d = new T.SphereGeometry(1, 72, 48), a = d.attributes.position; for (let i = 0; i < a.count; i++) { const v = 8.6 * a.getX(i), z = 6.7 * a.getY(i), q = Math.min(1, Math.hypot(a.getX(i), a.getY(i))); a.setXYZ(i, Math.sign(a.getZ(i)) * 1.05 * Math.pow(1 - q ** 6, .5) + .012 * (z + 8) ** 2 - .008 * v * v + .5, v, z); } d.computeVertexNormals(); add(d, worn, hk).position.z = 23.8; }

  at0 = 'post';
  // 針ばねの貫通穴: 首の面に沿わせて、針の出る側には細い暗い縁、反対側には針の尻の点を描く
  { roll.updateMatrixWorld(true); const inv = roll.matrixWorld.clone().invert(), M = [], ray = new T.Raycaster(), butt = new T.MeshStandardMaterial({ color: 0x3a414c, metalness: 1, roughness: .5, envMapIntensity: .9 }); let miss = 0;
    roll.traverse(o => { if (o.isMesh && (o.geometry.type === 'LatheGeometry' || o.geometry.type === 'SphereGeometry' && o.geometry.parameters.radius > 2)) M.push(o); });
    for (const [b, s] of pins) { const u = V(0, b.y, b.z).normalize(), t = V(0, -u.z, u.y);
      const near = M.filter(o => { o.geometry.computeBoundingSphere(); const q = o.geometry.boundingSphere, c = q.center.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv); return Math.hypot(c.x - b.x) < .6 && c.distanceTo(b) < 6; });
      for (const d of [s, -s]) { const face = (r, off, mat) => { const P = [], I = [], n = 24, m = 4; for (let i = 0; i <= m; i++) for (let j = 0; j < n; j++) { const a = j / n * 2 * Math.PI, p = b.clone().addScaledVector(u, r * i / m * Math.cos(a)).addScaledVector(t, r * i / m * Math.sin(a)), o = p.clone(); o.x += d * 2.2; ray.set(o.applyMatrix4(roll.matrixWorld), V(-d, 0, 0).transformDirection(roll.matrixWorld)); const h = ray.intersectObjects(near, false)[0]; if (!h) { miss++; return; } const q = h.point.applyMatrix4(inv); P.push(q.x + d * off, q.y, q.z); if (i) { const k = i * n + j, l = i * n + (j + 1) % n; I.push(k - n, k, l, k - n, l, l - n); } }
          const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(d > 0 ? I : I.map((_, i) => I[i - i % 3 + 2 - i % 3])); g.computeVertexNormals(); add(g, mat, roll, false).userData.p = mat === butt ? 'needle' : 'post'; };
        const rim = hole.clone(); rim.side = T.DoubleSide; butt.side = T.DoubleSide; face(.36, .015, rim); if (d === -s) face(.28, .03, butt); } }
    if (miss) console.warn('針ばねの穴を置けないポスト', miss); }
  // 芯金とピボットスクリューの頭。ポストの球に丸い穴をあけ (穴の中の画素を捨てる)、その底にマイナス溝の頭を沈める (ユーザーの指摘 2026-12-27、写真 d4fc76ab)。
  // 前は球の表面が頭より手前に出て、溝を隠していた
  { roll.updateMatrixWorld(true); const inv = roll.matrixWorld.clone().invert(), balls = [], cuts = new Map();
    roll.traverse(o => { const p = o.isMesh && o.geometry.parameters, R = o.userData.cap ? 2.15 : p && o.geometry.type === 'SphereGeometry' && p.radius > 2 && p.radius < 2.8 && o.scale.x === 1 ? p.radius : 0; if (R) { const M = inv.clone().multiply(o.matrixWorld); balls.push({ o, R, M, c: (o.userData.cap || V(0, 0, 0)).clone().applyMatrix4(M) }); } });
    const chrome = silver.clone(); chrome.color = new T.Color(0xe2dfd8); chrome.roughness = .52; chrome.envMapIntensity = 1.5; let lost = 0;
    for (const [c, d, ang, r] of heads) { let b = null, m = 1.8; for (const q of balls) { const e = q.c.distanceTo(c); if (e < m) { m = e; b = q; } } if (!b) lost++;
      const R = b ? b.R : 2.15, off = b ? b.c.clone().sub(c).dot(d) : 0, z = off + Math.sqrt(R * R - r * r), g = new T.Group(); g.position.copy(c); g.quaternion.setFromUnitVectors(V(0, 0, 1), d); roll.add(g);
      if (b) { const w = b.M.clone().invert(); (cuts.get(b.o) || cuts.set(b.o, []).get(b.o)).push([c.clone().applyMatrix4(w), d.clone().transformDirection(w), r, z - 1]); }
      lz([[r, z - .9], [r, z + .01]], silver, g, 32); add(new T.CircleGeometry(r, 32), hole, g, false).position.z = z - .6; // 穴の壁と底
      if (r > 1) { // マイナス溝の頭。溝は本当に彫る: 溝の両側の半月を 2 つ並べ、その間に暗い底
        const a = r - .07, s = .2, t = Math.asin(s / a), top = z - .12; for (const e of [0, Math.PI]) { const h = new T.Shape(); h.absarc(0, 0, a, e + t, e + Math.PI - t, false); h.closePath(); const q = add(new T.ExtrudeGeometry(h, { depth: .55, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelOffset: -.05, bevelSegments: 2, curveSegments: 20 }), chrome, g); q.position.z = top - .6; q.rotation.z = ang; Object.assign(q.userData, { t: 'rod', d }); }
      } else lz([[.55, z - .6], [.55, z - .05], [.48, z + .05], [0, z + .3]], steel, g, 20).userData = { t: 'rod', d }; }
    for (const [o, l] of cuts) { const m = o.material.clone(), C = [0, 1].map(i => l[i] ? new T.Vector4(...l[i][0].toArray(), l[i][2]) : new T.Vector4(0, 0, 0, 0)), D = [0, 1].map(i => l[i] ? new T.Vector4(...l[i][1].toArray(), l[i][3]) : new T.Vector4(0, 0, 1, 99));
      m.onBeforeCompile = s => { s.uniforms.boreC = { value: C }; s.uniforms.boreD = { value: D }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBore;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBore = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBore; uniform vec4 boreC[2]; uniform vec4 boreD[2];').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfor (int i = 0; i < 2; i++) { vec3 q = vBore - boreC[i].xyz; float a = dot(q, boreD[i].xyz); if (a > boreD[i].w && length(q - a * boreD[i].xyz) < boreC[i].w) discard; }'); };
      m.customProgramCacheKey = () => 'bore'; o.material = m; }
    if (lost) console.warn('ポストの見つからないねじ頭', lost); }

  // ばねの下ごしらえ: 断面の輪ごとの、根元からの長さと、しなりの割合 (片側を留めた梁の形。押される点から先はまっすぐ)
  for (const s of springs) { const a = s.m.geometry.attributes.position, n = a.count / s.M, C = []; s.p0 = a.array.slice(); s.at = 0;
    for (let i = 0; i < n; i++) { const c = V(); for (let j = 0; j < s.M; j++) c.add(V().fromBufferAttribute(a, i * s.M + j)); C.push(c.divideScalar(s.M)); }
    const S = C.reduce((l, c, i) => (l.push(i ? l[i - 1] + c.distanceTo(C[i - 1]) : 0), l), []); let q = n - 1; if (s.e) C.forEach((c, i) => { if (c.distanceTo(s.e) < C[q].distanceTo(s.e)) q = i; }); else s.e = C[n - 1].clone();
    s.w = S.map(l => { const u = (l - s.s0) / (S[q] - s.s0); return u <= 0 ? 0 : u < 1 ? u * u * (3 - u) / 2 : 1 + 1.5 * (u - 1); }); s.p = s.e.clone().sub(s.k.c); s.n = Math.abs(s.k.ax.x) > .9 ? null : V().crossVectors(s.k.ax, V(1, 0, 0)).normalize(); }
  const bend = s => { const q = s.k.piv.quaternion, h = q.x * s.k.ax.x + q.y * s.k.ax.y + q.z * s.k.ax.z; if (Math.abs(h - s.at) < 1e-5) return; s.at = h;
    const d = s.d = V(); if (s.tip) d.copy(s.p).applyQuaternion(q).sub(s.p); else if (!s.n) d.copy(s.p).applyQuaternion(q.clone().invert()).sub(s.p); else d.copy(s.n).multiplyScalar((s.p.dot(s.n) - s.p.clone().applyQuaternion(q).dot(s.n)) / s.n.clone().applyQuaternion(q).dot(s.n));
    const a = s.m.geometry.attributes.position, A = a.array; for (let i = 0; i < a.count; i++) { const w = s.w[Math.floor(i / s.M)]; A[3 * i] = s.p0[3 * i] + d.x * w; A[3 * i + 1] = s.p0[3 * i + 1] + d.y * w; A[3 * i + 2] = s.p0[3 * i + 2] + d.z * w; } a.needsUpdate = true;
    if (s.tip) { s.f = s.f || s.tip.position.clone(); s.tip.position.copy(s.f).addScaledVector(d, s.w[s.w.length - 1]); } };

  // 部品の名札を仕上げる。芯金は、同じ軸に乗るキィを全部持ち主にする (どれか 1 つでも見えていれば残る)
  const meshes = []; { roll.updateMatrixWorld(true); const inv = roll.matrixWorld.clone().invert(); let lost = 0; if (pivots.length !== KEYS.length) console.warn('キィの名札の数が合わない', pivots.length);
    roll.traverse(o => { if (!o.isMesh) return; const u = o.userData; let q = o, k = null; while (q !== roll && !k) { k = q.userData.k; q = q.parent; }
      u.v = o.visible; if (!u.t) u.t = o.material === cork ? 'cork' : o.material === steel ? 'spring' : ''; o.geometry.computeBoundingBox(); const c = o.geometry.boundingBox.getCenter(V()).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (k) u.p = k; else if (u.t === 'rod') { u.p = KEYS.filter((_, i) => { const [a, x] = pivots[i], d = c.clone().sub(a); return i > 11 === c.x > 330.4 && Math.abs(x.dot(u.d)) > .99 && d.addScaledVector(x, -d.dot(x)).length() < 1.5; }).filter((q, _, l) => !(l.includes('ring1') && l.includes('ring2')) || q === (c.x < 290 ? 'ring1' : 'ring2')); if (!u.p.length) { lost++; u.p = c.x < 330.4 ? 'postU' : 'postL'; } }
      else { if (o.material === steel) u.p = 'needle'; const e = { tube: ['up', 'low'], post: ['postU', 'postL'], needle: ['needleU', 'needleL'] }[u.p]; if (e) u.p = e[+(c.x > 330.4)]; } meshes.push(o); }); if (lost) console.warn('持ち主の分からない芯金', lost); }

  // 布の背景
  const velvet = new T.MeshPhysicalMaterial({ color: 0x7d1c37, bumpMap: tex(512, 512, (g, w, h) => { const d = g.createImageData(w, h); for (let i = 0; i < d.data.length; i += 4) { const v = 110 + rnd() * 90; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }, 14, 14, false), bumpScale: .5, roughness: 1, sheen: .8, sheenColor: new T.Color(0xb8486a), sheenRoughness: .35, envMapIntensity: .25 });
  let drape;
  { const g = new T.PlaneGeometry(2600, 1800, 260, 180), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i); a.setZ(i, 9 * Math.sin(x * .006 + y * .013 + 1) + 7 * Math.sin(x * .014 - y * .012 + 1.4 * Math.sin(y * .01)) + 4 * Math.sin(x * .027 + y * .022 + 2 + Math.sin(x * .011)) + 1.4 * Math.sin(x * .06 - y * .05)); } g.computeVertexNormals(); const m = add(g, velvet, scene); m.position.set(335, 0, -64); drape = m; }

  // 管内の圧力を光の帯で重ねる
  const N = 160, wg = new T.BufferGeometry(), wp = new Float32Array(N * 6), ix = []; for (let i = 0; i < N - 1; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  wg.setAttribute('position', new T.BufferAttribute(wp, 3)); wg.setIndex(ix);
  const wave = new T.Mesh(wg, new T.MeshBasicMaterial({ color: 0x86ffe6, transparent: true, opacity: .85, depthTest: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false })); wave.frustumCulled = false; wave.renderOrder = 9; wave.visible = false; inst.add(wave);

  const iG = HOLES.findIndex(h => h[0] === 21);
  let swT = 0, swOn = false; // 親指リングの揺れが始まった時刻
  let view = 'all', rx = .12, amp = 2, sz = '';
  const VIEW = { all: [335, 0, 705], left: [250, 0, 250], right: [440, 0, 270], back: [262, 0, 290], side: [285, 0, 270] }, cur3 = [...VIEW.all];
  // 自由な視点。照明と背景はそのままに、楽器のほうを画面の軸で回す。Q = 向き、pan = 画面の中心に来る点のずれ (楽器側の座標)、mag = 倍率
  const Q = new T.Quaternion(), I = new T.Quaternion(), pan = V(0, 0, 0), tgt = V(0, 0, 0); let mag = 1, back = false, wide = 705, full = 705, last = 0, gliding = false;
  const axis = i => V(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(cam.quaternion), px = () => wide / (canvas.clientWidth || 1), spin = (ax, a) => { back = false; Q.premultiply(new T.Quaternion().setFromAxisAngle(ax, a)).normalize(); };
  const shift = (dx, dy) => { back = false; pan.addScaledVector(V(0, 0, 0).addScaledVector(axis(0), dx * px()).addScaledVector(axis(1), -dy * px()).applyQuaternion(Q.clone().invert()), -1); pan.set(Math.max(-tgt.x, Math.min(674.6 - tgt.x, pan.x)), Math.max(-190, Math.min(190, pan.y)), Math.max(-60, Math.min(60, pan.z))); };
  // 押さえているキィの働き: o = 開く孔、c = 閉じる孔、f = 下がる指、k = 動くレバー。連動はユーザーが確定した表のとおり
  const ACT = { ring1: { c: [16, 19], f: '1' }, thumb: { c: [18, 19], f: 'T' }, ring2: { c: [14, 15] }, rings: { c: [9, 15] }, kG: { o: [21, 20] }, kFs: { o: [20] }, reg: { o: [24] }, kCs: { o: [13] }, kB: { o: [10] }, tr1: { o: [23] }, tr2: { o: [22] }, tr3: { o: [17] }, tr4: { o: [12] }, trE: { o: [7] },
    rEb: { c: [3] }, rFs: { o: [4] }, rD: { c: [1, 3] }, rE: { o: [2], c: [3] }, lEb: { c: [3], k: 'F:L' }, lD: { c: [1, 3] }, lE: { o: [2], c: [3] }, lFs: { o: [4], k: 'Ab:L' } };
  const glowS = new T.MeshStandardMaterial({ color: 0x12c9a6, emissive: 0x0fae90, emissiveIntensity: .75, roughness: .5, side: T.DoubleSide });
  const hIx = Object.fromEntries(HOLES.map((h, i) => [h[0], i])), ray = new T.Raycaster(); let pressed = [], soft = false, pg = null, stale = true, pose0 = '', view0 = '', waved = false;
  canvas.addEventListener('webglcontextrestored', () => { stale = true; });
  return {
    // 画面の点 (キャンバスの中心からのピクセル) にあるキィ。[名前, 指でふさぐ孔] か null。輪の中の孔を押したときも、その輪のキィとみなす
    pick(x, y, tol = 4) { const W = canvas.clientWidth, h = canvas.clientHeight, shown = new Set(), L = meshes.filter(o => { if (!o.visible) return false; const u = o.userData; if (o.material === wood && (u.p === 'up' || u.p === 'low')) { shown.add(u.p); return false; } return true; }); scene.updateMatrixWorld(true); const inv = roll.matrixWorld.clone().invert(), lr = new T.Ray();
      for (let i = 0; i <= 8; i++) { const a = i * Math.PI / 4, d = i ? tol : 0; ray.setFromCamera(new T.Vector2((x + d * Math.cos(a)) * 2 / W, -(y + d * Math.sin(a)) * 2 / h), cam); let q = ray.intersectObjects(L, false)[0] || null;
        lr.copy(ray.ray).applyMatrix4(inv); const o = lr.origin, e = lr.direction, A = e.y * e.y + e.z * e.z, H = o.y * e.y + o.z * e.z, D = H * H - A * (o.y * o.y + o.z * o.z - 14.4 ** 2); let wall = null;
        if (D > 0) { const s = (-H - Math.sqrt(D)) / A, P = lr.at(s, V()), u = P.x < 330.4 ? 'up' : 'low'; if (s > 0 && P.x > 137.5 && P.x < 569 && shown.has(u) && (!q || s < q.distance)) wall = [u, P]; }
        if (!q && !wall) continue;
        const k = wall ? wall[0] : q.object.userData.p, p = wall ? wall[1] : roll.worldToLocal(q.point.clone()), near = (l, r) => l.find(id => Math.abs(p.x - B[id][1]) < r); if (ACT[k]) return [k, k === 'rings' ? near([8, 6, 5], 9) : 0];
        if (k === 'up' || k === 'low') for (const [id, n] of [[16, 'ring1'], [14, 'ring2'], [18, 'thumb'], [8, 'rings'], [6, 'rings'], [5, 'rings']]) if (Math.hypot(p.x - B[id][1], p.y) < B[id][2] + 1.5 && (id === 18 ? p.z < 0 : p.z > 0) && meshes.some(o => o.visible && o.userData.p === n)) return [n, id]; }
      return null; },
    // ばねに色を付ける
    tint(on) { stale = true; const m = on ? glowS : steel; for (const s of springs) { s.m.material = m; if (s.tip) s.tip.material = m; } },
    plain: false, // true = 開いた孔の色の印を出さない
    press(l) { pressed = l; soft = true; },
    // 引数の dx, dy は画面のピクセル。zoom の x, y はキャンバスの中心からの位置 (そこを中心に拡大する)。倍率が変わらなければ false
    orbit(dx, dy) { spin(axis(1), dx * .008); spin(axis(0), dy * .008); }, twist(a) { spin(axis(2), a); }, shift,
    zoom(k, x = 0, y = 0) { const w0 = VIEW[view][2], m = Math.max(.8, Math.min(w0 / 14, mag * k)), r = m / mag; if (Math.abs(r - 1) < 1e-4) return false; shift(x * (1 / r - 1), y * (1 / r - 1)); mag = m; return true; },
    home() { back = true; },
    // 隠す部品と種類の名前の集まり
    hide(off) { stale = true; const on = p => !off.has(p); for (const o of meshes) { const u = o.userData; o.visible = u.v && on(u.t) && (Array.isArray(u.p) ? u.p.some(on) : on(u.p)); } },
    get names() { const n = {}; for (const o of meshes) for (const p of [].concat(o.userData.p, o.userData.t || [])) n[p] = (n[p] || 0) + 1; return n; },
    // 見えている部品が画面に収まるように、いまの向きのまま寄る
    fit() { scene.updateMatrixWorld(true); const inv = orb.matrixWorld.clone().invert(), P = [], b = new T.Box3(); for (const o of meshes) if (o.visible) { const { min: a, max: c } = o.geometry.boundingBox; for (let i = 0; i < 8; i++) { const p = V(i & 1 ? c.x : a.x, i & 2 ? c.y : a.y, i & 4 ? c.z : a.z).applyMatrix4(o.matrixWorld).applyMatrix4(inv); P.push(p); b.expandByPoint(p); } } if (!P.length) return;
      // 遠近で手前の部品が大きく写る分も入れて、収まる幅を求める
      const C = b.getCenter(V()), iq = Q.clone().invert(), X = [0, 1, 2].map(i => axis(i).applyQuaternion(iq)), D = P.map(p => X.map(x => p.clone().sub(C).dot(x))), end = Math.max(...[0, 674.6].map(x => V(x, 0, 0).applyMatrix4(inst.matrix).sub(C).length())); let w = 50;
      for (let n = 0; n < 8; n++) { const d = Math.max(w / 2 / cam.aspect / Math.tan(Math.PI * 8 / 180), end + 170); w = Math.max(...D.map(([x, y, z]) => 2.16 * Math.max(Math.abs(x), Math.abs(y) * cam.aspect) * d / Math.max(20, d - z))); }
      back = false; pan.copy(C).sub(tgt); mag = Math.max(.8, Math.min(VIEW[view][2] / 14, full / w)); },
    setView(v) { view = v; back = true; if (v === 'back') rx = .12 + Math.PI; if (v === 'side') rx = 1.62; }, turn(d) { rx += d; }, get roll() { return rx; }, resetRoll() { rx = .12; },
    // G: 各孔の開き 0-1、f: 押さえている指、k: 押しているキィ、w: 圧力分布
    draw(G, f, k, w, showWave) {
      const W = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio || 1), s = W + 'x' + h + d; if (!W || !h) return false; if (s !== sz) { sz = s; R3.setPixelRatio(d); R3.setSize(W, h, false); cam.aspect = W / h; }
      // 視点の移り変わりは経過時間で進める (描画が遅い環境でも同じ速さ)
      const ms = performance.now(), kz = 1 - Math.exp(-Math.max(8, Math.min(33, ms - last)) / 28), ez = 1 - Math.exp(-(gliding ? Math.min(250, ms - last) : 16) / 80); last = ms;
      let move = false; VIEW[view].forEach((v, i) => { const e = v - cur3[i]; if (Math.abs(e) > .3) { cur3[i] += e * ez; move = true; } else cur3[i] = v; });
      if (back) { Q.slerp(I, ez); pan.multiplyScalar(1 - ez); mag += (1 - mag) * ez; if (Math.abs(Q.w) > .99999 && pan.length() < .2 && Math.abs(mag - 1) < .004) { Q.identity(); pan.set(0, 0, 0); mag = 1; back = false; } move = true; }
      gliding = move;
      const [cx, , wid] = cur3, tilt = view === 'all' ? Math.min(.5, Math.atan(Math.max(0, wid * h / W - 105) / wid)) : 0; inst.rotation.z += (tilt - inst.rotation.z) * (move ? ez : 1);
      const c = Math.cos(inst.rotation.z), sn = Math.sin(inst.rotation.z); inst.position.set(335 - 335 * c, -335 * sn, 0); roll.rotation.x = -rx;
      const tx = 335 + (cx - 335) * c - (view === 'all' ? 14 * Math.max(0, Math.min(1, W / h - 3)) : 0), ty = (cx - 335) * sn,  half = (wide = wid * (tilt ? c * 1.02 : 1) * (view === 'all' ? 1 + .09 * Math.max(0, Math.min(1, W / h - 3)) + .09 * Math.max(0, Math.min(1, 2.4 - W / h)) : 1) / mag) / 2 / cam.aspect;
      full = wide * mag; tgt.set(tx, ty, 0); orb.quaternion.copy(Q); orb.position.copy(tgt).add(pan).applyQuaternion(Q).negate().add(tgt);
      // 手前へ向いた端がカメラに届かないよう、近すぎるときは離れて望遠にする。奥へ向いた端が背景の布を突き抜けないよう、布も下げる
      const ends = [0, 674.6].map(x => V(335 + (x - 335) * c, (x - 335) * sn, 0).applyQuaternion(Q).add(orb.position).z), reach = Math.max(...[0, 674.6].map(x => V(335 + (x - 335) * c, (x - 335) * sn, 0).sub(tgt).sub(pan).length())), dist = Math.max(half / Math.tan(Math.PI * 8 / 180), reach + 170);
      cam.fov = Math.atan(half / dist) * 360 / Math.PI; drape.position.z = Math.min(-64, Math.min(...ends) - 64); drape.scale.setScalar((dist - drape.position.z) / (dist + 64));
      cam.position.set(tx - dist * .1, ty + dist * .2, dist * .97); cam.lookAt(tx, ty - 2, 0); cam.updateProjectionMatrix();
      if (pressed.length) { G = Array.from(G); k = new Set(k); for (const [n, h] of pressed) { const a = ACT[n]; for (const q of a.o || []) G[hIx[q]] = 1; if (a.f) f += a.f; if (a.k) k.add(a.k); } for (const [n, h] of pressed) for (const q of [...(ACT[n].c || []), ...(h ? [h] : [])]) G[hIx[q]] = 0; }
      if (soft && pg) { let far = 0; pg = pg.map((v, i) => { const e = G[i] - v; far = Math.max(far, Math.abs(e)); return v + e * kz; }); if (far < .004) { soft = false; pg = Array.from(G); } else { move = true; G = pg; } } else pg = Array.from(G);
      const glideTo = (q, v) => { q.at = q.at === undefined ? v : q.at + (v - q.at) * kz; if (Math.abs(v - q.at) < 5e-4) q.at = v; else move = true; q.set(q.at); };
      HOLES.forEach(([id], i) => { const o = id === 3 ? Math.min(G[i], G[i1], 1 - G[i2]) : G[i]; /* 右手 D (孔 1) か E (孔 2) が動いた分だけ、板でつながる E♭ も下がる */ if (glows[id]) glows[id].material.opacity = this.plain ? 0 : .6 * o; if (H[id]) H[id](id === 20 ? o * (1 - .2 * G[iG]) : o); }); // F♯ キィは、G キィに押し上げられて開くときは調整ねじが触れた高さまで
      // 親指リングにばねは無く、人差し指リングのばねに押されて開く。人差し指を押さえたまま親指を離すと、押す力がなくぷらぷらする
      const loose = !f.includes('T') && f.includes('1'), now = performance.now() / 1000; if (loose && !swOn) swT = now; swOn = loose;
      for (const [q, n, a] of rings) { let v = f.includes(n) ? 0 : -a; if (n === 'T' && loose) { const t = now - swT; v = -.055 + .05 * Math.exp(-t / .45) * Math.cos(t * 19); if (t < 2.2) move = true; q.at = v; q.set(v); } else glideTo(q, v); }
      for (const [q, n, a] of levers) glideTo(q, k.has(n) ? a : 0);
      for (const [q, i, f] of follow) q.set(f(G[i])); // 先の丸棒が右手側の腕の孔に入ったままのレバーは、いつも右手側のキィと一緒に動く
      springs.forEach(bend);
      wave.visible = !!(showWave && w);
      if (wave.visible) { let m = 0; for (const v of w) m = Math.max(m, Math.abs(v)); amp = Math.max(1.5, amp * .98, m); const y = i => w[i] / amp * 34; for (let i = 0; i < N; i++) { const x = i / (N - 1) * 674.6, a = y(Math.max(0, i - 1)), b = y(Math.min(N - 1, i + 1)), t = 1.1 * Math.hypot(1, (b - a) / (2 * 674.6 / N)), v = y(i); wp.set([x, v + t, 0, x, v - t, 0], i * 6); } wg.attributes.position.needsUpdate = true; }
      // 姿勢が前と同じなら影はそのまま使い、視点も光の帯も同じなら描かない (画面には前の絵が残る)
      const n5 = v => v.toFixed(5), pose = [...Array.from(G, v => v.toFixed(3)), ...rings.map(q => n5(q[0].at || 0)), ...levers.map(q => n5(q[0].at || 0)), ...[...inst.position, inst.rotation.z, rx, ...orb.position, ...orb.quaternion.toArray(), drape.position.z, drape.scale.x].map(n5)].join(), vw = [s, this.plain, ...cam.position.toArray().map(n5), n5(cam.fov)].join();
      if (stale || pose !== pose0) R3.shadowMap.needsUpdate = true; else if (vw === view0 && !wave.visible && !waved) return move;
      stale = false; pose0 = pose; view0 = vw; waved = wave.visible; R3.render(scene, cam); return move;
    } };
}
