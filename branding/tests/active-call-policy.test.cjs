/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { conversationTransition, navigateAfterCallEnd, transferConversation } = require('./load-module.cjs')(path.join(__dirname, '../talk-patches/files/src/utils/activeCallPolicy.js'))
test('browsing B and C preserves call A without joining a second signaling room', () => {
	assert.equal(typeof conversationTransition, 'function', 'persistent call navigation is missing')
	assert.deepEqual(conversationTransition('a', 'b', 'a'), { leave: null, join: null, fetchParticipants: 'b' })
	assert.deepEqual(conversationTransition('b', 'c', 'a'), { leave: null, join: null, fetchParticipants: 'c' })
	assert.deepEqual(conversationTransition('c', 'a', 'a'), { leave: null, join: null, fetchParticipants: 'a' })
	assert.deepEqual(conversationTransition('a', 'b', null), { leave: 'a', join: 'b', fetchParticipants: null })
})
test('explicit breakout transfer prepares and leaves call A then joins target even while browsing B', async () => {
	assert.equal(typeof transferConversation, 'function')
	const state = { token: 'a', transferTarget: null }
	const calls = []
	await transferConversation(state, 'breakout', {
		prepare: async (target, previous) => calls.push(['prepare', target, previous]),
		leave: async previous => { assert.equal(state.transferTarget, 'breakout'); state.token = null; calls.push(['leave', previous]) },
		join: async target => calls.push(['join', target]),
		navigate: async target => calls.push(['navigate', target]),
	})
	assert.deepEqual(calls, [['prepare', 'breakout', 'a'], ['leave', 'a'], ['join', 'breakout'], ['navigate', 'breakout']])
	assert.equal(state.transferTarget, null)
})
test('ending voice room can leave its own view but never replaces another open chat', () => {
	assert.equal(typeof navigateAfterCallEnd, 'function', 'explicit voice-room exit policy is missing')
	assert.equal(navigateAfterCallEnd('a', 'a', true), true)
	assert.equal(navigateAfterCallEnd('b', 'a', true), false)
	assert.equal(navigateAfterCallEnd('a', 'a', false), false)
})
