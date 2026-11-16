# SPDX-FileCopyrightText: 2026 MSHost contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
cmake_minimum_required(VERSION 3.24)
project(MSHostAudioCapture LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
add_executable(MSHostAudioCapture main.cpp ProcessLoopbackCapture.cpp)
target_compile_definitions(MSHostAudioCapture PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX)
target_link_libraries(MSHostAudioCapture PRIVATE ole32 mmdevapi)
set_target_properties(MSHostAudioCapture PROPERTIES RUNTIME_OUTPUT_DIRECTORY_RELEASE "${CMAKE_CURRENT_SOURCE_DIR}/bin")
add_executable(MSHostToneFixture tests/ToneFixture.cpp)
target_compile_definitions(MSHostToneFixture PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX)
target_link_libraries(MSHostToneFixture PRIVATE winmm)
set_target_properties(MSHostToneFixture PROPERTIES RUNTIME_OUTPUT_DIRECTORY_RELEASE "${CMAKE_CURRENT_BINARY_DIR}/tests")
