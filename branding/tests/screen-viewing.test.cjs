/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { updateScreenAvailability, selectScreen, exitScreen } = require('./load-module.cjs')(path.join(__dirname, '../talk-patches/files/src/utils/media/ScreenShareViewing.js'))

test('watching stays on A, exit waits for a new share, ending selection falls back', () => {
	let state = { screens: [], watchedScreenId: null }
	state = updateScreenAvailability(state, 'A', true)
	assert.equal(state.watchedScreenId, 'A')
	state = updateScreenAvailability(state, 'B', true)
	assert.equal(state.watchedScreenId, 'A')
	state = exitScreen(state)
	state = updateScreenAvailability(state, 'B', true)
	assert.equal(state.watchedScreenId, null, 'stream updates must not count as new demonstrations')
	assert.deepEqual(state.screens, ['A', 'B'])
	state = updateScreenAvailability(state, 'C', true)
	assert.equal(state.watchedScreenId, 'C')
	state = updateScreenAvailability(state, 'C', false)
	assert.equal(state.watchedScreenId, 'A')
	state = selectScreen(state, 'B')
	assert.equal(state.watchedScreenId, 'B')
	assert.equal(selectScreen(state, 'missing').watchedScreenId, 'B')
	state = updateScreenAvailability(state, 'A', false)
	assert.equal(state.watchedScreenId, 'B')
	state = updateScreenAvailability(state, 'B', false)
	assert.deepEqual(state, { screens: [], watchedScreenId: null })
	assert.equal(updateScreenAvailability(state, 'B', true).watchedScreenId, 'B')
})

test('ending an unwatched share after exit does not reopen an existing one', () => {
	let state = { screens: ['A', 'B'], watchedScreenId: null }
	state = updateScreenAvailability(state, 'A', false)
	assert.equal(state.watchedScreenId, null)
	state = updateScreenAvailability(state, 'A', true)
	assert.equal(state.watchedScreenId, 'A', 'a restarted share counts as new')
})
