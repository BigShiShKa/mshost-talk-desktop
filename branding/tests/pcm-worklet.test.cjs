/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
test('PCM worklet renders stereo frames, stays silent on underrun and stops', () => {
	const file = path.join(__dirname, '../../src/talk/renderer/screensharing/pcm.worklet.js')
	assert(fs.existsSync(file), 'capture audio worklet is missing')
	let Processor
	vm.runInNewContext(fs.readFileSync(file, 'utf8'), { Float32Array, AudioWorkletProcessor: class { port = {} }, registerProcessor: (name, type) => { Processor = type } })
	const node = new Processor()
	node.port.onmessage({ data: { samples: new Float32Array(0) } })
	node.port.onmessage({ data: { samples: new Float32Array([0.5, -0.5, 0.25, -0.25]) } })
	const channels = [new Float32Array(4), new Float32Array(4)]
	assert.equal(node.process([], [channels]), true)
	assert.deepEqual([...channels[0]], [0.5, 0.25, 0, 0])
	assert.deepEqual([...channels[1]], [-0.5, -0.25, 0, 0])
	node.port.onmessage({ data: { stop: true } })
	assert.equal(node.process([], [channels]), false)
})
