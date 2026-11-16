/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const patcherFile = path.join(__dirname, '../apply-talk-patches.cjs')
const patcher = fs.existsSync(patcherFile) ? require(patcherFile) : {}

function fixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-patches-'))
	t.after(() => fs.rmSync(root, { recursive: true, force: true }))
	const sourceRoot = path.join(root, 'upstream')
	const targetRoot = path.join(root, 'spreed')
	const patchRoot = path.join(root, 'patches')
	fs.mkdirSync(sourceRoot)
	fs.mkdirSync(patchRoot)
	fs.writeFileSync(path.join(sourceRoot, 'package.json'), '{"version":"25.0.7"}')
	fs.writeFileSync(path.join(sourceRoot, 'entry.js'), 'export const level = 1\n')
	const manifest = { version: '25.0.7', files: [{ path: 'entry.js', sha256: crypto.createHash('sha256').update('export const level = 1\n').digest('hex'), edits: [{ find: 'level = 1', replace: 'level = 2' }] }] }
	fs.writeFileSync(path.join(patchRoot, 'manifest.json'), JSON.stringify(manifest))
	return { sourceRoot, targetRoot, patchRoot, manifest }
}

test('prepares and reuses patched Talk without changing upstream', t => {
	assert.equal(typeof patcher.prepareTalk, 'function', 'patch preparation is not implemented')
	const f = fixture(t)
	patcher.prepareTalk(f)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'entry.js'), 'utf8'), 'export const level = 2\n')
	assert.equal(fs.readFileSync(path.join(f.sourceRoot, 'entry.js'), 'utf8'), 'export const level = 1\n')
	patcher.prepareTalk(f)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'entry.js'), 'utf8'), 'export const level = 2\n')
})

test('unexpected upstream fails before existing prepared copy is changed', t => {
	assert.equal(typeof patcher.prepareTalk, 'function')
	const f = fixture(t)
	patcher.prepareTalk(f)
	fs.writeFileSync(path.join(f.sourceRoot, 'entry.js'), 'unexpected upstream\n')
	assert.throws(() => patcher.prepareTalk(f), /hash|base/i)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'entry.js'), 'utf8'), 'export const level = 2\n')
})

test('rejects path traversal and unrecognized existing output', t => {
	assert.equal(typeof patcher.prepareTalk, 'function')
	const f = fixture(t)
	f.manifest.files[0].path = '../outside.js'
	fs.writeFileSync(path.join(f.patchRoot, 'manifest.json'), JSON.stringify(f.manifest))
	assert.throws(() => patcher.prepareTalk(f), /path/i)
	f.manifest.files[0].path = 'entry.js'
	fs.writeFileSync(path.join(f.patchRoot, 'manifest.json'), JSON.stringify(f.manifest))
	fs.mkdirSync(f.targetRoot)
	fs.writeFileSync(path.join(f.targetRoot, 'user-file'), 'preserve')
	assert.throws(() => patcher.prepareTalk(f), /unrecognized|unmanaged/i)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'user-file'), 'utf8'), 'preserve')
})

test('detects modified generated files instead of silently using them', t => {
	assert.equal(typeof patcher.prepareTalk, 'function')
	const f = fixture(t)
	patcher.prepareTalk(f)
	fs.writeFileSync(path.join(f.targetRoot, 'entry.js'), 'tampered')
	patcher.prepareTalk(f)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'entry.js'), 'utf8'), 'export const level = 2\n')
})

test('prepared Talk resolves exact installed dependencies and leaves upstream unchanged', t => {
	const f = fixture(t)
	fs.mkdirSync(path.join(f.sourceRoot, 'node_modules'))
	fs.writeFileSync(path.join(f.sourceRoot, 'node_modules', 'dependency-fixture'), 'immutable')
	patcher.prepareTalk(f)
	assert.equal(fs.readFileSync(path.join(f.targetRoot, 'node_modules', 'dependency-fixture'), 'utf8'), 'immutable')
})
