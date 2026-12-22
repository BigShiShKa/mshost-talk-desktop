/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild')
const { parse } = require('@vue/compiler-sfc')
const load = require('./load-module.cjs')
const root = path.resolve(__dirname, '../..')

test('manual join stays pending until a frame; failure restores retry and late requests cannot steal selection', async () => {
	const previous = global.window; global.window = new EventTarget()
	try {
		const policy = load(path.join(root, 'branding/talk-patches/files/src/utils/media/ScreenShareViewing.js'))
		const requests = [], errors = []
		const wait = (stream, { signal }) => new Promise((resolve, reject) => requests.push({ resolve, reject, signal }))
		const source = parse(fs.readFileSync(path.join(root, 'spreed/src/components/CallView/CallView.vue'), 'utf8')).descriptor.script.content
		const mod = { exports: {} }
		new Function('require', 'module', 'exports', esbuild.transformSync(source, { format: 'cjs' }).code)(name => name.endsWith('ScreenShareViewing.js') ? policy : name.endsWith('awaitScreenFrame.js') ? { awaitScreenFrame: wait } : name === '@nextcloud/initial-state' ? { loadState: () => ({}) } : name === '@nextcloud/dialogs' ? { showError: message => errors.push(message) } : {}, mod, mod.exports)
		const vm = { token: 'test', screens: ['A', 'B'], watchedScreenId: null, localCallParticipantModel: { attributes: { peerId: 'local' } }, sharedDatas: { A: {}, B: {} }, localSharedData: {}, callParticipantModels: ['A', 'B'].map(peerId => ({ attributes: { peerId, screen: {} }, setScreenReceiving(value) { this.receiving = value } })), callViewStore: { setSelectedVideoPeerId() {}, startPresentation() {}, stopPresentation() {} }, _setPromotedParticipant() {} }
		for (const name of ['_applyScreenViewing', '_switchScreenToId', '_setScreenVisible', '_cancelScreenJoin', 'exitScreenViewing']) if (mod.exports.default.methods[name]) vm[name] = mod.exports.default.methods[name].bind(vm)
		const joining = vm._switchScreenToId('A')
		assert.equal(vm.watchedScreenId, null, 'do not remove the card before a frame arrives')
		assert.equal(policy.getScreenJoinState('test', 'A'), 'pending')
		assert.equal(vm.callParticipantModels[0].receiving, true)
		requests[0].reject(new Error('decoder failed')); await joining
		assert.equal(vm.watchedScreenId, null); assert.equal(policy.getScreenJoinState('test', 'A'), 'error')
		assert.equal(vm.callParticipantModels[0].receiving, false); assert.equal(errors.length, 1)
		const retry = vm._switchScreenToId('A')
		assert.equal(policy.getScreenJoinState('test', 'A'), 'pending')
		const newer = vm._switchScreenToId('B')
		assert(requests[1].signal.aborted)
		requests[1].resolve(); await retry
		assert.equal(vm.watchedScreenId, null, 'late completion must not replace the current request')
		requests[2].resolve(); await newer
		assert.equal(vm.watchedScreenId, 'B'); assert.equal(policy.getScreenJoinState('test', 'B'), 'idle')
	} finally { global.window = previous }
})

test('frame probe cleans up on success, timeout and cancellation without stopping the source', async () => {
	const { awaitScreenFrame } = load(path.join(root, 'branding/talk-patches/files/src/utils/media/awaitScreenFrame.js'))
	assert.equal(typeof awaitScreenFrame, 'function')
	const previous = global.document, videos = []
	global.document = { createElement: () => {
		const video = Object.assign(new EventTarget(), { muted: false, srcObject: null, play: async () => {}, pause() {}, remove() {}, requestVideoFrameCallback(callback) { this.frame = callback; return 1 }, cancelVideoFrameCallback() {} })
		videos.push(video); return video
	} }
	try {
		const stream = { getVideoTracks: () => [{ readyState: 'live', stop() { assert.fail('source stopped') } }] }
		const ready = awaitScreenFrame(stream); assert(videos[0].muted); videos[0].frame(); await ready
		assert.equal(videos[0].srcObject, null)
		await assert.rejects(awaitScreenFrame(stream, { timeoutMs: 5 }), { name: 'TimeoutError' })
		assert.equal(videos[1].srcObject, null)
		const controller = new AbortController(), cancelled = awaitScreenFrame(stream, { signal: controller.signal })
		controller.abort(); await assert.rejects(cancelled, { name: 'AbortError' }); assert.equal(videos[2].srcObject, null)
	} finally { global.document = previous }
})
