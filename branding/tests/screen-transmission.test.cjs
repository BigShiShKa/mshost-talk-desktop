/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const esbuild = require('esbuild')

test('desktop capture favors screen detail when the encoder must reduce quality', async () => {
	// Changing the capture hint back to motion permits encoder downscaling,
	// even when the source track still reports its selected full resolution.
	const bundle = esbuild.buildSync({
		entryPoints: [path.join(__dirname, '../../src/talk/renderer/screensharing/captureDesktopMedia.ts')],
		bundle: true,
		write: false,
		format: 'cjs',
		platform: 'node',
		external: ['@nextcloud/dialogs', './audioCaptureClient.ts', './captureDimensions.ts'],
		logLevel: 'silent',
	}).outputFiles[0].text
	const video = { kind: 'video', contentHint: '', async applyConstraints() {}, stop() {} }
	const stream = { getVideoTracks: () => [video], getTracks: () => [video] }
	const module = { exports: {} }
	const dependencies = {
		'@nextcloud/dialogs': { showError: message => assert.fail(message) },
		'./audioCaptureClient.ts': { createApplicationAudio: () => assert.fail('audio was not requested') },
		'./captureDimensions.ts': { captureDimensions: async () => ({ width: 1920, height: 1080 }) },
	}
	new Function('require', 'module', 'exports', 'navigator', bundle)(
		name => { assert(name in dependencies, `unexpected dependency: ${name}`); return dependencies[name] },
		module, module.exports, { mediaDevices: { getUserMedia: async () => stream } },
	)
	const captured = await module.exports.captureDesktopMedia({ sourceId: 'window:123:0', profile: { fps: 60, height: 1080 }, audioMode: 'none' })
	assert.equal(captured, stream)
	assert.equal(captured.getVideoTracks()[0].contentHint, 'detail')
})
