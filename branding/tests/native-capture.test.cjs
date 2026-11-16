/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const exe = path.join(__dirname, '../../native/audio-capture/bin/MSHostAudioCapture.exe')
test('Windows capture helper reports support and refuses stale window identities', () => {
	assert(fs.existsSync(exe), 'Windows process capture is not implemented/built')
	const result = spawnSync(exe, ['--check'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
	assert.equal(result.status, 0)
	const info = JSON.parse(result.stdout)
	assert.equal(typeof info.supported, 'boolean')
	assert.equal(info.supported, info.build >= 20348)
	const invalid = spawnSync(exe, ['--capture', 'application', '0', String(process.pid), '0'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
	assert.notEqual(invalid.status, 0)
	assert.equal(invalid.stdout, '', 'invalid source must not produce captured samples')
})
