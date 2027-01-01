// プラグインの窓
#pragma once
#include "../ui/panel.h"
#include "pluginterfaces/gui/iplugview.h"
namespace vcl {
struct Host : Link { virtual void hold(bool on) = 0; }; // 窓がある間、プラグインを残す
Steinberg::IPlugView* makeView(Host& host);
}
