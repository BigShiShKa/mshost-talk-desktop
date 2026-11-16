/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const vue = require('vue')

function picker(sources) {
	const file = path.resolve(__dirname, '../../src/talk/renderer/screensharing/DesktopMediaSourceDialog.vue')
	const script = require('@vue/compiler-sfc').parse(fs.readFileSync(file, 'utf8')).descriptor.scriptSetup.content
	const code = esbuild.transformSync(`${script}\nexport { sources, selectedSourceId, audioMode, requestDesktopCapturerSources }`, { loader: 'ts', format: 'cjs' }).code
	const mod = { exports: {} }
	const dependencies = {
		vue,
		'@nextcloud/auth': { getCurrentUser: () => ({ uid: 'fixture' }) },
		'@nextcloud/l10n': { t: (_app, text) => text },
		'@vueuse/core': { useWindowFocus: () => vue.ref(false) },
		'./screensharing.profile.ts': require('./load-module.cjs')(path.resolve(path.dirname(file), 'screensharing.profile.ts')),
	}
	const window = { location: { origin: 'https://fixture.invalid' }, systemInfo: { isWindows: true, isMac: false, isWayland: false }, TALK_DESKTOP: { audioCaptureSupport: async () => ({ supported: true }), getDesktopCapturerSources: async () => sources } }
	new Function('require', 'module', 'exports', 'window', 'localStorage', 'defineEmits', code)(name => dependencies[name] ?? {}, mod, mod.exports, window, { getItem: () => null }, () => () => {})
	return mod.exports
}

test('Windows picker offers each physical screen once and keeps audio as a separate selection', async () => {
	const choices = picker([{ id: 'screen:123:0', name: 'Screen 1' }, { id: 'screen:456:0', name: 'Screen 2' }, { id: 'window:789:0', name: 'Application' }])
	await choices.requestDesktopCapturerSources()
	assert.deepEqual(choices.sources.value.map(source => source.id), ['screen:123:0', 'screen:456:0', 'window:789:0'])
	assert.equal(choices.selectedSourceId.value, 'screen:123:0')
	assert.equal(choices.audioMode.value, 'none')
	choices.audioMode.value = 'system-excluding-talk'
	assert.equal(choices.selectedSourceId.value, 'screen:123:0', 'audio must not select a different video source')
})
