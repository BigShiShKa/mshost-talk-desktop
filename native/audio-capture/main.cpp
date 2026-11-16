// SPDX-FileCopyrightText: 2026 MSHost contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
#include "ProcessLoopbackCapture.h"
#include <iostream>
#include <string>
#include <cwchar>
#include <io.h>
#include <fcntl.h>

int wmain(int argc, wchar_t** argv) {
    if (argc == 2 && std::wstring(argv[1]) == L"--check") {
        const auto build = WindowsBuild();
        std::cout << "{\"supported\":" << (build >= 20348 ? "true" : "false") << ",\"build\":" << build << "}\n";
        return 0;
    }
    if (argc == 2 && std::wstring(argv[1]) == L"--windows") {
        std::cout << '['; bool first = true;
        EnumWindows([](HWND window, LPARAM parameter) -> BOOL {
            if (!IsWindowVisible(window)) return TRUE;
            DWORD pid = 0; GetWindowThreadProcessId(window, &pid);
            const auto created = ProcessCreated(pid);
            if (created.empty()) return TRUE;
            auto* first = reinterpret_cast<bool*>(parameter);
            if (!*first) std::cout << ',';
            *first = false;
            std::wcout << L"{\"handle\":\"" << reinterpret_cast<UINT_PTR>(window) << L"\",\"pid\":" << pid << L",\"created\":\"" << created << L"\"}";
            return TRUE;
        }, reinterpret_cast<LPARAM>(&first));
        std::cout << "]\n";
        return 0;
    }
    if (argc != 7 || std::wstring(argv[1]) != L"--capture") return 64;
    const std::wstring mode = argv[2];
    DWORD ownPid = wcstoul(argv[5], nullptr, 10);
    if (!ownPid) return 64;
    DWORD target = ownPid;
    bool include = false;
    if (mode == L"application") {
        HWND window = reinterpret_cast<HWND>(_wcstoui64(argv[3], nullptr, 10));
        DWORD pid = 0;
        if (!IsWindow(window) || !GetWindowThreadProcessId(window, &pid) || pid != wcstoul(argv[4], nullptr, 10) || ProcessCreated(pid) != argv[6]) return 65;
        target = ApplicationRoot(pid);
        if (!target || IsInProcessTree(target, ownPid)) return 65;
        include = true;
    } else if (mode != L"system-excluding-talk") return 64;
    _setmode(_fileno(stdout), _O_BINARY);
    return CaptureProcess(target, include);
}
