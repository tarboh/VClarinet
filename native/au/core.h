// AU の本体と画面が共有するもの。ホストが画面より先に本体を閉じても、画面が持っている間は残る
#pragma once
#include <AudioToolbox/AudioToolbox.h>
#include <unistd.h>
#include <memory>
#include "../ui/panel.h"
namespace vcl {
constexpr AudioUnitPropertyID CORE_PROPERTY = 64120; // 画面が本体を受け取るための、この AU だけの口
struct Core;
struct CoreRef { int64_t pid; Core* core; }; // ホストが本体を別のプロセスで動かすことがあるので、同じプロセスのときだけ使えるように番号を添える
struct Core final : Link, std::enable_shared_from_this<Core> {
  Player pl; AudioUnit unit = nullptr; // unit は本体を閉じると空になる。画面のスレッドだけで触る
  Player& player() override { return pl; }
  void tell(AudioUnitEventType t, int i) { if (!unit) return; AudioUnitEvent e{}; e.mEventType = t; e.mArgument.mParameter = {unit, paramId(i), kAudioUnitScope_Global, 0}; AUEventListenerNotify(nullptr, nullptr, &e); }
  void begin(int i) override { tell(kAudioUnitEvent_BeginParameterChangeGesture, i); }
  void edit(int i, double x) override { pl.set(i, x); tell(kAudioUnitEvent_ParameterValueChange, i); }
  void end(int i) override { tell(kAudioUnitEvent_EndParameterChangeGesture, i); }
};
} // namespace vcl
