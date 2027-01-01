// Windows の窓。ホストの窓の中に子の窓を作り、Panel を Direct2D で描く
#include "../ui/win.h"
#include <windowsx.h>
#include <imm.h>
#include <atomic>
#include <memory>
#include "view.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"

using namespace Steinberg;
namespace {
constexpr wchar_t CLS[] = L"VClarinetView";
HINSTANCE self() { HMODULE m = nullptr; GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&self), &m); return m; }
struct Com { const HRESULT r = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED); ~Com() { if (SUCCEEDED(r)) CoUninitialize(); } };
struct Keep { vcl::Host& h; explicit Keep(vcl::Host& k) : h(k) { h.hold(true); } ~Keep() { h.hold(false); } };

struct Window { // 選択肢のメニューを開いている間に窓を閉じられても安全なように、共有で持つ
  Keep keep; Com com; HWND hwnd; vcl::WinPlatform os; vcl::D2D gfx; vcl::Panel panel; bool dead = false, over = false;
  Window(vcl::Host& l, HWND h) : keep(l), hwnd(h), os(self(), h), panel(l, os) {}
  void paint() { PAINTSTRUCT ps; BeginPaint(hwnd, &ps); RECT r; GetClientRect(hwnd, &r); if (gfx.ok() && r.right > 0 && r.bottom > 0 && gfx.begin(hwnd)) { panel.draw(gfx, r.right, r.bottom); if (!gfx.end()) PostMessageW(hwnd, WM_APP, 0, 0); } EndPaint(hwnd, &ps); }
};
using Ref = std::shared_ptr<Window>;

LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  Ref* ref = reinterpret_cast<Ref*>(GetWindowLongPtrW(h, GWLP_USERDATA)); if (!ref) return DefWindowProcW(h, m, w, l);
  const Ref me = *ref; auto& p = me->panel; const double x = GET_X_LPARAM(l), y = GET_Y_LPARAM(l); auto redraw = [&] { if (!me->dead) InvalidateRect(h, nullptr, FALSE); };
  switch (m) {
    case WM_TIMER: if (p.tick()) redraw(); return 0; case WM_APP: case WM_SIZE: redraw(); return 0; case WM_ERASEBKGND: return 1; case WM_PAINT: me->paint(); return 0;
    case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: SetFocus(h); SetCapture(h); p.down(x, y, false, (w & MK_SHIFT) != 0, m == WM_LBUTTONDBLCLK); redraw(); return 0;
    case WM_LBUTTONUP: p.up(); if (GetCapture() == h) ReleaseCapture(); redraw(); return 0; case WM_CAPTURECHANGED: p.up(); return 0;
    case WM_MOUSEMOVE: if (!me->over) { TRACKMOUSEEVENT t{sizeof t, TME_LEAVE, h, 0}; me->over = TrackMouseEvent(&t) != 0; } p.move(x, y, (w & MK_LBUTTON) != 0 && GetCapture() == h); return 0;
    case WM_MOUSELEAVE: me->over = false; if (GetCapture() != h) p.move(-1e6, -1e6, false); return 0;
    case WM_MOUSEWHEEL: if (p.wheel(GET_WHEEL_DELTA_WPARAM(w) / 120.)) return 0; break;
    case WM_SETCURSOR: if (LOWORD(l) == HTCLIENT) { POINT q; GetCursorPos(&q); ScreenToClient(h, &q); SetCursor(LoadCursorW(nullptr, p.hand(q.x, q.y) ? IDC_HAND : IDC_ARROW)); return TRUE; } break;
    case WM_GETDLGCODE: return DLGC_WANTARROWS | DLGC_WANTCHARS;
    case WM_KEYDOWN: case WM_KEYUP: { const bool dn = m == WM_KEYDOWN; if (dn && GetKeyState(VK_CONTROL) < 0) break; if (p.key(int(l >> 16 & 0x1ff), dn, dn && (l & 0x40000000), GetKeyState(VK_SHIFT) < 0)) return 0; PostMessageW(GetParent(h), m, w, l); return 0; } // 使わないキーは DAW へ
    case WM_KILLFOCUS: p.blur(); return 0;
  }
  return DefWindowProcW(h, m, w, l);
}

class View final : public IPlugView, public IPlugViewContentScaleSupport {
  std::atomic<int32> refs{1}; Keep keep; vcl::Host& link; Ref win; HWND hwnd = nullptr; IPlugFrame* frame = nullptr; ViewRect rc{0, 0, (int32)vcl::Panel::W0, (int32)vcl::Panel::H0};
  ~View() { shut(); }
  void shut() { if (!hwnd) return; KillTimer(hwnd, 1); win->panel.blur(); win->dead = true; SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0); DestroyWindow(hwnd); hwnd = nullptr; win.reset(); }
public:
  explicit View(vcl::Host& l) : keep(l), link(l) {}
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override { QUERY_INTERFACE(iid, obj, FUnknown::iid, IPlugView) QUERY_INTERFACE(iid, obj, IPlugView::iid, IPlugView) QUERY_INTERFACE(iid, obj, IPlugViewContentScaleSupport::iid, IPlugViewContentScaleSupport) *obj = nullptr; return kNoInterface; }
  uint32 PLUGIN_API addRef() override { return ++refs; } uint32 PLUGIN_API release() override { const int32 n = --refs; if (!n) delete this; return n; }
  tresult PLUGIN_API isPlatformTypeSupported(FIDString t) override { return t && !strcmp(t, kPlatformTypeHWND) ? kResultTrue : kResultFalse; }
  tresult PLUGIN_API attached(void* parent, FIDString t) override {
    if (hwnd || isPlatformTypeSupported(t) != kResultTrue) return kResultFalse; static const ATOM cls = [] { WNDCLASSW c{}; c.style = CS_DBLCLKS; c.lpfnWndProc = proc; c.hInstance = self(); c.lpszClassName = CLS; return RegisterClassW(&c); }(); if (!cls) return kResultFalse;
    hwnd = CreateWindowExW(0, CLS, L"", WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS, 0, 0, rc.getWidth(), rc.getHeight(), static_cast<HWND>(parent), nullptr, self(), nullptr); if (!hwnd) return kResultFalse;
    ImmAssociateContext(hwnd, nullptr); win = std::make_shared<Window>(link, hwnd); SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(&win)); SetTimer(hwnd, 1, 33, nullptr); return kResultOk; } // 日本語入力が入ったままでも PC キーで弾けるようにする
  tresult PLUGIN_API removed() override { shut(); return kResultOk; }
  tresult PLUGIN_API onWheel(float) override { return kResultFalse; } tresult PLUGIN_API onKeyDown(char16, int16, int16) override { return kResultFalse; } tresult PLUGIN_API onKeyUp(char16, int16, int16) override { return kResultFalse; }
  tresult PLUGIN_API getSize(ViewRect* r) override { if (!r) return kInvalidArgument; *r = rc; return kResultOk; }
  tresult PLUGIN_API onSize(ViewRect* r) override { if (!r) return kInvalidArgument; rc = *r; if (hwnd) SetWindowPos(hwnd, nullptr, 0, 0, rc.getWidth(), rc.getHeight(), SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOMOVE); return kResultOk; }
  tresult PLUGIN_API onFocus(TBool) override { return kResultOk; }
  tresult PLUGIN_API setFrame(IPlugFrame* f) override { frame = f; return kResultOk; }
  tresult PLUGIN_API canResize() override { return kResultTrue; }
  tresult PLUGIN_API checkSizeConstraint(ViewRect* r) override { if (!r) return kInvalidArgument; r->right = std::max(r->right, r->left + 560); r->bottom = std::max(r->bottom, r->top + 410); return kResultTrue; }
  tresult PLUGIN_API setContentScaleFactor(ScaleFactor k) override { if (!(k >= .5f && k <= 5)) return kInvalidArgument; if (!hwnd) { rc.right = int32(rc.left + vcl::Panel::W0 * k); rc.bottom = int32(rc.top + vcl::Panel::H0 * k); } return kResultOk; }
};
} // namespace
Steinberg::IPlugView* vcl::makeView(Host& l) { return new View(l); }
