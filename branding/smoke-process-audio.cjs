/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { spawn } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const captureExe = path.join(root, 'native/audio-capture/bin/MSHostAudioCapture.exe')
const toneExe = path.join(root, 'native/audio-capture/build/tests/MSHostToneFixture.exe')
const resultFile = path.resolve(root, '../../Builds/TalkDesktop/process-audio-smoke.json')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
function fixture(frequency) {
	const child = spawn(toneExe, [String(frequency)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(() => { child.kill(); reject(new Error('Tone fixture timed out')) }, 5000)
		let text = ''
		child.stdout.on('data', chunk => {
			text += chunk
			if (text.includes('\n')) { clearTimeout(timeout); resolve({ child, identity: JSON.parse(text.split('\n')[0]) }) }
		})
		child.once('error', reject)
	})
}
async function capture(args) {
	const child = spawn(captureExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
	const chunks = []
	let errors = ''
	child.stdout.on('data', chunk => chunks.push(chunk))
	child.stderr.on('data', chunk => { errors += chunk })
	const completion = new Promise(resolve => child.once('close', code => resolve(code)))
	await wait(2200)
	child.stdin.end('stop')
	const timer = setTimeout(() => child.kill(), 3000)
	const code = await completion
	clearTimeout(timer)
	assert.equal(code, 0, `capture failed: ${errors}`)
	const buffer = Buffer.concat(chunks)
	const newline = buffer.indexOf(10)
	assert(newline > 0, 'capture handshake missing')
	const info = JSON.parse(buffer.subarray(0, newline).toString())
	assert.equal(info.format, 'f32le')
	const samples = buffer.subarray(newline + 1)
	const count = Math.floor(samples.length / 8)
	assert(count > 24000, 'real audio capture must return at least half a second')
	function magnitude(frequency) {
		let re = 0, im = 0
		const n = Math.min(count, 48000)
		for (let i = 0; i < n; i++) {
			const sample = samples.readFloatLE((count - n + i) * 8)
			const angle = 2 * Math.PI * frequency * i / 48000
			re += sample * Math.cos(angle); im += sample * Math.sin(angle)
		}
		return Math.hypot(re, im) * 2 / n
	}
	return { frames: count, at440: magnitude(440), at880: magnitude(880) }
}
async function main() {
	let a, b
	try {
		a = await fixture(440)
		b = await fixture(880)
		// Treat fixture B as Talk: it is a sibling process, so selecting A must
		// not be rejected as capturing our own application tree.
		const included = await capture(['--capture', 'application', a.identity.handle, String(a.identity.pid), String(b.identity.pid), a.identity.created])
		const excluded = await capture(['--capture', 'system-excluding-talk', '0', '0', String(a.identity.pid), '0'])
		// System-excluding mode intentionally includes real background applications.
		// Pause only our synthetic source to measure unrelated energy at its frequency.
		a.child.stdin.write('pause')
		await wait(150)
		const background = await capture(['--capture', 'system-excluding-talk', '0', '0', String(a.identity.pid), '0'])
		console.log('Process loopback tone magnitudes:', JSON.stringify({ included, excluded, background }))
		assert(included.at440 > 0.001, 'selected application tone must be captured')
		assert(included.at880 < included.at440 * 0.1, 'other application must not leak into selected application audio')
		assert(excluded.at880 > 0.001, 'excluding one process must keep other application audio')
		assert(excluded.at440 - background.at440 < included.at440 * 0.1, 'excluded synthetic process must not add its tone above unrelated system background')
		const result = { passed: true, included, excluded, background, scope: 'Two synthetic tone processes with paused-source background control; real Windows process loopback; no microphone, call or user audio saved' }
		fs.writeFileSync(resultFile, JSON.stringify(result, null, 2))
		console.log('PASS:', JSON.stringify(result))
	} finally { a?.child.kill(); b?.child.kill() }
}
main().catch(error => { fs.writeFileSync(resultFile, JSON.stringify({ passed: false, error: error.stack })); console.error(error); process.exitCode = 1 })
