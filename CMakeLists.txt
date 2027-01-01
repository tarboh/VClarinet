# VClarinet のプラグイン (今は Windows の VST3)
#   cmake -S . -B build -A x64
#   cmake --build build --config Release
# できるもの: build/VClarinet.vst3 (フォルダごと VST3 の置き場へ)。使う部品は Windows に最初から入っているものだけ
cmake_minimum_required(VERSION 3.21)
project(VClarinet VERSION 0.2.0 LANGUAGES CXX RC)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>") # 追加の部品を入れなくても動くように、C++ の部品を中に含める
if(NOT WIN32)
  message(FATAL_ERROR "今のところ Windows だけに対応しています")
endif()
set(PI third_party/vst3/pluginterfaces/base/coreiids.cpp third_party/vst3/pluginterfaces/base/funknown.cpp native/vst3/iids.cpp)
set(OUT "${CMAKE_BINARY_DIR}/VClarinet.vst3/Contents")
add_library(vclarinet_vst3 MODULE native/vst3/plugin.cpp ${PI} native/vst3/view_win.cpp native/ui/panel.cpp native/vst3/plugin.rc)
target_include_directories(vclarinet_vst3 PRIVATE third_party/vst3)
target_compile_definitions(vclarinet_vst3 PRIVATE VCL_VERSION="${PROJECT_VERSION}" VCL_V1=${PROJECT_VERSION_MAJOR} VCL_V2=${PROJECT_VERSION_MINOR} VCL_V3=${PROJECT_VERSION_PATCH} UNICODE _UNICODE)
file(GLOB ASSETS CONFIGURE_DEPENDS native/assets/*)
set_source_files_properties(native/vst3/plugin.rc PROPERTIES OBJECT_DEPENDS "${ASSETS}")
set_source_files_properties(${PI} PROPERTIES COMPILE_DEFINITIONS _CRT_SECURE_NO_WARNINGS)
target_compile_options(vclarinet_vst3 PRIVATE $<$<COMPILE_LANGUAGE:CXX>:/utf-8 /W3 /EHsc>)
target_link_libraries(vclarinet_vst3 PRIVATE d2d1 dwrite windowscodecs imm32 ole32 user32)
set_target_properties(vclarinet_vst3 PROPERTIES OUTPUT_NAME VClarinet SUFFIX .vst3 LIBRARY_OUTPUT_DIRECTORY "$<1:${OUT}/x86_64-win>" PDB_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/pdb")
add_custom_command(TARGET vclarinet_vst3 POST_BUILD COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}/Resources" COMMAND ${CMAKE_COMMAND} -E copy "${CMAKE_SOURCE_DIR}/LICENSE" "${OUT}/Resources"
  COMMAND ${CMAKE_COMMAND} -E copy "${CMAKE_SOURCE_DIR}/third_party/vst3/LICENSE.txt" "${OUT}/Resources/LICENSE-vst3.txt")

# DAW なしで読み込んで確かめる道具
add_executable(probe native/vst3/probe.cpp ${PI})
target_include_directories(probe PRIVATE third_party/vst3 native)
target_compile_options(probe PRIVATE /utf-8 /W3 /EHsc)
target_link_libraries(probe PRIVATE user32 ole32)
