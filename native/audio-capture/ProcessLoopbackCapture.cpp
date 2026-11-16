// SPDX-FileCopyrightText: 2026 MSHost contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
#include "ProcessLoopbackCapture.h"
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <tlhelp32.h>
#include <wrl.h>
#include <vector>
#include <iostream>
#include <winternl.h>

using namespace Microsoft::WRL;
namespace {
struct Handle {
    HANDLE value = nullptr;
    explicit Handle(HANDLE h) : value(h) {}
    ~Handle() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); }
};
DWORD Parent(DWORD pid) {
    Handle snapshot(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0));
    PROCESSENTRY32W entry{}; entry.dwSize = sizeof(entry);
    if (Process32FirstW(snapshot.value, &entry)) do {
        if (entry.th32ProcessID == pid) return entry.th32ParentProcessID;
    } while (Process32NextW(snapshot.value, &entry));
    return 0;
}
std::wstring Image(DWORD pid) {
    Handle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
    wchar_t buffer[32768]; DWORD length = 32768;
    return process.value && QueryFullProcessImageNameW(process.value, 0, buffer, &length) ? std::wstring(buffer, length) : L"";
}
class Activation final : public RuntimeClass<RuntimeClassFlags<ClassicCom>, FtmBase, IActivateAudioInterfaceCompletionHandler> {
public:
    HANDLE completed = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HRESULT result = E_PENDING;
    ComPtr<IAudioClient> client;
    ~Activation() { CloseHandle(completed); }
    STDMETHOD(ActivateCompleted)(IActivateAudioInterfaceAsyncOperation* operation) override {
        ComPtr<IUnknown> object;
        HRESULT activated = E_UNEXPECTED;
        result = operation->GetActivateResult(&activated, &object);
        if (SUCCEEDED(result)) result = activated;
        if (SUCCEEDED(result)) result = object.As(&client);
        SetEvent(completed);
        return S_OK;
    }
};
bool Write(const void* data, DWORD bytes) {
    const auto* p = static_cast<const BYTE*>(data);
    while (bytes) {
        DWORD written = 0;
        if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), p, bytes, &written, nullptr) || !written) return false;
        p += written; bytes -= written;
    }
    return true;
}
}

DWORD WindowsBuild() {
    using GetVersion = LONG(WINAPI*)(PRTL_OSVERSIONINFOW);
    auto function = reinterpret_cast<GetVersion>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "RtlGetVersion"));
    RTL_OSVERSIONINFOW info{}; info.dwOSVersionInfoSize = sizeof(info);
    return function && function(&info) == 0 ? info.dwBuildNumber : 0;
}
std::wstring ProcessCreated(DWORD pid) {
    Handle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
    FILETIME created{}, exited{}, kernel{}, user{};
    if (!process.value || !GetProcessTimes(process.value, &created, &exited, &kernel, &user)) return L"";
    ULARGE_INTEGER value{}; value.LowPart = created.dwLowDateTime; value.HighPart = created.dwHighDateTime;
    return std::to_wstring(value.QuadPart);
}
DWORD ApplicationRoot(DWORD pid) {
    const auto image = Image(pid);
    if (image.empty()) return 0;
    for (int depth = 0; depth < 64; ++depth) {
        DWORD parent = Parent(pid);
        if (!parent || parent == pid || _wcsicmp(Image(parent).c_str(), image.c_str()) != 0) break;
        pid = parent;
    }
    return pid;
}
bool IsInProcessTree(DWORD pid, DWORD root) {
    for (int depth = 0; pid && depth < 128; ++depth) {
        if (pid == root) return true;
        DWORD parent = Parent(pid);
        if (parent == pid) break;
        pid = parent;
    }
    return false;
}
int CaptureProcess(DWORD pid, bool include) {
    if (WindowsBuild() < 20348 || !pid) return 64;
    Handle target(OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
    if (!target.value) return 65;
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return 66;
    const int result = [&]() -> int {
        AUDIOCLIENT_ACTIVATION_PARAMS parameters{};
        parameters.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
        parameters.ProcessLoopbackParams.TargetProcessId = pid;
        parameters.ProcessLoopbackParams.ProcessLoopbackMode = include ? PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE : PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE;
        PROPVARIANT property{}; property.vt = VT_BLOB;
        property.blob.cbSize = sizeof(parameters); property.blob.pBlobData = reinterpret_cast<BYTE*>(&parameters);
        auto activation = Make<Activation>();
        ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
        hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &property, activation.Get(), &operation);
        if (FAILED(hr) || WaitForSingleObject(activation->completed, 10000) != WAIT_OBJECT_0 || FAILED(activation->result)) return 67;
        WAVEFORMATEX format{};
        format.wFormatTag = WAVE_FORMAT_IEEE_FLOAT; format.nChannels = 2;
        format.nSamplesPerSec = 48000; format.wBitsPerSample = 32;
        format.nBlockAlign = 8; format.nAvgBytesPerSec = 384000;
        hr = activation->client->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM, 0, 0, &format, nullptr);
        if (FAILED(hr)) return 68;
        Handle ready(CreateEventW(nullptr, FALSE, FALSE, nullptr));
        if (FAILED(activation->client->SetEventHandle(ready.value))) return 69;
        ComPtr<IAudioCaptureClient> capture;
        if (FAILED(activation->client->GetService(IID_PPV_ARGS(&capture)))) return 70;
        if (FAILED(activation->client->Start())) return 71;
        const char header[] = "{\"protocol\":1,\"sampleRate\":48000,\"channels\":2,\"format\":\"f32le\"}\n";
        if (!Write(header, sizeof(header) - 1)) { activation->client->Stop(); return 72; }
        HANDLE events[] = { ready.value, target.value };
        std::vector<BYTE> silence;
        bool running = true;
        while (running) {
            DWORD available = 0;
            if (!PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE), nullptr, 0, nullptr, &available, nullptr) || available) break;
            const DWORD wait = WaitForMultipleObjects(2, events, FALSE, 100);
            if (wait == WAIT_OBJECT_0 + 1 || wait == WAIT_FAILED) break;
            if (wait != WAIT_OBJECT_0) continue;
            UINT32 packet = 0;
            if (FAILED(capture->GetNextPacketSize(&packet))) break;
            while (packet) {
                BYTE* data = nullptr; UINT32 frames = 0; DWORD flags = 0;
                if (FAILED(capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr))) { running = false; break; }
                const DWORD size = frames * format.nBlockAlign;
                if (flags & AUDCLNT_BUFFERFLAGS_SILENT) { silence.assign(size, 0); data = silence.data(); }
                const bool sent = Write(data, size);
                capture->ReleaseBuffer(frames);
                if (!sent || FAILED(capture->GetNextPacketSize(&packet))) { running = false; break; }
            }
        }
        activation->client->Stop();
        return 0;
    }();
    CoUninitialize();
    if (result) std::cerr << "audio-capture-error:" << result << '\n';
    return result;
}
