/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const fixtureRoot = path.resolve(root, '../../Builds/TalkDesktop/capture-ipc-app')
async function main() {
	fs.mkdirSync(path.join(fixtureRoot, 'native/audio-capture/bin'), { recursive: true })
	fs.copyFileSync(path.join(root, 'native/audio-capture/bin/MSHostAudioCapture.exe'), path.join(fixtureRoot, 'native/audio-capture/bin/MSHostAudioCapture.exe'))
	fs.writeFileSync(path.join(fixtureRoot, 'package.json'), JSON.stringify({ name: 'mshost-capture-ipc-fixture', main: path.join(__dirname, 'smoke-capture-ipc.cjs') }))
	fs.writeFileSync(path.join(fixtureRoot, 'preload.cjs'), `const {contextBridge,ipcRenderer}=require('electron'); contextBridge.exposeInMainWorld('capture',{support:()=>ipcRenderer.invoke('audioCapture:support'),source:()=>ipcRenderer.invoke('test:source'),start:s=>ipcRenderer.invoke('audioCapture:start',s),read:id=>ipcRenderer.invoke('audioCapture:read',id),stop:id=>ipcRenderer.invoke('audioCapture:stop',id)});`)
	const fixture = spawn(path.join(root, 'native/audio-capture/build/tests/MSHostToneFixture.exe'), ['440'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
	try {
		const identity = await new Promise((resolve, reject) => {
			let data = ''
			const timer = setTimeout(() => reject(new Error('Tone fixture timed out')), 5000)
			fixture.stdout.on('data', chunk => { data += chunk; if (data.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(data.split('\n')[0])) } })
			fixture.once('error', reject)
		})
		const electron = spawn(require('electron'), [fixtureRoot], { windowsHide: true, env: { ...process.env, MSHOST_TEST_SOURCE: `window:${identity.handle}:0` }, stdio: ['ignore', 'pipe', 'pipe'] })
		electron.stdout.pipe(process.stdout)
		electron.stderr.pipe(process.stderr)
		const timer = setTimeout(() => electron.kill(), 25000)
		const code = await new Promise(resolve => electron.once('close', resolve))
		clearTimeout(timer)
		if (code !== 0) throw new Error(`Electron IPC test failed (${code})`)
	} finally { fixture.kill() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
