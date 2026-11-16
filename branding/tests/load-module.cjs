/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const esbuild = require('esbuild')
const fs = require('node:fs')
const path = require('node:path')
module.exports = file => {
	if (!fs.existsSync(file)) return {}
	const result = esbuild.buildSync({ entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' })
	const mod = { exports: {} }
	new Function('require', 'module', 'exports', result.outputFiles[0].text)(require, mod, mod.exports)
	return mod.exports
}
