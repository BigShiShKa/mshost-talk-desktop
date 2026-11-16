/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { MediaPreferences } = require('./load-module.cjs')(path.join(__dirname, '../talk-patches/files/src/utils/media/MediaPreferences.js'))
test('microphone defaults, clamps and persists independently across accounts', () => {
	assert.equal(typeof MediaPreferences, 'function', 'media preferences are missing')
	const data = new Map()
	const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
	const a = new MediaPreferences(storage, 'https://one.example', 'alice')
	const b = new MediaPreferences(storage, 'https://one.example', 'bob')
	assert.equal(a.getMicrophoneVolume(), 100)
	a.setMicrophoneVolume(45)
	assert.equal(a.getMicrophoneVolume(), 45)
	assert.equal(b.getMicrophoneVolume(), 100)
	a.setMicrophoneVolume(-10)
	assert.equal(a.getMicrophoneVolume(), 0)
	a.setMicrophoneVolume(200)
	assert.equal(a.getMicrophoneVolume(), 100)
	data.set(a.key('microphone'), 'broken')
	assert.equal(a.getMicrophoneVolume(), 100)
})
test('participant volume is scoped by server, actor identity and guest call', () => {
	assert.equal(typeof MediaPreferences, 'function')
	const data = new Map()
	const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
	const a = new MediaPreferences(storage, 'https://one.example', 'alice')
	const otherServer = new MediaPreferences(storage, 'https://two.example', 'alice')
	const user = { actorType: 'users', actorId: 'bob' }
	a.setParticipantVolume(user, 175)
	assert.equal(a.getParticipantVolume(user), 175)
	assert.equal(otherServer.getParticipantVolume(user), 100)
	assert.equal(a.getParticipantVolume({ actorType: 'users', actorId: 'other' }), 100)
	a.setParticipantVolume({ actorType: 'guests', actorId: 'guest', token: 'call-a' }, 0)
	assert.equal(a.getParticipantVolume({ actorType: 'guests', actorId: 'guest', token: 'call-b' }), 100)
	a.setParticipantVolume(user, 999)
	assert.equal(a.getParticipantVolume(user), 200)
})
