// Mac の描画 (Core Graphics / Core Text) と、素材・画像・メニュー。どれも macOS に最初から入っているものだけを使う
#pragma once
#import <Cocoa/Cocoa.h>
#include <CoreText/CoreText.h>
#include <ImageIO/ImageIO.h>
#include <tuple>
#include "panel.h"
namespace vcl {
template <class T> struct Cf { T p = nullptr; Cf() = default; Cf(T q) : p(q) {} Cf(Cf&& o) noexcept : p(o.p) { o.p = nullptr; } Cf& operator=(Cf&& o) noexcept { std::swap(p, o.p); return *this; } ~Cf() { if (p) CFRelease(p); } operator T() const { return p; } };
inline CGColorSpaceRef srgb() { static const CGColorSpaceRef s = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); return s; }

struct Prof { double t[6]{}; int n = 0; }; inline Prof PROF; struct Tm { int i; double a = NSProcessInfo.processInfo.systemUptime; Tm(int k) : i(k) {} ~Tm() { PROF.t[i] += NSProcessInfo.processInfo.systemUptime - a; } };
class Quartz final : public Backend { // 座標は左上が原点 (isFlipped の画面に描く)
  CGContextRef c = nullptr; Cf<CGImageRef> img; const Pixels* of = nullptr; uint32_t ver = 0;
  std::map<std::pair<double, bool>, Cf<CTFontRef>> fonts; struct Line { Cf<CTLineRef> l; double w = 0; }; std::map<std::tuple<std::string, double, bool>, Line> texts;
  struct Keep { CGContextRef c; Keep(CGContextRef k, const Mat& m) : c(k) { CGContextSaveGState(c); CGContextConcatCTM(c, CGAffineTransformMake(m.a, m.b, m.c, m.d, m.e, m.f)); } ~Keep() { CGContextRestoreGState(c); } };
  static CGRect rc(const Rect& r) { return CGRectMake(r.x, r.y, r.w, r.h); } static void num(const Color& k, CGFloat* v) { v[0] = k.r; v[1] = k.g; v[2] = k.b; v[3] = k.a; }
  void color(const Color& k) { CGFloat v[4]; num(k, v); Cf<CGColorRef> q(CGColorCreate(srgb(), v)); CGContextSetFillColorWithColor(c, q); CGContextSetStrokeColorWithColor(c, q); }
  void path(const std::vector<Seg>& s) { CGContextBeginPath(c); bool open = false; for (const Seg& q : s) { const double* p = q.p; if (q.k == 'M') { CGContextMoveToPoint(c, p[0], p[1]); open = true; } else if (!open) continue; else if (q.k == 'L') CGContextAddLineToPoint(c, p[0], p[1]); else if (q.k == 'C') CGContextAddCurveToPoint(c, p[0], p[1], p[2], p[3], p[4], p[5]); else { CGContextClosePath(c); open = false; } } }
  const Line* line(const std::string& t, double size, bool bold) {
    const auto key = std::make_tuple(t, size, bold); if (const auto i = texts.find(key); i != texts.end()) return &i->second; if (texts.size() > 800) texts.clear();
    auto& f = fonts[{size, bold}]; if (!f) f = Cf<CTFontRef>(CTFontCreateWithName(bold ? CFSTR("HiraginoSans-W6") : CFSTR("HiraginoSans-W3"), size, nullptr));
    Cf<CFStringRef> s(CFStringCreateWithBytes(nullptr, (const UInt8*)t.data(), (CFIndex)t.size(), kCFStringEncodingUTF8, false)); if (!s) return nullptr; const void *k[] = {kCTFontAttributeName, kCTForegroundColorFromContextAttributeName}, *v[] = {f.p, kCFBooleanTrue}; Cf<CFDictionaryRef> d(CFDictionaryCreate(nullptr, k, v, 2, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks)); Cf<CFMutableAttributedStringRef> a(CFAttributedStringCreateMutable(nullptr, 0)); CFAttributedStringReplaceString(a, CFRangeMake(0, 0), s); CFAttributedStringSetAttributes(a, CFRangeMake(0, CFStringGetLength(s)), d, true);
    for (CFIndex i = 0; i < CFStringGetLength(s); i++) { const UniChar u = CFStringGetCharacterAtIndex(s, i); const bool clef = u == 0xD834; if (!clef && u != 0x266D && u != 0x266F) continue; Cf<CTFontRef> g(CTFontCreateWithName(CFSTR("AppleSymbols"), size * (clef ? 1.6 : 1.1), nullptr)); const CFRange r = CFRangeMake(i, clef ? 2 : 1); CFAttributedStringSetAttribute(a, r, kCTFontAttributeName, g); // 日本語の書体の ♭ ♯ は全角の幅なので、記号の書体にする
      if (clef) { const double y = -size * .25; Cf<CFNumberRef> o(CFNumberCreate(nullptr, kCFNumberDoubleType, &y)); CFAttributedStringSetAttribute(a, r, kCTBaselineOffsetAttributeName, o); } } // ト音記号は五線に合う大きさと高さにする
    Line o; o.l = Cf<CTLineRef>(CTLineCreateWithAttributedString(a)); if (!o.l) return nullptr; o.w = CTLineGetTypographicBounds(o.l, nullptr, nullptr, nullptr); return &(texts[key] = std::move(o)); }
public:
  void begin(CGContextRef k) { c = k; } void end() { c = nullptr; if (++PROF.n % 20 == 0) { std::printf("prof fill %.2f stroke %.2f text %.2f image %.2f ms\n", PROF.t[0] * 50, PROF.t[1] * 50, PROF.t[2] * 50, PROF.t[3] * 50); for (double& x : PROF.t) x = 0; } }
  void fill(const std::vector<Seg>& s, const Paint& p, const Mat& m) override { Tm tm(0);
    Keep k(c, m); path(s); if (!p.grad) { color(p.c); CGContextFillPath(c); return; } std::vector<CGFloat> v(p.stops.size() * 4), at(p.stops.size()); for (size_t i = 0; i < at.size(); i++) { num(p.stops[i].second, &v[i * 4]); at[i] = p.stops[i].first; }
    CGContextClip(c); CGGradientRef g = CGGradientCreateWithColorComponents(srgb(), v.data(), at.data(), at.size()); CGContextDrawLinearGradient(c, g, CGPointMake(0, p.y0), CGPointMake(0, p.y1), kCGGradientDrawsBeforeStartLocation | kCGGradientDrawsAfterEndLocation); CGGradientRelease(g); }
  void stroke(const std::vector<Seg>& s, Color k, double w, bool round, bool dash, const Mat& m) override { Tm tm(1); Keep q(c, m); path(s); color(k); CGContextSetLineWidth(c, w); if (dash) { const CGFloat d[] = {w * 5 / 1.5, w * 4 / 1.5}; CGContextSetLineDash(c, 0, d, 2); } else if (round) { CGContextSetLineCap(c, kCGLineCapRound); CGContextSetLineJoin(c, kCGLineJoinRound); } CGContextStrokePath(c); }
  void clip(const Rect& r, const Mat& m) override { CGContextSaveGState(c); const auto t = CGAffineTransformMake(m.a, m.b, m.c, m.d, m.e, m.f); CGContextConcatCTM(c, t); CGContextClipToRect(c, rc(r)); CGContextConcatCTM(c, CGAffineTransformInvert(t)); } void unclip() override { CGContextRestoreGState(c); }
  void text(const std::string& t, double x, double y, double size, bool bold, Color k, const Mat& m) override { Tm tm(2); if (t.empty()) return; const Line* l = line(t, size, bold); if (!l) return; Keep q(c, m); color(k); CGContextSetTextMatrix(c, CGAffineTransformMakeScale(1, -1)); CGContextSetTextPosition(c, x, y); CTLineDraw(l->l, c); }
  double measure(const std::string& t, double size, bool bold) override { const Line* l = t.empty() ? nullptr : line(t, size, bold); return l ? l->w : 0; }
  void image(const Pixels& p, uint32_t v, double sx, double sy, double sw, double sh, const Rect& to, const Mat& m) override { Tm tm(3);
    if (p.d.empty()) return; if (!img || of != &p || ver != v || (int)CGImageGetWidth(img) != p.w || (int)CGImageGetHeight(img) != p.h) { Cf<CFDataRef> d(CFDataCreate(nullptr, (const UInt8*)p.d.data(), (CFIndex)p.d.size() * 4)); CGDataProviderRef pr = CGDataProviderCreateWithCFData(d); img = Cf<CGImageRef>(CGImageCreate((size_t)p.w, (size_t)p.h, 8, 32, (size_t)p.w * 4, srgb(), (CGBitmapInfo)kCGImageAlphaNoneSkipFirst | kCGBitmapByteOrder32Little, pr, nullptr, true, kCGRenderingIntentDefault)); CGDataProviderRelease(pr); of = &p; ver = v; } if (!img) return;
    Keep q(c, m); CGContextClipToRect(c, rc(to)); CGContextSetInterpolationQuality(c, kCGInterpolationLow); const double kx = to.w / sw, ky = to.h / sh; CGContextTranslateCTM(c, to.x - sx * kx, to.y + (p.h - sy) * ky); CGContextScaleCTM(c, 1, -1); CGContextDrawImage(c, CGRectMake(0, 0, p.w * kx, p.h * ky), img); }
};
} // namespace vcl

@interface VClarinetMenuPick : NSObject { @public NSInteger picked; } - (void)pick:(NSMenuItem*)i; @end

namespace vcl {
class MacPlatform final : public Platform {
  __weak NSView* view; NSBundle* res;
public:
  MacPlatform(NSView* v, NSBundle* b) : view(v), res(b) {}
  bool asset(const char* name, std::string& out) override { NSString* n = [NSString stringWithUTF8String:name]; NSURL* u = [res URLForResource:n.stringByDeletingPathExtension withExtension:n.pathExtension]; NSData* d = u ? [NSData dataWithContentsOfURL:u] : nil; if (!d) return false; out.assign((const char*)d.bytes, d.length); return true; }
  bool decode(const std::string& j, Pixels& o) override {
    Cf<CFDataRef> d(CFDataCreate(nullptr, (const UInt8*)j.data(), (CFIndex)j.size())); Cf<CGImageSourceRef> s(CGImageSourceCreateWithData(d, nullptr)); Cf<CGImageRef> i(s ? CGImageSourceCreateImageAtIndex(s, 0, nullptr) : nullptr); if (!i) return false; o.w = (int)CGImageGetWidth(i); o.h = (int)CGImageGetHeight(i); o.d.assign((size_t)o.w * (size_t)o.h, 0);
    Cf<CGContextRef> c(CGBitmapContextCreate(o.d.data(), (size_t)o.w, (size_t)o.h, 8, (size_t)o.w * 4, srgb(), (CGBitmapInfo)kCGImageAlphaNoneSkipFirst | kCGBitmapByteOrder32Little)); if (!c) return false; CGContextSetBlendMode(c, kCGBlendModeCopy); CGContextDrawImage(c, CGRectMake(0, 0, o.w, o.h), i); return true; }
  int menu(const std::vector<std::string>& items, int cur, const Rect& r) override { NSView* v = view; if (!v) return -1; VClarinetMenuPick* t = [VClarinetMenuPick new]; t->picked = -1; NSMenu* m = [[NSMenu alloc] initWithTitle:@""]; m.autoenablesItems = NO; for (size_t i = 0; i < items.size(); i++) { NSMenuItem* q = [[NSMenuItem alloc] initWithTitle:([NSString stringWithUTF8String:items[i].c_str()] ?: @"") action:@selector(pick:) keyEquivalent:@""]; q.target = t; q.tag = (NSInteger)i; q.state = (int)i == cur ? NSControlStateValueOn : NSControlStateValueOff; [m addItem:q]; }
    [m popUpMenuPositioningItem:nil atLocation:NSMakePoint(r.x, r.y + r.h) inView:v]; return (int)t->picked; }
  double now() override { return NSProcessInfo.processInfo.systemUptime * 1000; }
};
} // namespace vcl
