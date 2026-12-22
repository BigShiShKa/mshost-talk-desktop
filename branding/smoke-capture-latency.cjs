/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Synthetic PCM only. Never connects to speakers, microphones, desktop capture or a server.
const { app, BrowserWindow, protocol } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const resultPath = process.env.MSHOST_LATENCY_RESULT || path.join(os.tmpdir(), 'mshost-capture-latency.json')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-latency-check-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'mshost-latency', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
app.whenReady().then(async () => {
	let win
	let failed = false
	try {
		protocol.handle('mshost-latency', () => new Response('<!doctype html><title>Synthetic PCM latency check</title>', { headers: { 'Content-Type': 'text/html' } }))
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
		await win.loadURL('mshost-latency://check/index.html')
		const probe = async file => {
			const source = fs.readFileSync(file, 'utf8')
			return win.webContents.executeJavaScript(`(async () => {
				const context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
				let destination;
				try {
					const load = async code => { const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); } };
					await load(${JSON.stringify(source)});
					await load('class Probe extends AudioWorkletProcessor { process(inputs) { const a=inputs[0]?.[0]; if(a&&!this.reported){ for(let i=0;i<a.length;i++){ if(Math.abs(a[i])>0.1){ this.port.postMessage((currentFrame+i)/sampleRate); this.reported=true; break; } } } return true; } } registerProcessor("mshost-latency-probe",Probe);');
					const pcm = new AudioWorkletNode(context, 'mshost-pcm-source', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
					const probe = new AudioWorkletNode(context, 'mshost-latency-probe');
					destination = context.createMediaStreamDestination(); pcm.connect(probe); probe.connect(destination);
					await context.resume();
					const queued = new Float32Array(48000); queued.fill(0.25, queued.length - 480);
					const start = context.currentTime;
					const observed = new Promise((resolve,reject) => { const timeout=setTimeout(()=>reject(new Error('PCM marker not observed')),2500); probe.port.onmessage=({data})=>{clearTimeout(timeout);resolve((data-start)*1000);}; });
					pcm.port.postMessage({samples:queued},[queued.buffer]);
					const markerDelayMs = await observed; pcm.port.postMessage({stop:true}); pcm.disconnect(); probe.disconnect();
					return { markerDelayMs, queuedSourceMs: 500, scope: 'Real AudioWorklet; synthetic samples; no physical output or call' };
				} finally { destination?.stream.getTracks().forEach(t=>t.stop()); await context.close(); }
			})()`)
		}
		const baseline = process.env.MSHOST_OLD_PCM_WORKLET ? await probe(process.env.MSHOST_OLD_PCM_WORKLET) : null
		const fixed = await probe(path.resolve(__dirname, '../src/talk/renderer/screensharing/pcm.worklet.js'))
		assert(fixed.markerDelayMs < 100, `stale PCM retained: ${fixed.markerDelayMs}ms`)
		if (baseline) assert(baseline.markerDelayMs > 350, 'baseline must reproduce old FIFO latency')
		fs.writeFileSync(resultPath, JSON.stringify({ status: 'passed', baseline, fixed }, null, 2))
		console.log(JSON.stringify({ status: 'passed', baseline, fixed }))
	} catch (error) { failed = true; fs.writeFileSync(resultPath, JSON.stringify({ status: 'failed', error: error.stack }, null, 2)); console.error(error) }
	finally { win?.destroy(); app.exit(failed ? 1 : 0) }
})
