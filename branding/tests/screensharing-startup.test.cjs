/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const esbuild = require('esbuild')

test('registering desktop capture does not initialize user-dependent dialogs before page setup', async () => {
	const result = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/talk/renderer/screensharing/screensharing.module.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue', '*.vue', '@nextcloud/dialogs'], logLevel: 'silent' })
	let dialogImports = 0
	const module = { exports: {} }
	new Function('require', 'module', 'exports', result.outputFiles[0].text)(name => {
		if (name === '@nextcloud/dialogs') { dialogImports++; return { showError() {} } }
		return require(name)
	}, module, module.exports)
	assert.equal(dialogImports, 0, 'global capture registration must not eagerly import libraries that detect and cache the current user')
	assert.equal(typeof module.exports.getDesktopMediaSource, 'function')
	assert.equal(typeof module.exports.captureDesktopMedia, 'function')
	await assert.rejects(module.exports.captureDesktopMedia({ sourceId: '' }), { name: 'NotAllowedError' })
	assert(dialogImports > 0, 'capture implementation loads on actual use after page setup')
})
