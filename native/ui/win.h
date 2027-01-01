// Windows の描画 (Direct2D / DirectWrite) と、素材・画像・メニュー。どれも Windows に最初から入っているものだけを使う
#pragma once
#define NOMINMAX
#include <windows.h>
#include <d2d1.h>
#include <dwrite.h>
#include <wincodec.h>
#include <wrl/client.h>
#include <map>
#include <tuple>
#include "panel.h"
namespace vcl {
using Microsoft::WRL::ComPtr;
inline std::wstring wide(const std::string& s) { const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0); std::wstring w(n, 0); if (n) MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), n); return w; }

class D2D final : public Backend {
  ComPtr<ID2D1Factory> fac; ComPtr<IDWriteFactory> dw; ComPtr<ID2D1HwndRenderTarget> rt; ComPtr<ID2D1SolidColorBrush> br; ComPtr<ID2D1StrokeStyle> rnd, dsh; ComPtr<ID2D1Bitmap> bmp; const Pixels* of = nullptr; uint32_t ver = 0; int bw = 0, bh = 0;
  std::map<std::pair<double, bool>, ComPtr<IDWriteTextFormat>> formats; struct Layout { ComPtr<IDWriteTextLayout> l; float w, base; }; std::map<std::tuple<std::string, double, bool>, Layout> texts;
  static D2D1_COLOR_F col(Color c) { return {c.r, c.g, c.b, c.a}; } static D2D1_POINT_2F pt(double x, double y) { return {(float)x, (float)y}; } static D2D1_RECT_F rc(const Rect& r) { return {(float)r.x, (float)r.y, (float)(r.x + r.w), (float)(r.y + r.h)}; }
  void at(const Mat& m) { rt->SetTransform(D2D1::Matrix3x2F((float)m.a, (float)m.b, (float)m.c, (float)m.d, (float)m.e, (float)m.f)); }
  ComPtr<ID2D1PathGeometry> geo(const std::vector<Seg>& s) {
    ComPtr<ID2D1PathGeometry> g; ComPtr<ID2D1GeometrySink> k; if (FAILED(fac->CreatePathGeometry(&g)) || FAILED(g->Open(&k))) return nullptr; k->SetFillMode(D2D1_FILL_MODE_WINDING); bool open = false; auto end = [&](bool c) { if (open) k->EndFigure(c ? D2D1_FIGURE_END_CLOSED : D2D1_FIGURE_END_OPEN); open = false; };
    for (const Seg& q : s) { const double* p = q.p; if (q.k == 'M') { end(false); k->BeginFigure(pt(p[0], p[1]), D2D1_FIGURE_BEGIN_FILLED); open = true; } else if (!open) continue; else if (q.k == 'L') k->AddLine(pt(p[0], p[1])); else if (q.k == 'C') k->AddBezier({pt(p[0], p[1]), pt(p[2], p[3]), pt(p[4], p[5])}); else end(true); }
    end(false); return SUCCEEDED(k->Close()) ? g : nullptr; }
  const Layout* layout(const std::string& t, double size, bool bold) {
    const auto key = std::make_tuple(t, size, bold); if (const auto i = texts.find(key); i != texts.end()) return &i->second; if (texts.size() > 800) texts.clear();
    auto& f = formats[{size, bold}]; if (!f && FAILED(dw->CreateTextFormat(L"Yu Gothic UI", nullptr, bold ? DWRITE_FONT_WEIGHT_BOLD : DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, (float)size, L"ja-jp", &f))) return nullptr; f->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
    const std::wstring w = wide(t); Layout o{}; if (FAILED(dw->CreateTextLayout(w.c_str(), (UINT32)w.size(), f.Get(), 1e5f, 1e3f, &o.l))) return nullptr; DWRITE_TEXT_METRICS m{}; o.l->GetMetrics(&m); o.w = m.widthIncludingTrailingWhitespace; DWRITE_LINE_METRICS lm{}; UINT32 n = 0; o.l->GetLineMetrics(&lm, 1, &n); o.base = lm.baseline; return &(texts[key] = o); }
public:
  bool ok() const { return fac && dw; }
  D2D() {
    D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, fac.GetAddressOf()); DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<IUnknown**>(dw.GetAddressOf())); if (!fac) return;
    fac->CreateStrokeStyle(D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_LINE_JOIN_ROUND), nullptr, 0, &rnd); const float d[] = {5 / 1.5f, 4 / 1.5f}; fac->CreateStrokeStyle(D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_FLAT, D2D1_CAP_STYLE_FLAT, D2D1_CAP_STYLE_FLAT, D2D1_LINE_JOIN_MITER, 10, D2D1_DASH_STYLE_CUSTOM), d, 2, &dsh); }
  bool begin(HWND h) {
    RECT r; GetClientRect(h, &r); const D2D1_SIZE_U z{(UINT32)std::max(1L, r.right), (UINT32)std::max(1L, r.bottom)};
    if (!rt) { static const bool soft = GetEnvironmentVariableW(L"VCLARINET_SOFTWARE", nullptr, 0) != 0; // 検査用: グラフィックボードを使わずに描く
      const auto p = D2D1::RenderTargetProperties(soft ? D2D1_RENDER_TARGET_TYPE_SOFTWARE : D2D1_RENDER_TARGET_TYPE_DEFAULT, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_IGNORE), 96, 96); if (FAILED(fac->CreateHwndRenderTarget(p, D2D1::HwndRenderTargetProperties(h, z, D2D1_PRESENT_OPTIONS_IMMEDIATELY), &rt))) return false; if (FAILED(rt->CreateSolidColorBrush(D2D1::ColorF(0), &br))) { drop(); return false; } rt->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE); }
    else if (const auto s = rt->GetPixelSize(); s.width != z.width || s.height != z.height) if (FAILED(rt->Resize(z))) { drop(); return false; } rt->BeginDraw(); return true; }
  bool end() { if (FAILED(rt->EndDraw())) { drop(); return false; } return true; } // 失敗 = 描く先が作り直しになった
  void drop() { bmp.Reset(); of = nullptr; br.Reset(); rt.Reset(); }
  void fill(const std::vector<Seg>& s, const Paint& p, const Mat& m) override {
    const auto g = geo(s); if (!g) return; at(m); if (!p.grad) { br->SetColor(col(p.c)); rt->FillGeometry(g.Get(), br.Get()); return; } std::vector<D2D1_GRADIENT_STOP> q; for (auto& [o, c] : p.stops) q.push_back({o, col(c)});
    ComPtr<ID2D1GradientStopCollection> sc; ComPtr<ID2D1LinearGradientBrush> b; if (SUCCEEDED(rt->CreateGradientStopCollection(q.data(), (UINT32)q.size(), &sc)) && SUCCEEDED(rt->CreateLinearGradientBrush(D2D1::LinearGradientBrushProperties(pt(0, p.y0), pt(0, p.y1)), sc.Get(), &b))) rt->FillGeometry(g.Get(), b.Get()); }
  void stroke(const std::vector<Seg>& s, Color c, double w, bool round, bool dash, const Mat& m) override { const auto g = geo(s); if (!g) return; at(m); br->SetColor(col(c)); rt->DrawGeometry(g.Get(), br.Get(), (float)w, dash ? dsh.Get() : round ? rnd.Get() : nullptr); }
  void clip(const Rect& r, const Mat& m) override { at(m); rt->PushAxisAlignedClip(rc(r), D2D1_ANTIALIAS_MODE_PER_PRIMITIVE); } void unclip() override { rt->PopAxisAlignedClip(); }
  void text(const std::string& t, double x, double y, double size, bool bold, Color c, const Mat& m) override { if (t.empty()) return; const Layout* l = layout(t, size, bold); if (!l) return; at(m); br->SetColor(col(c)); rt->DrawTextLayout(pt(x, y - l->base), l->l.Get(), br.Get()); }
  double measure(const std::string& t, double size, bool bold) override { const Layout* l = t.empty() ? nullptr : layout(t, size, bold); return l ? l->w : 0; }
  void image(const Pixels& p, uint32_t v, double sx, double sy, double sw, double sh, const Rect& to, const Mat& m) override {
    if (p.d.empty()) return; if (!bmp || of != &p || bw != p.w || bh != p.h) { bmp.Reset(); if (FAILED(rt->CreateBitmap(D2D1::SizeU(p.w, p.h), p.d.data(), p.w * 4, D2D1::BitmapProperties(D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_IGNORE)), &bmp))) return; of = &p; bw = p.w; bh = p.h; ver = v; } else if (ver != v) { bmp->CopyFromMemory(nullptr, p.d.data(), p.w * 4); ver = v; }
    at(m); const Rect s{sx, sy, sw, sh}; const auto b = rc(s); rt->DrawBitmap(bmp.Get(), rc(to), 1, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR, &b); }
};

class WinPlatform final : public Platform {
  HINSTANCE inst; HWND hwnd; LARGE_INTEGER fq;
public:
  WinPlatform(HINSTANCE i, HWND h) : inst(i), hwnd(h) { QueryPerformanceFrequency(&fq); }
  bool asset(const char* name, std::string& out) override { std::wstring n = wide(name); for (auto& c : n) c = c == L'.' ? L'_' : (wchar_t)towupper(c); const HRSRC r = FindResourceW(inst, n.c_str(), RT_RCDATA); const HGLOBAL g = r ? LoadResource(inst, r) : nullptr; const void* p = g ? LockResource(g) : nullptr; if (!p) return false; out.assign(static_cast<const char*>(p), SizeofResource(inst, r)); return true; }
  bool decode(const std::string& j, Pixels& o) override {
    ComPtr<IWICImagingFactory> f; ComPtr<IWICStream> s; ComPtr<IWICBitmapDecoder> d; ComPtr<IWICBitmapFrameDecode> fr; ComPtr<IWICFormatConverter> c; UINT w = 0, h = 0; if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&f))) || FAILED(f->CreateStream(&s)) || FAILED(s->InitializeFromMemory((BYTE*)j.data(), (DWORD)j.size())) || FAILED(f->CreateDecoderFromStream(s.Get(), nullptr, WICDecodeMetadataCacheOnLoad, &d)) || FAILED(d->GetFrame(0, &fr)) || FAILED(f->CreateFormatConverter(&c)) || FAILED(c->Initialize(fr.Get(), GUID_WICPixelFormat32bppBGR, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom)) || FAILED(c->GetSize(&w, &h))) return false;
    o.w = (int)w; o.h = (int)h; o.d.resize(size_t(w) * h); return SUCCEEDED(c->CopyPixels(nullptr, w * 4, (UINT)o.d.size() * 4, (BYTE*)o.d.data())); }
  int menu(const std::vector<std::string>& items, int cur, const Rect& r) override { const HMENU m = CreatePopupMenu(); if (!m) return -1; for (size_t i = 0; i < items.size(); i++) AppendMenuW(m, MF_STRING | ((int)i == cur ? MF_CHECKED : 0), i + 1, wide(items[i]).c_str()); POINT p{(LONG)r.x, (LONG)(r.y + r.h)}; ClientToScreen(hwnd, &p); const int c = TrackPopupMenu(m, TPM_RETURNCMD | TPM_NONOTIFY | TPM_LEFTALIGN | TPM_TOPALIGN, p.x, p.y, 0, hwnd, nullptr); DestroyMenu(m); return c - 1; }
  double now() override { LARGE_INTEGER t; QueryPerformanceCounter(&t); return t.QuadPart * 1000. / fq.QuadPart; }
};
} // namespace vcl
