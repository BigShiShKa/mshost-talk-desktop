/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '../..')
const { CaptureAudioBuffer } = require('./load-module.cjs')(path.join(root, 'src/app/audioCapture.protocol.ts'))
function pcm(frames) {
	const samples = new Float32Array(frames * 2)
	for (let i = 0; i < frames; i++) samples[i * 2] = samples[i * 2 + 1] = i + 1
	return samples
}
for (const batchMs of [40, 80]) test(`continuous audio delivered in ${batchMs}ms batches has no inserted silence`, () => {
	const buffer = new CaptureAudioBuffer()
	buffer.append(Buffer.from('{"protocol":1,"sampleRate":48000,"channels":2,"format":"f32le"}\n'))
	let Processor
	vm.runInNewContext(fs.readFileSync(path.join(root, 'src/talk/renderer/screensharing/pcm.worklet.js'), 'utf8'), {
		Float32Array, AudioWorkletProcessor: class { port = {} }, registerProcessor: (_, type) => { Processor = type },
	})
	const node = new Processor()
	const batchFrames = batchMs * 48
	const input = new Float32Array(batchFrames * 2).fill(0.25)
	let silent = 0
	for (let block = 0; block < 900; block++) {
		if (block % (batchFrames / 128) === 0) {
			buffer.append(Buffer.from(input.buffer))
			const bytes = buffer.read()
			node.port.onmessage({ data: { samples: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4) } })
		}
		const output = [new Float32Array(128), new Float32Array(128)]
		node.process([], [output])
		if (block >= 150) for (const sample of output[0]) if (Math.abs(sample) < 0.1) silent++
	}
	assert.equal(silent, 0, 'a scheduling burst must not turn continuous source audio into holes')
})
test('main PCM backlog retains at most 80ms of the newest captured frames', () => {
	const buffer = new CaptureAudioBuffer()
	buffer.append(Buffer.from('{"protocol":1,"sampleRate":48000,"channels":2,"format":"f32le"}\n'))
	buffer.append(Buffer.from(pcm(4800).buffer))
	const samples = new Float32Array(Uint8Array.from(buffer.read()).buffer)
	assert(samples.length <= 3840 * 2, 'stale audio must not become a permanent half-second FIFO delay')
	assert.equal(samples[0], 961)
	assert.equal(samples.at(-1), 4800)
})
test('worklet sheds old frames instead of preserving a delayed playback timeline', () => {
	let Processor
	vm.runInNewContext(fs.readFileSync(path.join(root, 'src/talk/renderer/screensharing/pcm.worklet.js'), 'utf8'), {
		Float32Array, AudioWorkletProcessor: class { port = {} }, registerProcessor: (_, type) => { Processor = type },
	})
	const node = new Processor()
	node.port.onmessage({ data: { samples: pcm(4800) } })
	const output = [new Float32Array(128), new Float32Array(128)]
	node.process([], [output])
	assert.equal(output[0][0], 961, 'playback must start near live audio, not at the oldest 100ms sample')
	assert.equal(output[1][0], output[0][0], 'trimming must preserve stereo frame alignment')
})
function clientFixture(holdModule = false) {
	let releaseModule
	const events = []
	const output = new EventTarget()
	output.readyState = 'live'
	output.stop = () => { output.readyState = 'ended' }
	class Context {
		constructor() { events.push('context'); this.audioWorklet = { addModule: async () => { if (holdModule) await new Promise(resolve => { releaseModule = resolve }); events.push('module-ready') } } }
		createMediaStreamDestination() { return { stream: { getTracks: () => [output], getAudioTracks: () => [output] } } }
		async resume() { events.push('audio-ready') }
		async close() { events.push('audio-closed') }
	}
	class Node { port = { postMessage() {} }; connect() {}; disconnect() {} }
	const api = {
		async startAudioCapture() { events.push('native-start'); return { captureId: 'fake', sampleRate: 48000, channels: 2 } },
		async readAudioCapture() { return { data: new Uint8Array(), ended: false } },
		async stopAudioCapture() { events.push('native-stop') },
		async cancelAudioCapture() { events.push('native-cancel') },
	}
	const compiled = esbuild.buildSync({ entryPoints: [path.join(root, 'src/talk/renderer/screensharing/audioCaptureClient.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['@nextcloud/dialogs'], define: { 'import.meta.url': JSON.stringify('file:///capture/audioCaptureClient.ts') }, logLevel: 'silent' })
	const mod = { exports: {} }
	new Function('require', 'module', 'exports', 'window', 'AudioContext', 'AudioWorkletNode', compiled.outputFiles[0].text)(name => name === '@nextcloud/dialogs' ? { showError() {} } : require(name), mod, mod.exports, { TALK_DESKTOP: api }, Context, Node)
	const video = new EventTarget()
	video.readyState = 'live'
	return { events, video, create: mod.exports.createApplicationAudio, release: () => releaseModule() }
}
test('native capture begins only when the audio consumer is ready', async () => {
	const f = clientFixture()
	const capture = await f.create({ sourceId: 'window:1:0', audioMode: 'application' }, f.video)
	capture.stop()
	assert(f.events.indexOf('audio-ready') < f.events.indexOf('native-start'), 'AudioContext startup must not accumulate captured sound')
	assert(f.events.includes('native-stop'))
})
test('cancelling audio preparation does not start a late native capture', async () => {
	const f = clientFixture(true)
	const controller = new AbortController()
	const pending = f.create({ sourceId: 'window:1:0', audioMode: 'application' }, f.video, controller.signal)
	await new Promise(resolve => setImmediate(resolve))
	controller.abort()
	f.release()
	await assert.rejects(pending, { name: 'AbortError' })
	assert(!f.events.includes('native-start'))
	assert(f.events.includes('audio-closed'))
})
