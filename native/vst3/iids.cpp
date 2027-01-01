// VST3 のインターフェース番号の実体
#include "pluginterfaces/base/funknown.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivsthostapplication.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
namespace Steinberg {
DEF_CLASS_IID(IPlugView) DEF_CLASS_IID(IPlugFrame) DEF_CLASS_IID(IPlugViewContentScaleSupport)
namespace Vst {
DEF_CLASS_IID(IComponent) DEF_CLASS_IID(IAudioProcessor) DEF_CLASS_IID(IProcessContextRequirements) DEF_CLASS_IID(IEditController) DEF_CLASS_IID(IComponentHandler)
DEF_CLASS_IID(IMidiMapping) DEF_CLASS_IID(IEventList) DEF_CLASS_IID(IParameterChanges) DEF_CLASS_IID(IParamValueQueue) DEF_CLASS_IID(IHostApplication)
}
}
