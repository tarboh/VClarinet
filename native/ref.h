// 検査用: 決まった短い演奏を Player だけで鳴らす。OS やプラグインの規格が変わっても同じ音になるかを比べる
#pragma once
#include <fstream>
#include "player.h"
namespace vcl {
struct RefNote { int block; int off; int status, a, b; }; // MIDI のまま。1 ブロック = 512 サンプル、48 kHz
inline std::vector<RefNote> refNotes() {
  std::vector<RefNote> r; const int S[] = {60, 64, 67, 72, 76, 79, 84}; for (int i = 0; i < 7; i++) { r.push_back({i * 28, 0, 0x90, S[i], 100}); if (i) r.push_back({i * 28, 200, 0x80, S[i - 1], 0}); }
  for (int i = 0; i <= 64; i++) { const int v = 8192 - i * 128; r.push_back({215 + i, 0, 0xE0, v & 127, v >> 7}); } r.push_back({290, 0, 0xE0, 0, 64}); for (int i = 0; i < 90; i++) r.push_back({300 + i, 0, 0xB0, 11, 127 - i}); r.push_back({400, 100, 0x80, 84, 0}); return r;
}
constexpr int REF_BLOCKS = 560;
inline MidiEvent refEvent(const RefNote& n) { if (n.status == 0x90) return {MidiEvent::On, n.off, n.a, n.b / 127.}; if (n.status == 0x80) return {MidiEvent::Off, n.off, n.a, 0}; if (n.status == 0xB0) return {MidiEvent::CC, n.off, n.a, n.b / 127.}; return {MidiEvent::Bend, n.off, 0, std::max(-1., ((n.b << 7 | n.a) - 8192) / 8191.)}; }
inline std::vector<float> refPlay() { // 左右を交互に
  auto p = std::make_unique<Player>(); p->prepare(48000); p->clear(); const auto ns = refNotes(); std::vector<float> o; float L[512], R[512];
  for (int b = 0; b < REF_BLOCKS; b++) { std::vector<MidiEvent> e; for (auto& n : ns) if (n.block == b) e.push_back(refEvent(n)); std::stable_sort(e.begin(), e.end(), [](auto& x, auto& y) { return x.off < y.off; }); p->process(e.data(), (int)e.size(), L, R, 512); for (int i = 0; i < 512; i++) { o.push_back(L[i]); o.push_back(R[i]); } } return o;
}
inline void refSave(const char* f, const std::vector<float>& v) { std::ofstream(f, std::ios::binary).write((const char*)v.data(), (std::streamsize)(v.size() * 4)); }
} // namespace vcl
