// B♭管クラリネットの物理モデル。src/engine.js と同じ計算を C++ に写したもの (考え方の説明は engine.js にある)
// 音を出している間はメモリの確保をしない (process, noteOn, noteOff, set, reset, play)
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <utility>
#include <vector>
#include "tables.h"

namespace vcl {
constexpr double PI = 3.14159265358979323846, NaN = std::numeric_limits<double>::quiet_NaN();
constexpr int LO = 52, HI = 96; // 記譜の音域。実音はこれより 2 低い
inline double clamp01(double v) { return std::max(0., std::min(1., v)); }

enum class Bore { rcp, y250, poly };
enum class Tube { Bb, A };
enum class Mic { sum, key, bell, ear };
enum class Lig { metal, leather };

struct Params {
  double breath = 3.6, stiff = .5, lip = .5, noise = .25, vibDepth = 0, vibRate = 5, attack = .018, tong = 1, bendD = 200, scoop = 0, scoopT = .14, glT = .8,
    tCap = .62, tHold = .012, tCut = .015, kCut = .008, kSoft = .24, tSoft = .6, tOff = .0007, tDamp = 2, release = .05, vel = .5, finger = .006, corr = 1, a4 = 440, voice = 1, tone = 3000,
    tip = 1.09, len = 17.5, baffle = 0, tight = .6, dist = 1;
  Bore bore = Bore::rcp; Tube tube = Tube::Bb; Mic mic = Mic::sum; Lig lig = Lig::metal; bool help = true, ear = true;
};

// 曲の 1 つの出来事。note: 0 = 息を止める, -1 = 息の強さだけ変える。NaN = 変えない
struct Event { double t; int note; bool legato = false; double ex = 0, glide = 0, b = NaN, o = NaN, k = NaN, h = NaN; int cut = 0; }; // cut: 1 = 舌先で区切る (長さは設定の tCut)、2 = 舌の奥で区切る (k)。note: -2 / -3 = 舌先 / 舌の奥で止めて待つ

// 口の動き (表示用)
struct Mouth { double P, F, hi, top, rel, aim, tone, f, tongue, xg, eq, bite, note, fl, pc; int gl, tc; double back; int bc; double lo; }; // back: 舌の奥のふさぎ方 0..1, lo: 前回からいちばん下がった息の圧力

inline uint32_t openHoles(int note) { // 開いている孔の番号を、ビットの並びで返す
  const char* s = FING[note - LO]; bool f[128] = {}; const char* p = s; while (*p && *p != ' ') f[(int)*p++] = true;
  bool A = false, Gs = false, Eb = false, Cs = false, Ab = false, E = false, F = false, Fs = false;
  while (*p) { while (*p == ' ') p++; const char* q = p; while (*q && *q != ' ') q++; const auto n = q - p; const char a = n > 0 ? p[0] : 0, b = n > 1 ? p[1] : 0;
    if (a == 'A') (b == 'b' ? Ab : A) = true; else if (a == 'G') Gs = true; else if (a == 'C') Cs = true; else if (a == 'E') (b == 'b' ? Eb : E) = true; else if (a == 'F') (b == 's' ? Fs : F) = true; p = q; }
  uint32_t o = 0; auto add = [&](int i) { o |= 1u << i; }; const bool rh = f['4'] || f['5'] || f['6'];
  if (f['R']) add(24);
  if (A) { add(21); add(20); }
  if (Gs) add(20);
  if (!f['T']) add(18);
  if (!f['T'] && !f['1']) add(19);
  if (!f['1']) add(16);
  if (!f['2']) add(14);
  if (!f['2'] && !rh) add(15);
  if (Eb) add(12);
  if (!f['3']) add(11);
  if (Cs) add(10);
  if (!rh) add(9);
  if (!f['4']) add(8);
  if (!f['5']) add(6);
  if (!f['6']) add(5);
  if (Ab) add(4);
  if (!E && !F && !Fs) add(3);
  if (Fs) add(2);
  if (!E) add(1);
  return o;
}

// A管。B♭管から比例で作る (根拠は src/engine.js)
inline const double AK = std::pow(2., 1 / 12.); constexpr double AC = 1, AE = 590.1;
inline double toA(double x) { return x <= 121 ? x : x < 156.5 ? 121 + (x - 121) * (AK * 156.5 + AC - 121) / 35.5 : x <= AE ? AK * x + AC : x + AK * AE + AC - AE; }
inline double fromA(double x) { const double p = AK * 156.5 + AC, q = AK * AE + AC; return x <= 121 ? x : x < p ? 121 + (x - 121) * 35.5 / (p - 121) : x <= q ? (x - AC) / AK : x - q + AE; }
inline double totalOf(Bore b, Tube t) { const double l = b == Bore::rcp ? 674.6 : 664; return t == Tube::A ? toA(l) : l; }

class Clarinet {
  static constexpr int NMAX = 224, HN = 24;
  struct Aid { double ab, tab, br, tbr; }; // 吸収の強さ, その時間, 息の増減, その時間
  static constexpr Aid CROSS{0, 0, .3, .04}, TONGUE{.8, 0, 0, 0}, ALT{1.1, .02, -.2, .05}, UP{1, .03, -.7, .02}, DOWN{1, .05, -.95, .045};
  static constexpr double EPS = .02, VQ = 1.5, VOICE = 1, VQ2 = 4, VOICE2 = 1.5, FR2 = 1800, GR2 = .15, RDX = .5, REED_E = 8.99e9, REED_F = 3.49, REED_REF = 10.48;
  static constexpr double FITs = .5, FITl = .5, FITP = 3.8, FITk = .15, FITkP = .35, FITn0 = 62, FITn1 = 76, SELamt = .5, SELdur = .06, SELq = 3, SELvb = 2, SELgr = .4, VTg = 7, VTq = 4, ATK = .6;
  static constexpr double BK_S = 1.2e-4, BK_V = 4e-5; // 舌の奥の通り道の広さ (m²) と、舌より前の口の中の容積 (m³)。目安の値
  struct Hole { double x, b, w0, w1, Sh, kc, k1, R1, Rv, Kn, Rz, Ra, u = 0, vL = 0, iL = 0, pp = 0, g = 0, t = 0, m = 1; int id, i; };
  struct Loss { int i; double gh, gd, a, b; };
  struct Lp { double b0, a1, a2, z1, z2; };
  struct Glide { bool on = false; int a = 0, m = 0, i = 0, seg = -1, n = 0; double t = 0, d = 0, f0 = 0, f1 = 0; std::array<int, 64> P{}; uint32_t oa = 0, ob = 0; };
  using Tab = std::array<double, 81>;

  double fs; static constexpr double sr = 96000, c = 346; double dx = c / sr * 1000, len = 0;
  int n = 0, nl = 0; std::array<double, NMAX + 1> f{}, b{}, r{}, S{}; std::array<Hole, HN> H{}; std::array<Loss, 32> L{}; bool built = false;
  double ek = 0, eRa = 0, lk = 0;
  std::array<double, 50> ma{}; std::array<int, 25> md{}; std::array<double, 1024> mR{}; int mk = 0; double mB = 0, mb = 0, mbk = 1, bone = 0;
  bool byCut = false, rise = false, firm = false, hold = false; double tS = .01; double tx = 0; // 舌の動き 0..1 (tx を滑らかな曲線に通したものが tongue)
  // 舌の奥 (k)。bk = ふさぎ方 0..1, Ps = 喉の奥 (肺の側) の圧力, syl = 最後の発音 (1 = t, 2 = k), sylN = それからの時間
  double bk = 0, bS = .005, bHold = 0, Ps = 0, Pmin = 99, sylN = 1e9; bool bRise = false, backHold = false; int syl = 0, bc = 0; double soft = 0; // soft: k で始めた音の弱さ (音ごとに少し揺れる)
  double sel = 0, f1 = 0, f2 = 0, fa = 0, fg = 0, fq = 1, c0 = 0, eS = 1e-4, eM = 1e-4, mg = 1, rk = 0, sk = 0, fw = 0;
  std::array<double, 128> learn{};
  double e1 = 0, e2 = 0, eOld = 0, eF = 0, eT = 0, since = 0, eN = 0, tn = 0, tn2 = 0, t1 = 0, t2 = 0, tG = 0, gT = 1, aid = 0, abs_ = 0, lev = 1; Aid ast = CROSS;
  double cents = 0, centsT = 0, P = 0, vr = 1e9, tk = 1, th = 1, velGain = 1, biteT = 0, bw = 0, voT = 0, vo = 0, vl = 0, fl = 0, xo = 0, xg = 0, xq = 0, lo = 0, eq = 0, scA = 0, scT = 0, glD = -1, glH = 0, np = 55, ex = 1, cc = NaN, tongue = 0, tHold = 0, pr = 0;
  int tc = 0, note = 55; bool gate = false, playing = false; Glide gl; std::vector<Event> q; size_t qi = 0; double qt = 0;
  double h = 1, v = 0, nz = 0, ph = 0, eI = 0, eP = 0, lastU = 0, flow = 0, fNom = 440; uint32_t seed = 12345;
  Tab tab{}, tabS{}, tabH{}, tabSH{}; double pc = 0, pcH = 0;
  std::array<Lp, 2> lp{}; double o[4] = {}, frac = 0, dc = 0, dcx = 0;
  Params p;

  static double wrap(double a) { return a - 2 * PI * std::floor(a / (2 * PI) + .5); }
  static int regOf(int k) { return k < 71 ? 0 : k < 85 ? 1 : 2; }
  static double reach(int k) { return k >= 74 ? std::min(1., .6 + .04 * (k - 74)) : k >= 67 && k <= 70 ? .3 + .05 * (k - 67) : 0; }
  static double bendX(int k, double T) {
    static constexpr double X[12] = {-300, -150, -50, 0, 50, 100, 150, 200, 250, 300, 360, 420}; if (k < 60) return 0; const double* y = BEND[std::min(96, k) - 60]; double a = 0, x = -300;
    for (int i = 0; i < 12 && y[i] >= 0; i++) { if (T <= y[i]) return x + (X[std::min(11, i + 1)] - x) * (T - a) / std::max(1., y[i] - a); a = y[i]; x = X[std::min(11, i + 1)]; }
    return x + T - a;
  }
  template <size_t N> static double lin(const double (&t)[N][2], double x) { for (size_t i = 1; i < N; i++) if (x <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return t[N - 1][1]; }
  // 位置 x [mm] での内径半径 [mm]
  static double boreR(double x, Bore bore, double baffle = 0) {
    if (baffle != 0 && x < 32) { const double s = std::sin(PI * x / 32); return boreR(x, bore) * (1 - .14 * baffle * (s * s)); }
    if (bore == Bore::rcp) return lin(RCP, x);
    static constexpr double MPC[5][2] = {{0, 4}, {12, 5.3}, {35, 7.05}, {50, 7.2}, {89, 7.45}};
    if (x < 89) return lin(MPC, x);
    if (x < 505.78) {
      if (bore == Bore::poly && x < 345) { const double s = x - 124; return s < 0 ? 7.5 : s < 25 ? 7.475 - .075 * s / 25 : s < 75 ? 7.4 : 7.3; }
      double px = 89, py = 7.5; auto seg = [&](double qx, double qy, double& out) { if (x <= qx) { out = py + (qy - py) * (x - px) / (qx - px); return true; } px = qx; py = qy; return false; };
      double y = 7.67; if (seg(140, 7.53, y)) return y;
      for (const auto& k : HOLES) if (k.id > 2 && seg(k.x, k.a, y)) return y;
      seg(505.78, 7.67, y); return y;
    }
    const double rr = 7.5 * std::cosh((x - 503) / 85), w = (x - 635) / (664 - 635); return x < 635 ? rr : rr + 5 * (w * w);
  }

  void build() {
    const double k = PI / 100; const bool isA = p.tube == Tube::A; auto at = [&](double x, double ba = 0) { return boreR(isA ? fromA(x) : x, p.bore, ba); }; len = totalOf(p.bore, p.tube); const int n1 = (int)std::floor(len / dx + .5);
    if (n1 != n) { n = n1; f.fill(0); b.fill(0); r.fill(0); }
    S.fill(0); for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < 8; j++) { const double a = at((i + (j + .5) / 8) * dx, p.baffle); s += a * a; } S[i] = s / 8 * k; }
    const double T = .5 / sr, ccm = c * 100;
    for (int z = 0; z < HN; z++) {
      Hole& h1 = H[z]; const auto& s = HOLES[z]; const double x = isA ? toA(s.x) : s.x, bb = s.b, t = s.t, a = at(x), D = bb / a, Sh = bb * bb * k, pos = x / dx - .5; const int id = (int)s.id, i = (int)std::floor(pos); const double w1 = pos - i, w0 = 1 - w1;
      S[i] += w0 * Sh * t / dx; S[i + 1] += w1 * Sh * t / dx;
      const bool finger = id == 18 || id == 16 || id == 14 || id == 11 || id == 8 || id == 6 || id == 5, pad = !finger && id != 24;
      const double D2 = D * D, D3 = D2 * D, ti = bb * (.82 - .193 * D - 1.09 * D * D + 1.27 * D3 - .71 * (D2 * D2)), tm = bb * D * (1 + .207 * D3) / 8, te = (t + ti + tm + (pad ? .25 * bb : 0)) / 10;
      h1.id = id; h1.x = x; h1.b = bb; h1.i = i; h1.w0 = w0; h1.w1 = w1; h1.Sh = Sh; h1.kc = T * ccm * Sh / te; h1.k1 = T * ccm * Sh / (.068 * bb); h1.R1 = 1.505 / Sh;
      h1.Rv = 3e-5 * 25 / (bb / 1000) * (te / 100) * 2.5 / Sh; h1.Kn = .0045 / (Sh * Sh);
    }
    for (auto& o1 : H) { o1.Rz = o1.w0 * o1.w0 / (2 * S[o1.i]) + o1.w1 * o1.w1 / (2 * S[o1.i + 1]); o1.Ra = o1.R1 / (1 + o1.R1 * o1.k1); }
    for (int i = 0; i < n - 1; i++) r[i] = (S[i] - S[i + 1]) / (S[i] + S[i + 1]);
    const double a = at(len) / 10; ek = T * ccm / (.6133 * a); eRa = 1.505 / (1 + 1.505 * ek);
    nl = 0; for (int i = 6; i < n - 12; i += 8) { auto al = [&](double w) { return std::exp(-3e-5 * std::sqrt(w) / (at(i * dx) / 1000) * 8 * dx / 1000); }; const double gh = al(4000); L[nl++] = {i, gh, al(150) - gh, 0, 0}; }
    lk = 1 - std::exp(-2 * PI * 900 / sr);
  }
  void setHoles(int m) { const uint32_t w = openHoles(m); for (auto& k : H) { k.t = w >> k.id & 1; k.m = 1; } }
  void setMic() {
    const double d = p.dist * 1000; if (p.mic == Mic::sum) { mbk = 1; return; }
    const double mx = p.mic == Mic::bell ? len + d * .94 : p.mic == Mic::ear ? -90 : 400, my = p.mic == Mic::bell ? d * .34 : p.mic == Mic::ear ? 110 : d;
    double l[25], m = 1e300; for (int i = 0; i < 25; i++) { l[i] = std::hypot(mx - (i < 24 ? H[i].x : len), my); m = std::min(m, l[i]); }
    const double ref = p.mic == Mic::ear ? 420 : p.mic == Mic::bell ? d * 1.0 + 60 : std::hypot(d, 150.);
    for (int i = 0; i < 25; i++) { const double t = (l[i] - m) / 1000 / c * sr, w = std::floor(t), a = ref / std::max(l[i], 25.); md[i] = (int)w; ma[2 * i] = a * (1 - t + w); ma[2 * i + 1] = a * (t - w); }
    const double co = (mx - len) / std::max(1., l[24]), si = std::sqrt(1 - co * co), fc = co > 0 ? 2900 / std::max(.15, si) : 2900 / (1 + .8 * -co);
    mbk = 1 - std::exp(-2 * PI * fc / sr); bone = p.mic == Mic::ear ? 1 : 0;
  }
  // リードの断面積 mm²。巻き付きながら閉じる形を解く
  static double reedArea(double tip, double ln, double kPa, double E, double F) {
    const int m = (int)std::floor(ln / RDX + .5); const double k0 = 2 * tip / (ln * ln); double g = 0, w = 0, s = 0;
    for (int i = m - 1; i >= 0; i--) {
      const double x = (i + .5) * RDX, t = .09 + .028 * x + .0009 * x * x, EI = E * 1e-6 * 13 * t * t * t / 12; double M = kPa * 1e-3 * 13 * x * x / 2;
      if (x > 6) { const double a = std::min(x, 14.) - 6; M += F * (a / 8) * (x - 6 - a / 2); }
      w += (k0 - M / EI) * RDX; g += w * RDX; if (g < 0) { g = 0; if (w < 0) w = 0; } s += g;
    }
    return 12 * g + s * RDX;
  }
  double reedTab(double stiff, double lip, Tab& t, Tab& s) const {
    const double E = REED_E * (4 + 5 * stiff) / 6.5 * std::pow(p.len / 18.5, 1.8) * std::pow(p.tip / 1.195, -.47), F = REED_F * (.6 + .8 * lip) * std::sqrt(p.tip / 1.195); int zero = -1;
    for (int i = 0; i < 81; i++) { t[i] = reedArea(p.tip, p.len, -4 + i * .25, E, F) / REED_REF; if (zero < 0 && t[i] < .03) zero = i; }
    if (zero > 0) { const double d = std::max(.012, std::min(.05, t[zero - 1] - t[zero])); for (int i = zero; i < 81; i++) t[i] = t[i - 1] - d; }
    for (int i = 0; i < 80; i++) s[i] = std::max(.75, std::min(1.35, std::pow(.25 / 6.5 / std::max(.004, t[i] - t[i + 1]), .25)));
    s[80] = s[79]; return zero > 0 ? -4 + zero * .25 : 16;
  }
  void reed() { pc = reedTab(p.stiff, p.lip + lo, tab, tabS); pcH = reedTab(FITs + FITk * (p.stiff - FITs), FITl + FITk * (p.lip - FITl) + .5 * lo, tabH, tabSH); }

  const double (&cal() const)[45][2] { return CAL[(int)p.bore + (p.tube == Tube::A ? 3 : 0)]; }
  double n0() const { return p.tube == Tube::A ? 72 : 71; } // 440 Hz になる記譜音
  double ct(int k) const { return std::isnan(learn[k]) ? -cal()[k - LO][0] : learn[k]; }
  double fm(double k, double ce) const { return 440 * std::pow(2., (k - n0()) / 12 - ce * p.corr / 1200); }
  static double cube(double y) { return y * y * y; }
  // 口から見た管の反射の位相。oa, ob = 前と後の開いた孔、y = 移り具合 0..1
  double phase(uint32_t oa, uint32_t ob, double y, double fq1) const {
    const double w = 2 * PI * fq1, cr = std::cos(2 * w / sr) * .9993, ci = -std::sin(2 * w / sr) * .9993; double Yr[NMAX + 2] = {}, Yi[NMAX + 2] = {};
    for (const auto& k : H) { const bool a = oa >> k.id & 1, bb = ob >> k.id & 1; const double m = a == bb ? (a ? 1 : 0) : bb ? cube(y) : cube(1 - y); if (m < 1e-7) continue;
      const double gr = 1 / k.R1, gi = -2 * k.k1 * sr / w, d = gr * gr + gi * gi, zr = gr / d + k.Rv, zi = -gi / d + w / (2 * k.kc * m * sr), e = zr * zr + zi * zi;
      Yr[k.i] += k.w0 * zr / e; Yi[k.i] -= k.w0 * zi / e; Yr[k.i + 1] += k.w1 * zr / e; Yi[k.i + 1] -= k.w1 * zi / e; }
    double yr = S[n - 1] / 1.505, yi = -S[n - 1] * 2 * ek * sr / w, gr = 0, gi = 0;
    for (int i = n - 1; i >= 0; i--) { yr += Yr[i]; yi += Yi[i]; const double s = S[i], a = s - yr, bb = -yi, cc1 = s + yr, d = yi, e = cc1 * cc1 + d * d, x = (a * cc1 + bb * d) / e, z = (bb * cc1 - a * d) / e;
      gr = x * cr - z * ci; gi = x * ci + z * cr; const double pp = 1 - gr, qq = -gi, u = 1 + gr, w1 = gi, k = u * u + w1 * w1; yr = s * (pp * u + qq * w1) / k; yi = s * (qq * u - pp * w1) / k; }
    return std::atan2(gi, gr);
  }

  void glide(int m, double d) {
    const int a = note; const bool up = m > a; const double now = gl.on ? np : a; Glide g; g.P[g.n++] = a;
    constexpr int PN = (int)(sizeof(PATH) / sizeof(PATH[0]));
    for (int z = 0; z < PN; z++) { const int k = up ? PATH[z] : PATH[PN - 1 - z]; if (up ? k > a && k < m : k < a && k > m) g.P[g.n++] = k; }
    g.P[g.n++] = m; const double s = std::max(0., std::min(.95, (now - a) / (m - a))); g.on = true; g.a = a; g.m = m; g.t = s * d; g.d = d; gl = g; scA = 0;
  }
  void glStep(double dt) {
    Glide& G = gl; G.t += dt; const double x = std::min(1., G.t / G.d); const int up = G.m > G.a ? 1 : -1; np = G.a + (G.m - G.a) * x; since = 0;
    while (G.i < G.n - 2 && (np - G.P[G.i + 1]) * up >= 0) G.i++;
    const int A = G.P[G.i], B = G.P[G.i + 1]; const double w = (np - A) / (B - A); const auto& t = cal();
    if (regOf(A) == regOf(B) && A < 85) {
      if (G.seg != G.i) { G.seg = G.i; G.oa = openHoles(A); G.ob = openHoles(B); G.f0 = phase(G.oa, G.ob, 0, fm(A, ct(A))); G.f1 = phase(G.oa, G.ob, 1, fm(B, ct(B))); G.f1 = G.f0 + wrap(G.f1 - G.f0); }
      const double ce = ct(A) + w * (ct(B) - ct(A)), ff = fm(np, ce), tg = G.f0 + w * (G.f1 - G.f0); double l0 = 0, h0 = 1;
      for (int k = 0; k < 13; k++) { const double y = (l0 + h0) / 2; if (wrap(phase(G.oa, G.ob, y, ff) - tg) * up < 0) l0 = y; else h0 = y; }
      const double y = (l0 + h0) / 2; for (auto& k : H) { const bool a = G.oa >> k.id & 1, bb = G.ob >> k.id & 1; k.m = a == bb ? 1 : bb ? cube(y) : cube(1 - y); k.g = k.t = a || bb ? 1 : 0; }
      note = w < .5 ? A : B; centsT = ce; glD = -1; gT = t[A - LO][1] + w * (t[B - LO][1] - t[A - LO][1]);
    } else {
      const bool hi = std::min(A, B) >= 84; const int k = hi ? std::max(A, B) : w < .5 ? A : B; glD = hi ? std::fabs(k - np) * 100 : -1;
      if (k != note || G.seg != G.i) { G.seg = G.i; if (k != note) { const double keep = np; change(k, true); np = keep; } else setHoles(k); }
    }
    if (x >= 1) { const int m = G.m; gl.on = false; glD = glD >= 0 ? 0 : -1; glH = .06; const double e = glD;
      if (note != m) { change(m, true); glD = e; } else { setHoles(m); for (auto& k : H) k.g = k.t; c0 = t[m - LO][0]; centsT = ct(m); eN = eT = since = 0; } }
  }
  void aimAt(int m, double k) { sel = sk = k; fg = std::tan(PI * 440 * std::pow(2., (m - n0()) / 12.) / sr); fq = 1 / SELq; fa = 1 / (1 + fg * (fg + fq)); }
  // 舌の当て方。tSoft (0..1) が大きいほど、舌先はゆっくり触れてゆっくり離れ、管に残る響きも口で消さずに残す
  // firm: 鳴り方の区分をまたぐ大きな跳躍と、最高音域の跳躍。響きを残すと前の鳴り方に捕まって裏返るので、しっかり当てて響きを消す
  void touch(int m, int was) {
    const int d = std::abs(m - was); firm = (regOf(m) != regOf(was) && d >= 10) || (std::max(m, was) >= 85 && d >= 3); const double w = 1 - p.tSoft; tS = .002 + .02 * p.tSoft; if (hold) tS = m > 85 ? .005 : .002; else if (firm) tS = .005; // 当てたまま待っていた舌は、素早く離す
    hold = false; ast = TONGUE; if (!firm) ast.ab = (was == m ? .3 : .8) * w * w; const double len = std::max({p.tCut, p.finger, firm ? .02 : 0.}); tHold = std::max(.002, len - .85 * tS) * sr; abs_ = tHold + 1.7 * tS * sr; if (tongue <= 0) tx = 0; rise = true;
  }
  // 舌の奥を上顎の奥に付けて息の通り道をふさぐ (k)。リードには触れない。口の中に残った空気が抜けきると音が止まり、離すと息が一気に戻る
  void back() {
    bS = .004 + .005 * p.tSoft; if (backHold) bHold = 0, bS = .004; else if (bk < 1) { bRise = true; bHold = p.kCut * sr * (1 + .25 * rnd()); } if (bk <= 0) Ps = P; backHold = false; bc++;
  }
  void change(int m, bool legato, int cut = 0) {
    const int was = note; np = m; note = m; setHoles(m); const auto& t = cal()[m - LO]; c0 = t[0]; centsT = ct(m); since = eN = eT = 0; gT = t[1];
    if (cut == 2) { // 指は、音が弱まっている間に変える。次の音は、離す前から口で用意しておく
      sel = 0; aid = abs_ = 0; byCut = false; const bool held = backHold; back(); syl = 2; sylN = 0; soft = p.kSoft * (1 + .28 * rnd());
      if (regOf(m) != regOf(was) || std::max(m, was) >= 85) { ast = Aid{.6, 0, 0, 0}; abs_ = bHold + .01 * sr; }
      if (m >= 71 && p.help) aimAt(m, held ? (m >= 79 ? .8 : ATK) : m >= 82 ? 1 : ATK);
    } else if (!legato || !gate) {
      if (backHold) { backHold = false; bHold = 0; } syl = 1; sylN = 0;
      sel = 0; aid = abs_ = 0;
      byCut = cut != 0; if (cut || p.tong > 0) { tc++; const bool held = cut && hold; if (cut) { touch(m, was); if (m >= 85 && (held || (firm && p.tube == Tube::A))) aimAt(m, 1); } else { tongue = tx = 1; rise = hold = false; tHold = p.tHold * th * sr; } if (m >= 71 && m < 85 && p.help) aimAt(m, held && m >= 82 ? 1 : ATK); if (!cut && was != m && p.help) { ast = TONGUE; abs_ = tHold; } }
    } else if (p.help) {
      const int d = m - was; const bool cross = regOf(m) != regOf(was), isA = p.tube == Tube::A, fall = isA && was >= 85 && m < 85 && d > -7; // fall: A管で裏返りやすい、最高音域からすぐ下への移り
      enum { none, dn, al, u, cr } a = fall ? al : isA && d <= -14 && m < 71 ? dn :
        (d <= -8 && was >= 71 && was < 85 && m < 71) || d <= -17 || (was >= 85 && m < 85 && d <= -7) ? dn : std::max(m, was) >= 85 && std::abs(d) >= 3 ? al : d >= 12 && m >= 84 ? u : cross ? cr : none;
      if (fall) aimAt(m, 1.3); else if (m >= 71 && was != m && (m >= 85 || (a != al && a != u))) aimAt(m, m == 86 ? 1.15 : m == 89 || m == 90 ? .8 : 1);
      if (a != none) { ast = a == dn ? DOWN : a == al ? ALT : a == u ? UP : CROSS; abs_ = ast.tab * sr; rk = std::max(rk, std::min(1., ast.ab)); aid = ast.tbr * sr; }
    }
    gate = true;
  }
  void tick(double dt) {
    while (playing && qi < q.size() && q[qi].t <= qt) { const Event& e = q[qi++]; if (e.ex != 0) ex = e.ex; if (!std::isnan(e.b)) biteT = e.b; if (!std::isnan(e.o)) { voT = e.o; vr = 12; } if (!std::isnan(e.k)) { tk = e.k; th = e.h; }
      if (e.note > 0) noteOn(e.note, .7, e.legato, e.legato ? e.glide : 0, e.cut); else if (e.note == 0) noteOff(); else if (e.note <= -2) stop(-1 - e.note); }
    qt += dt; if (qi >= q.size()) free();
  }
  void hear(double y) {
    since++; eT++;
    if (eOld < 0 && y >= 0) { const double t = eT - y / (y - eOld); if (eN++ == 0) eF = t; else if (t - eF > .05 * sr) {
      const double ff = (eN - 1) * sr / (t - eF), ce = 1200 * std::log2(fNom / ff), d = ce - centsT;
      if (since > .07 * sr && std::fabs(d) < 70) { centsT = std::max(-c0 - 45, std::min(-c0 + 45, centsT + .4 * d)); learn[note] = centsT; }
      eT = 0; eN = 0; } }
    eOld = y;
  }
  double rnd() { seed = seed * 1664525u + 1013904223u; return seed / 2147483648. - 1; }
  void initOut() {
    const double fc = std::min(18000., fs * .42), w = 2 * PI * fc / sr; int z = 0;
    for (double Q : {.5412, 1.3066}) { const double al = std::sin(w) / (2 * Q), co = std::cos(w), a0 = 1 + al; lp[z++] = {(1 - co) / 2 / a0, -2 * co / a0, (1 - al) / a0, 0, 0}; }
    for (double& x : o) x = 0; frac = dc = dcx = 0;
  }
  double focus(double x) {
    if (sel <= 0) return 0;
    const double w = x - f2, bb = fa * (f1 + fg * w), l = f2 + fg * bb; f1 = 2 * bb - f1; f2 = 2 * l - f2;
    const double a = SELamt * std::min(1., sel * 2); if (tongue < 1) sel = std::max(0., sel - 1 / (SELdur * sr)); return a * (x - bb * fq);
  }
  double step(double Pm, double W) {
    double rad = 0, all = 0; int z = -1; const bool mic = p.mic != Mic::sum; const int mk0 = mk;
    for (auto& k : H) {
      z++; const double g = k.g > .3 ? 1 : k.g / .3; if (g < .002) { if (k.u != 0) k.u = k.vL = k.iL = k.pp = 0; continue; }
      const int i = k.i; const double phi = k.w0 * (f[i] + b[i]) + k.w1 * (f[i + 1] + b[i + 1]), R = k.Rv + k.Kn * std::fabs(k.u) + (g < .999 ? .25 / k.Sh * (1 / g - 1) : 0), Ea = k.Ra * (k.iL + k.k1 * k.pp), kc = k.kc * k.m;
      const double u = (k.u + kc * (k.vL + phi + Ea)) / (1 + kc * (k.Ra + R + k.Rz)), pp = k.Ra * u - Ea; k.iL += k.k1 * (pp + k.pp); k.pp = pp; k.vL = phi - k.Rz * u - pp - R * u;
      const double du = u - k.u; k.u = u; all += du;
      if (mic) { const int j = mk0 + md[z]; mR[j & 1023] += du * ma[2 * z]; mR[(j + 1) & 1023] += du * ma[2 * z + 1]; }
      const double d0 = k.w0 * u / (2 * S[i]), d1 = k.w1 * u / (2 * S[i + 1]); f[i] -= d0; b[i] -= d0; f[i + 1] -= d1; b[i + 1] -= d1;
    }
    for (int y = 0; y < nl; y++) { Loss& l = L[y]; const int i = l.i; l.a += lk * (f[i] - l.a); l.b += lk * (b[i] - l.b); f[i] = l.gh * f[i] + l.gd * l.a; b[i] = l.gh * b[i] + l.gd * l.b; }
    const double e = f[n - 1], Ea = eRa * (eI + ek * eP), be = (e * (eRa - 1) - Ea) / (eRa + 1), pe = e + be, ue = (e - be) * S[n - 1]; eI += ek * (pe + eP); eP = pe;
    const double dB = ue - lastU; lastU = ue; all += dB;
    if (mic) { mb += mbk * (dB - mb); const int j = mk0 + md[24]; mR[j & 1023] += mb * ma[48]; mR[(j + 1) & 1023] += mb * ma[49]; rad = mR[mk0]; mR[mk0] = 0; mk = (mk0 + 1) & 1023;
      eS += 4e-4 * (all * all - eS); eM += 4e-4 * (rad * rad - eM); if ((mk0 & 31) == 0) mg += .05 * (std::min(3., std::pow((eS + 1e-7) / (eM + 1e-7), .35)) - mg); rad *= mg;
    } else rad = all;
    const double b0 = b[0], w = W / S[0], qq = Pm - 2 * b0, aq = qq < 0 ? -qq : qq, s = (-w + std::sqrt(w * w + 4 * aq)) / 2, u = qq < 0 ? -w * s : w * s, fin = (abs_ > 0 ? (1 - ast.ab * (byCut && !firm ? tongue : 1)) * b0 : b0) + u - focus(b0);
    pr = 2 * b0 + u; flow = u * S[0]; fl += 1e-4 * (flow - fl);
    double bo = b[n - 1]; b[n - 1] = be;
    for (int i = n - 2; i >= 0; i--) { const double fi = f[i], d = r[i] * (fi - bo), t = b[i]; b[i] = bo + d; f[i + 1] = fi + d; bo = t; }
    f[0] = fin; return rad;
  }
  void bite(double dt) {
    const int k = note; bw += (biteT - bw) * (1 - std::exp(-dt / .03)); if (std::fabs(bw) < .003 && biteT == 0) bw = 0; const double vd = voT - vl, vs = vr * dt; vl = std::fabs(vd) <= vs ? voT : vl + (vd > 0 ? vs : -vs);
    vo += (vl - vo) * (1 - std::exp(-dt / .02)); if (std::fabs(vo) < .003 && vl == 0) vo = 0;
    double sc = 0; if (scA > 0) { if (tongue < 1) scT += dt; const double x = std::min(1., scT / p.scoopT); sc = scA * (1 - x * x * (3 - 2 * x)); if (x >= 1) scA = 0; }
    const bool hold = glD >= 0; const double w = bw, e = p.bendD * std::max(0., -vo) + sc, T = e * reach(k) + (hold ? glD : 0), up = std::max(0., vo), a = hold ? 1 : std::min(1., T / 15); if (hold && !gl.on && (glH -= dt) <= 0) glD = -1;
    eq = std::min(1., e / 200); xo = a != 0 ? std::min(k < 74 ? 105. : 1e4, bendX(k, T)) : up != 0 ? -300 : 0; xg = (k < 74 ? 10 : VTg) * a + 2 * up; xq = VTq * a + 6 * up;
    const double l = (w > 0 ? .2 : .3) * w - .2 * eq + .1 * up + .15 * p.vibDepth * std::sin(2 * PI * ph); if (std::fabs(l - lo) > .015 || (l == 0 && lo != 0)) { lo = l; reed(); }
  }

public:
  explicit Clarinet(double rate) : fs(rate) { learn.fill(NaN); build(); reed(); setMic(); setHoles(55); for (auto& k : H) k.g = k.t; initOut(); }
  const Params& params() const { return p; }
  void set(const Params& w) {
    const bool geo = w.bore != p.bore || w.tube != p.tube || w.baffle != p.baffle, rd = w.tip != p.tip || w.len != p.len || w.stiff != p.stiff || w.lip != p.lip, mc = w.mic != p.mic || w.dist != p.dist || w.bore != p.bore || w.tube != p.tube, any = geo || rd || w.lig != p.lig || w.tight != p.tight;
    if (w.mic != p.mic) mR.fill(0); p = w; if (geo) build(); if (rd) reed(); if (mc) setMic(); if (any) learn.fill(NaN);
  }
  // m: 記譜音。slide: スラーなら滑らせる秒数 (1 = 設定の長さ)、舌で始める音なら 2 でしゃくりあげ
  // cut: 鳴っている音を舌で区切って移る (タンギング)。息は止めず、舌先がリードに触れている間に指を変える。2 = 舌の奥で区切る (k)、3 = t と k を交互に (ダブルタンギング)
  void noteOn(int m, double vel, bool legato, double slide = 0, int cut = 0) {
    if (m < LO || m > HI) return; velGain = 1 + p.vel * (vel - .7) * .8;
    if (legato && gate && slide != 0 && !hold && !backHold && m != note) { glide(m, slide == 1 ? p.glT : slide); return; }
    const bool air = gate || P > 1 || (bk > 0 && Ps > 1); if (cut == 3) cut = air && syl == 1 && sylN < .4 * sr ? 2 : 1; // 間があいたら t から
    if (hold) cut = 1, legato = false; else if (backHold && cut != 1) cut = 2; if (cut == 2) legato = false; // 待っていた舌を離して始める
    gl.on = false; glD = -1; if (!legato || !gate) { scA = slide == 2 ? std::max(p.scoop, 150.) : p.scoop; scT = 0; } change(m, legato, air ? cut : 0); // 息がもう抜けていれば、ふつうの吹き始め
  }
  void noteOff() { gate = false; } // 舌を当てて待っているときは、息が抜けるまで当てたまま
  // スタッカート: 舌先をリードに当てて音を止め、次の音まで当てたままにする。息は止めないので、次に舌を離した瞬間に鳴り出す。1 秒たっても次の音が来なければ、そのまま息を抜く
  // kind: 1 = 舌先、2 = 舌の奥、3 = ダブルタンギングの順番どおり
  void stop(int kind = 1) { if (!gate || hold || backHold) return; if (kind == 3) kind = syl == 1 && sylN < .4 * sr ? 2 : 1;
    if (kind == 2) { bc++; bS = .004 + .005 * p.tSoft; bRise = true; if (bk <= 0) Ps = P; bHold = sr; backHold = true; aid = abs_ = 0; since = -1e9; return; }
    byCut = rise = hold = true; firm = false; tS = .008; if (tongue <= 0) tx = 0; tHold = sr; ast = Aid{.3, 0, 0, 0}; aid = 0; abs_ = .03 * sr; since = -1e9; }
  void play(std::vector<Event>& list) { free(); q.swap(list); qi = 0; qt = 0; playing = true; } // 前の曲の配列は list に入れて返す (音のスレッドで捨てないため)
  void free() { if (playing) { biteT = voT = 0; vr = 1e9; tk = th = 1; } playing = false; }
  void setEx(double x) { ex = x; }
  void setBreath(double kPa) { cc = kPa; }                               // CC の息。NaN なら設定の値と鍵盤の強さを使う
  void setMouth(double x, double rate = 1e9) { voT = x; vr = rate; }    // 口の中の形 (-1 = 下げる)
  void setBite(double x) { biteT = x; }
  int noteNow() const { return note; }
  bool sounding() const { return gate; }
  bool performing() const { return playing; }
  // リードの隙間 (表示用)。先端から位置 i * 0.5 mm での値 mm。戻り値は個数
  static int reedGap(double tip, double ln, double kPa, double stiff, double F, double* g) {
    const int m = (int)std::floor(ln / RDX + .5); const double k0 = 2 * tip / (ln * ln), E = REED_E * (4 + 5 * stiff) / 6.5 * std::pow(ln / 18.5, 1.8) * std::pow(tip / 1.195, -.47); double w = 0; g[m] = 0;
    for (int i = m - 1; i >= 0; i--) { const double x = (i + .5) * RDX, t = .09 + .028 * x + .0009 * x * x, EI = E * 1e-6 * 13 * t * t * t / 12; double M = kPa * 1e-3 * 13 * x * x / 2; if (x > 6) { const double a = std::min(x, 14.) - 6; M += F * (a / 8) * (x - 6 - a / 2); } w += (k0 - M / EI) * RDX; g[i] = g[i + 1] + w * RDX; if (g[i] < 0) { g[i] = 0; if (w < 0) w = 0; } }
    return m + 1;
  }
  static double lipForce(double lip, double tip) { return REED_F * (.6 + .8 * lip) * std::sqrt(tip / 1.195); }
  static double boreAt(double x, Bore bore, Tube tube, double baffle = 0) { return boreR(tube == Tube::A ? fromA(x) : x, bore, baffle); }

  void process(float* out, int N) {
    const double dt = N / fs; if (playing) tick(dt); if (gl.on) glStep(dt); bite(dt);
    const double kA = 1 - std::exp(-1 / (p.attack * sr)), kR = 1 - std::exp(-1 / (p.release * sr)), kS = 1 - std::exp(-1 / (.01 * sr)), kF = 1 / (p.finger * sr), tkk = 1 / (p.tOff * sr), sOn = 1 / (.7 * tS * sr), sOff = 1 / (tS * sr), kT = 1 - std::exp(-1 / (.003 * sr));
    const double fw1 = p.help ? .4 + .6 * clamp01((note - FITn0) / (FITn1 - FITn0)) : 0, st = p.stiff + fw1 * (1 - FITk) * (FITs - p.stiff), lp1 = p.lip + fw1 * (1 - FITk) * (FITl - p.lip) + lo;
    const bool nocc = std::isnan(cc); const double kg = syl == 2 ? 1 - soft * std::exp(-sylN / (.15 * sr)) : 1, Bs = (nocc ? p.breath * velGain * ex : cc) * kg, k0 = nocc ? 1 : clamp01((cc - 1.5) / .7), Be = Bs + k0 * fw1 * (1 - FITkP) * (FITP - Bs), dyn = std::pow(Bs / std::max(.01, Be), .8) * std::pow((nocc ? ex : cc / 3.8) * kg, 1.5); // kg: k は t ほど強く出られず、100 ms ほどかけて戻る
    const double lg0 = p.lig == Lig::metal ? -.04 : .07, lg1 = p.lig == Lig::metal ? 1.01 : .985;
    const double wr = 2 * PI * std::pow(18.5 / p.len, .6) * lg1 * (.95 + .083 * p.tight) * (2200 + 700 * st + 300 * lp1 + FR2 * std::max(0, note - 90) / 6 + (note == 90 ? 150 : 0)) / sr, hi = clamp01((note - 81) / 3.), gr = (.8 + .4 * lp1 + lg0 + .12 * (.6 - p.tight)) * (1 - .3 * hi - GR2 * (note == 90 ? 1 : clamp01((note - 90) / 4.))), sup = 1 + (note < 71 ? 0 : .06) + .12 * hi;
    const double top = clamp01((note - 90) / 2.), ft = 440 * std::pow(2., ((gl.on && glD < 0 ? np : note) - n0()) / 12. - (centsT * p.corr + xo) / 1200), tg = std::tan(PI * ft / sr), tq = 1 / (VQ + (VQ2 - VQ) * top + xq), ta = 1 / (1 + tg * (tg + tq));
    const double tGT = xg + p.voice * (note == 84 ? 1.6 : note == 88 ? 1.25 : 1) * (note < 71 ? 0 : std::min(1., .15 + (note - 71) / 13.)) * (VOICE + (VOICE2 - VOICE) * top), tnk = 1 - std::exp(-2 * PI * p.tone / sr);
    const bool ear = p.ear && gate && !gl.on && scA == 0 && eq == 0 && bw == 0 && vo == 0; if (!ear) since = eN = eT = 0;
    const double eg = std::tan(PI * ft / sr), ea = 1 / (1 + eg * (eg + 1. / 3)); fNom = 440 * std::pow(2., (note - n0()) / 12.);
    const double cap = p.tCap * (pc + (pcH - pc) * fw1), base = 1200 * std::log2(p.a4 / 440);
    double rateC = NaN, rate = 1; // cents が動かない間は、累乗の計算を使い回す
    for (int i = 0; i < N; i++) {
      if (cents != rateC) { rateC = cents; rate = sr / fs * std::pow(2., (cents * p.corr + base) / 1200); }
      frac += rate;
      while (frac >= 1) {
        frac -= 1; ph += p.vibRate / sr; if (ph > 1) ph -= 1;
        const double vib = p.vibDepth != 0 ? p.vibDepth * std::sin(2 * PI * ph) : 0, tgt = gate ? Be * sup * (1 + .1 * vib) : 0; const bool ad = aid > 0; if (ad) aid--; if (abs_ > 0) abs_--; sylN++;
        if (bk > 0 || bRise) { // 舌の奥がふさいでいる間。肺の側の圧力は保たれ (離したときにリードが閉じたままにならない強さまで)、口の中の圧力は、狭いすき間から入る息とリードへ出ていく息の差で決まる
          Ps += gate ? (std::min(tgt, cap) - Ps) * kT : -Ps * kR; const double G = (1 - bk) * (1 - bk) * BK_S * std::sqrt(2000 / (1.16 * std::max(.02, std::fabs(Ps - P)))), K = 1.16 * c * c / (1000 * BK_V * sr);
          P = std::max(0., (P + K * (G * Ps - std::max(0., flow) * .1 / (1.16 * c))) / (1 + K * G));
          if (bRise) { bk = std::min(1., bk + 1 / (bS * sr)); if (bk >= 1) bRise = false; } else if (backHold && !gate && Ps < .2) backHold = false, bHold = 0; else if (bHold > 0) { if (--bHold <= 0 && backHold) { gate = false; bHold = 1e12; } } else if ((bk -= 1 / (bS * sr)) < 0) bk = 0; Pmin = std::min(Pmin, P);
        } else if (tongue == 1 && gate) { P += (std::min(tgt * (byCut ? 1 : p.tong) * tk, cap) - P) * kT; fw = fw1; cents = centsT; } else P += ((ad ? tgt * (1 + ast.br) : tgt) - P) * (gate ? kA : kR);
        if (rise) { tx = std::min(1., tx + sOn); tongue = tx * tx * (3 - 2 * tx); if (tx >= 1) rise = false; } // 舌先が触れ始めてから、止めきるまで
        else if (hold && !gate && P < .2) { hold = false; tHold = 0; } else if (tHold > 0) { if (--tHold <= 0 && hold) { gate = false; tHold = 1e12; } } else if (tongue > 0) { if (byCut) { tx = std::max(0., tx - sOff); tongue = tx * tx * (3 - 2 * tx); } else tongue = std::max(0., tongue - tkk); }
        cents += (centsT - cents) * kS;
        for (auto& k : H) if (k.g != k.t) k.g = k.t > k.g ? std::min(1., k.g + kF) : std::max(0., k.g - kF);
        nz += .35 * (rnd() - nz); const double Pm = P * (1 + p.noise * .12 * nz), h0 = h, op = .5 * (h0 + std::sqrt(h0 * h0 + EPS)) * (1 - tongue);
        tG = tongue == 1 ? tGT : tG + (tGT - tG) * kS; const double v3 = flow - t2, bp = ta * (t1 + tg * v3), lpv = t2 + tg * bp; t1 = 2 * bp - t1; t2 = 2 * lpv - t2;
        const double Pi = Pm - (tG + SELvb * sel) * tq * bp, rad = step(Pi, 1.3 * op);
        const double dp = std::max(0., std::min(79.99, (Pi - pr + 4) * 4)); const int di = (int)dp; const double df = dp - di, q0 = 1 - fw, q1 = fw, wk = wr * (q0 * (tabS[di] + df * (tabS[di + 1] - tabS[di])) + q1 * (tabSH[di] + df * (tabSH[di + 1] - tabSH[di])));
        fw += (fw1 - fw) * kS;
        v += wk * (wk * ((1 - tongue) * (q0 * (tab[di] + df * (tab[di + 1] - tab[di])) + q1 * (tabH[di] + df * (tabH[di + 1] - tabH[di]))) - h0) - (gr * (1 + SELgr * sel) + p.tDamp * tongue) * v);
        if (ear) { const double w = pr - e2, y1 = ea * (e1 + eg * w), y2 = e2 + eg * y1; e1 = 2 * y1 - e1; e2 = 2 * y2 - e2; hear(y1); }
        h = h0 + v; if (h < -.04) { h = -.04; if (v < 0) v = 0; }
        mB += .05 * (pr - mB); tn += tnk * (rad + bone * .012 * mB - tn); tn2 += tnk * (tn - tn2); double y = tn2;
        for (auto& l : lp) { const double w = l.b0 * y + l.z1; l.z1 = 2 * l.b0 * y - l.a1 * w + l.z2; l.z2 = l.b0 * y - l.a2 * w; y = w; }
        o[0] = o[1]; o[1] = o[2]; o[2] = o[3]; o[3] = y;
      }
      const double t = frac / rate < 1 ? frac : 0, a = o[0], bb = o[1], cc1 = o[2], d = o[3], s = bb + .5 * t * (cc1 - a + t * (2 * a - 5 * bb + 4 * cc1 - d + t * (3 * (bb - cc1) + d - a))), y = s - dcx + .9985 * dc; dcx = s; dc = y;
      lev += (gT * dyn - lev) * .002; out[i] = (float)(y * 1.2 * lev);
    }
    if (!(std::fabs(pr) < 1e3)) reset();
  }
  void reset() {
    mR.fill(0); mb = mB = e1 = e2 = eOld = f1 = f2 = sel = tn = tn2 = nz = 0; mg = lev = 1; eS = eM = 1e-4; if (!std::isfinite(centsT)) centsT = 0; cents = centsT; f.fill(0); b.fill(0);
    for (auto& k : H) k.u = k.vL = k.iL = k.pp = 0; for (auto& l : L) l.a = l.b = 0; for (auto& l : lp) l.z1 = l.z2 = 0; for (double& x : o) x = 0; h = 1; t1 = t2 = flow = fl = v = pr = P = Ps = bk = dc = dcx = eI = eP = lastU = 0;
  }
  // ---- 表示用 ----
  Mouth mouth() {
    Mouth m{P, REED_F * (.6 + .8 * (p.lip + lo)) * std::sqrt(p.tip / 1.195), clamp01((note - 81) / 3.), clamp01((note - 88) / 4.), rk, sk, tG, 440 * std::pow(2., (note - n0()) / 12.), gate ? tongue : 0, xg, eq, bw, gl.on ? np : note, std::max(0., fl) * .1 / (1.16 * c) * 6e4, pc + (pcH - pc) * fw, gl.on ? 1 : 0, tc, gate ? bk : 0, bc, std::min(P, Pmin)};
    rk = abs_ > 0 && !(ast.ab <= TONGUE.ab && ast.br == 0) ? ast.ab : 0; sk = sel; Pmin = 99; return m;
  }
  void profile(float* a, int m) const { for (int i = 0; i < m; i++) { const int j = (int)std::floor((double)i / (m - 1) * (n - 1) + .5); a[i] = (float)(f[j] + b[j]); } }
  double hole(int i) const { return H[i].m < 1 ? H[i].g * std::cbrt(H[i].m) : H[i].g; }
  double pressure() const { return P; }
  double drop() const { return P - pr; }
  int cutting() const { return byCut ? hold ? 2 : 1 : 0; } // 1 = 区切る、2 = 当てたまま待つ
  bool waiting() const { return hold || backHold; }
  double lung() const { return bk > 0 ? Ps : P; }
  double opening() const { return h * (1 - tongue); }
};
} // namespace vcl
