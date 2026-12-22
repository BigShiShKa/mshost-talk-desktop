/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')

test('actual participant player routes independent voice and screen gains and cleans them up', () => {
	const previousWindow = global.window, previousAudio = global.HTMLAudioElement
	global.window = new EventTarget()
	global.HTMLAudioElement = class {}
	const source = fs.readFileSync(path.join(__dirname, '../../spreed/src/utils/webrtc/CallParticipantsAudioPlayer.js'), 'utf8')
	let voicePercent = 100, screenPercent = 100
	let watched = true
	class Gain {
		constructor(stream) { this.stream = { processed: stream }; this.percent = 100 }
		setVolume(value) { this.percent = value }
		destroy() { this.destroyed = true }
	}
	const dependencies = {
		'../media/ScreenShareViewing.js': { SCREEN_VIEWING_EVENT: 'viewing', isScreenWatched: (token, peer) => watched && token === 'call-a' && peer === 'peer' },
		'../attachmediastream.js': stream => Object.assign(new HTMLAudioElement(), { srcObject: stream }),
		'../webrtc/index.js': { mediaDevicesManager: { attributes: { audioOutputId: 'default' }, isAudioOutputSelectSupported: false }, localMediaModel: { get: () => 'call-a' } },
		'../media/ParticipantVoiceGain.js': Gain,
		'../media/mshostMediaSettings.js': { mediaPreferences: () => ({ getParticipantVolume: () => voicePercent, getScreenVolume: () => screenPercent }), PARTICIPANT_VOLUME_EVENT: 'voice', SCREEN_VOLUME_EVENT: 'screen' },
	}
	const module = { exports: {} }
	new Function('require', 'module', 'exports', esbuild.transformSync(source, { format: 'cjs' }).code)(name => dependencies[name], module, module.exports)
	const collection = new EventEmitter()
	const model = Object.assign(new EventEmitter(), { get: key => ({ peerId: 'peer', actorType: 'users', actorId: 'other', audioAvailable: true, stream: { getAudioTracks: () => [{}] }, screen: { getAudioTracks: () => [{}] } })[key] })
	collection.callParticipantModels = [model]
	let player
	try {
		player = new module.exports.default(collection)
		const voice = player._voiceGains.get('peer-stream'), screen = player._voiceGains.get('peer-screen')
		assert(screen, 'screen audio must have its own gain')
		voicePercent = 150; window.dispatchEvent(new Event('voice'))
		assert.equal(voice.percent, 150); assert.equal(screen.percent, 100)
		screenPercent = 35; window.dispatchEvent(new Event('screen'))
		assert.equal(voice.percent, 150); assert.equal(screen.percent, 35)
		watched = false; window.dispatchEvent(new Event('viewing'))
		assert.equal(voice.percent, 150); assert.equal(screen.percent, 0)
		screenPercent = 70; window.dispatchEvent(new Event('screen'))
		assert.equal(screen.percent, 0, 'volume changes must not unmute an unwatched share')
		watched = true; window.dispatchEvent(new Event('viewing'))
		assert.equal(screen.percent, 70, 'rejoining restores the saved share volume')
		player.destroy(); player = null
		assert(voice.destroyed && screen.destroyed)
	} finally { player?.destroy(); global.window = previousWindow; global.HTMLAudioElement = previousAudio }
})
