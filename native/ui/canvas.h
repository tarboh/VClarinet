// 絵を描く口。ブラウザの canvas と同じ考え方で、実際に描く所 (Backend) だけを OS ごとに用意する
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
namespace vcl {
struct Color { float r = 0, g = 0, b = 0, a = 1; Color() = default; Color(double R, double G, double B, double A) : r(float(R / 255)), g(float(G / 255)), b(float(B / 255)), a(float(A)) {} Color(uint32_t h, double A = 1) : Color(h >> 16 & 255, h >> 8 & 255, h & 255, A) {} };
struct Paint { Color c; bool grad = false; double y0 = 0, y1 = 0; std::vector<std::pair<float, Color>> stops; Paint(Color k) : c(k) {} Paint(uint32_t h) : c(h) {} Paint(double a, double b, std::vector<std::pair<float, Color>> s) : grad(true), y0(a), y1(b), stops(std::move(s)) {} }; // grad = 縦のグラデーション
struct Mat { double a = 1, b = 0, c = 0, d = 1, e = 0, f = 0; };
struct Seg { char k; double p[6]; }; // M L C Z
struct Rect { double x = 0, y = 0, w = 0, h = 0; bool has(double X, double Y) const { return X >= x && X < x + w && Y >= y && Y < y + h; } };
struct Pixels { int w = 0, h = 0; std::vector<uint32_t> d; }; // BGRA (上から)
enum Align { Left, Center, Right };

struct Backend {
  virtual ~Backend() = default;
  virtual void fill(const std::vector<Seg>& s, const Paint& p, const Mat& m) = 0;
  virtual void stroke(const std::vector<Seg>& s, Color c, double w, bool round, bool dash, const Mat& m) = 0;
  virtual void clip(const Rect& r, const Mat& m) = 0; virtual void unclip() = 0;
  virtual void text(const std::string& t, double x, double y, double size, bool bold, Color c, const Mat& m) = 0; // y = 文字の下の線 (ベースライン)
  virtual double measure(const std::string& t, double size, bool bold) = 0;
  virtual void image(const Pixels& p, uint32_t version, double sx, double sy, double sw, double sh, const Rect& to, const Mat& m) = 0;
};

class Canvas {
  Backend& b; Mat m; std::vector<std::pair<Mat, int>> st; int clips = 0; std::vector<Seg> s; double cx = 0, cy = 0; bool open = false;
public:
  explicit Canvas(Backend& k) : b(k) {}
  Color ink{0xffffff}; bool round = false;
  void save() { st.push_back({m, clips}); } void restore() { while (clips > st.back().second) { b.unclip(); clips--; } m = st.back().first; st.pop_back(); }
  void apply(const Mat& n) { m = {m.a * n.a + m.c * n.b, m.b * n.a + m.d * n.b, m.a * n.c + m.c * n.d, m.b * n.c + m.d * n.d, m.a * n.e + m.c * n.f + m.e, m.b * n.e + m.d * n.f + m.f}; }
  void translate(double x, double y) { apply({1, 0, 0, 1, x, y}); } void scale(double x, double y) { apply({x, 0, 0, y, 0, 0}); } void rotate(double t) { apply({std::cos(t), std::sin(t), -std::sin(t), std::cos(t), 0, 0}); }
  void clip(const Rect& r) { b.clip(r, m); clips++; }
  void begin() { s.clear(); open = false; }
  void move(double x, double y) { s.push_back({'M', {x, y}}); cx = x; cy = y; open = true; }
  void line(double x, double y) { if (!open) { move(x, y); return; } s.push_back({'L', {x, y}}); cx = x; cy = y; }
  void curve(double a, double c, double d, double e, double x, double y) { if (!open) move(a, c); s.push_back({'C', {a, c, d, e, x, y}}); cx = x; cy = y; }
  void close() { if (open) s.push_back({'Z', {}}); open = false; }
  void arc(double x, double y, double rx, double ry, double t, double a0, double a1) { const int n = std::max(1, (int)std::ceil(std::fabs(a1 - a0) / 1.5708 - 1e-6)); const double d = (a1 - a0) / n, k = 4. / 3 * std::tan(d / 4), c = std::cos(t), z = std::sin(t); auto X = [&](double u, double v) { return x + u * rx * c - v * ry * z; }; auto Y = [&](double u, double v) { return y + u * rx * z + v * ry * c; };
    for (int i = 0; i < n; i++) { const double p = a0 + i * d, q = p + d, cp = std::cos(p), sp = std::sin(p), cq = std::cos(q), sq = std::sin(q); if (!i) line(X(cp, sp), Y(cp, sp)); curve(X(cp - k * sp, sp + k * cp), Y(cp - k * sp, sp + k * cp), X(cq + k * sq, sq - k * cq), Y(cq + k * sq, sq - k * cq), X(cq, sq), Y(cq, sq)); } }
  void ellipse(double x, double y, double rx, double ry, double t = 0) { open = false; arc(x, y, rx, ry, t, 0, 6.283185307179586); close(); }
  void rect(double x, double y, double w, double h) { move(x, y); line(x + w, y); line(x + w, y + h); line(x, y + h); close(); }
  void rrect(double x, double y, double w, double h, double r) { r = std::min(r, std::min(w, h) / 2); open = false; const double q = 1.5707963267948966; arc(x + w - r, y + r, r, r, 0, -q, 0); arc(x + w - r, y + h - r, r, r, 0, 0, q); arc(x + r, y + h - r, r, r, 0, q, 2 * q); arc(x + r, y + r, r, r, 0, 2 * q, 3 * q); close(); }
  void fill(const Paint& p) { if (!s.empty()) b.fill(s, p, m); } void stroke(Color c, double w, bool dash = false) { if (!s.empty()) b.stroke(s, c, w, round, dash, m); }
  void box(double x, double y, double w, double h, const Paint& p) { begin(); rect(x, y, w, h); fill(p); } void rbox(double x, double y, double w, double h, double r, const Paint& p) { begin(); rrect(x, y, w, h, r); fill(p); }
  // SVG と同じ書き方の道筋 (大文字の M L H V C Z だけ)。p("M", x, y, "L", ...) のように、文字と数を並べる
  template <class... A> void path(const A&... a) { std::string d; (add(d, a), ...); parse(d.c_str()); }
  double width(const std::string& t, double size, bool bold = false) { return b.measure(t, size, bold); }
  void text(const std::string& t, double x, double y, double size, Color c, Align a = Left, bool bold = false) { if (a != Left) x -= width(t, size, bold) * (a == Center ? .5 : 1); b.text(t, x, y, size, bold, c, m); }
  void image(const Pixels& p, uint32_t v, double sx, double sy, double sw, double sh, const Rect& r) { b.image(p, v, sx, sy, sw, sh, r, m); }
private:
  static void add(std::string& d, const char* t) { d += t; } static void add(std::string& d, double v) { char q[32]; std::snprintf(q, sizeof q, " %.5g ", v); d += q; }
  void parse(const char* p) { begin(); char op = 0; auto num = [&] { while (*p == ' ' || *p == ',') p++; char* e; const double v = std::strtod(p, &e); p = e == p ? p + 1 : e; return v; };
    while (*p) { while (*p == ' ' || *p == ',') p++; if (!*p) break; if (*p >= 'A' && *p <= 'Z') { op = *p++; if (op == 'Z') { close(); continue; } }
      if (op == 'M') { const double x = num(), y = num(); move(x, y); op = 'L'; } else if (op == 'L') { const double x = num(), y = num(); line(x, y); } else if (op == 'H') line(num(), cy); else if (op == 'V') line(cx, num());
      else if (op == 'C') { double v[6]; for (double& x : v) x = num(); curve(v[0], v[1], v[2], v[3], v[4], v[5]); } else break; } }
};
} // namespace vcl
