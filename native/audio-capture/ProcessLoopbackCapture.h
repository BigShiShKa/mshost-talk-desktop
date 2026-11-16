// SPDX-FileCopyrightText: 2026 MSHost contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once
#include <windows.h>
#include <string>
DWORD WindowsBuild();
std::wstring ProcessCreated(DWORD pid);
DWORD ApplicationRoot(DWORD pid);
bool IsInProcessTree(DWORD pid, DWORD root);
int CaptureProcess(DWORD pid, bool include);
