/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
require('../apply-talk-patches.cjs').prepareTalk()
function load(file, dependencies = {}, bundle = false) {
	const target = path.resolve(__dirname, '../..', file)
	const define = { 'import.meta.url': JSON.stringify(require('node:url').pathToFileURL(target).href) }
	const code = bundle ? esbuild.buildSync({ entryPoints: [target], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['electron', '@nextcloud/dialogs'], define, logLevel: 'silent' }).outputFiles[0].text : esbuild.transformSync(fs.readFileSync(target, 'utf8'), { format: 'cjs', loader: 'ts', define, logLevel: 'silent' }).code
	const mod = { exports: {} }
	new Function('require', 'module', 'exports', code)(name => dependencies[name] ?? require(name), mod, mod.exports)
	return mod.exports
}
test('typing keeps normal joined-room sending and pins incoming call-room identity', () => {
	const viewed = { token: 'a', currentConversationIsJoined: true }
	const active = { token: null }
	const changes = [], messages = []
	const Handler = load('spreed/src/utils/SignalingTypingHandler.js', {
		'../stores/actor.ts': { useActorStore: () => ({ sessionId: 'self' }) },
		'../stores/activeCall.js': { activeCallState: active },
		'../stores/participantActivity.ts': { useParticipantActivityStore: () => ({ setTyping: value => changes.push(value) }) },
		'../stores/pinia.ts': {}, '../stores/token.ts': { useTokenStore: () => viewed },
		'./SignalingParticipantList.js': class { getParticipants() { return [{ nextcloudSessionId: 'peer', signalingSessionId: 'remote' }] } },
	}).default
	const handler = new Handler()
	handler._signaling = { emit: (...args) => messages.push(args) }
	handler.setTyping(true)
	assert.equal(messages.length, 1, 'normal chat must still send typing')
	active.token = 'a'; viewed.token = 'b'; viewed.currentConversationIsJoined = false
	handler.setTyping(true)
	assert.equal(messages.length, 1, 'chat B must not send to room A')
	handler._handleMessage({ type: 'startedTyping', from: 'remote' })
	assert.equal(changes.at(-1).token, 'a')
})
test('stopping a pending screen share discards and stops the late stream', () => {
	let complete
	const imports = Object.fromEntries([...fs.readFileSync(path.resolve(__dirname, '../../spreed/src/utils/webrtc/simplewebrtc/localmedia.js'), 'utf8').matchAll(/from '([^']+)'/g)].map(match => [match[1], class {}]))
	imports.util = require('node:util'); imports.wildemitter = require('wildemitter')
	imports['./getscreenmedia.js'] = (_mode, _constraints, callback) => { complete = callback }
	const LocalMedia = load('spreed/src/utils/webrtc/simplewebrtc/localmedia.js', imports).default
	const events = []
	const media = Object.assign(Object.create(LocalMedia.prototype), { localScreens: [], emit: name => events.push(name) })
	const track = { readyState: 'live', addEventListener() {}, stop() { this.readyState = 'ended' } }
	media.startScreenShare('screen', {}, () => {})
	media.stopScreenShare()
	complete(null, { getTracks: () => [track] })
	assert.equal(track.readyState, 'ended')
	assert.equal(media.localScreens.length, 0)
	assert(!events.includes('localScreen'))
})
test('signaling session replacement restores active-call ownership without another joinCall action', () => {
	const source = fs.readFileSync(path.resolve(__dirname, '../../spreed/src/store/participantsStore.js'), 'utf8')
	const imports = Object.fromEntries([...source.matchAll(/from '([^']+)'/g)].map(match => [match[1], {}]))
	const active = { token: 'a' }
	imports['../stores/token.ts'] = { useTokenStore: () => ({}) }
	imports['../constants.ts'] = { PARTICIPANT: { CALL_FLAG: { DISCONNECTED: 0 } } }
	imports['../stores/activeCall.js'] = { activeCallState: active, startActiveCall: token => { active.token = token }, endActiveCall: token => { if (active.token === token) active.token = null } }
	const participants = load('spreed/src/store/participantsStore.js', imports).default
	const state = participants.state()
	participants.mutations.setInCall(state, { token: 'a', sessionId: 'old', flags: 0 })
	participants.mutations.setInCall(state, { token: 'a', sessionId: 'new', flags: 3 })
	assert.equal(active.token, 'a', 'new signaling session must restore call A before Vue flushes navigation watchers')
})
test('AudioContext initialization failure never starts native capture', async t => {
	const previousWindow = global.window, previousContext = global.AudioContext
	const stops = []; let starts = 0
	global.window = { TALK_DESKTOP: { startAudioCapture: async () => { starts++; return { captureId: 'capture', sampleRate: 48000 } }, stopAudioCapture: async id => stops.push(id) } }
	global.AudioContext = class { constructor() { throw new Error('No audio context') } }
	t.after(() => { global.window = previousWindow; global.AudioContext = previousContext })
	const { createApplicationAudio } = load('src/talk/renderer/screensharing/audioCaptureClient.ts', { '@nextcloud/dialogs': { showError() {} } })
	await assert.rejects(createApplicationAudio({ sourceId: 'window:1:0', audioMode: 'application' }, new EventTarget()), /No audio context/)
	assert.equal(starts, 0)
	assert.deepEqual(stops, [])
})
test('aborting while native startup is pending cancels immediately and disposes a late result', async t => {
	const previousWindow = global.window, previousContext = global.AudioContext, previousNode = global.AudioWorkletNode
	let finish, cancelled = 0
	const stops = []
	global.window = { TALK_DESKTOP: { startAudioCapture: () => new Promise(resolve => { finish = resolve }), cancelAudioCapture: async () => cancelled++, stopAudioCapture: async id => stops.push(id) } }
	global.AudioContext = class {
		audioWorklet = { async addModule() {} }
		createMediaStreamDestination() { const track = { readyState: 'live', stop() {} }; return { stream: { getTracks: () => [track], getAudioTracks: () => [track] } } }
		async resume() {}
		async close() {}
	}
	global.AudioWorkletNode = class { port = { postMessage() {} }; connect() {}; disconnect() {} }
	t.after(() => { global.window = previousWindow; global.AudioContext = previousContext; global.AudioWorkletNode = previousNode })
	const { createApplicationAudio } = load('src/talk/renderer/screensharing/audioCaptureClient.ts', { '@nextcloud/dialogs': { showError() {} } })
	const controller = new AbortController()
	const promise = createApplicationAudio({ sourceId: 'window:1:0', audioMode: 'application' }, new EventTarget(), controller.signal)
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(typeof finish, 'function', 'the test must reach pending native startup')
	controller.abort()
	assert.equal(cancelled, 1)
	finish({ captureId: 'late', sampleRate: 48000 })
	await assert.rejects(promise, { name: 'AbortError' })
	assert.deepEqual(stops, ['late'])
})
test('a renderer crash stops its main-owned native capture', async () => {
	const handlers = new Map()
	let child, supportGate, spawns = 0
	const execFile = (_path, args, _options, callback) => callback(null, args[0] === '--check' ? '{"supported":true}' : '[{"handle":"1","pid":123,"created":"456"}]', '')
	execFile[require('node:util').promisify.custom] = async (_path, args) => { if (args[0] === '--check' && supportGate) await supportGate; return { stdout: args[0] === '--check' ? '{"supported":true}' : '[{"handle":"1","pid":123,"created":"456"}]' } }
	const { registerAudioCaptureWindow, setupAudioCaptureIPC, rememberAudioCaptureSources } = load('src/app/audioCapture.service.ts', {
		electron: { app: Object.assign(new EventEmitter(), { isPackaged: false, getAppPath: () => path.resolve(__dirname, '../..') }), ipcMain: { handle: (name, handler) => handlers.set(name, handler) } },
		'node:child_process': {
			execFile,
			spawn: () => { spawns++; child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {} }); queueMicrotask(() => child.stdout.write('{"protocol":1,"sampleRate":48000,"channels":2,"format":"f32le"}\n')); return child },
		},
	}, true)
	const url = 'https://mshost.invalid/talk/index.html'
	const webContents = Object.assign(new EventEmitter(), { id: 123, mainFrame: { url } })
	const window = { webContents, isDestroyed: () => false }
	const event = { sender: webContents, senderFrame: webContents.mainFrame }
	registerAudioCaptureWindow(window, url); setupAudioCaptureIPC()
	await rememberAudioCaptureSources(event, [{ id: 'window:1:0' }])
	await handlers.get('audioCapture:start')(event, { sourceId: 'window:1:0', audioMode: 'application' })
	webContents.emit('render-process-gone', {}, { reason: 'crashed' })
	assert.equal(child.stdin.writableEnded, true, 'crashed renderer must not leave native capture running')
	await rememberAudioCaptureSources(event, [{ id: 'window:1:0' }])
	let release
	supportGate = new Promise(resolve => { release = resolve })
	const pending = handlers.get('audioCapture:start')(event, { sourceId: 'window:1:0', audioMode: 'application' })
	webContents.emit('did-start-navigation', {}, url, false, true)
	release()
	await assert.rejects(pending, /cancelled/)
	assert.equal(spawns, 1, 'reload must invalidate a pending start before it spawns')
})
