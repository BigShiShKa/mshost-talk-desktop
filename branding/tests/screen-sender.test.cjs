/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const load = require('./load-module.cjs')
const root = path.resolve(__dirname, '../..')
const policy = load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenSenderParameters.js'))

function sender(fps = 60, kind = 'video') {
	let transaction = 0
	const value = {
		track: { kind, readyState: 'live', contentHint: 'detail', getConstraints: () => ({ frameRate: { ideal: fps, max: fps } }) },
		parameters: { transactionId: '0', degradationPreference: 'maintain-resolution', encodings: [{ rid: 'screen', active: true, scaleResolutionDownBy: 1 }] },
		getParameters() { return { ...structuredClone(this.parameters), transactionId: String(transaction) } },
		async setParameters(parameters) {
			assert.equal(parameters.transactionId, String(transaction), 'parameters must be read fresh')
			await new Promise(resolve => setImmediate(resolve))
			transaction++
			this.parameters = structuredClone(parameters)
		},
	}
	return value
}

test('screen policy sets transmission ceiling and selected FPS without changing audio or scaling', async () => {
	assert.equal(typeof policy.configureScreenSenders, 'function', 'screen sender policy is missing')
	const video = sender(60), audio = sender(60, 'audio')
	await policy.configureScreenSenders({ getSenders: () => [video, audio] })
	assert.deepEqual(video.parameters.encodings, [{ rid: 'screen', active: true, scaleResolutionDownBy: 1, maxBitrate: 20000000, maxFramerate: 60 }])
	assert.equal(video.parameters.degradationPreference, 'maintain-resolution')
	assert.equal(video.track.contentHint, 'detail')
	assert.equal(audio.parameters.encodings[0].maxBitrate, undefined)
})

test('repeated negotiations and source changes use fresh parameters and the current FPS', async () => {
	assert.equal(typeof policy.configureScreenSenders, 'function')
	const video = sender(30), pc = { getSenders: () => [video] }
	await policy.configureScreenSenders(pc)
	assert.equal(video.parameters.encodings[0].maxFramerate, 30)
	video.track = sender(60).track
	await Promise.all([policy.configureScreenSenders(pc), policy.configureScreenSenders(pc)])
	assert.equal(video.parameters.encodings[0].maxFramerate, 60)
	assert.equal(video.parameters.encodings[0].maxBitrate, 20000000)
})

test('a failed update can be retried on the next negotiation; ended or unnegotiated tracks are skipped', async () => {
	assert.equal(typeof policy.configureScreenSenders, 'function')
	const video = sender(), original = video.setParameters
	video.setParameters = async () => { throw new Error('rejected update') }
	const pc = { getSenders: () => [video] }
	await assert.rejects(policy.configureScreenSenders(pc), /rejected update/)
	video.setParameters = original
	await policy.configureScreenSenders(pc)
	assert.equal(video.parameters.encodings[0].maxBitrate, 20000000)
	video.track.readyState = 'ended'
	video.setParameters = () => assert.fail('ended track must not be configured')
	await policy.configureScreenSenders(pc)
	video.track = sender().track
	video.parameters.encodings = []
	await policy.configureScreenSenders(pc)
})

function loadPeer() {
	const relative = 'src/utils/webrtc/simplewebrtc/peer.js'
	let contents = fs.readFileSync(path.join(root, 'node_modules/@nextcloud/talk', relative), 'utf8')
	const manifest = JSON.parse(fs.readFileSync(path.join(root, 'branding/talk-patches/manifest.json')))
	for (const edit of manifest.files.find(file => file.path === relative)?.edits ?? []) {
		assert.equal(contents.split(edit.find).length, 2)
		contents = contents.replace(edit.find, edit.replace)
	}
	const js = esbuild.transformSync(contents, { format: 'cjs', loader: 'js' }).code
	const mod = { exports: {} }
	new Function('require', 'module', 'exports', js)(name => {
		if (name === 'util') return require('node:util')
		if (name === 'wildemitter') return require('node:events').EventEmitter
		if (name === 'webrtc-adapter') return { browserDetails: { browser: 'chrome' } }
		if (name.endsWith('browserCheck.ts')) return { isSafari: false }
		if (name.endsWith('ScreenSenderParameters.js')) return policy
		if (name.endsWith('ScreenReceiverPolicy.js')) return load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenReceiverPolicy.js'))
		throw new Error(`Unexpected peer dependency: ${name}`)
	}, mod, mod.exports)
	return mod.exports.default
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)) }

test('actual receiving peer keeps screen pause across renegotiation and resumes explicitly', async () => {
	const { value } = peer('screen', false)
	value.receiverOnly = true
	value._mshostScreenReceiving = false
	value.pc.getReceivers = () => []
	const messages = []
	value.send = (type, payload) => messages.push({ type, payload })
	value.handleAnswer({ type: 'answer', sdp: 'screen' })
	await settle()
	assert.deepEqual(messages.at(-1), { type: 'selectStream', payload: { audio: false, video: false } })
	value._mshostScreenReceiving = true
	value.handleAnswer({ type: 'answer', sdp: 'screen-new' })
	await settle()
	assert.deepEqual(messages.at(-1).payload, { audio: true, video: true })
})
function peer(type = 'screen', sharemyscreen = true) {
	const Peer = loadPeer(), value = Object.create(Peer.prototype), video = sender(60)
	Object.assign(value, { type, sharemyscreen, parent: { config: {} }, enableSimulcast: false, sendVideoIfAvailable: false })
	let negotiated = false
	const set = video.setParameters
	video.setParameters = async function(parameters) { assert(negotiated, 'policy must run after description'); return set.call(this, parameters) }
	value.pc = {
		getSenders: () => [video],
		async setRemoteDescription() { negotiated = true },
		async setLocalDescription() { negotiated = true },
		async createAnswer() { return { type: 'answer', sdp: 'synthetic' } },
	}
	value.send = () => {}
	return { value, video }
}

test('initiating screen publisher applies policy after every remote answer', async () => {
	const { value, video } = peer()
	value.handleAnswer({ type: 'answer', sdp: 'synthetic' })
	await settle()
	assert.equal(video.parameters.encodings[0].maxBitrate, 20000000)
	video.track = sender(30).track
	value.handleAnswer({ type: 'answer', sdp: 'renegotiated' })
	await settle()
	assert.equal(video.parameters.encodings[0].maxFramerate, 30)
})

test('answering screen publisher applies policy before sending its answer', async () => {
	const { value, video } = peer()
	let answer, parametersAtAnswer
	value.send = (type, data) => { answer = data; parametersAtAnswer = structuredClone(video.parameters) }
	value.answer()
	await settle()
	assert.equal(answer?.type, 'answer')
	assert.equal(parametersAtAnswer?.encodings[0].maxBitrate, 20000000)
})

test('camera and receiving-only screen peers keep their existing sender policy', async () => {
	for (const [type, sharing] of [['video', true], ['screen', false]]) {
		const { value, video } = peer(type, sharing)
		value.handleAnswer({ type: 'answer', sdp: 'synthetic' })
		await settle()
		assert.equal(video.parameters.encodings[0].maxBitrate, undefined)
	}
	const { value, video } = peer('screen', true)
	value.receiverOnly = true
	value.handleAnswer({ type: 'answer', sdp: 'synthetic' })
	await settle()
	assert.equal(video.parameters.encodings[0].maxBitrate, undefined)
})

test('rejected sender parameters do not prevent the screen answer from being sent', async t => {
	const { value, video } = peer()
	t.mock.method(console, 'warn', () => {})
	video.setParameters = async () => { throw new DOMException('synthetic rejection', 'InvalidStateError') }
	let answer
	value.send = (type, data) => { answer = data }
	value.answer()
	await settle()
	assert.equal(answer?.type, 'answer')
	assert.equal(video.parameters.encodings[0].maxBitrate, undefined)
})
