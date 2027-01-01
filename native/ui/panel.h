// プラグインの画面。OS によらない部分 (配置、絵、操作)。描画は canvas.h、OS の機能は Platform を通す
#pragma once
#include <map>
#include <string>
#include <vector>
#include "../player.h"
#include "canvas.h"
namespace vcl {
struct Link { // 画面からプラグインへ。画面のスレッドで呼ぶ
  virtual ~Link() = default; virtual Player& player() = 0;
  virtual void begin(int param) = 0; virtual void edit(int param, double plain) = 0; virtual void end(int param) = 0; // 動かし始め、途中、終わり。ホストにも知らせる
};
struct Platform {
  virtual ~Platform() = default;
  virtual bool asset(const char* name, std::string& out) = 0;          // 埋め込んだ素材
  virtual bool decode(const std::string& jpeg, Pixels& out) = 0;
  virtual int menu(const std::vector<std::string>& items, int cur, const Rect& at) = 0; // 選ばれた番号。-1 = やめた。at は画面の座標 (ピクセル)
  virtual double now() = 0;                                             // ミリ秒
};

// 楽器の絵: 3D モデルを運指ごとに撮った画像。変わる所だけを 32 px のタイルで差し替える
class Shots {
  struct Pose { std::vector<int> t; std::vector<float> g; }; struct View { double W, H, cw, ch, S; int gw; std::string map; std::vector<std::string> names; std::vector<double> axis; std::vector<int> at; std::map<std::string, Pose> pose; };
  Platform& os; std::map<std::string, View> views; std::string cur, shown; Pixels base, atlas, buf; std::vector<int> tiles; uint32_t ver = 0; bool ok = false; double amp = 3;
  void tile(const Pixels& from, int sx, int sy, int dx, int dy); static void place(const View& d, const Rect& r, double& k, double& sx, double& sy) { k = std::max(r.w / d.W, r.h / d.H); sx = (d.W - r.w / k) / 2; sy = (d.H - r.h / k) / 2; }
public:
  explicit Shots(Platform& p); void view(const std::string& v);
  std::string pick(const Rect& r, double x, double y) const;           // 押せるキィの名前 ("名前:孔")。なければ空
  void draw(Canvas& g, const Rect& r, const std::string& key, const float* holes, const float* wave);
};

class Panel {
public:
  static constexpr double W0 = 1120, H0 = 820;
  Panel(Link& l, Platform& p);
  void draw(Backend& b, double w, double h);
  bool tick();                                                          // 約 30 分の 1 秒ごと。描き直しが要るなら true
  // 座標は窓の中のピクセル。戻り値のあるものは、使ったら true
  void down(double x, double y, bool right, bool shift, bool twice); void move(double x, double y, bool pressed); void up(); bool wheel(double notches); bool key(int scan, bool press, bool repeat, bool shift); void blur(); bool hand(double x, double y) const;
private:
  enum Kind { Button, Slider, Select, Piano, Pic }; struct Hit { Rect r; Kind k; int id; }; struct Held { int src, m; double v; };
  enum Act { Song, SongPick, Stop, Tab, ViewAll, ViewLeft, ViewRight, ViewSide, ViewBack, ViewCut, Wave, Keys, OctDown, OctUp, Preset0, Mouthpiece = Preset0 + 10 };
  Link& link; Platform& os; Shots shots; Snap s{}; int trL = 2; bool live = false, dirty = true, tab = false, waveOn = true, keysOn = true, freeHand = false; int mode = ViewAll, cur = 55, oct = 60, song = 0; double awake = 0, k = 1, ox = 0, oy = 0, mx = -1, my = -1; uint32_t ver = 0, from = 0;
  std::vector<Hit> hits; std::vector<Held> held; int drag = -1, piano = -1; std::string pressed; double bend = 0, dragX = 0; std::string sig;
  struct { double ring = .08, ck = .08, co = .1, cn = .08, wd = 0, op = 0, jw = 4, puff = 0, P = 0, b = 0, rel = 0, aim = 0, h = .25, tip = 0, hitAt = -1e9, cutAt = -1e9, stAt = -1e9, kAt = -1e9, back = 0; int tc = 0, bc = 0; } em; struct Air { double t, P; bool tongue, back; }; std::vector<Air> air; int tcL = 0, bcL = 0; double ampCut = 3;
  std::vector<float> ring, re, im, smooth, win; int ringAt = 0; std::vector<std::pair<std::string, std::vector<Event>>> songs;

  double v(int i) { return link.player().get(i); } int vi(int i) { return int(v(i) + .5); } int tr() const { return 2 + int(link.player().get(p_tube) + .5); } /* 記譜 - 実音 */ Player& pl() { return link.player(); }
  const Hit* at(double x, double y) const; void wake(double ms = 1500) { awake = std::max(awake, os.now() + ms); dirty = true; }
  void set(int i, double x) { link.begin(i); link.edit(i, x); link.end(i); } void on(int src, int m, double vel, bool shift); void off(int src); void allOff(); void startNote(int m, double vel, bool legato, double slide); void slideTo(double x, double sec); void playSong(); void act(int id, const Rect& r); void slide(int id, const Rect& r, double x);
  int noteAt(const Rect& r, double x, double y, double& vel) const; std::string poseKey(); void loadSongs();
  void button(Canvas& g, double x, double y, double w, double h, const std::string& t, int id, bool pressed = false); void select(Canvas& g, const Rect& r, const std::string& t, int id, Kind k);
  void title(Canvas& g, double x, double w, double y, const std::string& t, const std::string& val);
  void cut(Canvas& g, const Rect& r); void tip(Canvas& g, const Rect& r); void mouth(Canvas& g, const Rect& r); void airflow(Canvas& g, const Rect& r); void gauges(Canvas& g, const Rect& r); std::string words(); void keyboard(Canvas& g, const Rect& r); void staff(Canvas& g, double x, double y); void fingers(Canvas& g, double x, double y); void spectrum(Canvas& g, const Rect& r); void settings(Canvas& g);
};
} // namespace vcl
