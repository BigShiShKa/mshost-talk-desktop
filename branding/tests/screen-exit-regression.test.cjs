/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const load = require('./load-module.cjs')
const root = path.resolve(__dirname, '../..')

test('participant tiles do not render a share after exit in any layout', () => {
	const source = fs.readFileSync(path.join(root, 'spreed/src/components/CallView/shared/VideoVue.vue'), 'utf8')
	const body = source.match(/hasSharedScreen\(\) \{([\s\S]*?)\n\t\t\},/)[1]
	const getter = new Function(body)
	const vm = { model: { attributes: { screen: {} } }, sharedData: { screenVisible: false } }
	assert.equal(!!getter.call(vm), false, 'the grid/stripe must not redisplay an unwatched share')
	vm.sharedData.screenVisible = true
	assert.equal(!!getter.call(vm), true)
	assert.match(source, /Смотреть трансляцию/)
})

test('HPB screen exit pauses both remote media, rejoin resumes, camera and publisher are untouched', () => {
	const { applyScreenReceiverState } = load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenReceiverPolicy.js'))
	assert.equal(typeof applyScreenReceiverState, 'function')
	const messages = [], tracks = [{ enabled: true }, { enabled: true }]
	const peer = { type: 'screen', receiverOnly: true, sharemyscreen: false, pc: { getReceivers: () => tracks.map(track => ({ track })) }, send: (...args) => messages.push(args) }
	applyScreenReceiverState(peer, false)
	assert.deepEqual(messages, [['selectStream', { audio: false, video: false }]])
	assert(tracks.every(t => !t.enabled))
	applyScreenReceiverState(peer, false)
	assert.equal(messages.length, 1, 'duplicate model updates must not send duplicate controls')
	applyScreenReceiverState(peer, true)
	assert.deepEqual(messages[1], ['selectStream', { audio: true, video: true }])
	assert(tracks.every(t => t.enabled))
	for (const attrs of [{ type: 'video' }, { sharemyscreen: true }]) {
		applyScreenReceiverState({ ...peer, ...attrs, send: () => assert.fail('camera/publisher changed') }, false)
	}
})

test('exit request is scoped to the selected publisher and conversation', () => {
	const previous = global.window; global.window = new EventTarget()
	try {
		const policy = load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenShareViewing.js'))
		assert.equal(typeof policy.requestExitScreen, 'function')
		let requests = 0
		window.addEventListener(policy.SCREEN_EXIT_EVENT, event => { requests++; assert.deepEqual(event.detail, { token: 'a', peerId: 'peer' }) })
		policy.setWatchedScreen('a', 'peer')
		assert.equal(policy.isScreenWatched('other-chat', undefined), false, 'missing peer and missing selection must not match')
		assert.equal(policy.isScreenWatched(undefined, undefined), false)
		policy.requestExitScreen('b', 'peer'); policy.requestExitScreen('a', 'other')
		assert.equal(requests, 0)
		policy.requestExitScreen('a', 'peer'); assert.equal(requests, 1)
	} finally { global.window = previous }
})

test('context exit belongs only to the selected publisher in its call, including participant rows without peerId', () => {
	const previous = global.window; global.window = new EventTarget()
	try {
		const p = load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenShareViewing.js'))
		assert.equal(typeof p.canExitScreenForActor, 'function')
		p.setWatchedScreen('call', 'publisher-peer', { actorType: 'users', actorId: 'alice' })
		assert(p.canExitScreenForActor('call', { peerId: 'publisher-peer', actorType: 'users', actorId: 'alice' }))
		assert(p.canExitScreenForActor('call', { actorType: 'users', actorId: 'alice' }))
		assert(!p.canExitScreenForActor('call', { actorType: 'users', actorId: 'bob' }))
		assert(!p.canExitScreenForActor('other-chat', { actorType: 'users', actorId: 'alice' }))
		assert(!p.canExitScreenForActor('call', { peerId: 'other-peer', actorType: 'users', actorId: 'alice' }))
		assert(!p.canExitScreenForActor(undefined, {}))
		p.setWatchedScreen('call', null)
		assert(!p.canExitScreenForActor('call', { actorType: 'users', actorId: 'alice' }))
	} finally { global.window = previous }
})

test('actual participant model reapplies paused receiving to replacement screen peers and late tracks', () => {
	const { EventEmitter } = require('node:events')
	const { CallParticipantModel } = load(path.join(root, 'spreed/src/utils/webrtc/models/CallParticipantModel.js'))
	const model = new CallParticipantModel({ peerId: 'peer', webRtc: new EventEmitter() })
	const messages = [], tracks = []
	const peer = () => ({ id: 'peer', type: 'screen', receiverOnly: true, stream: {}, pc: { getReceivers: () => tracks.map(track => ({ track })) }, send: (type, payload) => messages.push({ type, payload }) })
	model.setScreenReceiving(false)
	let screenPeer = peer(); model.setScreenPeer(screenPeer)
	assert.deepEqual(model.get('screen'), screenPeer.stream, 'availability remains separate from receiving')
	assert.deepEqual(messages.at(-1).payload, { audio: false, video: false })
	tracks.push({ enabled: true }); model._handlePeerStreamAdded(screenPeer)
	assert.equal(tracks[0].enabled, false, 'late audio/video tracks must remain muted')
	screenPeer = peer(); model.setScreenPeer(screenPeer)
	assert.equal(screenPeer._mshostScreenReceiving, false, 'reconnect must not reopen an exited share')
	model.setScreenReceiving(true)
	assert.deepEqual(messages.at(-1).payload, { audio: true, video: true })
	assert.equal(tracks[0].enabled, true)
	model.destroy()
})
