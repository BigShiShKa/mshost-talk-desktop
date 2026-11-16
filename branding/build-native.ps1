# SPDX-FileCopyrightText: 2026 MSHost contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
$ErrorActionPreference = 'Stop'
$talkNativeRoot = Join-Path (Split-Path $PSScriptRoot -Parent) 'native/audio-capture'
$talkVswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$talkVsPath = & $talkVswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $talkVsPath) { throw 'Visual Studio C++ tools are required for selective application audio capture' }
$talkCmake = Join-Path $talkVsPath 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
if (-not (Test-Path -LiteralPath $talkCmake)) { $talkCmake = (Get-Command cmake -ErrorAction Stop).Source }
& $talkCmake -S $talkNativeRoot -B "$talkNativeRoot/build" -A x64
if ($LASTEXITCODE) { throw 'Audio capture configure failed' }
& $talkCmake --build "$talkNativeRoot/build" --config Release
if ($LASTEXITCODE) { throw 'Audio capture build failed' }
