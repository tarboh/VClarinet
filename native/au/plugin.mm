// VClarinet の Audio Unit (AUv2, aumu)。Apple の AudioToolbox だけを使い、ホストとのやりとりを全部自前で持つ
#define __ASSERT_MACROS_DEFINE_VERSIONS_WITHOUT_UNDERSCORES 0
#import <Cocoa/Cocoa.h>
#include <CoreMIDI/CoreMIDI.h>
#include <atomic>
#include <mutex>
#if defined(__x86_64__)
#include <immintrin.h>
#endif
#include "core.h"
#include "view.h"

namespace {
// 一度決めたら変えない (DAW の曲に残る番号)
constexpr OSType TYPE = 'aumu', SUB = 'VClr', MANU = 'Trbh';
constexpr UInt32 VERSION = VCL_V1 << 16 | VCL_V2 << 8 | VCL_V3;
const CFStringRef STATE = CFSTR("VClarinet");
int indexOf(AudioUnitParameterID id) { for (int i = 0; i < vcl::NPARAM; i++) if (vcl::paramId(i) == id) return i; return -1; }
CFStringRef str(const std::string& s) { return CFStringCreateWithBytes(nullptr, (const UInt8*)s.data(), (CFIndex)s.size(), kCFStringEncodingUTF8, false); }

struct NoDenormals { // とても小さい数の計算で遅くなるのを防ぐ
#if defined(__x86_64__)
  unsigned s = _mm_getcsr(); NoDenormals() { _mm_setcsr(s | 0x8040); } ~NoDenormals() { _mm_setcsr(s); }
#elif defined(__aarch64__)
  uint64_t s; NoDenormals() { __asm__ volatile("mrs %0, fpcr" : "=r"(s)); __asm__ volatile("msr fpcr, %0" : : "r"(s | 1ull << 24)); } ~NoDenormals() { __asm__ volatile("msr fpcr, %0" : : "r"(s)); }
#endif
};
struct Spin { std::atomic_flag f = ATOMIC_FLAG_INIT; void lock() { while (f.test_and_set(std::memory_order_acquire)) {} } void unlock() { f.clear(std::memory_order_release); } }; // ごく短い間だけ使う

struct Unit {
  AudioComponentPlugInInterface api{}; // 先頭に置く決まり
  std::shared_ptr<vcl::Core> core = std::make_shared<vcl::Core>(); AudioUnit me = nullptr; double rate = 44100; UInt32 maxN = 1156; bool ready = false; std::atomic<bool> clear{false}; std::atomic<OSStatus> lastErr{noErr}; CFStringRef preset = CFSTR("Untitled");
  Spin evLock; vcl::MidiEvent ev[2048], now[2048]; int ne = 0; std::vector<float> own[2];
  struct Listen { AudioUnitPropertyID id; AudioUnitPropertyListenerProc f; void* u; }; std::vector<Listen> listen; std::mutex lisLock;
  struct Note { AURenderCallback f; void* u; }; Note notes[16]; int nn = 0; Spin noteLock;
  ~Unit() { CFRelease(preset); }
  void add(const vcl::MidiEvent& e) { std::lock_guard<Spin> g(evLock); if (ne < 2048) ev[ne++] = e; }
  void changed(AudioUnitPropertyID id, AudioUnitScope s = kAudioUnitScope_Global) { std::vector<Listen> l; { std::lock_guard<std::mutex> g(lisLock); l = listen; } for (auto& q : l) if (q.id == id) q.f(q.u, me, id, s, 0); }
  AudioStreamBasicDescription format() const { AudioStreamBasicDescription d{}; d.mSampleRate = rate; d.mFormatID = kAudioFormatLinearPCM; d.mFormatFlags = kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved; d.mBytesPerPacket = d.mBytesPerFrame = 4; d.mFramesPerPacket = 1; d.mChannelsPerFrame = 2; d.mBitsPerChannel = 32; return d; }
  OSStatus setRate(double r) { if (!(r >= 8000 && r <= 400000)) return kAudioUnitErr_FormatNotSupported; if (r == rate) return noErr; if (ready) return kAudioUnitErr_Initialized; rate = r; changed(kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output); changed(kAudioUnitProperty_SampleRate, kAudioUnitScope_Output); return noErr; }
};
Unit* U(void* p) { return static_cast<Unit*>(p); }

// ---- 項目 (property) ----
OSStatus info(void* self, AudioUnitPropertyID id, AudioUnitScope sc, AudioUnitElement el, UInt32* size, Boolean* wr) {
  UInt32 n = 0; bool w = false; const bool global = sc == kAudioUnitScope_Global; bool anyEl = false;
  switch (id) {
    case kAudioUnitProperty_StreamFormat: case kAudioUnitProperty_SampleRate: if (sc != kAudioUnitScope_Output && !global) return kAudioUnitErr_InvalidScope; if (el) return kAudioUnitErr_InvalidElement; n = id == kAudioUnitProperty_SampleRate ? sizeof(Float64) : sizeof(AudioStreamBasicDescription); w = true; break;
    case kAudioUnitProperty_ElementCount: if (sc > kAudioUnitScope_LayerItem) return kAudioUnitErr_InvalidScope; n = sizeof(UInt32); anyEl = true; break;
    default:
      switch (id) {
        case kAudioUnitProperty_ClassInfo: n = sizeof(CFPropertyListRef); w = true; break;
        case kAudioUnitProperty_MaximumFramesPerSlice: n = sizeof(UInt32); w = true; break;
        case kAudioUnitProperty_PresentPreset: n = sizeof(AUPreset); w = true; break;
        case kAudioUnitProperty_Latency: case kAudioUnitProperty_TailTime: n = sizeof(Float64); break;
        case kAudioUnitProperty_LastRenderError: n = sizeof(OSStatus); break;
        case kAudioUnitProperty_SupportedNumChannels: n = sizeof(AUChannelInfo); break;
        case kMusicDeviceProperty_InstrumentCount: n = sizeof(UInt32); break;
        case kAudioUnitProperty_ParameterList: n = vcl::NPARAM * sizeof(AudioUnitParameterID); break;
        case kAudioUnitProperty_ParameterInfo: n = sizeof(AudioUnitParameterInfo); anyEl = true; break;
        case kAudioUnitProperty_ParameterStringFromValue: n = sizeof(AudioUnitParameterStringFromValue); anyEl = true; break;
        case kAudioUnitProperty_ParameterValueStrings: { if (!global) return kAudioUnitErr_InvalidScope; const int i = indexOf(el); if (i < 0) return kAudioUnitErr_InvalidParameter; if (!vcl::PARAMS[i].vals) return kAudioUnitErr_InvalidProperty; n = sizeof(CFArrayRef); anyEl = true; break; }
        case kAudioUnitProperty_CocoaUI: n = sizeof(AudioUnitCocoaViewInfo); break;
        case vcl::CORE_PROPERTY: n = sizeof(std::shared_ptr<vcl::Core>); break;
        default: return kAudioUnitErr_InvalidProperty;
      }
      if (!global) return kAudioUnitErr_InvalidScope; if (el && !anyEl) return kAudioUnitErr_InvalidElement;
  }
  (void)self; if (size) *size = n; if (wr) *wr = w; return noErr;
}

OSStatus get(void* self, AudioUnitPropertyID id, AudioUnitScope sc, AudioUnitElement el, void* out, UInt32* size) {
  if (!size) return kAudio_ParamError; UInt32 n; const OSStatus e = info(self, id, sc, el, &n, nullptr); if (e) return e; if (!out) { *size = n; return noErr; } if (*size < n) return kAudioUnitErr_InvalidPropertyValue; *size = n; Unit* u = U(self); auto& pl = u->core->pl;
  auto put = [&](auto v) { *static_cast<decltype(v)*>(out) = v; return noErr; };
  switch (id) {
    case kAudioUnitProperty_StreamFormat: return put(u->format()); case kAudioUnitProperty_SampleRate: return put(Float64(u->rate));
    case kAudioUnitProperty_ElementCount: return put(UInt32(sc == kAudioUnitScope_Global || sc == kAudioUnitScope_Output));
    case kAudioUnitProperty_MaximumFramesPerSlice: return put(u->maxN); case kAudioUnitProperty_Latency: return put(Float64(0)); case kAudioUnitProperty_TailTime: return put(Float64(1.7));
    case kAudioUnitProperty_LastRenderError: return put(OSStatus(u->lastErr.exchange(noErr))); case kMusicDeviceProperty_InstrumentCount: return put(UInt32(0)); case kAudioUnitProperty_SupportedNumChannels: return put(AUChannelInfo{0, 2});
    case kAudioUnitProperty_PresentPreset: return put(AUPreset{-1, (CFStringRef)CFRetain(u->preset)});
    case kAudioUnitProperty_ParameterList: { auto* p = static_cast<AudioUnitParameterID*>(out); for (int i = 0; i < vcl::NPARAM; i++) p[i] = vcl::paramId(i); return noErr; }
    case kAudioUnitProperty_ParameterInfo: {
      const int i = indexOf(el); if (i < 0) return kAudioUnitErr_InvalidParameter; const auto& s = vcl::PARAMS[i]; AudioUnitParameterInfo f{}; f.cfNameString = str(vcl::utf8(s.name)); CFStringGetCString(f.cfNameString, f.name, sizeof f.name, kCFStringEncodingUTF8);
      f.unit = s.vals ? kAudioUnitParameterUnit_Indexed : kAudioUnitParameterUnit_Generic; f.minValue = (float)s.lo; f.maxValue = (float)s.hi; f.defaultValue = (float)s.def;
      f.flags = kAudioUnitParameterFlag_IsReadable | kAudioUnitParameterFlag_IsWritable | kAudioUnitParameterFlag_HasCFNameString | kAudioUnitParameterFlag_CFNameRelease | (s.vals ? 0 : kAudioUnitParameterFlag_IsHighResolution | kAudioUnitParameterFlag_ValuesHaveStrings); return put(f); }
    case kAudioUnitProperty_ParameterStringFromValue: { auto* q = static_cast<AudioUnitParameterStringFromValue*>(out); const int i = indexOf(q->inParamID); if (i < 0) return kAudioUnitErr_InvalidParameter; const auto& s = vcl::PARAMS[i]; q->outString = str(vcl::paramShow(i, q->inValue ? std::max(s.lo, std::min(s.hi, (double)*q->inValue)) : pl.get(i))); return noErr; }
    case kAudioUnitProperty_ParameterValueStrings: { const int i = indexOf(el); CFMutableArrayRef a = CFArrayCreateMutable(nullptr, 0, &kCFTypeArrayCallBacks); for (int k = 0; k <= (int)vcl::PARAMS[i].hi; k++) { CFStringRef t = str(vcl::paramShow(i, k)); CFArrayAppendValue(a, t); CFRelease(t); } return put((CFArrayRef)a); }
    case kAudioUnitProperty_ClassInfo: {
      CFMutableDictionaryRef d = CFDictionaryCreateMutable(nullptr, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks); auto num = [&](CFStringRef k, SInt32 v) { CFNumberRef x = CFNumberCreate(nullptr, kCFNumberSInt32Type, &v); CFDictionarySetValue(d, k, x); CFRelease(x); };
      num(CFSTR(kAUPresetVersionKey), 0); num(CFSTR(kAUPresetTypeKey), (SInt32)TYPE); num(CFSTR(kAUPresetSubtypeKey), (SInt32)SUB); num(CFSTR(kAUPresetManufacturerKey), (SInt32)MANU); CFDictionarySetValue(d, CFSTR(kAUPresetNameKey), u->preset);
      const std::string t = vcl::saveState(pl); CFDataRef b = CFDataCreate(nullptr, (const UInt8*)t.data(), (CFIndex)t.size()); CFDictionarySetValue(d, STATE, b); CFRelease(b); return put((CFPropertyListRef)d); }
    case kAudioUnitProperty_CocoaUI: { auto* v = static_cast<AudioUnitCocoaViewInfo*>(out); v->mCocoaAUViewBundleLocation = (CFURLRef)CFBridgingRetain([[NSBundle bundleForClass:vcl::viewFactory()] bundleURL]); v->mCocoaAUViewClass[0] = (CFStringRef)CFBridgingRetain(NSStringFromClass(vcl::viewFactory())); return noErr; }
    case vcl::CORE_PROPERTY: *static_cast<std::shared_ptr<vcl::Core>*>(out) = u->core; return noErr;
  }
  return kAudioUnitErr_InvalidProperty;
}

OSStatus set(void* self, AudioUnitPropertyID id, AudioUnitScope sc, AudioUnitElement el, const void* in, UInt32 size) {
  UInt32 n; Boolean w; const OSStatus e = info(self, id, sc, el, &n, &w); if (e) return e; if (!w) return kAudioUnitErr_PropertyNotWritable; if (!in) return kAudio_ParamError; if (size < n) return kAudioUnitErr_InvalidPropertyValue; Unit* u = U(self);
  switch (id) {
    case kAudioUnitProperty_StreamFormat: { const auto& f = *static_cast<const AudioStreamBasicDescription*>(in), q = u->format(); if (f.mFormatID != q.mFormatID || f.mFormatFlags != q.mFormatFlags || f.mChannelsPerFrame != 2 || f.mBitsPerChannel != 32 || f.mBytesPerFrame != 4 || f.mFramesPerPacket != 1) return kAudioUnitErr_FormatNotSupported; return u->setRate(f.mSampleRate); }
    case kAudioUnitProperty_SampleRate: return u->setRate(*static_cast<const Float64*>(in));
    case kAudioUnitProperty_MaximumFramesPerSlice: { const UInt32 v = *static_cast<const UInt32*>(in); if (v == u->maxN) return noErr; if (u->ready) return kAudioUnitErr_Initialized; if (!v || v > 1u << 20) return kAudioUnitErr_InvalidPropertyValue; u->maxN = v; u->changed(id); return noErr; }
    case kAudioUnitProperty_PresentPreset: { const auto& p = *static_cast<const AUPreset*>(in); if (p.presetNumber >= 0 || !p.presetName) return kAudioUnitErr_InvalidPropertyValue; CFStringRef q = CFStringCreateCopy(nullptr, p.presetName); CFRelease(u->preset); u->preset = q; u->changed(id); return noErr; }
    case kAudioUnitProperty_ClassInfo: {
      CFDictionaryRef d = *static_cast<const CFDictionaryRef*>(in); if (!d || CFGetTypeID(d) != CFDictionaryGetTypeID()) return kAudioUnitErr_InvalidPropertyValue; auto is = [&](CFStringRef k, OSType v) { CFTypeRef x = CFDictionaryGetValue(d, k); SInt64 q = 0; return x && CFGetTypeID(x) == CFNumberGetTypeID() && CFNumberGetValue((CFNumberRef)x, kCFNumberSInt64Type, &q) && (UInt32)q == v; };
      if (!is(CFSTR(kAUPresetTypeKey), TYPE) || !is(CFSTR(kAUPresetSubtypeKey), SUB) || !is(CFSTR(kAUPresetManufacturerKey), MANU)) return kAudioUnitErr_InvalidPropertyValue; CFTypeRef b = CFDictionaryGetValue(d, STATE); if (!b || CFGetTypeID(b) != CFDataGetTypeID()) return kAudioUnitErr_InvalidPropertyValue;
      if (!vcl::loadState(u->core->pl, std::string((const char*)CFDataGetBytePtr((CFDataRef)b), (size_t)CFDataGetLength((CFDataRef)b)))) return kAudioUnitErr_InvalidPropertyValue; CFTypeRef nm = CFDictionaryGetValue(d, CFSTR(kAUPresetNameKey)); if (nm && CFGetTypeID(nm) == CFStringGetTypeID()) { CFRetain(nm); CFRelease(u->preset); u->preset = (CFStringRef)nm; }
      u->changed(id); u->changed(kAudioUnitProperty_PresentPreset); return noErr; }
  }
  return kAudioUnitErr_InvalidProperty;
}
OSStatus addListener(void* self, AudioUnitPropertyID id, AudioUnitPropertyListenerProc f, void* u) { std::lock_guard<std::mutex> g(U(self)->lisLock); U(self)->listen.push_back({id, f, u}); return noErr; }
OSStatus removeListener2(void* self, AudioUnitPropertyID id, AudioUnitPropertyListenerProc f, void* u) { std::lock_guard<std::mutex> g(U(self)->lisLock); auto& l = U(self)->listen; for (size_t i = l.size(); i--;) if (l[i].id == id && l[i].f == f && l[i].u == u) l.erase(l.begin() + (long)i); return noErr; }
OSStatus removeListener(void* self, AudioUnitPropertyID id, AudioUnitPropertyListenerProc f) { std::lock_guard<std::mutex> g(U(self)->lisLock); auto& l = U(self)->listen; for (size_t i = l.size(); i--;) if (l[i].id == id && l[i].f == f) l.erase(l.begin() + (long)i); return noErr; }

// ---- 設定 ----
OSStatus getParam(void* self, AudioUnitParameterID id, AudioUnitScope sc, AudioUnitElement el, AudioUnitParameterValue* v) { if (sc != kAudioUnitScope_Global) return kAudioUnitErr_InvalidScope; if (el) return kAudioUnitErr_InvalidElement; const int i = indexOf(id); if (i < 0) return kAudioUnitErr_InvalidParameter; if (!v) return kAudio_ParamError; *v = (float)U(self)->core->pl.get(i); return noErr; }
OSStatus setParam(void* self, AudioUnitParameterID id, AudioUnitScope sc, AudioUnitElement el, AudioUnitParameterValue v, UInt32) { if (sc != kAudioUnitScope_Global) return kAudioUnitErr_InvalidScope; if (el) return kAudioUnitErr_InvalidElement; const int i = indexOf(id); if (i < 0) return kAudioUnitErr_InvalidParameter; U(self)->core->pl.set(i, v); return noErr; }
OSStatus schedule(void* self, const AudioUnitParameterEvent* e, UInt32 n) { for (UInt32 i = 0; i < n; i++) { const OSStatus r = setParam(self, e[i].parameter, e[i].scope, e[i].element, e[i].eventType == kParameterEvent_Immediate ? e[i].eventValues.immediate.value : e[i].eventValues.ramp.endValue, 0); if (r) return r; } return noErr; }

// ---- 音 ----
OSStatus initialize(void* self) { Unit* u = U(self); if (u->ready) return noErr; auto& pl = u->core->pl; if (pl.rate() != u->rate) pl.prepare(u->rate); pl.clear(); for (auto& b : u->own) b.assign(u->maxN, 0); { std::lock_guard<Spin> g(u->evLock); u->ne = 0; } u->clear = false; u->ready = true; return noErr; }
OSStatus uninitialize(void* self) { U(self)->ready = false; return noErr; }
OSStatus reset(void* self, AudioUnitScope, AudioUnitElement) { U(self)->clear = true; return noErr; } // 音のスレッドで行う
OSStatus addNotify(void* self, AURenderCallback f, void* p) { Unit* u = U(self); std::lock_guard<Spin> g(u->noteLock); if (u->nn == 16) return kAudio_MemFullError; u->notes[u->nn++] = {f, p}; return noErr; }
OSStatus removeNotify(void* self, AURenderCallback f, void* p) { Unit* u = U(self); std::lock_guard<Spin> g(u->noteLock); int k = 0; for (int i = 0; i < u->nn; i++) if (u->notes[i].f != f || u->notes[i].u != p) u->notes[k++] = u->notes[i]; u->nn = k; return noErr; }
OSStatus render(void* self, AudioUnitRenderActionFlags* fl, const AudioTimeStamp* ts, UInt32 bus, UInt32 n, AudioBufferList* io) {
  Unit* u = U(self); auto fail = [&](OSStatus e) { u->lastErr = e; return e; }; if (!u->ready) return fail(kAudioUnitErr_Uninitialized); if (!ts || !io) return kAudio_ParamError; if (bus) return fail(kAudioUnitErr_InvalidElement); if (n > u->maxN) return fail(kAudioUnitErr_TooManyFramesToProcess); if (io->mNumberBuffers != 2) return fail(kAudioUnitErr_FormatNotSupported);
  AudioUnitRenderActionFlags none = 0; if (!fl) fl = &none; Unit::Note ns[16]; int nn; { std::lock_guard<Spin> g(u->noteLock); nn = u->nn; std::copy(u->notes, u->notes + nn, ns); }
  for (int i = 0; i < nn; i++) { AudioUnitRenderActionFlags q = *fl | kAudioUnitRenderAction_PreRender; ns[i].f(ns[i].u, &q, ts, bus, n, io); }
  float* ch[2]; for (int c = 0; c < 2; c++) { auto& b = io->mBuffers[c]; if (!b.mData) { b.mData = u->own[c].data(); b.mNumberChannels = 1; } else if (b.mDataByteSize < n * 4) return fail(kAudio_ParamError); b.mDataByteSize = n * 4; ch[c] = static_cast<float*>(b.mData); }
  { NoDenormals nd; auto& pl = u->core->pl; int k; const bool cl = u->clear.exchange(false); { std::lock_guard<Spin> g(u->evLock); k = u->ne; std::copy(u->ev, u->ev + k, u->now); u->ne = 0; } if (cl) pl.clear();
    for (int i = 1; i < k; i++) { const auto e = u->now[i]; int j = i; for (; j > 0 && u->now[j - 1].off > e.off; j--) u->now[j] = u->now[j - 1]; u->now[j] = e; } // 同じ位置のものは元の順のまま
    pl.process(u->now, k, ch[0], ch[1], (int)n); }
  *fl &= ~(AudioUnitRenderActionFlags)kAudioUnitRenderAction_OutputIsSilence; for (int i = 0; i < nn; i++) { AudioUnitRenderActionFlags q = *fl | kAudioUnitRenderAction_PostRender; ns[i].f(ns[i].u, &q, ts, bus, n, io); } return noErr;
}

// ---- MIDI ----
OSStatus midi(void* self, UInt32 st, UInt32 a, UInt32 b, UInt32 off) {
  Unit* u = U(self); if (!u->ready) return kAudioUnitErr_Uninitialized; const int o = (int)off; a &= 127; b &= 127;
  switch (st & 0xF0) {
    case 0x90: u->add({b ? vcl::MidiEvent::On : vcl::MidiEvent::Off, o, (int)a, b / 127.}); break; case 0x80: u->add({vcl::MidiEvent::Off, o, (int)a, 0}); break;
    case 0xB0: u->add({vcl::MidiEvent::CC, o, (int)a, b / 127.}); break; case 0xE0: { const double v = ((int)(b << 7 | a) - 8192) / 8191.; u->add({vcl::MidiEvent::Bend, o, 0, std::max(-1., v)}); break; } }
  return noErr;
}
OSStatus sysex(void*, const UInt8*, UInt32) { return noErr; }
OSStatus startNote(void* self, MusicDeviceInstrumentID, MusicDeviceGroupID, NoteInstanceID* id, UInt32 off, const MusicDeviceNoteParams* p) { if (!p || p->argCount < 2) return kAudio_ParamError; const int m = std::max(0, std::min(127, (int)std::lround(p->mPitch))); if (id) *id = (NoteInstanceID)m; return midi(self, 0x90, (UInt32)m, (UInt32)std::max(1, std::min(127, (int)std::lround(p->mVelocity))), off); }
OSStatus stopNote(void* self, MusicDeviceGroupID, NoteInstanceID id, UInt32 off) { return midi(self, 0x80, id, 0, off); }

// ---- 入り口 ----
OSStatus open(void* self, AudioComponentInstance me) { U(self)->me = U(self)->core->unit = me; return noErr; }
OSStatus close(void* self) { Unit* u = U(self); u->core->unit = nullptr; delete u; return noErr; }
AudioComponentMethod lookup(SInt16 s) {
  #define M(k, f) case k: return reinterpret_cast<AudioComponentMethod>(f);
  switch (s) {
    M(kAudioUnitInitializeSelect, initialize) M(kAudioUnitUninitializeSelect, uninitialize) M(kAudioUnitGetPropertyInfoSelect, info) M(kAudioUnitGetPropertySelect, get) M(kAudioUnitSetPropertySelect, set)
    M(kAudioUnitAddPropertyListenerSelect, addListener) M(kAudioUnitRemovePropertyListenerSelect, removeListener) M(kAudioUnitRemovePropertyListenerWithUserDataSelect, removeListener2) M(kAudioUnitAddRenderNotifySelect, addNotify) M(kAudioUnitRemoveRenderNotifySelect, removeNotify)
    M(kAudioUnitGetParameterSelect, getParam) M(kAudioUnitSetParameterSelect, setParam) M(kAudioUnitScheduleParametersSelect, schedule) M(kAudioUnitRenderSelect, render) M(kAudioUnitResetSelect, reset)
    M(kMusicDeviceMIDIEventSelect, midi) M(kMusicDeviceSysExSelect, sysex) M(kMusicDeviceStartNoteSelect, startNote) M(kMusicDeviceStopNoteSelect, stopNote)
  }
  #undef M
  return nullptr;
}
} // namespace

extern "C" __attribute__((visibility("default"))) void* VClarinetAUFactory(const AudioComponentDescription* d) {
  if (!d || d->componentType != TYPE || d->componentSubType != SUB) return nullptr; Unit* u = new Unit; u->api.Open = open; u->api.Close = close; u->api.Lookup = lookup; return u;
}
