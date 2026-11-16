/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { default: ParticipantVoiceGain } = require('./load-module.cjs')(path.join(__dirname, '../talk-patches/files/src/utils/media/ParticipantVoiceGain.js'))
test('separate participant gains can amplify, mute and dispose without stopping remote source', t => {
	assert.equal(typeof ParticipantVoiceGain, 'function', 'per participant gain is missing')
	const previous = global.window
	const contexts = []
	global.window = { AudioContext: class {
		state = 'running'
		constructor() { contexts.push(this) }
		createMediaStreamSource() { return { connect() {}, disconnect() {} } }
		createGain() { return this.gain = { gain: { value: 1 }, connect() {}, disconnect() {} } }
		createMediaStreamDestination() { return { stream: { getTracks: () => [] } } }
		close() { this.closed = true; return Promise.resolve() }
	} }
	t.after(() => { global.window = previous })
	let sourceStopped = false
	const source = { getTracks: () => [{ stop: () => { sourceStopped = true } }] }
	const a = new ParticipantVoiceGain(source, 150)
	const b = new ParticipantVoiceGain(source, 25)
	assert.equal(contexts[0].gain.gain.value, 1.5)
	assert.equal(contexts[1].gain.gain.value, 0.25)
	a.setVolume(0)
	assert.equal(contexts[0].gain.gain.value, 0)
	assert.equal(contexts[1].gain.gain.value, 0.25)
	a.destroy()
	assert.equal(contexts[0].closed, true)
	assert.equal(sourceStopped, false)
	b.destroy()
})
