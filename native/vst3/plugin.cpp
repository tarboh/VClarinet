// VClarinet の VST3。Steinberg の SDK のうち、インターフェースの定義 (pluginterfaces, MIT) だけを使う
// 音と設定と画面の口を 1 つの部品 (Plugin) が全部持つ
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#if defined(_M_X64) || defined(__x86_64__)
#include <immintrin.h>
#endif
#include "../player.h"
#include "view.h"
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/base/ipluginbase.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstunits.h"

#ifndef VCL_VERSION
#define VCL_VERSION "0.0.0"
#endif

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace {
// 一度決めたら変えない (曲のファイルに残る番号)
const FUID CID(0x5B1E7C42, 0x9A3D4F06, 0xB2C81D57, 0xE46F0A93);

constexpr ParamID MIDI0 = 1000; constexpr int NMIDI = 130; // CC 0-127, 128 = アフタータッチ, 129 = ピッチベンド
ParamID idOf(int i) { uint32 h = 2166136261u; for (const char* p = vcl::PARAMS[i].key; *p; p++) h = (h ^ (uint8)*p) * 16777619u; return (h & 0x3fffffffu) | 0x40000000u; } // 名前から作るので、設定が増えても変わらない
int indexOf(ParamID id) { for (int i = 0; i < vcl::NPARAM; i++) if (idOf(i) == id) return i; return -1; }
double plainOf(int i, double n) { const auto& s = vcl::PARAMS[i]; const double x = s.lo + (s.hi - s.lo) * std::max(0., std::min(1., n)); return s.vals ? std::floor(x + .5) : x; }
double normOf(int i, double x) { const auto& s = vcl::PARAMS[i]; return std::max(0., std::min(1., (x - s.lo) / (s.hi - s.lo))); }
void copy16(char16* d, const char16_t* s, int n = 128) { int i = 0; for (; s[i] && i < n - 1; i++) d[i] = s[i]; d[i] = 0; }

struct NoDenormals { // とても小さい数の計算で遅くなるのを防ぐ
#if defined(_M_X64) || defined(__x86_64__)
  unsigned s = _mm_getcsr(); NoDenormals() { _mm_setcsr(s | 0x8040); } ~NoDenormals() { _mm_setcsr(s); }
#endif
};

class Plugin final : public IComponent, public IAudioProcessor, public IEditController, public IMidiMapping, public IProcessContextRequirements, public vcl::Host {
  std::atomic<int32> refs{1}; IComponentHandler* handler = nullptr; vcl::Player pl; std::atomic<double> midi[NMIDI]; vcl::MidiEvent ev[2048]; bool active = false;
  ~Plugin() { if (handler) handler->release(); }
public:
  Plugin() { for (int i = 0; i < NMIDI; i++) midi[i] = i == 129 ? .5 : 0; }
  // ---- 数え上げと型の問い合わせ ----
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    QUERY_INTERFACE(iid, obj, FUnknown::iid, IComponent) QUERY_INTERFACE(iid, obj, IPluginBase::iid, IComponent) QUERY_INTERFACE(iid, obj, IComponent::iid, IComponent)
    QUERY_INTERFACE(iid, obj, IAudioProcessor::iid, IAudioProcessor) QUERY_INTERFACE(iid, obj, IEditController::iid, IEditController) QUERY_INTERFACE(iid, obj, IMidiMapping::iid, IMidiMapping) QUERY_INTERFACE(iid, obj, IProcessContextRequirements::iid, IProcessContextRequirements)
    *obj = nullptr; return kNoInterface;
  }
  uint32 PLUGIN_API addRef() override { return ++refs; }
  uint32 PLUGIN_API release() override { const int32 n = --refs; if (n == 0) delete this; return n; }
  tresult PLUGIN_API initialize(FUnknown*) override { return kResultOk; }
  tresult PLUGIN_API terminate() override { if (handler) { handler->release(); handler = nullptr; } return kResultOk; }
  // ---- 口 ----
  tresult PLUGIN_API getControllerClassId(TUID) override { return kNotImplemented; }
  tresult PLUGIN_API setIoMode(IoMode) override { return kNotImplemented; }
  int32 PLUGIN_API getBusCount(MediaType t, BusDirection d) override { return (t == kAudio && d == kOutput) || (t == kEvent && d == kInput) ? 1 : 0; }
  tresult PLUGIN_API getBusInfo(MediaType t, BusDirection d, int32 i, BusInfo& b) override {
    if (i != 0 || !getBusCount(t, d)) return kInvalidArgument; b.mediaType = t; b.direction = d; b.busType = kMain; b.flags = BusInfo::kDefaultActive; b.channelCount = t == kAudio ? 2 : 16; copy16(b.name, t == kAudio ? u"Output" : u"MIDI In"); return kResultOk; }
  tresult PLUGIN_API getRoutingInfo(RoutingInfo&, RoutingInfo&) override { return kNotImplemented; }
  tresult PLUGIN_API activateBus(MediaType t, BusDirection d, int32 i, TBool) override { return i == 0 && getBusCount(t, d) ? kResultOk : kInvalidArgument; }
  tresult PLUGIN_API setActive(TBool s) override { if (s && !active) pl.clear(); active = s != 0; return kResultOk; }
  tresult PLUGIN_API setBusArrangements(SpeakerArrangement*, int32 ni, SpeakerArrangement* o, int32 no) override { return ni == 0 && no == 1 && o[0] == SpeakerArr::kStereo ? kResultTrue : kResultFalse; }
  tresult PLUGIN_API getBusArrangement(BusDirection d, int32 i, SpeakerArrangement& a) override { if (d != kOutput || i != 0) return kInvalidArgument; a = SpeakerArr::kStereo; return kResultOk; }
  tresult PLUGIN_API canProcessSampleSize(int32 s) override { return s == kSample32 ? kResultTrue : kResultFalse; }
  uint32 PLUGIN_API getLatencySamples() override { return 0; }
  uint32 PLUGIN_API getTailSamples() override { return uint32(pl.rate() * 1.7); }
  uint32 PLUGIN_API getProcessContextRequirements() override { return 0; }
  tresult PLUGIN_API setupProcessing(ProcessSetup& s) override { if (s.symbolicSampleSize != kSample32 || !(s.sampleRate >= 8000 && s.sampleRate <= 400000)) return kResultFalse; if (s.sampleRate != pl.rate()) pl.prepare(s.sampleRate); return kResultOk; }
  tresult PLUGIN_API setProcessing(TBool s) override { if (!s) pl.stopAll(); return kResultOk; }
  tresult PLUGIN_API process(ProcessData& d) override {
    NoDenormals nd; int n = 0; auto add = [&](const vcl::MidiEvent& e) { if (n < 2048) ev[n++] = e; };
    if (d.inputParameterChanges) for (int32 q = 0, nq = d.inputParameterChanges->getParameterCount(); q < nq; q++) {
      IParamValueQueue* w = d.inputParameterChanges->getParameterData(q); if (!w) continue; const ParamID id = w->getParameterId(); const int32 np = w->getPointCount(); int32 off; ParamValue v;
      if (id >= MIDI0 && id < MIDI0 + NMIDI) { const int k = int(id - MIDI0); for (int32 i = 0; i < np; i++) if (w->getPoint(i, off, v) == kResultTrue) { midi[k] = v; if (k == 129) add({vcl::MidiEvent::Bend, off, 0, v * 2 - 1}); else if (k < 128) add({vcl::MidiEvent::CC, off, k, v}); } }
      else if (const int i = indexOf(id); i >= 0 && np > 0 && w->getPoint(np - 1, off, v) == kResultTrue) pl.set(i, plainOf(i, v)); }
    if (d.inputEvents) for (int32 i = 0, ne = d.inputEvents->getEventCount(); i < ne; i++) { Event e; if (d.inputEvents->getEvent(i, e) != kResultOk) continue;
      if (e.type == Event::kNoteOnEvent) add({e.noteOn.velocity > 0 ? vcl::MidiEvent::On : vcl::MidiEvent::Off, e.sampleOffset, e.noteOn.pitch, e.noteOn.velocity}); else if (e.type == Event::kNoteOffEvent) add({vcl::MidiEvent::Off, e.sampleOffset, e.noteOff.pitch, 0}); }
    for (int i = 1; i < n; i++) { const auto e = ev[i]; int j = i; for (; j > 0 && ev[j - 1].off > e.off; j--) ev[j] = ev[j - 1]; ev[j] = e; } // 同じ位置のものは元の順のまま
    if (d.numSamples <= 0 || d.numOutputs < 1 || !d.outputs || d.outputs[0].numChannels < 2 || !d.outputs[0].channelBuffers32) { float t[2]; pl.process(ev, n, t, t + 1, 0); return kResultOk; }
    pl.process(ev, n, d.outputs[0].channelBuffers32[0], d.outputs[0].channelBuffers32[1], d.numSamples); d.outputs[0].silenceFlags = 0; return kResultOk;
  }
  // ---- 状態 (IComponent と IEditController で同じもの) ----
  tresult PLUGIN_API setState(IBStream* s) override {
    if (!s) return kInvalidArgument; std::string t; char b[1024]; int32 n = 0; while (t.size() < 65536 && s->read(b, sizeof b, &n) == kResultOk && n > 0) t.append(b, n);
    if (!vcl::loadState(pl, t)) return kResultFalse; if (handler) handler->restartComponent(kParamValuesChanged); return kResultOk;
  }
  tresult PLUGIN_API getState(IBStream* s) override { if (!s) return kInvalidArgument; std::string t = vcl::saveState(pl); int32 n = 0; return s->write(t.data(), (int32)t.size(), &n) == kResultOk && n == (int32)t.size() ? kResultOk : kResultFalse; }
  tresult PLUGIN_API setComponentState(IBStream*) override { return kResultOk; } // 同じ部品なので、もう読んである
  // ---- 設定 ----
  int32 PLUGIN_API getParameterCount() override { return vcl::NPARAM + NMIDI; }
  tresult PLUGIN_API getParameterInfo(int32 i, ParameterInfo& f) override {
    if (i < 0 || i >= getParameterCount()) return kInvalidArgument; std::memset(&f, 0, sizeof f); f.unitId = kRootUnitId;
    if (i < vcl::NPARAM) { const auto& s = vcl::PARAMS[i]; f.id = idOf(i); copy16(f.title, s.name); copy16(f.shortTitle, s.name); f.stepCount = s.vals ? int32(s.hi) : 0; f.defaultNormalizedValue = normOf(i, s.def); f.flags = ParameterInfo::kCanAutomate | (s.vals ? ParameterInfo::kIsList : 0); return kResultOk; }
    i -= vcl::NPARAM; f.id = MIDI0 + i; std::u16string t = i == 129 ? u"MIDI Pitch Bend" : i == 128 ? u"MIDI Aftertouch" : u"MIDI CC "; if (i < 128) for (char c : std::to_string(i)) t += char16_t(c); copy16(f.title, t.c_str()); copy16(f.shortTitle, t.c_str()); f.defaultNormalizedValue = i == 129 ? .5 : 0; f.flags = ParameterInfo::kIsHidden; return kResultOk;
  }
  tresult PLUGIN_API getParamStringByValue(ParamID id, ParamValue v, String128 o) override {
    const int i = indexOf(id); std::string t; char b[32];
    if (i >= 0) t = vcl::paramShow(i, plainOf(i, v)); else if (id >= MIDI0 && id < MIDI0 + NMIDI) { std::snprintf(b, sizeof b, id == MIDI0 + 129 ? "%.2f" : "%.0f", id == MIDI0 + 129 ? v * 2 - 1 : v * 127); t = b; } else return kInvalidArgument;
    int n = 0; for (size_t k = 0; k < t.size() && n < 127;) { const unsigned c = (uint8)t[k]; if (c < 0x80) { o[n++] = char16(c); k++; } else if (c < 0xE0) { o[n++] = char16((c & 31) << 6 | (t[k + 1] & 63)); k += 2; } else { o[n++] = char16((c & 15) << 12 | (t[k + 1] & 63) << 6 | (t[k + 2] & 63)); k += 3; } } o[n] = 0; return kResultOk;
  }
  tresult PLUGIN_API getParamValueByString(ParamID, TChar*, ParamValue&) override { return kNotImplemented; }
  ParamValue PLUGIN_API normalizedParamToPlain(ParamID id, ParamValue v) override { const int i = indexOf(id); return i < 0 ? v : plainOf(i, v); }
  ParamValue PLUGIN_API plainParamToNormalized(ParamID id, ParamValue v) override { const int i = indexOf(id); return i < 0 ? v : normOf(i, v); }
  ParamValue PLUGIN_API getParamNormalized(ParamID id) override { const int i = indexOf(id); return i >= 0 ? normOf(i, pl.get(i)) : id >= MIDI0 && id < MIDI0 + NMIDI ? midi[id - MIDI0].load() : 0; }
  tresult PLUGIN_API setParamNormalized(ParamID id, ParamValue v) override { const int i = indexOf(id); if (i >= 0) pl.set(i, plainOf(i, v)); else if (id >= MIDI0 && id < MIDI0 + NMIDI) midi[id - MIDI0] = v; else return kInvalidArgument; return kResultOk; }
  tresult PLUGIN_API setComponentHandler(IComponentHandler* h) override { if (h) h->addRef(); if (handler) handler->release(); handler = h; return kResultOk; }
  IPlugView* PLUGIN_API createView(FIDString name) override { return name && !std::strcmp(name, ViewType::kEditor) ? vcl::makeView(*this) : nullptr; }
  tresult PLUGIN_API getMidiControllerAssignment(int32 bus, int16, CtrlNumber n, ParamID& id) override { if (bus != 0 || n < 0 || n >= NMIDI) return kResultFalse; id = MIDI0 + n; return kResultTrue; }
  // ---- 窓から ----
  vcl::Player& player() override { return pl; }
  void begin(int i) override { if (handler) handler->beginEdit(idOf(i)); }
  void edit(int i, double x) override { pl.set(i, x); if (handler) handler->performEdit(idOf(i), normOf(i, pl.get(i))); }
  void end(int i) override { if (handler) handler->endEdit(idOf(i)); }
  void hold(bool on) override { if (on) addRef(); else release(); }
};

class Factory final : public IPluginFactory3 {
public:
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    QUERY_INTERFACE(iid, obj, FUnknown::iid, IPluginFactory3) QUERY_INTERFACE(iid, obj, IPluginFactory::iid, IPluginFactory3) QUERY_INTERFACE(iid, obj, IPluginFactory2::iid, IPluginFactory3) QUERY_INTERFACE(iid, obj, IPluginFactory3::iid, IPluginFactory3) *obj = nullptr; return kNoInterface; }
  uint32 PLUGIN_API addRef() override { return 1; } uint32 PLUGIN_API release() override { return 1; }
  tresult PLUGIN_API getFactoryInfo(PFactoryInfo* f) override { *f = PFactoryInfo("tarboh", "https://github.com/tarboh/VClarinet", "", PFactoryInfo::kUnicode); return kResultOk; }
  int32 PLUGIN_API countClasses() override { return 1; }
  tresult PLUGIN_API getClassInfo(int32 i, PClassInfo* c) override { if (i) return kInvalidArgument; *c = PClassInfo(CID.toTUID(), PClassInfo::kManyInstances, kVstAudioEffectClass, "VClarinet"); return kResultOk; }
  tresult PLUGIN_API getClassInfo2(int32 i, PClassInfo2* c) override { if (i) return kInvalidArgument; *c = PClassInfo2(CID.toTUID(), PClassInfo::kManyInstances, kVstAudioEffectClass, "VClarinet", 0, PlugType::kInstrument, "tarboh", VCL_VERSION, kVstVersionString); return kResultOk; }
  tresult PLUGIN_API getClassInfoUnicode(int32 i, PClassInfoW* c) override { PClassInfo2 a; if (getClassInfo2(i, &a) != kResultOk) return kInvalidArgument; c->fromAscii(a); return kResultOk; }
  tresult PLUGIN_API setHostContext(FUnknown*) override { return kResultOk; }
  tresult PLUGIN_API createInstance(FIDString cid, FIDString iid, void** obj) override { *obj = nullptr; if (!FUnknownPrivate::iidEqual(cid, CID.toTUID())) return kNoInterface; Plugin* p = new Plugin; const tresult r = p->queryInterface(iid, obj); p->release(); return r; }
} factory;
} // namespace

extern "C" {
SMTG_EXPORT_SYMBOL IPluginFactory* PLUGIN_API GetPluginFactory() { return &factory; }
#ifdef _WIN32
__declspec(dllexport) bool InitDll() { return true; }
__declspec(dllexport) bool ExitDll() { return true; }
#endif
}
