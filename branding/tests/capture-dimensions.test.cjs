/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { captureDimensions } = require('./load-module.cjs')(path.join(__dirname, '../../src/talk/renderer/screensharing/captureDimensions.ts'))
test('capture sizing waits for a real frame instead of initial placeholder track settings', async t => {
	assert.equal(typeof captureDimensions, 'function')
	const previous = global.document
	const video = { muted: false, srcObject: null, play: async () => {}, pause() { this.paused = true }, requestVideoFrameCallback(callback) { queueMicrotask(() => callback(0, { width: 640, height: 480 })); return 1 }, cancelVideoFrameCallback() {} }
	global.document = { createElement: () => video }
	t.after(() => { global.document = previous })
	const stream = { getVideoTracks: () => [{ getSettings: () => ({ width: 1920, height: 1080 }) }] }
	assert.deepEqual(await captureDimensions(stream), { width: 640, height: 480 })
	assert.equal(video.srcObject, null)
	assert.equal(video.paused, true)
})
