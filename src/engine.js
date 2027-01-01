// B♭管・A管クラリネット (ベーム式) の物理モデル
// 圧力は kPa、断面積は cm²、流量は U = ρc × 体積流量 = 圧力 × 断面積 [kPa·cm²]
// 管は長さ dx の区間 (約 180 個) に分け、各境界で断面積の差による散乱を計算する (Kelly–Lochbaum)。
// 計算レートは 96 kHz 固定。出力時に再生レートへ変換するので、音程は再生環境によらない。

// [番号, リード先端からの距離, 孔半径, 内径半径, 孔の深さ] mm
// 実測: Yamaha YCL-250 (Moers & Kergomard, arXiv:1101.4742, 表1)
const HOLES = [
  [24,156.50,1.50,7.53,12.50],[23,167.33,2.46,7.50,6.90],[22,193.98,2.88,7.46,6.87],[21,203.51,2.70,7.46,6.66],
  [20,213.74,2.47,7.46,6.81],[19,231.14,2.47,7.46,6.68],[18,239.66,3.58,7.47,10.23],[17,241.78,2.48,7.47,6.89],
  [16,252.90,2.69,7.47,8.95],[15,271.38,2.36,7.47,6.91],[14,285.12,3.44,7.47,9.20],[13,287.43,2.75,7.47,6.60],
  [12,289.95,2.83,7.47,6.67],[11,308.62,3.94,7.47,7.19],[10,318.88,2.61,7.47,6.66],[9,349.86,3.65,7.49,6.08],
  [8,365.19,4.13,7.51,8.72],[7,370.36,3.80,7.52,6.99],[6,391.39,4.02,7.54,8.66],[5,414.34,4.91,7.55,8.66],
  [4,446.63,5.25,7.53,5.13],[3,473.60,6.22,7.52,5.27],[2,505.78,5.70,7.67,4.63],[1,544.10,5.71,8.40,4.46]];
const FINGER_HOLES = [18, 16, 14, 11, 8, 6, 5]; // 指で直接ふさぐ孔。ほかはパッド
const EPS = .02; // リードが閉じきる際のなだらかさ (推定)
// スラーで前の共鳴を手放すための口の動き: [吸収の強さ, その時間 s, 息の増減, その時間 s]
const AID = { cross: [0, 0, .3, .04], tongue: [.8, 0, 0, 0], alt: [1.1, .02, -.2, .05], up: [1, .03, -.7, .02], down: [1, .05, -.95, .045] };

const VQ = 1.5, VOICE = 1, VQ2 = 4, VOICE2 = 1.5; // 口の中の共鳴の鋭さと強さ。2 は記譜 G♯6 以上
const FR2 = 1800, GR2 = .15; // 最高音域で強く噛む分の、リード共鳴の上昇と減衰の減少

const TOTAL = 664;                              // 全長 mm (推定)
// RC Prestige の現物。[リード先端からの距離, 内径半径] mm
// ノギスの実測: マウスピース出口 14.80、上管入口 14.65、上管出口 14.40、下管出口 20.6 (径)。つなぎ目の上管入口 = バレル出口、上管出口 = 下管入口とみなす
// 推定: バレル入口 15.2、管の途中 (上管は YCL-250 と同じく上のほうで細くなり、下管は YCL-250 の広がり方に両端を合わせた)、ベル (写真から。段の穴、段の先のふくらみ、朝顔。口の丸い折り返しは管の終わりとして扱う)
const RCP = [[0, 4], [12, 5.3], [35, 7.05], [50, 7.2], [89, 7.4], [89.01, 7.6], [121, 7.325], [200, 7.24], [250, 7.2], [365, 7.2], [414, 7.25], [474, 7.25], [506, 7.42], [525, 7.72], [544, 8.2], [560, 8.8], [575, 9.5], [590.1, 10.3],
  [590.2, 10.8], [591.2, 11.1], [593.6, 12.1], [597.6, 12.55], [603.6, 12.4], [610.6, 13], [619.6, 14.4], [631.6, 16.6], [644.6, 20], [656.6, 24.8], [663.6, 28.4], [668.6, 30.6], [672.6, 32.1], [674.6, 33.4]];
const totalOf = (bore, tube) => { const l = bore === 'rcp' ? 674.6 : TOTAL; return tube === 'A' ? toA(l) : l; };

// 運指。指: T=左親指 R=レジスター 1-3=左手 4-6=右手 / キー名は下の KEYS
const FING = {
  52:'T123456 E',53:'T123456 F',54:'T123456 Fs',55:'T123456',56:'T123456 Ab',57:'T12345',58:'T1234',59:'T1235',
  60:'T123',61:'T123 Cs',62:'T12',63:'T12 Eb',64:'T1',65:'T',66:'1',67:'',68:' Gs',69:' A',70:'R A',
  71:'TR123456 E',72:'TR123456 F',73:'TR123456 Fs',74:'TR123456',75:'TR123456 Ab',76:'TR12345',77:'TR1234',78:'TR1235',
  79:'TR123',80:'TR123 Cs',81:'TR12',82:'TR12 Eb',83:'TR1',84:'TR',
  85:'TR2345',86:'TR234 Ab',87:'TR235 Ab',88:'TR23 Ab',89:'TR23 Cs Ab',90:'TR2 Ab',91:'TR145 Ab',
  // 記譜 G6 以上は Woodwind Fingering Guide (wfg.woodwind.org) に載る運指
  92:'TR4 Ab',93:'TR23 Fs',94:'TR23 Gs Fs',95:'TR1245 Gs Fs',96:'TR14 Gs Fs'};
// 運指 → 開いている孔の番号
function openHoles(fing) {
  const [f, ...k] = fing.split(' '), d = c => f.includes(c), key = c => k.includes(c), o = new Set();
  if (d('R')) o.add(24);
  if (key('A')) { o.add(21); o.add(20); }
  if (key('Gs')) o.add(20);
  if (!d('T')) o.add(18);
  if (!d('T') && !d('1')) o.add(19);                  // 孔19のパッドは人差し指のリングと一体で、親指リングからも押し上げられて閉じる
  if (!d('1')) o.add(16);
  if (!d('2')) o.add(14);
  const rh = d('4') || d('5') || d('6');
  if (!d('2') && !rh) o.add(15);                      // 孔15のパッドは左手中指のリングと、ブリッジでつながる右手のリングで閉じる
  if (key('Eb')) o.add(12);
  if (!d('3')) o.add(11);
  if (key('Cs')) o.add(10);
  if (!rh) o.add(9);        // 右手リングのどれかで孔9のパッドが閉じる
  if (!d('4')) o.add(8);
  if (!d('5')) o.add(6);
  if (!d('6')) o.add(5);
  if (key('Ab')) o.add(4);
  if (!key('E') && !key('F') && !key('Fs')) o.add(3); // 右手小指側の 3 枚のどれを押しても、連動の板で孔3のパッドが閉じる
  if (key('Fs')) o.add(2);  // 孔2のパッドはふだん閉じていて、右手 E (記譜 F♯) のキィを押したときだけ開く (ユーザーが実物で確認)
  if (!key('E')) o.add(1);
  return o;
}
// ---- マウスピースとリード ----
// リードを先細りの板ばねとし、息の圧力と唇の力でフェイシング (放物線) に巻き付きながら閉じる形を解く。
// x = リード先端からの距離 mm。戻り値 g[i] = 位置 i*RDX でのリードとマウスピースの隙間 mm
const RDX = .5, REED = { E: 8.99e9, F: 3.49 };         // ヤング率 Pa と唇の力 N (標準設定で閉じる圧力が 6.5 kPa になる値)
const reedT = x => .09 + .028 * x + .0009 * x * x; // リードの厚み mm (推定)
function reedShape(tip, len, kPa, E, F) {
  const n = Math.round(len / RDX), g = new Float64Array(n + 1), k0 = 2 * tip / (len * len); // 1/mm
  let v = 0;
  for (let i = n - 1; i >= 0; i--) {
    const x = (i + .5) * RDX, t = reedT(x), EI = E * 1e-6 * 13 * t * t * t / 12;            // N·mm²
    let M = kPa * 1e-3 * 13 * x * x / 2;                                                    // N·mm
    if (x > 6) { const a = Math.min(x, 14) - 6; M += F * (a / 8) * (x - 6 - a / 2); }      // 唇は先端から 6-14 mm に当たる
    v += (k0 - M / EI) * RDX; g[i] = g[i + 1] + v * RDX;
    if (g[i] < 0) { g[i] = 0; if (v < 0) v = 0; }
  }
  return g;
}
// 息の通り道の断面積 mm²。先端の隙間と、左右の隙間 (狭いので半分だけ効くとみなす)
const reedArea = g => { let s = 0; for (let i = 0; i < g.length; i++) s += g[i]; return 12 * g[0] + s * RDX; };
const REED_REF = 10.48;                             // 標準設定で吹く前の断面積。これを開口 1 とする
// リガチャー: [減衰の増減, 共鳴の倍率] (推定。信頼できる測定例は見つからなかった)
const LIG = { metal: [-.04, 1.01], leather: [.07, .985] };

// ---- A管 ----
// A管の音孔の位置を測った表は見つからなかったので、B♭管から比例で作る (推定)。
// マウスピースとバレルは共通 (リード先端から 121 mm まで同じ)、内径と音孔の半径・深さも同じ、音孔までの長さだけ半音ぶん (1.0595 倍 + AC) 伸ばし、ベルは同じ形のまま下へずらす。
// 全長 711 mm (文献値は約 71 cm)、上管は約 24 cm (特許 US4430920 の区分けでは B♭管 22 cm・A管 24 cm) で、どちらの資料とも合う
const AK = 2 ** (1 / 12), AC = 1, AE = 590.1;
const toA = x => x <= 121 ? x : x < 156.5 ? 121 + (x - 121) * (AK * 156.5 + AC - 121) / 35.5 : x <= AE ? AK * x + AC : x + AK * AE + AC - AE;
const fromA = x => { const p = AK * 156.5 + AC, q = AK * AE + AC; return x <= 121 ? x : x < p ? 121 + (x - 121) * 35.5 / (p - 121) : x <= q ? (x - AC) / AK : x - q + AE; };

// 位置 x [mm] での内径半径 [mm]。baffle: -1 (くぼんで広い) - 1 (高くて狭い)
function boreR(x, bore, baffle = 0) {
  if (baffle && x < 32) return boreR(x, bore) * (1 - .14 * baffle * Math.sin(Math.PI * x / 32) ** 2);
  const lin = (t) => { for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [a, p] = t[i - 1], [b, q] = t[i]; return p + (q - p) * (x - a) / (b - a); } return t[t.length - 1][1]; };
  if (bore === 'rcp') return lin(RCP);
  // マウスピース 0-89 mm (推定: 容積が文献の約 12.5 cm³ [リードのたわみ分込み] になる形)
  if (x < 89) return lin([[0, 4.0], [12, 5.3], [35, 7.05], [50, 7.2], [89, 7.45]]);
  if (x < 505.78) {
    if (bore === 'poly' && x < 345) {
      // 段付きボア: 特許 US4245543 の「既知のボア B」。上管上端 = リード先端から 124 mm
      const s = x - 124;
      return s < 0 ? 7.5 : s < 25 ? 7.475 - .075 * s / 25 : s < 75 ? 7.4 : 7.3;
    }
    if (bore === 'cyl') return 7.4;
    return lin([[89, 7.5], [140, 7.53], ...HOLES.filter(h => h[0] > 2).map(h => [h[1], h[3]]), [505.78, 7.67]]);
  }
  // 下管の広がり (孔2・孔1 は実測) とベル (推定。論文のカテノイド定数 85 mm に合わせ、先端だけ広げる)
  // r = 7.5 cosh((x-503)/85) は孔2・孔1 での実測 7.67 / 8.40 mm とほぼ一致する
  const r = 7.5 * Math.cosh((x - 503) / 85);
  return x < 635 ? r : r + 5 * Math.pow((x - 635) / (TOTAL - 635), 2);
}

// 倍音で鳴る音へのスラーで、口が狙いの音へ先回りする動き: 吸収 amt, 続く時間 dur 秒, 鋭さ q, 口の響き vb, リードの減衰 gr
// 高い音ほど、奏者は噛み方・リード・息を鳴りやすい範囲へ寄せる。s, l, P = 寄せる先、k = 残す割合、kP = 息で残す割合
const FIT = { s: .5, l: .5, P: 3.8, k: .15, kP: .35, n0: 62, n1: 76 };
const SEL = { amt: .5, dur: .06, q: 3, vb: 2, gr: .4 };
const SELN = { 86: 1.15, 89: .8, 90: .8 }; // 最高音域で、狙った音の響きだけを残す動きの長さ (記譜。ほかは 1)
// 口の中の響きで音を下げる。響きを強く (g) 鋭く (q) して音の少し上から下ろすと、音がその響きに引かれて下がる。周波数を後からずらすことはしない
// BENDX = 響きを、鳴らす音から何セント下に置くか。BEND[音] = そのとき実際に下がった量 (このモデルで測った値)。REACH = 音域ごとの効き (奏者の説明に合わせた: リングキィより上ののどの音はある程度、レジスターキィを開けて小指を使わない音から上はよく効き、高いほど効く。それ以外は唇のゆるみだけ)
const VT = { g: 7, q: 4 }, REACH = n => n >= 74 ? Math.min(1, .6 + .04 * (n - 74)) : n >= 67 && n <= 70 ? .3 + .05 * (n - 67) : 0, BENDX = [-300, -150, -50, 0, 50, 100, 150, 200, 250, 300, 360], BEND = {67:[4,11,20,27,36,51,127,206,270,328,390],68:[10,20,30,36,45,59,140,216,275,332,390],69:[6,17,31,41,55,80,138,216,278,335,390],70:[18,41,59,69,81,102,151,216,279,336,390],74:[14,24,32,50,126,185,244,294,354,420],75:[15,29,40,60,135,190,249,289,356,422],76:[7,18,34,90,154,200,249,291,351,427],77:[19,42,58,88,150,207,263,299,354,424],78:[5,27,60,117,165,208,263,303,366,413],79:[10,31,60,113,170,218,266,310,375,438],80:[17,59,83,123,170,225,277,309,370,441],81:[12,46,86,142,184,228,280,321,378,434],82:[11,40,76,124,175,232,280,323,362,438],83:[9,52,86,118,168,218,269,324,376,429],84:[9,34,71,128,182,219,269,319,371,444],85:[11,39,76,131,192,222,274,326,378,444],86:[12,49,88,135,187,247,283,330,384,446],87:[11,60,101,147,192,240,298,339,386,455],88:[21,66,106,167,208,253,300,353,408,457],89:[22,76,121,161,224,262,306,353,403,472],90:[10,53,106,147,196,245,295,341,388,449],91:[15,68,104,141,189,247,290,343,403,458],92:[7,37,74,136,179,222,276,342,373,428],93:[6,40,79,120,173,222,280,329,376,454],94:[4,34,65,117,161,214,264,326,372,431],95:[3,27,71,117,173,224,279,361,375,418],96:[6,33,63,117,165,220,273,398,404,419]};
function bendX(n, T) { const y = BEND[Math.min(96, n)]; let a = 0, x = -300; for (let i = 0; i < y.length; i++) { if (T <= y[i]) return x + (BENDX[i + 1] - x) * (T - a) / Math.max(1, y[i] - a); a = y[i]; x = BENDX[i + 1]; } return x + T - a; }
const ATK = .6; // 舌で発音するときの、狙った音の響きだけを残す動きの長さ (記譜 B4〜C6)
const BACK = { S: 1.2e-4, V: 4e-5 }; // 舌の奥の通り道の広さ (m²) と、舌より前の口の中の容積 (m³)。目安の値
const AIM = { 84: 1.6, 88: 1.25 }; // 裏返りやすい音 (記譜) では、口の響きを強めに合わせる

// 指を滑らせるグリッサンドで通る指使い (記譜)。指を下から 1 本ずつ離していく並び。最高音域は 1 音ごとに指使いが違うので半音ずつ
const PATH = [52,53,54,55,57,58,60,62,64,65,67,68,69,70,71,72,73,74,76,77,79,81,83,84,85,86,87,88,89,90,91,92,93,94,95,96];
const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const regOf = k => k < 71 ? 0 : k < 85 ? 1 : 2;

class Clarinet {
  constructor(fs, cal) {
    this.fs = fs; this.sr = 96000; this.cal = cal || {}; this.c = 346;
    this.p = { breath: 3.6, stiff: .5, lip: .5, noise: .25, vibDepth: 0, vibRate: 5, attack: .018, tong: 1, bendD: 200, scoop: 0, scoopT: .14, glT: .8, tCap: .62, tHold: .012, tCut: .015, kCut: .008, kSoft: .24, tSoft: .6, tOff: .0007, tDamp: 2, release: .05, vel: .5, finger: .006, corr: 1, a4: 440, bore: 'rcp', tube: 'Bb', voice: 1, help: true, tone: 3000,
      tip: 1.09, len: 17.5, baffle: 0, lig: 'metal', tight: .6, ear: true, mic: 'sum', dist: 1 };
    this.ma = new Float64Array(50); this.md = new Int32Array(25); this.mR = new Float64Array(1024); this.mk = 0; this.mB = this.mb = 0; this.mbk = 1; this.bone = 0; this.sel = this.f1 = this.f2 = this.fa = this.fg = 0; this.fq = 1; this.c0 = 0; this.eS = this.eM = 1e-4; this.mg = 1; this.rk = this.sk = this.fw = 0;
    this.learn = {}; this.e1 = this.e2 = this.eOld = this.eN = this.eT = this.eF = this.since = 0;
    this.tn = 0; this.tn2 = 0;
    this.t1 = 0; this.t2 = 0; this.tG = 0; this.gT = 1; this.aid = this.abs = 0; this.ast = AID.cross; this.lev = 1;
    this.dx = this.c / this.sr * 1000;
    this.cents = 0; this.centsT = 0;
    // cc = コントロールチェンジで決めた息の圧力 kPa。null なら設定の値と鍵盤の強さを使う
    this.P = 0; this.gate = false; this.vr = 1e9; this.tk = this.th = 1; this.velGain = 1; this.biteT = this.bw = this.voT = this.vo = this.vl = this.fl = this.tc = this.xo = this.xg = this.xq = this.lo = this.eq = this.scA = this.scT = 0; this.glD = -1; this.gl = null; this.np = 55; this.ex = 1; this.q = null; this.cc = null; this.tongue = 0; this.tHold = 0; this.cut = this.rise = this.firm = this.hold = false; this.tx = 0;
    // 舌の奥 (k)。bk = ふさぎ方 0..1, Ps = 喉の奥 (肺の側) の圧力, syl = 最後の発音 (1 = t, 2 = k), sylN = それからの時間
    this.bk = this.bHold = this.Ps = this.syl = this.bc = this.soft = 0; this.bS = .005; this.sylN = 1e9; this.Pmin = 99; this.bRise = this.backHold = false;
     this.tS = .01; this.pr = 0;
    this.h = 1; this.v = 0;
    this.nz = 0; this.seed = 12345; this.ph = 0; this.note = 55;
    this.eI = 0; this.eP = 0; this.lastU = 0; this.flow = 0;
    this.build(); this.reed(); this.setMic(); this.setFing(FING[55]); for (const h of this.H) h.g = h.t;
    this.initOut();
  }
  build() {
    const dx = this.dx, k = Math.PI / 100, bore = this.p.bore, A = this.p.tube === 'A', boreAt = (x, ba) => boreR(A ? fromA(x) : x, bore, ba), len = totalOf(bore, this.p.tube), n = Math.round(len / dx);
    if (n !== this.n) { this.n = n; this.f = new Float64Array(n + 1); this.b = new Float64Array(n + 1); this.r = new Float64Array(n); this.S = new Float64Array(n); }
    const S = this.S; this.len = len;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < 8; j++) s += boreAt((i + (j + .5) / 8) * dx, this.p.baffle) ** 2; S[i] = s / 8 * k; }
    const old = this.H; const T = .5 / this.sr, cc = this.c * 100; // cm/s
    this.H = HOLES.map(([id, x0, b, , t], q) => {
      const x = A ? toA(x0) : x0, a = boreAt(x), D = b / a, Sh = b * b * k, pos = x / dx - .5, i = Math.floor(pos), w1 = pos - i, w0 = 1 - w1;
      // 閉じた孔の空間は、その位置の断面積の増加として扱う
      S[i] += w0 * Sh * t / dx; S[i + 1] += w1 * Sh * t / dx;
      const pad = !FINGER_HOLES.includes(id) && id !== 24;
      const ti = b * (.82 - .193 * D - 1.09 * D * D + 1.27 * D ** 3 - .71 * D ** 4), tm = b * D * (1 + .207 * D ** 3) / 8;
      const te = (t + ti + tm + (pad ? .25 * b : 0)) / 10;      // 実効長 cm
      const o = { id, x, b, i, w0, w1, Sh, kc: T * cc * Sh / te, k1: T * cc * Sh / (.068 * b), R1: 1.505 / Sh,
        Rv: 3e-5 * 25 / (b / 1000) * (te / 100) * 2.5 / Sh, Kn: .0045 / (Sh * Sh), u: 0, vL: 0, iL: 0, pp: 0, g: 0, t: 0, m: 1 };
      if (old) for (const z of ['u', 'vL', 'iL', 'pp', 'g', 't', 'm']) o[z] = old[q][z];
      return o;
    });
    for (const o of this.H) { o.Rz = o.w0 * o.w0 / (2 * S[o.i]) + o.w1 * o.w1 / (2 * S[o.i + 1]); o.Ra = o.R1 / (1 + o.R1 * o.k1); }
    for (let i = 0; i < n - 1; i++) this.r[i] = (S[i] - S[i + 1]) / (S[i] + S[i + 1]);
    // 開口端 (ベル)
    const a = boreAt(len) / 10; this.ek = T * cc / (.6133 * a); this.eRa = 1.505 / (1 + 1.505 * this.ek);
    // 粘性・熱損失: 8 区間ごとにまとめた 1 次シェルフ
    this.L = []; for (let i = 6; i < n - 12; i += 8) {
      const al = q => Math.exp(-3e-5 * Math.sqrt(q) / (boreAt(i * dx) / 1000) * 8 * dx / 1000);
      this.L.push({ i, gh: al(4000), gd: al(150) - al(4000), a: 0, b: 0 });
    }
    this.lk = 1 - Math.exp(-2 * Math.PI * 900 / this.sr);
  }
  setFing(s) { this.fing = s; const o = openHoles(s); for (const h of this.H) { h.t = o.has(h.id) ? 1 : 0; h.m = 1; } }
  setBore(b) { this.set({ bore: b }); }
  // 演奏パラメータの変更。形が変わるものは管とリードの表を作り直す
  set(q) {
    const p = this.p, ch = (...k) => k.some(n => n in q && q[n] !== p[n]), geo = ch('bore', 'tube', 'baffle'), reed = ch('tip', 'len', 'stiff', 'lip'), ch0 = ch('mic', 'dist', 'bore', 'tube'), any = geo || reed || ch('lig', 'tight');
    if ('mic' in q && q.mic !== p.mic) this.mR.fill(0); Object.assign(p, q); if (geo) this.build(); if (reed) this.reed(); if (ch0) this.setMic(); if (any) this.learn = {};
  }
  // 奏者は開きとフェイシングに合う硬さのリードを選ぶので、その分だけ E と唇の力を合わせる (長いほど硬め)
  // マイク: 24 個の孔とベルのそれぞれから届く時間差 (前後の補間つき) と大きさ (距離に反比例)。
  // 音量はマイクの距離ではそろえる。ベルは正面から外れるほど高音が弱い (円形ピストンの指向性の近似)
  setMic() {
    const p = this.p, d = p.dist * 1000; if (p.mic === 'sum') { this.mbk = 1; return; }
    const [mx, my] = p.mic === 'bell' ? [this.len + d * .94, d * .34] : p.mic === 'ear' ? [-90, 110] : [400, d]; // キィ側は下管の中ほどの正面
    const L = this.H.map(h => Math.hypot(mx - h.x, my)); L.push(Math.hypot(mx - this.len, my)); const m = Math.min(...L), ref = p.mic === 'ear' ? 420 : p.mic === 'bell' ? d * 1.0 + 60 : Math.hypot(d, 150);
    L.forEach((l, i) => { const t = (l - m) / 1000 / this.c * this.sr, q = Math.floor(t), a = ref / Math.max(l, 25); this.md[i] = q; this.ma[2 * i] = a * (1 - t + q); this.ma[2 * i + 1] = a * (t - q); });
    const co = (mx - this.len) / Math.max(1, L[24]), si = Math.sqrt(1 - co * co), fc = co > 0 ? 2900 / Math.max(.15, si) : 2900 / (1 + .8 * -co);
    this.mbk = 1 - Math.exp(-2 * Math.PI * fc / this.sr); this.bone = p.mic === 'ear' ? 1 : 0;
  }
  // 圧力差 -4..16 kPa に対するリードの開き (標準 = 1) と、その硬さによる共鳴の変化
  // 低い音用 (設定どおり) と高い音用 (口を適正な範囲へ寄せたもの) の 2 組を作り、音の高さで混ぜる
  reed() {
    const p = this.p, lo = this.lo; [this.tab, this.tabS, this.pc] = this.reedTab(p.stiff, p.lip + lo); [this.tabH, this.tabSH, this.pcH] = this.reedTab(FIT.s + FIT.k * (p.stiff - FIT.s), FIT.l + FIT.k * (p.lip - FIT.l) + .5 * lo);
  }
  reedTab(stiff, lip) {
    const p = this.p, E = REED.E * (4 + 5 * stiff) / 6.5 * Math.pow(p.len / 18.5, 1.8) * Math.pow(p.tip / 1.195, -.47), F = REED.F * (.6 + .8 * lip) * Math.sqrt(p.tip / 1.195), t = new Float64Array(81), S = new Float64Array(81);
    let zero = -1; for (let i = 0; i < 81; i++) { t[i] = reedArea(reedShape(p.tip, p.len, -4 + i * .25, E, F)) / REED_REF; if (zero < 0 && t[i] < .03) zero = i; }
    if (zero > 0) { const d = Math.max(.012, Math.min(.05, t[zero - 1] - t[zero])); for (let i = zero; i < 81; i++) t[i] = t[i - 1] - d; } // 閉じた先は押し付けとして負に延長
    for (let i = 0; i < 80; i++) S[i] = Math.max(.75, Math.min(1.35, Math.pow(.25 / 6.5 / Math.max(.004, t[i] - t[i + 1]), .25))); S[80] = S[79];
    return [t, S, zero > 0 ? -4 + zero * .25 : 16]; // 最後はリードが閉じきる圧力
  }
  // m: 記譜音の MIDI 番号 (実音はこれより 2 低い)
  // slide: スラーなら指を滑らせて移り、舌で始める音ならしゃくりあげる
  // cut: 鳴っている音を舌で区切って移る (タンギング)。息は止めず、舌先がリードに触れている間に指を変える。2 = 舌の奥で区切る (k)、3 = t と k を交互に (ダブルタンギング)
  noteOn(m, vel, legato, slide, cut) {
    if (!(m in FING)) return;
    this.velGain = 1 + this.p.vel * (vel - .7) * .8;
    if (legato && this.gate && slide && !this.hold && !this.backHold && m !== this.note) return this.glide(m, slide === true || slide === 1 ? this.p.glT : slide);
    const air = this.gate || this.P > 1 || this.bk > 0 && this.Ps > 1; cut = +cut || 0; if (cut === 3) cut = air ? this.next() : 1; // 間があいたら t から
    if (this.hold) cut = 1, legato = false; else if (this.backHold && cut !== 1) cut = 2; if (cut === 2) legato = false; // 待っていた舌を離して始める
    this.gl = null; this.glD = -1; if (!legato || !this.gate) { this.scA = slide === 2 ? Math.max(this.p.scoop, 150) : this.p.scoop; this.scT = 0; }
    this.change(m, legato, air ? cut : 0); // 息がもう抜けていれば、ふつうの吹き始め
  }
  next() { return this.syl === 1 && this.sylN < .4 * this.sr ? 2 : 1; }
  // 今の音から m まで。間の指使いを順に通る
  glide(m, d) {
    const a = this.note, up = m > a, now = this.gl ? this.np : a, P = [a, ...PATH.filter(k => up ? k > a && k < m : k < a && k > m).sort((x, y) => up ? x - y : y - x), m];
    const s = Math.max(0, Math.min(.95, (now - a) / (m - a))); this.gl = { a, m, P, i: 0, t: s * d, d, seg: -1 }; this.scA = 0;
  }
  tbl() { return this.cal[this.p.bore + (this.p.tube === 'A' ? 'A' : '')] || this.cal[this.p.bore] || this.cal; }
  get n0() { return this.p.tube === 'A' ? 72 : 71; } // 440 Hz になる記譜音
  ct(n) { const t = this.tbl(); return n in this.learn ? this.learn[n] : -(t[n] ? t[n][0] : 0); }
  gl1(dt) {
    const G = this.gl; G.t += dt; const x = Math.min(1, G.t / G.d), up = G.m > G.a ? 1 : -1; this.np = G.a + (G.m - G.a) * x; this.since = 0;
    while (G.i < G.P.length - 2 && (this.np - G.P[G.i + 1]) * up >= 0) G.i++;
    const A = G.P[G.i], B = G.P[G.i + 1], q = (this.np - A) / (B - A), t = this.tbl();
    if (regOf(A) === regOf(B) && A < 85) { // 開く途中の孔で、間の高さを作る
      if (G.seg !== G.i) { G.seg = G.i; const oa = openHoles(FING[A]), ob = openHoles(FING[B]); G.o = this.H.map(h => [oa.has(h.id), ob.has(h.id)]); G.f0 = this.phase(G.o, 0, this.fm(A, this.ct(A))); G.f1 = this.phase(G.o, 1, this.fm(B, this.ct(B))); G.f1 = G.f0 + wrap(G.f1 - G.f0); }
      const c = this.ct(A) + q * (this.ct(B) - this.ct(A)), f = this.fm(this.np, c), w = G.f0 + q * (G.f1 - G.f0); let lo = 0, hi = 1;
      for (let k = 0; k < 13; k++) { const y = (lo + hi) / 2; if (wrap(this.phase(G.o, y, f) - w) * up < 0) lo = y; else hi = y; }
      const y = (lo + hi) / 2; this.H.forEach((h, i) => { const [a, b] = G.o[i]; h.m = a === b ? 1 : b ? y ** 3 : (1 - y) ** 3; h.g = h.t = a || b ? 1 : 0; });
      this.note = q < .5 ? A : B; this.fing = FING[this.note]; this.centsT = c; this.glD = -1; if (t[A] && t[B]) this.gT = t[A][1] + q * (t[B][1] - t[A][1]);
    } else { // B♭5 より上は、上の音の指使いにして口の中の響きで下げておき、滑らかに戻す。レジスターキィをまたぐ所は滑らせられないので、真ん中で素早く移る
      const hi = Math.min(A, B) >= 84, n = hi ? Math.max(A, B) : q < .5 ? A : B; this.glD = hi ? Math.abs(n - this.np) * 100 : -1; if (n !== this.note || G.seg !== G.i) { G.seg = G.i; if (n !== this.note) { const np = this.np; this.change(n, true); this.np = np; } else this.setFing(FING[n]); }
    }
    if (x >= 1) { this.gl = null; this.glD = this.glD >= 0 ? 0 : -1; this.glH = .06; const e = this.glD; if (this.note !== G.m) { this.change(G.m, true); this.glD = e; } else { this.setFing(FING[G.m]); for (const h of this.H) h.g = h.t; this.c0 = t[G.m] ? t[G.m][0] : 0; this.centsT = this.ct(G.m); this.eN = this.eT = this.since = 0; } }
  }
  // 記譜音 n (小数も可) を、補正 c セントで鳴らすときの管の中での周波数
  fm(n, c) { return 440 * Math.pow(2, (n - this.n0) / 12 - c * this.p.corr / 1200); }
  // 口から見た管の反射の位相。o = 各孔の [前, 後] の開閉、y = 移り具合 0..1
  phase(o, y, f) {
    const w = 2 * Math.PI * f, sr = this.sr, S = this.S, n = this.n, cr = Math.cos(2 * w / sr) * .9993, ci = -Math.sin(2 * w / sr) * .9993, Yr = this._yr ||= new Float64Array(4096), Yi = this._yi ||= new Float64Array(4096); Yr.fill(0, 0, n + 1); Yi.fill(0, 0, n + 1);
    this.H.forEach((h, k) => { const [a, b] = o[k], m = a === b ? (a ? 1 : 0) : b ? y ** 3 : (1 - y) ** 3; if (m < 1e-7) return; const gr = 1 / h.R1, gi = -2 * h.k1 * sr / w, d = gr * gr + gi * gi, zr = gr / d + h.Rv, zi = -gi / d + w / (2 * h.kc * m * sr), e = zr * zr + zi * zi; Yr[h.i] += h.w0 * zr / e; Yi[h.i] -= h.w0 * zi / e; Yr[h.i + 1] += h.w1 * zr / e; Yi[h.i + 1] -= h.w1 * zi / e; });
    let yr = S[n - 1] / 1.505, yi = -S[n - 1] * 2 * this.ek * sr / w, gr = 0, gi = 0;
    for (let i = n - 1; i >= 0; i--) { yr += Yr[i]; yi += Yi[i]; const s = S[i], a = s - yr, b = -yi, c = s + yr, d = yi, e = c * c + d * d, x = (a * c + b * d) / e, z = (b * c - a * d) / e; gr = x * cr - z * ci; gi = x * ci + z * cr; const p = 1 - gr, q = -gi, u = 1 + gr, v = gi, k = u * u + v * v; yr = s * (p * u + q * v) / k; yi = s * (q * u - p * v) / k; }
    return Math.atan2(gi, gr);
  }
  // 舌の当て方。tSoft (0..1) が大きいほど、舌先はゆっくり触れてゆっくり離れ、管に残る響きも口で消さずに残す
  // firm: 鳴り方の区分をまたぐ大きな跳躍と、最高音域の跳躍。響きを残すと前の鳴り方に捕まって裏返るので、しっかり当てて響きを消す
  touch(m, was) {
    const p = this.p, d = Math.abs(m - was), firm = this.firm = regOf(m) !== regOf(was) && d >= 10 || Math.max(m, was) >= 85 && d >= 3, w = 1 - p.tSoft; this.tS = .002 + .02 * p.tSoft; if (this.hold) this.tS = m > 85 ? .005 : .002; else if (firm) this.tS = .005; // 当てたまま待っていた舌は、素早く離す
    this.hold = false; this.ast = [firm ? .8 : (was === m ? .3 : .8) * w * w, 0, 0, 0]; const len = Math.max(p.tCut, p.finger, firm ? .02 : 0); this.tHold = Math.max(.002, len - .85 * this.tS) * this.sr; this.abs = this.tHold + 1.7 * this.tS * this.sr; if (this.tongue <= 0) this.tx = 0; this.rise = true;
  }
  // 舌の奥を上顎の奥に付けて息の通り道をふさぐ (k)。リードには触れない。口の中に残った空気が抜けきると音が止まり、離すと息が一気に戻る
  back() {
    this.bS = .004 + .005 * this.p.tSoft; if (this.backHold) { this.bHold = 0; this.bS = .004; } else if (this.bk < 1) { this.bRise = true; this.bHold = this.p.kCut * this.sr * (1 + .25 * this.rnd()); } if (this.bk <= 0) this.Ps = this.P; this.backHold = false; this.bc++;
  }
  change(m, legato, cut) {
    const reg = regOf, was = this.note; this.np = m;
    this.note = m; this.setFing(FING[m]);
    const t = this.tbl(); this.c0 = t[m] ? t[m][0] : 0; this.centsT = m in this.learn ? this.learn[m] : -(t[m] ? t[m][0] : 0); this.since = this.eN = this.eT = 0; this.gT = t[m] ? t[m][1] : 1;
    if (cut === 2) { // 指は、音が弱まっている間に変える。次の音は、離す前から口で用意しておく
      const held = this.backHold; this.sel = 0; this.aid = this.abs = 0; this.cut = false; this.back(); this.syl = 2; this.sylN = 0; this.soft = this.p.kSoft * (1 + .28 * this.rnd()); // soft: k で始めた音の弱さ (音ごとに少し揺れる)
     
      if (reg(m) !== reg(was) || Math.max(m, was) >= 85) { this.ast = [.6, 0, 0, 0]; this.abs = this.bHold + .01 * this.sr; }
      if (m >= 71 && this.p.help) this.aimAt(m, held ? m >= 79 ? .8 : ATK : m >= 82 ? 1 : ATK);
    } else if (!legato || !this.gate) { // 発音。舌をリードに当てて振動を止め、その間に息の圧力をためて離す。tong = 0 なら舌を使わず息だけで始める
      if (this.backHold) { this.backHold = false; this.bHold = 0; } this.syl = 1; this.sylN = 0;
      this.sel = 0; this.aid = this.abs = 0;
      this.cut = !!cut;
      if (cut || this.p.tong > 0) { this.tc++; const held = cut && this.hold; if (cut) { this.touch(m, was); if (m >= 85 && (held || this.firm && this.p.tube === 'A')) this.aimAt(m, 1); } else { this.tongue = this.tx = 1; this.rise = this.hold = false; this.tHold = this.p.tHold * this.th * this.sr; } if (m >= 71 && m < 85 && this.p.help) this.aimAt(m, held && m >= 82 ? 1 : ATK); // 短い音がすぐ立ち上がるように、当てていた舌を離すときは高めの音ほどしっかり狙う
        if (!cut && was !== m && this.p.help) { this.ast = AID.tongue; this.abs = this.tHold; } } // 前の音の響きを、離すまでに消す // 舌を離す前から、口で狙いの音を用意しておく
    }
    // スラー (奏者の補助): 舌は使わず、口をゆるめて前の共鳴を吸収し、息の支えで次の共鳴へ移す
    else if (this.p.help) {
      const d = m - was, cross = reg(m) !== reg(was), A = this.p.tube === 'A', fall = A && was >= 85 && m < 85 && d > -7; // fall: A管で裏返りやすい、最高音域からすぐ下への移り
      const a = fall ? AID.alt : A && d <= -14 && m < 71 ? AID.down : d <= -8 && was >= 71 && was < 85 && m < 71 || d <= -17 || was >= 85 && m < 85 && d <= -7 ? AID.down
        : Math.max(m, was) >= 85 && Math.abs(d) >= 3 ? AID.alt : d >= 12 && m >= 84 ? AID.up : cross ? AID.cross : null;
      if (fall) this.aimAt(m, 1.3); else if (m >= 71 && was !== m && (m >= 85 || a !== AID.alt && a !== AID.up) && this.p.help) { // 倍音で鳴る音へ移るとき。最高音域は、どの指使いから来るときも
        this.aimAt(m, SELN[m] || 1);
      }
      if (a) { this.ast = a; this.abs = a[1] * this.sr; this.rk = Math.max(this.rk, Math.min(1, a[0])); this.aid = a[3] * this.sr; }
    }
    this.gate = true;
  }
  aimAt(m, k) { this.sel = this.sk = k; this.fg = Math.tan(Math.PI * 440 * Math.pow(2, (m - this.n0) / 12) / this.sr); this.fq = 1 / SEL.q; this.fa = 1 / (1 + this.fg * (this.fg + this.fq)); }
  // 楽譜の自動演奏。list = [秒, 記譜音 (0 = 息を止める, -1 = 息の強さだけ変える, -2 / -3 = 舌先 / 舌の奥で止めて待つ), 1 = スラー / 0 = 舌で始める / 2 = 舌で区切る (長さは設定の tCut) / 3 = 舌の奥で区切る (kCut), 息の倍率, 指を滑らせて移る秒数]
  // 曲の 6 番目の欄は口の動き。b: 噛む強さ, o: 口の形 (負 = 開く), k: 舌の間にためる息の倍率, h: 舌を当てている時間の倍率
  play(list) { this.free(); this.q = list; this.qi = 0; this.qt = 0; }
  free() { if (this.q) { this.biteT = this.voT = 0; this.vr = 1e9; this.tk = this.th = 1; } this.q = null; }
  tick(dt) {
    const q = this.q; while (this.qi < q.length && q[this.qi][0] <= this.qt) { const [, m, leg, ex, gl, x] = q[this.qi++]; if (ex) this.ex = ex; if (x) { if ('b' in x) this.biteT = x.b; if ('o' in x) { this.voT = x.o; this.vr = 12; } if ('k' in x) { this.tk = x.k; this.th = x.h; } } if (m > 0) this.noteOn(m, .7, leg === 1, leg === 1 && gl, leg === 2 ? 1 : leg === 3 ? 2 : 0); else if (m === 0) this.noteOff(); else if (m <= -2) this.stop(-1 - m); }
    this.qt += dt; if (this.qi >= q.length) this.free();
  }
  noteOff() { this.gate = false; } // 舌を当てて待っているときは、息が抜けるまで当てたまま
  // スタッカート: 舌先をリードに当てて音を止め、次の音まで当てたままにする。息は止めないので、次に舌を離した瞬間に鳴り出す。1 秒たっても次の音が来なければ、そのまま息を抜く
  // kind: 1 = 舌先、2 = 舌の奥、3 = ダブルタンギングの順番どおり
  stop(kind = 1) { if (!this.gate || this.hold || this.backHold) return; if (kind === 3) kind = this.next();
    if (kind === 2) { this.bc++; this.bS = .004 + .005 * this.p.tSoft; this.bRise = true; if (this.bk <= 0) this.Ps = this.P; this.bHold = this.sr; this.backHold = true; this.aid = this.abs = 0; this.since = -1e9; return; }
    this.cut = this.rise = this.hold = true; this.firm = false; this.tS = .008; if (this.tongue <= 0) this.tx = 0; this.tHold = this.sr; this.ast = [.3, 0, 0, 0]; this.aid = 0; this.abs = .03 * this.sr; this.since = -1e9; }
  // 奏者の耳: 鳴っている音の高さを測り、口で少しずつ合わせる。合わせた量は音ごとに覚える
  hear(y) {
    this.since++; this.eT++;
    if (this.eOld < 0 && y >= 0) { const t = this.eT - y / (y - this.eOld); if (this.eN++ === 0) this.eF = t; else if (t - this.eF > .05 * this.sr) {
      const f = (this.eN - 1) * this.sr / (t - this.eF);
      const c = 1200 * Math.log2(this.fNom / f), d = c - this.centsT;
      if (this.since > .07 * this.sr && Math.abs(d) < 70) { this.centsT = Math.max(-this.c0 - 45, Math.min(-this.c0 + 45, this.centsT + .4 * d)); this.learn[this.note] = this.centsT; }
      this.eT = 0; this.eN = 0; } }
    this.eOld = y;
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 2147483648 - 1; }
  initOut() {
    this.lp = []; const fc = Math.min(18000, this.fs * .42), w = 2 * Math.PI * fc / this.sr;
    for (const Q of [.5412, 1.3066]) { const al = Math.sin(w) / (2 * Q), c = Math.cos(w), a0 = 1 + al; this.lp.push({ b0: (1 - c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0, z1: 0, z2: 0 }); }
    this.o = [0, 0, 0, 0]; this.frac = 0; this.dc = 0; this.dcx = 0;
  }
  // スラーの直後、狙った音の響きだけを残して、ほかの共鳴 (裏返りの元) を口で少し吸い取る
  focus(x) {
    if (this.sel <= 0) return 0;
    const v = x - this.f2, b = this.fa * (this.f1 + this.fg * v), l = this.f2 + this.fg * b; this.f1 = 2 * b - this.f1; this.f2 = 2 * l - this.f2;
    const a = SEL.amt * Math.min(1, this.sel * 2); if (this.tongue < 1) this.sel = Math.max(0, this.sel - 1 / (SEL.dur * this.sr)); return a * (x - b * this.fq);
  }
  // 管を 1 ステップ進める。W: リードの開口, Pm: 口の中の圧力。戻り値は放射音
  step(Pm, W) {
    const { f, b, r, S, n } = this;
    let rad = 0, all = 0, z = -1; const { ma, md, mR, mk } = this, mic = this.p.mic !== 'sum';
    // 音孔: 慣性 + 放射 + 粘性 + 乱流損失を持つ分岐
    for (const h of this.H) {
      z++;
      // 指やパッドは、孔の径の約 1/4 (全行程の 3 割ほど) まで近づいて初めてふさぐ効果が出る
      const g = h.g > .3 ? 1 : h.g / .3;
      if (g < .002) { if (h.u !== 0) { h.u = h.vL = h.iL = h.pp = 0; } continue; }
      const i = h.i, ph = h.w0 * (f[i] + b[i]) + h.w1 * (f[i + 1] + b[i + 1]);
      const R = h.Rv + h.Kn * Math.abs(h.u) + (g < .999 ? .25 / h.Sh * (1 / g - 1) : 0), Ea = h.Ra * (h.iL + h.k1 * h.pp), kc = h.kc * h.m; // h.m < 1: 指を滑らせて、少しだけ開いた孔
      const u = (h.u + kc * (h.vL + ph + Ea)) / (1 + kc * (h.Ra + R + h.Rz));
      const pp = h.Ra * u - Ea;
      h.iL += h.k1 * (pp + h.pp); h.pp = pp; h.vL = ph - h.Rz * u - pp - R * u;
      const du = u - h.u; h.u = u; all += du;
      if (mic) { const j = mk + md[z]; mR[j & 1023] += du * ma[2 * z]; mR[j + 1 & 1023] += du * ma[2 * z + 1]; }
      const d0 = h.w0 * u / (2 * S[i]), d1 = h.w1 * u / (2 * S[i + 1]);
      f[i] -= d0; b[i] -= d0; f[i + 1] -= d1; b[i + 1] -= d1;
    }
    const lk = this.lk;
    for (const l of this.L) { const i = l.i; l.a += lk * (f[i] - l.a); l.b += lk * (b[i] - l.b); f[i] = l.gh * f[i] + l.gd * l.a; b[i] = l.gh * b[i] + l.gd * l.b; }
    // ベル端の反射と放射
    const e = f[n - 1], Ea = this.eRa * (this.eI + this.ek * this.eP), be = (e * (this.eRa - 1) - Ea) / (this.eRa + 1);
    const pe = e + be, ue = (e - be) * S[n - 1]; this.eI += this.ek * (pe + this.eP); this.eP = pe;
    const dB = ue - this.lastU; this.lastU = ue; all += dB;
    if (mic) { this.mb += this.mbk * (dB - this.mb); const j = mk + md[24]; mR[j & 1023] += this.mb * ma[48]; mR[j + 1 & 1023] += this.mb * ma[49]; rad = mR[mk]; mR[mk] = 0; this.mk = mk + 1 & 1023;
      // 部屋の反射がない分、音ごとの音量差が実際より大きく出るので、7 割ほどならす
      this.eS += 4e-4 * (all * all - this.eS); this.eM += 4e-4 * (rad * rad - this.eM); if ((mk & 31) === 0) this.mg += .05 * (Math.min(3, Math.pow((this.eS + 1e-7) / (this.eM + 1e-7), .35)) - this.mg);
      rad *= this.mg;
    } else rad = all;
    // リード: ベルヌーイの式と管の応答を連立して解く
    const b0 = b[0], w = W / S[0], q = Pm - 2 * b0, aq = q < 0 ? -q : q, s = (-w + Math.sqrt(w * w + 4 * aq)) / 2;
    const u = q < 0 ? -w * s : w * s, fin = (this.abs > 0 ? (1 - this.ast[0] * (this.cut && !this.firm ? this.tongue : 1)) * b0 : b0) + u - this.focus(b0);
    this.pr = 2 * b0 + u; this.flow = u * S[0]; this.fl += 1e-4 * (this.flow - this.fl); // fl = 平均の息の量 (表示用)
    // 区間境界の散乱と伝搬
    let bo = be;
    { const t = b[n - 1]; b[n - 1] = be; bo = t; }
    for (let i = n - 2; i >= 0; i--) { const fi = f[i], d = r[i] * (fi - bo), t = b[i]; b[i] = bo + d; f[i + 1] = fi + d; bo = t; }
    f[0] = fin;
    return rad;
  }
  // 口の動き。biteT: 噛む強さ (-1 = ゆるめる, 1 = 噛む)。voT: 口の中の形 (-1 = 「フオア」と開いて下げる, 1 = 響きを上に置いて少し上げる)。しゃくりあげも同じ動き
  // vr: voT へ動かす速さ (1 秒あたり)。画面が重くても音が飛ばないように、ここで少しずつ動かす
  // ここで決めるのは、唇 (lo) と、口の中の響きの高さ xo・強さ xg・鋭さ xq だけ。音の高さは、管とリードと口の計算の結果として動く
  bite(dt) {
    const p = this.p, n = this.note; this.bw += (this.biteT - this.bw) * (1 - Math.exp(-dt / .03)); if (Math.abs(this.bw) < .003 && !this.biteT) this.bw = 0; const vd = this.voT - this.vl, vs = this.vr * dt; this.vl = Math.abs(vd) <= vs ? this.voT : this.vl + Math.sign(vd) * vs; this.vo += (this.vl - this.vo) * (1 - Math.exp(-dt / .02)); if (Math.abs(this.vo) < .003 && !this.vl) this.vo = 0;
    let sc = 0; if (this.scA > 0) { if (this.tongue < 1) this.scT += dt; const x = Math.min(1, this.scT / p.scoopT); sc = this.scA * (1 - x * x * (3 - 2 * x)); if (x >= 1) this.scA = 0; }
    const w = this.bw, v = this.vo, hold = this.glD >= 0, re = REACH(n), T = (p.bendD * Math.max(0, -v) + sc) * re + (hold ? this.glD : 0), up = Math.max(0, v), a = hold ? 1 : Math.min(1, T / 15); if (hold && !this.gl && (this.glH -= dt) <= 0) this.glD = -1;
    this.eq = Math.min(1, (p.bendD * Math.max(0, -v) + sc) / 200); this.xo = a ? Math.min(n < 74 ? 105 : 1e4, bendX(n, T)) : up ? -300 : 0; this.xg = (n < 74 ? 10 : VT.g) * a + 2 * up; this.xq = VT.q * a + 6 * up;
    // 強く噛みすぎるとリードが閉じて音が消えるので、上げる側は控えめ
    const lo = (w > 0 ? .2 : .3) * w - .2 * this.eq + .1 * up + .15 * p.vibDepth * Math.sin(2 * Math.PI * this.ph); if (Math.abs(lo - this.lo) > .015 || lo === 0 && this.lo) { this.lo = lo; this.reed(); }
  }
  process(out, N) {
    if (this.q) this.tick(N / this.fs);
    if (this.gl) this.gl1(N / this.fs); this.bite(N / this.fs);
    const sr = this.sr, p = this.p, o = this.o;
    const kA = 1 - Math.exp(-1 / (p.attack * sr)), kR = 1 - Math.exp(-1 / (p.release * sr)), kS = 1 - Math.exp(-1 / (.01 * sr)), kF = 1 / (p.finger * sr), tk = 1 / (p.tOff * sr), sOn = 1 / (.7 * this.tS * sr), sOff = 1 / (this.tS * sr), kT = 1 - Math.exp(-1 / (.003 * sr));
    const fw = p.help ? .4 + .6 * Math.max(0, Math.min(1, (this.note - FIT.n0) / (FIT.n1 - FIT.n0))) : 0, st = p.stiff + fw * (1 - FIT.k) * (FIT.s - p.stiff), lp = p.lip + fw * (1 - FIT.k) * (FIT.l - p.lip) + this.lo;
    // CC の息は 0 で無音。弱い側 (1.5〜2.2 kPa) では、高い音で息を寄せる補助を外していき、自然に消えるようにする
    const cc = this.cc, kg = this.syl === 2 ? 1 - this.soft * Math.exp(-this.sylN / (.15 * sr)) : 1, Bs = (cc === null ? p.breath * this.velGain * this.ex : cc) * kg, k0 = cc === null ? 1 : Math.max(0, Math.min(1, (cc - 1.5) / .7)), Be = Bs + k0 * fw * (1 - FIT.kP) * (FIT.P - Bs);
    const dyn = Math.pow(Bs / Math.max(.01, Be), .8) * Math.pow((cc === null ? this.ex : cc / 3.8) * kg, 1.5); // kg: k は t ほど強く出られず、100 ms ほどかけて戻る
    const lg = LIG[p.lig], wr = 2 * Math.PI * Math.pow(18.5 / p.len, .6) * lg[1] * (.95 + .083 * p.tight) * (2200 + 700 * st + 300 * lp + FR2 * Math.max(0, this.note - 90) / 6 + (this.note === 90 ? 150 : 0)) / sr, hi = Math.max(0, Math.min(1, (this.note - 81) / 3)), gr = (.8 + .4 * lp + lg[0] + .12 * (.6 - p.tight)) * (1 - .3 * hi - GR2 * (this.note === 90 ? 1 : Math.max(0, Math.min(1, (this.note - 90) / 4)))), sup = 1 + (this.note < 71 ? 0 : .06) + .12 * hi;
    // 声道の共鳴: 高音ほど、鳴らす音の高さに合わせて口の中を響かせる
    const top = Math.max(0, Math.min(1, (this.note - 90) / 2)); // 記譜 F♯6 より上は口の共鳴をさらに鋭く強くする
    const ft = 440 * Math.pow(2, ((this.gl && this.glD < 0 ? this.np : this.note) - this.n0) / 12 - (this.centsT * p.corr + this.xo) / 1200), tg = Math.tan(Math.PI * ft / sr), tq = 1 / (VQ + (VQ2 - VQ) * top + this.xq), ta = 1 / (1 + tg * (tg + tq));
    const tGT = this.xg + p.voice * (AIM[this.note] || 1) * (this.note < 71 ? 0 : Math.min(1, .15 + (this.note - 71) / 13)) * (VOICE + (VOICE2 - VOICE) * top);
    const tnk = 1 - Math.exp(-2 * Math.PI * p.tone / sr);
    const ear = p.ear && this.gate && !this.gl && !this.scA && !this.eq && !this.bw && !this.vo, _0 = ear || (this.since = this.eN = this.eT = 0), eg = Math.tan(Math.PI * ft / sr), ea = 1 / (1 + eg * (eg + 1 / 3)); this.fNom = 440 * Math.pow(2, (this.note - this.n0) / 12);
    const cap = p.tCap * (this.pc + (this.pcH - this.pc) * fw); // これより強くためると、舌を離してもリードが閉じたまま鳴り出さない
    const base = 1200 * Math.log2(p.a4 / 440);
    for (let i = 0; i < N; i++) {
      const rate = sr / this.fs * Math.pow(2, (this.cents * p.corr + base) / 1200);
      this.frac += rate;
      while (this.frac >= 1) {
        this.frac -= 1;
        this.ph += p.vibRate / sr; if (this.ph > 1) this.ph -= 1;
        const vib = p.vibDepth * Math.sin(2 * Math.PI * this.ph);
        const tgt = this.gate ? Be * sup * (1 + .1 * vib) : 0;
        const aid = this.aid > 0; if (aid) this.aid--; if (this.abs > 0) this.abs--; this.sylN++;
        // 舌がリードを押さえている間は音にならないので、息は先にたまっている (tong = 離す瞬間までにためる割合)
        if (this.bk > 0 || this.bRise) { // 舌の奥がふさいでいる間。肺の側の圧力は保たれ (離したときにリードが閉じたままにならない強さまで)、口の中の圧力は、狭いすき間から入る息とリードへ出ていく息の差で決まる
          this.Ps += this.gate ? (Math.min(tgt, cap) - this.Ps) * kT : -this.Ps * kR; const G = (1 - this.bk) ** 2 * BACK.S * Math.sqrt(2000 / (1.16 * Math.max(.02, Math.abs(this.Ps - this.P)))), K = 1.16 * this.c * this.c / (1000 * BACK.V * sr);
          this.P = Math.max(0, (this.P + K * (G * this.Ps - Math.max(0, this.flow) * .1 / (1.16 * this.c))) / (1 + K * G));
          if (this.bRise) { this.bk = Math.min(1, this.bk + 1 / (this.bS * sr)); if (this.bk >= 1) this.bRise = false; } else if (this.backHold && !this.gate && this.Ps < .2) { this.backHold = false; this.bHold = 0; } else if (this.bHold > 0) { if (--this.bHold <= 0 && this.backHold) { this.gate = false; this.bHold = 1e12; } } else if ((this.bk -= 1 / (this.bS * sr)) < 0) this.bk = 0;
          this.Pmin = Math.min(this.Pmin, this.P);
        } else if (this.tongue === 1 && this.gate) { this.P += (Math.min(tgt * (this.cut ? 1 : p.tong) * this.tk, cap) - this.P) * kT; this.fw = fw; this.cents = this.centsT; }
        else this.P += ((aid ? tgt * (1 + this.ast[2]) : tgt) - this.P) * (this.gate ? kA : kR);
        if (this.rise) { const x = this.tx = Math.min(1, this.tx + sOn); this.tongue = x * x * (3 - 2 * x); if (x >= 1) this.rise = false; } // 舌先が触れ始めてから、止めきるまで
        else if (this.hold && !this.gate && this.P < .2) { this.hold = false; this.tHold = 0; } else if (this.tHold > 0) { if (--this.tHold <= 0 && this.hold) { this.gate = false; this.tHold = 1e12; } } else if (this.tongue > 0) { if (this.cut) { const x = this.tx = Math.max(0, this.tx - sOff); this.tongue = x * x * (3 - 2 * x); } else this.tongue = Math.max(0, this.tongue - tk); }
                this.cents += (this.centsT - this.cents) * kS;
        for (const h of this.H) if (h.g !== h.t) h.g = h.t > h.g ? Math.min(1, h.g + kF) : Math.max(0, h.g - kF);
        this.nz += .35 * (this.rnd() - this.nz);
        const Pm = this.P * (1 + p.noise * .12 * this.nz), h = this.h;
        const op = .5 * (h + Math.sqrt(h * h + EPS)) * (1 - this.tongue);
        this.tG = this.tongue === 1 ? tGT : this.tG + (tGT - this.tG) * kS;
        const v3 = this.flow - this.t2, bp = ta * (this.t1 + tg * v3), lpv = this.t2 + tg * bp; this.t1 = 2 * bp - this.t1; this.t2 = 2 * lpv - this.t2;
        const Pi = Pm - (this.tG + SEL.vb * this.sel) * tq * bp;
        const rad = this.step(Pi, 1.3 * op);
        const dp = Math.max(0, Math.min(79.99, (Pi - this.pr + 4) * 4)), di = dp | 0, df = dp - di, q0 = 1 - this.fw, q1 = this.fw, wk = wr * (q0 * (this.tabS[di] + df * (this.tabS[di + 1] - this.tabS[di])) + q1 * (this.tabSH[di] + df * (this.tabSH[di + 1] - this.tabSH[di])));
        this.fw += (fw - this.fw) * kS;
        this.v += wk * (wk * ((1 - this.tongue) * (q0 * (this.tab[di] + df * (this.tab[di + 1] - this.tab[di])) + q1 * (this.tabH[di] + df * (this.tabH[di + 1] - this.tabH[di]))) - h) - (gr * (1 + SEL.gr * this.sel) + p.tDamp * this.tongue) * this.v);
        if (ear) { const q = this.pr - this.e2, y1 = ea * (this.e1 + eg * q), y2 = this.e2 + eg * y1; this.e1 = 2 * y1 - this.e1; this.e2 = 2 * y2 - this.e2; this.hear(y1); }
        this.h = h + this.v; if (this.h < -.04) { this.h = -.04; if (this.v < 0) this.v = 0; }
        this.mB += .05 * (this.pr - this.mB); this.tn += tnk * (rad + this.bone * .012 * this.mB - this.tn); this.tn2 += tnk * (this.tn - this.tn2);
        let y = this.tn2;
        for (const l of this.lp) { const q = l.b0 * y + l.z1; l.z1 = 2 * l.b0 * y - l.a1 * q + l.z2; l.z2 = l.b0 * y - l.a2 * q; y = q; }
        o[0] = o[1]; o[1] = o[2]; o[2] = o[3]; o[3] = y;
      }
      const t = this.frac / rate < 1 ? this.frac : 0, a = o[0], b = o[1], c = o[2], d = o[3];
      const s = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      const y = s - this.dcx + .9985 * this.dc; this.dcx = s; this.dc = y;
      this.lev += (this.gT * dyn - this.lev) * .002; out[i] = y * 1.2 * this.lev;
    }
    if (!(Math.abs(this.pr) < 1e3)) this.reset();
  }
  // 口の動き (表示用)。rel と aim は前回呼んでからの最大値
  mouth() {
    const p = this.p, n = this.note, hi = Math.max(0, Math.min(1, (n - 81) / 3)), top = Math.max(0, Math.min(1, (n - 88) / 4));
    const o = { P: this.P, F: REED.F * (.6 + .8 * (p.lip + this.lo)) * Math.sqrt(p.tip / 1.195), hi, top, rel: this.rk, aim: this.sk, tone: this.tG, f: 440 * Math.pow(2, (n - this.n0) / 12), tongue: this.gate ? this.tongue : 0, xg: this.xg, eq: this.eq, bite: this.bw, gl: this.gl ? 1 : 0, note: this.gl ? this.np : n, tc: this.tc, back: this.gate ? this.bk : 0, bc: this.bc, low: Math.min(this.P, this.Pmin), fl: Math.max(0, this.fl) * .1 / (1.16 * this.c) * 6e4, pc: this.pc + (this.pcH - this.pc) * this.fw };
    this.rk = this.abs > 0 && (this.ast[0] > .8 || this.ast[2]) ? this.ast[0] : 0; this.sk = this.sel; this.Pmin = 99; return o;
  }
  reset() {
    this.mR.fill(0); this.mb = this.mB = this.e1 = this.e2 = this.eOld = this.f1 = this.f2 = this.sel = this.tn = this.tn2 = this.nz = 0; this.mg = this.lev = 1; this.eS = this.eM = 1e-4; if (!isFinite(this.centsT)) this.centsT = 0; this.cents = this.centsT; this.f.fill(0); this.b.fill(0); for (const h of this.H) h.u = h.vL = h.iL = h.pp = 0; for (const l of this.L) l.a = l.b = 0;
    for (const l of this.lp) l.z1 = l.z2 = 0; this.o = [0, 0, 0, 0]; this.h = 1; this.t1 = this.t2 = this.flow = this.fl = this.v = this.pr = this.P = this.Ps = this.bk = this.dc = this.dcx = this.eI = this.eP = this.lastU = 0;
  }
  // 管内の圧力分布 (表示用)
  profile(a) { const n = a.length; for (let i = 0; i < n; i++) { const j = Math.round(i / (n - 1) * (this.n - 1)); a[i] = this.f[j] + this.b[j]; } return a; }
}
// 線形な管の入力インピーダンスの共鳴 (検証用): 口側を閉じて流量インパルスを与える
function resonances(m, bore = 'rcp', nT = 1 << 15) {
  const c = new Clarinet(48000); c.setBore(bore); c.setFing(typeof m === 'string' ? m : FING[m]); for (const h of c.H) h.g = h.t;
  const y = new Float64Array(nT); c.f[0] = 1; for (let i = 0; i < nT; i++) { y[i] = c.f[0] + c.b[0]; const b0 = c.b[0]; c.step(0, 0); }
  const Z = f => { let re = 0, im = 0, w = 2 * Math.PI * f / 96000; const k = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = 0; i < nT; i++) { const s = y[i] + k * s1 - s2; s2 = s1; s1 = s; } return Math.sqrt(s1 * s1 + s2 * s2 - k * s1 * s2); };
  const pk = []; let a = Z(80), b = Z(84); for (let f = 88; f < 2200; f += 4) { const q = Z(f); if (b > a && b > q && b > 3) { const d = (a - q) / (2 * (a - 2 * b + q)); pk.push([+(f - 4 + 4 * d).toFixed(1), +b.toFixed(1)]); } a = b; b = q; }
  return pk;
}
