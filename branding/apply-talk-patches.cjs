/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const digest = data => crypto.createHash('sha256').update(data).digest('hex')
const markerName = '.mshost-generated.json'

function inside(root, relative) {
	if (typeof relative !== 'string' || !relative || relative.includes('\\') || path.isAbsolute(relative)
		|| relative.split('/').some(part => part === '..' || part === '.' || !part)) throw new Error('Invalid patch path')
	const result = path.resolve(root, relative)
	if (!result.startsWith(path.resolve(root) + path.sep)) throw new Error('Patch path escapes root')
	return result
}

function prepareTalk({ sourceRoot, targetRoot, patchRoot } = {}) {
	sourceRoot = path.resolve(sourceRoot ?? path.join(__dirname, '../node_modules/@nextcloud/talk'))
	targetRoot = path.resolve(targetRoot ?? path.join(__dirname, '../spreed'))
	patchRoot = path.resolve(patchRoot ?? path.join(__dirname, 'talk-patches'))
	if (sourceRoot === targetRoot || sourceRoot.startsWith(targetRoot + path.sep) || targetRoot.startsWith(sourceRoot + path.sep)) throw new Error('Source and generated paths must be separate')
	const manifestText = fs.readFileSync(path.join(patchRoot, 'manifest.json'), 'utf8')
	const manifest = JSON.parse(manifestText)
	if (JSON.parse(fs.readFileSync(path.join(sourceRoot, 'package.json'))).version !== manifest.version) throw new Error('Unexpected Talk base version')
	const prepared = new Map()
	for (const file of manifest.files) {
		const source = inside(sourceRoot, file.path)
		let text
		if (file.source) {
			if (fs.existsSync(source)) throw new Error(`New patch file already exists in base: ${file.path}`)
			text = fs.readFileSync(inside(patchRoot, file.source), 'utf8')
		} else {
			text = fs.readFileSync(source, 'utf8')
			if (digest(text) !== file.sha256) throw new Error(`Unexpected Talk base hash: ${file.path}`)
			for (const edit of file.edits) {
				if (!edit.find || text.split(edit.find).length !== 2) throw new Error(`Patch context not unique: ${file.path}`)
				text = text.replace(edit.find, edit.replace)
			}
		}
		prepared.set(file.path, text)
	}
	const signature = digest('mshost-patcher-v3' + manifestText + [...prepared].map(([name, text]) => name + digest(text)).join(''))
	const outputHashes = Object.fromEntries([...prepared].map(([name, text]) => [name, digest(text)]))
	if (fs.existsSync(targetRoot)) {
		const marker = path.join(targetRoot, markerName)
		if (!fs.existsSync(marker) || fs.lstatSync(targetRoot).isSymbolicLink()) throw new Error('Unmanaged/unrecognized Talk output; refusing to replace it')
		const previous = JSON.parse(fs.readFileSync(marker, 'utf8'))
		if (previous.sourceRoot !== sourceRoot) throw new Error('Unmanaged Talk output belongs to a different source')
		if (previous.signature === signature && Object.entries(outputHashes).every(([name, hash]) => fs.existsSync(inside(targetRoot, name)) && digest(fs.readFileSync(inside(targetRoot, name))) === hash)) return targetRoot
	}
	const staging = `${targetRoot}.mshost-${crypto.randomUUID()}`
	const backup = `${targetRoot}.mshost-backup-${crypto.randomUUID()}`
	function removeOwned(dir) {
		const resolved = path.resolve(dir)
		if (!resolved.startsWith(targetRoot + '.mshost-') || path.dirname(resolved) !== path.dirname(targetRoot)) throw new Error('Unsafe generated cleanup path')
		if (fs.existsSync(dir)) fs.rmSync(resolved, { recursive: true, force: true })
	}
	try {
		fs.cpSync(sourceRoot, staging, { recursive: true, filter: source => {
			const relative = path.relative(sourceRoot, source)
			if (relative.split(path.sep).some(part => part === '.git')) return false
			if (fs.lstatSync(source).isSymbolicLink()) throw new Error('Symlink in Talk source')
			return true
		} })
		for (const [name, text] of prepared) {
			const file = inside(staging, name)
			fs.mkdirSync(path.dirname(file), { recursive: true })
			fs.writeFileSync(file, text)
		}
		fs.writeFileSync(path.join(staging, markerName), JSON.stringify({ sourceRoot, signature, outputHashes }))
		if (fs.existsSync(targetRoot)) fs.renameSync(targetRoot, backup)
		try { fs.renameSync(staging, targetRoot) } catch (error) {
			if (fs.existsSync(backup)) fs.renameSync(backup, targetRoot)
			throw error
		}
		removeOwned(backup)
		return targetRoot
	} finally { removeOwned(staging) }
}

module.exports = { prepareTalk }
if (require.main === module) console.log(prepareTalk())
