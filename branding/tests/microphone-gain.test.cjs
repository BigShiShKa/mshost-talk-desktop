/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const load = require('./load-module.cjs')
require('../apply-talk-patches.cjs').prepareTalk()
const { default: MicrophoneGain } = load(path.join(__dirname, '../../spreed/src/utils/media/pipeline/MicrophoneGain.js'))

class Track extends EventTarget {
	id = Math.random().toString()
	enabled = true
	stopped = false
	stop() { this.stopped = true }
}
function audioEnvironment(t) {
	const oldWindow = global.window
	const oldStream = global.MediaStream
	global.MediaStream = class { constructor(tracks) { this.tracks = tracks } getAudioTracks() { return this.tracks } }
	const contexts = []
	global.window = { AudioContext: class {
		currentTime = 0
		state = 'running'
		constructor() { contexts.push(this) }
		createMediaStreamSource() { return { connect() {}, disconnect() {} } }
		createGain() { return this.gain = { gain: { value: 1 }, connect() {}, disconnect() {} } }
		createMediaStreamDestination() { return { stream: new MediaStream([new Track()]) } }
		close() { this.closed = true; return Promise.resolve() }
		resume() { return Promise.resolve() }
	} }
	t.after(() => { global.window = oldWindow; global.MediaStream = oldStream })
	return contexts
}

test('microphone gain changes output without altering or stopping the input device', t => {
	assert.equal(typeof MicrophoneGain, 'function', 'microphone volume is missing')
	const contexts = audioEnvironment(t)
	const input = new Track()
	const node = new MicrophoneGain()
	node._handleInputTrack('default', input)
	node.setGain(0.5)
	assert.equal(contexts[0].gain.gain.value, 0.5)
	assert.notEqual(node.getOutputTrack(), input)
	assert.equal(input.enabled, true)
	assert.equal(input.stopped, false)
	node.setGain(0)
	assert.equal(contexts[0].gain.gain.value, 0)
	node._handleInputTrackEnabled('default', false)
	assert.equal(node.getOutputTrack().enabled, false)
	node.setGain(1)
	assert.equal(node.getOutputTrack().enabled, false)
	node.destroy()
	assert.equal(input.stopped, false)
	assert.equal(contexts[0].closed, true)
})

test('replacement preserves mute and closes processed tracks when capture ends', t => {
	assert.equal(typeof MicrophoneGain, 'function')
	const contexts = audioEnvironment(t)
	const input = new Track()
	const node = new MicrophoneGain()
	node.setGain(0.25)
	node._handleInputTrack('default', input)
	const oldOutput = node.getOutputTrack()
	const replacement = new Track()
	replacement.enabled = false
	node._handleInputTrack('default', replacement)
	assert.equal(oldOutput.stopped, true)
	assert.equal(contexts[0].closed, true)
	assert.equal(contexts[1].gain.gain.value, 0.25)
	assert.equal(node.getOutputTrack().enabled, false)
	node._handleInputTrack('default', null)
	assert.equal(node.getOutputTrack(), null)
	assert.equal(contexts[1].closed, true)
})
