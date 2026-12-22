/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileTemplate } = require('@vue/compiler-sfc')
const esbuild = require('esbuild')

test('actual CallView keeps selection, updates visibility/audio and receiving state', async () => {
	const oldWindow = global.window
	global.window = new EventTarget()
	try {
		const policy = require('./load-module.cjs')(path.join(__dirname, '../talk-patches/files/src/utils/media/ScreenShareViewing.js'))
		const descriptor = parse(fs.readFileSync(path.join(__dirname, '../../spreed/src/components/CallView/CallView.vue'), 'utf8')).descriptor
		assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'CallView.vue', id: 'viewing' }).errors, [])
		assert.doesNotMatch(descriptor.template.content, /mshost-screen-viewing/)
		assert.match(descriptor.script.content, /SCREEN_EXIT_EVENT/)
		const mod = { exports: {} }
		const local = { attributes: { peerId: 'local' } }
		const dependency = name => name.endsWith('ScreenShareViewing.js') ? policy
			: name.endsWith('awaitScreenFrame.js') ? { awaitScreenFrame: async () => {} }
			: name === '@nextcloud/initial-state' ? { loadState: () => ({}) }
				: name.endsWith('webrtc/index.js') ? { localCallParticipantModel: local } : {}
		new Function('require', 'module', 'exports', esbuild.transformSync(descriptor.script.content, { format: 'cjs' }).code)(dependency, mod, mod.exports)
		const view = mod.exports.default
		let starts = 0, stops = 0
		const vm = { token: 'call-a', screens: [], watchedScreenId: null, sharedDatas: { A: {}, B: {}, C: {} }, localSharedData: {}, callParticipantModels: ['A', 'B', 'C'].map(peerId => ({ attributes: { peerId }, setScreenReceiving(enabled) { this.receiving = enabled } })), localCallParticipantModel: local, _setPromotedParticipant() {}, callViewStore: { setSelectedVideoPeerId() {}, startPresentation() { starts++ }, stopPresentation() { stops++ }, presentationStarted: false } }
		for (const name of ['_applyScreenViewing', '_setScreenAvailable', '_setScreenVisible', '_switchScreenToId', '_cancelScreenJoin', 'exitScreenViewing']) vm[name] = view.methods[name].bind(vm)
		vm._setScreenAvailable('A', true)
		vm._setScreenAvailable('B', true)
		assert.equal(vm.watchedScreenId, 'A'); assert.equal(starts, 1)
		assert(policy.isScreenWatched('call-a', 'A')); assert(!policy.isScreenWatched('call-b', 'A'))
		assert.equal(vm.callParticipantModels[0].receiving, true); assert.equal(vm.callParticipantModels[1].receiving, false)
		assert(vm.sharedDatas.A.screenVisible); assert(!vm.sharedDatas.B.screenVisible)
		vm.exitScreenViewing()
		assert(vm.callParticipantModels.every(model => !model.receiving))
		assert.equal(stops, 1); assert.equal(vm.watchedScreenId, null)
		assert(!policy.isScreenWatched('call-a', 'A')); assert(!vm.sharedDatas.A.screenVisible)
		vm._setScreenAvailable('B', true)
		assert.equal(vm.watchedScreenId, null)
		vm._setScreenAvailable('C', true)
		assert.equal(vm.watchedScreenId, 'C')
		vm._setScreenAvailable('C', false)
		assert.equal(vm.watchedScreenId, 'A')
		await vm._switchScreenToId('B')
		assert.equal(vm.watchedScreenId, 'B'); assert(policy.isScreenWatched('call-a', 'B'))
		assert.equal(view.computed.shownRemoteScreenPeerId.call(vm), 'B')
	} finally { global.window = oldWindow }
})
