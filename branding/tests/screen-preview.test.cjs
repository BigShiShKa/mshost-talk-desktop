/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const path = require('node:path')
const load = require('./load-module.cjs')
const api = load(path.join(__dirname, '../talk-patches/files/src/utils/media/ScreenPreviewService.js'))
const image = (width = 320, height = 180) => ({ image: 'data:image/jpeg;base64,' + Buffer.from([255,216,255,192,0,17,8,height>>8,height&255,width>>8,width&255,3,1,17,0,2,17,0,3,17,0,255,217]).toString('base64'), width, height })
const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }
function fixture(capture) {
	let now = 10000, next = 1
	const intervals = new Map(), timers = new Map()
	const clock = { now: () => now, setInterval: (fn, ms) => { assert.equal(ms, 60000); const id = next++; intervals.set(id, fn); return id }, clearInterval: id => intervals.delete(id), setTimeout: (fn, ms) => { const id = next++; timers.set(id, fn); return id }, clearTimeout: id => timers.delete(id) }
	const models = new Map(['alice','bob'].map(id => [id, Object.assign(new EventEmitter(), { attributes: { peerId: id, screenPreview: null }, get(key) { return this.attributes[key] }, set(key,value) { this.attributes[key] = value } })]))
	const participants = Object.assign(new EventEmitter(), { callParticipantModels: [...models.values()], get: id => models.get(id) })
	const stream = { name: 'selected window' }, sent = []
	const webrtc = Object.assign(new EventEmitter(), { getLocalScreen: () => stream, sendToAll: (type,payload) => sent.push({ type,payload }) })
	const signaling = new EventEmitter(), directed = []
	signaling.on('message', message => { if (message.to) directed.push(message) })
	const service = new api.ScreenPreviewService({ webrtc, signaling, participants, capture, clock, isInCall: () => true })
	return { service, models, webrtc, signaling, participants, sent, directed, intervals, timers, tick: async () => { now += 60000; for (const fn of intervals.values()) fn(); await settle() } }
}

test('publisher captures the selected stream at start and every minute, sends cached image to late viewers, cleans up', async () => {
	assert.equal(typeof api.ScreenPreviewService, 'function')
	let captures = 0
	const f = fixture(async stream => { assert.equal(stream.name, 'selected window'); captures++; return image() })
	try {
		await settle(); assert.equal(captures, 1); assert.equal(f.sent.length, 1)
		assert.equal(f.sent[0].type, api.SCREEN_PREVIEW_MESSAGE)
		await f.tick(); assert.equal(captures, 2); assert.equal(f.sent[1].payload.revision, 2)
		f.signaling.emit('message', { from: 'bob', type: api.SCREEN_PREVIEW_REQUEST, payload: { version: 1 } })
		assert.equal(captures, 2, 'late join uses cached image instead of a new capture')
		assert.equal(f.directed.at(-1).to, 'bob'); assert.equal(f.directed.at(-1).payload.image, f.sent[1].payload.image)
		f.webrtc.emit('localScreenStopped'); const before = f.sent.length
		await f.tick(); assert.equal(captures, 2); assert.equal(f.sent.length, before)
	} finally { f.service.destroy() }
	assert.equal(f.intervals.size, 0); assert.equal(f.timers.size, 0)
	assert.equal(f.signaling.listenerCount('message'), 1, 'service listener removed, fixture observer retained')
})

test('received images belong to authenticated sender; reject malformed/oversized/stale images and clear on stop', async () => {
	assert.equal(typeof api.ScreenPreviewService, 'function')
	const f = fixture(async () => image())
	try {
		const packet = { version: 1, shareId: 'share-a', revision: 1, ...image() }
		const receive = (payload, from = 'alice') => f.signaling.emit('message', { from, type: api.SCREEN_PREVIEW_MESSAGE, payload })
		receive(packet, 'unknown'); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive({ ...packet, image: 'https://example.invalid/image.jpg' }); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive({ ...packet, width: 99999 }); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive({ ...packet, ...image(999,999) }); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive({ ...packet, image: 'data:image/jpeg;base64,'+'A'.repeat(40000) }); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive(packet); assert.equal(f.models.get('alice').get('screenPreview').revision, 1)
		assert.equal(f.models.get('bob').get('screenPreview'), null)
		receive({ ...packet, revision: 2 }); receive(packet); assert.equal(f.models.get('alice').get('screenPreview').revision, 2)
		receive({ version: 1, shareId: 'share-a', revision: 3, ended: true }); assert.equal(f.models.get('alice').get('screenPreview'), null)
		receive({ ...packet, revision: 4 }); assert.equal(f.models.get('alice').get('screenPreview'), null, 'stopped generation must not reappear')
	} finally { f.service.destroy() }
})

test('stopping while snapshot is pending never sends its late result', async () => {
	assert.equal(typeof api.ScreenPreviewService, 'function')
	let complete, signal
	const f = fixture((stream, options) => { signal = options.signal; return new Promise(resolve => { complete = resolve }) })
	f.webrtc.emit('localScreenStopped'); assert(signal.aborted)
	const count = f.sent.length; complete(image()); await settle(); assert.equal(f.sent.length, count)
	f.service.destroy()
})

test('encrypted calls never broadcast plaintext images and wait for a peer encryption session', async () => {
	const f = fixture(async () => image())
	f.webrtc.screenPreviewEncryptionRequired = true
	try {
		await settle(); assert.equal(f.sent.length, 0, 'no plaintext broadcast while E2EE is required')
		const encrypted = []
		f.webrtc.screenPreviewEncryption = { encryptScreenPreview(to, value) { encrypted.push({ to,value }); return { version: 1, encrypted: true, ciphertext: { type: 1, body: 'opaque' } } }, decryptScreenPreview() { return null } }
		f.signaling.emit('message', { from: 'bob', type: api.SCREEN_PREVIEW_REQUEST, payload: { version: 1 } })
		assert.equal(encrypted.length, 1); assert.equal(encrypted[0].to, 'bob')
		assert(!JSON.stringify(f.directed.filter(m => m.type === api.SCREEN_PREVIEW_MESSAGE)).includes('data:image'))
		f.signaling.emit('message', { from: 'alice', type: api.SCREEN_PREVIEW_MESSAGE, payload: { version: 1, shareId: 'plain', revision: 1, ...image() } })
		assert.equal(f.models.get('alice').get('screenPreview'), null, 'plaintext is not accepted in an encrypted call')
	} finally { f.service.destroy() }
})
