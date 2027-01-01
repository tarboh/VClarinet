// DAW なしで VClarinet.vst3 を動かす小さなホスト
//   probe <VClarinet.vst3 の DLL> [out.wav]          読み込み、設定、状態、音を確かめる
//   probe <DLL> --view <秒> [quiet|menu|play] [倍率]                  窓を開いて、演奏しながら待つ。quiet なら演奏せず、途中でホスト側から設定を変え、
//                                                    2 つ目の部品の窓を開け閉めし、最後に元の窓を開け直す
#define NOMINMAX
#include <windows.h>
#include <objbase.h>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <functional>
#include <map>
#include <string>
#include <thread>
#include <atomic>
#include <vector>
#include "../ref.h"
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/base/ipluginbase.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
using namespace Steinberg; using namespace Steinberg::Vst;
#define NOREF uint32 PLUGIN_API addRef() override { return 1; } uint32 PLUGIN_API release() override { return 1; }
#define QI(T) tresult PLUGIN_API queryInterface(const TUID iid, void** o) override { QUERY_INTERFACE(iid, o, FUnknown::iid, T) QUERY_INTERFACE(iid, o, T::iid, T) *o = nullptr; return kNoInterface; } NOREF
static int bad = 0; static void check(bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "NG  ", what); if (!ok) bad++; }
struct Mem : IBStream { std::string d; size_t p = 0; QI(IBStream)
  tresult PLUGIN_API read(void* b, int32 n, int32* r) override { const size_t k = std::min((size_t)n, d.size() - p); std::memcpy(b, d.data() + p, k); p += k; if (r) *r = (int32)k; return kResultOk; }
  tresult PLUGIN_API write(void* b, int32 n, int32* r) override { d.append((char*)b, n); if (r) *r = n; return kResultOk; } tresult PLUGIN_API seek(int64 q, int32, int64* r) override { p = (size_t)q; if (r) *r = q; return kResultOk; } tresult PLUGIN_API tell(int64* r) override { *r = p; return kResultOk; } };
struct Events : IEventList { std::vector<Event> e; QI(IEventList) int32 PLUGIN_API getEventCount() override { return (int32)e.size(); } tresult PLUGIN_API getEvent(int32 i, Event& x) override { x = e[i]; return kResultOk; } tresult PLUGIN_API addEvent(Event& x) override { e.push_back(x); return kResultOk; }
  void on(int m, float v, int off) { Event x{}; x.sampleOffset = off; x.type = Event::kNoteOnEvent; x.noteOn.pitch = (int16)m; x.noteOn.velocity = v; x.noteOn.noteId = -1; e.push_back(x); } void off(int m, int o) { Event x{}; x.sampleOffset = o; x.type = Event::kNoteOffEvent; x.noteOff.pitch = (int16)m; x.noteOff.noteId = -1; e.push_back(x); } };
struct Queue : IParamValueQueue { ParamID id = 0; std::vector<std::pair<int32, double>> p; QI(IParamValueQueue) ParamID PLUGIN_API getParameterId() override { return id; } int32 PLUGIN_API getPointCount() override { return (int32)p.size(); } tresult PLUGIN_API getPoint(int32 i, int32& o, ParamValue& v) override { o = p[i].first; v = p[i].second; return kResultTrue; } tresult PLUGIN_API addPoint(int32 o, ParamValue v, int32&) override { p.push_back({o, v}); return kResultOk; } };
struct Changes : IParameterChanges { std::vector<Queue> q; QI(IParameterChanges) int32 PLUGIN_API getParameterCount() override { return (int32)q.size(); } IParamValueQueue* PLUGIN_API getParameterData(int32 i) override { return &q[i]; } IParamValueQueue* PLUGIN_API addParameterData(const ParamID&, int32&) override { return nullptr; } void add(ParamID id, int off, double v) { Queue x; x.id = id; x.p = {{off, v}}; q.push_back(x); } };
struct Handler : IComponentHandler { int edits = 0, restarts = 0; ParamID last = 0; double val = 0; QI(IComponentHandler) tresult PLUGIN_API beginEdit(ParamID) override { return kResultOk; } tresult PLUGIN_API performEdit(ParamID i, ParamValue v) override { edits++; last = i; val = v; return kResultOk; } tresult PLUGIN_API endEdit(ParamID) override { return kResultOk; } tresult PLUGIN_API restartComponent(int32) override { restarts++; return kResultOk; } };
struct Frame : IPlugFrame { QI(IPlugFrame) tresult PLUGIN_API resizeView(IPlugView*, ViewRect*) override { return kResultOk; } };

struct Host {
  IComponent* c = nullptr; IAudioProcessor* a = nullptr; IEditController* e = nullptr; IMidiMapping* m = nullptr; Handler h; double fs = 48000; std::map<std::u16string, ParamID> ids; float L[1024], R[1024]; ProcessContext pc{};
  bool open(IPluginFactory* f) { PClassInfo i; if (f->countClasses() < 1 || f->getClassInfo(0, &i) != kResultOk) return false; std::printf("name: %s / %s\n", i.name, i.category);
    if (f->createInstance(i.cid, IComponent::iid.toTUID(), (void**)&c) != kResultOk) return false; c->initialize(nullptr); c->queryInterface(IAudioProcessor::iid.toTUID(), (void**)&a); c->queryInterface(IEditController::iid.toTUID(), (void**)&e); c->queryInterface(IMidiMapping::iid.toTUID(), (void**)&m); if (!a || !e || !m) return false; e->setComponentHandler(&h);
    for (int32 k = 0; k < e->getParameterCount(); k++) { ParameterInfo p; e->getParameterInfo(k, p); ids[std::u16string(p.title)] = p.id; } return true; }
  bool start(double rate) { fs = rate; ProcessSetup s{kRealtime, kSample32, 1024, rate}; SpeakerArrangement o = SpeakerArr::kStereo; const bool ok = a->setBusArrangements(nullptr, 0, &o, 1) == kResultTrue && a->setupProcessing(s) == kResultOk; c->activateBus(kAudio, kOutput, 0, true); c->activateBus(kEvent, kInput, 0, true); return ok && c->setActive(true) == kResultOk && a->setProcessing(true) == kResultOk; }
  void stop() { a->setProcessing(false); c->setActive(false); }
  void run(int n, Events* ev = nullptr, Changes* ch = nullptr) { float* b[2] = {L, R}; AudioBusBuffers o; o.numChannels = 2; o.channelBuffers32 = b; ProcessData d; d.processMode = kRealtime; d.symbolicSampleSize = kSample32; d.numSamples = n; d.numOutputs = 1; d.outputs = &o; d.inputEvents = ev; d.inputParameterChanges = ch; d.processContext = &pc; a->process(d); }
  void close() { e->setComponentHandler(nullptr); m->release(); e->release(); a->release(); c->terminate(); const uint32 n = c->release(); check(n == 0, "手放したあとに部品が残らない"); }
};
static double pitch(const std::vector<float>& x, size_t a, size_t b, double fs) { // 自己相関で高さを測る
  double best = 0; int bl = 0; std::vector<double> r; const int lo = int(fs / 1500), hi = int(fs / 100), n = 6000; r.resize(hi + 1); for (int l = lo; l <= hi; l++) { double s = 0, p = 0; for (int i = 0; i < n && a + i + l < b; i++) { s += double(x[a + i]) * x[a + i + l]; p += double(x[a + i + l]) * x[a + i + l]; } r[l] = s / std::sqrt(p + 1e-12); if (r[l] > best) best = r[l]; }
  for (int l = lo + 1; l < hi; l++) if (r[l] > .93 * best && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { bl = l; break; } if (!bl) return 0; const double y0 = r[bl - 1], y1 = r[bl], y2 = r[bl + 1]; return fs / (bl + .5 * (y0 - y2) / (y0 - 2 * y1 + y2)); }
static void wav(const char* f, const std::vector<float>& l, const std::vector<float>& r, int fs) { std::ofstream o(f, std::ios::binary); auto w = [&](auto v) { o.write((char*)&v, sizeof v); }; const uint32_t n = (uint32_t)l.size() * 4; o << "RIFF"; w(uint32_t(36 + n)); o << "WAVEfmt "; w(16u); w(uint16_t(1)); w(uint16_t(2)); w(uint32_t(fs)); w(uint32_t(fs * 4)); w(uint16_t(4)); w(uint16_t(16)); o << "data"; w(n); for (size_t i = 0; i < l.size(); i++) for (float v : {l[i], r[i]}) w(int16_t(std::lround(std::max(-1.f, std::min(1.f, v)) * 32767))); }

IPlugView* timed = nullptr; void CALLBACK closeNow(HWND, UINT, UINT_PTR id, DWORD) { KillTimer(nullptr, id); timed->removed(); } // メニューの中の待ち受けからも呼ばれる
double cpu() { FILETIME a, b, k, u; GetProcessTimes(GetCurrentProcess(), &a, &b, &k, &u); auto f = [](FILETIME t) { return (double(t.dwHighDateTime) * 4294967296. + t.dwLowDateTime) * 1e-7; }; return f(k) + f(u); }

int main(int argc, char** argv) {
  if (argc < 2) return 2; if (argc > 2 && !std::strcmp(argv[1], "--ref")) { vcl::refSave(argv[2], vcl::refPlay()); return 0; } SetConsoleOutputCP(CP_UTF8); HMODULE dll = LoadLibraryA(argv[1]); check(dll != nullptr, "DLL を読み込める"); if (!dll) return 1;
  if (auto f = (bool (*)())GetProcAddress(dll, "InitDll")) f(); auto get = (IPluginFactory * (PLUGIN_API*)()) GetProcAddress(dll, "GetPluginFactory"); Host h; const bool ok = get && h.open(get()); check(ok, "部品を作れる"); if (!ok) return 1;
  if (argc > 3 && !std::strcmp(argv[2], "--view")) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); OleInitialize(nullptr); IPlugView* v = h.e->createView(ViewType::kEditor); ViewRect r; if (argc > 5) { IPlugViewContentScaleSupport* k = nullptr; if (v->queryInterface(IPlugViewContentScaleSupport::iid, (void**)&k) == kResultOk) { k->setContentScaleFactor((float)atof(argv[5])); k->release(); } } v->getSize(&r); WNDCLASSW wc{}; wc.lpfnWndProc = DefWindowProcW; wc.lpszClassName = L"probe"; wc.hInstance = GetModuleHandleW(nullptr); RegisterClassW(&wc);
    RECT q{0, 0, r.getWidth(), r.getHeight()}; AdjustWindowRect(&q, WS_OVERLAPPEDWINDOW, FALSE); HWND w = CreateWindowW(L"probe", L"VClarinet probe", WS_OVERLAPPEDWINDOW | WS_VISIBLE, 40, 40, q.right - q.left, q.bottom - q.top, nullptr, nullptr, wc.hInstance, nullptr); Frame fr; v->setFrame(&fr); check(v->attached(w, kPlatformTypeHWND) == kResultOk, "窓を開ける"); h.start(48000);
    const bool menu = argc > 4 && !std::strcmp(argv[4], "menu"), quiet = menu || (argc > 4 && !std::strcmp(argv[4], "quiet")); std::atomic<bool> quit{false}; std::atomic<int> host{0}; double worst = 0; std::thread t([&] { auto next = std::chrono::steady_clock::now(); long k = 0; const int N[] = {60, 62, 64, 65, 67, 69, 71, 72}; while (!quit) { Events e; Changes ch; if (host.exchange(0)) ch.add(h.ids[u"部屋の響き"], 0, .9); const long p = k % 800; if (quiet) {} else if (p < 640 && p % 80 == 0) { const long i = p / 80; e.on(N[i], .7f, 0); if (i) e.off(N[i - 1], 10); } if (!quiet && p == 640) e.off(N[7], 0); const auto a = std::chrono::steady_clock::now(); h.run(256, &e, &ch); worst = std::max(worst, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - a).count()); k++; next += std::chrono::microseconds(5333); std::this_thread::sleep_until(next); } });
    MSG m; auto pump = [&](double end) { const auto s = std::chrono::steady_clock::now(); while (std::chrono::duration<double>(std::chrono::steady_clock::now() - s).count() < end) { while (PeekMessageW(&m, nullptr, 0, 0, PM_REMOVE)) { TranslateMessage(&m); DispatchMessageW(&m); } MsgWaitForMultipleObjects(0, nullptr, FALSE, 20, QS_ALLINPUT); } }; const double end = atof(argv[3]);
    if (menu) { timed = v; SetTimer(nullptr, 0, UINT(end * 700), closeNow); pump(end); check(v->attached(w, kPlatformTypeHWND) == kResultOk, "メニューを開いたまま閉じても、開け直せる"); pump(1); }
    else if (!quiet) { pump(1); const double c = cpu(); pump(end - 1); std::printf("cpu %.1f%% of one core\n", 100 * (cpu() - c) / (end - 1)); } else { pump(end * .6); host = 1; pump(end * .2); Host h2; check(h2.open(get()), "2 つ目の部品"); IPlugView* v2 = h2.e->createView(ViewType::kEditor); v2->attached(w, kPlatformTypeHWND); v2->removed(); check(v2->attached(w, kPlatformTypeHWND) == kResultOk, "準備の途中で閉じて開け直せる"); pump(3); v2->removed(); check(v2->release() == 0, "2 つ目の窓を閉じられる"); pump(.3); h2.close();
      v->removed(); pump(.5); check(v->attached(w, kPlatformTypeHWND) == kResultOk, "元の窓を開け直せる"); pump(end * .2 + 3); }
    quit = true; t.join(); h.stop(); std::printf("edits from UI: %d, last value %.4f, worst block %.2f ms (of 5.33)\n", h.h.edits, h.h.val, worst); v->removed(); v->setFrame(nullptr); const uint32 n = v->release(); check(n == 0, "窓を閉じられる"); DestroyWindow(w); for (int i = 0; i < 20; i++) { while (PeekMessageW(&m, nullptr, 0, 0, PM_REMOVE)) DispatchMessageW(&m); Sleep(10); } h.close(); std::printf("NG = %d\n", bad); return bad ? 1 : 0;
  }
  // 音: 実音の高さ、レートごと
  auto play = [&](double fs, int bs, const std::function<void(double, Events&, Changes&, double)>& f, double sec, std::vector<float>& l, std::vector<float>& r) { l.clear(); r.clear(); for (double t = 0; t < sec; t += bs / fs) { Events e; Changes c; f(t, e, c, bs / fs); h.run(bs, &e, &c); l.insert(l.end(), h.L, h.L + bs); r.insert(r.end(), h.R, h.R + bs); } };
  auto at = [](double t, double x, double d) { return t <= x && x < t + d; }; std::vector<float> l, r, all, alr; const int N[] = {50, 58, 67, 70, 79, 86};
  for (double fs : {44100., 48000., 96000.}) for (int bs : {64, 1024}) { check(h.start(fs), "開始"); double worst = 0; char b[128];
    for (int n : N) { play(fs, bs, [&](double t, Events& e, Changes&, double d) { if (at(t, 0, d)) e.on(n, .7f, 0); if (at(t, .8, d)) e.off(n, 0); }, 1.2, l, r); const double f = pitch(l, size_t(.45 * fs), size_t(.8 * fs), fs), want = 442 * std::pow(2., (n - 69) / 12.); worst = std::max(worst, f > 0 ? std::fabs(1200 * std::log2(f / want)) : 9999); }
    std::snprintf(b, sizeof b, "音の高さ %.0f Hz / %d: 最大のずれ %.1f セント", fs, bs, worst); check(worst < 20, b); h.stop(); }
  // 途中の音が、ブロックの切り方によらず同じ位置で始まるか
  h.start(48000); std::vector<float> x, y; play(48000, 1024, [&](double t, Events& e, Changes&, double d) { if (at(t, 0, d)) e.on(65, .7f, 700); }, .3, x, r); h.stop(); h.start(48000); play(48000, 100, [&](double t, Events& e, Changes&, double d) { if (at(t, 0, d) == false && at(t, 700 / 48000., d)) e.on(65, .7f, 0); }, .3, y, r); h.stop();
  auto onset = [](const std::vector<float>& q) { size_t i = 0; while (i < q.size() && std::fabs(q[i]) < 1e-4) i++; return (int)i; }; std::printf("onset %d / %d\n", onset(x), onset(y)); check(std::abs(onset(x) - onset(y)) < 48, "音の始まりがブロックの大きさによらない");
  // 曲風: レガート、ベンド、CC、設定の変更
  h.start(48000); ParamID bend = 0, c11 = 0; h.m->getMidiControllerAssignment(0, 0, 129, bend); h.m->getMidiControllerAssignment(0, 0, 11, c11); const ParamID rm = h.ids[u"部屋の響き"];
  play(48000, 512, [&](double t, Events& e, Changes& c, double d) { const int S[] = {60, 64, 67, 72, 76, 79, 84}; for (int i = 0; i < 7; i++) { if (at(t, i * .3, d)) { e.on(S[i], .8f, 0); if (i) e.off(S[i - 1], 200); } } if (t > 2.3 && t < 3) c.add(bend, 0, .5 - .5 * (t - 2.3) / .7); if (at(t, 3.1, d)) c.add(bend, 0, .5); if (t > 3.2 && t < 4.2) c.add(c11, 0, 1 - (t - 3.2)); if (at(t, 4.3, d)) e.off(84, 0); if (at(t, 1, d)) c.add(rm, 0, .8); }, 6, all, alr);
  double pk = 0, tail = 0, dc = 0; bool nan = false; for (size_t i = 0; i < all.size(); i++) { nan |= !std::isfinite(all[i]) || !std::isfinite(alr[i]); pk = std::max(pk, (double)std::fabs(all[i])); dc += all[i]; if (i > all.size() - 4800) tail = std::max(tail, (double)std::fabs(all[i])); } std::printf("peak %.3f tail %.2e dc %.2e\n", pk, tail, dc / all.size()); check(!nan && pk > .05 && pk < 1.5, "音の大きさがふつう"); check(tail < .003, "止めたら静かになる");
  const double hi = pitch(all, size_t(2.15 * 48000), size_t(2.4 * 48000), 48000), low = pitch(all, size_t(2.95 * 48000), size_t(3.12 * 48000), 48000); std::printf("bend %.1f -> %.1f Hz (%.0f cents)\n", hi, low, 1200 * std::log2(low / hi)); check(low < hi * .92, "ピッチベンドが効く"); check(std::fabs(h.e->getParamNormalized(rm) - .8) < 1e-6, "オートメーションが設定に入る"); h.stop(); if (argc > 2) wav(argv[2], all, alr, 48000);
  // 状態
  Mem s; h.c->getState(&s); h.e->setParamNormalized(rm, .1); s.p = 0; check(h.c->setState(&s) == kResultOk && std::fabs(h.e->getParamNormalized(rm) - .8) < 1e-6, "状態を保存して戻せる"); Mem junk; junk.d = "xxx"; check(h.c->setState(&junk) != kResultOk, "壊れた状態は断る");
  int named = 0; for (int32 k = 0; k < h.e->getParameterCount(); k++) { ParameterInfo p; h.e->getParameterInfo(k, p); String128 t; bool good = true; for (double v : {0., .5, 1.}) { good &= h.e->getParamStringByValue(p.id, v, t) == kResultOk && t[0]; } named += good; } check(named == h.e->getParameterCount() && (int)h.ids.size() == named, "すべての設定に名前と表示がある");
  // 重さ
  h.start(48000); Events e; e.on(70, .7f, 0); h.run(512, &e); double worst = 0, sum = 0; for (int i = 0; i < 1000; i++) { const auto a = std::chrono::steady_clock::now(); h.run(512); const double d = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - a).count(); worst = std::max(worst, d); sum += d; } std::printf("load %.2f%%, worst %.2f ms of 10.67\n", sum / 1000 / 10.667 * 100, worst); h.stop();
  h.close(); std::printf("NG = %d\n", bad); return bad ? 1 : 0;
}
