/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow, ipcMain, session } = require('electron')
const esbuild = require('esbuild')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const resultFile = path.resolve(root, '../../Builds/TalkDesktop/capture-ipc-smoke.json')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-ipc-check-')))
app.whenReady().then(async () => {
	let owner, foreign
	try {
		const code = esbuild.buildSync({ entryPoints: [path.join(root, 'src/app/audioCapture.service.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['electron'], logLevel: 'silent' }).outputFiles[0].text
		const mod = { exports: {} }
		new Function('require', 'module', 'exports', code)(require, mod, mod.exports)
		const service = mod.exports
		service.setupAudioCaptureIPC()
		const partition = session.fromPartition('mshost-audio-ipc-fixture')
		partition.protocol.handle('https', () => new Response('<!doctype html><title>MSHost capture IPC fixture</title>'))
		const url = 'https://mshost.invalid/talk/index.html'
		const options = { show: false, webPreferences: { session: partition, preload: path.join(app.getAppPath(), 'preload.cjs'), sandbox: true, contextIsolation: true } }
		owner = new BrowserWindow(options)
		foreign = new BrowserWindow(options)
		service.registerAudioCaptureWindow(owner, url)
		ipcMain.handle('test:source', event => service.rememberAudioCaptureSources(event, [{ id: process.env.MSHOST_TEST_SOURCE }]))
		await owner.loadURL(url)
		await foreign.loadURL(url)
		const rejected = await foreign.webContents.executeJavaScript('capture.support().then(() => false, () => true)')
		assert.equal(rejected, true, 'unregistered renderer must not use capture IPC')
		const result = await owner.webContents.executeJavaScript(`(async () => {
			const support = await capture.support(); if (!support.supported) throw new Error('Native helper unavailable');
			await capture.source();
			const started = await capture.start({ sourceId: ${JSON.stringify(process.env.MSHOST_TEST_SOURCE)}, audioMode: 'application' });
			let bytes = 0, peak = 0;
			for(let i=0; i<10; i++) { await new Promise(r => setTimeout(r, 50)); const next=await capture.read(started.captureId); if(next.ended) throw new Error(next.error || 'Capture ended'); const samples=new Float32Array(Uint8Array.from(next.data).buffer); bytes+=next.data.length; for(const value of samples) peak=Math.max(peak,Math.abs(value)); }
			await capture.stop(started.captureId); await capture.stop(started.captureId);
			return { bytes, peak };
		})()`)
		assert(result.bytes > 20000 && result.peak > 0.001, 'authorized renderer must receive synthetic process audio')
		fs.writeFileSync(resultFile, JSON.stringify({ passed: true, rejectedForeignSender: rejected, ...result, scope: 'Isolated Electron session and external synthetic tone fixture; no account or server used' }, null, 2))
		console.log('PASS: native capture through real Electron IPC, foreign sender rejected, stop idempotent', JSON.stringify(result))
	} catch (error) { fs.writeFileSync(resultFile, JSON.stringify({ passed: false, error: error.stack })); console.error(error); process.exitCode = 1 }
	finally { owner?.destroy(); foreign?.destroy(); app.quit() }
})
