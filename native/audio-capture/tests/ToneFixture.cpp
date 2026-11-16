// SPDX-FileCopyrightText: 2026 MSHost contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
#include <windows.h>
#include <mmsystem.h>
#include <cmath>
#include <iostream>
#include <vector>
int wmain(int argc, wchar_t** argv) {
    const double frequency = argc > 1 ? _wtof(argv[1]) : 440;
    WNDCLASSW type{}; type.lpfnWndProc = DefWindowProcW; type.lpszClassName = L"MSHostSyntheticTone"; type.hInstance = GetModuleHandleW(nullptr);
    RegisterClassW(&type);
    HWND window = CreateWindowW(type.lpszClassName, L"MSHost synthetic audio fixture", WS_POPUP, -32000, -32000, 1, 1, nullptr, nullptr, type.hInstance, nullptr);
    ShowWindow(window, SW_SHOWNOACTIVATE);
    FILETIME created{}, exit{}, kernel{}, user{}; GetProcessTimes(GetCurrentProcess(), &created, &exit, &kernel, &user);
    ULARGE_INTEGER time{}; time.LowPart = created.dwLowDateTime; time.HighPart = created.dwHighDateTime;
    std::cout << "{\"handle\":\"" << reinterpret_cast<UINT_PTR>(window) << "\",\"pid\":" << GetCurrentProcessId() << ",\"created\":\"" << time.QuadPart << "\"}" << std::endl;
    WAVEFORMATEX format{}; format.wFormatTag = WAVE_FORMAT_PCM; format.nChannels = 2; format.nSamplesPerSec = 48000; format.wBitsPerSample = 16; format.nBlockAlign = 4; format.nAvgBytesPerSec = 192000;
    HWAVEOUT output = nullptr;
    if (waveOutOpen(&output, WAVE_MAPPER, &format, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR) return 1;
    std::vector<short> samples(48000 * 2 * 12);
    for (size_t frame = 0; frame < samples.size() / 2; ++frame) samples[frame * 2] = samples[frame * 2 + 1] = static_cast<short>(600 * sin(2 * 3.141592653589793 * frequency * frame / 48000));
    WAVEHDR header{}; header.lpData = reinterpret_cast<LPSTR>(samples.data()); header.dwBufferLength = static_cast<DWORD>(samples.size() * sizeof(short));
    waveOutPrepareHeader(output, &header, sizeof(header)); waveOutWrite(output, &header, sizeof(header));
    for (int tick = 0; tick < 110; ++tick) {
        DWORD available = 0;
        if (PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE), nullptr, 0, nullptr, &available, nullptr) && available) {
            char command[64]{}; DWORD read = 0;
            ReadFile(GetStdHandle(STD_INPUT_HANDLE), command, sizeof(command) - 1, &read, nullptr);
            if (command[0] == 'p') waveOutPause(output);
        }
        Sleep(100);
    }
    waveOutReset(output); waveOutUnprepareHeader(output, &header, sizeof(header)); waveOutClose(output); DestroyWindow(window);
}
