// 音源を演奏する部分。MIDI、鍵盤の重なり、設定、部屋の響き、画面とのやりとり。プラグインの規格 (VST3 / AU) によらない
#pragma once
#include <atomic>
#include <cstring>
#include <memory>
#include <string>
#include "engine.h"
#include "params.h"
#include "reverb.h"

namespace vcl {
// 音のスレッドに渡す出来事。off = このブロックの中での位置 (サンプル)
struct MidiEvent { enum Kind : uint8_t { On, Off, Bend, CC } kind; int off; int a; double v; }; // On/Off: a = 実音, v = 強さ 0..1。Bend: v = -1..1。CC: a = 番号, v = 0..1

// 画面から音のスレッドへ
struct Cmd { enum Kind { On, Off, Mouth, Bite, Breath, Reset, Seq, Art } kind = Off; int m = 0; double x = 0, y = 0; bool legato = false; std::vector<Event> seq; };

// 音のスレッドから画面へ。形はブラウザ版の snap() と同じ
struct Snap { float w[160]; float g[24]; Mouth m; double P, dp, h; int cut, art, note, on, song, ccN, ccV; uint32_t ccSeq, seq; };

constexpr int KS = 24; // キースイッチの最初の鍵盤 (C1)

class Player {
  std::unique_ptr<Clarinet> c; Reverb rev; double fs = 48000; float mono[128];
  std::atomic<double> val[NPARAM]; std::atomic<uint32_t> ver{1}; uint32_t seen = 0;
  struct Held { int m; double v; }; Held held[64]; int nh = 0; int tr = 2; bool port = false, ped = false, pedal = false; int stac = 0, art = -1, ksDown = 0, ksLast = 0; double glis0 = -1, hist[32] = {}, hc = 0, keep = 0, keepN = 0; unsigned hp = 0; double ccV = NaN, vol = 0, wet = 0, volT = 0, wetT = 0; int ccN = -1, ccLast = 0; uint32_t ccSeq = 0;
  static constexpr uint32_t CQ = 64, AQ = 1 << 16; Cmd cq[CQ]; std::atomic<uint32_t> cw{0}, cr{0}; float aq[AQ]; std::atomic<uint32_t> aw{0}; std::atomic<bool> silence{false};
  std::atomic_flag lock = ATOMIC_FLAG_INIT; Snap snap{}; int since = 0;

  double v(int i) const { return val[i].load(std::memory_order_relaxed); }
  int vi(int i) const { return (int)(v(i) + .5); }
  void put(int i, double x) { val[i].store(x, std::memory_order_relaxed); ver.fetch_add(1, std::memory_order_release); }
  void apply() {
    const uint32_t n = ver.load(std::memory_order_acquire); if (n == seen) return; seen = n; Params p = c->params();
    p.breath = v(p_breath); p.stiff = v(p_stiff); p.lip = v(p_lip); p.noise = v(p_noise); p.vibDepth = v(p_vibDepth); p.vibRate = v(p_vibRate); p.attack = v(p_attack); p.tong = v(p_tong); p.tCut = v(p_tCut); p.kCut = v(p_kCut); p.kSoft = v(p_kSoft); p.tSoft = v(p_tSoft); p.scoop = v(p_scoop); p.scoopT = v(p_scoopT);
    p.bendD = v(p_bendD); p.glT = v(p_glT); p.release = v(p_release); p.finger = v(p_finger); p.vel = v(p_vel); p.corr = v(p_corr); p.tone = v(p_tone); p.tip = v(p_tip); p.len = v(p_len); p.baffle = v(p_baffle); p.tight = v(p_tight); p.dist = v(p_dist);
    p.mic = (Mic)(vi(p_mic) + 1); p.bore = (Bore)vi(p_bore); p.tube = (Tube)vi(p_tube); if (tr != 2 + vi(p_tube)) { tr = 2 + vi(p_tube); allOff(); } // 持ち替えたら、鳴っている音は止める
    if (v(p_glis) != glis0) { glis0 = v(p_glis); art = -1; } // 設定を動かしたら、そちらに従う
    p.lig = (Lig)vi(p_lig); p.a4 = 440 + vi(p_a4); p.help = vi(p_help) != 0; c->set(p);
    volT = 1.6 * v(p_vol) * v(p_vol); wetT = .5 * v(p_room) * v(p_room) * (p.mic == Mic::ear ? .5 : std::min(2.6, std::sqrt(p.dist)));
  }
  double kPa(double x) const { return x > 0 ? 1.5 + (v(p_ccMax) - 1.5) * (x * 127 - 1) / 126 : 0; }
  double breath() const { return std::isnan(ccV) ? NaN : kPa(ccV); }
  // ---- 息だけモード (ウィンドシンセ)。息の CC が急に途切れたら舌で止めたとみて口の中の息を保ち、ゆっくり消えたら息で止める
  static constexpr double TH = 3 / 127.; // これより小さければ、息は止まっている
  bool wind() const { return vi(p_ctl) == 1 && !std::isnan(ccV); }
  double ago() const { return hist[(hp - 15) & 31]; } // 60 ms 前の息
  void tongueOn() { keep = kPa(ago()); keepN = 0; c->setBreath(keep); c->stop(); }
  void windStart(bool legato) { // いちばん新しい鍵盤の音を始める
    const Held& h = held[nh - 1]; const bool stopped = c->cutting() == 2; c->free(); c->setEx(1); stac = 0; if (stopped) keepN = .04 * fs; else { keepN = 0; c->setBreath(breath()); }
    const bool lg = legato && !stopped && c->sounding(); c->noteOn(h.m, h.v, lg, lg && port ? 1 : 0, !lg);
  }
  void windOff(bool top) {
    if (!top) return; if (nh) { if (ccV >= TH) windStart(true); return; }
    if (c->cutting() == 2) return; if (ago() > .25) tongueOn(); else { c->free(); c->noteOff(); }
  }
  void windCC(double was) {
    if (!nh) return; if (ccV < TH) { if (was >= TH) { if (ago() > .25 && c->sounding()) tongueOn(); else c->setBreath(0); } }
    else if (was < TH && (c->cutting() == 2 || !c->sounding())) windStart(false); else if (keepN <= 0) c->setBreath(breath());
  }
  void windStep(int n) { // 息の記録と、舌を離した直後の息のつなぎ
    for (hc += n; hc >= .004 * fs; hc -= .004 * fs) hist[hp++ & 31] = std::isnan(ccV) ? 0 : ccV;
    if (keepN > 0) { c->setBreath(std::max(breath(), keep * keepN / (.04 * fs))); if ((keepN -= n) <= 0) c->setBreath(breath()); }
  }
  // 今の吹き方 (0 スラー、1 指を滑らせる、2 タンギング、3 スタッカート、4 ダブルタンギング)。強い順に CC68、ペダル、押しているキースイッチ、最後に選んだもの、設定
  int artNow() const {
    const int base = art >= 0 ? art : vi(p_glis); if (ped) return base == 1 ? 1 : 0; if (pedal && vi(p_ped)) return vi(p_ped) == 1 ? 0 : vi(p_ped);
    if (vi(p_ks) == 1 && ksDown) { int k = ksLast; if (!(ksDown >> k & 1)) for (k = 3; k > 0 && !(ksDown >> k & 1); k--) {} return k ? k + 1 : 0; } return base;
  }
  // 吹き方だけを変える合図なら true
  bool artKey(const MidiEvent& e) {
    if (vi(p_ctl) == 1) return false;
    if (e.kind == MidiEvent::CC) { if (!artCC(e.a)) return false; const int x = (int)(e.v * 127 + .5); art = x < 43 ? 0 : x < 85 ? 2 : x < 107 ? 4 : 3; return true; }
    if ((e.kind != MidiEvent::On && e.kind != MidiEvent::Off) || e.a < KS || e.a > KS + 3 || vi(p_ks) == 2) return false; const int k = e.a - KS;
    if (e.kind == MidiEvent::Off) ksDown &= ~(1 << k); else { ksDown |= 1 << k; ksLast = k; if (vi(p_ks) == 0) art = k ? k + 1 : 0; } return true;
  }
  bool breathCC(int n) const { const int s = vi(p_cc); return s == 0 ? n == 2 || n == 11 : s == n + 2; }
  bool artCC(int n) const { return vi(p_art) == n + 1 && !breathCC(n); }
  double slide() const { return port || artNow() == 1 ? 1 : 0; }
  // 舌で区切る設定なら、重ねて弾いた音も舌をついて移る。指を滑らせるときと、CC68 (レガート) がオンの間はスラー
  void play(int m, double vel, bool legato, double sl) { const int a = artNow(); const bool cut = a >= 2 && !(legato && sl != 0); stac = cut && a > 2 ? a : 0; c->noteOn(m, vel, legato && !cut, sl, cut ? a == 4 ? 3 : 1 : 0); }
  void start(int m, double vel, bool legato) { c->free(); c->setEx(1); c->setBreath(breath()); play(m, vel, legato, legato ? slide() : 0); }
  void on(int m, double vel) {
    if (m < LO || m > HI) return; const bool legato = nh > 0; int k = 0; for (int i = 0; i < nh; i++) if (held[i].m != m) held[k++] = held[i]; nh = k; if (nh == 64) { std::memmove(held, held + 1, sizeof(Held) * 63); nh--; }
    held[nh++] = {m, vel}; if (wind()) { if (ccV >= TH) windStart(legato); return; } start(m, vel, legato);
  }
  void off(int m) { // 後着優先。押したままの音があれば戻る
    int k = 0; const bool top = nh && held[nh - 1].m == m; for (int i = 0; i < nh; i++) if (held[i].m != m) held[k++] = held[i]; if (k == nh) return; nh = k; if (wind()) return windOff(top); if (!top) return;
    if (stac) { c->stop(stac == 4 ? 3 : 1); return; } // スタッカートとダブルタンギングは、離したら舌で止める。押したままの音があっても戻らない
    if (nh) start(held[nh - 1].m, held[nh - 1].v, true); else { c->free(); c->noteOff(); }
  }
  void allOff() { nh = ksDown = 0; keepN = 0; c->free(); c->noteOff(); }
  void cc(int n, double x) {
    ccN = n; ccLast = (int)(x * 127 + .5); ccSeq++; auto wheel = [&](double b) { c->setBite(std::max(-1., std::min(1., b))); };
    if (breathCC(n)) { const double was = std::isnan(ccV) ? 0 : ccV; ccV = x; if (wind()) { windCC(was); return; } if (nh || !c->sounding() || c->waiting()) c->setBreath(breath()); }
    else if (n == 121) { ccV = NaN; port = ped = pedal = false; c->setBreath(NaN); c->setMouth(0); c->setBite(0); }
    else if (n == 65) port = x >= .5; else if (n == 68) ped = x >= .5; else if (n == 64) pedal = x >= .5 && vi(p_ctl) == 0; else if (n == 5) put(p_glT, std::floor(20 * .1 * std::pow(40., x) + .5) / 20);
    else if (n == 1) { if (vi(p_modBy) == 0) wheel((x - v(p_lip)) * 2); else put(p_vibDepth, x); } else if (n == 123 || n == 120) allOff();
  }
  void handle(const MidiEvent& e) {
    if (artKey(e)) { if (e.kind == MidiEvent::CC) { ccN = e.a; ccLast = (int)(e.v * 127 + .5); ccSeq++; } return; }
    if (e.kind == MidiEvent::On) on(e.a + tr, e.v); else if (e.kind == MidiEvent::Off) off(e.a + tr); else if (e.kind == MidiEvent::CC) cc(e.a, e.v);
    else if (vi(p_bendBy) == 0) c->setMouth(e.v); else c->setBite(e.v);
  }
  void commands() {
    uint32_t r = cr.load(std::memory_order_relaxed); const uint32_t w = cw.load(std::memory_order_acquire);
    for (; r != w; r++) { Cmd& q = cq[r % CQ]; switch (q.kind) {
      case Cmd::On: nh = 0; keepN = 0; c->free(); c->setEx(1); play(q.m, q.x, q.legato, q.y); break;
      case Cmd::Off: nh = 0; if (q.legato && stac) { c->stop(stac == 4 ? 3 : 1); break; } c->free(); c->noteOff(); break; // legato: 鍵盤を離したとき
      case Cmd::Art: art = -1; ksDown = 0; break;
      case Cmd::Mouth: c->setMouth(q.x, q.y > 0 ? q.y : 1e9); break;
      case Cmd::Bite: c->setBite(q.x); break;
      case Cmd::Breath: if (q.legato) ccV = NaN; c->setBreath(q.x); break;
      case Cmd::Reset: nh = 0; c->free(); c->noteOff(); c->reset(); rev.clear(); break;
      case Cmd::Seq: nh = 0; keepN = 0; c->play(q.seq); break; } }
    cr.store(r, std::memory_order_release);
  }
  void chunk(float* L, float* R, int n) {
    apply(); windStep(n); c->process(mono, n); const double k = 1 - std::exp(-1 / (.02 * fs)); uint32_t w = aw.load(std::memory_order_relaxed);
    for (int i = 0; i < n; i++) { vol += k * (volT - vol); wet += k * (wetT - wet); const float x = float(mono[i] * vol); float a, b; rev.process(x, a, b); L[i] = float(x + wet * a); R[i] = float(x + wet * b); aq[w++ % AQ] = x; }
    aw.store(w, std::memory_order_release);
    if ((since += n) >= 1536 && !lock.test_and_set(std::memory_order_acquire)) { since = 0; c->profile(snap.w, 160); for (int i = 0; i < 24; i++) snap.g[i] = float(c->hole(i)); snap.m = c->mouth(); snap.P = c->pressure(); snap.dp = c->drop(); snap.h = c->opening(); snap.cut = c->cutting(); snap.art = artNow();
      snap.note = c->noteNow(); snap.on = c->sounding(); snap.song = c->performing(); snap.ccN = ccN; snap.ccV = ccLast; snap.ccSeq = ccSeq; snap.seq++; lock.clear(std::memory_order_release); }
  }

public:
  Player() { for (int i = 0; i < NPARAM; i++) val[i] = PARAMS[i].def; prepare(48000); }
  // 再生していないときに呼ぶ
  void prepare(double rate) { fs = rate; c = std::make_unique<Clarinet>(rate); rev.prepare(rate); nh = 0; seen = 0; apply(); vol = volT; wet = wetT; }
  void clear() { nh = ksDown = 0; port = ped = pedal = false; art = -1; c->free(); c->noteOff(); c->setMouth(0); c->setBite(0); c->reset(); rev.clear(); }
  double rate() const { return fs; }
  // ---- どのスレッドからでも ----
  double get(int i) const { return val[i].load(std::memory_order_relaxed); }
  void set(int i, double x) { const auto& s = PARAMS[i]; if (!std::isfinite(x)) return; x = std::max(s.lo, std::min(s.hi, x)); if (s.vals) x = std::floor(x + .5); if (x != get(i)) put(i, x); }
  uint32_t version() const { return ver.load(std::memory_order_acquire); }
  void stopAll() { silence = true; }
  // ---- 音のスレッド。ev は位置の順に並んでいること ----
  void process(const MidiEvent* ev, int ne, float* L, float* R, int n) {
    if (silence.exchange(false)) { allOff(); c->setMouth(0); c->setBite(0); } commands(); int i = 0;
    for (int p = 0; p < n;) { for (int j = i; j < ne && ev[j].off <= p; j++) if (ev[j].kind != MidiEvent::Off) artKey(ev[j]); while (i < ne && ev[i].off <= p) handle(ev[i++]); // 同じ時刻なら、吹き方の切り替えを音より先に
      const int m = std::min({128, n - p, i < ne ? ev[i].off - p : n}); chunk(L + p, R + p, m); p += m; }
    while (i < ne) handle(ev[i++]);
  }
  // ---- 画面のスレッド ----
  bool send(Cmd&& q) { const uint32_t w = cw.load(std::memory_order_relaxed); if (w - cr.load(std::memory_order_acquire) >= CQ) return false; cq[w % CQ] = std::move(q); cw.store(w + 1, std::memory_order_release); return true; }
  bool snapshot(Snap& s) { for (int i = 0; i < 1000; i++) if (!lock.test_and_set(std::memory_order_acquire)) { s = snap; lock.clear(std::memory_order_release); return true; } return false; }
  // 前回の続きから、たまっている音を取り出す (スペクトル表示用)
  int audio(uint32_t& from, float* out, int max) { const uint32_t w = aw.load(std::memory_order_acquire); if (w - from > (uint32_t)max) from = w - max; int n = 0; while (from != w) out[n++] = aq[from++ % AQ]; return n; }
};

inline std::string utf8(const char16_t* p) { std::string s; for (; *p; p++) { const unsigned c = *p; if (c < 0x80) s += char(c); else if (c < 0x800) { s += char(0xC0 | c >> 6); s += char(0x80 | (c & 63)); } else { s += char(0xE0 | c >> 12); s += char(0x80 | (c >> 6 & 63)); s += char(0x80 | (c & 63)); } } return s; }
// 設定の値と文字
inline std::string paramText(int i, double x) {
  const auto& s = PARAMS[i]; if (s.vals) { const char* p = s.vals; for (int k = (int)(x + .5); k > 0; k--) p = std::strchr(p, ' ') + 1; const char* e = std::strchr(p, ' '); return e ? std::string(p, e) : p; }
  char b[32]; std::snprintf(b, sizeof b, "%.6g", x); return b;
}
inline bool paramParse(int i, const std::string& t, double& x) {
  const auto& s = PARAMS[i]; if (!s.vals) { char* e; x = std::strtod(t.c_str(), &e); return e != t.c_str() && std::isfinite(x); }
  for (int k = 0; k <= (int)s.hi; k++) if (paramText(i, k) == t) { x = k; return true; } return false;
}
inline uint32_t paramId(int i) { uint32_t h = 2166136261u; for (const char* p = PARAMS[i].key; *p; p++) h = (h ^ (uint8_t)*p) * 16777619u; return (h & 0x3fffffffu) | 0x40000000u; } // DAW の曲に残る番号。名前から作るので、設定が増えても変わらない
inline int paramIndex(const std::string& k) { for (int i = 0; i < NPARAM; i++) if (k == PARAMS[i].key) return i; return -1; }
// 画面と DAW に見せる文字
inline std::string paramShow(int i, double x) {
  const auto& s = PARAMS[i]; std::string t; auto num = [&](double v, int d, const char* u) { char b[64]; std::snprintf(b, sizeof b, "%.*f%s", d, v, u); t = b; };
  if (s.vals) { const char16_t* p = s.texts; for (int k = (int)(x + .5); k > 0 && *p; p++) if (*p == u'|') k--; std::u16string q; for (; *p && *p != u'|'; p++) q += *p; return utf8(q.c_str()); }
  switch (i) {
    case p_breath: case p_ccMax: num(x, 2, " kPa"); break; case p_vibRate: num(x, 1, " Hz"); break; case p_tone: num(x / 1000, 1, " kHz"); break; case p_stiff: num(2 + x * 2.5, 1, " 番相当"); break;
    case p_attack: case p_scoopT: case p_release: case p_finger: case p_tCut: case p_kCut: num(x * 1000, 0, " ms"); break; case p_scoop: if (x < 1) t = "なし"; else num(x / 100, 1, " 半音下から"); break; case p_bendD: num(x / 100, 1, " 半音"); break; case p_glT: case p_bendT: num(x, 2, " 秒"); break;
    case p_tip: num(x, 3, " mm"); break; case p_len: num(x, 1, " mm"); break; case p_dist: if (x < 1) num(x * 100, 0, " cm"); else num(x, 1, " m"); break; case p_baffle: if (x < -.3) { num(-x * 100, 0, "%"); t = "くぼみ " + t; } else if (x > .3) { num(x * 100, 0, "%"); t = "高め " + t; } else t = "標準"; break;
    default: num(x * 100, 0, "%"); }
  return t;
}
inline std::string saveState(const Player& p) { std::string s = "VClarinet 1\n"; for (int i = 0; i < NPARAM; i++) s += std::string(PARAMS[i].key) + " " + paramText(i, p.get(i)) + "\n"; return s; }
inline bool loadState(Player& p, const std::string& s) {
  if (s.rfind("VClarinet ", 0) != 0) return false; size_t a = s.find('\n');
  while (a != std::string::npos && a + 1 < s.size()) { const size_t b = s.find('\n', a + 1); const std::string l = s.substr(a + 1, (b == std::string::npos ? s.size() : b) - a - 1); const size_t q = l.find(' '); double x; const int i = q == std::string::npos ? -1 : paramIndex(l.substr(0, q)); if (i >= 0 && paramParse(i, l.substr(q + 1), x)) p.set(i, x); a = b; }
  return true;
}
} // namespace vcl
