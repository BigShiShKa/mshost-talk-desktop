/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow } = require('electron')
const esbuild = require('esbuild')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const resultPath = process.env.MSHOST_MEDIA_RESULT ?? path.resolve(__dirname, '../../../Builds/TalkDesktop/media-smoke.json')
fs.writeFileSync(resultPath, JSON.stringify({ status: 'starting' }))
require('./apply-talk-patches.cjs').prepareTalk()
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-media-check-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.whenReady().then(async () => {
	let win
	try {
		const bundle = esbuild.buildSync({ stdin: { contents: `export { default as MicrophoneGain } from './spreed/src/utils/media/pipeline/MicrophoneGain.js'; export { default as ParticipantVoiceGain } from './spreed/src/utils/media/ParticipantVoiceGain.js'`, resolveDir: path.resolve(__dirname, '..') }, bundle: true, write: false, format: 'iife', globalName: 'MshostMedia', platform: 'browser', logLevel: 'silent' }).outputFiles[0].text
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
		await win.loadURL('data:text/html,<!doctype html><title>MSHost synthetic media check</title>')
		await win.webContents.executeJavaScript(bundle)
		const results = await win.webContents.executeJavaScript(`(async () => {
			const wait = ms => new Promise(r => setTimeout(r, ms));
			const sourceContext = new AudioContext(); await sourceContext.resume();
			const oscillator = sourceContext.createOscillator(); const sourceLevel = sourceContext.createGain(); sourceLevel.gain.value = 0.25;
			const sourceDestination = sourceContext.createMediaStreamDestination(); oscillator.connect(sourceLevel).connect(sourceDestination); oscillator.start();
			const microphone = new MshostMedia.MicrophoneGain(); microphone._handleInputTrack('default', sourceDestination.stream.getAudioTracks()[0]);
			const measureContext = new AudioContext(); await measureContext.resume();
			const input = measureContext.createMediaStreamSource(new MediaStream([microphone.getOutputTrack()])); const analyser = measureContext.createAnalyser(); input.connect(analyser);
			async function rms() { await wait(180); const samples = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(samples); return Math.sqrt(samples.reduce((n,x) => n + x*x, 0) / samples.length); }
			const unity = await rms(); microphone.setGain(0.5); const half = await rms(); microphone.setGain(0); const zero = await rms();
			microphone._handleInputTrackEnabled('default', false); microphone.setGain(1); const muted = await rms();
			const voice = new MshostMedia.ParticipantVoiceGain(sourceDestination.stream, 200); const voiceInput = measureContext.createMediaStreamSource(voice.stream); input.disconnect(); voiceInput.connect(analyser); const doubled = await rms();
			voice.destroy(); microphone.destroy(); oscillator.stop(); sourceDestination.stream.getTracks().forEach(t => t.stop()); await sourceContext.close(); await measureContext.close();
			return { unity, half, zero, muted, doubled, scope: 'Synthetic oscillator through real Electron Web Audio; no microphone, user account or server used' };
		})()`)
		assert(results.unity > 0.05, 'real microphone output must carry the synthetic tone')
		assert(results.half / results.unity > 0.4 && results.half / results.unity < 0.6, '50% microphone volume must halve amplitude')
		assert(results.zero < 0.0001 && results.muted < 0.0001, 'zero gain and mute must be silent')
		assert(results.doubled / results.unity > 1.8 && results.doubled / results.unity < 2.2, '200% participant volume must double amplitude')
		console.log('PASS: real Electron audio gains', JSON.stringify(results))
		fs.writeFileSync(resultPath, JSON.stringify({ status: 'passed', results }, null, 2))
	} catch (error) { console.error(error); fs.writeFileSync(resultPath, JSON.stringify({ status: 'failed', error: error.stack })); process.exitCode = 1 }
	finally { win?.destroy(); app.quit() }
})
