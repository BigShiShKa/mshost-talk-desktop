/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { assertCaptureSender, captureArguments } = require('./load-module.cjs')(path.join(__dirname, '../../src/app/audioCapture.policy.ts'))
test('only registered main frame at the exact Talk origin and path can capture', () => {
	assert.equal(typeof assertCaptureSender, 'function', 'capture IPC authorization missing')
	assert.doesNotThrow(() => assertCaptureSender(true, true, 'https://cloud.example/talk_desktop__window_talk/index.html#/call/a', 'https://cloud.example/talk_desktop__window_talk/index.html'))
	for (const [registered, main, actual] of [[false, true, 'https://cloud.example/talk_desktop__window_talk/index.html'], [true, false, 'https://cloud.example/talk_desktop__window_talk/index.html'], [true, true, 'https://evil.example/talk_desktop__window_talk/index.html'], [true, true, 'https://cloud.example/settings']]) {
		assert.throws(() => assertCaptureSender(registered, main, actual, 'https://cloud.example/talk_desktop__window_talk/index.html'))
	}
})
test('audio sources come from the main-process snapshot, never a renderer PID', () => {
	assert.equal(typeof captureArguments, 'function')
	const sources = new Map([['window:321:0', { pid: 123, created: '456' }], ['screen:0:0', {}]])
	assert.deepEqual(captureArguments('window:321:0', 'application', sources, 999), ['--capture', 'application', '321', '123', '999', '456'])
	assert.deepEqual(captureArguments('screen:0:0', 'system-excluding-talk', sources, 999), ['--capture', 'system-excluding-talk', '0', '0', '999', '0'])
	assert.throws(() => captureArguments('window:666:0', 'application', sources, 999))
	assert.throws(() => captureArguments('screen:0:0', 'application', sources, 999))
	assert.throws(() => captureArguments('window:321:0', 'application', sources, 123))
})
