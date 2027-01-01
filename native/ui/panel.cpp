#include "panel.h"
#include <algorithm>
#include <cstring>
#include <sstream>
namespace vcl {
namespace {
const Color BG(0x6d1029), DEEP(0x4d0719), INK(0xfff3ee), SOFT(0xf0c4c0), WAVE(0x8ff0df), LINE(0xa8475c);
const char* const NN[12] = {"C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"};
std::string name(int m) { return NN[m % 12] + std::to_string(m / 12 - 1); } // 実音の MIDI 番号
double mix(double v, double a, double b) { return a + (b - a) * v; }
std::string fmt(const char* f, double v) { char b[256]; std::snprintf(b, sizeof b, f, v); return b; }
bool black(int m) { const int k = m % 12; return k == 1 || k == 3 || k == 6 || k == 8 || k == 10; }
constexpr int NHOLE = 24; bool fingerHole(int id) { return id == 18 || id == 16 || id == 14 || id == 11 || id == 8 || id == 6 || id == 5; }
struct Preset { const char* name; std::vector<std::pair<int, double>> v; };
const std::vector<Preset> PRE = {{"標準", {{p_breath, 4}, {p_stiff, .59}, {p_lip, .5}, {p_noise, .1}, {p_vibDepth, .03}, {p_vibRate, 4.6}, {p_attack, .018}, {p_tong, 1}}}, {"弱く柔らかく", {{p_breath, 3}, {p_stiff, .4}, {p_lip, .5}, {p_noise, .35}, {p_vibDepth, 0}, {p_attack, .04}, {p_tong, .8}}},
  {"強く明るく", {{p_breath, 5}, {p_stiff, .6}, {p_lip, .5}, {p_noise, .2}, {p_vibDepth, 0}, {p_attack, .01}, {p_tong, 1}}}, {"ジャズ風", {{p_breath, 3.6}, {p_stiff, .35}, {p_lip, .4}, {p_noise, .7}, {p_vibDepth, .55}, {p_vibRate, 5.2}, {p_attack, .02}, {p_tong, 1}}}};
struct Piece { const char* name; double tip, len; }; const Piece MP[] = {{"B45 に近い形", 1.195, 18.5}, {"5RV に近い形", 1.065, 16.5}, {"5RV ライヤーに近い形", 1.09, 17.5}, {"M30 に近い形", 1.15, 20.5}};
std::vector<std::string> options(int i) { std::vector<std::string> o; for (int k = 0; k <= (int)PARAMS[i].hi; k++) o.push_back(paramShow(i, k)); return o; }
// PC キー: 走査番号 (キーの場所) → 半音。下の段は Z から、上の段は Q から
int semitone(int sc, bool& upper) { static const int A[] = {0x2C, 0x1F, 0x2D, 0x20, 0x2E, 0x2F, 0x22, 0x30, 0x23, 0x31, 0x24, 0x32}, B[] = {0x10, 0x03, 0x11, 0x04, 0x12, 0x13, 0x06, 0x14, 0x07, 0x15, 0x08, 0x16, 0x17, 0x0A, 0x18, 0x0B, 0x19}; for (int i = 0; i < 17; i++) if (B[i] == sc) { upper = true; return i; } for (int i = 0; i < 12; i++) if (A[i] == sc) { upper = false; return i; } return -1; }
constexpr double PIC_Y = 48, PIC_H = 205;
} // namespace

// ---- 楽器の絵 ----
Shots::Shots(Platform& p) : os(p) {
  std::string t; if (!os.asset("shots.txt", t)) return; std::istringstream in(t); std::string l; View* w = nullptr;
  while (std::getline(in, l)) { if (!l.empty() && l.back() == '\r') l.pop_back(); const size_t q = l.find(' '); const std::string op = l.substr(0, q), r = q == std::string::npos ? "" : l.substr(q + 1); std::istringstream a(r);
    if (op == "view") { std::string n; a >> n; w = &views[n]; a >> w->W >> w->H >> w->cw >> w->ch >> w->S >> w->gw; } else if (!w) continue; else if (op == "map") w->map = r; else if (op == "names") { std::string n; while (a >> n) w->names.push_back(n); } else if (op == "axis") { double x; while (a >> x) w->axis.push_back(x); } else if (op == "at") { int x; while (a >> x) w->at.push_back(x); }
    else if (op == "pose") { const size_t b = r.find('|'), c = r.find('|', b + 1); if (c == std::string::npos) continue; Pose& o = w->pose[r.substr(0, b)]; std::istringstream e(r.substr(b + 1, c - b - 1)), f(r.substr(c + 1)); int x; while (e >> x) o.t.push_back(x); float y; while (f >> y) o.g.push_back(y); } }
  view("all");
}
void Shots::view(const std::string& v) {
  if (v == cur && ok) return; const auto i = views.find(v); cur = v; ok = false; if (i == views.end()) return; std::string a, b; if (!os.asset((v + "_base.jpg").c_str(), a) || !os.asset((v + "_atlas.jpg").c_str(), b) || !os.decode(a, base) || !os.decode(b, atlas)) return;
  if (base.w != (int)i->second.W || base.h != (int)i->second.H || atlas.w != 1920) return; buf = base; tiles.clear(); shown = "-"; ver++; ok = true;
}
void Shots::tile(const Pixels& f, int sx, int sy, int dx, int dy) { if (sx + 32 > f.w || sy + 32 > f.h || dx + 32 > buf.w || dy + 32 > buf.h) return; for (int y = 0; y < 32; y++) std::memcpy(&buf.d[size_t(dy + y) * buf.w + dx], &f.d[size_t(sy + y) * f.w + sx], 128); }
std::string Shots::pick(const Rect& r, double x, double y) const {
  if (!ok) return ""; const View& d = views.at(cur); double k, sx, sy; place(d, r, k, sx, sy); const double z = d.cw / d.W;
  for (int i = 0; i <= 8; i++) { const double a = i * PI / 4, t = i ? 4 : 0; const int X = (int)std::floor((sx + (x - r.x + t * std::cos(a)) / k) * z / d.S), Y = (int)std::floor(((sy + (y - r.y + t * std::sin(a)) / k - d.H / 2) * z + d.ch / 2) / d.S); if (X < 0 || X >= d.gw || Y < 0) continue; const size_t q = size_t(Y) * d.gw + X; if (q < d.map.size() && d.map[q] != '.') { const size_t n = size_t(d.map[q] - 'A'); if (n < d.names.size()) return d.names[n]; } }
  return "";
}
void Shots::draw(Canvas& g, const Rect& r, const std::string& want, const float* G, const float* w) {
  if (!ok) { g.text("画像を読めませんでした", r.x + r.w / 2, r.y + r.h / 2, 14, SOFT, Center); return; }
  const View& d = views.at(cur); std::string key = d.pose.count(want) ? want : "-";
  if (key[0] != '-' && G) { auto far = [&](const Pose& p) { double e = 0; for (size_t i = 0; i < NHOLE && i < p.g.size(); i++) e += std::fabs(G[i] - p.g[i]); return e; }; double m = far(d.pose.at(key)) - .5; if (m > 0) for (const auto& [n, p] : d.pose) if (n[0] != '-') if (const double f = far(p); f < m) { m = f; key = n; } } // 指をずらす途中は、孔の開き方がいちばん近い運指
  if (key != shown) { const int nx = int(d.W / 32); auto put = [&](int t, bool on) { if (t < 0 || t >= (int)d.at.size()) return; const int x = d.at[t] % nx * 32, y = d.at[t] / nx * 32; on ? tile(atlas, t % 48 * 40 + 4, t / 48 * 40 + 4, x, y) : tile(base, x, y, x, y); }; for (int t : tiles) put(t, false); tiles = d.pose.at(key).t; for (int t : tiles) put(t, true); shown = key; ver++; }
  double z, sx, sy; place(d, r, z, sx, sy); g.image(buf, ver, sx, sy, r.w / z, r.h / z, r);
  if (w) { double m = 0; for (int i = 0; i < 160; i++) m = std::max(m, (double)std::fabs(w[i])); amp = std::max({1.5, amp * .98, m}); const int n = (int)d.axis.size() / 3 - 1; g.save(); g.clip(r); g.round = true; g.begin();
    for (int i = 0; i < 160; i++) { const double p = i / 159. * n; const int a = std::min(n - 1, (int)p); const double q = p - a; auto l = [&](int j) { return d.axis[a * 3 + j] + q * (d.axis[a * 3 + 3 + j] - d.axis[a * 3 + j]); }; g.line(r.x + (l(0) - sx) * z, r.y + (l(1) - w[i] / amp * 34 * l(2) - sy) * z); } g.stroke(Color(0x86ffe6, .9), 2.2 * d.axis[(n >> 1) * 3 + 2] * z); g.round = false; g.restore(); }
}

// ---- 全体 ----
Panel::Panel(Link& l, Platform& p) : link(l), os(p), shots(p), ring(8192), re(8192), im(8192), smooth(4096), win(8192) { for (int i = 0; i < 8192; i++) win[i] = float(.42 - .5 * std::cos(2 * PI * i / 8192) + .08 * std::cos(4 * PI * i / 8192)); loadSongs(); awake = os.now() + 1000; }
void Panel::loadSongs() {
  std::string t; if (os.asset("songs.txt", t)) { const char* c = t.c_str(); while (*c) { const char* e = std::strchr(c, '\n'); if (!e) e = c + std::strlen(c); if (!std::strncmp(c, "song ", 5)) songs.push_back({std::string(c + 5, e), {}}); else if (!songs.empty() && e > c) { const char* q = c; auto rd = [&](double none) { if (q >= e || *q == ',') { if (q < e) q++; return none; } char* z; const double x = std::strtod(q, &z); q = z < e && *z == ',' ? z + 1 : z; return x; };
        Event v; v.t = rd(0); v.note = (int)rd(0); const int lg = (int)rd(0); v.legato = lg == 1; v.cut = lg == 2 ? 1 : lg == 3 ? 2 : 0; v.ex = rd(0); v.glide = rd(0); v.b = rd(NaN); v.o = rd(NaN); v.k = rd(NaN); v.h = rd(NaN); if (!std::isnan(v.k) && std::isnan(v.h)) v.h = 1; songs.back().second.push_back(v); } c = *e ? e + 1 : e; } }
  std::vector<Event> q; const int N[] = {52, 55, 60, 64, 67, 72, 76, 79, 84, 88, 91, 96, 91, 88, 84, 79, 76, 72, 67, 64, 60, 55, 52}; double at = .05; for (int i = 0; i < 23; i++) { q.push_back({at, N[i], i > 0, .8 + .28 * std::sin(PI * i / 22)}); at += i == 22 ? 1.1 : N[i] == 96 ? .9 : .26; } q.push_back({at, 0}); songs.push_back({"試し吹き（最低音から最高音まで）", q});
}
bool Panel::tick() {
  const double now = os.now(); if (pl().version() != ver) { ver = pl().version(); wake(); }
  Snap a; if (pl().snapshot(a) && a.seq != s.seq) { const bool moved = a.on != s.on || a.note != s.note || a.song != s.song; s = a; live = true; float f[4096]; const int n = pl().audio(from, f, 4096); for (int i = 0; i < n; i++) { ring[ringAt] = f[i]; ringAt = (ringAt + 1) & 8191; }
    if (a.on || a.P > .01 || moved || std::fabs(a.m.eq) > .01 || std::fabs(a.m.bite) > .01) awake = std::max(awake, now + 7000); if (a.on) { cur = a.note; freeHand = false; pressed.clear(); } if (now < awake) dirty = true; }
  if (bend != 0 && held.empty()) slideTo(0, .1); const bool r = dirty; dirty = false; return r;
}
const Panel::Hit* Panel::at(double x, double y) const { for (auto i = hits.rbegin(); i != hits.rend(); ++i) if (i->r.has(x, y)) return &*i; return nullptr; }
void Panel::draw(Backend& b, double w, double h) {
  if (tr() != trL) { trL = tr(); allOff(); }
  k = std::min(w / W0, h / H0); ox = (w - W0 * k) / 2; oy = (h - H0 * k) / 2; hits.clear(); Canvas g(b); g.box(0, 0, w, h, BG); g.translate(ox, oy); g.scale(k, k);
  const double L = 24; g.text("VClarinet", L, 33, 24, INK, Left, true); select(g, {L + 132, 10, 200, 30}, paramShow(p_tube, v(p_tube)), p_tube, Select);
  button(g, 372, 10, 108, 30, s.song ? "曲を止める" : "曲を聴く", Song, s.song != 0); select(g, {488, 10, 290, 30}, songs.empty() ? "" : songs[song].first, SongPick, Button); button(g, 786, 10, 108, 30, "音を止める", Stop); button(g, 988, 10, 108, 30, tab ? "演奏の画面" : "設定", Tab, tab);
  const Rect pic{0, PIC_Y, W0, PIC_H}; g.save(); g.clip(pic); if (mode == ViewCut) cut(g, pic); else { shots.draw(g, pic, poseKey(), live && !freeHand ? s.g : nullptr, waveOn && live && s.P > .05 ? s.w : nullptr); hits.push_back({pic, Pic, 0});
    g.box(0, PIC_Y, W0, 14, Paint(PIC_Y, PIC_Y + 14, {{0.f, BG}, {1.f, Color(0x6d1029, 0)}})); g.box(0, PIC_Y + PIC_H - 14, W0, 14, Paint(PIC_Y + PIC_H - 14, PIC_Y + PIC_H, {{0.f, Color(0x6d1029, 0)}, {1.f, BG}})); } g.restore();
  g.text(name(cur - tr()), L, PIC_Y + 34, 34, INK, Left, true); g.text("実音", L + g.width(name(cur - tr()), 34, true) + 8, PIC_Y + 34, 13, SOFT);
  { const char* t[] = {"全体", "左手のキィ", "右手のキィ", "トリルキィ", "裏側", "断面図"}; double x = L; for (int i = 0; i < 6; i++) { const double bw = g.width(t[i], 13) + 26; button(g, x, 258, bw, 28, t[i], ViewAll + i, mode == ViewAll + i); x += bw + 8; } button(g, x + 8, 258, 74, 28, "圧力波", Wave, waveOn);
    { const char* t[] = {"スラー", "指を滑らせる", "タンギング", "スタッカート", "ダブルタンギング"}; select(g, {722, 258, 138, 28}, t[live ? s.art : vi(p_glis)], p_glis, Select); } button(g, 868, 258, 124, 28, "PC キーで弾く", Keys, keysOn); if (keysOn) { button(g, 1000, 258, 44, 28, "低く", OctDown); button(g, 1052, 258, 44, 28, "高く", OctUp); } }
  if (tab) { settings(g); keyboard(g, {L, 716, W0 - 2 * L, 96}); return; }
  title(g, L, 456, 292, "口とまわりの筋肉", ""); mouth(g, {L, 322, 456, 208}); title(g, L + 484, 260, 292, "リードの先端", ""); tip(g, {L + 484, 322, 260, 208}); title(g, L + 772, 300, 292, "息の圧力", fmt("%.1f kPa", live ? s.m.P : 0)); airflow(g, {L + 772, 322, 300, 124}); gauges(g, {L + 772, 448, 300, 84});
  g.text(words(), L, 550, 13, SOFT); keyboard(g, {L, 560, W0 - 2 * L, 100}); fingers(g, L, 690); staff(g, 500, 670); spectrum(g, {700, 672, 396, 138});
}
void Panel::title(Canvas& g, double x, double w, double y, const std::string& t, const std::string& u) { g.text(t, x, y + 20, 15, INK, Left, true); if (!u.empty()) g.text(u, x + w, y + 22, 20, WAVE, Right, true); }
void Panel::button(Canvas& g, double x, double y, double w, double h, const std::string& t, int id, bool on) { const Rect r{x, y, w, h}; const bool over = r.has(mx, my); g.begin(); g.rrect(x + .5, y + .5, w - 1, h - 1, 7); g.fill(on ? INK : over ? Color(0x3a0412) : DEEP); g.stroke(LINE, 1); g.text(t, x + w / 2, y + h / 2 + 4.8, 13, on ? DEEP : INK, Center); hits.push_back({r, Button, id}); }
void Panel::select(Canvas& g, const Rect& r, const std::string& t, int id, Kind kd) { const bool over = r.has(mx, my); g.begin(); g.rrect(r.x + .5, r.y + .5, r.w - 1, r.h - 1, 6); g.fill(over ? Color(0x3a0412) : DEEP); g.stroke(LINE, 1); g.save(); g.clip({r.x + 8, r.y, r.w - 30, r.h}); g.text(t, r.x + 10, r.y + r.h / 2 + 4.8, 13, INK); g.restore(); const double x = r.x + r.w - 15, y = r.y + r.h / 2; g.path("M", x - 4, y - 2, "L", x, y + 2.5, "L", x + 4, y - 2); g.stroke(INK, 1.5); hits.push_back({r, kd, id}); }

std::string Panel::poseKey() {
  if (freeHand) return pressed.empty() ? "-" : "-" + pressed; std::string t = FING[cur - LO], o = t.substr(0, t.find(' ')); std::istringstream a(t.substr(std::min(t.size(), t.find(' ')))); std::string q; const std::string lv = v(p_lever) < .5 ? "L" : "R", eb = v(p_eb) < .5 ? "R" : "L";
  while (a >> q) o += " " + (q == "Ab" ? "Ab:" + lv : q == "E" || q == "Fs" ? q + ":L" : q == "F" ? "F:" + eb : q); return o;
}
void Panel::cut(Canvas& g, const Rect& R) {
  const double W = R.w, H = R.h; const Bore bo = (Bore)(int)v(p_bore); const bool isA = tr() == 3; const double len = totalOf(bo, isA ? Tube::A : Tube::Bb), baf = v(p_baffle), pad = 48, u = (W - 2 * pad) / len, cy = H * .56, q = std::max(1.5, std::min(2.4, H / 145)); g.save(); g.translate(R.x, R.y); auto X = [&](double x) { return pad + x * u; }; auto to = [&](double x) { return isA ? toA(x) : x; }; auto inv = [&](double x) { return isA ? fromA(x) : x; };
  auto outer = [&](double x) { return x < 22 ? 3 + x * .22 : x < 75 ? 7.8 + (x - 22) * .115 : x < 125 ? 15.5 : x < 560 ? 13.6 + (x - 125) * .003 : std::max(16., Clarinet::boreAt(x, bo, Tube::Bb) + 3.5); }; auto path = [&](auto f) { g.begin(); for (double x = 0; x <= len; x += 4) g.line(X(x), cy - f(inv(x)) * q); for (double x = len; x >= 0; x -= 4) g.line(X(x), cy + f(inv(x)) * q); g.close(); };
  g.save(); g.translate(0, 14); path(outer); g.fill(DEEP); g.restore(); path(outer); g.fill(Paint(cy - 30 * q, cy + 30 * q, {{0.f, 0x4a3a34}, {.35f, 0x2b201c}, {.6f, 0x17110f}, {1.f, 0x0b0807}})); path([&](double x) { return Clarinet::boreAt(x, bo, Tube::Bb, baf) * .92; }); g.fill(0x5a2530);
  g.path("M", X(1), cy + 4 * q, "L", X(70), cy + 14 * q, "L", X(70), cy + 18 * q, "L", X(1), cy + 5.5 * q, "Z"); g.fill(0xe2c68e); const Paint sg(cy - 18 * q, cy + 18 * q, {{0.f, 0xf6f8fa}, {.5f, 0xa9b0b8}, {1.f, 0x6d747c}});
  const double RG[][2] = {{75, 16.6}, {122, 16.6}, {126, 15.6}, {331, 15.8}, {337, 15.8}, {560, 18}, {566, 18}}; for (auto& r : RG) g.box(X(to(r[0])) - 1.6, cy - r[1] * q, 3.2 + u * 2, 2 * r[1] * q, sg); { const double r = Clarinet::boreAt(inv(len), bo, Tube::Bb) + 4.4; g.box(X(len) - 3, cy - r * q, 5, 2 * r * q, sg); }
  const uint32_t rest = openHoles(cur); for (int i = 0; i < NHOLE; i++) { const auto& h = HOLES[i]; const int id = (int)h.id; const double o = live ? s.g[i] : rest >> id & 1, cx = X(to(h.x)), r = std::max(2.6, h.b * q * .8); const bool rg = fingerHole(id), back = id == 24 || id == 18; const double y = back ? cy + 13 * q : cy - 13 * q, sd = back ? 1 : -1, lift = o * 7 * q * .6;
    g.begin(); g.ellipse(cx, y, r, r * .5); g.fill(o > .5 ? WAVE : Color(0x0b0807)); g.stroke(0xd9dde2, rg ? 1.8 : .8); if (!rg) g.rbox(cx - r * 1.25, y + sd * (2 + lift) - 1.8, r * 2.5, 3.6, 1.8, sg);
    if (o > .5) { g.begin(); const double a = sd < 0 ? PI * 1.25 : PI * .25; g.arc(cx, y + sd * lift, r + 6, r + 6, 0, a, a + PI / 2); g.stroke(Color(0x8ff0df, .55), 1.2); } }
  if (live) { double m = 0; for (float x : s.w) m = std::max(m, (double)std::fabs(x)); ampCut = std::max({1.5, ampCut * .98, m}); auto wv = [&] { g.begin(); for (int i = 0; i < 160; i++) g.line(X(i / 159. * len), cy - s.w[i] / ampCut * H * .3); }; g.round = true; wv(); g.stroke(WAVE, 3); g.round = false; wv(); g.line(X(len), cy); g.line(X(0), cy); g.fill(Color(0x8ff0df, .19)); }
  const double ty = H - 6; g.text("マウスピース", X(0), ty, 13, SOFT); g.text("ベル", X(len), ty, 13, SOFT, Right); g.text("バレル", X(100), ty, 13, SOFT, Center); g.text("上管", X(230), ty, 13, SOFT, Center); g.text("下管", X(450), ty, 13, SOFT, Center); g.text("管の中の圧力と、開いている孔", W / 2, 16, 13, WAVE, Center); g.restore();
}
// マウスピース先端の拡大図 (縦を大きく拡大)。リードの曲がりは音の計算と同じ式
void Panel::tip(Canvas& g, const Rect& R) {
  const double W = R.w, H = R.h, tp = v(p_tip), ln = v(p_len), st = v(p_stiff), lip = v(p_lip), baf = v(p_baffle), dp = live ? std::max(0., std::min(12., s.dp)) : 0, F = live ? s.m.F : Clarinet::lipForce(lip, tp); double gap[64]; const int n = Clarinet::reedGap(tp, ln, dp, st, F, gap);
  const double L = 34, sy = (H - 74) / 5.2, y0 = H - 64; g.save(); g.translate(R.x, R.y); g.clip({0, 0, W, H}); auto X = [&](double x) { return 14 + x / L * (W - 28); }; auto Y = [&](double a) { return y0 - a * sy; }; auto lay = [&](double x) { return x < ln ? tp * (1 - x / ln) * (1 - x / ln) : 0; };
  auto roof = [&](double x) { const double z = std::sin(PI * std::min(1., x / 32)); return tp + .15 + 3 * std::pow(x / L, .8) - .9 * baf * z * z; }; auto line = [&](auto f) { for (double x = 0; x <= L; x += .5) g.line(X(x), Y(f(x))); }; auto thick = [](double x) { return .09 + .028 * x + .0009 * x * x; };
  g.begin(); g.move(X(0), Y(lay(0) + .04)); line(roof); g.line(X(L), 0); g.line(X(9), 0); g.close(); g.fill(0x1a110e); g.begin(); line(lay); g.stroke(SOFT, 1.5, true);
  auto top = [&](double x) { const double i = x / .5; const int a = (int)i; return lay(x) - (a >= n - 1 ? 0 : gap[a] + (gap[a + 1] - gap[a]) * (i - a)); }; g.begin(); line(top); for (double x = L; x >= 0; x -= .5) g.line(X(x), Y(top(x) - std::min(.8, thick(x)))); g.close(); g.fill(0xe2c68e);
  const double lx = X(10); g.begin(); g.ellipse(lx, Y(top(10) - thick(10)) + 9, 4 / L * (W - 28), 10); g.fill(0xd9767a); g.text("先端", X(0), H - 6, 13, SOFT); g.text("下唇", lx, H - 6, 13, SOFT, Center); g.text("リードが離れ始める所", X(ln) - 14, H - 6, 13, SOFT); g.path("M", X(ln), Y(0), "L", X(ln), H - 22); g.stroke(SOFT, 1.5); g.restore(); g.text(fmt("%.2f mm", gap[0]), R.x + W, R.y - 8, 20, WAVE, Right, true);
}
// アンブシュア。左 = 口の断面 (計算の値で動く)、右 = 正面から見た筋肉の働き (そこから推定した目安)
void Panel::mouth(Canvas& g, const Rect& R) {
  const double W = R.w, H = R.h; const Mouth& m = s.m; const bool on = live && (m.P > .15 || m.back > 0); auto ease = [](double& a, double b, double r = .25) { a += (b - a) * r; }; auto c1 = [](double x) { return std::max(0., std::min(1., x)); };
  ease(em.P, live ? m.P : 0); em.rel = std::max(em.rel * .9, live ? m.rel : 0); em.aim = std::max(em.aim * .9, live ? m.aim : 0); 
  // 舌先の位置。0 = 離れている、1 = リードに触れている。短い接触も取りこぼさないよう、当てた回数でも見る
  { const double now = os.now(); if (live && (m.tc != em.tc || m.tongue > .05)) { em.hitAt = now; if (s.cut) em.cutAt = now; if (s.cut == 2) em.stAt = now; } em.tc = m.tc; const double n = std::max(0., 1 - (now - em.hitAt) / 80); if (live && (m.bc != em.bc || m.back > .05)) em.kAt = now; em.bc = m.bc; const double nk = std::max(0., 1 - (now - em.kAt) / 80); em.back = nk * nk * (3 - 2 * nk); em.tip = n >= 1 ? 1 : .7 * n * n * (3 - 2 * n); }
  const double bt = on ? m.bite : 0, lp = (v(p_lip) - .5) * .6, dP = on ? (m.P - 3.8) / 3 : 0; ease(em.ring, on ? c1(.55 + .4 * bt + lp + .1 * m.hi + .06 * m.top + .25 * dP - .4 * m.eq - .45 * em.rel) : .06); ease(em.ck, on ? c1(.45 + .5 * dP + .15 * m.hi + .15 * bt - .15 * m.eq) : .06);
  ease(em.co, on ? c1(.5 + .3 * bt + .3 * dP + .2 * m.hi - .3 * m.eq - .2 * em.rel) : .08); ease(em.cn, on ? c1(.82 + .12 * bt + .04 * m.hi - .08 * m.eq) : .06); ease(em.op, on ? m.eq : 0); ease(em.wd, on && m.tone > .05 ? c1(std::log2(m.f / 392) / 1.6) * (1 - m.eq) : 0);
  ease(em.jw, on ? std::max(0., 2.4 - 2.4 * bt - 3 * lp + 4.6 * m.eq + 1.5 * em.rel) : 4.5); ease(em.puff, on ? c1(m.P / 6 - .75 * em.ck) : 0);
  const double p = std::min(1., em.P / 6), rg = em.ring, z = std::min(W / 372, H / 170), x0 = (W - 372 * z) / 2, y0 = (H - 170 * z) / 2; auto col = [](double a) { a = std::max(0., std::min(1., a)); return Color(120 + 135 * a, 50 + 140 * a, 66 + 30 * a, 1); };
  auto tone = [](double a) { return Color(mix(a, 142, 226), mix(a, 74, 62), mix(a, 74, 52), 1); }; auto light = [](double a) { return Color(255, mix(a, 190, 214), mix(a, 176, 160), mix(a, .22, .75)); };
  g.save(); g.translate(R.x, R.y); g.save(); g.translate(x0, y0); g.scale(z, z); g.round = true;
  const double jaw = em.jw, op = em.op, wd = em.wd, lx = 1 - em.cn; // lx: 顎の肉のたるみ
  g.path("M96 4C92 20 90 28 84 38C78 48 70 52 72 57C75 61 82 60 83 64C82 68 78 70 79 75L100 78L82", 88 + jaw, "C", 80 - 2 * lx, 92, 87 - 6 * lx, 96, 86.5 - 7 * lx, 104, "C", 85 - 8 * lx, 111, 86 - 7 * lx, 120, 95, 125, "C108 130 124 130 132 138L134 164H186V4Z"); g.fill(0xc98d7c);
  g.path("M88 76C104", 62 - op, 132, 60 - 3 * op, 146 + 2 * op, 72 - 5 * op, "C", 156 + 7 * op, 82, 157 + 9 * op, 110, 156 + 4 * op, 164, "H140C140 140 138 128 128 118L92", 96 + jaw, "Z"); g.fill(0x4a1020);
  { const double tp = em.tip, tq = 1 - tp, kb = em.back, kq = 1 - kb; const double q[12][2] = {{105 * tq + 101 * tp, (98 + 1.5 * wd + 3 * op) * tq + 83 * tp}, {113 * tq + 112 * tp, (94 - 2 * wd + 5 * op) * tq + 90 * tp}, {124, 89 - 13 * wd + 9 * op}, {134 * kq + 135 * kb, (88 - 15 * wd + 14 * op) * kq + 74 * kb}, {(143 - 3 * op) * kq + 147 * kb, (96 - 11 * wd + 13 * op) * kq + 71 * kb}, {(149 - 9 * op) * kq + 154 * kb, (116 - 4 * wd + 4 * op) * kq + 88 * kb}, {(149 - 10 * op) * kq + 151 * kb, 140}, {148 - 5 * op, 172}, {138, 172}, {136, 140}, {124, 120}, {110, 108}};
    g.save(); g.clip({60, 0, 130, 164}); g.begin(); g.move(q[0][0], q[0][1]); for (int i = 0; i < 12; i++) { const double *a = q[(i + 11) % 12], *b = q[i], *c = q[(i + 1) % 12], *d = q[(i + 2) % 12]; g.curve(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); } g.close(); g.fill(0xd9767a); g.stroke(0x8f3a48, 1); g.restore(); }
  g.path("M91", 105 + jaw, "L99.5", 105 + jaw, "C101 113 105 119 109 125C101 127 94 124 91.5 119C90.4 115 90.4 111 91", 105 + jaw, "Z"); g.fill(0xf1e3cb); g.stroke(0xb98f78, .8); g.path("M", 88.5 - 2 * lx, 99 + jaw * .6, "C", 88.4 - 4 * lx, 107, 88 - 4 * lx, 114, 92 - 2 * lx, 121); g.stroke(tone(em.cn), 2.4 + 3.6 * lx);
  if (on) { g.path("M78 103V117M75 113.5L78 118L81 113.5"); g.stroke(INK, 1.5); }
  g.save(); g.translate(104, 77); g.rotate(PI - .5); g.path("M0 0L30 9L96 11V-11L34 -9L0 -1Z"); g.fill(0x120b09); g.stroke(0x5b4840, .8); g.path("M1 -1.6L60 -9.5L60 -12L1 -2.6Z"); g.fill(0xe2c68e); g.restore();
  g.path("M86 62L95 62L93 74L88 73Z"); g.fill(0xfff8ee); g.path("M90", 95 + jaw, "L97", 93 + jaw, "L99", 106 + jaw, "L91", 107 + jaw, "Z"); g.fill(0xfff8ee);
  auto lipE = [&](double x, double y, double a, double b, double t) { g.begin(); g.ellipse(x, y, a + 2.2, b + 2, t); g.fill(0xc98d7c); g.begin(); g.ellipse(x, y, a, b, t); g.fill(col(rg)); }; g.path("M75 52L86 52L85", 66 + 5 * rg, "L", 76 + 1.5 * rg, 66 + 5 * rg, "Z"); g.fill(0xc98d7c); lipE(87, 93 + jaw * .55, 8.6 - 1.4 * rg, 3 + 2.6 * rg, -.5); lipE(79.5 + 1.5 * rg, 67 + 5.5 * rg, 3 + 1.6 * rg, 8 - 1.2 * rg, .12);
  if (em.P > .15) { g.path("M151 150L151", 118 - 22 * p, "M147", 124 - 22 * p, "L151", 118 - 22 * p, "L155", 124 - 22 * p); g.stroke(WAVE, 1 + 3 * p); }
  // 正面。筋肉は、縮むと短く太く明るく、緩むと長く薄く暗くなる
  g.translate(212, 0); const double cx = 80, cy = 88, puf = 9 * em.puff, L = 6 - puf, Q = 154 + puf, ch = 158 + 3 * em.cn;
  g.path("M14 0C8 26", L, 62, L + 2, 92, "C", L + 5, 122, 30, ch - 14, 56, ch, "C68", ch + 7, 92, ch + 7, 104, ch, "C130", ch - 14, Q - 5, 122, Q - 2, 92, "C", Q, 62, 152, 26, 146, 0, "Z"); g.fill(0xd9a08e);
  g.path("M66 0C65 16 60 24 60 32C60 39 67 40 71 38C76 43 84 43 89 38C93 40 100 39 100 32C100 24 95 16 94 0Z"); g.fill(0xc98d7c); g.path("M66 37C68 34 72 35 73 38M94 37C92 34 88 35 87 38"); g.stroke(0x7d443d, 2);
  const double sl = 1 - rg, sx = sl * (1 - .45 * op), Ro = 29 + 17 * sx + 8 * wd, ro = 21 + 12 * sl - 4 * wd + 4 * op, Ri = 15.5 + 11 * std::pow(sx, 2.2) + 2.5 * wd, ri = 9.4 + 7.5 * std::pow(sl, 2.2) + 3.5 * op;
  auto muscle = [&](double ax, double ay, double bx, double by, double w, double f, int n, double sag) { const double dx = bx - ax, dy = by - ay, l = std::hypot(dx, dy), nx = -dy / l, ny = dx / l, h = w * (.75 + .6 * f), q = sag * (1 - f); auto run = [&](double o, bool back) { for (int i = 0; i <= 12; i++) { const double t = back ? 1 - i / 12. : i / 12., e = .78 - .42 * t + (.12 + .26 * f) * std::sin(PI * t), y = o * h * e + q * std::sin(PI * t); g.line(ax + dx * t + nx * y, ay + dy * t + ny * y); } };
    g.begin(); run(-.5, false); run(.5, true); g.close(); g.fill(tone(f)); for (int i = 0; i < n; i++) { g.begin(); run((i + .5) / n - .5, false); g.stroke(light(f), .7 + .5 * f); } };
  for (double sd : {-1., 1.}) { g.save(); g.translate(cx, 0); g.scale(sd, 1); const double ex = Ro - 1 + 3 * em.co * sl, ey = cy + 1 + 2.5 * sl; muscle(71 + puf * .8, cy - 9, ex, ey, 34, em.ck, 6, -5 - puf); muscle(57, 26, ex - 2, ey - 3, 11, em.co * .8, 3, 3); muscle(37, ch - 15, ex - 2, ey + 3, 17, em.co, 4, 3); muscle(19 + 3 * em.cn, ch - 9, 11 + 4 * sl, cy + ro - 5, 19, em.cn, 5, 2); g.restore(); }
  { const double f = em.cn, y = ch - 12 + 3 * f; g.begin(); g.ellipse(cx, y, 11 - 3 * f, 8 + 5 * f); g.fill(0xd9a08e); g.begin(); g.arc(cx, y + 1, 7, 7, 0, PI * 1.15, PI * 1.85); g.stroke(Color(125, 68, 61, .75 * (1 - f)), 1.6); }
  { auto el = [&](double a, double b) { g.begin(); g.ellipse(cx, cy, a, b); }; el(Ro, ro); g.fill(tone(rg)); for (int i = 0; i < 6; i++) { const double t = (i + .6) / 6.4; el(mix(t, Ri + 3, Ro), mix(t, ri + 3, ro)); g.stroke(light(rg), mix(rg, .7, 1.5)); }
    if (rg > .45) for (int i = 0; i < 20; i++) { const double t = i / 20. * 2 * PI + .16, c = std::cos(t), y = std::sin(t); g.path("M", cx + c * (Ri + 3), cy + y * (ri + 3), "L", cx + c * mix(.55, Ri, Ro), cy + y * mix(.55, ri, ro)); g.stroke(Color(110, 40, 38, (rg - .45) * 1.3), 1.2); }
    const double lw = 3.2 + 2.6 * sl; el(Ri + lw / 2, ri + lw / 2); g.stroke(0xc4575c, lw); el(Ri, ri); g.fill(0x2a060c); }
  for (double sd : {-1., 1.}) { g.begin(); g.ellipse(cx + sd * (Ro + 3 * em.co * sl), cy + 1 + 2.5 * sl, 3.4 + 1.6 * em.co, 4.5 + 2.4 * em.co); g.fill(tone(em.co)); g.stroke(light(em.co), 1); }
  g.path("M65 88C65 80 72 79 80 79C88 79 95 80 95 88L94 94C94 96 92 97 90 97H70C68 97 66 96 66 94Z"); g.fill(0x120b09); g.stroke(0x5b4840, .8); g.box(68, 94, 24, 2.6, 0xe2c68e); g.round = false; g.restore();
  auto X = [&](double x) { return x0 + x * z; }; auto Y = [&](double y) { return y0 + y * z; }; g.text("舌", X(127), Y(112 + 4 * op), 13, 0x2a0a10); g.text("下唇", X(72), Y(132), 13, INK, Right);
  auto tag = [&](const char* t, double f, double x, double y) { const std::string q = std::string(t) + fmt(" %.0f%%", f * 100); const double w = g.width(q, 13) + 10; x = std::min(W - w / 2, std::max(w / 2, x)); g.rbox(x - w / 2, y - 14, w, 19, 5, Color(0x4d0719, .85)); g.text(q, x, y, 13, INK, Center); };
  tag("口輪筋", rg, X(292), Y(62 - 9 * sl)); tag("頬", em.ck, X(230), Y(66)); tag("口角", em.co, X(352), Y(120)); tag("顎", em.cn, X(292), Y(166)); g.restore();
}
void Panel::gauges(Canvas& g, const Rect& r) {
  const Mouth& m = s.m; const bool on = live && m.P > .15; const double F = on ? m.F * (1 - .6 * em.rel) : 0; auto row = [&](int i, const char* t, double f, const std::string& u, bool dot) { const double y = r.y + 14 + i * 28, x = r.x + 70, w = r.w - 160; f = std::max(0., std::min(1., f)); g.text(t, r.x, y + 5, 13, INK); g.rbox(x, y - 4, w, 8, 4, DEEP); if (dot) { g.begin(); g.ellipse(x + w * f, y, 7, 7); g.fill(WAVE); } else if (f > 0) g.rbox(x, y - 4, w * f, 8, 4, WAVE); g.text(u, r.x + r.w, y + 5, 13, INK, Right); };
  row(0, "息の量", on ? m.fl / 40 : 0, fmt("%.0f L/分", on ? m.fl : 0), false); row(1, "噛む強さ", F / 6, fmt("%.1f N", F), false); row(2, "口の中", .12 + (on ? .8 * m.eq : 0), on && m.eq > .05 ? fmt("U→O %.0f%%", m.eq * 100) : on && em.wd > .35 ? "「ヘ」の形" : "U", true);
}
std::string Panel::words() {
  const Mouth& m = s.m; if (!live || (m.P <= .15 && m.back <= 0)) return tab ? "" : "吹くと、息と口の動きが出ます。"; std::string o; auto add = [&](const std::string& t) { o += t + "。"; };
  if (m.gl) add("指を滑らせています（いま " + name((int)std::lround(m.note) - tr()) + " のあたり）"); if (os.now() - em.kAt < 500) add("タ（舌先）とカ（舌の奥）を交互に使っています。カでは口の中の圧力が一気に落ちます"); else if (os.now() - em.stAt < 400) add("舌先をリードに当てて息を保ち、音を出す間だけ離しています"); else if (os.now() - em.cutAt < 600) add("舌先をリードに軽く当てて、音を区切っています"); else if (os.now() - em.hitAt < 120) add("舌でリードを止めて息をためています"); if (m.eq > .05) add(m.xg > 1 ? "「フオア」の形で喉の奥と唇の上下を開き、口の中の響きを下げて音を引き下ろしています" : "「フオア」の形に口を開いていますが、この音は口だけではほとんど下がりません");
  if (em.rel > .15) add("口をゆるめて音を移しています"); else if (em.aim > .15 && m.eq < .05) add("舌の位置で次の音を先に狙っています"); if (em.wd > .35) add("舌の中ほどを上げて口の中を細め、舌先は開けています（「ヘ」に近い形）"); if (m.eq <= .05) add(m.tone > .05 ? fmt("口の中の響きを %.0f Hz に合わせています", m.f) : "口の中の響きはほとんど使っていません"); return o;
}
void Panel::airflow(Canvas& g, const Rect& R) {
  const double W = R.w, H = R.h, now = os.now(); if (live) { if (s.m.lo < s.m.P - .3) air.push_back({now - 16, s.m.lo, false, false}); air.push_back({now, s.m.P, s.m.tc != tcL, s.m.bc != bcL}); tcL = s.m.tc; bcL = s.m.bc; } size_t n = 0; while (n < air.size() && air[n].t < now - 5200) n++; air.erase(air.begin(), air.begin() + n);
  const double pc = live ? s.m.pc : 6.3, top = std::max(7., pc + .7); auto X = [&](double t) { return W - (now - t) / 5000 * W; }; auto Y = [&](double a) { return H - 12 - a / top * (H - 16); }; g.save(); g.translate(R.x, R.y); g.clip({0, 0, W, H}); g.box(0, Y(top), W, Y(0) - Y(top), DEEP); g.box(0, Y(pc), W, Y(pc * .35) - Y(pc), 0x7d2a3f);
  if (air.size() > 1) { g.begin(); g.line(X(air[0].t), Y(0)); for (auto& a : air) g.line(X(a.t), Y(a.P)); g.line(X(air.back().t), Y(0)); g.close(); g.fill(Color(0x8ff0df, .25)); g.begin(); for (auto& a : air) g.line(X(a.t), Y(a.P)); g.round = true; g.stroke(WAVE, 2.5); g.round = false; }
  for (auto& a : air) if (a.tongue) { const double x = X(a.t); g.path("M", x, H - 11, "L", x - 5, H - 1, "L", x + 5, H - 1, "Z"); g.fill(INK); } for (auto& a : air) if (a.back) { g.begin(); g.ellipse(X(a.t), H - 5, 4, 4, 0); g.stroke(INK, 1.5); } g.text("リードが閉じる", 6, Y(pc) + 14, 13, SOFT); g.text("鳴り始め", 6, Y(pc * .35) - 4, 13, SOFT); g.restore();
}
namespace { struct Key { int m; Rect r; bool bk; }; std::vector<Key> layout(const Rect& R, int tr) { const int LO = vcl::LO - tr, HI = vcl::HI - tr; std::vector<int> w; for (int m = LO; m <= HI; m++) if (!black(m)) w.push_back(m); if (black(LO)) w.insert(w.begin(), LO - 1); if (black(HI)) w.push_back(HI + 1); const double u = R.w / w.size(); std::vector<Key> k; for (size_t i = 0; i < w.size(); i++) k.push_back({w[i], {R.x + i * u, R.y, u, R.h}, false}); for (size_t i = 0; i + 1 < w.size(); i++) if (w[i + 1] == w[i] + 2 && w[i] + 1 >= LO && w[i] + 1 <= HI) k.push_back({w[i] + 1, {R.x + (i + 1) * u - u * .31, R.y, u * .62, R.h * .6}, true}); return k; } } // 白鍵、次に黒鍵
void Panel::keyboard(Canvas& g, const Rect& R) {
  g.box(0, R.y - 6, W0, R.h + 12, DEEP); static const char A[] = "ZSXDCVGBHNJM", B[] = "Q2W3ER5T6Y7UI9O0P"; const int lit = !held.empty() ? held.back().m - tr() : live && s.on ? s.note - tr() : -1;
  for (const auto& q : layout(R, tr())) { const bool on = q.m == lit, no = q.m < LO - tr() || q.m > HI - tr(); const Color t = on ? Color(0x0c2b27) : q.bk ? SOFT : DEEP; g.begin(); g.rrect(q.r.x + .5, q.r.y - 6, q.r.w - 1, q.r.h + 6, 5); g.save(); g.clip({q.r.x, q.r.y, q.r.w, q.r.h + 1}); g.fill(on ? WAVE : q.bk ? Color(0x1a1210) : no ? Color(0xb08f8f) : Color(0xfbf4ee)); if (!q.bk) g.stroke(DEEP, 1); g.restore();
    const double x = q.r.x + q.r.w / 2; double y = q.r.y + q.r.h - 7; if (q.m % 12 == 0) { g.text(name(q.m), x, y, 11.5, t, Center); y -= 15; } if (keysOn && !no) { const int d = q.m - oct; std::string c; if (d >= 0 && d < 17) c = B[d]; else if (d >= -12 && d < 0) c = A[d + 12]; if (!c.empty()) g.text(c, x, y, 11.5, Color(t.r * 255, t.g * 255, t.b * 255, .72), Center); } }
  hits.push_back({R, Piano, 0});
}
int Panel::noteAt(const Rect& R, double x, double y, double& vel) const { int m = -1; Rect r; for (const auto& q : layout(R, tr())) if (q.r.has(x, y)) { m = q.m; r = q.r; } vel = std::min(1., .45 + .55 * (y - R.y) / R.h); return m >= LO - tr() && m <= HI - tr() ? m + tr() : -1; }
void Panel::fingers(Canvas& g, double x, double y) {
  const std::string t = FING[cur - LO], f = t.substr(0, t.find(' ')); std::vector<std::string> l, r; auto has = [&](char c) { return f.find(c) != std::string::npos; }; if (has('T')) l.push_back("親指"); if (has('R')) l.push_back("レジスターキー"); const char* n[] = {"人差し指", "中指", "薬指"}; for (int i = 0; i < 3; i++) { if (has(char('1' + i))) l.push_back(n[i]); if (has(char('4' + i))) r.push_back(n[i]); }
  std::istringstream a(t.substr(std::min(t.size(), t.find(' ')))); std::string q; const bool A = tr() == 3; const std::string LN = A ? "小指 F/C " : "小指 F♯/C♯ ", EN = A ? "小指 D/A " : "小指 E♭/B♭ "; const bool lv = v(p_lever) < .5, eb = v(p_eb) > .5; while (a >> q) { if (q == "Ab") (lv ? l : r).push_back(LN + (lv ? "レバー" : "キィ")); else if (q == "Eb") r.push_back(A ? "C/G サイドキィ" : "D♭/A♭ サイドキィ"); else if (q == "F") (eb ? l : r).push_back(EN + (eb ? "レバー" : "キィ")); else if (q == "E") l.push_back(A ? "小指 C♯/G♯ キィ" : "小指 D/A キィ"); else if (q == "Fs") l.push_back(A ? "小指 E♭/B♭ キィ" : "小指 E/B キィ"); else l.push_back(q == "Cs" ? (A ? "B♭/F キィ" : "B/F♯ キィ") : q == "Gs" ? (A ? "F キィ" : "F♯ キィ") : A ? "F♯ キィ" : "G キィ"); }
  auto line = [&](const char* h, const std::vector<std::string>& w, double yy) { g.text(h, x, yy, 13, SOFT); std::string o; double at = yy; for (size_t i = 0; i < w.size(); i++) { const std::string nx = o + (o.empty() ? "" : "、") + w[i]; if (g.width(nx, 14) > 390 && !o.empty()) { g.text(o + "、", x + 48, at, 14, INK); at += 22; o = w[i]; } else o = nx; } g.text(w.empty() ? "開放" : o, x + 48, at, 14, INK); }; line("左手", l, y); line("右手", r, y + 56);
}
void Panel::staff(Canvas& g, double x, double y) { // B♭管の記譜 = 実音の長 2 度上、A管 = 短 3 度上
  const bool A = tr() == 3; const int real = A ? cur : cur - 2, T[] = {0, 0, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6}, N[] = {0, 2, 4, 5, 7, 9, 11}, st = (real / 12 - 1) * 7 + T[real % 12] + (A ? 0 : 1), nat = (st / 7 + 1) * 12 + N[st % 7], ac = cur - nat; g.save(); g.translate(x, y); auto Y = [](int q) { return 104. - (q - 30) * 4; }; auto ln = [&](double a, double b, double yy) { g.path("M", a, yy, "L", b, yy); g.stroke(SOFT, 1.2); };
  for (int q = 30; q <= 38; q += 2) ln(6, 164, Y(q)); for (int q = 28; q >= st; q -= 2) ln(97, 125, Y(q)); for (int q = 40; q <= st; q += 2) ln(97, 125, Y(q)); const bool up = st < 34; const double ny = Y(st), sx = up ? 117.5 : 104.5, yy = up ? std::min(ny - 28, 88.) : std::max(ny + 28, 88.);
  g.text("\xF0\x9D\x84\x9E", 10, Y(32), 32, INK); if (ac) g.text(ac < 0 ? "♭" : "♯", 98, ny + 6, 19, WAVE, Right); g.begin(); g.ellipse(111, ny, 7, 4.6, -.314); g.fill(WAVE); g.path("M", sx, ny, "L", sx, yy); g.stroke(WAVE, 1.8); g.text(A ? "A 管の記譜" : "B♭ 管の記譜", 85, 140, 12, SOFT, Center); g.restore();
}
void Panel::spectrum(Canvas& g, const Rect& R) {
  constexpr int N = 8192, M = N / 2; static const std::vector<float> co = [=] { std::vector<float> c(N); for (int i = 0; i < M; i++) { c[i] = float(std::cos(2 * PI * i / N)); c[M + i] = float(-std::sin(2 * PI * i / N)); } return c; }();
  for (int i = 0, j = 0; i < N; i++) { re[j] = ring[(ringAt + i) & (N - 1)] * win[i]; im[j] = 0; int b = N >> 1; for (; j & b; b >>= 1) j ^= b; j |= b; } for (int len = 2; len <= N; len <<= 1) { const int h = len >> 1, q = N / len; for (int i = 0; i < N; i += len) for (int e = 0; e < h; e++) { const int a = i + e, b = a + h; const float c = co[e * q], d = co[M + e * q], x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
  for (int i = 0; i < M; i++) smooth[i] = .6f * smooth[i] + .4f * std::hypot(re[i], im[i]) / N; const double df = pl().rate() / N, W = R.w, H = R.h; g.save(); g.translate(R.x, R.y); g.text("音の周波数成分", 0, 12, 12, SOFT); const std::pair<double, const char*> L[] = {{200, "200"}, {500, "500"}, {1000, "1k"}, {2000, "2k"}, {5000, "5k Hz"}}; for (auto& [f, t] : L) g.text(t, std::log(f / 100) / std::log(120.) * W, H - 3, 12, SOFT, Center);
  g.begin(); g.move(0, H - 18); for (double x = 0; x < W; x += 1.5) { const double a = 100 * std::pow(120., x / W) / df, b = 100 * std::pow(120., (x + 1.5) / W) / df; float m = 1e-10f; for (int i = (int)a; i <= b && i < M; i++) m = std::max(m, smooth[i]); g.line(x, H - 18 - std::max(0., std::min(1., (20 * std::log10(m) + 100) / 80.)) * (H - 34)); } g.line(W, H - 18); g.close(); g.fill(WAVE); g.restore();
}
void Panel::settings(Canvas& g) {
  const double L = 24, cw = 214.4; g.text("組み合わせ", L, 313, 13, SOFT); double x = L + 76; for (size_t i = 0; i < PRE.size(); i++) { const double w = g.width(PRE[i].name, 13) + 26; button(g, x, 295, w, 26, PRE[i].name, Preset0 + (int)i); x += w + 8; } std::string help = "つまみは左右に引いて動かします。ダブルクリックで最初の値に戻ります。";
  int n = 0; auto cell = [&] { const Rect r{L + n % 5 * cw, 328. + n / 5 * 38, cw - 22, 38}; n++; return r; };
  for (int i = 0; i < NPARAM; i++) { if (i == p_mic) { const Rect r = cell(); std::string t = "自分で決める"; for (auto& m : MP) if (std::fabs(m.tip - v(p_tip)) < 1e-6 && std::fabs(m.len - v(p_len)) < 1e-6) t = m.name; g.text("マウスピース", r.x, r.y + 13, 12.5, INK); select(g, {r.x, r.y + 16.5, r.w, 21}, t, Mouthpiece, Button); }
    const Rect r = cell(); const auto& q = PARAMS[i]; const double a = v(i); const std::string nmx = tr() == 3 && i == p_lever ? "F/C の小指" : tr() == 3 && i == p_eb ? "D/A の小指" : utf8(q.name); g.text(nmx, r.x, r.y + 13, 12.5, INK); if (r.has(mx, my) || drag == i) if (const std::string h = utf8(q.help); !h.empty()) help = utf8(q.name) + ": " + h;
    if (q.vals) { select(g, {r.x, r.y + 16.5, r.w, 21}, paramShow(i, a), i, Select); continue; } const double f = (a - q.lo) / (q.hi - q.lo), kx = r.x + 7 + f * (r.w - 14), y = r.y + 27; const bool dim = i == p_dist && v(p_mic) > 1.5; g.text(paramShow(i, a), r.x + r.w, r.y + 13, 12.5, WAVE, Right); g.rbox(r.x, y - 3, r.w, 6, 3, DEEP); g.rbox(r.x, y - 3, kx - r.x, 6, 3, dim ? LINE : WAVE); g.begin(); g.ellipse(kx, y, 7, 7); g.fill(dim ? LINE : INK); hits.push_back({r, Slider, i}); }
  // 説明は組み合わせの右に、幅に合わせて折り返す
  const double hx = x + 14; double ty = 304; std::string ln; for (size_t i = 0; i < help.size();) { size_t e = i + 1; while (e < help.size() && (help[e] & 0xC0) == 0x80) e++; const std::string c = help.substr(i, e - i); if (g.width(ln + c, 12.5) > L + 5 * cw - 20 - hx) { g.text(ln, hx, ty, 12.5, SOFT); ty += 17; ln.clear(); } ln += c; i = e; } g.text(ln, hx, ty, 12.5, SOFT);
}
// ---- 操作 ----
void Panel::startNote(int m, double vel, bool legato, double sl) { Cmd b; b.kind = Cmd::Breath; b.x = NaN; pl().send(std::move(b)); Cmd q; q.kind = Cmd::On; q.m = m; q.x = vel; q.legato = legato; q.y = sl; pl().send(std::move(q)); cur = m; freeHand = false; pressed.clear(); wake(); }
void Panel::on(int src, int m, double vel, bool shift) { const bool lg = !held.empty(); held.erase(std::remove_if(held.begin(), held.end(), [&](auto& h) { return h.src == src; }), held.end()); held.push_back({src, m, vel}); startNote(m, vel, lg, lg ? (shift || s.art == 1 ? 1 : 0) : shift ? 2 : 0); }
void Panel::off(int src) { if (held.empty()) return; const bool top = held.back().src == src; const size_t n = held.size(); held.erase(std::remove_if(held.begin(), held.end(), [&](auto& h) { return h.src == src; }), held.end()); if (held.size() == n) return; wake(); if (!top) return; if (!held.empty() && s.art < 3) startNote(held.back().m, held.back().v, true, s.art == 1 ? 1 : 0); else { Cmd q; q.kind = Cmd::Off; q.legato = true; pl().send(std::move(q)); } }
void Panel::allOff() { if (!held.empty()) { held.clear(); Cmd q; q.kind = Cmd::Off; pl().send(std::move(q)); } piano = -1; wake(); }
void Panel::slideTo(double x, double sec) { bend = x; Cmd q; q.kind = Cmd::Mouth; q.x = x; q.y = 1 / sec; pl().send(std::move(q)); }
void Panel::playSong() { held.clear(); if (song >= (int)songs.size()) return; Cmd b; b.kind = Cmd::Breath; b.x = NaN; pl().send(std::move(b)); Cmd m; m.kind = Cmd::Mouth; pl().send(std::move(m)); Cmd t; t.kind = Cmd::Bite; pl().send(std::move(t)); Cmd q; q.kind = Cmd::Seq; q.seq = songs[song].second; pl().send(std::move(q)); }
void Panel::act(int id, const Rect& r) {
  const Rect px{ox + r.x * k, oy + r.y * k, r.w * k, r.h * k}; static const char* const V[] = {"all", "left", "right", "side", "back"};
  if (id == Song) { if (s.song) { held.clear(); Cmd q; q.kind = Cmd::Off; pl().send(std::move(q)); } else playSong(); } else if (id == SongPick) { std::vector<std::string> n; for (auto& q : songs) n.push_back(q.first); const int c = os.menu(n, song, px); if (c >= 0) song = c; }
  else if (id == Stop) { held.clear(); bend = 0; for (auto kd : {Cmd::Mouth, Cmd::Bite, Cmd::Reset}) { Cmd q; q.kind = kd; pl().send(std::move(q)); } } else if (id == Tab) tab = !tab; else if (id >= ViewAll && id <= ViewCut) { mode = id; if (id != ViewCut) shots.view(V[id - ViewAll]); } else if (id == Wave) waveOn = !waveOn; else if (id == Keys) { keysOn = !keysOn; allOff(); }
  else if (id == OctDown) oct = std::max(60, oct - 12); else if (id == OctUp) oct = std::min(84, oct + 12); else if (id == Mouthpiece) { std::vector<std::string> n; int c = -1; for (int i = 0; i < 4; i++) { n.push_back(MP[i].name); if (std::fabs(MP[i].tip - v(p_tip)) < 1e-6 && std::fabs(MP[i].len - v(p_len)) < 1e-6) c = i; } c = os.menu(n, c, px); if (c >= 0) { set(p_tip, MP[c].tip); set(p_len, MP[c].len); } }
  else if (id >= Preset0 && id < Preset0 + (int)PRE.size()) for (auto& [i, x] : PRE[id - Preset0].v) set(i, x); wake();
}
void Panel::slide(int i, const Rect& r, double x) { const auto& q = PARAMS[i]; double a = q.lo + (q.hi - q.lo) * std::max(0., std::min(1., (x - r.x - 7) / (r.w - 14))); a = q.lo + std::floor((a - q.lo) / q.step + .5) * q.step; a = std::floor(a * 1e6 + .5) / 1e6; if (std::fabs(a - v(i)) > 1e-9) link.edit(i, a); wake(); }
void Panel::down(double px, double py, bool right, bool shift, bool twice) {
  mx = (px - ox) / k; my = (py - oy) / k; wake(); const Hit* p = at(mx, my); if (!p || right) return; const Hit h = *p;
  if (h.k == Button) act(h.id, h.r); else if (h.k == Select) { const int c = os.menu(options(h.id), h.id == p_glis && live ? s.art : (int)v(h.id), {ox + h.r.x * k, oy + h.r.y * k, h.r.w * k, h.r.h * k}); if (c >= 0) { if (h.id == p_glis) { Cmd q; q.kind = Cmd::Art; pl().send(std::move(q)); } set(h.id, c); } wake(); }
  else if (h.k == Slider) { if (twice) { set(h.id, PARAMS[h.id].def); return; } drag = h.id; dragX = h.r.x; link.begin(h.id); slide(h.id, h.r, mx); }
  else if (h.k == Piano) { double e; const int m = noteAt(h.r, mx, my, e); if (m > 0) { piano = m; on(1, m, e, shift); } } else if (h.k == Pic) { pressed = shots.pick(h.r, mx, my); if (!pressed.empty() && held.empty() && !s.on) freeHand = true; else pressed.clear(); }
}
void Panel::move(double px, double py, bool btn) {
  const double x = (px - ox) / k, y = (py - oy) / k; const Hit *a = at(mx, my), *b = at(x, y); if (a != b) wake(200); mx = x; my = y; if (!btn) { if (drag >= 0 || piano > 0 || !pressed.empty()) up(); return; }
  if (drag >= 0) slide(drag, {dragX, 0, 192.4, 1}, x); else if (piano > 0) for (const auto& h : hits) if (h.k == Piano) { double e; const int m = noteAt(h.r, x, std::max(h.r.y, std::min(h.r.y + h.r.h - 1, y)), e); if (m > 0 && m != piano) { piano = m; on(1, m, e, false); } }
}
void Panel::up() { if (drag >= 0) { link.end(drag); drag = -1; } if (piano > 0) { piano = -1; off(1); } pressed.clear(); wake(); }
bool Panel::wheel(double n) { if (held.empty()) return false; slideTo(std::max(-1., std::min(1., bend + std::max(-.15, std::min(.15, n * .1)))), .35); return true; }
bool Panel::key(int sc, bool press, bool repeat, bool shift) {
  if (!keysOn) return false; if (sc == 0x148 || sc == 0x150) { if (press && held.empty()) return false; if (!repeat) press ? slideTo(sc == 0x148 ? 1 : -1, v(p_bendT)) : slideTo(0, .4); return true; } if (sc == 0x14B || sc == 0x14D) { if (press) { oct = std::max(60, std::min(84, oct + (sc == 0x14D ? 12 : -12))); wake(); } return true; }
  bool hi = false; const int n = semitone(sc, hi); if (n < 0) return false; if (!press) off(1000 + sc); else if (!repeat) { const int m = (hi ? oct : oct - 12) + n + tr(); if (m >= LO && m <= HI) on(1000 + sc, m, .75, shift); } return true;
}
void Panel::blur() { if (drag >= 0) { link.end(drag); drag = -1; } allOff(); if (bend != 0) slideTo(0, .4); }
bool Panel::hand(double px, double py) const { const double x = (px - ox) / k, y = (py - oy) / k; const Hit* h = at(x, y); return h && (h->k != Pic || (held.empty() && !shots.pick(h->r, x, y).empty())); }
} // namespace vcl
