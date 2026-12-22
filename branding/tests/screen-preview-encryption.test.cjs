/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild')
const Olm = require('@matrix-org/olm')
const { EventEmitter } = require('node:events')
const load = require('./load-module.cjs')

test('preview uses real existing Olm sessions, binds purpose and sender, and refuses missing sessions/plaintext', async () => {
	await Olm.init()
	const source = fs.readFileSync(path.join(__dirname, '../../spreed/src/utils/e2ee/encryption.js'), 'utf8')
	const mod = { exports: {} }
	new Function('require', 'module', 'exports', esbuild.transformSync(source, { format: 'cjs' }).code)(name => name === '@matrix-org/olm' ? Olm : {}, mod, mod.exports)
	const Encryption = mod.exports.default
	assert.equal(typeof Encryption.prototype.encryptScreenPreview, 'function')
	const a = new Olm.Account(), b = new Olm.Account(), outbound = new Olm.Session(), inbound = new Olm.Session()
	try {
		a.create(); b.create(); b.generate_one_time_keys(1)
		outbound.create_outbound(a, JSON.parse(b.identity_keys()).curve25519, Object.values(JSON.parse(b.one_time_keys()).curve25519)[0])
		const hello = outbound.encrypt('hello'); inbound.create_inbound(b, hello.body); inbound.decrypt(hello.type, hello.body)
		const sender = Object.assign(Object.create(Encryption.prototype), { _sessions: { bob: { session: outbound } } })
		const receiver = Object.assign(Object.create(Encryption.prototype), { _sessions: { alice: { session: inbound } } })
		const value = { version: 1, shareId: 'selected-window', revision: 1, image: 'private image bytes' }
		const wire = sender.encryptScreenPreview('bob', value)
		assert(!JSON.stringify(wire).includes(value.image))
		assert.deepEqual(receiver.decryptScreenPreview('alice', wire), value)
		assert.equal(receiver.decryptScreenPreview('other', wire), null)
		assert.equal(receiver.decryptScreenPreview('alice', value), null)
		assert.equal(sender.encryptScreenPreview('unknown', value), null)
		const other = outbound.encrypt(JSON.stringify({ purpose: 'unrelated', value }))
		assert.equal(receiver.decryptScreenPreview('alice', { version: 1, encrypted: true, ciphertext: other }), null)

		const { ScreenPreviewService } = load(path.join(__dirname, '../talk-patches/files/src/utils/media/ScreenPreviewService.js'))
		const jpeg = { width: 320, height: 180, image: 'data:image/jpeg;base64,' + Buffer.from([255,216,255,192,0,17,8,0,180,1,64,3,1,17,0,2,17,0,3,17,0,255,217]).toString('base64') }
		const clients = new Map(), envelopes = []
		function endpoint(id, remote, encryption) {
			const model = Object.assign(new EventEmitter(), { attributes: { peerId: remote, screenPreview: null }, get(key) { return this.attributes[key] }, set(key,v) { this.attributes[key] = v } })
			const participants = Object.assign(new EventEmitter(), { callParticipantModels: [model], get: peer => peer === remote ? model : undefined })
			const signaling = new EventEmitter()
			signaling.on('message', m => { if (m.to) { envelopes.push(m); clients.get(m.to)?.signaling.emit('message', { from: id, type: m.type, payload: m.payload }) } })
			const webrtc = Object.assign(new EventEmitter(), { getLocalScreen: () => null, screenPreviewEncryptionRequired: true, screenPreviewEncryption: encryption, sendToAll: () => assert.fail('encrypted preview broadcast in plaintext') })
			const endpoint = { signaling, model }; clients.set(id, endpoint)
			endpoint.service = new ScreenPreviewService({ webrtc, signaling, participants, isInCall: () => true, capture: async () => jpeg, clock: { now: () => 10000, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} } })
			return endpoint
		}
		const publisher = endpoint('alice', 'bob', sender), viewer = endpoint('bob', 'alice', receiver)
		try {
			publisher.service.start({})
			for (let i = 0; i < 6; i++) await Promise.resolve()
			assert.equal(viewer.model.get('screenPreview').image, jpeg.image, 'real Olm preview did not reach receiver service')
			assert(!JSON.stringify(envelopes).includes('data:image'))
			publisher.service.stop(); assert.equal(viewer.model.get('screenPreview'), null)
		} finally { publisher.service.destroy(); viewer.service.destroy() }
	} finally { outbound.free(); inbound.free(); a.free(); b.free() }
})
