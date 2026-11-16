/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { profileConstraints, validateSelection } = require('./load-module.cjs')(path.join(__dirname, '../../src/talk/renderer/screensharing/screensharing.profile.ts'))
test('all eight profiles constrain moving content without stretching or upscaling', () => {
	assert.equal(typeof profileConstraints, 'function', 'screen quality choices are missing')
	for (const fps of [30, 60]) for (const height of [360, 480, 720, 1080]) {
		const result = profileConstraints({ fps, height }, 1920, 1080)
		assert.equal(result.height.max, height)
		assert.equal(result.frameRate.max, fps)
		assert(Math.abs(result.width.max / height - 16 / 9) < 0.01)
	}
	assert.deepEqual(profileConstraints({ fps: 60, height: 1080 }, 640, 480).height, { ideal: 480, max: 480 })
	assert.equal(profileConstraints({ fps: 30, height: 720 }, 1080, 1920).width.max, 404)
})
test('invalid profiles and incompatible source/audio combinations are refused', () => {
	assert.equal(typeof validateSelection, 'function')
	const profile = { fps: 60, height: 1080 }
	assert.equal(validateSelection({ sourceId: 'window:123:0', profile, audioMode: 'application' }).audioMode, 'application')
	assert.throws(() => validateSelection({ sourceId: 'screen:0:0', profile, audioMode: 'application' }))
	assert.throws(() => validateSelection({ sourceId: 'window:123:0', profile, audioMode: 'system-excluding-talk' }))
	assert.throws(() => validateSelection({ sourceId: 'window:123:0', profile: { fps: 120, height: 1080 }, audioMode: 'none' }))
	assert.throws(() => validateSelection({ sourceId: 'window:../../../bad', profile, audioMode: 'none' }))
})
