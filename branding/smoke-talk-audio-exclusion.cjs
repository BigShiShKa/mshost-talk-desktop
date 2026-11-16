/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { spawn } = require('node:child_process')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
if (!process.versions.electron) {
	const tone = spawn(path.join(root, 'native/audio-capture/build/tests/MSHostToneFixture.exe'), ['440'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
	tone.once('error', error => { console.error(error); process.exitCode = 1 })
	tone.stdout.once('data', () => {
		const electron = spawn(require('electron'), [__filename], { windowsHide: true, stdio: 'inherit' })
		const timeout = setTimeout(() => electron.kill(), 25000)
		electron.once('close', code => { clearTimeout(timeout); tone.kill(); process.exitCode = code ?? 1 })
	})
} else {
	const { app, BrowserWindow, desktopCapturer, session } = require('electron')
	const fs = require('node:fs')
	const os = require('node:os')
	app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-exclusion-')))
	app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
	app.whenReady().then(async () => {
		let win, child
		try {
			session.defaultSession.protocol.handle('https', () => new Response('<!doctype html><title>Synthetic Talk exclusion fixture</title>'))
			win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
			await win.loadURL('https://mshost.invalid/talk/index.html')
			const screens = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
			const screenTracks = await win.webContents.executeJavaScript(`(async () => {
				const results = [];
				for (const sourceId of [${JSON.stringify(screens[0].id)}, null]) {
					const mandatory = {chromeMediaSource:'desktop',maxWidth:320,maxHeight:240,...(sourceId?{chromeMediaSourceId:sourceId}:{})};
					const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{mandatory}});
					results.push({source:sourceId?'physical':'legacy-entire-desktop',videoTracks:stream.getVideoTracks().length,audioTracks:stream.getAudioTracks().length});
					stream.getTracks().forEach(track=>track.stop());
				}
				return results;
			})()`)
			assert(screenTracks.every(result => result.videoTracks === 1 && result.audioTracks === 0), 'silent screen selection must produce video only')
			await win.webContents.executeJavaScript(`(async () => { window.toneContext = new AudioContext(); await toneContext.resume(); const tone = toneContext.createOscillator(); tone.frequency.value=880; const gain=toneContext.createGain(); gain.gain.value=0.02; tone.connect(gain).connect(toneContext.destination); tone.start(); })()`)
			child = spawn(path.join(root, 'native/audio-capture/bin/MSHostAudioCapture.exe'), ['--capture', 'system-excluding-talk', '0', '0', String(process.pid), '0'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
			const chunks = []
			child.stdout.on('data', chunk => chunks.push(chunk))
			child.stderr.pipe(process.stderr)
			const done = new Promise(resolve => child.once('close', resolve))
			await wait(2200)
			child.stdin.end('stop')
			assert.equal(await done, 0)
			const buffer = Buffer.concat(chunks)
			const pcm = buffer.subarray(buffer.indexOf(10) + 1)
			const frames = Math.floor(pcm.length / 8)
			assert(frames > 24000)
			function magnitude(frequency) {
				let re = 0, im = 0
				const n = Math.min(frames, 48000)
				for (let i = 0; i < n; i++) { const sample = pcm.readFloatLE((frames - n + i) * 8); const angle = 2 * Math.PI * frequency * i / 48000; re += sample * Math.cos(angle); im += sample * Math.sin(angle) }
				return Math.hypot(re, im) * 2 / n
			}
			const result = { screenTracks, frames, external440: magnitude(440), talk880: magnitude(880), mainPid: process.pid, rendererPid: win.webContents.getOSProcessId(), audioProcesses: app.getAppMetrics().filter(p => p.serviceName?.includes('Audio') || p.type === 'Audio').map(p => ({ pid: p.pid, type: p.type, serviceName: p.serviceName })) }
			console.log(JSON.stringify(result))
			assert(result.external440 > 0.001, 'external synthetic process must remain audible')
			assert(result.talk880 < 0.0001, 'Electron audio service must be excluded with the Talk process tree')
		} catch (error) { console.error(error); process.exitCode = 1 }
		finally { child?.kill(); win?.destroy(); app.exit(process.exitCode ?? 0) }
	})
}
